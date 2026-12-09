---
description: Guardrail pelindung baseline Hardening Dashboard Admin Batch A-D, SQL RPC/RLS admin, dan redesain anti-slop /admin/pengerjaan (dinilai 8.9/10 pada 2026-12-10) agar tidak disentuh atau mengalami regresi pada tugas lanjutan.
---

# Protected Admin Dashboard Hardening Baseline Rule (2026-12-10)

Baseline hardening menyeluruh Dashboard Admin (Batch A, Batch B, Batch C `/admin/pengerjaan`, Batch D, 4 residual baseline-edge, serta migrasi `supabase/migrations/20261209180000_admin_dashboard_hardening_and_fixes.sql`) sudah **selesai, dinilai `8.9 / 10`, dan terverifikasi lokal penuh** (0 error TypeScript, 0 error ESLint, 37/37 suite Vitest / 391 tes lulus, build Nitro + Push Worker lulus; menunggu persetujuan pemilik untuk migrasi DB produksi & deploy VPS).

## Aturan Wajib Sebelum Bekerja pada Tugas Lanjutan

1. **Jangan sentuh kode yang sudah dinilai dan dikunci**: sebelum merencanakan atau mengedit file apa pun di `src/routes/_authenticated/admin/`, `src/components/admin/`, `src/components/fulfillment/`, `src/lib/admin*.ts`, `src/lib/fulfillment.functions.ts`, `src/lib/marketplace-service*.ts`, `src/lib/wa-admin.functions.ts`, `src/lib/security.functions.ts`, `src/lib/jobs.functions.ts`, `src/lib/articles.functions.ts`, `src/lib/website-settings*.ts`, atau `supabase/migrations/20261209180000_admin_dashboard_hardening_and_fixes.sql`, baca dulu `docs/engineering/pecutai/HARDENED_BASELINE_ADMIN_20261210.md` dan `docs/engineering/pecutai/qa/ADMIN_HARDENING_ASSESSMENT_20261210.md`.
2. **Dilarang refactor/timpa tanpa izin eksplisit pemilik**: karena cakupan ini sudah diaudit, diperbaiki, dan dinilai (`8.9 / 10`), jangan menyentuh, me-refactor ulang, mengembalikan (revert), atau melemahkan perilaku/keamanannya kecuali pemilik secara eksplisit memerintahkannya.
3. **Pertahankan invariant kritis jika memang wajib bersinggungan**:
   - **SQL (`20261209180000_admin_dashboard_hardening_and_fixes.sql`)**: jaga lock anti double-payout, akun/toko aktif, dual-control `resolve_service_complaint` tanpa double-add `v_pause_interval` (serahkan ke trigger `trg_mso_lifecycle_timestamps`), `REVOKE`/`GRANT` kolom sensitif, dan RLS `(SELECT auth.uid())`.
   - **Batch A (Payout & Transaksi)**: status `transferred`, `CopyInlineButton` tanpa disable + `role="status"` di luar `<button>`, `<iframe>` PDF ber-`title`, dan validasi tautan notifikasi/Web Push.
   - **Batch B (Jasa, Produk, Reseller & Supplier)**: takedown jasa (`suspend`) + tab ke-3 "Jasa tayang", regex integer ketat `/^\d+$/` untuk partial refund, `0 rows affected`, stabilitas `slug` UPDATE, lock `.eq("service_id", data.serviceId)`, parser margin float-safe, serta guard baseline `before?.store_id != null` dan `description`.
   - **Batch C (`/admin/pengerjaan`)**: hitung revisi `requested`, `order_status_histories` nyata + `isMine` read-only banner, review lingkup akademik 3 arah, 1 `<h1>`, bebas `bg-hero-gradient`/`blur-2xl`/em-dash.
   - **Batch D (Operasional, Security, WA & Nav)**: `canAccessAdminNavItem` (AND/OR), fail-closed `getSecurityOverview`, exact count alert & WA, allowlist `website-settings`, `quote_rejected` PO, gating `tasks.$id`, konflik `23505` & preservasi penulis artikel, 0 kelas off-palette di `settings.whatsapp.tsx`, 0 `Sparkles`, dan `AlertDialogCancel autoFocus` pada konfirmasi destruktif.
4. **Regression gate wajib**: jika tugas baru dengan izin pemilik menyentuh salah satu file di atas, wajib jalankan `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts`, `src/lib/__tests__/admin-redesign-cockpit.test.ts`, `src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts`, suite domain terdampak, serta `tsc --noEmit` (dan `npm run build:push-worker` bila menyentuh `web-push`).
