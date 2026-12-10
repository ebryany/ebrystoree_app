import { createFileRoute } from "@tanstack/react-router";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Webhook resmi Digiflazz (`POST /api/public/suppliers/webhook/digiflazz`).
 *
 * Kontrak keamanan fail-closed:
 * 1. Tolak `413` bila ukuran body > 64 KiB sebelum parsing JSON.
 * 2. Tolak `503` bila `webhook_secret_enc` belum dikonfigurasi di Dashboard Admin.
 * 3. Verifikasi header `X-Hub-Signature: sha1=<HMAC_SHA1_HEX>` terhadap raw body bytes
 *    memakai `crypto.timingSafeEqual`; tolak `401` + catat `security_events` bila tidak sah.
 * 4. Deduplikasi & terapkan pembaruan status (Sandbox runs maupun Job produksi) secara atomik.
 */
export const Route = createFileRoute("/api/public/suppliers/webhook/digiflazz")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > 64 * 1024) {
          return json({ ok: false, error: "payload too large" }, 413);
        }

        const rawBuf = Buffer.from(await request.arrayBuffer());
        if (rawBuf.byteLength > 64 * 1024) {
          return json({ ok: false, error: "payload too large" }, 413);
        }

        const signatureHeader = request.headers.get("x-hub-signature");
        const eventHeader = request.headers.get("x-digiflazz-event");

        const { processDigiflazzWebhook } = await import("@/lib/digiflazz-runtime.server");
        const result = await processDigiflazzWebhook({
          rawBody: rawBuf,
          signatureHeader,
          eventHeader,
        });

        if (result.httpStatus === 401) {
          const { recordSecurityEvent } = await import("@/lib/security-event.server");
          await recordSecurityEvent({
            eventType: "invalid_webhook_signature",
            severity: "HIGH",
            category: "security_violation",
            endpoint: "/api/public/suppliers/webhook/digiflazz",
            httpMethod: "POST",
            statusCode: 401,
            reasonCode: "DIGIFLAZZ_INVALID_SIGNATURE",
            sourceSystem: "webhook",
            ipAddress: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip"),
            userAgent: request.headers.get("user-agent"),
            metadata: {
              reason: result.reason,
              eventHeader: eventHeader ?? null,
            },
          });
        }

        return json(result.body, result.httpStatus);
      },
    },
  },
});
