import { useState } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import { AnomalyDetailModal } from "./components/AnomalyDetailModal";
import { AnomalyRadarPanel } from "./components/AnomalyRadarPanel";
import { CategoryRadialDeck } from "./components/CategoryRadialDeck";
import { ConcurrencyLabModal } from "./components/ConcurrencyLabModal";
import { ExpenseDrawerModal } from "./components/ExpenseDrawerModal";
import { ExpenseLedgerTable } from "./components/ExpenseLedgerTable";
import { HeroTelemetry } from "./components/HeroTelemetry";
import { SpendPulseChart } from "./components/SpendPulseChart";
import { TopBar } from "./components/TopBar";
import { usePulseLedger } from "./hooks/usePulseLedger";
import type { AnomalyAlert, Expense } from "./types";

export function App() {
  const ledger = usePulseLedger();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [inspectingAlert, setInspectingAlert] = useState<AnomalyAlert | null>(null);
  const [labOpen, setLabOpen] = useState(false);
  const [simulatingSpike, setSimulatingSpike] = useState(false);

  const openCreateDrawer = () => {
    setEditingExpense(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (expense: Expense) => {
    setEditingExpense(expense);
    setDrawerOpen(true);
  };

  const handleSimulateSpike = async () => {
    setSimulatingSpike(true);
    try {
      await ledger.triggerSpikeSimulation();
    } finally {
      setSimulatingSpike(false);
    }
  };

  return (
    <>
      <div className="observatory-grid" />
      <div className="app-shell">
        <TopBar
          wsState={ledger.wsState}
          wsLatencyMs={ledger.wsLatencyMs}
          connectedClients={ledger.connectedClients}
          workerMode={ledger.summary?.telemetry.worker_mode || "embedded"}
          simulatingSpike={simulatingSpike}
          onLogExpense={openCreateDrawer}
          onSimulateSpike={() => void handleSimulateSpike()}
          onOpenLab={() => setLabOpen(true)}
        />

        {ledger.error && (
          <div
            className="glass-panel"
            style={{
              padding: "14px 18px",
              marginBottom: 20,
              borderColor: "rgba(244,63,94,0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 9, color: "#fda4af", fontSize: "0.84rem" }}>
              <AlertCircle size={17} />
              {ledger.error}
            </span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void ledger.refresh()}>
              <RefreshCw size={13} />
              Retry
            </button>
          </div>
        )}

        {ledger.loading && !ledger.summary ? (
          <div className="glass-panel" style={{ padding: "80px 24px", textAlign: "center", color: "#94a3b8" }}>
            <div className="serif-display" style={{ fontSize: "1.8rem", color: "#f8fafc", marginBottom: 8 }}>
              Calibrating PulseLedger Observatory...
            </div>
            <div className="mono" style={{ fontSize: "0.8rem" }}>
              Hydrating PostgreSQL ledger, MAD baselines, and IsolationForest telemetry
            </div>
          </div>
        ) : (
          <>
            <HeroTelemetry summary={ledger.summary} daysWindow={ledger.daysWindow} />

            <div className="observatory-main">
              <SpendPulseChart
                dailySeries={ledger.summary?.daily_series || []}
                forecastSeries={ledger.summary?.forecast_series || []}
                daysWindow={ledger.daysWindow}
                onChangeDays={ledger.setDaysWindow}
              />

              <AnomalyRadarPanel
                alertsData={ledger.alertsData}
                statusFilter={ledger.alertStatusFilter}
                onStatusFilterChange={ledger.setAlertStatusFilter}
                onInspect={(alert) => setInspectingAlert(alert)}
                onTriage={ledger.triageAlert}
              />
            </div>

            <CategoryRadialDeck
              categories={ledger.categories}
              selectedCategoryId={ledger.selectedCategoryId}
              onSelectCategory={ledger.setSelectedCategoryId}
            />

            <ExpenseLedgerTable
              expenses={ledger.expenses}
              total={ledger.expenseTotal}
              categories={ledger.categories}
              selectedCategoryId={ledger.selectedCategoryId}
              searchQuery={ledger.searchQuery}
              anomaliesOnly={ledger.anomaliesOnly}
              onSearchChange={ledger.setSearchQuery}
              onCategoryChange={ledger.setSelectedCategoryId}
              onAnomaliesOnlyChange={ledger.setAnomaliesOnly}
              onEdit={openEditDrawer}
              onDelete={ledger.deleteExpense}
            />
          </>
        )}
      </div>

      <ExpenseDrawerModal
        open={drawerOpen}
        categories={ledger.categories}
        editingExpense={editingExpense}
        onClose={() => setDrawerOpen(false)}
        onCreate={ledger.createExpense}
        onUpdate={ledger.updateExpense}
      />

      <AnomalyDetailModal
        alert={inspectingAlert}
        onClose={() => setInspectingAlert(null)}
        onTriage={ledger.triageAlert}
      />

      <ConcurrencyLabModal
        open={labOpen}
        expenses={ledger.expenses}
        recentEvents={ledger.recentEvents}
        onClose={() => setLabOpen(false)}
        onRefresh={() => void ledger.refresh()}
      />

      {ledger.toasts.length > 0 && (
        <div className="toast-stack">
          {ledger.toasts.map((toast) => (
            <div key={toast.id} className={`toast-item toast-${toast.kind}`}>
              <div>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#f8fafc", marginBottom: 3 }}>
                  {toast.title}
                </div>
                <div style={{ fontSize: "0.76rem", color: "#cbd5e1", lineHeight: 1.4 }}>
                  {toast.body}
                </div>
              </div>
              <button
                type="button"
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#94a3b8",
                  cursor: "pointer",
                  padding: 2,
                }}
                onClick={() => ledger.dismissToast(toast.id)}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export default App;
