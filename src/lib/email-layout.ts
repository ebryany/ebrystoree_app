/**
 * Kerangka HTML email transaksional Ebrystore (standar SaaS + Marketplace modern).
 *
 * Batasan klien email yang dipatuhi secara ketat:
 * - Struktur memakai <table> agar konsisten di Gmail, Apple Mail, dan Outlook.
 * - Semua gaya ditulis inline (banyak klien membuang <style> di <head>).
 * - Zero tag <img> dan zero piksel pelacak (terbaca penuh walau gambar diblokir).
 * - Warna hex dari token desain Ebrystore (Ink-Teal #003F42 / Accent #007A7A).
 * - Satu tombol aksi utama per email (#007A7A maksimal 2x: 1 tombol + 1 link bantuan).
 */

export const EMAIL_COLORS = {
  background: "#F3F6F6",
  card: "#FFFFFF",
  surface: "#F6F9F9",
  foreground: "#071F21",
  mutedFg: "#526669",
  subtleFg: "#6B7E81",
  primary: "#003F42",
  accent: "#007A7A",
  border: "#DCE5E5",
  track: "#E6EEEE",
  success: "#1F8A59",
  successSoft: "#EBF7F1",
  warning: "#D99216",
  warningSoft: "#FEF7E8",
  danger: "#C92A2A",
  dangerSoft: "#FDECEC",
} as const;

export type EmailStatus = "success" | "pending" | "danger" | null;

export type EmailDetailRow = {
  label: string;
  value: string;
  /** Gunakan monospace untuk nomor pesanan, tagihan, atau kode referensi. */
  mono?: boolean;
  /** Sorot baris sebagai total akhir. */
  highlight?: boolean;
};

export type EmailHeroAmount = {
  label: string;
  value: string;
  caption?: string;
};

export type EmailLayoutInput = {
  /** Label kategori singkat di kanan header (mis. "STRUK PEMBAYARAN"). */
  eyebrow?: string;
  /** Bilah progres 4 segmen (1-4) agar seragam dengan Struk Tiket web. */
  progressStep?: 1 | 2 | 3 | 4;
  /** Judul utama: kalimat aktif yang menyebut apa yang terjadi. */
  heading: string;
  /** Ringkasan 1-2 kalimat di bawah judul. */
  intro: string;
  /** Badge status; null bila email tidak menyatakan status. */
  status?: EmailStatus;
  /** Label badge, mis. "Lunas", "Selesai", "Perlu ditinjau". */
  statusLabel?: string;
  /** Sorotan nominal utama bergaya struk marketplace. */
  heroAmount?: EmailHeroAmount;
  /** Judul kecil di atas tabel rincian (default "Rincian transaksi"). */
  detailsTitle?: string;
  /** Baris detail transaksi dari data nyata. */
  details?: EmailDetailRow[];
  /** Satu tindakan utama. */
  action?: { label: string; url: string };
  /** Catatan penjelas di bawah tombol (langkah lanjutan, jaminan escrow). */
  note?: string;
  /** Teks pratinjau yang muncul di daftar kotak masuk. */
  preview: string;
  /** Tautan berhenti langganan; wajib ada. */
  unsubscribeUrl: string;
  /** Tautan pusat bantuan. */
  helpUrl: string;
};

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO_STACK =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STATUS_STYLE: Record<
  Exclude<EmailStatus, null>,
  { bg: string; fg: string; bar: string }
> = {
  success: { bg: EMAIL_COLORS.successSoft, fg: EMAIL_COLORS.success, bar: EMAIL_COLORS.success },
  pending: { bg: EMAIL_COLORS.warningSoft, fg: "#8C5A00", bar: EMAIL_COLORS.warning },
  danger: { bg: EMAIL_COLORS.dangerSoft, fg: EMAIL_COLORS.danger, bar: EMAIL_COLORS.danger },
};

function renderProgressStrip(step: 1 | 2 | 3 | 4, status: EmailStatus): string {
  const fillColor = status ? STATUS_STYLE[status].bar : EMAIL_COLORS.primary;
  const cells = [1, 2, 3, 4]
    .map((idx) => {
      const bg = idx <= step ? fillColor : EMAIL_COLORS.track;
      const padRight = idx < 4 ? "padding-right:6px;" : "";
      return `<td width="25%" style="${padRight}"><div style="height:5px;line-height:5px;font-size:1px;border-radius:999px;background:${bg};">&nbsp;</div></td>`;
    })
    .join("");
  return `<tr><td style="padding:0 0 20px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>
  </td></tr>`;
}

