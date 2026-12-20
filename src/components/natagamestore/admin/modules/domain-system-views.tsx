import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Mail, MessageSquare, Plus, RefreshCw, Send, ShieldCheck, Trash2 } from "@/components/icons/lucide-compat";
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

/* ── Modul #36: Notifikasi, Email SMTP/Mailgun + Template Struk + WhatsApp OpenWA + Bot Alert ── */
export function NataNotificationsHubModuleView() {
  const [tab, setTab] = useState<"smtp" | "templates" | "whatsapp" | "bots">("smtp");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data, refetch } = useQuery({
    queryKey: ["nata-notifications-hub"],
    queryFn: () => getNataNotificationsHub(),
    staleTime: 15_000,
  });

  // SMTP / Mailgun State
  const [smtpEnabled, setSmtpEnabled] = useState(false);
  const [preset, setPreset] = useState<"mailgun" | "sumopod_ssl" | "sumopod" | "gmail" | "brevo" | "resend" | "custom">("mailgun");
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

  // Toggle Notifikasi (1:1 Ebrystore disesuaikan Web Top-Up)
  const [notifyInapp, setNotifyInapp] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [notifyCreated, setNotifyCreated] = useState(true);
  const [notifyPaid, setNotifyPaid] = useState(true);
  const [notifyCompleted, setNotifyCompleted] = useState(true);
  const [notifyFailed, setNotifyFailed] = useState(true);
  const [notifyRefund, setNotifyRefund] = useState(true);
  const [notifyLowDep, setNotifyLowDep] = useState(true);

  // Template Preview State
  const [tplKey, setTplKey] = useState<"order_created" | "payment_received" | "order_completed" | "order_failed" | "refund_completed" | "test_email">("order_completed");
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewSubject, setPreviewSubject] = useState("");

  // WhatsApp OpenWA State
  const [waEnabled, setWaEnabled] = useState(false);
  const [waSessionName, setWaSessionName] = useState("natagamestore-order");
  const [waOwnerPhone, setWaOwnerPhone] = useState("");
  const [waPairingPhone, setWaPairingPhone] = useState("");
  const [waPairingCode, setWaPairingCode] = useState<string | null>(null);
  const [waTestPhone, setWaTestPhone] = useState("");
  const [waTestMsg, setWaTestMsg] = useState("Halo! Ini tes pengiriman WhatsApp Gateway NataGamestore.");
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
  }, [data]);

  const applySmtpPreset = (key: typeof preset) => {
    setPreset(key);
    const presets = data?.smtpPresets as Record<string, { host: string; port: number; secure: boolean }> | undefined;
    if (key !== "custom" && presets?.[key]) {
      setSmtpHost(presets[key].host);
      setSmtpPort(String(presets[key].port));
      setSmtpSecure(presets[key].secure);
    }
  };

  const handleSaveEmail = async () => {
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
      setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
      if (res.ok) {
        setSmtpPassword("");
        await qc.invalidateQueries({ queryKey: ["nata-notifications-hub"] });
      }
    } finally {
      setBusy(false);
    }
  };

  const loadPreview = async (key: typeof tplKey) => {
    setTplKey(key);
    const res = await previewNataEmailAction({ data: { templateKey: key } });
    if (res.ok) {
      setPreviewSubject(res.subject);
      setPreviewHtml(res.html);
    }
  };

  useEffect(() => {
    if (tab === "templates" && !previewHtml) {
      void loadPreview("order_completed");
    }
  }, [tab]);

  return (
    <NataAdminShell
      activeNav="notifications"
      title="Notifikasi, Email SMTP/Mailgun & WhatsApp Gateway"
      subtitle="Atur pengiriman struk email via SMTP/Mailgun, pratinjau template transaksional, koneksi WhatsApp OpenWA, dan bot alert owner."
    >
      {msg ? <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["smtp", "Email SMTP / Mailgun"],
            ["templates", "Toggle & Template Struk Email"],
            ["whatsapp", "WhatsApp Gateway (OpenWA)"],
            ["bots", "Bot Alert Owner (Discord / Telegram)"],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-bold ${
              tab === k
                ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-white"
                : "border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)]"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* TAB 1: SMTP / MAILGUN */}
      {tab === "smtp" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="nata-card space-y-4 p-5 lg:col-span-7">
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <Mail className="h-4 w-4 text-[var(--nata-accent)]" />
              <span>Konfigurasi SMTP / Mailgun / SumoPod (Terenkripsi AES-256-GCM)</span>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 text-xs font-bold">
              <input type="checkbox" checked={smtpEnabled} onChange={(e) => setSmtpEnabled(e.target.checked)} />
              Aktifkan Pengiriman Email SMTP Khusus NataGamestore
            </label>

            <div className="flex flex-wrap gap-1.5">
              {(["mailgun", "sumopod_ssl", "sumopod", "gmail", "brevo", "resend", "custom"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applySmtpPreset(p)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-bold ${
                    preset === p
                      ? "border-[var(--nata-accent)] bg-[var(--nata-accent)]/12 text-[var(--nata-accent)]"
                      : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)]"
                  }`}
                >
                  {p === "mailgun" ? "Mailgun (587)" : p === "sumopod_ssl" ? "SumoPod SSL (465)" : p}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="block text-xs font-bold">SMTP Host</label><input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.mailgun.org" className="nata-input nata-mono mt-1 !text-xs" /></div>
              <div><label className="block text-xs font-bold">Port</label><input type="number" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} className="nata-input nata-mono mt-1 !text-xs" /></div>
              <div><label className="block text-xs font-bold">SMTP Username</label><input value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="postmaster@natagamestore.com" className="nata-input nata-mono mt-1 !text-xs" /></div>
              <div>
                <label className="block text-xs font-bold">SMTP Password {data?.emailConfig?.hasPassword ? "(Tersimpan)" : ""}</label>
                <input type="password" value={smtpPassword} onChange={(e) => setSmtpPassword(e.target.value)} placeholder="Kosongkan bila tidak ingin mengganti" className="nata-input nata-mono mt-1 !text-xs" />
              </div>
              <div><label className="block text-xs font-bold">Email Pengirim (From)</label><input type="email" value={smtpFromEmail} onChange={(e) => setSmtpFromEmail(e.target.value)} placeholder="struk@natagamestore.com" className="nata-input mt-1 !text-xs" /></div>
              <div><label className="block text-xs font-bold">Nama Pengirim</label><input value={smtpFromName} onChange={(e) => setSmtpFromName(e.target.value)} className="nata-input mt-1 !text-xs" /></div>
              <div><label className="block text-xs font-bold">Reply-To (Opsional)</label><input type="email" value={smtpReplyTo} onChange={(e) => setSmtpReplyTo(e.target.value)} className="nata-input mt-1 !text-xs" /></div>
              <div><label className="block text-xs font-bold">Email Alert Owner (Deposit Tipis)</label><input type="email" value={ownerAlertEmail} onChange={(e) => setOwnerAlertEmail(e.target.value)} className="nata-input mt-1 !text-xs" /></div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={smtpSecure} onChange={(e) => setSmtpSecure(e.target.checked)} />
              Gunakan TLS/SSL Langsung (centang untuk Port 465, matikan untuk Port 587)
            </label>

            <div>
              <button type="button" disabled={busy} onClick={() => void handleSaveEmail()} className="nata-btn-primary !text-xs">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Simpan Konfigurasi SMTP
              </button>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className="nata-card space-y-3 p-5">
              <h3 className="text-sm font-extrabold">Tes Kirim Email Struk</h3>
              <input type="email" value={testEmailTo} onChange={(e) => setTestEmailTo(e.target.value)} placeholder="email-anda@gmail.com" className="nata-input !text-xs" />
              <button
                type="button"
                disabled={busy || !testEmailTo.trim()}
                onClick={async () => {
                  setBusy(true);
                  const res = await sendNataTestEmailAction({ data: { to: testEmailTo.trim() } });
                  setMsg({ ok: res.ok, text: res.ok ? res.message : res.error });
                  setBusy(false);
                }}
                className="nata-btn-secondary w-full !text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                Kirim Email Uji Coba
              </button>
            </div>

            <div className="nata-card space-y-2 p-5">
              <h3 className="text-sm font-extrabold">Log Pengiriman Email Terakhir</h3>
              {(data?.emailLogs ?? []).length === 0 ? (
                <p className="text-xs text-[var(--nata-muted)]">Belum ada riwayat email keluar.</p>
              ) : (
                (data?.emailLogs ?? []).slice(0, 8).map((l: any) => (
                  <div key={l.id} className="flex items-center justify-between border-b border-[var(--nata-border)] pb-1.5 text-xs last:border-none">
                    <div className="min-w-0">
                      <div className="truncate font-bold">{l.event_key} · {l.recipient_masked}</div>
                      <div className="truncate text-[10px] text-[var(--nata-muted)]">{l.error_message || l.subject}</div>
                    </div>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${l.status === "sent" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                      {l.status}
                    </span>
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
            <h2 className="text-sm font-extrabold">Toggle Peristiwa Notifikasi</h2>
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
                <label key={label} className="flex items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2 font-semibold">
                  <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <button type="button" disabled={busy} onClick={() => void handleSaveEmail()} className="nata-btn-primary w-full !text-xs">
              Simpan Toggle Notifikasi
            </button>
          </div>

          <div className="nata-card space-y-3 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold">Pratinjau Template Email Transaksional & Struk</h2>
              <select
                value={tplKey}
                onChange={(e) => void loadPreview(e.target.value as any)}
                className="nata-input !w-auto !py-1 !text-xs"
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
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <MessageSquare className="h-4 w-4 text-emerald-300" />
                <span>WhatsApp Gateway (OpenWA Khusus NataGamestore)</span>
              </div>
              <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !py-1 !px-2 !text-xs">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 text-xs space-y-1">
              <div>Server OpenWA: <strong>{data?.whatsapp?.health?.statusText || "Cek status"}</strong></div>
              <div>Status Sesi: <strong className="text-[var(--nata-accent)]">{data?.whatsapp?.session?.status || "offline"}</strong></div>
              {data?.whatsapp?.session?.phone ? <div className="nata-mono">Terhubung: {data.whatsapp.session.phone}</div> : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={async () => { const r = await controlNataWhatsAppAction({ data: { action: "start" } }); setMsg({ ok: r.ok, text: r.message }); await refetch(); }} className="nata-btn-primary !py-1.5 !px-3 !text-xs">Mulai Sesi / QR</button>
              <button type="button" onClick={async () => { const r = await controlNataWhatsAppAction({ data: { action: "stop" } }); setMsg({ ok: r.ok, text: r.message }); await refetch(); }} className="nata-btn-secondary !py-1.5 !px-3 !text-xs">Hentikan</button>
              <button type="button" onClick={async () => { const r = await controlNataWhatsAppAction({ data: { action: "logout" } }); setMsg({ ok: r.ok, text: r.message }); await refetch(); }} className="nata-btn-secondary !py-1.5 !px-3 !text-xs text-rose-300">Logout Perangkat</button>
            </div>

            {data?.whatsapp?.qrDataUrl ? (
              <div className="rounded-xl border border-[var(--nata-border)] bg-white p-3 text-center">
                <img src={data.whatsapp.qrDataUrl} alt="QR Pairing WhatsApp" className="mx-auto h-48 w-48" />
                <p className="mt-1 text-[11px] font-semibold text-neutral-700">Pindai QR di WhatsApp &gt; Perangkat Tertaut</p>
              </div>
            ) : null}

            <div className="flex gap-2">
              <input value={waPairingPhone} onChange={(e) => setWaPairingPhone(e.target.value)} placeholder="No WA untuk 8-Digit Pairing (08...)" className="nata-input nata-mono !text-xs" />
              <button
                type="button"
                onClick={async () => {
                  const r = await controlNataWhatsAppAction({ data: { action: "pairing_code", pairingPhone: waPairingPhone } });
                  setMsg({ ok: r.ok, text: r.message });
                  if (r.pairingCode) setWaPairingCode(r.pairingCode);
                }}
                className="nata-btn-secondary shrink-0 !text-xs"
              >
                Minta Kode
              </button>
            </div>
            {waPairingCode ? <div className="nata-mono rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-center text-lg font-extrabold tracking-widest text-emerald-300">{waPairingCode}</div> : null}

            <div className="space-y-2 border-t border-[var(--nata-border)] pt-3 text-xs">
              <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={waEnabled} onChange={(e) => setWaEnabled(e.target.checked)} />Aktifkan Pengiriman Otomatis WhatsApp NataGamestore</label>
              <div className="grid gap-2 sm:grid-cols-2">
                <input value={waSessionName} onChange={(e) => setWaSessionName(e.target.value)} placeholder="Nama sesi (natagamestore-order)" className="nata-input nata-mono !text-xs" />
                <input value={waOwnerPhone} onChange={(e) => setWaOwnerPhone(e.target.value)} placeholder="No WA Owner (alert deposit)" className="nata-input nata-mono !text-xs" />
              </div>
              <button
                type="button"
                onClick={async () => {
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
                  setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
                }}
                className="nata-btn-primary !text-xs"
              >
                Simpan Pengaturan WhatsApp
              </button>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-6">
            <div className="nata-card space-y-3 p-5">
              <h3 className="text-sm font-extrabold">Tes Kirim Pesan WhatsApp</h3>
              <input value={waTestPhone} onChange={(e) => setWaTestPhone(e.target.value)} placeholder="Nomor tujuan (081234567890)" className="nata-input nata-mono !text-xs" />
              <textarea rows={2} value={waTestMsg} onChange={(e) => setWaTestMsg(e.target.value)} className="nata-input !text-xs" />
              <button
                type="button"
                onClick={async () => {
                  const r = await sendNataTestWhatsAppAction({ data: { phone: waTestPhone, message: waTestMsg } });
                  setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
                  await refetch();
                }}
                className="nata-btn-secondary !text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                Kirim Tes WA
              </button>
            </div>

            <div className="nata-card space-y-2 p-5">
              <h3 className="text-sm font-extrabold">Log Pengiriman WhatsApp (Nomor Bertopeng)</h3>
              {(data?.whatsapp?.logs ?? []).length === 0 ? (
                <p className="text-xs text-[var(--nata-muted)]">Belum ada log WhatsApp keluar.</p>
              ) : (
                (data?.whatsapp?.logs ?? []).slice(0, 10).map((l: any) => (
                  <div key={l.id} className="flex items-center justify-between border-b border-[var(--nata-border)] pb-1.5 text-xs last:border-none">
                    <div>
                      <div className="nata-mono font-bold">{l.recipient_phone_masked} · {l.event_key}</div>
                      <div className="text-[10px] text-[var(--nata-muted)]">{l.error_message || l.order_invoice || "Terkirim"}</div>
                    </div>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${l.status === "sent" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                      {l.status}
                    </span>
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
              const r = await upsertNataBotChannelAction({ data: { channelType: botType, label: botLabel, endpointUrl: botUrl, chatId: botChatId } });
              setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
              if (r.ok) {
                setBotLabel("");
                setBotUrl("");
                await refetch();
              }
            }}
            className="nata-card space-y-3 p-5 lg:col-span-5"
          >
            <h2 className="text-sm font-extrabold">Tambah Bot Alert Owner (SSRF-Safe)</h2>
            <select value={botType} onChange={(e) => setBotType(e.target.value as any)} className="nata-input !text-xs">
              <option value="discord">Discord Webhook (https://discord.com/api/webhooks/...)</option>
              <option value="telegram">Telegram Bot (https://api.telegram.org/bot.../sendMessage)</option>
            </select>
            <input required value={botLabel} onChange={(e) => setBotLabel(e.target.value)} placeholder="Nama channel (mis. Grup Alert Owner)" className="nata-input !text-xs" />
            <input required value={botUrl} onChange={(e) => setBotUrl(e.target.value)} placeholder="URL HTTPS resmi" className="nata-input nata-mono !text-xs" />
            {botType === "telegram" ? <input value={botChatId} onChange={(e) => setBotChatId(e.target.value)} placeholder="Telegram Chat ID" className="nata-input nata-mono !text-xs" /> : null}
            <button type="submit" className="nata-btn-primary w-full !text-xs"><Plus className="h-4 w-4" />Simpan Bot Alert</button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {(data?.botChannels ?? []).length === 0 ? (
              <div className="nata-card p-8 text-center text-xs text-[var(--nata-muted)]">Belum ada bot Discord/Telegram terdaftar.</div>
            ) : (
              (data?.botChannels ?? []).map((b: any) => (
                <div key={b.id} className="nata-card flex items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-xs font-extrabold">{b.label} <span className="uppercase text-[var(--nata-accent)]">({b.channel_type})</span></div>
                    <div className="text-[11px] text-[var(--nata-muted)]">{b.last_test_status || "Belum dites"}</div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={async () => { const r = await testNataBotChannelAction({ data: { id: b.id } }); setMsg({ ok: r.ok, text: r.message }); await refetch(); }} className="nata-btn-secondary !py-1 !px-2.5 !text-xs">Tes Kirim</button>
                    <button type="button" onClick={async () => { await deleteNataBotChannelAction({ data: { id: b.id } }); await refetch(); }} className="text-rose-300"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </NataAdminShell>
  );
}

/* ── Modul #38: SEO, OpenGraph & Dokumen Legal ── */
export function NataSeoLegalModuleView() {
  return <NataAdminSettingsView initialTab="seo" />;
}

/* ── Modul #40: Keamanan, Sesi Login Aktif, Mode Maintenance & Audit Log ── */
export function NataSecurityModuleView() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["nata-security-suite"],
    queryFn: () => getNataSecuritySuite(),
    staleTime: 15_000,
  });

  const toggleMaintenance = async () => {
    const next = !data?.maintenance?.active;
    const res = await saveNataWebsiteSettingsSection({
      data: {
        section: "maintenance",
        patch: {
          maintenance_active: next,
          maintenance_title: data?.maintenance?.title || "Sedang Pemeliharaan Singkat",
          maintenance_message: data?.maintenance?.message || "NataGamestore sedang pembaruan singkat.",
          maintenance_eta: data?.maintenance?.eta || "±15 menit",
        },
      },
    });
    setMsg({ ok: res.ok, text: res.ok ? (next ? "Mode Maintenance diaktifkan." : "Toko dibuka kembali (Live).") : res.error });
    await qc.invalidateQueries({ queryKey: ["nata-security-suite"] });
  };

  return (
    <NataAdminShell
      activeNav="security"
      title="Keamanan, Sesi Login & Mode Maintenance"
      subtitle="Cabut sesi admin mencurigakan, aktifkan tutup toko sementara khusus NataGamestore, dan periksa Audit Log OWASP."
    >
      {msg ? <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300" : "border border-rose-500/35 bg-rose-500/10 text-rose-300"}`}>{msg.text}</div> : null}

      <div className="nata-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="text-sm font-extrabold">Mode Tutup Sementara (Maintenance Khusus NataGamestore)</div>
          <div className="text-xs text-[var(--nata-muted)]">
            Status saat ini: <strong>{data?.maintenance?.active ? "SEDANG MAINTENANCE" : "LIVE (BUKA NORMAL)"}</strong> - tidak memengaruhi Ebrystore.
          </div>
        </div>
        <button type="button" onClick={() => void toggleMaintenance()} className={data?.maintenance?.active ? "nata-btn-primary !text-xs" : "nata-btn-secondary !text-xs text-amber-300"}>
          {data?.maintenance?.active ? "Buka Toko Kembali" : "Aktifkan Maintenance"}
        </button>
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-extrabold">
          <ShieldCheck className="h-4 w-4 text-[var(--nata-accent)]" />
          Sesi Login Admin Aktif ({data?.sessions?.length ?? 0})
        </h2>
        <div className="nata-table-wrap">
          <table className="nata-table nata-table-stackable">
            <thead><tr><th>Admin</th><th>IP</th><th>Masuk</th><th>Aksi</th></tr></thead>
            <tbody>
              {(data?.sessions ?? []).map((s: any) => (
                <tr key={s.id}>
                  <td data-label="Admin" className="text-xs font-bold">
                    {s.nata_admins?.full_name || "-"} ({s.nata_admins?.email || "-"})
                    {s.id === data?.currentSessionId ? <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">Sesi Ini</span> : null}
                  </td>
                  <td data-label="IP" className="nata-mono text-xs">{s.ip_address || "-"}</td>
                  <td data-label="Masuk" className="text-xs text-[var(--nata-muted)]">{new Date(s.created_at).toLocaleString("id-ID")}</td>
                  <td data-label="Aksi">
                    {s.id !== data?.currentSessionId ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await revokeNataAdminSessionAction({ data: { sessionId: s.id } });
                          setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
                          await qc.invalidateQueries({ queryKey: ["nata-security-suite"] });
                        }}
                        className="nata-btn-secondary !py-1 !px-2.5 !text-[11px] text-rose-300"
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
        <div className="nata-table-wrap max-h-96">
          <table className="nata-table nata-table-stackable">
            <thead><tr><th>Waktu</th><th>Admin</th><th>Aksi</th><th>Entitas</th><th>IP</th></tr></thead>
            <tbody>
              {(data?.audits ?? []).map((a: any) => (
                <tr key={a.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">{new Date(a.created_at).toLocaleString("id-ID")}</td>
                  <td data-label="Admin" className="text-xs font-semibold">{a.admin_email || "-"}</td>
                  <td data-label="Aksi" className="nata-mono text-xs text-[var(--nata-accent)]">{a.action}</td>
                  <td data-label="Entitas" className="text-xs">{a.entity_type}</td>
                  <td data-label="IP" className="nata-mono text-xs text-[var(--nata-muted)]">{a.ip_address || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </NataAdminShell>
  );
}
