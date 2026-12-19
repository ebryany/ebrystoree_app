import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownToLine, ArrowUpFromLine, Briefcase, ExternalLink, Loader2, ShieldAlert } from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";

import { useOwnerFinance } from "@/components/finance-os/finance-os-context";
import {
  createOwnerSavingDeposit,
  mutateOwnerFinanceEntity,
  recordOwnerTransaction,
} from "@/lib/owner-finance.functions";

export const Route = createFileRoute("/as/finance-os/bisnis")({
  component: OwnerFinanceBusinessPage,
});

function OwnerFinanceBusinessPage() {
  const { data, fmtIdr, refresh } = useOwnerFinance();
  const { businessTruth: bt, businessSummary: bs, settings, accounts, pockets } = data;

  const [drawAmount, setDrawAmount] = useState(String(Math.max(0, bs.safeToDrawIdr)));
  const [drawMode, setDrawMode] = useState<"owner_draw" | "capital_injection">("owner_draw");
  const [targetAccId, setTargetAccId] = useState(
    accounts.find((a) => !a.is_archived && a.account_type === "bank")?.id ?? "",
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  // Profit First target bps sliders
  const [pfOwner, setPfOwner] = useState(Math.round(settings.pf_owner_pay_bps / 100));
  const [pfBiz, setPfBiz] = useState(Math.round(settings.pf_business_reserve_bps / 100));
  const [pfInv, setPfInv] = useState(Math.round(settings.pf_investment_bps / 100));
  const [pfTax, setPfTax] = useState(Math.round(settings.pf_tax_zakat_bps / 100));
  const [pfVault, setPfVault] = useState(Math.round(settings.pf_profit_vault_bps / 100));
  const [savingPf, setSavingPf] = useState(false);

  const recordTxFn = useServerFn(recordOwnerTransaction);
  const depositFn = useServerFn(createOwnerSavingDeposit);
  const mutateFn = useServerFn(mutateOwnerFinanceEntity);

  const pfSum = pfOwner + pfBiz + pfInv + pfTax + pfVault;

  async function handleSaveProfitFirst() {
    if (pfSum !== 100) {
      toast.error(`Total persentase Profit First harus tepat 100% (saat ini ${pfSum}%).`);
      return;
    }
    setSavingPf(true);
    try {
      const res = await mutateFn({
        data: {
          entity: "settings",
          action: "upsert",
          payload: {
            pfOwnerPayBps: pfOwner * 100,
            pfBusinessReserveBps: pfBiz * 100,
            pfInvestmentBps: pfInv * 100,
            pfTaxZakatBps: pfTax * 100,
            pfProfitVaultBps: pfVault * 100,
          },
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Target alokasi Profit First diperbarui.");
      await refresh();
    } finally {
      setSavingPf(false);
    }
  }

  async function handleOwnerDrawOrInject(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(drawAmount.replace(/[^\d]/g, ""));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      toast.error("Masukkan nominal valid.");
      return;
    }
    if (drawMode === "owner_draw" && numeric > bs.safeToDrawIdr && bs.safeToDrawIdr > 0) {
      toast.warning("Nominal melebihi batas Safe-to-Draw. Pastikan uang escrow dan modal PPOB tidak tersentuh.");
    }
    setBusy(true);
    try {
      if (drawMode === "owner_draw" && pockets.filter((p) => !p.is_archived).length > 0) {
        const activePockets = pockets.filter((p) => !p.is_archived).slice(0, 3);
        const res = await depositFn({
          data: {
            mode: "profit_sweep",
            amountIdr: numeric,
            targetAccountId: targetAccId || null,
            splits: activePockets.map((p, idx) => ({
              pocketId: p.id,
              pocketName: p.name,
              weightBps: idx === 0 ? 5000 : idx === 1 ? 3000 : 2000,
            })),
            note: note.trim() || `Profit First Sweep EBRYSTORE (${data.periodMonth})`,
          },
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Penarikan profit EBRYSTORE & pembagian otomatis ke kantong tercatat.");
      } else {
        const res = await recordTxFn({
          data: {
            txType: drawMode,
            sourceChannel: drawMode === "owner_draw" ? "profit_sweep" : "manual",
            accountId: targetAccId || null,
            category: drawMode === "owner_draw" ? "dividen_ebrystore" : "modal_bisnis",
            incomeSource: drawMode === "owner_draw" ? "ebrystore_draw" : null,
            amountIdr: numeric,
            note:
              note.trim() ||
              (drawMode === "owner_draw" ? "Tarik gaji/dividen owner dari EBRYSTORE" : "Suntik modal pribadi ke bisnis EBRYSTORE"),
          },
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(drawMode === "owner_draw" ? "Owner Draw tercatat." : "Suntik Modal Bisnis tercatat.");
      }
      setNote("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="fos-display text-xl font-semibold tracking-tight">Bisnis EBRYSTORE: True Net Profit &amp; Profit First</h1>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Sinkronisasi langsung dari database produksi (Fee Ledger + Profit Nyata PPOB + Lhie + Bantuan Tugas − MDR − OPEX − Escrow).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/as/scale"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--fos-surface-muted)]"
          >
            Buka Scale Portal <ExternalLink className="h-3 w-3" />
          </Link>
          <Link
            to="/admin/reports"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--fos-surface-muted)]"
          >
            Laporan Admin <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {/* Top 4 True Business Truth KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="fos-solid-card space-y-1 p-4">
          <span className="text-xs font-medium text-[var(--fos-ink-muted)]">True Net Profit ({bt.periodMonth})</span>
          <p
            className={`fos-num text-2xl font-bold ${
              bs.trueNetProfitMtdIdr >= 0 ? "text-[var(--fos-positive)]" : "text-[var(--fos-negative)]"
            }`}
          >
            {fmtIdr(bs.trueNetProfitMtdIdr, { signed: true })}
          </p>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            GMV {fmtIdr(bt.gmvMtdIdr, { compact: true })} ({bt.paidOrdersMtd} order lunas)
          </p>
        </div>

        <div className="fos-solid-card space-y-1 p-4">
          <span className="text-xs font-medium text-[var(--fos-ink-muted)]">Safe-to-Draw Owner Hari Ini</span>
          <p className="fos-num text-2xl font-bold text-[var(--fos-positive)]">{fmtIdr(bs.safeToDrawIdr)}</p>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Sesudah 100% escrow + buffer OPEX/PPOB ({fmtIdr(bs.workingCapitalBufferIdr, { compact: true })})
          </p>
        </div>

        <div className="fos-solid-card space-y-1 p-4">
          <span className="text-xs font-medium text-[var(--fos-ink-muted)]">Modal Deposit Digiflazz (Live)</span>
          <p className="fos-num text-2xl font-bold">{fmtIdr(bt.ppobDepositIdr)}</p>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Profit Nyata PPOB MTD: <strong className="fos-num">{fmtIdr(bt.ppobProfitMtdIdr)}</strong>
          </p>
        </div>

        <div className="fos-solid-card space-y-1 p-4">
          <span className="text-xs font-medium text-[var(--fos-ink-muted)]">Pipeline Pelunasan DP 50%</span>
          <p className="fos-num text-2xl font-bold">{fmtIdr(bt.dpPendingFinalIdr)}</p>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Bantuan Tugas & Jasa aktif menunggu pelunasan final
          </p>
        </div>
      </div>

      {/* Unified P&L Breakdown Table + Escrow Wall */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="fos-solid-card space-y-3 p-5 xl:col-span-7">
          <h2 className="text-sm font-semibold">Bedah Laba Bersih Terpadu (Menutup Gap Laporan Lama)</h2>
          <div className="fos-table-wrap" tabIndex={0} role="region" aria-label="Bedah laba bersih EBRYSTORE">
            <table className="fos-table">
              <thead>
                <tr>
                  <th>Komponen Laba / Biaya</th>
                  <th>Sumber Tabel DB</th>
                  <th className="text-right">Nominal MTD</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-medium">+ Komisi & Fee Ledger (Admin, Digital, Jasa, Payout, Reseller)</td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">platform_revenue_ledger</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-positive)]">{fmtIdr(bt.feeLedgerMtdIdr)}</td>
                </tr>
                <tr>
                  <td className="font-medium">
                    + Profit Nyata TerasPPOB (Omzet {fmtIdr(bt.ppobGrossMtdIdr, { compact: true })} − Modal {fmtIdr(bt.ppobCostMtdIdr, { compact: true })})
                  </td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">digiflazz_private.jobs</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-positive)]">{fmtIdr(bt.ppobProfitMtdIdr)}</td>
                </tr>
                <tr>
                  <td className="font-medium">
                    + Profit Nyata Produk Lhie Platform (Omzet {fmtIdr(bt.lhieGrossMtdIdr, { compact: true })} − Modal {fmtIdr(bt.lhieCostMtdIdr, { compact: true })})
                  </td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">lhie_private.jobs</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-positive)]">{fmtIdr(bt.lhieProfitMtdIdr)}</td>
                </tr>
                <tr>
                  <td className="font-medium">+ Bantuan Tugas Platform & PO Terverifikasi</td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">orders + po_payments</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-positive)]">
                    {fmtIdr(bt.servicePlatformMtdIdr + bt.poVerifiedMtdIdr)}
                  </td>
                </tr>
                <tr>
                  <td className="font-medium">− Biaya MDR Payment Gateway (Order + Topup Saldo)</td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">payments + credit_topups</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-negative)]">
                    -{fmtIdr(bt.gatewayMdrMtdIdr + bt.topupMdrMtdIdr)}
                  </td>
                </tr>
                <tr>
                  <td className="font-medium">− Biaya Transfer Payout Seller & Biaya Token 9Router AI</td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">withdrawals + ai_private</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-negative)]">
                    -{fmtIdr(bt.disbursementCostMtdIdr + bs.aiCostMtdIdr)}
                  </td>
                </tr>
                <tr>
                  <td className="font-medium">− OPEX Bulanan (VPS, Domain, Cloud, Operasional)</td>
                  <td className="fos-mono text-xs text-[var(--fos-ink-muted)]">platform_operating_expenses</td>
                  <td className="fos-num text-right font-semibold text-[var(--fos-negative)]">-{fmtIdr(bt.opexMtdIdr)}</td>
                </tr>
                <tr className="bg-[var(--fos-surface-muted)]">
                  <td colSpan={2} className="font-bold">
                    = TRUE UNIFIED NET PROFIT ({bt.periodMonth})
                  </td>
                  <td className="fos-num text-right text-base font-bold">{fmtIdr(bs.trueNetProfitMtdIdr)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Owner Draw / Capital Injection + Profit First Config */}
        <div className="space-y-4 xl:col-span-5">
          <div className="fos-solid-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Tarik Gaji/Dividen (Owner Draw) & Suntik Modal</h2>
              <Briefcase className="h-4 w-4 text-[var(--fos-ink-muted)]" />
            </div>

            <form onSubmit={handleOwnerDrawOrInject} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDrawMode("owner_draw")}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    drawMode === "owner_draw"
                      ? "border-[var(--fos-accent)] bg-[var(--fos-surface-muted)]"
                      : "border-[var(--fos-border)]"
                  }`}
                >
                  <ArrowDownToLine className="h-3.5 w-3.5 text-[var(--fos-positive)]" /> Tarik Profit
                </button>
                <button
                  type="button"
                  onClick={() => setDrawMode("capital_injection")}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    drawMode === "capital_injection"
                      ? "border-[var(--fos-accent)] bg-[var(--fos-surface-muted)]"
                      : "border-[var(--fos-border)]"
                  }`}
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5 text-[var(--fos-warning)]" /> Suntik Modal
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Nominal (IDR)</label>
                  <input
                    type="number"
                    min={1000}
                    required
                    value={drawAmount}
                    onChange={(e) => setDrawAmount(e.target.value)}
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Rekening Pribadi</label>
                  <select
                    value={targetAccId}
                    onChange={(e) => setTargetAccId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="">Tanpa akun spesifik</option>
                    {accounts
                      .filter((a) => !a.is_archived)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.safe_alias}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  drawMode === "owner_draw"
                    ? "Catatan: Gaji founder bulan ini"
                    : "Catatan: Top up deposit Digiflazz / perpanjang VPS"
                }
                className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
              />

              <Button
                label={
                  drawMode === "owner_draw"
                    ? "Eksekusi Profit Sweep ke Pribadi"
                    : "Catat Suntik Modal ke Bisnis"
                }
                variant="primary"
                type="submit"
                isLoading={busy}
              />
            </form>
          </div>

          {/* Profit First Split Engine */}
          <div className="fos-solid-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Profit First Allocation Engine</h2>
              <Badge label={`Total ${pfSum}%`} variant={pfSum === 100 ? "success" : "error"} />
            </div>

            <div className="space-y-2 text-xs">
              {[
                { label: "Gaji Owner", val: pfOwner, set: setPfOwner, idr: bs.profitFirstPlan.ownerPayIdr },
                { label: "Cadangan Modal Bisnis", val: pfBiz, set: setPfBiz, idr: bs.profitFirstPlan.businessReserveIdr },
                { label: "Investasi / Tabungan", val: pfInv, set: setPfInv, idr: bs.profitFirstPlan.investmentIdr },
                { label: "Pajak & Zakat", val: pfTax, set: setPfTax, idr: bs.profitFirstPlan.taxZakatIdr },
                { label: "Profit Vault", val: pfVault, set: setPfVault, idr: bs.profitFirstPlan.profitVaultIdr },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span>{row.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="fos-num text-[var(--fos-ink-muted)]">{fmtIdr(row.idr)}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={row.val}
                        onChange={(e) => row.set(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        aria-label={`Persentase ${row.label}`}
                        className="fos-num w-14 rounded border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-1.5 py-0.5 text-right text-xs font-semibold"
                      />
                      <span>%</span>
                    </div>
                  </div>
                  <ProgressBar label={row.label} value={row.val} max={100} variant="neutral" isLabelHidden />
                </div>
              ))}
            </div>

            <Button
              label="Simpan Rasio Profit First"
              variant="secondary"
              size="sm"
              isLoading={savingPf}
              isDisabled={pfSum !== 100}
              onClick={handleSaveProfitFirst}
            />
          </div>
        </div>
      </div>

      {/* Explicit Escrow Wall Reminder */}
      <div className="fos-solid-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2.5 text-xs">
          <ShieldAlert className="h-5 w-5 shrink-0 text-[var(--fos-negative)]" />
          <div>
            <p className="font-semibold">Total Kewajiban Pihak Ketiga / Escrow Aktif: {fmtIdr(bs.totalThirdPartyLiabilitiesIdr)}</p>
            <p className="text-[var(--fos-ink-muted)]">
              Saldo Buyer {fmtIdr(bt.buyerCreditLiabilityIdr)} • Saldo Seller {fmtIdr(bt.sellerBalanceLiabilityIdr)} • Escrow Digital & Jasa{" "}
              {fmtIdr(bt.heldDigitalEscrowIdr + bt.heldServiceEscrowIdr)} • Payout Antre {fmtIdr(bt.pendingPayoutNetIdr)}
            </p>
          </div>
        </div>
        <Badge label="Wajib Tersedia 100% di Rekening Operasional" variant="error" />
      </div>
    </div>
  );
}
