import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import DateTime, Float, Numeric, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    color: Mapped[str] = mapped_column(String(16), nullable=False)
    icon: Mapped[str] = mapped_column(String(40), nullable=False)
    monthly_budget: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    alert_sensitivity: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    expenses = relationship("Expense", back_populates="category", lazy="select")
    baseline = relationship("CategoryBaseline", back_populates="category", uselist=False, lazy="select")
    alerts = relationship("AnomalyAlert", back_populates="category", lazy="select")
