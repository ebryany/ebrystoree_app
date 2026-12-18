import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatRupiah } from "@/lib/format";

function compactRupiah(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} jt`;
  if (value >= 1_000) return `${Math.round(value / 1_000)} rb`;
  return String(value);
}

function shortDate(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
}

function fullDate(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("id-ID", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

/** Grafik area interaktif Dark Precision SaaS (code-split agar muat awal /seller tetap ringan). */
export default function SellerTrendChart({
  data,
  masked = false,
}: {
  data: Array<{ date: string; total: number }>;
  masked?: boolean;
}) {
  const minTickGap = data.length <= 7 ? 8 : data.length <= 14 ? 14 : 22;

  return (
    <div style={{ width: "100%", height: 248 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 2 }}>
          <defs>
            <linearGradient id="sellerTrendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.2} />
              <stop offset="80%" stopColor="var(--color-primary)" stopOpacity={0.03} />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--border)"
            strokeOpacity={0.85}
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            minTickGap={minTickGap}
            stroke="var(--muted-foreground)"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tickFormatter={(v) => (masked ? "***" : compactRupiah(Number(v)))}
            width={52}
            stroke="var(--muted-foreground)"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ stroke: "var(--color-primary)", strokeWidth: 1.25, strokeDasharray: "3 3" }}
            contentStyle={{
              background: "var(--popover)",
              border: "1px solid var(--border)",
              borderRadius: "0.75rem",
              color: "var(--popover-foreground)",
              fontSize: 12,
              padding: "8px 12px",
              boxShadow: "none",
            }}
            labelStyle={{
              color: "var(--muted-foreground)",
              fontSize: 11,
              fontWeight: 500,
              marginBottom: 3,
            }}
            labelFormatter={(v) => fullDate(String(v))}
            formatter={(value: number) => [
              masked ? "Rp ••••••" : formatRupiah(Number(value)),
              "Pendapatan dilepas",
            ]}
          />
          {/* Linear, bukan monotone: hari tanpa penjualan tetap 0 agar angka selalu jujur. */}
          <Area
            type="linear"
            dataKey="total"
            stroke="var(--color-primary)"
            strokeWidth={2}
            fill="url(#sellerTrendGrad)"
            activeDot={{
              r: 4.5,
              fill: "var(--precision-lime)",
              stroke: "var(--color-foreground)",
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
