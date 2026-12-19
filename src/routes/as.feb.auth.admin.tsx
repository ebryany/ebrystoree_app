import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  TriangleAlert,
} from "@/components/icons/lucide-compat";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { EbryAuth3d, type AuthFocusField } from "@/components/auth/ebry-auth-3d";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/hooks/use-session";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import { supabase } from "@/integrations/supabase/client";
import {
  adminPortalSignIn,
  adminPortalVerifyMfa,
  createCrossPortalHandoff,
  getAdminPortalConfig,
} from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import {
  PORTAL_HOSTS,
  defaultPathForPortal,
  isProductionPortalHost,
  isTrustedPortalHandoffUrl,
  normalizeHostname,
  portalKindFromHost,
} from "@/lib/portal-domains";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/feb/auth/admin")({
  validateSearch: (
    s: Record<string, unknown>,
  ): { portal?: "admin" | "security" | "scale" | "ai" | "finance" | "trences" } => ({
    portal:
      s["portal"] === "security"
        ? "security"
        : s["portal"] === "scale"
          ? "scale"
          : s["portal"] === "ai"
            ? "ai"
            : s["portal"] === "finance"
              ? "finance"
              : s["portal"] === "trences"
                ? "trences"
                : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Portal Administrasi | Ebrystore" },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: AdminPortalLoginPage,
});

type MfaChallengeState = {
  mfaTicket: string;
};

