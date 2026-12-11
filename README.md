# PulseLedger — Live Expense Tracker with Decoupled ML Anomaly Alerts

**PulseLedger** is a full-stack, event-driven live expense tracking and anomaly intelligence platform built with **React + TypeScript**, **FastAPI**, **PostgreSQL**, **WebSockets**, and a **decoupled hybrid ML/statistical anomaly analytics service**.

Rather than embedding alerting rules inside CRUD route handlers, PulseLedger separates transaction persistence from anomaly intelligence via the **Transactional Outbox Pattern**, processes events asynchronously in an independent analytics service (`analytics_service`), and streams live ledger mutations and anomaly alerts to all connected dashboards over **WebSockets** backed by **PostgreSQL `LISTEN/NOTIFY`**.

---

## Summary of What Works

- **Persistent Relational Storage (PostgreSQL + Alembic)**: Normalized 5-table schema (`categories`, `expenses`, `anomaly_alerts`, `category_baselines`, `outbox_events`) with Alembic migrations and automatic 55-day realistic seed data.
- **Full RESTful CRUD API**: Create, filter, search, update, and delete expenses and categories, with idempotency keys (`Idempotency-Key`) preventing duplicate writes on retries.
- **Strict Separation of Concerns**: Core CRUD routes and `ExpenseService` contain **zero** anomaly detection logic. All detection, baseline calculation, and forecasting live in the standalone `backend/analytics_service` package (deployable as its own `analytics-worker` Docker container).
- **Hybrid ML + Statistical + Rule-Based Anomaly Engine**:
  1. **Modified Z-Score (Median + MAD)** — robust against historical outliers skewing mean/variance.
  2. **Transductive Isolation Forest (`scikit-learn`)** — 7-feature behavioral ML model (`log1p(amount)`, ratio to category median, cyclical local hour-of-day `sin`/`cos`, local day-of-week, off-hours flag, merchant rarity). Timing features use the wall-clock time where the expense happened, not UTC.
  3. **Velocity & Split-Transaction Burst Guard** — detects rapid consecutive charges in a rolling 2-hour window.
  4. **Monthly Budget Guard** — detects single-charge dominance and category budget ceiling breaches.
- **7-Day Spend Forecaster**: Exponential Moving Average (EMA) blended with exponentially weighted linear trend and a heuristic uncertainty band that widens with the horizon (a visual guide, not a calibrated statistical interval).
- **Real-Time WebSockets (`/ws/live`)**: Auto-reconnecting WebSocket hub with live latency heartbeat, client counter, toast notifications, cross-process broadcast via PostgreSQL `LISTEN/NOTIFY`, and a full snapshot refresh after every reconnect so nothing missed while offline stays hidden.
- **Concurrency & Race-Condition Protection**: Optimistic locking (`version` column + `ETag` / `If-Match` headers) returning structured `409 Conflict` responses with conflict-resolution UX, race-safe idempotency keys, plus `SELECT ... FOR UPDATE SKIP LOCKED` and per-event savepoints with retry and dead-lettering in the analytics outbox consumer.
- **Interactive Observatory Dashboard**:
  - Live telemetry KPI bento with SVG Anomaly Risk Gauge and 7-day forecast.
  - Multi-layer Spend Pulse chart (observed spend, 7-day rolling baseline, crimson anomaly beacons, 7-day forecast band).
  - Category radial budget rings with click-to-filter integration.
  - Real-time Anomaly Radar with forensic multi-detector breakdown modal and one-click Acknowledge/Dismiss triage.
  - Slide-over Expense Drawer with live **Pre-Flight ML Risk Preview** and **409 Conflict Resolution** banner.
  - Expense dates entered in your local time, a two-click delete confirmation, keyboard-accessible dialogs (Escape to close, focus trapping), labelled icon buttons, visible focus rings and reduced-motion support.
  - One-click **Inject Anomaly Spike** button and **Concurrency & Outbox Lab** modal to test concurrent `PATCH` race conditions and inspect outbox/WebSocket telemetry live.
- **Full Docker Compose Stack**: One-command startup for `postgres`, `api`, standalone `analytics-worker`, and `frontend` (Nginx reverse proxy with WebSocket upgrade).

---

## System Architecture & Separation of Concerns

