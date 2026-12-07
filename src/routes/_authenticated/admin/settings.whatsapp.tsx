import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  LogOut,
  MessageSquare,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
} from "lucide-react";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminTableEmptyRow,
  ForbiddenState,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  controlWhatsAppSession,
  loadWhatsAppAdmin,
  resendWhatsAppDelivery,
  saveWhatsAppConfig,
  sendTestWhatsApp,
  type WaDispatchLogRowDTO,
} from "@/lib/wa-admin.functions";
import {
  DEFAULT_WA_TEMPLATES,
  WA_TEMPLATE_VARIABLES,
  formatDigitalDeliverySnippet,
  renderWhatsAppTemplate,
} from "@/lib/whatsapp-openwa.shared";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/settings/whatsapp")({
  head: () => ({ meta: [{ title: "WhatsApp Gateway (OpenWA) | Admin Ebrystore" }] }),
  component: WhatsAppGatewaySettingsPage,
});

type MainTab = "connection" | "templates" | "logs";

const MAIN_TABS: Array<{ id: MainTab; label: string }> = [
  { id: "connection", label: "Koneksi & Pairing" },
  { id: "templates", label: "Aturan & Template" },
  { id: "logs", label: "Tes & Log Pengiriman" },
];

const EVENT_LABELS: Record<string, string> = {
  "order.paid": "Pembayaran Lunas",
  "digital.ready": "Produk Digital Siap",
  "service.delivered": "Hasil Jasa Dikirim",
};

