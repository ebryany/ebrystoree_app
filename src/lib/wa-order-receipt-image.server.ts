/**
 * Server-only: Renderer Gambar Struk Transaksi Resmi Ebrystore untuk WhatsApp
 * (mengikuti estetika tiket `OrderReceiptTicket` di web, memakai SVG + `sharp`).
 *
 * Mendukung 2 varian utama:
 * 1. `awaiting_payment`: Struk Tagihan Resmi yang dapat digabungkan (composite lossless PNG)
 *    dengan gambar QRIS tajam (`420x420` nearest-neighbor + quiet-zone putih) sehingga
 *    pembeli Bot WA maupun web menerima 1 gambar struk + QRIS yang rapi dan mudah dipindai.
 * 2. `paid`: Struk Pembayaran Berhasil Resmi (badge hijau, rincian item, subtotal,
 *    biaya layanan, metode pembayaran, dan waktu lunas WIB).
 */
import { formatIdrPlain, formatWibShort } from "./wa-commerce-copy";

export type WaOrderReceiptItemInput = {
  name: string;
  quantity: number;
  total: number;
};

export type WaOrderReceiptPpobInfo = {
  customerNo: string;
  skuCode?: string | null;
  serialNumber?: string | null;
  customerLabel?: string | null;
};

export type WaOrderReceiptRenderInput = {
  variant: "awaiting_payment" | "paid";
  orderNumber: string;
  buyerName?: string | null;
  timestampIso?: string | null;
  expiredAtIso?: string | null;
  paymentMethodLabel?: string | null;
  items: WaOrderReceiptItemInput[];
  subtotal: number;
  adminFee?: number;
  gatewayExtraFee?: number;
  creditUsed?: number;
  totalPayable: number;
  hasUniqueCodeOrFee?: boolean;
  /** Jika diisi (base64 PNG/JPEG QRIS), dikomposisikan tajam di dalam kartu struk tagihan. */
  qrPngBase64?: string | null;
  /** Detail transaksi TerasPPOB (Nomor Tujuan & Serial Number / Token PLN). */
  ppobInfo?: WaOrderReceiptPpobInfo | null;
};