```mermaid
flowchart LR
    UI["React Observatory UI\n(Vite + TypeScript + Recharts)"]
    API["FastAPI Core CRUD API\n(app/api + app/services)"]
    PG[("PostgreSQL 16\nexpenses, categories,\ncategory_baselines,\nanomaly_alerts,\noutbox_events")]
    WORKER["Decoupled Analytics Service\n(analytics_service/worker.py)\nMAD + IsolationForest ML +\nVelocity + Budget Guard"]
    WS["WebSocket Hub + PG LISTEN\n(/ws/live)"]

    UI -->|"REST + ETag/If-Match\n+ Idempotency-Key"| API
    API -->|"Single ACID Tx:\nWrite Expense +\nInsert OutboxEvent"| PG
    PG -->|"SELECT ... FOR UPDATE\nSKIP LOCKED"| WORKER
    WORKER -->|"Persist AnomalyAlert +\nUpdate CategoryBaseline +\nMark Outbox Processed"| PG
    WORKER -->|"pg_notify('pulseledger_events')"| PG
    PG -->|"asyncpg LISTEN"| WS
    WS -->|"Live JSON Frames\n(expense.*, alert.*, baseline.*)"| UI
```

### Why This Boundary Matters
- **CRUD (`backend/app/api/expenses.py`, `backend/app/services/expense_service.py`)** has a single responsibility: validate input, enforce concurrency/idempotency, persist the expense, and insert an `OutboxEvent` in the **same database transaction**. It never imports `scikit-learn`, `numpy`, or any detector rule.
- **Analytics (`backend/analytics_service/`)** is an independent Python package with its own process entrypoint (`python -m analytics_service.worker`) and container image (`backend/Dockerfile.worker`). It can be scaled horizontally, restarted, or upgraded with new ML models without touching or slowing down CRUD write latency.
- **Zero Dual-Write Loss**: Because the expense write and the `outbox_events` insert happen inside one PostgreSQL transaction, an expense can never be committed without also guaranteeing an anomaly evaluation event (unlike fire-and-forget background threads or uncoordinated broker publishes).

---

## Data Model (ER Diagram)

```mermaid
erDiagram
    CATEGORIES ||--o{ EXPENSES : classifies
    CATEGORIES ||--|| CATEGORY_BASELINES : summarizes
    CATEGORIES ||--o{ ANOMALY_ALERTS : scopes
    EXPENSES ||--o{ ANOMALY_ALERTS : triggers

    CATEGORIES {
        uuid id PK
        string name UK
        string slug UK
        string color
        string icon
        numeric monthly_budget
        float alert_sensitivity
        timestamptz created_at
    }

    EXPENSES {
        uuid id PK
        uuid category_id FK
        string merchant
        string description
        numeric amount
        string currency
        string payment_method
        timestamptz occurred_at
        int utc_offset_minutes
        boolean is_recurring
        string idempotency_key UK
        int version
        timestamptz created_at
        timestamptz updated_at
    }

    ANOMALY_ALERTS {
        uuid id PK
        uuid expense_id FK
        uuid category_id FK
        string severity
        string status
        float anomaly_score
        string primary_detector
        string title
        text reason
        json signals_json
        numeric expected_amount
        numeric actual_amount
        int version
        timestamptz created_at
        timestamptz resolved_at
    }

    CATEGORY_BASELINES {
        uuid category_id PK,FK
        int sample_count
        numeric mean_amount
        numeric median_amount
        numeric mad_amount
        numeric std_amount
        numeric p95_amount
        numeric monthly_spend
        timestamptz updated_at
    }

    OUTBOX_EVENTS {
        uuid id PK
        string event_type
        uuid aggregate_id
        json payload_json
        string status
        int attempts
        text last_error
        timestamptz created_at
        timestamptz processed_at
    }
```

### Key Indexing & Integrity Decisions
- **`expenses`**: Composite index `(category_id, occurred_at)` accelerates category lookback windows for MAD and velocity detectors; unique `idempotency_key` enforces retry deduplication; `version` enables atomic optimistic locking.
- **`expenses.utc_offset_minutes`**: `occurred_at` is stored in UTC alongside the offset the expense was recorded in (`-840..840`), so detectors and month boundaries can use the local wall-clock time. A `CHECK` also keeps `amount > 0`.
- **`anomaly_alerts`**: One alert per expense (unique `expense_id`), cascading on expense deletion, with `CHECK` constraints on `severity` and `status`, structured `signals_json` for forensic auditability and `version` for race-free alert triage across multiple analysts.
- **`category_baselines`**: Materialized 1:1 statistical summary updated asynchronously by `BaselineUpdater` so dashboard reads stay fast without re-scanning all historical rows.
- **`outbox_events`**: Composite index `(status, created_at)` allows workers to claim pending rows cleanly via `FOR UPDATE SKIP LOCKED`.

