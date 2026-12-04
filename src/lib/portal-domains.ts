/**
 * Pemetaan subdomain terisolasi untuk 3 portal internal Ebrystore.
 *
 * - `app.ebrystore.my.id`                -> Toko publik, pembeli, seller, Teras, checkout, webhooks
 * - `dash-sysadmin.ebrystore.my.id`      -> Dashboard Admin (`/admin/*`) & Social Admin (`/see/as/socialadmin/*`)
 * - `studio-sys.ebrystore.my.id`         -> Dashboard Studio Promosi & Pertumbuhan (`/see/studio/*`, `/see/*`)
 * - `syssecurity-system.ebrystore.my.id` -> Dashboard Security SOC (`/as/see/securityserv/*`)
 *
 * Domain root `ebrystore.my.id` tidak disentuh oleh router subdomain ini.
 */

export type PortalKind = "app" | "admin" | "studio" | "security";
export type InternalPortalKind = Exclude<PortalKind, "app">;

export const PORTAL_HOSTS: Record<PortalKind, string> = {
  app: "app.ebrystore.my.id",
  admin: "dash-sysadmin.ebrystore.my.id",
  studio: "studio-sys.ebrystore.my.id",
  security: "syssecurity-system.ebrystore.my.id",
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
  return null;
}

export function isProductionPortalHost(rawHost: string | null | undefined): boolean {
  return portalKindFromHost(rawHost) !== null;
}

export function isIsolatedPortalHost(rawHost: string | null | undefined): boolean {
  const kind = portalKindFromHost(rawHost);
  return kind === "admin" || kind === "studio" || kind === "security";
}

export function defaultPathForPortal(portal: PortalKind): string {
  if (portal === "admin") return "/admin";
  if (portal === "studio") return "/see/studio";
  if (portal === "security") return "/as/see/securityserv";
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
    lowerPath === "/manifest.webmanifest"
  );
}

export function isAdminPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/see/as/socialadmin" ||
    lower.startsWith("/see/as/socialadmin/")
  );
}

export function isSecurityPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/see/securityserv" || lower.startsWith("/as/see/securityserv/");
}

export function isStudioPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (lower === "/see/masuk" || lower.startsWith("/see/masuk/")) return false;
  if (lower === "/see/as/socialadmin" || lower.startsWith("/see/as/socialadmin/")) return false;
  return lower === "/see" || lower.startsWith("/see/");
}

/** Validasi & sanitasi path tujuan untuk portal internal tertentu (anti open-redirect). */
export function safeTargetPathForPortal(
  portal: InternalPortalKind,
  rawPath: string | null | undefined,
): string {
  const fallback = defaultPathForPortal(portal);
  if (!rawPath || typeof rawPath !== "string") return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  const pathOnly = trimmed.split(/[?#]/)[0] ?? "/";
  if (portal === "admin" && isAdminPortalPath(pathOnly)) return trimmed;
  if (portal === "studio" && isStudioPortalPath(pathOnly)) return trimmed;
  if (portal === "security" && isSecurityPortalPath(pathOnly)) return trimmed;
  return fallback;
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
    if (isStudioPortalPath(pathname)) return `https://${PORTAL_HOSTS.studio}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  if (currentKind === "studio") {
    if (isStudioPortalPath(pathname)) return null;
    if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
    if (isSecurityPortalPath(pathname)) return `https://${PORTAL_HOSTS.security}${suffix}`;
    return `https://${PORTAL_HOSTS.app}${suffix}`;
  }

  // currentKind === "security"
  if (isSecurityPortalPath(pathname)) return null;
  if (isAdminPortalPath(pathname)) return `https://${PORTAL_HOSTS.admin}${suffix}`;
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
