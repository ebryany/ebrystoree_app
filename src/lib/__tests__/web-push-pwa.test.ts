import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_PUSH_PREFERENCES } from "@/services/firebase-push/config";
import {
  dispatchChatMessagePush,
  dispatchSingleNotification,
} from "@/services/firebase-push/dispatcher";
import {
  buildVapidAuthorizationHeader,
  decodeWebPushToken,
  encodeWebPushToken,
  encryptWebPushPayload,
  generateVapidKeyPair,
  isAllowedWebPushEndpoint,
  isWebPushToken,
  resolveWebPushTargetUrl,
  sendWebPushNotification,
  toBase64Url,
  validateWebPushSubscription,
  type WebPushSubscriptionData,
} from "@/services/web-push/web-push-client.server";

/** Dekriptor RFC 8291 + RFC 8188 (sisi browser/User Agent) untuk memverifikasi enkripsi byte-per-byte. */
function decryptAes128GcmPayload(
  encrypted: Buffer,
  uaEcdh: ReturnType<typeof createECDH>,
  authSecret: Buffer,
): string {
  const salt = encrypted.subarray(0, 16);
  const recordSize = encrypted.readUInt32BE(16);
  expect(recordSize).toBe(4096);
  const idLen = encrypted.readUInt8(20);
  expect(idLen).toBe(65);
  const asPublic = encrypted.subarray(21, 21 + idLen);
  const body = encrypted.subarray(21 + idLen);
  const ciphertext = body.subarray(0, body.length - 16);
  const authTag = body.subarray(body.length - 16);

  const uaPublic = uaEcdh.getPublicKey();
  const ecdhSecret = uaEcdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );

  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  // Hapus padding 0x00 di belakang lalu pastikan byte delimiter terakhir adalah 0x02
  let end = decrypted.length - 1;
  while (end >= 0 && decrypted[end] === 0x00) end -= 1;
  expect(decrypted[end]).toBe(0x02);
  return decrypted.subarray(0, end).toString("utf8");
}

function makeSimulatedBrowserSubscription(
  endpoint = "https://fcm.googleapis.com/fcm/send/demo-sub-12345",
): { sub: WebPushSubscriptionData; uaEcdh: ReturnType<typeof createECDH>; authSecret: Buffer } {
  const uaEcdh = createECDH("prime256v1");
  uaEcdh.generateKeys();
  const authSecret = randomBytes(16);
  const sub: WebPushSubscriptionData = {
    endpoint,
    keys: {
      p256dh: toBase64Url(uaEcdh.getPublicKey()),
      auth: toBase64Url(authSecret),
    },
  };
  return { sub, uaEcdh, authSecret };
}

