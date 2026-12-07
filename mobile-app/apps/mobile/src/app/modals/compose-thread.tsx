import React, { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { SPACING } from "../../theme/tokens";
import { Button } from "../../components/Button";

export default function ComposeThreadModal() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");

  const postMut = useMutation({
    mutationFn: () => apiRequest("/v1/teras/posts", { method: "POST", body: { body: body.trim() } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      router.back();
    },
    onError: (err) => Alert.alert("Gagal mengirim utas", toSafeUiErrorMessage(err)),
  });

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Tutup" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Utas Baru</Text>
        <Button
          label="Kirim"
          disabled={!body.trim()}
          loading={postMut.isPending}
          onPress={() => postMut.mutate()}
        />
      </View>

      <TextInput
        autoFocus
        multiline
        maxLength={1000}
        value={body}
        onChangeText={setBody}
        placeholder="Bagikan pembaruan, rekomendasi produk, atau pertanyaan ke Teras..."
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { color: colors.foreground }]}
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
  closeBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700" },
  input: { flex: 1, padding: SPACING.block, fontSize: 16, lineHeight: 23, textAlignVertical: "top" },
});
