import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { NATAGAMESTORE_CANONICAL_HOST } from "@/lib/portal-domains";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { supabase } from "@/integrations/supabase/client";
import { Toaster } from "@/components/ui/sonner";
import { SocialSnackbarHost } from "@/components/threads/social-toast";
import { useInlineToastActive } from "@/components/ebry/inline-toasts";
import { getPublicWebsiteSettings } from "@/lib/website-settings.functions";
import { MaintenanceGate } from "@/components/maintenance-gate";
import { NavProgress } from "@/components/ebry/nav-progress";
import { RouteError, routeFailureHead } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import {
  SECURITY_DETERRENT_404_DESCRIPTION,
  isSecurityDeterrentPath,
} from "@/lib/error-page";
import { ogImageUrl, SITE_ORIGIN } from "@/lib/seo-url";
import { clearUserBrowserStorage } from "@/lib/utils";
import { VisitorI18nProvider } from "@/lib/visitor-i18n";
import { useStorePresenceHeartbeat } from "@/hooks/use-store-presence-heartbeat";

/** Origin Supabase dari environment: hindari hardcode saat pindah project. */
const supabaseOrigin = (() => {
  const url = import.meta.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
})();

function NotFoundComponent() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (isSecurityDeterrentPath(pathname)) {
    return (
      <SecurityErrorView status={404} description={SECURITY_DETERRENT_404_DESCRIPTION} />
    );
  }
  return <SecurityErrorView status={404} />;
}

