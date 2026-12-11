import asyncio
import logging
import uuid
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from analytics_service.baseline_updater import BaselineUpdater
from analytics_service.engine import AlertOutcome, AnomalyEngine
from app.config import get_settings
from app.database import AsyncSessionLocal
from app.events import DomainEvent, EventType, event_bus
from app.models import OutboxEvent
from app.schemas.alert import AlertRead

logger = logging.getLogger("pulseledger.analytics_worker")

MAX_ERROR_LENGTH = 2000


def _describe_error(exc: BaseException) -> str:
    return f"{type(exc).__name__}: {exc}"[:MAX_ERROR_LENGTH]


def _alert_event(outcome: AlertOutcome) -> DomainEvent:
    if outcome.action == "cleared" or outcome.alert is None:
        return DomainEvent(
            event_type=EventType.ALERT_CLEARED.value,
            payload={"id": str(outcome.alert_id), "expense_id": str(outcome.expense_id)},
        )
    event_type = (
        EventType.ALERT_CREATED.value if outcome.action == "created" else EventType.ALERT_UPDATED.value
    )
    return DomainEvent(
        event_type=event_type,
        payload=AlertRead.model_validate(outcome.alert).model_dump(mode="json"),
    )


class AnalyticsWorker:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] = AsyncSessionLocal,
        poll_interval: float | None = None,
        engine: AnomalyEngine | None = None,
        max_attempts: int | None = None,
    ) -> None:
        settings = get_settings()
        self.session_factory = session_factory
        self.poll_interval = poll_interval or settings.analytics_poll_interval_seconds
        self.max_attempts = max_attempts or settings.analytics_max_attempts
        self.engine = engine or AnomalyEngine()
        self.baseline_updater = BaselineUpdater()
        self._stop_event = asyncio.Event()

    def stop(self) -> None:
        self._stop_event.set()
        event_bus.signal_worker()

    async def process_next_batch(self, batch_size: int = 20) -> int:
        processed_count = 0
        settings = get_settings()

        async with self.session_factory() as session:
            stmt = (
                select(OutboxEvent)
                .where(OutboxEvent.status == "pending")
                .order_by(OutboxEvent.created_at.asc())
                .limit(batch_size)
            )
            if settings.is_postgres:
                stmt = stmt.with_for_update(skip_locked=True)

            events = list((await session.execute(stmt)).scalars().all())
            if not events:
                return 0

            emitted_events: list[DomainEvent] = []
            for ev in events:
                ev.status = "processing"
                ev.attempts += 1
                await session.flush()
                try:
                    async with session.begin_nested():
                        new_events = await self._handle_event(session, ev)
                except Exception as exc:
                    await session.refresh(ev)
                    dead_letter = ev.attempts >= self.max_attempts
                    ev.status = "failed" if dead_letter else "pending"
                    ev.last_error = _describe_error(exc)
                    await session.flush()
                    logger.warning(
                        "Outbox event %s (%s) failed on attempt %d/%d%s: %s",
                        ev.id,
                        ev.event_type,
                        ev.attempts,
                        self.max_attempts,
                        " and was dead-lettered" if dead_letter else "",
                        ev.last_error,
                    )
                    continue

                emitted_events.extend(new_events)
                ev.status = "processed"
                ev.processed_at = datetime.now(timezone.utc)
                ev.last_error = None
                processed_count += 1

            for domain_ev in emitted_events:
                await event_bus.emit_pg_notify(session, domain_ev)

            await session.commit()

            for domain_ev in emitted_events:
                await event_bus.publish_local(domain_ev)

        return processed_count

    async def _baseline_event(self, session: AsyncSession, category_id: uuid.UUID) -> DomainEvent:
        baseline = await self.baseline_updater.recompute_category(session, category_id)
        return DomainEvent(
            event_type=EventType.BASELINE_UPDATED.value,
            payload={
                "category_id": str(category_id),
                "median_amount": str(baseline.median_amount),
                "p95_amount": str(baseline.p95_amount),
                "monthly_spend": str(baseline.monthly_spend),
            },
        )

    async def _handle_event(
        self,
        session: AsyncSession,
        event: OutboxEvent,
    ) -> list[DomainEvent]:
        outbound: list[DomainEvent] = []
        payload = event.payload_json or {}
        category_id_raw = payload.get("category_id")
        category_id = uuid.UUID(category_id_raw) if category_id_raw else None

        if event.event_type in {
            EventType.EXPENSE_CREATED.value,
            EventType.EXPENSE_UPDATED.value,
        }:
            outcome = await self.engine.evaluate_expense(session, uuid.UUID(payload["expense_id"]))
            if category_id is not None:
                outbound.append(await self._baseline_event(session, category_id))
            if outcome is not None:
                outbound.append(_alert_event(outcome))
        elif event.event_type == EventType.EXPENSE_DELETED.value:
            if category_id is not None:
                outbound.append(await self._baseline_event(session, category_id))

        return outbound

    async def drain_all_pending(self) -> int:
        total = 0
        while True:
            batch = await self.process_next_batch(batch_size=25)
            total += batch
            if batch == 0:
                break
        return total

    async def run_forever(self) -> None:
        logger.info("Analytics worker started (poll_interval=%.2fs)", self.poll_interval)
        while not self._stop_event.is_set():
            try:
                count = await self.process_next_batch()
                if count == 0:
                    await event_bus.wait_for_signal(self.poll_interval)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("Analytics worker loop encountered an error")
                await asyncio.sleep(self.poll_interval)


async def _run_standalone() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    worker = AnalyticsWorker()
    async with AsyncSessionLocal() as session:
        await worker.baseline_updater.recompute_all(session)
        await session.commit()
    await worker.run_forever()


if __name__ == "__main__":
    asyncio.run(_run_standalone())
