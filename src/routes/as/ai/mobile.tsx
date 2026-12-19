import { useEffect, useId, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Save } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useCan } from "@/components/admin/admin-ui";
import { AiStateBanner, AiStatusBadge } from "@/components/ai-system/ai-portal-ui";
import { Button } from "@/components/ui/button";
import {
  getAiControlPlaneOverview,
  saveAiMobilePropagationConfig,
} from "@/lib/ai-system.functions";
import type {
  MobileAiFlags,
  MobilePathAFlags,
  MobileReleaseConfig,
} from "@/lib/ai-system.server";

export const Route = createFileRoute("/as/ai/mobile")({
  component: AiMobilePropagationPage,
});

function AiMobilePropagationPage() {
  const queryClient = useQueryClient();
  const canManage = useCan("ai.agents.manage");
  const fetchOverview = useServerFn(getAiControlPlaneOverview);
  const saveMobile = useServerFn(saveAiMobilePropagationConfig);

  const overviewQ = useQuery({
    queryKey: ["ai-control-plane-overview"],
    queryFn: () => fetchOverview({}),
    staleTime: 15_000,
  });

  const [pathA, setPathA] = useState<MobilePathAFlags | null>(null);
  const [pathB, setPathB] = useState<MobileAiFlags | null>(null);
  const [release, setRelease] = useState<MobileReleaseConfig | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const latestId = useId();
  const minId = useId();
  const urlId = useId();

  useEffect(() => {
    if (!overviewQ.data || overviewQ.data.forbidden) return;
    setPathA(overviewQ.data.snapshot.mobilePathAFlags);
    setPathB(overviewQ.data.snapshot.mobileAiFlags);
    setRelease(overviewQ.data.snapshot.mobileReleaseConfig);
  }, [overviewQ.data]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveMobile({
        data: {
          mobilePathAFlags: pathA!,
          mobileAiFlags: pathB!,
          mobileReleaseConfig: release!,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setStatusMsg(res.error);
        toast.error(res.error);
        return;
      }
      setStatusMsg("Konfigurasi propagasi Teras Sosial tersimpan dan tersinkron ke Mobile API (TTL 10 detik).");
      toast.success("Konfigurasi propagasi Aplikasi Teras Sosial tersimpan.");
      void queryClient.invalidateQueries({ queryKey: ["ai-control-plane-overview"] });
    },
    onError: () => {
      setStatusMsg("Gagal menyimpan konfigurasi propagasi mobile.");
      toast.error("Gagal menyimpan konfigurasi propagasi mobile.");
    },
  });

  if (overviewQ.isPending || !pathA || !pathB || !release) {
    return (
      <AiStateBanner
        tone="loading"
        title="Memuat kendali propagasi Aplikasi Teras Sosial"
        detail="Membaca flag Path A (v1.4.2 instan), flag Path B (v1.5+), dan konfigurasi rilis APK."
      />
    );
  }

  if (overviewQ.error || !overviewQ.data || overviewQ.data.forbidden) {
    return (
      <AiStateBanner
        tone="error"
        title="Konfigurasi propagasi mobile gagal dimuat"
        detail="Coba muat ulang halaman atau periksa izin ai.dashboard.view."
      />
    );
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setStatusMsg("Menyimpan perubahan ke ai_private.provider_config...");
    saveMut.mutate();
  }

  return (
    <form method="POST" onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Propagasi Aplikasi Teras Sosial</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Atur bagaimana sistem AI memengaruhi APK Android v1.4.2 secara langsung (Path A) dan fitur native v1.5+ (Path B).
          </p>
        </div>
        <AiStatusBadge
          tone={overviewQ.data.snapshot.mobileEnabled ? "ok" : "warn"}
          label={overviewQ.data.snapshot.mobileEnabled ? "Kanal Mobile Aktif" : "Kanal Mobile Dijeda"}
        />
      </div>

      <section className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canManage || saveMut.isPending}>
          <legend className="text-sm font-semibold">
            Path A: Dampak Langsung ke APK v1.4.2 (Zero-APK-Update, TTL 0-15 Detik)
          </legend>
          <p className="mt-1 text-xs text-muted-foreground">
            Berjalan 100% di sisi server pada api.ebrystore.my.id tanpa memerlukan pengguna mengunduh ulang APK.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(
              [
                {
                  key: "ftsSearchUpgrade",
                  title: "Pencarian Hybrid FTS + Trigram",
                  desc: "Upgrade GET /v1/catalog/search & /products?q= dari ILIKE ke search_products_fts (biaya token Rp0).",
                },
                {
                  key: "smartFeedRanking",
                  title: "Ranking Cerdas Feed for_you",
                  desc: "Prioritaskan utas berkualitas & relevansi interaksi tanpa mengubah kontrak TerasPostDTO.",
                },
                {
                  key: "chatAntiScamSystemPill",
                  title: "Peringatan Anti-Scam Chat (is_system)",
                  desc: "Menyisipkan pill sistem peringatan rekber yang sudah dirender native di ChatComponents v1.4.2.",
                },
                {
                  key: "dynamicModerationSync",
                  title: "Sinkronisasi Moderasi & Anti-Spam",
                  desc: "Dorong domain/kata berisiko langsung ke social_moderation_rules (TTL 10 detik).",
                },
                {
                  key: "aiEnrichedCatalog",
                  title: "Katalog & Cover AI Teroptimasi",
                  desc: "Menampilkan deskripsi, catatan penggunaan, dan cover WebP AI di storefront Android.",
                },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex min-h-14 cursor-pointer items-start justify-between gap-3 rounded-lg border border-border p-3.5 hover:bg-muted/40"
              >
                <div>
                  <span className="block text-sm font-medium">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{item.desc}</span>
                </div>
                <input
                  type="checkbox"
                  checked={pathA[item.key]}
                  onChange={(e) => setPathA((prev) => (prev ? { ...prev, [item.key]: e.target.checked } : prev))}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canManage || saveMut.isPending}>
          <legend className="text-sm font-semibold">
            Path B: Feature Flags Native Mobile AI v1.5+ (`AppRuntimeConfigDTO.aiFlags`)
          </legend>
          <p className="mt-1 text-xs text-muted-foreground">
            Dikirim lewat GET /v1/app/config untuk menyalakan atau menyembunyikan tombol AI interaktif di Teras Sosial v1.5+ tanpa rilis ulang APK.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {(
              [
                { key: "enabled", label: "Master Switch Mobile AI v1.5+" },
                { key: "chatSmartReply", label: "P1: Chat Smart Reply" },
                { key: "sellerCopilot", label: "P2: Seller Listing Copilot" },
                { key: "sellerCoverGen", label: "P2: Seller Cover Generator" },
                { key: "threadPolisher", label: "P3: Teras Thread Polisher" },
                { key: "omniSearchAi", label: "P4: Omni-Search AI Concierge" },
                { key: "productQa", label: "P5: Tanya Cepat Produk/Jasa" },
                { key: "orderTroubleshooter", label: "P6: Asisten Kendala Pesanan" },
                { key: "voiceTranscription", label: "P7: Transkrip Voice Server-Side" },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border border-border px-3.5 py-2.5 text-sm hover:bg-muted/40"
              >
                <span className="font-medium">{item.label}</span>
                <input
                  type="checkbox"
                  checked={pathB[item.key]}
                  onChange={(e) => setPathB((prev) => (prev ? { ...prev, [item.key]: e.target.checked } : prev))}
                  className="size-4 shrink-0 accent-primary"
                />
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <fieldset disabled={!canManage || saveMut.isPending} className="space-y-4">
          <legend className="text-sm font-semibold">
            Remote Konfigurasi Banner Pembaruan APK (`GET /v1/app/config`)
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={latestId} className="text-sm font-medium">
                Versi APK Terbaru
              </label>
              <input
                id={latestId}
                name="latestVersion"
                type="text"
                required
                pattern="\d+\.\d+\.\d+"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={release.latestVersion}
                onChange={(e) => setRelease((prev) => (prev ? { ...prev, latestVersion: e.target.value } : prev))}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={minId} className="text-sm font-medium">
                Versi Minimum Wajib
              </label>
              <input
                id={minId}
                name="minVersion"
                type="text"
                required
                pattern="\d+\.\d+\.\d+"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={release.minVersion}
                onChange={(e) => setRelease((prev) => (prev ? { ...prev, minVersion: e.target.value } : prev))}
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={urlId} className="text-sm font-medium">
              URL Unduhan APK Resmi
            </label>
            <input
              id={urlId}
              name="apkDownloadUrl"
              type="url"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={release.apkDownloadUrl}
              onChange={(e) => setRelease((prev) => (prev ? { ...prev, apkDownloadUrl: e.target.value } : prev))}
              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm font-mono"
            />
            <span className="text-xs text-muted-foreground">
              Wajib menggunakan origin resmi https://app.ebrystore.my.id/downloads/*.apk.
            </span>
          </div>
        </fieldset>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {statusMsg}
        </p>
        {canManage ? (
          <Button type="submit" disabled={saveMut.isPending} className="min-h-11 gap-2">
            {saveMut.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            Simpan Konfigurasi Mobile AI
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Mode baca saja (butuh izin ai.agents.manage).</span>
        )}
      </div>
    </form>
  );
}
