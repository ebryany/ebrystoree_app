/** Heartbeat terakhir lebih tua dari 3 menit dianggap offline (1:1 dengan website `src/lib/store-presence.ts`). */
export const PRESENCE_ONLINE_WINDOW_MS = 3 * 60_000;

export interface StorePresenceDTO {
  online: boolean;
  lastSeenAt: string | null;
}

export const OFFLINE_PRESENCE: StorePresenceDTO = {
  online: false,
  lastSeenAt: null,
};

/**
 * Evaluasi status online toko secara fail-closed dari baris `public.store_presence`:
 * hanya bernilai `online: true` jika `online !== false` DAN `last_seen_at` < 3 menit terakhir.
 */
export function toStorePresence(
  row: { last_seen_at?: string | null; lastSeenAt?: string | null; online?: boolean | null } | null | undefined,
  now = Date.now(),
): StorePresenceDTO {
  const iso = row?.last_seen_at ?? row?.lastSeenAt ?? null;
  if (!iso) return OFFLINE_PRESENCE;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return OFFLINE_PRESENCE;
  return {
    online: row?.online !== false && now - t < PRESENCE_ONLINE_WINDOW_MS,
    lastSeenAt: iso,
  };
}

/**
 * Format label terakhir aktif (1:1 dengan website `lastSeenLabel`).
 * Mengembalikan `null` bila belum pernah tercatat (tidak mengarang status aktif).
 */
export function formatStoreLastSeen(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.floor((now - t) / 60_000));
  if (min < 1) return "Aktif baru saja";
  if (min < 60) return `Aktif ${min} menit lalu`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `Aktif ${hour} jam lalu`;
  const day = Math.floor(hour / 24);
  if (day === 1) return "Aktif kemarin";
  if (day < 7) return `Aktif ${day} hari lalu`;
  const week = Math.floor(day / 7);
  if (day < 30) return `Aktif ${week} minggu lalu`;
  const month = Math.floor(day / 30);
  if (month < 12) return `Aktif ${month} bulan lalu`;
  return "Aktif lebih dari setahun lalu";
}
