import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CreditCard, QrCode, RefreshCw, Wallet } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { formatBpsAsPercent } from "@/lib/scale-economics";
import { getScaleGatewayAndBacktest } from "@/lib/scale-domains.functions";

export const Route = createFileRoute("/as/scale/gateway")({
  component: ScaleGatewayPage,
});

function ScaleGatewayPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const fetchData = useServerFn(getScaleGatewayAndBacktest);

  const q = useQuery({
    queryKey: ["scale-gateway", days],
    queryFn: () => fetchData({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });

  if (q.isPending) return <AdminLoading />;
  if (q.error || !q.data?.ok) {
    return (
      <AdminError
        message={q.data && !q.data.ok ? q.data.error : "Analitik gateway tidak dapat dimuat."}
      />
    );
  }

  const res = q.data;
  const totalGwFee = res.providerStats.reduce((s, p) => s + p.estGatewayFee, 0);
  const totalVol = res.providerStats.reduce((s, p) => s + p.volume, 0);
  const blendedRate = totalVol > 0 ? ((totalGwFee / totalVol) * 100).toFixed(2) : "0.00";

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 2 · Payment Gateway, QRIS &amp; Disbursement (F-021 - F-040)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Performa &amp; Biaya Payment Gateway
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ScaleSegmentedControl
            label="Rentang waktu gateway"
            value={days}
            onChange={setDays}
            options={[
              { value: "7", label: "7 Hari" },
              { value: "30", label: "30 Hari" },
              { value: "90", label: "90 Hari" },
            ]}
          />
          <Button asChild variant="outline" className="min-h-10 rounded-full bg-card">
            <Link to={"/as/scale/tarif" as never}>
              Ubah Profil Tarif
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label={`Volume Terproses (${days}h)`}
          value={formatRupiah(totalVol)}
          subtext={`Rata-rata rasio fee efektif ${blendedRate}%`}
          icon={<CreditCard className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Estimasi Biaya Gateway"
          value={formatRupiah(totalGwFee)}
          subtext="Dihitung berdasarkan profil berjenjang tiap provider"
          tone={totalGwFee > 0 ? "warning" : "neutral"}
          icon={<RefreshCw className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Konversi QRIS Lunas"
          value={`${res.qris.conversionPct}%`}
          subtext={`${res.qris.paid} lunas · ${res.qris.expired} kedaluwarsa dari ${res.qris.total} kode`}
          tone={res.qris.conversionPct >= 50 ? "positive" : "warning"}
          icon={<QrCode className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Top-up Saldo Ebrystore"
          value={formatRupiah(res.topup.volume)}
          subtext={`${res.topup.paidCount} lunas · est. biaya gateway ${formatRupiah(res.topup.estGatewayFee)}`}
          icon={<Wallet className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Tabel Performa & Success Rate per Provider */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="gw-perf-heading"
          eyebrow="F-028 & F-030 · Performa Provider"
          title={`Success Rate & Efisiensi Biaya per Provider (${days} Hari)`}
          description="Bandingkan tingkat keberhasilan bayar dan rasio potongan biaya aktual/estimasi pada setiap kanal pembayaran."
        />

        {res.providerStats.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
            Belum ada transaksi pembayaran pada rentang {days} hari terakhir.
          </p>
        ) : (
          <ScaleTableRegion labelledBy="gw-perf-heading">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
              <caption className="sr-only">Performa payment gateway per provider</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">Provider</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Total</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Lunas</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Kedaluwarsa</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Success Rate</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Volume Lunas</th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">Est. Biaya</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {res.providerStats.map((row) => (
                  <tr key={row.provider} className="hover:bg-surface/60">
                    <th scope="row" className="px-3.5 py-2.5 font-semibold capitalize text-foreground">
                      {row.provider}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.total}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {row.paid}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {row.expired}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <ScaleStatusPill
                        tone={row.successRate >= 60 ? "ok" : row.successRate >= 30 ? "warn" : "danger"}
                      >
                        {row.successRate}%
                      </ScaleStatusPill>
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                      {formatRupiah(row.volume)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums text-destructive">
                      -{formatRupiah(row.estGatewayFee)} ({row.effectiveFeePct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>
        )}
      </ScaleCard>

      {/* Matriks Profil Tarif Berjenjang Terdaftar */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-021 & F-039 · Profil Tarif & Settlement"
            title="Matriks Tarif Gateway Terdaftar"
            description="Menampilkan skema tier bawah vs tier atas serta lama pencairan dana (T+N hari)."
          />
          <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/50">
            {res.profiles.map((p) => (
              <li key={p.provider} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {p.displayName}{" "}
                    {p.isActive ? (
                      <span className="ml-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                        Acuan Utama
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-muted-foreground tabular-nums">
                    {p.tierThresholdIdr > 0
                      ? `< ${formatRupiah(p.tierThresholdIdr)}: ${formatBpsAsPercent(p.belowThresholdBps)} + ${formatRupiah(p.belowThresholdFlatIdr)} · >= ${formatRupiah(p.tierThresholdIdr)}: ${formatBpsAsPercent(p.aboveThresholdBps)} + ${formatRupiah(p.aboveThresholdFlatIdr)}`
                      : `Flat rate: ${formatBpsAsPercent(p.aboveThresholdBps)} + ${formatRupiah(p.aboveThresholdFlatIdr)}`}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 font-mono text-[11px] font-medium text-foreground">
                  T+{p.settlementDays} hari
                </span>
              </li>
            ))}
          </ul>
        </ScaleCard>

        {/* Antrean Rekonsiliasi & Payout Terbuka */}
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-033 · Antrean Rekonsiliasi & Payout"
            title={`Tugas Terbuka (${res.openTasks.length})`}
            description="Pembayaran terlambat (late payment reconciliation) atau pengajuan payout yang menunggu tindakan finance."
          />
          {res.openTasks.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-4 text-xs text-foreground">
              <ScaleStatusPill tone="ok">Bersih</ScaleStatusPill>
              <span>Tidak ada antrean rekonsiliasi pembayaran terlambat atau payout tertahan.</span>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/50 text-xs">
              {res.openTasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{t.title}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {t.task_number} · {t.task_type}
                    </p>
                  </div>
                  <ScaleStatusPill tone={t.priority === "high" ? "danger" : "warn"}>
                    {t.status}
                  </ScaleStatusPill>
                </li>
              ))}
            </ul>
          )}
        </ScaleCard>
      </div>
    </div>
  );
}
