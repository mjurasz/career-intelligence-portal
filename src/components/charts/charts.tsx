"use client";
/**
 * Single-series charts (one categorical slot, so no legend). Thin marks, rounded data-ends,
 * recessive grid, hover tooltips, and a table view for accessibility.
 */
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { stroke: "var(--chart-axis)", fontSize: 11, tickLine: false, axisLine: false } as const;

function TooltipBox({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-card px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-medium">{label}</p>
      <p className="tabular-nums text-muted-foreground">{payload[0].value}{unit ? ` ${unit}` : ""}</p>
    </div>
  );
}

function TableView<T extends Record<string, unknown>>({ data, x, y, caption }: { data: T[]; x: keyof T; y: keyof T; caption: string }) {
  return (
    <details className="mt-1 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none">Table</summary>
      <table className="mt-1 w-full">
        <caption className="sr-only">{caption}</caption>
        <tbody>{data.map((d, i) => <tr key={i} className="border-t"><td className="py-0.5">{String(d[x])}</td><td className="text-right tabular-nums">{String(d[y])}</td></tr>)}</tbody>
      </table>
    </details>
  );
}

export function ColumnChart<T extends Record<string, unknown>>({ data, x, y, unit, caption, height = 200 }: { data: T[]; x: keyof T & string; y: keyof T & string; unit?: string; caption: string; height?: number }) {
  return (
    <figure aria-label={caption}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data as Record<string, unknown>[]} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey={x as string} {...axis} interval={0} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<TooltipBox unit={unit} />} />
          <Bar dataKey={y as string} fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
      <TableView data={data} x={x} y={y} caption={caption} />
    </figure>
  );
}

export function RankedBars<T extends Record<string, unknown>>({ data, x, y, unit, caption }: { data: T[]; x: keyof T & string; y: keyof T & string; unit?: string; caption: string }) {
  const height = Math.max(120, data.length * 26 + 16);
  return (
    <figure aria-label={caption}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data as Record<string, unknown>[]} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap={4}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey={x as string} {...axis} width={130} />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<TooltipBox unit={unit} />} />
          <Bar dataKey={y as string} fill="var(--series-1)" radius={[0, 4, 4, 0]} maxBarSize={16} label={{ position: "right", fontSize: 11, fill: "var(--chart-axis)" }} />
        </BarChart>
      </ResponsiveContainer>
      <TableView data={data} x={x} y={y} caption={caption} />
    </figure>
  );
}

export function TrendLine<T extends Record<string, unknown>>({ data, x, y, unit, caption, height = 200 }: { data: T[]; x: keyof T & string; y: keyof T & string; unit?: string; caption: string; height?: number }) {
  return (
    <figure aria-label={caption}>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data as Record<string, unknown>[]} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey={x as string} {...axis} minTickGap={24} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} content={<TooltipBox unit={unit} />} />
          <Line type="monotone" dataKey={y as string} stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
        </LineChart>
      </ResponsiveContainer>
      <TableView data={data} x={x} y={y} caption={caption} />
    </figure>
  );
}
