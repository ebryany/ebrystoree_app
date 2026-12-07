import React, { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { supabase } from "../../services/supabase";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING } from "../../theme/tokens";
import { Button } from "../../components/Button";
import { SurfaceCard } from "../../components/SurfaceCard";

export default function RegisterScreen() {
  const { colors } = useTheme();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleRegister() {
    if (fullName.trim().length < 2 || !email.trim() || password.length < 8) {
      Alert.alert("Periksa input", "Nama minimal 2 karakter, email valid, dan sandi minimal 8 karakter.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      if (error) {
        Alert.alert("Pendaftaran gagal", toSafeUiErrorMessage(error));
        return;
      }
      Alert.alert("Berhasil", "Akun berhasil dibuat. Periksa email verifikasi lalu masuk.", [
        { text: "OK", onPress: () => router.replace("/(auth)/login") },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.container}
      >
        <SurfaceCard style={styles.formCard}>
          <Text style={[styles.heading, { color: colors.foreground }]}>Buat akun Ebrystore</Text>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>Nama lengkap</Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Nama Anda"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="nama@email.com"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>Kata sandi (min. 8 karakter)</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Buat kata sandi kuat"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          </View>

          <Button label="Daftar" onPress={() => void handleRegister()} loading={loading} />

          <Pressable onPress={() => router.back()} style={styles.linkBtn}>
            <Text style={[styles.linkText, { color: colors.primary }]}>Sudah punya akun? Masuk</Text>
          </Pressable>
        </SurfaceCard>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, justifyContent: "center", padding: SPACING.section },
  formCard: { gap: 14 },
  heading: { fontSize: 18, fontWeight: "700" },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600" },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  linkBtn: { minHeight: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 13.5, fontWeight: "600" },
});
