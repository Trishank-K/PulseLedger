import asyncio
from datetime import datetime, timedelta, timezone
import pytest
from analytics_service.detectors.base import DetectionSignal
from analytics_service.engine import UNCORROBORATED_SCORE_CAP, AnomalyEngine
from analytics_service.worker import AnalyticsWorker

IST_OFFSET = 330


async def _category(client, name="Ops", budget="5000.00"):
    res = await client.post(
        "/api/v1/categories",
        json={"name": name, "color": "#22D3EE", "icon": "cpu", "monthly_budget": budget},
    )
    assert res.status_code == 201
    return res.json()


async def _expense(client, category_id, merchant="AWS Compute", amount="120.00", **extra):
    body = {"category_id": category_id, "merchant": merchant, "amount": amount, **extra}
    res = await client.post("/api/v1/expenses", json=body)
    assert res.status_code == 201, res.text
    return res.json()


async def _burst_alert(client, worker):
    cat = await _category(client, name="Hardware", budget="3000.00")
    base = datetime.now(timezone.utc) - timedelta(minutes=45)
    created = [
        await _expense(
            client,
            cat["id"],
            merchant="QuickSplit Vendor",
            amount="195.00",
            occurred_at=(base + timedelta(minutes=i * 10)).isoformat(),
        )
        for i in range(3)
    ]
    await worker.drain_all_pending()
    alerts = (await client.get("/api/v1/alerts")).json()["items"]
    assert alerts, "velocity burst should raise at least one alert"
    return cat, created, alerts


def _signal(detector, triggered, score, weight=0.25):
    return DetectionSignal(detector=detector, triggered=triggered, score=score, weight=weight, summary="")


def _isolation_metrics(preview):
    return next(s for s in preview["signals"] if s["detector"] == "isolation_forest")


@pytest.mark.asyncio
async def test_daytime_spend_in_a_positive_offset_timezone_is_not_flagged(client, worker):
    cat = await _category(client, name="Team Dining", budget="4000.00")
    today = datetime.now(timezone.utc).replace(minute=30, second=0, microsecond=0)
    for idx in range(18):
        local_lunch_utc = (today - timedelta(days=20 - idx)).replace(hour=7)
        await _expense(
            client,
            cat["id"],
            merchant="Local Dosa House",
            amount=f"{130 + (idx % 4) * 5:.2f}",
            occurred_at=local_lunch_utc.isoformat(),
            utc_offset_minutes=IST_OFFSET,
        )
    await worker.drain_all_pending()

    morning_ist = today.replace(hour=4)
    res = await client.post(
        "/api/v1/analytics/preview-risk",
        json={
            "category_id": cat["id"],
            "merchant": "Local Dosa House",
            "amount": "140.00",
            "occurred_at": morning_ist.isoformat(),
            "utc_offset_minutes": IST_OFFSET,
        },
    )
    assert res.status_code == 200, res.text
    preview = res.json()
    iso = _isolation_metrics(preview)
    assert iso["metrics"]["local_hour"] == 10
    assert iso["metrics"]["utc_offset_minutes"] == IST_OFFSET
    assert preview["will_trigger_alert"] is False

    stored = await _expense(
        client,
        cat["id"],
        merchant="Local Dosa House",
        amount="140.00",
        occurred_at=morning_ist.isoformat(),
        utc_offset_minutes=IST_OFFSET,
    )
    assert stored["utc_offset_minutes"] == IST_OFFSET
    await worker.drain_all_pending()
    flagged = {a["expense_id"] for a in (await client.get("/api/v1/alerts")).json()["items"]}
    assert stored["id"] not in flagged


@pytest.mark.asyncio
async def test_offset_embedded_in_occurred_at_is_used_when_not_given_explicitly(client):
    cat = await _category(client)
    created = await _expense(client, cat["id"], occurred_at="2026-03-10T09:15:00+05:30")
    assert created["utc_offset_minutes"] == IST_OFFSET
    assert datetime.fromisoformat(created["occurred_at"]).astimezone(timezone.utc).hour == 3


def test_lone_isolation_forest_signal_is_capped_below_critical():
    engine = AnomalyEngine()
    signals = [
        _signal("modified_zscore", False, 10.0),
        _signal("isolation_forest", True, 100.0, weight=0.9),
        _signal("velocity_burst", False, 0.0),
        _signal("budget_guard", False, 5.0),
    ]
    score, should_alert, primary = engine._compute_composite(signals)
    assert primary.detector == "isolation_forest"
    assert should_alert is True
    assert score <= UNCORROBORATED_SCORE_CAP
    triggered = [s for s in signals if s.triggered]
    assert engine._classify_severity(score, triggered) != "critical"


