import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DailySpendPoint, ForecastPoint } from "../types";
import { formatCurrency, formatShortDate } from "../utils/format";

interface SpendPulseChartProps {
  dailySeries: DailySpendPoint[];
  forecastSeries: ForecastPoint[];
  daysWindow: number;
  onChangeDays: (days: number) => void;
}

interface ChartDatum {
  day: string;
  label: string;
  actualSpend: number | null;
  rollingAvg: number | null;
  anomalyPeak: number | null;
  anomalyCount: number;
  maxScore: number;
  forecastSpend: number | null;
  forecastUpper: number | null;
  forecastLower: number | null;
}

function CustomTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  const isForecast = row.actualSpend === null && row.forecastSpend !== null;

  return (
    <div
      style={{
        background: "rgba(9, 13, 24, 0.96)",
        border: row.anomalyCount > 0 ? "1px solid rgba(244,63,94,0.55)" : "1px solid rgba(148,163,184,0.24)",
        borderRadius: 14,
        padding: "12px 14px",
        boxShadow: "0 20px 44px -16px rgba(0,0,0,0.9)",
        minWidth: 196,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span className="mono" style={{ fontSize: "0.76rem", color: "#cbd5e1", fontWeight: 600 }}>
          {row.label}
        </span>
        {isForecast ? (
          <span className="severity-badge sev-low">FORECAST</span>
        ) : row.anomalyCount > 0 ? (
          <span className="severity-badge sev-critical">ANOMALY</span>
        ) : null}
      </div>

      {row.actualSpend !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: 4 }}>
          <span style={{ color: "#94a3b8" }}>Daily Spend</span>
          <span className="mono" style={{ fontWeight: 700, color: "#f8fafc" }}>
            {formatCurrency(row.actualSpend)}
          </span>
        </div>
      )}

      {row.rollingAvg !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", marginBottom: 4 }}>
          <span style={{ color: "#94a3b8" }}>7d Baseline</span>
          <span className="mono" style={{ color: "#22d3ee" }}>
            {formatCurrency(row.rollingAvg)}
          </span>
        </div>
      )}

      {row.forecastSpend !== null && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: 4 }}>
            <span style={{ color: "#c4b5fd" }}>Projected</span>
            <span className="mono" style={{ fontWeight: 700, color: "#ddd6fe" }}>
              {formatCurrency(row.forecastSpend)}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem" }}>
            <span style={{ color: "#94a3b8" }}>80% Band</span>
            <span className="mono" style={{ color: "#94a3b8" }}>
              {formatCurrency(row.forecastLower)}–{formatCurrency(row.forecastUpper)}
            </span>
          </div>
        </>
      )}

      {row.anomalyCount > 0 && (
        <div
          style={{
            marginTop: 8,
            paddingTop: 7,
            borderTop: "1px solid rgba(244,63,94,0.22)",
            display: "flex",
            justifyContent: "space-between",
            fontSize: "0.75rem",
            color: "#fda4af",
          }}
        >
          <span>{row.anomalyCount} flagged spike{row.anomalyCount > 1 ? "s" : ""}</span>
          <span className="mono">Score {row.maxScore.toFixed(0)}</span>
        </div>
      )}
    </div>
  );
}

