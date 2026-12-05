/**
 * Kerangka HTML & teks biasa email transaksional Ebrystore.
 *
 * Arah visual (terinspirasi surat transaksi editorial SaaS + Commerce modern):
 * - Kanvas luar gelap (#141819) membingkai lembar kertas putih bersih (#FFFFFF)
 *   tanpa bingkai membulat berlebihan atau kotak berlapis-lapis.
 * - Header memakai lockup logo resmi Ebrystore (ikon kurva E transparan + wordmark
 *   teks Ebrystore) sehingga tetap tajam di klien modern dan tetap terbaca bila gambar diblokir.
 * - Hierarki tipografi langsung ke inti: judul aktif + ringkasan singkat +
 *   pasangan metadata tanpa garis tabel + satu kartu item tenang + ringkasan total
 *   rata kanan + satu tombol pil solid + footer minimal di luar lembar putih.
 * - Inline styles penuh & struktur tabel agar konsisten di Gmail, Apple Mail, Outlook.
 */

export const EMAIL_COLORS = {
  outerCanvas: "#141819",
  sheet: "#FFFFFF",
  itemSurface: "#F6F8F8",
  swatchBg: "#FFFFFF",
  swatchBorder: "#E4EBEB",
  hairline: "#E8EEEE",
  ink: "#0E1718",
  body: "#4A585A",
  muted: "#617072",
  primary: "#003F42",
  accent: "#007A7A",
  footerPrimary: "#C2CFD1",
  footerMuted: "#8F9EA0",
} as const;

export type EmailStatus = "success" | "pending" | "danger" | null;

export type EmailDetailRow = {
  label: string;
  value: string;
  /** Gunakan font monospace untuk nomor pesanan, tagihan, atau kode referensi. */
  mono?: boolean;
  /** Baris ini dibentangkan selebar penuh (tidak dibagi 2 kolom). */
  fullWidth?: boolean;
};

export type EmailItemEntry = {
  /** Nama produk, jasa, atau jenis mutasi (mis. Top-Up Saldo). */
  title: string;
  /** Keterangan singkat di bawah nama (mis. nama toko atau metode pembayaran). */
  subtitle?: string | null;
  /** Teks di kanan (mis. "Qty: 1" atau label status ringkas). */
  metaRight?: string | null;
  /** Nilai nominal di kanan bawah (mis. "Rp 45.000"). */
  amountRight?: string | null;
  /** Inisial 1-2 huruf untuk kotak monogram kiri. */
  monogram?: string;
};

export type EmailSummaryRow = {
  label: string;
  value: string;
  emphasis?: boolean;
};

export type EmailLayoutInput = {
  /** Judul utama: langsung menyapa & menyebut peristiwa (tanpa badge/eyebrow di atasnya). */
  heading: string;
  /** Ringkasan 1-2 kalimat manusiawi di bawah judul. */
  intro: string;
  /** Pasangan metadata transaksi tanpa kotak tabel (maks 4 butir idealnya). */
  meta?: EmailDetailRow[];
  /** Daftar produk/jasa/mutasi dalam satu permukaan lembut bergaya commerce. */
  items?: EmailItemEntry[];
  /** Ringkasan angka subtotal/biaya/total rata kanan tanpa garis kotak. */
  summary?: EmailSummaryRow[];
  /** Kalimat tenang 1 baris tepat di atas tombol aksi. */
  actionPrompt?: string;
  /** Satu tombol aksi pil utama per email. */
  action?: { label: string; url: string };
  /** Catatan penutup tenang dalam teks polos (tanpa kotak/garis kiri dekoratif). */
  note?: string;
  /** Teks pratinjau singkat di daftar kotak masuk. */
  preview: string;
  /** Tautan berhenti langganan; wajib ada. */
  unsubscribeUrl: string;
  /** Tautan pusat bantuan. */
  helpUrl: string;
  /** URL publik aset ikon logo resmi Ebrystore (opsional, default /brand/ebrystore-logo-mark.png). */
  logoUrl?: string;
};

function defaultLogoUrl(): string {
  const base = (process.env["SITE_URL"] ?? "https://app.ebrystore.my.id").replace(/\/$/, "");
  return `${base}/brand/ebrystore-logo-mark.png`;
}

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

