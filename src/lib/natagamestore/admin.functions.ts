/**
 * Server Functions Dashboard Admin Penuh NataGamestore (100% Terisolasi dari Ebrystore).
 * Seluruh modul `.server` & `node:crypto` dimuat dinamis di dalam `handler()`
 * agar aman dari kebocoran ke client bundle Vite/TanStack Start.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { computeSellingPrice } from "./types";

/* -------------------------------------------------------------------------- */
/* 1. AUTH & BOOTSTRAP OWNER PERTAMA NATAGAMESTORE                            */
/* -------------------------------------------------------------------------- */

export const getNataAdminAuthState = createServerFn({ method: "GET" }).handler(async () => {
  const [
    { supabaseAdmin },
    { isCurrentRequestEbrystoreSuperAdmin, readCurrentNataAdmin },
    { loadNataBrandSettingsServer },
  ] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./brand.server"),
  ]);
  const sb = supabaseAdmin as any;

  const [admin, countRes, brand, canBootstrapViaSuperAdmin] = await Promise.all([
    readCurrentNataAdmin(),
    sb.from("nata_admins").select("id", { count: "exact", head: true }),
    loadNataBrandSettingsServer(),
    isCurrentRequestEbrystoreSuperAdmin(),
  ]);

  const totalAdmins = Number(countRes.count ?? 0);
  return {
    authenticated: Boolean(admin),
    admin,
    needsBootstrap: totalAdmins === 0,
    canBootstrapDirectly: totalAdmins === 0 && canBootstrapViaSuperAdmin,
    brandName: brand.brand_name,
    logoUrl: brand.logo_dark_url || brand.logo_url,
    accentColor: brand.accent_color,
  };
});

export const bootstrapFirstNataOwner = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        email: z.string().trim().email().max(120),
        fullName: z.string().trim().min(2).max(100),
        password: z.string().min(10, "Kata sandi minimal 10 karakter.").max(128),
        bootstrapKey: z.string().trim().max(128).optional().or(z.literal("")),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ timingSafeEqual }, { supabaseAdmin }, auth] = await Promise.all([
      import("node:crypto"),
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const sb = supabaseAdmin as any;
    const ip = auth.getNataClientIp() ?? "anon";
    if (!(await auth.checkNataRateLimit("admin.bootstrap", ip, 5, 300))) {
      return { ok: false as const, error: "Terlalu banyak percobaan setup. Tunggu 5 menit." };
    }

    const { count } = await sb.from("nata_admins").select("id", { count: "exact", head: true });
    if (Number(count ?? 0) > 0) {
      return { ok: false as const, error: "Akun owner NataGamestore sudah dibuat sebelumnya." };
    }

    const isSuper = await auth.isCurrentRequestEbrystoreSuperAdmin();
    let keyMatch = false;
    const configuredKey = process.env.NATA_BOOTSTRAP_KEY?.trim();
    if (configuredKey && data.bootstrapKey) {
      const a = Buffer.from(data.bootstrapKey, "utf8");
      const b = Buffer.from(configuredKey, "utf8");
      keyMatch = a.length === b.length && timingSafeEqual(a, b);
    }

    if (!isSuper && !keyMatch) {
      return {
        ok: false as const,
        error:
          "Setup owner pertama wajib dilakukan saat login sebagai Super Admin Ebrystore atau menyertakan NATA_BOOTSTRAP_KEY server.",
      };
    }

    const email = data.email.toLowerCase();
    const { data: created, error } = await sb
      .from("nata_admins")
      .insert({
        email,
        full_name: data.fullName,
        role: "owner",
        password_hash: auth.hashNataPassword(data.password),
        is_active: true,
        last_login_at: new Date().toISOString(),
      })
      .select("id, email, full_name, role")
      .single();

    if (error || !created) {
      return { ok: false as const, error: "Gagal membuat akun owner pertama." };
    }

    await auth.createNataAdminSession(String(created.id));
    await auth.writeNataAuditLog({
      admin: { id: String(created.id), email: String(created.email) },
      action: "nata.admin.bootstrap_owner",
      entityType: "nata_admins",
      entityId: String(created.id),
      afterData: { email: created.email, role: "owner" },
    });

    return { ok: true as const };
  });

export const loginNataAdmin = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        email: z.string().trim().email().max(120),
        password: z.string().min(6).max(128),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const sb = supabaseAdmin as any;
    const ip = auth.getNataClientIp() ?? "anon";
    const email = data.email.toLowerCase();
    if (!(await auth.checkNataRateLimit("admin.login", `${ip}:${email}`, 8, 300))) {
      return { ok: false as const, error: "Terlalu banyak percobaan login. Tunggu 5 menit." };
    }

    const { data: admin } = await sb
      .from("nata_admins")
      .select("id, email, full_name, role, password_hash, is_active")
      .eq("email", email)
      .maybeSingle();

    if (!admin || !admin.is_active || !auth.verifyNataPassword(data.password, String(admin.password_hash))) {
      return { ok: false as const, error: "Email atau kata sandi admin NataGamestore salah." };
    }

    await auth.createNataAdminSession(String(admin.id));
    await sb
      .from("nata_admins")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", admin.id);

    await auth.writeNataAuditLog({
      admin: { id: String(admin.id), email: String(admin.email) },
      action: "nata.admin.login",
      entityType: "nata_admin_sessions",
      entityId: String(admin.id),
    });

    return {
      ok: true as const,
      admin: {
        id: String(admin.id),
        email: String(admin.email),
        fullName: String(admin.full_name),
        role: admin.role === "owner" ? "owner" : "operator",
      },
    };
  });

export const logoutNataAdmin = createServerFn({ method: "POST" }).handler(async () => {
  const { clearNataAdminSession } = await import("./auth.server");
  await clearNataAdminSession();
  return { ok: true as const };
});

/* -------------------------------------------------------------------------- */
/* 2. DASHBOARD OVERVIEW & ANALITIK                                           */
/* -------------------------------------------------------------------------- */

