import React, { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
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
import { ArrowRight, Check, Eye, EyeOff, MailCheck } from "lucide-react-native";
import { toSafeUiErrorMessage } from "@ebrystore/shared";
import { supabase } from "../../services/supabase";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { Button } from "../../components/Button";
import { EbryWordmark, GoogleLogoSvg } from "../../components/BrandMarks";
import { appAlert } from "../../components/FeedbackHost";

type AuthMode = "masuk" | "daftar" | "lupa";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkPasswordStrength(value: string) {
  const checks = [
    { ok: value.length >= 8, label: "8+ karakter" },
    { ok: /[a-z]/.test(value) && /[A-Z]/.test(value), label: "Huruf besar & kecil" },
    { ok: /\d/.test(value), label: "Angka" },
    { ok: /[^A-Za-z0-9]/.test(value), label: "Simbol" },
  ];
  const score = checks.filter((c) => c.ok).length;
  const label = ["Terlalu lemah", "Lemah", "Cukup", "Kuat", "Sangat kuat"][score];
  return { checks, score, label };
}

/**
 * Layar Autentikasi Ebrystore (porting 1:1 dari `src/routes/auth.tsx`):
 * Kanvas putih bersih, header logo resmi + tautan Beranda, tab garis bawah Masuk / Daftar akun,
 * tombol Google OAuth, validasi per-field, lupa kata sandi, dan indikator kekuatan kata sandi.
 */
export function AuthScreenContent({ initialMode = "masuk" }: { initialMode?: AuthMode }) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const strength = useMemo(() => checkPasswordStrength(password), [password]);

  function switchMode(next: AuthMode) {
    setMode(next);
    setErrors({});
    setResetSent(false);
    setAwaitingEmail(null);
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    const trimmedEmail = email.trim();
    if (mode === "daftar" && fullName.trim().length < 2) {
      next.name = "Nama lengkap minimal 2 karakter.";
    }
    if (!trimmedEmail) next.email = "Email wajib diisi.";
    else if (!EMAIL_RE.test(trimmedEmail)) {
      next.email = "Masukkan alamat email dengan format nama@domain.com.";
    }
    if (mode !== "lupa") {
      if (!password) next.password = "Kata sandi wajib diisi.";
      else if (password.length < 8) next.password = "Kata sandi minimal 8 karakter.";
    }
    if (mode === "daftar" && !termsAccepted) {
      next.terms = "Setujui syarat dan kebijakan privasi untuk lanjut.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleGoogleSignIn() {
    setGoogleBusy(true);
    try {
      const webOrigin = (globalThis as { location?: { origin?: string } }).location?.origin;
      const redirectTo =
        Platform.OS === "web" && webOrigin
          ? `${webOrigin}/`
          : "ebrystore://auth/callback";
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (error) throw error;
      if (data?.url && Platform.OS !== "web") {
        await Linking.openURL(data.url);
      }
    } catch (err) {
      appAlert("Masuk dengan Google gagal", toSafeUiErrorMessage(err));
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleSubmit() {
    if (!validate()) return;
    setBusy(true);
    try {
      const cleanEmail = email.trim();
      if (mode === "lupa") {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: "https://app.ebrystore.my.id/auth",
        });
        if (error) throw error;
        setResetSent(true);
        return;
      }

      if (mode === "masuk") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        router.replace("/(buyer)/teras");
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      if (error) throw error;
      if (data.session) {
        router.replace("/(buyer)/teras");
      } else {
        setAwaitingEmail(cleanEmail);
      }
    } catch (err) {
      appAlert(
        mode === "masuk" ? "Gagal masuk" : mode === "daftar" ? "Pendaftaran gagal" : "Reset gagal",
        toSafeUiErrorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.card }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[styles.topBar, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
          <Pressable onPress={() => router.replace("/home" as never)} accessibilityLabel="Kembali ke beranda">
            <EbryWordmark size={30} />
          </Pressable>
          <Pressable
            onPress={() => router.replace("/home" as never)}
            style={styles.homeLinkBtn}
          >
            <Text style={[styles.homeLinkText, { color: colors.mutedForeground }]}>Beranda</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {mode !== "lupa" ? (
            <View style={[styles.tabRow, { borderBottomColor: colors.border }]}>
              {(
                [
                  { id: "masuk", label: "Masuk" },
                  { id: "daftar", label: "Daftar akun" },
                ] as const
              ).map((t) => {
                const active = mode === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => switchMode(t.id)}
                    style={[
                      styles.tabItem,
                      { borderBottomColor: active ? colors.primary : "transparent" },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        {
                          color: active ? colors.foreground : colors.mutedForeground,
                          fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                        },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {awaitingEmail ? (
            <View style={[styles.noticeCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <MailCheck size={28} color={colors.primary} />
              <Text style={[styles.heading, { color: colors.foreground }]}>Cek email Anda</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Tautan verifikasi akun sudah dikirim ke {awaitingEmail}. Setelah verifikasi, silakan masuk
                kembali ke Ebrystore.
              </Text>
              <Button label="Kembali ke Masuk" onPress={() => switchMode("masuk")} />
            </View>
          ) : resetSent ? (
            <View style={[styles.noticeCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <MailCheck size={28} color={colors.primary} />
              <Text style={[styles.heading, { color: colors.foreground }]}>Tautan reset dikirim</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Periksa kotak masuk {email.trim()} untuk mengatur ulang kata sandi akun Anda.
              </Text>
              <Button label="Kembali ke Masuk" onPress={() => switchMode("masuk")} />
            </View>
          ) : (
            <View style={styles.formWrap}>
              <View style={styles.titleBlock}>
                <Text style={[styles.heading, { color: colors.foreground }]}>
                  {mode === "masuk"
                    ? "Masuk ke Ebrystore"
                    : mode === "daftar"
                      ? "Buat akun Ebrystore"
                      : "Atur ulang kata sandi"}
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  {mode === "masuk"
                    ? "Lanjutkan ke Teras, pesanan produk digital, jasa, dan obrolan toko."
                    : mode === "daftar"
                      ? "Satu akun untuk bertransaksi via QRIS, Saldo Ebrystore, dan chat toko."
                      : "Masukkan email akun Anda untuk menerima tautan pengaturan ulang kata sandi."}
                </Text>
              </View>

              {mode !== "lupa" ? (
                <>
                  <Pressable
                    onPress={() => void handleGoogleSignIn()}
                    disabled={googleBusy}
                    style={({ pressed }) => [
                      styles.googleBtn,
                      {
                        backgroundColor: pressed ? colors.surface : colors.card,
                        borderColor: colors.border,
                        opacity: googleBusy ? 0.6 : 1,
                      },
                    ]}
                  >
                    <GoogleLogoSvg size={18} />
                    <Text style={[styles.googleText, { color: colors.foreground }]}>
                      {mode === "masuk" ? "Masuk dengan Google" : "Daftar dengan Google"}
                    </Text>
                  </Pressable>

                  <View style={styles.dividerRow}>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                    <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>
                      atau lanjut dengan email
                    </Text>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                  </View>
                </>
              ) : null}

              {mode === "daftar" ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Nama lengkap</Text>
                  <TextInput
                    value={fullName}
                    onChangeText={(v) => {
                      setFullName(v);
                      setErrors((e) => ({ ...e, name: "" }));
                    }}
                    placeholder="Nama lengkap Anda"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.card,
                        borderColor: errors.name ? colors.destructive : colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  {errors.name ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>{errors.name}</Text>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.foreground }]}>Email</Text>
                <TextInput
                  value={email}
                  onChangeText={(v) => {
                    setEmail(v);
                    setErrors((e) => ({ ...e, email: "" }));
                  }}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                  placeholder="nama@email.com"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.card,
                      borderColor: errors.email ? colors.destructive : colors.border,
                      color: colors.foreground,
                    },
                  ]}
                />
                {errors.email ? (
                  <Text style={[styles.errText, { color: colors.destructive }]}>{errors.email}</Text>
                ) : null}
              </View>

              {mode !== "lupa" ? (
                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: colors.foreground }]}>Kata sandi</Text>
                    {mode === "masuk" ? (
                      <Pressable onPress={() => switchMode("lupa")}>
                        <Text style={[styles.inlineLink, { color: colors.primary }]}>
                          Lupa kata sandi?
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={styles.pwWrap}>
                    <TextInput
                      value={password}
                      onChangeText={(v) => {
                        setPassword(v);
                        setErrors((e) => ({ ...e, password: "" }));
                      }}
                      secureTextEntry={!showPassword}
                      placeholder="Minimal 8 karakter"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        styles.pwInput,
                        {
                          backgroundColor: colors.card,
                          borderColor: errors.password ? colors.destructive : colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    <Pressable
                      accessibilityLabel={showPassword ? "Sembunyikan sandi" : "Tampilkan sandi"}
                      onPress={() => setShowPassword((v) => !v)}
                      style={styles.eyeBtn}
                    >
                      {showPassword ? (
                        <EyeOff size={18} color={colors.mutedForeground} />
                      ) : (
                        <Eye size={18} color={colors.mutedForeground} />
                      )}
                    </Pressable>
                  </View>
                  {errors.password ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>{errors.password}</Text>
                  ) : null}

                  {mode === "daftar" && password.length > 0 ? (
                    <View style={styles.strengthBox}>
                      <View style={styles.strengthBars}>
                        {[1, 2, 3, 4].map((n) => (
                          <View
                            key={n}
                            style={[
                              styles.strengthBar,
                              {
                                backgroundColor:
                                  strength.score >= n
                                    ? strength.score >= 3
                                      ? colors.success
                                      : colors.warning
                                    : colors.border,
                              },
                            ]}
                          />
                        ))}
                      </View>
                      <Text style={[styles.strengthLabel, { color: colors.mutedForeground }]}>
                        Kekuatan: {strength.label}
                      </Text>
                      <View style={styles.checkChipsRow}>
                        {strength.checks.map((chk) => (
                          <View
                            key={chk.label}
                            style={[
                              styles.checkChip,
                              {
                                backgroundColor: chk.ok ? colors.successSoft : colors.surface,
                                borderColor: chk.ok ? colors.success : colors.border,
                              },
                            ]}
                          >
                            {chk.ok ? <Check size={11} color={colors.success} /> : null}
                            <Text
                              style={{
                                fontFamily: FONTS.bodyMedium,
                                fontSize: 11,
                                color: chk.ok ? colors.success : colors.mutedForeground,
                              }}
                            >
                              {chk.label}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {mode === "daftar" ? (
                <View style={styles.field}>
                  <Pressable
                    onPress={() => {
                      setTermsAccepted((v) => !v);
                      setErrors((e) => ({ ...e, terms: "" }));
                    }}
                    style={styles.termsRow}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: termsAccepted ? colors.primary : colors.border,
                          backgroundColor: termsAccepted ? colors.primary : colors.card,
                        },
                      ]}
                    >
                      {termsAccepted ? <Check size={13} color={colors.primaryForeground} /> : null}
                    </View>
                    <Text style={[styles.termsText, { color: colors.mutedForeground }]}>
                      Saya menyetujui Syarat & Ketentuan serta Kebijakan Privasi Ebrystore.
                    </Text>
                  </Pressable>
                  {errors.terms ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>{errors.terms}</Text>
                  ) : null}
                </View>
              ) : null}

              <Button
                label={
                  mode === "masuk"
                    ? "Masuk"
                    : mode === "daftar"
                      ? "Buat akun"
                      : "Kirim tautan reset"
                }
                trailingIcon={<ArrowRight size={16} color={colors.primaryForeground} />}
                loading={busy}
                onPress={() => void handleSubmit()}
                style={{ borderRadius: RADIUS.control, minHeight: 48, marginTop: 4 }}
              />

              <View style={styles.switchFooter}>
                {mode === "masuk" ? (
                  <Pressable onPress={() => switchMode("daftar")}>
                    <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
                      Belum punya akun?{" "}
                      <Text style={{ color: colors.primary, fontFamily: FONTS.bodySemi }}>
                        Daftar gratis
                      </Text>
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => switchMode("masuk")}>
                    <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
                      Sudah punya akun?{" "}
                      <Text style={{ color: colors.primary, fontFamily: FONTS.bodySemi }}>
                        Masuk
                      </Text>
                    </Text>
                  </Pressable>
                )}
              </View>

              <View style={[styles.legalFoot, { borderTopColor: colors.border }]}>
                <Text style={[styles.legalText, { color: colors.mutedForeground }]}>
                  Data akun dijaga sesuai kebijakan privasi dan syarat & ketentuan Ebrystore.
                </Text>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function LoginScreen() {
  return <AuthScreenContent initialMode="masuk" />;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  homeLinkBtn: {
    minHeight: SPACING.tapMin,
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  homeLinkText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13.5,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 36,
  },
  tabRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    marginBottom: 24,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 13,
    borderBottomWidth: 2,
  },
  tabText: {
    fontSize: 14.5,
  },
  formWrap: {
    gap: 16,
  },
  titleBlock: {
    gap: 6,
  },
  heading: {
    fontFamily: FONTS.displayBold,
    fontSize: 26,
    letterSpacing: -0.6,
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 21,
  },
  googleBtn: {
    minHeight: 48,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  dividerText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  field: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13.5,
  },
  inlineLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 15,
  },
  pwWrap: {
    position: "relative",
    justifyContent: "center",
  },
  pwInput: {
    paddingRight: 46,
  },
  eyeBtn: {
    position: "absolute",
    right: 4,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  errText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  strengthBox: {
    gap: 5,
    marginTop: 4,
  },
  strengthBars: {
    flexDirection: "row",
    gap: 5,
  },
  strengthBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  strengthLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  checkChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  checkChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  termsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  termsText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  switchFooter: {
    alignItems: "center",
    paddingVertical: 6,
  },
  switchText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  legalFoot: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 16,
    marginTop: 4,
  },
  legalText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  noticeCard: {
    borderWidth: 1,
    borderRadius: RADIUS.modal,
    padding: 20,
    gap: 12,
    alignItems: "flex-start",
  },
});
