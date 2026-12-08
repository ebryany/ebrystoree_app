import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Heart,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageSquarePlus,
  MessagesSquare,
  Moon,
  Pencil,
  Phone,
  ReceiptText,
  Sun,
  UserRound,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { supabase } from "../services/supabase";
import { revokeDevicePushToken } from "../services/push";
import { clearQueryDiskCache } from "../services/queryCache";
import {
  setNotificationSoundEnabled,
  useSoundPrefStore,
} from "../services/sounds";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { SignInGate } from "../components/SignInGate";
import { appAlert, showToast } from "../components/FeedbackHost";
import { pickImageAsBase64 } from "../utils/pickImageBase64";

type EditSection = "profil" | "name" | "phone" | "password";

const SECTION_META: Record<EditSection, { title: string; subtitle: string }> = {
  profil: {
    title: "Edit Profil Teras",
    subtitle: "Ubah nama tampilan, username, dan bio langsung di halaman ini.",
  },
  name: {
    title: "Nama Transaksi",
    subtitle: "Nama yang digunakan pada pesanan, struk, dan chat toko Ebrystore.",
  },
  phone: {
    title: "Nomor WhatsApp",
    subtitle: "Digunakan untuk notifikasi transaksi dan koordinasi pesanan Anda.",
  },
  password: {
    title: "Ubah Kata Sandi",
    subtitle: "Gunakan minimal 8 karakter unik agar akun Anda tetap aman.",
  },
};

/**
 * Porting 1:1 Halaman Pengaturan (`/dashboard/pengaturan` di `src/routes/_authenticated/dashboard.pengaturan.tsx`, Screenshot 8 & 9):
 * - `SiteHeader variant="dashboard"` di atas + `ThreadsMobileDockStandalone` di bawah
 * - Header `< Pengaturan` + `"Profil Teras, privasi, dan akun Ebrystore."`
 * - Kartu Identitas Teras (`Avatar`, Nama, `@handle`, badge `teras`, tombol `Edit profil`, baris bawah `Lihat profil Teras ↗ | Rp Saldo ›`)
 * - `PRIVASI TERAS` (`Tampilkan status Online`)
 * - `AKUN EBRYSTORE` (`Nama untuk transaksi ›`, `Nomor WhatsApp ›`, `Email login [Lock]`)
 * - `AKTIVITAS SAYA` + `Beranda Teras ›` + Grid 6 kartu (`Pesanan`, `Produk saya`, `Saldo`, `Chat`, `Disukai`, `PO Custom`)
 * - `KEAMANAN & PREFERENSI` (`Ubah kata sandi ›`, Switch `Email transaksi`, Switch `WhatsApp transaksi & produk`, Switch `Notifikasi Push`, Switch `Mode Gelap`, `Bantuan ›`)
 * - Kartu `Keluar dari akun`.
 */
