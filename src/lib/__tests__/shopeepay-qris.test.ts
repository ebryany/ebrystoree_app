import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildDynamicQrisPayload,
  clampExpiryMinutes,
  clampMaxAmount,
  computeEmvCrc16,
  isValidStaticQrisString,
  maskSecretPreview,
  normalizeShopeepayQrisBaseUrl,
  parseEmvQrisTlvs,
  SHOPEEPAY_QRIS_DEFAULT_BASE_URL,
  SHOPEEPAY_QRIS_DEFAULT_MAX_AMOUNT,
} from "../shopeepay-qris.server";
import {
  buildOrderQrisFailoverOrder,
  buildTopupFailoverOrder,
  isGatewayDegraded,
  recordGatewayOutcome,
} from "../payment-gateway-health.server";

function readSource(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), "utf8");
}

function makeSampleStaticQris(includeExistingAmount = false): string {
  const parts = [
    "000201",
    "010211",
    "26300014ID.CO.SHOPEE.WWW0206000001",
    "52045499",
    "5303360",
    ...(includeExistingAmount ? ["540510000"] : []),
    "5802ID",
    "5909EBRYSTORE",
    "6007JAKARTA",
    "6304",
  ].join("");
  return `${parts}${computeEmvCrc16(parts)}`;
}

describe("ShopeePay QRIS Mutasi (0% MDR UMI) — EMVCo QRIS & Security", () => {
  it("memvalidasi QRIS statis EMVCo & menolak payload korup atau CRC tidak cocok", () => {
    const valid = makeSampleStaticQris(false);
    expect(isValidStaticQrisString(valid)).toBe(true);

    const tamperedCrc = `${valid.slice(0, -4)}0000`;
    expect(isValidStaticQrisString(tamperedCrc)).toBe(false);
    expect(isValidStaticQrisString("https://evil.example/qris")).toBe(false);
    expect(isValidStaticQrisString("")).toBe(false);
    expect(isValidStaticQrisString("0002010102")).toBe(false);
  });

  it("membangun QRIS dinamis Tag 01=12 + Tag 54 nominal tepat + Tag 63 CRC16 valid", () => {
    const staticQris = makeSampleStaticQris(true);
    const dynamic = buildDynamicQrisPayload(staticQris, 25_347);
    expect(dynamic).not.toBeNull();
    expect(isValidStaticQrisString(dynamic!)).toBe(true);

    const tlvs = parseEmvQrisTlvs(dynamic!);
    expect(tlvs).not.toBeNull();
    const tag01 = tlvs!.find((t) => t.tag === "01");
    const tag54s = tlvs!.filter((t) => t.tag === "54");
    const tag63 = tlvs!.find((t) => t.tag === "63");

    expect(tag01?.value).toBe("12");
    expect(tag54s).toHaveLength(1);
    expect(tag54s[0]?.value).toBe("25347");
    expect(tag63?.value).toMatch(/^[0-9A-F]{4}$/);

    // Tolak nominal ilegal (fail-closed throw)
    expect(() => buildDynamicQrisPayload(staticQris, 0)).toThrow("INVALID_PAYABLE_AMOUNT");
    expect(() => buildDynamicQrisPayload(staticQris, -100)).toThrow("INVALID_PAYABLE_AMOUNT");
    expect(() => buildDynamicQrisPayload(staticQris, 12.5)).toThrow("INVALID_PAYABLE_AMOUNT");
  });

  it("memblokir SSRF pada Base URL sidecar dan hanya mengizinkan loopback VPS atau HTTPS publik", () => {
    expect(normalizeShopeepayQrisBaseUrl("")).toBe(SHOPEEPAY_QRIS_DEFAULT_BASE_URL);
    expect(normalizeShopeepayQrisBaseUrl("http://127.0.0.1:3045/")).toBe("http://127.0.0.1:3045");
    expect(normalizeShopeepayQrisBaseUrl("https://qris.ebrystore.my.id/")).toBe(
      "https://qris.ebrystore.my.id",
    );

    // Wajib ditolak (fail-closed anti-SSRF & anti-DNS-rebinding)
    expect(normalizeShopeepayQrisBaseUrl("http://localhost:3045")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("http://qris.ebrystore.my.id")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("http://10.0.0.5:3045")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("http://169.254.169.254:80")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("https://192.168.1.10")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("http://172.16.0.2:3045")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("http://127.0.0.1:80")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("https://user:secret@qris.ebrystore.my.id")).toBeNull();
    expect(normalizeShopeepayQrisBaseUrl("ftp://127.0.0.1:3045")).toBeNull();
  });

  it("membatasi nilai konfigurasi numerik dan menutupi rahasia pada preview admin", () => {
    expect(clampMaxAmount(undefined)).toBe(SHOPEEPAY_QRIS_DEFAULT_MAX_AMOUNT);
    expect(clampMaxAmount(500)).toBe(10_000);
    expect(clampMaxAmount(999_000_000)).toBe(10_000_000);
    expect(clampExpiryMinutes(undefined)).toBe(15);
    expect(clampExpiryMinutes(1)).toBe(5);
    expect(clampExpiryMinutes(120)).toBe(30);
    expect(maskSecretPreview("supersecretapikey12345")).toBe("supe••••2345");
    expect(maskSecretPreview("short")).toBe("••••••••");
  });
});

