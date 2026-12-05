import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createMfaChallengeTicket,
  markMfaTicketConsumed,
  readMfaChallengeTicket,
} from "../admin-mfa-ticket.server";
import { verifyCronTokenValue } from "../cron-auth.server";
import {
  isTrustedPortalHandoffUrl,
  resolveCanonicalRequestHost,
  safeTargetPathForPortal,
} from "../portal-domains";
import {
  extractUrlHostname,
  isHostnameBlocked,
  isStrictPublicHttpsUrl,
} from "../social-threads.shared";
import { safeExternalHref, toSafeUiErrorMessage } from "../utils";

describe("SEC-001: Server-side AES-256-GCM MFA challenge ticket", () => {
  const sampleInput = {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "eyJhbGciOiJIUzI1NiJ9.payload.sig",
    refreshToken: "refresh-token-value",
    factorId: "factor-1",
    challengeId: "challenge-1",
    portalScope: "admin" as const,
    targetPortal: "admin" as const,
    uaHash: "deadbeef12345678",
  };

  it("encrypts and decrypts a valid ticket bound to UA hash and scope", () => {
    const ticket = createMfaChallengeTicket(sampleInput);
    expect(ticket.startsWith("mfa1:")).toBe(true);
    expect(ticket).not.toContain(sampleInput.accessToken);
    expect(ticket).not.toContain(sampleInput.refreshToken);

    const parsed = readMfaChallengeTicket(ticket, sampleInput.uaHash);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.userId).toBe(sampleInput.userId);
      expect(parsed.payload.portalScope).toBe("admin");
      expect(parsed.payload.challengeId).toBe("challenge-1");
    }
  });

  it("rejects User-Agent mismatch, tampering, expiration, and replay", () => {
    const ticket = createMfaChallengeTicket(sampleInput);

    // UA mismatch
    const wrongUa = readMfaChallengeTicket(ticket, "0000000000000000");
    expect(wrongUa.ok).toBe(false);
    if (!wrongUa.ok) expect(wrongUa.reason).toBe("UA_MISMATCH");

    // Tampered ciphertext
    const tampered = `${ticket.slice(0, -4)}AAAA`;
    expect(readMfaChallengeTicket(tampered, sampleInput.uaHash).ok).toBe(false);

    // Expired ticket
    const expiredTicket = createMfaChallengeTicket(sampleInput, -1000);
    const expired = readMfaChallengeTicket(expiredTicket, sampleInput.uaHash);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe("EXPIRED");

    // Replay rejection after consume
    const valid = readMfaChallengeTicket(ticket, sampleInput.uaHash);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      markMfaTicketConsumed(valid.payload.nonce, valid.payload.exp);
      const replayed = readMfaChallengeTicket(ticket, sampleInput.uaHash);
      expect(replayed.ok).toBe(false);
      if (!replayed.ok) expect(replayed.reason).toBe("REPLAYED");
    }
  });
});

