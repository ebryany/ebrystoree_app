import React, { useMemo, useState } from "react";
import {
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
  Download,
  HelpCircle,
  Home,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Moon,
  Package,
  Plus,
  ReceiptText,
  Send,
  Settings,
  ShoppingBag,
  Smartphone,
  Store,
  Sun,
  UserRound,
  Wallet,
  X,
  Zap,
} from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { supabase } from "../services/supabase";
import { revokeDevicePushToken } from "../services/push";
import { clearQueryDiskCache } from "../services/queryCache";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { SocialMenuIcon, TerasWordmark } from "./BrandMarks";
import { TerasUtilityStrip } from "./TerasUtilityStrip";
import { openTopupSheet } from "./TopupBottomSheet";
import { appAlert } from "./FeedbackHost";
import { SideDrawer } from "./SideDrawer";
import { hapticTick } from "../services/haptics";

function getIndonesianGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 11) return "Selamat Pagi";
  if (hr < 15) return "Selamat Siang";
  if (hr < 19) return "Selamat Sore";
  return "Selamat Malam";
}

/**
 * Header Teras:
 * - Mode `greetingMode` (Beranda): Sapaan personal Light Mode + tombol bulat Chat Toko & Menu + pintasan 1-ketuk Marketplace & TerasPPOB.
 * - Mode standar: bilah 52px bersih dengan wordmark Teras Sosial & Social Drawer slide kiri.
 */
