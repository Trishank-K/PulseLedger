from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import get_settings
from app.database import get_db
from app.realtime import ws_manager

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)) -> dict:
    settings = get_settings()
    await db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "database": "postgresql" if settings.is_postgres else "sqlite",
        "worker_mode": "embedded" if settings.embedded_analytics_worker else "standalone",
        "ws_connected_clients": ws_manager.active_count,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
