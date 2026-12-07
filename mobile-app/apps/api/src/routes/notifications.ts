import { Hono } from "hono";
import { resolveMobileDeepLink, uuidSchema, type NotificationItemDTO } from "@ebrystore/shared";
import { requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok } from "../lib/response.js";

export function notificationRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const cursor = c.req.query("cursor");
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") ?? 25) || 25));

    let query = sb
      .from("notifications")
      .select("id, type, title, message, action_url, metadata, read_at, created_at")
      .eq("recipient_id", userId)
      .order("created_at", { ascending: false });

    if (cursor) query = query.lt("created_at", cursor);

    const { data, error } = await query.limit(limit + 1);
    if (error) return fail(c, "NOTIFICATIONS_LOAD_FAILED", error.message, 500);

    const rows = (data ?? []) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;

    const items: NotificationItemDTO[] = slice.map((n) => {
      const target =
        (n.action_url as string | null) ??
        (typeof n.metadata?.target_url === "string" ? n.metadata.target_url : null);
      return {
        id: String(n.id),
        type: String(n.type ?? "info"),
        title: String(n.title ?? "Notifikasi"),
        body: String(n.message ?? n.body ?? ""),
        actionUrl: target,
        mobileRoute: resolveMobileDeepLink(target),
        readAt: (n.read_at as string | null) ?? null,
        createdAt: String(n.created_at),
      };
    });

    return ok(c, items, { nextCursor });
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
