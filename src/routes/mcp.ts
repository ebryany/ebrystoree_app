/**
 * Route MCP (dimiliki secara manual — banner auto-gen dihapus agar plugin Vite tidak menimpa).
 *
 * Keamanan (`SEC-018`):
 * - Fail-closed secara default di level aplikasi: mengembalikan 404 kecuali `ENABLE_MCP_ENDPOINT === "true"`
 *   disetel secara eksplisit (lapisan tambahan di atas blokir Nginx VPS `/etc/nginx/snippets/ebrystore-block-mcp.conf`).
 * - Menonaktifkan `trustForwardedHost: false` agar metadata OAuth tidak dapat diracuni lewat `X-Forwarded-Host`.
 */

import { createFileRoute } from "@tanstack/react-router";
import { createTanStackMcpHandler } from "@lovable.dev/mcp-js/stacks/tanstack";

import mcp from "../lib/mcp/index";

const mcpHandler = createTanStackMcpHandler(mcp, {
  resourcePath: "/mcp",
  metadataPath: "/.well-known/oauth-protected-resource",
  trustForwardedHost: false,
});

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      ANY: async (ctx) => {
        if (process.env.ENABLE_MCP_ENDPOINT !== "true") {
          return new Response("Not Found", {
            status: 404,
            headers: { "cache-control": "no-store" },
          });
        }
        return mcpHandler(ctx);
      },
    },
  },
});
