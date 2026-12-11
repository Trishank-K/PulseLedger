from datetime import datetime, timedelta, timezone
import pytest


@pytest.mark.asyncio
async def test_decoupled_analytics_worker_detects_statistical_and_ml_spike(client, worker):
    cat = (
        await client.post(
            "/api/v1/categories",
            json={
                "name": "Infrastructure",
                "color": "#22D3EE",
                "icon": "cpu",
                "monthly_budget": "6000.00",
                "alert_sensitivity": 1.1,
            },
        )
    ).json()

    now = datetime.now(timezone.utc)
    for idx in range(18):
        day_ts = (now - timedelta(days=20 - idx)).replace(hour=13, minute=15, second=0, microsecond=0)
        res = await client.post(
            "/api/v1/expenses",
            json={
                "category_id": cat["id"],
                "merchant": "AWS Compute",
                "description": "Baseline EC2 daily run",
                "amount": f"{180 + (idx % 5) * 12:.2f}",
                "occurred_at": day_ts.isoformat(),
            },
        )
        assert res.status_code == 201

    await worker.drain_all_pending()

    alerts_before = (await client.get("/api/v1/alerts")).json()
    assert alerts_before["open_count"] == 0

    spike_time = (now - timedelta(hours=1)).replace(hour=3, minute=10, second=0, microsecond=0)
    spike_res = await client.post(
        "/api/v1/expenses",
        json={
            "category_id": cat["id"],
            "merchant": "Unknown GPU Rental Syndicate",
            "description": "Unscheduled overnight cluster",
            "amount": "2850.00",
            "occurred_at": spike_time.isoformat(),
        },
    )
    assert spike_res.status_code == 201

    processed = await worker.drain_all_pending()
    assert processed == 1

    alerts_after = (await client.get("/api/v1/alerts")).json()
    assert alerts_after["open_count"] == 1
    alert = alerts_after["items"][0]
    assert alert["severity"] in {"high", "critical"}
    assert alert["anomaly_score"] >= 65.0

    detectors_triggered = {s["detector"] for s in alert["signals_json"] if s["triggered"]}
    assert "modified_zscore" in detectors_triggered
    assert "isolation_forest" in detectors_triggered

    triage_res = await client.patch(
        f"/api/v1/alerts/{alert['id']}/triage",
        json={"status": "acknowledged", "version": alert["version"]},
    )
    assert triage_res.status_code == 200
    assert triage_res.json()["status"] == "acknowledged"
    assert triage_res.json()["version"] == 2


@pytest.mark.asyncio
async def test_velocity_burst_detector_flags_rapid_split_charges(client, worker):
    cat = (
        await client.post(
            "/api/v1/categories",
            json={
                "name": "Hardware",
                "color": "#60A5FA",
                "icon": "hard-drive",
                "monthly_budget": "3000.00",
            },
        )
    ).json()

    base = datetime.now(timezone.utc) - timedelta(minutes=45)
    for i in range(3):
        res = await client.post(
            "/api/v1/expenses",
            json={
                "category_id": cat["id"],
                "merchant": "QuickSplit Vendor",
                "amount": "195.00",
                "occurred_at": (base + timedelta(minutes=i * 10)).isoformat(),
            },
        )
        assert res.status_code == 201

    await worker.drain_all_pending()
    alerts = (await client.get("/api/v1/alerts")).json()
    assert alerts["total"] >= 1
    triggered = {
        s["detector"]
        for item in alerts["items"]
        for s in item["signals_json"]
        if s["triggered"]
    }
    assert "velocity_burst" in triggered


@pytest.mark.asyncio
async def test_small_dollar_expense_does_not_trigger_false_positive_anomaly(client, worker):
    cat = (
        await client.post(
            "/api/v1/categories",
            json={
                "name": "Cloud",
                "color": "#22D3EE",
                "icon": "cpu",
                "monthly_budget": "1000.00",
            },
        )
    ).json()

    now = datetime.now(timezone.utc)
    for idx in range(16):
        ts = (now - timedelta(days=18 - idx)).replace(hour=12, minute=0, second=0, microsecond=0)
        await client.post(
            "/api/v1/expenses",
            json={
                "category_id": cat["id"],
                "merchant": "AWS Compute",
                "amount": "120.00",
                "occurred_at": ts.isoformat(),
            },
        )

    await worker.drain_all_pending()

    tiny_res = await client.post(
        "/api/v1/expenses",
        json={
            "category_id": cat["id"],
            "merchant": "Brand New Corner Cafe",
            "amount": "1.00",
            "occurred_at": now.isoformat(),
        },
    )
    assert tiny_res.status_code == 201
    await worker.drain_all_pending()

    tiny_id = tiny_res.json()["id"]
    alerts = (await client.get("/api/v1/alerts")).json()
    flagged_ids = {item["expense_id"] for item in alerts["items"]}
    assert tiny_id not in flagged_ids

