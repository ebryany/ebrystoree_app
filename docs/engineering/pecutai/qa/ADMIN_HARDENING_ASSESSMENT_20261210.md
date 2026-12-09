# EBRYSTORE - Penilaian Kualitas & Kesiapan Hardening Dashboard Admin (2026-12-10)

**Tanggal Evaluasi:** 2026-12-10
**Cakupan Perubahan:** Hardening menyeluruh Dashboard Admin lintas Batch A (Payout, Keuangan, Reports, Payments, Orders, Refunds, Settings Transaksi), Batch B (Jasa Seller + Takedown, Layanan, Produk, File/Stok, Seller, Reseller, Supplier), Batch C (6 perbaikan bug fungsional + redesain anti-slop `/admin/pengerjaan`), Batch D (Pengguna, Izin, Website Settings, Security SOC, Jobs, PO Custom, Tasks, Artikel, Notifikasi, Testimoni, AI Image, WhatsApp Gateway, Shell Nav), 4 residual baseline-edge, serta migrasi SQL hardening DB/RLS/RPC (`20261209180000_admin_dashboard_hardening_and_fixes.sql`).
**Status Rilis saat Dinilai:** VERIFIED LOKAL (belum diterapkan ke database produksi, belum di-commit/push ke GitHub, belum di-deploy ke VPS `43.156.83.235`).
**Referensi Dokumen Terkait:**
- Daftar Kontrak Terproteksi: [HARDENED_BASELINE_ADMIN_20261210.md](../HARDENED_BASELINE_ADMIN_20261210.md)
- Baseline E2E Terdahulu (Tidak Tersentuh/0 Regresi): [HARDENED_BASELINE_20261207.md](../HARDENED_BASELINE_20261207.md) & [E2E_ASSESSMENT_20261207.md](E2E_ASSESSMENT_20261207.md) (`8.9 / 10`, LIVE)
- Register Konteks Proyek: [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md)
- Aturan Guardrail Agen: `.agents/rules/protected-admin-hardening-baseline.md` & `AGENTS.md`

---

## Overall Rating: **8.9 / 10** *(Local Production-Ready / Pre-Release Verified; proyeksi **9.2 / 10** setelah migrasi DB produksi + deploy VPS + smoke check live)*

