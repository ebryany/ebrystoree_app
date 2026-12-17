import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  search: {} as Record<string, string>,
  pages: [
    {
      items: [] as Record<string, unknown>[],
      error: null as string | null,
      total: 1,
    },
  ],
  categories: {
    items: [
      { id: "cat-1", slug: "desain", name: "Desain" },
      { id: "cat-2", slug: "web-dev", name: "Web Dev" },
    ],
    error: null as string | null,
  },
  hasNextPage: false,
  nextError: false,
  lastShellTone: null as string | null,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => state.search }),
  stripSearchParams: () => vi.fn(),
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    params,
    search,
    children,
    ...props
  }: {
    to: string;
    params?: { slug?: string; id?: string };
    search?: Record<string, string>;
    children?: ReactNode;
  }) =>
    createElement(
      "a",
      {
        ...props,
        href:
          to.replace("$slug", params?.slug ?? "").replace("$id", params?.id ?? "") +
          (search ? `?${new URLSearchParams(search)}` : ""),
      },
      children,
    ),
}));

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  infiniteQueryOptions: (options: unknown) => options,
  useQuery: () => ({ data: null }),
  useSuspenseQuery: () => ({ data: state.categories, refetch: vi.fn() }),
  useSuspenseInfiniteQuery: () => ({
    data: { pages: state.pages },
    hasNextPage: state.hasNextPage,
    isFetchingNextPage: false,
    isFetchNextPageError: state.nextError,
    refetch: vi.fn(),
    fetchNextPage: vi.fn(),
  }),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => vi.fn(),
  createMiddleware: () => ({ server: (fn: unknown) => fn }),
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      validator: () => builder,
      handler: () => ({}),
    };
    return builder;
  },
}));

vi.mock("@/lib/catalog.functions", () => ({
  listPublicMarketplaceServices: vi.fn(),
  listCatalogCategories: vi.fn(),
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: null, loading: false }),
}));

vi.mock("@/components/page-shell", () => ({
  PageShell: ({ children, tone }: { children: ReactNode; tone?: string }) => {
    state.lastShellTone = tone ?? "default";
    return children;
  },
}));

import { Route as ServiceIndexRoute } from "@/routes/layanan.index";

const renderPage = () =>
  renderToStaticMarkup(
    createElement((ServiceIndexRoute as { options: { component: ComponentType } }).options.component),
  );

const sampleService = {
  id: "srv-1",
  name: "Desain Landing Page SaaS",
  price: 350000,
  media: [],
  store: { name: "Studio Presisi", slug: "studio-presisi", logo_url: null, presence: null },
  category: { name: "Desain", slug: "desain" },
  agreement: {
    scope: "Desain UI responsif desktop dan mobile",
    exclusions: "Domain dan hosting",
    deliverable: "File Figma siap produksi",
    requirements: "Brief dan referensi visual",
    durationDays: 3,
    revisionLimit: 2,
  },
};

beforeEach(() => {
  state.search = {};
  state.pages = [{ items: [sampleService], error: null, total: 1 }];
  state.categories.error = null;
  state.hasNextPage = false;
  state.nextError = false;
  state.lastShellTone = null;
});

describe("/layanan Dark Precision redesign", () => {
  it("uses precision PageShell, Astryx provider, hairline ledger, native dialog, and service gallery", () => {
    const html = renderPage();
    expect(state.lastShellTone).toBe("precision");
    expect(html).toContain("ebry-home-astryx");
    expect(html).toContain("hp-frame");
    expect(html).toContain("hp-band");
    expect(html).toContain("hp-heading");
    expect(html).toContain("hp-select");
    expect(html).toContain("home-gallery-card");
    expect(html).toContain("Layanan Jasa &amp; Bantuan Tugas");
    expect(html).toContain("Ajukan Brief Gratis");
    expect(html).toContain("Pembuatan Proposal");
    expect(html).toContain("Project Website");
    expect(html).toContain("Est. 7 hari");
    expect(html).toContain('class="hp-dialog"');
    expect(html).toContain('closedby="any"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("aria-modal");
    expect(html).not.toContain("uppercase tracking-wider");
    expect(html).toContain('href="/toko/studio-presisi"');
    expect(html).toContain('href="/jasa/srv-1"');
    expect(html).toContain('href="/checkout/jasa/srv-1"');
    expect(html).toContain("3 hari · 2 revisi · Escrow");
    expect(html).toContain("1 layanan ditampilkan");
    expect(html).not.toContain("—");
    expect(html).not.toContain("#111418");
  });

  it("renders precision search landmark, accessible sort select, and pagination", () => {
    state.search = { q: "figma", kategori: "desain" };
    state.hasNextPage = true;
    const html = renderPage();
    expect(html).toContain("<search");
    expect(html).toContain('role="search"');
    expect(html).toContain('action="/layanan"');
    expect(html).toContain('enterKeyHint="search"');
    expect(html).toContain('id="layanan-sort"');
    expect(html).toContain('name="sort"');
    expect(html).toContain("Hasil pencarian");
    expect(html).toContain("Reset filter");
    expect(html).toContain("Muat lebih banyak");
  });

  it("renders empty, filtered-empty, and retryable error states cleanly", () => {
    state.pages = [{ items: [], error: null, total: 0 }];
    expect(renderPage()).toContain("Belum ada layanan tersedia.");

    state.search = { q: "tidak-ada" };
    const filteredEmpty = renderPage();
    expect(filteredEmpty).toContain("Tidak ada layanan yang cocok.");
    expect(filteredEmpty).toContain("Reset semua filter");

    state.pages = [{ items: [], error: "Katalog layanan gagal dimuat", total: 0 }];
    const errHtml = renderPage();
    expect(errHtml).toContain('role="alert"');
    expect(errHtml).toContain("Katalog layanan gagal dimuat");
    expect(errHtml).toContain("Coba lagi");
  });
});
