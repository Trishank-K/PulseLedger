import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import Category
from app.schemas.expense import ExpenseCreate, ExpenseRead
from app.services.expense_service import ExpenseService


@dataclass(frozen=True)
class SpikeScenario:
    slug: str
    merchant: str
    description: str
    amount_range: tuple[int, int]


SPIKE_SCENARIOS = (
    SpikeScenario(
        "cloud-infra",
        "AWS Bedrock Mega-Cluster",
        "Unbounded inference autoscaling burst detected in us-east-1",
        (2450, 3950),
    ),
    SpikeScenario(
        "saas-tooling",
        "Unverified Compute Gateway",
        "Anomalous off-hours API quota exhaustion spike",
        (1350, 2250),
    ),
    SpikeScenario(
        "travel-mobility",
        "NetJets Charter Standby",
        "Executive last-minute charter fee outside travel policy",
        (1950, 3100),
    ),
    SpikeScenario(
        "growth-marketing",
        "Programmatic Ad Exchange Surge",
        "Uncapped CPM bidding loop spiked daily ad budget",
        (2100, 3400),
    ),
)


class NoCategoriesError(Exception):
    pass


class SimulationService:
    def __init__(self, session: AsyncSession, rng: random.Random | None = None) -> None:
        self.session = session
        self.rng = rng or random.Random()

    def _off_hours_moment(self, utc_offset_minutes: int, now: datetime) -> datetime:
        local_tz = timezone(timedelta(minutes=utc_offset_minutes))
        local_now = now.astimezone(local_tz)
        candidate = local_now.replace(hour=2, minute=self.rng.randint(5, 55), second=0, microsecond=0)
        if candidate > local_now:
            candidate -= timedelta(days=1)
        return candidate

    async def simulate_spike(self, utc_offset_minutes: int = 0) -> ExpenseRead:
        categories = list((await self.session.execute(select(Category))).scalars().all())
        if not categories:
            raise NoCategoriesError("No categories available")

        by_slug = {c.slug: c for c in categories}
        scenario = self.rng.choice(SPIKE_SCENARIOS)
        category = by_slug.get(scenario.slug, categories[0])
        low, high = scenario.amount_range
        amount = Decimal(f"{self.rng.uniform(low, high):.2f}")
        occurred = self._off_hours_moment(utc_offset_minutes, datetime.now(timezone.utc))

        created, _ = await ExpenseService(self.session).create_expense(
            ExpenseCreate(
                category_id=category.id,
                merchant=scenario.merchant,
                description=scenario.description,
                amount=amount,
                currency="USD",
                payment_method="virtual_card",
                occurred_at=occurred,
                utc_offset_minutes=utc_offset_minutes,
                is_recurring=False,
            )
        )
        return created