---

## Decoupled Anomaly Detection & Forecasting Model

Every `expense.created` and `expense.updated` outbox event is evaluated by `AnomalyEngine` (`backend/analytics_service/engine.py`), which executes four independent detectors implementing `BaseDetector`:

| Detector | Weight | Method & Signal Logic |
| --- | --- | --- |
| **`ModifiedZScoreDetector`** | `0.38` | Computes category Median and Median Absolute Deviation (MAD): $M_i = 0.6745 \cdot \frac{x_i - \tilde{x}}{\text{MAD}}$. Immune to prior spikes distorting mean/std. Triggers when $M_i \ge \frac{3.2}{\text{sensitivity}}$ and spend is $\ge 1.85\times$ category median. Falls back to a cold-start budget-share guard when `< 4` prior samples exist. |
| **`IsolationForestDetector`** | `0.32` | Unsupervised `scikit-learn` `IsolationForest` (`n_estimators=100`, `contamination=0.05`) fitted transductively over the 90-day history plus candidate transaction (`>= 15` samples). Uses 7 behavioral features: `log1p(amount)`, `amount / category_median`, `sin(2π·hour/24)`, `cos(2π·hour/24)`, `day_of_week`, `is_off_hours`, and `merchant_rarity`. Compares candidate `score_samples` against training distribution (`isolation_z`) gated by behavioral deviation to avoid false positives on routine in-band charges. |
| **`VelocityBurstDetector`** | `0.16` | Inspects a rolling 2-hour window around `occurred_at`. Triggers on `>= 3` charges to the same merchant (split-transaction / card-testing pattern) or `>= 4` charges in the same category within 2 hours. |
| **`BudgetGuardDetector`** | `0.14` | Evaluates current-month cumulative spend against `category.monthly_budget`. Triggers when category utilization breaches `100%`, nears ceiling (`>= 88%` with a `>= 15%` charge), or when a single transaction consumes `>= 40%` of the monthly budget. |

### Score Fusion & Severity Mapping
- Each detector emits a normalized `DetectionSignal(score: 0..100, triggered: bool, metrics: dict)`.
- Composite score combines weighted detector energy with a multi-detector consensus bonus (`+9.5` per additional triggered detector, capped at `+18`, final score `0..100`).
- **Corroboration rule**: a single Isolation Forest signal on its own is capped at `78` and can never be `critical`. A score is corroborated when at least two detectors trigger, or when the Modified Z-Score or Budget Guard triggers with a score of `70` or more.
- Severity tiers: `critical` (corroborated and `>= 82`, or `>= 72` with `>= 2` detectors agreeing), `high` (`>= 65`), `medium` (`>= 48`), `low` (`>= 44`).
- Each expense has at most one alert. On `expense.updated` the alert is updated in place (keeping its triage status), and if the corrected expense (e.g., `$2500` fixed to `$250`) is no longer anomalous, an open alert is removed and an `alert.cleared` event is broadcast.
- Isolation Forest fitting runs in a worker thread (`asyncio.to_thread`) so it never blocks the event loop.

### 7-Day Spend Forecaster
`SpendForecaster` (`backend/analytics_service/forecaster.py`) blends an Exponential Moving Average (`alpha=0.22`, 65% weight) with a clipped, exponentially weighted linear trend (`np.polyfit`, 35% weight) across observed daily totals. The `lower_bound` / `upper_bound` band is a heuristic spread (the larger of `0.7 x` the trend residual standard deviation, `16%` of the median day, or `$25`) that widens by `6%` per forecast day. It conveys rough uncertainty and is not a calibrated confidence interval.

---

## Ideation Analysis: Real-Time Strategy (WebSockets vs. Polling vs. SSE)

### Trade-Off Comparison

