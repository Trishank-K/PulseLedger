import asyncio
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from analytics_service.baseline_updater import BaselineUpdater
from analytics_service.worker import AnalyticsWorker
from app.api import api_router, ws_router
from app.config import get_settings
from app.database import AsyncSessionLocal, Base, engine
from app.events import DomainEvent, event_bus
from app.realtime import PostgresNotifyListener, ws_manager
from app.services.seed_service import seed_database_if_empty

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("pulseledger.api")


async def _forward_local_event_to_ws(event: DomainEvent) -> None:
    await ws_manager.broadcast(event.to_dict())


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    worker_task: asyncio.Task | None = None
    pg_listener_task: asyncio.Task | None = None
    worker = AnalyticsWorker(session_factory=AsyncSessionLocal)
    pg_listener = PostgresNotifyListener(ws_manager)

    if settings.auto_seed_on_empty:
        async with AsyncSessionLocal() as session:
            seeded = await seed_database_if_empty(session)
            if seeded:
                logger.info("Seeded initial categories and 60-day expense ledger")
                await BaselineUpdater().recompute_all(session)
                await session.commit()
        if settings.embedded_analytics_worker:
            processed = await worker.drain_all_pending()
            if processed:
                logger.info("Processed %d initial outbox events via analytics engine", processed)

    if settings.is_postgres:
        pg_listener_task = asyncio.create_task(pg_listener.run())
    else:
        event_bus.subscribe(_forward_local_event_to_ws)

    if settings.embedded_analytics_worker:
        worker_task = asyncio.create_task(worker.run_forever())

    app.state.analytics_worker = worker

    try:
        yield
    finally:
        if not settings.is_postgres:
            event_bus.unsubscribe(_forward_local_event_to_ws)
        if worker_task is not None:
            worker.stop()
            worker_task.cancel()
            try:
                await worker_task
            except asyncio.CancelledError:
                pass
        if pg_listener_task is not None:
            pg_listener.stop()
            pg_listener_task.cancel()
            try:
                await pg_listener_task
            except asyncio.CancelledError:
                pass


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["ETag"],
    )
    app.include_router(api_router)
    app.include_router(ws_router)
    return app


app = create_app()
