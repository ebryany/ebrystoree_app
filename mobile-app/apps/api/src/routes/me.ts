import { Hono } from "hono";
import {
  applySellerSchema,
  registerPushTokenSchema,
  revokePushTokenSchema,
  toSafeUiErrorMessage,
  updateProfileSchema,
  uploadBase64ImageSchema,
  type UserBootstrapDTO,
} from "@ebrystore/shared";
import { rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import {
  invalidateUserAvatarCache,
  resolveSingleUserAvatar,
  resolveUserBannerUrl,
} from "../lib/avatars.js";
import { invalidateHotCacheByPrefix } from "../lib/hot-cache.js";
import { uploadValidatedImageToBucket } from "../lib/image-upload.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { checkMobileSocialWriteGuard } from "../lib/social-governance.js";

export function meRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** 1 panggilan ringan saat startup aplikasi: profil, saldo, toko, & badge dock. */
  app.get("/bootstrap", async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");
    const userEmail = c.get("userEmail");

    const [
      profileRes,
      socialRes,
      storeRes,
      creditRes,
      notifRes,
      unreadChatRes,
      awaitingOrdersRes,
      activeOrdersRes,
      entitlementsRes,
      followersRes,
      followingRes,
    ] = await Promise.all([
      sb
        .from("profiles")
        .select(
          "full_name, phone, avatar_url, email_notifications_enabled, whatsapp_notifications_enabled",
        )
        .eq("id", userId)
        .maybeSingle(),
      sb
        .from("social_profiles")
        .select("handle, display_name, bio, banner_path, verification_tier")
        .eq("user_id", userId)
        .maybeSingle(),
      reader
        .from("stores")
        .select("id, name, slug, status, logo_url, reseller_enabled, verification_note, suspended_reason, created_at")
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
        .eq("status", "awaiting_payment"),
      sb
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("status", ["payment_under_review", "paid", "in_progress", "waiting_customer_review"]),
      sb
        .from("digital_entitlements")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("revoked_at", null),
      sb
        .from("social_follows")
        .select("follower_id", { count: "exact", head: true })
        .eq("following_id", userId),
      sb
        .from("social_follows")
        .select("following_id", { count: "exact", head: true })
        .eq("follower_id", userId),
    ]);

    const store = storeRes.data
      ? {
        id: String(storeRes.data.id),
        name: String(storeRes.data.name),
        slug: String(storeRes.data.slug),
        status: storeRes.data.status as "pending" | "active" | "suspended" | "rejected",
        logoUrl: resolvePublicMediaUrl(storeRes.data.logo_url),
        resellerEnabled: Boolean(storeRes.data.reseller_enabled),
        verificationNote: (storeRes.data as any).verification_note
          ? String((storeRes.data as any).verification_note)
          : null,
        suspendedReason: (storeRes.data as any).suspended_reason
          ? String((storeRes.data as any).suspended_reason)
          : null,
        createdAt: (storeRes.data as any).created_at
          ? String((storeRes.data as any).created_at)
          : null,
      }
      : null;

    const unreadRows = Array.isArray(unreadChatRes.data)
      ? (unreadChatRes.data as Array<{ inquiry_id: string; unread: number }>)
      : [];
    const unreadChatThreads = unreadRows.filter((r) => Number(r.unread) > 0).length;

    const awaitingPayment = awaitingOrdersRes.count ?? 0;
    const activeOrders = activeOrdersRes.count ?? 0;
    const entitlements = entitlementsRes.count ?? 0;

    const [pendingSellerOrders, resolvedAvatarUrl, resolvedBannerUrl] = await Promise.all([
      store?.status === "active"
        ? Promise.resolve(sb.rpc("list_my_store_orders", { _filter: "action_required" }))
          .then((res: any) => (Array.isArray(res?.data) ? res.data.length : 0))
          .catch(() => 0)
        : Promise.resolve(0),
      resolveSingleUserAvatar(
        reader,
        userId,
        (profileRes.data?.avatar_url as string | null) ?? null,
        (storeRes.data?.logo_url as string | null) ?? null,
      ),
      resolveUserBannerUrl(
        reader,
        userId,
        ((socialRes.data as any)?.banner_path as string | null) ?? null,
      ),
    ]);

    const dto: UserBootstrapDTO = {
      user: {
        id: userId,
        email: userEmail,
        fullName:
          (profileRes.data?.full_name as string | undefined) ||
          (socialRes.data?.display_name as string | undefined) ||
          userEmail?.split("@")[0] ||
          "Pengguna",
        phone: (profileRes.data?.phone as string | null) ?? null,
        avatarUrl: resolvedAvatarUrl,
        bannerUrl: resolvedBannerUrl,
        handle: (socialRes.data?.handle as string | null) ?? null,
        emailNotificationsEnabled: profileRes.data?.email_notifications_enabled !== false,
        whatsappNotificationsEnabled: profileRes.data?.whatsapp_notifications_enabled !== false,
      },
      wallet: {
        creditBalance: Math.max(0, Number(creditRes.data ?? 0) || 0),
      },
      store,
      badges: {
        unreadNotifications: notifRes.count ?? 0,
        unreadBuyerChats: unreadChatThreads,
        unreadSellerChats: store?.status === "active" ? unreadChatThreads : 0,
        pendingBuyerOrders: awaitingPayment + activeOrders,
        pendingSellerOrders,
      },
      summary: {
        awaitingPayment,
        activeOrders,
        entitlements,
      },
      social: {
        followersCount: followersRes.count ?? 0,
        followingCount: followingRes.count ?? 0,
        bio: (socialRes.data?.bio as string | null) ?? null,
        verificationTier: (socialRes.data?.verification_tier as string | null) ?? null,
      },
    };

    return ok(c, dto);
  });

  app.patch("/profile", rateLimit("profile.update", 15, 60_000), async (c) => {
    const body = await parseJsonBody(c, updateProfileSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");

    const touchesSocialFields =
      body.data.bio !== undefined ||
      body.data.handle !== undefined ||
      body.data.fullName !== undefined;

    let existingSoc: any = null;
    let requestedHandle: string | undefined;

    // SEC: Jalankan seluruh guard governance & anti-impersonasi SEBELUM menulis ke `profiles` maupun `social_profiles`!
    if (touchesSocialFields) {
      const RESERVED_HANDLES = new Set([
        "admin",
        "superadmin",
        "ebrystore",
        "official",
        "support",
        "moderator",
        "cs_ebrystore",
      ]);
      requestedHandle = body.data.handle?.trim().toLowerCase();
      if (requestedHandle && RESERVED_HANDLES.has(requestedHandle)) {
        return fail(
          c,
          "HANDLE_RESERVED",
          "Username ini dicadangkan oleh sistem Ebrystore.",
          400,
        );
      }

      const guard = await checkMobileSocialWriteGuard({
        admin: c.get("supabaseFactory").admin(),
        c,
        userId,
        action: "profile_update",
        handle: requestedHandle,
        textToScan: [body.data.fullName, body.data.bio].filter(Boolean).join(" "),
      });
      if (!guard.ok) {
        return fail(c, guard.code, guard.message, guard.status);
      }

      const { data: socRow } = await admin
        .from("social_profiles")
        .select("user_id, handle, display_name, verification_tier, verification_lock_handle")
        .eq("user_id", userId)
        .maybeSingle();
      existingSoc = socRow;

      if (
        existingSoc &&
        requestedHandle &&
        requestedHandle !== String(existingSoc.handle ?? "").toLowerCase() &&
        Boolean(existingSoc.verification_lock_handle)
      ) {
        return fail(
          c,
          "HANDLE_LOCKED",
          "Username akun terverifikasi tidak dapat diubah.",
          400,
        );
      }
    }

    const profilePatch: Record<string, unknown> = {};
    if (body.data.fullName !== undefined) profilePatch.full_name = body.data.fullName;
    if (body.data.phone !== undefined) profilePatch.phone = body.data.phone;
    if (body.data.emailNotificationsEnabled !== undefined) {
      profilePatch.email_notifications_enabled = body.data.emailNotificationsEnabled;
    }
    if (body.data.whatsappNotificationsEnabled !== undefined) {
      profilePatch.whatsapp_notifications_enabled = body.data.whatsappNotificationsEnabled;
    }

    if (Object.keys(profilePatch).length > 0) {
      const { error: profErr } = await admin.from("profiles").update(profilePatch).eq("id", userId);
      if (profErr) {
        return fail(c, "PROFILE_UPDATE_FAILED", profErr, 400, "Profil akun gagal diperbarui.");
      }
    }

    if (touchesSocialFields) {
      const socialPatch: Record<string, unknown> = {};
      if (body.data.fullName !== undefined) socialPatch.display_name = body.data.fullName;
      if (body.data.bio !== undefined) socialPatch.bio = body.data.bio;
      if (requestedHandle !== undefined) socialPatch.handle = requestedHandle;

      if (existingSoc) {
        const activeTier = String(existingSoc.verification_tier ?? "none");
        const handleChanged =
          requestedHandle !== undefined &&
          requestedHandle !== String(existingSoc.handle ?? "").toLowerCase();
        const nameChanged =
          body.data.fullName !== undefined &&
          body.data.fullName.trim() !== String(existingSoc.display_name ?? "").trim();
        if (activeTier !== "none" && (handleChanged || nameChanged)) {
          socialPatch.verification_review_required = true;
        }

        const { error: socErr } = await admin
          .from("social_profiles")
          .update(socialPatch)
          .eq("user_id", userId);
        if (socErr) {
          const msg = socErr.message.includes("duplicate")
            ? "Username @handle sudah dipakai pengguna lain."
            : "Profil Teras gagal diperbarui.";
          return fail(c, "SOCIAL_PROFILE_UPDATE_FAILED", msg, 400);
        }
      } else {
        const fallbackHandle =
          requestedHandle ??
          `user_${userId.replace(/-/g, "").slice(0, 10)}`;
        const { error: insErr } = await admin.from("social_profiles").insert({
          user_id: userId,
          handle: fallbackHandle,
          display_name: body.data.fullName ?? "Pengguna",
          bio: body.data.bio ?? "",
        });
        if (insErr) {
          return fail(c, "SOCIAL_PROFILE_CREATE_FAILED", "Username @handle sudah dipakai.", 400);
        }
      }
    }

    return ok(c, { updated: true });
  });

  /** Unggah foto profil (avatar) dengan validasi magic-byte & strip EXIF (maks 2 MB). */
  app.post("/avatar", rateLimit("profile.avatar", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, uploadBase64ImageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const uploaded = await uploadValidatedImageToBucket({
      adminClient: admin,
      bucket: "avatars",
      pathPrefix: userId,
      rawBase64: body.data.base64,
      maxBytes: 2 * 1024 * 1024,
    });
    if (!uploaded.ok) {
      return fail(c, "AVATAR_UPLOAD_FAILED", uploaded.error, 400);
    }

    const avatarProxyPath = `/api/public/avatar/${uploaded.path}`;
    const writer = admin ?? sb;
    const { error } = await writer
      .from("profiles")
      .update({ avatar_url: avatarProxyPath })
      .eq("id", userId);
    if (error) {
      return fail(c, "AVATAR_SAVE_FAILED", "Foto profil gagal disimpan.", 400);
    }

    invalidateUserAvatarCache(userId);
    invalidateHotCacheByPrefix("teras:");
    const signedAvatarUrl = await resolveSingleUserAvatar(writer, userId, avatarProxyPath);

    return ok(c, {
      path: avatarProxyPath,
      avatarUrl: signedAvatarUrl,
    });
  });

  /** Unggah gambar sampul (banner) profil Teras dengan validasi magic-byte & strip EXIF (maks 2 MB). */
  app.post("/banner", rateLimit("profile.banner", 8, 60_000), async (c) => {
    const body = await parseJsonBody(c, uploadBase64ImageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const uploaded = await uploadValidatedImageToBucket({
      adminClient: admin,
      bucket: "avatars",
      pathPrefix: userId,
      filenamePrefix: "banner-",
      rawBase64: body.data.base64,
      maxBytes: 2 * 1024 * 1024,
    });
    if (!uploaded.ok) {
      return fail(c, "BANNER_UPLOAD_FAILED", uploaded.error, 400);
    }

    const writer = admin ?? sb;
    const { data: existingSoc } = await writer
      .from("social_profiles")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();

    if (existingSoc) {
      const { error } = await writer
        .from("social_profiles")
        .update({ banner_path: uploaded.path })
        .eq("user_id", userId);
      if (error) {
        return fail(c, "BANNER_SAVE_FAILED", "Gambar sampul gagal disimpan.", 400);
      }
    } else {
      const { data: prof } = await writer
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      const fallbackHandle = `user_${userId.replace(/-/g, "").slice(0, 10)}`;
      const { error } = await writer.from("social_profiles").insert({
        user_id: userId,
        handle: fallbackHandle,
        display_name: (prof?.full_name as string | undefined) || "Pengguna",
        bio: "",
        banner_path: uploaded.path,
      });
      if (error) {
        return fail(c, "BANNER_SAVE_FAILED", "Gambar sampul gagal disimpan.", 400);
      }
    }

    invalidateUserAvatarCache(userId);
    invalidateHotCacheByPrefix("teras:");
    const signedBannerUrl = await resolveUserBannerUrl(writer, userId, uploaded.path);

    return ok(c, {
      path: uploaded.path,
      bannerUrl: signedBannerUrl,
    });
  });

  /** Hapus gambar sampul profil Teras kembali ke latar default. */
  app.delete("/banner", rateLimit("profile.banner.delete", 8, 60_000), async (c) => {
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const writer = admin ?? sb;
    const userId = c.get("userId");

    const { error } = await writer
      .from("social_profiles")
      .update({ banner_path: null })
      .eq("user_id", userId);
    if (error) {
      return fail(c, "BANNER_DELETE_FAILED", "Gambar sampul gagal dihapus.", 400);
    }

    invalidateUserAvatarCache(userId);
    invalidateHotCacheByPrefix("teras:");
    return ok(c, { cleared: true });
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
    const { error } = await sb.rpc("register_user_push_token", {
      _token: body.data.token,
      _platform: body.data.platform,
    });

    if (error) return fail(c, "PUSH_REGISTER_FAILED", error, 400, "Registrasi push token gagal.");
    return ok(c, { registered: true });
  });

  app.delete("/push-tokens", async (c) => {
    const body = await parseJsonBody(c, revokePushTokenSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const writer = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");

    await writer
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

    if (error) {
      return fail(
        c,
        "APPLY_SELLER_FAILED",
        toSafeUiErrorMessage(error, "Pengajuan toko belum dapat diproses. Coba lagi sebentar."),
        400,
      );
    }
    return ok(c, data, undefined, 201);
  });

  return app;
}
