import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { resolveMobileDeepLink } from "@ebrystore/shared";
import { apiRequest } from "./api";
import { playAppSound } from "./sounds";

const PUSH_TOKEN_KEY = "ebrystore_active_push_token";
let activePushToken: string | null = null;
let handlerConfigured = false;

function ensureForegroundHandler() {
  if (Platform.OS === "web" || handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

async function ensureAndroidChannels() {
  if (Platform.OS !== "android") return;
  const channels: Array<{ id: string; name: string }> = [
    { id: "default", name: "Notifikasi Ebrystore" },
    { id: "orders", name: "Pesanan & Pembayaran" },
    { id: "chat", name: "Pesan & Diskusi" },
    { id: "seller", name: "Aktivitas Toko Seller" },
    { id: "ebry_alerts_v2", name: "Notifikasi Bersuara Ebrystore" },
  ];

  await Promise.all(
    channels.map((ch) =>
      Notifications.setNotificationChannelAsync(ch.id, {
        name: ch.name,
        importance: Notifications.AndroidImportance.HIGH,
        sound: "ebry_notif.wav",
        enableVibrate: true,
        lightColor: "#0A0A0A",
        vibrationPattern: [0, 180, 100, 180],
      }),
    ),
  );
}

/**
 * Mendaftarkan native device push token (FCM di Android / APNs di iOS)
 * ke `user_push_tokens` agar worker push live dapat mengirim notifikasi.
 */
export async function registerDevicePushToken(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    ensureForegroundHandler();
    await ensureAndroidChannels();

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== "granted") return null;

    const deviceToken = await Notifications.getDevicePushTokenAsync();
    const rawToken = typeof deviceToken.data === "string" ? deviceToken.data.trim() : "";
    if (rawToken.length < 20) return null;

    const platform = Platform.OS === "ios" ? "ios" : "android";
    await apiRequest("/v1/me/push-tokens", {
      method: "POST",
      body: { token: rawToken, platform },
    });

    activePushToken = rawToken;
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, rawToken);
    return rawToken;
  } catch {
    // Aman diabaikan di emulator/Expo Go tanpa layanan FCM native.
    return null;
  }
}

/** Cabut device push token saat pengguna keluar agar tidak menerima notifikasi lintas akun. */
export async function revokeDevicePushToken(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const token = activePushToken ?? (await SecureStore.getItemAsync(PUSH_TOKEN_KEY));
    if (token && token.length >= 20) {
      await apiRequest("/v1/me/push-tokens", {
        method: "DELETE",
        body: { token },
      });
    }
  } catch {
    // Tetap lanjutkan proses logout walau pencabutan jaringan gagal.
  } finally {
    activePushToken = null;
    try {
      await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
    } catch {
      // Abaikan error storage lokal saat membersihkan token.
    }
  }
}

function extractValidatedRoute(response: Notifications.NotificationResponse | null): string | null {
  const rawData = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
  if (!rawData || typeof rawData !== "object") return null;

  const candidate =
    typeof rawData.action_url === "string"
      ? rawData.action_url
      : typeof rawData.target_url === "string"
        ? rawData.target_url
        : typeof rawData.url === "string"
          ? rawData.url
          : null;

  return resolveMobileDeepLink(candidate);
}

/**
 * Hook global di SessionBridge:
 * - Registrasi token FCM otomatis saat sesi login aktif
 * - Sinkron badge saat notifikasi masuk di foreground
 * - Navigasi deep-link aman (divalidasi `resolveMobileDeepLink`) dari background maupun cold-start
 */
export function usePushNotifications(userId: string | null | undefined) {
  const queryClient = useQueryClient();
  const handledIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    ensureForegroundHandler();
  }, []);

  useEffect(() => {
    if (!userId || Platform.OS === "web") return;
    void registerDevicePushToken();

    function handleResponse(response: Notifications.NotificationResponse | null) {
      if (!response) return;
      const notifId = response.notification.request.identifier;
      if (handledIdsRef.current.has(notifId)) return;
      handledIdsRef.current.add(notifId);

      const route = extractValidatedRoute(response);
      if (route) {
        router.push(route as never);
      }
    }

    void Notifications.getLastNotificationResponseAsync().then(handleResponse);

    const receivedSub = Notifications.addNotificationReceivedListener(() => {
      playAppSound("notification");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener(handleResponse);

    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [queryClient, userId]);
}
