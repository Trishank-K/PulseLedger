import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.events.contracts import EventType
from app.models import Category, CategoryBaseline, Expense, OutboxEvent

DEFAULT_CATEGORIES = [
    {
        "name": "Cloud & Infrastructure",
        "slug": "cloud-infra",
        "color": "#22D3EE",
        "icon": "cpu",
        "monthly_budget": Decimal("5200.00"),
        "alert_sensitivity": 1.1,
        "merchants": [
            ("AWS Compute", "EC2 & EKS production workloads", 240, 390),
            ("Cloudflare Enterprise", "Edge CDN & WAF traffic", 120, 195),
            ("Supabase Pro", "Managed Postgres & storage", 95, 165),
            ("Datadog Telemetry", "APM metrics & log ingestion", 180, 290),
        ],
    },
    {
        "name": "Travel & Mobility",
        "slug": "travel-mobility",
        "color": "#A78BFA",
        "icon": "plane",
        "monthly_budget": Decimal("3600.00"),
        "alert_sensitivity": 1.0,
        "merchants": [
            ("Uber Business", "Client site & airport transit", 28, 72),
            ("Delta Air Lines", "Regional client visit flight", 260, 440),
            ("Marriott Bonvoy", "Overnight conference stay", 190, 310),
            ("Lyft Corporate", "Team commute rides", 22, 58),
        ],
    },
    {
        "name": "Team Dining",
        "slug": "team-dining",
        "color": "#34D399",
        "icon": "utensils",
        "monthly_budget": Decimal("2400.00"),
        "alert_sensitivity": 1.05,
        "merchants": [
            ("Sweetgreen Catering", "Engineering lunch drop", 65, 135),
            ("Blue Bottle Coffee", "Morning standup coffee run", 24, 52),
            ("Tartine Bakery", "Design sprint breakfast", 48, 95),
            ("Nobu Downtown", "Partner hospitality dinner", 140, 230),
        ],
    },
    {
        "name": "SaaS & AI Tooling",
        "slug": "saas-tooling",
        "color": "#F59E0B",
        "icon": "layers",
        "monthly_budget": Decimal("2800.00"),
        "alert_sensitivity": 1.0,
        "merchants": [
            ("Linear Workspace", "Product roadmap seats", 96, 128),
            ("Figma Organization", "Design systems seats", 135, 180),
            ("OpenAI Platform", "Production API inference tokens", 110, 240),
            ("GitHub Enterprise", "CI runners & code seats", 145, 210),
        ],
    },
    {
        "name": "Growth & Marketing",
        "slug": "growth-marketing",
        "color": "#F472B6",
        "icon": "megaphone",
        "monthly_budget": Decimal("4000.00"),
        "alert_sensitivity": 0.95,
        "merchants": [
            ("LinkedIn Ads", "B2B pipeline campaign", 210, 360),
            ("Google Ads", "High-intent search spend", 180, 320),
            ("Vercel Sponsorship", "Developer newsletter slot", 240, 350),
            ("Webflow Hosting", "Marketing site bandwidth", 85, 140),
        ],
    },
    {
        "name": "Hardware & Ops",
        "slug": "hardware-ops",
        "color": "#60A5FA",
        "icon": "hard-drive",
        "monthly_budget": Decimal("2500.00"),
        "alert_sensitivity": 1.0,
        "merchants": [
            ("Apple Store Business", "Accessories & USB-C hubs", 75, 190),
            ("Amazon Business", "Office desk peripherals", 45, 135),
            ("FedEx Logistics", "Equipment courier shipping", 38, 92),
            ("Keychron Supply", "Mechanical keyboards", 110, 175),
        ],
    },
]

PLANTED_ANOMALIES = [
    {
        "slug": "cloud-infra",
        "merchant": "AWS GPU Cluster p4d",
        "description": "Unscheduled 8x A100 training instance left active overnight",
        "amount": Decimal("2890.00"),
        "days_ago": 2,
        "hour": 3,
        "payment_method": "corporate_card",
    },
    {
        "slug": "travel-mobility",
        "merchant": "Emirates First Class Desk",
        "description": "Last-minute international fare upgrade without pre-approval",
        "amount": Decimal("2140.00"),
        "days_ago": 5,
        "hour": 23,
        "payment_method": "corporate_card",
    },
    {
        "slug": "saas-tooling",
        "merchant": "Unknown AI Proxy Billing",
        "description": "Sudden unverified API usage surge from unfamiliar gateway",
        "amount": Decimal("1480.00"),
        "days_ago": 1,
        "hour": 2,
        "payment_method": "virtual_card",
    },
    {
        "slug": "team-dining",
        "merchant": "Le Bernardin Private Room",
        "description": "Off-hours executive banquet charge exceeding category ceiling",
        "amount": Decimal("940.00"),
        "days_ago": 8,
        "hour": 22,
        "payment_method": "corporate_card",
    },
]


