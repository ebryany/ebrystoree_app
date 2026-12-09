# EBRYSTORE - Penilaian Kualitas & Kesiapan Hardening Dashboard Admin (2026-12-10)

**Tanggal Evaluasi:** 2026-12-10
**Cakupan Perubahan:** Hardening menyeluruh Dashboard Admin lintas Batch A (Payout, Keuangan, Reports, Payments, Orders, Refunds, Settings Transaksi), Batch B (Jasa Seller + Takedown, Layanan, Produk, File/Stok, Seller, Reseller, Supplier), Batch C (6 perbaikan bug fungsional + redesain anti-slop `/admin/pengerjaan`), Batch D (Pengguna, Izin, Website Settings, Security SOC, Jobs, PO Custom, Tasks, Artikel, Notifikasi, Testimoni, AI Image, WhatsApp Gateway, Shell Nav), 4 residual baseline-edge, serta migrasi SQL hardening DB/RLS/RPC (`20261209180000_admin_dashboard_hardening_and_fixes.sql`).
**Status Rilis:** VERIFIED & LIVE DI PRODUKSI
**Referensi Rilis:**
- GitHub `main`: commit `1f7aea7` (`fix(admin): harden admin dashboard batches A-D, SQL RPC/RLS, and redesign /admin/pengerjaan`).
- VPS Produksi (`43.156.83.235`): rilis `ebrystore-20261210-01` (`ebrystore`, `ebrystore-worker2`, dan bundle `ebrystore-push-worker` 805.113 byte aktif & `SUBSCRIBED`).
- Supabase Produksi (`wcxaheqnnsbhifpgiedk`): migrasi `20261209180000` (`admin_dashboard_hardening_and_fixes`) terpasang & tercatat di `supabase_migrations.schema_migrations`; Supabase Security Advisor 0 `ERROR` dan 0 `WARN` baru.
**Referensi Dokumen Terkait:**
- Daftar Kontrak Terproteksi: [HARDENED_BASELINE_ADMIN_20261210.md](../HARDENED_BASELINE_ADMIN_20261210.md)
- Baseline E2E Terdahulu (Tidak Tersentuh/0 Regresi): [HARDENED_BASELINE_20261207.md](../HARDENED_BASELINE_20261207.md) & [E2E_ASSESSMENT_20261207.md](E2E_ASSESSMENT_20261207.md) (`8.9 / 10`, LIVE)
- Register Konteks Proyek: [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md)
- Aturan Guardrail Agen: `.agents/rules/protected-admin-hardening-baseline.md` & `AGENTS.md`

---

## Overall Rating: **9.2 / 10** *(Production-Hardened, Terverifikasi Live; naik dari `8.9 / 10` pra-rilis setelah migrasi DB produksi, Security Advisor bersih, push `1f7aea7`, deploy `ebrystore-20261210-01`, dan smoke check live lulus)*