export function SpendPulseChart({
  dailySeries,
  forecastSeries,
  daysWindow,
  onChangeDays,
}: SpendPulseChartProps) {
  const chartData: ChartDatum[] = dailySeries.map((pt, idx) => {
    const spend = Number(pt.total_spend);
    const isLastActual = idx === dailySeries.length - 1;
    return {
      day: pt.day,
      label: formatShortDate(`${pt.day}T12:00:00Z`),
      actualSpend: spend,
      rollingAvg: Number(pt.rolling_avg),
      anomalyPeak: pt.anomaly_count > 0 ? spend : null,
      anomalyCount: pt.anomaly_count,
      maxScore: pt.max_anomaly_score,
      forecastSpend: isLastActual ? spend : null,
      forecastUpper: isLastActual ? spend : null,
      forecastLower: isLastActual ? spend : null,
    };
  });

  for (const fp of forecastSeries) {
    chartData.push({
      day: fp.day,
      label: formatShortDate(`${fp.day}T12:00:00Z`),
      actualSpend: null,
      rollingAvg: null,
      anomalyPeak: null,
      anomalyCount: 0,
      maxScore: 0,
      forecastSpend: Number(fp.projected_spend),
      forecastUpper: Number(fp.upper_bound),
      forecastLower: Number(fp.lower_bound),
    });
  }

  return (
    <div className="glass-panel" style={{ padding: "22px 24px" }}>
      <div className="panel-header">
        <div>
          <div className="panel-title">Spend Pulse & Anomaly Horizon</div>
          <div className="panel-subtitle">
            Daily ledger velocity overlaid with 7-day rolling baseline, crimson anomaly beacons, and 7-day EMA forecast
          </div>
        </div>
        <div className="segmented">
          {[14, 30, 60].map((d) => (
            <button
              key={d}
              type="button"
              className={daysWindow === d ? "active" : ""}
              onClick={() => onChangeDays(d)}
            >
              {d}D
            </button>
          ))}
        </div>
      </div>

      <div style={{ width: "100%", height: 345 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 14, right: 14, left: 0, bottom: 4 }}>
            <defs>
              <linearGradient id="spendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.38} />
                <stop offset="65%" stopColor="#22d3ee" stopOpacity={0.09} />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="forecastBandGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(148,163,184,0.08)" strokeDasharray="3 5" vertical={false} />
            <XAxis
              dataKey="label"
              stroke="#64748b"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", fill: "#64748b" }}
              tickLine={false}
              axisLine={false}
              minTickGap={22}
            />
            <YAxis
              stroke="#64748b"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", fill: "#64748b" }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
              width={56}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="forecastUpper"
              stroke="none"
              fill="url(#forecastBandGrad)"
              connectNulls
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="actualSpend"
              stroke="#22d3ee"
              strokeWidth={2.2}
              fill="url(#spendAreaGrad)"
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="rollingAvg"
              stroke="#34d399"
              strokeWidth={1.6}
              strokeDasharray="4 4"
              dot={false}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="forecastSpend"
              stroke="#a78bfa"
              strokeWidth={2.2}
              strokeDasharray="6 4"
              dot={{ r: 3, fill: "#a78bfa", strokeWidth: 0 }}
              connectNulls
            />
            <Scatter
              dataKey="anomalyPeak"
              fill="#f43f5e"
              shape={(props: unknown) => {
                const { cx, cy } = props as { cx?: number; cy?: number };
                if (cx === undefined || cy === undefined) return <g />;
                return (
                  <g>
                    <circle cx={cx} cy={cy} r={11} fill="rgba(244,63,94,0.22)" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={5.5}
                      fill="#f43f5e"
                      stroke="#fff1f2"
                      strokeWidth={1.8}
                    />
                  </g>
                );
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 18,
          marginTop: 12,
          paddingTop: 12,
          borderTop: "1px solid rgba(148,163,184,0.1)",
          fontSize: "0.75rem",
          color: "#94a3b8",
          flexWrap: "wrap",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span style={{ width: 10, height: 3, borderRadius: 2, background: "#22d3ee" }} />
          Observed Daily Spend
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span style={{ width: 12, height: 2, borderTop: "2px dashed #34d399" }} />
          7-Day Rolling Baseline
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span style={{ width: 12, height: 2, borderTop: "2px dashed #a78bfa" }} />
          7-Day ML/EMA Forecast
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: "#f43f5e",
              boxShadow: "0 0 10px #f43f5e",
            }}
          />
          Flagged Anomaly Spike
        </span>
      </div>
    </div>
  );
}
