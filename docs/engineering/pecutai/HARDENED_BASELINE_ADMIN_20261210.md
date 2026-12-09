# EBRYSTORE - Protected Hardened Admin Dashboard Baseline (2026-12-10)

**Status:** VERIFIED & LIVE DI PRODUKSI (DINILAI & DIKUNCI)
**Skor Penilaian Kualitas:** **`9.2 / 10`** (lihat [ADMIN_HARDENING_ASSESSMENT_20261210.md](qa/ADMIN_HARDENING_ASSESSMENT_20261210.md); naik dari `8.9 / 10` lokal setelah migrasi DB produksi & rilis VPS live terverifikasi).
**Referensi Artefak & Rilis Live:**
- GitHub `main`: commit `1f7aea7`.
- VPS Produksi (`43.156.83.235`): rilis `ebrystore-20261210-01` (`ebrystore`, `ebrystore-worker2`, dan bundle `ebrystore-push-worker` 805.113 byte `SUBSCRIBED`).
- Supabase Produksi (`wcxaheqnnsbhifpgiedk`): migrasi `20261209180000_admin_dashboard_hardening_and_fixes.sql` terpasang & tercatat di `schema_migrations` (Security Advisor 0 `ERROR`, 0 `WARN` baru).
- Suite Regresi Pengunci: `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts` (15/15 lulus), bersama `src/lib/__tests__/admin-redesign-cockpit.test.ts` (5/5 lulus) dan `src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts` (14/14 lulus).
- Baseline Terdahulu yang Tetap Dilindungi: [HARDENED_BASELINE_20261207.md](HARDENED_BASELINE_20261207.md) (`8.9 / 10`, LIVE di produksi).

## Tujuan Dokumen Ini

Dokumen ini menjadi **daftar kontrak terproteksi Batch A-D Dashboard Admin & `/admin/pengerjaan`** agar seluruh pekerjaan lanjutan di masa depan:
1. Mengetahui secara pasti seluruh perbaikan, hardening keamanan, dan redesain anti-slop yang **sudah selesai, dinilai `9.2 / 10`, dan aktif di produksi**.
2. **DILARANG menyentuh, me-refactor ulang, mengembalikan (revert), atau melemahkan** kode, RPC SQL, RLS, maupun perilaku dalam daftar di bawah ini tanpa permintaan eksplisit dari pemilik.
3. Jika tugas baru memang harus berinteraksi dengan salah satu file atau RPC berikut atas izin pemilik, wajib melibatkan `ebrystore-orchestrator` bersama skill spesialis domain terkait, menjaga seluruh invariant, dan menjalankan regression gate di bagian akhir dokumen ini.

---

## Domain 1: Migrasi SQL Hardening DB, RLS & RPC Admin

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-database-engineering`, `ebrystore-security-engineering`, `supabase-postgres-best-practices`, `ebrystore-qa-engineering`.
**File Terkunci:**
- `supabase/migrations/20261209180000_admin_dashboard_hardening_and_fixes.sql`

### Invariant yang Dilindungi
- `request_withdrawal`, `review_withdrawal`, `record_withdrawal_transfer`, `complete_withdrawal`, `admin_cancel_approved_withdrawal`, `resolve_withdrawal_reconciliation`, dan `cancel_own_withdrawal` wajib menjaga lock anti race/double-payout, dual-control (termasuk outcome `'cancelled'`), koreksi tautan `/seller/keuangan`, pencatatan `_note`, serta penutupan orphan `admin_tasks`.
- `admin_transaction_report_summary(integer)` wajib `REVOKE ALL ... FROM PUBLIC, anon` dan `GRANT EXECUTE ... TO authenticated, service_role`.
- `resolve_service_complaint` wajib memeriksa status komplain aktif, dual-control, cap partial refund, dan **tidak boleh menambah `v_pause_interval` secara ganda** karena perpanjangan `due_at`/`review_due_at`/`seller_response_due_at` serta reset `complaint_opened_at` sudah ditangani trigger `trg_mso_lifecycle_timestamps`.
- `REVOKE SELECT` + `GRANT SELECT (<safe cols>)` tingkat kolom serta RLS `(SELECT auth.uid())` harus tetap terjaga; takedown jasa (`suspend`), audit log, dan cron RPC tidak boleh dilemahkan.

---

## Domain 2 (Batch A): Payout, Keuangan, Reports, Payments, Orders, Refunds & Settings Transaksi

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-commerce-payment`, `ebrystore-backend-api`, `ebrystore-frontend-engineering`, `ebrystore-security-engineering`, `modern-web-guidance` (+ `ebrystore-devops-release` untuk `build:push-worker`).
**File Terkunci (23 file):**
- `src/lib/admin-payout.functions.ts`, `src/lib/seller.functions.ts`, `src/lib/admin-transaction.functions.ts`, `src/lib/transaction-labels.ts`, `src/lib/website-settings.ts`
- `src/routes/_authenticated/admin/payouts.index.tsx`, `src/routes/_authenticated/admin/payouts.$id.tsx`, `src/routes/_authenticated/admin/reports.tsx`, `src/routes/_authenticated/admin/settings.transactions.tsx`, `src/routes/_authenticated/admin/payments.index.tsx`, `src/routes/_authenticated/admin/payments.$id.tsx`, `src/routes/_authenticated/admin/refunds.index.tsx`, `src/routes/_authenticated/admin/refunds.$id.tsx`, `src/routes/_authenticated/admin/orders.index.tsx`, `src/routes/_authenticated/admin/orders.$id.tsx`
- `src/components/ebry/withdrawal-panel.tsx`, `src/components/ebry/notification-meta.tsx`, `src/components/ebry/order-monitoring.tsx`, `src/components/ebry/status.tsx`, `src/components/admin/tx-ui.tsx`, `src/components/admin/digitalpedia-settings-panel.tsx`, `src/components/admin/sennpayy-settings-panel.tsx`
- `src/services/web-push/web-push-client.server.ts`

