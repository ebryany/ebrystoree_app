import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { create } from "zustand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Upload,
  Wallet,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  toSafeUiErrorMessage,
  type PendingTopupDTO,
  type TopupMethodDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { supabase } from "../services/supabase";
import { playAppSound } from "../services/sounds";
import {
  QrisFrameStatusOverlay,
  useForegroundResumeCheck,
  useMobileQrisPaidSequence,
} from "./QrisFrameOverlay";
import { hapticTick } from "../services/haptics";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { ListRowSkeleton } from "./States";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";

const PRESET_AMOUNTS = [
  { value: 10_000, label: "Rp 10rb", popular: false },
  { value: 25_000, label: "Rp 25rb", popular: false },
  { value: 50_000, label: "Rp 50rb", popular: true },
  { value: 100_000, label: "Rp 100rb", popular: true },
  { value: 250_000, label: "Rp 250rb", popular: false },
  { value: 500_000, label: "Rp 500rb", popular: false },
] as const;

const ALLOWED_PROOF_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

type PaymentMethodsPayload = {
  qris: boolean;
  digitalpedia: boolean;
  digitalpediaTopup: boolean;
  sennpayy: boolean;
  sennpayyTopup: boolean;
  manualTopupMethods: TopupMethodDTO[];
};

interface TopupSheetStore {
  visible: boolean;
  open: () => void;
  close: () => void;
}

export const useTopupSheetStore = create<TopupSheetStore>((set) => ({
  visible: false,
  open: () => set({ visible: true }),
  close: () => set({ visible: false }),
}));

export function openTopupSheet(): void {
  const userId = useSessionStore.getState().userId;
  if (!userId) {
    showToast({
      title: "Masuk diperlukan",
      message: "Masuk ke akun Teras Sosial terlebih dahulu untuk mengisi saldo.",
      kind: "info",
    });
    router.push("/(auth)/login");
    return;
  }
  useTopupSheetStore.getState().open();
}

export function closeTopupSheet(): void {
  useTopupSheetStore.getState().close();
}

function formatGroupedDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatCountdownShort(iso: string | null | undefined, nowMs: number): string | null {
  if (!iso) return null;
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return null;
  const diffSec = Math.floor((target - nowMs) / 1000);
  if (diffSec <= 0) return "Waktu habis";
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (h > 0) return `${h}j ${String(m).padStart(2, "0")}m`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Host global Bottom Sheet Top-Up Saldo bergaya GoPay / Threads.
 */
export function TopupBottomSheetHost() {
  const visible = useTopupSheetStore((s) => s.visible);
  const close = useTopupSheetStore((s) => s.close);
  // Pertahankan isi selama animasi tutup agar sheet tidak kosong saat meluncur turun.
  const [bodyMounted, setBodyMounted] = useState(visible);
  useEffect(() => {
    if (visible) {
      setBodyMounted(true);
      return;
    }
    const t = setTimeout(() => setBodyMounted(false), 260);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <SocialBottomSheet
      visible={visible}
      onClose={close}
      keyboardAware
      scrollable={false}
      maxHeightRatio={0.86}
    >
      {bodyMounted ? <TopupBottomSheetBody embedded onClose={close} /> : null}
    </SocialBottomSheet>
  );
}

/**
 * Bottom Sheet Top-Up Saldo 3-Tahap yang terpandu dan jernih:
 * - Tahap 1 (Pilih Nominal & Metode): Pratinjau saldo sebelum & sesudah, grid preset 2x3,
 *   radio pilihan metode (QRIS Instan / Transfer Manual) tanpa jargon teknis membingungkan.
 * - Tahap 2 (Selesaikan Pembayaran): Countdown live, QRIS berbingkai bersih, 1-ketuk salin nominal persis,
 *   panduan 3 langkah ringkas, & tombol Cek Status.
 * - Tahap 3 (Berhasil): Transisi loading singkat ke animasi checklist setelah pembayaran terkonfirmasi.
 */
export function TopupBottomSheetBody({
  onClose,
  embedded = false,
}: {
  onClose: () => void;
  /** Saat dibungkus SocialBottomSheet: tanpa cangkang, grabber, dan sudut sendiri. */
  embedded?: boolean;
}) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const currentBalance = useSessionStore((s) => s.bootstrap?.wallet.creditBalance ?? 0);

  const [amountInput, setAmountInput] = useState("50000");
  const [channel, setChannel] = useState<"qris" | "manual">("qris");
  const [qrisProvider, setQrisProvider] = useState<"digitalpedia" | "sennpayy">("digitalpedia");
  const [checkCooldown, setCheckCooldown] = useState(0);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [senderName, setSenderName] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [paidCelebration, setPaidCelebration] = useState<{
    phase: "verifying" | "done";
    amount: number;
    topupNumber: string;
  } | null>(null);
  const [pickedProof, setPickedProof] = useState<{
    uri: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    sizeBytes: number;
    fileName: string;
  } | null>(null);

  const checkScale = useRef(new Animated.Value(0.4)).current;

  const methodsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await apiRequest<PaymentMethodsPayload>("/v1/payments/methods")).data,
  });

  const pendingQ = useQuery({
    queryKey: ["pending-topup"],
    queryFn: async () =>
      (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const pending = pendingQ.data;
  const methods = methodsQ.data;
  const manualMethods = methods?.manualTopupMethods ?? [];
  const qrisProviders = useMemo(() => {
    const list: Array<{ key: "digitalpedia" | "sennpayy"; label: string; hint: string }> = [];
    if (methods?.digitalpediaTopup) {
      list.push({ key: "digitalpedia", label: "Jalur 1 (DigitalPedia)", hint: "Disarankan" });
    }
    if (methods?.sennpayyTopup) {
      list.push({ key: "sennpayy", label: "Jalur 2 (SennPayy)", hint: "Alternatif" });
    }
    return list;
  }, [methods?.digitalpediaTopup, methods?.sennpayyTopup]);
  const qrisAvailable = qrisProviders.length > 0;
  const activeChannel = qrisAvailable ? channel : "manual";
  const resolvedQrisProvider =
    qrisProviders.find((p) => p.key === qrisProvider)?.key ?? qrisProviders[0]?.key ?? "digitalpedia";
  const resolvedMethodId = selectedMethodId || manualMethods[0]?.id || "";

  useEffect(() => {
    if (!pending?.expiresAt) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pending?.expiresAt]);

  useEffect(() => {
    if (checkCooldown <= 0) return;
    const t = setInterval(() => {
      setCheckCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [checkCooldown]);

  const celebratedTopupIdRef = useRef<string | null>(null);
  const pendingPaidMetaRef = useRef<{ amount: number; topupNumber: string } | null>(null);
  const silentTopupPollBusyRef = useRef(false);

  const {
    phase: qrisPaidPhase,
    trigger: triggerQrisInFramePaid,
    reset: resetQrisInFramePaid,
  } = useMobileQrisPaidSequence({
    onComplete: () => {
      const meta = pendingPaidMetaRef.current;
      resetQrisInFramePaid();
      if (meta) {
        checkScale.setValue(1);
        setPaidCelebration({ phase: "done", amount: meta.amount, topupNumber: meta.topupNumber });
        completeActionPill(null, `Saldo +${formatIDR(meta.amount)} berhasil masuk`, {
          silent: true,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const triggerPaidCelebration = useCallback(
    (amount: number, topupNumber: string, topupIdKey?: string | null, inQrFrame = false) => {
      const guardKey = topupIdKey || `${topupNumber}:${amount}`;
      if (celebratedTopupIdRef.current === guardKey) return;
      celebratedTopupIdRef.current = guardKey;
      pendingPaidMetaRef.current = { amount, topupNumber };

      if (inQrFrame) {
        triggerQrisInFramePaid();
        return;
      }

      setPaidCelebration({ phase: "verifying", amount, topupNumber });
      setTimeout(() => {
        playAppSound("success");
        checkScale.setValue(0.4);
        setPaidCelebration({ phase: "done", amount, topupNumber });
        Animated.spring(checkScale, {
          toValue: 1,
          friction: 5,
          tension: 170,
          useNativeDriver: true,
        }).start();
        completeActionPill(null, `Saldo +${formatIDR(amount)} berhasil masuk`, { silent: true });
      }, 480);
    },
    [checkScale, triggerQrisInFramePaid],
  );

  const pendingId = pending?.id ?? null;
  const pendingAmountSnap = pending?.amount ?? 0;
  const pendingNumberSnap = pending?.topupNumber ?? "";
  const pendingHasQris = Boolean(pending?.qris && (pending.qris.qrImageUrl || pending.qris.payUrl));
  const pendingProvider = pending?.provider ?? "digitalpedia";

  useEffect(() => {
    if (!pendingId) return;
    const ch = supabase
      .channel(`mobile-topup-${pendingId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "credit_topups", filter: `id=eq.${pendingId}` },
        (payload) => {
          const nextStatus = String((payload.new as { status?: string } | null)?.status ?? "");
          if (nextStatus === "paid") {
            triggerPaidCelebration(pendingAmountSnap, pendingNumberSnap, pendingId, pendingHasQris);
            if (!pendingHasQris) {
              void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
              void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
              void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
            }
          } else {
            void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
            void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
            void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [pendingId, pendingAmountSnap, pendingNumberSnap, pendingHasQris, queryClient, triggerPaidCelebration]);

  // Background polling + cek saat kembali dari e-wallet (memperbaiki top-up DigitalPedia yang tanpa webhook!)
  const runSilentTopupCheck = useCallback(() => {
    if (
      silentTopupPollBusyRef.current ||
      !pendingId ||
      !pendingHasQris ||
      qrisPaidPhase !== "idle" ||
      Boolean(paidCelebration)
    ) {
      return;
    }
    silentTopupPollBusyRef.current = true;
    void apiRequest<{ status: string; cooldownSecondsLeft: number }>(
      `/v1/payments/topup/${pendingId}/check`,
      { method: "POST" },
    )
      .then((res) => {
        if (res.data.status === "paid") {
          triggerPaidCelebration(pendingAmountSnap, pendingNumberSnap, pendingId, true);
        } else if (res.data.status === "expired") {
          void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
        }
      })
      .catch(() => {
        // Silent background check
      })
      .finally(() => {
        silentTopupPollBusyRef.current = false;
      });
  }, [
    pendingId,
    pendingHasQris,
    qrisPaidPhase,
    paidCelebration,
    pendingAmountSnap,
    pendingNumberSnap,
    triggerPaidCelebration,
    queryClient,
  ]);

  useForegroundResumeCheck(
    Boolean(pendingId && pendingHasQris && qrisPaidPhase === "idle" && !paidCelebration),
    runSilentTopupCheck,
  );

  useEffect(() => {
    if (!pendingId || !pendingHasQris || qrisPaidPhase !== "idle" || paidCelebration) {
      return;
    }
    const intervalMs = pendingProvider === "sennpayy" ? 12_000 : 32_000;
    const t = setInterval(runSilentTopupCheck, intervalMs);
    return () => clearInterval(t);
  }, [pendingId, pendingHasQris, pendingProvider, qrisPaidPhase, paidCelebration, runSilentTopupCheck]);

  const parsedAmount = useMemo(() => {
    const digits = amountInput.replace(/[^0-9]/g, "");
    return Number.parseInt(digits || "0", 10) || 0;
  }, [amountInput]);

  const createTopupMut = useMutation({
    mutationFn: async () => {
      if (parsedAmount < 10_000 || parsedAmount > 1_000_000) {
        throw new Error("Nominal isi saldo harus antara Rp 10.000 hingga Rp 1.000.000.");
      }
      const pillId = startActionPill(
        activeChannel === "qris" ? "Membuat kode QRIS..." : "Menyiapkan instruksi transfer...",
      );
      try {
        if (activeChannel === "qris") {
          const data = (
            await apiRequest<PendingTopupDTO>("/v1/payments/topup/qris", {
              method: "POST",
              body: { amount: parsedAmount, provider: resolvedQrisProvider },
            })
          ).data;
          return { data, pillId };
        }
        if (!resolvedMethodId) {
          throw new Error("Pilih rekening tujuan terlebih dahulu.");
        }
        const data = (
          await apiRequest<PendingTopupDTO>("/v1/payments/topup/manual", {
            method: "POST",
            body: { amount: parsedAmount, methodId: resolvedMethodId },
          })
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      completeActionPill(
        res.pillId,
        activeChannel === "qris" ? "QRIS siap dipindai" : "Instruksi transfer siap",
      );
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
    },
  });

  const checkTopupMut = useMutation({
    mutationFn: async (target: PendingTopupDTO) => {
      const pillId = startActionPill("Memeriksa pembayaran...");
      try {
        const res = (
          await apiRequest<{ status: string; cooldownSecondsLeft: number }>(
            `/v1/payments/topup/${target.id}/check`,
            { method: "POST" },
          )
        ).data;
        return { res, target, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ res, target, pillId }) => {
      if (res.cooldownSecondsLeft > 0) {
        setCheckCooldown(res.cooldownSecondsLeft);
      }
      if (res.status === "paid") {
        completeActionPill(pillId, "Pembayaran terverifikasi", { silent: true });
        triggerPaidCelebration(
          target.amount,
          target.topupNumber,
          target.id,
          Boolean(target.qris && (target.qris.qrImageUrl || target.qris.payUrl)),
        );
      } else if (res.status === "expired") {
        failActionPill(pillId, "Tagihan QRIS kedaluwarsa");
        void pendingQ.refetch();
      } else {
        failActionPill(
          pillId,
          res.cooldownSecondsLeft > 0
            ? `Belum masuk, cek lagi dalam ${res.cooldownSecondsLeft} dtk`
            : "Pembayaran belum terdeteksi, coba sebentar lagi",
        );
      }
    },
  });

  const cancelTopupMut = useMutation({
    mutationFn: async (topupId: string) => {
      const pillId = startActionPill("Membatalkan tagihan...");
      try {
        await apiRequest(`/v1/payments/topup/${topupId}/cancel`, { method: "POST" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      completeActionPill(res.pillId, "Tagihan dibatalkan");
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
    },
  });

  const uploadProofMut = useMutation({
    mutationFn: async (topupId: string) => {
      if (!pickedProof) throw new Error("Pilih foto bukti transfer terlebih dahulu.");
      const cleanSender = senderName.trim();
      if (cleanSender.length < 2) throw new Error("Isi nama pengirim minimal 2 karakter.");

      const pillId = startActionPill("Mengunggah bukti transfer...");
      try {
        const prep = (
          await apiRequest<{
            bucket: string;
            path: string;
            token: string;
            signedUrl: string | null;
          }>(`/v1/payments/topup/${topupId}/proof/prepare`, {
            method: "POST",
            body: {
              mimeType: pickedProof.mimeType,
              sizeBytes: pickedProof.sizeBytes,
            },
          })
        ).data;

        const fileRes = await fetch(pickedProof.uri);
        const buffer = await fileRes.arrayBuffer();
        const { error: upErr } = await supabase.storage
          .from("payment-proofs")
          .uploadToSignedUrl(prep.path, prep.token, buffer, {
            contentType: pickedProof.mimeType,
          });
        if (upErr) throw new Error("Unggahan foto bukti gagal. Coba lagi.");

        await apiRequest(`/v1/payments/topup/${topupId}/proof/submit`, {
          method: "POST",
          body: { filePath: prep.path, senderName: cleanSender },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      setPickedProof(null);
      setSenderName("");
      completeActionPill(res.pillId, "Bukti transfer terkirim");
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  async function pickProofImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      appAlert("Izin galeri dibutuhkan", "Aktifkan akses galeri untuk memilih foto bukti transfer.");
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.78,
      exif: false,
      allowsMultipleSelection: false,
    });
    if (res.canceled || !res.assets[0]) return;

    const asset = res.assets[0];
    const mimeRaw = (asset.mimeType ?? "image/jpeg").toLowerCase();
    const mime = (ALLOWED_PROOF_MIMES.has(mimeRaw) ? mimeRaw : "image/jpeg") as
      | "image/jpeg"
      | "image/png"
      | "image/webp";
    const sizeBytes = asset.fileSize ?? 500_000;
    if (sizeBytes > 5 * 1024 * 1024) {
      appAlert("Ukuran terlalu besar", "Ukuran bukti transfer maksimal 5 MB.");
      return;
    }

    setPickedProof({
      uri: asset.uri,
      mimeType: mime,
      sizeBytes,
      fileName: asset.fileName ?? "bukti-transfer.jpg",
    });
  }

  const qrImageUrl = safeExternalHref(pending?.qris?.qrImageUrl ?? null);
  const amountValid = parsedAmount >= 10_000 && parsedAmount <= 1_000_000;
  const projectedBalance = currentBalance + (amountValid ? parsedAmount : 0);
  const countdownText = formatCountdownShort(pending?.expiresAt, nowMs);
  const currentStep = paidCelebration ? 3 : pending ? 2 : 1;

  return (
    <View
      style={
        embedded
          ? styles.embeddedShell
          : [
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]
      }
    >
      {/* Grabber */}
      {embedded ? null : (
        <View style={styles.handleWrap}>
          <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
        </View>
      )}

      {/* Header + 3-Step Indicator */}
      <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
        <View style={{ gap: 2 }}>
          <View style={styles.headerBrandRow}>
            <TerasMark size={17} color={colors.foreground} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              {currentStep === 3
                ? "Top Up Berhasil"
                : currentStep === 2
                  ? "Selesaikan Top Up"
                  : "Isi Saldo Ebrystore"}
            </Text>
          </View>
          <View style={styles.stepDotsRow}>
            {[
              { n: 1, label: "Nominal" },
              { n: 2, label: "Bayar" },
              { n: 3, label: "Selesai" },
            ].map((st, idx) => {
              const active = currentStep === st.n;
              const passed = currentStep > st.n;
              return (
                <React.Fragment key={st.n}>
                  <Text
                    style={[
                      styles.stepLabel,
                      {
                        color: active || passed ? colors.foreground : colors.mutedForeground,
                        fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                      },
                    ]}
                  >
                    {passed ? "✓ " : `${st.n}. `}
                    {st.label}
                  </Text>
                  {idx < 2 ? (
                    <Text style={{ color: colors.border, fontSize: 11 }}>·</Text>
                  ) : null}
                </React.Fragment>
              );
            })}
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup"
          onPress={onClose}
          style={[styles.closeBtn, { backgroundColor: colors.surface }]}
        >
          <X size={17} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scrollBody}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {paidCelebration ? (
          /* TAHAP 3: AFTER-PAYMENT LOADING -> ANIMATED CHECKMARK */
          <View style={styles.celebrationWrap}>
            {paidCelebration.phase === "verifying" ? (
              <>
                <View style={[styles.celebrationCircle, { backgroundColor: colors.surface }]}>
                  <ActivityIndicator size="large" color={colors.foreground} />
                </View>
                <Text style={[styles.celebrationTitle, { color: colors.foreground }]}>
                  Memverifikasi pembayaran...
                </Text>
                <Text style={[styles.celebrationSub, { color: colors.mutedForeground }]}>
                  Menambahkan saldo ke akun Ebrystore Anda.
                </Text>
              </>
            ) : (
              <>
                <Animated.View
                  style={[
                    styles.celebrationCircle,
                    {
                      backgroundColor: "#16A34A",
                      transform: [{ scale: checkScale }],
                    },
                  ]}
                >
                  <Check size={34} color="#FFFFFF" strokeWidth={3} />
                </Animated.View>
                <Text style={[styles.celebrationTitle, { color: colors.foreground }]}>
                  Saldo Berhasil Masuk
                </Text>
                <Text
                  style={[styles.celebrationAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                >
                  +{formatIDR(paidCelebration.amount)}
                </Text>
                <View
                  style={[
                    styles.receiptMiniCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.receiptMiniRow}>
                    <Text style={[styles.receiptMiniKey, { color: colors.mutedForeground }]}>
                      Nomor Referensi
                    </Text>
                    <Text
                      style={[
                        styles.receiptMiniVal,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {paidCelebration.topupNumber || "-"}
                    </Text>
                  </View>
                  <View style={styles.receiptMiniRow}>
                    <Text style={[styles.receiptMiniKey, { color: colors.mutedForeground }]}>
                      Saldo Ebrystore Sekarang
                    </Text>
                    <Text
                      style={[
                        styles.receiptMiniVal,
                        TYPOGRAPHY.tabular,
                        { color: colors.success },
                      ]}
                    >
                      {formatIDR(currentBalance)}
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => {
                    setPaidCelebration(null);
                    onClose();
                  }}
                  style={[styles.primaryCta, { backgroundColor: colors.primary, alignSelf: "stretch" }]}
                >
                  <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                    Selesai
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        ) : methodsQ.isPending || pendingQ.isPending ? (
          <ListRowSkeleton rows={3} />
        ) : pending ? (
          /* TAHAP 2: PEMBAYARAN AKTIF (QRIS / MANUAL) */
          <View style={styles.pendingWrap}>
            <View style={styles.pendingTopRow}>
              <Pressable
                onPress={async () => {
                  await Clipboard.setStringAsync(pending.topupNumber);
                  flashCheckPill("Nomor tagihan disalin", { loadingLabel: "Menyalin..." });
                }}
                style={[styles.refPill, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={[styles.refPillText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {pending.topupNumber}
                </Text>
                <Copy size={11} color={colors.mutedForeground} />
              </Pressable>

              {countdownText ? (
                <View
                  style={[
                    styles.countdownPill,
                    {
                      backgroundColor: colors.surface,
                      borderColor:
                        countdownText === "Waktu habis" ? colors.destructive : colors.border,
                    },
                  ]}
                >
                  <Clock
                    size={12}
                    color={
                      countdownText === "Waktu habis" ? colors.destructive : colors.foreground
                    }
                  />
                  <Text
                    style={[
                      styles.countdownText,
                      TYPOGRAPHY.tabular,
                      {
                        color:
                          countdownText === "Waktu habis" ? colors.destructive : colors.foreground,
                      },
                    ]}
                  >
                    {countdownText}
                  </Text>
                </View>
              ) : null}
            </View>

            {pending.qris && (qrImageUrl || pending.qris.payUrl) ? (
              <View style={styles.qrBlock}>
                {qrImageUrl || qrisPaidPhase !== "idle" ? (
                  <View style={styles.qrFrame}>
                    {qrImageUrl ? (
                      <Image
                        source={{ uri: qrImageUrl }}
                        style={[styles.qrImage, qrisPaidPhase !== "idle" && { opacity: 0 }]}
                        contentFit="contain"
                        cachePolicy="memory"
                      />
                    ) : null}
                    <QrisFrameStatusOverlay
                      phase={qrisPaidPhase}
                      confirmedTitle="Top-up Diterima"
                      confirmedSubtitle="Saldo berhasil masuk"
                    />
                  </View>
                ) : null}

                {/* Total scan persis + salin 1 ketuk */}
                <Pressable
                  onPress={async () => {
                    await Clipboard.setStringAsync(String(pending.qris?.total ?? pending.amount));
                    flashCheckPill("Nominal bayar disalin", { loadingLabel: "Menyalin..." });
                  }}
                  style={[
                    styles.amountCopyCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.amountCopyKicker, { color: colors.mutedForeground }]}>
                      Total bayar persis (ketuk untuk salin)
                    </Text>
                    <Text
                      style={[styles.amountCopyHero, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    >
                      {formatIDR(pending.qris.total)}
                    </Text>
                    <Text style={[styles.helperText, { color: colors.mutedForeground }]}>
                      Saldo masuk {formatIDR(pending.amount)}
                      {pending.qris.uniqueCode
                        ? ` · kode unik +${pending.qris.uniqueCode}`
                        : pending.qris.fee > 0
                          ? ` · biaya ${formatIDR(pending.qris.fee)}`
                          : ""}
                    </Text>
                  </View>
                  <View style={[styles.copyIconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Copy size={15} color={colors.foreground} />
                  </View>
                </Pressable>

                {/* Panduan 3 langkah ringkas */}
                <View
                  style={[
                    styles.guideBox,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.guideTitle, { color: colors.foreground }]}>
                    Cara bayar QRIS
                  </Text>
                  <Text style={[styles.guideStep, { color: colors.mutedForeground }]}>
                    1. Pindai atau screenshot QR di atas dari GoPay, DANA, OVO, atau m-Banking.
                  </Text>
                  <Text style={[styles.guideStep, { color: colors.mutedForeground }]}>
                    2. Bayar nominal persis agar sistem mengenali transaksi otomatis.
                  </Text>
                  <Text style={[styles.guideStep, { color: colors.mutedForeground }]}>
                    3. Saldo langsung bertambah dalam hitungan detik, atau ketuk Cek Status di bawah.
                  </Text>
                </View>

                <Pressable
                  disabled={checkCooldown > 0 || checkTopupMut.isPending}
                  onPress={() => checkTopupMut.mutate(pending)}
                  style={[
                    styles.primaryCta,
                    {
                      backgroundColor: colors.primary,
                      alignSelf: "stretch",
                      opacity: checkCooldown > 0 || checkTopupMut.isPending ? 0.5 : 1,
                    },
                  ]}
                >
                  {checkTopupMut.isPending ? (
                    <ActivityIndicator size="small" color={colors.primaryForeground} />
                  ) : (
                    <>
                      <RefreshCw size={15} color={colors.primaryForeground} />
                      <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                        {checkCooldown > 0
                          ? `Cek lagi dalam ${checkCooldown} dtk`
                          : "Saya Sudah Bayar · Cek Status"}
                      </Text>
                    </>
                  )}
                </Pressable>

                {pending.qris.payUrl ? (
                  <Pressable
                    onPress={() => {
                      const safe = safeExternalHref(pending.qris?.payUrl ?? null);
                      if (safe) void Linking.openURL(safe);
                    }}
                    style={[
                      styles.secondaryCta,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <ExternalLink size={14} color={colors.foreground} />
                    <Text style={[styles.secondaryCtaText, { color: colors.foreground }]}>
                      Buka Halaman QRIS di Browser
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  disabled={cancelTopupMut.isPending}
                  onPress={() =>
                    appAlert(
                      "Batalkan permintaan top-up?",
                      "Jangan batalkan jika Anda sudah menyelesaikan pembayaran QRIS.",
                      [
                        { text: "Kembali", style: "cancel" },
                        {
                          text: "Batalkan",
                          style: "destructive",
                          onPress: () => cancelTopupMut.mutate(pending.id),
                        },
                      ],
                    )
                  }
                  style={{ paddingVertical: 6 }}
                >
                  <Text style={[styles.cancelLink, { color: colors.mutedForeground }]}>
                    {cancelTopupMut.isPending ? "Membatalkan..." : "Batalkan & ubah nominal"}
                  </Text>
                </Pressable>
              </View>
            ) : pending.method ? (
              <View style={{ gap: 14 }}>
                <View style={styles.manualAmountHeader}>
                  <Text style={[styles.amountCopyKicker, { color: colors.mutedForeground }]}>
                    Nominal transfer
                  </Text>
                  <Text
                    style={[styles.pendingHeroAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  >
                    {formatIDR(pending.amount)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.bankBox,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.bankTitle, { color: colors.mutedForeground }]}>
                    {pending.method.name}
                  </Text>
                  <View style={styles.accountRow}>
                    <Text
                      selectable
                      style={[styles.accountNumber, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    >
                      {pending.method.accountNumber}
                    </Text>
                    <Pressable
                      onPress={async () => {
                        await Clipboard.setStringAsync(pending.method?.accountNumber ?? "");
                        flashCheckPill("Nomor rekening disalin", { loadingLabel: "Menyalin..." });
                      }}
                      style={[
                        styles.copyPill,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <Copy size={13} color={colors.foreground} />
                      <Text style={[styles.copyPillText, { color: colors.foreground }]}>Salin</Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.helperText, { color: colors.mutedForeground }]}>
                    a.n. {pending.method.accountName}
                  </Text>
                  {pending.method.instructions ? (
                    <Text style={[styles.helperText, { color: colors.mutedForeground, marginTop: 2 }]}>
                      {pending.method.instructions}
                    </Text>
                  ) : null}
                </View>

                {pending.proofSubmitted ? (
                  <View
                    style={[
                      styles.submittedBanner,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <CheckCircle2 size={18} color={colors.success} />
                    <Text style={[styles.submittedText, { color: colors.foreground }]}>
                      Bukti transfer sedang diverifikasi. Saldo akan masuk otomatis setelah disetujui.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <TextInput
                      value={senderName}
                      onChangeText={setSenderName}
                      placeholder="Nama pemilik rekening pengirim"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() => void pickProofImage()}
                      style={[
                        styles.pickBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {pickedProof ? (
                        <Image source={{ uri: pickedProof.uri }} style={styles.proofPreview} contentFit="cover" cachePolicy="memory" />
                      ) : (
                        <ImagePlus size={20} color={colors.mutedForeground} />
                      )}
                      <Text style={[styles.pickText, { color: colors.foreground }]} numberOfLines={1}>
                        {pickedProof ? pickedProof.fileName : "Pilih foto bukti transfer (maks. 5 MB)"}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={!pickedProof || senderName.trim().length < 2 || uploadProofMut.isPending}
                      onPress={() => uploadProofMut.mutate(pending.id)}
                      style={[
                        styles.primaryCta,
                        {
                          backgroundColor: colors.primary,
                          opacity:
                            !pickedProof || senderName.trim().length < 2 || uploadProofMut.isPending
                              ? 0.4
                              : 1,
                        },
                      ]}
                    >
                      {uploadProofMut.isPending ? (
                        <ActivityIndicator size="small" color={colors.primaryForeground} />
                      ) : (
                        <>
                          <Upload size={15} color={colors.primaryForeground} />
                          <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                            Kirim Bukti Transfer
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}

                <Pressable
                  disabled={cancelTopupMut.isPending}
                  onPress={() =>
                    appAlert(
                      "Batalkan permintaan top-up?",
                      "Jangan batalkan jika Anda sudah melakukan transfer.",
                      [
                        { text: "Kembali", style: "cancel" },
                        {
                          text: "Batalkan",
                          style: "destructive",
                          onPress: () => cancelTopupMut.mutate(pending.id),
                        },
                      ],
                    )
                  }
                  style={{ paddingVertical: 6 }}
                >
                  <Text style={[styles.cancelLink, { color: colors.mutedForeground }]}>
                    Batalkan & ubah nominal
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : (
          /* TAHAP 1: PILIH NOMINAL & METODE PEMBAYARAN */
          <>
            {/* Pratinjau Saldo Sekarang -> Saldo Setelah Top Up */}
            <View
              style={[
                styles.balancePreviewCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.balancePreviewCol}>
                <View style={styles.balanceLabelRow}>
                  <Wallet size={12.5} color={colors.mutedForeground} />
                  <Text style={[styles.balanceKicker, { color: colors.mutedForeground }]}>
                    Saldo saat ini
                  </Text>
                </View>
                <Text
                  style={[styles.balanceValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                >
                  {formatIDR(currentBalance)}
                </Text>
              </View>
              <ArrowRight size={15} color={colors.mutedForeground} />
              <View style={[styles.balancePreviewCol, { alignItems: "flex-end" }]}>
                <Text style={[styles.balanceKicker, { color: colors.mutedForeground }]}>
                  Setelah top up
                </Text>
                <Text
                  style={[
                    styles.balanceValue,
                    TYPOGRAPHY.tabular,
                    { color: amountValid ? colors.success : colors.mutedForeground },
                  ]}
                >
                  {formatIDR(projectedBalance)}
                </Text>
              </View>
            </View>

            {/* Input Nominal Hero */}
            <View style={styles.amountBlock}>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
                Mau isi saldo berapa?
              </Text>
              <View
                style={[
                  styles.amountInputWrap,
                  {
                    backgroundColor: colors.surface,
                    borderColor: amountValid ? colors.foreground : colors.border,
                  },
                ]}
              >
                <Text style={[styles.heroCurrency, { color: colors.mutedForeground }]}>Rp</Text>
                <TextInput
                  value={formatGroupedDigits(amountInput)}
                  onChangeText={(txt) => setAmountInput(txt.replace(/[^0-9]/g, "").slice(0, 7))}
                  keyboardType="number-pad"
                  placeholder="50.000"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.heroAmountInput, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                />
                {amountInput ? (
                  <Pressable
                    accessibilityLabel="Hapus nominal"
                    onPress={() => setAmountInput("")}
                    style={{ padding: 6 }}
                  >
                    <X size={15} color={colors.mutedForeground} />
                  </Pressable>
                ) : null}
              </View>
              <Text
                style={[
                  styles.helperText,
                  {
                    color:
                      amountInput.length > 0 && !amountValid
                        ? colors.destructive
                        : colors.mutedForeground,
                  },
                ]}
              >
                Minimal Rp 10.000 · Maksimal Rp 1.000.000
              </Text>

              {/* Preset Nominal Grid 2x3 */}
              <View style={styles.presetGrid}>
                {PRESET_AMOUNTS.map((item) => {
                  const selected = parsedAmount === item.value;
                  return (
                    <Pressable
                      key={item.value}
                      onPress={() => {
                        hapticTick();
                        setAmountInput(String(item.value));
                      }}
                      style={[
                        styles.presetCell,
                        {
                          backgroundColor: selected ? colors.primary : colors.surface,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetCellText,
                          TYPOGRAPHY.tabular,
                          { color: selected ? colors.primaryForeground : colors.foreground },
                        ]}
                      >
                        {item.label}
                      </Text>
                      {item.popular && !selected ? (
                        <Text style={[styles.popularTag, { color: colors.mutedForeground }]}>
                          Populer
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Pilih Metode Pembayaran (Radio Cards yang Jelas) */}
            <View style={styles.methodSection}>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
                Pilih metode pembayaran
              </Text>

              {qrisAvailable ? (
                <Pressable
                  onPress={() => {
                    setChannel("qris");
                  }}
                  style={[
                    styles.radioCard,
                    {
                      backgroundColor: activeChannel === "qris" ? colors.surface : colors.card,
                      borderColor: activeChannel === "qris" ? colors.foreground : colors.border,
                    },
                  ]}
                >
                  <View style={styles.radioTopRow}>
                    <View
                      style={[
                        styles.radioIconWrap,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <QrCode size={18} color={colors.foreground} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.radioTitleRow}>
                        <Text style={[styles.radioTitle, { color: colors.foreground }]}>
                          QRIS Instan
                        </Text>
                        <View
                          style={[
                            styles.fastPill,
                            { backgroundColor: colors.primary },
                          ]}
                        >
                          <Text style={[styles.fastPillText, { color: colors.primaryForeground }]}>
                            Otomatis
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.radioSub, { color: colors.mutedForeground }]}>
                        GoPay, DANA, OVO, ShopeePay & semua m-Banking · masuk 1-5 detik
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.radioDotOuter,
                        {
                          borderColor:
                            activeChannel === "qris" ? colors.foreground : colors.border,
                        },
                      ]}
                    >
                      {activeChannel === "qris" ? (
                        <View style={[styles.radioDotInner, { backgroundColor: colors.foreground }]} />
                      ) : null}
                    </View>
                  </View>

                  {activeChannel === "qris" && qrisProviders.length > 1 ? (
                    <View style={[styles.subProviderRow, { borderTopColor: colors.border }]}>
                      {qrisProviders.map((prov) => {
                        const selected = resolvedQrisProvider === prov.key;
                        return (
                          <Pressable
                            key={prov.key}
                            onPress={() => {
                              setQrisProvider(prov.key);
                            }}
                            style={[
                              styles.subProviderPill,
                              {
                                backgroundColor: selected ? colors.primary : colors.card,
                                borderColor: selected ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.subProviderText,
                                { color: selected ? colors.primaryForeground : colors.foreground },
                              ]}
                              numberOfLines={1}
                            >
                              {prov.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </Pressable>
              ) : null}

              {manualMethods.length > 0 ? (
                <Pressable
                  onPress={() => {
                    setChannel("manual");
                  }}
                  style={[
                    styles.radioCard,
                    {
                      backgroundColor: activeChannel === "manual" ? colors.surface : colors.card,
                      borderColor: activeChannel === "manual" ? colors.foreground : colors.border,
                    },
                  ]}
                >
                  <View style={styles.radioTopRow}>
                    <View
                      style={[
                        styles.radioIconWrap,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <Building2 size={18} color={colors.foreground} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.radioTitle, { color: colors.foreground }]}>
                        Transfer Manual
                      </Text>
                      <Text style={[styles.radioSub, { color: colors.mutedForeground }]}>
                        Transfer rekening tujuan lalu unggah bukti · verifikasi admin
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.radioDotOuter,
                        {
                          borderColor:
                            activeChannel === "manual" ? colors.foreground : colors.border,
                        },
                      ]}
                    >
                      {activeChannel === "manual" ? (
                        <View
                          style={[styles.radioDotInner, { backgroundColor: colors.foreground }]}
                        />
                      ) : null}
                    </View>
                  </View>

                  {activeChannel === "manual" ? (
                    <View style={[styles.manualListWrap, { borderTopColor: colors.border }]}>
                      {manualMethods.map((m) => {
                        const active = resolvedMethodId === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            onPress={() => {
                              setSelectedMethodId(m.id);
                            }}
                            style={[
                              styles.manualOptionRow,
                              {
                                backgroundColor: active ? colors.card : "transparent",
                                borderColor: active ? colors.foreground : colors.border,
                              },
                            ]}
                          >
                            <View style={{ flex: 1, gap: 1 }}>
                              <Text style={[styles.methodName, { color: colors.foreground }]}>
                                {m.name}
                              </Text>
                              <Text style={[styles.helperText, { color: colors.mutedForeground }]}>
                                {m.accountNumber} · a.n. {m.accountName}
                              </Text>
                            </View>
                            {active ? <Check size={16} color={colors.foreground} /> : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </Pressable>
              ) : null}

              <View style={styles.trustLine}>
                <ShieldCheck size={13.5} color={colors.mutedForeground} />
                <Text style={[styles.trustLineText, { color: colors.mutedForeground }]}>
                  Saldo Ebrystore bebas masa berlaku dan tercatat otomatis di riwayat dompet.
                </Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* Sticky Footer CTA (Tahap 1) */}
      {!paidCelebration && !pending && !methodsQ.isPending && !pendingQ.isPending ? (
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.footerSummaryRow}>
            <Text style={[styles.footerLabel, { color: colors.mutedForeground }]}>
              Total isi saldo
            </Text>
            <Text style={[styles.footerAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {amountValid ? formatIDR(parsedAmount) : "Rp 0"}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={!amountValid || createTopupMut.isPending}
            onPress={() => createTopupMut.mutate()}
            style={({ pressed }) => [
              styles.primaryCta,
              {
                backgroundColor: colors.primary,
                opacity: !amountValid || createTopupMut.isPending ? 0.35 : pressed ? 0.88 : 1,
              },
            ]}
          >
            {createTopupMut.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                {activeChannel === "qris"
                  ? `Buat QRIS · ${amountValid ? formatIDR(parsedAmount) : "Pilih nominal"}`
                  : `Lanjut Transfer · ${amountValid ? formatIDR(parsedAmount) : "Pilih nominal"}`}
              </Text>
            )}
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.56)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "92%",
    overflow: "hidden",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 4,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 99,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingTop: 6,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
  },
  stepDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  stepLabel: {
    fontSize: 11.5,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollBody: {
    flexGrow: 0,
    flexShrink: 1,
  },
  embeddedShell: {
    flexShrink: 1,
    overflow: "hidden",
  },
  content: {
    padding: SPACING.block,
    gap: 18,
    paddingBottom: 24,
  },
  balancePreviewCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  balancePreviewCol: {
    gap: 2,
  },
  balanceLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  balanceKicker: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  balanceValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
  },
  amountBlock: {
    gap: 10,
  },
  sectionLabel: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
    letterSpacing: -0.2,
  },
  amountInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1.2,
    paddingHorizontal: 14,
    minHeight: 58,
    gap: 6,
  },
  heroCurrency: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
  },
  heroAmountInput: {
    flex: 1,
    fontFamily: FONTS.displayBold,
    fontSize: 28,
    letterSpacing: -0.8,
    paddingVertical: 6,
  },
  presetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  presetCell: {
    width: "31%",
    flexGrow: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 1,
  },
  presetCellText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  popularTag: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 9.5,
  },
  methodSection: {
    gap: 10,
  },
  radioCard: {
    borderRadius: 16,
    borderWidth: 1.2,
    padding: 13,
    gap: 12,
  },
  radioTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  radioIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  radioTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  radioTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  radioSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16.5,
  },
  fastPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  fastPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  radioDotOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.6,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDotInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  subProviderRow: {
    flexDirection: "row",
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  subProviderPill: {
    flex: 1,
    minHeight: 34,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  subProviderText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  manualListWrap: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  manualOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  methodName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  trustLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 2,
  },
  trustLineText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  helperText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  pendingWrap: {
    gap: 14,
  },
  pendingTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  refPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  refPillText: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
  },
  countdownPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  countdownText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  qrBlock: {
    alignItems: "center",
    gap: 12,
  },
  qrFrame: {
    width: 224,
    height: 224,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  qrImage: {
    width: "100%",
    height: "100%",
  },
  amountCopyCard: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
  },
  amountCopyKicker: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  amountCopyHero: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    letterSpacing: -0.5,
  },
  copyIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  guideBox: {
    alignSelf: "stretch",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 5,
  },
  guideTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    marginBottom: 2,
  },
  guideStep: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  manualAmountHeader: {
    alignItems: "center",
    gap: 2,
  },
  pendingHeroAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 30,
    letterSpacing: -0.9,
  },
  bankBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 4,
  },
  bankTitle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginVertical: 4,
  },
  accountNumber: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: 0.4,
  },
  copyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copyPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  submittedBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
  },
  submittedText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 19,
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  pickBox: {
    minHeight: 68,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  proofPreview: {
    width: 46,
    height: 46,
    borderRadius: 10,
  },
  pickText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  footer: {
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  footerSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  footerLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  footerAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
  },
  primaryCta: {
    minHeight: 50,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  primaryCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  secondaryCta: {
    alignSelf: "stretch",
    minHeight: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 16,
  },
  secondaryCtaText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  cancelLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    textAlign: "center",
  },
  celebrationWrap: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 12,
  },
  celebrationCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  celebrationTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.4,
  },
  celebrationSub: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    textAlign: "center",
  },
  celebrationAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 32,
    letterSpacing: -1,
  },
  receiptMiniCard: {
    alignSelf: "stretch",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
    marginVertical: 6,
  },
  receiptMiniRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  receiptMiniKey: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  receiptMiniVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
});