/**
 * Bangun HTML email modern standar SaaS + Marketplace.
 */
export function renderEmail(input: EmailLayoutInput): string {
  const progressStrip = input.progressStep
    ? renderProgressStrip(input.progressStep, input.status ?? null)
    : "";

  const statusBadge =
    input.status && input.statusLabel
      ? `<tr><td style="padding:0 0 12px 0;">
           <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${STATUS_STYLE[input.status].bg};color:${STATUS_STYLE[input.status].fg};font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">${escapeHtml(input.statusLabel)}</span>
         </td></tr>`
      : "";

  const heroAmountBlock = input.heroAmount
    ? `<tr><td style="padding:0 0 18px 0;">
         <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.surface};border:1px solid ${EMAIL_COLORS.border};border-radius:12px;">
           <tr><td style="padding:18px 20px;">
             <div style="font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${EMAIL_COLORS.subtleFg};">${escapeHtml(input.heroAmount.label)}</div>
             <div style="padding-top:6px;font-family:${FONT_STACK};font-size:28px;font-weight:700;line-height:1.15;letter-spacing:-.02em;color:${EMAIL_COLORS.foreground};font-variant-numeric:tabular-nums;">${escapeHtml(input.heroAmount.value)}</div>
             ${
               input.heroAmount.caption
                 ? `<div style="padding-top:6px;font-family:${FONT_STACK};font-size:12px;line-height:1.5;color:${EMAIL_COLORS.mutedFg};">${escapeHtml(input.heroAmount.caption)}</div>`
                 : ""
             }
           </td></tr>
         </table>
       </td></tr>`
    : "";

  const detailsBlock =
    input.details && input.details.length
      ? `<tr><td style="padding:0 0 22px 0;">
           <div style="padding:0 0 8px 0;font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${EMAIL_COLORS.subtleFg};">${escapeHtml(input.detailsTitle ?? "Rincian transaksi")}</div>
           <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${EMAIL_COLORS.border};border-radius:12px;border-collapse:separate;">
             ${input.details
               .map((row, index) => {
                 const topBorder = index > 0 ? `border-top:1px solid ${EMAIL_COLORS.border};` : "";
                 const rowBg = row.highlight ? `background:${EMAIL_COLORS.surface};` : "";
                 const valueFont = row.mono ? MONO_STACK : FONT_STACK;
                 const valueSize = row.highlight ? "14px" : "13px";
                 const labelWeight = row.highlight ? "700" : "500";
                 const labelColor = row.highlight ? EMAIL_COLORS.foreground : EMAIL_COLORS.mutedFg;
                 return `<tr>
                   <td style="padding:12px 16px;${topBorder}${rowBg}font-family:${FONT_STACK};font-size:13px;font-weight:${labelWeight};color:${labelColor};">${escapeHtml(row.label)}</td>
                   <td align="right" style="padding:12px 16px;${topBorder}${rowBg}font-family:${valueFont};font-size:${valueSize};font-weight:700;color:${EMAIL_COLORS.foreground};font-variant-numeric:tabular-nums;">${escapeHtml(row.value)}</td>
                 </tr>`;
               })
               .join("")}
           </table>
         </td></tr>`
      : "";

  const actionBlock = input.action
    ? `<tr><td style="padding:0 0 20px 0;">
         <a href="${escapeHtml(input.action.url)}" style="display:inline-block;padding:13px 26px;border-radius:999px;background:${EMAIL_COLORS.accent};color:#FFFFFF;font-family:${FONT_STACK};font-size:14px;font-weight:700;text-decoration:none;letter-spacing:-.01em;">${escapeHtml(input.action.label)}</a>
       </td></tr>`
    : "";

  const noteBlock = input.note
    ? `<tr><td style="padding:0;">
         <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.surface};border-left:3px solid ${EMAIL_COLORS.primary};border-radius:0 10px 10px 0;">
           <tr><td style="padding:12px 14px;font-family:${FONT_STACK};font-size:12.5px;line-height:1.6;color:${EMAIL_COLORS.mutedFg};">${escapeHtml(input.note)}</td></tr>
         </table>
       </td></tr>`
    : "";

  const eyebrowRight = input.eyebrow
    ? `<td align="right" valign="middle" style="font-family:${MONO_STACK};font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${EMAIL_COLORS.subtleFg};">${escapeHtml(input.eyebrow)}</td>`
    : "";

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(input.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${EMAIL_COLORS.background};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.background};padding:28px 12px;">
  <tr><td align="center">
    <table role="presentation" width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;">
      <tr><td style="padding:0 4px 16px 4px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td valign="middle">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td valign="middle" style="width:28px;height:28px;border-radius:8px;background:${EMAIL_COLORS.primary};color:#FFFFFF;font-family:${FONT_STACK};font-size:14px;font-weight:800;text-align:center;line-height:28px;">E</td>
                  <td valign="middle" style="padding-left:10px;font-family:${FONT_STACK};font-size:17px;font-weight:800;color:${EMAIL_COLORS.primary};letter-spacing:-.02em;">Ebrystore</td>
                </tr>
              </table>
            </td>
            ${eyebrowRight}
          </tr>
        </table>
      </td></tr>
      <tr><td style="background:${EMAIL_COLORS.card};border:1px solid ${EMAIL_COLORS.border};border-radius:18px;padding:28px 26px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${progressStrip}
          ${statusBadge}
          <tr><td style="padding:0 0 8px 0;font-family:${FONT_STACK};font-size:22px;font-weight:700;line-height:1.25;letter-spacing:-.02em;color:${EMAIL_COLORS.foreground};">${escapeHtml(input.heading)}</td></tr>
          <tr><td style="padding:0 0 20px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.65;color:${EMAIL_COLORS.mutedFg};">${escapeHtml(input.intro)}</td></tr>
          ${heroAmountBlock}
          ${detailsBlock}
          ${actionBlock}
          ${noteBlock}
        </table>
      </td></tr>
      <tr><td style="padding:20px 6px 0 6px;font-family:${FONT_STACK};font-size:12px;line-height:1.7;color:${EMAIL_COLORS.subtleFg};">
        <div style="padding-bottom:6px;color:${EMAIL_COLORS.mutedFg};">
          Keamanan akun: Ebrystore tidak pernah meminta kata sandi atau kode OTP melalui email.
        </div>
        Butuh bantuan? <a href="${escapeHtml(input.helpUrl)}" style="color:${EMAIL_COLORS.accent};font-weight:600;text-decoration:underline;">Buka pusat bantuan</a>.<br>
        Email ini dikirim otomatis untuk aktivitas transaksi akunmu di app.ebrystore.my.id.
        <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:${EMAIL_COLORS.mutedFg};text-decoration:underline;">Berhenti menerima email transaksi</a>.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/**
 * Versi teks biasa (wajib ada agar deliverability tinggi & terbaca di klien teks).
 */
export function renderEmailText(input: EmailLayoutInput): string {
  const lines: string[] = [];
  lines.push(input.eyebrow ? `Ebrystore | ${input.eyebrow}` : "Ebrystore");
  lines.push("");
  if (input.statusLabel) lines.push(`[${input.statusLabel}]`);
  lines.push(input.heading);
  lines.push("");
  lines.push(input.intro);
  if (input.heroAmount) {
    lines.push("");
    lines.push(`${input.heroAmount.label}: ${input.heroAmount.value}`);
    if (input.heroAmount.caption) lines.push(input.heroAmount.caption);
  }
  if (input.details?.length) {
    lines.push("");
    if (input.detailsTitle) lines.push(input.detailsTitle.toUpperCase());
    for (const row of input.details) lines.push(`${row.label}: ${row.value}`);
  }
  if (input.action) {
    lines.push("");
    lines.push(`${input.action.label}: ${input.action.url}`);
  }
  if (input.note) {
    lines.push("");
    lines.push(input.note);
  }
  lines.push("");
  lines.push("Keamanan akun: Ebrystore tidak pernah meminta kata sandi atau kode OTP melalui email.");
  lines.push(`Bantuan: ${input.helpUrl}`);
  lines.push(`Berhenti menerima email transaksi: ${input.unsubscribeUrl}`);
  return lines.join("\n");
}
