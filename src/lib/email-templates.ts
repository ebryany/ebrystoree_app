/**
 * Template email transaksional Ebrystore.
 *
 * Setiap fungsi menerima data nyata dari database dan mengembalikan subjek,
 * HTML editorial, serta versi teks biasa. Mematuhi seluruh aturan anti-slop:
 * - Subjek memuat nomor pesanan / refund / top-up (E-08), tanpa emoji & em-dash (E-05, E-06).
 * - Semua angka & nama berasal dari data nyata; nilai kosong punya pengganti jelas (E-13).
 * - Satu tombol aksi utama per email (E-14).
 * - Terbaca penuh tanpa gambar (E-17) & bebas piksel pelacak (E-20).
 */

import {
  renderEmail,
  renderEmailText,
  type EmailDetailRow,
  type EmailItemEntry,
  type EmailLayoutInput,
  type EmailSummaryRow,
} from "./email-layout";
import { formatRupiah } from "./format";

export type EmailContent = { subject: string; html: string; text: string };

function siteUrl(path: string): string {
  const base = (process.env["SITE_URL"] ?? "https://app.ebrystore.my.id").replace(/\/$/, "");
  return `${base}${path}`;
}

function build(input: EmailLayoutInput & { subject: string }): EmailContent {
  return {
    subject: input.subject,
    html: renderEmail(input),
    text: renderEmailText(input),
  };
}

/** Teks pengganti yang jujur bila sebuah nilai tidak ada di database. */
function orText(value: string | null | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  return trimmed || fallback;
}

/** Ambil nama depan yang bersih untuk sapaan singkat bergaya SaaS (mis. "Febry, ..."). */
function firstName(fullName: string | null | undefined): string | null {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) return null;
  const first = trimmed.split(/\s+/)[0] ?? "";
  return first.length >= 2 && first.length <= 28 ? first : null;
}

function greetHeading(name: string | null | undefined, sentence: string): string {
  const who = firstName(name);
  if (!who) return sentence;
  const lowered = sentence.charAt(0).toLowerCase() + sentence.slice(1);
  return `${who}, ${lowered}`;
}

function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(parsed)) + " WIB";
  } catch {
    return null;
  }
}

export type OrderEmailLineItem = {
  name: string;
  storeName?: string | null;
  quantity?: number;
  total?: number;
};

export type OrderEmailData = {
  orderNumber: string;
  orderId: string;
  orderType?: string | null;
  total: number;
  itemName: string | null;
  storeName: string | null;
  recipientName?: string | null;
  items?: OrderEmailLineItem[];
  subtotal?: number | null;
  discountTotal?: number | null;
  adminFee?: number | null;
  creditUsed?: number | null;
  paidAt?: string | null;
};

export type TopupEmailData = {
  topupNumber: string;
  topupId: string;
  amount: number;
  provider?: string | null;
  recipientName?: string | null;
  paidAt?: string | null;
};

export type RefundEmailData = {
  orderNumber: string;
  orderId: string;
  amount: number;
  refundNumber: string;
  recipientName?: string | null;
  processedAt?: string | null;
};

function buildOrderItems(d: OrderEmailData, fallbackName: string, statusHint?: string): EmailItemEntry[] {
  if (d.items && d.items.length > 0) {
    return d.items.map((item) => {
      const qty = Math.max(1, Number(item.quantity ?? 1));
      const store = (item.storeName ?? d.storeName ?? "").trim();
      const subtitle = store || statusHint || undefined;
      return {
        title: orText(item.name, fallbackName),
        subtitle,
        metaRight: `Qty: ${qty}`,
        amountRight: typeof item.total === "number" && Number.isFinite(item.total) ? formatRupiah(item.total) : undefined,
      };
    });
  }

  return [
    {
      title: orText(d.itemName, fallbackName),
      subtitle: d.storeName?.trim() || statusHint || undefined,
      metaRight: statusHint && d.storeName?.trim() ? statusHint : "Qty: 1",
      amountRight: formatRupiah(d.total),
    },
  ];
}

