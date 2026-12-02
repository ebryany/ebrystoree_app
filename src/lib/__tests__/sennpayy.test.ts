import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  assessSennpayySettlement,
  buildSennpayyExternalId,
  detectSennpayyKeyMode,
  isSafeSennpayyPublicUrl,
  maskSennpayyKey,
  normalizeSennpayyBaseUrl,
  normalizeSennpayyCallbackUrl,
  paymentNumberFromSennpayyExternalId,
  topupNumberFromSennpayyExternalId,
  verifySennpayyWebhookSignature,
} from "@/lib/sennpayy.server";

function signWebhook(rawBody: string, timestamp: number, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

describe("SennPayy API v1 security & settlement invariants", () => {
  const secret = "whsec_test_sennpayy_signing_secret_987654321";
  const nowSec = 1_796_200_000;
  const payload = JSON.stringify({
    event: "invoice.paid",
    invoice_id: "inv_12345",
    external_id: "PAY-20261202-000001",
    status: "paid",
    amount: 125000,
    payable_amount: 125042,
    unique_code: 42,
  });

  it("verifies valid HMAC-SHA256 webhook signature over timestamp.rawBody", () => {
    const sig = signWebhook(payload, nowSec - 10, secret);
    const res = verifySennpayyWebhookSignature({
      rawBody: Buffer.from(payload, "utf8"),
      signature: sig,
      timestamp: String(nowSec - 10),
      secret,
      nowSeconds: nowSec,
    });
    expect(res).toEqual({ ok: true, timestamp: nowSec - 10 });
  });

  it("rejects tampered body, wrong secret, malformed hex, and stale/future timestamps", () => {
    const sig = signWebhook(payload, nowSec, secret);

    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(`${payload} `, "utf8"),
        signature: sig,
        timestamp: String(nowSec),
        secret,
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "invalid_signature" });

    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(payload, "utf8"),
        signature: sig,
        timestamp: String(nowSec),
        secret: "wrong_secret",
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "invalid_signature" });

    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(payload, "utf8"),
        signature: "not-hex",
        timestamp: String(nowSec),
        secret,
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "invalid_signature" });

    const oldTs = nowSec - 301;
    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(payload, "utf8"),
        signature: signWebhook(payload, oldTs, secret),
        timestamp: String(oldTs),
        secret,
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "stale_timestamp" });

    const futureTs = nowSec + 305;
    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(payload, "utf8"),
        signature: signWebhook(payload, futureTs, secret),
        timestamp: String(futureTs),
        secret,
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "stale_timestamp" });

    expect(
      verifySennpayyWebhookSignature({
        rawBody: Buffer.from(payload, "utf8"),
        signature: sig,
        timestamp: String(nowSec),
        secret: "",
        nowSeconds: nowSec,
      }),
    ).toEqual({ ok: false, reason: "missing_secret" });
  });

  it("validates exact base amount (tolerating unique_code in payableAmount) and isolates sandbox vs live", () => {
    const issuedRefs = [{ invoiceId: "inv_12345", externalId: "PAY-20261202-000001" }];

    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_12345",
          externalId: "PAY-20261202-000001",
          status: "paid",
          amount: 125000,
          payableAmount: 125042,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "live",
        webhookIsSandbox: false,
      }),
    ).toEqual({ ok: true });

    // Sandbox event MUST NEVER settle an order on a live key
    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_12345",
          externalId: "PAY-20261202-000001",
          status: "paid",
          amount: 125000,
          payableAmount: 125000,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "live",
        webhookIsSandbox: true,
      }),
    ).toEqual({ ok: false, reason: "sandbox event rejected on live key" });

    // Sandbox event is allowed when configured with sp_test_ key
    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_12345",
          externalId: "PAY-20261202-000001",
          status: "paid",
          amount: 125000,
          payableAmount: 125000,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "sandbox",
        webhookIsSandbox: true,
      }),
    ).toEqual({ ok: true });

    // Amount mismatch (underpay or overpay on base amount)
    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_12345",
          externalId: "PAY-20261202-000001",
          status: "paid",
          amount: 124000,
          payableAmount: 124000,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "live",
      }),
    ).toEqual({ ok: false, reason: "amount mismatch" });

    // Foreign reference rejected
    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_other",
          externalId: "PAY-20261202-999999",
          status: "paid",
          amount: 125000,
          payableAmount: 125000,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "live",
      }),
    ).toEqual({ ok: false, reason: "reference not issued" });

    // Non-paid status rejected
    expect(
      assessSennpayySettlement({
        invoice: {
          id: "inv_12345",
          externalId: "PAY-20261202-000001",
          status: "under_review",
          amount: 125000,
          payableAmount: 125000,
        },
        expectedAmount: 125000,
        issuedRefs,
        configMode: "live",
      }),
    ).toEqual({ ok: false, reason: "status under_review" });
  });

  it("parses references, detects key modes, masks secrets, and blocks SSRF/unsafe URLs", () => {
    expect(buildSennpayyExternalId("PAY-20261202-000001", 0)).toBe("PAY-20261202-000001");
    expect(buildSennpayyExternalId("PAY-20261202-000001", 2)).toBe("PAY-20261202-000001-R2");
    expect(paymentNumberFromSennpayyExternalId("PAY-20261202-000001-R3")).toBe(
      "PAY-20261202-000001",
    );
    expect(paymentNumberFromSennpayyExternalId("FOREIGN-123")).toBeNull();
    expect(topupNumberFromSennpayyExternalId("TOP-20261202-000007")).toBe("TOP-20261202-000007");
    expect(topupNumberFromSennpayyExternalId("PAY-20261202-000007")).toBeNull();

    expect(detectSennpayyKeyMode("sp_live_abc123456789")).toBe("live");
    expect(detectSennpayyKeyMode("sp_test_abc123456789")).toBe("sandbox");
    expect(detectSennpayyKeyMode("random_key")).toBe("unknown");
    expect(maskSennpayyKey("sp_live_1234567890abcd")).toBe("sp_live_••••abcd");

    expect(normalizeSennpayyBaseUrl("https://sennpayy.com/api/v1/")).toBe(
      "https://sennpayy.com/api/v1",
    );
    expect(normalizeSennpayyBaseUrl("http://sennpayy.com/api/v1")).toBeNull();
    expect(normalizeSennpayyBaseUrl("https://127.0.0.1/api/v1")).toBeNull();
    expect(normalizeSennpayyBaseUrl("https://169.254.169.254/latest")).toBeNull();
    expect(normalizeSennpayyBaseUrl("https://localhost:3000/api")).toBeNull();
    expect(normalizeSennpayyBaseUrl("https://user:pass@sennpayy.com/api/v1")).toBeNull();

    expect(
      normalizeSennpayyCallbackUrl(
        "https://app.ebrystore.my.id/api/public/payments/webhook/sennpayy",
      ),
    ).toBe("https://app.ebrystore.my.id/api/public/payments/webhook/sennpayy");
    expect(normalizeSennpayyCallbackUrl("http://app.ebrystore.my.id/hook")).toBeNull();
    expect(normalizeSennpayyCallbackUrl("https://192.168.1.10/hook")).toBeNull();

    expect(isSafeSennpayyPublicUrl("https://sennpayy.com/pay/pay-abc")).toBe(true);
    expect(isSafeSennpayyPublicUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeSennpayyPublicUrl("http://sennpayy.com/pay/pay-abc")).toBe(false);
  });

  it("wires webhook fail-closed checks, cron auth, encrypted admin settings, and zero em dashes", () => {
    const webhook = readFileSync("src/routes/api/public/payments/webhook.sennpayy.ts", "utf8");
    const reconcile = readFileSync("src/routes/api/public/jobs/sennpayy-reconcile.ts", "utf8");
    const adminFn = readFileSync("src/lib/sennpayy-admin.functions.ts", "utf8");
    const adminPanel = readFileSync("src/components/admin/sennpayy-settings-panel.tsx", "utf8");
    const adminTxFn = readFileSync("src/lib/admin-transaction.functions.ts", "utf8");
    const websiteSettingsPage = readFileSync(
      "src/routes/_authenticated/admin/settings.website.tsx",
      "utf8",
    );
    const txSettingsPage = readFileSync(
      "src/routes/_authenticated/admin/settings.transactions.tsx",
      "utf8",
    );
    const csp = readFileSync("src/server.ts", "utf8");

    expect(webhook).toContain("request.arrayBuffer()");
    expect(webhook).toContain("verifySennpayyWebhookSignature");
    expect(webhook).toContain("invalid_webhook_signature");
    expect(webhook).toContain("verifyAndSettleSennpayyOrder");
    expect(webhook).toContain("verifyAndSettleSennpayyTopup");
    expect(webhook).toContain("503");

    expect(reconcile).toContain("JOBS_CRON_TOKEN");
    expect(reconcile).toContain("invalid_internal_job_token");

    expect(adminFn).toContain("encryptSecret");
    expect(adminFn).toContain("settings.manage");
    expect(adminFn).toContain("settings.view");
    expect(adminTxFn).toContain('endsWith("_enc")');

    expect(websiteSettingsPage).toContain("<SennpayySettingsPanel />");
    expect(txSettingsPage).toContain("<SennpayySettingsPanel />");
    expect(csp).toContain("https://sennpayy.com");

    for (const [name, src] of [
      ["webhook.sennpayy.ts", webhook],
      ["sennpayy-reconcile.ts", reconcile],
      ["sennpayy-admin.functions.ts", adminFn],
      ["sennpayy-settings-panel.tsx", adminPanel],
    ]) {
      expect(src, `${name} must not contain em dash`).not.toContain("\u2014");
    }
  });
});
