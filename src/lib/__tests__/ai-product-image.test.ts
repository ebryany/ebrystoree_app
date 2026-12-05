import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_IMAGE_DEFAULT_BASE_URL,
  AI_IMAGE_DEFAULT_MODELS,
  buildEbrystoreProductImagePrompt,
  maskAiImageKey,
  normalizeAiImageBaseUrl,
  normalizeAiImageModels,
} from "../ai-product-image.server";

// Valid 1x1 PNG pixel encoded in base64 for sharp decoding tests.
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  delete process.env.AI_IMAGE_API_KEY;
  delete process.env.AI_IMAGE_BASE_URL;
  delete process.env.AI_IMAGE_ENABLED;
});

describe("ai-product-image.server helpers & prompt builder", () => {
  it("enforces HTTPS public base URL (anti-SSRF) and masks API keys safely", () => {
    expect(normalizeAiImageBaseUrl("")).toBe(AI_IMAGE_DEFAULT_BASE_URL);
    expect(normalizeAiImageBaseUrl("https://router.ebrystore.my.id/v1///")).toBe(
      "https://router.ebrystore.my.id/v1",
    );
    expect(normalizeAiImageBaseUrl("http://router.ebrystore.my.id/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://127.0.0.1/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://localhost/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://192.168.1.2/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://10.0.0.5/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://user:pass@router.ebrystore.my.id/v1")).toBeNull();
    expect(normalizeAiImageBaseUrl("https://internal.local/v1")).toBeNull();

    expect(maskAiImageKey("")).toBeNull();
    expect(maskAiImageKey("shortkey")).toBe("sk-••••");
    expect(maskAiImageKey("sk-example-secret-123456")).toBe("sk-exa••••3456");
  });

  it("normalizes fallback model lists safely and defaults to 4 configured models", () => {
    expect(normalizeAiImageModels([])).toEqual([...AI_IMAGE_DEFAULT_MODELS]);
    expect(
      normalizeAiImageModels("cx/gpt-image-2.6-flare, bad model!, cx/gpt-image-2.6-flare\ncx/gpt-image-2.5-flare"),
    ).toEqual(["cx/gpt-image-2.6-flare", "cx/gpt-image-2.5-flare"]);
  });

  it("builds Ebrystore promo card prompt for platform products and strips supplier/price for reseller white-label", () => {
    const platformPrompt = buildEbrystoreProductImagePrompt({
      mode: "platform",
      name: "ChatGPT Plus Sharing 20 Hari",
      categoryName: "Akun AI Premium",
      shortDescription: "Akses AI premium untuk belajar, menulis, dan coding harian.",
      sellingPriceIdr: 30000,
      originalPriceIdr: 100000,
    });
    expect(platformPrompt).toContain("Ebrystore");
    expect(platformPrompt).toContain("Pembayaran Aman & Terverifikasi");
    expect(platformPrompt).toContain("ChatGPT Plus Sharing 20 Hari");
    expect(platformPrompt).toContain("Rp30.000");
    expect(platformPrompt).toContain("Normal Rp100.000");
    expect(platformPrompt).toContain("Beli Sekarang");
    expect(platformPrompt).toContain("SHARING");
    expect(platformPrompt).toContain("20 HARI");

    const resellerPrompt = buildEbrystoreProductImagePrompt({
      mode: "reseller",
      name: "Canva Pro 1 Bulan Lhie Store",
      shortDescription: "Desain cepat via Lhie tanpa batas",
      sellingPriceIdr: 25000,
      originalPriceIdr: 50000,
    });
    expect(resellerPrompt.toLowerCase()).not.toContain("lhie");
    expect(resellerPrompt).toContain("Aktivasi Otomatis");
    expect(resellerPrompt).toContain("Do NOT render any numeric price");
    expect(resellerPrompt).not.toContain("Rp25.000");
  });

  it("falls back cleanly across models on 503 and aborts immediately on 401", async () => {
    process.env.AI_IMAGE_API_KEY = "sk-test-valid-key-9999";
    process.env.AI_IMAGE_BASE_URL = "https://router.ebrystore.my.id/v1";

    vi.doMock("@/integrations/supabase/client.server", () => ({
      supabaseAdmin: {
        from: () => ({
          select: () => ({
            in: async () => ({ data: [], error: null }),
          }),
        }),
      },
    }));
    const persistMock = vi.fn().mockResolvedValue({
      ok: true,
      url: "/api/public/catalog-image/products/ai/test-image.webp",
    });
    vi.doMock("../banner-upload.server", () => ({
      persistCatalogImage: persistMock,
    }));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ created: 1, data: [{ b64_json: TINY_PNG_B64 }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { generateEbrystoreProductImage } = await import("../ai-product-image.server");
    const res = await generateEbrystoreProductImage({
      mode: "platform",
      name: "Canva Pro 1 Bulan",
      sellingPriceIdr: 25000,
    });

    expect(res).toMatchObject({
      ok: true,
      url: "/api/public/catalog-image/products/ai/test-image.webp",
      modelUsed: "cx/gpt-image-2.5-flare",
      triedModels: ["cx/gpt-image-2.6-flare", "cx/gpt-image-2.5-flare"],
    });
    expect(persistMock).toHaveBeenCalledWith(expect.any(String), "products/ai", expect.any(Number));

    // Abort immediately on 401 without cycling remaining models
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));
    const unauth = await generateEbrystoreProductImage({
      mode: "reseller",
      name: "Spotify Premium",
    });
    expect(unauth).toMatchObject({
      ok: false,
      triedModels: ["cx/gpt-image-2.6-flare"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("ai-product-image server functions security & hygiene", () => {
  function mockServerFnRuntime(getContext: () => unknown) {
    vi.doMock("@tanstack/react-start", () => ({
      createServerFn: () => {
        let validate: ((input: unknown) => unknown) | undefined;
        const builder = {
          middleware: () => builder,
          validator: (fn: (input: unknown) => unknown) => {
            validate = fn;
            return builder;
          },
          handler:
            (fn: (arg: { data: unknown; context: unknown }) => Promise<unknown>) =>
            async (arg?: { data?: unknown }) => {
              const raw = arg && "data" in arg ? arg.data : undefined;
              const data = validate ? validate(raw) : raw;
              return fn({ data, context: getContext() });
            },
        };
        return builder;
      },
    }));
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({
      requireSupabaseAuth: {},
    }));
  }

  it("enforces fail-closed RBAC and strict Zod schemas on AI image server functions", async () => {
    mockServerFnRuntime(() => ({
      userId: "10000000-0000-4000-8000-000000000088",
      supabase: {},
    }));
    const assertPermission = vi.fn().mockRejectedValue(new Error("FORBIDDEN"));
    vi.doMock("../authz.server", () => ({ assertPermission }));
    vi.doMock("../rate-limit.server", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));

    const { generateProductImageDraft, getAiImageAdminStatus, saveAiImageConfig } = await import(
      "../ai-product-image.functions"
    );

    const statusDenied = await getAiImageAdminStatus();
    expect(statusDenied).toEqual({ forbidden: true });

    const saveDenied = await saveAiImageConfig({
      data: {
        enabled: true,
        baseUrl: "https://router.ebrystore.my.id/v1",
        apiKey: "",
        models: ["cx/gpt-image-2.6-flare"],
        size: "1536x1024",
      },
    });
    expect(saveDenied).toMatchObject({ ok: false });

    await expect(
      saveAiImageConfig({
        data: {
          enabled: true,
          models: ["cx/gpt-image-2.6-flare"],
          size: "1536x1024",
          hackedField: true,
        } as never,
      }),
    ).rejects.toThrow();

    const genDenied = await generateProductImageDraft({
      data: { name: "ChatGPT Plus", mode: "platform" },
    });
    expect(genDenied).toMatchObject({ ok: false });
  });

  it("contains zero hardcoded API keys and zero em dashes in AI image files", () => {
    const files = [
      "src/lib/ai-product-image.server.ts",
      "src/lib/ai-product-image.functions.ts",
      "src/components/admin/ai-image-settings-panel.tsx",
      "src/components/admin/ai-product-image-control.tsx",
    ];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("\u2014");
      expect(content).not.toContain("b5xcgs");
      expect(content).not.toContain("7ba9a5a9");
    }
  });
});
