import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.events import DomainEvent, EventType, event_bus
from app.repositories.alert_repo import AlertRepository, AlertVersionConflictError
from app.schemas.alert import AlertListResponse, AlertRead, AlertTriageRequest

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get("", response_model=AlertListResponse)
async def list_alerts(
    status_filter: str | None = Query(default=None, alias="status"),
    severity: str | None = None,
    category_id: uuid.UUID | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> AlertListResponse:
    repo = AlertRepository(db)
    rows, total, open_count, critical_count, high_count = await repo.list_alerts(
        status=status_filter,
        severity=severity,
        category_id=category_id,
        limit=limit,
        offset=offset,
    )
    return AlertListResponse(
        items=[AlertRead.model_validate(a) for a in rows],
        total=total,
        open_count=open_count,
        critical_count=critical_count,
        high_count=high_count,
    )


@router.patch("/{alert_id}/triage", response_model=AlertRead)
async def triage_alert(
    alert_id: uuid.UUID,
    payload: AlertTriageRequest,
    db: AsyncSession = Depends(get_db),
) -> AlertRead:
    repo = AlertRepository(db)
    try:
        updated = await repo.triage(alert_id, payload.status, payload.version)
    except AlertVersionConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error": "alert_version_conflict",
                "message": str(exc),
                "expected_version": exc.expected_version,
                "current_version": exc.current_version,
            },
        )

    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")

    serialized = AlertRead.model_validate(updated)
    domain_event = DomainEvent(
        event_type=EventType.ALERT_UPDATED.value,
        payload=serialized.model_dump(mode="json"),
    )
    await event_bus.emit_pg_notify(db, domain_event)
    await db.commit()
    await event_bus.publish_local(domain_event)
    return serialized
