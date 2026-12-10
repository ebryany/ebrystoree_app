import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BadgePercent,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Gamepad2,
  Plus,
  QrCode,
  Search,
  Smartphone,
  Tag,
  Wallet,
  Wifi,
  X,
  Zap,
} from "lucide-react-native";
import {
  detectIndonesianCarrier,
  formatIDR,
  formatPpobTargetPreview,
  matchesDetectedCarrier,
  normalizePpobGroupParam,
  normalizePpobTargetInput,
  parsePpobDenomination,
  PPOB_GROUP_BY_KEY,
  PPOB_GROUPS,
  resolvePpobGroup,
  toSafeUiErrorMessage,
  validatePpobCustomerNo,
  type CreatePpobOrderResponseDTO,
  type PpobCatalogItemDTO,
  type PpobCatalogResponseDTO,
  type PpobGroupKey,
  type PpobPlnInquiryDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import {
  readRecentPpobTargetsMobile,
  saveRecentPpobTargetMobile,
} from "../services/ppobRecent";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { SocialBottomSheet } from "../components/SocialBottomSheet";
import { EmptyState, ErrorState, ProductGridSkeleton } from "../components/States";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { appAlert, flashCheckPill, showToast } from "../components/FeedbackHost";

const CONTENT_MAX_WIDTH = 860;
const HIT = { top: 4, bottom: 4, left: 4, right: 4 } as const;

const GROUP_ICONS: Record<PpobGroupKey, typeof Smartphone> = {
  pulsa: Smartphone,
  data: Wifi,
  pln: Zap,
  ewallet: Wallet,
  games: Gamepad2,
  lainnya: Tag,
};

type PaymentMethodKey = "credit" | "qris";
type SortOrderKey = "cheapest" | "highest";

function makeIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `ppob-${Date.now().toString(36)}-${rand}`;
}

