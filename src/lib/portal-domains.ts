/**
 * Pemetaan subdomain terisolasi untuk portal internal Ebrystore.
 *
 * - `ebrystore.com`                     -> Toko publik, pembeli, seller, Teras, checkout, webhooks
 * - `dash-sysadmin.ebrystore.com`       -> Dashboard Admin (`/admin/*`) & Social Admin (`/see/as/socialadmin/*`)
 * - `studio-sys.ebrystore.com`          -> Dashboard Studio Promosi & Pertumbuhan (`/see/studio/*`, `/see/*`)
 * - `syssecurity-system.ebrystore.com`  -> Dashboard Security SOC (`/as/see/securityserv/*`)
 * - `scaleproduk.ebrystore.com`         -> Portal Scale Produk, Tarif & Laba Rugi (`/as/scale/*`)
 * - `aisystem.ebrystore.com`            -> Portal Control Plane AI Lintas Platform (`/as/ai/*`)
 * - `as-finance-system.ebrystore.com`   -> Brankas Owner Finance OS (`/as/finance-os/*`, super_admin + MFA berlapis)
 * - `trences-system.ebrystore.com`      -> Trenches Memecoin & 100-Rule Anti-Rug Sniper Terminal (`/as/trences/*`, super_admin + MFA)
 * - `staff.ebrystore.com`               -> EbryOS Staff ERP, Real-Time Chat, & EbryFlow Live Canvas (`/staff/*`)
 *
 * Alias transisi (`www.ebrystore.com`, `app.ebrystore.com`) dan seluruh domain legacy
 * `*.ebrystore.my.id` me-redirect trafik browser ke host kanonis `ebrystore.com` tanpa memutus
 * jalur teknis `/api/*` (webhook pembayaran, supplier, cron).
 */

export type PortalKind =
  | "app"
  | "admin"
  | "studio"
  | "security"
  | "scale"
  | "ai"
  | "finance"
  | "trences"
  | "staff";
export type InternalPortalKind = Exclude<PortalKind, "app">;

export const PORTAL_HOSTS: Record<PortalKind, string> = {
  app: "ebrystore.com",
  admin: "dash-sysadmin.ebrystore.com",
  studio: "studio-sys.ebrystore.com",
  security: "syssecurity-system.ebrystore.com",
  scale: "scaleproduk.ebrystore.com",
  ai: "aisystem.ebrystore.com",
  finance: "as-finance-system.ebrystore.com",
  trences: "trences-system.ebrystore.com",
  staff: "staff.ebrystore.com",
};

/** Prefix URL bersih di host `staff.ebrystore.com` yang di-rewrite ke `/staff/*`. */
export const STAFF_CLEAN_PREFIXES = [
  "/masuk",
  "/ai",
  "/absensi",
  "/chat",
  "/flow",
  "/tugas",
  "/pengerjaan",
  "/karyawan",
  "/payroll",
  "/kontrak",
  "/composio",
  "/sop",
] as const;

/** Alias host publik yang diarahkan ke apex kanonis `ebrystore.com`. */
export const APP_HOST_ALIASES = [
  "www.ebrystore.com",
  "app.ebrystore.com",
] as const;

/** Host legacy `ebrystore.my.id` yang dipertahankan sementara untuk redirect browser & kontinuitas webhook. */
export const LEGACY_PORTAL_HOSTS: Record<PortalKind, string> = {
  app: "app.ebrystore.my.id",
  admin: "dash-sysadmin.ebrystore.my.id",
  studio: "studio-sys.ebrystore.my.id",
  security: "syssecurity-system.ebrystore.my.id",
  scale: "scaleproduk.ebrystore.my.id",
  ai: "aisystem.ebrystore.my.id",
  finance: "as-finance-system.ebrystore.my.id",
  trences: "trences-system.ebrystore.my.id",
  staff: "staff.ebrystore.my.id",
};

/** Domain white-label co-hosted NataGamestore yang menumpang di VPS Ebrystore. */
export const NATAGAMESTORE_CANONICAL_HOST = "natagamestore.com" as const;
export const NATAGAMESTORE_HOSTS = [
  "natagamestore.com",
  "www.natagamestore.com",
  "admin.natagamestore.com",
] as const;

export function isNataGamestoreHost(rawHost: string | null | undefined): boolean {
  const host = normalizeHostname(rawHost);
  return (NATAGAMESTORE_HOSTS as readonly string[]).includes(host);
}

