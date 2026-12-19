import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Landmark,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  GuardrailTierTable,
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { currentYearMonth, formatBpsAsPercent } from "@/lib/scale-economics";
import { getScalePulseOverview } from "@/lib/scale-economics.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/")({
  component: ScalePulsePage,
});

function ScalePulsePage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [tierKind, setTierKind] = useState<"digital" | "service">("digital");
  const fetchOverview = useServerFn(getScalePulseOverview);
  const periodMonth = currentYearMonth();

  const overviewQ = useQuery({
    queryKey: ["scale-overview", days, periodMonth],
    queryFn: () => fetchOverview({ data: { days: Number(days), periodMonth } }),
    staleTime: 30_000,
  });

  if (overviewQ.isPending) return <AdminLoading />;
  if (overviewQ.error || !overviewQ.data?.ok) {
    return (
      <AdminError
        message={
          overviewQ.data && !overviewQ.data.ok
            ? overviewQ.data.error
            : "Ringkasan Scale Produk tidak dapat dimuat."
        }
      />
    );
  }

  const res = overviewQ.data;
  const { metrics, policy, guardrailDigital, guardrailService } = res;
  const activeGuardrail = tierKind === "digital" ? guardrailDigital : guardrailService;
  const anyGuardrailLoss = guardrailDigital.hasAnyLoss || guardrailService.hasAnyLoss;

  return (
    <div className="space-y-6 sm:space-y-7">
      {/* Header halaman + pemilih rentang periode */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Daily Owner Pulse · Periode {days} Hari &amp; OPEX {res.periodMonth}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Kesehatan Profit &amp; Skala Marketplace
          </h1>
        </div>
        <ScaleSegmentedControl
          label="Rentang waktu analitik"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 Hari" },
            { value: "30", label: "30 Hari" },
            { value: "90", label: "90 Hari" },
          ]}
        />
      </div>

      {!res.migrationReady ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-foreground"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              Tabel <code>gateway_fee_profiles</code> &amp; <code>platform_operating_expenses</code>{" "}
              menunggu migrasi SQL <code>20261205080000</code> diterapkan. Angka transaksi tetap
              dimuat langsung dari database live.
            </span>
          </div>
        </div>
      ) : null}

      {/* Hero Executive Bento: Laba Bersih + Break-Even Meter + Status Guardrail */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
        <ScaleCard className="flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                Laba / Rugi Bersih ({days} hari dikurangi OPEX {res.periodMonth})
              </p>
              <p
                className={cn(
                  "font-display text-3xl font-semibold tracking-[-0.035em] tabular-nums sm:text-4xl",
                  metrics.netProfitIdr >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-destructive",
                )}
              >
                {metrics.netProfitIdr >= 0 ? "+" : ""}
                {formatRupiah(metrics.netProfitIdr)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Kontribusi transaksi bersih {formatRupiah(metrics.netTransactionContribution)}{" "}
                dikurangi OPEX {formatRupiah(metrics.totalOpexIdr)}
              </p>
            </div>
            <ScaleStatusPill tone={metrics.breakEven.isProfitable ? "ok" : "warn"}>
              {metrics.breakEven.isProfitable ? "Di Atas Break-Even" : "Menuju Break-Even"}
            </ScaleStatusPill>
          </div>

          {/* Break-Even Meter */}
          <div className="space-y-2.5 rounded-2xl border border-border/60 bg-surface/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                Cakupan Biaya Operasional Bulanan (OPEX)
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {metrics.breakEven.coveragePercent}%
              </span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={metrics.breakEven.coveragePercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Persentase cakupan biaya operasional bulanan"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-300",
                  metrics.breakEven.isProfitable ? "bg-emerald-600 dark:bg-emerald-500" : "bg-primary",
                )}
                style={{ width: `${metrics.breakEven.coveragePercent}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {metrics.totalOpexIdr === 0
                ? "Belum ada pos OPEX dicatat untuk bulan ini. Catat biaya VPS, Supabase, dan maintainer di menu Laba Rugi."
                : metrics.breakEven.isProfitable
                  ? `Seluruh OPEX ${formatRupiah(metrics.totalOpexIdr)} sudah tertutup. Surplus bersih ${formatRupiah(metrics.netProfitIdr)}.`
                  : `Kurang ${formatRupiah(metrics.breakEven.remainingOpexIdr)} lagi untuk impas (estimasi butuh tambahan GMV ${formatRupiah(metrics.breakEven.estimatedGmvNeededIdr)} atau sekitar ${metrics.breakEven.estimatedOrdersNeeded} order).`}
            </p>
          </div>
        </ScaleCard>

        {/* Status Guardrail Tarif Aktif */}
        <ScaleCard className="flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">Guardrail Tarif Aktif</p>
              <ScaleStatusPill tone={anyGuardrailLoss ? "danger" : "ok"}>
                {anyGuardrailLoss ? "Berpotensi Boncos" : "Anti-Boncos Aman"}
              </ScaleStatusPill>
            </div>
            <dl className="divide-y divide-border/60 text-xs">
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Biaya layanan pembeli</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {policy.adminFeeMode === "flat"
                    ? `${formatRupiah(policy.adminFeeFlat)} flat`
                    : `${formatBpsAsPercent(policy.adminFeePercentBps)} + ${formatRupiah(policy.adminFeeFlat)}`}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Komisi produk digital</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {formatBpsAsPercent(policy.digitalCommissionBps)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Komisi jasa marketplace</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {formatBpsAsPercent(policy.serviceCommissionBps)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Fee penarikan seller</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {formatBpsAsPercent(policy.withdrawalFeeBps)}
                  {policy.withdrawalFeeFlat > 0
                    ? ` + ${formatRupiah(policy.withdrawalFeeFlat)}`
                    : ""}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild className="min-h-11 flex-1 rounded-full">
              <Link to={"/as/scale/tarif" as never}>
                Atur Tarif
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" className="min-h-11 rounded-full">
              <Link to={"/as/scale/simulator" as never}>Simulator</Link>
            </Button>
          </div>
        </ScaleCard>
      </div>

      {/* 4 Bento KPI Tiles */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label={`Nilai Transaksi / GMV (${days}h)`}
          value={formatRupiah(metrics.gmv)}
          subtext={`${metrics.paidOrders} order lunas dari ${metrics.totalOrders} dibuat (konversi ${metrics.checkoutConversionPercent}%) · AOV ${formatRupiah(metrics.aov)}`}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Pendapatan Bruto vs Gateway"
          value={formatRupiah(metrics.platformGrossRevenue)}
          subtext={`Biaya gateway ${formatRupiah(metrics.gatewayCostTotal)} · transfer bank ${formatRupiah(metrics.disbursementCostTotal)}`}
          tone={metrics.netTransactionContribution >= 0 ? "positive" : "danger"}
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Liabilitas Dana Pihak Ketiga"
          value={formatRupiah(metrics.totalThirdPartyLiability)}
          subtext={`Saldo pembeli ${formatRupiah(metrics.buyerCreditLiability)} · saldo seller ${formatRupiah(metrics.sellerBalanceLiability)}`}
          tone={metrics.negativeSellerCount > 0 ? "warning" : "neutral"}
          icon={<Landmark className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="User Terdaftar & Pembeli Aktif"
          value={`${metrics.uniquePayingUsers} / ${metrics.registeredUsers}`}
          subtext={`Paying rate ${metrics.payingRatePercent}% (${days} hari) · ${metrics.uniqueOrderingUsers} user mulai checkout`}
          icon={<Users className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Banner AI Profit Advisor */}
      <ScaleCard className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary">
            <Bot className="size-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-base font-semibold tracking-[-0.02em] text-foreground">
                AI Profit &amp; Anti-Loss Advisor
              </p>
              <ScaleStatusPill tone={anyGuardrailLoss || res.negativeMarginTotalCount > 0 ? "danger" : "ok"}>
                {anyGuardrailLoss
                  ? `${guardrailDigital.lossCount + guardrailService.lossCount} titik rawan rugi`
                  : res.negativeMarginTotalCount > 0
                    ? `${res.negativeMarginTotalCount} order margin negatif`
                    : "Margin dasar aman"}
              </ScaleStatusPill>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
              Audit otomatis konfigurasi biaya layanan, komisi digital/jasa, biaya gateway, OPEX, dan simulasi tarif anti-rugi berbasis data transaksi aktual Anda.
            </p>
          </div>
        </div>
        <Button asChild className="min-h-11 shrink-0 gap-2 rounded-full px-5">
          <Link to={"/as/scale/ai-advisor" as never}>
            Buka AI Profit Advisor
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </ScaleCard>

      {/* Guardrail 8 Titik Harga (Live) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="pulse-guardrail-heading"
          eyebrow={`Gateway Acuan: ${res.activeGatewayProvider.toUpperCase()}`}
          title="Uji Anti-Boncos pada 8 Titik Harga"
          description="Menunjukkan laba bersih nyata Ebrystore di setiap nominal transaksi berdasarkan konfigurasi tarif & profil gateway yang aktif saat ini."
          action={
            <ScaleSegmentedControl
              label="Jenis transaksi uji guardrail"
              value={tierKind}
              onChange={setTierKind}
              options={[
                { value: "digital", label: "Produk Digital" },
                { value: "service", label: "Jasa Marketplace" },
              ]}
            />
          }
        />
        <GuardrailTierTable
          captionId="pulse-guardrail-heading"
          caption="Tabel uji margin 8 titik harga aktif"
          points={activeGuardrail.points}
        />
      </ScaleCard>

      {/* Deteksi Order Aktual Bermargin Negatif (F-045) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="negative-margin-heading"
          eyebrow="Deteksi Kebocoran Aktual (F-045)"
          title={`Order Bermargin Negatif (${res.negativeMarginTotalCount})`}
          description="Pesanan lunas yang estimasi/realisasi biaya gateway-nya lebih besar daripada pendapatan admin/komisi yang diterima platform."
          action={
            <Button asChild variant="outline" className="min-h-11 rounded-full">
              <Link to={"/as/scale/laba-rugi" as never}>
                <Wallet className="size-4" aria-hidden="true" />
                Lihat P&amp;L Lengkap
              </Link>
            </Button>
          }
        />

        {res.negativeMarginOrders.length === 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3.5 text-sm text-foreground">
            <ScaleStatusPill tone="ok">Bersih</ScaleStatusPill>
            <span>
              Tidak ditemukan order lunas bermargin negatif dalam {days} hari terakhir.
            </span>
          </div>
        ) : (
          <ScaleTableRegion labelledBy="negative-margin-heading">
            <table className="w-full min-w-[620px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
              <caption className="sr-only">Daftar order lunas dengan margin negatif</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">
                    Nomor Order
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5">
                    Provider
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
                    Total Bayar
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
                    Admin Fee
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
                    Est. Gateway
                  </th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">
                    Selisih Rugi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {res.negativeMarginOrders.map((row) => (
                  <tr key={row.orderId} className="hover:bg-surface/60">
                    <th scope="row" className="whitespace-nowrap px-3.5 py-2.5 font-mono font-medium">
                      {row.orderNumber}
                    </th>
                    <td className="whitespace-nowrap px-3 py-2.5 capitalize text-muted-foreground">
                      {row.provider}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                      {formatRupiah(row.total)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                      {formatRupiah(row.adminFee)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      -{formatRupiah(row.estimatedGatewayFee)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums text-destructive">
                      {formatRupiah(row.estimatedNetProfit)}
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