def test_corroborated_signals_can_still_reach_critical():
    engine = AnomalyEngine()
    signals = [
        _signal("modified_zscore", True, 95.0, weight=0.4),
        _signal("isolation_forest", True, 90.0, weight=0.3),
        _signal("velocity_burst", False, 0.0),
        _signal("budget_guard", False, 20.0),
    ]
    score, should_alert, _ = engine._compute_composite(signals)
    triggered = [s for s in signals if s.triggered]
    assert should_alert is True
    assert score > UNCORROBORATED_SCORE_CAP
    assert engine._classify_severity(score, triggered) == "critical"


@pytest.mark.asyncio
async def test_concurrent_duplicate_idempotency_keys_create_exactly_one_expense(client):
    cat = await _category(client)
    body = {"category_id": cat["id"], "merchant": "Stripe", "amount": "42.00"}
    headers = {"Idempotency-Key": "dup-key-0001"}

    responses = await asyncio.gather(
        *[client.post("/api/v1/expenses", json=body, headers=headers) for _ in range(5)]
    )
    statuses = sorted(r.status_code for r in responses)
    assert statuses == [200, 200, 200, 200, 201]
    assert len({r.json()["id"] for r in responses}) == 1

    listing = (await client.get("/api/v1/expenses", params={"search": "Stripe"})).json()
    assert listing["total"] == 1


@pytest.mark.asyncio
async def test_reusing_an_idempotency_key_with_a_different_body_is_rejected(client):
    cat = await _category(client)
    headers = {"Idempotency-Key": "dup-key-0002"}
    first = await client.post(
        "/api/v1/expenses",
        json={"category_id": cat["id"], "merchant": "Stripe", "amount": "42.00"},
        headers=headers,
    )
    assert first.status_code == 201

    second = await client.post(
        "/api/v1/expenses",
        json={"category_id": cat["id"], "merchant": "Stripe", "amount": "99.00"},
        headers=headers,
    )
    assert second.status_code == 422
    assert second.json()["detail"]["error"] == "idempotency_key_reused"


@pytest.mark.asyncio
@pytest.mark.parametrize("field", ["merchant", "amount", "category_id", "occurred_at", "currency"])
async def test_patch_with_explicit_null_is_rejected(client, field):
    cat = await _category(client)
    created = await _expense(client, cat["id"])
    res = await client.patch(
        f"/api/v1/expenses/{created['id']}",
        json={"version": created["version"], field: None},
    )
    assert res.status_code == 422

    unchanged = (await client.get(f"/api/v1/expenses/{created['id']}")).json()
    assert unchanged["version"] == created["version"]


@pytest.mark.asyncio
async def test_blank_merchant_is_rejected_on_create_and_update(client):
    cat = await _category(client)
    blank_create = await client.post(
        "/api/v1/expenses",
        json={"category_id": cat["id"], "merchant": "   ", "amount": "10.00"},
    )
    assert blank_create.status_code == 422

    created = await _expense(client, cat["id"], merchant="  Padded Merchant  ")
    assert created["merchant"] == "Padded Merchant"

    blank_update = await client.patch(
        f"/api/v1/expenses/{created['id']}",
        json={"version": created["version"], "merchant": "\t"},
    )
    assert blank_update.status_code == 422


class FlakyEngine(AnomalyEngine):
    def __init__(self, failures: int) -> None:
        super().__init__()
        self.remaining_failures = failures

    async def evaluate_expense(self, session, expense_id):
        if self.remaining_failures > 0:
            self.remaining_failures -= 1
            raise RuntimeError("detector backend unavailable")
        return await super().evaluate_expense(session, expense_id)


async def _outbox_for(client, expense_id):
    events = (await client.get("/api/v1/analytics/outbox", params={"limit": 100})).json()
    return [e for e in events if e["aggregate_id"] == expense_id]


@pytest.mark.asyncio
async def test_worker_retries_a_failed_event_and_then_processes_it(client, test_session_factory):
    cat = await _category(client)
    created = await _expense(client, cat["id"])
    worker = AnalyticsWorker(
        session_factory=test_session_factory,
        poll_interval=0.1,
        engine=FlakyEngine(failures=1),
        max_attempts=3,
    )

    assert await worker.process_next_batch() == 0
    [event] = await _outbox_for(client, created["id"])
    assert event["status"] == "pending"
    assert event["attempts"] == 1
    assert event["last_error"].startswith("RuntimeError: detector backend unavailable")

    assert await worker.process_next_batch() == 1
    [event] = await _outbox_for(client, created["id"])
    assert event["status"] == "processed"
    assert event["attempts"] == 2
    assert event["last_error"] is None


