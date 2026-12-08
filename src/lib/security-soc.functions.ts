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
          .select("id, event_type, severity, category, endpoint, ip_address, occurrence_count, detection_status, created_at, last_seen_at")
          .gte("last_seen_at", since24h)
          .order("last_seen_at", { ascending: false })
          .limit(300),
        sb
          .from("security_events")
          .select("id, event_type, severity, endpoint, occurrence_count")
          .gte("last_seen_at", since7d)
          .limit(800),
        sb
          .from("security_alerts")
          .select("id, title, severity, status, trigger_count, created_at")
          .in("status", ["OPEN", "ACKNOWLEDGED", "INVESTIGATING"])
          .order("last_triggered_at", { ascending: false })
          .limit(30),
        sb
          .from("payment_events")
          .select("id, provider, processing_status, created_at")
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
    const payEvents = ((payEventsQ.data ?? []) as Array<{
      id: string;
      provider: string;
      processing_status: string;
      created_at: string;
    }>).map((r) => ({
      id: r.id,
      provider: r.provider,
      status: r.processing_status,
      created_at: r.created_at,
    }));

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
        .select("bucket, subject, created_at")
        .gte("created_at", since24h)
        .order("created_at", { ascending: false })
        .limit(600),
      sb
        .from("security_events")
        .select("id, endpoint, ip_address, reason_code, occurrence_count, created_at, last_seen_at")
        .eq("event_type", "rate_limit_exceeded")
        .gte("last_seen_at", since24h)
        .order("last_seen_at", { ascending: false })
        .limit(60),
    ]);

    const aggHits = new Map<string, { key: string; window_start: string; hits: number }>();
    for (const row of (hitsQ.data ?? []) as Array<{
      bucket?: string;
      subject?: string;
      created_at?: string;
    }>) {
      const bucket = String(row.bucket ?? "unknown");
      const subject = String(row.subject ?? "anon").slice(0, 48);
      const composite = `${bucket}:${subject}`;
      const existing = aggHits.get(composite);
      if (existing) {
        existing.hits += 1;
      } else {
        aggHits.set(composite, {
          key: composite,
          window_start: String(row.created_at ?? since24h),
          hits: 1,
        });
      }
    }
    const topHits = Array.from(aggHits.values())
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 80);

    const failClosedBuckets = [
      "admin.login.ip",
      "admin.login.account",
      "user.signup.ip",
      "password.change",
      "order.create",
      "payment.proof",
      "refund.request",
      "qris.create",
      "topup.create",
      "po.create",
      "seller.payout",
      "admin.payout.decision",
      "admin.payment.decision",
      "admin.broadcast",
      "social.tip",
      "push.web_test",
      "mcp.upload",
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
      topHits,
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
        .select("id, event_type, severity, actor_email_masked, ip_address, endpoint, reason_code, occurrence_count, created_at, last_seen_at")
        .gte("last_seen_at", since7d)
        .or(
          "event_type.ilike.%login%,event_type.ilike.%portal%,event_type.ilike.%unauthorized%,event_type.ilike.%forbidden%,event_type.ilike.mobile_%,event_type.ilike.%turnstile%,event_type.ilike.%password_change%,source_system.eq.mobile_api",
        )
        .order("last_seen_at", { ascending: false })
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
          "security.events.read",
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
        .select("id, provider, event_type, processing_status, error, created_at")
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

    const events = ((payEventsQ.data ?? []) as Array<{
      id: string;
      provider: string;
      event_type: string | null;
      processing_status: string;
      error: string | null;
      created_at: string;
    }>).map((r) => ({
      id: r.id,
      provider: r.provider,
      event_type: r.event_type,
      status: r.processing_status,
      error_message: r.error,
      created_at: r.created_at,
    }));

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
        .select("id, template, status, error, created_at")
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
        "/api/public/jobs/digitalpedia-reconcile",
        "/api/public/jobs/email-dispatch",
        "/api/public/jobs/lhie-fulfillment",
        "/api/public/jobs/push-dispatch",
        "/api/public/jobs/sennpayy-reconcile",
        "/api/public/jobs/shopeepay-reconcile",
        "/api/public/jobs/telegram-dispatch",
        "/api/public/jobs/wa-dispatch",
        "https://api.ebrystore.my.id/health (Mobile API)",
      ],
      scheduledJobs: (jobsQ.data ?? []) as Array<{
        id: string;
        job_name: string;
        status: string;
        affected_count: number | null;
        error_message: string | null;
        started_at: string;
      }>,
      emailDispatch: ((emailQ.data ?? []) as Array<{
        id: string;
        template: string | null;
        status: string;
        error: string | null;
        created_at: string;
      }>).map((e) => ({
        id: e.id,
        template_key: e.template,
        status: e.status,
        error_message: e.error,
        created_at: e.created_at,
      })),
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
    const { data: cleanupRes, error } = await sb.rpc("cleanup_old_security_events", {
      _retention_days: data.retentionDays,
    });
    if (error) return { ok: false as const, error: "Gagal menjalankan pembersihan retensi event." };
    const parsedCleanup =
      cleanupRes && typeof cleanupRes === "object"
        ? (cleanupRes as { deleted_events?: number; deleted_alerts?: number })
        : null;
    const deletedCount = parsedCleanup
      ? Number(parsedCleanup.deleted_events ?? 0) + Number(parsedCleanup.deleted_alerts ?? 0)
      : Number(cleanupRes ?? 0);
    await writeAudit(auth.ctx, {
      action: "security.retention.cleanup",
      entityType: "security_events",
      entityId: "retention",
      after: { retentionDays: data.retentionDays, deletedCount },
    });
    return { ok: true as const, deletedCount };
  });

