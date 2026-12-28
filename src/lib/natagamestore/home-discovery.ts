import type { NataGameItem, NataPromoDealItem } from "./types";

export type HomeSort = "catalog" | "price" | "name";
const aliases: Record<string, string> = {
  "free-fire": "ff",
  mlbb: "ml mobile legends",
  "token-pln": "listrik meteran",
  "pubg-mobile": "pubg",
  "google-play": "gplay",
  "honor-of-kings": "hok",
  "magic-chess-gogo": "mcgg",
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export function matchesService(game: NataGameItem, search: string) {
  const text = normalize(
    [
      game.name,
      game.publisher,
      game.slug,
      game.category,
      aliases[game.slug],
      game.category === "data"
        ? "kuota internet"
        : game.category === "ewallet"
          ? "dompet digital e wallet"
          : "",
    ].join(" "),
  );
  const query = normalize(search);
  if (!query) return !search.trim();
  return query
    .split(" ")
    .every(
      (word) =>
        text.split(" ").some((t) => t.startsWith(word)) || text.replaceAll(" ", "").includes(word),
    );
}
export function startingPrice(game: NataGameItem) {
  return game.ready_sku_count && game.min_price_idr && game.min_price_idr > 0
    ? game.min_price_idr
    : null;
}
export function sortServices(items: NataGameItem[], sort: HomeSort) {
  if (sort === "catalog") return items;
  return [...items].sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name, "id")
      : (startingPrice(a) ?? Infinity) - (startingPrice(b) ?? Infinity),
  );
}
export function validOffer(deal: NataPromoDealItem, games: NataGameItem[], now: number) {
  return (
    !!deal.ends_at &&
    Date.parse(deal.ends_at) > now &&
    deal.quota_total > deal.quota_used &&
    deal.promo_price_idr > 0 &&
    deal.promo_price_idr < deal.original_price_idr &&
    games.some((g) => g.slug === deal.game_slug && g.is_active && !!g.ready_sku_count)
  );
}
