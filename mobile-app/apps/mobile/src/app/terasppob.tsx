import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Easing,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  detectIndonesianCarrier,
  normalizePpobGroupParam,
  normalizePpobTargetInput,
  PPOB_GROUP_BY_KEY,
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
import { unlockWebAudio } from "../services/sounds";
import {
  readRecentPpobTargetsMobile,
  saveRecentPpobTargetMobile,
} from "../services/ppobRecent";
import { useSessionStore } from "../store/sessionStore";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import {
  closeCheckoutSplash,
  showCheckoutSuccessSplash,
  startCheckoutSplash,
} from "../components/CheckoutTransitionOverlay";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  showToast,
  startActionPill,
} from "../components/FeedbackHost";
import { PpobAllFeaturesView } from "../components/terasppob/PpobAllFeaturesView";
import { PpobBottomNav } from "../components/terasppob/PpobBottomNav";
import {
  PpobConfirmModal,
  type MobilePpobPaymentMode,
} from "../components/terasppob/PpobConfirmModal";
import { PpobHubView, type MobileRecentShortcut } from "../components/terasppob/PpobHubView";
import { PpobLoadingOverlay } from "../components/terasppob/PpobLoadingOverlay";
import { PpobProductView } from "../components/terasppob/PpobProductView";
import { computeMobilePpobPricing, usePpobTheme } from "../components/terasppob/ppobTheme";

type PpobViewKey = "hub" | "all" | "product";

const PHONE_GROUPS: PpobGroupKey[] = ["pulsa", "data", "ewallet"];
const SHORTCUT_GROUPS: PpobGroupKey[] = ["pulsa", "data", "pln", "ewallet"];

function makeIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `ppob-${Date.now().toString(36)}-${rand}`;
}

