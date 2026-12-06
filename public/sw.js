/* Ebrystore Web Push Service Worker (v1) */
"use strict";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/**
 * Validasi origin ketat untuk target URL notifikasi (mencegah open-redirect).
 * Memakai Origin API bila tersedia dengan fallback `new URL()` yang menolak origin opak `"null"`.
 */
function resolveSafeSameOriginUrl(rawUrl) {
  const fallback = new URL("/dashboard/notifikasi", self.location.origin).href;
  if (typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed || /\p{Cc}/u.test(trimmed)) return fallback;
  if (trimmed.startsWith("//")) return fallback;

  try {
    const resolved = new URL(trimmed, self.location.origin);
    if ("Origin" in self && typeof self.Origin?.from === "function") {
      if (!self.Origin.from(resolved).isSameOrigin(self.Origin.from(self))) {
        return fallback;
      }
      return resolved.href;
    }
    if (resolved.origin === "null" || resolved.origin !== self.location.origin) {
      return fallback;
    }
    return resolved.href;
  } catch {
    return fallback;
  }
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "Ebrystore",
    body: "Ada pembaruan baru di akun Anda.",
    url: "/dashboard/notifikasi",
    tag: "ebrystore-general",
    renotify: false,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title:
            typeof parsed.title === "string" && parsed.title.trim()
              ? parsed.title.trim().slice(0, 120)
              : payload.title,
          body:
            typeof parsed.body === "string" && parsed.body.trim()
              ? parsed.body.trim().slice(0, 260)
              : payload.body,
          url: typeof parsed.url === "string" ? parsed.url : payload.url,
          tag:
            typeof parsed.tag === "string" && parsed.tag.trim()
              ? parsed.tag.trim().slice(0, 64)
              : payload.tag,
          renotify: typeof parsed.renotify === "boolean" ? parsed.renotify : false,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text && text.trim()) {
          payload.body = text.trim().slice(0, 260);
        }
      } catch {
        // Gunakan fallback default
      }
    }
  }

  const targetUrl = resolveSafeSameOriginUrl(payload.url);

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.tag,
      renotify: Boolean(payload.tag && payload.renotify),
      data: { url: targetUrl },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = resolveSafeSameOriginUrl(event.notification?.data?.url);

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url === targetUrl && "focus" in client) {
            return client.focus();
          }
        }
        for (const client of windowClients) {
          if ("focus" in client) {
            if ("navigate" in client) {
              return client
                .navigate(targetUrl)
                .then((navigated) => (navigated ? navigated.focus() : client.focus()))
                .catch(() => client.focus());
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
