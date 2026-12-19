import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Download, Loader2, Send, ShieldCheck, Sliders } from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

import { useOwnerFinance } from "@/components/finance-os/finance-os-context";
import { askOwnerCfoAi, mutateOwnerFinanceEntity } from "@/lib/owner-finance.functions";

export const Route = createFileRoute("/as/finance-os/cfo")({
  component: OwnerFinanceCfoAndVaultPage,
});

const QUICK_PROMPTS = [
  "Evaluasi kondisi Net Worth, Runway, dan Safe-to-Draw EBRYSTORE saya hari ini.",
  "Di mana pos pengeluaran yang paling bocor bulan ini dan langkah hemat konkretnya?",
  "Dengan profit EBRYSTORE bulan ini, berapa yang aman saya tarik & bagaimana pembagiannya?",
  "Audit eksposur risiko koin micin saya dan apakah masih aman terhadap total kekayaan?",
];

function OwnerFinanceCfoAndVaultPage() {
  const { data, fmtIdr, refresh } = useOwnerFinance();
  const [question, setQuestion] = useState("");
  const [persona, setPersona] = useState<"executive" | "strict_coach" | "analytical">("executive");
  const [asking, setAsking] = useState(false);
  const [localReplies, setLocalReplies] = useState<Array<{ role: "user" | "assistant"; content: string; meta?: string }>>([]);

  // Guardrail Settings state
  const [maxDegenPct, setMaxDegenPct] = useState(String(data.settings.degen_max_networth_bps / 100));
  const [lossCapIdr, setLossCapIdr] = useState(String(data.settings.degen_monthly_loss_cap_idr));
  const [goldPrice, setGoldPrice] = useState(String(data.settings.gold_price_per_gram_idr));
  const [solUsd, setSolUsd] = useState(String(data.settings.sol_to_usd));
  const [ptkpCode, setPtkpCode] = useState(data.settings.ptkp_code);
  const [savingSettings, setSavingSettings] = useState(false);

  const askFn = useServerFn(askOwnerCfoAi);
  const mutateFn = useServerFn(mutateOwnerFinanceEntity);

  const allMessages = [
    ...data.aiMessages.map((m) => ({
      role: m.role,
      content: m.content,
      meta: m.model_used ? `${m.model_used} • $${(m.cost_microusd / 1_000_000).toFixed(4)}` : undefined,
    })),
    ...localReplies,
  ];

  async function handleAsk(promptText?: string) {
    const q = (promptText ?? question).trim();
    if (q.length < 2) return;
    setAsking(true);
    if (!promptText) setQuestion("");
    setLocalReplies((prev) => [...prev, { role: "user", content: q }]);
    try {
      const res = await askFn({
        data: { question: q, persona, periodMonth: data.periodMonth },
      });
      if (!res.ok) {
        toast.error(res.error);
        setLocalReplies((prev) => [
          ...prev,
          { role: "assistant", content: `Gagal memanggil 9Router AI: ${res.error}` },
        ]);
        return;
      }
      setLocalReplies((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.answer,
          meta: `${res.modelUsed} • $${(res.costMicrousd / 1_000_000).toFixed(4)}`,
        },
      ]);
      await refresh();
      setLocalReplies([]);
    } finally {
      setAsking(false);
    }
  }

  async function handleSaveGuardrails(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await mutateFn({
        data: {
          entity: "settings",
          action: "upsert",
          payload: {
            degenMaxNetworthBps: Math.min(2500, Math.max(0, Math.round((Number(maxDegenPct) || 5) * 100))),
            degenMonthlyLossCapIdr: Math.max(0, Number(lossCapIdr.replace(/[^\d]/g, "")) || 0),
            goldPricePerGramIdr: Math.max(100_000, Number(goldPrice.replace(/[^\d]/g, "")) || 1_750_000),
            solToUsd: Math.max(1, Number(solUsd) || 165),
            ptkpCode,
          },
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Guardrail risiko & parameter Brankas disimpan.");
      await refresh();
    } finally {
      setSavingSettings(false);
    }
  }

  function handleFullBackupJson() {
    const backup = {
      exportedAt: new Date().toISOString(),
      version: "owner-finance-os-v1",
      note: "Zero private keys / zero bank account numbers included.",
      periodMonth: data.periodMonth,
      settings: data.settings,
      accounts: data.accounts,
      pockets: data.pockets,
      transactions: data.transactions,
      savingDeposits: data.savingDeposits,
      budgets: data.budgets,
      recurringBills: data.recurringBills,
      investments: data.investments,
      debtsReceivables: data.debtsReceivables,
      cryptoWatchlist: data.cryptoWatchlist,
      cryptoPaperTrades: data.cryptoPaperTrades,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ebrystore-owner-finance-backup-${data.periodMonth}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Cadangan JSON terstruktur berhasil diunduh.");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Bot className="h-5 w-5" /> 9Router AI Personal CFO & Kontrol Brankas
          </h1>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Air-Gap Finansial Read-Only + Bidirectional DLP Scrubber: seluruh angka dihitung deterministik di server sebelum dibaca 9Router.
          </p>
        </div>
        <Button
          label="Unduh Full Backup JSON"
          variant="secondary"
          size="sm"
          icon={<Download className="h-3.5 w-3.5" />}
          onClick={handleFullBackupJson}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* 9Router CFO Chat Column */}
        <section className="fos-solid-card flex flex-col justify-between p-5 xl:col-span-7">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge label="Air-Gap Read-Only" variant="success" />
                <Badge label="DLP Scrubber Aktif" variant="info" />
              </div>
              <SegmentedControl
                label="Gaya komunikasi AI CFO"
                size="sm"
                value={persona}
                onChange={(v) => setPersona(v as typeof persona)}
              >
                <SegmentedControlItem value="executive" label="Eksekutif" />
                <SegmentedControlItem value="strict_coach" label="Disiplin" />
                <SegmentedControlItem value="analytical" label="Analitis" />
              </SegmentedControl>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={asking}
                  onClick={() => void handleAsk(p)}
                  className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface-muted)] px-2.5 py-1.5 text-left text-[11px] hover:bg-[var(--fos-surface)]"
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="max-h-[400px] space-y-3 overflow-y-auto rounded-xl border border-[var(--fos-border)] bg-[var(--fos-surface-muted)] p-4">
              {allMessages.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--fos-ink-muted)]">
                  Tanyakan apa saja tentang Net Worth ({fmtIdr(data.health.netWorthIdr)}), Laba Bersih EBRYSTORE, atau risiko koin micin Anda.
                </p>
              ) : (
                allMessages.map((m, i) => (
                  <div
                    key={`${m.role}-${i}`}
                    className={`rounded-xl p-3 text-xs leading-relaxed ${
                      m.role === "user"
                        ? "ml-auto max-w-[85%] bg-[#111418] text-white"
                        : "mr-auto max-w-[92%] border border-[var(--fos-border)] bg-[var(--fos-surface)]"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    {m.meta && <p className="mt-1.5 text-[10px] opacity-65">{m.meta}</p>}
                  </div>
                ))
              )}
              {asking && (
                <div className="inline-flex items-center gap-2 text-xs text-[var(--fos-ink-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> 9Router sedang menyusun analisa dari dossier terverifikasi...
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk();
            }}
            className="mt-3 flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Tanya CFO AI Anda (mis. 'Apakah saya aman beli laptop 18jt bulan depan?')..."
              className="flex-1 rounded-xl border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3.5 py-2 text-xs"
            />
            <Button label="Kirim" variant="primary" type="submit" icon={<Send className="h-3.5 w-3.5" />} isLoading={asking} />
          </form>
        </section>

        {/* Guardrail Controls + Audit Trail */}
        <div className="space-y-4 xl:col-span-5">
          <section className="fos-solid-card space-y-3 p-5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sliders className="h-4 w-4" /> Pengaturan Guardrail Risiko, Pajak & Kurs
            </h2>
            <form onSubmit={handleSaveGuardrails} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[var(--fos-ink-muted)]">Maks Koin Micin (% Net Worth)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="25"
                    value={maxDegenPct}
                    onChange={(e) => setMaxDegenPct(e.target.value)}
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--fos-ink-muted)]">Batas Rugi Bulanan (IDR)</label>
                  <input
                    type="number"
                    min="0"
                    value={lossCapIdr}
                    onChange={(e) => setLossCapIdr(e.target.value)}
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--fos-ink-muted)]">Harga Emas / Gram (Nishab)</label>
                  <input
                    type="number"
                    min="100000"
                    value={goldPrice}
                    onChange={(e) => setGoldPrice(e.target.value)}
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--fos-ink-muted)]">Kurs Patokan SOL (USD)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    value={solUsd}
                    onChange={(e) => setSolUsd(e.target.value)}
                    className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[var(--fos-ink-muted)]">Status PTKP (PPh 21)</label>
                <select
                  value={ptkpCode}
                  onChange={(e) => setPtkpCode(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5"
                >
                  {["TK/0", "TK/1", "TK/2", "TK/3", "K/0", "K/1", "K/2", "K/3"].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <Button label="Simpan Pengaturan Guardrail" variant="primary" size="sm" type="submit" isLoading={savingSettings} />
            </form>
          </section>

          <section className="fos-solid-card space-y-2.5 p-5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-[var(--fos-positive)]" /> Immutable Audit Trail ({data.auditTrail.length})
            </h2>
            <div className="max-h-56 space-y-1.5 overflow-y-auto text-xs">
              {data.auditTrail.length === 0 ? (
                <p className="text-[var(--fos-ink-muted)]">Belum ada catatan audit mutasi.</p>
              ) : (
                data.auditTrail.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--fos-border)] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{a.summary}</p>
                      <p className="fos-mono text-[10px] text-[var(--fos-ink-muted)]">{a.action}</p>
                    </div>
                    <span className="fos-num shrink-0 text-[10px] text-[var(--fos-ink-muted)]">
                      {String(a.created_at).slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
