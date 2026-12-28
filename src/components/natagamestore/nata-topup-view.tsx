import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  HelpCircle,
  Loader2,
  Mail,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Tag,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import {
  createNataGuestOrder,
  getNataGameDetail,
  inquireNataEwalletOwner,
  inquireNataPlnTarget,
  previewNataVoucher,
} from "@/lib/natagamestore/storefront.functions";
import {
  combineGameTarget,
  computeNataTieredAdminFee,
  formatIdr,
  formatNataSkuAvailabilityLabel,
  formatNataSkuCardTitle,
  isNataSpotlightSku,
  isValidIndonesianWhatsapp,
  resolveNataHref,
  saveLocalNataOrder,
  type NataGameCategory,
  type NataPaymentMethod,
  type NataPublicSku,
} from "@/lib/natagamestore/types";
import { detectIndonesianCarrier, matchesDetectedCarrier } from "@/lib/terasppob";
import {
  NataGameAppIcon,
  NataItemCurrencyIcon,
  resolvePpobBrandIcon,
} from "./nata-game-artwork";
import { NataNativeDialog, NataShell, useNataShell } from "./nata-shell";
import {QuickAccounts,ProductTools} from "./nata-library";

type PriceBracketKey = "all" | "budget" | "mid" | "large";

const CATEGORY_LABELS: Record<NataGameCategory, { label: string; homeTab: string }> = {
  game: { label: "Top-Up Game", homeTab: "voucher_game" },
  voucher: { label: "Voucher Game", homeTab: "voucher_game" },
  pulsa: { label: "Pulsa", homeTab: "pulsa_data" },
  data: { label: "Paket Data", homeTab: "pulsa_data" },
  pln: { label: "Token PLN", homeTab: "pln_ewallet" },
  ewallet: { label: "E-Wallet", homeTab: "pln_ewallet" },
};

function getEffectiveSkuPrice(sku: NataPublicSku): number {
  return sku.flash_sale ? sku.flash_sale.promo_price_idr : sku.selling_price_idr;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `nata_${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
  }
  return `nata_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function smoothScrollAndFocus(el: HTMLElement | null) {
  if (!el || typeof window === "undefined") return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  if (typeof (el as HTMLInputElement).focus === "function") {
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }
}

export function NataTopupView({
  slug,
  initialSku,
  initialUid,
  initialZone,
}: {
  slug: string;
  initialSku?: string;
  initialUid?: string;
  initialZone?: string;
}) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-game-detail", slug],
    queryFn: () => getNataGameDetail({ data: { slug } }),
    staleTime: 25_000,
  });

  return (
    <NataShell brand={data?.brand} hideMobileBottomNav hideFloatingCs>
      <NataTopupCheckoutBody
        initialSku={initialSku}
        initialUid={initialUid}
        initialZone={initialZone}
        data={data}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
    </NataShell>
  );
}

