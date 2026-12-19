import { useEffect, useId, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, PlugZap, Save } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import { AiStateBanner, AiStatusBadge } from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import { formatMicroUsdToIdr, formatMicroUsdToUsd } from "@/lib/ai-nav";
import {
  getAiControlPlaneOverview,
  saveAiProviderAndBudgetConfig,
  testAiSystemRouterConnection,
} from "@/lib/ai-system.functions";

export const Route = createFileRoute("/as/ai/budget")({
  component: AiBudgetPage,
});

function AiBudgetPage() {
  const queryClient = useQueryClient();
  const canManage = useCan("ai.budget.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const saveConfig = useServerFn(saveAiProviderAndBudgetConfig);
  const testRouter = useServerFn(testAiSystemRouterConnection);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState("gpt-4.1-mini");
  const [fallbackModelsText, setFallbackModelsText] = useState("gemini-2.5-flash");
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState("5");
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState("100");
  const [userTokens, setUserTokens] = useState("30000");
  const [storeTokens, setStoreTokens] = useState("100000");
  const [guestTokens, setGuestTokens] = useState("6000");
  const [statusMsg, setStatusMsg] = useState("");

  const baseId = useId();
  const keyId = useId();
  const modelId = useId();
  const fallbackId = useId();

  useEffect(() => {
    if (!overviewQ.data || overviewQ.data.forbidden) return;
    const s = overviewQ.data.snapshot;
    setBaseUrl(s.baseUrl);
    setDefaultModel(s.defaultModel);
    setFallbackModelsText(s.fallbackModels.join(", "));
    setDailyBudgetUsd(String(s.dailyGlobalBudgetMicrousd / 1_000_000));
    setMonthlyBudgetUsd(String(s.monthlyGlobalBudgetMicrousd / 1_000_000));
    setUserTokens(String(s.defaultUserDailyTokens));
    setStoreTokens(String(s.defaultStoreDailyTokens));
    setGuestTokens(String(s.guestIpDailyTokens));
  }, [overviewQ.data]);

  const saveMut = useMutation({
    mutationFn: () => {
      const fallbacks = fallbackModelsText
        .split(/[\n,]+/)
        .map((m) => m.trim())
        .filter(Boolean)
        .slice(0, 5);
      return saveConfig({
        data: {
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          defaultModel: defaultModel.trim(),
          fallbackModels: fallbacks,
          dailyGlobalBudgetMicrousd: Math.max(0, Math.round(Number(dailyBudgetUsd || 0) * 1_000_000)),
          monthlyGlobalBudgetMicrousd: Math.max(0, Math.round(Number(monthlyBudgetUsd || 0) * 1_000_000)),
          defaultUserDailyTokens: Math.max(1_000, Math.round(Number(userTokens || 30_000))),
          defaultStoreDailyTokens: Math.max(1_000, Math.round(Number(storeTokens || 100_000))),
          guestIpDailyTokens: Math.max(500, Math.round(Number(guestTokens || 6_000))),
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        setStatusMsg(res.error);
        toast.error(res.error);
        return;
      }
      setApiKey("");
      setStatusMsg(`Konfigurasi 9Router (${res.baseUrl}) dan plafon budget berhasil disimpan.`);
      toast.success("Konfigurasi 9Router dan budget AI tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => {
      setStatusMsg("Gagal menyimpan konfigurasi provider dan budget.");
      toast.error("Gagal menyimpan konfigurasi provider dan budget.");
    },
  });

  const testMut = useMutation({
    mutationFn: () =>
      testRouter({
        data: {
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setStatusMsg(res.error);
        toast.error(res.error);
        return;
      }
      setStatusMsg(`Koneksi 9Router berhasil (${res.totalModels} model tersedia di ${res.baseUrl}).`);
      toast.success(`9Router merespons sehat (${res.totalModels} model).`);
    },
    onError: () => toast.error("Uji koneksi 9Router gagal."),
  });

  if (overviewQ.isPending) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat pengaturan 9Router dan plafon biaya"
        detail="Membaca konfigurasi terenkripsi dan realisasi biaya harian/bulanan."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Pengaturan budget AI gagal dimuat"
        detail="Coba muat ulang halaman."
      />
    );
  }

  const { snapshot } = overviewQ.data;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setStatusMsg("Memvalidasi anti-SSRF dan menyimpan konfigurasi...");
    saveMut.mutate();
  }

  return (
    <form method="POST" onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">9Router Gateway &amp; Plafon Biaya</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            API Key dienkripsi AES-256-GCM di skema ai_private (nol akses PostgREST) dan dibagi aman antara Web dan Mobile API.
          </p>
        </div>
        <AiStatusBadge
          tone={snapshot.hasApiKey ? "ok" : "warn"}
          label={snapshot.maskedApiKey ? `Key aktif: ${snapshot.maskedApiKey}` : "Belum ada API Key"}
        />
      </div>

      <section className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canManage || saveMut.isPending} className="space-y-4">
          <legend className="text-sm font-semibold">Koneksi Upstream 9Router (Anti-SSRF HTTPS Port 443)</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={baseId} className="text-sm font-medium">
                Base URL 9Router
              </label>
              <input
                id={baseId}
                type="url"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={keyId} className="text-sm font-medium">
                Rotasi API Key Baru (kosongkan bila tetap memakai kunci tersimpan)
              </label>
              <input
                id={keyId}
                type="password"
                autoComplete="new-password"
                placeholder={snapshot.maskedApiKey ?? "Masukkan API Key 9Router"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={modelId} className="text-sm font-medium">
                Model Utama Chat &amp; Agent
              </label>
              <input
                id={modelId}
                type="text"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={fallbackId} className="text-sm font-medium">
                Model Fallback (pisahkan dengan koma, maks 5)
              </label>
              <input
                id={fallbackId}
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={fallbackModelsText}
                onChange={(e) => setFallbackModelsText(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 font-mono text-sm"
              />
            </div>
          </div>
        </fieldset>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canManage || saveMut.isPending} className="space-y-4">
          <legend className="text-sm font-semibold">Plafon Keras Biaya USD &amp; Kuota Token Harian</legend>
          <p className="text-xs text-muted-foreground">
            Realisasi saat ini: Hari ini {formatMicroUsdToUsd(snapshot.todayGlobalCostMicrousd)} ({formatMicroUsdToIdr(snapshot.todayGlobalCostMicrousd)}) · Bulan ini {formatMicroUsdToUsd(snapshot.monthGlobalCostMicrousd)} ({formatMicroUsdToIdr(snapshot.monthGlobalCostMicrousd)}).
          </p>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="budget-day" className="text-xs font-medium text-muted-foreground">
                Plafon Harian (USD)
              </label>
              <input
                id="budget-day"
                type="number"
                step="0.5"
                min={0}
                max={500}
                value={dailyBudgetUsd}
                onChange={(e) => setDailyBudgetUsd(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="budget-month" className="text-xs font-medium text-muted-foreground">
                Plafon Bulanan (USD)
              </label>
              <input
                id="budget-month"
                type="number"
                step="1"
                min={0}
                max={5000}
                value={monthlyBudgetUsd}
                onChange={(e) => setMonthlyBudgetUsd(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tok-user" className="text-xs font-medium text-muted-foreground">
                Token / User / Hari
              </label>
              <input
                id="tok-user"
                type="number"
                min={1000}
                max={2000000}
                value={userTokens}
                onChange={(e) => setUserTokens(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tok-store" className="text-xs font-medium text-muted-foreground">
                Token / Toko / Hari
              </label>
              <input
                id="tok-store"
                type="number"
                min={1000}
                max={5000000}
                value={storeTokens}
                onChange={(e) => setStoreTokens(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tok-guest" className="text-xs font-medium text-muted-foreground">
                Token / Guest IP / Hari
              </label>
              <input
                id="tok-guest"
                type="number"
                min={500}
                max={100000}
                value={guestTokens}
                onChange={(e) => setGuestTokens(e.target.value)}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
              />
            </div>
          </div>
        </fieldset>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {statusMsg}
        </p>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={testMut.isPending}
              onClick={() => testMut.mutate()}
              className="min-h-11 gap-2"
            >
              {testMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <PlugZap className="size-4" aria-hidden="true" />
              )}
              Uji Koneksi 9Router (/models)
            </Button>
            <Button type="submit" disabled={saveMut.isPending} className="min-h-11 gap-2">
              {saveMut.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              Simpan Provider &amp; Plafon
            </Button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">Hanya Super Admin (ai.budget.manage) yang dapat menyimpan.</span>
        )}
      </div>
    </form>
  );
}
