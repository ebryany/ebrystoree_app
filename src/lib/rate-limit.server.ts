/**
 * Rate limiting server-side (FASE 0 #3).
 *
 * Memakai RPC check_rate_limit() yang atomik di database — bukan penghitung
 * in-memory yang hilang saat server restart atau tidak akurat di banyak instance.
 *
 * Pakai:
 *   const rl = await enforceRateLimit(userId, "inquiry.create", 10, 60);
 *   if (rl) return rl; // { ok:false, error: "..." } — minta klien menunggu
 */

const DEFAULT_POLICIES = {
  "inquiry.create": { limit: 10, windowSeconds: 60 },
  "inquiry.message": { limit: 20, windowSeconds: 60 },
  "chat.action": { limit: 45, windowSeconds: 60 },
  "chat.sign": { limit: 30, windowSeconds: 60 },
  "push.token": { limit: 10, windowSeconds: 300 },
  "push.web_test": { limit: 3, windowSeconds: 60 },
  "admin.broadcast": { limit: 5, windowSeconds: 300 },
  "social.toggle": { limit: 30, windowSeconds: 60 },
  "social.note": { limit: 12, windowSeconds: 300 },
  "social.story_create": { limit: 10, windowSeconds: 300 },
  "social.story_upload": { limit: 15, windowSeconds: 300 },
  "social.story_view": { limit: 60, windowSeconds: 60 },
  "social.story_react": { limit: 30, windowSeconds: 60 },
  "social.story_reply": { limit: 15, windowSeconds: 60 },
  "social.tip": { limit: 8, windowSeconds: 300 },
  "social.hype": { limit: 15, windowSeconds: 300 },
  "social.starter_pack": { limit: 10, windowSeconds: 300 },
  "social.reel_view": { limit: 1, windowSeconds: 600 },
  "social.reel_view_ip": { limit: 60, windowSeconds: 60 },
  "social.public_read": { limit: 90, windowSeconds: 60 },
  "social.media_proxy": { limit: 120, windowSeconds: 60 },
  "social.profile_update": { limit: 10, windowSeconds: 300 },
  "social.post": { limit: 15, windowSeconds: 60 },
  "social.upload": { limit: 20, windowSeconds: 300 },
  "social.report": { limit: 10, windowSeconds: 3600 },
  "social.verify_request": { limit: 3, windowSeconds: 3600 },
  "password.change": { limit: 5, windowSeconds: 900 },
  "admin.social.decision": { limit: 90, windowSeconds: 300 },
  "review.guest": { limit: 3, windowSeconds: 3600 },
  "review.service.guest": { limit: 3, windowSeconds: 3600 },
  "platform.rating.public": { limit: 5, windowSeconds: 3600 },
  "po.create": { limit: 5, windowSeconds: 300 },
  "po.message": { limit: 20, windowSeconds: 60 },
  "order.create": { limit: 20, windowSeconds: 60 },
  "payment.proof": { limit: 10, windowSeconds: 300 },
  "refund.request": { limit: 5, windowSeconds: 3600 },
  "qris.create": { limit: 10, windowSeconds: 300 },
  "qris.check": { limit: 20, windowSeconds: 60 },
  "topup.create": { limit: 5, windowSeconds: 600 },
  "seller.apply": { limit: 3, windowSeconds: 3600 },
  "seller.product": { limit: 30, windowSeconds: 300 },
  "seller.payout": { limit: 5, windowSeconds: 300 },
  "admin.seller.decision": { limit: 60, windowSeconds: 300 },
  "admin.payout.decision": { limit: 60, windowSeconds: 300 },
  "admin.payment.decision": { limit: 60, windowSeconds: 300 },
  "admin.login.ip": { limit: 10, windowSeconds: 900 },
  "admin.login.account": { limit: 5, windowSeconds: 900 },
  "user.login": { limit: 20, windowSeconds: 900 },
  "user.signup.ip": { limit: 8, windowSeconds: 600 },
  "mcp.upload": { limit: 15, windowSeconds: 300 },
  "mcp.mutation": { limit: 60, windowSeconds: 60 },
  "mcp.notify": { limit: 10, windowSeconds: 300 },
  "catalog.public": { limit: 120, windowSeconds: 60 },
  "email.test": { limit: 5, windowSeconds: 300 },
  "sennpayy.test": { limit: 10, windowSeconds: 300 },
  "digitalpedia.test": { limit: 8, windowSeconds: 300 },
  "shopeepay_qris.test": { limit: 10, windowSeconds: 300 },
  "shopeepay_qris.rotate": { limit: 6, windowSeconds: 300 },
  "seo.audit": { limit: 3, windowSeconds: 300 },
  "security.route_report": { limit: 20, windowSeconds: 60 },
  "promo.ai.generate": { limit: 30, windowSeconds: 3600 },
  "promo.video.render": { limit: 15, windowSeconds: 3600 },
  "promo.publish": { limit: 20, windowSeconds: 3600 },
  "promo.oauth.connect": { limit: 10, windowSeconds: 3600 },
  "promo.stock.import": { limit: 30, windowSeconds: 3600 },
  "promo.comment.reply": { limit: 40, windowSeconds: 3600 },
  "promo.outreach.send": { limit: 25, windowSeconds: 3600 },
  "promo.outreach.sync": { limit: 20, windowSeconds: 600 },
  "wa.test": { limit: 10, windowSeconds: 300 },
  "wa.admin.session": { limit: 20, windowSeconds: 300 },
  "wa.resend": { limit: 20, windowSeconds: 300 },
  "admin.ai.test": { limit: 10, windowSeconds: 300 },
  "admin.ai.image_generate": { limit: 40, windowSeconds: 3600 },
  "admin.ai.config_write": { limit: 20, windowSeconds: 300 },
  "admin.ai.list_missing": { limit: 30, windowSeconds: 300 },
  "admin.ai.knowledge_sync": { limit: 10, windowSeconds: 300 },
  "ai.guest.ip": { limit: 5, windowSeconds: 600 },
  "ai.buyer.turn": { limit: 15, windowSeconds: 300 },
  "ai.seller.turn": { limit: 25, windowSeconds: 300 },
  "ai.admin.turn": { limit: 40, windowSeconds: 300 },
  "ai.session.create": { limit: 10, windowSeconds: 3600 },
  "ai.proposal.create": { limit: 20, windowSeconds: 3600 },
  "admin.testimonial.write": { limit: 60, windowSeconds: 300 },
  "admin.testimonial.upload": { limit: 25, windowSeconds: 300 },
  "admin.runtime.cache_flush": { limit: 15, windowSeconds: 300 },
  "admin.runtime.queue_retry": { limit: 15, windowSeconds: 300 },
  "admin.terasppob.config_write": { limit: 20, windowSeconds: 300 },
  "admin.mobile_release.write": { limit: 15, windowSeconds: 300 },
  "i18n.translate": { limit: 35, windowSeconds: 60 },
} as const;

