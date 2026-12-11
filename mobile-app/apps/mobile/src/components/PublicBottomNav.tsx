import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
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
import { iosGlassStyle } from "../theme/glass";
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
 * Floating iOS Glassmorphism Bottom Navbar khusus halaman Toko Publik (`/store/[slug]`) & Katalog (`/catalog`),
 * bergaya Shopee / ShopeePay modern dengan tombol tengah menonjol monokrom Obsidian/Putih:
 * `Beranda | Produk | [T Teras / Masuk] | Jasa | Troli`.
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
  const dockGlass = useMemo(() => iosGlassStyle(isDark, "dock"), [isDark]);
  const bottomOffset = Math.max(insets.bottom, 10);

  function go(key: PublicNavKey, href: string) {
    if (active === key) return;
    hapticTick();
    router.navigate(href as never);
  }

  return (
    <View pointerEvents="box-none" style={[styles.dockOuter, { bottom: bottomOffset }]}>
      <View style={[styles.dockBar, dockGlass]}>
        <PublicDockSlot
          label="Beranda"
          active={active === "home"}
          icon={(c, a) => <Store size={20} color={c} strokeWidth={a ? 2.35 : 1.85} />}
          onPress={() => go("home", "/(buyer)/teras?tab=marketplace")}
        />

        <PublicDockSlot
          label="Produk"
          active={active === "products"}
          icon={(c, a) => <Package size={20} color={c} strokeWidth={a ? 2.35 : 1.85} />}
          onPress={() => go("products", "/catalog?tab=products")}
        />

        {/* Tombol Tengah Menonjol ala ShopeePay -> Kembali cepat ke Teras / Masuk */}
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel={userId ? "Buka Teras Sosial" : "Masuk akun"}
          accessibilityState={{ selected: active === "teras" }}
          onPress={() => go("teras", userId ? "/(buyer)/teras" : "/(auth)/login")}
          style={({ pressed }) => [
            styles.centerSlot,
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
        >
          <View
            style={[
              styles.centerOrb,
              {
                backgroundColor: colors.primary,
                borderColor: isDark ? "rgba(255,255,255,0.22)" : "#FFFFFF",
              },
            ]}
          >
            {userId ? (
              <TerasMark size={21} color={colors.primaryForeground} />
            ) : (
              <UserRound size={20} color={colors.primaryForeground} strokeWidth={2.2} />
            )}
          </View>
          <Text style={[styles.centerLabel, { color: colors.foreground }]} numberOfLines={1}>
            {userId ? "Teras" : "Masuk"}
          </Text>
        </Pressable>

        <PublicDockSlot
          label="Jasa"
          active={active === "services"}
          icon={(c, a) => <Briefcase size={20} color={c} strokeWidth={a ? 2.35 : 1.85} />}
          onPress={() => go("services", "/catalog?tab=services")}
        />

        <PublicDockSlot
          label="Troli"
          active={active === "cart"}
          badge={cartCount}
          icon={(c, a) => <ShoppingBag size={20} color={c} strokeWidth={a ? 2.35 : 1.85} />}
          onPress={() => go("cart", "/cart")}
        />
      </View>
    </View>
  );
}

function PublicDockSlot({
  label,
  active,
  badge = 0,
  icon,
  onPress,
}: {
  label: string;
  active: boolean;
  badge?: number;
  icon: (color: string, active: boolean) => React.ReactNode;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const fg = active ? colors.foreground : colors.mutedForeground;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.dockSlot, pressed && styles.pressedSlot]}
    >
      <View style={styles.dockIconWrap}>
        {icon(fg, active)}
        {badge > 0 ? (
          <View style={[styles.badge, { backgroundColor: colors.primary }]}>
            <Text
              style={[
                styles.badgeText,
                TYPOGRAPHY.tabular,
                { color: colors.primaryForeground },
              ]}
            >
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
      {active ? <View style={[styles.activeDot, { backgroundColor: colors.foreground }]} /> : null}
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
  dockOuter: {
    position: "absolute",
    left: 12,
    right: 12,
    zIndex: 30,
  },
  dockBar: {
    height: 62,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
  },
  dockSlot: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    position: "relative",
  },
  dockIconWrap: {
    width: 28,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  centerSlot: {
    width: 68,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 6,
    gap: 2,
  },
  centerOrb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginTop: -22,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 8,
  },
  centerLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  label: {
    fontSize: 10.5,
    paddingHorizontal: 2,
    textAlign: "center",
  },
  activeDot: {
    position: "absolute",
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -7,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3.5,
  },
  badgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
  },
  pressedSlot: {
    transform: [{ scale: 0.94 }],
    opacity: 0.78,
  },
  terasDock: {
    minHeight: 58,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 6,
  },
  terasSlot: {
    flex: 1,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  composePill: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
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
