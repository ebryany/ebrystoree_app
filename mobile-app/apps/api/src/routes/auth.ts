import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import {
  mobileGoogleAuthSchema,
  mobileGoogleDiagnosticSchema,
  mobilePasswordLoginSchema,
  requestRegisterOtpSchema,
  verifyRegisterOtpSchema,
  type MobileAuthSessionDTO,
  type RegisterOtpChallengeDTO,
} from "@ebrystore/shared";
import type { ApiAppEnv } from "../middleware/auth.js";
import { rateLimit } from "../middleware/auth.js";
import { fail, ok } from "../lib/response.js";
import { verifyGoogleIdToken } from "../lib/google-oidc.js";
import {
  maskEmailDestination,
  maskPhoneDestination,
  normalizeIndonesianWhatsApp,
  sendRegistrationOtpEmail,
  sendRegistrationOtpWhatsApp,
  type OtpDeliveryResult,
} from "../lib/otp-delivery.js";
import {
  checkAtomicDbRateLimit,
  emitMobileSecurityEvent,
  extractClientIp,
} from "../lib/soc-telemetry.js";
import type { DbClient } from "../lib/supabase.js";

const OTP_TTL_SEC = 5 * 60; // 5 menit
const OTP_RESEND_COOLDOWN_SEC = 60;
const OTP_MAX_ATTEMPTS = 5;
const PUBLIC_ROLES = new Set(["customer", "seller"]);
const SYNTHETIC_PHONE_DOMAIN = "auth.ebrystore.my.id";

export interface AuthRouteDeps {
  verifyGoogleToken?: typeof verifyGoogleIdToken;
  sendEmailOtp?: typeof sendRegistrationOtpEmail;
  sendWhatsAppOtp?: typeof sendRegistrationOtpWhatsApp;
}

function getOtpPepper(): string {
  return (
    process.env.OTP_HASH_PEPPER?.trim() ||
    process.env.SETTINGS_ENCRYPTION_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "ebrystore-otp-local-dev-pepper"
  );
}

function hashOtpCode(salt: string, code: string): string {
  return createHmac("sha256", getOtpPepper()).update(`${salt}:${code}`).digest("hex");
}

function hashKey(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 24);
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function phoneVariants(digits: string): string[] {
  const set = new Set<string>([digits, `+${digits}`]);
  if (digits.startsWith("62")) {
    set.add(`0${digits.slice(2)}`);
  }
  return [...set];
}

async function isRegistrationBlocked(admin: DbClient): Promise<{ blocked: boolean; reason?: string }> {
  try {
    const [socRes, sysRes] = await Promise.all([
      admin.from("security_soc_settings").select("freeze_registration").limit(1).maybeSingle(),
      admin.from("system_settings").select("value").eq("key", "feature_registration").maybeSingle(),
    ]);
    if (socRes.data?.freeze_registration === true) {
      return {
        blocked: true,
        reason: "Pendaftaran akun baru sedang dibekukan sementara demi keamanan sistem.",
      };
    }
    if (sysRes.data?.value === false) {
      return {
        blocked: true,
        reason: "Pendaftaran akun baru sedang ditutup sementara.",
      };
    }
  } catch {
    // Jangan gagalkan pendaftaran bila tabel opsional belum ada di mock
  }
  return { blocked: false };
}

async function hasStaffOrAdminRole(admin: DbClient, userId: string): Promise<{ isAdmin: boolean; roles: string[] }> {
  try {
    const { data } = await admin.from("user_roles").select("role").eq("user_id", userId);
    const roles = ((data ?? []) as Array<{ role?: string }>)
      .map((r) => (typeof r.role === "string" ? r.role.trim().toLowerCase() : ""))
      .filter(Boolean);
    const isAdmin = roles.some((role) => !PUBLIC_ROLES.has(role));
    return { isAdmin, roles };
  } catch {
    return { isAdmin: false, roles: [] };
  }
}

async function mintSupabaseSessionByEmail(params: {
  admin: DbClient;
  anonAuth: DbClient;
  email: string;
}): Promise<
  | { ok: true; accessToken: string; refreshToken: string; expiresIn: number; userId: string }
  | { ok: false; message: string; detail?: string }