type FieldKey = "email" | "password" | "passcode" | "code";
type FieldErrors = Partial<Record<FieldKey, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AdminPortalLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();
  const { user, loading: sessionLoading } = useSession();

  const fetchConfig = useServerFn(getAdminPortalConfig);
  const fetchAccess = useServerFn(getMyAccess);
  const submitSignIn = useServerFn(adminPortalSignIn);
  const submitMfa = useServerFn(adminPortalVerifyMfa);
  const mintHandoff = useServerFn(createCrossPortalHandoff);
  const search = Route.useSearch();

  const hostKind =
    typeof window !== "undefined" ? portalKindFromHost(window.location.hostname) : null;
  const resolvedTargetPortal: "admin" | "security" | "scale" | "ai" | "finance" | "trences" =
    search.portal === "trences" || hostKind === "trences"
      ? "trences"
      : search.portal === "finance" || hostKind === "finance"
        ? "finance"
        : search.portal === "ai" || hostKind === "ai"
          ? "ai"
          : search.portal === "scale" || hostKind === "scale"
            ? "scale"
            : search.portal === "security" || hostKind === "security"
              ? "security"
              : "admin";

  const { data: config } = useQuery({
    queryKey: ["admin-portal-config"],
    queryFn: () => fetchConfig({}),
    staleTime: 5 * 60_000,
  });
  const passcodeRequired = Boolean(config?.passcodeRequired);
  const turnstileEnabled = Boolean(config?.turnstileEnabled && config.turnstileSiteKey);
  const turnstileSiteKey = config?.turnstileSiteKey ?? "";

  const [focusField, setFocusField] = useState<AuthFocusField>("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passcode, setPasscode] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [mfa, setMfa] = useState<MfaChallengeState | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passcodeRef = useRef<HTMLInputElement>(null);
  const totpRef = useRef<HTMLInputElement>(null);

  // Bila sesi admin sudah terverifikasi oleh cookie HttpOnly di server, langsung masuk ke subdomain portal tujuan.
  useEffect(() => {
    if (sessionLoading || !user || busy || mfa) return;
    let alive = true;
    void fetchAccess({})
      .then(async (access) => {
        if (!alive) return;
        const isOwnerOnlyPortal =
          resolvedTargetPortal === "finance" || resolvedTargetPortal === "trences";
        const allowed =
          Boolean(access?.adminPortalVerified) &&
          (isOwnerOnlyPortal
            ? access.isSuperAdmin
            : access.isSuperAdmin || access.permissions.includes("admin.dashboard.view"));
        if (!allowed) return;
        const currentHost =
          typeof window !== "undefined" ? normalizeHostname(window.location.hostname) : "";
        const targetHost = PORTAL_HOSTS[resolvedTargetPortal];
        if (isProductionPortalHost(currentHost) && currentHost !== targetHost) {
          const { data: sessData } = await supabase.auth.getSession();
          const refreshToken = sessData.session?.refresh_token;
          if (refreshToken) {
            const handoff = await mintHandoff({
              data: { targetPortal: resolvedTargetPortal, refreshToken },
            });
            if (alive && handoff.ok && isTrustedPortalHandoffUrl(handoff.handoffUrl)) {
              window.location.assign(handoff.handoffUrl);
              return;
            }
          }
        }
        if (alive) {
          void navigate({ to: defaultPathForPortal(resolvedTargetPortal) as never, replace: true });
        }
      })
      .catch(() => { });
    return () => {
      alive = false;
    };
  }, [sessionLoading, user, busy, mfa, fetchAccess, mintHandoff, navigate, resolvedTargetPortal]);

  // Pindahkan fokus ke input kode OTP saat transisi ke langkah verifikasi 2FA.
  useEffect(() => {
    if (mfa) {
      totpRef.current?.focus();
    }
  }, [mfa]);

  const trackCaps = (e: React.KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  function clearFieldError(field: FieldKey) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function validateSingleField(field: FieldKey) {
    if (field === "email") {
      const trimmed = email.trim();
      if (trimmed.length > 0 && !EMAIL_PATTERN.test(trimmed)) {
        setFieldErrors((prev) => ({
          ...prev,
          email: "Masukkan alamat email dengan format nama@domain.com.",
        }));
      }
      return;
    }
    if (field === "password") {
      if (password.length > 0 && password.length < 8) {
        setFieldErrors((prev) => ({ ...prev, password: "Kata sandi minimal 8 karakter." }));
      }
      return;
    }
    if (field === "code") {
      const cleaned = totpCode.replace(/\s+/g, "");
      if (cleaned.length > 0 && !/^[0-9]{6}$/.test(cleaned)) {
        setFieldErrors((prev) => ({
          ...prev,
          code: "Masukkan tepat 6 digit kode autentikator.",
        }));
      }
    }
  }

  function validateCredentials(): boolean {
    const nextErrors: FieldErrors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) nextErrors.email = "Email admin wajib diisi.";
    else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Masukkan alamat email dengan format nama@domain.com.";
    }

    if (!password) nextErrors.password = "Kata sandi wajib diisi.";
    else if (password.length < 8) nextErrors.password = "Kata sandi minimal 8 karakter.";

    if (passcodeRequired && !passcode.trim()) {
      nextErrors.passcode = "Kode akses admin wajib diisi.";
    }

    setFieldErrors(nextErrors);
    if (nextErrors.email) {
      emailRef.current?.focus();
      return false;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return false;
    }
    if (nextErrors.passcode) {
      passcodeRef.current?.focus();
      return false;
    }
    return true;
  }

  async function finalizeSession(
    accessToken: string,
    refreshToken: string,
    handoffUrl?: string | null,
    targetPortal:
      | "admin"
      | "studio"
      | "security"
      | "scale"
      | "ai"
      | "finance"
      | "trences" = resolvedTargetPortal,
  ) {
    if (handoffUrl && isTrustedPortalHandoffUrl(handoffUrl)) {
      toast.success("Autentikasi admin berhasil. Mengarahkan ke subdomain portal...");
      window.location.assign(handoffUrl);
      return;
    }
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      throw new Error("Gagal mengaktifkan sesi browser. Coba masuk kembali.");
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    toast.success("Autentikasi admin berhasil.");
    await navigate({ to: defaultPathForPortal(targetPortal) as never, replace: true });
  }

  async function handleCredentialsSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError("");
    if (!validateCredentials()) return;
    if (turnstileEnabled && !turnstileToken) {
      setFormError("Selesaikan verifikasi keamanan (Cloudflare Turnstile) terlebih dahulu.");
      return;
    }

    setBusy(true);
    try {
      const res = await submitSignIn({
        data: {
          email: email.trim(),
          password,
          ...(passcodeRequired ? { passcode: passcode.trim() } : {}),
          ...(website ? { website } : {}),
          ...(turnstileToken ? { turnstileToken } : {}),
          targetPortal: resolvedTargetPortal,
        },
      });
      setTurnstileReset((n) => n + 1);

      if (!res.ok) {
        setFormError(res.error);
        return;
      }

      if (res.mfaRequired) {
        setMfa({ mfaTicket: res.mfaTicket });
        setTotpCode("");
        setFieldErrors({});
        setFocusField("idle");
        return;
      }

      await finalizeSession(res.accessToken, res.refreshToken, res.handoffUrl, res.targetPortal);
    } catch {
      setFormError("Tidak dapat memproses login saat ini. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !mfa) return;
    setFormError("");
    const cleaned = totpCode.replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(cleaned)) {
      setFieldErrors({ code: "Masukkan tepat 6 digit kode autentikator." });
      totpRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const res = await submitMfa({
        data: {
          mfaTicket: mfa.mfaTicket,
          code: cleaned,
          targetPortal: resolvedTargetPortal,
        },
      });
      if (!res.ok) {
        setFormError(res.error);
        totpRef.current?.focus();
        return;
      }
      await finalizeSession(res.accessToken, res.refreshToken, res.handoffUrl, res.targetPortal);
    } catch {
      setFormError("Verifikasi kode gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  const stepKey = mfa ? "mfa" : "admin";
  const inputClass =
    "h-12 rounded-control border-border bg-card text-base sm:text-sm focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="grid min-h-dvh bg-card text-foreground lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
      {/* Kiri (desktop): Panggung shader fluida 3D Three.js + ringkasan editorial portal admin */}
      <AdminStudioPanel step={stepKey} focusField={focusField} />

      {/* Kanan: Form autentikasi terbuka & bersih selaras halaman /auth */}
      <main className="flex min-w-0 flex-col justify-center bg-card px-5 py-10 sm:px-10 lg:px-14 xl:px-20">
        <section aria-labelledby="admin-portal-heading" className="mx-auto w-full max-w-[24.5rem]">
          {/* Identitas ringkas pada layar mobile/tablet */}
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <AdminBrandMark />
            <span className="text-xs font-semibold text-muted-foreground">Portal Admin</span>
          </div>

          {mfa ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMfa(null);
                setTotpCode("");
                setFormError("");
                setFieldErrors({});
                setFocusField("idle");
              }}
              className="mb-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Kembali ke kredensial
            </button>
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stepKey}
              initial={reduced ? false : { opacity: 0.6, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0.6, y: -4 }}
              transition={reduced ? { duration: 0 } : { duration: 0.18 }}
            >
              <h1
                id="admin-portal-heading"
                className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-[1.75rem]"
              >
                {mfa
                  ? "Verifikasi dua langkah (AAL2)"
                  : resolvedTargetPortal === "finance"
                    ? "Brankas Owner Finance OS"
                    : resolvedTargetPortal === "trences"
                      ? "Trenches Sniper Terminal"
                      : "Portal Administrasi"}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {mfa
                  ? "Masukkan 6 digit kode dari aplikasi autentikator Anda untuk mengaktifkan sesi terverifikasi AAL2."
                  : resolvedTargetPortal === "finance"
                    ? "Akses terisolasi as-finance-system.ebrystore.my.id dengan keamanan berlapis (Super Admin, Turnstile, Passcode, HMAC, & TOTP AAL2)."
                    : resolvedTargetPortal === "trences"
                      ? "Akses terisolasi trences-system.ebrystore.my.id khusus Super Administrator untuk Pulse Terminal & 100-Rule Anti-Rug Auto-Sniper."
                      : "Masuk dengan akun operator atau administrator berwenang untuk mengakses panel operasional."}
              </p>
            </motion.div>
          </AnimatePresence>

          {formError ? (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-6 flex items-start gap-2 rounded-control border border-destructive/30 bg-destructive/5 px-3.5 py-3 text-sm text-destructive"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          {mfa ? (
            <form method="post" onSubmit={handleMfaSubmit} noValidate className="mt-6 space-y-4">
              <AdminFormField
                id="admin-totp"
                label="Kode autentikator"
                hint="Gunakan 6 digit angka terbaru dari aplikasi autentikator Anda."
                hintId="admin-totp-hint"
                error={fieldErrors.code}
                errorId="admin-totp-error"
              >
                <Input
                  ref={totpRef}
                  id="admin-totp"
                  name="totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  enterKeyHint="done"
                  required
                  value={totpCode}
                  onChange={(e) => {
                    setTotpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6));
                    clearFieldError("code");
                  }}
                  onFocus={() => setFocusField("password")}
                  onBlur={() => {
                    setFocusField("idle");
                    validateSingleField("code");
                  }}
                  placeholder="000000"
                  className={cn(
                    inputClass,
                    "font-mono text-base tracking-[0.28em] tabular-nums sm:text-base",
                  )}
                  aria-invalid={Boolean(fieldErrors.code)}
                  aria-describedby={
                    ["admin-totp-hint", fieldErrors.code && "admin-totp-error"]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                />
              </AdminFormField>

              <Button
                type="submit"
                disabled={busy}
                className="ebry-spring-lift min-h-12 w-full rounded-control text-sm font-semibold"
              >
                {busy ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{busy ? "Memverifikasi..." : "Verifikasi & Masuk"}</span>
                {!busy ? <ArrowRight className="ml-1.5 size-4" aria-hidden="true" /> : null}
              </Button>
            </form>
          ) : (
            <form
              method="post"
              onSubmit={handleCredentialsSubmit}
              noValidate
              className="mt-6 space-y-4"
            >
              {/* Honeypot anti-bot: tersembunyi dari pengguna dan pembaca layar */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="admin-company-website">Website</label>
                <input
                  id="admin-company-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              <AdminFormField
                id="admin-email"
                label="Email admin"
                error={fieldErrors.email}
                errorId="admin-email-error"
              >
                <Input
                  ref={emailRef}
                  id="admin-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="none"
                  enterKeyHint="next"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError("email");
                  }}
                  onFocus={() => setFocusField("email")}
                  onBlur={() => {
                    setFocusField("idle");
                    validateSingleField("email");
                  }}
                  placeholder="admin@ebrystore.my.id"
                  className={inputClass}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "admin-email-error" : undefined}
                />
              </AdminFormField>

              <AdminFormField
                id="admin-password"
                label="Kata sandi"
                error={fieldErrors.password}
                errorId="admin-password-error"
                trailing={
                  <>
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      aria-describedby="admin-pw-toggle-hint"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                    <span id="admin-pw-toggle-hint" className="sr-only">
                      Peringatan: menampilkan kata sandi akan memperlihatkannya di layar.
                    </span>
                  </>
                }
              >
                <Input
                  ref={passwordRef}
                  id="admin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  enterKeyHint={passcodeRequired ? "next" : "done"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearFieldError("password");
                  }}
                  onFocus={() => setFocusField("password")}
                  onKeyUp={trackCaps}
                  onKeyDown={trackCaps}
                  onBlur={() => {
                    setCapsLock(false);
                    setFocusField("idle");
                    validateSingleField("password");
                  }}
                  placeholder="Minimal 8 karakter"
                  className={cn(inputClass, "pr-12")}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? "admin-password-error" : undefined}
                />
              </AdminFormField>

              {capsLock ? (
                <p
                  role="status"
                  className="-mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-foreground dark:text-warning"
                >
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                  Caps Lock aktif
                </p>
              ) : null}

              {passcodeRequired ? (
                <AdminFormField
                  id="admin-passcode"
                  label="Kode akses admin"
                  error={fieldErrors.passcode}
                  errorId="admin-passcode-error"
                  trailing={
                    <button
                      type="button"
                      aria-pressed={showPasscode}
                      aria-label={
                        showPasscode ? "Sembunyikan kode akses admin" : "Tampilkan kode akses admin"
                      }
                      onClick={() => setShowPasscode((v) => !v)}
                      className="absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showPasscode ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  }
                >
                  <Input
                    ref={passcodeRef}
                    id="admin-passcode"
                    name="passcode"
                    type={showPasscode ? "text" : "password"}
                    autoComplete="off"
                    enterKeyHint="done"
                    required
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      clearFieldError("passcode");
                    }}
                    onFocus={() => setFocusField("password")}
                    onBlur={() => setFocusField("idle")}
                    placeholder="Masukkan kode akses tambahan"
                    className={cn(inputClass, "pr-12")}
                    aria-invalid={Boolean(fieldErrors.passcode)}
                    aria-describedby={fieldErrors.passcode ? "admin-passcode-error" : undefined}
                  />
                </AdminFormField>
              ) : null}

              {turnstileEnabled ? (
                <TurnstileWidget
                  siteKey={turnstileSiteKey}
                  action="admin_login"
                  onTokenChange={setTurnstileToken}
                  resetNonce={turnstileReset}
                  className="pt-1"
                />
              ) : null}

              <Button
                type="submit"
                disabled={busy}
                className="ebry-spring-lift min-h-12 w-full rounded-control text-sm font-semibold"
              >
                {busy ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{busy ? "Memverifikasi kredensial..." : "Masuk ke Panel Admin"}</span>
                {!busy ? <ArrowRight className="ml-1.5 size-4" aria-hidden="true" /> : null}
              </Button>
            </form>
          )}

          <p className="mt-6 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
            Sesi administrasi terisolasi dengan cookie HttpOnly terverifikasi HMAC, tercatat di
            audit log, dan berakhir otomatis setelah 8 jam.
          </p>
        </section>
      </main>
    </div>
  );
}

