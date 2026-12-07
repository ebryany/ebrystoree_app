import { Hono } from "hono";
import type { ApiAppEnv } from "../middleware/auth.js";
import { ok } from "../lib/response.js";

export function healthRoutes() {
  const app = new Hono<ApiAppEnv>();

  app.get("/", (c) =>
    ok(c, {
      service: "ebrystore-mobile-api",
      status: "ok",
      timestamp: new Date().toISOString(),
    }),
  );

  return app;
}
