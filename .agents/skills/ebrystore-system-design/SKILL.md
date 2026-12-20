---
name: ebrystore-system-design
description: Architects ebrystore.com domain boundaries, multi-subdomain isolation, TanStack Router URL rewrites, zero-trust auth handoffs, data flows, API contracts, and ADRs from verified repository evidence. Use for system architecture, new subdomains, cross-portal flows, or structural refactors.
---

# EBRYSTORE System Design & Architecture (`ebrystore.com`)

## Role & Skill Pendamping
- **Role**: System Architect.
- **Skill Pendamping Wajib**:
  - `ebrystore-codebase-discovery` (verifikasi AS-IS)
  - `ebrystore-security-engineering` (trust boundaries & OWASP Top 10)
  - `ebrystore-database-engineering` + `supabase` (kepemilikan data & transaksi)
  - `cloudflare` (topologi DNS, Tunnel, WAF, Zero Trust Access, Edge Cache)

## Mandat
Rancang arsitektur `ebrystore.com` yang modular, aman, kompatibel mundur, dan bebas over-engineering. Pisahkan tegas bagian **AS-IS** (terbukti), **TO-BE** (rancangan), dan **DECISION NEEDED** (butuh persetujuan pemilik).

## Invariant Arsitektur `ebrystore.com`
1. **Topologi Subdomain Terisolasi**:
   - Publik utama: `ebrystore.com` (`www`/`app`/`*.ebrystore.my.id` redirect browser ke kanonis; `/api/public/*` tetap aktif lintas domain demi kontinuitas webhook).
   - 7 portal internal terisolasi (`PORTAL_HOSTS` di `src/lib/portal-domains.ts`): `dash-sysadmin`, `studio-sys`, `syssecurity-system`, `scaleproduk`, `aisystem`, `as-finance-system`, `trences-system` `.ebrystore.com`.
   - Layanan terpisah: `router.ebrystore.com` (9Router), `api.ebrystore.com` (Mobile API), dan `natagamestore.com` (co-hosted white-label terisolasi).
2. **Isolasi Sesi Tanpa Wildcard Cookie**:
   - Supabase client menyimpan sesi user di `localStorage` per-origin (`src/integrations/supabase/client.ts`).
   - Dilarang menerbitkan cookie wildcard `.ebrystore.com` karena membocorkan sesi ke portal sensitif (admin, finance, Web3).
   - Transisi sesi lintas subdomain wajib memakai **Single-Use AES-256-GCM Handoff Token** (`portal-handoff.server.ts`: SHA-256 hash, TTL 30 detik, `ua_hash` binding, scope ketat yang mustahil eskalasi ke portal admin).
3. **URL Rewriting & State Lintas Subdomain**:
   - Subdomain dengan path bersih tanpa prefix internal (pola `rewriteNataInput`/`rewriteNataOutput` di `src/router.tsx`) harus memetakan input/output secara deterministik dan tetap melewati `/api/` & `/_serverFn`.
   - Data yang perlu diakses lintas subdomain (mis. keranjang belanja antara `ebrystore.com` dan subdomain user) wajib disimpan di PostgreSQL ber-RLS, bukan hanya `localStorage`.
4. **Modular Monolith First**:
   - Pertahankan TanStack Start + Nitro + Supabase + Valkey sebelum mengusulkan layanan terpisah atau multi-server, kecuali ada metrik bottleneck nyata.

## Output Wajib
Scope & asumsi, AS-IS berbasis path nyata, TO-BE + diagram alur/sequence bila membantu, kontrak API/DB, trust boundaries, ADR (context, options, decision, trade-offs, risks), rencana rollout/rollback, dan keputusan terbuka. Jangan menulis kode aplikasi dalam mode DESIGN tanpa mandat eksekusi.
