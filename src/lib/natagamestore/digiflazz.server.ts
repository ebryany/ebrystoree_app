/**
 * Dual-Mode Digiflazz Engine untuk NataGamestore.
 *
 * Mendukung 2 mode fleksibel yang bisa diganti kapan saja di Admin NataGamestore:
 * 1. `shared_ebrystore` (Default): memakai akun Digiflazz yang sudah terhubung di Ebrystore
 *    beserta katalog `digiflazz_private`, namun tetap menerapkan override harga, game mapping,
 *    flash sale, dan pembukuan laba tersendiri milik NataGamestore.
 * 2. `dedicated_nata`: memakai kredensial Digiflazz tersendiri milik teman (terenkripsi
 *    AES-256-GCM pada `nata_digiflazz_config`) & cache `nata_dedicated_catalog_cache`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptionReady } from "../crypto.server";
import { classifyDigiflazzRc } from "../digiflazz";
import { createDigiflazzClient, DigiflazzApiError } from "../digiflazz.server";
import { configuredDigiflazzClient } from "../digiflazz-runtime.server";
import { clearServerCache, getOrLoad } from "../server-cache.server";
import {
  classifySkuSubGroup,
  computeCustomSkuSellingPrice,
  computeSellingPrice,
  isDigiflazzSkuOutageSignal,
  isInternalInquiryDigiflazzSku,
  isWithinWibCutoffNow,
  parseNataCustomProfitStore,
  type NataCustomProfitStore,
  type NataGameItem,
  type NataProfitMode,
  type NataProfitRoundStep,
  type NataProfitSource,
  type NataPublicSku,
  type NataSkuAvailabilityReason,
} from "./types";

const NATA_DFZ_CACHE_NS = "nata-dfz";

export interface NataDigiflazzConfig {
  sourceMode: "shared_ebrystore" | "dedicated_nata";
  enabled: boolean;
  paused: boolean;
  mode: "sandbox" | "production";
  username: string | null;
  hasDevKey: boolean;
  hasProdKey: boolean;
  hasWebhookSecret: boolean;
  defaultMarginMode: "fixed" | "percent";
  defaultMarginValue: number;
  defaultRoundTo: 1 | 100 | 500 | 1000;
  costBufferPercent: number;
  enforceDepositGuard: boolean;
  depositAlertThresholdIdr: number;
  depositCriticalFloorIdr: number;
  enforcePriceSpikeGuard: boolean;
  priceSpikeThresholdPercent: number;
  minProfitIdr: number;
  maxAutoSkuCostIdr: number;
  enforceNonMultiGuard: boolean;
  autoSyncEnabled: boolean;
  autoRepriceOnSync: boolean;
  profitStore: NataCustomProfitStore;
  lastDepositIdr: number | null;
  lastDepositCheckedAt: string | null;
  lastCatalogSyncedAt: string | null;
}

export interface NataResolvedSku extends NataPublicSku {
  cost_idr: number;
  cost_known: boolean;
  base_catalog_price_idr: number;
  max_cost_idr: number;
  active: boolean;
  override_game_slug: string | null;
  profit_source: NataProfitSource;
  profit_mode: NataProfitMode;
  profit_value: number;
  profit_round_to: NataProfitRoundStep;
  estimated_profit_idr: number;
  estimated_margin_pct: number;
}

function sb() {
  return supabaseAdmin as any;
}

export function clearNataCatalogCache(): void {
  clearServerCache(NATA_DFZ_CACHE_NS);
}

export async function loadNataDigiflazzConfig(): Promise<NataDigiflazzConfig> {
  const { data } = await sb()
    .from("nata_digiflazz_config")
    .select("*")
    .eq("singleton", true)
    .maybeSingle();

  const row = (data ?? {}) as Record<string, any>;
  const roundRaw = Number(row.default_round_to ?? 100);
  const roundTo = ([1, 100, 500, 1000].includes(roundRaw) ? roundRaw : 100) as 1 | 100 | 500 | 1000;

  return {
    sourceMode: row.source_mode === "dedicated_nata" ? "dedicated_nata" : "shared_ebrystore",
    enabled: row.enabled !== false,
    paused: Boolean(row.paused),
    mode: row.mode === "sandbox" ? "sandbox" : "production",
    username: typeof row.username === "string" && row.username.trim() ? row.username.trim() : null,
    hasDevKey: Boolean(row.dev_key_enc),
    hasProdKey: Boolean(row.prod_key_enc),
    hasWebhookSecret: Boolean(row.webhook_secret_enc),
    defaultMarginMode: row.default_margin_mode === "fixed" ? "fixed" : "percent",
    defaultMarginValue: Number(row.default_margin_value ?? 4),
    defaultRoundTo: roundTo,
    costBufferPercent: Number(row.cost_buffer_percent ?? 2),
    enforceDepositGuard: row.enforce_deposit_guard !== false,
    depositAlertThresholdIdr: Number(row.deposit_alert_threshold_idr ?? 200_000),
    depositCriticalFloorIdr: Number(row.deposit_critical_floor_idr ?? 50_000),
    enforcePriceSpikeGuard: row.enforce_price_spike_guard !== false,
    priceSpikeThresholdPercent: Number(row.price_spike_threshold_percent ?? 15),
    minProfitIdr: Math.max(0, Number(row.min_profit_idr ?? 0)),
    maxAutoSkuCostIdr: Math.max(0, Number(row.max_auto_sku_cost_idr ?? 500_000)),
    enforceNonMultiGuard: row.enforce_non_multi_guard !== false,
    autoSyncEnabled: row.auto_sync_enabled !== false,
    autoRepriceOnSync: row.auto_reprice_on_sync !== false,
    profitStore: parseNataCustomProfitStore(row.tiered_margin_rules),
    lastDepositIdr: row.last_deposit_idr != null ? Number(row.last_deposit_idr) : null,
    lastDepositCheckedAt: typeof row.last_deposit_checked_at === "string" ? row.last_deposit_checked_at : null,
    lastCatalogSyncedAt: typeof row.last_catalog_synced_at === "string" ? row.last_catalog_synced_at : null,
  };
}

/** Simpan peta aturan keuntungan custom per SKU & per Brand ke `nata_digiflazz_config.tiered_margin_rules`. */
export async function saveNataProfitStore(store: NataCustomProfitStore): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await sb()
    .from("nata_digiflazz_config")
    .update({
      tiered_margin_rules: store,
      updated_at: new Date().toISOString(),
    })
    .eq("singleton", true);
  if (error) {
    return { ok: false, error: "Gagal menyimpan aturan keuntungan custom ke database." };
  }
  clearNataCatalogCache();
  return { ok: true };
}

