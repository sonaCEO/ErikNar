from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from eriknar.db.session import get_session
from eriknar.main import create_app
from eriknar.users.enums import UserRole
from eriknar.users.models import User
from eriknar.users.security import hash_password


async def _client(database_url: str, role: UserRole) -> tuple[AsyncClient, AsyncEngine]:
    engine = create_async_engine(database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        session.add(
            User(
                name="Actor",
                login="actor",
                password_hash=hash_password("strong-password"),
                role=role,
            )
        )
        await session.commit()

    async def override_session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = override_session
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")
    login = await client.post(
        "/api/v1/auth/login", json={"login": "actor", "password": "strong-password"}
    )
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
    return client, engine


def _product() -> dict[str, object]:
    return {
        "slug": "lesenka",
        "name": "Лесенка",
        "model_code": "B",
        "category": "rail",
        "short_description": "Кратко",
        "description": "Полное описание",
        "max_temperature": 60,
        "heater_type": "Сухой ТЭН",
        "warranty_months": 24,
        "sort_order": 1,
        "is_published": False,
    }


@pytest.mark.anyio
async def test_admin_creates_lists_updates_and_archives_product(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())
    listed = await client.get("/api/v1/admin/catalog/products?page=1&page_size=20")
    updated = await client.patch(
        f"/api/v1/admin/catalog/products/{created.json()['id']}",
        json={"expected_updated_at": created.json()["updated_at"], "is_published": True},
    )
    archived = await client.post(
        f"/api/v1/admin/catalog/products/{created.json()['id']}/archive",
        json={"expected_updated_at": updated.json()["updated_at"]},
    )

    assert created.status_code == 201
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert updated.json()["is_published"] is True
    assert archived.json()["archived_at"] is not None
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_default_product_list_hides_archived_but_status_filter_reveals_it(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    draft = await client.post("/api/v1/admin/catalog/products", json=_product())
    published_payload = _product()
    published_payload["slug"] = "lesenka-published"
    published_payload["model_code"] = "B-PUB"
    published_created = await client.post(
        "/api/v1/admin/catalog/products", json=published_payload
    )
    published = await client.patch(
        f"/api/v1/admin/catalog/products/{published_created.json()['id']}",
        json={
            "expected_updated_at": published_created.json()["updated_at"],
            "is_published": True,
        },
    )
    to_archive_payload = _product()
    to_archive_payload["slug"] = "lesenka-archived"
    to_archive_payload["model_code"] = "B-ARCH"
    to_archive_created = await client.post(
        "/api/v1/admin/catalog/products", json=to_archive_payload
    )
    await client.post(
        f"/api/v1/admin/catalog/products/{to_archive_created.json()['id']}/archive",
        json={"expected_updated_at": to_archive_created.json()["updated_at"]},
    )

    default_list = await client.get("/api/v1/admin/catalog/products?page=1&page_size=20")
    archived_list = await client.get(
        "/api/v1/admin/catalog/products?page=1&page_size=20&status=archived"
    )
    draft_list = await client.get(
        "/api/v1/admin/catalog/products?page=1&page_size=20&status=draft"
    )
    published_list = await client.get(
        "/api/v1/admin/catalog/products?page=1&page_size=20&status=published"
    )
    all_list = await client.get("/api/v1/admin/catalog/products?page=1&page_size=20&status=all")

    assert draft.status_code == 201
    assert published.status_code == 200
    default_ids = {item["id"] for item in default_list.json()["items"]}
    assert default_list.json()["total"] == 2
    assert to_archive_created.json()["id"] not in default_ids
    assert {item["id"] for item in archived_list.json()["items"]} == {
        to_archive_created.json()["id"]
    }
    assert {item["id"] for item in draft_list.json()["items"]} == {draft.json()["id"]}
    assert {item["id"] for item in published_list.json()["items"]} == {
        published_created.json()["id"]
    }
    assert all_list.json()["total"] == 3
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_deletes_active_draft_product(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())

    deleted = await client.delete(
        f"/api/v1/admin/catalog/products/{created.json()['id']}"
    )
    missing = await client.get(
        f"/api/v1/admin/catalog/products/{created.json()['id']}"
    )

    assert created.status_code == 201
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert missing.status_code == 404
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_cannot_delete_published_product(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())
    published = await client.patch(
        f"/api/v1/admin/catalog/products/{created.json()['id']}",
        json={"expected_updated_at": created.json()["updated_at"], "is_published": True},
    )

    deleted = await client.delete(
        f"/api/v1/admin/catalog/products/{created.json()['id']}"
    )

    assert published.status_code == 200
    assert deleted.status_code == 409
    assert deleted.json()["error"]["code"] == "catalog_conflict"
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_cannot_delete_draft_with_lead_history(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    payload = _product()
    payload["variants"] = [
        {
            "sku": "ER-B-LEAD-HISTORY",
            "width_mm": 500,
            "height_mm": 800,
            "body_color": {"name": "Чёрный матовый", "hex_value": "#202020"},
            "panel_color": {"name": "Чёрный"},
            "control_type": {"name": "Кнопочное"},
            "price_minor": 1_260_000,
        }
    ]
    created = await client.post("/api/v1/admin/catalog/products", json=payload)
    product_id = created.json()["id"]
    variant_id = created.json()["variants"][0]["id"]
    published = await client.patch(
        f"/api/v1/admin/catalog/products/{product_id}",
        json={"expected_updated_at": created.json()["updated_at"], "is_published": True},
    )
    lead = await client.post(
        "/api/v1/leads",
        headers={"Idempotency-Key": "lead-blocks-delete-1"},
        json={"variant_id": variant_id, "customer_name": "Анна", "phone": "+79990001122"},
    )
    unpublished = await client.patch(
        f"/api/v1/admin/catalog/products/{product_id}",
        json={"expected_updated_at": published.json()["updated_at"], "is_published": False},
    )

    deleted = await client.delete(f"/api/v1/admin/catalog/products/{product_id}")
    still_there = await client.get(f"/api/v1/admin/catalog/products/{product_id}")

    assert published.status_code == 200
    assert lead.status_code == 201
    assert unpublished.json()["is_published"] is False
    assert deleted.status_code == 409
    assert deleted.json()["error"]["code"] == "product_has_leads"
    assert still_there.status_code == 200
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_restores_product_from_archive(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())
    archived = await client.post(
        f"/api/v1/admin/catalog/products/{created.json()['id']}/archive",
        json={"expected_updated_at": created.json()["updated_at"]},
    )

    restored = await client.post(
        f"/api/v1/admin/catalog/products/{created.json()['id']}/restore",
        json={"expected_updated_at": archived.json()["updated_at"]},
    )

    assert archived.json()["archived_at"] is not None
    assert restored.status_code == 200
    assert restored.json()["archived_at"] is None
    assert restored.json()["is_published"] is False
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_cannot_restore_product_that_is_not_archived(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())

    restored = await client.post(
        f"/api/v1/admin/catalog/products/{created.json()['id']}/restore",
        json={"expected_updated_at": created.json()["updated_at"]},
    )

    assert restored.status_code == 409
    assert restored.json()["error"]["code"] == "product_not_archived"
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_stale_catalog_edit_returns_conflict(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())
    payload = {"expected_updated_at": created.json()["updated_at"], "name": "First"}
    first = await client.patch(
        f"/api/v1/admin/catalog/products/{created.json()['id']}", json=payload
    )
    stale = await client.patch(
        f"/api/v1/admin/catalog/products/{created.json()['id']}", json=payload
    )

    assert first.status_code == 200
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "concurrent_update"
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_manager_cannot_edit_catalog(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.MANAGER)
    response = await client.post("/api/v1/admin/catalog/products", json=_product())

    assert response.status_code == 403
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_creates_product_with_variants_in_one_request(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    payload = _product()
    del payload["slug"]
    payload["variants"] = [
        {
            "sku": "ER-B-800-500-BLACK-BUTTON",
            "width_mm": 500,
            "height_mm": 800,
            "body_color": {"name": "Чёрный матовый", "hex_value": "#202020"},
            "panel_color": {"name": "Чёрный"},
            "control_type": {"name": "Кнопочное"},
            "price_minor": 1_260_000,
        }
    ]

    created = await client.post("/api/v1/admin/catalog/products", json=payload)

    assert created.status_code == 201
    body = created.json()
    assert body["slug"] == "lesenka"
    assert len(body["variants"]) == 1
    assert body["variants"][0]["sku"] == "ER-B-800-500-BLACK-BUTTON"
    assert body["variants"][0]["updated_at"] is not None
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_reads_reference_data_with_updated_at(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    body_color = await client.post(
        "/api/v1/admin/catalog/body-colors",
        json={"slug": "black", "name": "Чёрный", "hex_value": "#202020"},
    )
    panel_color = await client.post(
        "/api/v1/admin/catalog/panel-colors",
        json={"slug": "white", "name": "Белый"},
    )
    control_type = await client.post(
        "/api/v1/admin/catalog/control-types",
        json={"slug": "touch", "name": "Сенсорная"},
    )
    product = await client.post("/api/v1/admin/catalog/products", json=_product())
    variant = await client.post(
        "/api/v1/admin/catalog/variants",
        json={
            "product_id": product.json()["id"],
            "sku": "ER-B-800-500-BLACK-TOUCH",
            "width_mm": 500,
            "height_mm": 800,
            "body_color_id": body_color.json()["id"],
            "control_type_id": control_type.json()["id"],
            "panel_color_id": panel_color.json()["id"],
            "price_minor": 1_260_000,
            "availability_status": "in_stock",
        },
    )

    body_colors = await client.get("/api/v1/admin/catalog/body-colors")
    panel_colors = await client.get("/api/v1/admin/catalog/panel-colors")
    control_types = await client.get("/api/v1/admin/catalog/control-types")
    variants = await client.get(f"/api/v1/admin/catalog/variants?product_id={product.json()['id']}")

    assert body_colors.status_code == 200
    assert body_colors.json()[0]["updated_at"] is not None
    assert panel_colors.status_code == 200
    assert panel_colors.json()[0]["updated_at"] is not None
    assert control_types.status_code == 200
    assert control_types.json()[0]["updated_at"] is not None
    assert variants.status_code == 200
    assert [item["id"] for item in variants.json()] == [variant.json()["id"]]
    assert variants.json()[0]["updated_at"] is not None
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_manager_cannot_read_catalog_reference_data(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.MANAGER)
    response = await client.get("/api/v1/admin/catalog/body-colors")

    assert response.status_code == 403
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_renames_and_recolors_body_color(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    yellow = await client.post(
        "/api/v1/admin/catalog/body-colors",
        json={"slug": "yellow", "name": "Жёлтый", "hex_value": "#20201F"},
    )
    black = await client.post(
        "/api/v1/admin/catalog/body-colors",
        json={"slug": "black", "name": "Чёрный", "hex_value": "#202020"},
    )
    url = f"/api/v1/admin/catalog/body-colors/{yellow.json()['id']}"
    updated = await client.patch(
        url,
        json={
            "expected_updated_at": yellow.json()["updated_at"],
            "name": "Золото матовое",
            "hex_value": "#C9A14A",
        },
    )
    stale = await client.patch(
        url, json={"expected_updated_at": yellow.json()["updated_at"], "hex_value": "#000000"}
    )
    duplicate = await client.patch(
        url, json={"expected_updated_at": updated.json()["updated_at"], "name": "Чёрный"}
    )

    assert black.status_code == 201
    assert updated.status_code == 200
    assert updated.json()["name"] == "Золото матовое"
    assert updated.json()["hex_value"] == "#C9A14A"
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "concurrent_update"
    assert duplicate.status_code == 409
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_sets_and_clears_product_details(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post(
        "/api/v1/admin/catalog/products",
        json={**_product(), "power_watts": 110, "material": "Сталь", "mount_type": "Настенный"},
    )
    url = f"/api/v1/admin/catalog/products/{created.json()['id']}"
    cleared = await client.patch(
        url,
        json={
            "expected_updated_at": created.json()["updated_at"],
            "power_watts": None,
            "material": "",
        },
    )
    invalid = await client.patch(
        url, json={"expected_updated_at": cleared.json()["updated_at"], "power_watts": 0}
    )

    assert created.status_code == 201
    assert created.json()["power_watts"] == 110
    assert cleared.status_code == 200
    assert cleared.json()["power_watts"] is None
    assert cleared.json()["material"] == ""
    assert cleared.json()["mount_type"] == "Настенный"
    assert invalid.status_code == 422
    await client.aclose()
    await engine.dispose()