export const getNataAdminDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, qris, dfz, brandMod] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./qris.server"),
    import("./digiflazz.server"),
    import("./brand.server"),
  ]);

  let admin;
  try {
    admin = await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const };
  }

  const sb = supabaseAdmin as any;
  const [ordersRes, qrisCfg, dfzCfg, catalog, brand] = await Promise.all([
    sb.from("nata_orders").select("*").order("created_at", { ascending: false }).limit(400),
    qris.loadNataQrisConfig(),
    dfz.loadNataDigiflazzConfig(),
    dfz.loadNataResolvedCatalog(),
    brandMod.loadNataBrandSettingsServer(),
  ]);

  const orders: any[] = Array.isArray(ordersRes.data) ? ordersRes.data : [];
  const nowMs = Date.now();
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const todayMs = startToday.getTime();
  const d7Ms = nowMs - 7 * 86_400_000;
  const d30Ms = nowMs - 30 * 86_400_000;

  let revenueToday = 0;
  let profitToday = 0;
  let ordersToday = 0;
  let revenue7d = 0;
  let profit7d = 0;
  let revenue30d = 0;
  let profit30d = 0;
  let totalPaid = 0;
  let totalSucceeded = 0;
  let totalPending = 0;
  let totalFailed = 0;
  let totalWaitingPayment = 0;

  const gameStats = new Map<
    string,
    { slug: string; name: string; count: number; revenue: number; profit: number }
  >();

  for (const o of orders) {
    const createdMs = Date.parse(String(o.created_at ?? ""));
    const netRev = Math.max(0, Number(o.base_price_idr ?? 0) - Number(o.discount_idr ?? 0));
    const profit = Number(o.profit_idr ?? 0);

    if (o.payment_status === "waiting_payment") totalWaitingPayment += 1;
    if (o.payment_status === "paid") {
      totalPaid += 1;
      if (o.fulfillment_status === "succeeded") totalSucceeded += 1;
      else if (o.fulfillment_status === "failed" || o.fulfillment_status === "review") totalFailed += 1;
      else totalPending += 1;

      if (Number.isFinite(createdMs)) {
        if (createdMs >= todayMs) {
          ordersToday += 1;
          revenueToday += netRev;
          if (o.fulfillment_status === "succeeded") profitToday += profit;
        }
        if (createdMs >= d7Ms) {
          revenue7d += netRev;
          if (o.fulfillment_status === "succeeded") profit7d += profit;
        }
        if (createdMs >= d30Ms) {
          revenue30d += netRev;
          if (o.fulfillment_status === "succeeded") profit30d += profit;
        }
      }

      const key = String(o.game_slug || "lainnya");
      const entry = gameStats.get(key) ?? {
        slug: key,
        name: String(o.game_name || key),
        count: 0,
        revenue: 0,
        profit: 0,
      };
      entry.count += 1;
      entry.revenue += netRev;
      if (o.fulfillment_status === "succeeded") entry.profit += profit;
      gameStats.set(key, entry);
    }
  }

  return {
    unauthenticated: false as const,
    admin,
    brandName: brand.brand_name,
    domain: brand.domain,
    maintenanceMode: brand.maintenance_mode,
    kpi: {
      revenueToday,
      profitToday,
      ordersToday,
      revenue7d,
      profit7d,
      revenue30d,
      profit30d,
      totalPaid,
      totalSucceeded,
      totalPending,
      totalFailed,
      totalWaitingPayment,
    },
    health: {
      qrisReady: qris.isNataQrisReady(qrisCfg),
      qrisLastTokenValid: qrisCfg?.lastTokenValid ?? null,
      qrisLastTokenMessage: qrisCfg?.lastTokenMessage ?? null,
      qrisSidecarUrl: qrisCfg?.baseUrl ?? qris.NATA_SHOPEEPAY_DEFAULT_BASE_URL,
      digiflazzSourceMode: dfzCfg.sourceMode,
      digiflazzActive: catalog.serviceActive,
      depositIdr: catalog.depositIdr,
      depositBlocked: catalog.depositBlocked,
      depositFloorIdr: dfzCfg.depositCriticalFloorIdr,
      activeSkuCount: catalog.items.length,
    },
    topGames: Array.from(gameStats.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6),
    recentOrders: orders.slice(0, 12).map((o) => ({
      id: String(o.id),
      invoice_number: String(o.invoice_number),
      game_name: String(o.game_name),
      product_name: String(o.product_name),
      target_combined: String(o.target_combined),
      guest_whatsapp: String(o.guest_whatsapp),
      payable_amount_idr: Number(o.payable_amount_idr ?? 0),
      profit_idr: o.profit_idr != null ? Number(o.profit_idr) : null,
      payment_status: String(o.payment_status),
      fulfillment_status: String(o.fulfillment_status),
      provider_sn: o.provider_sn ? String(o.provider_sn) : null,
      created_at: String(o.created_at),
    })),
  };
});

/* -------------------------------------------------------------------------- */
/* 3. PESANAN & TRANSAKSI                                                     */
/* -------------------------------------------------------------------------- */

export const listNataAdminOrders = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        search: z.string().trim().max(80).optional().default(""),
        paymentStatus: z
          .enum(["all", "waiting_payment", "paid", "expired", "cancelled"])
          .optional()
          .default("all"),
        fulfillmentStatus: z
          .enum(["all", "queued", "dispatching", "pending", "succeeded", "failed", "refunded", "review"])
          .optional()
          .default("all"),
        limit: z.number().int().min(10).max(200).optional().default(60),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { unauthenticated: true as const, orders: [] as any[] };
    }

    const sb = supabaseAdmin as any;
    let query = sb
      .from("nata_orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit);

    if (data.paymentStatus !== "all") query = query.eq("payment_status", data.paymentStatus);
    if (data.fulfillmentStatus !== "all") query = query.eq("fulfillment_status", data.fulfillmentStatus);
    if (data.search) {
      const q = data.search.replace(/[%_,()]/g, "");
      query = query.or(
        `invoice_number.ilike.%${q}%,guest_whatsapp.ilike.%${q}%,target_combined.ilike.%${q}%,product_name.ilike.%${q}%`,
      );
    }

    const { data: rows } = await query;
    return {
      unauthenticated: false as const,
      orders: (rows ?? []).map((o: any) => ({
        id: String(o.id),
        invoice_number: String(o.invoice_number),
        game_slug: String(o.game_slug),
        game_name: String(o.game_name),
        buyer_sku_code: String(o.buyer_sku_code),
        product_name: String(o.product_name),
        target_user_id: String(o.target_user_id),
        target_zone_id: String(o.target_zone_id ?? ""),
        target_combined: String(o.target_combined),
        guest_whatsapp: String(o.guest_whatsapp),
        base_price_idr: Number(o.base_price_idr ?? 0),
        discount_idr: Number(o.discount_idr ?? 0),
        voucher_code: o.voucher_code ? String(o.voucher_code) : null,
        unique_code: Number(o.unique_code ?? 0),
        payable_amount_idr: Number(o.payable_amount_idr ?? 0),
        actual_cost_idr: o.actual_cost_idr != null ? Number(o.actual_cost_idr) : null,
        profit_idr: o.profit_idr != null ? Number(o.profit_idr) : null,
        payment_status: String(o.payment_status),
        fulfillment_status: String(o.fulfillment_status),
        digiflazz_ref_id: o.digiflazz_ref_id ? String(o.digiflazz_ref_id) : null,
        provider_rc: o.provider_rc ? String(o.provider_rc) : null,
        provider_sn: o.provider_sn ? String(o.provider_sn) : null,
        provider_message: o.provider_message ? String(o.provider_message) : null,
        admin_note: o.admin_note ? String(o.admin_note) : null,
        paid_at: o.paid_at ?? null,
        completed_at: o.completed_at ?? null,
        created_at: String(o.created_at),
      })),
    };
  });

