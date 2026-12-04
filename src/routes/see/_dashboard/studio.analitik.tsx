import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import { getPromoAnalyticsAndReports } from "@/lib/promo-distribution.functions";
import {
  PROMO_CHANNEL_LABELS,
  formatRupiah,
  formatWibDateTime,
  type PromoChannel,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/analitik")({
  component: StudioAnalyticsPage,
});

function StudioAnalyticsPage() {
  const fetchAnalytics = useServerFn(getPromoAnalyticsAndReports);
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [sortBy, setSortBy] = useState<"views" | "clicks" | "orders" | "revenue">("views");

  const analyticsQ = useQuery({
    queryKey: ["promo-analytics", days],
    queryFn: () => fetchAnalytics({ data: { days } }),
  });

  if (analyticsQ.isPending) return <AdminLoading label="Memuat Analitik Konten..." />;
  const res = analyticsQ.data;
  if (!res || res.forbidden) return null;

  const sortedRows = [...res.contentRows].sort((a, b) => b[sortBy] - a[sortBy]);
  const costPerContent =
    res.contentRows.length > 0 ? res.totalCostUsd / res.contentRows.length : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(["7", "30", "90"] as const).map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? "default" : "outline"}
              onClick={() => setDays(d)}
            >
              {d} Hari
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Urutkan</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-9 rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
          >
            <option value="views">Tayangan tertinggi</option>
            <option value="clicks">Klik UTM tertinggi</option>
            <option value="orders">Order teratribusi</option>
            <option value="revenue">Pendapatan tertinggi</option>
          </select>
        </label>
      </div>

      <StudioStatStrip
        items={[
          { label: `Tayangan (${days}h)`, value: res.totals.views.toLocaleString("id-ID") },
          { label: `Klik UTM (${days}h)`, value: res.totals.clicks.toLocaleString("id-ID") },
          { label: "Order teratribusi", value: res.totals.orders.toLocaleString("id-ID"), tone: "primary" },
          {
            label: "Pendapatan teratribusi",
            value: formatRupiah(res.totals.revenue),
            hint: `Biaya konten rata-rata $${costPerContent.toFixed(2)}`,
          },
        ]}
      />

      {/* Tabel Performa Konten Promosi */}
      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Performa per Konten &amp; Atribusi Order
          </h2>
          <p className="text-xs text-muted-foreground">
            Angka klik dan order berasal dari parameter UTM internal Ebrystore (`campaign_attribution`).
          </p>
        </div>

        {sortedRows.length === 0 ? (
          <div className="p-5">
            <StudioEmptyState
              title="Belum ada konten terbit pada rentang ini"
              description="Terbitkan posting pertama Anda ke Teras atau kanal sosial untuk mulai merekam tayangan dan klik UTM."
              actionLabel="Buat Posting"
              actionTo="/see/studio/posting/baru"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Konten</th>
                  <th className="px-4 py-3 font-medium">Kanal</th>
                  <th className="px-4 py-3 font-medium text-right">Tayangan</th>
                  <th className="px-4 py-3 font-medium text-right">Klik UTM</th>
                  <th className="px-4 py-3 font-medium text-right">Order</th>
                  <th className="px-4 py-3 font-medium text-right">Pendapatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {sortedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{row.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.utmContent ? `utm_content=${row.utmContent}` : formatWibDateTime(row.publishedAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StudioStatusBadge
                        label={PROMO_CHANNEL_LABELS[row.platform as PromoChannel] ?? row.platform}
                        tone="neutral"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">{row.views.toLocaleString("id-ID")}</td>
                    <td className="px-4 py-3 text-right">{row.clicks.toLocaleString("id-ID")}</td>
                    <td className="px-4 py-3 text-right font-semibold text-primary">{row.orders}</td>
                    <td className="px-4 py-3 text-right">{formatRupiah(row.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Analitik Kiriman Teras Internal */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Analitik Organik Teras ({days} Hari Terakhir)
        </h2>
        <p className="text-xs text-muted-foreground">
          Data langsung dari tabel kiriman dan Reels internal Teras Ebrystore.
        </p>
        {res.terasTopPosts.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">Belum ada kiriman Teras dalam rentang ini.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border text-sm">
            {res.terasTopPosts.slice(0, 8).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <p className="min-w-0 flex-1 truncate text-foreground">
                  {p.body || "(Reels tanpa teks)"}
                </p>
                <div className="flex shrink-0 items-center gap-4 text-xs tabular-nums text-muted-foreground">
                  <span>{Number(p.views_count ?? 0)} tayang</span>
                  <span>{Number(p.likes_count ?? 0)} suka</span>
                  <span>{Number(p.replies_count ?? 0)} balasan</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
