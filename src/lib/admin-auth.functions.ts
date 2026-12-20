/**
 * Server functions autentikasi terpisah untuk:
 * 1. Portal khusus Admin (`/as/feb/auth/admin`) -> menerbitkan cookie HttpOnly `ebry_admin_portal` (scope `admin`).
 * 2. Portal Pertumbuhan (`/see/masuk`) -> menerbitkan cookie HttpOnly `ebry_admin_portal` (scope `see`).
 * 3. Portal User (`/auth` & `/auth/callback`) -> menghapus cookie admin & memblokir akun admin/staf.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GENERIC_ADMIN_LOGIN_ERROR =
  "Email atau kata sandi salah, atau akun tidak memiliki akses admin.";
const USER_PORTAL_BLOCKED_ERROR = "Akun tidak dapat masuk melalui halaman ini.";

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

async function createEphemeralAuthClient(accessToken?: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error("Konfigurasi autentikasi server belum lengkap.");
  }
  const customFetch: typeof fetch = (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    }
    if (isNewSupabaseApiKey(key) && headers.get("Authorization") === `Bearer ${key}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
  return createClient(url, key, {
    global: {
      fetch: customFetch,
      ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
    },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function getClientIp(): Promise<string> {
  try {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { clientIpFrom } = await import("./client-ip.server");
    return clientIpFrom((name) => getRequestHeader(name)) ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function getRequestHostAndUa(): Promise<{ host: string; userAgent: string }> {
  try {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { resolveCanonicalRequestHost } = await import("./portal-domains");
    const host = resolveCanonicalRequestHost(
      getRequestHeader("host"),
      getRequestHeader("x-forwarded-host"),
    );
    const userAgent = getRequestHeader("user-agent") ?? "";
    return { host, userAgent };
  } catch {
    return { host: "", userAgent: "" };
  }
}

/**
 * Evaluasi status MFA TOTP (fail-closed) untuk sesi admin maupun pertumbuhan (`/see/masuk`).
 * - Memuat sesi penuh via `setSession()` sebelum memanggil API MFA `@supabase/auth-js`.
 * - Jika akun memiliki faktor TOTP terverifikasi (`nextLevel === "aal2"`), menerbitkan tiket
 *   terenkripsi server-side (`mfaTicket`) tanpa membocorkan token AAL1 ke browser.
 * - Setiap galat API MFA gagal tertutup (menolak login, tidak pernah lanjut menerbitkan cookie).
 */
async function evaluatePortalMfaChallenge(params: {
  userId: string;
  accessToken: string;
  refreshToken: string;
  portalScope: "admin" | "see";
  targetPortal: "admin" | "studio" | "security" | "scale" | "ai" | "finance" | "trences";
  endpoint: string;
  actorEmail: string;
}): Promise<
  | { status: "not_required" }
  | { status: "required"; mfaTicket: string }
  | { status: "error"; error: string }
> {
  const portal = await import("./admin-portal.server");
  const { createMfaChallengeTicket } = await import("./admin-mfa-ticket.server");
  const mfaClient = await createEphemeralAuthClient(params.accessToken);

  try {
    const { error: setErr } = await mfaClient.auth.setSession({
      access_token: params.accessToken,
      refresh_token: params.refreshToken,
    });
    if (setErr) {
      await logPortalSecurityEvent({
        eventType: "portal_mfa_session_init_failed",
        severity: "HIGH",
        category: "security_violation",
        endpoint: params.endpoint,
        reasonCode: "MFA_SET_SESSION_FAILED",
        actorUserId: params.userId,
        actorEmail: params.actorEmail,
        statusCode: 500,
      });
      return { status: "error", error: "Gagal memverifikasi status keamanan akun. Coba lagi." };
    }

    const { data: aal, error: aalErr } = await mfaClient.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalErr || !aal) {
      await logPortalSecurityEvent({
        eventType: "portal_mfa_aal_check_failed",
        severity: "HIGH",
        category: "security_violation",
        endpoint: params.endpoint,
        reasonCode: "MFA_AAL_CHECK_FAILED",
        actorUserId: params.userId,
        actorEmail: params.actorEmail,
        statusCode: 500,
      });
      return { status: "error", error: "Gagal memverifikasi status 2FA akun. Coba lagi." };
    }

    if (aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
      const { data: factors, error: facErr } = await mfaClient.auth.mfa.listFactors();
      const totp = factors?.totp?.find((f) => f.status === "verified");
      if (facErr || !totp) {
        await logPortalSecurityEvent({
          eventType: "portal_mfa_factor_missing",
          severity: "HIGH",
          category: "security_violation",
          endpoint: params.endpoint,
          reasonCode: "MFA_FACTOR_LOOKUP_FAILED",
          actorUserId: params.userId,
          actorEmail: params.actorEmail,
          statusCode: 500,
        });
        return { status: "error", error: "Faktor autentikator 2FA tidak dapat diverifikasi. Coba lagi." };
      }

      const { data: challenge, error: chErr } = await mfaClient.auth.mfa.challenge({
        factorId: totp.id,
      });
      if (chErr || !challenge) {
        await logPortalSecurityEvent({
          eventType: "portal_mfa_challenge_failed",
          severity: "HIGH",
          category: "security_violation",
          endpoint: params.endpoint,
          reasonCode: "MFA_CHALLENGE_FAILED",
          actorUserId: params.userId,
          actorEmail: params.actorEmail,
          statusCode: 500,
        });
        return { status: "error", error: "Gagal memulai tantangan 2FA. Coba lagi." };
      }

      const { userAgent } = await getRequestHostAndUa();
      const mfaTicket = createMfaChallengeTicket({
        userId: params.userId,
        accessToken: params.accessToken,
        refreshToken: params.refreshToken,
        factorId: totp.id,
        challengeId: challenge.id,
        portalScope: params.portalScope,
        targetPortal: params.targetPortal,
        uaHash: portal.hashUserAgent(userAgent),
      });
      return { status: "required", mfaTicket };
    }

    return { status: "not_required" };
  } catch {
    await logPortalSecurityEvent({
      eventType: "portal_mfa_unexpected_error",
      severity: "HIGH",
      category: "security_violation",
      endpoint: params.endpoint,
      reasonCode: "MFA_UNEXPECTED_ERROR",
      actorUserId: params.userId,
      actorEmail: params.actorEmail,
      statusCode: 500,
    });
    return { status: "error", error: "Gagal memverifikasi keamanan dua langkah. Coba lagi." };
  }
}