/* -------------------------------------------------------------------------- */
/* 9. Real-Time Live DDoS Radar, IP Blocklist, Cloudflare, Telegram & Rules   */
/* -------------------------------------------------------------------------- */

export const getSocLiveRadar = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "live.radar");
    if (!auth.ok) return { forbidden: true as const };

    const { getCachedSocSettings, getLiveTelemetrySnapshot } = await import(
      "./live-security-telemetry.server"
    );
    const { getCloudflareEdgeSnapshot, isCloudflareApiConfigured } = await import(
      "./cloudflare-edge.server"
    );
    const { getTurnstileSiteKey, isTurnstileEnforced } = await import("./turnstile.server");
    const { isTelegramBotTokenConfigured } = await import("./security-telegram.server");

    const telemetry = getLiveTelemetrySnapshot();
    const settings = getCachedSocSettings();
    const cloudflare = await getCloudflareEdgeSnapshot();

    return {
      forbidden: false as const,
      telemetry,
      cloudflare,
      runtimeStatus: {
        turnstileEnforced: isTurnstileEnforced(),
        turnstileSiteKey: getTurnstileSiteKey(),
        telegramTokenReady: isTelegramBotTokenConfigured(),
        cloudflareTokenReady: isCloudflareApiConfigured(),
        honeypotEnabled: settings.honeypot_enabled,
        honeypotAutoBlock: settings.honeypot_auto_block,
        freezeRegistration: settings.freeze_registration,
        hibpEnabled: settings.hibp_password_check_enabled,
        telegramAlertsEnabled: settings.telegram_alerts_enabled,
      },
    };
  });

