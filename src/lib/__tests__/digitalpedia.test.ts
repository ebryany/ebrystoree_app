import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DIGITALPEDIA_DEFAULT_BASE_URL,
  DIGITALPEDIA_MAX_AMOUNT,
  DIGITALPEDIA_MIN_AMOUNT,
  assessDigitalpediaSettlement,
  cancelDigitalpediaDeposit,
  checkDigitalpediaDepositStatus,
  clearDigitalpediaStatusCache,
  computeDigitalpediaUniqueCode,
  createDigitalpediaDeposit,
  digitalpediaConfigFromEnv,
  getDigitalpediaBalance,
  verifyDigitalpediaConnection,
  isSafeDigitalpediaPublicUrl,
  maskDigitalpediaKey,
  normalizeDigitalpediaBaseUrl,
  normalizeDigitalpediaExpiredAt,
  parseStoredDigitalpedia,
  type DigitalpediaConfig,
} from "../digitalpedia.server";

const SAMPLE_CFG: DigitalpediaConfig = {
  source: "database",
  enabled: true,
  topupEnabled: true,
  apiKey: "dp_live_secret_key_1234567890",
  baseUrl: DIGITALPEDIA_DEFAULT_BASE_URL,
};

describe("DigitalPedia H2H QRIS: validasi keamanan & anti-SSRF", () => {
  it("menolak HTTP, localhost, IP privat, dan kredensial di Base URL / qr_image", () => {
    expect(normalizeDigitalpediaBaseUrl("")).toBe("https://pay.digitalpedia.id");
    expect(normalizeDigitalpediaBaseUrl("https://pay.digitalpedia.id/")).toBe(
      "https://pay.digitalpedia.id",
    );
    expect(normalizeDigitalpediaBaseUrl("http://pay.digitalpedia.id")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://localhost:3000")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://127.0.0.1")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://10.0.0.5")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://192.168.1.1")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://169.254.169.254/latest")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://user:pass@pay.digitalpedia.id")).toBeNull();
    expect(normalizeDigitalpediaBaseUrl("https://internal.local")).toBeNull();

    expect(
      isSafeDigitalpediaPublicUrl("https://cdn.jsdelivr.net/gh/images/s2@main/uploads/abc.png"),
    ).toBe(true);
    expect(isSafeDigitalpediaPublicUrl("http://cdn.jsdelivr.net/a.png")).toBe(false);
    expect(isSafeDigitalpediaPublicUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeDigitalpediaPublicUrl("https://127.0.0.1/qr.png")).toBe(false);
  });

  it("menyamarkan API key dan membaca fallback env dengan benar", () => {
    expect(maskDigitalpediaKey("dp_live_secret_key_1234567890")).toBe("dp_liv••••7890");
    expect(maskDigitalpediaKey("")).toBeNull();

    expect(digitalpediaConfigFromEnv({})).toBeNull();
    const fromEnv = digitalpediaConfigFromEnv({
      DIGITALPEDIA_API_KEY: "test_key_999999",
      DIGITALPEDIA_ENABLED: "true",
      DIGITALPEDIA_TOPUP_ENABLED: "false",
    });
    expect(fromEnv?.source).toBe("environment");
    expect(fromEnv?.enabled).toBe(true);
    expect(fromEnv?.topupEnabled).toBe(false);
    expect(fromEnv?.baseUrl).toBe("https://pay.digitalpedia.id");
  });

  it("menghitung kode unik dan normalisasi expired_at (ms, detik, ISO)", () => {
    expect(computeDigitalpediaUniqueCode(50_000, 150, 50_337)).toBe(187);
    expect(computeDigitalpediaUniqueCode(50_000, 150, 50_150)).toBe(0);
    expect(computeDigitalpediaUniqueCode(50_000, 500, 50_000)).toBe(0);

    const msIso = normalizeDigitalpediaExpiredAt(1750000000000);
    expect(msIso).toBe(new Date(1750000000000).toISOString());

    const secIso = normalizeDigitalpediaExpiredAt(1750000000);
    expect(secIso).toBe(new Date(1750000000 * 1000).toISOString());

    const strIso = normalizeDigitalpediaExpiredAt("2026-12-06T00:00:00.000Z");
    expect(strIso).toBe("2026-12-06T00:00:00.000Z");
  });

  it("assessDigitalpediaSettlement fail-closed untuk deposit tak dikenal, nominal beda, dan status non-success", () => {
    const refs = [{ depositId: "DP17500001234567", boundAmount: 50_000 }];

    expect(
      assessDigitalpediaSettlement({
        depositId: "DP17500001234567",
        providerStatus: "success",
        expectedAmount: 50_000,
        issuedRefs: refs,
      }),
    ).toEqual({ ok: true });

    // Status belum success -> tolak
    expect(
      assessDigitalpediaSettlement({
        depositId: "DP17500001234567",
        providerStatus: "pending",
        expectedAmount: 50_000,
        issuedRefs: refs,
      }).ok,
    ).toBe(false);

    // Deposit ID palsu / tidak pernah diterbitkan server -> tolak
    expect(
      assessDigitalpediaSettlement({
        depositId: "DP99999999999999",
        providerStatus: "success",
        expectedAmount: 50_000,
        issuedRefs: refs,
      }).ok,
    ).toBe(false);

    // Nominal tagihan tidak sama dengan nominal yang diikat saat create -> tolak
    expect(
      assessDigitalpediaSettlement({
        depositId: "DP17500001234567",
        providerStatus: "success",
        expectedAmount: 75_000,
        issuedRefs: refs,
      }).ok,
    ).toBe(false);
  });

  it("parseStoredDigitalpedia menolak payload provider lain", () => {
    expect(
      parseStoredDigitalpedia(
        JSON.stringify({ provider: "sennpayy", invoiceId: "inv_1", expiredAt: "2026-12-06" }),
      ),
    ).toBeNull();

    const valid = parseStoredDigitalpedia(
      JSON.stringify({
        provider: "digitalpedia",
        depositId: "DP123",
        references: ["DP123"],
        amount: 50_000,
        fee: 150,
        uniqueCode: 187,
        totalPayment: 50_337,
        total: 50_337,
        payUrl: "",
        qrImageUrl: "https://cdn.jsdelivr.net/gh/images/s2@main/uploads/abc.png",
        expiredAt: "2026-12-06T00:00:00.000Z",
      }),
    );
    expect(valid?.depositId).toBe("DP123");
    expect(valid?.totalPayment).toBe(50_337);
  });
});

describe("DigitalPedia H2H QRIS: kontrak HTTP, cooldown 30 dtk, & error handling", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearDigitalpediaStatusCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("createDigitalpediaDeposit memvalidasi batas Rp500 - Rp1.000.000 dan header x-api-key", async () => {
    const tooSmall = await createDigitalpediaDeposit(SAMPLE_CFG, DIGITALPEDIA_MIN_AMOUNT - 1);
    expect(tooSmall.ok).toBe(false);
    const tooLarge = await createDigitalpediaDeposit(SAMPLE_CFG, DIGITALPEDIA_MAX_AMOUNT + 1);
    expect(tooLarge.ok).toBe(false);

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          deposit: {
            id: "DP17500001234567",
            amount: 50000,
            fee: 150,
            total_payment: 50337,
            qr_image: "https://cdn.jsdelivr.net/gh/images/s2@main/uploads/abc.png",
            status: "pending",
            expired_at: 1750000000000,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    globalThis.fetch = mockFetch as typeof fetch;

    const created = await createDigitalpediaDeposit(SAMPLE_CFG, 50_000);
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.deposit.id).toBe("DP17500001234567");
      expect(created.deposit.amount).toBe(50_000);
      expect(created.deposit.fee).toBe(150);
      expect(created.deposit.uniqueCode).toBe(187);
      expect(created.deposit.totalPayment).toBe(50_337);
    }

    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://pay.digitalpedia.id/api/deposit/create");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe(SAMPLE_CFG.apiKey);
    expect(init.redirect).toBe("error");
  });

  it("checkDigitalpediaDepositStatus mematuhi cooldown 30 detik per deposit_id tanpa spam API", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, status: "pending", message: "Menunggu pembayaran" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            status: "success",
            message: "Deposit berhasil! Saldo bertambah.",
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = mockFetch as typeof fetch;

    const t0 = 1_700_000_000_000;
    const first = await checkDigitalpediaDepositStatus(SAMPLE_CFG, "DP1001", { nowMs: t0 });
    expect(first.ok && first.status === "pending" && !first.cached).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Panggilan kedua 10 detik kemudian: wajib memakai cache cooldown (0 panggilan HTTP baru)
    const second = await checkDigitalpediaDepositStatus(SAMPLE_CFG, "DP1001", {
      nowMs: t0 + 10_000,
    });
    expect(second.ok && second.status === "pending" && second.cached).toBe(true);
    if (second.ok) expect(second.cooldownSecondsLeft).toBe(20);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Setelah >= 30 detik: memanggil API lagi dan mendeteksi status success
    const third = await checkDigitalpediaDepositStatus(SAMPLE_CFG, "DP1001", {
      nowMs: t0 + 31_000,
    });
    expect(third.ok && third.status === "success" && !third.cached).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("cancelDigitalpediaDeposit dan getDigitalpediaBalance menangani sukses & HTTP 401/429 fail-closed", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, balance: 125000 }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, message: "Deposit berhasil dibatalkan" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 429 }));
    globalThis.fetch = mockFetch as typeof fetch;

    const bal = await getDigitalpediaBalance(SAMPLE_CFG);
    expect(bal).toEqual({ ok: true, balance: 125_000 });

    const cancelled = await cancelDigitalpediaDeposit(SAMPLE_CFG, "DP1002");
    expect(cancelled.ok).toBe(true);

    const unauth = await getDigitalpediaBalance(SAMPLE_CFG);
    expect(unauth.ok).toBe(false);
    if (!unauth.ok) expect(unauth.code).toBe("DIGITALPEDIA_UNAUTHORIZED");

    const limited = await createDigitalpediaDeposit(SAMPLE_CFG, 10_000);
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.code).toBe("DIGITALPEDIA_RATE_LIMITED");
      expect(limited.retryable).toBe(true);
    }
  });

  it("verifyDigitalpediaConnection memakai /api/balance bila 200, fallback 404 /api/deposit/status saat /api/balance 401, dan tetap fail-closed untuk kunci salah", async () => {
    const mockFetch = vi
      .fn()
      // 1. Sukses langsung dari /api/balance
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, balance: 250_000 }), { status: 200 }),
      )
      // 2. /api/balance 401 + /api/deposit/status 404 Deposit not found -> valid via probe
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Unauthorized" }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Deposit not found" }), { status: 404 }),
      )
      // 3. /api/balance 401 + /api/deposit/status 401 Invalid API Key -> tetap gagal 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Unauthorized" }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Invalid API Key" }), { status: 401 }),
      )
      // 4. /api/balance 401 + /api/deposit/status 403 -> tetap gagal 403 (fail-closed)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Unauthorized" }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, error: "Suspended" }), { status: 403 }),
      );
    globalThis.fetch = mockFetch as typeof fetch;

    const viaBal = await verifyDigitalpediaConnection(SAMPLE_CFG);
    expect(viaBal).toEqual({ ok: true, balance: 250_000, method: "balance" });

    const viaProbe = await verifyDigitalpediaConnection(SAMPLE_CFG);
    expect(viaProbe).toEqual({ ok: true, balance: null, method: "deposit_status_probe" });

    const invalid = await verifyDigitalpediaConnection(SAMPLE_CFG);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("DIGITALPEDIA_UNAUTHORIZED");

    const suspended = await verifyDigitalpediaConnection(SAMPLE_CFG);
    expect(suspended.ok).toBe(false);
    if (!suspended.ok) expect(suspended.code).toBe("DIGITALPEDIA_FORBIDDEN");
  });
});
