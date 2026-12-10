import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  Info,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from "lucide-react-native";
import {
  detectIndonesianCarrier,
  formatIDR,
  formatPpobTargetPreview,
  matchesDetectedCarrier,
  parsePpobPackageMeta,
  type DetectedCarrier,
  type PpobCatalogItemDTO,
  type PpobGroupKey,
  type PpobGroupSpec,
  type PpobPlnInquiryDTO,
  type PpobResellerContextDTO,
} from "@ebrystore/shared";
import { FONTS, TYPOGRAPHY } from "../../theme/tokens";
import {
  OperatorBadge,
  PpobFeatureIcon,
  PpobFoldedRibbon,
  PpobLinearFill,
} from "./PpobIcons";
import { computeMobilePpobPricing, GOPAY, GOPAY_SHADOWS } from "./ppobTheme";

type SortKey = "price_asc" | "price_desc" | "default";

const TILE_GROUPS: PpobGroupKey[] = ["pulsa", "pln"];
const PHONE_GROUPS: PpobGroupKey[] = ["pulsa", "data", "ewallet"];
const PRIMARY_LABEL: Record<PpobGroupKey, string> = {
  pulsa: "Nominal",
  data: "Paket",
  pln: "Nominal",
  ewallet: "Nominal",
  games: "Item",
  lainnya: "Produk",
};
const SIBLING: Partial<Record<PpobGroupKey, { key: PpobGroupKey; label: string }>> = {
  pulsa: { key: "data", label: "Paket data" },
  data: { key: "pulsa", label: "Eksplor pulsa" },
};

const SORT_LABELS: Record<SortKey, string> = {
  price_asc: "Termurah",
  price_desc: "Termahal",
  default: "Urutan toko",
};

function nextSortOrder(current: SortKey): SortKey {
  if (current === "price_asc") return "price_desc";
  if (current === "price_desc") return "default";
  return "price_asc";
}

function StatusNote({ item }: { item: PpobCatalogItemDTO }) {
  if (item.inCutoff) {
    return (
      <View style={styles.statusRow}>
        <Clock size={11} color={GOPAY.dealGold} strokeWidth={2.2} />
        <Text style={styles.statusCutoff}>Cut-off</Text>
      </View>
    );
  }
  if (!item.providerReady) {
    return <Text style={styles.statusDown}>Gangguan</Text>;
  }
  return null;
}