export const getSocSettingsAndBlocks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requireSocAccess(context, "settings.read");
    if (!auth.ok) return { forbidden: true as const };

    const sb = await getAdminSb();
    const { DEFAULT_SOC_SETTINGS } = await import("./live-security-telemetry.server");
    const { getCloudflareEdgeSnapshot, isCloudflareApiConfigured } = await import(
      "./cloudflare-edge.server"
    );
    const { getTurnstileSiteKey, isTurnstileEnforced } = await import("./turnstile.server");
    const { isTelegramBotTokenConfigured, resolveTelegramChatId } = await import(
      "./security-telegram.server"
    );

    const [settingsQ, blocksQ, cloudflare] = await Promise.all([
      sb.from("security_soc_settings").select("*").eq("id", "default").maybeSingle(),
      sb
        .from("security_ip_blocks")
        .select(
          "id, ip_address, reason, source, cloudflare_rule_id, expires_at, is_active, hit_count, last_hit_at, created_at",
        )
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(100),
      getCloudflareEdgeSnapshot(),
    ]);

    const raw = (settingsQ.data ?? {}) as Partial<typeof DEFAULT_SOC_SETTINGS>;
    const settings = {
      ddos_rps_warn: Number(raw.ddos_rps_warn ?? DEFAULT_SOC_SETTINGS.ddos_rps_warn),
      ddos_rps_critical: Number(raw.ddos_rps_critical ?? DEFAULT_SOC_SETTINGS.ddos_rps_critical),
      ddos_ip_burst_10s: Number(raw.ddos_ip_burst_10s ?? DEFAULT_SOC_SETTINGS.ddos_ip_burst_10s),
      honeypot_enabled: raw.honeypot_enabled ?? DEFAULT_SOC_SETTINGS.honeypot_enabled,
      honeypot_auto_block: raw.honeypot_auto_block ?? DEFAULT_SOC_SETTINGS.honeypot_auto_block,
      freeze_registration: raw.freeze_registration ?? DEFAULT_SOC_SETTINGS.freeze_registration,
      hibp_password_check_enabled:
        raw.hibp_password_check_enabled ?? DEFAULT_SOC_SETTINGS.hibp_password_check_enabled,
      telegram_alerts_enabled:
        raw.telegram_alerts_enabled ?? DEFAULT_SOC_SETTINGS.telegram_alerts_enabled,
      telegram_min_severity: (raw.telegram_min_severity ??
        DEFAULT_SOC_SETTINGS.telegram_min_severity) as "MEDIUM" | "HIGH" | "CRITICAL",
      telegram_chat_id: String(raw.telegram_chat_id ?? ""),
      security_txt_contact: String(
        raw.security_txt_contact ?? DEFAULT_SOC_SETTINGS.security_txt_contact,
      ),
      security_txt_policy_url: String(
        raw.security_txt_policy_url ?? DEFAULT_SOC_SETTINGS.security_txt_policy_url,
      ),
      security_txt_preferred_languages: String(
        raw.security_txt_preferred_languages ??
          DEFAULT_SOC_SETTINGS.security_txt_preferred_languages,
      ),
      security_txt_canonical: String(
        raw.security_txt_canonical ?? DEFAULT_SOC_SETTINGS.security_txt_canonical,
      ),
      security_txt_expires_at: String(
        raw.security_txt_expires_at ?? DEFAULT_SOC_SETTINGS.security_txt_expires_at,
      ),
    };

    const blocks = (
      (blocksQ.data ?? []) as Array<{
        id: string;
        ip_address: string;
        reason: string;
        source: string;
        cloudflare_rule_id: string | null;
        expires_at: string | null;
        is_active: boolean;
        hit_count: number;
        last_hit_at: string | null;
        created_at: string;
      }>
    ).map((b) => ({
      id: b.id,
      ip_address: b.ip_address,
      reason: b.reason,
      source: b.source,
      cloudflare_rule_id: b.cloudflare_rule_id,
      expires_at: b.expires_at,
      is_active: Boolean(b.is_active),
      hit_count: Number(b.hit_count ?? 0),
      last_hit_at: b.last_hit_at,
      created_at: b.created_at,
    }));

    return {
      forbidden: false as const,
      settings,
      blocks,
      cloudflare,
      envStatus: {
        turnstileEnforced: isTurnstileEnforced(),
        turnstileSiteKey: getTurnstileSiteKey(),
        telegramBotTokenReady: isTelegramBotTokenConfigured(),
        telegramChatIdResolved: Boolean(resolveTelegramChatId(settings.telegram_chat_id)),
        cloudflareApiReady: isCloudflareApiConfigured(),
      },
    };
  });

const updateSocSettingsSchema = z
  .object({
    ddos_rps_warn: z.number().int().min(5).max(5000),
    ddos_rps_critical: z.number().int().min(10).max(20000),
    ddos_ip_burst_10s: z.number().int().min(10).max(5000),
    honeypot_enabled: z.boolean(),
    honeypot_auto_block: z.boolean(),
    freeze_registration: z.boolean(),
    hibp_password_check_enabled: z.boolean(),
    telegram_alerts_enabled: z.boolean(),
    telegram_min_severity: z.enum(["MEDIUM", "HIGH", "CRITICAL"]),
    telegram_chat_id: z
      .string()
      .trim()
      .max(32)
      .refine((v) => v === "" || /^-?[0-9]{4,32}$/.test(v), "Chat ID Telegram harus berupa angka."),
    security_txt_contact: z.string().trim().min(5).max(200),
    security_txt_policy_url: z.string().trim().url().max(240),
    security_txt_preferred_languages: z.string().trim().min(2).max(60),
    security_txt_canonical: z.string().trim().url().max(240),
    security_txt_expires_days: z.number().int().min(30).max(365).optional(),
  })
  .strict();

