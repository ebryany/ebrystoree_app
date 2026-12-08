import React, { useCallback, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  ShieldAlert,
  Store,
  UserPlus,
  Wallet,
} from "lucide-react-native";
import type { NotificationIconKindDTO, NotificationItemDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { EmptyState, ErrorState, NotificationListSkeleton } from "../components/States";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { completeActionPill } from "../components/FeedbackHost";

type FilterKey = "all" | "unread" | "social" | "transaction";

type ListEntry =
  | { kind: "section"; id: string; label: string }
  | { kind: "item"; id: string; item: NotificationItemDTO };

const FB_BLUE = "#1877F2";

function formatRelativeFb(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Baru saja";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Kemarin";
  if (days < 7) return `${days} hr`;
  const weeks = Math.floor(days / 7);
  return `${weeks} mgg`;
}

function getBadgeMeta(iconKind: NotificationIconKindDTO | undefined, type: string): {
  bg: string;
  Icon: typeof Bell;
} {
  const resolved =
    iconKind ??
    (type.startsWith("social.like")
      ? "like"
      : type.startsWith("social.follow")
        ? "follow"
        : type.startsWith("social.repost")
          ? "repost"
          : type.startsWith("social.mention")
            ? "mention"
            : type.startsWith("social")
              ? "reply"
              : type.includes("chat") || type.includes("inquiry")
                ? "chat"
                : type.includes("credit") || type.includes("topup")
                  ? "wallet"
                  : type.includes("payment") || type.includes("qris")
                    ? "payment"
                    : type.includes("order")
                      ? "order"
                      : type.includes("store")
                        ? "store"
                        : type.includes("moderation") || type.includes("sanction")
                          ? "moderation"
                          : "info");

  switch (resolved) {
    case "like":
      return { bg: "#F43F5E", Icon: Heart };
    case "reply":
      return { bg: FB_BLUE, Icon: MessageCircle };
    case "follow":
      return { bg: "#7C3AED", Icon: UserPlus };
    case "repost":
      return { bg: "#16A34A", Icon: Repeat2 };
    case "mention":
      return { bg: "#F59E0B", Icon: AtSign };
    case "chat":
      return { bg: "#0EA5E9", Icon: MessageSquare };
    case "order":
      return { bg: "#16A34A", Icon: PackageCheck };
    case "payment":
      return { bg: FB_BLUE, Icon: CreditCard };
    case "wallet":
      return { bg: "#10B981", Icon: Wallet };
    case "store":
      return { bg: "#6366F1", Icon: Store };
    case "moderation":
      return { bg: "#DC2626", Icon: ShieldAlert };
    default:
      return { bg: FB_BLUE, Icon: Bell };
  }
}

const NotificationRow = React.memo(function NotificationRow({
  item,
  isDark,
  fgColor,
  mutedColor,
  canvasBg,
  surfaceBg,
  borderColor,
  onPress,
}: {
  item: NotificationItemDTO;
  isDark: boolean;
  fgColor: string;
  mutedColor: string;
  canvasBg: string;
  surfaceBg: string;
  borderColor: string;
  onPress: (item: NotificationItemDTO) => void;
}) {
  const unread = !item.readAt;
  const { bg: badgeBg, Icon } = getBadgeMeta(item.iconKind, item.type);
  const unreadBg = isDark ? "rgba(24, 119, 242, 0.14)" : "rgba(24, 119, 242, 0.08)";
  const initial = (item.actorName || item.title || "E").trim().slice(0, 1).toUpperCase();

  return (
    <Pressable
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? surfaceBg : unread ? unreadBg : canvasBg,
        },
      ]}
    >
      {/* Avatar 56px + mini badge ikon bulat di sudut kanan bawah (khas notifikasi Facebook) */}
      <View style={styles.avatarBox}>
        <View
          style={[
            styles.avatarCircle,
            { backgroundColor: surfaceBg, borderColor },
          ]}
        >
          {item.actorAvatarUrl ? (
            <Image
              source={{ uri: item.actorAvatarUrl }}
              style={styles.avatarImg}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={`notif-av-${item.id}`}
              transition={0}
            />
          ) : (
            <Text style={[styles.avatarInitial, { color: fgColor }]}>{initial}</Text>
          )}
        </View>
        <View
          style={[
            styles.miniBadge,
            { backgroundColor: badgeBg, borderColor: unread ? (isDark ? "#111827" : "#EFF6FF") : canvasBg },
          ]}
        >
          <Icon size={12} color="#FFFFFF" strokeWidth={2.3} />
        </View>
      </View>

      {/* Konten teks kaya ala Facebook + waktu relatif biru saat belum dibaca */}
      <View style={styles.rowBody}>
        <Text
          numberOfLines={3}
          style={[
            styles.richLine,
            { color: fgColor },
          ]}
        >
          <Text style={{ fontFamily: FONTS.bodyBold }}>{item.title}</Text>
          {item.body ? (
            <Text style={{ fontFamily: FONTS.body, color: isDark ? "#D4D4D8" : "#3F3F46" }}>
              {" "}
              {item.body}
            </Text>
          ) : null}
        </Text>
        <Text
          style={[
            styles.timeText,
            TYPOGRAPHY.tabular,
            {
              color: unread ? FB_BLUE : mutedColor,
              fontFamily: unread ? FONTS.bodySemi : FONTS.body,
            },
          ]}
        >
          {formatRelativeFb(item.createdAt)}
        </Text>
      </View>

      {/* Titik biru indikator belum dibaca di sisi kanan */}
      <View style={styles.dotSlot}>
        {unread ? <View style={styles.unreadBlueDot} /> : null}
      </View>
    </Pressable>
  );
});

