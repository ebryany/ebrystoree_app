import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkResellerPrice,
  computeAutoResellerPricing,
  computeSellerAutoPrice,
  parseIdr,
  RESELLER_MAX_PRICE,
  sanitizeResellerName,
  suggestResellerPrice,
} from "../reseller-pricing";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("reseller-pricing helpers", () => {
  it("validates price bounds, profit, and margin percent", () => {
    expect(checkResellerPrice(0, 15000)).toEqual({
      valid: false,
      profit: -15000,
      marginPercent: 0,
      reason: "empty",
    });
    expect(checkResellerPrice(-5000, 15000)).toEqual({
      valid: false,
      profit: -20000,
      marginPercent: 0,
      reason: "empty",
    });
    expect(checkResellerPrice(Number.NaN, 15000)).toMatchObject({
      valid: false,
      reason: "empty",
    });
    expect(checkResellerPrice(RESELLER_MAX_PRICE + 1, 15000)).toMatchObject({
      valid: false,
      reason: "too_high",
    });
    expect(checkResellerPrice(14999, 15000)).toEqual({
      valid: false,
      profit: -1,
      marginPercent: 0,
      reason: "below_cost",
    });
    expect(checkResellerPrice(16000, 15000, 18000)).toEqual({
      valid: false,
      profit: 1000,
      marginPercent: 6.3,
      reason: "below_minimum",
    });
    expect(checkResellerPrice(15000, 15000)).toEqual({
      valid: true,
      profit: 0,
      marginPercent: 0,
    });
    expect(checkResellerPrice(25000, 15000, 20000)).toEqual({
      valid: true,
      profit: 10000,
      marginPercent: 40,
    });
    expect(checkResellerPrice(25000.9, 15000)).toEqual({
      valid: true,
      profit: 10000,
      marginPercent: 40,
    });
  });

  it("suggests reseller prices rounded up to Rp500 and respecting minimums", () => {
    expect(suggestResellerPrice(10000)).toBe(12000);
    expect(suggestResellerPrice(12300)).toBe(15000);
    expect(suggestResellerPrice(10000, 15000)).toBe(15000);
    expect(suggestResellerPrice(20000, 15000)).toBe(24000);
    expect(suggestResellerPrice(0, null)).toBe(0);
  });

  it("computes seller auto-add prices with percent/fixed markup, rounding, and minimum floor", () => {
    expect(
      computeSellerAutoPrice(20000, null, { mode: "percent", value: 20, roundTo: 500 }),
    ).toEqual({
      price: 24000,
      profit: 4000,
      marginPercent: 16.7,
      flooredByMinimum: false,
    });

    expect(
      computeSellerAutoPrice(20000, 26000, { mode: "percent", value: 10, roundTo: 500 }),
    ).toEqual({
      price: 26000,
      profit: 6000,
      marginPercent: 23.1,
      flooredByMinimum: true,
    });

    expect(
      computeSellerAutoPrice(15300, null, { mode: "fixed", value: 3000, roundTo: 1000 }),
    ).toEqual({
      price: 19000,
      profit: 3700,
      marginPercent: 19.5,
      flooredByMinimum: false,
    });

    expect(
      computeSellerAutoPrice(15300, null, { mode: "fixed", value: 3000, roundTo: 1 }),
    ).toEqual({
      price: 18300,
      profit: 3000,
      marginPercent: 16.4,
      flooredByMinimum: false,
    });

    expect(
      computeSellerAutoPrice(RESELLER_MAX_PRICE, null, { mode: "fixed", value: 50000, roundTo: 500 })
        .price,
    ).toBe(RESELLER_MAX_PRICE);
  });

  it("parses bigint string and numeric IDR values safely", () => {
    expect(parseIdr("25000")).toBe(25000);
    expect(parseIdr(18000)).toBe(18000);
    expect(parseIdr(null)).toBeNull();
    expect(parseIdr(undefined)).toBeNull();
    expect(parseIdr("")).toBeNull();
    expect(parseIdr("not-a-number")).toBeNull();
  });

  it("computes exact auto reseller pricing and sanitizes white-label names", () => {
    expect(computeAutoResellerPricing(20000)).toEqual({
      maxSupplierCostIdr: 21000,
      resellerCostIdr: 24500,
      minSellingPriceIdr: null,
    });
    expect(
      computeAutoResellerPricing(20000, {
        bufferBps: 500,
        markupBps: 1500,
        minMarginBps: 2000,
      }),
    ).toEqual({
      maxSupplierCostIdr: 21000,
      resellerCostIdr: 24500,
      minSellingPriceIdr: 29500,
    });
    expect(computeAutoResellerPricing(0)).toEqual({
      maxSupplierCostIdr: 0,
      resellerCostIdr: 0,
      minSellingPriceIdr: null,
    });

    expect(sanitizeResellerName("Lhie Store ChatGPT Plus", "1 Bulan", "101")).toBe(
      "ChatGPT Plus - 1 Bulan",
    );
    expect(sanitizeResellerName("Lhie Store", null, "999")).toBe("Produk Digital #999");
    expect(sanitizeResellerName("Netflix Private 1 Bulan", "1 Bulan", "102")).toBe(
      "Netflix Private 1 Bulan",
    );
  });
});

