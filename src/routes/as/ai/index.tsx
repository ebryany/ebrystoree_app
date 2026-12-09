import { useId, useState, type FormEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Power, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import {
  AiConfirmDialog,
  AiStateBanner,
  AiStatusBadge,
} from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import { formatCompactTokens, formatMicroUsdToIdr, formatMicroUsdToUsd } from "@/lib/ai-nav";
import {
  getAiControlPlaneOverview,
  runAiAdminSandboxPrompt,
  updateAiSurfaceSwitches,
} from "@/lib/ai-system.functions";

export const Route = createFileRoute("/as/ai/")({
  component: AiCommandCenterPage,
});

function AiCommandCenterPage() {
  const queryClient = useQueryClient();
  const canKillSwitch = useCan("ai.killswitch.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const saveSwitches = useServerFn(updateAiSurfaceSwitches);
  const runSandbox = useServerFn(runAiAdminSandboxPrompt);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [pendingKillSwitch, setPendingKillSwitch] = useState<boolean | null>(null);
  const [sandboxPrompt, setSandboxPrompt] = useState("");
  const [sandboxTouched, setSandboxTouched] = useState(false);
  const [sandboxStatus, setSandboxStatus] = useState<string>("");
  const [sandboxResult, setSandboxResult] = useState<{
    content: string;
    modelUsed: string;
    promptTokens: number;
    completionTokens: number;
    costMicrousd: number;
    durationMs: number;
    citations: Array<{ title: string; path: string; sourceType: string }>;
  } | null>(null);

  const promptId = useId();
  const promptHelpId = useId();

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
        setSandboxStatus(res.error);
        toast.error(res.error);
        return;
      }
      setSandboxResult(res);
      setSandboxStatus(`Respons diterima dari ${res.modelUsed} dalam ${res.durationMs} ms.`);
    },
    onError: () => {
      setSandboxStatus("Permintaan sandbox gagal diproses.");
      toast.error("Permintaan sandbox gagal diproses.");
    },
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat status AI Control Plane"
        detail="Mengambil snapshot 9Router, plafon budget, agen aktif, dan antrian persetujuan."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Data Control Plane AI belum dapat dimuat"
        detail="Periksa izin ai.dashboard.view pada akun Anda lalu coba muat ulang."
        action={
          <Button type="button" variant="outline" onClick={() => void overviewQ.refetch()} className="min-h-11">
            Muat ulang
          </Button>
        }
      />
    );
  }

  const { snapshot, migrationPending, proposals, policies, knowledgeStats } = overviewQ.data;
  const pendingProposalsCount = proposals.filter((p) => p.status === "pending").length;
  const activeAgentsCount = policies.filter((p) => p.is_active).length;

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

  const promptInvalid = sandboxTouched && sandboxPrompt.trim().length < 3;

  function handleSandboxSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSandboxTouched(true);
    const clean = sandboxPrompt.trim();
    if (clean.length < 3) return;
    setSandboxStatus("Menjalankan analis read-only melalui 9Router...");
    sandboxMut.mutate(clean);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Command Center AI</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Kendali terpusat untuk Website Ebrystore dan Aplikasi Android Teras Sosial.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void overviewQ.refetch()}
            disabled={overviewQ.isFetching}
            className="min-h-11 gap-2"
          >
            <RefreshCw className={`size-4 ${overviewQ.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
            Segarkan
          </Button>
          {canKillSwitch ? (
            <Button
              type="button"
              variant={snapshot.killSwitch ? "default" : "destructive"}
              disabled={switchMut.isPending || migrationPending}
              onClick={() => setPendingKillSwitch(!snapshot.killSwitch)}
              className="min-h-11 gap-2"
            >
              <Power className="size-4" aria-hidden="true" />
              {snapshot.killSwitch ? "Aktifkan Kembali Sistem AI" : "Aktifkan Kill-Switch Darurat"}
            </Button>
          ) : null}
        </div>
      </div>

      {migrationPending ? (
        <AiStateBanner
          tone="warn"
          title="Migrasi SQL AI Fase 1 belum diterapkan pada database aktif"
          detail="Portal berjalan pada mode fallback baca. Terapkan migrasi 20261209120000_ai_system_crossplatform_foundation.sql untuk menyimpan konfigurasi, ledger budget, dan antrian persetujuan."
        />
      ) : null}

      <section aria-label="Status operasional aktual" className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Kesehatan Gateway 9Router &amp; Plafon Biaya</h2>
            <AiStatusBadge
              tone={snapshot.killSwitch ? "danger" : snapshot.hasApiKey ? "ok" : "warn"}
              label={
                snapshot.killSwitch
                  ? "Kill-Switch Aktif"
                  : snapshot.hasApiKey
                    ? "Siap Terhubung"
                    : "API Key Belum Diatur"
              }
            />
          </div>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Biaya Hari Ini / Plafon</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {formatMicroUsdToUsd(snapshot.todayGlobalCostMicrousd)} /{" "}
                {formatMicroUsdToUsd(snapshot.dailyGlobalBudgetMicrousd)}
              </dd>
              <p className="text-xs text-muted-foreground">
                Estimasi {formatMicroUsdToIdr(snapshot.todayGlobalCostMicrousd)}
              </p>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Biaya Bulan Ini / Plafon</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {formatMicroUsdToUsd(snapshot.monthGlobalCostMicrousd)} /{" "}
                {formatMicroUsdToUsd(snapshot.monthlyGlobalBudgetMicrousd)}
              </dd>
              <p className="text-xs text-muted-foreground">
                Estimasi {formatMicroUsdToIdr(snapshot.monthGlobalCostMicrousd)}
              </p>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Token Hari Ini &amp; Antrian VPS</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {formatCompactTokens(snapshot.todayGlobalTokens)} token
              </dd>
              <p className="text-xs text-muted-foreground">
                In-flight Web: {snapshot.activeWebInflight} / 12 slot
              </p>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            <span>
              Endpoint: <code className="font-mono text-foreground">{snapshot.baseUrl}</code> · Model utama:{" "}
              <code className="font-mono text-foreground">{snapshot.defaultModel}</code>
            </span>
            <Link to="/as/ai/budget" className="font-medium text-primary underline-offset-4 hover:underline">
              Kelola 9Router &amp; Budget
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-border bg-card p-5">
          <div>
            <h2 className="text-sm font-semibold">Ringkasan Antrian &amp; Korpus</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Proposal menunggu review</span>
                <Link to="/as/ai/approvals" className="font-semibold text-primary underline-offset-4 hover:underline">
                  {pendingProposalsCount} item
                </Link>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Persona agen aktif</span>
                <Link to="/as/ai/agents" className="font-semibold text-foreground hover:text-primary">
                  {activeAgentsCount} / {policies.length || 5}
                </Link>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Dokumen / Chunk RAG</span>
                <Link to="/as/ai/knowledge" className="font-semibold text-foreground hover:text-primary">
                  {knowledgeStats.activeDocuments} dok / {knowledgeStats.activeChunks} chunk
                </Link>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Versi Teras Sosial aktif</span>
                <Link to="/as/ai/mobile" className="font-semibold text-foreground hover:text-primary">
                  v{snapshot.mobileReleaseConfig.latestVersion}
                </Link>
              </li>
            </ul>
          </div>
          <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
            Sumber data: <code className="font-mono text-foreground">{snapshot.source}</code>
          </p>
        </div>
      </section>

      <section aria-label="Sakelar permukaan lintas platform" className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canKillSwitch || switchMut.isPending || migrationPending}>
          <legend className="text-sm font-semibold">Sakelar Permukaan Lintas Platform</legend>
          <p className="mt-1 text-xs text-muted-foreground">
            Mengatur apakah inferensi AI diizinkan pada tiap kanal. Perubahan tersinkron dalam 10 detik ke Web dan Mobile API.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(
              [
                { key: "webEnabled", label: "Website Ebrystore", value: snapshot.webEnabled },
                { key: "mobileEnabled", label: "Teras Sosial App", value: snapshot.mobileEnabled },
                { key: "guestEnabled", label: "Guest Web (Turnstile)", value: snapshot.guestEnabled },
                { key: "sellerCopilotEnabled", label: "Seller Copilot", value: snapshot.sellerCopilotEnabled },
                { key: "adminAnalystEnabled", label: "Admin Analyst", value: snapshot.adminAnalystEnabled },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5 text-sm hover:bg-muted/50"
              >
                <span className="font-medium">{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.value}
                  onChange={(e) => applySurfaceToggle({ [item.key]: e.target.checked })}
                  className="size-4 accent-primary"
                />
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section aria-labelledby="sandbox-heading" className="rounded-xl border border-border bg-card p-5">
        <h2 id="sandbox-heading" className="text-sm font-semibold">
          Sandbox Analis Internal (Read-Only + Guardrails + RAG)
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Uji respons agen <code className="font-mono text-foreground">admin_analyst</code> secara langsung dengan spotlighting UGC, DLP scrubber, dan pencarian korpus publik.
        </p>

        <form method="POST" onSubmit={handleSandboxSubmit} className="mt-4 space-y-3" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={promptId} className="text-sm font-medium">
              Pertanyaan uji untuk analis AI <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={promptId}
              name="prompt"
              rows={3}
              required
              minLength={3}
              maxLength={2000}
              value={sandboxPrompt}
              onChange={(e) => {
                setSandboxPrompt(e.target.value);
                if (sandboxTouched && e.target.value.trim().length >= 3) {
                  setSandboxTouched(false);
                }
              }}
              onBlur={() => setSandboxTouched(true)}
              aria-invalid={promptInvalid || undefined}
              aria-describedby={promptHelpId}
              placeholder="Contoh: Ringkas panduan rekber untuk pembeli baru berdasarkan artikel bantuan Ebrystore."
              className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            <span
              id={promptHelpId}
              className={`text-xs ${promptInvalid ? "text-destructive" : "text-muted-foreground"}`}
            >
              {promptInvalid
                ? "Masukkan minimal 3 karakter sebelum mengirim ke sandbox."
                : "Maksimal 2.000 karakter. Input dan output dipindai otomatis oleh DLP scrubber."}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              {sandboxStatus}
            </p>
            <Button type="submit" disabled={sandboxMut.isPending} className="min-h-11 gap-2">
              {sandboxMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              Jalankan Uji Analis
            </Button>
          </div>
        </form>

        {sandboxResult ? (
          <div className="mt-4 space-y-3 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Model: <strong className="text-foreground">{sandboxResult.modelUsed}</strong> ·{" "}
                {sandboxResult.promptTokens} in / {sandboxResult.completionTokens} out token ·{" "}
                {formatMicroUsdToUsd(sandboxResult.costMicrousd)}
              </span>
              <span>{sandboxResult.durationMs} ms</span>
            </div>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {sandboxResult.content}
            </div>
            {sandboxResult.citations.length > 0 ? (
              <div className="border-t border-border pt-2.5">
                <p className="text-xs font-medium text-muted-foreground">Sumber RAG terpakai:</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {sandboxResult.citations.map((c, idx) => (
                    <li
                      key={`${c.path}-${idx}`}
                      className="rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground"
                    >
                      {c.title} ({c.path})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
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
            ? "Seluruh inferensi AI di Website Ebrystore dan Aplikasi Teras Sosial akan segera dihentikan. Pencarian katalog otomatis kembali ke FTS gratis."
            : "Inferensi AI akan aktif kembali sesuai toggle permukaan dan plafon biaya harian yang berlaku."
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
