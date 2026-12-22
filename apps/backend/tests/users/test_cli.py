import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from eriknar.users.cli import ensure_admin
from eriknar.users.enums import UserRole
from eriknar.users.models import User
from eriknar.users.security import verify_password


@pytest.mark.anyio
async def test_ensure_admin_is_idempotent(migrated_postgres_url: str) -> None:
    engine = create_async_engine(migrated_postgres_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    first = await ensure_admin(factory, name="Owner", login=" ADMIN ", password="password-one")
    second = await ensure_admin(factory, name="New Owner", login="admin", password="password-two")

    async with factory() as session:
        count = await session.scalar(select(func.count()).select_from(User))
        stored = await session.get(User, first.id)
    assert count == 1
    assert second.id == first.id
    assert stored is not None
    assert stored.name == "Owner"
    assert stored.role is UserRole.ADMIN
    assert stored.is_active is True
    assert verify_password("password-one", stored.password_hash)
    assert not verify_password("password-two", stored.password_hash)
    assert stored.token_version == first.token_version
    await engine.dispose()


@pytest.mark.anyio
async def test_bootstrap_does_not_reactivate_or_promote_existing_user(
    migrated_postgres_url: str,
) -> None:
    engine = create_async_engine(migrated_postgres_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    first = await ensure_admin(factory, name="Owner", login="admin", password="password-one")
    async with factory() as session, session.begin():
        stored = await session.get(User, first.id)
        assert stored is not None
        stored.is_active = False
        stored.role = UserRole.MANAGER
        stored.token_version = 7

    await ensure_admin(factory, name="Reset", login="admin", password="password-two")
    async with factory() as session:
        stored = await session.get(User, first.id)
        assert stored is not None
        assert stored.is_active is False
        assert stored.role is UserRole.MANAGER
        assert stored.token_version == 7
        assert stored.name == "Owner"
        assert verify_password("password-one", stored.password_hash)
    await engine.dispose()
