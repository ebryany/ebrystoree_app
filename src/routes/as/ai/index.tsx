import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckSquare,
  Database,
  Loader2,
  MessageSquare,
  Power,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Wallet,
} from "@/components/icons/lucide-compat";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import { AiMarkdown } from "@/components/ai-system/ai-markdown";
import {
  AiConfirmDialog,
  AiStateBanner,
  AiStatusBadge,
} from "@/components/ai-system/ai-portal-ui";
import { PortalSwitchSpinner, usePortalSwitch } from "@/components/security/portal-switcher";
import { Button } from "@/components/ui/button";
import {
  formatCompactTokens,
  formatMicroUsdToIdr,
  formatMicroUsdToUsd,
  getAgentMeta,
} from "@/lib/ai-nav";
import {
  getAiControlPlaneOverview,
  runAiAdminSandboxPrompt,
  updateAiSurfaceSwitches,
} from "@/lib/ai-system.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/ai/")({
  component: AiCommandCenterPage,
});

function BudgetRingGauge({
  percent,
  label,
  sublabel,
}: {
  percent: number;
  label: string;
  sublabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 42;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const strokeTone =
    clamped >= 90 ? "stroke-destructive" : clamped >= 70 ? "stroke-amber-500" : "stroke-primary";

  return (
    <div className="flex items-center gap-4">
      <div className="relative flex size-24 shrink-0 items-center justify-center">
        <svg
          role="img"
          viewBox="0 0 100 100"
          className="size-24 -rotate-90"
          aria-label={`Pemakaian plafon biaya harian ${clamped} persen`}
        >
          <title>{`Pemakaian plafon biaya harian ${clamped}%`}</title>
          <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={cn("transition-[stroke-dashoffset] duration-500", strokeTone)}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-xl font-bold leading-none tabular-nums text-foreground">
            {clamped}%
          </span>
          <span className="mt-0.5 text-[10px] font-medium text-muted-foreground">Harian</span>
        </div>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-medium text-muted-foreground">Plafon Harian 9Router</p>
        <p className="font-display text-lg font-semibold tracking-[-0.02em] tabular-nums text-foreground">
          {label}
        </p>
        <p className="text-xs text-muted-foreground">{sublabel}</p>
      </div>
    </div>
  );
}

function AiCommandCenterPage() {
  const queryClient = useQueryClient();
  const canKillSwitch = useCan("ai.killswitch.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const saveSwitches = useServerFn(updateAiSurfaceSwitches);
  const runSandbox = useServerFn(runAiAdminSandboxPrompt);
  const { switchPortal, switchingTo } = usePortalSwitch();

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [chartMetric, setChartMetric] = useState<"tokens" | "costUsd">("tokens");
  const [pendingKillSwitch, setPendingKillSwitch] = useState<boolean | null>(null);
  const [quickPrompt, setQuickPrompt] = useState("");
  const [quickStatus, setQuickStatus] = useState("");
  const [quickResult, setQuickResult] = useState<{
    content: string;
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    costMicrousd: number;
    durationMs: number;
    citations: Array<{ title: string; path: string; sourceType: string }>;
  } | null>(null);

  const quickFormRef = useRef<HTMLFormElement | null>(null);
  const quickPromptId = useId();

  const switchMut = useMutation({
    mutationFn: (payload: {
      killSwitch: boolean;
      webEnabled: boolean;
      mobileEnabled: boolean;
      guestEnabled: boolean;
      sellerCopilotEnabled: boolean;
      adminAnalystEnabled: boolean;
    }) => saveSwitches({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Status permukaan AI diperbarui.");
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => toast.error("Gagal memperbarui status permukaan AI."),
  });

  const sandboxMut = useMutation({
    mutationFn: (prompt: string) => runSandbox({ data: { prompt } }),
    onSuccess: (res) => {
      if (!res.ok) {
        setQuickStatus(res.error);
        toast.error(res.error);
        return;
      }
      setQuickResult(res);
      setQuickStatus(`Dijawab oleh ${res.modelUsed} dalam ${res.durationMs} ms.`);
    },
    onError: () => {
      setQuickStatus("Permintaan analisis gagal diproses.");
      toast.error("Permintaan analisis gagal diproses.");
    },
  });

  const data = overviewQ.data && !overviewQ.data.forbidden ? overviewQ.data : null;

  const agentRunCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of data?.recentRuns ?? []) {
      counts.set(r.agent_key, (counts.get(r.agent_key) ?? 0) + 1);
    }
    return counts;
  }, [data?.recentRuns]);

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat Ebrystore AI Control Plane"
        detail="Mengambil telemetri 9Router, grafik pemakaian 7 hari, armada 5 agen, dan status lintas portal."
      />
    );
  }

  if (overviewQ.error || !data) {
    return (
      <AiStateBanner
        tone="error"
        title="Control Plane AI belum dapat dimuat"
        detail="Pastikan akun memiliki izin ai.dashboard.view dan coba muat ulang."
        action={
          <Button type="button" variant="outline" onClick={() => void overviewQ.refetch()} className="min-h-11 rounded-full">
            Muat ulang
          </Button>
        }
      />
    );
  }

  const {
    snapshot,
    migrationPending,
    proposals,
    policies,
    guardrailRules,
    recentRuns,
    knowledgeStats,
    dailyUsageSeries,
  } = data;

  const pendingProposalsCount = proposals.filter((p) => p.status === "pending").length;
  const activeAgentsCount = policies.filter((p) => p.is_active).length;
  const activeGuardrailsCount = guardrailRules.filter((r) => r.is_active).length;

  const dailyPct =
    snapshot.dailyGlobalBudgetMicrousd > 0
      ? Math.min(100, Math.round((snapshot.todayGlobalCostMicrousd / snapshot.dailyGlobalBudgetMicrousd) * 100))
      : 0;
  const monthlyPct =
    snapshot.monthlyGlobalBudgetMicrousd > 0
      ? Math.min(100, Math.round((snapshot.monthGlobalCostMicrousd / snapshot.monthlyGlobalBudgetMicrousd) * 100))
      : 0;
  const total7dTokens = dailyUsageSeries.reduce((s, d) => s + d.tokens, 0);
  const total7dCostMicrousd = dailyUsageSeries.reduce((s, d) => s + d.costMicrousd, 0);

  function applySurfaceToggle(
    patch: Partial<{
      killSwitch: boolean;
      webEnabled: boolean;
      mobileEnabled: boolean;
      guestEnabled: boolean;
      sellerCopilotEnabled: boolean;
      adminAnalystEnabled: boolean;
    }>,
  ) {
    switchMut.mutate({
      killSwitch: patch.killSwitch ?? snapshot.killSwitch,
      webEnabled: patch.webEnabled ?? snapshot.webEnabled,
      mobileEnabled: patch.mobileEnabled ?? snapshot.mobileEnabled,
      guestEnabled: patch.guestEnabled ?? snapshot.guestEnabled,
      sellerCopilotEnabled: patch.sellerCopilotEnabled ?? snapshot.sellerCopilotEnabled,
      adminAnalystEnabled: patch.adminAnalystEnabled ?? snapshot.adminAnalystEnabled,
    });
  }

  function handleQuickSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = quickPrompt.trim();
    if (cleaned.length < 3 || sandboxMut.isPending) return;
    setQuickStatus("Menjalankan analis read-only melalui 9Router...");
    sandboxMut.mutate(cleaned);
  }

  function handleQuickKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      quickFormRef.current?.requestSubmit();
    }
  }

  return (
    <div className="space-y-6">
      {migrationPending ? (
        <AiStateBanner
          tone="warn"
          title="Migrasi SQL AI Fase 1 belum aktif di database"
          detail="Portal berjalan pada mode fallback baca."
        />
      ) : null}

      {/* Glassmorphism Element #2 (R-10 Dose Cap): Flagship Apple-style Translucent Hero Control Surface */}
      <section
        aria-label="Ringkasan eksekutif Ebrystore AI"
        className="rounded-[24px] border border-border/65 bg-card/82 p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-28px_rgba(15,23,42,0.18)] backdrop-blur-md"
      >
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.95fr)] xl:items-center">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <AiStatusBadge
                tone={snapshot.killSwitch ? "danger" : snapshot.hasApiKey ? "ok" : "warn"}
                label={
                  snapshot.killSwitch
                    ? "Kill-Switch Darurat Aktif"
                    : snapshot.hasApiKey
                      ? "9Router Terhubung"
                      : "API Key Belum Diatur"
                }
              />
              <span className="rounded-full border border-border/70 bg-background/80 px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                {snapshot.defaultModel}
              </span>
              <span className="rounded-full border border-border/70 bg-background/80 px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                Slot VPS: {snapshot.activeWebInflight}/12
              </span>
            </div>

            <div>
              <h1 className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">
                Ebrystore AI Control Plane
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Orkestrasi terpusat untuk AI Chat, 5 agen lintas Web dan Teras Sosial, Profit Advisor Scale Produk, serta AI Security Analyst SOC dalam satu batas biaya dan guardrails.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button asChild className="min-h-11 gap-2 rounded-full px-5 active:scale-[0.98]">
                <Link to="/as/ai/chat">
                  <MessageSquare className="size-4" aria-hidden="true" />
                  Buka AI Chat
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="min-h-11 gap-2 rounded-full border-border/70 bg-background/85 px-4 active:scale-[0.98]"
              >
                <Link to="/as/ai/agents">
                  <Bot className="size-4" aria-hidden="true" />
                  AI Agent Studio
                </Link>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void overviewQ.refetch()}
                disabled={overviewQ.isFetching}
                className="min-h-11 gap-2 rounded-full px-3.5 text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className={cn("size-4", overviewQ.isFetching && "animate-spin")} aria-hidden="true" />
                Segarkan
              </Button>
              {canKillSwitch ? (
                <Button
                  type="button"
                  variant={snapshot.killSwitch ? "default" : "destructive"}
                  disabled={switchMut.isPending || migrationPending}
                  onClick={() => setPendingKillSwitch(!snapshot.killSwitch)}
                  className="min-h-11 gap-2 rounded-full px-4 active:scale-[0.98]"
                >
                  <Power className="size-4" aria-hidden="true" />
                  {snapshot.killSwitch ? "Hidupkan Sistem AI" : "Kill-Switch"}
                </Button>
              ) : null}
            </div>
          </div>

          {/* Right Side of Hero: Budget Ring + Monthly Burn + Live Endpoint */}
          <div className="space-y-4 rounded-[20px] border border-border/65 bg-background/85 p-5">
            <BudgetRingGauge
              percent={dailyPct}
              label={`${formatMicroUsdToUsd(snapshot.todayGlobalCostMicrousd)} / ${formatMicroUsdToUsd(snapshot.dailyGlobalBudgetMicrousd)}`}
              sublabel={`${formatCompactTokens(snapshot.todayGlobalTokens)} token hari ini · estimasi ${formatMicroUsdToIdr(snapshot.todayGlobalCostMicrousd)}`}
            />

            <div className="space-y-1.5 border-t border-border/60 pt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Plafon Bulanan</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatMicroUsdToUsd(snapshot.monthGlobalCostMicrousd)} /{" "}
                  {formatMicroUsdToUsd(snapshot.monthlyGlobalBudgetMicrousd)} ({monthlyPct}%)
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={monthlyPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Pemakaian plafon biaya bulanan AI"
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${monthlyPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
                <span className="truncate font-mono">{snapshot.baseUrl}</span>
                <Link to="/as/ai/budget" className="shrink-0 font-medium text-primary hover:underline">
                  Atur Plafon
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Cross-Portal AI Ecosystem Mesh (Semantic <article> cards per Modern Web Guidance: card) */}
      <section aria-labelledby="ai-mesh-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="ai-mesh-heading" className="font-display text-lg font-semibold tracking-[-0.02em]">
              Jaringan Agen AI Lintas Portal
            </h2>
            <p className="text-xs text-muted-foreground">
              Seluruh kecerdasan AI Ebrystore berbagi 9Router, guardrails, dan audit log yang sama.
            </p>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <article className="flex flex-col justify-between gap-4 rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-primary/40">
            <header className="flex items-start justify-between gap-2">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <MessageSquare className="size-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                Multi-Turn
              </span>
            </header>
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">AI Chat Workspace</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Ruang percakapan bergaya ChatGPT/Gemini dengan histori tersimpan dan basis pengetahuan RAG ({knowledgeStats.activeDocuments} dokumen).
              </p>
            </div>
            <footer>
              <Link
                to="/as/ai/chat"
                className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span>Mulai Percakapan</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </footer>
          </article>

          <article className="flex flex-col justify-between gap-4 rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-primary/40">
            <header className="flex items-start justify-between gap-2">
              <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-foreground">
                <Bot className="size-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                {activeAgentsCount}/{policies.length || 5} aktif
              </span>
            </header>
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">AI Agent Studio</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Kelola versi prompt, batas token, allowlist tool, dan uji cepat seluruh persona Web serta Teras Sosial v{snapshot.mobileReleaseConfig.latestVersion}.
              </p>
            </div>
            <footer>
              <Link
                to="/as/ai/agents"
                className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span>Buka Agent Studio</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </footer>
          </article>

          <article className="flex flex-col justify-between gap-4 rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-primary/40">
            <header className="flex items-start justify-between gap-2">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                <TrendingUp className="size-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                Scale Produk
              </span>
            </header>
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">AI Profit Advisor</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Analisis laba bersih marketplace, deteksi titik harga rawan boncos gateway, dan rekomendasi konfigurasi tarif anti-rugi.
              </p>
            </div>
            <footer>
              <button
                type="button"
                disabled={switchingTo === "scale"}
                onClick={() => void switchPortal("scale", "/as/scale/ai-advisor")}
                className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
              >
                <PortalSwitchSpinner
                  active={switchingTo === "scale"}
                  fallback={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
                />
                <span>Buka di Scale Produk</span>
              </button>
            </footer>
          </article>

          <article className="flex flex-col justify-between gap-4 rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-primary/40">
            <header className="flex items-start justify-between gap-2">
              <div className="flex size-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-800 dark:text-amber-300">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                {activeGuardrailsCount} aturan
              </span>
            </header>
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">AI SOC Analyst</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Pemantauan dan analisis ancaman lintas Auth, RLS Database, Webhook, Teras Sosial, Rate Limit, dan OWASP LLM langsung di SOC.
              </p>
            </div>
            <footer>
              <button
                type="button"
                disabled={switchingTo === "security"}
                onClick={() => void switchPortal("security", "/as/see/securityserv/ai-analyst")}
                className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
              >
                <PortalSwitchSpinner
                  active={switchingTo === "security"}
                  fallback={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
                />
                <span>Buka di Security SOC</span>
              </button>
            </footer>
          </article>
        </div>
      </section>

      {/* Real Telemetry Charts & Fleet Breakdown (Asymmetric 2-column rhythm) */}
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        {/* Real 7-Day Usage Chart from public.ai_usage_ledger */}
        <div className="rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold tracking-[-0.02em] text-foreground">
                Berapa pemakaian token &amp; biaya AI selama 7 hari terakhir?
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Total 7 hari:{" "}
                <strong className="font-mono text-foreground">{formatCompactTokens(total7dTokens)} token</strong> ·{" "}
                <strong className="font-mono text-foreground">{formatMicroUsdToUsd(total7dCostMicrousd)}</strong> (
                {formatMicroUsdToIdr(total7dCostMicrousd)}) dari ledger aktual.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Metrik grafik 7 hari"
              className="inline-flex items-center gap-1 rounded-full border border-border/65 bg-muted/75 p-1"
            >
              {(
                [
                  { value: "tokens", label: "Token" },
                  { value: "costUsd", label: "Biaya USD" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={chartMetric === opt.value}
                  onClick={() => setChartMetric(opt.value)}
                  className={cn(
                    "min-h-8 rounded-full px-3 text-xs font-medium transition-all focus-visible:outline-2 focus-visible:outline-primary",
                    chartMetric === opt.value
                      ? "bg-card font-semibold text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyUsageSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="aiUsageFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: "var(--card)",
                    borderColor: "var(--border)",
                    borderRadius: "12px",
                    fontSize: "12px",
                    color: "var(--foreground)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={chartMetric}
                  name={chartMetric === "tokens" ? "Token" : "Biaya (USD)"}
                  stroke="var(--primary)"
                  strokeWidth={2.2}
                  fill="url(#aiUsageFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {total7dTokens === 0 ? (
            <p className="mt-3 rounded-xl border border-border/60 bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
              Belum ada eksekusi tercatat dalam 7 hari terakhir. Mulai percakapan pertama di{" "}
              <Link to="/as/ai/chat" className="font-semibold text-primary hover:underline">
                AI Chat
              </Link>{" "}
              untuk melihat grafik pemakaian token dan biaya secara nyata.
            </p>
          ) : null}
        </div>

        {/* Fleet Status + Operational Counters */}
        <div className="flex flex-col justify-between gap-4 rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold tracking-[-0.02em] text-foreground">
                Armada Agen &amp; Antrian
              </h2>
              <Link to="/as/ai/approvals" className="text-xs font-semibold text-primary hover:underline">
                {pendingProposalsCount} review tertunda
              </Link>
            </div>

            <ul className="divide-y divide-border/60">
              {policies.map((p) => {
                const meta = getAgentMeta(p.agent_key);
                const runCount = agentRunCounts.get(p.agent_key) ?? 0;
                return (
                  <li key={p.agent_key} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          p.is_active ? "bg-emerald-600 dark:bg-emerald-400" : "bg-muted-foreground/40",
                        )}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{meta.displayName}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          v{p.version} · {p.allowed_tools.length} tool ·{" "}
                          {p.requires_admin_portal ? "Portal Staf" : p.allow_mobile ? "Web+Mobile" : "Web"}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {runCount} run
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-border/60 pt-4 text-center">
            <Link
              to="/as/ai/knowledge"
              className="rounded-xl border border-border/60 bg-background p-2.5 transition-colors hover:bg-muted/60"
            >
              <Database className="mx-auto size-4 text-muted-foreground" aria-hidden="true" />
              <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                {knowledgeStats.activeDocuments}
              </p>
              <p className="text-[11px] text-muted-foreground">Dok RAG</p>
            </Link>
            <Link
              to="/as/ai/approvals"
              className="rounded-xl border border-border/60 bg-background p-2.5 transition-colors hover:bg-muted/60"
            >
              <CheckSquare className="mx-auto size-4 text-muted-foreground" aria-hidden="true" />
              <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                {pendingProposalsCount}
              </p>
              <p className="text-[11px] text-muted-foreground">Approval</p>
            </Link>
            <Link
              to="/as/ai/mobile"
              className="rounded-xl border border-border/60 bg-background p-2.5 transition-colors hover:bg-muted/60"
            >
              <Smartphone className="mx-auto size-4 text-muted-foreground" aria-hidden="true" />
              <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                v{snapshot.mobileReleaseConfig.latestVersion}
              </p>
              <p className="text-[11px] text-muted-foreground">Teras App</p>
            </Link>
          </div>
        </div>
      </section>

      {/* Apple iOS Surface Controls Matrix */}
      <section
        aria-labelledby="surface-matrix-heading"
        className="rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="surface-matrix-heading" className="font-display text-base font-semibold tracking-[-0.02em]">
              Sakelar Permukaan Lintas Platform
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Perubahan tersinkron otomatis dalam 10 detik ke Website Ebrystore dan Mobile API Teras Sosial.
            </p>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            {recentRuns.length} run tersimpan · sumber {snapshot.source}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              { key: "webEnabled", label: "Website Ebrystore", sub: "Storefront & buyer", value: snapshot.webEnabled },
              { key: "mobileEnabled", label: "Teras Sosial App", sub: "Path A & Path B", value: snapshot.mobileEnabled },
              { key: "guestEnabled", label: "Guest Katalog", sub: "Berlapis Turnstile", value: snapshot.guestEnabled },
              { key: "sellerCopilotEnabled", label: "Seller Copilot", sub: "Toko aktif saja", value: snapshot.sellerCopilotEnabled },
              { key: "adminAnalystEnabled", label: "Admin & SOC AI", sub: "Portal staf", value: snapshot.adminAnalystEnabled },
            ] as const
          ).map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-2xl border border-border/65 bg-background p-3.5"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{item.label}</p>
                <p className="truncate text-[11px] text-muted-foreground">{item.sub}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={item.value}
                aria-label={`Ubah status ${item.label}`}
                disabled={!canKillSwitch || switchMut.isPending || migrationPending}
                onClick={() => applySurfaceToggle({ [item.key]: !item.value })}
                className={cn(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50",
                  item.value ? "border-primary bg-primary" : "border-input bg-muted",
                )}
              >
                <span
                  className={cn(
                    "inline-block size-5 rounded-full bg-background shadow-xs transition-transform",
                    item.value ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Spotlight Quick Ask Bar -> Instant Read-Only Test or Handoff to Full AI Chat */}
      <section
        aria-labelledby="quick-ask-heading"
        className="rounded-[22px] border border-border/65 bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="quick-ask-heading" className="font-display text-base font-semibold tracking-[-0.02em]">
              Quick Ask Analis (Read-Only + RAG + DLP)
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tanyakan ringkasan cepat dari sini atau buka ruang percakapan multi-turn lengkap di AI Chat.
            </p>
          </div>
          <Link
            to="/as/ai/chat"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border/70 bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Activity className="size-3.5 text-primary" aria-hidden="true" />
            Buka AI Chat Penuh
          </Link>
        </div>

        <form
          ref={quickFormRef}
          method="POST"
          onSubmit={handleQuickSubmit}
          className="mt-4 rounded-2xl border border-input bg-background p-3 focus-within:border-primary/60"
        >
          <label htmlFor={quickPromptId} className="sr-only">
            Pertanyaan cepat untuk analis AI
          </label>
          <textarea
            id={quickPromptId}
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            onKeyDown={handleQuickKeyDown}
            maxLength={2000}
            placeholder="Contoh: Ringkas aturan rekber Ebrystore dan cara menjaga keamanan transaksi di chat toko... (Enter kirim)"
            className="block h-auto min-h-[2.4lh] max-h-[8lh] w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground [field-sizing:content] focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              {quickStatus || "Input dan output otomatis dipindai guardrails & DLP scrubber."}
            </p>
            <Button
              type="submit"
              disabled={sandboxMut.isPending || quickPrompt.trim().length < 3}
              className="min-h-10 gap-2 rounded-full px-4 active:scale-[0.98]"
            >
              {sandboxMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              Jalankan
            </Button>
          </div>
        </form>

        {quickResult ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-border/65 bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-xs text-muted-foreground">
              <span className="font-mono">
                <strong className="text-foreground">{quickResult.modelUsed}</strong> ·{" "}
                {formatCompactTokens(quickResult.promptTokens + quickResult.completionTokens)} tok ·{" "}
                {formatMicroUsdToUsd(quickResult.costMicrousd)}
              </span>
              <span className="font-mono">{quickResult.durationMs} ms</span>
            </div>
            <AiMarkdown content={quickResult.content} />
          </div>
        ) : null}
      </section>

      <AiConfirmDialog
        open={pendingKillSwitch !== null}
        title={
          pendingKillSwitch
            ? "Aktifkan Kill-Switch Darurat AI?"
            : "Nonaktifkan Kill-Switch dan Hidupkan Sistem AI?"
        }
        description={
          pendingKillSwitch
            ? "Seluruh inferensi AI di Website Ebrystore, Aplikasi Teras Sosial, Scale Produk, dan Security SOC akan segera dihentikan."
            : "Inferensi AI akan aktif kembali sesuai sakelar permukaan dan plafon biaya harian yang berlaku."
        }
        confirmLabel={pendingKillSwitch ? "Ya, Matikan Semua AI" : "Ya, Aktifkan AI"}
        destructive={Boolean(pendingKillSwitch)}
        busy={switchMut.isPending}
        onConfirm={() => {
          if (pendingKillSwitch !== null) {
            applySurfaceToggle({ killSwitch: pendingKillSwitch });
          }
          setPendingKillSwitch(null);
        }}
        onClose={() => setPendingKillSwitch(null)}
      />
    </div>
  );
}
