import asyncio
import json
import logging
import asyncpg
from app.config import get_settings
from app.realtime.ws_manager import WebSocketManager

logger = logging.getLogger("pulseledger.pg_listener")


class PostgresNotifyListener:
    def __init__(self, manager: WebSocketManager) -> None:
        self.manager = manager
        self._conn: asyncpg.Connection | None = None
        self._stop_event = asyncio.Event()
        self._loop: asyncio.AbstractEventLoop | None = None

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

    async def run(self) -> None:
        settings = get_settings()
        if not settings.is_postgres:
            return
        self._loop = asyncio.get_running_loop()
        dsn = self._to_asyncpg_dsn(settings.database_url)

        while not self._stop_event.is_set():
            try:
                self._conn = await asyncpg.connect(dsn)
                await self._conn.add_listener(settings.pg_notify_channel, self._on_notify)
                logger.info("Listening on PostgreSQL channel %s", settings.pg_notify_channel)
                while not self._stop_event.is_set():
                    await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.warning("PostgreSQL LISTEN connection interrupted; retrying in 2s")
                await asyncio.sleep(2.0)
            finally:
                if self._conn is not None and not self._conn.is_closed():
                    try:
                        await self._conn.close()
                    except Exception:
                        pass
                self._conn = None

    def stop(self) -> None:
        self._stop_event.set()
