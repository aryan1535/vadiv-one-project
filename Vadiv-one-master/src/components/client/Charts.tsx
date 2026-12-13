"use client";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";

const fmtINR = (paise: number) => {
  const r = paise / 100;
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`;
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`;
  if (Math.abs(r) >= 1e3) return `₹${(r / 1e3).toFixed(0)}K`;
  return `₹${r.toFixed(0)}`;
};
const fmt = (money: boolean) => (v: number) => (money ? fmtINR(v) : v.toLocaleString("en-IN"));
const tooltipStyle = { borderRadius: 8, border: "1px solid #d6d3d1", fontSize: 12, background: "var(--tt-bg, #fff)" };

type Series = { key: string; label: string };
const COLORS = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)"];

export function TrendChart({ data, xKey, series, money = true, height = 260 }: { data: Record<string, string | number>[]; xKey: string; series: Series[]; money?: boolean; height?: number }) {
  return (
    <div className="viz-root" style={{ height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tickFormatter={fmt(money)} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} width={56} />
          <Tooltip formatter={(v) => fmt(money)(Number(v))} contentStyle={tooltipStyle} cursor={{ stroke: "var(--viz-text)", strokeDasharray: "3 3" }} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.slice(0, 3).map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={COLORS[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BarsChart({ data, xKey, series, money = true, height = 260, horizontal = false }: { data: Record<string, string | number>[]; xKey: string; series: Series[]; money?: boolean; height?: number; horizontal?: boolean }) {
  return (
    <div className="viz-root" style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 12, left: horizontal ? 8 : 0, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid stroke="var(--viz-grid)" vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" tickFormatter={fmt(money)} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey={xKey} width={130} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} />
            </>
          ) : (
            <>
              <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} interval={0} />
              <YAxis tickFormatter={fmt(money)} tick={{ fontSize: 11, fill: "var(--viz-text)" }} tickLine={false} axisLine={false} width={56} />
            </>
          )}
          <Tooltip formatter={(v) => fmt(money)(Number(v))} contentStyle={tooltipStyle} cursor={{ fill: "var(--viz-grid)", opacity: 0.5 }} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
          {series.slice(0, 3).map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLORS[i]} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