| Dimensi | Skor | Kekuatan Terverifikasi | Celah / Alasan Belum 10/10 |
| :--- | :---: | :--- | :--- |
| **1. Hardening Database, RLS & RPC Admin (SQL)** | **8.8 / 10** | Migrasi baru 2.502 baris (`20261209180000_admin_dashboard_hardening_and_fixes.sql`) tanpa mengubah migrasi lama; memperketat lifecycle payout (`request_withdrawal`, `review_withdrawal`, `record_withdrawal_transfer`, `complete_withdrawal`, `admin_cancel_approved_withdrawal`, `resolve_withdrawal_reconciliation`, `cancel_own_withdrawal`), `credit_seller_earnings`, `process_refund`, serta `admin_transaction_report_summary` (non-`anon`); mengamankan `resolve_service_complaint` (komplain aktif, dual-control, cap partial refund, bebas double-add `v_pause_interval` dengan menghormati trigger `trg_mso_lifecycle_timestamps`); memperketat `REVOKE`/`GRANT` kolom sensitif & RLS `(SELECT auth.uid())`, takedown jasa `suspend`, audit & cron RPC. Kontrak SQL lulus `admin-dashboard-hardening-20261209.test.ts` (15/15) dan `withdrawal-sql-contract.test.ts` (29/29). | Belum dijalankan pada database Supabase produksi (`wcxaheqnnsbhifpgiedk`) dan belum diperiksa ulang dengan Supabase Security Advisor pasca-migrasi live. |
| **2. Batch A: Payout, Keuangan, Reports & Transaksi** | **9.0 / 10** | Status payout `transferred` sinkron penuh dari DB hingga badge sidebar (`admin-sidebar-badges.test.ts` 7/7); `CopyInlineButton` aksesibel (`copy-button` Modern Web Guidance); pratinjau PDF `<iframe>` ber-`title` (`accessibility`); label transaksi konsisten (`transaction-labels.ts`, `tx-ui.tsx`, `status.tsx`); `order-monitoring.tsx` (4/4), `withdrawal-panel.tsx`, pemetaan error UI aman, serta sinkronisasi tautan notifikasi dan Web Push (`notification-meta.tsx`, `web-push-client.server.ts`). Seluruh suite rekber/escrow/withdrawal lulus 100%. | Alur klik manual 2 akun staf (Finance A -> Finance B) pada browser live untuk transisi `transferred` dan pratinjau PDF belum dijalankan pasca-deploy. |
| **3. Batch B: Jasa Seller, Layanan, Produk, Reseller & Supplier** | **9.1 / 10** | Menambah takedown jasa tayang (`suspend`) + tab ke-3 "Jasa tayang" dengan `AlertDialog` aman; memperkaya detail komplain jasa (toko, alasan, delivery terakhir, tautan order); validasi integer ketat `/^\d+$/` (menutup bug desimal 10x partial refund); penjagaan `0 rows affected`, stabilitas `slug` pada UPDATE, lock `.eq("service_id", data.serviceId)` pada paket/addon, `clearCatalogCaches`, pemulihan import `Button` di `product-files-dialog.tsx`, parsing margin float-safe di `settings.supplier.tsx`, `getPublicWebsiteHref`, penghapusan ikon `Sparkles`, dan 100% mempertahankan guard baseline (`before?.store_id != null`, anti-wipe `description`). | Belum diverifikasi klik visual langsung di browser live untuk efek takedown jasa tayang ke katalog publik & notifikasi seller. |
| **4. Batch C: `/admin/pengerjaan` (6 Bug Fix + Redesain Anti-Slop)** | **9.1 / 10** | Seluruh 6 bug fungsional diperbaiki tuntas: hitung revisi `requested` akurat, pemuatan `order_status_histories` nyata + flag `isMine`, `requirementsNote`/`estimatedDays` serta review lingkup akademik 3 arah (`approved`/`needs_clarification`/`rejected`) di antrean penugasan, banner read-only untuk operator non-pemilik tugas, dan 1 `<h1>` per halaman. Redesain anti-slop menghapus `bg-hero-gradient`, `blur-2xl`, dan seluruh em-dash; menggantinya dengan `AdminPageHeader`, `StatStrip`, pencarian cepat, label revisi Bahasa Indonesia, dan tombol coba ulang nyata. Lulus penuh `admin-redesign-cockpit.test.ts` (5/5). | Verifikasi visual responsif lintas viewport (mobile/desktop) pada halaman live `/admin/pengerjaan` belum dijalankan pasca-deploy VPS. |
| **5. Batch D: Pengguna, Izin, Website, SOC, Jobs, PO, Tasks, Artikel, Notifikasi, AI & WA** | **9.0 / 10** | `canAccessAdminNavItem` (AND/OR permission) konsisten di sidebar & command palette (termasuk gating Studio Promosi `promo.*`); fail-closed `getSecurityOverview`; exact count alert SOC & 4x exact count statistik WhatsApp; write `supabaseAdmin` ber-allowlist per seksi pada `website-settings.functions.ts`; status `quote_rejected` + batal staf PO ber-`AlertDialog`; gating aksi & tautan entitas pada `tasks.$id.tsx`; preservasi penulis & penanganan konflik `23505` pada artikel; audit log AI image; validasi 11 template WA; pembersihan tuntas kelas warna non-palet di `settings.whatsapp.tsx` (menutup temuan evaluasi 2026-12-07 sehingga `admin-redesign-cockpit.test.ts` kini 5/5 hijau); `AlertDialogCancel autoFocus` di 8 titik konfirmasi destruktif. | Pengujian klik live terhadap integrasi eksternal (logout sesi OpenWA Gateway, broadcast notifikasi, resolusi alert SOC) belum dijalankan di produksi. |
| **6. Kualitas Verifikasi, Keamanan & Isolasi Scope** | **8.5 / 10** | `tsc --noEmit` 0 error seluruh proyek; ESLint `--quiet` 0 error pada seluruh 73 file `src/` terdampak; 37 suite Vitest domain/keamanan/baseline (`391/391` tes lulus), termasuk suite regresi baru (`15/15`), Protected Hardened Baseline `2026-12-07` (`14/14`), dan `admin-redesign-cockpit.test.ts` (`5/5`); Nitro `node-server` build (`exit code 0`) + Push Worker build (`805.11 kB`, `exit code 0`); 13 file `mobile-app/` dan `src/lib/mobile-commerce.server.ts` tidak disentuh; 0 temuan secret pada diff `src/`. | Belum ada bukti rilis produksi (migrasi Supabase live, commit/push GitHub, deploy VPS, smoke HTTP) karena menunggu persetujuan pemilik; 5 suite Vitest lama di luar cakupan perubahan ini masih memiliki drift pra-eksis. |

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

## Rekomendasi Peningkatan Menuju 9.5+ / 10

1. **Eksekusi Rilis Produksi Terkendali (Setelah Disetujui Pemilik)**: terapkan migrasi `20261209180000_admin_dashboard_hardening_and_fixes.sql` ke Supabase produksi lalu jalankan Supabase Security Advisor, commit & push khusus berkas hardening admin + dokumentasi baseline ke `origin/main`, dan deploy Nitro `.output` + `firebase-push-worker.mjs` ke VPS `43.156.83.235`.
2. **Uji Klik Browser Live**: verifikasi visual responsif `/admin/pengerjaan`, alur takedown jasa tayang, maker-checker payout `transferred` lintas 2 akun staf, dan pratinjau PDF di produksi.
3. **Pembersihan 5 Suite Vitest Pra-Eksis di Luar Scope**: selesaikan drift pada 5 suite lama di luar pekerjaan ini pada sesi terpisah agar seluruh test suite global 100% hijau.
