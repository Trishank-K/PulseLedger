from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0002_local_time_and_alert_integrity"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


DEDUPE_ALERTS_SQL = """
DELETE FROM anomaly_alerts
WHERE EXISTS (
    SELECT 1 FROM anomaly_alerts newer
    WHERE newer.expense_id = anomaly_alerts.expense_id
      AND (
        newer.created_at > anomaly_alerts.created_at
        OR (newer.created_at = anomaly_alerts.created_at AND newer.id > anomaly_alerts.id)
      )
)
"""


def upgrade() -> None:
    with op.batch_alter_table("expenses") as batch:
        batch.add_column(
            sa.Column("utc_offset_minutes", sa.Integer(), nullable=False, server_default="0")
        )
        batch.create_check_constraint("ck_expenses_amount_positive", "amount > 0")
        batch.create_check_constraint(
            "ck_expenses_utc_offset_range",
            "utc_offset_minutes BETWEEN -840 AND 840",
        )

    op.execute(DEDUPE_ALERTS_SQL)
    op.drop_index("ix_anomaly_alerts_expense_id", table_name="anomaly_alerts")
    op.create_index("ix_anomaly_alerts_expense_id", "anomaly_alerts", ["expense_id"], unique=True)

    with op.batch_alter_table("anomaly_alerts") as batch:
        batch.create_check_constraint(
            "ck_anomaly_alerts_severity",
            "severity IN ('low', 'medium', 'high', 'critical')",
        )
        batch.create_check_constraint(
            "ck_anomaly_alerts_status",
            "status IN ('open', 'acknowledged', 'dismissed', 'resolved')",
        )


def downgrade() -> None:
    with op.batch_alter_table("anomaly_alerts") as batch:
        batch.drop_constraint("ck_anomaly_alerts_status", type_="check")
        batch.drop_constraint("ck_anomaly_alerts_severity", type_="check")

    op.drop_index("ix_anomaly_alerts_expense_id", table_name="anomaly_alerts")
    op.create_index("ix_anomaly_alerts_expense_id", "anomaly_alerts", ["expense_id"])

    with op.batch_alter_table("expenses") as batch:
        batch.drop_constraint("ck_expenses_utc_offset_range", type_="check")
        batch.drop_constraint("ck_expenses_amount_positive", type_="check")
        batch.drop_column("utc_offset_minutes")