export const adminActionNataOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        action: z.enum([
          "verify_qris",
          "retry_dispatch",
          "poll_digiflazz",
          "mark_succeeded_manual",
          "mark_refunded",
          "cancel_order",
          "update_note",
        ]),
        manualSn: z.string().trim().max(180).optional(),
        note: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, qris, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./qris.server"),
      import("./digiflazz.server"),
    ]);

    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin tidak valid. Masuk kembali." };
    }

    const sb = supabaseAdmin as any;
    const { data: ord } = await sb.from("nata_orders").select("*").eq("id", data.orderId).maybeSingle();
    if (!ord) return { ok: false as const, error: "Pesanan tidak ditemukan." };

    if (data.action === "verify_qris") {
      if (!ord.qr_reservation_id) {
        return { ok: false as const, error: "Pesanan ini tidak memiliki reservasi QRIS." };
      }
      const res = await qris.checkAndSettleNataOrderQris({
        orderId: String(ord.id),
        reservationId: String(ord.qr_reservation_id),
        payableAmountIdr: Number(ord.payable_amount_idr),
        createdAtIso: String(ord.created_at),
        bypassCooldown: true,
      });
      if (res.paid) {
        await dfz.dispatchNataOrderToDigiflazz(String(ord.id));
        await auth.writeNataAuditLog({
          admin,
          action: "nata.order.verify_qris_paid",
          entityType: "nata_orders",
          entityId: String(ord.id),
        });
        return { ok: true as const, message: "Mutasi QRIS cocok! Pesanan dilunasi dan diteruskan ke Digiflazz." };
      }
      return {
        ok: false as const,
        error: res.error || "Mutasi nominal pas belum ditemukan pada akun ShopeePay.",
      };
    }

    if (data.action === "retry_dispatch") {
      if (ord.payment_status !== "paid") {
        return { ok: false as const, error: "Pesanan belum berstatus lunas." };
      }
      if (!["queued", "failed", "review"].includes(String(ord.fulfillment_status))) {
        return { ok: false as const, error: "Status fulfillment saat ini tidak dapat dikirim ulang." };
      }
      await sb
        .from("nata_orders")
        .update({ fulfillment_status: "queued", digiflazz_ref_id: null, updated_at: new Date().toISOString() })
        .eq("id", ord.id);
      const disp = await dfz.dispatchNataOrderToDigiflazz(String(ord.id));
      await auth.writeNataAuditLog({
        admin,
        action: "nata.order.retry_dispatch",
        entityType: "nata_orders",
        entityId: String(ord.id),
        afterData: disp,
      });
      return {
        ok: disp.ok,
        message: disp.ok
          ? `Dispatch ulang berhasil (status: ${disp.status}).`
          : disp.message || "Gagal mengirim ulang ke Digiflazz.",
        error: disp.ok ? undefined : disp.message || "Gagal mengirim ulang.",
      };
    }

    if (data.action === "poll_digiflazz") {
      await dfz.pollNataPendingDigiflazzOrder(String(ord.id));
      return { ok: true as const, message: "Status terbaru dari Digiflazz telah diperiksa." };
    }

    if (data.action === "mark_succeeded_manual") {
      if (admin.role !== "owner") {
        return { ok: false as const, error: "Hanya Owner yang dapat menandai sukses manual." };
      }
      const sn = data.manualSn?.trim() || ord.provider_sn || `MANUAL-${Date.now()}`;
      await sb
        .from("nata_orders")
        .update({
          payment_status: "paid",
          paid_at: ord.paid_at ?? new Date().toISOString(),
          fulfillment_status: "succeeded",
          provider_sn: sn,
          completed_at: new Date().toISOString(),
          admin_note: data.note?.trim() || ord.admin_note,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ord.id);
      await auth.writeNataAuditLog({
        admin,
        action: "nata.order.mark_succeeded_manual",
        entityType: "nata_orders",
        entityId: String(ord.id),
        afterData: { sn, note: data.note },
      });
      return { ok: true as const, message: "Pesanan ditandai berhasil secara manual." };
    }

    if (data.action === "mark_refunded") {
      if (admin.role !== "owner") {
        return { ok: false as const, error: "Hanya Owner yang dapat menandai refund." };
      }
      await sb
        .from("nata_orders")
        .update({
          fulfillment_status: "refunded",
          profit_idr: 0,
          admin_note: data.note?.trim() || "Refund manual ke pembeli",
          updated_at: new Date().toISOString(),
        })
        .eq("id", ord.id);
      await auth.writeNataAuditLog({
        admin,
        action: "nata.order.mark_refunded",
        entityType: "nata_orders",
        entityId: String(ord.id),
        afterData: { note: data.note },
      });
      return { ok: true as const, message: "Status pesanan diperbarui menjadi Refunded." };
    }

    if (data.action === "cancel_order") {
      if (ord.payment_status === "paid") {
        return { ok: false as const, error: "Pesanan lunas tidak bisa dibatalkan langsung; gunakan Refund." };
      }
      await sb
        .from("nata_orders")
        .update({
          payment_status: "cancelled",
          admin_note: data.note?.trim() || "Dibatalkan admin",
          updated_at: new Date().toISOString(),
        })
        .eq("id", ord.id);
      return { ok: true as const, message: "Pesanan dibatalkan." };
    }

    await sb
      .from("nata_orders")
      .update({ admin_note: data.note?.trim() || null, updated_at: new Date().toISOString() })
      .eq("id", ord.id);
    return { ok: true as const, message: "Catatan internal tersimpan." };
  });

/* -------------------------------------------------------------------------- */
/* 4. KATALOG GAME & OVERRIDE HARGA SKU                                       */
/* -------------------------------------------------------------------------- */

export const listNataAdminCatalog = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./digiflazz.server"),
  ]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const, games: [] as any[], skus: [] as any[], overrides: [] as any[] };
  }

  const sb = supabaseAdmin as any;
  const [gamesRes, overridesRes, catalog] = await Promise.all([
    sb.from("nata_games").select("*").order("sort_order", { ascending: true }).order("name", { ascending: true }),
    sb.from("nata_sku_overrides").select("*"),
    dfz.loadNataResolvedCatalog(),
  ]);

  return {
    unauthenticated: false as const,
    sourceMode: catalog.sourceMode,
    games: gamesRes.data ?? [],
    overrides: overridesRes.data ?? [],
    skus: catalog.items.slice(0, 600),
  };
});

