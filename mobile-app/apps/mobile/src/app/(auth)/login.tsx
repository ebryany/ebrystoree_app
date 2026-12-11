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
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MailCheck,
  MessageCircle,
  Plus,
  RefreshCw,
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
import { hapticTick } from "../../services/haptics";
import { playAppSound } from "../../services/sounds";
import { supabase } from "../../services/supabase";
import { markOnboardingDismissed } from "../../lib/onboarding-state";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../../theme/tokens";
import { GoogleLogoSvg, TerasMark, TerasWordmark } from "../../components/BrandMarks";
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
 * Hilangkan kotak biru autofill bawaan browser pada preview web agar input
 * tetap bersih menyatu dengan kanvas putih / gelap.
 */
function useWebAuthInputPolish(isDark: boolean, textColor: string) {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const doc = (globalThis as any).document;
    if (!doc?.head) return;
    const styleId = "ebry-auth-autofill-style";
    let el = doc.getElementById(styleId);
    if (!el) {
      el = doc.createElement("style");
      el.id = styleId;
      doc.head.appendChild(el);
    }
    const bg = isDark ? "#121215" : "#FFFFFF";
    el.textContent = `
      input:-webkit-autofill,
      input:-webkit-autofill:hover,
      input:-webkit-autofill:focus {
        -webkit-box-shadow: 0 0 0 1000px ${bg} inset !important;
        -webkit-text-fill-color: ${textColor} !important;
        caret-color: ${textColor} !important;
        transition: background-color 9999s ease-in-out 0s;
      }
      input:focus {
        outline: none;
      }
    `;
  }, [isDark, textColor]);
}

/**
 * Layar Autentikasi Minimalis Teras Sosial (100% selaras referensi visual):
 * - Langkah 1 ("choose"): Kanvas putih bersih, ikon garis tunggal Ink-Teal di tengah atas,
 *   judul & subjudul terpusat, 3 tombol pil penuh di bagian bawah (Google solid hitam,
 *   WhatsApp & Email putih berpinggir tipis), dan catatan legal ringkas di dasar layar.
 * - Langkah 2 ("form"): Form WhatsApp / Email / Daftar / Lupa Sandi dengan estetika minimal
 *   yang sama, input berpinggir halus bebas bug autofill, dan tombol pil hitam terjangkar di bawah.
 * - Langkah 3 (OTP): Verifikasi 6 digit OTP auto-submit dengan kursor Ink-Teal.
 */
