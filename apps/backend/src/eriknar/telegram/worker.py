import asyncio
import contextlib
import logging

from aiogram import Bot, Dispatcher
from aiogram.exceptions import TelegramNetworkError, TelegramRetryAfter, TelegramServerError

from eriknar.core.config import get_settings
from eriknar.db.session import engine, session_factory
from eriknar.outbox.processor import OutboxProcessor
from eriknar.telegram.client import AiogramTelegramGateway
from eriknar.telegram.handlers import build_router

logger = logging.getLogger("eriknar.telegram.worker")


async def _process_outbox(processor: OutboxProcessor, interval: float) -> None:
    while True:
        try:
            processed = await processor.run_once()
        except Exception:
            logger.exception("outbox_iteration_failed")
            await asyncio.sleep(interval)
            continue
        if not processed:
            await asyncio.sleep(interval)


async def _wait_for_telegram(bot: Bot, interval: float = 10.0) -> None:
    """Polling exits for good if Telegram is unreachable at startup, so start it only after that."""
    while True:
        try:
            await bot.me()
            return
        except (TelegramNetworkError, TelegramRetryAfter, TelegramServerError) as exc:
            logger.warning("telegram_unreachable: %s", exc)
            await asyncio.sleep(interval)


async def run() -> None:
    logging.basicConfig(level=logging.INFO)
    settings = get_settings()
    if not settings.telegram_bot_token or settings.telegram_manager_chat_id is None:
        raise RuntimeError("Telegram bot token and manager chat ID are required")

    bot = Bot(settings.telegram_bot_token)
    gateway = AiogramTelegramGateway(
        bot,
        settings.telegram_manager_chat_id,
        settings.telegram_archive_topic_id,
    )
    dispatcher = Dispatcher()
    dispatcher.include_router(build_router(session_factory, gateway))
    processor = OutboxProcessor(
        session_factory,
        gateway,
        max_attempts=settings.telegram_outbox_max_attempts,
    )
    outbox_task = asyncio.create_task(
        _process_outbox(processor, settings.telegram_outbox_poll_seconds)
    )
    try:
        await _wait_for_telegram(bot)
        await dispatcher.start_polling(bot)
    finally:
        outbox_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await outbox_task
        await bot.session.close()
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run())