const gameUpsertSchema = z
  .object({
    id: z.string().uuid().optional(),
    slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/),
    name: z.string().trim().min(2).max(120),
    publisher: z.string().trim().max(100).default(""),
    category: z.enum(["game", "voucher", "pulsa", "data", "pln", "ewallet"]),
    digiflazzBrands: z.array(z.string().trim().min(1).max(80)).max(20),
    digiflazzCategories: z.array(z.string().trim().min(1).max(80)).max(10),
    coverUrl: z.string().trim().max(500).default(""),
    bannerUrl: z.string().trim().max(500).default(""),
    accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#38BDF8"),
    inputMode: z.enum([
      "user_id_only",
      "user_id_and_zone",
      "user_id_and_server",
      "phone_number",
      "pln_meter",
    ]),
    userIdLabel: z.string().trim().min(2).max(60),
    userIdPlaceholder: z.string().trim().max(80).default(""),
    zoneIdLabel: z.string().trim().max(60).default(""),
    zoneIdPlaceholder: z.string().trim().max(80).default(""),
    serverOptions: z
      .array(z.object({ label: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(60) }).strict())
      .max(20)
      .default([]),
    idGuide: z.string().trim().max(400).default(""),
    description: z.string().trim().max(500).default(""),
    isPopular: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(9999).default(100),
  })
  .strict();

export const upsertNataAdminGame = createServerFn({ method: "POST" })
  .validator((input: unknown) => gameUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }

    const sb = supabaseAdmin as any;
    const payload = {
      slug: data.slug,
      name: data.name,
      publisher: data.publisher,
      category: data.category,
      digiflazz_brands: data.digiflazzBrands.map((b) => b.toUpperCase()),
      digiflazz_categories: data.digiflazzCategories,
      cover_url: data.coverUrl,
      banner_url: data.bannerUrl,
      accent_hex: data.accentHex,
      input_mode: data.inputMode,
      user_id_label: data.userIdLabel,
      user_id_placeholder: data.userIdPlaceholder,
      zone_id_label: data.zoneIdLabel,
      zone_id_placeholder: data.zoneIdPlaceholder,
      server_options: data.serverOptions,
      id_guide: data.idGuide,
      description: data.description,
      is_popular: data.isPopular,
      is_active: data.isActive,
      sort_order: data.sortOrder,
      updated_at: new Date().toISOString(),
    };

    const res = data.id
      ? await sb.from("nata_games").update(payload).eq("id", data.id).select("id").single()
      : await sb.from("nata_games").upsert(payload, { onConflict: "slug" }).select("id").single();

    if (res.error) return { ok: false as const, error: "Gagal menyimpan data game (pastikan slug unik)." };
    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.game.upsert",
      entityType: "nata_games",
      entityId: String(res.data?.id ?? data.slug),
      afterData: { slug: data.slug, name: data.name, isActive: data.isActive },
    });
    return { ok: true as const };
  });

export const deleteNataAdminGame = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_games").delete().eq("id", data.id);
    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({ admin, action: "nata.game.delete", entityType: "nata_games", entityId: data.id });
    return { ok: true as const };
  });

export const upsertNataSkuOverride = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        buyerSkuCode: z.string().trim().min(1).max(80),
        gameSlug: z.string().trim().max(80).optional().or(z.literal("")),
        displayName: z.string().trim().max(140).optional().or(z.literal("")),
        subGroup: z.string().trim().max(80).optional().or(z.literal("")),
        sellingPriceIdr: z.number().int().positive().max(100_000_000).nullable().optional(),
        strikePriceIdr: z.number().int().positive().max(100_000_000).nullable().optional(),
        badgeText: z.string().trim().max(40).optional().or(z.literal("")),
        active: z.boolean().default(true),
        sortOrder: z.number().int().min(0).max(9999).default(100),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }

    const { error } = await (supabaseAdmin as any).from("nata_sku_overrides").upsert(
      {
        buyer_sku_code: data.buyerSkuCode,
        game_slug: data.gameSlug || null,
        display_name: data.displayName || null,
        sub_group: data.subGroup || null,
        selling_price_idr: data.sellingPriceIdr ?? null,
        strike_price_idr: data.strikePriceIdr ?? null,
        badge_text: data.badgeText || null,
        active: data.active,
        sort_order: data.sortOrder,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "buyer_sku_code" },
    );

    if (error) return { ok: false as const, error: "Gagal menyimpan override SKU." };
    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.sku.override",
      entityType: "nata_sku_overrides",
      entityId: data.buyerSkuCode,
      afterData: data,
    });
    return { ok: true as const };
  });

export const bulkRepriceNataSkus = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        brandFilter: z.string().trim().max(80).optional().default(""),
        marginMode: z.enum(["fixed", "percent"]),
        marginValue: z.number().min(0).max(5_000_000),
        roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }

    const catalog = await dfz.loadNataResolvedCatalog();
    const filterLower = data.brandFilter.toLowerCase();
    const targets = catalog.items.filter((s) =>
      filterLower ? s.brand.toLowerCase().includes(filterLower) : true,
    );
    if (targets.length === 0) {
      return { ok: false as const, error: "Tidak ada SKU yang cocok dengan filter brand tersebut." };
    }

    const nowIso = new Date().toISOString();
    const rows = targets.slice(0, 500).map((s) => {
      const base = s.cost_idr > 0 ? s.cost_idr : s.selling_price_idr;
      return {
        buyer_sku_code: s.buyer_sku_code,
        selling_price_idr: computeSellingPrice(base, data.marginMode, data.marginValue, data.roundTo),
        active: true,
        updated_at: nowIso,
      };
    });

    const { error } = await (supabaseAdmin as any)
      .from("nata_sku_overrides")
      .upsert(rows, { onConflict: "buyer_sku_code" });
    if (error) return { ok: false as const, error: "Gagal memperbarui harga massal." };

    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.sku.bulk_reprice",
      entityType: "nata_sku_overrides",
      afterData: { count: rows.length, ...data },
    });
    return { ok: true as const, updatedCount: rows.length };
  });

/* -------------------------------------------------------------------------- */
/* 5. BANNER, VOUCHER & FLASH SALE                                            */
/* -------------------------------------------------------------------------- */

export const listNataAdminPromos = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const, banners: [] as any[], vouchers: [] as any[], flashSales: [] as any[] };
  }

  const sb = supabaseAdmin as any;
  const [bRes, vRes, fRes] = await Promise.all([
    sb.from("nata_banners").select("*").order("sort_order", { ascending: true }),
    sb.from("nata_vouchers").select("*").order("created_at", { ascending: false }),
    sb.from("nata_flash_sales").select("*").order("created_at", { ascending: false }),
  ]);

  return {
    unauthenticated: false as const,
    banners: bRes.data ?? [],
    vouchers: vRes.data ?? [],
    flashSales: fRes.data ?? [],
  };
});

