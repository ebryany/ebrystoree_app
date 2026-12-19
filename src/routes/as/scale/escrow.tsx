import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Clock, Landmark, ShieldCheck, Wallet } from "@/components/icons/lucide-compat";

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
import { getScaleEscrowAndTreasury } from "@/lib/scale-domains.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/escrow")({
  component: ScaleEscrowPage,
});

function ScaleEscrowPage() {
  const [stressPct, setStressPct] = useState<"25" | "50" | "75" | "100">("50");
  const [cashBankInput, setCashBankInput] = useState("10000000");
  const fetchEscrow = useServerFn(getScaleEscrowAndTreasury);

  const q = useQuery({
    queryKey: ["scale-escrow"],
    queryFn: () => fetchEscrow({ data: { days: 30 } }),
    staleTime: 30_000,
  });

  if (q.isPending) return <AdminLoading />;
  if (q.error || !q.data?.ok) {
    return (
      <AdminError
        message={q.data && !q.data.ok ? q.data.error : "Data Escrow & Treasury tidak dapat dimuat."}
      />
    );
  }

  const res = q.data;
  const bankCash = Math.max(0, Math.round(Number(cashBankInput.replace(/[^0-9]/g, "")) || 0));
  const stressDemand =
    Math.round((res.sellerAvailableLiability * Number(stressPct)) / 100) + res.pendingPayoutNet;
  const cashAfterStress = bankCash - stressDemand;
  const balanceInvariantOk = bankCash >= res.totalObligations;

  const agingRows = [
    { label: "0 - 3 Hari (Normal)", ...res.aging.d0_3, tone: "ok" as const },
    { label: "4 - 7 Hari (Pantau)", ...res.aging.d4_7, tone: "neutral" as const },
    { label: "8 - 14 Hari (Tindak Lanjut)", ...res.aging.d8_14, tone: "warn" as const },
    { label: "> 14 Hari (Menggantung Lama)", ...res.aging.d15_plus, tone: "danger" as const },
  ];

  return (
    <div className="space-y-6 sm:space-y-7">
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
          Domain 5 · Escrow, Treasury &amp; Kontrol Liabilitas Dana (F-081 - F-100)
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
          Kesehatan Escrow, Liabilitas &amp; Likuiditas
        </h1>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label="Total Kewajiban Pihak Ketiga"
          value={formatRupiah(res.totalObligations)}
          subtext="Saldo pembeli + seller tersedia + escrow tertahan + payout antre"
          icon={<Landmark className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Escrow Sedang Tertahan"
          value={formatRupiah(res.totalHeldEscrow)}
          subtext={`Digital ${res.heldDigitalCount} (${formatRupiah(res.heldDigitalAmount)}) · Jasa ${res.heldServiceCount} (${formatRupiah(res.heldServiceAmount)})`}
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Saldo Pembeli & Seller Tersedia"
          value={formatRupiah(res.buyerCreditLiability + res.sellerAvailableLiability)}
          subtext={`${res.activeBuyerCreditHolders} pemegang Saldo Ebrystore · Seller ${formatRupiah(res.sellerAvailableLiability)}`}
          icon={<Wallet className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Payout Antre & SLA Rata-Rata"
          value={`${res.pendingPayoutCount} antre (${res.avgPayoutHours} jam)`}
          subtext={`Total neto antre ${formatRupiah(res.pendingPayoutNet)} · ${res.completedPayoutCount} selesai`}
          tone={res.pendingPayoutCount > 0 ? "warning" : "positive"}
          icon={<Clock className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Simulasi Stres Likuiditas & Neraca Dana (F-082 & F-098) */}
      <ScaleCard contain className="space-y-5">
        <ScaleSectionHeader
          eyebrow="F-082 & F-098 · Cek Neraca Kas & Stres Likuiditas"
          title="Uji Ketahanan Rekening Penampung Bank"
          description="Masukkan saldo nyata rekening bank + saldo settlement gateway Anda untuk memastikan kas cukup menutup seluruh dana pihak ketiga serta lonjakan penarikan serentak."
          action={
            <ScaleSegmentedControl
              label="Skenario penarikan serentak seller"
              value={stressPct}
              onChange={setStressPct}
              options={[
                { value: "25", label: "25% Tarik" },
                { value: "50", label: "50% Tarik" },
                { value: "75", label: "75% Tarik" },
                { value: "100", label: "100% Tarik" },
              ]}
            />
          }
        />

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="bank-cash-input">Saldo Rekening Bank + Gateway Saat Ini (Rp)</Label>
            <Input
              id="bank-cash-input"
              inputMode="numeric"
              value={cashBankInput}
              onChange={(e) => setCashBankInput(e.target.value)}
              className="h-12 rounded-xl font-display text-base font-semibold tabular-nums"
            />
            <p className="text-[11px] text-muted-foreground">
              Hanya dipakai simulasi di layar Anda, tidak disimpan ke server.
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Cek Neraca Penuh (Kas vs Liabilitas)</span>
              <ScaleStatusPill tone={balanceInvariantOk ? "ok" : "danger"}>
                {balanceInvariantOk ? "Kas Cukup" : "Defisit Kas"}
              </ScaleStatusPill>
            </div>
            <p
              className={cn(
                "font-display text-xl font-semibold tabular-nums",
                balanceInvariantOk ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
              )}
            >
              {bankCash - res.totalObligations >= 0 ? "+" : ""}
              {formatRupiah(bankCash - res.totalObligations)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Selisih kas milik operasional murni di atas seluruh kewajiban pihak ketiga.
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Sisa Kas Jika {stressPct}% Seller Tarik Hari Ini
              </span>
              <ScaleStatusPill tone={cashAfterStress >= 0 ? "ok" : "danger"}>
                {cashAfterStress >= 0 ? "Tahan Stres" : "Kurang Likuiditas"}
              </ScaleStatusPill>
            </div>
            <p
              className={cn(
                "font-display text-xl font-semibold tabular-nums",
                cashAfterStress >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
              )}
            >
              {cashAfterStress >= 0 ? "+" : ""}
              {formatRupiah(cashAfterStress)}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              Kebutuhan cair mendadak: {formatRupiah(stressDemand)}
            </p>
          </div>
        </div>
      </ScaleCard>

      {/* Aging Escrow & Pemulihan Saldo Negatif Seller */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-083 & F-089 · Aging Report Escrow"
            title="Umur Dana Escrow yang Sedang Tertahan"
            description={
              res.disputedEscrowCount > 0
                ? `${res.disputedEscrowCount} pesanan sedang bersengketa (${formatRupiah(res.disputedEscrowAmount)}).`
                : "Saat ini tidak ada dana escrow yang sedang dalam sengketa aktif."
            }
          />
          <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface/50 text-xs">
            {agingRows.map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-semibold text-foreground">{row.label}</p>
                  <p className="text-muted-foreground tabular-nums">{row.count} pesanan</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums">{formatRupiah(row.amount)}</span>
                  <ScaleStatusPill tone={row.count === 0 ? "neutral" : row.tone}>
                    {row.count}
                  </ScaleStatusPill>
                </div>
              </li>
            ))}
          </ul>
        </ScaleCard>

        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            eyebrow="F-078 & F-095 · Clawback Tracker"
            title={`Toko dengan Saldo Negatif (${res.negativeStores.length})`}
            description="Seller yang saldonya negatif (misalnya akibat refund pasca-pencairan) dan harus ditutup dari penjualan berikutnya."
          />
          {res.negativeStores.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-4 text-xs text-foreground">
              <ScaleStatusPill tone="ok">Aman</ScaleStatusPill>
              <span>Tidak ada toko dengan saldo ledger negatif saat ini.</span>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 rounded-2xl border border-destructive/30 bg-destructive/[0.04] text-xs">
              {res.negativeStores.map((st) => (
                <li key={st.storeId} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="flex items-center gap-2 font-semibold text-foreground">
                    <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
                    {st.storeName}
                  </span>
                  <span className="font-semibold tabular-nums text-destructive">
                    -{formatRupiah(st.deficitIdr)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ScaleCard>
      </div>

      {/* Antrean Payout Menunggu */}
      {res.recentPendingPayouts.length > 0 ? (
        <ScaleCard contain className="space-y-4">
          <ScaleSectionHeader
            id="pending-payouts-heading"
            eyebrow="F-088 · Antrean Pencairan"
            title={`Penarikan Seller Menunggu Selesai (${res.pendingPayoutCount})`}
          />
          <ScaleTableRegion labelledBy="pending-payouts-heading">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 text-left text-xs">
              <caption className="sr-only">Daftar penarikan seller yang masih dalam proses</caption>
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">No. Payout</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5">Toko</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Bruto</th>
                  <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">Neto Transfer</th>
                  <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {res.recentPendingPayouts.map((w) => (
                  <tr key={w.id} className="hover:bg-surface/60">
                    <th scope="row" className="px-3.5 py-2.5 font-mono font-medium">
                      {w.withdrawalNumber}
                    </th>
                    <td className="px-3 py-2.5">{w.storeName}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatRupiah(w.grossAmount)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatRupiah(w.netAmount)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <ScaleStatusPill tone={w.status === "needs_reconciliation" ? "danger" : "warn"}>
                        {w.status}
                      </ScaleStatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScaleTableRegion>
        </ScaleCard>
      ) : null}
    </div>
  );
}
