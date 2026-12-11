import asyncio
import json
import logging
from datetime import datetime, timezone
import asyncpg
from app.config import get_settings
from app.realtime.ws_manager import WebSocketManager

logger = logging.getLogger("pulseledger.pg_listener")

HEALTH_CHECK_INTERVAL_SECONDS = 5.0
HEALTH_CHECK_TIMEOUT_SECONDS = 3.0
MAX_RECONNECT_DELAY_SECONDS = 15.0


class PostgresNotifyListener:
    def __init__(self, manager: WebSocketManager) -> None:
        self.manager = manager
        self._conn: asyncpg.Connection | None = None
        self._stop_event = asyncio.Event()
        self._lost_event = asyncio.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._has_connected_before = False

    def _to_asyncpg_dsn(self, url: str) -> str:
        return url.replace("postgresql+asyncpg://", "postgresql://")

    def _on_notify(
        self,
        connection: asyncpg.Connection,
        pid: int,
        channel: str,
        payload: str,
    ) -> None:
        if self._loop is None:
            return
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            return
        self._loop.create_task(self.manager.broadcast(data))

    def _on_termination(self, connection: asyncpg.Connection) -> None:
        logger.warning("PostgreSQL LISTEN connection terminated by the server")
        self._lost_event.set()

    async def _wait_until_unhealthy(self, conn: asyncpg.Connection) -> None:
        while not self._stop_event.is_set() and not self._lost_event.is_set():
            try:
                await asyncio.wait_for(self._lost_event.wait(), timeout=HEALTH_CHECK_INTERVAL_SECONDS)
                return
            except asyncio.TimeoutError:
                pass
            if conn.is_closed():
                return
            try:
                await asyncio.wait_for(conn.fetchval("SELECT 1"), timeout=HEALTH_CHECK_TIMEOUT_SECONDS)
            except (asyncio.TimeoutError, asyncpg.PostgresError, OSError, asyncpg.InterfaceError):
                logger.warning("PostgreSQL LISTEN connection failed its health check")
                return

    async def _announce_resync(self) -> None:
        await self.manager.broadcast(
            {
                "type": "system.resync",
                "payload": {"reason": "realtime_channel_reconnected"},
                "emitted_at": datetime.now(timezone.utc).isoformat(),
            }
        )

    async def run(self) -> None:
        settings = get_settings()
        if not settings.is_postgres:
            return
        self._loop = asyncio.get_running_loop()
        dsn = self._to_asyncpg_dsn(settings.database_url)
        delay = 1.0

        while not self._stop_event.is_set():
            self._lost_event.clear()
            try:
                self._conn = await asyncpg.connect(dsn)
                self._conn.add_termination_listener(self._on_termination)
                await self._conn.add_listener(settings.pg_notify_channel, self._on_notify)
                logger.info("Listening on PostgreSQL channel %s", settings.pg_notify_channel)
                delay = 1.0
                if self._has_connected_before:
                    await self._announce_resync()
                self._has_connected_before = True
                await self._wait_until_unhealthy(self._conn)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("PostgreSQL LISTEN connection failed: %s", exc)
            finally:
                await self._close_connection()

            if self._stop_event.is_set():
                break
            logger.info("Reconnecting PostgreSQL LISTEN in %.1fs", delay)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass
            delay = min(MAX_RECONNECT_DELAY_SECONDS, delay * 2)

    async def _close_connection(self) -> None:
        conn, self._conn = self._conn, None
        if conn is None or conn.is_closed():
            return
        try:
            await asyncio.wait_for(conn.close(), timeout=HEALTH_CHECK_TIMEOUT_SECONDS)
        except Exception:
            conn.terminate()

    def stop(self) -> None:
        self._stop_event.set()
        self._lost_event.set()