async function maybeMintCrossHostHandoff(params: {
  userId: string;
  portalScope: "admin" | "see" | "staff";
  targetPortal: "admin" | "studio" | "security" | "scale" | "ai" | "finance" | "trences" | "staff";
  targetPath?: string;
  accessToken: string;
  refreshToken: string;
}): Promise<string | null> {
  const { host, userAgent } = await getRequestHostAndUa();
  const { PORTAL_HOSTS, isProductionPortalHost, normalizeHostname } = await import(
    "./portal-domains"
  );
  if (!isProductionPortalHost(host)) return null;
  if (normalizeHostname(host) === PORTAL_HOSTS[params.targetPortal]) return null;

  const { createPortalHandoffToken } = await import("./portal-handoff.server");
  const handoff = await createPortalHandoffToken({
    userId: params.userId,
    portalScope: params.portalScope,
    targetPortal: params.targetPortal,
    targetPath: params.targetPath,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    userAgent,
  });
  return handoff.ok ? handoff.handoffUrl : null;
}

async function randomDelay(minMs = 140, maxMs = 280) {
  if (process.env.VITEST) return;
  const ms = minMs + Math.floor(Math.random() * (maxMs - minMs));
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function logPortalSecurityEvent(params: {
  eventType: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  category: "access_denial" | "suspicious_activity" | "security_violation";
  endpoint: string;
  reasonCode: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  statusCode?: number;
  metadata?: Record<string, unknown>;
}) {
  try {
    const { recordSecurityEvent } = await import("./security-event.server");
    await recordSecurityEvent({
      ...params,
      sourceSystem: "server_fn",
    });
  } catch {
    /* fail-safe */
  }
}

/* --------------------- Konfigurasi Portal Admin & Turnstile --------------------- */

export const getTurnstileClientConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { getTurnstileSiteKey, isTurnstileEnforced } = await import("./turnstile.server");
  const enabled = isTurnstileEnforced();
  return {
    enabled,
    siteKey: enabled ? getTurnstileSiteKey() : null,
  };
});

export const getAdminPortalConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { isAdminPortalPasscodeConfigured } = await import("./admin-portal.server");
  const { getTurnstileSiteKey, isTurnstileEnforced } = await import("./turnstile.server");
  const turnstileEnabled = isTurnstileEnforced();
  return {
    passcodeRequired: isAdminPortalPasscodeConfigured(),
    turnstileEnabled,
    turnstileSiteKey: turnstileEnabled ? getTurnstileSiteKey() : null,
  };
});

const passwordBreachSchema = z.object({
  password: z.string().min(8).max(200),
});

/** Periksa apakah kata sandi baru muncul dalam kebocoran publik HIBP (k-Anonymity). */
export const checkPasswordBreach = createServerFn({ method: "POST" })
  .validator((data: unknown) => passwordBreachSchema.parse(data))
  .handler(async ({ data }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { getCachedSocSettings } = await import("./live-security-telemetry.server");
    const { checkPwnedPassword, formatPwnedPasswordError } = await import("./hibp-password.server");

    const ip = await getClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "user.login");
    if (limited) return { ok: false as const, pwned: false, error: limited.error };

    if (!getCachedSocSettings().hibp_password_check_enabled) {
      return { ok: true as const, pwned: false, breachCount: 0 };
    }

    const res = await checkPwnedPassword(data.password);
    if (res.pwned) {
      return {
        ok: true as const,
        pwned: true,
        breachCount: res.breachCount,
        error: formatPwnedPasswordError(res.breachCount),
      };
    }
    return { ok: true as const, pwned: false, breachCount: 0 };
  });

/* --------------------- Login Portal Khusus Admin --------------------- */

const adminLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  passcode: z.string().trim().max(120).optional(),
  /** Honeypot anti-bot: wajib kosong untuk pengguna manusia. */
  website: z.string().max(200).optional(),
  turnstileToken: z.string().max(2048).optional(),
  targetPortal: z.enum(["admin", "security", "scale", "ai", "finance", "trences"]).optional(),
});

