import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Store,
  TriangleAlert,
  Wallet,
} from "lucide-react-native";
import { toSafeUiErrorMessage, type UserBootstrapDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "../components/BrandMarks";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { SignInGate } from "../components/SignInGate";
import { showToast } from "../components/FeedbackHost";

type ApplyErrors = {
  name?: string;
  slug?: string;
  contactPhone?: string;
  contactEmail?: string;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ACTIVATION_STEPS = [
  {
    step: "1",
    title: "Kirim profil toko",
    detail: "Isi nama, alamat URL toko, deskripsi, dan kontak operasional.",
  },
  {
    step: "2",
    title: "Verifikasi admin",
    detail: "Tim meninjau kelengkapan profil sebelum toko diaktifkan.",
  },
  {
    step: "3",
    title: "Unggah katalog & jual",
    detail: "Tambah produk digital atau jasa, ajukan moderasi, lalu terima pesanan.",
  },
] as const;

const SELLER_FACTS = [
  {
    icon: ShieldCheck,
    title: "Moderasi sebelum tayang",
    detail: "Produk digital dan jasa ditinjau agar kualitas katalog tetap terjaga.",
  },
  {
    icon: Wallet,
    title: "Dana tercatat di saldo toko",
    detail: "Dana dilepas setelah pembeli konfirmasi penerimaan dan bisa ditarik ke rekening.",
  },
  {
    icon: Store,
    title: "Halaman etalase sendiri",
    detail: "Toko mendapat URL tetap di /toko/<slug> untuk dibagikan langsung ke pembeli.",
  },
] as const;

const SELLER_NOTES = [
  "1. Produk yang dijual harus legal, orisinal, dan siap diunduh atau diakses pembeli.",
  "2. Transaksi dan komunikasi wajib berlangsung di dalam platform Ebrystore.",
  "3. Setelah aktif, lengkapi logo, banner, dan rekening pencairan di menu toko.",
] as const;

function slugifyStoreName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Halaman Buka Toko / Ajukan Toko Seller dengan paritas 1:1 terhadap Website
 * (`src/components/seller/seller-onboarding.tsx`), dibalut register monokrom Teras.
 */
export default function OnboardingStoreScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManual, setSlugManual] = useState(false);
  const [description, setDescription] = useState("");
  const [contactPhone, setContactPhone] = useState(bootstrap?.user.phone ?? "");
  const [contactEmail, setContactEmail] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  const nameRef = useRef<TextInput>(null);
  const slugRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);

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
    if (slugManual && slug.trim().length > 0) {
      const candidate = slug.trim().toLowerCase();
      if (candidate.length < 3) {
        next.slug = "Slug toko minimal 3 karakter.";
      } else if (!SLUG_RE.test(candidate)) {
        next.slug = "Gunakan huruf kecil, angka, dan tanda hubung (-) tanpa spasi.";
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
  }, [name, slug, slugManual, contactPhone, contactEmail]);

  const showError = (field: keyof ApplyErrors) =>
    submitted || touched[field] ? validationErrors[field] : undefined;

  const applyMut = useMutation({
    mutationFn: () =>
      apiRequest("/v1/me/onboarding-store", {
        method: "POST",
        body: {
          name: name.trim(),
          slug: effectiveSlug.length >= 3 ? effectiveSlug : undefined,
          description: description.trim() || undefined,
          contactPhone: contactPhone.trim() || undefined,
          contactEmail: contactEmail.trim() || undefined,
        },
      }),
    onSuccess: async () => {
      showToast({
        title: "Pengajuan toko dikirim",
        message: "Menunggu verifikasi admin. Status dapat dipantau langsung di sini.",
        kind: "success",
      });
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (err) => {
      showToast({
        title: "Pengajuan gagal",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  function handleSubmit() {
    setSubmitted(true);
    if (Object.keys(validationErrors).length > 0) {
      if (validationErrors.name) nameRef.current?.focus();
      else if (validationErrors.slug) slugRef.current?.focus();
      else if (validationErrors.contactPhone) phoneRef.current?.focus();
      else if (validationErrors.contactEmail) emailRef.current?.focus();
      return;
    }
    applyMut.mutate();
  }

  const previewName = name.trim() || "Nama Toko Anda";
  const previewSlug = effectiveSlug || "nama-toko";
  const initials = previewName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const existingStore = bootstrap?.store ?? null;

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.subHeader,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityLabel="Kembali"
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <TerasMark size={18} color={colors.foreground} />
          <Text style={[styles.subHeaderTitle, { color: colors.foreground }]}>Buka Toko</Text>
        </View>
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
      ) : existingStore ? (
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={styles.content}
        >
          <StoreStatusView
            store={existingStore}
            onRefresh={() => void queryClient.invalidateQueries({ queryKey: ["bootstrap"] })}
          />
        </ScrollView>
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1, backgroundColor: colors.background }}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {/* Header Judul + Badge Verifikasi Manual (persis SellerPageHeader website) */}
            <View style={styles.pageHead}>
              <View style={styles.pageHeadTop}>
                <Text style={[styles.pageTitle, { color: colors.foreground }]}>
                  Ajukan Toko Seller
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.statusPillText, { color: colors.foreground }]}>
                    Verifikasi manual
                  </Text>
                </View>
              </View>
              <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
                Daftarkan toko Anda untuk menjual produk digital dan jasa di Ebrystore. Semua
                pengajuan diverifikasi admin sebelum tayang.
              </Text>
            </View>

            {/* Accordion Mekanisme Jualan & Pencairan Saldo */}
            <View style={[styles.accordionWrap, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setFactsOpen((v) => !v)}
                style={styles.accordionSummary}
              >
                <View style={styles.accordionTitleRow}>
                  <ShieldCheck size={16} color={colors.foreground} />
                  <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                    Mekanisme jualan & pencairan saldo
                  </Text>
                </View>
                {factsOpen ? (
                  <ChevronUp size={16} color={colors.mutedForeground} />
                ) : (
                  <ChevronDown size={16} color={colors.mutedForeground} />
                )}
              </Pressable>

              {factsOpen ? (
                <View style={[styles.accordionBody, { borderTopColor: colors.border }]}>
                  {SELLER_FACTS.map((fact) => {
                    const Icon = fact.icon;
                    return (
                      <View key={fact.title} style={styles.factRow}>
                        <Icon size={16} color={colors.foreground} style={{ marginTop: 2 }} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[styles.factTitle, { color: colors.foreground }]}>
                            {fact.title}
                          </Text>
                          <Text style={[styles.factDetail, { color: colors.mutedForeground }]}>
                            {fact.detail}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Strip Pratinjau Ringkas Toko (Live Preview persis Website Mobile) */}
            <View
              style={[
                styles.previewStrip,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.previewInitialBox,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                {initials ? (
                  <Text style={[styles.previewInitialText, { color: colors.foreground }]}>
                    {initials}
                  </Text>
                ) : (
                  <Store size={17} color={colors.mutedForeground} />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>
                  {previewName}
                </Text>
                <Text
                  style={[styles.previewUrl, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  /toko/{previewSlug}
                </Text>
              </View>
              <View
                style={[
                  styles.previewBadge,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.previewBadgeText, { color: colors.foreground }]}>
                  Pratinjau
                </Text>
              </View>
            </View>

            {/* Seksi 1: Identitas Toko */}
            <View style={[styles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionHead}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  1. Identitas toko
                </Text>
                <Text style={[styles.sectionDesc, { color: colors.mutedForeground }]}>
                  Nama dan tautan ini menjadi alamat publik etalase toko Anda.
                </Text>
              </View>

              {/* Nama toko */}
              <View style={styles.fieldWrap}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                    Nama toko <Text style={{ color: colors.destructive }}>*</Text>
                  </Text>
                  <Text style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    {name.length}/80
                  </Text>
                </View>
                <TextInput
                  ref={nameRef}
                  value={name}
                  maxLength={80}
                  onChangeText={(next) => {
                    setName(next);
                    if (!slugManual) setSlug(slugifyStoreName(next));
                  }}
                  onBlur={() => setTouched((p) => ({ ...p, name: true }))}
                  placeholder="Contoh: Studio Template Nusantara"
                  placeholderTextColor={colors.mutedForeground}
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
                  <Text style={[styles.errorText, { color: colors.destructive }]}>
                    {showError("name")}
                  </Text>
                ) : (
                  <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                    Minimal 3 karakter. Hindari kata yang meniru merek resmi pihak lain.
                  </Text>
                )}
              </View>

              {/* Alamat URL toko (/toko/...) */}
              <View style={styles.fieldWrap}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                    Alamat URL toko
                  </Text>
                  <Text style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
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
                    placeholder="studio-template-nusantara"
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.slugField, { color: colors.foreground }]}
                  />
                </View>
                {showError("slug") ? (
                  <Text style={[styles.errorText, { color: colors.destructive }]}>
                    {showError("slug")}
                  </Text>
                ) : (
                  <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                    Dibuat otomatis dari nama toko, atau ubah sesuai keinginan. Hanya huruf kecil,
                    angka, dan tanda hubung (-).
                  </Text>
                )}
              </View>

              {/* Deskripsi toko */}
              <View style={styles.fieldWrap}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                    Deskripsi toko
                  </Text>
                  <Text style={[styles.counter, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    {description.length}/1000
                  </Text>
                </View>
                <TextInput
                  value={description}
                  maxLength={1000}
                  multiline
                  onChangeText={setDescription}
                  placeholder="Contoh: Menyediakan template presentasi, dokumen siap pakai, dan jasa desain grafis."
                  placeholderTextColor={colors.mutedForeground}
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
                  Jelaskan jenis produk digital atau jasa yang Anda jual serta jam respons toko.
                </Text>
              </View>
            </View>

            {/* Seksi 2: Kontak Operasional */}
            <View style={[styles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionHead}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  2. Kontak operasional
                </Text>
                <Text style={[styles.sectionDesc, { color: colors.mutedForeground }]}>
                  Digunakan untuk keperluan koordinasi verifikasi atau dukungan toko.
                </Text>
              </View>

              {/* Nomor WhatsApp */}
              <View style={styles.fieldWrap}>
                <View style={styles.fieldLabelRow}>
                  <View style={styles.inlineIconLabel}>
                    <Phone size={13} color={colors.mutedForeground} />
                    <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                      Nomor WhatsApp
                    </Text>
                  </View>
                </View>
                <TextInput
                  ref={phoneRef}
                  value={contactPhone}
                  onChangeText={setContactPhone}
                  onBlur={() => setTouched((p) => ({ ...p, contactPhone: true }))}
                  keyboardType="phone-pad"
                  maxLength={30}
                  placeholder="08xxxxxxxxxx"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: showError("contactPhone") ? colors.destructive : colors.border,
                      color: colors.foreground,
                    },
                  ]}
                />
                {showError("contactPhone") ? (
                  <Text style={[styles.errorText, { color: colors.destructive }]}>
                    {showError("contactPhone")}
                  </Text>
                ) : (
                  <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                    Format angka lokal atau internasional, misal 081234567890.
                  </Text>
                )}
              </View>

              {/* Email kontak toko */}
              <View style={styles.fieldWrap}>
                <View style={styles.fieldLabelRow}>
                  <View style={styles.inlineIconLabel}>
                    <Mail size={13} color={colors.mutedForeground} />
                    <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                      Email kontak toko
                    </Text>
                  </View>
                </View>
                <TextInput
                  ref={emailRef}
                  value={contactEmail}
                  onChangeText={setContactEmail}
                  onBlur={() => setTouched((p) => ({ ...p, contactEmail: true }))}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={160}
                  placeholder="halo@tokoanda.com"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: showError("contactEmail") ? colors.destructive : colors.border,
                      color: colors.foreground,
                    },
                  ]}
                />
                {showError("contactEmail") ? (
                  <Text style={[styles.errorText, { color: colors.destructive }]}>
                    {showError("contactEmail")}
                  </Text>
                ) : (
                  <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
                    Format: toko@domain.com. Kosongkan jika memakai email akun utama.
                  </Text>
                )}
              </View>
            </View>

            {/* Footer Pengajuan + CTA Monokrom */}
            <View style={[styles.submitBlock, { borderTopColor: colors.border }]}>
              <View style={styles.submitNoteRow}>
                <Clock size={15} color={colors.foreground} style={{ marginTop: 2 }} />
                <Text style={[styles.submitNoteText, { color: colors.mutedForeground }]}>
                  Dengan mengirim formulir ini, pengajuan Anda masuk ke antrean peninjauan admin.
                  Status bisa dipantau langsung di halaman ini.
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={applyMut.isPending}
                onPress={handleSubmit}
                style={({ pressed }) => [
                  styles.submitCta,
                  {
                    backgroundColor: colors.primary,
                    opacity: applyMut.isPending ? 0.5 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                {applyMut.isPending ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={[styles.submitCtaText, { color: colors.primaryForeground }]}>
                    Ajukan toko sekarang
                  </Text>
                )}
              </Pressable>
            </View>

            {/* Alur Aktivasi Toko (3 Langkah + Catatan Seller) */}
            <View style={[styles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Alur aktivasi toko
              </Text>
              <View style={{ gap: 13 }}>
                {ACTIVATION_STEPS.map((st, idx) => (
                  <View key={st.step} style={styles.stepRow}>
                    <View
                      style={[
                        styles.stepCircle,
                        idx === 0
                          ? { backgroundColor: colors.primary, borderColor: colors.primary }
                          : { backgroundColor: colors.background, borderColor: colors.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.stepNum,
                          TYPOGRAPHY.tabular,
                          { color: idx === 0 ? colors.primaryForeground : colors.mutedForeground },
                        ]}
                      >
                        {st.step}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.stepTitle, { color: colors.foreground }]}>
                        {st.title}
                      </Text>
                      <Text style={[styles.stepDetail, { color: colors.mutedForeground }]}>
                        {st.detail}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>

              <View
                style={[
                  styles.notesAccordion,
                  { borderTopColor: colors.border, borderBottomColor: colors.border },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setNotesOpen((v) => !v)}
                  style={styles.accordionSummary}
                >
                  <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                    Hal yang perlu diperhatikan seller
                  </Text>
                  {notesOpen ? (
                    <ChevronUp size={16} color={colors.mutedForeground} />
                  ) : (
                    <ChevronDown size={16} color={colors.mutedForeground} />
                  )}
                </Pressable>
                {notesOpen ? (
                  <View style={[styles.notesBody, { borderTopColor: colors.border }]}>
                    {SELLER_NOTES.map((line) => (
                      <Text key={line} style={[styles.noteLine, { color: colors.mutedForeground }]}>
                        {line}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <ThreadsMobileDockStandalone active="none" />
    </SafeAreaView>
  );
}

/**
 * Paritas `StoreStatusBanner` Website untuk toko yang sudah diajukan
 * (`active`, `pending`, `suspended`, atau `rejected`).
 */
function StoreStatusView({
  store,
  onRefresh,
}: {
  store: NonNullable<UserBootstrapDTO["store"]>;
  onRefresh: () => void;
}) {
  const { colors } = useTheme();
  const isActive = store.status === "active";
  const isPending = store.status === "pending";
  const isSuspended = store.status === "suspended";

  return (
    <View style={{ gap: 16 }}>
      <View style={[styles.sectionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.statusHeaderRow}>
          <View
            style={[
              styles.statusIconCircle,
              {
                backgroundColor: isActive
                  ? colors.successSoft
                  : isPending
                    ? colors.surface
                    : colors.destructiveSoft,
              },
            ]}
          >
            {isActive ? (
              <CheckCircle2 size={20} color={colors.success} />
            ) : isPending ? (
              <Clock size={20} color={colors.foreground} />
            ) : (
              <TriangleAlert size={20} color={colors.destructive} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{store.name}</Text>
            <Text style={[styles.previewUrl, { color: colors.mutedForeground }]}>
              /toko/{store.slug}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statusPillText, { color: colors.foreground }]}>
              {isActive
                ? "Toko aktif"
                : isPending
                  ? "Menunggu verifikasi"
                  : isSuspended
                    ? "Ditangguhkan"
                    : "Perlu perbaikan"}
            </Text>
          </View>
        </View>

        <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
          {isActive
            ? "Toko Anda sudah aktif di Ebrystore. Anda dapat langsung mengelola katalog produk digital, jasa, pesanan, dan penarikan saldo."
            : isPending
              ? "Profil toko Anda telah masuk antrean peninjauan admin. Anda akan menerima notifikasi begitu toko disetujui."
              : isSuspended
                ? store.suspendedReason ||
                  "Toko sedang ditangguhkan sementara oleh admin. Hubungi bantuan untuk informasi lanjutan."
                : store.verificationNote ||
                  "Pengajuan toko belum dapat disetujui. Hubungi bantuan untuk melengkapi data yang diminta."}
        </Text>

        {isPending ? (
          <View style={[styles.pendingStepsBox, { borderTopColor: colors.border }]}>
            {ACTIVATION_STEPS.map((st, idx) => (
              <View key={st.step} style={styles.stepRow}>
                <View
                  style={[
                    styles.stepCircle,
                    idx === 0
                      ? { backgroundColor: colors.success, borderColor: colors.success }
                      : idx === 1
                        ? { backgroundColor: colors.primary, borderColor: colors.primary }
                        : { backgroundColor: colors.background, borderColor: colors.border },
                  ]}
                >
                  <Text
                    style={[
                      styles.stepNum,
                      TYPOGRAPHY.tabular,
                      {
                        color:
                          idx === 0
                            ? colors.successForeground
                            : idx === 1
                              ? colors.primaryForeground
                              : colors.mutedForeground,
                      },
                    ]}
                  >
                    {st.step}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.stepTitle, { color: colors.foreground }]}>{st.title}</Text>
                  <Text style={[styles.stepDetail, { color: colors.mutedForeground }]}>
                    {idx === 0 ? "Selesai dikirim" : idx === 1 ? "Sedang berlangsung" : st.detail}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.statusActions}>
          {isActive ? (
            <>
              <Pressable
                onPress={() => router.push("/(seller)")}
                style={[styles.submitCta, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.submitCtaText, { color: colors.primaryForeground }]}>
                  Buka Dashboard Seller
                </Text>
                <ArrowUpRight size={15} color={colors.primaryForeground} />
              </Pressable>
              <Pressable
                onPress={() => router.push(`/store/${store.slug}`)}
                style={[
                  styles.outlineCta,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.outlineCtaText, { color: colors.foreground }]}>
                  Lihat Etalase Toko
                </Text>
              </Pressable>
            </>
          ) : isPending ? (
            <Pressable
              onPress={onRefresh}
              style={[styles.submitCta, { backgroundColor: colors.primary }]}
            >
              <RefreshCw size={15} color={colors.primaryForeground} />
              <Text style={[styles.submitCtaText, { color: colors.primaryForeground }]}>
                Segarkan status verifikasi
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => router.push("/help")}
              style={[styles.submitCta, { backgroundColor: colors.primary }]}
            >
              <HelpCircle size={15} color={colors.primaryForeground} />
              <Text style={[styles.submitCtaText, { color: colors.primaryForeground }]}>
                Hubungi Pusat Bantuan
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  subHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  subHeaderTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  content: {
    padding: SPACING.block,
    gap: 16,
    paddingBottom: 32,
  },
  pageHead: {
    gap: 6,
  },
  pageHeadTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    letterSpacing: -0.4,
  },
  pageLead: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  accordionWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accordionSummary: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  accordionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  accordionTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  accordionBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    gap: 12,
  },
  factRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  factTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  factDetail: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  previewStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
  },
  previewInitialBox: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  previewInitialText: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  previewName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  previewUrl: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
  },
  previewBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  previewBadgeText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  sectionCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 15,
    gap: 14,
  },
  sectionHead: {
    gap: 3,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  sectionDesc: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldWrap: {
    gap: 6,
  },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  inlineIconLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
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
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 14.5,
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
  slugPrefixText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
  },
  slugField: {
    flex: 1,
    paddingHorizontal: 11,
    fontFamily: FONTS.mono,
    fontSize: 13.5,
  },
  textarea: {
    minHeight: 104,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: "top",
  },
  hintText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  errorText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 16.5,
  },
  submitBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    gap: 12,
  },
  submitNoteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  submitNoteText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  submitCta: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
  },
  submitCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  outlineCta: {
    minHeight: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  outlineCtaText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepNum: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  stepTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  stepDetail: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  notesAccordion: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  notesBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    gap: 6,
  },
  noteLine: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  statusHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  statusIconCircle: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingStepsBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    gap: 12,
  },
  statusActions: {
    gap: 9,
    paddingTop: 4,
  },
});
