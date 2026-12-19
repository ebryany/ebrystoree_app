import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Calculator, Download, Landmark, Plus, Printer, Scale, TrendingUp } from "@/components/icons/lucide-compat";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";

import { downloadSafeCsv, useOwnerFinance } from "@/components/finance-os/finance-os-context";
import { mutateOwnerFinanceEntity } from "@/lib/owner-finance.functions";

export const Route = createFileRoute("/as/finance-os/investasi")({
  component: OwnerFinanceInvestmentsTaxPage,
});

const ASSET_CLASS_LABELS: Record<string, string> = {
  idx_stock: "Saham IDX",
  mutual_fund: "Reksadana",
  sbn: "SBN / ORI / Sukuk",
  gold: "Emas",
  deposit: "Deposito",
  us_equity: "Saham/ETF US",
  crypto_spot: "Crypto Spot",
  physical: "Aset Fisik",
};

const PIE_COLORS = ["#111418", "#0369a1", "#15803d", "#b45309", "#4f46e5", "#64748b", "#b91c1c", "#0f766e"];

function OwnerFinanceInvestmentsTaxPage() {
  const { data, fmtIdr, refresh } = useOwnerFinance();
  const { investments, debtsReceivables, debtSimulation, taxZakat } = data;

  // Add Investment state
  const [assetClass, setAssetClass] = useState<
    "idx_stock" | "mutual_fund" | "sbn" | "gold" | "deposit" | "us_equity" | "crypto_spot" | "physical"
  >("idx_stock");
  const [symbol, setSymbol] = useState("");
  const [invName, setInvName] = useState("");
  const [platform, setPlatform] = useState("");
  const [qty, setQty] = useState("1");
  const [avgBuy, setAvgBuy] = useState("");
  const [curPrice, setCurPrice] = useState("");
  const [isSharia, setIsSharia] = useState(false);

  // Add Debt/Receivable state
  const [drKind, setDrKind] = useState<"debt" | "receivable">("debt");
  const [counterparty, setCounterparty] = useState("");
  const [principal, setPrincipal] = useState("");
  const [aprPct, setAprPct] = useState("0");
  const [monthlyPay, setMonthlyPay] = useState("");

  const mutateFn = useServerFn(mutateOwnerFinanceEntity);

  const byClass = new Map<string, number>();
  let totalCostIdr = 0;
  let totalMarketIdr = 0;
  for (const inv of investments) {
    const cost = Math.round(inv.quantity * inv.avg_buy_price_idr);
    const val = Math.round(inv.quantity * inv.current_price_idr);
    totalCostIdr += cost;
    totalMarketIdr += val;
    byClass.set(inv.asset_class, (byClass.get(inv.asset_class) ?? 0) + val);
  }
  const pieData = Array.from(byClass.entries())
    .filter(([, v]) => v > 0)
    .map(([k, v]) => ({ name: ASSET_CLASS_LABELS[k] ?? k, value: v }));
  const totalUnrealizedPnl = totalMarketIdr - totalCostIdr;
  const totalRoiPct = totalCostIdr > 0 ? Number(((totalUnrealizedPnl / totalCostIdr) * 100).toFixed(2)) : 0;

  async function handleAddInvestment(e: React.FormEvent) {
    e.preventDefault();
    const q = Number(qty);
    const avg = Number(avgBuy);
    const cur = Number(curPrice || avgBuy);
    if (!symbol.trim() || !invName.trim() || q <= 0 || avg <= 0) {
      toast.error("Lengkapi simbol, nama, jumlah unit, dan harga beli rata-rata.");
      return;
    }
    const res = await mutateFn({
      data: {
        entity: "investment",
        action: "upsert",
        payload: {
          assetClass,
          symbol: symbol.trim().toUpperCase(),
          name: invName.trim(),
          platform: platform.trim(),
          quantity: q,
          avgBuyPriceIdr: avg,
          currentPriceIdr: cur,
          isSharia,
        },
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Aset investasi ditambahkan ke portofolio.");
    setSymbol("");
    setInvName("");
    setAvgBuy("");
    setCurPrice("");
    await refresh();
  }

  async function handleAddDebtReceivable(e: React.FormEvent) {
    e.preventDefault();
    const p = Number(principal.replace(/[^\d]/g, ""));
    if (!counterparty.trim() || p <= 0) return;
    const res = await mutateFn({
      data: {
        entity: "debt_receivable",
        action: "upsert",
        payload: {
          kind: drKind,
          counterparty: counterparty.trim(),
          principalIdr: p,
          remainingIdr: p,
          interestRateBps: Math.round((Number(aprPct) || 0) * 100),
          monthlyPaymentIdr: Number(monthlyPay.replace(/[^\d]/g, "")) || 0,
        },
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(drKind === "debt" ? "Utang/cicilan tercatat." : "Piutang tercatat.");
    setCounterparty("");
    setPrincipal("");
    setMonthlyPay("");
    await refresh();
  }

  function handleExportPortfolioCsv() {
    downloadSafeCsv(
      `ebrystore-finance-os-portofolio-${data.periodMonth}.csv`,
      ["Kelas", "Simbol", "Nama", "Platform", "Qty", "Avg Beli IDR", "Harga Kini IDR", "Nilai Pasar IDR", "Syariah"],
      investments.map((i) => [
        ASSET_CLASS_LABELS[i.asset_class] ?? i.asset_class,
        i.symbol,
        i.name,
        i.platform,
        i.quantity,
        i.avg_buy_price_idr,
        i.current_price_idr,
        Math.round(i.quantity * i.current_price_idr),
        i.is_sharia ? "Ya" : "Tidak",
      ]),
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Investasi Indonesia, Utang, Pajak & Zakat Maal</h1>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Portofolio lintas instrumen (IDX, Reksadana, SBN, Emas, Deposito), simulasi Snowball vs Avalanche, serta estimasi PPh 21, UMKM 0,5% PP 55, dan Zakat 2,5%.
          </p>
        </div>
        <div className="fos-no-print flex items-center gap-2">
          <Button
            label="CSV Portofolio"
            variant="secondary"
            size="sm"
            icon={<Download className="h-3.5 w-3.5" />}
            onClick={handleExportPortfolioCsv}
          />
          <Button
            label="Cetak PDF"
            variant="primary"
            size="sm"
            icon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => window.print()}
          />
        </div>
      </div>

      {/* Portfolio + Allocation Donut */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <TrendingUp className="h-4 w-4" /> Nilai Portofolio Investasi: {fmtIdr(totalMarketIdr)}
              </h2>
              <p className="text-xs text-[var(--fos-ink-muted)]">
                Modal: {fmtIdr(totalCostIdr)} • Floating P&L:{" "}
                <strong
                  className={`fos-num ${
                    totalUnrealizedPnl >= 0 ? "text-[var(--fos-positive)]" : "text-[var(--fos-negative)]"
                  }`}
                >
                  {fmtIdr(totalUnrealizedPnl, { signed: true })} ({totalRoiPct}%)
                </strong>
              </p>
            </div>
          </div>

          {investments.length > 0 && (
            <div className="fos-table-wrap" tabIndex={0} role="region" aria-label="Daftar portofolio investasi">
              <table className="fos-table">
                <thead>
                  <tr>
                    <th>Aset</th>
                    <th>Kelas</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Avg Beli</th>
                    <th className="text-right">Nilai Pasar</th>
                    <th className="text-right">P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {investments.map((i) => {
                    const cost = Math.round(i.quantity * i.avg_buy_price_idr);
                    const val = Math.round(i.quantity * i.current_price_idr);
                    const pnl = val - cost;
                    return (
                      <tr key={i.id}>
                        <td>
                          <p className="font-semibold">
                            {i.symbol} {i.is_sharia && <Badge label="Syariah" variant="success" />}
                          </p>
                          <p className="text-xs text-[var(--fos-ink-muted)]">
                            {i.name} {i.platform ? `• ${i.platform}` : ""}
                          </p>
                        </td>
                        <td>
                          <Badge label={ASSET_CLASS_LABELS[i.asset_class] ?? i.asset_class} variant="neutral" />
                        </td>
                        <td className="fos-num text-right">{i.quantity}</td>
                        <td className="fos-num text-right">{fmtIdr(i.avg_buy_price_idr)}</td>
                        <td className="fos-num text-right font-semibold">{fmtIdr(val)}</td>
                        <td
                          className={`fos-num text-right font-semibold ${
                            pnl >= 0 ? "text-[var(--fos-positive)]" : "text-[var(--fos-negative)]"
                          }`}
                        >
                          {fmtIdr(pnl, { signed: true })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={handleAddInvestment} className="fos-no-print space-y-2.5 rounded-xl bg-[var(--fos-surface-muted)] p-4">
            <h3 className="text-xs font-semibold">Tambah Aset Investasi (DCA / Kepemilikan)</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as typeof assetClass)}
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              >
                {Object.entries(ASSET_CLASS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="Simbol (BBCA / RDPU / ANTAM / ORI027)"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder="Nama Aset"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                step="any"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="Jumlah (lembar / gram / unit)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                value={avgBuy}
                onChange={(e) => setAvgBuy(e.target.value)}
                placeholder="Harga Beli Rata-Rata (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                value={curPrice}
                onChange={(e) => setCurPrice(e.target.value)}
                placeholder="Harga Pasar Kini (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  placeholder="Platform (Bibit / Stockbit / Pegadaian)"
                  className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={isSharia} onChange={(e) => setIsSharia(e.target.checked)} />
                  Syariah (DES/ISSI)
                </label>
              </div>
              <Button label="Simpan Aset" variant="primary" size="sm" type="submit" icon={<Plus className="h-3.5 w-3.5" />} />
            </div>
          </form>
        </section>

        {/* Allocation Donut */}
        <section className="fos-solid-card space-y-3 p-5 xl:col-span-4">
          <h2 className="text-sm font-semibold">Komposisi Alokasi Aset</h2>
          {pieData.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--fos-border-strong)] p-6 text-center text-xs text-[var(--fos-ink-muted)]">
              Tambahkan minimal 1 aset investasi untuk melihat grafik komposisi alokasi.
            </p>
          ) : (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                      {pieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => fmtIdr(v)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 text-xs">
                {pieData.map((d, idx) => (
                  <div key={d.name} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      {d.name}
                    </span>
                    <span className="fos-num font-semibold">
                      {fmtIdr(d.value, { compact: true })} ({Math.round((d.value / Math.max(1, totalMarketIdr)) * 100)}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Debt Snowball vs Avalanche + Indonesia Tax & Zakat Maal */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Scale className="h-4 w-4" /> Utang, Piutang & Simulasi Snowball vs Avalanche
            </h2>
            {debtSimulation.interestSavedByAvalancheIdr > 0 && (
              <Badge label={`Avalanche hemat ${fmtIdr(debtSimulation.interestSavedByAvalancheIdr, { compact: true })}`} variant="success" />
            )}
          </div>

          {debtSimulation.avalanche.months > 0 && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[var(--fos-surface-muted)] p-3">
                <p className="font-semibold">Strategi Avalanche (Bunga Tertinggi)</p>
                <p className="fos-num mt-1 text-base font-bold">{debtSimulation.avalanche.months} bulan lunas</p>
                <p className="text-[var(--fos-ink-muted)]">Total bunga: {fmtIdr(debtSimulation.avalanche.totalInterestIdr)}</p>
              </div>
              <div className="rounded-xl bg-[var(--fos-surface-muted)] p-3">
                <p className="font-semibold">Strategi Snowball (Saldo Terkecil)</p>
                <p className="fos-num mt-1 text-base font-bold">{debtSimulation.snowball.months} bulan lunas</p>
                <p className="text-[var(--fos-ink-muted)]">Total bunga: {fmtIdr(debtSimulation.snowball.totalInterestIdr)}</p>
              </div>
            </div>
          )}

          {debtsReceivables.length > 0 && (
            <div className="space-y-1.5">
              {debtsReceivables.map((dr) => (
                <div
                  key={dr.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--fos-border)] px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {dr.counterparty}{" "}
                      <Badge label={dr.kind === "debt" ? "Utang" : "Piutang"} variant={dr.kind === "debt" ? "error" : "info"} />
                    </p>
                    <p className="text-[var(--fos-ink-muted)]">
                      Bunga {(dr.interest_rate_bps / 100).toFixed(1)}%/thn • Cicilan {fmtIdr(dr.monthly_payment_idr)}/bln
                    </p>
                  </div>
                  <span className="fos-num font-bold">{fmtIdr(dr.remaining_idr)}</span>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddDebtReceivable} className="fos-no-print grid grid-cols-2 gap-2 rounded-xl bg-[var(--fos-surface-muted)] p-3">
            <select
              value={drKind}
              onChange={(e) => setDrKind(e.target.value as "debt" | "receivable")}
              className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="debt">Utang / Cicilan</option>
              <option value="receivable">Piutang (Orang/Klien Berutang)</option>
            </select>
            <input
              type="text"
              required
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder="Pihak (Bank / Klien / Teman)"
              className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              required
              min={1000}
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
              placeholder="Sisa Pokok (IDR)"
              className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              step="0.1"
              value={aprPct}
              onChange={(e) => setAprPct(e.target.value)}
              placeholder="Bunga %/thn (0 jika tanpa bunga)"
              className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              value={monthlyPay}
              onChange={(e) => setMonthlyPay(e.target.value)}
              placeholder="Cicilan per bulan (IDR)"
              className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <Button label={`Catat ${drKind === "debt" ? "Utang" : "Piutang"}`} variant="primary" size="sm" type="submit" />
          </form>
        </section>

        {/* Indonesia Tax & Zakat Maal */}
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-6">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Calculator className="h-4 w-4" /> Estimator Pajak Indonesia & Zakat Maal (2,5%)
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-xl border border-[var(--fos-border)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">PPh 21 Karyawan ({data.settings.ptkp_code})</span>
                <Landmark className="h-3.5 w-3.5 text-[var(--fos-ink-muted)]" />
              </div>
              <p className="fos-num text-lg font-bold">{fmtIdr(taxZakat.pph21AnnualIdr)}/thn</p>
              <p className="text-[var(--fos-ink-muted)]">
                PTKP {fmtIdr(taxZakat.ptkpIdr, { compact: true })} • Est. bulanan {fmtIdr(taxZakat.pph21MonthlyEstIdr)}
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--fos-border)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">PPh Final UMKM 0,5% (PP 55)</span>
                <Badge
                  label={taxZakat.umkmTaxableTurnoverIdr === 0 ? "Bebas ≤500jt" : "Kena 0,5%"}
                  variant={taxZakat.umkmTaxableTurnoverIdr === 0 ? "success" : "warning"}
                />
              </div>
              <p className="fos-num text-lg font-bold">{fmtIdr(taxZakat.pphUmkmAnnualIdr)}/thn</p>
              <p className="text-[var(--fos-ink-muted)]">
                Ambang bebas pajak WP OP: {fmtIdr(taxZakat.umkmExemptThresholdIdr, { compact: true })}/thn
              </p>
            </div>
          </div>

          <div className="space-y-2 rounded-xl bg-[var(--fos-surface-muted)] p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Kalkulator Zakat Maal (2,5%, Nishab 85g Emas)</span>
              <Badge
                label={taxZakat.reachesNishab ? "Mencapai Nishab" : "Di Bawah Nishab"}
                variant={taxZakat.reachesNishab ? "info" : "neutral"}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <p className="text-[var(--fos-ink-muted)]">Batas Nishab (85g @ {fmtIdr(data.settings.gold_price_per_gram_idr, { compact: true })})</p>
                <p className="fos-num font-bold">{fmtIdr(taxZakat.nishabIdr)}</p>
              </div>
              <div>
                <p className="text-[var(--fos-ink-muted)]">Harta Bersih Wajib Zakat</p>
                <p className="fos-num font-bold">{fmtIdr(taxZakat.netZakatableIdr)}</p>
              </div>
            </div>
            <div className="border-t border-[var(--fos-border)] pt-2">
              <p className="text-[var(--fos-ink-muted)]">Estimasi Zakat Maal (bila telah mencapai Haul 1 tahun):</p>
              <p className="fos-num text-lg font-bold text-[var(--fos-positive)]">{fmtIdr(taxZakat.zakatMaalAnnualIdr)}</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
