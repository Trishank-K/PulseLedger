import { AlertOctagon, Edit3, Filter, Search, Trash2, X } from "lucide-react";
import type { Category, Expense } from "../types";
import { formatCurrency, formatTimestamp } from "../utils/format";

interface ExpenseLedgerTableProps {
  expenses: Expense[];
  total: number;
  categories: Category[];
  selectedCategoryId: string | null;
  searchQuery: string;
  anomaliesOnly: boolean;
  onSearchChange: (val: string) => void;
  onCategoryChange: (id: string | null) => void;
  onAnomaliesOnlyChange: (val: boolean) => void;
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => Promise<void>;
}

export function ExpenseLedgerTable({
  expenses,
  total,
  categories,
  selectedCategoryId,
  searchQuery,
  anomaliesOnly,
  onSearchChange,
  onCategoryChange,
  onAnomaliesOnlyChange,
  onEdit,
  onDelete,
}: ExpenseLedgerTableProps) {
  return (
    <section className="glass-panel" style={{ padding: "22px 24px" }}>
      <div className="ledger-toolbar">
        <div>
          <div className="panel-title">Live Transaction Ledger</div>
          <div className="panel-subtitle">
            Showing {expenses.length} of {total} persistent PostgreSQL records with optimistic-locking version stamps
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ position: "relative" }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "#64748b",
              }}
            />
            <input
              type="text"
              className="input-field"
              style={{ paddingLeft: 32, width: 220 }}
              placeholder="Search merchant or memo..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            value={selectedCategoryId || ""}
            onChange={(e) => onCategoryChange(e.target.value || null)}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`btn ${anomaliesOnly ? "btn-spike" : "btn-ghost"}`}
            onClick={() => onAnomaliesOnlyChange(!anomaliesOnly)}
          >
            <Filter size={14} />
            {anomaliesOnly ? "Anomalies Only" : "All Signals"}
          </button>

          {(selectedCategoryId || searchQuery || anomaliesOnly) && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => {
                onCategoryChange(null);
                onSearchChange("");
                onAnomaliesOnlyChange(false);
              }}
            >
              <X size={13} />
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="ledger-table-wrap">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Merchant & Memo</th>
              <th>Category</th>
              <th>Timestamp</th>
              <th>Payment</th>
              <th>Status</th>
              <th>Lock</th>
              <th style={{ textAlign: "right" }}>Amount</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {expenses.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: "36px 12px", color: "#94a3b8" }}>
                  No expenses match your current filters.
                </td>
              </tr>
            ) : (
              expenses.map((exp) => (
                <tr key={exp.id} className={exp.has_anomaly ? "row-anomaly" : ""}>
                  <td>
                    <div style={{ fontWeight: 700, color: "#f8fafc" }}>{exp.merchant}</div>
                    <div style={{ fontSize: "0.74rem", color: "#94a3b8", marginTop: 2 }}>
                      {exp.description || "Standard ledger entry"}
                    </div>
                  </td>
                  <td>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 7,
                        fontSize: "0.78rem",
                        color: "#e2e8f0",
                      }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: exp.category?.color || "#22d3ee",
                        }}
                      />
                      {exp.category?.name || "Uncategorized"}
                    </span>
                  </td>
                  <td className="mono" style={{ fontSize: "0.76rem", color: "#94a3b8" }}>
                    {formatTimestamp(exp.occurred_at)}
                  </td>
                  <td>
                    <span
                      className="mono"
                      style={{
                        fontSize: "0.72rem",
                        color: "#cbd5e1",
                        background: "rgba(30,41,59,0.7)",
                        padding: "3px 8px",
                        borderRadius: 7,
                      }}
                    >
                      {exp.payment_method.replace("_", " ")}
                    </span>
                  </td>
                  <td>
                    {exp.has_anomaly ? (
                      <span className={`severity-badge sev-${exp.max_severity || "high"}`}>
                        <AlertOctagon size={11} />
                        {exp.max_severity} · {Math.round(exp.max_anomaly_score || 0)}
                      </span>
                    ) : (
                      <span className="severity-badge sev-normal">Nominal</span>
                    )}
                  </td>
                  <td>
                    <span className="version-pill mono">v{exp.version}</span>
                  </td>
                  <td
                    className="mono"
                    style={{
                      textAlign: "right",
                      fontWeight: 700,
                      fontSize: "0.9rem",
                      color: exp.has_anomaly ? "#fda4af" : "#f8fafc",
                    }}
                  >
                    {formatCurrency(exp.amount)}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => onEdit(exp)}
                      >
                        <Edit3 size={12} />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: "#fda4af" }}
                        onClick={() => void onDelete(exp)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