function ErrorComponent({ error }: { error: unknown }) {
  console.error(error);
  useEffect(() => {
    reportLovableError(error instanceof Error ? error : new Error(String(error)), {
      boundary: "tanstack_root_error_component",
    });
  }, [error]);

  return <RouteError />;
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: () => getPublicWebsiteSettings(),
  // Pengaturan publik jarang berubah: jangan ambil ulang di setiap pindah halaman.
  staleTime: 5 * 60_000,
  head: ({ loaderData, match, matches }) => {
    const failureHead = routeFailureHead([...matches, match]);
    const s: Record<string, any> = (loaderData as any)?.values ?? {};
    const baseTitle = String(
      s.seo_default_title ??
      "Ebrystore | Marketplace Produk Digital, Jasa Seller & Komunitas Kreator",
    );
    const titleTemplate =
      typeof s.seo_title_template === "string" ? s.seo_title_template.trim() : "";
    const title = titleTemplate.includes("{title}")
      ? titleTemplate.replace("{title}", baseTitle)
      : baseTitle;
    const description = String(
      s.seo_default_description ??
      "Belanja produk digital siap unduh, pesan jasa seller dengan escrow aman, dan terhubung lewat Teras, Klip, serta Chat di Ebrystore.",
    );
    const ogTitle = String(s.seo_og_title || title);
    const ogDescription = String(s.seo_og_description || description);
    // Gambar pratinjau link harus URL absolut yang bisa diunduh crawler WhatsApp.
    const ogImage = ogImageUrl(
      String(
        s.seo_og_image || s.site_og_image_url || s.site_square_logo_url || s.site_logo_url || "",
      ),
    );
    const googleVerification = String(
      s.seo_google_verification || "5V5oY0ERtp1nkZTxzinF-GwbMZwJAj3fSTiYPUwaCIg",
    );
    const verification = [
      { name: "google-site-verification", content: googleVerification },
      s.seo_bing_verification
        ? { name: "msvalidate.01", content: String(s.seo_bing_verification) }
        : null,
    ].filter(Boolean) as { name: string; content: string }[];

    // Canonical: sumber kebenaran adalah setting admin. Bila kosong, tag tidak
    // dirender sama sekali (lebih aman daripada menunjuk domain lama). Path
    // diambil dari match agar tiap halaman punya canonical sendiri.
    const canonicalBase = String(s.seo_canonical_base || SITE_ORIGIN).replace(/\/+$/, "");
    // Path halaman yang sedang dibuka ada di match terdalam, bukan di match root ("/").
    const leaf = (matches[matches.length - 1] ?? match) as { pathname?: string };
    const canonicalPath = String(leaf?.pathname ?? "").replace(/\/+$/, "");
    const isDeterrentPath = isSecurityDeterrentPath(canonicalPath);
    const effectiveFailureHead =
      failureHead ??
      (isDeterrentPath
        ? {
          meta: [
            { title: "Halaman tidak ditemukan | Ebrystore" },
            { name: "robots", content: "noindex" },
          ],
        }
        : undefined);
    const nata = canonicalPath === "/nata" || canonicalPath.startsWith("/nata/");
    const privateNata = /^\/nata\/(admin|invoice|masuk|lacak)(\/|$)/.test(canonicalPath);
    const canonicalHref = effectiveFailureHead || privateNata
      ? undefined
      : nata
        ? `https://${NATAGAMESTORE_CANONICAL_HOST}${canonicalPath.slice("/nata".length) || "/"}`
        : canonicalBase ? `${canonicalBase}${canonicalPath}` : undefined;

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { title },
        { name: "description", content: description },
        { name: "author", content: String(s.site_business_name ?? "Ebrystore") },
        { name: "theme-color", content: "#0f8f86" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-title", content: String(s.store_name ?? "Ebrystore") },
        ...(privateNata || s.seo_robots === "noindex" ? [{ name: "robots", content: "noindex, nofollow" }] : []),
        ...(Array.isArray(s.seo_keywords) && s.seo_keywords.length
          ? [{ name: "keywords", content: s.seo_keywords.join(", ") }]
          : []),
        ...(nata ? [] : verification),
        { property: "og:title", content: ogTitle },
        { property: "og:description", content: ogDescription },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: String(s.site_business_name || "Ebrystore") },
        { property: "og:locale", content: "id_ID" },
        ...(canonicalHref ? [{ property: "og:url", content: canonicalHref }] : []),
        { name: "twitter:card", content: String(s.seo_twitter_card ?? "summary_large_image") },
        ...(!nata ? [
          { name: "twitter:title", content: ogTitle },
          { name: "twitter:description", content: ogDescription },
        ] : []),
        ...(ogImage && !nata
          ? [
            { property: "og:image", content: ogImage },
            { name: "twitter:image", content: ogImage },
          ]
          : []),
        ...(effectiveFailureHead?.meta ?? []),
      ],
      links: [
        {
          rel: "stylesheet",
          href: appCss,
        },
        { rel: "icon", href: String(s.site_favicon_url || "/favicon.ico") },
        ...(!s.site_favicon_url || String(s.site_favicon_url) === "/favicon.ico"
          ? [{ rel: "icon", type: "image/svg+xml", href: "/brand/ebrystore-app-icon.svg" }]
          : []),
        { rel: "manifest", href: "/manifest.webmanifest" },
        { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
        ...(canonicalHref ? [{ rel: "canonical", href: canonicalHref }] : []),
        ...(supabaseOrigin
          ? [
            { rel: "preconnect", href: supabaseOrigin, crossOrigin: "anonymous" as const },
            { rel: "dns-prefetch", href: supabaseOrigin },
          ]
          : []),
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const settings = Route.useLoaderData();
  const s = ((settings as any)?.values ?? {}) as Record<string, any>;
  const lang = s.site_language === "en" ? "en" : "id";
  return (
    <html lang={lang}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const settings = Route.useLoaderData();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const inlineToasts = useInlineToastActive();
  useStorePresenceHeartbeat();

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ebrystore.theme");
      if (saved === "dark") {
        document.documentElement.classList.add("dark");
      } else if (saved === "light") {
        document.documentElement.classList.remove("dark");
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      if (event === "SIGNED_OUT") {
        clearUserBrowserStorage();
        queryClient.clear();
      } else {
        queryClient.invalidateQueries();
      }
      router.invalidate();
    });
    return () => sub.subscription.unsubscribe();
  }, [router, queryClient]);

  const isDeterrentPath = isSecurityDeterrentPath(pathname);
  const lowerPath = pathname.toLowerCase();
  const isNataWhiteLabelPath = lowerPath === "/nata" || lowerPath.startsWith("/nata/");
  const isInternalPortalAnalyticsSkip =
    isNataWhiteLabelPath ||
    lowerPath === "/admin" ||
    lowerPath.startsWith("/admin/") ||
    lowerPath === "/as" ||
    lowerPath.startsWith("/as/") ||
    lowerPath === "/see" ||
    lowerPath.startsWith("/see/");

  // Analitik: catat satu page_view per perpindahan halaman publik/pelanggan.
  // Path portal internal dikecualikan agar tidak pernah terkirim ke endpoint analitik publik.
  useEffect(() => {
    if (isDeterrentPath || isInternalPortalAnalyticsSkip) return;
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("page_view", pathname),
    );
  }, [pathname, isDeterrentPath, isInternalPortalAnalyticsSkip]);

  // RUM Core Web Vitals (LCP, INP, CLS, TTFB) via fetchLater() — dimuat malas sekali per sesi
  useEffect(() => {
    if (isDeterrentPath || isInternalPortalAnalyticsSkip) return;
    void import("@/lib/web-vitals-rum").then(({ initWebVitalsRum }) => initWebVitalsRum());
  }, [isDeterrentPath, isInternalPortalAnalyticsSkip]);

  const settingsValues = ((settings as any)?.values ?? {}) as Record<string, any>;
  const customAccent =
    typeof settingsValues.site_accent_color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(settingsValues.site_accent_color) &&
      settingsValues.site_accent_color.toLowerCase() !== "#0f8f86"
      ? settingsValues.site_accent_color
      : undefined;

  return (
    <QueryClientProvider client={queryClient}>
      <VisitorI18nProvider>
        <div
          style={
            !isNataWhiteLabelPath && customAccent
              ? ({ "--accent": customAccent, "--ring": customAccent } as React.CSSProperties)
              : undefined
          }
        >
          <NavProgress />
          {isNataWhiteLabelPath ? (
            <Outlet />
          ) : (
            <MaintenanceGate settings={settingsValues}>
              {isDeterrentPath ? (
                <SecurityErrorView status={404} description={SECURITY_DETERRENT_404_DESCRIPTION} />
              ) : (
                /* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */
                <Outlet />
              )}
            </MaintenanceGate>
          )}
          {/* richColors sengaja dilepas: permukaan frosted netral + ikon semantik
              diatur terpusat di components/ui/sonner.tsx untuk semua toast. */}
          {/* Live region DOM cadangan global untuk pembaca layar bila ariaNotify belum didukung */}
          <p className="sr-only">Pengumuman notifikasi</p>
          <div
            id="ebry-notif-live-global"
            aria-live="polite"
            aria-atomic="true"
            className="sr-only"
          />
          {/* Disembunyikan saat header dashboard terlihat: notifikasi tampil
              menempel di bawah header (components/ebry/inline-toasts.tsx). */}
          {inlineToasts ? null : <Toaster position="top-center" />}
          {/* Host snackbar sosial media native Teras (bottom-center inverted monochrome pill). */}
          <SocialSnackbarHost />
        </div>
      </VisitorI18nProvider>
    </QueryClientProvider>
  );
}