export type WaRenderedReceiptImage = {
  base64: string;
  mimetype: "image/png" | "image/jpeg";
  filename: string;
};

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncateText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3)).trim()}...`;
}

export function resolveWaReceiptPaymentMethodLabel(
  method?: string | null,
  provider?: string | null,
  creditUsed = 0,
  amountDue = 0,
): string {
  if (creditUsed > 0 && amountDue <= 0) return "Saldo Ebrystore";
  const m = (method ?? "").toLowerCase();
  const p = (provider ?? "").toLowerCase();
  if (p === "shopeepay_qris") return "ShopeePay QRIS";
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris" || p === "sumopod") return "QRIS Otomatis";
  if (m === "manual_transfer" || p === "manual") return "Transfer Manual DANA";
  if (m === "credit" || p === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

/**
 * Render gambar Struk Transaksi Resmi Ebrystore (dengan atau tanpa komposisi QRIS tajam).
 */
export async function renderWaOrderReceiptImage(
  input: WaOrderReceiptRenderInput,
): Promise<WaRenderedReceiptImage> {
  const isPaid = input.variant === "paid";
  const hasQr = !isPaid && Boolean(input.qrPngBase64 && input.qrPngBase64.trim().length > 40);
  const ppobSn = isPaid ? (input.ppobInfo?.serialNumber?.trim() || "") : "";
  const hasSnBox = Boolean(ppobSn);

  const width = 920;
  const padX = 48;
  const cardX = padX;
  const cardW = width - padX * 2; // 824
  const innerLeft = cardX + 44;
  const innerRight = cardX + cardW - 44;
  const cardTop = 40;

  // Hitung jumlah baris rincian agar tinggi kartu proporsional dan tidak pernah terpotong
  const visibleItems = input.items.slice(0, 4);
  const extraItemCount = Math.max(0, input.items.length - visibleItems.length);
  const metaRows: Array<[string, string, boolean?]> = [
    ["Nomor Pesanan", input.orderNumber, true],
    ["Waktu", formatWibShort(input.timestampIso ?? new Date().toISOString()) || "Baru saja"],
    ["Pembeli", truncateText(input.buyerName?.trim() || "Pembeli Ebrystore", 30)],
    ["Metode", truncateText(input.paymentMethodLabel?.trim() || "QRIS Otomatis", 34)],
  ];
  if (input.ppobInfo?.customerNo) {
    metaRows.push(["Nomor Tujuan", truncateText(input.ppobInfo.customerNo.trim(), 34), true]);
  }
  if (input.ppobInfo?.customerLabel?.trim()) {
    metaRows.push(["Nama Pelanggan", truncateText(input.ppobInfo.customerLabel.trim(), 32)]);
  }
  if (!isPaid && input.expiredAtIso) {
    const expWib = formatWibShort(input.expiredAtIso);
    if (expWib) metaRows.push(["Batas Bayar", expWib]);
  }

  const feeTotal = Math.max(0, Math.round((input.adminFee ?? 0) + (input.gatewayExtraFee ?? 0)));
  const creditUsed = Math.max(0, Math.round(input.creditUsed ?? 0));

  const snLines: string[] = [];
  if (hasSnBox) {
    const cleanSn = ppobSn.replace(/\s+/g, " ");
    if (cleanSn.length <= 36) {
      snLines.push(cleanSn);
    } else {
      snLines.push(cleanSn.slice(0, 36));
      snLines.push(truncateText(cleanSn.slice(36), 36));
    }
  }

  const headerSectionH = 264; // Brand bar + Status pill + Big Rupiah Total
  const qrSectionH = hasQr ? 548 : 0; // Perforation + QR box (444px white box) + scan caption
  const snSectionH = hasSnBox ? (snLines.length > 1 ? 156 : 126) : 0;
  const metaSectionH = 38 + metaRows.length * 46 + 22;
  const itemRowCount = Math.max(1, visibleItems.length) + (extraItemCount > 0 ? 1 : 0);
  const summaryRowCount =
    1 + // Subtotal
    (feeTotal > 0 ? 1 : 0) +
    (creditUsed > 0 ? 1 : 0) +
    1; // Total akhir
  const itemsSectionH = 54 + itemRowCount * 42 + 24 + summaryRowCount * 42 + 24;
  const footerH = 82;

  const cardH = headerSectionH + qrSectionH + snSectionH + metaSectionH + itemsSectionH + footerH;
  const height = cardTop + cardH + 40;

  // Warna semantik mengikuti palet Ebrystore Ink-Teal & OrderReceiptTicket
  const badgeFill = isPaid ? "#DCFCE7" : "#FEF3C7";
  const badgeStroke = isPaid ? "#86EFAC" : "#FCD34D";
  const badgeText = isPaid ? "#166534" : "#92400E";
  const badgeLabel = isPaid ? "PEMBAYARAN BERHASIL" : "MENUNGGU PEMBAYARAN";
  const totalHeading = isPaid ? "TOTAL DIBAYAR" : "TOTAL TAGIHAN";
  const totalSubtitle = isPaid
    ? "Pembayaran terkonfirmasi otomatis di sistem Ebrystore"
    : input.hasUniqueCodeOrFee
      ? "Bayar nominal tepat (sudah termasuk biaya layanan & kode unik)"
      : "Selesaikan pembayaran sebelum batas waktu berakhir";

  const divider1Y = cardTop + headerSectionH;
  const qrBoxTop = divider1Y + 28;
  const qrWhiteSize = 416;
  const qrWhiteX = Math.round((width - qrWhiteSize) / 2);
  const qrWhiteY = qrBoxTop + 50;
  const qrImageSize = 376;
  const qrImageX = Math.round((width - qrImageSize) / 2);
  const qrImageY = qrWhiteY + Math.round((qrWhiteSize - qrImageSize) / 2);

  const snBoxTop = divider1Y + (hasQr ? qrSectionH : 0) + 22;
  const metaStartY = divider1Y + qrSectionH + snSectionH;

  const snBlockSvg = hasSnBox
    ? `
  <rect x="${innerLeft}" y="${snBoxTop}" width="${innerRight - innerLeft}" height="${snSectionH - 30}" rx="18" fill="#F0FDFA" stroke="#5EEAD4" stroke-width="2" />
  <text x="${width / 2}" y="${snBoxTop + 34}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="700" letter-spacing="1.2" fill="#0F3D39">SERIAL NUMBER / TOKEN (SN)</text>
  ${snLines
    .map(
      (line, idx) =>
        `<text x="${width / 2}" y="${snBoxTop + 72 + idx * 32}" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-size="25" font-weight="700" fill="#0F172A">${escapeXml(line)}</text>`,
    )
    .join("\n  ")}
