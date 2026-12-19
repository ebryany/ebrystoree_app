import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { createCrossPortalHandoff } from "@/lib/admin-auth.functions";
import {
  PORTAL_HOSTS,
  isProductionPortalHost,
  isTrustedPortalHandoffUrl,
  normalizeHostname,
  safeTargetPathForPortal,
  type InternalPortalKind,
} from "@/lib/portal-domains";

/**
 * Hook untuk berpindah mulus lintas subdomain portal internal:
 * - Di produksi (`dash-sysadmin` <-> `studio-sys` <-> `syssecurity-system`):
 *   membuat single-use 30 detik handoff token lalu mengarahkan tanpa perlu login ulang.
 * - Di host yang sama atau localhost dev: langsung navigasi client-side.
 */
export function usePortalSwitch() {
  const navigate = useNavigate();
  const createHandoff = useServerFn(createCrossPortalHandoff);
  const [switchingTo, setSwitchingTo] = useState<InternalPortalKind | null>(null);

  async function switchPortal(targetPortal: InternalPortalKind, targetPath?: string) {
    const destPath = safeTargetPathForPortal(targetPortal, targetPath);
    if (typeof window === "undefined") return;

    const currentHost = normalizeHostname(window.location.hostname);
    const targetHost = PORTAL_HOSTS[targetPortal];

    // Sudah berada di subdomain target atau berjalan di localhost/preview -> navigasi langsung
    if (!isProductionPortalHost(currentHost) || currentHost === targetHost) {
      await navigate({ to: destPath as never });
      return;
    }

    setSwitchingTo(targetPortal);
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const refreshToken = sessData.session?.refresh_token;
      if (!refreshToken) {
        window.location.assign(`https://${targetHost}${destPath}`);
        return;
      }

      const res = await createHandoff({
        data: {
          targetPortal,
          targetPath: destPath,
          refreshToken,
        },
      });
      if (!res.ok || !isTrustedPortalHandoffUrl(res.handoffUrl)) {
        toast.error(!res.ok ? res.error : "URL transisi portal tidak valid.");
        return;
      }
      window.location.assign(res.handoffUrl);
    } catch {
      toast.error("Gagal berpindah ke portal tujuan. Coba lagi.");
    } finally {
      setSwitchingTo(null);
    }
  }

  return { switchPortal, switchingTo };
}

export function PortalSwitchSpinner({
  active,
  fallback,
}: {
  active: boolean;
  fallback: ReactNode;
}) {
  return active ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <>{fallback}</>;
}
