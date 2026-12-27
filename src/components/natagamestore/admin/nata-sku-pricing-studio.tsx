import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "@/components/icons/lucide-compat";
import { getNataCatalogHealthAndCost } from "@/lib/natagamestore/admin-suite-ops.functions";
import {
  batchSaveNataSkuProfitRules,
  saveNataBrandProfitRule,
  triggerNataDigiflazzAction,
} from "@/lib/natagamestore/admin.functions";
import {
  computeCustomSkuSellingPrice,
  formatIdr,
  type NataBrandProfitRule,
  type NataProfitMode,
  type NataProfitRoundStep,
} from "@/lib/natagamestore/types";
import { NataNativeDialog } from "../nata-shell";
import {
  NataAdminBanner,
  NataAdminField,
  NataAdminMetricStrip,
  NataAdminStateBlock,
  NataAdminStatusBadge,
  type NataTone,
} from "./nata-admin-ui";

interface SkuRowDraft {
  mode: NataProfitMode;
  value: string;
  roundTo: NataProfitRoundStep;
}

type StatusFilter =
  | "all"
  | "custom"
  | "default"
  | "low_margin"
  | "ready"
  | "issue"
  | "inactive";

const SOURCE_META: Record<string, { label: string; tone: NataTone }> = {
  sku_custom: { label: "Custom Produk", tone: "good" },
  brand_custom: { label: "Aturan Brand", tone: "warning" },
  override_legacy: { label: "Manual Lama", tone: "warning" },
  global_default: { label: "Default Toko", tone: "neutral" },
};

const PAGE_SIZE = 50;

