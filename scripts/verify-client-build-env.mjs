const required = [
  ["VITE_SUPABASE_URL", "SUPABASE_URL"],
  ["VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY"],
];

const missing = required
  .filter(([viteName, fallbackName]) => {
    const viteValue = process.env[viteName]?.trim();
    const fallbackValue = process.env[fallbackName]?.trim();
    return !viteValue && !fallbackValue;
  })
  .map(([viteName]) => viteName);

const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
if (supabaseUrl && !/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(supabaseUrl)) {
  console.error("[build] VITE_SUPABASE_URL must be an HTTPS URL.");
  process.exit(1);
}

if (missing.length > 0) {
  console.error(`[build] Missing required client environment variable(s): ${missing.join(", ")}`);
  console.error("[build] Refusing to emit a browser bundle that cannot initialize Supabase.");
  process.exit(1);
}

console.log("[build] Supabase client environment is configured.");