export const adminPortalSignIn = createServerFn({ method: "POST" })
  .validator((data: unknown) => adminLoginSchema.parse(data))
  .handler(async ({ data }) => {
    const portal = await import("./admin-portal.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { loadAccess, writeAudit } = await import("./authz.server");

    portal.clearAdminPortalCookie();

    const ip = await getClientIp();
    const emailHash = portal.hashEmailForRateLimit(data.email);

    // Honeypot terisi: bot otomatis ditolak tanpa membocorkan informasi.
    if (data.website && data.website.trim().length > 0) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_bot_honeypot",
        severity: "HIGH",
        category: "suspicious_activity",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "HONEYPOT_TRIGGERED",
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    const [ipLimited, accountLimited] = await Promise.all([
      enforceRateLimit(`ip:${ip}`, "admin.login.ip"),
      enforceRateLimit(`acct:${emailHash}`, "admin.login.account"),
    ]);
    if (ipLimited) return { ok: false as const, error: ipLimited.error };
    if (accountLimited) return { ok: false as const, error: accountLimited.error };

    const { verifyTurnstileToken } = await import("./turnstile.server");
    const tsCheck = await verifyTurnstileToken({
      token: data.turnstileToken,
      expectedAction: "admin_login",
      clientIp: ip,
    });
    if (!tsCheck.ok) {
      await logPortalSecurityEvent({
        eventType: "turnstile_verification_failed",
        severity: "HIGH",
        category: "suspicious_activity",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: tsCheck.reasonCode,
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, error: tsCheck.error };
    }

    if (!portal.verifyAdminPortalPasscode(data.passcode)) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_invalid_passcode",
        severity: "HIGH",
        category: "access_denial",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "INVALID_ADMIN_PASSCODE",
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    const authClient = await createEphemeralAuthClient();
    const { data: authData, error: signInError } = await authClient.auth.signInWithPassword({
      email: data.email.trim(),
      password: data.password,
    });

    if (signInError || !authData.session || !authData.user) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_login_failed",
        severity: "HIGH",
        category: "access_denial",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "INVALID_CREDENTIALS",
        actorEmail: data.email,
        statusCode: 401,
      });
      await randomDelay();
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    const userId = authData.user.id;
    const accessToken = authData.session.access_token;
    const refreshToken = authData.session.refresh_token;
    const userClient = await createEphemeralAuthClient(accessToken);

    const access = await loadAccess({ supabase: userClient, userId });
    if (!portal.isAdminPortalAccount(access)) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_unauthorized_role",
        severity: "HIGH",
        category: "security_violation",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "NON_ADMIN_ON_ADMIN_PORTAL",
        actorUserId: userId,
        actorRole: access.roles.join(",") || "customer",
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    const { host } = await getRequestHostAndUa();
    const { portalKindFromHost } = await import("./portal-domains");
    const hostKind = portalKindFromHost(host);
    const resolvedTarget: "admin" | "security" | "scale" | "ai" | "finance" | "trences" =
      data.targetPortal === "trences" || hostKind === "trences"
        ? "trences"
        : data.targetPortal === "finance" || hostKind === "finance"
          ? "finance"
          : data.targetPortal === "ai" || hostKind === "ai"
            ? "ai"
            : data.targetPortal === "scale" || hostKind === "scale"
              ? "scale"
              : data.targetPortal === "security" || hostKind === "security"
                ? "security"
                : "admin";

    // Strict owner-only enforcement for Finance OS (`as-finance-system`) & Trenches (`trences-system`)
    if ((resolvedTarget === "finance" || resolvedTarget === "trences") && !access.isSuperAdmin) {
      await logPortalSecurityEvent({
        eventType: "owner_portal_unauthorized_role",
        severity: "CRITICAL",
        category: "security_violation",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "NON_SUPER_ADMIN_OWNER_PORTAL",
        actorUserId: userId,
        actorRole: access.roles.join(",") || "admin",
        actorEmail: data.email,
        statusCode: 403,
        metadata: { targetPortal: resolvedTarget },
      });
      await randomDelay();
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    // Periksa apakah akun admin mengaktifkan Supabase MFA (TOTP 2FA) — wajib fail-closed!
    const mfaOutcome = await evaluatePortalMfaChallenge({
      userId,
      accessToken,
      refreshToken,
      portalScope: "admin",
      targetPortal: resolvedTarget,
      endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
      actorEmail: data.email.trim(),
    });
    if (mfaOutcome.status === "error") {
      await randomDelay();
      return { ok: false as const, error: mfaOutcome.error };
    }
    if (mfaOutcome.status === "required") {
      // Tidak menerbitkan cookie admin dan tidak membocorkan token AAL1 ke browser.
      return {
        ok: true as const,
        mfaRequired: true as const,
        mfaTicket: mfaOutcome.mfaTicket,
      };
    }

    const expiresAt = portal.setAdminPortalCookie(userId, "admin");
    await writeAudit(
      { supabase: userClient, userId },
      {
        action: "admin.portal_login",
        entityType: "auth_session",
        entityId: userId,
        after: { portal: "admin", mfa: false, roles: access.roles },
        reason: "Login melalui portal khusus admin",
      },
    );

    const handoffUrl = await maybeMintCrossHostHandoff({
      userId,
      portalScope: "admin",
      targetPortal: resolvedTarget,
      accessToken,
      refreshToken,
    });

    return {
      ok: true as const,
      mfaRequired: false as const,
      accessToken,
      refreshToken,
      expiresAt,
      handoffUrl,
      targetPortal: resolvedTarget,
    };
  });

const adminMfaSchema = z.object({
  mfaTicket: z.string().min(40).max(16384),
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, "Kode verifikasi harus 6 digit angka."),
  targetPortal: z.enum(["admin", "studio", "security", "scale", "ai", "finance", "trences"]).optional(),
});

