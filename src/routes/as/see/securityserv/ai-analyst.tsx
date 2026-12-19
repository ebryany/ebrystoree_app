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
  ShieldCheck,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import { AiMarkdown } from "@/components/ai-system/ai-markdown";
import {
  SocErrorState,
  SocSectionCard,
  SocSeverityBadge,
  SocStatusBadge,
  SocTableRegion,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { Button } from "@/components/ui/button";
import { formatCompactTokens, formatMicroUsdToIdr, formatMicroUsdToUsd } from "@/lib/ai-nav";
import { consumeAiStream } from "@/lib/ai-stream-client";
import { analyzeSecuritySocWithAi, getSocAiPostureSnapshot } from "@/lib/soc-ai.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/see/securityserv/ai-analyst")({
  component: SocAiSecurityAnalystPage,
});

const SOC_PLAYBOOKS: Array<{ title: string; subtitle: string; prompt: string }> = [
  {
    title: "Audit Menyeluruh Sistem Keamanan Ebrystore",
    subtitle: "Tinjauan menyeluruh 6 domain: Auth, RLS, Commerce, Teras, AI Guardrail, & Edge",
    prompt:
      "Lakukan analisis keamanan menyeluruh terhadap seluruh sistem Ebrystore berdasarkan telemetri SOC saat ini. Evaluasi skor postur, kesehatan 6 domain, titik paling rawan saat ini, dan berikan 5 prioritas hardening paling berdampak.",
  },
  {
    title: "Triage Ancaman & Alert 24 Jam Terakhir",
    subtitle: "Klasifikasi sinyal critical/high, top endpoint, dan rekomendasi eskalasi",
    prompt:
      "Lakukan triage terhadap seluruh security_events 24 jam terakhir, open alerts, dan top endpoint yang paling sering memicu event. Bedakan mana ancaman aktif yang butuh tindakan segera dan mana noise operasional normal.",
  },
  {
    title: "Evaluasi Webhook, Payment & Rate Limit",
    subtitle: "Cek kegagalan webhook gateway, pola brute-force, & cakupan bucket fail-closed",
    prompt:
      "Analisis kesehatan keamanan jalur transaksi (kegagalan webhook 7 hari terakhir, potensi abuse rate limit, dan IP yang diblokir). Berikan rekomendasi mitigasi untuk menjaga integritas pembayaran dan mencegah penyalahgunaan API.",
  },
  {
    title: "Audit Database RLS & AI Guardrails (OWASP LLM)",
    subtitle: "Verifikasi cakupan RLS PostgreSQL, anon write grant, & sinyal prompt injection",
    prompt:
      "Tinjau postur Database RLS PostgreSQL dan ketahanan sistem AI (guardrails aktif, tool ditolak, sinyal prompt injection 7 hari). Berikan langkah pencegahan jika ada celah atau area yang perlu diperketat.",
  },
];

