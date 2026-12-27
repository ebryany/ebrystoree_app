/**
 * Server-only: Layanan Email Transaksional SMTP / Mailgun khusus NataGamestore.
 *
 * - Mendukung preset Mailgun (`smtp.mailgun.org:587`), SumoPod (`465`/`587`),
 *   Gmail (`587`), Brevo (`587`), Resend (`465`), dan SMTP Custom.
 * - Password SMTP dienkripsi AES-256-GCM (`encryptSecret`/`decryptSecret`).
 * - Seluruh interpolasi HTML menggunakan `escapeHtml()` ketat (Anti-XSS).
 * - Seluruh pengiriman dicatat ke `public.nata_email_logs` dengan email bertopeng.
 */
import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptSecret } from "../crypto.server";
import { isPrivateOrReservedIp, isSafeSmtpHost, maskEmailAddress } from "./admin-modules";

export type NataEmailPresetKey =
  | "mailgun"
  | "sumopod_ssl"
  | "sumopod"
  | "gmail"
  | "brevo"
  | "resend"
  | "custom";

export type NataEmailTemplateKey =
  | "order_created"
  | "payment_received"
  | "order_completed"
  | "order_failed"
  | "refund_completed"
  | "test_email";

export const NATA_SMTP_PRESETS: Record<
  Exclude<NataEmailPresetKey, "custom">,
  { label: string; host: string; port: number; secure: boolean; note: string }
> = {
  mailgun: {
    label: "Mailgun SMTP (587)",
    host: "smtp.mailgun.org",
    port: 587,
    secure: false,
    note: "Gunakan kredensial SMTP Domain Mailgun Anda (postmaster@domain).",
  },
  sumopod_ssl: {
    label: "SumoPod SSL (465)",
    host: "smtp.sumopod.com",
    port: 465,
    secure: true,
    note: "Koneksi SSL langsung seperti konfigurasi produksi Ebrystore.",
  },
  sumopod: {
    label: "SumoPod (587)",
    host: "smtp.sumopod.com",
    port: 587,
    secure: false,
    note: "Port 587 tanpa force STARTTLS.",
  },
  gmail: {
    label: "Gmail App Password (587)",
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    note: "Wajib memakai 16-digit App Password Google.",
  },
  brevo: {
    label: "Brevo SMTP Relay (587)",
    host: "smtp-relay.brevo.com",
    port: 587,
    secure: false,
    note: "Gunakan login Brevo dan SMTP Key.",
  },
  resend: {
    label: "Resend SMTP (465)",
    host: "smtp.resend.com",
    port: 465,
    secure: true,
    note: "User `resend` dengan API Key Resend sebagai password.",
  },
};

export interface NataEmailTemplateDef {
  subject: string;
  heading: string;
  intro: string;
  footerNote: string;
}

export const DEFAULT_NATA_EMAIL_TEMPLATES: Record<NataEmailTemplateKey, NataEmailTemplateDef> = {
  order_created: {
    subject: "Tagihan QRIS {{invoice_number}} - {{product_name}}",
    heading: "Tagihan Pesanan Anda Siap Dibayar",
    intro:
      "Pesanan {{game_name}} ({{product_name}}) untuk tujuan {{target}} sudah dibuat. Segera selesaikan pembayaran QRIS sebelum batas waktu berakhir.",
    footerNote: "Simpan nomor invoice {{invoice_number}} untuk melacak status pesanan kapan saja.",
  },
  payment_received: {
    subject: "Pembayaran Diterima - {{invoice_number}}",
    heading: "Pembayaran QRIS Terverifikasi",
    intro:
      "Pembayaran sebesar {{total}} untuk pesanan {{product_name}} sudah masuk. Sistem kami sedang memproses pengiriman otomatis ke akun {{target}}.",
    footerNote: "Proses normal selesai dalam 5-30 detik.",
  },
  order_completed: {
    subject: "Struk Sukses {{invoice_number}} - {{product_name}}",
    heading: "Top-Up Berhasil Dikirim!",
    intro:
      "Pesanan {{game_name}} ({{product_name}}) ke tujuan {{target}} telah berhasil dikirim. Berikut nomor referensi / Serial Number (SN) resmi transaksi Anda.",
    footerNote: "Terima kasih telah bertransaksi di {{brand_name}}. Simpan struk ini sebagai bukti sah.",
  },
  order_failed: {
    subject: "Pesanan {{invoice_number}} Memerlukan Penanganan",
    heading: "Pengiriman Mengalami Kendala",
    intro:
      "Pesanan {{product_name}} ke tujuan {{target}} mengalami kendala dari penyedia layanan. Tim kami siap memproses kirim ulang atau pengembalian dana.",
    footerNote: "Hubungi WhatsApp CS resmi {{brand_name}} dengan menyertakan nomor invoice {{invoice_number}}.",
  },
  refund_completed: {
    subject: "Refund Selesai - {{invoice_number}}",
    heading: "Pengembalian Dana Telah Diproses",
    intro:
      "Pengembalian dana untuk pesanan {{invoice_number}} ({{product_name}}) sebesar {{total}} telah diselesaikan oleh admin {{brand_name}}.",
    footerNote: "Jika ada pertanyaan lanjutan, balas email ini atau hubungi CS resmi kami.",
  },
  test_email: {
    subject: "[Tes SMTP] Koneksi Email {{brand_name}} Aktif",
    heading: "Pengiriman Email Berhasil Terhubung",
    intro:
      "Halo Admin {{brand_name}}, email uji coba ini memastikan konfigurasi SMTP/Mailgun Anda sudah aktif dan siap mengirim struk transaksi ke pembeli.",
    footerNote: "Dikirim otomatis dari Dashboard Admin {{brand_name}}.",
  },
};

