import { Cpu, HardDrive, Layers, Megaphone, Plane, Utensils, Wallet } from "lucide-react";
import type { Category } from "../types";
import { formatCurrency } from "../utils/format";

interface CategoryRadialDeckProps {
  categories: Category[];
  selectedCategoryId: string | null;
  onSelectCategory: (id: string | null) => void;
}

function CategoryIcon({ name, color }: { name: string; color: string }) {
  const props = { size: 15, style: { color } };
  switch (name) {
    case "cpu":
      return <Cpu {...props} />;
    case "plane":
      return <Plane {...props} />;
    case "utensils":
      return <Utensils {...props} />;
    case "layers":
      return <Layers {...props} />;
    case "megaphone":
      return <Megaphone {...props} />;
    case "hard-drive":
      return <HardDrive {...props} />;
    default:
      return <Wallet {...props} />;
  }
}

function MiniRing({ pct, color }: { pct: number; color: string }) {
  const clamped = Math.min(100, Math.max(0, pct));
  const r = 17;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (clamped / 100) * circ;
  const stroke = pct >= 100 ? "#f43f5e" : pct >= 85 ? "#f59e0b" : color;

  return (
    <svg width="44" height="44" viewBox="0 0 44 44">
      <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="4" />
      <circle
        cx="22"
        cy="22"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 22 22)"
        style={{ transition: "stroke-dashoffset 0.55s ease" }}
      />
      <text
        x="22"
        y="25"
        textAnchor="middle"
        fill="#e2e8f0"
        fontSize="10"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {Math.round(pct)}%
      </text>
    </svg>
  );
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
        const median = cat.baseline ? Number(cat.baseline.median_amount) : 0;

        return (
          <button
            key={cat.id}
            type="button"
            className={`glass-panel category-card ${isSelected ? "selected" : ""}`}
            onClick={() => onSelectCategory(isSelected ? null : cat.id)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: `${cat.color}1e`,
                  border: `1px solid ${cat.color}44`,
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <CategoryIcon name={cat.icon} color={cat.color} />
              </div>
              <MiniRing pct={pct} color={cat.color} />
            </div>

            <div>
              <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "#f8fafc", marginBottom: 3 }}>
                {cat.name}
              </div>
              <div className="mono" style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                {formatCurrency(spend, true)}{" "}
                <span style={{ color: "#64748b" }}>/ {formatCurrency(budget, true)}</span>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
                paddingTop: 8,
                borderTop: "1px solid rgba(148,163,184,0.09)",
                fontSize: "0.7rem",
              }}
            >
              <span className="mono" style={{ color: "#94a3b8" }}>
                Med {formatCurrency(median, true)}
              </span>
              {(cat.open_alert_count ?? 0) > 0 ? (
                <span className="mono" style={{ color: "#fda4af", fontWeight: 700 }}>
                  {cat.open_alert_count} alert{(cat.open_alert_count ?? 0) > 1 ? "s" : ""}
                </span>
              ) : (
                <span className="mono" style={{ color: "#34d399" }}>
                  Nominal
                </span>
              )}
            </div>
          </button>
        );
      })}
    </section>
  );
}
