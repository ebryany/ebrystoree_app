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
import { SPACING } from "../theme/tokens";
import { CardSkeleton, EmptyState, ErrorState } from "../components/States";
import { SiteHeader } from "../components/SiteHeader";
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
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader variant="dashboard" />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Notifikasi</Text>
        <Pressable
          accessibilityLabel="Tandai semua dibaca"
          onPress={() => readAllMut.mutate()}
          style={styles.backBtn}
        >
          <CheckCheck size={20} color={colors.primary} />
        </Pressable>
      </View>

      <FlashList
        data={notifQ.data ?? []}
        estimatedItemSize={82}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={notifQ.isRefetching} onRefresh={() => void notifQ.refetch()} tintColor={colors.primary} />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void handleOpen(item)}
            style={[
              styles.row,
              {
                backgroundColor: item.readAt ? colors.card : colors.surfaceSelected,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: colors.foreground }}>
              {item.title}
            </Text>
            <Text style={{ fontSize: 13, color: colors.mutedForeground, lineHeight: 18 }}>
              {item.body}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={{ padding: SPACING.block }}>
            {notifQ.isPending ? (
              <CardSkeleton rows={3} />
            ) : notifQ.isError ? (
              <ErrorState onRetry={() => void notifQ.refetch()} />
            ) : (
              <EmptyState title="Semua pemberitahuan sudah dibaca" />
            )}
          </View>
        }
      />
      <ThreadsMobileDockStandalone active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 17, fontWeight: "700" },
  row: { paddingHorizontal: SPACING.block, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
});
