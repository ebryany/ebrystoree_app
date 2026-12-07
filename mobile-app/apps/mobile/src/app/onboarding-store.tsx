import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, SPACING } from "../theme/tokens";
import { SurfaceCard } from "../components/SurfaceCard";
import { Button } from "../components/Button";

export default function OnboardingStoreScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const applyMut = useMutation({
    mutationFn: () =>
      apiRequest("/v1/me/onboarding-store", {
        method: "POST",
        body: { name: name.trim(), description: description.trim() || undefined },
      }),
    onSuccess: () => {
      Alert.alert("Pengajuan terkirim", "Pendaftaran toko Anda diterima dan sedang menunggu verifikasi.", [
        {
          text: "OK",
          onPress: () => {
            void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
            router.back();
          },
        },
      ]);
    },
    onError: (err) => Alert.alert("Pengajuan gagal", toSafeUiErrorMessage(err)),
  });

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Buka Toko Seller</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <SurfaceCard style={{ gap: 14 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.foreground }}>
            Mulai berjualan produk digital & jasa
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Nama toko (min. 3 karakter)"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
            ]}
          />
          <TextInput
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            placeholder="Deskripsi singkat produk atau jasa yang Anda tawarkan"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.textarea,
              { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
            ]}
          />
          <Button
            label="Ajukan buka toko"
            disabled={name.trim().length < 3}
            loading={applyMut.isPending}
            onPress={() => applyMut.mutate()}
          />
        </SurfaceCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1 },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontWeight: "700" },
  content: { padding: SPACING.block, gap: 14 },
  input: { minHeight: SPACING.tapMin, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 12, fontSize: 16 },
  textarea: { minHeight: 100, borderWidth: 1, borderRadius: RADIUS.control, padding: 12, fontSize: 15, textAlignVertical: "top" },
});
