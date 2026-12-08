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
import { EbryWordmark, GoogleLogoSvg } from "../../components/BrandMarks";
import {
  appAlert,
  completeActionPill,
  dismissActionPill,
  failActionPill,
  startActionPill,
} from "../../components/FeedbackHost";

type AuthMode = "masuk" | "daftar" | "lupa";
type RegisterChannel = "whatsapp" | "email";
type FocusField = "identifier" | "name" | "email" | "phone" | "recovery" | "password" | null;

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
  const hint = missing.length > 0 ? `Tambahkan ${missing.slice(0, 2).join(" dan ")}.` : "Kata sandi kuat dan aman.";
  return { score, label, hint };
}

/**
 * Layar Autentikasi Ebrystore v1.3:
 * - Redesain penuh bergaya editorial monokrom Teras (Light & Dark mode kontras AA)
 * - Pop-up Native Google Account Picker (GMS + Credential Manager) tanpa redirect browser
 * - Login Email atau WhatsApp dengan fokus input & error inline yang akurat
 * - Pendaftaran 2 jalur OTP (WhatsApp Gateway / SMTP Email) dengan form ringkas & 6 kotak OTP responsif
 */
export function AuthScreenContent({ initialMode = "masuk" }: { initialMode?: AuthMode }) {
  const { colors, isDark } = useTheme();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [registerChannel, setRegisterChannel] = useState<RegisterChannel>("whatsapp");
  const [focusedField, setFocusedField] = useState<FocusField>(null);
  const [showRecoveryField, setShowRecoveryField] = useState(false);

  // Input form utama
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // State status & OTP 2 jalur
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

  // Animasi halus kursor kotak OTP aktif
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

  function switchMode(next: AuthMode) {
    setMode(next);
    setErrors({});
    setResetSent(false);
    setOtpChallenge(null);
    setOtpCode("");
    setOtpError("");
    setResendLeft(0);
    setFocusedField(null);
  }

  function switchRegisterChannel(next: RegisterChannel) {
    if (next === registerChannel) return;
    setRegisterChannel(next);
    setErrors({});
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

    if (mode === "masuk") {
      const idVal = identifier.trim();
      if (!idVal) {
        next.identifier = "Masukkan email atau nomor WhatsApp Anda.";
      } else if (idVal.includes("@")) {
        if (!EMAIL_RE.test(idVal)) {
          next.identifier = "Format email tidak valid (contoh: nama@email.com).";
        }
      } else {
        const digits = idVal.replace(/\D/g, "");
        if (!PHONE_DIGITS_RE.test(digits)) {
          next.identifier = "Masukkan nomor WhatsApp valid (contoh: 081234567890).";
        }
      }
      if (!password) next.password = "Kata sandi wajib diisi.";
      else if (password.length < 8) next.password = "Kata sandi minimal 8 karakter.";
    } else if (mode === "lupa") {
      const trimmedEmail = email.trim();
      if (!trimmedEmail) next.email = "Email wajib diisi.";
      else if (!EMAIL_RE.test(trimmedEmail)) {
        next.email = "Masukkan alamat email dengan format nama@domain.com.";
      }
    } else {
      if (fullName.trim().length < 2) {
        next.name = "Nama lengkap minimal 2 karakter.";
      }
      if (registerChannel === "email") {
        const trimmedEmail = email.trim();
        if (!trimmedEmail) next.email = "Email wajib diisi.";
        else if (!EMAIL_RE.test(trimmedEmail)) {
          next.email = "Masukkan alamat email dengan format nama@domain.com.";
        }
      } else {
        const digits = phone.replace(/\D/g, "");
        if (!digits) next.phone = "Nomor WhatsApp wajib diisi.";
        else if (!PHONE_DIGITS_RE.test(digits)) {
          next.phone = "Masukkan nomor WhatsApp aktif (contoh: 081234567890).";
        }
        const optEmail = recoveryEmail.trim();
        if (optEmail && !EMAIL_RE.test(optEmail)) {
          next.recoveryEmail = "Format email pemulihan tidak valid.";
        }
      }
      if (!password) next.password = "Kata sandi wajib diisi.";
      else if (password.length < 8) next.password = "Kata sandi minimal 8 karakter.";
      if (!termsAccepted) {
        next.terms = "Setujui Syarat & Ketentuan serta Kebijakan Privasi untuk melanjutkan.";
      }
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
        session.isNewUser ? "Akun Google aktif · Selamat datang!" : "Berhasil masuk dengan Google",
        { silent: true },
      );
      router.replace("/(buyer)/teras");
    } catch (err) {
      if (err instanceof GoogleSignInCancelledError) {
        dismissActionPill();
        return;
      }
      failActionPill(pillId, "Gagal masuk dengan Google");
      appAlert("Masuk dengan Google gagal", toSafeUiErrorMessage(err));
    } finally {
      setGoogleBusy(false);
    }
  }

  async function requestRegisterOtp(isResend = false) {
    if (isResend) setResending(true);
    else setBusy(true);
    setOtpError("");

    const channelLabel = registerChannel === "whatsapp" ? "WhatsApp" : "Email";
    const pillId = startActionPill(`Mengirim kode OTP ke ${channelLabel}...`);
    try {
      const payload =
        registerChannel === "email"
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
      failActionPill(pillId, `Gagal kirim OTP ${channelLabel}`);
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
      completeActionPill(pillId, "Akun aktif · Selamat datang di Ebrystore!", { silent: true });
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

      const pillId = startActionPill("Masuk ke akun Ebrystore...");
      try {
        const res = await apiRequest<MobileAuthSessionDTO>("/v1/auth/login", {
          method: "POST",
          auth: false,
          body: {
            identifier: identifier.trim(),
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
        failActionPill(pillId, "Gagal masuk");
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

  const showBackArrow = Boolean(otpChallenge) || mode === "lupa";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Bar Ringkas Tanpa Garis Berat */}
        <View style={styles.topBar}>
          {showBackArrow ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Kembali"
              onPress={() => {
                if (otpChallenge) {
                  setOtpChallenge(null);
                  setOtpCode("");
                  setOtpError("");
                } else {
                  switchMode("masuk");
                }
              }}
              style={[
                styles.circleAction,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <ArrowLeft size={19} color={colors.foreground} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Beranda Ebrystore"
              onPress={() => router.replace("/home" as never)}
            >
              <EbryWordmark size={28} />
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
            <Text style={[styles.homePillText, { color: colors.foreground }]}>Beranda</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {otpChallenge ? (
            /* ======================== LANGKAH 2: VERIFIKASI OTP 6 DIGIT ======================== */
            <View style={styles.otpContainer}>
              <View style={styles.stepPillRow}>
                <View
                  style={[
                    styles.stepChip,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.stepChipText, { color: colors.mutedForeground }]}>
                    Langkah 2 dari 2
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
                  Masukkan kode verifikasi
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  Ketik 6 digit kode yang kami kirim ke{" "}
                  <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                    {otpChallenge.maskedDestination}
                  </Text>
                  . Berlaku selama 5 menit.
                </Text>
              </View>

              {/* 6 Kotak Input OTP Presisi dengan Kursor Berkedip Halus */}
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
                            : isFocused
                              ? colors.foreground
                              : char
                                ? colors.foreground
                                : colors.border,
                          borderWidth: isFocused || otpError ? 1.8 : 1,
                        },
                      ]}
                    >
                      {char ? (
                        <Text style={[styles.otpDigitText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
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
                <Text style={[styles.errText, { color: colors.destructive, textAlign: "center" }]}>
                  {otpError}
                </Text>
              ) : null}

              <Button
                label={busy ? "Memverifikasi kode..." : "Verifikasi & Aktifkan Akun"}
                trailingIcon={<ShieldCheck size={16} color={colors.primaryForeground} />}
                loading={busy}
                disabled={otpCode.length !== 6 || busy}
                onPress={() => void handleVerifyOtp()}
                style={styles.primaryCta}
              />

              <View style={styles.resendRow}>
                {resendLeft > 0 ? (
                  <View
                    style={[
                      styles.cooldownPill,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.resendMuted, { color: colors.mutedForeground }]}>
                      Kirim ulang tersedia dalam{" "}
                      <Text style={{ fontFamily: FONTS.monoSemi, color: colors.foreground }}>
                        {resendLeft} dtk
                      </Text>
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void requestRegisterOtp(true)}
                    disabled={resending}
                    style={({ pressed }) => [
                      styles.resendBtn,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    {resending ? (
                      <ActivityIndicator size="small" color={colors.foreground} />
                    ) : (
                      <RefreshCw size={14} color={colors.foreground} />
                    )}
                    <Text style={[styles.resendLink, { color: colors.foreground }]}>
                      {resending ? "Mengirim ulang..." : "Kirim ulang kode OTP"}
                    </Text>
                  </Pressable>
                )}
              </View>

              <View
                style={[
                  styles.securityHintBox,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <ShieldCheck size={15} color={colors.mutedForeground} />
                <Text style={[styles.securityHintText, { color: colors.mutedForeground }]}>
                  Jangan bagikan kode OTP ini kepada siapa pun, termasuk pihak yang mengaku dari tim Ebrystore.
                </Text>
              </View>
            </View>
          ) : resetSent ? (
            /* ======================== TAUTAN RESET SANDI TERKIRIM ======================== */
            <View
              style={[
                styles.noticeCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={[styles.noticeIconWrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <MailCheck size={24} color={colors.foreground} />
              </View>
              <Text style={[styles.heading, { color: colors.foreground, fontSize: 22 }]}>
                Tautan reset dikirim
              </Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                Periksa kotak masuk{" "}
                <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                  {email.trim()}
                </Text>{" "}
                untuk membuat kata sandi baru.
              </Text>
              <Button
                label="Kembali ke Masuk"
                onPress={() => switchMode("masuk")}
                style={[styles.primaryCta, { width: "100%", marginTop: 6 }]}
              />
            </View>
          ) : (
            /* ======================== FORM MASUK / DAFTAR / LUPA SANDI ======================== */
            <View style={styles.formWrap}>
              {/* Editorial Heading */}
              <View style={styles.heroBlock}>
                <Text style={[styles.heading, { color: colors.foreground }]}>
                  {mode === "masuk"
                    ? "Selamat datang kembali"
                    : mode === "daftar"
                      ? "Buat akun Ebrystore"
                      : "Atur ulang kata sandi"}
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  {mode === "masuk"
                    ? "Masuk untuk melanjutkan belanja, chat toko, dan aktivitas Teras."
                    : mode === "daftar"
                      ? "Satu akun untuk Teras sosial, produk digital, dan rekber aman."
                      : "Masukkan email akun Anda untuk menerima tautan pemulihan kata sandi."}
                </Text>
              </View>

              {/* Pill Segmented Switcher Native (Masuk | Daftar akun) */}
              {mode !== "lupa" ? (
                <View
                  style={[
                    styles.segmentTrack,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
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
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        onPress={() => switchMode(t.id)}
                        style={[
                          styles.segmentBtn,
                          active && [
                            styles.segmentBtnActive,
                            {
                              backgroundColor: colors.card,
                              borderColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(10,10,10,0.08)",
                            },
                          ],
                        ]}
                      >
                        <Text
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
              ) : null}

              {/* Tombol Hero Pop-up Native Google */}
              {mode !== "lupa" ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      mode === "masuk" ? "Lanjutkan dengan Google" : "Daftar dengan Google"
                    }
                    onPress={() => void handleGoogleSignIn()}
                    disabled={googleBusy || busy}
                    style={({ pressed }) => [
                      styles.googleCardBtn,
                      {
                        backgroundColor: pressed
                          ? colors.surface
                          : isDark
                            ? "#17171B"
                            : "#FFFFFF",
                        borderColor: isDark
                          ? "rgba(255,255,255,0.15)"
                          : "rgba(10,10,10,0.14)",
                        opacity: googleBusy ? 0.72 : 1,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                      },
                    ]}
                  >
                    <View style={styles.googleIconSlot}>
                      {googleBusy ? (
                        <ActivityIndicator size="small" color={colors.foreground} />
                      ) : (
                        <GoogleLogoSvg size={20} />
                      )}
                    </View>
                    <View style={styles.googleTextCol}>
                      <Text style={[styles.googleTitle, { color: colors.foreground }]}>
                        {googleBusy
                          ? "Membuka pilihan akun Google..."
                          : mode === "masuk"
                            ? "Lanjutkan dengan Google"
                            : "Daftar cepat dengan Google"}
                      </Text>
                      <Text style={[styles.googleSub, { color: colors.mutedForeground }]}>
                        Pilih akun Gmail langsung lewat pop-up
                      </Text>
                    </View>
                    <ArrowRight size={16} color={colors.mutedForeground} />
                  </Pressable>

                  <View style={styles.dividerRow}>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                    <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>
                      {mode === "masuk" ? "atau gunakan akun manual" : "atau verifikasi lewat OTP"}
                    </Text>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                  </View>
                </>
              ) : null}

              {/* Pemilih 2 Jalur OTP yang Bersih pada Tab Daftar */}
              {mode === "daftar" ? (
                <View style={styles.channelRow}>
                  {(
                    [
                      {
                        id: "whatsapp" as const,
                        label: "WhatsApp",
                        caption: "OTP instan ke WA",
                        Icon: MessageCircle,
                        accent: colors.success,
                        softBg: colors.successSoft,
                      },
                      {
                        id: "email" as const,
                        label: "Email",
                        caption: "OTP ke kotak masuk",
                        Icon: Mail,
                        accent: colors.info,
                        softBg: colors.infoSoft,
                      },
                    ] as const
                  ).map((ch) => {
                    const active = registerChannel === ch.id;
                    const IconComp = ch.Icon;
                    return (
                      <Pressable
                        key={ch.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => switchRegisterChannel(ch.id)}
                        style={[
                          styles.channelCard,
                          {
                            backgroundColor: active ? colors.card : colors.surface,
                            borderColor: active ? colors.foreground : colors.border,
                            borderWidth: active ? 1.5 : 1,
                          },
                        ]}
                      >
                        <View style={styles.channelCardTop}>
                          <View
                            style={[
                              styles.channelIconBadge,
                              { backgroundColor: active ? ch.softBg : colors.muted },
                            ]}
                          >
                            <IconComp
                              size={15}
                              color={active ? ch.accent : colors.mutedForeground}
                            />
                          </View>
                          <View
                            style={[
                              styles.radioOuter,
                              {
                                borderColor: active ? colors.foreground : colors.border,
                                backgroundColor: active ? colors.foreground : "transparent",
                              },
                            ]}
                          >
                            {active ? <Check size={10} color={colors.background} strokeWidth={3} /> : null}
                          </View>
                        </View>
                        <Text style={[styles.channelTitle, { color: colors.foreground }]}>
                          {ch.label}
                        </Text>
                        <Text style={[styles.channelCaption, { color: colors.mutedForeground }]}>
                          {ch.caption}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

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
                        registerChannel === "email"
                          ? emailInputRef.current?.focus()
                          : phoneInputRef.current?.focus()
                      }
                      placeholder="Masukkan nama Anda"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.inputInner, { color: colors.foreground }]}
                    />
                  </View>
                  {errors.name ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>{errors.name}</Text>
                  ) : null}
                </View>
              ) : null}

              {/* Field Identitas Login / Email / WhatsApp */}
              {mode === "masuk" ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>
                    Email atau WhatsApp
                  </Text>
                  <View style={inputBoxStyle("identifier", Boolean(errors.identifier))}>
                    <Mail size={17} color={colors.mutedForeground} />
                    <TextInput
                      value={identifier}
                      onChangeText={(v) => {
                        setIdentifier(v);
                        if (errors.identifier) setErrors((e) => ({ ...e, identifier: "" }));
                      }}
                      onFocus={() => setFocusedField("identifier")}
                      onBlur={() =>
                        setFocusedField((prev) => (prev === "identifier" ? null : prev))
                      }
                      autoCapitalize="none"
                      keyboardType="email-address"
                      autoComplete="username"
                      returnKeyType="next"
                      onSubmitEditing={() => passwordInputRef.current?.focus()}
                      placeholder="nama@email.com atau 0812xxxx"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.inputInner, { color: colors.foreground }]}
                    />
                    {identifier.length > 0 ? (
                      <Pressable
                        accessibilityLabel="Hapus teks"
                        onPress={() => setIdentifier("")}
                        hitSlop={8}
                      >
                        <X size={16} color={colors.mutedForeground} />
                      </Pressable>
                    ) : null}
                  </View>
                  {errors.identifier ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.identifier}
                    </Text>
                  ) : null}
                </View>
              ) : mode === "lupa" || registerChannel === "email" ? (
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
                  </View>
                  {errors.email ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>{errors.email}</Text>
                  ) : null}
                </View>
              ) : (
                <>
                  <View style={styles.field}>
                    <Text style={[styles.label, { color: colors.foreground }]}>
                      Nomor WhatsApp aktif
                    </Text>
                    <View
                      style={[
                        styles.phoneShell,
                        {
                          backgroundColor: focusedField === "phone" ? colors.card : colors.surface,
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
                        <Text style={[styles.phonePrefixText, { color: colors.foreground }]}>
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

                  {/* Email pemulihan opsional (ringkas, dibuka hanya jika perlu) */}
                  {!showRecoveryField ? (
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
                  )}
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
                      {termsAccepted ? <Check size={13} color={colors.primaryForeground} strokeWidth={3} /> : null}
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
                      Ebrystore.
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
                      ? registerChannel === "whatsapp"
                        ? "Lanjut & Kirim OTP WhatsApp"
                        : "Lanjut & Kirim OTP Email"
                      : "Kirim tautan reset"
                }
                trailingIcon={<ArrowRight size={16} color={colors.primaryForeground} />}
                loading={busy}
                disabled={googleBusy}
                onPress={() => void handleSubmit()}
                style={styles.primaryCta}
              />

              {/* Footer Switcher */}
              <View style={styles.switchFooter}>
                {mode === "masuk" ? (
                  <Pressable onPress={() => switchMode("daftar")} hitSlop={8}>
                    <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
                      Belum punya akun?{" "}
                      <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                        Daftar sekarang
                      </Text>
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => switchMode("masuk")} hitSlop={8}>
                    <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
                      Sudah punya akun?{" "}
                      <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                        Masuk
                      </Text>
                    </Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.trustFootnote}>
                <ShieldCheck size={13.5} color={colors.mutedForeground} />
                <Text style={[styles.trustFootText, { color: colors.mutedForeground }]}>
                  Dilindungi enkripsi sesi native dan verifikasi OTP resmi Ebrystore.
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
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 40,
  },
  formWrap: {
    gap: 16,
  },
  heroBlock: {
    gap: 6,
  },
  heading: {
    fontFamily: FONTS.displayBold,
    fontSize: 27,
    letterSpacing: -0.75,
    lineHeight: 33,
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20.5,
  },
  segmentTrack: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10.5,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000000",
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 14,
  },
  googleCardBtn: {
    minHeight: 58,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#000000",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  googleIconSlot: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  googleTextCol: {
    flex: 1,
    gap: 1,
  },
  googleTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  googleSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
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
    fontSize: 12,
  },
  channelRow: {
    flexDirection: "row",
    gap: 10,
  },
  channelCard: {
    flex: 1,
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  channelCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  channelIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  channelTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  channelCaption: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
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
    fontSize: 12.5,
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
    minHeight: 46,
    fontFamily: FONTS.body,
    fontSize: 15,
    paddingVertical: 10,
  },
  phoneShell: {
    minHeight: 50,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  phonePrefix: {
    alignSelf: "stretch",
    paddingHorizontal: 14,
    justifyContent: "center",
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  phonePrefixText: {
    fontFamily: FONTS.monoSemi,
    fontSize: 14,
  },
  phoneInput: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 15,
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
    paddingVertical: 4,
  },
  optionalToggleText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  errText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  strengthBox: {
    gap: 6,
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
  strengthMeta: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  termsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 2,
  },
  checkbox: {
    width: 21,
    height: 21,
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
  primaryCta: {
    borderRadius: 14,
    minHeight: 52,
    marginTop: 2,
  },
  switchFooter: {
    alignItems: "center",
    paddingVertical: 6,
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
    paddingTop: 6,
  },
  trustFootText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    textAlign: "center",
  },
  noticeCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.modal,
    padding: 22,
    gap: 12,
    alignItems: "flex-start",
    marginTop: 8,
  },
  noticeIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  otpContainer: {
    gap: 18,
    paddingTop: 6,
  },
  stepPillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  channelStatusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  channelStatusText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  otpBoxesWrap: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginVertical: 4,
    position: "relative",
  },
  otpHiddenInput: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
    fontFamily: FONTS.monoSemi,
    fontSize: 23,
  },
  otpCursor: {
    width: 2,
    height: 24,
    borderRadius: 1,
  },
  resendRow: {
    alignItems: "center",
    paddingVertical: 2,
  },
  cooldownPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  resendMuted: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  resendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: SPACING.tapMin,
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  resendLink: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  securityHintBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 13,
  },
  securityHintText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
});
