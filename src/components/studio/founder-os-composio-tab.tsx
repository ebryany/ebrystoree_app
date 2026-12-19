import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudioStatusBadge } from "@/components/studio/studio-ui";
import {
  createFounderComposioConnectLink,
  saveFounderComposioConfig,
} from "@/lib/promo-founder-os.functions";
import { COMPOSIO_TOOLKIT_CATALOG } from "@/lib/studio-composio.shared";
import { safeExternalHref } from "@/lib/utils";

type ComposioOverview = {
  configured: boolean;
  source: "db" | "env" | "none";
  keyMode?: "consumer_mcp" | "project_v3";
  keyMasked: string | null;
  entityId: string;
  authConfigIds: Record<string, string>;
  accounts: Array<{ id: string; toolkitSlug: string; status: string; updatedAt: string | null }>;
  authConfigs: Array<{ id: string; toolkitSlug: string; name: string; authScheme: string }>;
  apiError?: string;
};

export function FounderOsComposioTab({ composio }: { composio: ComposioOverview }) {
  const qc = useQueryClient();
  const saveCfgFn = useServerFn(saveFounderComposioConfig);
  const connectFn = useServerFn(createFounderComposioConnectLink);

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [entityId, setEntityId] = useState(composio.entityId || "ebrystore_founder");
  const [authOverrides, setAuthOverrides] = useState<Record<string, string>>(composio.authConfigIds ?? {});
  const [connectingSlug, setConnectingSlug] = useState<string | null>(null);

  const saveMut = useMutation({
    mutationFn: (opts?: { clearApiKey?: boolean }) =>
      saveCfgFn({
        data: {
          apiKey: opts?.clearApiKey ? null : apiKeyInput.trim() || undefined,
          clearApiKey: opts?.clearApiKey,
          entityId: entityId.trim(),
          authConfigIds: authOverrides,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Konfigurasi Composio Vault tersimpan terenkripsi.");
      setApiKeyInput("");
      void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
    },
    onError: () => toast.error("Gagal menyimpan konfigurasi Composio."),
  });

  const connectMut = useMutation({
    mutationFn: async (slug: string) => {
      setConnectingSlug(slug);
      const callbackUrl =
        typeof window !== "undefined" && window.location.protocol === "https:"
          ? `${window.location.origin}/see/studio/composio`
          : null;
      return connectFn({
        data: {
          toolkitSlug: slug,
          authConfigId: authOverrides[slug]?.trim() || null,
          callbackUrl,
        },
      });
    },
    onSuccess: (res) => {
      setConnectingSlug(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const safe = safeExternalHref(res.redirectUrl);
      if (safe) {
        window.open(safe, "_blank", "noopener,noreferrer");
        toast.success("Tautan OAuth Composio dibuka di tab baru. Setelah selesai login, klik Sinkronkan Status.");
      }
    },
    onError: () => {
      setConnectingSlug(null);
      toast.error("Gagal membuat Connect Link Composio.");
    },
  });

  const accountBySlug = new Map<string, { id: string; status: string }>();
  for (const acc of composio.accounts) {
    const prev = accountBySlug.get(acc.toolkitSlug);
    if (!prev || acc.status === "ACTIVE") {
      accountBySlug.set(acc.toolkitSlug, { id: acc.id, status: acc.status });
    }
  }

  const autoAuthConfigBySlug = new Map<string, string>();
  for (const ac of composio.authConfigs) {
    if (!autoAuthConfigBySlug.has(ac.toolkitSlug)) {
      autoAuthConfigBySlug.set(ac.toolkitSlug, ac.id);
    }
  }

  return (
    <div className="space-y-6">
      {/* 1. Encrypted Composio API Key Vault */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-foreground">
                Composio API Vault (Terenkripsi AES-256-GCM)
              </h2>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Mendukung otomatis <strong>Consumer Key (<code>ck_...</code>)</strong> maupun <strong>Project Key (<code>ak_...</code>)</strong> dari{" "}
              <a
                href="https://app.composio.dev/settings"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                app.composio.dev/settings
              </a>{" "}
              untuk OAuth 1-klik Gmail, Google Drive, Sheets, Calendar, Notion, LinkedIn, Instagram, dan X.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StudioStatusBadge
              label={
                composio.configured
                  ? `Terhubung (${composio.keyMasked ?? "OK"} · ${composio.keyMode === "consumer_mcp" ? "Consumer MCP" : "REST v3"})`
                  : "Belum Dikonfigurasi"
              }
              tone={composio.configured ? "success" : "warning"}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void qc.invalidateQueries({ queryKey: ["founder-os-overview"] })}
              className="gap-1.5"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Sinkronkan Status
            </Button>
          </div>
        </div>

        {composio.apiError ? (
          <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            Status API Composio: {composio.apiError}
          </div>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate({});
          }}
          className="mt-4 grid gap-3 sm:grid-cols-12"
        >
          <div className="sm:col-span-5">
            <label htmlFor="composio-api-key" className="block text-xs font-medium text-foreground">
              Composio API Key (ck_ atau ak_)
            </label>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Kosongkan bila hanya ingin mengganti Entity ID. Key terenkripsi AES-256-GCM dan tidak dikirim balik ke browser.
            </p>
            <Input
              id="composio-api-key"
              type="password"
              autoComplete="off"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={composio.configured ? "Tersimpan aman (isi untuk rotasi key)" : "Tempel ck_... atau ak_..."}
              className="mt-1 h-9 text-xs"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="composio-entity-id" className="block text-xs font-medium text-foreground">
              Composio User / Entity ID
            </label>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              ID ruang kerja Founder di Composio (default: ebrystore_founder).
            </p>
            <Input
              id="composio-entity-id"
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
              required
              pattern="[a-zA-Z0-9._-]{3,80}"
              className="mt-1 h-9 text-xs font-mono"
            />
          </div>

          <div className="flex items-end gap-2 sm:col-span-3">
            <Button type="submit" size="sm" disabled={saveMut.isPending} className="h-9 flex-1 gap-1.5">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Simpan Vault
            </Button>
            {composio.source === "db" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate({ clearApiKey: true })}
                aria-label="Hapus API Key tersimpan"
                className="h-9 px-2.5 text-destructive hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      {/* 2. Grid 8 Toolkit OAuth Composio */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Koneksi OAuth Aplikasi (Composio v3 Connect Links)
            </h2>
            <p className="text-xs text-muted-foreground">
              Klik Hubungkan untuk login langsung ke akun Google / Sosial Media Anda melalui halaman OAuth resmi Composio.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {composio.accounts.filter((a) => a.status === "ACTIVE").length} / {COMPOSIO_TOOLKIT_CATALOG.length} aktif
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COMPOSIO_TOOLKIT_CATALOG.map((tk) => {
            const conn = accountBySlug.get(tk.slug);
            const isActive = conn?.status === "ACTIVE";
            const detectedAuthId = autoAuthConfigBySlug.get(tk.slug) ?? "";
            return (
              <article key={tk.slug} className="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-foreground">{tk.label}</h3>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{tk.category}</p>
                    </div>
                    <StudioStatusBadge
                      label={isActive ? "Aktif" : conn ? conn.status : "Belum Terhubung"}
                      tone={isActive ? "success" : conn ? "warning" : "neutral"}
                    />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{tk.description}</p>

                  {composio.keyMode === "project_v3" ? (
                    <div className="mt-3">
                      <label
                        htmlFor={`auth-cfg-${tk.slug}`}
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Auth Config ID {detectedAuthId ? "(otomatis terdeteksi)" : "(opsional)"}
                      </label>
                      <Input
                        id={`auth-cfg-${tk.slug}`}
                        value={authOverrides[tk.slug] ?? ""}
                        onChange={(e) =>
                          setAuthOverrides((prev) => ({ ...prev, [tk.slug]: e.target.value }))
                        }
                        placeholder={detectedAuthId || "ac_... (otomatis dari project)"}
                        className="mt-1 h-8 font-mono text-[11px]"
                      />
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-border pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant={isActive ? "outline" : "default"}
                    disabled={!composio.configured || connectingSlug === tk.slug}
                    onClick={() => connectMut.mutate(tk.slug)}
                    className="h-8 flex-1 gap-1.5 text-xs"
                  >
                    {isActive ? (
                      <>
                        <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
                        Hubungkan Ulang
                      </>
                    ) : (
                      <>
                        <Link2 className="size-3.5" aria-hidden="true" />
                        {connectingSlug === tk.slug ? "Membuka..." : "Hubungkan"}
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </>
                    )}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
