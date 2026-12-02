import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { adminNav } from "@/lib/admin-nav";
import { sanitizeUserNextPath } from "@/lib/admin-portal.server";
import {
  computeReportPriority,
  extractUrlHostname,
  findMatchedBlockedKeyword,
  isHostnameBlocked,
  resolveEffectiveVerificationTier,
} from "@/lib/social-threads.shared";

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/admin-portal.server");
  vi.doUnmock("@/lib/security-event.server");
  vi.doUnmock("@tanstack/react-start/server-entry");
  vi.resetModules();
});

function mockAuthzSupabase(roles: string[], permissions: string[] = []) {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({
          data: table === "user_roles" ? roles.map((role) => ({ role })) : [],
        }),
      }),
    }),
    rpc: async (name: string) => {
      if (name === "get_my_permissions") {
        return { data: permissions.map((permission_key) => ({ permission_key })) };
      }
      return { data: null, error: null };
    },
  };
}

describe("Super Admin Social Command Center - Zero-Bypass Authorization", () => {
  const uid = "11111111-1111-4111-8111-111111111111";

  it("allows ONLY super_admin with adminVerified HMAC portal cookie", async () => {
    vi.resetModules();
    const recordSecurityEvent = vi.fn().mockResolvedValue({ ok: true, requestId: "req-1" });
    vi.doMock("@/lib/admin-portal.server", () => ({
      readAdminPortalState: () => ({
        adminVerified: true,
        seeVerified: true,
        portal: "admin",
        expiresAt: Date.now() + 3600_000,
      }),
    }));
    vi.doMock("@/lib/security-event.server", () => ({ recordSecurityEvent }));

    const { assertSuperAdmin } = await import("@/lib/authz.server");
    const access = await assertSuperAdmin(
      { supabase: mockAuthzSupabase(["super_admin"]), userId: uid },
      { capability: "social.overview.view" },
    );
    expect(access.isSuperAdmin).toBe(true);
    expect(recordSecurityEvent).not.toHaveBeenCalled();
  });

  it("rejects regular admin even with adminVerified cookie and records HIGH security event", async () => {
    vi.resetModules();
    const recordSecurityEvent = vi.fn().mockResolvedValue({ ok: true, requestId: "req-2" });
    vi.doMock("@/lib/admin-portal.server", () => ({
      readAdminPortalState: () => ({
        adminVerified: true,
        seeVerified: true,
        portal: "admin",
        expiresAt: Date.now() + 3600_000,
      }),
    }));
    vi.doMock("@/lib/security-event.server", () => ({ recordSecurityEvent }));

    const { assertSuperAdmin, ForbiddenError } = await import("@/lib/authz.server");
    await expect(
      assertSuperAdmin(
        {
          supabase: mockAuthzSupabase(["admin"], ["admin.dashboard.view", "users.view"]),
          userId: uid,
        },
        { capability: "social.reports.moderate" },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(recordSecurityEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "forbidden_super_admin_access",
        severity: "HIGH",
        reasonCode: "SUPER_ADMIN_ONLY",
        statusCode: 403,
      }),
    );
  });

  it("rejects super_admin logged in only via /see/masuk (scope 'see', adminVerified=false)", async () => {
    vi.resetModules();
    const recordSecurityEvent = vi.fn().mockResolvedValue({ ok: true, requestId: "req-3" });
    vi.doMock("@/lib/admin-portal.server", () => ({
      readAdminPortalState: () => ({
        adminVerified: false,
        seeVerified: true,
        portal: "see",
        expiresAt: Date.now() + 3600_000,
      }),
    }));
    vi.doMock("@/lib/security-event.server", () => ({ recordSecurityEvent }));

    const { assertSuperAdmin, ForbiddenError } = await import("@/lib/authz.server");
    await expect(
      assertSuperAdmin(
        { supabase: mockAuthzSupabase(["super_admin"]), userId: uid },
        { capability: "social.verifications.manage" },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(recordSecurityEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin_portal_bypass_attempt",
        severity: "HIGH",
        reasonCode: "ADMIN_PORTAL_GATE_REQUIRED",
        statusCode: 403,
      }),
    );
  });
});

