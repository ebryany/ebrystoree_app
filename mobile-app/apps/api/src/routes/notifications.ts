import { Hono } from "hono";
import {
  resolveMobileDeepLink,
  uuidSchema,
  type NotificationCategoryDTO,
  type NotificationIconKindDTO,
  type NotificationItemDTO,
} from "@ebrystore/shared";
import { requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { resolveUserAvatarMap } from "../lib/avatars.js";
import { fail, ok } from "../lib/response.js";

function classifyNotification(
  typeRaw: string,
  metadata: Record<string, unknown> | null,
): { category: NotificationCategoryDTO; iconKind: NotificationIconKindDTO } {
  const t = typeRaw.toLowerCase();
  const action = typeof metadata?.action === "string" ? metadata.action.toLowerCase() : "";

  if (t.startsWith("social.like") || action === "hype" || action === "tip") {
    return { category: "social", iconKind: "like" };
  }
  if (t.startsWith("social.follow")) {
    return { category: "social", iconKind: "follow" };
  }
  if (t.startsWith("social.repost")) {
    return { category: "social", iconKind: "repost" };
  }
  if (t.startsWith("social.mention")) {
    return { category: "social", iconKind: "mention" };
  }
  if (t.startsWith("social.reply") || t.startsWith("social.quote") || t.startsWith("social_thread")) {
    return { category: "social", iconKind: "reply" };
  }
  if (t.startsWith("social_moderation") || t.startsWith("social_sanction")) {
    return { category: "social", iconKind: "moderation" };
  }
  if (t.startsWith("social")) {
    return { category: "social", iconKind: "reply" };
  }
  if (t.includes("chat") || t.includes("product_inquiry") || t.includes("message") || t.includes("po_message")) {
    return { category: "chat", iconKind: "chat" };
  }
  if (t.includes("credit") || t.includes("topup") || t.includes("wallet") || t.includes("payout") || t.includes("saldo")) {
    return { category: "transaction", iconKind: "wallet" };
  }
  if (t.includes("payment") || t.includes("qris") || t.includes("proof") || t.includes("invoice") || t.includes("refund")) {
    return { category: "transaction", iconKind: "payment" };
  }
  if (t.includes("store") || t.includes("seller")) {
    return { category: "transaction", iconKind: "store" };
  }
  if (t.includes("order") || t.includes("service") || t.includes("delivery") || t.includes("pesanan")) {
    return { category: "transaction", iconKind: "order" };
  }
  if (t.includes("moderation") || t.includes("reject") || t.includes("suspend")) {
    return { category: "system", iconKind: "moderation" };
  }
  return { category: "system", iconKind: "info" };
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

    // Batch-resolve foto profil & nama pengirim notifikasi (gaya Facebook, tanpa N+1)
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
      const target =
        (n.action_url as string | null) ??
        (typeof meta?.target_url === "string" ? meta.target_url : null);
      const actorId = extractActorId(meta);
      const actorName =
        (typeof meta?.actor_name === "string" && meta.actor_name.trim()) ||
        (actorId ? actorNameMap.get(actorId) ?? null : null);
      const actorAvatarUrl = actorId ? actorAvatarMap.get(actorId) ?? null : null;
      const { category, iconKind } = classifyNotification(String(n.type ?? "info"), meta);

      return {
        id: String(n.id),
        type: String(n.type ?? "info"),
        title: String(n.title ?? "Notifikasi"),
        body: String(n.message ?? n.body ?? ""),
        actorName,
        actorAvatarUrl,
        category,
        iconKind,
        actionUrl: target,
        mobileRoute: resolveMobileDeepLink(target),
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