export const upsertNataBanner = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        title: z.string().trim().min(2).max(140),
        subtitle: z.string().trim().max(260).default(""),
        badge: z.string().trim().max(50).default(""),
        ctaLabel: z.string().trim().min(2).max(40).default("Top-Up Sekarang"),
        targetUrl: z.string().trim().min(1).max(200).default("/topup/mlbb"),
        imageUrl: z.string().trim().max(500).default(""),
        accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#E11D48"),
        isActive: z.boolean().default(true),
        sortOrder: z.number().int().min(0).max(999).default(10),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      title: data.title,
      subtitle: data.subtitle,
      badge: data.badge,
      cta_label: data.ctaLabel,
      target_url: data.targetUrl,
      image_url: data.imageUrl,
      accent_hex: data.accentHex,
      is_active: data.isActive,
      sort_order: data.sortOrder,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_banners").update(payload).eq("id", data.id)
      : await sb.from("nata_banners").insert(payload);
    if (res.error) return { ok: false as const, error: "Gagal menyimpan banner." };
    await auth.writeNataAuditLog({ admin, action: "nata.banner.upsert", entityType: "nata_banners", afterData: payload });
    return { ok: true as const };
  });

export const deleteNataBanner = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_banners").delete().eq("id", data.id);
    return { ok: true as const };
  });

export const upsertNataVoucher = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        code: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/),
        title: z.string().trim().max(100).default(""),
        discountType: z.enum(["fixed", "percent"]),
        discountValue: z.number().positive().max(10_000_000),
        maxDiscountIdr: z.number().int().min(0).max(10_000_000).default(0),
        minOrderIdr: z.number().int().min(0).max(100_000_000).default(0),
        quotaTotal: z.number().int().min(0).max(1_000_000).default(100),
        gameSlug: z.string().trim().max(80).optional().or(z.literal("")),
        endsAt: z.string().trim().optional().or(z.literal("")),
        isActive: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      code: data.code.toUpperCase(),
      title: data.title || data.code.toUpperCase(),
      discount_type: data.discountType,
      discount_value: data.discountValue,
      max_discount_idr: data.maxDiscountIdr,
      min_order_idr: data.minOrderIdr,
      quota_total: data.quotaTotal,
      game_slug: data.gameSlug || null,
      ends_at: data.endsAt ? new Date(data.endsAt).toISOString() : null,
      is_active: data.isActive,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_vouchers").update(payload).eq("id", data.id)
      : await sb.from("nata_vouchers").upsert(payload, { onConflict: "code" });
    if (res.error) return { ok: false as const, error: "Gagal menyimpan voucher (cek keunikan kode)." };
    await auth.writeNataAuditLog({ admin, action: "nata.voucher.upsert", entityType: "nata_vouchers", afterData: payload });
    return { ok: true as const };
  });

export const deleteNataVoucher = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_vouchers").delete().eq("id", data.id);
    return { ok: true as const };
  });

export const upsertNataFlashSale = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        buyerSkuCode: z.string().trim().min(1).max(80),
        gameSlug: z.string().trim().min(1).max(80),
        title: z.string().trim().min(2).max(120),
        promoPriceIdr: z.number().int().positive().max(100_000_000),
        originalPriceIdr: z.number().int().positive().max(100_000_000),
        quotaTotal: z.number().int().min(1).max(100_000).default(50),
        endsAt: z.string().trim().min(8),
        isActive: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      buyer_sku_code: data.buyerSkuCode,
      game_slug: data.gameSlug,
      title: data.title,
      promo_price_idr: data.promoPriceIdr,
      original_price_idr: data.originalPriceIdr,
      quota_total: data.quotaTotal,
      ends_at: new Date(data.endsAt).toISOString(),
      is_active: data.isActive,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_flash_sales").update(payload).eq("id", data.id)
      : await sb.from("nata_flash_sales").insert(payload);
    if (res.error) return { ok: false as const, error: "Gagal menyimpan Flash Sale." };
    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({ admin, action: "nata.flash_sale.upsert", entityType: "nata_flash_sales", afterData: payload });
    return { ok: true as const };
  });

export const deleteNataFlashSale = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_flash_sales").delete().eq("id", data.id);
    dfz.clearNataCatalogCache();
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 5B. EXPLORE: ARTIKEL, TURNAMEN & LIVESCORE                                 */
/* -------------------------------------------------------------------------- */

export const listNataAdminExplore = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return {
      unauthenticated: true as const,
      articles: [] as any[],
      tournaments: [] as any[],
      livescores: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [aRes, tRes, lRes] = await Promise.all([
    sb.from("nata_articles").select("*").order("sort_order", { ascending: true }),
    sb.from("nata_tournaments").select("*").order("sort_order", { ascending: true }),
    sb.from("nata_livescores").select("*").order("sort_order", { ascending: true }),
  ]);
  return {
    unauthenticated: false as const,
    articles: aRes.data ?? [],
    tournaments: tRes.data ?? [],
    livescores: lRes.data ?? [],
  };
});

export const upsertNataArticle = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        slug: z.string().trim().min(3).max(90).regex(/^[a-z0-9-]+$/),
        title: z.string().trim().min(4).max(160),
        excerpt: z.string().trim().max(300).default(""),
        content: z.string().trim().min(10).max(8000),
        category: z.string().trim().min(2).max(40).default("Panduan"),
        gameName: z.string().trim().min(2).max(60).default("Gaming"),
        coverUrl: z.string().trim().max(500).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      slug: data.slug,
      title: data.title,
      excerpt: data.excerpt,
      content: data.content,
      category: data.category,
      game_name: data.gameName,
      cover_url: data.coverUrl,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_articles").update(payload).eq("id", data.id)
      : await sb.from("nata_articles").upsert(payload, { onConflict: "slug" });
    if (res.error) return { ok: false as const, error: "Gagal menyimpan artikel (cek keunikan slug)." };
    await auth.writeNataAuditLog({ admin, action: "nata.article.upsert", entityType: "nata_articles", afterData: { slug: data.slug } });
    return { ok: true as const };
  });

export const deleteNataArticle = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_articles").delete().eq("id", data.id);
    return { ok: true as const };
  });

