import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { AiMarkdown } from "@/components/ai-system/ai-markdown";
import {
  ScaleCard,
  ScaleMetricTile,
  ScaleSectionHeader,
  ScaleSegmentedControl,
  ScaleStatusPill,
  ScaleTableRegion,
} from "@/components/scale/scale-ui";
import { Button } from "@/components/ui/button";
import { formatCompactTokens, formatMicroUsdToIdr, formatMicroUsdToUsd } from "@/lib/ai-nav";
import { formatRupiah } from "@/lib/format";
import { consumeAiStream } from "@/lib/ai-stream-client";
import { analyzeScaleProfitWithAi, getScaleAiBriefing } from "@/lib/scale-ai.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/scale/ai-advisor")({
  component: ScaleAiProfitAdvisorPage,
});

const PROFIT_PLAYBOOKS: Array<{ title: string; subtitle: string; prompt: string }> = [
  {
    title: "Audit Titik Rugi & Risiko Boncos",
    subtitle: "Identifikasi nominal transaksi & kategori yang tergerus MDR gateway",
    prompt:
      "Lakukan audit menyeluruh terhadap struktur tarif aktif, biaya gateway, order margin negatif, dan katalog harga rendah. Tunjukkan titik mana saja yang membuat owner berisiko rugi serta langkah paling mendesak untuk menutup kebocoran margin.",
  },
  {
    title: "Saran Konfigurasi Tarif Anti-Rugi",
    subtitle: "Rekomendasi konkret admin fee, komisi digital/jasa, & min. checkout",
    prompt:
      "Berdasarkan data aktual marketplace ini, susun rekomendasi konfigurasi tarif paling dibutuhkan (mode biaya layanan pembeli, komisi digital, komisi jasa, minimum order, dan fee penarikan seller) agar owner tidak pernah rugi namun tetap menarik bagi pembeli dan seller.",
  },
  {
    title: "Strategi Tutup OPEX & Break-Even",
    subtitle: "Hitung jalur tercepat menutup biaya VPS, database, & operasional",
    prompt:
      "Analisis posisi cakupan OPEX bulan ini dan susun rencana praktis untuk mencapai serta melewati break-even secara berkelanjutan, termasuk kombinasi optimal antara perbaikan take-rate dan peningkatan volume order.",
  },
  {
    title: "Aturan Promo & Voucher Aman Margin",
    subtitle: "Batas diskon dan bundling agar promo tidak membakar kas platform",
    prompt:
      "Berikan panduan konkret batas diskon voucher, syarat minimum belanja, dan strategi bundling produk digital atau jasa agar promosi meningkatkan konversi tanpa menciptakan order margin negatif.",
  },
];

