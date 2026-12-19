import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Briefcase,
  CheckCircle2,
  Plus,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from "@/components/icons/lucide-compat";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";

import { useOwnerFinance } from "@/components/finance-os/finance-os-context";
import { usePortalSwitch } from "@/components/security/portal-switcher";

export const Route = createFileRoute("/as/finance-os/")({
  component: OwnerFinanceOverviewPage,
});

function OwnerFinanceOverviewPage() {
  const { data, perspective, openQuickAdd, fmtIdr } = useOwnerFinance();
  const { switchPortal } = usePortalSwitch();
  const { health, businessSummary, businessTruth, kpis, degenRisk, pockets, transactions } = data;

  const personalTotal =
    kpis.liquidPersonalCashIdr +
    kpis.traditionalInvestmentValueIdr +
    kpis.cryptoHighRiskValueIdr -
    kpis.totalDebtIdr;

  const headlineLabel =
    perspective === "personal"
      ? "Kekayaan Bersih Pribadi"
      : perspective === "business"
        ? "Kas Bersih Aman Ditarik (EBRYSTORE)"
        : "Total Kekayaan Bersih Gabungan";

  const headlineAmount =
    perspective === "personal"
      ? personalTotal
      : perspective === "business"
        ? businessSummary.safeToDrawIdr
        : health.netWorthIdr;

  const cashflowChartData = [
    { name: "Pemasukan", amount: kpis.monthlyIncomeIdr, accent: false },
    { name: "Pengeluaran", amount: kpis.monthlyExpenseIdr, accent: false },
    { name: "Net Profit EBRY", amount: Math.max(0, businessSummary.trueNetProfitMtdIdr), accent: true },
    { name: "Dana Darurat", amount: kpis.emergencyFundCurrentIdr, accent: false },
  ];

  // Unslop Moment: real Triple-Wall proportional split (no invented numbers)
  const wallPersonal = Math.max(0, personalTotal);
  const wallBusiness = Math.max(0, businessSummary.safeToDrawIdr);
  const wallEscrow = Math.max(0, businessSummary.totalThirdPartyLiabilitiesIdr);
  const wallTotal = wallPersonal + wallBusiness + wallEscrow;
  const personalSharePct = wallTotal > 0 ? Math.round((wallPersonal / wallTotal) * 100) : 0;
  const businessSharePct = wallTotal > 0 ? Math.round((wallBusiness / wallTotal) * 100) : 0;
  const escrowSharePct = wallTotal > 0 ? Math.max(0, 100 - personalSharePct - businessSharePct) : 0;

  const unreconciledCount = data.accounts.filter((a) => {
    if (a.is_archived) return false;
    if (!a.last_reconciled_at) return true;
    return Date.now() - Date.parse(a.last_reconciled_at) > 14 * 86_400_000;
  }).length;

  return (
    <div className="space-y-6">
      {/* Executive Net Worth Vault Hero with live Triple-Wall Proportion Bar */}
      <section className="fos-glass-hero p-5 lg:p-6 space-y-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[var(--fos-ink-muted)]">
              {headlineLabel} ({data.periodMonth})
            </p>
            <h1 className="fos-display fos-num text-3xl font-semibold tracking-tight lg:text-4xl">
              {fmtIdr(headlineAmount)}
            </h1>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <Badge
                label={`Skor Kesehatan ${health.healthScore}/100`}
                variant={health.healthScore >= 70 ? "success" : health.healthScore >= 45 ? "warning" : "error"}
              />
              <Badge label={`Runway Pribadi ${health.personalRunwayMonths} bln`} variant="neutral" />
              <Badge label={`Savings Rate ${health.savingsRatePct}%`} variant="info" />
              <Badge
                label={`Eksposur Koin Micin ${health.highRiskExposurePct}%`}
                variant={health.highRiskExposurePct <= 5 ? "success" : "warning"}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              label="Catat via 9Router AI"
              variant="primary"
              icon={<Bot className="h-4 w-4" strokeWidth={1.5} />}
              onClick={() => openQuickAdd("ai")}
            />
            <Button
              label="Input Manual"
              variant="secondary"
              icon={<Plus className="h-4 w-4" strokeWidth={1.5} />}
              onClick={() => openQuickAdd("manual")}
            />
          </div>
        </div>

        {/* Rendered in-code Triple-Wall proportion bar (100% real balances) */}
        <div className="space-y-2 border-t border-[var(--fos-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fos-ink-muted)]">
            <span className="font-medium text-[var(--fos-ink)]">Komposisi Brankas Triple-Wall</span>
            <div className="fos-num flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[var(--fos-ink)]" aria-hidden="true" />
                Pribadi {personalSharePct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[var(--fos-brand)]" aria-hidden="true" />
                Kas Bisnis {businessSharePct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[var(--fos-negative)]" aria-hidden="true" />
                Escrow Titipan {escrowSharePct}%
              </span>
            </div>
          </div>
          <div
            role="img"
            aria-label={`Komposisi brankas: Pribadi ${personalSharePct}%, Kas Bisnis ${businessSharePct}%, Escrow Titipan ${escrowSharePct}%`}
            className="flex h-2 w-full overflow-hidden rounded-md bg-[var(--fos-surface-muted)]"
          >
            {wallTotal > 0 && (
              <>
                <div style={{ width: `${personalSharePct}%` }} className="h-full bg-[var(--fos-ink)]" />
                <div style={{ width: `${businessSharePct}%` }} className="h-full bg-[var(--fos-brand)]" />
                <div style={{ width: `${escrowSharePct}%` }} className="h-full bg-[var(--fos-negative)]" />
              </>
            )}
          </div>
        </div>
      </section>

      {/* Triple-Wall Separation (Pribadi vs Kas Bersih Bisnis vs Escrow Larang Pakai) */}
      <section aria-labelledby="triple-wall-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="triple-wall-heading" className="text-sm font-semibold tracking-tight">
            Pemisahan Tegas 3 Dompet (Triple-Wall)
          </h2>
          <span className="text-xs text-[var(--fos-ink-muted)]">
            Uang pribadi, kas bisnis, dan uang titipan escrow tidak pernah dicampur
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Wall 1: Personal Money */}
          <div className="fos-solid-card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fos-ink-muted)]">
                <Wallet className="h-4 w-4 text-[var(--fos-info)]" />
                1. Uang Pribadi & Investasi
              </span>
              <Badge label="Milik Pribadi" variant="info" />
            </div>
            <p className="fos-num text-2xl font-bold">{fmtIdr(personalTotal)}</p>
            <div className="grid grid-cols-2 gap-2 border-t border-[var(--fos-border)] pt-2 text-xs text-[var(--fos-ink-muted)]">
              <div>
                Likuid: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(kpis.liquidPersonalCashIdr, { compact: true })}</strong>
              </div>
              <div>
                Investasi: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(kpis.traditionalInvestmentValueIdr, { compact: true })}</strong>
              </div>
              <div>
                Crypto: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(kpis.cryptoHighRiskValueIdr, { compact: true })}</strong>
              </div>
              <div>
                Utang: <strong className="fos-num text-[var(--fos-negative)]">{fmtIdr(kpis.totalDebtIdr, { compact: true })}</strong>
              </div>
            </div>
          </div>

          {/* Wall 2: Net Business Cash (Safe-to-Draw) */}
          <div className="fos-solid-card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fos-ink-muted)]">
                <Briefcase className="h-4 w-4 text-[var(--fos-positive)]" />
                2. Kas Bersih EBRYSTORE
              </span>
              <Badge label="Safe-to-Draw" variant="success" />
            </div>
            <p className="fos-num text-2xl font-bold text-[var(--fos-positive)]">
              {fmtIdr(businessSummary.safeToDrawIdr)}
            </p>
            <div className="grid grid-cols-2 gap-2 border-t border-[var(--fos-border)] pt-2 text-xs text-[var(--fos-ink-muted)]">
              <div>
                Net Profit MTD:{" "}
                <strong className="fos-num text-[var(--fos-ink)]">
                  {fmtIdr(businessSummary.trueNetProfitMtdIdr, { compact: true })}
                </strong>
              </div>
              <div>
                Deposit PPOB:{" "}
                <strong className="fos-num text-[var(--fos-ink)]">
                  {fmtIdr(businessTruth.ppobDepositIdr, { compact: true })}
                </strong>
              </div>
              <div className="col-span-2">
                <Link to="/as/finance-os/bisnis" className="font-medium text-[var(--fos-info)] hover:underline">
                  Buka Rincian Laba &amp; Profit First
                </Link>
              </div>
            </div>
          </div>

          {/* Wall 3: Escrow / Third-Party Liabilities (DO NOT TOUCH) */}
          <div className="fos-solid-card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fos-ink-muted)]">
                <ShieldAlert className="h-4 w-4 text-[var(--fos-negative)]" />
                3. Uang Titipan / Escrow
              </span>
              <Badge label="Larang Pakai" variant="error" />
            </div>
            <p className="fos-num text-2xl font-bold text-[var(--fos-negative)]">
              {fmtIdr(businessSummary.totalThirdPartyLiabilitiesIdr)}
            </p>
            <div className="grid grid-cols-2 gap-2 border-t border-[var(--fos-border)] pt-2 text-xs text-[var(--fos-ink-muted)]">
              <div>
                Saldo Buyer: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(businessTruth.buyerCreditLiabilityIdr, { compact: true })}</strong>
              </div>
              <div>
                Saldo Seller: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(businessTruth.sellerBalanceLiabilityIdr, { compact: true })}</strong>
              </div>
              <div>
                Escrow Hold:{" "}
                <strong className="fos-num text-[var(--fos-ink)]">
                  {fmtIdr(businessTruth.heldDigitalEscrowIdr + businessTruth.heldServiceEscrowIdr, { compact: true })}
                </strong>
              </div>
              <div>
                Payout Antre: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(businessTruth.pendingPayoutNetIdr, { compact: true })}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Decision Grid: Cashflow Chart + Action Inbox + Emergency/Degen Guardrails */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="fos-solid-card space-y-4 p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                Perbandingan Arus Kas, Profit EBRYSTORE & Dana Darurat ({data.periodMonth})
              </h2>
              <p className="text-xs text-[var(--fos-ink-muted)]">
                Jatah belanja aman hari ini: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(health.safeToSpendTodayIdr)}</strong>
              </p>
            </div>
            <Link to="/as/finance-os/transaksi" className="text-xs font-medium text-[var(--fos-info)] hover:underline">
              Kelola Budget
            </Link>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashflowChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--fos-chart-grid)" vertical={false} />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "var(--fos-ink-muted)" }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "var(--fos-ink-muted)" }}
                  tickFormatter={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}jt` : `${Math.round(v / 1000)}rb`)}
                />
                <Tooltip
                  formatter={(val: number) => fmtIdr(val)}
                  cursor={{ fill: "var(--fos-surface-muted)", opacity: 0.45 }}
                  contentStyle={{
                    backgroundColor: "var(--fos-surface)",
                    borderColor: "var(--fos-border-strong)",
                    borderRadius: 10,
                    color: "var(--fos-ink)",
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={52}>
                  {cashflowChartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.accent ? "var(--fos-chart-accent)" : "var(--fos-chart-muted)"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="space-y-4 xl:col-span-5">
          {/* Action Inbox */}
          <div className="fos-solid-card space-y-3 p-5">
            <h2 className="text-sm font-semibold">Kotak Aksi Prioritas Hari Ini</h2>
            <div className="space-y-2.5 text-xs">
              {kpis.awaitingClearingCount > 0 && (
                <div className="flex items-start justify-between gap-2 rounded-xl bg-[var(--fos-warning-bg)] p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fos-warning)]" />
                    <div>
                      <p className="font-semibold">
                        {kpis.awaitingClearingCount} Setoran QRIS Menunggu Clearing ({fmtIdr(kpis.awaitingClearingTotalIdr)})
                      </p>
                      <p className="text-[var(--fos-ink-muted)]">
                        Pindahkan dana settlement dari rekening operasional ke rekening tabungan pribadi.
                      </p>
                    </div>
                  </div>
                  <Link to="/as/finance-os/dompet" className="shrink-0 font-semibold underline">
                    Tandai
                  </Link>
                </div>
              )}

              {unreconciledCount > 0 && (
                <div className="flex items-start justify-between gap-2 rounded-xl bg-[var(--fos-surface-muted)] p-3">
                  <div>
                    <p className="font-semibold">{unreconciledCount} Rekening Perlu Rekonsiliasi Saldo</p>
                    <p className="text-[var(--fos-ink-muted)]">
                      Cocokkan saldo nyata m-banking/e-wallet agar Net Worth akurat 100%.
                    </p>
                  </div>
                  <Link to="/as/finance-os/dompet" className="shrink-0 font-semibold text-[var(--fos-info)] underline">
                    Cocokkan
                  </Link>
                </div>
              )}

              {degenRisk.realSwapLocked ? (
                <div className="flex items-start gap-2 rounded-xl bg-[var(--fos-negative-bg)] p-3">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fos-negative)]" />
                  <div>
                    <p className="font-semibold text-[var(--fos-negative)]">Degen Risk-Cap Terkunci (Paper Mode Only)</p>
                    <p className="text-[var(--fos-ink-muted)]">{degenRisk.lockReason}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-[var(--fos-positive-bg)] p-3">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fos-positive)]">
                    <CheckCircle2 className="h-4 w-4" /> Guardrail Risiko Koin Micin Aman
                  </span>
                  <span className="fos-num font-semibold">
                    Sisa batas rugi: {fmtIdr(degenRisk.lossCapRemainingIdr, { compact: true })}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Emergency Fund & Quick Links */}
          <div className="fos-solid-card space-y-3 p-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                Dana Darurat Dinamis ({data.settings.emergency_fund_months}× Pengeluaran)
              </span>
              <span className="fos-num font-semibold">{health.emergencyCoveragePct}%</span>
            </div>
            <ProgressBar
              label="Progres Dana Darurat"
              value={Math.min(100, health.emergencyCoveragePct)}
              max={100}
              variant={health.emergencyCoveragePct >= 100 ? "success" : "accent"}
              isLabelHidden
            />
            <div className="flex items-center justify-between text-xs text-[var(--fos-ink-muted)]">
              <span>Terkumpul: {fmtIdr(kpis.emergencyFundCurrentIdr)}</span>
              <span>Target: {fmtIdr(health.emergencyTargetIdr)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void switchPortal("trences", "/as/trences")}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--fos-border-strong)] px-3 py-2 text-xs font-medium transition-colors hover:bg-[var(--fos-surface-muted)]"
              >
                <TrendingUp className="h-4 w-4 text-[var(--fos-ink-muted)]" strokeWidth={1.5} /> Buka Teras Web3
              </button>
              <Link
                to="/as/finance-os/cfo"
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--fos-border-strong)] px-3 py-2 text-xs font-medium transition-colors hover:bg-[var(--fos-surface-muted)]"
              >
                <Bot className="h-4 w-4 text-[var(--fos-ink-muted)]" strokeWidth={1.5} /> Tanya 9Router CFO
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Pockets + Recent Transactions Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="fos-solid-card space-y-3 p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Kantong Tabungan Aktif</h2>
            <Link to="/as/finance-os/dompet" className="text-xs font-medium text-[var(--fos-info)] hover:underline">
              Kelola &amp; Setor
            </Link>
          </div>
          {pockets.filter((p) => !p.is_archived).length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--fos-border-strong)] p-5 text-center text-xs text-[var(--fos-ink-muted)]">
              Belum ada kantong tabungan. Buat kantong pertama Anda (mis. Dana Darurat, Investasi, atau Modal Degen) di menu Dompet & Kantong.
            </div>
          ) : (
            <div className="space-y-3">
              {pockets
                .filter((p) => !p.is_archived)
                .slice(0, 5)
                .map((p) => {
                  const pct = p.target_idr > 0 ? Math.min(100, Math.round((p.current_idr / p.target_idr) * 100)) : 100;
                  return (
                    <div key={p.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">
                          {p.name}
                          {p.is_emergency_fund ? " • Darurat" : ""}
                          {p.is_degen_bucket ? " • Degen Cap" : ""}
                        </span>
                        <span className="fos-num font-semibold">
                          {fmtIdr(p.current_idr)} / {p.target_idr > 0 ? fmtIdr(p.target_idr, { compact: true }) : "Fleksibel"}
                        </span>
                      </div>
                      <ProgressBar
                        label={`Progres ${p.name}`}
                        value={pct}
                        max={100}
                        variant={p.is_degen_bucket ? "warning" : pct >= 100 ? "success" : "accent"}
                        isLabelHidden
                      />
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        <div className="fos-solid-card space-y-3 p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Mutasi Terbaru</h2>
            <Link to="/as/finance-os/transaksi" className="text-xs font-medium text-[var(--fos-info)] hover:underline">
              Lihat Semua
            </Link>
          </div>
          {transactions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--fos-border-strong)] p-6 text-center text-xs text-[var(--fos-ink-muted)]">
              Belum ada transaksi tercatat. Tekan <strong>Ctrl+K</strong> untuk mencatat pengeluaran/pemasukan pertama lewat 9Router AI atau form cepat.
            </div>
          ) : (
            <div className="fos-table-wrap" tabIndex={0} role="region" aria-label="Mutasi terbaru">
              <table className="fos-table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Kategori & Catatan</th>
                    <th>Sumber</th>
                    <th className="text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.slice(0, 7).map((tx) => {
                    const isPositive =
                      tx.tx_type === "income" ||
                      tx.tx_type === "owner_draw" ||
                      tx.tx_type === "profit_skim" ||
                      tx.tx_type === "saving_deposit";
                    return (
                      <tr key={tx.id}>
                        <td className="fos-num whitespace-nowrap text-xs text-[var(--fos-ink-muted)]">
                          {String(tx.occurred_at).slice(0, 10)}
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5 font-medium">
                            {isPositive ? (
                              <ArrowDownLeft className="h-3.5 w-3.5 text-[var(--fos-positive)]" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--fos-negative)]" />
                            )}
                            <span>{tx.merchant_clean || tx.category.replace(/_/g, " ")}</span>
                          </div>
                          {tx.note && <p className="max-w-xs truncate text-xs text-[var(--fos-ink-muted)]">{tx.note}</p>}
                        </td>
                        <td>
                          <Badge label={tx.source_channel} variant="neutral" />
                        </td>
                        <td
                          className={`fos-num whitespace-nowrap text-right font-semibold ${
                            isPositive ? "text-[var(--fos-positive)]" : "text-[var(--fos-ink)]"
                          }`}
                        >
                          {isPositive ? "+" : "-"}
                          {fmtIdr(Math.abs(tx.amount_idr))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
