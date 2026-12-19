import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  BellOff,
  CheckCircle2,
  Download,
  Send,
  Smartphone,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  getMyWebPushState,
  registerMyWebPushSubscription,
  sendMyTestWebPush,
  unregisterMyWebPushSubscription,
  updateMyWebPushPreferences,
} from "@/lib/web-push.functions";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";
import type { PushCategoryKey, PushPreferences } from "@/services/firebase-push/config";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_BANNER_KEY = "ebrystore.webpush.banner.dismissed";

const CATEGORY_OPTIONS: Array<{ key: PushCategoryKey; label: string }> = [
  { key: "orders", label: "Pesanan" },
  { key: "payments", label: "Pembayaran" },
  { key: "chat", label: "Chat" },
  { key: "wallet", label: "Saldo" },
  { key: "store", label: "Toko" },
  { key: "promo", label: "Info & promo" },
];

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function detectBrowserDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Browser web";
  const ua = navigator.userAgent;
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Firefox\//i.test(ua)
      ? "Firefox"
      : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
        ? "Chrome"
        : /Safari\//i.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "iOS"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac OS X/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Perangkat";
  return `${browser} di ${os}`;
}

function detectIosStandaloneInfo(): { isIos: boolean; isStandalone: boolean } {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { isIos: false, isStandalone: false };
  }
  const ua = navigator.userAgent;
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return { isIos, isStandalone };
}

