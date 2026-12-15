import React, { useEffect, useId, useMemo, useState } from "react";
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
import * as SecureStore from "expo-secure-store";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  AtSign,
  Ban,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Globe,
  Heart,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  MessagesSquare,
  Moon,
  Pencil,
  Phone,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  UserCheck,
  UserRound,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { supabase } from "../services/supabase";
import { hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import { openLogoutSheet } from "../components/LogoutConfirmSheet";
import {
  setNotificationSoundEnabled,
  useSoundPrefStore,
} from "../services/sounds";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { SignInGate } from "../components/SignInGate";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  startActionPill,
} from "../components/FeedbackHost";
import { pickImageAsBase64 } from "../utils/pickImageBase64";

type EditSection = "profil" | "security" | "name" | "phone" | "password";
type MentionScope = "everyone" | "followers" | "nobody";
type MessageScope = "everyone" | "trusted";

interface SocialSecurityPrefs {
  onlineVisible: boolean;
  privateAccount: boolean;
  loginAlerts: boolean;
  readReceipts: boolean;
  mentionScope: MentionScope;
  messageScope: MessageScope;
}

const DEFAULT_SECURITY_PREFS: SocialSecurityPrefs = {
  onlineVisible: true,
  privateAccount: false,
  loginAlerts: true,
  readReceipts: true,
  mentionScope: "everyone",
  messageScope: "everyone",
};

const QUICK_BIO_CHIPS = [
  "Kreator Digital di Teras",
  "Seller Produk Digital Terverifikasi",
  "Pembeli & Kolektor Layanan",
  "Terbuka untuk kolaborasi",
];

