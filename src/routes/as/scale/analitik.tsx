import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Repeat, ShoppingBag, TrendingUp, Users } from "@/components/icons/lucide-compat";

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

export const Route = createFileRoute("/as/scale/analitik")({
  component: ScaleAnalitikPage,
});

function ScaleAnalitikPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [cacInput, setCacInput] = useState("15000");
  const [takeRatePct, setTakeRatePct] = useState("7");
  const fetchGrowth = useServerFn(getScaleGrowthAndSellers);

  const q = useQuery({
    queryKey: ["scale-growth", days],
    queryFn: () => fetchGrowth({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });

  if (q.isPending) return <AdminLoading />;
  if (q.error || !q.data?.ok) {
    return (
      <AdminError
        message={
          q.data && !q.data.ok ? q.data.error : "Data retensi & unit economics tidak dapat dimuat."
        }
      />
    );
  }

  const { funnel, creditAdoption, topProducts } = q.data;
  const cac = Math.max(0, Math.round(Number(cacInput.replace(/[^0-9]/g, "")) || 0));
  const rate = Math.max(0.5, Math.min(50, Number(takeRatePct.replace(/[^0-9.]/g, "")) || 7)) / 100;
  const effectiveAov = funnel.aov > 0 ? funnel.aov : 50_000;
  const estOrdersPerYear = Math.max(1, funnel.avgOrdersPerBuyer * 4);
  const estLtv = Math.round(effectiveAov * estOrdersPerYear * rate);
  const ltvToCac = cac > 0 ? Number((estLtv / cac).toFixed(2)) : 0;
  const netProfitPerOrder = Math.max(1, Math.round(effectiveAov * rate));
  const paybackOrders = cac > 0 ? Math.ceil(cac / netProfitPerOrder) : 0;

  const funnelSteps = [
    { label: "Total Akun Terdaftar", value: funnel.registeredUsers, pct: 100 },
    {
      label: `Mulai Checkout (${days} hari)`,
      value: funnel.orderingUsers,
      pct:
        funnel.registeredUsers > 0
          ? Math.min(100, Math.round((funnel.orderingUsers / funnel.registeredUsers) * 100))
          : 0,
    },
    {
      label: `Pembeli Lunas (${days} hari)`,
      value: funnel.uniqueBuyers,
      pct:
        funnel.registeredUsers > 0
          ? Math.min(100, Math.round((funnel.uniqueBuyers / funnel.registeredUsers) * 100))
          : 0,
    },
    {
      label: `Repeat Buyer (>= 2 Order dalam ${days}h)`,
      value: funnel.repeatBuyers,
      pct:
        funnel.uniqueBuyers > 0
          ? Math.min(100, Math.round((funnel.repeatBuyers / funnel.uniqueBuyers) * 100))
          : 0,
    },
  ];

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 7 · Pertumbuhan, Retensi &amp; Unit Economics (F-121 - F-140)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Retensi Pengguna, Funnel &amp; Pareto Produk
          </h1>
        </div>
        <ScaleSegmentedControl
          label="Periode analitik retensi"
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
          label="Paying User Rate"
          value={`${funnel.payingRatePct}%`}
          subtext={`${funnel.uniqueBuyers} pembeli aktif dari ${funnel.registeredUsers} akun terdaftar`}
          icon={<Users className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Repeat Buyer Rate"
          value={`${funnel.repeatRatePct}%`}
          subtext={`${funnel.multiMonthBuyers90d}/${funnel.totalBuyers90d} pembeli aktif lintas bulan (90h)`}
          tone={funnel.repeatRatePct >= 20 ? "positive" : "neutral"}
          icon={<Repeat className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="AOV & Frekuensi Order"
          value={formatRupiah(funnel.aov)}
          subtext={`Rata-rata ${funnel.avgOrdersPerBuyer} order lunas per pembeli`}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Checkout Abandonment"
          value={`${funnel.abandonmentPct}%`}
          subtext={`Adopsi Saldo Ebrystore ${creditAdoption.adoptionPct}% dari order lunas`}
          tone={funnel.abandonmentPct <= 50 ? "positive" : "warning"}
          icon={<ShoppingBag className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Funnel & Kalkulator LTV vs CAC */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-121 - F-124 · Funnel Konversi Aktual"
            title="Corong Aktivasi hingga Repeat Order"
            description="Menampilkan berapa persen user terdaftar yang benar-benar checkout, melunasi pembayaran, lalu kembali berbelanja."
          />
          <div className="space-y-3">
            {funnelSteps.map((step) => (
              <div key={step.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">{step.label}</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {step.value.toLocaleString("id-ID")} ({step.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${Math.max(step.value > 0 ? 4 : 0, step.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </ScaleCard>

        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-126 & F-127 · Unit Economics (LTV vs CAC)"
            title="Kalkulator Balik Modal Biaya Akuisisi User"
            description="Uji berapa biaya iklan per 1 user baru (CAC) yang masih sehat terhadap estimasi nilai bersih pembeli setahun."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="cac-in" className="text-xs">
                Biaya Akuisisi / User (CAC, Rp)
              </Label>
              <Input
                id="cac-in"
                inputMode="numeric"
                value={cacInput}
                onChange={(e) => setCacInput(e.target.value)}
                className="h-11 rounded-xl tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rate-in" className="text-xs">
                Asumsi Laba Bersih Platform (%)
              </Label>
              <Input
                id="rate-in"
                inputMode="decimal"
                value={takeRatePct}
                onChange={(e) => setTakeRatePct(e.target.value)}
                className="h-11 rounded-xl tabular-nums"
              />
            </div>
          </div>

          <dl className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/60 px-4 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">Estimasi LTV Bersih / Pembeli (1 Tahun)</dt>
              <dd className="font-semibold tabular-nums text-foreground">{formatRupiah(estLtv)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">Rasio LTV : CAC (target sehat &gt;= 3x)</dt>
              <dd>
                <ScaleStatusPill tone={ltvToCac >= 3 ? "ok" : ltvToCac >= 1.5 ? "warn" : "danger"}>
                  {ltvToCac}x
                </ScaleStatusPill>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">Payback Order (balik modal CAC)</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {paybackOrders} order / pembeli
              </dd>
            </div>
          </dl>
        </ScaleCard>
      </div>

      {/* Pareto Top 10 Produk */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="pareto-products-heading"
          eyebrow="F-139 · Analisis Pareto 80/20"
          title={`Top 10 Produk & Layanan Penyumbang GMV (${days} Hari)`}
        />
        {topProducts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
            Belum ada produk terjual pada rentang {days} hari terakhir.
          </p>
        ) : (
          <ScaleTableRegion labelledBy="pareto-products-heading">
            <table className="w-full min-w-[540px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
              <caption className="sr-only">Top 10 produk penyumbang GMV</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">Produk / Jasa</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Terjual</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">GMV</th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">Porsi GMV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {topProducts.map((p) => (
                  <tr key={p.name} className="hover:bg-surface/60">
                    <th scope="row" className="max-w-xs truncate px-3.5 py-2.5 font-medium text-foreground">
                      {p.name}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">{p.count}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(p.gmv)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums text-muted-foreground">
                      {p.sharePct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>
        )}
      </ScaleCard>
    </div>
  );
}
