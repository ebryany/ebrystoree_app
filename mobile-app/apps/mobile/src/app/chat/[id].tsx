import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { ArrowLeft, Paperclip, SendHorizontal, ShieldAlert } from "lucide-react-native";
import {
  CHAT_AUDIO_MAX_BYTES,
  CHAT_MAX_BYTES,
  detectOffPlatformRisk,
  matchQuickReplies,
  safeExternalHref,
  toSafeUiErrorMessage,
  type ChatAttachmentDTO,
  type ChatMessageDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { useChatThreadRealtime } from "../../services/realtime";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { RADIUS, SPACING } from "../../theme/tokens";
import { ChatBubble } from "../../components/ChatComponents";
import { ChatThreadSkeleton, ErrorState } from "../../components/States";
import { appAlert } from "../../components/FeedbackHost";

/**
 * Layar Ruang Chat Universal (Buyer & Seller):
 * Mengikuti desain `.buyer-chat` modern (header netral tanpa bar hijau/badge Live,
 * kanvas polos `background`, lampiran foto/dokumen/pesan suara bertanda tangan SEC-007,
 * quick-reply `/` khusus seller, dan peringatan keamanan off-platform).
 */
export default function ChatThreadScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const viewerRole = mode === "seller" ? "seller" : "customer";
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const chatListRef = useRef<FlashList<ChatMessageDTO>>(null);
  const prevMsgCountRef = useRef(0);

  useChatThreadRealtime(id);

  const threadQ = useQuery({
    queryKey: ["chat-messages", id],
    queryFn: async () =>
      (await apiRequest<{ inquiry: any; messages: ChatMessageDTO[] }>(`/v1/chats/${id}/messages`)).data,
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
        file.kind === "audio" ? "Ukuran pesan suara maksimal 5 MB." : "Ukuran lampiran maksimal 10 MB.",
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

  function handleAttachmentMenu() {
    if (closed || uploading) return;
    appAlert("Kirim Lampiran", "Pilih jenis berkas yang ingin dikirim.", [
      { text: "Foto dari Galeri", onPress: () => void handlePickImage() },
      { text: "Dokumen / Audio", onPress: () => void handlePickDocument() },
      { text: "Batal", style: "cancel" },
    ]);
  }

  const partnerName =
    viewerRole === "customer"
      ? String(inquiry?.stores?.name ?? "Toko")
      : String(inquiry?.profiles?.full_name ?? "Pelanggan");

  const partnerReadAt =
    viewerRole === "customer" ? inquiry?.merchant_read_at : inquiry?.customer_read_at;
  const partnerReadMs = partnerReadAt ? new Date(partnerReadAt).getTime() : null;

  const quickReplies = useMemo(() => matchQuickReplies(draft, viewerRole), [draft, viewerRole]);

  const showSafetyNotice = useMemo(
    () => messages.some((m) => !m.deletedAt && detectOffPlatformRisk(m.body)),
    [messages],
  );

  function handleSend() {
    const clean = draft.trim();
    if (!clean || sendMut.isPending || closed || uploading) return;
    sendMut.mutate({ body: clean });
  }

  function handleOpenSignedUrl(rawUrl: string) {
    const safe = safeExternalHref(rawUrl);
    if (!safe) return;
    void Linking.openURL(safe);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.card }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali ke daftar chat" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.partner, { color: colors.foreground }]} numberOfLines={1}>
            {partnerName}
          </Text>
          <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
            {viewerRole === "customer" ? "Toko" : "Pembeli"}
          </Text>
        </View>
      </View>

      {showSafetyNotice ? (
        <View style={[styles.safetyBar, { backgroundColor: colors.warningSoft, borderBottomColor: colors.border }]}>
          <ShieldAlert size={16} color={colors.warningText} />
          <Text style={{ flex: 1, fontSize: 12, color: colors.warningText }}>
            Demi keamanan, lakukan pembayaran dan serah terima hasil hanya di Ebrystore.
          </Text>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={[styles.canvas, { backgroundColor: colors.background }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        {threadQ.isPending ? (
          <ChatThreadSkeleton />
        ) : threadQ.isError ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState title="Pesan terbaru belum dapat dimuat" onRetry={() => void threadQ.refetch()} />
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
            contentContainerStyle={{ paddingVertical: 12 }}
            renderItem={({ item }) => {
              const mine = item.senderId === userId;
              const read =
                mine && partnerReadMs !== null && new Date(item.createdAt).getTime() <= partnerReadMs;
              return (
                <ChatBubble
                  message={item}
                  mine={mine}
                  read={read}
                  signedUrls={signedUrlsQ.data}
                  onOpenUrl={handleOpenSignedUrl}
                  onOpenProduct={(slug) => router.push(`/product/${slug}`)}
                />
              );
            }}
            ListEmptyComponent={
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                {viewerRole === "customer"
                  ? "Belum ada pesan. Gunakan kolom di bawah untuk memulai percakapan."
                  : "Belum ada pesan. Balas dari kolom di bawah atau ketik / untuk balasan cepat."}
              </Text>
            }
          />
        )}

        {quickReplies.length > 0 && !closed ? (
          <View style={[styles.qrBox, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
            {quickReplies.map((tpl) => (
              <Pressable
                key={tpl.command}
                onPress={() => setDraft(tpl.body)}
                style={[styles.qrRow, { borderBottomColor: colors.border }]}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: colors.primary }}>
                  {tpl.command} · <Text style={{ color: colors.foreground }}>{tpl.label}</Text>
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }} numberOfLines={1}>
                  {tpl.body}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {closed ? (
          <View style={[styles.closedBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
            <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
              Percakapan ini sudah ditutup.
            </Text>
          </View>
        ) : (
          <View style={[styles.composer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim lampiran"
              disabled={uploading}
              onPress={handleAttachmentMenu}
              style={[styles.attachBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Paperclip size={18} color={colors.foreground} />
              )}
            </Pressable>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={2000}
              placeholder={
                viewerRole === "customer"
                  ? "Ketik pesan..."
                  : "Ketik balasan atau / untuk cepat..."
              }
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.composerInput,
                { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim pesan"
              disabled={!draft.trim() || sendMut.isPending || uploading}
              onPress={handleSend}
              style={[
                styles.sendBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: !draft.trim() || sendMut.isPending || uploading ? 0.45 : 1,
                },
              ]}
            >
              <SendHorizontal size={18} color={colors.primaryForeground} />
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  partner: { fontSize: 15.5, fontWeight: "700" },
  safetyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: SPACING.block,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  canvas: { flex: 1 },
  emptyHint: { textAlign: "center", padding: 32, fontSize: 13.5, lineHeight: 20 },
  qrBox: { borderTopWidth: 1, maxHeight: 190 },
  qrRow: { paddingHorizontal: SPACING.block, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  closedBar: { padding: SPACING.block, borderTopWidth: 1, alignItems: "center" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  attachBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  composerInput: {
    flex: 1,
    minHeight: SPACING.tapMin,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
  },
  sendBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
