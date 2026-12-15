import React, { useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Bell,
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
  DockHomeIcon,
  DockProfileIcon,
  TerasMark,
} from "./BrandMarks";

export type PublicNavKey = "home" | "products" | "services" | "cart" | "teras" | "none";

/**
 * Full-Width Clean Frosted Bottom Navbar ala GoPay / iOS modern (selaras 1:1 dengan `PpobBottomNav`):
 * - Menempel penuh dari tepi kiri ke kanan bawah layar (tanpa kapsul mengambang & tanpa lingkaran menonjol)
 * - 5 tab sejajar presisi: `Beranda | Produk | Teras (atau Masuk) | Jasa | Troli`
 * - Garis indikator aktif tipis Ink-Teal (`#0E7C71` / `#2DD4BF`) di tepi atas tab aktif.
 */
export function PublicBottomNav({ active = "none" }: { active?: PublicNavKey }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useSessionStore((s) => s.userId);
  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );

  const accent = isDark ? "#2DD4BF" : "#0E7C71";
  const inactiveColor = isDark ? "#94A3B8" : "#64748B";
  const bottomPad = Math.max(insets.bottom, 6);

  const barGlassStyle = useMemo<ViewStyle>(() => {
    const isWeb = Platform.OS === "web";
    return {
      backgroundColor: isDark
        ? isWeb
          ? "rgba(16, 20, 27, 0.88)"
          : "#11141B"
        : isWeb
          ? "rgba(255, 255, 255, 0.92)"
          : "rgba(255, 255, 255, 0.98)",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(15, 23, 42, 0.08)",
      shadowColor: "#0F172A",
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: isDark ? 0.24 : 0.04,
      shadowRadius: 12,
      elevation: 8,
      ...(isWeb
        ? ({
            backdropFilter: "blur(24px) saturate(180%)",
            WebkitBackdropFilter: "blur(24px) saturate(180%)",
            boxShadow: isDark
              ? "0 -4px 20px rgba(0, 0, 0, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.06)"
              : "0 -4px 18px rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.95)",
          } as unknown as ViewStyle)
        : {}),
    };
  }, [isDark]);

  function go(key: PublicNavKey, href: string) {
    if (active === key) return;
    hapticTick();
    router.navigate(href as never);
  }

  return (
    <View style={[styles.barOuter, barGlassStyle, { paddingBottom: bottomPad }]}>
      <View style={styles.barRow}>
        <PublicDockSlot
          label="Beranda"
          active={active === "home"}
          accent={accent}
          inactiveColor={inactiveColor}
          icon={(c, a) => <Store size={20} color={c} strokeWidth={a ? 2.25 : 1.8} />}
          onPress={() => go("home", "/(buyer)/teras?tab=marketplace")}
        />

        <PublicDockSlot
          label="Produk"
          active={active === "products"}
          accent={accent}
          inactiveColor={inactiveColor}
          icon={(c, a) => <Package size={20} color={c} strokeWidth={a ? 2.25 : 1.8} />}
          onPress={() => go("products", "/catalog?tab=products")}
        />

        <PublicDockSlot
          label={userId ? "Teras" : "Masuk"}
          active={active === "teras"}
          accent={accent}
          inactiveColor={inactiveColor}
          icon={(c, a) =>
            userId ? (
              <TerasMark size={19.5} color={c} />
            ) : (
              <UserRound size={20} color={c} strokeWidth={a ? 2.25 : 1.85} />
            )
          }
          onPress={() => go("teras", userId ? "/(buyer)/teras" : "/(auth)/login")}
        />

        <PublicDockSlot
          label="Jasa"
          active={active === "services"}
          accent={accent}
          inactiveColor={inactiveColor}
          icon={(c, a) => <Briefcase size={20} color={c} strokeWidth={a ? 2.25 : 1.8} />}
          onPress={() => go("services", "/catalog?tab=services")}
        />

        <PublicDockSlot
          label="Troli"
          active={active === "cart"}
          accent={accent}
          inactiveColor={inactiveColor}
          badge={cartCount}
          badgeBg={colors.primary}
          badgeFg={colors.primaryForeground}
          icon={(c, a) => <ShoppingBag size={20} color={c} strokeWidth={a ? 2.25 : 1.8} />}
          onPress={() => go("cart", "/cart")}
        />
      </View>
    </View>
  );
}

