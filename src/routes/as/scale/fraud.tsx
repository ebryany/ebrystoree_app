import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, ShieldAlert, ShieldCheck, Wallet } from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { getScaleFraudAndForecast } from "@/lib/scale-domains.functions";

export const Route = createFileRoute("/as/scale/fraud")({
  component: ScaleFraudPage,
});

function ScaleFraudPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const { switchPortal, switchingTo } = usePortalSwitch();
  const fetchFraud = useServerFn(getScaleFraudAndForecast);

  const q = useQuery({
    queryKey: ["scale-fraud", days],
    queryFn: () => fetchFraud({ data: { days: Number(days) } }),
    staleTime: 30_000,
  });

  if (q.isPending) return <AdminLoading />;
  if (q.error || !q.data?.ok) {
    return (
      <AdminError
        message={
          q.data && !q.data.ok
            ? q.data.error
            : "Data integritas & fraud ekonomi tidak dapat dimuat."
        }
      />
    );
  }

  const { integrity, amountAnomalies, velocity } = q.data;

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain 9 · Pencegahan Fraud Ekonomi &amp; Audit Ledger (F-161 - F-180)
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Integritas Ledger &amp; Deteksi Anomali Finansial
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ScaleSegmentedControl
            label="Rentang waktu audit fraud"
            value={days}
            onChange={setDays}
            options={[
              { value: "7", label: "7 Hari" },
              { value: "30", label: "30 Hari" },
              { value: "90", label: "90 Hari" },
            ]}
          />
          <Button
            type="button"
            variant="outline"
            className="min-h-10 rounded-full bg-card"
            disabled={switchingTo === "security"}
            onClick={() => void switchPortal("security", "/as/see/securityserv")}
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            Buka Security SOC
          </Button>
        </div>
      </div>

      {/* Status Audit Integritas Otomatis (F-166, F-174, F-175) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label="Audit credit_ledger (Saldo Minus)"
          value={String(integrity.negativeCreditUsersCount)}
          subtext="Wajib selalu 0 (anti double-spend Saldo Ebrystore)"
          tone={integrity.negativeCreditUsersCount === 0 ? "positive" : "danger"}
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Double-Paid Order Terdeteksi"
          value={String(integrity.doublePaidOrderCount)}
          subtext="Cek idempotensi pembayaran lunas per pesanan"
          tone={integrity.doublePaidOrderCount === 0 ? "positive" : "danger"}
          icon={<ShieldAlert className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Selisih Nominal Bayar"
          value={String(integrity.amountAnomalyCount)}
          subtext="Underpay atau overpay dibanding expected_amount"
          tone={integrity.amountAnomalyCount === 0 ? "positive" : "warning"}
          icon={<ShieldAlert className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Kecepatan Payout (7 Hari)"
          value={`${velocity.withdrawals7dCount} pengajuan`}
          subtext={`Volume ${formatRupiah(velocity.withdrawal7dVolume)} · ${velocity.refundCount} refund (${days}h)`}
          icon={<Wallet className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Ringkasan Kesehatan Integritas */}
      <ScaleCard contain className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
              F-174 &amp; F-175 · Verifikasi Ledger Otomatis
            </p>
            <h2 className="font-display text-lg font-semibold text-foreground">
              Status Keseimbangan &amp; Anti-Kebocoran Finansial
            </h2>
          </div>
          <ScaleStatusPill tone={integrity.allClean ? "ok" : "warn"}>
            {integrity.allClean ? "Semua Invariant Bersih" : "Perlu Peninjauan"}
          </ScaleStatusPill>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 text-xs">
          <li className="flex items-center justify-between rounded-2xl border border-border/60 bg-surface/60 px-4 py-3">
            <span className="text-muted-foreground">Saldo negatif pembeli (`credit_ledger`)</span>
            <ScaleStatusPill tone={integrity.negativeCreditUsersCount === 0 ? "ok" : "danger"}>
              {integrity.negativeCreditUsersCount} akun
            </ScaleStatusPill>
          </li>
          <li className="flex items-center justify-between rounded-2xl border border-border/60 bg-surface/60 px-4 py-3">
            <span className="text-muted-foreground">Saldo negatif toko (`seller_ledger`)</span>
            <ScaleStatusPill tone={integrity.negativeSellerStoresCount === 0 ? "ok" : "warn"}>
              {integrity.negativeSellerStoresCount} toko
            </ScaleStatusPill>
          </li>
          <li className="flex items-center justify-between rounded-2xl border border-border/60 bg-surface/60 px-4 py-3">
            <span className="text-muted-foreground">Pembayaran ganda pada 1 order</span>
            <ScaleStatusPill tone={integrity.doublePaidOrderCount === 0 ? "ok" : "danger"}>
              {integrity.doublePaidOrderCount} kasus
            </ScaleStatusPill>
          </li>
          <li className="flex items-center justify-between rounded-2xl border border-border/60 bg-surface/60 px-4 py-3">
            <span className="text-muted-foreground">Total nilai refund ({days} hari)</span>
            <span className="font-semibold tabular-nums text-foreground">
              {formatRupiah(velocity.refundTotalAmount)}
            </span>
          </li>
        </ul>
      </ScaleCard>

      {/* Tabel Anomali Nominal Bayar (F-165) */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="amount-anomalies-heading"
          eyebrow="F-165 · Underpay / Overpay Detector"
          title={`Anomali Selisih Nominal Pembayaran (${integrity.amountAnomalyCount})`}
          description="Menandai pembayaran lunas yang nominal `paid_amount`-nya berbeda dari `expected_amount` (termasuk kode unik atau transfer kurang/lebih)."
        />
        {amountAnomalies.length === 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-4 text-xs text-foreground">
            <ScaleStatusPill tone="ok">Presisi 100%</ScaleStatusPill>
            <span>Tidak ada selisih nominal pembayaran pada periode {days} hari terakhir.</span>
          </div>
        ) : (
          <ScaleTableRegion labelledBy="amount-anomalies-heading">
            <table className="w-full min-w-[600px] border-separate border-spacing-0 text-left text-xs">
              <caption className="sr-only">Daftar pembayaran dengan selisih nominal</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">Order / Payment</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5">Provider</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Tagihan</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Dibayar</th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">Selisih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {amountAnomalies.map((a) => (
                  <tr key={a.paymentNumber} className="hover:bg-surface/60">
                    <th scope="row" className="px-3.5 py-2.5 font-mono font-medium">
                      {a.orderNumber}
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        {a.paymentNumber}
                      </span>
                    </th>
                    <td className="px-3 py-2.5 capitalize text-muted-foreground">{a.provider}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatRupiah(a.expected)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatRupiah(a.paid)}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <ScaleStatusPill tone={a.diff < 0 ? "danger" : "warn"}>
                        {a.diff >= 0 ? "+" : ""}
                        {formatRupiah(a.diff)}
                      </ScaleStatusPill>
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
