import React, { useEffect, useMemo, useState } from "react";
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
  ArrowLeft,
  BarChart3,
  Briefcase,
  Camera,
  Check,
  ChevronDown,
  Film,
  Globe,
  ImagePlus,
  Package,
  Palette,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Ticket,
  Trash2,
  Type,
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
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { pickImageAsBase64 } from "../utils/pickImageBase64";
import {
  completeActionPill,
  failActionPill,
  flashCheckPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";

type AttachedChoice =
  | { kind: "product"; item: ProductCardDTO }
  | { kind: "service"; item: ServiceCardDTO };

type StudioStage = "picker" | "editor";
type StickerDrawerKind = "none" | "commerce" | "poll" | "voucher" | "style" | "audience";

const MODE_CARDS = [
  { id: "text", label: "Teks", badge: "Baru", bg: "#2B1E3E", accent: "#A78BFA" },
  { id: "video", label: "Video 30d", badge: null, bg: "#142B38", accent: "#38BDF8" },
  { id: "commerce", label: "Produk", badge: "Toko", bg: "#1B2E28", accent: "#34D399" },
  { id: "poll", label: "Polling", badge: null, bg: "#1E263D", accent: "#60A5FA" },
  { id: "voucher", label: "Voucher", badge: null, bg: "#352614", accent: "#FBBF24" },
] as const;

/**
 * Studio "Buat cerita" Full-Screen Gelap bergaya Facebook (`UI.zip` #34, #35, #37, #38, #40):
 * - Tahap 1 (Picker): Top bar `[ X ] Buat cerita [ ⚙️ ]`, strip kartu mode vertikal (`Teks`, `Video 30d`, `Produk`, `Polling`, `Voucher`),
 *   dan area Galeri + Template kanvas cepat.
 * - Tahap 2 (Editor 9:16): Pratinjau penuh layar + toolbar vertikal kaca mengambang di kanan (`Aa`, `Latar`, `Produk`, `Polling`, `Voucher`),
 *   drawer stiker translusen di bawah, dan footer `[ 🌐 Publik / Pengikut ] ... [ Bagikan ]`.
 */
export function StoryComposerPanel({
  onPublished,
  onClose,
}: {
  onPublished?: () => void;
  onClose?: () => void;
}) {
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const glassDark = useMemo(() => iosGlassStyle(true, "floatingDark"), []);

  const [stage, setStage] = useState<StudioStage>("picker");
  const [format, setFormat] = useState<StoryMediaTypeDTO>("image");
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<StoryAudienceDTO>("public");
  const [textStyle, setTextStyle] = useState<StoryTextStyleDTO>(DEFAULT_STORY_TEXT_STYLE);

  const [localUri, setLocalUri] = useState<string | null>(null);
  const [mediaPath, setMediaPath] = useState<string | null>(null);
  const [mediaMime, setMediaMime] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState(15);
  const [uploading, setUploading] = useState(false);

  const [drawer, setDrawer] = useState<StickerDrawerKind>("none");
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
  const [debouncedCatalogQ, setDebouncedCatalogQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCatalogQ(catalogQ.trim()), 300);
    return () => clearTimeout(t);
  }, [catalogQ]);

  const productsQuery = useQuery({
    queryKey: ["story-picker-products", debouncedCatalogQ],
    queryFn: async () => {
      const qs = debouncedCatalogQ
        ? `?q=${encodeURIComponent(debouncedCatalogQ)}&limit=16`
        : "?limit=16";
      return (await apiRequest<ProductCardDTO[]>(`/v1/catalog/products${qs}`, { auth: false })).data;
    },
    enabled: drawer === "commerce" && catalogKind === "product",
    staleTime: 30_000,
  });

  const servicesQuery = useQuery({
    queryKey: ["story-picker-services", debouncedCatalogQ],
    queryFn: async () => {
      const qs = debouncedCatalogQ ? `?q=${encodeURIComponent(debouncedCatalogQ)}` : "";
      return (await apiRequest<ServiceCardDTO[]>(`/v1/catalog/services${qs}`, { auth: false })).data;
    },
    enabled: drawer === "commerce" && catalogKind === "service",
    staleTime: 30_000,
  });

  function closeComposer() {
    hapticTick();
    if (onClose) onClose();
    else if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/teras");
  }

  function clearMedia() {
    setLocalUri(null);
    setMediaPath(null);
    setMediaMime(null);
    setVideoDurationSec(15);
  }

  async function handlePickPhoto() {
    hapticTick();
    try {
      const picked = await pickImageAsBase64(STORY_MAX_IMAGE_BYTES);
      if (!picked) return;
      setFormat("image");
      setLocalUri(picked.uri);
      setMediaPath(null);
      setStage("editor");
      setDrawer("none");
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
      flashCheckPill("Foto Story siap dibagikan");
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

      setFormat("video");
      setLocalUri(asset.uri);
      setMediaPath(null);
      setStage("editor");
      setDrawer("none");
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
      flashCheckPill("Video Story siap dibagikan");
    } catch (err) {
      clearMedia();
      hapticError();
      showToast({ title: toSafeUiErrorMessage(err, "Gagal mengunggah video Story."), kind: "error" });
    } finally {
      setUploading(false);
    }
  }

  function enterTextStudio(presetId?: StoryTextStyleDTO["preset"], openDrawer: StickerDrawerKind = "none") {
    hapticTick();
    clearMedia();
    setFormat("text");
    if (presetId) {
      setTextStyle((prev) => ({ ...prev, preset: presetId }));
    }
    setStage("editor");
    setDrawer(openDrawer);
  }

  function handleModeCardPress(modeId: (typeof MODE_CARDS)[number]["id"]) {
    if (modeId === "text") {
      enterTextStudio();
    } else if (modeId === "video") {
      void handlePickVideo();
    } else if (modeId === "commerce") {
      enterTextStudio(undefined, "commerce");
    } else if (modeId === "poll") {
      setPollEnabled(true);
      enterTextStudio(undefined, "poll");
    } else if (modeId === "voucher") {
      setVoucherEnabled(true);
      enterTextStudio(undefined, "voucher");
    }
  }

  async function handlePublishStory() {
    if (publishing || uploading) return;
    const trimmed = caption.trim();
    if (format === "text" && trimmed.length < 1) {
      showToast({ title: "Tulis teks cerita terlebih dahulu.", kind: "info" });
      return;
    }
    if ((format === "image" || format === "video") && !mediaPath) {
      showToast({
        title: format === "video" ? "Pilih video cerita terlebih dahulu." : "Pilih foto cerita terlebih dahulu.",
        kind: "info",
      });
      return;
    }

    const stickers: StoryStickerDTO[] = [];
    if (pollEnabled) {
      const opts = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
      if (pollQuestion.trim().length < 2 || opts.length < 2) {
        showToast({ title: "Lengkapi pertanyaan & minimal 2 opsi polling.", kind: "info" });
        setDrawer("poll");
        return;
      }
      stickers.push({ type: "poll", question: pollQuestion.trim(), options: opts });
    }
    if (voucherEnabled) {
      if (voucherTitle.trim().length < 2 || voucherCode.trim().length < 2) {
        showToast({ title: "Lengkapi judul & kode voucher.", kind: "info" });
        setDrawer("voucher");
        return;
      }
      stickers.push({
        type: "voucher",
        title: voucherTitle.trim(),
        code: voucherCode.trim().toUpperCase(),
      });
    }

    setPublishing(true);
    const pillId = startActionPill("Membagikan cerita...");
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
      completeActionPill(pillId, "Cerita dibagikan (24 jam)");
      hapticSuccess();
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: ["creator-stories", userId] });
      }
      onPublished?.();
      router.back();
    } catch (err) {
      failActionPill(pillId, toSafeUiErrorMessage(err, "Cerita gagal dibagikan."));
      hapticError();
    } finally {
      setPublishing(false);
    }
  }

  const preset = getStoryCanvasPreset(textStyle.preset);
  const maxChars = format === "text" ? STORY_MAX_TEXT_CHARS : STORY_MAX_CAPTION_CHARS;
  const canSubmit =
    !uploading && !publishing && (format === "text" ? caption.trim().length > 0 : Boolean(mediaPath));

  /* =====================================================================
   * TAHAP 1: PICKER "BUAT CERITA" ALA FACEBOOK (#34 & #40)
   * ===================================================================== */
  if (stage === "picker") {
    return (
      <View style={styles.darkRoot}>
        {/* Top Bar Facebook Create Story: [ X ] Buat cerita [ ⚙️ ] */}
        <View style={styles.fbTopBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup buat cerita"
            onPress={closeComposer}
            style={({ pressed }) => [styles.fbIconCircle, pressed && { opacity: 0.72 }]}
          >
            <X size={21} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>

          <Text style={styles.fbTopTitle}>Buat cerita</Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Privasi cerita"
            onPress={() => {
              hapticTick();
              const next: StoryAudienceDTO = audience === "public" ? "followers" : "public";
              setAudience(next);
              flashCheckPill(next === "public" ? "Audiens: Publik" : "Audiens: Pengikut saja");
            }}
            style={({ pressed }) => [styles.fbIconCircle, pressed && { opacity: 0.72 }]}
          >
            <Settings size={19} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.pickerScroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Strip Kartu Mode Vertikal Horizontal (persis #34 & #40) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.modeCardsRow}
          >
            {MODE_CARDS.map((card) => (
              <Pressable
                key={card.id}
                accessibilityRole="button"
                accessibilityLabel={`Buat cerita ${card.label}`}
                onPress={() => handleModeCardPress(card.id)}
                style={({ pressed }) => [
                  styles.modeCard,
                  { backgroundColor: card.bg },
                  pressed && { opacity: 0.84, transform: [{ scale: 0.96 }] },
                ]}
              >
                {card.badge ? (
                  <View style={styles.modeCardBadge}>
                    <Text style={styles.modeCardBadgeText}>{card.badge}</Text>
                  </View>
                ) : null}

                <View style={styles.modeIconOrb}>
                  {card.id === "text" ? (
                    <Text style={styles.modeAaGlyph}>Aa</Text>
                  ) : card.id === "video" ? (
                    <Film size={20} color="#FFFFFF" />
                  ) : card.id === "commerce" ? (
                    <ShoppingBag size={20} color="#FFFFFF" />
                  ) : card.id === "poll" ? (
                    <BarChart3 size={20} color="#FFFFFF" />
                  ) : (
                    <Ticket size={20} color="#FFFFFF" />
                  )}
                </View>

                <Text style={styles.modeCardLabel}>{card.label}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* Header Galeri ala Facebook (#34) */}
          <View style={styles.galleryHeadRow}>
            <Pressable
              onPress={() => void handlePickPhoto()}
              style={styles.galleryDropdown}
            >
              <Text style={styles.galleryDropdownText}>Galeri</Text>
              <ChevronDown size={17} color="#FFFFFF" />
            </Pressable>

            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                onPress={() => void handlePickPhoto()}
                style={({ pressed }) => [styles.galleryPillBtn, pressed && { opacity: 0.78 }]}
              >
                <ImagePlus size={14} color="#FFFFFF" />
                <Text style={styles.galleryPillText}>Foto</Text>
              </Pressable>
              <Pressable
                onPress={() => void handlePickVideo()}
                style={({ pressed }) => [styles.galleryPillBtn, pressed && { opacity: 0.78 }]}
              >
                <Film size={14} color="#FFFFFF" />
                <Text style={styles.galleryPillText}>Video</Text>
              </Pressable>
            </View>
          </View>

          {/* Grid 3-Kolom Picker Media + Template Kanvas Cepat ala Facebook (#34 & #40) */}
          <View style={styles.fbGrid}>
            {/* Tile 1: Pilih Foto dari Galeri / Kamera */}
            <Pressable
              onPress={() => void handlePickPhoto()}
              style={({ pressed }) => [
                styles.gridTile,
                styles.gridTileCamera,
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={styles.gridTileOrb}>
                <Camera size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.gridTileTitle}>Pilih Foto</Text>
              <Text style={styles.gridTileSub}>Maks. 3 MB</Text>
            </Pressable>

            {/* Tile 2: Pilih Video 30 Detik */}
            <Pressable
              onPress={() => void handlePickVideo()}
              style={({ pressed }) => [
                styles.gridTile,
                styles.gridTileVideo,
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={styles.gridTileOrb}>
                <Film size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.gridTileTitle}>Video 30d</Text>
              <Text style={styles.gridTileSub}>MP4 / WebM</Text>
            </Pressable>

            {/* Tile 3..N: Template Kanvas Teks Instan (1-tap langsung edit!) */}
            {STORY_CANVAS_PRESETS.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => enterTextStudio(p.id)}
                style={({ pressed }) => [
                  styles.gridTile,
                  { backgroundColor: p.bgHex },
                  pressed && { opacity: 0.84, transform: [{ scale: 0.97 }] },
                ]}
              >
                <Text
                  style={[
                    styles.templateAa,
                    { color: p.textHex },
                  ]}
                >
                  Aa
                </Text>
                <Text
                  style={[
                    styles.templateName,
                    { color: p.textHex, opacity: 0.86 },
                  ]}
                  numberOfLines={1}
                >
                  {p.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.pickerFooterNote}>
            <Globe size={13} color="rgba(255,255,255,0.62)" />
            <Text style={styles.pickerFooterNoteText}>
              Audiens saat ini: {audience === "public" ? "Publik" : "Pengikut saja"} · Tayang 24 jam
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  /* =====================================================================
   * TAHAP 2: FULL-SCREEN 9:16 STORY EDITOR ALA FACEBOOK (#35, #37, #38)
   * ===================================================================== */
  return (
    <View style={styles.darkRoot}>
      {/* Kanvas Utama 9:16 Mengisi Layar */}
      <View
        style={[
          styles.editorCanvas,
          { backgroundColor: format === "text" ? preset.bgHex : "#111418" },
        ]}
      >
        {/* Media / Teks Layer */}
        {format === "text" ? (
          <View style={styles.editorTextCenter}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              multiline
              maxLength={maxChars}
              autoFocus={drawer === "none"}
              placeholder="Ketik cerita Anda di sini..."
              placeholderTextColor={
                textStyle.preset === "paper" ? "rgba(17,20,24,0.45)" : "rgba(255,255,255,0.55)"
              }
              style={[
                styles.editorCanvasInput,
                {
                  color: preset.textHex,
                  textAlign: textStyle.align === "left" ? "left" : "center",
                  fontFamily:
                    textStyle.font === "mono"
                      ? FONTS.monoSemi
                      : textStyle.font === "sans"
                        ? FONTS.bodySemi
                        : FONTS.displayBold,
                  fontSize: textStyle.font === "mono" ? 20 : 26,
                  lineHeight: textStyle.font === "mono" ? 29 : 34,
                },
              ]}
            />
          </View>
        ) : localUri ? (
          format === "video" ? (
            <View style={styles.videoReadyCenter}>
              <View style={styles.videoReadyOrb}>
                <Film size={30} color="#FFFFFF" />
              </View>
              <Text style={styles.videoReadyTitle}>Video Story Siap Tayang</Text>
              <Text style={[styles.videoReadySub, TYPOGRAPHY.tabular]}>
                Durasi {videoDurationSec} detik · 24 jam
              </Text>
            </View>
          ) : (
            <Image source={{ uri: localUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          )
        ) : null}

        {/* Top Floating Controls di Atas Kanvas (#35) */}
        <View style={styles.editorTopFloat}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali ke galeri"
            onPress={() => {
              hapticTick();
              setDrawer("none");
              setStage("picker");
            }}
            style={[styles.editorCircleBtn, glassDark]}
          >
            <ArrowLeft size={19} color="#FFFFFF" />
          </Pressable>

          <View style={[styles.editorAuthorChip, glassDark]}>
            <Text style={styles.editorAuthorText} numberOfLines={1}>
              {bootstrap?.user.fullName || "Cerita Anda"} · 24j
            </Text>
          </View>

          {format !== "text" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ganti media"
              onPress={() => (format === "video" ? void handlePickVideo() : void handlePickPhoto())}
              style={[styles.editorCircleBtn, glassDark]}
            >
              <ImagePlus size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        {/* Toolbar Vertikal Kanan Mengambang ala Facebook Story Editor (#35) */}
        <View style={styles.rightToolRail}>
          {format === "text" ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gaya teks"
                onPress={() => {
                  hapticTick();
                  setDrawer((d) => (d === "style" ? "none" : "style"));
                }}
                style={[styles.toolRailBtn, glassDark, drawer === "style" && styles.toolRailActive]}
              >
                <Type size={18} color="#FFFFFF" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ganti warna latar"
                onPress={() => {
                  hapticTick();
                  const idx = STORY_CANVAS_PRESETS.findIndex((p) => p.id === textStyle.preset);
                  const next = STORY_CANVAS_PRESETS[(idx + 1) % STORY_CANVAS_PRESETS.length]!;
                  setTextStyle((prev) => ({ ...prev, preset: next.id }));
                }}
                style={[styles.toolRailBtn, glassDark]}
              >
                <Palette size={18} color="#FFFFFF" />
              </Pressable>
            </>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stiker Produk atau Jasa"
            onPress={() => {
              hapticTick();
              setDrawer((d) => (d === "commerce" ? "none" : "commerce"));
            }}
            style={[
              styles.toolRailBtn,
              glassDark,
              (drawer === "commerce" || Boolean(attached)) && styles.toolRailActive,
            ]}
          >
            <ShoppingBag size={18} color="#FFFFFF" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stiker Polling"
            onPress={() => {
              hapticTick();
              setPollEnabled(true);
              setDrawer((d) => (d === "poll" ? "none" : "poll"));
            }}
            style={[
              styles.toolRailBtn,
              glassDark,
              (drawer === "poll" || pollEnabled) && styles.toolRailActive,
            ]}
          >
            <BarChart3 size={18} color="#FFFFFF" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stiker Voucher"
            onPress={() => {
              hapticTick();
              setVoucherEnabled(true);
              setDrawer((d) => (d === "voucher" ? "none" : "voucher"));
            }}
            style={[
              styles.toolRailBtn,
              glassDark,
              (drawer === "voucher" || voucherEnabled) && styles.toolRailActive,
            ]}
          >
            <Ticket size={18} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Preview Stiker Aktif di Bagian Bawah Kanvas */}
        <View style={styles.stickerStackPreview}>
          {attached ? (
            <View style={[styles.stickerChipPreview, glassDark]}>
              <ShoppingBag size={14} color="#FFFFFF" />
              <Text style={styles.stickerChipText} numberOfLines={1}>
                {attached.item.name} ·{" "}
                {formatIDR(
                  attached.kind === "product"
                    ? (attached.item.discountPrice ?? attached.item.price)
                    : attached.item.price,
                )}
              </Text>
              <Pressable hitSlop={8} onPress={() => setAttached(null)}>
                <X size={14} color="rgba(255,255,255,0.75)" />
              </Pressable>
            </View>
          ) : null}

          {pollEnabled && pollQuestion.trim() ? (
            <View style={[styles.stickerChipPreview, glassDark]}>
              <BarChart3 size={14} color="#FFFFFF" />
              <Text style={styles.stickerChipText} numberOfLines={1}>
                Polling: {pollQuestion.trim()}
              </Text>
              <Pressable hitSlop={8} onPress={() => setPollEnabled(false)}>
                <X size={14} color="rgba(255,255,255,0.75)" />
              </Pressable>
            </View>
          ) : null}

          {voucherEnabled && voucherCode.trim() ? (
            <View style={[styles.stickerChipPreview, glassDark]}>
              <Ticket size={14} color="#FFFFFF" />
              <Text style={styles.stickerChipText} numberOfLines={1}>
                Voucher: {voucherCode.trim().toUpperCase()}
              </Text>
              <Pressable hitSlop={8} onPress={() => setVoucherEnabled(false)}>
                <X size={14} color="rgba(255,255,255,0.75)" />
              </Pressable>
            </View>
          ) : null}

          {/* Input Caption untuk Foto/Video */}
          {format !== "text" && drawer === "none" ? (
            <TextInput
              value={caption}
              onChangeText={setCaption}
              maxLength={maxChars}
              placeholder="Tambahkan keterangan (opsional)..."
              placeholderTextColor="rgba(255,255,255,0.62)"
              style={[styles.mediaCaptionInput, glassDark]}
            />
          ) : null}
        </View>

        {uploading ? (
          <View style={styles.uploadOverlay}>
            <ActivityIndicator color="#FFFFFF" size="large" />
            <Text style={styles.uploadOverlayText}>Mengunggah media cerita...</Text>
          </View>
        ) : null}
      </View>

      {/* Drawer Stiker / Gaya Translusen di Bawah (persis #38) */}
      {drawer !== "none" ? (
        <View style={styles.stickerSheet}>
          <View style={styles.stickerSheetHead}>
            <Text style={styles.stickerSheetTitle}>
              {drawer === "style"
                ? "Gaya & Warna Kanvas"
                : drawer === "commerce"
                  ? "Sematkan Produk / Jasa"
                  : drawer === "poll"
                    ? "Stiker Polling Interaktif"
                    : "Stiker Voucher Promo"}
            </Text>
            <Pressable
              onPress={() => setDrawer("none")}
              style={styles.stickerDoneBtn}
            >
              <Text style={styles.stickerDoneText}>Selesai</Text>
            </Pressable>
          </View>

          {drawer === "style" ? (
            <View style={{ gap: 12 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {STORY_CANVAS_PRESETS.map((p) => {
                  const active = textStyle.preset === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => {
                        hapticTick();
                        setTextStyle((prev) => ({ ...prev, preset: p.id }));
                      }}
                      style={[
                        styles.swatchCircle,
                        {
                          backgroundColor: p.bgHex,
                          borderColor: active ? "#FFFFFF" : "rgba(255,255,255,0.24)",
                          borderWidth: active ? 2.5 : 1,
                        },
                      ]}
                    >
                      {active ? (
                        <Check size={14} color={p.id === "paper" ? "#111418" : "#FFFFFF"} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.styleOptionRow}>
                {(["display", "sans", "mono"] as const).map((f) => {
                  const active = textStyle.font === f;
                  return (
                    <Pressable
                      key={f}
                      onPress={() => {
                        hapticTick();
                        setTextStyle((prev) => ({ ...prev, font: f }));
                      }}
                      style={[styles.styleChip, active && styles.styleChipActive]}
                    >
                      <Text style={[styles.styleChipText, active && styles.styleChipTextActive]}>
                        {f === "display" ? "Tegas" : f === "sans" ? "Modern" : "Mono"}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => {
                    hapticTick();
                    setTextStyle((prev) => ({
                      ...prev,
                      align: prev.align === "left" ? "center" : "left",
                    }));
                  }}
                  style={styles.styleChip}
                >
                  {textStyle.align === "left" ? (
                    <AlignLeft size={15} color="#FFFFFF" />
                  ) : (
                    <AlignCenter size={15} color="#FFFFFF" />
                  )}
                </Pressable>
              </View>
            </View>
          ) : drawer === "commerce" ? (
            <View style={{ gap: 10 }}>
              <View style={styles.commerceTabs}>
                <Pressable
                  onPress={() => setCatalogKind("product")}
                  style={[styles.styleChip, catalogKind === "product" && styles.styleChipActive]}
                >
                  <Package size={13} color={catalogKind === "product" ? "#111418" : "#FFFFFF"} />
                  <Text
                    style={[
                      styles.styleChipText,
                      catalogKind === "product" && styles.styleChipTextActive,
                    ]}
                  >
                    Produk
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setCatalogKind("service")}
                  style={[styles.styleChip, catalogKind === "service" && styles.styleChipActive]}
                >
                  <Briefcase size={13} color={catalogKind === "service" ? "#111418" : "#FFFFFF"} />
                  <Text
                    style={[
                      styles.styleChipText,
                      catalogKind === "service" && styles.styleChipTextActive,
                    ]}
                  >
                    Jasa
                  </Text>
                </Pressable>
              </View>

              <View style={styles.darkSearchRow}>
                <Search size={15} color="rgba(255,255,255,0.6)" />
                <TextInput
                  value={catalogQ}
                  onChangeText={setCatalogQ}
                  placeholder={catalogKind === "product" ? "Cari produk..." : "Cari jasa..."}
                  placeholderTextColor="rgba(255,255,255,0.48)"
                  style={styles.darkSearchInput}
                />
              </View>

              <ScrollView style={{ maxHeight: 165 }} showsVerticalScrollIndicator={false}>
                {(catalogKind === "product" ? productsQuery.data ?? [] : servicesQuery.data ?? []).map(
                  (it: any) => {
                    const selected = attached?.item.id === it.id;
                    return (
                      <Pressable
                        key={it.id}
                        onPress={() => {
                          hapticTick();
                          setAttached(
                            catalogKind === "product"
                              ? { kind: "product", item: it }
                              : { kind: "service", item: it },
                          );
                          setDrawer("none");
                          flashCheckPill("Stiker produk terpasang");
                        }}
                        style={[styles.catalogPickRow, selected && styles.catalogPickSelected]}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.catalogPickTitle} numberOfLines={1}>
                            {it.name}
                          </Text>
                          <Text style={[styles.catalogPickPrice, TYPOGRAPHY.tabular]}>
                            {formatIDR(it.discountPrice ?? it.price)}
                          </Text>
                        </View>
                        {selected ? <Check size={16} color="#FFFFFF" /> : <Plus size={16} color="rgba(255,255,255,0.7)" />}
                      </Pressable>
                    );
                  },
                )}
              </ScrollView>
            </View>
          ) : drawer === "poll" ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={pollQuestion}
                onChangeText={setPollQuestion}
                maxLength={100}
                placeholder="Ajukan pertanyaan polling..."
                placeholderTextColor="rgba(255,255,255,0.48)"
                style={styles.darkFieldInput}
              />
              {pollOptions.map((opt, idx) => (
                <TextInput
                  key={idx}
                  value={opt}
                  onChangeText={(t) =>
                    setPollOptions((prev) => prev.map((v, i) => (i === idx ? t : v)))
                  }
                  maxLength={40}
                  placeholder={`Opsi ${idx + 1}`}
                  placeholderTextColor="rgba(255,255,255,0.48)"
                  style={styles.darkFieldInput}
                />
              ))}
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 2 }}>
                {pollOptions.length < 4 ? (
                  <Pressable
                    onPress={() => setPollOptions((prev) => [...prev, ""])}
                    style={styles.styleChip}
                  >
                    <Plus size={13} color="#FFFFFF" />
                    <Text style={styles.styleChipText}>Tambah opsi</Text>
                  </Pressable>
                ) : (
                  <View />
                )}
                <Pressable
                  onPress={() => {
                    setPollEnabled(false);
                    setDrawer("none");
                  }}
                  style={styles.removeStickerBtn}
                >
                  <Trash2 size={13} color="#FCA5A5" />
                  <Text style={styles.removeStickerText}>Hapus</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <TextInput
                value={voucherTitle}
                onChangeText={setVoucherTitle}
                maxLength={60}
                placeholder="Judul promo (mis. Diskon 20% Hari Ini)"
                placeholderTextColor="rgba(255,255,255,0.48)"
                style={styles.darkFieldInput}
              />
              <TextInput
                value={voucherCode}
                onChangeText={setVoucherCode}
                autoCapitalize="characters"
                maxLength={24}
                placeholder="Kode voucher (mis. TERAS20)"
                placeholderTextColor="rgba(255,255,255,0.48)"
                style={styles.darkFieldInput}
              />
              <Pressable
                onPress={() => {
                  setVoucherEnabled(false);
                  setDrawer("none");
                }}
                style={[styles.removeStickerBtn, { alignSelf: "flex-end" }]}
              >
                <Trash2 size={13} color="#FCA5A5" />
                <Text style={styles.removeStickerText}>Hapus Voucher</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}

      {/* Bottom Bar Facebook Story: [ 🌐 Publik / Pengikut ] ... [ Bagikan ] (#35) */}
      <View style={styles.editorBottomBar}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            hapticTick();
            const next: StoryAudienceDTO = audience === "public" ? "followers" : "public";
            setAudience(next);
            flashCheckPill(next === "public" ? "Audiens: Publik" : "Audiens: Pengikut saja");
          }}
          style={[styles.audiencePill, glassDark]}
        >
          {audience === "public" ? (
            <Globe size={14} color="#FFFFFF" />
          ) : (
            <Users size={14} color="#FFFFFF" />
          )}
          <Text style={styles.audiencePillText}>
            {audience === "public" ? "Publik" : "Pengikut"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bagikan cerita"
          disabled={!canSubmit}
          onPress={() => {
            hapticLight();
            void handlePublishStory();
          }}
          style={({ pressed }) => [
            styles.shareStoryBtn,
            {
              opacity: !canSubmit ? 0.42 : pressed ? 0.86 : 1,
              transform: [{ scale: pressed && canSubmit ? 0.97 : 1 }],
            },
          ]}
        >
          {publishing ? (
            <ActivityIndicator size="small" color="#111418" />
          ) : (
            <Text style={styles.shareStoryBtnText}>Bagikan</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  darkRoot: {
    flex: 1,
    backgroundColor: "#0D0F13",
  },
  fbTopBar: {
    height: 54,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fbIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  fbTopTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  pickerScroll: {
    paddingBottom: 32,
  },
  modeCardsRow: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 16,
    gap: 10,
  },
  modeCard: {
    width: 102,
    height: 142,
    borderRadius: 16,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    position: "relative",
  },
  modeCardBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    backgroundColor: "#38BDF8",
  },
  modeCardBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
    color: "#0A0C10",
  },
  modeIconOrb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  modeAaGlyph: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    color: "#FFFFFF",
  },
  modeCardLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: "#FFFFFF",
  },
  galleryHeadRow: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  galleryDropdown: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  galleryDropdownText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16,
    color: "#FFFFFF",
  },
  galleryPillBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  galleryPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
  fbGrid: {
    paddingHorizontal: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  gridTile: {
    width: "31.5%",
    aspectRatio: 0.72,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    padding: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  gridTileCamera: {
    backgroundColor: "#1A1E27",
  },
  gridTileVideo: {
    backgroundColor: "#15232E",
  },
  gridTileOrb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  gridTileTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    color: "#FFFFFF",
    textAlign: "center",
  },
  gridTileSub: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
    color: "rgba(255,255,255,0.62)",
    textAlign: "center",
  },
  templateAa: {
    fontFamily: FONTS.displayExtra,
    fontSize: 28,
  },
  templateName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  pickerFooterNote: {
    marginTop: 18,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  pickerFooterNoteText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: "rgba(255,255,255,0.62)",
  },
  /* Stage 2: Editor 9:16 */
  editorCanvas: {
    flex: 1,
    marginHorizontal: 10,
    marginTop: 6,
    borderRadius: 24,
    overflow: "hidden",
    position: "relative",
    justifyContent: "center",
  },
  editorTextCenter: {
    paddingHorizontal: 28,
    paddingVertical: 40,
    justifyContent: "center",
  },
  editorCanvasInput: {
    minHeight: 120,
    width: "100%",
  },
  videoReadyCenter: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  videoReadyOrb: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  videoReadyTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    color: "#FFFFFF",
  },
  videoReadySub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    color: "rgba(255,255,255,0.7)",
  },
  editorTopFloat: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  editorCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  editorAuthorChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    maxWidth: 190,
  },
  editorAuthorText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
  rightToolRail: {
    position: "absolute",
    right: 12,
    top: 72,
    gap: 10,
    alignItems: "center",
  },
  toolRailBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  toolRailActive: {
    borderColor: "#FFFFFF",
    borderWidth: 1.5,
  },
  stickerStackPreview: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 14,
    gap: 8,
  },
  stickerChipPreview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
  },
  stickerChipText: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: "#FFFFFF",
  },
  mediaCaptionInput: {
    minHeight: 42,
    borderRadius: 14,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  uploadOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.58)",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  uploadOverlayText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  /* Sticker Drawer */
  stickerSheet: {
    backgroundColor: "#171A21",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  stickerSheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stickerSheetTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    color: "#FFFFFF",
  },
  stickerDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: "#FFFFFF",
  },
  stickerDoneText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#111418",
  },
  swatchCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  styleOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  commerceTabs: {
    flexDirection: "row",
    gap: 8,
  },
  styleChip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.10)",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  styleChipActive: {
    backgroundColor: "#FFFFFF",
  },
  styleChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
  styleChipTextActive: {
    color: "#111418",
  },
  darkSearchRow: {
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  darkSearchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  darkFieldInput: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  catalogPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  catalogPickSelected: {
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  catalogPickTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  catalogPickPrice: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    color: "rgba(255,255,255,0.65)",
  },
  removeStickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  removeStickerText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FCA5A5",
  },
  editorBottomBar: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  audiencePill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  audiencePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  shareStoryBtn: {
    height: 42,
    paddingHorizontal: 24,
    borderRadius: RADIUS.full,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 112,
  },
  shareStoryBtnText: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
    color: "#111418",
  },
});