const FILTER_TABS: Array<{ id: FilterKey; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "unread", label: "Belum dibaca" },
  { id: "social", label: "Sosial" },
  { id: "transaction", label: "Transaksi" },
];

export default function NotificationsScreen() {
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<FilterKey>("all");

  const notifQ = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await apiRequest<NotificationItemDTO[]>("/v1/notifications?limit=40")).data,
    placeholderData: (prev) => prev,
  });

  const readAllMut = useMutation({
    mutationFn: () => apiRequest("/v1/notifications/read-all", { method: "POST" }),
    onMutate: () => {
      const nowIso = new Date().toISOString();
      queryClient.setQueryData<NotificationItemDTO[]>(["notifications"], (prev) =>
        Array.isArray(prev) ? prev.map((n) => ({ ...n, readAt: n.readAt ?? nowIso })) : prev,
      );
    },
    onSuccess: () => {
      completeActionPill(null, "Semua notifikasi ditandai dibaca");
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const handleOpen = useCallback(
    (item: NotificationItemDTO) => {
      if (!item.readAt) {
        const nowIso = new Date().toISOString();
        // Optimistic 0ms update agar titik biru langsung hilang tanpa jeda
        queryClient.setQueryData<NotificationItemDTO[]>(["notifications"], (prev) =>
          Array.isArray(prev)
            ? prev.map((n) => (n.id === item.id ? { ...n, readAt: nowIso } : n))
            : prev,
        );
        void apiRequest(`/v1/notifications/${item.id}/read`, { method: "POST" }).then(() => {
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
        });
      }
      if (item.mobileRoute) {
        router.push(item.mobileRoute as never);
      }
    },
    [queryClient],
  );

  const items = notifQ.data ?? [];
  const unreadCount = useMemo(() => items.filter((i) => !i.readAt).length, [items]);

  const groupedEntries = useMemo<ListEntry[]>(() => {
    const filtered = items.filter((n) => {
      if (filter === "unread") return !n.readAt;
      if (filter === "social") return n.category === "social" || n.type.startsWith("social");
      if (filter === "transaction") {
        return (
          n.category === "transaction" ||
          n.category === "chat" ||
          n.type.includes("order") ||
          n.type.includes("payment") ||
          n.type.includes("credit") ||
          n.type.includes("topup")
        );
      }
      return true;
    });

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const recent: NotificationItemDTO[] = [];
    const earlier: NotificationItemDTO[] = [];
    for (const n of filtered) {
      const ts = Date.parse(n.createdAt);
      if (!n.readAt || (Number.isFinite(ts) && ts >= cutoffMs)) {
        recent.push(n);
      } else {
        earlier.push(n);
      }
    }

    const out: ListEntry[] = [];
    if (recent.length > 0) {
      out.push({ kind: "section", id: "sec-new", label: "Baru" });
      for (const item of recent) out.push({ kind: "item", id: item.id, item });
    }
    if (earlier.length > 0) {
      out.push({ kind: "section", id: "sec-earlier", label: "Terdahulu" });
      for (const item of earlier) out.push({ kind: "item", id: item.id, item });
    }
    return out;
  }, [items, filter]);

  const renderEntry = useCallback(
    ({ item }: { item: ListEntry }) => {
      if (item.kind === "section") {
        return (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{item.label}</Text>
          </View>
        );
      }
      return (
        <NotificationRow
          item={item.item}
          isDark={isDark}
          fgColor={colors.foreground}
          mutedColor={colors.mutedForeground}
          canvasBg={colors.terasCanvas}
          surfaceBg={colors.surface}
          borderColor={colors.border}
          onPress={handleOpen}
        />
      );
    },
    [colors.border, colors.foreground, colors.mutedForeground, colors.surface, colors.terasCanvas, handleOpen, isDark],
  );

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      {/* Header Notifikasi ala Facebook */}
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.iconBtn}>
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Notifikasi</Text>
        <Pressable
          accessibilityLabel="Tandai semua dibaca"
          onPress={() => readAllMut.mutate()}
          disabled={readAllMut.isPending || unreadCount === 0}
          style={[styles.markAllBtn, { opacity: unreadCount === 0 ? 0.38 : 1 }]}
        >
          <CheckCheck size={19} color={FB_BLUE} />
        </Pressable>
      </View>

      {/* Filter Pills ala Facebook */}
      <View style={[styles.filterBar, { borderBottomColor: colors.border }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          {FILTER_TABS.map((f) => {
            const active = filter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setFilter(f.id)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active
                      ? isDark
                        ? "rgba(24, 119, 242, 0.22)"
                        : "rgba(24, 119, 242, 0.12)"
                      : colors.surface,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? FB_BLUE : colors.foreground },
                  ]}
                >
                  {f.label}
                  {f.id === "unread" && unreadCount > 0 ? ` (${unreadCount})` : ""}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlashList
        data={groupedEntries}
        estimatedItemSize={82}
        drawDistance={700}
        keyExtractor={(entry) => entry.id}
        getItemType={(entry) => entry.kind}
        refreshControl={
          <RefreshControl
            refreshing={notifQ.isRefetching}
            onRefresh={() => void notifQ.refetch()}
            tintColor={FB_BLUE}
          />
        }
        renderItem={renderEntry}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          notifQ.isPending ? (
            <NotificationListSkeleton rows={6} />
          ) : (
            <View style={{ padding: SPACING.block }}>
              {notifQ.isError ? (
                <ErrorState title="Notifikasi belum termuat" onRetry={() => void notifQ.refetch()} />
              ) : (
                <EmptyState
                  icon={<Bell size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                  title={
                    filter === "unread"
                      ? "Tidak ada notifikasi belum dibaca"
                      : "Belum ada notifikasi"
                  }
                  description="Suka, komentar, pengikut baru di Teras, pesanan, dan top-up saldo akan tampil di sini."
                />
              )}
            </View>
          )
        }
      />
      <ThreadsMobileDockStandalone active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  markAllBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.3,
    paddingLeft: 4,
  },
  filterBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  filterScroll: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
  },
  filterLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  sectionTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15.5,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 12,
  },
  avatarBox: {
    width: 56,
    height: 56,
    position: "relative",
  },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontFamily: FONTS.bodyBold,
    fontSize: 20,
  },
  miniBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  richLine: {
    fontSize: 14,
    lineHeight: 19.5,
  },
  timeText: {
    fontSize: 12,
  },
  dotSlot: {
    width: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBlueDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: FB_BLUE,
  },
});
