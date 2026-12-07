import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, SPACING } from "../theme/tokens";
import { SurfaceCard } from "../components/SurfaceCard";
import { SiteHeader } from "../components/SiteHeader";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { CardSkeleton, EmptyState } from "../components/States";
import { appAlert } from "../components/FeedbackHost";

export default function PoCustomScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");

  const poQ = useQuery({
    queryKey: ["buyer-po"],
    queryFn: async () => (await apiRequest<any[]>("/v1/orders/po")).data,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest("/v1/orders/po", {
        method: "POST",
        body: { title: title.trim(), description: desc.trim() },
      }),
    onSuccess: () => {
      appAlert("PO dikirim", "Permintaan PO Custom Anda sudah dicatat.");
      setTitle("");
      setDesc("");
      void queryClient.invalidateQueries({ queryKey: ["buyer-po"] });
    },
    onError: (err) => appAlert("Gagal membuat PO", toSafeUiErrorMessage(err)),
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader variant="dashboard" />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>PO Custom</Text>
      </View>

      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.content}>
        <SurfaceCard style={{ gap: 12 }}>
          <Text style={{ fontSize: 15.5, fontWeight: "700", color: colors.foreground }}>
            Ajukan Permintaan PO Custom
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Judul permintaan (min. 5 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]}
          />
          <TextInput
            value={desc}
            onChangeText={setDesc}
            multiline
            numberOfLines={4}
            placeholder="Jelaskan kebutuhan Anda secara ringkas (min. 15 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.textarea, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]}
          />
          <Button
            label="Kirim permintaan PO"
            disabled={title.trim().length < 5 || desc.trim().length < 15}
            loading={createMut.isPending}
            onPress={() => createMut.mutate()}
          />
        </SurfaceCard>

        {poQ.isPending ? (
          <CardSkeleton rows={2} />
        ) : (poQ.data ?? []).length === 0 ? (
          <EmptyState title="Belum ada PO Custom" />
        ) : (
          (poQ.data ?? []).map((item) => (
            <SurfaceCard key={item.id} style={{ gap: 6 }}>
              <StatusPill value={String(item.status ?? "pending")} kind="raw" />
              <Text style={{ fontSize: 14.5, fontWeight: "700", color: colors.foreground }}>
                {item.title}
              </Text>
            </SurfaceCard>
          ))
        )}
      </ScrollView>
      <ThreadsMobileDockStandalone active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1 },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontWeight: "700" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  input: { minHeight: SPACING.tapMin, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 12, fontSize: 16 },
  textarea: { minHeight: 100, borderWidth: 1, borderRadius: RADIUS.control, padding: 12, fontSize: 15, textAlignVertical: "top" },
});
