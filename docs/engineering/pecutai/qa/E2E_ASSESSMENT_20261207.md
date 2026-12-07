# EBRYSTORE - Penilaian Kualitas & Kesiapan Perubahan E2E (2026-12-07)

**Tanggal Evaluasi:** 2026-12-07
**Cakupan Perubahan:** Validasi dan hardening E2E lintas 4 domain (Logika Bisnis Marketplace, Rekber/Escrow & Financial Ledger, Notifikasi Multi-User, Dashboard Admin) serta penguncian baseline proteksi.
**Referensi Rilis:**
- GitHub `main`: commit `105aece` (di atas `1dac392` redesain `/admin` dan `8c60e28` redesain `/bantuan` + `/artikel`)
- VPS Produksi (`43.156.83.235`): rilis `ebrystore-20261207-08` (termasuk bundle `ebrystore-push-worker`)
- Supabase Produksi (`wcxaheqnnsbhifpgiedk`): migrasi `20261207011514`, `20261207011655`, `20261207011825`
- Dokumen Baseline Terkait: [HARDENED_BASELINE_20261207.md](../HARDENED_BASELINE_20261207.md), [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md)

---

## Overall Rating: **8.9 / 10** *(Production-Hardened, Terverifikasi Live)*

| Dimensi | Skor | Kekuatan Terverifikasi | Celah / Alasan Belum 10/10 |
| :--- | :---: | :--- | :--- |
| **1. Logika Bisnis Marketplace E2E** | **9.0 / 10** | Cron reconcile bebas head-of-line starvation (DigitalPedia, SennPayy, ShopeePay); pemindaian `deposit.issued`; retry webhook SennPayy stale (>60 detik); pembatalan QR provider lama saat switch/manual/cancel; penyatuan `runPostOrderSettlementHooks` + task `late_payment_reconciliation`; guard toko aktif & non-reseller pada file/stok seller; `QuickCheckoutSheet` (`maxQty=1` untuk `code`/`unique`, `effectivePrice`, varian, `idempotencyKeyRef`, hapus item keranjang) & `removePurchased` sadar varian. | Verifikasi masih berbasis unit/contract test, build, dan smoke HTTP; belum dijalankan transaksi end-to-end memakai akun uji sintetis pada lingkungan staging/browser. |
| **2. Rekber, Escrow & Financial Ledger** | **9.3 / 10** | Bug P0 live `public.get_store_balance` (`NULL` akibat salah key `'available_balance'` vs `'available'`) terdeteksi, diperbaiki di DB produksi, dan terverifikasi non-NULL; `request_withdrawal` fail-closed terhadap saldo `NULL`/negatif; `fee_flat_amount` sinkron DB-UI; dual-control & pembukuan `withdrawal_fee` aktif di `resolve_withdrawal_reconciliation`; `digital_receipt` (`delivery_mode !== "code"`), tombol batal overdue pada `revision_requested`, `expire_topups`, dan validasi alasan MCP `review_refund`. | Alur maker-checker dua akun staf (Admin/Finance A -> Finance B) belum diuji klik manual lintas 2 sesi browser live. |
| **3. Notifikasi Multi-User** | **8.8 / 10** | Routing target eksplisit (`action_url`/`metadata.target_url`) bervalidasi path internal ketat untuk Buyer, Seller, Admin/Finance, dan Operator; `GRANT UPDATE (read_at)` only untuk role `authenticated` terverifikasi live; `digital_order_receipts` masuk publikasi `supabase_realtime`; `useSellerBadges` Realtime; `NotificationBell` sinkron `UPDATE` chat & badge; deduplikasi email/WA `service.delivered` per `latest_delivery_id`; bundle `ebrystore-push-worker` di-rebuild dan aktif (`SUBSCRIBED`) di VPS; `<AnnouncementPopup />` terpasang di Admin & Operator. | Push FCM native Android masih `fcm_not_configured` pada env VPS (baru Web Push yang aktif live); belum diuji simultan 2 tab Buyer + Seller pasca-deploy. |
| **4. Dashboard Admin & Keamanan** | **9.0 / 10** | P0 anti-wipe `description` di `/admin/produk`; blokir perubahan status produk seller di `/admin/produk`; perbaikan query `marketplace_services` (`agreement`, `status = "approved"`) & nonaktif hijack `Ctrl+K` di `/admin/chat`; perbaikan tab `"Selesai"` (`"completed"`) & `tasks.update` di `/admin/tasks`; filter server-side pada payments, refunds, tasks, dan pengguna; audit actor memakai `ctx.supabase.rpc("write_audit_log")`; RBAC fulfillment/monitoring; `try/catch/finally` workspace/PO; pratinjau PDF topup; `getPublicWebsiteHref`; 0 temuan baru di Supabase Security Advisor. | Terdapat kelas warna off-palette pra-eksis pada `src/routes/_authenticated/admin/settings.whatsapp.tsx` yang membuat 1 tes statis `admin-redesign-cockpit.test.ts` gagal sejak sebelum sesi ini; belum dilakukan uji klik manual dengan akun login admin live. |
| **5. Kualitas Rilis, Test & Proteksi Baseline** | **8.6 / 10** | Urutan rilis mematuhi `AGENTS.md`: migrasi DB atomik 3 tahap, pembaruan `CHANGELOG.md`, `tsc --noEmit` 0 error, ESLint `--quiet` 0 error, 21 suite Vitest domain (`278/278` lulus), Nitro build + `build:push-worker` lulus, push `main` (`105aece`) tanpa force push, deploy VPS lengkap (Worker 1, Worker 2, Push Worker, HTTP 200), dan proteksi baseline dikunci pada `AGENTS.md`, `.agents/rules/protected-e2e-baseline.md`, `HARDENED_BASELINE_20261207.md`, dan `PROJECT_CONTEXT.md`. | Masih ada 13 tes Vitest lama lintas repo yang gagal dari baseline sebelum sesi ini (bukan regresi perubahan ini), dan 5+ berkas dokumentasi/rule baseline baru masih di workspace lokal (belum di-commit/push ke GitHub). |