const SESSION_BADGE: Record<string, { label: string; cls: string }> = {
  ready: {
    label: "Terhubung (Siap Kirim)",
    cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  qr_ready: {
    label: "Menunggu Scan QR / Pairing",
    cls: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  initializing: {
    label: "Menyiapkan Sesi...",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
  authenticating: {
    label: "Memverifikasi Perangkat...",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
  disconnected: {
    label: "Terputus",
    cls: "border-border bg-muted text-muted-foreground",
  },
  action_required: {
    label: "Perlu Tindakan Admin",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  failed: {
    label: "Gagal",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function WhatsAppGatewaySettingsPage() {
  const qc = useQueryClient();
  const canManage = useCan("settings.manage");
  const fetchAdmin = useServerFn(loadWhatsAppAdmin);
  const saveCfgFn = useServerFn(saveWhatsAppConfig);
  const sessionFn = useServerFn(controlWhatsAppSession);
  const testSendFn = useServerFn(sendTestWhatsApp);
  const resendFn = useServerFn(resendWhatsAppDelivery);

  const [tab, setTab] = useState<MainTab>("connection");
  const [logFilter, setLogFilter] = useState<"all" | "sent" | "failed" | "skipped">("all");
  const [statusNote, setStatusNote] = useState<string>("");

  // Form konfigurasi
  const [enabled, setEnabled] = useState(false);
  const [sessionName, setSessionName] = useState("ebrystore-order");
  const [sendOnOrderPaid, setSendOnOrderPaid] = useState(true);
  const [sendOnDigitalReady, setSendOnDigitalReady] = useState(true);
  const [sendOnServiceDelivered, setSendOnServiceDelivered] = useState(true);
  const [sendCredentialsInWa, setSendCredentialsInWa] = useState(true);
  const [tplPaid, setTplPaid] = useState<string>(DEFAULT_WA_TEMPLATES.order_paid);
  const [tplDigital, setTplDigital] = useState<string>(DEFAULT_WA_TEMPLATES.digital_ready);
  const [tplService, setTplService] = useState<string>(DEFAULT_WA_TEMPLATES.service_delivered);
  const [hydratedAt, setHydratedAt] = useState<string>("");

  // Pairing & test forms
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [liveQr, setLiveQr] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState(
    "Halo! Ini pesan uji coba dari WhatsApp Gateway OpenWA Ebrystore. Pengiriman produk otomatis siap digunakan.",
  );

  const adminQ = useQuery({
    queryKey: ["admin-whatsapp-gateway"],
    queryFn: () => fetchAdmin({}),
    refetchInterval: (query) => {
      const snap = query.state.data;
      if (!snap || snap.forbidden) return false;
      const st = snap.session?.status;
      return st === "qr_ready" || st === "initializing" || st === "authenticating" ? 4_000 : 20_000;
    },
  });

  useEffect(() => {
    const d = adminQ.data;
    if (!d || d.forbidden) return;
    if (d.qrCode) setLiveQr(d.qrCode);
    if (d.session?.status === "ready") {
      setLiveQr(null);
      setPairingCode(null);
    }
    if (d.config.updated_at !== hydratedAt) {
      setEnabled(d.config.enabled);
      setSessionName(d.config.session_name);
      setSendOnOrderPaid(d.config.send_on_order_paid);
      setSendOnDigitalReady(d.config.send_on_digital_ready);
      setSendOnServiceDelivered(d.config.send_on_service_delivered);
      setSendCredentialsInWa(d.config.send_credentials_in_wa);
      setTplPaid(d.config.template_order_paid);
      setTplDigital(d.config.template_digital_ready);
      setTplService(d.config.template_service_delivered);
      setHydratedAt(d.config.updated_at);
    }
  }, [adminQ.data, hydratedAt]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveCfgFn({
        data: {
          enabled,
          sessionName,
          sendOnOrderPaid,
          sendOnDigitalReady,
          sendOnServiceDelivered,
          sendCredentialsInWa,
          templateOrderPaid: tplPaid,
          templateDigitalReady: tplDigital,
          templateServiceDelivered: tplService,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success("Pengaturan WhatsApp Gateway disimpan.");
      setStatusNote("Pengaturan WhatsApp Gateway berhasil diperbarui.");
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: () => toast.error("Gagal menyimpan pengaturan WhatsApp Gateway."),
  });

  const sessionMut = useMutation({
    mutationFn: (payload: {
      action: "connect" | "stop" | "logout" | "pairing_code";
      phoneNumber?: string;
    }) => sessionFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      if (res.qrCode) setLiveQr(res.qrCode);
      if (res.pairingCode) setPairingCode(res.pairingCode);
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: () => toast.error("Gagal memproses aksi sesi WhatsApp."),
  });

  const testMut = useMutation({
    mutationFn: () => testSendFn({ data: { phoneNumber: testPhone, message: testMsg } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
    },
    onError: () => toast.error("Gagal mengirim pesan uji coba WhatsApp."),
  });

  const resendMut = useMutation({
    mutationFn: (vars: { logId?: string; runSweep?: boolean }) => resendFn({ data: vars }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: () => toast.error("Gagal mengirim ulang antrean WhatsApp."),
  });

  const previewDigitalMsg = useMemo(() => {
    const snippet = formatDigitalDeliverySnippet(
      [
        {
          productName: "Voucher Langganan Pro 1 Bulan",
          quantity: 1,
          deliveryMode: "code",
          codeKind: "code",
          codeValue: "EBRY-PRO-9821-ABCD",
          usageNotes: "Tukarkan kode di halaman aktivasi maksimal 24 jam setelah diterima.",
        },
      ],
      sendCredentialsInWa,
    );
    return renderWhatsAppTemplate(tplDigital, {
      buyer_name: "Andi Pratama",
      order_number: "EBS-20261205-1042",
      product_name: "Voucher Langganan Pro 1 Bulan",
      total: "Rp49.000",
      delivery_content: snippet,
      order_url: "https://app.ebrystore.my.id/dashboard/pesanan/contoh-id",
    });
  }, [tplDigital, sendCredentialsInWa]);

  const refetchAdmin = () => {
    void adminQ.refetch();
  };

  if (adminQ.isPending) return <AdminLoading label="Memuat status WhatsApp Gateway (OpenWA)..." />;
  if (adminQ.error) {
    return (
      <div className="space-y-3">
        <AdminError message="Status WhatsApp Gateway gagal dimuat." />
        <Button type="button" variant="outline" size="sm" onClick={refetchAdmin}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Muat ulang
        </Button>
      </div>
    );
  }
  const data = adminQ.data;
  if (!data) {
    return (
      <div className="space-y-3">
        <AdminError message="Data WhatsApp Gateway tidak tersedia." />
        <Button type="button" variant="outline" size="sm" onClick={refetchAdmin}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Muat ulang
        </Button>
      </div>
    );
  }
  if (data.forbidden) return <ForbiddenState />;

  const sessionStatus = data.session?.status ?? "disconnected";
  const badgeMeta = SESSION_BADGE[sessionStatus] ?? SESSION_BADGE.disconnected;
  const filteredLogs: WaDispatchLogRowDTO[] =
    logFilter === "all" ? data.logs : data.logs.filter((l) => l.status === logFilter);

  function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    saveMut.mutate();
  }

  function handlePairingSubmit(e: FormEvent) {
    e.preventDefault();
    sessionMut.mutate({ action: "pairing_code", phoneNumber: pairingPhone });
  }

  function handleTestSubmit(e: FormEvent) {
    e.preventDefault();
    testMut.mutate();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="WhatsApp Gateway (OpenWA)"
        description="Kirim konfirmasi pembayaran lunas dan produk digital otomatis ke Nomor WhatsApp profil pembeli melalui gateway OpenWA lokal di VPS."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void adminQ.refetch()}
            disabled={adminQ.isFetching}
          >
            <RefreshCw
              className={cn("mr-1.5 size-4", adminQ.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Segarkan Status
          </Button>
        }
      />

      {/* Pengumuman status aksesibel untuk hasil aksi AJAX */}
      <div role="status" aria-live="polite" className="sr-only">
        {statusNote}
      </div>

      {!data.schemaReady ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <p className="font-semibold text-amber-800 dark:text-amber-300">
            Skema database WhatsApp Gateway belum diterapkan
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Terapkan migrasi <code>20261205120000_openwa_whatsapp_gateway.sql</code> agar konfigurasi
            dan log pengiriman tersimpan permanen.
          </p>
        </div>
      ) : null}

      <StatStrip
        items={[
          {
            label: "Gateway VPS",
            value: data.health.ok ? "Aktif" : "Offline",
            hint: data.health.baseUrlLabel,
            tone: data.health.ok ? "success" : "danger",
          },
          {
            label: "Status Sesi WA",
            value: sessionStatus === "ready" ? "Terhubung" : badgeMeta.label,
            hint: data.session?.phone ? `Nomor: +${data.session.phone}` : "Belum ditautkan",
          },
          {
            label: "Pesan Terkirim",
            value: data.stats.sent,
            hint: `${data.stats.skipped} dilewati (tanpa WA / opt-out)`,
          },
          {
            label: "Gagal / Antre",
            value: `${data.stats.failed} / ${data.stats.pending}`,
            hint: "Retry otomatis maks 3x via cron",
            tone: data.stats.failed > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <StatusTabs
        label="Navigasi Pengaturan WhatsApp Gateway"
        value={tab}
        onChange={(next) => setTab(next as MainTab)}
        options={MAIN_TABS.map((t) => ({ value: t.id, label: t.label }))}
      />

      {/* ================================================================= */}
      {/* TAB 1: KONEKSI, QR CODE & 8-DIGIT PAIRING                         */}
      {/* ================================================================= */}
      {tab === "connection" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Status Koneksi &amp; Tautan Perangkat
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Gateway berjalan terisolasi di <code>{data.health.baseUrlLabel}</code> (hanya dapat
                  diakses backend Ebrystore, bukan publik).
                </p>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
                  badgeMeta.cls,
                )}
              >
                {sessionStatus === "ready" ? (
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                )}
                {badgeMeta.label}
              </span>
            </div>

            {data.session?.restriction ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  Peringatan Pembatasan Akun WhatsApp
                </p>
                <p className="mt-1">
                  {data.session.restriction.message ||
                    "WhatsApp mendeteksi pembatasan sementara pada nomor ini. Hentikan pengiriman sementara."}
                </p>
              </div>
            ) : null}

            {data.session?.lastError ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-semibold">Catatan Error Terakhir Sesi</p>
                <p className="mt-0.5 font-mono">{data.session.lastError}</p>
              </div>
            ) : null}

            <dl className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Nama Sesi OpenWA</dt>
                <dd className="mt-0.5 font-mono font-semibold text-foreground">
                  {data.session?.name ?? data.config.session_name}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Nomor Tertaut</dt>
                <dd className="mt-0.5 font-mono font-semibold text-foreground">
                  {data.session?.phone
                    ? `+${data.session.phone}${data.session.pushName ? ` (${data.session.pushName})` : ""}`
                    : "Belum ada perangkat tertaut"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pengiriman Otomatis</dt>
                <dd className="mt-0.5 font-semibold text-foreground">
                  {data.config.enabled ? "Aktif" : "Nonaktif (Mode Siaga)"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Terakhir Terhubung</dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {formatDateTime(data.session?.connectedAt ?? data.session?.lastActive)}
                </dd>
              </div>
            </dl>

            {/* Tombol Kontrol Sesi */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={!canManage || !data.health.ok || sessionMut.isPending}
                onClick={() => sessionMut.mutate({ action: "connect" })}
              >
                <PlayCircle className="mr-1.5 size-4" aria-hidden="true" />
                {sessionStatus === "ready" ? "Periksa Sesi" : "Mulai Sesi & Tampilkan QR"}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={!canManage || !data.health.ok || sessionMut.isPending || !data.session}
                onClick={() => sessionMut.mutate({ action: "stop" })}
              >
                <Square className="mr-1.5 size-4" aria-hidden="true" />
                Hentikan Sesi
              </Button>

              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:text-destructive"
                disabled={
                  !canManage ||
                  !data.health.ok ||
                  sessionMut.isPending ||
                  sessionStatus !== "ready"
                }
                onClick={() => sessionMut.mutate({ action: "logout" })}
              >
                <LogOut className="mr-1.5 size-4" aria-hidden="true" />
                Putuskan Perangkat (Logout)
              </Button>
            </div>

            {/* Form Alternatif Pairing Code 8 Digit */}
            <form
              aria-labelledby="pairing-heading"
              onSubmit={handlePairingSubmit}
              className="space-y-3 rounded-lg border border-border bg-background p-4"
            >
              <div className="flex items-center gap-2">
                <Link2 className="size-4 text-primary" aria-hidden="true" />
                <h3 id="pairing-heading" className="text-sm font-semibold text-foreground">
                  Alternatif Tautkan dengan Pairing Code 8 Digit
                </h3>
              </div>
              <p id="pairing-help" className="text-xs text-muted-foreground">
                Berguna bila Anda membuka Admin di HP yang sama. Masukkan nomor WhatsApp khusus yang
                akan dipakai sebagai pengirim.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex-1">
                  <Label htmlFor="wa-pairing-phone" className="sr-only">
                    Nomor WhatsApp Pengirim
                  </Label>
                  <Input
                    id="wa-pairing-phone"
                    name="pairingPhone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-describedby="pairing-help"
                    placeholder="Contoh: 081234567890 atau 6281234567890"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    className="min-h-11"
                    required
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={!canManage || !data.health.ok || sessionMut.isPending}
                  className="min-h-11"
                >
                  Buat Kode 8 Digit
                </Button>
              </div>
              {pairingCode ? (
                <div className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-center">
                  <p className="text-xs font-medium text-muted-foreground">
                    Masukkan kode ini di WhatsApp &gt; Perangkat Tertaut &gt; Tautkan dengan Nomor Telepon
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold tracking-[0.22em] text-primary">
                    {pairingCode}
                  </p>
                </div>
              ) : null}
            </form>
          </section>

          {/* Kolom Kanan: QR Code & Panduan Anti-Ban */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-5">
            <div className="flex items-center gap-2">
              <QrCode className="size-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-foreground">
                Scan QR Perangkat WhatsApp
              </h2>
            </div>

            {sessionStatus === "ready" ? (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-6 text-center">
                <CheckCircle2 className="mx-auto size-10 text-emerald-600" aria-hidden="true" />
                <p className="mt-2 font-display text-sm font-semibold text-foreground">
                  WhatsApp Siap Mengirim Produk
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Sesi aktif pada nomor +{data.session?.phone}. Aktifkan pengiriman otomatis pada
                  tab Aturan &amp; Template.
                </p>
              </div>
            ) : liveQr ? (
              <div className="flex flex-col items-center rounded-xl border border-border bg-white p-4">
                <img
                  src={liveQr}
                  alt="Kode QR untuk menautkan WhatsApp OpenWA"
                  className="aspect-square w-full max-w-[248px] object-contain"
                />
                <p className="mt-3 text-center text-xs text-slate-600">
                  Buka WhatsApp di HP &gt; Menu &gt; Perangkat Tertaut &gt; Tautkan Perangkat. QR
                  diperbarui otomatis tiap 4 detik.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
                <QrCode className="mx-auto size-9 text-muted-foreground/60" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-foreground">QR belum aktif</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Klik tombol <strong>Mulai Sesi &amp; Tampilkan QR</strong> di sebelah kiri untuk
                  memunculkan kode QR baru.
                </p>
              </div>
            )}

            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Panduan Anti-Ban OpenWA (Wajib Diperhatikan)
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                <li>
                  Gunakan <strong>nomor WhatsApp khusus</strong> (bukan nomor pribadi utama).
                </li>
                <li>
                  Engine <code>baileys</code> dijalankan dengan <code>SEND_PACING_ENABLED=true</code>{" "}
                  dan <code>SIMULATE_TYPING=true</code> serta pra-cek nomor terdaftar.
                </li>
                <li>
                  Sistem hanya mengirim pesan transaksional ke pembeli yang baru order setelah WA
                  diaktifkan (tidak pernah mengirim ke riwayat pesanan lama).
                </li>
              </ul>
            </div>
          </section>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 2: ATURAN PENGIRIMAN & TEMPLATE PESAN                         */}
      {/* ================================================================= */}
      {tab === "templates" ? (
        <form
          aria-labelledby="wa-config-heading"
          onSubmit={handleSaveForm}
          className="grid gap-6 lg:grid-cols-12"
        >
          <section className="space-y-5 rounded-xl border border-border bg-card p-5 lg:col-span-7">
            <div>
              <h2 id="wa-config-heading" className="font-display text-base font-semibold text-foreground">
                Aturan Otomasi Pengiriman Produk ke WhatsApp
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Nomor tujuan diambil dari kolom Nomor WhatsApp di Pengaturan Profil pembeli.
              </p>
            </div>

            <fieldset className="space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Status &amp; Pemicu Event
              </legend>

              <label
                htmlFor="wa-enabled"
                className="flex cursor-pointer items-center justify-between gap-3 py-1"
              >
                <div>
                  <span className="block text-sm font-semibold text-foreground">
                    Aktifkan Pengiriman WhatsApp Otomatis
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Hanya memproses order baru sejak fitur diaktifkan (aman dari spam order lama).
                  </span>
                </div>
                <Switch
                  id="wa-enabled"
                  checked={enabled}
                  disabled={!canManage}
                  onCheckedChange={setEnabled}
                />
              </label>

              <div className="border-t border-border/70 pt-3">
                <label
                  htmlFor="wa-on-paid"
                  className="flex cursor-pointer items-center justify-between gap-3 py-1"
                >
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      1. Kirim Konfirmasi Pembayaran Lunas
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Terkirim segera setelah QRIS, Saldo Ebrystore, atau transfer manual sah.
                    </span>
                  </div>
                  <Switch
                    id="wa-on-paid"
                    checked={sendOnOrderPaid}
                    disabled={!canManage}
                    onCheckedChange={setSendOnOrderPaid}
                  />
                </label>
              </div>

              <div className="border-t border-border/70 pt-3">
                <label
                  htmlFor="wa-on-ready"
                  className="flex cursor-pointer items-center justify-between gap-3 py-1"
                >
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      2. Kirim Produk Digital saat Siap (Instan / Lhie / Backfill Stok)
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Menyertakan kode/akun atau ringkasan file + tautan unduh resmi Dashboard.
                    </span>
                  </div>
                  <Switch
                    id="wa-on-ready"
                    checked={sendOnDigitalReady}
                    disabled={!canManage}
                    onCheckedChange={setSendOnDigitalReady}
                  />
                </label>
              </div>

              <div className="border-t border-border/70 pt-3">
                <label
                  htmlFor="wa-creds"
                  className="flex cursor-pointer items-center justify-between gap-3 py-1"
                >
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      Sertakan Detail Kode Voucher / Akun Langsung di Pesan WA
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Jika dimatikan, WA hanya mengirim link aman menuju Dashboard Pesanan. File
                      unduhan selalu memakai link resmi agar kuota &amp; proteksi refund terjaga.
                    </span>
                  </div>
                  <Switch
                    id="wa-creds"
                    checked={sendCredentialsInWa}
                    disabled={!canManage}
                    onCheckedChange={setSendCredentialsInWa}
                  />
                </label>
              </div>

              <div className="border-t border-border/70 pt-3">
                <label
                  htmlFor="wa-on-service"
                  className="flex cursor-pointer items-center justify-between gap-3 py-1"
                >
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      3. Kirim Notifikasi saat Hasil Jasa Dikirim Seller
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Mengabari pembeli jasa marketplace untuk segera meninjau hasil pengerjaan.
                    </span>
                  </div>
                  <Switch
                    id="wa-on-service"
                    checked={sendOnServiceDelivered}
                    disabled={!canManage}
                    onCheckedChange={setSendOnServiceDelivered}
                  />
                </label>
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <Label htmlFor="wa-session-name">Nama Sesi OpenWA</Label>
              <Input
                id="wa-session-name"
                name="sessionName"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                pattern="^[a-zA-Z0-9-]{3,50}$"
                required
                disabled={!canManage}
                className="min-h-11 font-mono"
              />
            </div>

            <div className="space-y-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Template Pesan</h3>
                <div className="flex flex-wrap gap-1.5">
                  {WA_TEMPLATE_VARIABLES.map((v) => (
                    <Badge key={v.token} variant="secondary" className="font-mono text-[10px]">
                      {v.token}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-paid">Template 1: Pembayaran Lunas (`order.paid`)</Label>
                <Textarea
                  id="tpl-paid"
                  name="templateOrderPaid"
                  rows={6}
                  value={tplPaid}
                  onChange={(e) => setTplPaid(e.target.value)}
                  disabled={!canManage}
                  required
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-digital">Template 2: Produk Digital Siap (`digital.ready`)</Label>
                <Textarea
                  id="tpl-digital"
                  name="templateDigitalReady"
                  rows={7}
                  value={tplDigital}
                  onChange={(e) => setTplDigital(e.target.value)}
                  disabled={!canManage}
                  required
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tpl-service">Template 3: Hasil Jasa Dikirim (`service.delivered`)</Label>
                <Textarea
                  id="tpl-service"
                  name="templateServiceDelivered"
                  rows={5}
                  value={tplService}
                  onChange={(e) => setTplService(e.target.value)}
                  disabled={!canManage}
                  required
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button type="submit" disabled={!canManage || saveMut.isPending} className="min-h-11">
                {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan WhatsApp"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!canManage}
                onClick={() => {
                  setTplPaid(DEFAULT_WA_TEMPLATES.order_paid);
                  setTplDigital(DEFAULT_WA_TEMPLATES.digital_ready);
                  setTplService(DEFAULT_WA_TEMPLATES.service_delivered);
                }}
              >
                Reset ke Template Default
              </Button>
            </div>
          </section>

          {/* Pratinjau Langsung Chat WhatsApp */}
          <aside className="space-y-3 rounded-xl border border-border bg-card p-5 lg:col-span-5">
            <div className="flex items-center gap-2">
              <MessageSquare className="size-4 text-primary" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-foreground">
                Pratinjau Pesan Kirim Produk
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Simulasi tampilan pesan WhatsApp yang diterima pembeli ketika produk digital siap.
            </p>
            <div className="rounded-2xl border border-emerald-600/25 bg-emerald-950/5 p-4 dark:bg-emerald-950/30">
              <div className="rounded-xl rounded-tl-sm bg-card p-3.5 text-xs leading-relaxed text-foreground shadow-xs whitespace-pre-wrap">
                {previewDigitalMsg}
              </div>
            </div>
          </aside>
        </form>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 3: TES KIRIM & LOG PENGIRIMAN IDEMPOTEN                       */}
      {/* ================================================================= */}
      {tab === "logs" ? (
        <div className="space-y-6">
          <form
            aria-labelledby="wa-test-heading"
            onSubmit={handleTestSubmit}
            className="rounded-xl border border-border bg-card p-5"
          >
            <h2 id="wa-test-heading" className="font-display text-base font-semibold text-foreground">
              Uji Kirim Pesan WhatsApp
            </h2>
            <p id="wa-test-help" className="mt-0.5 text-xs text-muted-foreground">
              Sistem mengecek apakah nomor terdaftar di WhatsApp terlebih dahulu sebelum mengirim.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Label htmlFor="wa-test-phone">Nomor Tujuan</Label>
                <Input
                  id="wa-test-phone"
                  name="testPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="wa-test-help"
                  placeholder="081234567890"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  required
                  className="mt-1 min-h-11"
                />
              </div>
              <div className="sm:col-span-6">
                <Label htmlFor="wa-test-message">Isi Pesan Uji</Label>
                <Input
                  id="wa-test-message"
                  name="testMessage"
                  value={testMsg}
                  onChange={(e) => setTestMsg(e.target.value)}
                  required
                  className="mt-1 min-h-11"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <Button
                  type="submit"
                  disabled={!canManage || !data.health.ok || testMut.isPending}
                  className="min-h-11 w-full"
                >
                  <Send className="mr-1.5 size-4" aria-hidden="true" />
                  {testMut.isPending ? "Mengirim..." : "Kirim Tes"}
                </Button>
              </div>
            </div>
          </form>

          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Riwayat Pengiriman Pesanan ke WhatsApp
                </h2>
                <p className="text-xs text-muted-foreground">
                  Nomor ter-masking dan tidak menyimpan password akun atau kode lisensi dalam log.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "sent", "failed", "skipped"] as const).map((f) => (
                  <Button
                    key={f}
                    type="button"
                    size="sm"
                    variant={logFilter === f ? "default" : "outline"}
                    onClick={() => setLogFilter(f)}
                  >
                    {f === "all"
                      ? "Semua"
                      : f === "sent"
                        ? "Terkirim"
                        : f === "failed"
                          ? "Gagal"
                          : "Dilewati"}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!canManage || resendMut.isPending}
                  onClick={() => resendMut.mutate({ runSweep: true })}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  Sapuan Kirim Sekarang
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Pesanan &amp; Event</th>
                    <th className="px-4 py-3 font-semibold">Nomor Tujuan</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Waktu</th>
                    <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredLogs.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={5}
                      message="Belum ada riwayat pengiriman WhatsApp pada filter ini."
                    />
                  ) : (
                    filteredLogs.map((row) => (
                      <tr key={row.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-foreground">
                            {row.order_number ?? row.entity_id.slice(0, 8)}
                          </p>
                          <p className="text-muted-foreground">
                            {EVENT_LABELS[row.event] ?? row.event}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-foreground">
                          {row.recipient_phone_masked}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              row.status === "sent"
                                ? "default"
                                : row.status === "failed"
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {row.status} ({row.attempts}x)
                          </Badge>
                          {row.error ? (
                            <p className="mt-1 max-w-xs truncate font-mono text-[11px] text-muted-foreground">
                              {row.error}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-muted-foreground">
                          {formatDateTime(row.sent_at ?? row.created_at)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.status !== "sent" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || resendMut.isPending}
                              onClick={() => resendMut.mutate({ logId: row.id })}
                            >
                              <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                              Kirim Ulang
                            </Button>
                          ) : (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
