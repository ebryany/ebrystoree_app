import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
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
import * as Clipboard from "expo-clipboard";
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
  Copy,
  Eye,
  FileText,
  Flag,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  MoreVertical,
  Plus,
  ReceiptText,
  Reply,
  Search,
  SendHorizontal,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  X,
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
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { ChatBubble, ChatDateDivider } from "../../components/ChatComponents";
import {
  ChatLocationPickerSheet,
  ChatLocationViewerSheet,
  type SharedLocationPayload,
} from "../../components/ChatLocationMap";
import {
  SocialActionSheet,
  SocialBottomSheet,
  type SocialActionItem,
} from "../../components/SocialBottomSheet";
import { ChatThreadSkeleton, ErrorState } from "../../components/States";
import { appAlert, confirmDialog, flashCheckPill } from "../../components/FeedbackHost";

const QUICK_STARTERS = [
  "Halo, apakah produk ini masih tersedia?",
  "Boleh info detail dan garansinya?",
  "Estimasi proses berapa lama ya?",
];

const QUICK_REACTIONS = ["👍", "❤️", "😂", "🙏", "🔥"] as const;

type ChatListRow =
  | { kind: "date"; key: string; label: string }
  | { kind: "message"; key: string; message: ChatMessageDTO; msgIndex: number };

type MediaFilter = "all" | "image" | "file" | "location";

function getLocalDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDateDividerLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const todayKey = getLocalDayKey(now.toISOString());
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getLocalDayKey(yest.toISOString());
  const targetKey = getLocalDayKey(iso);
  if (targetKey === todayKey) return "Hari ini";
  if (targetKey === yestKey) return "Kemarin";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function summarizeMessageSnippet(msg: ChatMessageDTO): string {
  if (msg.deletedAt) return "Pesan ini dihapus";
  if (msg.body.trim().length > 0) return msg.body.trim();
  const att = msg.attachment;
  if (!att) return "Pesan";
  if (att.kind === "location") return `Lokasi: ${att.label || att.address || "Pin peta"}`;
  if (att.kind === "image" || att.kind === "gallery") return "Foto";
  if (att.kind === "file") return `Dokumen: ${att.name}`;
  if (att.kind === "audio") return "Pesan suara";
  if (att.kind === "product") return `Produk: ${att.name ?? "Produk"}`;
  if (att.kind === "service") return `Jasa: ${att.name ?? "Layanan"}`;
  if (att.kind === "service_offer") return `Penawaran Jasa: ${att.title}`;
  return "Lampiran";
}

/**
 * Layar Ruang Chat Universal (Buyer & Seller) bergaya WhatsApp modern selaras Ebrystore:
 * - Header bersih dengan status online real-time, pintasan pesanan, dan menu titik tiga (`⋮`).
 * - Kanvas obrolan hangat dengan pembatas tanggal ("Hari ini", "Kemarin"), gelembung berekor,
 *   kutipan balasan (reply), reaksi emoji, tekan-lama aksi pesan, dan pratinjau peta lokasi.
 * - Komposer dengan tombol `+` Attachment Tray (Galeri Foto, Dokumen, Bagikan Lokasi, Pesanan).
 */