export const adminPortalVerifyMfa = createServerFn({ method: "POST" })
  .validator((data: unknown) => adminMfaSchema.parse(data))
  .handler(async ({ data }) => {
    const portal = await import("./admin-portal.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { loadAccess, writeAudit } = await import("./authz.server");
    const { markMfaTicketConsumed, readMfaChallengeTicket } = await import(
      "./admin-mfa-ticket.server"
    );

    portal.clearAdminPortalCookie();

    const ip = await getClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "admin.login.ip");
    if (limited) return { ok: false as const, error: limited.error };

    const { host, userAgent } = await getRequestHostAndUa();
    const ticketRes = readMfaChallengeTicket(data.mfaTicket, portal.hashUserAgent(userAgent));
    if (!ticketRes.ok) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_mfa_ticket_invalid",
        severity: "HIGH",
        category: "access_denial",
        endpoint: portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: `MFA_TICKET_${ticketRes.reason}`,
        statusCode: 401,
      });
      return { ok: false as const, error: "Sesi verifikasi berakhir atau tidak valid. Silakan masuk ulang." };
    }
    const ticket = ticketRes.payload;

    const acctLimited = await enforceRateLimit(`mfa:${ticket.userId}`, "admin.login.account");
    if (acctLimited) return { ok: false as const, error: acctLimited.error };

    const client = await createEphemeralAuthClient(ticket.accessToken);
    const { error: setErr } = await client.auth.setSession({
      access_token: ticket.accessToken,
      refresh_token: ticket.refreshToken,
    });
    if (setErr) {
      return { ok: false as const, error: "Sesi verifikasi berakhir. Silakan masuk ulang." };
    }

    const { data: verified, error: verifyErr } = await client.auth.mfa.verify({
      factorId: ticket.factorId,
      challengeId: ticket.challengeId,
      code: data.code,
    });
    if (verifyErr || !verified) {
      await logPortalSecurityEvent({
        eventType: "admin_portal_mfa_failed",
        severity: "HIGH",
        category: "access_denial",
        endpoint: ticket.portalScope === "see" ? "/see/masuk" : portal.ADMIN_PORTAL_LOGIN_PATH,
        reasonCode: "INVALID_MFA_CODE",
        actorUserId: ticket.userId,
        statusCode: 401,
      });
      return { ok: false as const, error: "Kode autentikator salah atau kedaluwarsa." };
    }

    const { data: sessData } = await client.auth.getSession();
    const session = sessData.session;
    const userId = session?.user?.id;
    if (!session || !userId || userId !== ticket.userId) {
      return { ok: false as const, error: "Gagal menyelesaikan sesi verifikasi." };
    }

    const { data: postAal, error: postAalErr } =
      await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (postAalErr || postAal?.currentLevel !== "aal2") {
      return { ok: false as const, error: "Verifikasi tingkat keamanan AAL2 belum terpenuhi." };
    }

    markMfaTicketConsumed(ticket.nonce, ticket.exp);

    const authedClient = await createEphemeralAuthClient(session.access_token);
    const access = await loadAccess({ supabase: authedClient, userId });
    if (!portal.isAdminPortalAccount(access)) {
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }

    // Scope cookie mengikuti tiket asal (scope "see" tidak pernah boleh naik ke "admin").
    const expiresAt = portal.setAdminPortalCookie(userId, ticket.portalScope);
    await writeAudit(
      { supabase: authedClient, userId },
      {
        action: ticket.portalScope === "see" ? "see.portal_login" : "admin.portal_login",
        entityType: "auth_session",
        entityId: userId,
        after: { portal: ticket.portalScope, mfa: true, roles: access.roles },
        reason:
          ticket.portalScope === "see"
            ? "Login portal pertumbuhan dengan verifikasi 2FA TOTP"
            : "Login portal admin dengan verifikasi 2FA TOTP",
      },
    );

    const { portalKindFromHost } = await import("./portal-domains");
    const hostKind = portalKindFromHost(host);
    const resolvedTarget: "admin" | "studio" | "security" | "scale" | "ai" | "finance" | "trences" =
      ticket.portalScope === "see"
        ? "studio"
        : data.targetPortal === "trences" ||
            ticket.targetPortal === "trences" ||
            hostKind === "trences"
          ? "trences"
          : data.targetPortal === "finance" ||
              ticket.targetPortal === "finance" ||
              hostKind === "finance"
            ? "finance"
            : data.targetPortal === "ai" || ticket.targetPortal === "ai" || hostKind === "ai"
              ? "ai"
              : data.targetPortal === "scale" ||
                  ticket.targetPortal === "scale" ||
                  hostKind === "scale"
                ? "scale"
                : data.targetPortal === "security" ||
                    ticket.targetPortal === "security" ||
                    hostKind === "security"
                  ? "security"
                  : "admin";
    if ((resolvedTarget === "finance" || resolvedTarget === "trences") && !access.isSuperAdmin) {
      return { ok: false as const, error: GENERIC_ADMIN_LOGIN_ERROR };
    }
    const handoffUrl = await maybeMintCrossHostHandoff({
      userId,
      portalScope: ticket.portalScope,
      targetPortal: resolvedTarget,
      ...(resolvedTarget === "studio" ? { targetPath: "/see/studio" } : {}),
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    });

    return {
      ok: true as const,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt,
      handoffUrl,
      targetPortal: resolvedTarget,
    };
  });