describe("Social Verification & Governance Domain Rules", () => {
  it("resolves active verification tiers and expires past timestamps automatically", () => {
    const now = Date.parse("2026-12-02T00:00:00Z");
    expect(resolveEffectiveVerificationTier("verified_blue", null, now)).toBe("verified_blue");
    expect(resolveEffectiveVerificationTier("official_brand", "2027-01-01T00:00:00Z", now)).toBe(
      "official_brand",
    );
    expect(resolveEffectiveVerificationTier("ebrystore_official", null, now)).toBe(
      "ebrystore_official",
    );
    expect(resolveEffectiveVerificationTier("verified_blue", "2026-11-01T00:00:00Z", now)).toBe(
      "none",
    );
    expect(resolveEffectiveVerificationTier("unknown_tier", null, now)).toBe("none");
  });

  it("matches blocked Freebie domains including subdomains and rejects non-http schemes", () => {
    expect(extractUrlHostname("https://www.sub.evil.xyz/promo")).toBe("sub.evil.xyz");
    expect(extractUrlHostname("javascript:alert(1)")).toBeNull();

    expect(isHostnameBlocked("evil.xyz", ["evil.xyz"])).toBe("evil.xyz");
    expect(isHostnameBlocked("cdn.evil.xyz", ["evil.xyz"])).toBe("evil.xyz");
    expect(isHostnameBlocked("notevil.xyz", ["evil.xyz"])).toBeNull();
  });

  it("detects blocked keywords and prioritizes scam/harassment reports first", () => {
    expect(findMatchedBlockedKeyword("Ayo main Slot Gacor malam ini", ["slot gacor"])).toBe(
      "slot gacor",
    );
    expect(findMatchedBlockedKeyword("Template skripsi rapi", ["slot gacor"])).toBeNull();

    expect(computeReportPriority("scam")).toBe(3);
    expect(computeReportPriority("harassment")).toBe(3);
    expect(computeReportPriority("inappropriate")).toBe(2);
    expect(computeReportPriority("spam")).toBe(1);
    expect(computeReportPriority("other")).toBe(1);
  });
});

