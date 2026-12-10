import { Hono } from "hono";
import type { ApiAppEnv } from "../middleware/auth.js";
import { ok } from "../lib/response.js";
import { getHotCacheStats } from "../lib/hot-cache.js";
import { getMobileSentryStatus } from "../lib/observability.js";

export function healthRoutes() {
  const app = new Hono<ApiAppEnv>();

  app.get("/", (c) => {
    const mem = process.memoryUsage();
    return ok(c, {
      service: "ebrystore-mobile-api",
      status: "ok",
      uptimeSec: Math.round(process.uptime()),
      rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      cache: getHotCacheStats(),
      sentry: getMobileSentryStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}
