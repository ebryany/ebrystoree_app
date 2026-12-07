import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { ApiAppEnv } from "./middleware/auth.js";
import type { SupabaseFactory } from "./lib/supabase.js";
import { fail } from "./lib/response.js";
import { healthRoutes } from "./routes/health.js";
import { meRoutes } from "./routes/me.js";
import { catalogRoutes } from "./routes/catalog.js";
import { orderRoutes } from "./routes/orders.js";
import { chatRoutes } from "./routes/chats.js";
import { terasRoutes } from "./routes/teras.js";
import { sellerRoutes } from "./routes/seller.js";
import { notificationRoutes } from "./routes/notifications.js";
import { paymentRoutes } from "./routes/payments.js";

export function createApp(deps: {
  supabaseFactory: SupabaseFactory;
  allowedOrigins?: string[];
}) {
  const app = new Hono<ApiAppEnv>();

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: deps.allowedOrigins ?? ["https://app.ebrystore.my.id"],
      allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );

  app.use("*", async (c, next) => {
    c.set("supabaseFactory", deps.supabaseFactory);
    await next();
  });

  const routes = app
    .route("/health", healthRoutes())
    .route("/v1/me", meRoutes())
    .route("/v1/catalog", catalogRoutes())
    .route("/v1/orders", orderRoutes())
    .route("/v1/chats", chatRoutes())
    .route("/v1/teras", terasRoutes())
    .route("/v1/seller", sellerRoutes())
    .route("/v1/notifications", notificationRoutes())
    .route("/v1/payments", paymentRoutes());

  app.notFound((c) => fail(c, "NOT_FOUND", "Endpoint tidak ditemukan.", 404));
  app.onError((err, c) => {
    console.error("[ebrystore-mobile-api] unhandled error:", err instanceof Error ? err.message : err);
    return fail(c, "INTERNAL_ERROR", "Terjadi kesalahan di server. Coba lagi sebentar.", 500);
  });

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
