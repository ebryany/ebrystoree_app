import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Lock, Mail, ShieldCheck } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { supabase } from "@/integrations/supabase/client";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { getStaffLoginConfig, staffPortalSignIn } from "@/lib/staff/staff-auth.functions";

export const Route = createFileRoute("/staff/masuk")({
  head: () => ({
    meta: [
      { title: "Masuk EbryOS Staff | staff.ebrystore.com" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StaffLoginPage,
});

function StaffLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchCfg = useServerFn(getStaffLoginConfig);
  const signInFn = useServerFn(staffPortalSignIn);

  const cfgQ = useQuery({
    queryKey: ["staff-login-config"],
    queryFn: () => fetchCfg(),
    staleTime: 5 * 60_000,
  });

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [mfaNeeded, setMfaNeeded] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const turnstileRequired = Boolean(cfgQ.data?.turnstileRequired && cfgQ.data?.turnstileSiteKey);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (turnstileRequired && !turnstileToken) {
      setError("Selesaikan verifikasi keamanan terlebih dahulu.");
      return;
    }

    setBusy(true);
    try {
      const res = await signInFn({
        data: {
          email: email.trim(),
          password,
          turnstileToken: turnstileToken || undefined,
          totpCode: totpCode.trim() || undefined,
        },
      });

      if (!res.ok) {
        if ("mfaRequired" in res && res.mfaRequired) setMfaNeeded(true);
        setError(res.error);
        setTurnstileToken("");
        setTurnstileReset((n) => n + 1);
        return;
      }

      await supabase.auth.setSession({
        access_token: res.accessToken,
        refresh_token: res.refreshToken,
      });
      await queryClient.invalidateQueries({ queryKey: ["staff-session-context"] });
      toast.success(`Selamat bekerja, ${res.profile.full_name}.`);
      await navigate({ to: "/staff" });
    } catch {
      setError("Gagal terhubung ke server autentikasi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="staff-erp-shell flex min-h-dvh items-center justify-center p-4">
      <div className="staff-card w-full max-w-md p-6 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-[#C6F432] font-display text-lg font-black text-[#08090A]">
            E
          </span>
          <div>
            <p className="font-mono text-[11px] font-bold text-[#3B6300] dark:text-[#C6F432]">
              staff.ebrystore.com
            </p>
            <h1 className="font-display text-xl font-bold tracking-[-0.025em]">
              Masuk EbryOS Staff ERP
            </h1>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--staff-ink-muted)]">
          Portal khusus karyawan aktif Ebrystore untuk Presensi Shift, Real-Time Chat Tim, Unified CS
          Inbox, EbryFlow Canvas, dan Slip Gaji.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label htmlFor="staff-email" className="text-xs font-semibold">
              Email Karyawan
            </label>
            <div className="relative mt-1">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--staff-ink-muted)]"
                aria-hidden="true"
              />
              <input
                id="staff-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@ebrystore.com"
                className="min-h-11 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] pl-9 pr-3 text-sm outline-none focus:border-[#3B6300] dark:focus:border-[#C6F432]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="staff-password" className="text-xs font-semibold">
              Kata Sandi
            </label>
            <div className="relative mt-1">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--staff-ink-muted)]"
                aria-hidden="true"
              />
              <input
                id="staff-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
                className="min-h-11 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] pl-9 pr-3 text-sm outline-none focus:border-[#3B6300] dark:focus:border-[#C6F432]"
              />
            </div>
          </div>

          {mfaNeeded ? (
            <div>
              <label htmlFor="staff-totp" className="text-xs font-semibold">
                Kode Authenticator (6 digit MFA TOTP)
              </label>
              <input
                id="staff-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="000000"
                className="mt-1 min-h-11 w-full rounded-xl border border-[#3B6300] bg-[var(--staff-surface)] px-3 font-mono text-base tracking-[0.25em] outline-none"
              />
            </div>
          ) : null}

          {turnstileRequired && cfgQ.data?.turnstileSiteKey ? (
            <div className="pt-1">
              <TurnstileWidget
                siteKey={cfgQ.data.turnstileSiteKey}
                action="staff_login"
                resetNonce={turnstileReset}
                onTokenChange={setTurnstileToken}
              />
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#C6F432] px-5 text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="size-4" aria-hidden="true" />
            )}
            <span>{busy ? "Memverifikasi..." : "Masuk ke Portal Karyawan"}</span>
          </button>
        </form>

        <div className="mt-5 border-t border-[var(--staff-border)] pt-3 text-center text-xs text-[var(--staff-ink-muted)]">
          <a href={getPublicWebsiteHref("/")} className="hover:underline">
            Kembali ke ebrystore.com
          </a>
        </div>
      </div>
    </div>
  );
}
