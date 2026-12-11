import pytest


@pytest.mark.asyncio
async def test_category_and_expense_crud_lifecycle(client):
    cat_res = await client.post(
        "/api/v1/categories",
        json={
            "name": "Cloud Compute",
            "color": "#22D3EE",
            "icon": "cpu",
            "monthly_budget": "5000.00",
            "alert_sensitivity": 1.0,
        },
    )
    assert cat_res.status_code == 201
    category = cat_res.json()

    exp_res = await client.post(
        "/api/v1/expenses",
        json={
            "category_id": category["id"],
            "merchant": "AWS EC2",
            "description": "Cluster nodes",
            "amount": "245.50",
            "currency": "USD",
            "payment_method": "corporate_card",
        },
    )
    assert exp_res.status_code == 201
    expense = exp_res.json()
    assert expense["version"] == 1
    assert exp_res.headers.get("etag") == '"v1"'

    get_res = await client.get(f"/api/v1/expenses/{expense['id']}")
    assert get_res.status_code == 200
    assert get_res.json()["merchant"] == "AWS EC2"

    patch_res = await client.patch(
        f"/api/v1/expenses/{expense['id']}",
        json={
            "version": 1,
            "amount": "260.00",
            "description": "Updated cluster nodes",
        },
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["version"] == 2
    assert updated["amount"] == "260.00"

    list_res = await client.get("/api/v1/expenses", params={"search": "AWS"})
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1

    del_res = await client.delete(f"/api/v1/expenses/{expense['id']}")
    assert del_res.status_code == 204

    missing_res = await client.get(f"/api/v1/expenses/{expense['id']}")
    assert missing_res.status_code == 404


@pytest.mark.asyncio
async def test_idempotent_expense_creation(client):
    cat = (
        await client.post(
            "/api/v1/categories",
            json={
                "name": "Software",
                "color": "#F59E0B",
                "icon": "layers",
                "monthly_budget": "2000.00",
            },
        )
    ).json()

    headers = {"Idempotency-Key": "req-dedup-001"}
    payload = {
        "category_id": cat["id"],
        "merchant": "Linear",
        "amount": "120.00",
    }

    first = await client.post("/api/v1/expenses", json=payload, headers=headers)
    second = await client.post("/api/v1/expenses", json=payload, headers=headers)

    assert first.status_code == 201
    assert second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