export function AuthScreenContent({
  initialMode = "masuk",
  embedded = false,
}: {
  initialMode?: AuthMode;
  embedded?: boolean;
}) {
  const { colors, isDark } = useTheme();
  useWebAuthInputPolish(isDark, colors.foreground);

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
  const [termsAccepted, setTermsAccepted] = useState(true);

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
        Animated.timing(cursorOpacity, { toValue: 0.12, duration: 500, useNativeDriver: true }),
        Animated.timing(cursorOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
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

  function openChannel(channel: AuthChannel) {
    hapticTick();
    setAuthChannel(channel);
    setAuthStep("form");
    setErrors({});
    setFocusedField(null);
  }

  function switchMode(next: AuthMode, keepForm = true) {
    hapticTick();
    setMode(next);
    setAuthStep(next === "lupa" ? "form" : keepForm ? authStep : "choose");
    setErrors({});
    setResetSent(false);
    setOtpChallenge(null);
    setOtpCode("");
    setOtpError("");
    setResendLeft(0);
    setFocusedField(null);
  }

  function handleBackPress() {
    hapticTick();
    if (otpChallenge) {
      setOtpChallenge(null);
      setOtpCode("");
      setOtpError("");
      return;
    }
    if (resetSent || mode === "lupa") {
      setResetSent(false);
      setMode("masuk");
      setAuthStep("form");
      setErrors({});
      return;
    }
    if (authStep === "form") {
      setAuthStep("choose");
      setErrors({});
      setFocusedField(null);
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/(auth)/welcome" as never);
  }

  function handleSkipToFeed() {
    hapticTick();
    markOnboardingDismissed();
    router.replace("/(buyer)/teras" as never);
  }

  const canvasBg = colors.terasCanvas;
  const primaryPillBg = isDark ? "#F5F5F7" : "#0A0B0D";
  const primaryPillFg = isDark ? "#0A0A0A" : "#FFFFFF";
  const outlinePillBg = isDark ? "#141417" : "#FFFFFF";
  const outlineBorder = isDark ? "rgba(255,255,255,0.14)" : "#E6E9EE";
  const inputBg = isDark ? "#121215" : "#FFFFFF";

  function inputShellStyle(field: Exclude<FocusField, null>, hasError?: boolean) {
    const active = focusedField === field;
    return [
      styles.inputShell,
      {
        backgroundColor: inputBg,
        borderColor: hasError
          ? colors.destructive
          : active
            ? colors.foreground
            : outlineBorder,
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
      next.terms = "Setujui Syarat Layanan & Kebijakan Privasi untuk melanjutkan.";
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleGoogleSignIn() {
    if (googleBusy || busy) return;
    hapticTick();
    setGoogleBusy(true);
    const pillId = startActionPill("Membuka akun Google...");
    try {
      const authMode = mode === "daftar" ? "daftar" : "masuk";
      const session = await signInWithNativeGooglePopup(authMode);
      playAppSound("success");
      completeActionPill(
        pillId,
        session.isNewUser
          ? "Akun aktif. Selamat datang di Teras Sosial."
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
        mode === "daftar" ? "Daftar dengan Google gagal" : "Masuk dengan Google gagal",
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
    const pillId = startActionPill(`Mengirim kode OTP ke ${channelLabel}...`);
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
      completeActionPill(pillId, `Kode OTP terkirim via ${channelLabel}`);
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
    const pillId = startActionPill("Memverifikasi kode OTP...");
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
      completeActionPill(pillId, "Akun aktif. Selamat datang di Teras Sosial.", { silent: true });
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
    hapticTick();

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
        mode === "masuk" ? "Gagal masuk" : "Pemulihan sandi gagal",
        toSafeUiErrorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  const isChooseScreen = !otpChallenge && !resetSent && authStep === "choose" && mode !== "lupa";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: canvasBg }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Bar Ultra-Minimal: Panah Kembali + Wordmark Teras Sosial di Tengah + Lewati */}
        {!embedded || !isChooseScreen ? (
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali"
              hitSlop={12}
              onPress={handleBackPress}
              style={({ pressed }) => [styles.backBareBtn, pressed && { opacity: 0.5 }]}
            >
              <ArrowLeft size={21} color={colors.foreground} strokeWidth={2} />
            </Pressable>

            <View pointerEvents="none" style={styles.topCenterBrand}>
              <TerasWordmark color={colors.foreground} />
            </View>

            {!embedded && isChooseScreen ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Lewati masuk"
                hitSlop={12}
                onPress={handleSkipToFeed}
                style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.5 }]}
              >
                <Text selectable={false} style={[styles.skipText, { color: colors.mutedForeground }]}>
                  Lewati
                </Text>
              </Pressable>
            ) : (
              <View style={{ width: 44 }} />
            )}
          </View>
        ) : (
          <View style={styles.embeddedBrandBar}>
            <TerasWordmark color={colors.foreground} />
          </View>
        )}

        {isChooseScreen ? (
          /* ======================== LAYAR UTAMA: SIGN IN TO CONTINUE (PERSIS REFERENSI) ======================== */
          <View style={styles.chooseRoot}>
            {/* Zona Atas-Tengah: Monogram T Teras + Judul + Subjudul Terpusat */}
            <View style={styles.chooseHero}>
              <TerasMark size={58} color={colors.brandInk} />
              <Text selectable={false} style={[styles.chooseTitle, { color: colors.foreground }]}>
                {mode === "daftar" ? "Daftar ke Teras" : "Masuk ke Teras"}
              </Text>
              <Text
                selectable={false}
                style={[styles.chooseSub, { color: colors.mutedForeground }]}
              >
                Pilih salah satu cara berikut untuk masuk atau membuat akun Teras Sosial Anda.
              </Text>
            </View>

            {/* Zona Bawah Terjangkar: 3 Tombol Pil Penuh + Catatan Legal */}
            <View style={styles.chooseBottom}>
              {/* 1. Primary Solid Black Pill: Google */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Lanjutkan dengan Google"
                disabled={googleBusy || busy}
                onPress={() => void handleGoogleSignIn()}
                style={({ pressed }) => [
                  styles.pillPrimary,
                  {
                    backgroundColor: primaryPillBg,
                    opacity: googleBusy ? 0.72 : pressed ? 0.88 : 1,
                    transform: [{ scale: pressed ? 0.988 : 1 }],
                  },
                ]}
              >
                {googleBusy ? (
                  <ActivityIndicator size="small" color={primaryPillFg} />
                ) : (
                  <GoogleLogoSvg size={19} />
                )}
                <Text
                  selectable={false}
                  style={[styles.pillPrimaryText, { color: primaryPillFg }]}
                >
                  {googleBusy ? "Menghubungkan Google..." : "Lanjutkan dengan Google"}
                </Text>
              </Pressable>

              {/* 2. White Outline Pill: WhatsApp */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Lanjutkan dengan WhatsApp"
                disabled={googleBusy || busy}
                onPress={() => openChannel("whatsapp")}
                style={({ pressed }) => [
                  styles.pillOutline,
                  {
                    backgroundColor: pressed ? colors.surface : outlinePillBg,
                    borderColor: outlineBorder,
                    transform: [{ scale: pressed ? 0.988 : 1 }],
                  },
                ]}
              >
                <MessageCircle size={18} color={colors.foreground} strokeWidth={2.1} />
                <Text
                  selectable={false}
                  style={[styles.pillOutlineText, { color: colors.foreground }]}
                >
                  Lanjutkan dengan WhatsApp
                </Text>
              </Pressable>

              {/* 3. White Outline Pill: Email */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Lanjutkan dengan Email"
                disabled={googleBusy || busy}
                onPress={() => openChannel("email")}
                style={({ pressed }) => [
                  styles.pillOutline,
                  {
                    backgroundColor: pressed ? colors.surface : outlinePillBg,
                    borderColor: outlineBorder,
                    transform: [{ scale: pressed ? 0.988 : 1 }],
                  },
                ]}
              >
                <Mail size={18} color={colors.foreground} strokeWidth={2.1} />
                <Text
                  selectable={false}
                  style={[styles.pillOutlineText, { color: colors.foreground }]}
                >
                  Lanjutkan dengan Email
                </Text>
              </Pressable>

              {/* Catatan Legal Ringkas persis bagian bawah referensi */}
              <Text
                selectable={false}
                style={[styles.legalFoot, { color: colors.mutedForeground }]}
              >
                Dengan melanjutkan, Anda mengonfirmasi telah membaca dan menyetujui{" "}
                <Text
                  onPress={() => router.push("/help" as never)}
                  style={{ color: colors.brandInk, fontFamily: FONTS.bodyMedium }}
                >
                  Syarat Layanan
                </Text>{" "}
                serta{" "}
                <Text
                  onPress={() => router.push("/help" as never)}
                  style={{ color: colors.brandInk, fontFamily: FONTS.bodyMedium }}
                >
                  Kebijakan Privasi
                </Text>
                .
              </Text>
            </View>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.formScroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {otpChallenge ? (
              /* ======================== VERIFIKASI OTP 6 DIGIT ======================== */
              <View style={styles.formRoot}>
                <View style={styles.formHeroCentered}>
                  {otpChallenge.channel === "whatsapp" ? (
                    <MessageCircle size={40} color={colors.brandInk} strokeWidth={1.9} />
                  ) : (
                    <Mail size={40} color={colors.brandInk} strokeWidth={1.9} />
                  )}
                  <Text selectable={false} style={[styles.formTitle, { color: colors.foreground }]}>
                    Masukkan kode verifikasi
                  </Text>
                  <Text
                    selectable={false}
                    style={[styles.formSub, { color: colors.mutedForeground }]}
                  >
                    Ketik 6 digit kode yang dikirim ke{" "}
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
                            backgroundColor: inputBg,
                            borderColor: otpError
                              ? colors.destructive
                              : isFocused
                                ? colors.brandInk
                                : char
                                  ? colors.foreground
                                  : outlineBorder,
                            borderWidth: isFocused || otpError ? 1.8 : 1,
                          },
                        ]}
                      >
                        {char ? (
                          <Text
                            selectable={false}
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
                              { backgroundColor: colors.brandInk, opacity: cursorOpacity },
                            ]}
                          />
                        ) : null}
                      </View>
                    );
                  })}
                </Pressable>

                {otpError ? (
                  <Text style={[styles.errBanner, { color: colors.destructive }]}>{otpError}</Text>
                ) : null}

                <View style={styles.formBottom}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || otpCode.length !== 6}
                    onPress={() => void handleVerifyOtp()}
                    style={({ pressed }) => [
                      styles.pillPrimary,
                      {
                        backgroundColor: primaryPillBg,
                        opacity: busy || otpCode.length !== 6 ? 0.45 : pressed ? 0.88 : 1,
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={primaryPillFg} />
                    ) : (
                      <Text
                        selectable={false}
                        style={[styles.pillPrimaryText, { color: primaryPillFg }]}
                      >
                        Verifikasi & Selesai
                      </Text>
                    )}
                  </Pressable>

                  <View style={styles.otpFooterRow}>
                    <Pressable
                      disabled={resendLeft > 0 || resending || busy}
                      onPress={() => void requestRegisterOtp(true)}
                      hitSlop={8}
                      style={[
                        styles.otpResendBtn,
                        { opacity: resendLeft > 0 || resending ? 0.5 : 1 },
                      ]}
                    >
                      <RefreshCw size={13.5} color={colors.brandInk} />
                      <Text
                        selectable={false}
                        style={[styles.otpResendText, TYPOGRAPHY.tabular, { color: colors.brandInk }]}
                      >
                        {resending
                          ? "Mengirim ulang..."
                          : resendLeft > 0
                            ? `Kirim ulang (${resendLeft}d)`
                            : "Kirim ulang kode"}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        setOtpChallenge(null);
                        setOtpCode("");
                        setOtpError("");
                      }}
                      hitSlop={8}
                    >
                      <Text
                        selectable={false}
                        style={[styles.otpChangeLink, { color: colors.mutedForeground }]}
                      >
                        Ubah tujuan
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : resetSent ? (
              /* ======================== TAUTAN RESET TERKIRIM ======================== */
              <View style={styles.formRoot}>
                <View style={styles.chooseHero}>
                  <MailCheck size={48} color={colors.brandInk} strokeWidth={1.9} />
                  <Text selectable={false} style={[styles.chooseTitle, { color: colors.foreground }]}>
                    Periksa email Anda
                  </Text>
                  <Text
                    selectable={false}
                    style={[styles.chooseSub, { color: colors.mutedForeground }]}
                  >
                    Tautan pemulihan kata sandi telah dikirim ke{" "}
                    <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                      {email.trim()}
                    </Text>
                    .
                  </Text>
                </View>

                <View style={styles.formBottom}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => switchMode("masuk", false)}
                    style={({ pressed }) => [
                      styles.pillPrimary,
                      { backgroundColor: primaryPillBg, opacity: pressed ? 0.88 : 1 },
                    ]}
                  >
                    <Text
                      selectable={false}
                      style={[styles.pillPrimaryText, { color: primaryPillFg }]}
                    >
                      Kembali ke Masuk
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              /* ======================== FORM WHATSAPP / EMAIL / DAFTAR / LUPA SANDI ======================== */
              <View style={styles.formRoot}>
                <View style={styles.formHeroCentered}>
                  {mode === "lupa" ? (
                    <KeyRound size={40} color={colors.brandInk} strokeWidth={1.9} />
                  ) : authChannel === "whatsapp" ? (
                    <MessageCircle size={40} color={colors.brandInk} strokeWidth={1.9} />
                  ) : (
                    <Mail size={40} color={colors.brandInk} strokeWidth={1.9} />
                  )}

                  <Text selectable={false} style={[styles.formTitle, { color: colors.foreground }]}>
                    {mode === "lupa"
                      ? "Atur ulang kata sandi"
                      : mode === "masuk"
                        ? authChannel === "whatsapp"
                          ? "Masuk dengan WhatsApp"
                          : "Masuk dengan Email"
                        : authChannel === "whatsapp"
                          ? "Daftar dengan WhatsApp"
                          : "Daftar dengan Email"}
                  </Text>

                  <Text
                    selectable={false}
                    style={[styles.formSub, { color: colors.mutedForeground }]}
                  >
                    {mode === "lupa"
                      ? "Masukkan email terdaftar untuk menerima tautan pemulihan."
                      : mode === "masuk"
                        ? authChannel === "whatsapp"
                          ? "Masukkan nomor WhatsApp aktif dan kata sandi akun Anda."
                          : "Masukkan alamat email dan kata sandi akun Anda."
                        : authChannel === "whatsapp"
                          ? "Kami akan mengirim 6 digit kode OTP ke WhatsApp Anda."
                          : "Kami akan mengirim 6 digit kode OTP ke alamat email Anda."}
                  </Text>
                </View>

                <View style={styles.fieldsStack}>
                  {/* Nama Lengkap (khusus Daftar) */}
                  {mode === "daftar" ? (
                    <View style={styles.field}>
                      <Text selectable={false} style={[styles.label, { color: colors.foreground }]}>
                        Nama lengkap
                      </Text>
                      <View style={inputShellStyle("name", Boolean(errors.name))}>
                        <TextInput
                          key="auth-fullname"
                          value={fullName}
                          onChangeText={(v) => {
                            setFullName(v);
                            if (errors.name) setErrors((e) => ({ ...e, name: "" }));
                          }}
                          onFocus={() => setFocusedField("name")}
                          onBlur={() => setFocusedField((prev) => (prev === "name" ? null : prev))}
                          autoComplete="name"
                          textContentType="name"
                          returnKeyType="next"
                          onSubmitEditing={() =>
                            authChannel === "email"
                              ? emailInputRef.current?.focus()
                              : phoneInputRef.current?.focus()
                          }
                          placeholder="Nama tampilan Anda"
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

                  {/* Email atau WhatsApp */}
                  {mode === "lupa" || authChannel === "email" ? (
                    <View style={styles.field}>
                      <Text selectable={false} style={[styles.label, { color: colors.foreground }]}>
                        Alamat email
                      </Text>
                      <View style={inputShellStyle("email", Boolean(errors.email))}>
                        <TextInput
                          key="auth-email"
                          ref={emailInputRef}
                          value={email}
                          onChangeText={(v) => {
                            setEmail(v);
                            if (errors.email) setErrors((e) => ({ ...e, email: "" }));
                          }}
                          onFocus={() => setFocusedField("email")}
                          onBlur={() => setFocusedField((prev) => (prev === "email" ? null : prev))}
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType="email-address"
                          inputMode="email"
                          textContentType="emailAddress"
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
                            style={styles.iconHit}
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
                        <Text
                          selectable={false}
                          style={[styles.label, { color: colors.foreground }]}
                        >
                          Nomor WhatsApp
                        </Text>
                        <View
                          style={[
                            styles.phoneShell,
                            {
                              backgroundColor: inputBg,
                              borderColor: errors.phone
                                ? colors.destructive
                                : focusedField === "phone"
                                  ? colors.foreground
                                  : outlineBorder,
                              borderWidth: focusedField === "phone" || errors.phone ? 1.5 : 1,
                            },
                          ]}
                        >
                          <View style={[styles.phonePrefix, { borderRightColor: outlineBorder }]}>
                            <Text
                              selectable={false}
                              style={[
                                styles.phonePrefixText,
                                TYPOGRAPHY.tabular,
                                { color: colors.foreground },
                              ]}
                            >
                              +62
                            </Text>
                          </View>
                          <TextInput
                            key="auth-phone"
                            ref={phoneInputRef}
                            value={phone}
                            onChangeText={(v) => {
                              const cleaned = v.replace(/[^\d+\s-]/g, "");
                              setPhone(cleaned);
                              if (errors.phone) setErrors((e) => ({ ...e, phone: "" }));
                            }}
                            onFocus={() => setFocusedField("phone")}
                            onBlur={() =>
                              setFocusedField((prev) => (prev === "phone" ? null : prev))
                            }
                            keyboardType="phone-pad"
                            inputMode="tel"
                            textContentType="telephoneNumber"
                            autoComplete="tel-national"
                            autoCorrect={false}
                            returnKeyType="next"
                            onSubmitEditing={() => passwordInputRef.current?.focus()}
                            placeholder="812 3456 7890"
                            placeholderTextColor={colors.mutedForeground}
                            style={[
                              styles.phoneInput,
                              TYPOGRAPHY.tabular,
                              { color: colors.foreground },
                            ]}
                          />
                          {phone.length > 0 ? (
                            <Pressable
                              accessibilityLabel="Hapus nomor"
                              onPress={() => setPhone("")}
                              hitSlop={8}
                              style={styles.iconHit}
                            >
                              <X size={16} color={colors.mutedForeground} />
                            </Pressable>
                          ) : null}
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
                            hitSlop={6}
                            style={styles.optionalToggle}
                          >
                            <Plus size={14} color={colors.brandInk} />
                            <Text
                              selectable={false}
                              style={[styles.optionalToggleText, { color: colors.brandInk }]}
                            >
                              Tambah email pemulihan (opsional)
                            </Text>
                          </Pressable>
                        ) : (
                          <View style={styles.field}>
                            <View style={styles.labelRow}>
                              <Text
                                selectable={false}
                                style={[styles.label, { color: colors.foreground }]}
                              >
                                Email pemulihan
                              </Text>
                              <Pressable
                                hitSlop={8}
                                onPress={() => {
                                  setShowRecoveryField(false);
                                  setRecoveryEmail("");
                                  setErrors((e) => ({ ...e, recoveryEmail: "" }));
                                }}
                              >
                                <Text
                                  selectable={false}
                                  style={[styles.inlineAction, { color: colors.mutedForeground }]}
                                >
                                  Hapus
                                </Text>
                              </Pressable>
                            </View>
                            <View style={inputShellStyle("recovery", Boolean(errors.recoveryEmail))}>
                              <TextInput
                                key="auth-recovery-email"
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
                                inputMode="email"
                                autoComplete="email"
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

                  {/* Kata Sandi */}
                  {mode !== "lupa" ? (
                    <View style={styles.field}>
                      <View style={styles.labelRow}>
                        <Text
                          selectable={false}
                          style={[styles.label, { color: colors.foreground }]}
                        >
                          Kata sandi
                        </Text>
                        {mode === "masuk" ? (
                          <Pressable onPress={() => switchMode("lupa")} hitSlop={8}>
                            <Text
                              selectable={false}
                              style={[styles.inlineAction, { color: colors.brandInk }]}
                            >
                              Lupa sandi?
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <View style={inputShellStyle("password", Boolean(errors.password))}>
                        <TextInput
                          key={`auth-pw-${mode}`}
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
                          textContentType={mode === "daftar" ? "newPassword" : "password"}
                          autoComplete={mode === "daftar" ? "new-password" : "current-password"}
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
                          accessibilityLabel={
                            showPassword ? "Sembunyikan sandi" : "Tampilkan sandi"
                          }
                          onPress={() => setShowPassword((v) => !v)}
                          hitSlop={8}
                          style={styles.iconHit}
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
                                          ? colors.brandInk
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
                                color: strength.score >= 3 ? colors.brandInk : colors.foreground,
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

                  {/* Persetujuan Syarat (Daftar) */}
                  {mode === "daftar" ? (
                    <View style={styles.field}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: termsAccepted }}
                        onPress={() => {
                          hapticTick();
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
                                ? colors.brandInk
                                : errors.terms
                                  ? colors.destructive
                                  : colors.borderStrong,
                              backgroundColor: termsAccepted ? colors.brandInk : "transparent",
                            },
                          ]}
                        >
                          {termsAccepted ? (
                            <Check size={12.5} color="#FFFFFF" strokeWidth={3} />
                          ) : null}
                        </View>
                        <Text style={[styles.termsText, { color: colors.mutedForeground }]}>
                          Saya menyetujui{" "}
                          <Text
                            onPress={() => router.push("/help" as never)}
                            style={{ color: colors.brandInk, fontFamily: FONTS.bodyMedium }}
                          >
                            Syarat Layanan
                          </Text>{" "}
                          dan{" "}
                          <Text
                            onPress={() => router.push("/help" as never)}
                            style={{ color: colors.brandInk, fontFamily: FONTS.bodyMedium }}
                          >
                            Kebijakan Privasi
                          </Text>
                          .
                        </Text>
                      </Pressable>
                      {errors.terms ? (
                        <Text style={[styles.errText, { color: colors.destructive }]}>
                          {errors.terms}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {/* Tombol Utama Pil Hitam Terjangkar di Bawah + Ganti Mode Halus */}
                <View style={styles.formBottom}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || googleBusy}
                    onPress={() => void handleSubmit()}
                    style={({ pressed }) => [
                      styles.pillPrimary,
                      {
                        backgroundColor: primaryPillBg,
                        opacity: busy || googleBusy ? 0.6 : pressed ? 0.88 : 1,
                        transform: [{ scale: pressed ? 0.988 : 1 }],
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={primaryPillFg} />
                    ) : (
                      <Text
                        selectable={false}
                        style={[styles.pillPrimaryText, { color: primaryPillFg }]}
                      >
                        {mode === "masuk"
                          ? "Masuk"
                          : mode === "daftar"
                            ? authChannel === "whatsapp"
                              ? "Kirim OTP WhatsApp"
                              : "Kirim OTP Email"
                            : "Kirim Tautan Pemulihan"}
                      </Text>
                    )}
                  </Pressable>

                  {mode === "lupa" ? (
                    <Pressable
                      onPress={() => switchMode("masuk", true)}
                      hitSlop={10}
                      style={styles.modeToggleWrap}
                    >
                      <Text
                        selectable={false}
                        style={[styles.modeToggleText, { color: colors.mutedForeground }]}
                      >
                        Kembali ke{" "}
                        <Text style={{ color: colors.brandInk, fontFamily: FONTS.bodySemi }}>
                          Masuk
                        </Text>
                      </Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => switchMode(mode === "masuk" ? "daftar" : "masuk", true)}
                      hitSlop={10}
                      style={styles.modeToggleWrap}
                    >
                      <Text
                        selectable={false}
                        style={[styles.modeToggleText, { color: colors.mutedForeground }]}
                      >
                        {mode === "masuk" ? "Belum punya akun? " : "Sudah punya akun? "}
                        <Text style={{ color: colors.brandInk, fontFamily: FONTS.bodySemi }}>
                          {mode === "masuk" ? "Daftar" : "Masuk"}
                        </Text>
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function LoginScreen() {
  return <AuthScreenContent initialMode="masuk" />;
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  topBar: {
    height: 52,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backBareBtn: {
    width: 40,
    height: 40,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  skipBtn: {
    minHeight: 40,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  skipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 14,
  },
  topCenterBrand: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  embeddedBrandBar: {
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  /* Chooser screen: exact minimal vertical split matching reference */
  chooseRoot: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 24,
    justifyContent: "space-between",
  },
  chooseHero: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  chooseTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.45,
    textAlign: "center",
    marginTop: 22,
  },
  chooseSub: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 8,
    maxWidth: 274,
  },
  chooseBottom: {
    gap: 12,
    paddingBottom: 6,
  },
  pillPrimary: {
    height: 54,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  pillPrimaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
    letterSpacing: -0.1,
  },
  pillOutline: {
    height: 54,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  pillOutlineText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
    letterSpacing: -0.1,
  },
  legalFoot: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 10,
    paddingHorizontal: 14,
  },
  /* Form screens (WhatsApp / Email / Daftar / Lupa / OTP) */
  formScroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 28,
  },
  formRoot: {
    flex: 1,
  },
  formHeroCentered: {
    alignItems: "center",
    marginTop: 10,
    marginBottom: 28,
  },
  formTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.45,
    textAlign: "center",
    marginTop: 16,
  },
  formSub: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 8,
    maxWidth: 286,
  },
  fieldsStack: {
    gap: 16,
    marginBottom: 24,
  },
  field: {
    gap: 7,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  inlineAction: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  inputShell: {
    height: 54,
    borderRadius: RADIUS.full,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    overflow: "hidden",
  },
  inputInner: {
    flex: 1,
    height: "100%",
    fontFamily: FONTS.body,
    fontSize: 15,
    backgroundColor: "transparent",
  },
  phoneShell: {
    height: 54,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    paddingRight: 12,
  },
  phonePrefix: {
    height: "100%",
    paddingLeft: 18,
    paddingRight: 14,
    borderRightWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  phonePrefixText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 15,
  },
  phoneInput: {
    flex: 1,
    height: "100%",
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 15,
    backgroundColor: "transparent",
  },
  iconHit: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  errText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
    paddingLeft: 6,
  },
  errBanner: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    textAlign: "center",
    marginBottom: 16,
  },
  optionalToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingLeft: 4,
  },
  optionalToggleText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  strengthBox: {
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  strengthBars: {
    flexDirection: "row",
    gap: 6,
  },
  strengthBar: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
  },
  strengthMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  termsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingTop: 2,
    paddingHorizontal: 4,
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
    lineHeight: 18.5,
  },
  formBottom: {
    marginTop: "auto",
    paddingTop: 16,
    gap: 14,
  },
  modeToggleWrap: {
    alignItems: "center",
    paddingVertical: 4,
  },
  modeToggleText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  otpBoxesWrap: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 20,
    position: "relative",
  },
  otpHiddenInput: {
    position: "absolute",
    opacity: 0,
    width: "100%",
    height: "100%",
    zIndex: 2,
  },
  otpDigitBox: {
    flex: 1,
    height: 58,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  otpDigitText: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
  },
  otpCursor: {
    width: 2,
    height: 24,
    borderRadius: 1,
  },
  otpFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  otpResendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
  },
  otpResendText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  otpChangeLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    paddingVertical: 6,
  },
});
