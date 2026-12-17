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
      { id: "cat-1", slug: "template", name: "Template" },
      { id: "cat-2", slug: "ebook", name: "E-Book" },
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
    params?: { slug?: string };
    search?: Record<string, string>;
    children?: ReactNode;
  }) =>
    createElement(
      "a",
      {
        ...props,
        href:
          to.replace("$slug", params?.slug ?? "") +
          (search ? `?${new URLSearchParams(search)}` : ""),
      },
      children,
    ),
}));

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  infiniteQueryOptions: (options: unknown) => options,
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

vi.mock("@/lib/catalog.functions", () => ({
  listProducts: vi.fn(),
  listCatalogCategories: vi.fn(),
}));

vi.mock("@/components/page-shell", () => ({
  PageShell: ({ children, tone }: { children: ReactNode; tone?: string }) => {
    state.lastShellTone = tone ?? "default";
    return children;
  },
}));

import { Route as ProductIndexRoute } from "@/routes/produk.index";

const renderPage = () =>
  renderToStaticMarkup(
    createElement((ProductIndexRoute as { options: { component: ComponentType } }).options.component),
  );

const sampleProduct = {
  id: "prod-1",
  name: "Template Pitch Deck Dark",
  slug: "template-pitch-deck-dark",
  price: 120000,
  discount_price: 84000,
  thumbnail_url: "/api/public/catalog-image/products/deck.webp",
  store_name: "Studio Presisi",
  store_slug: "studio-presisi",
  is_official: true,
  sold_count: 14,
  store_rating: 4.9,
};

beforeEach(() => {
  state.search = {};
  state.pages = [{ items: [sampleProduct], error: null, total: 1 }];
  state.categories.error = null;
  state.hasNextPage = false;
  state.nextError = false;
  state.lastShellTone = null;
});

describe("/produk Dark Precision redesign", () => {
  it("uses precision PageShell tone, Astryx provider, hairline frames, and gallery cards", () => {
    const html = renderPage();
    expect(state.lastShellTone).toBe("precision");
    expect(html).toContain("ebry-home-astryx");
    expect(html).toContain("hp-frame");
    expect(html).toContain("hp-band");
    expect(html).toContain("hp-heading");
    expect(html).toContain("hp-select");
    expect(html).toContain("home-gallery-card");
    expect(html).toContain('href="/produk/template-pitch-deck-dark"');
    expect(html).toContain('href="/layanan"');
    expect(html).toContain('fetchPriority="high"');
    expect(html).toContain("1 produk ditampilkan");
    expect(html).not.toContain("—");
    expect(html).not.toContain("#111418");
  });

  it("renders semantic search landmark, accessible sort control, and mobile-safe input hints", () => {
    state.search = { q: "deck", kategori: "template" };
    const html = renderPage();
    expect(html).toContain("<search");
    expect(html).toContain('role="search"');
    expect(html).toContain('action="/produk"');
    expect(html).toContain('enterKeyHint="search"');
    expect(html).toContain('name="sort"');
    expect(html).toContain('id="produk-sort"');
    expect(html).toContain("Reset filter");
    expect(html).toContain("Hasil pencarian");
  });

  it("renders precision empty, store-filter, and error states without leaking DOM props", () => {
    state.search = { toko: "studio-presisi" };
    state.pages = [{ items: [], error: null, total: 0 }];
    const emptyHtml = renderPage();
    expect(emptyHtml).toContain("Filter toko:");
    expect(emptyHtml).toContain("studio-presisi");
    expect(emptyHtml).toContain("Hapus filter toko");
    expect(emptyHtml).toContain("Tidak ada produk yang cocok.");
    expect(emptyHtml).toContain("Reset semua filter");

    state.pages = [{ items: [], error: "Katalog gagal dimuat", total: 0 }];
    const errHtml = renderPage();
    expect(errHtml).toContain('role="alert"');
    expect(errHtml).toContain("Katalog gagal dimuat");
    expect(errHtml).toContain("Coba lagi");
    expect(errHtml).not.toContain("startContent");
  });
});