describe("lhie-reseller server functions", () => {
  function mockServerFnRuntime(getContext: () => unknown) {
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({
      requireSupabaseAuth: {},
    }));
    vi.doMock("@tanstack/react-start", () => ({
      createServerFn: () => {
        let validator: ((v: unknown) => unknown) | undefined;
        type Handler = (arg: { data?: unknown; context?: unknown }) => Promise<unknown>;
        const builder = {
          middleware: () => builder,
          validator: (fn: (v: unknown) => unknown) => {
            validator = fn;
            return builder;
          },
          handler:
            (fn: Handler) =>
            async (input: { data?: unknown } = {}) => {
              const parsed = validator ? validator(input.data) : input.data;
              return fn({ data: parsed, context: getContext() });
            },
        };
        return builder;
      },
    }));
  }

  it("enforces admin permissions and cost hierarchy in saveResellerCatalogItem", async () => {
    const actorCtx = { userId: "10000000-0000-4000-8000-000000000003", supabase: {} };
    mockServerFnRuntime(() => actorCtx);
    const adminRpc = vi.fn().mockResolvedValue({
      data: { catalog_id: "10000000-0000-4000-8000-000000000021", enabled: true },
      error: null,
    });
    const assertPermission = vi.fn().mockResolvedValue(undefined);
    const enforceRateLimit = vi.fn().mockResolvedValue(null);

    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc: adminRpc },
    }));
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../rate-limit.server", () => ({ enforceRateLimit }));

    const { loadResellerAdmin, saveResellerCatalogItem } =
      await import("../lhie-reseller.functions");

    // Rejects resellerCostIdr < maxSupplierCostIdr at validator boundary
    await expect(
      saveResellerCatalogItem({
        data: {
          lhieProductId: "101",
          enabled: true,
          defaultName: "Paket AI Pro",
          maxSupplierCostIdr: 25000,
          resellerCostIdr: 20000,
        },
      }),
    ).rejects.toThrow();

    // Rejects minSellingPriceIdr < resellerCostIdr
    await expect(
      saveResellerCatalogItem({
        data: {
          lhieProductId: "101",
          enabled: true,
          defaultName: "Paket AI Pro",
          maxSupplierCostIdr: 20000,
          resellerCostIdr: 25000,
          minSellingPriceIdr: 24000,
        },
      }),
    ).rejects.toThrow();

    // Rejects unsafe thumbnail URL scheme
    await expect(
      saveResellerCatalogItem({
        data: {
          lhieProductId: "101",
          enabled: true,
          defaultName: "Paket AI Pro",
          maxSupplierCostIdr: 20000,
          resellerCostIdr: 25000,
          defaultThumbnailUrl: "javascript:alert(1)",
        },
      }),
    ).rejects.toThrow();

    const saved = await saveResellerCatalogItem({
      data: {
        lhieProductId: "101",
        enabled: true,
        defaultName: "Paket AI Pro",
        maxSupplierCostIdr: 20000,
        resellerCostIdr: 25000,
        minSellingPriceIdr: 30000,
      },
    });
    expect(saved).toMatchObject({ ok: true, result: { enabled: true } });
    expect(adminRpc).toHaveBeenCalledWith(
      "lhie_reseller_upsert",
      expect.objectContaining({
        _actor_id: actorCtx.userId,
        _lhie_product_id: "101",
        _reseller_cost_idr: 25000,
        _max_supplier_cost_idr: 20000,
        _min_selling_price_idr: 30000,
      }),
    );

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const denied = await loadResellerAdmin();
    expect(denied).toMatchObject({ ok: false });
  });

  it("handles bulkOpenResellerCatalog and saveResellerAutoSync with permission checks", async () => {
    const actorCtx = { userId: "10000000-0000-4000-8000-000000000003", supabase: {} };
    mockServerFnRuntime(() => actorCtx);
    const adminRpc = vi.fn(async (fn: string) => {
      if (fn === "lhie_reseller_bulk_open") {
        return { data: { inserted: 8, updated: 0, eligible: 8 }, error: null };
      }
      if (fn === "lhie_reseller_set_auto_sync") {
        return {
          data: {
            enabled: true,
            buffer_bps: 500,
            markup_bps: 1500,
            min_margin_bps: 1000,
            default_category_id: null,
            inserted: 3,
          },
          error: null,
        };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });
    const assertPermission = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc: adminRpc },
    }));
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));

    const { bulkOpenResellerCatalog, saveResellerAutoSync } =
      await import("../lhie-reseller.functions");

    await expect(
      bulkOpenResellerCatalog({ data: { bufferBps: 15000, markupBps: 1500 } }),
    ).rejects.toThrow();

    const bulkRes = await bulkOpenResellerCatalog({
      data: { bufferBps: 500, markupBps: 1500, onlyAvailable: true, updateExistingPrices: false },
    });
    expect(bulkRes).toEqual({ ok: true, result: { inserted: 8, updated: 0, eligible: 8 } });
    expect(adminRpc).toHaveBeenCalledWith(
      "lhie_reseller_bulk_open",
      expect.objectContaining({
        _actor_id: actorCtx.userId,
        _buffer_bps: 500,
        _markup_bps: 1500,
        _only_available: true,
        _update_existing_prices: false,
      }),
    );

    const autoRes = await saveResellerAutoSync({
      data: { enabled: true, bufferBps: 500, markupBps: 1500, minMarginBps: 1000, syncNow: true },
    });
    expect(autoRes).toMatchObject({ ok: true, result: { enabled: true, inserted: 3 } });

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const denied = await bulkOpenResellerCatalog({ data: { bufferBps: 500, markupBps: 1500 } });
    expect(denied).toMatchObject({ ok: false });
  });

  it("degrades seller catalog gracefully when migration is not applied and maps reseller errors", async () => {
    let activeRpc = vi.fn();
    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000005",
      supabase: { rpc: activeRpc },
    }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));

    const {
      createResellerProduct,
      getMyResellerDirectPrice,
      getResellerCatalog,
      getResellerProductInfo,
    } = await import("../lhie-reseller.functions");

    activeRpc = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.seller_reseller_catalog",
      },
    });
    const missing = await getResellerCatalog();
    expect(missing).toEqual({
      catalog: { enabled: false, store_active: false, supplier_ready: false, items: [] },
      error: null,
    });

    activeRpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "ERROR: RESELLER_PRICE_BELOW_COST" },
    });
    const failed = await createResellerProduct({
      data: {
        catalogId: "10000000-0000-4000-8000-000000000021",
        name: "Produk Reseller Uji",
        price: 10000,
        publish: true,
      },
    });
    expect(failed).toEqual({
      ok: false,
      error: "Harga jual tidak boleh di bawah modal reseller.",
    });

    activeRpc = vi.fn().mockResolvedValue({
      data: {
        reseller_cost_idr: "22000",
        min_selling_price_idr: "26000",
        catalog_enabled: true,
        store_enabled: true,
        available: true,
        stock: 9,
      },
      error: null,
    });
    const infoRes = await getResellerProductInfo({
      data: { productId: "10000000-0000-4000-8000-000000000033" },
    });
    expect(infoRes).toEqual({
      info: {
        reseller_cost_idr: "22000",
        min_selling_price_idr: "26000",
        catalog_enabled: true,
        store_enabled: true,
        available: true,
        stock: 9,
      },
    });

    activeRpc = vi.fn().mockResolvedValue({
      data: {
        eligible: true,
        reseller_price: "23000",
        retail_price: "26000",
        savings: "3000",
        min_selling_price: "25000",
      },
      error: null,
    });
    const directRes = await getMyResellerDirectPrice({
      data: { productId: "10000000-0000-4000-8000-000000000044" },
    });
    expect(directRes).toEqual({
      pricing: {
        eligible: true,
        reseller_price: "23000",
        retail_price: "26000",
        savings: "3000",
        min_selling_price: "25000",
      },
    });

    activeRpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const nonResellerRes = await getMyResellerDirectPrice({
      data: { productId: "10000000-0000-4000-8000-000000000044" },
    });
    expect(nonResellerRes).toEqual({ pricing: null });
  });

  it("bulkCreateResellerProducts enforces strict input, reseller permission, and server-authoritative pricing", async () => {
    const id1 = "20000000-0000-4000-8000-000000000001";
    const id2 = "20000000-0000-4000-8000-000000000002";
    const idOwned = "20000000-0000-4000-8000-000000000003";
    const rpc = vi.fn(async (fn: string, params?: Record<string, unknown>) => {
      if (fn === "seller_reseller_catalog") {
        return {
          data: {
            enabled: true,
            store_active: true,
            supplier_ready: true,
            items: [
              {
                id: id1,
                name: "Paket AI Pro 1 Bulan",
                short_description: "Aktivasi cepat",
                description: "Deskripsi aman",
                category_id: null,
                category_name: "AI",
                thumbnail_url: null,
                reseller_cost_idr: "20000",
                min_selling_price_idr: "25000",
                available: true,
                stock: 10,
                my_product_id: null,
                my_product_slug: null,
                my_product_status: null,
              },
              {
                id: id2,
                name: "Paket Desain 1 Bulan",
                short_description: null,
                description: null,
                category_id: null,
                category_name: null,
                thumbnail_url: null,
                reseller_cost_idr: "10000",
                min_selling_price_idr: null,
                available: true,
                stock: 5,
                my_product_id: null,
                my_product_slug: null,
                my_product_status: null,
              },
              {
                id: idOwned,
                name: "Sudah Dimiliki",
                short_description: null,
                description: null,
                category_id: null,
                category_name: null,
                thumbnail_url: null,
                reseller_cost_idr: "12000",
                min_selling_price_idr: null,
                available: true,
                stock: 3,
                my_product_id: "30000000-0000-4000-8000-000000000099",
                my_product_slug: "sudah-dimiliki",
                my_product_status: "published",
              },
            ],
          },
          error: null,
        };
      }
      if (fn === "seller_create_reseller_product") {
        return {
          data: {
            product_id: "40000000-0000-4000-8000-000000000001",
            slug: "ok",
            status: "published",
          },
          error: null,
        };
      }
      throw new Error(`Unexpected RPC ${fn}: ${JSON.stringify(params)}`);
    });

    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000009",
      supabase: { rpc },
    }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));

    const { bulkCreateResellerProducts } = await import("../lhie-reseller.functions");

    await expect(
      bulkCreateResellerProducts({
        data: {
          catalogIds: [id1],
          markupMode: "percent",
          markupValue: 10,
          roundTo: 500,
          publish: true,
          hackedPrice: 1,
        } as never,
      }),
    ).rejects.toThrow();

    await expect(
      bulkCreateResellerProducts({
        data: { catalogIds: [], markupMode: "percent", markupValue: 10, roundTo: 500, publish: true },
      }),
    ).rejects.toThrow();

    const res = await bulkCreateResellerProducts({
      data: {
        catalogIds: [id1, id2, idOwned],
        markupMode: "percent",
        markupValue: 15,
        roundTo: 500,
        publish: true,
      },
    });
    expect(res).toEqual({ ok: true, created: 2, skipped: 1, failed: 0, lastError: null });
    expect(rpc).toHaveBeenCalledWith(
      "seller_create_reseller_product",
      expect.objectContaining({ _catalog_id: id1, _price: 25000, _publish: true }),
    );
    expect(rpc).toHaveBeenCalledWith(
      "seller_create_reseller_product",
      expect.objectContaining({ _catalog_id: id2, _price: 11500, _publish: true }),
    );

    rpc.mockResolvedValueOnce({
      data: { enabled: false, store_active: true, supplier_ready: true, items: [] },
      error: null,
    });
    const denied = await bulkCreateResellerProducts({
      data: {
        catalogIds: [id1],
        markupMode: "fixed",
        markupValue: 5000,
        roundTo: 500,
        publish: false,
      },
    });
    expect(denied).toMatchObject({ ok: false });
  });

  it("listResellerAdminStores enforces fail-closed RBAC and returns non-platform stores", async () => {
    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000010",
      supabase: {},
    }));
    const assertPermission = vi.fn().mockResolvedValue(undefined);
    const storesData = [
      {
        id: "50000000-0000-4000-8000-000000000001",
        name: "Toko Mitra A",
        slug: "toko-mitra-a",
        status: "active",
        reseller_enabled: true,
        reseller_enabled_at: "2026-12-01T00:00:00Z",
        is_platform: false,
      },
    ];
    const productsData = [
      { store_id: "50000000-0000-4000-8000-000000000001" },
      { store_id: "50000000-0000-4000-8000-000000000001" },
    ];
    const from = vi.fn((table: string) => {
      if (table === "stores") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: () => ({
                  order: () => ({
                    limit: async () => ({ data: storesData, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          not: () => ({
            is: async () => ({ data: productsData, error: null }),
          }),
        }),
      };
    });
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { from },
    }));

    const { listResellerAdminStores } = await import("../lhie-reseller.functions");
    const okRes = await listResellerAdminStores();
    expect(okRes).toEqual({
      ok: true,
      stores: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          name: "Toko Mitra A",
          slug: "toko-mitra-a",
          status: "active",
          reseller_enabled: true,
          reseller_enabled_at: "2026-12-01T00:00:00Z",
          reseller_products: 2,
        },
      ],
    });
    expect(assertPermission).toHaveBeenCalledWith(expect.anything(), "sellers.view");
    expect(assertPermission).toHaveBeenCalledWith(expect.anything(), "settings.manage");

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const deniedRes = await listResellerAdminStores();
    expect(deniedRes).toMatchObject({ ok: false, stores: [] });
  });

  it("adminPushResellerProductsToStores enforces triple RBAC, strict schema, batch cap, and authoritative pricing", async () => {
    const store1 = "60000000-0000-4000-8000-000000000001";
    const store2 = "60000000-0000-4000-8000-000000000002";
    const cat1 = "70000000-0000-4000-8000-000000000001";
    const cat2 = "70000000-0000-4000-8000-000000000002";

    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000011",
      supabase: {},
    }));
    const assertPermission = vi.fn().mockResolvedValue(undefined);
    const adminRpc = vi.fn(async (fn: string, params?: Record<string, unknown>) => {
      if (fn === "lhie_reseller_admin_state") {
        return {
          data: {
            items: [
              {
                lhie_product_id: "101",
                supplier_name: "Produk AI 1 Bulan",
                plan_label: "1 Bulan",
                stock_available: 10,
                supplier_cost_idr: "15000",
                supplier_available: true,
                in_supplier_catalog: true,
                configured: true,
                catalog_id: cat1,
                enabled: true,
                default_name: "Paket AI Pro 1 Bulan",
                default_short_description: null,
                default_description: null,
                default_category_id: null,
                default_thumbnail_url: null,
                max_supplier_cost_idr: "16000",
                reseller_cost_idr: "20000",
                min_selling_price_idr: "25000",
                updated_at: "2026-12-06T00:00:00Z",
                reseller_products: 0,
              },
              {
                lhie_product_id: "102",
                supplier_name: "Produk Desain",
                plan_label: null,
                stock_available: 5,
                supplier_cost_idr: "8000",
                supplier_available: true,
                in_supplier_catalog: true,
                configured: true,
                catalog_id: cat2,
                enabled: true,
                default_name: "Paket Desain",
                default_short_description: null,
                default_description: null,
                default_category_id: null,
                default_thumbnail_url: null,
                max_supplier_cost_idr: "8500",
                reseller_cost_idr: "10000",
                min_selling_price_idr: null,
                updated_at: "2026-12-06T00:00:00Z",
                reseller_products: 1,
              },
            ],
            stores: [],
            metrics: {
              orders: 0,
              gross_sales_idr: "0",
              platform_revenue_idr: "0",
              supplier_cost_idr: "0",
              seller_profit_idr: "0",
            },
            categories: [],
          },
          error: null,
        };
      }
      if (fn === "admin_push_reseller_product_to_store") {
        if (params?._store_id === store2 && params?._catalog_id === cat2) {
          return { data: null, error: { code: "P0001", message: "ERROR: RESELLER_PRODUCT_EXISTS" } };
        }
        return {
          data: {
            product_id: "80000000-0000-4000-8000-000000000001",
            slug: "paket-ai",
            status: "published",
            store_id: params?._store_id,
            price: params?._price,
          },
          error: null,
        };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    });

    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc: adminRpc },
    }));

    const { adminPushResellerProductsToStores } = await import("../lhie-reseller.functions");

    await expect(
      adminPushResellerProductsToStores({
        data: {
          storeIds: [store1],
          catalogIds: [cat1],
          pricingMode: "percent",
          markupValue: 20,
          roundTo: 500,
          publish: true,
          extraEvil: true,
        } as never,
      }),
    ).rejects.toThrow();

    const customMultiErr = await adminPushResellerProductsToStores({
      data: {
        storeIds: [store1],
        catalogIds: [cat1, cat2],
        pricingMode: "custom",
        markupValue: 30000,
        roundTo: 500,
        publish: true,
      },
    });
    expect(customMultiErr).toMatchObject({ ok: false });

    const res = await adminPushResellerProductsToStores({
      data: {
        storeIds: [store1, store2],
        catalogIds: [cat1, cat2],
        pricingMode: "percent",
        markupValue: 15,
        roundTo: 500,
        publish: false,
        reason: "Onboarding mitra baru",
      },
    });
    expect(res).toEqual({ ok: true, created: 3, skipped: 1, failed: 0, lastError: null });
    expect(assertPermission).toHaveBeenCalledWith(expect.anything(), "settings.manage");
    expect(assertPermission).toHaveBeenCalledWith(expect.anything(), "payments.verify");
    expect(assertPermission).toHaveBeenCalledWith(expect.anything(), "sellers.manage");
    // cat1: 20000 * 1.15 = 23000 -> floored to minimum 25000
    expect(adminRpc).toHaveBeenCalledWith(
      "admin_push_reseller_product_to_store",
      expect.objectContaining({
        _store_id: store1,
        _catalog_id: cat1,
        _price: 25000,
        _publish: false,
      }),
    );

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const denied = await adminPushResellerProductsToStores({
      data: {
        storeIds: [store1],
        catalogIds: [cat1],
        pricingMode: "percent",
        markupValue: 20,
        roundTo: 500,
        publish: true,
      },
    });
    expect(denied).toMatchObject({ ok: false });
  });

  it("loadResellerMarketplaceOverview degrades cleanly when migration is missing and enforces RBAC", async () => {
    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000012",
      supabase: {},
    }));
    const assertPermission = vi.fn().mockResolvedValue(undefined);
    const adminRpc = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.admin_reseller_marketplace_overview",
      },
    });
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc: adminRpc },
    }));

    const {
      adminNotifyResellerPriceImpact,
      adminSetResellerListingStatus,
      loadResellerMarketplaceOverview,
    } = await import("../lhie-reseller.functions");

    const missing = await loadResellerMarketplaceOverview({ data: { ordersLimit: 50 } });
    expect(missing).toEqual({ ok: true, migrationReady: false, listings: [], orders: [] });

    await expect(
      adminSetResellerListingStatus({
        data: {
          productId: "80000000-0000-4000-8000-000000000001",
          status: "draft",
          reason: "abc",
        },
      }),
    ).rejects.toThrow();

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const deniedOverview = await loadResellerMarketplaceOverview({ data: { ordersLimit: 50 } });
    expect(deniedOverview).toMatchObject({ ok: false });

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const deniedNotify = await adminNotifyResellerPriceImpact({
      data: { catalogId: "70000000-0000-4000-8000-000000000001" },
    });
    expect(deniedNotify).toMatchObject({ ok: false });
  });
});