export const updateSocSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => updateSocSettingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "settings.update", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };

    if (data.ddos_rps_critical <= data.ddos_rps_warn) {
      return {
        ok: false as const,
        error: "Ambang RPS Kritis harus lebih besar dari Ambang RPS Waspada.",
      };
    }

    const sb = await getAdminSb();
    const { writeAudit } = await import("./authz.server");
    const { forceReloadSocRuntimeCache } = await import("./live-security-telemetry.server");

    const expiresAt = data.security_txt_expires_days
      ? new Date(Date.now() + data.security_txt_expires_days * 24 * 3600 * 1000).toISOString()
      : undefined;

    const payload = {
      id: "default",
      ddos_rps_warn: data.ddos_rps_warn,
      ddos_rps_critical: data.ddos_rps_critical,
      ddos_ip_burst_10s: data.ddos_ip_burst_10s,
      honeypot_enabled: data.honeypot_enabled,
      honeypot_auto_block: data.honeypot_auto_block,
      freeze_registration: data.freeze_registration,
      hibp_password_check_enabled: data.hibp_password_check_enabled,
      telegram_alerts_enabled: data.telegram_alerts_enabled,
      telegram_min_severity: data.telegram_min_severity,
      telegram_chat_id: data.telegram_chat_id || null,
      security_txt_contact: data.security_txt_contact,
      security_txt_policy_url: data.security_txt_policy_url,
      security_txt_preferred_languages: data.security_txt_preferred_languages,
      security_txt_canonical: data.security_txt_canonical,
      ...(expiresAt ? { security_txt_expires_at: expiresAt } : {}),
      updated_by: auth.ctx.userId,
      updated_at: new Date().toISOString(),
    };

    const { error } = await sb
      .from("security_soc_settings")
      .upsert(payload, { onConflict: "id" });
    if (error) {
      return { ok: false as const, error: "Gagal menyimpan pengaturan SOC." };
    }

    await forceReloadSocRuntimeCache();
    await writeAudit(auth.ctx, {
      action: "security.soc.settings_update",
      entityType: "security_soc_settings",
      entityId: "default",
      after: {
        ddos_rps_warn: data.ddos_rps_warn,
        ddos_rps_critical: data.ddos_rps_critical,
        honeypot_enabled: data.honeypot_enabled,
        honeypot_auto_block: data.honeypot_auto_block,
        freeze_registration: data.freeze_registration,
        hibp_password_check_enabled: data.hibp_password_check_enabled,
        telegram_alerts_enabled: data.telegram_alerts_enabled,
      },
    });

    return { ok: true as const };
  });

const blockIpSchema = z
  .object({
    ip: z.string().trim().min(3).max(64),
    reason: z.string().trim().min(3).max(160).default("Diblokir manual dari SOC Radar"),
    durationHours: z.number().int().min(0).max(720).default(24),
    syncCloudflare: z.boolean().default(false),
  })
  .strict();

export const blockSocIp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => blockIpSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "ip.block", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };

    const {
      forceReloadSocRuntimeCache,
      isLoopbackIp,
      normalizeIpAddress,
      setInMemoryIpBlock,
    } = await import("./live-security-telemetry.server");
    const { isCloudflareApiConfigured, syncIpBlockToCloudflare } = await import(
      "./cloudflare-edge.server"
    );
    const { writeAudit } = await import("./authz.server");
    const { recordSecurityEvent } = await import("./security-event.server");

    const normalizedIp = normalizeIpAddress(data.ip);
    if (!normalizedIp) {
      return { ok: false as const, error: "Format alamat IPv4/IPv6 tidak valid." };
    }
    if (isLoopbackIp(normalizedIp)) {
      return { ok: false as const, error: "Alamat loopback/localhost tidak boleh diblokir." };
    }

    const expiresAtMs =
      data.durationHours > 0 ? Date.now() + data.durationHours * 3600 * 1000 : null;
    const expiresAtIso = expiresAtMs ? new Date(expiresAtMs).toISOString() : null;

    let cfRuleId: string | null = null;
    let cfNote = "";
    if (data.syncCloudflare && isCloudflareApiConfigured()) {
      const cf = await syncIpBlockToCloudflare(normalizedIp, data.reason);
      if (cf.ok) cfRuleId = cf.ruleId;
      else cfNote = ` (Sync Cloudflare gagal: ${cf.error})`;
    }

    const sb = await getAdminSb();
    const { error } = await sb.from("security_ip_blocks").upsert(
      {
        ip_address: normalizedIp,
        reason: data.reason,
        source: "soc_manual",
        blocked_by: auth.ctx.userId,
        cloudflare_rule_id: cfRuleId,
        expires_at: expiresAtIso,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "ip_address" },
    );

    if (error) {
      return { ok: false as const, error: "Gagal menyimpan blokir IP ke database." };
    }

    // Aktifkan blokir instan di memori origin tanpa menunggu TTL cache
    setInMemoryIpBlock(normalizedIp, data.reason, expiresAtMs);
    await forceReloadSocRuntimeCache();

    await writeAudit(auth.ctx, {
      action: "security.ip.block",
      entityType: "security_ip_blocks",
      entityId: normalizedIp,
      after: { ip: normalizedIp, reason: data.reason, durationHours: data.durationHours, cfRuleId },
    });

    await recordSecurityEvent({
      eventType: "soc_ip_blocked",
      severity: "MEDIUM",
      category: "security_violation",
      endpoint: "/as/see/securityserv",
      reasonCode: "MANUAL_IP_BLOCK",
      actorUserId: auth.ctx.userId,
      ipAddress: normalizedIp,
      statusCode: 403,
      sourceSystem: "server_fn",
      metadata: { reason: data.reason, durationHours: data.durationHours, cloudflareSynced: Boolean(cfRuleId) },
    });

    return {
      ok: true as const,
      ip: normalizedIp,
      cloudflareSynced: Boolean(cfRuleId),
      note: cfNote,
    };
  });

