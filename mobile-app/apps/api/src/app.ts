import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { AppRuntimeConfigDTO } from "@ebrystore/shared";
import type { ApiAppEnv } from "./middleware/auth.js";
import { idempotencyGuard } from "./middleware/idempotency.js";
import type { SupabaseFactory } from "./lib/supabase.js";
import { fail, ok } from "./lib/response.js";
import { captureMobileException } from "./lib/observability.js";
import {
  emitMobileSecurityEvent,
  extractClientIp,
  generateMobileRequestId,
  isIpBlockedInSoc,
  isMobileHoneypotPath,
} from "./lib/soc-telemetry.js";
import { loadMobileSocialFlags } from "./lib/social-governance.js";
import { loadMobileAiRuntimeConfig } from "./lib/ai-runtime.js";
import { PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID } from "./lib/google-oidc.js";
import { isOtpEmailConfigured, isOtpWhatsAppConfigured } from "./lib/otp-delivery.js";
import { authRoutes, type AuthRouteDeps } from "./routes/auth.js";
import { healthRoutes } from "./routes/health.js";
import { meRoutes } from "./routes/me.js";
import { catalogRoutes } from "./routes/catalog.js";
import { orderRoutes } from "./routes/orders.js";
import { chatRoutes } from "./routes/chats.js";
import { terasRoutes } from "./routes/teras.js";
import { storyRoutes } from "./routes/stories.js";
import { sellerRoutes } from "./routes/seller.js";
import { notificationRoutes } from "./routes/notifications.js";
import { paymentRoutes } from "./routes/payments.js";
import { ppobRoutes } from "./routes/ppob.js";
import { serviceOfferRoutes } from "./routes/service-offers.js";

const LATEST_APP_VERSION = "1.5.0";
const MIN_APP_VERSION = "1.0.0";
const APK_DOWNLOAD_URL = "https://app.ebrystore.my.id/downloads/TerasSosial-v1.5.0-arm64.apk";

export function createApp(deps: {
  supabaseFactory: SupabaseFactory;
  allowedOrigins?: string[];
  authDeps?: AuthRouteDeps;
}) {
  const app = new Hono<ApiAppEnv>();

  app.use("*", secureHeaders());
  app.use("*", compress());
  app.use(
    "/v1/*",
    bodyLimit({
      maxSize: 7 * 1024 * 1024, // 7 MB maks (cukup untuk unggahan base64 <= 5.2 MB, blokir memory DoS)
      onError: (c) => fail(c, "PAYLOAD_TOO_LARGE", "Ukuran permintaan melebihi batas maksimal.", 413),
    }),
  );
  app.use(
    "*",
    cors({
      origin: deps.allowedOrigins ?? ["https://app.ebrystore.my.id"],
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "X-App-Version",
        "X-Request-Id",
      ],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );

  // Request-ID, latency telemetry, SOC IP Blocklist & Honeypot front-door guard
  app.use("*", async (c, next) => {
    const startMs = Date.now();
    const requestId =
      c.req.header("x-request-id")?.trim().slice(0, 80) || generateMobileRequestId();
    c.set("requestId", requestId);
    c.set("supabaseFactory", deps.supabaseFactory);
    c.header("X-Request-Id", requestId);

    const admin = deps.supabaseFactory.admin();
    const pathname = c.req.path;

    // 1. SOC IP Blocklist enforcement (sinkron 15s dengan `/as/see/securityserv/rules`)
    if (pathname !== "/health") {
      const ip = extractClientIp(c);
      if (ip && (await isIpBlockedInSoc(admin, ip))) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "soc_ip_blocked",
          severity: "HIGH",
          category: "access_denial",
          reasonCode: "SOC_IP_BLOCKED_MOBILE",
          actionName: "mobile.ip_block",
          statusCode: 403,
        });
        return fail(c, "FORBIDDEN", "Akses ditolak.", 403);
      }

      // 2. Honeypot scanner trap di origin API mobile
      if (isMobileHoneypotPath(pathname)) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "honeypot_scanner_hit",
          severity: "HIGH",
          category: "suspicious_activity",
          reasonCode: "MOBILE_HONEYPOT_PROBE",
          actionName: "mobile.honeypot",
          statusCode: 404,
        });
        return fail(c, "NOT_FOUND", "Endpoint tidak ditemukan.", 404);
      }
    }

    await next();

    const durationMs = Date.now() - startMs;
    c.header("X-Response-Time-Ms", String(durationMs));
    if (durationMs >= 600 || c.res.status >= 500) {
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: "ebrystore-mobile-api",
          level: c.res.status >= 500 ? "error" : "warn",
          requestId,
          method: c.req.method,
          path: pathname,
          status: c.res.status,
          durationMs,
        }),
      );
    }
  });

  // Idempotency guard untuk seluruh mutasi POST yang membawa header `Idempotency-Key`
  app.use("/v1/*", idempotencyGuard());

  // Runtime config endpoint sinkron dengan Social Studio kill-switches, AI Control Plane, auth channels, & versi APK
  app.get("/v1/app/config", async (c) => {
    const admin = c.get("supabaseFactory").admin();
    const [socialFlags, emailOtp, aiRuntime] = await Promise.all([
      loadMobileSocialFlags(admin),
      isOtpEmailConfigured(admin),
      loadMobileAiRuntimeConfig(admin),
    ]);
    c.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    const cfg: AppRuntimeConfigDTO = {
      latestVersion: aiRuntime.releaseConfig.latestVersion || LATEST_APP_VERSION,
      minVersion: aiRuntime.releaseConfig.minVersion || MIN_APP_VERSION,
      apkDownloadUrl: aiRuntime.releaseConfig.apkDownloadUrl || APK_DOWNLOAD_URL,
      googleWebClientId: PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID,
      authChannels: {
        googleNative: true,
        emailOtp,
        whatsappOtp: isOtpWhatsAppConfigured(),
      },
      socialFlags,
      aiFlags: aiRuntime.aiFlags,
    };
    return ok(c, cfg);
  });

  const routes = app
    .route("/health", healthRoutes())
    .route("/v1/auth", authRoutes(deps.authDeps))
    .route("/v1/me", meRoutes())
    .route("/v1/catalog", catalogRoutes())
    .route("/v1/orders", orderRoutes())
    .route("/v1/chats", chatRoutes())
    .route("/v1/teras", terasRoutes())
    .route("/v1/stories", storyRoutes())
    .route("/v1/seller", sellerRoutes())
    .route("/v1/notifications", notificationRoutes())
    .route("/v1/payments", paymentRoutes())
    .route("/v1/ppob", ppobRoutes())
    .route("/v1/service-offers", serviceOfferRoutes());

  app.notFound((c) => fail(c, "NOT_FOUND", "Endpoint tidak ditemukan.", 404));
  app.onError((err, c) => {
    const requestId = c.get("requestId") ?? "unknown";
    captureMobileException(err, {
      requestId,
      path: c.req.path,
      method: c.req.method,
    });
    return fail(c, "INTERNAL_ERROR", "Terjadi kesalahan di server. Coba lagi sebentar.", 500);
  });

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
