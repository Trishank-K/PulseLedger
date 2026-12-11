import asyncio
import json
from collections.abc import Awaitable, Callable
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import get_settings
from app.events.contracts import DomainEvent

EventHandler = Callable[[DomainEvent], Awaitable[None]]


class EventBus:
    def __init__(self) -> None:
        self._subscribers: list[EventHandler] = []
        self._wake_event: asyncio.Event | None = None

    def _get_wake_event(self) -> asyncio.Event:
        if self._wake_event is None:
            self._wake_event = asyncio.Event()
        return self._wake_event

    def subscribe(self, handler: EventHandler) -> None:
        if handler not in self._subscribers:
            self._subscribers.append(handler)

    def unsubscribe(self, handler: EventHandler) -> None:
        if handler in self._subscribers:
            self._subscribers.remove(handler)

    def signal_worker(self) -> None:
        if self._wake_event is not None:
            self._wake_event.set()

    async def wait_for_signal(self, timeout: float) -> None:
        wake = self._get_wake_event()
        try:
            await asyncio.wait_for(wake.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            pass
        finally:
            wake.clear()

    async def publish_local(self, event: DomainEvent) -> None:
        self.signal_worker()
        for handler in list(self._subscribers):
            try:
                await handler(event)
            except Exception:
                continue

    async def emit_pg_notify(self, session: AsyncSession, event: DomainEvent) -> None:
        settings = get_settings()
        if not settings.is_postgres:
            return
        payload = json.dumps(event.to_dict(), default=str)
        if len(payload.encode("utf-8")) > 7500:
            compact = DomainEvent(
                event_type=event.event_type,
                payload={"id": event.payload.get("id")},
                emitted_at=event.emitted_at,
            )
            payload = json.dumps(compact.to_dict(), default=str)
        await session.execute(
            text("SELECT pg_notify(:channel, :payload)"),
            {"channel": settings.pg_notify_channel, "payload": payload},
        )


event_bus = EventBus()
