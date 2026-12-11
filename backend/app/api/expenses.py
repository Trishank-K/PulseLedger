import uuid
from datetime import datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.repositories.expense_repo import VersionConflictError
from app.schemas.expense import (
    ExpenseCreate,
    IdempotencyConflictDetail,
    ExpenseListResponse,
    ExpenseRead,
    ExpenseUpdate,
    VersionConflictDetail,
)
from app.services.expense_service import (
    ExpenseService,
    IdempotencyConflictError,
    serialize_expense,
)

router = APIRouter(prefix="/expenses", tags=["expenses"])


def parse_if_match(if_match: str) -> int | None:
    tag = if_match.strip()
    if tag == "*":
        return None
    if tag.startswith("W/"):
        tag = tag[2:].strip()
    tag = tag.strip('"').strip()
    if tag[:1] in {"v", "V"}:
        tag = tag[1:]
    if not tag.isdigit():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='If-Match must be an entity tag such as "v3"',
        )
    return int(tag)


@router.get("", response_model=ExpenseListResponse)
async def list_expenses(
    category_id: uuid.UUID | None = None,
    search: str | None = None,
    anomalies_only: bool = False,
    min_amount: Decimal | None = Query(default=None, ge=0),
    max_amount: Decimal | None = Query(default=None, ge=0),
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> ExpenseListResponse:
    service = ExpenseService(db)
    return await service.list_expenses(
        category_id=category_id,
        search=search,
        anomalies_only=anomalies_only,
        min_amount=min_amount,
        max_amount=max_amount,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
        offset=offset,
    )


@router.get("/{expense_id}", response_model=ExpenseRead)
async def get_expense(
    expense_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> ExpenseRead:
    service = ExpenseService(db)
    expense = await service.get_expense(expense_id)
    if expense is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found")
    response.headers["ETag"] = f'"v{expense.version}"'
    return expense


@router.post("", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
async def create_expense(
    payload: ExpenseCreate,
    response: Response,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
) -> ExpenseRead:
    if idempotency_key is not None:
        header_key = idempotency_key.strip()
        if not header_key or len(header_key) > 128:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Idempotency-Key must be 1-128 characters",
            )
        if payload.idempotency_key and payload.idempotency_key != header_key:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Idempotency-Key header does not match idempotency_key in the body",
            )
        payload = payload.model_copy(update={"idempotency_key": header_key})

    service = ExpenseService(db)
    try:
        expense, created = await service.create_expense(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except IdempotencyConflictError as conflict:
        detail = IdempotencyConflictDetail(
            message=str(conflict),
            idempotency_key=conflict.idempotency_key,
            existing_record=serialize_expense(conflict.existing),
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=detail.model_dump(mode="json"),
        )

    response.headers["ETag"] = f'"v{expense.version}"'
    if not created:
        response.status_code = status.HTTP_200_OK
    return expense


@router.patch("/{expense_id}", response_model=ExpenseRead)
async def update_expense(
    expense_id: uuid.UUID,
    payload: ExpenseUpdate,
    response: Response,
    if_match: str | None = Header(default=None, alias="If-Match"),
    db: AsyncSession = Depends(get_db),
) -> ExpenseRead:
    if if_match:
        expected = parse_if_match(if_match)
        if expected is not None and expected != payload.version:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail="If-Match header does not match payload version",
            )

    service = ExpenseService(db)
    try:
        updated = await service.update_expense(expense_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except VersionConflictError as conflict:
        detail = VersionConflictDetail(
            message=(
                f"Expense was modified concurrently (expected v{conflict.expected_version}, "
                f"server is at v{conflict.current_record.version})."
            ),
            expected_version=conflict.expected_version,
            current_version=conflict.current_record.version,
            current_record=serialize_expense(conflict.current_record),
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=detail.model_dump(mode="json"),
        )

    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found")
    response.headers["ETag"] = f'"v{updated.version}"'
    return updated


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_expense(
    expense_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    service = ExpenseService(db)
    deleted = await service.delete_expense(expense_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found")
