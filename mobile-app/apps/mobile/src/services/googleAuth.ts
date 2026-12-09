import { NativeModules, Platform } from "react-native";
import type { MobileAuthSessionDTO } from "@ebrystore/shared";
import { APP_VERSION, apiRequest, setCachedApiAccessToken } from "./api";
import { supabase } from "./supabase";
import { useSessionStore } from "../store/sessionStore";

/**
 * Web Client ID resmi Firebase project `cdcd-c86fb` (sama dengan `default_web_client_id`
 * di `google-services.json`, terikat ke package `id.my.ebrystore.mobile` + Release SHA-1).
 */
export const GOOGLE_MOBILE_WEB_CLIENT_ID =
  "854623138349-doh95gn4uun28ncpgph7o71idkqjhtln.apps.googleusercontent.com";

interface NativeGoogleCredential {
  idToken: string;
  rawNonce: string;
  email: string;
  displayName: string;
  photoUrl: string;
}

interface EbryGoogleAuthNative {
  signInWithGoogle(webClientId: string | null): Promise<NativeGoogleCredential>;
  signOutGoogle(): Promise<boolean>;
}

const nativeGoogleAuth: EbryGoogleAuthNative | undefined =
  Platform.OS === "android"
    ? (NativeModules.EbryGoogleAuth as EbryGoogleAuthNative | undefined)
    : undefined;

export function isNativeGooglePopUpAvailable(): boolean {
  return Platform.OS === "android" && typeof nativeGoogleAuth?.signInWithGoogle === "function";
}

export class GoogleSignInCancelledError extends Error {
  constructor() {
    super("CANCELLED");
    this.name = "GoogleSignInCancelledError";
  }
}

/**
 * Jalankan alur Pop-up Native Google Account Picker (Android Credential Manager) ->
 * verifikasi RS256 OIDC + nonce di backend `POST /v1/auth/google` ->
 * aktifkan sesi Supabase langsung di dalam aplikasi tanpa redirect ke browser.
 */
function reportNativeGoogleDiagnostic(code: string, engine?: string): void {
  const safeCode = code.trim().slice(0, 80);
  if (!safeCode || safeCode === "CANCELLED") return;
  void apiRequest("/v1/auth/google/client-diagnostic", {
    method: "POST",
    auth: false,
    body: {
      code: safeCode,
      ...(engine ? { engine: engine.slice(0, 40) } : {}),
      appVersion: APP_VERSION,
      platform: Platform.OS === "ios" ? "ios" : Platform.OS === "web" ? "web" : "android",
    },
  }).catch(() => {
    // Non-blocking diagnostic
  });
}

export async function signInWithNativeGooglePopup(
  mode: "masuk" | "daftar",
): Promise<MobileAuthSessionDTO> {
  if (Platform.OS === "web") {
    const webOrigin = (globalThis as { location?: { origin?: string } }).location?.origin;
    const redirectTo = webOrigin ? `${webOrigin}/` : "https://app.ebrystore.my.id/auth/callback";
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (error) throw error;
    throw new GoogleSignInCancelledError();
  }

  if (!nativeGoogleAuth || typeof nativeGoogleAuth.signInWithGoogle !== "function") {
    reportNativeGoogleDiagnostic("NATIVE_MODULE_MISSING");
    throw new Error(
      "Modul Pop-up Google belum tersedia di build ini. Silakan perbarui aplikasi Teras Sosial ke versi terbaru.",
    );
  }

  let cred: NativeGoogleCredential;
  try {
    cred = await nativeGoogleAuth.signInWithGoogle(GOOGLE_MOBILE_WEB_CLIENT_ID);
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "";
    const msg = (err as { message?: string })?.message ?? "";
    if (code === "CANCELLED" || msg === "CANCELLED") {
      throw new GoogleSignInCancelledError();
    }
    reportNativeGoogleDiagnostic(code || "NATIVE_UNKNOWN_ERR", "bridge");
    throw new Error(
      msg && msg.length <= 220
        ? msg
        : "Gagal menampilkan pilihan akun Google. Pastikan akun Google aktif di perangkat ini.",
    );
  }

  if (!cred?.idToken) {
    reportNativeGoogleDiagnostic("EMPTY_ID_TOKEN", "bridge");
    throw new Error("Token akun Google tidak diterima. Silakan coba pilih akun lagi.");
  }

  const res = await apiRequest<MobileAuthSessionDTO>("/v1/auth/google", {
    method: "POST",
    auth: false,
    body: {
      idToken: cred.idToken,
      ...(cred.rawNonce && cred.rawNonce.length >= 16 ? { rawNonce: cred.rawNonce } : {}),
      mode,
    },
  });

  const session = res.data;
  if (!session?.accessToken || !session?.refreshToken) {
    throw new Error("Sesi login Google tidak lengkap. Silakan coba lagi.");
  }

  setCachedApiAccessToken(session.accessToken);
  const { error: setErr } = await supabase.auth.setSession({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
  });
  if (setErr) {
    throw setErr;
  }
  if (session.user?.id) {
    useSessionStore.getState().setAuth(session.user.id);
  }

  return session;
}

export async function clearNativeGoogleCredentialState(): Promise<void> {
  if (!nativeGoogleAuth || typeof nativeGoogleAuth.signOutGoogle !== "function") return;
  try {
    await nativeGoogleAuth.signOutGoogle();
  } catch {
    // Non-fatal
  }
}