export default function TerasPpobScreen() {
  const { group: groupParam } = useLocalSearchParams<{ group?: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();

  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const walletBalance = bootstrap?.wallet.creditBalance ?? 0;

  const scrollRef = useRef<ScrollView>(null);
  const targetInputRef = useRef<TextInput>(null);
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());

  const [activeGroup, setActiveGroup] = useState<PpobGroupKey>(() =>
    normalizePpobGroupParam(groupParam),
  );
  const [targetInput, setTargetInput] = useState("");
  const [targetFocused, setTargetFocused] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [brandFilter, setBrandFilter] = useState<string>("AUTO");
  const [skuSearch, setSkuSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrderKey>("cheapest");
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(null);
  const [recentTargets, setRecentTargets] = useState<string[]>([]);

  // Verifikasi pelanggan PLN Prabayar
  const [plnInfo, setPlnInfo] = useState<PpobPlnInquiryDTO | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);

  // Sheet konfirmasi bayar
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>("credit");

  // Sinkronkan query param `?group=` saat dibuka dari pintasan Home
  useEffect(() => {
    if (groupParam) {
      const parsed = normalizePpobGroupParam(groupParam);
      setActiveGroup(parsed);
      setBrandFilter("AUTO");
      setSkuSearch("");
      setSelectedSkuCode(null);
      setTargetError(null);
      setPlnInfo(null);
      setPlnError(null);
    }
  }, [groupParam]);

  // Muat riwayat nomor terakhir per akun & kategori
  useEffect(() => {
    let alive = true;
    void readRecentPpobTargetsMobile(userId, activeGroup).then((list) => {
      if (alive) setRecentTargets(list);
    });
    return () => {
      alive = false;
    };
  }, [userId, activeGroup]);

  const catalogQ = useQuery({
    queryKey: ["ppob-catalog", userId ?? "guest"],
    queryFn: async () =>
      (
        await apiRequest<PpobCatalogResponseDTO>("/v1/ppob/catalog", {
          auth: Boolean(userId),
        })
      ).data,
    staleTime: 25_000,
  });

  const catalog = catalogQ.data;
  const items = useMemo(() => catalog?.items ?? [], [catalog?.items]);
  const serviceActive = catalog?.serviceActive ?? false;
  const reseller = catalog?.reseller?.enabled ? catalog.reseller : null;
  const spec = PPOB_GROUP_BY_KEY[activeGroup];
  const numCols = width >= 720 ? 3 : 2;

  const groupCounts = useMemo(() => {
    const map: Record<PpobGroupKey, number> = {
      pulsa: 0,
      data: 0,
      pln: 0,
      ewallet: 0,
      games: 0,
      lainnya: 0,
    };
    for (const item of items) {
      map[resolvePpobGroup(item.category, item.brand)] += 1;
    }
    return map;
  }, [items]);

  const groupItems = useMemo(
    () => items.filter((item) => resolvePpobGroup(item.category, item.brand) === activeGroup),
    [items, activeGroup],
  );

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    for (const it of groupItems) {
      if (it.brand.trim()) set.add(it.brand.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [groupItems]);

  const detectedCarrier = useMemo(
    () => (spec.usesPhoneCarrier ? detectIndonesianCarrier(targetInput) : null),
    [spec.usesPhoneCarrier, targetInput],
  );

  const visibleItems = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const list = groupItems.filter((item) => {
      if (brandFilter === "AUTO") {
        if (detectedCarrier && !matchesDetectedCarrier(item.brand, detectedCarrier)) {
          return false;
        }
      } else if (brandFilter !== "ALL") {
        if (item.brand.trim().toLowerCase() !== brandFilter.toLowerCase()) {
          return false;
        }
      }
      if (q) {
        const hay = `${item.displayName} ${item.brand} ${item.type} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const aReady = a.providerReady && !a.inCutoff ? 1 : 0;
      const bReady = b.providerReady && !b.inCutoff ? 1 : 0;
      if (aReady !== bReady) return bReady - aReady;
      if (sortOrder === "highest") {
        return b.sellingPriceIdr - a.sellingPriceIdr;
      }
      return a.sellingPriceIdr - b.sellingPriceIdr;
    });
  }, [groupItems, brandFilter, detectedCarrier, skuSearch, sortOrder]);

  const itemRows = useMemo(() => {
    const rows: PpobCatalogItemDTO[][] = [];
    for (let i = 0; i < visibleItems.length; i += numCols) {
      rows.push(visibleItems.slice(i, i + numCols));
    }
    return rows;
  }, [visibleItems, numCols]);

  const selectedItem = useMemo(
    () => visibleItems.find((it) => it.buyerSkuCode === selectedSkuCode) ?? null,
    [visibleItems, selectedSkuCode],
  );

  // Bersihkan pilihan jika SKU tidak lagi masuk filter aktif
  useEffect(() => {
    if (selectedSkuCode && !visibleItems.some((it) => it.buyerSkuCode === selectedSkuCode)) {
      setSelectedSkuCode(null);
    }
  }, [selectedSkuCode, visibleItems]);

  const normalizedTarget = useMemo(
    () => normalizePpobTargetInput(activeGroup, targetInput),
    [activeGroup, targetInput],
  );
  const formattedTarget = useMemo(
    () => formatPpobTargetPreview(activeGroup, targetInput),
    [activeGroup, targetInput],
  );

  const plnInquiryMut = useMutation({
    mutationFn: async (customerNo: string) =>
      (
        await apiRequest<PpobPlnInquiryDTO>("/v1/ppob/inquire-pln", {
          method: "POST",
          body: { customerNo },
          auth: Boolean(userId),
        })
      ).data,
    onSuccess: (data) => {
      setPlnInfo(data);
      setPlnError(null);
      hapticSuccess();
    },
    onError: (err) => {
      setPlnInfo(null);
      setPlnError(toSafeUiErrorMessage(err, "Gagal memeriksa ID Pelanggan PLN."));
    },
  });

  const checkoutMut = useMutation({
    mutationFn: async (payWithCredit: boolean) => {
      if (!selectedItem) throw new Error("Pilih produk terlebih dahulu.");
      const validated = validatePpobCustomerNo(activeGroup, targetInput);
      if (!validated.ok) throw new Error(validated.error);

      const idem = idempotencyKeyRef.current;
      const res = await apiRequest<CreatePpobOrderResponseDTO>("/v1/ppob/orders", {
        method: "POST",
        idempotencyKey: idem,
        body: {
          buyerSkuCode: selectedItem.buyerSkuCode,
          customerNo: validated.normalized,
          categoryHint: selectedItem.category,
          customerLabel:
            activeGroup === "pln" && plnInfo?.customerNo === validated.normalized
              ? `${plnInfo.name}${plnInfo.segmentPower ? ` (${plnInfo.segmentPower})` : ""}`
              : undefined,
          idempotencyKey: idem,
          payWithCredit,
        },
        timeoutMs: 25_000,
      });
      return { data: res.data, normalizedTarget: validated.normalized };
    },
    onSuccess: async ({ data, normalizedTarget: savedTarget }) => {
      idempotencyKeyRef.current = makeIdempotencyKey();
      setConfirmOpen(false);
      hapticSuccess();

      const updatedRecents = await saveRecentPpobTargetMobile(userId, activeGroup, savedTarget);
      setRecentTargets(updatedRecents);

      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-catalog"] });

      if (data.settledWithCredit) {
        showToast({
          title: "Pembayaran TerasPPOB berhasil",
          message: "Pesanan sedang diproses ke operator. SN tampil otomatis di halaman pesanan.",
          kind: "success",
        });
        router.push(`/order/${data.orderId}?justPaid=1` as never);
      } else {
        router.push(`/order/${data.orderId}?autostartQris=1` as never);
      }
    },
    onError: (err) => {
      idempotencyKeyRef.current = makeIdempotencyKey();
      appAlert("Transaksi belum berhasil", toSafeUiErrorMessage(err));
    },
  });

  const handleSelectGroup = useCallback((next: PpobGroupKey) => {
    hapticTick();
    setActiveGroup(next);
    setTargetInput("");
    setTargetError(null);
    setBrandFilter("AUTO");
    setSkuSearch("");
    setSelectedSkuCode(null);
    setPlnInfo(null);
    setPlnError(null);
    idempotencyKeyRef.current = makeIdempotencyKey();
  }, []);

  const handleTargetChange = useCallback(
    (val: string) => {
      setTargetInput(val);
      setTargetError(null);
      if (activeGroup === "pln") {
        setPlnInfo(null);
        setPlnError(null);
      }
      idempotencyKeyRef.current = makeIdempotencyKey();
    },
    [activeGroup],
  );

  const handlePasteTarget = useCallback(async () => {
    hapticTick();
    try {
      const clip = (await Clipboard.getStringAsync()).trim();
      if (!clip) {
        flashCheckPill("Clipboard kosong");
        return;
      }
      const norm = normalizePpobTargetInput(activeGroup, clip);
      handleTargetChange(norm || clip);
      flashCheckPill("Nomor ditempel");
    } catch {
      flashCheckPill("Gagal membaca clipboard");
    }
  }, [activeGroup, handleTargetChange]);

  const handleCheckPln = useCallback(() => {
    hapticLight();
    const check = validatePpobCustomerNo("pln", targetInput);
    if (!check.ok) {
      setTargetError(check.error);
      return;
    }
    setTargetError(null);
    plnInquiryMut.mutate(check.normalized);
  }, [plnInquiryMut, targetInput]);

  const handleOpenConfirm = useCallback(() => {
    hapticLight();
    if (!serviceActive) {
      appAlert(
        "Layanan sedang dijeda",
        "TerasPPOB sedang dalam pemeliharaan sementara. Silakan coba beberapa saat lagi.",
      );
      return;
    }
    const validated = validatePpobCustomerNo(activeGroup, targetInput);
    if (!validated.ok) {
      setTargetError(validated.error);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      setTimeout(() => targetInputRef.current?.focus(), 220);
      return;
    }
    if (!selectedItem) {
      showToast({
        title: "Pilih nominal dahulu",
        message: "Ketuk salah satu nominal produk di daftar sebelum melanjutkan.",
        kind: "info",
      });
      return;
    }
    if (!userId) {
      appAlert(
        "Masuk untuk melanjutkan",
        "Masuk ke akun Ebrystore Anda untuk membayar dengan Saldo atau QRIS dan menyimpan riwayat SN.",
        [
          { text: "Nanti", style: "cancel" },
          { text: "Masuk sekarang", onPress: () => router.push("/(auth)/login") },
        ],
      );
      return;
    }

    const canCoverWithCredit = walletBalance >= selectedItem.sellingPriceIdr;
    setPaymentMethod(canCoverWithCredit ? "credit" : "qris");
    idempotencyKeyRef.current = makeIdempotencyKey();
    setConfirmOpen(true);
  }, [activeGroup, selectedItem, serviceActive, targetInput, userId, walletBalance]);

  const creditSufficient = Boolean(selectedItem && walletBalance >= selectedItem.sellingPriceIdr);
  const creditShortfall = selectedItem
    ? Math.max(0, selectedItem.sellingPriceIdr - walletBalance)
    : 0;
  const dailyLimitPct =
    reseller && reseller.dailyLimitIdr > 0
      ? Math.min(100, Math.round((reseller.todaySpendIdr / reseller.dailyLimitIdr) * 100))
      : 0;

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      {/* Top Bar 52px Monokrom Bersih */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          hitSlop={HIT}
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <ArrowLeft size={21} color={colors.foreground} strokeWidth={2} />
        </Pressable>

        <Text accessibilityRole="header" style={[styles.topTitle, { color: colors.foreground }]}>
          TerasPPOB
        </Text>

        {userId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Saldo ${formatIDR(walletBalance)}. Ketuk untuk top up`}
            hitSlop={HIT}
            onPress={() => {
              hapticTick();
              openTopupSheet();
            }}
            style={({ pressed }) => [
              styles.walletChip,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Wallet size={13} color={colors.brandInk} strokeWidth={2.2} />
            <Text
              numberOfLines={1}
              style={[styles.walletChipText, TYPOGRAPHY.tabular, { color: colors.foreground }]}
            >
              {formatIDR(walletBalance)}
            </Text>
            <Plus size={12} color={colors.mutedForeground} strokeWidth={2.5} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Masuk akun"
            hitSlop={HIT}
            onPress={() => router.push("/(auth)/login")}
            style={({ pressed }) => [
              styles.loginPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.loginPillText, { color: colors.foreground }]}>Masuk</Text>
          </Pressable>
        )}
      </View>

      {/* Tab Kategori Horizontal Single-Row dengan Indikator Bawah 2px */}
      <View
        style={[
          styles.tabBarWrap,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarContent}
        >
          {PPOB_GROUPS.map((g) => {
            const active = activeGroup === g.key;
            const Icon = GROUP_ICONS[g.key];
            const count = groupCounts[g.key];
            return (
              <Pressable
                key={g.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={g.label}
                onPress={() => handleSelectGroup(g.key)}
                style={({ pressed }) => [
                  styles.catTab,
                  {
                    borderBottomColor: active ? colors.brandInk : "transparent",
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Icon
                  size={16}
                  color={active ? colors.brandInk : colors.mutedForeground}
                  strokeWidth={active ? 2.2 : 1.9}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.catTabLabel,
                    {
                      color: active ? colors.foreground : colors.mutedForeground,
                      fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                    },
                  ]}
                >
                  {g.shortLabel}
                </Text>
                {count > 0 ? (
                  <Text
                    style={[
                      styles.catTabCount,
                      TYPOGRAPHY.tabular,
                      { color: active ? colors.brandInk : colors.mutedForeground },
                    ]}
                  >
                    {count}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1, backgroundColor: colors.terasCanvas }}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 132 + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={catalogQ.isRefetching}
              onRefresh={() => {
                void catalogQ.refetch();
                if (userId) void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
              }}
              tintColor={colors.brandInk}
              colors={[colors.brandInk]}
            />
          }
        >
          <View style={styles.inner}>
            {/* Strip Reseller Digiflazz (hanya tampil bila akun aktif sebagai reseller) */}
            {reseller ? (
              <View
                style={[
                  styles.resellerStrip,
                  { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
                ]}
              >
                <View style={styles.resellerTopRow}>
                  <View style={styles.resellerTitleRow}>
                    <BadgePercent size={16} color={colors.brandInk} strokeWidth={2.2} />
                    <Text style={[styles.resellerTitle, { color: colors.brandInk }]}>
                      Harga Reseller · Tier {reseller.tier.toUpperCase()}
                    </Text>
                  </View>
                  {reseller.dailyLimitIdr > 0 ? (
                    <Text
                      style={[
                        styles.resellerLimitMeta,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {formatIDR(reseller.todaySpendIdr)} / {formatIDR(reseller.dailyLimitIdr)}
                    </Text>
                  ) : (
                    <Text style={[styles.resellerLimitMeta, { color: colors.mutedForeground }]}>
                      Tanpa batas harian
                    </Text>
                  )}
                </View>
                {reseller.dailyLimitIdr > 0 ? (
                  <View style={[styles.limitTrack, { backgroundColor: colors.border }]}>
                    <View
                      style={[
                        styles.limitFill,
                        {
                          width: `${dailyLimitPct}%`,
                          backgroundColor:
                            dailyLimitPct >= 90 ? colors.destructive : colors.brandInk,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Peringatan Layanan Dijeda */}
            {!catalogQ.isPending && !catalogQ.isError && !serviceActive ? (
              <View
                style={[
                  styles.noticeBox,
                  { backgroundColor: colors.warningSoft, borderColor: colors.border },
                ]}
              >
                <AlertTriangle size={17} color={colors.warningText} strokeWidth={2.1} />
                <Text style={[styles.noticeText, { color: colors.warningText }]}>
                  Transaksi TerasPPOB sedang dijeda sementara untuk pemeliharaan. Katalog tetap bisa
                  dilihat.
                </Text>
              </View>
            ) : null}

            {/* 1. Kartu Spotlight Nomor Tujuan */}
            <View
              style={[
                styles.targetCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.targetHeaderRow}>
                <Text style={[styles.targetLabel, { color: colors.foreground }]}>
                  {spec.targetLabel}
                </Text>
                {detectedCarrier ? (
                  <View
                    style={[
                      styles.carrierPill,
                      { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
                    ]}
                  >
                    <Text style={[styles.carrierPillText, { color: colors.brandInk }]}>
                      {detectedCarrier.label}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={[styles.targetHint, { color: colors.mutedForeground }]}>
                {spec.targetHint}
              </Text>

              <View
                style={[
                  styles.targetInputRow,
                  {
                    backgroundColor: colors.surface,
                    borderColor: targetError
                      ? colors.destructive
                      : targetFocused
                        ? colors.brandInk
                        : colors.borderStrong,
                  },
                ]}
              >
                <TextInput
                  ref={targetInputRef}
                  value={targetInput}
                  onChangeText={handleTargetChange}
                  onFocus={() => setTargetFocused(true)}
                  onBlur={() => setTargetFocused(false)}
                  placeholder={spec.targetPlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType={spec.keyboardType}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={64}
                  accessibilityLabel={spec.targetLabel}
                  style={[styles.targetInput, { color: colors.foreground }]}
                />

                {targetInput.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Hapus nomor tujuan"
                    hitSlop={HIT}
                    onPress={() => {
                      hapticTick();
                      handleTargetChange("");
                    }}
                    style={styles.inputIconBtn}
                  >
                    <X size={17} color={colors.mutedForeground} strokeWidth={2.2} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tempel nomor dari clipboard"
                    hitSlop={HIT}
                    onPress={() => void handlePasteTarget()}
                    style={({ pressed }) => [
                      styles.pasteBtn,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        opacity: pressed ? 0.76 : 1,
                      },
                    ]}
                  >
                    <ClipboardPaste size={14} color={colors.foreground} strokeWidth={2} />
                    <Text style={[styles.pasteBtnText, { color: colors.foreground }]}>Tempel</Text>
                  </Pressable>
                )}
              </View>

              {targetError ? (
                <Text style={[styles.inlineError, { color: colors.destructiveText }]}>
                  {targetError}
                </Text>
              ) : null}

              {/* Tombol Cek ID Pelanggan PLN Prabayar */}
              {spec.supportsPlnInquiry ? (
                <View style={styles.plnSection}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cek nama pelanggan PLN"
                    disabled={plnInquiryMut.isPending || normalizedTarget.length < 11}
                    onPress={handleCheckPln}
                    style={({ pressed }) => [
                      styles.plnBtn,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.borderStrong,
                        opacity:
                          plnInquiryMut.isPending || normalizedTarget.length < 11
                            ? 0.5
                            : pressed
                              ? 0.8
                              : 1,
                      },
                    ]}
                  >
                    {plnInquiryMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.brandInk} />
                    ) : (
                      <Zap size={15} color={colors.brandInk} strokeWidth={2.2} />
                    )}
                    <Text style={[styles.plnBtnText, { color: colors.foreground }]}>
                      {plnInquiryMut.isPending ? "Memeriksa ID PLN..." : "Cek Nama Pelanggan PLN"}
                    </Text>
                  </Pressable>

                  {plnInfo ? (
                    <View
                      style={[
                        styles.plnVerifiedBox,
                        { backgroundColor: colors.successSoft, borderColor: colors.border },
                      ]}
                    >
                      <CheckCircle2 size={16} color={colors.successText} strokeWidth={2.2} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.plnVerifiedName, { color: colors.successText }]}>
                          {plnInfo.name}
                        </Text>
                        <Text
                          style={[
                            styles.plnVerifiedMeta,
                            TYPOGRAPHY.tabular,
                            { color: colors.foreground },
                          ]}
                        >
                          {plnInfo.meterNo}
                          {plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {plnError ? (
                    <Text style={[styles.inlineError, { color: colors.warningText }]}>
                      {plnError}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Riwayat Nomor Terakhir Per Akun */}
              {recentTargets.length > 0 ? (
                <View style={styles.recentWrap}>
                  <Text style={[styles.recentTitle, { color: colors.mutedForeground }]}>
                    Terakhir dipakai
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.recentRow}
                  >
                    {recentTargets.map((num) => (
                      <Pressable
                        key={num}
                        accessibilityRole="button"
                        accessibilityLabel={`Pakai nomor ${num}`}
                        onPress={() => {
                          hapticTick();
                          handleTargetChange(num);
                        }}
                        style={({ pressed }) => [
                          styles.recentChip,
                          {
                            backgroundColor: colors.surface,
                            borderColor:
                              normalizedTarget === num ? colors.brandInk : colors.border,
                            opacity: pressed ? 0.78 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.recentChipText,
                            TYPOGRAPHY.tabular,
                            { color: colors.foreground },
                          ]}
                        >
                          {formatPpobTargetPreview(activeGroup, num)}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            {/* 2. Kontrol Filter Operator, Pencarian Nominal & Urutan */}
            <View style={styles.filterSection}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Pilih {spec.label}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Urutkan ${sortOrder === "cheapest" ? "terbesar" : "termurah"}`}
                  hitSlop={HIT}
                  onPress={() => {
                    hapticTick();
                    setSortOrder((prev) => (prev === "cheapest" ? "highest" : "cheapest"));
                  }}
                  style={({ pressed }) => [
                    styles.sortBtn,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      opacity: pressed ? 0.76 : 1,
                    },
                  ]}
                >
                  <ArrowUpDown size={13} color={colors.foreground} strokeWidth={2} />
                  <Text style={[styles.sortBtnText, { color: colors.foreground }]}>
                    {sortOrder === "cheapest" ? "Termurah" : "Terbesar"}
                  </Text>
                </Pressable>
              </View>

              {groupItems.length > 6 ? (
                <View
                  style={[
                    styles.searchBox,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Search size={16} color={colors.mutedForeground} strokeWidth={2} />
                  <TextInput
                    value={skuSearch}
                    onChangeText={setSkuSearch}
                    placeholder={`Cari nominal atau paket ${spec.shortLabel.toLowerCase()}...`}
                    placeholderTextColor={colors.mutedForeground}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.searchInput, { color: colors.foreground }]}
                  />
                  {skuSearch.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Hapus pencarian"
                      hitSlop={HIT}
                      onPress={() => setSkuSearch("")}
                      style={styles.clearSearchBtn}
                    >
                      <X size={15} color={colors.mutedForeground} strokeWidth={2.2} />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {availableBrands.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.brandRow}
                >
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{
                      selected:
                        brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier),
                    }}
                    onPress={() => {
                      hapticTick();
                      setBrandFilter("ALL");
                    }}
                    style={[
                      styles.brandChip,
                      {
                        backgroundColor:
                          brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                            ? colors.brandInk
                            : colors.surface,
                        borderColor:
                          brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                            ? colors.brandInk
                            : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.brandChipText,
                        {
                          color:
                            brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                              ? colors.brandInkForeground
                              : colors.foreground,
                        },
                      ]}
                    >
                      Semua
                    </Text>
                  </Pressable>

                  {availableBrands.map((brand) => {
                    const isSelected =
                      brandFilter === brand ||
                      (brandFilter === "AUTO" &&
                        Boolean(detectedCarrier && matchesDetectedCarrier(brand, detectedCarrier)));
                    return (
                      <Pressable
                        key={brand}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: isSelected }}
                        onPress={() => {
                          hapticTick();
                          setBrandFilter((prev) => (prev === brand ? "ALL" : brand));
                        }}
                        style={[
                          styles.brandChip,
                          {
                            backgroundColor: isSelected ? colors.brandInk : colors.surface,
                            borderColor: isSelected ? colors.brandInk : colors.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.brandChipText,
                            {
                              color: isSelected
                                ? colors.brandInkForeground
                                : colors.foreground,
                            },
                          ]}
                        >
                          {brand}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>

            {/* 3. Daftar Choice Cards Nominal (Loading / Error / Empty / Grid) */}
            {catalogQ.isPending ? (
              <ProductGridSkeleton count={6} />
            ) : catalogQ.isError ? (
              <ErrorState
                title="Katalog TerasPPOB belum dapat dimuat"
                description="Periksa koneksi internet Anda lalu coba muat ulang."
                onRetry={() => void catalogQ.refetch()}
              />
            ) : visibleItems.length === 0 ? (
              <EmptyState
                title={
                  groupItems.length === 0
                    ? `Produk ${spec.shortLabel} belum tersedia`
                    : "Tidak ada nominal yang cocok"
                }
                description={
                  groupItems.length === 0
                    ? "Admin belum menayangkan SKU untuk kategori ini. Coba kategori lain di atas."
                    : "Ubah filter operator atau hapus kata kunci pencarian untuk melihat semua pilihan."
                }
                actionLabel={
                  brandFilter !== "ALL" || skuSearch.trim().length > 0
                    ? "Tampilkan semua"
                    : undefined
                }
                onAction={
                  brandFilter !== "ALL" || skuSearch.trim().length > 0
                    ? () => {
                        setBrandFilter("ALL");
                        setSkuSearch("");
                      }
                    : undefined
                }
              />
            ) : (
              <View style={styles.gridRows}>
                {itemRows.map((row) => (
                  <View key={row[0]!.buyerSkuCode} style={styles.gridRow}>
                    {Array.from({ length: numCols }).map((_, colIdx) => {
                      const item = row[colIdx];
                      if (!item) {
                        return <View key={`empty-${colIdx}`} style={styles.gridCol} />;
                      }
                      const selected = selectedSkuCode === item.buyerSkuCode;
                      const unavailable = !item.providerReady || item.inCutoff;
                      const parsed = parsePpobDenomination(
                        item.displayName,
                        item.brand,
                        item.category,
                        item.type,
                      );
                      const hasResellerDiscount = Boolean(
                        item.retailPriceIdr && item.retailPriceIdr > item.sellingPriceIdr,
                      );
                      const savingsIdr = hasResellerDiscount
                        ? (item.retailPriceIdr ?? 0) - item.sellingPriceIdr
                        : parsed.faceValueIdr && parsed.faceValueIdr > item.sellingPriceIdr
                          ? parsed.faceValueIdr - item.sellingPriceIdr
                          : 0;

                      return (
                        <View key={item.buyerSkuCode} style={styles.gridCol}>
                          <Pressable
                            accessibilityRole="radio"
                            accessibilityState={{ selected, disabled: unavailable }}
                            accessibilityLabel={`${item.displayName}, harga ${formatIDR(item.sellingPriceIdr)}${unavailable ? ", tidak tersedia" : ""}`}
                            disabled={unavailable}
                            onPress={() => {
                              hapticTick();
                              setSelectedSkuCode(item.buyerSkuCode);
                              idempotencyKeyRef.current = makeIdempotencyKey();
                            }}
                            style={({ pressed }) => [
                              styles.choiceCard,
                              {
                                backgroundColor: selected ? colors.brandInkSoft : colors.card,
                                borderColor: selected ? colors.brandInk : colors.border,
                                opacity: unavailable ? 0.5 : pressed ? 0.86 : 1,
                              },
                            ]}
                          >
                            <View style={styles.choiceTopRow}>
                              <Text
                                numberOfLines={1}
                                style={[styles.choiceBrand, { color: colors.mutedForeground }]}
                              >
                                {item.brand}
                              </Text>
                              <View
                                style={[
                                  styles.checkDot,
                                  {
                                    backgroundColor: selected ? colors.brandInk : "transparent",
                                    borderColor: selected ? colors.brandInk : colors.borderStrong,
                                  },
                                ]}
                              >
                                {selected ? (
                                  <Check
                                    size={11}
                                    color={colors.brandInkForeground}
                                    strokeWidth={3}
                                  />
                                ) : null}
                              </View>
                            </View>

                            <Text
                              numberOfLines={2}
                              style={[styles.choiceHeadline, { color: colors.foreground }]}
                            >
                              {parsed.headline}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[styles.choiceSub, { color: colors.mutedForeground }]}
                            >
                              {parsed.subtitle}
                            </Text>

                            <View style={styles.choiceFooter}>
                              {hasResellerDiscount && item.retailPriceIdr ? (
                                <Text
                                  style={[
                                    styles.retailStrike,
                                    TYPOGRAPHY.tabular,
                                    { color: colors.mutedForeground },
                                  ]}
                                >
                                  {formatIDR(item.retailPriceIdr)}
                                </Text>
                              ) : null}

                              <Text
                                style={[
                                  styles.choicePrice,
                                  TYPOGRAPHY.tabular,
                                  { color: selected ? colors.brandInk : colors.foreground },
                                ]}
                              >
                                {formatIDR(item.sellingPriceIdr)}
                              </Text>

                              {unavailable ? (
                                <Text style={[styles.unavailTag, { color: colors.destructiveText }]}>
                                  {item.inCutoff
                                    ? `Cut-off ${item.startCutOff}-${item.endCutOff}`
                                    : "Gangguan operator"}
                                </Text>
                              ) : savingsIdr > 0 ? (
                                <Text
                                  style={[
                                    styles.savingsTag,
                                    TYPOGRAPHY.tabular,
                                    { color: colors.successText },
                                  ]}
                                >
                                  Hemat {formatIDR(savingsIdr)}
                                </Text>
                              ) : null}
                            </View>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Sticky Bottom Checkout Dock (Safe-Area Aware) */}
      <View
        style={[
          styles.stickyDock,
          {
            backgroundColor: colors.terasCanvas,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <View style={styles.stickyInner}>
          <View style={styles.stickySummary}>
            {selectedItem ? (
              <>
                <Text
                  numberOfLines={1}
                  style={[styles.stickySkuName, { color: colors.mutedForeground }]}
                >
                  {selectedItem.displayName}
                  {formattedTarget ? ` · ${formattedTarget}` : ""}
                </Text>
                <Text
                  style={[styles.stickyPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                >
                  {formatIDR(selectedItem.sellingPriceIdr)}
                </Text>
              </>
            ) : (
              <>
                <Text style={[styles.stickySkuName, { color: colors.mutedForeground }]}>
                  {spec.label}
                </Text>
                <Text style={[styles.stickyHint, { color: colors.foreground }]}>
                  Pilih nominal di atas
                </Text>
              </>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              selectedItem
                ? `Lanjut bayar ${selectedItem.displayName} sebesar ${formatIDR(selectedItem.sellingPriceIdr)}`
                : "Lanjut bayar"
            }
            disabled={!selectedItem || !serviceActive}
            onPress={handleOpenConfirm}
            style={({ pressed }) => [
              styles.stickyCta,
              {
                backgroundColor: colors.brandInk,
                opacity: !selectedItem || !serviceActive ? 0.45 : pressed ? 0.86 : 1,
              },
            ]}
          >
            <Text style={[styles.stickyCtaText, { color: colors.brandInkForeground }]}>
              Lanjut bayar
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Sheet Konfirmasi Pembayaran TerasPPOB */}
      <SocialBottomSheet
        visible={confirmOpen}
        onClose={() => {
          if (!checkoutMut.isPending) setConfirmOpen(false);
        }}
        title="Konfirmasi Pembayaran"
        subtitle="Periksa nomor tujuan sebelum pesanan dikirim ke operator."
      >
        {selectedItem ? (
          <View style={styles.sheetBody}>
            {/* Rincian Pesanan */}
            <View
              style={[
                styles.sheetSummaryBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.sheetRow}>
                <Text style={[styles.sheetKey, { color: colors.mutedForeground }]}>Produk</Text>
                <Text
                  numberOfLines={2}
                  style={[styles.sheetVal, { color: colors.foreground }]}
                >
                  {selectedItem.displayName}
                </Text>
              </View>

              <View style={[styles.sheetDivider, { backgroundColor: colors.border }]} />

              <View style={styles.sheetRow}>
                <Text style={[styles.sheetKey, { color: colors.mutedForeground }]}>
                  Nomor Tujuan
                </Text>
                <Text style={[styles.sheetMonoVal, { color: colors.foreground }]}>
                  {formattedTarget || normalizedTarget}
                </Text>
              </View>

              {activeGroup === "pln" && plnInfo?.customerNo === normalizedTarget ? (
                <>
                  <View style={[styles.sheetDivider, { backgroundColor: colors.border }]} />
                  <View style={styles.sheetRow}>
                    <Text style={[styles.sheetKey, { color: colors.mutedForeground }]}>
                      Pelanggan PLN
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.sheetVal, { color: colors.successText }]}
                    >
                      {plnInfo.name}
                      {plnInfo.segmentPower ? ` (${plnInfo.segmentPower})` : ""}
                    </Text>
                  </View>
                </>
              ) : null}

              <View style={[styles.sheetDivider, { backgroundColor: colors.border }]} />

              <View style={styles.sheetRow}>
                <Text style={[styles.sheetKey, { color: colors.mutedForeground }]}>
                  Biaya Admin
                </Text>
                <Text style={[styles.sheetVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                  Rp 0
                </Text>
              </View>

              <View style={[styles.sheetDivider, { backgroundColor: colors.border }]} />

              <View style={styles.sheetRow}>
                <Text style={[styles.sheetTotalKey, { color: colors.foreground }]}>
                  Total Bayar
                </Text>
                <View style={{ alignItems: "flex-end" }}>
                  {selectedItem.retailPriceIdr &&
                  selectedItem.retailPriceIdr > selectedItem.sellingPriceIdr ? (
                    <Text
                      style={[
                        styles.retailStrike,
                        TYPOGRAPHY.tabular,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {formatIDR(selectedItem.retailPriceIdr)}
                    </Text>
                  ) : null}
                  <Text
                    style={[styles.sheetTotalVal, TYPOGRAPHY.tabular, { color: colors.brandInk }]}
                  >
                    {formatIDR(selectedItem.sellingPriceIdr)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Pilihan Metode Bayar */}
            <Text style={[styles.methodHeading, { color: colors.foreground }]}>
              Metode Pembayaran
            </Text>

            <View style={{ gap: 10 }}>
              {/* Opsi 1: Saldo Ebrystore (Instan) */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: paymentMethod === "credit" }}
                onPress={() => {
                  hapticTick();
                  setPaymentMethod("credit");
                }}
                style={[
                  styles.methodCard,
                  {
                    backgroundColor:
                      paymentMethod === "credit" ? colors.brandInkSoft : colors.card,
                    borderColor:
                      paymentMethod === "credit" ? colors.brandInk : colors.border,
                  },
                ]}
              >
                <View style={[styles.methodIconBox, { backgroundColor: colors.surface }]}>
                  <Wallet size={18} color={colors.brandInk} strokeWidth={2} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.methodTitle, { color: colors.foreground }]}>
                    Saldo Ebrystore (Instan)
                  </Text>
                  <Text
                    style={[
                      styles.methodSub,
                      TYPOGRAPHY.tabular,
                      { color: creditSufficient ? colors.successText : colors.warningText },
                    ]}
                  >
                    {creditSufficient
                      ? `Saldo tersedia ${formatIDR(walletBalance)}`
                      : `Saldo ${formatIDR(walletBalance)} · kurang ${formatIDR(creditShortfall)}`}
                  </Text>
                </View>
                {!creditSufficient ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Isi saldo Ebrystore"
                    onPress={() => {
                      setConfirmOpen(false);
                      openTopupSheet();
                    }}
                    style={[
                      styles.miniTopupBtn,
                      { backgroundColor: colors.card, borderColor: colors.borderStrong },
                    ]}
                  >
                    <Text style={[styles.miniTopupText, { color: colors.foreground }]}>
                      Isi saldo
                    </Text>
                  </Pressable>
                ) : (
                  <View
                    style={[
                      styles.radioOuter,
                      {
                        borderColor:
                          paymentMethod === "credit" ? colors.brandInk : colors.borderStrong,
                      },
                    ]}
                  >
                    {paymentMethod === "credit" ? (
                      <View style={[styles.radioInner, { backgroundColor: colors.brandInk }]} />
                    ) : null}
                  </View>
                )}
              </Pressable>

              {/* Opsi 2: QRIS / Transfer */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: paymentMethod === "qris" }}
                onPress={() => {
                  hapticTick();
                  setPaymentMethod("qris");
                }}
                style={[
                  styles.methodCard,
                  {
                    backgroundColor: paymentMethod === "qris" ? colors.brandInkSoft : colors.card,
                    borderColor: paymentMethod === "qris" ? colors.brandInk : colors.border,
                  },
                ]}
              >
                <View style={[styles.methodIconBox, { backgroundColor: colors.surface }]}>
                  <QrCode size={18} color={colors.foreground} strokeWidth={2} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.methodTitle, { color: colors.foreground }]}>
                    QRIS / Transfer
                  </Text>
                  <Text style={[styles.methodSub, { color: colors.mutedForeground }]}>
                    Bayar lewat QRIS otomatis atau transfer bank di halaman pesanan.
                  </Text>
                </View>
                <View
                  style={[
                    styles.radioOuter,
                    {
                      borderColor:
                        paymentMethod === "qris" ? colors.brandInk : colors.borderStrong,
                    },
                  ]}
                >
                  {paymentMethod === "qris" ? (
                    <View style={[styles.radioInner, { backgroundColor: colors.brandInk }]} />
                  ) : null}
                </View>
              </Pressable>
            </View>

            {/* Catatan Pengembalian Otomatis */}
            <View style={[styles.safetyNote, { backgroundColor: colors.surface }]}>
              <Clock size={14} color={colors.mutedForeground} strokeWidth={2} />
              <Text style={[styles.safetyNoteText, { color: colors.mutedForeground }]}>
                Pengisian diproses otomatis setelah lunas. Jika gagal permanen dari operator, dana
                kembali ke Saldo Ebrystore Anda.
              </Text>
            </View>

            {/* Tombol Eksekusi Akhir */}
            <Pressable
              accessibilityRole="button"
              disabled={
                checkoutMut.isPending || (paymentMethod === "credit" && !creditSufficient)
              }
              onPress={() => checkoutMut.mutate(paymentMethod === "credit")}
              style={({ pressed }) => [
                styles.confirmBtn,
                {
                  backgroundColor: colors.brandInk,
                  opacity:
                    checkoutMut.isPending || (paymentMethod === "credit" && !creditSufficient)
                      ? 0.45
                      : pressed
                        ? 0.88
                        : 1,
                },
              ]}
            >
              {checkoutMut.isPending ? (
                <ActivityIndicator size="small" color={colors.brandInkForeground} />
              ) : (
                <Text style={[styles.confirmBtnText, { color: colors.brandInkForeground }]}>
                  {paymentMethod === "credit"
                    ? `Bayar Instan ${formatIDR(selectedItem.sellingPriceIdr)}`
                    : `Buat Tagihan QRIS ${formatIDR(selectedItem.sellingPriceIdr)}`}
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}
      </SocialBottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 52,
    paddingHorizontal: SPACING.gutter,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -8,
  },
  topTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
    flex: 1,
  },
  walletChip: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: 165,
  },
  walletChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  loginPill: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  loginPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  tabBarWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBarContent: {
    paddingHorizontal: SPACING.block,
    gap: 4,
  },
  catTab: {
    minHeight: 46,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderBottomWidth: 2,
  },
  catTabLabel: {
    fontSize: 13.5,
  },
  catTabCount: {
    fontFamily: FONTS.mono,
    fontSize: 11,
  },
  scrollContent: {
    paddingTop: SPACING.block,
    paddingHorizontal: SPACING.block,
  },
  inner: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
    gap: SPACING.block,
  },
  resellerStrip: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  resellerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  resellerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  resellerTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  resellerLimitMeta: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  limitTrack: {
    height: 5,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  limitFill: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  noticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 19,
  },
  targetCard: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.block,
    gap: 8,
  },
  targetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  targetLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  carrierPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  carrierPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  targetHint: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 17,
  },
  targetInputRow: {
    minHeight: 52,
    borderRadius: RADIUS.control,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  targetInput: {
    flex: 1,
    fontFamily: FONTS.monoSemi,
    fontSize: 17,
    letterSpacing: 0.4,
    paddingVertical: 10,
  },
  inputIconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  pasteBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  pasteBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  inlineError: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  plnSection: {
    marginTop: 4,
    gap: 8,
  },
  plnBtn: {
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  plnBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  plnVerifiedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  plnVerifiedName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  plnVerifiedMeta: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    marginTop: 1,
  },
  recentWrap: {
    marginTop: 4,
    gap: 6,
  },
  recentTitle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  recentRow: {
    gap: 8,
  },
  recentChip: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    justifyContent: "center",
  },
  recentChipText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
  },
  filterSection: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
  },
  sortBtn: {
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  sortBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  searchBox: {
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    paddingVertical: 8,
  },
  clearSearchBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  brandRow: {
    gap: 8,
  },
  brandChip: {
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    justifyContent: "center",
  },
  brandChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  gridRows: {
    gap: 10,
  },
  gridRow: {
    flexDirection: "row",
    gap: 10,
  },
  gridCol: {
    flex: 1,
  },
  choiceCard: {
    flex: 1,
    minHeight: 118,
    borderRadius: RADIUS.card,
    borderWidth: 2,
    padding: 12,
    justifyContent: "space-between",
    gap: 6,
  },
  choiceTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  choiceBrand: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  checkDot: {
    width: 18,
    height: 18,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceHeadline: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  choiceSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  choiceFooter: {
    marginTop: 4,
    gap: 2,
  },
  retailStrike: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    textDecorationLine: "line-through",
  },
  choicePrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  savingsTag: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  unavailTag: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  stickyDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: SPACING.block,
  },
  stickyInner: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  stickySummary: {
    flex: 1,
    gap: 2,
  },
  stickySkuName: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  stickyPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.3,
  },
  stickyHint: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  stickyCta: {
    minHeight: 46,
    paddingHorizontal: 20,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  stickyCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  sheetBody: {
    paddingHorizontal: SPACING.block,
    paddingBottom: 12,
    gap: 14,
  },
  sheetSummaryBox: {
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
  },
  sheetDivider: {
    height: StyleSheet.hairlineWidth,
  },
  sheetKey: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  sheetVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    textAlign: "right",
    flexShrink: 1,
  },
  sheetMonoVal: {
    fontFamily: FONTS.monoSemi,
    fontSize: 14,
    textAlign: "right",
  },
  sheetTotalKey: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  sheetTotalVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  methodHeading: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  methodCard: {
    borderRadius: RADIUS.card,
    borderWidth: 2,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  methodIconBox: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  methodTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  methodSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  miniTopupBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    justifyContent: "center",
  },
  miniTopupText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: RADIUS.full,
  },
  safetyNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.control,
  },
  safetyNoteText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  confirmBtn: {
    minHeight: 48,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  confirmBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
});
