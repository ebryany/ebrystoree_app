import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Plus, Search } from "lucide-react-native";
import { FONTS, RADIUS, TYPOGRAPHY } from "../../theme/tokens";
import { hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import {
  DockChatIcon,
  DockHomeIcon,
  DockProfileIcon,
} from "../../components/BrandMarks";

/**
 * Porting 1:1 dari `ThreadsMobileDock` (`src/components/threads/threads-nav-rail.tsx` lines 546-671):
 * - 5 slot ikon monokrom tanpa label teks (`height: 52px` + safe area bottom)
 * - Slot: [Home Teras] | [Search] | [Center + Compose Pill] | [Chat + badge] | [Profile + dot]
 * - Tanpa garis indikator atas dan tanpa FAB mengambang di kanan bawah.
 */
function ThreadsMobileDock({
  activeRouteName,
}: {
  activeRouteName: string;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const userId = useSessionStore((s) => s.userId);
  const unreadChats = useSessionStore((s) => s.bootstrap?.badges.unreadBuyerChats ?? 0);
  const pendingOrders = useSessionStore((s) => s.bootstrap?.badges.pendingBuyerOrders ?? 0);

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;

  const isTeras = activeRouteName === "teras";
  const isChat = activeRouteName === "chat";
  const isProfile = activeRouteName === "account" || activeRouteName === "orders";

  return (
    <View
      style={[
        styles.dock,
        {
          backgroundColor: colors.terasCanvas,
          borderTopColor: monoBorder,
          paddingBottom: Math.max(insets.bottom, 4),
        },
      ]}
    >
      {/* 1. Home Teras (`/dashboard`) */}
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Teras"
        accessibilityState={{ selected: isTeras }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/teras");
        }}
        style={({ pressed }) => [styles.slot, pressed && styles.pressedSlot]}
      >
        <DockHomeIcon active={isTeras} size={23} color={isTeras ? monoFg : monoMuted} />
      </Pressable>

      {/* 2. OmniSearch */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cari produk, jasa, toko, atau utas"
        onPress={() => {
          hapticTick();
          router.push("/modals/omni-search");
        }}
        style={({ pressed }) => [styles.slot, pressed && styles.pressedSlot]}
      >
        <Search size={22} color={monoMuted} strokeWidth={1.95} />
      </Pressable>

      {/* 3. Tombol Tengah `+` Compose Utas (`48x38` rounded-xl) */}
      <View style={styles.slot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buat utas baru"
          onPress={() => {
            hapticTick();
            router.push(userId ? "/modals/compose-thread" : "/(auth)/login");
          }}
          style={({ pressed }) => [
            styles.composePill,
            {
              backgroundColor: colors.terasComposeBg,
              opacity: pressed ? 0.75 : 1,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            },
          ]}
        >
          <Plus size={21} color={monoFg} strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* 4. Chat (`/dashboard/chat`) */}
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Chat toko"
        accessibilityState={{ selected: isChat }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/chat");
        }}
        style={({ pressed }) => [styles.slot, pressed && styles.pressedSlot]}
      >
        <View>
          <DockChatIcon active={isChat} size={23} color={isChat ? monoFg : monoMuted} />
          {unreadChats > 0 ? (
            <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
              <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.destructiveForeground }]}>
                {unreadChats > 9 ? "9+" : unreadChats}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>

      {/* 5. Profil (`/dashboard/profil`) */}
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel="Profil"
        accessibilityState={{ selected: isProfile }}
        onPress={() => {
          hapticTick();
          router.navigate("/(buyer)/account");
        }}
        style={({ pressed }) => [styles.slot, pressed && styles.pressedSlot]}
      >
        <View>
          <DockProfileIcon active={isProfile} size={23} color={isProfile ? monoFg : monoMuted} />
          {pendingOrders > 0 ? (
            <View
              style={[
                styles.orderDot,
                {
                  backgroundColor: colors.primary,
                  borderColor: colors.terasCanvas,
                },
              ]}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

export default function BuyerTabLayout() {
  return (
    <Tabs
      initialRouteName="teras"
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: true,
      }}
      tabBar={({ state }) => {
        const current = state.routes[state.index]?.name ?? "teras";
        return <ThreadsMobileDock activeRouteName={current} />;
      }}
    >
      <Tabs.Screen name="index" options={{ href: null }} />
      <Tabs.Screen name="teras" options={{ title: "Teras" }} />
      <Tabs.Screen name="chat" options={{ title: "Chat" }} />
      <Tabs.Screen name="account" options={{ title: "Profil" }} />
      <Tabs.Screen name="orders" options={{ href: null, title: "Pesanan" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dock: {
    minHeight: 52,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 4,
  },
  slot: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  composePill: {
    width: 48,
    height: 38,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -8,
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
