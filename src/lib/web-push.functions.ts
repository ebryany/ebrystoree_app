import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { PushPreferences } from "@/services/firebase-push/config";

type AuthCtx = { supabase: any; userId: string };

const MAX_ACTIVE_WEB_DEVICES_PER_USER = 10;

const registerSchema = z
  .object({
    endpoint: z.string().trim().min(16).max(1024),
    keys: z
      .object({
        p256dh: z.string().trim().min(40).max(200),
        auth: z.string().trim().min(16).max(80),
      })
      .strict(),
    deviceLabel: z.string().trim().max(80).optional(),
  })
  .strict();

const unregisterSchema = z
  .object({
    endpoint: z.string().trim().min(16).max(1024).optional(),
    deviceId: z.string().uuid().optional(),
  })
  .strict()
  .refine((v) => Boolean(v.endpoint || v.deviceId), {
    message: "Perangkat atau endpoint wajib diisi.",
  });

const preferencesSchema = z
  .object({
    orders: z.boolean().optional(),
    payments: z.boolean().optional(),
    chat: z.boolean().optional(),
    wallet: z.boolean().optional(),
    store: z.boolean().optional(),
    promo: z.boolean().optional(),
    muted: z.boolean().optional(),
  })
  .strict();

export type WebPushDeviceSummary = {
  id: string;
  deviceLabel: string;
  lastSeenAt: string;
};

export type WebPushStateDTO = {
  configured: boolean;
  vapidPublicKey: string | null;
  devices: WebPushDeviceSummary[];
  preferences: PushPreferences;
};

/** Membaca status Web Push browser + daftar perangkat aktif milik pengguna saat ini (tanpa kunci rahasia). */
export const getMyWebPushState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WebPushStateDTO> => {
    const { userId } = context as AuthCtx;
    const [{ readWebPushConfig, isWebPushToken }, { DEFAULT_PUSH_PREFERENCES, normalizePushPreferences }, { supabaseAdmin }] =
      await Promise.all([
        import("@/services/web-push/web-push-client.server"),
        import("@/services/firebase-push/config"),
        import("@/integrations/supabase/client.server"),
      ]);

    const cfg = readWebPushConfig();
    const { data, error } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .select("id, token, device_label, last_seen_at, push_preferences")
      .eq("user_id", userId)
      .eq("platform", "web")
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false })
      .limit(MAX_ACTIVE_WEB_DEVICES_PER_USER);

    const rows = !error && Array.isArray(data)
      ? (data as Array<{
          id: string;
          token: string;
          device_label: string | null;
          last_seen_at: string;
          push_preferences: unknown;
        }>).filter((r) => isWebPushToken(r.token))
      : [];

    const firstPrefs = rows[0]?.push_preferences
      ? normalizePushPreferences(rows[0].push_preferences)
      : { ...DEFAULT_PUSH_PREFERENCES };

    return {
      configured: Boolean(cfg),
      vapidPublicKey: cfg?.publicKey ?? null,
      devices: rows.map((r) => ({
        id: r.id,
        deviceLabel: r.device_label || "Browser web",
        lastSeenAt: r.last_seen_at,
      })),
      preferences: firstPrefs,
    };
  });

/** Mendaftarkan atau memperbarui langganan Web Push browser milik pengguna yang sedang login. */
export const registerMyWebPushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => registerSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as AuthCtx;
    const [{ enforceRateLimit }, { readWebPushConfig, validateWebPushSubscription, encodeWebPushToken }, { supabaseAdmin }] =
      await Promise.all([
        import("@/lib/rate-limit.server"),
        import("@/services/web-push/web-push-client.server"),
        import("@/integrations/supabase/client.server"),
      ]);

    const limited = await enforceRateLimit(userId, "push.token");
    if (limited) return { ok: false as const, error: limited.error };

    const cfg = readWebPushConfig();
    if (!cfg) {
      return {
        ok: false as const,
        error: "Layanan Web Push belum dikonfigurasi pada server.",
      };
    }

    const validSub = validateWebPushSubscription({
      endpoint: data.endpoint,
      keys: data.keys,
    });
    if (!validSub) {
      return {
        ok: false as const,
        error: "Endpoint atau kunci langganan browser tidak valid.",
      };
    }

    const encodedToken = encodeWebPushToken(validSub);
    const cleanLabel = (data.deviceLabel ?? "Browser web")
      .replace(/\p{Cc}/gu, " ")
      .trim()
      .slice(0, 80) || "Browser web";
    const nowIso = new Date().toISOString();

    const { error: upsertErr } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .upsert(
        {
          user_id: userId,
          token: encodedToken,
          platform: "web",
          app_version: "web-push-v1",
          device_label: cleanLabel,
          last_seen_at: nowIso,
          revoked_at: null,
        },
        { onConflict: "user_id,token" },
      );

    if (upsertErr) {
      return { ok: false as const, error: "Gagal menyimpan langganan notifikasi browser." };
    }

    // Batasi maksimal 10 perangkat web aktif per akun; cabut yang paling lama bila berlebih.
    const { data: activeRows } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .select("id")
      .eq("user_id", userId)
      .eq("platform", "web")
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false })
      .limit(30);

    if (Array.isArray(activeRows) && activeRows.length > MAX_ACTIVE_WEB_DEVICES_PER_USER) {
      const overflowIds = activeRows
        .slice(MAX_ACTIVE_WEB_DEVICES_PER_USER)
        .map((r: { id: string }) => r.id);
      if (overflowIds.length > 0) {
        await (supabaseAdmin as any)
          .from("user_push_tokens")
          .update({ revoked_at: nowIso })
          .eq("user_id", userId)
          .in("id", overflowIds);
      }
    }

    return { ok: true as const, error: null };
  });

