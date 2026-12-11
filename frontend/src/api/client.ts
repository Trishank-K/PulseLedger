import type {
  AlertListResponse,
  AnalyticsSummary,
  AnomalyAlert,
  Category,
  Expense,
  ExpenseCreatePayload,
  ExpenseListResponse,
  ExpenseUpdatePayload,
  OutboxEventRecord,
  RiskPreviewResult,
  VersionConflictErrorData,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export class ApiConflictError extends Error {
  detail: VersionConflictErrorData;

  constructor(detail: VersionConflictErrorData) {
    super(detail.message);
    this.name = "ApiConflictError";
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    if (body?.detail?.error === "version_conflict") {
      throw new ApiConflictError(body.detail as VersionConflictErrorData);
    }
    throw new Error(body?.detail?.message || body?.detail || "Conflict detected");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.detail || `Request failed (${res.status})`);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  getCategories: () => request<Category[]>("/api/v1/categories"),

  getExpenses: (params?: {
    category_id?: string;
    search?: string;
    anomalies_only?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.category_id) query.set("category_id", params.category_id);
    if (params?.search) query.set("search", params.search);
    if (params?.anomalies_only) query.set("anomalies_only", "true");
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.offset) query.set("offset", String(params.offset));
    const qs = query.toString();
    return request<ExpenseListResponse>(`/api/v1/expenses${qs ? `?${qs}` : ""}`);
  },

  createExpense: (payload: ExpenseCreatePayload) =>
    request<Expense>("/api/v1/expenses", {
      method: "POST",
      headers: payload.idempotency_key
        ? { "Idempotency-Key": payload.idempotency_key }
        : undefined,
      body: JSON.stringify(payload),
    }),

  updateExpense: (id: string, payload: ExpenseUpdatePayload) =>
    request<Expense>(`/api/v1/expenses/${id}`, {
      method: "PATCH",
      headers: { "If-Match": `"v${payload.version}"` },
      body: JSON.stringify(payload),
    }),

  deleteExpense: (id: string) =>
    request<void>(`/api/v1/expenses/${id}`, {
      method: "DELETE",
    }),

  getAlerts: (params?: { status?: string; severity?: string; limit?: number }) => {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.severity) query.set("severity", params.severity);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return request<AlertListResponse>(`/api/v1/alerts${qs ? `?${qs}` : ""}`);
  },

  triageAlert: (id: string, status: AnomalyAlert["status"], version: number) =>
    request<AnomalyAlert>(`/api/v1/alerts/${id}/triage`, {
      method: "PATCH",
      body: JSON.stringify({ status, version }),
    }),

  getAnalyticsSummary: (days = 30) =>
    request<AnalyticsSummary>(`/api/v1/analytics/summary?days=${days}`),

  previewRisk: (payload: {
    category_id: string;
    merchant: string;
    amount: string;
    occurred_at?: string;
  }) =>
    request<RiskPreviewResult>("/api/v1/analytics/preview-risk", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  simulateSpike: () =>
    request<Expense>("/api/v1/analytics/simulate-spike", {
      method: "POST",
    }),

  getOutbox: (limit = 20) =>
    request<OutboxEventRecord[]>(`/api/v1/analytics/outbox?limit=${limit}`),
};
