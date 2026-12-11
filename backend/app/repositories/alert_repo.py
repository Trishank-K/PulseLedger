import uuid
from datetime import datetime, timezone
from sqlalchemy import desc, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from app.models import AnomalyAlert


class AlertVersionConflictError(Exception):
    def __init__(self, expected_version: int, current_version: int) -> None:
        self.expected_version = expected_version
        self.current_version = current_version
        super().__init__(
            f"Alert version conflict: expected {expected_version}, current {current_version}"
        )


class AlertRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, alert_id: uuid.UUID) -> AnomalyAlert | None:
        result = await self.session.execute(
            select(AnomalyAlert)
            .options(selectinload(AnomalyAlert.expense), selectinload(AnomalyAlert.category))
            .where(AnomalyAlert.id == alert_id)
        )
        return result.scalar_one_or_none()

    async def list_alerts(
        self,
        *,
        status: str | None = None,
        severity: str | None = None,
        category_id: uuid.UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[AnomalyAlert], int, int, int, int]:
        stmt = select(AnomalyAlert).options(
            selectinload(AnomalyAlert.expense),
            selectinload(AnomalyAlert.category),
        )
        count_stmt = select(func.count(AnomalyAlert.id))

        conditions = []
        if status and status != "all":
            conditions.append(AnomalyAlert.status == status)
        if severity and severity != "all":
            conditions.append(AnomalyAlert.severity == severity)
        if category_id is not None:
            conditions.append(AnomalyAlert.category_id == category_id)

        if conditions:
            stmt = stmt.where(*conditions)
            count_stmt = count_stmt.where(*conditions)

        total = int((await self.session.execute(count_stmt)).scalar_one() or 0)
        open_count = int(
            (
                await self.session.execute(
                    select(func.count(AnomalyAlert.id)).where(AnomalyAlert.status == "open")
                )
            ).scalar_one()
            or 0
        )
        critical_count = int(
            (
                await self.session.execute(
                    select(func.count(AnomalyAlert.id)).where(
                        AnomalyAlert.status == "open",
                        AnomalyAlert.severity == "critical",
                    )
                )
            ).scalar_one()
            or 0
        )
        high_count = int(
            (
                await self.session.execute(
                    select(func.count(AnomalyAlert.id)).where(
                        AnomalyAlert.status == "open",
                        AnomalyAlert.severity == "high",
                    )
                )
            ).scalar_one()
            or 0
        )

        rows = await self.session.execute(
            stmt.order_by(desc(AnomalyAlert.created_at)).limit(limit).offset(offset)
        )
        return list(rows.scalars().all()), total, open_count, critical_count, high_count

    async def triage(
        self,
        alert_id: uuid.UUID,
        status: str,
        expected_version: int,
    ) -> AnomalyAlert | None:
        existing = await self.get_by_id(alert_id)
        if existing is None:
            return None

        resolved_at = (
            datetime.now(timezone.utc) if status in {"acknowledged", "dismissed", "resolved"} else None
        )
        stmt = (
            update(AnomalyAlert)
            .where(AnomalyAlert.id == alert_id, AnomalyAlert.version == expected_version)
            .values(
                status=status,
                resolved_at=resolved_at,
                version=AnomalyAlert.version + 1,
            )
        )
        result = await self.session.execute(stmt)
        if result.rowcount == 0:
            self.session.expire_all()
            current = await self.get_by_id(alert_id)
            if current is None:
                return None
            raise AlertVersionConflictError(expected_version, current.version)

        await self.session.commit()
        self.session.expire_all()
        return await self.get_by_id(alert_id)
