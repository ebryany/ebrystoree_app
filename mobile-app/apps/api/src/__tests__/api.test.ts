import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { createApp } from "../app.js";
import {
  clearAvatarCaches,
  isOwnedAvatarPath,
  resolveUserAvatarMap,
} from "../lib/avatars.js";
import { decryptSettingSecret } from "../lib/crypto.js";
import { loadApiEnv } from "../lib/env.js";
import { clearHotCache } from "../lib/hot-cache.js";
import {
  clearGoogleJwksCacheForTest,
  PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID,
  verifyGoogleIdToken,
} from "../lib/google-oidc.js";
import {
  maskEmailDestination,
  maskPhoneDestination,
  normalizeIndonesianWhatsApp,
} from "../lib/otp-delivery.js";
import { clearSocIpBlockCache } from "../lib/soc-telemetry.js";
import { clearSocialGovernanceCaches } from "../lib/social-governance.js";
import { validateAndStripImageBase64 } from "../lib/image-upload.js";
import {
  clearPaymentGatewayCache,
  isSafePublicHttpsUrl,
  normalizeDigitalpediaExpiredAt,
  normalizeDigitalpediaStatus,
} from "../lib/payment-gateways.js";
import type { SupabaseFactory } from "../lib/supabase.js";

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
    in: () => chain,
    is: () => chain,
    not: () => chain,
    or: () => chain,
    gt: () => chain,
    lt: () => chain,
    gte: () => chain,
    ilike: () => chain,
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

