import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

import {
  checkBlockedIp,
  getLiveTelemetrySnapshot,
  isHoneypotPath,
  normalizeIpAddress,
  recordHoneypotHit,
  recordHttpRequestTelemetry,
  removeInMemoryIpBlock,
  resetLiveTelemetryForTest,
  setInMemoryIpBlock,
  setInMemorySocSettingsForTest,
} from "../live-security-telemetry.server";
import {
  resolveTurnstileExpectedHostnames,
  verifyTurnstileToken,
} from "../turnstile.server";
import { checkPwnedPassword, formatPwnedPasswordError } from "../hibp-password.server";
import { shouldDispatchBySeverity } from "../security-telegram.server";
import { buildSecurityTxtDocument } from "../../routes/[.well-known]/security[.]txt";

describe("SOC Real-Time Telemetry, DDoS Detector & Honeypot", () => {
  beforeEach(() => {
    resetLiveTelemetryForTest();
  });

  it("mengenali jalur Honeypot scanner dan membiarkan jalur sah lewat", () => {
    expect(isHoneypotPath("/.env")).toBe(true);
    expect(isHoneypotPath("/.env.production")).toBe(true);
    expect(isHoneypotPath("/wp-login.php")).toBe(true);
    expect(isHoneypotPath("/phpmyadmin/index.php")).toBe(true);
    expect(isHoneypotPath("/.git/config")).toBe(true);
    expect(isHoneypotPath("/xmlrpc.php")).toBe(true);

    expect(isHoneypotPath("/")).toBe(false);
    expect(isHoneypotPath("/auth")).toBe(false);
    expect(isHoneypotPath("/.well-known/security.txt")).toBe(false);
    expect(isHoneypotPath("/as/see/securityserv")).toBe(false);
  });

  it("memblokir IP eksternal secara instan namun menolak pemblokiran loopback", () => {
    setInMemoryIpBlock("203.0.113.45", "Test DDoS", Date.now() + 60_000);
    expect(checkBlockedIp("203.0.113.45").blocked).toBe(true);
    expect(checkBlockedIp("::ffff:203.0.113.45").blocked).toBe(true);

    // Loopback tidak pernah boleh terblokir
    setInMemoryIpBlock("127.0.0.1", "Should never block", null);
    setInMemoryIpBlock("::1", "Should never block", null);
    expect(checkBlockedIp("127.0.0.1").blocked).toBe(false);
    expect(checkBlockedIp("::1").blocked).toBe(false);

    // Blokir kedaluwarsa otomatis gugur
    setInMemoryIpBlock("198.51.100.12", "Expired", Date.now() - 1000);
    expect(checkBlockedIp("198.51.100.12").blocked).toBe(false);

    removeInMemoryIpBlock("203.0.113.45");
    expect(checkBlockedIp("203.0.113.45").blocked).toBe(false);
    expect(normalizeIpAddress("bad;ip/inject")).toBeNull();
  });

  it("mendeteksi lonjakan DDoS burst per-IP dan mengubah status ke UNDER_ATTACK", () => {
    setInMemorySocSettingsForTest({ ddos_ip_burst_10s: 12, ddos_rps_warn: 20, ddos_rps_critical: 50 });

    for (let i = 0; i < 13; i += 1) {
      recordHttpRequestTelemetry({
        ip: "203.0.113.77",
        path: "/auth",
        method: "POST",
        status: 429,
      });
    }

    const snap = getLiveTelemetrySnapshot();
    expect(snap.status).toBe("UNDER_ATTACK");
    expect(snap.rateLimited60s).toBe(13);
    expect(snap.liveTicker.some((e) => e.kind === "DDOS_BURST" && e.ip === "203.0.113.77")).toBe(true);
    expect(snap.topActiveIps10s[0]?.ip).toBe("203.0.113.77");
    expect(snap.topActiveIps10s[0]?.suspicious).toBe(true);
  });

  it("mencatat hit Honeypot langsung ke live ticker dan counter 60 detik", () => {
    recordHoneypotHit({ ip: "198.51.100.50", path: "/.env", method: "GET" });
    const snap = getLiveTelemetrySnapshot();
    expect(snap.honeypot60s).toBe(1);
    expect(snap.liveTicker[0]?.kind).toBe("HONEYPOT");
    expect(snap.liveTicker[0]?.path).toBe("/.env");
  });
});