/* ====================== Komponen pendukung ====================== */

function AdminStudioPanel({
  step,
  focusField,
}: {
  step: "admin" | "mfa";
  focusField: AuthFocusField;
}) {
  const reduced = useReducedMotion();

  const copy =
    step === "mfa"
      ? {
        headline: "Konfirmasi identitas sebelum membuka ruang kendali.",
        sub: "Verifikasi dua langkah memastikan hanya perangkat autentikator resmi milik Anda yang dapat mengaktifkan sesi administrasi.",
      }
      : {
        headline: "Ruang kendali operasional dalam sesi terisolasi.",
        sub: "Kelola pesanan, pembayaran, payout seller, supplier, dan moderasi dengan cookie terverifikasi HMAC serta pencatatan audit penuh.",
      };

  return (
    <aside
      aria-label="Portal Administrasi Ebrystore"
      className="relative hidden overflow-hidden border-r border-border text-[#faf8f3] lg:flex lg:flex-col lg:justify-between"
    >
      {/* Latar shader fluida & pita cahaya 3D WebGL penuh satu panel selaras halaman /auth */}
      <EbryAuth3d mode={step} focusField={focusField} />

      {/* Scrim atas & bawah tipis agar tipografi selalu berkontras tinggi di seluruh fase gelombang */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-32 bg-gradient-to-b from-[#031619]/60 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-2/3 bg-gradient-to-t from-[#031619]/92 via-[#031619]/40 to-transparent"
      />

      <div className="relative z-10 flex items-center justify-between px-10 pt-8 xl:px-14">
        <AdminBrandMark inverted />
        <span className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-[#faf8f3]/80">
          <ShieldCheck className="size-4 text-[#58c4c6]" aria-hidden="true" />
          Portal Terisolasi
        </span>
      </div>

      {/* Tipografi editorial tunggal bersih selaras halaman login utama */}
      <div className="relative z-10 max-w-xl px-10 pb-12 pr-20 xl:px-14 xl:pb-14">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={reduced ? false : { opacity: 0.45, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0.45, y: -8 }}
            transition={reduced ? { duration: 0 } : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            <h2 className="font-display text-3xl font-bold leading-[1.14] tracking-[-0.03em] text-[#faf8f3] xl:text-[2.2rem]">
              {copy.headline}
            </h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-[#faf8f3]/85 sm:text-[15px]">
              {copy.sub}
            </p>
          </motion.div>
        </AnimatePresence>

        <div className="mt-8 flex items-center justify-between gap-4 border-t border-white/15 pt-5 text-[11px] text-[#faf8f3]/80">
          <span className="font-semibold text-[#faf8f3]">Sesi HMAC 8 jam</span>
          <span>Audit log &amp; proteksi rate limit aktif</span>
        </div>
      </div>
    </aside>
  );
}

function AdminBrandMark({ inverted }: { inverted?: boolean }) {
  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore");
  const logoUrl = String(settings.site_logo_url ?? "");

  return (
    <div
      className={cn(
        "inline-flex min-h-11 items-center gap-2.5 font-display text-base font-bold tracking-tight",
        inverted ? "text-[#faf8f3]" : "text-foreground",
      )}
    >
      {logoUrl ? (
        <img
          src={logoUrl}
          alt=""
          width={36}
          height={36}
          className="size-9 shrink-0 object-contain"
        />
      ) : (
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-control",
            inverted
              ? "border border-white/25 bg-white/10 text-[#faf8f3] backdrop-blur-sm"
              : "bg-primary text-primary-foreground",
          )}
        >
          <ShieldCheck className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="truncate">{brandName}</span>
    </div>
  );
}

function AdminFormField({
  id,
  label,
  hint,
  hintId,
  error,
  errorId,
  trailing,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  hintId?: string;
  error?: string;
  errorId?: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <Label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </Label>
      </div>
      {hint ? (
        <p id={hintId} className="text-xs leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <div className="relative">
        {children}
        {trailing}
      </div>
      {error ? (
        <p id={errorId ?? `${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
