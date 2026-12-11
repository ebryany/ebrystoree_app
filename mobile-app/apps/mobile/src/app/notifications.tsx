import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import {
  ArrowLeft,
  AtSign,
  Bell,
  CheckCheck,
  CreditCard,
  Heart,
  MessageCircle,
  MessageSquare,
  PackageCheck,
  Repeat2,
  Shield,
  Store,
  UserPlus,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react-native";
import type {
  NotificationCategoryDTO,
  NotificationIconKindDTO,
  NotificationItemDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { setNotificationSoundEnabled, useSoundPrefStore } from "../services/sounds";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY, type EbryPalette } from "../theme/tokens";
import { EmptyState, ErrorState, NotificationListSkeleton } from "../components/States";
import { SignInGate } from "../components/SignInGate";
import { SocialBottomSheet } from "../components/SocialBottomSheet";
import { useWebHorizontalDrag } from "../components/SwipePager";
import { completeActionPill, showToast } from "../components/FeedbackHost";

type Bucket = "social" | "order" | "finance" | "chat" | "store" | "system";
type FilterKey = "all" | "unread" | "order" | "finance" | "social" | "chat" | "store";

interface NotificationPage {
  items: NotificationItemDTO[];
  nextCursor: string | null;
  unreadCount: number | null;
}

type ListEntry =
  | { kind: "section"; id: string; label: string }
  | { kind: "item"; id: string; item: NotificationItemDTO; bucket: Bucket };

const PAGE_SIZE = 30;
const MAX_AUTO_PAGES = 6;

const FILTERS: Array<{ id: FilterKey; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "unread", label: "Belum dibaca" },
  { id: "order", label: "Pesanan" },
  { id: "finance", label: "Bayar & Saldo" },
  { id: "social", label: "Sosial" },
  { id: "chat", label: "Chat" },
  { id: "store", label: "Toko" },
];

const BUCKET_LABEL: Record<Bucket, string> = {
  social: "Sosial",
  order: "Pesanan",
  finance: "Bayar & Saldo",
  chat: "Chat",
  store: "Toko",
  system: "Info",
};

const EMPTY_COPY: Record<FilterKey, { title: string; description: string }> = {
  all: {
    title: "Belum ada notifikasi",
    description: "Status pesanan, saldo, chat, dan aktivitas Teras Sosial Anda akan muncul di sini.",
  },
  unread: {
    title: "Semua sudah dibaca",
    description: "Tidak ada notifikasi baru yang menunggu Anda.",
  },
  order: {
    title: "Belum ada kabar pesanan",
    description: "Perubahan status pesanan produk dan jasa akan tercatat di sini.",
  },
  finance: {
    title: "Belum ada kabar pembayaran",
    description: "Pembayaran, top up, dan mutasi saldo akan tercatat di sini.",
  },
  social: {
    title: "Belum ada aktivitas sosial",
    description: "Suka, balasan, pengikut baru, dan sebutan di Teras akan muncul di sini.",
  },
  chat: {
    title: "Belum ada pesan baru",
    description: "Pesan dari pembeli atau penjual akan muncul di sini.",
  },
  store: {
    title: "Belum ada kabar toko",
    description: "Status pengajuan dan aktivitas toko Anda akan muncul di sini.",
  },
};

function bucketOf(n: NotificationItemDTO): Bucket {
  const c: NotificationCategoryDTO | undefined = n.category;
  if (c === "transaction") {
    return n.iconKind === "wallet" || n.iconKind === "payment" ? "finance" : "order";
  }
  if (c) return c;
  const t = n.type.toLowerCase();
  if (t.startsWith("social")) return "social";
  if (t.includes("chat") || t.includes("inquiry") || t.includes("message")) return "chat";
  if (t.includes("credit") || t.includes("topup") || t.includes("payment") || t.includes("payout")) {
    return "finance";
  }
  if (t.includes("order")) return "order";
  if (t.includes("store") || t.startsWith("seller")) return "store";
  return "system";
}

function formatRelative(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Baru saja";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Kemarin";
  if (days < 7) return `${days} hari lalu`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

function formatFullDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toLocaleString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sectionLabel(iso: string, now: Date): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Lebih lama";
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startToday) return "Hari ini";
  if (ts >= startToday - dayMs) return "Kemarin";
  if (ts >= startToday - 6 * dayMs) return "Minggu ini";
  return "Lebih lama";
}