/** Muat klien Digiflazz aktif untuk NataGamestore sesuai `source_mode`. */
export async function resolveNataDigiflazzClient(opts?: { allowWhileDisabled?: boolean }) {
  const cfg = await loadNataDigiflazzConfig();
  if (!opts?.allowWhileDisabled && (!cfg.enabled || cfg.paused)) return null;

  if (cfg.sourceMode === "shared_ebrystore") {
    const shared = await configuredDigiflazzClient({ allowWhileDisabled: opts?.allowWhileDisabled });
    if (!shared) return null;
    return {
      sourceMode: "shared_ebrystore" as const,
      client: shared.client,
      mode: shared.mode,
      depositIdr: shared.creds.last_deposit_idr != null ? Number(shared.creds.last_deposit_idr) : null,
      cfg,
    };
  }

  // Mode dedicated_nata
  if (!encryptionReady()) return null;
  const { data: raw } = await sb()
    .from("nata_digiflazz_config")
    .select("username, mode, dev_key_enc, prod_key_enc, last_deposit_idr")
    .eq("singleton", true)
    .maybeSingle();
  if (!raw?.username) return null;

  const useSandbox = raw.mode === "sandbox";
  const cipher = useSandbox ? raw.dev_key_enc : raw.prod_key_enc;
  if (!cipher || typeof cipher !== "string") return null;
  const plainKey = decryptSecret(cipher);
  if (!plainKey || /\s/.test(plainKey)) return null;

  return {
    sourceMode: "dedicated_nata" as const,
    client: createDigiflazzClient({
      username: String(raw.username).trim(),
      apiKey: plainKey,
      mode: useSandbox ? "sandbox" : "production",
    }),
    mode: useSandbox ? ("sandbox" as const) : ("production" as const),
    depositIdr: raw.last_deposit_idr != null ? Number(raw.last_deposit_idr) : null,
    cfg,
  };
}

/**
 * Muat seluruh katalog SKU ter-resolusi (dengan harga jual NataGamestore,
 * aturan keuntungan custom per SKU/Brand yang tetap terjaga saat sinkronisasi Digiflazz,
 * flash sale aktif, cut-off WIB, dan alasan ketersediaan jujur).
 */