const SECTION_META: Record<EditSection, { title: string; subtitle: string }> = {
  profil: {
    title: "Edit Profil Teras",
    subtitle: "Atur identitas publik, foto, username, dan bio Anda.",
  },
  security: {
    title: "Keamanan & Konfigurasi Akun",
    subtitle: "Login, kata sandi, sesi aktif, privasi sosial, dan perlindungan data.",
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

function evaluatePasswordStrength(pw: string): { label: string; score: number } {
  if (!pw) return { label: "Belum diisi", score: 0 };
  let score = 1;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { label: "Lemah", score };
  if (score === 2) return { label: "Cukup", score };
  if (score === 3) return { label: "Bagus", score };
  return { label: "Kuat", score };
}

function mentionScopeLabel(scope: MentionScope): string {
  if (scope === "followers") return "Pengikut saja";
  if (scope === "nobody") return "Tidak ada";
  return "Semua orang";
}

function messageScopeLabel(scope: MessageScope): string {
  return scope === "trusted" ? "Toko & Pengikut" : "Semua orang";
}

/**
 * Halaman Pengaturan Teras Sosial & Ebrystore:
 * - Kartu Identitas + tombol ke Studio Edit Profil Teras Advanced (`?edit=profil`)
 * - Bagian Keamanan: 1 pilihan terpadu ("Keamanan & Konfigurasi Akun") yang membuka
 *   Pusat Keamanan & Akun lengkap berstandar sosial media (Login, Sandi, 2FA/OTP,
 *   Sesi Perangkat, Privasi Sosial, Kontrol Sebutan/Pesan, Detail Pribadi, Data Akun).
 * - Aktivitas Saya, Preferensi Aplikasi Monokrom, dan Keluar dari Akun.
 */
export default function SettingsScreen() {
  const { colors, isDark, toggleTheme } = useTheme();
  const params = useLocalSearchParams<{ edit?: string }>();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const clearSession = useSessionStore((s) => s.clearSession);
  const queryClient = useQueryClient();

  const cardGlass = useMemo(() => iosGlassStyle(isDark, "card"), [isDark]);

  const initialEdit: EditSection | null =
    params.edit === "profil" ||
    params.edit === "security" ||
    params.edit === "name" ||
    params.edit === "phone" ||
    params.edit === "password"
      ? params.edit
      : null;

  const [activeEdit, setActiveEdit] = useState<EditSection | null>(initialEdit);
  const [returnToSecurity, setReturnToSecurity] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(true);
  const soundEnabled = useSoundPrefStore((s) => s.enabled);

  const [secPrefs, setSecPrefs] = useState<SocialSecurityPrefs>(DEFAULT_SECURITY_PREFS);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [optimisticBannerUrl, setOptimisticBannerUrl] = useState<string | null | undefined>(
    undefined,
  );
  const editCoverGradId = `editCov_${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    if (initialEdit) {
      setActiveEdit(initialEdit);
    }
  }, [initialEdit]);

  // Muat preferensi keamanan & privasi sosial per akun (SecureStore di native, sessionStorage di web)
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const storageKey = `teras_security_prefs_v1.${userId.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const loadPref = async (): Promise<string | null> => {
      try {
        if (Platform.OS === "web") {
          const g = globalThis as { sessionStorage?: { getItem(k: string): string | null } };
          return g.sessionStorage?.getItem(storageKey) ?? null;
        }
        return await SecureStore.getItemAsync(storageKey);
      } catch {
        return null;
      }
    };
    void loadPref().then((raw: string | null) => {
      if (!alive || !raw) return;
      try {
        const parsed = JSON.parse(raw) as Partial<SocialSecurityPrefs>;
        setSecPrefs({ ...DEFAULT_SECURITY_PREFS, ...parsed });
      } catch {
        // Abaikan JSON rusak
      }
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  function updateSecPref<K extends keyof SocialSecurityPrefs>(
    key: K,
    value: SocialSecurityPrefs[K],
    toastLabel?: string,
  ) {
    hapticTick();
    setSecPrefs((prev) => {
      const next = { ...prev, [key]: value };
      if (userId) {
        const storageKey = `teras_security_prefs_v1.${userId.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const serialized = JSON.stringify(next);
        if (Platform.OS === "web") {
          try {
            const g = globalThis as { sessionStorage?: { setItem(k: string, v: string): void } };
            g.sessionStorage?.setItem(storageKey, serialized);
          } catch {
            // Non-fatal
          }
        } else {
          void SecureStore.setItemAsync(storageKey, serialized).catch(() => {});
        }
      }
      return next;
    });
    if (toastLabel) flashCheckPill(toastLabel);
  }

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
    }) => {
      const pillId = startActionPill("Menyimpan perubahan...");
      try {
        await apiRequest("/v1/me/profile", { method: "PATCH", body: patch });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      hapticSuccess();
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      completeActionPill(pillId, "Pengaturan berhasil disimpan");
      if (activeEdit === "name" || activeEdit === "phone") {
        setActiveEdit(returnToSecurity ? "security" : null);
        setReturnToSecurity(false);
      } else if (activeEdit === "profil") {
        setActiveEdit(null);
      }
    },
    onError: (err) => appAlert("Gagal menyimpan", toSafeUiErrorMessage(err)),
  });

  const avatarMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(2 * 1024 * 1024);
      if (!picked) return null;
      const pillId = startActionPill("Mengunggah foto profil...");
      try {
        const res = (
          await apiRequest<{ path: string; avatarUrl: string | null }>("/v1/me/avatar", {
            method: "POST",
            body: { base64: picked.base64 },
          })
        ).data;
        return { res, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (out) => {
      if (!out) return;
      hapticSuccess();
      completeActionPill(out.pillId, "Foto profil diperbarui");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => appAlert("Gagal mengganti foto profil", toSafeUiErrorMessage(err)),
  });

  const bannerMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(2 * 1024 * 1024);
      if (!picked) return null;
      const pillId = startActionPill("Mengunggah gambar sampul...");
      try {
        const res = (
          await apiRequest<{ path: string; bannerUrl: string | null }>("/v1/me/banner", {
            method: "POST",
            body: { base64: picked.base64 },
          })
        ).data;
        return { res, localUri: picked.uri, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (out) => {
      if (!out) return;
      hapticSuccess();
      setOptimisticBannerUrl(out.res.bannerUrl ?? out.localUri);
      completeActionPill(out.pillId, "Sampul profil diperbarui");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
    },
    onError: (err) => appAlert("Gagal mengganti gambar sampul", toSafeUiErrorMessage(err)),
  });

  const removeBannerMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Menghapus gambar sampul...");
      try {
        await apiRequest("/v1/me/banner", { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      hapticSuccess();
      setOptimisticBannerUrl(null);
      completeActionPill(pillId, "Gambar sampul dihapus");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
    },
    onError: (err) => appAlert("Gagal menghapus gambar sampul", toSafeUiErrorMessage(err)),
  });

  const passwordMut = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 8) {
        throw new Error("Kata sandi baru minimal 8 karakter.");
      }
      if (newPassword !== confirmPassword) {
        throw new Error("Konfirmasi kata sandi tidak cocok.");
      }
      const pillId = startActionPill("Memperbarui kata sandi...");
      try {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      hapticSuccess();
      completeActionPill(pillId, "Kata sandi berhasil diperbarui");
      setNewPassword("");
      setConfirmPassword("");
      setActiveEdit(returnToSecurity ? "security" : null);
      setReturnToSecurity(false);
    },
    onError: (err) => appAlert("Gagal memperbarui sandi", toSafeUiErrorMessage(err)),
  });

  async function handleSignOutOtherDevices() {
    if (signingOutOthers) return;
    appAlert(
      "Keluar dari semua perangkat lain?",
      "Sesi login di browser atau HP lain akan segera dihentikan. Perangkat ini tetap masuk.",
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Keluar perangkat lain",
          style: "destructive",
          onPress: async () => {
            setSigningOutOthers(true);
            const pillId = startActionPill("Menghentikan sesi perangkat lain...");
            try {
              const { error } = await supabase.auth.signOut({ scope: "others" });
              if (error) throw error;
              hapticSuccess();
              completeActionPill(pillId, "Semua perangkat lain telah keluar");
            } catch (err) {
              failActionPill(pillId, toSafeUiErrorMessage(err));
            } finally {
              setSigningOutOthers(false);
            }
          },
        },
      ],
    );
  }

  function handleLogout() {
    openLogoutSheet({ redirectTo: "/(auth)/login" });
  }

  function handleHeaderBack() {
    hapticTick();
    if (activeEdit === "name" || activeEdit === "phone" || activeEdit === "password") {
      setActiveEdit(returnToSecurity ? "security" : null);
      setReturnToSecurity(false);
      return;
    }
    if (activeEdit) {
      setActiveEdit(null);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.navigate("/(buyer)/account");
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
            icon={<UserRound size={26} color={colors.foreground} />}
            title="Masuk untuk membuka pengaturan"
            description="Kelola profil Teras, keamanan akun, privasi sosial, dan preferensi notifikasi Anda."
          />
        </View>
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
  const canvasBg = isDark ? "#090A0D" : "#F2F3F7";
  const metaHeader = activeEdit ? SECTION_META[activeEdit] : null;

  // Hitung kelengkapan profil nyata untuk Studio Edit Profil Advanced
  const effectiveBannerUrl =
    optimisticBannerUrl !== undefined ? optimisticBannerUrl : (bootstrap?.user.bannerUrl ?? null);
  const cleanHandlePreview = handle.trim().replace(/^@/, "").toLowerCase();
  const handleValid =
    cleanHandlePreview.length === 0 || /^[a-z0-9._]{3,30}$/.test(cleanHandlePreview);
  const profileChecks = [
    Boolean(bootstrap?.user.avatarUrl),
    Boolean(effectiveBannerUrl),
    fullName.trim().length >= 2,
    cleanHandlePreview.length >= 3 && handleValid,
    bio.trim().length >= 6,
    phone.trim().length >= 9,
  ];
  const completionPct = Math.round(
    (profileChecks.filter(Boolean).length / profileChecks.length) * 100,
  );
  const pwStrength = evaluatePasswordStrength(newPassword);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: canvasBg }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header Bar `< Pengaturan` / Sub-halaman */}
        <View
          style={[
            styles.subHeader,
            { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={handleHeaderBack}
            style={[
              styles.backCircle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <ChevronLeft size={19} color={colors.foreground} />
          </Pressable>

          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]} numberOfLines={1}>
              {metaHeader ? metaHeader.title : "Pengaturan"}
            </Text>
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
              {metaHeader
                ? metaHeader.subtitle
                : "Profil Teras, keamanan akun, dan preferensi."}
            </Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {activeEdit === "profil" ? (
            /* ============================================================
             * STUDIO EDIT PROFIL TERAS ADVANCED (Live Preview + Completeness)
             * ============================================================ */
            <View style={{ gap: 16 }}>
              {/* Live Profile Preview Card */}
              <View style={[styles.previewCard, cardGlass]}>
                <View
                  style={[
                    styles.previewCover,
                    { backgroundColor: isDark ? "#1B1E26" : "#E9EDF2" },
                  ]}
                >
                  {effectiveBannerUrl ? (
                    <Image
                      source={{ uri: effectiveBannerUrl }}
                      style={StyleSheet.absoluteFillObject}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Svg
                      pointerEvents="none"
                      width="100%"
                      height="100%"
                      viewBox="0 0 380 110"
                      preserveAspectRatio="xMidYMid slice"
                      style={StyleSheet.absoluteFillObject}
                    >
                      <Defs>
                        <LinearGradient id={editCoverGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                          <Stop offset="0%" stopColor={isDark ? "#1C1F27" : "#ECEFF4"} />
                          <Stop offset="100%" stopColor={isDark ? "#14161D" : "#E1E6EE"} />
                        </LinearGradient>
                      </Defs>
                      <Rect x="0" y="0" width="380" height="110" fill={`url(#${editCoverGradId})`} />
                    </Svg>
                  )}
                  <View style={styles.previewLiveBadge}>
                    <Text style={styles.previewLiveText}>Pratinjau</Text>
                  </View>

                  <View
                    style={{
                      position: "absolute",
                      right: 10,
                      bottom: 10,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    {effectiveBannerUrl ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Hapus gambar sampul"
                        disabled={bannerMut.isPending || removeBannerMut.isPending}
                        onPress={() => removeBannerMut.mutate()}
                        style={({ pressed }) => ({
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: "rgba(10,12,16,0.62)",
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: "rgba(255,255,255,0.22)",
                          alignItems: "center",
                          justifyContent: "center",
                          opacity: pressed || removeBannerMut.isPending ? 0.65 : 1,
                        })}
                      >
                        {removeBannerMut.isPending ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Trash2 size={13} color="#FFFFFF" />
                        )}
                      </Pressable>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Unggah gambar sampul profil"
                      disabled={bannerMut.isPending || removeBannerMut.isPending}
                      onPress={() => bannerMut.mutate()}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        paddingHorizontal: 10,
                        height: 30,
                        borderRadius: 15,
                        backgroundColor: "rgba(10,12,16,0.66)",
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: "rgba(255,255,255,0.24)",
                        opacity: pressed || bannerMut.isPending ? 0.72 : 1,
                      })}
                    >
                      {bannerMut.isPending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Camera size={12.5} color="#FFFFFF" />
                      )}
                      <Text
                        style={{
                          fontFamily: FONTS.bodySemi,
                          fontSize: 11,
                          color: "#FFFFFF",
                        }}
                      >
                        {bannerMut.isPending
                          ? "Mengunggah..."
                          : effectiveBannerUrl
                            ? "Ganti sampul"
                            : "Tambah sampul"}
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.previewBody}>
                  <View style={styles.previewAvatarRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Ganti foto profil"
                      onPress={() => avatarMut.mutate()}
                      disabled={avatarMut.isPending}
                      style={[
                        styles.previewAvatarWrap,
                        { backgroundColor: colors.card, borderColor: colors.card },
                      ]}
                    >
                      <View style={[styles.previewAvatarInner, { backgroundColor: colors.surface }]}>
                        {avatarMut.isPending ? (
                          <ActivityIndicator color={colors.foreground} />
                        ) : bootstrap?.user.avatarUrl ? (
                          <Image
                            source={{ uri: bootstrap.user.avatarUrl }}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <Text style={[styles.previewAvatarInit, { color: colors.foreground }]}>
                            {(fullName.trim()[0] || displayName[0] || "T").toUpperCase()}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.previewCamPill,
                          { backgroundColor: colors.primary, borderColor: colors.card },
                        ]}
                      >
                        <Camera size={12} color={colors.primaryForeground} strokeWidth={2.4} />
                      </View>
                    </Pressable>

                    <Pressable
                      onPress={() => avatarMut.mutate()}
                      disabled={avatarMut.isPending}
                      style={({ pressed }) => [
                        styles.changePhotoBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          opacity: pressed || avatarMut.isPending ? 0.72 : 1,
                        },
                      ]}
                    >
                      <Camera size={13.5} color={colors.foreground} />
                      <Text style={[styles.changePhotoText, { color: colors.foreground }]}>
                        {avatarMut.isPending ? "Mengunggah..." : "Ganti Foto"}
                      </Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>
                    {fullName.trim() || "Nama Tampilan Anda"}
                  </Text>
                  <Text style={[styles.previewHandle, { color: colors.mutedForeground }]} numberOfLines={1}>
                    @{cleanHandlePreview || resolvedHandle}
                  </Text>
                  <Text
                    style={[
                      styles.previewBio,
                      { color: bio.trim() ? colors.foreground : colors.mutedForeground },
                    ]}
                    numberOfLines={3}
                  >
                    {bio.trim() || "Bio profil Teras Anda akan tampil di sini."}
                  </Text>

                  {/* Bar Kelengkapan Profil */}
                  <View style={[styles.completenessBox, { backgroundColor: colors.surface }]}>
                    <View style={styles.completenessHead}>
                      <Text style={[styles.completenessLbl, { color: colors.foreground }]}>
                        Kelengkapan Profil
                      </Text>
                      <Text
                        style={[
                          styles.completenessPct,
                          TYPOGRAPHY.tabular,
                          { color: colors.foreground },
                        ]}
                      >
                        {completionPct}%
                      </Text>
                    </View>
                    <View style={[styles.completenessTrack, { backgroundColor: colors.border }]}>
                      <View
                        style={[
                          styles.completenessFill,
                          {
                            width: `${completionPct}%`,
                            backgroundColor: colors.primary,
                          },
                        ]}
                      />
                    </View>
                  </View>
                </View>
              </View>

              {/* Seksi 1: Identitas Publik */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  IDENTITAS PUBLIK
                </Text>
                <View style={[styles.glassCard, cardGlass, { padding: 16, gap: 14 }]}>
                  <View style={styles.field}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                      Nama tampilan
                    </Text>
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      maxLength={60}
                      placeholder="Nama lengkap atau nama kreator"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.field}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                        Username
                      </Text>
                      <Text
                        style={[
                          styles.fieldHintInline,
                          { color: handleValid ? colors.mutedForeground : colors.destructive },
                        ]}
                      >
                        {handleValid
                          ? `app.ebrystore.my.id/u/${cleanHandlePreview || resolvedHandle}`
                          : "Hanya huruf kecil, angka, titik, garis bawah (min. 3)"}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.prefixInputBox,
                        {
                          backgroundColor: colors.surface,
                          borderColor: handleValid ? colors.border : colors.destructive,
                        },
                      ]}
                    >
                      <AtSign size={15} color={colors.mutedForeground} />
                      <TextInput
                        value={handle}
                        onChangeText={(t) => setHandle(t.replace(/\s+/g, ""))}
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={30}
                        placeholder="username_anda"
                        placeholderTextColor={colors.mutedForeground}
                        style={[styles.prefixTextInput, { color: colors.foreground }]}
                      />
                    </View>
                  </View>

                  <View style={styles.field}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                        Bio profil Teras
                      </Text>
                      <Text
                        style={[
                          styles.fieldHintInline,
                          TYPOGRAPHY.tabular,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {bio.length}/240
                      </Text>
                    </View>
                    <TextInput
                      value={bio}
                      onChangeText={setBio}
                      multiline
                      maxLength={240}
                      placeholder="Ceritakan singkat tentang Anda, toko, atau keahlian..."
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          minHeight: 90,
                          paddingTop: 11,
                          paddingBottom: 11,
                          textAlignVertical: "top",
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />

                    {/* Chip Inspirasi Bio Cepat */}
                    <View style={styles.bioChipWrap}>
                      {QUICK_BIO_CHIPS.map((chip) => {
                        const active = bio.trim() === chip;
                        return (
                          <Pressable
                            key={chip}
                            onPress={() => {
                              hapticTick();
                              setBio(chip);
                            }}
                            style={[
                              styles.bioChip,
                              {
                                backgroundColor: active ? colors.primary : colors.surface,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.bioChipText,
                                { color: active ? colors.primaryForeground : colors.mutedForeground },
                              ]}
                            >
                              {chip}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              </View>

              {/* Seksi 2: Kontak & Verifikasi */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  KONTAK &amp; VERIFIKASI
                </Text>
                <View style={[styles.glassCard, cardGlass, { padding: 16, gap: 14 }]}>
                  <View style={styles.field}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                      Nomor WhatsApp Transaksi
                    </Text>
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      placeholder="08xxxxxxxxxx"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                  </View>

                  <View
                    style={[
                      styles.lockedEmailBox,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Mail size={15} color={colors.mutedForeground} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.lockedEmailKicker, { color: colors.mutedForeground }]}>
                        Email Akun Terverifikasi
                      </Text>
                      <Text
                        style={[styles.lockedEmailVal, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {email}
                      </Text>
                    </View>
                    <Lock size={14} color={colors.mutedForeground} />
                  </View>
                </View>
              </View>

              {/* Aksi Simpan */}
              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={handleHeaderBack}
                  style={[styles.cancelBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                    Batal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={patchProfileMut.isPending || fullName.trim().length < 2 || !handleValid}
                  onPress={() => {
                    hapticLight();
                    patchProfileMut.mutate({
                      fullName: fullName.trim(),
                      ...(cleanHandlePreview.length >= 3 ? { handle: cleanHandlePreview } : {}),
                      bio: bio.trim(),
                      ...(phone.trim().length >= 9 ? { phone: phone.trim() } : {}),
                    });
                  }}
                  style={({ pressed }) => [
                    styles.saveBtn,
                    {
                      backgroundColor: colors.primary,
                      opacity:
                        patchProfileMut.isPending || fullName.trim().length < 2 || !handleValid
                          ? 0.45
                          : pressed
                            ? 0.88
                            : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: FONTS.bodyBold,
                      fontSize: 14,
                      color: colors.primaryForeground,
                    }}
                  >
                    {patchProfileMut.isPending ? "Menyimpan..." : "Simpan Perubahan"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : activeEdit === "security" ? (
            /* ============================================================
             * PUSAT KEAMANAN & KONFIGURASI AKUN (Standar Sosial Media / Meta Accounts Center)
             * ============================================================ */
            <View style={{ gap: 18 }}>
              {/* Kartu Status Perlindungan Akun (Permukaan Terang Bersih tanpa Blok Hitam) */}
              <View
                style={[
                  styles.secHeroCard,
                  cardGlass,
                  {
                    backgroundColor: isDark ? "#151821" : "#F8FAFC",
                    borderWidth: 1,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.secHeroTop}>
                  <View
                    style={[
                      styles.secHeroOrb,
                      {
                        backgroundColor: isDark
                          ? "rgba(45, 212, 191, 0.14)"
                          : "rgba(14, 124, 113, 0.10)",
                      },
                    ]}
                  >
                    <ShieldCheck
                      size={19}
                      color={isDark ? "#2DD4BF" : "#0E7C71"}
                      strokeWidth={2.2}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.secHeroTitle, { color: colors.foreground }]}>
                      Pusat Keamanan Akun
                    </Text>
                    <Text style={[styles.secHeroSub, { color: colors.mutedForeground }]}>
                      Kelola login, kata sandi, privasi sosial, dan kendali data akun Teras kamu.
                    </Text>
                  </View>
                </View>

                <View style={styles.secHeroChips}>
                  <View
                    style={[
                      styles.secStatusPill,
                      {
                        backgroundColor: isDark
                          ? "rgba(45, 212, 191, 0.12)"
                          : "rgba(14, 124, 113, 0.08)",
                      },
                    ]}
                  >
                    <CheckCircle2 size={12} color={isDark ? "#2DD4BF" : "#0E7C71"} />
                    <Text
                      style={[
                        styles.secStatusPillText,
                        { color: isDark ? "#2DD4BF" : "#0E7C71" },
                      ]}
                    >
                      Email Terverifikasi
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.secStatusPill,
                      {
                        backgroundColor: isDark
                          ? "rgba(45, 212, 191, 0.12)"
                          : "rgba(14, 124, 113, 0.08)",
                      },
                    ]}
                  >
                    <CheckCircle2 size={12} color={isDark ? "#2DD4BF" : "#0E7C71"} />
                    <Text
                      style={[
                        styles.secStatusPillText,
                        { color: isDark ? "#2DD4BF" : "#0E7C71" },
                      ]}
                    >
                      OTP Aktif
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.secStatusPill,
                      {
                        backgroundColor: isDark
                          ? "rgba(255,255,255,0.08)"
                          : "#EEF1F5",
                      },
                    ]}
                  >
                    <ShieldCheck size={12} color={colors.foreground} />
                    <Text style={[styles.secStatusPillText, { color: colors.foreground }]}>
                      {secPrefs.privateAccount ? "Akun Privat" : "Akun Publik"}
                    </Text>
                  </View>
                </View>
              </View>

              {/* 1. LOGIN & KEAMANAN */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  LOGIN &amp; KEAMANAN
                </Text>
                <View style={[styles.glassCard, cardGlass]}>
                  <MenuRow
                    chipBg={chipBg}
                    icon={<KeyRound size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Ubah kata sandi"
                    hint="Ganti kata sandi secara berkala untuk keamanan akun"
                    onPress={() => {
                      hapticTick();
                      setReturnToSecurity(true);
                      setActiveEdit("password");
                    }}
                  />
                  <MenuRow
                    chipBg={chipBg}
                    icon={<ShieldCheck size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Verifikasi 2 langkah (OTP)"
                    hint="Aktif otomatis via WhatsApp & Email Ebrystore saat verifikasi"
                    onPress={() =>
                      appAlert(
                        "Verifikasi 2 Langkah & OTP",
                        "Setiap pendaftaran, pemulihan akun, dan aksi sensitif di Ebrystore & Teras Sosial dilindungi kode OTP resmi melalui WhatsApp dan Email terdaftar Anda.",
                      )
                    }
                  />
                  <MenuRow
                    chipBg={chipBg}
                    icon={<Smartphone size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Perangkat & sesi aktif"
                    hint={
                      signingOutOthers
                        ? "Menghentikan sesi perangkat lain..."
                        : `Aktif di ${Platform.OS === "web" ? "Browser Web" : "Aplikasi Mobile"} · Ketuk untuk keluar perangkat lain`
                    }
                    onPress={() => void handleSignOutOtherDevices()}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Bell size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Peringatan login baru"
                    hint="Beritahu saat akun masuk dari perangkat atau lokasi baru"
                    value={secPrefs.loginAlerts}
                    onChange={(v) =>
                      updateSecPref("loginAlerts", v, v ? "Peringatan login aktif" : "Peringatan login dimatikan")
                    }
                    last
                  />
                </View>
              </View>

              {/* 2. PRIVASI SOSIAL (Standar Instagram / Facebook / Threads) */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  PRIVASI SOSIAL
                </Text>
                <View style={[styles.glassCard, cardGlass]}>
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Globe size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Status aktivitas (Online)"
                    hint="Tampilkan indikator aktif pada profil dan obrolan Teras"
                    value={secPrefs.onlineVisible}
                    onChange={(v) =>
                      updateSecPref("onlineVisible", v, v ? "Status online ditampilkan" : "Status online disembunyikan")
                    }
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<Lock size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Mode akun privat"
                    hint="Batasi interaksi Story dan balasan hanya untuk pengikut Anda"
                    value={secPrefs.privateAccount}
                    onChange={(v) =>
                      updateSecPref("privateAccount", v, v ? "Mode privat diaktifkan" : "Akun kembali publik")
                    }
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<AtSign size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Siapa yang dapat menyebut (@mention)"
                    value={mentionScopeLabel(secPrefs.mentionScope)}
                    onPress={() => {
                      const order: MentionScope[] = ["everyone", "followers", "nobody"];
                      const next =
                        order[(order.indexOf(secPrefs.mentionScope) + 1) % order.length]!;
                      updateSecPref("mentionScope", next, `Sebutan: ${mentionScopeLabel(next)}`);
                    }}
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<MessageCircle size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Kontrol pesan masuk"
                    value={messageScopeLabel(secPrefs.messageScope)}
                    onPress={() => {
                      const next: MessageScope =
                        secPrefs.messageScope === "everyone" ? "trusted" : "everyone";
                      updateSecPref("messageScope", next, `Pesan masuk: ${messageScopeLabel(next)}`);
                    }}
                  />
                  <SwitchRow
                    chipBg={chipBg}
                    icon={<UserCheck size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Laporan dibaca pesan"
                    hint="Izinkan lawan bicara melihat tanda centang biru saat pesan dibaca"
                    value={secPrefs.readReceipts}
                    onChange={(v) =>
                      updateSecPref("readReceipts", v, v ? "Laporan dibaca aktif" : "Laporan dibaca nonaktif")
                    }
                  />
                  <MenuRow
                    chipBg={chipBg}
                    icon={<Ban size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Akun diblokir & dibisukan"
                    hint="Belum ada akun yang Anda blokir saat ini"
                    onPress={() =>
                      appAlert(
                        "Akun Diblokir & Dibisukan",
                        "Daftar akun yang Anda blokir atau bisukan akan tampil di sini. Anda dapat memblokir atau melaporkan pengguna langsung dari menu profil atau obrolan.",
                      )
                    }
                    last
                  />
                </View>
              </View>

              {/* 3. DETAIL PRIBADI & KEPEMILIKAN AKUN */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  DETAIL PRIBADI &amp; DATA AKUN
                </Text>
                <View style={[styles.glassCard, cardGlass]}>
                  <InfoRow
                    chipBg={chipBg}
                    icon={<UserRound size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Nama untuk transaksi"
                    value={bootstrap?.user.fullName || "Tambahkan nama"}
                    onPress={() => {
                      hapticTick();
                      setReturnToSecurity(true);
                      setActiveEdit("name");
                    }}
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<Phone size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Nomor WhatsApp"
                    value={bootstrap?.user.phone || "Tambahkan nomor"}
                    onPress={() => {
                      hapticTick();
                      setReturnToSecurity(true);
                      setActiveEdit("phone");
                    }}
                  />
                  <InfoRow
                    chipBg={chipBg}
                    icon={<Mail size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Email login"
                    value={email}
                    trailing={<Lock size={15} color={colors.mutedForeground} />}
                  />
                  <MenuRow
                    chipBg={chipBg}
                    icon={<ShieldAlert size={17} color={colors.foreground} strokeWidth={1.9} />}
                    label="Pusat keamanan & laporkan masalah"
                    hint="Hubungi tim keamanan Ebrystore bila menemukan aktivitas mencurigakan"
                    onPress={() => router.push("/help" as never)}
                  />
                  <MenuRow
                    chipBg={colors.destructiveSoft}
                    icon={<Trash2 size={17} color={colors.destructive} strokeWidth={1.9} />}
                    label="Nonaktifkan atau hapus akun"
                    hint="Ajukan penutupan akun permanen sesuai kebijakan data Ebrystore"
                    danger
                    onPress={() =>
                      appAlert(
                        "Ajukan Penutupan Akun?",
                        "Pastikan tidak ada pesanan aktif maupun saldo tersisa sebelum mengajukan penghapusan akun melalui Pusat Bantuan resmi.",
                        [
                          { text: "Batal", style: "cancel" },
                          {
                            text: "Buka Pusat Bantuan",
                            style: "destructive",
                            onPress: () => router.push("/help" as never),
                          },
                        ],
                      )
                    }
                    last
                  />
                </View>
              </View>
            </View>
          ) : activeEdit === "name" || activeEdit === "phone" ? (
            <View style={{ gap: 14 }}>
              <View style={[styles.glassCard, cardGlass, { padding: 16, gap: 6 }]}>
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
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      color: colors.foreground,
                    },
                  ]}
                />
              </View>

              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={handleHeaderBack}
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
                  style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: colors.primaryForeground }}>
                    {patchProfileMut.isPending ? "Menyimpan..." : "Simpan perubahan"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : activeEdit === "password" ? (
            <View style={{ gap: 14 }}>
              <View style={[styles.glassCard, cardGlass, { padding: 16, gap: 12 }]}>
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
                          backgroundColor: colors.surface,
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

                  {/* Indikator Kekuatan Sandi */}
                  {newPassword.length > 0 ? (
                    <View style={styles.pwStrengthWrap}>
                      <View style={styles.pwBarsRow}>
                        {[1, 2, 3, 4].map((step) => (
                          <View
                            key={step}
                            style={[
                              styles.pwBar,
                              {
                                backgroundColor:
                                  pwStrength.score >= step ? colors.primary : colors.border,
                              },
                            ]}
                          />
                        ))}
                      </View>
                      <Text style={[styles.pwStrengthLabel, { color: colors.mutedForeground }]}>
                        Kekuatan: {pwStrength.label}
                      </Text>
                    </View>
                  ) : null}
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
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  {confirmPassword.length > 0 && confirmPassword === newPassword ? (
                    <View style={styles.pwMatchRow}>
                      <Check size={13} color={colors.successText} strokeWidth={2.5} />
                      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: colors.successText }}>
                        Kata sandi cocok
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.inlineBtns}>
                <Pressable
                  onPress={handleHeaderBack}
                  style={[styles.cancelBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14, color: colors.foreground }}>
                    Batal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={passwordMut.isPending}
                  onPress={() => passwordMut.mutate()}
                  style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: colors.primaryForeground }}>
                    {passwordMut.isPending ? "Memperbarui..." : "Perbarui kata sandi"}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            /* ============================================================
             * HALAMAN UTAMA PENGATURAN (1 Pilihan Keamanan Terpadu!)
             * ============================================================ */
            <>
              {/* 1. Kartu Identitas Teras */}
              <View style={[styles.glassCard, cardGlass]}>
                <View style={styles.accountTop}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ganti foto profil"
                    onPress={() => avatarMut.mutate()}
                    disabled={avatarMut.isPending}
                    style={[styles.avatar, { backgroundColor: colors.surface }]}
                  >
                    {avatarMut.isPending ? (
                      <ActivityIndicator color={colors.foreground} />
                    ) : bootstrap?.user.avatarUrl ? (
                      <Image
                        source={{ uri: bootstrap.user.avatarUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                        cachePolicy="memory-disk"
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
                    onPress={() => {
                      hapticTick();
                      setActiveEdit("profil");
                    }}
                    style={({ pressed }) => [
                      styles.editProfilePill,
                      {
                        backgroundColor: colors.primary,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Pencil size={12.5} color={colors.primaryForeground} />
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: colors.primaryForeground }}>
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

              {/* 2. KEAMANAN: 1 PILIHAN TUNGGAL TERPADU (Standar Pusat Akun Sosial Media) */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  KEAMANAN
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Buka Keamanan dan Konfigurasi Akun"
                  onPress={() => {
                    hapticLight();
                    setActiveEdit("security");
                  }}
                  style={({ pressed }) => [
                    styles.securityGatewayCard,
                    cardGlass,
                    pressed && { opacity: 0.86, transform: [{ scale: 0.99 }] },
                  ]}
                >
                  <View style={[styles.securityGatewayOrb, { backgroundColor: colors.primary }]}>
                    <ShieldCheck size={20} color={colors.primaryForeground} strokeWidth={2.2} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={[styles.securityGatewayTitle, { color: colors.foreground }]}>
                      Keamanan &amp; Konfigurasi Akun
                    </Text>
                    <Text
                      style={[styles.securityGatewaySub, { color: colors.mutedForeground }]}
                      numberOfLines={2}
                    >
                      Kata sandi, verifikasi 2 langkah, perangkat aktif, privasi sosial, blokir &amp; data akun
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.mutedForeground} />
                </Pressable>
              </View>

              {/* 3. AKTIVITAS SAYA */}
              <View style={styles.groupWrap}>
                <View style={styles.groupHeadRow}>
                  <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                    AKTIVITAS SAYA
                  </Text>
                  <Pressable
                    onPress={() => router.navigate("/(buyer)/teras")}
                    style={{ flexDirection: "row", alignItems: "center", gap: 2 }}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.foreground }}>
                      Beranda Teras
                    </Text>
                    <ChevronRight size={14} color={colors.foreground} />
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
                    label="Dompet"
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

              {/* 4. PREFERENSI & NOTIFIKASI */}
              <View style={styles.groupWrap}>
                <Text style={[styles.groupTitle, { color: colors.mutedForeground }]}>
                  PREFERENSI &amp; NOTIFIKASI
                </Text>
                <View style={[styles.glassCard, cardGlass]}>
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
                    hint="Kirim status bayar dan SN/produk digital ke WhatsApp"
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
                    onChange={(v) => {
                      hapticTick();
                      setPushEnabled(v);
                      flashCheckPill(v ? "Push notifikasi aktif" : "Push notifikasi dimatikan");
                    }}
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
                    hint="Bunyi chime saat notifikasi masuk atau pembayaran berhasil"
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
                    onChange={() => {
                      hapticTick();
                      toggleTheme();
                    }}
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

              {/* 5. Keluar dari Akun */}
              <View style={[styles.glassCard, cardGlass]}>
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
  danger = false,
  last = false,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  hint: string;
  onPress: () => void;
  danger?: boolean;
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
        <Text
          style={{
            fontFamily: FONTS.bodySemi,
            fontSize: 14,
            color: danger ? colors.destructive : colors.foreground,
          }}
        >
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
  last = false,
}: {
  chipBg: string;
  icon: React.ReactNode;
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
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
  const { colors, isDark } = useTheme();
  const glass = useMemo(() => iosGlassStyle(isDark, "card"), [isDark]);
  return (
    <Pressable
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [
        styles.activityTile,
        glass,
        pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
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
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 19.5,
    letterSpacing: -0.4,
  },
  headerSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: 1,
  },
  content: {
    padding: 14,
    gap: 16,
    paddingBottom: 42,
  },
  glassCard: {
    borderRadius: 20,
    overflow: "hidden",
  },
  /* Security Single Gateway Card */
  securityGatewayCard: {
    borderRadius: 22,
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  securityGatewayOrb: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  securityGatewayTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  securityGatewaySub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  /* Security Center Hero */
  secHeroCard: {
    borderRadius: 22,
    padding: 16,
    gap: 14,
  },
  secHeroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  secHeroOrb: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  secHeroTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  secHeroSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: "rgba(255,255,255,0.75)",
  },
  secHeroChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  secStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  secStatusPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    color: "#FFFFFF",
  },
  /* Advanced Edit Profile Preview */
  previewCard: {
    borderRadius: 22,
    overflow: "hidden",
  },
  previewCover: {
    height: 92,
    backgroundColor: "#111418",
    position: "relative",
    justifyContent: "flex-start",
    alignItems: "flex-end",
    padding: 10,
  },
  previewLiveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(17,20,24,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  previewLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#34D399",
  },
  previewLiveText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10.5,
    color: "#FFFFFF",
  },
  previewBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 4,
  },
  previewAvatarRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: -36,
    marginBottom: 8,
  },
  previewAvatarWrap: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 3.5,
    position: "relative",
  },
  previewAvatarInner: {
    width: "100%",
    height: "100%",
    borderRadius: 36,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  previewAvatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 26,
  },
  previewCamPill: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  changePhotoBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  changePhotoText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  previewName: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  previewHandle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  previewBio: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  completenessBox: {
    marginTop: 10,
    borderRadius: 14,
    padding: 11,
    gap: 6,
  },
  completenessHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  completenessLbl: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  completenessPct: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  completenessTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  completenessFill: {
    height: "100%",
    borderRadius: 3,
  },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  fieldHintInline: {
    fontFamily: FONTS.body,
    fontSize: 11,
    flexShrink: 1,
  },
  prefixInputBox: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  prefixTextInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14.5,
    paddingVertical: 10,
  },
  bioChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  bioChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bioChipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  lockedEmailBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  lockedEmailKicker: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  lockedEmailVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  pwStrengthWrap: {
    gap: 4,
    marginTop: 4,
  },
  pwBarsRow: {
    flexDirection: "row",
    gap: 5,
  },
  pwBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  pwStrengthLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  pwMatchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  /* Standard Settings Cards */
  accountTop: {
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 50,
    height: 50,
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
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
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
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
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
    width: 34,
    height: 34,
    borderRadius: 11,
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
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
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
    minHeight: 48,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    flex: 1.4,
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});
