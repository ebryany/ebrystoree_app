import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const statePayload = {
  paused: true,
  enabled: true,
  has_key: true,
  key_updated_at: "2026-12-01T06:00:00Z",
  generation: "10000000-0000-4000-8000-000000000010",
  mapping: {
    product_id: "10000000-0000-4000-8000-000000000011",
    lhie_product_id: "1234567",
    max_cost_idr: "25000",
    name: "Produk Pilot",
    slug: "produk-pilot",
    available: false,
    checked_at: null,
  },
  jobs: [],
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("Lhie Store dashboard-managed credentials", () => {
  it("decrypts DB-stored API key using SUPABASE_SERVICE_ROLE_KEY without any Lhie env vars", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
    vi.stubEnv("LHIE_STORE_ENABLED", "");
    vi.stubEnv("LHIE_STORE_API_KEY", "");

    const { encryptSecret } = await import("../crypto.server");
    const cipher = encryptSecret("lhie_live_synthetic_key_12345");
    expect(cipher).toMatch(/^v1:/);

    const rpc = vi.fn().mockResolvedValue({
      data: {
        enabled: true,
        api_key_enc: cipher,
        has_key: true,
        updated_at: "2026-12-01T06:00:00Z",
      },
      error: null,
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));

    const { configuredLhieClient } = await import("../lhie-runtime.server");
    const resolved = await configuredLhieClient();
    expect(rpc).toHaveBeenCalledWith("lhie_read_credentials");
    expect(resolved).not.toBeNull();
    expect(resolved?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("stays disabled when DB has no active key even if legacy env vars are present", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
    vi.stubEnv("LHIE_STORE_ENABLED", "1");
    vi.stubEnv("LHIE_STORE_API_KEY", "should-be-ignored-env-key");

    const rpc = vi.fn().mockResolvedValue({
      data: { enabled: false, api_key_enc: null, has_key: false, updated_at: null },
      error: null,
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));

    const { configuredLhieClient } = await import("../lhie-runtime.server");
    expect(await configuredLhieClient()).toBeNull();
  });

  it("fails closed when stored ciphertext cannot be decrypted", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});

    const rpc = vi.fn().mockResolvedValue({
      data: {
        enabled: true,
        api_key_enc: "v1:AAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAA==:AAAA",
        has_key: true,
        updated_at: "2026-12-01T06:00:00Z",
      },
      error: null,
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));

    const { configuredLhieClient } = await import("../lhie-runtime.server");
    expect(await configuredLhieClient()).toBeNull();
    expect(consoleErr).toHaveBeenCalled();
  });

  it("awaits configuredLhieClient in the cron job route handler", () => {
    const route = readFileSync("src/routes/api/public/jobs/lhie-fulfillment.ts", "utf8");
    expect(route).toContain("await configuredLhieClient()");
  });

  it("paginates Lhie catalog pages cleanly and refreshes multi-mapping snapshot during runLhieTick", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "lhie_next_work") {
        return {
          data: {
            order_id: null,
            mapping: {
              product_id: "10000000-0000-4000-8000-000000000011",
              lhie_product_id: "101",
              max_cost_idr: "30000",
            },
            mappings: [
              {
                product_id: "10000000-0000-4000-8000-000000000011",
                lhie_product_id: "101",
                max_cost_idr: "30000",
              },
              {
                product_id: "10000000-0000-4000-8000-000000000012",
                lhie_product_id: "102",
                max_cost_idr: "20000",
              },
            ],
          },
          error: null,
        };
      }
      if (fn === "lhie_save_catalog_snapshot") {
        return { data: 2, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));

    const catalog = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          {
            id: "101",
            name: "Item Satu",
            quantity: 1,
            plan_label: "1B",
            stock: { available: 4, is_available: true, quantity_available: true },
            quotes: [{ currency: "IDR", eligible: true, total: "25000" }],
          },
        ],
        pagination: { next_cursor: "cursor-2", has_more: true },
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: "102",
            name: "Item Dua",
            quantity: 1,
            plan_label: null,
            stock: { available: 0, is_available: false, quantity_available: false },
            quotes: [{ currency: "USD", eligible: true, total: "4.00" }],
          },
        ],
        pagination: { next_cursor: null, has_more: false },
      });

    const { runLhieTick } = await import("../lhie-runtime.server");
    const result = await runLhieTick({
      client: { catalog } as unknown as NonNullable<
        Awaited<ReturnType<typeof import("../lhie-runtime.server").configuredLhieClient>>
      >["client"],
      fingerprint: "a".repeat(64),
    });

    expect(result).toBe("idle");
    expect(catalog).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith("lhie_save_catalog_snapshot", {
      _items: [
        expect.objectContaining({ lhie_product_id: "101", idr_total: "25000", idr_eligible: true }),
        expect.objectContaining({ lhie_product_id: "102", idr_total: null, usd_total: "4.00" }),
      ],
      _replace: true,
    });
  });

  it("encrypts key before RPC, never returns secret to UI, and enforces permissions", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");

    const { decryptSecret, encryptSecret } = await import("../crypto.server");
    let storedCipher = encryptSecret("lhie_existing_key_99999");

    const rpc = vi.fn(async (fn: string, args?: Record<string, unknown>) => {
      if (fn === "lhie_save_credentials") {
        if (typeof args?._api_key_enc === "string") storedCipher = args._api_key_enc;
        if (args?._clear_key) storedCipher = null;
        return { data: null, error: null };
      }
      if (fn === "lhie_read_credentials") {
        return {
          data: {
            enabled: Boolean(storedCipher),
            api_key_enc: storedCipher,
            has_key: Boolean(storedCipher),
            updated_at: "2026-12-01T06:00:00Z",
          },
          error: null,
        };
      }
      if (fn === "lhie_admin_state") {
        return { data: statePayload, error: null };
      }
      if (fn === "check_rate_limit") {
        return { data: { allowed: true }, error: null };
      }
      if (fn === "lhie_record_availability") {
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });

    const assertPermission = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({
      requireSupabaseAuth: {},
    }));
    vi.doMock("@tanstack/react-start", () => ({
      createServerFn: () => {
        let validator: ((v: unknown) => unknown) | undefined;
        type ServerFnHandler = (arg: {
          data?: unknown;
          context?: { userId: string };
        }) => Promise<unknown>;
        const builder = {
          middleware: () => builder,
          validator: (fn: (v: unknown) => unknown) => {
            validator = fn;
            return builder;
          },
          handler:
            (fn: ServerFnHandler) =>
            async (input: { data?: unknown; context?: { userId: string } } = {}) => {
              const parsed = validator ? validator(input.data) : input.data;
              return fn({
                data: parsed,
                context: input.context ?? { userId: "10000000-0000-4000-8000-000000000003" },
              });
            },
        };
        return builder;
      },
    }));

    const { loadLhieAdmin, updateLhieAdmin } = await import("../lhie-admin.functions");

    const loaded = (await loadLhieAdmin()) as {
      ok: boolean;
      configured: boolean;
      encryptionReady: boolean;
      keyUnreadable: boolean;
      state: { hasKey: boolean; enabled: boolean };
    };
    expect(loaded.ok).toBe(true);
    expect(loaded.configured).toBe(true);
    expect(loaded.encryptionReady).toBe(true);
    expect(loaded.keyUnreadable).toBe(false);
    expect(loaded.state.hasKey).toBe(true);
    expect(loaded.state.enabled).toBe(true);
    expect(JSON.stringify(loaded)).not.toContain("lhie_existing_key_99999");
    expect(JSON.stringify(loaded)).not.toContain("v1:");

    await expect(
      updateLhieAdmin({ data: { action: "save_key", apiKey: "short" } }),
    ).rejects.toThrow();
    await expect(
      updateLhieAdmin({ data: { action: "save_key", apiKey: "key with spaces" } }),
    ).rejects.toThrow();

    const saved = await updateLhieAdmin({
      data: { action: "save_key", apiKey: "  lhie_new_secret_token_888  " },
    });
    expect(saved).toEqual({ ok: true, action: "saved" });
    const saveCall = rpc.mock.calls.find(([name]) => name === "lhie_save_credentials");
    expect(saveCall?.[1]).toMatchObject({
      _actor_id: "10000000-0000-4000-8000-000000000003",
      _enabled: true,
    });
    const savedCipher = (saveCall?.[1] as Record<string, unknown>)?._api_key_enc as string;
    expect(savedCipher).toMatch(/^v1:/);
    expect(savedCipher).not.toContain("lhie_new_secret_token_888");
    expect(decryptSecret(savedCipher)).toBe("lhie_new_secret_token_888");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: {
          id: "1234567",
          name: "Produk Pilot",
          quantity: 1,
          plan_label: null,
          stock: { available: 5, is_available: true, quantity_available: true },
          quotes: [
            { currency: "IDR", eligible: true, total: "21000" },
            { currency: "USD", eligible: false, total: null },
          ],
        },
      }),
    );
    const avail = await updateLhieAdmin({ data: { action: "availability" } });
    expect(avail).toEqual({
      ok: true,
      action: "availability",
      available: true,
      total: "21000",
      upstreamFailed: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const toggled = await updateLhieAdmin({
      data: { action: "toggle_connection", enabled: false },
    });
    expect(toggled).toEqual({ ok: true, action: "saved" });

    const cleared = await updateLhieAdmin({ data: { action: "clear_key" } });
    expect(cleared).toEqual({ ok: true, action: "saved" });

    assertPermission.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const denied = await updateLhieAdmin({
      data: { action: "save_key", apiKey: "lhie_new_secret_token_888" },
    });
    expect(denied).toMatchObject({ ok: false });
  });

  it("supports catalog sync, product publish/toggle actions, and permission enforcement", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    const { encryptSecret } = await import("../crypto.server");
    const cipher = encryptSecret("lhie_catalog_key_123456");
    const clearServerCache = vi.fn();

    const rpc = vi.fn(async (fn: string) => {
      if (fn === "lhie_read_credentials") {
        return {
          data: {
            enabled: true,
            api_key_enc: cipher,
            has_key: true,
            updated_at: "2026-12-01T06:00:00Z",
          },
          error: null,
        };
      }
      if (fn === "check_rate_limit") {
        return { data: { allowed: true }, error: null };
      }
      if (fn === "lhie_save_catalog_snapshot") {
        return { data: 1, error: null };
      }
      if (fn === "lhie_publish_product") {
        return {
          data: { product_id: "10000000-0000-4000-8000-000000000011", slug: "chatgpt-plus" },
          error: null,
        };
      }
      if (fn === "lhie_toggle_mapping") {
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });

    const assertPermission = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../server-cache.server", () => ({ clearServerCache }));
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({
      requireSupabaseAuth: {},
    }));
    vi.doMock("@tanstack/react-start", () => ({
      createServerFn: () => {
        let validator: ((v: unknown) => unknown) | undefined;
        type ServerFnHandler = (arg: {
          data?: unknown;
          context?: { userId: string };
        }) => Promise<unknown>;
        const builder = {
          middleware: () => builder,
          validator: (fn: (v: unknown) => unknown) => {
            validator = fn;
            return builder;
          },
          handler:
            (fn: ServerFnHandler) =>
            async (input: { data?: unknown; context?: { userId: string } } = {}) => {
              const parsed = validator ? validator(input.data) : input.data;
              return fn({
                data: parsed,
                context: input.context ?? { userId: "10000000-0000-4000-8000-000000000003" },
              });
            },
        };
        return builder;
      },
    }));

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: "9001",
            name: "ChatGPT Plus",
            quantity: 1,
            plan_label: "1 Bulan",
            stock: { available: 10, is_available: true, quantity_available: true },
            quotes: [
              { currency: "IDR", eligible: true, total: "25000" },
              { currency: "USD", eligible: false, total: null },
            ],
          },
        ],
        pagination: { next_cursor: null, has_more: false },
      }),
    );

    const { updateLhieAdmin } = await import("../lhie-admin.functions");
    const synced = await updateLhieAdmin({ data: { action: "fetch_catalog" } });
    expect(synced).toMatchObject({ ok: true, action: "fetch_catalog", count: 1 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(clearServerCache).toHaveBeenCalledWith("catalog:products");

    // Rejects maxCostIdr > sellingPrice before DB RPC
    const lossRejected = await updateLhieAdmin({
      data: {
        action: "publish_product",
        lhieProductId: "9001",
        name: "ChatGPT Plus",
        sellingPrice: 20000,
        maxCostIdr: 25000,
        marginMode: "custom",
        marginValue: 20000,
      },
    });
    expect(lossRejected).toMatchObject({ ok: false });

    const published = await updateLhieAdmin({
      data: {
        action: "publish_product",
        lhieProductId: "9001",
        name: "ChatGPT Plus 1 Bulan",
        sellingPrice: 32000,
        maxCostIdr: 26500,
        marginMode: "percent",
        marginValue: 20,
      },
    });
    expect(published).toMatchObject({ ok: true, action: "publish_product" });
    expect(assertPermission).toHaveBeenCalledWith(
      { userId: "10000000-0000-4000-8000-000000000003" },
      "products.create",
    );

    const toggled = await updateLhieAdmin({
      data: {
        action: "toggle_mapping",
        productId: "10000000-0000-4000-8000-000000000011",
        active: false,
      },
    });
    expect(toggled).toMatchObject({ ok: true, action: "toggle_mapping", active: false });
  });

  it("degrades gracefully when credential or multi-product migrations have not been applied yet", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    const legacyState = {
      paused: statePayload.paused,
      generation: statePayload.generation,
      mapping: statePayload.mapping,
      jobs: statePayload.jobs,
    };
    const rpc = vi.fn().mockResolvedValue({ data: legacyState, error: null });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));
    vi.doMock("../authz.server", () => ({
      assertPermission: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({
      requireSupabaseAuth: {},
    }));
    vi.doMock("@tanstack/react-start", () => ({
      createServerFn: () => {
        const builder = {
          middleware: () => builder,
          validator: () => builder,
          handler: (fn: (arg: { context: { userId: string } }) => Promise<unknown>) => async () =>
            fn({ context: { userId: "10000000-0000-4000-8000-000000000003" } }),
        };
        return builder;
      },
    }));

    const { loadLhieAdmin } = await import("../lhie-admin.functions");
    const loaded = (await loadLhieAdmin()) as {
      ok: boolean;
      schemaReady: boolean;
      multiProductReady: boolean;
      configured: boolean;
    };
    expect(loaded).toMatchObject({
      ok: true,
      schemaReady: false,
      multiProductReady: false,
      configured: false,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("refreshes stale active mapping on demand via ensureLhieProductFreshness without bursting", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    const { encryptSecret } = await import("../crypto.server");
    const cipher = encryptSecret("lhie_freshness_key_12345");
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "lhie_stale_mapping") {
        return {
          data: {
            product_id: "10000000-0000-4000-8000-000000000011",
            lhie_product_id: "101",
            max_cost_idr: "30000",
          },
          error: null,
        };
      }
      if (fn === "lhie_read_credentials") {
        return {
          data: {
            enabled: true,
            api_key_enc: cipher,
            has_key: true,
            updated_at: "2026-12-01T06:00:00Z",
          },
          error: null,
        };
      }
      if (fn === "check_rate_limit") {
        return { data: { allowed: true }, error: null };
      }
      if (fn === "lhie_record_availability") {
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: {
          id: "101",
          name: "Hotmail",
          quantity: 1,
          plan_label: null,
          stock: { available: 20, is_available: true, quantity_available: true },
          quotes: [
            { currency: "IDR", eligible: true, total: "630" },
            { currency: "USD", eligible: false, total: null },
          ],
        },
      }),
    );

    const { ensureLhieProductFreshness } = await import("../lhie-runtime.server");
    const refreshed = await ensureLhieProductFreshness("10000000-0000-4000-8000-000000000011");
    expect(refreshed).toBe(true);
    expect(rpc).toHaveBeenCalledWith(
      "lhie_record_availability",
      expect.objectContaining({
        _product_id: "10000000-0000-4000-8000-000000000011",
        _available: true,
        _stock_available: 20,
      }),
    );
  });

  it("refreshes stale active mapping on demand via ensureLhieProductFreshness without bursting", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role-key-for-hkdf-test");
    const { encryptSecret } = await import("../crypto.server");
    const cipher = encryptSecret("lhie_freshness_key_12345");
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "lhie_stale_mapping") {
        return {
          data: {
            product_id: "10000000-0000-4000-8000-000000000011",
            lhie_product_id: "101",
            max_cost_idr: "30000",
          },
          error: null,
        };
      }
      if (fn === "lhie_read_credentials") {
        return {
          data: {
            enabled: true,
            api_key_enc: cipher,
            has_key: true,
            updated_at: "2026-12-01T06:00:00Z",
          },
          error: null,
        };
      }
      if (fn === "check_rate_limit") {
        return { data: { allowed: true }, error: null };
      }
      if (fn === "lhie_record_availability") {
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC: ${fn}`);
    });
    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: { rpc },
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: {
          id: "101",
          name: "Hotmail",
          quantity: 1,
          plan_label: null,
          stock: { available: 20, is_available: true, quantity_available: true },
          quotes: [
            { currency: "IDR", eligible: true, total: "630" },
            { currency: "USD", eligible: false, total: null },
          ],
        },
      }),
    );

    const { ensureLhieProductFreshness } = await import("../lhie-runtime.server");
    const refreshed = await ensureLhieProductFreshness("10000000-0000-4000-8000-000000000011");
    expect(refreshed).toBe(true);
    expect(rpc).toHaveBeenCalledWith(
      "lhie_record_availability",
      expect.objectContaining({
        _product_id: "10000000-0000-4000-8000-000000000011",
        _available: true,
        _stock_available: 20,
      }),
    );
  });

  it("matches redesigned UI contracts and removes manual pilot mapping form in settings.supplier.tsx", () => {
    const ui = readFileSync("src/routes/_authenticated/admin/settings.supplier.tsx", "utf8");
    expect(ui).not.toContain("Mapping produk pilot");
    expect(ui).not.toContain("Simpan mapping");
    expect(ui).not.toContain("Slug produk Ebrystore");
    expect(ui).not.toContain("Batas modal per unit (Rp)");
    expect(ui).toContain("Ambil Produk Lhie");
    expect(ui).toContain("Kalkulator Margin & Simulasi Keuntungan");
    expect(ui).toContain("Harga custom manual untuk");
    expect(ui).toContain("Harga jual custom manual (Rp)");
    expect(ui).toContain("ImageUploader");
    expect(ui).toContain("Aktifkan Pembelian Sekarang");
    expect(ui).toContain('role="tablist"');
    expect(ui).toContain('role="tabpanel"');
    expect(ui).toContain('htmlFor="lhie-api-key"');
    expect(ui).toContain('type={showKey ? "text" : "password"}');
    expect(ui).toContain("aria-pressed={showKey}");
    expect(ui).toContain('autoComplete="new-password"');
    expect(ui).toContain("aria-describedby=");
    expect(ui).toContain("AlertDialog");
    expect(ui).not.toContain("LHIE_STORE_API_KEY");
    expect(ui).not.toContain("—");
  });
});