describe("ShopeePay QRIS Mutasi — Auto-Failover & UMI Cap", () => {
  it("memprioritaskan shopeepay_qris untuk nominal <= Rp500.000 dan auto-failover di atas batas", () => {
    // Pastikan status sehat di awal
    recordGatewayOutcome("shopeepay_qris", true, 120);
    recordGatewayOutcome("digitalpedia", true, 150);
    recordGatewayOutcome("sennpayy", true, 180);

    const underCap = buildTopupFailoverOrder({
      requested: "shopeepay_qris",
      enabled: { shopeepayQris: true, digitalpedia: true, sennpayy: true, sumopod: true },
      amount: 100_000,
      shopeepayQrisMaxAmount: 500_000,
    });
    expect(underCap).toEqual(["shopeepay_qris", "digitalpedia", "sennpayy", "sumopod"]);

    const exactCap = buildOrderQrisFailoverOrder({
      requested: "shopeepay_qris",
      enabled: {
        shopeepayQris: true,
        digitalpedia: true,
        sennpayy: true,
        sumopod: true,
        shopeepay: true,
      },
      amount: 500_000,
      shopeepayQrisMaxAmount: 500_000,
    });
    expect(exactCap[0]).toBe("shopeepay_qris");

    const overCap = buildTopupFailoverOrder({
      requested: "shopeepay_qris",
      enabled: { shopeepayQris: true, digitalpedia: true, sennpayy: true, sumopod: true },
      amount: 750_000,
      shopeepayQrisMaxAmount: 500_000,
    });
    expect(overCap).toEqual(["digitalpedia", "sennpayy", "sumopod"]);
    expect(overCap).not.toContain("shopeepay_qris");
  });

  it("menurunkan prioritas shopeepay_qris otomatis ketika gateway degraded (>=2 kegagalan berturut-turut)", () => {
    recordGatewayOutcome("digitalpedia", true, 100);
    recordGatewayOutcome("shopeepay_qris", false, 500, "TOKEN_EXPIRED");
    recordGatewayOutcome("shopeepay_qris", false, 500, "TOKEN_EXPIRED");
    expect(isGatewayDegraded("shopeepay_qris")).toBe(true);

    const failover = buildTopupFailoverOrder({
      requested: "shopeepay_qris",
      enabled: { shopeepayQris: true, digitalpedia: true, sennpayy: true, sumopod: false },
      amount: 50_000,
    });
    expect(failover[0]).toBe("digitalpedia");
    expect(failover[failover.length - 1]).toBe("shopeepay_qris");

    // Pulih kembali setelah 1 panggilan sukses
    recordGatewayOutcome("shopeepay_qris", true, 90);
    expect(isGatewayDegraded("shopeepay_qris")).toBe(false);
    const recovered = buildTopupFailoverOrder({
      requested: "shopeepay_qris",
      enabled: { shopeepayQris: true, digitalpedia: true, sennpayy: true, sumopod: false },
      amount: 50_000,
    });
    expect(recovered[0]).toBe("shopeepay_qris");
  });
});

