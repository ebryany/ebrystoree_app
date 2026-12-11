import { describe, expect, it } from "vitest";
import {
  classifyNotification,
  formatStoryRemainingTime,
  isStoryMediaPathOwned,
  sanitizeStoryStickers,
} from "@ebrystore/shared";
import { createApp } from "../app.js";
import type { SupabaseFactory } from "../lib/supabase.js";

const UID_A = "11111111-2222-3333-4444-555555555555";
const UID_B = "99999999-2222-3333-4444-555555555555";
const STORY_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function createChain(
  result: { data?: unknown; error?: { message: string; code?: string } | null; count?: number | null },
  onInsert?: (row: unknown) => void,
) {
  const chain: any = {
    select: () => chain,
    insert: (row: unknown) => {
      onInsert?.(row);
      return chain;
    },
    update: () => chain,
    upsert: () => chain,
    delete: () => chain,
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    is: () => chain,
    not: () => chain,
    or: () => chain,
    gt: () => chain,
    lt: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve({ data: result.data ?? null, error: result.error ?? null }),
    single: () => Promise.resolve({ data: result.data ?? null, error: result.error ?? null }),
    then: (resolve: (v: unknown) => void) =>
      resolve({
        data: result.data ?? null,
        error: result.error ?? null,
        count: result.count ?? 0,
      }),
  };
  return chain;
}

