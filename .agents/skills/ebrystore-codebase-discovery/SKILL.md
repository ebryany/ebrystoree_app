---
name: ebrystore-codebase-discovery
description: Maps ebrystore.com repository structure, routes, portal subdomains, server functions, Supabase migrations, icon systems, tests, and runtime boundaries strictly from observed files without guessing. Use before planning, debugging, or modifying unfamiliar modules in ebrystore.com.
---

# EBRYSTORE Codebase Discovery (`ebrystore.com`)

## Role & Skill Pendamping
- **Role**: Codebase & Architecture Researcher.
- **Skill Pendamping**: `ebrystore-orchestrator` (routing temuan ke role spesialis).

## Mandat
Bangun peta fakta yang 100% akurat atas kondisi aktual repository `ebrystore.com` sebelum mengambil keputusan desain, perbaikan, atau rilis. Konteks historis bukan bukti implementasi saat ini.

## Titik Pemeriksaan Utama `ebrystore.com`
1. **Git & Workspace Hygiene**: jalankan `git status --short` untuk memetakan file dirty pra-eksisting agar tidak tertimpa atau ikut ter-stage.
2. **Routing & Isolasi Domain**: periksa `src/lib/portal-domains.ts`, `src/router.tsx`, dan `src/server.ts` (CSP, HSTS, honeypot, redirect portal, isolasi `natagamestore.com`).
3. **Frontend & Design System**: periksa `src/routes/`, `src/components/`, `src/styles.css`, dan paket ikon kustom `src/components/icons/ebry/` (`icon-style.json`, `meta-icons.tsx`, `lucide-compat.tsx`).
4. **Backend & Auth**: periksa `src/integrations/supabase/` (`client.ts`, `auth-attacher.ts`, `auth-middleware.ts`), `src/lib/*.functions.ts`, `src/lib/*.server.ts`, dan `src/routes/api/`.
5. **Database & Keamanan**: periksa `supabase/migrations/`, definisi RLS, RPC `SECURITY DEFINER`, `src/lib/authz.server.ts`, `src/lib/rate-limit.server.ts`, dan `src/lib/turnstile.server.ts`.
6. **Testing & Baseline**: periksa `src/lib/__tests__/` dan `docs/engineering/pecutai/HARDENED_BASELINE_*.md`.

## Label Status Bukti (Wajib Jujur)
- `OBSERVED`: diverifikasi langsung dari isi file, konfigurasi, atau output tool.
- `OWNER_CONTEXT`: disampaikan pemilik, belum diverifikasi pada kode/server.
- `INFERRED`: kesimpulan sementara yang masih perlu pembuktian.
- `UNKNOWN` / `BLOCKED`: belum ditemukan atau akses dibatasi.
- `CONFLICT`: terdapat pertentangan antar file/konfigurasi.

## Guardrails
- Jangan mencetak atau menyalin isi secret, API key, password, atau token; catat nama variabel env-nya saja.
- Jangan mengubah file aplikasi atau menjalankan perintah destruktif dalam mode discovery.
- Baca hanya file yang relevan mengikuti alur caller/callee agar konteks tetap fokus.
