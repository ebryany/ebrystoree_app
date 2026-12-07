import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { EmptyState, ListRowSkeleton } from "../components/States";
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
        <Text style={[styles.title, { color: colors.foreground }]}>PO Custom</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.section, { borderBottomColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Ajukan permintaan PO Custom
          </Text>
          <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
            Jelaskan spesifikasi produk atau jasa khusus yang Anda butuhkan di luar katalog.
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Judul permintaan (min. 5 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <TextInput
            value={desc}
            onChangeText={setDesc}
            multiline
            numberOfLines={4}
            placeholder="Jelaskan kebutuhan Anda secara ringkas (min. 15 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.textarea,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
          />
          <Button
            label="Kirim permintaan PO"
            disabled={title.trim().length < 5 || desc.trim().length < 15}
            loading={createMut.isPending}
            onPress={() => createMut.mutate()}
          />
        </View>

        <View style={styles.listHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Riwayat permintaan Anda
          </Text>
        </View>

        {poQ.isPending ? (
          <ListRowSkeleton rows={3} />
        ) : (poQ.data ?? []).length === 0 ? (
          <EmptyState
            title="Belum ada PO Custom"
            description="Permintaan khusus yang Anda kirim akan muncul di sini beserta status penawarannya."
          />
        ) : (
          (poQ.data ?? []).map((item) => (
            <View
              key={item.id}
              style={[styles.poRow, { borderBottomColor: colors.border }]}
            >
              <StatusPill value={String(item.status ?? "pending")} kind="raw" />
              <Text style={[styles.poTitle, { color: colors.foreground }]}>
                {item.title}
              </Text>
              {item.description ? (
                <Text
                  style={[styles.poDesc, { color: colors.mutedForeground }]}
                  numberOfLines={2}
                >
                  {String(item.description)}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>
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
  content: { paddingBottom: 32 },
  section: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  listHeader: {
    paddingHorizontal: SPACING.block,
    paddingTop: 18,
    paddingBottom: 6,
  },
  sectionTitle: { fontFamily: FONTS.displayBold, fontSize: 16, letterSpacing: -0.2 },
  sectionSub: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 15,
  },
  textarea: {
    minHeight: 104,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 14.5,
    textAlignVertical: "top",
  },
  poRow: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
    alignItems: "flex-start",
  },
  poTitle: { fontFamily: FONTS.bodySemi, fontSize: 14.5, lineHeight: 20 },
  poDesc: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 18.5 },
});