function sb() {
  return supabaseAdmin as any;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function interpolateTokens(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-z0-9_]+)\}\}/gi, (_, key: string) => vars[key.toLowerCase()] ?? "");
}

export function renderNataEmailTemplate(args: {
  templateKey: NataEmailTemplateKey;
  customTemplates?: Partial<Record<NataEmailTemplateKey, Partial<NataEmailTemplateDef>>>;
  brandName: string;
  accentColor?: string;
  sampleVars?: Partial<Record<string, string>>;
}): { subject: string; html: string; text: string } {
  const base = DEFAULT_NATA_EMAIL_TEMPLATES[args.templateKey];
  const override = args.customTemplates?.[args.templateKey];
  const def: NataEmailTemplateDef = {
    subject: override?.subject?.trim() || base.subject,
    heading: override?.heading?.trim() || base.heading,
    intro: override?.intro?.trim() || base.intro,
    footerNote: override?.footerNote?.trim() || base.footerNote,
  };

  const vars: Record<string, string> = {
    brand_name: args.brandName || "NataGamestore",
    invoice_number: "NTG-20261220-8841",
    game_name: "Mobile Legends: Bang Bang",
    product_name: "86 Diamonds (78 + 8 Bonus)",
    target: "12345678 (2345)",
    total: "Rp21.318",
    sn: "MLBB-SN-992817440129",
    paid_at: "20 Des 2026, 15:40 WIB",
    ...(args.sampleVars ?? {}),
  };

  const subject = interpolateTokens(def.subject, vars);
  const heading = interpolateTokens(def.heading, vars);
  const intro = interpolateTokens(def.intro, vars);
  const footerNote = interpolateTokens(def.footerNote, vars);
  const accent = /^#[0-9a-fA-F]{6}$/.test(args.accentColor ?? "") ? args.accentColor! : "#E11D48";

  const html = `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f4f4f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0a0a0b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6e6e3;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;border-bottom:1px solid #e6e6e3;background:#08090a;color:#ffffff;">
        <span style="display:inline-block;width:10px;height:10px;border-radius:99px;background:${escapeHtml(accent)};margin-right:8px;"></span>
        <strong style="font-size:15px;letter-spacing:-0.02em;">${escapeHtml(vars.brand_name)}</strong>
        <span style="float:right;font-size:12px;color:#9ca3af;">Struk Transaksi</span>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <h1 style="margin:0 0 10px;font-size:18px;line-height:1.3;color:#0a0a0b;">${escapeHtml(heading)}</h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#5b5e66;">${escapeHtml(intro)}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e6e6e3;border-radius:8px;background:#fbfbfa;font-size:13px;">
          <tr><td style="padding:10px 14px;color:#5b5e66;border-bottom:1px solid #e6e6e3;">Invoice</td><td style="padding:10px 14px;text-align:right;font-family:monospace;font-weight:700;border-bottom:1px solid #e6e6e3;">${escapeHtml(vars.invoice_number)}</td></tr>
          <tr><td style="padding:10px 14px;color:#5b5e66;border-bottom:1px solid #e6e6e3;">Produk</td><td style="padding:10px 14px;text-align:right;font-weight:600;border-bottom:1px solid #e6e6e3;">${escapeHtml(vars.game_name)} · ${escapeHtml(vars.product_name)}</td></tr>
          <tr><td style="padding:10px 14px;color:#5b5e66;border-bottom:1px solid #e6e6e3;">Tujuan</td><td style="padding:10px 14px;text-align:right;font-family:monospace;border-bottom:1px solid #e6e6e3;">${escapeHtml(vars.target)}</td></tr>
          <tr><td style="padding:10px 14px;color:#5b5e66;border-bottom:1px solid #e6e6e3;">Total Bayar</td><td style="padding:10px 14px;text-align:right;font-weight:700;color:${escapeHtml(accent)};border-bottom:1px solid #e6e6e3;">${escapeHtml(vars.total)}</td></tr>
          <tr><td style="padding:10px 14px;color:#5b5e66;">Nomor SN / Referensi</td><td style="padding:10px 14px;text-align:right;font-family:monospace;font-weight:700;color:#047857;">${escapeHtml(vars.sn)}</td></tr>
        </table>
        <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">${escapeHtml(footerNote)}</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${vars.brand_name} - ${heading}`,
    "",
    intro,
    "",
    `Invoice : ${vars.invoice_number}`,
    `Produk  : ${vars.game_name} - ${vars.product_name}`,
    `Tujuan  : ${vars.target}`,
    `Total   : ${vars.total}`,
    `SN      : ${vars.sn}`,
    "",
    footerNote,
  ].join("\n");

  return { subject, html, text };
}