describe("reseller migration SQL and white-label contracts", () => {
  const migrationSql = readFileSync(
    "supabase/migrations/20261203120000_lhie_reseller_auto_products.sql",
    "utf8",
  );

  function extractSqlFunction(name: string): string {
    const start = migrationSql.indexOf(`FUNCTION ${name}(`);
    expect(start).toBeGreaterThan(-1);
    const afterStart = migrationSql.slice(start);
    const end = afterStart.indexOf("$$;");
    expect(end).toBeGreaterThan(-1);
    return afterStart.slice(0, end + 3);
  }

  it("locks reseller store flags and product links behind session guard triggers", () => {
    expect(migrationSql).toContain("CREATE TRIGGER stores_guard_reseller_flag");
    expect(migrationSql).toContain("CREATE TRIGGER products_guard_reseller");
    expect(migrationSql).toContain("current_setting('ebry.reseller_write', true)");
    expect(migrationSql).toContain("RAISE EXCEPTION 'RESELLER_FLAG_LOCKED'");
    expect(migrationSql).toContain("RAISE EXCEPTION 'RESELLER_LINK_LOCKED'");
    expect(migrationSql).toContain("RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST'");
    expect(migrationSql).toContain("NEW.delivery_mode := 'code'");
  });

  it("isolates lhie_private.reseller_catalog and supports multi-store partial SKU uniqueness", () => {
    expect(migrationSql).toContain(
      "ALTER TABLE lhie_private.reseller_catalog ENABLE ROW LEVEL SECURITY;",
    );
    expect(migrationSql).toContain(
      "REVOKE ALL ON TABLE lhie_private.reseller_catalog FROM PUBLIC, anon, authenticated;",
    );
    expect(migrationSql).toContain(
      "DROP INDEX IF EXISTS lhie_private.lhie_product_mapping_lhie_sku_uidx;",
    );
    expect(migrationSql).toContain("lhie_product_mapping_platform_sku_uidx");
    expect(migrationSql).toContain("WHERE ownership_kind = 'platform'");
    expect(migrationSql).toContain("lhie_product_mapping_reseller_sku_uidx");
    expect(migrationSql).toContain("ON lhie_private.product_mapping (store_id, lhie_product_id)");
    expect(migrationSql).toContain("WHERE ownership_kind = 'reseller'");
  });

  it("checks shared SKU stock capacity, deducts reseller cost on settlement, and delays release until ready", () => {
    const availFn = extractSqlFunction("public.lhie_product_available");
    expect(availFn).toContain("lhie_private.sku_capacity_open(m.lhie_product_id)");
    expect(availFn).toContain("s.reseller_enabled");
    expect(availFn).toContain("rc.enabled");

    const creditFn = extractSqlFunction("public.credit_seller_earnings");
    expect(creditFn).toContain("j.reseller_cost_idr IS NOT NULL AND j.state <> 'ready'");
    expect(creditFn).toContain("'pending_supplier'");
    expect(creditFn).toContain("LEAST(oi.total, j.reseller_cost_idr)");
    expect(migrationSql).toContain("CREATE TRIGGER lhie_reseller_job_ready");

    const financesFn = extractSqlFunction("public.get_store_finances");
    expect(financesFn).toContain("oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0)");
  });

  it("exempts price-only edits from re-moderation while keeping content edits moderated", () => {
    const modFn = extractSqlFunction("public.protect_moderation_fields");
    expect(modFn).toContain("NEW.reseller_catalog_id IS NOT NULL");
    expect(modFn).toContain("OLD.reseller_catalog_id IS NULL");
    expect(modFn).toContain("NEW.name IS DISTINCT FROM OLD.name");
    expect(modFn).toContain("NEW.thumbnail_url IS DISTINCT FROM OLD.thumbnail_url");
  });

  it("excludes reseller products from manual seller low-stock alerts", () => {
    const invSummary = extractSqlFunction("public.get_my_inventory_summary");
    const lowStock = extractSqlFunction("public.get_my_low_stock_products");
    expect(invSummary).toContain("reseller_catalog_id IS NULL");
    expect(lowStock).toContain("dp.reseller_catalog_id IS NULL");
  });

  it("preserves supplier white-label in seller RPC payloads and seller UI copy", () => {
    const upsertFn = extractSqlFunction("public.lhie_reseller_upsert");
    expect(upsertFn).toContain("RESELLER_TEXT_EXPOSES_SUPPLIER");

    const sellerCatalogFn = extractSqlFunction("public.seller_reseller_catalog");
    // Only internal boolean availability calculation may inspect cc.idr_total / rc.max_supplier_cost_idr;
    // projected JSON column names must stay strictly within the white-label allowlist.
    const selectClause = sellerCatalogFn.slice(
      sellerCatalogFn.indexOf("rc.id,"),
      sellerCatalogFn.indexOf("FROM lhie_private.reseller_catalog"),
    );
    expect(selectClause).not.toContain("lhie_product_id");
    const projectedAliases = [...selectClause.matchAll(/\bAS\s+([a-z_]+)\b/g)].map((m) => m[1]);
    expect(projectedAliases).toEqual([
      "name",
      "short_description",
      "description",
      "category_id",
      "category_name",
      "thumbnail_url",
      "reseller_cost_idr",
      "min_selling_price_idr",
      "available",
      "stock",
      "my_product_id",
      "my_product_slug",
      "my_product_status",
    ]);

    const sellerInfoFn = extractSqlFunction("public.seller_reseller_product_info");
    expect(sellerInfoFn).not.toContain("lhie_product_id");
    expect(sellerInfoFn).not.toContain("idr_total");
    expect(sellerInfoFn).not.toContain("max_supplier_cost_idr");

    for (const file of [
      "src/routes/_authenticated/seller.produk.reseller.tsx",
      "src/routes/_authenticated/seller.produk.$id.tsx",
      "src/routes/_authenticated/seller.produk.index.tsx",
    ]) {
      const content = readFileSync(file, "utf8");
      // Strip import lines (which reference module filename lhie-reseller.functions) before checking UI copy.
      const withoutImports = content
        .split("\n")
        .filter(
          (line) => !line.trimStart().startsWith("import ") && !line.includes('from "@/lib/lhie-'),
        )
        .join("\n");
      expect(withoutImports.toLowerCase()).not.toContain("lhie");
    }
  });

  it("contains no em dashes in new reseller files", () => {
    for (const file of [
      "supabase/migrations/20261203120000_lhie_reseller_auto_products.sql",
      "supabase/migrations/20261203130000_lhie_reseller_auto_sync.sql",
      "supabase/migrations/20261203140000_lhie_reseller_direct_pricing.sql",
      "supabase/migrations/20261206053000_admin_reseller_push_and_marketplace_ops.sql",
      "src/lib/reseller-pricing.ts",
      "src/lib/lhie-reseller.functions.ts",
      "src/components/admin/lhie-reseller-panel.tsx",
      "src/components/admin/reseller-marketplace-ops.tsx",
      "src/routes/_authenticated/admin/reseller.tsx",
      "src/routes/_authenticated/seller.produk.reseller.tsx",
    ]) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("\u2014");
    }
  });

  it("enforces direct reseller pricing SQL contracts for Jalur 2 without weakening Jalur 1", () => {
    const directSql = readFileSync(
      "supabase/migrations/20261203140000_lhie_reseller_direct_pricing.sql",
      "utf8",
    );
    expect(directSql).toContain("CREATE OR REPLACE FUNCTION public.my_reseller_direct_price");
    expect(directSql).toContain("m.ownership_kind = 'platform'");
    expect(directSql).toContain("v_reseller >= v_retail");
    expect(directSql).toContain("v_reseller < v_max_cost");
    expect(directSql).toContain(
      "REVOKE ALL ON FUNCTION public.my_reseller_direct_price(uuid) FROM PUBLIC, anon;",
    );
    expect(directSql).toContain(
      "GRANT EXECUTE ON FUNCTION public.my_reseller_direct_price(uuid) TO authenticated;",
    );
    expect(directSql).toContain("v_direct_reseller_price < v_unit");
    expect(directSql).toContain("v_direct_reseller_price >= v_supplier.max_cost_idr");
    expect(directSql).toContain("'pricing_tier', 'reseller_direct'");
    expect(directSql).toContain("plat.slug AS platform_product_slug");

    // Ensure seller_reseller_catalog in 140000 keeps strict white-label projection allowlist.
    const catStart = directSql.indexOf("FUNCTION public.seller_reseller_catalog()");
    const catBody = directSql.slice(catStart);
    const selectClause = catBody.slice(
      catBody.indexOf("rc.id,"),
      catBody.indexOf("FROM lhie_private.reseller_catalog"),
    );
    const aliases = [...selectClause.matchAll(/\bAS\s+([a-z_]+)\b/g)].map((m) => m[1]);
    expect(aliases).toEqual([
      "name",
      "short_description",
      "description",
      "category_id",
      "category_name",
      "thumbnail_url",
      "reseller_cost_idr",
      "min_selling_price_idr",
      "available",
      "stock",
      "my_product_id",
      "my_product_slug",
      "my_product_status",
      "platform_product_slug",
    ]);
  });

  it("enforces bulk-open and auto-sync SQL migration contracts", () => {
    const autoSyncSql = readFileSync(
      "supabase/migrations/20261203130000_lhie_reseller_auto_sync.sql",
      "utf8",
    );
    expect(autoSyncSql).toContain("ADD COLUMN IF NOT EXISTS reseller_auto_sync boolean");
    expect(autoSyncSql).toContain("lhie_private.sanitize_reseller_name");
    expect(autoSyncSql).toContain("lhie_private.reseller_bulk_sync_internal");
    expect(autoSyncSql).toContain("ON CONFLICT (lhie_product_id) DO NOTHING");
    expect(autoSyncSql).toContain("IF FOUND AND v_ctrl.reseller_auto_sync THEN");
    expect(autoSyncSql).toContain("public.lhie_reseller_bulk_open");
    expect(autoSyncSql).toContain("public.lhie_reseller_set_auto_sync");
    expect(autoSyncSql).toContain("FROM PUBLIC, anon, authenticated;");
    expect(autoSyncSql).toContain("'auto_sync'");
  });

  it("separates Admin Program Reseller (/admin/reseller) from Owner Supplier Lhie Store (/admin/settings/supplier)", () => {
    const navSrc = readFileSync("src/lib/admin-nav.ts", "utf8");
    expect(navSrc).toContain('to: "/admin/reseller"');
    expect(navSrc).toContain('label: "Program Reseller"');
    expect(navSrc).toContain('to: "/admin/settings/supplier"');

    const resellerRouteSrc = readFileSync("src/routes/_authenticated/admin/reseller.tsx", "utf8");
    expect(resellerRouteSrc).toContain('createFileRoute("/_authenticated/admin/reseller")');
    expect(resellerRouteSrc).toContain("<LhieResellerPanel />");
    expect(resellerRouteSrc).toContain('useCan("settings.manage")');
    expect(resellerRouteSrc).toContain('useCan("payments.verify")');

    const supplierRouteSrc = readFileSync(
      "src/routes/_authenticated/admin/settings.supplier.tsx",
      "utf8",
    );
    expect(supplierRouteSrc).not.toContain("LhieResellerPanel");
    expect(supplierRouteSrc).not.toContain("alsoOpenReseller");
    expect(supplierRouteSrc).not.toContain('id: "reseller"');
    expect(supplierRouteSrc).toContain('to="/admin/reseller"');
  });

  it("enforces SQL security contracts for admin push and reseller marketplace monitoring migration", () => {
    const opsSql = readFileSync(
      "supabase/migrations/20261206053000_admin_reseller_push_and_marketplace_ops.sql",
      "utf8",
    );
    expect(opsSql).toContain("CREATE OR REPLACE FUNCTION public.admin_push_reseller_product_to_store");
    expect(opsSql).toContain("CREATE OR REPLACE FUNCTION public.admin_reseller_marketplace_overview");
    expect(opsSql).toContain("CREATE OR REPLACE FUNCTION public.admin_set_reseller_listing_status");
    expect(opsSql).toContain("CREATE OR REPLACE FUNCTION public.admin_notify_reseller_price_impact");
    expect(opsSql).toContain("RESELLER_TEXT_EXPOSES_SUPPLIER");
    expect(opsSql).toContain("PERFORM set_config('ebry.reseller_write', 'on', true);");
    expect(opsSql).toContain("FROM PUBLIC, anon, authenticated;");
    expect(opsSql).toContain("TO service_role;");
    // Ensure orders overview never leaks buyer email/phone PII
    expect(opsSql).not.toContain("profiles");
    expect(opsSql).not.toContain("auth.users");
  });
});