/* --------------------- Login Portal Pertumbuhan (/see/masuk) --------------------- */

const growthLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(200),
  turnstileToken: z.string().max(2048).optional(),
});

export const growthPortalSignIn = createServerFn({ method: "POST" })
  .validator((data: unknown) => growthLoginSchema.parse(data))
  .handler(async ({ data }) => {
    const portal = await import("./admin-portal.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { loadAccess, writeAudit } = await import("./authz.server");

    portal.clearAdminPortalCookie();

    const ip = await getClientIp();
    const emailHash = portal.hashEmailForRateLimit(data.email);
    const [ipLimited, accountLimited] = await Promise.all([
      enforceRateLimit(`ip:${ip}`, "admin.login.ip"),
      enforceRateLimit(`acct:${emailHash}`, "admin.login.account"),
    ]);
    if (ipLimited) return { ok: false as const, error: ipLimited.error };
    if (accountLimited) return { ok: false as const, error: accountLimited.error };

    const { verifyTurnstileToken } = await import("./turnstile.server");
    const tsCheck = await verifyTurnstileToken({
      token: data.turnstileToken,
      expectedAction: "growth_login",
      clientIp: ip,
    });
    if (!tsCheck.ok) {
      await logPortalSecurityEvent({
        eventType: "turnstile_verification_failed",
        severity: "HIGH",
        category: "suspicious_activity",
        endpoint: "/see/masuk",
        reasonCode: tsCheck.reasonCode,
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, error: tsCheck.error };
    }

    const authClient = await createEphemeralAuthClient();
    const { data: authData, error: signInError } = await authClient.auth.signInWithPassword({
      email: data.email.trim(),
      password: data.password,
    });
    if (signInError || !authData.session || !authData.user) {
      const { recordSecurityEvent } = await import("./security-event.server");
      await recordSecurityEvent({
        eventType: "see_portal_login_failed",
        severity: "MEDIUM",
        category: "access_denial",
        actorEmail: data.email.trim(),
        ipAddress: ip,
        endpoint: "serverFn:see:login",
        routeTemplate: "/see/masuk",
        actionName: "see.portal_login",
        statusCode: 401,
        reasonCode: "INVALID_CREDENTIALS",
        sourceSystem: "server_fn",
      });
      await randomDelay();
      return { ok: false as const, error: "Email atau kata sandi salah." };
    }

    const userId = authData.user.id;
    const accessToken = authData.session.access_token;
    const refreshToken = authData.session.refresh_token;
    const userClient = await createEphemeralAuthClient(accessToken);

    const access = await loadAccess({ supabase: userClient, userId });
    if (!portal.isAdminPortalAccount(access)) {
      const { recordSecurityEvent } = await import("./security-event.server");
      await recordSecurityEvent({
        eventType: "see_portal_unauthorized_role",
        severity: "HIGH",
        category: "access_denial",
        actorUserId: userId,
        actorEmail: data.email.trim(),
        actorRole: access.roles.join(","),
        ipAddress: ip,
        endpoint: "serverFn:see:login",
        routeTemplate: "/see/masuk",
        actionName: "see.portal_login",
        statusCode: 403,
        reasonCode: "ROLE_NOT_ALLOWED",
        sourceSystem: "server_fn",
      });
      await randomDelay();
      return { ok: false as const, error: "Email atau kata sandi salah." };
    }

    // Tegakkan cek MFA TOTP yang sama pada portal pertumbuhan (`/see/masuk`).
    const mfaOutcome = await evaluatePortalMfaChallenge({
      userId,
      accessToken,
      refreshToken,
      portalScope: "see",
      targetPortal: "studio",
      endpoint: "/see/masuk",
      actorEmail: data.email.trim(),
    });
    if (mfaOutcome.status === "error") {
      await randomDelay();
      return { ok: false as const, error: mfaOutcome.error };
    }
    if (mfaOutcome.status === "required") {
      return {
        ok: true as const,
        mfaRequired: true as const,
        mfaTicket: mfaOutcome.mfaTicket,
      };
    }

    // Scope `see` saja: TIDAK dapat mengakses `/admin` maupun server function admin!
    portal.setAdminPortalCookie(userId, "see");
    await writeAudit(
      { supabase: userClient, userId },
      {
        action: "see.portal_login",
        entityType: "auth_session",
        entityId: userId,
        after: { portal: "see", mfa: false, roles: access.roles },
      },
    );

    const handoffUrl = await maybeMintCrossHostHandoff({
      userId,
      portalScope: "see",
      targetPortal: "studio",
      targetPath: "/see/studio",
      accessToken,
      refreshToken,
    });

    return {
      ok: true as const,
      mfaRequired: false as const,
      accessToken,
      refreshToken,
      handoffUrl,
    };
  });

/* --------------------- Login Portal User (/auth) --------------------- */

const userLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  turnstileToken: z.string().max(2048).optional(),
});

