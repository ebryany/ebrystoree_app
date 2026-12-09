import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MessageCircle, Package, ReceiptText, Store, Wallet } from "lucide-react-native";
import { FONTS, RADIUS, TYPOGRAPHY } from "../../theme/tokens";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";

/**
 * Porting 1:1 dari `SellerBottomNav` (`src/components/seller/seller-bottom-nav.tsx`):
 * - 5 slot berlabel (`height: 60px`): Toko, Pesanan (+ badge), Produk, Chat (+ badge), Saldo
 * - Indikator aktif berupa kapsul latar belakang lembut (`rounded-2xl bg-primary/[0.09]`)
 *   membungkus ikon + label, tanpa garis kaku di atas bilah.
 */
function SellerBottomNav({ activeRouteName }: { activeRouteName: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const unreadSellerChats = useSessionStore((s) => s.bootstrap?.badges.unreadSellerChats ?? 0);
  const pendingSellerOrders = useSessionStore((s) => s.bootstrap?.badges.pendingSellerOrders ?? 0);

  const activePillBg = colors.surfaceSelected;

  const items = [
    {
      name: "index",
      href: "/(seller)",
      label: "Toko",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Store size={19} color={color} strokeWidth={active ? 2.25 : 1.8} />
      ),
    },
    {
      name: "orders",
      href: "/(seller)/orders",
      label: "Pesanan",
      badge: pendingSellerOrders,
      renderIcon: (color: string, active: boolean) => (
        <ReceiptText size={19} color={color} strokeWidth={active ? 2.25 : 1.8} />
      ),
    },
    {
      name: "catalog",
      href: "/(seller)/catalog",
      label: "Produk",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Package size={19} color={color} strokeWidth={active ? 2.25 : 1.8} />
      ),
    },
    {
      name: "chat",
      href: "/(seller)/chat",
      label: "Chat",
      badge: unreadSellerChats,
      renderIcon: (color: string, active: boolean) => (
        <MessageCircle size={19} color={color} strokeWidth={active ? 2.25 : 1.8} />
      ),
    },
    {
      name: "finance",
      href: "/(seller)/finance",
      label: "Saldo",
      badge: 0,
      renderIcon: (color: string, active: boolean) => (
        <Wallet size={19} color={color} strokeWidth={active ? 2.25 : 1.8} />
      ),
    },
  ] as const;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 5),
        },
      ]}
    >
      {items.map((it) => {
        const active = activeRouteName === it.name;
        const fg = active ? colors.primary : colors.mutedForeground;
        return (
          <Pressable
            key={it.name}
            accessibilityRole="tab"
            accessibilityLabel={it.label}
            accessibilityState={{ selected: active }}
            onPress={() => router.navigate(it.href as never)}
            style={styles.slot}
          >
            <View
              style={[
                styles.pill,
                active && { backgroundColor: activePillBg },
              ]}
            >
              <View>
                {it.renderIcon(fg, active)}
                {it.badge > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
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
                    fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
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
  bar: {
    minHeight: 60,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingTop: 5,
  },
  slot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    width: "92%",
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: RADIUS.modal,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  label: {
    fontSize: 10.5,
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -9,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
  },
});
