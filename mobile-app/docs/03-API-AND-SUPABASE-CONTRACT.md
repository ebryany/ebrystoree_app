# Kontrak Backend API Baru & Integrasi Supabase Produksi

Dokumen ini menjadi panduan desain modul endpoint pada `apps/api` (Hono) yang dibangun dari 0 di atas **database Supabase produksi yang sama** (`wcxaheqnnsbhifpgiedk`).

**Aturan Keras:**
1. Jangan memakai atau memodifikasi endpoint lama `/api/mobile/v1/*` milik web.
2. Jangan melemahkan atau menimpa kontrak **Protected Hardened E2E Baseline (`105aece`)** yang tercatat di `docs/engineering/pecutai/HARDENED_BASELINE_20261207.md`.
3. Semua mutasi keuangan, escrow, stok, dan status pesanan **wajib memanggil RPC PostgreSQL produksi yang sudah terverifikasi**, bukan mengulang logika saldo dengan `UPDATE` manual dari aplikasi.

---

## 1. Standar Autentikasi, Kontrak Error, & DTO

### Autentikasi Request (`apps/api`)
- Setiap endpoint privat wajib membaca header `Authorization: Bearer <supabase_access_token>`.
- Middleware memverifikasi token menggunakan Supabase Auth (`getUser(token)`) dan menyuntikkan `userId` + konteks klien terautentikasi. **Fail-closed:** token kosong, rusak, kadaluarsa, atau gagal verifikasi selalu mengembalikan `401 Unauthorized`.
- Role/ownership (mis. pemilik toko aktif di `stores.user_id = userId AND status = 'active'`) **selalu dicek ulang di server/DB**, tidak pernah dipercaya dari payload mobile.

### Format Response Seragam
```json
// Sukses
{ "ok": true, "data": { ... }, "meta": { "nextCursor": null } }

// Gagal (aman untuk UI, tanpa stack trace / pesan mentah PostgREST)
{ "ok": false, "error": { "code": "INSUFFICIENT_BALANCE", "message": "Saldo siap tarik tidak mencukupi." } }
```

---

## 2. Pemetaan Modul API (`apps/api/src/routes/`) <-> Supabase Produksi

### 2.1 Auth, Profil, & Perangkat (`/v1/me/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak |
| :--- | :---: | :--- | :--- |
| `/v1/me/bootstrap` | `GET` | `profiles`, `stores`, `notifications` (unread count), `unread_inquiry_counts()` | 1 panggilan ringan saat buka aplikasi untuk memuat profil, status punya toko aktif, dan seluruh badge dock. |
| `/v1/me/profile` | `PATCH` | `profiles`, `social_profiles`, Storage `avatars` | Validasi Zod ketat; unggahan foto wajib hapus EXIF/GPS & cek magic bytes di server. |
| `/v1/me/push-tokens` | `POST` / `DELETE` | Tabel device push token (dipakai `ebrystore-push-worker`) | Daftar token FCM saat login/refresh; wajib cabut token perangkat saat logout. |

### 2.2 Katalog & Pencarian (`/v1/catalog/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak |
| :--- | :---: | :--- | :--- |
| `/v1/catalog/home` | `GET` | `digital_products`, `marketplace_services`, `categories`, `stores` | DTO ramping (id, slug, name, price, discount_price, thumbnail_url, rating, store summary). Hanya status publik (`approved`/`published`) dari toko aktif. |
| `/v1/catalog/products` | `GET` | `digital_products`, `categories` | Filter kategori, harga, urutkan, pencarian teks, paginasi cursor (`limit <= 24`). |
| `/v1/catalog/products/:slug` | `GET` | `digital_products`, `stores`, `product_reviews` | Termasuk varian, `delivery_mode`, stok efektif (`maxQty = 1` jika `code`/`unique`), dan ulasan terbaru. |
| `/v1/catalog/services` & `/:id` | `GET` | `marketplace_services`, `stores` | Wajib filter `status = 'approved'` & perjanjian aktif. |
| `/v1/catalog/stores/:slug` | `GET` | `stores`, `digital_products`, `marketplace_services` | Profil toko publik, rating, dan etalase. |