export const userPortalSignIn = createServerFn({ method: "POST" })
  .validator((data: unknown) => userLoginSchema.parse(data))
  .handler(async ({ data }) => {
    const portal = await import("./admin-portal.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { loadAccess } = await import("./authz.server");

    // Setiap upaya login di halaman user wajib membersihkan cookie portal admin.
    portal.clearAdminPortalCookie();

    const ip = await getClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "user.login");
    if (limited) return { ok: false as const, error: limited.error };

    const { verifyTurnstileToken } = await import("./turnstile.server");
    const tsCheck = await verifyTurnstileToken({
      token: data.turnstileToken,
      expectedAction: "login",
      clientIp: ip,
    });
    if (!tsCheck.ok) {
      await logPortalSecurityEvent({
        eventType: "turnstile_verification_failed",
        severity: "MEDIUM",
        category: "suspicious_activity",
        endpoint: "/auth",
        reasonCode: tsCheck.reasonCode,
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, code: "TURNSTILE_FAILED" as const, error: tsCheck.error };
    }

    const authClient = await createEphemeralAuthClient();
    const { data: authData, error: signInError } = await authClient.auth.signInWithPassword({
      email: data.email.trim(),
      password: data.password,
    });

    if (signInError || !authData.session || !authData.user) {
      const msg = signInError?.message ?? "";
      if (msg.includes("Invalid login credentials")) {
        return { ok: false as const, code: "INVALID_CREDENTIALS" as const, error: "Email atau kata sandi salah." };
      }
      if (msg.includes("Email not confirmed")) {
        return {
          ok: false as const,
          code: "EMAIL_NOT_CONFIRMED" as const,
          error: "Email belum dikonfirmasi. Periksa kotak masuk email kamu terlebih dahulu.",
        };
      }
      return { ok: false as const, code: "AUTH_ERROR" as const, error: "Gagal masuk. Coba lagi." };
    }

    const userId = authData.user.id;
    const accessToken = authData.session.access_token;
    const refreshToken = authData.session.refresh_token;
    const userClient = await createEphemeralAuthClient(accessToken);

    const access = await loadAccess({ supabase: userClient, userId });
    if (portal.isAdminPortalAccount(access)) {
      await logPortalSecurityEvent({
        eventType: "admin_login_blocked_on_user_portal",
        severity: "HIGH",
        category: "access_denial",
        endpoint: "/auth",
        reasonCode: "ADMIN_ON_USER_PORTAL",
        actorUserId: userId,
        actorRole: access.roles.join(",") || "admin",
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return {
        ok: false as const,
        code: "INVALID_CREDENTIALS" as const,
        error: "Email atau kata sandi salah.",
      };
    }

    return {
      ok: true as const,
      accessToken,
      refreshToken,
    };
  });

/* --------------------- Daftar Akun Portal User (/auth) --------------------- */

const userSignUpSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
  redirectPath: z.string().max(240).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

export const userPortalSignUp = createServerFn({ method: "POST" })
  .validator((data: unknown) => userSignUpSchema.parse(data))
  .handler(async ({ data }) => {
    const portal = await import("./admin-portal.server");
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { getCachedSocSettings } = await import("./live-security-telemetry.server");
    const { verifyTurnstileToken } = await import("./turnstile.server");
    const { checkPwnedPassword, formatPwnedPasswordError } = await import("./hibp-password.server");

    portal.clearAdminPortalCookie();

    const socSettings = getCachedSocSettings();
    if (socSettings.freeze_registration) {
      return {
        ok: false as const,
        code: "REGISTRATION_FROZEN" as const,
        error: "Pendaftaran akun baru sedang dibekukan sementara demi keamanan sistem.",
      };
    }

    const ip = await getClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "user.signup.ip");
    if (limited) return { ok: false as const, code: "RATE_LIMITED" as const, error: limited.error };

    const tsCheck = await verifyTurnstileToken({
      token: data.turnstileToken,
      expectedAction: "signup",
      clientIp: ip,
    });
    if (!tsCheck.ok) {
      await logPortalSecurityEvent({
        eventType: "turnstile_verification_failed",
        severity: "MEDIUM",
        category: "suspicious_activity",
        endpoint: "/auth#daftar",
        reasonCode: tsCheck.reasonCode,
        actorEmail: data.email,
        statusCode: 403,
      });
      await randomDelay();
      return { ok: false as const, code: "TURNSTILE_FAILED" as const, error: tsCheck.error };
    }

    if (socSettings.hibp_password_check_enabled) {
      const pwned = await checkPwnedPassword(data.password);
      if (pwned.pwned) {
        return {
          ok: false as const,
          code: "PWNED_PASSWORD" as const,
          error: formatPwnedPasswordError(pwned.breachCount),
        };
      }
    }

    const { safeUserNextPath } = await import("./utils");
    const safeNext = safeUserNextPath(data.redirectPath) ?? "/dashboard";
    const origin =
      process.env.NODE_ENV === "production"
        ? "https://ebrystore.com"
        : "http://localhost:3000";

    const authClient = await createEphemeralAuthClient();
    const { data: signUpData, error } = await authClient.auth.signUp({
      email: data.email.trim(),
      password: data.password,
      options: {
        emailRedirectTo: `${origin}${safeNext}`,
        data: { full_name: data.fullName.trim() },
      },
    });

    if (error) {
      const msg = error.message ?? "";
      if (msg.toLowerCase().includes("already registered")) {
        return {
          ok: false as const,
          code: "ALREADY_REGISTERED" as const,
          error: "Email ini sudah terdaftar. Silakan masuk.",
        };
      }
      return {
        ok: false as const,
        code: "SIGNUP_ERROR" as const,
        error: "Gagal membuat akun. Periksa data Anda lalu coba lagi.",
      };
    }

    return {
      ok: true as const,
      accessToken: signUpData.session?.access_token ?? null,
      refreshToken: signUpData.session?.refresh_token ?? null,
    };
  });

/**
 * Verifikasi pasca-OAuth Google di `/auth/callback`:
 * - Selalu menghapus cookie portal admin.
 * - Memblokir akun admin/staf agar tidak bisa masuk lewat OAuth user.
 */
export const verifyUserPortalSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const portal = await import("./admin-portal.server");
    const { loadAccess } = await import("./authz.server");

    portal.clearAdminPortalCookie();

    const access = await loadAccess(context as { supabase: any; userId: string });
    if (portal.isAdminPortalAccount(access)) {
      await logPortalSecurityEvent({
        eventType: "admin_oauth_blocked_on_user_portal",
        severity: "HIGH",
        category: "access_denial",
        endpoint: "/auth/callback",
        reasonCode: "ADMIN_OAUTH_ON_USER_PORTAL",
        actorUserId: context.userId,
        actorRole: access.roles.join(",") || "admin",
        statusCode: 403,
      });
      return {
        allowed: false as const,
        error: "Akun ini tidak dapat masuk melalui halaman login pengguna.",
      };
    }
    return { allowed: true as const };
  });

