import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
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
  ArrowRight,
  ArrowUpRight,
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
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { SignInGate } from "../components/SignInGate";
import { CardSkeleton, ErrorState } from "../components/States";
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
  { title: "Profil dikirim", detail: "Pengajuan sudah masuk ke antrean admin." },
  { title: "Ditinjau admin", detail: "Admin memeriksa kelengkapan profil toko." },
  { title: "Toko aktif", detail: "Dashboard seller terbuka setelah disetujui." },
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
  else router.replace("/home");
}

export default function OnboardingStoreScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const bootstrapFetching = useIsFetching({ queryKey: ["bootstrap"] }) > 0;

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

  // Bawaan kontak: nomor dan email akun mengisi form begitu bootstrap tiba, selama belum diubah pengguna.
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
          message: "Pengajuan toko berhasil dikirim.",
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

  const previewName = name.trim() || "Nama toko Anda";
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

  const bootstrapReady = Boolean(bootstrap);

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
          onPress={handleHeaderBack}
          hitSlop={4}
          style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text
          accessibilityRole="header"
          style={[styles.subHeaderTitle, { color: colors.foreground }]}
          numberOfLines={1}
        >
          {reapplying ? "Ajukan Ulang Toko" : existingStore ? "Status Toko" : "Buka Toko"}
        </Text>
        <View style={styles.backBtn} />
      </View>

      {!userId ? (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SignInGate
            icon={<Store size={26} color={colors.foreground} />}
            title="Masuk untuk membuka toko seller"
            description="Daftarkan toko Anda untuk menjual produk digital dan jasa ber-escrow di Ebrystore."
          />
        </View>
      ) : !bootstrapReady ? (
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={styles.content}
        >
          {bootstrapFetching ? (
            <CardSkeleton rows={4} />
          ) : (
            <ErrorState
              title="Status toko belum termuat"
              description="Kami belum bisa memeriksa status toko Anda. Periksa koneksi lalu coba lagi."
              onRetry={() => void queryClient.refetchQueries({ queryKey: ["bootstrap"] })}
            />
          )}
        </ScrollView>
      ) : !showForm && existingStore ? (
        <>
          <ScrollView
            style={{ flex: 1, backgroundColor: colors.background }}
            contentContainerStyle={styles.content}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                tintColor={colors.brandInk}
                colors={[colors.brandInk]}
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
          <ThreadsMobileDockStandalone active="none" />
        </>
      ) : (
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={0}
          style={{ flex: 1, backgroundColor: colors.background }}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View style={styles.column}>
              {/* Indikator langkah */}
              <View style={styles.stepper} accessibilityRole="tablist">
                {([1, 2] as const).map((n) => {
                  const active = step === n;
                  const label = n === 1 ? "1. Identitas Toko" : "2. Kontak & Kirim";
                  return (
                    <Pressable
                      key={n}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={label}
                      onPress={() => goToStep(n)}
                      style={({ pressed }) => [
                        styles.stepTab,
                        {
                          backgroundColor: active ? colors.brandInk : colors.surface,
                          borderColor: active ? colors.brandInk : colors.border,
                          opacity: pressed ? 0.88 : 1,
                          transform: [{ scale: pressed ? 0.985 : 1 }],
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.stepTabText,
                          { color: active ? colors.brandInkForeground : colors.foreground },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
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

              {/* Pratinjau etalase */}
              <View
                style={[
                  styles.previewCard,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.previewTop}>
                  <View style={[styles.monogram, { backgroundColor: colors.brandInk }]}>
                    {initials ? (
                      <Text style={[styles.monogramText, { color: colors.brandInkForeground }]}>
                        {initials}
                      </Text>
                    ) : (
                      <Store size={18} color={colors.brandInkForeground} />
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
                  {description.trim() || "Deskripsi toko akan tampil di sini."}
                </Text>
                <View style={styles.readyRow}>
                  {readiness.map((r) => (
                    <View
                      key={r.key}
                      style={[
                        styles.readyChip,
                        {
                          backgroundColor: r.ok ? colors.brandInkSoft : colors.background,
                          borderColor: r.ok ? colors.brandInkBorder : colors.border,
                        },
                      ]}
                    >
                      {r.ok ? <Check size={12} color={colors.brandInk} strokeWidth={2.6} /> : null}
                      <Text
                        style={[
                          styles.readyChipText,
                          { color: r.ok ? colors.brandInk : colors.mutedForeground },
                        ]}
                      >
                        {r.label}
                        {r.ok ? " siap" : " belum"}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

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
                      Nama dan alamat URL ini menjadi etalase publik toko Anda.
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
                          { backgroundColor: colors.muted, borderRightColor: colors.border },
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
                          ? "Mode manual. Hanya huruf kecil, angka, dan tanda hubung (-)."
                          : "Dibuat otomatis dari nama toko. Ketuk kolom untuk mengubahnya."}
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
                          style={styles.resetBtn}
                        >
                          <RefreshCw size={13} color={colors.brandInk} />
                          <Text style={[styles.resetBtnText, { color: colors.brandInk }]}>
                            Reset otomatis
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

                  {/* Deskripsi */}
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
                      placeholder="Contoh: Template presentasi, dokumen siap pakai, dan jasa desain grafis."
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
                    <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                      Opsional. Jelaskan jenis produk atau jasa dan jam respons toko.
                    </Text>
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
                        Dipakai admin untuk koordinasi verifikasi dan dukungan toko. Keduanya
                        opsional.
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
                    <View style={{ gap: 9 }}>
                      {SELLER_TERMS.map((line, idx) => (
                        <View key={line} style={styles.termRow}>
                          <Text
                            style={[styles.termIdx, TYPOGRAPHY.tabular, { color: colors.brandInk }]}
                          >
                            {idx + 1}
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

          {/* Bilah aksi menempel bawah */}
          <View
            style={[
              styles.actionBar,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
                paddingBottom: keyboardOpen ? 10 : Math.max(insets.bottom, 10),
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
                      backgroundColor: colors.brandInk,
                      opacity: pressed ? 0.88 : 1,
                      transform: [{ scale: pressed ? 0.985 : 1 }],
                    },
                  ]}
                >
                  <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
                    Lanjut ke Kontak
                  </Text>
                  <ArrowRight size={16} color={colors.brandInkForeground} />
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
                        opacity: applyMut.isPending ? 0.5 : pressed ? 0.88 : 1,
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
                        backgroundColor: colors.brandInk,
                        opacity: applyMut.isPending ? 0.6 : pressed ? 0.88 : 1,
                        transform: [{ scale: pressed ? 0.985 : 1 }],
                      },
                    ]}
                  >
                    {applyMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.brandInkForeground} />
                    ) : (
                      <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
                        {reapplying ? "Kirim Pengajuan Ulang" : "Kirim Pengajuan Toko"}
                      </Text>
                    )}
                  </Pressable>
                </>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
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

  const cardBg = isActive
    ? colors.brandInk
    : isRejected || isSuspended
      ? colors.destructiveSoft
      : colors.card;
  const titleColor = isActive ? colors.brandInkForeground : colors.foreground;
  const bodyColor = isActive ? colors.brandInkForeground : colors.mutedForeground;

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
            backgroundColor: cardBg,
            borderColor: isActive ? colors.brandInk : colors.border,
          },
        ]}
      >
        <View style={styles.statusTopRow}>
          <View
            style={[
              styles.statusIconCircle,
              {
                backgroundColor: isActive
                  ? colors.brandInkForeground
                  : isPending
                    ? colors.warningSoft
                    : colors.background,
              },
            ]}
          >
            {isActive ? (
              <CheckCircle2 size={20} color={colors.brandInk} />
            ) : isPending ? (
              <Clock size={20} color={colors.warningText} />
            ) : (
              <TriangleAlert size={20} color={colors.destructiveText} />
            )}
          </View>
          <View
            style={[styles.statusPill, { backgroundColor: isActive ? colors.brandInkForeground : pill.bg }]}
          >
            <Text
              style={[styles.statusPillText, { color: isActive ? colors.brandInk : pill.fg }]}
            >
              {pill.label}
            </Text>
          </View>
        </View>

        <View style={{ gap: 3 }}>
          <Text style={[styles.statusName, { color: titleColor }]}>{store.name}</Text>
          <Text style={[styles.previewUrl, { color: bodyColor }]} numberOfLines={1}>
            ebrystore.my.id/toko/{store.slug}
          </Text>
          {createdLabel ? (
            <Text style={[styles.hintText, { color: bodyColor }]}>Diajukan {createdLabel}</Text>
          ) : null}
        </View>

        <Text style={[styles.pageLead, { color: bodyColor }]}>
          {isActive
            ? "Toko Anda sudah aktif. Anda bisa mengelola katalog produk digital, jasa, pesanan, dan penarikan saldo."
            : isPending
              ? "Profil toko Anda ada di antrean peninjauan admin. Notifikasi akan masuk begitu toko disetujui."
              : reasonText}
        </Text>

        {isRejected || isSuspended ? (
          <View
            style={[
              styles.reasonBox,
              { backgroundColor: colors.background, borderColor: colors.border },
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
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Perjalanan pengajuan</Text>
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
                          ? { backgroundColor: colors.brandInk, borderColor: colors.brandInk }
                          : current
                            ? { backgroundColor: colors.warningSoft, borderColor: colors.warning }
                            : { backgroundColor: colors.background, borderColor: colors.borderStrong },
                      ]}
                    >
                      {done ? (
                        <Check size={12} color={colors.brandInkForeground} strokeWidth={3} />
                      ) : null}
                    </View>
                    {!last ? (
                      <View
                        style={[
                          styles.timelineLine,
                          { backgroundColor: done ? colors.brandInk : colors.border },
                        ]}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: last ? 0 : 14, gap: 1 }}>
                    <Text style={[styles.stepTitle, { color: colors.foreground }]}>
                      {st.title}
                      <Text style={{ color: current ? colors.warningText : colors.mutedForeground }}>
                        {done ? "  selesai" : current ? "  sedang berjalan" : "  berikutnya"}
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
                {
                  backgroundColor: colors.brandInk,
                  borderWidth: 1,
                  borderColor: colors.brandInkForeground,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
                Buka Dashboard Seller
              </Text>
              <ArrowUpRight size={16} color={colors.brandInkForeground} />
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
                  opacity: pressed ? 0.88 : 1,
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
                backgroundColor: colors.brandInk,
                opacity: refreshing ? 0.7 : pressed ? 0.88 : 1,
              },
            ]}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.brandInkForeground} />
            ) : (
              <RefreshCw size={16} color={colors.brandInkForeground} />
            )}
            <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
              {refreshing ? "Memeriksa status" : "Segarkan Status"}
            </Text>
          </Pressable>
        ) : isRejected ? (
          <>
            <Pressable
              accessibilityRole="button"
              onPress={onReapply}
              style={({ pressed }) => [
                styles.primaryCta,
                { backgroundColor: colors.brandInk, opacity: pressed ? 0.88 : 1 },
              ]}
            >
              <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
                Perbaiki & Ajukan Ulang
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/help")}
              style={({ pressed }) => [
                styles.secondaryCta,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.borderStrong,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <HelpCircle size={15} color={colors.foreground} />
              <Text style={[styles.secondaryCtaText, { color: colors.foreground }]}>
                Hubungi Bantuan
              </Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/help")}
            style={({ pressed }) => [
              styles.primaryCta,
              { backgroundColor: colors.brandInk, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <HelpCircle size={16} color={colors.brandInkForeground} />
            <Text style={[styles.primaryCtaText, { color: colors.brandInkForeground }]}>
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
  column: { width: "100%", maxWidth: 600, alignSelf: "center" },
  subHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  subHeaderTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  content: {
    padding: SPACING.block,
    gap: 14,
    paddingBottom: 28,
  },
  stepper: { flexDirection: "row", gap: 8 },
  stepTab: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  stepTabText: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  noteBox: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 12,
    gap: 4,
  },
  noteBoxLabel: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  noteBoxText: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  reasonBox: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 12,
    gap: 4,
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 14,
    gap: 10,
  },
  previewTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  monogram: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  monogramText: { fontFamily: FONTS.displayBold, fontSize: 16 },
  previewName: { fontFamily: FONTS.bodyBold, fontSize: 15 },
  previewUrl: { fontFamily: FONTS.mono, fontSize: 11.5 },
  previewDesc: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  readyRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  readyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  readyChipText: { fontFamily: FONTS.bodySemi, fontSize: 11.5 },
  pageLead: { fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 20 },
  sectionCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 15,
    gap: 14,
  },
  sectionTitle: { fontFamily: FONTS.displayBold, fontSize: 16 },
  sectionDesc: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  fieldWrap: { gap: 6 },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  inlineIconLabel: { flexDirection: "row", alignItems: "center", gap: 5 },
  fieldLabel: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  counter: { fontFamily: FONTS.mono, fontSize: 11 },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 15,
  },
  slugInputRow: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    flexDirection: "row",
    alignItems: "stretch",
    overflow: "hidden",
  },
  slugPrefixBox: {
    paddingHorizontal: 11,
    justifyContent: "center",
    borderRightWidth: 1,
  },
  slugPrefixText: { fontFamily: FONTS.mono, fontSize: 12 },
  slugField: {
    flex: 1,
    paddingHorizontal: 11,
    fontFamily: FONTS.mono,
    fontSize: 14,
  },
  slugModeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  resetBtn: {
    minHeight: SPACING.tapMin,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 4,
  },
  resetBtnText: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  textarea: {
    minHeight: 104,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 21,
    textAlignVertical: "top",
  },
  hintText: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17 },
  errorText: { fontFamily: FONTS.bodyMedium, fontSize: 12.5, lineHeight: 17 },
  termRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  termIdx: { fontFamily: FONTS.monoSemi, fontSize: 12, width: 14, marginTop: 1 },
  termText: { flex: 1, fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  actionBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: SPACING.block,
  },
  actionRow: { flexDirection: "row", gap: 10 },
  primaryCta: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  primaryCtaText: { fontFamily: FONTS.bodyBold, fontSize: 14.5 },
  secondaryCta: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  secondaryCtaText: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  stepTitle: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  stepDetail: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17 },
  statusCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  statusTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  statusIconCircle: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  statusName: { fontFamily: FONTS.displayBold, fontSize: 20, letterSpacing: -0.3 },
  statusPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    flexShrink: 1,
  },
  statusPillText: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  timelineRow: { flexDirection: "row", gap: 12 },
  timelineRail: { alignItems: "center", width: 22 },
  timelineDot: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  timelineLine: { width: 2, flex: 1, marginVertical: 2 },
  statusActions: { gap: 9, paddingTop: 2 },
});
