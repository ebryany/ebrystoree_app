import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  MailCheck,
  ShoppingBag,
  TriangleAlert,
} from "@/components/icons/lucide-compat";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { EbryAuth3d, type Auth3dMode, type AuthFocusField } from "@/components/auth/ebry-auth-3d";
import { PageShell } from "@/components/page-shell";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import {
  getTurnstileClientConfig,
  userPortalSignIn,
  userPortalSignUp,
} from "@/lib/admin-auth.functions";
import { listRecentReviews } from "@/lib/reviews.functions";
import { cn, safeUserNextPath, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { next?: string; mode?: "masuk" | "daftar" } => {
    const next = safeUserNextPath(s["next"]);
    const mode = s["mode"] === "daftar" ? "daftar" : undefined;
    return {
      ...(next ? { next } : {}),
      ...(mode ? { mode } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Masuk atau Daftar | Ebrystore" },
      {
        name: "description",
        content:
          "Masuk atau buat akun Ebrystore untuk mengakses Teras, membeli produk digital siap unduh, memesan jasa ber-escrow, dan chat toko langsung.",
      },
      { property: "og:title", content: "Masuk atau Daftar | Ebrystore" },
      {
        property: "og:description",
        content:
          "Satu akun untuk Teras, marketplace produk digital dan jasa ber-escrow, serta chat toko Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HalamanAuth,
});

type Mode = Auth3dMode;
type Method = "google" | "email";
type FieldKey = "name" | "email" | "password" | "terms";
type FieldErrors = Partial<Record<FieldKey, string>>;

const LAST_METHOD_KEY = "ebry:last-auth-method";
const MIN_REVIEWS_FOR_PROOF = 3;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function rememberMethod(method: Method) {
  try {
    window.localStorage.setItem(LAST_METHOD_KEY, method);
  } catch {
    // Mode privat atau penyimpanan penuh: opsional.
  }
}

/** Skor 0-4 kekuatan kata sandi untuk panduan saat membuat akun baru. */
function passwordStrength(value: string) {
  const checks = [
    { ok: value.length >= 8, label: "8+ karakter" },
    { ok: /[a-z]/.test(value) && /[A-Z]/.test(value), label: "Huruf besar & kecil" },
    { ok: /\d/.test(value), label: "Angka" },
    { ok: /[^A-Za-z0-9]/.test(value), label: "Simbol" },
  ];
  const score = checks.filter((c) => c.ok).length;
  const label = ["Terlalu lemah", "Lemah", "Cukup", "Kuat", "Sangat kuat"][score];
  return { checks, score, label };
}

function HalamanAuth() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signInUserPortal = useServerFn(userPortalSignIn);
  const signUpUserPortal = useServerFn(userPortalSignUp);
  const fetchTurnstileConfig = useServerFn(getTurnstileClientConfig);
  const reduced = useReducedMotion();
  const { next, mode: initialMode } = Route.useSearch();
  const { user, loading } = useSession();
  const websiteSettings = useWebsiteSettings();
  const registrationEnabled = websiteSettings.feature_registration !== false;

  const { data: turnstileCfg } = useQuery({
    queryKey: ["turnstile-client-config"],
    queryFn: () => fetchTurnstileConfig({}),
    staleTime: 5 * 60_000,
  });
  const turnstileEnabled = Boolean(turnstileCfg?.enabled && turnstileCfg.siteKey);
  const turnstileSiteKey = turnstileCfg?.siteKey ?? "";

  const [mode, setMode] = useState<Mode>(initialMode ?? "masuk");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);
  const [focusField, setFocusField] = useState<AuthFocusField>("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [lastMethod, setLastMethod] = useState<Method | null>(null);
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const nameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const termsRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LAST_METHOD_KEY);
      if (saved === "google" || saved === "email") setLastMethod(saved);
    } catch {
      // abaikan
    }
  }, []);

  const goNext = () => {
    if (next) {
      window.location.href = next;
      return;
    }
    navigate({ to: "/dashboard", replace: true });
  };

  useEffect(() => {
    if (!loading && user && !awaitingEmail && !busy) {
      if (next) window.location.href = next;
      else navigate({ to: "/dashboard", replace: true });
    }
  }, [loading, user, navigate, next, awaitingEmail, busy]);

  function switchMode(value: Mode) {
    setMode(value);
    setErrors({});
    setFocusField("idle");
    setTurnstileToken("");
    setTurnstileReset((n) => n + 1);
  }

  function clearFieldError(field: FieldKey) {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const nextErr = { ...prev };
      delete nextErr[field];
      return nextErr;
    });
  }

  function validateSingleField(field: FieldKey) {
    if (field === "name" && mode === "daftar") {
      if (fullName.trim().length > 0 && fullName.trim().length < 2) {
        setErrors((prev) => ({ ...prev, name: "Nama lengkap minimal 2 karakter." }));
      }
      return;
    }
    if (field === "email") {
      const trimmed = email.trim();
      if (trimmed.length > 0 && !EMAIL_PATTERN.test(trimmed)) {
        setErrors((prev) => ({
          ...prev,
          email: "Masukkan alamat email dengan format nama@domain.com.",
        }));
      }
      return;
    }
    if (field === "password" && mode !== "lupa") {
      if (password.length > 0 && password.length < 8) {
        setErrors((prev) => ({ ...prev, password: "Kata sandi minimal 8 karakter." }));
      }
    }
  }

  function validate(): boolean {
    const nextErrors: FieldErrors = {};
    const trimmedEmail = email.trim();

    if (mode === "daftar" && fullName.trim().length < 2) {
      nextErrors.name = "Nama lengkap minimal 2 karakter.";
    }

    if (!trimmedEmail) nextErrors.email = "Email wajib diisi.";
    else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Masukkan alamat email dengan format nama@domain.com.";
    }

    if (mode !== "lupa") {
      if (!password) nextErrors.password = "Kata sandi wajib diisi.";
      else if (password.length < 8) nextErrors.password = "Kata sandi minimal 8 karakter.";
    }

    if (mode === "daftar" && !termsAccepted) {
      nextErrors.terms = "Setujui syarat dan kebijakan privasi untuk lanjut.";
    }

    setErrors(nextErrors);

    // Pindahkan fokus keyboard ke field tidak valid pertama (modern-web-guidance: forms)
    if (nextErrors.name) nameRef.current?.focus();
    else if (nextErrors.email) emailRef.current?.focus();
    else if (nextErrors.password) passwordRef.current?.focus();
    else if (nextErrors.terms) termsRef.current?.focus();

    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === "lupa") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth`,
        });
        if (error) throw error;
        setResetSent(true);
      } else if (mode === "masuk") {
        if (turnstileEnabled && !turnstileToken) {
          toast.error("Selesaikan verifikasi keamanan (Cloudflare Turnstile) terlebih dahulu.");
          return;
        }
        const res = await signInUserPortal({
          data: {
            email: email.trim(),
            password,
            ...(turnstileToken ? { turnstileToken } : {}),
          },
        });
        setTurnstileReset((n) => n + 1);
        if (!res.ok) {
          if (res.code === "INVALID_CREDENTIALS") {
            setErrors({ password: res.error });
            passwordRef.current?.focus();
          } else {
            toast.error(res.error);
          }
          return;
        }
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: res.accessToken,
          refresh_token: res.refreshToken,
        });
        if (sessionError) throw sessionError;
        await queryClient.cancelQueries();
        queryClient.clear();
        rememberMethod("email");
        toast.success("Berhasil masuk.");
        goNext();
      } else {
        if (!registrationEnabled) {
          toast.error("Pendaftaran akun baru sedang dinonaktifkan sementara oleh admin.");
          return;
        }
        if (turnstileEnabled && !turnstileToken) {
          toast.error("Selesaikan verifikasi keamanan (Cloudflare Turnstile) terlebih dahulu.");
          return;
        }
        const res = await signUpUserPortal({
          data: {
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            ...(next ? { redirectPath: next } : {}),
            ...(turnstileToken ? { turnstileToken } : {}),
          },
        });
        setTurnstileReset((n) => n + 1);
        if (!res.ok) {
          if (res.code === "PWNED_PASSWORD") {
            setErrors({ password: res.error });
            passwordRef.current?.focus();
          } else if (res.code === "ALREADY_REGISTERED") {
            setErrors({ email: res.error });
            emailRef.current?.focus();
          } else {
            toast.error(res.error);
          }
          return;
        }
        rememberMethod("email");
        if (res.accessToken && res.refreshToken) {
          const { error: sessionErr } = await supabase.auth.setSession({
            access_token: res.accessToken,
            refresh_token: res.refreshToken,
          });
          if (sessionErr) throw sessionErr;
          toast.success("Akun dibuat. Mengarahkan ke dashboard.");
          goNext();
        } else {
          setAwaitingEmail(email.trim());
        }
      }
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "";
      if (rawMessage.includes("Invalid login credentials")) {
        setErrors({ password: "Email atau kata sandi salah." });
        passwordRef.current?.focus();
      } else if (rawMessage.includes("already registered")) {
        setErrors({ email: "Email ini sudah terdaftar. Silakan masuk." });
        emailRef.current?.focus();
      } else {
        toast.error(
          toSafeUiErrorMessage(error, "Terjadi kesalahan saat memproses autentikasi. Coba lagi."),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setBusy(true);
    const callback = new URL("/auth/callback", window.location.origin);
    if (next) callback.searchParams.set("next", next);

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.toString(),
        queryParams: { prompt: "select_account" },
      },
    });

    if (error) {
      setBusy(false);
      toast.error("Gagal masuk dengan Google. Coba lagi.");
      return;
    }
    rememberMethod("google");
  }

  const trackCaps = (e: React.KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);

  if (awaitingEmail) {
    return (
      <AuthStatusScreen
        icon={<MailCheck className="size-5" aria-hidden="true" />}
        title="Periksa email kamu"
      >
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Tautan konfirmasi dikirim ke{" "}
          <strong className="break-all text-foreground">{awaitingEmail}</strong>. Buka tautan itu
          untuk mengaktifkan akun, lalu masuk kembali di sini.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            className="min-h-11 rounded-control"
            onClick={() => {
              setAwaitingEmail(null);
              setMode("masuk");
              setPassword("");
            }}
          >
            Masuk ke akun
          </Button>
          <Button variant="outline" className="min-h-11 rounded-control" asChild>
            <Link to="/">Kembali ke beranda</Link>
          </Button>
        </div>
      </AuthStatusScreen>
    );
  }

  if (resetSent) {
    return (
      <AuthStatusScreen
        icon={<CheckCircle2 className="size-5" aria-hidden="true" />}
        title="Tautan reset dikirim"
      >
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Bila <strong className="break-all text-foreground">{email.trim()}</strong> terdaftar, kami
          mengirim tautan untuk membuat kata sandi baru. Periksa kotak masuk dan folder spam.
        </p>
        <Button
          variant="outline"
          className="mt-6 min-h-11 rounded-control"
          onClick={() => {
            setResetSent(false);
            setMode("masuk");
          }}
        >
          <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
          Kembali ke halaman masuk
        </Button>
      </AuthStatusScreen>
    );
  }

  const strength = mode === "daftar" && password ? passwordStrength(password) : null;
  const inputClass =
    "h-12 rounded-control border-border bg-card text-base sm:text-sm focus-visible:ring-2 focus-visible:ring-ring";

  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 380, damping: 32 };

  return (
    <PageShell>
      {/* Split-screen arsitektur penuh tanpa outer card, tanpa orb blur, tanpa grid */}
      <div className="grid min-h-[calc(100dvh-4rem)] border-b border-border bg-card lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
        {/* Kiri (desktop): Panggung patung 3D Three.js + ringkasan ekosistem editorial */}
        <AuthStudioPanel mode={mode} focusField={focusField} />

        {/* Kanan: Form autentikasi terbuka & bersih */}
        <section className="flex min-w-0 flex-col justify-center bg-card px-5 py-10 sm:px-10 lg:px-14 xl:px-20">
          <div className="mx-auto w-full max-w-[24.5rem]">
            {/* Identitas ringkas pada layar mobile/tablet */}
            <div className="mb-6 flex items-center justify-between lg:hidden">
              <BrandMark withName />
              <Link
                to="/"
                className="inline-flex min-h-11 items-center text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                Beranda
              </Link>
            </div>

            {mode === "lupa" ? (
              <button
                type="button"
                onClick={() => switchMode("masuk")}
                className="mb-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Kembali ke halaman masuk
              </button>
            ) : (
              /* Tab pemilih mode Masuk / Daftar dengan garis bawah spring */
              <div
                role="tablist"
                aria-label="Pilih mode akun"
                className="mb-7 grid grid-cols-2 border-b border-border"
              >
                {(
                  [
                    { id: "masuk", label: "Masuk" },
                    { id: "daftar", label: "Daftar akun" },
                  ] as const
                ).map((tab) => {
                  const selected = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => switchMode(tab.id)}
                      className={cn(
                        "relative inline-flex min-h-12 items-center justify-center text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        selected
                          ? "text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      {selected ? (
                        <motion.span
                          layoutId="ebry-auth-mode-line"
                          transition={spring}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 border-b-2 border-primary"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={mode}
                initial={reduced ? false : { opacity: 0.6, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? undefined : { opacity: 0.6, y: -4 }}
                transition={reduced ? { duration: 0 } : { duration: 0.18 }}
              >
                <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-[1.75rem]">
                  {mode === "masuk"
                    ? "Masuk ke Ebrystore"
                    : mode === "daftar"
                      ? "Buat akun Ebrystore"
                      : "Atur ulang kata sandi"}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {mode === "masuk"
                    ? "Lanjutkan ke Teras, pesanan produk digital, jasa, dan obrolan toko."
                    : mode === "daftar"
                      ? "Satu akun untuk bertransaksi via QRIS, Saldo Ebrystore, dan chat toko."
                      : "Masukkan email terdaftar untuk menerima tautan pemulihan kata sandi."}
                </p>
              </motion.div>
            </AnimatePresence>

            {mode !== "lupa" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-6 min-h-12 w-full justify-center gap-2.5 rounded-control border-border bg-card font-semibold text-foreground hover:bg-surface"
                  onClick={handleGoogle}
                  disabled={busy}
                >
                  <GoogleIcon />
                  <span>{mode === "daftar" ? "Daftar dengan Google" : "Masuk dengan Google"}</span>
                  {lastMethod === "google" ? (
                    <span className="ml-auto text-[11px] font-medium text-primary">
                      Terakhir dipakai
                    </span>
                  ) : null}
                </Button>

                <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  <span>atau lanjut dengan email</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              </>
            ) : null}

            {mode === "daftar" && !registrationEnabled ? (
              <div
                role="alert"
                className="mt-6 rounded-control border border-border bg-surface p-4 text-sm text-muted-foreground"
              >
                Pendaftaran akun baru sedang dinonaktifkan sementara oleh admin.
              </div>
            ) : null}

            <form
              method="post"
              className={cn(
                "space-y-4",
                mode === "lupa" && "mt-6",
                mode === "daftar" && !registrationEnabled && "hidden",
              )}
              onSubmit={handleSubmit}
              noValidate
            >
              {mode === "daftar" ? (
                <FormField id="nama" label="Nama lengkap" error={errors.name}>
                  <Input
                    ref={nameRef}
                    id="nama"
                    name="name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      clearFieldError("name");
                    }}
                    onFocus={() => setFocusField("name")}
                    onBlur={() => {
                      setFocusField("idle");
                      validateSingleField("name");
                    }}
                    autoComplete="name"
                    enterKeyHint="next"
                    placeholder="Nama lengkap kamu"
                    className={inputClass}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? "nama-error" : undefined}
                  />
                </FormField>
              ) : null}

              <FormField
                id="email"
                label="Email"
                error={errors.email}
                aside={
                  lastMethod === "email" && mode === "masuk" ? (
                    <span className="text-[11px] font-medium text-primary">Terakhir dipakai</span>
                  ) : null
                }
              >
                <Input
                  ref={emailRef}
                  id="email"
                  name="email"
                  type="email"
                  required
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="none"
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
                  autoComplete="username"
                  enterKeyHint={mode === "lupa" ? "done" : "next"}
                  placeholder="nama@email.com"
                  className={inputClass}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "email-error" : undefined}
                />
              </FormField>

              {mode !== "lupa" ? (
                <FormField
                  id="password"
                  label="Kata sandi"
                  error={errors.password}
                  aside={
                    mode === "masuk" ? (
                      <button
                        type="button"
                        onClick={() => switchMode("lupa")}
                        className="inline-flex min-h-8 items-center text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Lupa kata sandi?
                      </button>
                    ) : null
                  }
                  trailing={
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  }
                >
                  <Input
                    ref={passwordRef}
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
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
                    autoComplete={mode === "masuk" ? "current-password" : "new-password"}
                    enterKeyHint="done"
                    placeholder="Minimal 8 karakter"
                    className={cn(inputClass, "pr-12")}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={
                      [errors.password && "password-error", strength && "password-strength"]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  />
                </FormField>
              ) : null}

              {capsLock && mode !== "lupa" ? (
                <p
                  role="status"
                  className="-mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-foreground dark:text-warning"
                >
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                  Caps Lock aktif
                </p>
              ) : null}

              {strength ? <StrengthMeter {...strength} /> : null}

              {mode === "daftar" ? (
                <div className="space-y-1.5 pt-1">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm">
                    <input
                      ref={termsRef}
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => {
                        setTermsAccepted(e.target.checked);
                        clearFieldError("terms");
                      }}
                      className="mt-0.5 size-4 shrink-0 rounded border-border accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-invalid={Boolean(errors.terms)}
                    />
                    <span className="min-w-0 leading-snug text-muted-foreground">
                      Saya menyetujui{" "}
                      <Link
                        to="/syarat-ketentuan"
                        className="font-semibold text-foreground underline underline-offset-4"
                      >
                        syarat &amp; ketentuan
                      </Link>{" "}
                      dan{" "}
                      <Link
                        to="/kebijakan-privasi"
                        className="font-semibold text-foreground underline underline-offset-4"
                      >
                        kebijakan privasi
                      </Link>
                      .
                    </span>
                  </label>
                  {errors.terms ? (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {errors.terms}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {turnstileEnabled && mode !== "lupa" ? (
                <TurnstileWidget
                  key={mode}
                  siteKey={turnstileSiteKey}
                  action={mode === "daftar" ? "signup" : "login"}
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
                <span>
                  {busy
                    ? "Memproses..."
                    : mode === "masuk"
                      ? "Masuk"
                      : mode === "daftar"
                        ? "Buat akun"
                        : "Kirim tautan reset"}
                </span>
                {!busy ? <ArrowRight className="ml-1.5 size-4" aria-hidden="true" /> : null}
              </Button>
            </form>

            {mode !== "lupa" ? (
              <p className="mt-6 text-center text-sm text-muted-foreground">
                {mode === "masuk" ? "Belum punya akun?" : "Sudah punya akun?"}{" "}
                <button
                  type="button"
                  onClick={() => switchMode(mode === "masuk" ? "daftar" : "masuk")}
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {mode === "masuk" ? "Daftar gratis" : "Masuk"}
                </button>
              </p>
            ) : null}

            <p className="mt-4 border-t border-border pt-4 text-center text-xs leading-relaxed text-muted-foreground">
              Data akun dijaga sesuai{" "}
              <Link
                to="/kebijakan-privasi"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                kebijakan privasi
              </Link>{" "}
              dan{" "}
              <Link
                to="/syarat-ketentuan"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                syarat &amp; ketentuan
              </Link>
              .
            </p>
          </div>
        </section>
      </div>
    </PageShell>
  );
}

/* ====================== Komponen pendukung ====================== */

function AuthStudioPanel({ mode, focusField }: { mode: Mode; focusField: AuthFocusField }) {
  const reduced = useReducedMotion();
  const fetchReviews = useServerFn(listRecentReviews);
  const { data } = useQuery({
    queryKey: ["home-review-marquee"],
    queryFn: () => fetchReviews({}),
    staleTime: 5 * 60_000,
  });

  const reviews = useMemo(() => data?.items ?? [], [data?.items]);
  const hasProof = (data?.total ?? 0) >= MIN_REVIEWS_FOR_PROOF;
  const quote = useMemo(
    () => reviews.find((r) => r.rating >= 4 && (r.body ?? "").trim().length >= 20) ?? null,
    [reviews],
  );

  const copy =
    mode === "daftar"
      ? {
          headline: "Mulai jual beli produk digital dan jasa dalam satu akun.",
          sub: "Pembayaran otomatis lewat QRIS dan Saldo Ebrystore, akses unduhan terbit langsung, dan dana jasa aman di escrow.",
        }
      : mode === "lupa"
        ? {
            headline: "Pulihkan akses akun Anda lewat tautan aman.",
            sub: "Kami kirim tautan pemulihan sekali pakai ke alamat email terdaftar agar akun tetap terlindungi.",
          }
        : {
            headline: "Satu ruang untuk konten, produk digital, dan obrolan toko.",
            sub: "Pantau pesanan aktif, unduh produk digital kapan saja, dan lanjutkan percakapan toko tanpa berpindah aplikasi.",
          };

  return (
    <aside
      aria-label="Tentang Ebrystore"
      className="relative hidden overflow-hidden border-r border-border text-[#faf8f3] lg:flex lg:flex-col lg:justify-between"
    >
      {/* Latar shader fluida & pita cahaya 3D WebGL penuh satu panel */}
      <EbryAuth3d mode={mode} focusField={focusField} />

      {/* Scrim bawah tipis agar tipografi selalu berkontras tinggi di seluruh fase gelombang */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-2/3 bg-gradient-to-t from-[#031619]/92 via-[#031619]/40 to-transparent"
      />

      <div className="relative z-10 flex items-center justify-between px-10 pt-8 xl:px-14">
        <BrandMark withName inverted />
        <Link
          to="/"
          className="inline-flex min-h-11 items-center text-xs font-semibold text-[#faf8f3]/80 transition-colors hover:text-[#faf8f3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#faf8f3]"
        >
          Kembali ke beranda
        </Link>
      </div>

      {/* Tipografi editorial tunggal bersih tanpa daftar 01/02/03 dan tanpa card kaca */}
      <div className="relative z-10 max-w-xl px-10 pb-12 pr-20 xl:px-14 xl:pb-14">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode}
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

        {hasProof && quote && data ? (
          <figure className="mt-8 border-t border-white/15 pt-5">
            <blockquote className="line-clamp-2 text-xs leading-relaxed text-[#faf8f3]/90">
              &ldquo;{quote.body?.trim()}&rdquo;
            </blockquote>
            <figcaption className="mt-2 flex items-center justify-between gap-3 text-[11px] text-[#faf8f3]/75">
              <span className="truncate font-semibold text-[#faf8f3]">
                {quote.reviewer_name ?? "Pembeli"}
                {quote.product ? `, ${quote.product.name}` : ""}
              </span>
              <span className="shrink-0 tabular-nums">
                {data.average.toFixed(1)} / 5 ({data.total} ulasan)
              </span>
            </figcaption>
          </figure>
        ) : null}
      </div>
    </aside>
  );
}

function AuthStatusScreen({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <PageShell>
      <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-card px-5 py-12">
        <section className="w-full max-w-md border-t border-border pt-6">
          <span className="inline-flex size-11 items-center justify-center rounded-control border border-border bg-surface text-primary">
            {icon}
          </span>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-foreground">
            {title}
          </h1>
          {children}
        </section>
      </div>
    </PageShell>
  );
}

function BrandMark({
  className,
  withName,
  inverted,
}: {
  className?: string;
  withName?: boolean;
  inverted?: boolean;
}) {
  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore");
  const logoUrl = String(settings.site_logo_url ?? "");
  return (
    <Link
      to="/"
      aria-label={`${brandName}, kembali ke beranda`}
      className={cn(
        "inline-flex min-h-11 items-center gap-2.5 rounded-control font-display text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2",
        inverted
          ? "text-[#faf8f3] focus-visible:ring-[#faf8f3]"
          : "text-foreground focus-visible:ring-ring",
        className,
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
          <ShoppingBag className="size-4" aria-hidden="true" />
        </span>
      )}
      {withName ? <span className="truncate">{brandName}</span> : null}
    </Link>
  );
}

function FormField({
  id,
  label,
  error,
  aside,
  trailing,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  aside?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <Label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </Label>
        {aside}
      </div>
      <div className="relative">
        {children}
        {trailing}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function StrengthMeter({ checks, score, label }: ReturnType<typeof passwordStrength>) {
  const tone =
    score <= 1
      ? "bg-destructive"
      : score === 2
        ? "bg-amber-600 dark:bg-warning"
        : score === 3
          ? "bg-primary"
          : "bg-emerald-700 dark:bg-success";

  return (
    <div id="password-strength" className="-mt-1 space-y-2" aria-live="polite">
      <div className="flex items-center gap-2.5">
        <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={cn(
                "h-1 rounded-full transition-colors duration-200 motion-reduce:transition-none",
                i < score ? tone : "bg-border",
              )}
            />
          ))}
        </div>
        <span className="shrink-0 text-xs font-medium text-foreground">{label}</span>
      </div>
      <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
        {checks.map((c) => (
          <li key={c.label} className={cn("flex items-center gap-1", c.ok && "text-foreground")}>
            <Check
              className={cn(
                "size-3.5 shrink-0",
                c.ok ? "text-primary" : "text-muted-foreground/45",
              )}
              aria-hidden="true"
            />
            <span>{c.label}</span>
            <span className="sr-only">{c.ok ? " terpenuhi" : " belum"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.11V7.05H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.95l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}
