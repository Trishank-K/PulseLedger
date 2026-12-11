import type { Category } from "../types";
import { formatCurrency } from "../utils/format";

interface CategoryRadialDeckProps {
  categories: Category[];
  selectedCategoryId: string | null;
  onSelectCategory: (id: string | null) => void;
}

export function CategoryRadialDeck({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: CategoryRadialDeckProps) {
  return (
    <section className="category-deck">
      {categories.map((cat) => {
        const isSelected = selectedCategoryId === cat.id;
        const pct = cat.utilization_pct ?? 0;
        const spend = Number(cat.current_month_spend ?? 0);
        const budget = Number(cat.monthly_budget ?? 0);
        const over = pct >= 100;

        return (
          <button
            key={cat.id}
            type="button"
            className={`card category-card ${isSelected ? "selected" : ""}`}
            aria-pressed={isSelected}
            onClick={() => onSelectCategory(isSelected ? null : cat.id)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, width: "100%" }}>
              <span
                style={{
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  color: "var(--text-primary)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {cat.name}
              </span>
              {(cat.open_alert_count ?? 0) > 0 && (
                <span
                  className="mono"
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    color: "var(--accent-vermilion)",
                    background: "var(--accent-vermilion-soft)",
                    padding: "1px 6px",
                    borderRadius: 999,
                    flexShrink: 0,
                  }}
                >
                  {cat.open_alert_count}
                </span>
              )}
            </div>

            <div className="mono" style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-primary)" }}>
              {formatCurrency(spend, true)}{" "}
              <span style={{ fontWeight: 500, fontSize: "0.73rem", color: "var(--text-muted)" }}>
                / {formatCurrency(budget, true)}
              </span>
            </div>

            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.min(100, pct)}%`,
                  background: over
                    ? "var(--accent-vermilion)"
                    : pct >= 85
                    ? "#d97706"
                    : "var(--accent-pine)",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: "0.7rem", color: "var(--text-muted)" }}>
              <span className="mono">{Math.round(pct)}% used</span>
              <span className="mono">
                med {formatCurrency(cat.baseline?.median_amount ?? 0, true)}
              </span>
            </div>
          </button>
        );
      })}
    </section>
  );
}