export async function loadNataResolvedCatalog(opts?: { includeInactive?: boolean }): Promise<{
  serviceActive: boolean;
  depositBlocked: boolean;
  depositIdr: number | null;
  sourceMode: "shared_ebrystore" | "dedicated_nata";
  items: NataResolvedSku[];
}> {
  const includeInactive = Boolean(opts?.includeInactive);
  const loader = async () => {
    const outageCutoffIso = new Date(Date.now() - 30 * 60_000).toISOString();
    const [cfg, overridesRes, flashRes, recentLogsRes] = await Promise.all([
      loadNataDigiflazzConfig(),
      sb().from("nata_sku_overrides").select("*"),
      sb()
        .from("nata_flash_sales")
        .select("*")
        .eq("is_active", true)
        .lte("starts_at", new Date().toISOString())
        .gte("ends_at", new Date().toISOString()),
      sb()
        .from("nata_supplier_logs")
        .select("buyer_sku_code, provider_rc, provider_status, provider_message, created_at")
        .gte("created_at", outageCutoffIso)
        .order("created_at", { ascending: false })
        .limit(200)
        .then((r: any) => r, () => ({ data: [] })),
    ]);

    // Auto-Quarantine per-SKU (TTL 30 menit): bila respons terbaru Digiflazz untuk SKU adalah Gangguan
    // (mis. RC 43 / RC 55 / RC 60 / RC 66 / RC 68), langsung tandai `outage` walau price-list belum ikut update.
    // Otomatis pulih segera bila ada transaksi sukses RC 00 lebih baru untuk SKU tersebut.
    const latestSignalBySku = new Map<
      string,
      { isOutage: boolean; reason: string; at: string }
    >();
    for (const lg of recentLogsRes?.data ?? []) {
      const code = String(lg.buyer_sku_code ?? "").trim();
      if (!code || latestSignalBySku.has(code)) continue;
      const rc = String(lg.provider_rc ?? "").trim();
      const statusStr = String(lg.provider_status ?? "").trim().toLowerCase();
      const msg = String(lg.provider_message ?? "").trim();
      if (rc === "00" || statusStr === "sukses") {
        latestSignalBySku.set(code, { isOutage: false, reason: "", at: String(lg.created_at ?? "") });
      } else if (isDigiflazzSkuOutageSignal(rc, msg)) {
        latestSignalBySku.set(code, {
          isOutage: true,
          reason: "Produk sedang gangguan dari server penyedia.",
          at: String(lg.created_at ?? ""),
        });
      }
    }

    const overrideMap = new Map<string, any>();
    for (const row of overridesRes.data ?? []) {
      overrideMap.set(String(row.buyer_sku_code), row);
    }

    const flashMap = new Map<string, any>();
    for (const fs of flashRes.data ?? []) {
      if (Number(fs.quota_used) < Number(fs.quota_total)) {
        flashMap.set(String(fs.buyer_sku_code), fs);
      }
    }

    let rawRows: Array<{
      buyer_sku_code: string;
      display_name: string;
      brand: string;
      category: string;
      type: string;
      cost_idr: number;
      base_selling_idr: number;
      base_max_cost_idr: number;
      provider_ready: boolean;
      in_cutoff: boolean;
      start_cut_off: string;
      end_cut_off: string;
      multi: boolean;
      description: string;
      sort_order: number;
    }> = [];

    let serviceActive = cfg.enabled && !cfg.paused;
    let depositIdr: number | null = cfg.lastDepositIdr;

    const mapCachedRows = (dedRows: any[]) =>
      dedRows.map((it: any) => {
        const cost = Number(it.price_idr ?? 0);
        const sell = computeSellingPrice(
          cost,
          cfg.defaultMarginMode,
          cfg.defaultMarginValue,
          cfg.defaultRoundTo,
        );
        const maxCost = Math.ceil(cost * (1 + cfg.costBufferPercent / 100));
        const inCut = isWithinWibCutoffNow(String(it.start_cut_off ?? ""), String(it.end_cut_off ?? ""));
        const ready =
          Boolean(it.buyer_product_status) &&
          Boolean(it.seller_product_status) &&
          (Boolean(it.unlimited_stock) || Number(it.stock ?? 0) > 0) &&
          cost > 0;

        return {
          buyer_sku_code: String(it.buyer_sku_code),
          display_name: String(it.product_name),
          brand: String(it.brand),
          category: String(it.category),
          type: String(it.type ?? "Umum"),
          cost_idr: cost,
          base_selling_idr: sell,
          base_max_cost_idr: maxCost,
          provider_ready: ready,
          in_cutoff: inCut,
          start_cut_off: String(it.start_cut_off ?? ""),
          end_cut_off: String(it.end_cut_off ?? ""),
          multi: it.multi !== false,
          description: String(it.description ?? ""),
          sort_order: 100,
        };
      });

    if (cfg.sourceMode === "shared_ebrystore") {
      // Katalog NataGamestore mandiri: utamakan cache katalog Digiflazz milik NataGamestore sendiri
      // (`nata_dedicated_catalog_cache`) agar seluruh produk (termasuk E-Money/E-Wallet), aktivasi SKU,
      // dan margin dikelola 100% dari Admin NataGamestore tanpa bergantung kurasi Admin Ebrystore.
      const [dedRes, credRes] = await Promise.all([
        sb()
          .from("nata_dedicated_catalog_cache")
          .select("*")
          .order("category", { ascending: true })
          .order("brand", { ascending: true })
          .order("price_idr", { ascending: true }),
        sb().rpc("digiflazz_read_credentials"),
      ]);
      const creds = credRes?.data as {
        enabled?: boolean;
        paused?: boolean;
        last_deposit_idr?: number | string | null;
      } | null;

      if (creds && creds.last_deposit_idr != null) {
        depositIdr = Number(creds.last_deposit_idr);
      }
      const dedRows = Array.isArray(dedRes?.data) ? dedRes.data : [];

      if (dedRows.length > 0) {
        serviceActive = Boolean(serviceActive && creds?.enabled && !creds?.paused);
        rawRows = mapCachedRows(dedRows);
      } else {
        // Fallback aman sebelum sinkronisasi katalog pertama mengisi `nata_dedicated_catalog_cache`
        const pubRes = await sb().rpc("digiflazz_public_catalog");
        const pubData = pubRes?.data as { service_active?: boolean; items?: any[] } | null;
        serviceActive = Boolean(serviceActive && (pubData?.service_active ?? (creds?.enabled && !creds?.paused)));

        const pubItems = Array.isArray(pubData?.items) ? pubData.items : [];
        rawRows = pubItems.map((it: any) => {
          const sell = Number.parseInt(String(it.selling_price_idr ?? "0"), 10) || 0;
          return {
            buyer_sku_code: String(it.buyer_sku_code ?? ""),
            display_name: String(it.display_name ?? it.buyer_sku_code ?? ""),
            brand: String(it.brand ?? ""),
            category: String(it.category ?? ""),
            type: String(it.type ?? "Umum"),
            cost_idr: 0,
            base_selling_idr: sell,
            base_max_cost_idr: sell,
            provider_ready: Boolean(it.provider_ready),
            in_cutoff: Boolean(it.in_cutoff),
            start_cut_off: String(it.start_cut_off ?? ""),
            end_cut_off: String(it.end_cut_off ?? ""),
            multi: it.multi !== false,
            description: String(it.description ?? ""),
            sort_order: Number(it.sort_order ?? 100),
          };
        });
      }
    } else {
      // Mode dedicated_nata: baca langsung dari `nata_dedicated_catalog_cache`
      const { data: dedRows } = await sb()
        .from("nata_dedicated_catalog_cache")
        .select("*")
        .order("category", { ascending: true })
        .order("brand", { ascending: true })
        .order("price_idr", { ascending: true });

      rawRows = mapCachedRows(dedRows ?? []);
    }

    const depositBlocked =
      cfg.enforceDepositGuard &&
      depositIdr !== null &&
      depositIdr < cfg.depositCriticalFloorIdr;

    const items: NataResolvedSku[] = [];
    const { skuRules, brandRules } = cfg.profitStore;

    for (const row of rawRows) {
      const ov = overrideMap.get(row.buyer_sku_code);
      const isRowActive = !(ov && ov.active === false);
      if (!includeInactive && !isRowActive) continue;

      const displayName = (ov?.display_name?.trim() || row.display_name).trim();
      // Sembunyikan SKU inquiry internal Digiflazz (Cek Nama PLN/DANA/GoPay, Cek Status Voucher) dari etalase
      if (isInternalInquiryDigiflazzSku(displayName, row.buyer_sku_code)) {
        continue;
      }
      const costKnown = row.cost_idr > 0;
      const baseRef = costKnown ? row.cost_idr : row.base_selling_idr;
      const brandKey = row.brand.trim().toUpperCase();
      const skuRule = skuRules[row.buyer_sku_code];
      const brandRule = brandRules[brandKey];

      let sellingPrice = row.base_selling_idr;
      let profitSource: NataProfitSource = "global_default";
      let profitMode: NataProfitMode = "default";
      let profitValue = 0;
      let profitRoundTo: NataProfitRoundStep = cfg.defaultRoundTo;

      if (skuRule) {
        sellingPrice = computeCustomSkuSellingPrice(
          baseRef,
          skuRule.mode,
          skuRule.value,
          skuRule.roundTo,
          row.base_selling_idr,
        );
        profitSource = "sku_custom";
        profitMode = skuRule.mode;
        profitValue = skuRule.value;
        profitRoundTo = skuRule.roundTo;
      } else if (brandRule) {
        sellingPrice = computeCustomSkuSellingPrice(
          baseRef,
          brandRule.mode,
          brandRule.value,
          brandRule.roundTo,
          row.base_selling_idr,
        );
        profitSource = "brand_custom";
        profitMode = brandRule.mode;
        profitValue = brandRule.value;
        profitRoundTo = brandRule.roundTo;
      } else if (ov?.selling_price_idr && Number(ov.selling_price_idr) > 0) {
        sellingPrice = Number(ov.selling_price_idr);
        profitSource = "override_legacy";
        profitMode = "manual";
        profitValue = sellingPrice;
        profitRoundTo = 1;
      }

      if (sellingPrice <= 0) continue;

      const estimatedProfitIdr = sellingPrice - baseRef;
      const estimatedMarginPct =
        baseRef > 0 ? Number(((estimatedProfitIdr / baseRef) * 100).toFixed(2)) : 0;

      const strikePrice =
        ov?.strike_price_idr && Number(ov.strike_price_idr) > sellingPrice
          ? Number(ov.strike_price_idr)
          : null;

      const fs = flashMap.get(row.buyer_sku_code);
      const flashSale = fs
        ? {
            id: String(fs.id),
            promo_price_idr: Number(fs.promo_price_idr),
            original_price_idr: Number(fs.original_price_idr || sellingPrice),
            remaining: Math.max(0, Number(fs.quota_total) - Number(fs.quota_used)),
            ends_at: String(fs.ends_at),
          }
        : null;

      const liveOutage = latestSignalBySku.get(row.buyer_sku_code);
      let availability: NataSkuAvailabilityReason = "ready";
      let availabilityNote: string | null = null;
      if (row.in_cutoff) {
        availability = "cutoff";
        availabilityNote =
          row.start_cut_off && row.end_cut_off
            ? `Jam cut-off harian ${row.start_cut_off}-${row.end_cut_off} WIB.`
            : "Produk sedang dalam jam cut-off harian.";
      } else if (depositBlocked) {
        availability = "low_deposit";
        availabilityNote = "Stok saldo server sedang diisi ulang rutin.";
      } else if (liveOutage?.isOutage) {
        availability = "outage";
        availabilityNote = liveOutage.reason;
      } else if (!row.provider_ready) {
        availability = "unavailable";
        availabilityNote = "Produk sedang gangguan atau stok kosong di penyedia.";
      }

      items.push({
        buyer_sku_code: row.buyer_sku_code,
        display_name: displayName,
        brand: row.brand,
        category: row.category,
        type: row.type,
        sub_group:
          ov?.sub_group?.trim() || classifySkuSubGroup(displayName, row.type, row.category),
        selling_price_idr: sellingPrice,
        strike_price_idr: strikePrice,
        badge_text: typeof ov?.badge_text === "string" && ov.badge_text.trim() ? ov.badge_text.trim() : null,
        availability,
        availability_note: availabilityNote,
        start_cut_off: row.start_cut_off,
        end_cut_off: row.end_cut_off,
        multi: row.multi,
        description: row.description,
        sort_order: ov?.sort_order != null ? Number(ov.sort_order) : row.sort_order,
        flash_sale: flashSale,
        cost_idr: row.cost_idr,
        cost_known: costKnown,
        base_catalog_price_idr: row.base_selling_idr,
        max_cost_idr: ov?.max_cost_idr ? Number(ov.max_cost_idr) : row.base_max_cost_idr,
        active: isRowActive,
        override_game_slug: typeof ov?.game_slug === "string" && ov.game_slug.trim() ? ov.game_slug.trim() : null,
        profit_source: profitSource,
        profit_mode: profitMode,
        profit_value: profitValue,
        profit_round_to: profitRoundTo,
        estimated_profit_idr: estimatedProfitIdr,
        estimated_margin_pct: estimatedMarginPct,
      });
    }

    items.sort((a, b) => a.sort_order - b.sort_order || a.selling_price_idr - b.selling_price_idr);

    return {
      serviceActive,
      depositBlocked,
      depositIdr,
      sourceMode: cfg.sourceMode,
      items,
    };
  };

  if (process.env.VITEST) return loader();
  return getOrLoad(
    NATA_DFZ_CACHE_NS,
    includeInactive ? "resolved-catalog-all" : "resolved-catalog",
    25_000,
    loader,
  );
}

