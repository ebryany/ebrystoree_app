import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";
import {
  controlNataWhatsAppAction,
  deleteNataBotChannelAction,
  getNataNotificationsHub,
  getNataSecuritySuite,
  previewNataEmailAction,
  revokeNataAdminSessionAction,
  saveNataEmailConfigAction,
  saveNataWebsiteSettingsSection,
  saveNataWhatsAppConfigAction,
  sendNataTestEmailAction,
  sendNataTestWhatsAppAction,
  testNataBotChannelAction,
  upsertNataBotChannelAction,
} from "@/lib/natagamestore/admin-suite-system.functions";
import { NataAdminSettingsView } from "../nata-admin-settings";
import { NataAdminShell } from "../nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  NataAdminTabs,
} from "../nata-admin-ui";

/* ── Modul #36: Notifikasi, Email SMTP/Mailgun + Template Struk + WhatsApp OpenWA + Bot Alert ── */
export function NataNotificationsHubModuleView() {
  const [tab, setTab] = useState<"smtp" | "templates" | "whatsapp" | "bots">("smtp");
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [confirmWaLogout, setConfirmWaLogout] = useState(false);
  const [deleteBotTarget, setDeleteBotTarget] = useState<{ id: string; label: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-notifications-hub"],
    queryFn: () => getNataNotificationsHub(),
    staleTime: 15_000,
  });

  // SMTP / Mailgun State
  const [smtpEnabled, setSmtpEnabled] = useState(false);
  const [preset, setPreset] = useState<
    "mailgun" | "sumopod_ssl" | "sumopod" | "gmail" | "brevo" | "resend" | "custom"
  >("mailgun");
  const [smtpHost, setSmtpHost] = useState("smtp.mailgun.org");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpFromEmail, setSmtpFromEmail] = useState("");
  const [smtpFromName, setSmtpFromName] = useState("NataGamestore");
  const [smtpReplyTo, setSmtpReplyTo] = useState("");
  const [ownerAlertEmail, setOwnerAlertEmail] = useState("");
  const [testEmailTo, setTestEmailTo] = useState("");

  // Toggle Notifikasi Email
  const [notifyInapp, setNotifyInapp] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [notifyCreated, setNotifyCreated] = useState(true);
  const [notifyPaid, setNotifyPaid] = useState(true);
  const [notifyCompleted, setNotifyCompleted] = useState(true);
  const [notifyFailed, setNotifyFailed] = useState(true);
  const [notifyRefund, setNotifyRefund] = useState(true);
  const [notifyLowDep, setNotifyLowDep] = useState(true);

  // Template Preview State
  const [tplKey, setTplKey] = useState<
    "order_created" | "payment_received" | "order_completed" | "order_failed" | "refund_completed" | "test_email"
  >("order_completed");
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewSubject, setPreviewSubject] = useState("");

  // WhatsApp OpenWA State
  const [waEnabled, setWaEnabled] = useState(false);
  const [waSessionName, setWaSessionName] = useState("natagamestore-order");
  const [waOwnerPhone, setWaOwnerPhone] = useState("");
  const [waPairingPhone, setWaPairingPhone] = useState("");
  const [waPairingCode, setWaPairingCode] = useState<string | null>(null);
  const [waTestPhone, setWaTestPhone] = useState("");
  const [waTestMsg, setWaTestMsg] = useState(
    "Halo! Ini tes pengiriman WhatsApp Gateway NataGamestore.",
  );
  const [waToggles, setWaToggles] = useState({
    created: true,
    paid: true,
    completed: true,
    failed: true,
    refund: true,
    lowDep: true,
  });

  // Bot Discord / Telegram State
  const [botType, setBotType] = useState<"discord" | "telegram">("discord");
  const [botLabel, setBotLabel] = useState("");
  const [botUrl, setBotUrl] = useState("");
  const [botChatId, setBotChatId] = useState("");

  useEffect(() => {
    if (!data?.ok) return;
    const ec = data.emailConfig;
    setSmtpEnabled(ec.enabled);
    setPreset(ec.providerPreset as any);
    setSmtpHost(ec.smtpHost || "smtp.mailgun.org");
    setSmtpPort(String(ec.smtpPort || 587));
    setSmtpSecure(ec.smtpSecure);
    setSmtpUser(ec.smtpUser);
    setSmtpFromEmail(ec.smtpFromEmail);
    setSmtpFromName(ec.smtpFromName);
    setSmtpReplyTo(ec.smtpReplyTo);
    setOwnerAlertEmail(ec.ownerAlertEmail);
    setNotifyInapp(ec.notifyInappEnabled);
    setNotifyEmail(ec.notifyEmailEnabled);
    setNotifyCreated(ec.notifyOrderCreated);
    setNotifyPaid(ec.notifyPaymentReceived);
    setNotifyCompleted(ec.notifyOrderCompleted);
    setNotifyFailed(ec.notifyOrderFailed);
    setNotifyRefund(ec.notifyRefundUpdated);
    setNotifyLowDep(ec.notifyLowDepositOwner);

    const wc = data.whatsapp?.config;
    if (wc) {
      setWaEnabled(wc.enabled);
      setWaSessionName(wc.sessionName);
      setWaOwnerPhone(wc.ownerAlertPhone);
      setWaToggles({
        created: wc.sendOnOrderCreated,
        paid: wc.sendOnPaymentReceived,
        completed: wc.sendOnOrderCompleted,
        failed: wc.sendOnOrderFailed,
        refund: wc.sendOnRefundCompleted,
        lowDep: wc.sendOnLowDepositOwner,
      });
    }
    setHydrated(true);
  }, [data]);

  const applySmtpPreset = (key: typeof preset) => {
    setPreset(key);
    const presets =
      data?.ok && data.smtpPresets
        ? (data.smtpPresets as Record<string, { host: string; port: number; secure: boolean }>)
        : undefined;
    if (key !== "custom" && presets?.[key]) {
      setSmtpHost(presets[key].host);
      setSmtpPort(String(presets[key].port));
      setSmtpSecure(presets[key].secure);
    }
  };

  const handleSaveEmail = async () => {
    if (!hydrated) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataEmailConfigAction({
        data: {
          enabled: smtpEnabled,
          providerPreset: preset,
          smtpHost,
          smtpPort: Number(smtpPort) || 587,
          smtpSecure,
          smtpUser,
          smtpPassword,
          smtpFromEmail,
          smtpFromName,
          smtpReplyTo,
          notifyInappEnabled: notifyInapp,
          notifyEmailEnabled: notifyEmail,
          notifyOrderCreated: notifyCreated,
          notifyPaymentReceived: notifyPaid,
          notifyOrderCompleted: notifyCompleted,
          notifyOrderFailed: notifyFailed,
          notifyRefundUpdated: notifyRefund,
          notifyLowDepositOwner: notifyLowDep,
          ownerAlertEmail,
        },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) {
        setSmtpPassword("");
        await qc.invalidateQueries({ queryKey: ["nata-notifications-hub"] });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengaturan SMTP." });
    } finally {
      setBusy(false);
    }
  };

  const loadPreview = async (key: typeof tplKey) => {
    setTplKey(key);
    try {
      const res = await previewNataEmailAction({ data: { templateKey: key } });
      if (res.ok) {
        setPreviewSubject(res.subject);
        setPreviewHtml(res.html);
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal memuat pratinjau template email." });
    }
  };

  useEffect(() => {
    if (tab === "templates" && !previewHtml && data?.ok) {
      void loadPreview("order_completed");
    }
  }, [tab, data?.ok]);

  const handleWaControl = async (action: "start" | "stop" | "logout" | "pairing_code") => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await controlNataWhatsAppAction({
        data: action === "pairing_code" ? { action, pairingPhone: waPairingPhone } : { action },
      });
      setMsg({ tone: r.ok ? "good" : "bad", text: r.message });
      if (r.pairingCode) setWaPairingCode(r.pairingCode);
      await refetch();
    } catch {
      setMsg({ tone: "bad", text: "Gagal menghubungi server OpenWA." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWaConfig = async () => {
    if (!hydrated) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await saveNataWhatsAppConfigAction({
        data: {
          enabled: waEnabled,
          sessionName: waSessionName,
          ownerAlertPhone: waOwnerPhone,
          sendOnOrderCreated: waToggles.created,
          sendOnPaymentReceived: waToggles.paid,
          sendOnOrderCompleted: waToggles.completed,
          sendOnOrderFailed: waToggles.failed,
          sendOnRefundCompleted: waToggles.refund,
          sendOnLowDepositOwner: waToggles.lowDep,
        },
      });
      setMsg({ tone: r.ok ? "good" : "bad", text: r.ok ? r.message : r.error });
      if (r.ok) await qc.invalidateQueries({ queryKey: ["nata-notifications-hub"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan pengaturan WhatsApp." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="notifications"
      title="Notifikasi, Email SMTP & WhatsApp Gateway"
      subtitle="Atur pengiriman struk email via SMTP/Mailgun, template transaksional, koneksi WhatsApp OpenWA, dan bot alert owner."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat pusat notifikasi..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat pusat notifikasi"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Hanya Owner yang dapat membuka konfigurasi notifikasi"
          description={data.error}
        />
      ) : (
        <>
          <NataAdminTabs
            ariaLabel="Saluran Notifikasi NataGamestore"
            activeKey={tab}
            onChange={setTab}
            items={[
              { key: "smtp", label: "Email SMTP / Mailgun" },
              { key: "templates", label: "Toggle & Template Email" },
              { key: "whatsapp", label: "WhatsApp Gateway (OpenWA)" },
              { key: "bots", label: "Bot Alert Owner" },
            ]}
          />

          {/* TAB 1: SMTP / MAILGUN */}
          {tab === "smtp" ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="nata-card space-y-4 p-5 lg:col-span-7">
                <div className="flex items-center gap-2 text-sm font-extrabold">
                  <Mail className="h-4 w-4 text-[var(--nata-accent)]" aria-hidden />
                  <span>Konfigurasi SMTP / Mailgun (Terenkripsi AES-256-GCM)</span>
                </div>

                <label className="na-choice-card text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={smtpEnabled}
                    onChange={(e) => setSmtpEnabled(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                  />
                  <span>Aktifkan Pengiriman Email SMTP Khusus NataGamestore</span>
                </label>

                <div className="na-chip-row" role="group" aria-label="Preset SMTP">
                  {(["mailgun", "sumopod_ssl", "sumopod", "gmail", "brevo", "resend", "custom"] as const).map(
                    (p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={preset === p}
                        onClick={() => applySmtpPreset(p)}
                        className="na-chip"
                      >
                        {p === "mailgun"
                          ? "Mailgun (587)"
                          : p === "sumopod_ssl"
                            ? "SumoPod SSL (465)"
                            : p}
                      </button>
                    ),
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <NataAdminField label="SMTP Host">
                    {({ id }) => (
                      <input
                        id={id}
                        value={smtpHost}
                        onChange={(e) => setSmtpHost(e.target.value)}
                        placeholder="smtp.mailgun.org"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Port">
                    {({ id }) => (
                      <input
                        id={id}
                        type="number"
                        value={smtpPort}
                        onChange={(e) => setSmtpPort(e.target.value)}
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="SMTP Username">
                    {({ id }) => (
                      <input
                        id={id}
                        value={smtpUser}
                        onChange={(e) => setSmtpUser(e.target.value)}
                        placeholder="postmaster@natagamestore.com"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField
                    label={`SMTP Password ${data?.ok && data.emailConfig?.hasPassword ? "(Tersimpan)" : ""}`}
                  >
                    {({ id }) => (
                      <input
                        id={id}
                        type="password"
                        autoComplete="new-password"
                        value={smtpPassword}
                        onChange={(e) => setSmtpPassword(e.target.value)}
                        placeholder="Kosongkan bila tidak ingin mengganti"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Email Pengirim (From)">
                    {({ id }) => (
                      <input
                        id={id}
                        type="email"
                        value={smtpFromEmail}
                        onChange={(e) => setSmtpFromEmail(e.target.value)}
                        placeholder="struk@natagamestore.com"
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Nama Pengirim">
                    {({ id }) => (
                      <input
                        id={id}
                        value={smtpFromName}
                        onChange={(e) => setSmtpFromName(e.target.value)}
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Reply-To (Opsional)">
                    {({ id }) => (
                      <input
                        id={id}
                        type="email"
                        value={smtpReplyTo}
                        onChange={(e) => setSmtpReplyTo(e.target.value)}
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Email Alert Owner (Deposit Tipis)">
                    {({ id }) => (
                      <input
                        id={id}
                        type="email"
                        value={ownerAlertEmail}
                        onChange={(e) => setOwnerAlertEmail(e.target.value)}
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                </div>

                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={smtpSecure}
                    onChange={(e) => setSmtpSecure(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Gunakan TLS/SSL Langsung (centang untuk Port 465, matikan untuk Port 587)
                </label>

                <div>
                  <button
                    type="button"
                    disabled={busy || !hydrated}
                    onClick={() => void handleSaveEmail()}
                    className="nata-btn-primary !text-xs"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" aria-hidden />
                    )}
                    Simpan Konfigurasi SMTP
                  </button>
                </div>
              </div>

              <div className="space-y-4 lg:col-span-5">
                <div className="nata-card space-y-3 p-5">
                  <h3 className="text-sm font-extrabold">Tes Kirim Email Struk</h3>
                  <NataAdminField label="Alamat Email Tujuan">
                    {({ id }) => (
                      <input
                        id={id}
                        type="email"
                        value={testEmailTo}
                        onChange={(e) => setTestEmailTo(e.target.value)}
                        placeholder="email-anda@gmail.com"
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <button
                    type="button"
                    disabled={busy || !testEmailTo.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setMsg(null);
                      try {
                        const res = await sendNataTestEmailAction({ data: { to: testEmailTo.trim() } });
                        setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
                        await refetch();
                      } catch {
                        setMsg({ tone: "bad", text: "Gagal mengirim email uji coba." });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="nata-btn-secondary w-full !text-xs"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden />
                    Kirim Email Uji Coba
                  </button>
                </div>

                <div className="nata-card space-y-2 p-5">
                  <h3 className="text-sm font-extrabold">Log Pengiriman Email Terakhir</h3>
                  {(data?.ok ? data.emailLogs ?? [] : []).length === 0 ? (
                    <p className="text-xs text-[var(--nata-muted)]">Belum ada riwayat email keluar.</p>
                  ) : (
                    (data?.ok ? data.emailLogs ?? [] : []).slice(0, 8).map((l: any) => (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-2 border-b border-[var(--nata-border)] pb-1.5 text-xs last:border-none"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold">
                            {l.event_key} · {l.recipient_masked}
                          </div>
                          <div className="truncate text-[10px] text-[var(--nata-muted)]">
                            {l.error_message || l.subject}
                          </div>
                        </div>
                        <NataAdminStatusBadge value={l.status} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 2: TOGGLE NOTIFIKASI & PRATINJAU TEMPLATE STRUK EMAIL */}
          {tab === "templates" ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="nata-card space-y-3 p-5 lg:col-span-5">
                <h2 className="text-sm font-extrabold">Toggle Peristiwa Notifikasi Email</h2>
                <div className="space-y-2 text-xs">
                  {(
                    [
                      [notifyInapp, setNotifyInapp, "Notifikasi In-App Aktif"],
                      [notifyEmail, setNotifyEmail, "Email Transaksi Aktif (Master Switch)"],
                      [notifyCreated, setNotifyCreated, "Email Order Dibuat (Tagihan QRIS)"],
                      [notifyPaid, setNotifyPaid, "Email Pembayaran Diterima"],
                      [notifyCompleted, setNotifyCompleted, "Email Pesanan Selesai (Struk + SN)"],
                      [notifyFailed, setNotifyFailed, "Email Pesanan Gagal / Kendala"],
                      [notifyRefund, setNotifyRefund, "Email Status Refund Diperbarui"],
                      [notifyLowDep, setNotifyLowDep, "Email Peringatan Deposit Menipis ke Owner"],
                    ] as const
                  ).map(([val, setter, label]) => (
                    <label key={label} className="na-choice-card font-semibold">
                      <input
                        type="checkbox"
                        checked={val}
                        onChange={(e) => setter(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || !hydrated}
                  onClick={() => void handleSaveEmail()}
                  className="nata-btn-primary w-full !text-xs"
                >
                  Simpan Toggle Notifikasi
                </button>
              </div>

              <div className="nata-card space-y-3 p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold">
                    Pratinjau Template Email Transaksional & Struk
                  </h2>
                  <select
                    aria-label="Pilih template email untuk pratinjau"
                    value={tplKey}
                    onChange={(e) => void loadPreview(e.target.value as any)}
                    className="nata-input !w-auto !text-xs"
                  >
                    <option value="order_created">Order Dibuat</option>
                    <option value="payment_received">Pembayaran Diterima</option>
                    <option value="order_completed">Pesanan Selesai (Struk SN)</option>
                    <option value="order_failed">Pesanan Gagal</option>
                    <option value="refund_completed">Refund Selesai</option>
                    <option value="test_email">Email Uji Coba</option>
                  </select>
                </div>
                <div className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2 text-xs">
                  <strong>Subjek:</strong> {previewSubject || "Memuat..."}
                </div>
                {/* OWASP Anti-XSS: sandbox="" tanpa allow-scripts */}
                <iframe
                  title="Pratinjau Email Struk NataGamestore"
                  sandbox=""
                  srcDoc={previewHtml}
                  className="h-[420px] w-full rounded-xl border border-[var(--nata-border)] bg-white"
                />
              </div>
            </div>
          ) : null}

          {/* TAB 3: WHATSAPP GATEWAY (OPENWA TERISOLASI) */}
          {tab === "whatsapp" ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="nata-card space-y-4 p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold">
                    <MessageSquare className="h-4 w-4 na-ink-good" aria-hidden />
                    <span>WhatsApp Gateway (OpenWA)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refetch()}
                    aria-label="Segarkan status OpenWA"
                    className="na-icon-btn"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                <div className="space-y-1 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 text-xs">
                  <div>
                    Server OpenWA:{" "}
                    <strong>{data?.ok ? data.whatsapp?.health?.statusText || "Cek status" : "-"}</strong>
                  </div>
                  <div className="flex items-center gap-2">
                    <span>Status Sesi:</span>
                    <NataAdminStatusBadge
                      label={data?.ok ? data.whatsapp?.session?.status || "offline" : "offline"}
                      tone={
                        data?.ok && data.whatsapp?.session?.status === "ready" ? "good" : "warning"
                      }
                    />
                  </div>
                  {data?.ok && data.whatsapp?.session?.phone ? (
                    <div className="nata-mono">Terhubung: {data.whatsapp.session.phone}</div>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleWaControl("start")}
                    className="nata-btn-primary !text-xs"
                  >
                    Mulai Sesi / QR
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleWaControl("stop")}
                    className="nata-btn-secondary !text-xs"
                  >
                    Hentikan
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmWaLogout(true)}
                    className="nata-btn-danger !text-xs"
                  >
                    Logout Perangkat
                  </button>
                </div>

                {data?.ok && data.whatsapp?.qrDataUrl ? (
                  <div className="rounded-xl border border-[var(--nata-border)] bg-white p-3 text-center">
                    <img
                      src={data.whatsapp.qrDataUrl}
                      alt="QR Pairing WhatsApp"
                      width={192}
                      height={192}
                      className="mx-auto h-48 w-48"
                    />
                    <p className="mt-1 text-[11px] font-semibold text-neutral-700">
                      Pindai QR di WhatsApp &gt; Perangkat Tertaut
                    </p>
                  </div>
                ) : null}

                <div className="flex gap-2">
                  <input
                    aria-label="Nomor WhatsApp untuk 8-digit pairing code"
                    value={waPairingPhone}
                    onChange={(e) => setWaPairingPhone(e.target.value)}
                    placeholder="No WA untuk 8-Digit Pairing (08...)"
                    className="nata-input nata-mono !text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !waPairingPhone.trim()}
                    onClick={() => void handleWaControl("pairing_code")}
                    className="nata-btn-secondary shrink-0 !text-xs"
                  >
                    Minta Kode
                  </button>
                </div>
                {waPairingCode ? (
                  <div className="nata-mono rounded-xl border border-[var(--na-good-border)] bg-[var(--na-good-bg)] p-3 text-center text-lg font-extrabold tracking-widest text-[var(--na-good-ink)]">
                    {waPairingCode}
                  </div>
                ) : null}

                <div className="space-y-3 border-t border-[var(--nata-border)] pt-3 text-xs">
                  <label className="na-choice-card font-bold">
                    <input
                      type="checkbox"
                      checked={waEnabled}
                      onChange={(e) => setWaEnabled(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--nata-accent)]"
                    />
                    <span>Aktifkan Pengiriman Otomatis WhatsApp NataGamestore</span>
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <NataAdminField label="Nama Sesi OpenWA">
                      {({ id }) => (
                        <input
                          id={id}
                          value={waSessionName}
                          onChange={(e) => setWaSessionName(e.target.value)}
                          className="nata-input nata-mono !text-xs"
                        />
                      )}
                    </NataAdminField>
                    <NataAdminField label="No WA Owner (Alert Deposit)">
                      {({ id }) => (
                        <input
                          id={id}
                          value={waOwnerPhone}
                          onChange={(e) => setWaOwnerPhone(e.target.value)}
                          placeholder="08..."
                          className="nata-input nata-mono !text-xs"
                        />
                      )}
                    </NataAdminField>
                  </div>

                  {/* 6 Toggle Event WhatsApp (sebelumnya tidak pernah dirender) */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                      Peristiwa Pengiriman WhatsApp Otomatis
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(
                        [
                          ["created", "Order Dibuat (Tagihan QRIS)"],
                          ["paid", "Pembayaran Diterima"],
                          ["completed", "Pesanan Selesai (Struk + SN)"],
                          ["failed", "Pesanan Gagal / Kendala"],
                          ["refund", "Refund Selesai"],
                          ["lowDep", "Alert Deposit Menipis ke Owner"],
                        ] as const
                      ).map(([k, lbl]) => (
                        <label
                          key={k}
                          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-1.5 font-semibold"
                        >
                          <input
                            type="checkbox"
                            checked={waToggles[k]}
                            onChange={(e) =>
                              setWaToggles((prev) => ({ ...prev, [k]: e.target.checked }))
                            }
                            className="h-4 w-4 accent-[var(--nata-accent)]"
                          />
                          <span>{lbl}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy || !hydrated}
                    onClick={() => void handleSaveWaConfig()}
                    className="nata-btn-primary !text-xs"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    Simpan Pengaturan WhatsApp
                  </button>
                </div>
              </div>

              <div className="space-y-4 lg:col-span-6">
                <div className="nata-card space-y-3 p-5">
                  <h3 className="text-sm font-extrabold">Tes Kirim Pesan WhatsApp</h3>
                  <NataAdminField label="Nomor Tujuan">
                    {({ id }) => (
                      <input
                        id={id}
                        value={waTestPhone}
                        onChange={(e) => setWaTestPhone(e.target.value)}
                        placeholder="081234567890"
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <NataAdminField label="Isi Pesan Uji Coba">
                    {({ id }) => (
                      <textarea
                        id={id}
                        rows={2}
                        value={waTestMsg}
                        onChange={(e) => setWaTestMsg(e.target.value)}
                        className="nata-input !text-xs"
                      />
                    )}
                  </NataAdminField>
                  <button
                    type="button"
                    disabled={busy || !waTestPhone.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setMsg(null);
                      try {
                        const r = await sendNataTestWhatsAppAction({
                          data: { phone: waTestPhone, message: waTestMsg },
                        });
                        setMsg({ tone: r.ok ? "good" : "bad", text: r.ok ? r.message : r.error });
                        await refetch();
                      } catch {
                        setMsg({ tone: "bad", text: "Gagal mengirim pesan tes WhatsApp." });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="nata-btn-secondary !text-xs"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden />
                    Kirim Tes WA
                  </button>
                </div>

                <div className="nata-card space-y-2 p-5">
                  <h3 className="text-sm font-extrabold">Log Pengiriman WhatsApp (Nomor Bertopeng)</h3>
                  {(data?.ok ? data.whatsapp?.logs ?? [] : []).length === 0 ? (
                    <p className="text-xs text-[var(--nata-muted)]">Belum ada log WhatsApp keluar.</p>
                  ) : (
                    (data?.ok ? data.whatsapp?.logs ?? [] : []).slice(0, 10).map((l: any) => (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-2 border-b border-[var(--nata-border)] pb-1.5 text-xs last:border-none"
                      >
                        <div className="min-w-0">
                          <div className="nata-mono truncate font-bold">
                            {l.recipient_phone_masked} · {l.event_key}
                          </div>
                          <div className="truncate text-[10px] text-[var(--nata-muted)]">
                            {l.error_message || l.order_invoice || "Terkirim"}
                          </div>
                        </div>
                        <NataAdminStatusBadge value={l.status} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 4: BOT ALERT OWNER (DISCORD / TELEGRAM SSRF-SAFE) */}
          {tab === "bots" ? (
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setMsg(null);
                  try {
                    const r = await upsertNataBotChannelAction({
                      data: {
                        channelType: botType,
                        label: botLabel,
                        endpointUrl: botUrl,
                        chatId: botChatId,
                      },
                    });
                    setMsg({ tone: r.ok ? "good" : "bad", text: r.ok ? r.message : r.error });
                    if (r.ok) {
                      setBotLabel("");
                      setBotUrl("");
                      await refetch();
                    }
                  } catch {
                    setMsg({ tone: "bad", text: "Gagal menyimpan channel bot alert." });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="nata-card space-y-3 p-5 lg:col-span-5"
              >
                <h2 className="text-sm font-extrabold">Tambah Bot Alert Owner (SSRF-Safe)</h2>
                <NataAdminField label="Platform Bot">
                  {({ id }) => (
                    <select
                      id={id}
                      value={botType}
                      onChange={(e) => setBotType(e.target.value as any)}
                      className="nata-input !text-xs"
                    >
                      <option value="discord">Discord Webhook (https://discord.com/api/webhooks/...)</option>
                      <option value="telegram">Telegram Bot (https://api.telegram.org/bot.../sendMessage)</option>
                    </select>
                  )}
                </NataAdminField>
                <NataAdminField label="Nama Channel" required>
                  {({ id }) => (
                    <input
                      id={id}
                      required
                      value={botLabel}
                      onChange={(e) => setBotLabel(e.target.value)}
                      placeholder="Grup Alert Owner"
                      className="nata-input !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="URL Webhook HTTPS Resmi" required>
                  {({ id }) => (
                    <input
                      id={id}
                      required
                      value={botUrl}
                      onChange={(e) => setBotUrl(e.target.value)}
                      placeholder="https://..."
                      className="nata-input nata-mono !text-xs"
                    />
                  )}
                </NataAdminField>
                {botType === "telegram" ? (
                  <NataAdminField label="Telegram Chat ID">
                    {({ id }) => (
                      <input
                        id={id}
                        value={botChatId}
                        onChange={(e) => setBotChatId(e.target.value)}
                        placeholder="-100..."
                        className="nata-input nata-mono !text-xs"
                      />
                    )}
                  </NataAdminField>
                ) : null}
                <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
                  <Plus className="h-4 w-4" aria-hidden />
                  Simpan Bot Alert
                </button>
              </form>

              <div className="space-y-2.5 lg:col-span-7">
                {(data?.ok ? data.botChannels ?? [] : []).length === 0 ? (
                  <NataAdminStateBlock kind="empty" title="Belum ada bot Discord atau Telegram terdaftar" />
                ) : (
                  (data?.ok ? data.botChannels ?? [] : []).map((b: any) => (
                    <div key={b.id} className="nata-card flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-xs font-extrabold">
                          {b.label}{" "}
                          <span className="uppercase text-[var(--nata-accent)]">({b.channel_type})</span>
                        </div>
                        <div className="text-[11px] text-[var(--nata-muted)]">
                          {b.last_test_status || "Belum dites"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              const r = await testNataBotChannelAction({ data: { id: b.id } });
                              setMsg({ tone: r.ok ? "good" : "bad", text: r.message });
                              await refetch();
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                        >
                          Tes Kirim
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteBotTarget({ id: b.id, label: b.label })}
                          aria-label={`Hapus bot ${b.label}`}
                          className="na-icon-btn na-icon-btn-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </>
      )}

      <NataAdminConfirmDialog
        open={confirmWaLogout}
        title="Logout Perangkat WhatsApp OpenWA?"
        description="Sesi WhatsApp akan diputus dan Anda harus memindai ulang QR code atau kode pairing untuk mengirim struk WA otomatis."
        confirmLabel="Ya, Logout Perangkat"
        busy={busy}
        onCancel={() => setConfirmWaLogout(false)}
        onConfirm={async () => {
          setConfirmWaLogout(false);
          await handleWaControl("logout");
        }}
      />

      <NataAdminConfirmDialog
        open={Boolean(deleteBotTarget)}
        title={`Hapus Bot "${deleteBotTarget?.label ?? ""}"?`}
        description="Channel alert ini akan berhenti menerima notifikasi otomatis."
        confirmLabel="Ya, Hapus Bot"
        busy={busy}
        onCancel={() => setDeleteBotTarget(null)}
        onConfirm={async () => {
          if (!deleteBotTarget) return;
          setBusy(true);
          try {
            await deleteNataBotChannelAction({ data: { id: deleteBotTarget.id } });
            setMsg({ tone: "good", text: "Channel bot alert dihapus." });
            await refetch();
          } finally {
            setBusy(false);
            setDeleteBotTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}

/* ── Modul #38: SEO, OpenGraph & Dokumen Legal ── */
export function NataSeoLegalModuleView() {
  return <NataAdminSettingsView initialTab="seo" activeNavKey="seo-legal" />;
}

/* ── Modul #40: Keamanan, Sesi Login Aktif, Mode Maintenance & Audit Log ── */
export function NataSecurityModuleView() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [confirmMaintenance, setConfirmMaintenance] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<{ id: string; label: string } | null>(null);
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-security-suite"],
    queryFn: () => getNataSecuritySuite(),
    staleTime: 15_000,
  });

  const executeToggleMaintenance = async () => {
    if (!data?.ok) return;
    setBusy(true);
    setMsg(null);
    const next = !data.maintenance?.active;
    try {
      const res = await saveNataWebsiteSettingsSection({
        data: {
          section: "maintenance",
          patch: {
            maintenance_active: next,
            maintenance_title: data.maintenance?.title || "Sedang Pemeliharaan Singkat",
            maintenance_message:
              data.maintenance?.message || "NataGamestore sedang pembaruan singkat.",
            maintenance_eta: data.maintenance?.eta || "±15 menit",
          },
        },
      });
      setMsg({
        tone: res.ok ? "good" : "bad",
        text: res.ok ? (next ? "Mode Maintenance diaktifkan." : "Toko dibuka kembali (Live).") : res.error,
      });
      await qc.invalidateQueries({ queryKey: ["nata-security-suite"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal mengubah status maintenance." });
    } finally {
      setBusy(false);
      setConfirmMaintenance(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="security"
      title="Keamanan, Sesi Login & Mode Maintenance"
      subtitle="Cabut sesi admin mencurigakan, aktifkan tutup toko sementara khusus NataGamestore, dan periksa Audit Log OWASP."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat panel keamanan & sesi aktif..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data keamanan"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data && !data.ok && data.forbidden ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Hanya Owner yang dapat membuka Keamanan & Sesi"
          description={data.error}
        />
      ) : (
        <>
          <div className="nata-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-extrabold">
                  Mode Tutup Sementara (Maintenance Khusus NataGamestore)
                </span>
                <NataAdminStatusBadge
                  label={data?.ok && data.maintenance?.active ? "Maintenance Aktif" : "Toko Live"}
                  tone={data?.ok && data.maintenance?.active ? "warning" : "good"}
                />
              </div>
              <div className="text-xs text-[var(--nata-muted)]">
                Hanya menutup sementara storefront NataGamestore (tidak memengaruhi Ebrystore).
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmMaintenance(true)}
              className={
                data?.ok && data.maintenance?.active
                  ? "nata-btn-primary !text-xs"
                  : "nata-btn-danger !text-xs"
              }
            >
              {data?.ok && data.maintenance?.active ? "Buka Toko Kembali" : "Aktifkan Maintenance"}
            </button>
          </div>

          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-extrabold">
              <ShieldCheck className="h-4 w-4 text-[var(--nata-accent)]" aria-hidden />
              Sesi Login Admin Aktif ({data?.ok ? data.sessions?.length ?? 0 : 0})
            </h2>
            <div
              tabIndex={0}
              role="region"
              aria-label="Daftar sesi login admin aktif"
              className="nata-table-wrap"
            >
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Admin</th>
                    <th>IP</th>
                    <th>Masuk</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.ok ? data.sessions ?? [] : []).map((s: any) => (
                    <tr key={s.id}>
                      <td data-label="Admin" className="text-xs font-bold">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            {s.nata_admins?.full_name || "-"} ({s.nata_admins?.email || "-"})
                          </span>
                          {data?.ok && s.id === data.currentSessionId ? (
                            <NataAdminStatusBadge label="Sesi Ini" tone="good" />
                          ) : null}
                        </div>
                      </td>
                      <td data-label="IP" className="nata-mono text-xs">
                        {s.ip_address || "-"}
                      </td>
                      <td data-label="Masuk" className="text-xs text-[var(--nata-muted)]">
                        {new Date(s.created_at).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Aksi">
                        {data?.ok && s.id !== data.currentSessionId ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRevokeTarget({
                                id: s.id,
                                label: `${s.nata_admins?.full_name || "Admin"} (${s.ip_address || "IP tidak diketahui"})`,
                              })
                            }
                            className="nata-btn-danger !min-h-10 !px-3 !py-1.5 !text-xs"
                          >
                            Cabut Sesi
                          </button>
                        ) : (
                          <span className="text-xs text-[var(--nata-muted)]">Aktif</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-extrabold">Riwayat Audit Keamanan (80 Terakhir)</h2>
            <div
              tabIndex={0}
              role="region"
              aria-label="Riwayat audit keamanan admin"
              className="nata-table-wrap max-h-96"
            >
              <table className="nata-table nata-table-stackable">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Admin</th>
                    <th>Aksi</th>
                    <th>Entitas</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.ok ? data.audits ?? [] : []).map((a: any) => (
                    <tr key={a.id}>
                      <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                        {new Date(a.created_at).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Admin" className="text-xs font-semibold">
                        {a.admin_email || "-"}
                      </td>
                      <td data-label="Aksi" className="nata-mono text-xs text-[var(--nata-accent)]">
                        {a.action}
                      </td>
                      <td data-label="Entitas" className="text-xs">
                        {a.entity_type}
                      </td>
                      <td data-label="IP" className="nata-mono text-xs text-[var(--nata-muted)]">
                        {a.ip_address || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <NataAdminConfirmDialog
        open={confirmMaintenance}
        title={
          data?.ok && data.maintenance?.active
            ? "Buka Kembali Toko NataGamestore?"
            : "Aktifkan Mode Maintenance Sekarang?"
        }
        description={
          data?.ok && data.maintenance?.active
            ? "Storefront NataGamestore akan segera dapat diakses dan menerima pesanan kembali."
            : "Seluruh checkout pembeli di NataGamestore akan dihentikan sementara sampai Anda membukanya lagi. Panel admin tetap bisa diakses."
        }
        confirmLabel={
          data?.ok && data.maintenance?.active ? "Ya, Buka Toko" : "Ya, Aktifkan Maintenance"
        }
        danger={!(data?.ok && data.maintenance?.active)}
        busy={busy}
        onCancel={() => setConfirmMaintenance(false)}
        onConfirm={executeToggleMaintenance}
      />

      <NataAdminConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Cabut Sesi ${revokeTarget?.label ?? ""}?`}
        description="Perangkat tersebut akan langsung keluar dari panel admin dan harus login ulang dengan kata sandi."
        confirmLabel="Ya, Cabut Sesi"
        busy={busy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={async () => {
          if (!revokeTarget) return;
          setBusy(true);
          try {
            const r = await revokeNataAdminSessionAction({ data: { sessionId: revokeTarget.id } });
            setMsg({ tone: r.ok ? "good" : "bad", text: r.ok ? r.message : r.error });
            await qc.invalidateQueries({ queryKey: ["nata-security-suite"] });
          } finally {
            setBusy(false);
            setRevokeTarget(null);
          }
        }}
      />
    </NataAdminShell>
  );
}
