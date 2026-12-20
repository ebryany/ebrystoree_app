import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Loader2, Lock, ShieldCheck } from "@/components/icons/lucide-compat";
import {
  bootstrapFirstNataOwner,
  getNataAdminAuthState,
  loginNataAdmin,
} from "@/lib/natagamestore/admin.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";

export function NataAdminLoginView() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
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
      setError("Gagal memproses login. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  const brandName = state?.brandName || "NataGamestore";

  return (
    <div className="nata-root nata-admin-precision flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="nata-card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl font-extrabold text-sm"
            style={{ backgroundColor: state?.accentColor && !state.accentColor.toLowerCase().startsWith("#38b") ? state.accentColor : "#E11D48", color: "#ffffff" }}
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
          <div className="py-12 text-center text-sm text-[var(--nata-muted)]">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-[var(--nata-accent)]" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {state?.needsBootstrap ? (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                <ShieldCheck className="mb-1 h-4 w-4 text-amber-300" />
                {state.canBootstrapDirectly
                  ? "Terdeteksi sesi Super Admin aktif. Anda dapat langsung membuat akun Owner pertama NataGamestore untuk pemilik toko."
                  : "Setup owner pertama mewajibkan sesi Super Admin atau kunci NATA_BOOTSTRAP_KEY dari server."}
              </div>
            ) : null}

            {state?.needsBootstrap ? (
              <div>
                <label htmlFor="nata-login-name" className="block text-xs font-bold text-[var(--nata-text)]">
                  Nama Owner
                </label>
                <input
                  id="nata-login-name"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama pengelola NataGamestore"
                  className="nata-input mt-1.5"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="nata-login-email" className="block text-xs font-bold text-[var(--nata-text)]">
                Email Admin
              </label>
              <input
                id="nata-login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@natagamestore.com"
                className="nata-input mt-1.5"
              />
            </div>

            <div>
              <label htmlFor="nata-login-pw" className="block text-xs font-bold text-[var(--nata-text)]">
                Kata Sandi
              </label>
              <input
                id="nata-login-pw"
                type="password"
                autoComplete={state?.needsBootstrap ? "new-password" : "current-password"}
                required
                minLength={state?.needsBootstrap ? 10 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={state?.needsBootstrap ? "Minimal 10 karakter" : "Masukkan kata sandi"}
                className="nata-input mt-1.5"
              />
            </div>

            {state?.needsBootstrap && !state.canBootstrapDirectly ? (
              <div>
                <label htmlFor="nata-boot-key" className="block text-xs font-bold text-[var(--nata-text)]">
                  Kunci Bootstrap Server (NATA_BOOTSTRAP_KEY)
                </label>
                <input
                  id="nata-boot-key"
                  type="password"
                  required
                  value={bootstrapKey}
                  onChange={(e) => setBootstrapKey(e.target.value)}
                  placeholder="Masukkan kunci bootstrap"
                  className="nata-input mt-1.5"
                />
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            ) : null}

            <button type="submit" disabled={submitting} className="nata-btn-primary w-full py-2.5">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {state?.needsBootstrap ? "Buat Akun Owner & Masuk" : "Masuk Dashboard Admin"}
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-[var(--nata-border)] pt-4 text-center">
          <a
            href={resolveNataHref("/")}
            className="text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            Kembali ke Storefront {brandName}
          </a>
        </div>
      </div>
    </div>
  );
}