| Dimension | Short Polling (`GET` every N sec) | Long Polling | Server-Sent Events (SSE) | WebSockets (`/ws/live`) |
| --- | --- | --- | --- | --- |
| **Alert Latency** | High (average $N/2$ seconds delay) | Low (near real-time) | Very Low (push over HTTP) | **Lowest** (sub-50ms full-duplex push) |
| **Network & DB Load** | Poor at scale: $C$ clients $\times$ $1/N$ req/s even when idle; repeated HTTP headers + DB queries | Moderate: constant connection re-establishment overhead | Low: one-way persistent stream | **Very Low when idle**: single TCP frame heartbeat; traffic proportional to actual mutations |
| **Directionality** | Client-pull only | Client-pull only | Server $\to$ Client only | **Full-duplex** (supports live heartbeats, latency measurement, subscription filters, collaborative cursors) |
| **Infrastructure / Proxies** | Works everywhere, trivially stateless | Can exhaust worker threads if not async | Native HTTP/2 multiplexing; easy reconnect with `Last-Event-ID` | Requires `Upgrade: websocket` proxy support (configured in `frontend/nginx.conf`), sticky or pub/sub fan-out across API pods |
| **Failure / Catch-Up** | Self-healing on next poll | Reconnects and re-queries | Auto-reconnects; needs missed-event replay | Requires explicit exponential backoff reconnect + snapshot resync on reconnect |

### Why PulseLedger Uses WebSockets + Event Bus + Snapshot Sync
1. **Immediate Anomaly Awareness**: Finance/ops teams need an anomalous `$2,890` overnight GPU spike to surface on the Anomaly Radar the moment the decoupled analytics worker finishes scoring (~50–200ms), not 15–30 seconds later on the next poll tick.
2. **Decoupled Cross-Process Fan-Out**: Because the analytics engine runs in a separate process (`analytics-worker`), it cannot directly call `ws_manager.broadcast()` inside the API process. Instead:
   - `analytics-worker` commits the `AnomalyAlert` and executes `SELECT pg_notify('pulseledger_events', payload)` inside PostgreSQL.
   - Each FastAPI API instance runs a dedicated `asyncpg` `LISTEN pulseledger_events` listener (`PostgresNotifyListener`) that immediately broadcasts incoming JSON frames to all connected WebSocket clients.
3. **Graceful Degradation & Resync**: WebSocket connections inevitably drop during laptop sleeps or deploys. `LiveStreamClient` implements exponential backoff reconnection + 15-second `ping`/`pong` RTT monitoring (closing a socket that misses a pong for 10 seconds), ignores frames from stale sockets, and triggers a debounced REST snapshot refresh on state-mutating events. After every reconnect, and whenever the API broadcasts `system.resync` (sent when its PostgreSQL `LISTEN` connection is re-established), the dashboard re-fetches the full snapshot so events missed while offline are caught up.
4. **When Polling or SSE Would Be Better**:
   - If the dashboard only needed server-to-client alert push behind strict corporate proxies that block `Upgrade: websocket`, **SSE** would be simpler and natively HTTP/2-multiplexed.
   - If updates were coarse (e.g., daily accounting batch summaries) with 100k+ low-engagement tabs, **conditional HTTP polling with `ETag` / `If-None-Match`** would reduce open socket memory overhead dramatically.
   - Beyond ~10k concurrent WebSocket clients or >500 events/sec across many API replicas, PostgreSQL `LISTEN/NOTIFY` (8 KB payload cap, single-node bottleneck) should be swapped at the `EventBus` interface for **Redis Pub/Sub / Redis Streams** or **NATS / Kafka**.

---

## Concurrency & Race-Condition Handling

PulseLedger addresses three distinct concurrency hazards at the database and API layers:

1. **Lost Updates on Concurrent Edits (Optimistic Locking)**:
   - Every `expenses` row carries an integer `version` (starting at `1`), exposed both in JSON and as an HTTP `ETag: "v{version}"` header.
   - `PATCH /api/v1/expenses/{id}` executes an atomic conditional update:
     ```sql
     UPDATE expenses
     SET ..., version = version + 1, updated_at = NOW()
     WHERE id = :id AND version = :expected_version;
     ```
   - If two users or tabs edit the same expense simultaneously, PostgreSQL's row-level MVCC write lock serializes the two `UPDATE` statements: the first succeeds (`rowcount = 1`, increments to `v2`), and the second sees `rowcount = 0`.
   - The API immediately returns **HTTP `409 Conflict`** containing `expected_version`, `current_version`, and the full `current_record`. The React drawer displays a **Conflict Resolution Banner** letting the user reload server state or intentionally overwrite on the new version — never silently clobbering changes.
   - Alert triage (`PATCH /api/v1/alerts/{id}/triage`) uses the exact same optimistic locking pattern so two analysts cannot overwrite each other's triage decision.
   - You can verify this live in the UI via **Concurrency & Outbox Lab -> Fire Concurrent Writes**, or via `backend/tests/test_concurrency.py`.

