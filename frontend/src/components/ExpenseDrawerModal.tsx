import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, ShieldCheck, X } from "lucide-react";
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
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <h2 className="panel-title">
              {editingExpense ? "Edit Expense" : "Log Expense"}
            </h2>
            <p className="panel-subtitle">
              {editingExpense
                ? `Revision v${version} · protected by optimistic locking`
                : "Saved to the ledger and evaluated asynchronously for anomalies"}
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
              borderRadius: 12,
              background: "var(--accent-vermilion-soft)",
              border: "1px solid var(--accent-vermilion-border)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7, color: "var(--accent-vermilion)", fontWeight: 700, fontSize: "0.84rem" }}>
              <AlertTriangle size={15} />
              Edit conflict (HTTP 409)
            </div>
            <p style={{ fontSize: "0.78rem", color: "#7f1d1d", lineHeight: 1.45 }}>
              {conflict.message} Latest server amount is{" "}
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
                Load v{conflict.current_version}
              </button>
              <button
                type="button"
                className="btn btn-spike btn-xs"
                onClick={(ev) => void handleSubmit(ev, conflict.current_version)}
              >
                Overwrite on v{conflict.current_version}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "var(--accent-vermilion-soft)",
              border: "1px solid var(--accent-vermilion-border)",
              color: "var(--accent-vermilion)",
              fontSize: "0.8rem",
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>Category</span>
            <select
              className="select-field"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              required
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatCurrency(c.monthly_budget, true)}/mo)
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>Merchant</span>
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
            <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <span style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>Amount (USD)</span>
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

            <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <span style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>Payment Method</span>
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

          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>Memo</span>
            <input
              type="text"
              className="input-field"
              placeholder="Optional note or cost center"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: "0.8rem",
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(e) => setIsRecurring(e.target.checked)}
            />
            Recurring charge
          </label>

          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: preview?.will_trigger_alert
                ? "var(--accent-vermilion-soft)"
                : "var(--bg-subtle)",
              border: preview?.will_trigger_alert
                ? "1px solid var(--accent-vermilion-border)"
                : "1px solid var(--border-subtle)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-primary)" }}>
                Pre-flight Anomaly Check
              </span>
              {previewLoading ? (
                <span className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  Scoring...
                </span>
              ) : preview ? (
                <span className={`severity-badge sev-${preview.severity} mono`}>
                  {preview.will_trigger_alert ? `${preview.severity} · ${Math.round(preview.anomaly_score)}` : "Normal"}
                </span>
              ) : null}
            </div>

            {!preview ? (
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
                Enter merchant and amount to preview detector scores before saving.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    color: preview.will_trigger_alert ? "var(--accent-vermilion)" : "var(--accent-pine)",
                  }}
                >
                  {preview.will_trigger_alert ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
                  {preview.will_trigger_alert
                    ? "Expected to trigger an anomaly alert on save."
                    : "Within expected category spend range."}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {preview.signals.map((sig) => (
                    <span
                      key={sig.detector}
                      className={`detector-chip ${sig.triggered ? "triggered" : ""}`}
                    >
                      {formatDetectorLabel(sig.detector)} {Math.round(sig.score)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingExpense
                ? `Save (v${version} → v${version + 1})`
                : "Save Expense"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
