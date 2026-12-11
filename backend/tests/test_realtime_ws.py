import os
import tempfile
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from app.config import get_settings
from app.main import create_app


def test_websocket_live_handshake_and_ping_pong():
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    url = f"sqlite+aiosqlite:///{path}"
    os.environ["DATABASE_URL"] = url
    os.environ["AUTO_SEED_ON_EMPTY"] = "false"
    os.environ["EMBEDDED_ANALYTICS_WORKER"] = "false"
    get_settings.cache_clear()

    temp_engine = create_async_engine(url, future=True)
    temp_factory = async_sessionmaker(bind=temp_engine, class_=AsyncSession, expire_on_commit=False)
    app = create_app(db_engine=temp_engine, session_factory=temp_factory)

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws/live") as ws:
                hello = ws.receive_json()
                assert hello["type"] == "system.connected"
                assert hello["payload"]["connected_clients"] >= 1

                ws.send_text("ping")
                pong = ws.receive_json()
                assert pong["type"] == "system.pong"
    finally:
        if os.path.exists(path):
            os.remove(path)