function iconFor(kind: NotificationIconKindDTO | undefined, bucket: Bucket): typeof Bell {
  switch (kind) {
    case "like":
      return Heart;
    case "reply":
      return MessageCircle;
    case "follow":
      return UserPlus;
    case "repost":
      return Repeat2;
    case "mention":
      return AtSign;
    case "chat":
      return MessageSquare;
    case "order":
      return PackageCheck;
    case "payment":
      return CreditCard;
    case "wallet":
      return Wallet;
    case "store":
      return Store;
    case "moderation":
      return Shield;
    default:
      break;
  }
  switch (bucket) {
    case "order":
      return PackageCheck;
    case "finance":
      return Wallet;
    case "chat":
      return MessageSquare;
    case "store":
      return Store;
    case "social":
      return MessageCircle;
    default:
      return Bell;
  }
}

function socialBadgeColor(kind: NotificationIconKindDTO | undefined, colors: EbryPalette): string {
  switch (kind) {
    case "like":
      return colors.notifSocial;
    case "follow":
      return colors.brandInk;
    case "repost":
      return colors.notifFinance;
    case "mention":
      return colors.notifStore;
    default:
      return colors.notifChat;
  }
}

function tint(hex: string, alphaHex = "22"): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? `${hex}${alphaHex}` : hex;
}

function mapPages(
  data: InfiniteData<NotificationPage> | undefined,
  fn: (item: NotificationItemDTO) => NotificationItemDTO,
  unreadDelta?: (page: NotificationPage, index: number) => NotificationPage,
): InfiniteData<NotificationPage> | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((p, i) => {
      const next = { ...p, items: p.items.map(fn) };
      return unreadDelta ? unreadDelta(next, i) : next;
    }),
  };
}

