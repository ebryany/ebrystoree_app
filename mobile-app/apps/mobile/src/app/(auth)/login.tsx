import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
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
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MailCheck,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react-native";
import {
  toSafeUiErrorMessage,
  type MobileAuthSessionDTO,
  type RegisterOtpChallengeDTO,
} from "@ebrystore/shared";
import { apiRequest, setCachedApiAccessToken } from "../../services/api";
import {
  GoogleSignInCancelledError,
  signInWithNativeGooglePopup,
} from "../../services/googleAuth";
import { playAppSound } from "../../services/sounds";
import { supabase } from "../../services/supabase";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { Button } from "../../components/Button";
import { GoogleLogoSvg, TerasSosialEmblem, TerasWordmark } from "../../components/BrandMarks";
import {
  appAlert,
  completeActionPill,
  dismissActionPill,
  failActionPill,
  startActionPill,
} from "../../components/FeedbackHost";

type AuthMode = "masuk" | "daftar" | "lupa";
type AuthStep = "choose" | "form";
type AuthChannel = "whatsapp" | "email";
type FocusField = "name" | "email" | "phone" | "recovery" | "password" | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_DIGITS_RE = /^\d{9,15}$/;

function checkPasswordStrength(value: string) {
  const hasLen = value.length >= 8;
  const hasCase = /[a-z]/.test(value) && /[A-Z]/.test(value);
  const hasDigit = /\d/.test(value);
  const hasSymbol = /[^A-Za-z0-9]/.test(value);
  const score = [hasLen, hasCase, hasDigit, hasSymbol].filter(Boolean).length;
  const label = ["Terlalu lemah", "Lemah", "Cukup", "Kuat", "Sangat kuat"][score] ?? "Lemah";
  const missing: string[] = [];
  if (!hasLen) missing.push("minimal 8 karakter");
  if (!hasCase) missing.push("huruf besar & kecil");
  if (!hasDigit) missing.push("angka");
  const hint =
    missing.length > 0
      ? `Tambahkan ${missing.slice(0, 2).join(" dan ")}.`
      : "Kata sandi kuat dan aman.";
  return { score, label, hint };
}

/**
 * Layar Autentikasi Teras Sosial (v1.4.0):
 * - Langkah 1 ("choose"): 3 tombol seragam tanpa deskripsi di dalam tombol:
 *     Masuk  -> Login ke Google | Login via WhatsApp | Login via Email
 *     Daftar -> Daftar dengan Google | Daftar via WhatsApp | Daftar via Email
 * - Langkah 2 ("form"): Form ringkas terfokus khusus jalur WhatsApp atau Email yang dipilih.
 * - Langkah 3 (OTP): Verifikasi 6 digit OTP EbryStore (WhatsApp / Email) dengan auto-submit.
 */