| Dimensi | Skor | Kekuatan Terverifikasi | Celah / Alasan Belum 10/10 |
| :--- | :---: | :--- | :--- |
| **1. Hardening Database, RLS & RPC Admin (SQL)** | **9.4 / 10** | Migrasi baru 2.502 baris (`20261209180000_admin_dashboard_hardening_and_fixes.sql`) diterapkan sukses & tercatat di `schema_migrations` produksi (`wcxaheqnnsbhifpgiedk`) tanpa mengubah migrasi lama; lifecycle payout (`request_withdrawal`, `review_withdrawal`, `record_withdrawal_transfer`, `complete_withdrawal`, `admin_cancel_approved_withdrawal`, `resolve_withdrawal_reconciliation`, `cancel_own_withdrawal`), `credit_seller_earnings`, `process_refund`, serta `admin_transaction_report_summary` (`anon_can_exec = false`, `auth_can_exec = true`) terverifikasi live; `leaked_wd_cols = 0`, `leaked_bank_cols = 0`, `stale_penarikan_notifs = 0`, `perm_tasks_update = 1` (`role_grants = 4`), `baseline1_balance_ok = true`; Supabase Security Advisor 0 `ERROR` dan 0 `WARN` baru; lulus kontrak SQL (`15/15` & `29/29`). | Belum dijalankan skenario transaksi uji sintetis multi-akun penuh langsung pada database staging/live untuk seluruh cabang `resolve_service_complaint` dan `resolve_withdrawal_reconciliation`. |
| **2. Batch A: Payout, Keuangan, Reports & Transaksi** | **9.0 / 10** | Status payout `transferred` sinkron penuh dari DB hingga badge sidebar (`admin-sidebar-badges.test.ts` 7/7); `CopyInlineButton` aksesibel (`copy-button` Modern Web Guidance); pratinjau PDF `<iframe>` ber-`title` (`accessibility`); label transaksi konsisten (`transaction-labels.ts`, `tx-ui.tsx`, `status.tsx`); `order-monitoring.tsx` (4/4), `withdrawal-panel.tsx`, pemetaan error UI aman, serta sinkronisasi tautan notifikasi dan Web Push (`notification-meta.tsx`, `web-push-client.server.ts`). Seluruh suite rekber/escrow/withdrawal lulus 100%. | Alur klik manual 2 akun staf (Finance A -> Finance B) pada browser live untuk transisi `transferred` dan pratinjau PDF belum dijalankan pasca-deploy. |
| **3. Batch B: Jasa Seller, Layanan, Produk, Reseller & Supplier** | **9.1 / 10** | Menambah takedown jasa tayang (`suspend`) + tab ke-3 "Jasa tayang" dengan `AlertDialog` aman; memperkaya detail komplain jasa (toko, alasan, delivery terakhir, tautan order); validasi integer ketat `/^\d+$/` (menutup bug desimal 10x partial refund); penjagaan `0 rows affected`, stabilitas `slug` pada UPDATE, lock `.eq("service_id", data.serviceId)` pada paket/addon, `clearCatalogCaches`, pemulihan import `Button` di `product-files-dialog.tsx`, parsing margin float-safe di `settings.supplier.tsx`, `getPublicWebsiteHref`, penghapusan ikon `Sparkles`, dan 100% mempertahankan guard baseline (`before?.store_id != null`, anti-wipe `description`). | Belum diverifikasi klik visual langsung di browser live untuk efek takedown jasa tayang ke katalog publik & notifikasi seller. |
| **4. Batch C: `/admin/pengerjaan` (6 Bug Fix + Redesain Anti-Slop)** | **9.1 / 10** | Seluruh 6 bug fungsional diperbaiki tuntas: hitung revisi `requested` akurat, pemuatan `order_status_histories` nyata + flag `isMine`, `requirementsNote`/`estimatedDays` serta review lingkup akademik 3 arah (`approved`/`needs_clarification`/`rejected`) di antrean penugasan, banner read-only untuk operator non-pemilik tugas, dan 1 `<h1>` per halaman. Redesain anti-slop menghapus `bg-hero-gradient`, `blur-2xl`, dan seluruh em-dash; menggantinya dengan `AdminPageHeader`, `StatStrip`, pencarian cepat, label revisi Bahasa Indonesia, dan tombol coba ulang nyata. Lulus penuh `admin-redesign-cockpit.test.ts` (5/5). | Verifikasi visual responsif lintas viewport (mobile/desktop) pada halaman live `/admin/pengerjaan` belum dijalankan pasca-deploy VPS. |
| **5. Batch D: Pengguna, Izin, Website, SOC, Jobs, PO, Tasks, Artikel, Notifikasi, AI & WA** | **9.0 / 10** | `canAccessAdminNavItem` (AND/OR permission) konsisten di sidebar & command palette (termasuk gating Studio Promosi `promo.*`); fail-closed `getSecurityOverview`; exact count alert SOC & 4x exact count statistik WhatsApp; write `supabaseAdmin` ber-allowlist per seksi pada `website-settings.functions.ts`; status `quote_rejected` + batal staf PO ber-`AlertDialog`; gating aksi & tautan entitas pada `tasks.$id.tsx`; preservasi penulis & penanganan konflik `23505` pada artikel; audit log AI image; validasi 11 template WA; pembersihan tuntas kelas warna non-palet di `settings.whatsapp.tsx` (menutup temuan evaluasi 2026-12-07 sehingga `admin-redesign-cockpit.test.ts` kini 5/5 hijau); `AlertDialogCancel autoFocus` di 8 titik konfirmasi destruktif. | Pengujian klik live terhadap integrasi eksternal (logout sesi OpenWA Gateway, broadcast notifikasi, resolusi alert SOC) belum dijalankan di produksi. |
| **6. Kualitas Verifikasi, Keamanan, Rilis Live & Isolasi Scope** | **9.3 / 10** | `tsc --noEmit` 0 error; ESLint `--quiet` 0 error; 37 suite Vitest domain/keamanan/baseline (`391/391` tes lulus, 0 regresi Baseline 1); Nitro `node-server` + Push Worker build lulus; commit selektif `1f7aea7` di-push ke `origin/main` tanpa menyentuh 13 file `mobile-app/` & `mobile-commerce.server.ts`; rilis VPS atomik `ebrystore-20261210-01` aktif (`ebrystore`, `ebrystore-worker2`, `ebrystore-push-worker` `SUBSCRIBED`, HTTP 200 lokal & publik, HTTP 302 Cloudflare Access pada portal admin); 0 secret di diff. | 5 suite Vitest pra-eksis di luar scope perubahan ini masih memiliki drift lama yang belum dibersihkan; verifikasi klik visual browser live terautentikasi belum dijalankan. |

