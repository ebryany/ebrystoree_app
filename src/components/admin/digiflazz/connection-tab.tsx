import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Zap,
} from "@/components/icons/lucide-compat";

import { DetailCard } from "@/components/admin/tx-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DIGIFLAZZ_PRODUCTION_VPS_IP,
  DIGIFLAZZ_WEBHOOK_PUBLIC_PATH,
} from "@/lib/digiflazz";
import type {
  DigiflazzAdminCommand,
  DigiflazzControlState,
} from "@/lib/digiflazz-admin.functions";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import {
  CopyInlineControl,
  DIGIFLAZZ_SELECT_CLASS,
  formatDateTimeId,
  formatRupiah,
  parseFloatSafe,
} from "./shared";

interface ConnectionTabProps {
  control: DigiflazzControlState;
  configured: boolean;
  encryptionReady: boolean;
  keyUnreadable: boolean;
  busy: boolean;
  onCommand: (cmd: DigiflazzAdminCommand) => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    plnResult?: {
      name?: string | null;
      segment_power?: string | null;
      meter_no?: string | null;
      subscriber_id?: string | null;
      rc?: string;
      message?: string;
    };
  }>;
}

export function DigiflazzConnectionTab({
  control,
  configured,
  encryptionReady,
  keyUnreadable,
  busy,
  onCommand,
}: ConnectionTabProps) {
  const [mode, setMode] = useState<"sandbox" | "production">(control.mode);
  const [username, setUsername] = useState(control.username ?? "");
  const [devKey, setDevKey] = useState("");
  const [prodKey, setProdKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [showSecrets, setShowSecrets] = useState(false);

  const [autoRefund, setAutoRefund] = useState(control.auto_refund_on_permanent_fail);
  const [autoReprice, setAutoReprice] = useState(control.auto_reprice_on_sync);
  const [marginMode, setMarginMode] = useState<"fixed" | "percent">(control.default_margin_mode);
  const [marginValue, setMarginValue] = useState(String(control.default_margin_value));
  const [roundTo, setRoundTo] = useState<1 | 100 | 500 | 1000>(
    (control.default_round_to as 1 | 100 | 500 | 1000) || 100,
  );
  const [bufferPct, setBufferPct] = useState(String(control.cost_buffer_percent));

  const [plnNumber, setPlnNumber] = useState("");
  const [plnOutput, setPlnOutput] = useState<string | null>(null);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmProdOpen, setConfirmProdOpen] = useState(false);

  useEffect(() => {
    setMode(control.mode);
    setUsername(control.username ?? "");
    setAutoRefund(control.auto_refund_on_permanent_fail);
    setAutoReprice(control.auto_reprice_on_sync);
    setMarginMode(control.default_margin_mode);
    setMarginValue(String(control.default_margin_value));
    setRoundTo((control.default_round_to as 1 | 100 | 500 | 1000) || 100);
    setBufferPct(String(control.cost_buffer_percent));
  }, [control]);

  const webhookUrl = getPublicWebsiteHref(DIGIFLAZZ_WEBHOOK_PUBLIC_PATH);

  const submitCredentials = async (forceProductionConfirmed = false) => {
    if (mode === "production" && control.mode !== "production" && !forceProductionConfirmed) {
      setConfirmProdOpen(true);
      return;
    }
    const res = await onCommand({
      action: "save_credentials",
      mode,
      username: username.trim(),
      devKey: devKey.trim() || undefined,
      prodKey: prodKey.trim() || undefined,
      webhookSecret: webhookSecret.trim() || undefined,
      enabled: true,
    });
    if (res.ok) {
      setDevKey("");
      setProdKey("");
      setWebhookSecret("");
    }
  };

  const handleCredentialsForm = (e: FormEvent) => {
    e.preventDefault();
    void submitCredentials(false);
  };

  const handlePolicyForm = (e: FormEvent) => {
    e.preventDefault();
    void onCommand({
      action: "save_policy",
      autoRefundOnPermanentFail: autoRefund,
      autoRepriceOnSync: autoReprice,
      defaultMarginMode: marginMode,
      defaultMarginValue: parseFloatSafe(marginValue, 1500),
      defaultRoundTo: roundTo,
      costBufferPercent: Math.min(50, Math.max(0, parseFloatSafe(bufferPct, 3))),
    });
  };

  const handlePlnTest = async (e: FormEvent) => {
    e.preventDefault();
    setPlnOutput(null);
    const res = await onCommand({
      action: "inquiry_pln_test",
      customerNo: plnNumber.trim(),
    });
    if (res.ok && res.message) {
      setPlnOutput(res.message);
    } else if (!res.ok && res.error) {
      setPlnOutput(res.error);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Kolom kiri: Kredensial & Kebijakan */}
      <div className="space-y-5 lg:col-span-7">
        {!encryptionReady ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Kunci enkripsi server belum tersedia. Periksa konfigurasi enkripsi di lingkungan
              server sebelum menyimpan kredensial baru.
            </span>
          </div>
        ) : null}

        {keyUnreadable ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/15 p-4 text-sm text-warning-foreground dark:text-warning"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              API Key tersimpan tidak dapat didekripsi (kemungkinan kunci enkripsi berubah). Jeda
              transaksi lalu simpan ulang API key Anda.
            </span>
          </div>
        ) : null}

        <DetailCard
          title="Kredensial API & Environment Digiflazz"
          description="Kunci disimpan dengan enkripsi AES-256-GCM di skema privat database. Transaksi wajib dijeda saat mengganti kredensial atau mode."
          actions={
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={
                  configured
                    ? "border-success/35 bg-success/10 text-success"
                    : "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
                }
              >
                {configured ? "Siap terhubung" : "Belum lengkap"}
              </Badge>
              <Switch
                aria-label="Aktifkan koneksi Digiflazz"
                checked={control.enabled}
                disabled={busy}
                onCheckedChange={(checked) =>
                  void onCommand({ action: "toggle_connection", enabled: checked })
                }
              />
            </div>
          }
        >
          <form onSubmit={handleCredentialsForm} className="space-y-4">
            {!control.paused ? (
              <div className="rounded-lg border border-warning/40 bg-warning/15 px-3.5 py-2.5 text-xs text-warning-foreground dark:text-warning">
                Transaksi sedang aktif. Klik tombol <strong>Jeda Transaksi</strong> di header atas
                terlebih dahulu bila ingin mengganti Username, API Key, Webhook Secret, atau Mode.
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="df-mode">Environment Aktif</Label>
                <select
                  id="df-mode"
                  value={mode}
                  disabled={busy || !control.paused}
                  onChange={(e) => setMode(e.target.value as "sandbox" | "production")}
                  className={DIGIFLAZZ_SELECT_CLASS}
                >
                  <option value="sandbox">Sandbox / Development (Uji Nol Rupiah)</option>
                  <option value="production">Production (Saldo Nyata)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="df-username">Username Buyer Digiflazz</Label>
                <Input
                  id="df-username"
                  value={username}
                  disabled={busy || !control.paused}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: userbuyer123"
                  autoComplete="off"
                  required
                  className="min-h-11"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="df-dev-key">Development Key (Sandbox)</Label>
                  {control.has_dev_key ? (
                    <span className="text-[11px] font-medium text-success">Tersimpan</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Belum diisi</span>
                  )}
                </div>
                <Input
                  id="df-dev-key"
                  type={showSecrets ? "text" : "password"}
                  value={devKey}
                  disabled={busy || !control.paused}
                  onChange={(e) => setDevKey(e.target.value)}
                  placeholder={control.has_dev_key ? "Kosongkan bila tidak diganti" : "dev-xxxxxxxx"}
                  autoComplete="new-password"
                  className="min-h-11 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="df-prod-key">Production Key</Label>
                  {control.has_prod_key ? (
                    <span className="text-[11px] font-medium text-success">Tersimpan</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Belum diisi</span>
                  )}
                </div>
                <Input
                  id="df-prod-key"
                  type={showSecrets ? "text" : "password"}
                  value={prodKey}
                  disabled={busy || !control.paused}
                  onChange={(e) => setProdKey(e.target.value)}
                  placeholder={control.has_prod_key ? "Kosongkan bila tidak diganti" : "prod-xxxxxxxx"}
                  autoComplete="new-password"
                  className="min-h-11 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="df-wh-secret">Webhook Secret (HMAC-SHA1)</Label>
                {control.has_webhook_secret ? (
                  <span className="text-[11px] font-medium text-success">Terpasang (Fail-Closed)</span>
                ) : (
                  <span className="text-[11px] text-warning-foreground dark:text-warning">
                    Wajib diisi agar webhook menerima callback
                  </span>
                )}
              </div>
              <Input
                id="df-wh-secret"
                type={showSecrets ? "text" : "password"}
                value={webhookSecret}
                disabled={busy || !control.paused}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder={
                  control.has_webhook_secret
                    ? "Kosongkan bila tidak diganti"
                    : "Masukkan secret yang sama dengan panel Digiflazz"
                }
                autoComplete="new-password"
                className="min-h-11 font-mono text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-10 gap-1.5 text-muted-foreground"
                onClick={() => setShowSecrets((v) => !v)}
              >
                {showSecrets ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
                {showSecrets ? "Sembunyikan input" : "Tampilkan input"}
              </Button>

              <div className="flex flex-wrap items-center gap-2">
                {(control.has_dev_key || control.has_prod_key || control.has_webhook_secret) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || !control.paused}
                    className="min-h-10 gap-1.5 text-destructive hover:text-destructive"
                    onClick={() => setConfirmClearOpen(true)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Hapus Semua Kunci
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || !control.paused || !encryptionReady || !username.trim()}
                  className="min-h-10 gap-1.5"
                >
                  <KeyRound className="size-4" aria-hidden="true" />
                  Simpan Kredensial
                </Button>
              </div>
            </div>

            {control.key_updated_at ? (
              <p className="text-xs text-muted-foreground">
                Kredensial terakhir diperbarui: {formatDateTimeId(control.key_updated_at)}
              </p>
            ) : null}
          </form>
        </DetailCard>

        <DetailCard
          title="Kebijakan Margin Default & Auto-Refund"
          description="Mengatur skema harga default untuk kurasi /terasppob serta pengembalian saldo otomatis saat Digiflazz mengembalikan kegagalan permanen."
        >
          <form onSubmit={handlePolicyForm} className="space-y-4">
            <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-muted/30 p-3.5">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Auto-Refund ke Saldo Ebrystore (Gagal Permanen)
                </p>
                <p className="text-xs text-muted-foreground">
                  Aktif hanya untuk status Gagal terkonfirmasi (rc 02, 43, 51, 54, 55, 60). Kondisi
                  ambigu seperti timeout (rc 01), saldo kurang (rc 44), atau gangguan router (rc 99)
                  tetap masuk antrean tinjauan admin.
                </p>
              </div>
              <Switch
                aria-label="Aktifkan auto-refund gagal permanen"
                checked={autoRefund}
                disabled={busy}
                onCheckedChange={setAutoRefund}
              />
            </div>

            <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-muted/30 p-3.5">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Auto-Reprice SKU Saat Sinkronisasi Katalog
                </p>
                <p className="text-xs text-muted-foreground">
                  Menyesuaikan ulang harga jual dan batas max_cost secara otomatis untuk SKU bermode
                  margin tetap atau persen setiap kali daftar harga disinkronkan.
                </p>
              </div>
              <Switch
                aria-label="Aktifkan auto-reprice saat sinkron katalog"
                checked={autoReprice}
                disabled={busy}
                onCheckedChange={setAutoReprice}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="df-def-mode">Mode Margin Default</Label>
                <select
                  id="df-def-mode"
                  value={marginMode}
                  disabled={busy}
                  onChange={(e) => setMarginMode(e.target.value as "fixed" | "percent")}
                  className={DIGIFLAZZ_SELECT_CLASS}
                >
                  <option value="fixed">Nominal Tetap (+Rp)</option>
                  <option value="percent">Persentase (+%)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="df-def-val">
                  {marginMode === "fixed" ? "Margin Tetap (Rp)" : "Margin Persen (%)"}
                </Label>
                <Input
                  id="df-def-val"
                  type="number"
                  min={0}
                  step={marginMode === "percent" ? "0.1" : "100"}
                  value={marginValue}
                  disabled={busy}
                  onChange={(e) => setMarginValue(e.target.value)}
                  className="min-h-11 tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="df-def-round">Pembulatan Harga Jual</Label>
                <select
                  id="df-def-round"
                  value={roundTo}
                  disabled={busy}
                  onChange={(e) => setRoundTo(Number(e.target.value) as 1 | 100 | 500 | 1000)}
                  className={DIGIFLAZZ_SELECT_CLASS}
                >
                  <option value={1}>Tanpa pembulatan (Rp1)</option>
                  <option value={100}>Ke atas Rp100</option>
                  <option value={500}>Ke atas Rp500</option>
                  <option value={1000}>Ke atas Rp1.000</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="df-def-buf">Buffer Batas max_price (%)</Label>
                <Input
                  id="df-def-buf"
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={bufferPct}
                  disabled={busy}
                  onChange={(e) => setBufferPct(e.target.value)}
                  className="min-h-11 tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={busy} className="min-h-10">
                Simpan Kebijakan
              </Button>
            </div>
          </form>
        </DetailCard>
      </div>

      {/* Kolom kanan: Panduan Whitelist IP, Webhook URL, Cek Saldo & Uji Inquiry PLN */}
      <div className="space-y-5 lg:col-span-5">
        <DetailCard
          title="Konfigurasi di Panel Digiflazz"
          description="Salin dua nilai berikut ke halaman API Connections & Webhook di member.digiflazz.com."
        >
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-border bg-muted/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Server className="size-3.5" aria-hidden="true" />
                  IP Whitelist VPS Produksi
                </span>
                <CopyInlineControl
                  value={DIGIFLAZZ_PRODUCTION_VPS_IP}
                  label="Salin IP Whitelist VPS produksi"
                />
              </div>
              <p className="mt-1.5 font-mono text-sm font-semibold text-foreground">
                {DIGIFLAZZ_PRODUCTION_VPS_IP}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Webhook Endpoint (POST)
                </span>
                <CopyInlineControl value={webhookUrl} label="Salin URL Webhook Digiflazz" />
              </div>
              <p className="mt-1.5 break-all font-mono text-xs text-foreground">{webhookUrl}</p>
            </div>

            <div className="rounded-lg border border-border/80 bg-card p-3.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Target Etalase Pembeli (Fase 2)</p>
              <p className="mt-1">
                SKU aktif yang dikurasi pada tab Katalog akan ditayangkan ke halaman khusus{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                  {control.storefront_path}
                </code>{" "}
                agar katalog <code>/produk</code> tetap rapi.
              </p>
            </div>
          </div>
        </DetailCard>

        <DetailCard
          title="Tes Koneksi & Saldo Deposit"
          description="Verifikasi kecocokan Username, API Key, dan Whitelist IP langsung ke /v1/cek-saldo."
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-4 py-3">
              <div>
                <p className="text-xs text-muted-foreground">Saldo Tercatat</p>
                <p className="font-display text-lg font-bold tabular-nums text-foreground">
                  {control.last_deposit_idr !== null
                    ? formatRupiah(control.last_deposit_idr)
                    : "Belum dicek"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Terakhir cek: {formatDateTimeId(control.last_deposit_checked_at)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !configured}
                className="min-h-10 gap-1.5"
                onClick={() => void onCommand({ action: "check_balance" })}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Cek Saldo
              </Button>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
              Hard-guard aktif: cek status otomatis berhenti sebelum 85 hari (batas Digiflazz 90
              hari).
            </p>
          </div>
        </DetailCard>

        <DetailCard
          title="Uji Inquiry Pelanggan PLN"
          description="Cek validitas ID meter / nomor pelanggan listrik prabayar melalui /v1/inquiry-pln (rate-limit 6x/menit)."
        >
          <form onSubmit={handlePlnTest} className="space-y-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <Label htmlFor="df-pln-no" className="sr-only">
                  Nomor meter PLN
                </Label>
                <Input
                  id="df-pln-no"
                  value={plnNumber}
                  onChange={(e) => setPlnNumber(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="11 sampai 13 digit ID meter PLN"
                  inputMode="numeric"
                  maxLength={13}
                  disabled={busy || !configured}
                  className="min-h-11 font-mono"
                />
              </div>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={busy || !configured || plnNumber.length < 11}
                className="min-h-11 gap-1.5"
              >
                <Zap className="size-4" aria-hidden="true" />
                Cek PLN
              </Button>
            </div>
            {plnOutput ? (
              <p
                role="status"
                className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
              >
                {plnOutput}
              </p>
            ) : null}
          </form>
        </DetailCard>
      </div>

      {/* Konfirmasi Hapus Semua Kunci (AlertDialogCancel autoFocus) */}
      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus seluruh kredensial Digiflazz?</AlertDialogTitle>
            <AlertDialogDescription>
              Username, Development Key, Production Key, dan Webhook Secret akan dihapus dari
              database dan koneksi Digiflazz langsung dinonaktifkan. Anda harus memasukkan ulang
              kunci sebelum mengaktifkan kembali.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setConfirmClearOpen(false);
                void onCommand({ action: "clear_keys" });
              }}
            >
              Ya, Hapus Kunci
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Konfirmasi Beralih ke Mode Production */}
      <AlertDialog open={confirmProdOpen} onOpenChange={setConfirmProdOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Beralih ke mode Production (saldo nyata)?</AlertDialogTitle>
            <AlertDialogDescription>
              Pada mode Production, setiap transaksi yang berhasil dikirim akan memotong saldo
              deposit Digiflazz Anda secara nyata. Pastikan IP 43.156.83.235 dan Webhook Secret
              sudah terverifikasi di mode Sandbox.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Tetap di Sandbox</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmProdOpen(false);
                void submitCredentials(true);
              }}
            >
              Simpan sebagai Production
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
