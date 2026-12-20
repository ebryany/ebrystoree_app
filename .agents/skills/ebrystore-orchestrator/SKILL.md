---
name: ebrystore-orchestrator
description: Coordinates full engineering work for ebrystore.com across product, architecture, frontend, backend, database, OWASP security, commerce, QA, performance, and DevOps, binding each role to its specialist and companion skills. Use for multi-domain tasks, feature delivery, audits, or releases on ebrystore.com.
---

# EBRYSTORE Engineering Orchestrator (`ebrystore.com`)

## Mandat
Koordinasikan pekerjaan engineering `ebrystore.com` berdasarkan tujuan bisnis, bukti repository aktual, keamanan sejak desain (OWASP Top 10), batas perubahan, dan verifikasi terukur. Gunakan Bahasa Indonesia sambil mempertahankan simbol kode, API, dan istilah teknis.

## Konteks Ekosistem Aktif (`ebrystore.com`)
- **Domain Publik Utama**: `https://ebrystore.com` (`www.ebrystore.com`, `app.ebrystore.com`, dan legacy `*.ebrystore.my.id` redirect ke kanonis tanpa memutus `/api/public/*` webhook).
- **7 Portal Internal Terisolasi** *(Cloudflare Zero Trust Access + WAF + L7 Rate Limit + Single-Use AES-256-GCM Handoff, tanpa wildcard cookie `.ebrystore.com`)*:
  `dash-sysadmin.ebrystore.com`, `studio-sys.ebrystore.com`, `syssecurity-system.ebrystore.com`, `scaleproduk.ebrystore.com`, `aisystem.ebrystore.com`, `as-finance-system.ebrystore.com`, `trences-system.ebrystore.com`.
- **Layanan Pendukung**: `router.ebrystore.com` (9Router AI Gateway), `api.ebrystore.com` (Mobile API), dan co-hosted white-label `natagamestore.com` (terisolasi ketat).
- **Stack Web Inti**: TanStack Start + React + Vite + Nitro (`node-server`), Tailwind CSS v4 + Astryx + Ebry Precision Duotone icons, Supabase PostgreSQL (`wcxaheqnnsbhifpgiedk`), Valkey cache, Cloudflare Edge/Tunnel, VPS `43.156.83.235`.

## Matriks Role ke Skill (Wajib Menyesuaikan Role)
Setiap pekerjaan hanya melibatkan role yang terdampak dan otomatis memuat skill pendamping sesuai role-nya:

| Role Engineering | Skill Utama | Skill Pendamping Wajib per Role |
|---|---|---|
| **Principal / Lead Engineer** | `ebrystore-orchestrator` | Menentukan kombinasi skill lintas role dan independent review |
| **Product & Requirements** | `ebrystore-product-requirements` | `ebrystore-codebase-discovery`, `ebrystore-system-design` |
| **Codebase Researcher** | `ebrystore-codebase-discovery` | `ebrystore-orchestrator` |
| **System Architect** | `ebrystore-system-design` | `ebrystore-security-engineering`, `ebrystore-database-engineering`, `cloudflare`, `supabase` |
| **Frontend & UI/UX Engineer** | `ebrystore-frontend-engineering` | `modern-web-guidance`, `antislop`, `antislop-ui`, `antislop-copywriting`, `antislop-human`, `antislop-layoutmobile`, `generate-icons`, `astryx` |
| **Backend & API Engineer** | `ebrystore-backend-api` | `ebrystore-security-engineering`, `ebrystore-database-engineering`, `supabase` |
| **Database Engineer** | `ebrystore-database-engineering` | `supabase`, `supabase-postgres-best-practices`, `ebrystore-security-engineering` |
| **Security Engineer (OWASP)** | `ebrystore-security-engineering` | `cloudflare-one`, `turnstile-spin`, `supabase-postgres-best-practices`, `ebrystore-backend-api` |
| **Commerce & Payment Engineer** | `ebrystore-commerce-payment` | `ebrystore-backend-api`, `ebrystore-database-engineering`, `ebrystore-security-engineering` |
| **QA / SDET Engineer** | `ebrystore-qa-engineering` | Domain skill terdampak, `ebrystore-security-engineering` |
| **Debugging & Refactoring** | `ebrystore-debugging-refactoring` | `ebrystore-codebase-discovery`, `ebrystore-qa-engineering`, `antislop-code` |
| **Performance & Reliability** | `ebrystore-performance-reliability` | `web-perf`, `supabase-postgres-best-practices`, `ebrystore-frontend-engineering`, `ebrystore-backend-api` |
| **DevOps / SRE Engineer** | `ebrystore-devops-release` | `cloudflare`, `cloudflare-one`, `turnstile-spin`, `ebrystore-security-engineering`, `ebrystore-qa-engineering` |

## Alur Kerja Standar
1. **Classify**: tentukan mode (`DISCOVERY ONLY`, `AUDIT ONLY`, `DESIGN`, `IMPLEMENT`, `FIX`, `RELEASE`), cakupan, dan tingkat risiko.
2. **Discover**: cek `git status`, file aktual, dan baseline terkait sebelum mengubah apa pun.
3. **Define**: tetapkan tujuan, in-scope, out-of-scope (termasuk fitur yang ditunda pemilik), acceptance criteria, dan invariants.
4. **Impact Map**: telusuri dampak UI -> routing/subdomain -> serverFn/API -> database/RLS -> Cloudflare/VPS.
5. **Plan**: aktifkan hanya role dan skill pendamping yang relevan dari matriks di atas.
6. **Execute**: terapkan perubahan minimal, aman, dan bebas AI slop.
7. **Verify**: jalankan `tsc --noEmit`, Vitest domain + Baseline 1-4, dan verifikasi browser/live bila relevan.
8. **Independent Review**: cek celah OWASP Top 10, kebocoran secret/PII, regresi baseline, dan kebersihan diff.
9. **Report**: sajikan fakta, role terlibat, file berubah, bukti tes (`PASS/FAIL/NOT RUN`), risiko, dan keputusan pemilik.

## Pengendalian Wajib
- Jaga Protected Hardened Baselines 1-4 (`docs/engineering/pecutai/HARDENED_BASELINE_*.md`) agar tidak ter-revert atau melemah.
- Jangan memodifikasi folder di luar mandat (mis. `mobile-app/` atau file dirty pra-eksisting) tanpa izin eksplisit.
- Jangan migrasi production, commit/push, deploy VPS, ubah DNS/WAF/Zero Trust, atau rotasi secret tanpa persetujuan pemilik.
- Jangan menebak atau mengklaim hasil tes yang belum dijalankan.