---

## Bukti Verifikasi Aktual (2026-12-10)

- **TypeScript (`node --max-old-space-size=4096 .\node_modules\typescript\bin\tsc --noEmit --pretty false`)**: `exit code 0` (0 error, durasi 2m58s).
- **ESLint (`npx.cmd eslint ... --quiet` pada seluruh file `src/` terdampak)**: `exit code 0` (0 error).
- **Vitest 37 Suite Domain Admin, Keamanan & Baseline**: **37/37 file, 391/391 tes LULUS**, mencakup:
  - `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts` (`15/15`)
  - `src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts` (`14/14` - Protected Hardened Baseline `2026-12-07`)
  - `src/lib/__tests__/admin-redesign-cockpit.test.ts` (`5/5` - 0 em-dash, 0 `Sparkles`, 0 warna non-palet lintas seluruh direktori admin)
  - `admin-platform-scope.test.ts` (`3/3`), `admin-jasa-redesign.test.ts` (`4/4`), `admin-sidebar-badges.test.ts` (`7/7`), `order-monitoring.test.tsx` (`4/4`), `marketplace-service.test.ts` (`22/22`), `withdrawal-sql-contract.test.ts` (`29/29`), `withdrawal-invariants.test.ts` (`16/16`), `withdrawal-fee.test.ts` (`9/9`), `escrow-invariants.test.ts` (`14/14`), `digital-receipt.test.ts` (`22/22`), `whatsapp-openwa.test.ts` (`9/9`), `reseller-auto-products.test.ts` (`23/23`), `lhie-admin-credentials.test.ts` (`12/12`), `authz.test.ts` (`11/11`), `api-security-monitoring.test.ts` (`13/13`), dan suite domain terkait lainnya.
- **Build Produksi**:
  - `npm run build:push-worker`: `exit code 0` (`dist/push-worker/firebase-push-worker.mjs`, 805.11 kB).
  - `$env:NITRO_PRESET='node-server'; npm run build`: `exit code 0` (`.output/nitro.json`, durasi 2m29s).
- **Kebersihan Diff & Isolasi Scope**:
  - `git status --short`: 73 file `src/` + 1 migrasi SQL baru; 13 file `mobile-app/` dan `src/lib/mobile-commerce.server.ts` tetap tidak tersentuh; 0 file migrasi lama diubah.
  - Scan pola secret/kredensial pada `git diff -- src/`: 0 temuan.

---

- **Database & Layanan Live Produksi (`wcxaheqnnsbhifpgiedk` & VPS `43.156.83.235`)**:
  - Supabase Produksi: migrasi `20261209180000` terpasang & tercatat (`mig_recorded = 1`, `perm_tasks_update = 1`, `role_grants_tasks_update = 4`, `leaked_wd_cols = 0`, `leaked_bank_cols = 0`, `has_report_rpc = 1`, `anon_can_exec = false`, `auth_can_exec = true`, `stale_penarikan_notifs = 0`, `baseline1_balance_ok = true`); Security Advisor 0 `ERROR` & 0 `WARN` baru.
  - GitHub `origin/main`: commit `1f7aea7` (`81 files changed`, 0 file `mobile-app/`).
  - VPS `43.156.83.235`: symlink `/srv/ebrystore/app/.output -> /srv/ebrystore/releases/ebrystore-20261210-01/.output`; `ebrystore` (port 3000) `active` HTTP 200; `ebrystore-worker2` (port 3001) `active` HTTP 200; `ebrystore-push-worker` `active` (`805.113` byte, `fcm_configured`, `web_push_configured`, `SUBSCRIBED`); `https://app.ebrystore.my.id/`, `/bantuan`, `/artikel` HTTP 200; `https://dash-sysadmin.ebrystore.my.id/admin` & `/admin/pengerjaan` HTTP 302 (Cloudflare Access) & origin `Host: dash-sysadmin.ebrystore.my.id` HTTP 200.