export const upsertNataTournament = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        slug: z.string().trim().min(3).max(90).regex(/^[a-z0-9-]+$/),
        title: z.string().trim().min(3).max(120),
        gameName: z.string().trim().min(2).max(80),
        gameSlug: z.string().trim().min(2).max(80).default("mlbb"),
        prizePool: z.string().trim().max(100).default("Diamond & Voucher"),
        maxTeams: z.number().int().min(2).max(512).default(16),
        scheduleLabel: z.string().trim().max(100).default("Segera diumumkan"),
        status: z.enum(["open", "ongoing", "closed"]).default("open"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      slug: data.slug,
      title: data.title,
      game_name: data.gameName,
      game_slug: data.gameSlug,
      prize_pool: data.prizePool,
      max_teams: data.maxTeams,
      schedule_label: data.scheduleLabel,
      status: data.status,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_tournaments").update(payload).eq("id", data.id)
      : await sb.from("nata_tournaments").upsert(payload, { onConflict: "slug" });
    if (res.error) return { ok: false as const, error: "Gagal menyimpan turnamen." };
    await auth.writeNataAuditLog({ admin, action: "nata.tournament.upsert", entityType: "nata_tournaments", afterData: { slug: data.slug } });
    return { ok: true as const };
  });

export const deleteNataTournament = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_tournaments").delete().eq("id", data.id);
    return { ok: true as const };
  });

export const upsertNataLivescore = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        leagueName: z.string().trim().min(2).max(80),
        gameName: z.string().trim().min(2).max(40),
        teamA: z.string().trim().min(2).max(60),
        teamB: z.string().trim().min(2).max(60),
        scoreA: z.number().int().min(0).max(99),
        scoreB: z.number().int().min(0).max(99),
        status: z.enum(["live", "upcoming", "finished"]),
        matchTimeLabel: z.string().trim().max(80),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    const sb = supabaseAdmin as any;
    const payload = {
      league_name: data.leagueName,
      game_name: data.gameName,
      team_a: data.teamA,
      team_b: data.teamB,
      score_a: data.scoreA,
      score_b: data.scoreB,
      status: data.status,
      match_time_label: data.matchTimeLabel,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await sb.from("nata_livescores").update(payload).eq("id", data.id)
      : await sb.from("nata_livescores").insert(payload);
    if (res.error) return { ok: false as const, error: "Gagal menyimpan skor pertandingan." };
    await auth.writeNataAuditLog({ admin, action: "nata.livescore.upsert", entityType: "nata_livescores", afterData: payload });
    return { ok: true as const };
  });

export const deleteNataLivescore = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    await (supabaseAdmin as any).from("nata_livescores").delete().eq("id", data.id);
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 6. PENGATURAN QRIS KHUSUS TEMAN (SHOPEEPAY MUTASI PORT 3046)               */
/* -------------------------------------------------------------------------- */

export const getNataPaymentAdminStatus = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, qris] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./qris.server"),
  ]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const };
  }

  const sb = supabaseAdmin as any;
  const [cfg, resCount, recentRes] = await Promise.all([
    qris.loadNataQrisConfig(),
    sb
      .from("nata_qris_reservations")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString()),
    sb
      .from("nata_qris_reservations")
      .select("id, order_id, base_amount, unique_code, payable_amount, status, issuer, matched_at, created_at")
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  return {
    unauthenticated: false as const,
    ready: qris.isNataQrisReady(cfg),
    enabled: cfg?.enabled ?? false,
    merchantLabel: cfg?.merchantLabel ?? "NataGamestore QRIS",
    baseUrl: cfg?.baseUrl ?? qris.NATA_SHOPEEPAY_DEFAULT_BASE_URL,
    hasApiKey: Boolean(cfg?.apiKey),
    apiKeyPreview: cfg?.apiKey ? qris.maskSecretPreview(cfg.apiKey) : null,
    hasStaticQris: Boolean(cfg?.staticQris),
    staticQrisPreview: cfg?.staticQris ? qris.maskSecretPreview(cfg.staticQris) : null,
    minAmountIdr: cfg?.minAmountIdr ?? 1000,
    maxAmountIdr: cfg?.maxAmountIdr ?? 500_000,
    expiryMinutes: cfg?.expiryMinutes ?? 15,
    adminFeeFlatIdr: cfg?.adminFeeFlatIdr ?? 0,
    adminFeePercent: cfg?.adminFeePercent ?? 0,
    lastTokenCheckAt: cfg?.lastTokenCheckAt ?? null,
    lastTokenValid: cfg?.lastTokenValid ?? null,
    lastTokenMessage: cfg?.lastTokenMessage ?? null,
    activeReservations: Number(resCount.count ?? 0),
    recentReservations: recentRes.data ?? [],
  };
});

export const saveNataPaymentConfig = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        merchantLabel: z.string().trim().min(2).max(80),
        baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
        apiKey: z.string().trim().max(300).optional().or(z.literal("")),
        staticQris: z.string().trim().max(1024).optional().or(z.literal("")),
        minAmountIdr: z.number().int().min(500).max(100_000),
        maxAmountIdr: z.number().int().min(10_000).max(10_000_000),
        expiryMinutes: z.number().int().min(5).max(30),
        adminFeeFlatIdr: z.number().int().min(0).max(50_000),
        adminFeePercent: z.number().min(0).max(10),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { encryptSecret, encryptionReady }, auth, qris] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("../crypto.server"),
      import("./auth.server"),
      import("./qris.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner NataGamestore yang dapat mengubah konfigurasi QRIS." };
    }

    const baseUrl = qris.normalizeShopeepayQrisBaseUrl(
      data.baseUrl || qris.NATA_SHOPEEPAY_DEFAULT_BASE_URL,
    );
    if (!baseUrl) {
      return {
        ok: false as const,
        error: "URL sidecar wajib loopback `http://127.0.0.1:<port>` (default 3046) atau HTTPS publik.",
      };
    }

    if (data.staticQris && !qris.isValidStaticQrisString(data.staticQris)) {
      return {
        ok: false as const,
        error: "String QRIS statis tidak valid (wajib standar EMVCo berawalan 000201 dengan CRC16 sah).",
      };
    }

    if ((data.apiKey || data.staticQris) && !encryptionReady()) {
      return { ok: false as const, error: "Kunci enkripsi server belum siap." };
    }

    const existing = await qris.loadNataQrisConfig();
    const updateObj: Record<string, unknown> = {
      enabled: data.enabled,
      merchant_label: data.merchantLabel,
      sidecar_base_url: baseUrl,
      min_amount_idr: data.minAmountIdr,
      max_amount_idr: data.maxAmountIdr,
      expiry_minutes: data.expiryMinutes,
      admin_fee_flat_idr: data.adminFeeFlatIdr,
      admin_fee_percent: data.adminFeePercent,
      updated_at: new Date().toISOString(),
    };

    if (data.apiKey) {
      if (data.apiKey.length < 8) {
        return { ok: false as const, error: "API Key sidecar minimal 8 karakter." };
      }
      updateObj.api_key_enc = encryptSecret(data.apiKey);
    }
    if (data.staticQris) {
      updateObj.static_qris_enc = encryptSecret(data.staticQris);
    }

    if (data.enabled) {
      if (!data.apiKey && !existing?.apiKey) {
        return { ok: false as const, error: "API Key sidecar wajib diisi sebelum mengaktifkan QRIS." };
      }
      if (!data.staticQris && !existing?.staticQris) {
        return { ok: false as const, error: "String QRIS statis milik akun teman wajib diisi terlebih dahulu." };
      }
    }

    const { error } = await (supabaseAdmin as any)
      .from("nata_payment_configs")
      .update(updateObj)
      .eq("singleton", true);

    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan QRIS NataGamestore." };

    qris.clearNataQrisConfigCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.payment.config_update",
      entityType: "nata_payment_configs",
      afterData: {
        enabled: data.enabled,
        merchantLabel: data.merchantLabel,
        baseUrl,
        rotatedApiKey: Boolean(data.apiKey),
        rotatedStaticQris: Boolean(data.staticQris),
      },
    });
    return { ok: true as const };
  });