### Invariant yang Dilindungi
- Status payout `transferred` tercakup konsisten di server, UI, dan badge sidebar.
- `CopyInlineButton` di `payouts.$id.tsx` tetap aktif saat feedback tampil dengan live region `role="status"` di luar `<button>` (pola `copy-button`).
- Pratinjau PDF `<iframe>` di `payments.$id.tsx` wajib memiliki atribut `title` (pola `accessibility`).
- Tidak membocorkan `err.message` mentah DB/gateway ke UI; tautan notifikasi & Web Push payout/seller menggunakan validasi path internal ketat.

---

## Domain 3 (Batch B): Jasa Seller, Layanan, Produk, File/Stok, Seller, Reseller & Supplier

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-backend-api`, `ebrystore-frontend-engineering`, `ebrystore-commerce-payment`, `ebrystore-security-engineering`, `modern-web-guidance`.
**File Terkunci (18 file):**
- `src/lib/admin.functions.ts`, `src/lib/marketplace-service.ts`, `src/lib/marketplace-service.functions.ts`, `src/lib/admin-seller.functions.ts`, `src/lib/product-files.functions.ts`
- `src/routes/_authenticated/admin/seller.jasa.tsx`, `src/routes/_authenticated/admin/seller.produk.tsx`, `src/routes/_authenticated/admin/seller.$id.tsx`, `src/routes/_authenticated/admin/layanan.tsx`, `src/routes/_authenticated/admin/produk.tsx`, `src/routes/_authenticated/admin/reseller.tsx`, `src/routes/_authenticated/admin/settings.supplier.tsx`
- `src/components/admin/product-files-dialog.tsx`, `src/components/admin/service-options-dialog.tsx`, `src/components/admin/category-manager-dialog.tsx`, `src/components/admin/seller-notification-center.tsx`, `src/components/admin/lhie-reseller-panel.tsx`, `src/components/admin/reseller-marketplace-ops.tsx`

### Invariant yang Dilindungi
- Moderasi jasa seller mendukung aksi takedown (`suspend`) melalui tab ke-3 "Jasa tayang" dengan `AlertDialog` (`AlertDialogCancel autoFocus`), preview media/toko/kategori, dan tampilan alasan komplain + delivery terakhir + link order.
- Nominal partial refund wajib divalidasi integer ketat `/^\d+$/` (anti bug desimal 10x) dengan batas atas `1_000_000_000`.
- `admin.functions.ts` wajib menjaga `0 rows affected` pada UPDATE/DELETE, stabilitas `slug` pada UPDATE, lock `.eq("service_id", data.serviceId)` pada paket/addon, `clearCatalogCaches`, pemetaan error DB aman, serta mempertahankan guard baseline `before?.store_id != null` dan kolom `description`.
- Margin supplier menggunakan parser float-safe; tautan publik lintas subdomain memakai `getPublicWebsiteHref`; nol ikon `Sparkles`.

---

## Domain 4 (Batch C): `/admin/pengerjaan` (Fulfillment & Redesain Anti-Slop)

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-frontend-engineering`, `ebrystore-backend-api`, `ebrystore-security-engineering`, `antislop`, `antislop-ui`, `modern-web-guidance`.
**File Terkunci (5 file):**
- `src/lib/fulfillment.functions.ts`
- `src/routes/_authenticated/admin/pengerjaan.index.tsx`
- `src/components/fulfillment/workspace.tsx`, `src/components/fulfillment/pending-queue.tsx`, `src/components/fulfillment/fulfillment-panel.tsx`

