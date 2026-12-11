import { useMemo } from "react";
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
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
  isSwitching: boolean;
  onChangeDays: (days: number) => void;
}

interface ChartDatum {
  day: string;
  label: string;
  actualSpend: number | null;
  rollingAvg: number | null;
  anomalyCount: number;
  maxScore: number;
  forecastSpend: number | null;
  forecastUpper: number | null;
  forecastLower: number | null;
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: ChartDatum;
  index?: number;
}

function renderAnomalyDot({ cx, cy, payload, index }: CustomDotProps) {
  if (
    !payload ||
    payload.actualSpend === null ||
    payload.anomalyCount <= 0 ||
    cx === undefined ||
    cy === undefined
  ) {
    return <g key={`empty-${index}`} />;
  }

  return (
    <g key={`anomaly-${payload.day}`}>
      <circle cx={cx} cy={cy} r={10} fill="rgba(220, 38, 38, 0.14)" />
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill="#dc2626"
        stroke="#ffffff"
        strokeWidth={2}
      />
    </g>
  );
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
        background: "#ffffff",
        border: row.anomalyCount > 0 ? "1px solid #fca5a5" : "1px solid #d1cdc1",
        borderRadius: 12,
        padding: "12px 14px",
        boxShadow: "0 10px 28px rgba(17, 19, 24, 0.12)",
        minWidth: 230,
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span className="mono" style={{ fontSize: "0.76rem", color: "#111318", fontWeight: 700 }}>
          {row.label}
        </span>
        {isForecast ? (
          <span className="severity-badge sev-low">Forecast</span>
        ) : row.anomalyCount > 0 ? (
          <span className="severity-badge sev-critical">Anomaly</span>
        ) : null}
      </div>

      {row.actualSpend !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: "0.8rem" }}>
          <span style={{ color: "#525866" }}>Daily spend</span>
          <span className="mono" style={{ fontWeight: 700, color: "#111318" }}>
            {formatCurrency(row.actualSpend)}
          </span>
        </div>
      )}

      {row.rollingAvg !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: "0.77rem" }}>
          <span style={{ color: "#525866" }}>7-day avg</span>
          <span className="mono" style={{ color: "#0f5132" }}>
            {formatCurrency(row.rollingAvg)}
          </span>
        </div>
      )}

      {row.forecastSpend !== null && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: "0.8rem" }}>
            <span style={{ color: "#525866" }}>Projected</span>
            <span className="mono" style={{ fontWeight: 700, color: "#4f46e5" }}>
              {formatCurrency(row.forecastSpend)}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: "0.75rem" }}>
            <span style={{ color: "#858b99" }}>80% range</span>
            <span className="mono" style={{ color: "#525866" }}>
              {formatCurrency(row.forecastLower)} – {formatCurrency(row.forecastUpper)}
            </span>
          </div>
        </>
      )}

      {row.anomalyCount > 0 && (
        <div
          style={{
            marginTop: 2,
            paddingTop: 6,
            borderTop: "1px solid #fee2e2",
            display: "flex",
            justifyContent: "space-between",
            gap: 16,
            fontSize: "0.75rem",
            color: "#dc2626",
            fontWeight: 600,
          }}
        >
          <span>{row.anomalyCount} flagged spike{row.anomalyCount > 1 ? "s" : ""}</span>
          <span className="mono">Score {row.maxScore.toFixed(0)}/100</span>
        </div>
      )}
    </div>
  );
}

export function SpendPulseChart({
  dailySeries,
  forecastSeries,
  daysWindow,
  isSwitching,
  onChangeDays,
}: SpendPulseChartProps) {
  const chartData = useMemo<ChartDatum[]>(() => {
    const rows: ChartDatum[] = dailySeries.map((pt, idx) => {
      const spend = Number(pt.total_spend);
      const isLastActual = idx === dailySeries.length - 1;
      return {
        day: pt.day,
        label: formatShortDate(`${pt.day}T12:00:00Z`),
        actualSpend: spend,
        rollingAvg: Number(pt.rolling_avg),
        anomalyCount: pt.anomaly_count,
        maxScore: pt.max_anomaly_score,
        forecastSpend: isLastActual ? spend : null,
        forecastUpper: isLastActual ? spend : null,
        forecastLower: isLastActual ? spend : null,
      };
    });

    for (const fp of forecastSeries) {
      rows.push({
        day: fp.day,
        label: formatShortDate(`${fp.day}T12:00:00Z`),
        actualSpend: null,
        rollingAvg: null,
        anomalyCount: 0,
        maxScore: 0,
        forecastSpend: Number(fp.projected_spend),
        forecastUpper: Number(fp.upper_bound),
        forecastLower: Number(fp.lower_bound),
      });
    }
    return rows;
  }, [dailySeries, forecastSeries]);

  return (
    <div
      className="card"
      style={{
        padding: "20px 22px",
        height: 472,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div className="panel-header">
        <div>
          <div className="panel-title">Daily Spending</div>
          <div className="panel-subtitle">
            Observed daily spend, 7-day average, flagged spikes, and 7-day forecast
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
              {d}d
            </button>
          ))}
        </div>
      </div>

      <div className={`chart-stage ${isSwitching ? "chart-stage-loading" : ""}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 14, right: 12, left: 0, bottom: 2 }}>
            <defs>
              <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f5132" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#0f5132" stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.12} />
                <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#eceae3" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              stroke="#858b99"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", fill: "#858b99" }}
              tickLine={false}
              axisLine={{ stroke: "#e5e2d9" }}
              minTickGap={26}
            />
            <YAxis
              stroke="#858b99"
              tick={{ fontSize: 11, fontFamily: "JetBrains Mono, monospace", fill: "#858b99" }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
              width={54}
            />
            <Tooltip content={<CustomTooltip />} isAnimationActive={false} />
            <Area
              type="monotone"
              dataKey="forecastUpper"
              stroke="none"
              fill="url(#forecastFill)"
              connectNulls
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="actualSpend"
              stroke="#111318"
              strokeWidth={2}
              fill="url(#spendFill)"
              dot={renderAnomalyDot}
              activeDot={{ r: 4, fill: "#111318", stroke: "#ffffff", strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="rollingAvg"
              stroke="#0f5132"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="forecastSpend"
              stroke="#4f46e5"
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={{ r: 2.5, fill: "#4f46e5", strokeWidth: 0 }}
              connectNulls
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 18,
          marginTop: 10,
          paddingTop: 10,
          borderTop: "1px solid var(--border-subtle)",
          fontSize: "0.74rem",
          color: "var(--text-secondary)",
          flexWrap: "wrap",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 12, height: 2, background: "#111318" }} />
          Daily spend
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 12, height: 2, borderTop: "2px dashed #0f5132" }} />
          7-day average
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 12, height: 2, borderTop: "2px dashed #4f46e5" }} />
          7-day forecast
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#dc2626" }} />
          Flagged anomaly
        </span>
      </div>
    </div>
  );
}
