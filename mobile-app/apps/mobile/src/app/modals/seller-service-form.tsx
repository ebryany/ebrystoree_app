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
import { ImagePlus, Save, Trash2, X } from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { Button } from "../../components/Button";
import { CardSkeleton } from "../../components/States";
import { confirmDialog, showToast } from "../../components/FeedbackHost";
import { pickImageAsBase64 } from "../../utils/pickImageBase64";

interface ServiceMediaEntry {
  kind: "image";
  path: string;
  alt: string;
  mime: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
  size: number;
  previewUrl?: string | null;
}

export default function SellerServiceFormModal() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [priceText, setPriceText] = useState("50000");
  const [durationText, setDurationText] = useState("3");
  const [revisionText, setRevisionText] = useState("2");
  const [scope, setScope] = useState("");
  const [deliverable, setDeliverable] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [requirements, setRequirements] = useState("");
  const [media, setMedia] = useState<ServiceMediaEntry[]>([]);
  const [expectedVersion, setExpectedVersion] = useState<number>(1);
  const [serviceStatus, setServiceStatus] = useState<string>("draft");
  const [submitForReview, setSubmitForReview] = useState(true);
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
    queryKey: ["seller-service-detail", id],
    queryFn: async () => (await apiRequest<any>(`/v1/seller/services/${id}`)).data,
    enabled: isEdit,
  });

  useEffect(() => {
    const firstCat = catsQ.data?.serviceCategories?.[0]?.id;
    if (!isEdit && !categoryId && firstCat) {
      setCategoryId(firstCat);
    }
  }, [catsQ.data?.serviceCategories, categoryId, isEdit]);

  useEffect(() => {
    if (!detailQ.data || hydrated) return;
    const s = detailQ.data;
    const agr = s.agreement ?? {};
    setName(String(s.name ?? ""));
    setCategoryId(String(s.categoryId ?? ""));
    setPriceText(String(s.price ?? 50000));
    setDurationText(String(agr.durationDays ?? agr.duration_days ?? 3));
    setRevisionText(String(agr.revisionLimit ?? agr.revision_limit ?? 1));
    setScope(String(agr.scope ?? ""));
    setDeliverable(String(agr.deliverable ?? ""));
    setExclusions(String(agr.exclusions ?? ""));
    setRequirements(String(agr.requirements ?? ""));
    setExpectedVersion(Number(s.version ?? 1));
    setServiceStatus(String(s.status ?? "draft"));
    if (Array.isArray(s.media)) {
      setMedia(
        s.media
          .filter((m: any) => m && typeof m.path === "string" && m.kind === "image")
          .map((m: any) => ({
            kind: "image" as const,
            path: String(m.path),
            alt: String(m.alt || s.name || "Sampul jasa"),
            mime: (m.mime ?? "image/jpeg") as ServiceMediaEntry["mime"],
            size: Number(m.size ?? 100_000),
            previewUrl: m.previewUrl ?? null,
          })),
      );
    }
    setHydrated(true);
  }, [detailQ.data, hydrated]);

  const uploadMediaMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(5 * 1024 * 1024);
      if (!picked) return null;
      return (
        await apiRequest<ServiceMediaEntry>("/v1/seller/upload/service-media", {
          method: "POST",
          body: {
            base64: picked.base64,
            alt: name.trim() || "Sampul layanan jasa",
          },
        })
      ).data;
    },
    onSuccess: (res) => {
      if (!res) return;
      setMedia([res]);
      showToast({
        title: "Sampul jasa terunggah",
        message: "Gambar tersimpan aman di penyimpanan layanan jasa.",
        kind: "success",
      });
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengunggah sampul",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      if (name.trim().length < 3) throw new Error("Nama layanan jasa minimal 3 karakter.");
      if (!categoryId) throw new Error("Pilih kategori layanan jasa terlebih dahulu.");
      const price = Number.parseInt(priceText.replace(/[^0-9]/g, "") || "0", 10) || 0;
      if (price < 1000) throw new Error("Harga jasa minimal Rp 1.000.");
      if (scope.trim().length < 10) {
        throw new Error("Ruang lingkup pengerjaan minimal 10 karakter.");
      }
      if (deliverable.trim().length < 3) {
        throw new Error("Isi hasil akhir (deliverable) minimal 3 karakter.");
      }
      if (exclusions.trim().length < 3) {
        throw new Error("Isi batasan di luar lingkup minimal 3 karakter.");
      }
      if (requirements.trim().length < 3) {
        throw new Error("Isi kebutuhan brief pembeli minimal 3 karakter.");
      }

      const durationDays = Math.max(1, Number.parseInt(durationText || "3", 10) || 3);
      const revisionLimit = Math.max(0, Number.parseInt(revisionText || "1", 10) || 0);

      return (
        await apiRequest<{ saved: boolean; submitted: boolean }>("/v1/seller/services", {
          method: "POST",
          body: {
            ...(isEdit ? { id, expectedVersion } : {}),
            name: name.trim(),
            categoryId,
            price,
            agreement: {
              scope: scope.trim(),
              deliverable: deliverable.trim(),
              exclusions: exclusions.trim(),
              requirements: requirements.trim(),
              durationDays,
              revisionLimit,
            },
            media: media.map((m) => ({
              kind: m.kind,
              path: m.path,
              alt: m.alt || name.trim(),
              mime: m.mime,
              size: m.size,
            })),
            submitForReview,
          },
        })
      ).data;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["seller-services"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-services"] });
      showToast({
        title: isEdit ? "Layanan jasa diperbarui" : "Layanan jasa dibuat",
        message: res.submitted
          ? "Jasa telah diajukan ke antrean moderasi Ebrystore."
          : "Draft jasa tersimpan di katalog toko Anda.",
        kind: "success",
      });
      router.back();
    },
    onError: (err) => {
      showToast({
        title: "Gagal menyimpan jasa",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const archiveMut = useMutation({
    mutationFn: async () => {
      if (!id) return;
      return apiRequest(`/v1/seller/services/${id}/transition`, {
        method: "POST",
        body: { expectedVersion, action: "archive" },
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["seller-services"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
      showToast({
        title: "Jasa diarsipkan",
        message: "Layanan jasa telah dinonaktifkan dari etalase.",
        kind: "success",
      });
      router.back();
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengarsipkan jasa",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const serviceCategories = catsQ.data?.serviceCategories ?? [];
  const coverPreview = media[0]?.previewUrl ?? null;
  const parsedPrice = Number.parseInt(priceText.replace(/[^0-9]/g, "") || "0", 10) || 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Tutup" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {isEdit ? "Edit Layanan Jasa" : "Tambah Jasa Seller"}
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
            <SurfaceCard style={{ gap: 10 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>Sampul Jasa</Text>
              <Pressable
                onPress={() => uploadMediaMut.mutate()}
                disabled={uploadMediaMut.isPending}
                style={[
                  styles.coverPicker,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {coverPreview ? (
                  <Image source={{ uri: coverPreview }} style={styles.coverImg} contentFit="cover" />
                ) : (
                  <View style={styles.coverEmpty}>
                    {uploadMediaMut.isPending ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : (
                      <ImagePlus size={26} color={colors.primary} />
                    )}
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground }}>
                      {uploadMediaMut.isPending
                        ? "Mengunggah sampul jasa..."
                        : "Ketuk untuk unggah foto portofolio / sampul (maks. 5 MB)"}
                    </Text>
                  </View>
                )}
              </Pressable>
            </SurfaceCard>

            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>Informasi Jasa</Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Judul jasa *</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  maxLength={160}
                  placeholder="Contoh: Pembuatan Landing Page React & UI Modern"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Kategori jasa *</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {serviceCategories.map((cat) => {
                    const active = categoryId === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => setCategoryId(cat.id)}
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
                <View style={[styles.field, { flex: 1.2 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Harga paket (Rp) *</Text>
                  <TextInput
                    value={priceText}
                    onChangeText={(t) => setPriceText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
                <View style={[styles.field, { flex: 0.8 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Durasi (hari)</Text>
                  <TextInput
                    value={durationText}
                    onChangeText={(t) => setDurationText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
                <View style={[styles.field, { flex: 0.8 }]}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Maks. revisi</Text>
                  <TextInput
                    value={revisionText}
                    onChangeText={(t) => setRevisionText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
              </View>

              {parsedPrice > 0 ? (
                <Text style={[TYPOGRAPHY.tabular, { fontFamily: FONTS.body, fontSize: 12, color: colors.primary }]}>
                  Harga kontrak Rekber: {formatIDR(parsedPrice)}
                </Text>
              ) : null}
            </SurfaceCard>

            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>
                Kontrak Kesepakatan Rekber
              </Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>
                  Ruang lingkup pengerjaan (minimal 10 karakter) *
                </Text>
                <TextInput
                  value={scope}
                  onChangeText={setScope}
                  multiline
                  placeholder="Apa saja yang Anda kerjakan dalam paket jasa ini..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.textarea,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>
                  Hasil akhir yang diterima pembeli *
                </Text>
                <TextInput
                  value={deliverable}
                  onChangeText={setDeliverable}
                  placeholder="Contoh: File PDF/DOCX siap cetak + tautan source file"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>
                  Hal di luar ruang lingkup *
                </Text>
                <TextInput
                  value={exclusions}
                  onChangeText={setExclusions}
                  placeholder="Contoh: Tidak termasuk biaya hosting/domain berbayar"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>
                  Data / brief yang harus disiapkan pembeli *
                </Text>
                <TextInput
                  value={requirements}
                  onChangeText={setRequirements}
                  placeholder="Contoh: Topik, referensi gaya, dan tenggat waktu"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                  ]}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                    Langsung ajukan ke moderasi
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                    Setelah disetujui tim moderasi, jasa tampil publik di Katalog Jasa & Toko.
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
              label={isEdit ? "Simpan Perubahan Jasa" : "Simpan Layanan Jasa"}
              icon={<Save size={16} color={colors.primaryForeground} />}
              loading={saveMut.isPending}
              onPress={() => saveMut.mutate()}
            />

            {isEdit && serviceStatus !== "archived" ? (
              <Button
                label="Arsipkan Jasa Ini"
                variant="outline"
                icon={<Trash2 size={15} color={colors.destructive} />}
                loading={archiveMut.isPending}
                onPress={() =>
                  confirmDialog({
                    title: "Arsipkan layanan jasa?",
                    message: "Jasa tidak akan muncul lagi di katalog publik.",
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
    height: 148,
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
    minHeight: 88,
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
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 4,
  },
});
