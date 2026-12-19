import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Loader2, Lock, Mail, ShieldCheck, TrendingUp } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import {
  adminPortalVerifyMfa,
  createCrossPortalHandoff,
  getTurnstileClientConfig,
  growthPortalSignIn,
} from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import {
  PORTAL_HOSTS,
  isProductionPortalHost,
  isTrustedPortalHandoffUrl,
  normalizeHostname,
} from "@/lib/portal-domains";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Halaman masuk khusus dashboard Pertumbuhan.
 *
 * Terpisah dari `/auth` supaya pintu masuknya jelas: orang marketing masuk di
 * sini, pembeli/seller masuk di halaman utama. Sesi yang dipakai sama (Supabase
 * Auth), jadi tidak ada akun kedua yang perlu diingat.
 *
 * Keamanan tetap di server: halaman ini hanya memverifikasi identitas. Izin
 * `admin.dashboard.view` diperiksa lagi oleh guard rute dan server function,
 * sehingga orang yang berhasil masuk tapi tidak berizin tetap tidak bisa
 * melihat data.
 */

export const Route = createFileRoute("/see/masuk")({
  head: () => ({
    meta: [
      { title: "Masuk Dashboard Pertumbuhan — Ebrystore" },
      { name: "description", content: "Masuk ke dashboard marketing, konten, dan SEO Ebrystore." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HalamanMasukSee,
});

function HalamanMasukSee() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signInGrowth = useServerFn(growthPortalSignIn);
  const submitMfa = useServerFn(adminPortalVerifyMfa);
  const fetchTurnstile = useServerFn(getTurnstileClientConfig);
  const mintHandoff = useServerFn(createCrossPortalHandoff);
  const fetchAccess = useServerFn(getMyAccess);
  const { user, loading } = useSession();
  const { data: turnstileCfg } = useQuery({
    queryKey: ["turnstile-client-config"],
    queryFn: () => fetchTurnstile({}),
    staleTime: 5 * 60_000,
  });
  const turnstileEnabled = Boolean(turnstileCfg?.enabled && turnstileCfg.siteKey);
  const turnstileSiteKey = turnstileCfg?.siteKey ?? "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaTicket, setMfaTicket] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Sudah masuk melalui portal pertumbuhan/admin: langsung ke subdomain Studio Promosi.
  useEffect(() => {
    if (loading || !user || busy || mfaTicket) return;
    let alive = true;
    void fetchAccess({})
      .then(async (access) => {
        if (!alive || !access?.seePortalVerified) return;
        const currentHost =
          typeof window !== "undefined" ? normalizeHostname(window.location.hostname) : "";
        if (isProductionPortalHost(currentHost) && currentHost !== PORTAL_HOSTS.studio) {
          const { data: sessData } = await supabase.auth.getSession();
          const refreshToken = sessData.session?.refresh_token;
          if (refreshToken) {
            const handoff = await mintHandoff({
              data: { targetPortal: "studio", targetPath: "/see/studio", refreshToken },
            });
            if (alive && handoff.ok && isTrustedPortalHandoffUrl(handoff.handoffUrl)) {
              window.location.assign(handoff.handoffUrl);
              return;
            }
          }
        }
        if (alive) {
          void navigate({ to: "/see/studio", replace: true });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loading, user, busy, mfaTicket, fetchAccess, mintHandoff, navigate]);

  async function finalizeGrowthSession(
    accessToken: string,
    refreshToken: string,
    handoffUrl?: string | null,
  ) {
    if (handoffUrl && isTrustedPortalHandoffUrl(handoffUrl)) {
      toast.success("Berhasil masuk. Mengarahkan ke Studio...");
      window.location.assign(handoffUrl);
      return;
    }
    const { error: sessionErr } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (sessionErr) {
      throw new Error("Gagal mengaktifkan sesi browser. Coba masuk kembali.");
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    toast.success("Berhasil masuk.");
    navigate({ to: "/see/studio", replace: true });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || password.length < 6) {
      setError("Isi email dan kata sandi dengan benar.");
      return;
    }
    if (turnstileEnabled && !turnstileToken) {
      setError("Selesaikan verifikasi keamanan (Cloudflare Turnstile) terlebih dahulu.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await signInGrowth({
        data: {
          email: email.trim(),
          password,
          ...(turnstileToken ? { turnstileToken } : {}),
        },
      });
      setTurnstileReset((n) => n + 1);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.mfaRequired) {
        setMfaTicket(res.mfaTicket);
        setTotpCode("");
        return;
      }
      await finalizeGrowthSession(res.accessToken, res.refreshToken, res.handoffUrl);
    } catch {
      setError("Tidak dapat memproses login saat ini. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mfaTicket || busy) return;
    const cleaned = totpCode.replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(cleaned)) {
      setError("Masukkan tepat 6 digit kode autentikator.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await submitMfa({
        data: { mfaTicket, code: cleaned, targetPortal: "studio" },
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await finalizeGrowthSession(res.accessToken, res.refreshToken, res.handoffUrl);
    } catch {
      setError("Verifikasi kode gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <TrendingUp className="size-5" aria-hidden="true" />
            </span>
            Ebrystore
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
          <h1 className="text-xl font-bold text-foreground">
            {mfaTicket ? "Verifikasi dua langkah" : "Dashboard Pertumbuhan"}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {mfaTicket
              ? "Masukkan 6 digit kode dari aplikasi autentikator Anda untuk melanjutkan ke Studio."
              : "Masuk untuk melihat trafik, konten, dan SEO. Halaman ini terpisah dari akun pembeli."}
          </p>

          {mfaTicket ? (
            <form onSubmit={handleMfaSubmit} className="mt-6 space-y-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMfaTicket(null);
                  setTotpCode("");
                  setError("");
                }}
                className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Kembali ke kredensial
              </button>

              <div className="space-y-1.5">
                <Label htmlFor="see-totp">Kode autentikator (6 digit)</Label>
                <div className="relative">
                  <ShieldCheck
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="see-totp"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="min-h-11 pl-9 tracking-[0.25em] font-mono"
                    required
                    autoFocus
                  />
                </div>
              </div>

              {error ? (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                >
                  {error}
                </p>
              ) : null}

              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
                {busy ? "Memverifikasi…" : "Verifikasi & Masuk"}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="see-email">Email</Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="see-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@ebrystore.my.id"
                    className="min-h-11 pl-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="see-password">Kata sandi</Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="see-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="min-h-11 pl-9"
                    required
                  />
                </div>
              </div>

              {error ? (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                >
                  {error}
                </p>
              ) : null}

              {turnstileEnabled ? (
                <TurnstileWidget
                  siteKey={turnstileSiteKey}
                  action="growth_login"
                  onTokenChange={setTurnstileToken}
                  resetNonce={turnstileReset}
                />
              ) : null}

              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
                {busy ? "Memeriksa…" : "Masuk"}
              </Button>
            </form>
          )}

          <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
            Bukan bagian tim pertumbuhan?{" "}
            <Link to="/auth" className="font-medium text-accent underline-offset-4 hover:underline">
              Masuk sebagai pembeli
            </Link>
          </p>
        </div>

        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          Akses dashboard dibatasi izin akun. Bila Anda merasa seharusnya punya akses, hubungi
          admin.
        </p>
      </main>
    </div>
  );
}
