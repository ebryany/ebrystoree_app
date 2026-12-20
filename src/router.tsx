import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { RouteError } from "./components/route-fallback";
import {
  STAFF_CLEAN_PREFIXES,
  isNataGamestoreHost,
  isStaffPortalHost,
} from "./lib/portal-domains";

const NATA_REWRITE_PREFIXES = [
  "/topup",
  "/invoice",
  "/lacak",
  "/daftar-harga",
  "/masuk",
  "/artikel",
  "/turnamen",
  "/admin",
];

function rewriteNataInput(url: URL): URL {
  if (!isNataGamestoreHost(url.hostname)) return url;
  const p = url.pathname;
  if (p === "/nata" || p.startsWith("/nata/") || p.startsWith("/_serverFn") || p.startsWith("/api/")) {
    return url;
  }
  const next = new URL(url.toString());
  if (p === "/" || p === "") {
    next.pathname = "/nata";
    return next;
  }
  if (NATA_REWRITE_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) {
    next.pathname = `/nata${p}`;
    return next;
  }
  return url;
}

function rewriteNataOutput(url: URL): URL {
  if (!isNataGamestoreHost(url.hostname)) return url;
  const p = url.pathname;
  if (p === "/nata" || p === "/nata/") {
    const next = new URL(url.toString());
    next.pathname = "/";
    return next;
  }
  if (p.startsWith("/nata/")) {
    const next = new URL(url.toString());
    next.pathname = p.slice(5);
    return next;
  }
  return url;
}

function rewritePortalInput(url: URL): URL {
  if (isNataGamestoreHost(url.hostname)) return rewriteNataInput(url);
  if (!isStaffPortalHost(url.hostname)) return url;
  const p = url.pathname;
  if (
    p === "/staff" ||
    p.startsWith("/staff/") ||
    p.startsWith("/_serverFn") ||
    p.startsWith("/api/") ||
    p === "/as/portal-handoff"
  ) {
    return url;
  }
  const next = new URL(url.toString());
  if (p === "/" || p === "") {
    next.pathname = "/staff";
    return next;
  }
  if (STAFF_CLEAN_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) {
    next.pathname = `/staff${p}`;
    return next;
  }
  return url;
}

function rewritePortalOutput(url: URL): URL {
  if (isNataGamestoreHost(url.hostname)) return rewriteNataOutput(url);
  if (!isStaffPortalHost(url.hostname)) return url;
  const p = url.pathname;
  if (p === "/staff" || p === "/staff/") {
    const next = new URL(url.toString());
    next.pathname = "/";
    return next;
  }
  if (p.startsWith("/staff/")) {
    const next = new URL(url.toString());
    next.pathname = p.slice(6);
    return next;
  }
  return url;
}

export const getRouter = () => {
  const isServer = typeof window === "undefined";
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Data dashboard sudah disegarkan lewat realtime, jadi tidak perlu
        // refetch tiap kali pindah tab atau fokus balik ke jendela.
        staleTime: 60_000,
        // Di SSR, gcTime WAJIB Infinity agar TanStack Query tidak menjadwalkan
        // setTimeout 10 menit per request yang menahan QueryClient di RAM Node.js.
        gcTime: isServer ? Infinity : 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        retry: isServer ? 0 : 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    rewrite: {
      input: ({ url }) => rewritePortalInput(url),
      output: ({ url }) => rewritePortalOutput(url),
    },
    // Muat kode + data rute saat link di-hover/disentuh, jadi klik terasa instan.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: () => <RouteError />,
  });

  return router;
};