/** Hapus cookie gate portal admin di server saat sign-out (admin, /see, maupun user). */
export const adminPortalSignOut = createServerFn({ method: "POST" }).handler(async () => {
  const portal = await import("./admin-portal.server");
  portal.clearAdminPortalCookie();
  return { ok: true as const };
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Masukkan kata sandi saat ini.").max(256),
  newPassword: z
    .string()
    .min(8, "Kata sandi baru minimal 8 karakter.")
    .max(256, "Kata sandi terlalu panjang."),
});

/**
 * Ubah kata sandi akun aktif dengan verifikasi ulang kata sandi lama (re-auth),
 * rate limit ketat, pemeriksaan kebocoran HIBP, rotasi sesi, dan pencabutan sesi perangkat lain.
 */
export const changeMyPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => changePasswordSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as { userId: string; claims?: Record<string, unknown> };
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { checkPwnedPassword, formatPwnedPasswordError } = await import("./hibp-password.server");
    const { getCachedSocSettings } = await import("./live-security-telemetry.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const limited = await enforceRateLimit(ctx.userId, "password.change");
    if (limited) return { ok: false as const, error: limited.error };

    if (data.newPassword === data.currentPassword) {
      return {
        ok: false as const,
        error: "Kata sandi baru harus berbeda dari kata sandi saat ini.",
      };
    }

    let email = typeof ctx.claims?.email === "string" ? ctx.claims.email.trim() : "";
    if (!email) {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(ctx.userId);
      email = userRes?.user?.email?.trim() ?? "";
    }
    if (!email) {
      return {
        ok: false as const,
        error: "Akun tidak memiliki alamat email yang dapat diverifikasi.",
      };
    }

    // Re-autentikasi menggunakan kata sandi saat ini sebelum mengizinkan penggantian.
    const verifyClient = await createEphemeralAuthClient();
    const { data: signInData, error: signInError } = await verifyClient.auth.signInWithPassword({
      email,
      password: data.currentPassword,
    });
    if (signInError || !signInData.session || signInData.user?.id !== ctx.userId) {
      await logPortalSecurityEvent({
        eventType: "password_change_reauth_failed",
        severity: "MEDIUM",
        category: "access_denial",
        endpoint: "/dashboard/pengaturan#password",
        reasonCode: "INVALID_CURRENT_PASSWORD",
        actorUserId: ctx.userId,
        actorEmail: email,
        statusCode: 401,
      });
      return { ok: false as const, error: "Kata sandi saat ini tidak sesuai." };
    }

    const socSettings = getCachedSocSettings();
    if (socSettings.hibp_password_check_enabled) {
      const pwned = await checkPwnedPassword(data.newPassword);
      if (pwned.pwned) {
        await verifyClient.auth.signOut().catch(() => {});
        return {
          ok: false as const,
          error: formatPwnedPasswordError(pwned.breachCount),
        };
      }
    }

    const { error: updateErr } = await verifyClient.auth.updateUser({
      password: data.newPassword,
    });
    if (updateErr) {
      await verifyClient.auth.signOut().catch(() => {});
      return { ok: false as const, error: "Kata sandi gagal diperbarui. Coba lagi." };
    }

    // Cabut semua sesi lain agar token lama/perangkat lain tidak lagi berlaku.
    await verifyClient.auth.signOut({ scope: "others" }).catch(() => {});
    const { data: refreshed } = await verifyClient.auth.getSession();

    return {
      ok: true as const,
      accessToken: refreshed.session?.access_token ?? signInData.session.access_token,
      refreshToken: refreshed.session?.refresh_token ?? signInData.session.refresh_token,
    };
  });

