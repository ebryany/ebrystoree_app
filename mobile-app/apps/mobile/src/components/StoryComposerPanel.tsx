import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import { Image } from "expo-image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlignCenter,
  AlignLeft,
  BarChart3,
  Briefcase,
  Check,
  Film,
  Globe,
  ImagePlus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Ticket,
  Trash2,
  Users,
  X,
} from "lucide-react-native";
import {
  DEFAULT_STORY_TEXT_STYLE,
  STORY_CANVAS_PRESETS,
  STORY_MAX_CAPTION_CHARS,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_TEXT_CHARS,
  STORY_MAX_VIDEO_BYTES,
  STORY_MAX_VIDEO_DURATION_SEC,
  formatIDR,
  getStoryCanvasPreset,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
  type StoryAudienceDTO,
  type StoryMediaTypeDTO,
  type StoryStickerDTO,
  type StoryTextStyleDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { supabase } from "../services/supabase";
import { hapticError, hapticSuccess, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { pickImageAsBase64 } from "../utils/pickImageBase64";
import {
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";
import { StoryCanvasTextIconSvg } from "./TerasStoryRingSvg";

type AttachedChoice =
  | { kind: "product"; item: ProductCardDTO }
  | { kind: "service"; item: ServiceCardDTO };

export function StoryComposerPanel({ onPublished }: { onPublished?: () => void }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const [format, setFormat] = useState<StoryMediaTypeDTO>("image");
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<StoryAudienceDTO>("public");
  const [textStyle, setTextStyle] = useState<StoryTextStyleDTO>(DEFAULT_STORY_TEXT_STYLE);

  const [localUri, setLocalUri] = useState<string | null>(null);
  const [mediaPath, setMediaPath] = useState<string | null>(null);
  const [mediaMime, setMediaMime] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState(15);
  const [uploading, setUploading] = useState(false);

  const [stickerTab, setStickerTab] = useState<"none" | "commerce" | "poll" | "voucher">("none");
  const [attached, setAttached] = useState<AttachedChoice | null>(null);
  const [catalogQ, setCatalogQ] = useState("");
  const [catalogKind, setCatalogKind] = useState<"product" | "service">("product");

  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);

  const [voucherEnabled, setVoucherEnabled] = useState(false);
  const [voucherTitle, setVoucherTitle] = useState("");
  const [voucherCode, setVoucherCode] = useState("");

  const [publishing, setPublishing] = useState(false);

  const productsQuery = useQuery({
    queryKey: ["story-picker-products", catalogQ.trim()],
    queryFn: async () => {
      const qs = catalogQ.trim() ? `?q=${encodeURIComponent(catalogQ.trim())}&limit=16` : "?limit=16";
      return (await apiRequest<ProductCardDTO[]>(`/v1/catalog/products${qs}`, { auth: false })).data;
    },
    enabled: stickerTab === "commerce" && catalogKind === "product",
    staleTime: 30_000,
  });

  const servicesQuery = useQuery({
    queryKey: ["story-picker-services", catalogQ.trim()],
    queryFn: async () => {
      const qs = catalogQ.trim() ? `?q=${encodeURIComponent(catalogQ.trim())}` : "";
      return (await apiRequest<ServiceCardDTO[]>(`/v1/catalog/services${qs}`, { auth: false })).data;
    },
    enabled: stickerTab === "commerce" && catalogKind === "service",
    staleTime: 30_000,
  });

  function clearMedia() {
    setLocalUri(null);
    setMediaPath(null);
    setMediaMime(null);
    setVideoDurationSec(15);
  }

  function switchFormat(next: StoryMediaTypeDTO) {
    if (next === format) return;
    hapticTick();
    clearMedia();
    setFormat(next);
  }

  async function handlePickPhoto() {
    hapticTick();
    try {
      const picked = await pickImageAsBase64(STORY_MAX_IMAGE_BYTES);
      if (!picked) return;
      setLocalUri(picked.uri);
      setMediaPath(null);
      setUploading(true);
      const res = (
        await apiRequest<{ mediaPath: string; mediaMime: string }>("/v1/stories/upload-image", {
          method: "POST",
          body: { base64: picked.base64 },
        })
      ).data;
      setMediaPath(res.mediaPath);
      setMediaMime(res.mediaMime);
      hapticSuccess();
    } catch (err) {
      clearMedia();
      hapticError();
      showToast({ title: toSafeUiErrorMessage(err, "Gagal mengunggah foto Story."), kind: "error" });
    } finally {
      setUploading(false);
    }
  }

  async function handlePickVideo() {
    hapticTick();
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast({ title: "Izinkan akses galeri untuk memilih video.", kind: "info" });
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        allowsEditing: false,
        quality: 0.8,
        videoMaxDuration: STORY_MAX_VIDEO_DURATION_SEC,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const durSec = asset.duration ? Math.round(asset.duration / 1000) : 15;
      if (durSec > STORY_MAX_VIDEO_DURATION_SEC + 1) {
        showToast({
          title: `Durasi video maksimal ${STORY_MAX_VIDEO_DURATION_SEC} detik.`,
          kind: "error",
        });
        return;
      }

      const info = await FileSystem.getInfoAsync(asset.uri);
      const sizeBytes = info.exists && "size" in info ? Number(info.size ?? 0) : 0;
      if (sizeBytes > STORY_MAX_VIDEO_BYTES) {
        showToast({ title: "Ukuran video Story maksimal 15 MB.", kind: "error" });
        return;
      }

      const mimeType: "video/mp4" | "video/webm" =
        asset.mimeType === "video/webm" ? "video/webm" : "video/mp4";

      setLocalUri(asset.uri);
      setMediaPath(null);
      setUploading(true);

      const prep = (
        await apiRequest<{
          bucket: string;
          mediaPath: string;
          token: string;
          mediaMime: string;
        }>("/v1/stories/prepare-video", {
          method: "POST",
          body: { mimeType, sizeBytes: Math.max(1024, sizeBytes || 1024 * 256) },
        })
      ).data;

      const fileRes = await fetch(asset.uri);
      const blob = await fileRes.blob();
      const { error: upErr } = await supabase.storage
        .from(prep.bucket)
        .uploadToSignedUrl(prep.mediaPath, prep.token, blob, { contentType: prep.mediaMime });

      if (upErr) throw new Error("Gagal mengunggah video Story ke penyimpanan.");

      setMediaPath(prep.mediaPath);
      setMediaMime(prep.mediaMime);
      setVideoDurationSec(Math.min(STORY_MAX_VIDEO_DURATION_SEC, Math.max(3, durSec)));
      hapticSuccess();
    } catch (err) {
      clearMedia();
      hapticError();
      showToast({ title: toSafeUiErrorMessage(err, "Gagal mengunggah video Story."), kind: "error" });
    } finally {
      setUploading(false);
    }
  }

  async function handlePublishStory() {
    if (publishing || uploading) return;
    const trimmed = caption.trim();
    if (format === "text" && trimmed.length < 1) {
      showToast({ title: "Tulis teks Story terlebih dahulu.", kind: "info" });
      return;
    }
    if ((format === "image" || format === "video") && !mediaPath) {
      showToast({
        title: format === "video" ? "Pilih video Story terlebih dahulu." : "Pilih foto Story terlebih dahulu.",
        kind: "info",
      });
      return;
    }

    const stickers: StoryStickerDTO[] = [];
    if (pollEnabled) {
      const opts = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
      if (pollQuestion.trim().length < 2 || opts.length < 2) {
        showToast({ title: "Lengkapi pertanyaan & minimal 2 opsi polling.", kind: "info" });
        return;
      }
      stickers.push({ type: "poll", question: pollQuestion.trim(), options: opts });
    }
    if (voucherEnabled) {
      if (voucherTitle.trim().length < 2 || voucherCode.trim().length < 2) {
        showToast({ title: "Lengkapi judul & kode voucher.", kind: "info" });
        return;
      }
      stickers.push({
        type: "voucher",
        title: voucherTitle.trim(),
        code: voucherCode.trim().toUpperCase(),
      });
    }

    setPublishing(true);
    const pillId = startActionPill("Menerbitkan Story...");
    try {
      await apiRequest<{ storyId: string }>("/v1/stories", {
        method: "POST",
        body: {
          storyType: format,
          mediaPath: format === "text" ? null : mediaPath,
          mediaMime: format === "text" ? null : mediaMime,
          durationSec: format === "video" ? videoDurationSec : undefined,
          caption: trimmed,
          textStyle: format === "text" ? textStyle : null,
          stickers,
          attachedProductId: attached?.kind === "product" ? attached.item.id : null,
          attachedServiceId: attached?.kind === "service" ? attached.item.id : null,
          audience: audience === "followers" ? "followers" : "public",
        },
      });
      completeActionPill(pillId, "Story diterbitkan (24 jam)");
      hapticSuccess();
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: ["creator-stories", userId] });
      }
      onPublished?.();
      router.back();
    } catch (err) {
      failActionPill(pillId, toSafeUiErrorMessage(err, "Story gagal diterbitkan."));
      hapticError();
    } finally {
      setPublishing(false);
    }
  }

  const preset = getStoryCanvasPreset(textStyle.preset);
  const maxChars = format === "text" ? STORY_MAX_TEXT_CHARS : STORY_MAX_CAPTION_CHARS;
  const canSubmit =
    !uploading && !publishing && (format === "text" ? caption.trim().length > 0 : Boolean(mediaPath));

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Format Segmented Control */}
      <View style={[styles.segRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {(
          [
            { id: "image", label: "Foto", Icon: ImagePlus },
            { id: "video", label: "Video 30d", Icon: Film },
            { id: "text", label: "Kanvas Teks", Icon: StoryCanvasTextIconSvg },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = format === id;
          return (
            <Pressable
              key={id}
              onPress={() => switchFormat(id)}
              style={[
                styles.segBtn,
                active && { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Icon size={15} color={active ? colors.brandInk : colors.mutedForeground} />
              <Text
                style={[
                  styles.segLabel,
                  { color: active ? colors.foreground : colors.mutedForeground },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Pratinjau 9:16 Ringkas */}
      <View style={styles.previewWrap}>
        <View
          style={[
            styles.previewStage,
            {
              backgroundColor: format === "text" ? preset.bgHex : "#111518",
              borderColor: colors.border,
            },
          ]}
        >
          {format === "text" ? (
            <View
              style={[
                styles.textPreviewInner,
                { alignItems: textStyle.align === "left" ? "flex-start" : "center" },
              ]}
            >
              <Text
                style={{
                  color: preset.textHex,
                  textAlign: textStyle.align === "left" ? "left" : "center",
                  fontFamily:
                    textStyle.font === "mono"
                      ? FONTS.monoSemi
                      : textStyle.font === "sans"
                        ? FONTS.bodySemi
                        : FONTS.displayBold,
                  fontSize: textStyle.font === "mono" ? 14 : 17,
                  lineHeight: 24,
                }}
              >
                {caption.trim() || "Tulis pembaruan singkat, stok baru, atau promo hari ini..."}
              </Text>
            </View>
          ) : localUri ? (
            format === "video" ? (
              <View style={styles.videoReadyBox}>
                <Film size={28} color="#4CD4C0" />
                <Text style={styles.videoReadyTitle}>Video siap tayang</Text>
                <Text style={[styles.videoReadySub, TYPOGRAPHY.tabular]}>
                  Durasi {videoDurationSec} detik
                </Text>
              </View>
            ) : (
              <Image source={{ uri: localUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            )
          ) : (
            <Pressable
              onPress={() => (format === "video" ? void handlePickVideo() : void handlePickPhoto())}
              style={styles.pickEmptyBtn}
            >
              {format === "video" ? (
                <Film size={26} color="rgba(255,255,255,0.8)" />
              ) : (
                <ImagePlus size={26} color="rgba(255,255,255,0.8)" />
              )}
              <Text style={styles.pickEmptyTitle}>
                {format === "video" ? "Ketuk pilih video" : "Ketuk pilih foto"}
              </Text>
              <Text style={styles.pickEmptySub}>
                {format === "video" ? "MP4/WebM maks. 30 dtk" : "JPG/PNG/WEBP maks. 3 MB"}
              </Text>
            </Pressable>
          )}

          {/* Header avatar pratinjau */}
          <View pointerEvents="none" style={styles.previewHead}>
            <View style={styles.previewBar} />
            <Text style={styles.previewAuthor} numberOfLines={1}>
              {bootstrap?.user.fullName || "Story Anda"} · 24 jam
            </Text>
          </View>

          {uploading ? (
            <View style={styles.uploadMask}>
              <ActivityIndicator color="#FFFFFF" />
              <Text style={styles.uploadMaskText}>Mengunggah...</Text>
            </View>
          ) : null}
        </View>

        {/* Tombol pilih/ganti media di samping pratinjau */}
        {format !== "text" ? (
          <View style={styles.mediaBtnsRow}>
            <Pressable
              disabled={uploading}
              onPress={() => (format === "video" ? void handlePickVideo() : void handlePickPhoto())}
              style={[styles.mediaBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              {format === "video" ? (
                <Film size={15} color={colors.brandInk} />
              ) : (
                <ImagePlus size={15} color={colors.brandInk} />
              )}
              <Text style={[styles.mediaBtnText, { color: colors.foreground }]}>
                {mediaPath ? "Ganti media" : format === "video" ? "Pilih video" : "Pilih foto"}
              </Text>
            </Pressable>
            {mediaPath ? (
              <Pressable
                onPress={clearMedia}
                style={[styles.mediaBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Trash2 size={14} color={colors.destructive} />
                <Text style={[styles.mediaBtnText, { color: colors.destructive }]}>Hapus</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          /* Swatch & Tipografi Kanvas Teks */
          <View style={[styles.canvasControls, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.swatchRow}>
              {STORY_CANVAS_PRESETS.map((p) => {
                const active = textStyle.preset === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => {
                      hapticTick();
                      setTextStyle((s) => ({ ...s, preset: p.id }));
                    }}
                    style={[
                      styles.swatch,
                      {
                        backgroundColor: p.bgHex,
                        borderColor: active ? colors.brandInk : colors.borderStrong,
                        borderWidth: active ? 2.5 : 1,
                      },
                    ]}
                  >
                    {active ? (
                      <Check size={13} color={p.id === "paper" ? "#111418" : "#FFFFFF"} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.fontAlignRow}>
              {(["display", "sans", "mono"] as const).map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setTextStyle((s) => ({ ...s, font: f }))}
                  style={[
                    styles.miniPill,
                    textStyle.font === f
                      ? { backgroundColor: colors.primary }
                      : { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: FONTS.bodySemi,
                      fontSize: 11.5,
                      color: textStyle.font === f ? colors.primaryForeground : colors.mutedForeground,
                    }}
                  >
                    {f === "display" ? "Judul" : f === "sans" ? "Bersih" : "Mono"}
                  </Text>
                </Pressable>
              ))}
              <View style={{ flex: 1 }} />
              <Pressable
                onPress={() =>
                  setTextStyle((s) => ({ ...s, align: s.align === "center" ? "left" : "center" }))
                }
                style={[styles.miniPill, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]}
              >
                {textStyle.align === "center" ? (
                  <AlignCenter size={14} color={colors.foreground} />
                ) : (
                  <AlignLeft size={14} color={colors.foreground} />
                )}
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Input Teks / Keterangan */}
      <View>
        <View style={styles.labelRow}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
            {format === "text" ? "Isi Story" : "Keterangan (opsional)"}
          </Text>
          <Text style={[styles.counterText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {caption.length}/{maxChars}
          </Text>
        </View>
        <TextInput
          value={caption}
          onChangeText={setCaption}
          maxLength={maxChars}
          multiline
          numberOfLines={format === "text" ? 4 : 2}
          placeholder={
            format === "text"
              ? "Tulis pengumuman, promo, atau cerita hari ini..."
              : "Tambahkan keterangan singkat..."
          }
          placeholderTextColor={colors.mutedForeground}
          style={[
            styles.captionInput,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.foreground,
            },
          ]}
        />
      </View>

      {/* Stiker Interaktif */}
      <View style={{ gap: 10 }}>
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>Stiker Interaktif</Text>
        <View style={styles.stickerChipsRow}>
          <Pressable
            onPress={() => setStickerTab((t) => (t === "commerce" ? "none" : "commerce"))}
            style={[
              styles.stickerChip,
              attached || stickerTab === "commerce"
                ? { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <ShoppingBag size={14} color={colors.brandInk} />
            <Text style={[styles.stickerChipText, { color: colors.foreground }]}>
              {attached ? "Produk terpasang" : "Produk / Jasa"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              if (!pollEnabled) setPollEnabled(true);
              setStickerTab((t) => (t === "poll" ? "none" : "poll"));
            }}
            style={[
              styles.stickerChip,
              pollEnabled || stickerTab === "poll"
                ? { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <BarChart3 size={14} color={colors.brandInk} />
            <Text style={[styles.stickerChipText, { color: colors.foreground }]}>Polling</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              if (!voucherEnabled) setVoucherEnabled(true);
              setStickerTab((t) => (t === "voucher" ? "none" : "voucher"));
            }}
            style={[
              styles.stickerChip,
              voucherEnabled || stickerTab === "voucher"
                ? { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ticket size={14} color={colors.brandInk} />
            <Text style={[styles.stickerChipText, { color: colors.foreground }]}>Voucher</Text>
          </Pressable>
        </View>

        {attached && stickerTab !== "commerce" ? (
          <View style={[styles.attachedChip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.attachedChipText, { color: colors.foreground }]} numberOfLines={1}>
              {attached.item.name}
            </Text>
            <Pressable onPress={() => setAttached(null)} hitSlop={8}>
              <X size={15} color={colors.mutedForeground} />
            </Pressable>
          </View>
        ) : null}

        {/* Panel Stiker Katalog */}
        {stickerTab === "commerce" ? (
          <View style={[styles.stickerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["product", "service"] as const).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => setCatalogKind(k)}
                  style={[
                    styles.miniPill,
                    catalogKind === k
                      ? { backgroundColor: colors.primary }
                      : { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: FONTS.bodySemi,
                      fontSize: 12,
                      color: catalogKind === k ? colors.primaryForeground : colors.mutedForeground,
                    }}
                  >
                    {k === "product" ? "Produk" : "Jasa"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Search size={14} color={colors.mutedForeground} />
              <TextInput
                value={catalogQ}
                onChangeText={setCatalogQ}
                placeholder="Cari katalog..."
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
              />
            </View>
            {catalogKind === "product" ? (
              (productsQuery.data ?? []).slice(0, 6).map((p) => (
                <Pressable
                  key={p.id}
                  onPress={() => {
                    setAttached({ kind: "product", item: p });
                    setStickerTab("none");
                  }}
                  style={[styles.catalogRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Package size={15} color={colors.brandInk} />
                  <Text style={[styles.catalogName, { color: colors.foreground }]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={[styles.catalogPrice, TYPOGRAPHY.tabular, { color: colors.brandInk }]}>
                    {formatIDR(p.discountPrice ?? p.price)}
                  </Text>
                </Pressable>
              ))
            ) : (
              (servicesQuery.data ?? []).slice(0, 6).map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => {
                    setAttached({ kind: "service", item: s });
                    setStickerTab("none");
                  }}
                  style={[styles.catalogRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Briefcase size={15} color={colors.brandInk} />
                  <Text style={[styles.catalogName, { color: colors.foreground }]} numberOfLines={1}>
                    {s.name}
                  </Text>
                  <Text style={[styles.catalogPrice, TYPOGRAPHY.tabular, { color: colors.brandInk }]}>
                    {formatIDR(s.price)}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        ) : null}

        {/* Panel Stiker Polling */}
        {stickerTab === "poll" ? (
          <View style={[styles.stickerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Polling Cepat</Text>
              <Pressable
                onPress={() => {
                  setPollEnabled(false);
                  setPollQuestion("");
                  setPollOptions(["", ""]);
                  setStickerTab("none");
                }}
              >
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.destructive }}>
                  Hapus
                </Text>
              </Pressable>
            </View>
            <TextInput
              value={pollQuestion}
              onChangeText={setPollQuestion}
              maxLength={120}
              placeholder="Ajukan pertanyaan..."
              placeholderTextColor={colors.mutedForeground}
              style={[styles.smallInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />
            {pollOptions.map((opt, idx) => (
              <TextInput
                key={idx}
                value={opt}
                onChangeText={(txt) =>
                  setPollOptions((prev) => prev.map((v, i) => (i === idx ? txt : v)))
                }
                maxLength={48}
                placeholder={`Opsi ${idx + 1}`}
                placeholderTextColor={colors.mutedForeground}
                style={[styles.smallInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
              />
            ))}
            {pollOptions.length < 4 ? (
              <Pressable
                onPress={() => setPollOptions((prev) => [...prev, ""])}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}
              >
                <Plus size={14} color={colors.brandInk} />
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.brandInk }}>
                  Tambah opsi
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Panel Stiker Voucher */}
        {stickerTab === "voucher" ? (
          <View style={[styles.stickerBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Stiker Voucher</Text>
              <Pressable
                onPress={() => {
                  setVoucherEnabled(false);
                  setVoucherTitle("");
                  setVoucherCode("");
                  setStickerTab("none");
                }}
              >
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.destructive }}>
                  Hapus
                </Text>
              </Pressable>
            </View>
            <TextInput
              value={voucherTitle}
              onChangeText={setVoucherTitle}
              maxLength={60}
              placeholder="Judul promo (mis. Diskon 20%)"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.smallInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />
            <TextInput
              value={voucherCode}
              onChangeText={(t) => setVoucherCode(t.toUpperCase())}
              maxLength={32}
              autoCapitalize="characters"
              placeholder="Kode (mis. TERAS20)"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.smallInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground, fontFamily: FONTS.monoSemi }]}
            />
          </View>
        ) : null}
      </View>

      {/* Audiens */}
      <View style={styles.audienceRow}>
        {(
          [
            { id: "public", label: "Publik Teras", Icon: Globe },
            { id: "followers", label: "Hanya Pengikut", Icon: Users },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = audience === id;
          return (
            <Pressable
              key={id}
              onPress={() => setAudience(id)}
              style={[
                styles.audienceBtn,
                active
                  ? { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder }
                  : { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Icon size={15} color={active ? colors.brandInk : colors.mutedForeground} />
              <Text
                style={{
                  fontFamily: FONTS.bodySemi,
                  fontSize: 12.5,
                  color: active ? colors.foreground : colors.mutedForeground,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Primary Publish Button */}
      <Pressable
        disabled={!canSubmit}
        onPress={() => void handlePublishStory()}
        style={({ pressed }) => [
          styles.publishBtn,
          {
            backgroundColor: colors.primary,
            opacity: !canSubmit ? 0.45 : pressed ? 0.86 : 1,
          },
        ]}
      >
        {publishing ? (
          <ActivityIndicator size="small" color={colors.primaryForeground} />
        ) : (
          <Text style={[styles.publishText, { color: colors.primaryForeground }]}>
            Terbitkan Story
          </Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 28,
    gap: 16,
  },
  segRow: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  segLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  previewWrap: {
    alignItems: "center",
    gap: 12,
  },
  previewStage: {
    width: 196,
    aspectRatio: 9 / 16,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  previewHead: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    gap: 6,
  },
  previewBar: {
    height: 2.5,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.85)",
  },
  previewAuthor: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    color: "#FFFFFF",
  },
  textPreviewInner: {
    flex: 1,
    width: "100%",
    justifyContent: "center",
    paddingHorizontal: 18,
    paddingVertical: 40,
  },
  pickEmptyBtn: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 16,
  },
  pickEmptyTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: "#FFFFFF",
  },
  pickEmptySub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: "rgba(255,255,255,0.68)",
    textAlign: "center",
  },
  videoReadyBox: {
    alignItems: "center",
    gap: 6,
  },
  videoReadyTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: "#FFFFFF",
  },
  videoReadySub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: "rgba(255,255,255,0.7)",
  },
  uploadMask: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  uploadMaskText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
  mediaBtnsRow: {
    flexDirection: "row",
    gap: 8,
  },
  mediaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  mediaBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  canvasControls: {
    width: "100%",
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  swatchRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
  },
  swatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  fontAlignRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  miniPill: {
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  sectionLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  counterText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  captionInput: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
    minHeight: 72,
    textAlignVertical: "top",
  },
  stickerChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  stickerChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stickerChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  attachedChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  attachedChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    flex: 1,
  },
  stickerBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  catalogRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  catalogName: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  catalogPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  smallInput: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 38,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  audienceRow: {
    flexDirection: "row",
    gap: 8,
  },
  audienceBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
  },
  publishBtn: {
    height: 46,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  publishText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
});