export function isNataGamestoreAdminHost(rawHost: string | null | undefined): boolean {
  return normalizeHostname(rawHost) === "admin.natagamestore.com";
}

export function isNataGamestoreAllowedPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (
    lower === "/" ||
    lower === "/lacak" ||
    lower === "/daftar-harga" ||
    lower === "/masuk" ||
    lower === "/artikel" ||
    lower.startsWith("/artikel/") ||
    lower === "/turnamen" ||
    lower.startsWith("/turnamen/") ||
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/topup" ||
    lower.startsWith("/topup/") ||
    lower === "/invoice" ||
    lower.startsWith("/invoice/") ||
    lower === "/nata" ||
    lower.startsWith("/nata/")
  ) {
    return true;
  }
  return (
    lower.startsWith("/_serverfn") ||
    lower.startsWith("/api/public/nata") ||
    lower.startsWith("/assets/") ||
    lower.startsWith("/_build/") ||
    lower.startsWith("/.well-known/") ||
    lower === "/favicon.ico" ||
    lower === "/robots.txt" ||
    lower === "/sitemap.xml" ||
    lower === "/manifest.webmanifest" ||
    lower.startsWith("/icons/") ||
    lower.startsWith("/images/nata-games/") ||
    lower.startsWith("/images/nata-currencies/")
  );
}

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
  if (host === PORTAL_HOSTS.finance) return "finance";
  if (host === PORTAL_HOSTS.trences) return "trences";
  if (host === PORTAL_HOSTS.staff) return "staff";
  return null;
}

export function isStaffPortalHost(rawHost: string | null | undefined): boolean {
  return normalizeHostname(rawHost) === PORTAL_HOSTS.staff;
}

export function legacyPortalKindFromHost(rawHost: string | null | undefined): PortalKind | null {
  const host = normalizeHostname(rawHost);
  if ((APP_HOST_ALIASES as readonly string[]).includes(host)) return "app";
  if (host === LEGACY_PORTAL_HOSTS.app) return "app";
  if (host === LEGACY_PORTAL_HOSTS.admin) return "admin";
  if (host === LEGACY_PORTAL_HOSTS.studio) return "studio";
  if (host === LEGACY_PORTAL_HOSTS.security) return "security";
  if (host === LEGACY_PORTAL_HOSTS.scale) return "scale";
  if (host === LEGACY_PORTAL_HOSTS.ai) return "ai";
  if (host === LEGACY_PORTAL_HOSTS.finance) return "finance";
  if (host === LEGACY_PORTAL_HOSTS.trences) return "trences";
  if (host === LEGACY_PORTAL_HOSTS.staff) return "staff";
  return null;
}

export function isProductionPortalHost(rawHost: string | null | undefined): boolean {
  return (
    portalKindFromHost(rawHost) !== null ||
    legacyPortalKindFromHost(rawHost) !== null ||
    isNataGamestoreHost(rawHost)
  );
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
  if (portal === "finance") return "/as/finance-os";
  if (portal === "trences") return "/as/trences";
  if (portal === "staff") return "/staff";
  return "/";
}

function isTechnicalBypassPath(lowerPath: string): boolean {
  return (
    lowerPath.startsWith("/_serverfn") ||
    lowerPath.startsWith("/api/") ||
    lowerPath === "/api" ||
    lowerPath.startsWith("/assets/") ||
    lowerPath.startsWith("/_build/") ||
    lowerPath.startsWith("/.well-known/") ||
    lowerPath === "/favicon.ico" ||
    lowerPath === "/robots.txt" ||
    lowerPath === "/sitemap.xml" ||
    lowerPath === "/manifest.webmanifest" ||
    lowerPath === "/sw.js" ||
    lowerPath.startsWith("/icons/")
  );
}

function isAuthEntryBypassPath(lowerPath: string): boolean {
  return (
    lowerPath === "/as/portal-handoff" ||
    lowerPath === "/as/feb/auth/admin" ||
    lowerPath === "/see/masuk" ||
    lowerPath === "/staff/masuk"
  );
}

function isBypassPath(lowerPath: string): boolean {
  return isTechnicalBypassPath(lowerPath) || isAuthEntryBypassPath(lowerPath);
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

export function isFinancePortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/finance-os" || lower.startsWith("/as/finance-os/");
}