function useWebPushController() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getMyWebPushState);
  const registerFn = useServerFn(registerMyWebPushSubscription);
  const unregisterFn = useServerFn(unregisterMyWebPushSubscription);
  const updatePrefsFn = useServerFn(updateMyWebPushPreferences);
  const sendTestFn = useServerFn(sendMyTestWebPush);

  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [browserSubscribed, setBrowserSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [iosInfo, setIosInfo] = useState({ isIos: false, isStandalone: false });
  const [supportsWebInstall, setSupportsWebInstall] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installingApp, setInstallingApp] = useState(false);
  const [installStatusText, setInstallStatusText] = useState("");

  const stateQuery = useQuery({
    queryKey: ["my-web-push-state"],
    queryFn: () => fetchState({}),
    staleTime: 60_000,
  });

  const syncBrowserSubscription = useCallback(async () => {
    if (typeof window === "undefined") return;
    const ok =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      window.isSecureContext;
    setSupported(ok);
    setIosInfo(detectIosStandaloneInfo());
    if (!ok) {
      setPermission("unsupported");
      setBrowserSubscribed(false);
      return;
    }
    setPermission(Notification.permission);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setBrowserSubscribed(Boolean(sub));
    } catch {
      setBrowserSubscribed(false);
    }
  }, []);

  useEffect(() => {
    void syncBrowserSubscription();
  }, [syncBrowserSubscription]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const navProto = typeof Navigator !== "undefined" ? Navigator.prototype : null;
    const nativeInstall = Boolean(
      navProto && typeof (navProto as unknown as { install?: unknown }).install === "function",
    );
    setSupportsWebInstall(nativeInstall);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const enablePush = useCallback(async () => {
    const vapidKey = stateQuery.data?.vapidPublicKey;
    if (!vapidKey) {
      toast.error("Layanan notifikasi browser belum aktif di server.");
      return false;
    }
    if (!supported) {
      toast.error("Browser ini belum mendukung Web Push Notification.");
      return false;
    }

    setBusy(true);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") {
        toast.error(
          nextPermission === "denied"
            ? "Izin notifikasi diblokir. Aktifkan lewat ikon gembok di bilah alamat browser."
            : "Izin notifikasi belum disetujui.",
        );
        return false;
      }

      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      }

      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        toast.error("Browser gagal membuat kunci langganan notifikasi.");
        return false;
      }

      const res = await registerFn({
        data: {
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
          deviceLabel: detectBrowserDeviceLabel(),
        },
      });
      if (!res.ok) {
        toast.error(res.error ?? "Gagal menyimpan langganan notifikasi.");
        return false;
      }

      setBrowserSubscribed(true);
      await queryClient.invalidateQueries({ queryKey: ["my-web-push-state"] });
      toast.success("Notifikasi browser aktif! Pesanan & chat baru akan langsung masuk.");
      return true;
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal mengaktifkan notifikasi browser."));
      return false;
    } finally {
      setBusy(false);
    }
  }, [queryClient, registerFn, stateQuery.data?.vapidPublicKey, supported]);

  const disablePush = useCallback(async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const endpoint = sub?.endpoint;
      if (sub) {
        await sub.unsubscribe().catch(() => {});
      }
      if (endpoint) {
        await unregisterFn({ data: { endpoint } }).catch(() => {});
      }
      setBrowserSubscribed(false);
      await queryClient.invalidateQueries({ queryKey: ["my-web-push-state"] });
      toast.success("Notifikasi browser di perangkat ini dimatikan.");
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal mematikan notifikasi browser."));
    } finally {
      setBusy(false);
    }
  }, [queryClient, unregisterFn]);

  const toggleCategory = useCallback(
    async (key: PushCategoryKey, checked: boolean) => {
      try {
        const res = await updatePrefsFn({ data: { [key]: checked } });
        if (!res.ok) {
          toast.error(res.error ?? "Gagal menyimpan preferensi.");
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["my-web-push-state"] });
      } catch (err) {
        toast.error(toSafeUiErrorMessage(err, "Gagal memperbarui kategori notifikasi."));
      }
    },
    [queryClient, updatePrefsFn],
  );

  const sendTestPush = useCallback(async () => {
    setTesting(true);
    try {
      const res = await sendTestFn({});
      if (!res.ok) {
        toast.error(res.error ?? "Gagal mengirim notifikasi tes.");
        return;
      }
      toast.success(`Notifikasi tes terkirim ke ${res.sent} browser aktif.`);
    } catch (err) {
      toast.error(toSafeUiErrorMessage(err, "Gagal mengirim notifikasi tes."));
    } finally {
      setTesting(false);
    }
  }, [sendTestFn]);

  const canInstallApp =
    !iosInfo.isStandalone && (supportsWebInstall || Boolean(deferredInstallPrompt));

  const installWebApp = useCallback(async () => {
    if (installingApp) return;
    setInstallingApp(true);
    try {
      const navWithInstall = navigator as unknown as { install?: () => Promise<void> };
      if (supportsWebInstall && typeof navWithInstall.install === "function") {
        await navWithInstall.install();
        setInstallStatusText("Aplikasi Ebrystore berhasil dipasang atau dibuka.");
        setDeferredInstallPrompt(null);
      } else if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        setDeferredInstallPrompt(null);
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        setInstallStatusText(
          outcome === "accepted"
            ? "Aplikasi Ebrystore berhasil dipasang ke layar utama."
            : "Pemasangan aplikasi dibatalkan.",
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setInstallStatusText("Pemasangan dibatalkan atau belum dapat diselesaikan.");
      } else {
        setInstallStatusText("Pemasangan aplikasi tidak dapat dimulai.");
      }
    } finally {
      setInstallingApp(false);
    }
  }, [deferredInstallPrompt, installingApp, supportsWebInstall]);

  return {
    state: stateQuery.data,
    isLoading: stateQuery.isPending,
    supported,
    permission,
    browserSubscribed,
    busy,
    testing,
    iosInfo,
    canInstallApp,
    installingApp,
    installStatusText,
    enablePush,
    disablePush,
    toggleCategory,
    sendTestPush,
    installWebApp,
  };
}

/**
 * Baris pengaturan Web Push + PWA untuk halaman `/dashboard/pengaturan`
 * (sejajar dengan Email transaksi & WhatsApp transaksi).
 */