describe("Standard Web Push Engine (RFC 8291/8292) & PWA Security", () => {
  it("mengenkripsi payload aes128gcm yang dapat didekripsi persis oleh kunci privat browser (round-trip)", () => {
    const { sub, uaEcdh, authSecret } = makeSimulatedBrowserSubscription();
    const original = JSON.stringify({
      title: "Pembayaran Lunas",
      body: "Pesanan #EBRY-2026-001 sudah dikonfirmasi.",
      url: "/dashboard/pesanan/order-1",
    });

    const encrypted = encryptWebPushPayload(sub, original);
    const recovered = decryptAes128GcmPayload(encrypted, uaEcdh, authSecret);
    expect(recovered).toBe(original);
  });

  it("menandatangani header VAPID ES256 (RFC 8292) yang terverifikasi dengan kunci publik P-256", () => {
    const pair = generateVapidKeyPair();
    const cfg = {
      ...pair,
      subject: "mailto:support@ebrystore.my.id",
    };
    const header = buildVapidAuthorizationHeader(
      cfg,
      "https://fcm.googleapis.com/fcm/send/sample",
      1_700_000_000,
    );
    expect(header).toMatch(/^vapid t=[^,]+, k=/);

    const jwt = header.split("t=")[1]!.split(", k=")[0]!;
    const [hB64, pB64, sB64] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(pB64!, "base64url").toString("utf8")) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.exp).toBe(1_700_000_000 + 12 * 3600);
    expect(claims.sub).toBe("mailto:support@ebrystore.my.id");

    const pubBuf = Buffer.from(pair.publicKey, "base64url");
    const pubKeyObj = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: toBase64Url(pubBuf.subarray(1, 33)),
        y: toBase64Url(pubBuf.subarray(33, 65)),
      },
      format: "jwk",
    });
    const ok = verify(
      "sha256",
      Buffer.from(`${hB64}.${pB64}`, "utf8"),
      { key: pubKeyObj, dsaEncoding: "ieee-p1363" },
      Buffer.from(sB64!, "base64url"),
    );
    expect(ok).toBe(true);
  });

  it("memblokir endpoint SSRF, HTTP, IP mentah, kredensial URL, dan spoof domain", () => {
    for (const valid of [
      "https://fcm.googleapis.com/fcm/send/abc123",
      "https://updates.push.services.mozilla.com/wpush/v2/abc123",
      "https://web.push.apple.com/QAbcd123",
      "https://wns2-sg2p.notify.windows.com/w/?token=xyz",
    ]) {
      expect(isAllowedWebPushEndpoint(valid)).toBe(true);
    }

    for (const blocked of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://127.0.0.1/push",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/push",
      "https://fcm.googleapis.com.evil.com/push",
      "https://evil.com/fcm.googleapis.com",
      "https://user:pass@fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://internal.local/push",
    ]) {
      expect(isAllowedWebPushEndpoint(blocked)).toBe(false);
    }

    // Tolak kunci p256dh/auth yang salah panjang
    expect(
      validateWebPushSubscription({
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: { p256dh: "too-short", auth: "also-short" },
      }),
    ).toBeNull();
  });

  it("mengirim notifikasi & chat ke browser Web Push via dispatcher realtime dan otomatis revoke HTTP 410", async () => {
    const pair = generateVapidKeyPair();
    const webPushCfg = { ...pair, subject: "mailto:support@ebrystore.my.id" };
    const { sub: activeSub, uaEcdh, authSecret } = makeSimulatedBrowserSubscription(
      "https://web.push.apple.com/QActiveSub123",
    );
    const { sub: expiredSub } = makeSimulatedBrowserSubscription(
      "https://updates.push.services.mozilla.com/wpush/v2/expired-sub",
    );

    const activeToken = encodeWebPushToken(activeSub);
    const expiredToken = encodeWebPushToken(expiredSub);
    expect(isWebPushToken(activeToken)).toBe(true);
    expect(decodeWebPushToken(activeToken)?.endpoint).toBe(activeSub.endpoint);

    const revokedIds: string[] = [];
    let capturedBody: Buffer | null = null;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === activeSub.endpoint) {
          capturedBody = Buffer.from(init?.body as Uint8Array);
          return new Response(null, { status: 201, headers: { location: "https://web.push.apple.com/msg/1" } });
        }
        return new Response("Gone", { status: 410 });
      });

    const fakeAdmin = {
      from: (table: string) => {
        if (table === "user_push_tokens") {
          return {
            select: () => ({
              in: () => ({
                is: async () => ({
                  data: [
                    {
                      id: "web-active-1",
                      user_id: "user-1",
                      token: activeToken,
                      platform: "web",
                      push_preferences: DEFAULT_PUSH_PREFERENCES,
                    },
                    {
                      id: "web-expired-2",
                      user_id: "user-1",
                      token: expiredToken,
                      platform: "web",
                      push_preferences: DEFAULT_PUSH_PREFERENCES,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: async (_col: string, id: string) => {
                revokedIds.push(id);
                return { error: null };
              },
            }),
          };
        }
        if (table === "push_dispatch_log") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
            insert: async () => ({ error: null }),
          };
        }
        if (table === "product_inquiries") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "22222222-2222-4222-8222-222222222222",
                    user_id: "user-1",
                    store_id: null,
                    subject: "Bantuan Order",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        };
      },
    };

    try {
      const res = await dispatchSingleNotification(
        {
          id: "notif-web-1",
          recipient_id: "user-1",
          type: "order_paid",
          title: "Pembayaran Berhasil",
          message: "Pesanan #EBRY-77 telah lunas.",
          related_type: "order",
          related_id: "ord_77",
        },
        { admin: fakeAdmin, cfg: null, webPushCfg },
      );

      expect(res.configured).toBe(true);
      expect(res.sent).toBe(1);
      expect(res.failed).toBe(1);
      expect(revokedIds).toEqual(["web-expired-2"]);
      expect(capturedBody).not.toBeNull();

      const decrypted = JSON.parse(
        decryptAes128GcmPayload(capturedBody!, uaEcdh, authSecret),
      ) as { title: string; body: string; url: string };
      expect(decrypted.title).toBe("Pembayaran Berhasil");
      expect(decrypted.url).toBe("/dashboard/pesanan/ord_77");

      const chatRes = await dispatchChatMessagePush(
        {
          id: "msg-web-1",
          inquiry_id: "22222222-2222-4222-8222-222222222222",
          sender_id: "admin-1",
          sender_role: "admin",
          body: "Halo kak, produk sudah aktif ya!",
        },
        { admin: fakeAdmin, cfg: null, webPushCfg },
      );
      expect(chatRes.sent).toBe(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("memetakan target URL notifikasi dengan aman dan menolak endpoint jahat pada sendWebPushNotification", async () => {
    expect(resolveWebPushTargetUrl({ kind: "chat", threadId: "abc-123" })).toBe(
      "/dashboard/chat/abc-123",
    );
    expect(resolveWebPushTargetUrl({ relatedType: "order", relatedId: "ord-99" })).toBe(
      "/dashboard/pesanan/ord-99",
    );
    expect(resolveWebPushTargetUrl({ relatedType: "order", relatedId: "../evil" })).toBe(
      "/dashboard/pesanan",
    );
    expect(resolveWebPushTargetUrl({ type: "topup_success" })).toBe("/dashboard/saldo");

    const pair = generateVapidKeyPair();
    const { sub } = makeSimulatedBrowserSubscription("http://127.0.0.1:3000/admin");
    const blocked = await sendWebPushNotification(
      { ...pair, subject: "mailto:support@ebrystore.my.id" },
      sub,
      { title: "Test", body: "Test", url: "/dashboard" },
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.invalidToken).toBe(true);
      expect(blocked.error).toBe("BLOCKED_ENDPOINT");
    }
  });

  it("menyertakan aset PWA valid, Service Worker aman same-origin, dan link manifest di root", () => {
    expect(existsSync("public/icons/icon-192.png")).toBe(true);
    expect(existsSync("public/icons/icon-512.png")).toBe(true);
    expect(existsSync("public/icons/apple-touch-icon.png")).toBe(true);

    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as {
      id: string;
      start_url: string;
      display: string;
      icons: Array<{ sizes: string; src: string }>;
    };
    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));

    const swSrc = readFileSync("public/sw.js", "utf8");
    expect(swSrc).toContain("resolveSafeSameOriginUrl");
    expect(swSrc).toContain("self.Origin.from");
    expect(swSrc).toContain('addEventListener("push"');
    expect(swSrc).toContain('addEventListener("notificationclick"');

    const rootSrc = readFileSync("src/routes/__root.tsx", "utf8");
    expect(rootSrc).toContain('rel: "manifest"');
    expect(rootSrc).toContain('href: "/manifest.webmanifest"');
    expect(rootSrc).toContain('href: "/icons/apple-touch-icon.png"');
  });
});