function makeStoryFactory(overrides?: {
  user?: { id: string; email: string | null } | null;
  fromMap?: Record<string, { data?: unknown; error?: { message: string; code?: string } | null; count?: number | null }>;
  rpcMap?: Record<string, { data?: unknown; error?: { message: string } | null }>;
  insertSpy?: (table: string, row: unknown) => void;
}): SupabaseFactory {
  const db: any = {
    from: (table: string) =>
      createChain(overrides?.fromMap?.[table] ?? { data: null, error: null }, (row) =>
        overrides?.insertSpy?.(table, row),
      ),
    rpc: (name: string) => Promise.resolve(overrides?.rpcMap?.[name] ?? { data: null, error: null }),
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => ({
          data: { token: "story-token-1", signedUrl: `https://storage.example/${bucket}/${path}` },
          error: null,
        }),
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example/${bucket}/${p}` })),
          error: null,
        }),
        remove: async () => ({ data: [], error: null }),
        upload: async () => ({ data: { path: "ok" }, error: null }),
      }),
    },
  };

  return {
    verifyToken: async () => overrides?.user ?? null,
    forUser: () => db,
    anon: () => db,
    admin: () => db,
  } as unknown as SupabaseFactory;
}

describe("Story Teras Mobile API & Shared Helpers", () => {
  it("memvalidasi helper Story & klasifikasi notifikasi Story di @ebrystore/shared", () => {
    expect(isStoryMediaPathOwned(`${UID_A}/${STORY_ID}.jpg`, UID_A)).toBe(true);
    expect(isStoryMediaPathOwned(`${UID_B}/${STORY_ID}.jpg`, UID_A)).toBe(false);
    expect(isStoryMediaPathOwned(`${UID_A}/${STORY_ID}.svg`, UID_A)).toBe(false);

    const stickers = sanitizeStoryStickers([
      { type: "link", label: "XSS", url: "javascript:alert(1)" },
      { type: "voucher", title: "Diskon", code: "teras10" },
    ]);
    expect(stickers).toEqual([{ type: "voucher", title: "Diskon", code: "TERAS10" }]);

    const now = Date.parse("2026-12-11T00:00:00Z");
    expect(formatStoryRemainingTime("2026-12-11T03:00:00Z", now)).toBe("tersisa 3j");

    const notifReact = classifyNotification("social.story_react", { action: "like" }, "social_profile");
    expect(notifReact.category).toBe("social");
    expect(notifReact.iconKind).toBe("like");
    expect(notifReact.ctaLabel).toBe("Lihat Story");
  });

  it("tamu pada GET /v1/stories hanya menerima Story publik (followers disaring fail-closed) dan POST tetap 401", async () => {
    const app = createApp({
      supabaseFactory: makeStoryFactory({
        user: null,
        fromMap: {
          social_stories: {
            data: [
              {
                id: STORY_ID,
                author_id: UID_B,
                story_type: "text",
                media_path: null,
                media_mime: null,
                poster_path: null,
                duration_sec: 5,
                caption: "Story publik",
                text_style: null,
                stickers: [],
                attached_product_id: null,
                attached_service_id: null,
                attached_store_id: null,
                audience: "public",
                views_count: 1,
                reactions_count: 0,
                replies_count: 0,
                created_at: "2026-12-11T00:00:00Z",
                expires_at: "2026-12-12T00:00:00Z",
              },
              {
                id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee",
                author_id: UID_A,
                story_type: "text",
                media_path: null,
                media_mime: null,
                poster_path: null,
                duration_sec: 5,
                caption: "Khusus pengikut",
                text_style: null,
                stickers: [],
                attached_product_id: null,
                attached_service_id: null,
                attached_store_id: null,
                audience: "followers",
                views_count: 0,
                reactions_count: 0,
                replies_count: 0,
                created_at: "2026-12-11T00:00:00Z",
                expires_at: "2026-12-12T00:00:00Z",
              },
            ],
          },
          social_profiles: { data: [{ user_id: UID_B, handle: "toko_b", display_name: "Toko B" }] },
          profiles: { data: [] },
          stores: { data: [] },
          social_story_poll_votes: { data: [] },
        },
      }),
    });

    const getRes = await app.request("/v1/stories");
    expect(getRes.status).toBe(200);
    const json = (await getRes.json()) as any;
    expect(json.data.myGroup).toBeNull();
    expect(json.data.groups).toHaveLength(1);
    expect(json.data.groups[0].author.id).toBe(UID_B);

    const postRes = await app.request("/v1/stories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyType: "text", caption: "Tanpa login" }),
    });
    expect(postRes.status).toBe(401);
  });

  it("menolak spoofing media_path milik user lain saat membuat Story foto (403)", async () => {
    const app = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "a@ebry.test" },
        fromMap: {
          system_settings: { data: [] },
          social_user_sanctions: { data: [] },
          social_moderation_rules: { data: [] },
          social_stories: { data: null, count: 0 },
        },
        rpcMap: { check_rate_limit: { data: true } },
      }),
    });

    const res = await app.request("/v1/stories", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid.jwt.token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        storyType: "image",
        mediaPath: `${UID_B}/${STORY_ID}.jpg`,
        caption: "Coba pakai file orang lain",
      }),
    });
    expect(res.status).toBe(403);
  });

  it("menolak akses daftar penonton Story oleh bukan pemilik (strict owner check 403)", async () => {
    const app = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "a@ebry.test" },
        fromMap: {
          social_stories: { data: { id: STORY_ID, author_id: UID_B } },
        },
      }),
    });

    const res = await app.request(`/v1/stories/${STORY_ID}/viewers`, {
      headers: { Authorization: "Bearer valid.jwt.token" },
    });
    expect(res.status).toBe(403);
  });

  it("menolak reaksi pada Story khusus followers oleh non-follower (anti-IDOR 404)", async () => {
    const app = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "a@ebry.test" },
        fromMap: {
          social_stories: {
            data: { id: STORY_ID, author_id: UID_B, caption: "Privat", audience: "followers" },
          },
          social_follows: { data: null },
        },
      }),
    });

    const res = await app.request(`/v1/stories/${STORY_ID}/react`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid.jwt.token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reaction: "heart" }),
    });
    expect(res.status).toBe(404);
  });

  it("menerbitkan Story kanvas teks (201) dan menolak bila kuota 10 Story aktif tercapai (429)", async () => {
    const insertedTables: string[] = [];
    const appOk = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "a@ebry.test" },
        fromMap: {
          system_settings: { data: [] },
          social_user_sanctions: { data: [] },
          social_moderation_rules: { data: [] },
          social_profiles: { data: { user_id: UID_A } },
          social_stories: { data: { id: STORY_ID }, count: 2 },
        },
        rpcMap: { check_rate_limit: { data: true } },
        insertSpy: (table) => insertedTables.push(table),
      }),
    });

    const okRes = await appOk.request("/v1/stories", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid.jwt.token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        storyType: "text",
        caption: "Promo stok akun premium hari ini!",
        textStyle: { preset: "ink_teal", font: "display", align: "center" },
        audience: "public",
      }),
    });
    expect(okRes.status).toBe(201);
    expect(insertedTables).toContain("social_stories");

    const appFull = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "a@ebry.test" },
        fromMap: {
          system_settings: { data: [] },
          social_user_sanctions: { data: [] },
          social_moderation_rules: { data: [] },
          social_stories: { data: null, count: 10 },
        },
        rpcMap: { check_rate_limit: { data: true } },
      }),
    });

    const fullRes = await appFull.request("/v1/stories", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid.jwt.token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        storyType: "text",
        caption: "Story ke-11",
      }),
    });
    expect(fullRes.status).toBe(429);
  });

  it("Dual-Smart Reply meneruskan balasan Story Seller ke Chat Toko (product_inquiries)", async () => {
    const insertedTables: string[] = [];
    const app = createApp({
      supabaseFactory: makeStoryFactory({
        user: { id: UID_A, email: "buyer@ebry.test" },
        fromMap: {
          system_settings: { data: [] },
          social_user_sanctions: { data: [] },
          social_moderation_rules: { data: [] },
          social_stories: {
            data: {
              id: STORY_ID,
              author_id: UID_B,
              audience: "public",
              caption: "Ready stok Canva Pro",
              attached_product_id: null,
              attached_service_id: null,
            },
          },
          social_profiles: {
            data: [
              { user_id: UID_A, handle: "pembeli", display_name: "Pembeli" },
              { user_id: UID_B, handle: "toko_b", display_name: "Toko B" },
            ],
          },
          profiles: { data: [] },
          stores: {
            data: [
              {
                id: "55555555-6666-4777-8888-999999999999",
                owner_id: UID_B,
                name: "Toko B Resmi",
                slug: "toko-b",
                logo_url: null,
                status: "active",
              },
            ],
          },
          social_follows: { data: [] },
          product_inquiries: { data: { id: "77777777-8888-4999-8aaa-bbbbbbbbbbbb" } },
          product_inquiry_messages: { data: { id: "msg-1" } },
          social_story_replies: { data: { id: "rep-1" }, count: 1 },
          notifications: { data: { id: "n-1" } },
        },
        rpcMap: { check_rate_limit: { data: true } },
        insertSpy: (table) => insertedTables.push(table),
      }),
    });

    const res = await app.request(`/v1/stories/${STORY_ID}/reply`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid.jwt.token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ body: "Halo kak, masih ready?" }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.data.routedToChat).toBe(true);
    expect(json.data.inquiryId).toBe("77777777-8888-4999-8aaa-bbbbbbbbbbbb");
    expect(insertedTables).toContain("product_inquiry_messages");
    expect(insertedTables).toContain("social_story_replies");
  });
});
