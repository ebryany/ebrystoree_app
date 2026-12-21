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
import { createDigiflazzClient } from "../digiflazz.server";
import { configuredDigiflazzClient } from "../digiflazz-runtime.server";
import { clearServerCache, getOrLoad } from "../server-cache.server";
import {
  classifySkuSubGroup,
  computeSellingPrice,
  isWithinWibCutoffNow,
  type NataGameItem,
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
  lastDepositIdr: number | null;
  lastDepositCheckedAt: string | null;
  lastCatalogSyncedAt: string | null;
}

export interface NataResolvedSku extends NataPublicSku {
  cost_idr: number;
  max_cost_idr: number;
  active: boolean;
  override_game_slug: string | null;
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
    lastDepositIdr: row.last_deposit_idr != null ? Number(row.last_deposit_idr) : null,
    lastDepositCheckedAt: typeof row.last_deposit_checked_at === "string" ? row.last_deposit_checked_at : null,
    lastCatalogSyncedAt: typeof row.last_catalog_synced_at === "string" ? row.last_catalog_synced_at : null,
  };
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
 * flash sale aktif, cut-off WIB, dan alasan ketersediaan jujur).
 */
export async function loadNataResolvedCatalog(): Promise<{
  serviceActive: boolean;
  depositBlocked: boolean;
  depositIdr: number | null;
  sourceMode: "shared_ebrystore" | "dedicated_nata";
  items: NataResolvedSku[];
}> {
  const loader = async () => {
    const [cfg, overridesRes, flashRes] = await Promise.all([
      loadNataDigiflazzConfig(),
      sb().from("nata_sku_overrides").select("*"),
      sb()
        .from("nata_flash_sales")
        .select("*")
        .eq("is_active", true)
        .lte("starts_at", new Date().toISOString())
        .gte("ends_at", new Date().toISOString()),
    ]);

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

    if (cfg.sourceMode === "shared_ebrystore") {
      // Baca katalog aktif dari shared Digiflazz + info saldo deposit
      const [pubRes, credRes] = await Promise.all([
        sb().rpc("digiflazz_public_catalog"),
        sb().rpc("digiflazz_read_credentials"),
      ]);
      const pubData = pubRes?.data as { service_active?: boolean; items?: any[] } | null;
      const creds = credRes?.data as {
        enabled?: boolean;
        paused?: boolean;
        last_deposit_idr?: number | string | null;
      } | null;

      if (creds && creds.last_deposit_idr != null) {
        depositIdr = Number(creds.last_deposit_idr);
      }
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
          cost_idr: 0, // modal asli dijaga oleh max_cost di shared mode atau dihitung ulang saat dispatch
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
    } else {
      // Mode dedicated_nata: baca langsung dari `nata_dedicated_catalog_cache`
      const { data: dedRows } = await sb()
        .from("nata_dedicated_catalog_cache")
        .select("*")
        .order("category", { ascending: true })
        .order("brand", { ascending: true })
        .order("price_idr", { ascending: true });

      rawRows = (dedRows ?? []).map((it: any) => {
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
    }

    const depositBlocked =
      cfg.enforceDepositGuard &&
      depositIdr !== null &&
      depositIdr < cfg.depositCriticalFloorIdr;

    const items: NataResolvedSku[] = [];
    for (const row of rawRows) {
      const ov = overrideMap.get(row.buyer_sku_code);
      if (ov && ov.active === false) continue;

      const displayName = (ov?.display_name?.trim() || row.display_name).trim();
      const sellingPrice =
        ov?.selling_price_idr && Number(ov.selling_price_idr) > 0
          ? Number(ov.selling_price_idr)
          : row.base_selling_idr;
      if (sellingPrice <= 0) continue;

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

      let availability: NataSkuAvailabilityReason = "ready";
      if (row.in_cutoff) {
        availability = "cutoff";
      } else if (depositBlocked) {
        availability = "low_deposit";
      } else if (!row.provider_ready) {
        availability = "unavailable";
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
        start_cut_off: row.start_cut_off,
        end_cut_off: row.end_cut_off,
        multi: row.multi,
        description: row.description,
        sort_order: ov?.sort_order != null ? Number(ov.sort_order) : row.sort_order,
        flash_sale: flashSale,
        cost_idr: row.cost_idr,
        max_cost_idr: ov?.max_cost_idr ? Number(ov.max_cost_idr) : row.base_max_cost_idr,
        active: true,
        override_game_slug: typeof ov?.game_slug === "string" && ov.game_slug.trim() ? ov.game_slug.trim() : null,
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
  return getOrLoad(NATA_DFZ_CACHE_NS, "resolved-catalog", 25_000, loader);
}

/** Cocokkan SKU Digiflazz ke kartu Game / Layanan NataGamestore. */
export function matchSkusForGame(game: NataGameItem, allSkus: NataResolvedSku[]): NataResolvedSku[] {
  const brandSet = new Set(game.digiflazz_brands.map((b) => b.trim().toLowerCase()).filter(Boolean));
  const catSet = new Set(game.digiflazz_categories.map((c) => c.trim().toLowerCase()).filter(Boolean));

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

    if (game.category === "pulsa") return skuCat.includes("pulsa");
    if (game.category === "data") return skuCat.includes("data") || skuCat.includes("internet");
    if (game.category === "pln") return skuCat.includes("pln") || skuBrand === "pln";
    if (game.category === "ewallet") {
      return (
        skuCat.includes("e-money") ||
        skuCat.includes("emoney") ||
        skuCat.includes("wallet") ||
        brandMatch
      );
    }

    return brandMatch && catMatch;
  });
}

/** Dispatch atomik pesanan NataGamestore yang sudah lunas ke Digiflazz (anti double-dispatch). */
export async function dispatchNataOrderToDigiflazz(orderId: string): Promise<{
  ok: boolean;
  status: string;
  sn?: string | null;
  message?: string;
}> {
  const conn = await resolveNataDigiflazzClient();
  if (!conn) {
    return { ok: false, status: "provider_unavailable", message: "Koneksi Digiflazz belum aktif." };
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
  const maxCost = Number(claim.max_cost_idr ?? 0);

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
      .select("base_price_idr, discount_idr")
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

    await sb()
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
      .eq("id", orderId);

    // Auto-refund penuh ke Saldo Member secara atomik & idempoten bila transaksi provider gagal permanen
    let finalFulfillment = nextFulfillment;
    if (nextFulfillment === "failed") {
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

    return { ok: true, status: finalFulfillment, sn, message: res.message };
  } catch (err) {
    // Error jaringan / timeout -> tandai pending agar rekonsiliasi mengecek ulang dengan ref_id yang sama
    await sb()
      .from("nata_orders")
      .update({
        fulfillment_status: "pending",
        provider_message: ((err as Error)?.message ?? "Menunggu konfirmasi server provider").slice(0, 200),
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);
    return { ok: false, status: "pending", message: "Menunggu konfirmasi server provider." };
  }
}

/** Cek ulang status pesanan NataGamestore yang masih `pending` di Digiflazz (idempoten via ref_id sama). */
export async function pollNataPendingDigiflazzOrder(orderId: string): Promise<void> {
  const { data: ord } = await sb()
    .from("nata_orders")
    .select(
      "id, payment_status, fulfillment_status, digiflazz_ref_id, buyer_sku_code, target_combined, base_price_idr, discount_idr, updated_at",
    )
    .eq("id", orderId)
    .maybeSingle();

  if (!ord || ord.payment_status !== "paid") return;
  if (ord.fulfillment_status === "queued") {
    await dispatchNataOrderToDigiflazz(orderId);
    return;
  }
  if (ord.fulfillment_status !== "pending" || !ord.digiflazz_ref_id) return;

  // Cooldown 12 detik antar poll status Digiflazz agar bebas rate-limit
  const lastMs = Date.parse(String(ord.updated_at ?? ""));
  if (Number.isFinite(lastMs) && Date.now() - lastMs < 12_000) return;

  const conn = await resolveNataDigiflazzClient();
  if (!conn) return;

  try {
    const res = await conn.client.createPrepaidTransaction({
      buyerSkuCode: String(ord.buyer_sku_code),
      customerNo: String(ord.target_combined),
      refId: String(ord.digiflazz_ref_id),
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

    await sb()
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
      .eq("id", orderId);

    if (nextFulfillment === "failed") {
      try {
        await sb().rpc("nata_refund_order_to_member_balance", {
          _order_id: orderId,
          _reason: typeof res.message === "string" && res.message.trim()
            ? `Gagal provider (${res.message.slice(0, 120)})`
            : "Transaksi gagal dari server provider",
        });
      } catch {
        // Tetap aman: admin dapat meninjau di antrean gagal
      }
    }
  } catch {
    // Biarkan pending untuk siklus berikutnya
  }
}

/** Sinkronisasi daftar harga Digiflazz (hanya saat `dedicated_nata`, atau memicu sinkronisasi shared). */
export async function syncNataDigiflazzCatalogNow(): Promise<
  { ok: true; syncedCount: number; sourceMode: string } | { ok: false; error: string }
> {
  const cfg = await loadNataDigiflazzConfig();
  if (cfg.sourceMode === "shared_ebrystore") {
    const { syncDigiflazzPrepaidCatalog } = await import("../digiflazz-runtime.server");
    const res = await syncDigiflazzPrepaidCatalog(null, { source: "manual" });
    clearNataCatalogCache();
    if (!res.ok) return { ok: false, error: res.error };
    await sb()
      .from("nata_digiflazz_config")
      .update({ last_catalog_synced_at: new Date().toISOString() })
      .eq("singleton", true);
    return { ok: true, syncedCount: res.syncedCount, sourceMode: "shared_ebrystore" };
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

    const nowIso = new Date().toISOString();
    const mapped = rows.map((r) => ({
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
      synced_at: nowIso,
    }));

    // Batch upsert 300 baris per panggilan agar cepat dan aman
    for (let i = 0; i < mapped.length; i += 300) {
      const chunk = mapped.slice(i, i + 300);
      const { error } = await sb()
        .from("nata_dedicated_catalog_cache")
        .upsert(chunk, { onConflict: "buyer_sku_code" });
      if (error) {
        return { ok: false, error: "Sebagian katalog gagal disimpan ke database." };
      }
    }

    await sb()
      .from("nata_digiflazz_config")
      .update({ last_catalog_synced_at: nowIso, updated_at: nowIso })
      .eq("singleton", true);

    clearNataCatalogCache();
    return { ok: true, syncedCount: mapped.length, sourceMode: "dedicated_nata" };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.message?.slice(0, 180) || "Gagal sinkronisasi katalog Digiflazz.",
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
      await sb().rpc("digiflazz_record_deposit_snapshot", { _deposit_idr: depositIdr }).catch(() => {});
    }

    clearNataCatalogCache();
    return { ok: true, depositIdr, sourceMode: conn.sourceMode };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.message?.slice(0, 180) || "Gagal mengecek saldo deposit Digiflazz.",
    };
  }
}