### Invariant yang Dilindungi
- Penghitungan revisi menghitung status `requested` secara akurat; memuat `order_status_histories` nyata dan status kepemilikan operator `isMine`.
- Antrean penugasan menampilkan `requirementsNote`/`estimatedDays` serta mendukung review lingkup akademik 3 arah (`approved`/`needs_clarification`/`rejected`).
- Operator non-pemilik tugas (`!isMine`) melihat banner read-only yang jelas; halaman hanya memiliki 1 `<h1>` (`hero={false}`).
- Bebas AI-slop: dilarang mengembalikan `bg-hero-gradient`, `blur-2xl`, atau em-dash; pertahankan `AdminPageHeader`, `StatStrip`, pencarian cepat, label revisi Bahasa Indonesia, dan `onRetry`.

---

## Domain 5 (Batch D): Pengguna, Izin, Website Settings, Security SOC, Jobs, PO, Tasks, Artikel, Notifikasi, Testimoni, AI Image, WhatsApp Gateway & Shell Nav

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-backend-api`, `ebrystore-frontend-engineering`, `ebrystore-security-engineering`, `modern-web-guidance`, `antislop-ui`.
**File Terkunci (24 file):**
- `src/lib/admin-nav.ts`, `src/lib/website-settings.functions.ts`, `src/lib/security.functions.ts`, `src/lib/jobs.functions.ts`, `src/lib/articles.functions.ts`, `src/lib/ai-product-image.functions.ts`, `src/lib/wa-admin.functions.ts`
- `src/routes/_authenticated/admin/route.tsx`, `src/routes/_authenticated/admin/pengguna.tsx`, `src/routes/_authenticated/admin/izin.tsx`, `src/routes/_authenticated/admin/settings.website.tsx`, `src/routes/_authenticated/admin/settings.security.tsx`, `src/routes/_authenticated/admin/jobs.tsx`, `src/routes/_authenticated/admin/po.index.tsx`, `src/routes/_authenticated/admin/tasks.$id.tsx`, `src/routes/_authenticated/admin/artikel.tsx`, `src/routes/_authenticated/admin/notifikasi.tsx`, `src/routes/_authenticated/admin/testimoni.tsx`, `src/routes/_authenticated/admin/settings.whatsapp.tsx`
- `src/components/admin/admin-command-palette.tsx`, `src/components/admin/image-uploader.tsx`, `src/components/admin/ai-image-settings-panel.tsx`, `src/components/admin/ai-product-image-control.tsx`, `src/components/po/po-thread.tsx`

### Invariant yang Dilindungi
- Sidebar dan command palette wajib memakai `canAccessAdminNavItem` (dukungan `requiredPermissions` AND + `anyPermissions` OR), termasuk gating Studio Promosi (`promo.*`).
- `getSecurityOverview` bersifat fail-closed dengan `openAlertsCount` exact; `wa-admin.functions.ts` memakai 4x exact count dan `_clear_session_id` saat ganti nama sesi; `website-settings.functions.ts` menulis lewat `supabaseAdmin` setelah cek izin per seksi & allowlist.
- PO mendukung `quote_rejected`, batal staf ber-`AlertDialog`, dan invalidasi `["admin-po"]`; detail task melakukan gating tombol berdasarkan status & `tasks.update`; artikel mempertahankan penulis saat UPDATE & menangani konflik `23505` tanpa `error.message` mentah; AI image mencatat `writeAudit(ctx, ...)`.
- `settings.whatsapp.tsx` bebas kelas warna non-palet (`emerald|amber|sky|slate`), memakai `<AlertDialog>` untuk Logout, dan memvalidasi ke-11 template.
- Semua konfirmasi destruktif mempertahankan `AlertDialogCancel autoFocus` (pola `dialog` Modern Web Guidance); nol `Sparkles` & nol em-dash di seluruh direktori admin.

---

## Domain 6 (Ekstensi 2026-12-10, Rating `9.3 / 10`, LIVE): Full Redesain Cockpit Detail Seller (`/admin/seller/$id`)

**Referensi Rilis:** GitHub `main` commit `addf63f`, VPS Produksi `43.156.83.235` rilis `ebrystore-20261210-02` (tanpa migrasi SQL baru).
**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-frontend-engineering`, `ebrystore-backend-api`, `ebrystore-security-engineering`, `antislop`, `antislop-ui`, `antislop-layoutmobile`, `antislop-human`, `modern-web-guidance`.
**File Terkunci (8 file):**
- `src/lib/admin-seller.functions.ts`
- `src/routes/_authenticated/admin/seller.$id.tsx`
- `src/components/admin/seller-detail/shared.tsx`, `src/components/admin/seller-detail/header-and-overview.tsx`, `src/components/admin/seller-detail/catalog-and-orders.tsx`, `src/components/admin/seller-detail/finance-and-reviews.tsx`, `src/components/admin/seller-detail/governance-and-audit.tsx`
- `src/lib/__tests__/admin-seller-detail-redesign.test.ts`

