import { createFileRoute } from "@tanstack/react-router";

import { getCachedSocSettings } from "@/lib/live-security-telemetry.server";

/**
 * Endpoint RFC 9116 Vulnerability Disclosure Policy (`/.well-known/security.txt`).
 * Konten dapat dikelola secara aman dari `/as/see/securityserv/rules`.
 */
export function buildSecurityTxtDocument(settings: {
  security_txt_contact: string;
  security_txt_expires_at: string;
  security_txt_preferred_languages: string;
  security_txt_canonical: string;
  security_txt_policy_url: string;
}): string {
  const expiresIso = Number.isFinite(Date.parse(settings.security_txt_expires_at))
    ? new Date(settings.security_txt_expires_at).toISOString()
    : new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();

  return [
    "# Ebrystore Vulnerability Disclosure Policy (RFC 9116)",
    "# Pelaporan kerentanan keamanan secara bertanggung jawab (Safe Harbor).",
    "# Mohon jangan melakukan DDoS, destructive testing, atau akses data pengguna lain.",
    `Contact: ${settings.security_txt_contact}`,
    `Expires: ${expiresIso}`,
    `Preferred-Languages: ${settings.security_txt_preferred_languages}`,
    `Canonical: ${settings.security_txt_canonical}`,
    `Policy: ${settings.security_txt_policy_url}`,
    "",
  ].join("\n");
}

export const Route = createFileRoute("/.well-known/security.txt")({
  server: {
    handlers: {
      GET: async () => {
        const settings = getCachedSocSettings();
        const body = buildSecurityTxtDocument(settings);
        return new Response(body, {
          status: 200,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
