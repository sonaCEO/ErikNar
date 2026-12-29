import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from eriknar.leads.models import Lead
from eriknar.outbox.models import OutboxEvent, OutboxStatus
from eriknar.outbox.repository import OutboxRepository
from eriknar.telegram.client import TelegramGateway
from eriknar.telegram.formatters import (
    format_archive_card,
    format_lead_card,
    format_lead_state,
    format_topic_name,
)

logger = logging.getLogger("eriknar.outbox")


class OutboxProcessor:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        gateway: TelegramGateway,
        *,
        max_attempts: int = 8,
        max_backoff_seconds: int = 30,
        processing_timeout_seconds: int = 300,
    ) -> None:
        self._session_factory = session_factory
        self._gateway = gateway
        self._max_attempts = max_attempts
        self._max_backoff_seconds = max_backoff_seconds
        self._processing_timeout_seconds = processing_timeout_seconds

    async def _claim(self) -> UUID | None:
        async with self._session_factory() as session, session.begin():
            return await OutboxRepository(session).claim_next(self._processing_timeout_seconds)

    async def _load_event_and_lead(self, event_id: UUID) -> tuple[str, Lead]:
        async with self._session_factory() as session:
            event = await session.get(OutboxEvent, event_id)
            supported = {"lead.created", "lead.archive_due", "lead.telegram_sync"}
            if event is None or event.event_type not in supported:
                raise LookupError("unsupported outbox event")
            lead = await session.scalar(
                select(Lead)
                .where(Lead.id == event.aggregate_id)
                .options(selectinload(Lead.customer), selectinload(Lead.assigned_to))
            )
            if lead is None:
                raise LookupError("lead not found")
            return event.event_type, lead

    async def _begin_external_operation(self, event_id: UUID) -> None:
        async with self._session_factory() as session, session.begin():
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if event is None:
                raise LookupError("outbox event not found")
            event.requires_review = True
            event.last_error = "external operation outcome requires reconciliation"

    async def _clear_external_operation(self, event_id: UUID) -> None:
        async with self._session_factory() as session, session.begin():
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if event is not None:
                event.requires_review = False

    async def _save_topic(self, event_id: UUID, lead_id: UUID, topic_id: int) -> None:
        async with self._session_factory() as session, session.begin():
            lead = await session.get(Lead, lead_id, with_for_update=True)
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if lead is None or event is None:
                raise LookupError("delivery state not found")
            if lead is not None and lead.telegram_topic_id is None:
                lead.telegram_topic_id = topic_id
            event.requires_review = False
            event.last_error = None

    async def _complete(self, event_id: UUID, lead_id: UUID, message_id: int) -> None:
        async with self._session_factory() as session, session.begin():
            lead = await session.get(Lead, lead_id, with_for_update=True)
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if lead is None or event is None:
                raise LookupError("delivery state not found")
            if lead.telegram_message_id is None:
                lead.telegram_message_id = message_id
            event.status = OutboxStatus.COMPLETED
            event.requires_review = False
            event.processing_started_at = None
            event.completed_at = datetime.now(UTC)
            event.last_error = None

    async def _save_archive_message(
        self, event_id: UUID, lead_id: UUID, message_id: int
    ) -> None:
        async with self._session_factory() as session, session.begin():
            lead = await session.get(Lead, lead_id, with_for_update=True)
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if lead is None or event is None:
                raise LookupError("archive delivery state not found")
            if lead.telegram_archive_message_id is None:
                lead.telegram_archive_message_id = message_id
            event.requires_review = False
            event.last_error = None

    async def _complete_archive(self, event_id: UUID, lead_id: UUID) -> None:
        async with self._session_factory() as session, session.begin():
            lead = await session.get(Lead, lead_id, with_for_update=True)
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if lead is None or event is None:
                raise LookupError("archive delivery state not found")
            lead.telegram_archived_at = datetime.now(UTC)
            event.status = OutboxStatus.COMPLETED
            event.requires_review = False
            event.processing_started_at = None
            event.completed_at = datetime.now(UTC)
            event.last_error = None

    async def _complete_event(self, event_id: UUID) -> None:
        async with self._session_factory() as session, session.begin():
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if event is None:
                raise LookupError("outbox event not found")
            event.status = OutboxStatus.COMPLETED
            event.requires_review = False
            event.processing_started_at = None
            event.completed_at = datetime.now(UTC)
            event.last_error = None

    async def _fail(
        self, event_id: UUID, error: Exception, *, requires_review: bool = False
    ) -> None:
        async with self._session_factory() as session, session.begin():
            event = await session.get(OutboxEvent, event_id, with_for_update=True)
            if event is None:
                return
            event.last_error = str(error)[:2000]
            logger.warning(
                "outbox_delivery_failed event=%s attempt=%s error=%s",
                event_id,
                event.attempt_count,
                event.last_error,
            )
            event.processing_started_at = None
            if requires_review:
                event.status = OutboxStatus.FAILED
                event.requires_review = True
                event.next_attempt_at = None
                return
            if isinstance(error, (ConnectionError, TimeoutError, OSError)):
                delay = min(2 ** max(event.attempt_count - 1, 0), self._max_backoff_seconds)
                event.status = OutboxStatus.PENDING
                event.next_attempt_at = datetime.now(UTC) + timedelta(seconds=delay)
                return
            if event.attempt_count >= self._max_attempts:
                event.status = OutboxStatus.FAILED
                event.next_attempt_at = None
                return
            delay = min(2 ** max(event.attempt_count - 1, 0), self._max_backoff_seconds)
            event.status = OutboxStatus.PENDING
            event.next_attempt_at = datetime.now(UTC) + timedelta(seconds=delay)

    async def _process_created(self, event_id: UUID, lead: Lead) -> None:
        try:
            if lead.telegram_topic_id is None:
                await self._begin_external_operation(event_id)
                try:
                    topic_id = await self._gateway.create_forum_topic(
                        format_topic_name(
                            lead.number,
                            lead.status,
                            str(lead.snapshot["model_code"]) if lead.snapshot else None,
                            None,
                        )
                    )
                except Exception as exc:
                    await self._clear_external_operation(event_id)
                    raise exc
                try:
                    await self._save_topic(event_id, lead.id, topic_id)
                except Exception as exc:
                    await self._fail(event_id, exc, requires_review=True)
                    return
                lead.telegram_topic_id = topic_id
            if lead.telegram_message_id is None:
                text = format_lead_card(
                    number=lead.number,
                    customer_name=lead.customer_name,
                    phone=lead.customer_phone,
                    snapshot=lead.snapshot,
                    comment=lead.comment,
                )
                await self._begin_external_operation(event_id)
                try:
                    message_id = await self._gateway.send_lead_card(
                        lead.telegram_topic_id,
                        text,
                        f"lead:claim:{lead.id}",
                    )
                except Exception as exc:
                    await self._clear_external_operation(event_id)
                    raise exc
                try:
                    await self._complete(event_id, lead.id, message_id)
                except Exception as exc:
                    await self._fail(event_id, exc, requires_review=True)
                    return
            else:
                await self._complete(event_id, lead.id, lead.telegram_message_id)
        except Exception as exc:
            await self._fail(event_id, exc)

    async def _process_archive(self, event_id: UUID, lead: Lead) -> None:
        if lead.telegram_topic_id is None or lead.closed_at is None:
            await self._fail(event_id, LookupError("lead has no terminal Telegram topic"))
            return
        if lead.telegram_archive_message_id is None:
            text = format_archive_card(
                number=lead.number,
                status=lead.status,
                customer_name=lead.customer_name,
                phone=lead.customer_phone,
                snapshot=lead.snapshot,
                assignee_name=lead.assigned_to.name if lead.assigned_to else None,
                created_at=lead.created_at.isoformat(),
                closed_at=lead.closed_at.isoformat(),
            )
            await self._begin_external_operation(event_id)
            try:
                message_id = await self._gateway.send_archive_card(text)
            except Exception as exc:
                await self._fail(event_id, exc, requires_review=True)
                return
            try:
                await self._save_archive_message(event_id, lead.id, message_id)
            except Exception as exc:
                await self._fail(event_id, exc, requires_review=True)
                return
            lead.telegram_archive_message_id = message_id
        if lead.telegram_archived_at is not None:
            await self._complete_archive(event_id, lead.id)
            return
        await self._begin_external_operation(event_id)
        try:
            await self._gateway.close_topic(lead.telegram_topic_id)
        except Exception as exc:
            await self._clear_external_operation(event_id)
            await self._fail(event_id, exc)
            return
        try:
            await self._complete_archive(event_id, lead.id)
        except Exception as exc:
            await self._fail(event_id, exc, requires_review=True)

    async def _process_telegram_sync(self, event_id: UUID, lead: Lead) -> None:
        if lead.telegram_topic_id is None or lead.telegram_message_id is None:
            await self._fail(event_id, LookupError("lead Telegram presentation is missing"))
            return
        assignee_name = lead.assigned_to.name if lead.assigned_to else None
        card = format_lead_card(
            number=lead.number,
            customer_name=lead.customer_name,
            phone=lead.customer_phone,
            snapshot=lead.snapshot,
            comment=lead.comment,
        )
        text = format_lead_state(card, lead.status, assignee_name)
        try:
            await self._gateway.edit_lead_card(
                lead.telegram_topic_id,
                lead.telegram_message_id,
                text,
                str(lead.id),
                lead.status,
            )
            await self._gateway.rename_topic(
                lead.telegram_topic_id,
                format_topic_name(
                    lead.number,
                    lead.status,
                    str(lead.snapshot["model_code"]) if lead.snapshot else None,
                    assignee_name,
                ),
            )
            await self._complete_event(event_id)
        except Exception as exc:
            await self._fail(event_id, exc)

    async def run_once(self) -> bool:
        event_id = await self._claim()
        if event_id is None:
            return False
        try:
            event_type, lead = await self._load_event_and_lead(event_id)
            if event_type == "lead.created":
                await self._process_created(event_id, lead)
            elif event_type == "lead.archive_due":
                await self._process_archive(event_id, lead)
            else:
                await self._process_telegram_sync(event_id, lead)
        except Exception as exc:
            await self._fail(event_id, exc)
        return True
