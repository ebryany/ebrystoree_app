import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  PlugZap,
  Save,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";

import { useCan } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatRupiah } from "@/lib/format";
import {
  clearSennpayyConfig,
  getSennpayyAdminStatus,
  saveSennpayyConfig,
  testSennpayyConnection,
} from "@/lib/sennpayy-admin.functions";
import { cn } from "@/lib/utils";

const PROVIDER_OPTIONS = [
  { value: "__default__", label: "Ikuti preferensi akun SennPayy (disarankan)" },
  { value: "manual", label: "QRIS SennPayy (manual)" },
  { value: "binderpay", label: "SennPayy Connect (binderpay)" },
] as const;

export function SennpayySettingsPanel() {
  const canManage = useCan("settings.manage");
  const qc = useQueryClient();
  const headingId = useId();
  const fetchStatus = useServerFn(getSennpayyAdminStatus);
  const saveFn = useServerFn(saveSennpayyConfig);
  const clearFn = useServerFn(clearSennpayyConfig);
  const testFn = useServerFn(testSennpayyConnection);

  const [formOpen, setFormOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [form, setForm] = useState({
    enabled: false,
    topupEnabled: true,
    apiKey: "",
    webhookSecret: "",
    baseUrl: "https://sennpayy.com/api/v1",
    provider: "__default__",
    feeBearer: "merchant" as "merchant" | "customer",
    projectId: "",
    expiryMinutes: 60,
    callbackUrl: "",
  });

  const { data, isPending, refetch } = useQuery({
    queryKey: ["sennpayy-admin-status"],
    queryFn: () => fetchStatus({}),
    staleTime: 15_000,
  });

  const status = data as
    | { forbidden: true }
    | {
        forbidden: false;
        ready: boolean;
        enabled: boolean;
        topupEnabled: boolean;
        source: "database" | "environment" | "none";
        hasDbConfig: boolean;
        hasEnvFallback: boolean;
        hasApiKey: boolean;
        apiKeyPreview: string | null;
        hasWebhookSecret: boolean;
        mode: "live" | "sandbox" | "unknown";
        baseUrl: string;
        provider: string;
        feeBearer: "merchant" | "customer";
        projectId: string;
        expiryMinutes: number;
        callbackUrl: string;
        recommendedCallbackUrl: string;
        recentEvents: {
          id: string;
          event_type: string;
          processing_status: string;
          amount: number | null;
          error: string | null;
          created_at: string;
          signature_valid: boolean;
        }[];
      }
    | undefined;

  useEffect(() => {
    if (!status || status.forbidden) return;
    setForm((prev) => ({
      ...prev,
      enabled: status.enabled,
      topupEnabled: status.topupEnabled,
      baseUrl: status.baseUrl || "https://sennpayy.com/api/v1",
      provider: status.provider ? status.provider : "__default__",
      feeBearer: status.feeBearer,
      projectId: status.projectId ?? "",
      expiryMinutes: status.expiryMinutes ?? 60,
      callbackUrl: status.callbackUrl || status.recommendedCallbackUrl,
    }));
  }, [status]);

  const saveMutation = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          enabled: form.enabled,
          topupEnabled: form.topupEnabled,
          apiKey: form.apiKey.trim() || undefined,
          webhookSecret: form.webhookSecret.trim() || undefined,
          baseUrl: form.baseUrl.trim() || undefined,
          provider: form.provider === "__default__" ? "" : form.provider,
          feeBearer: form.feeBearer,
          projectId: form.projectId.trim() || undefined,
          expiryMinutes: Number(form.expiryMinutes) || 60,
          callbackUrl: form.callbackUrl.trim() || undefined,
        },
      }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Konfigurasi SennPayy tersimpan.");
      setForm((prev) => ({ ...prev, apiKey: "", webhookSecret: "" }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["sennpayy-admin-status"] }),
        qc.invalidateQueries({ queryKey: ["website-settings"] }),
        qc.invalidateQueries({ queryKey: ["public-website-settings"] }),
      ]);
      void refetch();
    },
    onError: () => toast.error("Konfigurasi SennPayy gagal disimpan."),
  });

  const testMutation = useMutation({
    mutationFn: () => testFn({}),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message);
    },
    onError: () => toast.error("Uji koneksi SennPayy gagal dijalankan."),
  });

  const clearMutation = useMutation({
    mutationFn: () => clearFn({}),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setConfirmClear(false);
      setForm((prev) => ({ ...prev, apiKey: "", webhookSecret: "" }));
      toast.success("Konfigurasi SennPayy di database dihapus.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["sennpayy-admin-status"] }),
        qc.invalidateQueries({ queryKey: ["website-settings"] }),
        qc.invalidateQueries({ queryKey: ["public-website-settings"] }),
      ]);
      void refetch();
    },
    onError: () => toast.error("Konfigurasi SennPayy gagal dihapus."),
  });

  if (isPending) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Memeriksa konfigurasi SennPayy...
      </div>
    );
  }
  if (!status || status.forbidden) return null;

  const isActiveLive = status.ready && status.enabled && status.mode === "live";
  const isActiveSandbox = status.ready && status.enabled && status.mode === "sandbox";

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface text-primary">
            <CreditCard className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={headingId} className="text-sm font-semibold text-foreground">
                Payment Gateway SennPayy (API v1)
              </h3>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                  isActiveLive
                    ? "border-success/35 bg-success/12 text-success"
                    : isActiveSandbox
                      ? "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
                      : "border-border bg-muted text-muted-foreground",
                )}
              >
                {isActiveLive ? (
                  <>
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    Aktif · Produksi
                  </>
                ) : isActiveSandbox ? (
                  <>
                    <AlertTriangle className="size-3" aria-hidden="true" />
                    Aktif · Sandbox
                  </>
                ) : status.ready ? (
                  "Terkonfigurasi (nonaktif)"
                ) : (
                  "Belum dikonfigurasi"
                )}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Kelola API key, webhook signing secret (terenkripsi AES-256-GCM), layanan QRIS, dan
              kebijakan biaya langsung dari dashboard admin.
            </p>
          </div>
        </div>

        {canManage ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {status.ready ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-10 rounded-control"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate()}
              >
                {testMutation.isPending ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <PlugZap className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Uji koneksi
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={formOpen ? "secondary" : "default"}
              className="min-h-10 rounded-control"
              onClick={() => setFormOpen((open) => !open)}
            >
              {formOpen ? "Tutup form" : status.ready ? "Atur kredensial" : "Siapkan SennPayy"}
            </Button>
          </div>
        ) : null}
      </div>

      <dl className="grid gap-2.5 rounded-lg border border-border/80 bg-surface p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Sumber kredensial</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {status.source === "database"
              ? "Database (terenkripsi)"
              : status.source === "environment"
                ? "Environment server (.env)"
                : "Belum diset"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">API Key</dt>
          <dd className="mt-0.5 font-mono text-foreground">
            {status.apiKeyPreview ?? "Belum diisi"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Webhook Secret</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {status.hasWebhookSecret ? (
              <span className="inline-flex items-center gap-1 text-success">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Tersimpan
              </span>
            ) : (
              <span className="text-destructive">Belum diisi (webhook ditolak)</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cakupan aktif</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {status.enabled ? "Checkout" : "Checkout nonaktif"}
            {" · "}
            {status.enabled && status.topupEnabled ? "Top-Up aktif" : "Top-Up nonaktif"}
          </dd>
        </div>
      </dl>

      {isActiveSandbox ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground dark:text-warning"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            API key memakai prefix <code className="font-mono font-semibold">sp_test_</code>{" "}
            (Sandbox). QR yang dibuat adalah simulasi dan tidak memproses dana asli. Ganti ke{" "}
            <code className="font-mono font-semibold">sp_live_</code> sebelum produksi.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">
            Webhook URL (salin ke Dashboard SennPayy &rarr; Integrasi API)
          </p>
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
            {status.callbackUrl || status.recommendedCallbackUrl}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-10 shrink-0 rounded-control"
          onClick={() => {
            const target = status.callbackUrl || status.recommendedCallbackUrl;
            void navigator.clipboard
              .writeText(target)
              .then(() => toast.success("Webhook URL disalin."))
              .catch(() => toast.error("Gagal menyalin Webhook URL."));
          }}
        >
          <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
          Salin URL
        </Button>
      </div>

      {formOpen ? (
        <form
          className="space-y-4 border-t border-border pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-3">
              <div>
                <Label htmlFor="sp-enabled" className="text-sm font-medium">
                  Aktifkan di Checkout Pesanan
                </Label>
                <p className="text-xs text-muted-foreground">
                  Menampilkan opsi QRIS SennPayy di halaman pesanan dan beli cepat.
                </p>
              </div>
              <Switch
                id="sp-enabled"
                checked={form.enabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, enabled: checked }))}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-3">
              <div>
                <Label htmlFor="sp-topup-enabled" className="text-sm font-medium">
                  Aktifkan untuk Isi Saldo (Top-Up)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Mengizinkan pengguna mengisi saldo Ebrystore lewat SennPayy.
                </p>
              </div>
              <Switch
                id="sp-topup-enabled"
                checked={form.topupEnabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, topupEnabled: checked }))}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sp-api-key">API Key SennPayy</Label>
              <Input
                id="sp-api-key"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder={
                  status.hasApiKey
                    ? "Kosongkan untuk mempertahankan key tersimpan"
                    : "sp_live_... atau sp_test_..."
                }
                className="min-h-11 font-mono text-base sm:text-sm"
              />
              <p className="text-xs text-muted-foreground">
                Tersimpan terenkripsi di server dan tidak pernah dikirim ulang ke browser.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sp-webhook-secret">Webhook Signing Secret</Label>
              <Input
                id="sp-webhook-secret"
                type="password"
                autoComplete="new-password"
                value={form.webhookSecret}
                onChange={(e) => setForm((p) => ({ ...p, webhookSecret: e.target.value }))}
                placeholder={
                  status.hasWebhookSecret
                    ? "Kosongkan untuk mempertahankan secret tersimpan"
                    : "Salin signing secret dari Dashboard SennPayy"
                }
                className="min-h-11 font-mono text-base sm:text-sm"
              />
              <p className="text-xs text-muted-foreground">
                Wajib diisi agar callback <code className="font-mono">invoice.paid</code> lulus
                verifikasi HMAC-SHA256.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sp-provider">Layanan Pembayaran (`provider`)</Label>
              <Select
                value={form.provider}
                onValueChange={(val) => setForm((p) => ({ ...p, provider: val }))}
              >
                <SelectTrigger id="sp-provider" className="min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDER_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Disarankan mengikuti preferensi akun SennPayy agar tidak bentrok dengan layanan
                nonaktif.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sp-fee-bearer">Penanggung Biaya Layanan (`fee_bearer`)</Label>
              <Select
                value={form.feeBearer}
                onValueChange={(val) =>
                  setForm((p) => ({
                    ...p,
                    feeBearer: val === "customer" ? "customer" : "merchant",
                  }))
                }
              >
                <SelectTrigger id="sp-fee-bearer" className="min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="merchant">
                    Merchant / Ebrystore (Disarankan, patuh BI/ASPI)
                  </SelectItem>
                  <SelectItem value="customer">
                    Pembayar (hanya jika diaktifkan admin SennPayy)
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Default <code className="font-mono">merchant</code>. Memilih{" "}
                <code className="font-mono">customer</code> tanpa persetujuan SennPayy menghasilkan
                422.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="sp-expiry">Masa Berlaku Invoice (menit)</Label>
              <Input
                id="sp-expiry"
                type="number"
                min={5}
                max={10080}
                value={form.expiryMinutes}
                onChange={(e) =>
                  setForm((p) => ({ ...p, expiryMinutes: Number(e.target.value) || 60 }))
                }
                className="min-h-11 tabular-nums text-base sm:text-sm"
              />
              <p className="text-xs text-muted-foreground">5 sampai 10.080 menit (default 60).</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sp-project-id">Project ID (opsional)</Label>
              <Input
                id="sp-project-id"
                value={form.projectId}
                maxLength={64}
                onChange={(e) => setForm((p) => ({ ...p, projectId: e.target.value }))}
                placeholder="Kosongkan jika tidak memakai project"
                className="min-h-11 font-mono text-base sm:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sp-base-url">Base URL API</Label>
              <Input
                id="sp-base-url"
                type="url"
                value={form.baseUrl}
                onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder="https://sennpayy.com/api/v1"
                className="min-h-11 font-mono text-base sm:text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sp-callback-url">Callback URL Webhook (HTTPS publik)</Label>
            <Input
              id="sp-callback-url"
              type="url"
              value={form.callbackUrl}
              onChange={(e) => setForm((p) => ({ ...p, callbackUrl: e.target.value }))}
              placeholder={status.recommendedCallbackUrl}
              className="min-h-11 font-mono text-base sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div>
              {status.hasDbConfig ? (
                confirmClear ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-destructive">
                      Hapus konfigurasi SennPayy dari database?
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="min-h-10 rounded-control"
                      disabled={clearMutation.isPending}
                      onClick={() => clearMutation.mutate()}
                    >
                      Ya, hapus
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-10 rounded-control"
                      onClick={() => setConfirmClear(false)}
                    >
                      Batal
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-10 rounded-control text-destructive hover:text-destructive"
                    onClick={() => setConfirmClear(true)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                    Hapus konfigurasi DB
                  </Button>
                )
              ) : null}
            </div>

            <Button
              type="submit"
              size="sm"
              className="min-h-11 rounded-control"
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="mr-1.5 size-4" aria-hidden="true" />
              )}
              Simpan konfigurasi SennPayy
            </Button>
          </div>
        </form>
      ) : null}

      {status.recentEvents.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-semibold text-foreground">Aktivitas SennPayy terbaru</p>
          <ul className="divide-y divide-border rounded-lg border border-border bg-background/50 text-xs">
            {status.recentEvents.slice(0, 5).map((ev) => (
              <li
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="font-mono font-medium text-foreground">{ev.event_type}</span>
                  {ev.amount ? (
                    <span className="ml-2 tabular-nums text-muted-foreground">
                      {formatRupiah(Number(ev.amount))}
                    </span>
                  ) : null}
                  {ev.error ? <span className="ml-2 text-destructive">{ev.error}</span> : null}
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                    {ev.processing_status}
                  </span>
                  <time dateTime={ev.created_at} className="tabular-nums">
                    {new Date(ev.created_at).toLocaleString("id-ID", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Asia/Jakarta",
                    })}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
