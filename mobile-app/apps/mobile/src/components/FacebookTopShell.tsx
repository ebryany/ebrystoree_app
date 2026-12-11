import React, { useMemo, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import {
  BadgeCheck,
  Bell,
  Bookmark,
  Briefcase,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  HelpCircle,
  Home,
  LogOut,
  MessageCircle,
  Moon,
  Package,
  Plus,
  ReceiptText,
  Search,
  Settings,
  ShoppingBag,
  Smartphone,
  Store,
  Sun,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";

import { supabase } from "../services/supabase";
import { revokeDevicePushToken } from "../services/push";
import { clearQueryDiskCache } from "../services/queryCache";
import { hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { SocialMenuIcon, TerasMark, TerasReelsIcon } from "./BrandMarks";
import { SideDrawer } from "./SideDrawer";
import { openTopupSheet } from "./TopupBottomSheet";
import { appAlert } from "./FeedbackHost";

export type FacebookTabKey =
  | "feed"
  | "reels"
  | "friends"
  | "marketplace"
  | "notifications"
  | "profile";

export const FACEBOOK_TABS: Array<{ key: FacebookTabKey; label: string }> = [
  { key: "feed", label: "Kabar" },
  { key: "reels", label: "Reels" },
  { key: "friends", label: "Kreator" },
  { key: "marketplace", label: "Marketplace" },
  { key: "notifications", label: "Notifikasi" },
  { key: "profile", label: "Profil" },
];

/**
 * Shell Navigasi Atas modern monokrom + iOS Glassmorphism Left Menu Drawer:
 * - Baris 1 (50px): `[Menu modern 2-garis]` + `T Teras` (kiri) | `[+] [Cari] [Chat]` (kanan)
 * - Baris 2 (46px): 6 Ikon Tab Swipeable (`Kabar | Reels | Kreator | Marketplace | Notifikasi | Profil`)
 *   dengan ikon Reels squircle modern dan indikator aktif monokrom Obsidian/Putih.
 * - Left Slide-Over Drawer: permukaan iOS frosted glass dengan kartu profil, bento pintasan 2 kolom,
 *   akordeon pengaturan/bantuan rapi, serta pemilih tema kaca.
 */
export function FacebookTopShell({
  activeIndex = 0,
  progress,
  onSelectTab,
  onBrandPress,
  hideTabs = false,
}: {
  activeIndex?: number;
  progress?: Animated.Value;
  onSelectTab?: (idx: number) => void;
  onBrandPress?: () => void;
  hideTabs?: boolean;
}) {
  const { colors, isDark, preference, setPreference } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tabBarW, setTabBarW] = useState(0);
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [helpExpanded, setHelpExpanded] = useState(false);

  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);

  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );

  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const unreadNotifs = bootstrap?.badges.unreadNotifications ?? 0;
  const unreadChats = bootstrap?.badges.unreadBuyerChats ?? 0;
  const pendingOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;
  const entitlements = bootstrap?.summary?.entitlements ?? 0;
  const hasActiveStore = bootstrap?.store?.status === "active";
  const storeName = bootstrap?.store?.name ?? null;
  const isVerified = Boolean(
    (bootstrap?.social?.verificationTier && bootstrap.social.verificationTier !== "none") ||
      hasActiveStore,
  );

  const slotW = !hideTabs && tabBarW > 0 ? tabBarW / FACEBOOK_TABS.length : 0;
  const indicatorW = slotW > 0 ? Math.max(24, Math.min(38, slotW * 0.56)) : 0;
  const indicatorTranslateX = useMemo(() => {
    if (slotW <= 0 || !progress) return 0;
    const pad = (slotW - indicatorW) / 2;
    return progress.interpolate({
      inputRange: FACEBOOK_TABS.map((_, i) => i),
      outputRange: FACEBOOK_TABS.map((_, i) => i * slotW + pad),
      extrapolate: "clamp",
    });
  }, [indicatorW, progress, slotW]);

  function selectOrNavigateTab(idx: number) {
    if (onSelectTab) {
      onSelectTab(idx);
      return;
    }
    const key = FACEBOOK_TABS[idx]?.key ?? "feed";
    if (key === "feed") router.navigate("/(buyer)/teras" as never);
    else router.navigate(`/(buyer)/teras?tab=${key}` as never);
  }

  const iconCircleBg = isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7";
  const glassCard = useMemo(() => iosGlassStyle(isDark, "card"), [isDark]);
  const glassHeader = useMemo(() => iosGlassStyle(isDark, "surface"), [isDark]);

  function go(href: string) {
    setDrawerOpen(false);
    router.push(href as never);
  }

  function handleLogout() {
    appAlert("Keluar dari akun?", "Sesi login Anda pada perangkat ini akan dibersihkan.", [
      { text: "Batal", style: "cancel" },
      {
        text: "Keluar",
        style: "destructive",
        onPress: async () => {
          setDrawerOpen(false);
          await revokeDevicePushToken();
          await clearQueryDiskCache();
          await supabase.auth.signOut();
          clearSession();
          router.replace("/(auth)/welcome" as never);
        },
      },
    ]);
  }

  return (
    <>
      <View
        style={[
          styles.shellWrap,
          glassHeader,
          { borderBottomColor: colors.border },
        ]}
      >
        {/* Baris 1: `[Menu 2-garis modern] T Teras` (Kiri) + `[+] [Cari] [Chat]` (Kanan) */}
        <View style={styles.brandRow}>
          <View style={styles.brandLeft}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buka menu utama"
              hitSlop={6}
              onPress={() => {
                hapticTick();
                setDrawerOpen(true);
              }}
              style={({ pressed }) => [
                styles.menuTrigger,
                { backgroundColor: pressed ? iconCircleBg : "transparent" },
              ]}
            >
              <SocialMenuIcon size={21} color={colors.foreground} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali ke beranda Teras"
              onPress={() => {
                hapticTick();
                selectOrNavigateTab(0);
                onBrandPress?.();
              }}
              style={styles.wordmarkBtn}
            >
              <TerasMark size={21} color={colors.foreground} />
              <Text style={[styles.wordmarkText, { color: colors.foreground }]}>Teras</Text>
            </Pressable>
          </View>

          <View style={styles.brandActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buat kiriman atau Story"
              hitSlop={4}
              onPress={() => {
                hapticTick();
                router.push((userId ? "/modals/compose-thread" : "/(auth)/login") as never);
              }}
              style={({ pressed }) => [
                styles.iconCircle,
                { backgroundColor: iconCircleBg, opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Plus size={18.5} color={colors.foreground} strokeWidth={2.4} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cari di Teras dan Marketplace"
              hitSlop={4}
              onPress={() => {
                hapticTick();
                router.push("/modals/omni-search" as never);
              }}
              style={({ pressed }) => [
                styles.iconCircle,
                { backgroundColor: iconCircleBg, opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Search size={17.5} color={colors.foreground} strokeWidth={2.2} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pesan dan Chat Toko"
              hitSlop={4}
              onPress={() => {
                hapticTick();
                router.push((userId ? "/(buyer)/chat" : "/(auth)/login") as never);
              }}
              style={({ pressed }) => [
                styles.iconCircle,
                { backgroundColor: iconCircleBg, opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <MessageCircle size={17.5} color={colors.foreground} strokeWidth={2.15} />
              {userId && unreadChats > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                  <Text style={[styles.badgeText, TYPOGRAPHY.tabular]}>
                    {unreadChats > 9 ? "9+" : unreadChats}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>

        {/* Baris 2: 6 Ikon Tab Swipeable monokrom bersih (hanya pada layar utama Teras) */}
        {!hideTabs ? (
        <View
          accessibilityRole="tablist"
          style={styles.tabRow}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== tabBarW) setTabBarW(w);
          }}
        >
          {FACEBOOK_TABS.map((t, idx) => {
            const active = activeIndex === idx;
            const iconColor = active ? colors.foreground : colors.mutedForeground;
            const badgeVal =
              t.key === "notifications"
                ? unreadNotifs
                : t.key === "marketplace"
                  ? cartCount
                  : 0;

            return (
              <Pressable
                key={t.key}
                accessibilityRole="tab"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticTick();
                  selectOrNavigateTab(idx);
                }}
                style={({ pressed }) => [styles.tabSlot, pressed && { opacity: 0.68 }]}
              >
                <View style={styles.tabIconHost}>
                  {t.key === "feed" ? (
                    <Home
                      size={21.5}
                      color={iconColor}
                      strokeWidth={active ? 2.45 : 1.85}
                    />
                  ) : t.key === "reels" ? (
                    <TerasReelsIcon size={21.5} color={iconColor} active={active} />
                  ) : t.key === "friends" ? (
                    <Users
                      size={21.5}
                      color={iconColor}
                      strokeWidth={active ? 2.45 : 1.85}
                    />
                  ) : t.key === "marketplace" ? (
                    <Store
                      size={21.5}
                      color={iconColor}
                      strokeWidth={active ? 2.45 : 1.85}
                    />
                  ) : t.key === "notifications" ? (
                    <Bell
                      size={21.5}
                      color={iconColor}
                      strokeWidth={active ? 2.45 : 1.85}
                      fill={active ? iconColor : "none"}
                    />
                  ) : bootstrap?.user.avatarUrl ? (
                    <View
                      style={[
                        styles.tabAvatarRing,
                        {
                          borderColor: active ? colors.foreground : colors.borderStrong,
                        },
                      ]}
                    >
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    </View>
                  ) : (
                    <UserRound
                      size={21.5}
                      color={iconColor}
                      strokeWidth={active ? 2.45 : 1.85}
                    />
                  )}

                  {badgeVal > 0 ? (
                    <View style={[styles.tabBadge, { backgroundColor: colors.destructive }]}>
                      <Text style={[styles.badgeText, TYPOGRAPHY.tabular]}>
                        {badgeVal > 9 ? "9+" : badgeVal}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            );
          })}

          {slotW > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.activeIndicator,
                {
                  width: indicatorW,
                  backgroundColor: colors.foreground,
                  transform: [{ translateX: indicatorTranslateX as any }],
                },
              ]}
            />
          ) : null}
        </View>
        ) : null}
      </View>

      {/* Modern iOS Glassmorphism Left Slide-Over Menu Drawer */}
      <SideDrawer visible={drawerOpen} onClose={() => setDrawerOpen(false)} side="left" glass>
        <View style={styles.drawerRoot}>
          {/* Header Drawer */}
          <View style={styles.drawerTopRow}>
            <View style={styles.drawerBrandLockup}>
              <View style={[styles.drawerLogoTile, { backgroundColor: colors.primary }]}>
                <TerasMark size={15} color={colors.primaryForeground} />
              </View>
              <View>
                <Text style={[styles.drawerTitle, { color: colors.foreground }]}>Menu</Text>
                <Text style={[styles.drawerSubtitle, { color: colors.mutedForeground }]}>
                  Teras & Ebrystore
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tutup menu"
              hitSlop={8}
              onPress={() => setDrawerOpen(false)}
              style={({ pressed }) => [
                styles.drawerClose,
                glassCard,
                pressed && { opacity: 0.7 },
              ]}
            >
              <X size={16.5} color={colors.foreground} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.drawerScroll}
            showsVerticalScrollIndicator={false}
          >
            {/* Kartu Profil iOS Glass + Switcher Saldo & Toko */}
            <View style={[styles.drawerProfileCard, glassCard]}>
              <Pressable
                onPress={() => {
                  setDrawerOpen(false);
                  if (userId) selectOrNavigateTab(5);
                  else router.push("/(auth)/login");
                }}
                style={({ pressed }) => [
                  styles.drawerProfileRow,
                  pressed && { opacity: 0.78 },
                ]}
              >
                <View
                  style={[
                    styles.drawerAvatar,
                    { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                  ]}
                >
                  {bootstrap?.user.avatarUrl ? (
                    <Image
                      source={{ uri: bootstrap.user.avatarUrl }}
                      style={styles.fillImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                      {(bootstrap?.user.fullName?.[0] ?? "T").toUpperCase()}
                    </Text>
                  )}
                </View>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Text
                      style={[styles.drawerProfileName, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {userId ? (bootstrap?.user.fullName ?? "Pengguna Teras") : "Masuk ke Teras"}
                    </Text>
                    {isVerified ? <BadgeCheck size={14} color={colors.foreground} /> : null}
                  </View>
                  <Text
                    style={[styles.drawerProfileSub, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    {userId
                      ? `@${bootstrap?.user.handle ?? bootstrap?.user.email?.split("@")[0] ?? "pengguna"}`
                      : "Masuk atau buat akun baru"}
                  </Text>
                </View>

                <ChevronRight size={16} color={colors.mutedForeground} />
              </Pressable>

              {userId ? (
                <View style={styles.drawerProfilePills}>
                  <Pressable
                    onPress={() => go("/wallet")}
                    style={({ pressed }) => [
                      styles.drawerMiniPill,
                      {
                        backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7",
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Wallet size={13.5} color={colors.foreground} />
                    <Text
                      style={[
                        styles.drawerMiniPillText,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {formatIDR(balance)}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => go(hasActiveStore ? "/(seller)" : "/onboarding-store")}
                    style={({ pressed }) => [
                      styles.drawerMiniPill,
                      {
                        backgroundColor: colors.primary,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Store size={13.5} color={colors.primaryForeground} />
                    <Text
                      style={[
                        styles.drawerMiniPillText,
                        { color: colors.primaryForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {hasActiveStore ? (storeName ?? "Mode Seller") : "Buka Toko"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            {/* Label Seksi */}
            <Text style={[styles.sectionKicker, { color: colors.mutedForeground }]}>PINTASAN</Text>

            {/* Bento Grid 2-Kolom Frosted Glass Monokrom */}
            <View style={styles.shortcutGrid}>
              <DrawerTile
                glassStyle={glassCard}
                icon={<Home size={18} color={colors.foreground} strokeWidth={2} />}
                label="Kabar"
                sub="Beranda sosial"
                onPress={() => {
                  setDrawerOpen(false);
                  selectOrNavigateTab(0);
                }}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<Store size={18} color={colors.foreground} strokeWidth={2} />}
                label="Marketplace"
                sub="Produk & jasa"
                badge={cartCount}
                onPress={() => {
                  setDrawerOpen(false);
                  selectOrNavigateTab(3);
                }}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<Smartphone size={18} color={colors.foreground} strokeWidth={2} />}
                label="TerasPPOB"
                sub="Pulsa & tagihan"
                onPress={() => go("/terasppob")}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<Wallet size={18} color={colors.foreground} strokeWidth={2} />}
                label="Dompet"
                sub={userId ? formatIDR(balance) : "Isi saldo"}
                onPress={() => (userId ? go("/wallet") : openTopupSheet())}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<ReceiptText size={18} color={colors.foreground} strokeWidth={2} />}
                label="Pesanan"
                sub="Riwayat transaksi"
                badge={pendingOrders}
                onPress={() => go("/(buyer)/orders")}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<Download size={18} color={colors.foreground} strokeWidth={2} />}
                label="Pustaka"
                sub="Produk dibeli"
                badge={entitlements}
                onPress={() => go("/(buyer)/orders?tab=entitlements")}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<ShoppingBag size={18} color={colors.foreground} strokeWidth={2} />}
                label="Keranjang"
                sub="Siap checkout"
                badge={cartCount}
                onPress={() => go("/cart")}
              />
              <DrawerTile
                glassStyle={glassCard}
                icon={<Bookmark size={18} color={colors.foreground} strokeWidth={2} />}
                label="Tersimpan"
                sub="Utas favorit"
                onPress={() => {
                  setDrawerOpen(false);
                  if (userId) go("/(buyer)/account?tab=bookmarks");
                  else router.push("/(auth)/login");
                }}
              />
            </View>

            <Text style={[styles.sectionKicker, { color: colors.mutedForeground }]}>LAINNYA</Text>

            {/* Akordeon Pengaturan & Privasi iOS Inset Glass */}
            <View style={[styles.accordionCard, glassCard]}>
              <Pressable
                onPress={() => {
                  hapticTick();
                  setSettingsExpanded((v) => !v);
                }}
                style={styles.accordionHead}
              >
                <View
                  style={[
                    styles.accordionIconCircle,
                    { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
                  ]}
                >
                  <Settings size={16} color={colors.foreground} strokeWidth={2} />
                </View>
                <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                  Pengaturan & privasi
                </Text>
                {settingsExpanded ? (
                  <ChevronUp size={17} color={colors.mutedForeground} />
                ) : (
                  <ChevronDown size={17} color={colors.mutedForeground} />
                )}
              </Pressable>

              {settingsExpanded ? (
                <View style={[styles.accordionBody, { borderTopColor: colors.border }]}>
                  <DrawerRow
                    icon={<UserRound size={16} color={colors.mutedForeground} />}
                    label="Pengaturan Akun & Profil"
                    onPress={() => go("/settings")}
                  />
                  <DrawerRow
                    icon={<Package size={16} color={colors.mutedForeground} />}
                    label="Katalog Produk Digital"
                    onPress={() => go("/catalog?tab=products")}
                  />
                  <DrawerRow
                    icon={<Briefcase size={16} color={colors.mutedForeground} />}
                    label="Katalog Jasa Ber-Escrow"
                    onPress={() => go("/catalog?tab=services")}
                  />
                </View>
              ) : null}
            </View>

            {/* Akordeon Bantuan & Dukungan iOS Inset Glass */}
            <View style={[styles.accordionCard, glassCard]}>
              <Pressable
                onPress={() => {
                  hapticTick();
                  setHelpExpanded((v) => !v);
                }}
                style={styles.accordionHead}
              >
                <View
                  style={[
                    styles.accordionIconCircle,
                    { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
                  ]}
                >
                  <HelpCircle size={16} color={colors.foreground} strokeWidth={2} />
                </View>
                <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                  Bantuan & dukungan
                </Text>
                {helpExpanded ? (
                  <ChevronUp size={17} color={colors.mutedForeground} />
                ) : (
                  <ChevronDown size={17} color={colors.mutedForeground} />
                )}
              </Pressable>

              {helpExpanded ? (
                <View style={[styles.accordionBody, { borderTopColor: colors.border }]}>
                  <DrawerRow
                    icon={<HelpCircle size={16} color={colors.mutedForeground} />}
                    label="Pusat Bantuan & Kebijakan"
                    onPress={() => go("/help")}
                  />
                  <DrawerRow
                    icon={<MessageCircle size={16} color={colors.mutedForeground} />}
                    label="Permintaan PO Custom"
                    onPress={() => go("/po")}
                  />
                </View>
              ) : null}
            </View>
          </ScrollView>

          {/* Footer Drawer Kaca: Segmented Theme + Tombol Keluar */}
          <View
            style={[
              styles.drawerFoot,
              {
                borderTopColor: colors.border,
                backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.6)",
              },
            ]}
          >
            <View
              style={[
                styles.themeTrack,
                {
                  backgroundColor: isDark ? "rgba(255,255,255,0.07)" : "rgba(17,20,24,0.06)",
                },
              ]}
            >
              {(
                [
                  { key: "light", label: "Terang", Icon: Sun },
                  { key: "dark", label: "Gelap", Icon: Moon },
                  { key: "system", label: "Auto", Icon: null },
                ] as const
              ).map(({ key, label, Icon }) => {
                const active = preference === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => {
                      hapticTick();
                      setPreference(key);
                    }}
                    style={[
                      styles.themeOpt,
                      active && { backgroundColor: colors.primary },
                    ]}
                  >
                    {Icon ? (
                      <Icon
                        size={12.5}
                        color={active ? colors.primaryForeground : colors.mutedForeground}
                      />
                    ) : null}
                    <Text
                      style={[
                        styles.themeOptText,
                        { color: active ? colors.primaryForeground : colors.mutedForeground },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {userId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Keluar akun"
                onPress={handleLogout}
                style={({ pressed }) => [
                  styles.logoutBtn,
                  {
                    backgroundColor: colors.destructiveSoft,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <LogOut size={16} color={colors.destructiveText} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </SideDrawer>
    </>
  );
}

/**
 * Navbar Atas Teras Sosial berdiri sendiri (`[ ☰ ] T Teras ... [ + ] [ 🔍 ] [ 💬 ]`
 * lengkap dengan Left Slide-Over iOS Glass Menu Drawer) untuk halaman Pesanan, Keranjang,
 * dan TerasPPOB agar navigasi tetap konsisten 100% di seluruh aplikasi.
 */
export function TerasTopNavbar({ onBrandPress }: { onBrandPress?: () => void }) {
  return <FacebookTopShell hideTabs onBrandPress={onBrandPress} />;
}

function DrawerTile({
  glassStyle,
  icon,
  label,
  sub,
  badge = 0,
  onPress,
}: {
  glassStyle: object;
  icon: React.ReactNode;
  label: string;
  sub?: string;
  badge?: number;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  return (
    <Pressable
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [
        styles.tile,
        glassStyle,
        pressed && { opacity: 0.78, transform: [{ scale: 0.98 }] },
      ]}
    >
      <View style={styles.tileHead}>
        <View
          style={[
            styles.tileIconOrb,
            { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7" },
          ]}
        >
          {icon}
        </View>
        {badge > 0 ? (
          <View style={[styles.tileBadge, { backgroundColor: colors.primary }]}>
            <Text
              style={[
                styles.tileBadgeText,
                TYPOGRAPHY.tabular,
                { color: colors.primaryForeground },
              ]}
            >
              {badge > 99 ? "99+" : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.tileLabel, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
      {sub ? (
        <Text
          style={[styles.tileSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
          numberOfLines={1}
        >
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

function DrawerRow({
  icon,
  label,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [
        styles.drawerRow,
        pressed && { opacity: 0.7 },
      ]}
    >
      {icon}
      <Text style={[styles.drawerRowLabel, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
      <ChevronRight size={14} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shellWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandRow: {
    height: 50,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  menuTrigger: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  wordmarkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  wordmarkText: {
    fontFamily: FONTS.displayBold,
    fontSize: 21.5,
    letterSpacing: -0.55,
  },
  brandActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    color: "#FFFFFF",
  },
  tabRow: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    position: "relative",
  },
  tabSlot: {
    flex: 1,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  tabIconHost: {
    width: 34,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabAvatarRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.8,
    overflow: "hidden",
  },
  tabBadge: {
    position: "absolute",
    top: -1,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  activeIndicator: {
    position: "absolute",
    bottom: 0,
    left: 0,
    height: 2.5,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  drawerRoot: {
    flex: 1,
  },
  drawerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
  },
  drawerBrandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  drawerLogoTile: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.35,
    lineHeight: 21,
  },
  drawerSubtitle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
  },
  drawerClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerScroll: {
    paddingHorizontal: 14,
    paddingBottom: 20,
    gap: 10,
  },
  drawerProfileCard: {
    borderRadius: 18,
    padding: 13,
    gap: 11,
  },
  drawerProfileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  drawerAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
  },
  drawerProfileName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
    flexShrink: 1,
  },
  drawerProfileSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: 1,
  },
  drawerProfilePills: {
    flexDirection: "row",
    gap: 8,
  },
  drawerMiniPill: {
    flex: 1,
    height: 34,
    borderRadius: RADIUS.full,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  drawerMiniPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  sectionKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
    paddingHorizontal: 4,
    marginTop: 4,
  },
  shortcutGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },
  tile: {
    width: "48.2%",
    borderRadius: 16,
    padding: 12,
    gap: 5,
  },
  tileHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  tileIconOrb: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tileBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  tileBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
  },
  tileLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  tileSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  accordionCard: {
    borderRadius: 16,
    overflow: "hidden",
  },
  accordionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  accordionIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  accordionTitle: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  accordionBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
  },
  drawerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  drawerRowLabel: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  drawerFoot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  themeTrack: {
    flex: 1,
    height: 36,
    borderRadius: RADIUS.full,
    padding: 3,
    flexDirection: "row",
  },
  themeOpt: {
    flex: 1,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  themeOptText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  logoutBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
