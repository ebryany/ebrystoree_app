import React, { useCallback, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Search, X } from "lucide-react-native";
import type { ChatThreadSummaryDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { ChatListItem } from "../../components/ChatComponents";
import { SiteHeader } from "../../components/SiteHeader";
import { ChatListSkeleton, EmptyState, ErrorState } from "../../components/States";

export default function SellerChatInboxScreen() {
  const { colors } = useTheme();
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "open" | "closed">("all");

  const listQ = useQuery({
    queryKey: ["chat-list", "seller"],
    queryFn: async () => (await apiRequest<ChatThreadSummaryDTO[]>("/v1/chats?role=seller")).data,
  });

  const unreadTotal = useMemo(
    () => (listQ.data ?? []).filter((it) => it.unreadCount > 0).length,
    [listQ.data],
  );

  const filtered = useMemo(() => {
    const q = term.trim().toLowerCase();
    return (listQ.data ?? []).filter((item) => {
      if (filter === "unread" && item.unreadCount <= 0) return false;
      if (filter === "open" && item.status !== "open") return false;
      if (filter === "closed" && item.status !== "closed") return false;
      if (!q) return true;
      return `${item.partnerName} ${item.subject} ${item.lastMessageBody ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [listQ.data, term, filter]);

  const renderChatItem = useCallback(
    ({ item }: { item: ChatThreadSummaryDTO }) => (
      <ChatListItem
        item={item}
        onPress={() => router.push(`/chat/${item.id}?mode=seller`)}
      />
    ),
    [],
  );

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader variant="seller" />
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.foreground }]}>Chat Pelanggan</Text>
          <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
            Ketik / di ruang chat untuk balasan cepat seller
          </Text>
        </View>
      </View>

      <View style={[styles.controls, { borderBottomColor: colors.border }]}>
        <View style={[styles.searchRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Search size={17} color={colors.mutedForeground} />
          <TextInput
            value={term}
            onChangeText={setTerm}
            placeholder="Cari pembeli, subjek produk, atau pesan..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {term ? (
            <Pressable
              accessibilityLabel="Hapus pencarian"
              onPress={() => setTerm("")}
              style={styles.clearBtn}
            >
              <X size={17} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {(
            [
              { key: "all", label: "Semua" },
              {
                key: "unread",
                label: unreadTotal > 0 ? `Belum dibaca (${unreadTotal})` : "Belum dibaca",
              },
              { key: "open", label: "Terbuka" },
              { key: "closed", label: "Ditutup" },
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
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.tabular,
                    {
                      color: active ? colors.primaryForeground : colors.mutedForeground,
                      fontFamily: FONTS.bodySemi,
                      fontSize: 12.5,
                    },
                  ]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlashList
        data={filtered}
        estimatedItemSize={76}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={listQ.isRefetching}
            onRefresh={() => void listQ.refetch()}
            tintColor={colors.primary}
          />
        }
        renderItem={renderChatItem}
        ListEmptyComponent={
          <View style={{ paddingHorizontal: SPACING.block, paddingTop: 4 }}>
            {listQ.isPending ? (
              <ChatListSkeleton rows={6} />
            ) : listQ.isError ? (
              <ErrorState title="Chat pelanggan gagal dimuat" onRetry={() => void listQ.refetch()} />
            ) : (
              <EmptyState
                title="Belum ada chat pelanggan"
                description="Pertanyaan pembeli tentang produk atau jasa kamu akan tampil di sini."
              />
            )}
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 20, letterSpacing: -0.3 },
  controls: {
    paddingHorizontal: SPACING.block,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  searchRow: {
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    minHeight: SPACING.tapMin,
  },
  clearBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  chips: { gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
