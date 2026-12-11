import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Lock, MessageCircle, Search, Store, X } from "lucide-react-native";
import { toStorePresence, type ChatThreadSummaryDTO } from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasTopNavbar } from "../../components/FacebookTopShell";
import { PublicBottomNav } from "../../components/PublicBottomNav";
import { ChatListItem } from "../../components/ChatComponents";
import { ChatListSkeleton, EmptyState, ErrorState } from "../../components/States";
import { SignInGate } from "../../components/SignInGate";
import { flashCheckPill } from "../../components/FeedbackHost";

type ChatFilter = "all" | "unread" | "active";

/**
 * Inbox Pesan Pembeli bergaya Facebook Messenger modern monokrom:
 * - Navbar Teras Sosial di bagian atas + Floating iOS Glass PublicBottomNav di bagian bawah.
 * - Header editorial "Pesan", bilah cari kapsul, strip kontak aktif horizontal 56px,
 *   serta chip filter monokrom Obsidian (Semua / Belum dibaca / Aktif).
 */
export default function BuyerChatInboxScreen() {
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ChatFilter>("all");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const chatsQ = useQuery({
    queryKey: ["chat-list", "customer", userId],
    queryFn: async () =>
      (await apiRequest<ChatThreadSummaryDTO[]>("/v1/chats?role=customer")).data,
    enabled: Boolean(userId),
    refetchInterval: 60_000,
  });

  const allChats = chatsQ.data ?? [];

  const totalUnread = useMemo(
    () => allChats.reduce((sum, item) => sum + (item.unreadCount ?? 0), 0),
    [allChats],
  );

  const activeContacts = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatThreadSummaryDTO[] = [];
    for (const item of allChats) {
      const key = item.partnerName.trim().toLowerCase() || item.id;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 12) break;
    }
    return out;
  }, [allChats]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allChats.filter((c) => {
      if (filter === "unread" && c.unreadCount <= 0) return false;
      if (filter === "active" && c.status === "closed") return false;
      if (!q) return true;
      return (
        c.partnerName.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        (c.lastMessageBody ?? "").toLowerCase().includes(q)
      );
    });
  }, [allChats, filter, search]);

  const renderChatItem = useCallback(
    ({ item }: { item: ChatThreadSummaryDTO }) => {
      const liveOnline =
        item.status !== "closed" &&
        toStorePresence(
          { online: item.partnerOnline, lastSeenAt: item.partnerLastSeenAt },
          nowMs,
        ).online;
      return (
        <ChatListItem
          item={item}
          online={liveOnline}
          onPress={() => {
            hapticTick();
            router.push(`/chat/${item.id}?mode=customer`);
          }}
        />
      );
    },
    [nowMs],
  );

  const handleRefresh = useCallback(async () => {
    await chatsQ.refetch();
    flashCheckPill("Daftar pesan diperbarui");
  }, [chatsQ]);

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <TerasTopNavbar />
        <View style={styles.signedOutWrap}>
          <SignInGate
            icon={<MessageCircle size={26} color={colors.foreground} strokeWidth={1.9} />}
            title="Pesan langsung dengan toko"
            description="Masuk untuk bertanya soal produk digital, mengirim lampiran aman, dan membahas pesanan jasa secara real-time."
          />
        </View>
        <PublicBottomNav active="none" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      <View style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
        <FlashList
          data={rows}
          estimatedItemSize={80}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={chatsQ.isRefetching}
              onRefresh={() => void handleRefresh()}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            <View style={styles.headerBlock}>
              {/* Header Editorial Pesan ala Messenger */}
              <View style={styles.titleRow}>
                <View style={styles.titleLeft}>
                  <Text style={[styles.pageTitle, { color: colors.foreground }]}>Pesan</Text>
                  {totalUnread > 0 ? (
                    <View
                      style={[
                        styles.unreadSummaryPill,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.unreadSummaryText,
                          TYPOGRAPHY.tabular,
                          { color: colors.primaryForeground },
                        ]}
                      >
                        {totalUnread > 99 ? "99+" : totalUnread} baru
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.securePill,
                        { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
                      ]}
                    >
                      <Lock size={11} color={colors.mutedForeground} strokeWidth={2.2} />
                      <Text style={[styles.securePillText, { color: colors.mutedForeground }]}>
                        Escrow aman
                      </Text>
                    </View>
                  )}
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cari toko di Marketplace"
                  onPress={() => {
                    hapticTick();
                    router.push("/(buyer)/teras?tab=marketplace" as never);
                  }}
                  style={({ pressed }) => [
                    styles.headerActionBtn,
                    {
                      backgroundColor: isDark ? "rgba(255,255,255,0.09)" : "#F2F4F7",
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Store size={18} color={colors.foreground} strokeWidth={2} />
                </Pressable>
              </View>

              {/* Bilah Pencarian Kapsul Messenger */}
              <View
                style={[
                  styles.searchBox,
                  {
                    backgroundColor: isDark ? "#191A1F" : "#F0F2F5",
                  },
                ]}
              >
                <Search size={16} color={colors.mutedForeground} strokeWidth={2} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Cari toko, subjek, atau pesan..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.searchInput, { color: colors.foreground }]}
                />
                {search.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Bersihkan pencarian"
                    onPress={() => setSearch("")}
                    hitSlop={8}
                    style={[
                      styles.clearBtn,
                      { backgroundColor: isDark ? "rgba(255,255,255,0.14)" : "#DCE1E8" },
                    ]}
                  >
                    <X size={12} color={colors.foreground} strokeWidth={2.5} />
                  </Pressable>
                ) : null}
              </View>

              {/* Strip Kontak & Toko Terbaru ala Facebook Messenger */}
              {activeContacts.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.activeStrip}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Jelajahi toko baru"
                    onPress={() => {
                      hapticTick();
                      router.push("/(buyer)/teras?tab=marketplace" as never);
                    }}
                    style={({ pressed }) => [
                      styles.contactItem,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <View
                      style={[
                        styles.contactAvatar,
                        {
                          backgroundColor: isDark ? "#1C1D22" : "#F0F2F5",
                          borderColor: colors.border,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Store size={21} color={colors.foreground} strokeWidth={1.9} />
                    </View>
                    <Text
                      style={[styles.contactName, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      Cari Toko
                    </Text>
                  </Pressable>

                  {activeContacts.map((c) => {
                    const initial = (c.partnerName.trim()[0] ?? "T").toUpperCase();
                    const isOnline =
                      c.status !== "closed" &&
                      toStorePresence(
                        { online: c.partnerOnline, lastSeenAt: c.partnerLastSeenAt },
                        nowMs,
                      ).online;
                    return (
                      <Pressable
                        key={`strip-${c.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Chat cepat dengan ${c.partnerName}`}
                        onPress={() => {
                          hapticTick();
                          router.push(`/chat/${c.id}?mode=customer`);
                        }}
                        style={({ pressed }) => [
                          styles.contactItem,
                          pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] },
                        ]}
                      >
                        <View style={styles.contactAvatarWrap}>
                          <View
                            style={[
                              styles.contactAvatar,
                              {
                                backgroundColor: isDark ? "#202026" : "#EEF1F5",
                                borderColor: c.unreadCount > 0 ? colors.primary : "transparent",
                                borderWidth: c.unreadCount > 0 ? 2 : 0,
                              },
                            ]}
                          >
                            {c.partnerAvatarUrl ? (
                              <Image
                                source={{ uri: c.partnerAvatarUrl }}
                                style={styles.contactAvatarImg}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                              />
                            ) : (
                              <Text
                                style={[styles.contactInitial, { color: colors.foreground }]}
                              >
                                {initial}
                              </Text>
                            )}
                          </View>
                          {isOnline ? (
                            <View
                              style={[
                                styles.stripOnlineDot,
                                {
                                  backgroundColor: "#22C55E",
                                  borderColor: colors.terasCanvas,
                                },
                              ]}
                            />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.contactName,
                            {
                              color:
                                c.unreadCount > 0 ? colors.foreground : colors.mutedForeground,
                              fontFamily:
                                c.unreadCount > 0 ? FONTS.bodySemi : FONTS.body,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {c.partnerName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {/* Filter Chips Monokrom Obsidian */}
              <View style={styles.filterRow}>
                {(
                  [
                    { key: "all", label: "Semua", count: allChats.length },
                    { key: "unread", label: "Belum dibaca", count: totalUnread },
                    {
                      key: "active",
                      label: "Aktif",
                      count: allChats.filter((c) => c.status !== "closed").length,
                    },
                  ] as const
                ).map((f) => {
                  const active = filter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        hapticTick();
                        setFilter(f.key);
                      }}
                      style={({ pressed }) => [
                        styles.chip,
                        {
                          backgroundColor: active
                            ? colors.primary
                            : isDark
                              ? "#191A1F"
                              : "#F0F2F5",
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipLabel,
                          {
                            color: active ? colors.primaryForeground : colors.foreground,
                          },
                        ]}
                      >
                        {f.label}
                      </Text>
                      {f.count > 0 ? (
                        <Text
                          style={[
                            styles.chipCount,
                            TYPOGRAPHY.tabular,
                            {
                              color: active
                                ? isDark
                                  ? "rgba(10,10,10,0.65)"
                                  : "rgba(255,255,255,0.72)"
                                : colors.mutedForeground,
                            },
                          ]}
                        >
                          {f.count}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          }
          renderItem={renderChatItem}
          ListEmptyComponent={
            <View style={{ paddingHorizontal: SPACING.block, paddingTop: 12 }}>
              {chatsQ.isPending ? (
                <ChatListSkeleton rows={6} />
              ) : chatsQ.isError ? (
                <ErrorState
                  title="Daftar pesan gagal dimuat"
                  onRetry={() => void chatsQ.refetch()}
                />
              ) : (
                <EmptyState
                  icon={
                    <MessageCircle size={22} color={colors.mutedForeground} strokeWidth={1.8} />
                  }
                  title={
                    filter === "unread"
                      ? "Semua pesan sudah dibaca"
                      : search.trim()
                        ? "Percakapan tidak ditemukan"
                        : "Belum ada percakapan"
                  }
                  description={
                    search.trim()
                      ? "Coba kata kunci nama toko atau subjek lain."
                      : "Mulai obrolan langsung dari halaman produk digital atau jasa ber-escrow yang Anda minati."
                  }
                  actionLabel={search.trim() ? "Reset pencarian" : "Buka Marketplace"}
                  onAction={() => {
                    if (search.trim()) setSearch("");
                    else router.replace("/(buyer)/teras?tab=marketplace" as never);
                  }}
                />
              )}
            </View>
          }
        />
      </View>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  signedOutWrap: {
    flex: 1,
    paddingBottom: 96,
  },
  listContent: {
    paddingBottom: 112,
  },
  headerBlock: {
    paddingTop: 10,
    paddingBottom: 8,
    gap: 12,
  },
  titleRow: {
    paddingHorizontal: SPACING.block,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  titleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 25,
    letterSpacing: -0.6,
  },
  unreadSummaryPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  unreadSummaryText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  securePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  securePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  headerActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    marginHorizontal: SPACING.block,
    minHeight: 42,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14.5,
    paddingVertical: 8,
  },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  activeStrip: {
    paddingHorizontal: SPACING.block,
    gap: 14,
    paddingVertical: 2,
  },
  contactItem: {
    width: 62,
    alignItems: "center",
    gap: 6,
  },
  contactAvatarWrap: {
    position: "relative",
    width: 56,
    height: 56,
  },
  contactAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  contactAvatarImg: {
    width: 56,
    height: 56,
  },
  contactInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  stripOnlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2.5,
  },
  contactName: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    textAlign: "center",
    width: 62,
  },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.block,
    gap: 8,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  chipCount: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
});
