import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { SupabaseFactory } from "../lib/supabase.js";

function createChain(result: { data?: unknown; error?: { message: string } | null; count?: number | null }) {
  const chain: any = {
    select: () => chain,
    insert: () => chain,
    update: () => chain,
    upsert: () => chain,
    delete: () => chain,
    eq: () => chain,
    in: () => chain,
    is: () => chain,
    not: () => chain,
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
  fromMap?: Record<string, { data?: unknown; error?: { message: string } | null; count?: number | null }>;
  rpcMap?: Record<string, { data?: unknown; error?: { message: string } | null }>;
  rpcSpy?: (name: string, args?: Record<string, unknown>) => void;
}): SupabaseFactory {
  const db: any = {
    from: (table: string) => createChain(overrides?.fromMap?.[table] ?? { data: null, error: null }),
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

    const prevKey = process.env.DIGITALPEDIA_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ status: "success" }), {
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
      expect(settleCall?.args?._paid_amount).toBe(50000);
    } finally {
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env.DIGITALPEDIA_API_KEY;
      else process.env.DIGITALPEDIA_API_KEY = prevKey;
    }
  });
});
