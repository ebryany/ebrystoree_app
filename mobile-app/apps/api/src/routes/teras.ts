import { Hono } from "hono";
import {
  createTerasNoteSchema,
  createTerasPostSchema,
  terasEngageSchema,
  uuidSchema,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

async function loadAuthorMaps(
  reader: any,
  userIds: string[],
): Promise<{
  social: Map<string, { display_name?: string | null; handle?: string | null; verification_tier?: string | null }>;
  profiles: Map<string, { full_name?: string | null; avatar_url?: string | null }>;
}> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const social = new Map<string, { display_name?: string | null; handle?: string | null; verification_tier?: string | null }>();
  const profiles = new Map<string, { full_name?: string | null; avatar_url?: string | null }>();
  if (unique.length === 0) return { social, profiles };

  const [socRes, profRes] = await Promise.all([
    reader
      .from("social_profiles")
      .select("user_id, display_name, handle, verification_tier")
      .in("user_id", unique),
    reader.from("profiles").select("id, full_name, avatar_url").in("id", unique),
  ]);

  for (const s of (socRes.data ?? []) as any[]) social.set(String(s.user_id), s);
  for (const p of (profRes.data ?? []) as any[]) profiles.set(String(p.id), p);
  return { social, profiles };
}

export function terasRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  app.get("/feed", async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");
    const tab = c.req.query("tab") === "following" ? "following" : "foryou";
    const cursor = c.req.query("cursor");
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 15) || 15));

    let followingIds: string[] | null = null;
    if (tab === "following") {
      const { data: fRows } = await sb
        .from("social_follows")
        .select("following_id")
        .eq("follower_id", userId)
        .limit(200);
      followingIds = (fRows ?? []).map((r: any) => String(r.following_id));
      if (followingIds.length === 0) return ok(c, [] as TerasPostDTO[], { nextCursor: null });
    }

    let query = sb
      .from("social_posts")
      .select("id, author_id, body, likes_count, replies_count, created_at")
      .is("parent_id", null)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    if (followingIds) query = query.in("author_id", followingIds);
    if (cursor) query = query.lt("created_at", cursor);

    const { data, error } = await query.limit(limit + 1);
    if (error) return fail(c, "TERAS_LOAD_FAILED", error.message, 500);

    const rows = (data ?? []) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const postIds = slice.map((p) => String(p.id));
    const authorIds = slice.map((p) => String(p.author_id));

    const [authors, likesRes, bmRes] = await Promise.all([
      loadAuthorMaps(reader, authorIds),
      postIds.length > 0
        ? sb.from("social_post_likes").select("post_id").eq("user_id", userId).in("post_id", postIds)
        : Promise.resolve({ data: [] }),
      postIds.length > 0
        ? sb
            .from("social_post_bookmarks")
            .select("post_id")
            .eq("user_id", userId)
            .in("post_id", postIds)
        : Promise.resolve({ data: [] }),
    ]);

    const likedSet = new Set((likesRes.data ?? []).map((x: any) => String(x.post_id)));
    const bmSet = new Set((bmRes.data ?? []).map((x: any) => String(x.post_id)));

    const items: TerasPostDTO[] = slice.map((p) => {
      const aid = String(p.author_id);
      const soc = authors.social.get(aid);
      const prof = authors.profiles.get(aid);
      return {
        id: String(p.id),
        authorId: aid,
        authorName: String(soc?.display_name || prof?.full_name || "Pengguna"),
        authorHandle: (soc?.handle as string | null) ?? null,
        authorAvatarUrl: (prof?.avatar_url as string | null) ?? null,
        isVerified: Boolean(soc?.verification_tier),
        body: String(p.body ?? ""),
        likesCount: Number(p.likes_count ?? 0),
        repliesCount: Number(p.replies_count ?? 0),
        likedByMe: likedSet.has(String(p.id)),
        bookmarkedByMe: bmSet.has(String(p.id)),
        attachedProduct: null,
        createdAt: String(p.created_at),
      };
    });

    const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;
    return ok(c, items, { nextCursor });
  });

  app.get("/notes", async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const nowIso = new Date().toISOString();
    const { data, error } = await sb
      .from("social_notes")
      .select("user_id, body, mood, created_at, expires_at")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) return fail(c, "NOTES_LOAD_FAILED", error.message, 500);
    const notes = (data ?? []) as any[];
    const authors = await loadAuthorMaps(
      reader,
      notes.map((n) => String(n.user_id)),
    );

    return ok(
      c,
      notes.map((n) => {
        const uid = String(n.user_id);
        const soc = authors.social.get(uid);
        const prof = authors.profiles.get(uid);
        return {
          id: uid,
          userId: uid,
          body: String(n.body ?? ""),
          authorName: String(soc?.display_name || prof?.full_name || "Pengguna"),
          authorHandle: (soc?.handle as string | null) ?? null,
          authorAvatarUrl: (prof?.avatar_url as string | null) ?? null,
          createdAt: String(n.created_at),
        };
      }),
    );
  });

  app.post("/notes", rateLimit("teras.note", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createTerasNoteSchema);
    if (!body.ok) return body.response;
    const sb = c.get("sb");
    const userId = c.get("userId");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await sb
      .from("social_notes")
      .upsert(
        { user_id: userId, body: body.data.body, expires_at: expiresAt },
        { onConflict: "user_id" },
      )
      .select("user_id, body, created_at")
      .single();

    if (error) return fail(c, "NOTE_CREATE_FAILED", error.message, 400);
    return ok(c, { id: String(data.user_id), body: data.body, created_at: data.created_at }, undefined, 201);
  });

  app.post("/posts", rateLimit("teras.post", 12, 60_000), async (c) => {
    const body = await parseJsonBody(c, createTerasPostSchema);
    if (!body.ok) return body.response;
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { data, error } = await sb
      .from("social_posts")
      .insert({
        author_id: userId,
        body: body.data.body,
        parent_id: body.data.parentId ?? null,
      })
      .select("id, body, created_at")
      .single();

    if (error) return fail(c, "POST_CREATE_FAILED", error.message, 400);
    return ok(c, data, undefined, 201);
  });

  app.get("/posts/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;

    const [postRes, repliesRes] = await Promise.all([
      sb
        .from("social_posts")
        .select("id, author_id, body, likes_count, replies_count, created_at")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle(),
      sb
        .from("social_posts")
        .select("id, author_id, body, likes_count, replies_count, created_at")
        .eq("parent_id", id)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(40),
    ]);

    if (postRes.error || !postRes.data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const replies = (repliesRes.data ?? []) as any[];
    const authors = await loadAuthorMaps(reader, [
      String(postRes.data.author_id),
      ...replies.map((r) => String(r.author_id)),
    ]);

    const enrich = (row: any) => {
      const aid = String(row.author_id);
      const soc = authors.social.get(aid);
      const prof = authors.profiles.get(aid);
      return {
        ...row,
        authorName: String(soc?.display_name || prof?.full_name || "Pengguna"),
        authorHandle: (soc?.handle as string | null) ?? null,
        authorAvatarUrl: (prof?.avatar_url as string | null) ?? null,
        isVerified: Boolean(soc?.verification_tier),
      };
    };

    return ok(c, { post: enrich(postRes.data), replies: replies.map(enrich) });
  });

  app.post("/posts/:id/engage", rateLimit("teras.engage", 60, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, terasEngageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");
    const table = body.data.action === "like" ? "social_post_likes" : "social_post_bookmarks";

    const { data: existing } = await sb
      .from(table)
      .select("post_id")
      .eq("post_id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      await sb.from(table).delete().eq("post_id", id).eq("user_id", userId);
      return ok(c, { active: false });
    }
    const { error } = await sb.from(table).insert({ post_id: id, user_id: userId });
    if (error) return fail(c, "ENGAGE_FAILED", error.message, 400);
    return ok(c, { active: true });
  });

  app.delete("/posts/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const userId = c.get("userId");

    const { error } = await sb
      .from("social_posts")
      .delete()
      .eq("id", id)
      .eq("author_id", userId);
    if (error) return fail(c, "POST_DELETE_FAILED", error.message, 400);
    return ok(c, { deleted: true });
  });

  return app;
}
