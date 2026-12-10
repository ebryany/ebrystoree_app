import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Briefcase,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Store,
  UserRound,
} from "lucide-react-native";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import {
  DockChatIcon,
  DockHomeIcon,
  DockProfileIcon,
  TerasMark,
} from "./BrandMarks";

export type PublicNavKey = "home" | "products" | "services" | "cart" | "teras" | "none";

/**
 * Bottom Dock Marketplace bergaya Meta Threads:
 * 5 slot monokrom bersih (`Belanja | Produk | Jasa | Keranjang | Teras`),
 * tanpa garis indikator bar atas yang kaku.
 */
export function PublicBottomNav({ active = "none" }: { active?: PublicNavKey }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useSessionStore((s) => s.userId);
  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );

  const items: Array<{
    key: PublicNavKey;
    label: string;
    href: string;
    badge: number;
    renderIcon: (color: string, isActive: boolean) => React.ReactNode;
  }> = [
    {
      key: "home",
      label: "Beranda",
      href: "/home",
      badge: 0,
      renderIcon: (c, a) => <Store size={21} color={c} strokeWidth={a ? 2.3 : 1.75} />,
    },
    {
      key: "products",
      label: "Produk",
      href: "/catalog?tab=products",
      badge: 0,
      renderIcon: (c, a) => <Package size={21} color={c} strokeWidth={a ? 2.3 : 1.75} />,
    },
    {
      key: "services",
      label: "Jasa",
      href: "/catalog?tab=services",
      badge: 0,
      renderIcon: (c, a) => <Briefcase size={21} color={c} strokeWidth={a ? 2.3 : 1.75} />,
    },
    {
      key: "cart",
      label: "Troli",
      href: "/cart",
      badge: cartCount,
      renderIcon: (c, a) => <ShoppingBag size={21} color={c} strokeWidth={a ? 2.3 : 1.75} />,
    },
    {
      key: "teras",
      label: userId ? "Teras" : "Masuk",
      href: userId ? "/(buyer)/teras" : "/(auth)/login",
      badge: 0,
      renderIcon: (c, a) =>
        userId ? (
          <TerasMark size={21} color={c} />
        ) : (
          <UserRound size={21} color={c} strokeWidth={a ? 2.3 : 1.75} />
        ),
    },
  ];

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.terasCanvas,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 4),
        },
      ]}
    >
      {items.map((it) => {
        const isActive = active === it.key;
        const fg = isActive ? colors.foreground : colors.mutedForeground;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="tab"
            accessibilityLabel={it.label}
            accessibilityState={{ selected: isActive }}
            onPress={() => {
              if (isActive) return;
              hapticTick();
              router.navigate(it.href as never);
            }}
            style={({ pressed }) => [styles.item, pressed && styles.pressedSlot]}
          >
            <View>
              {it.renderIcon(fg, isActive)}
              {it.badge > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                  <Text
                    style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.destructiveForeground }]}
                  >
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
                  fontFamily: isActive ? FONTS.bodySemi : FONTS.bodyMedium,
                },
              ]}
              numberOfLines={1}
            >
              {it.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * `ThreadsMobileDock` standalone untuk layar Stack di ruang Teras/Pembeli
 * (Pengaturan, Dompet, Buka Toko, Notifikasi).
 */
export function ThreadsMobileDockStandalone({
  active = "account",
}: {
  active?: "teras" | "chat" | "account" | "none";
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useSessionStore((s) => s.userId);
  const unreadChats = useSessionStore((s) => s.bootstrap?.badges.unreadBuyerChats ?? 0);
  const pendingOrders = useSessionStore((s) => s.bootstrap?.badges.pendingBuyerOrders ?? 0);

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;

  return (
    <View
      style={[
        styles.terasDock,
        {
          backgroundColor: colors.terasCanvas,
          borderTopColor: monoBorder,
          paddingBottom: Math.max(insets.bottom, 4),
        },
      ]}
    >
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Teras"
        accessibilityState={{ selected: active === "teras" }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/teras");
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <DockHomeIcon
          active={active === "teras"}
          size={23}
          color={active === "teras" ? monoFg : monoMuted}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cari"
        onPress={() => {
          hapticTick();
          router.push("/modals/omni-search");
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <Search size={22} color={monoMuted} strokeWidth={1.95} />
      </Pressable>

      <View style={styles.terasSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buat utas baru"
          hitSlop={4}
          onPress={() => {
            hapticTick();
            router.push(userId ? "/modals/compose-thread" : "/(auth)/login");
          }}
          style={({ pressed }) => [
            styles.composePill,
            { backgroundColor: colors.terasComposeBg },
            pressed && styles.pressedSlot,
          ]}
        >
          <Plus size={21} color={monoFg} strokeWidth={2.2} />
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Chat toko"
        accessibilityState={{ selected: active === "chat" }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/chat");
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <View>
          <DockChatIcon
            active={active === "chat"}
            size={23}
            color={active === "chat" ? monoFg : monoMuted}
          />
          {unreadChats > 0 ? (
            <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
              <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.destructiveForeground }]}>
                {unreadChats > 9 ? "9+" : unreadChats}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Profil"
        accessibilityState={{ selected: active === "account" }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/account");
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <View>
          <DockProfileIcon
            active={active === "account"}
            size={23}
            color={active === "account" ? monoFg : monoMuted}
          />
          {pendingOrders > 0 ? (
            <View
              style={[
                styles.orderDot,
                { backgroundColor: colors.primary, borderColor: colors.terasCanvas },
              ]}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 54,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 4,
  },
  item: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 2.5,
  },
  label: {
    fontSize: 10.5,
    paddingHorizontal: 2,
    textAlign: "center",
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
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
  },
  pressedSlot: {
    transform: [{ scale: 0.92 }],
  },
  terasDock: {
    minHeight: 52,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 4,
  },
  terasSlot: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  composePill: {
    width: 48,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  orderDot: {
    position: "absolute",
    top: -2,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
  },
});
