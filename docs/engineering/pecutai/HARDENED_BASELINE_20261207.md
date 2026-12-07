# EBRYSTORE - Protected Hardened E2E Baseline (2026-12-07)

**Status:** VERIFIED & LIVE DI PRODUKSI
**Referensi Rilis:**
- GitHub `main`: commit `105aece` (`fix(e2e): harden marketplace, rekber, multi-user notifications, and admin dashboard`), dibangun di atas redesain `/admin` (`1dac392`) dan `/bantuan` + `/artikel` (`8c60e28`).
- VPS Produksi (`43.156.83.235`): rilis `ebrystore-20261207-08` (`ebrystore.service`, `ebrystore-worker2.service`, dan bundle `ebrystore-push-worker.service` terbarui).
- Supabase Produksi (`wcxaheqnnsbhifpgiedk`): migrasi sumber `supabase/migrations/20261207100000_e2e_marketplace_rekber_notifications_hardening.sql` diterapkan dalam 3 bagian atomik (`20261207011514`, `20261207011655`, `20261207011825`).
- Laporan Penilaian Kualitas: [E2E_ASSESSMENT_20261207.md](qa/E2E_ASSESSMENT_20261207.md) (skor keseluruhan `8.9 / 10`).

## Tujuan Dokumen Ini

Dokumen ini menjadi **daftar kontrak terproteksi** agar pekerjaan lanjutan di masa depan:
1. Mengetahui secara pasti perbaikan E2E mana yang **sudah selesai dan live** sehingga tidak dikerjakan ulang atau ditimpa secara tidak sengaja.
2. **Tidak menyentuh** file, fungsi SQL, atau perilaku yang telah dikunci tanpa kebutuhan eksplisit dan persetujuan pemilik.
3. Selalu menggunakan kombinasi **skill spesialis yang tepat** dan menjalankan **regression gate** bila tugas lanjutan memang harus berinteraksi dengan salah satu domain di bawah.

---

## Domain 1: Logika Bisnis Marketplace E2E

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-commerce-payment`, `ebrystore-backend-api`, `ebrystore-security-engineering`, `ebrystore-qa-engineering` (+ `ebrystore-database-engineering` jika menyentuh SQL).

### Perbaikan & Invariant yang Dilindungi
- **Cron reconcile gateway anti-starvation**: `digitalpedia-reconcile.ts`, `sennpayy-reconcile.ts`, `shopeepay-reconcile.ts` memisahkan query baris aktif dari baris terminal (`expired`/`cancelled`) terbatas; DigitalPedia juga memindai `payment_events` (`deposit.issued`).
- **Webhook & post-settlement terpadu**: `webhook.sennpayy.ts` mengizinkan retry untuk baris `received` stale (>60 detik); `webhook.sumopod.ts`, `sennpayy.server.ts`, `shopeepay.server.ts`, `digitalpedia.server.ts`, `mobile-commerce.server.ts`, dan `mobile-slice3.server.ts` memanggil `runPostOrderSettlementHooks(...)` dan membuat `late_payment_reconciliation` task jika ada mismatch/order tidak payable setelah terkonfirmasi bayar.
- **Pembatalan QR provider lama**: `payments.functions.ts` dan `mobile-commerce.server.ts` membatalkan QR provider berbeda setelah CAS berhasil / saat switch ke manual / saat batal order; pembatalan deposit lama DigitalPedia dilakukan setelah deposit baru + CAS sukses.
- **Inventori & file seller**: `seller-files.functions.ts` dan SQL `seller_ingest_stock_codes` menegakkan `stores.status === 'active'` serta `reseller_catalog_id IS NULL` untuk mutasi, memicu `fulfill_waiting_stock_orders`, dan `trg_file_change_reset_moderation` tidak menurunkan status produk `approved` saat restock kode/berkas unik.
- **Checkout & keranjang**: `quick-checkout-sheet.tsx` menegakkan `maxQty = 1` untuk `code`/`unique`, `effectivePrice`, dukungan `variantId`, `idempotencyKeyRef` stabil, serta membersihkan keranjang; `cart-store.ts` memakai `removePurchased` sadar varian; validasi regex angka untuk `estimated_pages`/`presentation_duration` di `academic.functions.ts` & `mobile-slice3.server.ts`; `gateway_fee_profiles_provider_check` menerima `'digitalpedia'`.

---

## Domain 2: Rekber, Escrow, Refund, & Financial Ledger

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-commerce-payment`, `ebrystore-database-engineering`, `ebrystore-security-engineering`, `supabase-postgres-best-practices`, `ebrystore-qa-engineering`.

