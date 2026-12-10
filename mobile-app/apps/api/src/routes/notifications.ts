import { Hono } from "hono";
import {
  classifyNotification,
  formatIDR,
  resolveNotificationFallbackRoute,
  uuidSchema,
  type NotificationItemDTO,
} from "@ebrystore/shared";
import { requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { resolveUserAvatarMap } from "../lib/avatars.js";
import { fail, ok } from "../lib/response.js";

const REFERENCE_CODE_RE = /\b(?:EBS|PO|TOP)-[A-Z0-9][A-Z0-9-]{2,}\b/;

function extractReferenceCode(
  metadata: Record<string, unknown> | null,
  ...texts: Array<string | null | undefined>
): string | null {
  if (metadata) {
    for (const value of Object.values(metadata)) {
      if (typeof value !== "string") continue;
      const m = REFERENCE_CODE_RE.exec(value);
      if (m) return m[0];
    }
  }
  for (const text of texts) {
    if (!text) continue;
    const m = REFERENCE_CODE_RE.exec(text);
    if (m) return m[0];
  }
  return null;
}

function extractAmountLabel(metadata: Record<string, unknown> | null): string | null {
  const amount = metadata?.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  return formatIDR(amount);
}

function extractActorId(metadata: Record<string, unknown> | null): string | null {
  if (!metadata) return null;
  for (const key of ["actor_id", "actorId", "sender_id", "senderId", "author_id", "follower_id"]) {
    const val = metadata[key];
    if (typeof val === "string" && uuidSchema.safeParse(val).success) {
      return val;
    }
  }
  return null;
}

export function notificationRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");
    const cursor = c.req.query("cursor");
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") ?? 30) || 30));

    let query = sb
      .from("notifications")
      .select("id, type, title, message, related_type, related_id, action_url, metadata, read_at, created_at")
      .eq("recipient_id", userId)
      .order("created_at", { ascending: false });

    if (cursor) query = query.lt("created_at", cursor);

    const [listRes, unreadRes] = await Promise.all([
      query.limit(limit + 1),
      !cursor
        ? sb
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("recipient_id", userId)
            .is("read_at", null)
        : Promise.resolve({ count: null }),
    ]);

    if (listRes.error) return fail(c, "NOTIFICATIONS_LOAD_FAILED", listRes.error.message, 500);

    const rows = (listRes.data ?? []) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;

    // Batch-resolve foto profil & nama pengirim notifikasi (tanpa N+1)
    const actorIds = Array.from(
      new Set(
        slice
          .map((n) => extractActorId(n.metadata && typeof n.metadata === "object" ? n.metadata : null))
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const actorNameMap = new Map<string, string>();
    const actorAvatarMap = new Map<string, string | null>();
    if (actorIds.length > 0) {
      const [profRes, socRes, storeRes] = await Promise.all([
        reader.from("profiles").select("id, full_name, avatar_url").in("id", actorIds),
        reader.from("social_profiles").select("user_id, display_name").in("user_id", actorIds),
        reader
          .from("stores")
          .select("owner_id, name, logo_url")
          .eq("status", "active")
          .in("owner_id", actorIds),
      ]);
      const rawAvatars = new Map<string, string | null>();
      const storeLogos = new Map<string, string | null>();
      for (const s of (socRes.data ?? []) as any[]) {
        if (s.user_id && s.display_name) actorNameMap.set(String(s.user_id), String(s.display_name));
      }
      for (const p of (profRes.data ?? []) as any[]) {
        const pid = String(p.id);
        if (!actorNameMap.has(pid) && p.full_name) actorNameMap.set(pid, String(p.full_name));
        rawAvatars.set(pid, (p.avatar_url as string | null) ?? null);
      }
      for (const st of (storeRes.data ?? []) as any[]) {
        if (st.owner_id) {
          const oid = String(st.owner_id);
          if (!actorNameMap.has(oid) && st.name) actorNameMap.set(oid, String(st.name));
          storeLogos.set(oid, (st.logo_url as string | null) ?? null);
        }
      }
      const resolved = await resolveUserAvatarMap(
        reader,
        actorIds.map((uid) => ({
          userId: uid,
          rawAvatarUrl: rawAvatars.get(uid) ?? null,
          storeLogoUrl: storeLogos.get(uid) ?? null,
        })),
      );
      for (const [k, v] of resolved.entries()) actorAvatarMap.set(k, v);
    }

    const items: NotificationItemDTO[] = slice.map((n) => {
      const meta =
        n.metadata && typeof n.metadata === "object" && !Array.isArray(n.metadata)
          ? (n.metadata as Record<string, unknown>)
          : null;
      const type = String(n.type ?? "info");
      const title = String(n.title ?? "Notifikasi");
      const body = String(n.message ?? n.body ?? "");
      const relatedType = typeof n.related_type === "string" && n.related_type ? n.related_type : null;
      const relatedId = n.related_id != null && String(n.related_id) ? String(n.related_id) : null;
      const target =
        (n.action_url as string | null) ||
        (typeof meta?.target_url === "string" ? meta.target_url : null) ||
        null;
      const actorId = extractActorId(meta);
      const actorName =
        (typeof meta?.actor_name === "string" && meta.actor_name.trim()) ||
        (actorId ? actorNameMap.get(actorId) ?? null : null);
      const actorAvatarUrl = actorId ? actorAvatarMap.get(actorId) ?? null : null;
      const { category, iconKind, severity, ctaLabel, channelHint } = classifyNotification(
        type,
        meta,
        relatedType,
      );

      return {
        id: String(n.id),
        type,
        title,
        body,
        actorName,
        actorAvatarUrl,
        category,
        iconKind,
        severity,
        relatedType,
        relatedId,
        amountLabel: extractAmountLabel(meta),
        referenceCode: extractReferenceCode(meta, body, title),
        ctaLabel,
        channelHint,
        actionUrl: target,
        mobileRoute: resolveNotificationFallbackRoute({
          type,
          relatedType,
          relatedId,
          actionUrl: n.action_url as string | null,
          metadata: meta,
        }),
        readAt: (n.read_at as string | null) ?? null,
        createdAt: String(n.created_at),
      };
    });

    return ok(c, items, {
      nextCursor,
      ...(unreadRes.count != null ? { unreadCount: unreadRes.count } : {}),
    });
  });

  /** Least-privilege: hanya mutasi kolom `read_at` sesuai GRANT UPDATE (read_at) di PostgreSQL. */
  app.post("/:id/read", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { error } = await sb
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .eq("recipient_id", userId)
      .is("read_at", null);

    if (error) return fail(c, "NOTIFICATION_READ_FAILED", error.message, 400);
    return ok(c, { read: true });
  });

  app.post("/read-all", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { error } = await sb
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient_id", userId)
      .is("read_at", null);

    if (error) return fail(c, "NOTIFICATION_READ_ALL_FAILED", error.message, 400);
    return ok(c, { readAll: true });
  });

  return app;
}
