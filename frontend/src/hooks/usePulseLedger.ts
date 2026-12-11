import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { LiveStreamClient, type ConnectionState } from "../api/websocket";
import type {
  AlertListResponse,
  AnalyticsSummary,
  AnomalyAlert,
  Category,
  Expense,
  ExpenseCreatePayload,
  ExpenseUpdatePayload,
  LiveStreamMessage,
} from "../types";

export interface ToastNotice {
  id: string;
  kind: "info" | "success" | "alert" | "error";
  title: string;
  body: string;
}

export function usePulseLedger() {
  const [daysWindow, setDaysWindowState] = useState<number>(30);
  const [chartLoading, setChartLoading] = useState<boolean>(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseTotal, setExpenseTotal] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [alertsData, setAlertsData] = useState<AlertListResponse>({
    items: [],
    total: 0,
    open_count: 0,
    critical_count: 0,
    high_count: 0,
  });
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategoryId, setSelectedCategoryIdState] = useState<string | null>(null);
  const [searchQuery, setSearchQueryState] = useState<string>("");
  const [anomaliesOnly, setAnomaliesOnlyState] = useState<boolean>(false);
  const [alertStatusFilter, setAlertStatusFilter] = useState<string>("open");

  const [wsState, setWsState] = useState<ConnectionState>("connecting");
  const [wsLatencyMs, setWsLatencyMs] = useState<number | null>(null);
  const [connectedClients, setConnectedClients] = useState<number>(1);
  const [recentEvents, setRecentEvents] = useState<LiveStreamMessage[]>([]);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const refreshTimerRef = useRef<number | null>(null);
  const daysWindowRef = useRef<number>(30);
  const summaryReqRef = useRef<number>(0);

  const setDaysWindow = useCallback((nextDays: number) => {
    if (nextDays === daysWindowRef.current) return;
    daysWindowRef.current = nextDays;
    setDaysWindowState(nextDays);
    const reqId = ++summaryReqRef.current;
    setChartLoading(true);
    void api
      .getAnalyticsSummary(nextDays)
      .then((sum) => {
        if (reqId !== summaryReqRef.current) return;
        setSummary(sum);
        setConnectedClients(sum.telemetry.ws_connected_clients || 1);
      })
      .catch((err) => {
        if (reqId !== summaryReqRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load chart range");
      })
      .finally(() => {
        if (reqId === summaryReqRef.current) {
          setChartLoading(false);
        }
      });
  }, []);

  const setSelectedCategoryId = useCallback((id: string | null) => {
    setSelectedCategoryIdState(id);
    setPage(1);
  }, []);

  const setSearchQuery = useCallback((value: string) => {
    setSearchQueryState(value);
    setPage(1);
  }, []);

  const setAnomaliesOnly = useCallback((value: boolean) => {
    setAnomaliesOnlyState(value);
    setPage(1);
  }, []);

  const changePageSize = useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  }, []);

  const pushToast = useCallback((notice: Omit<ToastNotice, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...notice, id }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const fetchAlerts = useCallback(async () => {
    const res = await api.getAlerts({
      status: alertStatusFilter,
      limit: 50,
    });
    setAlertsData(res);
  }, [alertStatusFilter]);

  const fetchAll = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      try {
        const offset = (page - 1) * pageSize;
        const [cats, sum, expRes, alertRes] = await Promise.all([
          api.getCategories(),
          api.getAnalyticsSummary(daysWindowRef.current),
          api.getExpenses({
            category_id: selectedCategoryId || undefined,
            search: searchQuery || undefined,
            anomalies_only: anomaliesOnly,
            limit: pageSize,
            offset,
          }),
          api.getAlerts({ status: alertStatusFilter, limit: 50 }),
        ]);
        setCategories(cats);
        setSummary(sum);
        setExpenses(expRes.items);
        setExpenseTotal(expRes.total);
        setAlertsData(alertRes);
        setConnectedClients(sum.telemetry.ws_connected_clients || 1);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load ledger data");
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [selectedCategoryId, searchQuery, anomaliesOnly, alertStatusFilter, page, pageSize]
  );

  const scheduleSilentRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      void fetchAll(true);
    }, 220);
  }, [fetchAll]);

  useEffect(() => {
    void fetchAll(false);
  }, [fetchAll]);

  useEffect(() => {
    const wsClient = new LiveStreamClient(
      (msg) => {
        if (msg.type === "system.connected" || msg.type === "system.pong") {
          const count = Number(msg.payload?.connected_clients || 1);
          setConnectedClients(count);
          return;
        }

        setRecentEvents((prev) => [msg, ...prev].slice(0, 20));

        if (msg.type === "alert.created") {
          const title = String(msg.payload?.title || "Anomaly flagged");
          const score = Number(msg.payload?.anomaly_score || 0).toFixed(0);
          const actual = Number(msg.payload?.actual_amount || 0).toLocaleString("en-US", {
            style: "currency",
            currency: "USD",
          });
          pushToast({
            kind: "alert",
            title: `Anomaly flagged · ${score}/100`,
            body: `${title} (${actual})`,
          });
        }

        if (
          msg.type === "expense.created" ||
          msg.type === "expense.updated" ||
          msg.type === "expense.deleted" ||
          msg.type === "alert.created" ||
          msg.type === "alert.updated" ||
          msg.type === "baseline.updated"
        ) {
          scheduleSilentRefresh();
        }
      },
      (state, latency) => {
        setWsState(state);
        if (latency !== undefined) {
          setWsLatencyMs(latency);
        }
      }
    );

    wsClient.connect();
    return () => {
      wsClient.disconnect();
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, [pushToast, scheduleSilentRefresh]);

  const createExpense = useCallback(
    async (payload: ExpenseCreatePayload) => {
      const created = await api.createExpense({
        ...payload,
        idempotency_key:
          payload.idempotency_key || `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });
      pushToast({
        kind: "success",
        title: "Expense saved",
        body: `${created.merchant} · $${Number(created.amount).toLocaleString("en-US", {
          minimumFractionDigits: 2,
        })}`,
      });
      setPage(1);
      scheduleSilentRefresh();
      return created;
    },
    [pushToast, scheduleSilentRefresh]
  );

  const updateExpense = useCallback(
    async (id: string, payload: ExpenseUpdatePayload) => {
      const updated = await api.updateExpense(id, payload);
      pushToast({
        kind: "info",
        title: `Saved (v${updated.version})`,
        body: `${updated.merchant} updated cleanly`,
      });
      scheduleSilentRefresh();
      return updated;
    },
    [pushToast, scheduleSilentRefresh]
  );

  const deleteExpense = useCallback(
    async (expense: Expense) => {
      await api.deleteExpense(expense.id);
      pushToast({
        kind: "info",
        title: "Expense deleted",
        body: `${expense.merchant} ($${Number(expense.amount).toFixed(2)}) removed`,
      });
      scheduleSilentRefresh();
    },
    [pushToast, scheduleSilentRefresh]
  );

  const triageAlert = useCallback(
    async (alert: AnomalyAlert, status: AnomalyAlert["status"]) => {
      await api.triageAlert(alert.id, status, alert.version);
      pushToast({
        kind: "success",
        title: `Alert ${status}`,
        body: `${alert.expense?.merchant || alert.title} marked ${status}`,
      });
      await fetchAlerts();
      scheduleSilentRefresh();
    },
    [fetchAlerts, pushToast, scheduleSilentRefresh]
  );

  const triggerSpikeSimulation = useCallback(async () => {
    const created = await api.simulateSpike();
    pushToast({
      kind: "info",
      title: "Spike submitted",
      body: `${created.merchant} ($${Number(created.amount).toLocaleString("en-US", {
        minimumFractionDigits: 2,
      })}) queued for analysis`,
    });
    setPage(1);
    scheduleSilentRefresh();
    return created;
  }, [pushToast, scheduleSilentRefresh]);

  return {
    daysWindow,
    setDaysWindow,
    chartLoading,
    categories,
    expenses,
    expenseTotal,
    page,
    setPage,
    pageSize,
    changePageSize,
    alertsData,
    summary,
    loading,
    error,
    selectedCategoryId,
    setSelectedCategoryId,
    searchQuery,
    setSearchQuery,
    anomaliesOnly,
    setAnomaliesOnly,
    alertStatusFilter,
    setAlertStatusFilter,
    wsState,
    wsLatencyMs,
    connectedClients,
    recentEvents,
    toasts,
    dismissToast,
    refresh: () => fetchAll(false),
    createExpense,
    updateExpense,
    deleteExpense,
    triageAlert,
    triggerSpikeSimulation,
  };
}
