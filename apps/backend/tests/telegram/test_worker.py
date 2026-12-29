import asyncio

import pytest
from aiogram.exceptions import TelegramNetworkError
from aiogram.methods import GetMe

from eriknar.telegram.worker import _process_outbox, _wait_for_telegram


class RecoveringProcessor:
    def __init__(self) -> None:
        self.calls = 0
        self.recovered = asyncio.Event()

    async def run_once(self) -> bool:
        self.calls += 1
        if self.calls == 1:
            raise ConnectionError("database temporarily unavailable")
        self.recovered.set()
        return False


@pytest.mark.anyio
async def test_outbox_loop_survives_database_failure() -> None:
    processor = RecoveringProcessor()
    task = asyncio.create_task(_process_outbox(processor, 0.001))  # type: ignore[arg-type]
    try:
        await asyncio.wait_for(processor.recovered.wait(), timeout=1)
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    assert processor.calls >= 2


class UnreachableThenOnlineBot:
    def __init__(self) -> None:
        self.calls = 0

    async def me(self) -> None:
        self.calls += 1
        if self.calls < 3:
            raise TelegramNetworkError(method=GetMe(), message="timeout")


@pytest.mark.anyio
async def test_worker_waits_until_telegram_is_reachable() -> None:
    bot = UnreachableThenOnlineBot()

    await asyncio.wait_for(_wait_for_telegram(bot, 0.001), timeout=1)  # type: ignore[arg-type]

    assert bot.calls == 3