async def seed_database_if_empty(session: AsyncSession) -> bool:
    existing_count = int((await session.execute(select(func.count(Category.id)))).scalar_one() or 0)
    if existing_count > 0:
        return False

    rng = random.Random(42)
    now = datetime.now(timezone.utc)
    categories_by_slug: dict[str, Category] = {}

    for cat_def in DEFAULT_CATEGORIES:
        category = Category(
            name=cat_def["name"],
            slug=cat_def["slug"],
            color=cat_def["color"],
            icon=cat_def["icon"],
            monthly_budget=cat_def["monthly_budget"],
            alert_sensitivity=cat_def["alert_sensitivity"],
        )
        session.add(category)
        await session.flush()
        session.add(CategoryBaseline(category_id=category.id))
        categories_by_slug[cat_def["slug"]] = category

    seeded_expenses: list[Expense] = []
    payment_methods = ["corporate_card", "virtual_card", "ach_transfer", "wire"]

    for day_offset in range(55, 0, -1):
        day_base = now - timedelta(days=day_offset)
        tx_today = rng.randint(1, 3)
        for _ in range(tx_today):
            cat_def = rng.choice(DEFAULT_CATEGORIES)
            category = categories_by_slug[cat_def["slug"]]
            merchant, desc, low, high = rng.choice(cat_def["merchants"])
            amount = Decimal(str(round(rng.uniform(low, high), 2)))
            hour = rng.randint(9, 18)
            minute = rng.randint(0, 59)
            occurred = day_base.replace(hour=hour, minute=minute, second=0, microsecond=0)

            expense = Expense(
                category_id=category.id,
                merchant=merchant,
                description=desc,
                amount=amount,
                currency="USD",
                payment_method=rng.choices(payment_methods, weights=[62, 24, 10, 4])[0],
                occurred_at=occurred,
                is_recurring=rng.random() < 0.28,
                version=1,
            )
            session.add(expense)
            seeded_expenses.append(expense)

    await session.flush()

    anomaly_expenses: list[Expense] = []
    for item in PLANTED_ANOMALIES:
        category = categories_by_slug[item["slug"]]
        occurred = (now - timedelta(days=item["days_ago"])).replace(
            hour=item["hour"],
            minute=rng.randint(10, 50),
            second=0,
            microsecond=0,
        )
        expense = Expense(
            category_id=category.id,
            merchant=item["merchant"],
            description=item["description"],
            amount=item["amount"],
            currency="USD",
            payment_method=item["payment_method"],
            occurred_at=occurred,
            is_recurring=False,
            version=1,
        )
        session.add(expense)
        anomaly_expenses.append(expense)

    burst_category = categories_by_slug["hardware-ops"]
    burst_base = now - timedelta(hours=3)
    for idx in range(3):
        expense = Expense(
            category_id=burst_category.id,
            merchant="MicroCenter Express Split",
            description=f"Rapid consecutive hardware purchase batch #{idx + 1}",
            amount=Decimal("295.00"),
            currency="USD",
            payment_method="virtual_card",
            occurred_at=burst_base + timedelta(minutes=idx * 14),
            is_recurring=False,
            version=1,
        )
        session.add(expense)
        anomaly_expenses.append(expense)

    await session.flush()

    for expense in anomaly_expenses:
        session.add(
            OutboxEvent(
                event_type=EventType.EXPENSE_CREATED.value,
                aggregate_id=expense.id,
                payload_json={
                    "expense_id": str(expense.id),
                    "category_id": str(expense.category_id),
                    "merchant": expense.merchant,
                    "amount": str(expense.amount),
                    "occurred_at": expense.occurred_at.isoformat(),
                    "version": expense.version,
                },
                status="pending",
            )
        )

    await session.commit()
    return True