/** Cocokkan SKU Digiflazz ke kartu Game / Layanan NataGamestore (termasuk 12 tile brand PPOB individual). */
export function matchSkusForGame(game: NataGameItem, allSkus: NataResolvedSku[]): NataResolvedSku[] {
  const brandSet = new Set(game.digiflazz_brands.map((b) => b.trim().toLowerCase()).filter(Boolean));
  const catSet = new Set(game.digiflazz_categories.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const wantsData = Array.from(catSet).some((c) => c.includes("data") || c.includes("internet"));

  return allSkus.filter((sku) => {
    if (sku.override_game_slug) {
      return sku.override_game_slug === game.slug;
    }
    const skuBrand = sku.brand.trim().toLowerCase();
    const skuCat = sku.category.trim().toLowerCase();

    const brandMatch =
      brandSet.size > 0 &&
      (brandSet.has(skuBrand) || Array.from(brandSet).some((b) => skuBrand.includes(b)));
    const catMatch =
      catSet.size === 0 ||
      catSet.has(skuCat) ||
      Array.from(catSet).some((c) => skuCat.includes(c));

    if (game.category === "pulsa") {
      const isPulsaOrData =
        skuCat.includes("pulsa") ||
        (wantsData && (skuCat.includes("data") || skuCat.includes("internet")));
      if (brandSet.size > 0) return brandMatch && isPulsaOrData;
      return isPulsaOrData;
    }
    if (game.category === "data") {
      const isData = skuCat.includes("data") || skuCat.includes("internet");
      return brandSet.size > 0 ? brandMatch && isData : isData;
    }
    if (game.category === "pln") {
      return skuCat.includes("pln") || skuBrand === "pln";
    }
    if (game.category === "ewallet") {
      const isWalletCat =
        skuCat.includes("e-money") || skuCat.includes("emoney") || skuCat.includes("wallet");
      if (brandSet.size > 0) return brandMatch;
      return isWalletCat;
    }

    return brandMatch && catMatch;
  });
}

/**
 * Kreditkan bonus Nata Poin ke member saat transaksi sukses (strict at-most-once via CAS pada admin_note).
 * Mencegah double-award bila webhook, polling browser, dan cron reconcile berjalan bersamaan.
 */
async function awardNataMemberOrderPoints(orderId: string, memberId: string | null | undefined, netRevenueIdr: number) {
  if (!memberId) return;
  const bonusPoints = Math.max(10, Math.floor(Math.max(0, netRevenueIdr) / 100));
  if (bonusPoints <= 0) return;
  try {
    const { data: ord } = await sb()
      .from("nata_orders")
      .select("id, fulfillment_status, admin_note")
      .eq("id", orderId)
      .maybeSingle();
    if (!ord || ord.fulfillment_status !== "succeeded") return;
    const prevNote = typeof ord.admin_note === "string" ? ord.admin_note : null;
    if (prevNote && prevNote.includes("poin_awarded:")) return;

    const marker = `poin_awarded:${bonusPoints}`;
    const nextNote = prevNote ? `${prevNote} | ${marker}` : marker;

    // Compare-and-swap (CAS) agar hanya 1 worker yang berhasil mengklaim hak pemberian poin
    let casQuery = sb()
      .from("nata_orders")
      .update({ admin_note: nextNote, updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .eq("fulfillment_status", "succeeded");
    casQuery = prevNote === null ? casQuery.is("admin_note", null) : casQuery.eq("admin_note", prevNote);
    const { data: claimed } = await casQuery.select("id").maybeSingle();
    if (!claimed) return;

    const { data: mem } = await sb()
      .from("nata_members")
      .select("id, points")
      .eq("id", memberId)
      .maybeSingle();
    if (!mem) return;
    await sb()
      .from("nata_members")
      .update({
        points: Number(mem.points ?? 0) + bonusPoints,
        updated_at: new Date().toISOString(),
      })
      .eq("id", memberId);
  } catch {
    // Abaikan kegagalan non-kritis pemberian poin agar tidak mengganggu pengiriman item
  }
}

/** Dispatch atomik pesanan NataGamestore yang sudah lunas ke Digiflazz (anti double-dispatch & anti-boncos). */
export async function dispatchNataOrderToDigiflazz(orderId: string): Promise<{
  ok: boolean;
  status: string;
  sn?: string | null;
  message?: string;
}> {
  const [conn, cfg, preOrderRes] = await Promise.all([
    resolveNataDigiflazzClient(),
    loadNataDigiflazzConfig(),
    sb()
      .from("nata_orders")
      .select("id, payment_status, fulfillment_status, buyer_sku_code, base_price_idr, discount_idr, max_cost_idr")
      .eq("id", orderId)
      .maybeSingle(),
  ]);
  if (!conn) {
    return { ok: false, status: "provider_unavailable", message: "Koneksi Digiflazz belum aktif." };
  }

  const preOrd = preOrderRes?.data;
  if (preOrd && preOrd.payment_status === "paid" && preOrd.fulfillment_status === "queued") {
    const netRevenuePre = Math.max(0, Number(preOrd.base_price_idr ?? 0) - Number(preOrd.discount_idr ?? 0));
    const expectedCostPre = Math.max(0, Number(preOrd.max_cost_idr ?? 0));

    // Guard 1: Anti-order tanpa saldo deposit Digiflazz (dedicated mode)
    if (
      cfg.enforceDepositGuard &&
      cfg.sourceMode === "dedicated_nata" &&
      cfg.lastDepositIdr !== null &&
      cfg.lastDepositIdr - expectedCostPre < cfg.depositCriticalFloorIdr
    ) {
      await sb()
        .from("nata_orders")
        .update({
          fulfillment_status: "review",
          provider_message: "Saldo deposit Digiflazz di bawah batas aman. Perlu pengecekan admin.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", orderId)
        .eq("fulfillment_status", "queued");
      return {
        ok: false,
        status: "review",
        message: "Saldo deposit Digiflazz di bawah batas aman.",
      };
    }

    // Guard 2: Anti-boncos (pastikan margin minimum `min_profit_idr` tetap terjaga sebelum tembak supplier)
    if (cfg.minProfitIdr > 0 && expectedCostPre > 0 && netRevenuePre - expectedCostPre < cfg.minProfitIdr) {
      await sb()
        .from("nata_orders")
        .update({
          fulfillment_status: "review",
          provider_message: "Ditahan otomatis oleh pengaman anti-boncos (laba di bawah batas minimum).",
          updated_at: new Date().toISOString(),
        })
        .eq("id", orderId)
        .eq("fulfillment_status", "queued");
      return {
        ok: false,
        status: "review",
        message: "Pesanan ditahan oleh pengaman anti-boncos untuk peninjauan admin.",
      };
    }
  }

  const { data: claim, error: claimErr } = await sb().rpc("nata_claim_order_for_dispatch", {
    _order_id: orderId,
  });

  if (claimErr || !claim?.claimed) {
    return {
      ok: false,
      status: String(claim?.reason ?? "NOT_CLAIMED"),
    };
  }

  const refId = String(claim.digiflazz_ref_id);
  const skuCode = String(claim.buyer_sku_code);
  const customerNo = String(claim.target_combined);
  const rawMaxCost = Number(claim.max_cost_idr ?? 0);
  const netRevCap = preOrd
    ? Math.max(0, Number(preOrd.base_price_idr ?? 0) - Number(preOrd.discount_idr ?? 0) - cfg.minProfitIdr)
    : 0;
  const maxCost =
    rawMaxCost > 0 && netRevCap > 0
      ? Math.min(rawMaxCost, netRevCap)
      : rawMaxCost > 0
        ? rawMaxCost
        : netRevCap > 0
          ? netRevCap
          : 0;

  try {
    const res = await conn.client.createPrepaidTransaction({
      buyerSkuCode: skuCode,
      customerNo,
      refId,
      maxPrice: maxCost > 0 ? maxCost : undefined,
      testing: conn.mode === "sandbox",
    });

    const outcome = classifyDigiflazzRc(res.rc, res.status);
    const actualCost = typeof res.price === "number" && res.price > 0 ? Math.round(res.price) : null;
    const sn = typeof res.sn === "string" && res.sn.trim() ? res.sn.trim() : null;

    const { data: ord } = await sb()
      .from("nata_orders")
      .select("id, member_id, invoice_number, game_name, product_name, target_combined, guest_whatsapp, guest_email, payable_amount_idr, base_price_idr, discount_idr")
      .eq("id", orderId)
      .maybeSingle();

    const netRevenue = Math.max(0, Number(ord?.base_price_idr ?? 0) - Number(ord?.discount_idr ?? 0));
    const profit = actualCost !== null ? netRevenue - actualCost : null;

    const nextFulfillment =
      outcome === "success"
        ? "succeeded"
        : outcome === "pending"
          ? "pending"
          : outcome === "permanent_fail"
            ? "failed"
            : "review";

    const { data: saved, error: saveError } = await sb()
      .from("nata_orders")
      .update({
        fulfillment_status: nextFulfillment,
        provider_status: res.status ?? null,
        provider_rc: res.rc ?? null,
        provider_sn: sn,
        provider_message: typeof res.message === "string" ? res.message.slice(0, 240) : null,
        ...(actualCost !== null ? { actual_cost_idr: actualCost } : {}),
        ...(profit !== null && nextFulfillment === "succeeded" ? { profit_idr: profit } : {}),
        ...(nextFulfillment === "succeeded" ? { completed_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .eq("digiflazz_ref_id", refId)
      .in("fulfillment_status", ["dispatching", "pending", "review"])
      .select("fulfillment_status")
      .maybeSingle();
    if (saveError) throw new Error("NATA_DISPATCH_SAVE_FAILED");
    if (!saved) return { ok: false, status: "STALE_DISPATCH" };

    // Catat log respons Digiflazz (best-effort) + aktifkan auto-quarantine SKU jika terdeteksi gangguan
    try {
      await sb().from("nata_supplier_logs").insert({
        log_kind: "dispatch",
        ref_id: refId,
        buyer_sku_code: skuCode,
        customer_no_masked: customerNo.length > 6 ? `${customerNo.slice(0, 3)}****${customerNo.slice(-3)}` : "***",
        provider_rc: String(res.rc ?? ""),
        provider_status: String(res.status ?? ""),
        provider_message: typeof res.message === "string" ? res.message.slice(0, 240) : "",
      });
    } catch {
      // Abaikan bila tabel log tidak tersedia
    }
    if (isDigiflazzSkuOutageSignal(res.rc, res.message) || nextFulfillment === "succeeded") {
      clearNataCatalogCache();
    }

    // Auto-refund penuh ke Saldo Member secara atomik & idempoten bila transaksi provider gagal permanen
    let finalFulfillment = String(saved.fulfillment_status);
    if (finalFulfillment === "failed") {
      try {
        const { data: refRes } = await sb().rpc("nata_refund_order_to_member_balance", {
          _order_id: orderId,
          _reason: typeof res.message === "string" && res.message.trim()
            ? `Gagal provider (${res.message.slice(0, 120)})`
            : "Transaksi gagal dari server provider",
        });
        if (refRes?.ok) {
          finalFulfillment = "refunded";
        }
      } catch {
        // Biarkan status failed agar admin dapat meninjau di antrean
      }
    }

    if (nextFulfillment === "succeeded" && ord?.member_id) {
      await awardNataMemberOrderPoints(orderId, String(ord.member_id), netRevenue);
    }

    // Kirim notifikasi WA & Email otomatis (non-blocking) bila order selesai / gagal / refund
    if (ord && (finalFulfillment === "succeeded" || finalFulfillment === "failed" || finalFulfillment === "refunded")) {
      const { dispatchNataOrderEventNotifications } = await import("./whatsapp.server");
      const evtKey =
        finalFulfillment === "succeeded"
          ? "order_completed"
          : finalFulfillment === "refunded"
            ? "refund_completed"
            : "order_failed";
      void dispatchNataOrderEventNotifications({
        eventKey: evtKey,
        order: { ...ord, provider_sn: sn },
      });
    }

    return { ok: true, status: finalFulfillment, sn, message: res.message };
  } catch (err) {
    console.error("[nata-digiflazz] dispatch error:", err instanceof Error ? err.message : err);
    // Error jaringan / timeout -> tandai pending agar rekonsiliasi mengecek ulang dengan ref_id yang sama
    await sb()
      .from("nata_orders")
      .update({
        fulfillment_status: "pending",
        provider_message: "Menunggu konfirmasi server penyedia. Status diperbarui otomatis.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .eq("digiflazz_ref_id", refId)
      .eq("fulfillment_status", "dispatching");
    return { ok: false, status: "pending", message: "Menunggu konfirmasi server provider." };
  }
}

/** Cek ulang status pesanan NataGamestore yang masih `pending` di Digiflazz (idempoten + hard-guard < 85 hari + cooldown 60 dtk). */
export async function pollNataPendingDigiflazzOrder(
  orderId: string,
  opts?: { bypassCooldown?: boolean },
): Promise<{ checked: boolean; status?: string; message?: string }> {
  const { data: ord } = await sb()
    .from("nata_orders")
    .select(
      "id, member_id, invoice_number, game_name, product_name, guest_whatsapp, guest_email, payable_amount_idr, payment_status, fulfillment_status, digiflazz_ref_id, buyer_sku_code, target_combined, base_price_idr, discount_idr, max_cost_idr, dispatched_at, created_at, updated_at",
    )
    .eq("id", orderId)
    .maybeSingle();

  if (!ord || ord.payment_status !== "paid") return { checked: false };
  if (ord.fulfillment_status === "queued") {
    const res = await dispatchNataOrderToDigiflazz(orderId);
    return { checked: true, status: res.status, message: res.message };
  }
  if (!["pending", "review", "dispatching"].includes(String(ord.fulfillment_status)) || !ord.digiflazz_ref_id) {
    return { checked: false };
  }

  // Cooldown resmi >= 60 detik antar poll status Digiflazz agar bebas rate-limit rc:86 (kecuali manual admin)
  if (!opts?.bypassCooldown) {
    const lastMs = Date.parse(String(ord.updated_at ?? ""));
    if (Number.isFinite(lastMs) && Date.now() - lastMs < 60_000) return { checked: false };
  }

  const conn = await resolveNataDigiflazzClient();
  if (!conn) return { checked: false, message: "Koneksi Digiflazz belum aktif." };

  const maxCost = Number(ord.max_cost_idr ?? 0);
  try {
    // Wajib lewat checkPrepaidStatus (hard-guard < 85 hari agar ref_id lama tidak pernah jadi transaksi baru)
    const res = await conn.client.checkPrepaidStatus({
      buyerSkuCode: String(ord.buyer_sku_code),
      customerNo: String(ord.target_combined),
      refId: String(ord.digiflazz_ref_id),
      dispatchedAt: String(ord.dispatched_at ?? ord.created_at),
      maxPrice: maxCost > 0 ? maxCost : undefined,
      testing: conn.mode === "sandbox",
    });

    const outcome = classifyDigiflazzRc(res.rc, res.status);
    const actualCost = typeof res.price === "number" && res.price > 0 ? Math.round(res.price) : null;
    const sn = typeof res.sn === "string" && res.sn.trim() ? res.sn.trim() : null;
    const netRevenue = Math.max(0, Number(ord.base_price_idr ?? 0) - Number(ord.discount_idr ?? 0));
    const profit = actualCost !== null ? netRevenue - actualCost : null;

    const nextFulfillment =
      outcome === "success"
        ? "succeeded"
        : outcome === "pending"
          ? "pending"
          : outcome === "permanent_fail"
            ? "failed"
            : "review";

    const { data: saved } = await sb()
      .from("nata_orders")
      .update({
        fulfillment_status: nextFulfillment,
        provider_status: res.status ?? null,
        provider_rc: res.rc ?? null,
        ...(sn ? { provider_sn: sn } : {}),
        provider_message: typeof res.message === "string" ? res.message.slice(0, 240) : null,
        ...(actualCost !== null ? { actual_cost_idr: actualCost } : {}),
        ...(profit !== null && nextFulfillment === "succeeded" ? { profit_idr: profit } : {}),
        ...(nextFulfillment === "succeeded" ? { completed_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId)
      .eq("digiflazz_ref_id", ord.digiflazz_ref_id)
      .in("fulfillment_status", ["dispatching", "pending", "review"])
      .select("fulfillment_status")
      .maybeSingle();
    if (!saved) return { checked: false };

    // Catat sinyal gangguan/pemulihan dari polling status agar SKU otomatis dikarantina atau pulih
    if (isDigiflazzSkuOutageSignal(res.rc, res.message) || nextFulfillment === "succeeded") {
      try {
        const custNo = String(ord.target_combined ?? "");
        await sb().from("nata_supplier_logs").insert({
          log_kind: "poll",
          ref_id: String(ord.digiflazz_ref_id),
          buyer_sku_code: String(ord.buyer_sku_code),
          customer_no_masked: custNo.length > 6 ? `${custNo.slice(0, 3)}****${custNo.slice(-3)}` : "***",
          provider_rc: String(res.rc ?? ""),
          provider_status: String(res.status ?? ""),
          provider_message: typeof res.message === "string" ? res.message.slice(0, 240) : "",
        });
      } catch {
        // Best-effort log
      }
      clearNataCatalogCache();
    }

    let finalStatus = String(saved.fulfillment_status);
    if (finalStatus === "failed") {
      try {
        const { data: refRes } = await sb().rpc("nata_refund_order_to_member_balance", {
          _order_id: orderId,
          _reason: typeof res.message === "string" && res.message.trim()
            ? `Gagal provider (${res.message.slice(0, 120)})`
            : "Transaksi gagal dari server provider",
        });
        if (refRes?.ok) finalStatus = "refunded";
      } catch {
        // Tetap aman: admin dapat meninjau di antrean gagal
      }
    }

    if (nextFulfillment === "succeeded" && ord.member_id) {
      await awardNataMemberOrderPoints(orderId, String(ord.member_id), netRevenue);
    }

    if (finalStatus === "succeeded" || finalStatus === "failed" || finalStatus === "refunded") {
      const { dispatchNataOrderEventNotifications } = await import("./whatsapp.server");
      void dispatchNataOrderEventNotifications({
        eventKey:
          finalStatus === "succeeded"
            ? "order_completed"
            : finalStatus === "refunded"
              ? "refund_completed"
              : "order_failed",
        order: { ...ord, provider_sn: sn },
      });
    }

    return { checked: true, status: finalStatus, message: typeof res.message === "string" ? res.message : undefined };
  } catch (err) {
    if (err instanceof DigiflazzApiError && err.code === "age_85d_guard") {
      await sb()
        .from("nata_orders")
        .update({
          fulfillment_status: "review",
          provider_message: "Cek status otomatis dihentikan (melewati batas aman 85 hari Digiflazz). Verifikasi manual.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", orderId)
        .in("fulfillment_status", ["pending", "dispatching"]);
      return { checked: true, status: "review", message: "Melewati batas aman 85 hari Digiflazz." };
    }
    return { checked: true, status: "pending", message: "Belum mendapat respons baru dari Digiflazz." };
  }
}

/**
 * Terapkan pembaruan status real-time dari Webhook Digiflazz terverifikasi HMAC untuk order `NATA-*`.
 * Idempoten: tidak pernah menimpa order yang sudah `succeeded` atau `refunded`.
 */
export async function applyNataDigiflazzWebhookUpdate(tx: {
  ref_id: string;
  buyer_sku_code?: string | null;
  customer_no?: string | null;
  status?: string | null;
  rc?: string | null;
  message?: string | null;
  sn?: string | null;
  price?: number | null;
}): Promise<{ matched: boolean; state?: string; transitionedToSucceeded?: boolean }> {
  const refId = String(tx.ref_id ?? "").trim();
  if (!refId || !refId.startsWith("NATA-")) {
    return { matched: false };
  }

  const { data: ord } = await sb()
    .from("nata_orders")
    .select(
      "id, member_id, invoice_number, game_name, product_name, guest_whatsapp, guest_email, payable_amount_idr, payment_status, fulfillment_status, digiflazz_ref_id, buyer_sku_code, target_combined, base_price_idr, discount_idr",
    )
    .eq("digiflazz_ref_id", refId)
    .maybeSingle();

  if (!ord || ord.payment_status !== "paid") {
    return { matched: false };
  }

  // Jangan timpa status final (`succeeded` / `refunded`)
  if (ord.fulfillment_status === "succeeded" || ord.fulfillment_status === "refunded") {
    return { matched: true, state: String(ord.fulfillment_status), transitionedToSucceeded: false };
  }

  const outcome = classifyDigiflazzRc(tx.rc ?? "", tx.status ?? "");
  const actualCost = typeof tx.price === "number" && tx.price > 0 ? Math.round(tx.price) : null;
  const sn = typeof tx.sn === "string" && tx.sn.trim() ? tx.sn.trim() : null;
  const netRevenue = Math.max(0, Number(ord.base_price_idr ?? 0) - Number(ord.discount_idr ?? 0));
  const profit = actualCost !== null ? netRevenue - actualCost : null;

  const nextFulfillment =
    outcome === "success"
      ? "succeeded"
      : outcome === "pending"
        ? "pending"
        : outcome === "permanent_fail"
          ? "failed"
          : "review";

  const { data: updated } = await sb()
    .from("nata_orders")
    .update({
      fulfillment_status: nextFulfillment,
      provider_status: tx.status ?? null,
      provider_rc: tx.rc ?? null,
      ...(sn ? { provider_sn: sn } : {}),
      provider_message: typeof tx.message === "string" ? tx.message.slice(0, 240) : null,
      ...(actualCost !== null ? { actual_cost_idr: actualCost } : {}),
      ...(profit !== null && nextFulfillment === "succeeded" ? { profit_idr: profit } : {}),
      ...(nextFulfillment === "succeeded" ? { completed_at: new Date().toISOString() } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", ord.id)
    .eq("digiflazz_ref_id", ord.digiflazz_ref_id)
    .in("fulfillment_status", ["queued", "dispatching", "pending", "review"])
    .select("id, fulfillment_status")
    .maybeSingle();

  if (!updated) {
    return { matched: true, state: String(ord.fulfillment_status), transitionedToSucceeded: false };
  }

  try {
    const cust = String(ord.target_combined ?? "");
    await sb().from("nata_supplier_logs").insert({
      log_kind: "webhook",
      ref_id: refId,
      buyer_sku_code: String(ord.buyer_sku_code ?? tx.buyer_sku_code ?? ""),
      customer_no_masked: cust.length > 6 ? `${cust.slice(0, 3)}****${cust.slice(-3)}` : "***",
      provider_rc: String(tx.rc ?? ""),
      provider_status: String(tx.status ?? ""),
      provider_message: typeof tx.message === "string" ? tx.message.slice(0, 240) : "",
    });
  } catch {
    // Abaikan kegagalan log non-kritis
  }
  if (isDigiflazzSkuOutageSignal(tx.rc, tx.message) || nextFulfillment === "succeeded") {
    clearNataCatalogCache();
  }

  let finalStatus = String(updated.fulfillment_status);
  if (finalStatus === "failed") {
    try {
      const { data: refRes } = await sb().rpc("nata_refund_order_to_member_balance", {
        _order_id: ord.id,
        _reason: typeof tx.message === "string" && tx.message.trim()
          ? `Gagal provider (${tx.message.slice(0, 120)})`
          : "Transaksi gagal dari server provider",
      });
      if (refRes?.ok) finalStatus = "refunded";
    } catch {
      // Tetap aman di antrean gagal untuk ditinjau admin
    }
  }

  if (nextFulfillment === "succeeded" && ord.member_id) {
    await awardNataMemberOrderPoints(String(ord.id), String(ord.member_id), netRevenue);
  }

  if (finalStatus === "succeeded" || finalStatus === "failed" || finalStatus === "refunded") {
    const { dispatchNataOrderEventNotifications } = await import("./whatsapp.server");
    void dispatchNataOrderEventNotifications({
      eventKey:
        finalStatus === "succeeded"
          ? "order_completed"
          : finalStatus === "refunded"
            ? "refund_completed"
            : "order_failed",
      order: { ...ord, provider_sn: sn },
    });
  }

  return {
    matched: true,
    state: finalStatus,
    transitionedToSucceeded: finalStatus === "succeeded",
  };
}

export interface NataDigiflazzCatalogMirrorInput {
  buyer_sku_code: string;
  product_name: string;
  category: string;
  brand: string;
  type?: string;
  price_idr: number;
  buyer_product_status: boolean;
  seller_product_status: boolean;
  unlimited_stock: boolean;
  stock: number;
  multi: boolean;
  start_cut_off?: string;
  end_cut_off?: string;
  description?: string;
}

/**
 * Salin daftar produk mentah Digiflazz ke `nata_dedicated_catalog_cache` secara mandiri
 * (terpisah dari kurasi etalase Dashboard Admin Ebrystore), catat perubahan modal ke
 * `nata_cost_history`, dan bersihkan SKU usang yang sudah dihapus dari Digiflazz.
 */
export async function mirrorDigiflazzItemsToNataCatalogCache(
  items: NataDigiflazzCatalogMirrorInput[],
): Promise<{ ok: true; syncedCount: number } | { ok: false; error: string }> {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: "Daftar produk Digiflazz kosong." };
  }

  const nowIso = new Date().toISOString();
  const mapped = items
    .map((r) => ({
      buyer_sku_code: String(r.buyer_sku_code ?? "").trim(),
      product_name: String(r.product_name ?? "").trim(),
      category: String(r.category ?? "").trim(),
      brand: String(r.brand ?? "").trim(),
      type: String(r.type ?? "Umum").trim() || "Umum",
      price_idr: Math.max(0, Math.round(Number(r.price_idr ?? 0))),
      buyer_product_status: Boolean(r.buyer_product_status),
      seller_product_status: Boolean(r.seller_product_status),
      unlimited_stock: Boolean(r.unlimited_stock),
      stock: Math.max(0, Math.round(Number(r.stock ?? 0))),
      multi: Boolean(r.multi),
      start_cut_off: String(r.start_cut_off ?? "").trim(),
      end_cut_off: String(r.end_cut_off ?? "").trim(),
      description: String(r.description ?? "").trim().slice(0, 300),
      synced_at: nowIso,
    }))
    .filter((r) => r.buyer_sku_code.length > 0 && r.product_name.length > 0);

  if (mapped.length === 0) {
    return { ok: false, error: "Tidak ada SKU valid untuk disimpan." };
  }

  // Rekam selisih perubahan harga modal ke `nata_cost_history` (best-effort)
  const prevCodes: string[] = [];
  try {
    const { data: prevRows } = await sb()
      .from("nata_dedicated_catalog_cache")
      .select("buyer_sku_code, price_idr");
    const prevMap = new Map<string, number>();
    for (const r of prevRows ?? []) {
      const code = String(r.buyer_sku_code);
      prevCodes.push(code);
      prevMap.set(code, Number(r.price_idr ?? 0));
    }
    const deltas: Array<Record<string, unknown>> = [];
    for (const item of mapped) {
      const oldPrice = prevMap.get(item.buyer_sku_code);
      if (oldPrice !== undefined && oldPrice > 0 && item.price_idr !== oldPrice) {
        const deltaIdr = item.price_idr - oldPrice;
        const deltaPercent = Number(((deltaIdr / oldPrice) * 100).toFixed(2));
        deltas.push({
          buyer_sku_code: item.buyer_sku_code,
          product_name: item.product_name,
          old_cost_idr: oldPrice,
          new_cost_idr: item.price_idr,
          delta_idr: deltaIdr,
          delta_percent: deltaPercent,
          recorded_at: nowIso,
        });
        if (deltas.length >= 100) break;
      }
    }
    if (deltas.length > 0) {
      await sb().from("nata_cost_history").insert(deltas);
    }
  } catch {
    // Abaikan bila tabel nata_cost_history belum tersedia
  }

  for (let i = 0; i < mapped.length; i += 300) {
    const chunk = mapped.slice(i, i + 300);
    const { error } = await sb()
      .from("nata_dedicated_catalog_cache")
      .upsert(chunk, { onConflict: "buyer_sku_code" });
    if (error) {
      return { ok: false, error: "Sebagian katalog gagal disimpan ke database NataGamestore." };
    }
  }

  // Pangkas SKU usang yang sudah tidak ada di daftar Digiflazz (hanya jika snapshot penuh >= 20 SKU)
  if (mapped.length >= 20 && prevCodes.length > 0) {
    const incomingSet = new Set(mapped.map((m) => m.buyer_sku_code));
    const staleCodes = prevCodes.filter((code) => !incomingSet.has(code));
    for (let i = 0; i < staleCodes.length; i += 200) {
      try {
        await sb()
          .from("nata_dedicated_catalog_cache")
          .delete()
          .in("buyer_sku_code", staleCodes.slice(i, i + 200));
      } catch {
        // Best-effort pruning
      }
    }
  }

  await sb()
    .from("nata_digiflazz_config")
    .update({ last_catalog_synced_at: nowIso, updated_at: nowIso })
    .eq("singleton", true);

  clearNataCatalogCache();
  return { ok: true, syncedCount: mapped.length };
}

/** Sinkronisasi penuh katalog Digiflazz langsung ke cache mandiri NataGamestore (termasuk E-Money, Games, PPOB). */
export async function syncNataDigiflazzCatalogNow(): Promise<
  { ok: true; syncedCount: number; sourceMode: string } | { ok: false; error: string }
> {
  const cfg = await loadNataDigiflazzConfig();
  if (cfg.sourceMode === "shared_ebrystore") {
    const { syncDigiflazzPrepaidCatalog } = await import("../digiflazz-runtime.server");
    const res = await syncDigiflazzPrepaidCatalog(null, { source: "manual" });
    clearNataCatalogCache();
    if (res.ok) {
      await sb()
        .from("nata_digiflazz_config")
        .update({ last_catalog_synced_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("singleton", true);
      return { ok: true, syncedCount: res.syncedCount, sourceMode: "shared_ebrystore" };
    }

    // Bila Digiflazz masih dalam cooldown 5 menit (rc 83), tarik snapshot katalog mentah terbaru dari server
    // agar seluruh produk baru (termasuk E-Money/E-Wallet) langsung masuk ke Admin NataGamestore tanpa menunggu.
    if ("cooldownSeconds" in res && typeof res.cooldownSeconds === "number" && res.cooldownSeconds > 0) {
      try {
        const { data: adminRoles } = await sb()
          .from("user_roles")
          .select("user_id")
          .eq("role", "super_admin")
          .limit(1);
        const actorId = Array.isArray(adminRoles) ? adminRoles[0]?.user_id : null;
        if (actorId) {
          const { data: state } = await sb().rpc("digiflazz_admin_state", { _actor_id: actorId });
          const cachedItems = Array.isArray((state as any)?.catalog) ? (state as any).catalog : [];
          if (cachedItems.length > 0) {
            const mirrored = await mirrorDigiflazzItemsToNataCatalogCache(
              cachedItems.map((c: any) => ({
                buyer_sku_code: String(c.buyer_sku_code ?? ""),
                product_name: String(c.product_name ?? ""),
                category: String(c.category ?? ""),
                brand: String(c.brand ?? ""),
                type: String(c.type ?? "Umum"),
                price_idr: Number(c.price_idr ?? 0),
                buyer_product_status: Boolean(c.buyer_product_status),
                seller_product_status: Boolean(c.seller_product_status),
                unlimited_stock: Boolean(c.unlimited_stock),
                stock: Number(c.stock ?? 0),
                multi: Boolean(c.multi),
                start_cut_off: String(c.start_cut_off ?? ""),
                end_cut_off: String(c.end_cut_off ?? ""),
                description: String(c.description ?? ""),
              })),
            );
            if (mirrored.ok) {
              return { ok: true, syncedCount: mirrored.syncedCount, sourceMode: "shared_ebrystore" };
            }
          }
        }
      } catch {
        // Jatuh ke pesan cooldown di bawah
      }
    }

    return { ok: false, error: res.error };
  }

  const conn = await resolveNataDigiflazzClient({ allowWhileDisabled: true });
  if (!conn) {
    return { ok: false, error: "Kredensial Digiflazz khusus NataGamestore belum lengkap." };
  }

  try {
    const rows = await conn.client.fetchPrepaidPriceList();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: false, error: "Digiflazz mengembalikan daftar harga kosong." };
    }

    const mirrored = await mirrorDigiflazzItemsToNataCatalogCache(
      rows.map((r) => ({
        buyer_sku_code: r.buyer_sku_code,
        product_name: r.product_name,
        category: r.category,
        brand: r.brand,
        type: r.type || "Umum",
        price_idr: Math.max(0, Math.round(r.price)),
        buyer_product_status: Boolean(r.buyer_product_status),
        seller_product_status: Boolean(r.seller_product_status),
        unlimited_stock: Boolean(r.unlimited_stock),
        stock: Number(r.stock ?? 0),
        multi: Boolean(r.multi),
        start_cut_off: r.start_cut_off || "",
        end_cut_off: r.end_cut_off || "",
        description: (r.desc || "").slice(0, 300),
      })),
    );
    if (!mirrored.ok) return mirrored;

    return { ok: true, syncedCount: mirrored.syncedCount, sourceMode: "dedicated_nata" };
  } catch (err) {
    console.error("[nata-digiflazz] sync catalog gagal:", err instanceof Error ? err.message : err);
    return {
      ok: false,
      error: "Gagal sinkronisasi katalog Digiflazz. Periksa koneksi, IP whitelist, atau coba 5 menit lagi.",
    };
  }
}

export async function checkNataDigiflazzBalanceNow(): Promise<
  { ok: true; depositIdr: number; sourceMode: string } | { ok: false; error: string }
> {
  const conn = await resolveNataDigiflazzClient({ allowWhileDisabled: true });
  if (!conn) {
    return { ok: false, error: "Koneksi Digiflazz belum dikonfigurasi." };
  }
  try {
    const dep = await conn.client.checkBalance();
    const depositIdr = Math.max(0, Math.round(dep.depositIdr));
    const nowIso = new Date().toISOString();

    await sb()
      .from("nata_digiflazz_config")
      .update({
        last_deposit_idr: depositIdr,
        last_deposit_checked_at: nowIso,
        updated_at: nowIso,
      })
      .eq("singleton", true);

    if (conn.sourceMode === "shared_ebrystore") {
      try {
        await sb().rpc("digiflazz_record_deposit", {
          _actor_id: null,
          _deposit_idr: depositIdr,
        });
        clearServerCache("terasppob");
      } catch {
        // Jangan gagalkan cek saldo Nata bila snapshot shared gagal dicatat
      }
    }

    try {
      await sb().from("nata_deposit_ledger").insert({
        entry_type: "snapshot_api",
        amount_idr: 0,
        balance_after_idr: depositIdr,
        reference_no: `CHECK-${conn.sourceMode}`,
        note: "Cek saldo langsung via API Digiflazz",
      });
    } catch {
      // Tabel opsional
    }

    clearNataCatalogCache();
    return { ok: true, depositIdr, sourceMode: conn.sourceMode };
  } catch (err) {
    console.error("[nata-digiflazz] cek saldo gagal:", err instanceof Error ? err.message : err);
    return {
      ok: false,
      error: "Gagal mengecek saldo deposit Digiflazz. Periksa kredensial, IP whitelist, atau koneksi server.",
    };
  }
}
