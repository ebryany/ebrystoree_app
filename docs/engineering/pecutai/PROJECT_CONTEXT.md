# EBRYSTORE - Project Context Register

**Terakhir diverifikasi:** 2026-12-10 (Baseline 1 LIVE: commit `105aece` / VPS `ebrystore-20261207-08`; Baseline 2 Admin Hardening + Cockpit Detail Seller LIVE: commit `1f7aea7` & `addf63f` / VPS `ebrystore-20261210-02` / migrasi Supabase `20261209180000`).
**Prinsip:** setiap entri berstatus `VERIFIED` didukung bukti repository, output pengujian, atau inspeksi read-only aktual. Jangan menyimpan credential, token, password, atau data pribadi.

## Identitas
- Nama: EBRYSTORE.
- Domain bisnis: marketplace produk digital, jasa marketplace (rekber/escrow), layanan akademik/custom PO, komunitas sosial (Teras), saldo/topup, penarikan dana seller, dan portal administrasi multi-role.
- Register baseline terproteksi:
  - Baseline 1 (2026-12-07, `8.9 / 10`, LIVE): [HARDENED_BASELINE_20261207.md](HARDENED_BASELINE_20261207.md) & [E2E_ASSESSMENT_20261207.md](qa/E2E_ASSESSMENT_20261207.md).
  - Baseline 2 (2026-12-10, `9.2 / 10` + Addendum Detail Seller `9.3 / 10`, LIVE): [HARDENED_BASELINE_ADMIN_20261210.md](HARDENED_BASELINE_ADMIN_20261210.md) & [ADMIN_HARDENING_ASSESSMENT_20261210.md](qa/ADMIN_HARDENING_ASSESSMENT_20261210.md).

## Repository discovery register

