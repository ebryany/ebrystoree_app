import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Loader2,
  PlugZap,
  QrCode,
  Save,
  ShieldCheck,
  Trash2,
  Wallet,
} from "@/components/icons/lucide-compat";

import { useCan } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatRupiah } from "@/lib/format";
import {
  clearDigitalpediaConfig,
  getDigitalpediaAdminStatus,
  saveDigitalpediaConfig,
  testDigitalpediaConnection,
} from "@/lib/digitalpedia-admin.functions";
import { cn } from "@/lib/utils";

export function DigitalpediaSettingsPanel() {
  const canManage = useCan("settings.manage");
  const qc = useQueryClient();
  const headingId = useId();
  const fetchStatus = useServerFn(getDigitalpediaAdminStatus);
  const saveFn = useServerFn(saveDigitalpediaConfig);
  const clearFn = useServerFn(clearDigitalpediaConfig);
  const testFn = useServerFn(testDigitalpediaConnection);

  const [formOpen, setFormOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lastBalance, setLastBalance] = useState<number | null>(null);
  const [verifiedViaProbe, setVerifiedViaProbe] = useState(false);
  const [form, setForm] = useState({
    enabled: false,
    topupEnabled: true,
    apiKey: "",
    baseUrl: "https://pay.digitalpedia.id",
  });

  const { data, isPending, refetch } = useQuery({
    queryKey: ["digitalpedia-admin-status"],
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
        baseUrl: string;
        recentEvents: {
          id: string;
          event_type: string;
          processing_status: string;
          amount: number | null;
          error: string | null;
          created_at: string;
        }[];
      }
    | undefined;

  useEffect(() => {
    if (!status || status.forbidden) return;
    setForm((prev) => ({
      ...prev,
      enabled: status.enabled,
      topupEnabled: status.topupEnabled,
      baseUrl: status.baseUrl || "https://pay.digitalpedia.id",
    }));
  }, [status]);

  const saveMutation = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          enabled: form.enabled,
          topupEnabled: form.topupEnabled,
          apiKey: form.apiKey.trim() || undefined,
          baseUrl: form.baseUrl.trim() || undefined,
        },
      }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Konfigurasi DigitalPedia tersimpan.");
      setForm((prev) => ({ ...prev, apiKey: "" }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["digitalpedia-admin-status"] }),
        qc.invalidateQueries({ queryKey: ["website-settings"] }),
        qc.invalidateQueries({ queryKey: ["public-website-settings"] }),
      ]);
      void refetch();
    },
    onError: () => toast.error("Konfigurasi DigitalPedia gagal disimpan."),
  });

  const testMutation = useMutation({
    mutationFn: () => testFn({}),
    onSuccess: (res) => {
      if (!res.ok) {
        setVerifiedViaProbe(false);
        toast.error(res.error);
        return;
      }
      setLastBalance(res.balance);
      setVerifiedViaProbe(res.balance === null);
      toast.success(res.message);
    },
    onError: () => toast.error("Uji koneksi DigitalPedia gagal dijalankan."),
  });

  const clearMutation = useMutation({
    mutationFn: () => clearFn({}),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setConfirmClear(false);
      setLastBalance(null);
      setVerifiedViaProbe(false);
      setForm((prev) => ({ ...prev, apiKey: "" }));
      toast.success("Konfigurasi DigitalPedia di database dihapus.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["digitalpedia-admin-status"] }),
        qc.invalidateQueries({ queryKey: ["website-settings"] }),
        qc.invalidateQueries({ queryKey: ["public-website-settings"] }),
      ]);
      void refetch();
    },
    onError: () => toast.error("Konfigurasi DigitalPedia gagal dihapus."),
  });

  if (isPending) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Memeriksa konfigurasi DigitalPedia...
      </div>
    );
  }
  if (!status || status.forbidden) return null;

  const isActive = status.ready && status.enabled;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-xl",
              isActive ? "bg-success/12 text-success" : "bg-muted text-muted-foreground",
            )}
          >
            <QrCode className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={headingId} className="text-sm font-bold text-foreground">
                Payment Gateway DigitalPedia H2H QRIS
              </h3>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  isActive
                    ? "bg-success/12 text-success"
                    : status.ready
                      ? "bg-warning/15 text-warning-foreground dark:text-warning"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {isActive ? "Aktif" : status.ready ? "Nonaktif" : "Belum dikonfigurasi"}
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Deposit QRIS otomatis via HTTPS (`pay.digitalpedia.id`, nominal Rp500 sampai
              Rp1.000.000, polling aman dengan cooldown 30 detik per deposit).
            </p>
          </div>
        </div>

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {status.ready ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate()}
              >
                {testMutation.isPending ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <PlugZap className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Uji koneksi &amp; cek saldo
              </Button>
            ) : null}
            <Button
              type="button"
              variant={formOpen ? "secondary" : "outline"}
              size="sm"
              className="min-h-10"
              onClick={() => setFormOpen((v) => !v)}
              aria-expanded={formOpen}
            >
              {formOpen ? "Tutup form" : status.ready ? "Ubah kredensial" : "Atur API Key"}
            </Button>
          </div>
        ) : null}
      </div>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="text-[11px] text-muted-foreground">API Key tersimpan</dt>
          <dd className="mt-1 font-mono text-xs font-semibold text-foreground">
            {status.apiKeyPreview ?? "Belum diatur"}
          </dd>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {status.source === "database"
              ? "Terenkripsi AES-256-GCM di database"
              : status.source === "environment"
                ? "Dari environment server"
                : "Masukkan API Key dari Profil & API DigitalPedia"}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="text-[11px] text-muted-foreground">Cakupan kanal</dt>
          <dd className="mt-1 text-xs font-semibold text-foreground">
            {status.enabled ? "Checkout aktif" : "Checkout nonaktif"} ·{" "}
            {status.topupEnabled ? "Top-Up aktif" : "Top-Up nonaktif"}
          </dd>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {status.baseUrl}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Wallet className="size-3" aria-hidden="true" />
            Status uji koneksi
          </dt>
          <dd className="mt-1 text-sm font-bold tabular-nums text-foreground">
            {lastBalance !== null
              ? formatRupiah(lastBalance)
              : verifiedViaProbe
                ? "API Key valid"
                : "Tekan Uji koneksi"}
          </dd>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {verifiedViaProbe
              ? "Endpoint deposit QRIS terverifikasi; /api/balance dibatasi penyedia"
              : "Dibaca read-only dari /api/balance (fallback /api/deposit/status)"}
          </p>
        </div>
      </dl>

      {formOpen ? (
        <div className="space-y-4 rounded-xl border border-border bg-surface/40 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
              <div>
                <Label htmlFor="dp-enabled" className="text-xs font-semibold">
                  Aktifkan di Checkout Pesanan
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Tampilkan QRIS DigitalPedia untuk pesanan produk &amp; jasa.
                </p>
              </div>
              <Switch
                id="dp-enabled"
                checked={form.enabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, enabled: checked }))}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
              <div>
                <Label htmlFor="dp-topup-enabled" className="text-xs font-semibold">
                  Aktifkan di Isi Saldo (Top-Up)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Izinkan isi saldo Ebrystore lewat QRIS DigitalPedia.
                </p>
              </div>
              <Switch
                id="dp-topup-enabled"
                checked={form.topupEnabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, topupEnabled: checked }))}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dp-api-key" className="text-xs font-semibold">
                API Key (`x-api-key`)
              </Label>
              <Input
                id="dp-api-key"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder={
                  status.hasApiKey
                    ? "Kosongkan untuk mempertahankan API Key tersimpan"
                    : "Masukkan API Key dari Profil & API DigitalPedia"
                }
                className="min-h-11 font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dp-base-url" className="text-xs font-semibold">
                Base URL API (wajib HTTPS)
              </Label>
              <Input
                id="dp-base-url"
                type="url"
                value={form.baseUrl}
                onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder="https://pay.digitalpedia.id"
                className="min-h-11 font-mono text-xs"
              />
            </div>
          </div>

          <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            API Key dienkripsi AES-256-GCM sebelum disimpan dan tidak pernah dikirim ulang ke
            browser. Rate limit DigitalPedia 10 request/menit dan cooldown cek status 30 detik
            dijaga otomatis di server.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {status.hasDbConfig ? (
                confirmClear ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="min-h-10"
                      disabled={clearMutation.isPending}
                      onClick={() => clearMutation.mutate()}
                    >
                      Ya, hapus dari DB
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-10"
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
                    className="min-h-10 text-destructive hover:text-destructive"
                    onClick={() => setConfirmClear(true)}
                  >
                    <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                    Hapus konfigurasi DB
                  </Button>
                )
              ) : null}
            </div>

            <Button
              type="button"
              className="min-h-11"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="mr-1.5 size-4" aria-hidden="true" />
              )}
              Simpan konfigurasi
            </Button>
          </div>
        </div>
      ) : null}

      {status.recentEvents.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-semibold text-foreground">Aktivitas DigitalPedia terbaru</p>
          <div className="divide-y divide-border rounded-lg border border-border text-xs">
            {status.recentEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className={cn(
                      "size-3.5 shrink-0",
                      ev.processing_status === "processed"
                        ? "text-success"
                        : ev.processing_status === "failed" || ev.processing_status === "rejected"
                          ? "text-destructive"
                          : "text-muted-foreground",
                    )}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[11.5px] font-medium text-foreground">
                    {ev.event_type}
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
                    {ev.processing_status}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground tabular-nums">
                  {ev.amount != null ? <span>{formatRupiah(Number(ev.amount))}</span> : null}
                  {ev.error ? (
                    <span className="max-w-[200px] truncate text-destructive">{ev.error}</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
