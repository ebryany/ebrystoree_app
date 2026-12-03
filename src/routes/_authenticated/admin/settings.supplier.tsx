import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Store,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  SearchField,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { ImageUploader } from "@/components/admin/image-uploader";
import { LhieResellerPanel } from "@/components/admin/lhie-reseller-panel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  loadLhieAdmin,
  updateLhieAdmin,
  type LhieAdminCommand,
  type LhieCatalogItem,
  type LhieMappingItem,
} from "@/lib/lhie-admin.functions";
import { calculateMarginMetrics, type MarginMode, type RoundStep } from "@/lib/lhie-margin";
import { computeAutoResellerPricing } from "@/lib/reseller-pricing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/settings/supplier")({
  head: () => ({ meta: [{ title: "Supplier Lhie Store | Admin Ebrystore" }] }),
  component: SupplierSettings,
});

type MainTab = "catalog" | "queue" | "reseller" | "connection";
type CatalogFilter = "all" | "eligible" | "mapped" | "unmapped" | "unavailable";

const TABS: { id: MainTab; label: string }[] = [
  { id: "catalog", label: "Katalog & Kalkulator" },
  { id: "queue", label: "Antrean & Laba" },
  { id: "reseller", label: "Katalog Reseller" },
  { id: "connection", label: "Koneksi & API Key" },
];

const JOB_LABEL: Record<string, string> = {
  awaiting_approval: "Menunggu persetujuan",
  approved: "Disetujui, menunggu worker",
  processing: "Sudah dibeli, menunggu hasil",
  review: "Perlu diperiksa",
};

const REASON_LABELS: Record<string, string> = {
  price_changed: "Lhie menolak harga sebelumnya. Periksa nominal baru.",
  local_access_hold: "Pembayaran, refund, atau hak akses pesanan menahan pengiriman.",
  supplier_lifecycle_hold: "Status pesanan di Lhie memerlukan pemeriksaan.",
  delivery_pending: "Lhie belum menyerahkan hasil.",
  insufficient_funds: "Saldo reseller IDR tidak mencukupi.",
  stock_conflict: "Stok Lhie berubah sebelum pembelian diterima.",
  transport: "Sambungan terputus. Hasil debit belum pasti.",
  quote_expired: "Kutipan tidak lagi berlaku. Cek nominal baru.",
  credential_changed: "Konfigurasi akses Lhie berubah. Periksa pesanan sebelum melanjutkan.",
  replay_window_elapsed: "Batas pengulangan otomatis tercapai. Rekonsiliasi debit di Lhie.",
  auto_approve_cap_exceeded:
    "Nominal modal melebihi batas auto-buy otomatis. Perlu persetujuan manual admin.",
  supplier_unavailable:
    "Produk sedang tidak tersedia di Lhie Store. Sistem mencoba ulang otomatis.",
};

const ROUND_STEPS: { value: RoundStep; label: string }[] = [
  { value: 1, label: "Tanpa pembulatan (Rp1)" },
  { value: 100, label: "Ke atas Rp100" },
  { value: 500, label: "Ke atas Rp500" },
  { value: 1000, label: "Ke atas Rp1.000" },
];