describe("ShopeePay QRIS Mutasi — Invarian Keamanan, DB & Ledger", () => {
  it("migrasi SQL menegakkan RLS, REVOKE anon/authenticated, unique active payable_amount, & idempotensi mutation_id", () => {
    const sql = readSource(
      "supabase/migrations/20261218010000_shopeepay_qris_mutation_gateway.sql",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.qris_mutation_reservations");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.qris_mutation_reservations FROM PUBLIC, anon, authenticated",
    );
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS idx_qris_mut_res_active_amount");
    expect(sql).toContain("WHERE status = 'pending'");
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS idx_qris_mut_res_mutation_id");
    expect(sql).toContain("WHERE mutation_id IS NOT NULL");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path = public, pg_temp");
    expect(sql).toContain("'shopeepay_qris'");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.allocate_qris_mutation_reservation");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.claim_qris_mutation_reservation");
  });

  it("pelunasan selalu meneruskan nominal pokok (bukan payable_amount + kode unik) ke ledger", () => {
    const src = readSource("src/lib/shopeepay-qris.server.ts");
    expect(src).toContain("_paid_amount: expectedBase");
    expect(src).toContain("settleCreditTopup");
    expect(src).toContain('const CFG_CACHE_NS = "shopeepay-qris-cfg"');

    // Pastikan namespace rahasia tidak pernah masuk cache Valkey L2
    const cacheSrc = readSource("src/lib/server-cache.server.ts");
    expect(cacheSrc).not.toContain("shopeepay-qris-cfg");
  });

  it("endpoint admin memakai Zod strict, RBAC, rate limit fail-closed, & write_audit_log", () => {
    const adminSrc = readSource("src/lib/shopeepay-qris-admin.functions.ts");
    expect(adminSrc).toContain(".strict()");
    expect(adminSrc).toContain("assertPermission");
    expect(adminSrc).toContain('ctx.supabase.rpc("write_audit_log"');
    expect(adminSrc).not.toContain('supabaseAdmin.rpc("write_audit_log"');
    expect(adminSrc).toContain("shopeepay_qris.test");
    expect(adminSrc).toContain("shopeepay_qris.rotate");

    const rlSrc = readSource("src/lib/rate-limit.server.ts");
    expect(rlSrc).toContain('"shopeepay_qris.test"');
    expect(rlSrc).toContain('"shopeepay_qris.rotate"');
  });

  it("endpoint cron rekonsiliasi fail-closed dengan authorizeInternalCronRequest & recordSecurityEvent", () => {
    const cronSrc = readSource("src/routes/api/public/jobs/shopeepay-qris-reconcile.ts");
    expect(cronSrc).toContain("authorizeInternalCronRequest");
    expect(cronSrc).toContain("recordSecurityEvent");
    expect(cronSrc).toContain("statusCode: 401");
    expect(cronSrc).toContain('json({ ok: false, error: "unauthorized" }, 401)');
  });

  it("panel admin ShopeePay QRIS bebas em-dash, bebas Sparkles, dan memakai token desain resmi", () => {
    const panelSrc = readSource("src/components/admin/shopeepay-qris-settings-panel.tsx");
    expect(panelSrc).not.toContain("\u2014");
    expect(panelSrc).not.toContain("Sparkles");
    expect(panelSrc).not.toMatch(/\b(emerald|teal|sky|violet|indigo)-\d{2,3}\b/);
  });
});