let cachedTransportKey = "";
let cachedTransporter: any = null;

export async function loadNataEmailConfigRow(): Promise<any> {
  const { data } = await sb().from("nata_email_config").select("*").eq("singleton", true).maybeSingle();
  return data ?? null;
}

export function encryptNataSmtpPassword(plain: string): string {
  const enc = encryptSecret(plain);
  if (!enc) throw new Error("ENCRYPTION_KEY_MISSING");
  return enc;
}

export async function sendNataSmtpEmail(args: {
  to: string;
  eventKey: NataEmailTemplateKey;
  entityId?: string;
  brandName: string;
  accentColor?: string;
  sampleVars?: Partial<Record<string, string>>;
}): Promise<{ ok: boolean; error?: string }> {
  const cfg = await loadNataEmailConfigRow();
  const host = String(cfg?.smtp_host || "").trim();
  const port = Number(cfg?.smtp_port || 587);
  const secure = Boolean(cfg?.smtp_secure);
  const user = String(cfg?.smtp_user || "").trim();
  const pass = decryptSecret(cfg?.smtp_password_enc) ?? "";
  const fromEmail = String(cfg?.smtp_from_email || user).trim();
  const fromName = String(cfg?.smtp_from_name || args.brandName || "NataGamestore").trim();
  const replyTo = String(cfg?.smtp_reply_to || "").trim();

  if (!host || !user || !pass || !fromEmail) {
    return {
      ok: false,
      error: "Konfigurasi SMTP/Mailgun NataGamestore belum lengkap (Host, User, Password, dan Email Pengirim wajib diisi).",
    };
  }

  // OWASP Anti-SSRF: tolak host non-publik & resolusi DNS ke IP privat / loopback / cloud metadata
  if (!isSafeSmtpHost(host)) {
    return {
      ok: false,
      error: "Host SMTP tidak diizinkan oleh kebijakan keamanan anti-SSRF (wajib domain publik valid).",
    };
  }
  try {
    const resolved = await dnsLookup(host, { all: true });
    if (!resolved.length || resolved.some((rec) => isPrivateOrReservedIp(rec.address))) {
      return {
        ok: false,
        error: "Host SMTP mengarah ke alamat IP internal/privat dan diblokir oleh kebijakan anti-SSRF.",
      };
    }
  } catch {
    return {
      ok: false,
      error: "Host SMTP tidak dapat diresolusi melalui DNS publik.",
    };
  }

  const rendered = renderNataEmailTemplate({
    templateKey: args.eventKey,
    customTemplates: cfg?.templates_json ?? {},
    brandName: args.brandName,
    accentColor: args.accentColor,
    sampleVars: args.sampleVars,
  });

  try {
    const nodemailer = await import("nodemailer");
    const keyHash = createHash("sha256")
      .update(`${host}:${port}:${secure}:${user}:${pass}`)
      .digest("hex");

    if (!cachedTransporter || cachedTransportKey !== keyHash) {
      cachedTransporter = nodemailer.default.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      cachedTransportKey = keyHash;
    }

    await cachedTransporter.sendMail({
      from: `"${fromName.replace(/"/g, "")}" <${fromEmail}>`,
      to: args.to,
      ...(replyTo ? { replyTo } : {}),
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    try {
      await sb().from("nata_email_logs").insert({
        event_key: args.eventKey,
        recipient_masked: maskEmailAddress(args.to),
        subject: rendered.subject.slice(0, 180),
        entity_id: args.entityId ?? "",
        status: "sent",
        error_message: "",
      });
    } catch {
      // Log gagal tidak boleh menggagalkan hasil kirim email
    }

    return { ok: true };
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message.slice(0, 220) : "Gagal mengirim email SMTP.";
    try {
      await sb().from("nata_email_logs").insert({
        event_key: args.eventKey,
        recipient_masked: maskEmailAddress(args.to),
        subject: rendered.subject.slice(0, 180),
        entity_id: args.entityId ?? "",
        status: "failed",
        error_message: safeMsg,
      });
    } catch {
      // Abaikan bila tabel log tidak tersedia
    }
    return { ok: false, error: "Pengiriman email SMTP gagal. Periksa host, port, username, dan password SMTP." };
  }
}
