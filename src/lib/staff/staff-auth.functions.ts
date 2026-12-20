/**
 * Server functions autentikasi & sesi khusus portal karyawan EbryOS Staff (`staff.ebrystore.com`).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const staffSignInSchema = z
  .object({
    email: z.string().trim().email("Format email tidak valid.").max(160),
    password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(128),
    turnstileToken: z.string().max(2048).optional(),
    totpCode: z.string().trim().regex(/^[0-9]{6}$/).optional(),
  })
  .strict();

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
    const { clientIpFrom } = await import("@/lib/client-ip.server");
    return clientIpFrom((name) => getRequestHeader(name)) ?? "unknown";
  } catch {
    return "unknown";
  }
}

export const getStaffLoginConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { getTurnstileSiteKey, isTurnstileEnforced } = await import("@/lib/turnstile.server");
  return {
    turnstileSiteKey: getTurnstileSiteKey(),
    turnstileRequired: isTurnstileEnforced(),
  };
});

export const staffPortalSignIn = createServerFn({ method: "POST" })
  .validator((data: unknown) => staffSignInSchema.parse(data))
  .handler(async ({ data }) => {
    const ip = await getClientIp();
    const { hashEmailForRateLimit, setAdminPortalCookie } = await import(
      "@/lib/admin-portal.server"
    );
    const { enforceRateLimit } = await import("@/lib/rate-limit.server");
    const { verifyTurnstileToken } = await import("@/lib/turnstile.server");
    const { recordSecurityEvent } = await import("@/lib/security-event.server");
    const { loadAccess } = await import("@/lib/authz.server");
    const { ensureStaffProfileRow, isStaffRoleEligible } = await import("./staff-auth.server");

    const emailHash = hashEmailForRateLimit(data.email);
    const [ipLimited, accountLimited] = await Promise.all([
      enforceRateLimit(`ip:${ip}`, "admin.login.ip"),
      enforceRateLimit(`staff:${emailHash}`, "admin.login.account"),
    ]);
    if (ipLimited) return { ok: false as const, error: ipLimited.error };
    if (accountLimited) return { ok: false as const, error: accountLimited.error };

    const turnstile = await verifyTurnstileToken({
      token: data.turnstileToken,
      expectedAction: "staff_login",
      clientIp: ip,
    });
    if (!turnstile.ok) {
      return { ok: false as const, error: turnstile.error };
    }

    const client = await createEphemeralAuthClient();
    const { data: authData, error: authErr } = await client.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });

    if (authErr || !authData.user || !authData.session) {
      await recordSecurityEvent({
        eventType: "staff_login_failed",
        severity: "LOW",
        category: "access_denial",
        endpoint: "/staff/masuk",
        statusCode: 401,
        reasonCode: "INVALID_CREDENTIALS",
        sourceSystem: "server_fn",
        metadata: { emailHash: hashEmailForRateLimit(data.email) },
      });
      return {
        ok: false as const,
        error: "Email atau kata sandi salah, atau akun tidak terdaftar sebagai karyawan aktif.",
      };
    }

    const authedClient = await createEphemeralAuthClient(authData.session.access_token);
    const access = await loadAccess({ supabase: authedClient, userId: authData.user.id });

    if (!isStaffRoleEligible(access)) {
      return {
        ok: false as const,
        error: "Akun ini belum memiliki akses Portal Karyawan. Hubungi HR atau Super Admin.",
      };
    }

    const profile = await ensureStaffProfileRow(authData.user.id, access.roles);
    if (!profile || profile.status === "offboarded" || profile.status === "suspended") {
      return {
        ok: false as const,
        error: "Status kepegawaian akun ini tidak aktif atau telah di-offboard.",
      };
    }

    // Jika akun memiliki MFA TOTP terdaftar, wajibkan kode 6-digit (fail-closed)
    const { data: factors } = await authedClient.auth.mfa.listFactors();
    const verifiedTotp = (factors?.totp ?? []).find((f) => f.status === "verified");
    let finalAccessToken = authData.session.access_token;
    let finalRefreshToken = authData.session.refresh_token;

    if (verifiedTotp) {
      if (!data.totpCode) {
        return {
          ok: false as const,
          mfaRequired: true as const,
          error: "Masukkan kode 6 digit Authenticator (MFA TOTP) untuk melanjutkan.",
        };
      }
      const { data: chal, error: chalErr } = await authedClient.auth.mfa.challenge({
        factorId: verifiedTotp.id,
      });
      if (chalErr || !chal) {
        return { ok: false as const, mfaRequired: true as const, error: "Gagal memulai verifikasi MFA." };
      }
      const { data: ver, error: verErr } = await authedClient.auth.mfa.verify({
        factorId: verifiedTotp.id,
        challengeId: chal.id,
        code: data.totpCode,
      });
      if (verErr || !ver) {
        return {
          ok: false as const,
          mfaRequired: true as const,
          error: "Kode Authenticator salah atau kedaluwarsa.",
        };
      }
      const { data: refreshed } = await authedClient.auth.getSession();
      if (refreshed.session?.access_token) {
        finalAccessToken = refreshed.session.access_token;
        finalRefreshToken = refreshed.session.refresh_token;
      }
    }

    // Terbitkan cookie HttpOnly scope `staff` (admin/super_admin tetap mendapat `admin` hanya via `/as/feb/auth/admin`)
    setAdminPortalCookie(authData.user.id, "staff");

    return {
      ok: true as const,
      accessToken: finalAccessToken,
      refreshToken: finalRefreshToken,
      profile,
    };
  });

export const staffPortalSignOut = createServerFn({ method: "POST" }).handler(async () => {
  const { clearAdminPortalCookie } = await import("@/lib/admin-portal.server");
  clearAdminPortalCookie();
  return { ok: true as const };
});

export const getStaffSessionContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as { supabase: any; userId: string };
    try {
      const { assertStaffAccess } = await import("./staff-auth.server");
      const { access, profile, portalScope } = await assertStaffAccess(ctx);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabaseAdmin as any;

      const [pendingLeaves, pendingReimbs, pendingEwa, openTickets, myTasks, sops, myAcks] =
        await Promise.all([
          sb.from("staff_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
          sb.from("staff_reimbursements").select("id", { count: "exact", head: true }).eq("status", "pending"),
          sb.from("staff_ewa_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
          sb
            .from("cs_tickets")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "in_progress", "escalated"]),
          sb
            .from("admin_tasks")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "in_progress", "blocked"]),
          sb.from("internal_sops").select("id, version").eq("is_published", true).eq("requires_ack", true),
          sb.from("internal_sop_acks").select("sop_id, version").eq("user_id", ctx.userId),
        ]);

      const ackSet = new Set(
        ((myAcks.data ?? []) as Array<{ sop_id: string; version: number }>).map(
          (a) => `${a.sop_id}:${a.version}`,
        ),
      );
      const unreadSops = ((sops.data ?? []) as Array<{ id: string; version: number }>).filter(
        (s) => !ackSet.has(`${s.id}:${s.version}`),
      ).length;

      return {
        authenticated: true as const,
        portalScope,
        profile,
        roles: access.roles,
        permissions: access.permissions,
        isSuperAdmin: access.isSuperAdmin,
        isAdmin: access.isAdmin,
        badges: {
          approvals:
            Number(pendingLeaves.count ?? 0) +
            Number(pendingReimbs.count ?? 0) +
            Number(pendingEwa.count ?? 0),
          tickets: Number(openTickets.count ?? 0),
          tasks: Number(myTasks.count ?? 0),
          unreadSops,
        },
      };
    } catch {
      return { authenticated: false as const };
    }
  });
