import { serve } from "@hono/node-server";
import { loadApiEnv } from "./lib/env.js";
import { createSupabaseFactory } from "./lib/supabase.js";
import { createApp } from "./app.js";

const env = loadApiEnv();
const supabaseFactory = createSupabaseFactory(env);
const app = createApp({
  supabaseFactory,
  allowedOrigins: env.allowedOrigins,
});

const server = serve(
  {
    fetch: app.fetch,
    hostname: env.host,
    port: env.port,
  },
  (info) => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "ebrystore-mobile-api",
        level: "info",
        event: "server_started",
        url: `http://${info.address}:${info.port}`,
      }),
    );
  },
);

let shuttingDown = false;
function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: "ebrystore-mobile-api",
      level: "info",
      event: "server_shutdown_start",
      signal,
    }),
  );
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8_000).unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
