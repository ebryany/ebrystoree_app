import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ArrowRight } from "lucide-react-native";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";
import { Button } from "./Button";

/**
 * Gerbang masuk ramah untuk layar yang membutuhkan sesi login (Pesanan, Chat, Teras, Seller).
 * Desain bersih dan tenang tanpa kotak error merah 401 saat pengunjung belum masuk akun.
 */
export function SignInGate({
  icon,
  title,
  description,
  monochrome = true,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  monochrome?: boolean;
}) {
  const { colors } = useTheme();

  return (
    <View style={[styles.wrap, { backgroundColor: monochrome ? colors.terasCanvas : colors.background }]}>
      <View
        style={[
          styles.iconWrap,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {icon}
      </View>

      <View style={styles.copyCol}>
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.desc, { color: colors.mutedForeground }]}>{description}</Text>
      </View>

      <View style={styles.actions}>
        <Button
          label="Masuk ke Ebrystore"
          trailingIcon={<ArrowRight size={16} color={colors.primaryForeground} />}
          onPress={() => router.push("/(auth)/login")}
          style={styles.btn}
        />
        <Button
          label="Daftar akun gratis"
          variant="outline"
          onPress={() => router.push("/(auth)/register")}
          style={styles.btn}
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
    gap: 18,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  copyCol: {
    alignItems: "center",
    gap: 8,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    textAlign: "center",
    letterSpacing: -0.45,
    lineHeight: 28,
  },
  desc: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20.5,
    textAlign: "center",
    maxWidth: 300,
  },
  actions: {
    width: "100%",
    maxWidth: 300,
    gap: SPACING.tight + 2,
    marginTop: 4,
  },
  btn: {
    borderRadius: 14,
    minHeight: 50,
  },
});