export default function SettingsScreen() {
  const { colors, isDark, toggleTheme } = useTheme();
  const params = useLocalSearchParams<{ edit?: string }>();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);
  const queryClient = useQueryClient();

  const initialEdit: EditSection | null =
    params.edit === "profil" ||
    params.edit === "name" ||
    params.edit === "phone" ||
    params.edit === "password"
      ? params.edit
      : null;

  const [activeEdit, setActiveEdit] = useState<EditSection | null>(initialEdit);
  const [onlineVisible, setOnlineVisible] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(true);
  const soundEnabled = useSoundPrefStore((s) => s.enabled);

  useEffect(() => {
    if (initialEdit) {
      setActiveEdit(initialEdit);
    }
  }, [initialEdit]);

  const [fullName, setFullName] = useState(bootstrap?.user.fullName ?? "");
  const [phone, setPhone] = useState(bootstrap?.user.phone ?? "");
  const [handle, setHandle] = useState(bootstrap?.user.handle ?? "");
  const [bio, setBio] = useState(bootstrap?.social?.bio ?? "");
  const [emailNotif, setEmailNotif] = useState(
    bootstrap?.user.emailNotificationsEnabled !== false,
  );
  const [waNotif, setWaNotif] = useState(
    bootstrap?.user.whatsappNotificationsEnabled !== false,
  );

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);

  useEffect(() => {
    if (bootstrap) {
      setFullName(bootstrap.user.fullName ?? "");
      setPhone(bootstrap.user.phone ?? "");
      setHandle(bootstrap.user.handle ?? "");
      setBio(bootstrap.social?.bio ?? "");
      setEmailNotif(bootstrap.user.emailNotificationsEnabled !== false);
      setWaNotif(bootstrap.user.whatsappNotificationsEnabled !== false);
    }
  }, [bootstrap]);

  const patchProfileMut = useMutation({
    mutationFn: async (patch: {
      fullName?: string;
      phone?: string;
      handle?: string;
      bio?: string;
      emailNotificationsEnabled?: boolean;
      whatsappNotificationsEnabled?: boolean;
    }) => apiRequest("/v1/me/profile", { method: "PATCH", body: patch }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      if (activeEdit) {
        setActiveEdit(null);
        showToast({
          title: "Pengaturan disimpan",
          message: "Perubahan akun dan profil Teras berhasil diperbarui.",
          kind: "success",
        });
      } else {
        showToast({
          title: "Preferensi diperbarui",
          kind: "success",
        });
      }
    },
    onError: (err) => appAlert("Gagal menyimpan", toSafeUiErrorMessage(err)),
  });

  const avatarMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(2 * 1024 * 1024);
      if (!picked) return null;
      return (
        await apiRequest<{ path: string; avatarUrl: string | null }>("/v1/me/avatar", {
          method: "POST",
          body: { base64: picked.base64 },
        })
      ).data;
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      showToast({
        title: "Foto profil diperbarui",
        message: "Foto profil baru Anda telah tersimpan.",
        kind: "success",
      });
    },
    onError: (err) => appAlert("Gagal mengganti foto profil", toSafeUiErrorMessage(err)),
  });

  const passwordMut = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 8) {
        throw new Error("Kata sandi baru minimal 8 karakter.");
      }
      if (newPassword !== confirmPassword) {
        throw new Error("Konfirmasi kata sandi tidak cocok.");
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewPassword("");
      setConfirmPassword("");
      setActiveEdit(null);
      appAlert("Kata sandi diperbarui", "Kata sandi akun Anda berhasil diganti.");
    },
    onError: (err) => appAlert("Gagal memperbarui sandi", toSafeUiErrorMessage(err)),
  });

  function handleLogout() {
    appAlert("Keluar dari akun?", "Sesi login Anda pada perangkat ini akan dibersihkan.", [
      { text: "Batal", style: "cancel" },
      {
        text: "Keluar",
        style: "destructive",
        onPress: async () => {
          await revokeDevicePushToken();
          await clearQueryDiskCache();
          await supabase.auth.signOut();
          clearSession();
          router.replace("/(auth)/login");
        },
      },
    ]);
  }

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <View
          style={[
            styles.subHeader,
            { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(buyer)/teras"))}
            style={[
              styles.backCircle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <ChevronLeft size={19} color={colors.foreground} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Pengaturan</Text>
          </View>
        </View>
        <View style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
          <SignInGate
            icon={<UserRound size={26} color={colors.primary} />}
            title="Masuk untuk membuka pengaturan"
            description="Kelola profil Teras, nomor WhatsApp transaksi, notifikasi, dan keamanan akun Anda."
          />
        </View>
        <ThreadsMobileDockStandalone active="account" />
      </SafeAreaView>
    );
  }

  const displayName = bootstrap?.user.fullName ?? "Pengguna";
  const resolvedHandle =
    bootstrap?.user.handle ?? bootstrap?.user.email?.split("@")[0] ?? "pengguna";
  const email = bootstrap?.user.email ?? "-";
  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const activeOrders = bootstrap?.summary?.activeOrders ?? 0;
  const entitlements = bootstrap?.summary?.entitlements ?? 0;

  const chipBg = colors.surface;
  const metaHeader = activeEdit ? SECTION_META[activeEdit] : null;

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header Bar `< Pengaturan` */}
        <View
          style={[
            styles.subHeader,
            { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={() => {
              if (activeEdit) {
                setActiveEdit(null);
              } else if (router.canGoBack()) {
                router.back();
              } else {
                router.navigate("/(buyer)/account");
              }
            }}
            style={[
              styles.backCircle,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <ChevronLeft size={19} color={colors.foreground} />
          </Pressable>

          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]} numberOfLines={1}>
              {metaHeader ? metaHeader.title : "Pengaturan"}
            </Text>
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
              {metaHeader
                ? metaHeader.subtitle
                : "Profil Teras, privasi, dan akun Ebrystore."}
            </Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {activeEdit === "profil" ? (
            <View style={{ gap: 14 }}>
              <View style={[styles.glassCard, { backgroundColor: colors.card, borderColor: colors.border, padding: 16, gap: 14 }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                  <Pressable
                    onPress={() => avatarMut.mutate()}
                    disabled={avatarMut.isPending}
                    style={[styles.avatar, { backgroundColor: colors.muted }]}
                  >
                    {avatarMut.isPending ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : bootstrap?.user.avatarUrl ? (
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    ) : (
                      <Text style={[styles.avatarLetter, { color: colors.foreground }]}>
                        {(displayName[0] ?? "E").toUpperCase()}
                      </Text>
                    )}
                  </Pressable>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                      Foto Profil Akun
                    </Text>
                    <Pressable
                      onPress={() => avatarMut.mutate()}
                      disabled={avatarMut.isPending}
                      style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                    >
                      <Camera size={14} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                        {avatarMut.isPending ? "Mengunggah foto..." : "Pilih foto baru (maks. 2 MB)"}
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Nama tampilan
                  </Text>
                  <TextInput
                    value={fullName}
                    onChangeText={setFullName}
                    placeholder="Nama tampilan"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Username (@handle)
                  </Text>
                  <TextInput
                    value={handle}
                    onChangeText={setHandle}
                    autoCapitalize="none"
                    placeholder="username_anda"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Bio profil Teras
                  </Text>
                  <TextInput
                    value={bio}
                    onChangeText={setBio}
                    multiline
                    maxLength={240}
                    placeholder="Tulis bio singkat profil Teras Anda..."
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      {
                        minHeight: 80,
                        paddingTop: 10,
                        textAlignVertical: "top",
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={() => setActiveEdit(null)}
                  style={[styles.cancelBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                    Batal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={patchProfileMut.isPending || fullName.trim().length < 2}
                  onPress={() => {
                    const cleanHandle = handle.trim().replace(/^@/, "");
                    patchProfileMut.mutate({
                      fullName: fullName.trim(),
                      ...(cleanHandle.length >= 3 ? { handle: cleanHandle } : {}),
                      bio: bio.trim(),
                    });
                  }}
                  style={[styles.saveBtn, { backgroundColor: colors.foreground }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.background }}>
                    {patchProfileMut.isPending ? "Menyimpan..." : "Simpan perubahan"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : activeEdit === "name" || activeEdit === "phone" ? (
            <View style={{ gap: 14 }}>
              <View style={[styles.glassCard, { backgroundColor: colors.card, borderColor: colors.border, padding: 16, gap: 6 }]}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  {activeEdit === "name" ? "Nama untuk transaksi" : "Nomor WhatsApp"}
                </Text>
                <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                  {activeEdit === "name"
                    ? "Tampil pada invoice pesanan dan chat dengan penjual."
                    : "Contoh format: 08xxxxxxxxxx untuk notifikasi dan pengiriman produk."}
                </Text>
                <TextInput
                  value={activeEdit === "name" ? fullName : phone}
                  onChangeText={activeEdit === "name" ? setFullName : setPhone}
                  keyboardType={activeEdit === "phone" ? "phone-pad" : "default"}
                  placeholder={activeEdit === "name" ? "Nama sesuai identitas" : "08xxxxxxxxxx"}
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    {
                      marginTop: 6,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.foreground,
                    },
                  ]}
                />
              </View>

              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={() => setActiveEdit(null)}
                  style={[styles.cancelBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                    Batal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={patchProfileMut.isPending}
                  onPress={() =>
                    patchProfileMut.mutate(
                      activeEdit === "name"
                        ? { fullName: fullName.trim() }
                        : { phone: phone.trim() },
                    )
                  }
                  style={[styles.saveBtn, { backgroundColor: colors.foreground }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.background }}>
                    {patchProfileMut.isPending ? "Menyimpan..." : "Simpan perubahan"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : activeEdit === "password" ? (
            <View style={{ gap: 14 }}>
              <View style={[styles.glassCard, { backgroundColor: colors.card, borderColor: colors.border, padding: 16, gap: 12 }]}>
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Kata sandi baru
                  </Text>
                  <View style={{ position: "relative", justifyContent: "center" }}>
                    <TextInput
                      value={newPassword}
                      onChangeText={setNewPassword}
                      secureTextEntry={!showPw}
                      placeholder="Minimal 8 karakter"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          paddingRight: 44,
                          backgroundColor: colors.background,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() => setShowPw((v) => !v)}
                      style={styles.eyeBtn}
                    >
                      {showPw ? (
                        <EyeOff size={17} color={colors.mutedForeground} />
                      ) : (
                        <Eye size={17} color={colors.mutedForeground} />
                      )}
                    </Pressable>
                  </View>
                </View>

                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                    Ulangi kata sandi baru
                  </Text>
                  <TextInput
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showPw}
                    placeholder="Ulangi kata sandi baru"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={() => setActiveEdit(null)}
                  style={[styles.cancelBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                    Batal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={passwordMut.isPending}
                  onPress={() => passwordMut.mutate()}
                  style={[styles.saveBtn, { backgroundColor: colors.foreground }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.background }}>
                    {passwordMut.isPending ? "Memperbarui..." : "Perbarui kata sandi"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              {/* 1. Kartu Identitas Teras */}
              <View
                style={[
                  styles.glassCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.accountTop}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ganti foto profil"
                    onPress={() => avatarMut.mutate()}
                    disabled={avatarMut.isPending}
                    style={[styles.avatar, { backgroundColor: colors.muted }]}
                  >
                    {avatarMut.isPending ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : bootstrap?.user.avatarUrl ? (
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    ) : (
                      <Text style={[styles.avatarLetter, { color: colors.foreground }]}>
                        {(displayName[0] ?? "E").toUpperCase()}
                      </Text>
                    )}
                  </Pressable>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.accountName, { color: colors.foreground }]} numberOfLines={1}>
                      {displayName}
                    </Text>
                    <View style={styles.handleBadgeRow}>
                      <Text style={[styles.accountHandle, { color: colors.mutedForeground }]} numberOfLines={1}>
                        @{resolvedHandle}
                      </Text>
                      <View style={[styles.terasTagPill, { backgroundColor: chipBg }]}>
                        <Text style={[styles.terasTagText, { color: colors.mutedForeground }]}>
                          teras
                        </Text>
                      </View>
                    </View>
                  </View>

                  <Pressable
                    onPress={() => setActiveEdit("profil")}
                    style={[
                      styles.editProfilePill,
                      { backgroundColor: chipBg, borderColor: colors.border },
                    ]}
                  >
                    <Pencil size={13} color={colors.foreground} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.foreground }}>
                      Edit profil
                    </Text>
                  </Pressable>
                </View>

                <View style={[styles.accountSplitBar, { borderTopColor: colors.border }]}>
                  <Pressable
                    onPress={() => router.navigate("/(buyer)/account")}
                    style={styles.accountSplitCell}
                  >
                    <Text style={[styles.splitCellText, { color: colors.foreground }]}>
                      Lihat profil Teras
                    </Text>
                    <ArrowUpRight size={14} color={colors.mutedForeground} />
                  </Pressable>

                  <View style={[styles.splitVDivider, { backgroundColor: colors.border }]} />

                  <Pressable
                    onPress={() => router.push("/wallet")}
                    style={styles.accountSplitCell}
                  >
                    <Text
                      style={[
                        styles.splitCellText,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {formatIDR(balance)}
                    </Text>
                    <ChevronRight size={14} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              </View>

              {/* 2. PRIVASI TERAS */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  PRIVASI TERAS
                </Text>
                <View
                  style={[
                    styles.glassCard,
                    { backgroundColor: colors.card, borderColor: colors.border, padding: 15 },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                        Tampilkan status Online
                      </Text>
                      <Text style={{ fontFamily: FONTS.body, fontSize: 12, lineHeight: 17.5, color: colors.mutedForeground }}>
                        Anggota Teras yang masuk akan melihat indikator hijau di foto profil Anda
                        saat aktif di Teras.
                      </Text>
                    </View>
                    <Switch
                      value={onlineVisible}
                      onValueChange={setOnlineVisible}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>
              </View>

              {/* 3. AKUN EBRYSTORE */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  AKUN EBRYSTORE
                </Text>
                <View
                  style={[
                    styles.glassCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <InfoRow
                    chipBg={chipBg}
                    icon={<UserRound size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Nama untuk transaksi"
                    value={bootstrap?.user.fullName || "Tambahkan nama"}
                    onPress={() => setActiveEdit("name")}
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<Phone size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Nomor WhatsApp"
                    value={bootstrap?.user.phone || "Tambahkan nomor"}
                    onPress={() => setActiveEdit("phone")}
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<Mail size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Email login"
                    value={email}
                    trailing={<Lock size={15} color={colors.mutedForeground} />}
                    last
                  />
                </View>
              </View>

              {/* 4. AKTIVITAS SAYA */}
              <View style={styles.groupWrap}>
                <View style={styles.groupHeadRow}>
                  <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                    AKTIVITAS SAYA
                  </Text>
                  <Pressable
                    onPress={() => router.navigate("/(buyer)/teras")}
                    style={{ flexDirection: "row", alignItems: "center", gap: 2 }}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary }}>
                      Beranda Teras
                    </Text>
                    <ChevronRight size={14} color={colors.primary} />
                  </Pressable>
                </View>

                <View style={styles.shortcutsGrid}>
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<ReceiptText size={17} color={colors.foreground} />}
                    label="Pesanan"
                    meta={`${activeOrders} aktif`}
                    onPress={() => router.push("/(buyer)/orders")}
                  />
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<Download size={17} color={colors.foreground} />}
                    label="Produk saya"
                    meta={`${entitlements} produk`}
                    onPress={() => router.push("/(buyer)/orders?tab=entitlements")}
                  />
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<Wallet size={17} color={colors.foreground} />}
                    label="Saldo"
                    meta={formatIDR(balance)}
                    onPress={() => router.push("/wallet")}
                  />
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<MessagesSquare size={17} color={colors.foreground} />}
                    label="Chat"
                    onPress={() => router.navigate("/(buyer)/chat")}
                  />
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<Heart size={17} color={colors.foreground} />}
                    label="Disukai"
                    onPress={() => router.push("/(buyer)/account?tab=bookmarks")}
                  />
                  <ActivityTile
                    chipBg={chipBg}
                    icon={<MessageSquarePlus size={17} color={colors.foreground} />}
                    label="PO Custom"
                    onPress={() => router.push("/po")}
                  />
                </View>
              </View>

              {/* 5. KEAMANAN & PREFERENSI */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  KEAMANAN & PREFERENSI
                </Text>
                <View
                  style={[
                    styles.glassCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <MenuRow
                    chipBg={chipBg}
                    icon={<KeyRound size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Ubah kata sandi"
                    hint="Minimal 8 karakter yang unik"
                    onPress={() => setActiveEdit("password")}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Bell size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Email transaksi"
                    hint="Pembayaran diterima, pesanan selesai, refund"
                    value={emailNotif}
                    onChange={(v) => {
                      setEmailNotif(v);
                      patchProfileMut.mutate({ emailNotificationsEnabled: v });
                    }}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Phone size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="WhatsApp transaksi & produk"
                    hint="Kirim status bayar dan produk digital ke Nomor WhatsApp"
                    value={waNotif}
                    onChange={(v) => {
                      setWaNotif(v);
                      patchProfileMut.mutate({ whatsappNotificationsEnabled: v });
                    }}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Bell size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Notifikasi Push Perangkat"
                    hint="Peringatan pesanan, pembayaran QRIS, dan pesan chat baru"
                    value={pushEnabled}
                    onChange={setPushEnabled}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={
                      soundEnabled ? (
                        <Volume2 size={17} color={colors.foreground} strokeWidth={1.9} />
                      ) : (
                        <VolumeX size={17} color={colors.mutedForeground} strokeWidth={1.9} />
                      )
                    }
                    label="Suara Notifikasi & Aksi"
                    hint="Bunyi chime saat notifikasi masuk, pembayaran berhasil, atau aksi selesai"
                    value={soundEnabled}
                    onChange={(v) => void setNotificationSoundEnabled(v)}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={
                      isDark ? (
                        <Sun size={17} color={colors.foreground} strokeWidth={1.9} />
                      ) : (
                        <Moon size={17} color={colors.foreground} strokeWidth={1.9} />
                      )
                    }
                    label="Mode Gelap"
                    hint="Sesuaikan tampilan terang atau gelap di aplikasi"
                    value={isDark}
                    onChange={() => toggleTheme()}
                  />
                  <MenuRow
                    chipBg={chipBg}
                    icon={<HelpCircle size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Bantuan"
                    hint="Panduan dan kontak tim Ebrystore"
                    onPress={() => router.push("/help" as never)}
                    last
                  />
                </View>
              </View>

              {/* 6. Keluar dari Akun */}
              <View
                style={[
                  styles.glassCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Pressable onPress={handleLogout} style={styles.logoutRow}>
                  <View
                    style={[
                      styles.squircleIcon,
                      { backgroundColor: colors.destructiveSoft },
                    ]}
                  >
                    <LogOut size={17} color={colors.destructive} strokeWidth={1.9} />
                  </View>
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.destructive }}>
                    Keluar dari akun
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <ThreadsMobileDockStandalone active="account" />
    </SafeAreaView>
  );
}

function InfoRow({
  chipBg,
  icon,
  label,
  value,
  onPress,
  trailing,
  last = false,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  value: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={[
        styles.rowItem,
        {
          borderBottomColor: colors.border,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={[styles.squircleIcon, { backgroundColor: chipBg }]}>{icon}</View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: colors.mutedForeground }}>
          {label}
        </Text>
        <Text
          style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
      {trailing ?? (onPress ? <ChevronRight size={16} color={colors.mutedForeground} /> : null)}
    </Pressable>
  );
}

function MenuRow({
  chipBg,
  icon,
  label,
  hint,
  onPress,
  last = false,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  hint: string;
  onPress: () => void;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.rowItem,
        {
          borderBottomColor: colors.border,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={[styles.squircleIcon, { backgroundColor: chipBg }]}>{icon}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
          {label}
        </Text>
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
          {hint}
        </Text>
      </View>
      <ChevronRight size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

function SwitchRow({
  chipBg,
  icon,
  label,
  hint,
  value,
  onChange,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.rowItem,
        { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
      ]}
    >
      <View style={[styles.squircleIcon, { backgroundColor: chipBg }]}>{icon}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
          {label}
        </Text>
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, lineHeight: 16.5, color: colors.mutedForeground }}>
          {hint}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

function ActivityTile({
  chipBg,
  icon,
  label,
  meta,
  onPress,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  meta?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.activityTile,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={[styles.squircleIcon, { backgroundColor: chipBg }]}>{icon}</View>
      <View style={{ gap: 1 }}>
        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
          {label}
        </Text>
        {meta ? (
          <Text
            style={[
              TYPOGRAPHY.tabular,
              { fontFamily: FONTS.body, fontSize: 11, color: colors.mutedForeground },
            ]}
          >
            {meta}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  subHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 21,
    letterSpacing: -0.5,
  },
  headerSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: 1,
  },
  content: {
    padding: SPACING.block,
    gap: 18,
    paddingBottom: 32,
  },
  glassCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  accountTop: {
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLetter: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
  },
  accountName: {
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
    letterSpacing: -0.3,
  },
  handleBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  accountHandle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  terasTagPill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: RADIUS.full,
  },
  terasTagText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 10.5,
  },
  editProfilePill: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  accountSplitBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
  },
  accountSplitCell: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  splitCellText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  splitVDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
  },
  groupWrap: {
    gap: 8,
  },
  groupHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  groupTitle: {
    paddingHorizontal: 4,
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    letterSpacing: 0.9,
  },
  rowItem: {
    minHeight: 56,
    paddingHorizontal: 15,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  squircleIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  shortcutsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  activityTile: {
    width: "48.4%",
    minHeight: 84,
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    justifyContent: "space-between",
    gap: 10,
  },
  logoutRow: {
    minHeight: 54,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  input: {
    minHeight: 46,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 14.5,
  },
  eyeBtn: {
    position: "absolute",
    right: 6,
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineBtns: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});