function NataTopupCheckoutBody({
  initialSku,
  initialUid,
  initialZone,
  data,
  isLoading,
  isError,
  onRetry,
}: {
  initialSku?: string;
  initialUid?: string;
  initialZone?: string;
  data: Awaited<ReturnType<typeof getNataGameDetail>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const qc = useQueryClient();
  const { lang, member, recentOrders, openMemberModal } = useNataShell();
  const [repeat,setRepeat]=useState(false);
  const [reviewed,setReviewed]=useState(false);

  const uidRef = useRef<HTMLInputElement | null>(null);
  const zoneInputRef = useRef<HTMLInputElement | null>(null);
  const serverSelectRef = useRef<HTMLSelectElement | null>(null);
  const skuSectionRef = useRef<HTMLElement | null>(null);
  const waRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const voucherDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const emailDetailsRef = useRef<HTMLDetailsElement | null>(null);

  const [userId, setUserId] = useState(initialUid ?? "");
  const [zoneId, setZoneId] = useState(initialZone ?? "");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<NataPaymentMethod>("qris");
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(initialSku ?? null);
  const [voucherInput, setVoucherInput] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    title: string;
    discountIdr: number;
  } | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [checkingVoucher, setCheckingVoucher] = useState(false);

  const [plnInfo, setPlnInfo] = useState<{ name: string; power: string } | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);
  const [checkingPln, setCheckingPln] = useState(false);
  const [plnNotFound, setPlnNotFound] = useState(false);
  const lastPlnCheckRef = useRef<string>("");

  // Cek nama pemilik akun E-Wallet (DANA / GoPay) sebelum bayar
  const [ewalletOwner, setEwalletOwner] = useState<{ name: string; brand: string; number: string } | null>(null);
  const [ewalletOwnerError, setEwalletOwnerError] = useState<string | null>(null);
  const [checkingEwalletOwner, setCheckingEwalletOwner] = useState(false);
  const [ewalletOwnerUnsupported, setEwalletOwnerUnsupported] = useState(false);
  const lastEwalletCheckRef = useRef<string>("");

  const [guideOpen, setGuideOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());
  const [activeSubGroup, setActiveSubGroup] = useState<string>("all");
  const [skuSearch, setSkuSearch] = useState("");
  const [priceBracket, setPriceBracket] = useState<PriceBracketKey>("all");

  // Kontrol validasi pasca-interaksi per-field (zero premature error pada field yang belum disentuh)
  const [touched, setTouched] = useState<{
    uid: boolean;
    zone: boolean;
    wa: boolean;
    email: boolean;
  }>({ uid: false, zone: false, wa: false, email: false });
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  // Auto-isi kontak WhatsApp & Email dari profil Member saat login agar order pakai saldo instan
  useEffect(() => {
    if (!member) return;
    setWhatsapp((prev) => (prev.trim() ? prev : member.whatsapp));
    if (member.email) {
      setEmail((prev) => (prev.trim() ? prev : member.email ?? ""));
    }
  }, [member]);

  const game = data?.found ? data.game : null;
  const allSkus = data?.found ? data.skus : [];

  // Sinkronkan pre-seleksi SKU dari query `?sku=...` (misalnya klik dari TOP UP KILAT / Promo Fest / Beli Lagi)
  const initialBlockedSkuNotice = useMemo(() => {
    if (!initialSku || allSkus.length === 0 || !game) return null;
    const match = allSkus.find((s) => s.buyer_sku_code === initialSku);
    if (!match || match.availability === "ready") return null;
    const label = formatNataSkuAvailabilityLabel(match) ?? "Gangguan";
    const shortName = formatNataSkuCardTitle(
      match.display_name,
      game.name,
      game.slug,
      match.brand,
      match.sub_group,
    );
    return `Paket ${shortName} sedang tidak dapat dipesan (${label}). Silakan pilih nominal lain yang tersedia.`;
  }, [initialSku, allSkus, game]);

  useEffect(() => {
    if (!initialSku || allSkus.length === 0) return;
    const target = allSkus.find((s) => s.buyer_sku_code === initialSku && s.availability === "ready");
    if (target) {
      setSelectedSkuCode(target.buyer_sku_code);
    } else {
      setSelectedSkuCode((prev) => (prev === initialSku ? null : prev));
    }
  }, [initialSku, allSkus]);

  // Deteksi operator otomatis untuk kategori Pulsa & Paket Data
  const detectedCarrier = useMemo(() => {
    if (!game || (game.category !== "pulsa" && game.category !== "data")) return null;
    return detectIndonesianCarrier(userId);
  }, [game, userId]);

  const carrierFilteredSkus = useMemo(() => {
    if (!detectedCarrier) return allSkus;
    const matched = allSkus.filter((s) => matchesDetectedCarrier(s.brand, detectedCarrier));
    return matched.length > 0 ? matched : allSkus;
  }, [allSkus, detectedCarrier]);

  // Hapus pilihan SKU lama bila operator nomor HP berubah agar tidak salah kirim lintas operator
  useEffect(() => {
    if (!selectedSkuCode || carrierFilteredSkus.length === 0) return;
    const stillVisible = carrierFilteredSkus.some((s) => s.buyer_sku_code === selectedSkuCode);
    if (!stillVisible) {
      setSelectedSkuCode(null);
      setAppliedVoucher(null);
      setVoucherError(null);
    }
  }, [carrierFilteredSkus, selectedSkuCode]);

  // Rotasi idempotencyKey hanya ketika parameter transaksi berubah (retry gangguan jaringan tetap idempoten)
  useEffect(() => {
    setIdempotencyKey(createIdempotencyKey());
  }, [selectedSkuCode, userId, zoneId, paymentMethod, appliedVoucher?.code]);

  // Metadata nyata dari katalog live (zero angka rekaan)
  const catalogStats = useMemo(() => {
    const ready = carrierFilteredSkus.filter((s) => s.availability === "ready");
    const disrupted = carrierFilteredSkus.length - ready.length;
    const minPrice =
      ready.length > 0 ? Math.min(...ready.map((s) => getEffectiveSkuPrice(s))) : null;
    return {
      readyCount: ready.length,
      disruptedCount: disrupted,
      totalCount: carrierFilteredSkus.length,
      minPrice,
    };
  }, [carrierFilteredSkus]);

  const subGroups = useMemo(() => {
    const groups = new Map<string, NataPublicSku[]>();
    for (const sku of carrierFilteredSkus) {
      const key = sku.sub_group || "Pilihan Produk";
      const list = groups.get(key) ?? [];
      list.push(sku);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [carrierFilteredSkus]);

  // Reset tab jika sub_group aktif tidak lagi ada (misal setelah pergantian operator)
  useEffect(() => {
    if (activeSubGroup === "all") return;
    if (!subGroups.some(([k]) => k === activeSubGroup)) {
      setActiveSubGroup("all");
    }
  }, [subGroups, activeSubGroup]);

  const scopedSkus = useMemo(() => {
    if (activeSubGroup === "all") return carrierFilteredSkus;
    return carrierFilteredSkus.filter((s) => (s.sub_group || "Pilihan Produk") === activeSubGroup);
  }, [carrierFilteredSkus, activeSubGroup]);

  const availablePriceBrackets = useMemo(() => {
    const ready = scopedSkus.filter((s) => s.availability === "ready");
    if (ready.length < 12) return [] as Array<{ key: PriceBracketKey; label: string; count: number }>;

    const budgetCount = ready.filter((s) => getEffectiveSkuPrice(s) <= 25_000).length;
    const midCount = ready.filter((s) => {
      const p = getEffectiveSkuPrice(s);
      return p > 25_000 && p <= 100_000;
    }).length;
    const largeCount = ready.filter((s) => getEffectiveSkuPrice(s) > 100_000).length;

    const options: Array<{ key: PriceBracketKey; label: string; count: number }> = [
      { key: "all", label: "Semua", count: ready.length },
    ];
    if (budgetCount > 0) options.push({ key: "budget", label: "≤25rb", count: budgetCount });
    if (midCount > 0) options.push({ key: "mid", label: "25-100rb", count: midCount });
    if (largeCount > 0) options.push({ key: "large", label: ">100rb", count: largeCount });
    return options.length >= 3 ? options : [];
  }, [scopedSkus]);

  const showQuickFilterBar = scopedSkus.length >= 12 || availablePriceBrackets.length > 0;

  const filteredGroups = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const groupsToScan =
      activeSubGroup === "all"
        ? subGroups
        : subGroups.filter(([key]) => key === activeSubGroup);

    return groupsToScan
      .map(([groupTitle, skus]) => {
        const filtered = skus.filter((sku) => {
          if (q) {
            const hay = `${sku.display_name} ${sku.buyer_sku_code} ${sku.description ?? ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          if (priceBracket !== "all") {
            const p = getEffectiveSkuPrice(sku);
            if (priceBracket === "budget" && p > 25_000) return false;
            if (priceBracket === "mid" && (p <= 25_000 || p > 100_000)) return false;
            if (priceBracket === "large" && p <= 100_000) return false;
          }
          return true;
        });

        // Tampilkan paket yang siap kirim di atas, sisihkan sementara kosong/cut-off di rak bawah
        const readySkus = filtered.filter((s) => s.availability === "ready");
        const unavailableSkus = filtered.filter((s) => s.availability !== "ready");
        const isFiltered = Boolean(q || priceBracket !== "all");
        const spotlightSkus =
          !isFiltered && readySkus.length > 2 ? readySkus.filter((s) => isNataSpotlightSku(s)) : [];
        const spotlightSet = new Set(spotlightSkus.map((s) => s.buyer_sku_code));
        const regularReadySkus = readySkus.filter((s) => !spotlightSet.has(s.buyer_sku_code));

        return {
          groupTitle,
          spotlightSkus,
          regularReadySkus,
          unavailableSkus,
          totalVisible: filtered.length,
        };
      })
      .filter((g) => g.totalVisible > 0);
  }, [subGroups, activeSubGroup, skuSearch, priceBracket]);

  const totalFilteredSkus = useMemo(
    () => filteredGroups.reduce((sum, g) => sum + g.totalVisible, 0),
    [filteredGroups],
  );

  const selectedSku = useMemo(
    () => allSkus.find((s) => s.buyer_sku_code === selectedSkuCode) ?? null,
    [allSkus, selectedSkuCode],
  );

  const selectedShortTitle = useMemo(() => {
    if (!selectedSku || !game) return null;
    return formatNataSkuCardTitle(
      selectedSku.display_name,
      game.name,
      game.slug,
      selectedSku.brand,
      selectedSku.sub_group,
    );
  }, [selectedSku, game]);

  const effectivePrice = selectedSku ? getEffectiveSkuPrice(selectedSku) : 0;
  const discountIdr = appliedVoucher
    ? Math.min(appliedVoucher.discountIdr, Math.max(0, effectivePrice - 1000))
    : 0;
  const afterDiscount = Math.max(0, effectivePrice - discountIdr);
  const isBalanceMethod = paymentMethod === "balance";
  const memberBalanceIdr = member?.balanceIdr ?? 0;
  const balanceSufficient = Boolean(member && selectedSku && memberBalanceIdr >= afterDiscount);
  const balanceShortfall = selectedSku ? Math.max(0, afterDiscount - memberBalanceIdr) : 0;
  const adminFeeIdr =
    !isBalanceMethod && data?.found && selectedSku
      ? computeNataTieredAdminFee(
          afterDiscount,
          data.feeTiers ?? [],
          data.qrisAdminFeeFlat || 0,
          data.qrisAdminFeePercent || 0,
        )
      : 0;
  const estimatedTotal = afterDiscount + adminFeeIdr;
  useEffect(()=>{
    if(!member||!game||!initialSku||initialUid||initialZone||userId||zoneId)return;
    try{
      const raw=sessionStorage.getItem("nata-repeat");
      if(!raw)return;
      sessionStorage.removeItem("nata-repeat");
      const intent=JSON.parse(raw);
      if(intent.owner!==member.id||Date.now()-intent.at>60000)return;
      const order=recentOrders.find(o=>o.invoice_number===intent.invoice&&o.game_slug===game.slug&&o.buyer_sku_code===initialSku&&o.payment_status==="paid"&&o.fulfillment_status==="succeeded"&&!o.wallet_refund_state);
      if(!order)return;
      setUserId(order.target_user_id);
      setZoneId(order.target_zone_id);
      setRepeat(true);
    }catch{ return; }
  },[member,game,initialSku,initialUid,initialZone,recentOrders,userId,zoneId]);
  useEffect(()=>setReviewed(false),[estimatedTotal,selectedSkuCode,userId,zoneId,paymentMethod]);
  const qrisRangeError =
    !isBalanceMethod && data?.found && selectedSku
      ? estimatedTotal < data.qrisMinAmount
        ? `Nominal minimum QRIS ${formatIdr(data.qrisMinAmount)}.`
        : estimatedTotal > data.qrisMaxAmount
          ? `Nominal melebihi batas QRIS ${formatIdr(data.qrisMaxAmount)}. Gunakan Saldo Member.`
          : null
      : null;

  const allSkusDisrupted = catalogStats.totalCount > 0 && catalogStats.readyCount === 0;
  const serviceUnavailableNotice =
    data?.found && !data.serviceActive
      ? "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."
      : data?.found && data.depositBlocked
        ? "Saldo server sedang diisi ulang rutin. Pemesanan baru akan segera dibuka kembali."
        : allSkusDisrupted
          ? `Seluruh paket untuk ${game?.name ?? "produk ini"} sedang gangguan atau dalam jam cut-off dari server penyedia. Pemesanan sementara ditutup.`
          : null;

  // Evaluasi kesiapan tiap bagian form secara real-time
  const targetValidation = useMemo(() => {
    if (!game) return { ok: false as const, error: "Produk tidak ditemukan." };
    return combineGameTarget(game.input_mode, userId, zoneId);
  }, [game, userId, zoneId]);

  const isTargetReady = targetValidation.ok;
  const isSkuReady = Boolean(selectedSku);
  const isWaValid = isValidIndonesianWhatsapp(whatsapp);
  const isEmailValid = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  // Status error per-field (hanya tampil setelah interaksi pada field tersebut - accessible-error-announcement)
  const uidInvalid = Boolean(
    game &&
      touched.uid &&
      (!userId.trim() ||
        (game.input_mode === "user_id_only" && !targetValidation.ok) ||
        (game.input_mode === "phone_number" && !targetValidation.ok) ||
        (game.input_mode === "pln_meter" && !targetValidation.ok) ||
        userId.trim().length < 3),
  );
  const zoneInvalid = Boolean(
    game &&
      (game.input_mode === "user_id_and_zone" || game.input_mode === "user_id_and_server") &&
      touched.zone &&
      (game.input_mode === "user_id_and_zone"
        ? zoneId.trim().length < 2 || zoneId.trim().length > 12
        : !zoneId.trim()),
  );
  const waInvalid = Boolean(touched.wa && !isWaValid);
  const emailInvalid = Boolean(touched.email && !isEmailValid);

  const storeBlocked = Boolean(
    !data?.found ||
      !data.serviceActive ||
      data.depositBlocked ||
      allSkusDisrupted ||
      Boolean(selectedSku && selectedSku.availability !== "ready") ||
      (!isBalanceMethod && !data.qrisReady) ||
      Boolean(qrisRangeError),
  );

  const mobileCtaLabel = useMemo(() => {
    if (submitting) return "Memproses...";
    if (!isSkuReady) return "Pilih Paket";
    if (!isTargetReady) return "Lengkapi ID";
    if (!isWaValid) return "Isi WhatsApp";
    if (isBalanceMethod) {
      if (!member) return "Masuk & Bayar";
      if (!balanceSufficient) return "Isi Saldo";
      return "Bayar Saldo";
    }
    return "Bayar QRIS";
  }, [submitting, isSkuReady, isTargetReady, isWaValid, isBalanceMethod, member, balanceSufficient]);

  const focusTargetField = () => {
    if (!userId.trim() || userId.trim().length < 3) {
      smoothScrollAndFocus(uidRef.current);
      return;
    }
    if (game?.input_mode === "user_id_and_zone") {
      smoothScrollAndFocus(zoneInputRef.current);
      return;
    }
    if (game?.input_mode === "user_id_and_server") {
      smoothScrollAndFocus(serverSelectRef.current);
      return;
    }
    smoothScrollAndFocus(uidRef.current);
  };

  const handleCheckPln = async (opts?: { silent?: boolean }) => {
    const clean = userId.replace(/[^0-9]/g, "");
    if (!/^[0-9]{11,13}$/.test(clean)) {
      if (opts?.silent) return;
      const msg = "Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka.";
      setPlnError(msg);
      setLiveAnnouncement(msg);
      return;
    }
    if (opts?.silent && lastPlnCheckRef.current === clean) return;
    lastPlnCheckRef.current = clean;
    setCheckingPln(true);
    setPlnError(null);
    setPlnInfo(null);
    setPlnNotFound(false);
    try {
      const res = await inquireNataPlnTarget({ data: { customerNo: clean } });
      if (res.ok) {
        setPlnInfo({ name: res.name, power: res.segmentPower });
        setLiveAnnouncement(`ID PLN valid atas nama ${res.name}.`);
      } else {
        setPlnNotFound("notFound" in res && Boolean(res.notFound));
        setPlnError(res.error);
        setLiveAnnouncement(res.error);
      }
    } catch {
      setPlnError("Gagal memeriksa ID Pelanggan PLN saat ini.");
    } finally {
      setCheckingPln(false);
    }
  };

  const handleCheckEwalletOwner = async (opts?: { silent?: boolean }) => {
    if (!game || game.category !== "ewallet" || ewalletOwnerUnsupported) return;
    const clean = userId.replace(/[^0-9]/g, "");
    if (!/^0?8[0-9]{8,13}$/.test(clean)) {
      if (!opts?.silent) {
        const msg = "Nomor e-wallet harus diawali 08 dan 10 sampai 14 digit.";
        setEwalletOwnerError(msg);
        setLiveAnnouncement(msg);
      }
      return;
    }
    if (opts?.silent && lastEwalletCheckRef.current === clean) return;
    lastEwalletCheckRef.current = clean;
    setCheckingEwalletOwner(true);
    setEwalletOwnerError(null);
    setEwalletOwner(null);
    try {
      const res = await inquireNataEwalletOwner({ data: { gameSlug: game.slug, customerNo: clean } });
      if (res.ok) {
        setEwalletOwner({ name: res.name, brand: res.brand, number: clean });
        setLiveAnnouncement(`Nomor ${res.brand} atas nama ${res.name}.`);
      } else if ("unsupported" in res && res.unsupported) {
        setEwalletOwnerUnsupported(true);
      } else {
        setEwalletOwnerError(res.error);
        setLiveAnnouncement(res.error);
      }
    } catch {
      setEwalletOwnerError("Nama pemilik belum bisa dicek saat ini. Anda tetap bisa lanjut bila nomor sudah benar.");
    } finally {
      setCheckingEwalletOwner(false);
    }
  };

  const handleApplyVoucher = async () => {
    const code = voucherInput.trim().toUpperCase();
    if (code.length < 3) {
      setVoucherError("Masukkan kode voucher minimal 3 karakter.");
      return;
    }
    if (!selectedSku || !game) {
      setVoucherError("Pilih nominal terlebih dahulu sebelum menerapkan voucher.");
      smoothScrollAndFocus(skuSectionRef.current);
      return;
    }
    setCheckingVoucher(true);
    setVoucherError(null);
    try {
      const res = await previewNataVoucher({
        data: { code, gameSlug: game.slug, amountIdr: effectivePrice },
      });
      if (res.ok) {
        setAppliedVoucher({ code: res.code, title: res.title, discountIdr: res.discountIdr });
        setLiveAnnouncement(`Voucher ${res.code} aktif, hemat ${formatIdr(res.discountIdr)}.`);
      } else {
        setAppliedVoucher(null);
        setVoucherError(res.error);
        setLiveAnnouncement(res.error);
      }
    } catch {
      setVoucherError("Gagal memeriksa voucher.");
    } finally {
      setCheckingVoucher(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!game || !data?.found) return;
    if (storeBlocked) {
      if (qrisRangeError) {
        setSubmitError(qrisRangeError);
        setLiveAnnouncement(qrisRangeError);
      }
      return;
    }

    if (!selectedSku) {
      const msg = "Pilih nominal produk yang ingin dibeli terlebih dahulu.";
      setSubmitError(msg);
      setLiveAnnouncement(msg);
      smoothScrollAndFocus(skuSectionRef.current);
      return;
    }

    const targetCheck = combineGameTarget(game.input_mode, userId, zoneId);
    if (targetCheck.ok && game.input_mode === "pln_meter" && plnNotFound) {
      const msg = "Nomor meter / ID pelanggan PLN tidak ditemukan. Perbaiki nomornya sebelum membayar.";
      setSubmitError(msg);
      setLiveAnnouncement(msg);
      smoothScrollAndFocus(uidRef.current);
      return;
    }
    if (!targetCheck.ok) {
      setTouched((prev) => ({
        ...prev,
        uid: !userId.trim() || userId.trim().length < 3 ? true : prev.uid,
        zone:
          userId.trim().length >= 3 &&
          (game.input_mode === "user_id_and_zone" || game.input_mode === "user_id_and_server")
            ? true
            : prev.zone,
      }));
      setSubmitError(targetCheck.error);
      setLiveAnnouncement(targetCheck.error);
      focusTargetField();
      return;
    }

    if (!isValidIndonesianWhatsapp(whatsapp)) {
      const msg = "Masukkan nomor WhatsApp aktif Indonesia diawali 08 (10-14 digit).";
      setTouched((prev) => ({ ...prev, wa: true }));
      setSubmitError(msg);
      setLiveAnnouncement(msg);
      smoothScrollAndFocus(waRef.current);
      return;
    }

    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "Format alamat email struk tidak valid.";
      setTouched((prev) => ({ ...prev, email: true }));
      if (emailDetailsRef.current) emailDetailsRef.current.open = true;
      setSubmitError(msg);
      setLiveAnnouncement(msg);
      setTimeout(() => smoothScrollAndFocus(emailRef.current), 40);
      return;
    }

    if (isBalanceMethod) {
      if (!member) {
        setSubmitError("Masuk akun member untuk membayar langsung menggunakan Saldo.");
        openMemberModal("wallet");
        return;
      }
      if (memberBalanceIdr < afterDiscount) {
        setSubmitError(
          `Saldo Anda ${formatIdr(memberBalanceIdr)} belum mencukupi total ${formatIdr(afterDiscount)}. Isi saldo atau pilih bayar QRIS.`,
        );
        openMemberModal("wallet");
        return;
      }
    } else if (qrisRangeError) {
      setSubmitError(qrisRangeError);
      return;
    }

    if(repeat&&!reviewed){
      setSubmitError("Periksa kembali tujuan dan harga terbaru, lalu centang konfirmasi beli lagi.");
      smoothScrollAndFocus(uidRef.current);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await createNataGuestOrder({
        data: {
          gameSlug: game.slug,
          buyerSkuCode: selectedSku.buyer_sku_code,
          expectedTotalIdr:estimatedTotal,
          userId: targetCheck.userId,
          zoneId: targetCheck.zoneId,
          nickname: plnInfo?.name ?? ewalletOwner?.name ?? "",
          whatsapp: whatsapp.trim(),
          email: cleanEmail,
          voucherCode: appliedVoucher?.code ?? "",
          paymentMethod,
          idempotencyKey,
        },
      });

      if (!res.ok) {
        setSubmitError(res.error);
        setLiveAnnouncement(res.error);
        setIdempotencyKey(createIdempotencyKey());
        return;
      }

      if (isBalanceMethod) {
        void qc.invalidateQueries({ queryKey: ["nata-member-state"] });
        void qc.invalidateQueries({ queryKey: ["nata-member-wallet"] });
      }

      saveLocalNataOrder({
        invoiceNumber: res.invoiceNumber,
        guestToken: res.guestToken,
        gameName: game.name,
        productName: selectedSku.display_name,
        payableAmount: res.order.payable_amount_idr,
        createdAt: res.order.created_at,
      });

      const targetUrl = `${resolveNataHref(`/invoice/${res.invoiceNumber}`)}?t=${encodeURIComponent(res.guestToken)}`;
      window.location.assign(targetUrl);
    } catch {
      // Jangan rotasi idempotencyKey pada error jaringan agar klik ulang tetap aman tanpa double-order
      setSubmitError("Terjadi gangguan koneksi saat membuat pesanan. Klik lagi untuk memastikan status pesanan.");
    } finally {
      setSubmitting(false);
    }
  };

  const categoryMeta = game ? CATEGORY_LABELS[game.category] : null;
  const isDualTarget =
    game?.input_mode === "user_id_and_zone" || game?.input_mode === "user_id_and_server";

  const renderSkuTile = (sku: NataPublicSku, variant: "regular" | "spotlight") => {
    if (!game) return null;
    const selected = selectedSkuCode === sku.buyer_sku_code;
    const unavail = formatNataSkuAvailabilityLabel(sku);
    const disabled = sku.availability !== "ready";
    const isOutageBadge = sku.availability === "outage" || sku.availability === "unavailable";
    const displayPrice = getEffectiveSkuPrice(sku);
    const strikePrice = sku.flash_sale ? sku.flash_sale.original_price_idr : sku.strike_price_idr;
    const shortTitle = formatNataSkuCardTitle(
      sku.display_name,
      game.name,
      game.slug,
      sku.brand,
      sku.sub_group,
    );

    return (
      <button
        key={sku.buyer_sku_code}
        type="button"
        disabled={disabled}
        title={disabled ? sku.availability_note || unavail || "Sedang gangguan" : undefined}
        onClick={() => {
          if (disabled) return;
          setSelectedSkuCode(sku.buyer_sku_code);
          setAppliedVoucher(null);
          setVoucherError(null);
          setSubmitError(null);
        }}
        aria-pressed={selected}
        aria-label={`${sku.display_name}, ${unavail ? `tidak tersedia: ${unavail}` : formatIdr(displayPrice)}`}
        className={`nata-sku-tile ${variant === "spotlight" ? "!min-h-[5.5rem] !p-3.5" : ""}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <NataItemCurrencyIcon
              gameSlug={game.slug}
              skuName={sku.display_name}
              brand={sku.brand}
              alt=""
              size={variant === "spotlight" ? 30 : 24}
            />
            <span
              className={`min-w-0 font-bold leading-snug text-[var(--nata-text)] ${
                variant === "spotlight" ? "text-[13px] sm:text-sm" : "text-xs sm:text-[13px]"
              }`}
            >
              {shortTitle}
            </span>
          </div>

          {selected ? (
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
            >
              <Check className="h-3 w-3" />
            </span>
          ) : null}
        </div>

        <div className="mt-2.5 flex flex-wrap items-end justify-between gap-1.5">
          {unavail ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-bold ${
                isOutageBadge
                  ? "border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] text-[var(--nata-bad-ink)]"
                  : "border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] text-[var(--nata-warn-ink)]"
              }`}
            >
              {isOutageBadge ? (
                <AlertCircle className="h-3 w-3 shrink-0" />
              ) : (
                <Clock className="h-3 w-3 shrink-0" />
              )}
              {unavail}
            </span>
          ) : (
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span
                className={`nata-num font-extrabold ${
                  variant === "spotlight" ? "text-sm sm:text-[15px]" : "text-[13px] sm:text-sm"
                } ${
                  sku.flash_sale
                    ? "text-[var(--nata-gold-text)]"
                    : selected
                      ? "text-[var(--nata-rose)]"
                      : "text-[var(--nata-text)]"
                }`}
              >
                {formatIdr(displayPrice)}
              </span>
              {strikePrice && strikePrice > displayPrice ? (
                <span className="nata-num text-[11px] text-[var(--nata-subtle)] line-through">
                  {formatIdr(strikePrice)}
                </span>
              ) : null}
            </div>
          )}

          {sku.flash_sale ? (
            <span className="inline-flex items-center gap-1 rounded bg-[var(--nata-warn-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--nata-warn-ink)]">
              <Flame className="h-3 w-3" />
              Sisa {sku.flash_sale.remaining}
            </span>
          ) : sku.badge_text ? (
            <span className="rounded bg-[var(--nata-accent-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--nata-accent-soft-ink)]">
              {sku.badge_text}
            </span>
          ) : null}
        </div>
      </button>
    );
  };

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <div className="mx-auto max-w-6xl px-4 pt-3 pb-10 sm:pt-5 lg:pb-14">
        {/* Breadcrumb Ringkas & Nyata */}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--nata-muted)]">
          <a
            href={resolveNataHref("/")}
            className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {lang === "en" ? "Catalog" : "Katalog"}
          </a>
          {categoryMeta ? (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-[var(--nata-subtle)]" aria-hidden="true" />
              <a
                href={resolveNataHref(`/?tab=${categoryMeta.homeTab}`)}
                className="inline-flex min-h-9 items-center hover:text-[var(--nata-text)]"
              >
                {categoryMeta.label}
              </a>
            </>
          ) : null}
          {game ? (
            <>
              <ChevronRight className="hidden h-3.5 w-3.5 text-[var(--nata-subtle)] sm:inline" aria-hidden="true" />
              <span className="hidden font-semibold text-[var(--nata-text)] sm:inline" aria-current="page">
                {game.name}
              </span>
            </>
          ) : null}
        </nav>

        {isLoading ? (
          <div className="mt-5 grid gap-6 lg:grid-cols-12" aria-busy="true" aria-label="Memuat produk top-up">
            <div className="space-y-4 lg:col-span-8">
              <div className="h-20 animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
              <div className="h-36 animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="h-20 animate-pulse rounded-xl bg-[var(--nata-surface-2)]" />
                ))}
              </div>
            </div>
            <div className="h-72 animate-pulse rounded-2xl bg-[var(--nata-surface-2)] lg:col-span-4" />
          </div>
        ) : isError ? (
          <div className="nata-card mt-5 p-8 text-center">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--nata-bad-ink)]" />
            <h1 className="nata-topup-title mt-3 text-xl font-bold text-[var(--nata-text)]">
              Gagal Memuat Data Produk
            </h1>
            <p className="nata-topup-copy mt-1.5 text-sm text-[var(--nata-muted)]">
              Periksa koneksi internet Anda lalu muat ulang halaman ini.
            </p>
            <button type="button" onClick={onRetry} className="nata-btn-primary mt-5">
              <RotateCcw className="h-4 w-4" />
              Muat Ulang
            </button>
          </div>
        ) : !data?.found || !game ? (
          <div className="nata-card mt-5 p-8 text-center">
            <h1 className="nata-topup-title text-xl font-bold text-[var(--nata-text)]">
              Produk Tidak Ditemukan
            </h1>
            <p className="nata-topup-copy mt-2 text-sm text-[var(--nata-muted)]">
              Game atau layanan yang Anda buka tidak tersedia atau sedang dinonaktifkan.
            </p>
            <a href={resolveNataHref("/")} className="nata-btn-primary mt-5">
              Lihat Semua Produk
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} noValidate className="nata-checkout mt-3 grid gap-6 lg:grid-cols-12">
            {/* KOLOM KIRI: Header Ringkas + Kanvas Checkout Editorial */}
            <div className="min-w-0 lg:col-span-8">
              {serviceUnavailableNotice ? (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--nata-warn-ink)]"
                >
                  <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{serviceUnavailableNotice}</span>
                </div>
              ) : null}

              {/* Band Identitas Produk Ringkas (Mobile & Desktop 1 baris bersih, zero boilerplate trust wall) */}
              <header className="flex items-center gap-3.5 pb-5 sm:gap-4 sm:pb-6">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] sm:h-16 sm:w-16">
                  <NataGameAppIcon
                    slug={game.slug}
                    name={game.name}
                    category={game.category}
                    coverUrl={game.cover_url}
                    accentHex={game.accent_hex}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h1 className="nata-topup-title text-lg font-extrabold text-[var(--nata-text)] sm:text-2xl">
                      {game.name}
                    </h1>
                    {game.publisher ? (
                      <span className="text-xs font-medium text-[var(--nata-muted)]">
                        {game.publisher}
                      </span>
                    ) : null}
                  </div>

                  {game.description ? (
                    <p className="nata-topup-copy mt-0.5 hidden text-xs text-[var(--nata-muted)] sm:block">
                      {game.description}
                    </p>
                  ) : null}

                  {/* Metadata Fakta Katalog Nyata + Aksi Panduan ID */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--nata-muted)]">
                    {catalogStats.minPrice !== null ? (
                      <span className="nata-num">
                        Mulai{" "}
                        <strong className="font-bold text-[var(--nata-text)]">
                          {formatIdr(catalogStats.minPrice)}
                        </strong>
                      </span>
                    ) : null}
                    {catalogStats.readyCount > 0 ? (
                      <>
                        <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                          ·
                        </span>
                        <span className="nata-num">{catalogStats.readyCount} paket siap</span>
                      </>
                    ) : catalogStats.totalCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--nata-bad-ink)]">
                        <AlertCircle className="h-3 w-3" />
                        Sedang gangguan
                      </span>
                    ) : null}
                    {catalogStats.disruptedCount > 0 && catalogStats.readyCount > 0 ? (
                      <>
                        <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                          ·
                        </span>
                        <span className="nata-num font-semibold text-[var(--nata-warn-ink)]">
                          {catalogStats.disruptedCount} gangguan
                        </span>
                      </>
                    ) : null}
                    {game.id_guide ? (
                      <>
                        <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => setGuideOpen(true)}
                          className="inline-flex min-h-7 items-center gap-1 font-semibold text-[var(--nata-rose)] hover:underline"
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                          Cara Cek ID
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </header>

              {/* BAGIAN A: Data Akun / Nomor Tujuan */}
              <section
                aria-labelledby="nata-sec-target"
                className="border-t border-[var(--nata-border)] py-5 sm:py-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2
                      id="nata-sec-target"
                      className="text-[15px] font-bold text-[var(--nata-text)] sm:text-base"
                    >
                      <span className="nata-step-number">1</span> Data tujuan
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                      Periksa kembali sebelum bayar karena pesanan dikirim otomatis ke tujuan ini.
                    </p>
                  </div>

                  {isTargetReady ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--nata-good-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Terisi
                    </span>
                  ) : null}
                </div>

                {member&&game.category==="game"&&<QuickAccounts owner={member.id} slug={game.slug} uid={userId} zone={zoneId} valid={isTargetReady}
                  pick={(uid,zone)=>{setUserId(uid);setZoneId(zone);setAppliedVoucher(null);setSubmitError(null);setRepeat(true);setReviewed(false);uidRef.current?.focus()}}/>}
                {repeat&&<label className="nata-library flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={reviewed} disabled={!selectedSku||!isTargetReady} onChange={e=>{setReviewed(e.target.checked);setSubmitError(null)}}/>
                  Saya sudah memeriksa tujuan {[userId,zoneId].filter(Boolean).join(" / ")} dan {selectedSku?`${selectedSku.display_name} seharga ${formatIdr(estimatedTotal)}${isBalanceMethod?"":" sebelum kode unik QRIS"}`:"nominal yang akan dibeli"}.
                </label>}
                <div
                  className={`mt-3.5 grid gap-3 ${
                    game.input_mode === "user_id_and_zone"
                      ? "grid-cols-[minmax(0,1fr)_6.5rem] sm:grid-cols-[minmax(0,1fr)_11.5rem]"
                      : isDualTarget
                        ? "sm:grid-cols-2"
                        : "grid-cols-1"
                  }`}
                >
                  <div className="min-w-0">
                    <label
                      htmlFor="nata-target-uid"
                      className="mb-1.5 block text-xs font-bold text-[var(--nata-text)]"
                    >
                      {game.user_id_label}
                    </label>
                    <div className="nata-field-row flex gap-2">
                      <input
                        ref={uidRef}
                        id="nata-target-uid"
                        type={game.input_mode === "phone_number" ? "tel" : "text"}
                        inputMode={
                          game.input_mode === "phone_number" ||
                          game.input_mode === "pln_meter" ||
                          game.input_mode === "user_id_and_zone"
                            ? "numeric"
                            : "text"
                        }
                        autoComplete={game.input_mode === "phone_number" ? "tel-national" : "off"}
                        required
                        minLength={3}
                        value={userId}
                        onChange={(e) => {
                          setUserId(e.target.value);
                          setPlnInfo(null);
                          setPlnError(null);
                          setPlnNotFound(false);
                          setEwalletOwner(null);
                          setEwalletOwnerError(null);
                          if (submitError) setSubmitError(null);
                        }}
                        onBlur={() => {
                          setTouched((prev) => ({ ...prev, uid: true }));
                          if (game.input_mode === "pln_meter") void handleCheckPln({ silent: true });
                          if (game.category === "ewallet") void handleCheckEwalletOwner({ silent: true });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && game.input_mode === "pln_meter") {
                            e.preventDefault();
                            void handleCheckPln();
                          }
                          if (e.key === "Enter" && game.category === "ewallet" && !ewalletOwnerUnsupported) {
                            e.preventDefault();
                            void handleCheckEwalletOwner();
                          }
                        }}
                        placeholder={game.user_id_placeholder || "Masukkan ID tujuan"}
                        aria-invalid={uidInvalid ? "true" : "false"}
                        aria-describedby={uidInvalid ? "nata-uid-error" : undefined}
                        className={`nata-input nata-mono min-h-11 ${uidInvalid ? "nata-invalid" : ""}`}
                      />
                      {game.input_mode === "pln_meter" ? (
                        <button
                          type="button"
                          onClick={() => void handleCheckPln()}
                          disabled={checkingPln}
                          className="nata-btn-secondary min-h-11 shrink-0"
                        >
                          {checkingPln ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cek ID"}
                        </button>
                      ) : null}
                      {game.category === "ewallet" && !ewalletOwnerUnsupported ? (
                        <button
                          type="button"
                          onClick={() => void handleCheckEwalletOwner()}
                          disabled={checkingEwalletOwner}
                          className="nata-btn-secondary min-h-11 shrink-0"
                        >
                          {checkingEwalletOwner ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-label="Mengecek nama pemilik" />
                          ) : (
                            "Cek Nama"
                          )}
                        </button>
                      ) : null}
                    </div>
                    <p id="nata-uid-error" className="nata-field-error">
                      {!targetValidation.ok && uidInvalid
                        ? targetValidation.error
                        : `Isi ${game.user_id_label} dengan benar.`}
                    </p>
                  </div>

                  {game.input_mode === "user_id_and_zone" ? (
                    <div className="min-w-0">
                      <label
                        htmlFor="nata-target-zone"
                        className="mb-1.5 block text-xs font-bold text-[var(--nata-text)]"
                      >
                        {game.zone_id_label || "Zone ID"}
                      </label>
                      <input
                        ref={zoneInputRef}
                        id="nata-target-zone"
                        type="text"
                        inputMode="numeric"
                        required
                        minLength={2}
                        maxLength={12}
                        value={zoneId}
                        onChange={(e) => {
                          setZoneId(e.target.value);
                          if (submitError) setSubmitError(null);
                        }}
                        onBlur={() => setTouched((prev) => ({ ...prev, zone: true }))}
                        placeholder={(game.zone_id_placeholder || "1234").replace(/^contoh:\s*/i, "")}
                        aria-invalid={zoneInvalid ? "true" : "false"}
                        aria-describedby={zoneInvalid ? "nata-zone-error" : undefined}
                        className={`nata-input nata-mono min-h-11 ${zoneInvalid ? "nata-invalid" : ""}`}
                      />
                      <p id="nata-zone-error" className="nata-field-error">
                        Isi 2-12 digit.
                      </p>
                    </div>
                  ) : null}

                  {game.input_mode === "user_id_and_server" ? (
                    <div className="min-w-0">
                      <label
                        htmlFor="nata-target-server"
                        className="mb-1.5 block text-xs font-bold text-[var(--nata-text)]"
                      >
                        {game.zone_id_label || "Server Akun"}
                      </label>
                      <select
                        ref={serverSelectRef}
                        id="nata-target-server"
                        required
                        value={zoneId}
                        onChange={(e) => {
                          setZoneId(e.target.value);
                          setTouched((prev) => ({ ...prev, zone: true }));
                          if (submitError) setSubmitError(null);
                        }}
                        onBlur={() => setTouched((prev) => ({ ...prev, zone: true }))}
                        aria-invalid={zoneInvalid ? "true" : "false"}
                        aria-describedby={zoneInvalid ? "nata-server-error" : undefined}
                        className={`nata-input min-h-11 ${zoneInvalid ? "nata-invalid" : ""}`}
                      >
                        <option value="">Pilih server</option>
                        {game.server_options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <p id="nata-server-error" className="nata-field-error">
                        Pilih server akun game Anda.
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Umpan Balik Kontekstual: Deteksi Operator / Info Pelanggan PLN */}
                {detectedCarrier ? (
                  <p className="mt-2.5 inline-flex items-center gap-2 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--nata-good-ink)]">
                    {resolvePpobBrandIcon(detectedCarrier.label) ? (
                      <img
                        src={resolvePpobBrandIcon(detectedCarrier.label) ?? ""}
                        alt=""
                        width={18}
                        height={18}
                        className="h-4 w-4 rounded object-cover"
                      />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Operator terdeteksi: {detectedCarrier.label}
                  </p>
                ) : null}

                {plnInfo ? (
                  <div className="mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1.5 text-xs text-[var(--nata-good-ink)]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Pelanggan PLN: <strong>{plnInfo.name}</strong>
                      {plnInfo.power ? ` · Daya ${plnInfo.power}` : ""}
                    </span>
                  </div>
                ) : null}

                {plnError ? (
                  <p role="alert" className="mt-2 text-xs font-medium text-[var(--nata-warn-ink)]">
                    {plnError}
                  </p>
                ) : null}

                {ewalletOwner ? (
                  <div className="mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1.5 text-xs text-[var(--nata-good-ink)]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Pemilik {ewalletOwner.brand}: <strong>{ewalletOwner.name}</strong>
                    </span>
                  </div>
                ) : null}

                {ewalletOwnerError ? (
                  <p role="alert" className="mt-2 text-xs font-medium text-[var(--nata-warn-ink)]">
                    {ewalletOwnerError}
                  </p>
                ) : null}
              </section>

              {/* BAGIAN B: Pilih Nominal (Hierarki Spotlight + Filter Pintar + Grid Container-Aware) */}
              <section
                ref={skuSectionRef}
                id="nata-sku-section"
                aria-labelledby="nata-sec-nominal"
                tabIndex={-1}
                className="border-t border-[var(--nata-border)] py-5 outline-none sm:py-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2
                      id="nata-sec-nominal"
                      className="text-[15px] font-bold text-[var(--nata-text)] sm:text-base"
                    >
                      <span className="nata-step-number">2</span> Pilih paket dan nominal
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                      Pilih satu paket lalu periksa total pesanan.
                    </p>
                  </div>

                  {selectedShortTitle ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-[var(--nata-accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--nata-accent-soft-ink)]">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{selectedShortTitle}</span>
                    </span>
                  ) : null}
                </div>

                {member?<ProductTools key={`${game.slug}:${selectedSkuCode}`} owner={member.id} slug={game.slug} skus={allSkus} selected={selectedSkuCode}/>:<button type="button" className="nata-btn-secondary mt-3 min-h-11" onClick={()=>openMemberModal("orders")}>Masuk untuk menyimpan favorit dan memantau harga</button>}
                {subGroups.length > 1 ? (
                  <div
                    role="tablist"
                    aria-label="Jenis produk"
                    className="nata-tablist mt-3.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeSubGroup === "all"}
                      onClick={() => {
                        setActiveSubGroup("all");
                        setPriceBracket("all");
                      }}
                      className="nata-tab-btn"
                    >
                      Semua
                      <span className="nata-num text-[11px] text-[var(--nata-subtle)]">
                        ({carrierFilteredSkus.length})
                      </span>
                    </button>
                    {subGroups.map(([grp, list]) => (
                      <button
                        key={grp}
                        type="button"
                        role="tab"
                        aria-selected={activeSubGroup === grp}
                        onClick={() => {
                          setActiveSubGroup(grp);
                          setPriceBracket("all");
                        }}
                        className="nata-tab-btn"
                      >
                        {grp}
                        <span className="nata-num text-[11px] text-[var(--nata-subtle)]">
                          ({list.length})
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {/* Bilah Pencarian & Filter Rentang Harga Pintar (hanya saat daftar panjang >= 12 SKU) */}
                {showQuickFilterBar ? (
                  <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative min-w-0 flex-1 sm:max-w-xs">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]"
                      />
                      <input
                        type="search"
                        value={skuSearch}
                        onChange={(e) => setSkuSearch(e.target.value)}
                        placeholder="Cari nominal (mis. 85, 170, Sakti)..."
                        aria-label="Cari nominal produk"
                        className="nata-input min-h-10 !py-2 !pr-9 !pl-9 text-xs"
                      />
                      {skuSearch ? (
                        <button
                          type="button"
                          onClick={() => setSkuSearch("")}
                          aria-label="Hapus pencarian nominal"
                          className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    {availablePriceBrackets.length > 0 ? (
                      <div
                        className="nata-no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
                        role="group"
                        aria-label="Filter rentang harga"
                      >
                        {availablePriceBrackets.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={priceBracket === opt.key}
                            onClick={() => setPriceBracket(opt.key)}
                            className="nata-filter-pill nata-num shrink-0"
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Peringatan bila tautan ?sku=... mengarah ke produk yang sedang gangguan */}
                {initialBlockedSkuNotice ? (
                  <div
                    role="alert"
                    className="mt-3.5 flex items-start gap-2 rounded-xl border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--nata-bad-ink)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{initialBlockedSkuNotice}</span>
                  </div>
                ) : null}

                {/* Daftar Nominal Container-Aware */}
                <div className="nata-sku-grid-container mt-4">
                  {carrierFilteredSkus.length === 0 ? (
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-6 text-center text-sm text-[var(--nata-muted)]">
                      Belum ada SKU Digiflazz yang terhubung ke {game.name}. Admin dapat
                      menyinkronkan katalog di Dashboard NataGamestore.
                    </div>
                  ) : totalFilteredSkus === 0 ? (
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-6 text-center">
                      <p className="text-sm font-semibold text-[var(--nata-text)]">
                        Tidak ada paket yang cocok
                        {skuSearch.trim() ? ` untuk "${skuSearch.trim()}"` : ""}.
                      </p>
                      <p className="mt-1 text-xs text-[var(--nata-muted)]">
                        Ubah kata kunci pencarian atau pilih rentang harga lainnya.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSkuSearch("");
                          setPriceBracket("all");
                        }}
                        className="nata-btn-secondary mt-3.5"
                      >
                        Reset Filter
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {filteredGroups.map(
                        ({
                          groupTitle,
                          spotlightSkus,
                          regularReadySkus,
                          unavailableSkus,
                        }) => (
                          <div key={groupTitle} className="space-y-3.5">
                            {filteredGroups.length > 1 ? (
                              <h3 className="text-xs font-bold text-[var(--nata-muted)]">
                                {groupTitle}
                              </h3>
                            ) : null}

                            {spotlightSkus.length > 0 ? (
                              <div className="space-y-2">
                                <p className="text-xs font-bold text-[var(--nata-gold-text)]">
                                  Promo & Membership Pilihan
                                </p>
                                <div className="nata-sku-featured-grid">
                                  {spotlightSkus.map((sku) => renderSkuTile(sku, "spotlight"))}
                                </div>
                              </div>
                            ) : null}

                            {regularReadySkus.length > 0 ? (
                              <div className="nata-sku-grid">
                                {regularReadySkus.map((sku) => renderSkuTile(sku, "regular"))}
                              </div>
                            ) : null}

                            {/* Paket sedang gangguan / cut-off tampil jelas dengan keterangan & terkunci tidak bisa diorder */}
                            {unavailableSkus.length > 0 ? (
                              <div className="space-y-2.5 pt-2">
                                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--nata-muted)]">
                                  <AlertCircle className="h-3.5 w-3.5 text-[var(--nata-bad-ink)]" />
                                  <span>
                                    Sedang Gangguan / Tidak Tersedia ({unavailableSkus.length})
                                  </span>
                                </div>
                                <div className="nata-sku-grid">
                                  {unavailableSkus.map((sku) => renderSkuTile(sku, "regular"))}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* BAGIAN C: Pembayaran & Kontak (Compact 2-Kolom + Progressive Disclosure Opsional) */}
              <section
                aria-labelledby="nata-sec-payment"
                className="space-y-5 border-t border-[var(--nata-border)] py-5 sm:py-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2
                      id="nata-sec-payment"
                      className="text-[15px] font-bold text-[var(--nata-text)] sm:text-base"
                    >
                      <span className="nata-step-number">3</span> Pembayaran dan kontak
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                      QRIS tanpa login atau potong langsung Saldo Member (0% admin).
                    </p>
                  </div>
                </div>

                {/* Pilihan Metode Bayar: 2-Kolom Seimbang pada Tablet/Desktop, Stack Rapi di HP */}
                <div
                  role="radiogroup"
                  aria-label="Pilih metode pembayaran"
                  className="grid gap-3 sm:grid-cols-2"
                >
                  {/* Opsi 1 (Default Guest): QRIS Otomatis Tanpa Login */}
                  <label className="flex cursor-pointer flex-col justify-between rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-3.5 transition-colors hover:border-[var(--nata-border-strong)] has-[:checked]:border-[var(--nata-accent)] has-[:checked]:bg-[var(--nata-accent-soft)] has-[:checked]:shadow-[inset_0_0_0_1px_var(--nata-accent)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--nata-accent)]">
                    <input
                      type="radio"
                      name="nata_payment_method"
                      value="qris"
                      checked={!isBalanceMethod}
                      onChange={() => {
                        setPaymentMethod("qris");
                        setSubmitError(null);
                      }}
                      className="sr-only"
                    />
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-surface-2)] text-[var(--nata-rose)]">
                          <QrCode className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-[var(--nata-text)]">
                            QRIS Otomatis
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              data.qrisReady
                                ? "text-[var(--nata-good-ink)]"
                                : "text-[var(--nata-bad-ink)]"
                            }`}
                          >
                            {data.qrisReady ? "Tanpa login · Aktif" : "Belum aktif"}
                          </span>
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          !isBalanceMethod
                            ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                            : "border-[var(--nata-border-strong)]"
                        }`}
                      >
                        {!isBalanceMethod ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs text-[var(--nata-muted)]">
                      DANA, GoPay, OVO, ShopeePay, M-Banking. Konfirmasi otomatis.
                    </p>
                  </label>

                  {/* Opsi 2: Saldo Member NataGamestore */}
                  <label className="flex cursor-pointer flex-col justify-between rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-3.5 transition-colors hover:border-[var(--nata-border-strong)] has-[:checked]:border-[var(--nata-accent)] has-[:checked]:bg-[var(--nata-accent-soft)] has-[:checked]:shadow-[inset_0_0_0_1px_var(--nata-accent)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--nata-accent)]">
                    <input
                      type="radio"
                      name="nata_payment_method"
                      value="balance"
                      checked={isBalanceMethod}
                      onChange={() => {
                        setPaymentMethod("balance");
                        setSubmitError(null);
                      }}
                      className="sr-only"
                    />
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-gold-soft)] text-[var(--nata-gold-text)]">
                          <Wallet className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-[var(--nata-text)]">
                            Saldo Member
                          </span>
                          <span className="nata-num text-[11px] font-semibold text-[var(--nata-good-ink)]">
                            {member ? formatIdr(memberBalanceIdr) : "Instan · 0% Admin"}
                          </span>
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          isBalanceMethod
                            ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                            : "border-[var(--nata-border-strong)]"
                        }`}
                      >
                        {isBalanceMethod ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs text-[var(--nata-muted)]">
                      {member
                        ? selectedSku && !balanceSufficient
                          ? `Saldo kurang ${formatIdr(balanceShortfall)} untuk paket ini.`
                          : "Potong pas tanpa kode unik, auto-refund jika gagal."
                        : "Order 1-klik tanpa scan ulang QRIS setiap transaksi."}
                    </p>
                  </label>
                </div>

                {/* Strip Aksi Kontekstual Saldo Member (hanya muncul saat metode Saldo dipilih & butuh login/isi saldo) */}
                {isBalanceMethod && !member ? (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3.5 py-2.5 text-xs">
                    <span className="text-[var(--nata-muted)]">
                      Masuk atau daftar akun member gratis untuk memakai Saldo Member.
                    </span>
                    <button
                      type="button"
                      onClick={() => openMemberModal("wallet")}
                      className="nata-btn-secondary min-h-9 !px-3 !py-1.5 !text-xs"
                    >
                      Masuk / Daftar
                    </button>
                  </div>
                ) : isBalanceMethod && member && selectedSku && !balanceSufficient ? (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3.5 py-2.5 text-xs">
                    <span className="font-medium text-[var(--nata-warn-ink)]">
                      Saldo kurang <strong className="nata-num">{formatIdr(balanceShortfall)}</strong> untuk paket ini.
                    </span>
                    <button
                      type="button"
                      onClick={() => openMemberModal("wallet")}
                      className="nata-btn-primary min-h-9 !px-3 !py-1.5 !text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Isi Saldo QRIS
                    </button>
                  </div>
                ) : null}

                {qrisRangeError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--nata-warn-ink)]"
                  >
                    {qrisRangeError}
                  </p>
                ) : null}

                {/* Nomor WhatsApp Wajib */}
                <div className="max-w-md">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="nata-wa" className="text-xs font-bold text-[var(--nata-text)]">
                      Nomor WhatsApp Aktif *
                    </label>
                    {isWaValid ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--nata-good-ink)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Valid
                      </span>
                    ) : null}
                  </div>
                  <input
                    ref={waRef}
                    id="nata-wa"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    required
                    pattern="(08|628)[0-9]{8,12}"
                    value={whatsapp}
                    onChange={(e) => {
                      setWhatsapp(e.target.value);
                      if (submitError) setSubmitError(null);
                    }}
                    onBlur={() => setTouched((prev) => ({ ...prev, wa: true }))}
                    placeholder="081234567890"
                    aria-invalid={waInvalid ? "true" : "false"}
                    aria-describedby={waInvalid ? "nata-wa-hint nata-wa-error" : "nata-wa-hint"}
                    className={`nata-input nata-mono min-h-11 ${waInvalid ? "nata-invalid" : ""}`}
                  />
                  <p id="nata-wa-hint" className="mt-1 text-[11px] text-[var(--nata-muted)]">
                    Gunakan nomor Anda sendiri untuk melacak pesanan dan menerima struk.
                    {!isBalanceMethod && (member
                      ? " Jika pengiriman gagal permanen, total pembayaran QRIS dikembalikan ke saldo akun ini."
                      : " Jika pengiriman gagal permanen, klaim seluruh pembayaran QRIS ke saldo Nata melalui invoice. Gunakan akun dengan nomor ini dan verifikasi lewat WhatsApp.")}
                  </p>
                  <p id="nata-wa-error" className="nata-field-error">
                    Masukkan nomor WhatsApp valid diawali 08 (10-14 digit).
                  </p>
                </div>

                {/* Opsi Sekunder Terlipat Rapi (<details> native uncontrolled - Modern Web Guidance: content-first-noise-reduction) */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {/* Kode Voucher Promo */}
                  <details ref={voucherDetailsRef} className="nata-disclosure">
                    <summary>
                      <Tag className="h-3.5 w-3.5 shrink-0 text-[var(--nata-muted)]" />
                      <span className="min-w-0 truncate">
                        {appliedVoucher
                          ? `Voucher ${appliedVoucher.code} (-${formatIdr(appliedVoucher.discountIdr)})`
                          : "Punya kode voucher?"}
                      </span>
                    </summary>
                    <div className="space-y-2 border-t border-[var(--nata-border)] px-3.5 py-3">
                      <div className="flex gap-2">
                        <input
                          id="nata-voucher"
                          type="text"
                          value={voucherInput}
                          onChange={(e) => {
                            setVoucherInput(e.target.value.toUpperCase());
                            setVoucherError(null);
                            if (appliedVoucher) setAppliedVoucher(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleApplyVoucher();
                            }
                          }}
                          placeholder="Kode voucher"
                          aria-label="Kode voucher promo"
                          className="nata-input nata-mono min-h-10 uppercase"
                        />
                        <button
                          type="button"
                          onClick={handleApplyVoucher}
                          disabled={checkingVoucher || !voucherInput.trim()}
                          className="nata-btn-secondary min-h-10 shrink-0"
                        >
                          {checkingVoucher ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            "Pakai"
                          )}
                        </button>
                      </div>
                      {appliedVoucher ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nata-good-ink)]">
                          <span>Hemat {formatIdr(appliedVoucher.discountIdr)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedVoucher(null);
                              setVoucherInput("");
                              setVoucherError(null);
                            }}
                            aria-label="Hapus voucher"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-black/10"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                      {voucherError ? (
                        <p role="alert" className="text-xs font-medium text-[var(--nata-bad-ink)]">
                          {voucherError}
                        </p>
                      ) : null}
                    </div>
                  </details>

                  {/* Email Struk Opsional */}
                  <details ref={emailDetailsRef} className="nata-disclosure">
                    <summary>
                      <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--nata-muted)]" />
                      <span className="min-w-0 truncate">
                        {email.trim() ? `Struk: ${email.trim()}` : "Email struk (opsional)"}
                      </span>
                    </summary>
                    <div className="border-t border-[var(--nata-border)] px-3.5 py-3">
                      <input
                        ref={emailRef}
                        id="nata-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (submitError) setSubmitError(null);
                        }}
                        onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                        placeholder="email@example.com"
                        aria-label="Email struk opsional"
                        aria-invalid={emailInvalid ? "true" : "false"}
                        aria-describedby={emailInvalid ? "nata-email-error" : undefined}
                        className={`nata-input min-h-10 ${emailInvalid ? "nata-invalid" : ""}`}
                      />
                      <p id="nata-email-error" className="nata-field-error">
                        Format email tidak valid.
                      </p>
                    </div>
                  </details>
                </div>
              </section>
            </div>

            {/* KOLOM KANAN: Tiket Ringkasan Pesanan Sticky (Desktop) */}
            <aside aria-label="Ringkasan pesanan" className="min-w-0 lg:col-span-4">
              <div className="nata-card sticky top-20 overflow-hidden">
                <h2 className="px-5 py-4 text-base font-extrabold">Ringkasan pesanan</h2>
                {/* Kepala Tiket: Mini Identitas Produk */}
                <div className="flex items-center gap-3 border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)]/60 px-5 py-3.5">
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[var(--nata-border-strong)]">
                    <NataGameAppIcon
                      slug={game.slug}
                      name={game.name}
                      category={game.category}
                      coverUrl={game.cover_url}
                      accentHex={game.accent_hex}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold text-[var(--nata-text)]">
                      {game.name}
                    </h2>
                    <p className="text-[11px] text-[var(--nata-muted)]">
                      {isBalanceMethod ? "Bayar via Saldo Member" : "Bayar via QRIS Otomatis"}
                    </p>
                  </div>
                </div>

                <div className="space-y-4 p-5">
                  {/* Checklist Kesiapan Interaktif (Klik untuk loncat ke bagian yang belum lengkap) */}
                  <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Status kelengkapan pesanan">
                    <button
                      type="button"
                      onClick={focusTargetField}
                      className={`flex min-h-9 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                        isTargetReady
                          ? "border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                          : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                      }`}
                    >
                      {isTargetReady ? <Check className="h-3 w-3 shrink-0" /> : null}
                      Tujuan
                    </button>
                    <button
                      type="button"
                      onClick={() => smoothScrollAndFocus(skuSectionRef.current)}
                      className={`flex min-h-9 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                        isSkuReady
                          ? "border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                          : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                      }`}
                    >
                      {isSkuReady ? <Check className="h-3 w-3 shrink-0" /> : null}
                      Paket
                    </button>
                    <button
                      type="button"
                      onClick={() => smoothScrollAndFocus(waRef.current)}
                      className={`flex min-h-9 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                        isWaValid
                          ? "border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                          : "border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                      }`}
                    >
                      {isWaValid ? <Check className="h-3 w-3 shrink-0" /> : null}
                      WhatsApp
                    </button>
                  </div>

                  {/* Preview Item Terpilih */}
                  <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]/60 p-3">
                    {selectedSku ? (
                      <div className="flex items-center gap-2.5">
                        <NataItemCurrencyIcon
                          gameSlug={game.slug}
                          skuName={selectedSku.display_name}
                          brand={selectedSku.brand}
                          alt=""
                          size={28}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold leading-snug text-[var(--nata-text)]">
                            {selectedShortTitle ?? selectedSku.display_name}
                          </div>
                          <div className="nata-mono mt-0.5 truncate text-[11px] text-[var(--nata-muted)]">
                            {userId.trim()
                              ? zoneId.trim()
                                ? `ID ${userId.trim()} (${zoneId.trim()})`
                                : `Tujuan ${userId.trim()}`
                              : "Tujuan belum diisi"}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--nata-muted)]">
                        Pilih salah satu nominal di kiri untuk melihat total pembayaran.
                      </p>
                    )}
                  </div>

                  {/* Rincian Biaya */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--nata-muted)]">Harga Paket</span>
                      <span className="nata-num font-semibold text-[var(--nata-text)]">
                        {selectedSku ? formatIdr(effectivePrice) : "-"}
                      </span>
                    </div>
                    {discountIdr > 0 ? (
                      <div className="flex items-center justify-between font-semibold text-[var(--nata-good-ink)]">
                        <span>Diskon ({appliedVoucher?.code})</span>
                        <span className="nata-num">-{formatIdr(discountIdr)}</span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--nata-muted)]">
                        {isBalanceMethod ? "Biaya Admin Saldo" : "Biaya Admin QRIS"}
                      </span>
                      <span
                        className={`nata-num font-semibold ${
                          adminFeeIdr === 0
                            ? "text-[var(--nata-good-ink)]"
                            : "text-[var(--nata-text)]"
                        }`}
                      >
                        {adminFeeIdr === 0 ? "Gratis (Rp0)" : formatIdr(adminFeeIdr)}
                      </span>
                    </div>
                    {isBalanceMethod && member && selectedSku ? (
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--nata-muted)]">Sisa Saldo</span>
                        <span
                          className={`nata-num font-bold ${
                            balanceSufficient
                              ? "text-[var(--nata-good-ink)]"
                              : "text-[var(--nata-bad-ink)]"
                          }`}
                        >
                          {balanceSufficient
                            ? formatIdr(memberBalanceIdr - estimatedTotal)
                            : `Kurang ${formatIdr(balanceShortfall)}`}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* Total Bayar */}
                  <div className="border-t border-[var(--nata-border)] pt-3">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-bold text-[var(--nata-text)]">Total Bayar</span>
                      <span className="nata-num text-xl font-extrabold text-[var(--nata-rose)]">
                        {selectedSku ? formatIdr(estimatedTotal) : "Rp0"}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--nata-subtle)]">
                      {isBalanceMethod
                        ? "Potong pas tanpa kode unik, kirim otomatis ke tujuan."
                        : "Ditambah kode unik Rp1-999 pada QRIS untuk verifikasi otomatis."}
                    </p>
                  </div>

                  {submitError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] p-3 text-xs font-medium text-[var(--nata-bad-ink)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={submitting || storeBlocked}
                    className="nata-btn-primary w-full py-3"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {isBalanceMethod ? "Memproses Saldo..." : "Membuat QRIS..."}
                      </>
                    ) : isBalanceMethod ? (
                      <>
                        <Wallet className="h-4 w-4" />
                        {!member
                          ? "Masuk & Bayar Pakai Saldo"
                          : !balanceSufficient && selectedSku
                            ? "Isi Saldo Member"
                            : "Bayar Pakai Saldo"}
                      </>
                    ) : (
                      <>
                        <QrCode className="h-4 w-4" />
                        Bayar via QRIS
                      </>
                    )}
                  </button>
                </div>
              </div>
            </aside>

            {/* Mobile Sticky Bottom Checkout Bar (ringkas < 10% tinggi layar, guided action) */}
            <div className="nata-no-print fixed inset-x-0 bottom-0 z-40 border-t border-[var(--nata-border-strong)] bg-[var(--nata-topbar)] px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
              {submitError ? (
                <div
                  role="alert"
                  className="mx-auto mb-2 flex max-w-6xl items-center gap-1.5 rounded-lg border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--nata-bad-ink)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="line-clamp-2">{submitError}</span>
                </div>
              ) : null}
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium text-[var(--nata-muted)]">
                    {selectedShortTitle ?? "Belum pilih paket"}
                  </div>
                  <div className="nata-num text-base font-extrabold text-[var(--nata-rose)]">
                    {selectedSku ? formatIdr(estimatedTotal) : "Rp0"}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting || storeBlocked}
                  className="nata-btn-primary min-h-11 shrink-0 px-5"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : mobileCtaLabel}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      <NataNativeDialog
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={`Cara Menemukan ${game?.user_id_label ?? "User ID"}`}
      >
        <p className="nata-topup-copy text-sm leading-relaxed text-[var(--nata-muted)]">
          {game?.id_guide}
        </p>
      </NataNativeDialog>
    </>
  );
}