export type RateLimitBucket = keyof typeof DEFAULT_POLICIES;

/**
 * Bucket yang menyentuh uang atau stok. Untuk bucket ini, kegagalan limiter
 * TIDAK boleh meloloskan request: kalau pemeriksaan tidak bisa dilakukan,
 * lebih aman menolak daripada membiarkan operasi finansial tanpa batas.
 */
const FAIL_CLOSED_BUCKETS = new Set<RateLimitBucket>([
  "order.create",
  "payment.proof",
  "refund.request",
  "qris.create",
  "topup.create",
  "shopeepay_qris.test",
  "shopeepay_qris.rotate",
  "po.create",
  "seller.payout",
  "admin.payout.decision",
  "admin.payment.decision",
  "admin.login.ip",
  "admin.login.account",
  "user.signup.ip",
  "password.change",
  "admin.broadcast",
  "mcp.upload",
  "promo.ai.generate",
  "promo.video.render",
  "promo.publish",
  "promo.oauth.connect",
  "promo.stock.import",
  "promo.comment.reply",
  "promo.outreach.send",
  "promo.outreach.sync",
  "wa.test",
  "wa.admin.session",
  "wa.resend",
  "admin.ai.test",
  "admin.ai.image_generate",
  "admin.ai.config_write",
  "admin.ai.list_missing",
  "admin.ai.knowledge_sync",
  "ai.guest.ip",
  "ai.buyer.turn",
  "ai.seller.turn",
  "ai.admin.turn",
  "ai.session.create",
  "ai.proposal.create",
  "admin.testimonial.upload",
  "push.web_test",
  "social.tip",
  "social.hype",
  "social.post",
  "social.upload",
  "social.story_create",
  "social.story_upload",
  "social.story_react",
  "social.story_reply",
  "social.report",
  "social.profile_update",
  "social.verify_request",
  "admin.social.decision",
  "platform.rating.public",
  "i18n.translate",
]);