export function TerasHeaderAndDrawer({
  scrolled = false,
  onBrandPress,
  showWalletAction = true,
  greetingMode = false,
}: {
  scrolled?: boolean;
  onBrandPress?: () => void;
  showWalletAction?: boolean;
  greetingMode?: boolean;
}) {
  const { colors, isDark, preference, setPreference } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);

  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;

  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const unreadNotif = bootstrap?.badges.unreadNotifications ?? 0;
  const unreadChats = bootstrap?.badges.unreadBuyerChats ?? 0;
  const pendingBuyerOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;
  const entitlements = bootstrap?.summary?.entitlements ?? 0;
  const followingCount = bootstrap?.social?.followingCount ?? 0;
  const followersCount = bootstrap?.social?.followersCount ?? 0;
  const firstName =
    bootstrap?.user.fullName?.trim().split(/\s+/)[0] ||
    bootstrap?.user.handle ||
    "Teras";
  const isVerified = Boolean(
    (bootstrap?.social?.verificationTier && bootstrap.social.verificationTier !== "none") ||
      bootstrap?.store?.status === "active",
  );
  const hasActiveStore = bootstrap?.store?.status === "active";
  const storeStatus = bootstrap?.store?.status ?? null;
  const storeMenuLabel =
    storeStatus === "active"
      ? "Kelola Toko"
      : storeStatus === "pending"
        ? "Toko: Menunggu verifikasi"
        : storeStatus === "rejected"
          ? "Perbaiki pengajuan toko"
          : storeStatus === "suspended"
            ? "Toko ditangguhkan"
            : "Buka Toko";

  function openDrawer() {
    hapticTick();
    setDrawerOpen(true);
  }

  function go(href: string) {
    setDrawerOpen(false);
    router.push(href as never);
  }

  function handleLogout() {
    appAlert("Keluar akun?", "Sesi login Anda pada perangkat ini akan dibersihkan.", [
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
          router.replace("/home" as never);
        },
      },
    ]);
  }

  return (
    <>
      {greetingMode ? (
        <View
          style={{
            backgroundColor: colors.terasCanvas,
            borderBottomWidth: scrolled ? StyleSheet.hairlineWidth : 0,
            borderBottomColor: monoBorder,
          }}
        >
          {/* Header Beranda 100% Murni Referensi Row 1 Screen 1: Sapaan (Kiri) + DM/Chat (Kanan) */}
          <View
            style={{
              height: 50,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 18,
              gap: 12,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali ke puncak beranda"
              onPress={onBrandPress}
              style={{ flex: 1 }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: FONTS.displayBold,
                  fontSize: 20,
                  letterSpacing: -0.4,
                  color: monoFg,
                }}
              >
                {userId ? `${getIndonesianGreeting()}, ${firstName}.` : `${getIndonesianGreeting()}.`}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={userId ? "Pesan langsung" : "Masuk untuk membuka pesan"}
              hitSlop={8}
              onPress={() => {
                hapticTick();
                router.navigate((userId ? "/(buyer)/chat" : "/(auth)/login") as never);
              }}
              style={({ pressed }) => ({
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Send size={20} color={colors.brandInk} strokeWidth={2} />
              {userId && unreadChats > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.brandInk, top: 3, right: 2 }]}>
                  <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: "#FFFFFF" }]}>
                    {unreadChats > 9 ? "9+" : unreadChats}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>
      ) : (
      /* Top Bar 52px Standar */
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.terasCanvas,
            borderBottomColor: scrolled ? monoBorder : "transparent",
          },
        ]}
      >
        <View style={styles.sideLeft}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka menu Teras Sosial"
            onPress={openDrawer}
            hitSlop={2}
            style={styles.slotBtn}
          >
            <SocialMenuIcon size={21} color={monoFg} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Teras Sosial"
          onPress={onBrandPress}
          disabled={!onBrandPress}
          style={styles.centerBrand}
        >
          <TerasWordmark color={monoFg} />
        </Pressable>

        <View style={styles.sideRight}>
          {userId ? (
            <>
              {showWalletAction ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Top up saldo"
                  onPress={openTopupSheet}
                  style={({ pressed }) => [
                    styles.miniWalletPill,
                    {
                      backgroundColor: surfaceBg,
                      borderColor: monoBorder,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Wallet size={13} color={monoFg} strokeWidth={2} />
                  <Plus size={11} color={monoFg} strokeWidth={2.6} />
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Notifikasi"
                onPress={() => router.push("/notifications")}
                style={styles.slotBtn}
              >
                <Bell size={20} color={monoFg} strokeWidth={1.9} />
                {unreadNotif > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                    <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.destructiveForeground }]}>
                      {unreadNotif > 9 ? "9+" : unreadNotif}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Masuk akun"
              hitSlop={6}
              onPress={() => router.push("/(auth)/login")}
              style={({ pressed }) => [
                styles.loginPill,
                {
                  backgroundColor: surfaceBg,
                  borderColor: monoBorder,
                  borderWidth: 1,
                  opacity: pressed ? 0.84 : 1,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[styles.loginPillText, { color: monoFg }]}
              >
                Masuk
              </Text>
            </Pressable>
          )}
        </View>
      </View>
      )}

      {/* Left-hand Teras Social Drawer: meluncur dari kiri, tutup dengan geser kiri */}
      <SideDrawer visible={drawerOpen} onClose={() => setDrawerOpen(false)} side="left">
        <View style={styles.drawerInner}>
            <ScrollView contentContainerStyle={styles.drawerScroll} showsVerticalScrollIndicator={false}>
              {/* Header Identitas Sosial */}
              <View style={styles.identitySection}>
                <View style={styles.identityTopRow}>
                  <Pressable
                    onPress={() => go(userId ? "/(buyer)/account" : "/(auth)/login")}
                    style={[styles.avatar, { backgroundColor: surfaceBg, borderColor: monoBorder }]}
                  >
                    {bootstrap?.user.avatarUrl ? (
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.avatarInit, { color: monoFg }]}>
                        {(bootstrap?.user.fullName?.[0] ?? "T").toUpperCase()}
                      </Text>
                    )}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tutup menu Teras"
                    hitSlop={6}
                    onPress={() => setDrawerOpen(false)}
                    style={[styles.closeBtn, { backgroundColor: surfaceBg }]}
                  >
                    <X size={17} color={monoFg} />
                  </Pressable>
                </View>

                {userId ? (
                  <>
                    <View style={{ gap: 2 }}>
                      <View style={styles.nameRow}>
                        <Text style={[styles.displayName, { color: monoFg }]} numberOfLines={1}>
                          {bootstrap?.user.fullName ?? "Pengguna"}
                        </Text>
                        {isVerified ? <BadgeCheck size={15} color={colors.info} /> : null}
                      </View>
                      <Text style={[styles.handle, { color: monoMuted }]} numberOfLines={1}>
                        @{bootstrap?.user.handle ?? bootstrap?.user.email?.split("@")[0] ?? "pengguna"}
                      </Text>
                    </View>

                    <View style={styles.followRow}>
                      <Text style={[styles.followStat, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                        <Text style={{ fontFamily: FONTS.bodyBold, color: monoFg }}>
                          {followingCount}
                        </Text>{" "}
                        Mengikuti
                      </Text>
                      <Text style={{ color: monoMuted }}>·</Text>
                      <Text style={[styles.followStat, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                        <Text style={{ fontFamily: FONTS.bodyBold, color: monoFg }}>
                          {followersCount}
                        </Text>{" "}
                        Pengikut
                      </Text>
                    </View>
                  </>
                ) : (
                  <View style={{ gap: 10 }}>
                    <Text style={[styles.displayName, { color: monoFg }]}>
                      Selamat datang di Teras Sosial
                    </Text>
                    <Text style={[styles.handle, { color: monoMuted, lineHeight: 19 }]}>
                      Bagikan utas, berdiskusi, dan belanja produk digital serta jasa dalam satu ruang.
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        onPress={() => go("/(auth)/login")}
                        style={[styles.guestAuthBtn, { backgroundColor: colors.brandInk }]}
                      >
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 13.5,
                            color: colors.brandInkForeground,
                          }}
                        >
                          Masuk
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => go("/(auth)/register")}
                        style={[
                          styles.guestAuthBtn,
                          { borderColor: monoBorder, borderWidth: 1, backgroundColor: surfaceBg },
                        ]}
                      >
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: monoFg }}>
                          Daftar
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>

              {/* Strip Dompet & Status di Dalam Drawer */}
              {userId ? (
                <View
                  style={[
                    styles.utilityEmbed,
                    { borderTopColor: monoBorder, borderBottomColor: monoBorder },
                  ]}
                >
                  <TerasUtilityStrip compact onNavigate={() => setDrawerOpen(false)} />
                </View>
              ) : null}

              {/* Menu Vertikal Sosial & Transaksi */}
              <View style={styles.menuGroup}>
                <SocialMenuItem
                  icon={<UserRound size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Profil"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go(userId ? "/(buyer)/account" : "/(auth)/login")}
                />
                {userId ? (
                  <SocialMenuItem
                    icon={<Wallet size={19} color={monoFg} strokeWidth={1.9} />}
                    label={`Saldo (${formatIDR(balance)})`}
                    fg={monoFg}
                    hoverBg={surfaceBg}
                    onPress={() => go("/wallet")}
                  />
                ) : null}
                <SocialMenuItem
                  icon={<Bookmark size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Tersimpan"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go(userId ? "/(buyer)/account?tab=bookmarks" : "/(auth)/login")}
                />
                <SocialMenuItem
                  icon={<ReceiptText size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Pesanan"
                  count={pendingBuyerOrders}
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/(buyer)/orders")}
                />
                <SocialMenuItem
                  icon={<Download size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Produk dibeli"
                  count={entitlements}
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/(buyer)/orders?tab=entitlements")}
                />
                <SocialMenuItem
                  icon={<ShoppingBag size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Keranjang"
                  count={cartCount}
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/cart")}
                />
                <SocialMenuItem
                  icon={<Store size={19} color={monoFg} strokeWidth={1.9} />}
                  label={storeMenuLabel}
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go(hasActiveStore ? "/(seller)" : "/onboarding-store")}
                />
                <SocialMenuItem
                  icon={<MessageSquarePlus size={19} color={monoFg} strokeWidth={1.9} />}
                  label="PO Custom"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/po")}
                />
              </View>

              <View style={[styles.divider, { backgroundColor: monoBorder }]} />

              <View style={styles.menuGroup}>
                <SocialMenuItem
                  icon={<Home size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Beranda Sosial"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/(buyer)/teras")}
                />
                <SocialMenuItem
                  icon={<Smartphone size={19} color={colors.brandInk} strokeWidth={2} />}
                  label="TerasPPOB"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/terasppob")}
                />
                <SocialMenuItem
                  icon={<Package size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Katalog Produk"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/catalog?tab=products")}
                />
                <SocialMenuItem
                  icon={<Briefcase size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Jasa Seller"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/catalog?tab=services")}
                />
                <SocialMenuItem
                  icon={<HelpCircle size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Bantuan & Kebijakan"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/help")}
                />
                <SocialMenuItem
                  icon={<Settings size={19} color={monoFg} strokeWidth={1.9} />}
                  label="Pengaturan & Privasi"
                  fg={monoFg}
                  hoverBg={surfaceBg}
                  onPress={() => go("/settings")}
                />
              </View>
            </ScrollView>

            {/* Footer Drawer: 3-way Theme Selector Monokrom + Keluar */}
            <View style={[styles.bottomBar, { borderTopColor: monoBorder }]}>
              <View style={[styles.themeTrack, { backgroundColor: surfaceBg, borderColor: monoBorder }]}>
                {(
                  [
                    { key: "light", label: "Terang", icon: Sun },
                    { key: "dark", label: "Gelap", icon: Moon },
                    { key: "system", label: "Auto", icon: null },
                  ] as const
                ).map((opt) => {
                  const active = preference === opt.key;
                  const Icon = opt.icon;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        hapticTick();
                        setPreference(opt.key);
                      }}
                      style={[
                        styles.themeOpt,
                        active && { backgroundColor: colors.primary },
                      ]}
                    >
                      {Icon ? (
                        <Icon
                          size={12.5}
                          color={active ? colors.primaryForeground : monoMuted}
                        />
                      ) : null}
                      <Text
                        style={[
                          styles.themeOptText,
                          { color: active ? colors.primaryForeground : monoMuted },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {userId ? (
                <Pressable
                  accessibilityLabel="Keluar akun"
                  hitSlop={4}
                  onPress={handleLogout}
                  style={[styles.logoutIconBtn, { backgroundColor: surfaceBg }]}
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

function SocialMenuItem({
  icon,
  label,
  count = 0,
  fg,
  hoverBg,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  fg: string;
  hoverBg: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuItem,
        pressed && { backgroundColor: hoverBg },
      ]}
    >
      <View style={styles.menuIconWrap}>{icon}</View>
      <Text style={[styles.menuLabel, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
      {count > 0 ? (
        <View style={[styles.menuBadge, { backgroundColor: colors.primary }]}>
          <Text style={[styles.menuBadgeText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}>
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sideLeft: {
    minWidth: 78,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  sideRight: {
    minWidth: 78,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
  },
  slotBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  miniWalletPill: {
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  centerBrand: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: 40,
  },
  badge: {
    position: "absolute",
    top: 5,
    right: 4,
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
  loginPill: {
    minHeight: 38,
    minWidth: 76,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  loginPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  drawerInner: {
    flex: 1,
  },
  drawerScroll: {
    paddingBottom: 24,
  },
  identitySection: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    gap: 10,
  },
  identityTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: { width: "100%", height: "100%" },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  displayName: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
  },
  handle: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  followRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  followStat: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  guestAuthBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  utilityEmbed: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuGroup: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  menuItem: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: RADIUS.panel,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  menuIconWrap: {
    width: 24,
    alignItems: "center",
  },
  menuLabel: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  menuBadge: {
    minWidth: 22,
    height: 20,
    borderRadius: RADIUS.full,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  menuBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 18,
    marginVertical: 4,
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  themeTrack: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    padding: 3,
    flexDirection: "row",
    alignItems: "center",
  },
  themeOpt: {
    flex: 1,
    height: "100%",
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
  logoutIconBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
