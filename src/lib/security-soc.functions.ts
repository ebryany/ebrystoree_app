import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Ctx = { supabase: any; userId: string };

/**
 * Gerbang ketat SOC Command Center (`/as/see/securityserv/*`):
 * WAJIB `adminPortalVerified === true` (cookie HMAC `/as/feb/auth/admin`,
 * MENOLAK `/see/masuk` & `/auth`) DAN (`isSuperAdmin` atau `security.events.view` / `audit_logs.view`).
 */
async function requireSocAccess(
  context: unknown,
  endpoint: string,
  requireManage = false,
): Promise<{ ok: true; ctx: Ctx } | { ok: false }> {
  const ctx = context as Ctx;
  const { assertPermission, loadAccess } = await import("./authz.server");
  const { readAdminPortalState } = await import("./admin-portal.server");
  const portalState = readAdminPortalState(ctx.userId);
  const access = await loadAccess(ctx);
  const perm = requireManage ? "security.settings.manage" : "security.events.read";
  const allowed =
    portalState.adminVerified &&
    (access.isSuperAdmin ||
      access.permissions.includes(perm) ||
      (!requireManage &&
        (access.permissions.includes("security.events.view") ||
          access.permissions.includes("audit_logs.view") ||
          access.permissions.includes("settings.view"))));
  if (allowed) return { ok: true, ctx };
  try {
    await assertPermission(ctx, perm, {
      endpoint: `serverFn:security_soc:${endpoint}`,
      routeTemplate: "/as/see/securityserv/*",
    });
  } catch {
    // assertPermission already logged security_event
  }
  return { ok: false };
}

async function getAdminSb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabaseAdmin as any;
}

/* -------------------------------------------------------------------------- */
/* 1. Command Center Overview + Sidebar Badges                                */
/* -------------------------------------------------------------------------- */