export default function TerasPpobScreen() {
  const { group: groupParam, target: targetParam } = useLocalSearchParams<{
    group?: string;
    target?: string;
  }>();
  const queryClient = useQueryClient();
  const { palette } = usePpobTheme();

  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const walletBalance = bootstrap?.wallet.creditBalance ?? 0;
  const userDisplayName = bootstrap?.user.fullName?.trim() || null;
  const userDefaultPhone = bootstrap?.user.phone?.trim() || "";

  const scrollRef = useRef<ScrollView>(null);
  const targetInputRef = useRef<TextInput>(null);
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenFade = useRef(new Animated.Value(1)).current;
  const screenShift = useRef(new Animated.Value(0)).current;

  const [view, setView] = useState<PpobViewKey>(() => (groupParam ? "product" : "hub"));
  const [activeGroup, setActiveGroup] = useState<PpobGroupKey>(() =>
    normalizePpobGroupParam(groupParam),
  );
  const [targetInput, setTargetInput] = useState("");
  const [targetTouched, setTargetTouched] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(null);
  const [recentTargets, setRecentTargets] = useState<string[]>([]);
  const [recentShortcuts, setRecentShortcuts] = useState<MobileRecentShortcut[]>([]);

  const [plnInfo, setPlnInfo] = useState<PpobPlnInquiryDTO | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);

  const [transitionBusy, setTransitionBusy] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [paymentMode, setPaymentMode] = useState<MobilePpobPaymentMode>("credit");

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearPendingTimer, [clearPendingTimer]);

  const animateScreenIn = useCallback(() => {
    screenFade.setValue(0.84);
    screenShift.setValue(10);
    Animated.parallel([
      Animated.timing(screenFade, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(screenShift, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [screenFade, screenShift]);

  // Sinkronkan query param `?group=&target=` saat dibuka dari pintasan Home atau Beli Lagi di Struk
  useEffect(() => {
    if (!groupParam && !targetParam) return;
    const parsed = normalizePpobGroupParam(groupParam);
    setActiveGroup(parsed);
    setView("product");
    setSelectedSkuCode(null);
    setTargetError(null);
    setTargetTouched(false);
    setPlnInfo(null);
    setPlnError(null);
    if (typeof targetParam === "string" && targetParam.trim()) {
      setTargetInput(normalizePpobTargetInput(parsed, targetParam));
    } else if (PHONE_GROUPS.includes(parsed) && userDefaultPhone) {
      setTargetInput((prev) => prev || normalizePpobTargetInput(parsed, userDefaultPhone));
    }
  }, [groupParam, targetParam, userDefaultPhone]);

  // Muat riwayat nomor terakhir untuk grup aktif
  useEffect(() => {
    let alive = true;
    void readRecentPpobTargetsMobile(userId, activeGroup).then((list) => {
      if (alive) setRecentTargets(list);
    });
    return () => {
      alive = false;
    };
  }, [userId, activeGroup]);

  // Muat 4 shortcut terbaru lintas kategori untuk layar Hub
  const loadHubShortcuts = useCallback(async () => {
    if (!userId) {
      setRecentShortcuts([]);
      return;
    }
    const collected: MobileRecentShortcut[] = [];
    const seen = new Set<string>();
    for (const grp of SHORTCUT_GROUPS) {
      const list = await readRecentPpobTargetsMobile(userId, grp);
      for (const value of list) {
        const key = `${grp}:${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const brand =
          grp === "pln"
            ? "PLN"
            : PHONE_GROUPS.includes(grp)
              ? (detectIndonesianCarrier(value)?.canonicalBrand ?? PPOB_GROUP_BY_KEY[grp].shortLabel)
              : PPOB_GROUP_BY_KEY[grp].shortLabel;
        collected.push({ group: grp, value, brand });
        if (collected.length >= 4) break;
      }
      if (collected.length >= 4) break;
    }
    setRecentShortcuts(collected);
  }, [userId]);

  useEffect(() => {
    void loadHubShortcuts();
  }, [loadHubShortcuts]);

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

  const { groupCounts, groupDeals, featuredDeals } = useMemo(() => {
    const counts: Record<PpobGroupKey, number> = {
      pulsa: 0,
      data: 0,
      pln: 0,
      ewallet: 0,
      games: 0,
      lainnya: 0,
    };
    const deals: Record<PpobGroupKey, boolean> = {
      pulsa: false,
      data: false,
      pln: false,
      ewallet: false,
      games: false,
      lainnya: false,
    };
    const dealItems: Array<{ item: PpobCatalogItemDTO; savings: number }> = [];

    for (const item of items) {
      const grp = resolvePpobGroup(item.category, item.brand);
      counts[grp] += 1;
      if (item.providerReady && !item.inCutoff) {
        const p = computeMobilePpobPricing(item);
        if (p.isDeal) {
          deals[grp] = true;
          dealItems.push({ item, savings: p.savings });
        }
      }
    }

    dealItems.sort((a, b) => b.savings - a.savings);
    return {
      groupCounts: counts,
      groupDeals: deals,
      featuredDeals: dealItems.slice(0, 6).map((d) => d.item),
    };
  }, [items]);

  const groupItems = useMemo(
    () => items.filter((item) => resolvePpobGroup(item.category, item.brand) === activeGroup),
    [items, activeGroup],
  );

  const selectedItem = useMemo(
    () => items.find((it) => it.buyerSkuCode === selectedSkuCode) ?? null,
    [items, selectedSkuCode],
  );

  const detectedCarrier = useMemo(
    () => (spec.usesPhoneCarrier ? detectIndonesianCarrier(targetInput) : null),
    [spec.usesPhoneCarrier, targetInput],
  );

  const normalizedTarget = useMemo(
    () => normalizePpobTargetInput(activeGroup, targetInput),
    [activeGroup, targetInput],
  );

  const handleRefresh = useCallback(() => {
    void catalogQ.refetch();
    if (userId) {
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
    }
  }, [catalogQ, queryClient, userId]);

  const handleGoBack = useCallback(() => {
    hapticTick();
    clearPendingTimer();
    setConfirmLoading(false);
    setTransitionBusy(false);
    if (confirmOpen) {
      if (!checkoutMut.isPending) setConfirmOpen(false);
      return true;
    }
    if (view !== "hub") {
      setView("hub");
      setSelectedSkuCode(null);
      animateScreenIn();
      return true;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/home" as never);
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animateScreenIn, clearPendingTimer, confirmOpen, view]);

  // Android hardware back handler agar navigasi Hub -> Produk -> Modal mulus seperti GoPay
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (confirmOpen) {
        if (!checkoutMut.isPending) setConfirmOpen(false);
        return true;
      }
      if (view !== "hub") {
        setView("hub");
        setSelectedSkuCode(null);
        animateScreenIn();
        return true;
      }
      return false;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animateScreenIn, confirmOpen, view]);

  const plnInquiryMut = useMutation({
    mutationFn: async (customerNo: string) => {
      const pillId = startActionPill("Memeriksa ID PLN...");
      try {
        const data = (
          await apiRequest<PpobPlnInquiryDTO>("/v1/ppob/inquire-pln", {
            method: "POST",
            body: { customerNo },
            auth: Boolean(userId),
          })
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err, "ID Pelanggan PLN tidak ditemukan"));
        throw err;
      }
    },
    onSuccess: ({ data, pillId }) => {
      setPlnInfo(data);
      setPlnError(null);
      hapticSuccess();
      completeActionPill(pillId, `PLN terverifikasi · ${data.name}`);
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

      const snapshotTitle = selectedItem.displayName;
      const snapshotAmount = selectedItem.sellingPriceIdr;

      const pillId = startActionPill(
        payWithCredit ? "Memproses pembayaran Saldo..." : "Membuat pesanan PPOB...",
      );
      startCheckoutSplash({
        title: payWithCredit ? "Memproses TerasPPOB" : "Menyiapkan QRIS PPOB",
        subtitle: payWithCredit
          ? "Memverifikasi harga & memotong Saldo Ebrystore..."
          : "Menyiapkan tagihan QRIS TerasPPOB...",
        kind: "ppob",
      });
      const idem = idempotencyKeyRef.current;
      try {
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
        return {
          data: res.data,
          normalizedTarget: validated.normalized,
          pillId,
          snapshotTitle,
          snapshotAmount,
        };
      } catch (err) {
        closeCheckoutSplash();
        failActionPill(pillId, toSafeUiErrorMessage(err, "Transaksi PPOB gagal"));
        throw err;
      }
    },
    onSuccess: async ({
      data,
      normalizedTarget: savedTarget,
      pillId,
      snapshotTitle,
      snapshotAmount,
    }) => {
      idempotencyKeyRef.current = makeIdempotencyKey();
      setConfirmOpen(false);
      hapticSuccess();

      const updatedRecents = await saveRecentPpobTargetMobile(userId, activeGroup, savedTarget);
      setRecentTargets(updatedRecents);
      void loadHubShortcuts();

      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-catalog"] });

      if (data.settledWithCredit) {
        const ppobState = data.ppobState ?? "pending";
        if (ppobState === "review") {
          closeCheckoutSplash();
          completeActionPill(pillId, "Pembayaran diterima · Menunggu verifikasi admin");
          showToast({
            title: "Menunggu Verifikasi Admin",
            message:
              "Pembayaran Saldo Ebrystore diterima, namun pengisian provider sedang diperiksa tim admin.",
            kind: "info",
            badgeTone: "payment",
          });
          router.push(`/order/${data.orderId}` as never);
          return;
        }
        if (ppobState === "failed_refunded") {
          closeCheckoutSplash();
          failActionPill(pillId, "Pengisian gagal · Dana kembali ke Saldo");
          showToast({
            title: "Pengisian Gagal · Dana Kembali",
            message:
              "Operator menolak pengisian. Dana otomatis dikembalikan ke Saldo Ebrystore Anda.",
            kind: "error",
            badgeTone: "payment",
          });
          router.push(`/order/${data.orderId}` as never);
          return;
        }

        const isDone = ppobState === "succeeded";
        completeActionPill(
          pillId,
          isDone
            ? data.providerSn
              ? "Pengisian berhasil · SN siap"
              : "Pengisian TerasPPOB berhasil"
            : "Pembayaran diterima · Memproses ke operator",
        );
        router.push(`/order/${data.orderId}` as never);
        showCheckoutSuccessSplash({
          kind: "ppob",
          orderId: data.orderId,
          orderNumber: data.orderNumber,
          itemTitle: snapshotTitle,
          storeName: "TerasPPOB · Ebrystore",
          amount: snapshotAmount,
          paymentMethodLabel: "Saldo Ebrystore",
          ppobTarget: savedTarget,
          ppobSn: isDone ? (data.providerSn ?? null) : null,
          headlineTop: isDone ? "Pengisian" : "Pembayaran",
          headlineAccent: isDone ? "Berhasil!" : "Diterima!",
          subtitle: isDone
            ? data.providerSn
              ? "Transaksi sukses dan SN/Token resmi sudah terbit."
              : "Produk TerasPPOB telah terkirim ke nomor tujuan Anda."
            : "Pesanan sedang diteruskan ke operator. SN tampil otomatis di halaman struk.",
          primaryLabel: isDone ? "Lihat SN & Struk" : "Pantau SN & Struk",
          onSecondaryReceipt: () => router.replace(`/order/${data.orderId}` as never),
        });
      } else {
        closeCheckoutSplash();
        completeActionPill(pillId, "Pesanan dibuat · lanjut QRIS");
        router.push(`/order/${data.orderId}?autostartQris=1` as never);
      }
    },
    onError: (err) => {
      closeCheckoutSplash();
      idempotencyKeyRef.current = makeIdempotencyKey();
      appAlert("Transaksi belum berhasil", toSafeUiErrorMessage(err));
    },
  });

  const openGroupScreen = useCallback(
    (nextGroup: PpobGroupKey, prefill?: string, withSpinner = true) => {
      hapticTick();
      clearPendingTimer();

      const apply = () => {
        setActiveGroup(nextGroup);
        setSelectedSkuCode(null);
        setTargetError(null);
        setTargetTouched(false);
        setPlnInfo(null);
        setPlnError(null);
        idempotencyKeyRef.current = makeIdempotencyKey();

        if (typeof prefill === "string" && prefill.trim()) {
          setTargetInput(normalizePpobTargetInput(nextGroup, prefill));
        } else if (PHONE_GROUPS.includes(nextGroup)) {
          // Pertahankan nomor HP yang sedang diketik saat beralih antara Pulsa <-> Paket Data
          const keepCurrent =
            PHONE_GROUPS.includes(activeGroup) && targetInput.trim().length > 0;
          if (!keepCurrent) {
            setTargetInput(
              userDefaultPhone ? normalizePpobTargetInput(nextGroup, userDefaultPhone) : "",
            );
          }
        } else {
          setTargetInput("");
        }

        setView("product");
        setTransitionBusy(false);
        animateScreenIn();
      };

      if (withSpinner) {
        setTransitionBusy(true);
        timerRef.current = setTimeout(apply, 210);
      } else {
        apply();
      }
    },
    [activeGroup, animateScreenIn, clearPendingTimer, targetInput, userDefaultPhone],
  );

  const handleOpenAllFeatures = useCallback(() => {
    hapticTick();
    setView("all");
    animateScreenIn();
  }, [animateScreenIn]);

  const handleGoHub = useCallback(() => {
    hapticTick();
    if (view !== "hub") {
      setView("hub");
      animateScreenIn();
    }
  }, [animateScreenIn, view]);

  const handleOpenTopup = useCallback(() => {
    hapticTick();
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    openTopupSheet();
  }, [userId]);

  const handleGoHistory = useCallback(() => {
    hapticTick();
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    router.push("/(buyer)/orders");
  }, [userId]);

  const handleGoLogin = useCallback(() => {
    hapticTick();
    router.push("/(auth)/login");
  }, []);

  const handleGoStore = useCallback(() => {
    hapticTick();
    router.navigate("/(buyer)/teras?tab=marketplace" as never);
  }, []);

  const handleGoHelp = useCallback(() => {
    hapticTick();
    router.push("/help");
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

  const handleBlurTarget = useCallback(() => {
    if (!targetInput.trim()) return;
    setTargetTouched(true);
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    setTargetError(check.ok ? null : check.error);
  }, [activeGroup, targetInput]);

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
      setTargetTouched(true);
      flashCheckPill("Nomor ditempel");
    } catch {
      flashCheckPill("Gagal membaca clipboard");
    }
  }, [activeGroup, handleTargetChange]);

  const handleCheckPln = useCallback(() => {
    hapticLight();
    setTargetTouched(true);
    const check = validatePpobCustomerNo("pln", targetInput);
    if (!check.ok) {
      setTargetError(check.error);
      return;
    }
    setTargetError(null);
    plnInquiryMut.mutate(check.normalized);
  }, [plnInquiryMut, targetInput]);

  const handlePickSku = useCallback(
    (item: PpobCatalogItemDTO) => {
      hapticLight();
      setTargetTouched(true);
      const validated = validatePpobCustomerNo(activeGroup, targetInput);
      if (!validated.ok) {
        setTargetError(validated.error);
        scrollRef.current?.scrollTo({ y: 0, animated: true });
        setTimeout(() => targetInputRef.current?.focus(), 200);
        return;
      }
      setTargetError(null);
      setSelectedSkuCode(item.buyerSkuCode);
      idempotencyKeyRef.current = makeIdempotencyKey();

      // Sorot border hijau pada kartu terpilih lalu putar spinner 4-warna khas GoPay sebelum layar konfirmasi
      clearPendingTimer();
      setConfirmLoading(true);
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      }

      timerRef.current = setTimeout(() => {
        const freshBalance =
          useSessionStore.getState().bootstrap?.wallet.creditBalance ?? walletBalance;
        setPaymentMode(userId && freshBalance >= item.sellingPriceIdr ? "credit" : "qris");
        setConfirmLoading(false);
        setConfirmOpen(true);
      }, 310);
    },
    [activeGroup, clearPendingTimer, queryClient, targetInput, userId, walletBalance],
  );

  const siblingAvailable =
    activeGroup === "pulsa"
      ? groupCounts.data > 0
      : activeGroup === "data"
        ? groupCounts.pulsa > 0
        : false;

  return (
    <SafeAreaView edges={["top"]} style={[styles.root, { backgroundColor: palette.panel }]}>
      <StatusBar
        style={palette.isDark ? "light" : "dark"}
        translucent
        backgroundColor="transparent"
      />

      <TerasTopNavbar />

      <Animated.View
        style={[
          styles.stage,
          {
            backgroundColor: palette.bg,
            opacity: screenFade,
            transform: [{ translateY: screenShift }],
          },
        ]}
      >
        {view === "hub" ? (
          <PpobHubView
            loading={catalogQ.isPending}
            refreshing={catalogQ.isRefetching}
            catalogError={catalogQ.isError}
            serviceActive={serviceActive}
            isLoggedIn={Boolean(userId)}
            walletBalance={walletBalance}
            reseller={reseller}
            groupCounts={groupCounts}
            groupDeals={groupDeals}
            recentShortcuts={recentShortcuts}
            featuredDeals={featuredDeals}
            onRefresh={handleRefresh}
            onOpenGroup={(grp, prefill) => openGroupScreen(grp, prefill, true)}
            onOpenAllFeatures={handleOpenAllFeatures}
            onOpenTopup={handleOpenTopup}
            onGoHistory={handleGoHistory}
            onGoLogin={handleGoLogin}
            onGoStore={handleGoStore}
            onGoHelp={handleGoHelp}
          />
        ) : view === "all" ? (
          <PpobAllFeaturesView
            loading={catalogQ.isPending}
            groupCounts={groupCounts}
            groupDeals={groupDeals}
            onBack={handleGoHub}
            onOpenGroup={(grp) => openGroupScreen(grp, undefined, true)}
            onOpenTopup={handleOpenTopup}
            onGoHistory={handleGoHistory}
            onGoStore={handleGoStore}
          />
        ) : (
          <PpobProductView
            spec={spec}
            loading={catalogQ.isPending}
            refreshing={catalogQ.isRefetching}
            catalogError={catalogQ.isError}
            serviceActive={serviceActive}
            userDisplayName={userDisplayName}
            reseller={reseller}
            groupItems={groupItems}
            siblingAvailable={siblingAvailable}
            selectedSkuCode={selectedSkuCode}
            detectedCarrier={detectedCarrier}
            targetInput={targetInput}
            normalizedTarget={normalizedTarget}
            inputRef={targetInputRef}
            scrollRef={scrollRef}
            error={targetError}
            touched={targetTouched}
            recentTargets={recentTargets}
            plnChecking={plnInquiryMut.isPending}
            plnInfo={plnInfo}
            plnError={plnError}
            onRefresh={handleRefresh}
            onBack={handleGoBack}
            onSwitchGroup={(grp) => openGroupScreen(grp, undefined, true)}
            onChangeTarget={handleTargetChange}
            onBlurTarget={handleBlurTarget}
            onClearTarget={() => {
              hapticTick();
              handleTargetChange("");
              setTargetTouched(false);
            }}
            onPasteTarget={() => void handlePasteTarget()}
            onSelectRecent={(val) => {
              hapticTick();
              handleTargetChange(val);
              setTargetTouched(false);
            }}
            onPlnInquiry={handleCheckPln}
            onPickSku={handlePickSku}
          />
        )}
      </Animated.View>

      {/* Bottom Nav 5-slot Floating iOS Glass + Center Top up Orb */}
      {view === "hub" || view === "all" ? (
        <PpobBottomNav
          active={view}
          onGoHub={handleGoHub}
          onGoAll={handleOpenAllFeatures}
          onOpenTopup={handleOpenTopup}
          onGoHistory={handleGoHistory}
          onGoStore={handleGoStore}
        />
      ) : null}

      {/* Loading overlay kaca frosted iOS untuk transisi kategori & persiapan konfirmasi bayar */}
      <PpobLoadingOverlay
        visible={transitionBusy || confirmLoading}
        accessibilityLabel={confirmLoading ? "Menyiapkan konfirmasi pembayaran" : "Memuat layanan"}
      />

      {/* Modal Layar Penuh "Konfirmasi pembayaran" */}
      <PpobConfirmModal
        open={confirmOpen}
        spec={spec}
        sku={selectedItem}
        normalizedTarget={normalizedTarget}
        detectedCarrier={detectedCarrier}
        plnInfo={plnInfo}
        isLoggedIn={Boolean(userId)}
        userBalance={walletBalance}
        serviceActive={serviceActive}
        paymentMode={paymentMode}
        submitting={checkoutMut.isPending}
        onPaymentModeChange={(m) => {
          hapticTick();
          setPaymentMode(m);
        }}
        onClose={() => {
          if (!checkoutMut.isPending) setConfirmOpen(false);
        }}
        onOpenTopup={handleOpenTopup}
        onGoLogin={handleGoLogin}
        onPay={(payWithCredit) => {
          unlockWebAudio();
          hapticLight();
          checkoutMut.mutate(payWithCredit);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  stage: {
    flex: 1,
  },
});