### Perbaikan & Invariant yang Dilindungi
- **P0 `public.get_store_balance(_store_id)`**: wajib membaca `(f->>'available')::bigint` dengan fallback `(f->>'available_balance')::bigint` dan `0` (dilarang mengembalikan `NULL`).
- **Fail-closed withdrawal**: `request_withdrawal` menolak jika `v_avail IS NULL OR v_avail < 0 OR v_gross > v_avail` dan `v_net <= 0`; `get_my_withdrawal_policy`, `withdrawal.ts`, dan `withdrawal-panel.tsx` menyertakan `fee_flat_amount`.
- **Dual-control & pembukuan fee**: `resolve_withdrawal_reconciliation` menegakkan `DUAL_CONTROL_REQUIRED` dan membukukan `withdrawal_fee` ke `platform_revenue_ledger`; `review_withdrawal`, `record_withdrawal_transfer`, `review_refund`, dan `process_refund` menjaga maker-checker dan notifikasi handoff.
- **Escrow produk digital & jasa**: `digital-receipt.tsx` menggunakan `delivery_mode !== "code"` (bukan `"file"`); `marketplace-service-order.tsx` mengaktifkan tombol batal overdue pada `revision_requested`; `cancel_overdue_service_order` memiliki default `_reason = NULL`; `jobs.functions.ts` mencakup `expire_topups`; MCP `review-refund.ts` mewajibkan alasan >= 5 karakter.

---

