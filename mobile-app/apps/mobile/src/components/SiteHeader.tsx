import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import {
  ArrowUpRight,
  Bell,
  Briefcase,
  ChevronRight,
  HelpCircle,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  Package,
  ReceiptText,
  Search,
  Settings,
  ShoppingCart,
  Store,
  Sun,
  Wallet,
  X,
} from "lucide-react-native";
import { supabase } from "../services/supabase";
import { revokeDevicePushToken } from "../services/push";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Button } from "./Button";
import { EbryWordmark, TerasMark } from "./BrandMarks";
import { appAlert } from "./FeedbackHost";

/**
 * Porting 1:1 dari `src/components/site-header.tsx` (viewport mobile `< md`)
 * beserta `MobileNavDrawer` (slide dari KANAN) dan `SellerNavbarDrawerContent`.
 */
export function SiteHeader({
  logoUrl,
  brandName = "Teras Sosial",
  variant = "public",
}: {
  logoUrl?: string | null;
  brandName?: string;
  variant?: "public" | "seller" | "dashboard";
}) {
  const { colors, isDark, toggleTheme } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);

  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );

  const unreadChats = bootstrap?.badges.unreadBuyerChats ?? 0;
  const unreadNotif = bootstrap?.badges.unreadNotifications ?? 0;
  const pendingBuyerOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;
  const sellerAlertTotal =
    (bootstrap?.badges.pendingSellerOrders ?? 0) + (bootstrap?.badges.unreadSellerChats ?? 0);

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
          await supabase.auth.signOut();
          clearSession();
          router.replace("/home" as never);
        },
      },
    ]);
  }

  return (
    <>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Beranda Teras Sosial"
          onPress={() => router.push("/home" as never)}
          style={styles.brandBtn}
        >
          <EbryWordmark logoUrl={logoUrl} brandName={brandName} size={30} />
        </Pressable>

        <View style={styles.actions}>
          {variant === "public" || variant === "dashboard" ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cari produk, jasa, atau toko"
                onPress={() => router.push("/modals/omni-search")}
                style={styles.iconBtn}
              >
                <Search size={20} color={colors.foreground} strokeWidth={1.9} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Keranjang belanja"
                onPress={() => router.push("/cart")}
                style={styles.iconBtn}
              >
                <ShoppingCart size={20} color={colors.foreground} strokeWidth={1.9} />
                {cartCount > 0 ? (
                  <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}>
                      {cartCount > 9 ? "9+" : cartCount}
                    </Text>
                  </View>
                ) : null}
              </Pressable>

              {variant === "dashboard" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Notifikasi"
                  onPress={() => router.push(userId ? "/notifications" : "/(auth)/login")}
                  style={styles.iconBtn}
                >
                  <Bell size={20} color={colors.foreground} strokeWidth={1.9} />
                  {unreadNotif > 0 ? (
                    <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                      <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: "#FFFFFF" }]}>
                        {unreadNotif > 9 ? "9+" : unreadNotif}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              ) : userId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Chat toko"
                  onPress={() => router.push("/(buyer)/chat")}
                  style={styles.iconBtn}
                >
                  <MessagesSquare size={20} color={colors.foreground} strokeWidth={1.9} />
                  {unreadChats > 0 ? (
                    <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}>
                        {unreadChats > 9 ? "9+" : unreadChats}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              ) : null}
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Notifikasi"
              onPress={() => router.push("/notifications")}
              style={styles.iconBtn}
            >
              <Bell size={20} color={colors.foreground} strokeWidth={1.9} />
              {unreadNotif > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                  <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: "#FFFFFF" }]}>
                    {unreadNotif > 9 ? "9+" : unreadNotif}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka menu navigasi"
            onPress={() => setDrawerOpen(true)}
            style={styles.iconBtn}
          >
            <Menu size={22} color={colors.foreground} strokeWidth={1.95} />
            {variant === "seller" && sellerAlertTotal > 0 ? (
              <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
                <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: "#FFFFFF" }]}>
                  {sellerAlertTotal > 9 ? "9+" : sellerAlertTotal}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Right-hand MobileNavDrawer persis seperti `site-header.tsx` lines 732-953 */}
      <Modal
        visible={drawerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDrawerOpen(false)}
      >
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Tutup menu"
            onPress={() => setDrawerOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.drawerSheet,
              {
                backgroundColor: colors.card,
                borderLeftColor: colors.border,
              },
            ]}
          >
            <View style={[styles.drawerHeader, { borderBottomColor: colors.border }]}>
              <EbryWordmark logoUrl={logoUrl} brandName={brandName} size={28} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tutup menu navigasi"
                onPress={() => setDrawerOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.foreground} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.drawerScroll}>
              {/* Bilah Cari produk + Chat */}
              <View style={styles.drawerSearchRow}>
                <Pressable
                  onPress={() => go("/modals/omni-search")}
                  style={[
                    styles.drawerSearchBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Search size={16} color={colors.mutedForeground} />
                  <Text style={[styles.drawerSearchPlaceholder, { color: colors.mutedForeground }]}>
                    Cari produk
                  </Text>
                </Pressable>
                {userId ? (
                  <Pressable
                    accessibilityLabel="Buka chat"
                    onPress={() => go(variant === "seller" ? "/(seller)/chat" : "/(buyer)/chat")}
                    style={[
                      styles.drawerSquareBtn,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <MessagesSquare size={17} color={colors.foreground} />
                  </Pressable>
                ) : null}
              </View>

              {variant === "seller" && bootstrap?.store ? (
                <>
                  {/* Kartu Identitas Toko Seller (`SellerNavbarDrawerContent`) */}
                  <View
                    style={[
                      styles.userCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.userIdentityRow}>
                      <View style={[styles.avatar, { backgroundColor: colors.surfaceSelected }]}>
                        {bootstrap.store.logoUrl ? (
                          <Image
                            source={{ uri: bootstrap.store.logoUrl }}
                            style={styles.fillImg}
                            contentFit="cover"
                          />
                        ) : (
                          <Text style={[styles.avatarInitial, { color: colors.primary }]}>
                            {(bootstrap.store.name[0] ?? "T").toUpperCase()}
                          </Text>
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.userName, { color: colors.foreground }]} numberOfLines={1}>
                          {bootstrap.store.name}
                        </Text>
                        <Text style={[styles.userEmail, { color: colors.success }]}>
                          Dashboard Seller Aktif
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => go(`/store/${bootstrap.store!.slug}`)}
                        style={[
                          styles.storefrontMiniBtn,
                          { backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                      >
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 11.5, color: colors.foreground }}>
                          Etalase
                        </Text>
                        <ArrowUpRight size={13} color={colors.foreground} />
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.navList}>
                    <DrawerNavItem
                      icon={<Store size={18} color={colors.primary} />}
                      title="Ringkasan Toko"
                      subtitle="Saldo siap tarik, metrik, & antrean"
                      onPress={() => go("/(seller)")}
                    />
                    <DrawerNavItem
                      icon={<ReceiptText size={18} color={colors.foreground} />}
                      title="Pesanan Masuk"
                      subtitle="Produk digital & pengerjaan jasa"
                      badge={bootstrap.badges.pendingSellerOrders}
                      onPress={() => go("/(seller)/orders")}
                    />
                    <DrawerNavItem
                      icon={<Package size={18} color={colors.foreground} />}
                      title="Katalog & Stok"
                      subtitle="Kelola produk digital, jasa, & stok kode"
                      onPress={() => go("/(seller)/catalog")}
                    />
                    <DrawerNavItem
                      icon={<MessagesSquare size={18} color={colors.foreground} />}
                      title="Chat Pembeli"
                      subtitle="Balas pesan & lampiran pembeli"
                      badge={bootstrap.badges.unreadSellerChats}
                      onPress={() => go("/(seller)/chat")}
                    />
                    <DrawerNavItem
                      icon={<Wallet size={18} color={colors.foreground} />}
                      title="Saldo & Penarikan"
                      subtitle="Rekening pencairan & riwayat tarik dana"
                      onPress={() => go("/(seller)/finance")}
                    />
                  </View>

                  <View style={[styles.divider, { backgroundColor: colors.border }]} />

                  <View style={styles.navList}>
                    <DrawerNavItem
                      icon={<TerasMark size={18} color={colors.primary} />}
                      title="Kembali ke Teras Sosial"
                      subtitle="Buka lini masa kreator & akun pembeli"
                      onPress={() => go("/(buyer)/teras")}
                    />
                    <DrawerNavItem
                      icon={
                        isDark ? (
                          <Sun size={18} color={colors.foreground} />
                        ) : (
                          <Moon size={18} color={colors.foreground} />
                        )
                      }
                      title={isDark ? "Mode Terang" : "Mode Gelap"}
                      subtitle="Ganti tampilan terang atau gelap"
                      onPress={toggleTheme}
                    />
                  </View>
                </>
              ) : (
                <>
                  {/* Kartu Pengguna / Prompt Tamu */}
                  {userId ? (
                    <View
                      style={[
                        styles.userCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.userIdentityRow}>
                        <View style={[styles.avatar, { backgroundColor: colors.surfaceSelected }]}>
                          {bootstrap?.user.avatarUrl ? (
                            <Image
                              source={{ uri: bootstrap.user.avatarUrl }}
                              style={styles.fillImg}
                              contentFit="cover"
                            />
                          ) : (
                            <Text style={[styles.avatarInitial, { color: colors.primary }]}>
                              {(bootstrap?.user.fullName?.[0] ?? "E").toUpperCase()}
                            </Text>
                          )}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.userName, { color: colors.foreground }]} numberOfLines={1}>
                            {bootstrap?.user.fullName ?? "Akun Teras Sosial"}
                          </Text>
                          <Text style={[styles.userEmail, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {bootstrap?.user.email ?? ""}
                          </Text>
                        </View>
                      </View>

                      {/* Grid 2x2: Pesanan, Produk dibeli, Notifikasi, Pengaturan */}
                      <View style={styles.quickGrid2x2}>
                        <Pressable
                          onPress={() => go("/(buyer)/orders")}
                          style={[
                            styles.quickCell,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.quickCellLabel, { color: colors.foreground }]}>
                            Pesanan
                          </Text>
                          {pendingBuyerOrders > 0 ? (
                            <Text style={[styles.quickCellCount, TYPOGRAPHY.tabular, { color: colors.primary }]}>
                              {pendingBuyerOrders}
                            </Text>
                          ) : null}
                        </Pressable>

                        <Pressable
                          onPress={() => go("/(buyer)/orders?tab=entitlements")}
                          style={[
                            styles.quickCell,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.quickCellLabel, { color: colors.foreground }]}>
                            Produk dibeli
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => go("/notifications")}
                          style={[
                            styles.quickCell,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.quickCellLabel, { color: colors.foreground }]}>
                            Notifikasi
                          </Text>
                          {unreadNotif > 0 ? (
                            <Text style={[styles.quickCellCount, TYPOGRAPHY.tabular, { color: colors.destructive }]}>
                              {unreadNotif}
                            </Text>
                          ) : null}
                        </Pressable>

                        <Pressable
                          onPress={() => go("/settings")}
                          style={[
                            styles.quickCell,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.quickCellLabel, { color: colors.foreground }]}>
                            Pengaturan
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.guestBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.guestText, { color: colors.mutedForeground }]}>
                        Masuk untuk memesan produk digital, jasa ber-escrow, dan chat toko.
                      </Text>
                    </View>
                  )}

                  {/* Daftar Menu Utama: Teras, Produk, Layanan, Bantuan */}
                  <View style={styles.navList}>
                    <DrawerNavItem
                      icon={<TerasMark size={18} color={colors.primary} />}
                      title="Teras Sosial"
                      subtitle="Feed kreator, klip, diskusi, & etalase"
                      highlight
                      onPress={() => go("/(buyer)/teras")}
                    />
                    <DrawerNavItem
                      icon={<Package size={18} color={colors.foreground} />}
                      title="Produk"
                      subtitle="Produk digital siap unduh otomatis"
                      onPress={() => go("/catalog?tab=products")}
                    />
                    <DrawerNavItem
                      icon={<Briefcase size={18} color={colors.foreground} />}
                      title="Layanan"
                      subtitle="Jasa seller & tim dengan perlindungan escrow"
                      onPress={() => go("/catalog?tab=services")}
                    />
                    {bootstrap?.store?.status === "active" ? (
                      <DrawerNavItem
                        icon={<Store size={18} color={colors.primary} />}
                        title={`Dashboard ${bootstrap.store.name}`}
                        subtitle="Kelola pesanan masuk, katalog, & saldo toko"
                        badge={sellerAlertTotal}
                        onPress={() => go("/(seller)")}
                      />
                    ) : null}
                    <DrawerNavItem
                      icon={<HelpCircle size={18} color={colors.foreground} />}
                      title="Bantuan"
                      subtitle="Panduan pemesanan, QRIS, escrow, dan refund"
                      onPress={() => go("/help")}
                    />
                    <DrawerNavItem
                      icon={
                        isDark ? (
                          <Sun size={18} color={colors.foreground} />
                        ) : (
                          <Moon size={18} color={colors.foreground} />
                        )
                      }
                      title={isDark ? "Mode Terang" : "Mode Gelap"}
                      subtitle="Sesuaikan tema tampilan aplikasi"
                      onPress={toggleTheme}
                    />
                  </View>
                </>
              )}
            </ScrollView>

            {/* Footer Drawer Tersemat di Bawah */}
            <View style={[styles.drawerFooter, { borderTopColor: colors.border }]}>
              {userId ? (
                <>
                  <Button
                    label="Akun saya"
                    icon={<Settings size={15} color={colors.primaryForeground} />}
                    onPress={() => go("/(buyer)/account")}
                  />
                  <Button
                    label="Keluar"
                    variant="outline"
                    icon={<LogOut size={15} color={colors.foreground} />}
                    onPress={handleLogout}
                  />
                </>
              ) : (
                <>
                  <Button label="Daftar akun" onPress={() => go("/(auth)/register")} />
                  <Button
                    label="Masuk"
                    variant="outline"
                    onPress={() => go("/(auth)/login")}
                  />
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function DrawerNavItem({
  icon,
  title,
  subtitle,
  badge = 0,
  highlight = false,
  onPress,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  badge?: number;
  highlight?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.navItem,
        {
          backgroundColor: pressed
            ? colors.surface
            : highlight
              ? colors.surfaceSelected
              : "transparent",
          borderColor: highlight ? colors.primary : "transparent",
        },
      ]}
    >
      <View
        style={[
          styles.navIconBox,
          {
            backgroundColor: highlight ? colors.card : colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {icon}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[styles.navTitle, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.navSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {badge > 0 ? (
        <View style={[styles.navBadge, { backgroundColor: colors.destructive }]}>
          <Text style={[styles.navBadgeText, TYPOGRAPHY.tabular]}>{badge}</Text>
        </View>
      ) : (
        <ChevronRight size={16} color={colors.mutedForeground} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandBtn: {
    minHeight: SPACING.tapMin,
    justifyContent: "center",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  iconBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 6,
    right: 5,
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
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  drawerSheet: {
    width: "88%",
    maxWidth: 340,
    height: "100%",
    borderLeftWidth: 1,
  },
  drawerHeader: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerScroll: {
    padding: 14,
    gap: 14,
  },
  drawerSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  drawerSearchBtn: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  drawerSearchPlaceholder: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13.5,
  },
  drawerSquareBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  userCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  userIdentityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: { width: "100%", height: "100%" },
  avatarInitial: { fontFamily: FONTS.displayBold, fontSize: 16 },
  userName: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  userEmail: { fontFamily: FONTS.body, fontSize: 12 },
  storefrontMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.control,
    borderWidth: 1,
  },
  quickGrid2x2: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  quickCell: {
    width: "48.3%",
    minHeight: 38,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  quickCellLabel: { fontFamily: FONTS.bodyMedium, fontSize: 12.5 },
  quickCellCount: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  guestBox: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 12,
  },
  guestText: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  navList: {
    gap: 4,
  },
  navItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
  },
  navIconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  navTitle: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  navSubtitle: { fontFamily: FONTS.body, fontSize: 11.5 },
  navBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  navBadgeText: { color: "#FFFFFF", fontFamily: FONTS.bodyBold, fontSize: 10.5 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  drawerFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
});