---

## Bukti Verifikasi Aktual (2026-12-07)

- **Database Produksi (`wcxaheqnnsbhifpgiedk`)**:
  - Migrasi terpasang: `20261207011514`, `20261207011655`, `20261207011825`.
  - `public.get_store_balance(_store_id)` terverifikasi mengembalikan nilai non-NULL untuk toko aktual.
  - `public.permissions` memuat `settings.dangerous.update` (`group_name = 'Pengaturan'`).
  - `gateway_fee_profiles_provider_check` mencakup `'digitalpedia'`.
  - `public.digital_order_receipts` aktif di `supabase_realtime`.
  - Hak `UPDATE` role `authenticated` di `public.notifications` hanya pada kolom `read_at`.
  - Supabase Security Advisor: 0 temuan baru dari perubahan ini.
- **Kualitas Kode & Pengujian**:
  - `npx.cmd tsc --noEmit`: `exit code 0` (0 error).
  - `npx.cmd eslint ... --quiet`: `exit code 0` (0 error).
  - Vitest 21 suite domain terdampak: **21/21 file, 278/278 tes LULUS** (termasuk `src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts` 14/14).
  - Vitest seluruh repo: 93 file (1.099 tes) lulus; 13 kegagalan statis/env berasal dari baseline pra-eksis sebelum perubahan ini.
  - `$env:NITRO_PRESET='node-server'; npm run build`: `exit code 0` (`.output/nitro.json`).
  - `npm run build:push-worker`: `exit code 0` (`dist/push-worker/firebase-push-worker.mjs`, 804.72 kB).
  - Audit diff: 0 kredensial/secret, 0 em dash (`\u2014`) pada kode & dokumen baru.
- **Layanan & Endpoint Live VPS (`43.156.83.235`)**:
  - Symlink aktif: `/srv/ebrystore/app/.output -> /srv/ebrystore/releases/ebrystore-20261207-08/.output`.
  - `ebrystore.service` (port 3000): `active`, HTTP `200`.
  - `ebrystore-worker2.service` (port 3001): `active`, HTTP `200`.
  - `ebrystore-push-worker.service`: `active`, bundle `804.727` byte terbarui, `web_push_configured`, `realtime_channel_status: SUBSCRIBED`.
  - `https://app.ebrystore.my.id/`, `/bantuan`, `/artikel`: HTTP `200`; `https://dash-sysadmin.ebrystore.my.id/admin`: HTTP `302` (redirect login admin).

---

## Rekomendasi Peningkatan Menuju 9.5+ / 10

1. **Sinkronisasi Baseline Proteksi ke GitHub**: commit & push berkas aturan/dokumentasi (`AGENTS.md`, `.agents/rules/protected-e2e-baseline.md`, `docs/engineering/pecutai/*`) ke `main` setelah disetujui pemilik.
2. **Pembersihan 13 Tes Vitest Pra-Eksis**: selesaikan kegagalan tes lama (termasuk kelas warna off-palette di `settings.whatsapp.tsx` dan kontrak lama yang sudah berevolusi) agar `npm run test:unit` global 100% hijau.
3. **Uji E2E Multi-Akun Sintetis**: jalankan skenario browser 2-3 sesi (Buyer, Seller, Finance A + Finance B) pada alur checkout -> rekber -> notifikasi -> pencairan/refund, serta konfigurasikan kredensial FCM di `/etc/ebrystore/firebase-push.env` apabila push Android native diaktifkan.