function buildOrderSummary(d: OrderEmailData, totalLabel = "Total"): EmailSummaryRow[] {
  const rows: EmailSummaryRow[] = [];
  const hasBreakdown =
    (typeof d.discountTotal === "number" && d.discountTotal > 0) ||
    (typeof d.adminFee === "number" && d.adminFee > 0) ||
    (typeof d.creditUsed === "number" && d.creditUsed > 0);

  if (hasBreakdown && typeof d.subtotal === "number" && d.subtotal > 0) {
    rows.push({ label: "Subtotal", value: formatRupiah(d.subtotal) });
  }
  if (typeof d.discountTotal === "number" && d.discountTotal > 0) {
    rows.push({ label: "Diskon", value: `-${formatRupiah(d.discountTotal)}` });
  }
  if (typeof d.adminFee === "number" && d.adminFee > 0) {
    rows.push({ label: "Biaya layanan", value: formatRupiah(d.adminFee) });
  }
  if (typeof d.creditUsed === "number" && d.creditUsed > 0) {
    rows.push({ label: "Saldo terpakai", value: `-${formatRupiah(d.creditUsed)}` });
  }
  rows.push({ label: totalLabel, value: formatRupiah(d.total), emphasis: true });
  return rows;
}

/** 1. Pembayaran diterima (Struk Pembayaran). */
export function emailOrderPaid(d: OrderEmailData, recipientId: string): EmailContent {
  const paidDate = formatShortDate(d.paidAt);
  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    paidDate
      ? { label: "Tanggal pembayaran", value: paidDate }
      : { label: "Status pembayaran", value: "Lunas" },
    ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
    { label: "Perlindungan", value: "Escrow aktif sampai selesai" },
  ];

  return build({
    subject: `Pembayaran diterima untuk pesanan ${d.orderNumber}`,
    heading: greetHeading(d.recipientName, "Terima kasih atas pesananmu."),
    intro:
      "Pembayaranmu sudah kami terima dan pesanan sedang diproses. Kamu akan menerima pembaruan begitu produk atau layanan siap digunakan.",
    meta,
    items: buildOrderItems(d, "Pesanan Ebrystore"),
    summary: buildOrderSummary(d, "Total dibayar"),
    actionPrompt: "Buka halaman pesanan untuk melihat struk dan memantau akses produkmu.",
    action: { label: "Lihat pesanan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    note: "Simpan email ini sebagai bukti pembayaran resmi akunmu.",
    preview: `Pesanan ${d.orderNumber} sudah lunas sebesar ${formatRupiah(d.total)}.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 2. Produk digital selesai: akses aktif di pustaka & struk. */
export function emailOrderCompletedDigital(d: OrderEmailData, recipientId: string): EmailContent {
  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    { label: "Status akses", value: "Aktif di pustaka akun" },
    ...(d.storeName ? [{ label: "Toko", value: d.storeName, fullWidth: true }] : []),
  ];

  return build({
    subject: `Pesanan ${d.orderNumber} selesai. Akses produkmu sudah aktif`,
    heading: greetHeading(d.recipientName, "Produk digitalmu sudah aktif."),
    intro:
      "Akses produk sudah tersedia di akun Ebrystore milikmu. Kamu dapat membuka data produk, kode, atau berkas unduhan kapan saja.",
    meta,
    items: buildOrderItems(d, "Produk digital", "Siap diakses"),
    actionPrompt: "Buka pustaka produk untuk melihat data pesanan atau mengunduh berkasnya.",
    action: { label: "Buka pustaka produk", url: siteUrl("/dashboard/produk-saya") },
    note: "Jaga kerahasiaan data akun atau kode lisensi yang sudah diterima di pustakamu.",
    preview: `Akses produk untuk pesanan ${d.orderNumber} sudah aktif.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 3. Seller mengirim hasil pekerjaan jasa. */
export function emailServiceDelivered(
  d: OrderEmailData & { version: number },
  recipientId: string,
): EmailContent {
  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    { label: "Versi hasil", value: `Versi ke-${d.version}` },
    ...(d.storeName ? [{ label: "Toko", value: d.storeName, fullWidth: true }] : []),
  ];

  return build({
    subject: `Hasil pekerjaan siap ditinjau untuk pesanan ${d.orderNumber}`,
    heading: greetHeading(d.recipientName, "Hasil pekerjaanmu sudah siap."),
    intro:
      "Seller telah mengirim hasil pekerjaan untuk pesananmu. Periksa hasilnya terlebih dahulu, lalu setujui bila sudah sesuai atau ajukan revisi.",
    meta,
    items: buildOrderItems(d, "Jasa seller", "Menunggu tinjauan"),
    actionPrompt: "Buka halaman pesanan untuk mengunduh dan meninjau berkas hasil pekerjaan.",
    action: { label: "Tinjau hasil", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    note: "Dana tetap tertahan di escrow sampai kamu menyetujui hasil pekerjaan.",
    preview: `Hasil untuk pesanan ${d.orderNumber} menunggu tinjauanmu.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 4. Hasil jasa diterima pembeli: transaksi selesai (pembeli & seller). */
export function emailServiceAccepted(
  d: OrderEmailData & { sellerView?: boolean },
  recipientId: string,
): EmailContent {
  if (d.sellerView) {
    const meta: EmailDetailRow[] = [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Status dana", value: "Dilepas ke saldo toko" },
    ];

    return build({
      subject: `Pesanan ${d.orderNumber} selesai. Pendapatan dilepas ke saldo tokomu`,
      heading: greetHeading(d.recipientName, "Pendapatan pesanan sudah cair."),
      intro:
        "Pembeli telah menyetujui hasil pekerjaanmu. Pendapatan bersih dari transaksi ini sudah dilepas ke saldo toko dan dapat diperiksa di halaman keuangan.",
      meta,
      items: buildOrderItems(d, "Jasa seller", "Selesai"),
      summary: [{ label: "Nilai transaksi", value: formatRupiah(d.total), emphasis: true }],
      actionPrompt: "Buka keuangan toko untuk memeriksa mutasi bersih dan penarikan saldo.",
      action: { label: "Lihat keuangan toko", url: siteUrl("/seller/keuangan") },
      preview: `Pendapatan dari pesanan ${d.orderNumber} sudah dilepas ke saldo tokomu.`,
      unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
      helpUrl: siteUrl("/bantuan"),
    });
  }

  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    ...(d.storeName
      ? [{ label: "Toko", value: d.storeName }]
      : [{ label: "Status pesanan", value: "Selesai" }]),
  ];

  return build({
    subject: `Pesanan ${d.orderNumber} selesai`,
    heading: greetHeading(d.recipientName, "Pesanan jasamu selesai."),
    intro:
      "Kamu telah menyetujui hasil pekerjaan dari seller. Transaksi ini resmi selesai dan arsipnya tersimpan di riwayat akunmu.",
    meta,
    items: buildOrderItems(d, "Jasa seller", "Selesai"),
    summary: buildOrderSummary(d, "Total transaksi"),
    actionPrompt: "Kamu tetap dapat membuka arsip pesanan dan berkas hasil kapan saja.",
    action: { label: "Lihat pesanan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    preview: `Transaksi pesanan ${d.orderNumber} selesai.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 5. Konfirmasi penerimaan tercatat. */
export function emailReceiptAccepted(d: OrderEmailData, recipientId: string): EmailContent {
  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    { label: "Status pesanan", value: "Diterima dan selesai" },
  ];

  return build({
    subject: `Penerimaan pesanan ${d.orderNumber} sudah tercatat`,
    heading: greetHeading(d.recipientName, "Penerimaan produk sudah tercatat."),
    intro:
      "Terima kasih telah mengonfirmasi penerimaan produkmu. Pesanan ini kini selesai dan tersimpan di riwayat akun.",
    meta,
    items: buildOrderItems(d, "Produk digital", "Selesai"),
    actionPrompt: "Buka halaman pesanan kapan saja untuk melihat kembali struk transaksimu.",
    action: { label: "Lihat pesanan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    preview: `Penerimaan pesanan ${d.orderNumber} sudah tercatat.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 6. Refund selesai: dana kembali ke Saldo Ebrystore. */
export function emailRefundCompleted(d: RefundEmailData, recipientId: string): EmailContent {
  const processedDate = formatShortDate(d.processedAt);
  const meta: EmailDetailRow[] = [
    { label: "Nomor refund", value: d.refundNumber, mono: true },
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    ...(processedDate ? [{ label: "Tanggal proses", value: processedDate, fullWidth: true }] : []),
  ];

  return build({
    subject: `Refund ${d.refundNumber} selesai`,
    heading: greetHeading(d.recipientName, "Dana refund sudah kembali."),
    intro:
      "Pengembalian dana untuk pesananmu telah selesai diproses dan langsung masuk ke Saldo Ebrystore akunmu.",
    meta,
    items: [
      {
        title: "Pengembalian ke Saldo Ebrystore",
        subtitle: `Referensi pesanan ${d.orderNumber}`,
        metaRight: "Selesai",
        amountRight: `+${formatRupiah(d.amount)}`,
        monogram: "RF",
      },
    ],
    summary: [{ label: "Total dikembalikan", value: formatRupiah(d.amount), emphasis: true }],
    actionPrompt: "Saldo sudah langsung bisa digunakan untuk checkout produk digital maupun jasa.",
    action: { label: "Lihat saldo", url: siteUrl("/dashboard/saldo") },
    note: "Saldo pembeli digunakan untuk transaksi di Ebrystore dan belum dapat dicairkan ke rekening bank.",
    preview: `Refund ${d.refundNumber} sebesar ${formatRupiah(d.amount)} sudah masuk ke saldo akunmu.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 7. Top-Up Saldo berhasil masuk. */
export function emailTopupPaid(d: TopupEmailData, recipientId: string): EmailContent {
  const providerLabel =
    d.provider === "shopeepay_qris"
      ? "ShopeePay QRIS"
      : d.provider === "digitalpedia"
        ? "QRIS Otomatis (DigitalPedia)"
        : d.provider === "sennpayy"
          ? "QRIS Otomatis (SennPayy)"
          : d.provider === "manual"
            ? "Transfer Manual"
            : "QRIS Otomatis";
  const paidDate = formatShortDate(d.paidAt);

  const meta: EmailDetailRow[] = [
    { label: "Nomor tagihan", value: d.topupNumber, mono: true },
    { label: "Metode pembayaran", value: providerLabel },
    ...(paidDate ? [{ label: "Tanggal masuk", value: paidDate, fullWidth: true }] : []),
  ];

  return build({
    subject: `Isi saldo ${d.topupNumber} berhasil masuk`,
    heading: greetHeading(d.recipientName, "Saldo Ebrystore sudah masuk."),
    intro:
      "Pembayaran isi saldo telah terkonfirmasi. Saldo akunmu langsung bertambah dan siap digunakan untuk checkout instan.",
    meta,
    items: [
      {
        title: "Isi Saldo Ebrystore",
        subtitle: providerLabel,
        metaRight: "Berhasil",
        amountRight: `+${formatRupiah(d.amount)}`,
        monogram: "RP",
      },
    ],
    summary: [{ label: "Saldo masuk", value: formatRupiah(d.amount), emphasis: true }],
    actionPrompt: "Cek saldo aktif dan seluruh riwayat mutasimu melalui halaman saldo.",
    action: { label: "Lihat saldo", url: siteUrl("/dashboard/saldo") },
    preview: `Top-up ${d.topupNumber} sebesar ${formatRupiah(d.amount)} sudah masuk ke saldo.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 8. Pesanan baru masuk untuk seller. */
export function emailSellerNewOrder(d: OrderEmailData, recipientId: string): EmailContent {
  const paidDate = formatShortDate(d.paidAt);
  const meta: EmailDetailRow[] = [
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    d.storeName
      ? { label: "Toko", value: d.storeName }
      : { label: "Status pembayaran", value: "Sudah dibayar" },
    ...(paidDate ? [{ label: "Waktu dibayar", value: paidDate, fullWidth: true }] : []),
  ];

  const isServiceOrder = d.orderType === "marketplace_service";
  const sellerUrl = isServiceOrder ? siteUrl("/seller/jasa-pesanan") : siteUrl("/seller/pesanan");
  const sellerActionLabel = isServiceOrder ? "Buka pesanan jasa" : "Buka pesanan seller";

  return build({
    subject: `Pesanan baru ${d.orderNumber} sudah dibayar`,
    heading: greetHeading(d.recipientName, "Ada pesanan baru di tokomu."),
    intro:
      "Pembeli telah menyelesaikan pembayaran untuk pesanan berikut. Pantau pemenuhan otomatis atau mulai pengerjaan pesanan dari dashboard seller.",
    meta,
    items: buildOrderItems(d, isServiceOrder ? "Jasa toko" : "Produk toko"),
    summary: [{ label: "Nilai pesanan", value: formatRupiah(d.total), emphasis: true }],
    actionPrompt: "Buka daftar pesanan seller untuk melihat rincian dan status pemenuhan.",
    action: { label: sellerActionLabel, url: sellerUrl },
    note: "Pendapatan bersih dilepas ke saldo toko setelah pembeli mengonfirmasi penerimaan.",
    preview: `Pesanan baru ${d.orderNumber} sebesar ${formatRupiah(d.total)} sudah dibayar.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

export type EmailPreviewTemplateKey =
  | "test-email"
  | "order-paid"
  | "order-completed-digital"
  | "topup-paid"
  | "seller-new-order"
  | "service-delivered"
  | "service-accepted-buyer"
  | "service-accepted-seller"
  | "refund-completed";

export const EMAIL_TEMPLATE_PREVIEW_OPTIONS: Array<{
  key: EmailPreviewTemplateKey;
  label: string;
  category: string;
}> = [
  { key: "order-paid", label: "Pembayaran Lunas (Pembeli)", category: "Marketplace" },
  { key: "order-completed-digital", label: "Akses Produk Digital Aktif", category: "Marketplace" },
  { key: "topup-paid", label: "Top-Up Saldo Berhasil", category: "Saldo" },
  { key: "seller-new-order", label: "Pesanan Baru Masuk (Seller)", category: "Seller" },
  { key: "service-delivered", label: "Hasil Jasa Siap Ditinjau", category: "Jasa" },
  { key: "service-accepted-buyer", label: "Pesanan Jasa Selesai (Pembeli)", category: "Jasa" },
  { key: "service-accepted-seller", label: "Pendapatan Jasa Dilepas (Seller)", category: "Seller" },
  { key: "refund-completed", label: "Refund Selesai ke Saldo", category: "Keuangan" },
  { key: "test-email", label: "Uji Koneksi SMTP", category: "Sistem" },
];

/**
 * Bangun pratinjau template khusus untuk halaman Pengaturan Admin dan tombol Uji Kirim.
 * Seluruh data contoh diberi penanda eksplisit sebagai pratinjau agar tidak tertukar transaksi nyata.
 */
export function renderEmailTemplatePreview(
  key: EmailPreviewTemplateKey,
  opts?: {
    senderEmail?: string;
    formattedTime?: string;
    recipientId?: string;
    recipientName?: string | null;
  },
): EmailContent {
  const uid = opts?.recipientId ?? "admin-preview";
  const nowIso = new Date().toISOString();
  const sampleOrder: OrderEmailData = {
    orderNumber: "EBS-PREVIEW-0001",
    orderId: "00000000-0000-4000-8000-000000000001",
    total: 45000,
    subtotal: 50000,
    discountTotal: 5000,
    itemName: "Akun Produktivitas Premium (Contoh)",
    storeName: "Toko Resmi Ebrystore",
    recipientName: opts?.recipientName ?? null,
    paidAt: nowIso,
    items: [
      {
        name: "Akun Produktivitas Premium (Contoh)",
        storeName: "Toko Resmi Ebrystore",
        quantity: 1,
        total: 50000,
      },
    ],
  };

  switch (key) {
    case "order-paid":
      return emailOrderPaid(sampleOrder, uid);
    case "order-completed-digital":
      return emailOrderCompletedDigital(sampleOrder, uid);
    case "topup-paid":
      return emailTopupPaid(
        {
          topupNumber: "TOP-PREVIEW-0001",
          topupId: "00000000-0000-4000-8000-000000000002",
          amount: 100000,
          provider: "sennpayy",
          recipientName: opts?.recipientName ?? null,
          paidAt: nowIso,
        },
        uid,
      );
    case "seller-new-order":
      return emailSellerNewOrder(sampleOrder, uid);
    case "service-delivered":
      return emailServiceDelivered(
        {
          ...sampleOrder,
          itemName: "Desain Presentasi Pitch Deck (Contoh)",
          items: [
            {
              name: "Desain Presentasi Pitch Deck (Contoh)",
              storeName: "Toko Resmi Ebrystore",
              quantity: 1,
              total: 45000,
            },
          ],
          version: 1,
        },
        uid,
      );
    case "service-accepted-buyer":
      return emailServiceAccepted(
        {
          ...sampleOrder,
          itemName: "Desain Presentasi Pitch Deck (Contoh)",
          items: [
            {
              name: "Desain Presentasi Pitch Deck (Contoh)",
              storeName: "Toko Resmi Ebrystore",
              quantity: 1,
              total: 45000,
            },
          ],
        },
        uid,
      );
    case "service-accepted-seller":
      return emailServiceAccepted(
        {
          ...sampleOrder,
          itemName: "Desain Presentasi Pitch Deck (Contoh)",
          items: [
            {
              name: "Desain Presentasi Pitch Deck (Contoh)",
              storeName: "Toko Resmi Ebrystore",
              quantity: 1,
              total: 45000,
            },
          ],
          sellerView: true,
        },
        uid,
      );
    case "refund-completed":
      return emailRefundCompleted(
        {
          orderNumber: sampleOrder.orderNumber,
          orderId: sampleOrder.orderId,
          amount: 45000,
          refundNumber: "REF-PREVIEW-0001",
          recipientName: opts?.recipientName ?? null,
          processedAt: nowIso,
        },
        uid,
      );
    case "test-email":
    default:
      return build({
        subject: "Email uji SMTP dari Ebrystore",
        heading: "Koneksi SMTP Ebrystore aktif.",
        intro:
          "Email uji ini dikirim dari server Ebrystore untuk memastikan autentikasi SMTP, enkripsi SSL/TLS, dan tampilan pesan masuk dengan bersih.",
        meta: [
          {
            label: "Alamat pengirim",
            value: opts?.senderEmail || "noreply@email.ebrystore.my.id",
            mono: true,
          },
          { label: "Waktu kirim", value: opts?.formattedTime || "Waktu server saat ini" },
          { label: "Jenis pesan", value: "Email uji, bukan transaksi", fullWidth: true },
        ],
        actionPrompt: "Kembali ke pengaturan notifikasi bila ingin menguji template lain.",
        action: { label: "Buka pengaturan", url: siteUrl("/admin/settings/website") },
        note: "Bila pesan uji masuk ke folder spam, periksa catatan SPF, DKIM, dan DMARC pada domain pengirim.",
        preview: "Uji pengiriman email SMTP Ebrystore berhasil.",
        unsubscribeUrl: siteUrl("/dashboard/pengaturan"),
        helpUrl: siteUrl("/bantuan"),
      });
  }
}