function SocPostureRingMini({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = 38;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const strokeTone =
    clamped >= 85 ? "stroke-primary" : clamped >= 65 ? "stroke-amber-500" : "stroke-destructive";

  return (
    <div className="relative flex size-22 shrink-0 items-center justify-center">
      <svg
        role="img"
        viewBox="0 0 100 100"
        className="size-22 -rotate-90"
        aria-label={`Skor postur keamanan ${clamped} dari 100`}
      >
        <title>{`Skor postur keamanan ${clamped}/100`}</title>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8.5" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className={cn("transition-[stroke-dashoffset] duration-500", strokeTone)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-xl font-bold leading-none tabular-nums text-foreground">
          {clamped}
        </span>
        <span className="mt-0.5 text-[10px] text-muted-foreground">/ 100</span>
      </div>
    </div>
  );
}

function SocAiSecurityAnalystPage() {
  const [question, setQuestion] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedReport, setCopiedReport] = useState(false);
  const [report, setReport] = useState<{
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
  const endpointsCaptionId = useId();
  const eventTypesCaptionId = useId();

  const fetchSnapshot = useServerFn(getSocAiPostureSnapshot);
  const runSocAi = useServerFn(analyzeSecuritySocWithAi);

  const postureQ = useQuery({
    queryKey: ["soc-ai-posture"],
    queryFn: () => fetchSnapshot({}),
    staleTime: 20_000,
  });

  const analyzeMut = useMutation({
    mutationFn: async (promptText: string) => {
      setStreamingContent("");
      try {
        return await consumeAiStream<Awaited<ReturnType<typeof runSocAi>>>({
          payload: { mode: "soc_analyst", question: promptText },
          onDelta: (chunk) => setStreamingContent((prev) => prev + chunk),
        });
      } catch (err) {
        setStreamingContent("");
        if (err instanceof Error && err.message && !err.message.includes("HTTP 404")) {
          return { ok: false as const, error: err.message };
        }
        return runSocAi({ data: { question: promptText } });
      }
    },
    onSuccess: (res, promptText) => {
      setStreamingContent("");
      if (!res.ok) {
        setStatusMsg(res.error);
        toast.error(res.error);
        return;
      }
      setReport({
        question: promptText,
        content: res.content,
        modelUsed: res.modelUsed,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        costMicrousd: res.costMicrousd,
        durationMs: res.durationMs,
      });
      setStatusMsg(`Analisis SOC selesai oleh ${res.modelUsed} dalam ${res.durationMs} ms.`);
    },
    onError: () => {
      setStreamingContent("");
      setStatusMsg("Gagal menghubungi AI Security Analyst.");
      toast.error("Gagal menghubungi AI Security Analyst.");
    },
  });

  if (postureQ.isPending) {
    return <AdminLoading label="Mengumpulkan telemetri 6 domain keamanan untuk AI SOC Analyst..." />;
  }

  if (postureQ.error || !postureQ.data?.ok) {
    return (
      <SocErrorState
        title="AI Security Analyst belum dapat dimuat"
        description={
          postureQ.data && !postureQ.data.ok
            ? postureQ.data.error
            : "Telemetri keamanan SOC tidak merespons. Coba muat ulang."
        }
        onRetry={() => void postureQ.refetch()}
      />
    );
  }

  const { posture, aiRuntime } = postureQ.data;

  function triggerSocAnalysis(promptText: string) {
    const clean = promptText.trim();
    if (clean.length < 3 || analyzeMut.isPending) return;
    if (aiRuntime.killSwitch) {
      toast.error("Kill-Switch AI sedang aktif di Portal AI System.");
      return;
    }
    setQuestion(clean);
    setStatusMsg("Menganalisis postur keamanan 6 domain melalui 9Router...");
    analyzeMut.mutate(clean);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    triggerSocAnalysis(question);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      formRef.current?.requestSubmit();
    }
  }

  async function handleCopyReport() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.content);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      /* abaikan bila clipboard diblokir */
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Posture Summary */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <SocPostureRingMini score={posture.postureScore} />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
                AI Security Operations Analyst
              </h1>
              <SocStatusBadge
                label={
                  posture.postureScore >= 85
                    ? "POSTUR SEHAT"
                    : posture.postureScore >= 65
                      ? "WASPADA"
                      : "KRITIS"
                }
                tone={
                  posture.postureScore >= 85
                    ? "primary"
                    : posture.postureScore >= 65
                      ? "warning"
                      : "danger"
                }
              />
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
              Analisis AI read-only lintas seluruh sistem keamanan Ebrystore: Auth &amp; Portal, Database RLS, Commerce Webhook, Teras Sosial, Rate Limit, dan OWASP LLM Guardrails. Snapshot: {formatSocWib(posture.generatedAt)}.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void postureQ.refetch()}
          disabled={postureQ.isFetching}
          className="min-h-11 shrink-0 gap-2 rounded-full"
        >
          <RefreshCw className={cn("size-4", postureQ.isFetching && "animate-spin")} aria-hidden="true" />
          Segarkan Snapshot
        </Button>
      </div>

      {/* 4 Live SOC KPIs */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-border/70 bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Event Keamanan (24 Jam)</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground">
            {posture.events24hTotal.toLocaleString("id-ID")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Critical / High:{" "}
            <strong className={posture.criticalHigh24h > 0 ? "text-destructive" : "text-foreground"}>
              {posture.criticalHigh24h}
            </strong>
          </p>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Alert Terbuka &amp; IP Diblokir</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground">
            {posture.openAlertsCount} alert · {posture.activeIpBlocksCount} IP
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Critical open alerts: {posture.criticalOpenAlerts} · Webhook gagal (7h): {posture.webhookFailures7d}
          </p>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Cakupan RLS PostgreSQL</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground">
            {posture.tablesTotal > 0 ? `${posture.tablesWithRls} / ${posture.tablesTotal}` : "Aktif"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Anon write grants:{" "}
            <strong className={posture.anonWriteGrants > 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}>
              {posture.anonWriteGrants}
            </strong>
          </p>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">AI Guardrails &amp; Rate Limit</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground">
            {posture.aiActiveGuardrails} aturan · {posture.failClosedBucketsCount} bucket
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Sinyal AI (7h): {posture.aiInjectionEvents7d} · Rate-limit 24j: {posture.rateLimitHits24h}
          </p>
        </div>
      </div>

      {/* 6-Domain Live Security Matrix */}
      <SocSectionCard
        title="Matriks Kesehatan 6 Domain Keamanan"
        description="Status aktual yang dipantau AI SOC Analyst secara simultan di seluruh permukaan Ebrystore."
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {posture.domains.map((dom) => {
            const Icon =
              dom.status === "kritis"
                ? ShieldAlert
                : dom.status === "waspada"
                  ? AlertTriangle
                  : CheckCircle2;
            return (
              <article
                key={dom.domain}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border/70 bg-background p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        dom.status === "kritis"
                          ? "text-destructive"
                          : dom.status === "waspada"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-emerald-600 dark:text-emerald-400",
                      )}
                      aria-hidden="true"
                    />
                    <h3 className="text-xs font-semibold text-foreground">{dom.domain}</h3>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                      dom.status === "kritis"
                        ? "bg-destructive/12 text-destructive"
                        : dom.status === "waspada"
                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                          : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                    )}
                  >
                    {dom.status}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{dom.summary}</p>
                <footer>
                  <Link
                    to={dom.routeTo as never}
                    className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <span>Inspeksi Modul</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </footer>
              </article>
            );
          })}
        </div>
      </SocSectionCard>

      {/* AI SOC Analyst Interactive Console */}
      <SocSectionCard
        title="Konsol Analisis AI SOC (Read-Only)"
        description={`Menggunakan model ${aiRuntime.defaultModel} dengan DLP scrubber dan spotlighting anti-injeksi. AI hanya menganalisis dan memberi rekomendasi mitigasi tanpa mengubah firewall atau RBAC secara otomatis.`}
      >
        <div className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {SOC_PLAYBOOKS.map((pb) => (
              <button
                key={pb.title}
                type="button"
                disabled={analyzeMut.isPending || aiRuntime.killSwitch}
                onClick={() => triggerSocAnalysis(pb.prompt)}
                className="flex min-h-20 flex-col justify-between rounded-xl border border-border/70 bg-background p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
              >
                <span className="text-xs font-semibold text-foreground">{pb.title}</span>
                <span className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {pb.subtitle}
                </span>
              </button>
            ))}
          </div>

          <form
            ref={formRef}
            method="POST"
            onSubmit={handleSubmit}
            className="rounded-xl border border-input bg-background p-3 focus-within:border-primary/60"
          >
            <label htmlFor={questionId} className="sr-only">
              Pertanyaan investigasi keamanan untuk AI SOC Analyst
            </label>
            <textarea
              id={questionId}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={1500}
              disabled={analyzeMut.isPending || aiRuntime.killSwitch}
              placeholder="Contoh: Apakah pola kegagalan login & webhook minggu ini menunjukkan serangan brute-force atau konfigurasi client? Apa tindakan mitigasi tercepat? (Enter kirim)"
              className="block h-auto min-h-[2.6lh] max-h-[8lh] w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground [field-sizing:content] focus:outline-none disabled:opacity-60"
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
                {statusMsg ||
                  (aiRuntime.killSwitch
                    ? "Kill-Switch AI sedang aktif di Portal AI System."
                    : "Seluruh telemetri sensitif disaring otomatis oleh DLP sebelum dikirim ke model.")}
              </p>
              <Button
                type="submit"
                disabled={analyzeMut.isPending || aiRuntime.killSwitch || question.trim().length < 3}
                className="min-h-10 gap-2 rounded-full px-4"
              >
                {analyzeMut.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                Jalankan Analisis SOC
              </Button>
            </div>
          </form>

          {analyzeMut.isPending ? (
            streamingContent ? (
              <div className="space-y-3 rounded-xl border border-border/70 bg-background p-5">
                <div className="flex items-center gap-2 border-b border-border/60 pb-2.5 text-xs text-primary">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span className="font-mono">Streaming investigasi SOC real-time…</span>
                </div>
                <AiMarkdown content={streamingContent} />
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-background p-4 text-xs text-muted-foreground">
                <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
                <span>Mengkorelasikan event keamanan, RLS, webhook, dan guardrail AI...</span>
              </div>
            )
          ) : report ? (
            <div className="space-y-3 rounded-xl border border-border/70 bg-background p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span className="font-mono font-semibold text-foreground">{report.modelUsed}</span>
                  <span>· {report.durationMs} ms</span>
                  <span>· {formatCompactTokens(report.promptTokens + report.completionTokens)} tok</span>
                  <span>
                    · {formatMicroUsdToUsd(report.costMicrousd)} ({formatMicroUsdToIdr(report.costMicrousd)})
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
              <AiMarkdown content={report.content} />
            </div>
          ) : null}
        </div>
      </SocSectionCard>

      {/* Top Endpoints & Top Event Types Evidence Tables */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SocSectionCard
          title="Top Endpoint Terpantau (24 Jam)"
          description="Endpoint dengan jumlah sinyal keamanan terbanyak."
        >
          {posture.topEndpoints.length === 0 ? (
            <p className="text-xs text-muted-foreground">Tidak ada event keamanan tercatat dalam 24 jam terakhir.</p>
          ) : (
            <SocTableRegion label="Daftar top endpoint 24 jam" className="max-h-72">
              <table className="w-full text-left text-xs">
                <caption id={endpointsCaptionId} className="sr-only">
                  Endpoint dengan sinyal keamanan terbanyak 24 jam
                </caption>
                <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Endpoint</th>
                    <th className="px-3 py-2 text-right font-semibold">Sinyal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {posture.topEndpoints.map((ep) => (
                    <tr key={ep.endpoint}>
                      <td className="px-3 py-2 font-mono text-foreground">{ep.endpoint}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {ep.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SocTableRegion>
          )}
        </SocSectionCard>

        <SocSectionCard
          title="Jenis Event Dominan (24 Jam)"
          description="Klasifikasi event keamanan yang menjadi dasar analisis AI SOC."
        >
          {posture.topEventTypes.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada anomali event tercatat dalam 24 jam terakhir.</p>
          ) : (
            <SocTableRegion label="Daftar jenis event dominan 24 jam" className="max-h-72">
              <table className="w-full text-left text-xs">
                <caption id={eventTypesCaptionId} className="sr-only">
                  Jenis event keamanan dominan 24 jam
                </caption>
                <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Event Type</th>
                    <th className="px-3 py-2 font-semibold">Severity</th>
                    <th className="px-3 py-2 text-right font-semibold">Jumlah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {posture.topEventTypes.map((ev) => (
                    <tr key={ev.eventType}>
                      <td className="px-3 py-2 font-mono text-foreground">{ev.eventType}</td>
                      <td className="px-3 py-2">
                        <SocSeverityBadge severity={ev.severity} />
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {ev.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SocTableRegion>
          )}
        </SocSectionCard>
      </div>
    </div>
  );
}