export function isTrencesPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/as/trences" || lower.startsWith("/as/trences/");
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

export function isStaffPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === "/staff" || lower.startsWith("/staff/");
}

export function isStaffCleanPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (lower === "/" || lower === "") return true;
  return STAFF_CLEAN_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}/`),
  );
}

/** Tentukan portal pemilik kanonis untuk suatu pathname. */
export function portalKindForPath(pathname: string): PortalKind {
  if (isStaffPortalPath(pathname)) return "staff";
  if (isFinancePortalPath(pathname)) return "finance";
  if (isTrencesPortalPath(pathname)) return "trences";
  if (isAdminPortalPath(pathname)) return "admin";
  if (isSecurityPortalPath(pathname)) return "security";
  if (isScalePortalPath(pathname)) return "scale";
  if (isAiPortalPath(pathname)) return "ai";
  if (isStudioPortalPath(pathname)) return "studio";
  return "app";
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
    if (portal === "finance" && isFinancePortalPath(pathOnly)) return full;
    if (portal === "trences" && isTrencesPortalPath(pathOnly)) return full;
    if (portal === "staff" && isStaffPortalPath(pathOnly)) return full;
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
      `https://${PORTAL_HOSTS.finance}`,
      `https://${PORTAL_HOSTS.trences}`,
      `https://${PORTAL_HOSTS.staff}`,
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
  const host = normalizeHostname(rawHost);
  if (isNataGamestoreHost(host)) {
    const lowerNata = pathname.toLowerCase();
    if (isBypassPath(lowerNata)) return null;
    if (host === "www.natagamestore.com") {
      return `https://${NATAGAMESTORE_CANONICAL_HOST}${pathname}${search}`;
    }
    if (host === "admin.natagamestore.com" && (pathname === "/" || pathname === "")) {
      return `https://admin.natagamestore.com/admin${search}`;
    }
    return null;
  }

  const legacyKind = legacyPortalKindFromHost(rawHost);
  if (legacyKind) {
    const lowerLegacy = pathname.toLowerCase();
    // Pertahankan jalur teknis (/api/* webhook, /_serverFn, aset) tanpa redirect agar callback tidak putus
    if (isTechnicalBypassPath(lowerLegacy)) return null;
    if (legacyKind !== "app" && (pathname === "/" || pathname === "")) {
      return `https://${PORTAL_HOSTS[legacyKind]}${defaultPathForPortal(legacyKind)}${search}`;
    }
    if (isAuthEntryBypassPath(lowerLegacy)) {
      return `https://${PORTAL_HOSTS[legacyKind]}${pathname}${search}`;
    }
    const targetKind = portalKindForPath(pathname);
    return `https://${PORTAL_HOSTS[targetKind]}${pathname}${search}`;
  }

  const currentKind = portalKindFromHost(rawHost);
  if (!currentKind) return null;

  const lower = pathname.toLowerCase();
  if (isBypassPath(lower)) return null;

  // Pada host `staff.ebrystore.com`, izinkan URL bersih (`/`, `/masuk`, `/flow`, `/chat`, dll.)
  // untuk di-rewrite mulus ke `/staff/*` di router tanpa redirect bolak-balik.
  if (currentKind === "staff") {
    if (isStaffPortalPath(pathname) || isStaffCleanPath(pathname)) return null;
    const expectedStaffTarget = portalKindForPath(pathname);
    return `https://${PORTAL_HOSTS[expectedStaffTarget]}${pathname}${search}`;
  }

  // Root `/` pada masing-masing subdomain internal langsung diarahkan ke beranda portalnya
  if (currentKind !== "app" && (pathname === "/" || pathname === "")) {
    return `https://${PORTAL_HOSTS[currentKind]}${defaultPathForPortal(currentKind)}${search}`;
  }

  const expectedKind = portalKindForPath(pathname);
  if (expectedKind === currentKind) return null;

  const suffix = `${pathname}${search}`;
  return `https://${PORTAL_HOSTS[expectedKind]}${suffix}`;
}

/** URL untuk kembali ke website publik (`ebrystore.com`) dari subdomain portal internal. */
export function getPublicWebsiteHref(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window !== "undefined" && isIsolatedPortalHost(window.location.hostname)) {
    return `https://${PORTAL_HOSTS.app}${normalized}`;
  }
  return normalized;
}
