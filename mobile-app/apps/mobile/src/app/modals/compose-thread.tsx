import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  BackHandler,
  findNodeHandle,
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
import { router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  Briefcase,
  Film,
  Hash,
  ImagePlus,
  MessageSquarePlus,
  Package,
  Search,
  ShoppingBag,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SignInGate } from "../../components/SignInGate";
import { SocialBottomSheet } from "../../components/SocialBottomSheet";
import { EmptyState, ErrorState, InlineLoader } from "../../components/States";
import {
  completeActionPill,
  confirmDialog,
  failActionPill,
  showToast,
  startActionPill,
} from "../../components/FeedbackHost";
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "../../services/haptics";
import { pickImageAsBase64 } from "../../utils/pickImageBase64";
import { StoryComposerPanel } from "../../components/StoryComposerPanel";

type AttachedChoice =
  | { kind: "product"; item: ProductCardDTO }
  | { kind: "service"; item: ServiceCardDTO };

interface UploadedMediaItem {
  path: string;
  previewUrl: string;
}

interface UploadedReelItem {
  videoUrl: string;
  durationSec: number | null;
  fileName: string;
}

interface DraftSegment {
  key: string;
  body: string;
  media: UploadedMediaItem[];
  reel: UploadedReelItem | null;
  attached: AttachedChoice | null;
}

const MAX_SEGMENTS = 5;

function makeSegment(prefill = ""): DraftSegment {
  return {
    key: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    body: prefill,
    media: [],
    reel: null,
    attached: null,
  };
}

/**
 * Komposer Utas Teras bergaya Meta Threads:
 * - Top bar bersih: Batal | Utas baru
 * - Rel avatar kiri dengan garis vertikal penghubung yang menyambung hingga "Tambahkan ke utas"
 * - Dukungan utas berantai multi-segmen (hingga 5 segmen terhubung berurutan via parentId)
 * - Input teks tanpa kotak, bilah ikon monokrom (Foto, Produk/Jasa, #dicari), dan footer sticky di atas keyboard.
 */
