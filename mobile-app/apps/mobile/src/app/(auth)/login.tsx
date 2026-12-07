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

export default function LoginScreen() {
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!email.trim() || !password) {
      Alert.alert("Lengkapi data", "Masukkan email dan kata sandi Anda.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        Alert.alert("Masuk gagal", toSafeUiErrorMessage(error, "Email atau kata sandi salah."));
        return;
      }
      router.replace("/(buyer)");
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
        <View style={styles.brand}>
          <Text style={[styles.logo, { color: colors.primary }]}>Ebrystore</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Marketplace produk digital, jasa seller, rekber aman, dan Teras kreator.
          </Text>
        </View>

        <SurfaceCard style={styles.formCard}>
          <Text style={[styles.heading, { color: colors.foreground }]}>Masuk ke akun Anda</Text>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              placeholder="nama@email.com"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.foreground }]}>Kata sandi</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="password"
              placeholder="Masukkan kata sandi"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
          </View>

          <Button label="Masuk" onPress={() => void handleLogin()} loading={loading} />

          <Pressable
            onPress={() => router.push("/(auth)/register")}
            style={styles.linkBtn}
          >
            <Text style={[styles.linkText, { color: colors.primary }]}>
              Belum punya akun? Daftar sekarang
            </Text>
          </Pressable>
        </SurfaceCard>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, justifyContent: "center", padding: SPACING.section },
  brand: { marginBottom: 24, gap: 6 },
  logo: { fontSize: 28, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 14, lineHeight: 20 },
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
