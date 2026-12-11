import asyncio
import pytest


@pytest.mark.asyncio
async def test_optimistic_locking_rejects_stale_concurrent_write(client):
    cat = (
        await client.post(
            "/api/v1/categories",
            json={
                "name": "Travel",
                "color": "#A78BFA",
                "icon": "plane",
                "monthly_budget": "4000.00",
            },
        )
    ).json()

    created = (
        await client.post(
            "/api/v1/expenses",
            json={
                "category_id": cat["id"],
                "merchant": "Delta Air Lines",
                "amount": "320.00",
            },
        )
    ).json()
    expense_id = created["id"]
    assert created["version"] == 1

    first_update, second_update = await asyncio.gather(
        client.patch(
            f"/api/v1/expenses/{expense_id}",
            json={"version": 1, "amount": "355.00"},
        ),
        client.patch(
            f"/api/v1/expenses/{expense_id}",
            json={"version": 1, "amount": "390.00"},
        ),
    )

    statuses = sorted([first_update.status_code, second_update.status_code])
    assert statuses == [200, 409]

    conflict_resp = first_update if first_update.status_code == 409 else second_update
    detail = conflict_resp.json()["detail"]
    assert detail["error"] == "version_conflict"
    assert detail["expected_version"] == 1
    assert detail["current_version"] == 2
    assert detail["current_record"]["version"] == 2

    retry_res = await client.patch(
        f"/api/v1/expenses/{expense_id}",
        json={"version": 2, "amount": "410.00"},
    )
    assert retry_res.status_code == 200
    assert retry_res.json()["version"] == 3
    assert retry_res.json()["amount"] == "410.00"
