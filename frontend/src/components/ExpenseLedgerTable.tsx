import { useEffect, useState } from "react";
import { AlertOctagon, ChevronLeft, ChevronRight, Edit3, Filter, Search, Trash2, X } from "lucide-react";
import type { Category, Expense } from "../types";
import { formatCurrency, formatTimestamp } from "../utils/format";

interface ExpenseLedgerTableProps {
  expenses: Expense[];
  total: number;
  page: number;
  pageSize: number;
  categories: Category[];
  selectedCategoryId: string | null;
  searchQuery: string;
  anomaliesOnly: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onSearchChange: (val: string) => void;
  onCategoryChange: (id: string | null) => void;
  onAnomaliesOnlyChange: (val: boolean) => void;
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => Promise<void>;
}

function buildPageNumbers(current: number, totalPages: number): Array<number | "..."> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  if (current > 3) pages.push("...");
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (current < totalPages - 2) pages.push("...");
  pages.push(totalPages);
  return pages;
}

export function ExpenseLedgerTable({
  expenses,
  total,
  page,
  pageSize,
  categories,
  selectedCategoryId,
  searchQuery,
  anomaliesOnly,
  onPageChange,
  onPageSizeChange,
  onSearchChange,
  onCategoryChange,
  onAnomaliesOnlyChange,
  onEdit,
  onDelete,
}: ExpenseLedgerTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(total, safePage * pageSize);
  const pageNumbers = buildPageNumbers(safePage, totalPages);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmingId) return;
    const timer = window.setTimeout(() => setConfirmingId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingId]);

  const handleDeleteClick = async (exp: Expense) => {
    if (confirmingId !== exp.id) {
      setConfirmingId(exp.id);
      return;
    }
    setConfirmingId(null);
    setDeletingId(exp.id);
    try {
      await onDelete(exp);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="card" style={{ padding: "20px 22px" }}>
      <div className="ledger-toolbar">
        <div>
          <div className="panel-title">Transactions</div>
          <div className="panel-subtitle">
            {total} total records · click any category above or filter below
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ position: "relative" }}>
            <Search
              size={14}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
              }}
            />
            <input
              type="text"
              className="input-field"
              style={{ paddingLeft: 30, width: 210 }}
              placeholder="Search merchant or memo..."
              aria-label="Search merchant or memo"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          <select
            className="select-field"
            aria-label="Filter by category"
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
            aria-pressed={anomaliesOnly}
            onClick={() => onAnomaliesOnlyChange(!anomaliesOnly)}
          >
            <Filter size={13} />
            {anomaliesOnly ? "Anomalies only" : "All entries"}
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
              <X size={12} />
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="ledger-table-wrap">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Merchant</th>
              <th>Category</th>
              <th>Date</th>
              <th>Method</th>
              <th>Status</th>
              <th>Rev</th>
              <th style={{ textAlign: "right" }}>Amount</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {expenses.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: "36px 12px", color: "var(--text-secondary)" }}>
                  No transactions match your current filters.
                </td>
              </tr>
            ) : (
              expenses.map((exp) => (
                <tr key={exp.id} className={exp.has_anomaly ? "row-anomaly" : ""}>
                  <td>
                    <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{exp.merchant}</div>
                    <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 1 }}>
                      {exp.description || "—"}
                    </div>
                  </td>
                  <td style={{ color: "var(--text-secondary)", fontSize: "0.8rem" }}>
                    {exp.category?.name || "Uncategorized"}
                  </td>
                  <td className="mono" style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                    {formatTimestamp(exp.occurred_at)}
                  </td>
                  <td style={{ fontSize: "0.76rem", color: "var(--text-secondary)", textTransform: "capitalize" }}>
                    {exp.payment_method.replace("_", " ")}
                  </td>
                  <td>
                    {exp.has_anomaly ? (
                      <span className={`severity-badge sev-${exp.max_severity || "high"}`}>
                        <AlertOctagon size={11} />
                        {exp.max_severity}
                      </span>
                    ) : (
                      <span className="severity-badge sev-normal">Normal</span>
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
                      color: exp.has_anomaly ? "var(--accent-vermilion)" : "var(--text-primary)",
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
                        aria-label={`Edit ${exp.merchant}`}
                      >
                        <Edit3 size={12} />
                        Edit
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${confirmingId === exp.id ? "btn-spike" : "btn-ghost"}`}
                        style={confirmingId === exp.id ? undefined : { color: "var(--accent-vermilion)" }}
                        onClick={() => void handleDeleteClick(exp)}
                        onBlur={() => setConfirmingId((current) => (current === exp.id ? null : current))}
                        disabled={deletingId === exp.id}
                        title={confirmingId === exp.id ? "Click again to delete permanently" : "Delete expense"}
                        aria-label={
                          confirmingId === exp.id
                            ? `Confirm deleting ${exp.merchant}`
                            : `Delete ${exp.merchant}`
                        }
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {confirmingId === exp.id ? "Confirm" : null}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span>
            Showing <strong className="mono">{startItem}–{endItem}</strong> of{" "}
            <strong className="mono">{total}</strong>
          </span>
          <select
            className="select-field"
            aria-label="Rows per page"
            style={{ padding: "4px 8px", fontSize: "0.76rem" }}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            <option value={10}>10 / page</option>
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
          </select>
        </div>

        <div className="pagination-controls">
          <button
            type="button"
            className="page-btn"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>

          {pageNumbers.map((item, idx) =>
            item === "..." ? (
              <span key={`ellipsis-${idx}`} style={{ padding: "0 4px", color: "var(--text-muted)" }}>
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={`page-btn ${item === safePage ? "active" : ""}`}
                aria-current={item === safePage ? "page" : undefined}
                aria-label={`Page ${item}`}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            className="page-btn"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            title="Next page"
            aria-label="Next page"
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