/** Menonaktifkan langganan Web Push pada browser/perangkat tertentu milik pengguna. */
export const unregisterMyWebPushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => unregisterSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as AuthCtx;
    const [{ decodeWebPushToken, isWebPushToken }, { supabaseAdmin }] = await Promise.all([
      import("@/services/web-push/web-push-client.server"),
      import("@/integrations/supabase/client.server"),
    ]);

    const nowIso = new Date().toISOString();

    if (data.deviceId) {
      await (supabaseAdmin as any)
        .from("user_push_tokens")
        .update({ revoked_at: nowIso })
        .eq("user_id", userId)
        .eq("platform", "web")
        .eq("id", data.deviceId);
      return { ok: true as const };
    }

    if (data.endpoint) {
      const targetEndpoint = data.endpoint.trim();
      const { data: rows } = await (supabaseAdmin as any)
        .from("user_push_tokens")
        .select("id, token")
        .eq("user_id", userId)
        .eq("platform", "web")
        .is("revoked_at", null)
        .limit(30);

      const matchIds = (Array.isArray(rows) ? rows : [])
        .filter((r: { id: string; token: string }) => {
          if (!isWebPushToken(r.token)) return false;
          const decoded = decodeWebPushToken(r.token);
          return decoded?.endpoint === targetEndpoint;
        })
        .map((r: { id: string }) => r.id);

      if (matchIds.length > 0) {
        await (supabaseAdmin as any)
          .from("user_push_tokens")
          .update({ revoked_at: nowIso })
          .eq("user_id", userId)
          .in("id", matchIds);
      }
    }

    return { ok: true as const };
  });

/** Memperbarui kategori notifikasi Web Push yang ingin diterima pada semua browser aktif akun. */
export const updateMyWebPushPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => preferencesSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as AuthCtx;
    const [{ normalizePushPreferences }, { supabaseAdmin }] = await Promise.all([
      import("@/services/firebase-push/config"),
      import("@/integrations/supabase/client.server"),
    ]);

    const { data: rows } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .select("id, push_preferences")
      .eq("user_id", userId)
      .eq("platform", "web")
      .is("revoked_at", null)
      .limit(MAX_ACTIVE_WEB_DEVICES_PER_USER);

    const existing =
      Array.isArray(rows) && rows[0]?.push_preferences
        ? normalizePushPreferences(rows[0].push_preferences)
        : normalizePushPreferences(null);

    const next = normalizePushPreferences({ ...existing, ...data });

    const { error } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .update({ push_preferences: next })
      .eq("user_id", userId)
      .eq("platform", "web")
      .is("revoked_at", null);

    if (error) {
      return { ok: false as const, error: "Gagal memperbarui preferensi notifikasi." };
    }

    return { ok: true as const, preferences: next, error: null };
  });

/** Mengirim notifikasi tes langsung ke browser aktif milik pengguna (rate limit ketat 3x/menit). */
export const sendMyTestWebPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as AuthCtx;
    const [
      { enforceRateLimit },
      { readWebPushConfig, decodeWebPushToken, isWebPushToken, sendWebPushNotification },
      { supabaseAdmin },
    ] = await Promise.all([
      import("@/lib/rate-limit.server"),
      import("@/services/web-push/web-push-client.server"),
      import("@/integrations/supabase/client.server"),
    ]);

    const limited = await enforceRateLimit(userId, "push.web_test");
    if (limited) return { ok: false as const, sent: 0, error: limited.error };

    const cfg = readWebPushConfig();
    if (!cfg) {
      return {
        ok: false as const,
        sent: 0,
        error: "Layanan Web Push belum dikonfigurasi pada server.",
      };
    }

    const { data: rows } = await (supabaseAdmin as any)
      .from("user_push_tokens")
      .select("id, token")
      .eq("user_id", userId)
      .eq("platform", "web")
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false })
      .limit(MAX_ACTIVE_WEB_DEVICES_PER_USER);

    const webRows = (Array.isArray(rows) ? rows : []).filter((r: { id: string; token: string }) =>
      isWebPushToken(r.token),
    );
    if (webRows.length === 0) {
      return {
        ok: false as const,
        sent: 0,
        error: "Belum ada browser yang terdaftar. Aktifkan notifikasi browser terlebih dahulu.",
      };
    }

    let sent = 0;
    for (const row of webRows as Array<{ id: string; token: string }>) {
      const sub = decodeWebPushToken(row.token);
      if (!sub) continue;
      const res = await sendWebPushNotification(cfg, sub, {
        title: "Notifikasi Ebrystore Aktif",
        body: "Pesanan, pembayaran, dan pesan chat baru akan langsung masuk ke perangkat ini.",
        url: "/dashboard/notifikasi",
        tag: "ebry-test-push",
        data: { kind: "test" },
      });
      if (res.ok) {
        sent += 1;
      } else if (res.invalidToken) {
        await (supabaseAdmin as any)
          .from("user_push_tokens")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", row.id);
      }
    }

    if (sent === 0) {
      return {
        ok: false as const,
        sent: 0,
        error: "Langganan browser tidak aktif atau kedaluwarsa. Matikan lalu aktifkan kembali.",
      };
    }

    return { ok: true as const, sent, error: null };
  });