export default function ComposeThreadModal() {
  const params = useLocalSearchParams<{
    attach?: string;
    prefill?: string;
    editId?: string;
    mode?: string;
  }>();
  const isEdit = Boolean(params.editId);
  const reelMode = params.mode === "reel" && !isEdit;
  const [composerKind, setComposerKind] = useState<"post" | "story">(
    params.mode === "story" && !isEdit ? "story" : "post",
  );
  const initialPrefill = useRef(params.prefill ? String(params.prefill).trim() : "").current;
  const reelBtnRef = useRef<View>(null);
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const [segments, setSegments] = useState<DraftSegment[]>(() => [
    makeSegment(params.prefill ? String(params.prefill) : ""),
  ]);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [pickerSegIdx, setPickerSegIdx] = useState<number | null>(
    params.attach === "1" && !isEdit ? 0 : null,
  );
  const [catalogQuery, setCatalogQuery] = useState("");
  const [debouncedCatalogQuery, setDebouncedCatalogQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCatalogQuery(catalogQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [catalogQuery]);

  useEffect(() => {
    if (!reelMode) return;
    const timer = setTimeout(() => {
      const node = reelBtnRef.current ? findNodeHandle(reelBtnRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 450);
    return () => clearTimeout(timer);
  }, [reelMode]);

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;
  const railColor = colors.threadRail;

  const homeCatalogQ = useQuery({
    queryKey: ["compose-catalog-default"],
    queryFn: async () =>
      (
        await apiRequest<{
          featuredProducts: ProductCardDTO[];
          featuredServices: ServiceCardDTO[];
        }>("/v1/catalog/home", { auth: false })
      ).data,
    enabled: pickerSegIdx !== null && Boolean(userId),
  });

  const searchCatalogQ = useQuery({
    queryKey: ["compose-catalog-search", debouncedCatalogQuery],
    queryFn: async () =>
      (
        await apiRequest<{
          products: ProductCardDTO[];
          services: ServiceCardDTO[];
        }>(`/v1/catalog/search?q=${encodeURIComponent(debouncedCatalogQuery)}`, { auth: false })
      ).data,
    enabled: pickerSegIdx !== null && debouncedCatalogQuery.length >= 2 && Boolean(userId),
  });

  const uploadImgMut = useMutation({
    mutationFn: async (segIdx: number) => {
      const target = segments[segIdx];
      if (!target) return null;
      if (target.media.length >= 4) {
        throw new Error("Maksimal 4 foto per segmen utas.");
      }
      const picked = await pickImageAsBase64(3 * 1024 * 1024);
      if (!picked) return null;
      const uploaded = (
        await apiRequest<{ path: string; url: string | null }>("/v1/teras/upload-image", {
          method: "POST",
          body: { base64: picked.base64 },
        })
      ).data;
      if (!uploaded.url) return null;
      return { segIdx, item: { path: uploaded.path, previewUrl: uploaded.url } };
    },
    onSuccess: (res) => {
      if (!res) return;
      setSegments((prev) =>
        prev.map((seg, i) =>
          i === res.segIdx ? { ...seg, media: [...seg.media, res.item] } : seg,
        ),
      );
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengunggah foto",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const uploadReelMut = useMutation({
    mutationFn: async (segIdx: number) => {
      if (Platform.OS === "web") {
        throw new Error("Unggah video Reels tersedia di aplikasi Android.");
      }
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        throw new Error("Izin galeri diperlukan untuk memilih video Reels.");
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        allowsEditing: false,
        quality: 0.9,
      });
      if (picked.canceled || !picked.assets?.[0]) return null;
      const asset = picked.assets[0];
      const info = await FileSystem.getInfoAsync(asset.uri);
      const sizeBytes =
        info.exists && "size" in info && typeof info.size === "number"
          ? info.size
          : (asset.fileSize ?? 0);
      if (sizeBytes <= 0 || sizeBytes > 30 * 1024 * 1024) {
        throw new Error("Ukuran video maksimal 30 MB.");
      }
      const mimeType =
        asset.mimeType === "video/webm" || asset.uri.toLowerCase().endsWith(".webm")
          ? "video/webm"
          : "video/mp4";
      const durationSec =
        asset.duration && asset.duration > 0
          ? Math.max(1, Math.min(180, Math.round(asset.duration / 1000)))
          : null;

      const pillId = startActionPill("Mengunggah video Reels...");
      try {
        const prepared = (
          await apiRequest<{ signedUrl: string; videoUrl: string }>(
            "/v1/teras/reels/prepare-upload",
            {
              method: "POST",
              body: { mimeType, sizeBytes },
            },
          )
        ).data;

        const uploadRes = await FileSystem.uploadAsync(prepared.signedUrl, asset.uri, {
          httpMethod: "PUT",
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: { "Content-Type": mimeType },
        });
        if (uploadRes.status < 200 || uploadRes.status >= 300) {
          throw new Error("Gagal mengirim berkas video ke server.");
        }
        completeActionPill(pillId, "Video Reels siap diterbitkan");
        return {
          segIdx,
          reel: {
            videoUrl: prepared.videoUrl,
            durationSec,
            fileName: asset.fileName ?? "klip-reels.mp4",
          },
        };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      setSegments((prev) =>
        prev.map((seg, i) => (i === res.segIdx ? { ...seg, reel: res.reel } : seg)),
      );
    },
  });

  const postMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill(isEdit ? "Menyimpan perubahan..." : "Menerbitkan utas...");
      try {
        if (isEdit && params.editId) {
          const firstBody = segments[0]?.body.trim() ?? "";
          await apiRequest(`/v1/teras/posts/${params.editId}`, {
            method: "PATCH",
            body: { body: firstBody },
          });
          return { count: 1, pillId };
        }

        const validSegments = segments.filter((s) => s.body.trim().length > 0);
        if (validSegments.length === 0) {
          throw new Error("Tuliskan isi utas terlebih dahulu.");
        }

        let prevPostId: string | null = null;
        for (const seg of validSegments) {
          const created: { id: string } = (
            await apiRequest<{ id: string }>("/v1/teras/posts", {
              method: "POST",
              body: {
                body: seg.body.trim(),
                ...(prevPostId ? { parentId: prevPostId } : {}),
                attachedProductId: seg.attached?.kind === "product" ? seg.attached.item.id : null,
                attachedServiceId: seg.attached?.kind === "service" ? seg.attached.item.id : null,
                ...(seg.reel
                  ? {
                      postKind: "reel",
                      videoUrl: seg.reel.videoUrl,
                      videoDurationSec: seg.reel.durationSec,
                    }
                  : {}),
                ...(seg.media.length > 0
                  ? {
                      media: seg.media.map((m) => ({
                        url: m.path,
                        alt: "",
                      })),
                    }
                  : {}),
              },
            })
          ).data;
          prevPostId = created.id;
        }
        return { count: validSegments.length, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onError: () => {
      hapticError();
    },
    onSuccess: (res) => {
      hapticSuccess();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      if (params.editId) {
        void queryClient.invalidateQueries({ queryKey: ["teras-thread", params.editId] });
      }
      completeActionPill(
        res.pillId,
        isEdit
          ? "Utas diperbarui"
          : res.count > 1
            ? `${res.count} utas berantai diterbitkan`
            : "Utas diterbitkan",
      );
      router.back();
    },
  });

  const updateSegmentBody = useCallback((idx: number, nextBody: string) => {
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, body: nextBody } : s)));
  }, []);

  const handleAddSegment = useCallback(() => {
    if (isEdit || segments.length >= MAX_SEGMENTS) return;
    const last = segments[segments.length - 1];
    if (!last || !last.body.trim()) return;
    setSegments((prev) => [...prev, makeSegment("")]);
    setActiveSegIdx(segments.length);
  }, [isEdit, segments]);

  const handleRemoveSegment = useCallback((idx: number) => {
    setSegments((prev) => prev.filter((_, i) => i !== idx));
    setPickerSegIdx((cur) => (cur === idx ? null : cur));
    setActiveSegIdx((cur) => Math.max(0, cur - 1));
  }, []);

  const isDirty =
    segments.length > 1 ||
    segments.some(
      (s) =>
        s.body.trim() !== initialPrefill ||
        s.media.length > 0 ||
        s.reel !== null ||
        s.attached !== null,
    );
  const isPosting = postMut.isPending;

  const requestClose = useCallback(() => {
    if (isPosting) return true;
    if (!isDirty) {
      router.back();
      return true;
    }
    confirmDialog({
      title: isEdit ? "Buang perubahan?" : "Buang draf utas?",
      message: isEdit
        ? "Perubahan yang belum disimpan akan hilang."
        : "Tulisan, foto, video, dan lampiran yang belum diterbitkan akan hilang.",
      confirmLabel: "Buang",
      cancelLabel: "Lanjut menulis",
      destructive: true,
      onConfirm: () => router.back(),
    });
    return true;
  }, [isDirty, isEdit, isPosting]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", requestClose);
    return () => sub.remove();
  }, [requestClose]);

  const closePicker = useCallback(() => setPickerSegIdx(null), []);

  const attachChoice = useCallback(
    (choice: AttachedChoice) => {
      if (pickerSegIdx === null) return;
      hapticLight();
      setSegments((prev) =>
        prev.map((s, i) => (i === pickerSegIdx ? { ...s, attached: choice } : s)),
      );
      setPickerSegIdx(null);
    },
    [pickerSegIdx],
  );

  if (!userId) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <View style={[styles.topBar, { borderBottomColor: monoBorder }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Batal"
            onPress={() => router.back()}
            style={styles.cancelBtn}
          >
            <Text style={[styles.cancelText, { color: monoFg }]}>Batal</Text>
          </Pressable>
          <Text style={[styles.topTitle, { color: monoFg }]}>Utas baru</Text>
          <View style={styles.cancelBtn} />
        </View>
        <SignInGate
          icon={<MessageSquarePlus size={26} color={colors.brandInk} />}
          title="Masuk untuk Menulis di Teras"
          description="Masuk ke akun Ebrystore Anda untuk membagikan utas, foto karya, atau melampirkan produk dan jasa."
        />
      </SafeAreaView>
    );
  }

  const displayAuthor =
    bootstrap?.user.handle || bootstrap?.user.fullName || "akun_saya";
  const authorInitial = ((bootstrap?.user.fullName ?? displayAuthor)[0] ?? "E").toUpperCase();
  const hasPublishableBody = segments.some((s) => s.body.trim().length > 0);
  const postDisabled =
    !hasPublishableBody || uploadImgMut.isPending || uploadReelMut.isPending || postMut.isPending;
  const canAppendSegment =
    !isEdit &&
    segments.length < MAX_SEGMENTS &&
    Boolean(segments[segments.length - 1]?.body.trim());

  const searchingCatalog = debouncedCatalogQuery.length >= 2;
  const catalogQ = searchingCatalog ? searchCatalogQ : homeCatalogQ;
  const catalogPending =
    catalogQ.isLoading || catalogQuery.trim() !== debouncedCatalogQuery;
  const products = (
    searchingCatalog
      ? (searchCatalogQ.data?.products ?? [])
      : (homeCatalogQ.data?.featuredProducts ?? [])
  ).slice(0, 6);
  const services = (
    searchingCatalog
      ? (searchCatalogQ.data?.services ?? [])
      : (homeCatalogQ.data?.featuredServices ?? [])
  ).slice(0, 4);

  if (composerKind === "story" && !isEdit) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={[styles.safe, { backgroundColor: "#0D0F13" }]}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1, backgroundColor: "#0D0F13" }}
        >
          <StoryComposerPanel onClose={requestClose} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        {/* Header Light Mode (Referensi Row 2 Screen 1): Batal | BUAT | Terbitkan */}
        <View style={[styles.topBar, { borderBottomColor: monoBorder }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isEdit ? "Batal mengedit utas" : "Batal"}
            onPress={requestClose}
            style={styles.cancelBtn}
          >
            <Text style={[styles.cancelText, { color: colors.foreground }]}>Batal</Text>
          </Pressable>
          <Text style={[styles.topTitle, { color: monoFg, letterSpacing: 0.6 }]}>
            {isEdit ? "EDIT UTAS" : "BUAT"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isEdit ? "Simpan perubahan" : "Terbitkan kiriman"}
            accessibilityState={{ disabled: postDisabled, busy: postMut.isPending }}
            disabled={postDisabled}
            onPress={() => {
              hapticLight();
              postMut.mutate();
            }}
            style={({ pressed }) => [
              {
                minWidth: 74,
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: RADIUS.full,
                backgroundColor: colors.primary,
                alignItems: "center",
                justifyContent: "center",
                opacity: postDisabled ? 0.35 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {postMut.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Text
                style={{
                  fontFamily: FONTS.bodyBold,
                  fontSize: 12.5,
                  color: colors.primaryForeground,
                }}
              >
                {isEdit ? "Simpan" : "Terbitkan"}
              </Text>
            )}
          </Pressable>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {reelMode ? (
            <View
              style={[
                styles.reelHint,
                { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
              ]}
            >
              <Film size={18} color={colors.brandInk} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[styles.reelHintTitle, { color: colors.foreground }]}>
                  Utas ini akan terbit sebagai Reels
                </Text>
                <Text style={[styles.reelHintText, { color: colors.mutedForeground }]}>
                  Pilih video dari galeri lewat ikon video di bawah kolom teks (maksimal 30 MB, hingga 3
                  menit), lalu tulis keterangannya.
                </Text>
              </View>
            </View>
          ) : null}
          {segments.map((seg, idx) => {
            const isUploadingThis = uploadImgMut.isPending && uploadImgMut.variables === idx;
            const isUploadingReel = uploadReelMut.isPending && uploadReelMut.variables === idx;
            const highlightReel = reelMode && idx === 0 && !seg.reel;
            const showRailDown = !isEdit || idx < segments.length - 1;

            return (
              <View key={seg.key} style={styles.segmentRow}>
                {/* Rel Kiri: Avatar + Garis Penghubung Vertikal */}
                <View style={styles.railCol}>
                  <View
                    style={[
                      styles.avatar,
                      { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                    ]}
                  >
                    {bootstrap?.user.avatarUrl ? (
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.avatarInit, { color: monoFg }]}>{authorInitial}</Text>
                    )}
                  </View>
                  {showRailDown ? (
                    <View style={[styles.railLine, { backgroundColor: railColor }]} />
                  ) : null}
                </View>

                {/* Konten Segmen Kanan */}
                <View style={styles.segmentBodyCol}>
                  <View style={styles.segmentHead}>
                    <Text style={[styles.username, { color: monoFg }]} numberOfLines={1}>
                      {displayAuthor}
                    </Text>
                    {idx > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Hapus segmen utas"
                        hitSlop={14}
                        onPress={() => {
                          hapticTick();
                          handleRemoveSegment(idx);
                        }}
                      >
                        <X size={16} color={monoMuted} />
                      </Pressable>
                    ) : null}
                  </View>

                  <TextInput
                    autoFocus={
                      idx === activeSegIdx && pickerSegIdx === null && !highlightReel
                    }
                    multiline
                    maxLength={1000}
                    value={seg.body}
                    onFocus={() => setActiveSegIdx(idx)}
                    onChangeText={(txt) => updateSegmentBody(idx, txt)}
                    placeholder={
                      idx === 0
                        ? "Apa yang baru?"
                        : "Tambahkan lanjutan utas..."
                    }
                    placeholderTextColor={monoMuted}
                    style={[styles.borderlessInput, { color: monoFg }]}
                  />

                  {/* Pratinjau Foto Segmen */}
                  {seg.media.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.mediaRow}
                    >
                      {seg.media.map((m, mIdx) => (
                        <View
                          key={m.path}
                          style={[styles.mediaPreviewWrap, { borderColor: monoBorder }]}
                        >
                          <Image
                            source={{ uri: m.previewUrl }}
                            style={styles.fillImg}
                            contentFit="cover"
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Hapus foto"
                            hitSlop={11}
                            onPress={() =>
                              setSegments((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? { ...s, media: s.media.filter((_, k) => k !== mIdx) }
                                    : s,
                                ),
                              )
                            }
                            style={[
                              styles.mediaRemoveBtn,
                              { backgroundColor: colors.card, borderColor: monoBorder },
                            ]}
                          >
                            <X size={12} color={colors.foreground} />
                          </Pressable>
                        </View>
                      ))}
                    </ScrollView>
                  ) : null}

                  {/* Pratinjau Produk / Jasa Terlampir */}
                  {seg.attached ? (
                    <View
                      style={[
                        styles.attachedCard,
                        { backgroundColor: surfaceBg, borderColor: monoBorder },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11, color: monoMuted }}>
                          {seg.attached.kind === "product" ? "Produk digital" : "Jasa seller"} ·{" "}
                          {seg.attached.item.storeName}
                        </Text>
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: monoFg }}>
                          {seg.attached.item.name}
                        </Text>
                        <Text
                          style={[
                            TYPOGRAPHY.tabular,
                            { fontFamily: FONTS.bodyBold, fontSize: 13, color: monoFg },
                          ]}
                        >
                          {formatIDR(
                            seg.attached.kind === "product"
                              ? (seg.attached.item.discountPrice ?? seg.attached.item.price)
                              : seg.attached.item.price,
                          )}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Lepas lampiran"
                        onPress={() =>
                          setSegments((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, attached: null } : s)),
                          )
                        }
                        style={styles.removeBtn}
                      >
                        <X size={16} color={monoMuted} />
                      </Pressable>
                    </View>
                  ) : null}

                  {seg.reel ? (
                    <View
                      style={[
                        styles.attachedCard,
                        { backgroundColor: surfaceBg, borderColor: monoBorder, marginBottom: 8 },
                      ]}
                    >
                      <Film size={16} color={monoFg} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: monoFg }} numberOfLines={1}>
                          Klip Reels · {seg.reel.fileName}
                        </Text>
                        <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: monoMuted }}>
                          {seg.reel.durationSec ? `Durasi ${seg.reel.durationSec} detik` : "Siap diputar di tab Reels"}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Lepas video Reels"
                        onPress={() =>
                          setSegments((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, reel: null } : s)),
                          )
                        }
                        style={styles.removeBtn}
                      >
                        <X size={16} color={monoMuted} />
                      </Pressable>
                    </View>
                  ) : null}

                  {/* Bilah Ikon Ringkas Monokrom ala Meta Threads */}
                  <View style={styles.iconToolbar}>
                    {!isEdit ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Unggah foto"
                          disabled={isUploadingThis || seg.media.length >= 4}
                          onPress={() => {
                            hapticTick();
                            uploadImgMut.mutate(idx);
                          }}
                          style={[styles.iconAction, seg.media.length >= 4 && { opacity: 0.4 }]}
                        >
                          {isUploadingThis ? (
                            <ActivityIndicator size="small" color={monoMuted} />
                          ) : (
                            <ImagePlus size={19} color={monoMuted} strokeWidth={1.8} />
                          )}
                        </Pressable>

                        <Pressable
                          ref={idx === 0 ? reelBtnRef : undefined}
                          accessibilityRole="button"
                          accessibilityLabel={
                            highlightReel
                              ? "Pilih video untuk Reels"
                              : "Unggah video Klip Reels"
                          }
                          disabled={uploadReelMut.isPending}
                          onPress={() => {
                            hapticTick();
                            uploadReelMut.mutate(idx);
                          }}
                          style={[
                            styles.iconAction,
                            highlightReel && {
                              backgroundColor: colors.brandInkSoft,
                              borderColor: colors.brandInk,
                              borderWidth: 1.5,
                              borderRadius: RADIUS.full,
                            },
                          ]}
                        >
                          {isUploadingReel ? (
                            <ActivityIndicator size="small" color={monoMuted} />
                          ) : (
                            <Film
                              size={19}
                              color={highlightReel ? colors.brandInk : seg.reel ? monoFg : monoMuted}
                              strokeWidth={seg.reel || highlightReel ? 2.15 : 1.8}
                            />
                          )}
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Lampirkan produk atau jasa"
                          onPress={() => {
                            hapticTick();
                            setPickerSegIdx((cur) => (cur === idx ? null : idx));
                          }}
                          style={styles.iconAction}
                        >
                          <ShoppingBag
                            size={19}
                            color={pickerSegIdx === idx || seg.attached ? monoFg : monoMuted}
                            strokeWidth={pickerSegIdx === idx || seg.attached ? 2.15 : 1.8}
                          />
                        </Pressable>
                      </>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Tambahkan tagar dicari"
                      onPress={() => {
                        hapticTick();
                        updateSegmentBody(
                          idx,
                          seg.body.includes("#dicari")
                            ? seg.body
                            : `${seg.body}${seg.body && !seg.body.endsWith(" ") ? " " : ""}#dicari `,
                        );
                      }}
                      style={styles.iconAction}
                    >
                      <Hash size={18} color={monoMuted} strokeWidth={1.85} />
                    </Pressable>

                    {seg.body.length > 0 ? (
                      <Text
                        style={[
                          styles.charCount,
                          TYPOGRAPHY.tabular,
                          {
                            color:
                              seg.body.length > 900 ? colors.destructive : monoMuted,
                          },
                        ]}
                      >
                        {1000 - seg.body.length}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })}

          {/* Baris "Tambahkan ke utas" dengan Mini-Avatar Pudar khas Meta Threads */}
          {!isEdit && segments.length < MAX_SEGMENTS ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tambahkan bagian lanjutan ke utas"
              disabled={!canAppendSegment}
              onPress={() => {
                hapticTick();
                handleAddSegment();
              }}
              style={[styles.addChainRow, { opacity: canAppendSegment ? 1 : 0.42 }]}
            >
              <View style={styles.railCol}>
                <View
                  style={[
                    styles.miniAvatar,
                    { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                  ]}
                >
                  {bootstrap?.user.avatarUrl ? (
                    <Image
                      source={{ uri: bootstrap.user.avatarUrl }}
                      style={styles.fillImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.miniAvatarInit, { color: monoFg }]}>{authorInitial}</Text>
                  )}
                </View>
              </View>
              <Text style={[styles.addChainLabel, { color: monoMuted }]}>
                Tambahkan ke utas
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {/* Signature Bottom Switcher `[POST | STORY]` tepat di atas keyboard (persis referensi) */}
        {!isEdit ? (
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: colors.terasCanvas,
                borderTopColor: monoBorder,
                justifyContent: "center",
              },
            ]}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                borderRadius: RADIUS.full,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: monoBorder,
                padding: 3,
                gap: 4,
              }}
            >
              {(
                [
                  { id: "post", label: "POST" },
                  { id: "story", label: "STORY" },
                ] as const
              ).map((tabItem) => {
                const active = composerKind === tabItem.id;
                return (
                  <Pressable
                    key={tabItem.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      hapticTick();
                      setComposerKind(tabItem.id);
                    }}
                    style={{
                      paddingHorizontal: 22,
                      paddingVertical: 7,
                      borderRadius: RADIUS.full,
                      backgroundColor: active ? colors.primary : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: FONTS.bodyBold,
                        fontSize: 12,
                        letterSpacing: 0.6,
                        color: active ? colors.primaryForeground : monoMuted,
                      }}
                    >
                      {tabItem.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>

      <SocialBottomSheet
        visible={pickerSegIdx !== null && !isEdit}
        onClose={closePicker}
        title="Lampirkan produk atau jasa"
        keyboardAware
        maxHeightRatio={0.8}
      >
        <View style={styles.pickerBody}>
          <View
            style={[
              styles.pickerSearch,
              { backgroundColor: colors.surface, borderColor: monoBorder },
            ]}
          >
            <Search size={16} color={monoMuted} />
            <TextInput
              value={catalogQuery}
              onChangeText={setCatalogQuery}
              placeholder="Cari produk atau jasa..."
              placeholderTextColor={monoMuted}
              accessibilityLabel="Cari produk atau jasa untuk dilampirkan"
              returnKeyType="search"
              style={[styles.pickerSearchInput, { color: monoFg }]}
            />
            {catalogQuery ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hapus kata kunci"
                hitSlop={12}
                onPress={() => setCatalogQuery("")}
              >
                <X size={16} color={monoMuted} />
              </Pressable>
            ) : null}
          </View>

          {catalogQ.isError ? (
            <ErrorState
              title="Katalog belum bisa dimuat"
              description="Periksa koneksi Anda lalu coba lagi."
              onRetry={() => void catalogQ.refetch()}
            />
          ) : catalogPending ? (
            <InlineLoader label="Memuat katalog..." />
          ) : products.length + services.length === 0 ? (
            <EmptyState
              title={searchingCatalog ? "Tidak ada yang cocok" : "Belum ada pilihan"}
              description={
                searchingCatalog
                  ? `Tidak ada produk atau jasa untuk "${debouncedCatalogQuery}".`
                  : "Ketik nama produk atau jasa untuk mencarinya."
              }
            />
          ) : (
            <View>
              {products.map((p) => (
                <Pressable
                  key={`p-${p.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Lampirkan produk ${p.name}`}
                  onPress={() => attachChoice({ kind: "product", item: p })}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    { borderTopColor: monoBorder },
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <Package size={17} color={monoMuted} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: monoFg }}
                      numberOfLines={1}
                    >
                      {p.name}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.body, fontSize: 12, color: monoMuted },
                      ]}
                      numberOfLines={1}
                    >
                      {p.storeName} · {formatIDR(p.discountPrice ?? p.price)}
                    </Text>
                  </View>
                </Pressable>
              ))}
              {services.map((sv) => (
                <Pressable
                  key={`s-${sv.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Lampirkan jasa ${sv.name}`}
                  onPress={() => attachChoice({ kind: "service", item: sv })}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    { borderTopColor: monoBorder },
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <Briefcase size={17} color={monoMuted} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: monoFg }}
                      numberOfLines={1}
                    >
                      {sv.name}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.body, fontSize: 12, color: monoMuted },
                      ]}
                      numberOfLines={1}
                    >
                      Jasa · {sv.storeName} · {formatIDR(sv.price)}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </SocialBottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cancelBtn: {
    minWidth: 64,
    height: 44,
    justifyContent: "center",
  },
  cancelText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 15,
  },
  topTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16,
  },
  scrollContent: {
    paddingHorizontal: SPACING.block,
    paddingTop: 16,
    paddingBottom: 28,
  },
  segmentRow: {
    flexDirection: "row",
    gap: 12,
  },
  railCol: {
    width: 40,
    alignItems: "center",
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fillImg: { width: "100%", height: "100%" },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  railLine: {
    width: 2,
    flex: 1,
    minHeight: 28,
    marginVertical: 7,
    borderRadius: 1,
  },
  segmentBodyCol: {
    flex: 1,
    paddingBottom: 16,
    gap: 6,
  },
  segmentHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  username: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  borderlessInput: {
    minHeight: 46,
    fontFamily: FONTS.body,
    fontSize: 15.5,
    lineHeight: 22,
    textAlignVertical: "top",
    paddingVertical: 2,
  },
  mediaRow: {
    gap: 8,
    paddingVertical: 4,
  },
  mediaPreviewWrap: {
    width: 108,
    height: 108,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    position: "relative",
  },
  mediaRemoveBtn: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  attachedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    marginTop: 2,
  },
  removeBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  iconToolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 4,
  },
  iconAction: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  charCount: {
    marginLeft: "auto",
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  pickerBody: {
    paddingHorizontal: 14,
    paddingBottom: 8,
    gap: 8,
  },
  pickerSearch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  pickerSearchInput: {
    flex: 1,
    minHeight: 44,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 4,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  reelHint: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  reelHintTitle: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  reelHintText: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  addChainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 44,
    paddingVertical: 4,
  },
  miniAvatar: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  miniAvatarInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9,
  },
  addChainLabel: {
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  policyText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  postPillBtn: {
    minWidth: 88,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  postPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
});
