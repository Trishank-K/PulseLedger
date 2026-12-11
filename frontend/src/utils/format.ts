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
    modified_zscore: "MAD Z-Score",
    isolation_forest: "ML IsolationForest",
    velocity_burst: "Velocity Burst",
    budget_guard: "Budget Guard",
  };
  return map[detector] || detector;
}
