import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { create } from "zustand";
import { LogOut } from "lucide-react-native";

import { supabase } from "../services/supabase";
import { clearQueryDiskCache } from "../services/queryCache";
import { revokeDevicePushToken } from "../services/push";
import { hapticLight, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS } from "../theme/tokens";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { showToast } from "./FeedbackHost";

interface LogoutSheetOptions {
  onBeforeNavigate?: () => void;
  redirectTo?: string;
}

interface LogoutSheetStore {
  visible: boolean;
  options: LogoutSheetOptions | null;
  open: (options?: LogoutSheetOptions) => void;
  close: () => void;
}

export const useLogoutSheetStore = create<LogoutSheetStore>((set) => ({
  visible: false,
  options: null,
  open: (options) => set({ visible: true, options: options ?? null }),
  close: () => set({ visible: false }),
}));

/**
 * Buka bottom-sheet konfirmasi keluar akun terpadu bergaya Instagram/Threads.
 * Dipakai seragam di seluruh pintu logout (`settings`, `FacebookTopShell`, `TerasHeaderAndDrawer`, `SiteHeader`).
 */
export function openLogoutSheet(options?: LogoutSheetOptions): void {
  hapticTick();
  useLogoutSheetStore.getState().open(options);
}

export function LogoutConfirmSheetHost() {
  const visible = useLogoutSheetStore((s) => s.visible);
  const options = useLogoutSheetStore((s) => s.options);
  const close = useLogoutSheetStore((s) => s.close);
  const { colors, isDark } = useTheme();
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);
  const [busy, setBusy] = useState(false);

  const displayName = bootstrap?.user.fullName?.trim() || "Akun Ebrystore";
  const handle = bootstrap?.user.handle?.trim();
  const email = bootstrap?.user.email?.trim();
  const subtitleText = handle ? `@${handle}` : email || "Sesi aktif di perangkat ini";
  const avatarUrl = bootstrap?.user.avatarUrl ?? null;
  const initial = displayName.slice(0, 1).toUpperCase();

  const cardSurface = isDark ? "#181B22" : "#F6F7F9";
  const dangerBg = isDark ? "rgba(248, 113, 113, 0.14)" : "#FEF2F2";
  const dangerBorder = isDark ? "rgba(248, 113, 113, 0.28)" : "#FECACA";
  const dangerText = isDark ? "#FCA5A5" : "#DC2626";
  const cancelBg = isDark ? "#20242E" : "#F1F3F6";

  async function handleConfirmLogout() {
    if (busy) return;
    setBusy(true);
    hapticLight();
    try {
      options?.onBeforeNavigate?.();
      await revokeDevicePushToken().catch(() => {});
      await clearQueryDiskCache().catch(() => {});
      await supabase.auth.signOut().catch(() => {});
      clearSession();
      close();
      router.replace((options?.redirectTo ?? "/(auth)/login") as never);
    } catch {
      showToast({
        title: "Gagal keluar akun",
        message: "Coba lagi beberapa saat.",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SocialBottomSheet
      visible={visible}
      onClose={() => {
        if (!busy) close();
      }}
      scrollable={false}
      maxHeightRatio={0.56}
    >
      <View style={styles.wrap}>
        {/* Kartu Identitas Akun Aktif */}
        <View
          style={[
            styles.accountCard,
            { backgroundColor: cardSurface, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.avatar,
              { backgroundColor: colors.terasCanvas, borderColor: colors.border },
            ]}
          >
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <Text style={[styles.avatarInit, { color: colors.foreground }]}>{initial}</Text>
            )}
          </View>
          <View style={styles.accountMeta}>
            <Text style={[styles.accountName, { color: colors.foreground }]} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={[styles.accountSub, { color: colors.mutedForeground }]} numberOfLines={1}>
              {subtitleText}
            </Text>
          </View>
        </View>

        <View style={styles.copyWrap}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {handle ? `Keluar dari @${handle}?` : "Keluar dari akun ini?"}
          </Text>
          <Text style={[styles.desc, { color: colors.mutedForeground }]}>
            Sesi login kamu di perangkat ini akan dibersihkan. Kamu bisa masuk lagi kapan saja.
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keluar dari akun"
            disabled={busy}
            onPress={() => void handleConfirmLogout()}
            style={({ pressed }) => [
              styles.logoutBtn,
              {
                backgroundColor: dangerBg,
                borderColor: dangerBorder,
                opacity: busy ? 0.65 : pressed ? 0.8 : 1,
              },
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={dangerText} />
            ) : (
              <LogOut size={16.5} color={dangerText} strokeWidth={2.2} />
            )}
            <Text style={[styles.logoutText, { color: dangerText }]}>
              {busy ? "Membersihkan sesi..." : "Keluar dari akun"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tetap masuk"
            disabled={busy}
            onPress={() => {
              hapticTick();
              close();
            }}
            style={({ pressed }) => [
              styles.cancelBtn,
              {
                backgroundColor: cancelBg,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text style={[styles.cancelText, { color: colors.foreground }]}>Tetap masuk</Text>
          </Pressable>
        </View>
      </View>
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 16,
  },
  accountCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
  },
  accountMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  accountName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  accountSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  copyWrap: {
    gap: 5,
    paddingHorizontal: 2,
  },
  title: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
    letterSpacing: -0.3,
  },
  desc: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  actions: {
    gap: 9,
    marginTop: 2,
  },
  logoutBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  logoutText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  cancelBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
});
