---
description: Guardrail pelindung baseline E2E Marketplace, Rekber, Notifikasi Multi-User, dan Dashboard Admin agar tidak tersentuh atau mengalami regresi pada tugas lanjutan.
---

# Protected E2E Baseline Rule (2026-12-07)

Baseline hardening E2E lintas 4 domain sudah **selesai, terverifikasi, dan live di produksi** pada commit `105aece` (rilis VPS `ebrystore-20261207-08`, migrasi Supabase `20261207011514`, `20261207011655`, `20261207011825`, serta redesain `/admin` pada `1dac392` dan `/bantuan` + `/artikel` pada `8c60e28`).

## Aturan Wajib Sebelum Bekerja pada Tugas Lanjutan

1. **Tinjau status selesai lebih dulu**: sebelum merencanakan atau mengedit kode apa pun yang dekat dengan transaksi, pembayaran, rekber, notifikasi, atau dashboard admin, baca `docs/engineering/pecutai/HARDENED_BASELINE_20261207.md` dan `docs/engineering/pecutai/PROJECT_CONTEXT.md`. Jangan mengulang perbaikan yang sudah selesai atau mengasumsikan bug lama masih ada.
2. **Jangan sentuh di luar cakupan**: pisahkan tugas baru secara tegas. Jangan mengubah, menimpa, atau me-refactor file, RPC SQL, maupun perilaku dari 4 domain baseline kecuali pemilik secara eksplisit memintanya.
3. **Wajib gunakan skill yang sesuai**: setiap pekerjaan yang bersinggungan dengan area terproteksi wajib menggunakan `ebrystore-orchestrator` bersama skill spesialis relevan (`ebrystore-commerce-payment`, `ebrystore-backend-api`, `ebrystore-database-engineering`, `ebrystore-security-engineering`, `ebrystore-frontend-engineering`, `ebrystore-qa-engineering`, `ebrystore-devops-release`, dan `supabase-postgres-best-practices` untuk SQL).
4. **Pertahankan invariant kritis**:
   - **Marketplace E2E**: pisahkan baris aktif vs terminal pada cron reconcile gateway, jaga retry webhook SennPayy stale, batalkan QR gateway lama saat pindah metode/batal order, gunakan `runPostOrderSettlementHooks`, jaga guard toko aktif + non-reseller pada file/stok seller.
   - **Rekber & Ledger**: `public.get_store_balance` wajib membaca key `'available'` dengan fallback aman, `request_withdrawal` fail-closed terhadap saldo `NULL`/negatif, `fee_flat_amount` sinkron DB-UI, dual-control aktif pada rekonsiliasi & refund, `cancel_overdue_service_order` mendukung `revision_requested`.
   - **Notifikasi Multi-User**: pertahankan `action_url` + `metadata` eksplisit per peran dengan validasi path internal ketat, `GRANT UPDATE (read_at)` only untuk `authenticated` pada `public.notifications`, `digital_order_receipts` di `supabase_realtime`, deduplikasi email/WA `service.delivered` per `latest_delivery_id`, dan rebuild `npm run build:push-worker` bila menyentuh worker push.
   - **Dashboard Admin**: pertahankan `description` di `listAdminProducts`, blokir produk seller di `setProductStatus`, query `marketplace_services` (`agreement`, `status = "approved"`) & proteksi `Ctrl+K` di `/admin/chat`, status `"completed"` + `tasks.update` di `/admin/tasks`, filter server-side, audit actor memakai `ctx.supabase.rpc("write_audit_log")`, dan `getPublicWebsiteHref` untuk tautan lintas subdomain.
5. **Regression gate wajib**: jika tugas lanjutan menyentuh salah satu domain di atas, wajib jalankan `npx.cmd vitest run src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts` bersama suite domain terdampak dan `npx.cmd tsc --noEmit`.
