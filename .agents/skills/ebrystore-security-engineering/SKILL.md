---
name: ebrystore-security-engineering
description: Enforces OWASP Top 10 (2025/2026) application and edge security for ebrystore.com including subdomain isolation, zero-trust handoffs, Cloudflare WAF/Access/Turnstile, RLS hardening, anti-SSRF/XSS/IDOR, and media sanitization. Use for threat modeling, security reviews, and vulnerability remediation on ebrystore.com.
---

# EBRYSTORE Security Engineering — OWASP Top 10 (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: Application & Infrastructure Security Engineer.
- **Skill Pendamping Wajib**:
  - `cloudflare-one` (Zero Trust Access OTP & origin isolation)
  - `turnstile-spin` (verifikasi bot fail-closed sisi server & allowlist hostname)
  - `supabase-postgres-best-practices` + `ebrystore-database-engineering` (RLS, `FORCE RLS`, `REVOKE`, `search_path = ''`)
  - `ebrystore-backend-api` (otorisasi, rate limit, input hardening)

## Mandat
Terapkan **Security by Design** berbasis **OWASP Top 10 (2025/2026)** pada setiap fitur baru, perbaikan bug, refactor, API, SQL, maupun konfigurasi edge `ebrystore.com` (bukan sekadar cek fungsional).

## Kontrol Keamanan Wajib `ebrystore.com`
1. **A01 Broken Access Control & Isolasi Portal**:
   - Seluruh 7 portal internal (`dash-sysadmin`, `studio-sys`, `syssecurity-system`, `scaleproduk`, `aisystem`, `as-finance-system`, `trences-system` `.ebrystore.com`) wajib terisolasi ketat oleh `PORTAL_HOSTS`, `isTrustedPortalHandoffUrl()`, RBAC/MFA AAL2, dan Cloudflare Zero Trust Access (`ebry.cloudflareaccess.com`).
   - Dilarang memakai wildcard cookie `.ebrystore.com`. Sesi lintas subdomain hanya melalui token sekali pakai terenkripsi AES-256-GCM ber-TTL singkat dan terikat `ua_hash` serta scope ketat.
   - Uji IDOR/BOLA (Customer A vs B, Seller A vs B, unauthenticated, privilege escalation `see` -> `admin`).
2. **A02/A04 Cryptographic & Fail-Closed Guards**:
   - Bandingkan token cron/webhook/PIN memakai `timingSafeEqual` / SHA-256.
   - Pemeriksaan Turnstile (`turnstile.server.ts`), MFA, webhook signature, rate limit sensitif, dan `/mcp` wajib **fail-closed** (tolak saat secret kosong, error jaringan, atau `null`).
   - Binding domain anti-phishing Web3 (SIWS/SIWE) wajib terkunci ke `trences-system.ebrystore.com`.
3. **A03/A05 Injection, XSS, SSRF & Media Safety**:
   - Zod `.strict()` di seluruh server boundary; sanitasi filter PostgREST dan formula CSV (`=`, `+`, `-`, `@`).
   - Validasi setiap URL eksternal dinamis memakai `safeExternalHref()` + `rel="noopener noreferrer"`, serta validasi target redirect memakai `safeTargetPathForPortal()` / `safeUserNextPath()`.
   - Blokir SSRF (IP privat RFC1918, loopback, link-local `169.254.169.254`, CGNAT, IPv6 ULA/mapped v4, DNS rebinding).
   - Validasi unggahan media via magic-byte, batas ukuran ketat, regex UUID/path, dan hapus metadata EXIF/GPS dengan Sharp.
   - Jangan gunakan hotlink eksternal untuk ikon/aset UI; self-host WebP lokal di `public/images/`.
4. **Edge, Header & Privasi**:
   - Pertahankan header perimeter `src/server.ts` (CSP ketat tanpa `lovable.app` di produksi, HSTS `max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Cache-Control: private, no-store` pada SSR HTML, `X-Robots-Tag: noindex, nofollow, noarchive` pada portal privat).
   - Pertahankan Nginx `if ($ebry_cf_or_local = 0) { return 444; }` agar origin IP VPS tidak bisa di-bypass langsung.
   - Dilarang mencetak, meng-commit, atau mengekspos secret/PII/rekening pribadi ke log, diff, atau bundle browser.

## Validasi & Guardrails
Setiap temuan wajib menyertakan bukti path/simbol, precondition, dampak, mitigasi, dan negative security test (`CONFIRMED`, `SUSPECTED`, `NOT VERIFIED`, `BLOCKED`). Dilarang brute-force, DoS, atau uji destruktif di production.
