import React from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  Bell,
  ChevronRight,
  LogOut,
  MessageSquarePlus,
  Moon,
  Store,
  Sun,
  Wallet,
} from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { supabase } from "../../services/supabase";
import { revokeDevicePushToken } from "../../services/push";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";

export default function BuyerAccountScreen() {
  const { colors, isDark, toggleTheme } = useTheme();
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);

  const hasActiveStore = bootstrap?.store?.status === "active";

  async function handleLogout() {
    Alert.alert("Keluar akun?", "Sesi login Anda pada perangkat ini akan dibersihkan.", [
      { text: "Batal", style: "cancel" },
      {
        text: "Keluar",
        style: "destructive",
        onPress: async () => {
          await revokeDevicePushToken();
          await supabase.auth.signOut();
          clearSession();
          router.replace("/(auth)/login");
        },
      },
    ]);
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <SurfaceCard style={styles.profileCard}>
          <View style={[styles.avatar, { backgroundColor: colors.surfaceSelected }]}>
            <Text style={[styles.avatarTxt, { color: colors.primary }]}>
              {(bootstrap?.user.fullName?.[0] ?? "E").toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.name, { color: colors.foreground }]}>
              {bootstrap?.user.fullName ?? "Pengguna Ebrystore"}
            </Text>
            <Text style={[styles.email, { color: colors.mutedForeground }]} numberOfLines={1}>
              {bootstrap?.user.email ?? ""}
            </Text>
          </View>
        </SurfaceCard>

        {/* Saldo MyPay */}
        <Pressable onPress={() => router.push("/wallet")}>
          <SurfaceCard style={styles.walletCard}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={[styles.iconPill, { backgroundColor: colors.surfaceSelected }]}>
                <Wallet size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Saldo MyPay</Text>
                <Text style={[styles.walletVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(bootstrap?.wallet.creditBalance ?? 0)}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.mutedForeground} />
            </View>
          </SurfaceCard>
        </Pressable>

        {/* Masuk Dashboard Seller / Buka Toko */}
        <Pressable
          onPress={() =>
            router.push(hasActiveStore ? "/(seller)" : "/onboarding-store")
          }
        >
          <SurfaceCard style={{ borderColor: colors.primary }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={[styles.iconPill, { backgroundColor: colors.primary }]}>
                <Store size={18} color={colors.primaryForeground} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground }}>
                  {hasActiveStore ? `Dashboard ${bootstrap?.store?.name}` : "Buka Toko Seller"}
                </Text>
                {bootstrap?.store && !hasActiveStore ? (
                  <StatusPill value={bootstrap.store.status} kind="store" />
                ) : (
                  <Text style={{ fontSize: 12.5, color: colors.mutedForeground }}>
                    {hasActiveStore
                      ? "Kelola pesanan, katalog, chat pelanggan, & penarikan saldo."
                      : "Jual produk digital dan jasa dengan sistem rekber otomatis."}
                  </Text>
                )}
              </View>
              <ChevronRight size={18} color={colors.primary} />
            </View>
          </SurfaceCard>
        </Pressable>

        {/* Menu Akun */}
        <SurfaceCard padded={false}>
          <MenuRow
            icon={<Bell size={18} color={colors.foreground} />}
            label="Notifikasi"
            onPress={() => router.push("/notifications")}
          />
          <MenuRow
            icon={<MessageSquarePlus size={18} color={colors.foreground} />}
            label="PO Custom"
            onPress={() => router.push("/po")}
          />
          <MenuRow
            icon={isDark ? <Sun size={18} color={colors.foreground} /> : <Moon size={18} color={colors.foreground} />}
            label={isDark ? "Ubah ke Mode Terang" : "Ubah ke Mode Gelap"}
            onPress={toggleTheme}
          />
          <MenuRow
            icon={<LogOut size={18} color={colors.destructive} />}
            label="Keluar"
            danger
            last
            onPress={() => void handleLogout()}
          />
        </SurfaceCard>
      </ScrollView>
    </SafeAreaView>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  danger,
  last,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuRow,
        {
          backgroundColor: pressed ? colors.muted : "transparent",
          borderBottomColor: colors.border,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      {icon}
      <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "600", color: danger ? colors.destructive : colors.foreground }}>
        {label}
      </Text>
      <ChevronRight size={17} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: RADIUS.full, alignItems: "center", justifyContent: "center" },
  avatarTxt: { fontSize: 20, fontWeight: "800" },
  name: { fontSize: 17, fontWeight: "700" },
  email: { fontSize: 13 },
  walletCard: {},
  iconPill: { width: 42, height: 42, borderRadius: RADIUS.panel, alignItems: "center", justifyContent: "center" },
  walletVal: { fontSize: 18, fontWeight: "800", marginTop: 2 },
  menuRow: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
  },
});
