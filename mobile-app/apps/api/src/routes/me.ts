import { Hono } from "hono";
import {
  applySellerSchema,
  registerPushTokenSchema,
  revokePushTokenSchema,
  updateProfileSchema,
  type UserBootstrapDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

export function meRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** 1 panggilan ringan saat startup aplikasi: profil, saldo, toko, & badge dock. */
  app.get("/bootstrap", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const userEmail = c.get("userEmail");

    const [profileRes, socialRes, storeRes, creditRes, notifRes, unreadChatRes, buyerOrdersRes] =
      await Promise.all([
        sb.from("profiles").select("full_name, avatar_url").eq("id", userId).maybeSingle(),
        sb.from("social_profiles").select("handle, display_name").eq("user_id", userId).maybeSingle(),
        sb
          .from("stores")
          .select("id, name, slug, status, logo_url, reseller_enabled")
          .eq("owner_id", userId)
          .maybeSingle(),
        sb.rpc("get_my_credit_balance"),
        sb
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("recipient_id", userId)
          .is("read_at", null),
        sb.rpc("unread_inquiry_counts"),
        sb
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .in("status", ["awaiting_payment", "payment_under_review", "waiting_customer_review"]),
      ]);

    const store = storeRes.data
      ? {
          id: String(storeRes.data.id),
          name: String(storeRes.data.name),
          slug: String(storeRes.data.slug),
          status: storeRes.data.status as "pending" | "active" | "suspended" | "rejected",
          logoUrl: (storeRes.data.logo_url as string | null) ?? null,
          resellerEnabled: Boolean(storeRes.data.reseller_enabled),
        }
      : null;

    let pendingSellerOrders = 0;
    if (store?.status === "active") {
      const sellerOrders = await sb.rpc("list_my_store_orders", { _filter: "action_required" });
      if (Array.isArray(sellerOrders.data)) {
        pendingSellerOrders = sellerOrders.data.length;
      }
    }

    const unreadRows = Array.isArray(unreadChatRes.data)
      ? (unreadChatRes.data as Array<{ inquiry_id: string; unread: number }>)
      : [];
    const unreadChatThreads = unreadRows.filter((r) => Number(r.unread) > 0).length;

    const dto: UserBootstrapDTO = {
      user: {
        id: userId,
        email: userEmail,
        fullName:
          (profileRes.data?.full_name as string | undefined) ||
          userEmail?.split("@")[0] ||
          "Pengguna",
        avatarUrl: (profileRes.data?.avatar_url as string | null) ?? null,
        handle: (socialRes.data?.handle as string | null) ?? null,
      },
      wallet: {
        creditBalance: Math.max(0, Number(creditRes.data ?? 0) || 0),
      },
      store,
      badges: {
        unreadNotifications: notifRes.count ?? 0,
        unreadBuyerChats: unreadChatThreads,
        unreadSellerChats: store?.status === "active" ? unreadChatThreads : 0,
        pendingBuyerOrders: buyerOrdersRes.count ?? 0,
        pendingSellerOrders,
      },
    };

    return ok(c, dto);
  });

  app.patch("/profile", rateLimit("profile.update", 15, 60_000), async (c) => {
    const body = await parseJsonBody(c, updateProfileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    const { error: profErr } = await sb
      .from("profiles")
      .update({ full_name: body.data.fullName })
      .eq("id", userId);
    if (profErr) return fail(c, "PROFILE_UPDATE_FAILED", profErr.message, 400);

    if (body.data.bio !== undefined || body.data.handle !== undefined) {
      const socialPatch: Record<string, string> = {};
      if (body.data.bio !== undefined) socialPatch.bio = body.data.bio;
      if (body.data.handle !== undefined) socialPatch.handle = body.data.handle.toLowerCase();
      await sb.from("social_profiles").update(socialPatch).eq("user_id", userId);
    }

    return ok(c, { updated: true });
  });

  app.get("/wallet", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");
    const [balRes, ledgerRes] = await Promise.all([
      sb.rpc("get_my_credit_balance"),
      sb
        .from("credit_ledger")
        .select("id, direction, amount, source_type, note, reference, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    return ok(c, {
      balance: Math.max(0, Number(balRes.data ?? 0) || 0),
      entries: (ledgerRes.data ?? []).map((row: any) => {
        const rawAmt = Math.abs(Number(row.amount ?? 0));
        const signedAmt = row.direction === "debit" ? -rawAmt : rawAmt;
        return {
          id: String(row.id),
          amount: signedAmt,
          entryType: String(row.source_type ?? row.direction ?? ""),
          description: String(row.note || row.reference || row.source_type || "Mutasi saldo"),
          createdAt: String(row.created_at),
        };
      }),
    });
  });

  app.post("/push-tokens", rateLimit("push.register", 20, 60_000), async (c) => {
    const body = await parseJsonBody(c, registerPushTokenSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");
    const now = new Date().toISOString();

    const { error } = await sb.from("user_push_tokens").upsert(
      {
        user_id: userId,
        token: body.data.token,
        platform: body.data.platform,
        last_seen_at: now,
        revoked_at: null,
      },
      { onConflict: "user_id,token" },
    );

    if (error) return fail(c, "PUSH_REGISTER_FAILED", error.message, 400);
    return ok(c, { registered: true });
  });

  app.delete("/push-tokens", async (c) => {
    const body = await parseJsonBody(c, revokePushTokenSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const userId = c.get("userId");

    await sb
      .from("user_push_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("token", body.data.token);

    return ok(c, { revoked: true });
  });

  app.get("/favorites", async (c) => {
    const sb = c.get("sb");
    const userId = c.get("userId");

    const [bookmarksRes, followsRes] = await Promise.all([
      sb
        .from("social_post_bookmarks")
        .select("post_id, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(30),
      sb
        .from("social_follows")
        .select("following_id, created_at")
        .eq("follower_id", userId)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    return ok(c, {
      bookmarkedPostIds: (bookmarksRes.data ?? []).map((b: any) => String(b.post_id)),
      followingUserIds: (followsRes.data ?? []).map((f: any) => String(f.following_id)),
    });
  });

  /** Ajukan buka toko (onboarding seller) langsung dari mobile. */
  app.post("/onboarding-store", rateLimit("seller.apply", 5, 60_000), async (c) => {
    const body = await parseJsonBody(c, applySellerSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const { data, error } = await sb.rpc("apply_as_seller", {
      _name: body.data.name,
      _slug: body.data.slug ?? null,
      _description: body.data.description ?? null,
      _contact_phone: body.data.contactPhone ?? null,
      _contact_email: body.data.contactEmail ?? null,
    });

    if (error) return fail(c, "APPLY_SELLER_FAILED", error.message, 400);
    return ok(c, data, undefined, 201);
  });

  return app;
}