export function AuthScreenContent({ initialMode = "masuk" }: { initialMode?: AuthMode }) {
  const { colors, isDark } = useTheme();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [authStep, setAuthStep] = useState<AuthStep>(initialMode === "lupa" ? "form" : "choose");
  const [authChannel, setAuthChannel] = useState<AuthChannel>("whatsapp");
  const [focusedField, setFocusedField] = useState<FocusField>(null);
  const [showRecoveryField, setShowRecoveryField] = useState(false);

  // Input form
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Status & OTP
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [otpChallenge, setOtpChallenge] = useState<RegisterOtpChallengeDTO | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState("");
  const [resendLeft, setResendLeft] = useState(0);
  const [resending, setResending] = useState(false);

  const otpInputRef = useRef<TextInput | null>(null);
  const passwordInputRef = useRef<TextInput | null>(null);
  const emailInputRef = useRef<TextInput | null>(null);
  const phoneInputRef = useRef<TextInput | null>(null);
  const verifyingRef = useRef(false);

  const cursorOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!otpChallenge) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(cursorOpacity, { toValue: 0.15, duration: 520, useNativeDriver: true }),
        Animated.timing(cursorOpacity, { toValue: 1, duration: 520, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [cursorOpacity, otpChallenge]);

  const strength = useMemo(() => checkPasswordStrength(password), [password]);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const timer = setInterval(() => {
      setResendLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendLeft]);

  useEffect(() => {
    if (!otpChallenge) return;
    const t = setTimeout(() => otpInputRef.current?.focus(), 140);
    return () => clearTimeout(t);
  }, [otpChallenge]);

  function switchMode(next: AuthMode, keepStep = false) {
    setMode(next);
    setAuthStep(next === "lupa" ? "form" : keepStep ? authStep : "choose");
    setErrors({});
    setResetSent(false);
    setOtpChallenge(null);
    setOtpCode("");
    setOtpError("");
    setResendLeft(0);
    setFocusedField(null);
  }

  function openChannelForm(channel: AuthChannel) {
    setAuthChannel(channel);
    setAuthStep("form");
    setErrors({});
    setFocusedField(null);
  }

  function handleBackPress() {
    if (otpChallenge) {
      setOtpChallenge(null);
      setOtpCode("");
      setOtpError("");
      return;
    }
    if (mode === "lupa") {
      switchMode("masuk");
      return;
    }
    if (authStep === "form") {
      setAuthStep("choose");
      setErrors({});
      setFocusedField(null);
    }
  }

  function inputBoxStyle(field: Exclude<FocusField, null>, hasError?: boolean) {
    const active = focusedField === field;
    return [
      styles.inputShell,
      {
        backgroundColor: active ? colors.card : colors.surface,
        borderColor: hasError
          ? colors.destructive
          : active
            ? colors.foreground
            : colors.border,
        borderWidth: active || hasError ? 1.5 : 1,
      },
    ];
  }

  function validate(): boolean {
    const next: Record<string, string> = {};

    if (mode === "lupa") {
      const trimmedEmail = email.trim();
      if (!trimmedEmail) next.email = "Email wajib diisi.";
      else if (!EMAIL_RE.test(trimmedEmail)) {
        next.email = "Masukkan alamat email dengan format nama@domain.com.";
      }
      setErrors(next);
      return Object.keys(next).length === 0;
    }

    if (mode === "daftar" && fullName.trim().length < 2) {
      next.name = "Nama lengkap minimal 2 karakter.";
    }

    if (authChannel === "email") {
      const trimmedEmail = email.trim();
      if (!trimmedEmail) next.email = "Email wajib diisi.";
      else if (!EMAIL_RE.test(trimmedEmail)) {
        next.email = "Format email tidak valid (contoh: nama@email.com).";
      }
    } else {
      const digits = phone.replace(/\D/g, "");
      if (!digits) next.phone = "Nomor WhatsApp wajib diisi.";
      else if (!PHONE_DIGITS_RE.test(digits)) {
        next.phone = "Masukkan nomor WhatsApp aktif (contoh: 081234567890).";
      }
      if (mode === "daftar") {
        const optEmail = recoveryEmail.trim();
        if (optEmail && !EMAIL_RE.test(optEmail)) {
          next.recoveryEmail = "Format email pemulihan tidak valid.";
        }
      }
    }

    if (!password) next.password = "Kata sandi wajib diisi.";
    else if (password.length < 8) next.password = "Kata sandi minimal 8 karakter.";

    if (mode === "daftar" && !termsAccepted) {
      next.terms = "Setujui Syarat & Ketentuan serta Kebijakan Privasi untuk melanjutkan.";
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleGoogleSignIn() {
    if (googleBusy || busy) return;
    setGoogleBusy(true);
    const pillId = startActionPill("Membuka pilihan akun Google...");
    try {
      const authMode = mode === "daftar" ? "daftar" : "masuk";
      const session = await signInWithNativeGooglePopup(authMode);
      playAppSound("success");
      completeActionPill(
        pillId,
        session.isNewUser
          ? "Akun aktif · Selamat datang di Teras Sosial!"
          : "Berhasil masuk dengan Google",
        { silent: true },
      );
      router.replace("/(buyer)/teras");
    } catch (err) {
      dismissActionPill();
      if (err instanceof GoogleSignInCancelledError) {
        return;
      }
      appAlert(
        mode === "daftar" ? "Daftar dengan Google gagal" : "Login ke Google gagal",
        toSafeUiErrorMessage(err),
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  async function requestRegisterOtp(isResend = false) {
    if (isResend) setResending(true);
    else setBusy(true);
    setOtpError("");

    const channelLabel = authChannel === "whatsapp" ? "WhatsApp" : "Email";
    const pillId = startActionPill(`Mengirim OTP EbryStore ke ${channelLabel}...`);
    try {
      const payload =
        authChannel === "email"
          ? {
              channel: "email" as const,
              fullName: fullName.trim(),
              email: email.trim().toLowerCase(),
              password,
            }
          : {
              channel: "whatsapp" as const,
              fullName: fullName.trim(),
              phone: phone.trim(),
              ...(recoveryEmail.trim() ? { email: recoveryEmail.trim().toLowerCase() } : {}),
              password,
            };

      const res = await apiRequest<RegisterOtpChallengeDTO>("/v1/auth/register/otp/request", {
        method: "POST",
        auth: false,
        body: payload,
      });

      setOtpChallenge(res.data);
      setOtpCode("");
      setResendLeft(res.data.resendCooldownSec || 60);
      completeActionPill(pillId, `OTP EbryStore terkirim via ${channelLabel}`);
    } catch (err) {
      dismissActionPill();
      appAlert(`Gagal mengirim OTP ${channelLabel}`, toSafeUiErrorMessage(err));
    } finally {
      if (isResend) setResending(false);
      else setBusy(false);
    }
  }

  async function handleVerifyOtp(codeInput?: string) {
    const challenge = otpChallenge;
    const cleanCode = (codeInput ?? otpCode).replace(/\D/g, "").slice(0, 6);
    if (!challenge || cleanCode.length !== 6 || verifyingRef.current) return;

    verifyingRef.current = true;
    setBusy(true);
    setOtpError("");
    const pillId = startActionPill("Memverifikasi OTP EbryStore...");
    try {
      const res = await apiRequest<MobileAuthSessionDTO>("/v1/auth/register/otp/verify", {
        method: "POST",
        auth: false,
        body: {
          challengeId: challenge.challengeId,
          code: cleanCode,
          password,
        },
      });

      const session = res.data;
      if (!session?.accessToken || !session?.refreshToken) {
        throw new Error("Sesi akun tidak diterima. Silakan masuk kembali.");
      }

      setCachedApiAccessToken(session.accessToken);
      const { error: setErr } = await supabase.auth.setSession({
        access_token: session.accessToken,
        refresh_token: session.refreshToken,
      });
      if (setErr) throw setErr;
      if (session.user?.id) {
        useSessionStore.getState().setAuth(session.user.id);
      }

      playAppSound("success");
      completeActionPill(pillId, "Akun aktif · Selamat datang di Teras Sosial!", { silent: true });
      router.replace("/(buyer)/teras");
    } catch (err) {
      const msg = toSafeUiErrorMessage(err);
      setOtpError(msg);
      setOtpCode("");
      failActionPill(pillId, "Verifikasi OTP gagal");
      setTimeout(() => otpInputRef.current?.focus(), 100);
    } finally {
      verifyingRef.current = false;
      setBusy(false);
    }
  }

  function handleOtpChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    setOtpCode(digits);
    if (otpError) setOtpError("");
    if (digits.length === 6) {
      void handleVerifyOtp(digits);
    }
  }

  async function handleSubmit() {
    if (!validate()) return;

    if (mode === "daftar") {
      await requestRegisterOtp(false);
      return;
    }

    setBusy(true);
    try {
      if (mode === "lupa") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: "https://app.ebrystore.my.id/auth",
        });
        if (error) throw error;
        setResetSent(true);
        return;
      }

      const loginIdentifier = authChannel === "whatsapp" ? phone.trim() : email.trim();
      const pillId = startActionPill("Masuk ke Teras Sosial...");
      try {
        const res = await apiRequest<MobileAuthSessionDTO>("/v1/auth/login", {
          method: "POST",
          auth: false,
          body: {
            identifier: loginIdentifier,
            password,
          },
        });
        const session = res.data;
        if (!session?.accessToken || !session?.refreshToken) {
          throw new Error("Gagal memuat sesi akun.");
        }
        setCachedApiAccessToken(session.accessToken);
        const { error: setErr } = await supabase.auth.setSession({
          access_token: session.accessToken,
          refresh_token: session.refreshToken,
        });
        if (setErr) throw setErr;
        if (session.user?.id) {
          useSessionStore.getState().setAuth(session.user.id);
        }
        playAppSound("success");
        completeActionPill(pillId, "Berhasil masuk", { silent: true });
        router.replace("/(buyer)/teras");
      } catch (err) {
        dismissActionPill();
        throw err;
      }
    } catch (err) {
      appAlert(
        mode === "masuk" ? "Gagal masuk" : "Reset gagal",
        toSafeUiErrorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  const showBackArrow = Boolean(otpChallenge) || mode === "lupa" || authStep === "form";
  const methodBtnBg = isDark ? "#151519" : "#FFFFFF";
  const methodBtnBorder = isDark ? "rgba(255,255,255,0.14)" : "rgba(10,10,10,0.13)";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Bar Ringkas */}
        <View style={styles.topBar}>
          {showBackArrow ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali"
              onPress={handleBackPress}
              style={({ pressed }) => [
                styles.circleAction,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <ArrowLeft size={19} color={colors.foreground} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Beranda Teras Sosial"
              onPress={() => router.replace("/home" as never)}
            >
              <TerasWordmark />
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali ke beranda"
            onPress={() => router.replace("/home" as never)}
            style={({ pressed }) => [
              styles.homePill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.homePillText, { color: colors.foreground }]}
            >
              Beranda
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            !otpChallenge && authStep === "choose" && mode !== "lupa" && styles.scrollChoose,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {otpChallenge ? (
            /* ======================== LANGKAH 3: VERIFIKASI OTP 6 DIGIT ======================== */
            <View style={styles.otpContainer}>
              <View style={styles.stepPillRow}>
                <View
                  style={[
                    styles.stepChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text
                    allowFontScaling={false}
                    style={[styles.stepChipText, { color: colors.mutedForeground }]}
                  >
                    Verifikasi OTP EbryStore
                  </Text>
                </View>

                <View
                  style={[
                    styles.channelStatusChip,
                    {
                      backgroundColor:
                        otpChallenge.channel === "whatsapp" ? colors.successSoft : colors.infoSoft,
                    },
                  ]}
                >
                  {otpChallenge.channel === "whatsapp" ? (
                    <MessageCircle size={13} color={colors.success} />
                  ) : (
                    <Mail size={13} color={colors.info} />
                  )}
                  <Text
                    allowFontScaling={false}
                    style={[
                      styles.channelStatusText,
                      {
                        color:
                          otpChallenge.channel === "whatsapp" ? colors.success : colors.info,
                      },
                    ]}
                  >
                    {otpChallenge.channel === "whatsapp" ? "WhatsApp" : "Email"}
                  </Text>
                </View>
              </View>

              <View style={styles.heroBlock}>
                <Text style={[styles.heading, { color: colors.foreground }]}>
                  Masukkan kode OTP
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  Ketik 6 digit kode OTP EbryStore yang dikirim ke{" "}
                  <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                    {otpChallenge.maskedDestination}
                  </Text>
                  . Berlaku 5 menit.
                </Text>
              </View>

              <Pressable
                accessibilityLabel="Masukkan 6 digit kode OTP"
                onPress={() => otpInputRef.current?.focus()}
                style={styles.otpBoxesWrap}
              >
                <TextInput
                  ref={otpInputRef}
                  value={otpCode}
                  onChangeText={handleOtpChange}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="sms-otp"
                  maxLength={6}
                  caretHidden
                  editable={!busy}
                  style={styles.otpHiddenInput}
                />
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const char = otpCode[idx] ?? "";
                  const isFocused = otpCode.length === idx || (idx === 5 && otpCode.length === 6);
                  return (
                    <View
                      key={idx}
                      style={[
                        styles.otpDigitBox,
                        {
                          backgroundColor: isFocused ? colors.card : colors.surface,
                          borderColor: otpError
                            ? colors.destructive
                            : isFocused || char
                              ? colors.foreground
                              : colors.border,
                          borderWidth: isFocused || otpError ? 1.8 : 1,
                        },
                      ]}
                    >
                      {char ? (
                        <Text
                          style={[
                            styles.otpDigitText,
                            TYPOGRAPHY.tabular,
                            { color: colors.foreground },
                          ]}
                        >
                          {char}
                        </Text>
                      ) : isFocused && !busy ? (
                        <Animated.View
                          style={[
                            styles.otpCursor,
                            { backgroundColor: colors.foreground, opacity: cursorOpacity },
                          ]}
                        />
                      ) : null}
                    </View>
                  );
                })}
              </Pressable>

              {otpError ? (
                <View
                  style={[
                    styles.otpErrorBox,
                    { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive },
                  ]}
                >
                  <Text style={[styles.otpErrorText, { color: colors.destructive }]}>
                    {otpError}
                  </Text>
                </View>
              ) : null}

              <Button
                label="Verifikasi & Buat Akun"
                loading={busy}
                disabled={otpCode.length !== 6}
                onPress={() => void handleVerifyOtp()}
                style={styles.primaryCta}
              />

              <View style={styles.otpActionsRow}>
                <Pressable
                  disabled={resendLeft > 0 || resending || busy}
                  onPress={() => void requestRegisterOtp(true)}
                  style={[
                    styles.otpGhostBtn,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      opacity: resendLeft > 0 || resending ? 0.55 : 1,
                    },
                  ]}
                >
                  <RefreshCw size={14} color={colors.foreground} />
                  <Text
                    allowFontScaling={false}
                    style={[styles.otpGhostText, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  >
                    {resending
                      ? "Mengirim ulang..."
                      : resendLeft > 0
                        ? `Kirim ulang (${resendLeft}d)`
                        : "Kirim ulang OTP"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setOtpChallenge(null);
                    setOtpCode("");
                    setOtpError("");
                  }}
                  style={styles.otpTextLink}
                >
                  <Text
                    allowFontScaling={false}
                    style={[styles.otpTextLinkLabel, { color: colors.mutedForeground }]}
                  >
                    Ubah nomor atau email
                  </Text>
                </Pressable>
              </View>

              <View
                style={[
                  styles.securityBanner,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <ShieldCheck size={15} color={colors.mutedForeground} />
                <Text style={[styles.securityBannerText, { color: colors.mutedForeground }]}>
                  Jangan bagikan kode OTP EbryStore ini kepada siapa pun.
                </Text>
              </View>
            </View>
          ) : resetSent ? (
            /* ======================== RESET PASSWORD TERKIRIM ======================== */
            <View style={styles.resetDoneWrap}>
              <View
                style={[
                  styles.resetIconBox,
                  { backgroundColor: colors.successSoft, borderColor: colors.success },
                ]}
              >
                <MailCheck size={28} color={colors.success} />
              </View>
              <Text style={[styles.heading, { color: colors.foreground, textAlign: "center" }]}>
                Tautan reset terkirim
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground, textAlign: "center" }]}>
                Periksa kotak masuk atau folder spam pada{" "}
                <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                  {email.trim()}
                </Text>{" "}
                untuk membuat kata sandi baru.
              </Text>
              <Button
                label="Kembali ke halaman masuk"
                onPress={() => switchMode("masuk")}
                style={[styles.primaryCta, { width: "100%", marginTop: 8 }]}
              />
            </View>
          ) : authStep === "choose" && mode !== "lupa" ? (
            /* ======================== LANGKAH 1: PILIH 3 METODE (BERSIH, TANPA DESKRIPSI) ======================== */
            <View style={styles.chooseWrap}>
              <View style={styles.brandHero}>
                <TerasSosialEmblem size={58} />
                <Text style={[styles.chooseHeading, { color: colors.foreground }]}>
                  {mode === "masuk" ? "Masuk ke Teras Sosial" : "Daftar Teras Sosial"}
                </Text>
              </View>

              {/* Segmented Switcher Masuk | Daftar */}
              <View
                style={[
                  styles.segmentWrap,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {(
                  [
                    { id: "masuk" as const, label: "Masuk" },
                    { id: "daftar" as const, label: "Daftar" },
                  ] as const
                ).map((t) => {
                  const active = mode === t.id;
                  return (
                    <Pressable
                      key={t.id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => switchMode(t.id)}
                      style={[
                        styles.segmentBtn,
                        active && [
                          styles.segmentBtnActive,
                          {
                            backgroundColor: colors.card,
                            borderColor: isDark
                              ? "rgba(255,255,255,0.14)"
                              : "rgba(10,10,10,0.08)",
                          },
                        ],
                      ]}
                    >
                      <Text
                        allowFontScaling={false}
                        numberOfLines={1}
                        style={[
                          styles.segmentText,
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

              {/* 3 Tombol Seragam Tanpa Deskripsi */}
              <View style={styles.methodStack}>
                {/* 1. Google */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    mode === "masuk" ? "Login ke Google" : "Daftar dengan Google"
                  }
                  onPress={() => void handleGoogleSignIn()}
                  disabled={googleBusy || busy}
                  style={({ pressed }) => [
                    styles.methodBtn,
                    {
                      backgroundColor: pressed ? colors.surface : methodBtnBg,
                      borderColor: methodBtnBorder,
                      opacity: googleBusy ? 0.7 : 1,
                      transform: [{ scale: pressed ? 0.99 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.methodIconSlot}>
                    {googleBusy ? (
                      <ActivityIndicator size="small" color={colors.foreground} />
                    ) : (
                      <GoogleLogoSvg size={20} />
                    )}
                  </View>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[styles.methodBtnLabel, { color: colors.foreground }]}
                  >
                    {googleBusy
                      ? "Membuka Google..."
                      : mode === "masuk"
                        ? "Login ke Google"
                        : "Daftar dengan Google"}
                  </Text>
                  <View style={styles.methodEndSpacer} />
                </Pressable>

                {/* 2. WhatsApp */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    mode === "masuk" ? "Login via WhatsApp" : "Daftar via WhatsApp"
                  }
                  onPress={() => openChannelForm("whatsapp")}
                  disabled={googleBusy || busy}
                  style={({ pressed }) => [
                    styles.methodBtn,
                    {
                      backgroundColor: pressed ? colors.surface : methodBtnBg,
                      borderColor: methodBtnBorder,
                      transform: [{ scale: pressed ? 0.99 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.methodIconSlot}>
                    <MessageCircle size={20} color={colors.success} strokeWidth={2.1} />
                  </View>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[styles.methodBtnLabel, { color: colors.foreground }]}
                  >
                    {mode === "masuk" ? "Login via WhatsApp" : "Daftar via WhatsApp"}
                  </Text>
                  <View style={styles.methodEndSpacer} />
                </Pressable>

                {/* 3. Email */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={mode === "masuk" ? "Login via Email" : "Daftar via Email"}
                  onPress={() => openChannelForm("email")}
                  disabled={googleBusy || busy}
                  style={({ pressed }) => [
                    styles.methodBtn,
                    {
                      backgroundColor: pressed ? colors.surface : methodBtnBg,
                      borderColor: methodBtnBorder,
                      transform: [{ scale: pressed ? 0.99 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.methodIconSlot}>
                    <Mail size={20} color={colors.foreground} strokeWidth={2} />
                  </View>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[styles.methodBtnLabel, { color: colors.foreground }]}
                  >
                    {mode === "masuk" ? "Login via Email" : "Daftar via Email"}
                  </Text>
                  <View style={styles.methodEndSpacer} />
                </Pressable>
              </View>

              {/* Footer Ringkas */}
              <View style={styles.chooseFooter}>
                {mode === "masuk" ? (
                  <Pressable onPress={() => switchMode("lupa")} hitSlop={8}>
                    <Text
                      allowFontScaling={false}
                      style={[styles.inlineLink, { color: colors.mutedForeground }]}
                    >
                      Lupa kata sandi?
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => switchMode(mode === "masuk" ? "daftar" : "masuk")}
                  hitSlop={8}
                >
                  <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
                    {mode === "masuk" ? "Belum punya akun? " : "Sudah punya akun? "}
                    <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                      {mode === "masuk" ? "Daftar" : "Masuk"}
                    </Text>
                  </Text>
                </Pressable>

                <View style={styles.trustFootnote}>
                  <ShieldCheck size={13.5} color={colors.mutedForeground} />
                  <Text style={[styles.trustFootText, { color: colors.mutedForeground }]}>
                    Verifikasi aman dengan OTP EbryStore
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            /* ======================== LANGKAH 2: FORM TERFOKUS (WA / EMAIL / LUPA SANDI) ======================== */
            <View style={styles.formWrap}>
              <View style={styles.heroBlock}>
                {mode !== "lupa" ? (
                  <View style={styles.channelBadgeRow}>
                    <View
                      style={[
                        styles.channelStatusChip,
                        {
                          backgroundColor:
                            authChannel === "whatsapp" ? colors.successSoft : colors.infoSoft,
                        },
                      ]}
                    >
                      {authChannel === "whatsapp" ? (
                        <MessageCircle size={13} color={colors.success} />
                      ) : (
                        <Mail size={13} color={colors.info} />
                      )}
                      <Text
                        allowFontScaling={false}
                        style={[
                          styles.channelStatusText,
                          { color: authChannel === "whatsapp" ? colors.success : colors.info },
                        ]}
                      >
                        {authChannel === "whatsapp" ? "WhatsApp" : "Email"}
                      </Text>
                    </View>
                  </View>
                ) : null}

                <Text style={[styles.heading, { color: colors.foreground }]}>
                  {mode === "lupa"
                    ? "Atur ulang kata sandi"
                    : mode === "masuk"
                      ? authChannel === "whatsapp"
                        ? "Login via WhatsApp"
                        : "Login via Email"
                      : authChannel === "whatsapp"
                        ? "Daftar via WhatsApp"
                        : "Daftar via Email"}
                </Text>

                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  {mode === "lupa"
                    ? "Masukkan email terdaftar untuk menerima tautan pemulihan kata sandi."
                    : mode === "masuk"
                      ? authChannel === "whatsapp"
                        ? "Masukkan nomor WhatsApp dan kata sandi akun Teras Sosial Anda."
                        : "Masukkan alamat email dan kata sandi akun Teras Sosial Anda."
                      : authChannel === "whatsapp"
                        ? "Kami akan mengirim 6 digit OTP EbryStore ke nomor WhatsApp Anda."
                        : "Kami akan mengirim 6 digit OTP EbryStore ke alamat email Anda."}
                </Text>
              </View>

              {/* Field Nama Lengkap (Daftar) */}
              {mode === "daftar" ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Nama lengkap</Text>
                  <View style={inputBoxStyle("name", Boolean(errors.name))}>
                    <UserRound size={17} color={colors.mutedForeground} />
                    <TextInput
                      value={fullName}
                      onChangeText={(v) => {
                        setFullName(v);
                        if (errors.name) setErrors((e) => ({ ...e, name: "" }));
                      }}
                      onFocus={() => setFocusedField("name")}
                      onBlur={() => setFocusedField((prev) => (prev === "name" ? null : prev))}
                      returnKeyType="next"
                      onSubmitEditing={() =>
                        authChannel === "email"
                          ? emailInputRef.current?.focus()
                          : phoneInputRef.current?.focus()
                      }
                      placeholder="Masukkan nama Anda"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.inputInner, { color: colors.foreground }]}
                    />
                  </View>
                  {errors.name ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.name}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Field Email atau WhatsApp */}
              {mode === "lupa" || authChannel === "email" ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Alamat email</Text>
                  <View style={inputBoxStyle("email", Boolean(errors.email))}>
                    <Mail size={17} color={colors.mutedForeground} />
                    <TextInput
                      ref={emailInputRef}
                      value={email}
                      onChangeText={(v) => {
                        setEmail(v);
                        if (errors.email) setErrors((e) => ({ ...e, email: "" }));
                      }}
                      onFocus={() => setFocusedField("email")}
                      onBlur={() => setFocusedField((prev) => (prev === "email" ? null : prev))}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      autoComplete="email"
                      returnKeyType={mode === "lupa" ? "done" : "next"}
                      onSubmitEditing={() =>
                        mode === "lupa" ? void handleSubmit() : passwordInputRef.current?.focus()
                      }
                      placeholder="nama@email.com"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.inputInner, { color: colors.foreground }]}
                    />
                    {email.length > 0 ? (
                      <Pressable
                        accessibilityLabel="Hapus email"
                        onPress={() => setEmail("")}
                        hitSlop={8}
                      >
                        <X size={16} color={colors.mutedForeground} />
                      </Pressable>
                    ) : null}
                  </View>
                  {errors.email ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.email}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <>
                  <View style={styles.field}>
                    <Text style={[styles.label, { color: colors.foreground }]}>
                      Nomor WhatsApp
                    </Text>
                    <View
                      style={[
                        styles.phoneShell,
                        {
                          backgroundColor:
                            focusedField === "phone" ? colors.card : colors.surface,
                          borderColor: errors.phone
                            ? colors.destructive
                            : focusedField === "phone"
                              ? colors.foreground
                              : colors.border,
                          borderWidth: focusedField === "phone" || errors.phone ? 1.5 : 1,
                        },
                      ]}
                    >
                      <View style={[styles.phonePrefix, { borderRightColor: colors.border }]}>
                        <Text
                          allowFontScaling={false}
                          style={[styles.phonePrefixText, { color: colors.foreground }]}
                        >
                          +62
                        </Text>
                      </View>
                      <TextInput
                        ref={phoneInputRef}
                        value={phone}
                        onChangeText={(v) => {
                          setPhone(v);
                          if (errors.phone) setErrors((e) => ({ ...e, phone: "" }));
                        }}
                        onFocus={() => setFocusedField("phone")}
                        onBlur={() => setFocusedField((prev) => (prev === "phone" ? null : prev))}
                        keyboardType="phone-pad"
                        autoComplete="tel"
                        returnKeyType="next"
                        onSubmitEditing={() => passwordInputRef.current?.focus()}
                        placeholder="0812-3456-7890"
                        placeholderTextColor={colors.mutedForeground}
                        style={[styles.phoneInput, { color: colors.foreground }]}
                      />
                    </View>
                    {errors.phone ? (
                      <Text style={[styles.errText, { color: colors.destructive }]}>
                        {errors.phone}
                      </Text>
                    ) : null}
                  </View>

                  {mode === "daftar" ? (
                    !showRecoveryField ? (
                      <Pressable
                        onPress={() => setShowRecoveryField(true)}
                        style={styles.optionalToggle}
                      >
                        <Plus size={14} color={colors.mutedForeground} />
                        <Text style={[styles.optionalToggleText, { color: colors.mutedForeground }]}>
                          Tambah email pemulihan (opsional)
                        </Text>
                      </Pressable>
                    ) : (
                      <View style={styles.field}>
                        <View style={styles.labelRow}>
                          <Text style={[styles.label, { color: colors.foreground }]}>
                            Email pemulihan
                          </Text>
                          <Pressable
                            onPress={() => {
                              setShowRecoveryField(false);
                              setRecoveryEmail("");
                              setErrors((e) => ({ ...e, recoveryEmail: "" }));
                            }}
                          >
                            <Text style={[styles.inlineLink, { color: colors.mutedForeground }]}>
                              Sembunyikan
                            </Text>
                          </Pressable>
                        </View>
                        <View style={inputBoxStyle("recovery", Boolean(errors.recoveryEmail))}>
                          <Mail size={17} color={colors.mutedForeground} />
                          <TextInput
                            value={recoveryEmail}
                            onChangeText={(v) => {
                              setRecoveryEmail(v);
                              if (errors.recoveryEmail) {
                                setErrors((e) => ({ ...e, recoveryEmail: "" }));
                              }
                            }}
                            onFocus={() => setFocusedField("recovery")}
                            onBlur={() =>
                              setFocusedField((prev) => (prev === "recovery" ? null : prev))
                            }
                            autoCapitalize="none"
                            keyboardType="email-address"
                            placeholder="nama@email.com"
                            placeholderTextColor={colors.mutedForeground}
                            style={[styles.inputInner, { color: colors.foreground }]}
                          />
                        </View>
                        {errors.recoveryEmail ? (
                          <Text style={[styles.errText, { color: colors.destructive }]}>
                            {errors.recoveryEmail}
                          </Text>
                        ) : null}
                      </View>
                    )
                  ) : null}
                </>
              )}

              {/* Field Kata Sandi */}
              {mode !== "lupa" ? (
                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, { color: colors.foreground }]}>Kata sandi</Text>
                    {mode === "masuk" ? (
                      <Pressable onPress={() => switchMode("lupa")} hitSlop={8}>
                        <Text style={[styles.inlineLink, { color: colors.foreground }]}>
                          Lupa sandi?
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={inputBoxStyle("password", Boolean(errors.password))}>
                    <Lock size={17} color={colors.mutedForeground} />
                    <TextInput
                      ref={passwordInputRef}
                      value={password}
                      onChangeText={(v) => {
                        setPassword(v);
                        if (errors.password) setErrors((e) => ({ ...e, password: "" }));
                      }}
                      onFocus={() => setFocusedField("password")}
                      onBlur={() =>
                        setFocusedField((prev) => (prev === "password" ? null : prev))
                      }
                      secureTextEntry={!showPassword}
                      returnKeyType="done"
                      onSubmitEditing={() => {
                        if (mode === "masuk") void handleSubmit();
                      }}
                      placeholder="Minimal 8 karakter"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.inputInner, { color: colors.foreground }]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? "Sembunyikan sandi" : "Tampilkan sandi"}
                      onPress={() => setShowPassword((v) => !v)}
                      hitSlop={8}
                      style={styles.eyeHit}
                    >
                      {showPassword ? (
                        <EyeOff size={18} color={colors.mutedForeground} />
                      ) : (
                        <Eye size={18} color={colors.mutedForeground} />
                      )}
                    </Pressable>
                  </View>
                  {errors.password ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.password}
                    </Text>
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
                      <Text style={[styles.strengthMeta, { color: colors.mutedForeground }]}>
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            color: strength.score >= 3 ? colors.success : colors.foreground,
                          }}
                        >
                          {strength.label}
                        </Text>{" "}
                        · {strength.hint}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Checkbox Persetujuan (Daftar) */}
              {mode === "daftar" ? (
                <View style={styles.field}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: termsAccepted }}
                    onPress={() => {
                      setTermsAccepted((v) => !v);
                      if (errors.terms) setErrors((e) => ({ ...e, terms: "" }));
                    }}
                    style={styles.termsRow}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: termsAccepted
                            ? colors.primary
                            : errors.terms
                              ? colors.destructive
                              : colors.border,
                          backgroundColor: termsAccepted ? colors.primary : colors.surface,
                        },
                      ]}
                    >
                      {termsAccepted ? (
                        <Check size={13} color={colors.primaryForeground} strokeWidth={3} />
                      ) : null}
                    </View>
                    <Text style={[styles.termsText, { color: colors.mutedForeground }]}>
                      Saya menyetujui{" "}
                      <Text style={{ color: colors.foreground, fontFamily: FONTS.bodyMedium }}>
                        Syarat & Ketentuan
                      </Text>{" "}
                      serta{" "}
                      <Text style={{ color: colors.foreground, fontFamily: FONTS.bodyMedium }}>
                        Kebijakan Privasi
                      </Text>{" "}
                      Teras Sosial.
                    </Text>
                  </Pressable>
                  {errors.terms ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.terms}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Tombol Aksi Utama */}
              <Button
                label={
                  mode === "masuk"
                    ? "Masuk"
                    : mode === "daftar"
                      ? authChannel === "whatsapp"
                        ? "Kirim OTP WhatsApp"
                        : "Kirim OTP Email"
                      : "Kirim tautan reset"
                }
                trailingIcon={<ArrowRight size={16} color={colors.primaryForeground} />}
                loading={busy}
                disabled={googleBusy}
                onPress={() => void handleSubmit()}
                style={styles.primaryCta}
              />

              {/* Footer Ganti Metode */}
              {mode !== "lupa" ? (
                <View style={styles.switchFooter}>
                  <Pressable onPress={handleBackPress} hitSlop={8}>
                    <Text
                      allowFontScaling={false}
                      style={[styles.switchText, { color: colors.mutedForeground }]}
                    >
                      Pilih metode lain
                    </Text>
                  </Pressable>
                </View>
              ) : null}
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
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
    minHeight: 54,
  },
  circleAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  homePill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  homePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 40,
  },
  scrollChoose: {
    flexGrow: 1,
    justifyContent: "center",
    paddingTop: 12,
    paddingBottom: 48,
  },
  chooseWrap: {
    gap: 22,
  },
  brandHero: {
    alignItems: "center",
    gap: 14,
  },
  chooseHeading: {
    fontFamily: FONTS.displayBold,
    fontSize: 25,
    letterSpacing: -0.6,
    lineHeight: 31,
    textAlign: "center",
  },
  segmentWrap: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "transparent",
  },
  segmentBtnActive: {
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 14,
    includeFontPadding: false,
  },
  methodStack: {
    gap: 12,
  },
  methodBtn: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  methodIconSlot: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  methodBtnLabel: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.bodySemi,
    fontSize: 15,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  methodEndSpacer: {
    width: 24,
  },
  chooseFooter: {
    alignItems: "center",
    gap: 14,
    paddingTop: 6,
  },
  formWrap: {
    gap: 16,
  },
  heroBlock: {
    gap: 8,
  },
  channelBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  heading: {
    fontFamily: FONTS.displayBold,
    fontSize: 25,
    letterSpacing: -0.6,
    lineHeight: 31,
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20.5,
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
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  inlineLink: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  inputShell: {
    minHeight: 50,
    borderRadius: 13,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  inputInner: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 15,
    paddingVertical: 12,
  },
  phoneShell: {
    minHeight: 50,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  phonePrefix: {
    paddingHorizontal: 14,
    height: 50,
    borderRightWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  phonePrefixText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  phoneInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  eyeHit: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  optionalToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingVertical: 2,
  },
  optionalToggleText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  errText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  strengthBox: {
    gap: 6,
    marginTop: 2,
  },
  strengthBars: {
    flexDirection: "row",
    gap: 5,
  },
  strengthBar: {
    flex: 1,
    height: 3.5,
    borderRadius: RADIUS.full,
  },
  strengthMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  termsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 2,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  termsText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  primaryCta: {
    minHeight: 52,
    borderRadius: 14,
    marginTop: 4,
  },
  switchFooter: {
    alignItems: "center",
    paddingTop: 6,
  },
  switchText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  trustFootnote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: 2,
  },
  trustFootText: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  otpContainer: {
    gap: 18,
    paddingTop: 4,
  },
  stepPillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepChip: {
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  stepChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    includeFontPadding: false,
  },
  channelStatusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: RADIUS.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  channelStatusText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    includeFontPadding: false,
  },
  otpBoxesWrap: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    position: "relative",
    marginTop: 4,
  },
  otpHiddenInput: {
    position: "absolute",
    width: "100%",
    height: "100%",
    opacity: 0.01,
    zIndex: 2,
  },
  otpDigitBox: {
    flex: 1,
    height: 58,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  otpDigitText: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
  },
  otpCursor: {
    width: 2,
    height: 22,
    borderRadius: 1,
  },
  otpErrorBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  otpErrorText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  otpActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  otpGhostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    minHeight: 38,
  },
  otpGhostText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  otpTextLink: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  otpTextLinkLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  securityBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  securityBannerText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  resetDoneWrap: {
    alignItems: "center",
    gap: 14,
    paddingTop: 36,
  },
  resetIconBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
