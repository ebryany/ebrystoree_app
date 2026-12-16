/**
 * Pemetaan subdomain terisolasi untuk 5 portal internal Ebrystore.
 *
 * - `app.ebrystore.my.id`                -> Toko publik, pembeli, seller, Teras, checkout, webhooks
 * - `dash-sysadmin.ebrystore.my.id`      -> Dashboard Admin (`/admin/*`) & Social Admin (`/see/as/socialadmin/*`)
 * - `studio-sys.ebrystore.my.id`         -> Dashboard Studio Promosi & Pertumbuhan (`/see/studio/*`, `/see/*`)
 * - `syssecurity-system.ebrystore.my.id` -> Dashboard Security SOC (`/as/see/securityserv/*`)
 * - `scaleproduk.ebrystore.my.id`        -> Portal Scale Produk, Tarif & Laba Rugi (`/as/scale/*`)
 * - `aisystem.ebrystore.my.id`           -> Portal Control Plane AI Lintas Platform (`/as/ai/*`)
 *
 * Domain root `ebrystore.my.id` tidak disentuh oleh router subdomain ini.
 */

export type PortalKind = "app" | "admin" | "studio" | "security" | "scale" | "ai";
export type InternalPortalKind = Exclude<PortalKind, "app">;

export const PORTAL_HOSTS: Record<PortalKind, string> = {
  app: "app.ebrystore.my.id",
  admin: "dash-sysadmin.ebrystore.my.id",
  studio: "studio-sys.ebrystore.my.id",
  security: "syssecurity-system.ebrystore.my.id",
  scale: "scaleproduk.ebrystore.my.id",
  ai: "aisystem.ebrystore.my.id",
};

export function normalizeHostname(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().toLowerCase().split(":")[0] ?? "";
}

export function portalKindFromHost(rawHost: string | null | undefined): PortalKind | null {
  const host = normalizeHostname(rawHost);
  if (host === PORTAL_HOSTS.app) return "app";
  if (host === PORTAL_HOSTS.admin) return "admin";
  if (host === PORTAL_HOSTS.studio) return "studio";
  if (host === PORTAL_HOSTS.security) return "security";
  if (host === PORTAL_HOSTS.scale) return "scale";
  if (host === PORTAL_HOSTS.ai) return "ai";
  return null;
}

export function isProductionPortalHost(rawHost: string | null | undefined): boolean {
  return portalKindFromHost(rawHost) !== null;
}

export function isIsolatedPortalHost(rawHost: string | null | undefined): boolean {
  const kind = portalKindFromHost(rawHost);
  return kind !== null && kind !== "app";
}

export function defaultPathForPortal(portal: PortalKind): string {
  if (portal === "admin") return "/admin";
  if (portal === "studio") return "/see/studio";
  if (portal === "security") return "/as/see/securityserv";
  if (portal === "scale") return "/as/scale";
  if (portal === "ai") return "/as/ai";
  return "/";
}

function isBypassPath(lowerPath: string): boolean {
  return (
    lowerPath.startsWith("/_serverfn") ||
    lowerPath.startsWith("/api/") ||
    lowerPath === "/api" ||
    lowerPath.startsWith("/assets/") ||
    lowerPath.startsWith("/_build/") ||
    lowerPath.startsWith("/.well-known/") ||
    lowerPath === "/as/portal-handoff" ||
    lowerPath === "/as/feb/auth/admin" ||
    lowerPath === "/see/masuk" ||
    lowerPath === "/favicon.ico" ||
    lowerPath === "/robots.txt" ||
    lowerPath === "/sitemap.xml" ||
    lowerPath === "/manifest.webmanifest" ||
    lowerPath === "/sw.js" ||
    lowerPath.startsWith("/icons/")
  );
}

export function isAdminPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/see/as/socialadmin" ||
    lower.startsWith("/see/as/socialadmin/") ||
    lower === "/as/finance-os" ||
    lower.startsWith("/as/finance-os/")
  );
}

export function isSecurityPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/see/securityserv" || lower.startsWith("/as/see/securityserv/");
}

export function isScalePortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/scale" || lower.startsWith("/as/scale/");
}

export function isAiPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/ai" || lower.startsWith("/as/ai/");
}

export function isStudioPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (lower === "/see/masuk" || lower.startsWith("/see/masuk/")) return false;
  if (lower === "/see/as/socialadmin" || lower.startsWith("/see/as/socialadmin/")) return false;
  return lower === "/see" || lower.startsWith("/see/");
}