function buildMonogram(title: string, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim().slice(0, 2).toUpperCase();
  const words = title
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return "EB";
}

function renderMetaGrid(meta: EmailDetailRow[]): string {
  if (!meta.length) return "";

  const rowsHtml: string[] = [];
  let i = 0;
  while (i < meta.length) {
    const first = meta[i];
    const next = meta[i + 1];
    const useFullWidth = first.fullWidth || !next || next.fullWidth;

    if (useFullWidth) {
      const valueFont = first.mono ? MONO_STACK : FONT_STACK;
      rowsHtml.push(`<tr>
        <td colspan="2" style="padding:0 0 18px 0;">
          <div style="font-family:${FONT_STACK};font-size:12.5px;font-weight:700;line-height:1.4;color:${EMAIL_COLORS.ink};">${escapeHtml(first.label)}</div>
          <div style="padding-top:3px;font-family:${valueFont};font-size:13.5px;line-height:1.55;color:${EMAIL_COLORS.body};word-break:break-word;">${escapeHtml(first.value)}</div>
        </td>
      </tr>`);
      i += 1;
      continue;
    }

    const leftFont = first.mono ? MONO_STACK : FONT_STACK;
    const rightFont = next.mono ? MONO_STACK : FONT_STACK;
    rowsHtml.push(`<tr>
      <td width="52%" valign="top" style="padding:0 16px 18px 0;">
        <div style="font-family:${FONT_STACK};font-size:12.5px;font-weight:700;line-height:1.4;color:${EMAIL_COLORS.ink};">${escapeHtml(first.label)}</div>
        <div style="padding-top:3px;font-family:${leftFont};font-size:13.5px;line-height:1.55;color:${EMAIL_COLORS.body};word-break:break-word;">${escapeHtml(first.value)}</div>
      </td>
      <td width="48%" valign="top" style="padding:0 0 18px 0;">
        <div style="font-family:${FONT_STACK};font-size:12.5px;font-weight:700;line-height:1.4;color:${EMAIL_COLORS.ink};">${escapeHtml(next.label)}</div>
        <div style="padding-top:3px;font-family:${rightFont};font-size:13.5px;line-height:1.55;color:${EMAIL_COLORS.body};word-break:break-word;">${escapeHtml(next.value)}</div>
      </td>
    </tr>`);
    i += 2;
  }

  return `<tr><td style="padding:26px 0 6px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${rowsHtml.join("")}
    </table>
  </td></tr>`;
}

function renderItemsBlock(items: EmailItemEntry[]): string {
  if (!items.length) return "";

  const rows = items
    .map((item, idx) => {
      const topRule = idx > 0 ? `border-top:1px solid ${EMAIL_COLORS.hairline};padding-top:16px;` : "";
      const bottomPad = idx < items.length - 1 ? "padding-bottom:16px;" : "";
      const mark = buildMonogram(item.title, item.monogram);

      return `<tr>
        <td style="${topRule}${bottomPad}">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="46" valign="middle" style="padding-right:14px;">
                <table role="presentation" width="44" height="44" cellpadding="0" cellspacing="0" style="width:44px;height:44px;background:${EMAIL_COLORS.swatchBg};border:1px solid ${EMAIL_COLORS.swatchBorder};border-radius:6px;">
                  <tr>
                    <td align="center" valign="middle" style="font-family:${FONT_STACK};font-size:13px;font-weight:700;letter-spacing:.03em;color:${EMAIL_COLORS.primary};">${escapeHtml(mark)}</td>
                  </tr>
                </table>
              </td>
              <td valign="middle" style="padding-right:12px;">
                <div style="font-family:${FONT_STACK};font-size:13.5px;font-weight:700;line-height:1.4;color:${EMAIL_COLORS.ink};">${escapeHtml(item.title)}</div>
                ${
                  item.subtitle
                    ? `<div style="padding-top:2px;font-family:${FONT_STACK};font-size:12px;line-height:1.45;color:${EMAIL_COLORS.muted};">${escapeHtml(item.subtitle)}</div>`
                    : ""
                }
              </td>
              ${
                item.metaRight || item.amountRight
                  ? `<td align="right" valign="middle" style="white-space:nowrap;">
                      ${
                        item.amountRight
                          ? `<div style="font-family:${FONT_STACK};font-size:13.5px;font-weight:700;line-height:1.4;color:${EMAIL_COLORS.ink};font-variant-numeric:tabular-nums;">${escapeHtml(item.amountRight)}</div>`
                          : ""
                      }
                      ${
                        item.metaRight
                          ? `<div style="padding-top:2px;font-family:${FONT_STACK};font-size:12px;line-height:1.4;color:${EMAIL_COLORS.muted};font-variant-numeric:tabular-nums;">${escapeHtml(item.metaRight)}</div>`
                          : ""
                      }
                    </td>`
                  : ""
              }
            </tr>
          </table>
        </td>
      </tr>`;
    })
    .join("");

  return `<tr><td style="padding:10px 0 0 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.itemSurface};border-radius:4px;">
      <tr><td style="padding:18px 20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${rows}
        </table>
      </td></tr>
    </table>
  </td></tr>`;
}

