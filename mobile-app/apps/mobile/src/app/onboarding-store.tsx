import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useIsFetching, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  Mail,
  Phone,
  RefreshCw,
  Store,
  TriangleAlert,
} from "lucide-react-native";
import { toSafeUiErrorMessage, type UserBootstrapDTO } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "../components/BrandMarks";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { SignInGate } from "../components/SignInGate";
import { ErrorState } from "../components/States";
import { showToast } from "../components/FeedbackHost";
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "../services/haptics";

type StoreInfo = NonNullable<UserBootstrapDTO["store"]>;
type Step = 1 | 2;

type ApplyErrors = {
  name?: string;
  slug?: string;
  contactPhone?: string;
  contactEmail?: string;
};

type ApplyResult = {
  store_id?: string;
  status?: string;
  duplicate?: boolean;
  reapplied?: boolean;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SELLER_TERMS = [
  "Setiap pengajuan ditinjau admin sebelum toko aktif.",
  "Produk digital dan jasa dimoderasi sebelum tayang di katalog.",
  "Dana pesanan dicatat di saldo toko dan dilepas setelah pembeli mengonfirmasi penerimaan, lalu dapat ditarik ke rekening.",
  "Transaksi dan komunikasi dengan pembeli wajib berlangsung di dalam Ebrystore.",
  "Produk harus legal, orisinal, dan siap diakses pembeli. Logo, banner, dan rekening pencairan dilengkapi setelah toko aktif.",
] as const;

const TIMELINE = [
  { title: "Profil dikirim", detail: "Pengajuan sudah masuk ke antrean peninjauan admin." },
  { title: "Ditinjau admin", detail: "Tim memeriksa kelengkapan identitas dan kontak toko." },
  { title: "Toko aktif", detail: "Dashboard seller terbuka penuh setelah disetujui." },
] as const;

const QUICK_DESC_PRESETS = [
  {
    label: "Produk Digital",
    text: "Menyediakan aset digital siap pakai, template produktivitas, dan pengiriman otomatis 24 jam.",
  },
  {
    label: "Jasa Kreatif",
    text: "Melayani jasa desain grafis, UI/UX, dan editing profesional dengan sistem revisi terukur.",
  },
  {
    label: "E-Book & Modul",
    text: "Koleksi modul belajar, e-book praktis, dan panduan skill digital terverifikasi.",
  },
  {
    label: "Lisensi & Utilitas",
    text: "Produk perangkat lunak orisinal, preset, dan utilitas kreatif siap unduh instan.",
  },
] as const;

const PROVISION_STEPS = [
  "Memvalidasi nama dan alamat URL toko",
  "Menyiapkan ruang saldo dan rekber otomatis",
  "Mengirim data pengajuan ke panel peninjauan",
] as const;

function slugifyStoreName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function formatStoreDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function goBackSafe() {
  if (router.canGoBack()) router.back();
  else router.replace("/(buyer)/teras" as never);
}

/**
 * Splash Loading bersih mengikuti tema aktif (Light-first `#FFFFFF` / Dark `#0A0A0A`):
 * tanpa latar gelap paksaan, tanpa glow radial, tanpa cincin dekoratif.
 */
function SellerStudioSplash({
  mode,
  storeName,
}: {
  mode: "boot" | "submitting";
  storeName?: string;
}) {
  const { colors } = useTheme();
  const barAnim = useRef(new Animated.Value(0)).current;
  const [activePhase, setActivePhase] = useState(0);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(barAnim, {
        toValue: 1,
        duration: 1300,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [barAnim]);

  useEffect(() => {
    if (mode !== "submitting") return;
    setActivePhase(0);
    const t1 = setTimeout(() => setActivePhase(1), 650);
    const t2 = setTimeout(() => setActivePhase(2), 1350);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [mode]);

  const barTranslate = barAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-90, 200],
  });

  return (
    <View style={[styles.splashRoot, { backgroundColor: colors.terasCanvas }]}>
      <View style={styles.splashContent}>
        <View
          style={[
            styles.splashLogoBox,
            { backgroundColor: colors.primary },
          ]}
        >
          <TerasMark size={24} color={colors.primaryForeground} />
        </View>

        <View style={{ alignItems: "center", gap: 6 }}>
          <Text style={[styles.splashTitle, { color: colors.foreground }]}>
            {mode === "submitting"
              ? storeName
                ? `Mendaftarkan ${storeName}`
                : "Mengirim pengajuan toko"
              : "Menyiapkan halaman toko"}
          </Text>
          <Text style={[styles.splashSub, { color: colors.mutedForeground }]}>
            {mode === "submitting"
              ? "Mohon tunggu sebentar, sistem sedang memproses profil toko Anda."
              : "Memeriksa status kepemilikan toko dan data akun Anda."}
          </Text>
        </View>

        <View style={[styles.splashBarTrack, { backgroundColor: colors.surface }]}>
          <Animated.View
            style={[
              styles.splashBarFill,
              { backgroundColor: colors.primary, transform: [{ translateX: barTranslate }] },
            ]}
          />
        </View>

        {mode === "submitting" ? (
          <View
            style={[
              styles.splashStepsBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {PROVISION_STEPS.map((label, idx) => {
              const done = idx < activePhase;
              const current = idx === activePhase;
              return (
                <View key={label} style={styles.splashStepRow}>
                  <View
                    style={[
                      styles.splashStepDot,
                      done
                        ? { backgroundColor: colors.primary }
                        : current
                          ? { backgroundColor: colors.card, borderColor: colors.primary, borderWidth: 1.5 }
                          : { backgroundColor: colors.border },
                    ]}
                  >
                    {done ? (
                      <Check size={11} color={colors.primaryForeground} strokeWidth={3} />
                    ) : current ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.splashStepText,
                      { color: done || current ? colors.foreground : colors.mutedForeground },
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Halaman Buka Toko bertema Clean Light-First SaaS (selaras DESIGN.md & Anti-Slop):
 * - Navbar Teras Sosial di atas + Splash loading bersih mengikuti tema
 * - Header editorial bersih tanpa kotak gelap AI-slop, tanpa eyebrow pill, tanpa glow
 * - Stepper garis progres 2 langkah, kartu pratinjau etalase solid dengan border tipis 1px,
 *   dan kontrol form bersih yang patuh kontras WCAG AA di mode Terang maupun Gelap.
 */
export default function OnboardingStoreScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const bootstrapFetching = useIsFetching({ queryKey: ["bootstrap"] }) > 0;

  const [bootSplashDone, setBootSplashDone] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [reapplying, setReapplying] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManual, setSlugManual] = useState(false);
  const [description, setDescription] = useState("");
  const [contactPhone, setContactPhone] = useState(bootstrap?.user.phone ?? "");
  const [contactEmail, setContactEmail] = useState(bootstrap?.user.email ?? "");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [slugTakenFor, setSlugTakenFor] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const phoneEdited = useRef(false);
  const emailEdited = useRef(false);
  const nameRef = useRef<TextInput>(null);
  const slugRef = useRef<TextInput>(null);
  const descRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);

  useEffect(() => {
    const t = setTimeout(() => setBootSplashDone(true), 420);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const phone = bootstrap?.user.phone;
    if (phone && !phoneEdited.current) setContactPhone(phone);
    const email = bootstrap?.user.email;
    if (email && !emailEdited.current) setContactEmail(email);
  }, [bootstrap?.user.phone, bootstrap?.user.email]);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const b = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  const effectiveSlug = useMemo(
    () => (slugManual ? slug.trim().toLowerCase() : slugifyStoreName(name)),
    [slugManual, slug, name],
  );

  const validationErrors = useMemo<ApplyErrors>(() => {
    const next: ApplyErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 3) {
      next.name = "Nama toko minimal 3 karakter.";
    }
    if (slugManual || trimmedName.length >= 3) {
      if (effectiveSlug.length < 3) {
        next.slug = slugManual
          ? "Alamat URL minimal 3 karakter."
          : "Nama ini belum menghasilkan alamat URL. Ketik alamat sendiri di kolom URL.";
      } else if (!SLUG_RE.test(effectiveSlug)) {
        next.slug = "Gunakan huruf kecil, angka, dan tanda hubung (-) tanpa spasi.";
      } else if (slugTakenFor && slugTakenFor === effectiveSlug) {
        next.slug = "Alamat URL ini sudah dipakai toko lain. Pilih alamat yang berbeda.";
      }
    }
    const cleanPhone = contactPhone.trim();
    if (cleanPhone.length > 0 && cleanPhone.replace(/\D/g, "").length < 8) {
      next.contactPhone = "Masukkan nomor WhatsApp yang valid (minimal 8 digit).";
    }
    const cleanEmail = contactEmail.trim();
    if (cleanEmail.length > 0 && !EMAIL_RE.test(cleanEmail)) {
      next.contactEmail = "Masukkan alamat email dengan format nama@domain.com.";
    }
    return next;
  }, [name, slugManual, effectiveSlug, slugTakenFor, contactPhone, contactEmail]);

  const showError = (field: keyof ApplyErrors) =>
    submitted || touched[field] ? validationErrors[field] : undefined;

  const existingStore = bootstrap?.store ?? null;
  const showForm = !existingStore || (existingStore.status === "rejected" && reapplying);

  const resetForm = useCallback(() => {
    setStep(1);
    setReapplying(false);
    setSubmitted(false);
    setTouched({});
    setSlugTakenFor(null);
  }, []);

  const applyMut = useMutation({
    mutationFn: async () =>
      (
        await apiRequest<ApplyResult>("/v1/me/onboarding-store", {
          method: "POST",
          body: {
            name: name.trim(),
            slug: effectiveSlug,
            description: description.trim() || undefined,
            contactPhone: contactPhone.trim() || undefined,
            contactEmail: contactEmail.trim() || undefined,
          },
        })
      ).data,
    onSuccess: async (res) => {
      hapticSuccess();
      if (res?.status === "active") {
        showToast({
          title: "Toko langsung aktif",
          message: "Dashboard seller sudah bisa dipakai untuk mengelola katalog.",
          kind: "success",
        });
        await queryClient.refetchQueries({ queryKey: ["bootstrap"] });
        router.replace("/(seller)");
        return;
      }
      if (res?.reapplied) {
        showToast({
          title: "Pengajuan ulang terkirim",
          message: "Pengajuan ulang berhasil dikirim untuk ditinjau.",
          kind: "success",
        });
        setReapplying(false);
      } else if (res?.duplicate) {
        showToast({
          title: "Pengajuan sudah tercatat",
          message: "Akun ini sudah memiliki pengajuan toko. Status terbaru ditampilkan di sini.",
          kind: "info",
        });
      } else {
        showToast({
          title: "Pengajuan toko terkirim",
          message: "Profil toko Anda masuk ke antrean peninjauan admin.",
          kind: "success",
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      resetForm();
    },
    onError: (err) => {
      hapticError();
      const message = toSafeUiErrorMessage(err);
      if (/SLUG_TAKEN|sudah dipakai toko lain/i.test(message)) {
        setSlugTakenFor(effectiveSlug);
        setStep(1);
        setSubmitted(true);
        setTimeout(() => slugRef.current?.focus(), 120);
      }
      showToast({ title: "Pengajuan gagal", message, kind: "error" });
    },
  });

  function validateStepOne(): boolean {
    setTouched((p) => ({ ...p, name: true, slug: true }));
    if (validationErrors.name) {
      nameRef.current?.focus();
      return false;
    }
    if (validationErrors.slug) {
      slugRef.current?.focus();
      return false;
    }
    return true;
  }

  function goToStep(target: Step) {
    if (target === step) return;
    if (target === 2 && !validateStepOne()) return;
    hapticTick();
    Keyboard.dismiss();
    setStep(target);
  }

  function handleSubmit() {
    if (applyMut.isPending) return;
    setSubmitted(true);
    if (validationErrors.name || validationErrors.slug) {
      setStep(1);
      hapticError();
      return;
    }
    if (validationErrors.contactPhone) {
      phoneRef.current?.focus();
      hapticError();
      return;
    }
    if (validationErrors.contactEmail) {
      emailRef.current?.focus();
      hapticError();
      return;
    }
    hapticLight();
    Keyboard.dismiss();
    applyMut.mutate();
  }

  function startReapply(store: StoreInfo) {
    hapticLight();
    setName(store.name);
    setSlug(store.slug);
    setSlugManual(true);
    setSlugTakenFor(null);
    setSubmitted(false);
    setTouched({});
    setStep(1);
    setReapplying(true);
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await queryClient.refetchQueries({ queryKey: ["bootstrap"] });
    } finally {
      setRefreshing(false);
    }
  }

  function handleHeaderBack() {
    if (showForm && step === 2) {
      setStep(1);
      return;
    }
    if (reapplying) {
      setReapplying(false);
      return;
    }
    goBackSafe();
  }

  const previewName = name.trim() || "Nama Toko Anda";
  const previewSlug = effectiveSlug || "nama-toko";
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "";

  const readiness = [
    { key: "name", label: "Nama", ok: name.trim().length >= 3 },
    {
      key: "url",
      label: "URL",
      ok: effectiveSlug.length >= 3 && !validationErrors.slug,
    },
    {
      key: "contact",
      label: "Kontak",
      ok:
        (contactPhone.trim().length > 0 && !validationErrors.contactPhone) ||
        (contactEmail.trim().length > 0 && !validationErrors.contactEmail),
    },
  ];
  const readyCount = readiness.filter((r) => r.ok).length;
  const bootstrapReady = Boolean(bootstrap);
  const canvasBg = isDark ? "#0A0B0E" : "#F7F8FA";
  const showBootSplash =
    Boolean(userId) && (!bootSplashDone || (!bootstrapReady && bootstrapFetching));

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      {/* Sub-bar navigasi lokal */}
      <View
        style={[
          styles.subBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={handleHeaderBack}
          hitSlop={6}
          style={({ pressed }) => [
            styles.subBackBtn,
            { backgroundColor: colors.surface, opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <ArrowLeft size={17} color={colors.foreground} strokeWidth={2.2} />
        </Pressable>

        <Text
          accessibilityRole="header"
          style={[styles.subBarTitle, { color: colors.foreground }]}
          numberOfLines={1}
        >
          {reapplying ? "Ajukan Ulang Toko" : existingStore ? "Status Toko" : "Buka Toko"}
        </Text>

        {userId && bootstrapReady && showForm ? (
          <Text style={[styles.stepCounter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            Langkah {step} dari 2
          </Text>
        ) : (
          <View style={{ width: 34 }} />
        )}
      </View>

      {!userId ? (
        <View style={{ flex: 1, backgroundColor: canvasBg, paddingBottom: 96 }}>
          <SignInGate
            icon={<Store size={26} color={colors.foreground} />}
            title="Masuk untuk membuka toko seller"
            description="Daftarkan toko Anda untuk menjual produk digital dan jasa ber-escrow di Ebrystore."
          />
          <PublicBottomNav active="none" />
        </View>
      ) : showBootSplash ? (
        <SellerStudioSplash mode="boot" />
      ) : !bootstrapReady ? (
        <ScrollView
          style={{ flex: 1, backgroundColor: canvasBg }}
          contentContainerStyle={styles.content}
        >
          <ErrorState
            title="Status toko belum termuat"
            description="Kami belum bisa memeriksa status toko Anda. Periksa koneksi lalu coba lagi."
            onRetry={() => void queryClient.refetchQueries({ queryKey: ["bootstrap"] })}
          />
        </ScrollView>
      ) : !showForm && existingStore ? (
        <View style={{ flex: 1, backgroundColor: canvasBg }}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[styles.content, { paddingBottom: 118 }]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                tintColor={colors.primary}
              />
            }
          >
            <StoreStatusView
              store={existingStore}
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              onReapply={() => startReapply(existingStore)}
            />
          </ScrollView>
          <PublicBottomNav active="none" />
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={0}
          style={{ flex: 1, backgroundColor: canvasBg }}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.column}>
              {/* 1. Header Editorial SaaS Bersih (Light-First, tanpa kotak gelap & tanpa glow) */}
              <View style={styles.introBlock}>
                <Text style={[styles.pageTitle, { color: colors.foreground }]}>
                  {reapplying ? "Perbaiki profil toko Anda" : "Buka toko di Ebrystore"}
                </Text>
                <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
                  Atur nama, alamat etalase, dan kontak operasional. Pendapatan penjualan tercatat
                  otomatis di saldo toko dan dapat ditarik ke rekening bank.
                </Text>
              </View>

              {/* 2. Stepper Garis Progres 2 Langkah (Bersih & Terstruktur) */}
              <View
                style={[
                  styles.stepperCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
                accessibilityRole="tablist"
              >
                {([1, 2] as const).map((n, idx) => {
                  const active = step === n;
                  const done = n === 1 && step === 2 && !validationErrors.name && !validationErrors.slug;
                  const label = n === 1 ? "Identitas toko" : "Kontak & kirim";
                  return (
                    <React.Fragment key={n}>
                      <Pressable
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Langkah ${n}: ${label}`}
                        onPress={() => goToStep(n)}
                        style={({ pressed }) => [
                          styles.stepItem,
                          pressed && { opacity: 0.72 },
                        ]}
                      >
                        <View
                          style={[
                            styles.stepCircle,
                            active || done
                              ? { backgroundColor: colors.primary, borderColor: colors.primary }
                              : { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                          ]}
                        >
                          {done ? (
                            <Check size={12} color={colors.primaryForeground} strokeWidth={2.8} />
                          ) : (
                            <Text
                              style={[
                                styles.stepCircleNum,
                                TYPOGRAPHY.tabular,
                                {
                                  color:
                                    active || done
                                      ? colors.primaryForeground
                                      : colors.mutedForeground,
                                },
                              ]}
                            >
                              {n}
                            </Text>
                          )}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.stepLabel,
                            {
                              color: active || done ? colors.foreground : colors.mutedForeground,
                              fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                            },
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                      {idx === 0 ? (
                        <View
                          style={[
                            styles.stepConnector,
                            { backgroundColor: step === 2 ? colors.primary : colors.border },
                          ]}
                        />
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </View>

              {reapplying && existingStore?.verificationNote ? (
                <View
                  style={[
                    styles.noteBox,
                    { backgroundColor: colors.destructiveSoft, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.noteBoxLabel, { color: colors.destructiveText }]}>
                    Catatan dari peninjau
                  </Text>
                  <Text style={[styles.noteBoxText, { color: colors.foreground }]}>
                    {existingStore.verificationNote}
                  </Text>
                </View>
              ) : null}

              {/* 3. Kartu Pratinjau Etalase Langsung (Permukaan Kertas Solid + Border 1px) */}
              <View
                style={[
                  styles.previewCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.previewTop}>
                  <View
                    style={[
                      styles.monogram,
                      {
                        backgroundColor: name.trim() ? colors.primary : colors.surface,
                        borderColor: colors.border,
                        borderWidth: name.trim() ? 0 : 1,
                      },
                    ]}
                  >
                    {initials ? (
                      <Text style={[styles.monogramText, { color: colors.primaryForeground }]}>
                        {initials}
                      </Text>
                    ) : (
                      <Store size={19} color={colors.mutedForeground} strokeWidth={1.9} />
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={[
                        styles.previewName,
                        { color: name.trim() ? colors.foreground : colors.mutedForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {previewName}
                    </Text>
                    <Text
                      style={[styles.previewUrl, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      ebrystore.my.id/toko/{previewSlug}
                    </Text>
                  </View>
                </View>

                <Text
                  style={[
                    styles.previewDesc,
                    { color: description.trim() ? colors.foreground : colors.mutedForeground },
                  ]}
                  numberOfLines={2}
                >
                  {description.trim() || "Deskripsi singkat etalase Anda akan tampil di sini."}
                </Text>

                <View style={[styles.readyRow, { borderTopColor: colors.border }]}>
                  <View style={styles.readyList}>
                    {readiness.map((r) => (
                      <View key={r.key} style={styles.readyInline}>
                        <View
                          style={[
                            styles.readyCheckDot,
                            {
                              backgroundColor: r.ok ? colors.primary : colors.surface,
                              borderColor: r.ok ? colors.primary : colors.borderStrong,
                            },
                          ]}
                        >
                          {r.ok ? (
                            <Check size={9.5} color={colors.primaryForeground} strokeWidth={3} />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.readyInlineText,
                            { color: r.ok ? colors.foreground : colors.mutedForeground },
                          ]}
                        >
                          {r.label}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <Text
                    style={[
                      styles.readyProgressText,
                      TYPOGRAPHY.tabular,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {readyCount}/3 siap
                  </Text>
                </View>
              </View>

              {/* 4. Form Step 1 atau Step 2 */}
              {step === 1 ? (
                <View
                  style={[
                    styles.sectionCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={{ gap: 3 }}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      Identitas toko
                    </Text>
                    <Text style={[styles.sectionDesc, { color: colors.mutedForeground }]}>
                      Nama dan alamat URL menjadi identitas publik etalase Anda di katalog.
                    </Text>
                  </View>

                  {/* Nama */}
                  <View style={styles.fieldWrap}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                        Nama toko <Text style={{ color: colors.destructiveText }}>*</Text>
                      </Text>
                      <Text
                        style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                      >
                        {name.length}/80
                      </Text>
                    </View>
                    <TextInput
                      ref={nameRef}
                      value={name}
                      maxLength={80}
                      onChangeText={setName}
                      onBlur={() => setTouched((p) => ({ ...p, name: true }))}
                      returnKeyType="next"
                      blurOnSubmit={false}
                      onSubmitEditing={() => slugRef.current?.focus()}
                      placeholder="Contoh: Studio Template Nusantara"
                      placeholderTextColor={colors.mutedForeground}
                      accessibilityLabel="Nama toko"
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.surface,
                          borderColor: showError("name") ? colors.destructive : colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    {showError("name") ? (
                      <Text style={[styles.errorText, { color: colors.destructiveText }]}>
                        {showError("name")}
                      </Text>
                    ) : (
                      <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                        Minimal 3 karakter. Hindari nama yang meniru merek pihak lain.
                      </Text>
                    )}
                  </View>

                  {/* Slug */}
                  <View style={styles.fieldWrap}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                        Alamat URL toko
                      </Text>
                      <Text
                        style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                      >
                        {effectiveSlug.length}/60
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.slugInputRow,
                        {
                          backgroundColor: colors.surface,
                          borderColor: showError("slug") ? colors.destructive : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.slugPrefixBox,
                          {
                            backgroundColor: isDark ? "#191B21" : "#EFF1F5",
                            borderRightColor: colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.slugPrefixText, { color: colors.mutedForeground }]}>
                          /toko/
                        </Text>
                      </View>
                      <TextInput
                        ref={slugRef}
                        value={slugManual ? slug : effectiveSlug}
                        maxLength={60}
                        autoCapitalize="none"
                        autoCorrect={false}
                        onChangeText={(txt) => {
                          setSlugManual(true);
                          setSlug(txt.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                        }}
                        onBlur={() => setTouched((p) => ({ ...p, slug: true }))}
                        returnKeyType="next"
                        blurOnSubmit={false}
                        onSubmitEditing={() => descRef.current?.focus()}
                        placeholder="studio-template-nusantara"
                        placeholderTextColor={colors.mutedForeground}
                        accessibilityLabel="Alamat URL toko"
                        style={[styles.slugField, { color: colors.foreground }]}
                      />
                    </View>
                    <View style={styles.slugModeRow}>
                      <Text style={[styles.hintText, { color: colors.mutedForeground, flex: 1 }]}>
                        {slugManual
                          ? "Mode manual. Gunakan huruf kecil, angka, dan tanda hubung (-)."
                          : "Terbentuk otomatis dari nama toko. Ketuk kolom untuk ubah manual."}
                      </Text>
                      {slugManual ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Reset alamat URL ke otomatis"
                          onPress={() => {
                            hapticTick();
                            setSlugManual(false);
                            setSlug("");
                            setSlugTakenFor(null);
                          }}
                          style={[
                            styles.resetBtn,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                          ]}
                        >
                          <RefreshCw size={11.5} color={colors.foreground} />
                          <Text style={[styles.resetBtnText, { color: colors.foreground }]}>
                            Otomatis
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                    {showError("slug") ? (
                      <Text style={[styles.errorText, { color: colors.destructiveText }]}>
                        {showError("slug")}
                      </Text>
                    ) : null}
                  </View>

                  {/* Deskripsi + Preset Niche */}
                  <View style={styles.fieldWrap}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                        Deskripsi toko
                      </Text>
                      <Text
                        style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                      >
                        {description.length}/1000
                      </Text>
                    </View>
                    <TextInput
                      ref={descRef}
                      value={description}
                      maxLength={1000}
                      multiline
                      onChangeText={setDescription}
                      placeholder="Jelaskan katalog produk digital, layanan jasa, dan jam respons toko Anda..."
                      placeholderTextColor={colors.mutedForeground}
                      accessibilityLabel="Deskripsi toko"
                      style={[
                        styles.textarea,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />

                    <View style={styles.presetWrap}>
                      {QUICK_DESC_PRESETS.map((preset) => {
                        const active = description.trim() === preset.text;
                        return (
                          <Pressable
                            key={preset.label}
                            onPress={() => {
                              hapticTick();
                              setDescription(preset.text);
                            }}
                            style={[
                              styles.presetChip,
                              {
                                backgroundColor: active ? colors.primary : colors.surface,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetChipText,
                                {
                                  color: active ? colors.primaryForeground : colors.foreground,
                                },
                              ]}
                            >
                              {preset.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              ) : (
                <>
                  <View
                    style={[
                      styles.sectionCard,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <View style={{ gap: 3 }}>
                      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                        Kontak operasional
                      </Text>
                      <Text style={[styles.sectionDesc, { color: colors.mutedForeground }]}>
                        Dipakai admin untuk koordinasi verifikasi dan dukungan toko. Keduanya opsional.
                      </Text>
                    </View>

                    <View style={styles.fieldWrap}>
                      <View style={styles.inlineIconLabel}>
                        <Phone size={13} color={colors.mutedForeground} />
                        <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                          WhatsApp operasional
                        </Text>
                      </View>
                      <TextInput
                        ref={phoneRef}
                        value={contactPhone}
                        onChangeText={(t) => {
                          phoneEdited.current = true;
                          setContactPhone(t);
                        }}
                        onBlur={() => setTouched((p) => ({ ...p, contactPhone: true }))}
                        keyboardType="phone-pad"
                        maxLength={30}
                        returnKeyType="next"
                        blurOnSubmit={false}
                        onSubmitEditing={() => emailRef.current?.focus()}
                        placeholder="08xxxxxxxxxx"
                        placeholderTextColor={colors.mutedForeground}
                        accessibilityLabel="Nomor WhatsApp operasional"
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.surface,
                            borderColor: showError("contactPhone")
                              ? colors.destructive
                              : colors.border,
                            color: colors.foreground,
                          },
                        ]}
                      />
                      {showError("contactPhone") ? (
                        <Text style={[styles.errorText, { color: colors.destructiveText }]}>
                          {showError("contactPhone")}
                        </Text>
                      ) : (
                        <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                          Format lokal atau internasional, misalnya 081234567890.
                        </Text>
                      )}
                    </View>

                    <View style={styles.fieldWrap}>
                      <View style={styles.inlineIconLabel}>
                        <Mail size={13} color={colors.mutedForeground} />
                        <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                          Email operasional
                        </Text>
                      </View>
                      <TextInput
                        ref={emailRef}
                        value={contactEmail}
                        onChangeText={(t) => {
                          emailEdited.current = true;
                          setContactEmail(t);
                        }}
                        onBlur={() => setTouched((p) => ({ ...p, contactEmail: true }))}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={160}
                        returnKeyType="done"
                        onSubmitEditing={handleSubmit}
                        placeholder="halo@tokoanda.com"
                        placeholderTextColor={colors.mutedForeground}
                        accessibilityLabel="Email operasional"
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.surface,
                            borderColor: showError("contactEmail")
                              ? colors.destructive
                              : colors.border,
                            color: colors.foreground,
                          },
                        ]}
                      />
                      {showError("contactEmail") ? (
                        <Text style={[styles.errorText, { color: colors.destructiveText }]}>
                          {showError("contactEmail")}
                        </Text>
                      ) : (
                        <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                          {bootstrap?.user.email && contactEmail.trim() === bootstrap.user.email
                            ? "Terisi dari email akun Anda. Ubah bila toko memakai email lain."
                            : "Boleh dikosongkan."}
                        </Text>
                      )}
                    </View>
                  </View>

                  <View
                    style={[
                      styles.sectionCard,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      Ketentuan penjual
                    </Text>
                    <View style={{ gap: 10 }}>
                      {SELLER_TERMS.map((line, idx) => (
                        <View key={line} style={styles.termRow}>
                          <Text
                            style={[
                              styles.termNumText,
                              TYPOGRAPHY.tabular,
                              { color: colors.foreground },
                            ]}
                          >
                            {idx + 1}.
                          </Text>
                          <Text style={[styles.termText, { color: colors.mutedForeground }]}>
                            {line}
                          </Text>
                        </View>
                      ))}
                    </View>
                    <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                      Dengan mengirim pengajuan, Anda menyetujui ketentuan di atas.
                    </Text>
                  </View>
                </>
              )}
            </View>
          </ScrollView>

          {/* Bilah Aksi Bawah Bersih */}
          <View
            style={[
              styles.actionBar,
              {
                backgroundColor: colors.terasCanvas,
                borderTopColor: colors.border,
                paddingBottom: keyboardOpen ? 10 : Math.max(insets.bottom, 12),
              },
            ]}
          >
            <View style={[styles.column, styles.actionRow]}>
              {step === 1 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    hapticLight();
                    goToStep(2);
                  }}
                  style={({ pressed }) => [
                    styles.primaryCta,
                    {
                      flex: 1,
                      backgroundColor: colors.primary,
                      opacity: pressed ? 0.86 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                    Lanjut ke Kontak
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={applyMut.isPending}
                    onPress={() => goToStep(1)}
                    style={({ pressed }) => [
                      styles.secondaryCta,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.borderStrong,
                        opacity: applyMut.isPending ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.secondaryCtaText, { color: colors.foreground }]}>
                      Kembali
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ busy: applyMut.isPending, disabled: applyMut.isPending }}
                    disabled={applyMut.isPending}
                    onPress={handleSubmit}
                    style={({ pressed }) => [
                      styles.primaryCta,
                      {
                        flex: 1,
                        backgroundColor: colors.primary,
                        opacity: applyMut.isPending ? 0.6 : pressed ? 0.86 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                      {reapplying ? "Kirim Pengajuan Ulang" : "Kirim Pengajuan Toko"}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* Splash Modal saat pengajuan toko sedang diproses */}
      <Modal
        visible={applyMut.isPending}
        animationType="fade"
        transparent={false}
        onRequestClose={() => {}}
      >
        <SellerStudioSplash mode="submitting" storeName={name.trim()} />
      </Modal>
    </SafeAreaView>
  );
}

function StoreStatusView({
  store,
  refreshing,
  onRefresh,
  onReapply,
}: {
  store: StoreInfo;
  refreshing: boolean;
  onRefresh: () => void;
  onReapply: () => void;
}) {
  const { colors } = useTheme();
  const isActive = store.status === "active";
  const isPending = store.status === "pending";
  const isSuspended = store.status === "suspended";
  const isRejected = store.status === "rejected";
  const createdLabel = formatStoreDate(store.createdAt);

  const pill = isActive
    ? { label: "Toko aktif", bg: colors.successSoft, fg: colors.successText }
    : isPending
      ? { label: "Menunggu verifikasi", bg: colors.warningSoft, fg: colors.warningText }
      : isSuspended
        ? { label: "Ditangguhkan", bg: colors.destructiveSoft, fg: colors.destructiveText }
        : { label: "Perlu perbaikan", bg: colors.destructiveSoft, fg: colors.destructiveText };

  const reasonText = isSuspended
    ? store.suspendedReason?.trim() ||
      "Toko sedang ditangguhkan sementara oleh admin. Hubungi pusat bantuan untuk informasi lanjutan."
    : store.verificationNote?.trim() ||
      "Pengajuan belum dapat disetujui. Perbaiki data toko sesuai catatan, lalu ajukan ulang.";

  return (
    <View style={[styles.column, { gap: 14 }]}>
      <View
        style={[
          styles.statusCard,
          {
            backgroundColor: colors.card,
            borderColor: isRejected || isSuspended ? colors.destructive : colors.border,
          },
        ]}
      >
        <View style={styles.statusTopRow}>
          <View
            style={[
              styles.statusIconCircle,
              {
                backgroundColor: isActive
                  ? colors.successSoft
                  : isPending
                    ? colors.warningSoft
                    : colors.destructiveSoft,
              },
            ]}
          >
            {isActive ? (
              <CheckCircle2 size={20} color={colors.successText} />
            ) : isPending ? (
              <Clock size={20} color={colors.warningText} />
            ) : (
              <TriangleAlert size={20} color={colors.destructiveText} />
            )}
          </View>
          <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
            <Text style={[styles.statusPillText, { color: pill.fg }]}>{pill.label}</Text>
          </View>
        </View>

        <View style={{ gap: 3 }}>
          <Text style={[styles.statusName, { color: colors.foreground }]}>{store.name}</Text>
          <Text style={[styles.previewUrl, { color: colors.mutedForeground }]} numberOfLines={1}>
            ebrystore.my.id/toko/{store.slug}
          </Text>
          {createdLabel ? (
            <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
              Diajukan {createdLabel}
            </Text>
          ) : null}
        </View>

        <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
          {isActive
            ? "Toko Anda sudah aktif. Kelola katalog produk digital, layanan jasa, pesanan, dan penarikan saldo dari Dashboard Seller."
            : isPending
              ? "Profil toko Anda berada di antrean peninjauan admin. Notifikasi otomatis dikirim begitu toko disetujui."
              : reasonText}
        </Text>

        {isRejected || isSuspended ? (
          <View
            style={[
              styles.reasonBox,
              { backgroundColor: colors.destructiveSoft, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.noteBoxLabel, { color: colors.destructiveText }]}>
              {isSuspended ? "Alasan penangguhan" : "Catatan peninjau"}
            </Text>
            <Text style={[styles.noteBoxText, { color: colors.foreground }]}>{reasonText}</Text>
          </View>
        ) : null}
      </View>

      {isPending ? (
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Perjalanan pengajuan
          </Text>
          <View style={{ gap: 0 }}>
            {TIMELINE.map((st, idx) => {
              const done = idx === 0;
              const current = idx === 1;
              const last = idx === TIMELINE.length - 1;
              return (
                <View key={st.title} style={styles.timelineRow}>
                  <View style={styles.timelineRail}>
                    <View
                      style={[
                        styles.timelineDot,
                        done
                          ? { backgroundColor: colors.primary, borderColor: colors.primary }
                          : current
                            ? { backgroundColor: colors.warningSoft, borderColor: colors.warning }
                            : { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                      ]}
                    >
                      {done ? (
                        <Check size={12} color={colors.primaryForeground} strokeWidth={3} />
                      ) : null}
                    </View>
                    {!last ? (
                      <View
                        style={[
                          styles.timelineLine,
                          { backgroundColor: done ? colors.primary : colors.border },
                        ]}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: last ? 0 : 14, gap: 2 }}>
                    <Text style={[styles.stepTitle, { color: colors.foreground }]}>
                      {st.title}
                      <Text style={{ color: current ? colors.warningText : colors.mutedForeground }}>
                        {done ? " · selesai" : current ? " · diproses" : " · berikutnya"}
                      </Text>
                    </Text>
                    <Text style={[styles.stepDetail, { color: colors.mutedForeground }]}>
                      {st.detail}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={styles.statusActions}>
        {isActive ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                router.push("/(seller)");
              }}
              style={({ pressed }) => [
                styles.primaryCta,
                { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
              ]}
            >
              <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
                Buka Dashboard Seller
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                router.push(`/store/${store.slug}`);
              }}
              style={({ pressed }) => [
                styles.secondaryCta,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.borderStrong,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.secondaryCtaText, { color: colors.foreground }]}>
                Lihat Etalase Toko
              </Text>
            </Pressable>
          </>
        ) : isPending ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: refreshing, disabled: refreshing }}
            disabled={refreshing}
            onPress={onRefresh}
            style={({ pressed }) => [
              styles.primaryCta,
              {
                backgroundColor: colors.primary,
                opacity: refreshing ? 0.7 : pressed ? 0.86 : 1,
              },
            ]}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <RefreshCw size={15} color={colors.primaryForeground} />
            )}
            <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
              Perbarui Status Pengajuan
            </Text>
          </Pressable>
        ) : isRejected ? (
          <Pressable
            accessibilityRole="button"
            onPress={onReapply}
            style={({ pressed }) => [
              styles.primaryCta,
              { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
            ]}
          >
            <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
              Perbaiki & Ajukan Ulang
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/help" as never)}
            style={({ pressed }) => [
              styles.primaryCta,
              { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
            ]}
          >
            <HelpCircle size={16} color={colors.primaryForeground} />
            <Text style={[styles.primaryCtaText, { color: colors.primaryForeground }]}>
              Hubungi Pusat Bantuan
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  subBarTitle: {
    flex: 1,
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
    letterSpacing: -0.25,
  },
  stepCounter: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  content: {
    padding: SPACING.block,
    paddingBottom: 32,
  },
  column: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    gap: 14,
  },
  introBlock: {
    gap: 5,
    paddingTop: 2,
    paddingHorizontal: 2,
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    lineHeight: 28,
    letterSpacing: -0.5,
  },
  pageLead: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  stepperCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  stepItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepCircleNum: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  stepLabel: {
    fontSize: 13,
  },
  stepConnector: {
    flex: 1,
    height: 1.5,
    borderRadius: 1,
  },
  previewCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    gap: 11,
  },
  previewTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  monogram: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  monogramText: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  previewName: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    letterSpacing: -0.25,
  },
  previewUrl: {
    fontFamily: FONTS.mono,
    fontSize: 12,
  },
  previewDesc: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18.5,
  },
  readyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  readyList: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  readyInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  readyCheckDot: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  readyInlineText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  readyProgressText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 15,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    letterSpacing: -0.2,
  },
  sectionDesc: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldWrap: { gap: 6 },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  inlineIconLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fieldLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  counter: {
    fontFamily: FONTS.mono,
    fontSize: 11,
  },
  input: {
    minHeight: 46,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14.5,
  },
  textarea: {
    minHeight: 96,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    textAlignVertical: "top",
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20,
  },
  slugInputRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 46,
    borderRadius: 11,
    borderWidth: 1,
    overflow: "hidden",
  },
  slugPrefixBox: {
    paddingHorizontal: 12,
    height: "100%",
    justifyContent: "center",
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  slugPrefixText: {
    fontFamily: FONTS.mono,
    fontSize: 12.5,
  },
  slugField: {
    flex: 1,
    paddingHorizontal: 11,
    fontFamily: FONTS.mono,
    fontSize: 13.5,
    minHeight: 44,
  },
  slugModeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  resetBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  presetWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 2,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  presetChipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  hintText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  errorText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    lineHeight: 17,
  },
  noteBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 13,
    gap: 4,
  },
  noteBoxLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  noteBoxText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18.5,
  },
  termRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  termNumText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    width: 18,
  },
  termText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18.5,
  },
  actionBar: {
    paddingHorizontal: SPACING.block,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  primaryCta: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  secondaryCta: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 18,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryCtaText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  statusCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  statusTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  statusPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  statusName: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    letterSpacing: -0.35,
  },
  reasonBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  timelineRow: {
    flexDirection: "row",
    gap: 12,
  },
  timelineRail: {
    alignItems: "center",
    width: 22,
  },
  timelineDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  timelineLine: {
    width: 2,
    flex: 1,
    marginVertical: 3,
  },
  stepTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  stepDetail: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  statusActions: {
    gap: 10,
  },
  /* Clean Theme-Aware Splash Loading */
  splashRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  splashContent: {
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
    gap: 16,
  },
  splashLogoBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  splashTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.35,
    textAlign: "center",
  },
  splashSub: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  splashBarTrack: {
    width: 196,
    height: 3.5,
    borderRadius: 2,
    overflow: "hidden",
  },
  splashBarFill: {
    width: 90,
    height: 3.5,
    borderRadius: 2,
  },
  splashStepsBox: {
    width: "100%",
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  splashStepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  splashStepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  splashStepText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
});
