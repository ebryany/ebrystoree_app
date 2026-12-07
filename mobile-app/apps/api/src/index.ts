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

serve(
  {
    fetch: app.fetch,
    hostname: env.host,
    port: env.port,
  },
  (info) => {
    console.log(`[ebrystore-mobile-api] listening on http://${info.address}:${info.port}`);
  },
);
