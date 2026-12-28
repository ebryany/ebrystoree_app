import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadNataResolvedCatalog, matchSkusForGame } from "./digiflazz.server";
import type { LibraryRow } from "./library.functions";

export async function refreshNataWatches() {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("nata_library")
    .select("id,payload,checked_at")
    .eq("kind", "watch")
    .order("checked_at")
    .limit(100);
  if (error) throw new Error("WATCH_READ");
  const watches = data as Array<Pick<LibraryRow, "id" | "payload"> & { checked_at: string }>;
  if (!watches.length) return 0;
  const [catalog, games] = await Promise.all([
    loadNataResolvedCatalog(),
    db
      .from("nata_games")
      .select("*")
      .eq("is_active", true)
      .in("slug", [...new Set(watches.map((w) => w.payload.slug))]),
  ]);
  if (games.error || !catalog.items.length) throw new Error("WATCH_CATALOG");
  const byGame = new Map<string, ReturnType<typeof matchSkusForGame>>();
  for (const game of games.data) byGame.set(game.slug, matchSkusForGame(game, catalog.items));
  const checked_at = new Date().toISOString();
  const unchanged: string[] = [];
  for (const w of watches) {
    const sku = byGame.get(w.payload.slug)?.find((s) => s.buyer_sku_code === w.payload.sku);
    const ready = Boolean(
      catalog.serviceActive && !catalog.depositBlocked && sku?.availability === "ready",
    );
    const price = sku?.flash_sale?.promo_price_idr ?? sku?.selling_price_idr ?? w.payload.price;
    if (ready === w.payload.ready && price === w.payload.price) {
      unchanged.push(w.id);
      continue;
    }
    const res = await db
      .from("nata_library")
      .update({ payload: { ...w.payload, ready, price }, checked_at })
      .eq("id", w.id)
      .eq("kind", "watch")
      .eq("checked_at", w.checked_at);
    if (res.error) throw new Error("WATCH_UPDATE");
  }
  if (unchanged.length) {
    const res = await db
      .from("nata_library")
      .update({ checked_at })
      .eq("kind", "watch")
      .in("id", unchanged);
    if (res.error) throw new Error("WATCH_ROTATE");
  }
  return watches.length;
}
