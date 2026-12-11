import gc
import os
import tempfile
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

os.environ["AUTO_SEED_ON_EMPTY"] = "false"
os.environ["EMBEDDED_ANALYTICS_WORKER"] = "false"

from analytics_service.worker import AnalyticsWorker
from app.config import get_settings
from app.database import Base, get_db
from app.main import create_app


@pytest_asyncio.fixture
async def test_session_factory():
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    url = f"sqlite+aiosqlite:///{path}"
    os.environ["DATABASE_URL"] = url
    get_settings.cache_clear()

    engine = create_async_engine(url, future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    try:
        yield factory
    finally:
        await engine.dispose()
        gc.collect()
        if os.path.exists(path):
            os.remove(path)


@pytest_asyncio.fixture
async def worker(test_session_factory):
    return AnalyticsWorker(session_factory=test_session_factory, poll_interval=0.1)


@pytest_asyncio.fixture
async def client(test_session_factory):
    app = create_app()

    async def override_get_db():
        async with test_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
