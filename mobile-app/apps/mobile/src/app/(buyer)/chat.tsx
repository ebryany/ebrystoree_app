import React, { useCallback, useMemo, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { ArrowLeft, MessageCircle, Search } from "lucide-react-native";
import type { ChatThreadSummaryDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { ChatListItem } from "../../components/ChatComponents";
import { ChatListSkeleton, EmptyState, ErrorState } from "../../components/States";
import { SignInGate } from "../../components/SignInGate";

/**
 * Inbox Chat Pembeli (register `.buyer-chat` modern: header netral bersih tanpa bar hijau,
 * pencarian lokal cepat, chip filter Semua / Belum dibaca).
 */
export default function BuyerChatInboxScreen() {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const chatsQ = useQuery({
    queryKey: ["chat-list", "customer", userId],
    queryFn: async () => (await apiRequest<ChatThreadSummaryDTO[]>("/v1/chats?role=customer")).data,
    enabled: Boolean(userId),
  });

  const rows = useMemo(() => {
    const list = chatsQ.data ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((c) => {
      if (filter === "unread" && c.unreadCount <= 0) return false;
      if (!q) return true;
      return (
        c.partnerName.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        (c.lastMessageBody ?? "").toLowerCase().includes(q)
      );
    });
  }, [chatsQ.data, filter, search]);

  const renderChatItem = useCallback(
    ({ item }: { item: ChatThreadSummaryDTO }) => (
      <ChatListItem
        item={item}
        onPress={() => router.push(`/chat/${item.id}?mode=customer`)}
      />
    ),
    [],
  );

  function handleBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/teras" as never);
  }

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={handleBack} style={styles.iconBtn} accessibilityLabel="Kembali">
            <ArrowLeft size={21} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.topTitle, { color: colors.foreground }]}>Pesan</Text>
          <View style={styles.iconBtn} />
        </View>
        <SignInGate
          icon={<MessageCircle size={26} color={colors.brandInk} />}
          title="Chat langsung dengan toko"
          description="Masuk untuk bertanya soal produk digital, mengirim lampiran, dan membahas pesanan jasa secara real-time."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable onPress={handleBack} style={styles.iconBtn} accessibilityLabel="Kembali">
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Pesan</Text>
        <View style={styles.iconBtn} />
      </View>
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <View style={[styles.searchBox, { backgroundColor: colors.surface }]}>
          <Search size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Cari percakapan atau nama toko..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
        </View>
        <View style={styles.filterRow}>
          {(
            [
              { key: "all", label: "Semua" },
              { key: "unread", label: "Belum dibaca" },
            ] as const
          ).map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.brandInk : colors.surface,
                    borderColor: active ? colors.brandInk : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.brandInkForeground : colors.foreground,
                    fontFamily: FONTS.bodySemi,
                    fontSize: 12.5,
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
        <FlashList
          data={rows}
          estimatedItemSize={78}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={chatsQ.isRefetching}
              onRefresh={() => void chatsQ.refetch()}
              tintColor={colors.primary}
            />
          }
          renderItem={renderChatItem}
          ListEmptyComponent={
            <View style={{ paddingHorizontal: SPACING.block, paddingTop: 4 }}>
              {chatsQ.isPending ? (
                <ChatListSkeleton rows={6} />
              ) : chatsQ.isError ? (
                <ErrorState title="Daftar pesan gagal dimuat" onRetry={() => void chatsQ.refetch()} />
              ) : (
                <EmptyState
                  icon={<MessageCircle size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                  title={filter === "unread" ? "Semua pesan sudah dibaca" : "Belum ada percakapan"}
                  description="Mulai chat langsung dari halaman produk atau layanan jasa yang Anda minati."
                  actionLabel="Buka Marketplace"
                  onAction={() => router.replace("/(buyer)/teras?tab=marketplace" as never)}
                />
              )}
            </View>
          }
        />
      </View>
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
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    letterSpacing: -0.25,
  },
  header: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 21, letterSpacing: -0.4 },
  searchBox: {
    minHeight: 40,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    paddingVertical: 6,
  },
  filterRow: { flexDirection: "row", gap: 8 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