/* --------------------- Cross-Portal Zero-Leak Handoff --------------------- */

const crossPortalHandoffSchema = z.object({
  targetPortal: z.enum(["admin", "studio", "security", "scale", "ai", "finance", "trences", "staff"]),
  targetPath: z.string().max(240).optional(),
  refreshToken: z.string().min(5).max(4096),
});

/**
 * Buat kode handoff sekali-pakai (30 detik, AES-256-GCM) untuk berpindah mulus
 * antar-subdomain portal internal (`dash-sysadmin` <-> `studio-sys` <-> `syssecurity-system`)
 * tanpa menaruh cookie wildcard di `.ebrystore.com`.
 */
export const createCrossPortalHandoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => crossPortalHandoffSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as { supabase: any; userId: string };
    const { readAdminPortalState, isAdminPortalAccount } = await import("./admin-portal.server");
    const { loadAccess } = await import("./authz.server");
    const { createPortalHandoffToken } = await import("./portal-handoff.server");
    const { getRequest } = await import("@tanstack/react-start/server");

    const portalState = readAdminPortalState(ctx.userId);
    if (!portalState.portal) {
      return { ok: false as const, error: "Sesi portal terverifikasi tidak ditemukan. Silakan masuk ulang." };
    }

    const access = await loadAccess(ctx);
    if (!isAdminPortalAccount(access)) {
      return { ok: false as const, error: "Akun tidak memiliki akses portal internal." };
    }

    if (data.targetPortal === "security") {
      const canSoc =
        portalState.adminVerified &&
        (access.isSuperAdmin ||
          access.permissions.includes("security.events.read") ||
          access.permissions.includes("security.events.view") ||
          access.permissions.includes("audit_logs.view"));
      if (!canSoc) {
        return { ok: false as const, error: "Sesi ini tidak memiliki izin membuka Security SOC." };
      }
    }

    if (data.targetPortal === "scale") {
      const canScale =
        portalState.adminVerified &&
        (access.isSuperAdmin ||
          access.permissions.includes("scale.view") ||
          access.permissions.includes("scale.manage") ||
          access.permissions.includes("reports.view") ||
          access.permissions.includes("settings.manage"));
      if (!canScale) {
        return {
          ok: false as const,
          error: "Sesi ini tidak memiliki izin membuka Portal Scale Produk.",
        };
      }
    }

    if (data.targetPortal === "ai") {
      const canAi =
        portalState.adminVerified &&
        (access.isSuperAdmin ||
          access.permissions.includes("ai.dashboard.view") ||
          access.permissions.includes("ai.agents.manage") ||
          access.permissions.includes("ai.budget.manage") ||
          access.permissions.includes("ai.approvals.review") ||
          access.permissions.includes("ai.knowledge.manage"));
      if (!canAi) {
        return {
          ok: false as const,
          error: "Sesi ini tidak memiliki izin membuka Portal AI System.",
        };
      }
    }

    if (data.targetPortal === "finance" || data.targetPortal === "trences") {
      if (!portalState.adminVerified || !access.isSuperAdmin) {
        return {
          ok: false as const,
          error:
            data.targetPortal === "finance"
              ? "Akses Owner Finance OS khusus Super Administrator dengan sesi admin terverifikasi."
              : "Akses Trenches Sniper Terminal khusus Super Administrator dengan sesi admin terverifikasi.",
        };
      }
    }

    if (data.targetPortal === "admin" && !portalState.adminVerified) {
      return {
        ok: false as const,
        error: "Sesi Studio/Pertumbuhan tidak dapat naik ke Dashboard Admin. Masuk melalui portal admin.",
      };
    }

    const authHeader = getRequest()?.headers.get("authorization") ?? "";
    const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!accessToken) {
      return { ok: false as const, error: "Token sesi tidak valid." };
    }

    const { userAgent } = await getRequestHostAndUa();
    const minted = await createPortalHandoffToken({
      userId: ctx.userId,
      portalScope: portalState.portal,
      targetPortal: data.targetPortal,
      targetPath: data.targetPath,
      accessToken,
      refreshToken: data.refreshToken,
      userAgent,
    });
    if (!minted.ok) return { ok: false as const, error: minted.error };

    return {
      ok: true as const,
      handoffUrl: minted.handoffUrl,
    };
  });

const redeemHandoffSchema = z.object({
  code: z.string().trim().regex(/^[0-9a-f]{64}$/, "Format kode transisi tidak valid."),
});

export const redeemPortalHandoff = createServerFn({ method: "POST" })
  .validator((data: unknown) => redeemHandoffSchema.parse(data))
  .handler(async ({ data }) => {
    const { enforceRateLimit } = await import("./rate-limit.server");
    const { redeemPortalHandoffToken } = await import("./portal-handoff.server");

    const ip = await getClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "admin.login.ip");
    if (limited) return { ok: false as const, error: limited.error };

    const { host, userAgent } = await getRequestHostAndUa();
    return redeemPortalHandoffToken({
      code: data.code,
      requestHost: host,
      userAgent,
    });
  });
