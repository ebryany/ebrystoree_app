/**
 * Template email transaksional Ebrystore (standar SaaS + Marketplace modern).
 *
 * Setiap fungsi menerima data NYATA dari database dan mengembalikan subjek,
 * HTML, serta versi teks. Mematuhi penuh seluruh aturan anti-slop email:
 * - Subjek memuat nomor pesanan / refund / top-up (E-08), tanpa emoji & em-dash (E-05, E-06).
 * - Semua nilai berasal dari pemanggil; null punya teks pengganti jelas (E-13).
 * - Satu tombol aksi utama per email (E-14).
 * - Terbaca penuh tanpa gambar (E-17) & bebas piksel pelacak (E-20).
 */

import {
  renderEmail,
  renderEmailText,
  type EmailDetailRow,
  type EmailLayoutInput,
  type EmailStatus,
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

export type OrderEmailData = {
  orderNumber: string;
  orderId: string;
  total: number;
  itemName: string | null;
  storeName: string | null;
};

export type TopupEmailData = {
  topupNumber: string;
  topupId: string;
  amount: number;
  provider?: string | null;
};

/** 1. Pembayaran diterima (Struk Pembayaran). */
export function emailOrderPaid(d: OrderEmailData, recipientId: string): EmailContent {
  const itemLabel = orText(d.itemName, "Pesanan Ebrystore");
  return build({
    subject: `Pembayaran diterima untuk pesanan ${d.orderNumber}`,
    eyebrow: "Struk Pembayaran",
    progressStep: 3,
    heading: "Pembayaranmu sudah diterima",
    intro:
      "Pesanan sudah terkonfirmasi lunas dan sedang diproses otomatis. Kamu bisa membuka struk dan akses produk langsung dari halaman pesanan.",
    status: "success",
    statusLabel: "Lunas",
    heroAmount: {
      label: "Total dibayar",
      value: formatRupiah(d.total),
      caption: d.storeName ? `${itemLabel} dari ${d.storeName}` : itemLabel,
    },
    detailsTitle: "Rincian pesanan",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Produk", value: itemLabel },
      ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
      { label: "Total dibayar", value: formatRupiah(d.total), highlight: true },
    ],
    action: { label: "Lihat struk dan produk", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    note: "Simpan email ini sebagai bukti pembayaran resmi. Dana seller tetap dilindungi escrow sampai pesanan selesai.",
    preview: `Pesanan ${d.orderNumber} sudah lunas sebesar ${formatRupiah(d.total)}.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 2. Produk digital selesai: akses aktif di pustaka & struk. */
export function emailOrderCompletedDigital(d: OrderEmailData, recipientId: string): EmailContent {
  const productLabel = orText(d.itemName, "Produk digital");
  return build({
    subject: `Pesanan ${d.orderNumber} selesai. Akses produkmu sudah aktif`,
    eyebrow: "Akses Produk",
    progressStep: 4,
    heading: "Pesananmu selesai",
    intro:
      "Akses produk digital sudah aktif di akunmu. Kamu dapat membuka data akun, kode, atau berkas unduhan kapan saja dari halaman pesanan maupun pustaka produk.",
    status: "success",
    statusLabel: "Selesai",
    heroAmount: {
      label: "Produk aktif",
      value: productLabel,
      caption: `Pesanan ${d.orderNumber} (${formatRupiah(d.total)})`,
    },
    detailsTitle: "Rincian transaksi",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Produk", value: productLabel },
      ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
      { label: "Total", value: formatRupiah(d.total), highlight: true },
    ],
    action: { label: "Buka pustaka produk", url: siteUrl("/dashboard/produk-saya") },
    note: "Jaga kerahasiaan data akun atau kode lisensi yang sudah diterima di pustaka akunmu.",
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
  const serviceLabel = orText(d.itemName, "Jasa seller");
  return build({
    subject: `Hasil pekerjaan siap ditinjau untuk pesanan ${d.orderNumber}`,
    eyebrow: "Layanan Jasa",
    progressStep: 3,
    heading: "Hasil pekerjaan sudah dikirim",
    intro:
      "Seller sudah mengunggah hasil pekerjaanmu. Silakan tinjau berkas hasilnya, lalu setujui bila sudah sesuai atau ajukan revisi sesuai kesepakatan.",
    status: "pending",
    statusLabel: "Perlu ditinjau",
    detailsTitle: "Rincian pengiriman",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Layanan jasa", value: serviceLabel },
      ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
      { label: "Versi hasil", value: `Ke-${d.version}` },
    ],
    action: { label: "Tinjau hasil pekerjaan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    note: "Dana seller baru dilepas dari escrow setelah kamu menyetujui hasil pekerjaan.",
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
  const serviceLabel = orText(d.itemName, "Jasa seller");
  if (d.sellerView) {
    return build({
      subject: `Pesanan ${d.orderNumber} selesai. Pendapatan dilepas ke saldo tokomu`,
      eyebrow: "Keuangan Toko",
      progressStep: 4,
      heading: "Pembeli menerima hasil pekerjaan",
      intro:
        "Transaksi selesai dan pendapatan dari pesanan ini sudah dilepas ke saldo tokomu. Kamu dapat memeriksa mutasi bersihnya di halaman keuangan seller.",
      status: "success",
      statusLabel: "Selesai",
      heroAmount: {
        label: "Nilai transaksi selesai",
        value: formatRupiah(d.total),
        caption: `Pesanan ${d.orderNumber}`,
      },
      detailsTitle: "Rincian pesanan toko",
      details: [
        { label: "Nomor pesanan", value: d.orderNumber, mono: true },
        { label: "Layanan jasa", value: serviceLabel },
        { label: "Nilai transaksi", value: formatRupiah(d.total), highlight: true },
      ],
      action: { label: "Lihat keuangan toko", url: siteUrl("/seller/keuangan") },
      note: "Saldo toko yang sudah tersedia dapat ditarik kapan saja melalui menu Keuangan Toko.",
      preview: `Pendapatan dari pesanan ${d.orderNumber} sudah dilepas ke saldo tokomu.`,
      unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
      helpUrl: siteUrl("/bantuan"),
    });
  }

  return build({
    subject: `Pesanan ${d.orderNumber} selesai`,
    eyebrow: "Pesanan Selesai",
    progressStep: 4,
    heading: "Terima kasih, pesananmu selesai",
    intro:
      "Kamu sudah menyetujui hasil pekerjaan dari seller. Simpan email ini sebagai arsip transaksi resmi akunmu.",
    status: "success",
    statusLabel: "Selesai",
    heroAmount: {
      label: "Total transaksi",
      value: formatRupiah(d.total),
      caption: d.storeName ? `${serviceLabel} oleh ${d.storeName}` : serviceLabel,
    },
    detailsTitle: "Rincian pesanan",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Layanan jasa", value: serviceLabel },
      ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
      { label: "Total", value: formatRupiah(d.total), highlight: true },
    ],
    action: { label: "Lihat pesanan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    preview: `Transaksi pesanan ${d.orderNumber} selesai.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 5. Konfirmasi penerimaan tercatat. */
export function emailReceiptAccepted(d: OrderEmailData, recipientId: string): EmailContent {
  const productLabel = orText(d.itemName, "Produk digital");
  return build({
    subject: `Penerimaan pesanan ${d.orderNumber} sudah tercatat`,
    eyebrow: "Konfirmasi Diterima",
    progressStep: 4,
    heading: "Penerimaanmu sudah tercatat",
    intro:
      "Kami telah mencatat konfirmasi penerimaan produkmu. Pesanan ini kini berstatus selesai dan tersimpan rapi di riwayat akun.",
    status: "success",
    statusLabel: "Selesai",
    detailsTitle: "Rincian pesanan",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Produk", value: productLabel },
      { label: "Total", value: formatRupiah(d.total), highlight: true },
    ],
    action: { label: "Lihat riwayat pesanan", url: siteUrl(`/dashboard/pesanan/${d.orderId}`) },
    preview: `Penerimaan pesanan ${d.orderNumber} sudah tercatat.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 6. Refund selesai: dana kembali ke Saldo Ebrystore. */
export function emailRefundCompleted(
  d: { orderNumber: string; orderId: string; amount: number; refundNumber: string },
  recipientId: string,
): EmailContent {
  const details: EmailDetailRow[] = [
    { label: "Nomor refund", value: d.refundNumber, mono: true },
    { label: "Nomor pesanan", value: d.orderNumber, mono: true },
    { label: "Dana dikembalikan", value: formatRupiah(d.amount), highlight: true },
  ];
  const status: EmailStatus = "success";

  return build({
    subject: `Refund ${d.refundNumber} selesai`,
    eyebrow: "Refund Saldo",
    progressStep: 4,
    heading: "Refund sudah diproses",
    intro:
      "Dana refund telah dikembalikan ke Saldo Ebrystore akunmu dan sudah langsung bisa dipakai untuk checkout produk digital maupun jasa.",
    status,
    statusLabel: "Refund selesai",
    heroAmount: {
      label: "Masuk ke saldo Ebrystore",
      value: formatRupiah(d.amount),
      caption: `Referensi ${d.refundNumber}`,
    },
    detailsTitle: "Rincian pengembalian dana",
    details,
    action: { label: "Lihat saldo", url: siteUrl("/dashboard/saldo") },
    note: "Saldo pembeli belum dapat dicairkan ke rekening bank dan digunakan untuk transaksi di Ebrystore.",
    preview: `Refund ${d.refundNumber} sebesar ${formatRupiah(d.amount)} sudah masuk ke saldo akunmu.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 7. Top-Up Saldo berhasil masuk. */
export function emailTopupPaid(d: TopupEmailData, recipientId: string): EmailContent {
  const providerLabel =
    d.provider === "sennpayy"
      ? "QRIS Otomatis (SennPayy)"
      : d.provider === "manual"
        ? "Transfer Manual"
        : "QRIS Otomatis";
  return build({
    subject: `Isi saldo ${d.topupNumber} berhasil masuk`,
    eyebrow: "Top-Up Saldo",
    progressStep: 4,
    heading: "Isi saldo berhasil",
    intro:
      "Pembayaran isi saldo telah terkonfirmasi dan saldo Ebrystore akunmu langsung bertambah. Kamu bisa memakainya untuk checkout instan kapan saja.",
    status: "success",
    statusLabel: "Berhasil",
    heroAmount: {
      label: "Saldo masuk",
      value: `+${formatRupiah(d.amount)}`,
      caption: `Tagihan ${d.topupNumber}`,
    },
    detailsTitle: "Rincian top-up",
    details: [
      { label: "Nomor tagihan", value: d.topupNumber, mono: true },
      { label: "Metode pembayaran", value: providerLabel },
      { label: "Nominal saldo", value: formatRupiah(d.amount), highlight: true },
    ],
    action: { label: "Lihat saldo Ebrystore", url: siteUrl("/dashboard/saldo") },
    note: "Saldo aktif dapat langsung memotong atau melunasi tagihan checkout tanpa perlu scan ulang.",
    preview: `Top-up ${d.topupNumber} sebesar ${formatRupiah(d.amount)} sudah masuk ke saldo.`,
    unsubscribeUrl: siteUrl(`/dashboard/pengaturan?email=off&uid=${recipientId}`),
    helpUrl: siteUrl("/bantuan"),
  });
}

/** 8. Pesanan baru masuk untuk seller. */
export function emailSellerNewOrder(d: OrderEmailData, recipientId: string): EmailContent {
  const productLabel = orText(d.itemName, "Produk toko");
  return build({
    subject: `Pesanan baru ${d.orderNumber} sudah dibayar`,
    eyebrow: "Pesanan Toko",
    progressStep: 2,
    heading: "Ada pesanan baru di tokomu",
    intro:
      "Pembeli telah menyelesaikan pembayaran untuk pesanan berikut. Pantau status pemenuhan produk atau mulai pengerjaan layanan dari dashboard seller.",
    status: "success",
    statusLabel: "Dibayar",
    heroAmount: {
      label: "Nilai pesanan",
      value: formatRupiah(d.total),
      caption: productLabel,
    },
    detailsTitle: "Rincian pesanan masuk",
    details: [
      { label: "Nomor pesanan", value: d.orderNumber, mono: true },
      { label: "Item", value: productLabel },
      ...(d.storeName ? [{ label: "Toko", value: d.storeName }] : []),
      { label: "Total pesanan", value: formatRupiah(d.total), highlight: true },
    ],
    action: { label: "Buka pesanan seller", url: siteUrl("/seller/pesanan") },
    note: "Pendapatan bersih akan dilepas ke saldo toko setelah pembeli mengonfirmasi penerimaan atau masa garansi selesai.",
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
  { key: "test-email", label: "Uji Koneksi SMTP", category: "Sistem" },
  { key: "order-paid", label: "Pembayaran Lunas (Pembeli)", category: "Marketplace" },
  { key: "order-completed-digital", label: "Akses Produk Digital Aktif", category: "Marketplace" },
  { key: "topup-paid", label: "Top-Up Saldo Berhasil", category: "Saldo" },
  { key: "seller-new-order", label: "Pesanan Baru Masuk (Seller)", category: "Seller" },
  { key: "service-delivered", label: "Hasil Jasa Siap Ditinjau", category: "Jasa" },
  { key: "service-accepted-buyer", label: "Pesanan Jasa Selesai (Pembeli)", category: "Jasa" },
  { key: "service-accepted-seller", label: "Pendapatan Jasa Dilepas (Seller)", category: "Seller" },
  { key: "refund-completed", label: "Refund Selesai ke Saldo", category: "Keuangan" },
];

/**
 * Bangun contoh pratinjau template khusus untuk halaman Pengaturan Admin dan tombol Uji Kirim.
 * Seluruh contoh diberi label jelas sebagai data pratinjau agar tidak tertukar transaksi nyata.
 */
export function renderEmailTemplatePreview(
  key: EmailPreviewTemplateKey,
  opts?: { senderEmail?: string; formattedTime?: string; recipientId?: string },
): EmailContent {
  const uid = opts?.recipientId ?? "admin-preview";
  const sampleOrder: OrderEmailData = {
    orderNumber: "EBS-PREVIEW-0001",
    orderId: "00000000-0000-4000-8000-000000000001",
    total: 45000,
    itemName: "Akun Produktivitas Premium (Contoh)",
    storeName: "Toko Resmi Ebrystore",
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
        },
        uid,
      );
    case "seller-new-order":
      return emailSellerNewOrder(sampleOrder, uid);
    case "service-delivered":
      return emailServiceDelivered({ ...sampleOrder, itemName: "Desain Presentasi Pitch Deck (Contoh)", version: 1 }, uid);
    case "service-accepted-buyer":
      return emailServiceAccepted({ ...sampleOrder, itemName: "Desain Presentasi Pitch Deck (Contoh)" }, uid);
    case "service-accepted-seller":
      return emailServiceAccepted(
        { ...sampleOrder, itemName: "Desain Presentasi Pitch Deck (Contoh)", sellerView: true },
        uid,
      );
    case "refund-completed":
      return emailRefundCompleted(
        {
          orderNumber: sampleOrder.orderNumber,
          orderId: sampleOrder.orderId,
          amount: 45000,
          refundNumber: "REF-PREVIEW-0001",
        },
        uid,
      );
    case "test-email":
    default:
      return build({
        subject: "Email uji SMTP dari Ebrystore",
        eyebrow: "Verifikasi SMTP",
        progressStep: 4,
        heading: "Koneksi SMTP berhasil terhubung",
        intro:
          "Email uji ini dikirim langsung melalui server SMTP Ebrystore untuk memastikan autentikasi, SSL/TLS, dan tata letak pesan modern berjalan dengan baik.",
        status: "success",
        statusLabel: "Uji berhasil",
        detailsTitle: "Informasi pengiriman uji",
        details: [
          { label: "Jenis", value: "Email uji, bukan transaksi" },
          { label: "Alamat pengirim", value: opts?.senderEmail || "noreply@email.ebrystore.my.id", mono: true },
          { label: "Waktu kirim", value: opts?.formattedTime || "Waktu server saat ini" },
        ],
        action: { label: "Buka dashboard admin", url: siteUrl("/admin/settings/website") },
        note: "Bila email ini masuk folder spam, pastikan SPF, DKIM, dan DMARC domain pengirim sudah terverifikasi aktif.",
        preview: "Uji pengiriman email SMTP Ebrystore berhasil.",
        unsubscribeUrl: siteUrl("/dashboard/pengaturan"),
        helpUrl: siteUrl("/bantuan"),
      });
  }
}