export function NataSkuPricingStudio() {
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);

  // Inline row edits keyed by buyer_sku_code
  const [drafts, setDrafts] = useState<Record<string, SkuRowDraft>>({});

  // Per-brand dynamic rule form
  const [brandFormBrand, setBrandFormBrand] = useState("");
  const [brandFormMode, setBrandFormMode] = useState<"fixed" | "percent" | "default">("fixed");
  const [brandFormValue, setBrandFormValue] = useState("500");
  const [brandFormRound, setBrandFormRound] = useState<NataProfitRoundStep>(100);
  const [brandClearSkus, setBrandClearSkus] = useState(false);

  // Detail modal state for advanced fields (strike price, badge, subGroup, active, displayName)
  const [detailSku, setDetailSku] = useState<any | null>(null);
  const [detailMode, setDetailMode] = useState<NataProfitMode>("fixed");
  const [detailValue, setDetailValue] = useState("500");
  const [detailRound, setDetailRound] = useState<NataProfitRoundStep>(100);
  const [detailName, setDetailName] = useState("");
  const [detailStrike, setDetailStrike] = useState("");
  const [detailBadge, setDetailBadge] = useState("");
  const [detailSubGroup, setDetailSubGroup] = useState("");
  const [detailActive, setDetailActive] = useState(true);

  const [busy, setBusy] = useState(false);
  const [savingSku, setSavingSku] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "warning" | "bad"; text: string } | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-sku-health-pricing"],
    queryFn: () => getNataCatalogHealthAndCost(),
    staleTime: 20_000,
  });

  const allSkus: any[] = data?.ok ? data.skus ?? [] : [];
  const brandRules: Record<string, NataBrandProfitRule> = data?.ok ? data.brandRules ?? {} : {};
  const defaultMargin = data?.ok
    ? data.defaultMargin
    : { mode: "percent" as const, value: 4, roundTo: 100 as NataProfitRoundStep, minProfitIdr: 0 };
  const isShared = data?.ok && data.sourceMode === "shared_ebrystore";
  const hasAnyCostKnown = useMemo(() => allSkus.some((s) => Boolean(s.cost_known)), [allSkus]);

  // Category directory with SKU counts (Games, E-Money, Pulsa, Data, PLN, dll.)
  const categoryOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allSkus) {
      const c = String(s.category || "Lainnya").trim();
      map.set(c, (map.get(c) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
  }, [allSkus]);

  // Brand directory with SKU counts sorted by volume
  const brandOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allSkus) {
      if (selectedCategory !== "ALL" && String(s.category || "Lainnya").trim() !== selectedCategory) {
        continue;
      }
      const b = String(s.brand || "LAINNYA").trim().toUpperCase();
      map.set(b, (map.get(b) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([brand, count]) => ({ brand, count, rule: brandRules[brand] ?? null }))
      .sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
  }, [allSkus, brandRules, selectedCategory]);

  const activeBrandRuleEntries = useMemo(
    () =>
      Object.entries(brandRules).sort(([a], [b]) => a.localeCompare(b)),
    [brandRules],
  );

  const filteredSkus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSkus.filter((s) => {
      if (selectedCategory !== "ALL" && String(s.category || "Lainnya").trim() !== selectedCategory) {
        return false;
      }
      const skuBrand = String(s.brand || "").trim().toUpperCase();
      if (selectedBrand !== "ALL" && skuBrand !== selectedBrand) return false;
      if (statusFilter === "custom" && s.profit_source === "global_default") return false;
      if (statusFilter === "default" && s.profit_source !== "global_default") return false;
      if (statusFilter === "low_margin" && s.health !== "low_margin") return false;
      if (statusFilter === "ready" && !(s.active !== false && s.health === "ready")) return false;
      if (statusFilter === "issue" && s.health !== "seller_off" && s.health !== "cutoff") return false;
      if (statusFilter === "inactive" && s.active !== false) return false;
      if (!q) return true;
      return (
        String(s.display_name).toLowerCase().includes(q) ||
        String(s.brand).toLowerCase().includes(q) ||
        String(s.buyer_sku_code).toLowerCase().includes(q) ||
        String(s.category || "").toLowerCase().includes(q)
      );
    });
  }, [allSkus, search, selectedCategory, selectedBrand, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSkus.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedSkus = filteredSkus.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Live preview 3 SKUs for selected Brand Rule form
  const brandPreviewSkus = useMemo(() => {
    if (!brandFormBrand) return [];
    const target = brandFormBrand.trim().toUpperCase();
    return allSkus
      .filter((s) => String(s.brand || "").trim().toUpperCase() === target)
      .slice(0, 3);
  }, [allSkus, brandFormBrand]);

  const baseRefOf = (s: any): number =>
    s.cost_known && Number(s.cost_idr ?? 0) > 0
      ? Number(s.cost_idr)
      : Number(s.base_catalog_price_idr ?? s.selling_price_idr ?? 0);

  const currentRuleDraftOf = (s: any): SkuRowDraft => {
    const existing = drafts[s.buyer_sku_code];
    if (existing) return existing;
    if (s.profit_source === "sku_custom") {
      return {
        mode: s.profit_mode as NataProfitMode,
        value: String(s.profit_value ?? 0),
        roundTo: (s.profit_round_to as NataProfitRoundStep) || 100,
      };
    }
    if (s.profit_source === "override_legacy") {
      return {
        mode: "manual",
        value: String(s.selling_price_idr ?? 0),
        roundTo: 1,
      };
    }
    return {
      mode: "default",
      value: s.profit_source === "brand_custom" ? String(s.profit_value ?? 0) : "",
      roundTo: (s.profit_round_to as NataProfitRoundStep) || defaultMargin.roundTo,
    };
  };

  const updateRowDraft = (s: any, patch: Partial<SkuRowDraft>) => {
    const prev = currentRuleDraftOf(s);
    const nextMode = patch.mode ?? prev.mode;
    let nextVal = patch.value ?? prev.value;

    // Auto-isi nilai awal yang masuk akal saat owner baru mengganti mode
    if (patch.mode && patch.mode !== prev.mode && patch.value === undefined) {
      if (patch.mode === "fixed") nextVal = "500";
      else if (patch.mode === "percent") nextVal = "5";
      else if (patch.mode === "manual") nextVal = String(s.selling_price_idr ?? baseRefOf(s) + 500);
      else nextVal = "";
    }

    setDrafts((cur) => ({
      ...cur,
      [s.buyer_sku_code]: {
        mode: nextMode,
        value: nextVal,
        roundTo: patch.roundTo ?? prev.roundTo,
      },
    }));
  };

  const nudgeRowProfit = (s: any, deltaRp: number) => {
    const prev = currentRuleDraftOf(s);
    const baseRef = baseRefOf(s);
    if (prev.mode === "manual") {
      const curNum = Number(prev.value) || Number(s.selling_price_idr ?? baseRef);
      updateRowDraft(s, { mode: "manual", value: String(Math.max(500, Math.round(curNum + deltaRp))) });
      return;
    }
    if (prev.mode === "fixed") {
      const curNum = Number(prev.value) || 0;
      updateRowDraft(s, { mode: "fixed", value: String(Math.max(0, Math.round(curNum + deltaRp))) });
      return;
    }
    // Dari mode default atau percent -> langsung pindah ke mode fixed +Rp yang nyaman untuk dinaikkan
    const currentProfit = Math.max(0, Number(s.selling_price_idr ?? 0) - baseRef);
    updateRowDraft(s, {
      mode: "fixed",
      value: String(Math.max(0, Math.round(currentProfit + deltaRp))),
      roundTo: prev.roundTo,
    });
  };

  const previewPriceOf = (s: any, d: SkuRowDraft): { sell: number; profit: number; pct: number } => {
    const baseRef = baseRefOf(s);
    const numVal = Number(d.value);
    const brandRule = brandRules[String(s.brand || "").trim().toUpperCase()];
    const fallbackIfDefault = brandRule
      ? computeCustomSkuSellingPrice(
          baseRef,
          brandRule.mode,
          brandRule.value,
          brandRule.roundTo,
          Number(s.base_catalog_price_idr ?? baseRef),
        )
      : Number(s.base_catalog_price_idr ?? baseRef);

    const sell = computeCustomSkuSellingPrice(
      baseRef,
      d.mode,
      Number.isFinite(numVal) ? numVal : 0,
      d.roundTo,
      fallbackIfDefault,
    );
    const profit = sell - baseRef;
    const pct = baseRef > 0 ? Number(((profit / baseRef) * 100).toFixed(1)) : 0;
    return { sell, profit, pct };
  };

  const dirtyCodes = Object.keys(drafts);

  const invalidateCatalogQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["nata-sku-health-pricing"] }),
      qc.invalidateQueries({ queryKey: ["nata-admin-catalog"] }),
      qc.invalidateQueries({ queryKey: ["nata-admin-alerts-summary"] }),
      qc.invalidateQueries({ queryKey: ["nata-executive-dashboard"] }),
    ]);
  };

  const handleSaveSingleRow = async (s: any) => {
    const d = drafts[s.buyer_sku_code];
    if (!d) return;
    setSavingSku(s.buyer_sku_code);
    setMsg(null);
    try {
      const res = await batchSaveNataSkuProfitRules({
        data: {
          items: [
            {
              buyerSkuCode: s.buyer_sku_code,
              mode: d.mode,
              value: d.mode === "default" ? 0 : Math.max(0, Number(d.value) || 0),
              roundTo: d.mode === "manual" ? 1 : d.roundTo,
            },
          ],
        },
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setDrafts((cur) => {
        const next = { ...cur };
        delete next[s.buyer_sku_code];
        return next;
      });
      setMsg({
        tone: res.warnings.length > 0 ? "warning" : "good",
        text:
          res.warnings.length > 0
            ? `Tersimpan untuk ${s.display_name}. Catatan: ${res.warnings[0]}`
            : `Keuntungan custom untuk ${s.display_name} berhasil disimpan dan langsung aktif di toko.`,
      });
      await invalidateCatalogQueries();
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan perubahan harga produk." });
    } finally {
      setSavingSku(null);
    }
  };

  const handleQuickToggleActive = async (s: any) => {
    const nextActive = s.active === false;
    const rule = currentRuleDraftOf(s);
    setSavingSku(s.buyer_sku_code);
    setMsg(null);
    try {
      const res = await batchSaveNataSkuProfitRules({
        data: {
          items: [
            {
              buyerSkuCode: s.buyer_sku_code,
              mode: rule.mode,
              value: rule.mode === "default" ? 0 : Math.max(0, Number(rule.value) || 0),
              roundTo: rule.mode === "manual" ? 1 : rule.roundTo,
              active: nextActive,
            },
          ],
        },
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setMsg({
        tone: "good",
        text: nextActive
          ? `${s.display_name} sekarang tayang di etalase NataGamestore.`
          : `${s.display_name} disembunyikan dari etalase NataGamestore.`,
      });
      await invalidateCatalogQueries();
    } catch {
      setMsg({ tone: "bad", text: "Gagal mengubah status tayang produk." });
    } finally {
      setSavingSku(null);
    }
  };

  const handleSaveAllDrafts = async () => {
    if (dirtyCodes.length === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const items = dirtyCodes.slice(0, 200).map((code) => {
        const d = drafts[code];
        return {
          buyerSkuCode: code,
          mode: d.mode,
          value: d.mode === "default" ? 0 : Math.max(0, Number(d.value) || 0),
          roundTo: d.mode === "manual" ? 1 : d.roundTo,
        };
      });
      const res = await batchSaveNataSkuProfitRules({ data: { items } });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setDrafts({});
      setMsg({
        tone: res.warnings.length > 0 ? "warning" : "good",
        text:
          res.warnings.length > 0
            ? `${res.updatedCount} produk diperbarui. Peringatan: ${res.warnings.join(" | ")}`
            : `${res.updatedCount} produk berhasil disimpan. Harga toko langsung diperbarui dan aturan untung tetap terjaga saat sinkronisasi Digiflazz.`,
      });
      await invalidateCatalogQueries();
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan batch keuntungan produk." });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBrandRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandFormBrand) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataBrandProfitRule({
        data: {
          brand: brandFormBrand,
          mode: brandFormMode,
          value: brandFormMode === "default" ? 0 : Math.max(0, Number(brandFormValue) || 0),
          roundTo: brandFormRound,
          clearSkuOverridesInBrand: brandClearSkus,
        },
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setMsg({ tone: "good", text: res.message });
      await invalidateCatalogQueries();
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan aturan keuntungan brand." });
    } finally {
      setBusy(false);
    }
  };

  const handleResetBrandRule = async (brandKey: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveNataBrandProfitRule({
        data: {
          brand: brandKey,
          mode: "default",
          value: 0,
          roundTo: 100,
          clearSkuOverridesInBrand: false,
        },
      });
      if (res.ok) {
        setMsg({ tone: "good", text: res.message });
        await invalidateCatalogQueries();
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal mereset aturan brand." });
    } finally {
      setBusy(false);
    }
  };

  const openDetailModal = (s: any) => {
    const d = currentRuleDraftOf(s);
    setDetailSku(s);
    setDetailMode(d.mode);
    setDetailValue(d.value || (d.mode === "fixed" ? "500" : d.mode === "percent" ? "5" : String(s.selling_price_idr)));
    setDetailRound(d.roundTo);
    setDetailName(s.display_name || "");
    setDetailStrike(s.strike_price_idr ? String(s.strike_price_idr) : "");
    setDetailBadge(s.badge_text || "");
    setDetailSubGroup(s.sub_group || "");
    setDetailActive(s.active !== false);
  };

  const handleSaveDetailModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailSku) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await batchSaveNataSkuProfitRules({
        data: {
          items: [
            {
              buyerSkuCode: detailSku.buyer_sku_code,
              mode: detailMode,
              value: detailMode === "default" ? 0 : Math.max(0, Number(detailValue) || 0),
              roundTo: detailMode === "manual" ? 1 : detailRound,
              displayName: detailName.trim(),
              subGroup: detailSubGroup.trim(),
              strikePriceIdr: Number(detailStrike) > 0 ? Math.round(Number(detailStrike)) : null,
              badgeText: detailBadge.trim(),
              active: detailActive,
            },
          ],
        },
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
        return;
      }
      setDrafts((cur) => {
        const next = { ...cur };
        delete next[detailSku.buyer_sku_code];
        return next;
      });
      setDetailSku(null);
      setMsg({
        tone: res.warnings.length > 0 ? "warning" : "good",
        text:
          res.warnings.length > 0
            ? `Detail & harga SKU tersimpan. Catatan: ${res.warnings[0]}`
            : `Detail & aturan keuntungan SKU ${detailSku.buyer_sku_code} berhasil disimpan.`,
      });
      await invalidateCatalogQueries();
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyimpan detail SKU." });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerNataDigiflazzAction({ data: { action: "sync_catalog" } });
      if (res.ok && "syncedCount" in res) {
        setMsg({
          tone: "good",
          text: `Sinkronisasi API Digiflazz selesai (${res.syncedCount} SKU). Seluruh keuntungan custom per produk & per brand otomatis diterapkan ulang.`,
        });
        await invalidateCatalogQueries();
      } else if (!res.ok) {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal menyinkronkan katalog Digiflazz." });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return <NataAdminStateBlock kind="loading" title="Memuat katalog produk Digiflazz..." />;
  }

  if (isError) {
    return (
      <NataAdminStateBlock
        kind="error"
        title="Gagal memuat katalog produk"
        action={
          <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
            Coba Lagi
          </button>
        }
      />
    );
  }

  if (data && !data.ok && data.forbidden) {
    return <NataAdminStateBlock kind="forbidden" title="Akses terbatas" description={data.error} />;
  }

  const detailPreview = detailSku
    ? previewPriceOf(detailSku, { mode: detailMode, value: detailValue, roundTo: detailRound })
    : null;

  return (
    <div className="space-y-5">
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {/* Top KPI Strip */}
      <NataAdminMetricStrip
        items={[
          {
            label: "Total Produk Digiflazz",
            value: String(data?.summary?.total ?? 0),
            hint: `${brandOptions.length} brand tersinkron`,
          },
          {
            label: "Sudah Custom Keuntungan",
            value: String(data?.summary?.customProfit ?? 0),
            tone: (data?.summary?.customProfit ?? 0) > 0 ? "good" : "neutral",
            hint: `${activeBrandRuleEntries.length} aturan brand aktif`,
          },
          {
            label: "Siap Dijual di Toko",
            value: String(data?.summary?.ready ?? 0),
            tone: "good",
            hint: `${data?.summary?.inactive ?? 0} disembunyikan`,
          },
          {
            label: "Margin Tipis / Gangguan",
            value: String((data?.summary?.lowMargin ?? 0) + (data?.summary?.gangguan ?? 0)),
            tone:
              (data?.summary?.lowMargin ?? 0) > 0
                ? "bad"
                : (data?.summary?.gangguan ?? 0) > 0
                  ? "warning"
                  : "good",
            hint: `${data?.summary?.lowMargin ?? 0} margin tipis · ${data?.summary?.gangguan ?? 0} gangguan`,
          },
        ]}
      />

      {isShared ? (
        <NataAdminBanner tone="neutral">
          Katalog produk (termasuk <strong>E-Money / E-Wallet, Games, Pulsa, Data, PLN</strong>),
          status tayang/sembunyi, dan aturan keuntungan custom dikelola <strong>100% mandiri</strong>{" "}
          di Admin NataGamestore tanpa perlu mengatur dari Dashboard Admin Ebrystore.
        </NataAdminBanner>
      ) : null}

      {/* PANEL 1: Atur Keuntungan Otomatis per Brand / Game */}
      <section className="nata-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--nata-text)]">
              <SlidersHorizontal aria-hidden className="size-4 text-[var(--nata-accent)]" />
              Atur Keuntungan Otomatis per Game / Brand
            </h2>
            <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
              Aturan per brand langsung menaikkan harga seluruh SKU pada brand tersebut dan otomatis
              berlaku untuk produk baru yang masuk saat sinkronisasi API Digiflazz.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={busy}
            className="nata-btn-secondary !min-h-10 !px-3.5 !text-xs"
          >
            {busy ? (
              <Loader2 aria-hidden className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw aria-hidden className="size-3.5" />
            )}
            Sinkron API Digiflazz
          </button>
        </div>

        {/* Active Brand Rules Chips */}
        {activeBrandRuleEntries.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3">
            <span className="text-[11px] font-bold text-[var(--nata-muted)]">
              Aturan brand aktif:
            </span>
            {activeBrandRuleEntries.map(([brandKey, rule]) => (
              <span
                key={brandKey}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--na-good-border)] bg-[var(--na-good-bg)] px-2.5 py-1 text-xs font-bold text-[var(--na-good-ink)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setBrandFormBrand(brandKey);
                    setBrandFormMode(rule.mode);
                    setBrandFormValue(String(rule.value));
                    setBrandFormRound(rule.roundTo);
                    setSelectedBrand(brandKey);
                    setPage(1);
                  }}
                  className="hover:underline"
                >
                  {brandKey}: +
                  {rule.mode === "percent"
                    ? `${rule.value}%`
                    : formatIdr(rule.value)}
                </button>
                <button
                  type="button"
                  aria-label={`Hapus aturan brand ${brandKey}`}
                  onClick={() => void handleResetBrandRule(brandKey)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/10"
                >
                  <X aria-hidden className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <form onSubmit={handleSaveBrandRule} className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <NataAdminField label="Pilih Brand Digiflazz" required>
              {({ id }) => (
                <select
                  id={id}
                  required
                  value={brandFormBrand}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBrandFormBrand(val);
                    const existing = brandRules[val];
                    if (existing) {
                      setBrandFormMode(existing.mode);
                      setBrandFormValue(String(existing.value));
                      setBrandFormRound(existing.roundTo);
                    }
                  }}
                  className="nata-input !text-xs"
                >
                  <option value="">-- Pilih Game / Operator --</option>
                  {brandOptions.map((b) => (
                    <option key={b.brand} value={b.brand}>
                      {b.brand} ({b.count} produk)
                      {b.rule
                        ? ` · Aktif +${b.rule.mode === "percent" ? `${b.rule.value}%` : formatIdr(b.rule.value)}`
                        : ""}
                    </option>
                  ))}
                </select>
              )}
            </NataAdminField>
          </div>

          <div className="md:col-span-3">
            <NataAdminField label="Mode Keuntungan">
              {({ id }) => (
                <select
                  id={id}
                  value={brandFormMode}
                  onChange={(e) => setBrandFormMode(e.target.value as any)}
                  className="nata-input !text-xs"
                >
                  <option value="fixed">Untung Nominal (+Rp)</option>
                  <option value="percent">Untung Persen (+%)</option>
                  <option value="default">Kembalikan ke Default Toko</option>
                </select>
              )}
            </NataAdminField>
          </div>

          <div className="md:col-span-2">
            <NataAdminField label={brandFormMode === "percent" ? "Margin (%)" : "Untung (Rp)"}>
              {({ id }) => (
                <input
                  id={id}
                  type="number"
                  min={0}
                  step={brandFormMode === "percent" ? "0.1" : "50"}
                  disabled={brandFormMode === "default"}
                  value={brandFormMode === "default" ? "0" : brandFormValue}
                  onChange={(e) => setBrandFormValue(e.target.value)}
                  className="nata-input nata-mono !text-xs"
                />
              )}
            </NataAdminField>
          </div>

          <div className="md:col-span-1">
            <NataAdminField label="Bulat">
              {({ id }) => (
                <select
                  id={id}
                  disabled={brandFormMode === "default"}
                  value={brandFormRound}
                  onChange={(e) => setBrandFormRound(Number(e.target.value) as NataProfitRoundStep)}
                  className="nata-input !px-2 !text-xs"
                >
                  <option value={1}>Rp1</option>
                  <option value={100}>100</option>
                  <option value={500}>500</option>
                  <option value={1000}>1rb</option>
                </select>
              )}
            </NataAdminField>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={busy || !brandFormBrand}
              className="nata-btn-primary w-full !text-xs"
            >
              Simpan Brand
            </button>
          </div>

          {brandFormBrand ? (
            <div className="space-y-2.5 md:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[var(--nata-muted)]">
                  <input
                    type="checkbox"
                    checked={brandClearSkus}
                    onChange={(e) => setBrandClearSkus(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nata-accent)]"
                  />
                  Seragamkan juga produk di brand ini yang sebelumnya dicustom satuan
                </label>
                {brandFormMode !== "default" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--nata-muted)]">Preset cepat:</span>
                    {(brandFormMode === "fixed"
                      ? [200, 500, 1000, 2000]
                      : [2, 4, 6, 10]
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setBrandFormValue(String(preset))}
                        className="rounded-md border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-2 py-1 text-[11px] font-bold text-[var(--nata-text)] hover:border-[var(--nata-accent)]"
                      >
                        {brandFormMode === "fixed" ? `+Rp${preset.toLocaleString("id-ID")}` : `+${preset}%`}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Pratinjau 3 Produk Nyata */}
              {brandPreviewSkus.length > 0 ? (
                <div className="grid gap-2 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 sm:grid-cols-3">
                  {brandPreviewSkus.map((s) => {
                    const base = baseRefOf(s);
                    const nextPrice = computeCustomSkuSellingPrice(
                      base,
                      brandFormMode,
                      Number(brandFormValue) || 0,
                      brandFormRound,
                      Number(s.base_catalog_price_idr ?? base),
                    );
                    const nextProfit = nextPrice - base;
                    return (
                      <div
                        key={s.buyer_sku_code}
                        className="rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] p-2.5 text-xs"
                      >
                        <div className="truncate font-bold text-[var(--nata-text)]">
                          {s.display_name}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--nata-muted)]">
                          <span>Dasar {formatIdr(base)}</span>
                          <span className="nata-mono font-bold text-[var(--nata-text)]">
                            Jadi {formatIdr(nextPrice)}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] font-bold ${
                            nextProfit > 0 ? "na-ink-good" : "na-ink-bad"
                          }`}
                        >
                          Est. untung {nextProfit >= 0 ? `+${formatIdr(nextProfit)}` : formatIdr(nextProfit)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </form>
      </section>

      {/* PANEL 2: Editor Inline Keuntungan Custom per Produk (SKU) */}
      <section className="nata-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[var(--nata-text)]">
              Custom Keuntungan Satuan per Produk ({filteredSkus.length} SKU)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
              Pilih mode <strong>+Rp Untung</strong>, <strong>+% Untung</strong>, atau{" "}
              <strong>Harga Manual</strong> langsung di baris produk. Anda bisa mengubah banyak
              produk sekaligus lalu klik Simpan Semua.
            </p>
          </div>
          {dirtyCodes.length > 0 ? (
            <button
              type="button"
              onClick={handleSaveAllDrafts}
              disabled={busy}
              className="nata-btn-primary !min-h-10 !text-xs"
            >
              {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <CheckCircle2 aria-hidden className="size-3.5" />}
              Simpan {dirtyCodes.length} Perubahan
            </button>
          ) : null}
        </div>

        {/* Brand Filter Chips */}
        <div className="na-chip-row" role="group" aria-label="Filter cepat berdasarkan brand">
          <button
            type="button"
            className="na-chip"
            aria-pressed={selectedBrand === "ALL"}
            onClick={() => {
              setSelectedBrand("ALL");
              setPage(1);
            }}
          >
            Semua Brand ({allSkus.length})
          </button>
          {brandOptions.slice(0, 18).map((b) => (
            <button
              key={b.brand}
              type="button"
              className="na-chip"
              aria-pressed={selectedBrand === b.brand}
              onClick={() => {
                setSelectedBrand(b.brand);
                setPage(1);
              }}
            >
              <span>{b.brand}</span>
              <span className="nata-mono text-[10px] opacity-80">{b.count}</span>
            </button>
          ))}
        </div>

        {/* Search + Category + Status Filter */}
        <div className="grid gap-3 sm:grid-cols-12">
          <input
            type="search"
            aria-label="Cari produk Digiflazz berdasarkan nama, kode SKU, atau brand"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari produk (mis: DANA, GoPay, Free Fire 50, Token 20k, kode SKU)..."
            className="nata-input !text-xs sm:col-span-5"
          />
          <select
            aria-label="Filter kategori produk Digiflazz"
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setSelectedBrand("ALL");
              setPage(1);
            }}
            className="nata-input !text-xs sm:col-span-3"
          >
            <option value="ALL">Semua Kategori ({allSkus.length})</option>
            {categoryOptions.map((c) => (
              <option key={c.category} value={c.category}>
                {c.category} ({c.count})
              </option>
            ))}
          </select>
          <select
            aria-label="Filter status produk"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
            className="nata-input !text-xs sm:col-span-4"
          >
            <option value="all">Semua Status ({allSkus.length})</option>
            <option value="custom">Sudah Custom Keuntungan ({data?.summary?.customProfit ?? 0})</option>
            <option value="default">Masih Ikuti Default Toko</option>
            <option value="low_margin">Margin Tipis / Rugi ({data?.summary?.lowMargin ?? 0})</option>
            <option value="ready">Siap Dijual ({data?.summary?.ready ?? 0})</option>
            <option value="issue">Gangguan / Cut-Off ({(data?.summary?.gangguan ?? 0) + (data?.summary?.cutoff ?? 0)})</option>
            <option value="inactive">Disembunyikan ({data?.summary?.inactive ?? 0})</option>
          </select>
        </div>

        {pagedSkus.length === 0 ? (
          <NataAdminStateBlock
            kind="empty"
            title="Tidak ada produk yang cocok"
            description="Ubah kata kunci pencarian atau pilih filter brand lain."
          />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel editor keuntungan custom per produk Digiflazz"
            className="nata-table-wrap"
          >
            <table className="nata-table nata-table-stackable">
              <thead>
                <tr>
                  <th>Produk & Sumber Harga</th>
                  <th>{hasAnyCostKnown ? "Modal Digiflazz" : "Dasar Shared"}</th>
                  <th>Mode & Nilai Keuntungan</th>
                  <th>Harga Jual & Laba</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pagedSkus.map((s) => {
                  const isDirty = Boolean(drafts[s.buyer_sku_code]);
                  const d = currentRuleDraftOf(s);
                  const baseRef = baseRefOf(s);
                  const preview = previewPriceOf(s, d);
                  const srcMeta = SOURCE_META[s.profit_source] ?? SOURCE_META.global_default;
                  const isLoss =
                    baseRef > 0 &&
                    (preview.profit < 0 || (Boolean(s.cost_known) && preview.profit <= 0));
                  const isThin =
                    !isLoss &&
                    defaultMargin.minProfitIdr > 0 &&
                    (Boolean(s.cost_known) || d.mode !== "default") &&
                    preview.profit < defaultMargin.minProfitIdr;

                  return (
                    <tr
                      key={s.buyer_sku_code}
                      className={isDirty ? "bg-[var(--na-warn-bg)]/45" : undefined}
                    >
                      <td data-label="Produk">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--nata-text)]">
                            {s.display_name}
                          </span>
                          {s.active === false ? (
                            <NataAdminStatusBadge label="Tersembunyi" tone="bad" />
                          ) : null}
                          {s.badge_text ? (
                            <NataAdminStatusBadge label={s.badge_text} tone="warning" />
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="nata-mono text-[11px] text-[var(--nata-muted)]">
                            {s.buyer_sku_code} · {s.brand}
                          </span>
                          <NataAdminStatusBadge label={srcMeta.label} tone={srcMeta.tone} />
                          {s.health !== "ready" ? (
                            <NataAdminStatusBadge value={s.health} />
                          ) : null}
                        </div>
                      </td>

                      <td data-label="Dasar" className="nata-mono text-xs text-[var(--nata-text)]">
                        <div>{formatIdr(baseRef)}</div>
                        <div className="text-[10px] text-[var(--nata-muted)]">
                          {s.cost_known ? "Modal API" : "Dasar Shared"}
                        </div>
                      </td>

                      <td data-label="Atur Keuntungan">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Mode keuntungan ${s.display_name}`}
                            value={d.mode}
                            onChange={(e) =>
                              updateRowDraft(s, { mode: e.target.value as NataProfitMode })
                            }
                            className="nata-input !min-h-9 !w-auto !py-1 !pl-2 !pr-7 !text-xs"
                          >
                            <option value="default">Default</option>
                            <option value="fixed">+Rp Untung</option>
                            <option value="percent">+% Untung</option>
                            <option value="manual">Harga Manual</option>
                          </select>

                          {d.mode !== "default" ? (
                            <input
                              type="number"
                              aria-label={`Nilai keuntungan ${s.display_name}`}
                              min={d.mode === "manual" ? 500 : 0}
                              step={d.mode === "percent" ? "0.1" : "50"}
                              value={d.value}
                              onChange={(e) => updateRowDraft(s, { value: e.target.value })}
                              className="nata-input nata-mono !min-h-9 !w-28 !px-2.5 !py-1 !text-xs"
                            />
                          ) : null}

                          <div className="flex items-center gap-1">
                            {[200, 500, 1000].map((step) => (
                              <button
                                key={step}
                                type="button"
                                onClick={() => nudgeRowProfit(s, step)}
                                title={`Naikkan harga +Rp${step.toLocaleString("id-ID")}`}
                                className="rounded-md border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-2 py-1 text-[10px] font-bold text-[var(--nata-text)] hover:border-[var(--nata-accent)] hover:text-[var(--nata-rose)]"
                              >
                                +{step === 1000 ? "1rb" : step}
                              </button>
                            ))}
                          </div>
                        </div>
                      </td>

                      <td data-label="Harga & Laba">
                        <div className="nata-mono text-xs font-extrabold text-[var(--nata-text)]">
                          {formatIdr(preview.sell)}
                        </div>
                        <div
                          className={`nata-mono mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold ${
                            isLoss
                              ? "na-ink-bad"
                              : isThin
                                ? "na-ink-warn"
                                : preview.profit > 0
                                  ? "na-ink-good"
                                  : "text-[var(--nata-muted)]"
                          }`}
                        >
                          {isLoss ? <AlertTriangle aria-hidden className="size-3" /> : null}
                          {!s.cost_known && preview.profit === 0
                            ? "Harga dasar (+Rp0)"
                            : `${preview.profit >= 0 ? `+${formatIdr(preview.profit)}` : formatIdr(preview.profit)} (${preview.pct}%)`}
                        </div>
                      </td>

                      <td data-label="Aksi">
                        <div className="flex items-center gap-1.5">
                          {isDirty ? (
                            <>
                              <button
                                type="button"
                                disabled={savingSku === s.buyer_sku_code || busy}
                                onClick={() => void handleSaveSingleRow(s)}
                                className="nata-btn-primary !min-h-9 !px-3 !py-1 !text-xs"
                              >
                                {savingSku === s.buyer_sku_code ? (
                                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                                ) : (
                                  "Simpan"
                                )}
                              </button>
                              <button
                                type="button"
                                aria-label={`Batalkan edit ${s.display_name}`}
                                onClick={() =>
                                  setDrafts((cur) => {
                                    const next = { ...cur };
                                    delete next[s.buyer_sku_code];
                                    return next;
                                  })
                                }
                                className="nata-btn-secondary !min-h-9 !px-2 !py-1 !text-xs"
                              >
                                <X aria-hidden className="size-3.5" />
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            disabled={savingSku === s.buyer_sku_code || busy}
                            onClick={() => void handleQuickToggleActive(s)}
                            title={
                              s.active === false
                                ? "Tayangkan produk ini di etalase NataGamestore"
                                : "Sembunyikan produk ini dari etalase NataGamestore"
                            }
                            className="nata-btn-secondary !min-h-9 !px-2.5 !py-1 !text-xs"
                          >
                            {s.active === false ? "Tayangkan" : "Sembunyikan"}
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal(s)}
                            className="nata-btn-secondary !min-h-9 !px-2.5 !py-1 !text-xs"
                          >
                            Detail
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nata-border)] pt-3 text-xs text-[var(--nata-muted)]">
            <span>
              Menampilkan {(safePage - 1) * PAGE_SIZE + 1} sampai{" "}
              {Math.min(safePage * PAGE_SIZE, filteredSkus.length)} dari {filteredSkus.length} produk
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="nata-btn-secondary !min-h-9 !px-3 !text-xs"
              >
                Sebelumnya
              </button>
              <span className="nata-mono px-2 font-bold text-[var(--nata-text)]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="nata-btn-secondary !min-h-9 !px-3 !text-xs"
              >
                Berikutnya
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Sticky Floating Batch Save Bar */}
      {dirtyCodes.length > 0 ? (
        <div role="region" aria-label="Simpan perubahan harga produk" className="na-sticky-savebar">
          <div className="text-xs">
            <strong className="text-sm text-white">
              {dirtyCodes.length} produk memiliki perubahan harga belum disimpan
            </strong>
            <div className="text-[11px] text-[#9AA3B2]">
              Perubahan langsung tayang di etalase toko dan tetap terjaga saat sinkronisasi Digiflazz.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrafts({})}
              disabled={busy}
              className="inline-flex min-h-10 items-center rounded-lg border border-white/15 bg-white/10 px-3.5 text-xs font-bold text-white hover:bg-white/15"
            >
              Batalkan Semua
            </button>
            <button
              type="button"
              onClick={handleSaveAllDrafts}
              disabled={busy}
              className="nata-btn-primary !min-h-10 !px-4 !text-xs"
            >
              {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : null}
              Simpan Semua ({dirtyCodes.length})
            </button>
          </div>
        </div>
      ) : null}

      {/* Detail Modal Lanjutan per SKU */}
      <NataNativeDialog
        open={Boolean(detailSku)}
        onClose={() => setDetailSku(null)}
        title={`Pengaturan Lengkap SKU ${detailSku?.buyer_sku_code ?? ""}`}
        wide
      >
        {detailSku ? (
          <form onSubmit={handleSaveDetailModal} className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3.5 sm:grid-cols-3 text-xs">
              <div>
                <div className="text-[var(--nata-muted)]">
                  {detailSku.cost_known ? "Modal API Digiflazz" : "Harga Dasar Shared"}
                </div>
                <div className="nata-mono mt-0.5 text-sm font-extrabold text-[var(--nata-text)]">
                  {formatIdr(baseRefOf(detailSku))}
                </div>
              </div>
              <div>
                <div className="text-[var(--nata-muted)]">Harga Jual Hasil Hitung</div>
                <div className="nata-mono mt-0.5 text-sm font-extrabold text-[var(--nata-text)]">
                  {detailPreview ? formatIdr(detailPreview.sell) : "-"}
                </div>
              </div>
              <div>
                <div className="text-[var(--nata-muted)]">Estimasi Keuntungan Anda</div>
                <div
                  className={`nata-mono mt-0.5 text-sm font-extrabold ${
                    detailPreview && detailPreview.profit > 0 ? "na-ink-good" : "na-ink-bad"
                  }`}
                >
                  {detailPreview
                    ? `${detailPreview.profit >= 0 ? "+" : ""}${formatIdr(detailPreview.profit)} (${detailPreview.pct}%)`
                    : "-"}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <NataAdminField label="Mode Keuntungan">
                {({ id }) => (
                  <select
                    id={id}
                    value={detailMode}
                    onChange={(e) => setDetailMode(e.target.value as NataProfitMode)}
                    className="nata-input !text-xs"
                  >
                    <option value="default">Ikuti Default / Brand</option>
                    <option value="fixed">Untung Nominal (+Rp)</option>
                    <option value="percent">Untung Persen (+%)</option>
                    <option value="manual">Harga Jual Manual (Rp)</option>
                  </select>
                )}
              </NataAdminField>
              <NataAdminField
                label={
                  detailMode === "percent"
                    ? "Nilai Persen (%)"
                    : detailMode === "manual"
                      ? "Harga Jual Akhir (Rp)"
                      : "Nominal Untung (Rp)"
                }
              >
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    disabled={detailMode === "default"}
                    min={detailMode === "manual" ? 500 : 0}
                    step={detailMode === "percent" ? "0.1" : "50"}
                    value={detailMode === "default" ? "0" : detailValue}
                    onChange={(e) => setDetailValue(e.target.value)}
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Pembulatan">
                {({ id }) => (
                  <select
                    id={id}
                    disabled={detailMode === "default" || detailMode === "manual"}
                    value={detailRound}
                    onChange={(e) => setDetailRound(Number(e.target.value) as NataProfitRoundStep)}
                    className="nata-input !text-xs"
                  >
                    <option value={1}>Rp1 (Tanpa bulat)</option>
                    <option value={100}>Rp100</option>
                    <option value={500}>Rp500</option>
                    <option value={1000}>Rp1.000</option>
                  </select>
                )}
              </NataAdminField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <NataAdminField label="Nama Tampilan Produk">
                {({ id }) => (
                  <input
                    id={id}
                    value={detailName}
                    onChange={(e) => setDetailName(e.target.value)}
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Harga Coret / Promo (Opsional)">
                {({ id }) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    value={detailStrike}
                    onChange={(e) => setDetailStrike(e.target.value)}
                    placeholder="Harus lebih besar dari harga jual"
                    className="nata-input nata-mono !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Sub-Grup Kategori">
                {({ id }) => (
                  <input
                    id={id}
                    value={detailSubGroup}
                    onChange={(e) => setDetailSubGroup(e.target.value)}
                    placeholder="Contoh: Membership & Pass"
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
              <NataAdminField label="Badge Label (Opsional)">
                {({ id }) => (
                  <input
                    id={id}
                    value={detailBadge}
                    onChange={(e) => setDetailBadge(e.target.value)}
                    placeholder="Terlaris / Hemat"
                    className="nata-input !text-xs"
                  />
                )}
              </NataAdminField>
            </div>

            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={detailActive}
                onChange={(e) => setDetailActive(e.target.checked)}
                className="h-4 w-4 accent-[var(--nata-accent)]"
              />
              Tampilkan produk ini di Storefront NataGamestore
            </label>

            <div className="flex justify-end gap-2 border-t border-[var(--nata-border)] pt-3">
              <button
                type="button"
                onClick={() => setDetailSku(null)}
                className="nata-btn-secondary !text-xs"
              >
                Batal
              </button>
              <button type="submit" disabled={busy} className="nata-btn-primary !text-xs">
                {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : null}
                Simpan Pengaturan SKU
              </button>
            </div>
          </form>
        ) : null}
      </NataNativeDialog>
    </div>
  );
}