export const checkNataQrisTokenAction = createServerFn({ method: "POST" }).handler(async () => {
  const [auth, qris] = await Promise.all([import("./auth.server"), import("./qris.server")]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { ok: false as const, error: "Sesi admin berakhir." };
  }
  const cfg = await qris.loadNataQrisConfig();
  if (!cfg || !cfg.apiKey) {
    return { ok: false as const, error: "Simpan API Key sidecar terlebih dahulu sebelum mengecek token." };
  }
  const res = await qris.checkNataSidecarTokenStatus(cfg);
  if (!res.ok) return { ok: false as const, error: res.message };
  return { ok: true as const, valid: res.valid, message: res.message, latencyMs: res.latencyMs };
});

export const updateNataQrisTokenAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().trim().min(16).max(4096) }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, qris] = await Promise.all([import("./auth.server"), import("./qris.server")]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner yang dapat memperbarui token Shopee Partner." };
    }
    const cfg = await qris.loadNataQrisConfig();
    if (!cfg || !cfg.apiKey) {
      return { ok: false as const, error: "Konfigurasi API Key sidecar belum lengkap." };
    }
    const res = await qris.updateNataSidecarToken(cfg, data.token);
    if (!res.ok) return { ok: false as const, error: res.message };
    await auth.writeNataAuditLog({
      admin,
      action: "nata.payment.token_updated",
      entityType: "nata_payment_configs",
    });
    const verified = await qris.checkNataSidecarTokenStatus(cfg);
    return { ok: true as const, message: res.message, valid: verified.ok ? verified.valid : undefined };
  });

/* -------------------------------------------------------------------------- */
/* 7. DIGIFLAZZ DUAL-MODE & ANTI-BONCOS                                       */
/* -------------------------------------------------------------------------- */

export const getNataDigiflazzAdminState = createServerFn({ method: "GET" }).handler(async () => {
  const [auth, dfz] = await Promise.all([import("./auth.server"), import("./digiflazz.server")]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const };
  }
  const [cfg, catalog] = await Promise.all([
    dfz.loadNataDigiflazzConfig(),
    dfz.loadNataResolvedCatalog(),
  ]);
  return {
    unauthenticated: false as const,
    config: cfg,
    activeDepositIdr: catalog.depositIdr,
    depositBlocked: catalog.depositBlocked,
    serviceActive: catalog.serviceActive,
    skuCount: catalog.items.length,
  };
});

export const saveNataDigiflazzConfig = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        sourceMode: z.enum(["shared_ebrystore", "dedicated_nata"]),
        enabled: z.boolean(),
        paused: z.boolean(),
        mode: z.enum(["sandbox", "production"]),
        username: z.string().trim().max(120).optional().or(z.literal("")),
        devKey: z.string().trim().max(256).optional().or(z.literal("")),
        prodKey: z.string().trim().max(256).optional().or(z.literal("")),
        webhookSecret: z.string().trim().max(256).optional().or(z.literal("")),
        defaultMarginMode: z.enum(["fixed", "percent"]),
        defaultMarginValue: z.number().min(0).max(5_000_000),
        defaultRoundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
        costBufferPercent: z.number().min(0).max(50),
        enforceDepositGuard: z.boolean(),
        depositAlertThresholdIdr: z.number().int().min(0).max(100_000_000),
        depositCriticalFloorIdr: z.number().int().min(0).max(100_000_000),
        enforcePriceSpikeGuard: z.boolean(),
        priceSpikeThresholdPercent: z.number().min(1).max(200),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { encryptSecret, encryptionReady }, auth, dfz] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("../crypto.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner yang dapat mengubah konfigurasi Digiflazz." };
    }

    const updateObj: Record<string, unknown> = {
      source_mode: data.sourceMode,
      enabled: data.enabled,
      paused: data.paused,
      mode: data.mode,
      default_margin_mode: data.defaultMarginMode,
      default_margin_value: data.defaultMarginValue,
      default_round_to: data.defaultRoundTo,
      cost_buffer_percent: data.costBufferPercent,
      enforce_deposit_guard: data.enforceDepositGuard,
      deposit_alert_threshold_idr: data.depositAlertThresholdIdr,
      deposit_critical_floor_idr: data.depositCriticalFloorIdr,
      enforce_price_spike_guard: data.enforcePriceSpikeGuard,
      price_spike_threshold_percent: data.priceSpikeThresholdPercent,
      updated_at: new Date().toISOString(),
    };

    if (data.username) updateObj.username = data.username;
    if (data.devKey) {
      if (!encryptionReady()) return { ok: false as const, error: "Kunci enkripsi server belum siap." };
      updateObj.dev_key_enc = encryptSecret(data.devKey);
    }
    if (data.prodKey) {
      if (!encryptionReady()) return { ok: false as const, error: "Kunci enkripsi server belum siap." };
      updateObj.prod_key_enc = encryptSecret(data.prodKey);
    }
    if (data.webhookSecret) {
      if (!encryptionReady()) return { ok: false as const, error: "Kunci enkripsi server belum siap." };
      updateObj.webhook_secret_enc = encryptSecret(data.webhookSecret);
    }

    const { error } = await (supabaseAdmin as any)
      .from("nata_digiflazz_config")
      .update(updateObj)
      .eq("singleton", true);

    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan Digiflazz." };
    dfz.clearNataCatalogCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.digiflazz.config_update",
      entityType: "nata_digiflazz_config",
      afterData: { sourceMode: data.sourceMode, enabled: data.enabled, paused: data.paused },
    });
    return { ok: true as const };
  });