const NotificationRow = React.memo(function NotificationRow({
  item,
  bucket,
  onPress,
}: {
  item: NotificationItemDTO;
  bucket: Bucket;
  onPress: (item: NotificationItemDTO) => void;
}) {
  const { colors } = useTheme();
  const unread = !item.readAt;
  const severity = item.severity ?? "neutral";
  const urgent = severity === "urgent";
  const warning = severity === "warning";
  const Icon = iconFor(item.iconKind, bucket);
  const timeText = formatRelative(item.createdAt);
  const ctaText = item.mobileRoute ? item.ctaLabel ?? "Buka" : "Baca detail";
  const initial = (item.actorName || item.title || "E").trim().slice(0, 1).toUpperCase();

  const accent =
    bucket === "social"
      ? socialBadgeColor(item.iconKind, colors)
      : bucket === "order"
        ? urgent || warning
          ? colors.notifAlert
          : colors.notifOrder
        : bucket === "finance"
          ? urgent
            ? colors.notifAlert
            : colors.notifFinance
          : bucket === "chat"
            ? colors.notifChat
            : bucket === "store"
              ? urgent
                ? colors.notifAlert
                : colors.notifStore
              : urgent
                ? colors.notifAlert
                : warning
                  ? colors.warning
                  : colors.mutedForeground;

  const pillLabel =
    bucket === "system" ? (urgent || warning ? "Penting" : "Info") : BUCKET_LABEL[bucket];
  const pillBg =
    bucket === "system" && urgent
      ? colors.destructiveSoft
      : bucket === "system" && warning
        ? colors.warningSoft
        : tint(accent);
  const pillFg =
    bucket === "system" && urgent
      ? colors.destructiveText
      : bucket === "system" && warning
        ? colors.warningText
        : colors.foreground;

  const a11yLabel = [
    unread ? "Belum dibaca" : null,
    item.title,
    item.body || null,
    item.amountLabel ?? null,
    timeText,
  ]
    .filter(Boolean)
    .join(". ");

  let lead: React.ReactNode;
  if (bucket === "social") {
    lead = (
      <View style={styles.leadBox}>
        <View style={[styles.avatarCircle, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {item.actorAvatarUrl ? (
            <Image
              source={{ uri: item.actorAvatarUrl }}
              style={styles.fill}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={`notif-av-${item.id}`}
              transition={0}
            />
          ) : (
            <Text style={[styles.avatarInitial, { color: colors.foreground }]}>{initial}</Text>
          )}
        </View>
        <View
          style={[
            styles.miniBadge,
            { backgroundColor: accent, borderColor: unread ? colors.brandInkSoft : colors.terasCanvas },
          ]}
        >
          <Icon size={11} color={colors.background} strokeWidth={2.4} />
        </View>
      </View>
    );
  } else {
    const radius = bucket === "chat" ? RADIUS.card : RADIUS.panel;
    lead = (
      <View
        style={[
          styles.squircle,
          { backgroundColor: tint(accent, "26"), borderRadius: radius, borderColor: tint(accent, "40") },
        ]}
      >
        <Icon size={21} color={accent} strokeWidth={2} />
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed
            ? colors.surfaceSelected
            : unread
              ? colors.brandInkSoft
              : colors.terasCanvas,
          borderBottomColor: colors.border,
        },
      ]}
    >
      {lead}

      <View style={styles.rowBody}>
        <View style={styles.pillRow}>
          <View style={[styles.pill, { backgroundColor: pillBg }]}>
            <Text style={[styles.pillText, { color: pillFg }]}>{pillLabel}</Text>
          </View>
          {item.referenceCode ? (
            <View style={[styles.pill, styles.refPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.pillText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {item.referenceCode}
              </Text>
            </View>
          ) : null}
          <Text style={[styles.timeText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {timeText}
          </Text>
        </View>

        <Text
          numberOfLines={2}
          style={[
            styles.titleLine,
            { color: colors.foreground, fontFamily: unread ? FONTS.bodyBold : FONTS.bodySemi },
          ]}
        >
          {item.title}
        </Text>
        {item.body ? (
          <Text numberOfLines={2} style={[styles.bodyLine, { color: colors.mutedForeground }]}>
            {item.body}
          </Text>
        ) : null}

        <View style={styles.footRow}>
          {item.amountLabel ? (
            <View
              style={[
                styles.amountBadge,
                {
                  backgroundColor: urgent ? colors.destructiveSoft : colors.successSoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.amountText,
                  TYPOGRAPHY.tabular,
                  { color: urgent ? colors.destructiveText : colors.successText },
                ]}
              >
                {item.amountLabel}
              </Text>
            </View>
          ) : null}
          <Text style={[styles.ctaText, { color: colors.brandInk }]}>{ctaText}</Text>
        </View>
      </View>

      <View style={styles.dotSlot}>
        {unread ? <View style={[styles.unreadDot, { backgroundColor: colors.brandInk }]} /> : null}
      </View>
    </Pressable>
  );
});

function SectionHeader({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionHeader} accessibilityRole="header">
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

export function NotificationsScreenContent({ embedded = false }: { embedded?: boolean }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const soundEnabled = useSoundPrefStore((s) => s.enabled);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [detail, setDetail] = useState<NotificationItemDTO | null>(null);
  const filterScrollRef = useRef<ScrollView>(null);

  useWebHorizontalDrag(filterScrollRef, { stopOuterPager: true });

  const queryKey = useMemo(() => ["notifications", "list", userId] as const, [userId]);

  const notifQ = useInfiniteQuery({
    queryKey,
    enabled: Boolean(userId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<NotificationPage> => {
      const qs = `limit=${PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`;
      const res = await apiRequest<NotificationItemDTO[]>(`/v1/notifications?${qs}`);
      const cursor = res.meta?.nextCursor;
      const unread = res.meta?.unreadCount;
      return {
        items: Array.isArray(res.data) ? res.data : [],
        nextCursor: typeof cursor === "string" && cursor ? cursor : null,
        unreadCount: typeof unread === "number" ? unread : null,
      };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 20_000,
  });

  const items = useMemo(() => notifQ.data?.pages.flatMap((p) => p.items) ?? [], [notifQ.data]);

  const unreadTotal = useMemo(() => {
    const loadedUnread = items.filter((i) => !i.readAt).length;
    const server = notifQ.data?.pages[0]?.unreadCount;
    return typeof server === "number" ? Math.max(server, loadedUnread) : loadedUnread;
  }, [items, notifQ.data]);

  const unreadByFilter = useMemo(() => {
    const counts: Record<FilterKey, number> = {
      all: 0,
      unread: 0,
      order: 0,
      finance: 0,
      social: 0,
      chat: 0,
      store: 0,
    };
    for (const n of items) {
      if (n.readAt) continue;
      const b = bucketOf(n);
      if (b !== "system") counts[b] += 1;
    }
    counts.unread = unreadTotal;
    return counts;
  }, [items, unreadTotal]);

  const readAllMut = useMutation({
    mutationFn: () => apiRequest("/v1/notifications/read-all", { method: "POST" }),
    onMutate: () => {
      const nowIso = new Date().toISOString();
      queryClient.setQueryData<InfiniteData<NotificationPage>>(queryKey, (prev) =>
        mapPages(
          prev,
          (n) => ({ ...n, readAt: n.readAt ?? nowIso }),
          (p) => ({ ...p, unreadCount: p.unreadCount == null ? null : 0 }),
        ),
      );
    },
    onSuccess: () => {
      completeActionPill(null, "Semua notifikasi ditandai dibaca");
    },
    onError: () => {
      showToast({ title: "Gagal menandai dibaca", message: "Coba lagi sebentar lagi.", kind: "error" });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const handleOpen = useCallback(
    (item: NotificationItemDTO) => {
      hapticLight();
      if (!item.readAt) {
        const nowIso = new Date().toISOString();
        queryClient.setQueryData<InfiniteData<NotificationPage>>(queryKey, (prev) =>
          mapPages(
            prev,
            (n) => (n.id === item.id ? { ...n, readAt: nowIso } : n),
            (p, i) =>
              i === 0 && p.unreadCount != null
                ? { ...p, unreadCount: Math.max(0, p.unreadCount - 1) }
                : p,
          ),
        );
        void apiRequest(`/v1/notifications/${item.id}/read`, { method: "POST" })
          .catch(() => {
            void queryClient.invalidateQueries({ queryKey: ["notifications"] });
          })
          .finally(() => {
            void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          });
      }
      if (item.mobileRoute) {
        router.push(item.mobileRoute as never);
      } else {
        setDetail({ ...item, readAt: item.readAt ?? new Date().toISOString() });
      }
    },
    [queryClient, queryKey],
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/teras" as never);
  }, []);

  const handleToggleSound = useCallback(() => {
    hapticTick();
    void setNotificationSoundEnabled(!soundEnabled);
  }, [soundEnabled]);

  const entries = useMemo<ListEntry[]>(() => {
    const filtered = items.filter((n) => {
      if (filter === "all") return true;
      if (filter === "unread") return !n.readAt;
      return bucketOf(n) === filter;
    });
    const now = new Date();
    const out: ListEntry[] = [];
    let lastLabel = "";
    for (const item of filtered) {
      const label = sectionLabel(item.createdAt, now);
      if (label !== lastLabel) {
        out.push({ kind: "section", id: `sec-${label}`, label });
        lastLabel = label;
      }
      out.push({ kind: "item", id: item.id, item, bucket: bucketOf(item) });
    }
    return out;
  }, [items, filter]);

  const itemCount = useMemo(() => entries.filter((e) => e.kind === "item").length, [entries]);
  const pagesLoaded = notifQ.data?.pages.length ?? 0;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = notifQ;

  // Filter bekerja pada halaman yang sudah dimuat; muat lanjutan otomatis bila hasilnya masih sedikit.
  useEffect(() => {
    if (filter === "all" || !hasNextPage || isFetchingNextPage || notifQ.isFetchNextPageError) return;
    if (itemCount < 8 && pagesLoaded < MAX_AUTO_PAGES) void fetchNextPage();
  }, [filter, hasNextPage, isFetchingNextPage, itemCount, pagesLoaded, fetchNextPage, notifQ.isFetchNextPageError]);

  const handleEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !notifQ.isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, notifQ.isFetchNextPageError]);

  const renderEntry = useCallback(
    ({ item }: { item: ListEntry }) =>
      item.kind === "section" ? (
        <SectionHeader label={item.label} />
      ) : (
        <NotificationRow item={item.item} bucket={item.bucket} onPress={handleOpen} />
      ),
    [handleOpen],
  );

  if (!userId) {
    const GuestWrap = embedded ? View : SafeAreaView;
    const guestWrapProps = embedded ? {} : { edges: ["top", "bottom"] as const };
    return (
      <GuestWrap {...(guestWrapProps as any)} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        {!embedded ? (
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali"
              onPress={handleBack}
              hitSlop={4}
              style={styles.iconBtn}
            >
              <ArrowLeft size={21} color={colors.foreground} />
            </Pressable>
            <Text style={[styles.title, { color: colors.foreground }]}>Notifikasi</Text>
          </View>
        ) : (
          <View style={[styles.header, { borderBottomColor: colors.border, paddingHorizontal: 16 }]}>
            <Text style={[styles.title, { color: colors.foreground, fontSize: 22 }]}>Notifikasi</Text>
          </View>
        )}
        <SignInGate
          icon={<Bell size={26} color={colors.foreground} />}
          title="Masuk untuk melihat notifikasi"
          description="Status pesanan, saldo, chat, dan aktivitas Teras Sosial Anda dikumpulkan di sini setelah Anda masuk."
        />
      </GuestWrap>
    );
  }

  const detailBucket = detail ? bucketOf(detail) : "system";
  const refreshing = notifQ.isRefetching && !notifQ.isFetchingNextPage;
  const RootWrap = embedded ? View : SafeAreaView;
  const rootWrapProps = embedded ? {} : { edges: ["top"] as const };

  return (
    <RootWrap {...(rootWrapProps as any)} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.terasCanvas,
            borderBottomColor: colors.border,
            paddingHorizontal: embedded ? 16 : 6,
          },
        ]}
      >
        {!embedded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={handleBack}
            hitSlop={4}
            style={styles.iconBtn}
          >
            <ArrowLeft size={21} color={colors.foreground} />
          </Pressable>
        ) : null}
        <View style={styles.titleWrap}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              {
                color: colors.foreground,
                fontSize: embedded ? 20 : 17,
              },
            ]}
          >
            Notifikasi
          </Text>
          {unreadTotal > 0 ? (
            <View
              accessibilityLabel={`${unreadTotal} belum dibaca`}
              style={[styles.countPill, { backgroundColor: colors.brandInk }]}
            >
              <Text style={[styles.countText, TYPOGRAPHY.tabular, { color: colors.brandInkForeground }]}>
                {unreadTotal > 99 ? "99+" : unreadTotal}
              </Text>
            </View>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Suara notifikasi"
          accessibilityState={{ checked: soundEnabled }}
          onPress={handleToggleSound}
          hitSlop={4}
          style={styles.iconBtn}
        >
          {soundEnabled ? (
            <Volume2 size={20} color={colors.foreground} />
          ) : (
            <VolumeX size={20} color={colors.mutedForeground} />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tandai semua dibaca"
          accessibilityState={{ disabled: readAllMut.isPending || unreadTotal === 0 }}
          onPress={() => {
            hapticTick();
            readAllMut.mutate();
          }}
          disabled={readAllMut.isPending || unreadTotal === 0}
          hitSlop={4}
          style={[styles.iconBtn, { opacity: unreadTotal === 0 ? 0.4 : 1 }]}
        >
          {readAllMut.isPending ? (
            <ActivityIndicator size="small" color={colors.brandInk} />
          ) : (
            <CheckCheck size={20} color={colors.brandInk} />
          )}
        </Pressable>
      </View>

      <View style={[styles.filterBar, { borderBottomColor: colors.border }]}>
        <ScrollView
          ref={filterScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          {FILTERS.map((f) => {
            const active = filter === f.id;
            const count = unreadByFilter[f.id];
            return (
              <Pressable
                key={f.id}
                accessibilityRole="button"
                accessibilityLabel={count > 0 ? `${f.label}, ${count} belum dibaca` : f.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!active) hapticTick();
                  setFilter(f.id);
                }}
                style={({ pressed }) => [
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {f.label}
                </Text>
                {count > 0 && f.id !== "all" ? (
                  <Text
                    style={[
                      styles.filterCount,
                      TYPOGRAPHY.tabular,
                      { color: active ? colors.primaryForeground : colors.mutedForeground },
                    ]}
                  >
                    {count > 99 ? "99+" : count}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlashList
        data={entries}
        estimatedItemSize={104}
        drawDistance={700}
        keyExtractor={(entry) => entry.id}
        getItemType={(entry) => (entry.kind === "section" ? "section" : entry.bucket)}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void notifQ.refetch()}
            tintColor={colors.brandInk}
            colors={[colors.brandInk]}
          />
        }
        renderItem={renderEntry}
        contentContainerStyle={{ paddingBottom: 96 }}
        ListFooterComponent={
          notifQ.isFetchingNextPage ? (
            <View style={styles.footer}>
              <ActivityIndicator size="small" color={colors.brandInk} />
            </View>
          ) : notifQ.isFetchNextPageError ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void notifQ.fetchNextPage()}
              style={styles.footer}
            >
              <Text style={[styles.footerText, { color: colors.brandInk }]}>
                Gagal memuat notifikasi lama. Ketuk untuk coba lagi
              </Text>
            </Pressable>
          ) : null
        }
        ListEmptyComponent={
          notifQ.isPending || (isFetchingNextPage && filter !== "all") ? (
            <NotificationListSkeleton rows={6} />
          ) : notifQ.isError ? (
            <View style={{ padding: SPACING.block }}>
              <ErrorState title="Notifikasi belum termuat" onRetry={() => void notifQ.refetch()} />
            </View>
          ) : (
            <View style={{ padding: SPACING.block }}>
              <EmptyState
                icon={<Bell size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                title={EMPTY_COPY[filter].title}
                description={EMPTY_COPY[filter].description}
                actionLabel={filter === "all" ? undefined : "Lihat semua"}
                onAction={filter === "all" ? undefined : () => setFilter("all")}
              />
            </View>
          )
        }
      />

      <SocialBottomSheet
        visible={detail != null}
        onClose={() => setDetail(null)}
        title={detail ? BUCKET_LABEL[detailBucket] : undefined}
        maxHeightRatio={0.7}
      >
        {detail ? (
          <View style={styles.detailBody}>
            <View style={styles.detailMetaRow}>
              <View style={[styles.pill, { backgroundColor: colors.surface }]}>
                <Text style={[styles.pillText, { color: colors.foreground }]}>
                  {BUCKET_LABEL[detailBucket]}
                </Text>
              </View>
              <Text style={[styles.timeText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {formatFullDate(detail.createdAt)}
              </Text>
            </View>
            <Text style={[styles.detailTitle, { color: colors.foreground }]}>{detail.title}</Text>
            {detail.body ? (
              <Text style={[styles.detailText, { color: colors.foreground }]}>{detail.body}</Text>
            ) : null}
            {detail.amountLabel || detail.referenceCode ? (
              <View style={styles.detailFacts}>
                {detail.amountLabel ? (
                  <Text style={[styles.detailFact, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    Nominal: {detail.amountLabel}
                  </Text>
                ) : null}
                {detail.referenceCode ? (
                  <Text style={[styles.detailFact, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    Referensi: {detail.referenceCode}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </SocialBottomSheet>
    </RootWrap>
  );
}

export default function NotificationsScreen() {
  return <NotificationsScreenContent embedded={false} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  fill: { width: "100%", height: "100%" },
  header: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  titleWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 4,
    minWidth: 0,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.3,
    flexShrink: 1,
    paddingLeft: 4,
  },
  countPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  filterBar: { borderBottomWidth: StyleSheet.hairlineWidth },
  filterScroll: { paddingHorizontal: 14, paddingVertical: 8, gap: 8 },
  filterPill: {
    minHeight: SPACING.tapMin,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  filterLabel: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  filterCount: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  sectionTitle: { fontFamily: FONTS.bodyBold, fontSize: 12, letterSpacing: 0.4, textTransform: "uppercase" },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
    minHeight: SPACING.tapMin,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accentBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  leadBox: { width: 52, height: 52 },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: { fontFamily: FONTS.bodyBold, fontSize: 19 },
  miniBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  squircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, minWidth: 0, gap: 4 },
  pillRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  refPill: { borderWidth: StyleSheet.hairlineWidth },
  pillText: { fontFamily: FONTS.bodySemi, fontSize: 11 },
  timeText: { fontFamily: FONTS.body, fontSize: 12, marginLeft: "auto" },
  titleLine: { fontSize: 14.5, lineHeight: 20 },
  bodyLine: { fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 19 },
  footRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2, flexWrap: "wrap" },
  amountBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.control },
  amountText: { fontFamily: FONTS.bodyBold, fontSize: 13 },
  ctaText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  dotSlot: { width: 12, paddingTop: 6, alignItems: "center" },
  unreadDot: { width: 9, height: 9, borderRadius: 5 },
  footer: { minHeight: SPACING.tapMin, alignItems: "center", justifyContent: "center", padding: 12 },
  footerText: { fontFamily: FONTS.bodySemi, fontSize: 13, textAlign: "center" },
  detailBody: { paddingHorizontal: 18, paddingBottom: 24, gap: 12 },
  detailMetaRow: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  detailTitle: { fontFamily: FONTS.displayBold, fontSize: 19, lineHeight: 25, letterSpacing: -0.2 },
  detailText: { fontFamily: FONTS.body, fontSize: 15, lineHeight: 22 },
  detailFacts: { gap: 4 },
  detailFact: { fontFamily: FONTS.bodyMedium, fontSize: 13 },
});
