/**
 * Builds the isolated BullMQ Job Worker (`dist/job-worker/bullmq-worker.mjs`) using Vite's
 * built-in Rolldown bundler. Native/runtime Node packages (`sharp`, `bullmq`, `ioredis`,
 * `nodemailer`, `dotenv`) stay external and resolve from the production server's `node_modules`.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";

const outDir = resolve(process.cwd(), "dist/job-worker");
mkdirSync(outDir, { recursive: true });

await build({
  configFile: false,
  publicDir: false,
  logLevel: "info",
  resolve: {
    alias: {
      "@": resolve(process.cwd(), "src"),
    },
  },
  ssr: {
    noExternal: true,
    external: ["sharp"],
    target: "node",
  },
  build: {
    ssr: resolve(process.cwd(), "src/services/job-worker/worker.ts"),
    outDir,
    emptyOutDir: true,
    target: "node22",
    minify: false,
    rollupOptions: {
      external: ["sharp"],
      output: {
        entryFileNames: "bullmq-worker.mjs",
        format: "esm",
        codeSplitting: false,
      },
    },
  },
});

console.log(`Built isolated BullMQ job worker: ${resolve(outDir, "bullmq-worker.mjs")}`);
