import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Check, Loader2, Plus, Trash2, X } from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

import {
  parseNaturalTxWith9Router,
  recordOwnerTransaction,
} from "@/lib/owner-finance.functions";
import type { ParsedNaturalTxDraft } from "@/lib/owner-finance-ai.server";
import { useOwnerFinance } from "./finance-os-context";

const CATEGORY_PRESETS = [
  "makan_minum",
  "transportasi",
  "tagihan_rutin",
  "orang_tua",
  "tabungan",
  "investasi",
  "kebutuhan_kerja",
  "hiburan",
  "gaji_kerja",
  "dividen_ebrystore",
  "proyek_freelance",
  "modal_bisnis",
  "lainnya",
];

export function QuickAddTransactionDialog({
  open,
  defaultTab = "ai",
  onClose,
}: {
  open: boolean;
  defaultTab?: "ai" | "manual";
  onClose: () => void;
}) {
  const { data, refresh, fmtIdr } = useOwnerFinance();
  const [tab, setTab] = useState<"ai" | "manual">(defaultTab);

  // 9Router AI Natural Multi-Entry state
  const [naturalText, setNaturalText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [drafts, setDrafts] = useState<ParsedNaturalTxDraft[]>([]);
  const [aiMeta, setAiMeta] = useState<string | null>(null);
  const [savingDrafts, setSavingDrafts] = useState(false);

  // Manual 3-second entry state
  const [txType, setTxType] = useState<
    "expense" | "income" | "transfer" | "owner_draw" | "capital_injection" | "saving_deposit" | "reimbursement"
  >("expense");
  const [amountStr, setAmountStr] = useState("");
  const [category, setCategory] = useState("makan_minum");
  const [accountId, setAccountId] = useState(data.accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(data.accounts[1]?.id ?? "");
  const [pocketId, setPocketId] = useState("");
  const [incomeSource, setIncomeSource] = useState<"salary" | "ebrystore_draw" | "freelance" | "passive_income" | "other">("salary");
  const [note, setNote] = useState("");
  const [submittingManual, setSubmittingManual] = useState(false);

  const parseFn = useServerFn(parseNaturalTxWith9Router);
  const recordFn = useServerFn(recordOwnerTransaction);

  if (!open) return null;

  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const activePockets = data.pockets.filter((p) => !p.is_archived);

  async function handleParseNatural() {
    if (naturalText.trim().length < 3) {
      toast.error("Tulis minimal 1 transaksi, misalnya: 'kopi 28rb gopay, parkir 5rb tunai'");
      return;
    }
    setParsing(true);
    try {
      const res = await parseFn({
        data: {
          text: naturalText.trim(),
          accountAliases: activeAccounts.map((a) => a.safe_alias),
          pocketNames: activePockets.map((p) => p.name),
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDrafts(res.drafts);
      setAiMeta(`Model ${res.modelUsed} • Draft siap dikonfirmasi (Air-Gap)`);
    } catch {
      toast.error("Gagal menghubungi 9Router AI.");
    } finally {
      setParsing(false);
    }
  }

  async function handleSaveAllDrafts() {
    if (drafts.length === 0) return;
    setSavingDrafts(true);
    let saved = 0;
    try {
      for (const d of drafts) {
        const matchedAcc = activeAccounts.find(
          (a) =>
            d.accountAliasHint &&
            (a.safe_alias.toLowerCase().includes(d.accountAliasHint.toLowerCase()) ||
              a.name.toLowerCase().includes(d.accountAliasHint.toLowerCase())),
        );
        const matchedPocket = activePockets.find(
          (p) => d.pocketNameHint && p.name.toLowerCase().includes(d.pocketNameHint.toLowerCase()),
        );
        const res = await recordFn({
          data: {
            txType: d.txType,
            sourceChannel: "ai_natural",
            accountId: matchedAcc?.id ?? activeAccounts[0]?.id ?? null,
            pocketId: matchedPocket?.id ?? null,
            category: d.category,
            incomeSource: d.incomeSource ?? null,
            amountIdr: d.amountIdr,
            merchantClean: d.merchantClean || null,
            note: d.note || naturalText.slice(0, 120),
          },
        });
        if (res.ok) saved += 1;
      }
      toast.success(`${saved} dari ${drafts.length} transaksi tersimpan ke ledger.`);
      setDrafts([]);
      setNaturalText("");
      await refresh();
      onClose();
    } catch {
      toast.error("Sebagian draft gagal disimpan.");
    } finally {
      setSavingDrafts(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(amountStr.replace(/[^\d]/g, ""));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      toast.error("Masukkan nominal rupiah yang valid.");
      return;
    }
    setSubmittingManual(true);
    try {
      const res = await recordFn({
        data: {
          txType,
          sourceChannel: "manual",
          accountId: accountId || activeAccounts[0]?.id || null,
          toAccountId: txType === "transfer" ? toAccountId || null : null,
          pocketId: pocketId || null,
          category,
          incomeSource: txType === "income" ? incomeSource : txType === "owner_draw" ? "ebrystore_draw" : null,
          amountIdr: numeric,
          note: note.trim() || null,
          reimbursementStatus: txType === "reimbursement" ? "unclaimed" : null,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Transaksi berhasil dicatat.");
      setAmountStr("");
      setNote("");
      await refresh();
      onClose();
    } catch {
      toast.error("Gagal mencatat transaksi.");
    } finally {
      setSubmittingManual(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fos-quick-add-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fos-solid-card w-full max-w-xl overflow-hidden shadow-xl">
        <div className="fos-glass-pill flex items-center justify-between border-b border-[var(--fos-border)] px-5 py-3.5">
          <div>
            <h2 id="fos-quick-add-title" className="text-base font-semibold tracking-tight">
              Catat Transaksi Cepat
            </h2>
            <p className="text-xs text-[var(--fos-ink-muted)]">
              Shortcut Ctrl+K • Pilih parser kalimat natural 9Router AI atau input manual 3 detik
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="rounded-lg p-1.5 text-[var(--fos-ink-muted)] hover:bg-[var(--fos-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <SegmentedControl
            label="Mode pencatatan transaksi"
            value={tab}
            onChange={(val) => setTab(val as "ai" | "manual")}
            layout="fill"
          >
            <SegmentedControlItem value="ai" label="9Router AI Natural Entry" />
            <SegmentedControlItem value="manual" label="Input Manual Cepat" />
          </SegmentedControl>

          {tab === "ai" ? (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-[var(--fos-ink-muted)]">
                Tulis satu atau banyak transaksi dalam Bahasa Indonesia santai
              </label>
              <textarea
                rows={3}
                value={naturalText}
                onChange={(e) => setNaturalText(e.target.value)}
                placeholder="Contoh: kopi siang 28rb gopay, bayar listrik 250rb bca, lalu sisihkan 500rb ke dana darurat"
                className="w-full rounded-xl border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3.5 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--fos-brand)]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--fos-ink-muted)]">
                  9Router hanya membuat draft tervalidasi Zod; saldo tidak berubah sebelum Anda klik Simpan.
                </span>
                <Button
                  label="Parse 9Router"
                  variant="primary"
                  icon={<Bot className="h-3.5 w-3.5" />}
                  isLoading={parsing}
                  onClick={handleParseNatural}
                />
              </div>

              {drafts.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[var(--fos-border)] bg-[var(--fos-surface-muted)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{drafts.length} Draft Terdeteksi</span>
                    {aiMeta && <Badge label={aiMeta} variant="info" />}
                  </div>
                  {drafts.map((d, idx) => (
                    <div
                      key={`${d.category}-${d.amountIdr}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--fos-border)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Badge
                            label={d.txType}
                            variant={d.txType === "income" || d.txType === "saving_deposit" ? "success" : "neutral"}
                          />
                          <span className="truncate">{d.merchantClean || d.category}</span>
                        </div>
                        <p className="mt-0.5 truncate text-[var(--fos-ink-muted)]">
                          {d.note || d.category}
                          {d.accountAliasHint ? ` • Akun: ${d.accountAliasHint}` : ""}
                          {d.pocketNameHint ? ` • Kantong: ${d.pocketNameHint}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="fos-num font-semibold">{fmtIdr(d.amountIdr)}</span>
                        <button
                          type="button"
                          aria-label="Hapus draft"
                          onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-[var(--fos-ink-muted)] hover:text-[var(--fos-negative)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="flex justify-end pt-1">
                    <Button
                      label={`Konfirmasi & Simpan (${drafts.length})`}
                      variant="primary"
                      icon={<Check className="h-3.5 w-3.5" />}
                      isLoading={savingDrafts}
                      onClick={handleSaveAllDrafts}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Jenis Transaksi</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as typeof txType)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="expense">Pengeluaran</option>
                    <option value="income">Pemasukan (Gaji / Freelance)</option>
                    <option value="transfer">Transfer Antar Rekening (Netral)</option>
                    <option value="saving_deposit">Setor ke Kantong Tabungan</option>
                    <option value="owner_draw">Tarik Gaji / Dividen EBRYSTORE</option>
                    <option value="capital_injection">Suntik Modal Pribadi ke EBRYSTORE</option>
                    <option value="reimbursement">Talangan Kantor (Reimburse)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Nominal (IDR)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="Contoh: 50000"
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Kategori</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    {CATEGORY_PRESETS.map((c) => (
                      <option key={c} value={c}>
                        {c.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">
                    {txType === "transfer" ? "Dari Akun" : "Akun / Rekening"}
                  </label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="">Tanpa akun</option>
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.safe_alias} ({fmtIdr(a.balance_idr, { compact: true })})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {txType === "transfer" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Ke Akun Tujuan</label>
                  <select
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="">Pilih akun tujuan</option>
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.safe_alias}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {txType === "income" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Sumber Penghasilan</label>
                  <select
                    value={incomeSource}
                    onChange={(e) => setIncomeSource(e.target.value as typeof incomeSource)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="salary">Gaji Kerja Tetap</option>
                    <option value="ebrystore_draw">Gaji / Dividen EBRYSTORE</option>
                    <option value="freelance">Proyek Freelance / Jasa Luar</option>
                    <option value="passive_income">Dividen / Kupon SBN / Bunga</option>
                    <option value="other">Lainnya</option>
                  </select>
                </div>
              )}

              {activePockets.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">
                    Kantong Tabungan (Opsional)
                  </label>
                  <select
                    value={pocketId}
                    onChange={(e) => setPocketId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                  >
                    <option value="">Tidak masuk kantong</option>
                    {activePockets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Catatan Singkat</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Contoh: Makan siang kantor / Top up SeaBank"
                  className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button label="Batal" variant="secondary" onClick={onClose} />
                <Button
                  label="Simpan Transaksi"
                  variant="primary"
                  type="submit"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  isLoading={submittingManual}
                />
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
