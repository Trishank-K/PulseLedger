import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, ShieldCheck, Sparkles, X } from "lucide-react";
import { api, ApiConflictError } from "../api/client";
import type {
  Category,
  Expense,
  ExpenseCreatePayload,
  ExpenseUpdatePayload,
  RiskPreviewResult,
  VersionConflictErrorData,
} from "../types";
import { formatCurrency, formatDetectorLabel } from "../utils/format";

interface ExpenseDrawerModalProps {
  open: boolean;
  categories: Category[];
  editingExpense: Expense | null;
  onClose: () => void;
  onCreate: (payload: ExpenseCreatePayload) => Promise<Expense>;
  onUpdate: (id: string, payload: ExpenseUpdatePayload) => Promise<Expense>;
}

export function ExpenseDrawerModal({
  open,
  categories,
  editingExpense,
  onClose,
  onCreate,
  onUpdate,
}: ExpenseDrawerModalProps) {
  const [categoryId, setCategoryId] = useState<string>("");
  const [merchant, setMerchant] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>("corporate_card");
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [version, setVersion] = useState<number>(1);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<VersionConflictErrorData | null>(null);
  const [preview, setPreview] = useState<RiskPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setConflict(null);
    setPreview(null);
    if (editingExpense) {
      setCategoryId(editingExpense.category_id);
      setMerchant(editingExpense.merchant);
      setDescription(editingExpense.description);
      setAmount(String(editingExpense.amount));
      setPaymentMethod(editingExpense.payment_method);
      setIsRecurring(editingExpense.is_recurring);
      setVersion(editingExpense.version);
    } else {
      setCategoryId(categories[0]?.id || "");
      setMerchant("");
      setDescription("");
      setAmount("");
      setPaymentMethod("corporate_card");
      setIsRecurring(false);
      setVersion(1);
    }
  }, [open, editingExpense, categories]);

  useEffect(() => {
    if (!open || !categoryId || !merchant.trim()) {
      setPreview(null);
      return;
    }
    const parsedAmount = Number(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setPreview(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await api.previewRisk({
          category_id: categoryId,
          merchant: merchant.trim(),
          amount: parsedAmount.toFixed(2),
        });
        setPreview(res);
      } catch {
        setPreview(null);
      } finally {
        setPreviewLoading(false);
      }
    }, 340);

    return () => window.clearTimeout(timer);
  }, [open, categoryId, merchant, amount]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent, overrideVersion?: number) => {
    e.preventDefault();
    setErrorMsg(null);
    setConflict(null);
    const parsed = Number(amount);
    if (Number.isNaN(parsed) || parsed <= 0) {
      setErrorMsg("Enter a valid positive amount.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingExpense) {
        await onUpdate(editingExpense.id, {
          version: overrideVersion ?? version,
          category_id: categoryId,
          merchant: merchant.trim(),
          description: description.trim(),
          amount: parsed.toFixed(2),
          payment_method: paymentMethod,
          is_recurring: isRecurring,
        });
      } else {
        await onCreate({
          category_id: categoryId,
          merchant: merchant.trim(),
          description: description.trim(),
          amount: parsed.toFixed(2),
          payment_method: paymentMethod,
          is_recurring: isRecurring,
        });
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflict(err.detail);
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Failed to save expense");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel drawer-scroll" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 800 }}>
              {editingExpense ? "Edit Ledger Entry" : "Log New Expense"}
            </h2>
            <p style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: 3 }}>
              {editingExpense
                ? `Protected by optimistic lock v${version} (ETag / If-Match)`
                : "Persisted to PostgreSQL & streamed to decoupled ML anomaly worker"}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {conflict && (
          <div
            style={{
              padding: 14,
              borderRadius: 14,
              background: "rgba(244,63,94,0.12)",
              border: "1px solid rgba(244,63,94,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#fda4af", fontWeight: 700, fontSize: "0.85rem" }}>
              <AlertTriangle size={16} />
              409 Optimistic Lock Conflict Detected
            </div>
            <p style={{ fontSize: "0.78rem", color: "#fecdd3", lineHeight: 1.45 }}>
              {conflict.message} Server currently holds{" "}
              <strong className="mono">{formatCurrency(conflict.current_record.amount)}</strong> at{" "}
              <strong className="mono">v{conflict.current_version}</strong>.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  const rec = conflict.current_record;
                  setAmount(String(rec.amount));
                  setMerchant(rec.merchant);
                  setDescription(rec.description);
                  setVersion(rec.version);
                  setConflict(null);
                }}
              >
                <RefreshCw size={12} />
                Load Server State (v{conflict.current_version})
              </button>
              <button
                type="button"
                className="btn btn-spike btn-xs"
                onClick={(ev) => void handleSubmit(ev, conflict.current_version)}
              >
                Force Save on v{conflict.current_version}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              padding: "10px 13px",
              borderRadius: 12,
              background: "rgba(244,63,94,0.14)",
              border: "1px solid rgba(244,63,94,0.35)",
              color: "#fda4af",
              fontSize: "0.8rem",
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 600 }}>Category</span>
            <select
              className="select-field"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              required
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Budget {formatCurrency(c.monthly_budget, true)})
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 600 }}>Merchant</span>
            <input
              type="text"
              className="input-field"
              placeholder="e.g. AWS Compute, Delta Air Lines"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              required
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 600 }}>Amount (USD)</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                className="input-field mono"
                placeholder="250.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 600 }}>Payment Rail</span>
              <select
                className="select-field"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="corporate_card">Corporate Card</option>
                <option value="virtual_card">Virtual Card</option>
                <option value="ach_transfer">ACH Transfer</option>
                <option value="wire">Wire Transfer</option>
              </select>
            </label>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: "0.76rem", color: "#94a3b8", fontWeight: 600 }}>Memo / Context</span>
            <input
              type="text"
              className="input-field"
              placeholder="Purpose, cost center, or notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: "0.8rem",
              color: "#cbd5e1",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(e) => setIsRecurring(e.target.checked)}
            />
            Recurring subscription or scheduled vendor charge
          </label>

          <div
            style={{
              padding: 15,
              borderRadius: 16,
              background: preview?.will_trigger_alert
                ? "rgba(244,63,94,0.09)"
                : "rgba(15,23,42,0.75)",
              border: preview?.will_trigger_alert
                ? "1px solid rgba(244,63,94,0.38)"
                : "1px solid rgba(148,163,184,0.14)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "#cbd5e1",
                }}
              >
                <Sparkles size={13} style={{ color: "#22d3ee" }} />
                Pre-Flight ML Risk Preview
              </span>
              {previewLoading ? (
                <span className="mono" style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                  Scoring...
                </span>
              ) : preview ? (
                <span className={`severity-badge sev-${preview.severity} mono`}>
                  {preview.will_trigger_alert ? `${preview.severity} · ${Math.round(preview.anomaly_score)}` : "Nominal"}
                </span>
              ) : null}
            </div>

            {!preview ? (
              <p style={{ fontSize: "0.76rem", color: "#64748b", lineHeight: 1.45 }}>
                Enter merchant and amount to run a dry-run evaluation against MAD Z-Score, IsolationForest ML, Velocity, and Budget Guard.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.78rem", color: preview.will_trigger_alert ? "#fda4af" : "#6ee7b7" }}>
                  {preview.will_trigger_alert ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
                  {preview.will_trigger_alert
                    ? "Will emit an AnomalyAlert when processed by the outbox worker."
                    : "Within expected category distribution and learned behavior manifold."}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {preview.signals.map((sig) => (
                    <span
                      key={sig.detector}
                      className={`detector-chip ${sig.triggered ? "triggered" : ""}`}
                    >
                      {formatDetectorLabel(sig.detector)}: {Math.round(sig.score)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Committing..."
                : editingExpense
                ? `Save Update (v${version} → v${version + 1})`
                : "Commit Expense"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
