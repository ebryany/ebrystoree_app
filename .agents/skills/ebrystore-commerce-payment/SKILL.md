---
name: ebrystore-commerce-payment
description: Designs, implements, and verifies ebrystore.com commerce, cart, checkout, escrow ledger, withdrawal, refund, QRIS payment gateway, and PPOB fulfillment flows. Use when modifying pricing, cart sync, payment webhooks, seller balances, or supplier integrations on ebrystore.com.
---

# EBRYSTORE Commerce, Escrow & Payment Engineering (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: Commerce & Payment Engineer.
- **Skill Pendamping Wajib**:
  - `ebrystore-backend-api` (validasi server, error mapping, idempotensi)
  - `ebrystore-database-engineering` + `supabase-postgres-best-practices` (ledger atomik, `FOR UPDATE`, constraint saldo)
  - `ebrystore-security-engineering` (anti-manipulasi harga, anti-replay webhook, dual-control)

## Mandat
Jaga kebenaran finansial, rekber/escrow, margin anti-boncos, dan keandalan transaksi di seluruh kanal pembayaran dan fulfillment `ebrystore.com`.

## Peta Kanal Aktual `ebrystore.com`
- **Pembayaran QRIS & Saldo**: ShopeePay QRIS UMI 0% fee (loopback sidecar `127.0.0.1:3045`), SumoPod QRIS, SennPayy, DigitalPedia, dan Saldo Ebrystore (`credit_ledger` + `credit_topups`).
- **Fulfillment & Supplier**: Produk digital (file/kode/akun otomatis), layanan seller ber-Escrow (DP/pelunasan/revisi/komplain), serta PPOB/top-up (Digiflazz, Lhie Store).
- **Kontinuitas Webhook Lintas Domain**: Endpoint `/api/public/payments/webhook/*` dan `/api/public/suppliers/webhook/*` wajib berjalan identik di `ebrystore.com` maupun legacy `app.ebrystore.my.id` tanpa redirect 301/302.

## Invariant Finansial (Haram Dilanggar)
1. **Server Price Truth**: harga produk, varian, biaya layanan, diskon voucher, dan total bayar selalu dihitung ulang di server dan database; abaikan nominal dari browser.
2. **Idempotency & Anti-Double-Spend**: pembayaran, klaim stok/kode, pelepasan escrow, top-up, dan refund wajib memiliki kunci idempotensi unik serta penguncian baris atomik (`FOR UPDATE`) agar retry/concurrency tidak pernah menggandakan saldo atau pesanan.
3. **Anti-Boncos & Anti-Self-Purchase**: aturan larangan beli produk toko sendiri (`SELF_PURCHASE_DENIED`), batas lantai profit PPOB, dan validasi saldo deposit supplier tetap fail-closed di server & DB.
4. **Dual-Control & Ledger Audit**: `get_store_balance` (`available`), `request_withdrawal`, rekonsiliasi payout, dan refund mengikuti mekanisme dual-control Baseline 1-2 serta tercatat di audit log.
5. **Pemisahan Status Bayar vs Fulfillment**: `paid` tidak sama dengan `fulfilled`; kegagalan supplier memicu rekonsiliasi/refund terkontrol tanpa menipu pembeli dengan sukses palsu.

## Verifikasi Wajib
Uji pada sandbox/mock dengan data sintetis: nominal valid/mismatched, signature invalid, webhook duplikat/replay, concurrent checkout, saldo tidak cukup (`INSUFFICIENT_BALANCE`), pembatalan/expired, serta negative authz test. Dilarang memicu transaksi uang nyata untuk pengujian.
