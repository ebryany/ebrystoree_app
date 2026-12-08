import { createHash } from "node:crypto";
import type { Transporter } from "nodemailer";
import { decryptSettingSecret } from "./crypto.js";
import type { DbClient } from "./supabase.js";

const FROM_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  senderName: string;
}

interface OpenWaEnv {
  baseUrl: string;
  apiKey: string;
}

export type OtpDeliveryResult =
  | { ok: true; provider: "smtp" | "openwa" }
  | { ok: false; code: string; message: string };

/**
 * Normalisasi nomor WhatsApp Indonesia ke format digit E.164 tanpa '+' (mis. `6281234567890`).
 * Mengembalikan null bila panjang atau format tidak valid.
 */
export function normalizeIndonesianWhatsApp(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  let normalized = digits;
  if (normalized.startsWith("00")) {
    normalized = normalized.slice(2);
  }
  if (normalized.startsWith("08")) {
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith("8") && normalized.length >= 9 && normalized.length <= 13) {
    normalized = `62${normalized}`;
  }
  if (normalized.length < 10 || normalized.length > 15) return null;
  if (!/^\d+$/.test(normalized)) return null;
  return normalized;
}

export function maskEmailDestination(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskPhoneDestination(digits: string): string {
  if (digits.length < 7) return "***";
  const display = digits.startsWith("62") ? `0${digits.slice(2)}` : digits;
  return `${display.slice(0, 4)}••••${display.slice(-4)}`;
}

function readEnv(key: string): string | undefined {
  const val = process.env[key];
  return val && val.trim() ? val.trim() : undefined;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function resolveSmtpConfig(admin: DbClient | null): Promise<SmtpConfig | null> {
  let senderName = readEnv("SMTP_FROM_NAME") ?? "Ebrystore";

  // 1. Cek konfigurasi SMTP dari database (`system_settings`), selaras dengan `src/lib/email.server.ts`
  if (admin) {
    try {
      const { data } = await admin
        .from("system_settings")
        .select("key, value")
        .in("key", [
          "smtp_host",
          "smtp_port",
          "smtp_secure",
          "smtp_user",
          "smtp_password_enc",
          "smtp_from",
          "notify_sender_name",
        ]);
      const map = new Map<string, unknown>(
        ((data ?? []) as Array<{ key: string; value: unknown }>).map((r) => [r.key, r.value]),
      );
      const str = (k: string): string => {
        const v = map.get(k);
        return typeof v === "string" ? v.trim() : "";
      };
      const dbSender = str("notify_sender_name");
      if (dbSender) senderName = dbSender;

      const host = str("smtp_host");
      const user = str("smtp_user");
      const from = str("smtp_from");
      const pass = decryptSettingSecret(str("smtp_password_enc"));
      if (host && user && pass && FROM_RE.test(from)) {
        const portRaw = map.get("smtp_port");
        const port = typeof portRaw === "number" ? portRaw : Number(portRaw ?? 587);
        const secureRaw = map.get("smtp_secure");
        const safePort = Number.isFinite(port) ? port : 587;
        return {
          host,
          port: safePort,
          secure: typeof secureRaw === "boolean" ? secureRaw : safePort === 465,
          user,
          pass,
          from,
          senderName,
        };
      }
    } catch {
      // Jatuh ke konfigurasi environment
    }
  }

  // 2. Fallback ke environment server (`SMTP_*`)
  const host = readEnv("SMTP_HOST");
  const user = readEnv("SMTP_USER");
  const pass = readEnv("SMTP_PASSWORD") ?? readEnv("SMTP_PASS");
  const from = readEnv("SMTP_FROM");
  if (!host || !user || !pass || !from || !FROM_RE.test(from)) return null;

  const defaultPort = host.toLowerCase().includes("sumopod") ? 465 : 587;
  const port = Number(readEnv("SMTP_PORT") ?? defaultPort);
  const safePort = Number.isFinite(port) ? port : defaultPort;
  const secureEnv = readEnv("SMTP_SECURE")?.toLowerCase();
  const secure =
    secureEnv === "true" || secureEnv === "1"
      ? true
      : secureEnv === "false" || secureEnv === "0"
        ? false
        : safePort === 465;

  return { host, port: safePort, secure, user, pass, from, senderName };
}

let cachedTransporter: Transporter | null = null;
let cachedTransporterKey = "";

async function getSmtpTransporter(cfg: SmtpConfig): Promise<Transporter> {
  const key = createHash("sha256")
    .update(`${cfg.host}:${cfg.port}:${cfg.user}:${cfg.secure}:${cfg.pass}`)
    .digest("hex");
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }
  const nodemailer = await import("nodemailer");
  const mod = (nodemailer as unknown as { default?: typeof nodemailer }).default ?? nodemailer;
  cachedTransporter = mod.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 18_000,
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

export function buildOtpEmailContent(params: {
  fullName: string;
  code: string;
  expiresMinutes: number;
}): { subject: string; html: string; text: string } {
  const firstName = params.fullName.trim().split(/\s+/)[0] || "Pengguna";
  const safeName = escapeHtml(firstName);
  const spacedCode = params.code.split("").join(" ");
  const siteUrl = (readEnv("SITE_URL") ?? "https://app.ebrystore.my.id").replace(/\/+$/, "");
  const subject = `${params.code} adalah kode verifikasi Ebrystore kamu`;

  const html = `<!DOCTYPE html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#141819;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;">
    <tr>
      <td style="padding:0 0 16px 4px;color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:-0.02em;">
        Ebrystore
      </td>
    </tr>
    <tr>
      <td style="background:#FFFFFF;border-radius:14px;padding:30px 28px;color:#0E1718;">
        <h1 style="margin:0 0 10px;font-size:21px;line-height:1.3;font-weight:700;color:#0E1718;">
          Verifikasi pendaftaran akun
        </h1>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#4A585A;">
          Halo ${safeName}, masukkan 6 digit kode OTP berikut di aplikasi Ebrystore untuk mengaktifkan akun kamu.
        </p>
        <div style="background:#F6F8F8;border:1px solid #E4EBEB;border-radius:12px;padding:18px 16px;text-align:center;margin:0 0 20px;">
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#0E1718;">
            ${escapeHtml(params.code)}
          </div>
          <div style="margin-top:8px;font-size:12px;color:#617072;">
            Berlaku selama ${params.expiresMinutes} menit · Hanya untuk 1 kali pakai
          </div>
        </div>
        <p style="margin:0;font-size:12.5px;line-height:1.6;color:#617072;">
          Demi keamanan akun, jangan pernah membagikan kode ini kepada siapa pun termasuk pihak yang mengaku dari Ebrystore. Abaikan email ini jika kamu tidak merasa mendaftar.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 4px 0;font-size:11.5px;color:#8F9EA0;">
        Dikirim otomatis oleh Ebrystore · <a href="${escapeHtml(siteUrl)}" style="color:#C2CFD1;text-decoration:none;">app.ebrystore.my.id</a>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Halo ${firstName},`,
    "",
    `Kode verifikasi Ebrystore kamu: ${params.code} (${spacedCode})`,
    `Berlaku selama ${params.expiresMinutes} menit dan hanya untuk 1 kali pakai.`,
    "",
    "Demi keamanan akun, jangan bagikan kode ini kepada siapa pun termasuk pihak Ebrystore.",
  ].join("\n");

  return { subject, html, text };
}

export async function sendRegistrationOtpEmail(params: {
  admin: DbClient | null;
  toEmail: string;
  fullName: string;
  code: string;
  expiresMinutes?: number;
}): Promise<OtpDeliveryResult> {
  const cfg = await resolveSmtpConfig(params.admin);
  if (!cfg) {
    return {
      ok: false,
      code: "SMTP_NOT_CONFIGURED",
      message: "Layanan OTP Email sedang belum tersedia. Coba verifikasi via WhatsApp atau Google.",
    };
  }

  try {
    const transporter = await getSmtpTransporter(cfg);
    const { subject, html, text } = buildOtpEmailContent({
      fullName: params.fullName,
      code: params.code,
      expiresMinutes: params.expiresMinutes ?? 5,
    });
    const safeName = cfg.senderName.replace(/[\r\n"<>]/g, "").trim() || "Ebrystore";
    await transporter.sendMail({
      from: `"${safeName}" <${cfg.from}>`,
      to: params.toEmail,
      subject,
      html,
      text,
    });
    return { ok: true, provider: "smtp" };
  } catch (err) {
    console.error("[mobile-otp] SMTP send failed:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      code: "SMTP_SEND_FAILED",
      message: "Gagal mengirim kode OTP ke email. Pastikan alamat email aktif atau coba jalur WhatsApp.",
    };
  }
}

function readSafeOpenWaEnv(): OpenWaEnv | null {
  const apiKey = readEnv("OPENWA_API_KEY");
  if (!apiKey) return null;
  const rawUrl = readEnv("OPENWA_BASE_URL") ?? "http://127.0.0.1:2785";
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host.startsWith("169.254.") || host === "metadata.google.internal") {
    return null;
  }
  const isLoopback = host === "127.0.0.1" || host === "localhost";
  if (parsed.protocol === "http:" && !isLoopback) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return {
    baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
    apiKey,
  };
}

async function openWaFetch<T>(
  env: OpenWaEnv,
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {},
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 10_000);
  try {
    const res = await fetch(`${env.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "X-API-Key": env.apiKey,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: "error",
      signal: controller.signal,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const msg =
        json && typeof json === "object" && "error" in json && typeof (json as { error?: unknown }).error === "string"
          ? (json as { error: string }).error
          : `HTTP_${res.status}`;
      return { ok: false, status: res.status, message: msg };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      message: err instanceof Error ? err.message : "OPENWA_NETWORK_ERROR",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendRegistrationOtpWhatsApp(params: {
  admin: DbClient | null;
  digits: string;
  fullName: string;
  code: string;
  expiresMinutes?: number;
}): Promise<OtpDeliveryResult> {
  const env = readSafeOpenWaEnv();
  if (!env) {
    return {
      ok: false,
      code: "WHATSAPP_NOT_CONFIGURED",
      message: "Layanan OTP WhatsApp sedang tidak tersedia. Silakan pilih verifikasi Email atau Google.",
    };
  }

  let sessionId: string | null = null;
  if (params.admin) {
    try {
      const { data } = await params.admin.rpc("wa_read_config");
      const row = data as { session_id?: string | null; enabled?: boolean } | null;
      if (row?.enabled === false) {
        return {
          ok: false,
          code: "WHATSAPP_DISABLED",
          message: "Gateway WhatsApp sedang dinonaktifkan sementara. Silakan gunakan verifikasi Email.",
        };
      }
      if (row?.session_id && typeof row.session_id === "string") {
        sessionId = row.session_id;
      }
    } catch {
      // Lanjut cek sesi aktif langsung dari OpenWA
    }
  }

  const sessionsRes = await openWaFetch<
    | Array<{ id: string; status: string; name?: string }>
    | { data?: Array<{ id: string; status: string; name?: string }> }
  >(env, "/api/sessions");
  const sessionList = sessionsRes.ok
    ? Array.isArray(sessionsRes.data)
      ? sessionsRes.data
      : Array.isArray(sessionsRes.data?.data)
        ? sessionsRes.data.data
        : []
    : [];
  if (!sessionsRes.ok || sessionList.length === 0) {
    return {
      ok: false,
      code: "WHATSAPP_GATEWAY_UNAVAILABLE",
      message: "Gateway WhatsApp sedang tidak aktif. Silakan gunakan verifikasi Email.",
    };
  }

  const readySession =
    (sessionId
      ? sessionList.find((s) => s.id === sessionId && s.status === "ready")
      : null) ?? sessionList.find((s) => s.status === "ready");

  if (!readySession) {
    return {
      ok: false,
      code: "WHATSAPP_SESSION_OFFLINE",
      message: "Koneksi WhatsApp Ebrystore sedang offline sementara. Silakan gunakan verifikasi Email.",
    };
  }

  // Validasi nomor aktif di WhatsApp menggunakan endpoint resmi OpenWA v0.35+ (`GET /contacts/check/:digits`)
  let resolvedChatId = `${params.digits}@c.us`;
  const checkRes = await openWaFetch<{ number?: string; exists?: boolean; whatsappId?: string | null }>(
    env,
    `/api/sessions/${encodeURIComponent(readySession.id)}/contacts/check/${encodeURIComponent(params.digits)}`,
  );
  if (checkRes.ok && checkRes.data) {
    if (checkRes.data.exists === false) {
      return {
        ok: false,
        code: "WHATSAPP_NUMBER_NOT_FOUND",
        message: "Nomor ini tidak terdaftar di WhatsApp. Periksa kembali nomor Anda atau gunakan Email.",
      };
    }
    if (typeof checkRes.data.whatsappId === "string" && checkRes.data.whatsappId.includes("@")) {
      resolvedChatId = checkRes.data.whatsappId;
    }
  }

  const firstName = params.fullName.trim().split(/\s+/)[0] || "Kak";
  const ttlMin = params.expiresMinutes ?? 5;
  const text = [
    `*Kode Verifikasi Ebrystore: ${params.code}*`,
    "",
    `Halo ${firstName}, masukkan kode OTP 6 digit ini di aplikasi Ebrystore untuk menyelesaikan pendaftaran akunmu.`,
    "",
    `Berlaku selama ${ttlMin} menit. Demi keamanan, jangan bagikan kode ini kepada siapa pun termasuk tim Ebrystore.`,
  ].join("\n");

  const sendRes = await openWaFetch<{ messageId?: string; timestamp?: number }>(
    env,
    `/api/sessions/${encodeURIComponent(readySession.id)}/messages/send-text`,
    {
      method: "POST",
      body: { chatId: resolvedChatId, text, linkPreview: false },
      timeoutMs: 20_000,
    },
  );
  if (!sendRes.ok) {
    console.error("[mobile-otp] OpenWA send failed:", sendRes.status, sendRes.message);
    return {
      ok: false,
      code: "WHATSAPP_SEND_FAILED",
      message: "Gagal mengirim kode OTP ke WhatsApp. Coba lagi sebentar atau pilih verifikasi Email.",
    };
  }

  return { ok: true, provider: "openwa" };
}

export async function isOtpEmailConfigured(admin: DbClient | null): Promise<boolean> {
  return (await resolveSmtpConfig(admin)) !== null;
}

export function isOtpWhatsAppConfigured(): boolean {
  return readSafeOpenWaEnv() !== null;
}