function renderSummaryBlock(summary: EmailSummaryRow[]): string {
  if (!summary.length) return "";

  const rows = summary
    .map((row) => {
      const isTotal = Boolean(row.emphasis);
      const topPad = isTotal ? "12px" : "4px";
      const topRule = isTotal ? `border-top:1px solid ${EMAIL_COLORS.hairline};` : "";
      const labelStyle = isTotal
        ? `font-size:13.5px;font-weight:700;color:${EMAIL_COLORS.ink};`
        : `font-size:13px;font-weight:500;color:${EMAIL_COLORS.muted};`;
      const valueStyle = isTotal
        ? `font-size:15px;font-weight:700;color:${EMAIL_COLORS.ink};`
        : `font-size:13px;font-weight:600;color:${EMAIL_COLORS.body};`;

      return `<tr>
        <td align="left" style="padding:${topPad} 12px 4px 0;${topRule}font-family:${FONT_STACK};${labelStyle}">${escapeHtml(row.label)}</td>
        <td align="right" style="padding:${topPad} 0 4px 0;${topRule}font-family:${FONT_STACK};${valueStyle}font-variant-numeric:tabular-nums;white-space:nowrap;">${escapeHtml(row.value)}</td>
      </tr>`;
    })
    .join("");

  return `<tr><td style="padding:18px 0 0 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${rows}
    </table>
  </td></tr>`;
}

/**
 * Bangun HTML email transaksional Ebrystore bergaya editorial SaaS + Commerce.
 */
