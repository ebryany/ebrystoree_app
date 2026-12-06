/**
 * Helper terpusat anti-spam notifikasi pesanan (dipakai bersama oleh
 * NotificationBell, toast melayang, daftar notifikasi server, dan push worker).
 *
 * Tujuan:
 * 1. Mencegah notifikasi self-initiated `order.created` / `academic.order_created`
 *    membombardir popup, bunyi lonceng, dan Web/FCM Push saat pembeli baru menekan tombol order.
 * 2. Menyatukan kartu toast & OS push untuk `related_id` pesanan yang sama agar pembaruan
 *    beruntun (`order.paid` -> `order.digital_ready`) mengganti kartu di tempat, bukan menumpuk.
 * 3. Merapikan daftar notifikasi sehingga 1 pesanan hanya menampilkan tonggak progres terbarunya
 *    tanpa menyembunyikan peringatan penting (refund, komplain, tolak bukti, saldo masuk, atau seller).
 */

const SELF_INITIATED_ORDER_CREATED_TYPES = new Set([
  "order.created",
  "academic.order_created",
]);

const COLLAPSIBLE_ORDER_PROGRESS_TYPES = new Set([
  "order.created",
  "academic.order_created",
  "payment.proof_submitted",
  "order.paid",
  "academic.payment_verified",
  "order.digital_ready",
  "order.delivered",
  "order.completed",
  "order.cancelled",
  "order.expired",
  "order.receipt_auto_accepted",
]);

const ENTITY_TOAST_RELATED_TYPES = new Set([
  "order",
  "payment",
  "custom_order",
  "refund",
]);

function normalizeKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** True untuk notifikasi `order.created` / `academic.order_created` yang dipicu langsung oleh aksi klik pengguna sendiri. */
export function isSelfInitiatedOrderCreatedNotification(type?: string | null): boolean {
  return SELF_INITIATED_ORDER_CREATED_TYPES.has(normalizeKey(type));
}

/**
 * Tentukan slot ID Sonner untuk kartu notifikasi melayang:
 * - Untuk entitas transaksi (`order`, `payment`, `custom_order`, `refund`) dengan `relatedId`,
 *   gunakan slot per entitas agar pembaruan status beruntun mengganti kartu lama di tempat.
 * - Untuk notifikasi lain (aktivitas sosial Teras, pengumuman), pertahankan slot per `id`.
 */
export function resolveNotificationToastSlotId(input: {
  id?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}): string | undefined {
  const relType = normalizeKey(input.relatedType);
  const relId = (input.relatedId ?? "").trim();
  if (relId && ENTITY_TOAST_RELATED_TYPES.has(relType)) {
    return `notif:entity:${relType}:${relId}`;
  }
  const cleanId = (input.id ?? "").trim();
  return cleanId ? `notif:${cleanId}` : undefined;
}

/**
 * Kolaps baris tonggak progres pesanan yang sudah tertimpa status lebih baru untuk pesanan & penerima sama.
 * Mempertahankan urutan terbaru-lebih-dulu (`created_at DESC`) dan tidak pernah menyembunyikan
 * notifikasi non-progres (refund, komplain, tolak bukti, saldo, atau notifikasi pihak lain).
 */
export function collapseRedundantOrderNotifications<
  T extends {
    type?: string | null;
    related_type?: string | null;
    related_id?: string | null;
    recipient_id?: string | null;
  },
>(rows: readonly T[]): T[] {
  const seenOrderMilestone = new Set<string>();
  const result: T[] = [];

  for (const row of rows) {
    const relType = normalizeKey(row.related_type);
    const relId = (row.related_id ?? "").trim();
    const typeKey = normalizeKey(row.type);

    if (relType === "order" && relId && COLLAPSIBLE_ORDER_PROGRESS_TYPES.has(typeKey)) {
      const recipientKey = (row.recipient_id ?? "self").trim() || "self";
      const bucket = `${recipientKey}:${relId}`;
      if (seenOrderMilestone.has(bucket)) {
        continue;
      }
      seenOrderMilestone.add(bucket);
    }

    result.push(row);
  }

  return result;
}

/**
 * Tag kolaps OS Push (Web Push & Android FCM): satukan semua notifikasi untuk satu `order`
 * ke satu tag `order_<relatedId>` agar tidak memunculkan beberapa banner terpisah.
 */
export function resolvePushCollapseKey(
  relatedType: string | null | undefined,
  relatedId: string | null | undefined,
  channelId: string,
): string {
  const cleanId = (relatedId ?? "").trim();
  if (normalizeKey(relatedType) === "order" && cleanId) {
    return `order_${cleanId}`;
  }
  return cleanId ? `${channelId}_${cleanId}` : channelId;
}

/**
 * Update notifikasi order pada tag yang sama cukup memperbarui isi secara senyap (`renotify: false`)
 * agar ponsel tidak bergetar/berbunyi berulang kali dalam satu proses checkout.
 */
export function shouldRenotifyPush(relatedType: string | null | undefined): boolean {
  return normalizeKey(relatedType) !== "order";
}
