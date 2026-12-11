import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.schemas.category import CategoryCreate, CategoryRead, CategoryUpdate, CategoryWithStats
from app.schemas.expense import MAX_UTC_OFFSET_MINUTES, MIN_UTC_OFFSET_MINUTES
from app.services.category_service import CategoryService

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[CategoryWithStats])
async def list_categories(
    tz_offset_minutes: int = Query(default=0, ge=MIN_UTC_OFFSET_MINUTES, le=MAX_UTC_OFFSET_MINUTES),
    db: AsyncSession = Depends(get_db),
) -> list[CategoryWithStats]:
    service = CategoryService(db)
    return await service.list_with_stats(tz_offset_minutes)


@router.post("", response_model=CategoryRead, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreate,
    db: AsyncSession = Depends(get_db),
) -> CategoryRead:
    service = CategoryService(db)
    try:
        return await service.create(payload)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with that name or slug already exists",
        )


@router.patch("/{category_id}", response_model=CategoryRead)
async def update_category(
    category_id: uuid.UUID,
    payload: CategoryUpdate,
    db: AsyncSession = Depends(get_db),
) -> CategoryRead:
    service = CategoryService(db)
    updated = await service.update(category_id, payload)
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    return updated
