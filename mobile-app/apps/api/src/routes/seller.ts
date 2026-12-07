import { Hono } from "hono";
import {
  ingestStockCodesSchema,
  requestWithdrawalSchema,
  saveBankAccountSchema,
  updateSellerStoreSchema,
  uuidSchema,
  type SellerOverviewDTO,
  type WithdrawalPolicyDTO,
} from "@ebrystore/shared";
import {
  rateLimit,
  requireActiveStore,
  requireAuth,
  type ApiAppEnv,
} from "../middleware/auth.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";

export function sellerRoutes() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAuth());

  /** Ringkasan Dashboard Seller: Vault Saldo + 3 Metrik + Antrean Kerja. */
  app.get("/overview", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;

    const [storeRes, financesRes, ratingRes, invRes, ordersRes, unreadRes, prodCountRes] =
      await Promise.all([
        sb
          .from("stores")
          .select("id, name, slug, status, logo_url, reseller_enabled")
          .eq("id", storeId)
          .single(),
        sb.rpc("get_store_finances", { _store_id: storeId }),
        sb.rpc("store_rating_summary", { _store_id: storeId }),
        sb.rpc("get_my_inventory_summary"),
        sb.rpc("list_my_store_orders", { _filter: "all" }),
        sb.rpc("unread_inquiry_counts"),
        sb
          .from("digital_products")
          .select("id, status")
          .eq("store_id", storeId)
          .is("deleted_at", null),
      ]);

    const fin = (financesRes.data ?? {}) as Record<string, unknown>;
    // Invariant baseline P0: baca key 'available' (fallback 'available_balance', default 0, dilarang NULL).
    const availableBalance = Math.max(0, Number(fin.available ?? fin.available_balance ?? 0) || 0);
    const heldBalance = Math.max(0, Number(fin.held ?? fin.held_balance ?? 0) || 0);
    const refundedTotal = Math.max(0, Number(fin.refunded ?? fin.refunded_total ?? 0) || 0);
    const releasedRevenue = Math.max(0, Number(fin.released ?? fin.total_released ?? availableBalance) || 0);

    const inv = (invRes.data ?? {}) as Record<string, unknown>;
    const rating = (ratingRes.data ?? {}) as Record<string, unknown>;
    const products = (prodCountRes.data ?? []) as Array<{ id: string; status: string }>;
    const activeProducts = products.filter((p) => p.status === "published").length;

    const orders = Array.isArray(ordersRes.data) ? (ordersRes.data as any[]) : [];
    const needDelivery = orders.filter((o) => o.status === "paid" || o.status === "in_progress").length;
    const awaitingReceipt = orders.filter((o) => o.status === "waiting_customer_review").length;
    const refundActive = orders.filter(
      (o) => o.status === "refund_requested" || o.status === "refund_processing",
    ).length;

    const unreadChats = Array.isArray(unreadRes.data)
      ? (unreadRes.data as Array<{ unread: number }>).filter((r) => Number(r.unread) > 0).length
      : 0;

    const dto: SellerOverviewDTO = {
      store: {
        id: String(storeRes.data?.id ?? storeId),
        name: String(storeRes.data?.name ?? "Toko Saya"),
        slug: String(storeRes.data?.slug ?? ""),
        status: String(storeRes.data?.status ?? "active"),
        logoUrl: (storeRes.data?.logo_url as string | null) ?? null,
        resellerEnabled: Boolean(storeRes.data?.reseller_enabled),
      },
      vault: {
        availableBalance,
        heldBalance,
        refundedTotal,
        releasedRevenue,
        soldCount: orders.filter((o) => o.status === "completed").length,
      },
      catalog: {
        activeProducts,
        totalProducts: products.length,
        outOfStock: Number(inv.out_of_stock ?? 0),
        lowStock: Number(inv.low_stock ?? 0),
      },
      reputation: {
        averageRating: Number(rating.average_rating ?? rating.avg_rating ?? 0),
        reviewCount: Number(rating.review_count ?? rating.total_reviews ?? 0),
      },
      queue: {
        needDelivery,
        activeServiceOrders: 0,
        unreadChats,
        lowStockAlerts: Number(inv.out_of_stock ?? 0) + Number(inv.low_stock ?? 0),
        refundActive,
        awaitingReceipt,
      },
      trend: [],
    };

    return ok(c, dto);
  });

  app.get("/products", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("digital_products")
      .select(
        "id, slug, name, price, discount_price, status, delivery_mode, available_stock, thumbnail_url, reseller_catalog_id, updated_at",
      )
      .eq("store_id", storeId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(60);

    if (error) return fail(c, "SELLER_PRODUCTS_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((p) => ({
        ...p,
        stock_count: p.available_stock != null ? Number(p.available_stock) : null,
      })),
    );
  });

  /**
   * Restock kode stok seller:
   * Menegakkan invariant baseline: toko wajib aktif + bukan produk reseller (`reseller_catalog_id IS NULL`)
   * + memakai RPC `seller_ingest_stock_codes` agar status produk `approved` tidak turun.
   */
  app.post(
    "/products/:id/stock-codes",
    requireActiveStore(),
    rateLimit("seller.stock", 15, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, ingestStockCodesSchema);
      if (!body.ok) return body.response;

      const sb = c.get("sb");
      const storeId = c.get("activeStoreId")!;

      const { data: prod } = await sb
        .from("digital_products")
        .select("id, store_id, delivery_mode, reseller_catalog_id")
        .eq("id", id)
        .eq("store_id", storeId)
        .maybeSingle();

      if (!prod) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      if (prod.reseller_catalog_id != null) {
        return fail(
          c,
          "RESELLER_PRODUCT_LOCKED",
          "Stok produk reseller otomatis dikelola langsung oleh sistem.",
          403,
        );
      }

      const { data: res, error } = await sb.rpc("seller_ingest_stock_codes", {
        _product_id: id,
        _codes: body.data.codes,
      });

      if (error) return fail(c, "STOCK_INGEST_FAILED", error.message, 400);
      return ok(c, res);
    },
  );

  app.get("/orders", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const filter = c.req.query("filter") ?? "all";
    const { data, error } = await sb.rpc("list_my_store_orders", { _filter: filter });
    if (error) return fail(c, "SELLER_ORDERS_FAILED", error.message, 500);
    return ok(c, data ?? []);
  });

  app.get("/service-orders", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("marketplace_service_orders")
      .select(
        "order_id, work_state, due_at, created_at, orders(order_number, status, total), marketplace_services(name)",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) return fail(c, "SELLER_SERVICE_ORDERS_FAILED", error.message, 500);
    return ok(
      c,
      ((data ?? []) as any[]).map((row) => ({
        id: String(row.order_id),
        order_number: String(row.orders?.order_number ?? ""),
        status: String(row.work_state ?? row.orders?.status ?? ""),
        total_amount: Number(row.orders?.total ?? 0),
        due_at: row.due_at ?? null,
        created_at: String(row.created_at),
        service_name: String(row.marketplace_services?.name ?? "Layanan Jasa"),
      })),
    );
  });

  app.get("/withdrawals/policy", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const [policyRes, financesRes] = await Promise.all([
      sb.rpc("get_my_withdrawal_policy"),
      sb.rpc("get_store_finances", { _store_id: storeId }),
    ]);

    if (policyRes.error) return fail(c, "POLICY_LOAD_FAILED", policyRes.error.message, 500);
    const p = (policyRes.data ?? {}) as Record<string, unknown>;
    const f = (financesRes.data ?? {}) as Record<string, unknown>;

    const dto: WithdrawalPolicyDTO = {
      minAmount: Number(p.min_amount ?? 50_000),
      feePercent: Number(p.fee_percent ?? 0),
      feeFlatAmount: Number(p.fee_flat_amount ?? 0),
      availableBalance: Math.max(0, Number(f.available ?? f.available_balance ?? 0) || 0),
      bankAccount: p.bank_name
        ? {
            bankName: String(p.bank_name),
            accountMasked: String(p.bank_account_masked ?? ""),
            accountHolderName: String(p.account_holder_name ?? ""),
          }
        : null,
    };
    return ok(c, dto);
  });

  app.get("/withdrawals", requireActiveStore(), async (c) => {
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { data, error } = await sb
      .from("withdrawals")
      .select(
        "id, withdrawal_number, gross_amount, fee_amount, net_amount, status, bank_name, bank_account_number, decision_note, created_at, completed_at",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return fail(c, "WITHDRAWALS_LOAD_FAILED", error.message, 500);
    return ok(
      c,
      (data ?? []).map((w: any) => ({
        id: String(w.id),
        withdrawalNumber: String(w.withdrawal_number),
        grossAmount: Number(w.gross_amount),
        feeAmount: Number(w.fee_amount),
        netAmount: Number(w.net_amount),
        status: String(w.status),
        bankName: String(w.bank_name),
        bankAccountMasked: "****" + String(w.bank_account_number ?? "").replace(/[ -]/g, "").slice(-4),
        decisionNote: w.decision_note ?? null,
        createdAt: String(w.created_at),
        completedAt: w.completed_at ?? null,
      })),
    );
  });

  app.post(
    "/withdrawals/bank",
    requireActiveStore(),
    rateLimit("seller.payout", 10, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, saveBankAccountSchema);
      if (!body.ok) return body.response;
      const sb = c.get("sb");
      const { data, error } = await sb.rpc("save_seller_bank_account", {
        _bank_name: body.data.bankName,
        _account_number: body.data.accountNumber,
        _account_holder_name: body.data.accountHolderName,
      });
      if (error) return fail(c, "BANK_SAVE_FAILED", error.message, 400);
      return ok(c, data);
    },
  );

  /** Fail-closed withdrawal melalui RPC produksi `request_withdrawal`. */
  app.post(
    "/withdrawals",
    requireActiveStore(),
    rateLimit("seller.payout", 5, 60_000),
    async (c) => {
      const body = await parseJsonBody(c, requestWithdrawalSchema);
      if (!body.ok) return body.response;
      const sb = c.get("sb");
      const { data, error } = await sb.rpc("request_withdrawal", {
        _gross_amount: body.data.grossAmount,
        _idempotency_key: body.data.idempotencyKey,
      });
      if (error) return fail(c, "WITHDRAWAL_FAILED", error.message, 400);
      return ok(c, data, undefined, 201);
    },
  );

  app.post(
    "/withdrawals/:id/cancel",
    requireActiveStore(),
    rateLimit("seller.payout", 10, 60_000),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const sb = c.get("sb");
      const { error } = await sb.rpc("cancel_own_withdrawal", { _withdrawal_id: id });
      if (error) return fail(c, "WITHDRAWAL_CANCEL_FAILED", error.message, 400);
      return ok(c, { cancelled: true });
    },
  );

  app.patch("/store", requireActiveStore(), rateLimit("seller.store", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, updateSellerStoreSchema);
    if (!body.ok) return body.response;
    const sb = c.get("sb");
    const storeId = c.get("activeStoreId")!;
    const { error } = await sb
      .from("stores")
      .update({
        name: body.data.name,
        ...(body.data.description !== undefined ? { description: body.data.description } : {}),
      })
      .eq("id", storeId);

    if (error) return fail(c, "STORE_UPDATE_FAILED", error.message, 400);
    return ok(c, { updated: true });
  });

  return app;
}
