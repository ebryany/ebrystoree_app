import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
import * as Haptics from "expo-haptics";
import { create } from "zustand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  ImagePlus,
  QrCode,
  RefreshCw,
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
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { CardSkeleton } from "./States";
import { appAlert, showToast } from "./FeedbackHost";

const PRESET_AMOUNTS = [
  { value: 25_000, short: "25rb" },
  { value: 50_000, short: "50rb" },
  { value: 100_000, short: "100rb" },
  { value: 250_000, short: "250rb" },
  { value: 500_000, short: "500rb" },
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
      message: "Masuk ke akun Ebrystore terlebih dahulu untuk mengisi saldo.",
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

/**
 * Host global Bottom Sheet Top-Up Saldo bergaya Meta Threads / native payment sheet.
 */
export function TopupBottomSheetHost() {
  const visible = useTopupSheetStore((s) => s.visible);
  const close = useTopupSheetStore((s) => s.close);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.overlay}
      >
        <Pressable
          accessibilityLabel="Tutup jendela top up saldo"
          onPress={close}
          style={styles.backdrop}
        />
        {visible ? <TopupBottomSheetBody onClose={close} /> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Full Redesign Konten Bottom Sheet Top-Up Saldo bergaya Meta Threads:
 * - Grabber bar + header ber-logo Teras + pil saldo saat ini
 * - Input nominal hero besar di tengah (`Rp 50.000`) + preset pil snap monokrom
 * - Segmented pill track (`QRIS Instan | Transfer Manual`) + CTA pill penuh di bawah.
 */
export function TopupBottomSheetBody({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const currentBalance = useSessionStore((s) => s.bootstrap?.wallet.creditBalance ?? 0);

  const [amountInput, setAmountInput] = useState("50000");
  const [channel, setChannel] = useState<"qris" | "manual">("qris");
  const [qrisProvider, setQrisProvider] = useState<"digitalpedia" | "sennpayy">("digitalpedia");
  const [checkCooldown, setCheckCooldown] = useState(0);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [senderName, setSenderName] = useState("");
  const [pickedProof, setPickedProof] = useState<{
    uri: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    sizeBytes: number;
    fileName: string;
  } | null>(null);

  const methodsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await apiRequest<PaymentMethodsPayload>("/v1/payments/methods")).data,
  });

  const pendingQ = useQuery({
    queryKey: ["pending-topup"],
    queryFn: async () =>
      (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const methods = methodsQ.data;
  const manualMethods = methods?.manualTopupMethods ?? [];
  const qrisProviders = useMemo(() => {
    const list: Array<{ key: "digitalpedia" | "sennpayy"; label: string }> = [];
    if (methods?.digitalpediaTopup) list.push({ key: "digitalpedia", label: "QRIS DigitalPedia" });
    if (methods?.sennpayyTopup) list.push({ key: "sennpayy", label: "QRIS SennPayy" });
    return list;
  }, [methods?.digitalpediaTopup, methods?.sennpayyTopup]);
  const qrisAvailable = qrisProviders.length > 0;
  const activeChannel = qrisAvailable ? channel : "manual";
  const resolvedQrisProvider =
    qrisProviders.find((p) => p.key === qrisProvider)?.key ?? qrisProviders[0]?.key ?? "digitalpedia";
  const resolvedMethodId = selectedMethodId || manualMethods[0]?.id || "";

  useEffect(() => {
    if (checkCooldown <= 0) return;
    const t = setInterval(() => {
      setCheckCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [checkCooldown]);

  const pendingId = pendingQ.data?.id ?? null;
  useEffect(() => {
    if (!pendingId) return;
    const ch = supabase
      .channel(`mobile-topup-${pendingId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "credit_topups", filter: `id=eq.${pendingId}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
          void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [pendingId, queryClient]);

  const parsedAmount = useMemo(() => {
    const digits = amountInput.replace(/[^0-9]/g, "");
    return Number.parseInt(digits || "0", 10) || 0;
  }, [amountInput]);

  const createTopupMut = useMutation({
    mutationFn: async () => {
      if (parsedAmount < 10_000 || parsedAmount > 1_000_000) {
        throw new Error("Nominal isi saldo harus antara Rp 10.000 hingga Rp 1.000.000.");
      }
      if (activeChannel === "qris") {
        return (
          await apiRequest<PendingTopupDTO>("/v1/payments/topup/qris", {
            method: "POST",
            body: { amount: parsedAmount, provider: resolvedQrisProvider },
          })
        ).data;
      }
      if (!resolvedMethodId) {
        throw new Error("Pilih metode rekening tujuan terlebih dahulu.");
      }
      return (
        await apiRequest<PendingTopupDTO>("/v1/payments/topup/manual", {
          method: "POST",
          body: { amount: parsedAmount, methodId: resolvedMethodId },
        })
      ).data;
    },
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
    },
    onError: (err) => appAlert("Isi saldo gagal", toSafeUiErrorMessage(err)),
  });

  const checkTopupMut = useMutation({
    mutationFn: (topupId: string) =>
      apiRequest<{ status: string; cooldownSecondsLeft: number }>(
        `/v1/payments/topup/${topupId}/check`,
        { method: "POST" },
      ),
    onSuccess: (res) => {
      if (res.data.cooldownSecondsLeft > 0) {
        setCheckCooldown(res.data.cooldownSecondsLeft);
      }
      if (res.data.status === "paid") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showToast({
          title: "Saldo berhasil masuk",
          message: "Pembayaran QRIS terverifikasi dan saldo MyPay sudah bertambah.",
          kind: "success",
        });
        void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      } else if (res.data.status === "expired") {
        showToast({
          title: "Tagihan QRIS kedaluwarsa",
          message: "Batalkan tagihan ini lalu buat permintaan top-up baru.",
          kind: "info",
        });
        void pendingQ.refetch();
      } else {
        showToast({
          title: "Belum terdeteksi",
          message:
            res.data.cooldownSecondsLeft > 0
              ? `Coba cek kembali dalam ${res.data.cooldownSecondsLeft} detik.`
              : "Scan QRIS terlebih dahulu lalu periksa kembali sebentar lagi.",
          kind: "info",
        });
      }
    },
    onError: (err) => appAlert("Cek status top-up gagal", toSafeUiErrorMessage(err)),
  });

  const cancelTopupMut = useMutation({
    mutationFn: (topupId: string) =>
      apiRequest(`/v1/payments/topup/${topupId}/cancel`, { method: "POST" }),
    onSuccess: () => {
      void Haptics.selectionAsync();
      showToast({ title: "Permintaan top-up dibatalkan", kind: "info" });
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
    },
    onError: (err) => appAlert("Pembatalan gagal", toSafeUiErrorMessage(err)),
  });

  const uploadProofMut = useMutation({
    mutationFn: async (topupId: string) => {
      if (!pickedProof) throw new Error("Pilih foto bukti transfer terlebih dahulu.");
      const cleanSender = senderName.trim();
      if (cleanSender.length < 2) throw new Error("Isi nama pengirim minimal 2 karakter.");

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
    },
    onSuccess: () => {
      setPickedProof(null);
      setSenderName("");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast({
        title: "Bukti transfer terkirim",
        message: "Saldo otomatis bertambah setelah diverifikasi.",
        kind: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (err) => appAlert("Gagal mengirim bukti", toSafeUiErrorMessage(err)),
  });

  async function pickProofImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      appAlert("Izin galeri dibutuhkan", "Aktifkan akses galeri untuk memilih foto bukti transfer.");
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.85,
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

  const pending = pendingQ.data;
  const qrImageUrl = safeExternalHref(pending?.qris?.qrImageUrl ?? null);
  const amountValid = parsedAmount >= 10_000 && parsedAmount <= 1_000_000;

  return (
    <View
      style={[
        styles.sheet,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Grabber Handle */}
      <View style={styles.handleWrap}>
        <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
      </View>

      {/* Header Bersih ala Threads Payment Sheet */}
      <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
        <View style={styles.headerBrandRow}>
          <TerasMark size={18} color={colors.foreground} />
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>Top Up Saldo</Text>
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
        {methodsQ.isPending || pendingQ.isPending ? (
          <CardSkeleton rows={2} />
        ) : pending ? (
          <View style={styles.pendingWrap}>
            <View style={styles.pendingTopCenter}>
              <View style={[styles.refPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.refPillText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {pending.topupNumber}
                </Text>
              </View>
              <Text style={[styles.pendingHeroAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {formatIDR(pending.amount)}
              </Text>
              {pending.expiresAt ? (
                <Text style={[styles.helperCenter, { color: colors.mutedForeground }]}>
                  Berlaku hingga {new Date(pending.expiresAt).toLocaleString("id-ID")}
                </Text>
              ) : null}
            </View>

            {pending.qris && (qrImageUrl || pending.qris.payUrl) ? (
              <View style={styles.qrBlock}>
                {qrImageUrl ? (
                  <View style={styles.qrFrame}>
                    <Image source={{ uri: qrImageUrl }} style={styles.qrImage} contentFit="contain" />
                  </View>
                ) : null}
                <Pressable
                  onPress={async () => {
                    await Clipboard.setStringAsync(String(pending.qris?.total ?? pending.amount));
                    void Haptics.selectionAsync();
                    showToast({ title: "Nominal total scan disalin", kind: "success" });
                  }}
                  style={[
                    styles.bankBox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      alignSelf: "stretch",
                      alignItems: "center",
                    },
                  ]}
                >
                  <Text style={[styles.qrTotalText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    Total scan {formatIDR(pending.qris.total)}
                    {pending.qris.uniqueCode
                      ? ` · kode unik +${pending.qris.uniqueCode}`
                      : pending.qris.fee > 0
                        ? ` · biaya ${formatIDR(pending.qris.fee)}`
                        : ""}
                  </Text>
                  <Text style={[styles.helperCenter, { color: colors.mutedForeground }]}>
                    Ketuk untuk menyalin nominal persis ·{" "}
                    {pending.provider === "sennpayy" ? "QRIS SennPayy" : "QRIS DigitalPedia"}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={checkCooldown > 0 || checkTopupMut.isPending}
                  onPress={() => checkTopupMut.mutate(pending.id)}
                  style={[
                    styles.primaryCta,
                    {
                      backgroundColor: colors.primary,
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
                          : "Cek Status Pembayaran"}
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
                      styles.copyPill,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        minHeight: 42,
                        alignSelf: "stretch",
                        justifyContent: "center",
                      },
                    ]}
                  >
                    <ExternalLink size={14} color={colors.foreground} />
                    <Text style={[styles.copyPillText, { color: colors.foreground }]}>
                      Buka Halaman Bayar
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  disabled={cancelTopupMut.isPending}
                  onPress={() =>
                    appAlert(
                      "Batalkan permintaan top-up?",
                      "Jangan batalkan jika Anda sudah melakukan pembayaran QRIS.",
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
                  style={{ paddingVertical: 8 }}
                >
                  <Text style={[styles.helperCenter, { color: colors.mutedForeground }]}>
                    {cancelTopupMut.isPending ? "Membatalkan..." : "Batalkan & ubah nominal"}
                  </Text>
                </Pressable>
              </View>
            ) : pending.method ? (
              <View style={{ gap: 14 }}>
                <View style={[styles.bankBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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
                        void Haptics.selectionAsync();
                        showToast({ title: "Nomor rekening disalin", kind: "success" });
                      }}
                      style={[styles.copyPill, { backgroundColor: colors.card, borderColor: colors.border }]}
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
                      style={[styles.pickBox, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      {pickedProof ? (
                        <Image source={{ uri: pickedProof.uri }} style={styles.proofPreview} contentFit="cover" />
                      ) : (
                        <ImagePlus size={20} color={colors.mutedForeground} />
                      )}
                      <Text style={[styles.pickText, { color: colors.foreground }]}>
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
                            Kirim bukti transfer
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}
              </View>
            ) : null}
          </View>
        ) : (
          <>
            {/* Hero Centered Amount Display ala Apple Pay / Native Payment Sheet */}
            <View style={styles.heroAmountSection}>
              <View style={[styles.currentBalancePill, { backgroundColor: colors.surface }]}>
                <Wallet size={12.5} color={colors.mutedForeground} />
                <Text
                  style={[
                    styles.currentBalanceText,
                    TYPOGRAPHY.tabular,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Saldo saat ini {formatIDR(currentBalance)}
                </Text>
              </View>

              <View style={[styles.heroInputRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.heroCurrency, { color: colors.mutedForeground }]}>Rp</Text>
                <TextInput
                  value={formatGroupedDigits(amountInput)}
                  onChangeText={(txt) => setAmountInput(txt.replace(/[^0-9]/g, "").slice(0, 7))}
                  keyboardType="number-pad"
                  placeholder="50.000"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.heroAmountInput, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                />
              </View>

              <Text style={[styles.helperCenter, { color: colors.mutedForeground }]}>
                Minimal Rp 10.000 · Maksimal Rp 1.000.000
              </Text>

              {/* Preset Nominal Pil Snap Monokrom */}
              <View style={styles.presetRow}>
                {PRESET_AMOUNTS.map((item) => {
                  const selected = parsedAmount === item.value;
                  return (
                    <Pressable
                      key={item.value}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setAmountInput(String(item.value));
                      }}
                      style={[
                        styles.presetPill,
                        {
                          backgroundColor: selected ? colors.primary : colors.surface,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetPillText,
                          TYPOGRAPHY.tabular,
                          { color: selected ? colors.primaryForeground : colors.foreground },
                        ]}
                      >
                        {item.short}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Segmented Pill Track Metode Pembayaran */}
            <View style={styles.methodSection}>
              <View style={[styles.segmentTrack, { backgroundColor: colors.surface }]}>
                {qrisAvailable ? (
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setChannel("qris");
                    }}
                    style={[
                      styles.segmentBtn,
                      activeChannel === "qris" && { backgroundColor: colors.primary },
                    ]}
                  >
                    <QrCode
                      size={15}
                      color={
                        activeChannel === "qris" ? colors.primaryForeground : colors.mutedForeground
                      }
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        {
                          color:
                            activeChannel === "qris"
                              ? colors.primaryForeground
                              : colors.mutedForeground,
                        },
                      ]}
                    >
                      QRIS Instan
                    </Text>
                  </Pressable>
                ) : null}

                {manualMethods.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setChannel("manual");
                    }}
                    style={[
                      styles.segmentBtn,
                      activeChannel === "manual" && { backgroundColor: colors.primary },
                    ]}
                  >
                    <Building2
                      size={15}
                      color={
                        activeChannel === "manual" ? colors.primaryForeground : colors.mutedForeground
                      }
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        {
                          color:
                            activeChannel === "manual"
                              ? colors.primaryForeground
                              : colors.mutedForeground,
                        },
                      ]}
                    >
                      Transfer Manual
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {activeChannel === "manual" ? (
                <View style={{ gap: 8 }}>
                  {manualMethods.map((m) => {
                    const active = resolvedMethodId === m.id;
                    return (
                      <Pressable
                        key={m.id}
                        onPress={() => setSelectedMethodId(m.id)}
                        style={[
                          styles.methodRow,
                          {
                            backgroundColor: active ? colors.surfaceSelected : colors.surface,
                            borderColor: active ? colors.foreground : colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.methodName, { color: colors.foreground }]}>
                          {m.name}
                        </Text>
                        <Text style={[styles.helperText, { color: colors.mutedForeground }]}>
                          {m.accountNumber} · a.n. {m.accountName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {qrisProviders.length > 1 ? (
                    <View style={styles.presetRow}>
                      {qrisProviders.map((prov) => {
                        const selected = resolvedQrisProvider === prov.key;
                        return (
                          <Pressable
                            key={prov.key}
                            onPress={() => {
                              void Haptics.selectionAsync();
                              setQrisProvider(prov.key);
                            }}
                            style={[
                              styles.presetPill,
                              {
                                flex: 1,
                                alignItems: "center",
                                backgroundColor: selected ? colors.primary : colors.surface,
                                borderColor: selected ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetPillText,
                                { color: selected ? colors.primaryForeground : colors.foreground },
                              ]}
                            >
                              {prov.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                  <Text style={[styles.helperCenter, { color: colors.mutedForeground }]}>
                    QRIS terbit instan, saldo otomatis masuk begitu pembayaran terkonfirmasi.
                  </Text>
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Footer CTA Pill Penuh */}
      {!pending && !methodsQ.isPending && !pendingQ.isPending ? (
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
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
              <Text
                style={[styles.primaryCtaText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}
              >
                {activeChannel === "qris"
                  ? `Lanjut QRIS · ${formatIDR(parsedAmount)}`
                  : `Lanjut Transfer · ${formatIDR(parsedAmount)}`}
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
    backgroundColor: "rgba(0, 0, 0, 0.62)",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "88%",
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
    borderRadius: RADIUS.full,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollBody: {
    maxHeight: 470,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 22,
  },
  heroAmountSection: {
    alignItems: "center",
    gap: 12,
  },
  currentBalancePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  currentBalanceText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  heroInputRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "center",
    gap: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minWidth: 210,
  },
  heroCurrency: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
  },
  heroAmountInput: {
    fontFamily: FONTS.displayExtra,
    fontSize: 34,
    letterSpacing: -1,
    textAlign: "center",
    minWidth: 130,
  },
  helperCenter: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 17,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  presetPill: {
    height: 36,
    paddingHorizontal: 15,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  methodSection: {
    gap: 12,
  },
  segmentTrack: {
    flexDirection: "row",
    padding: 4,
    borderRadius: RADIUS.full,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmentText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  methodRow: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 2,
  },
  methodName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  helperText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  pendingWrap: {
    gap: 16,
  },
  pendingTopCenter: {
    alignItems: "center",
    gap: 6,
  },
  refPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  refPillText: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11.5,
  },
  pendingHeroAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 28,
    letterSpacing: -0.7,
  },
  qrBlock: {
    alignItems: "center",
    gap: 12,
  },
  qrFrame: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 18,
  },
  qrImage: {
    width: 204,
    height: 204,
  },
  qrTotalText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    textAlign: "center",
  },
  bankBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 14,
    gap: 5,
  },
  bankTitle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  accountNumber: {
    fontFamily: FONTS.monoSemi,
    fontSize: 18,
  },
  copyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  copyPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  submittedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  submittedText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18,
  },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14.5,
  },
  pickBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pickText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  proofPreview: {
    width: "100%",
    height: 140,
    borderRadius: 10,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primaryCta: {
    width: "100%",
    minHeight: 48,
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
});
