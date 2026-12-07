import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Package, Save, Trash2, X } from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { Button } from "../../components/Button";
import { CardSkeleton } from "../../components/States";
import { confirmDialog, showToast } from "../../components/FeedbackHost";
import { pickImageAsBase64 } from "../../utils/pickImageBase64";

export default function SellerProductFormModal() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [priceText, setPriceText] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<"file" | "code">("file");
  const [downloadLimitText, setDownloadLimitText] = useState("5");
  const [validityDaysText, setValidityDaysText] = useState("365");
  const [thumbnailPath, setThumbnailPath] = useState<string>("");
  const [thumbnailPreview, setThumbnailPreview] = useState<string | null>(null);
  const [submitForReview, setSubmitForReview] = useState(false);
  const [hydrated, setHydrated] = useState(!isEdit);

  const catsQ = useQuery({
    queryKey: ["seller-categories"],
    queryFn: async () =>
      (
        await apiRequest<{
          productCategories: Array<{ id: string; name: string }>;
          serviceCategories: Array<{ id: string; name: string }>;
        }>("/v1/seller/categories")
      ).data,
  });

  const detailQ = useQuery({
    queryKey: ["seller-product-detail", id],
    queryFn: async () => (await apiRequest<any>(`/v1/seller/products/${id}`)).data,
    enabled: isEdit,
  });

  useEffect(() => {
    if (!detailQ.data || hydrated) return;
    const p = detailQ.data;
    setName(String(p.name ?? ""));
    setShortDescription(String(p.short_description ?? ""));
    setDescription(String(p.description ?? ""));
    setPriceText(String(p.price ?? ""));
    setDiscountText(p.discount_price != null ? String(p.discount_price) : "");
    setCategoryId(p.category_id ? String(p.category_id) : null);
    setDeliveryMode(p.delivery_mode === "code" ? "code" : "file");
    setDownloadLimitText(String(p.download_limit ?? 5));
    setValidityDaysText(String(p.validity_days ?? 365));
    setThumbnailPath(String(p.raw_thumbnail_url ?? ""));
    setThumbnailPreview(p.thumbnail_url ? String(p.thumbnail_url) : null);
    setHydrated(true);
  }, [detailQ.data, hydrated]);

  const uploadImgMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(3 * 1024 * 1024);
      if (!picked) return null;
      return (
        await apiRequest<{ path: string; url: string | null }>(
          "/v1/seller/upload/catalog-image?kind=product",
          {
            method: "POST",
            body: { base64: picked.base64 },
          },
        )
      ).data;
    },
    onSuccess: (res) => {
      if (!res) return;
      setThumbnailPath(res.path);
      setThumbnailPreview(res.url);
      showToast({
        title: "Gambar sampul terunggah",
        message: "Sampul produk siap disimpan ke katalog toko.",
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
      if (cleanName.length < 3) {
        throw new Error("Nama produk minimal 3 karakter.");
      }
      const price = Number.parseInt(priceText.replace(/[^0-9]/g, "") || "0", 10) || 0;
      const rawDisc = discountText.replace(/[^0-9]/g, "");
      const discountPrice = rawDisc ? Number.parseInt(rawDisc, 10) : null;
      if (discountPrice != null && discountPrice > 0 && discountPrice >= price) {
        throw new Error("Harga diskon harus lebih kecil dari harga normal.");
      }
      const downloadLimit = Math.max(
        1,
        Math.min(100, Number.parseInt(downloadLimitText || "5", 10) || 5),
      );
      const validityDays = Math.max(
        1,
        Math.min(3650, Number.parseInt(validityDaysText || "365", 10) || 365),
      );

      const payload = {
        name: cleanName,
        shortDescription: shortDescription.trim(),
        description: description.trim(),
        price,
        discountPrice: discountPrice && discountPrice > 0 ? discountPrice : null,
        thumbnailUrl: thumbnailPath || null,
        deliveryMode,
        downloadLimit,
        validityDays,
        categoryId,
        submitForReview,
      };

      if (isEdit) {
        return (
          await apiRequest<{ id: string; updated: boolean; submitted: boolean }>(
            `/v1/seller/products/${id}`,
            {
              method: "PATCH",
              body: payload,
            },
          )
        ).data;
      }

      return (
        await apiRequest<{
          id: string;
          slug: string;
          submitted: boolean;
          submitNote?: string | null;
        }>("/v1/seller/products", {
          method: "POST",
          body: payload,
        })
      ).data;
    },
    onSuccess: (res: any) => {
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-home"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-products"] });
      if (id) {
        void queryClient.invalidateQueries({ queryKey: ["seller-product-detail", id] });
      }
      showToast({
        title: isEdit ? "Produk berhasil diperbarui" : "Produk baru berhasil dibuat",
        message:
          res?.submitNote ??
          (res?.submitted
            ? "Produk telah masuk ke antrean peninjauan moderasi."
            : "Perubahan produk tersimpan di katalog toko Anda."),
        kind: "success",
      });
      router.back();
    },
    onError: (err) => {
      showToast({
        title: "Gagal menyimpan produk",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const archiveMut = useMutation({
    mutationFn: async () => {
      if (!id) return;
      return apiRequest(`/v1/seller/products/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
      showToast({
        title: "Produk diarsipkan",
        message: "Produk telah dinonaktifkan dari etalase publik.",
        kind: "success",
      });
      router.back();
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengarsipkan produk",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const categories = catsQ.data?.productCategories ?? [];
  const isReseller = detailQ.data?.reseller_catalog_id != null;
  const parsedPreviewPrice = Number.parseInt(priceText.replace(/[^0-9]/g, "") || "0", 10) || 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Tutup" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {isEdit ? "Edit Produk Digital" : "Tambah Produk Baru"}
        </Text>
        <Button
          label="Simpan"
          icon={<Save size={15} color={colors.primaryForeground} />}
          loading={saveMut.isPending}
          disabled={name.trim().length < 3 || (isEdit && !hydrated)}
          onPress={() => saveMut.mutate()}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {isEdit && detailQ.isPending ? (
          <CardSkeleton rows={4} />
        ) : (
          <>
            {/* Gambar Sampul */}
            <SurfaceCard style={{ gap: 10 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>Sampul Produk</Text>
              <Pressable
                onPress={() => uploadImgMut.mutate()}
                disabled={uploadImgMut.isPending}
                style={[
                  styles.coverPicker,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {thumbnailPreview ? (
                  <Image
                    source={{ uri: thumbnailPreview }}
                    style={styles.coverImg}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.coverEmpty}>
                    {uploadImgMut.isPending ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : (
                      <ImagePlus size={26} color={colors.primary} />
                    )}
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground }}>
                      {uploadImgMut.isPending
                        ? "Mengunggah gambar ke server..."
                        : "Ketuk untuk unggah foto sampul (maks. 3 MB)"}
                    </Text>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
                      JPG, PNG, atau WEBP · metadata EXIF dibersihkan otomatis
                    </Text>
                  </View>
                )}
              </Pressable>
              {thumbnailPreview ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button
                    label="Ganti Sampul"
                    variant="outline"
                    loading={uploadImgMut.isPending}
                    onPress={() => uploadImgMut.mutate()}
                    style={{ flex: 1 }}
                  />
                  <Button
                    label="Hapus Gambar"
                    variant="ghost"
                    onPress={() => {
                      setThumbnailPath("");
                      setThumbnailPreview(null);
                    }}
                  />
                </View>
              ) : null}
            </SurfaceCard>

            {/* Informasi Utama */}
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>Informasi Produk</Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Nama produk *</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  maxLength={160}
                  placeholder="Contoh: Template Notion Skripsi & Riset Akademik"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Kategori</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {categories.map((cat) => {
                    const active = categoryId === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => setCategoryId(active ? null : cat.id)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.primary : colors.surface,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 12.5,
                            color: active ? colors.primaryForeground : colors.foreground,
                          }}
                        >
                          {cat.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Harga normal (Rp) *</Text>
                  <TextInput
                    value={priceText}
                    onChangeText={(t) => setPriceText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    placeholder="50000"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>

                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Harga diskon (opsional)</Text>
                  <TextInput
                    value={discountText}
                    onChangeText={(t) => setDiscountText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    placeholder="Kosongkan bila normal"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
              </View>

              {parsedPreviewPrice > 0 ? (
                <Text style={[TYPOGRAPHY.tabular, { fontFamily: FONTS.body, fontSize: 12, color: colors.primary }]}>
                  Pratinjau harga tayang: {formatIDR(parsedPreviewPrice)}
                </Text>
              ) : null}

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Ringkasan singkat</Text>
                <TextInput
                  value={shortDescription}
                  onChangeText={setShortDescription}
                  maxLength={300}
                  placeholder="Satu kalimat keunggulan utama produk untuk kartu katalog..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Deskripsi lengkap</Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  maxLength={5000}
                  placeholder="Jelaskan isi produk, format berkas, cara pakai, dan ketentuan..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.textarea,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>
            </SurfaceCard>

            {/* Pengiriman & Masa Akses */}
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>
                Metode Pengiriman & Akses
              </Text>

              {!isReseller ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {(
                    [
                      { key: "file", label: "Berkas Digital" },
                      { key: "code", label: "Kode Lisensi / Stok" },
                    ] as const
                  ).map((m) => {
                    const active = deliveryMode === m.key;
                    return (
                      <Pressable
                        key={m.key}
                        onPress={() => setDeliveryMode(m.key)}
                        style={[
                          styles.modeBtn,
                          {
                            backgroundColor: active ? colors.surfaceSelected : colors.surface,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Package size={15} color={active ? colors.primary : colors.mutedForeground} />
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 12.5,
                            color: active ? colors.primary : colors.foreground,
                          }}
                        >
                          {m.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Kuota unduhan</Text>
                  <TextInput
                    value={downloadLimitText}
                    onChangeText={(t) => setDownloadLimitText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Masa akses (hari)</Text>
                  <TextInput
                    value={validityDaysText}
                    onChangeText={(t) => setValidityDaysText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                    Ajukan ke antrean moderasi
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                    Aktifkan bila detail produk sudah siap ditinjau untuk tayang di katalog publik.
                  </Text>
                </View>
                <Switch
                  value={submitForReview}
                  onValueChange={setSubmitForReview}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>
            </SurfaceCard>

            <Button
              label={isEdit ? "Simpan Perubahan Produk" : "Buat & Simpan Produk"}
              icon={<Save size={16} color={colors.primaryForeground} />}
              loading={saveMut.isPending}
              disabled={name.trim().length < 3}
              onPress={() => saveMut.mutate()}
            />

            {isEdit ? (
              <Button
                label="Arsipkan Produk Ini"
                variant="outline"
                icon={<Trash2 size={15} color={colors.destructive} />}
                loading={archiveMut.isPending}
                onPress={() =>
                  confirmDialog({
                    title: "Arsipkan produk?",
                    message:
                      "Produk akan ditarik dari etalase publik, namun pembeli lama tetap dapat mengakses hak unduhannya.",
                    confirmLabel: "Ya, Arsipkan",
                    destructive: true,
                    onConfirm: () => archiveMut.mutate(),
                  })
                }
              />
            ) : null}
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
  coverPicker: {
    height: 164,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: RADIUS.panel,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  coverImg: { width: "100%", height: "100%" },
  coverEmpty: { alignItems: "center", gap: 6, paddingHorizontal: 18 },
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
    minHeight: 110,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modeBtn: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 4,
  },
});