### 2.3 Checkout, Pembayaran, & Pesanan Pembeli (`/v1/orders/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak & Invariant Wajib |
| :--- | :---: | :--- | :--- |
| `/v1/orders/checkout` | `POST` | `orders`, `order_items`, `digital_products` | Wajib `Idempotency-Key` stabil; harga & diskon dihitung ulang 100% di server; tegakkan `maxQty = 1` untuk `delivery_mode IN ('code', 'unique')`; dukung `variantId`. |
| `/v1/orders/:id/pay` | `POST` | `payment_events`, gateway QRIS / saldo | Saat berpindah metode bayar/gateway/manual, wajib batalkan QR provider lama setelah CAS berhasil (mengikuti baseline `105aece`). |
| `/v1/orders` & `/v1/orders/:id` | `GET` | `orders`, `order_items`, `digital_order_receipts`, `digital_entitlements` | Filter status + cursor; hanya milik `auth.uid()`. |
| `/v1/orders/:id/confirm-receipt` | `POST` | RPC `confirm_digital_receipt` | Melepas escrow ke saldo seller sesuai aturan rekber; cek `delivery_mode !== 'code'`. |
| `/v1/orders/:id/download` | `POST` | `digital_entitlements`, Storage bucket privat | Default-deny: verifikasi kepemilikan, status lunas, kuota unduh, keluarkan signed URL TTL singkat. |
| `/v1/orders/:id/refund` | `POST` | RPC `request_refund` | Validasi alasan & jendela kelayakan di server/RPC. |
| `/v1/service-orders/*` | `GET` / `POST` | `marketplace_service_orders`, RPC `cancel_overdue_service_order`, `open_service_complaint` | Mendukung alur jasa seller, revisi (`revision_requested` bisa batal overdue), dan komplain. |

### 2.4 Chat Pembeli & Seller (`/v1/chats/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak & Invariant Wajib |
| :--- | :---: | :--- | :--- |
| `/v1/chats` | `GET` | `product_inquiries`, `unread_inquiry_counts()` | Parameter `role=buyer\|seller`, filter `all\|unread\|open\|closed`, cursor pagination. |
| `/v1/chats/:id/messages` | `GET` | `product_inquiry_messages` | Window 50 pesan per halaman (`before` cursor), verifikasi peserta thread. |
| `/v1/chats/:id/messages` | `POST` | `product_inquiry_messages`, `notifications` | Dukung `clientMessageId` (idempotensi 0ms optimistic), deteksi risiko off-platform, deduplikasi notifikasi per thread, dan pemicu push ke lawan bicara saja (bukan pengirim). |
| `/v1/chats/:id/messages/:msgId` | `PATCH` / `DELETE` | RPC `edit_inquiry_message` (batas 15 menit), `soft_delete_inquiry_message` | Menjaga `original_body` untuk audit. |
| `/v1/chats/:id/messages/:msgId/react` | `POST` | RPC `toggle_inquiry_message_reaction` | Toggle reaksi emoji tervalidasi. |
| `/v1/chats/:id/read` & `/unread` | `POST` | RPC `mark_inquiry_read`, `mark_inquiry_unread` | `mark_inquiry_read` otomatis menandai notifikasi chat terkait sebagai terbaca. |
| `/v1/chats/:id/attachments` | `POST` | Storage chat privat | Cek MIME/ukuran (foto/dokumen/VN `audio/webm` atau `audio/mp4` <= 10 MB), hapus EXIF, signed URL TTL pendek. |
| `/v1/chats/:id/status` | `PATCH` | `product_inquiries` | Khusus Seller/peserta berwenang untuk menutup atau membuka kembali percakapan. |