export function getFailClosedRateLimitBuckets(): RateLimitBucket[] {
  return Array.from(FAIL_CLOSED_BUCKETS);
}

export type RateLimitResult = {
  ok: false;
  error: string;
  reason: "limited" | "unavailable";
} | null;

/**
 * Mengembalikan null bila diizinkan, atau objek error siap-pakai bila dibatasi.
 *
 * Kegagalan infrastruktur (RPC error/timeout):
 * - bucket finansial → fail-closed (`reason: "unavailable"`), request ditolak
 *   dengan pesan sementara, bukan 429 palsu.
 * - bucket non-finansial → fail-open, agar gangguan database tidak mematikan
 *   fitur yang tidak menyentuh uang.
 */
export async function enforceRateLimit(
  subject: string,
  bucket: RateLimitBucket,
): Promise<RateLimitResult> {
  const policy = DEFAULT_POLICIES[bucket];
  const failClosed = FAIL_CLOSED_BUCKETS.has(bucket);
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
      _bucket: bucket,
      _subject: subject,
      _limit: policy.limit,
      _window_seconds: policy.windowSeconds,
    });
    if (error) {
      console.error("[rate-limit] RPC gagal:", error.message);
      return failClosed
        ? {
            ok: false,
            reason: "unavailable",
            error:
              "Layanan sedang sibuk dan permintaan Anda belum diproses. Coba lagi beberapa saat lagi.",
          }
        : null;
    }
    const allowed = Boolean((data as { allowed?: boolean } | null)?.allowed);
    if (allowed) return null;

    try {
      const { recordSecurityEvent } = await import("./security-event.server");
      await recordSecurityEvent({
        eventType: "rate_limit_exceeded",
        severity: failClosed ? "HIGH" : "MEDIUM",
        category: "suspicious_activity",
        actorUserId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subject)
          ? subject
          : null,
        endpoint: `rateLimit:${bucket}`,
        actionName: bucket,
        statusCode: 429,
        reasonCode: "RATE_LIMIT_EXCEEDED",
        sourceSystem: "server_fn",
        metadata: { bucket, limit: policy.limit, windowSeconds: policy.windowSeconds },
      });
    } catch {
      /* fail-safe */
    }

    const minutes = Math.ceil(policy.windowSeconds / 60);
    return {
      ok: false,
      reason: "limited",
      error: `Terlalu banyak permintaan. Coba lagi dalam ${minutes} menit.`,
    };
  } catch (e) {
    console.error("[rate-limit] error tak terduga:", e instanceof Error ? e.message : e);
    return failClosed
      ? {
          ok: false,
          reason: "unavailable",
          error:
            "Layanan sedang sibuk dan permintaan Anda belum diproses. Coba lagi beberapa saat lagi.",
        }
      : null;
  }
}