> {
  const { data: linkData, error: linkErr } = await params.admin.auth.admin.generateLink({
    type: "magiclink",
    email: params.email,
  });
  const tokenHash =
    (linkData as { properties?: { hashed_token?: string } } | null)?.properties?.hashed_token ?? null;
  if (linkErr || !tokenHash) {
    const detail = linkErr?.message ?? "missing_hashed_token";
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "ebrystore-mobile-api",
        level: "error",
        event: "mint_session_generate_link_failed",
        detail,
      }),
    );
    return {
      ok: false,
      message: "Gagal menerbitkan sesi akun. Coba lagi sebentar.",
      detail,
    };
  }

  let verifyRes = await params.anonAuth.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });
  if (verifyRes.error || !verifyRes.data?.session || !verifyRes.data?.user) {
    // Fallback untuk beberapa konfigurasi GoTrue yang memverifikasi token_hash via type "email"
    const fallbackRes = await params.anonAuth.auth.verifyOtp({
      token_hash: tokenHash,
      type: "email",
    });
    if (!fallbackRes.error && fallbackRes.data?.session && fallbackRes.data?.user) {
      verifyRes = fallbackRes;
    }
  }

  if (verifyRes.error || !verifyRes.data?.session || !verifyRes.data?.user) {
    const detail = verifyRes.error?.message ?? "verify_otp_empty_session";
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "ebrystore-mobile-api",
        level: "error",
        event: "mint_session_verify_otp_failed",
        detail,
      }),
    );
    return {
      ok: false,
      message: "Gagal memverifikasi sesi login. Coba lagi sebentar.",
      detail,
    };
  }

  return {
    ok: true,
    accessToken: verifyRes.data.session.access_token,
    refreshToken: verifyRes.data.session.refresh_token,
    expiresIn: verifyRes.data.session.expires_in ?? 3600,
    userId: verifyRes.data.user.id,
  };
}

