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
          className="card"
          style={{
            padding: "12px 16px",
            marginBottom: 18,
            borderColor: "var(--accent-vermilion-border)",
            background: "var(--accent-vermilion-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--accent-vermilion)", fontSize: "0.83rem", fontWeight: 600 }}>
            <AlertCircle size={16} />
            {ledger.error}
          </span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void ledger.refresh()}>
            <RefreshCw size={12} />
            Retry
          </button>
        </div>
      )}

      {ledger.loading && !ledger.summary ? (
        <div className="card" style={{ padding: "64px 24px", textAlign: "center", color: "var(--text-secondary)" }}>
          <div className="panel-title" style={{ marginBottom: 6 }}>
            Loading PulseLedger...
          </div>
          <div style={{ fontSize: "0.82rem" }}>Fetching expenses, baselines, and anomaly alerts</div>
        </div>
      ) : (
        <>
          <HeroTelemetry summary={ledger.summary} daysWindow={ledger.daysWindow} />

          <div className="workspace-grid">
            <SpendPulseChart
              dailySeries={ledger.summary?.daily_series || []}
              forecastSeries={ledger.summary?.forecast_series || []}
              daysWindow={ledger.daysWindow}
              isSwitching={ledger.chartLoading}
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
            page={ledger.page}
            pageSize={ledger.pageSize}
            categories={ledger.categories}
            selectedCategoryId={ledger.selectedCategoryId}
            searchQuery={ledger.searchQuery}
            anomaliesOnly={ledger.anomaliesOnly}
            onPageChange={ledger.setPage}
            onPageSizeChange={ledger.changePageSize}
            onSearchChange={ledger.setSearchQuery}
            onCategoryChange={ledger.setSelectedCategoryId}
            onAnomaliesOnlyChange={ledger.setAnomaliesOnly}
            onEdit={openEditDrawer}
            onDelete={ledger.deleteExpense}
          />
        </>
      )}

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
        <div className="toast-stack" role="status" aria-live="polite">
          {ledger.toasts.map((toast) => (
            <div key={toast.id} className={`toast-item toast-${toast.kind}`}>
              <div>
                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 2 }}>
                  {toast.title}
                </div>
                <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", lineHeight: 1.4 }}>
                  {toast.body}
                </div>
              </div>
              <button
                type="button"
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                  padding: 2,
                }}
                onClick={() => ledger.dismissToast(toast.id)}
                aria-label={`Dismiss notification: ${toast.title}`}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
