import React from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { ArrowLeft, CheckCheck } from "lucide-react-native";
import type { NotificationItemDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, SPACING } from "../theme/tokens";
import { EmptyState, ErrorState, ListRowSkeleton } from "../components/States";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const notifQ = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await apiRequest<NotificationItemDTO[]>("/v1/notifications")).data,
  });

  const readAllMut = useMutation({
    mutationFn: () => apiRequest("/v1/notifications/read-all", { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  async function handleOpen(item: NotificationItemDTO) {
    if (!item.readAt) {
      void apiRequest(`/v1/notifications/${item.id}/read`, { method: "POST" }).then(() => {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      });
    }
    if (item.mobileRoute) {
      router.push(item.mobileRoute as never);
    }
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Notifikasi</Text>
        <Pressable
          accessibilityLabel="Tandai semua dibaca"
          onPress={() => readAllMut.mutate()}
          disabled={readAllMut.isPending}
          style={styles.backBtn}
        >
          <CheckCheck size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <FlashList
        data={notifQ.data ?? []}
        estimatedItemSize={84}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={notifQ.isRefetching}
            onRefresh={() => void notifQ.refetch()}
            tintColor={colors.foreground}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void handleOpen(item)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: pressed
                  ? colors.surface
                  : item.readAt
                    ? colors.terasCanvas
                    : colors.surface,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.rowTitleLine}>
              {!item.readAt ? (
                <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
              ) : null}
              <Text
                style={{
                  flex: 1,
                  fontFamily: item.readAt ? FONTS.bodyMedium : FONTS.bodyBold,
                  fontSize: 14,
                  color: colors.foreground,
                }}
                numberOfLines={2}
              >
                {item.title}
              </Text>
            </View>
            <Text
              style={{
                fontFamily: FONTS.body,
                fontSize: 13,
                color: colors.mutedForeground,
                lineHeight: 19,
                paddingLeft: item.readAt ? 0 : 14,
              }}
            >
              {item.body}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          notifQ.isPending ? (
            <ListRowSkeleton rows={5} />
          ) : (
            <View style={{ padding: SPACING.block }}>
              {notifQ.isError ? (
                <ErrorState title="Notifikasi belum termuat" onRetry={() => void notifQ.refetch()} />
              ) : (
                <EmptyState
                  title="Semua pemberitahuan sudah dibaca"
                  description="Pembaruan pesanan, top-up saldo, dan interaksi Teras akan muncul di sini."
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
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontFamily: FONTS.displayBold, fontSize: 17, textAlign: "center" },
  row: { paddingHorizontal: SPACING.block, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  unreadDot: { width: 6, height: 6, borderRadius: 3 },
});