export function WebPushSettingsItem() {
  const {
    state,
    isLoading,
    supported,
    permission,
    browserSubscribed,
    busy,
    testing,
    iosInfo,
    canInstallApp,
    installingApp,
    installStatusText,
    enablePush,
    disablePush,
    toggleCategory,
    sendTestPush,
    installWebApp,
  } = useWebPushController();

  const isConfigured = Boolean(state?.configured);
  const activeCount = state?.devices.length ?? 0;
  const isEnabledOnThisDevice = browserSubscribed && permission === "granted";
  const prefs: PushPreferences | undefined = state?.preferences;
  const needsIosHomeScreen = iosInfo.isIos && !iosInfo.isStandalone && !supported;

  const statusHint = isLoading
    ? "Memeriksa status notifikasi browser..."
    : !isConfigured
      ? "Belum aktif di server"
      : needsIosHomeScreen
        ? "Di iPhone/iPad, ketuk Bagikan lalu Tambah ke Layar Utama untuk mengaktifkan push"
        : !supported
          ? "Browser ini belum mendukung Web Push"
          : permission === "denied"
            ? "Diblokir di browser. Buka izin situs pada bilah alamat untuk mengaktifkan."
            : isEnabledOnThisDevice
              ? `Aktif di perangkat ini (${Math.max(1, activeCount)} browser terhubung)`
              : "Terima notifikasi pesanan & chat langsung ke HP/laptop meski browser ditutup (Gratis)";

  return (
    <li className="border-b border-border/55 last:border-b-0">
      <div className="px-4 py-3.5">
        <div className="flex min-h-11 items-center gap-3.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-foreground/[0.055] text-foreground/80 dark:bg-white/[0.08] dark:text-foreground/90">
            {isEnabledOnThisDevice ? (
              <Bell className="size-[17px] text-primary" strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <BellOff className="size-[17px]" strokeWidth={1.9} aria-hidden="true" />
            )}
          </span>
          <label htmlFor="web-push-notif" className="min-w-0 flex-1 cursor-pointer">
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span>Notifikasi Push Browser</span>
              {isEnabledOnThisDevice ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                  Aktif
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{statusHint}</span>
          </label>
          <Switch
            id="web-push-notif"
            checked={isEnabledOnThisDevice}
            disabled={
              busy ||
              isLoading ||
              !isConfigured ||
              !supported ||
              permission === "denied"
            }
            onCheckedChange={(checked) => {
              if (checked) void enablePush();
              else void disablePush();
            }}
          />
        </div>

        {isEnabledOnThisDevice && prefs ? (
          <div className="mt-3 space-y-3 pl-8">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kategori notifikasi browser">
              {CATEGORY_OPTIONS.map((cat) => {
                const active = prefs[cat.key] !== false;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void toggleCategory(cat.key, !active)}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={testing}
                onClick={() => void sendTestPush()}
                className="min-h-10 gap-1.5 text-xs"
              >
                <Send className="size-3.5" aria-hidden="true" />
                {testing ? "Mengirim..." : "Kirim tes notifikasi"}
              </Button>
            </div>
          </div>
        ) : null}

        {canInstallApp ? (
          <div className="mt-3 pl-8">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-disabled={installingApp ? "true" : undefined}
              onClick={() => void installWebApp()}
              className="min-h-10 gap-1.5 text-xs"
            >
              <Download className="size-3.5" aria-hidden="true" />
              {installingApp ? "Memasang..." : "Pasang aplikasi Ebrystore"}
            </Button>
            {installStatusText ? (
              <p role="status" className="mt-1.5 text-xs text-muted-foreground">
                {installStatusText}
              </p>
            ) : null}
          </div>
        ) : needsIosHomeScreen ? (
          <p className="mt-2 flex items-start gap-1.5 pl-8 text-xs text-muted-foreground">
            <Smartphone className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Untuk iPhone/iPad: buka di Safari, ketuk tombol <strong>Bagikan</strong>, lalu pilih{" "}
              <strong>Tambah ke Layar Utama</strong> agar notifikasi push tetap masuk saat browser ditutup.
            </span>
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Banner ringkas di halaman `/dashboard/notifikasi` agar pengguna bisa mengaktifkan
 * Web Push dalam 1 klik tanpa mengganggu pengguna yang sudah aktif atau menolak.
 */
export function WebPushQuickBanner() {
  const {
    state,
    isLoading,
    supported,
    permission,
    browserSubscribed,
    busy,
    enablePush,
  } = useWebPushController();

  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_BANNER_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (
    dismissed ||
    isLoading ||
    !state?.configured ||
    !supported ||
    browserSubscribed ||
    permission === "denied"
  ) {
    return null;
  }

  function handleDismiss() {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_BANNER_KEY, "1");
    } catch {
      // Abaikan kegagalan storage
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Bell className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Aktifkan notifikasi langsung ke HP &amp; browser
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Info pembayaran, pesanan selesai, dan pesan chat masuk langsung tampil meski browser ditutup. Gratis 100%.
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => void enablePush()}
          className="min-h-10 text-xs"
        >
          {busy ? "Mengaktifkan..." : "Aktifkan"}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={handleDismiss}
          aria-label="Tutup tawaran notifikasi browser"
          className="size-10 text-muted-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