`
    : "";
  const metaRowsSvg = metaRows
    .map(([label, val, isMono], idx) => {
      const y = metaStartY + 52 + idx * 46;
      return [
        `<text x="${innerLeft}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" fill="#64748B">${escapeXml(label)}</text>`,
        `<text x="${innerRight}" y="${y}" text-anchor="end" font-family="${isMono ? "DejaVu Sans Mono, monospace" : "DejaVu Sans, Arial, sans-serif"}" font-size="${isMono ? "23" : "22"}" font-weight="${isMono ? "700" : "600"}" fill="#0F172A">${escapeXml(val)}</text>`,
      ].join("\n");
    })
    .join("\n");

  const itemsStartY = metaStartY + metaSectionH;
  const itemRowsList =
    visibleItems.length > 0
      ? visibleItems
      : [{ name: "Produk Digital Ebrystore", quantity: 1, total: input.subtotal || input.totalPayable }];

  const itemsSvgParts: string[] = [];
  itemRowsList.forEach((it, idx) => {
    const y = itemsStartY + 62 + idx * 42;
    const label = it.quantity > 1 ? `${truncateText(it.name, 34)} (${it.quantity}x)` : truncateText(it.name, 38);
    itemsSvgParts.push(
      `<text x="${innerLeft}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="500" fill="#1E293B">${escapeXml(label)}</text>`,
      `<text x="${innerRight}" y="${y}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="600" fill="#0F172A">${escapeXml(formatIdrPlain(it.total))}</text>`,
    );
  });
  if (extraItemCount > 0) {
    const y = itemsStartY + 62 + itemRowsList.length * 42;
    itemsSvgParts.push(
      `<text x="${innerLeft}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" fill="#64748B">+${extraItemCount} item lainnya</text>`,
    );
  }

  const summaryDividerY = itemsStartY + 54 + itemRowCount * 42 + 8;
  const summaryRows: Array<[string, string, boolean]> = [
    ["Subtotal", formatIdrPlain(input.subtotal), false],
  ];
  if (feeTotal > 0) {
    summaryRows.push([
      input.hasUniqueCodeOrFee ? "Biaya Layanan & Kode Unik" : "Biaya Layanan",
      formatIdrPlain(feeTotal),
      false,
    ]);
  }
  if (creditUsed > 0) {
    summaryRows.push(["Potongan Saldo", `-${formatIdrPlain(creditUsed)}`, false]);
  }
  summaryRows.push([
    isPaid ? "Total Pembayaran" : "Total Bayar Tepat",
    formatIdrPlain(input.totalPayable),
    true,
  ]);

  const summarySvg = summaryRows
    .map(([label, val, bold], idx) => {
      const y = summaryDividerY + 40 + idx * 42;
      return [
        `<text x="${innerLeft}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${bold ? "24" : "21"}" font-weight="${bold ? "700" : "500"}" fill="${bold ? "#0F172A" : "#64748B"}">${escapeXml(label)}</text>`,
        `<text x="${innerRight}" y="${y}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="${bold ? "26" : "21"}" font-weight="${bold ? "700" : "600"}" fill="${bold ? "#0F3D39" : "#0F172A"}">${escapeXml(val)}</text>`,
      ].join("\n");
    })
    .join("\n");

  const footerTopY = cardTop + cardH - footerH;

  const qrBlockSvg = hasQr
    ? `
  <rect x="${innerLeft}" y="${qrBoxTop}" width="${innerRight - innerLeft}" height="498" rx="22" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2" />
  <text x="${width / 2}" y="${qrBoxTop + 34}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" letter-spacing="1.2" fill="#0F3D39">PINDAI QRIS UNTUK MEMBAYAR</text>
  <rect x="${qrWhiteX}" y="${qrWhiteY}" width="${qrWhiteSize}" height="${qrWhiteSize}" rx="18" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2" />
  <text x="${width / 2}" y="${qrWhiteY + qrWhiteSize + 24}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" fill="#475569">GoPay · OVO · DANA · ShopeePay · Mobile Banking</text>

  <line x1="${cardX + 26}" y1="${metaStartY}" x2="${cardX + cardW - 26}" y2="${metaStartY}" stroke="#CBD5E1" stroke-width="2" stroke-dasharray="10 10" />
  <circle cx="${cardX}" cy="${metaStartY}" r="18" fill="#EEF2F3" />
  <circle cx="${cardX + cardW}" cy="${metaStartY}" r="18" fill="#EEF2F3" />
`
    : "";

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#EEF2F3" />

  <!-- Kartu Tiket Struk Resmi -->
  <rect x="${cardX}" y="${cardTop}" width="${cardW}" height="${cardH}" rx="34" fill="#FFFFFF" stroke="#D5DEE0" stroke-width="2" />

  <!-- Header Brand & Status -->
  <rect x="${innerLeft}" y="${cardTop + 34}" width="64" height="64" rx="16" fill="#0F3D39" />
  <text x="${innerLeft + 32}" y="${cardTop + 78}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="36" font-weight="800" fill="#FFFFFF">E</text>
  <text x="${innerLeft + 82}" y="${cardTop + 62}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="800" fill="#0F172A">EBRYSTORE</text>
  <text x="${innerLeft + 82}" y="${cardTop + 88}" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" fill="#64748B">Struk Transaksi Resmi</text>

  <rect x="${innerRight - 284}" y="${cardTop + 44}" width="284" height="44" rx="22" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="1.5" />
  <text x="${innerRight - 142}" y="${cardTop + 72}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="700" fill="${badgeText}">${escapeXml(badgeLabel)}</text>

  <!-- Nominal Utama -->
  <text x="${width / 2}" y="${cardTop + 148}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="700" letter-spacing="1.4" fill="#64748B">${escapeXml(totalHeading)}</text>
  <text x="${width / 2}" y="${cardTop + 210}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="54" font-weight="800" fill="#0F3D39">${escapeXml(formatIdrPlain(input.totalPayable))}</text>
  <text x="${width / 2}" y="${cardTop + 244}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" fill="#475569">${escapeXml(totalSubtitle)}</text>

  <!-- Perforasi Tiket 1 -->
  <line x1="${cardX + 26}" y1="${divider1Y}" x2="${cardX + cardW - 26}" y2="${divider1Y}" stroke="#CBD5E1" stroke-width="2" stroke-dasharray="10 10" />
  <circle cx="${cardX}" cy="${divider1Y}" r="18" fill="#EEF2F3" />
  <circle cx="${cardX + cardW}" cy="${divider1Y}" r="18" fill="#EEF2F3" />

  ${qrBlockSvg}
  ${snBlockSvg}

  <!-- Metadata Transaksi -->
  ${metaRowsSvg}

  <!-- Rincian Item & Ringkasan Harga -->
  <line x1="${innerLeft}" y1="${itemsStartY}" x2="${innerRight}" y2="${itemsStartY}" stroke="#E2E8F0" stroke-width="2" />
  <text x="${innerLeft}" y="${itemsStartY + 30}" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="1" fill="#64748B">RINCIAN PESANAN</text>
  ${itemsSvgParts.join("\n  ")}

  <line x1="${innerLeft}" y1="${summaryDividerY}" x2="${innerRight}" y2="${summaryDividerY}" stroke="#E2E8F0" stroke-width="2" />
  ${summarySvg}

  <!-- Footer Ink-Teal -->
  <path d="M ${cardX} ${footerTopY} H ${cardX + cardW} V ${cardTop + cardH - 34} Q ${cardX + cardW} ${cardTop + cardH} ${cardX + cardW - 34} ${cardTop + cardH} H ${cardX + 34} Q ${cardX} ${cardTop + cardH} ${cardX} ${cardTop + cardH - 34} Z" fill="#0F3D39" />
  <text x="${innerLeft}" y="${footerTopY + 50}" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">app.ebrystore.my.id</text>
  <text x="${innerRight}" y="${footerTopY + 50}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" fill="#99F6E4">Rekber Otomatis &amp; Produk Digital</text>
</svg>`;

  const sharpMod = await import("sharp");
  const sharp = sharpMod.default;
  const safeOrderSlug = input.orderNumber.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "order";

  if (hasQr && input.qrPngBase64) {
    const qrRawBuf = Buffer.from(input.qrPngBase64, "base64");
    const qrResized = await sharp(qrRawBuf, { failOn: "error" })
      .flatten({ background: "#ffffff" })
      .resize({ width: qrImageSize, height: qrImageSize, fit: "contain", kernel: "nearest", background: "#ffffff" })
      .png()
      .toBuffer();

    const compositePng = await sharp(Buffer.from(svg, "utf8"))
      .composite([{ input: qrResized, left: qrImageX, top: qrImageY }])
      .png({ compressionLevel: 8 })
      .toBuffer();

    return {
      base64: compositePng.toString("base64"),
      mimetype: "image/png",
      filename: `struk-qris-${safeOrderSlug}.png`,
    };
  }

  const jpegBuf = await sharp(Buffer.from(svg, "utf8"))
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();

  return {
    base64: jpegBuf.toString("base64"),
    mimetype: "image/jpeg",
    filename: `struk-${isPaid ? "lunas" : "tagihan"}-${safeOrderSlug}.jpg`,
  };
}