export function authRoutes(deps: AuthRouteDeps = {}) {
  const app = new Hono<ApiAppEnv>();
  const runGoogleVerify = deps.verifyGoogleToken ?? verifyGoogleIdToken;
  const runSendEmailOtp = deps.sendEmailOtp ?? sendRegistrationOtpEmail;
  const runSendWaOtp = deps.sendWhatsAppOtp ?? sendRegistrationOtpWhatsApp;

  /**
   * POST /v1/auth/google
   * Login / Daftar 1-klik lewat Pop-up Native Android Google Account Picker (Credential Manager).
   * Menerima Google OIDC ID Token + rawNonce -> verifikasi RS256 JWKS -> sesi Supabase aktif langsung.
   */
  app.post(
    "/google",
    rateLimit("mobile.auth.google", 15, 300_000, { atomicDb: true }),
    async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = mobileGoogleAuthSchema.safeParse(body);
    if (!parsed.success) {
      return fail(c, "VALIDATION_ERROR", "Data login Google tidak valid.", 400);
    }

    const factory = c.get("supabaseFactory");
    const admin = factory.admin();
    if (!admin) {
      return fail(c, "AUTH_UNAVAILABLE", "Layanan autentikasi server belum siap.", 503);
    }

    const ip = extractClientIp(c);
    const verified = await runGoogleVerify({
      idToken: parsed.data.idToken,
      rawNonce: parsed.data.rawNonce,
    });

    if (!verified.ok) {
      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_google_auth_invalid_token",
        severity: "MEDIUM",
        category: "suspicious_activity",
        reasonCode: verified.code,
        actionName: "mobile.auth.google",
        statusCode: 401,
        metadata: { mode: parsed.data.mode },
      });
      return fail(c, verified.code, verified.message, 401);
    }

    const { email, fullName, avatarUrl, sub } = verified.identity;

    // 1. Cari akun eksisting berdasarkan email terverifikasi Google
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id, full_name, email, phone, avatar_url")
      .eq("email", email)
      .maybeSingle();

    let userId: string | null = (existingProfile?.id as string | undefined) ?? null;
    let isNewUser = false;

    if (!userId) {
      // Cek freeze pendaftaran dari SOC / admin sebelum membuat akun baru
      const regState = await isRegistrationBlocked(admin);
      if (regState.blocked) {
        return fail(c, "REGISTRATION_FROZEN", regState.reason ?? "Pendaftaran sedang ditutup.", 403);
      }

      const fallbackName = fullName || email.split("@")[0] || "Pengguna Ebrystore";
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          full_name: fallbackName,
          avatar_url: avatarUrl,
          google_sub: sub,
          auth_provider: "google_native",
        },
      });

      if (createErr || !created?.user?.id) {
        // Kemungkinan race atau user sudah ada di auth.users namun belum ada baris profiles
        const msg = (createErr?.message ?? "").toLowerCase();
        if (!msg.includes("already")) {
          return fail(c, "GOOGLE_SIGNUP_FAILED", "Gagal membuat akun dengan Google. Coba lagi.", 500);
        }
        // Coba mint sesi langsung untuk akun auth.users yang sudah ada
        const anonAuth = factory.ephemeralAnon ? factory.ephemeralAnon() : factory.anon();
        const minted = await mintSupabaseSessionByEmail({ admin, anonAuth, email });
        if (!minted.ok) {
          return fail(c, "GOOGLE_SESSION_FAILED", minted.message, 500);
        }
        userId = minted.userId;
        const roleCheck = await hasStaffOrAdminRole(admin, userId);
        if (roleCheck.isAdmin) {
          emitMobileSecurityEvent({
            admin,
            c,
            eventType: "admin_mobile_google_blocked",
            severity: "HIGH",
            category: "access_denial",
            actorUserId: userId,
            actorEmail: email,
            actorRole: roleCheck.roles.join(","),
            reasonCode: "ADMIN_ON_MOBILE_APP",
            actionName: "mobile.auth.google",
            statusCode: 403,
          });
          return fail(
            c,
            "ADMIN_BLOCKED",
            "Akun admin atau staf tidak dapat masuk melalui aplikasi pengguna.",
            403,
          );
        }
        const sessionDto: MobileAuthSessionDTO = {
          accessToken: minted.accessToken,
          refreshToken: minted.refreshToken,
          expiresIn: minted.expiresIn,
          isNewUser: false,
          user: { id: userId, email, fullName: fallbackName, phone: null },
        };
        await admin
          .from("profiles")
          .upsert(
            {
              id: userId,
              email,
              full_name: fallbackName,
              avatar_url: avatarUrl,
            },
            { onConflict: "id" },
          );
        return ok(c, sessionDto);
      }

      userId = created.user.id;
      isNewUser = true;

      // Pastikan profil terisi lengkap termasuk foto profil Google
      await admin
        .from("profiles")
        .upsert(
          {
            id: userId,
            email,
            full_name: fallbackName,
            avatar_url: avatarUrl,
          },
          { onConflict: "id" },
        );

      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_google_signup",
        severity: "LOW",
        category: "suspicious_activity",
        actorUserId: userId,
        actorEmail: email,
        reasonCode: "GOOGLE_NATIVE_REGISTER",
        actionName: "mobile.auth.google",
        statusCode: 200,
        metadata: { ip },
      });
    } else {
      // Blokir akun admin/staf agar tidak bisa masuk melalui aplikasi mobile pembeli
      const roleCheck = await hasStaffOrAdminRole(admin, userId);
      if (roleCheck.isAdmin) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "admin_mobile_google_blocked",
          severity: "HIGH",
          category: "access_denial",
          actorUserId: userId,
          actorEmail: email,
          actorRole: roleCheck.roles.join(","),
          reasonCode: "ADMIN_ON_MOBILE_APP",
          actionName: "mobile.auth.google",
          statusCode: 403,
        });
        return fail(
          c,
          "ADMIN_BLOCKED",
          "Akun admin atau staf tidak dapat masuk melalui aplikasi pengguna.",
          403,
        );
      }

      // Lengkapi nama/avatar dari Google bila profil masih kosong
      const updates: Record<string, unknown> = {};
      if (!existingProfile?.full_name && fullName) updates.full_name = fullName;
      if (!existingProfile?.avatar_url && avatarUrl) updates.avatar_url = avatarUrl;
      if (Object.keys(updates).length > 0) {
        await admin.from("profiles").update(updates).eq("id", userId);
      }
    }

    const anonAuth = factory.ephemeralAnon ? factory.ephemeralAnon() : factory.anon();
    const minted = await mintSupabaseSessionByEmail({ admin, anonAuth, email });
    if (!minted.ok) {
      return fail(c, "GOOGLE_SESSION_FAILED", minted.message, 500);
    }

    const sessionDto: MobileAuthSessionDTO = {
      accessToken: minted.accessToken,
      refreshToken: minted.refreshToken,
      expiresIn: minted.expiresIn,
      isNewUser,
      user: {
        id: userId,
        email,
        fullName: (existingProfile?.full_name as string | null) ?? fullName,
        phone: (existingProfile?.phone as string | null) ?? null,
      },
    };
    return ok(c, sessionDto);
  });

  /**
   * POST /v1/auth/google/client-diagnostic
   * Telemetri non-PII saat modul native Google Pop-up menemui kode error OEM/Play Services
   * agar tim rekayasa dapat memantau kode status asli tanpa menebak.
   */
  app.post(
    "/google/client-diagnostic",
    rateLimit("mobile.auth.google.diag", 20, 300_000),
    async (c) => {
      const body = await c.req.json().catch(() => null);
      const parsed = mobileGoogleDiagnosticSchema.safeParse(body);
      if (!parsed.success) {
        return fail(c, "VALIDATION_ERROR", "Payload diagnostik tidak valid.", 400);
      }

      const admin = c.get("supabaseFactory").admin();
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: "ebrystore-mobile-api",
          level: "warn",
          event: "mobile_google_native_error",
          code: parsed.data.code,
          engine: parsed.data.engine ?? "unknown",
          appVersion: parsed.data.appVersion ?? c.req.header("x-app-version") ?? "unknown",
          platform: parsed.data.platform,
          requestId: c.get("requestId"),
        }),
      );
      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_google_native_diagnostic",
        severity: "LOW",
        category: "suspicious_activity",
        reasonCode: parsed.data.code.slice(0, 64),
        actionName: "mobile.auth.google.diag",
        statusCode: 200,
        metadata: {
          engine: parsed.data.engine ?? null,
          appVersion: parsed.data.appVersion ?? null,
          platform: parsed.data.platform,
        },
      });
      return ok(c, { recorded: true });
    },
  );

  /**
   * POST /v1/auth/login
   * Login fleksibel gaya media sosial: mendukung Email ATAU Nomor WhatsApp + Kata sandi.
   */
  app.post(
    "/login",
    rateLimit("mobile.auth.login", 10, 300_000, { atomicDb: true }),
    async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = mobilePasswordLoginSchema.safeParse(body);
    if (!parsed.success) {
      return fail(c, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Data masuk tidak valid.", 400);
    }

    const factory = c.get("supabaseFactory");
    const admin = factory.admin();
    const rawIdentifier = parsed.data.identifier.trim();
    let targetEmail = rawIdentifier.toLowerCase();

    if (!rawIdentifier.includes("@")) {
      const normalizedWa = normalizeIndonesianWhatsApp(rawIdentifier);
      if (!normalizedWa) {
        return fail(c, "INVALID_CREDENTIALS", "Email/nomor WhatsApp atau kata sandi salah.", 401);
      }
      if (admin) {
        const { data: phoneMatch } = await admin
          .from("profiles")
          .select("email")
          .in("phone", phoneVariants(normalizedWa))
          .limit(1)
          .maybeSingle();
        if (phoneMatch?.email && typeof phoneMatch.email === "string") {
          targetEmail = phoneMatch.email.toLowerCase();
        } else {
          targetEmail = `wa.${normalizedWa}@${SYNTHETIC_PHONE_DOMAIN}`;
        }
      } else {
        targetEmail = `wa.${normalizedWa}@${SYNTHETIC_PHONE_DOMAIN}`;
      }
    }

    const anonAuth = factory.ephemeralAnon ? factory.ephemeralAnon() : factory.anon();
    const { data: authData, error: signInErr } = await anonAuth.auth.signInWithPassword({
      email: targetEmail,
      password: parsed.data.password,
    });

    if (signInErr || !authData?.session || !authData?.user) {
      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_login_failed",
        severity: "LOW",
        category: "access_denial",
        actorEmail: targetEmail,
        reasonCode: "INVALID_CREDENTIALS",
        actionName: "mobile.auth.login",
        statusCode: 401,
      });
      const msg = signInErr?.message ?? "";
      if (msg.toLowerCase().includes("email not confirmed")) {
        return fail(
          c,
          "EMAIL_NOT_CONFIRMED",
          "Email akun ini belum dikonfirmasi. Cek kotak masuk email Anda.",
          401,
        );
      }
      return fail(c, "INVALID_CREDENTIALS", "Email/nomor WhatsApp atau kata sandi salah.", 401);
    }

    if (admin) {
      const roleCheck = await hasStaffOrAdminRole(admin, authData.user.id);
      if (roleCheck.isAdmin) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "admin_mobile_login_blocked",
          severity: "HIGH",
          category: "access_denial",
          actorUserId: authData.user.id,
          actorEmail: targetEmail,
          actorRole: roleCheck.roles.join(","),
          reasonCode: "ADMIN_ON_MOBILE_APP",
          actionName: "mobile.auth.login",
          statusCode: 403,
        });
        return fail(
          c,
          "ADMIN_BLOCKED",
          "Akun admin atau staf tidak dapat masuk melalui aplikasi pengguna.",
          403,
        );
      }
    }

    const profileRes = admin
      ? await admin
          .from("profiles")
          .select("full_name, phone")
          .eq("id", authData.user.id)
          .maybeSingle()
      : { data: null };

    const sessionDto: MobileAuthSessionDTO = {
      accessToken: authData.session.access_token,
      refreshToken: authData.session.refresh_token,
      expiresIn: authData.session.expires_in ?? 3600,
      user: {
        id: authData.user.id,
        email: authData.user.email ?? null,
        fullName: (profileRes.data?.full_name as string | null) ?? null,
        phone: (profileRes.data?.phone as string | null) ?? null,
      },
    };
    return ok(c, sessionDto);
  });

  /**
   * POST /v1/auth/register/otp/request
   * Kirim kode OTP 6 digit pendaftaran via Email (SMTP SumoPod) ATAU WhatsApp (OpenWA).
   * Tanpa menyimpan OTP plaintext maupun kata sandi di database.
   */
  app.post(
    "/register/otp/request",
    rateLimit("mobile.otp.req.ip", 6, 600_000, { atomicDb: true, failClosed: true }),
    async (c) => {
      const body = await c.req.json().catch(() => null);
      const parsed = requestRegisterOtpSchema.safeParse(body);
      if (!parsed.success) {
        return fail(
          c,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Periksa kembali data pendaftaran Anda.",
          400,
        );
      }

      const factory = c.get("supabaseFactory");
      const admin = factory.admin();
      if (!admin) {
        return fail(c, "AUTH_UNAVAILABLE", "Layanan pendaftaran server belum siap.", 503);
      }

      const regState = await isRegistrationBlocked(admin);
      if (regState.blocked) {
        return fail(c, "REGISTRATION_FROZEN", regState.reason ?? "Pendaftaran sedang ditutup.", 403);
      }

      const { channel, fullName } = parsed.data;
      let destination: string;
      let maskedDestination: string;
      let secondaryEmail: string | null = null;

      if (channel === "email") {
        destination = (parsed.data.email ?? "").trim().toLowerCase();
        if (!destination || destination.endsWith(`@${SYNTHETIC_PHONE_DOMAIN}`)) {
          return fail(c, "INVALID_EMAIL", "Masukkan alamat email yang valid.", 400);
        }
        maskedDestination = maskEmailDestination(destination);
      } else {
        const normalizedWa = normalizeIndonesianWhatsApp(parsed.data.phone ?? "");
        if (!normalizedWa) {
          return fail(
            c,
            "INVALID_PHONE",
            "Format nomor WhatsApp tidak valid. Contoh: 081234567890 atau +6281234567890.",
            400,
          );
        }
        destination = normalizedWa;
        maskedDestination = maskPhoneDestination(normalizedWa);
        if (parsed.data.email?.trim()) {
          secondaryEmail = parsed.data.email.trim().toLowerCase();
        }
      }

      // Rate limit tambahan per tujuan (email/nomor) agar tidak bisa spam ke satu target
      const destLimit = await checkAtomicDbRateLimit({
        admin,
        bucket: "mobile.otp.req.dest",
        subject: `${channel}:${hashKey(destination)}`,
        limit: 4,
        windowSeconds: 600,
        failClosed: true,
      });
      if (!destLimit.allowed) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "mobile_otp_rate_limited",
          severity: "MEDIUM",
          category: "suspicious_activity",
          reasonCode: "OTP_DEST_LIMIT_EXCEEDED",
          actionName: "mobile.otp.request",
          statusCode: 429,
          metadata: { channel },
        });
        return fail(
          c,
          "RATE_LIMITED",
          "Terlalu banyak permintaan kode OTP untuk tujuan ini. Coba lagi dalam beberapa menit.",
          429,
        );
      }

      // Cek apakah akun sudah terdaftar
      if (channel === "email") {
        const { data: dupEmail } = await admin
          .from("profiles")
          .select("id")
          .eq("email", destination)
          .maybeSingle();
        if (dupEmail?.id) {
          return fail(
            c,
            "ALREADY_REGISTERED",
            "Email ini sudah terdaftar di Ebrystore. Silakan langsung masuk.",
            409,
          );
        }
      } else {
        const { data: dupPhone } = await admin
          .from("profiles")
          .select("id")
          .in("phone", phoneVariants(destination))
          .limit(1)
          .maybeSingle();
        if (dupPhone?.id) {
          return fail(
            c,
            "ALREADY_REGISTERED",
            "Nomor WhatsApp ini sudah terdaftar di akun lain. Silakan langsung masuk.",
            409,
          );
        }
        if (secondaryEmail) {
          const { data: dupSec } = await admin
            .from("profiles")
            .select("id")
            .eq("email", secondaryEmail)
            .maybeSingle();
          if (dupSec?.id) {
            return fail(
              c,
              "ALREADY_REGISTERED",
              "Email pemulihan ini sudah dipakai akun lain.",
              409,
            );
          }
        }
      }

      // Cooldown kirim ulang 60 detik per tujuan
      const { data: latestActive } = await admin
        .from("auth_otp_challenges")
        .select("id, created_at")
        .eq("channel", channel)
        .eq("destination", destination)
        .is("consumed_at", null)
        .is("revoked_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestActive?.created_at) {
        const elapsedSec = Math.floor((Date.now() - Date.parse(String(latestActive.created_at))) / 1000);
        if (elapsedSec >= 0 && elapsedSec < OTP_RESEND_COOLDOWN_SEC) {
          const waitSec = OTP_RESEND_COOLDOWN_SEC - elapsedSec;
          c.header("Retry-After", String(waitSec));
          return fail(
            c,
            "OTP_COOLDOWN",
            `Tunggu ${waitSec} detik sebelum meminta kode OTP baru.`,
            429,
          );
        }
      }

      // Batalkan tantangan aktif sebelumnya untuk tujuan yang sama
      await admin
        .from("auth_otp_challenges")
        .update({ revoked_at: new Date().toISOString() })
        .eq("channel", channel)
        .eq("destination", destination)
        .is("consumed_at", null)
        .is("revoked_at", null);

      const code = String(randomInt(100_000, 1_000_000));
      const salt = randomBytes(16).toString("hex");
      const codeHash = hashOtpCode(salt, code);
      const expiresAt = new Date(Date.now() + OTP_TTL_SEC * 1000).toISOString();
      const ip = extractClientIp(c);

      const { data: inserted, error: insertErr } = await admin
        .from("auth_otp_challenges")
        .insert({
          purpose: "register",
          channel,
          destination,
          code_salt: salt,
          code_hash: codeHash,
          full_name: fullName.trim(),
          secondary_email: secondaryEmail,
          ip_address: ip,
          attempt_count: 0,
          max_attempts: OTP_MAX_ATTEMPTS,
          expires_at: expiresAt,
        })
        .select("id")
        .single();

      if (insertErr || !inserted?.id) {
        return fail(c, "OTP_CREATE_FAILED", "Gagal menyiapkan verifikasi OTP. Coba lagi.", 500);
      }

      const challengeId = String(inserted.id);
      let delivery: OtpDeliveryResult;
      if (channel === "email") {
        delivery = await runSendEmailOtp({
          admin,
          toEmail: destination,
          fullName: fullName.trim(),
          code,
          expiresMinutes: OTP_TTL_SEC / 60,
        });
      } else {
        delivery = await runSendWaOtp({
          admin,
          digits: destination,
          fullName: fullName.trim(),
          code,
          expiresMinutes: OTP_TTL_SEC / 60,
        });
      }

      if (!delivery.ok) {
        // Cabut challenge agar tidak menggantung bila pengiriman gagal
        await admin
          .from("auth_otp_challenges")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", challengeId);
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "mobile_otp_delivery_failed",
          severity: "LOW",
          category: "suspicious_activity",
          reasonCode: delivery.code,
          actionName: "mobile.otp.request",
          statusCode: 502,
          metadata: { channel },
        });
        return fail(c, delivery.code, delivery.message, 400);
      }

      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_otp_requested",
        severity: "LOW",
        category: "suspicious_activity",
        reasonCode: channel === "whatsapp" ? "OTP_SENT_WHATSAPP" : "OTP_SENT_EMAIL",
        actionName: "mobile.otp.request",
        statusCode: 200,
        metadata: { channel, provider: delivery.provider },
      });

      const dto: RegisterOtpChallengeDTO = {
        challengeId,
        channel,
        maskedDestination,
        expiresInSec: OTP_TTL_SEC,
        resendCooldownSec: OTP_RESEND_COOLDOWN_SEC,
      };
      return ok(c, dto);
    },
  );

  /**
   * POST /v1/auth/register/otp/verify
   * Verifikasi OTP 6 digit secara constant-time + klaim atomik single-use ->
   * langsung membuat akun terkonfirmasi dan mengembalikan sesi aktif Supabase.
   */
  app.post(
    "/register/otp/verify",
    rateLimit("mobile.otp.verify", 12, 600_000, { atomicDb: true, failClosed: true }),
    async (c) => {
      const body = await c.req.json().catch(() => null);
      const parsed = verifyRegisterOtpSchema.safeParse(body);
      if (!parsed.success) {
        return fail(
          c,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Kode OTP atau data tidak valid.",
          400,
        );
      }

      const factory = c.get("supabaseFactory");
      const admin = factory.admin();
      if (!admin) {
        return fail(c, "AUTH_UNAVAILABLE", "Layanan pendaftaran server belum siap.", 503);
      }

      const { challengeId, code, password } = parsed.data;
      const { data: challenge } = await admin
        .from("auth_otp_challenges")
        .select("*")
        .eq("id", challengeId)
        .maybeSingle();

      if (!challenge) {
        return fail(c, "OTP_NOT_FOUND", "Sesi OTP tidak ditemukan. Minta kode baru.", 404);
      }
      if (challenge.consumed_at) {
        return fail(c, "OTP_ALREADY_USED", "Kode OTP ini sudah pernah digunakan.", 400);
      }
      if (challenge.revoked_at) {
        return fail(
          c,
          "OTP_REVOKED",
          "Kode OTP sudah tidak berlaku. Silakan kirim ulang kode baru.",
          400,
        );
      }
      if (Date.parse(String(challenge.expires_at)) <= Date.now()) {
        await admin
          .from("auth_otp_challenges")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", challengeId);
        return fail(c, "OTP_EXPIRED", "Kode OTP sudah kedaluwarsa. Kirim ulang kode baru.", 400);
      }

      const attemptCount = Number(challenge.attempt_count ?? 0);
      const maxAttempts = Number(challenge.max_attempts ?? OTP_MAX_ATTEMPTS);
      if (attemptCount >= maxAttempts) {
        return fail(
          c,
          "OTP_LOCKED",
          "Terlalu banyak percobaan salah. Kirim ulang kode OTP baru.",
          429,
        );
      }

      const expectedHash = hashOtpCode(String(challenge.code_salt), code);
      const isMatch = safeEqualHex(expectedHash, String(challenge.code_hash));

      if (!isMatch) {
        const nextAttempts = attemptCount + 1;
        const exhausted = nextAttempts >= maxAttempts;
        await admin
          .from("auth_otp_challenges")
          .update({
            attempt_count: nextAttempts,
            ...(exhausted ? { revoked_at: new Date().toISOString() } : {}),
          })
          .eq("id", challengeId);

        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "mobile_otp_verify_failed",
          severity: exhausted ? "HIGH" : "MEDIUM",
          category: "suspicious_activity",
          reasonCode: exhausted ? "OTP_MAX_ATTEMPTS_EXHAUSTED" : "OTP_CODE_MISMATCH",
          actionName: "mobile.otp.verify",
          statusCode: 400,
          metadata: { channel: challenge.channel, attempts: nextAttempts },
        });

        const remaining = Math.max(0, maxAttempts - nextAttempts);
        return fail(
          c,
          exhausted ? "OTP_LOCKED" : "OTP_INVALID",
          exhausted
            ? "Kode OTP salah terlalu banyak kali. Silakan minta kode OTP baru."
            : `Kode OTP salah. Sisa percobaan: ${remaining} kali.`,
          exhausted ? 429 : 400,
        );
      }

      // Klaim atomik single-use agar kebal race condition (double submit bersamaan)
      const { data: claimed, error: claimErr } = await admin
        .from("auth_otp_challenges")
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", challengeId)
        .is("consumed_at", null)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();

      if (claimErr || !claimed?.id) {
        return fail(c, "OTP_ALREADY_USED", "Kode OTP sudah diproses. Silakan masuk ke akun Anda.", 409);
      }

      const channel = challenge.channel as "email" | "whatsapp";
      const destination = String(challenge.destination);
      const fullName = String(challenge.full_name);
      const secondaryEmail = challenge.secondary_email ? String(challenge.secondary_email) : null;

      const finalEmail =
        channel === "email"
          ? destination
          : secondaryEmail || `wa.${destination}@${SYNTHETIC_PHONE_DOMAIN}`;
      const isSyntheticEmail = finalEmail.endsWith(`@${SYNTHETIC_PHONE_DOMAIN}`);

      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: finalEmail,
        password,
        email_confirm: true,
        ...(channel === "whatsapp" ? { phone: `+${destination}`, phone_confirm: true } : {}),
        user_metadata: {
          full_name: fullName,
          ...(channel === "whatsapp" ? { phone: destination } : {}),
          signup_channel: channel === "whatsapp" ? "whatsapp_otp" : "email_otp",
        },
      });

      if (createErr || !created?.user?.id) {
        const msg = (createErr?.message ?? "").toLowerCase();
        if (msg.includes("already")) {
          return fail(
            c,
            "ALREADY_REGISTERED",
            "Akun dengan data ini sudah terdaftar. Silakan langsung masuk.",
            409,
          );
        }
        return fail(c, "SIGNUP_FAILED", "Gagal mengaktifkan akun baru. Coba lagi sebentar.", 500);
      }

      const newUserId = created.user.id;

      // Sinkronkan profil & preferensi notifikasi (WA aktif bila daftar via WA)
      await admin
        .from("profiles")
        .upsert(
          {
            id: newUserId,
            email: finalEmail,
            full_name: fullName,
            ...(channel === "whatsapp" ? { phone: destination } : {}),
            whatsapp_notifications_enabled: channel === "whatsapp",
            email_notifications_enabled: !isSyntheticEmail,
          },
          { onConflict: "id" },
        );

      const anonAuth = factory.ephemeralAnon ? factory.ephemeralAnon() : factory.anon();
      const { data: signInData, error: signInErr } = await anonAuth.auth.signInWithPassword({
        email: finalEmail,
        password,
      });

      if (signInErr || !signInData?.session) {
        // Fallback mint session bila signInWithPassword gagal sementara
        const minted = await mintSupabaseSessionByEmail({ admin, anonAuth, email: finalEmail });
        if (!minted.ok) {
          return fail(
            c,
            "ACCOUNT_CREATED_LOGIN_REQUIRED",
            "Akun berhasil dibuat! Silakan masuk dengan data akun Anda.",
            201,
          );
        }
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "mobile_otp_signup_completed",
          severity: "LOW",
          category: "suspicious_activity",
          actorUserId: newUserId,
          actorEmail: finalEmail,
          reasonCode: channel === "whatsapp" ? "WHATSAPP_OTP_VERIFIED" : "EMAIL_OTP_VERIFIED",
          actionName: "mobile.otp.verify",
          statusCode: 200,
          metadata: { channel },
        });
        const dto: MobileAuthSessionDTO = {
          accessToken: minted.accessToken,
          refreshToken: minted.refreshToken,
          expiresIn: minted.expiresIn,
          isNewUser: true,
          user: {
            id: newUserId,
            email: isSyntheticEmail ? null : finalEmail,
            fullName,
            phone: channel === "whatsapp" ? destination : null,
          },
        };
        return ok(c, dto);
      }

      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "mobile_otp_signup_completed",
        severity: "LOW",
        category: "suspicious_activity",
        actorUserId: newUserId,
        actorEmail: finalEmail,
        reasonCode: channel === "whatsapp" ? "WHATSAPP_OTP_VERIFIED" : "EMAIL_OTP_VERIFIED",
        actionName: "mobile.otp.verify",
        statusCode: 200,
        metadata: { channel },
      });

      const sessionDto: MobileAuthSessionDTO = {
        accessToken: signInData.session.access_token,
        refreshToken: signInData.session.refresh_token,
        expiresIn: signInData.session.expires_in ?? 3600,
        isNewUser: true,
        user: {
          id: newUserId,
          email: isSyntheticEmail ? null : finalEmail,
          fullName,
          phone: channel === "whatsapp" ? destination : null,
        },
      };
      return ok(c, sessionDto);
    },
  );

  return app;
}
