import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  pathname: "/",
  user: null as { email: string; user_metadata?: { full_name?: string } } | null,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search: _search,
    activeOptions: _activeOptions,
    activeProps: _activeProps,
    ...props
  }: ComponentProps<"a"> & {
    to: string;
    search?: unknown;
    activeOptions?: unknown;
    activeProps?: unknown;
  }) => createElement("a", { ...props, href: to }),
  useNavigate: () => vi.fn(),
  useRouterState: (opts?: { select?: (s: { location: { pathname: string } }) => unknown }) => {
    const routerState = { location: { pathname: state.pathname } };
    return opts?.select ? opts.select(routerState) : routerState;
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: null }),
  useQueryClient: () => ({ cancelQueries: vi.fn(), clear: vi.fn() }),
}));

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return {
    ...actual,
    useServerFn: () => vi.fn(),
  };
});

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: state.user, session: null, loading: false }),
}));

vi.mock("@/hooks/use-website-settings", () => ({
  useWebsiteSettings: () => ({ store_name: "Ebrystore", site_logo_url: "" }),
  useSiteNav: () => [
    { url: "/produk", label: "Produk", open_in_new_tab: false },
    { url: "/layanan", label: "Jasa", open_in_new_tab: false },
    { url: "/artikel", label: "Artikel", open_in_new_tab: false },
    { url: "/bantuan", label: "Bantuan", open_in_new_tab: false },
  ],
}));

vi.mock("@/components/ebry/cart-button", () => ({
  CartButton: () => createElement("span", { "data-testid": "cart" }),
}));

vi.mock("@/components/ebry/notification-bell", () => ({
  NotificationBell: () => createElement("span", { "data-testid": "bell" }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: vi.fn() } },
}));

vi.mock("@/lib/admin-auth.functions", () => ({
  adminPortalSignOut: vi.fn(),
}));

vi.mock("@/lib/admin.functions", () => ({
  getMyRoles: vi.fn(),
}));

vi.mock("@/lib/inquiries.functions", () => ({
  listInquiryUnreadCounts: vi.fn(),
}));

import { SiteHeader } from "./site-header";

beforeEach(() => {
  state.pathname = "/";
  state.user = null;
});

describe("SiteHeader (Global SaaS Navbar)", () => {
  it("renders centered SaaS nav, Command-K search trigger, guest CTAs, and zero em dashes", () => {
    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).toContain('aria-label="Navigasi utama"');
    expect(html).toContain("Ebrystore");
    expect(html).toContain("Teras");
    expect(html).toContain("Produk");
    expect(html).toContain("Jasa");
    expect(html).toContain("Lainnya");
    expect(html).toContain("Ctrl K");
    expect(html).toContain("Masuk");
    expect(html).toContain("Daftar");
    expect(html).toContain('data-scrolled="false"');
    expect(html).not.toContain("—");
  });

  it("marks Teras as current page on /dashboard and renders authenticated account controls", () => {
    state.pathname = "/dashboard";
    state.user = { email: "budi@example.com", user_metadata: { full_name: "Budi Santoso" } };
    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="Akun saya"');
    expect(html).toContain("Budi");
    expect(html).not.toContain('href="/auth">Masuk');
    expect(html).not.toContain("—");
  });

  it("hides search controls on /auth route cleanly", () => {
    state.pathname = "/auth";
    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).not.toContain("Ctrl K");
    expect(html).not.toContain("—");
  });
});
