/**
 * Label status transaksi, pembayaran, toko, & chat yang selaras 100% dengan versi web.
 */

export type StatusTone = "success" | "waiting" | "progress" | "danger" | "info" | "neutral";

export const ORDER_STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  awaiting_payment: "Menunggu pembayaran",
  payment_under_review: "Bukti pembayaran sedang diperiksa",
  paid: "Pembayaran diterima",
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

export const STORE_STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu verifikasi",
  active: "Aktif",
  suspended: "Ditangguhkan",
  rejected: "Ditolak",
};

export const INQUIRY_STATUS_LABEL: Record<string, string> = {
  open: "Terbuka",
  answered: "Dijawab",
  closed: "Ditutup",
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

export const BUYER_ORDER_FILTER_STATUSES = {
  unpaid: ["awaiting_payment", "payment_under_review"],
  active: [
    "paid",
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

const SUCCESS = new Set(["paid", "completed", "published", "done", "approved", "delivered", "active"]);
const WAITING = new Set([
  "awaiting_payment",
  "waiting_payment",
  "pending",
  "draft",
  "waiting_customer_data",
  "waiting_customer_review",
  "refund_requested",
  "requested",
  "open",
  "issued",
  "awaiting_requirements",
  "revision_requested",
  "needs_reconciliation",
]);
const PROGRESS = new Set([
  "payment_under_review",
  "waiting_verification",
  "waiting_assignment",
  "assigned",
  "queued",
  "in_progress",
  "processing",
  "under_review",
  "refund_processing",
  "revision_in_progress",
  "submitted",
  "in_review",
  "transferred",
]);
const DANGER = new Set([
  "cancelled",
  "rejected",
  "failed",
  "expired",
  "disputed",
  "blocked",
  "refunded",
  "archived",
  "suspended",
]);

export function statusTone(value: string): StatusTone {
  if (
    value === "success" ||
    value === "waiting" ||
    value === "progress" ||
    value === "danger" ||
    value === "info" ||
    value === "neutral"
  ) {
    return value;
  }
  if (SUCCESS.has(value)) return "success";
  if (DANGER.has(value)) return "danger";
  if (PROGRESS.has(value)) return "progress";
  if (WAITING.has(value)) return "waiting";
  return "neutral";
}

export function statusLabel(value: string, kind: "order" | "payment" | "store" | "raw" = "order"): string {
  if (kind === "order" && ORDER_STATUS_LABEL[value]) return ORDER_STATUS_LABEL[value];
  if (kind === "payment" && PAYMENT_STATUS_LABEL[value]) return PAYMENT_STATUS_LABEL[value];
  if (kind === "store" && STORE_STATUS_LABEL[value]) return STORE_STATUS_LABEL[value];
  return value.replace(/_/g, " ");
}

export function isBuyerActionRequired(orderStatus: string): boolean {
  return (
    orderStatus === "awaiting_payment" ||
    orderStatus === "waiting_customer_data" ||
    orderStatus === "waiting_customer_review"
  );
}
