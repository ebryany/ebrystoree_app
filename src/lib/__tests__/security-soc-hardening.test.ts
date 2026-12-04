import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ALL_SOC_NAV_ITEMS, SECURITY_SOC_NAV_GROUPS } from "@/lib/security-soc-nav";

describe("Ebrystore & Teras Security Hardening + /as/see/securityserv SOC Gate", () => {
  it("enforces SEC-01..SEC-09 & TEL-01..TEL-04 patches in server code and DB hardening migration", () => {
    const serverSrc = readFileSync("src/server.ts", "utf8");
    const secFnSrc = readFileSync("src/lib/security.functions.ts", "utf8");
    const socFnSrc = readFileSync("src/lib/security-soc.functions.ts", "utf8");
    const threadsSrc = readFileSync("src/lib/social-threads.functions.ts", "utf8");
    const govSrc = readFileSync("src/lib/social-governance.server.ts", "utf8");
    const socialAdminSrc = readFileSync("src/lib/social-admin.functions.ts", "utf8");
    const adminAuthSrc = readFileSync("src/lib/admin-auth.functions.ts", "utf8");
    const mcpSrc = readFileSync("src/lib/mcp/supabase.ts", "utf8");
    const lhieCronSrc = readFileSync("src/routes/api/public/jobs/lhie-fulfillment.ts", "utf8");
    const sumopodSrc = readFileSync("src/routes/api/public/payments/webhook.sumopod.ts", "utf8");
    const reelSrc = readFileSync("src/routes/api/public/social-reel.$.tsx", "utf8");
    const dbHardeningSql = readFileSync(
      "supabase/migrations/20261205030000_security_hardening_ebrystore_teras.sql",
      "utf8",
    );

    // Server private headers cover /as/see/securityserv + strict x-request-id sanitization
    expect(serverSrc).toContain('"/as/see/securityserv"');
    expect(serverSrc).toContain("/^[a-zA-Z0-9._-]{4,64}$/");

    // SEC-01: Cross-store Auto-DM impersonation blocked
    expect(threadsSrc).toContain("teras_cross_store_autodm_blocked");
    expect(threadsSrc).toContain("st.owner_id !== parentPost.author_id");

    // SEC-02: Strict ISO datetime validation for cursorCreatedAt
    expect(threadsSrc).toContain("cursorCreatedAt: z.string().datetime({ offset: true }).optional()");

    // SEC-03: requireSecurityAccess & requireSocAccess enforce adminVerified cookie
    expect(secFnSrc).toContain("portalState.adminVerified &&");
    expect(socFnSrc).toContain("portalState.adminVerified &&");

    // SEC-04, SEC-05, SEC-06: DB hardening migration
    expect(dbHardeningSql).toContain("FORBIDDEN_SECURITY_POSTURE");
    expect(dbHardeningSql).toContain("trg_social_guard_report_insert");
    expect(dbHardeningSql).toContain("trg_social_guard_profile_handle");
    expect(dbHardeningSql).toContain("'auto_dm_message', 'moderation_reason', 'moderated_by'");

    // SEC-07: Teras write guard + body blockedDomains + telemetry + reel cache hardening
    expect(threadsSrc).toContain("checkSocialWriteGuard(supabaseAdmin, userId");
    expect(govSrc).toContain("teras_blocked_domain_attempt");
    expect(govSrc).toContain("teras_suspended_write_attempt");
    expect(govSrc).toContain("teras_reserved_handle_attempt");
    expect(reelSrc).toContain("teras_deleted_reel_probe");
    expect(reelSrc).toContain("private, max-age=30, must-revalidate");

    // SEC-08 & SEC-09: /see/masuk, MCP, Lhie cron 401 & SumoPod fail-closed
    expect(adminAuthSrc).toContain("see_portal_login_failed");
    expect(adminAuthSrc).toContain("see_portal_unauthorized_role");
    expect(mcpSrc).toContain("mcp_permission_denied");
    expect(lhieCronSrc).toContain("cron_unauthorized_attempt");
    expect(sumopodSrc).toContain("upstream unavailable");
    expect(sumopodSrc).toContain("webhook_amount_mismatch");

    // TEL-01..TEL-04: Social Admin telemetry fixes
    expect(socialAdminSrc).not.toContain("actor_role, ip_address, created_at");
    expect(socialAdminSrc).toContain('from("social_post_auto_dm_deliveries").select("post_id"');
    expect(socialAdminSrc).toContain("occurrence_count");
  });

  it("enforces 6 structured SOC sidebar groups, 14 pages under /as/see/securityserv, and zero AI slop", () => {
    expect(SECURITY_SOC_NAV_GROUPS.length).toBe(6);
    expect(ALL_SOC_NAV_ITEMS.length).toBe(14);
    for (const item of ALL_SOC_NAV_ITEMS) {
      expect(item.to.startsWith("/as/see/securityserv")).toBe(true);
    }

    const uiFiles = [
      "src/components/security-soc/soc-ui.tsx",
      "src/routes/as/see/securityserv/route.tsx",
      "src/routes/as/see/securityserv/index.tsx",
      "src/routes/as/see/securityserv/events.tsx",
      "src/routes/as/see/securityserv/alerts.tsx",
      "src/routes/as/see/securityserv/ratelimit.tsx",
      "src/routes/as/see/securityserv/auth.tsx",
      "src/routes/as/see/securityserv/access.tsx",
      "src/routes/as/see/securityserv/commerce.tsx",
      "src/routes/as/see/securityserv/teras.tsx",
      "src/routes/as/see/securityserv/studio.tsx",
      "src/routes/as/see/securityserv/database.tsx",
      "src/routes/as/see/securityserv/infra.tsx",
      "src/routes/as/see/securityserv/audit.tsx",
      "src/routes/as/see/securityserv/owasp.tsx",
      "src/routes/as/see/securityserv/rules.tsx",
    ];
    for (const file of uiFiles) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toContain("\u2014");
      expect(src).not.toContain("<Sparkles");
      expect(src).not.toContain("<Zap");
    }
  });
});
