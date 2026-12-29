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
    }


@pytest.mark.anyio
async def test_admin_creates_lists_and_updates_product(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post("/api/v1/admin/catalog/products", json=_product())
    listed = await client.get("/api/v1/admin/catalog/products?page=1&page_size=20")
    updated = await client.patch(
        f"/api/v1/admin/catalog/products/{created.json()['id']}",
        json={"expected_updated_at": created.json()["updated_at"], "name": "Новое имя"},
    )
    public = await client.get("/api/v1/catalog/products/lesenka")

    assert created.status_code == 201
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert updated.json()["name"] == "Новое имя"
    assert public.status_code == 200
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_admin_deletes_product(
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
async def test_deleting_product_keeps_its_leads(migrated_postgres_url: str) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    created = await client.post(
        "/api/v1/admin/catalog/products",
        json={**_product(), "variants": [_variant("ER-LEAD", "Чёрный")]},
    )
    lead_payload = {
        "variant_id": created.json()["variants"][0]["id"],
        "customer_name": "Анна",
        "phone": "+79990001122",
    }
    key = {"Idempotency-Key": "lead-survives-delete"}
    lead = await client.post("/api/v1/leads", headers=key, json=lead_payload)
    before = (await client.get("/api/v1/admin/leads")).json()["items"][0]

    deleted = await client.delete(f"/api/v1/admin/catalog/products/{created.json()['id']}")
    after = await client.get(f"/api/v1/admin/leads/{before['id']}")
    repeated = await client.post("/api/v1/leads", headers=key, json=lead_payload)
    new_lead = await client.post(
        "/api/v1/leads", headers={"Idempotency-Key": "too-late"}, json=lead_payload
    )
    claimed = await client.post(f"/api/v1/admin/leads/{before['id']}/claim")
    completed = await client.patch(
        f"/api/v1/admin/leads/{before['id']}/status",
        json={"expected_updated_at": claimed.json()["updated_at"], "status": "completed"},
    )

    assert lead.status_code == 201
    assert deleted.status_code == 204
    assert after.json()["snapshot"] == before["snapshot"]
    assert after.json()["snapshot"]["sku"] == "ER-LEAD"
    assert after.json()["updated_at"] == before["updated_at"]
    assert repeated.json()["public_id"] == lead.json()["public_id"]
    assert new_lead.status_code == 409
    assert completed.json()["status"] == "completed"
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


def _variant(sku: str, color: str) -> dict[str, object]:
    return {
        "sku": sku,
        "width_mm": 500,
        "height_mm": 800,
        "body_color": {"name": color},
        "panel_color": {"name": "Чёрный"},
        "control_type": {"name": "Кнопочное"},
        "price_minor": 1_260_000,
    }


@pytest.mark.anyio
async def test_changing_model_code_to_a_taken_one_returns_conflict(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    first = await client.post("/api/v1/admin/catalog/products", json=_product())
    second = await client.post(
        "/api/v1/admin/catalog/products",
        json={**_product(), "slug": "second", "model_code": "SECOND"},
    )
    url = f"/api/v1/admin/catalog/products/{second.json()['id']}"

    response = await client.patch(
        url,
        json={
            "expected_updated_at": second.json()["updated_at"],
            "model_code": first.json()["model_code"],
        },
    )
    unchanged = await client.get(url)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "catalog_conflict"
    assert unchanged.json()["model_code"] == "SECOND"
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_product_creation_reuses_color_whose_slug_differs_from_its_name(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    color = await client.post(
        "/api/v1/admin/catalog/body-colors",
        json={"slug": "black-matt", "name": "Чёрный матовый", "hex_value": "#20201F"},
    )

    created = await client.post(
        "/api/v1/admin/catalog/products",
        json={**_product(), "variants": [_variant("ER-SEEDED", " Чёрный матовый ")]},
    )

    assert created.status_code == 201
    assert created.json()["variants"][0]["body_color_id"] == color.json()["id"]
    await client.aclose()
    await engine.dispose()


@pytest.mark.anyio
async def test_long_color_name_is_saved_and_never_mistaken_for_a_similar_one(
    migrated_postgres_url: str,
) -> None:
    client, engine = await _client(migrated_postgres_url, UserRole.ADMIN)
    name = "щ" * 40

    created = await client.post(
        "/api/v1/admin/catalog/products",
        json={**_product(), "variants": [_variant("ER-LONG-1", name)]},
    )
    clash = await client.post(
        "/api/v1/admin/catalog/products",
        json={
            **_product(),
            "slug": "second",
            "model_code": "SECOND",
            "variants": [_variant("ER-LONG-2", name + "а")],  # noqa: RUF001
        },
    )

    assert created.status_code == 201
    assert clash.status_code == 409
    assert clash.json()["error"]["code"] == "catalog_conflict"
    await client.aclose()
    await engine.dispose()