describe("SEC-027: Portal target path, origin validation, and canonical host resolution", () => {
  it("normalizes dot-segments and blocks cross-portal traversal or control chars", () => {
    expect(safeTargetPathForPortal("admin", "/admin/pesanan?status=paid")).toBe(
      "/admin/pesanan?status=paid",
    );
    expect(safeTargetPathForPortal("admin", "/admin/../dashboard")).toBe("/admin");
    expect(safeTargetPathForPortal("studio", "/see/../admin")).toBe("/see/studio");
    expect(safeTargetPathForPortal("security", "/as/see/securityserv/../../admin")).toBe(
      "/as/see/securityserv",
    );
    expect(safeTargetPathForPortal("admin", "/admin\r\nSet-Cookie: a=b")).toBe("/admin");
    expect(safeTargetPathForPortal("admin", "//evil.com/admin")).toBe("/admin");
    expect(safeTargetPathForPortal("admin", "/\\evil.com/admin")).toBe("/admin");
  });

  it("accepts only exact trusted portal HTTPS handoff URLs", () => {
    expect(
      isTrustedPortalHandoffUrl(
        "https://dash-sysadmin.ebrystore.my.id/as/portal-handoff?code=abc",
      ),
    ).toBe(true);
    expect(
      isTrustedPortalHandoffUrl("https://studio-sys.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(true);
    expect(
      isTrustedPortalHandoffUrl(
        "https://syssecurity-system.ebrystore.my.id/as/portal-handoff?code=abc",
      ),
    ).toBe(true);

    // Spoofed prefix, wrong protocol, wrong path, userinfo, non-portal domain
    expect(
      isTrustedPortalHandoffUrl(
        "https://dash-sysadmin.ebrystore.my.id.evil.com/as/portal-handoff?code=abc",
      ),
    ).toBe(false);
    expect(
      isTrustedPortalHandoffUrl("http://dash-sysadmin.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(false);
    expect(
      isTrustedPortalHandoffUrl("https://dash-sysadmin.ebrystore.my.id/admin"),
    ).toBe(false);
    expect(
      isTrustedPortalHandoffUrl("javascript:alert(1)"),
    ).toBe(false);
  });

  it("prefers authoritative Host header over spoofed X-Forwarded-Host", () => {
    expect(
      resolveCanonicalRequestHost(
        "dash-sysadmin.ebrystore.my.id",
        "app.ebrystore.my.id",
      ),
    ).toBe("dash-sysadmin.ebrystore.my.id");
    expect(
      resolveCanonicalRequestHost("127.0.0.1:3000", "studio-sys.ebrystore.my.id"),
    ).toBe("studio-sys.ebrystore.my.id");
  });
});

describe("SEC-021: Trailing-dot domain blocklist bypass & strict HTTPS URL validation", () => {
  it("strips trailing FQDN dots in extractUrlHostname and isHostnameBlocked", () => {
    expect(extractUrlHostname("https://evil.example./download")).toBe("evil.example");
    expect(extractUrlHostname("https://sub.evil.example.../path")).toBe("sub.evil.example");
    expect(isHostnameBlocked("evil.example.", ["evil.example"])).toBe("evil.example");
    expect(isHostnameBlocked("sub.evil.example.", ["evil.example."])).toBe("evil.example");
    expect(isHostnameBlocked("safe.example", ["evil.example"])).toBeNull();
  });

  it("enforces strict public HTTPS URLs (rejecting http, localhost, private IP, userinfo)", () => {
    expect(isStrictPublicHttpsUrl("https://drive.google.com/file/d/123")).toBe(true);
    expect(isStrictPublicHttpsUrl("http://drive.google.com/file/d/123")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://user:pass@drive.google.com/")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://127.0.0.1/admin")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://localhost/secret")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isStrictPublicHttpsUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("SEC-019 & SEC-031: External href sanitizer & safe UI error messages", () => {
  it("rejects dangerous URI schemes and control characters in safeExternalHref", () => {
    expect(safeExternalHref("https://ebrystore.my.id/produk")).toBe(
      "https://ebrystore.my.id/produk",
    );
    expect(safeExternalHref("javascript:alert(1)")).toBeNull();
    expect(safeExternalHref("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeExternalHref("https://evil@ebrystore.my.id")).toBeNull();
    expect(safeExternalHref("https://ebrystore.my.id\nInjected")).toBeNull();
    expect(safeExternalHref("")).toBeNull();
    expect(safeExternalHref(null)).toBeNull();
  });

  it("suppresses raw internal/PostgREST/SDK error details while preserving clean domain messages", () => {
    const fallback = "Terjadi kesalahan. Coba lagi.";
    expect(toSafeUiErrorMessage(new Error("Kata sandi saat ini tidak sesuai."), fallback)).toBe(
      "Kata sandi saat ini tidak sesuai.",
    );
    expect(
      toSafeUiErrorMessage(
        new Error('new row violates row-level security policy for relation "social_posts"'),
        fallback,
      ),
    ).toBe(fallback);
    expect(toSafeUiErrorMessage(new Error("PGRST116: JWT expired"), fallback)).toBe(fallback);
    expect(toSafeUiErrorMessage(new Error("TypeError: fetch failed at https://api"), fallback)).toBe(
      fallback,
    );
  });
});

describe("SEC-033: Constant-time cron token verification", () => {
  it("matches identical secrets and rejects mismatched/empty secrets", () => {
    expect(verifyCronTokenValue("super-secret-cron-token", "super-secret-cron-token")).toBe(true);
    expect(verifyCronTokenValue("short", "super-secret-cron-token")).toBe(false);
    expect(verifyCronTokenValue("", "super-secret-cron-token")).toBe(false);
    expect(verifyCronTokenValue("super-secret-cron-token", "")).toBe(false);
  });
});

describe("Security hardening migration & PII regression invariants", () => {
  const migration = readFileSync(
    new URL(
      "../../../supabase/migrations/20261205060000_security_audit_hardening.sql",
      import.meta.url,
    ),
    "utf8",
  );

  it("includes key DB-layer hardening statements for SEC-002..SEC-030", () => {
    expect(migration).toMatch(
      /REVOKE\s+INSERT\s+ON\s+public\.product_inquiry_messages\s+FROM\s+(?:anon,\s*)?authenticated/i,
    );
    expect(migration).toMatch(
      /REVOKE\s+INSERT,\s*UPDATE\s+ON\s+public\.product_inquiries\s+FROM\s+(?:anon,\s*)?authenticated/i,
    );
    expect(migration).toMatch(
      /REVOKE\s+SELECT\s+ON\s+public\.stores\s+FROM\s+authenticated/i,
    );
    expect(migration).toMatch(
      /REVOKE\s+INSERT,\s*UPDATE\s+ON\s+public\.social_profiles\s+FROM\s+(?:anon,\s*)?authenticated/i,
    );
    expect(migration).toMatch(/trg_guard_profiles_avatar_url/i);
    expect(migration).toMatch(/ALTER\s+PUBLICATION\s+supabase_realtime/i);
    expect(migration).toMatch(/realtime\.messages/i);
    expect(migration).toMatch(/register_user_push_token/i);
    expect(migration).toMatch(
      /REVOKE\s+TRUNCATE,\s*TRIGGER,\s*REFERENCES,\s*MAINTAIN/i,
    );
  });

  it("removes hardcoded personal payment number and holder name from po-thread.tsx (SEC-029)", () => {
    const poThread = readFileSync(
      new URL("../../components/po/po-thread.tsx", import.meta.url),
      "utf8",
    );
    expect(poThread).not.toMatch(/\b08\d{8,12}\b/);
    expect(poThread).not.toMatch(/\ba\.n\.\s+[A-Z]{3,}/);
    expect(poThread).toContain("paymentInstruction");
  });

  it("gates /mcp fail-closed unless ENABLE_MCP_ENDPOINT === true (SEC-018)", () => {
    const mcpRoute = readFileSync(
      new URL("../../routes/mcp.ts", import.meta.url),
      "utf8",
    );
    expect(mcpRoute).toContain('process.env.ENABLE_MCP_ENDPOINT !== "true"');
    expect(mcpRoute).toContain("trustForwardedHost: false");
  });
});