export function renderEmail(input: EmailLayoutInput): string {
  const logoUrl = input.logoUrl?.trim() || defaultLogoUrl();
  const metaBlock = input.meta?.length ? renderMetaGrid(input.meta) : "";
  const itemsBlock = input.items?.length ? renderItemsBlock(input.items) : "";
  const summaryBlock = input.summary?.length ? renderSummaryBlock(input.summary) : "";

  const actionPromptBlock = input.actionPrompt
    ? `<tr><td style="padding:26px 0 0 0;font-family:${FONT_STACK};font-size:13.5px;line-height:1.6;color:${EMAIL_COLORS.body};">${escapeHtml(input.actionPrompt)}</td></tr>`
    : "";

  const actionBlock = input.action
    ? `<tr><td style="padding:${input.actionPrompt ? "16px" : "26px"} 0 0 0;">
         <a href="${escapeHtml(input.action.url)}" style="display:inline-block;padding:14px 32px;border-radius:999px;background:${EMAIL_COLORS.primary};color:#FFFFFF;font-family:${FONT_STACK};font-size:11.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;text-decoration:none;line-height:1.2;">${escapeHtml(input.action.label)}</a>
       </td></tr>`
    : "";

  const noteBlock = input.note
    ? `<tr><td style="padding:22px 0 0 0;font-family:${FONT_STACK};font-size:12.5px;line-height:1.65;color:${EMAIL_COLORS.muted};">${escapeHtml(input.note)}</td></tr>`
    : "";

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(input.heading)}</title>
<style>
@media only screen and (max-width: 520px) {
  .ebry-outer { padding: 16px 10px 28px 10px !important; }
  .ebry-header-pad { padding: 28px 24px 0 24px !important; }
  .ebry-body-pad { padding: 26px 24px 36px 24px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${EMAIL_COLORS.outerCanvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(input.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.outerCanvas};">
  <tr>
    <td align="center" class="ebry-outer" style="padding:28px 16px 40px 16px;">
      <table role="presentation" width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;">
        <tr>
          <td style="background:${EMAIL_COLORS.sheet};border-radius:2px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td class="ebry-header-pad" style="padding:38px 44px 0 44px;">
                  <table role="presentation" cellpadding="0" cellspacing="0">
                    <tr>
                      <td valign="middle">
                        <img src="${escapeHtml(logoUrl)}" alt="" width="25" height="32" style="display:block;width:25px;height:32px;border:0;outline:none;text-decoration:none;" />
                      </td>
                      <td valign="middle" style="padding-left:11px;font-family:${FONT_STACK};font-size:20px;font-weight:700;line-height:1;letter-spacing:-.025em;color:${EMAIL_COLORS.ink};">Ebrystore</td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td class="ebry-body-pad" style="padding:30px 44px 44px 44px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding:0 0 12px 0;font-family:${FONT_STACK};font-size:23px;font-weight:700;line-height:1.28;letter-spacing:-.025em;color:${EMAIL_COLORS.ink};">${escapeHtml(input.heading)}</td>
                    </tr>
                    <tr>
                      <td style="padding:0;font-family:${FONT_STACK};font-size:14px;line-height:1.68;color:${EMAIL_COLORS.body};">${escapeHtml(input.intro)}</td>
                    </tr>
                    ${metaBlock}
                    ${itemsBlock}
                    ${summaryBlock}
                    ${actionPromptBlock}
                    ${actionBlock}
                    ${noteBlock}
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:28px 20px 6px 20px;font-family:${FONT_STACK};font-size:12px;line-height:1.75;color:${EMAIL_COLORS.footerMuted};">
            <div style="font-size:12.5px;font-weight:600;color:${EMAIL_COLORS.footerPrimary};">Ebrystore</div>
            <div style="padding-top:4px;">Dikirim otomatis untuk aktivitas akunmu di app.ebrystore.my.id</div>
            <div style="padding-top:10px;">
              <a href="${escapeHtml(input.helpUrl)}" style="color:${EMAIL_COLORS.footerPrimary};text-decoration:underline;">Pusat Bantuan</a>
              &nbsp;&middot;&nbsp;
              <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:${EMAIL_COLORS.footerMuted};text-decoration:underline;">Berhenti menerima email transaksi</a>
            </div>
            <div style="padding-top:12px;font-size:11.5px;color:${EMAIL_COLORS.footerMuted};">
              Ebrystore tidak pernah meminta kata sandi atau kode OTP melalui email.
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/**
 * Versi teks biasa (wajib ada agar deliverability tinggi & terbaca di klien teks).
 */
export function renderEmailText(input: EmailLayoutInput): string {
  const lines: string[] = [];
  lines.push("Ebrystore");
  lines.push("");
  lines.push(input.heading);
  lines.push("");
  lines.push(input.intro);

  if (input.meta?.length) {
    lines.push("");
    for (const row of input.meta) {
      lines.push(`${row.label}: ${row.value}`);
    }
  }

  if (input.items?.length) {
    lines.push("");
    for (const item of input.items) {
      const parts = [item.title];
      if (item.subtitle) parts.push(`(${item.subtitle})`);
      if (item.metaRight) parts.push(`[${item.metaRight}]`);
      if (item.amountRight) parts.push(item.amountRight);
      lines.push(`- ${parts.join(" ")}`);
    }
  }

  if (input.summary?.length) {
    lines.push("");
    for (const row of input.summary) {
      lines.push(`${row.label}: ${row.value}`);
    }
  }

  if (input.actionPrompt) {
    lines.push("");
    lines.push(input.actionPrompt);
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
  lines.push("Ebrystore tidak pernah meminta kata sandi atau kode OTP melalui email.");
  lines.push(`Pusat Bantuan: ${input.helpUrl}`);
  lines.push(`Berhenti menerima email transaksi: ${input.unsubscribeUrl}`);
  return lines.join("\n");
}