export const getSocOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "overview");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const { isPromoTokenVaultReady } = await import("./promo-security.server");
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const since7d = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

    const [events24Q, events7dQ, alertsQ, payEventsQ, terasReportsQ, sanctionsQ, rlsSnapQ] =
      await Promise.all([
        sb
          .from("security_events")
          .select("id, event_type, severity, category, endpoint, ip_address, occurrence_count, detection_status, created_at")
          .gte("created_at", since24h)
          .order("created_at", { ascending: false })
          .limit(300),
        sb
          .from("security_events")
          .select("id, event_type, severity, endpoint, occurrence_count")
          .gte("created_at", since7d)
          .limit(800),
        sb
          .from("security_alerts")
          .select("id, title, severity, status, trigger_count, created_at")
          .in("status", ["OPEN", "ACKNOWLEDGED", "INVESTIGATING"])
          .order("created_at", { ascending: false })
          .limit(30),
        sb
          .from("payment_events")
          .select("id, provider, status, created_at")
          .gte("created_at", since7d)
          .order("created_at", { ascending: false })
          .limit(200),
        sb
          .from("social_post_reports")
          .select("id", { count: "exact", head: true })
          .in("status", ["open", "reviewing"]),
        sb
          .from("social_user_sanctions")
          .select("id", { count: "exact", head: true })
          .is("revoked_at", null),
        sb.rpc("security_catalog_snapshot"),
      ]);

    const ev24 = (events24Q.data ?? []) as Array<{
      id: string;
      event_type: string;
      severity: string;
      category: string;
      endpoint: string;
      ip_address: string | null;
      occurrence_count: number;
      detection_status: string;
      created_at: string;
    }>;
    const ev7d = (events7dQ.data ?? []) as Array<{
      event_type: string;
      severity: string;
      endpoint: string;
      occurrence_count: number;
    }>;
    const openAlerts = (alertsQ.data ?? []) as Array<{
      id: string;
      title: string;
      severity: string;
      status: string;
      trigger_count: number;
      created_at: string;
    }>;
    const payEvents = (payEventsQ.data ?? []) as Array<{
      id: string;
      provider: string;
      status: string;
      created_at: string;
    }>;

    const total24h = ev24.reduce((a, e) => a + Math.max(1, Number(e.occurrence_count ?? 1)), 0);
    const criticalHigh24h = ev24
      .filter((e) => e.severity === "CRITICAL" || e.severity === "HIGH")
      .reduce((a, e) => a + Math.max(1, Number(e.occurrence_count ?? 1)), 0);
    const webhookFailures = payEvents.filter((p) => p.status === "failed" || p.status === "rejected").length;
    const terasSignals = ev7d.filter(
      (e) => e.event_type.startsWith("teras_") || e.endpoint.toLowerCase().includes("social"),
    ).length;
    const studioSignals = ev7d.filter(
      (e) => e.event_type.startsWith("promo_") || e.endpoint.toLowerCase().includes("promo"),
    ).length;
    const authSignals = ev7d.filter(
      (e) =>
        e.event_type.includes("login") ||
        e.event_type.includes("auth") ||
        e.event_type.includes("unauthorized"),
    ).length;
    const mcpCronSignals = ev7d.filter(
      (e) => e.event_type.startsWith("mcp_") || e.event_type.startsWith("cron_"),
    ).length;

    const endpointCounts = new Map<string, number>();
    const ipCounts = new Map<string, number>();
    for (const e of ev24) {
      const w = Math.max(1, Number(e.occurrence_count ?? 1));
      endpointCounts.set(e.endpoint, (endpointCounts.get(e.endpoint) ?? 0) + w);
      if (e.ip_address) ipCounts.set(e.ip_address, (ipCounts.get(e.ip_address) ?? 0) + w);
    }

    const rlsSnap = (rlsSnapQ.data ?? null) as {
      tables_total?: number;
      tables_with_rls?: number;
      anon_write_grants?: number;
    } | null;

    // Hitung skor postur berbasis fakta nyata DB (0-100)
    let postureScore = 100;
    if (openAlerts.some((a) => a.severity === "CRITICAL")) postureScore -= 25;
    if (criticalHigh24h > 10) postureScore -= 15;
    else if (criticalHigh24h > 0) postureScore -= 5;
    if ((rlsSnap?.anon_write_grants ?? 0) > 0) postureScore -= 20;
    if (
      rlsSnap?.tables_total &&
      rlsSnap?.tables_with_rls &&
      rlsSnap.tables_with_rls < rlsSnap.tables_total
    ) {
      postureScore -= 10;
    }
    if (!isPromoTokenVaultReady()) postureScore -= 5;
    postureScore = Math.max(0, Math.min(100, postureScore));

    return {
      forbidden: false as const,
      postureScore,
      badges: {
        openAlerts: openAlerts.length,
        criticalHigh24h,
        webhookFailures,
        terasSignals,
      },
      kpis: {
        totalEvents24h: total24h,
        criticalHigh24h,
        openAlertsCount: openAlerts.length,
        webhookFailures7d: webhookFailures,
        terasReportsOpen: Number(terasReportsQ.count ?? 0),
        terasSanctionsActive: Number(sanctionsQ.count ?? 0),
        rlsTablesCovered: rlsSnap?.tables_with_rls ?? 0,
        rlsTablesTotal: rlsSnap?.tables_total ?? 0,
        studioVaultReady: isPromoTokenVaultReady(),
      },
      domainBreakdown: [
        { domain: "Auth & Portal", count7d: authSignals },
        { domain: "Commerce & Webhook", count7d: webhookFailures },
        { domain: "Teras Social-Commerce", count7d: terasSignals },
        { domain: "Studio Promosi", count7d: studioSignals },
        { domain: "MCP & Cron Jobs", count7d: mcpCronSignals },
      ],
      topEndpoints: Array.from(endpointCounts.entries())
        .map(([endpoint, count]) => ({ endpoint, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      topIps: Array.from(ipCounts.entries())
        .map(([ip, count]) => ({ ip, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      openAlerts: openAlerts.slice(0, 10),
      recentCritical: ev24
        .filter((e) => e.severity === "CRITICAL" || e.severity === "HIGH" || e.severity === "MEDIUM")
        .slice(0, 12),
    };
  });

/* -------------------------------------------------------------------------- */
/* 2. Rate Limit & Abuse Traffic                                              */
/* -------------------------------------------------------------------------- */

export const getSocRateLimitMonitor = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "ratelimit");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const [hitsQ, rlEventsQ] = await Promise.all([
      sb
        .from("rate_limit_hits")
        .select("key, window_start, hits")
        .gte("window_start", since24h)
        .order("hits", { ascending: false })
        .limit(80),
      sb
        .from("security_events")
        .select("id, endpoint, ip_address, reason_code, occurrence_count, created_at")
        .eq("event_type", "rate_limit_exceeded")
        .gte("created_at", since24h)
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    const failClosedBuckets = [
      "admin.login.ip",
      "admin.login.account",
      "user.login.ip",
      "user.login.account",
      "user.signup.ip",
      "order.create",
      "payment.proof.upload",
      "payment.verify",
      "topup.create",
      "topup.verify",
      "refund.process",
      "payout.process",
      "promo.ai.generate",
      "promo.video.render",
      "promo.publish",
      "promo.oauth.connect",
      "promo.stock.import",
      "promo.comment.reply",
    ];

    return {
      forbidden: false as const,
      failClosedBuckets,
      topHits: (hitsQ.data ?? []) as Array<{ key: string; window_start: string; hits: number }>,
      exceededEvents: (rlEventsQ.data ?? []) as Array<{
        id: string;
        endpoint: string;
        ip_address: string | null;
        reason_code: string;
        occurrence_count: number;
        created_at: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 3. Identitas, Portal Auth, RBAC & MCP                                      */
/* -------------------------------------------------------------------------- */

export const getSocAuthAndAccessMonitor = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "auth_access");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const since7d = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const [authEventsQ, mcpEventsQ, rolePermsQ, adminUsersQ] = await Promise.all([
      sb
        .from("security_events")
        .select("id, event_type, severity, actor_email_masked, ip_address, endpoint, reason_code, occurrence_count, created_at")
        .gte("created_at", since7d)
        .or("event_type.ilike.%login%,event_type.ilike.%portal%,event_type.ilike.%unauthorized%,event_type.ilike.%forbidden%")
        .order("created_at", { ascending: false })
        .limit(80),
      sb
        .from("security_events")
        .select("id, event_type, severity, actor_user_id, endpoint, reason_code, created_at")
        .eq("source_system", "mcp")
        .order("created_at", { ascending: false })
        .limit(40),
      sb
        .from("role_permissions")
        .select("role, permission_key")
        .in("permission_key", [
          "security.events.view",
          "security.settings.manage",
          "payments.verify",
          "refunds.process",
          "payouts.process",
          "settings.manage",
          "promo.publish",
          "promo.accounts.manage",
        ]),
      sb
        .from("user_roles")
        .select("user_id, role")
        .in("role", ["super_admin", "admin", "finance", "operator", "support"]),
    ]);

    return {
      forbidden: false as const,
      authEvents: (authEventsQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        actor_email_masked: string | null;
        ip_address: string | null;
        endpoint: string;
        reason_code: string;
        occurrence_count: number;
        created_at: string;
      }>,
      mcpEvents: (mcpEventsQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        actor_user_id: string | null;
        endpoint: string;
        reason_code: string;
        created_at: string;
      }>,
      sensitiveGrants: (rolePermsQ.data ?? []) as Array<{ role: string; permission_key: string }>,
      staffRoleCounts: ((adminUsersQ.data ?? []) as Array<{ role: string }>).reduce(
        (acc, r) => {
          acc[r.role] = (acc[r.role] ?? 0) + 1;
          return acc;
        },
        {} as Record<string, number>,
      ),
    };
  });

/* -------------------------------------------------------------------------- */
/* 4. Commerce, Webhook & Reseller Lhie Security                              */
/* -------------------------------------------------------------------------- */

export const getSocCommerceSecurity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "commerce");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const [payEventsQ, webhookSecQ, lhieAuditQ] = await Promise.all([
      sb
        .from("payment_events")
        .select("id, provider, event_type, status, error_message, created_at")
        .order("created_at", { ascending: false })
        .limit(80),
      sb
        .from("security_events")
        .select("id, event_type, severity, endpoint, reason_code, ip_address, occurrence_count, created_at")
        .or("source_system.eq.webhook,endpoint.ilike.%webhook%,endpoint.ilike.%lhie%")
        .order("created_at", { ascending: false })
        .limit(50),
      sb
        .from("audit_logs")
        .select("id, action, entity_type, created_at")
        .or("action.ilike.%lhie%,action.ilike.%payment%,action.ilike.%refund%,action.ilike.%payout%")
        .order("created_at", { ascending: false })
        .limit(25),
    ]);

    const events = (payEventsQ.data ?? []) as Array<{
      id: string;
      provider: string;
      event_type: string | null;
      status: string;
      error_message: string | null;
      created_at: string;
    }>;

    return {
      forbidden: false as const,
      summary: {
        total: events.length,
        processed: events.filter((e) => e.status === "processed").length,
        failed: events.filter((e) => e.status === "failed").length,
        rejected: events.filter((e) => e.status === "rejected").length,
        duplicate: events.filter((e) => e.status === "duplicate").length,
      },
      paymentEvents: events,
      webhookSecurityEvents: (webhookSecQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        endpoint: string;
        reason_code: string;
        ip_address: string | null;
        occurrence_count: number;
        created_at: string;
      }>,
      recentFinancialAudits: (lhieAuditQ.data ?? []) as Array<{
        id: string;
        action: string;
        entity_type: string;
        created_at: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 5. Keamanan Teras Social-Commerce                                          */
/* -------------------------------------------------------------------------- */

export const getSocTerasSecurity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "teras");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const { loadSocialGovernanceFlags } = await import("./social-governance.server");

    const [flags, terasEvQ, rulesQ, sanctionsQ, reportsQ] = await Promise.all([
      loadSocialGovernanceFlags(sb),
      sb
        .from("security_events")
        .select("id, event_type, severity, actor_user_id, endpoint, reason_code, occurrence_count, created_at")
        .or("event_type.ilike.teras_%,endpoint.ilike.%social%")
        .order("created_at", { ascending: false })
        .limit(80),
      sb
        .from("social_moderation_rules")
        .select("id, rule_type, pattern, action, is_active, created_at")
        .order("created_at", { ascending: false })
        .limit(80),
      sb
        .from("social_user_sanctions")
        .select("id, sanction_type, reason, expires_at, created_at")
        .is("revoked_at", null)
        .order("created_at", { ascending: false })
        .limit(40),
      sb
        .from("social_post_reports")
        .select("id, reason, status, created_at")
        .in("status", ["open", "reviewing"])
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    return {
      forbidden: false as const,
      flags,
      terasEvents: (terasEvQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        actor_user_id: string | null;
        endpoint: string;
        reason_code: string;
        occurrence_count: number;
        created_at: string;
      }>,
      moderationRules: (rulesQ.data ?? []) as Array<{
        id: string;
        rule_type: string;
        pattern: string;
        action: string;
        is_active: boolean;
      }>,
      activeSanctions: (sanctionsQ.data ?? []) as Array<{
        id: string;
        sanction_type: string;
        reason: string;
        expires_at: string | null;
        created_at: string;
      }>,
      openReports: (reportsQ.data ?? []) as Array<{
        id: string;
        reason: string;
        status: string;
        created_at: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 6. Keamanan Studio Promosi (Pindahan Penuh OWASP Studio)                   */
/* -------------------------------------------------------------------------- */

export const getSocStudioSecurity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "studio");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const { isPromoTokenVaultReady } = await import("./promo-security.server");

    const [secEvQ, auditsQ, accountsQ, usageQ, settingsQ] = await Promise.all([
      sb
        .from("security_events")
        .select("id, event_type, severity, reason_code, endpoint, occurrence_count, created_at")
        .or("event_type.ilike.promo_%,event_type.eq.ssrf_attempt_blocked,endpoint.ilike.%promo%")
        .order("created_at", { ascending: false })
        .limit(60),
      sb
        .from("audit_logs")
        .select("id, action, entity_type, created_at")
        .like("action", "promo.%")
        .order("created_at", { ascending: false })
        .limit(30),
      sb.from("promo_accounts").select("id, platform, status, is_sandbox"),
      sb.from("promo_usage").select("category, cost_usd, usage_month").limit(200),
      sb
        .from("promo_settings")
        .select("monthly_ai_budget_usd, publish_kill_switch, require_two_person_approval")
        .eq("slug", "ebrystore")
        .maybeSingle(),
    ]);

    const currentMonth = new Date().toISOString().slice(0, 7);
    const monthSpendUsd = ((usageQ.data ?? []) as Array<{ usage_month: string; cost_usd: number }>)
      .filter((u) => u.usage_month === currentMonth)
      .reduce((acc, u) => acc + Number(u.cost_usd ?? 0), 0);

    return {
      forbidden: false as const,
      vaultKeyReady: isPromoTokenVaultReady(),
      pexelsConfigured: Boolean(process.env["PEXELS_API_KEY"]?.trim()),
      pixabayConfigured: Boolean(process.env["PIXABAY_API_KEY"]?.trim()),
      aiConfigured: Boolean(process.env["GEMINI_API_KEY"]?.trim() || process.env["OPENAI_API_KEY"]?.trim()),
      monthSpendUsd: Math.round(monthSpendUsd * 100) / 100,
      monthlyBudgetUsd: Number(settingsQ.data?.monthly_ai_budget_usd ?? 25),
      killSwitchActive: Boolean(settingsQ.data?.publish_kill_switch),
      twoPersonApproval: Boolean(settingsQ.data?.require_two_person_approval ?? true),
      connectedAccounts: (accountsQ.data ?? []) as Array<{
        id: string;
        platform: string;
        status: string;
        is_sandbox: boolean;
      }>,
      studioSecurityEvents: (secEvQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        reason_code: string;
        endpoint: string;
        occurrence_count: number;
        created_at: string;
      }>,
      studioAudits: (auditsQ.data ?? []) as Array<{
        id: string;
        action: string;
        entity_type: string;
        created_at: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 7. Postur Database, RLS, Storage & Infrastruktur Cron/Email                */
/* -------------------------------------------------------------------------- */

export const getSocDatabasePosture = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "database");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const [snapQ, anonFnsQ, definerQ, bucketsQ] = await Promise.all([
      sb.rpc("security_catalog_snapshot"),
      sb.rpc("security_anon_functions"),
      sb.rpc("security_definer_missing_search_path"),
      sb.storage.listBuckets(),
    ]);

    return {
      forbidden: false as const,
      snapshot: (snapQ.data ?? {
        tables_total: 0,
        tables_with_rls: 0,
        anon_write_grants: 0,
        tables_without_policy: 0,
      }) as {
        tables_total: number;
        tables_with_rls: number;
        anon_write_grants: number;
        tables_without_policy: number;
      },
      anonFunctions: ((anonFnsQ.data ?? []) as Array<{ fn: string }>).map((r) => r.fn),
      definerMissingSearchPath: (definerQ.data ?? []) as Array<{ fn: string; args: string }>,
      buckets: ((bucketsQ.data ?? []) as Array<{
        id: string;
        name: string;
        public: boolean;
        file_size_limit: number | null;
        allowed_mime_types: string[] | null;
      }>).map((b) => ({
        id: b.id,
        public: Boolean(b.public),
        fileSizeLimit: b.file_size_limit,
        allowedMimeCount: b.allowed_mime_types?.length ?? 0,
        allowsDangerousMime: (b.allowed_mime_types ?? []).some((m) =>
          /svg|html|javascript|php/i.test(m),
        ),
      })),
    };
  });

export const getSocInfraAndCronHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "infra");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const [jobsQ, emailQ, cronSecQ] = await Promise.all([
      sb
        .from("scheduled_job_runs")
        .select("id, job_name, status, affected_count, error_message, started_at, finished_at")
        .order("started_at", { ascending: false })
        .limit(40),
      sb
        .from("email_dispatch_log")
        .select("id, template_key, status, error_message, created_at")
        .order("created_at", { ascending: false })
        .limit(30),
      sb
        .from("security_events")
        .select("id, event_type, severity, endpoint, ip_address, reason_code, created_at")
        .or("source_system.eq.internal_job,endpoint.ilike.%/api/public/jobs/%")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    return {
      forbidden: false as const,
      envChecklist: [
        { key: "SUPABASE_URL", present: Boolean(process.env["SUPABASE_URL"]?.trim()) },
        { key: "SUPABASE_SERVICE_ROLE_KEY", present: Boolean(process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim()) },
        { key: "JOBS_CRON_TOKEN", present: Boolean(process.env["JOBS_CRON_TOKEN"]?.trim()) },
        { key: "ADMIN_PORTAL_SECRET", present: Boolean(process.env["ADMIN_PORTAL_SECRET"]?.trim()) },
        { key: "PROMO_TOKEN_ENCRYPTION_KEY", present: Boolean(process.env["PROMO_TOKEN_ENCRYPTION_KEY"]?.trim()) },
      ],
      httpCronInventory: [
        "/api/public/jobs/email-dispatch",
        "/api/public/jobs/lhie-fulfillment",
        "/api/public/jobs/push-dispatch",
        "/api/public/jobs/sennpayy-reconcile",
        "/api/public/jobs/shopeepay-reconcile",
        "/api/public/jobs/telegram-dispatch",
      ],
      scheduledJobs: (jobsQ.data ?? []) as Array<{
        id: string;
        job_name: string;
        status: string;
        affected_count: number | null;
        error_message: string | null;
        started_at: string;
      }>,
      emailDispatch: (emailQ.data ?? []) as Array<{
        id: string;
        template_key: string | null;
        status: string;
        error_message: string | null;
        created_at: string;
      }>,
      cronSecurityEvents: (cronSecQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        endpoint: string;
        ip_address: string | null;
        reason_code: string;
        created_at: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 8. Audit Trail Terpadu & Pembersihan Retensi Event                         */
/* -------------------------------------------------------------------------- */

export const listSocUnifiedAuditTrail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        domain: z.enum(["all", "core", "commerce", "teras", "studio", "security"]).default("all"),
        q: z.string().trim().max(80).optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "audit");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    let query = sb
      .from("audit_logs")
      .select("id, action, entity_type, entity_id, actor_role, reason, ip, before_json, after_json, created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (data.domain === "studio") query = query.like("action", "promo.%");
    else if (data.domain === "teras") query = query.like("action", "social.%");
    else if (data.domain === "security")
      query = query.or("action.ilike.%security%,action.ilike.%portal%,action.ilike.%role%,action.ilike.%permission%");
    else if (data.domain === "commerce")
      query = query.or("action.ilike.%order%,action.ilike.%payment%,action.ilike.%refund%,action.ilike.%payout%,action.ilike.%topup%");
    if (data.q) query = query.ilike("action", `%${data.q.replace(/[%_]/g, "")}%`);

    const { data: rows } = await query;
    return {
      forbidden: false as const,
      items: ((rows ?? []) as Array<{
        id: string;
        action: string;
        entity_type: string;
        entity_id: string | null;
        actor_role: string | null;
        reason: string | null;
        ip: string | null;
        before_json: unknown;
        after_json: unknown;
        created_at: string;
      }>).map((r) => ({
        id: r.id,
        action: r.action,
        entity_type: r.entity_type,
        entity_id: r.entity_id,
        actor_role: r.actor_role,
        reason: r.reason,
        ip: r.ip,
        beforeText: r.before_json ? JSON.stringify(r.before_json, null, 2).slice(0, 2000) : null,
        afterText: r.after_json ? JSON.stringify(r.after_json, null, 2).slice(0, 2000) : null,
        created_at: r.created_at,
      })),
    };
  });

export const exportSocAuditCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "audit.export");
    if (!auth.ok) return { ok: false as const, csv: "" };
    const sb = await getAdminSb();
    const { escapeCsvCell } = await import("./promo-security.server");
    const { data } = await sb
      .from("audit_logs")
      .select("created_at, action, entity_type, entity_id, actor_role, ip, reason")
      .order("created_at", { ascending: false })
      .limit(250);
    const lines = ["Waktu,Action,Entity Type,Entity ID,Role,IP,Alasan"];
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      lines.push(
        [r.created_at, r.action, r.entity_type, r.entity_id ?? "", r.actor_role ?? "", r.ip ?? "", r.reason ?? ""]
          .map((v) => escapeCsvCell(v as string | null))
          .join(","),
      );
    }
    return { ok: true as const, csv: lines.join("\n") };
  });

export const runSocRetentionCleanup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ retentionDays: z.number().int().min(30).max(365).default(90) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "retention.cleanup", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };
    const sb = await getAdminSb();
    const { writeAudit } = await import("./authz.server");
    const { data: deletedCount, error } = await sb.rpc("cleanup_old_security_events", {
      _retention_days: data.retentionDays,
    });
    if (error) return { ok: false as const, error: "Gagal menjalankan pembersihan retensi event." };
    await writeAudit(auth.ctx, {
      action: "security.retention.cleanup",
      entityType: "security_events",
      entityId: "retention",
      after: { retentionDays: data.retentionDays, deletedCount: Number(deletedCount ?? 0) },
    });
    return { ok: true as const, deletedCount: Number(deletedCount ?? 0) };
  });
