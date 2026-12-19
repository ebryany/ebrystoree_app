import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Package, Server, Store } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRupiah } from "@/lib/format";
import { getScaleGrowthAndSellers } from "@/lib/scale-domains.functions";

export const Route = createFileRoute("/as/scale/seller-ops")({
  component: ScaleSellerOpsPage,
});

function ScaleSellerOpsPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [infraMonthly, setInfraMonthly] = useState("1500000");
  const [targetActiveUsers, setTargetActiveUsers] = useState("2000");
  const fetchData = useServerFn(getScaleGrowthAndSellers);

  const q = useQuery({
    queryKey: ["scale-growth", days],
    queryFn: () => fetchData({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });

  if (q.isPending) return <AdminLoading />;
  if (q.error || !q.data?.ok) {
    return (
      <AdminError
        message={
          q.data && !q.data.ok ? q.data.error : "Data operasional seller tidak dapat dimuat."
        }
      />
    );
  }

  const { sellerScorecard, lowStockProducts, topReasons, totalStoresActive } = q.data;
  const riskySellers = sellerScorecard.filter((s) => s.health === "danger").length;
  const infraCost = Math.max(0, Math.round(Number(infraMonthly.replace(/[^0-9]/g, "")) || 0));
  const activeUsers = Math.max(100, Math.round(Number(targetActiveUsers.replace(/[^0-9]/g, "")) || 1000));
  const costPer1kUsers = Math.round((infraCost / activeUsers) * 1000);
  const costPerUser = Math.round(infraCost / activeUsers);

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 8 · Skala Seller, Katalog &amp; Biaya Infrastruktur (F-141 - F-160)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Scorecard Kesehatan Seller &amp; Cost-to-Serve
          </h1>
        </div>
        <ScaleSegmentedControl
          label="Rentang waktu seller ops"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 Hari" },
            { value: "30", label: "30 Hari" },
            { value: "90", label: "90 Hari" },
          ]}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label="Toko Seller Aktif"
          value={String(totalStoresActive)}
          subtext={`${sellerScorecard.length} toko mencatat penjualan (${days}h)`}
          icon={<Store className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Toko Risiko Refund Tinggi"
          value={String(riskySellers)}
          subtext="Rasio refund >= 15% (berisiko membakar fee gateway)"
          tone={riskySellers > 0 ? "danger" : "positive"}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Produk Digital Stok Menipis"
          value={String(lowStockProducts.length)}
          subtext="Produk unique/code dengan stok tersedia <= 3"
          tone={lowStockProducts.length > 0 ? "warning" : "positive"}
          icon={<Package className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Cost-to-Serve / 1.000 MAU"
          value={formatRupiah(costPer1kUsers)}
          subtext={`${formatRupiah(costPerUser)} per user aktif per bulan`}
          icon={<Server className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Scorecard Kesehatan Seller (F-141) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="seller-scorecard-heading"
          eyebrow="F-141 & F-142 · Scorecard Kesehatan Toko"
          title={`Kontribusi GMV & Risiko Refund per Toko (${days} Hari)`}
          description="Pantau toko penyumbang omzet utama sekaligus deteksi toko dengan tingkat refund tinggi yang menggerus margin."
        />
        {sellerScorecard.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
            Belum ada transaksi toko pada periode {days} hari.
          </p>
        ) : (
          <ScaleTableRegion labelledBy="seller-scorecard-heading">
            <table className="w-full min-w-[620px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
              <caption className="sr-only">Scorecard performa dan risiko refund per toko</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">Toko</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Order</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">GMV</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Porsi</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Refund</th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">Kesehatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {sellerScorecard.map((s) => (
                  <tr key={s.storeId} className="hover:bg-surface/60">
                    <th scope="row" className="px-3.5 py-2.5 font-semibold text-foreground">
                      {s.storeName}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">{s.orderCount}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(s.gmv)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {s.sharePct}%
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {s.refundCount} ({s.refundRatePct}%)
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <ScaleStatusPill tone={s.health}>
                        {s.health === "ok"
                          ? "Sehat"
                          : s.health === "warn"
                            ? "Pantau"
                            : "Risiko Tinggi"}
                      </ScaleStatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>
        )}
      </ScaleCard>

      {/* Low Stock + Alasan Batal/Refund + Cost-to-Serve */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-145 · Peringatan Stok Produk Digital"
            title={`Stok Menipis (${lowStockProducts.length})`}
            description="Produk kode atau berkas unik dengan stok <= 3 yang berisiko gagal kirim otomatis saat ramai."
          />
          {lowStockProducts.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-4 text-xs">
              <ScaleStatusPill tone="ok">Aman</ScaleStatusPill>
              <span>Seluruh produk digital berkode/unik memiliki stok di atas ambang aman.</span>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/50 text-xs">
              {lowStockProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{p.name}</p>
                    <p className="text-muted-foreground">
                      {p.storeName} · {formatRupiah(p.price)} · terjual {p.soldCount}x
                    </p>
                  </div>
                  <ScaleStatusPill tone={p.stock === 0 ? "danger" : "warn"}>
                    Sisa {p.stock}
                  </ScaleStatusPill>
                </li>
              ))}
            </ul>
          )}
        </ScaleCard>

        <div className="space-y-6">
          <ScaleCard contain className="space-y-4">
            <ScaleSectionHeader
              eyebrow="F-160 · Kalkulator Biaya Infrastruktur"
              title="Simulasi Cost-to-Serve per 1.000 User Aktif"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="infra-cost" className="text-xs">
                  Biaya VPS + DB + Storage / Bln (Rp)
                </Label>
                <Input
                  id="infra-cost"
                  inputMode="numeric"
                  value={infraMonthly}
                  onChange={(e) => setInfraMonthly(e.target.value)}
                  className="h-11 rounded-xl tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="infra-mau" className="text-xs">
                  Jumlah User Aktif (MAU)
                </Label>
                <Input
                  id="infra-mau"
                  inputMode="numeric"
                  value={targetActiveUsers}
                  onChange={(e) => setTargetActiveUsers(e.target.value)}
                  className="h-11 rounded-xl tabular-nums"
                />
              </div>
            </div>
            <p className="rounded-xl border border-border/60 bg-surface/60 px-3.5 py-2.5 text-xs text-muted-foreground tabular-nums">
              Dengan {activeUsers.toLocaleString("id-ID")} MAU dan biaya server{" "}
              {formatRupiah(infraCost)}/bln, beban infrastruktur Anda adalah{" "}
              <strong className="text-foreground">{formatRupiah(costPerUser)}/user aktif</strong>{" "}
              ({formatRupiah(costPer1kUsers)} per 1.000 MAU).
            </p>
          </ScaleCard>

          <ScaleCard contain className="space-y-3">
            <ScaleSectionHeader
              eyebrow="F-146 · Penyebab Kebocoran Order"
              title="Alasan Pembatalan & Refund Terbanyak"
            />
            {topReasons.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Belum ada catatan alasan batal atau refund pada periode ini.
              </p>
            ) : (
              <ul className="divide-y divide-border/60 text-xs">
                {topReasons.map((r) => (
                  <li key={`${r.kind}-${r.reason}`} className="flex items-center justify-between gap-2 py-2">
                    <span className="truncate text-foreground">{r.reason}</span>
                    <ScaleStatusPill tone={r.kind === "refund" ? "danger" : "neutral"}>
                      {r.kind} · {r.count}x
                    </ScaleStatusPill>
                  </li>
                ))}
              </ul>
            )}
          </ScaleCard>
        </div>
      </div>
    </div>
  );
}
