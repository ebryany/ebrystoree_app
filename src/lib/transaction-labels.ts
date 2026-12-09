/** Label ramah pelanggan untuk status internal. Client-safe. */

export const ORDER_STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  awaiting_payment: "Menunggu pembayaran",
  payment_under_review: "Bukti pembayaran sedang diperiksa",
  paid: "Pembayaran diterima",
  academic_review: "Peninjauan akademik",
  waiting_assignment: "Menunggu penugasan operator",
  assigned: "Sudah ditugaskan",
  waiting_customer_data: "Menunggu data dari Anda",
  queued: "Dalam antrean",
  in_progress: "Sedang dikerjakan",
  waiting_customer_review: "Menunggu peninjauan Anda",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  refund_requested: "Refund diajukan",
  refund_processing: "Refund diproses",
  refunded: "Refund selesai",
  disputed: "Sengketa",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  pending: "Menunggu",
  waiting_payment: "Menunggu pembayaran",
  waiting_verification: "Menunggu verifikasi",
  paid: "Lunas",
  failed: "Gagal",
  expired: "Kedaluwarsa",
  rejected: "Bukti ditolak",
  cancelled: "Dibatalkan",
  refund_requested: "Refund diajukan",
  partially_refunded: "Refund sebagian",
  refunded: "Refund penuh",
};

export const TASK_TYPE_LABEL: Record<string, string> = {
  verify_payment: "Verifikasi pembayaran",
  assign_operator: "Tugaskan operator",
  review_refund: "Review refund",
  follow_up_customer_data: "Tindak lanjut data pelanggan",
  check_transaction: "Periksa transaksi",
  review_seller: "Verifikasi seller baru",
  review_product: "Moderasi produk seller",
  review_service_complaint: "Tinjau komplain jasa",
};

export const MODERATION_STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu moderasi",
  approved: "Disetujui",
  rejected: "Ditolak",
};

export const STORE_STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu verifikasi",
  active: "Aktif",
  suspended: "Ditangguhkan",
  rejected: "Ditolak",
};

export const ORDER_TYPE_LABEL: Record<string, string> = {
  digital_product: "Produk digital",
  service: "Pesanan Akademik",
  marketplace_service: "Jasa seller",
};

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  qris: "QRIS",
  digitalpedia: "QRIS DigitalPedia",
  sennpayy: "QRIS SennPayy",
  manual_transfer: "Transfer manual",
  bank_transfer: "Transfer manual",
  credit: "Saldo akun",
  shopeepay: "ShopeePay",
};

/** Kelompok status filter untuk halaman daftar pesanan pembeli (`/dashboard/pesanan`). */
export const BUYER_ORDER_FILTER_STATUSES = {
  unpaid: ["awaiting_payment", "payment_under_review"],
  active: [
    "paid",
    "academic_review",
    "waiting_assignment",
    "assigned",
    "waiting_customer_data",
    "queued",
    "in_progress",
    "waiting_customer_review",
  ],
  completed: ["completed"],
  cancelled: ["cancelled", "refund_requested", "refund_processing", "refunded", "disputed"],
} as const;

export type BuyerOrderFilterKey = "all" | keyof typeof BUYER_ORDER_FILTER_STATUSES;

/** Status yang memerlukan tindakan langsung dari pembeli. */
export function isBuyerActionRequired(orderStatus: string): boolean {
  return (
    orderStatus === "awaiting_payment" ||
    orderStatus === "waiting_customer_data" ||
    orderStatus === "waiting_customer_review"
  );
}

/** Satu tindakan paling relevan bagi pelanggan pada sebuah order. */
export function customerAction(
  orderStatus: string,
  paymentStatus: string | null,
  orderType?: string,
): string | null {
  if (orderStatus === "awaiting_payment") {
    return paymentStatus === "rejected" ? "Unggah ulang bukti bayar" : "Selesaikan pembayaran";
  }
  if (orderStatus === "payment_under_review") return "Verifikasi pembayaran diproses";
  if (orderStatus === "waiting_customer_data") return "Lengkapi data pesanan";
  if (orderStatus === "waiting_customer_review") return "Tinjau & konfirmasi hasil";
  if (orderStatus === "completed") {
    return orderType === "digital_product" || !orderType
      ? "Buka akses produk"
      : "Lihat hasil & invoice";
  }
  if (orderStatus === "waiting_assignment") return "Menunggu penugasan";
  if (orderStatus === "assigned" || orderStatus === "queued") return "Masuk antrean pengerjaan";
  if (orderStatus === "in_progress") return "Sedang dikerjakan";
  if (orderStatus === "refund_requested" || orderStatus === "refund_processing") {
    return "Pantau status refund";
  }
  if (orderStatus === "disputed") return "Lihat detail sengketa";
  return null;
}