export const triggerNataDigiflazzAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ action: z.enum(["check_balance", "sync_catalog"]) }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, dfz] = await Promise.all([import("./auth.server"), import("./digiflazz.server")]);
    let admin;
    try {
      admin = await auth.requireNataAdmin();
    } catch {
      return { ok: false as const, error: "Sesi admin berakhir." };
    }
    if (data.action === "check_balance") {
      return dfz.checkNataDigiflazzBalanceNow();
    }
    const res = await dfz.syncNataDigiflazzCatalogNow();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.digiflazz.sync_catalog",
      entityType: "nata_digiflazz_config",
      afterData: res,
    });
    return res;
  });

/* -------------------------------------------------------------------------- */
/* 8. PENGATURAN BRAND LENGKAP NATAGAMESTORE                                  */
/* -------------------------------------------------------------------------- */

export const getNataAdminBrandSettings = createServerFn({ method: "GET" }).handler(async () => {
  const [auth, brandMod] = await Promise.all([import("./auth.server"), import("./brand.server")]);
  try {
    await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const };
  }
  const brand = await brandMod.loadNataBrandSettingsServer();
  return { unauthenticated: false as const, brand };
});

export const saveNataAdminBrandSettings = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        brand_name: z.string().trim().min(2).max(80),
        tagline: z.string().trim().max(180),
        domain: z.string().trim().min(3).max(120),
        logo_url: z.string().trim().max(500),
        logo_dark_url: z.string().trim().max(500),
        favicon_url: z.string().trim().max(500),
        accent_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        secondary_accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        announcement_text: z.string().trim().max(240),
        announcement_active: z.boolean(),
        whatsapp_cs: z.string().trim().max(32),
        instagram_url: z.string().trim().max(300),
        tiktok_url: z.string().trim().max(300),
        discord_url: z.string().trim().max(300),
        support_email: z.string().trim().max(120),
        operational_hours: z.string().trim().max(140),
        seo_title: z.string().trim().min(5).max(160),
        seo_description: z.string().trim().max(320),
        seo_keywords: z.string().trim().max(360),
        seo_og_image_url: z.string().trim().max(500),
        terms_markdown: z.string().trim().max(8000),
        privacy_markdown: z.string().trim().max(8000),
        maintenance_mode: z.boolean(),
        maintenance_message: z.string().trim().max(300),
        show_ppob_categories: z.boolean(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, brandMod] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./brand.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner yang dapat mengubah pengaturan brand." };
    }

    const { error } = await (supabaseAdmin as any)
      .from("nata_brand_settings")
      .update({ ...data, updated_at: new Date().toISOString() })
      .eq("singleton", true);

    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan brand." };
    brandMod.clearNataBrandCache();
    await auth.writeNataAuditLog({
      admin,
      action: "nata.brand.update",
      entityType: "nata_brand_settings",
      afterData: { brand_name: data.brand_name, domain: data.domain, maintenance_mode: data.maintenance_mode },
    });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 9. TIM ADMIN & AUDIT LOG                                                   */
/* -------------------------------------------------------------------------- */

export const listNataAdminTeamAndAudit = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  let admin;
  try {
    admin = await auth.requireNataAdmin();
  } catch {
    return { unauthenticated: true as const, members: [] as any[], auditLogs: [] as any[] };
  }

  const sb = supabaseAdmin as any;
  let membersRes = await sb
    .from("nata_admins")
    .select("id, email, full_name, role, is_active, permissions_json, last_login_at, created_at")
    .order("created_at", { ascending: true });
  if (membersRes.error && String(membersRes.error.message || "").includes("permissions_json")) {
    membersRes = await sb
      .from("nata_admins")
      .select("id, email, full_name, role, is_active, last_login_at, created_at")
      .order("created_at", { ascending: true });
  }
  const logsRes = await sb
    .from("nata_audit_logs")
    .select("id, admin_email, action, entity_type, entity_id, ip_address, created_at")
    .order("created_at", { ascending: false })
    .limit(80);

  return {
    unauthenticated: false as const,
    currentRole: admin.role,
    members: membersRes.data ?? [],
    auditLogs: logsRes.data ?? [],
  };
});

export const createNataAdminMember = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        email: z.string().trim().email().max(120),
        fullName: z.string().trim().min(2).max(100),
        role: z.enum(["owner", "operator"]),
        password: z.string().min(10, "Kata sandi minimal 10 karakter.").max(128),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner yang dapat menambah anggota tim." };
    }

    const { error } = await (supabaseAdmin as any).from("nata_admins").insert({
      email: data.email.toLowerCase(),
      full_name: data.fullName,
      role: data.role,
      password_hash: auth.hashNataPassword(data.password),
      is_active: true,
    });

    if (error) return { ok: false as const, error: "Email sudah terdaftar atau gagal menambah admin." };
    await auth.writeNataAuditLog({
      admin,
      action: "nata.team.create",
      entityType: "nata_admins",
      afterData: { email: data.email.toLowerCase(), role: data.role },
    });
    return { ok: true as const };
  });

export const manageNataAdminMember = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        memberId: z.string().uuid(),
        action: z.enum(["toggle_active", "reset_password"]),
        isActive: z.boolean().optional(),
        newPassword: z.string().min(10).max(128).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    let admin;
    try {
      admin = await auth.requireNataAdmin("owner");
    } catch {
      return { ok: false as const, error: "Hanya Owner yang dapat mengubah anggota tim." };
    }

    const sb = supabaseAdmin as any;
    if (data.action === "toggle_active") {
      if (data.memberId === admin.id && data.isActive === false) {
        return { ok: false as const, error: "Anda tidak dapat menonaktifkan akun sendiri." };
      }
      await sb
        .from("nata_admins")
        .update({ is_active: Boolean(data.isActive), updated_at: new Date().toISOString() })
        .eq("id", data.memberId);
      if (!data.isActive) {
        await sb
          .from("nata_admin_sessions")
          .update({ revoked_at: new Date().toISOString() })
          .eq("admin_id", data.memberId);
      }
      await auth.writeNataAuditLog({
        admin,
        action: "nata.team.toggle_active",
        entityType: "nata_admins",
        entityId: data.memberId,
        afterData: { isActive: Boolean(data.isActive) },
      });
      return { ok: true as const };
    }

    if (!data.newPassword) {
      return { ok: false as const, error: "Kata sandi baru minimal 10 karakter." };
    }
    await sb
      .from("nata_admins")
      .update({
        password_hash: auth.hashNataPassword(data.newPassword),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.memberId);
    await sb
      .from("nata_admin_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("admin_id", data.memberId);
    await auth.writeNataAuditLog({
      admin,
      action: "nata.team.reset_password",
      entityType: "nata_admins",
      entityId: data.memberId,
    });
    return { ok: true as const };
  });