describe("Cloudflare Turnstile Canonical Fail-Closed Siteverify", () => {
  const prevSecret = process.env.TURNSTILE_SECRET;
  const prevHosts = process.env.TURNSTILE_HOSTNAMES;
  const prevEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET;
    else process.env.TURNSTILE_SECRET = prevSecret;
    if (prevHosts === undefined) delete process.env.TURNSTILE_HOSTNAMES;
    else process.env.TURNSTILE_HOSTNAMES = prevHosts;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  });

  it("meloloskan secara aman saat TURNSTILE_SECRET belum dipasang", async () => {
    delete process.env.TURNSTILE_SECRET;
    const res = await verifyTurnstileToken({ token: "", expectedAction: "login" });
    expect(res.ok).toBe(true);
    expect(res.enforced).toBe(false);
  });

  it("menolak token kosong, network error, action salah, dan hostname asing (fail-closed)", async () => {
    process.env.TURNSTILE_SECRET = "dummy-test-secret";
    process.env.TURNSTILE_HOSTNAMES = "app.ebrystore.my.id,localhost";
    process.env.NODE_ENV = "production";

    // Di produksi, localhost wajib dibuang dari allowlist!
    const hosts = resolveTurnstileExpectedHostnames();
    expect(hosts.has("app.ebrystore.my.id")).toBe(true);
    expect(hosts.has("localhost")).toBe(false);

    // Token kosong -> ditolak
    const rMissing = await verifyTurnstileToken({ token: "", expectedAction: "login" });
    expect(rMissing.ok).toBe(false);

    // Network error -> fail-closed
    const rNet = await verifyTurnstileToken({
      token: "valid-shaped-token",
      expectedAction: "login",
      fetchImpl: vi.fn().mockRejectedValue(new Error("timeout")) as unknown as typeof fetch,
    });
    expect(rNet.ok).toBe(false);

    // Action mismatch -> ditolak
    const rAction = await verifyTurnstileToken({
      token: "valid-shaped-token",
      expectedAction: "signup",
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: true, action: "login", hostname: "app.ebrystore.my.id" }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch,
    });
    expect(rAction.ok).toBe(false);

    // Hostname mismatch -> ditolak
    const rHost = await verifyTurnstileToken({
      token: "valid-shaped-token",
      expectedAction: "login",
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: true, action: "login", hostname: "evil.example" }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch,
    });
    expect(rHost.ok).toBe(false);

    // Valid penuh -> diterima
    const rOk = await verifyTurnstileToken({
      token: "valid-shaped-token",
      expectedAction: "login",
      clientIp: "203.0.113.10",
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: true, action: "login", hostname: "app.ebrystore.my.id" }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch,
    });
    expect(rOk.ok).toBe(true);
    expect(rOk.enforced).toBe(true);
  });
});

describe("HIBP Pwned Passwords (k-Anonymity), security.txt & Telegram", () => {
  it("hanya mengirim 5 karakter prefix SHA-1 ke HIBP dan mendeteksi kata sandi bocor", async () => {
    const pw = "Password123!";
    const sha1 = createHash("sha1").update(pw, "utf8").digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(`00000000000000000000000000000000000:0\n${suffix}:4219\n`, { status: 200 }),
    ) as unknown as typeof fetch;

    const res = await checkPwnedPassword(pw, mockFetch);
    expect(res.checked).toBe(true);
    expect(res.pwned).toBe(true);
    expect(res.breachCount).toBe(4219);
    expect(formatPwnedPasswordError(4219)).toContain("4.219");

    const calledUrl = String((mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]);
    expect(calledUrl).toBe(`https://api.pwnedpasswords.com/range/${prefix}`);
    expect(calledUrl).not.toContain(suffix);
  });

  it("fail-open saat HIBP tidak terjangkau", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
    const res = await checkPwnedPassword("UniquePass#2026", mockFetch);
    expect(res.checked).toBe(false);
    expect(res.pwned).toBe(false);
  });

  it("menghasilkan dokumen RFC 9116 security.txt yang lengkap", () => {
    const doc = buildSecurityTxtDocument({
      security_txt_contact: "mailto:security@ebrystore.my.id",
      security_txt_expires_at: "2027-06-01T00:00:00.000Z",
      security_txt_preferred_languages: "id, en",
      security_txt_canonical: "https://app.ebrystore.my.id/.well-known/security.txt",
      security_txt_policy_url: "https://app.ebrystore.my.id/kebijakan-privasi",
    });
    expect(doc).toContain("Contact: mailto:security@ebrystore.my.id");
    expect(doc).toContain("Expires: 2027-06-01T00:00:00.000Z");
    expect(doc).toContain("Preferred-Languages: id, en");
    expect(doc).toContain("Canonical: https://app.ebrystore.my.id/.well-known/security.txt");
    expect(doc).toContain("Policy: https://app.ebrystore.my.id/kebijakan-privasi");
  });

  it("memfilter ambang severity alert Telegram dengan tepat", () => {
    expect(shouldDispatchBySeverity("CRITICAL", "HIGH")).toBe(true);
    expect(shouldDispatchBySeverity("HIGH", "HIGH")).toBe(true);
    expect(shouldDispatchBySeverity("MEDIUM", "HIGH")).toBe(false);
    expect(shouldDispatchBySeverity("LOW", "MEDIUM")).toBe(false);
  });
});
