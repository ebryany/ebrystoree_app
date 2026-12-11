import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import {
  ArrowLeft,
  Bell,
  BellOff,
  ChevronRight,
  Clock,
  Eye,
  Flag,
  Image as ImageIcon,
  Info,
  Lock,
  Paperclip,
  ReceiptText,
  SendHorizontal,
  ShieldAlert,
  ShieldCheck,
  Store,
} from "lucide-react-native";
import {
  CHAT_AUDIO_MAX_BYTES,
  CHAT_MAX_BYTES,
  OFFLINE_PRESENCE,
  detectOffPlatformRisk,
  formatStoreLastSeen,
  matchQuickReplies,
  safeExternalHref,
  toSafeUiErrorMessage,
  toStorePresence,
  type ChatAttachmentDTO,
  type ChatMessageDTO,
  type ChatThreadSummaryDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { useChatThreadPresence, useChatThreadRealtime } from "../../services/realtime";
import { hapticLight, hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { ChatBubble } from "../../components/ChatComponents";
import { ChatThreadSkeleton, ErrorState } from "../../components/States";
import { appAlert, flashCheckPill } from "../../components/FeedbackHost";

const QUICK_STARTERS = [
  "Halo, apakah produk ini masih tersedia?",
  "Boleh info detail dan garansinya?",
  "Estimasi proses berapa lama ya?",
];

/**
 * Layar Ruang Chat Universal (Buyer & Seller) bergaya Facebook Messenger modern monokrom:
 * - Header dengan avatar mitra, status aktif, pintasan pesanan, dan tombol Info Obrolan.
 * - Opening profile hero + kartu perlindungan escrow di atas pesan.
 * - Modal Info & Privasi Obrolan (avatar besar, badge perlindungan, 3 aksi bulat, privasi & dukungan).
 * - Komposer kapsul dengan pintasan galeri & berkas, signed URL SEC-007, dan quick-reply `/` seller.
 */
export default function ChatThreadScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const viewerRole = mode === "seller" ? "seller" : "customer";
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const chatListRef = useRef<FlashList<ChatMessageDTO>>(null);
  const prevMsgCountRef = useRef(0);

  useChatThreadRealtime(id);

  useEffect(() => {
    if (!id) return;
    let active = true;
    const muteKey = `ebry.chat.mute.${id.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const loadMute = async (): Promise<string | null> => {
      try {
        if (Platform.OS === "web") {
          const g = globalThis as { sessionStorage?: { getItem(k: string): string | null } };
          return g.sessionStorage?.getItem(muteKey) ?? null;
        }
        return await SecureStore.getItemAsync(muteKey);
      } catch {
        return null;
      }
    };
    void loadMute().then((val: string | null) => {
      if (active) setMuted(val === "1");
    });
    return () => {
      active = false;
    };
  }, [id]);

  const toggleMute = useCallback(async () => {
    if (!id) return;
    const next = !muted;
    setMuted(next);
    hapticTick();
    const muteKey = `ebry.chat.mute.${id.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    try {
      if (Platform.OS === "web") {
        const g = globalThis as { sessionStorage?: { setItem(k: string, v: string): void } };
        g.sessionStorage?.setItem(muteKey, next ? "1" : "0");
      } else {
        await SecureStore.setItemAsync(muteKey, next ? "1" : "0");
      }
    } catch {
      // Abaikan kegagalan storage lokal
    }
    flashCheckPill(next ? "Notifikasi obrolan disenyapkan" : "Notifikasi obrolan diaktifkan");
  }, [id, muted]);

  const threadQ = useQuery({
    queryKey: ["chat-messages", id],
    queryFn: async () =>
      (await apiRequest<{ inquiry: any; messages: ChatMessageDTO[] }>(`/v1/chats/${id}/messages`))
        .data,
    enabled: Boolean(id),
  });

  useEffect(() => {
    if (!id || !threadQ.data) return;
    void apiRequest(`/v1/chats/${id}/read`, { method: "POST" }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    });
  }, [id, threadQ.data?.messages.length, queryClient]);

  const inquiry = threadQ.data?.inquiry;
  const messages = threadQ.data?.messages ?? [];
  const closed = inquiry?.status === "closed";
  const storeId = inquiry?.store_id ? String(inquiry.store_id) : null;

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const { partnerOnlineInThread, partnerTyping, partnerRecording, sendTyping } =
    useChatThreadPresence(id, userId, !closed);

  // Presence nyata dari tabel `public.store_presence` (1:1 dengan website `useStorePresence`)
  const storePresenceQ = useQuery({
    queryKey: ["store-presence", storeId],
    queryFn: async () => {
      if (!storeId) return OFFLINE_PRESENCE;
      const { data, error } = await supabase
        .from("store_presence")
        .select("last_seen_at, online")
        .eq("store_id", storeId)
        .maybeSingle();
      if (error || !data) return OFFLINE_PRESENCE;
      return toStorePresence(
        data as { last_seen_at?: string | null; online?: boolean | null },
        Date.now(),
      );
    },
    enabled: viewerRole === "customer" && Boolean(storeId),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const cachedThread = useMemo(() => {
    const list = queryClient.getQueryData<ChatThreadSummaryDTO[]>([
      "chat-list",
      viewerRole,
      userId,
    ]);
    return list?.find((item) => item.id === id) ?? null;
  }, [queryClient, viewerRole, userId, id]);

  const storePresenceLive = useMemo(() => {
    if (viewerRole !== "customer") return OFFLINE_PRESENCE;
    const raw = storePresenceQ.data ?? inquiry?.storePresence ?? null;
    if (raw) {
      return toStorePresence({ online: raw.online, lastSeenAt: raw.lastSeenAt }, nowMs);
    }
    if (cachedThread?.partnerLastSeenAt) {
      return toStorePresence(
        { online: cachedThread.partnerOnline, lastSeenAt: cachedThread.partnerLastSeenAt },
        nowMs,
      );
    }
    return OFFLINE_PRESENCE;
  }, [
    viewerRole,
    storePresenceQ.data,
    inquiry?.storePresence,
    cachedThread?.partnerOnline,
    cachedThread?.partnerLastSeenAt,
    nowMs,
  ]);

  const partnerIsOnline = !closed && (partnerOnlineInThread || storePresenceLive.online);
  const partnerLastSeenLabel = !partnerIsOnline
    ? formatStoreLastSeen(storePresenceLive.lastSeenAt, nowMs)
    : null;
  const headerStatusText = closed
    ? "Percakapan selesai"
    : partnerRecording
      ? "Merekam suara..."
      : partnerTyping
        ? "Mengetik..."
        : partnerIsOnline
          ? viewerRole === "customer"
            ? "Online · Toko Teras"
            : "Online · Pembeli"
          : partnerLastSeenLabel
            ? partnerLastSeenLabel
            : viewerRole === "customer"
              ? "Toko Teras"
              : "Pembeli";

  const partnerName =
    viewerRole === "customer"
      ? String(inquiry?.stores?.name ?? cachedThread?.partnerName ?? "Toko")
      : String(inquiry?.profiles?.full_name ?? cachedThread?.partnerName ?? "Pelanggan");

  const partnerAvatarUrl = useMemo(() => {
    if (cachedThread?.partnerAvatarUrl) return cachedThread.partnerAvatarUrl;
    if (viewerRole === "customer") {
      return safeExternalHref(inquiry?.stores?.logo_url ?? null);
    }
    return null;
  }, [cachedThread?.partnerAvatarUrl, inquiry?.stores?.logo_url, viewerRole]);

  const partnerInitial = (partnerName.trim()[0] ?? "T").toUpperCase();
  const subjectText = String(inquiry?.subject ?? cachedThread?.subject ?? "").trim();

  const attachmentPaths = useMemo(() => {
    const paths: string[] = [];
    for (const msg of messages) {
      if (msg.deletedAt || !msg.attachment) continue;
      const att = msg.attachment;
      if (att.kind === "image" || att.kind === "file" || att.kind === "audio") {
        paths.push(att.path);
      } else if (att.kind === "gallery") {
        for (const item of att.items) paths.push(item.path);
      }
    }
    return Array.from(new Set(paths)).slice(0, 120);
  }, [messages]);

  const pathsKey = attachmentPaths.join("|");

  const signedUrlsQ = useQuery({
    queryKey: ["chat-signed-urls", id, pathsKey],
    queryFn: async () =>
      (
        await apiRequest<{ urls: Record<string, string> }>(`/v1/chats/${id}/attachments/sign`, {
          method: "POST",
          body: { paths: attachmentPaths },
        })
      ).data.urls,
    enabled: Boolean(id) && attachmentPaths.length > 0,
    staleTime: 45 * 60_000,
  });

  const sendMut = useMutation({
    mutationFn: async (payload: { body: string; attachment?: ChatAttachmentDTO | null }) => {
      const clientMessageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return apiRequest<ChatMessageDTO>(`/v1/chats/${id}/messages`, {
        method: "POST",
        body: {
          body: payload.body,
          attachment: payload.attachment ?? undefined,
          clientMessageId,
        },
      });
    },
    onSuccess: () => {
      hapticLight();
      setDraft("");
      void queryClient.invalidateQueries({ queryKey: ["chat-messages", id] });
      void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
    },
    onError: (err) => {
      appAlert("Pesan gagal dikirim", toSafeUiErrorMessage(err));
    },
  });

  async function uploadAndSendFile(file: {
    uri: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    kind: "image" | "file" | "audio";
    durationSec?: number;
  }) {
    if (!id || closed || uploading) return;
    const maxBytes = file.kind === "audio" ? CHAT_AUDIO_MAX_BYTES : CHAT_MAX_BYTES;
    if (file.sizeBytes > maxBytes) {
      appAlert(
        "Berkas terlalu besar",
        file.kind === "audio"
          ? "Ukuran pesan suara maksimal 5 MB."
          : "Ukuran lampiran maksimal 10 MB.",
      );
      return;
    }

    setUploading(true);
    try {
      const prep = (
        await apiRequest<{
          bucket: string;
          path: string;
          token: string;
          mimeType: string;
        }>(`/v1/chats/${id}/attachments/prepare`, {
          method: "POST",
          body: { mimeType: file.mimeType, sizeBytes: file.sizeBytes },
        })
      ).data;

      const binary = await (await fetch(file.uri)).arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from("chat-attachments")
        .uploadToSignedUrl(prep.path, prep.token, binary, { contentType: prep.mimeType });
      if (upErr) throw new Error("Unggahan lampiran gagal. Coba lagi.");

      let attachment: ChatAttachmentDTO;
      if (file.kind === "audio") {
        attachment = {
          kind: "audio",
          path: prep.path,
          name: file.name,
          mime: prep.mimeType,
          size: file.sizeBytes,
          durationSec: Math.max(1, Math.min(300, Math.round(file.durationSec ?? 5))),
        };
      } else {
        attachment = {
          kind: file.kind,
          path: prep.path,
          name: file.name,
          mime: prep.mimeType,
          size: file.sizeBytes,
        };
      }

      await sendMut.mutateAsync({ body: draft.trim(), attachment });
    } catch (err) {
      appAlert("Gagal mengirim lampiran", toSafeUiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handlePickImage() {
    if (closed || uploading) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      appAlert("Izin galeri dibutuhkan", "Aktifkan izin galeri untuk melampirkan foto.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.85,
      allowsMultipleSelection: false,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    await uploadAndSendFile({
      uri: asset.uri,
      name: asset.fileName ?? "foto-chat.jpg",
      mimeType: asset.mimeType ?? "image/jpeg",
      sizeBytes: asset.fileSize ?? 500_000,
      kind: "image",
    });
  }

  async function handlePickDocument() {
    if (closed || uploading) return;
    const res = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const mime = (asset.mimeType ?? "application/octet-stream").toLowerCase();
    const kind = mime.startsWith("image/")
      ? "image"
      : mime.startsWith("audio/")
        ? "audio"
        : "file";
    await uploadAndSendFile({
      uri: asset.uri,
      name: asset.name || "lampiran",
      mimeType: mime,
      sizeBytes: asset.size ?? 100_000,
      kind,
    });
  }

  const partnerReadAt =
    viewerRole === "customer" ? inquiry?.merchant_read_at : inquiry?.customer_read_at;
  const partnerReadMs = partnerReadAt ? new Date(partnerReadAt).getTime() : null;

  const partnerReadLabel = useMemo(() => {
    if (!partnerReadAt) return "Belum ada tanda baca terbaru";
    try {
      return `Terakhir dibaca ${new Date(partnerReadAt).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
    } catch {
      return "Aktif";
    }
  }, [partnerReadAt]);

  const quickReplies = useMemo(() => matchQuickReplies(draft, viewerRole), [draft, viewerRole]);

  const showSafetyNotice = useMemo(
    () => messages.some((m) => !m.deletedAt && detectOffPlatformRisk(m.body)),
    [messages],
  );

  function handleBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/chat" as never);
  }

  function handleSend(overrideText?: string) {
    const clean = (overrideText ?? draft).trim();
    if (!clean || sendMut.isPending || closed || uploading) return;
    sendMut.mutate({ body: clean });
  }

  function handleOpenSignedUrl(rawUrl: string) {
    const safe = safeExternalHref(rawUrl);
    if (!safe) return;
    void Linking.openURL(safe);
  }

  function handleOpenPartnerDestination() {
    setInfoOpen(false);
    hapticTick();
    if (viewerRole === "customer") {
      const slug = inquiry?.stores?.slug;
      if (slug) router.push(`/store/${slug}` as never);
      else router.push("/(buyer)/teras?tab=marketplace" as never);
    } else {
      router.push("/(seller)/orders" as never);
    }
  }

  function handleOpenOrders() {
    setInfoOpen(false);
    hapticTick();
    if (viewerRole === "customer") router.push("/(buyer)/orders" as never);
    else router.push("/(seller)/orders" as never);
  }

  const softPillBg = isDark ? "#1C1D22" : "#F0F2F5";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      {/* Header Ruang Obrolan ala Facebook Messenger */}
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali ke daftar chat"
          onPress={handleBack}
          style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: 0.65 }]}
        >
          <ArrowLeft size={21} color={colors.foreground} strokeWidth={2.2} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Lihat info obrolan ${partnerName}`}
          onPress={() => {
            hapticTick();
            setInfoOpen(true);
          }}
          style={({ pressed }) => [styles.headerIdentity, pressed && { opacity: 0.72 }]}
        >
          <View style={styles.headerAvatarWrap}>
            <View
              style={[
                styles.headerAvatar,
                { backgroundColor: isDark ? "#202026" : "#EEF1F5" },
              ]}
            >
              {partnerAvatarUrl ? (
                <Image
                  source={{ uri: partnerAvatarUrl }}
                  style={styles.headerAvatarImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Text style={[styles.headerAvatarInitial, { color: colors.foreground }]}>
                  {partnerInitial}
                </Text>
              )}
            </View>
            {partnerIsOnline ? (
              <View
                style={[
                  styles.headerOnlineDot,
                  { backgroundColor: "#22C55E", borderColor: colors.terasCanvas },
                ]}
              />
            ) : null}
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[styles.partner, { color: colors.foreground }]} numberOfLines={1}>
              {partnerName}
            </Text>
            <Text
              style={[
                styles.partnerStatus,
                {
                  color:
                    partnerTyping || partnerRecording
                      ? colors.foreground
                      : partnerIsOnline
                        ? "#16A34A"
                        : colors.mutedForeground,
                  fontFamily:
                    partnerTyping || partnerRecording || partnerIsOnline
                      ? FONTS.bodySemi
                      : FONTS.body,
                },
              ]}
              numberOfLines={1}
            >
              {headerStatusText}
            </Text>
          </View>
        </Pressable>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka daftar pesanan"
            onPress={handleOpenOrders}
            style={({ pressed }) => [
              styles.headerCircleBtn,
              { backgroundColor: softPillBg, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <ReceiptText size={17} color={colors.foreground} strokeWidth={2} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Info dan privasi obrolan"
            onPress={() => {
              hapticTick();
              setInfoOpen(true);
            }}
            style={({ pressed }) => [
              styles.headerCircleBtn,
              { backgroundColor: softPillBg, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Info size={18} color={colors.foreground} strokeWidth={2.1} />
          </Pressable>
        </View>
      </View>

      {showSafetyNotice ? (
        <View
          style={[
            styles.safetyBar,
            { backgroundColor: colors.warningSoft, borderBottomColor: colors.border },
          ]}
        >
          <ShieldAlert size={16} color={colors.warningText} />
          <Text style={[styles.safetyBarText, { color: colors.warningText }]}>
            Demi keamanan, lakukan pembayaran dan serah terima hasil hanya di Ebrystore.
          </Text>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={[styles.canvas, { backgroundColor: colors.terasCanvas }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        {threadQ.isPending ? (
          <ChatThreadSkeleton />
        ) : threadQ.isError ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState
              title="Pesan terbaru belum dapat dimuat"
              onRetry={() => void threadQ.refetch()}
            />
          </View>
        ) : (
          <FlashList
            ref={chatListRef}
            data={messages}
            estimatedItemSize={76}
            keyExtractor={(item) => item.id}
            extraData={signedUrlsQ.data}
            onContentSizeChange={() => {
              if (messages.length > 0 && messages.length !== prevMsgCountRef.current) {
                prevMsgCountRef.current = messages.length;
                chatListRef.current?.scrollToEnd({ animated: messages.length > 1 });
              }
            }}
            contentContainerStyle={{ paddingBottom: 14 }}
            ListHeaderComponent={
              /* Messenger Opening Profile Hero (#42) */
              <View style={styles.heroWrap}>
                <View
                  style={[
                    styles.heroAvatar,
                    {
                      backgroundColor: isDark ? "#202026" : "#EEF1F5",
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {partnerAvatarUrl ? (
                    <Image
                      source={{ uri: partnerAvatarUrl }}
                      style={styles.heroAvatarImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.heroInitial, { color: colors.foreground }]}>
                      {partnerInitial}
                    </Text>
                  )}
                </View>

                <Text style={[styles.heroName, { color: colors.foreground }]}>{partnerName}</Text>

                {subjectText ? (
                  <Text
                    style={[styles.heroSubject, { color: colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {subjectText}
                  </Text>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  onPress={handleOpenPartnerDestination}
                  style={({ pressed }) => [
                    styles.heroActionPill,
                    {
                      backgroundColor: softPillBg,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.heroActionText, { color: colors.foreground }]}>
                    {viewerRole === "customer" ? "Lihat Toko" : "Lihat Pesanan"}
                  </Text>
                </Pressable>

                {/* Kartu Perlindungan Obrolan (#41/#42) */}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    setInfoOpen(true);
                  }}
                  style={[
                    styles.escrowNote,
                    {
                      backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "#F7F8FA",
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Lock size={13} color={colors.mutedForeground} strokeWidth={2.2} />
                  <Text style={[styles.escrowNoteText, { color: colors.mutedForeground }]}>
                    Obrolan dan lampiran dilindungi sistem escrow Ebrystore. Ketuk untuk lihat info
                    keamanan.
                  </Text>
                </Pressable>
              </View>
            }
            renderItem={({ item, index }) => {
              const mine = item.senderId === userId;
              const read =
                mine &&
                partnerReadMs !== null &&
                new Date(item.createdAt).getTime() <= partnerReadMs;
              const nextMsg = messages[index + 1];
              const showPartnerAvatar =
                !mine &&
                (!nextMsg || nextMsg.isSystem || nextMsg.senderId === userId);
              return (
                <ChatBubble
                  message={item}
                  mine={mine}
                  read={read}
                  partnerName={partnerName}
                  partnerAvatarUrl={partnerAvatarUrl}
                  showPartnerAvatar={showPartnerAvatar}
                  signedUrls={signedUrlsQ.data}
                  onOpenUrl={handleOpenSignedUrl}
                  onOpenProduct={(slug) => router.push(`/product/${slug}`)}
                />
              );
            }}
            ListEmptyComponent={
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                {viewerRole === "customer"
                  ? "Belum ada pesan. Pilih sapaan cepat di bawah atau ketik pesan Anda."
                  : "Belum ada pesan. Balas dari kolom di bawah atau ketik / untuk balasan cepat."}
              </Text>
            }
          />
        )}

        {/* Sapaan Cepat Pembeli saat Obrolan Baru (#42) */}
        {messages.length === 0 && !closed && viewerRole === "customer" && !threadQ.isPending ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.starterRow}
            style={styles.starterScroll}
          >
            {QUICK_STARTERS.map((text) => (
              <Pressable
                key={text}
                accessibilityRole="button"
                onPress={() => {
                  hapticTick();
                  handleSend(text);
                }}
                style={({ pressed }) => [
                  styles.starterChip,
                  {
                    backgroundColor: softPillBg,
                    borderColor: colors.border,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Text style={[styles.starterText, { color: colors.foreground }]}>{text}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {/* Quick Replies Seller (`/`) */}
        {quickReplies.length > 0 && !closed ? (
          <View
            style={[
              styles.qrBox,
              { backgroundColor: colors.card, borderTopColor: colors.border },
            ]}
          >
            {quickReplies.map((tpl) => (
              <Pressable
                key={tpl.command}
                onPress={() => setDraft(tpl.body)}
                style={[styles.qrRow, { borderBottomColor: colors.border }]}
              >
                <Text style={{ fontSize: 12.5, fontFamily: FONTS.bodyBold, color: colors.foreground }}>
                  {tpl.command} ·{" "}
                  <Text style={{ fontFamily: FONTS.bodySemi, color: colors.mutedForeground }}>
                    {tpl.label}
                  </Text>
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }} numberOfLines={1}>
                  {tpl.body}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Komposer Kapsul ala Facebook Messenger (#42) */}
        {closed ? (
          <View
            style={[
              styles.closedBar,
              { backgroundColor: colors.terasCanvas, borderTopColor: colors.border },
            ]}
          >
            <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13, color: colors.mutedForeground }}>
              Percakapan ini sudah ditutup.
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.composer,
              { backgroundColor: colors.terasCanvas, borderTopColor: colors.border },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim foto dari galeri"
              disabled={uploading}
              onPress={() => void handlePickImage()}
              style={({ pressed }) => [
                styles.mediaBtn,
                { backgroundColor: softPillBg, opacity: pressed || uploading ? 0.6 : 1 },
              ]}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.foreground} />
              ) : (
                <ImageIcon size={19} color={colors.foreground} strokeWidth={2} />
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lampirkan dokumen atau audio"
              disabled={uploading}
              onPress={() => void handlePickDocument()}
              style={({ pressed }) => [
                styles.mediaBtn,
                { backgroundColor: softPillBg, opacity: pressed || uploading ? 0.6 : 1 },
              ]}
            >
              <Paperclip size={18} color={colors.foreground} strokeWidth={2} />
            </Pressable>

            <TextInput
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                if (text.trim().length > 0) sendTyping();
              }}
              multiline
              maxLength={2000}
              placeholder={
                viewerRole === "customer"
                  ? "Pesan..."
                  : "Balas atau ketik / untuk cepat..."
              }
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.composerInput,
                {
                  backgroundColor: softPillBg,
                  color: colors.foreground,
                },
              ]}
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim pesan"
              disabled={!draft.trim() || sendMut.isPending || uploading}
              onPress={() => handleSend()}
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: colors.primary,
                  opacity:
                    !draft.trim() || sendMut.isPending || uploading
                      ? 0.38
                      : pressed
                        ? 0.82
                        : 1,
                },
              ]}
            >
              <SendHorizontal size={17} color={colors.primaryForeground} strokeWidth={2.2} />
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      {/* Modal Info & Privasi Obrolan ala Facebook Messenger (#43) */}
      <Modal
        visible={infoOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setInfoOpen(false)}
      >
        <SafeAreaView style={[styles.modalSafe, { backgroundColor: colors.terasCanvas }]}>
          <View
            style={[
              styles.modalHeader,
              { borderBottomColor: colors.border, backgroundColor: colors.terasCanvas },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tutup info obrolan"
              onPress={() => setInfoOpen(false)}
              style={styles.headerIconBtn}
            >
              <ArrowLeft size={21} color={colors.foreground} strokeWidth={2.2} />
            </Pressable>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Info Obrolan</Text>
            <View style={styles.headerIconBtn} />
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            {/* Profil Mitra + Badge Keamanan (#43) */}
            <View style={styles.infoHero}>
              <View
                style={[
                  styles.infoAvatar,
                  {
                    backgroundColor: isDark ? "#202026" : "#EEF1F5",
                    borderColor: colors.border,
                  },
                ]}
              >
                {partnerAvatarUrl ? (
                  <Image
                    source={{ uri: partnerAvatarUrl }}
                    style={styles.infoAvatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Text style={[styles.infoInitial, { color: colors.foreground }]}>
                    {partnerInitial}
                  </Text>
                )}
              </View>

              <Text style={[styles.infoName, { color: colors.foreground }]}>{partnerName}</Text>

              <View
                style={[
                  styles.encryptedPill,
                  { backgroundColor: softPillBg, borderColor: colors.border },
                ]}
              >
                <Lock size={12} color={colors.foreground} strokeWidth={2.2} />
                <Text style={[styles.encryptedPillText, { color: colors.foreground }]}>
                  Terlindungi escrow Ebrystore
                </Text>
              </View>

              {/* 3 Aksi Bulat ala Messenger (#43) */}
              <View style={styles.infoActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleOpenPartnerDestination}
                  style={({ pressed }) => [styles.infoActionCol, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.infoActionOrb, { backgroundColor: softPillBg }]}>
                    <Store size={20} color={colors.foreground} strokeWidth={2} />
                  </View>
                  <Text style={[styles.infoActionLabel, { color: colors.foreground }]}>
                    {viewerRole === "customer" ? "Toko" : "Pesanan"}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void toggleMute()}
                  style={({ pressed }) => [styles.infoActionCol, pressed && { opacity: 0.72 }]}
                >
                  <View
                    style={[
                      styles.infoActionOrb,
                      {
                        backgroundColor: muted ? colors.primary : softPillBg,
                      },
                    ]}
                  >
                    {muted ? (
                      <BellOff size={20} color={colors.primaryForeground} strokeWidth={2} />
                    ) : (
                      <Bell size={20} color={colors.foreground} strokeWidth={2} />
                    )}
                  </View>
                  <Text style={[styles.infoActionLabel, { color: colors.foreground }]}>
                    {muted ? "Disenyapkan" : "Senyapkan"}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={handleOpenOrders}
                  style={({ pressed }) => [styles.infoActionCol, pressed && { opacity: 0.72 }]}
                >
                  <View style={[styles.infoActionOrb, { backgroundColor: softPillBg }]}>
                    <ReceiptText size={20} color={colors.foreground} strokeWidth={2} />
                  </View>
                  <Text style={[styles.infoActionLabel, { color: colors.foreground }]}>
                    Riwayat
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Bagian Privasi & Dukungan (#43) */}
            <Text style={[styles.infoSectionTitle, { color: colors.mutedForeground }]}>
              Privasi & dukungan
            </Text>

            <View
              style={[
                styles.infoCard,
                {
                  backgroundColor: isDark ? "#15161B" : "#FFFFFF",
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
                <View style={[styles.infoRowIcon, { backgroundColor: softPillBg }]}>
                  <ShieldCheck size={17} color={colors.foreground} strokeWidth={2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoRowTitle, { color: colors.foreground }]}>
                    Perlindungan transaksi Ebrystore
                  </Text>
                  <Text style={[styles.infoRowSub, { color: colors.mutedForeground }]}>
                    Aktif · Deteksi risiko transaksi di luar platform menyala
                  </Text>
                </View>
              </View>

              <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
                <View style={[styles.infoRowIcon, { backgroundColor: softPillBg }]}>
                  <Eye size={17} color={colors.foreground} strokeWidth={2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoRowTitle, { color: colors.foreground }]}>
                    Laporan dibaca
                  </Text>
                  <Text style={[styles.infoRowSub, { color: colors.mutedForeground }]}>
                    {partnerReadLabel}
                  </Text>
                </View>
              </View>

              <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
                <View style={[styles.infoRowIcon, { backgroundColor: softPillBg }]}>
                  <Clock size={17} color={colors.foreground} strokeWidth={2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoRowTitle, { color: colors.foreground }]}>
                    Akses lampiran privat
                  </Text>
                  <Text style={[styles.infoRowSub, { color: colors.mutedForeground }]}>
                    Tautan bertanda tangan kedaluwarsa otomatis setiap 1 jam
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setInfoOpen(false);
                  hapticTick();
                  router.push("/help" as never);
                }}
                style={({ pressed }) => [
                  styles.infoRowLast,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <View
                  style={[
                    styles.infoRowIcon,
                    { backgroundColor: colors.destructiveSoft },
                  ]}
                >
                  <Flag size={16} color={colors.destructiveText} strokeWidth={2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.infoRowTitle, { color: colors.destructiveText }]}>
                    Laporkan kendala atau bantuan
                  </Text>
                  <Text style={[styles.infoRowSub, { color: colors.mutedForeground }]}>
                    Hubungi tim dukungan Ebrystore bila terjadi masalah transaksi
                  </Text>
                </View>
                <ChevronRight size={17} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headerIdentity: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerAvatarWrap: {
    position: "relative",
    width: 38,
    height: 38,
  },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  headerAvatarImg: {
    width: 38,
    height: 38,
  },
  headerAvatarInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  headerOnlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  partner: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15.5,
    letterSpacing: -0.2,
  },
  partnerStatus: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingRight: 4,
  },
  headerCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  safetyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: SPACING.block,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  safetyBarText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  canvas: { flex: 1 },
  heroWrap: {
    alignItems: "center",
    paddingHorizontal: 28,
    paddingTop: 22,
    paddingBottom: 18,
    gap: 8,
  },
  heroAvatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  heroAvatarImg: {
    width: 76,
    height: 76,
  },
  heroInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 28,
  },
  heroName: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.35,
    textAlign: "center",
    marginTop: 2,
  },
  heroSubject: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  heroActionPill: {
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
  },
  heroActionText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  escrowNote: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: "100%",
  },
  escrowNoteText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  emptyHint: {
    textAlign: "center",
    paddingHorizontal: 32,
    paddingVertical: 14,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
  },
  starterScroll: {
    flexGrow: 0,
  },
  starterRow: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  starterChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  starterText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  qrBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: 190,
  },
  qrRow: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  closedBar: {
    padding: SPACING.block,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  mediaBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 116,
    borderRadius: 22,
    paddingHorizontal: 15,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 15,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  modalSafe: {
    flex: 1,
  },
  modalHeader: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.25,
  },
  modalBody: {
    paddingHorizontal: SPACING.block,
    paddingBottom: 36,
  },
  infoHero: {
    alignItems: "center",
    paddingTop: 22,
    paddingBottom: 24,
    gap: 10,
  },
  infoAvatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  infoAvatarImg: {
    width: 84,
    height: 84,
  },
  infoInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 32,
  },
  infoName: {
    fontFamily: FONTS.displayBold,
    fontSize: 21,
    letterSpacing: -0.4,
    textAlign: "center",
  },
  encryptedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  encryptedPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  infoActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 28,
    marginTop: 10,
  },
  infoActionCol: {
    alignItems: "center",
    gap: 7,
    width: 74,
  },
  infoActionOrb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  infoActionLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    textAlign: "center",
  },
  infoSectionTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    marginBottom: 8,
    marginLeft: 4,
  },
  infoCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    overflow: "hidden",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  infoRowLast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  infoRowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  infoRowTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  infoRowSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16.5,
    marginTop: 2,
  },
});