export default function ChatThreadScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const viewerRole = mode === "seller" ? "seller" : "customer";
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [muted, setMuted] = useState(false);

  // Sheet & panel states (dipastikan tidak saling menumpuk dua <Modal> sekaligus)
  const [menuOpen, setMenuOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mediaSheetOpen, setMediaSheetOpen] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const [attachTrayOpen, setAttachTrayOpen] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [viewingLocation, setViewingLocation] = useState<SharedLocationPayload | null>(null);

  // In-chat search, reply, & long-press message actions
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replyTarget, setReplyTarget] = useState<ChatMessageDTO | null>(null);
  const [actionMessage, setActionMessage] = useState<ChatMessageDTO | null>(null);

  const chatListRef = useRef<FlashList<ChatListRow>>(null);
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

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessageDTO>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return messages;
    return messages.filter((m) => {
      if (m.deletedAt) return false;
      if (m.body.toLowerCase().includes(q)) return true;
      const att = m.attachment;
      if (!att) return false;
      if (att.kind === "location") {
        return `${att.label ?? ""} ${att.address ?? ""}`.toLowerCase().includes(q);
      }
      if (att.kind === "file" || att.kind === "image" || att.kind === "audio") {
        return att.name.toLowerCase().includes(q);
      }
      if (att.kind === "product" || att.kind === "service") {
        return (att.name ?? "").toLowerCase().includes(q);
      }
      return false;
    });
  }, [messages, searchOpen, searchQuery]);

  const listRows = useMemo<ChatListRow[]>(() => {
    const out: ChatListRow[] = [];
    let lastDay = "";
    filteredMessages.forEach((msg, msgIndex) => {
      const dayKey = getLocalDayKey(msg.createdAt);
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        const label = formatDateDividerLabel(msg.createdAt);
        if (label) {
          out.push({ kind: "date", key: `day-${dayKey}-${msg.id}`, label });
        }
      }
      out.push({ kind: "message", key: msg.id, message: msg, msgIndex });
    });
    return out;
  }, [filteredMessages]);

  const sharedMediaItems = useMemo(() => {
    const out: Array<{
      id: string;
      kind: "image" | "file" | "location";
      createdAt: string;
      path?: string;
      name?: string;
      size?: number;
      location?: SharedLocationPayload;
    }> = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (!msg || msg.deletedAt || !msg.attachment) continue;
      const att = msg.attachment;
      if (att.kind === "image") {
        out.push({ id: msg.id, kind: "image", createdAt: msg.createdAt, path: att.path, name: att.name });
      } else if (att.kind === "gallery") {
        att.items.forEach((it, idx) => {
          out.push({
            id: `${msg.id}-${idx}`,
            kind: "image",
            createdAt: msg.createdAt,
            path: it.path,
            name: it.name,
          });
        });
      } else if (att.kind === "file" || att.kind === "audio") {
        out.push({
          id: msg.id,
          kind: "file",
          createdAt: msg.createdAt,
          path: att.path,
          name: att.name,
          size: att.size,
        });
      } else if (att.kind === "location") {
        out.push({
          id: msg.id,
          kind: "location",
          createdAt: msg.createdAt,
          location: {
            lat: att.lat,
            lng: att.lng,
            label: att.label,
            address: att.address,
          },
        });
      }
    }
    return out;
  }, [messages]);

  const visibleMediaItems = useMemo(
    () =>
      mediaFilter === "all"
        ? sharedMediaItems
        : sharedMediaItems.filter((it) => it.kind === mediaFilter),
    [sharedMediaItems, mediaFilter],
  );

  const sendMut = useMutation({
    mutationFn: async (payload: {
      body: string;
      attachment?: ChatAttachmentDTO | null;
      replyToId?: string | null;
      clientMessageId?: string;
    }) => {
      const clientMessageId =
        payload.clientMessageId ?? `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return apiRequest<ChatMessageDTO>(`/v1/chats/${id}/messages`, {
        method: "POST",
        body: {
          body: payload.body,
          attachment: payload.attachment ?? undefined,
          replyToId: payload.replyToId ?? undefined,
          clientMessageId,
        },
      });
    },
    onMutate: async (payload) => {
      if (!id || !userId) {
        return {
          prev: undefined,
          tempId: null as string | null,
          prevDraft: draft,
          prevReply: replyTarget,
        };
      }
      const clientMessageId =
        payload.clientMessageId ?? `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const tempId = `opt-${clientMessageId}`;
      const prevDraft = draft;
      const prevReply = replyTarget;
      hapticLight();
      setDraft("");
      setReplyTarget(null);
      setAttachTrayOpen(false);
      await queryClient.cancelQueries({ queryKey: ["chat-messages", id] });
      const prev = queryClient.getQueryData<{ inquiry: any; messages: ChatMessageDTO[] }>([
        "chat-messages",
        id,
      ]);
      const optimisticMsg: ChatMessageDTO = {
        id: tempId,
        inquiryId: id,
        senderId: userId,
        senderRole: viewerRole === "seller" ? "seller" : "customer",
        body: payload.body,
        attachment: payload.attachment ?? null,
        replyToId: payload.replyToId ?? null,
        reactions: {},
        isSystem: false,
        editedAt: null,
        deletedAt: null,
        createdAt: new Date().toISOString(),
      };
      if (prev) {
        queryClient.setQueryData<{ inquiry: any; messages: ChatMessageDTO[] }>(
          ["chat-messages", id],
          {
            ...prev,
            messages: [...prev.messages, optimisticMsg],
          },
        );
      }
      return { prev, tempId, prevDraft, prevReply };
    },
    onSuccess: (res, _vars, ctx) => {
      const serverMsg = res.data;
      if (id && serverMsg) {
        queryClient.setQueryData<{ inquiry: any; messages: ChatMessageDTO[] }>(
          ["chat-messages", id],
          (curr) => {
            if (!curr) return curr;
            const filtered = curr.messages.filter(
              (m) => m.id !== ctx?.tempId && m.id !== serverMsg.id,
            );
            return { ...curr, messages: [...filtered, serverMsg] };
          },
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["chat-messages", id] });
      void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
    },
    onError: (err, vars, ctx) => {
      if (ctx?.prev && id) {
        queryClient.setQueryData(["chat-messages", id], ctx.prev);
      }
      if (!vars.attachment && ctx?.prevDraft) {
        setDraft(ctx.prevDraft);
      }
      if (ctx?.prevReply) setReplyTarget(ctx.prevReply);
      appAlert("Pesan gagal dikirim", toSafeUiErrorMessage(err));
    },
  });

  const reactMut = useMutation({
    mutationFn: async ({ messageId, emoji }: { messageId: string; emoji: string }) =>
      apiRequest<{ reactions: Record<string, string[]> }>(
        `/v1/chats/${id}/messages/${messageId}/react`,
        { method: "POST", body: { emoji } },
      ),
    onSuccess: (res, vars) => {
      if (!id) return;
      queryClient.setQueryData<{ inquiry: any; messages: ChatMessageDTO[] }>(
        ["chat-messages", id],
        (curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            messages: curr.messages.map((m) =>
              m.id === vars.messageId ? { ...m, reactions: res.data.reactions ?? {} } : m,
            ),
          };
        },
      );
    },
    onError: (err) => {
      appAlert("Reaksi gagal disimpan", toSafeUiErrorMessage(err));
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (messageId: string) =>
      apiRequest<{ deleted: boolean }>(`/v1/chats/${id}/messages/${messageId}`, {
        method: "DELETE",
      }),
    onSuccess: (_res, messageId) => {
      if (!id) return;
      const nowIso = new Date().toISOString();
      queryClient.setQueryData<{ inquiry: any; messages: ChatMessageDTO[] }>(
        ["chat-messages", id],
        (curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            messages: curr.messages.map((m) =>
              m.id === messageId ? { ...m, deletedAt: nowIso, body: "", attachment: null } : m,
            ),
          };
        },
      );
      flashCheckPill("Pesan dihapus");
      void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
    },
    onError: (err) => {
      appAlert("Pesan gagal dihapus", toSafeUiErrorMessage(err));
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

      await sendMut.mutateAsync({
        body: draft.trim(),
        attachment,
        replyToId: replyTarget?.id ?? null,
      });
    } catch (err) {
      appAlert("Gagal mengirim lampiran", toSafeUiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function handlePickImage() {
    if (closed || uploading) return;
    setAttachTrayOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      appAlert("Izin galeri dibutuhkan", "Aktifkan izin galeri untuk melampirkan foto.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.78,
      exif: false,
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
    setAttachTrayOpen(false);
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

  const handleSendLocation = useCallback(
    (locAtt: Extract<ChatAttachmentDTO, { kind: "location" }>) => {
      if (closed || sendMut.isPending) return;
      setLocationPickerOpen(false);
      sendMut.mutate({
        body: "",
        attachment: locAtt,
        replyToId: replyTarget?.id ?? null,
      });
    },
    [closed, sendMut, replyTarget?.id],
  );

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
    sendMut.mutate({ body: clean, replyToId: replyTarget?.id ?? null });
  }

  const handleOpenSignedUrl = useCallback((rawUrl: string) => {
    const safe = safeExternalHref(rawUrl);
    if (!safe) return;
    void Linking.openURL(safe);
  }, []);

  const handleOpenProduct = useCallback((slug: string) => {
    router.push(`/product/${slug}`);
  }, []);

  const handleOpenLocationViewer = useCallback((loc: SharedLocationPayload) => {
    setViewingLocation(loc);
  }, []);

  const handleLongPressMessage = useCallback((msg: ChatMessageDTO) => {
    if (msg.isSystem || msg.deletedAt || msg.id.startsWith("opt-")) return;
    hapticTick();
    setActionMessage(msg);
  }, []);

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (closed || messageId.startsWith("opt-")) return;
      hapticTick();
      reactMut.mutate({ messageId, emoji });
    },
    [closed, reactMut],
  );

  const handleOpenPartnerDestination = useCallback(() => {
    setInfoOpen(false);
    setMenuOpen(false);
    hapticTick();
    if (viewerRole === "customer") {
      const slug = inquiry?.stores?.slug;
      if (slug) router.push(`/store/${slug}` as never);
      else router.push("/(buyer)/teras?tab=marketplace" as never);
    } else {
      router.push("/(seller)/orders" as never);
    }
  }, [inquiry?.stores?.slug, viewerRole]);

  const handleOpenOrders = useCallback(() => {
    setInfoOpen(false);
    setMenuOpen(false);
    setAttachTrayOpen(false);
    hapticTick();
    if (viewerRole === "customer") router.push("/(buyer)/orders" as never);
    else router.push("/(seller)/orders" as never);
  }, [viewerRole]);

  const renderRowItem = useCallback(
    ({ item }: { item: ChatListRow }) => {
      if (item.kind === "date") {
        return <ChatDateDivider label={item.label} />;
      }
      const msg = item.message;
      const mine = msg.senderId === userId;
      const pending = msg.id.startsWith("opt-");
      const read =
        mine &&
        !pending &&
        partnerReadMs !== null &&
        new Date(msg.createdAt).getTime() <= partnerReadMs;
      const nextMsg = filteredMessages[item.msgIndex + 1];
      const showPartnerAvatar =
        !mine && (!nextMsg || nextMsg.isSystem || nextMsg.senderId === userId);
      const replyToMessage = msg.replyToId ? (messageById.get(msg.replyToId) ?? null) : null;

      return (
        <ChatBubble
          message={msg}
          mine={mine}
          read={read}
          pending={pending}
          partnerName={partnerName}
          partnerAvatarUrl={partnerAvatarUrl}
          showPartnerAvatar={showPartnerAvatar}
          currentUserId={userId}
          replyToMessage={replyToMessage}
          signedUrls={signedUrlsQ.data}
          onOpenUrl={handleOpenSignedUrl}
          onOpenProduct={handleOpenProduct}
          onOpenLocationMap={handleOpenLocationViewer}
          onLongPress={handleLongPressMessage}
          onToggleReaction={handleToggleReaction}
        />
      );
    },
    [
      userId,
      partnerReadMs,
      filteredMessages,
      messageById,
      partnerName,
      partnerAvatarUrl,
      signedUrlsQ.data,
      handleOpenSignedUrl,
      handleOpenProduct,
      handleOpenLocationViewer,
      handleLongPressMessage,
      handleToggleReaction,
    ],
  );

  // Menu Titik Tiga (⋮) ala WhatsApp: semua item nyata & fungsional
  const headerMenuGroups = useMemo<SocialActionItem[][]>(() => {
    const group1: SocialActionItem[] = [
      {
        id: "search-chat",
        label: "Cari pesan dalam chat",
        subtitle: "Temukan teks, dokumen, atau alamat lokasi",
        icon: <Search size={18} color={colors.foreground} strokeWidth={2} />,
        onPress: () => {
          setMenuOpen(false);
          setSearchOpen(true);
        },
      },
      {
        id: "media-gallery",
        label: "Media, berkas & lokasi",
        subtitle:
          sharedMediaItems.length > 0
            ? `${sharedMediaItems.length} lampiran dibagikan`
            : "Belum ada lampiran dibagikan",
        icon: <FolderOpen size={18} color={colors.foreground} strokeWidth={2} />,
        onPress: () => {
          setMenuOpen(false);
          setTimeout(() => setMediaSheetOpen(true), 220);
        },
      },
      {
        id: "chat-info",
        label: "Info obrolan & keamanan",
        subtitle: "Detail mitra, laporan dibaca, dan perlindungan",
        icon: <Info size={18} color={colors.foreground} strokeWidth={2} />,
        onPress: () => {
          setMenuOpen(false);
          setTimeout(() => setInfoOpen(true), 220);
        },
      },
    ];

    const group2: SocialActionItem[] = [
      {
        id: "partner-dest",
        label: viewerRole === "customer" ? "Kunjungi halaman toko" : "Kelola pesanan pelanggan",
        icon: <Store size={18} color={colors.foreground} strokeWidth={2} />,
        onPress: handleOpenPartnerDestination,
      },
      {
        id: "orders",
        label: "Buka daftar pesanan",
        icon: <ReceiptText size={18} color={colors.foreground} strokeWidth={2} />,
        onPress: handleOpenOrders,
      },
      {
        id: "mute",
        label: muted ? "Aktifkan notifikasi obrolan" : "Senyapkan notifikasi obrolan",
        icon: muted ? (
          <Bell size={18} color={colors.foreground} strokeWidth={2} />
        ) : (
          <BellOff size={18} color={colors.foreground} strokeWidth={2} />
        ),
        onPress: () => {
          setMenuOpen(false);
          void toggleMute();
        },
      },
    ];

    const group3: SocialActionItem[] = [
      {
        id: "report-help",
        label: "Laporkan kendala & Pusat Bantuan",
        destructive: true,
        icon: <Flag size={18} color={colors.destructiveText} strokeWidth={2} />,
        onPress: () => {
          setMenuOpen(false);
          router.push("/help" as never);
        },
      },
    ];

    return [group1, group2, group3];
  }, [
    colors.foreground,
    colors.destructiveText,
    sharedMediaItems.length,
    viewerRole,
    handleOpenPartnerDestination,
    handleOpenOrders,
    muted,
    toggleMute,
  ]);

  const chatWallpaperBg = isDark ? "#0C0F13" : "#EFECE6";
  const chromeBg = isDark ? "#13161C" : "#FFFFFF";
  const softPillBg = isDark ? "#1C1F27" : "#F1F3F6";
  const sendAccentBg = isDark ? "#2DD4BF" : "#0E7C71";
  const sendAccentFg = isDark ? "#061614" : "#FFFFFF";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: chromeBg }]}>
      {/* Header Ruang Obrolan Bergaya WhatsApp Modern */}
      <View
        style={[
          styles.header,
          { backgroundColor: chromeBg, borderBottomColor: colors.border },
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
                { backgroundColor: isDark ? "#20242D" : "#EEF1F5" },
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
                  { backgroundColor: "#22C55E", borderColor: chromeBg },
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
                      ? isDark
                        ? "#2DD4BF"
                        : "#0E7C71"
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
            accessibilityLabel="Menu obrolan lainnya"
            onPress={() => {
              hapticTick();
              setAttachTrayOpen(false);
              setMenuOpen(true);
            }}
            style={({ pressed }) => [
              styles.headerCircleBtn,
              { backgroundColor: softPillBg, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <MoreVertical size={18} color={colors.foreground} strokeWidth={2.2} />
          </Pressable>
        </View>
      </View>

      {/* Bilah Pencarian Dalam Chat */}
      {searchOpen ? (
        <View
          style={[
            styles.searchBarRow,
            { backgroundColor: chromeBg, borderBottomColor: colors.border },
          ]}
        >
          <View style={[styles.searchField, { backgroundColor: softPillBg }]}>
            <Search size={15} color={colors.mutedForeground} strokeWidth={2} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
              placeholder="Cari teks, berkas, atau lokasi..."
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
            />
            {searchQuery.trim().length > 0 ? (
              <Text style={[styles.searchCount, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {filteredMessages.length}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup pencarian chat"
            onPress={() => {
              setSearchOpen(false);
              setSearchQuery("");
            }}
            style={styles.searchCloseBtn}
          >
            <Text style={[styles.searchCloseText, { color: isDark ? "#2DD4BF" : "#0E7C71" }]}>
              Tutup
            </Text>
          </Pressable>
        </View>
      ) : null}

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
        style={[styles.canvas, { backgroundColor: chatWallpaperBg }]}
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
            data={listRows}
            estimatedItemSize={82}
            keyExtractor={(item) => item.key}
            getItemType={(item) => item.kind}
            extraData={{ urls: signedUrlsQ.data, count: listRows.length }}
            onContentSizeChange={() => {
              if (
                !searchOpen &&
                messages.length > 0 &&
                messages.length !== prevMsgCountRef.current
              ) {
                prevMsgCountRef.current = messages.length;
                chatListRef.current?.scrollToEnd({ animated: messages.length > 1 });
              }
            }}
            contentContainerStyle={{ paddingBottom: 16 }}
            ListHeaderComponent={
              searchOpen && searchQuery.trim().length > 0 ? null : (
                <View style={styles.heroWrap}>
                  <View
                    style={[
                      styles.heroAvatar,
                      {
                        backgroundColor: isDark ? "#1C2029" : "#FFFFFF",
                        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)",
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
                        backgroundColor: isDark ? "#1A1E26" : "#FFFFFF",
                        borderColor: isDark ? "rgba(255,255,255,0.09)" : "rgba(15,23,42,0.08)",
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.heroActionText, { color: colors.foreground }]}>
                      {viewerRole === "customer" ? "Lihat Toko" : "Lihat Pesanan"}
                    </Text>
                  </Pressable>
                </View>
              )
            }
            renderItem={renderRowItem}
            ListEmptyComponent={
              <Text style={[styles.emptyHint, { color: colors.mutedForeground }]}>
                {searchOpen && searchQuery.trim().length > 0
                  ? `Tidak ada pesan yang cocok dengan "${searchQuery.trim()}".`
                  : viewerRole === "customer"
                    ? "Belum ada pesan. Pilih sapaan cepat di bawah atau ketik pesan kamu."
                    : "Belum ada pesan. Balas dari kolom di bawah atau ketik / untuk balasan cepat."}
              </Text>
            }
          />
        )}

        {/* Sapaan Cepat Pembeli saat Obrolan Baru */}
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
                    backgroundColor: isDark ? "#1A1E26" : "#FFFFFF",
                    borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)",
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
              { backgroundColor: chromeBg, borderTopColor: colors.border },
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

        {/* Bar Kutipan Balasan (Reply Target) */}
        {replyTarget && !closed ? (
          <View
            style={[
              styles.replyPreviewBar,
              { backgroundColor: chromeBg, borderTopColor: colors.border },
            ]}
          >
            <View
              style={[
                styles.replyPreviewInner,
                {
                  backgroundColor: softPillBg,
                  borderLeftColor: isDark ? "#2DD4BF" : "#0E7C71",
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.replyPreviewAuthor,
                    { color: isDark ? "#2DD4BF" : "#0E7C71" },
                  ]}
                  numberOfLines={1}
                >
                  Membalas {replyTarget.senderId === userId ? "Kamu" : partnerName}
                </Text>
                <Text
                  style={[styles.replyPreviewSnippet, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {summarizeMessageSnippet(replyTarget)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Batalkan balasan"
                onPress={() => setReplyTarget(null)}
                hitSlop={8}
                style={styles.replyCancelBtn}
              >
                <X size={16} color={colors.mutedForeground} strokeWidth={2.2} />
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Tray Lampiran Bergaya WhatsApp (+) */}
        {attachTrayOpen && !closed ? (
          <View
            style={[
              styles.attachTray,
              { backgroundColor: chromeBg, borderTopColor: colors.border },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kirim foto dari galeri"
              onPress={() => void handlePickImage()}
              style={({ pressed }) => [styles.attachTile, pressed && { opacity: 0.72 }]}
            >
              <View
                style={[
                  styles.attachOrb,
                  { backgroundColor: isDark ? "rgba(45,212,191,0.16)" : "#E6F6F4" },
                ]}
              >
                <ImageIcon size={21} color={isDark ? "#2DD4BF" : "#0E7C71"} strokeWidth={2} />
              </View>
              <Text style={[styles.attachLabel, { color: colors.foreground }]}>Galeri Foto</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lampirkan dokumen"
              onPress={() => void handlePickDocument()}
              style={({ pressed }) => [styles.attachTile, pressed && { opacity: 0.72 }]}
            >
              <View
                style={[
                  styles.attachOrb,
                  { backgroundColor: isDark ? "rgba(99,102,241,0.18)" : "#EEF2FF" },
                ]}
              >
                <FileText size={21} color={isDark ? "#818CF8" : "#4F46E5"} strokeWidth={2} />
              </View>
              <Text style={[styles.attachLabel, { color: colors.foreground }]}>Dokumen</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bagikan lokasi peta"
              onPress={() => {
                hapticTick();
                setAttachTrayOpen(false);
                setLocationPickerOpen(true);
              }}
              style={({ pressed }) => [styles.attachTile, pressed && { opacity: 0.72 }]}
            >
              <View
                style={[
                  styles.attachOrb,
                  { backgroundColor: isDark ? "rgba(239,68,68,0.18)" : "#FEF2F2" },
                ]}
              >
                <MapPin size={21} color="#EF4444" strokeWidth={2.1} />
              </View>
              <Text style={[styles.attachLabel, { color: colors.foreground }]}>Lokasi</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buka daftar pesanan"
              onPress={handleOpenOrders}
              style={({ pressed }) => [styles.attachTile, pressed && { opacity: 0.72 }]}
            >
              <View
                style={[
                  styles.attachOrb,
                  { backgroundColor: isDark ? "rgba(245,158,11,0.18)" : "#FEF3C7" },
                ]}
              >
                <ReceiptText size={21} color={isDark ? "#FBBF24" : "#B45309"} strokeWidth={2} />
              </View>
              <Text style={[styles.attachLabel, { color: colors.foreground }]}>Pesanan</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Komposer Pesan WhatsApp Modern */}
        {closed ? (
          <View
            style={[
              styles.closedBar,
              { backgroundColor: chromeBg, borderTopColor: colors.border },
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
              { backgroundColor: chromeBg, borderTopColor: colors.border },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={attachTrayOpen ? "Tutup menu lampiran" : "Tambah lampiran atau lokasi"}
              disabled={uploading}
              onPress={() => {
                hapticTick();
                setAttachTrayOpen((v) => !v);
              }}
              style={({ pressed }) => [
                styles.mediaBtn,
                {
                  backgroundColor: attachTrayOpen ? sendAccentBg : softPillBg,
                  opacity: pressed || uploading ? 0.7 : 1,
                },
              ]}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.foreground} />
              ) : attachTrayOpen ? (
                <X size={19} color={sendAccentFg} strokeWidth={2.3} />
              ) : (
                <Plus size={20} color={colors.foreground} strokeWidth={2.2} />
              )}
            </Pressable>

            <TextInput
              value={draft}
              onFocus={() => setAttachTrayOpen(false)}
              onChangeText={(text) => {
                setDraft(text);
                if (text.trim().length > 0) sendTyping();
              }}
              multiline
              maxLength={2000}
              placeholder={
                viewerRole === "customer"
                  ? "Ketik pesan..."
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
                  backgroundColor: sendAccentBg,
                  opacity:
                    !draft.trim() || sendMut.isPending || uploading
                      ? 0.36
                      : pressed
                        ? 0.84
                        : 1,
                },
              ]}
            >
              <SendHorizontal size={17} color={sendAccentFg} strokeWidth={2.2} />
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      {/* Menu Titik Tiga (⋮) */}
      <SocialActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        headerTitle={partnerName}
        headerSubtitle={headerStatusText}
        groups={headerMenuGroups}
      />

      {/* Sheet Info Obrolan & Keamanan (bermigrasi dari raw Modal ke SocialBottomSheet) */}
      <SocialBottomSheet
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        title="Info Obrolan"
        subtitle={subjectText || undefined}
        maxHeightRatio={0.86}
      >
        <View style={styles.modalBody}>
          <View style={styles.infoHero}>
            <View
              style={[
                styles.infoAvatar,
                {
                  backgroundColor: isDark ? "#20242D" : "#EEF1F5",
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
              <Lock size={12} color={isDark ? "#2DD4BF" : "#0E7C71"} strokeWidth={2.2} />
              <Text style={[styles.encryptedPillText, { color: colors.foreground }]}>
                Transaksi dilindungi sistem escrow Ebrystore
              </Text>
            </View>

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
                    { backgroundColor: muted ? sendAccentBg : softPillBg },
                  ]}
                >
                  {muted ? (
                    <BellOff size={20} color={sendAccentFg} strokeWidth={2} />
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

          <Text style={[styles.infoSectionTitle, { color: colors.mutedForeground }]}>
            Privasi & dukungan
          </Text>

          <View
            style={[
              styles.infoCard,
              {
                backgroundColor: isDark ? "#151820" : "#FFFFFF",
                borderColor: colors.border,
              },
            ]}
          >
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <View style={[styles.infoRowIcon, { backgroundColor: softPillBg }]}>
                <ShieldCheck size={17} color={isDark ? "#2DD4BF" : "#0E7C71"} strokeWidth={2} />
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
              style={({ pressed }) => [styles.infoRowLast, pressed && { opacity: 0.72 }]}
            >
              <View style={[styles.infoRowIcon, { backgroundColor: colors.destructiveSoft }]}>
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
        </View>
      </SocialBottomSheet>

      {/* Sheet Galeri Media, Berkas & Lokasi */}
      <SocialBottomSheet
        visible={mediaSheetOpen}
        onClose={() => setMediaSheetOpen(false)}
        title="Media, Berkas & Lokasi"
        subtitle={partnerName}
        maxHeightRatio={0.82}
      >
        <View style={styles.mediaSheetBody}>
          <View style={styles.mediaFilterRow}>
            {(
              [
                { key: "all", label: "Semua" },
                { key: "image", label: "Foto" },
                { key: "file", label: "Berkas" },
                { key: "location", label: "Lokasi" },
              ] as const
            ).map((tab) => {
              const active = mediaFilter === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    setMediaFilter(tab.key);
                  }}
                  style={[
                    styles.mediaFilterChip,
                    {
                      backgroundColor: active ? sendAccentBg : softPillBg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.mediaFilterLabel,
                      { color: active ? sendAccentFg : colors.foreground },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {visibleMediaItems.length === 0 ? (
            <View style={styles.mediaEmptyWrap}>
              <FolderOpen size={28} color={colors.mutedForeground} strokeWidth={1.7} />
              <Text style={[styles.mediaEmptyText, { color: colors.mutedForeground }]}>
                Belum ada lampiran pada kategori ini.
              </Text>
            </View>
          ) : (
            <View style={styles.mediaListWrap}>
              {visibleMediaItems.map((item) => {
                if (item.kind === "image" && item.path) {
                  const uri = safeExternalHref(signedUrlsQ.data?.[item.path] ?? null);
                  return (
                    <Pressable
                      key={item.id}
                      disabled={!uri}
                      onPress={() => uri && handleOpenSignedUrl(uri)}
                      style={[
                        styles.mediaListRow,
                        { backgroundColor: isDark ? "#151820" : "#F7F8FA", borderColor: colors.border },
                      ]}
                    >
                      {uri ? (
                        <Image
                          source={{ uri }}
                          style={styles.mediaThumb}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <View style={[styles.mediaThumb, { backgroundColor: colors.muted }]} />
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.mediaItemTitle, { color: colors.foreground }]} numberOfLines={1}>
                          {item.name || "Foto obrolan"}
                        </Text>
                        <Text style={[styles.mediaItemSub, { color: colors.mutedForeground }]}>
                          {new Date(item.createdAt).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={colors.mutedForeground} />
                    </Pressable>
                  );
                }

                if (item.kind === "location" && item.location) {
                  const loc = item.location;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        setMediaSheetOpen(false);
                        setTimeout(() => setViewingLocation(loc), 220);
                      }}
                      style={[
                        styles.mediaListRow,
                        { backgroundColor: isDark ? "#151820" : "#F7F8FA", borderColor: colors.border },
                      ]}
                    >
                      <View style={[styles.mediaIconBox, { backgroundColor: "rgba(239,68,68,0.14)" }]}>
                        <MapPin size={18} color="#EF4444" strokeWidth={2.2} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.mediaItemTitle, { color: colors.foreground }]} numberOfLines={1}>
                          {loc.label || "Lokasi dibagikan"}
                        </Text>
                        <Text style={[styles.mediaItemSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {loc.address || `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={colors.mutedForeground} />
                    </Pressable>
                  );
                }

                const fileUri = item.path ? safeExternalHref(signedUrlsQ.data?.[item.path] ?? null) : null;
                return (
                  <Pressable
                    key={item.id}
                    disabled={!fileUri}
                    onPress={() => fileUri && handleOpenSignedUrl(fileUri)}
                    style={[
                      styles.mediaListRow,
                      { backgroundColor: isDark ? "#151820" : "#F7F8FA", borderColor: colors.border },
                    ]}
                  >
                    <View style={[styles.mediaIconBox, { backgroundColor: softPillBg }]}>
                      <FileText size={18} color={colors.foreground} strokeWidth={2} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.mediaItemTitle, { color: colors.foreground }]} numberOfLines={1}>
                        {item.name || "Berkas"}
                      </Text>
                      <Text style={[styles.mediaItemSub, { color: colors.mutedForeground }]}>
                        Ketuk untuk membuka berkas
                      </Text>
                    </View>
                    <ChevronRight size={16} color={colors.mutedForeground} />
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </SocialBottomSheet>

      {/* Sheet Aksi Pesan (Tekan Lama: Reaksi Emoji, Balas, Salin, Hapus) */}
      <SocialBottomSheet
        visible={Boolean(actionMessage)}
        onClose={() => setActionMessage(null)}
        title="Aksi Pesan"
        maxHeightRatio={0.62}
      >
        {actionMessage ? (
          <View style={styles.msgActionBody}>
            {/* Strip Reaksi Cepat */}
            {!closed ? (
              <View
                style={[
                  styles.emojiBar,
                  { backgroundColor: softPillBg, borderColor: colors.border },
                ]}
              >
                {QUICK_REACTIONS.map((emoji) => {
                  const users = actionMessage.reactions?.[emoji] ?? [];
                  const selected = Boolean(userId && users.includes(userId));
                  return (
                    <Pressable
                      key={emoji}
                      accessibilityRole="button"
                      accessibilityLabel={`Beri reaksi ${emoji}`}
                      onPress={() => {
                        const targetId = actionMessage.id;
                        setActionMessage(null);
                        handleToggleReaction(targetId, emoji);
                      }}
                      style={({ pressed }) => [
                        styles.emojiBtn,
                        selected && {
                          backgroundColor: isDark ? "rgba(45,212,191,0.22)" : "#D9F3EE",
                        },
                        pressed && { transform: [{ scale: 0.9 }] },
                      ]}
                    >
                      <Text style={styles.emojiChar}>{emoji}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <View
              style={[
                styles.msgActionCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {!closed ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    const picked = actionMessage;
                    setActionMessage(null);
                    setReplyTarget(picked);
                  }}
                  style={({ pressed }) => [
                    styles.msgActionRow,
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <Reply size={18} color={colors.foreground} strokeWidth={2} />
                  <Text style={[styles.msgActionLabel, { color: colors.foreground }]}>
                    Balas pesan
                  </Text>
                </Pressable>
              ) : null}

              {actionMessage.body.trim().length > 0 ||
              actionMessage.attachment?.kind === "location" ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    hapticTick();
                    const copyText =
                      actionMessage.body.trim() ||
                      (actionMessage.attachment?.kind === "location"
                        ? `${actionMessage.attachment.label ?? "Lokasi"}\n${
                            actionMessage.attachment.address ??
                            `${actionMessage.attachment.lat}, ${actionMessage.attachment.lng}`
                          }`
                        : "");
                    setActionMessage(null);
                    if (copyText) {
                      await Clipboard.setStringAsync(copyText);
                      flashCheckPill("Pesan disalin");
                    }
                  }}
                  style={({ pressed }) => [
                    styles.msgActionRow,
                    !closed && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <Copy size={18} color={colors.foreground} strokeWidth={2} />
                  <Text style={[styles.msgActionLabel, { color: colors.foreground }]}>
                    Salin teks
                  </Text>
                </Pressable>
              ) : null}

              {actionMessage.senderId === userId && !closed ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    const targetId = actionMessage.id;
                    setActionMessage(null);
                    setTimeout(() => {
                      confirmDialog({
                        title: "Hapus pesan ini?",
                        message: "Pesan yang dihapus tidak dapat dikembalikan oleh pengirim maupun penerima.",
                        confirmLabel: "Hapus pesan",
                        destructive: true,
                        onConfirm: () => deleteMut.mutate(targetId),
                      });
                    }, 220);
                  }}
                  style={({ pressed }) => [
                    styles.msgActionRow,
                    { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.surfaceSelected },
                  ]}
                >
                  <Trash2 size={18} color={colors.destructiveText} strokeWidth={2} />
                  <Text style={[styles.msgActionLabel, { color: colors.destructiveText }]}>
                    Hapus pesan
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </SocialBottomSheet>

      {/* Sheet Pemilih Lokasi (Share Loc) */}
      <ChatLocationPickerSheet
        visible={locationPickerOpen}
        onClose={() => setLocationPickerOpen(false)}
        onSendLocation={handleSendLocation}
        sending={sendMut.isPending}
      />

      {/* Sheet Penampil Peta Penuh */}
      <ChatLocationViewerSheet
        location={viewingLocation}
        onClose={() => setViewingLocation(null)}
      />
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
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchField: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    paddingVertical: 0,
  },
  searchCount: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  searchCloseBtn: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  searchCloseText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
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
    paddingBottom: 14,
    gap: 7,
  },
  heroAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  heroAvatarImg: {
    width: 72,
    height: 72,
  },
  heroInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 26,
  },
  heroName: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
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
    borderWidth: StyleSheet.hairlineWidth,
  },
  heroActionText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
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
  replyPreviewBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 2,
  },
  replyPreviewInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderLeftWidth: 3,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  replyPreviewAuthor: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  replyPreviewSnippet: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    marginTop: 1,
  },
  replyCancelBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  attachTray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  attachTile: {
    alignItems: "center",
    gap: 6,
    minWidth: 72,
  },
  attachOrb: {
    width: 50,
    height: 50,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  attachLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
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
  modalBody: {
    paddingHorizontal: SPACING.block,
    paddingBottom: 28,
  },
  infoHero: {
    alignItems: "center",
    paddingTop: 14,
    paddingBottom: 22,
    gap: 10,
  },
  infoAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  infoAvatarImg: {
    width: 80,
    height: 80,
  },
  infoInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 30,
  },
  infoName: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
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
    marginTop: 8,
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
  mediaSheetBody: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 12,
  },
  mediaFilterRow: {
    flexDirection: "row",
    gap: 8,
  },
  mediaFilterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
  },
  mediaFilterLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  mediaEmptyWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 38,
    gap: 10,
  },
  mediaEmptyText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  mediaListWrap: {
    gap: 8,
  },
  mediaListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  mediaThumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
  },
  mediaIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaItemTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  mediaItemSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    marginTop: 2,
  },
  msgActionBody: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 12,
  },
  emojiBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emojiBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiChar: {
    fontSize: 22,
  },
  msgActionCard: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  msgActionRow: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  msgActionLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 15,
  },
});
