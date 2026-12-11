from fastapi import APIRouter
from app.api.health import router as health_router
from app.api.categories import router as categories_router
from app.api.expenses import router as expenses_router
from app.api.alerts import router as alerts_router
from app.api.analytics import router as analytics_router
from app.api.ws import router as ws_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health_router)
api_router.include_router(categories_router)
api_router.include_router(expenses_router)
api_router.include_router(alerts_router)
api_router.include_router(analytics_router)

__all__ = ["api_router", "ws_router"]