@pytest.mark.asyncio
async def test_worker_dead_letters_an_event_without_blocking_the_rest(client, test_session_factory):
    cat = await _category(client)
    poisoned = await _expense(client, cat["id"], merchant="Poisoned Vendor")
    worker = AnalyticsWorker(
        session_factory=test_session_factory,
        poll_interval=0.1,
        engine=FlakyEngine(failures=2),
        max_attempts=2,
    )

    await worker.process_next_batch()
    await worker.process_next_batch()
    [event] = await _outbox_for(client, poisoned["id"])
    assert event["status"] == "failed"
    assert event["attempts"] == 2
    assert "RuntimeError" in event["last_error"]

    healthy = await _expense(client, cat["id"], merchant="Healthy Vendor")
    assert await worker.drain_all_pending() == 1
    [healthy_event] = await _outbox_for(client, healthy["id"])
    assert healthy_event["status"] == "processed"
    [still_failed] = await _outbox_for(client, poisoned["id"])
    assert still_failed["status"] == "failed"


@pytest.mark.asyncio
async def test_month_to_date_budget_utilization_does_not_depend_on_window(client):
    cat = await _category(client, budget="1000.00")
    now = datetime.now(timezone.utc)
    await _expense(client, cat["id"], amount="250.00", occurred_at=now.isoformat())

    short = (await client.get("/api/v1/analytics/summary", params={"days": 7})).json()
    long = (await client.get("/api/v1/analytics/summary", params={"days": 30})).json()
    assert short["budget_utilization_pct"] == long["budget_utilization_pct"]
    assert short["budget_utilization_pct"] == pytest.approx(25.0, abs=0.1)

    categories = (await client.get("/api/v1/categories")).json()
    stats = next(c for c in categories if c["id"] == cat["id"])
    assert float(stats["current_month_spend"]) == pytest.approx(250.0)


@pytest.mark.asyncio
async def test_summary_rejects_windows_outside_seven_to_ninety_days(client):
    assert (await client.get("/api/v1/analytics/summary", params={"days": 6})).status_code == 422
    assert (await client.get("/api/v1/analytics/summary", params={"days": 91})).status_code == 422


@pytest.mark.asyncio
async def test_re_evaluating_an_expense_keeps_a_single_alert(client, worker):
    _, created, _ = await _burst_alert(client, worker)
    target = created[-1]
    before = [a for a in (await client.get("/api/v1/alerts")).json()["items"] if a["expense_id"] == target["id"]]
    assert len(before) == 1

    res = await client.patch(
        f"/api/v1/expenses/{target['id']}",
        json={"version": target["version"], "description": "Re-check"},
    )
    assert res.status_code == 200
    await worker.drain_all_pending()

    after = [a for a in (await client.get("/api/v1/alerts")).json()["items"] if a["expense_id"] == target["id"]]
    assert len(after) == 1
    assert after[0]["id"] == before[0]["id"]


@pytest.mark.asyncio
async def test_deleting_an_expense_with_an_alert_removes_the_alert(client, worker):
    _, _, alerts = await _burst_alert(client, worker)
    flagged_id = alerts[0]["expense_id"]

    res = await client.delete(f"/api/v1/expenses/{flagged_id}")
    assert res.status_code == 204
    await worker.drain_all_pending()

    remaining = {a["expense_id"] for a in (await client.get("/api/v1/alerts")).json()["items"]}
    assert flagged_id not in remaining
    events = (await client.get("/api/v1/analytics/outbox", params={"limit": 100})).json()
    assert all(e["status"] == "processed" for e in events)


@pytest.mark.asyncio
async def test_stale_alert_triage_returns_conflict(client, worker):
    _, _, alerts = await _burst_alert(client, worker)
    alert = alerts[0]

    first = await client.patch(
        f"/api/v1/alerts/{alert['id']}/triage",
        json={"status": "acknowledged", "version": alert["version"]},
    )
    assert first.status_code == 200

    stale = await client.patch(
        f"/api/v1/alerts/{alert['id']}/triage",
        json={"status": "dismissed", "version": alert["version"]},
    )
    assert stale.status_code == 409
    detail = stale.json()["detail"]
    assert detail["error"] == "alert_version_conflict"
    assert detail["current_version"] == alert["version"] + 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("header", "expected_status"),
    [('W/"v1"', 200), ('"v1"', 200), ("*", 200), ('"v2"', 412), ("garbage", 400)],
)
async def test_if_match_accepts_weak_and_wildcard_tags_and_rejects_bad_ones(client, header, expected_status):
    cat = await _category(client)
    created = await _expense(client, cat["id"])
    res = await client.patch(
        f"/api/v1/expenses/{created['id']}",
        json={"version": created["version"], "amount": "130.00"},
        headers={"If-Match": header},
    )
    assert res.status_code == expected_status, res.text
