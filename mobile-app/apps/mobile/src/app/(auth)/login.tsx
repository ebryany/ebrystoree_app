import React, { useEffect, useMemo, useRef, useState } from "react";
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
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Mail,
  MailCheck,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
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
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_DIGITS_RE = /^\d{9,15}$/;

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
 * Layar Autentikasi Ebrystore v1.2 (bergaya media sosial):
 * - Pop-up Native Google Account Picker (Android Credential Manager) tanpa redirect browser / :3000
 * - Login fleksibel dengan Email atau Nomor WhatsApp
 * - Daftar 2 jalur verifikasi OTP 6 digit: WhatsApp Gateway (OpenWA) & Email (SMTP Ebrystore)
 */
export function AuthScreenContent({ initialMode = "masuk" }: { initialMode?: AuthMode }) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [registerChannel, setRegisterChannel] = useState<RegisterChannel>("whatsapp");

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
  const verifyingRef = useRef(false);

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
  }

  function switchRegisterChannel(next: RegisterChannel) {
    if (next === registerChannel) return;
    setRegisterChannel(next);
    setErrors({});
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
      // mode === "daftar"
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
        next.terms = "Setujui syarat dan kebijakan privasi untuk lanjut.";
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleGoogleSignIn() {
    if (googleBusy) return;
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

      // mode === "masuk" -> dukung Email maupun Nomor WhatsApp via /v1/auth/login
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
          {mode !== "lupa" && !otpChallenge ? (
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

          {otpChallenge ? (
            <View style={styles.otpContainer}>
              <Pressable
                onPress={() => {
                  setOtpChallenge(null);
                  setOtpCode("");
                  setOtpError("");
                }}
                style={styles.otpBackBtn}
              >
                <ArrowLeft size={16} color={colors.mutedForeground} />
                <Text style={[styles.otpBackText, { color: colors.mutedForeground }]}>
                  Ubah data atau metode verifikasi
                </Text>
              </Pressable>

              <View
                style={[
                  styles.otpBadge,
                  {
                    backgroundColor:
                      otpChallenge.channel === "whatsapp" ? "#E8F8EE" : colors.surface,
                    borderColor:
                      otpChallenge.channel === "whatsapp" ? "#B8E6C8" : colors.border,
                  },
                ]}
              >
                {otpChallenge.channel === "whatsapp" ? (
                  <MessageCircle size={15} color="#15803D" />
                ) : (
                  <Mail size={15} color={colors.primary} />
                )}
                <Text
                  style={[
                    styles.otpBadgeText,
                    {
                      color:
                        otpChallenge.channel === "whatsapp" ? "#15803D" : colors.foreground,
                    },
                  ]}
                >
                  {otpChallenge.channel === "whatsapp"
                    ? "OTP WhatsApp Resmi Ebrystore"
                    : "OTP Email Resmi Ebrystore"}
                </Text>
              </View>

              <View style={styles.titleBlock}>
                <Text style={[styles.heading, { color: colors.foreground }]}>
                  Masukkan kode OTP
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  Kami telah mengirim 6 digit kode verifikasi ke{" "}
                  <Text style={{ color: colors.foreground, fontFamily: FONTS.bodySemi }}>
                    {otpChallenge.maskedDestination}
                  </Text>
                  . Berlaku 5 menit.
                </Text>
              </View>

              {/* 6 Kotak Input OTP Interaktif ala Media Sosial */}
              <Pressable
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
                          backgroundColor: colors.surface,
                          borderColor: otpError
                            ? colors.destructive
                            : isFocused
                              ? colors.primary
                              : char
                                ? colors.foreground
                                : colors.border,
                          borderWidth: isFocused ? 2 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.otpDigitText, { color: colors.foreground }]}>
                        {char}
                      </Text>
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
                label={busy ? "Memverifikasi..." : "Verifikasi & Aktifkan Akun"}
                trailingIcon={<ShieldCheck size={16} color={colors.primaryForeground} />}
                loading={busy}
                disabled={otpCode.length !== 6 || busy}
                onPress={() => void handleVerifyOtp()}
                style={{ borderRadius: RADIUS.control, minHeight: 48, marginTop: 4 }}
              />

              <View style={styles.resendRow}>
                {resendLeft > 0 ? (
                  <Text style={[styles.resendMuted, { color: colors.mutedForeground }]}>
                    Belum menerima kode? Kirim ulang dalam{" "}
                    <Text style={{ fontFamily: FONTS.monoSemi, color: colors.foreground }}>
                      {resendLeft} dtk
                    </Text>
                  </Text>
                ) : (
                  <Pressable
                    onPress={() => void requestRegisterOtp(true)}
                    disabled={resending}
                    style={styles.resendBtn}
                  >
                    {resending ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <RefreshCw size={14} color={colors.primary} />
                    )}
                    <Text style={[styles.resendLink, { color: colors.primary }]}>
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
                  Jangan bagikan kode OTP ini kepada siapa pun termasuk pihak yang mengaku dari Ebrystore.
                </Text>
              </View>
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
                    ? "Pilih akun Google langsung lewat pop-up atau masuk dengan email / WhatsApp."
                    : mode === "daftar"
                      ? "Daftar cepat 1 klik dengan Google atau verifikasi kode OTP lewat WhatsApp & Email."
                      : "Masukkan email akun Anda untuk menerima tautan pengaturan ulang kata sandi."}
                </Text>
              </View>

              {mode !== "lupa" ? (
                <>
                  <Pressable
                    onPress={() => void handleGoogleSignIn()}
                    disabled={googleBusy || busy}
                    style={({ pressed }) => [
                      styles.googleBtn,
                      {
                        backgroundColor: pressed ? colors.surface : colors.card,
                        borderColor: colors.border,
                        opacity: googleBusy ? 0.65 : 1,
                      },
                    ]}
                  >
                    {googleBusy ? (
                      <ActivityIndicator size="small" color={colors.foreground} />
                    ) : (
                      <GoogleLogoSvg size={19} />
                    )}
                    <Text style={[styles.googleText, { color: colors.foreground }]}>
                      {googleBusy
                        ? "Membuka akun Google..."
                        : mode === "masuk"
                          ? "Masuk dengan Google"
                          : "Daftar dengan Google"}
                    </Text>
                  </Pressable>

                  <View style={styles.dividerRow}>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                    <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>
                      {mode === "masuk"
                        ? "atau masuk dengan akun"
                        : "atau daftar dengan verifikasi OTP"}
                    </Text>
                    <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                  </View>
                </>
              ) : null}

              {/* Pemilih 2 Model Verifikasi OTP pada Tab Daftar */}
              {mode === "daftar" ? (
                <View style={styles.channelSection}>
                  <View
                    style={[
                      styles.channelSwitchWrap,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Pressable
                      onPress={() => switchRegisterChannel("whatsapp")}
                      style={[
                        styles.channelPill,
                        registerChannel === "whatsapp" && {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <MessageCircle
                        size={15}
                        color={registerChannel === "whatsapp" ? "#16A34A" : colors.mutedForeground}
                      />
                      <Text
                        style={[
                          styles.channelPillText,
                          {
                            color:
                              registerChannel === "whatsapp"
                                ? colors.foreground
                                : colors.mutedForeground,
                            fontFamily:
                              registerChannel === "whatsapp" ? FONTS.bodySemi : FONTS.bodyMedium,
                          },
                        ]}
                      >
                        OTP WhatsApp
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => switchRegisterChannel("email")}
                      style={[
                        styles.channelPill,
                        registerChannel === "email" && {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <Mail
                        size={15}
                        color={registerChannel === "email" ? colors.primary : colors.mutedForeground}
                      />
                      <Text
                        style={[
                          styles.channelPillText,
                          {
                            color:
                              registerChannel === "email"
                                ? colors.foreground
                                : colors.mutedForeground,
                            fontFamily:
                              registerChannel === "email" ? FONTS.bodySemi : FONTS.bodyMedium,
                          },
                        ]}
                      >
                        OTP Email
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.channelHint, { color: colors.mutedForeground }]}>
                    {registerChannel === "whatsapp"
                      ? "Kode OTP 6 digit akan dikirim instan ke WhatsApp kamu oleh akun resmi Ebrystore."
                      : "Kode OTP 6 digit akan dikirim instan ke kotak masuk Email kamu via server SMTP Ebrystore."}
                  </Text>
                </View>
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

              {mode === "masuk" ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.foreground }]}>
                    Email atau Nomor WhatsApp
                  </Text>
                  <TextInput
                    value={identifier}
                    onChangeText={(v) => {
                      setIdentifier(v);
                      setErrors((e) => ({ ...e, identifier: "" }));
                    }}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="username"
                    placeholder="nama@email.com atau 0812xxxx"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.card,
                        borderColor: errors.identifier ? colors.destructive : colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  {errors.identifier ? (
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.identifier}
                    </Text>
                  ) : null}
                </View>
              ) : mode === "lupa" || registerChannel === "email" ? (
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
              ) : (
                <>
                  <View style={styles.field}>
                    <Text style={[styles.label, { color: colors.foreground }]}>
                      Nomor WhatsApp Aktif
                    </Text>
                    <View
                      style={[
                        styles.phoneRow,
                        {
                          backgroundColor: colors.card,
                          borderColor: errors.phone ? colors.destructive : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.phonePrefix,
                          { backgroundColor: colors.surface, borderRightColor: colors.border },
                        ]}
                      >
                        <Text style={[styles.phonePrefixText, { color: colors.foreground }]}>
                          +62
                        </Text>
                      </View>
                      <TextInput
                        value={phone}
                        onChangeText={(v) => {
                          setPhone(v);
                          setErrors((e) => ({ ...e, phone: "" }));
                        }}
                        keyboardType="phone-pad"
                        autoComplete="tel"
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

                  <View style={styles.field}>
                    <Text style={[styles.label, { color: colors.foreground }]}>
                      Email pemulihan{" "}
                      <Text style={{ color: colors.mutedForeground, fontFamily: FONTS.body }}>
                        (opsional)
                      </Text>
                    </Text>
                    <TextInput
                      value={recoveryEmail}
                      onChangeText={(v) => {
                        setRecoveryEmail(v);
                        setErrors((e) => ({ ...e, recoveryEmail: "" }));
                      }}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      placeholder="Boleh dikosongkan"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.card,
                          borderColor: errors.recoveryEmail ? colors.destructive : colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    {errors.recoveryEmail ? (
                      <Text style={[styles.errText, { color: colors.destructive }]}>
                        {errors.recoveryEmail}
                      </Text>
                    ) : null}
                  </View>
                </>
              )}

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
                    <Text style={[styles.errText, { color: colors.destructive }]}>
                      {errors.terms}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <Button
                label={
                  mode === "masuk"
                    ? "Masuk"
                    : mode === "daftar"
                      ? registerChannel === "whatsapp"
                        ? "Kirim Kode OTP WhatsApp"
                        : "Kirim Kode OTP Email"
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
                  Dilindungi verifikasi OTP 2 jalur, enkripsi sesi native, dan pemantauan keamanan Ebrystore.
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
    marginBottom: 22,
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
    gap: 15,
  },
  titleBlock: {
    gap: 6,
  },
  heading: {
    fontFamily: FONTS.displayBold,
    fontSize: 25,
    letterSpacing: -0.6,
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 13.8,
    lineHeight: 20,
  },
  googleBtn: {
    minHeight: 49,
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
    gap: 10,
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
  channelSection: {
    gap: 7,
  },
  channelSwitchWrap: {
    flexDirection: "row",
    borderRadius: RADIUS.control,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  channelPill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  channelPillText: {
    fontSize: 13,
  },
  channelHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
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
  phoneRow: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  phonePrefix: {
    alignSelf: "stretch",
    paddingHorizontal: 13,
    justifyContent: "center",
    borderRightWidth: 1,
  },
  phonePrefixText: {
    fontFamily: FONTS.monoSemi,
    fontSize: 14,
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 15,
    minHeight: 44,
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
  otpContainer: {
    gap: 16,
    paddingTop: 6,
  },
  otpBackBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingVertical: 4,
  },
  otpBackText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  otpBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  otpBadgeText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  otpBoxesWrap: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginVertical: 6,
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
    height: 54,
    borderRadius: RADIUS.card,
    alignItems: "center",
    justifyContent: "center",
  },
  otpDigitText: {
    fontFamily: FONTS.monoSemi,
    fontSize: 22,
  },
  resendRow: {
    alignItems: "center",
    paddingVertical: 6,
  },
  resendMuted: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  resendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  resendLink: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  securityHintBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 12,
    marginTop: 4,
  },
  securityHintText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
});
