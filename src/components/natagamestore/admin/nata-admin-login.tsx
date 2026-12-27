import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, EyeOff, Loader2, Lock } from "@/components/icons/lucide-compat";
import {
  bootstrapFirstNataOwner,
  getNataAdminAuthState,
  loginNataAdmin,
} from "@/lib/natagamestore/admin.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataAdminBanner } from "./nata-admin-ui";
import "./nata-admin-system.css";

export function NataAdminLoginView() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [bootstrapKey, setBootstrapKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: state, isLoading } = useQuery({
    queryKey: ["nata-admin-auth"],
    queryFn: () => getNataAdminAuthState(),
    staleTime: 10_000,
  });

  if (state?.authenticated) {
    if (typeof window !== "undefined") {
      window.location.assign(resolveNataHref("/admin"));
    }
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (state?.needsBootstrap) {
        const res = await bootstrapFirstNataOwner({
          data: {
            email: email.trim(),
            fullName: fullName.trim(),
            password,
            bootstrapKey: bootstrapKey.trim(),
          },
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
      } else {
        const res = await loginNataAdmin({
          data: { email: email.trim(), password },
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
      }
      window.location.assign(resolveNataHref("/admin"));
    } catch {
      setError("Gagal memproses login. Periksa koneksi Anda lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  const brandName = state?.brandName || "NataGamestore";
  const accentColor =
    state?.accentColor && !state.accentColor.toLowerCase().startsWith("#38b")
      ? state.accentColor
      : "#E11D48";

  return (
    <main className="nata-root nata-admin-precision flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="nata-card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold"
            style={{ backgroundColor: accentColor, color: "#ffffff" }}
          >
            {brandName.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[var(--nata-text)]">
              {state?.needsBootstrap ? `Setup Owner ${brandName}` : `Admin ${brandName}`}
            </h1>
            <p className="text-xs text-[var(--nata-muted)]">
              {state?.needsBootstrap
                ? "Buat akun Owner pertama untuk mengaktifkan panel admin."
                : "Portal manajemen terisolasi khusus pengelola toko."}
            </p>
          </div>
        </div>

        {isLoading ? (
          <div role="status" className="py-12 text-center text-sm text-[var(--nata-muted)]">
            <Loader2 aria-hidden className="mx-auto h-6 w-6 animate-spin text-[var(--nata-accent)]" />
            <p className="mt-2 text-xs">Memeriksa sesi admin...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {state?.needsBootstrap ? (
              <NataAdminBanner tone="warning">
                {state.canBootstrapDirectly
                  ? "Terdeteksi sesi Super Admin aktif. Anda dapat langsung membuat akun Owner pertama untuk pengelola toko."
                  : "Setup owner pertama mewajibkan sesi Super Admin atau kunci NATA_BOOTSTRAP_KEY dari server."}
              </NataAdminBanner>
            ) : null}

            {state?.needsBootstrap ? (
              <div className="space-y-1">
                <label htmlFor="nata-login-name" className="block text-xs font-bold text-[var(--nata-text)]">
                  Nama Owner
                </label>
                <input
                  id="nata-login-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama pengelola toko"
                  className="nata-input"
                />
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor="nata-login-email" className="block text-xs font-bold text-[var(--nata-text)]">
                Email Admin
              </label>
              <input
                id="nata-login-email"
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@domain.com"
                className="nata-input"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="nata-login-pw" className="block text-xs font-bold text-[var(--nata-text)]">
                Kata Sandi
              </label>
              <div className="relative">
                <input
                  id="nata-login-pw"
                  type={showPassword ? "text" : "password"}
                  autoComplete={state?.needsBootstrap ? "new-password" : "current-password"}
                  required
                  minLength={state?.needsBootstrap ? 10 : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={state?.needsBootstrap ? "Minimal 10 karakter" : "Masukkan kata sandi"}
                  className="nata-input !pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                >
                  {showPassword ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {state?.needsBootstrap && !state.canBootstrapDirectly ? (
              <div className="space-y-1">
                <label htmlFor="nata-boot-key" className="block text-xs font-bold text-[var(--nata-text)]">
                  Kunci Bootstrap Server (NATA_BOOTSTRAP_KEY)
                </label>
                <input
                  id="nata-boot-key"
                  type="password"
                  autoComplete="off"
                  required
                  value={bootstrapKey}
                  onChange={(e) => setBootstrapKey(e.target.value)}
                  placeholder="Masukkan kunci bootstrap"
                  className="nata-input nata-mono"
                />
              </div>
            ) : null}

            {error ? <NataAdminBanner tone="bad">{error}</NataAdminBanner> : null}

            <button type="submit" disabled={submitting} className="nata-btn-primary w-full">
              {submitting ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : (
                <Lock aria-hidden className="h-4 w-4" />
              )}
              {state?.needsBootstrap ? "Buat Akun Owner & Masuk" : "Masuk Dashboard Admin"}
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-[var(--nata-border)] pt-4 text-center">
          <a
            href={resolveNataHref("/")}
            className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            Kembali ke Storefront {brandName}
          </a>
        </div>
      </div>
    </main>
  );
}