function ScaleAiProfitAdvisorPage() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [question, setQuestion] = useState("");
  const [statusText, setStatusText] = useState("");
  const [copiedReport, setCopiedReport] = useState(false);
  const [aiReport, setAiReport] = useState<{
    question: string;
    content: string;
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    costMicrousd: number;
    durationMs: number;
  } | null>(null);
  const [streamingContent, setStreamingContent] = useState("");

  const formRef = useRef<HTMLFormElement | null>(null);
  const questionId = useId();
  const tableCaptionId = useId();

  const fetchBriefing = useServerFn(getScaleAiBriefing);
  const runAiAnalysis = useServerFn(analyzeScaleProfitWithAi);

  const briefingQ = useQuery({
    queryKey: ["scale-ai-briefing", days],
    queryFn: () => fetchBriefing({ data: { days: Number(days) } }),
    staleTime: 25_000,
  });

  const analyzeMut = useMutation({
    mutationFn: async (promptText: string) => {
      setStreamingContent("");
      try {
        return await consumeAiStream<Awaited<ReturnType<typeof runAiAnalysis>>>({
          payload: { mode: "scale_advisor", days: Number(days), question: promptText },
          onDelta: (chunk) => setStreamingContent((prev) => prev + chunk),
        });
      } catch (err) {
        setStreamingContent("");
        if (err instanceof Error && err.message && !err.message.includes("HTTP 404")) {
          return { ok: false as const, error: err.message };
        }
        return runAiAnalysis({ data: { days: Number(days), question: promptText } });
      }
    },
    onSuccess: (res, promptText) => {
      setStreamingContent("");
      if (!res.ok) {
        setStatusText(res.error);
        toast.error(res.error);
        return;
      }
      setAiReport({
        question: promptText,
        content: res.content,
        modelUsed: res.modelUsed,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        costMicrousd: res.costMicrousd,
        durationMs: res.durationMs,
      });
      setStatusText(`Analisis selesai oleh ${res.modelUsed} dalam ${res.durationMs} ms.`);
    },
    onError: () => {
      setStreamingContent("");
      setStatusText("Gagal menghubungi AI Profit Advisor.");
      toast.error("Gagal menghubungi AI Profit Advisor.");
    },
  });

  if (briefingQ.isPending) return <AdminLoading label="Menyiapkan data profit & guardrail untuk AI Advisor..." />;
  if (briefingQ.error || !briefingQ.data?.ok) {
    return (
      <AdminError
        message={
          briefingQ.data && !briefingQ.data.ok
            ? briefingQ.data.error
            : "Data AI Profit Advisor tidak dapat dimuat."
        }
      />
    );
  }

  const { dossier, aiRuntime } = briefingQ.data;
  const totalLossPoints = dossier.digitalLossPoints + dossier.serviceLossPoints;

  function triggerAnalysis(promptText: string) {
    const clean = promptText.trim();
    if (clean.length < 3 || analyzeMut.isPending) return;
    if (aiRuntime.killSwitch) {
      toast.error("Kill-Switch AI sedang aktif di Portal AI System.");
      return;
    }
    setQuestion(clean);
    setStatusText(`Menganalisis data aktual ${days} hari melalui 9Router...`);
    analyzeMut.mutate(clean);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    triggerAnalysis(question);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      formRef.current?.requestSubmit();
    }
  }

  async function handleCopyReport() {
    if (!aiReport) return;
    try {
      await navigator.clipboard.writeText(aiReport.content);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      /* abaikan bila clipboard diblokir */
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Domain AI-P · Read-Only Financial Advisor · Model {aiRuntime.defaultModel}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            AI Profit &amp; Anti-Loss Advisor
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Menganalisis keuntungan aktual marketplace, mendeteksi titik harga rawan boncos gateway, dan menyarankan konfigurasi tarif paling aman bagi pemilik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <ScaleSegmentedControl
            label="Rentang data analisis profit"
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
            onClick={() => void briefingQ.refetch()}
            disabled={briefingQ.isFetching}
            className="min-h-10 gap-1.5 rounded-full"
          >
            <RefreshCw className={cn("size-3.5", briefingQ.isFetching && "animate-spin")} aria-hidden="true" />
            Segarkan
          </Button>
        </div>
      </div>

      {/* 4 Deterministic Profit & Anti-Loss KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ScaleMetricTile
          label={`Laba / Rugi Bersih (${days}h)`}
          value={`${dossier.netProfitIdr >= 0 ? "+" : ""}${formatRupiah(dossier.netProfitIdr)}`}
          subtext={`Kontribusi ${formatRupiah(dossier.netContributionIdr)} · OPEX ${formatRupiah(dossier.totalOpexIdr)} (${dossier.breakEvenCoveragePct}%)`}
          tone={dossier.netProfitIdr >= 0 ? "positive" : "danger"}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Titik Harga Rawan Boncos"
          value={`${totalLossPoints} titik`}
          subtext={
            totalLossPoints > 0
              ? `Kerugian terdalam ${formatRupiah(Math.abs(dossier.worstLossIdr))} di nominal ${formatRupiah(dossier.worstLossPriceIdr)}`
              : `Seluruh 8 titik simulasi aman di ${dossier.activeGateway}`
          }
          tone={totalLossPoints > 0 ? "danger" : "positive"}
          icon={<ShieldAlert className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label={`Simulasi Kenaikan Laba (${days}h)`}
          value={`${dossier.backtestUpliftIdr >= 0 ? "+" : ""}${formatRupiah(dossier.backtestUpliftIdr)}`}
          subtext={`Backtest ${dossier.paidOrdersCount} order lunas: ${formatRupiah(dossier.backtestCurrentNetIdr)} -> ${formatRupiah(dossier.backtestRecommendedNetIdr)}`}
          tone={dossier.backtestUpliftIdr > 0 ? "positive" : "neutral"}
          icon={<Bot className="size-4" aria-hidden="true" />}
        />
        <ScaleMetricTile
          label="Katalog Di Bawah Rp10.000"
          value={`${dossier.underpricedCatalogCount} item`}
          subtext={`Dari ${dossier.activeProductsCount} produk & ${dossier.activeServicesCount} jasa aktif${dossier.lowestCatalogPriceIdr ? ` · terendah ${formatRupiah(dossier.lowestCatalogPriceIdr)}` : ""}`}
          tone={dossier.underpricedCatalogCount > 0 ? "warning" : "neutral"}
          icon={<SlidersHorizontal className="size-4" aria-hidden="true" />}
        />
      </div>

      {/* Main 2-Column Workspace: AI Profit Strategist + Automated Findings */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)] xl:items-start">
        {/* AI Strategist Console */}
        <ScaleCard className="space-y-5">
          <ScaleSectionHeader
            eyebrow="Analisis Cerdas Berbasis Data Nyata"
            title="Konsultasi Strategi Profit Marketplace"
            description="Pilih skenario audit cepat di bawah atau ajukan pertanyaan spesifik mengenai tarif, komisi, biaya gateway, dan skema voucher."
            action={
              <ScaleStatusPill tone={aiRuntime.killSwitch ? "danger" : aiRuntime.hasApiKey ? "ok" : "warn"}>
                {aiRuntime.killSwitch ? "Kill-Switch ON" : aiRuntime.hasApiKey ? "AI Siap" : "Key Belum Diatur"}
              </ScaleStatusPill>
            }
          />

          {/* 4 Instant CFO Playbooks */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {PROFIT_PLAYBOOKS.map((pb) => (
              <button
                key={pb.title}
                type="button"
                disabled={analyzeMut.isPending || aiRuntime.killSwitch}
                onClick={() => triggerAnalysis(pb.prompt)}
                className="flex min-h-20 flex-col justify-between rounded-2xl border border-border/65 bg-background/85 p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
              >
                <span className="text-xs font-semibold text-foreground">{pb.title}</span>
                <span className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {pb.subtitle}
                </span>
              </button>
            ))}
          </div>

          {/* Custom Question Composer */}
          <form
            ref={formRef}
            method="POST"
            onSubmit={handleSubmit}
            className="rounded-2xl border border-input bg-background p-3 focus-within:border-primary/60"
          >
            <label htmlFor={questionId} className="sr-only">
              Pertanyaan strategi profit untuk AI Profit Advisor
            </label>
            <textarea
              id={questionId}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={1500}
              disabled={analyzeMut.isPending || aiRuntime.killSwitch}
              placeholder="Contoh: Jika saya beri voucher Rp5.000 untuk belanja minimal Rp35.000 pada produk digital, apakah owner masih untung setelah MDR SennPayy? (Enter kirim)"
              className="block h-auto min-h-[2.6lh] max-h-[8lh] w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground [field-sizing:content] focus:outline-none disabled:opacity-60"
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
                {statusText || "AI bersifat read-only: tidak pernah mengubah tarif atau saldo tanpa persetujuan Anda."}
              </p>
              <Button
                type="submit"
                disabled={analyzeMut.isPending || aiRuntime.killSwitch || question.trim().length < 3}
                className="min-h-10 gap-2 rounded-full px-4 active:scale-[0.98]"
              >
                {analyzeMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                Analisis Profit
              </Button>
            </div>
          </form>

          {/* AI Output */}
          {analyzeMut.isPending ? (
            streamingContent ? (
              <div className="space-y-3 rounded-2xl border border-border/65 bg-background p-5">
                <div className="flex items-center gap-2 border-b border-border/60 pb-2.5 text-xs text-primary">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span className="font-mono">Streaming analisis profit real-time…</span>
                </div>
                <AiMarkdown content={streamingContent} />
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-2xl border border-border/65 bg-background p-4 text-xs text-muted-foreground">
                <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
                <span>Menghitung skenario unit economics &amp; menyusun rekomendasi anti-rugi...</span>
              </div>
            )
          ) : aiReport ? (
            <div className="space-y-3 rounded-2xl border border-border/65 bg-background p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span className="font-mono font-semibold text-foreground">{aiReport.modelUsed}</span>
                  <span>· {aiReport.durationMs} ms</span>
                  <span>· {formatCompactTokens(aiReport.promptTokens + aiReport.completionTokens)} tok</span>
                  <span>
                    · {formatMicroUsdToUsd(aiReport.costMicrousd)} ({formatMicroUsdToIdr(aiReport.costMicrousd)})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyReport()}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  {copiedReport ? (
                    <>
                      <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      Salin Laporan
                    </>
                  )}
                </button>
              </div>
              <AiMarkdown content={aiReport.content} />
            </div>
          ) : null}
        </ScaleCard>

        {/* Deterministic Risk Findings Column */}
        <ScaleCard className="space-y-4">
          <ScaleSectionHeader
            eyebrow="Deteksi Otomatis Real-Time"
            title="Temuan Risiko Margin & OPEX"
            description="Dihitung deterministik langsung dari database tanpa tebakan LLM."
          />

          <ul className="space-y-3">
            {dossier.findings.map((f) => {
              const Icon =
                f.severity === "critical"
                  ? ShieldAlert
                  : f.severity === "warning"
                    ? AlertTriangle
                    : CheckCircle2;
              return (
                <li
                  key={f.id}
                  className={cn(
                    "rounded-2xl border p-4",
                    f.severity === "critical"
                      ? "border-destructive/35 bg-destructive/8"
                      : f.severity === "warning"
                        ? "border-amber-500/35 bg-amber-500/8"
                        : "border-emerald-500/30 bg-emerald-500/8",
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <Icon
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        f.severity === "critical"
                          ? "text-destructive"
                          : f.severity === "warning"
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-emerald-700 dark:text-emerald-400",
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-semibold text-foreground">{f.title}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">{f.detail}</p>
                      <Link
                        to={f.actionHref as never}
                        className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <span>{f.actionLabel}</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </ScaleCard>
      </div>

      {/* Comparison Table: Current vs Anti-Boncos Recommended Policy */}
      <ScaleCard contain className="space-y-4">
        <ScaleSectionHeader
          id="scale-ai-config-table"
          eyebrow={`Gateway Acuan: ${dossier.activeGateway}`}
          title="Perbandingan Konfigurasi: Saat Ini vs Rekomendasi Anti-Boncos"
          description="Saran parameter utama yang paling menentukan agar setiap transaksi digital, jasa, maupun penarikan seller menghasilkan margin bersih positif."
          action={
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" className="min-h-10 rounded-full">
                <Link to={"/as/scale/tarif" as never}>
                  Terapkan di Tarif &amp; Komisi
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="min-h-10 rounded-full">
                <Link to={"/as/scale/simulator" as never}>Uji di Simulator</Link>
              </Button>
            </div>
          }
        />

        <ScaleTableRegion labelledBy={tableCaptionId}>
          <table className="w-full min-w-[680px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
            <caption id={tableCaptionId} className="sr-only">
              Perbandingan konfigurasi tarif marketplace saat ini dan rekomendasi anti-boncos
            </caption>
            <thead className="sticky top-0 z-10 bg-card/95">
              <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                <th scope="col" className="border-b border-border/70 px-4 py-3">
                  Parameter Ekonomi
                </th>
                <th scope="col" className="border-b border-border/70 px-4 py-3">
                  Konfigurasi Aktif
                </th>
                <th scope="col" className="border-b border-border/70 px-4 py-3">
                  Saran Anti-Boncos
                </th>
                <th scope="col" className="border-b border-border/70 px-4 py-3">
                  Alasan Ekonomi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {dossier.configComparison.map((row) => (
                <tr key={row.parameter} className="hover:bg-muted/35">
                  <td className="px-4 py-3 font-semibold text-foreground">{row.parameter}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{row.currentValue}</td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-primary">
                    {row.recommendedValue}
                  </td>
                  <td className="px-4 py-3 text-xs leading-relaxed text-muted-foreground">{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScaleTableRegion>
      </ScaleCard>
    </div>
  );
}
