import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { Button } from "./Button";

/**
 * Gerbang masuk ramah untuk layar yang membutuhkan sesi login (Pesanan, Chat, Teras, Seller).
 * Menggantikan kotak error merah 401 saat pengunjung belum masuk akun.
 */
export function SignInGate({
  icon,
  title,
  description,
  monochrome = false,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  monochrome?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const monoBg = monochrome ? colors.terasCanvas : colors.background;
  const monoPillBg = monochrome
    ? isDark
      ? "rgba(255,255,255,0.08)"
      : "rgba(10,10,10,0.06)"
    : colors.surfaceSelected;

  return (
    <View style={[styles.wrap, { backgroundColor: monoBg }]}>
      <View style={[styles.iconWrap, { backgroundColor: monoPillBg }]}>{icon}</View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>

      <View style={styles.actions}>
        <Button
          label="Masuk ke Ebrystore"
          onPress={() => router.push("/(auth)/login")}
          style={
            monochrome
              ? {
                  backgroundColor: isDark ? "#FFFFFF" : "#0A0A0A",
                  borderColor: isDark ? "#FFFFFF" : "#0A0A0A",
                  borderRadius: RADIUS.full,
                }
              : { borderRadius: RADIUS.panel }
          }
        />
        <Button
          label="Daftar akun gratis"
          variant="outline"
          onPress={() => router.push("/(auth)/register")}
          style={{ borderRadius: monochrome ? RADIUS.full : RADIUS.panel }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 10,
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 21,
    textAlign: "center",
    letterSpacing: -0.4,
  },
  desc: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    maxWidth: 300,
    marginBottom: 10,
  },
  actions: {
    width: "100%",
    maxWidth: 290,
    gap: SPACING.tight + 2,
  },
});