| Area | Hasil Aktual | Bukti | Tanggal | Status |
|---|---|---|---|---|
| Root / package manager | Node.js ESM (`"type": "module"`), npm (`package.json`, `package-lock.json`) | `package.json` | 2026-12-07 | VERIFIED |
| Framework / runtime | TanStack Start + React + TypeScript + Vite 8 (Rolldown) + Nitro (`node-server`) + Tailwind CSS v4 | `package.json`, `.output/nitro.json` | 2026-12-07 | VERIFIED |
| Frontend routes | File-based TanStack Router di `src/routes/` (publik, `_authenticated/dashboard`, `_authenticated/seller`, `_authenticated/operator`, 40 rute `_authenticated/admin/`) | `src/routes/` | 2026-12-07 | VERIFIED |
| Backend / API / server functions | TanStack Start `createServerFn` di `src/lib/*.functions.ts`, public/cron/webhook routes di `src/routes/api/public/`, mobile API v1 di `src/lib/mobile-*.server.ts`, MCP tools di `src/lib/mcp/tools/` | `src/lib/`, `src/routes/api/` | 2026-12-07 | VERIFIED |
| Database / migrations | Supabase PostgreSQL (`wcxaheqnnsbhifpgiedk`), migrasi di `supabase/migrations/`, 8 `pg_cron` aktif; migrasi Baseline 1 live `20261207011514`/`20261207011655`/`20261207011825`, AI foundation `20261209120000`, dan Baseline 2 Admin Hardening `20261209180000` (Security Advisor 0 error / 0 warning baru) | `supabase/migrations/20261209180000_admin_dashboard_hardening_and_fixes.sql`, `schema_migrations` live | 2026-12-10 | VERIFIED |
| Authentication / authorization | Supabase Auth + portal cookie isolation (`admin` vs `see` vs publik) + RBAC `assertPermission` + DB `has_permission`/`is_super_admin` + dual-control anti self-approval | `src/lib/admin.functions.ts`, `src/lib/authz*.ts`, live `public.permissions` | 2026-12-07 | VERIFIED |
| Payment / webhooks / rekber | Manual DANA, Saldo/Credit, SumoPod QRIS, SennPayy QRIS, ShopeePay QRIS, DigitalPedia QRIS; reconcile cron & webhook idempoten; escrow digital (`digital_order_receipts`) & jasa (`marketplace_service_orders`), ledger seller (`seller_ledger`), withdrawal dual-control | `src/lib/payments.functions.ts`, `src/routes/api/public/jobs/*`, `src/routes/api/public/payments/*`, migrasi `20261207100000` | 2026-12-07 | VERIFIED |
| Notifications & push worker | In-app `public.notifications` (`action_url`, `metadata`, Realtime, `GRANT UPDATE (read_at)`), Email SMTP (`email-dispatch.server.ts`), OpenWA (`wa-dispatch.server.ts`), Web Push + FCM worker terisolasi (`npm run build:push-worker` -> `/srv/ebrystore/push-worker/firebase-push-worker.mjs`) | `src/components/ebry/notification-meta.tsx`, `src/services/web-push/`, `src/services/firebase-push/`, `scripts/build-push-worker.mjs` | 2026-12-07 | VERIFIED |
| Tests / verification | Vitest (`npx.cmd vitest run`), TypeScript (`npx.cmd tsc --noEmit`), ESLint (`npx.cmd eslint`), Playwright E2E; Baseline 1 (2026-12-07): 21 suite (278 tes) lulus; Baseline 2 Admin Hardening + Detail Seller (2026-12-10): `tsc --noEmit` 0 error, ESLint `--quiet` 0 error, 37 suite domain/keamanan/baseline (391 tes) + `admin-seller-detail-redesign.test.ts` (5/5), Nitro + Push Worker build lulus | Output Vitest/tsc/ESLint/build pada `CHANGELOG.md` & `qa/ADMIN_HARDENING_ASSESSMENT_20261210.md` | 2026-12-10 | VERIFIED |
| Deployment / observability | GitHub `main` (`addf63f`), VPS produksi `43.156.83.235` (SSH `ubuntu` publickey-only), `/srv/ebrystore/releases/ebrystore-20261210-02/.output`; systemd `ebrystore` (port 3000), `ebrystore-worker2` (`PartOf=ebrystore`, port 3001), `ebrystore-push-worker` (`805.113` byte, `fcm_configured` + `web_push_configured` + `SUBSCRIBED`), Cloudflare Turnstile fail-closed (`TURNSTILE_SECRET`) & Cloudflare Edge API (`CLOUDFLARE_API_TOKEN` scoped `ebrystore.my.id`) aktif di `/srv/ebrystore/app/.env`; domain publik `https://app.ebrystore.my.id` & portal admin `https://dash-sysadmin.ebrystore.my.id/admin` | Output SSH/systemd/HTTP/Cloudflare live check 2026-12-10 | 2026-12-10 | VERIFIED |
| Mobile client (Android native) | Repo terpisah `ebrystore-android` (Kotlin/Compose) mengonsumsi `/api/mobile/v1/*`; belum diaudit ulang di sesi 2026-12-07 kecuali endpoint backend `/api/mobile/v1/*` | `ANTIGRAVITY_HANDOFF.md`, `src/lib/mobile-*.server.ts` | 2026-12-07 | OWNER_CONTEXT |

## Catatan Operasional Penting
- `ebrystore-worker2.service` terikat `PartOf=ebrystore.service` sehingga restart `ebrystore` ikut me-restart Worker 2.
- Jika ada perubahan di `src/services/firebase-push/` atau `src/services/web-push/`, wajib jalankan `npm run build:push-worker` dan perbarui `/srv/ebrystore/push-worker/firebase-push-worker.mjs` lalu restart `ebrystore-push-worker.service` (terpisah dari `.output` Nitro).
- VPS produksi hanya menerima autentikasi SSH `publickey` (password SSH ditolak); gunakan kunci SSH resmi (`scp`/`ssh -o BatchMode=yes`).
- `20261104090000_general_service_checkout.sql` (`categories.service_flow`, `create_general_service_order`) tidak terpasang di produksi; jangan mengasumsikan kolom tersebut ada pada migrasi baru.

## Status informasi
`VERIFIED`, `OWNER_CONTEXT`, `INFERRED`, `UNKNOWN`, `CONFLICT`, `BLOCKED`.
