import { createElement, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  search: {} as { next?: string; mode?: "masuk" | "daftar" },
  settings: null as Record<string, unknown> | null,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => state.search,
  }),
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    search: _search,
    ...props
  }: ComponentProps<"a"> & { to: string; search?: unknown }) =>
    createElement("a", { ...props, href: to }),
  useRouterState: (opts?: { select?: (s: unknown) => unknown }) => {
    const routerState = { matches: [{ loaderData: { values: state.settings } }] };
    return opts?.select ? opts.select(routerState) : routerState;
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: null, isPending: false, error: null }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    clear: vi.fn(),
  }),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => vi.fn(),
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: null, session: null, loading: false }),
}));

vi.mock("@/components/page-shell", () => ({
  PageShell: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      setSession: vi.fn(),
      signUp: vi.fn(),
      signInWithOAuth: vi.fn(),
      resetPasswordForEmail: vi.fn(),
    },
  },
}));

vi.mock("@/lib/admin-auth.functions", () => ({
  userPortalSignIn: vi.fn(),
  userPortalSignUp: vi.fn(),
  getTurnstileClientConfig: vi.fn(),
  adminPortalSignIn: vi.fn(),
  adminPortalVerifyMfa: vi.fn(),
  createCrossPortalHandoff: vi.fn(),
  getAdminPortalConfig: vi.fn(),
}));

vi.mock("@/lib/admin.functions", () => ({
  getMyAccess: vi.fn(),
}));

vi.mock("@/lib/reviews.functions", () => ({
  listRecentReviews: vi.fn(),
}));

import { Route } from "@/routes/auth";
import { Route as AdminAuthRoute } from "@/routes/as.feb.auth.admin";
import { EbryAuth3d } from "./ebry-auth-3d";

const renderAuth = () =>
  renderToStaticMarkup(
    createElement(
      (Route as unknown as { options: { component: ComponentType } }).options.component,
    ),
  );

const renderAdminAuth = () =>
  renderToStaticMarkup(
    createElement(
      (AdminAuthRoute as unknown as { options: { component: ComponentType } }).options.component,
    ),
  );

beforeEach(() => {
  state.search = {};
  state.settings = null;
});

describe("Auth page (/auth) SaaS anti-slop & form guidance contract", () => {
  it("renders unboxed split-screen login with proper autofill, ARIA, and zero AI-slop classes", () => {
    const html = renderAuth();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Masuk ke Ebrystore");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('method="post"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('spellCheck="false"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("Jeda animasi 3D");
    expect(html).toContain("Masuk dengan Google");
    expect(html).not.toMatch(/blur-3xl|animate-auth-float|auth-grid|bg-auth-glow|shadow-lifted|—/);
    expect(html).not.toContain("<ol");
  });

  it("renders sign-up mode with new-password, single name field, terms, and no redundant confirm password box", () => {
    state.search = { mode: "daftar" };
    const html = renderAuth();
    expect(html).toContain("Buat akun Ebrystore");
    expect(html).toContain('autoComplete="name"');
    expect(html).toContain('autoComplete="new-password"');
    expect(html).toContain("Daftar dengan Google");
    expect(html).not.toContain('id="konfirmasi"');
    expect(html).not.toContain("—");
  });

  it("renders EbryAuth3d safely in SSR with accessible pause control", () => {
    const html = renderToStaticMarkup(<EbryAuth3d mode="daftar" focusField="password" />);
    expect(html).toContain("<canvas");
    expect(html).toContain('aria-label="Jeda animasi 3D"');

    const adminHtml = renderToStaticMarkup(<EbryAuth3d mode="admin" focusField="password" />);
    expect(adminHtml).toContain("<canvas");
    expect(adminHtml).toContain('aria-label="Jeda animasi 3D"');
  });

  it("renders admin login (/as/feb/auth/admin) matching /auth split-screen + 3D UX while keeping portal isolation", () => {
    const html = renderAdminAuth();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("Portal Administrasi");
    expect(html).toContain("Portal Terisolasi");
    expect(html).toContain("<canvas");
    expect(html).toContain("Jeda animasi 3D");
    expect(html).toContain('method="post"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('spellCheck="false"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-invalid="false"');
    expect(html).not.toContain("Masuk dengan Google");
    expect(html).not.toContain('href="/auth"');
    expect(html).not.toMatch(/blur-3xl|animate-auth-float|auth-grid|bg-auth-glow|shadow-lifted|—/);
  });
});
