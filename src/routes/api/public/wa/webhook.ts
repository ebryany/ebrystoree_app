/**
 * Webhook penerima event OpenWA (`message.received`, `message.sent`, `session.restriction`).
 *
 * Keamanan (Fail-Closed):
 * - Wajib menyetel `OPENWA_WEBHOOK_SECRET` di env server. Bila kosong -> HTTP 503.
 * - Memverifikasi `X-OpenWA-Signature: sha256=<HMAC-SHA256(rawBody, secret)>`
 *   dengan `timingSafeEqual`. Bila tidak valid -> HTTP 401.
 * - Membatasi ukuran payload maksimum 256 KB.
 */
import { createFileRoute } from "@tanstack/react-router";
import { verifyOpenWaWebhookSignature } from "@/lib/openwa.server";
import {
  handleOpenWaWebhookEvent,
  type OpenWaIncomingWebhookPayload,
} from "@/lib/wa-commerce-agent.server";

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

export const Route = createFileRoute("/api/public/wa/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = (process.env.OPENWA_WEBHOOK_SECRET ?? "").trim();
        if (!secret) {
          return new Response(JSON.stringify({ ok: false, error: "Webhook belum dikonfigurasi." }), {
            status: 503,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }

        const rawBody = await request.text();
        if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
          return new Response(JSON.stringify({ ok: false, error: "Payload terlalu besar." }), {
            status: 413,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }

        const sigHeader = request.headers.get("x-openwa-signature");
        if (!verifyOpenWaWebhookSignature(rawBody, sigHeader, secret)) {
          return new Response(JSON.stringify({ ok: false, error: "Signature tidak valid." }), {
            status: 401,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }

        let payload: OpenWaIncomingWebhookPayload;
        try {
          payload = JSON.parse(rawBody) as OpenWaIncomingWebhookPayload;
        } catch {
          return new Response(JSON.stringify({ ok: false, error: "JSON tidak valid." }), {
            status: 400,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }

        const res = await handleOpenWaWebhookEvent({
          eventHeader: request.headers.get("x-openwa-event"),
          idempotencyHeader: request.headers.get("x-openwa-idempotency-key"),
          payload,
        });

        return new Response(JSON.stringify({ ok: true, action: res.action }), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      },
    },
  },
});