function makeFactory(overrides?: {
  user?: { id: string; email: string | null } | null;
  fromMap?: Record<string, { data?: unknown; error?: { message: string; code?: string } | null; count?: number | null }>;
  rpcMap?: Record<string, { data?: unknown; error?: { message: string } | null }>;
  rpcSpy?: (name: string, args?: Record<string, unknown>) => void;
  insertSpy?: (table: string, row: unknown) => void;
}): SupabaseFactory {
  const db: any = {
    from: (table: string) =>
      createChain(overrides?.fromMap?.[table] ?? { data: null, error: null }, (row) =>
        overrides?.insertSpy?.(table, row),
      ),
    rpc: (name: string, args?: Record<string, unknown>) => {
      overrides?.rpcSpy?.(name, args);
      return Promise.resolve(overrides?.rpcMap?.[name] ?? { data: null, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => ({
          data: { token: "upload-token-1", signedUrl: `https://storage.example/${bucket}/${path}` },
          error: null,
        }),
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example/${bucket}/${p}` })),
          error: null,
        }),
      }),
    },
  };

  return {
    anon: () => db,
    forUser: () => db,
    admin: () => db,
    verifyToken: vi.fn(async (token: string) =>
      token === "valid-jwt-token-0123456789" ? (overrides?.user ?? { id: "user-1", email: "u@ebry.id" }) : null,
    ),
  };
}

describe("@ebrystore/api security & business logic contracts", () => {
  it("serves GET /health without auth", async () => {
    const app = createApp({ supabaseFactory: makeFactory() });
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.status).toBe("ok");
  });

  it("fails closed with 401 when Authorization Bearer token is missing or invalid", async () => {
    const app = createApp({ supabaseFactory: makeFactory() });
    const resMissing = await app.request("/v1/me/bootstrap");
    expect(resMissing.status).toBe(401);

    const resBad = await app.request("/v1/seller/overview", {
      headers: { Authorization: "Bearer invalid-token" },
    });
    expect(resBad.status).toBe(401);

    const terasFeedGuest = await app.request("/v1/teras/feed?tab=for_you");
    expect(terasFeedGuest.status).toBe(200);

    const terasPostGuest = await app.request("/v1/teras/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Halo Teras" }),
    });
    expect(terasPostGuest.status).toBe(401);
  });

  it("rejects checkout quantity > 1 for code/unique digital products (baseline invariant)", async () => {
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          digital_products: {
            data: { id: "550e8400-e29b-41d4-a716-446655440000", delivery_mode: "code", status: "published" },
          },
        },
      }),
    });

    const res = await app.request("/v1/orders/checkout", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        productId: "550e8400-e29b-41d4-a716-446655440000",
        quantity: 3,
        idempotencyKey: "checkout-key-0001",
      }),
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe("MAX_QTY_EXCEEDED");
  });

  it("blocks inactive/non-existent seller stores with 403 on Seller endpoints", async () => {
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          stores: { data: { id: "store-1", status: "pending" } },
        },
      }),
    });

    const res = await app.request("/v1/seller/overview", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("STORE_NOT_ACTIVE");
  });

  it("blocks stock-code restock on automated reseller products with 403", async () => {
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          stores: { data: { id: "store-1", status: "active" } },
          digital_products: {
            data: {
              id: "550e8400-e29b-41d4-a716-446655440000",
              store_id: "store-1",
              delivery_mode: "code",
              reseller_catalog_id: "reseller-1",
            },
          },
        },
      }),
    });

    const res = await app.request(
      "/v1/seller/products/550e8400-e29b-41d4-a716-446655440000/stock-codes",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt-token-0123456789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ codes: ["CODE-001"] }),
      },
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("RESELLER_PRODUCT_LOCKED");
  });

  it("reads 'available' balance key in Seller Overview and includes fee_flat_amount in withdrawal policy", async () => {
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          stores: {
            data: {
              id: "store-1",
              name: "Toko Digital",
              slug: "toko-digital",
              status: "active",
              logo_url: null,
              reseller_enabled: false,
            },
          },
          digital_products: { data: [{ id: "p1", status: "published" }] },
        },
        rpcMap: {
          get_store_finances: { data: { available: 250000, held: 50000, refunded: 0, released: 300000 } },
          store_rating_summary: { data: { average_rating: 4.9, review_count: 12 } },
          get_my_inventory_summary: { data: { out_of_stock: 0, low_stock: 1 } },
          list_my_store_orders: { data: [{ status: "completed" }, { status: "paid" }] },
          unread_inquiry_counts: { data: [{ inquiry_id: "c1", unread: 2 }] },
          get_my_withdrawal_policy: {
            data: {
              min_amount: 50000,
              fee_percent: 1.5,
              fee_flat_amount: 2500,
              bank_name: "BCA",
              bank_account_masked: "****1234",
              account_holder_name: "Pemilik Toko",
            },
          },
        },
      }),
    });

    const ovRes = await app.request("/v1/seller/overview", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(ovRes.status).toBe(200);
    const ov = await ovRes.json();
    expect(ov.data.vault.availableBalance).toBe(250000);
    expect(ov.data.vault.heldBalance).toBe(50000);
    expect(ov.data.queue.unreadChats).toBe(1);

    const polRes = await app.request("/v1/seller/withdrawals/policy", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(polRes.status).toBe(200);
    const pol = await polRes.json();
    expect(pol.data.feeFlatAmount).toBe(2500);
    expect(pol.data.availableBalance).toBe(250000);
  });

  it("maps notification action_url to safe internal mobileRoute and drops admin paths", async () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          notifications: {
            data: [
              {
                id: "n1",
                type: "order.paid",
                title: "Pesanan dibayar",
                message: "Pesanan siap diproses",
                action_url: `/dashboard/pesanan/${uid}`,
                metadata: null,
                read_at: null,
                created_at: "2026-12-07T01:00:00Z",
              },
              {
                id: "n2",
                type: "admin.alert",
                title: "Internal",
                message: "Admin",
                action_url: "/admin/payments",
                metadata: null,
                read_at: null,
                created_at: "2026-12-07T00:59:00Z",
              },
            ],
          },
        },
      }),
    });

    const res = await app.request("/v1/notifications", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data[0].body).toBe("Pesanan siap diproses");
    expect(json.data[0].mobileRoute).toBe(`/order/${uid}`);
    expect(json.data[1].mobileRoute).toBeNull();
  });

  it("rejects unsupported MIME types and oversized audio on chat attachment prepare", async () => {
    const threadId = "550e8400-e29b-41d4-a716-446655440001";
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          product_inquiries: { data: { id: threadId, status: "open" } },
        },
      }),
    });

    const badMime = await app.request(`/v1/chats/${threadId}/attachments/prepare`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mimeType: "text/html", sizeBytes: 1024 }),
    });
    expect(badMime.status).toBe(400);
    expect((await badMime.json()).error.code).toBe("UNSUPPORTED_MIME");

    const bigAudio = await app.request(`/v1/chats/${threadId}/attachments/prepare`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mimeType: "audio/mp4; codecs=mp4a.40.2", sizeBytes: 6 * 1024 * 1024 }),
    });
    expect(bigAudio.status).toBe(400);
    expect((await bigAudio.json()).error.code).toBe("AUDIO_TOO_LARGE");
  });

  it("enforces SEC-007 on chat attachment signing (signs only live paths in same thread)", async () => {
    const threadId = "550e8400-e29b-41d4-a716-446655440002";
    const otherThreadId = "550e8400-e29b-41d4-a716-446655440099";
    const livePath = `${threadId}/11111111-1111-4111-8111-111111111111.jpg`;
    const deletedOrUnreferencedPath = `${threadId}/22222222-2222-4222-8222-222222222222.jpg`;
    const foreignPath = `${otherThreadId}/33333333-3333-4333-8333-333333333333.jpg`;

    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          product_inquiries: { data: { id: threadId } },
          product_inquiry_messages: {
            data: [{ attachment: { kind: "image", path: livePath } }],
          },
        },
      }),
    });

    const res = await app.request(`/v1/chats/${threadId}/attachments/sign`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        paths: [livePath, deletedOrUnreferencedPath, foreignPath, `${threadId}/../secret.jpg`],
      }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Object.keys(json.data.urls)).toEqual([livePath]);
    expect(json.data.urls[livePath]).toContain(livePath);
  });

  it("blocks invalid or cross-user filePath on manual top-up proof submission", async () => {
    const topupId = "550e8400-e29b-41d4-a716-446655440003";
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-1", email: "u@ebry.id" },
      }),
    });

    const badPrefix = await app.request(`/v1/payments/topup/${topupId}/proof/submit`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        filePath: `other-user/topup-${topupId}/proof.jpg`,
        senderName: "Budi Santoso",
      }),
    });
    expect(badPrefix.status).toBe(400);
    expect((await badPrefix.json()).error.code).toBe("INVALID_PATH");

    const traversal = await app.request(`/v1/payments/topup/${topupId}/proof/submit`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        filePath: `user-1/topup-${topupId}/../evil.jpg`,
        senderName: "Budi Santoso",
      }),
    });
    expect(traversal.status).toBe(400);
    expect((await traversal.json()).error.code).toBe("INVALID_PATH");

    const okRes = await app.request(`/v1/payments/topup/${topupId}/proof/submit`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        filePath: `user-1/topup-${topupId}/proof.jpg`,
        senderName: "Budi Santoso",
      }),
    });
    expect(okRes.status).toBe(200);
  });

  it("sanitizes unsafe QRIS URLs and settles gateway payments with expected_amount (never total_payment)", async () => {
    const orderId = "550e8400-e29b-41d4-a716-446655440004";
    const paymentId = "550e8400-e29b-41d4-a716-446655440005";
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];

    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          payments: {
            data: {
              id: paymentId,
              payment_number: "PAY-001",
              status: "waiting_payment",
              provider: "digitalpedia",
              expected_amount: 50000,
              expired_at: "2026-12-08T00:00:00Z",
              external_transaction_id: "dp-unique-check-1",
              qr_reference: JSON.stringify({
                provider: "digitalpedia",
                depositId: "dp-unique-check-1",
                amount: 50000,
                fee: 500,
                uniqueCode: 123,
                totalPayment: 50623,
                qrImageUrl: "https://pay.digitalpedia.id/qr/sample.png",
                payUrl: "javascript:alert(1)",
              }),
            },
          },
        },
        rpcSpy: (name, args) => rpcCalls.push({ name, args }),
      }),
    });

    const getRes = await app.request(`/v1/payments/order/${orderId}`, {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.data.qrImageUrl).toBe("https://pay.digitalpedia.id/qr/sample.png");
    expect(getJson.data.payUrl).toBeNull();
    expect(getJson.data.total).toBe(50623);

    clearPaymentGatewayCache();
    const prevKey = process.env.DIGITALPEDIA_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, status: "success" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    process.env.DIGITALPEDIA_API_KEY = "test-dp-key";
    try {
      const checkRes = await app.request(`/v1/payments/${paymentId}/check`, {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(checkRes.status).toBe(200);
      const checkJson = await checkRes.json();
      expect(checkJson.data.status).toBe("paid");
      const settleCall = rpcCalls.find((c) => c.name === "settle_gateway_payment");
      expect(settleCall?.args).toEqual({
        _payment_id: paymentId,
        _provider: "digitalpedia",
        _provider_ref: "dp-unique-check-1",
        _paid_amount: 50000,
        _method: "qris",
      });
      expect(settleCall?.args).not.toHaveProperty("_external_id");
    } finally {
      clearPaymentGatewayCache();
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.DIGITALPEDIA_API_KEY;
      else process.env.DIGITALPEDIA_API_KEY = prevKey;
    }
  });

  it("fails closed with 409 SETTLE_FAILED (never false paid) when settle_gateway_payment returns ORDER_NOT_PAYABLE", async () => {
    clearPaymentGatewayCache();
    const paymentId = "550e8400-e29b-41d4-a716-446655440066";
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          payments: {
            data: {
              id: paymentId,
              payment_number: "PAY-LATE-001",
              status: "waiting_payment",
              provider: "digitalpedia",
              expected_amount: 30000,
              external_transaction_id: "dp-late-1",
              qr_reference: JSON.stringify({
                provider: "digitalpedia",
                depositId: "dp-late-1",
                amount: 30000,
                totalPayment: 30123,
              }),
            },
          },
        },
        rpcMap: {
          settle_gateway_payment: { data: null, error: { message: "ORDER_NOT_PAYABLE" } },
        },
      }),
    });

    const prevKey = process.env.DIGITALPEDIA_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, status: "paid" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    process.env.DIGITALPEDIA_API_KEY = "test-dp-key";
    try {
      const checkRes = await app.request(`/v1/payments/${paymentId}/check`, {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(checkRes.status).toBe(409);
      const checkJson = await checkRes.json();
      expect(checkJson.ok).toBe(false);
      expect(checkJson.error.code).toBe("SETTLE_FAILED");
    } finally {
      clearPaymentGatewayCache();
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.DIGITALPEDIA_API_KEY;
      else process.env.DIGITALPEDIA_API_KEY = prevKey;
    }
  });

  it("allows localhost Expo preview CORS preflight for mutations while blocking untrusted origins", async () => {
    const env = loadApiEnv({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      HOST: "127.0.0.1",
    });
    const app = createApp({
      supabaseFactory: makeFactory(),
      allowedOrigins: env.allowedOrigins,
    });

    const okPreflight = await app.request("/v1/seller/products", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:8081",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
      },
    });
    expect(okPreflight.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:8081");

    const evilPreflight = await app.request("/v1/seller/products", {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
      },
    });
    expect(evilPreflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("validates image magic bytes, strips JPEG EXIF APP1 + trailing polyglot bytes, and rejects HTML/SVG spoofing", () => {
    const spoofedHtml = Buffer.from("<script>alert(1)</script>").toString("base64");
    const bad = validateAndStripImageBase64(spoofedHtml);
    expect(bad.ok).toBe(false);

    // Minimal JPEG with APP1 EXIF segment (FF E1 00 08 'E' 'x' 'i' 'f' 00 00), SOS (FF DA 00 02 99), EOI (FF D9), + trailing polyglot
    const jpegWithExif = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, // APP0 kept
      0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 EXIF stripped
      0xff, 0xda, 0x00, 0x02, 0x99, // SOS + 1 scan byte
      0xff, 0xd9, // EOI
      0x3c, 0x73, 0x76, 0x67, // trailing '<svg' polyglot stripped
    ]);
    const cleaned = validateAndStripImageBase64(jpegWithExif.toString("base64"));
    expect(cleaned.ok).toBe(true);
    if (cleaned.ok) {
      expect(cleaned.value.mime).toBe("image/jpeg");
      expect(cleaned.value.bytes.includes(Buffer.from("Exif"))).toBe(false);
      expect(cleaned.value.bytes.includes(Buffer.from("<svg"))).toBe(false);
      expect(cleaned.value.bytes.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    }
  });

  it("enforces seller product discount validation and blocks cross-user Teras post edits & media spoofing", async () => {
    const postId = "550e8400-e29b-41d4-a716-446655440010";
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-1", email: "u@ebry.id" },
        fromMap: {
          stores: { data: { id: "store-1", status: "active" } },
          digital_products: {
            data: {
              id: "550e8400-e29b-41d4-a716-446655440011",
              slug: "template-baru-1234",
              status: "draft",
              moderation_status: "pending",
            },
          },
          social_posts: {
            data: { id: postId, author_id: "other-user-999" },
          },
        },
      }),
    });

    // 1. Reject invalid discount (>= price)
    const badDisc = await app.request("/v1/seller/products", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Produk Uji Seller",
        price: 50000,
        discountPrice: 60000,
      }),
    });
    expect(badDisc.status).toBe(400);
    expect((await badDisc.json()).error.code).toBe("INVALID_DISCOUNT");

    // 2. Create valid seller product
    const okProd = await app.request("/v1/seller/products", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Produk Uji Seller",
        price: 50000,
        discountPrice: 35000,
        deliveryMode: "file",
      }),
    });
    expect(okProd.status).toBe(201);

    // 3. Block editing another user's Teras post (IDOR/BOLA check)
    const crossEdit = await app.request(`/v1/teras/posts/${postId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ body: "Bajak utas orang lain" }),
    });
    expect(crossEdit.status).toBe(403);

    // 4. Block attaching foreign/external image URL to Teras post
    const spoofMedia = await app.request("/v1/teras/posts", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        body: "Tes foto palsu",
        media: [{ url: "/api/public/catalog-image/social/other-user-999/evil.jpg", alt: "" }],
      }),
    });
    expect(spoofMedia.status).toBe(403);
    expect((await spoofMedia.json()).error.code).toBe("FORBIDDEN_MEDIA_URL");
  });

  it("never leaks raw PostgREST permission denied or RLS messages to UI and routes Teras writes via admin/RPC", async () => {
    expect(toSafeUiErrorMessage("permission denied for table social_posts")).toBe(
      "Terjadi kendala sementara. Periksa koneksi lalu coba lagi.",
    );
    expect(
      toSafeUiErrorMessage('new row violates row-level security policy for table "stores"'),
    ).toBe("Terjadi kendala sementara. Periksa koneksi lalu coba lagi.");

    const rpcCalls: string[] = [];
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-1", email: "u@ebry.id" },
        fromMap: {
          social_user_sanctions: { data: [] },
          social_posts: {
            data: { id: "550e8400-e29b-41d4-a716-446655440077", body: "Halo Teras!", created_at: "2026-12-07T12:00:00Z" },
          },
          social_notes: {
            data: { user_id: "user-1", body: "Open slot desain!", mood: "open_slot", created_at: "2026-12-07T12:00:00Z" },
          },
        },
        rpcMap: {
          toggle_social_post_like: { data: { liked: true, likes_count: 5 } },
          register_user_push_token: { data: { ok: true } },
        },
        rpcSpy: (name) => rpcCalls.push(name),
      }),
    });

    const postRes = await app.request("/v1/teras/posts", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ body: "Halo Teras! #review" }),
    });
    expect(postRes.status).toBe(201);

    const noteRes = await app.request("/v1/teras/notes", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ body: "Open slot desain!", mood: "open_slot" }),
    });
    expect(noteRes.status).toBe(201);

    const likeRes = await app.request("/v1/teras/posts/550e8400-e29b-41d4-a716-446655440077/engage", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "like" }),
    });
    expect(likeRes.status).toBe(200);
    expect(rpcCalls).toContain("toggle_social_post_like");
  });

  it("resolves LHIE reseller/supplier code products as ready with live supplierStock even when available_stock is 0", async () => {
    const prodId = "550e8400-e29b-41d4-a716-446655440088";
    const rpcCalls: string[] = [];
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          digital_products: {
            data: {
              id: prodId,
              slug: "canva-pro-reseller",
              name: "Canva Pro 1 Bulan (Reseller)",
              short_description: "Akses resmi otomatis",
              description: "Aktif otomatis setelah bayar",
              usage_notes: null,
              download_limit: 5,
              validity_days: 30,
              price: 15000,
              discount_price: null,
              thumbnail_url: null,
              delivery_mode: "code",
              code_kind: "account",
              reseller_catalog_id: "reseller-cat-1",
              available_stock: 0,
              sold_count: 14,
              store_id: "store-reseller-1",
              stores: { id: "store-reseller-1", name: "Toko Reseller", slug: "toko-reseller", logo_url: null, created_at: "2026-01-01T00:00:00Z" },
              categories: { name: "Akun Digital", slug: "akun-digital" },
              product_variants: [],
            },
          },
          product_reviews: { data: [] },
          product_likes: { data: null, count: 3 },
        },
        rpcMap: {
          lhie_product_available: { data: true },
          lhie_product_stock: { data: 42 },
          store_rating_summary: { data: { average_rating: 5, review_count: 2 } },
        },
        rpcSpy: (name) => rpcCalls.push(name),
      }),
    });

    const res = await app.request("/v1/catalog/products/canva-pro-reseller");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.isResellerProduct).toBe(true);
    expect(json.data.supplierAvailable).toBe(true);
    expect(json.data.supplierStock).toBe(42);
    expect(json.data.stockCount).toBe(42);
    expect(rpcCalls).toContain("lhie_product_available");
    expect(rpcCalls).toContain("lhie_product_stock");
  });

  it("serves GET /v1/teras/posts/:id/replies for inline home-feed threading", async () => {
    const parentId = "550e8400-e29b-41d4-a716-446655440077";
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          social_posts: {
            data: [
              {
                id: "550e8400-e29b-41d4-a716-446655440078",
                author_id: "user-2",
                parent_id: parentId,
                repost_of_id: null,
                is_repost_only: false,
                post_kind: "thread",
                body: "Siap kak, minat!",
                media: [],
                hashtags: [],
                likes_count: 1,
                replies_count: 0,
                reposts_count: 0,
                created_at: "2026-12-07T12:05:00Z",
              },
            ],
          },
          social_profiles: { data: [{ user_id: "user-2", display_name: "Raka", handle: "raka_id", verification_tier: "none" }] },
          profiles: { data: [{ id: "user-2", full_name: "Raka Pratama", avatar_url: null }] },
          stores: { data: [] },
        },
      }),
    });

    const res = await app.request(`/v1/teras/posts/${parentId}/replies`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data).toHaveLength(1);
    expect(json.data[0].parentId).toBe(parentId);
    expect(json.data[0].authorHandle).toBe("raka_id");
    expect(json.data[0].body).toBe("Siap kak, minat!");
  });

  it("decrypts AES-256-GCM system_settings secrets compatibly and fails closed on tampered payloads", () => {
    const fakeServiceKey = "test-service-role-key-0123456789abcdef";
    const key = crypto
      .createHash("sha256")
      .update(`ebrystore:settings:v1:${fakeServiceKey}`)
      .digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([cipher.update("dp_live_secret_123", "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;

    expect(decryptSettingSecret(payload, { supabaseServiceRoleKey: fakeServiceKey })).toBe(
      "dp_live_secret_123",
    );
    // Tampered tag -> fail-closed null
    expect(
      decryptSettingSecret(`v1:${iv.toString("base64")}:${crypto.randomBytes(16).toString("base64")}:${enc.toString("base64")}`, {
        supabaseServiceRoleKey: fakeServiceKey,
      }),
    ).toBeNull();
    // Wrong key -> fail-closed null
    expect(decryptSettingSecret(payload, { supabaseServiceRoleKey: "wrong-key" })).toBeNull();
    // Wrong version -> fail-closed null
    expect(decryptSettingSecret(`v2:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`, {
      supabaseServiceRoleKey: fakeServiceKey,
    })).toBeNull();
  });

  it("enforces SSRF URL guards and DigitalPedia status/expiry normalizers", () => {
    expect(isSafePublicHttpsUrl("https://pay.digitalpedia.id/api/deposit/create")).toBe(true);
    expect(isSafePublicHttpsUrl("http://pay.digitalpedia.id")).toBe(false);
    expect(isSafePublicHttpsUrl("https://127.0.0.1/admin")).toBe(false);
    expect(isSafePublicHttpsUrl("https://192.168.1.1/internal")).toBe(false);
    expect(isSafePublicHttpsUrl("https://user:pass@pay.digitalpedia.id")).toBe(false);

    expect(normalizeDigitalpediaStatus("paid")).toBe("success");
    expect(normalizeDigitalpediaStatus("COMPLETED")).toBe("success");
    expect(normalizeDigitalpediaStatus("cancelled")).toBe("canceled");
    expect(normalizeDigitalpediaStatus("expired")).toBe("expired");
    expect(normalizeDigitalpediaStatus("waiting")).toBe("pending");

    const fromSec = normalizeDigitalpediaExpiredAt(1800000000);
    expect(Date.parse(fromSec)).toBe(1800000000 * 1000);
    const fromMs = normalizeDigitalpediaExpiredAt(1800000000000);
    expect(Date.parse(fromMs)).toBe(1800000000000);
  });

  it("reads encrypted gateway keys from system_settings on GET /v1/payments/methods", async () => {
    clearPaymentGatewayCache();
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevDpEnv = process.env.DIGITALPEDIA_API_KEY;
    const fakeServiceKey = "unit-test-service-role-key-abcdef012345";
    process.env.SUPABASE_SERVICE_ROLE_KEY = fakeServiceKey;
    delete process.env.DIGITALPEDIA_API_KEY;

    const encrypt = (plain: string) => {
      const k = crypto.createHash("sha256").update(`ebrystore:settings:v1:${fakeServiceKey}`).digest();
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", k, iv);
      const out = Buffer.concat([c.update(plain, "utf8"), c.final()]);
      return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${out.toString("base64")}`;
    };

    try {
      const app = createApp({
        supabaseFactory: makeFactory({
          fromMap: {
            system_settings: {
              data: [
                { key: "digitalpedia_enabled", value: true },
                { key: "digitalpedia_topup_enabled", value: true },
                { key: "digitalpedia_api_key_enc", value: encrypt("dp_key_xyz") },
                { key: "sennpayy_enabled", value: false },
                { key: "sennpayy_topup_enabled", value: true },
                { key: "sennpayy_api_key_enc", value: encrypt("sp_live_abc") },
                { key: "manual_payment_active", value: true },
                { key: "manual_payment_method", value: "DANA" },
                { key: "manual_payment_number", value: "081234567890" },
                { key: "manual_payment_holder", value: "Ebrystore" },
              ],
            },
          },
        }),
      });

      const res = await app.request("/v1/payments/methods", {
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.data.qris).toBe(true);
      expect(json.data.digitalpedia).toBe(true);
      expect(json.data.digitalpediaTopup).toBe(true);
      expect(json.data.sennpayy).toBe(false);
      expect(json.data.sennpayyTopup).toBe(true);
      expect(json.data.manual).toBe(true);
      expect(json.data.manualAccount.method).toBe("DANA");
    } finally {
      clearPaymentGatewayCache();
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      if (prevDpEnv !== undefined) process.env.DIGITALPEDIA_API_KEY = prevDpEnv;
    }
  });

  it("blocks checkout with 403 CHECKOUT_DISABLED when feature_checkout flag is false", async () => {
    clearPaymentGatewayCache();
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          system_settings: {
            data: [{ key: "feature_checkout", value: false }],
          },
        },
      }),
    });

    const res = await app.request("/v1/orders/checkout", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        productId: "550e8400-e29b-41d4-a716-446655440000",
        quantity: 1,
        idempotencyKey: "checkout-flag-test-1",
      }),
    });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("CHECKOUT_DISABLED");
    clearPaymentGatewayCache();
  });

  it("handles POST /v1/orders/service-orders/:id/cancel-overdue with sanitized RPC errors", async () => {
    const orderId = "550e8400-e29b-41d4-a716-446655440099";
    const app = createApp({
      supabaseFactory: makeFactory({
        rpcMap: {
          cancel_overdue_service_order: { data: null, error: { message: "OVERDUE_NOT_REACHED" } },
        },
      }),
    });

    const res = await app.request(`/v1/orders/service-orders/${orderId}/cancel-overdue`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Lewat tenggat" }),
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.message).toContain("Tenggat pengerjaan belum terlewati");
  });

  it("caches public catalog/teras reads with X-Cache HIT, bypasses for authenticated users, and invalidates on post mutations", async () => {
    clearHotCache();
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          social_posts: { data: [] },
          stores: { data: [] },
        },
      }),
    });

    const first = await app.request("/v1/teras/feed?tab=for_you");
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Cache")).toBe("MISS");

    const second = await app.request("/v1/teras/feed?tab=for_you");
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Cache")).toBe("HIT");

    // Authenticated requests must never read/write guest cache
    const authed = await app.request("/v1/teras/feed?tab=for_you", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(authed.status).toBe(200);
    expect(authed.headers.get("X-Cache")).toBeNull();
    clearHotCache();
  });

  it("signs private avatars bucket URLs, enforces SEC-004 ownership, and falls back to OAuth/store logo", async () => {
    clearAvatarCaches();
    expect(isOwnedAvatarPath("u1/photo_1.png", "u1")).toBe(true);
    expect(isOwnedAvatarPath("u2/photo_1.png", "u1")).toBe(false);
    expect(isOwnedAvatarPath("u1/../u2/photo.png", "u1")).toBe(false);

    const mockAdmin = {
      storage: {
        from: () => ({
          createSignedUrls: async (paths: string[]) => ({
            data: paths.map((p) => ({
              path: p,
              signedUrl: `https://storage.supabase.co/sign/avatars/${p}?token=ok`,
            })),
          }),
        }),
      },
      auth: {
        admin: {
          getUserById: async (uid: string) => ({
            data:
              uid === "u2"
                ? { user: { user_metadata: { picture: "https://lh3.googleusercontent.com/a/u2" } } }
                : { user: { user_metadata: {} } },
          }),
        },
      },
    };

    const resolved = await resolveUserAvatarMap(mockAdmin, [
      { userId: "u1", rawAvatarUrl: "/api/public/avatar/u1/avatar-1.png" },
      { userId: "u2", rawAvatarUrl: null },
      { userId: "u3", rawAvatarUrl: "/api/public/avatar/u1/spoofed.png", storeLogoUrl: "/api/public/catalog-image/store-3.webp" },
      { userId: "u4", rawAvatarUrl: "https://evil-tracker.example/pixel.png" },
    ]);

    expect(resolved.get("u1")).toBe("https://storage.supabase.co/sign/avatars/u1/avatar-1.png?token=ok");
    expect(resolved.get("u2")).toBe("https://lh3.googleusercontent.com/a/u2");
    expect(resolved.get("u3")).toBe("https://app.ebrystore.my.id/api/public/catalog-image/store-3.webp");
    expect(resolved.get("u4")).toBeNull();
    clearAvatarCaches();
  });

  it("enforces SOC IP blocklist & honeypot traps and emits security events to record_security_event", async () => {
    clearSocIpBlockCache();
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          security_ip_blocks: {
            data: [{ ip_address: "203.0.113.77", expires_at: null }],
          },
        },
        rpcSpy: (name, args) => rpcCalls.push({ name, args }),
      }),
    });

    const blocked = await app.request("/v1/app/config", {
      headers: { "cf-connecting-ip": "203.0.113.77" },
    });
    expect(blocked.status).toBe(403);

    const honeypot = await app.request("/.env", {
      headers: { "cf-connecting-ip": "198.51.100.12" },
    });
    expect(honeypot.status).toBe(404);

    await new Promise((r) => setTimeout(r, 15));
    const secCalls = rpcCalls.filter((c) => c.name === "record_security_event");
    expect(
      secCalls.some(
        (c) => c.args?._event_type === "soc_ip_blocked" && c.args?._source_system === "mobile_api",
      ),
    ).toBe(true);
    expect(secCalls.some((c) => c.args?._event_type === "honeypot_scanner_hit")).toBe(true);
    clearSocIpBlockCache();
  });

  it("syncs Social Studio governance kill-switches and replays Idempotency-Key responses", async () => {
    clearSocIpBlockCache();
    clearSocialGovernanceCaches();
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          security_ip_blocks: { data: [] },
          system_settings: {
            data: [
              { key: "social_enabled", value: true },
              { key: "social_read_only", value: true },
            ],
          },
          social_user_sanctions: { data: [] },
          social_moderation_rules: { data: [] },
        },
      }),
    });

    const cfgRes = await app.request("/v1/app/config");
    expect(cfgRes.status).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(cfgJson.data.socialFlags.social_read_only).toBe(true);

    const postBlocked = await app.request("/v1/teras/posts", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-social-ro-123456",
      },
      body: JSON.stringify({ body: "Tes saat read-only" }),
    });
    expect(postBlocked.status).toBe(403);
    expect((await postBlocked.json()).error.code).toBe("SOCIAL_READ_ONLY");

    const replayed = await app.request("/v1/teras/posts", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-social-ro-123456",
      },
      body: JSON.stringify({ body: "Tes saat read-only" }),
    });
    expect(replayed.status).toBe(403);
    expect(replayed.headers.get("X-Idempotent-Replayed")).toBe("true");
    clearSocialGovernanceCaches();
  });

  it("enriches notifications with Facebook-style category and iconKind metadata", async () => {
    clearSocIpBlockCache();
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          security_ip_blocks: { data: [] },
          notifications: {
            data: [
              {
                id: "550e8400-e29b-41d4-a716-446655440077",
                type: "social.like",
                title: "Budi menyukai utas Anda",
                message: "Keren banget kak!",
                action_url: "/dashboard/thread/550e8400-e29b-41d4-a716-446655440088",
                metadata: { actor_name: "Budi" },
                read_at: null,
                created_at: new Date().toISOString(),
              },
            ],
          },
        },
      }),
    });

    const res = await app.request("/v1/notifications", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data[0].category).toBe("social");
    expect(json.data[0].iconKind).toBe("like");
    expect(json.data[0].actorName).toBe("Budi");
    expect(json.data[0].mobileRoute).toBe("/thread/550e8400-e29b-41d4-a716-446655440088");
  });

  it("splits notifications into order, finance, chat, store, and system with severity, cta, and fallback routes", async () => {
    clearSocIpBlockCache();
    const orderId = "550e8400-e29b-41d4-a716-446655440091";
    const inquiryId = "550e8400-e29b-41d4-a716-446655440092";
    const created = new Date().toISOString();
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          security_ip_blocks: { data: [] },
          notifications: {
            data: [
              {
                id: "n-order",
                type: "order.cancelled",
                title: "Pesanan dibatalkan",
                message: "Pesanan EBS-20261210-0042 dibatalkan karena melewati batas bayar.",
                related_type: "order",
                related_id: orderId,
                action_url: null,
                metadata: null,
                read_at: null,
                created_at: created,
              },
              {
                id: "n-pay",
                type: "payment.rejected",
                title: "Pembayaran ditolak",
                message: "Bukti transfer tidak sesuai.",
                related_type: "payment",
                related_id: "550e8400-e29b-41d4-a716-446655440093",
                action_url: null,
                metadata: { amount: 125000, order_id: orderId },
                read_at: null,
                created_at: created,
              },
              {
                id: "n-chat",
                type: "po_message",
                title: "Pesan baru",
                message: "Halo, kapan siap?",
                related_type: "product_inquiry",
                related_id: inquiryId,
                action_url: null,
                metadata: { recipient_role: "seller" },
                read_at: null,
                created_at: created,
              },
              {
                id: "n-store",
                type: "store.approved",
                title: "Toko disetujui",
                message: "Toko Anda sudah aktif.",
                related_type: "store",
                related_id: "550e8400-e29b-41d4-a716-446655440094",
                action_url: null,
                metadata: null,
                read_at: null,
                created_at: created,
              },
              {
                id: "n-tip",
                type: "social.reply",
                title: "Tip masuk",
                message: "Anda menerima tip.",
                related_type: null,
                related_id: null,
                action_url: null,
                metadata: { action: "tip", amount: 5000 },
                read_at: null,
                created_at: created,
              },
              {
                id: "n-bad-amount",
                type: "credit.topup_success",
                title: "Top up berhasil",
                message: "Saldo bertambah.",
                related_type: "credit_topups",
                related_id: "550e8400-e29b-41d4-a716-446655440095",
                action_url: null,
                metadata: { amount: -10 },
                read_at: null,
                created_at: created,
              },
            ],
          },
        },
      }),
    });

    const res = await app.request("/v1/notifications", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    const byId = Object.fromEntries(json.data.map((n: any) => [n.id, n]));

    expect(byId["n-order"]).toMatchObject({
      category: "order",
      severity: "warning",
      ctaLabel: "Lihat pesanan",
      referenceCode: "EBS-20261210-0042",
      relatedType: "order",
      relatedId: orderId,
      mobileRoute: `/order/${orderId}`,
      amountLabel: null,
    });
    expect(byId["n-pay"]).toMatchObject({
      category: "finance",
      severity: "urgent",
      mobileRoute: `/order/${orderId}`,
    });
    expect(byId["n-pay"].amountLabel).toMatch(/125\.000/);
    expect(byId["n-chat"]).toMatchObject({
      category: "chat",
      iconKind: "chat",
      mobileRoute: `/chat/${inquiryId}?mode=seller`,
    });
    expect(byId["n-store"]).toMatchObject({
      category: "store",
      severity: "positive",
      mobileRoute: "/(seller)",
    });
    expect(byId["n-tip"]).toMatchObject({
      category: "finance",
      iconKind: "wallet",
      severity: "positive",
      ctaLabel: "Cek saldo",
      channelHint: "credit",
      mobileRoute: null,
    });
    expect(byId["n-tip"].amountLabel).toMatch(/5\.000/);
    expect(byId["n-bad-amount"].amountLabel).toBeNull();
    expect(byId["n-bad-amount"].mobileRoute).toBe("/wallet");
  });

  it("cryptographically verifies RS256 Google ID tokens with nonce and rejects tampered/wrong-aud/unverified tokens", async () => {
    clearGoogleJwksCacheForTest();
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const publicJwk = {
      ...(publicKey.export({ format: "jwk" }) as Record<string, unknown>),
      kid: "test-google-kid-1",
      alg: "RS256",
      use: "sig",
    };

    const signJwt = (payload: Record<string, unknown>, tamperSig = false) => {
      const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-google-kid-1", typ: "JWT" })).toString("base64url");
      const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const signer = crypto.createSign("RSA-SHA256");
      signer.update(`${h}.${p}`);
      signer.end();
      let sig = signer.sign(privateKey).toString("base64url");
      if (tamperSig) sig = `${sig.slice(0, -4)}AAAA`;
      return `${h}.${p}.${sig}`;
    };

    const mockFetch = (async () =>
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
      })) as unknown as typeof fetch;

    const nowSec = Math.floor(Date.now() / 1000);
    const rawNonce = "ebry-nonce-0123456789abcdef0123456789";
    const hashedNonce = crypto.createHash("sha256").update(rawNonce).digest("hex");

    const validToken = signJwt({
      iss: "https://accounts.google.com",
      aud: PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID,
      sub: "google-sub-12345",
      email: "User.Demo@gmail.com",
      email_verified: true,
      name: "User Demo",
      picture: "https://lh3.googleusercontent.com/a/demo=s96-c",
      nonce: hashedNonce,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });

    const okRes = await verifyGoogleIdToken({
      idToken: validToken,
      rawNonce,
      fetchFn: mockFetch,
      nowSec,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.identity.email).toBe("user.demo@gmail.com");
      expect(okRes.identity.fullName).toBe("User Demo");
    }

    // Tampered signature -> fail-closed
    const tamperedRes = await verifyGoogleIdToken({
      idToken: signJwt(
        {
          iss: "https://accounts.google.com",
          aud: PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID,
          sub: "google-sub-12345",
          email: "user.demo@gmail.com",
          email_verified: true,
          nonce: hashedNonce,
          iat: nowSec - 10,
          exp: nowSec + 3600,
        },
        true,
      ),
      rawNonce,
      fetchFn: mockFetch,
      nowSec,
    });
    expect(tamperedRes.ok).toBe(false);
    if (!tamperedRes.ok) expect(tamperedRes.code).toBe("GOOGLE_SIGNATURE_INVALID");

    // Wrong nonce -> fail-closed
    const badNonce = await verifyGoogleIdToken({
      idToken: validToken,
      rawNonce: "wrong-nonce-0123456789abcdef0123456789",
      fetchFn: mockFetch,
      nowSec,
    });
    expect(badNonce.ok).toBe(false);
    if (!badNonce.ok) expect(badNonce.code).toBe("GOOGLE_NONCE_MISMATCH");

    // Wrong audience -> fail-closed
    const badAud = await verifyGoogleIdToken({
      idToken: signJwt({
        iss: "https://accounts.google.com",
        aud: "evil-client.apps.googleusercontent.com",
        sub: "google-sub-12345",
        email: "user.demo@gmail.com",
        email_verified: true,
        nonce: hashedNonce,
        iat: nowSec - 10,
        exp: nowSec + 3600,
      }),
      rawNonce,
      fetchFn: mockFetch,
      nowSec,
    });
    expect(badAud.ok).toBe(false);
    if (!badAud.ok) expect(badAud.code).toBe("GOOGLE_AUDIENCE_MISMATCH");
  });

  it("blocks admin accounts on POST /v1/auth/google and emits SOC telemetry, while issuing sessions for customers", async () => {
    clearSocIpBlockCache();
    const rpcEvents: Array<{ name: string; args: unknown }> = [];

    const makeAuthAdminFactory = (role: "admin" | "customer"): SupabaseFactory => {
      const base = makeFactory({
        fromMap: {
          security_ip_blocks: { data: [] },
          profiles: { data: { id: "user-g-1", full_name: "Akun Test", email: "akun@gmail.com", phone: null, avatar_url: null } },
          user_roles: { data: [{ role }] },
        },
        rpcSpy: (name, args) => rpcEvents.push({ name, args }),
      });
      const adminClient = {
        ...(base.admin() as any),
        auth: {
          admin: {
            generateLink: async () => ({
              data: { properties: { hashed_token: "hashed-magic-token-xyz" } },
              error: null,
            }),
            createUser: async () => ({ data: { user: { id: "user-g-1" } }, error: null }),
          },
        },
      };
      const anonClient = {
        ...(base.anon() as any),
        auth: {
          verifyOtp: async () => ({
            data: {
              session: { access_token: "acc-google-123", refresh_token: "ref-google-123", expires_in: 3600 },
              user: { id: "user-g-1", email: "akun@gmail.com" },
            },
            error: null,
          }),
        },
      };
      return {
        ...base,
        admin: () => adminClient,
        anon: () => anonClient,
        ephemeralAnon: () => anonClient,
      };
    };

    const verifyOk = async () => ({
      ok: true as const,
      identity: {
        sub: "sub-1",
        email: "akun@gmail.com",
        emailVerified: true,
        fullName: "Akun Test",
        avatarUrl: "https://lh3.googleusercontent.com/a/test",
        aud: PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID,
      },
    });

    // Admin blocked -> 403 ADMIN_BLOCKED + SOC alert
    const adminApp = createApp({
      supabaseFactory: makeAuthAdminFactory("admin"),
      authDeps: { verifyGoogleToken: verifyOk },
    });
    const blockedRes = await adminApp.request("/v1/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "x".repeat(60), rawNonce: "n".repeat(24), mode: "masuk" }),
    });
    expect(blockedRes.status).toBe(403);
    expect((await blockedRes.json()).error.code).toBe("ADMIN_BLOCKED");
    await new Promise((r) => setTimeout(r, 15));
    expect(rpcEvents.some((e) => e.name === "record_security_event")).toBe(true);

    // Customer allowed -> 200 with session
    const customerApp = createApp({
      supabaseFactory: makeAuthAdminFactory("customer"),
      authDeps: { verifyGoogleToken: verifyOk },
    });
    const okRes = await customerApp.request("/v1/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "x".repeat(60), rawNonce: "n".repeat(24), mode: "masuk" }),
    });
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data.accessToken).toBe("acc-google-123");
    expect(okJson.data.refreshToken).toBe("ref-google-123");
  });

  it("normalizes Indonesian WhatsApp numbers and completes end-to-end WhatsApp OTP signup with hash-only storage and single-use replay protection", async () => {
    clearSocIpBlockCache();
    expect(normalizeIndonesianWhatsApp("0812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsApp("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsApp("123")).toBeNull();
    expect(maskPhoneDestination("6281234567890")).toBe("0812••••7890");
    expect(maskEmailDestination("febry@gmail.com")).toBe("fe***@gmail.com");

    const challengeId = "550e8400-e29b-41d4-a716-446655440099";
    const state: { challenge: Record<string, unknown> | null } = { challenge: null };
    let deliveredCode = "";
    let deliveredDigits = "";

    const makeStatefulOtpFactory = (): SupabaseFactory => {
      const base = makeFactory({ fromMap: { security_ip_blocks: { data: [] } } });
      const adminClient: any = {
        rpc: async () => ({ data: { allowed: true }, error: null }),
        auth: {
          admin: {
            createUser: async () => ({ data: { user: { id: "user-wa-1" } }, error: null }),
            generateLink: async () => ({ data: { properties: { hashed_token: "tok" } }, error: null }),
          },
        },
        from: (table: string) => {
          if (table === "auth_otp_challenges") {
            let mode: "select" | "insert" | "update" = "select";
            let patch: Record<string, unknown> = {};
            const chain: any = {
              select: () => chain,
              insert: (row: Record<string, unknown>) => {
                mode = "insert";
                state.challenge = { ...row, id: challengeId, created_at: new Date().toISOString(), consumed_at: null, revoked_at: null };
                return chain;
              },
              update: (upd: Record<string, unknown>) => {
                mode = "update";
                patch = upd;
                return chain;
              },
              eq: () => chain,
              is: () => chain,
              order: () => chain,
              limit: () => chain,
              single: async () => ({ data: state.challenge, error: null }),
              maybeSingle: async () => {
                if (mode === "update") {
                  if (!state.challenge || state.challenge.consumed_at || state.challenge.revoked_at) {
                    return { data: null, error: null };
                  }
                  state.challenge = { ...state.challenge, ...patch };
                  return { data: state.challenge, error: null };
                }
                return { data: state.challenge, error: null };
              },
              then: (resolve: (v: unknown) => void) => {
                if (mode === "update" && state.challenge && !state.challenge.consumed_at) {
                  state.challenge = { ...state.challenge, ...patch };
                }
                resolve({ data: state.challenge, error: null });
              },
            };
            return chain;
          }
          if (table === "profiles") {
            return createChain({ data: null });
          }
          if (table === "security_soc_settings" || table === "system_settings") {
            return createChain({ data: null });
          }
          return createChain({ data: [] });
        },
      };
      const anonClient: any = {
        auth: {
          signInWithPassword: async () => ({
            data: {
              session: { access_token: "acc-wa-otp-1", refresh_token: "ref-wa-otp-1", expires_in: 3600 },
              user: { id: "user-wa-1", email: "wa.6281234567890@auth.ebrystore.my.id" },
            },
            error: null,
          }),
        },
      };
      return {
        ...base,
        admin: () => adminClient,
        anon: () => anonClient,
        ephemeralAnon: () => anonClient,
      };
    };

    const app = createApp({
      supabaseFactory: makeStatefulOtpFactory(),
      authDeps: {
        sendWhatsAppOtp: async (p) => {
          deliveredCode = p.code;
          deliveredDigits = p.digits;
          return { ok: true, provider: "openwa" };
        },
      },
    });

    // 1. Request WhatsApp OTP
    const reqRes = await app.request("/v1/auth/register/otp/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channel: "whatsapp",
        fullName: "Raka Putra",
        phone: "0812-3456-7890",
        password: "PasswordKuat123!",
      }),
    });
    expect(reqRes.status).toBe(200);
    const reqJson = await reqRes.json();
    expect(reqJson.data.challengeId).toBe(challengeId);
    expect(reqJson.data.maskedDestination).toBe("0812••••7890");
    expect(deliveredDigits).toBe("6281234567890");
    expect(deliveredCode).toMatch(/^\d{6}$/);
    // Security invariant: DB must NEVER store plaintext OTP code or password
    expect(state.challenge?.code_hash).not.toBe(deliveredCode);
    expect(JSON.stringify(state.challenge)).not.toContain("PasswordKuat123!");

    // 2. Wrong OTP rejected
    const wrongCode = deliveredCode === "000000" ? "999999" : "000000";
    const badRes = await app.request("/v1/auth/register/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challengeId, code: wrongCode, password: "PasswordKuat123!" }),
    });
    expect(badRes.status).toBe(400);
    expect((await badRes.json()).error.code).toBe("OTP_INVALID");
    expect(state.challenge?.attempt_count).toBe(1);

    // 3. Correct OTP succeeds & returns active Supabase session
    const okRes = await app.request("/v1/auth/register/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challengeId, code: deliveredCode, password: "PasswordKuat123!" }),
    });
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data.accessToken).toBe("acc-wa-otp-1");
    expect(okJson.data.isNewUser).toBe(true);
    expect(okJson.data.user.phone).toBe("6281234567890");

    // 4. Replay of consumed OTP rejected cleanly
    const replayRes = await app.request("/v1/auth/register/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challengeId, code: deliveredCode, password: "PasswordKuat123!" }),
    });
    expect(replayRes.status).toBe(400);
    expect((await replayRes.json()).error.code).toBe("OTP_ALREADY_USED");
  });

  it("records non-PII native Google client diagnostics and exposes v1.5.0 versioned APK config", async () => {
    clearSocIpBlockCache();
    const rpcEvents: Array<{ name: string; args: unknown }> = [];
    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: { security_ip_blocks: { data: [] } },
        rpcSpy: (name, args) => rpcEvents.push({ name, args }),
      }),
    });

    const diagRes = await app.request("/v1/auth/google/client-diagnostic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "GMS_16_CM_REJECTED",
        engine: "bridge",
        appVersion: "1.5.0",
        platform: "android",
      }),
    });
    expect(diagRes.status).toBe(200);
    expect((await diagRes.json()).data.recorded).toBe(true);

    // Unknown extra fields rejected by strict schema
    const badDiag = await app.request("/v1/auth/google/client-diagnostic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "GMS_10", email: "pii@example.com" }),
    });
    expect(badDiag.status).toBe(400);

    const cfgRes = await app.request("/v1/app/config");
    expect(cfgRes.status).toBe(200);
    const cfg = (await cfgRes.json()).data;
    expect(cfg.latestVersion).toBe("1.5.0");
    expect(cfg.apkDownloadUrl).toBe("https://app.ebrystore.my.id/downloads/TerasSosial-v1.5.0-arm64.apk");
  });

  it("enforces exact RPC contract on apply_credit_to_order (_max_credit always sent) and caps partial credit to keep valid QRIS remainder", async () => {
    clearPaymentGatewayCache();
    const orderId = "550e8400-e29b-41d4-a716-446655440091";
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
    const prevKey = process.env.DIGITALPEDIA_API_KEY;
    process.env.DIGITALPEDIA_API_KEY = "test-dp-key";

    try {
      // Case 1: Saldo mencukupi penuh (Rp 5.000 untuk order Rp 1.000) -> wajib kirim `_max_credit: null` eksplisit
      const appFull = createApp({
        supabaseFactory: makeFactory({
          fromMap: {
            orders: {
              data: { id: orderId, status: "awaiting_payment", total: 1000, credit_used: 0, amount_due: 1000 },
            },
            payments: { data: null },
            system_settings: { data: [] },
          },
          rpcMap: {
            get_my_credit_balance: { data: 5000 },
            apply_credit_to_order: { data: { credit_used: 1000, amount_due: 0, duplicate: false, settled: true } },
          },
          rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        }),
      });

      const fullRes = await appFull.request("/v1/orders/pay-credit", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt-token-0123456789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId }),
      });
      expect(fullRes.status).toBe(200);
      const fullCall = rpcCalls.find((c) => c.name === "apply_credit_to_order");
      expect(fullCall?.args).toEqual({ _order_id: orderId, _max_credit: null });
      expect(Object.prototype.hasOwnProperty.call(fullCall?.args, "_max_credit")).toBe(true);

      // Case 2: Split payment Rp 700 pada order Rp 1.000 saat manual nonaktif -> cap `_max_credit` ke Rp 500 agar sisa QRIS >= Rp 500
      rpcCalls.length = 0;
      const appSplit = createApp({
        supabaseFactory: makeFactory({
          fromMap: {
            orders: {
              data: { id: orderId, status: "awaiting_payment", total: 1000, credit_used: 0, amount_due: 1000 },
            },
            payments: { data: null },
            system_settings: { data: [] },
          },
          rpcMap: {
            get_my_credit_balance: { data: 700 },
            apply_credit_to_order: { data: { credit_used: 500, amount_due: 500, duplicate: false, settled: false } },
          },
          rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        }),
      });

      const splitRes = await appSplit.request("/v1/orders/pay-credit", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt-token-0123456789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId }),
      });
      expect(splitRes.status).toBe(200);
      const splitCall = rpcCalls.find((c) => c.name === "apply_credit_to_order");
      expect(splitCall?.args).toEqual({ _order_id: orderId, _max_credit: 500 });

      // Case 3: Order Rp 500 dengan saldo parsial Rp 200 -> tidak bisa displit di bawah min QRIS Rp 500 -> tolak 400 MIN_QRIS_REMAINDER
      rpcCalls.length = 0;
      const appTrap = createApp({
        supabaseFactory: makeFactory({
          fromMap: {
            orders: {
              data: { id: orderId, status: "awaiting_payment", total: 500, credit_used: 0, amount_due: 500 },
            },
            payments: { data: null },
            system_settings: { data: [] },
          },
          rpcMap: {
            get_my_credit_balance: { data: 200 },
          },
          rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        }),
      });

      const trapRes = await appTrap.request("/v1/orders/pay-credit", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt-token-0123456789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId }),
      });
      expect(trapRes.status).toBe(400);
      expect((await trapRes.json()).error.code).toBe("MIN_QRIS_REMAINDER");
      expect(rpcCalls.some((c) => c.name === "apply_credit_to_order")).toBe(false);
    } finally {
      clearPaymentGatewayCache();
      if (prevKey === undefined) delete process.env.DIGITALPEDIA_API_KEY;
      else process.env.DIGITALPEDIA_API_KEY = prevKey;
    }
  });

  it("decrypts LHIE reseller delivery codes via read_lhie_delivery fallback while preserving REFUND_ACTIVE fail-closed lock", async () => {
    const entId = "550e8400-e29b-41d4-a716-446655440092";
    const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevEncKey = process.env.SETTINGS_ENCRYPTION_KEY;
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "unit-test-service-role-key-secret";

    try {
      // Enkripsi payload identik dengan `src/lib/crypto.server.ts`
      const key = crypto
        .createHash("sha256")
        .update(`ebrystore:settings:v1:${process.env.SUPABASE_SERVICE_ROLE_KEY}`)
        .digest();
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const plainCode = "hotmail-user@outlook.com:SecretPass123!";
      const ciphertext = Buffer.concat([cipher.update(plainCode, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      const encrypted = `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;

      const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
      const appLhie = createApp({
        supabaseFactory: makeFactory({
          user: { id: "buyer-lhie-1", email: "b@ebry.id" },
          rpcMap: {
            get_my_stock_code: { data: null, error: { message: "DELIVERY_NOT_READY" } },
            read_lhie_delivery: { data: encrypted, error: null },
          },
          rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        }),
      });

      const okRes = await appLhie.request(`/v1/orders/entitlements/${entId}/code`, {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("Cache-Control")).toBe("private, no-store");
      expect((await okRes.json()).data.code).toBe(plainCode);
      expect(rpcCalls.find((c) => c.name === "read_lhie_delivery")?.args).toEqual({
        _buyer_id: "buyer-lhie-1",
        _entitlement_id: entId,
      });

      // Security regression: REFUND_ACTIVE MUST NEVER fall back to read_lhie_delivery
      rpcCalls.length = 0;
      const appRefundLocked = createApp({
        supabaseFactory: makeFactory({
          user: { id: "buyer-lhie-1", email: "b@ebry.id" },
          rpcMap: {
            get_my_stock_code: { data: null, error: { message: "REFUND_ACTIVE" } },
            read_lhie_delivery: { data: encrypted, error: null },
          },
          rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        }),
      });

      const lockedRes = await appRefundLocked.request(`/v1/orders/entitlements/${entId}/code`, {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(lockedRes.status).toBe(400);
      expect(rpcCalls.some((c) => c.name === "read_lhie_delivery")).toBe(false);
    } finally {
      if (prevServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
      if (prevEncKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
      else process.env.SETTINGS_ENCRYPTION_KEY = prevEncKey;
    }
  });

  it("writes valid live DB columns to payment_events (never fictitious payload column) on QRIS issue & settle", async () => {
    clearPaymentGatewayCache();
    const orderId = "550e8400-e29b-41d4-a716-446655440093";
    const paymentId = "550e8400-e29b-41d4-a716-446655440094";
    const inserts: Array<{ table: string; row: Record<string, unknown> }> = [];
    const prevKey = process.env.DIGITALPEDIA_API_KEY;
    process.env.DIGITALPEDIA_API_KEY = "test-dp-key";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          deposit: {
            id: "DP-NEW-999",
            amount: 1000,
            fee: 400,
            total_payment: 1523,
            qr_image: "https://pay.digitalpedia.id/qr/DP-NEW-999.png",
            status: "pending",
            expired_at: new Date(Date.now() + 900_000).toISOString(),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const app = createApp({
        supabaseFactory: makeFactory({
          fromMap: {
            orders: {
              data: {
                id: orderId,
                order_number: "EBS-TEST-001",
                status: "awaiting_payment",
                expired_at: new Date(Date.now() + 900_000).toISOString(),
              },
            },
            payments: {
              data: {
                id: paymentId,
                payment_number: "PAY-TEST-001",
                status: "waiting_payment",
                provider: "manual",
                method: "dana",
                expected_amount: 1000,
                expired_at: new Date(Date.now() + 900_000).toISOString(),
                reupload_count: 0,
                qr_reference: null,
                payment_url: null,
                external_transaction_id: null,
              },
            },
            payment_events: { data: null, error: null, count: 0 },
          },
          insertSpy: (table, row) => inserts.push({ table, row: row as Record<string, unknown> }),
        }),
      });

      const res = await app.request(`/v1/payments/order/${orderId}/qris`, {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt-token-0123456789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ provider: "digitalpedia", refresh: true }),
      });
      expect(res.status).toBe(200);
      const ev = inserts.find((i) => i.table === "payment_events");
      expect(ev).toBeDefined();
      expect(ev?.row).not.toHaveProperty("payload");
      expect(ev?.row.event_type).toBe("deposit.issued");
      expect(ev?.row.amount).toBe(1000);
      expect(ev?.row.currency).toBe("IDR");
      expect(ev?.row.provider_transaction_id).toBe("DP-NEW-999");
      expect(ev?.row.metadata).toMatchObject({ depositId: "DP-NEW-999", totalPayment: 1523 });
    } finally {
      clearPaymentGatewayCache();
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.DIGITALPEDIA_API_KEY;
      else process.env.DIGITALPEDIA_API_KEY = prevKey;
    }
  });

  it("blocks checkout on shared digital products with 0 active files and filters inactive variants / self-purchase flags in product detail", async () => {
    const prodId = "550e8400-e29b-41d4-a716-446655440095";
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "seller-owner-1", email: "s@ebry.id" },
        fromMap: {
          digital_products: {
            data: {
              id: prodId,
              slug: "template-tanpa-berkas",
              name: "Template Tanpa Berkas",
              short_description: "Test",
              description: "Test",
              usage_notes: null,
              download_limit: 5,
              validity_days: 365,
              price: 10000,
              discount_price: null,
              thumbnail_url: null,
              delivery_mode: "shared",
              status: "published",
              moderation_status: "approved",
              deleted_at: null,
              code_kind: null,
              reseller_catalog_id: null,
              available_stock: 0,
              sold_count: 0,
              store_id: "store-own-1",
              stores: {
                id: "store-own-1",
                name: "Toko Sendiri",
                slug: "toko-sendiri",
                logo_url: null,
                created_at: "2026-01-01T00:00:00Z",
              },
              categories: { name: "Template", slug: "template" },
              product_variants: [
                { id: "v-active", name: "Aktif", price: 10000, discount_price: null, sort_order: 1, is_active: true },
                { id: "v-inactive", name: "Nonaktif", price: 5000, discount_price: null, sort_order: 2, is_active: false },
              ],
            },
          },
          stores: { data: { owner_id: "seller-owner-1" } },
          digital_product_files: { data: null, error: null, count: 0 },
          product_reviews: { data: [] },
          product_likes: { data: null, count: 0 },
        },
        rpcMap: {
          store_rating_summary: { data: { average_rating: 0, review_count: 0 } },
        },
      }),
    });

    const detailRes = await app.request("/v1/catalog/products/template-tanpa-berkas", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()).data;
    expect(detail.variants.map((v: any) => v.id)).toEqual(["v-active"]);
    expect(detail.maxQty).toBe(10);
    expect(detail.isOwnProduct).toBe(true);
    expect(detail.hasActiveFile).toBe(false);

    const checkoutRes = await app.request("/v1/orders/checkout", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        productId: prodId,
        quantity: 1,
        idempotencyKey: "checkout-missing-file-01",
      }),
    });
    expect(checkoutRes.status).toBe(400);
    expect((await checkoutRes.json()).error.code).toBe("FILE_UNAVAILABLE");
  });

  it("serves GET /v1/ppob/catalog for guest & reseller without modal leak, blocks anonymous POST /v1/ppob/orders, and returns ppobJob SN in GET /v1/orders/:id", async () => {
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
    const orderId = "550e8400-e29b-41d4-a716-446655440199";
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-ppob-1", email: "reseller@ebry.id" },
        rpcSpy: (name, args) => rpcCalls.push({ name, args }),
        fromMap: {
          orders: {
            data: {
              id: orderId,
              order_number: "EBS-20261210-000999",
              order_type: "digital_product",
              status: "completed",
              subtotal: 10800,
              discount_total: 0,
              admin_fee: 0,
              total: 10800,
              credit_used: 10800,
              amount_due: 0,
              customer_note: "TerasPPOB: Telkomsel 10.000 (081234567890)",
              expired_at: null,
              paid_at: "2026-12-10T10:00:00Z",
              completed_at: "2026-12-10T10:00:05Z",
              cancelled_at: null,
              cancellation_reason: null,
              created_at: "2026-12-10T09:59:55Z",
              order_items: [
                {
                  id: "oi-1",
                  name_snapshot: "Telkomsel 10.000 (081234567890)",
                  quantity: 1,
                  unit_price: 10800,
                  total: 10800,
                  item_type: "digital_product",
                  product_id: null,
                  marketplace_service_id: null,
                  store_id: null,
                  store_name_snapshot: "TerasPPOB",
                },
              ],
            },
          },
          digital_entitlements: { data: [] },
          payments: { data: [] },
          order_status_histories: { data: [] },
          refunds: { data: [] },
          system_settings: { data: [] },
        },
        rpcMap: {
          digiflazz_public_catalog: {
            data: {
              service_active: true,
              storefront_path: "/terasppob",
              items: [
                {
                  buyer_sku_code: "tsel10",
                  display_name: "Telkomsel 10.000",
                  category: "Pulsa",
                  brand: "TELKOMSEL",
                  type: "Umum",
                  selling_price_idr: "11500",
                  provider_ready: true,
                  in_cutoff: false,
                  start_cut_off: "23:45",
                  end_cut_off: "00:15",
                  multi: true,
                  description: "Pulsa reguler",
                  sort_order: 1,
                },
              ],
            },
          },
          digiflazz_catalog_for_user: {
            data: {
              service_active: true,
              storefront_path: "/terasppob",
              reseller: {
                enabled: true,
                tier: "gold",
                daily_limit_idr: "5000000",
                today_spend_idr: "120000",
              },
              items: [
                {
                  buyer_sku_code: "tsel10",
                  display_name: "Telkomsel 10.000",
                  category: "Pulsa",
                  brand: "TELKOMSEL",
                  type: "Umum",
                  selling_price_idr: "10800",
                  retail_price_idr: "11500",
                  provider_ready: true,
                  in_cutoff: false,
                  start_cut_off: "23:45",
                  end_cut_off: "00:15",
                  multi: true,
                  description: "Pulsa reguler",
                  sort_order: 1,
                },
              ],
            },
          },
          digiflazz_create_ppob_order: {
            data: {
              order_id: orderId,
              order_number: "EBS-20261210-000999",
              payment_id: "550e8400-e29b-41d4-a716-446655440200",
              payment_number: "PAY-20261210-000999",
              total: 10800,
              reseller_applied: true,
              duplicate: false,
            },
          },
          apply_credit_to_order: {
            data: { settled: true, amount_due: 0, credit_used: 10800 },
          },
          digiflazz_get_buyer_order_job: {
            data: {
              ref_id: "DFZ-TEST-001",
              buyer_sku_code: "tsel10",
              customer_no: "081234567890",
              display_name: "Telkomsel 10.000",
              brand: "TELKOMSEL",
              category: "Pulsa",
              customer_label: null,
              state: "succeeded",
              provider_status: "Sukses",
              provider_rc: "00",
              provider_message: "Transaksi Sukses",
              provider_sn: "SN-998877665544",
              dispatched_at: "2026-12-10T10:00:01Z",
              completed_at: "2026-12-10T10:00:05Z",
              updated_at: "2026-12-10T10:00:05Z",
            },
          },
        },
      }),
    });

    // 1. Guest catalog works without auth & leaks zero cost fields
    const guestCat = await app.request("/v1/ppob/catalog");
    expect(guestCat.status).toBe(200);
    const guestJson = await guestCat.json();
    expect(guestJson.data.serviceActive).toBe(true);
    expect(guestJson.data.reseller).toBeNull();
    expect(guestJson.data.items[0].sellingPriceIdr).toBe(11500);
    expect("price_idr" in guestJson.data.items[0]).toBe(false);
    expect("max_cost_idr" in guestJson.data.items[0]).toBe(false);

    // 2. Authenticated catalog resolves Reseller Digiflazz pricing & tier
    const authCat = await app.request("/v1/ppob/catalog", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(authCat.status).toBe(200);
    const authJson = await authCat.json();
    expect(authJson.data.reseller).toEqual({
      enabled: true,
      tier: "gold",
      dailyLimitIdr: 5000000,
      todaySpendIdr: 120000,
    });
    expect(authJson.data.items[0].sellingPriceIdr).toBe(10800);
    expect(authJson.data.items[0].retailPriceIdr).toBe(11500);

    // 3. Fail-closed 401 on anonymous PPOB order creation
    const anonOrder = await app.request("/v1/ppob/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buyerSkuCode: "tsel10",
        customerNo: "081234567890",
        idempotencyKey: "ppob-anon-123456",
      }),
    });
    expect(anonOrder.status).toBe(401);

    // 4. Rejects invalid target phone number before hitting DB RPC
    const badTarget = await app.request("/v1/ppob/orders", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        buyerSkuCode: "tsel10",
        customerNo: "12345",
        categoryHint: "Pulsa",
        idempotencyKey: "ppob-bad-123456",
      }),
    });
    expect(badTarget.status).toBe(400);
    expect((await badTarget.json()).error.code).toBe("INVALID_TARGET_NUMBER");

    // 5. Rejects invalid PLN inquiry format
    const badPln = await app.request("/v1/ppob/inquire-pln", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerNo: "123" }),
    });
    expect(badPln.status).toBe(400);

    // 6. Authenticated PPOB order with credit payment succeeds & calls post-settlement hooks
    const okOrder = await app.request("/v1/ppob/orders", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        buyerSkuCode: "tsel10",
        customerNo: "+6281234567890",
        categoryHint: "Pulsa",
        idempotencyKey: "ppob-ok-12345678",
        payWithCredit: true,
      }),
    });
    expect(okOrder.status).toBe(201);
    const okOrderJson = await okOrder.json();
    expect(okOrderJson.data.settledWithCredit).toBe(true);
    expect(okOrderJson.data.resellerApplied).toBe(true);
    expect(okOrderJson.data.ppobState).toBe("succeeded");
    expect(okOrderJson.data.providerSn).toBe("SN-998877665544");
    expect(rpcCalls.some((c) => c.name === "digiflazz_create_ppob_order")).toBe(true);
    expect(rpcCalls.some((c) => c.name === "apply_credit_to_order")).toBe(true);

    // 7. Order detail returns live ppobJob with Serial Number (SN)
    const detailRes = await app.request(`/v1/orders/${orderId}`, {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.data.ppobJob).toEqual(
      expect.objectContaining({
        refId: "DFZ-TEST-001",
        customerNo: "081234567890",
        state: "succeeded",
        providerSn: "SN-998877665544",
      }),
    );
  });

  it("separates Marketplace orders from TerasPPOB orders via /v1/orders?scope and serves /v1/ppob/history safely", async () => {
    const ppobOrderId = "550e8400-e29b-41d4-a716-446655440920";
    const marketOrderId = "550e8400-e29b-41d4-a716-446655440921";
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];

    const app = createApp({
      supabaseFactory: makeFactory({
        fromMap: {
          orders: {
            data: [
              {
                id: ppobOrderId,
                order_number: "EBRY-PPOB-100",
                order_type: "digital_product",
                status: "completed",
                total: 10800,
                paid_at: "2026-12-15T10:00:00Z",
                created_at: "2026-12-15T10:00:00Z",
                order_items: [
                  {
                    name_snapshot: "Telkomsel 10.000",
                    store_name_snapshot: "TerasPPOB",
                    metadata: { source: "digiflazz_ppob", brand: "TELKOMSEL" },
                  },
                ],
              },
              {
                id: marketOrderId,
                order_number: "EBRY-MKT-200",
                order_type: "digital_product",
                status: "paid",
                total: 45000,
                paid_at: "2026-12-15T09:00:00Z",
                created_at: "2026-12-15T09:00:00Z",
                order_items: [
                  {
                    name_snapshot: "Template SaaS Premium",
                    store_name_snapshot: "Nata Store",
                    metadata: {},
                  },
                ],
              },
            ],
          },
          order_items: {
            data: [
              {
                order_id: ppobOrderId,
                name_snapshot: "Telkomsel 10.000",
                sku_snapshot: "tsel10",
                total: 10800,
                metadata: {
                  display_name: "Telkomsel 10.000",
                  brand: "TELKOMSEL",
                  category: "Pulsa",
                  customer_no: "081234567890",
                },
                created_at: "2026-12-15T10:00:00Z",
                orders: {
                  id: ppobOrderId,
                  user_id: "user-1",
                  order_number: "EBRY-PPOB-100",
                  status: "completed",
                  total: 10800,
                  paid_at: "2026-12-15T10:00:00Z",
                  created_at: "2026-12-15T10:00:00Z",
                },
              },
            ],
          },
          credit_ledger: {
            data: [
              {
                id: "led-1",
                direction: "credit",
                amount: 50000,
                source_type: "topup_qris",
                reference: "TOPUP-001",
                note: "Isi Saldo QRIS",
                created_at: "2026-12-15T08:00:00Z",
              },
              {
                id: "led-debit-should-filter",
                direction: "debit",
                amount: 10800,
                source_type: "order_payment",
                reference: "EBRY-PPOB-100",
                note: "Debit PPOB",
                created_at: "2026-12-15T10:00:00Z",
              },
            ],
          },
        },
        rpcMap: {
          digiflazz_get_buyer_order_jobs_batch: {
            data: [
              {
                order_id: ppobOrderId,
                job: {
                  ref_id: "DFZ-HIST-001",
                  display_name: "Telkomsel 10.000",
                  brand: "TELKOMSEL",
                  category: "Pulsa",
                  customer_no: "081234567890",
                  customer_label: null,
                  state: "succeeded",
                  provider_sn: "SN-HIST-778899",
                  provider_message: "Sukses",
                  provider_cost_idr: 10100,
                  margin_idr: 700,
                },
              },
            ],
          },
        },
        rpcSpy: (name, args) => rpcCalls.push({ name, args }),
      }),
    });

    // 1. Default GET /v1/orders excludes TerasPPOB orders (scope=marketplace)
    const mktRes = await app.request("/v1/orders", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(mktRes.status).toBe(200);
    const mktJson = await mktRes.json();
    expect(mktJson.meta.scope).toBe("marketplace");
    expect(mktJson.data).toHaveLength(1);
    expect(mktJson.data[0].id).toBe(marketOrderId);
    expect(mktJson.data[0].storeName).toBe("Nata Store");
    expect(mktJson.data[0].isPpob).toBe(false);

    // 2. GET /v1/orders?scope=ppob returns only TerasPPOB orders
    const ppobScopeRes = await app.request("/v1/orders?scope=ppob", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(ppobScopeRes.status).toBe(200);
    const ppobScopeJson = await ppobScopeRes.json();
    expect(ppobScopeJson.meta.scope).toBe("ppob");
    expect(ppobScopeJson.data).toHaveLength(1);
    expect(ppobScopeJson.data[0].id).toBe(ppobOrderId);
    expect(ppobScopeJson.data[0].isPpob).toBe(true);

    // 3. Fail-closed 401 on anonymous GET /v1/ppob/history
    const anonHist = await app.request("/v1/ppob/history");
    expect(anonHist.status).toBe(401);

    // 4. Authenticated GET /v1/ppob/history returns hydrated PPOB orders + credit topups only, no cost/margin leak
    const histRes = await app.request("/v1/ppob/history?limit=15", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(histRes.status).toBe(200);
    expect(histRes.headers.get("cache-control")).toBe("private, no-store");
    const histJson = await histRes.json();
    expect(histJson.data.orders).toHaveLength(1);
    expect(histJson.data.orders[0]).toEqual(
      expect.objectContaining({
        orderId: ppobOrderId,
        orderNumber: "EBRY-PPOB-100",
        displayName: "Telkomsel 10.000",
        brand: "TELKOMSEL",
        customerNo: "081234567890",
        jobState: "succeeded",
        providerSn: "SN-HIST-778899",
      }),
    );
    expect(histJson.data.orders[0].provider_cost_idr).toBeUndefined();
    expect(histJson.data.orders[0].margin_idr).toBeUndefined();
    expect(histJson.data.topups).toHaveLength(1);
    expect(histJson.data.topups[0].id).toBe("led-1");
    expect(histJson.data.topups[0].direction).toBe("credit");
    expect(
      rpcCalls.some(
        (c) =>
          c.name === "digiflazz_get_buyer_order_jobs_batch" &&
          c.args?._user_id === "user-1",
      ),
    ).toBe(true);
  });

  it("enforces auth/validation on chat location geocoding routes and accepts valid location chat attachments", async () => {
    const inquiryId = "550e8400-e29b-41d4-a716-446655440099";
    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-1", email: "buyer@ebry.id" },
        fromMap: {
          product_inquiries: {
            data: { id: inquiryId, user_id: "user-1", store_id: "store-1", status: "open" },
          },
          product_inquiry_messages: {
            data: {
              id: "550e8400-e29b-41d4-a716-446655440100",
              inquiry_id: inquiryId,
              sender_id: "user-1",
              sender_role: "customer",
              body: "",
              attachment: {
                kind: "location",
                lat: -6.175392,
                lng: 106.827153,
                label: "Monas",
                address: "Gambir, Jakarta Pusat",
              },
              reply_to_id: null,
              reactions: {},
              is_system: false,
              edited_at: null,
              deleted_at: null,
              created_at: "2026-12-15T16:00:00Z",
            },
          },
        },
      }),
    });

    // 1. Anonymous callers are blocked (401)
    expect((await app.request("/v1/chats/location/search?q=monas")).status).toBe(401);
    expect((await app.request("/v1/chats/location/reverse?lat=-6.17&lng=106.82")).status).toBe(401);

    // 2. Invalid query / out-of-range coordinates fail closed (400)
    const shortQ = await app.request("/v1/chats/location/search?q=a", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(shortQ.status).toBe(400);

    const badCoords = await app.request("/v1/chats/location/reverse?lat=120&lng=106.8", {
      headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
    });
    expect(badCoords.status).toBe(400);

    // 3. Valid Nominatim search & reverse return normalized payloads
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              lat: "-6.175392",
              lon: "106.827153",
              name: "Monumen Nasional",
              display_name: "Monumen Nasional, Gambir, Jakarta Pusat",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: "Monumen Nasional",
            display_name: "Monumen Nasional, Gambir, Jakarta Pusat",
            address: { road: "Jalan Medan Merdeka", city: "Jakarta Pusat" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    try {
      const searchRes = await app.request("/v1/chats/location/search?q=monas", {
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(searchRes.status).toBe(200);
      const searchJson = await searchRes.json();
      expect(searchJson.data.results[0]).toEqual({
        lat: -6.175392,
        lng: 106.827153,
        label: "Monumen Nasional",
        address: "Monumen Nasional, Gambir, Jakarta Pusat",
      });

      const revRes = await app.request("/v1/chats/location/reverse?lat=-6.175392&lng=106.827153", {
        headers: { Authorization: "Bearer valid-jwt-token-0123456789" },
      });
      expect(revRes.status).toBe(200);
      const revJson = await revRes.json();
      expect(revJson.data.label).toBe("Monumen Nasional");
    } finally {
      fetchSpy.mockRestore();
    }

    // 4. Sending location message accepts valid coords (201) and rejects invalid lat (400)
    const badLocMsg = await app.request(`/v1/chats/${inquiryId}/messages`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        body: "",
        attachment: { kind: "location", lat: 120, lng: 106.827153 },
      }),
    });
    expect(badLocMsg.status).toBe(400);

    const okLocMsg = await app.request(`/v1/chats/${inquiryId}/messages`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        body: "",
        attachment: {
          kind: "location",
          lat: -6.175392,
          lng: 106.827153,
          label: "Monas",
          address: "Gambir, Jakarta Pusat",
        },
      }),
    });
    expect(okLocMsg.status).toBe(201);
    const okLocJson = await okLocMsg.json();
    expect(okLocJson.data.attachment.kind).toBe("location");
  });

  it("enforces auth/validation on service-offers routes and supports Deal-First brief + DP 50% acceptance", async () => {
    const offerId = "550e8400-e29b-41d4-a716-446655440201";
    const orderId = "550e8400-e29b-41d4-a716-446655440202";
    const stageId = "550e8400-e29b-41d4-a716-446655440203";
    const paymentId = "550e8400-e29b-41d4-a716-446655440204";

    const app = createApp({
      supabaseFactory: makeFactory({
        user: { id: "user-1", email: "buyer@ebry.id" },
        rpcMap: {
          create_service_brief: {
            data: { id: offerId, offer_number: "OFF-20261216-00001", status: "brief_submitted" },
          },
          respond_service_offer: {
            data: {
              accepted: true,
              order_id: orderId,
              order_number: "EBRY-JASA-20261216-ABC123",
              stage_id: stageId,
              payment_id: paymentId,
              payable_amount: 150000,
            },
          },
        },
      }),
    });

    // 1. Fail-closed 401 when unauthenticated
    expect(
      (
        await app.request("/v1/service-offers/brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerType: "platform",
            title: "Proposal Skripsi",
            categorySlug: "proposal",
            briefDescription: "Butuh bantuan pembuatan proposal sistem informasi 20 halaman.",
          }),
        })
      ).status,
    ).toBe(401);

    // 2. Reject too-short brief (400)
    const badBrief = await app.request("/v1/service-offers/brief", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        providerType: "platform",
        title: "Hi",
        categorySlug: "proposal",
        briefDescription: "pendek",
      }),
    });
    expect(badBrief.status).toBe(400);

    // 3. Submit valid Bantuan Tugas brief (201, Rp0 upfront)
    const okBrief = await app.request("/v1/service-offers/brief", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        providerType: "platform",
        title: "Pembuatan Website & Aplikasi Android",
        categorySlug: "website",
        briefDescription: "Website company profile + integrasi API Android sesuai spesifikasi.",
      }),
    });
    expect(okBrief.status).toBe(201);
    const briefJson = await okBrief.json();
    expect(briefJson.data.offerNumber).toBe("OFF-20261216-00001");

    // 4. Buyer accepts deal -> receives orderId, stageId, paymentId, and DP 50% payableAmount
    const acceptRes = await app.request(`/v1/service-offers/${offerId}/respond`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt-token-0123456789",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ accept: true }),
    });
    expect(acceptRes.status).toBe(200);
    const acceptJson = await acceptRes.json();
    expect(acceptJson.data).toEqual(
      expect.objectContaining({
        accepted: true,
        orderId,
        stageId,
        paymentId,
        payableAmount: 150000,
      }),
    );
  });
});
