import React, { useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  Copy,
  ImagePlus,
  QrCode,
  RefreshCw,
  Upload,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  toSafeUiErrorMessage,
  type PendingTopupDTO,
  type TopupMethodDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { Button } from "../../components/Button";
import { CardSkeleton } from "../../components/States";

const PRESET_AMOUNTS = [25_000, 50_000, 100_000, 250_000, 500_000] as const;

type PaymentMethodsPayload = {
  qris: boolean;
  digitalpedia: boolean;
  digitalpediaTopup: boolean;
  sennpayy: boolean;
  sennpayyTopup: boolean;
  manualTopupMethods: TopupMethodDTO[];
};

const ALLOWED_PROOF_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export default function TopupSheetModal() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [amountInput, setAmountInput] = useState("50000");
  const [channel, setChannel] = useState<"qris" | "manual">("qris");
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
    queryFn: async () => (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const methods = methodsQ.data;
  const manualMethods = methods?.manualTopupMethods ?? [];
  const qrisAvailable = Boolean(methods?.digitalpediaTopup || methods?.qris);
  const activeChannel = qrisAvailable ? channel : "manual";
  const resolvedMethodId = selectedMethodId || manualMethods[0]?.id || "";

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
            body: { amount: parsedAmount },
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
    onError: (err) => Alert.alert("Isi saldo gagal", toSafeUiErrorMessage(err)),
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
      Alert.alert(
        "Bukti terkirim",
        "Bukti transfer Anda sedang menunggu verifikasi. Saldo MyPay akan otomatis bertambah setelah disetujui.",
      );
      void queryClient.invalidateQueries({ queryKey: ["pending-topup"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (err) => Alert.alert("Gagal mengirim bukti", toSafeUiErrorMessage(err)),
  });

  async function pickProofImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      Alert.alert("Izin galeri dibutuhkan", "Aktifkan akses galeri untuk memilih foto bukti transfer.");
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
      Alert.alert("Ukuran terlalu besar", "Ukuran bukti transfer maksimal 5 MB.");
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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Isi Saldo MyPay</Text>
        <Pressable accessibilityLabel="Tutup" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {methodsQ.isPending || pendingQ.isPending ? (
          <CardSkeleton rows={3} />
        ) : pending ? (
          <SurfaceCard style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.primary }}>
                {pending.topupNumber}
              </Text>
              <Text style={[{ fontSize: 18, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                {formatIDR(pending.amount)}
              </Text>
            </View>

            {pending.expiresAt ? (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Batas waktu: {new Date(pending.expiresAt).toLocaleString("id-ID")}
              </Text>
            ) : null}

            {pending.qris && qrImageUrl ? (
              <View style={{ alignItems: "center", gap: 10 }}>
                <View style={styles.qrFrame}>
                  <Image source={{ uri: qrImageUrl }} style={styles.qrImage} contentFit="contain" />
                </View>
                <Text style={[{ fontSize: 14, fontWeight: "700", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                  Total scan: {formatIDR(pending.qris.total)}
                  {pending.qris.fee > 0 ? ` (termasuk biaya ${formatIDR(pending.qris.fee)})` : ""}
                </Text>
                <Button
                  label="Segarkan status saldo"
                  icon={<RefreshCw size={15} color={colors.primaryForeground} />}
                  onPress={() => {
                    void pendingQ.refetch();
                    void queryClient.invalidateQueries({ queryKey: ["buyer-wallet"] });
                    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
                  }}
                />
              </View>
            ) : pending.method ? (
              <View style={{ gap: 12 }}>
                <View
                  style={[
                    styles.bankCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
                    {pending.method.name}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text
                      style={[
                        { fontSize: 17, fontWeight: "800", color: colors.primary },
                        TYPOGRAPHY.tabular,
                      ]}
                      selectable
                    >
                      {pending.method.accountNumber}
                    </Text>
                    <Pressable
                      onPress={async () => {
                        await Clipboard.setStringAsync(pending.method?.accountNumber ?? "");
                        void Haptics.selectionAsync();
                        Alert.alert("Disalin", "Nomor rekening tujuan disalin.");
                      }}
                      style={[styles.copyBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
                    >
                      <Copy size={14} color={colors.foreground} />
                      <Text style={{ fontSize: 12, fontWeight: "600", color: colors.foreground }}>Salin</Text>
                    </Pressable>
                  </View>
                  <Text style={{ fontSize: 12.5, color: colors.mutedForeground }}>
                    a.n. {pending.method.accountName}
                  </Text>
                  {pending.method.instructions ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 4 }}>
                      {pending.method.instructions}
                    </Text>
                  ) : null}
                </View>

                {pending.proofSubmitted ? (
                  <View
                    style={[
                      styles.submittedBox,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.primary },
                    ]}
                  >
                    <CheckCircle2 size={18} color={colors.primary} />
                    <Text style={{ flex: 1, fontSize: 13, color: colors.foreground, lineHeight: 18 }}>
                      Bukti transfer sudah diterima dan menunggu verifikasi. Saldo MyPay akan otomatis
                      diperbarui.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.foreground }}>
                      Konfirmasi Transfer
                    </Text>
                    <TextInput
                      value={senderName}
                      onChangeText={setSenderName}
                      placeholder="Nama pemilik rekening pengirim"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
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
                        <Image
                          source={{ uri: pickedProof.uri }}
                          style={styles.proofPreview}
                          contentFit="cover"
                        />
                      ) : (
                        <ImagePlus size={22} color={colors.primary} />
                      )}
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colors.foreground }}>
                        {pickedProof ? pickedProof.fileName : "Pilih foto bukti transfer (maks. 5 MB)"}
                      </Text>
                    </Pressable>

                    <Button
                      label="Kirim Bukti Transfer"
                      icon={<Upload size={16} color={colors.primaryForeground} />}
                      disabled={!pickedProof || senderName.trim().length < 2}
                      loading={uploadProofMut.isPending}
                      onPress={() => uploadProofMut.mutate(pending.id)}
                    />
                  </View>
                )}
              </View>
            ) : null}
          </SurfaceCard>
        ) : (
          <>
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "700", color: colors.foreground }}>
                Nominal Isi Saldo
              </Text>
              <TextInput
                value={amountInput}
                onChangeText={(txt) => setAmountInput(txt.replace(/[^0-9]/g, ""))}
                keyboardType="number-pad"
                placeholder="50000"
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.amountInput,
                  TYPOGRAPHY.tabular,
                  { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                ]}
              />
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Minimal Rp 10.000, maksimal Rp 1.000.000 per transaksi.
              </Text>

              <View style={styles.chipWrap}>
                {PRESET_AMOUNTS.map((val) => {
                  const selected = parsedAmount === val;
                  return (
                    <Pressable
                      key={val}
                      onPress={() => setAmountInput(String(val))}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? colors.primary : colors.surface,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          {
                            fontSize: 12.5,
                            fontWeight: "700",
                            color: selected ? colors.primaryForeground : colors.foreground,
                          },
                          TYPOGRAPHY.tabular,
                        ]}
                      >
                        {formatIDR(val)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </SurfaceCard>

            <SurfaceCard style={{ gap: 12 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "700", color: colors.foreground }}>
                Metode Pembayaran
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {qrisAvailable ? (
                  <Pressable
                    onPress={() => setChannel("qris")}
                    style={[
                      styles.channelBtn,
                      {
                        backgroundColor: activeChannel === "qris" ? colors.surfaceSelected : colors.surface,
                        borderColor: activeChannel === "qris" ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <QrCode size={18} color={colors.primary} />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
                      QRIS Instan
                    </Text>
                  </Pressable>
                ) : null}
                {manualMethods.length > 0 ? (
                  <Pressable
                    onPress={() => setChannel("manual")}
                    style={[
                      styles.channelBtn,
                      {
                        backgroundColor: activeChannel === "manual" ? colors.surfaceSelected : colors.surface,
                        borderColor: activeChannel === "manual" ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Building2 size={18} color={colors.primary} />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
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
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 14, fontWeight: "700", color: colors.foreground }}>
                          {m.name}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                          {m.accountNumber} · a.n. {m.accountName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text style={{ fontSize: 12.5, color: colors.mutedForeground, lineHeight: 18 }}>
                  QRIS langsung dibuat dan saldo MyPay otomatis bertambah setelah pembayaran diterima.
                </Text>
              )}
            </SurfaceCard>

            <Button
              label={
                activeChannel === "qris"
                  ? `Buat QRIS ${formatIDR(parsedAmount)}`
                  : `Lanjut Transfer ${formatIDR(parsedAmount)}`
              }
              disabled={parsedAmount < 10_000 || parsedAmount > 1_000_000}
              loading={createTopupMut.isPending}
              onPress={() => createTopupMut.mutate()}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  title: { fontSize: 17, fontWeight: "700" },
  closeBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  amountInput: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 14,
    fontSize: 20,
    fontWeight: "800",
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  channelBtn: {
    flex: 1,
    minHeight: 52,
    borderWidth: 1.5,
    borderRadius: RADIUS.panel,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  methodRow: {
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    gap: 2,
  },
  qrFrame: {
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: RADIUS.panel,
  },
  qrImage: { width: 210, height: 210 },
  bankCard: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
    gap: 4,
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  submittedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
  },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  pickBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: RADIUS.panel,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  proofPreview: {
    width: "100%",
    height: 150,
    borderRadius: RADIUS.control,
  },
});
