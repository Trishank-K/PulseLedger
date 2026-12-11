export function formatCurrency(value: string | number | null | undefined, compact = false): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "$0.00";
  if (compact && Math.abs(num) >= 1000) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(num);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDetectorLabel(detector: string): string {
  const map: Record<string, string> = {
    modified_zscore: "Large Amount",
    isolation_forest: "Unusual Pattern",
    velocity_burst: "Repeated Charges",
    budget_guard: "Over Budget",
  };
  return map[detector] || detector;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function toLocalDateTimeInput(value: Date | string = new Date()): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

export function localDateTimeInputToIso(
  value: string
): { occurred_at: string; utc_offset_minutes: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const offset = -d.getTimezoneOffset();
  return { occurred_at: `${value}:00${formatUtcOffset(offset)}`, utc_offset_minutes: offset };
}
