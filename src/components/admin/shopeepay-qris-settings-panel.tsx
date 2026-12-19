import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  PlugZap,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";

import { useCan } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatRupiah } from "@/lib/format";
import {
  clearShopeepayQrisConfig,
  getShopeepayQrisAdminStatus,
  rotateShopeepayQrisSessionToken,
  saveShopeepayQrisConfig,
  testShopeepayQrisConnection,
} from "@/lib/shopeepay-qris-admin.functions";
import { cn } from "@/lib/utils";

type ProbeResult = {
  valid: boolean;
  message: string;
  latencyMs?: number;
};

export function ShopeepayQrisSettingsPanel() {
  const canManage = useCan("settings.manage");
  const qc = useQueryClient();
  const headingId = useId();
  const fetchStatus = useServerFn(getShopeepayQrisAdminStatus);
  const saveFn = useServerFn(saveShopeepayQrisConfig);
  const clearFn = useServerFn(clearShopeepayQrisConfig);
  const testFn = useServerFn(testShopeepayQrisConnection);
  const rotateFn = useServerFn(rotateShopeepayQrisSessionToken);

  const [formOpen, setFormOpen] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [lastProbe, setLastProbe] = useState<ProbeResult | null>(null);
  const [sessionToken, setSessionToken] = useState("");
  const [form, setForm] = useState({
    enabled: false,
    topupEnabled: true,
    baseUrl: "http://127.0.0.1:3045",
    apiKey: "",
    staticQris: "",
    maxAmount: "500000",
    expiryMinutes: "15",
  });

  const { data, isPending, refetch } = useQuery({
    queryKey: ["shopeepay-qris-admin-status"],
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
        hasStaticQris: boolean;
        staticQrisPreview: string | null;
        baseUrl: string;
        maxAmount: number;
        expiryMinutes: number;
        activeReservations: number;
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
      baseUrl: status.baseUrl || "http://127.0.0.1:3045",
      maxAmount: String(status.maxAmount || 500_000),
      expiryMinutes: String(status.expiryMinutes || 15),
    }));
  }, [status]);

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["shopeepay-qris-admin-status"] }),
      qc.invalidateQueries({ queryKey: ["website-settings"] }),
      qc.invalidateQueries({ queryKey: ["public-website-settings"] }),
      qc.invalidateQueries({ queryKey: ["admin-settings"] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const parsedMax = Number(form.maxAmount.replace(/[^\d]/g, ""));
      const parsedExp = Number(form.expiryMinutes.replace(/[^\d]/g, ""));
      return saveFn({
        data: {
          enabled: form.enabled,
          topupEnabled: form.topupEnabled,
          baseUrl: form.baseUrl.trim() || undefined,
          apiKey: form.apiKey.trim() || undefined,
          staticQris: form.staticQris.trim() || undefined,
          maxAmount: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
          expiryMinutes: Number.isFinite(parsedExp) && parsedExp > 0 ? parsedExp : undefined,
        },
      });
    },
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Konfigurasi ShopeePay QRIS Mutasi tersimpan.");
      setForm((prev) => ({ ...prev, apiKey: "", staticQris: "" }));
      await invalidateAll();
      void refetch();
    },
    onError: () => toast.error("Konfigurasi ShopeePay QRIS gagal disimpan."),
  });

  const testMutation = useMutation({
    mutationFn: () => testFn({}),
    onSuccess: (res) => {
      if (!res.ok) {
        setLastProbe({ valid: false, message: res.error });
        toast.error(res.error);
        return;
      }
      setLastProbe({ valid: res.valid, message: res.message, latencyMs: res.latencyMs });
      if (res.valid) toast.success(res.message);
      else toast.warning(res.message);
    },
    onError: () => toast.error("Uji status token ShopeePay QRIS gagal dijalankan."),
  });

  const rotateMutation = useMutation({
    mutationFn: () => rotateFn({ data: { sessionToken: sessionToken.trim() } }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSessionToken("");
      setLastProbe({ valid: res.valid, message: res.message });
      if (res.valid) {
        toast.success(res.message);
        setTokenOpen(false);
      } else {
        toast.warning(res.message);
      }
      void refetch();
    },
    onError: () => toast.error("Pembaruan token sesi gagal dijalankan."),
  });

  const clearMutation = useMutation({
    mutationFn: () => clearFn({}),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setConfirmClear(false);
      setLastProbe(null);
      setForm((prev) => ({ ...prev, apiKey: "", staticQris: "" }));
      toast.success("Konfigurasi ShopeePay QRIS di database dihapus.");
      await invalidateAll();
      void refetch();
    },
    onError: () => toast.error("Konfigurasi ShopeePay QRIS gagal dihapus."),
  });

  if (isPending) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Memeriksa konfigurasi ShopeePay QRIS Mutasi...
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
                ShopeePay QRIS Mutasi (0% MDR UMI)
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
              QRIS dinamis EMVCo dengan kode unik anti-bentrok untuk transaksi sampai{" "}
              {formatRupiah(status.maxAmount)} (0% biaya). Nominal di atas batas atau saat token
              kedaluwarsa otomatis dialihkan ke gateway cadangan.
            </p>
          </div>
        </div>

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {status.ready ? (
              <>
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
                  Cek status token
                </Button>
                <Button
                  type="button"
                  variant={tokenOpen ? "secondary" : "outline"}
                  size="sm"
                  className="min-h-10"
                  onClick={() => setTokenOpen((v) => !v)}
                  aria-expanded={tokenOpen}
                >
                  <KeyRound className="mr-1.5 size-3.5" aria-hidden="true" />
                  {tokenOpen ? "Tutup token" : "Rotasi token sesi"}
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant={formOpen ? "secondary" : "outline"}
              size="sm"
              className="min-h-10"
              onClick={() => setFormOpen((v) => !v)}
              aria-expanded={formOpen}
            >
              {formOpen ? "Tutup form" : status.ready ? "Ubah kredensial" : "Atur gateway"}
            </Button>
          </div>
        ) : null}
      </div>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="text-[11px] text-muted-foreground">Kredensial terenkripsi</dt>
          <dd className="mt-1 space-y-0.5 font-mono text-xs font-semibold text-foreground">
            <p className="truncate">Key: {status.apiKeyPreview ?? "Belum diatur"}</p>
            <p className="truncate">QRIS: {status.staticQrisPreview ?? "Belum diatur"}</p>
          </dd>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {status.source === "database"
              ? "Terenkripsi AES-256-GCM di database"
              : status.source === "environment"
                ? "Dari environment server"
                : "Isi API Key sidecar dan QRIS statis merchant"}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="text-[11px] text-muted-foreground">Cakupan &amp; batas UMI</dt>
          <dd className="mt-1 text-xs font-semibold text-foreground">
            {status.enabled ? "Checkout aktif" : "Checkout nonaktif"} ·{" "}
            {status.topupEnabled ? "Top-Up aktif" : "Top-Up nonaktif"}
          </dd>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {status.baseUrl}
          </p>
          <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            Maks {formatRupiah(status.maxAmount)} · {status.expiryMinutes} mnt ·{" "}
            {status.activeReservations} kode aktif
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface/60 p-3">
          <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <RefreshCw className="size-3" aria-hidden="true" />
            Status sesi sidecar
          </dt>
          <dd
            className={cn(
              "mt-1 text-sm font-bold",
              lastProbe
                ? lastProbe.valid
                  ? "text-success"
                  : "text-destructive"
                : "text-foreground",
            )}
          >
            {lastProbe
              ? lastProbe.valid
                ? "Token aktif"
                : "Perlu rotasi token"
              : "Tekan Cek status token"}
          </dd>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {lastProbe
              ? `${lastProbe.message}${typeof lastProbe.latencyMs === "number" ? ` (${lastProbe.latencyMs} ms)` : ""}`
              : "Memeriksa endpoint /token-status sidecar secara read-only"}
          </p>
        </div>
      </dl>

      {tokenOpen && canManage ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface/40 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="spq-session-token" className="text-xs font-semibold">
              Token Sesi ShopeePay Partner Baru
            </Label>
            <Input
              id="spq-session-token"
              type="password"
              autoComplete="new-password"
              value={sessionToken}
              onChange={(e) => setSessionToken(e.target.value)}
              placeholder="Tempel token sesi baru dari ShopeePay Partner"
              className="min-h-11 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Token langsung dikirim ke endpoint /update-token di sidecar gateway untuk pembaruan
              live tanpa SSH dan tidak pernah disimpan di browser.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10"
              onClick={() => {
                setSessionToken("");
                setTokenOpen(false);
              }}
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-10"
              disabled={rotateMutation.isPending || sessionToken.trim().length < 16}
              onClick={() => rotateMutation.mutate()}
            >
              {rotateMutation.isPending ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="mr-1.5 size-3.5" aria-hidden="true" />
              )}
              Perbarui &amp; verifikasi token
            </Button>
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <div className="space-y-4 rounded-xl border border-border bg-surface/40 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
              <div>
                <Label htmlFor="spq-enabled" className="text-xs font-semibold">
                  Aktifkan di Checkout Pesanan
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Jadikan jalur utama QRIS 0% Fee untuk nominal sampai batas UMI.
                </p>
              </div>
              <Switch
                id="spq-enabled"
                checked={form.enabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, enabled: checked }))}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
              <div>
                <Label htmlFor="spq-topup-enabled" className="text-xs font-semibold">
                  Aktifkan di Isi Saldo (Top-Up)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Izinkan isi saldo Ebrystore lewat ShopeePay QRIS Mutasi.
                </p>
              </div>
              <Switch
                id="spq-topup-enabled"
                checked={form.topupEnabled}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, topupEnabled: checked }))}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="spq-base-url" className="text-xs font-semibold">
                Base URL Sidecar Gateway
              </Label>
              <Input
                id="spq-base-url"
                type="url"
                value={form.baseUrl}
                onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder="http://127.0.0.1:3045"
                className="min-h-11 font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Wajib loopback VPS (http://127.0.0.1:port) atau HTTPS publik.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="spq-api-key" className="text-xs font-semibold">
                API Key Sidecar (X-API-Key)
              </Label>
              <Input
                id="spq-api-key"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder={
                  status.hasApiKey
                    ? "Kosongkan untuk mempertahankan API Key tersimpan"
                    : "Masukkan API Key sidecar (minimal 8 karakter)"
                }
                className="min-h-11 font-mono text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="spq-static-qris" className="text-xs font-semibold">
              String QRIS Statis Merchant (EMVCo 000201...)
            </Label>
            <Input
              id="spq-static-qris"
              type="password"
              autoComplete="new-password"
              value={form.staticQris}
              onChange={(e) => setForm((p) => ({ ...p, staticQris: e.target.value }))}
              placeholder={
                status.hasStaticQris
                  ? "Kosongkan untuk mempertahankan QRIS statis tersimpan"
                  : "Tempel string QRIS statis hasil decode QR merchant ShopeePay"
              }
              className="min-h-11 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Checksum CRC16 divalidasi di server dan kode dinamis dibuat lokal per tagihan.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="spq-max-amount" className="text-xs font-semibold">
                Batas Maksimal Nominal 0% MDR (Rp)
              </Label>
              <Input
                id="spq-max-amount"
                inputMode="numeric"
                value={form.maxAmount}
                onChange={(e) =>
                  setForm((p) => ({ ...p, maxAmount: e.target.value.replace(/[^\d]/g, "") }))
                }
                placeholder="500000"
                className="min-h-11 font-mono text-xs tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">
                Default Rp500.000 (batas MDR 0% QRIS UMI BI). Di atas ini otomatis failover.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="spq-expiry-minutes" className="text-xs font-semibold">
                Masa Berlaku Kode Unik (menit)
              </Label>
              <Input
                id="spq-expiry-minutes"
                inputMode="numeric"
                value={form.expiryMinutes}
                onChange={(e) =>
                  setForm((p) => ({ ...p, expiryMinutes: e.target.value.replace(/[^\d]/g, "") }))
                }
                placeholder="15"
                className="min-h-11 font-mono text-xs tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">
                Rentang 5 sampai 30 menit. Kode unik Rp1 sampai Rp999 dijamin unik di database.
              </p>
            </div>
          </div>

          <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            API Key dan QRIS statis dienkripsi AES-256-GCM sebelum disimpan dan tidak pernah dikirim
            ke browser. Settlement ledger selalu mencatat nominal pokok pesanan tanpa selisih kode
            unik.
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
          <p className="text-xs font-semibold text-foreground">
            Aktivitas ShopeePay QRIS Mutasi terbaru
          </p>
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
                <div className="flex items-center gap-2 tabular-nums text-muted-foreground">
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