2. **Duplicate Creation on Retries / Double-Clicks (Idempotency Keys)**:
   - `POST /api/v1/expenses` accepts an `Idempotency-Key` header (backed by a unique constraint on `expenses.idempotency_key`). Retrying the same request returns the original resource with `200 OK` instead of double-charging the ledger.
   - Concurrent duplicates are race-safe: the insert runs inside a savepoint, and the loser of the unique-constraint race re-reads and replays the winner's row instead of failing with a `500`.
   - Reusing a key with a different body returns `422` with `error: "idempotency_key_reused"` rather than silently returning an unrelated expense.

3. **Competing Analytics Workers (Transactional Outbox + `SKIP LOCKED`)**:
   - When multiple `analytics-worker` instances run concurrently, each claims pending outbox rows with:
     ```sql
     SELECT * FROM outbox_events
     WHERE status = 'pending'
     ORDER BY created_at ASC
     LIMIT 20
     FOR UPDATE SKIP LOCKED;
     ```
   - `SKIP LOCKED` ensures two worker replicas never process the same outbox event simultaneously or block on each other's locks.
   - Each event is handled inside its own savepoint. A failure rolls back only that event's work, stores `last_error`, and returns it to `pending`; after `ANALYTICS_MAX_ATTEMPTS` (default `3`) it is dead-lettered as `failed`, while the rest of the batch still commits.

---

## Running Locally & With Docker

### Option 1: One-Command Full Stack via Docker Compose (Recommended)

Starts **PostgreSQL 16**, **FastAPI API** (auto-runs Alembic migrations + seeds 55 days of sample ledger data), standalone **Analytics Worker**, and the **React + Nginx** dashboard. The worker and frontend wait for the API health check, so migrations always finish before anything else touches the schema:

```bash
cp .env.example .env
docker compose up --build
```

