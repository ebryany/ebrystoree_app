import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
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
import { Camera, ImagePlus, Save, Store, X } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { Button } from "../../components/Button";
import { CardSkeleton, ErrorState } from "../../components/States";
import { showToast } from "../../components/FeedbackHost";
import { pickImageAsBase64 } from "../../utils/pickImageBase64";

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
    mutationFn: async (kind: "logo" | "banner") => {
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
        message: "Klik Simpan untuk menerapkan perubahan ke halaman publik toko.",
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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Tutup" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Edit Profil Toko</Text>
        <Button
          label="Simpan"
          icon={<Save size={15} color={colors.primaryForeground} />}
          loading={saveMut.isPending}
          disabled={!hydrated || name.trim().length < 3}
          onPress={() => saveMut.mutate()}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {storeQ.isPending ? (
          <CardSkeleton rows={3} />
        ) : storeQ.isError ? (
          <ErrorState onRetry={() => void storeQ.refetch()} />
        ) : (
          <>
            {/* Banner & Logo Toko */}
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>
                Visual Etalase Toko
              </Text>

              <Pressable
                onPress={() => uploadAssetMut.mutate("banner")}
                disabled={uploadAssetMut.isPending}
                style={[
                  styles.bannerPicker,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {bannerPreview ? (
                  <Image source={{ uri: bannerPreview }} style={styles.fullImg} contentFit="cover" />
                ) : (
                  <View style={{ alignItems: "center", gap: 4 }}>
                    <ImagePlus size={22} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                      Unggah Banner Toko
                    </Text>
                  </View>
                )}
              </Pressable>

              <View style={styles.logoRow}>
                <Pressable
                  onPress={() => uploadAssetMut.mutate("logo")}
                  disabled={uploadAssetMut.isPending}
                  style={[
                    styles.logoCircle,
                    { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                  ]}
                >
                  {logoPreview ? (
                    <Image source={{ uri: logoPreview }} style={styles.fullImg} contentFit="cover" />
                  ) : uploadAssetMut.isPending ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <Store size={24} color={colors.primary} />
                  )}
                </Pressable>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                    Logo Toko
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                    Tampil di halaman `/toko/{storeQ.data?.slug}` dan semua kartu produk Anda.
                  </Text>
                  <Pressable
                    onPress={() => uploadAssetMut.mutate("logo")}
                    style={styles.inlineUploadBtn}
                  >
                    <Camera size={14} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                      Pilih Foto Logo
                    </Text>
                  </Pressable>
                </View>
              </View>
            </SurfaceCard>

            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>Detail Toko</Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Nama toko *</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  maxLength={80}
                  placeholder="Nama toko Anda"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Deskripsi toko</Text>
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
              disabled={name.trim().length < 3}
              onPress={() => saveMut.mutate()}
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
  inlineUploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  field: { gap: 6 },
  label: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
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
