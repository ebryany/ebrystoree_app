import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { verifyUserPortalSession } from "@/lib/admin-auth.functions";
import { safeUserNextPath } from "@/lib/utils";

/**
 * Callback OAuth (Google) untuk Supabase Auth.
 *
 * Alur: Google -> Supabase /auth/v1/callback -> halaman ini dengan ?code=.
 * Halaman ini menukar code menjadi session (PKCE), lalu mengarahkan pengguna
 * ke tujuan semula.
 */
export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  validateSearch: (
    s: Record<string, unknown>,
  ): { code?: string; next?: string; error?: string } => {
    // Hanya path internal non-admin. "//evil.com", "/admin", dan "https://evil.com" ditolak.
    const safeNext = safeUserNextPath(s["next"]);
    return {
      ...(typeof s["code"] === "string" ? { code: s["code"] } : {}),
      ...(safeNext ? { next: safeNext } : {}),
      ...(typeof s["error"] === "string" ? { error: s["error"] } : {}),
    };
  },
  head: () => ({
    meta: [{ title: "Menyelesaikan masuk | Ebrystore" }, { name: "robots", content: "noindex" }],
  }),
  component: AuthCallback,
});

function AuthCallback() {
  const { code, next, error: oauthError } = Route.useSearch();
  const navigate = useNavigate();
  const verifyUserPortal = useServerFn(verifyUserPortalSession);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function finish() {
      if (oauthError) {
        setFailed("Masuk dengan Google dibatalkan.");
        return;
      }
      if (!code) {
        setFailed("Kode otorisasi tidak ditemukan. Coba masuk lagi.");
        return;
      }

      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (cancelled) return;

      if (error) {
        setFailed("Sesi Google tidak dapat diselesaikan. Coba masuk lagi.");
        return;
      }

      // Pastikan akun admin/staf tidak dapat masuk melalui OAuth portal pengguna
      // dan bersihkan cookie portal admin apa pun yang tersisa.
      try {
        const check = await verifyUserPortal({});
        if (cancelled) return;
        if (!check?.allowed) {
          await supabase.auth.signOut();
          setFailed(check?.error ?? "Akun ini tidak dapat masuk melalui halaman login pengguna.");
          return;
        }
      } catch {
        if (cancelled) return;
        await supabase.auth.signOut();
        setFailed("Gagal memverifikasi jenis akun. Coba masuk lagi.");
        return;
      }

      navigate({ to: next || "/dashboard", replace: true });
    }

    void finish();
    return () => {
      cancelled = true;
    };
  }, [code, next, oauthError, navigate, verifyUserPortal]);

  return (
    <PageShell>
      <div className="bg-background">
        <div className="mx-auto flex min-h-[65vh] w-full max-w-md flex-col justify-center px-4 py-16">
          <section className="border-y border-border/80 py-10 text-center">
            {failed ? (
              <>
                <p className="font-mono text-xs uppercase tracking-[0.14em] text-destructive">
                  Autentikasi gagal
                </p>
                <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground">
                  Tidak dapat masuk
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{failed}</p>
                <Button asChild className="mt-6 min-h-11 w-full font-semibold">
                  <a href="/auth">Kembali ke halaman masuk</a>
                </Button>
              </>
            ) : (
              <>
                <div
                  className="mx-auto size-6 animate-spin rounded-full border-2 border-border border-t-primary motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <h1 className="mt-5 font-display text-xl font-semibold tracking-tight text-foreground">
                  Menyelesaikan masuk
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Sebentar, kami menyiapkan sesi akun Anda.
                </p>
                <span className="sr-only" role="status">
                  Memproses masuk dengan Google
                </span>
              </>
            )}
          </section>
        </div>
      </div>
    </PageShell>
  );
}
