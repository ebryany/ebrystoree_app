import React, { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { BadgeCheck, Bookmark, Heart, MessageCircle, Plus } from "lucide-react-native";
import type { TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

/**
 * Layar Teras Sosial-Commerce (Register Monokrom #FFFFFF / #0A0A0A):
 * Tab garis bawah tunggal, kartu utas monokrom kontras tinggi, aksi 1-ketuk optimistik.
 */
export default function TerasScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"foryou" | "following">("foryou");

  const feedQ = useQuery({
    queryKey: ["teras-feed", tab],
    queryFn: async () => (await apiRequest<TerasPostDTO[]>(`/v1/teras/feed?tab=${tab}`)).data,
  });

  const engageMut = useMutation({
    mutationFn: async ({ postId, action }: { postId: string; action: "like" | "bookmark" }) =>
      apiRequest(`/v1/teras/posts/${postId}/engage`, { method: "POST", body: { action } }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["teras-feed", tab] });
    },
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.wordmark, { color: colors.foreground }]}>Teras</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buat utas baru"
          onPress={() => router.push("/modals/compose-thread")}
          style={[styles.composeBtn, { backgroundColor: colors.terasComposeBg }]}
        >
          <Plus size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
        {(
          [
            { key: "foryou", label: "Untuk Anda" },
            { key: "following", label: "Mengikuti" },
          ] as const
        ).map((t) => {
          const active = tab === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(t.key)}
              style={[
                styles.tabBtn,
                active && { borderBottomWidth: 2, borderBottomColor: colors.foreground },
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? colors.foreground : colors.mutedForeground },
                ]}
              >
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlashList
        data={feedQ.data ?? []}
        estimatedItemSize={140}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={feedQ.isRefetching}
            onRefresh={() => void feedQ.refetch()}
            tintColor={colors.foreground}
          />
        }
        renderItem={({ item }) => (
          <View style={[styles.postCard, { borderBottomColor: colors.border }]}>
            <View style={styles.authorRow}>
              <Text style={[styles.authorName, { color: colors.foreground }]}>
                {item.authorName}
              </Text>
              {item.isVerified ? <BadgeCheck size={15} color={colors.info} /> : null}
              {item.authorHandle ? (
                <Text style={[styles.handle, { color: colors.mutedForeground }]}>
                  @{item.authorHandle}
                </Text>
              ) : null}
            </View>

            <Text style={[styles.body, { color: colors.foreground }]}>{item.body}</Text>

            <View style={styles.actions}>
              <Pressable
                accessibilityLabel="Sukai utas"
                onPress={() => engageMut.mutate({ postId: item.id, action: "like" })}
                style={styles.actionBtn}
              >
                <Heart
                  size={18}
                  color={item.likedByMe ? colors.destructive : colors.mutedForeground}
                  fill={item.likedByMe ? colors.destructive : "none"}
                />
                <Text style={[styles.count, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {item.likesCount}
                </Text>
              </Pressable>

              <View style={styles.actionBtn}>
                <MessageCircle size={18} color={colors.mutedForeground} />
                <Text style={[styles.count, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {item.repliesCount}
                </Text>
              </View>

              <Pressable
                accessibilityLabel="Simpan utas"
                onPress={() => engageMut.mutate({ postId: item.id, action: "bookmark" })}
                style={styles.actionBtn}
              >
                <Bookmark
                  size={18}
                  color={item.bookmarkedByMe ? colors.foreground : colors.mutedForeground}
                  fill={item.bookmarkedByMe ? colors.foreground : "none"}
                />
              </Pressable>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={{ padding: SPACING.block }}>
            {feedQ.isPending ? (
              <CardSkeleton rows={3} />
            ) : feedQ.isError ? (
              <ErrorState title="Linimasa Teras gagal dimuat" onRetry={() => void feedQ.refetch()} />
            ) : (
              <EmptyState
                title="Belum ada kiriman di sini"
                description="Mulai bagikan pembaruan produk atau ikuti kreator favorit Anda."
                actionLabel="Tulis utas pertama"
                onAction={() => router.push("/modals/compose-thread")}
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
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  wordmark: { fontSize: 21, fontWeight: "800", letterSpacing: -0.5 },
  composeBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  tabLabel: { fontSize: 13.5, fontWeight: "700" },
  postCard: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  authorName: { fontSize: 14, fontWeight: "700" },
  handle: { fontSize: 12.5 },
  body: { fontSize: 14.5, lineHeight: 21 },
  actions: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: 4 },
  actionBtn: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  count: { fontSize: 12.5, fontWeight: "600" },
});
