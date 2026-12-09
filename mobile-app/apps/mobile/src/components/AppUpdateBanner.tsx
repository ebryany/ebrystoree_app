import React, { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Download, X } from "lucide-react-native";
import { safeExternalHref, type AppRuntimeConfigDTO } from "@ebrystore/shared";
import { APP_VERSION, apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../theme/tokens";

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

/**
 * Strip pembaruan aplikasi otomatis berbasis `/v1/app/config`.
 * Hanya tampil saat `latestVersion` dari server lebih baru daripada `APP_VERSION` terpasang.
 */
export function AppUpdateBanner() {
  const { colors } = useTheme();
  const [dismissed, setDismissed] = useState(false);

  const cfgQ = useQuery({
    queryKey: ["app-runtime-config"],
    queryFn: async () =>
      (await apiRequest<AppRuntimeConfigDTO>("/v1/app/config", { auth: false })).data,
    staleTime: 15 * 60_000,
    enabled: Platform.OS === "android",
  });

  if (Platform.OS !== "android" || dismissed || !cfgQ.data) return null;

  const { latestVersion, minVersion, apkDownloadUrl } = cfgQ.data;
  const hasNewer = compareSemver(latestVersion, APP_VERSION) > 0;
  if (!hasNewer) return null;

  const isMandatory = compareSemver(minVersion, APP_VERSION) > 0;
  const safeHref = safeExternalHref(apkDownloadUrl);
  if (!safeHref) return null;

  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Download size={15} color={colors.foreground} strokeWidth={2.1} />
      </View>

      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
          Pembaruan Teras Sosial v{latestVersion}
        </Text>
        <Text style={[styles.sub, { color: colors.mutedForeground }]} numberOfLines={1}>
          {isMandatory
            ? "Versi baru wajib dipasang untuk melanjutkan."
            : "Perbaikan dan peningkatan terbaru tersedia."}
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Unduh pembaruan versi ${latestVersion}`}
        onPress={() => void Linking.openURL(safeHref)}
        style={({ pressed }) => [
          styles.downloadBtn,
          {
            backgroundColor: colors.primary,
            opacity: pressed ? 0.84 : 1,
          },
        ]}
      >
        <Text style={[styles.downloadText, { color: colors.primaryForeground }]}>Unduh</Text>
      </Pressable>

      {!isMandatory ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup info pembaruan"
          onPress={() => setDismissed(true)}
          style={styles.closeBtn}
        >
          <X size={15} color={colors.mutedForeground} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  sub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  downloadBtn: {
    minHeight: 34,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  downloadText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  closeBtn: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
});
