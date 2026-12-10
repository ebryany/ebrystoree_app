import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, Save, Store, Trash2, X } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { Button } from "../../components/Button";
import { CardSkeleton, ErrorState } from "../../components/States";
import { showToast } from "../../components/FeedbackHost";
import { pickImageAsBase64 } from "../../utils/pickImageBase64";
import { hapticLight } from "../../services/haptics";

type AssetKind = "logo" | "banner";

export default function SellerStoreFormModal() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [logoPath, setLogoPath] = useState("");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [bannerPath, setBannerPath] = useState("");
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const storeQ = useQuery({
    queryKey: ["seller-store-profile"],
    queryFn: async () => (await apiRequest<any>("/v1/seller/store")).data,
  });

  useEffect(() => {
    if (!storeQ.data || hydrated) return;
    const s = storeQ.data;
    setName(String(s.name ?? ""));
    setDescription(String(s.description ?? ""));
    setContactPhone(String(s.contactPhone ?? ""));
    setLogoPath(String(s.rawLogoUrl ?? ""));
    setLogoPreview(s.logoUrl ? String(s.logoUrl) : null);
    setBannerPath(String(s.rawBannerUrl ?? ""));
    setBannerPreview(s.bannerUrl ? String(s.bannerUrl) : null);
    setHydrated(true);
  }, [storeQ.data, hydrated]);

  const uploadAssetMut = useMutation({
    mutationFn: async (kind: AssetKind) => {
      const picked = await pickImageAsBase64(3 * 1024 * 1024);
      if (!picked) return null;
      const res = (
        await apiRequest<{ path: string; url: string | null }>(
          `/v1/seller/upload/catalog-image?kind=${kind}`,
          {
            method: "POST",
            body: { base64: picked.base64 },
          },
        )
      ).data;
      return { kind, ...res };
    },
    onSuccess: (res) => {
      if (!res) return;
      if (res.kind === "logo") {
        setLogoPath(res.path);
        setLogoPreview(res.url);
      } else {
        setBannerPath(res.path);
        setBannerPreview(res.url);
      }
      showToast({
        title: res.kind === "logo" ? "Logo toko terunggah" : "Banner toko terunggah",
        message: "Ketuk Simpan untuk menerapkan perubahan ke halaman publik toko.",
        kind: "success",
      });
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengunggah gambar",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const uploadingKind: AssetKind | null = uploadAssetMut.isPending
    ? (uploadAssetMut.variables ?? null)
    : null;

  function startUpload(kind: AssetKind) {
    if (uploadAssetMut.isPending) return;
    hapticLight();
    uploadAssetMut.mutate(kind);
  }

  function removeAsset(kind: AssetKind) {
    hapticLight();
    if (kind === "logo") {
      setLogoPath("");
      setLogoPreview(null);
    } else {
      setBannerPath("");
      setBannerPreview(null);
    }
    showToast({
      title: kind === "logo" ? "Logo dihapus dari formulir" : "Banner dihapus dari formulir",
      message: "Ketuk Simpan untuk menerapkan perubahan.",
      kind: "info",
    });
  }

  const saveMut = useMutation({
    mutationFn: async () => {
      const cleanName = name.trim();
      if (cleanName.length < 3) throw new Error("Nama toko minimal 3 karakter.");
      return apiRequest("/v1/seller/store", {
        method: "PATCH",
        body: {
          name: cleanName,
          description: description.trim(),
          contactPhone: contactPhone.trim(),
          logoUrl: logoPath,
          bannerUrl: bannerPath,
        },
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["seller-store-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      if (storeQ.data?.slug) {
        void queryClient.invalidateQueries({ queryKey: ["public-store", storeQ.data.slug] });
      }
      showToast({
        title: "Profil toko disimpan",
        message: "Informasi, logo, dan banner toko telah diperbarui.",
        kind: "success",
      });
      router.back();
    },
    onError: (err) => {
      showToast({
        title: "Gagal menyimpan profil toko",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const busy = saveMut.isPending || uploadAssetMut.isPending;
  const canSave = hydrated && name.trim().length >= 3 && !busy;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup"
          onPress={() => router.back()}
          style={styles.closeBtn}
        >
          <X size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Edit Profil Toko</Text>
        <Button
          label="Simpan"
          icon={<Save size={15} color={colors.primaryForeground} />}
          loading={saveMut.isPending}
          disabled={!canSave}
          onPress={() => saveMut.mutate()}
        />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {storeQ.isPending ? (
            <CardSkeleton rows={3} />
          ) : storeQ.isError ? (
            <ErrorState onRetry={() => void storeQ.refetch()} />
          ) : (
            <>
              <SurfaceCard style={{ gap: 12 }}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Visual Etalase Toko
                </Text>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={bannerPreview ? "Ganti banner toko" : "Unggah banner toko"}
                  onPress={() => startUpload("banner")}
                  disabled={uploadAssetMut.isPending}
                  style={[
                    styles.bannerPicker,
                    { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                  ]}
                >
                  {bannerPreview ? (
                    <Image source={{ uri: bannerPreview }} style={styles.fullImg} contentFit="cover" />
                  ) : (
                    <View style={{ alignItems: "center", gap: 4 }}>
                      <ImagePlus size={22} color={colors.brandInk} />
                      <Text
                        style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}
                      >
                        Unggah Banner Toko
                      </Text>
                    </View>
                  )}
                  {uploadingKind === "banner" ? (
                    <View style={[styles.uploadOverlay, { backgroundColor: colors.background }]}>
                      <ActivityIndicator color={colors.brandInk} />
                      <Text style={[styles.overlayText, { color: colors.foreground }]}>
                        Mengunggah banner
                      </Text>
                    </View>
                  ) : null}
                </Pressable>

                <View style={styles.assetActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => startUpload("banner")}
                    disabled={uploadAssetMut.isPending}
                    style={styles.assetBtn}
                  >
                    <Camera size={14} color={colors.brandInk} />
                    <Text style={[styles.assetBtnText, { color: colors.brandInk }]}>
                      {bannerPreview ? "Ganti banner" : "Pilih banner"}
                    </Text>
                  </Pressable>
                  {bannerPreview || bannerPath ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Hapus banner toko"
                      onPress={() => removeAsset("banner")}
                      disabled={uploadAssetMut.isPending}
                      style={styles.assetBtn}
                    >
                      <Trash2 size={14} color={colors.destructiveText} />
                      <Text style={[styles.assetBtnText, { color: colors.destructiveText }]}>Hapus</Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.logoRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={logoPreview ? "Ganti logo toko" : "Unggah logo toko"}
                    onPress={() => startUpload("logo")}
                    disabled={uploadAssetMut.isPending}
                    style={[
                      styles.logoCircle,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                    ]}
                  >
                    {logoPreview ? (
                      <Image source={{ uri: logoPreview }} style={styles.fullImg} contentFit="cover" />
                    ) : (
                      <Store size={24} color={colors.brandInk} />
                    )}
                    {uploadingKind === "logo" ? (
                      <View style={[styles.uploadOverlay, { backgroundColor: colors.background }]}>
                        <ActivityIndicator color={colors.brandInk} />
                      </View>
                    ) : null}
                  </Pressable>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}
                    >
                      Logo Toko
                    </Text>
                    <Text
                      style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}
                    >
                      Tampil di halaman /toko/{storeQ.data?.slug} dan semua kartu produk Anda.
                    </Text>
                    <View style={styles.assetActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => startUpload("logo")}
                        disabled={uploadAssetMut.isPending}
                        style={styles.assetBtn}
                      >
                        <Camera size={14} color={colors.brandInk} />
                        <Text style={[styles.assetBtnText, { color: colors.brandInk }]}>
                          {logoPreview ? "Ganti logo" : "Pilih logo"}
                        </Text>
                      </Pressable>
                      {logoPreview || logoPath ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Hapus logo toko"
                          onPress={() => removeAsset("logo")}
                          disabled={uploadAssetMut.isPending}
                          style={styles.assetBtn}
                        >
                          <Trash2 size={14} color={colors.destructiveText} />
                          <Text style={[styles.assetBtnText, { color: colors.destructiveText }]}>
                            Hapus
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              </SurfaceCard>

              <SurfaceCard style={{ gap: 12 }}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>Detail Toko</Text>

                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: colors.foreground }]}>Nama toko *</Text>
                    <Text style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {name.length}/80
                    </Text>
                  </View>
                  <TextInput
                    value={name}
                    onChangeText={setName}
                    maxLength={80}
                    placeholder="Nama toko Anda"
                    placeholderTextColor={colors.mutedForeground}
                    returnKeyType="next"
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surface,
                        borderColor: hydrated && name.trim().length < 3 ? colors.destructive : colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  {hydrated && name.trim().length < 3 ? (
                    <Text style={[styles.errorText, { color: colors.destructiveText }]}>
                      Nama toko minimal 3 karakter.
                    </Text>
                  ) : null}
                </View>

                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: colors.foreground }]}>Deskripsi toko</Text>
                    <Text style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {description.length}/1000
                    </Text>
                  </View>
                  <TextInput
                    value={description}
                    onChangeText={setDescription}
                    multiline
                    maxLength={1000}
                    placeholder="Ceritakan spesialisasi produk digital dan layanan jasa toko Anda..."
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.textarea,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>
                    Kontak WhatsApp toko (opsional)
                  </Text>
                  <TextInput
                    value={contactPhone}
                    onChangeText={setContactPhone}
                    keyboardType="phone-pad"
                    maxLength={30}
                    placeholder="0812xxxxxxxx"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
              </SurfaceCard>

              <Button
                label="Simpan Perubahan Toko"
                icon={<Save size={16} color={colors.primaryForeground} />}
                loading={saveMut.isPending}
                disabled={!canSave}
                onPress={() => saveMut.mutate()}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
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
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  closeBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { flex: 1, fontFamily: FONTS.displayBold, fontSize: 17 },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 36 },
  secTitle: { fontFamily: FONTS.displayBold, fontSize: 15.5 },
  bannerPicker: {
    height: 112,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: RADIUS.panel,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fullImg: { width: "100%", height: "100%" },
  uploadOverlay: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.86,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  overlayText: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  logoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  logoCircle: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  assetActions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 14,
  },
  assetBtn: {
    minHeight: SPACING.tapMin,
    minWidth: SPACING.tapMin,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  assetBtnText: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  field: { gap: 6 },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  label: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  counter: { fontFamily: FONTS.mono, fontSize: 11 },
  errorText: { fontFamily: FONTS.bodyMedium, fontSize: 12 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  textarea: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
});