const SELECT_CLASS =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function rupiah(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Rp0";
  try {
    const num = typeof value === "number" ? BigInt(Math.round(value)) : BigInt(value);
    const sign = num < 0n ? "-" : "";
    const abs = num < 0n ? -num : num;
    return `${sign}Rp${abs.toLocaleString("id-ID")}`;
  } catch {
    return "Rp0";
  }
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Belum ada data";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function parseIntSafe(raw: string, fallback = 0): number {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return fallback;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseFloatSafe(raw: string, fallback = 0): number {
  const normalized = raw.replace(",", ".").replace(/[^0-9.]/g, "");
  if (!normalized) return fallback;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isFreshCheck(checkedAt: string | null | undefined): boolean {
  if (!checkedAt) return false;
  const time = new Date(checkedAt).getTime();
  return Number.isFinite(time) && Date.now() - time < 5 * 60 * 1000;
}

function catalogCostIdr(item: LhieCatalogItem): number | null {
  if (!item.idr_eligible || !item.idr_total) return null;
  const parsed = Number.parseInt(item.idr_total, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function catalogStockReady(item: LhieCatalogItem): boolean {
  return (
    item.is_available &&
    item.quantity_available &&
    (item.stock_available === null || item.stock_available > 0) &&
    catalogCostIdr(item) !== null
  );
}

function resolveCatalogPricing(
  item: LhieCatalogItem,
  overrideRaw: string | undefined,
  globalConfig: {
    mode: MarginMode;
    marginValue: number;
    roundTo: RoundStep;
    adminFeeIdr: number;
    gatewayFeePercent: number;
    costBufferPercent: number;
    quantity?: number;
  },
) {
  const cost = catalogCostIdr(item);
  const trimmedOverride = overrideRaw?.trim() ?? "";
  const hasTypedOverride = trimmedOverride !== "";
  const typedPrice = hasTypedOverride ? parseIntSafe(trimmedOverride, 0) : 0;

  let effectiveMode: MarginMode = globalConfig.mode;
  let effectiveMarginValue = globalConfig.marginValue;
  let source: "typed" | "saved_custom" | "global" = "global";

  if (hasTypedOverride) {
    effectiveMode = "custom";
    effectiveMarginValue = typedPrice;
    source = "typed";
  } else if (item.mapped_margin_mode === "custom" && item.mapped_selling_price) {
    const savedPrice = parseIntSafe(item.mapped_selling_price, 0);
    if (savedPrice > 0) {
      effectiveMode = "custom";
      effectiveMarginValue = savedPrice;
      source = "saved_custom";
    }
  }

  const metrics =
    cost !== null
      ? calculateMarginMetrics({
          costIdr: cost,
          mode: effectiveMode,
          marginValue: effectiveMarginValue,
          roundTo: globalConfig.roundTo,
          adminFeeIdr: globalConfig.adminFeeIdr,
          gatewayFeePercent: globalConfig.gatewayFeePercent,
          costBufferPercent: globalConfig.costBufferPercent,
          quantity: globalConfig.quantity ?? 1,
        })
      : null;

  const globalSuggested =
    cost !== null
      ? calculateMarginMetrics({
          costIdr: cost,
          mode: globalConfig.mode,
          marginValue: globalConfig.marginValue,
          roundTo: globalConfig.roundTo,
          adminFeeIdr: globalConfig.adminFeeIdr,
          gatewayFeePercent: globalConfig.gatewayFeePercent,
          costBufferPercent: globalConfig.costBufferPercent,
          quantity: 1,
        })
      : null;

  const inlineDirty =
    hasTypedOverride &&
    typedPrice > 0 &&
    cost !== null &&
    typedPrice >= cost &&
    String(typedPrice) !== (item.mapped_selling_price ?? "");

  return {
    cost,
    effectiveMode,
    effectiveMarginValue,
    source,
    metrics,
    globalSuggested,
    hasTypedOverride,
    inlineDirty,
  };
}

interface PublishDraft {
  lhieProductId: string;
  lhieName: string;
  costIdr: number;
  stockAvailable: number | null;
  targetMode: "new" | "existing";
  existingProductId: string;
  name: string;
  shortDescription: string;
  thumbnailUrl: string;
  categoryId: string;
  marginMode: MarginMode;
  marginValue: number;
  roundTo: RoundStep;
  costBufferPercent: number;
  gatewayFeePercent: number;
  maxCostOverride: string;
  publishNow: boolean;
  isUpdatingMapped: boolean;
  alsoOpenReseller: boolean;
  resellerCostOverride: string;
  resellerMinPriceOverride: string;
}

function SupplierSettings() {
  const queryClient = useQueryClient();
  const view = useServerFn(loadLhieAdmin);
  const update = useServerFn(updateLhieAdmin);
  const canManage = useCan("settings.manage");
  const canVerify = useCan("payments.verify");
  const canCreateProduct = useCan("products.create");
  const canUpdateProduct = useCan("products.update");
  const allowed = canManage && canVerify;

  const dashboard = useQuery({
    queryKey: ["admin-lhie"],
    enabled: allowed,
    queryFn: () => view({}),
  });

  const [activeTab, setActiveTab] = useState<MainTab>("catalog");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [notice, setNotice] = useState<{ text: string; failed?: boolean }>();
  const [quote, setQuote] = useState<{ orderId: string; total: string }>();
  const [wallet, setWallet] = useState<string>();

  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyError, setKeyError] = useState<string>();
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const apiKeyRef = useRef<HTMLInputElement>(null);

  const [autoDraft, setAutoDraft] = useState<{ enabled: boolean; maxInput: string } | null>(null);
  const [autoCapError, setAutoCapError] = useState<string>();
  const autoCapRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>("all");
  const [marginMode, setMarginMode] = useState<MarginMode>("percent");
  const [marginInput, setMarginInput] = useState("20");
  const [roundTo, setRoundTo] = useState<RoundStep>(500);
  const [costBufferInput, setCostBufferInput] = useState("5");
  const [gatewayFeeInput, setGatewayFeeInput] = useState("0.7");
  const [simQtyInput, setSimQtyInput] = useState("10");
  const [manualSimCostInput, setManualSimCostInput] = useState("25000");
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null);
  const [customPriceOverrides, setCustomPriceOverrides] = useState<Record<string, string>>({});

  const [publishDraft, setPublishDraft] = useState<PublishDraft | null>(null);
  const [publishError, setPublishError] = useState<string>();
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<LhieMappingItem | null>(null);

  const marginNumeric =
    marginMode === "percent" ? parseFloatSafe(marginInput, 0) : parseIntSafe(marginInput, 0);
  const bufferRate = Math.min(100, Math.max(0, parseFloatSafe(costBufferInput, 5)));
  const gatewayRate = Math.min(50, Math.max(0, parseFloatSafe(gatewayFeeInput, 0)));
  const simQuantity = Math.max(1, parseIntSafe(simQtyInput, 10));
  const manualSimCost = parseIntSafe(manualSimCostInput, 25000);

  const command = useMutation({
    mutationFn: (data: LhieAdminCommand) => update({ data }),
    onMutate: (data) => {
      setNotice(undefined);
      if (
        data.action === "quote" ||
        data.action === "pause" ||
        data.action === "toggle_connection" ||
        data.action === "clear_key"
      ) {
        setQuote(undefined);
      }
      if (
        data.action === "connection" ||
        data.action === "save_key" ||
        data.action === "clear_key" ||
        data.action === "toggle_connection"
      ) {
        setWallet(undefined);
      }
    },
    onSuccess: async (res, input) => {
      if (!res.ok) {
        setNotice({ text: res.error, failed: true });
        if (input.action === "approve") setQuote(undefined);
        if (input.action === "publish_product") setPublishError(res.error);
        return;
      }
      if (res.action === "connection") {
        const { amount, available, frozen } = res.wallet;
        setWallet(
          `${amount === null ? "Saldo tidak tersedia" : rupiah(amount)}${frozen ? " · Dompet dibekukan" : !available && amount !== null ? " · Dompet tidak aktif" : ""}`,
        );
        setNotice({ text: "Koneksi Lhie Store berhasil. Tidak ada saldo yang terpotong." });
      } else if (res.action === "fetch_catalog") {
        setNotice({
          text: `${res.count} produk dari Lhie Store berhasil dimuat dan disimpan ke katalog admin.`,
        });
        await dashboard.refetch();
        await queryClient.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
      } else if (res.action === "publish_product" && input.action === "publish_product") {
        setPublishDraft(null);
        setPublishError(undefined);
        setCustomPriceOverrides((prev) => {
          if (!(input.lhieProductId in prev)) return prev;
          const next = { ...prev };
          delete next[input.lhieProductId];
          return next;
        });
        const suffix = res.resellerOpened
          ? " serta dibuka di Katalog Reseller."
          : res.resellerWarning
            ? `. ${res.resellerWarning}`
            : ".";
        setNotice({
          text: `Produk "${input.name}" berhasil disimpan dan dihubungkan ke SKU Lhie #${input.lhieProductId}${suffix}`,
          failed: Boolean(res.resellerWarning),
        });
        await dashboard.refetch();
        await queryClient.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
      } else if (res.action === "set_auto_approve") {
        setAutoDraft(null);
        setAutoCapError(undefined);
        setNotice({
          text: res.autoApprove
            ? res.maxIdr
              ? `Mode Full Otomatis aktif dengan batas modal maksimal ${rupiah(res.maxIdr)} per pesanan.`
              : "Mode Full Otomatis aktif: pesanan lunas langsung dibeli dan dikirim tanpa konfirmasi admin."
            : "Mode Persetujuan Manual aktif: pesanan baru menunggu persetujuan admin sebelum dibeli ke Lhie.",
        });
        await dashboard.refetch();
      } else if (res.action === "toggle_mapping") {
        setRemoveTarget(null);
        setNotice({
          text: res.removed
            ? "Mapping produk berhasil dilepas dari Lhie Store."
            : res.active
              ? "Produk Lhie diaktifkan kembali untuk pembelian otomatis."
              : "Produk Lhie dinonaktifkan sementara dari etalase kode otomatis.",
        });
        await dashboard.refetch();
      } else if (res.action === "availability") {
        if (res.upstreamFailed) {
          setNotice({
            text: "Gagal memeriksa SKU ke Lhie. Status ketersediaan ditandai belum tersedia.",
            failed: true,
          });
        } else if (res.available && res.total) {
          setNotice({
            text: `SKU tersedia untuk pembelian IDR dengan modal ${rupiah(res.total)}.`,
          });
        } else if (res.total) {
          setNotice({
            text: `Modal Lhie ${rupiah(res.total)} melebihi batas modal saat ini.`,
            failed: true,
          });
        } else {
          setNotice({
            text: "SKU sedang tidak tersedia untuk pembelian IDR di Lhie.",
            failed: true,
          });
        }
        await dashboard.refetch();
      } else if (res.action === "quote") {
        setQuote(res);
        setNotice({ text: "Kutipan siap. Periksa nominal sebelum menyetujui debit." });
      } else {
        setQuote(undefined);
        if (input.action === "save_key") {
          setApiKey("");
          setShowKey(false);
          setKeyError(undefined);
          setNotice({
            text: "API key Lhie Store disimpan terenkripsi dan koneksi diaktifkan.",
          });
        } else if (input.action === "clear_key") {
          setApiKey("");
          setShowKey(false);
          setClearDialogOpen(false);
          setNotice({ text: "API key dihapus dan koneksi dinonaktifkan." });
        } else if (input.action === "toggle_connection") {
          setNotice({
            text: input.enabled
              ? "Koneksi Lhie Store diaktifkan."
              : "Koneksi Lhie Store dinonaktifkan dan pembelian dijeda.",
          });
        } else {
          setNotice({
            text:
              input.action === "approve"
                ? "Debit disetujui. Worker akan memproses pesanan."
                : "Pengaturan supplier disimpan.",
          });
        }
        await dashboard.refetch();
      }
    },
    onError: () => {
      setClearDialogOpen(false);
      setRemoveTarget(null);
      setNotice({
        text: "Hasil tindakan belum diketahui. Muat ulang data sebelum mencoba lagi.",
        failed: true,
      });
    },
  });

  const result = dashboard.data;
  const catalog = useMemo(() => (result?.ok ? result.state.catalog : []), [result]);
  const mappings = result?.ok ? result.state.mappings : [];
  const categories = result?.ok ? result.state.categories : [];
  const platformProducts = result?.ok ? result.state.platformProducts : [];
  const adminFee = result?.ok ? result.state.adminFee : 0;

  const selectedCatalogItem = useMemo(() => {
    if (catalog.length === 0) return null;
    if (selectedSkuId) {
      const match = catalog.find((item) => item.lhie_product_id === selectedSkuId);
      if (match) return match;
    }
    return catalog.find((item) => catalogCostIdr(item) !== null) ?? catalog[0] ?? null;
  }, [catalog, selectedSkuId]);

  const selectedPricing = useMemo(() => {
    if (!selectedCatalogItem) return null;
    return resolveCatalogPricing(
      selectedCatalogItem,
      customPriceOverrides[selectedCatalogItem.lhie_product_id],
      {
        mode: marginMode,
        marginValue: marginNumeric,
        roundTo,
        adminFeeIdr: adminFee,
        gatewayFeePercent: gatewayRate,
        costBufferPercent: bufferRate,
        quantity: simQuantity,
      },
    );
  }, [
    selectedCatalogItem,
    customPriceOverrides,
    marginMode,
    marginNumeric,
    roundTo,
    adminFee,
    gatewayRate,
    bufferRate,
    simQuantity,
  ]);

  const effectiveSimCost = selectedCatalogItem
    ? (catalogCostIdr(selectedCatalogItem) ?? manualSimCost)
    : manualSimCost;

  const simMetrics = useMemo(() => {
    if (selectedPricing?.metrics) return selectedPricing.metrics;
    return calculateMarginMetrics({
      costIdr: effectiveSimCost,
      mode: marginMode,
      marginValue: marginNumeric,
      roundTo,
      adminFeeIdr: adminFee,
      gatewayFeePercent: gatewayRate,
      costBufferPercent: bufferRate,
      quantity: simQuantity,
    });
  }, [
    selectedPricing,
    effectiveSimCost,
    marginMode,
    marginNumeric,
    roundTo,
    adminFee,
    gatewayRate,
    bufferRate,
    simQuantity,
  ]);

  const filteredCatalog = useMemo(() => {
    const query = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (catalogFilter === "eligible" && !catalogStockReady(item)) return false;
      if (catalogFilter === "mapped" && !item.mapped_product_id) return false;
      if (catalogFilter === "unmapped" && item.mapped_product_id) return false;
      if (catalogFilter === "unavailable" && catalogStockReady(item)) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        (item.plan_label ?? "").toLowerCase().includes(query) ||
        item.lhie_product_id.includes(query) ||
        (item.mapped_name ?? "").toLowerCase().includes(query)
      );
    });
  }, [catalog, catalogFilter, search]);

  const catalogCounts = useMemo(() => {
    let eligible = 0;
    let mapped = 0;
    let unmapped = 0;
    let unavailable = 0;
    for (const item of catalog) {
      if (catalogStockReady(item)) eligible += 1;
      else unavailable += 1;
      if (item.mapped_product_id) mapped += 1;
      else unmapped += 1;
    }
    return { all: catalog.length, eligible, mapped, unmapped, unavailable };
  }, [catalog]);

  const lastFetchedAt = useMemo(() => {
    let latest = "";
    for (const item of catalog) {
      if (item.fetched_at > latest) latest = item.fetched_at;
    }
    return latest || null;
  }, [catalog]);

  if (!allowed) {
    return <ForbiddenState permission={canManage ? "payments.verify" : "settings.manage"} />;
  }
  if (dashboard.isPending) return <AdminLoading label="Memuat pusat supplier Lhie Store..." />;
  if (!result?.ok) {
    return (
      <div className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-6">
        <p role="alert" className="text-sm font-medium text-destructive">
          {result?.error ?? "Pengaturan supplier tidak dapat dimuat."}
        </p>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void dashboard.refetch()}
        >
          Muat ulang
        </Button>
      </div>
    );
  }

  const {
    state,
    configured,
    schemaReady,
    multiProductReady,
    autoApproveReady,
    encryptionReady,
    keyUnreadable,
  } = result;
  const activeReadyCount = mappings.filter((m) => m.active && m.available).length;
  const awaitingCount = state.jobs.filter((j) => j.state === "awaiting_approval").length;
  const reviewCount = state.jobs.filter((j) => j.state === "review").length;
  const effectiveAutoApprove = autoDraft ? autoDraft.enabled : state.autoApprove;
  const effectiveAutoMaxInput = autoDraft ? autoDraft.maxInput : (state.autoApproveMaxIdr ?? "");

  function saveAutoApprove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = effectiveAutoMaxInput.trim();
    if (raw === "") {
      setAutoCapError(undefined);
      command.mutate({
        action: "set_auto_approve",
        autoApprove: effectiveAutoApprove,
        clearMax: true,
      });
      return;
    }
    if (!/^[0-9.]+$/.test(raw)) {
      setAutoCapError("Masukkan nominal bulat dalam Rupiah tanpa huruf atau simbol.");
      autoCapRef.current?.focus();
      return;
    }
    const parsed = parseIntSafe(raw, 0);
    if (parsed <= 0 || parsed > 1_000_000_000) {
      setAutoCapError("Batas nominal harus antara Rp1 sampai Rp1.000.000.000.");
      autoCapRef.current?.focus();
      return;
    }
    setAutoCapError(undefined);
    command.mutate({
      action: "set_auto_approve",
      autoApprove: effectiveAutoApprove,
      maxIdr: parsed,
    });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = TABS.length - 1;
    if (nextIdx !== null) {
      event.preventDefault();
      setActiveTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  function handleFetchCatalogClick() {
    if (!configured) {
      setActiveTab("connection");
      setNotice({
        text: "Simpan dan aktifkan API key Lhie Store terlebih dahulu sebelum menarik katalog produk.",
        failed: true,
      });
      setTimeout(() => apiKeyRef.current?.focus(), 60);
      return;
    }
    command.mutate({ action: "fetch_catalog" });
  }

  function setInlineCustomPrice(skuId: string, value: string) {
    setCustomPriceOverrides((prev) => {
      if (value === "") {
        if (!(skuId in prev)) return prev;
        const next = { ...prev };
        delete next[skuId];
        return next;
      }
      return { ...prev, [skuId]: value };
    });
  }

  function quickSaveInlinePrice(item: LhieCatalogItem) {
    if (!item.mapped_product_id) {
      openPublishDialogFromCatalog(item);
      return;
    }
    if (!canUpdateProduct) {
      setNotice({ text: "Anda memerlukan izin mengubah produk (products.update).", failed: true });
      return;
    }
    const resolved = resolveCatalogPricing(item, customPriceOverrides[item.lhie_product_id], {
      mode: marginMode,
      marginValue: marginNumeric,
      roundTo,
      adminFeeIdr: adminFee,
      gatewayFeePercent: gatewayRate,
      costBufferPercent: bufferRate,
      quantity: 1,
    });
    if (!resolved.cost || !resolved.metrics || resolved.metrics.sellingPrice <= 0) {
      setNotice({ text: "Masukkan harga jual manual lebih dari Rp0.", failed: true });
      return;
    }
    if (resolved.metrics.sellingPrice < resolved.cost) {
      setNotice({
        text: `Harga jual ${rupiah(resolved.metrics.sellingPrice)} lebih rendah dari modal Lhie ${rupiah(resolved.cost)}.`,
        failed: true,
      });
      return;
    }
    const existingMapping = mappings.find((m) => m.product_id === item.mapped_product_id);
    const maxCost = Math.min(
      resolved.metrics.sellingPrice,
      Math.max(
        resolved.cost,
        parseIntSafe(item.mapped_max_cost_idr ?? "0", resolved.metrics.recommendedMaxCost),
      ),
    );
    command.mutate({
      action: "publish_product",
      lhieProductId: item.lhie_product_id,
      name: (item.mapped_name ?? item.name).slice(0, 120),
      sellingPrice: resolved.metrics.sellingPrice,
      maxCostIdr: maxCost,
      marginMode: "custom",
      marginValue: resolved.metrics.sellingPrice,
      categoryId: existingMapping?.category_id ?? null,
      existingProductId: item.mapped_product_id,
      publishNow: (item.mapped_status ?? "published") === "published",
    });
  }

  function openPublishDialogFromCatalog(item: LhieCatalogItem) {
    const resolved = resolveCatalogPricing(item, customPriceOverrides[item.lhie_product_id], {
      mode: marginMode,
      marginValue: marginNumeric,
      roundTo,
      adminFeeIdr: adminFee,
      gatewayFeePercent: gatewayRate,
      costBufferPercent: bufferRate,
      quantity: 1,
    });
    const cost = resolved.cost ?? 0;
    const savedMode =
      resolved.source !== "global" ? "custom" : (item.mapped_margin_mode ?? marginMode);
    const savedVal =
      resolved.source !== "global"
        ? resolved.effectiveMarginValue
        : item.mapped_margin_value !== null
          ? parseIntSafe(item.mapped_margin_value, 0)
          : marginNumeric;
    const displayName =
      item.mapped_name ??
      (item.plan_label && !item.name.toLowerCase().includes(item.plan_label.toLowerCase())
        ? `${item.name} (${item.plan_label})`
        : item.name);

    const existingMapping = mappings.find((m) => m.product_id === item.mapped_product_id);
    const defaultCategory = existingMapping?.category_id ?? categories[0]?.id ?? "";
    const preview = calculateMarginMetrics({
      costIdr: cost > 0 ? cost : manualSimCost,
      mode: savedMode,
      marginValue: savedVal,
      roundTo,
      adminFeeIdr: adminFee,
      gatewayFeePercent: gatewayRate,
      costBufferPercent: bufferRate,
      quantity: 1,
    });

    const maxCostInit =
      item.mapped_max_cost_idr ?? String(preview.recommendedMaxCost || cost || 1000);
    const autoReseller = computeAutoResellerPricing(parseIntSafe(maxCostInit, cost || 1000), {
      bufferBps: 0,
      markupBps: 1500,
    });

    setPublishError(undefined);
    setUploadingThumb(false);
    setPublishDraft({
      lhieProductId: item.lhie_product_id,
      lhieName: item.name,
      costIdr: cost,
      stockAvailable: item.stock_available,
      targetMode: item.mapped_product_id ? "existing" : "new",
      existingProductId: item.mapped_product_id ?? platformProducts[0]?.id ?? "",
      name: displayName.slice(0, 120),
      shortDescription: `Produk kode digital resmi (${item.plan_label ?? "Aktivasi instan"}).`,
      thumbnailUrl: item.mapped_thumbnail_url ?? existingMapping?.thumbnail_url ?? "",
      categoryId: defaultCategory,
      marginMode: savedMode,
      marginValue: savedVal,
      roundTo,
      costBufferPercent: bufferRate,
      gatewayFeePercent: gatewayRate,
      maxCostOverride: maxCostInit,
      publishNow: item.mapped_status ? item.mapped_status === "published" : true,
      isUpdatingMapped: Boolean(item.mapped_product_id),
      alsoOpenReseller: false,
      resellerCostOverride:
        autoReseller.resellerCostIdr > 0 ? String(autoReseller.resellerCostIdr) : "",
      resellerMinPriceOverride: "",
    });
  }

  function openPublishDialogFromMapping(mapped: LhieMappingItem) {
    const cost = mapped.current_cost_idr
      ? parseIntSafe(mapped.current_cost_idr, parseIntSafe(mapped.max_cost_idr, 10000))
      : parseIntSafe(mapped.max_cost_idr, 10000);
    const autoReseller = computeAutoResellerPricing(parseIntSafe(mapped.max_cost_idr, cost), {
      bufferBps: 0,
      markupBps: 1500,
    });
    setPublishError(undefined);
    setUploadingThumb(false);
    setPublishDraft({
      lhieProductId: mapped.lhie_product_id,
      lhieName: mapped.name,
      costIdr: cost,
      stockAvailable: mapped.supplier_stock ?? null,
      targetMode: "existing",
      existingProductId: mapped.product_id,
      name: mapped.name,
      shortDescription: "",
      thumbnailUrl: mapped.thumbnail_url ?? "",
      categoryId: mapped.category_id ?? categories[0]?.id ?? "",
      marginMode: mapped.margin_mode ?? "custom",
      marginValue:
        mapped.margin_value !== undefined
          ? parseIntSafe(mapped.margin_value, parseIntSafe(mapped.selling_price ?? "0"))
          : parseIntSafe(mapped.selling_price ?? "0"),
      roundTo,
      costBufferPercent: bufferRate,
      gatewayFeePercent: gatewayRate,
      maxCostOverride: mapped.max_cost_idr,
      publishNow: (mapped.product_status ?? "published") === "published",
      isUpdatingMapped: true,
      alsoOpenReseller: false,
      resellerCostOverride:
        autoReseller.resellerCostIdr > 0 ? String(autoReseller.resellerCostIdr) : "",
      resellerMinPriceOverride: "",
    });
  }

  function submitPublishDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!publishDraft || uploadingThumb) return;
    setPublishError(undefined);

    const trimmedName = publishDraft.name.trim();
    if (trimmedName.length < 3 || trimmedName.length > 120) {
      setPublishError("Nama produk harus terdiri dari 3 sampai 120 karakter.");
      return;
    }

    const baseCost =
      publishDraft.costIdr > 0
        ? publishDraft.costIdr
        : parseIntSafe(publishDraft.maxCostOverride, 0);
    const calc = calculateMarginMetrics({
      costIdr: baseCost,
      mode: publishDraft.marginMode,
      marginValue: publishDraft.marginValue,
      roundTo: publishDraft.roundTo,
      adminFeeIdr: adminFee,
      gatewayFeePercent: publishDraft.gatewayFeePercent,
      costBufferPercent: publishDraft.costBufferPercent,
      quantity: 1,
    });
    const maxCost = parseIntSafe(publishDraft.maxCostOverride, 0);
    if (calc.sellingPrice <= 0) {
      setPublishError("Harga jual harus lebih besar dari Rp0.");
      return;
    }
    if (maxCost <= 0) {
      setPublishError("Batas modal maksimal per unit harus lebih besar dari Rp0.");
      return;
    }
    if (maxCost > calc.sellingPrice) {
      setPublishError("Batas modal tidak boleh melebihi harga jual agar tidak rugi.");
      return;
    }
    if (publishDraft.targetMode === "existing" && !publishDraft.existingProductId) {
      setPublishError("Pilih produk kode platform yang akan dihubungkan.");
      return;
    }

    const isExisting = publishDraft.targetMode === "existing";
    if (isExisting && !canUpdateProduct) {
      setPublishError("Anda memerlukan izin mengubah produk (products.update).");
      return;
    }
    if (!isExisting && !canCreateProduct) {
      setPublishError("Anda memerlukan izin membuat produk baru (products.create).");
      return;
    }

    let resellerCostIdr: number | undefined;
    let resellerMinPriceIdr: number | null | undefined;
    if (publishDraft.alsoOpenReseller) {
      resellerCostIdr = parseIntSafe(publishDraft.resellerCostOverride, 0);
      if (resellerCostIdr < maxCost) {
        setPublishError("Modal reseller harus sama atau lebih besar dari batas modal supplier.");
        return;
      }
      if (publishDraft.resellerMinPriceOverride.trim() !== "") {
        resellerMinPriceIdr = parseIntSafe(publishDraft.resellerMinPriceOverride, 0);
        if (resellerMinPriceIdr < resellerCostIdr) {
          setPublishError("Harga jual minimum reseller tidak boleh di bawah modal reseller.");
          return;
        }
      } else {
        resellerMinPriceIdr = null;
      }
    }

    command.mutate({
      action: "publish_product",
      lhieProductId: publishDraft.lhieProductId,
      name: trimmedName,
      sellingPrice: calc.sellingPrice,
      maxCostIdr: maxCost,
      marginMode: publishDraft.marginMode,
      marginValue: Math.round(publishDraft.marginValue),
      categoryId: publishDraft.categoryId || null,
      existingProductId: isExisting ? publishDraft.existingProductId : null,
      publishNow: publishDraft.publishNow,
      shortDescription: publishDraft.shortDescription.trim() || undefined,
      thumbnailUrl: publishDraft.thumbnailUrl.trim(),
      alsoOpenReseller: publishDraft.alsoOpenReseller,
      resellerCostIdr,
      resellerMinPriceIdr,
    });
  }

  function saveApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = apiKey.trim();
    if (trimmed.length < 8 || trimmed.length > 512 || /\s/.test(trimmed)) {
      setKeyError("API key harus terdiri dari 8 sampai 512 karakter tanpa spasi.");
      apiKeyRef.current?.focus();
      return;
    }
    setKeyError(undefined);
    command.mutate({ action: "save_key", apiKey: trimmed, enabled: true });
  }

  const dialogCalc = publishDraft
    ? calculateMarginMetrics({
        costIdr:
          publishDraft.costIdr > 0
            ? publishDraft.costIdr
            : parseIntSafe(publishDraft.maxCostOverride, 0),
        mode: publishDraft.marginMode,
        marginValue: publishDraft.marginValue,
        roundTo: publishDraft.roundTo,
        adminFeeIdr: adminFee,
        gatewayFeePercent: publishDraft.gatewayFeePercent,
        costBufferPercent: publishDraft.costBufferPercent,
        quantity: 1,
      })
    : null;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        crumb="Supplier Lhie Store"
        title="Supplier Lhie Store"
        description="Tarik katalog Lhie Store langsung ke dashboard, hitung margin serta laba bersih, dan terbitkan banyak produk kode otomatis."
        actions={
          <Button
            type="button"
            className="min-h-11 gap-2"
            disabled={command.isPending}
            onClick={handleFetchCatalogClick}
          >
            <RefreshCw
              className={cn(
                "size-4",
                command.isPending && command.variables?.action === "fetch_catalog"
                  ? "animate-spin"
                  : "",
              )}
              aria-hidden="true"
            />
            <span>Ambil Produk Lhie</span>
          </Button>
        }
      />

      {!schemaReady && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-warning/50 bg-warning/10 p-3.5 text-sm text-foreground"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning-foreground"
            aria-hidden="true"
          />
          <p>
            Migrasi database kredensial Lhie Store (20261201060000) belum diterapkan di database
            aktif.
          </p>
        </div>
      )}

      {schemaReady && !multiProductReady && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-warning/50 bg-warning/10 p-3.5 text-sm text-foreground"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning-foreground"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium">
              Migrasi katalog multi-produk (20261201070000) belum diterapkan di database aktif.
            </p>
            <p className="text-xs text-muted-foreground">
              Koneksi API key dan antrean lama tetap berjalan, tetapi penyimpanan katalog dan terbit
              multi-SKU membutuhkan migrasi 20261201070000.
            </p>
          </div>
        </div>
      )}

      {!encryptionReady && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Kunci enkripsi server belum tersedia. Hubungi operator server sebelum menyimpan API key
            Lhie Store.
          </p>
        </div>
      )}

      {keyUnreadable && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            API key Lhie Store yang tersimpan tidak dapat didekripsi dengan kunci enkripsi saat ini.
            Buka tab Koneksi & API Key lalu simpan ulang key.
          </p>
        </div>
      )}

      {schemaReady &&
        multiProductReady &&
        configured &&
        mappings.length > 0 &&
        (state.paused || activeReadyCount === 0) && (
          <div
            role="status"
            className="flex flex-col justify-between gap-3 rounded-xl border border-warning/60 bg-warning/10 p-3.5 text-sm text-foreground sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-warning-foreground"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {state.paused
                    ? `${mappings.length} produk terhubung belum bisa dipesan karena pembelian Lhie masih dijeda.`
                    : "Stok SKU Lhie perlu disegarkan agar tombol beli pembeli aktif kembali."}
                </p>
                <p className="text-xs text-muted-foreground">
                  {state.paused
                    ? "Halaman produk pembeli menampilkan 'Belum bisa dipesan' hingga pembelian otomatis diaktifkan."
                    : "Ketersediaan Lhie memerlukan verifikasi stok terbaru maksimal 5 menit terakhir."}
                </p>
              </div>
            </div>
            <Button
              type="button"
              className="min-h-11 shrink-0"
              disabled={command.isPending}
              onClick={() =>
                command.mutate(
                  state.paused ? { action: "pause", paused: false } : { action: "fetch_catalog" },
                )
              }
            >
              {state.paused ? "Aktifkan Pembelian Sekarang" : "Segarkan Stok Lhie"}
            </Button>
          </div>
        )}

      {notice && (
        <div
          role={notice.failed ? "alert" : "status"}
          className={cn(
            "flex items-start justify-between gap-3 rounded-xl border p-3.5 text-sm",
            notice.failed
              ? "border-destructive/40 bg-destructive/5 text-destructive"
              : "border-primary/30 bg-primary/5 text-foreground",
          )}
        >
          <div className="flex items-start gap-2.5">
            {notice.failed ? (
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            )}
            <p>{notice.text}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label="Tutup pemberitahuan"
            onClick={() => setNotice(undefined)}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      <StatStrip
        items={[
          {
            label: "Saldo Lhie Store",
            value: wallet ?? (configured ? "Tersambung" : "Belum diatur"),
            tone: configured && !state.paused ? "accent" : state.paused ? "warning" : "neutral",
            hint: !configured
              ? "Simpan API key di tab Koneksi"
              : state.paused
                ? "Status pembelian: dijeda"
                : state.autoApprove
                  ? "Mode: Full Otomatis (tanpa konfirmasi admin)"
                  : "Mode: Persetujuan Manual admin",
          },
          {
            label: "Produk Terhubung",
            value: `${activeReadyCount} siap / ${mappings.length}`,
            tone: activeReadyCount > 0 ? "success" : "neutral",
            hint: `${catalog.length} SKU di cache katalog`,
          },
          {
            label: "Antrean Pesanan",
            value: `${state.jobs.length} aktif`,
            tone: reviewCount > 0 ? "danger" : awaitingCount > 0 ? "warning" : "neutral",
            hint: `${state.metrics.ready_orders} selesai dari ${state.metrics.total_orders} pesanan`,
          },
          {
            label: "Laba Bersih Realisasi",
            value: rupiah(state.metrics.realized_profit_idr),
            tone:
              BigInt(state.metrics.realized_profit_idr) > 0n
                ? "accent"
                : BigInt(state.metrics.realized_profit_idr) < 0n
                  ? "danger"
                  : "neutral",
            hint: `Proyeksi berjalan: ${rupiah(state.metrics.projected_profit_idr)}`,
          },
        ]}
      />

      <div
        role="tablist"
        aria-label="Navigasi Pengaturan Supplier Lhie Store"
        className="flex overflow-x-auto border-b border-border"
      >
        {TABS.map((tab, idx) => {
          const selected = activeTab === tab.id;
          const badgeCount =
            tab.id === "catalog"
              ? catalog.length
              : tab.id === "queue"
                ? state.jobs.length
                : tab.id === "reseller"
                  ? 0
                  : !configured
                    ? 1
                    : 0;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`supplier-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`supplier-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onKeyDown={(event) => handleTabKeyDown(event, idx)}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-primary font-semibold text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              {badgeCount > 0 && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                    tab.id === "connection" && !configured
                      ? "bg-destructive/15 text-destructive"
                      : selected
                        ? "bg-primary/15 text-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {tab.id === "connection" && !configured ? "Perlu API key" : badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: KATALOG & KALKULATOR */}
      <section
        id="supplier-panel-catalog"
        role="tabpanel"
        aria-labelledby="supplier-tab-catalog"
        hidden={activeTab !== "catalog"}
        className="space-y-6"
      >
        {/* Kalkulator Margin & Simulasi Keuntungan */}
        <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Calculator className="size-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold">Kalkulator Margin & Simulasi Keuntungan</h2>
                <p className="text-xs text-muted-foreground">
                  Hitung harga jual otomatis, break-even modal, biaya gateway, dan proyeksi laba
                  untuk seluruh katalog Lhie Store.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {configured && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 gap-2"
                  disabled={command.isPending}
                  onClick={() => command.mutate({ action: "pause", paused: !state.paused })}
                >
                  {state.paused ? (
                    <>
                      <PlayCircle className="size-4" aria-hidden="true" />
                      <span>Aktifkan Pembelian</span>
                    </>
                  ) : (
                    <>
                      <PauseCircle className="size-4" aria-hidden="true" />
                      <span>Jeda Pembelian</span>
                    </>
                  )}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2"
                disabled={command.isPending || !configured}
                onClick={() => command.mutate({ action: "connection" })}
              >
                <Wallet className="size-4" aria-hidden="true" />
                <span>Cek Saldo</span>
              </Button>
            </div>
          </div>

          <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Strategi Penentuan Harga
                </Label>
                <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { id: "percent", label: "Persentase (%)" },
                      { id: "fixed", label: "Markup Tetap (+Rp)" },
                      { id: "custom", label: "Harga Manual (Rp)" },
                    ] as const
                  ).map((modeOpt) => {
                    const active = marginMode === modeOpt.id;
                    return (
                      <button
                        key={modeOpt.id}
                        type="button"
                        onClick={() => {
                          setMarginMode(modeOpt.id);
                          if (modeOpt.id === "percent") setMarginInput("20");
                          else if (modeOpt.id === "fixed") setMarginInput("5000");
                          else
                            setMarginInput(
                              String(simMetrics.sellingPrice || effectiveSimCost + 5000),
                            );
                        }}
                        className={cn(
                          "min-h-11 rounded-lg border px-3 text-sm font-medium transition-colors",
                          active
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {modeOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="calc-margin-value">
                    {marginMode === "percent"
                      ? "Persentase keuntungan (%)"
                      : marginMode === "fixed"
                        ? "Tambahan keuntungan (Rp)"
                        : "Target harga jual (Rp)"}
                  </Label>
                  <Input
                    id="calc-margin-value"
                    type="number"
                    min={0}
                    step={marginMode === "percent" ? 0.5 : 500}
                    value={marginInput}
                    onChange={(e) => setMarginInput(e.target.value)}
                    className="mt-1.5 min-h-11 tabular-nums"
                  />
                  {marginMode === "percent" && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[10, 15, 20, 30, 50].map((pct) => (
                        <Button
                          key={pct}
                          type="button"
                          size="sm"
                          variant={marginInput === String(pct) ? "default" : "outline"}
                          className="h-9 px-2.5 text-xs tabular-nums"
                          onClick={() => setMarginInput(String(pct))}
                        >
                          +{pct}%
                        </Button>
                      ))}
                    </div>
                  )}
                  {marginMode === "fixed" && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[2500, 5000, 10000, 25000].map((val) => (
                        <Button
                          key={val}
                          type="button"
                          size="sm"
                          variant={marginInput === String(val) ? "default" : "outline"}
                          className="h-9 px-2.5 text-xs tabular-nums"
                          onClick={() => setMarginInput(String(val))}
                        >
                          +{rupiah(val)}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <Label htmlFor="calc-round-step">Pembulatan harga jual</Label>
                  <select
                    id="calc-round-step"
                    value={roundTo}
                    onChange={(e) => setRoundTo(Number(e.target.value) as RoundStep)}
                    className={cn(SELECT_CLASS, "mt-1.5")}
                  >
                    {ROUND_STEPS.map((step) => (
                      <option key={step.value} value={step.value}>
                        {step.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="calc-gateway-fee">Biaya gateway (%)</Label>
                  <Input
                    id="calc-gateway-fee"
                    type="number"
                    min={0}
                    max={50}
                    step={0.1}
                    value={gatewayFeeInput}
                    onChange={(e) => setGatewayFeeInput(e.target.value)}
                    className="mt-1.5 min-h-11 tabular-nums"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {["0", "0.7", "2"].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setGatewayFeeInput(rate)}
                        className={cn(
                          "rounded border px-2 py-0.5 text-[11px] tabular-nums",
                          gatewayFeeInput === rate
                            ? "border-primary bg-primary/10 font-medium text-foreground"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <Label htmlFor="calc-buffer-pct">Buffer batas modal (%)</Label>
                  <Input
                    id="calc-buffer-pct"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={costBufferInput}
                    onChange={(e) => setCostBufferInput(e.target.value)}
                    className="mt-1.5 min-h-11 tabular-nums"
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Cadangan jika harga Lhie naik tipis.
                  </p>
                </div>

                <div>
                  <Label htmlFor="calc-sim-qty">Proyeksi volume (qty)</Label>
                  <Input
                    id="calc-sim-qty"
                    type="number"
                    min={1}
                    max={100000}
                    step={1}
                    value={simQtyInput}
                    onChange={(e) => setSimQtyInput(e.target.value)}
                    className="mt-1.5 min-h-11 tabular-nums"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {["1", "10", "50", "100"].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setSimQtyInput(q)}
                        className={cn(
                          "rounded border px-2 py-0.5 text-[11px] tabular-nums",
                          simQtyInput === q
                            ? "border-primary bg-primary/10 font-medium text-foreground"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {q}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {!selectedCatalogItem && (
                <div className="max-w-xs">
                  <Label htmlFor="calc-manual-cost">Modal uji coba (Rp)</Label>
                  <Input
                    id="calc-manual-cost"
                    type="number"
                    min={100}
                    step={500}
                    value={manualSimCostInput}
                    onChange={(e) => setManualSimCostInput(e.target.value)}
                    className="mt-1.5 min-h-11 tabular-nums"
                  />
                </div>
              )}
            </div>

            {/* Panel Hasil Simulasi */}
            <div className="flex flex-col justify-between rounded-xl border border-border bg-surface p-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">
                      {selectedCatalogItem
                        ? selectedPricing?.source !== "global"
                          ? "SKU yang disimulasikan (harga custom manual)"
                          : "SKU yang disimulasikan"
                        : "Simulasi harga manual"}
                    </p>
                    <p className="text-sm font-bold text-foreground">
                      {selectedCatalogItem
                        ? selectedCatalogItem.name
                        : "Belum ada SKU dipilih dari katalog"}
                    </p>
                    {selectedCatalogItem?.plan_label && (
                      <p className="text-xs text-muted-foreground">
                        Paket: {selectedCatalogItem.plan_label}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={simMetrics.isLoss ? "destructive" : "secondary"}
                    className="shrink-0 tabular-nums"
                  >
                    Margin {simMetrics.marginPercent.toFixed(1)}%
                  </Badge>
                </div>

                <dl className="grid grid-cols-2 gap-2.5 border-y border-border py-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Modal Lhie / unit</dt>
                    <dd className="font-semibold tabular-nums">{rupiah(simMetrics.costIdr)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Harga Jual Ebrystore</dt>
                    <dd className="text-base font-bold text-foreground tabular-nums">
                      {rupiah(simMetrics.sellingPrice)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Total Bayar Pembeli</dt>
                    <dd className="font-medium tabular-nums">
                      {rupiah(simMetrics.buyerTotal)}
                      {adminFee > 0 && (
                        <span className="block text-[11px] text-muted-foreground">
                          Termasuk admin {rupiah(adminFee)}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Laba Bersih / unit</dt>
                    <dd
                      className={cn(
                        "font-bold tabular-nums",
                        simMetrics.isLoss
                          ? "text-destructive"
                          : "text-emerald-700 dark:text-emerald-300",
                      )}
                    >
                      {rupiah(simMetrics.netProfit)}
                      {simMetrics.estimatedGatewayFee > 0 && (
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          Gateway -{rupiah(simMetrics.estimatedGatewayFee)}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Rekomendasi Batas Modal</dt>
                    <dd className="font-semibold tabular-nums">
                      {rupiah(simMetrics.recommendedMaxCost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Titik Impas (Break-even)</dt>
                    <dd className="font-semibold tabular-nums">
                      {rupiah(simMetrics.breakEvenMaxCost)}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Proyeksi {simMetrics.quantity} transaksi terjual</span>
                    <span className="tabular-nums">
                      Markup +{simMetrics.markupPercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="block text-muted-foreground">Modal</span>
                      <span className="font-semibold tabular-nums">
                        {rupiah(simMetrics.totalCost)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">Omzet</span>
                      <span className="font-semibold tabular-nums">
                        {rupiah(simMetrics.totalRevenue)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">Laba Bersih</span>
                      <span
                        className={cn(
                          "font-bold tabular-nums",
                          simMetrics.totalNetProfit < 0
                            ? "text-destructive"
                            : "text-emerald-700 dark:text-emerald-300",
                        )}
                      >
                        {rupiah(simMetrics.totalNetProfit)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {selectedCatalogItem && (
                <Button
                  type="button"
                  className="mt-4 min-h-11 w-full"
                  onClick={() => openPublishDialogFromCatalog(selectedCatalogItem)}
                >
                  {selectedCatalogItem.mapped_product_id
                    ? "Atur Harga SKU Terpilih"
                    : "Terbitkan SKU Terpilih ke Toko"}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Daftar Produk Lhie Store */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">Katalog Produk Lhie Store</h2>
              <p className="text-xs text-muted-foreground">
                {lastFetchedAt
                  ? `Terakhir diperbarui: ${formatDateTime(lastFetchedAt)}`
                  : "Klik tombol Ambil Produk Lhie di atas untuk menarik produk langsung dari supplier."}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchField
              id="lhie-catalog-search"
              value={search}
              onChange={setSearch}
              placeholder="Cari nama produk, paket, atau ID Lhie..."
              label="Cari produk Lhie Store"
              className="sm:max-w-xs sm:flex-1"
            />
            <StatusTabs
              value={catalogFilter}
              onChange={(val) => setCatalogFilter(val as CatalogFilter)}
              label="Filter katalog Lhie Store"
              options={[
                { value: "all", label: "Semua", count: catalogCounts.all },
                { value: "eligible", label: "Siap IDR", count: catalogCounts.eligible },
                { value: "mapped", label: "Terhubung", count: catalogCounts.mapped },
                { value: "unmapped", label: "Belum Terbit", count: catalogCounts.unmapped },
                { value: "unavailable", label: "Kosong/Non-IDR", count: catalogCounts.unavailable },
              ]}
            />
          </div>

          {catalog.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card p-8 text-center">
              <Store className="size-8 text-muted-foreground" aria-hidden="true" />
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold">Belum ada katalog produk Lhie yang dimuat</p>
                <p className="text-xs text-muted-foreground">
                  Klik tombol Ambil Produk Lhie untuk mengambil seluruh daftar SKU, stok, dan harga
                  modal IDR langsung ke dashboard ini.
                </p>
              </div>
              <Button
                type="button"
                className="min-h-11 gap-2"
                disabled={command.isPending}
                onClick={handleFetchCatalogClick}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Ambil Produk Lhie Sekarang</span>
              </Button>
            </div>
          ) : filteredCatalog.length === 0 ? (
            <EmptyRow message="Tidak ada produk Lhie Store yang cocok dengan filter pencarian." />
          ) : (
            <>
              {/* Desktop Accessible Responsive Table */}
              <div
                role="region"
                aria-label="Tabel katalog produk Lhie Store"
                tabIndex={0}
                className="hidden overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:block"
              >
                <table className="w-full min-w-[840px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface text-xs font-semibold text-muted-foreground">
                      <th scope="col" className="px-4 py-3">
                        Produk & SKU Lhie
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Stok & Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Modal IDR
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Harga Jual (Custom / Hitungan)
                      </th>
                      <th scope="col" className="px-3 py-3 text-right">
                        Laba Bersih / unit
                      </th>
                      <th scope="col" className="px-3 py-3">
                        Status di Toko
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredCatalog.map((item) => {
                      const ready = catalogStockReady(item);
                      const resolved = resolveCatalogPricing(
                        item,
                        customPriceOverrides[item.lhie_product_id],
                        {
                          mode: marginMode,
                          marginValue: marginNumeric,
                          roundTo,
                          adminFeeIdr: adminFee,
                          gatewayFeePercent: gatewayRate,
                          costBufferPercent: bufferRate,
                          quantity: 1,
                        },
                      );
                      const cost = resolved.cost;
                      const rowCalc = resolved.metrics;
                      const inputVal =
                        customPriceOverrides[item.lhie_product_id] ??
                        (resolved.source === "saved_custom"
                          ? String(resolved.effectiveMarginValue)
                          : "");
                      const isSimulating =
                        selectedCatalogItem?.lhie_product_id === item.lhie_product_id;

                      return (
                        <tr
                          key={item.lhie_product_id}
                          className={cn(
                            "transition-colors hover:bg-surface/60",
                            isSimulating ? "bg-surface-selected/50" : "",
                          )}
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="font-semibold text-foreground">{item.name}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="font-mono">#{item.lhie_product_id}</span>
                              {item.plan_label && <span>Paket: {item.plan_label}</span>}
                            </div>
                          </td>
                          <td className="px-3 py-3 align-top">
                            <div className="flex items-center gap-1.5 text-xs font-medium">
                              <span
                                className={cn(
                                  "size-2 shrink-0 rounded-full",
                                  ready
                                    ? "bg-emerald-600 dark:bg-emerald-400"
                                    : "bg-muted-foreground",
                                )}
                                aria-hidden="true"
                              />
                              <span>
                                {ready
                                  ? item.stock_available !== null
                                    ? `Stok ${item.stock_available}`
                                    : "Tersedia"
                                  : !item.idr_eligible
                                    ? "Non-IDR"
                                    : "Stok habis"}
                              </span>
                            </div>
                            {!item.idr_eligible && item.usd_total && (
                              <span className="mt-0.5 block text-[11px] text-muted-foreground tabular-nums">
                                USD ${item.usd_total}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right align-top font-semibold tabular-nums">
                            {cost !== null ? rupiah(cost) : "Tidak ada IDR"}
                          </td>
                          <td className="px-3 py-3 text-right align-top tabular-nums">
                            {cost !== null ? (
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex items-center justify-end gap-1">
                                  <Input
                                    type="number"
                                    min={1}
                                    step={500}
                                    inputMode="numeric"
                                    aria-label={`Harga custom manual untuk ${item.name}`}
                                    value={inputVal}
                                    placeholder={
                                      resolved.globalSuggested
                                        ? String(resolved.globalSuggested.sellingPrice)
                                        : "Rp"
                                    }
                                    onChange={(e) =>
                                      setInlineCustomPrice(item.lhie_product_id, e.target.value)
                                    }
                                    className={cn(
                                      "h-10 w-32 text-right font-semibold tabular-nums",
                                      resolved.source !== "global"
                                        ? "border-primary/60 bg-primary/5"
                                        : "",
                                    )}
                                  />
                                  {resolved.hasTypedOverride && (
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="size-8 shrink-0"
                                      aria-label={`Reset harga custom ${item.name}`}
                                      onClick={() => setInlineCustomPrice(item.lhie_product_id, "")}
                                    >
                                      <X className="size-3.5" aria-hidden="true" />
                                    </Button>
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {resolved.source === "typed" ? (
                                    <span className="font-medium text-primary">Custom manual</span>
                                  ) : resolved.source === "saved_custom" ? (
                                    <span>Custom manual tersimpan</span>
                                  ) : (
                                    <span>
                                      Otomatis:{" "}
                                      {rowCalc ? rupiah(rowCalc.sellingPrice) : "Perlu harga"}
                                    </span>
                                  )}
                                </div>
                                {item.mapped_selling_price && resolved.inlineDirty && (
                                  <div className="text-[11px] text-muted-foreground">
                                    Saat ini di toko: {rupiah(item.mapped_selling_price)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">Perlu IDR</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right align-top tabular-nums">
                            {rowCalc ? (
                              <>
                                <div
                                  className={cn(
                                    "font-bold",
                                    rowCalc.isLoss
                                      ? "text-destructive"
                                      : "text-emerald-700 dark:text-emerald-300",
                                  )}
                                >
                                  {rupiah(rowCalc.netProfit)}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  Margin {rowCalc.marginPercent.toFixed(1)}%
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground">-</span>
                            )}
                          </td>
                          <td className="px-3 py-3 align-top">
                            {item.mapped_product_id ? (
                              <div className="space-y-1">
                                <Badge variant={item.mapped_active ? "default" : "secondary"}>
                                  {item.mapped_active
                                    ? item.mapped_status === "published"
                                      ? "Terbit & Aktif"
                                      : "Draft"
                                    : "Nonaktif"}
                                </Badge>
                                {item.mapped_slug && (
                                  <div>
                                    <Link
                                      to="/produk/$slug"
                                      params={{ slug: item.mapped_slug }}
                                      className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                                    >
                                      <span>Lihat produk</span>
                                      <ExternalLink className="size-3" aria-hidden="true" />
                                    </Link>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">Belum terbit</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right align-top">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {item.mapped_product_id &&
                                resolved.inlineDirty &&
                                canUpdateProduct && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="min-h-10"
                                    disabled={command.isPending}
                                    onClick={() => quickSaveInlinePrice(item)}
                                  >
                                    Simpan
                                  </Button>
                                )}
                              <Button
                                type="button"
                                size="sm"
                                variant={isSimulating ? "secondary" : "outline"}
                                className="min-h-10"
                                onClick={() => setSelectedSkuId(item.lhie_product_id)}
                              >
                                Simulasi
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant={
                                  item.mapped_product_id && !resolved.inlineDirty
                                    ? "outline"
                                    : resolved.inlineDirty && item.mapped_product_id
                                      ? "outline"
                                      : "default"
                                }
                                className="min-h-10"
                                onClick={() => openPublishDialogFromCatalog(item)}
                              >
                                {item.mapped_product_id ? "Atur" : "Terbitkan"}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards (<md) */}
              <div className="space-y-3 md:hidden">
                {filteredCatalog.map((item) => {
                  const ready = catalogStockReady(item);
                  const resolved = resolveCatalogPricing(
                    item,
                    customPriceOverrides[item.lhie_product_id],
                    {
                      mode: marginMode,
                      marginValue: marginNumeric,
                      roundTo,
                      adminFeeIdr: adminFee,
                      gatewayFeePercent: gatewayRate,
                      costBufferPercent: bufferRate,
                      quantity: 1,
                    },
                  );
                  const cost = resolved.cost;
                  const rowCalc = resolved.metrics;
                  const inputVal =
                    customPriceOverrides[item.lhie_product_id] ??
                    (resolved.source === "saved_custom"
                      ? String(resolved.effectiveMarginValue)
                      : "");

                  return (
                    <article
                      key={item.lhie_product_id}
                      className="rounded-xl border border-border bg-card p-3.5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-semibold text-foreground">{item.name}</h3>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            <span className="font-mono">#{item.lhie_product_id}</span>
                            {item.plan_label ? ` · ${item.plan_label}` : ""}
                          </p>
                        </div>
                        <Badge variant={item.mapped_product_id ? "default" : "outline"}>
                          {item.mapped_product_id
                            ? item.mapped_active
                              ? "Terhubung"
                              : "Nonaktif"
                            : ready
                              ? "Siap"
                              : "Kosong"}
                        </Badge>
                      </div>

                      <dl className="grid grid-cols-2 gap-2.5 border-y border-border py-2.5 text-xs">
                        <div>
                          <dt className="text-muted-foreground">Modal Lhie</dt>
                          <dd className="font-semibold tabular-nums">
                            {cost !== null ? rupiah(cost) : "Non-IDR"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            {resolved.source !== "global" ? "Harga Custom" : "Harga Hitungan"}
                          </dt>
                          <dd className="font-bold text-foreground tabular-nums">
                            {rowCalc ? rupiah(rowCalc.sellingPrice) : "-"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Laba Bersih / unit</dt>
                          <dd
                            className={cn(
                              "font-bold tabular-nums",
                              rowCalc?.isLoss
                                ? "text-destructive"
                                : "text-emerald-700 dark:text-emerald-300",
                            )}
                          >
                            {rowCalc
                              ? `${rupiah(rowCalc.netProfit)} (${rowCalc.marginPercent.toFixed(1)}%)`
                              : "-"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Stok Lhie</dt>
                          <dd className="font-medium">
                            {ready
                              ? item.stock_available !== null
                                ? `${item.stock_available} tersedia`
                                : "Tersedia"
                              : "Tidak tersedia"}
                          </dd>
                        </div>
                      </dl>

                      {cost !== null && (
                        <div>
                          <Label
                            htmlFor={`mobile-custom-price-${item.lhie_product_id}`}
                            className="text-xs font-medium text-muted-foreground"
                          >
                            Harga jual custom manual (Rp)
                          </Label>
                          <div className="mt-1 flex items-center gap-2">
                            <Input
                              id={`mobile-custom-price-${item.lhie_product_id}`}
                              type="number"
                              min={1}
                              step={500}
                              inputMode="numeric"
                              value={inputVal}
                              placeholder={
                                resolved.globalSuggested
                                  ? `Otomatis ${resolved.globalSuggested.sellingPrice}`
                                  : "Masukkan harga"
                              }
                              onChange={(e) =>
                                setInlineCustomPrice(item.lhie_product_id, e.target.value)
                              }
                              className="min-h-11 font-semibold tabular-nums"
                            />
                            {resolved.hasTypedOverride && (
                              <Button
                                type="button"
                                variant="outline"
                                className="min-h-11 shrink-0"
                                aria-label={`Reset harga custom ${item.name}`}
                                onClick={() => setInlineCustomPrice(item.lhie_product_id, "")}
                              >
                                Reset
                              </Button>
                            )}
                          </div>
                        </div>
                      )}

                      {item.mapped_product_id && resolved.inlineDirty && canUpdateProduct && (
                        <Button
                          type="button"
                          className="min-h-11 w-full"
                          disabled={command.isPending}
                          onClick={() => quickSaveInlinePrice(item)}
                        >
                          Simpan Harga Custom ({rupiah(rowCalc?.sellingPrice)})
                        </Button>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={() => setSelectedSkuId(item.lhie_product_id)}
                        >
                          Simulasi
                        </Button>
                        <Button
                          type="button"
                          variant={item.mapped_product_id ? "outline" : "default"}
                          className="min-h-11"
                          onClick={() => openPublishDialogFromCatalog(item)}
                        >
                          {item.mapped_product_id ? "Atur Produk" : "Terbitkan"}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Produk Terhubung & Aktif di Toko */}
        <div className="space-y-3 border-t border-border pt-5">
          <div>
            <h2 className="text-base font-bold">Produk Ebrystore Terhubung ({mappings.length})</h2>
            <p className="text-xs text-muted-foreground">
              Daftar seluruh produk platform yang terhubung ke Lhie Store. Perubahan status atau
              harga berlaku untuk transaksi baru.
            </p>
          </div>

          {mappings.length === 0 ? (
            <EmptyRow message="Belum ada produk Ebrystore yang terhubung. Pilih produk dari katalog Lhie di atas lalu klik Terbitkan." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {mappings.map((mapped) => {
                const selling = parseIntSafe(mapped.selling_price ?? "0", 0);
                const maxCost = parseIntSafe(mapped.max_cost_idr, 0);
                const currentCost = mapped.current_cost_idr
                  ? parseIntSafe(mapped.current_cost_idr, 0)
                  : null;
                const estProfit = currentCost !== null ? selling - currentCost : selling - maxCost;
                const isFresh = isFreshCheck(mapped.checked_at);

                return (
                  <article
                    key={mapped.product_id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          {mapped.thumbnail_url ? (
                            <img
                              src={mapped.thumbnail_url}
                              alt=""
                              className="size-11 shrink-0 rounded-lg border border-border object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div
                              className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-surface text-xs font-bold text-muted-foreground"
                              aria-hidden="true"
                            >
                              {(mapped.name.trim()[0] ?? "?").toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <h3 className="truncate font-bold text-foreground">{mapped.name}</h3>
                            <p className="truncate text-xs text-muted-foreground">
                              SKU Lhie <span className="font-mono">#{mapped.lhie_product_id}</span>{" "}
                              ·{" "}
                              <Link
                                to="/produk/$slug"
                                params={{ slug: mapped.slug }}
                                className="text-primary underline-offset-2 hover:underline"
                              >
                                /produk/{mapped.slug}
                              </Link>
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Label
                            htmlFor={`toggle-map-${mapped.product_id}`}
                            className="text-xs text-muted-foreground"
                          >
                            {mapped.active ? "Aktif" : "Nonaktif"}
                          </Label>
                          <Switch
                            id={`toggle-map-${mapped.product_id}`}
                            checked={mapped.active ?? true}
                            disabled={command.isPending}
                            onCheckedChange={(checked) =>
                              command.mutate({
                                action: "toggle_mapping",
                                productId: mapped.product_id,
                                active: checked,
                              })
                            }
                          />
                        </div>
                      </div>

                      <dl className="grid grid-cols-2 gap-2 rounded-lg bg-surface p-2.5 text-xs sm:grid-cols-4">
                        <div>
                          <dt className="text-muted-foreground">Harga Jual</dt>
                          <dd className="font-bold tabular-nums">{rupiah(selling)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Modal Terakhir</dt>
                          <dd className="font-semibold tabular-nums">
                            {currentCost !== null ? rupiah(currentCost) : "Belum dicek"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Batas Modal</dt>
                          <dd className="font-semibold tabular-nums">{rupiah(maxCost)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            {currentCost !== null ? "Laba Kotor" : "Min. Laba"}
                          </dt>
                          <dd
                            className={cn(
                              "font-bold tabular-nums",
                              estProfit < 0
                                ? "text-destructive"
                                : "text-emerald-700 dark:text-emerald-300",
                            )}
                          >
                            {rupiah(estProfit)}
                          </dd>
                        </div>
                      </dl>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            mapped.available && isFresh
                              ? "bg-emerald-600 dark:bg-emerald-400"
                              : "bg-warning",
                          )}
                          aria-hidden="true"
                        />
                        <span>
                          {mapped.available && isFresh
                            ? "Siap beli otomatis"
                            : mapped.checked_at
                              ? "Perlu cek stok ulang (>5 menit)"
                              : "Belum pernah dicek"}
                        </span>
                        {(mapped.active_jobs ?? 0) > 0 && (
                          <Badge variant="outline" className="tabular-nums">
                            {mapped.active_jobs} antrean aktif
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-11 flex-1"
                        disabled={command.isPending || !configured}
                        onClick={() =>
                          command.mutate({ action: "availability", productId: mapped.product_id })
                        }
                      >
                        Cek Stok Lhie
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-11 flex-1"
                        disabled={command.isPending}
                        onClick={() => openPublishDialogFromMapping(mapped)}
                      >
                        Atur Harga
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="min-h-11 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={command.isPending}
                        aria-label={`Lepas mapping ${mapped.name}`}
                        onClick={() => setRemoveTarget(mapped)}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* TAB 2: ANTREAN & LABA */}
      <section
        id="supplier-panel-queue"
        role="tabpanel"
        aria-labelledby="supplier-tab-queue"
        hidden={activeTab !== "queue"}
        className="space-y-5"
      >
        <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <h2 className="text-base font-bold">Ringkasan Penjualan & Keuntungan Supplier</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Dihitung langsung dari pesanan dibayar yang dipenuhi melalui mapping Lhie Store.
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Total Omzet Produk</dt>
              <dd className="mt-1 text-base font-bold tabular-nums">
                {rupiah(state.metrics.gross_revenue_idr)}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Total Modal Disetujui</dt>
              <dd className="mt-1 text-base font-bold tabular-nums">
                {rupiah(state.metrics.approved_cost_idr)}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Laba Bersih Realisasi</dt>
              <dd className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {rupiah(state.metrics.realized_profit_idr)}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Proyeksi Laba Aktif</dt>
              <dd className="mt-1 text-base font-bold text-primary tabular-nums">
                {rupiah(state.metrics.projected_profit_idr)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">Antrean Pesanan Lhie ({state.jobs.length})</h2>
              <p className="text-xs text-muted-foreground">
                {state.autoApprove
                  ? "Mode Full Otomatis aktif: pesanan lunas langsung dibeli dan dikirim ke pembeli tanpa konfirmasi admin. Pesanan tampil di sini hanya saat diproses, melebihi batas nominal, atau perlu pemeriksaan."
                  : "Mode Persetujuan Manual aktif: cek nominal terbaru dari Lhie sebelum menyetujui debit saldo reseller."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void dashboard.refetch()}
            >
              Segarkan antrean
            </Button>
          </div>

          {state.jobs.length === 0 ? (
            <EmptyRow message="Tidak ada pesanan yang menunggu pembelian atau pemeriksaan Lhie." />
          ) : (
            <div className="space-y-3">
              {state.jobs.map((job) => {
                const resellerCost = job.reseller_cost_idr
                  ? parseIntSafe(job.reseller_cost_idr, 0)
                  : null;
                // Produk reseller: pendapatan platform = modal reseller, sisanya milik seller.
                const revenue =
                  resellerCost !== null
                    ? resellerCost
                    : job.item_total
                      ? parseIntSafe(job.item_total, 0)
                      : null;
                const costUsed = job.approved_amount
                  ? parseIntSafe(job.approved_amount, 0)
                  : parseIntSafe(job.max_cost_idr, 0);
                const estMargin = revenue !== null ? revenue - costUsed : null;

                return (
                  <article
                    key={job.order_id}
                    className="rounded-xl border border-border bg-card p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-foreground">{job.order_number}</span>
                          <Badge variant={job.state === "review" ? "destructive" : "outline"}>
                            {JOB_LABEL[job.state] ?? job.state}
                          </Badge>
                          {job.auto_approved && <Badge variant="secondary">Auto-Buy</Badge>}
                          {job.reseller_cost_idr && <Badge variant="outline">Reseller</Badge>}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {job.name} · SKU <span className="font-mono">#{job.lhie_product_id}</span>
                        </p>
                      </div>

                      <dl className="grid grid-cols-2 gap-4 text-right text-xs sm:grid-cols-3">
                        {revenue !== null && (
                          <div>
                            <dt className="text-muted-foreground">
                              {resellerCost !== null ? "Modal Reseller" : "Omzet Item"}
                            </dt>
                            <dd className="font-semibold tabular-nums">{rupiah(revenue)}</dd>
                          </div>
                        )}
                        <div>
                          <dt className="text-muted-foreground">Batas Modal</dt>
                          <dd className="font-semibold tabular-nums">{rupiah(job.max_cost_idr)}</dd>
                        </div>
                        {estMargin !== null && (
                          <div>
                            <dt className="text-muted-foreground">
                              {job.approved_amount ? "Laba Item" : "Est. Laba"}
                            </dt>
                            <dd
                              className={cn(
                                "font-bold tabular-nums",
                                estMargin < 0
                                  ? "text-destructive"
                                  : "text-emerald-700 dark:text-emerald-300",
                              )}
                            >
                              {rupiah(estMargin)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    {job.reason && (
                      <p
                        role="alert"
                        className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
                      >
                        {REASON_LABELS[job.reason] ?? "Perlu diperiksa di Lhie."}
                      </p>
                    )}

                    {(job.approved_amount || job.supplier_invoice) && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {job.approved_amount
                          ? `Nominal disetujui: ${rupiah(job.approved_amount)}`
                          : null}
                        {job.supplier_invoice ? ` · Invoice Lhie: ${job.supplier_invoice}` : null}
                        {job.dispatched_at
                          ? ` · Dikirim ${formatDateTime(job.dispatched_at)}`
                          : null}
                      </p>
                    )}

                    {job.state === "awaiting_approval" && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={command.isPending || state.paused || !configured}
                          onClick={() => command.mutate({ action: "quote", orderId: job.order_id })}
                        >
                          Cek nominal dari Lhie
                        </Button>
                        {quote?.orderId === job.order_id && (
                          <Button
                            type="button"
                            className="min-h-11"
                            disabled={command.isPending || state.paused}
                            onClick={() =>
                              command.mutate({
                                action: "approve",
                                orderId: job.order_id,
                                total: quote.total,
                              })
                            }
                          >
                            Setujui debit {rupiah(quote.total)}
                          </Button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* TAB 3: KATALOG RESELLER */}
      <section
        id="supplier-panel-reseller"
        role="tabpanel"
        aria-labelledby="supplier-tab-reseller"
        hidden={activeTab !== "reseller"}
        className="space-y-5"
      >
        {activeTab === "reseller" ? <LhieResellerPanel /> : null}
      </section>

      {/* TAB 4: KONEKSI & API KEY */}
      <section
        id="supplier-panel-connection"
        role="tabpanel"
        aria-labelledby="supplier-tab-connection"
        hidden={activeTab !== "connection"}
        className="space-y-5"
      >
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <KeyRound className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold">API Key Lhie Store</h2>
                  <p className="text-xs text-muted-foreground">
                    Kunci dienkripsi AES-256-GCM sebelum disimpan ke database. Tidak perlu menulis
                    API key di file .env.
                  </p>
                </div>
              </div>
              <Badge variant={configured ? "default" : "secondary"}>
                {configured ? "Aktif" : state.hasKey ? "Nonaktif" : "Belum ada key"}
              </Badge>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-surface p-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Status Koneksi</dt>
                <dd className="mt-0.5 font-semibold">
                  {configured
                    ? "Siap menarik katalog & cek saldo"
                    : state.hasKey
                      ? "Key tersimpan (nonaktif)"
                      : "Belum dikonfigurasi"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Diperbarui</dt>
                <dd className="mt-0.5 font-semibold">
                  {state.keyUpdatedAt ? formatDateTime(state.keyUpdatedAt) : "Belum pernah"}
                </dd>
              </div>
            </dl>

            <form onSubmit={saveApiKey} noValidate className="space-y-3">
              <div>
                <Label htmlFor="lhie-api-key">
                  {state.hasKey ? "Ganti API key Lhie Store" : "API key Lhie Store"}
                </Label>
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    ref={apiKeyRef}
                    id="lhie-api-key"
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(event) => {
                      setApiKey(event.target.value);
                      if (keyError) setKeyError(undefined);
                    }}
                    placeholder={
                      state.hasKey
                        ? "Masukkan API key baru untuk mengganti"
                        : "Masukkan API key Lhie Store"
                    }
                    autoComplete="new-password"
                    spellCheck={false}
                    aria-invalid={Boolean(keyError)}
                    aria-describedby={
                      keyError ? "lhie-api-key-help lhie-api-key-error" : "lhie-api-key-help"
                    }
                    className="min-h-11 font-mono"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-11 min-w-11 shrink-0"
                    aria-label={showKey ? "Sembunyikan API key" : "Tampilkan API key"}
                    aria-pressed={showKey}
                    onClick={() => setShowKey((prev) => !prev)}
                  >
                    {showKey ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
                <p id="lhie-api-key-help" className="mt-1.5 text-xs text-muted-foreground">
                  Panjang 8 sampai 512 karakter tanpa spasi. Nilai lama tidak pernah dikirim balik
                  ke browser.
                </p>
                {keyError && (
                  <p
                    id="lhie-api-key-error"
                    role="alert"
                    className="mt-1.5 text-xs font-medium text-destructive"
                  >
                    {keyError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  className="min-h-11"
                  disabled={command.isPending || !encryptionReady || !schemaReady}
                >
                  {state.hasKey ? "Simpan API key baru" : "Simpan API key"}
                </Button>
                {state.hasKey && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={command.isPending || !schemaReady}
                    onClick={() =>
                      command.mutate({ action: "toggle_connection", enabled: !state.enabled })
                    }
                  >
                    {state.enabled ? "Nonaktifkan koneksi" : "Aktifkan koneksi"}
                  </Button>
                )}
                {state.hasKey && (
                  <Button
                    type="button"
                    variant="destructive"
                    className="min-h-11"
                    disabled={command.isPending || !schemaReady}
                    onClick={() => setClearDialogOpen(true)}
                  >
                    Hapus API key
                  </Button>
                )}
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold">Kontrol Koneksi & Saldo Reseller</h2>
                <p className="text-xs text-muted-foreground">
                  Uji koneksi API, lihat saldo IDR real-time, atau jeda pembelian supplier kapan
                  saja.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-surface p-3.5 space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Saldo Lhie Store</p>
              <p className="text-lg font-bold tabular-nums">
                {wallet ?? "Klik tombol Uji Koneksi untuk mengecek saldo"}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-surface p-3.5 space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Status Pembelian Otomatis</p>
              <p className="text-sm font-semibold">
                {state.paused
                  ? "Pembelian dijeda (produk tidak akan dibeli otomatis ke Lhie)"
                  : state.autoApprove
                    ? "Full Otomatis aktif: pesanan lunas langsung dibeli di Lhie dan dikirim ke pembeli"
                    : "Pembelian aktif dengan persetujuan manual admin di tab Antrean & Laba"}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2"
                disabled={command.isPending || !configured}
                onClick={() => command.mutate({ action: "connection" })}
              >
                <Wallet className="size-4" aria-hidden="true" />
                <span>Uji koneksi & cek saldo</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2"
                disabled={command.isPending || !configured}
                onClick={() => command.mutate({ action: "pause", paused: !state.paused })}
              >
                {state.paused ? (
                  <>
                    <PlayCircle className="size-4" aria-hidden="true" />
                    <span>Lanjutkan pembelian</span>
                  </>
                ) : (
                  <>
                    <PauseCircle className="size-4" aria-hidden="true" />
                    <span>Jeda pembelian</span>
                  </>
                )}
              </Button>
            </div>
          </section>
        </div>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 id="lhie-auto-buy-heading" className="text-base font-bold">
                Mode Pemenuhan Otomatis (Auto-Buy)
              </h2>
              <p className="text-xs text-muted-foreground">
                Atur apakah pesanan produk API yang sudah lunas langsung dibeli dari Lhie Store dan
                dikirim ke pembeli tanpa konfirmasi admin.
              </p>
            </div>
            <Badge variant={state.autoApprove ? "default" : "secondary"}>
              {state.autoApprove ? "Full Otomatis" : "Persetujuan Manual"}
            </Badge>
          </div>

          <form
            aria-labelledby="lhie-auto-buy-heading"
            onSubmit={saveAutoApprove}
            noValidate
            className="space-y-4"
          >
            <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-surface p-3.5 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <Label htmlFor="lhie-auto-approve-switch" className="text-sm font-semibold">
                  Kirim produk API otomatis begitu pembayaran lunas
                </Label>
                <p id="lhie-auto-approve-desc" className="text-xs text-muted-foreground">
                  Berlaku untuk pembayaran saldo, QRIS, maupun transfer yang sudah terverifikasi.
                  Harga modal tetap dijaga tidak melebihi batas modal produk dan subtotal pesanan.
                </p>
              </div>
              <Switch
                id="lhie-auto-approve-switch"
                checked={effectiveAutoApprove}
                disabled={command.isPending || !autoApproveReady}
                aria-describedby="lhie-auto-approve-desc"
                onCheckedChange={(checked) =>
                  setAutoDraft({
                    enabled: checked,
                    maxInput: effectiveAutoMaxInput,
                  })
                }
              />
            </div>

            <div className="max-w-md space-y-1.5">
              <Label htmlFor="lhie-auto-approve-max">
                Batas maksimal modal auto-buy per pesanan (Rp, opsional)
              </Label>
              <p id="lhie-auto-approve-max-help" className="text-xs text-muted-foreground">
                Kosongkan untuk mengizinkan semua pesanan selama modal Lhie masih dalam batas modal
                produk. Pesanan di atas nominal ini akan menunggu persetujuan manual admin.
              </p>
              <Input
                ref={autoCapRef}
                id="lhie-auto-approve-max"
                name="auto_approve_max_idr"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={effectiveAutoMaxInput}
                disabled={command.isPending || !autoApproveReady}
                placeholder="Kosong = tanpa batas tambahan"
                aria-invalid={Boolean(autoCapError)}
                aria-describedby={
                  autoCapError
                    ? "lhie-auto-approve-max-help lhie-auto-approve-max-error"
                    : "lhie-auto-approve-max-help"
                }
                onChange={(event) => {
                  setAutoDraft({
                    enabled: effectiveAutoApprove,
                    maxInput: event.target.value,
                  });
                  if (autoCapError) setAutoCapError(undefined);
                }}
                className="min-h-11 font-mono tabular-nums"
              />
              {autoCapError && (
                <p
                  id="lhie-auto-approve-max-error"
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {autoCapError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                className="min-h-11"
                disabled={command.isPending || !autoApproveReady}
              >
                Simpan Mode Pemenuhan
              </Button>
              {state.autoApproveMaxIdr && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={command.isPending || !autoApproveReady}
                  onClick={() =>
                    command.mutate({
                      action: "set_auto_approve",
                      autoApprove: effectiveAutoApprove,
                      clearMax: true,
                    })
                  }
                >
                  Hapus Batas Nominal
                </Button>
              )}
            </div>
          </form>
        </section>
      </section>

      {/* Dialog Terbitkan / Perbarui Produk Lhie ke Ebrystore */}
      <Dialog
        open={Boolean(publishDraft)}
        onOpenChange={(open) => {
          if (!open) {
            setPublishDraft(null);
            setPublishError(undefined);
            setUploadingThumb(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          {publishDraft && dialogCalc && (
            <form onSubmit={submitPublishDialog} noValidate className="space-y-4">
              <DialogHeader>
                <DialogTitle>
                  {publishDraft.isUpdatingMapped
                    ? "Atur Harga & Mapping Produk Lhie"
                    : "Terbitkan Produk Lhie ke Ebrystore"}
                </DialogTitle>
                <DialogDescription>
                  SKU Lhie <span className="font-mono">#{publishDraft.lhieProductId}</span> ·{" "}
                  {publishDraft.lhieName} · Modal saat ini:{" "}
                  <strong className="tabular-nums">
                    {publishDraft.costIdr > 0 ? rupiah(publishDraft.costIdr) : "Belum ada IDR"}
                  </strong>
                </DialogDescription>
              </DialogHeader>

              {publishError && (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs font-medium text-destructive"
                >
                  {publishError}
                </div>
              )}

              <div className="space-y-3">
                {!publishDraft.isUpdatingMapped && platformProducts.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPublishDraft((prev) => (prev ? { ...prev, targetMode: "new" } : prev))
                      }
                      className={cn(
                        "min-h-11 rounded-lg border px-3 text-xs font-semibold",
                        publishDraft.targetMode === "new"
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      Buat produk baru
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPublishDraft((prev) =>
                          prev ? { ...prev, targetMode: "existing" } : prev,
                        )
                      }
                      className={cn(
                        "min-h-11 rounded-lg border px-3 text-xs font-semibold",
                        publishDraft.targetMode === "existing"
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      Hubungkan ke produk ada
                    </button>
                  </div>
                )}

                {publishDraft.targetMode === "existing" && !publishDraft.isUpdatingMapped && (
                  <div>
                    <Label htmlFor="pub-existing-product">Produk kode platform</Label>
                    <select
                      id="pub-existing-product"
                      value={publishDraft.existingProductId}
                      onChange={(e) => {
                        const chosen = platformProducts.find((p) => p.id === e.target.value);
                        setPublishDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                existingProductId: e.target.value,
                                name: chosen?.name ?? prev.name,
                                categoryId: chosen?.category_id ?? prev.categoryId,
                                thumbnailUrl: chosen?.thumbnail_url ?? prev.thumbnailUrl,
                              }
                            : prev,
                        );
                      }}
                      className={cn(SELECT_CLASS, "mt-1.5")}
                    >
                      <option value="">Pilih produk kode platform…</option>
                      {platformProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({rupiah(p.selling_price)} · {p.status})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <Label htmlFor="pub-product-name">Nama produk di katalog Ebrystore</Label>
                  <Input
                    id="pub-product-name"
                    value={publishDraft.name}
                    onChange={(e) =>
                      setPublishDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                    }
                    className="mt-1.5 min-h-11"
                  />
                </div>

                {categories.length > 0 && (
                  <div>
                    <Label htmlFor="pub-category">Kategori produk</Label>
                    <select
                      id="pub-category"
                      value={publishDraft.categoryId}
                      onChange={(e) =>
                        setPublishDraft((prev) =>
                          prev ? { ...prev, categoryId: e.target.value } : prev,
                        )
                      }
                      className={cn(SELECT_CLASS, "mt-1.5")}
                    >
                      <option value="">Tanpa kategori</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <ImageUploader
                  label="Gambar produk (opsional)"
                  folder="products"
                  value={publishDraft.thumbnailUrl}
                  hint="JPG, PNG, WEBP, atau AVIF maksimal 3 MB. Lhie Store API tidak menyediakan foto produk otomatis."
                  onChange={(url) =>
                    setPublishDraft((prev) => (prev ? { ...prev, thumbnailUrl: url } : prev))
                  }
                  onBusyChange={setUploadingThumb}
                />

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="pub-margin-mode">Mode harga</Label>
                    <select
                      id="pub-margin-mode"
                      value={publishDraft.marginMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as MarginMode;
                        setPublishDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                marginMode: nextMode,
                                marginValue:
                                  nextMode === "percent"
                                    ? 20
                                    : nextMode === "fixed"
                                      ? 5000
                                      : dialogCalc.sellingPrice,
                              }
                            : prev,
                        );
                      }}
                      className={cn(SELECT_CLASS, "mt-1.5")}
                    >
                      <option value="percent">Persen (%)</option>
                      <option value="fixed">Tambah (+Rp)</option>
                      <option value="custom">Harga Manual</option>
                    </select>
                  </div>

                  <div>
                    <Label htmlFor="pub-margin-value">
                      {publishDraft.marginMode === "percent"
                        ? "Margin (%)"
                        : publishDraft.marginMode === "fixed"
                          ? "Markup (Rp)"
                          : "Harga Jual (Rp)"}
                    </Label>
                    <Input
                      id="pub-margin-value"
                      type="number"
                      min={0}
                      value={publishDraft.marginValue}
                      onChange={(e) =>
                        setPublishDraft((prev) =>
                          prev ? { ...prev, marginValue: parseIntSafe(e.target.value, 0) } : prev,
                        )
                      }
                      className="mt-1.5 min-h-11 tabular-nums"
                    />
                  </div>

                  <div>
                    <Label htmlFor="pub-max-cost">Batas modal (Rp)</Label>
                    <Input
                      id="pub-max-cost"
                      type="number"
                      min={1}
                      value={publishDraft.maxCostOverride}
                      onChange={(e) =>
                        setPublishDraft((prev) =>
                          prev ? { ...prev, maxCostOverride: e.target.value } : prev,
                        )
                      }
                      className="mt-1.5 min-h-11 tabular-nums"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface p-3 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Harga jual di toko</span>
                    <span className="font-bold text-sm tabular-nums">
                      {rupiah(dialogCalc.sellingPrice)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Estimasi laba bersih per transaksi
                    </span>
                    <span
                      className={cn(
                        "font-bold tabular-nums",
                        dialogCalc.isLoss
                          ? "text-destructive"
                          : "text-emerald-700 dark:text-emerald-300",
                      )}
                    >
                      {rupiah(dialogCalc.netProfit)} ({dialogCalc.marginPercent.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                  <div>
                    <Label htmlFor="pub-status-switch" className="text-sm font-medium">
                      Terbitkan ke etalase pembeli
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Jika mati, produk disimpan sebagai draft terlebih dahulu.
                    </p>
                  </div>
                  <Switch
                    id="pub-status-switch"
                    checked={publishDraft.publishNow}
                    onCheckedChange={(checked) =>
                      setPublishDraft((prev) => (prev ? { ...prev, publishNow: checked } : prev))
                    }
                  />
                </div>

                <div className="space-y-3 rounded-lg border border-border px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <Label htmlFor="pub-reseller-switch" className="text-sm font-medium">
                        Sekaligus buka di Katalog Reseller
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Produk juga tersedia bagi toko seller reseller yang diizinkan admin.
                      </p>
                    </div>
                    <Switch
                      id="pub-reseller-switch"
                      checked={publishDraft.alsoOpenReseller}
                      onCheckedChange={(checked) =>
                        setPublishDraft((prev) => {
                          if (!prev) return prev;
                          const curMax = parseIntSafe(prev.maxCostOverride, prev.costIdr);
                          const curRes = parseIntSafe(prev.resellerCostOverride, 0);
                          const suggested = computeAutoResellerPricing(curMax, {
                            bufferBps: 0,
                            markupBps: 1500,
                          }).resellerCostIdr;
                          return {
                            ...prev,
                            alsoOpenReseller: checked,
                            resellerCostOverride:
                              checked && curRes < curMax && suggested > 0
                                ? String(suggested)
                                : prev.resellerCostOverride,
                          };
                        })
                      }
                    />
                  </div>

                  {publishDraft.alsoOpenReseller ? (
                    <div className="grid gap-3 border-t border-border/80 pt-3 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="pub-reseller-cost" className="text-xs">
                          Modal reseller (Rp)
                        </Label>
                        <Input
                          id="pub-reseller-cost"
                          inputMode="numeric"
                          value={publishDraft.resellerCostOverride}
                          onChange={(e) =>
                            setPublishDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    resellerCostOverride: e.target.value
                                      .replace(/\D/g, "")
                                      .slice(0, 10),
                                  }
                                : prev,
                            )
                          }
                          className="mt-1 min-h-10 tabular-nums"
                        />
                      </div>
                      <div>
                        <Label htmlFor="pub-reseller-min" className="text-xs">
                          Harga minimum reseller (Rp)
                        </Label>
                        <Input
                          id="pub-reseller-min"
                          inputMode="numeric"
                          placeholder="Opsional"
                          value={publishDraft.resellerMinPriceOverride}
                          onChange={(e) =>
                            setPublishDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    resellerMinPriceOverride: e.target.value
                                      .replace(/\D/g, "")
                                      .slice(0, 10),
                                  }
                                : prev,
                            )
                          }
                          className="mt-1 min-h-10 tabular-nums"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setPublishDraft(null)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  className="min-h-11"
                  disabled={command.isPending || uploadingThumb}
                >
                  {uploadingThumb
                    ? "Mengunggah gambar..."
                    : publishDraft.isUpdatingMapped
                      ? "Simpan Perubahan"
                      : "Simpan & Terbitkan Produk"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* AlertDialog Hapus API Key */}
      <AlertDialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus API key Lhie Store?</AlertDialogTitle>
            <AlertDialogDescription>
              Menghapus key akan menonaktifkan koneksi dan menjeda pembelian otomatis hingga API key
              baru disimpan dan diaktifkan kembali.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={command.isPending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={command.isPending}
              onClick={() => command.mutate({ action: "clear_key" })}
            >
              Ya, hapus API key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* AlertDialog Lepas Mapping Produk */}
      <AlertDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lepas mapping produk Lhie Store?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget ? (
                <>
                  Produk <strong>{removeTarget.name}</strong> akan dilepas dari SKU Lhie{" "}
                  <span className="font-mono">#{removeTarget.lhie_product_id}</span>. Jika produk
                  ini dibuat otomatis dari katalog Lhie, statusnya diubah menjadi draft agar tidak
                  terbeli tanpa supplier.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={command.isPending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={command.isPending || !removeTarget}
              onClick={() => {
                if (removeTarget) {
                  command.mutate({
                    action: "toggle_mapping",
                    productId: removeTarget.product_id,
                    remove: true,
                  });
                }
              }}
            >
              Lepas mapping
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