describe("Runtime Social Write Guard Enforcement", () => {
  function makeMockGovernanceDb(opts: {
    flags?: Record<string, boolean>;
    sanctions?: Array<{
      id: string;
      sanction_type: string;
      reason: string;
      expires_at: string | null;
      created_at: string;
    }>;
    rules?: Array<{ rule_type: string; pattern: string; action: string }>;
  }) {
    return {
      from: (table: string) => {
        if (table === "system_settings") {
          return {
            select: () => ({
              in: async () => ({
                data: Object.entries(opts.flags ?? {}).map(([key, value]) => ({ key, value })),
                error: null,
              }),
            }),
          };
        }
        if (table === "social_moderation_rules") {
          return {
            select: () => ({
              eq: async () => ({ data: opts.rules ?? [], error: null }),
            }),
          };
        }
        if (table === "social_user_sanctions") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  order: () => ({
                    limit: async () => ({ data: opts.sanctions ?? [], error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      },
    };
  }

  it("enforces read-only kill-switch, sanctions, Auto-DM seller-only, blocked domains, and reserved handles", async () => {
    const { checkSocialWriteGuard, invalidateSocialGovernanceCache } =
      await import("@/lib/social-governance.server");

    invalidateSocialGovernanceCache();
    const readOnlyDb = makeMockGovernanceDb({ flags: { social_read_only: true } });
    const postBlocked = await checkSocialWriteGuard(readOnlyDb, "u1", { action: "post" });
    expect(postBlocked.ok).toBe(false);
    const verifyAllowed = await checkSocialWriteGuard(readOnlyDb, "u1", {
      action: "verify_request",
    });
    expect(verifyAllowed.ok).toBe(true);

    invalidateSocialGovernanceCache();
    const autoDmDb = makeMockGovernanceDb({ flags: { social_autodm_seller_only: true } });
    const nonSellerAutoDm = await checkSocialWriteGuard(autoDmDb, "u1", {
      action: "post",
      hasAutoDm: true,
      hasActiveStore: false,
    });
    expect(nonSellerAutoDm.ok).toBe(false);
    const sellerAutoDm = await checkSocialWriteGuard(autoDmDb, "u1", {
      action: "post",
      hasAutoDm: true,
      hasActiveStore: true,
    });
    expect(sellerAutoDm.ok).toBe(true);

    invalidateSocialGovernanceCache();
    const ruleDb = makeMockGovernanceDb({
      rules: [
        { rule_type: "blocked_domain", pattern: "phish.example", action: "block" },
        { rule_type: "blocked_keyword", pattern: "judi online", action: "block" },
        { rule_type: "reserved_handle", pattern: "ebrystore", action: "block" },
      ],
    });
    const blockedFreebie = await checkSocialWriteGuard(ruleDb, "u1", {
      action: "post",
      hasFreebie: true,
      freebieUrls: ["https://cdn.phish.example/file.zip"],
    });
    expect(blockedFreebie.ok).toBe(false);

    const blockedKw = await checkSocialWriteGuard(ruleDb, "u1", {
      action: "post",
      texts: ["Promo judi online terbaru"],
    });
    expect(blockedKw.ok).toBe(false);

    const reservedHandle = await checkSocialWriteGuard(ruleDb, "u1", {
      action: "profile_update",
      requestedHandle: "ebrystore",
    });
    expect(reservedHandle.ok).toBe(false);

    invalidateSocialGovernanceCache();
    const mutedDb = makeMockGovernanceDb({
      sanctions: [
        {
          id: "s1",
          sanction_type: "mute_post",
          reason: "Spam berulang",
          expires_at: new Date(Date.now() + 3_600_000).toISOString(),
          created_at: new Date().toISOString(),
        },
      ],
    });
    const mutedRes = await checkSocialWriteGuard(mutedDb, "u1", { action: "post" });
    expect(mutedRes.ok).toBe(false);
  });
});

describe("Route Isolation, Navigation Visibility & SQL Migration Security Contract", () => {
  it("marks /see/as/socialadmin shortcut as superAdminOnly and blocks it in sanitizeUserNextPath", () => {
    const items = adminNav.flatMap((g) => g.items);
    const shortcut = items.find((i) => i.to === "/see/as/socialadmin");
    expect(shortcut).toBeDefined();
    expect(shortcut?.superAdminOnly).toBe(true);
    expect(shortcut?.badgeKey).toBe("socialReports");

    expect(sanitizeUserNextPath("/see/as/socialadmin")).toBeUndefined();
    expect(sanitizeUserNextPath("/see/as/socialadmin/verifikasi")).toBeUndefined();
  });

  it("attaches noindex/no-store headers on /see/as/socialadmin responses", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-start/server-entry", () => ({
      default: {
        fetch: async () =>
          new Response("<html><body>ok</body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      },
    }));
    const { default: handler } = await import("@/server");
    const res = await handler.fetch(
      new Request("https://app.ebrystore.my.id/see/as/socialadmin/verifikasi"),
      {},
      {},
    );
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("enforces service_role-only RLS and anti-self-verification DB triggers in SQL migration", () => {
    const sql = readFileSync(
      "supabase/migrations/20261202100000_social_super_admin_governance.sql",
      "utf8",
    );
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.social_user_sanctions FROM PUBLIC, anon, authenticated",
    );
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.social_moderation_rules FROM PUBLIC, anon, authenticated",
    );
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.social_verification_requests FROM PUBLIC, anon, authenticated",
    );
    expect(sql).toContain("NEW.verification_tier := OLD.verification_tier");
    expect(sql).toContain("NEW.custom_badges := OLD.custom_badges");
    expect(sql).toContain("IF _badge_key = 'socialReports' AND NOT public.is_super_admin(v_user)");
  });
});