## Domain 3: Notifikasi Multi-User Marketplace

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-backend-api`, `ebrystore-frontend-engineering`, `ebrystore-database-engineering`, `ebrystore-security-engineering`, `ebrystore-devops-release` (untuk `build:push-worker`).

### Perbaikan & Invariant yang Dilindungi
- **Routing target berbasis peran & anti open-redirect**: `notification-meta.tsx`, `web-push-client.server.ts`, dan `dispatcher.ts` memprioritaskan `action_url`/`metadata.target_url` dengan validasi path internal ketat serta membedakan tujuan Buyer (`/dashboard/...`), Seller (`/seller/...`), Operator (`/operator/...`), dan Admin/Finance (`/admin/...`).
- **Least privilege & Realtime**: `public.notifications` hanya mengizinkan `GRANT UPDATE (read_at)` untuk role `authenticated`; `public.digital_order_receipts` terdaftar pada `supabase_realtime`; `mark_inquiry_read` ikut menandai notifikasi chat terkait sebagai terbaca; `trg_notifications_setting_gate` memetakan seluruh tipe notifikasi secara benar.
- **Query, Bell, & Badge Realtime**: `notifications.functions.ts` menyerialisasi `metadata` sebagai primitif JSON (`NotificationMetaDTO`) dan menanyakan `credit_ledger` tanpa kolom non-eksis; `notification-bell.tsx` bereaksi pada `UPDATE` chat & menyinkronkan badge seller/admin; `use-seller-badges.ts` berlangganan Realtime; `<AnnouncementPopup />` terpasang di `admin/route.tsx` dan `operator.tsx`.
- **Kanal Email, WhatsApp, Push, & Broadcast**: `email-dispatch.server.ts`, `email.server.ts`, `email-templates.ts`, dan `wa-dispatch.server.ts` menduplikasi `service.delivered` per `latest_delivery_id` + versi asli, mengirim `order.paid` pada `waiting_assignment`/`academic_review` dan seluruh toko terkait, mencatat status `skipped` pada opt-out; `po.functions.ts` & `topup-manual.functions.ts` memicu alert yang lengkap; `notifications-admin.functions.ts` & `admin/notifikasi.tsx` mendukung tipe `maintenance`/`info` dan peran `seller`.
- **Push Worker Terisolasi**: perubahan di `src/services/firebase-push/` atau `src/services/web-push/` wajib dibuild ulang lewat `npm run build:push-worker` dan disinkronkan ke `/srv/ebrystore/push-worker/firebase-push-worker.mjs`.

---

## Domain 4: Dashboard Admin

**Skill wajib jika disentuh:** `ebrystore-orchestrator`, `ebrystore-frontend-engineering`, `ebrystore-backend-api`, `ebrystore-security-engineering`, `ebrystore-qa-engineering` (+ `modern-web-guidance` & `antislop`/`antislop-ui` untuk perubahan UI).

### Perbaikan & Invariant yang Dilindungi
- **Katalog & Moderasi (`/admin/produk`)**: `listAdminProducts` wajib memilih kolom `description` agar simpan edit tidak mengosongkan deskripsi; `setProductStatus` menolak produk seller (`store_id != null`); `listCategories` menerima `products.view || services.view`; badge fulfillment menghitung `waiting_assignment` & `academic_review`.
- **Chat & Layanan (`/admin/chat`)**: `inquiries.functions.ts` menanyakan `marketplace_services` dengan `agreement` dan `status = "approved"`, menulis `action_url`/`metadata`, serta memicu `dispatchChatMessagePush`; `chat-split.tsx` menonaktifkan pintasan `Ctrl+K` di mode `staff`.
- **Tugas, Pembayaran, Refund, Pengguna, Topup, Audit, & Pengaturan**:
  - `/admin/tasks`: status selesai menggunakan `"completed"` (bukan `"done"`), mutasi menegakkan `"tasks.update"`.
  - Filter server-side aktif di `/admin/payments`, `/admin/refunds`, `/admin/tasks`, dan `/admin/pengguna` (filter role sebelum pagination, sync `?q=`, opsi `seller`).
  - Audit actor: `digitalpedia-admin.functions.ts`, `sennpayy-admin.functions.ts`, `email-admin.functions.ts` memanggil `ctx.supabase.rpc("write_audit_log", ...)`; `wa-admin.functions.ts` tidak mengirim `entityId` non-UUID; `email-health-panel.tsx` aman saat `!status`.
  - RBAC & stabilitas UI: `order-monitoring.functions.ts` & `fulfillment.functions.ts` menegakkan `assertPermission`; `workspace.tsx` & `po-thread.tsx` membungkus mutasi dalam `try/catch/finally`; `topups.tsx` memisahkan `ForbiddenState` & pratinjau PDF via `<iframe>`; tautan lintas subdomain memakai `getPublicWebsiteHref` dari `@/lib/portal-domains`; permission `'settings.dangerous.update'` tersedia di DB; `updateSetting` mendukung JSON hingga 10.000 karakter.
- **Redesain Anti-Slop Terjaga**: halaman operasional `/admin` (`1dac392`) serta halaman publik `/bantuan` & `/artikel` (`8c60e28`) sudah terverifikasi anti-slop & kontras WCAG AA.

---

## Regression Gate Wajib (Jika Ada Perubahan Bersinggungan)

Jalankan perintah berikut sebelum menyatakan selesai:

```powershell
npx.cmd tsc --noEmit
npx.cmd vitest run src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts src/lib/__tests__/mobile-api-slice2.test.ts src/lib/__tests__/admin-sidebar-badges.test.ts src/lib/__tests__/withdrawal-fee.test.ts src/lib/__tests__/withdrawal-sql-contract.test.ts src/lib/__tests__/marketplace-escrow-remediation.test.ts src/lib/__tests__/regression-fase0.test.ts src/lib/__tests__/digital-receipt.test.ts src/lib/__tests__/order-notification-dedup.test.ts src/lib/__tests__/sennpayy.test.ts src/lib/__tests__/digitalpedia.test.ts src/lib/__tests__/shopeepay.test.ts src/lib/__tests__/marketplace-service.test.ts src/lib/__tests__/security-audit-remediation.test.ts src/lib/__tests__/supabase-security-hardening-v2.test.ts src/lib/__tests__/manual-payment.test.ts src/lib/__tests__/firebase-push-and-chat.test.ts src/lib/__tests__/web-push-pwa.test.ts src/lib/__tests__/chat-realtime.test.ts src/lib/__tests__/email-antislop.test.ts src/lib/__tests__/whatsapp-openwa.test.ts
$env:NITRO_PRESET='node-server'; npm run build
```