### Invariant yang Dilindungi
- **Server functions & Security by Design**: `getStoreDetailWorkbench`, `listStoreCatalogForAdmin`, `listStoreFinanceOpsForAdmin`, `listStoreReviewsAndAuditForAdmin`, dan `sendSellerNoticeFromAdmin` wajib menggunakan `guard(ctx, ...)` + Zod `.strict()`; `maskBankNumber` selalu menyamarkan nomor rekening pada `seller_bank_accounts` dan `withdrawals`; `withdrawals` & `payoutSummary` terkunci di `payouts.view`; `audit_logs` terkunci di `audit_logs.view` atau `sellers.manage`; `sendSellerNoticeFromAdmin` wajib `sellers.manage`, `enforceRateLimit(ctx.userId, "admin.seller.decision")`, `action_url: "/seller"`, `metadata.target_url: "/seller"`, dan `write_audit_log`.
- **UI/UX & Anti-Slop**: Header Komando + 5 KPI (`StatStrip`) + 6 tab single-row scrollable deep-link (`?tab=ringkasan|katalog|pesanan|keuangan|ulasan|kelola`) dengan indikator `border-b-2` dan navigasi panah keyboard berbasis fokus aktual; Checklist Kesiapan Toko nyata; `CopyInlineControl` (`role="status"` di luar `<button>`, `\u00A0` VoiceOver); `ResponsiveTableWrap` (`tabIndex={0}`, `role="region"`); seluruh konfirmasi berisiko memakai `<AlertDialogCancel autoFocus>`; `getPublicWebsiteHref` tetap ada di `seller.$id.tsx`; 0 em-dash, 0 `Sparkles`, 0 warna non-palet; kontrol suspend tetap diblokir untuk `is_platform = true` dan status `rejected`.

---

## Regression Gate Wajib (Jika Ada Perubahan Bersinggungan atas Izin Pemilik)

```powershell
node --max-old-space-size=4096 .\node_modules\typescript\bin\tsc --noEmit --pretty false
npx.cmd vitest run src/lib/__tests__/admin-seller-detail-redesign.test.ts src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts src/lib/__tests__/admin-redesign-cockpit.test.ts src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts src/lib/__tests__/admin-platform-scope.test.ts src/lib/__tests__/admin-jasa-redesign.test.ts src/lib/__tests__/admin-sidebar-badges.test.ts src/lib/__tests__/order-monitoring.test.tsx src/lib/__tests__/marketplace-service.test.ts src/lib/__tests__/withdrawal-sql-contract.test.ts src/lib/__tests__/withdrawal-invariants.test.ts src/lib/__tests__/withdrawal-fee.test.ts src/lib/__tests__/escrow-invariants.test.ts src/lib/__tests__/digital-receipt.test.ts src/lib/__tests__/whatsapp-openwa.test.ts src/lib/__tests__/reseller-auto-products.test.ts src/lib/__tests__/lhie-admin-credentials.test.ts src/lib/__tests__/authz.test.ts src/lib/__tests__/api-security-monitoring.test.ts
npm run build:push-worker
$env:NITRO_PRESET='node-server'; npm run build
```