### 2.5 Teras Sosial-Commerce (`/v1/teras/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak |
| :--- | :---: | :--- | :--- |
| `/v1/teras/feed` | `GET` | `social_posts`, `social_profiles`, `social_notes`, `social_post_likes`, `social_post_bookmarks` | Feed cursor (`Untuk Anda` / `Mengikuti` / `Klip`), DTO ramping + kartu produk/jasa tertaut. |
| `/v1/teras/posts` & `/:id` | `GET` / `POST` / `DELETE` | `social_posts`, `social_post_freebies` | Buat utas, balasan inline, polling, dan lampiran produk/jasa. |
| `/v1/teras/posts/:id/engage` | `POST` | `social_post_likes`, `social_post_reactions`, `social_post_bookmarks`, `social_post_poll_votes` | Aksi 1-ketuk idempoten untuk optimistik UI. |
| `/v1/teras/notes` | `GET` / `POST` / `DELETE` | `social_notes` | Catatan 24 jam di rail atas Teras. |

### 2.6 Dashboard Seller & Keuangan (`/v1/seller/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak & Invariant Wajib |
| :--- | :---: | :--- | :--- |
| `/v1/seller/overview` | `GET` | `stores`, `get_store_balance`, `seller_ledger`, `orders`, `marketplace_service_orders`, `product_inquiries` | Mengembalikan saldo Vault (`available`, `held`, `refunded`), 3 metrik utama, 6 angka antrean kerja, tren 7/14/30 hari, dan kesiapan toko. |
| `/v1/seller/products` & `/:id` | `GET` / `POST` / `PATCH` | `digital_products` | Wajib cek `stores.status === 'active'`; lindungi produk reseller (`reseller_catalog_id IS NULL` untuk mutasi manual); restock kode/file unik memakai `seller_ingest_stock_codes` tanpa menurunkan status `approved`. |
| `/v1/seller/orders` & `/service-orders` | `GET` / `POST` | `orders`, `marketplace_service_orders` | Filter server-side, pengiriman hasil jasa, dan pemantauan konfirmasi pembeli. |
| `/v1/seller/withdrawals` | `GET` / `POST` | `withdrawals`, RPC `get_my_withdrawal_policy`, `request_withdrawal` | Wajib fail-closed (`available` non-NULL, `net > 0`, menyertakan `fee_flat_amount`), tidak pernah menghitung saldo secara manual di luar RPC. |

### 2.7 Notifikasi Multi-User (`/v1/notifications/*`)
| Endpoint | Metode | Tabel / RPC Supabase | Catatan Kontrak & Invariant Wajib |
| :--- | :---: | :--- | :--- |
| `/v1/notifications` | `GET` | `notifications` | Paginasi cursor, filter domain (`semua`, `pesanan`, `sosial`, `toko`), mengembalikan `action_url` dan `metadata` tervalidasi. |
| `/v1/notifications/:id/read` & `/read-all` | `POST` | `notifications` (hanya kolom `read_at`) | Patuh least-privilege `GRANT UPDATE (read_at)` pada role `authenticated`. |

---

## 3. Daftar Invariant Produksi yang Dilarang Dilanggar

1. **Rekber & Saldo:** selalu baca `get_store_balance(_store_id)` dengan key `'available'` (tidak pernah membuat query saldo ad-hoc yang mengabaikan dana ditahan/refund).
2. **Webhook & Rekonsiliasi:** webhook gateway pembayaran tetap ditangani oleh worker/endpoint produksi yang menjalankan `runPostOrderSettlementHooks` agar tidak terjadi settlement ganda antara web dan API mobile.
3. **Notifikasi & Deep-Link:** validasi seluruh `action_url` / `metadata.target_url` hanya ke path internal yang dikenali aplikasi mobile; tolak skema berbahaya (`javascript:`, `file:`, domain eksternal tak tepercaya).
4. **Realtime Channel:** gunakan publikasi yang sudah terdaftar (`product_inquiries`, `product_inquiry_messages`, `digital_order_receipts`, `notifications`, `digital_products`) dan pastikan unsubscribe rapi saat layar unmount atau aplikasi masuk background lama.