---

---

## Addendum Evaluasi: Full Redesain Cockpit Detail Seller (`/admin/seller/$id`) (2026-12-10)

**Status:** VERIFIED & LIVE DI PRODUKSI
**Referensi Rilis:** commit `addf63f` di `origin/main`, rilis VPS `ebrystore-20261210-02` (tanpa migrasi SQL baru), serta aktivasi live `TURNSTILE_SECRET` (fail-closed `siteverify` terverifikasi) & `CLOUDFLARE_API_TOKEN` (scoped minimal zone `ebrystore.my.id`, 6 endpoint Cloudflare Edge HTTP 200) di `/srv/ebrystore/app/.env`.
**Rating Addendum: `9.3 / 10`** *(Production-Ready & Live Verified)*

| Dimensi Addendum | Skor | Kekuatan Terverifikasi | Alasan Belum 10/10 |
| :--- | :---: | :--- | :--- |
| **1. Arsitektur UI/UX & Anti-Slop (`/admin/seller/$id`)** | **9.4 / 10** | Header Komando + Strip Identitas + 5 KPI nyata + 6 tab single-row scrollable deep-link (`?tab=...`), Checklist Kesiapan Toko untuk seller baru di-ACC, pemisahan 5 komponen modular (`src/components/admin/seller-detail/`), 0 em-dash, 0 `Sparkles`, 0 warna non-palet, patuh `modern-web-guidance` (`tabs`, `responsive-table`, `copy-button`, `dialog`). | Belum diambil bukti tangkapan layar/uji klik visual browser terautentikasi di viewport 390px & desktop pada halaman live. |
| **2. Backend Operasional & Security by Design** | **9.5 / 10** | 5 server function baru ber-Zod `.strict()` + RBAC granular (`sellers.view`, `payouts.view`, `audit_logs.view`, `sellers.manage`), `maskBankNumber` selalu menyamarkan rekening, `sendSellerNoticeFromAdmin` rate-limited + `action_url: "/seller"` + `write_audit_log`, 0 regresi Baseline 1 & Baseline 2. | Belum ada skenario E2E pengiriman notifikasi peringatan seller lintas 2 sesi (Admin -> Dashboard Seller). |
| **3. Verifikasi & Rilis Live** | **9.0 / 10** | `tsc --noEmit` 0 error (2m50s), ESLint `--quiet` 0 error, 7 suite Vitest (`53/53` tes lulus termasuk `admin-seller-detail-redesign.test.ts` 5/5, `e2e-marketplace-rekber-notif-admin.test.ts` 14/14, `admin-dashboard-hardening-20261209.test.ts` 15/15, `admin-redesign-cockpit.test.ts` 5/5), Nitro build exit 0, rilis `ebrystore-20261210-02` aktif HTTP 200 (termasuk origin SSR `/admin/seller/1d3661cc-00f9-483d-b1f3-8e98b3547a5b`). | 5 suite Vitest lama di luar scope masih tersisa dari sebelum sesi ini. |

---

## Rekomendasi Peningkatan Menuju 9.5+ / 10

1. **Uji Klik Browser Live Terautentikasi**: verifikasi visual responsif `/admin/pengerjaan`, `/admin/seller/$id` (6 tab & peringatan seller), alur takedown jasa tayang, maker-checker payout `transferred` lintas 2 akun staf, dan pratinjau PDF di produksi.
2. **Pembersihan 5 Suite Vitest Pra-Eksis di Luar Scope**: selesaikan drift pada 5 suite lama di luar pekerjaan ini pada sesi terpisah agar seluruh test suite global 100% hijau.
