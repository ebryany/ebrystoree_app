import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NataHomeCounterView } from "@/components/natagamestore/nata-home-counter-view";
import {
  matchesService,
  sortServices,
  startingPrice,
  validOffer,
} from "../natagamestore/home-discovery";
import type { NataGameItem, NataPromoDealItem } from "../natagamestore/types";

vi.mock("../natagamestore/home-href", () => ({ homeHref: (s: string) => s }));
vi.mock("../natagamestore/storefront.functions", () => ({ getNataDiscovery: vi.fn() }));
vi.mock("@/components/natagamestore/nata-shell", () => ({
  NataShell: ({ children }: { children: React.ReactNode }) => children,
  useNataShell: () => ({ lang: "id", recentOrders: [], member: null }),
}));
const game = {
  id: "1",
  slug: "free-fire",
  name: "Free Fire",
  publisher: "Garena",
  category: "game",
  min_price_idr: 9000,
  ready_sku_count: 1,
  is_active: true,
  is_popular: true,
} as NataGameItem;
const offline = {
  ...game,
  id: "2",
  slug: "mlbb",
  name: "Mobile Legends",
  ready_sku_count: 0,
  min_price_idr: 1,
};
const offer = {
  id: "sale",
  game_slug: game.slug,
  ends_at: "2030-01-01",
  quota_total: 4,
  quota_used: 1,
  promo_price_idr: 9000,
  original_price_idr: 10000,
} as NataPromoDealItem;
function render(items: NataGameItem[], ready = true) {
  const client = new QueryClient();
  client.setQueryData(["nata-home", "discovery"], {
    games: items,
    serviceActive: ready,
    depositBlocked: false,
    qrisReady: true,
    availableOfferIds: [],
    promoDeals: [offer],
    quickTopupGames: items.slice(0, 1).map((g) => ({
      ...g,
      skus: [
        {
          buyer_sku_code: "A+B",
          display_name: "Free Fire 50 Diamond",
          availability: "ready",
          selling_price_idr: 9000,
        },
      ],
    })),
  });
  const result = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <NataHomeCounterView />
    </QueryClientProvider>,
  );
  client.clear();
  return result;
}
describe("Nata homepage", () => {
  it("matches shorthand, operator names and product categories", () => {
    expect(matchesService(game, "FF")).toBe(true);
    expect(matchesService(game, "garena fire")).toBe(true);
    expect(matchesService(offline, "ff")).toBe(false);
    expect(matchesService({ ...game, category: "data" }, "kuota")).toBe(true);
    expect(matchesService(game, "???")).toBe(false);
  });
  it("keeps unavailable items last without altering the catalog", () => {
    const items = [offline, game, { ...game, min_price_idr: 5000 }];
    expect(sortServices(items, "price").map(startingPrice)).toEqual([5000, 9000, null]);
    expect(sortServices(items, "name")[0].name).toBe("Free Fire");
    expect(items[0]).toBe(offline);
  });
  it("rejects stale, sold out, hidden or undiscounted offers", () => {
    expect(validOffer(offer, [game], 0)).toBe(true);
    for (const change of [{ ends_at: null }, { quota_used: 4 }, { promo_price_idr: 10000 }]) {
      expect(validOffer({ ...offer, ...change }, [game], 0)).toBe(false);
    }
    expect(validOffer(offer, [game], Date.parse("2030-01-02"))).toBe(false);
    expect(validOffer(offer, [], 0)).toBe(false);
  });
  it("renders a real SKU URL, no disabled promotion, no duplicate heading", () => {
    const html = render([game, offline]);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("/topup/free-fire?sku=A%2BB");
    expect(html).toContain("9.000");
    expect(html).toContain("Belum ada promo");
    expect(html).toContain("Belum tersedia");
    expect(html).toContain("QRIS");
  });
  it("suppresses shortcuts for empty services and payment actions during a pause", () => {
    expect(render([])).not.toContain("/topup/");
    const html = render([game], false);
    expect(html).not.toContain("?sku=");
    expect(html).not.toContain("dengan QRIS");
  });
});
