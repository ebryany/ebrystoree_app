import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MessageCircle, Package, ReceiptText, Store, Wallet } from "lucide-react-native";
import { FONTS, RADIUS, TYPOGRAPHY } from "../../theme/tokens";
import { iosGlassStyle } from "../../theme/glass";
import { hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";

/**
 * Floating iOS Glassmorphism Bottom Dock khusus Dashboard Seller:
 * 5 slot utama (`Toko`, `Pesanan`, `Produk`, `Chat`, `Saldo`) dengan kapsul aktif monokrom Obsidian
 * dan badge antrean real-time.
 */
function SellerBottomNav({ activeRouteName }: { activeRouteName: string }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const unreadSellerChats = useSessionStore((s) => s.bootstrap?.badges.unreadSellerChats ?? 0);
  const pendingSellerOrders = useSessionStore((s) => s.bootstrap?.badges.pendingSellerOrders ?? 0);
  const dockGlass = useMemo(() => iosGlassStyle(isDark, "dock"), [isDark]);

  const items = [
    {
      name: "index",
      href: "/(seller)",
      label: "Toko",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Store size={19} color={color} strokeWidth={active ? 2.3 : 1.85} />
      ),
    },
    {
      name: "orders",
      href: "/(seller)/orders",
      label: "Pesanan",
      badge: pendingSellerOrders,
      renderIcon: (color: string, active: boolean) => (
        <ReceiptText size={19} color={color} strokeWidth={active ? 2.3 : 1.85} />
      ),
    },
    {
      name: "catalog",
      href: "/(seller)/catalog",
      label: "Produk",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Package size={19} color={color} strokeWidth={active ? 2.3 : 1.85} />
      ),
    },
    {
      name: "chat",
      href: "/(seller)/chat",
      label: "Chat",
      badge: unreadSellerChats,
      renderIcon: (color: string, active: boolean) => (
        <MessageCircle size={19} color={color} strokeWidth={active ? 2.3 : 1.85} />
      ),
    },
    {
      name: "finance",
      href: "/(seller)/finance",
      label: "Saldo",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Wallet size={19} color={color} strokeWidth={active ? 2.3 : 1.85} />
      ),
    },
  ] as const;

  const trayBg = isDark ? "#0A0B0F" : "#F3F4F8";

  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: trayBg,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      <View style={[styles.dockBar, dockGlass]}>
        {items.map((it) => {
          const active = activeRouteName === it.name;
          const fg = active ? colors.primaryForeground : colors.mutedForeground;
          return (
            <Pressable
              key={it.name}
              accessibilityRole="tab"
              accessibilityLabel={it.label}
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (active) return;
                hapticTick();
                router.navigate(it.href as never);
              }}
              style={({ pressed }) => [
                styles.slot,
                pressed && { transform: [{ scale: 0.95 }] },
              ]}
            >
              <View
                style={[
                  styles.pill,
                  active && { backgroundColor: colors.primary },
                ]}
              >
                <View style={styles.iconWrap}>
                  {it.renderIcon(fg, active)}
                  {it.badge > 0 ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: colors.destructive,
                          borderColor: active ? colors.primary : colors.card,
                        },
                      ]}
                    >
                      <Text style={[styles.badgeText, TYPOGRAPHY.tabular]}>
                        {it.badge > 9 ? "9+" : it.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.label,
                    {
                      color: fg,
                      fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {it.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function SellerTabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: true,
      }}
      tabBar={({ state }) => {
        const current = state.routes[state.index]?.name ?? "index";
        return <SellerBottomNav activeRouteName={current} />;
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Toko" }} />
      <Tabs.Screen name="orders" options={{ title: "Pesanan" }} />
      <Tabs.Screen name="catalog" options={{ title: "Produk" }} />
      <Tabs.Screen name="chat" options={{ title: "Chat" }} />
      <Tabs.Screen name="finance" options={{ title: "Saldo" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tray: {
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  dockBar: {
    height: 62,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 5,
    gap: 2,
  },
  slot: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
  },
  pill: {
    width: "100%",
    height: "100%",
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  iconWrap: {
    position: "relative",
    width: 24,
    height: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 10.5,
    letterSpacing: -0.1,
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -8,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3.5,
  },
  badgeText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 9,
  },
});