export const unblockSocIp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "ip.unblock", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };

    const sb = await getAdminSb();
    const { data: row } = await sb
      .from("security_ip_blocks")
      .select("id, ip_address, cloudflare_rule_id")
      .eq("id", data.id)
      .maybeSingle();

    if (!row) return { ok: false as const, error: "Entri blokir IP tidak ditemukan." };

    const typedRow = row as { id: string; ip_address: string; cloudflare_rule_id: string | null };
    if (typedRow.cloudflare_rule_id) {
      const { removeIpBlockFromCloudflare } = await import("./cloudflare-edge.server");
      await removeIpBlockFromCloudflare(typedRow.cloudflare_rule_id);
    }

    const { error } = await sb
      .from("security_ip_blocks")
      .update({ is_active: false, cloudflare_rule_id: null, updated_at: new Date().toISOString() })
      .eq("id", data.id);

    if (error) return { ok: false as const, error: "Gagal mencabut blokir IP." };

    const { forceReloadSocRuntimeCache, removeInMemoryIpBlock } = await import(
      "./live-security-telemetry.server"
    );
    const { writeAudit } = await import("./authz.server");
    removeInMemoryIpBlock(typedRow.ip_address);
    await forceReloadSocRuntimeCache();

    await writeAudit(auth.ctx, {
      action: "security.ip.unblock",
      entityType: "security_ip_blocks",
      entityId: typedRow.ip_address,
      after: { ip: typedRow.ip_address, is_active: false },
    });

    return { ok: true as const, ip: typedRow.ip_address };
  });

export const toggleCloudflareUnderAttack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        level: z.enum(["medium", "high", "under_attack"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "cloudflare.security_level", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };

    const { setCloudflareSecurityLevel } = await import("./cloudflare-edge.server");
    const { writeAudit } = await import("./authz.server");

    const res = await setCloudflareSecurityLevel(data.level);
    if (!res.ok) return { ok: false as const, error: res.error };

    await writeAudit(auth.ctx, {
      action: "security.cloudflare.security_level",
      entityType: "cloudflare_zone",
      entityId: "ebrystore.my.id",
      after: { security_level: res.value },
    });
    return { ok: true as const, level: res.value };
  });

export const sendSocTelegramTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ chatId: z.string().trim().max(32).optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const auth = await requireSocAccess(context, "telegram.test", true);
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin security.settings.manage." };

    const { getCachedSocSettings } = await import("./live-security-telemetry.server");
    const { sendTelegramSecurityAlert } = await import("./security-telegram.server");

    const settings = getCachedSocSettings();
    const res = await sendTelegramSecurityAlert({
      severity: "HIGH",
      title: "Tes Koneksi Alert Ebrystore SOC",
      details: "Notifikasi keamanan Telegram terhubung dengan benar ke Command Center /as/see/securityserv.",
      endpoint: "/as/see/securityserv/rules",
      chatIdOverride: data.chatId || settings.telegram_chat_id,
      enabled: true,
      bypassCooldown: true,
    });

    if (!res.ok) {
      if (res.skipped === "missing_token") {
        return {
          ok: false as const,
          error: "SECURITY_TELEGRAM_BOT_TOKEN belum dipasang di environment server VPS.",
        };
      }
      if (res.skipped === "missing_chat_id") {
        return {
          ok: false as const,
          error: "Isi Telegram Chat ID terlebih dahulu sebelum mengirim tes alert.",
        };
      }
      return { ok: false as const, error: res.error ?? "Gagal mengirim pesan Telegram." };
    }
    return { ok: true as const };
  });
