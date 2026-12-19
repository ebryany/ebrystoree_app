import { useEffect, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, ShieldAlert } from "@/components/icons/lucide-compat";

import { SecurityErrorView } from "@/components/security-error-page";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { redeemPortalHandoff } from "@/lib/admin-auth.functions";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { isIsolatedPortalHost } from "@/lib/portal-domains";

export const Route = createFileRoute("/as/portal-handoff")({
  validateSearch: (s: Record<string, unknown>): { code?: string } => ({
    code: typeof s["code"] === "string" ? s["code"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Menyiapkan Sesi Portal | Ebrystore" },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: PortalHandoffPage,
});

function PortalHandoffPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { code } = Route.useSearch();
  const redeemFn = useServerFn(redeemPortalHandoff);
  const startedRef = useRef(false);
  const [hadCode] = useState(() => Boolean(code));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    if (!code) {
      return;
    }

    // Hapus kode dari address bar browser segera agar tidak tersisa di riwayat
    try {
      window.history.replaceState({}, document.title, "/as/portal-handoff");
    } catch {
      // abaikan
    }

    void (async () => {
      try {
        const res = await redeemFn({ data: { code } });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: res.accessToken,
          refresh_token: res.refreshToken,
        });
        if (sessErr) {
          setError("Gagal mengaktifkan sesi browser pada portal tujuan.");
          return;
        }
        await queryClient.cancelQueries();
        queryClient.clear();
        await navigate({ to: res.nextPath as never, replace: true });
      } catch {
        setError("Transisi sesi portal gagal diselesaikan. Silakan masuk kembali.");
      }
    })();
  }, [code, navigate, queryClient, redeemFn]);

  const onIsolatedPortalHost =
    typeof window !== "undefined" && isIsolatedPortalHost(window.location.hostname);

  // Jangan pernah membocorkan URL login internal (`/as/feb/auth/admin`, `/see/masuk`)
  // bila halaman handoff dibuka tanpa kode transisi atau gagal di host publik.
  if (!hadCode || (error && !onIsolatedPortalHost)) {
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center">
        {error ? (
          <div className="space-y-4">
            <div className="mx-auto grid size-11 place-items-center rounded-full bg-destructive/10 text-destructive">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold text-foreground">
                Transisi Sesi Portal Gagal
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{error}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button asChild size="sm">
                <Link to="/as/feb/auth/admin">Masuk Portal Admin</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/see/masuk">Masuk Portal Studio</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 py-4">
            <Loader2 className="mx-auto size-7 animate-spin text-primary" aria-hidden="true" />
            <h1 className="font-display text-base font-semibold text-foreground">
              Menyiapkan Sesi Portal Terisolasi
            </h1>
            <p className="text-xs text-muted-foreground">
              Memverifikasi token sekali-pakai dan mengaktifkan sesi keamanan...
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
