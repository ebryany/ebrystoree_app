import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  BellRing,
  Bot,
  CalendarClock,
  Download,
  Plus,
  Search,
  Trash2,
  Upload,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";

import { downloadSafeCsv, useOwnerFinance } from "@/components/finance-os/finance-os-context";
import { mutateOwnerFinanceEntity, recordOwnerTransaction } from "@/lib/owner-finance.functions";

export const Route = createFileRoute("/as/finance-os/transaksi")({
  component: OwnerFinanceTransactionsAndBudgetPage,
});

function OwnerFinanceTransactionsAndBudgetPage() {
  const { data, fmtIdr, openQuickAdd, refresh } = useOwnerFinance();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  // Budget form
  const [bCategory, setBCategory] = useState("makan_minum");
  const [bAmount, setBAmount] = useState("1500000");
  const [bRollover, setBRollover] = useState(false);

  // Recurring bill form
  const [billName, setBillName] = useState("");
  const [billAmt, setBillAmt] = useState("");
  const [billDue, setBillDue] = useState(new Date().toISOString().slice(0, 10));
  const [billCadence, setBillCadence] = useState<"monthly" | "yearly" | "weekly" | "quarterly">("monthly");
  const [billOpex, setBillOpex] = useState(false);

  // Quick CSV / pasted bank statement importer
  const [csvRaw, setCsvRaw] = useState("");
  const [importing, setImporting] = useState(false);

  const mutateFn = useServerFn(mutateOwnerFinanceEntity);
  const recordTxFn = useServerFn(recordOwnerTransaction);

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthPacePct = Math.min(100, Math.round((now.getDate() / daysInMonth) * 100));

  const monthSpendByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of data.transactions) {
      if (tx.tx_type !== "expense") continue;
      if (String(tx.occurred_at).slice(0, 7) !== data.periodMonth) continue;
      map.set(tx.category, (map.get(tx.category) ?? 0) + Number(tx.amount_idr ?? 0));
    }
    return map;
  }, [data.transactions, data.periodMonth]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.tx_type !== typeFilter) return false;
      if (!q) return true;
      return (
        tx.category.toLowerCase().includes(q) ||
        (tx.merchant_clean ?? "").toLowerCase().includes(q) ||
        (tx.note ?? "").toLowerCase().includes(q)
      );
    });
  }, [data.transactions, search, typeFilter]);

  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(bAmount.replace(/[^\d]/g, ""));
    if (!Number.isFinite(numeric) || numeric < 0) return;
    const res = await mutateFn({
      data: {
        entity: "budget",
        action: "upsert",
        payload: {
          periodMonth: data.periodMonth,
          category: bCategory.trim(),
          budgetIdr: numeric,
          rolloverEnabled: bRollover,
        },
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Anggaran ${bCategory.replace(/_/g, " ")} diperbarui.`);
    await refresh();
  }

  async function handleSaveBill(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(billAmt.replace(/[^\d]/g, ""));
    if (!billName.trim() || !numeric) return;
    const res = await mutateFn({
      data: {
        entity: "recurring_bill",
        action: "upsert",
        payload: {
          name: billName.trim(),
          category: billOpex ? "opex_ebrystore" : "tagihan_rutin",
          amountIdr: numeric,
          cadence: billCadence,
          nextDueDate: billDue,
          isBusinessOpex: billOpex,
        },
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Tagihan rutin ditambahkan ke radar.");
    setBillName("");
    setBillAmt("");
    await refresh();
  }

  async function handleSoftDeleteTx(id: string) {
    const res = await mutateFn({
      data: { entity: "transaction", action: "soft_delete", payload: { id } },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Transaksi dipindahkan ke arsip hapus.");
    await refresh();
  }

  async function handleCsvImport() {
    const lines = csvRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast.error("Tempel minimal 1 baris CSV: tanggal,deskripsi,nominal,jenis(expense/income)");
      return;
    }
    setImporting(true);
    let okCount = 0;
    try {
      const defaultAcc = data.accounts.find((a) => !a.is_archived)?.id ?? null;
      for (const line of lines.slice(0, 50)) {
        const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
        if (cols.length < 3) continue;
        const [rawDate, rawDesc, rawAmt, rawType] = cols;
        const amount = Math.abs(Number(rawAmt.replace(/[^\d-]/g, "")));
        if (!Number.isFinite(amount) || amount <= 0) continue;
        const lowerDesc = rawDesc.toLowerCase();
        const autoCat = /gojek|grab|bensin|parkir|pertamina/.test(lowerDesc)
          ? "transportasi"
          : /kopi|makan|warteg|indomaret|alfamart|gofood|shopeefood/.test(lowerDesc)
            ? "makan_minum"
            : /pln|listrik|wifi|indihome|bpjs|vps|domain|cloudflare/.test(lowerDesc)
              ? "tagihan_rutin"
              : /gaji|payroll/.test(lowerDesc)
                ? "gaji_kerja"
                : "lainnya";
        const txType = rawType === "income" || /gaji|payroll|masuk/i.test(lowerDesc) ? "income" : "expense";
        const idemKey = `csv:${rawDate}:${amount}:${lowerDesc.slice(0, 40)}`;
        const res = await recordTxFn({
          data: {
            txType,
            sourceChannel: "csv_import",
            accountId: defaultAcc,
            category: autoCat,
            amountIdr: amount,
            merchantClean: rawDesc.slice(0, 80),
            note: `Import CSV (${rawDate})`,
            idempotencyKey: idemKey,
          },
        });
        if (res.ok) okCount += 1;
      }
      toast.success(`${okCount} baris mutasi berhasil diimpor (anti-duplikat aktif).`);
      setCsvRaw("");
      await refresh();
    } finally {
      setImporting(false);
    }
  }

  function handleExportCsv() {
    downloadSafeCsv(
      `ebrystore-finance-os-transaksi-${data.periodMonth}.csv`,
      ["Tanggal", "Jenis", "Kategori", "Merchant", "Catatan", "Kanal", "Nominal IDR"],
      filteredTx.map((t) => [
        String(t.occurred_at).slice(0, 10),
        t.tx_type,
        t.category,
        t.merchant_clean ?? "",
        t.note ?? "",
        t.source_channel,
        t.amount_idr,
      ]),
    );
  }

  const annualSubscriptionsIdr = data.recurringBills
    .filter((b) => b.is_active)
    .reduce((sum, b) => {
      const mult = b.cadence === "weekly" ? 52 : b.cadence === "monthly" ? 12 : b.cadence === "quarterly" ? 4 : 1;
      return sum + b.amount_idr * mult;
    }, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Arus Kas, Budget Bulanan & Radar Tagihan</h1>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Zero-Based Budget dengan penanda laju harian ({monthPacePct}% bulan berjalan), radar langganan, dan impor mutasi anti-duplikat.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            label="Catat via 9Router AI"
            variant="primary"
            size="sm"
            icon={<Bot className="h-3.5 w-3.5" />}
            onClick={() => openQuickAdd("ai")}
          />
          <Button
            label="Ekspor CSV Aman"
            variant="secondary"
            size="sm"
            icon={<Download className="h-3.5 w-3.5" />}
            onClick={handleExportCsv}
          />
        </div>
      </div>

      {/* Zero-Based Budget + Subscription Radar */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Envelope Budget & Daily Pace ({data.periodMonth})</h2>
            <Badge label={`Hari berjalan ${monthPacePct}%`} variant="neutral" />
          </div>

          {data.budgets.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--fos-border-strong)] p-4 text-xs text-[var(--fos-ink-muted)]">
              Belum ada pos anggaran untuk {data.periodMonth}. Tambahkan pos pertama di bawah (mis. Makan, Transport, Tagihan).
            </p>
          ) : (
            <div className="space-y-3">
              {data.budgets.map((b) => {
                const spent = monthSpendByCategory.get(b.category) ?? 0;
                const effectiveCap = b.budget_idr + (b.rollover_enabled ? b.rollover_carried_idr : 0);
                const pct = effectiveCap > 0 ? Math.min(100, Math.round((spent / effectiveCap) * 100)) : 0;
                const overPace = pct > monthPacePct + 12;
                return (
                  <div key={b.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium capitalize">
                        {b.category.replace(/_/g, " ")}
                        {overPace && <span className="ml-1.5 text-[var(--fos-warning)]">(Laju cepat)</span>}
                      </span>
                      <span className="fos-num">
                        <strong>{fmtIdr(spent)}</strong> / {fmtIdr(effectiveCap)} ({pct}%)
                      </span>
                    </div>
                    <ProgressBar
                      label={`Anggaran ${b.category}`}
                      value={pct}
                      max={100}
                      variant={pct >= 100 ? "error" : overPace ? "warning" : "success"}
                      marks={[{ value: monthPacePct, label: `Laju hari ini (${monthPacePct}%)` }]}
                      isLabelHidden
                    />
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSaveBudget} className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--fos-surface-muted)] p-3 sm:grid-cols-4">
            <input
              type="text"
              value={bCategory}
              onChange={(e) => setBCategory(e.target.value)}
              placeholder="Kategori (makan_minum)"
              className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              min={0}
              value={bAmount}
              onChange={(e) => setBAmount(e.target.value)}
              placeholder="Plafon (IDR)"
              className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            />
            <label className="inline-flex items-center gap-1.5 px-1 text-xs">
              <input type="checkbox" checked={bRollover} onChange={(e) => setBRollover(e.target.checked)} />
              Rollover sisa
            </label>
            <Button label="Simpan Pos" variant="primary" size="sm" type="submit" icon={<Plus className="h-3 w-3" />} />
          </form>
        </section>

        {/* Subscription & Recurring Bill Radar */}
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <BellRing className="h-4 w-4" /> Radar Tagihan & Langganan
            </h2>
            <span className="fos-num text-xs font-semibold text-[var(--fos-ink-muted)]">
              {fmtIdr(annualSubscriptionsIdr, { compact: true })}/thn
            </span>
          </div>

          <div className="space-y-2">
            {data.recurringBills
              .filter((b) => b.is_active)
              .map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--fos-border)] px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      {b.name}{" "}
                      {b.is_business_opex && <Badge label="OPEX" variant="info" />}
                    </p>
                    <p className="inline-flex items-center gap-1 text-[var(--fos-ink-muted)]">
                      <CalendarClock className="h-3 w-3" /> Jatuh tempo {b.next_due_date} ({b.cadence})
                    </p>
                  </div>
                  <span className="fos-num font-bold">{fmtIdr(b.amount_idr)}</span>
                </div>
              ))}
          </div>

          <form onSubmit={handleSaveBill} className="space-y-2 rounded-xl bg-[var(--fos-surface-muted)] p-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={billName}
                onChange={(e) => setBillName(e.target.value)}
                placeholder="Nama (VPS / Internet / Kos)"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                min={1000}
                value={billAmt}
                onChange={(e) => setBillAmt(e.target.value)}
                placeholder="Nominal (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={billDue}
                onChange={(e) => setBillDue(e.target.value)}
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              />
              <select
                value={billCadence}
                onChange={(e) => setBillCadence(e.target.value as typeof billCadence)}
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
              >
                <option value="monthly">Bulanan</option>
                <option value="yearly">Tahunan</option>
                <option value="quarterly">Triwulan</option>
                <option value="weekly">Mingguan</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={billOpex} onChange={(e) => setBillOpex(e.target.checked)} />
                Tandai OPEX EBRYSTORE
              </label>
              <Button label="Tambah Tagihan" variant="primary" size="sm" type="submit" />
            </div>
          </form>
        </section>
      </div>

      {/* Ledger Table */}
      <section className="fos-solid-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Buku Besar Transaksi ({filteredTx.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--fos-ink-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari merchant / kategori / catatan"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter jenis transaksi"
              className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
            >
              <option value="all">Semua Jenis</option>
              <option value="expense">Pengeluaran</option>
              <option value="income">Pemasukan</option>
              <option value="saving_deposit">Setor Tabungan</option>
              <option value="owner_draw">Owner Draw EBRYSTORE</option>
              <option value="transfer">Transfer Netral</option>
              <option value="reimbursement">Reimburse Kantor</option>
            </select>
          </div>
        </div>

        <div className="fos-table-wrap max-h-[420px]" tabIndex={0} role="region" aria-label="Buku besar transaksi">
          <table className="fos-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Jenis</th>
                <th>Kategori & Catatan</th>
                <th>Kanal</th>
                <th className="text-right">Nominal</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[var(--fos-ink-muted)]">
                    Tidak ada transaksi yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => (
                  <tr key={tx.id}>
                    <td className="fos-num whitespace-nowrap text-xs text-[var(--fos-ink-muted)]">
                      {String(tx.occurred_at).slice(0, 10)}
                    </td>
                    <td>
                      <Badge
                        label={tx.tx_type}
                        variant={
                          tx.tx_type === "income" || tx.tx_type === "owner_draw" || tx.tx_type === "profit_skim"
                            ? "success"
                            : tx.tx_type === "expense"
                              ? "error"
                              : "neutral"
                        }
                      />
                    </td>
                    <td>
                      <p className="font-medium">{tx.merchant_clean || tx.category.replace(/_/g, " ")}</p>
                      {tx.note && <p className="max-w-md truncate text-xs text-[var(--fos-ink-muted)]">{tx.note}</p>}
                    </td>
                    <td className="text-xs text-[var(--fos-ink-muted)]">{tx.source_channel}</td>
                    <td className="fos-num whitespace-nowrap text-right font-semibold">{fmtIdr(tx.amount_idr)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => handleSoftDeleteTx(tx.id)}
                        aria-label="Hapus transaksi"
                        className="rounded p-1 text-[var(--fos-ink-muted)] hover:text-[var(--fos-negative)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bulk CSV / Mutasi Importer */}
      <section className="fos-solid-card space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Upload className="h-4 w-4" /> Impor Mutasi Bank / E-Wallet (CSV & Auto-Kategorisasi)
          </h2>
          <Badge label="Hash Anti-Duplikat" variant="neutral" />
        </div>
        <textarea
          rows={3}
          value={csvRaw}
          onChange={(e) => setCsvRaw(e.target.value)}
          placeholder={"Tempel baris CSV: tanggal,deskripsi,nominal,jenis\n2026-12-16,GOJEK KE KANTOR,24000,expense\n2026-12-16,GAJI BULAN DESEMBER,8500000,income"}
          className="fos-mono w-full rounded-xl border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] p-3 text-xs"
        />
        <Button
          label="Impor & Kategorisasi Otomatis"
          variant="secondary"
          size="sm"
          isLoading={importing}
          onClick={handleCsvImport}
        />
      </section>
    </div>
  );
}
