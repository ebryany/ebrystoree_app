import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  resolveMobileDeepLink,
  resolveNotificationFallbackRoute,
  type NotificationCategoryDTO,
  type NotificationSeverityDTO,
} from "@ebrystore/shared";
import { apiRequest } from "./api";
import { markNotificationAlertPlayed, playNotificationCategoryCue } from "./sounds";

const PUSH_TOKEN_KEY = "ebrystore_active_push_token";
const CHANNEL_REV_KEY = "ebrystore_push_channels_rev";
const CHANNEL_REV = "3";
let activePushToken: string | null = null;
let handlerConfigured = false;

function ensureForegroundHandler() {
  if (Platform.OS === "web" || handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      // Suara diputar sekali lewat dedup (Realtime/received listener), bukan oleh sistem.
      shouldPlaySound: false,
      shouldSetBadge: true,
    }),
  });
}

async function ensureAndroidChannels() {
  if (Platform.OS !== "android") return;
  // Hapus channel lama v1 yang bergetar agar Android memakai channel v2 tanpa getar + suara chime
  const legacyChannelIds = [
    "ebry_general",
    "ebry_order",
    "ebry_payment",
    "ebry_credit",
    "ebry_chat",
    "ebry_store",
    "default",
  ];
  await Promise.all(
    legacyChannelIds.map((id) => Notifications.deleteNotificationChannelAsync(id).catch(() => {})),
  );

  // ID `_v2` harus tetap sama agar cocok dengan worker push di server.
  const channels: Array<{
    id: string;
    name: string;
    description: string;
    sound: string;
    importance: Notifications.AndroidImportance;
    lightColor: string;
  }> = [
    {
      id: "ebry_general_v2",
      name: "Umum",
      description: "Pengumuman dan info akun yang tidak masuk kategori lain.",
      sound: "ebry_notif.wav",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#0F5156",
    },
    {
      id: "ebry_social_v2",
      name: "Teras Sosial",
      description: "Suka, balasan, pengikut baru, dan sebutan di utas Anda.",
      sound: "ebry_tick.wav",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#E11D48",
    },
    {
      id: "ebry_order_v2",
      name: "Pesanan",
      description: "Status pesanan produk digital dan jasa, termasuk pengiriman.",
      sound: "ebry_success.wav",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#0F5156",
    },
    {
      id: "ebry_payment_v2",
      name: "Pembayaran",
      description: "Tagihan QRIS, bukti transfer, dan refund.",
      sound: "ebry_success.wav",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#059669",
    },
    {
      id: "ebry_credit_v2",
      name: "Saldo",
      description: "Top up, mutasi saldo, dan penarikan dana.",
      sound: "ebry_success.wav",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#059669",
    },
    {
      id: "ebry_chat_v2",
      name: "Chat",
      description: "Pesan baru dari pembeli, penjual, dan diskusi pesanan khusus.",
      sound: "ebry_notif.wav",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#0284C7",
    },
    {
      id: "ebry_store_v2",
      name: "Toko",
      description: "Status pengajuan toko dan aktivitas toko Anda.",
      sound: "ebry_notif.wav",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: "#4F46E5",
    },
    {
      id: "default_v2",
      name: "Notifikasi lainnya",
      description: "Pemberitahuan yang tidak punya kategori khusus.",
      sound: "ebry_notif.wav",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#0F5156",
    },
  ];

  // Android tidak mengubah suara/importance kanal yang sudah ada, jadi kanal `_v2`
  // dihapus lalu dibuat ulang satu kali per revisi konfigurasi (bukan tiap peluncuran,
  // supaya pengaturan kanal buatan pengguna tidak terhapus berulang).
  let recreate = true;
  try {
    recreate = (await SecureStore.getItemAsync(CHANNEL_REV_KEY)) !== CHANNEL_REV;
  } catch {
    recreate = true;
  }
  if (recreate) {
    await Promise.all(
      channels.map((ch) => Notifications.deleteNotificationChannelAsync(ch.id).catch(() => {})),
    );
  }

  await Promise.all(
    channels.map((ch) =>
      Notifications.setNotificationChannelAsync(ch.id, {
        name: ch.name,
        description: ch.description,
        importance: ch.importance,
        sound: ch.sound,
        enableVibrate: false,
        vibrationPattern: [],
        lightColor: ch.lightColor,
      }),
    ),
  );

  if (recreate) {
    try {
      await SecureStore.setItemAsync(CHANNEL_REV_KEY, CHANNEL_REV);
    } catch {
      // Gagal menyimpan revisi hanya berarti kanal dibuat ulang lagi pada peluncuran berikutnya.
    }
  }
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
    typeof rawData.actionUrl === "string"
      ? rawData.actionUrl
      : typeof rawData.action_url === "string"
        ? rawData.action_url
        : typeof rawData.target_url === "string"
          ? rawData.target_url
          : typeof rawData.url === "string"
            ? rawData.url
            : null;

  const direct = resolveMobileDeepLink(candidate);
  if (direct) return direct;

  const kind = typeof rawData.kind === "string" ? rawData.kind : "";
  const threadId = typeof rawData.threadId === "string" ? rawData.threadId.trim() : "";
  const recipientRole = typeof rawData.recipientRole === "string" ? rawData.recipientRole : "buyer";
  if (kind === "chat" && threadId) {
    const fallbackPath =
      recipientRole === "seller" ? `/seller/chat/${threadId}` : `/dashboard/chat/${threadId}`;
    return resolveMobileDeepLink(fallbackPath);
  }

  const relatedType = typeof rawData.relatedType === "string" ? rawData.relatedType : "";
  const relatedId = typeof rawData.relatedId === "string" ? rawData.relatedId.trim() : "";
  if (relatedType === "topup" || relatedType === "credit") {
    return resolveMobileDeepLink("/dashboard/saldo");
  }

  return resolveNotificationFallbackRoute({
    type: typeof rawData.type === "string" ? rawData.type : kind,
    relatedType,
    relatedId,
    actionUrl: candidate,
    metadata: {
      ...(typeof rawData.recipientRole === "string" ? { recipient_role: rawData.recipientRole } : {}),
      ...(typeof rawData.orderId === "string" ? { order_id: rawData.orderId } : {}),
      ...(typeof rawData.slug === "string" ? { slug: rawData.slug } : {}),
    },
  });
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

    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      const idRaw = data?.notificationId ?? data?.notification_id ?? data?.id;
      const alertId = typeof idRaw === "string" ? idRaw.trim() : "";
      // Tanpa ID notifikasi, suara diserahkan ke Realtime agar tidak berbunyi ganda.
      if (alertId && markNotificationAlertPlayed(alertId)) {
        const categoryRaw = typeof data?.category === "string" ? data.category : null;
        const severityRaw = typeof data?.severity === "string" ? data.severity : null;
        playNotificationCategoryCue(
          categoryRaw as NotificationCategoryDTO | null,
          severityRaw as NotificationSeverityDTO | null,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });

    const tokenSub = Notifications.addPushTokenListener((ev) => {
      const nextToken = typeof ev.data === "string" ? ev.data.trim() : "";
      if (nextToken.length >= 20 && nextToken !== activePushToken) {
        activePushToken = nextToken;
        void apiRequest("/v1/me/push-tokens", {
          method: "POST",
          body: { token: nextToken, platform: Platform.OS === "ios" ? "ios" : "android" },
        }).catch(() => {});
        void SecureStore.setItemAsync(PUSH_TOKEN_KEY, nextToken).catch(() => {});
      }
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener(handleResponse);

    return () => {
      receivedSub.remove();
      tokenSub.remove();
      responseSub.remove();
    };
  }, [queryClient, userId]);
}