- **Dashboard UI**: [http://localhost:3000](http://localhost:3000)
- **FastAPI Swagger Docs**: [http://localhost:8000/docs](http://localhost:8000/docs)
- **Health Telemetry**: [http://localhost:8000/api/v1/health](http://localhost:8000/api/v1/health)

### Option 2: Local Development Setup

#### 1. Start PostgreSQL & Configure Environment
Ensure PostgreSQL is running locally (or run just the DB container via `docker compose up -d postgres`), then copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

#### 2. Backend API & Migrations
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

> Alembic owns the schema. If you already have a database from an earlier version, run `alembic upgrade head` again to add `utc_offset_minutes` and the alert integrity constraints (migration `0002`). Tables are only auto-created when `DATABASE_URL` points at SQLite; if an old local SQLite file predates this change, delete it and let it be recreated.

> By default in `.env.example`, `EMBEDDED_ANALYTICS_WORKER=true` starts the decoupled `AnalyticsWorker` loop inside the API lifespan for convenient single-terminal development. To run the analytics worker as a completely separate OS process locally, set `EMBEDDED_ANALYTICS_WORKER=false` and run in a second terminal:
> ```bash
> cd backend
> python -m analytics_service.worker
> ```

#### 3. Frontend Dashboard
```bash
cd frontend
npm install
npm run dev
```
Open [http://localhost:5173](http://localhost:5173).

#### 4. Run Automated Backend Tests
The test suite verifies full CRUD, idempotency (including concurrent duplicates and reused keys), explicit-null and blank-merchant validation, concurrent optimistic-locking `409 Conflict` for expenses and alert triage, decoupled MAD + `IsolationForest` ML + velocity burst detection, local-time scoring, the single-detector severity cap, worker retry and dead-lettering, window-independent month-to-date budgets, one alert per expense, and WebSocket live handshakes:

```bash
cd backend
python -m pytest -v
```

---

## REST & WebSocket API Overview

| Method & Path | Description |
| --- | --- |
| `GET /api/v1/health` | Service health, DB engine, worker mode, active WebSocket count |
| `GET /api/v1/categories` | Categories with month-to-date spend, utilization %, open alert counts, and MAD baselines (`tz_offset_minutes` sets the viewer's month) |
| `POST /api/v1/categories` | Create a new spending category with monthly budget & alert sensitivity |
| `GET /api/v1/expenses` | Filterable/searchable paginated ledger (`category_id`, `search`, `anomalies_only`, date & amount bounds) |
| `POST /api/v1/expenses` | Create expense (supports `Idempotency-Key`; `occurred_at` plus optional `utc_offset_minutes`, otherwise taken from the timestamp's own offset), writes transactional `OutboxEvent` |
| `PATCH /api/v1/expenses/{id}` | Update expense with optimistic lock (`version` + optional `If-Match`, weak `W/` and `*` accepted); returns `409 Conflict` on stale write and `422` for explicit `null` on required fields |
| `DELETE /api/v1/expenses/{id}` | Delete expense and emit `expense.deleted` outbox event to recompute baselines |
| `GET /api/v1/alerts` | List anomaly alerts with status/severity filters and open/critical/high counters |
| `PATCH /api/v1/alerts/{id}/triage` | Transition alert (`open`, `acknowledged`, `dismissed`, `resolved`) with optimistic locking |
| `GET /api/v1/analytics/summary` | Spend telemetry for a `days` window of 7 to 90 days (the dashboard offers 14/30/60), daily rolling baseline series, 7-day forecast, month-to-date budget utilization in the viewer's month (`tz_offset_minutes`), and outbox stats |
| `POST /api/v1/analytics/preview-risk` | Dry-run multi-detector risk evaluation for live pre-flight form feedback |
| `POST /api/v1/analytics/simulate-spike` | Inject a synthetic anomalous expense through the standard CRUD $\to$ Outbox $\to$ Worker $\to$ WS flow |
| `GET /api/v1/analytics/outbox` | Inspect recent transactional outbox events, attempts, `last_error` and processing timestamps |
| `WS /ws/live` | Real-time JSON event stream (`expense.*`, `alert.created` / `alert.updated` / `alert.cleared`, `baseline.updated`, `system.resync`, `ping`/`pong`) |

---

## Known Limitations & Trade-Offs

- **On-Demand Isolation Forest Fitting**: `IsolationForestDetector` fits on the 90-day lookback window per event. This is fast (~40–80ms) for hundreds to a few thousand transactions, but at tens of thousands of expenses per tenant, model training should be moved to a periodic background training job with versioned serialized model artifacts (e.g., `joblib` in object storage or Redis) and inference-only scoring in the hot worker path.
- **PostgreSQL `LISTEN/NOTIFY` Payload & Scale Ceiling**: `pg_notify` has an 8 KB payload limit and ties pub/sub fan-out to the primary Postgres instance. We guard against large payloads via compact fallback envelopes, but high-throughput multi-region deployments should replace `EventBus` with Redis Pub/Sub or Kafka.
- **Single-Tenant / No Authentication Layer**: To keep evaluation setup frictionless, user authentication, RBAC, and tenant isolation (`organization_id` row-level security) are omitted. Adding JWT auth and scoping all queries/baselines/WebSocket rooms by `tenant_id` would be the first production hardening step.
- **Multi-Currency FX Normalization**: Expenses store a `currency` ISO code (defaulting to `USD`), but statistical baselines and monthly budget rollups assume a uniform base currency rather than converting via live FX rates.
- **Timezone Semantics**: Each expense keeps the UTC offset it was recorded with, but not a named IANA zone. Off-hours detection and month boundaries are correct for that recorded offset, but daylight-saving transitions are not modelled. Dashboard daily totals and month-to-date budgets are bucketed by the viewer's current offset, so an expense recorded in a different timezone can land on a neighbouring day in another viewer's chart.
- **Multi-Worker Ordering**: With several `analytics-worker` replicas, `SKIP LOCKED` prevents double processing but does not guarantee that events for the same expense are scored in order. Because the engine always re-reads the latest expense row, the final alert converges, but intermediate `alert.*` broadcasts can arrive out of order. Per-aggregate partitioning would make ordering strict.
- **Cold-Start Sensitivity**: Newly created categories with fewer than 4 historical expenses cannot compute a meaningful MAD baseline and fall back to a heuristic budget-share threshold until sufficient history accumulates (`>= 15` global expenses for Isolation Forest activation).