function PpobNominalTile({
  item,
  selected,
  showBrand,
  onPick,
}: {
  item: PpobCatalogItemDTO;
  selected: boolean;
  showBrand: boolean;
  onPick: (item: PpobCatalogItemDTO) => void;
}) {
  const unavailable = !item.providerReady || item.inCutoff;
  const pricing = computeMobilePpobPricing(item);
  const showDeal = pricing.isDeal && !unavailable;
  const numericHeadline = /^[\d.]+$/.test(pricing.headline);

  return (
    <View style={styles.tileOuter}>
      {showDeal ? <PpobFoldedRibbon label="Hemat" /> : null}
      <View
        style={[
          styles.tileShadowWrap,
          GOPAY_SHADOWS.card,
          unavailable && styles.itemUnavailable,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: unavailable, selected }}
          accessibilityLabel={`${item.displayName}, harga ${formatIDR(item.sellingPriceIdr)}`}
          disabled={unavailable}
          onPress={() => onPick(item)}
          style={({ pressed }) => [
            styles.tileCard,
            selected && styles.cardSelected,
            pressed && !unavailable && styles.tilePressed,
          ]}
        >
          <View style={styles.tileTop}>
            {showBrand ? (
              <Text numberOfLines={1} style={styles.tileBrand}>
                {item.brand}
              </Text>
            ) : null}
            <Text
              numberOfLines={numericHeadline ? 1 : 2}
              adjustsFontSizeToFit={numericHeadline}
              minimumFontScale={0.82}
              style={[
                numericHeadline ? styles.tileHeadlineNum : styles.tileHeadlineText,
                TYPOGRAPHY.tabular,
              ]}
            >
              {pricing.headline}
            </Text>
          </View>

          <View style={[styles.tileFoot, !showDeal && styles.tileFootDefault]}>
            {showDeal ? (
              <PpobLinearFill
                id={`deal_${item.buyerSkuCode.replace(/[^a-zA-Z0-9]/g, "")}`}
                from={GOPAY.dealBgStart}
                to={GOPAY.dealBgEnd}
                horizontal
              />
            ) : null}
            {pricing.strikePrice ? (
              <Text numberOfLines={1} style={[styles.strikeText, TYPOGRAPHY.tabular]}>
                {formatIDR(pricing.strikePrice)}
              </Text>
            ) : null}
            <View style={styles.tilePriceRow}>
              <Text
                numberOfLines={1}
                style={[
                  styles.tilePrice,
                  TYPOGRAPHY.tabular,
                  showDeal && styles.tilePriceDeal,
                ]}
              >
                {formatIDR(item.sellingPriceIdr)}
              </Text>
              <StatusNote item={item} />
            </View>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

function PpobPackageCard({
  item,
  selected,
  primaryLabel,
  onPick,
}: {
  item: PpobCatalogItemDTO;
  selected: boolean;
  primaryLabel: string;
  onPick: (item: PpobCatalogItemDTO) => void;
}) {
  const unavailable = !item.providerReady || item.inCutoff;
  const pricing = computeMobilePpobPricing(item);
  const meta = parsePpobPackageMeta(item.displayName, item.description);
  const [infoOpen, setInfoOpen] = useState(false);

  const description = item.description.trim();
  const hasInfo =
    Boolean(description) && description.toLowerCase() !== item.displayName.trim().toLowerCase();
  const primaryValue = meta.quota ?? pricing.headline;
  const primaryCaption = meta.quota ? "Kuota" : primaryLabel;

  return (
    <View style={styles.pkgOuter}>
      {pricing.isDeal && !unavailable ? <PpobFoldedRibbon label="Hemat" /> : null}
      <View
        style={[
          styles.pkgShadowWrap,
          GOPAY_SHADOWS.card,
          unavailable && styles.itemUnavailable,
        ]}
      >
        <View style={[styles.pkgCard, selected && styles.cardSelected]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: unavailable, selected }}
            accessibilityLabel={`${item.displayName}, harga ${formatIDR(item.sellingPriceIdr)}`}
            disabled={unavailable}
            onPress={() => onPick(item)}
            style={({ pressed }) => [pressed && !unavailable && styles.pkgPressed]}
          >
            <View style={styles.pkgUpper}>
              <View style={styles.pkgColMain}>
                <Text numberOfLines={1} style={styles.pkgCaption}>
                  {primaryCaption}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.pkgPrimaryVal, TYPOGRAPHY.tabular]}
                >
                  {primaryValue}
                </Text>
              </View>

              {meta.validity ? (
                <View style={styles.pkgColDashed}>
                  <Text numberOfLines={1} style={styles.pkgCaption}>
                    Masa berlaku
                  </Text>
                  <Text numberOfLines={1} style={styles.pkgValidityVal}>
                    {meta.validity}
                  </Text>
                </View>
              ) : null}

              <View style={styles.pkgColPrice}>
                {pricing.strikePrice ? (
                  <Text numberOfLines={1} style={[styles.strikeText, TYPOGRAPHY.tabular]}>
                    {formatIDR(pricing.strikePrice)}
                  </Text>
                ) : (
                  <Text style={styles.strikePlaceholder}>.</Text>
                )}
                <Text
                  numberOfLines={1}
                  style={[styles.pkgPriceVal, TYPOGRAPHY.tabular]}
                >
                  {formatIDR(item.sellingPriceIdr)}
                </Text>
              </View>
            </View>

            <View style={[styles.pkgFooter, hasInfo && styles.pkgFooterWithInfo]}>
              <Text numberOfLines={1} style={styles.pkgFooterTitle}>
                {item.displayName}
              </Text>
              <StatusNote item={item} />
            </View>
          </Pressable>

          {hasInfo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Lihat keterangan ${item.displayName}`}
              accessibilityState={{ expanded: infoOpen }}
              hitSlop={8}
              onPress={() => setInfoOpen((v) => !v)}
              style={({ pressed }) => [styles.pkgInfoBtn, pressed && styles.pressed]}
            >
              <Info size={16} color={infoOpen ? GOPAY.text : GOPAY.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {hasInfo && infoOpen ? (
        <View style={styles.pkgDescBox}>
          <Text style={styles.pkgDescText}>{description}</Text>
        </View>
      ) : null}
    </View>
  );
}

export interface PpobProductViewProps {
  spec: PpobGroupSpec;
  loading: boolean;
  refreshing: boolean;
  catalogError?: boolean;
  serviceActive: boolean;
  userDisplayName: string | null;
  reseller: PpobResellerContextDTO | null;
  groupItems: PpobCatalogItemDTO[];
  siblingAvailable: boolean;
  selectedSkuCode: string | null;
  detectedCarrier: DetectedCarrier | null;
  targetInput: string;
  normalizedTarget: string;
  inputRef: React.RefObject<TextInput | null>;
  scrollRef: React.RefObject<ScrollView | null>;
  error: string | null;
  touched: boolean;
  recentTargets: string[];
  plnChecking: boolean;
  plnInfo: PpobPlnInquiryDTO | null;
  plnError: string | null;
  onRefresh: () => void;
  onBack: () => void;
  onSwitchGroup: (group: PpobGroupKey) => void;
  onChangeTarget: (raw: string) => void;
  onBlurTarget: () => void;
  onClearTarget: () => void;
  onPasteTarget: () => void;
  onSelectRecent: (value: string) => void;
  onPlnInquiry: () => void;
  onPickSku: (item: PpobCatalogItemDTO) => void;
}

/**
 * Layar produk TerasPPOB native 100% meniru GoPay (Pulsa, Paket Data, PLN, E-Wallet, Game, Voucher)
 * lengkap dengan kartu input menyatu strip biru-es, emblem operator putih, pita oranye berlipat,
 * dasar promo emas gelap, kartu paket 3 kolom bergaris putus, dan bayangan gelap berlapis.
 */
export function PpobProductView({
  spec,
  loading,
  refreshing,
  catalogError = false,
  serviceActive,
  userDisplayName,
  reseller,
  groupItems,
  siblingAvailable,
  selectedSkuCode,
  detectedCarrier,
  targetInput,
  normalizedTarget,
  inputRef,
  scrollRef,
  error,
  touched,
  recentTargets,
  plnChecking,
  plnInfo,
  plnError,
  onRefresh,
  onBack,
  onSwitchGroup,
  onChangeTarget,
  onBlurTarget,
  onClearTarget,
  onPasteTarget,
  onSelectRecent,
  onPlnInquiry,
  onPickSku,
}: PpobProductViewProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const [brandFilter, setBrandFilter] = useState<string>("AUTO");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [under50, setUnder50] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [downOpen, setDownOpen] = useState(false);

  const isPhoneGroup = PHONE_GROUPS.includes(spec.key);
  const isPln = spec.key === "pln";
  const tileMode = TILE_GROUPS.includes(spec.key);
  const sibling = SIBLING[spec.key];
  const showError = touched && Boolean(error);
  const numCols = width >= 720 ? 3 : 2;

  // Reset filter lokal saat berpindah kategori produk
  useEffect(() => {
    setBrandFilter("AUTO");
    setSortBy("price_asc");
    setUnder50(false);
    setSearchOpen(false);
    setSearch("");
    setDownOpen(false);
  }, [spec.key]);

  useEffect(() => {
    if (!detectedCarrier && brandFilter === "AUTO") return;
    if (detectedCarrier && brandFilter !== "AUTO" && brandFilter !== "ALL") {
      setBrandFilter("AUTO");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectedCarrier?.canonicalBrand]);

  const availableBrands = useMemo(() => {
    const brands = Array.from(new Set(groupItems.map((it) => it.brand))).sort((a, b) =>
      a.localeCompare(b),
    );
    if (!detectedCarrier) return brands;
    const matched = brands.filter((b) => matchesDetectedCarrier(b, detectedCarrier));
    return [...matched, ...brands.filter((b) => !matched.includes(b))];
  }, [groupItems, detectedCarrier]);

  const hasPriceSplit = useMemo(
    () =>
      groupItems.some((it) => it.sellingPriceIdr < 50_000) &&
      groupItems.some((it) => it.sellingPriceIdr >= 50_000),
    [groupItems],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = groupItems.filter((item) => {
      if (brandFilter === "AUTO") {
        if (detectedCarrier && !matchesDetectedCarrier(item.brand, detectedCarrier)) {
          return false;
        }
      } else if (brandFilter !== "ALL" && item.brand !== brandFilter) {
        return false;
      }
      if (under50 && item.sellingPriceIdr >= 50_000) return false;
      if (!q) return true;
      return (
        item.displayName.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
    const copy = [...filtered];
    if (sortBy === "price_asc") copy.sort((a, b) => a.sellingPriceIdr - b.sellingPriceIdr);
    else if (sortBy === "price_desc") copy.sort((a, b) => b.sellingPriceIdr - a.sellingPriceIdr);
    return copy;
  }, [groupItems, brandFilter, detectedCarrier, under50, search, sortBy]);

  const readyItems = useMemo(
    () => visibleItems.filter((it) => it.providerReady && !it.inCutoff),
    [visibleItems],
  );
  const downItems = useMemo(
    () => visibleItems.filter((it) => !it.providerReady || it.inCutoff),
    [visibleItems],
  );
  const mixedBrands = useMemo(
    () => new Set(visibleItems.map((it) => it.brand)).size > 1,
    [visibleItems],
  );

  const chunkRows = (list: PpobCatalogItemDTO[]) => {
    const rows: PpobCatalogItemDTO[][] = [];
    for (let i = 0; i < list.length; i += numCols) {
      rows.push(list.slice(i, i + numCols));
    }
    return rows;
  };

  const readyRows = useMemo(() => chunkRows(readyItems), [readyItems, numCols]);
  const downRows = useMemo(() => chunkRows(downItems), [downItems, numCols]);

  const fieldBadgeBrand = isPln
    ? "PLN"
    : isPhoneGroup && detectedCarrier
      ? detectedCarrier.canonicalBrand
      : null;

  const inputCaption = isPln
    ? "ID Pelanggan / No Meter"
    : userDisplayName && targetInput
      ? userDisplayName
      : detectedCarrier && isPhoneGroup
        ? `${spec.targetLabel} · ${detectedCarrier.label}`
        : spec.targetLabel;

  const showDownExpanded = downOpen || readyItems.length === 0;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Math.max(insets.top, 14) + 6,
            paddingBottom: Math.max(insets.bottom, 20) + 32,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#FFFFFF"
            colors={[GOPAY.select]}
          />
        }
      >
        {/* Bar Atas persis GoPay */}
        <View style={styles.topBar}>
          <View style={styles.topLeft}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali ke menu TerasPPOB"
              onPress={onBack}
              hitSlop={8}
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
            >
              <ArrowLeft size={22} color={GOPAY.text} strokeWidth={2.2} />
            </Pressable>
            <Text numberOfLines={1} style={styles.topTitle}>
              {isPln ? "PLN" : spec.label}
            </Text>
          </View>

          {sibling && siblingAvailable ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onSwitchGroup(sibling.key)}
              style={({ pressed }) => [
                styles.siblingPill,
                GOPAY_SHADOWS.tile,
                pressed && styles.pressed,
              ]}
            >
              <PpobFeatureIcon kind={sibling.key} size={20} />
              <Text numberOfLines={1} style={styles.siblingText}>
                {sibling.label}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {catalogError ? (
          <View style={styles.pausedBanner}>
            <AlertTriangle size={15} color={GOPAY.danger} strokeWidth={2.2} />
            <Text style={styles.pausedText}>
              Katalog gagal dimuat. Periksa koneksi lalu ketuk Muat ulang.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onRefresh}
              style={({ pressed }) => [styles.retryPill, pressed && styles.pressed]}
            >
              <Text style={styles.retryPillText}>Muat ulang</Text>
            </Pressable>
          </View>
        ) : !loading && !serviceActive ? (
          <View style={styles.pausedBanner}>
            <AlertTriangle size={15} color={GOPAY.dealGold} strokeWidth={2.2} />
            <Text style={styles.pausedText}>
              Transaksi TerasPPOB sedang dijeda sementara. Harga tetap bisa dilihat.
            </Text>
          </View>
        ) : null}

        {/* Kartu Input Nomor Tujuan Menyatu (persis GoPay Screenshot 4 & 9) */}
        <View style={[styles.inputPanelShadow, GOPAY_SHADOWS.panel]}>
          <View style={styles.inputPanelClip}>
            <View style={styles.inputPanelBody}>
              <View style={styles.inputTopRow}>
                <View
                  style={[
                    styles.inputWell,
                    showError
                      ? styles.inputWellError
                      : inputFocused
                        ? styles.inputWellFocus
                        : null,
                  ]}
                >
                  <Text numberOfLines={1} style={styles.inputLabel}>
                    {inputCaption}
                  </Text>
                  <View style={styles.inputFieldRow}>
                    <TextInput
                      ref={inputRef}
                      value={targetInput}
                      onChangeText={onChangeTarget}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => {
                        setInputFocused(false);
                        onBlurTarget();
                      }}
                      placeholder={
                        isPln ? "Masukkan ID Pelanggan / No..." : spec.targetPlaceholder
                      }
                      placeholderTextColor="rgba(154,162,173,0.62)"
                      keyboardType={spec.keyboardType}
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={64}
                      returnKeyType="done"
                      accessibilityLabel={spec.targetLabel}
                      style={[styles.textInput, TYPOGRAPHY.tabular]}
                    />

                    {targetInput.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Hapus nomor tujuan"
                        hitSlop={8}
                        onPress={onClearTarget}
                        style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                      >
                        <X size={16} color={GOPAY.muted} strokeWidth={2.2} />
                      </Pressable>
                    ) : null}

                    {fieldBadgeBrand ? (
                      <OperatorBadge brand={fieldBadgeBrand} size={34} shape="square" />
                    ) : null}
                  </View>
                </View>

                {!isPln ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tempel nomor dari clipboard"
                    onPress={onPasteTarget}
                    style={({ pressed }) => [styles.pasteCol, pressed && styles.scaleDown]}
                  >
                    <View style={[styles.pasteGreenSq, GOPAY_SHADOWS.greenAction]}>
                      <ClipboardPaste size={20} color="#FFFFFF" strokeWidth={2.2} />
                    </View>
                    <Text style={styles.pasteCaption}>Tempel</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tempel ID Pelanggan PLN"
                    onPress={onPasteTarget}
                    style={({ pressed }) => [styles.pastePlnSq, pressed && styles.pressed]}
                  >
                    <ClipboardPaste size={20} color={GOPAY.muted} strokeWidth={2} />
                  </Pressable>
                )}
              </View>

              {showError ? (
                <View style={styles.errorRow}>
                  <AlertTriangle size={14} color={GOPAY.danger} strokeWidth={2.2} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : isPln && !targetInput ? (
                <Text style={styles.plnHelperRed}>
                  Masukkan 11-13 digit ID Pelanggan / No Meter
                </Text>
              ) : null}

              {/* Baris PLN Token Prabayar + Cek Nama PLN (GoPay Screenshot 9) */}
              {spec.supportsPlnInquiry ? (
                <View style={styles.plnWrap}>
                  <View style={styles.plnRow}>
                    <View style={styles.plnRadioRow}>
                      <View style={styles.plnRadioOuter}>
                        <View style={styles.plnRadioInner} />
                      </View>
                      <Text style={styles.plnRadioLabel}>Token Prabayar</Text>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      disabled={plnChecking || !serviceActive || normalizedTarget.length < 11}
                      onPress={onPlnInquiry}
                      style={({ pressed }) => [
                        styles.plnCheckBtn,
                        (plnChecking || !serviceActive || normalizedTarget.length < 11) &&
                          styles.btnDisabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      {plnChecking ? (
                        <ActivityIndicator size="small" color={GOPAY.dealGold} />
                      ) : (
                        <Zap size={14} color={GOPAY.dealGold} strokeWidth={2.2} />
                      )}
                      <Text style={styles.plnCheckText}>
                        {plnChecking ? "Memeriksa..." : "Cek nama PLN"}
                      </Text>
                    </Pressable>
                  </View>

                  {plnInfo ? (
                    <View style={styles.plnVerifiedCard}>
                      <CheckCircle2 size={18} color={GOPAY.goText} strokeWidth={2.2} />
                      <View style={styles.plnVerifiedBody}>
                        <Text numberOfLines={1} style={styles.plnVerifiedName}>
                          {plnInfo.name}
                        </Text>
                        <Text numberOfLines={1} style={styles.plnVerifiedSub}>
                          {formatPpobTargetPreview("pln", plnInfo.customerNo)}
                          {plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {plnError ? (
                    <View style={styles.plnErrorBox}>
                      <Text style={styles.plnErrorText}>{plnError}</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                /* Strip Info Hijau Halus persis GoPay Screenshot 4 */
                <View style={styles.greenInfoStrip}>
                  <View style={styles.greenInfoLeft}>
                    <View style={styles.greenInfoDot}>
                      <Info size={12} color="#FFFFFF" strokeWidth={2.5} />
                    </View>
                    <Text numberOfLines={1} style={styles.greenInfoText}>
                      {reseller?.enabled
                        ? `Harga khusus Reseller ${reseller.tier.toUpperCase()} aktif`
                        : "Biaya admin Rp0 · Deteksi operator otomatis"}
                    </Text>
                  </View>
                  <ArrowRight size={15} color={GOPAY.goText} strokeWidth={2.2} />
                </View>
              )}

              {/* Nomor yang sering dipakai */}
              {recentTargets.length > 0 ? (
                <View style={styles.recentSection}>
                  <Text style={styles.recentTitle}>Nomor yang sering dipakai</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.recentTrack}
                  >
                    {recentTargets.map((val) => {
                      const brand = isPln
                        ? "PLN"
                        : isPhoneGroup
                          ? (detectIndonesianCarrier(val)?.canonicalBrand ?? spec.shortLabel)
                          : spec.shortLabel;
                      return (
                        <Pressable
                          key={val}
                          onPress={() => onSelectRecent(val)}
                          style={({ pressed }) => [
                            styles.recentChip,
                            GOPAY_SHADOWS.tile,
                            pressed && styles.pressed,
                          ]}
                        >
                          <OperatorBadge brand={brand} size={26} />
                          <Text style={styles.recentChipText}>{val}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            {/* Strip Bawah Biru-Es Menyatu persis GoPay Screenshot 4 */}
            {!isPln ? (
              <View style={styles.iceStrip}>
                <PpobFeatureIcon kind={spec.key} size={17} />
                <Text numberOfLines={1} style={styles.iceStripText}>
                  SN &amp; struk resmi terkirim otomatis ke WA
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Bar Filter & Brand Chips */}
        <View style={styles.filterBlock}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Urutkan harga: ${SORT_LABELS[sortBy]}`}
              onPress={() => setSortBy((prev) => nextSortOrder(prev))}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
            >
              <SlidersHorizontal size={14} color={GOPAY.text} strokeWidth={2} />
              <Text style={styles.chipText}>{SORT_LABELS[sortBy]}</Text>
              <ChevronDown size={14} color={GOPAY.muted} />
            </Pressable>

            {hasPriceSplit ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: under50 }}
                onPress={() => setUnder50((v) => !v)}
                style={({ pressed }) => [
                  styles.chip,
                  under50 && styles.chipActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.chipText, under50 && styles.chipTextActive]}>
                  &lt; Rp50.000
                </Text>
              </Pressable>
            ) : null}

            {groupItems.length > 6 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: searchOpen }}
                onPress={() => setSearchOpen((v) => !v)}
                style={({ pressed }) => [
                  styles.chip,
                  searchOpen && styles.chipActive,
                  pressed && styles.pressed,
                ]}
              >
                <Search
                  size={14}
                  color={searchOpen ? GOPAY.goText : GOPAY.text}
                  strokeWidth={2}
                />
                <Text style={[styles.chipText, searchOpen && styles.chipTextActive]}>
                  Cari
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>

          {searchOpen ? (
            <View style={styles.searchPill}>
              <Search size={16} color={GOPAY.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                autoFocus
                placeholder={`Cari ${spec.shortLabel.toLowerCase()}...`}
                placeholderTextColor={GOPAY.muted}
                returnKeyType="search"
                style={styles.searchPillInput}
              />
              {search.length > 0 ? (
                <Pressable onPress={() => setSearch("")} hitSlop={8}>
                  <X size={15} color={GOPAY.muted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {availableBrands.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {(() => {
                const allActive =
                  brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier);
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: allActive }}
                    onPress={() => setBrandFilter("ALL")}
                    style={({ pressed }) => [
                      styles.chip,
                      allActive && styles.chipActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.chipText, allActive && styles.chipTextActive]}>
                      Semua
                    </Text>
                  </Pressable>
                );
              })()}

              {availableBrands.map((b) => {
                const active =
                  brandFilter === b ||
                  (brandFilter === "AUTO" &&
                    Boolean(detectedCarrier && matchesDetectedCarrier(b, detectedCarrier)));
                return (
                  <Pressable
                    key={b}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setBrandFilter(b)}
                    style={({ pressed }) => [
                      styles.chip,
                      styles.chipWithLogo,
                      active && styles.chipActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <OperatorBadge brand={b} size={22} />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {b}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* Daftar Produk */}
        <View style={styles.catalogBlock}>
          {loading ? (
            <View style={styles.skeletonWrap}>
              {tileMode ? (
                <View style={styles.skeletonGrid}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <View key={n} style={styles.skeletonTile} />
                  ))}
                </View>
              ) : (
                <View style={styles.skeletonStack}>
                  {[1, 2, 3, 4].map((n) => (
                    <View key={n} style={styles.skeletonCard} />
                  ))}
                </View>
              )}
            </View>
          ) : visibleItems.length === 0 ? (
            <View style={[styles.emptyBox, GOPAY_SHADOWS.panel]}>
              <PpobFeatureIcon kind={spec.key} size={54} />
              <Text style={styles.emptyTitle}>
                {groupItems.length === 0
                  ? `Produk ${spec.label} belum tersedia.`
                  : "Tidak ada produk yang cocok dengan filter."}
              </Text>
              {groupItems.length > 0 ? (
                <Pressable
                  onPress={() => {
                    setBrandFilter("ALL");
                    setUnder50(false);
                    setSearch("");
                  }}
                  style={({ pressed }) => [styles.emptyResetBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.emptyResetText}>Tampilkan semua produk</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <>
              {readyItems.length > 0 ? (
                tileMode ? (
                  /* Panel Gelap Pembungkus Grid 2-Kolom Pulsa & PLN (persis GoPay) */
                  <View style={[styles.gridPanel, GOPAY_SHADOWS.panel]}>
                    {readyRows.map((row, rIdx) => (
                      <View key={`r_${rIdx}`} style={styles.gridRow}>
                        {row.map((item) => (
                          <View key={item.buyerSkuCode} style={styles.gridCell}>
                            <PpobNominalTile
                              item={item}
                              selected={selectedSkuCode === item.buyerSkuCode}
                              showBrand={mixedBrands}
                              onPick={onPickSku}
                            />
                          </View>
                        ))}
                        {row.length < numCols
                          ? Array.from({ length: numCols - row.length }).map((_, padIdx) => (
                              <View key={`pad_${padIdx}`} style={styles.gridCell} />
                            ))
                          : null}
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={styles.pkgList}>
                    {readyItems.map((item) => (
                      <PpobPackageCard
                        key={item.buyerSkuCode}
                        item={item}
                        selected={selectedSkuCode === item.buyerSkuCode}
                        primaryLabel={PRIMARY_LABEL[spec.key]}
                        onPick={onPickSku}
                      />
                    ))}
                  </View>
                )
              ) : null}

              {downItems.length > 0 ? (
                <View style={[styles.downPanel, GOPAY_SHADOWS.panel]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showDownExpanded }}
                    onPress={() => setDownOpen((v) => !v)}
                    style={styles.downHeader}
                  >
                    <Text style={styles.downHeaderText}>
                      {downItems.length} produk sedang gangguan atau cut-off
                    </Text>
                    <ChevronDown
                      size={17}
                      color={GOPAY.muted}
                      style={{
                        transform: [{ rotate: showDownExpanded ? "180deg" : "0deg" }],
                      }}
                    />
                  </Pressable>

                  {showDownExpanded ? (
                    <View style={styles.downBody}>
                      {tileMode ? (
                        downRows.map((row, rIdx) => (
                          <View key={`dr_${rIdx}`} style={styles.gridRow}>
                            {row.map((item) => (
                              <View key={item.buyerSkuCode} style={styles.gridCell}>
                                <PpobNominalTile
                                  item={item}
                                  selected={selectedSkuCode === item.buyerSkuCode}
                                  showBrand={mixedBrands}
                                  onPick={onPickSku}
                                />
                              </View>
                            ))}
                            {row.length < numCols
                              ? Array.from({ length: numCols - row.length }).map(
                                  (_, padIdx) => (
                                    <View key={`dpad_${padIdx}`} style={styles.gridCell} />
                                  ),
                                )
                              : null}
                          </View>
                        ))
                      ) : (
                        <View style={styles.pkgList}>
                          {downItems.map((item) => (
                            <PpobPackageCard
                              key={item.buyerSkuCode}
                              item={item}
                              selected={selectedSkuCode === item.buyerSkuCode}
                              primaryLabel={PRIMARY_LABEL[spec.key]}
                              onPick={onPickSku}
                            />
                          ))}
                        </View>
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: GOPAY.bg,
  },
  scroll: {
    flex: 1,
    backgroundColor: GOPAY.bg,
  },
  content: {
    paddingHorizontal: 14,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingBottom: 12,
  },
  topLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 0,
  },
  backBtn: {
    width: 42,
    height: 42,
    marginLeft: -8,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    color: GOPAY.text,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  siblingPill: {
    minHeight: 38,
    borderRadius: 999,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 8,
    paddingRight: 13,
    paddingVertical: 5,
  },
  siblingText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: GOPAY.text,
  },
  pressed: {
    opacity: 0.76,
  },
  scaleDown: {
    transform: [{ scale: 0.95 }],
  },
  pausedBanner: {
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(245,184,65,0.4)",
    backgroundColor: GOPAY.panel,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  pausedText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    color: GOPAY.dealGold,
  },
  retryPill: {
    borderRadius: 999,
    backgroundColor: GOPAY.go,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  retryPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    color: "#FFFFFF",
  },
  inputPanelShadow: {
    borderRadius: 22,
    backgroundColor: GOPAY.panel,
  },
  inputPanelClip: {
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
  },
  inputPanelBody: {
    padding: 14,
  },
  inputTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  inputWell: {
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: GOPAY.line,
    backgroundColor: GOPAY.field,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  inputWellFocus: {
    borderColor: GOPAY.select,
  },
  inputWellError: {
    borderColor: GOPAY.danger,
  },
  inputLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: GOPAY.muted,
  },
  inputFieldRow: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: 34,
    paddingVertical: 0,
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    color: GOPAY.text,
  },
  clearBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  pasteCol: {
    alignItems: "center",
    gap: 5,
  },
  pasteGreenSq: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: GOPAY.go,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderTopColor: "rgba(255,255,255,0.22)",
    borderColor: "rgba(255,255,255,0.08)",
  },
  pasteCaption: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    color: GOPAY.muted,
  },
  pastePlnSq: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: GOPAY.field,
    borderWidth: 1,
    borderColor: GOPAY.line,
    alignItems: "center",
    justifyContent: "center",
  },
  errorRow: {
    marginTop: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  errorText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.danger,
  },
  plnHelperRed: {
    marginTop: 8,
    paddingHorizontal: 2,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "rgba(239,68,68,0.92)",
  },
  plnWrap: {
    marginTop: 12,
    gap: 10,
  },
  plnRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  plnRadioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  plnRadioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: GOPAY.select,
    alignItems: "center",
    justifyContent: "center",
  },
  plnRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: GOPAY.select,
  },
  plnRadioLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13.5,
    color: GOPAY.text,
  },
  plnCheckBtn: {
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: GOPAY.lineStrong,
    backgroundColor: GOPAY.field,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  btnDisabled: {
    opacity: 0.44,
  },
  plnCheckText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: GOPAY.text,
  },
  plnVerifiedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "rgba(25,189,77,0.4)",
    backgroundColor: GOPAY.greenTint,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  plnVerifiedBody: {
    flex: 1,
    minWidth: 0,
  },
  plnVerifiedName: {
    fontFamily: FONTS.displayBold,
    fontSize: 13.5,
    color: GOPAY.text,
  },
  plnVerifiedSub: {
    marginTop: 1,
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    color: GOPAY.muted,
  },
  plnErrorBox: {
    borderRadius: 12,
    backgroundColor: GOPAY.field,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  plnErrorText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.dealGold,
  },
  greenInfoStrip: {
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: GOPAY.greenTint,
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  greenInfoLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  greenInfoDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GOPAY.go,
    alignItems: "center",
    justifyContent: "center",
  },
  greenInfoText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.goText,
  },
  recentSection: {
    marginTop: 14,
  },
  recentTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: GOPAY.text,
  },
  recentTrack: {
    gap: 8,
    paddingTop: 8,
    paddingBottom: 2,
  },
  recentChip: {
    minHeight: 38,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: GOPAY.line,
    backgroundColor: GOPAY.card,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    paddingVertical: 4,
  },
  recentChipText: {
    fontFamily: FONTS.mono,
    fontSize: 12.5,
    color: GOPAY.text,
  },
  iceStrip: {
    backgroundColor: GOPAY.infoStrip,
    paddingHorizontal: 14,
    paddingVertical: 9.5,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iceStripText: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: GOPAY.infoStripText,
  },
  filterBlock: {
    marginTop: 14,
    gap: 8,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 1,
  },
  chip: {
    minHeight: 38,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: GOPAY.line,
    backgroundColor: GOPAY.panel,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipWithLogo: {
    paddingLeft: 6,
  },
  chipActive: {
    borderColor: GOPAY.select,
    backgroundColor: "rgba(9,177,61,0.2)",
  },
  chipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    color: GOPAY.text,
  },
  chipTextActive: {
    fontFamily: FONTS.bodySemi,
    color: GOPAY.goText,
  },
  searchPill: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: GOPAY.lineStrong,
    backgroundColor: GOPAY.field,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  searchPillInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: GOPAY.text,
    paddingVertical: 0,
  },
  catalogBlock: {
    marginTop: 12,
  },
  gridPanel: {
    borderRadius: 22,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    paddingHorizontal: 11,
    paddingVertical: 11,
    gap: 8,
  },
  gridRow: {
    flexDirection: "row",
    gap: 10,
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
  },
  tileOuter: {
    position: "relative",
    flex: 1,
    paddingTop: 10,
  },
  tileShadowWrap: {
    flex: 1,
    borderRadius: 18,
    backgroundColor: GOPAY.card,
  },
  tileCard: {
    flex: 1,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    justifyContent: "space-between",
  },
  tilePressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
  cardSelected: {
    borderWidth: 1.75,
    borderColor: GOPAY.select,
    borderTopColor: GOPAY.select,
  },
  itemUnavailable: {
    opacity: 0.5,
  },
  tileTop: {
    paddingHorizontal: 13,
    paddingTop: 15,
    paddingBottom: 10,
  },
  tileBrand: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: GOPAY.muted,
    marginBottom: 2,
  },
  tileHeadlineNum: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    lineHeight: 23,
    color: GOPAY.text,
  },
  tileHeadlineText: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
    lineHeight: 19,
    color: GOPAY.text,
  },
  tileFoot: {
    position: "relative",
    paddingHorizontal: 13,
    paddingVertical: 9.5,
    overflow: "hidden",
  },
  tileFootDefault: {
    backgroundColor: GOPAY.cardFoot,
  },
  strikeText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: GOPAY.muted,
    textDecorationLine: "line-through",
    marginBottom: 1,
  },
  strikePlaceholder: {
    fontSize: 11,
    color: "transparent",
    marginBottom: 1,
  },
  tilePriceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  tilePrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    color: GOPAY.text,
    flexShrink: 1,
  },
  tilePriceDeal: {
    color: GOPAY.dealGold,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  statusCutoff: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10.5,
    color: GOPAY.dealGold,
  },
  statusDown: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10.5,
    color: GOPAY.danger,
  },
  pkgList: {
    gap: 8,
  },
  pkgOuter: {
    position: "relative",
    paddingTop: 10,
  },
  pkgShadowWrap: {
    borderRadius: 20,
    backgroundColor: GOPAY.card,
  },
  pkgCard: {
    position: "relative",
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
  },
  pkgPressed: {
    opacity: 0.88,
  },
  pkgUpper: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 15,
    paddingBottom: 12,
  },
  pkgColMain: {
    flex: 1.1,
    minWidth: 0,
  },
  pkgColDashed: {
    flex: 0.95,
    minWidth: 0,
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderLeftColor: GOPAY.lineStrong,
    paddingLeft: 10,
  },
  pkgColPrice: {
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderLeftColor: GOPAY.lineStrong,
    paddingLeft: 10,
    alignItems: "flex-end",
  },
  pkgCaption: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: GOPAY.muted,
  },
  pkgPrimaryVal: {
    marginTop: 2,
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    lineHeight: 22,
    color: GOPAY.text,
  },
  pkgValidityVal: {
    marginTop: 2,
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
    lineHeight: 20,
    color: GOPAY.text,
  },
  pkgPriceVal: {
    marginTop: 2,
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    color: GOPAY.goText,
  },
  pkgFooter: {
    minHeight: 40,
    backgroundColor: GOPAY.cardFoot,
    paddingLeft: 14,
    paddingRight: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  pkgFooterWithInfo: {
    paddingRight: 44,
  },
  pkgFooterTitle: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    color: GOPAY.muted,
  },
  pkgInfoBtn: {
    position: "absolute",
    right: 4,
    bottom: 0,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  pkgDescBox: {
    marginTop: 6,
    marginHorizontal: 4,
    borderRadius: 12,
    backgroundColor: GOPAY.cardFoot,
    borderWidth: 1,
    borderColor: GOPAY.line,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  pkgDescText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
    color: GOPAY.muted,
  },
  downPanel: {
    marginTop: 14,
    borderRadius: 20,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
  },
  downHeader: {
    minHeight: 48,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  downHeaderText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    color: GOPAY.muted,
  },
  downBody: {
    borderTopWidth: 1,
    borderTopColor: GOPAY.line,
    padding: 11,
    gap: 8,
  },
  skeletonWrap: {
    paddingTop: 6,
  },
  skeletonGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  skeletonTile: {
    width: "48%",
    height: 102,
    borderRadius: 18,
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: GOPAY.line,
  },
  skeletonStack: {
    gap: 10,
  },
  skeletonCard: {
    height: 108,
    borderRadius: 20,
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: GOPAY.line,
  },
  emptyBox: {
    marginTop: 6,
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: GOPAY.lineStrong,
    backgroundColor: GOPAY.panel,
    paddingHorizontal: 20,
    paddingVertical: 36,
    alignItems: "center",
  },
  emptyTitle: {
    marginTop: 12,
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
    textAlign: "center",
    color: GOPAY.text,
  },
  emptyResetBtn: {
    marginTop: 14,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: GOPAY.lineStrong,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyResetText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    color: GOPAY.text,
  },
});