function PublicDockSlot({
  label,
  active,
  accent,
  inactiveColor,
  badge = 0,
  badgeBg = "#111418",
  badgeFg = "#FFFFFF",
  icon,
  onPress,
}: {
  label: string;
  active: boolean;
  accent: string;
  inactiveColor: string;
  badge?: number;
  badgeBg?: string;
  badgeFg?: string;
  icon: (color: string, active: boolean) => React.ReactNode;
  onPress: () => void;
}) {
  const fg = active ? accent : inactiveColor;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.dockSlot, pressed && styles.pressedSlot]}
    >
      {active ? <View style={[styles.activeBar, { backgroundColor: accent }]} /> : null}
      <View style={styles.dockIconWrap}>
        {icon(fg, active)}
        {badge > 0 ? (
          <View style={[styles.badge, { backgroundColor: badgeBg }]}>
            <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: badgeFg }]}>
              {badge > 9 ? "9+" : badge}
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
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * `ThreadsMobileDock` standalone (dipertahankan untuk kompatibilitas layar stack legacy jika dipanggil).
 */
export function ThreadsMobileDockStandalone({
  active = "account",
}: {
  active?: "teras" | "explore" | "alerts" | "chat" | "account" | "none";
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useSessionStore((s) => s.userId);
  const unreadNotifs = useSessionStore((s) => s.bootstrap?.badges.unreadNotifications ?? 0);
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
          paddingBottom: Math.max(insets.bottom, 6),
        },
      ]}
    >
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Beranda Teras"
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
        accessibilityRole="tab"
        accessibilityLabel="Jelajah"
        accessibilityState={{ selected: active === "explore" }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/explore" as never);
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <Search
          size={22}
          color={active === "explore" ? monoFg : monoMuted}
          strokeWidth={active === "explore" ? 2.4 : 1.9}
        />
      </Pressable>

      <View style={styles.terasSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buat kiriman atau Story"
          hitSlop={4}
          onPress={() => {
            hapticTick();
            router.push(userId ? "/modals/compose-thread" : "/(auth)/login");
          }}
          style={({ pressed }) => [
            styles.composePill,
            { backgroundColor: colors.primary },
            pressed && styles.pressedSlot,
          ]}
        >
          <Plus size={22} color={colors.primaryForeground} strokeWidth={2.5} />
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Notifikasi"
        accessibilityState={{ selected: active === "alerts" }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/alerts" as never);
        }}
        style={({ pressed }) => [styles.terasSlot, pressed && styles.pressedSlot]}
      >
        <View>
          <Bell
            size={22}
            color={active === "alerts" ? monoFg : monoMuted}
            strokeWidth={active === "alerts" ? 2.4 : 1.9}
            fill={active === "alerts" ? monoFg : "none"}
          />
          {unreadNotifs > 0 ? (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Text
                style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}
              >
                {unreadNotifs > 9 ? "9+" : unreadNotifs}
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
  barOuter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
  },
  barRow: {
    height: 58,
    flexDirection: "row",
    alignItems: "stretch",
    paddingHorizontal: 4,
  },
  dockSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingTop: 4,
    position: "relative",
  },
  activeBar: {
    position: "absolute",
    top: 0,
    width: 24,
    height: 2.5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  dockIconWrap: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  pressedSlot: {
    opacity: 0.62,
  },
  label: {
    fontSize: 10.5,
    letterSpacing: -0.1,
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
  },
  terasDock: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    paddingHorizontal: 4,
  },
  terasSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 46,
  },
  composePill: {
    width: 46,
    height: 36,
    borderRadius: RADIUS.card,
    alignItems: "center",
    justifyContent: "center",
  },
  orderDot: {
    position: "absolute",
    top: -1,
    right: -3,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
});
