import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Eye,
  Link2,
  LogOut,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  UserCheck,
  Webhook,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminTableEmptyRow, StatStrip, StatusTabs } from "@/components/admin/admin-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  controlWaCsSession,
  listWaRouterModels,
  loadWaCommerceAdmin,
  loadWaCsSessionMessages,
  saveWaCommerceConfig,
  setWaCsSessionMode,
  syncWaCommerceWebhook,
  testWaCommerceAiReply,
  type WaCommerceAdminSnapshotDTO,
} from "@/lib/wa-commerce-admin.functions";
import type { WaBotMode, WaCsSessionMode, WaCsSessionRowDTO } from "@/lib/wa-commerce-copy";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

const MODE_BADGE: Record<WaCsSessionMode, { label: string; cls: string }> = {
  ai_active: {
    label: "AI Aktif",
    cls: "border-success/35 bg-success/10 text-success",
  },
  human_handover: {
    label: "Butuh Admin",
    cls: "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning",
  },
  muted: {
    label: "Dijeda",
    cls: "border-border bg-muted text-muted-foreground",
  },
  blocked_loop: {
    label: "Anti-Loop",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function WaCommerceTab({
  canManage,
  data,
  onRefetch,
  isFetching,
}: {
  canManage: boolean;
  data: WaCommerceAdminSnapshotDTO;
  onRefetch: () => void;
  isFetching: boolean;
}) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveWaCommerceConfig);
  const controlSessionFn = useServerFn(controlWaCsSession);
  const webhookFn = useServerFn(syncWaCommerceWebhook);
  const setModeFn = useServerFn(setWaCsSessionMode);
  const loadMsgsFn = useServerFn(loadWaCsSessionMessages);
  const listModelsFn = useServerFn(listWaRouterModels);
  const testAiFn = useServerFn(testWaCommerceAiReply);

  const [enabled, setEnabled] = useState(data.config.enabled);
  const [csSessionName, setCsSessionName] = useState(data.config.cs_session_name);
  const [botMode, setBotMode] = useState<WaBotMode>(data.config.bot_mode ?? "menu_only");
  const [menuWelcomeText, setMenuWelcomeText] = useState(data.config.menu_welcome_text ?? "");
  const [aiModel, setAiModel] = useState(data.config.ai_model ?? "");
  const [routerModels, setRouterModels] = useState<string[]>([]);
  const [simPrompt, setSimPrompt] = useState("menu");
  const [simMenuState, setSimMenuState] = useState<Record<string, unknown> | undefined>(undefined);
  const [simResult, setSimResult] = useState<{
    reply: string;
    modelUsed: string;
    toolsUsed: string[];
    durationMs: number;
  } | null>(null);
  const [sendPreviewImg, setSendPreviewImg] = useState(data.config.send_product_preview_images);
  const [allowDigitalCheckout, setAllowDigitalCheckout] = useState(data.config.allow_wa_digital_checkout);
  const [allowServiceGuide, setAllowServiceGuide] = useState(data.config.allow_wa_service_guidance);
  const [debounceSec, setDebounceSec] = useState(String(Math.round(data.config.debounce_ms / 1000)));
  const [muteMinutes, setMuteMinutes] = useState(String(data.config.human_takeover_mute_minutes));
  const [maxRepliesHour, setMaxRepliesHour] = useState(String(data.config.max_replies_per_hour));
  const [brandNotes, setBrandNotes] = useState(data.config.brand_notes);
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [sessionFilter, setSessionFilter] = useState<"all" | "ai_active" | "human_handover" | "muted">("all");
  const [inspectSession, setInspectSession] = useState<WaCsSessionRowDTO | null>(null);
  const [statusNote, setStatusNote] = useState("");

  useEffect(() => {
    setEnabled(data.config.enabled);
    setCsSessionName(data.config.cs_session_name);
    setBotMode(data.config.bot_mode ?? "menu_only");
    setMenuWelcomeText(data.config.menu_welcome_text ?? "");
    setAiModel(data.config.ai_model ?? "");
    setSendPreviewImg(data.config.send_product_preview_images);
    setAllowDigitalCheckout(data.config.allow_wa_digital_checkout);
    setAllowServiceGuide(data.config.allow_wa_service_guidance);
    setDebounceSec(String(Math.round(data.config.debounce_ms / 1000)));
    setMuteMinutes(String(data.config.human_takeover_mute_minutes));
    setMaxRepliesHour(String(data.config.max_replies_per_hour));
    setBrandNotes(data.config.brand_notes);
  }, [data.config.updated_at]);

  const msgsQ = useQuery({
    queryKey: ["admin-wa-commerce-messages", inspectSession?.id],
    queryFn: () => loadMsgsFn({ data: { sessionId: inspectSession!.id } }),
    enabled: Boolean(inspectSession?.id),
  });

  const saveMut = useMutation({
    mutationFn: () => {
      const debMs = Math.max(1500, Math.min(15000, Math.round(Number(debounceSec) * 1000) || 4000));
      const muteMin = Math.max(5, Math.min(240, Math.round(Number(muteMinutes)) || 30));
      const maxHr = Math.max(3, Math.min(60, Math.round(Number(maxRepliesHour)) || 20));
      return saveFn({
        data: {
          enabled,
          cs_session_name: csSessionName.trim(),
          send_product_preview_images: sendPreviewImg,
          allow_wa_digital_checkout: allowDigitalCheckout,
          allow_wa_service_guidance: allowServiceGuide,
          debounce_ms: debMs,
          human_takeover_mute_minutes: muteMin,
          max_replies_per_hour: maxHr,
          brand_notes: brandNotes,
          ai_model: aiModel.trim(),
          bot_mode: botMode,
          menu_welcome_text: menuWelcomeText,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success("Konfigurasi WA Commerce & CS disimpan.");
      setStatusNote("Konfigurasi WA Commerce & CS berhasil disimpan.");
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan konfigurasi WA Commerce.")),
  });

  const sessionMut = useMutation({
    mutationFn: (payload: { action: "start" | "stop" | "logout" | "pairing_code"; phoneNumber?: string }) =>
      controlSessionFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      if ("pairingCode" in res && res.pairingCode) {
        setPairingCode(res.pairingCode);
      }
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal memproses aksi sesi CS.")),
  });

  const webhookMut = useMutation({
    mutationFn: (payload: { action: "register" | "test" | "remove"; webhookId?: string }) =>
      webhookFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.message || res.error || "Aksi webhook gagal.");
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal menyinkronkan webhook OpenWA.")),
  });

  const modeMut = useMutation({
    mutationFn: (payload: { sessionId: string; mode: "ai_active" | "human_handover" | "muted" }) =>
      setModeFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Mode sesi chat diperbarui.");
      void qc.invalidateQueries({ queryKey: ["admin-wa-commerce"] });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal mengubah mode sesi chat.")),
  });

  const modelsMut = useMutation({
    mutationFn: () => listModelsFn(),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRouterModels(res.models);
      toast.success(`${res.models.length} model 9Router berhasil dimuat.`);
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal memuat daftar model 9Router.")),
  });

  const simMut = useMutation({
    mutationFn: () =>
      testAiFn({
        data: {
          message: simPrompt.trim(),
          modelOverride: aiModel.trim(),
          botModeOverride: botMode,
          ...(simMenuState ? { menuState: simMenuState } : {}),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if ("nextMenuState" in res && res.nextMenuState) {
        setSimMenuState(res.nextMenuState as Record<string, unknown>);
      }
      setSimResult({
        reply: res.reply,
        modelUsed: res.modelUsed,
        toolsUsed: res.toolsUsed,
        durationMs: res.durationMs,
      });
    },
    onError: (err) => toast.error(toSafeUiErrorMessage(err, "Gagal menguji balasan bot.")),
  });

  const filteredSessions = useMemo(() => {
    if (sessionFilter === "all") return data.sessions;
    if (sessionFilter === "muted") {
      return data.sessions.filter((s) => s.mode === "muted" || s.mode === "blocked_loop");
    }
    return data.sessions.filter((s) => s.mode === sessionFilter);
  }, [data.sessions, sessionFilter]);

  const activeWebhook = data.webhooks.find((w) => w.url === data.expectedWebhookUrl && w.active) ?? null;

  function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!/^[a-zA-Z0-9-]{3,50}$/.test(csSessionName.trim())) {
      toast.error("Nama sesi CS harus 3-50 karakter (huruf, angka, atau tanda hubung).");
      return;
    }
    saveMut.mutate();
  }

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" className="sr-only">
        {statusNote}
      </div>

      {!data.schemaReady ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-semibold text-warning-foreground dark:text-warning">
            Migrasi database WA Commerce belum diterapkan
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Jalankan migrasi <code>20261210100000_wa_commerce_and_social_receipts.sql</code> di Supabase agar
            konfigurasi, sesi chat, guest checkout, dan antrean struk Instagram aktif penuh.
          </p>
        </div>
      ) : null}

      {data.schemaReady && data.config.enabled && !activeWebhook ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-semibold text-warning-foreground dark:text-warning">
            Webhook OpenWA belum terdaftar pada sesi CS
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            WA Commerce sudah aktif, namun pesan masuk WhatsApp belum akan diteruskan ke AI CS sebelum tombol{" "}
            <strong>Daftarkan Webhook</strong> di bawah berhasil dipasang.
          </p>
        </div>
      ) : null}

      <StatStrip
        items={[
          {
            label: "Status WA Commerce",
            value: data.config.enabled ? "Aktif" : "Nonaktif",
            hint: `Sesi khusus: ${data.config.cs_session_name}`,
            tone: data.config.enabled ? "success" : "neutral",
          },
          {
            label: "Sesi AI Aktif",
            value: String(data.sessionStats.aiActive),
            hint: `Total ${data.sessionStats.total} chat terekam`,
            tone: "neutral",
          },
          {
            label: "Butuh Admin",
            value: String(data.sessionStats.humanHandover),
            hint: "Auto-mute saat admin balas manual / eskalasi",
            tone: data.sessionStats.humanHandover > 0 ? "warning" : "neutral",
          },
          {
            label: "Order Guest WA",
            value: String(data.sessionStats.waOrdersCount),
            hint: "Checkout digital QRIS langsung di WhatsApp",
            tone: "success",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Kiri: Sesi Khusus CS (`ebrystore-cs`) & Webhook OpenWA */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Sesi Khusus CS (Terpisah dari Notifikasi Order)
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Memisahkan nomor CS (<code>{data.config.cs_session_name}</code>) menjaga nomor notifikasi
                transaksi tetap aman dari pembatasan WhatsApp.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRefetch}
              disabled={isFetching}
            >
              <RefreshCw className={cn("mr-1.5 size-3.5", isFetching && "animate-spin")} aria-hidden="true" />
              Segarkan
            </Button>
          </div>

          <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <div>
              <span className="text-muted-foreground">Status Sesi CS</span>
              <p className="mt-0.5 font-semibold text-foreground">
                {data.csSession ? data.csSession.status : "Belum dibuat"}
              </p>
            </div>
            <div>
              <span className="text-muted-foreground">Nomor Terhubung</span>
              <p className="mt-0.5 font-mono font-semibold text-foreground">
                {data.csSession?.phone || "-"}
              </p>
            </div>
            <div>
              <span className="text-muted-foreground">OPENWA_WEBHOOK_SECRET</span>
              <p className="mt-0.5 font-semibold text-foreground">
                {data.webhookSecretConfigured ? (
                  <span className="text-success">Terpasang (HMAC Aktif)</span>
                ) : (
                  <span className="text-destructive">Belum disetel di .env VPS</span>
                )}
              </p>
            </div>
            <div>
              <span className="text-muted-foreground">Webhook OpenWA</span>
              <p className="mt-0.5 font-semibold text-foreground">
                {activeWebhook ? (
                  <span className="text-success">Terdaftar &amp; Aktif</span>
                ) : (
                  <span className="text-warning-foreground dark:text-warning">Belum terdaftar</span>
                )}
              </p>
            </div>
          </div>

          {data.csSession?.restriction ? (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Peringatan Pembatasan WhatsApp</p>
                <p className="mt-0.5">{data.csSession.restriction.message || "Akun CS sedang dibatasi."}</p>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!canManage || sessionMut.isPending}
              onClick={() => sessionMut.mutate({ action: "start" })}
            >
              <PlayCircle className="mr-1.5 size-4" aria-hidden="true" />
              Nyalakan Sesi CS
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canManage || sessionMut.isPending || !data.csSession}
              onClick={() => sessionMut.mutate({ action: "stop" })}
            >
              <Square className="mr-1.5 size-3.5" aria-hidden="true" />
              Hentikan
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManage || sessionMut.isPending || !data.csSession}
                >
                  <LogOut className="mr-1.5 size-3.5" aria-hidden="true" />
                  Logout Sesi CS
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Putuskan Tautan Sesi CS?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Perangkat WhatsApp pada sesi <code>{data.config.cs_session_name}</code> akan keluar dan
                    perlu scan QR atau pairing ulang untuk kembali melayani chat pembeli.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
                  <AlertDialogAction onClick={() => sessionMut.mutate({ action: "logout" })}>
                    Ya, Logout Sesi CS
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          {data.csQrCode ? (
            <div className="rounded-lg border border-border bg-background p-4 text-center">
              <p className="mb-2 flex items-center justify-center gap-1.5 text-xs font-medium text-foreground">
                <QrCode className="size-4" aria-hidden="true" />
                Scan QR untuk menautkan nomor khusus CS
              </p>
              <img
                src={data.csQrCode}
                alt="QR Code pairing sesi WhatsApp CS"
                className="mx-auto size-52 rounded-md border border-border bg-white p-2"
              />
            </div>
          ) : null}

          <form
            className="flex flex-wrap items-end gap-2 border-t border-border pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              sessionMut.mutate({ action: "pairing_code", phoneNumber: pairingPhone });
            }}
          >
            <div className="min-w-[180px] flex-1 space-y-1">
              <Label htmlFor="wa-cs-pairing-phone" className="text-xs">
                Alternatif 8-Digit Pairing Code (Nomor CS)
              </Label>
              <Input
                id="wa-cs-pairing-phone"
                value={pairingPhone}
                onChange={(e) => setPairingPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                disabled={!canManage}
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!canManage || sessionMut.isPending || !pairingPhone.trim()}
            >
              <Link2 className="mr-1.5 size-3.5" aria-hidden="true" />
              Minta Kode
            </Button>
          </form>

          {pairingCode ? (
            <p className="rounded-lg border border-info/35 bg-info/10 px-3 py-2 font-mono text-sm font-semibold text-info">
              Kode Pairing CS: {pairingCode}
            </p>
          ) : null}

          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">Sinkronisasi Webhook Masuk OpenWA</p>
            <p className="break-all font-mono text-[11px] text-muted-foreground">
              {data.expectedWebhookUrl}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canManage || webhookMut.isPending || !data.webhookSecretConfigured}
                onClick={() => webhookMut.mutate({ action: "register" })}
              >
                <Webhook className="mr-1.5 size-3.5" aria-hidden="true" />
                {activeWebhook ? "Pasang Ulang Webhook" : "Daftarkan Webhook"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canManage || webhookMut.isPending || !activeWebhook}
                onClick={() => webhookMut.mutate({ action: "test", webhookId: activeWebhook?.id })}
              >
                <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Uji Webhook
              </Button>
              {activeWebhook ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" size="sm" variant="outline" disabled={!canManage || webhookMut.isPending}>
                      <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                      Hapus
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Hapus Webhook WA Commerce?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Pesan pembeli yang masuk ke sesi CS tidak akan diteruskan lagi ke Ebrystore hingga
                        webhook didaftarkan kembali.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => webhookMut.mutate({ action: "remove", webhookId: activeWebhook.id })}
                      >
                        Ya, Hapus Webhook
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
            </div>
          </div>
        </section>

        {/* Kanan: Pengaturan Perilaku WA Commerce, Guest Checkout & Anti-Ban */}
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-6">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Kontrol WA Commerce, Guest Checkout &amp; Anti-Ban
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Balasan manusiawi anti-slop, foto produk sebelum bayar, dan pagar pembatasan ritme Baileys.
                </p>
              </div>
              <Switch
                aria-label="Aktifkan WA Commerce dan CS"
                checked={enabled}
                onCheckedChange={setEnabled}
                disabled={!canManage}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wa-cs-session-name" className="text-xs">
                Nama Sesi OpenWA Khusus CS
              </Label>
              <Input
                id="wa-cs-session-name"
                value={csSessionName}
                onChange={(e) => setCsSessionName(e.target.value)}
                placeholder="ebrystore-cs"
                disabled={!canManage}
              />
            </div>

            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
              <div className="space-y-1">
                <Label htmlFor="wa-cs-bot-mode" className="text-xs font-semibold text-foreground">
                  Mode Bot WhatsApp
                </Label>
                <select
                  id="wa-cs-bot-mode"
                  value={botMode}
                  onChange={(e) => setBotMode(e.target.value as WaBotMode)}
                  disabled={!canManage}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="menu_only">
                    Full Menu Bot (Navigasi Angka 1-6, Foto, BELI QRIS, BATAL · 0 Token AI)
                  </option>
                  <option value="hybrid">
                    Hybrid (Menu Angka 1-6 Instan + AI 9Router untuk Pertanyaan Bebas)
                  </option>
                  <option value="ai_only">
                    AI 9Router Penuh (Percakapan Bebas; ketik MENU untuk buka menu)
                  </option>
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Menu 1-6 aktif otomatis: 1 Produk Digital, 2 Jasa &amp; Rekber, 3 Cek/Batal Order, 4 Stok Ready &amp;
                  Promo, 5 Panduan &amp; Garansi, 6 Hubungi Admin. Ketik 0/MENU kapan saja untuk kembali.
                </p>
              </div>

              <div className="space-y-1 border-t border-border pt-2.5">
                <Label htmlFor="wa-cs-menu-welcome" className="text-xs">
                  Teks Sapaan Menu Utama (Opsional)
                </Label>
                <Textarea
                  id="wa-cs-menu-welcome"
                  rows={2}
                  value={menuWelcomeText}
                  onChange={(e) => setMenuWelcomeText(e.target.value)}
                  placeholder="Halo kak, selamat datang di Ebrystore. Balas angka di bawah ini ya:"
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">Otak AI 9Router (Khusus Mode Hybrid / AI)</p>
                  <p className="break-all font-mono text-[11px] text-muted-foreground">
                    {data.aiRouter.baseUrl}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    data.aiRouter.hasApiKey && !data.aiRouter.killSwitch
                      ? "border-success/35 bg-success/10 text-success"
                      : "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning",
                  )}
                >
                  {data.aiRouter.killSwitch
                    ? "Kill-Switch Aktif"
                    : data.aiRouter.hasApiKey
                      ? `Aktif: ${data.aiRouter.effectiveModel}`
                      : "API Key Belum Ada"}
                </Badge>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1 space-y-1">
                  <Label htmlFor="wa-cs-ai-model" className="text-xs">
                    Model 9Router WA CS (kosong = ikut default {data.aiRouter.defaultModel})
                  </Label>
                  {routerModels.length > 0 ? (
                    <select
                      id="wa-cs-ai-model"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      disabled={!canManage}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="">Ikuti default AI System ({data.aiRouter.defaultModel})</option>
                      {routerModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id="wa-cs-ai-model"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      placeholder={`Kosongkan untuk default (${data.aiRouter.defaultModel}) atau mis. cx/gpt-6-luna[1m]`}
                      disabled={!canManage}
                    />
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={modelsMut.isPending || !data.aiRouter.hasApiKey}
                  onClick={() => modelsMut.mutate()}
                >
                  <RefreshCw className={cn("mr-1.5 size-3.5", modelsMut.isPending && "animate-spin")} aria-hidden="true" />
                  Muat Model 9Router
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                AI 9Router otomatis memanggil katalog produk/jasa live, artikel bantuan rekber, pengiriman foto, dan
                guest checkout QRIS dengan konteks sesi aktif serta fallback antar-model.
              </p>
            </div>

            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-foreground">Kirim Foto Produk Sebelum Bayar</p>
                  <p className="text-[11px] text-muted-foreground">
                    Kirim pratinjau JPEG (via sharp) saat pembeli tanya detail atau contoh produk/jasa.
                  </p>
                </div>
                <Switch
                  aria-label="Kirim foto produk sebelum bayar"
                  checked={sendPreviewImg}
                  onCheckedChange={setSendPreviewImg}
                  disabled={!canManage}
                />
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">Guest Checkout Digital + QRIS di WA</p>
                  <p className="text-[11px] text-muted-foreground">
                    Pembeli langsung pesan tanpa daftar akun, terima gambar QRIS, lalu produk otomatis dikirim
                    begitu lunas.
                  </p>
                </div>
                <Switch
                  aria-label="Aktifkan guest checkout digital di WhatsApp"
                  checked={allowDigitalCheckout}
                  onCheckedChange={setAllowDigitalCheckout}
                  disabled={!canManage}
                />
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">Panduan &amp; Link Rekber Jasa/Akademik</p>
                  <p className="text-[11px] text-muted-foreground">
                    Tampilkan paket, contoh karya, dan tautan checkout rekber resmi Ebrystore.
                  </p>
                </div>
                <Switch
                  aria-label="Aktifkan panduan jasa di WhatsApp"
                  checked={allowServiceGuide}
                  onCheckedChange={setAllowServiceGuide}
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="wa-cs-debounce" className="text-xs">
                  Debounce Chat (detik)
                </Label>
                <Input
                  id="wa-cs-debounce"
                  type="number"
                  min={2}
                  max={15}
                  value={debounceSec}
                  onChange={(e) => setDebounceSec(e.target.value)}
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-cs-mute" className="text-xs">
                  Auto-Mute Admin (menit)
                </Label>
                <Input
                  id="wa-cs-mute"
                  type="number"
                  min={5}
                  max={240}
                  value={muteMinutes}
                  onChange={(e) => setMuteMinutes(e.target.value)}
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-cs-rate" className="text-xs">
                  Maks Balasan/Jam/Chat
                </Label>
                <Input
                  id="wa-cs-rate"
                  type="number"
                  min={3}
                  max={60}
                  value={maxRepliesHour}
                  onChange={(e) => setMaxRepliesHour(e.target.value)}
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="wa-cs-brand-notes" className="text-xs">
                Catatan Tambahan Toko &amp; Jam Operasional (Opsional)
              </Label>
              <Textarea
                id="wa-cs-brand-notes"
                rows={3}
                value={brandNotes}
                onChange={(e) => setBrandNotes(e.target.value)}
                placeholder="Contoh: Jam admin manusia aktif 08.00-22.00 WIB. Garansi produk sesuai deskripsi masing-masing."
                disabled={!canManage}
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={!canManage || saveMut.isPending || !data.schemaReady}>
                {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan WA Commerce"}
              </Button>
            </div>
          </form>

          <div className="mt-4 space-y-2.5 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                Uji Bot Menu / 9Router (Dry-Run Tanpa Kirim WhatsApp)
              </p>
              {simMenuState ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setSimMenuState(undefined);
                    setSimPrompt("menu");
                  }}
                >
                  Reset State Menu
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1 space-y-1">
                <Label htmlFor="wa-cs-sim-input" className="text-xs">
                  Pesan Uji (coba: menu, 1, 4, cari canva, 5, atau BELI)
                </Label>
                <Input
                  id="wa-cs-sim-input"
                  value={simPrompt}
                  onChange={(e) => setSimPrompt(e.target.value)}
                  placeholder="menu"
                  disabled={!canManage || simMut.isPending}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canManage || simMut.isPending || !simPrompt.trim()}
                onClick={() => simMut.mutate()}
              >
                <Bot className="mr-1.5 size-3.5" aria-hidden="true" />
                {simMut.isPending ? "Menguji..." : "Uji Bot"}
              </Button>
            </div>
            {simResult ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <p className="whitespace-pre-wrap text-foreground">{simResult.reply}</p>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  Mesin: {simResult.modelUsed} · {simResult.durationMs} ms · Aksi:{" "}
                  {simResult.toolsUsed.length > 0 ? simResult.toolsUsed.join(", ") : "langsung"}
                </p>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      {/* Daftar Sesi Chat & Eskalasi Real-Time */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Sesi Percakapan &amp; Eskalasi Pembeli
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ambil alih chat kapan saja atau aktifkan kembali AI setelah kendala selesai ditangani.
            </p>
          </div>
          <StatusTabs
            label="Filter status sesi WA Commerce"
            value={sessionFilter}
            onChange={(next) => setSessionFilter(next as typeof sessionFilter)}
            options={[
              { value: "all", label: `Semua (${data.sessionStats.total})` },
              { value: "ai_active", label: `AI Aktif (${data.sessionStats.aiActive})` },
              { value: "human_handover", label: `Butuh Admin (${data.sessionStats.humanHandover})` },
              { value: "muted", label: `Dijeda (${data.sessionStats.mutedOrLoop})` },
            ]}
          />
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Daftar sesi percakapan WhatsApp Commerce"
          className="overflow-x-auto rounded-lg border border-border"
        >
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Pembeli</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Pesan / Catatan Terakhir</th>
                <th className="px-4 py-2.5 font-medium">Aktivitas</th>
                <th className="px-4 py-2.5 text-right font-medium">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredSessions.length === 0 ? (
                <AdminTableEmptyRow colSpan={5} message="Belum ada sesi chat pada filter ini." />
              ) : (
                filteredSessions.map((s) => {
                  const badge = MODE_BADGE[s.mode];
                  return (
                    <tr key={s.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{s.push_name || "Pembeli WA"}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{s.phone_masked}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className={cn("font-medium", badge.cls)}>
                          {badge.label}
                        </Badge>
                        {s.escalation_reason ? (
                          <p className="mt-1 max-w-[200px] truncate text-[11px] text-muted-foreground">
                            {s.escalation_reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="max-w-xs truncate text-foreground">
                          {s.last_message_preview || "-"}
                        </p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {formatDateTime(s.last_message_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectSession(s)}
                          >
                            <Eye className="mr-1 size-3.5" aria-hidden="true" />
                            Riwayat
                          </Button>
                          {s.mode === "ai_active" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || modeMut.isPending}
                              onClick={() =>
                                modeMut.mutate({ sessionId: s.id, mode: "human_handover" })
                              }
                            >
                              <PauseCircle className="mr-1 size-3.5" aria-hidden="true" />
                              Ambil Alih
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || modeMut.isPending}
                              onClick={() => modeMut.mutate({ sessionId: s.id, mode: "ai_active" })}
                            >
                              <Bot className="mr-1 size-3.5" aria-hidden="true" />
                              Aktifkan AI
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Dialog open={Boolean(inspectSession)} onOpenChange={(o) => !o && setInspectSession(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="size-4" aria-hidden="true" />
              Riwayat Chat ({inspectSession?.push_name || inspectSession?.phone_masked})
            </DialogTitle>
            <DialogDescription>
              Log percakapan tersanitasi DLP (tanpa plaintext kode lisensi/akun).
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1 text-xs">
            {msgsQ.isLoading ? (
              <p className="py-6 text-center text-muted-foreground">Memuat riwayat pesan...</p>
            ) : (msgsQ.data?.items ?? []).length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">Belum ada pesan tercatat.</p>
            ) : (
              (msgsQ.data?.items ?? []).map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "rounded-lg border p-2.5",
                    m.direction === "in"
                      ? "border-border bg-muted/35"
                      : "border-primary/25 bg-primary/5",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-semibold uppercase">
                      {m.sender_kind === "buyer" ? (
                        <UserCheck className="size-3" aria-hidden="true" />
                      ) : m.sender_kind === "ai" ? (
                        <Bot className="size-3" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="size-3" aria-hidden="true" />
                      )}
                      {m.sender_kind} ({m.message_type})
                    </span>
                    <span className="tabular-nums">{formatDateTime(m.created_at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-foreground">{m.body_redacted}</p>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