/** Validasi & sanitasi path tujuan untuk portal internal tertentu (anti open-redirect & dot-segment traversal). */
export function safeTargetPathForPortal(
  portal: InternalPortalKind,
  rawPath: string | null | undefined,
): string {
  const fallback = defaultPathForPortal(portal);
  if (!rawPath || typeof rawPath !== "string") return fallback;
  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /\p{Cc}/u.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const normalized = new URL(trimmed, "https://internal.invalid");
    if (normalized.origin !== "https://internal.invalid") return fallback;
    const pathOnly = normalized.pathname;
    const full = `${normalized.pathname}${normalized.search}${normalized.hash}`;
    if (portal === "admin" && isAdminPortalPath(pathOnly)) return full;
    if (portal === "studio" && isStudioPortalPath(pathOnly)) return full;
    if (portal === "security" && isSecurityPortalPath(pathOnly)) return full;
    if (portal === "scale" && isScalePortalPath(pathOnly)) return full;
    if (portal === "ai" && isAiPortalPath(pathOnly)) return full;
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Validasi origin ketat untuk URL handoff lintas subdomain sebelum `window.location.assign`.
 * Menggunakan `Origin` API bila tersedia dengan fallback `new URL()` agar tahan spoofing prefix/opaque origin.
 */
export function isTrustedPortalHandoffUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /\p{Cc}/u.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.origin === "null") return false;
    if (parsed.pathname !== "/as/portal-handoff") return false;
    const allowedOrigins = [
      `https://${PORTAL_HOSTS.admin}`,
      `https://${PORTAL_HOSTS.studio}`,
      `https://${PORTAL_HOSTS.security}`,
      `https://${PORTAL_HOSTS.scale}`,
      `https://${PORTAL_HOSTS.ai}`,
    ];
    const GlobalOrigin = (globalThis as unknown as {
      Origin?: { from: (v: unknown) => { isSameOrigin: (other: unknown) => boolean } };
    }).Origin;
    if (GlobalOrigin && typeof GlobalOrigin.from === "function") {
      const candidateOrigin = GlobalOrigin.from(parsed);
      return allowedOrigins.some((origin) => candidateOrigin.isSameOrigin(GlobalOrigin.from(origin)));
    }
    return allowedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

/** Pilih host permintaan kanonis: prioritaskan header `Host` bila sudah termasuk domain produksi. */
export function resolveCanonicalRequestHost(
  hostHeader: string | null | undefined,
  forwardedHostHeader: string | null | undefined,
  fallbackHost = "",
): string {
  const direct = hostHeader?.trim() || "";
  if (direct && isProductionPortalHost(direct)) {
    return direct;
  }
  const forwarded = forwardedHostHeader?.split(",")[0]?.trim() || "";
  if (forwarded && isProductionPortalHost(forwarded)) {
    return forwarded;
  }
  return direct || forwarded || fallbackHost;
}

/**
 * Hitung URL redirect lintas subdomain berdasarkan `Host` dan `pathname` di produksi.
 * Mengembalikan `null` di localhost/preview atau bila host sudah sesuai dengan rute.
 */
export function computePortalHostRedirect(
  rawHost: string | null | undefined,
  pathname: string,
  search = "",
): string | null {
  const currentKind = portalKindFromHost(rawHost);
  if (!currentKind) return null;

  const lower = pathname.toLowerCase();
  if (isBypassPath(lower)) return null;

  const suffix = `${pathname}${search}`;

  if (currentKind === "app") {
    if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    if (isScalePortalPath(pathname)) return `https://${PORTAL_HOSTS.scale}${suffix}`;
    if (isAiPortalPath(pathname)) return `https://${PORTAL_HOSTS.ai}${suffix}`;
    if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
    return null;
  }

  // Root `/` pada masing-masing subdomain internal langsung diarahkan ke beranda portalnya
  if (pathname === "/" || pathname === "") {
    return `https://${PORTAL_HOSTS[currentKind]}${defaultPathForPortal(currentKind)}${search}`;
  }

  if (currentKind === "admin") {
    if (isAdminPortalPath(pathname)) return null;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    if (isScalePortalPath(pathname)) return `https://${PORTAL_HOSTS.scale}${suffix}`;
    if (isAiPortalPath(pathname)) return `https://${PORTAL_HOSTS.ai}${suffix}`;
    if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  if (currentKind === "studio") {
    if (isStudioPortalPath(pathname)) return null;
    if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    if (isScalePortalPath(pathname)) return `https://${PORTAL_HOSTS.scale}${suffix}`;
    if (isAiPortalPath(pathname)) return `https://${PORTAL_HOSTS.ai}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  if (currentKind === "scale") {
    if (isScalePortalPath(pathname)) return null;
    if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    if (isAiPortalPath(pathname)) return `https://${PORTAL_HOSTS.ai}${suffix}`;
    if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  if (currentKind === "ai") {
    if (isAiPortalPath(pathname)) return null;
    if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    if (isScalePortalPath(pathname)) return `https://${PORTAL_HOSTS.scale}${suffix}`;
    if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  // currentKind === "security"
  if (isSecurityPortalPath(pathname)) return null;
  if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
  if (isScalePortalPath(pathname)) return `https://${PORTAL_HOSTS.scale}${suffix}`;
  if (isAiPortalPath(pathname)) return `https://${PORTAL_HOSTS.ai}${suffix}`;
  if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
  return `https://${PORTAL_HOSTS.app}${suffix}`;
}

/** URL untuk kembali ke website publik (`app.ebrystore.my.id`) dari subdomain portal internal. */
export function getPublicWebsiteHref(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window !== "undefined" && isIsolatedPortalHost(window.location.hostname)) {
    return `https://${PORTAL_HOSTS.app}${normalized}`;
  }
  return normalized;
}
