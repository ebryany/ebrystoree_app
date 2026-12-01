# Supplier Lhie Store (Multi-Produk & Kalkulator Margin)

Status: implementasi lokal beserta migrasi `20261201060000`, `20261201070000`, `20261201071000`, `20261201072000`, dan `20261201073000` diterapkan pada database aktif (`wcxaheqnnsbhifpgiedk`). Dashboard admin, sinkronisasi katalog Lhie, kalkulator margin, upload gambar produk, deteksi & tampilan stok langsung (`lhie_product_stock`, `ensureLhieProductFreshness`), akses pembeli, dan endpoint worker sudah tersedia. Jadwal worker belum dipasang di server; pembelian masih dijeda secara default sampai API key aktif dan admin mencabut jeda.

## Alur yang diuji

1. **Sinkronisasi Katalog & Kalkulator (`20261201070000`)**: Admin menekan **Ambil Produk Lhie** pada `/admin/settings/supplier` (dibatasi `allowLhieRequest("admin")` 6/menit). Server menarik seluruh halaman `/products` Lhie Store via `fetchAllLhieCatalog` dan menyimpan snapshot ke `lhie_private.catalog_cache` melalui `lhie_save_catalog_snapshot`, sekaligus menyinkronkan `available` dan `checked_at` produk yang sudah dimapping.
2. **Kalkulator Margin & Publish Multi-SKU**: Kalkulator (`lhie-margin.ts`) menghitung harga jual (`percent` / `fixed` / `custom`, pembulatan ke atas Rp1/Rp100/Rp500/Rp1.000), simulasi biaya gateway, biaya admin platform, break-even modal, dan rekomendasi batas modal. Admin dapat langsung menerbitkan produk kode baru (`store_id = NULL, delivery_mode = 'code'`) atau memperbarui produk platform eksisting melalui `lhie_publish_product` (batas satu SKU Lhie per produk Ebrystore, tanpa batas satu SKU global seperti pilot awal) serta mengaktifkan/menonaktifkan/melepas mapping lewat `lhie_toggle_mapping` (`SUPPLIER_ACTIVE_JOBS_EXIST` memblokir penghapusan bila masih ada job non-`ready`).
3. **Checkout & Pembelian Terjaga**: Checkout menyimpan mapping produk dan batas biaya pada item pesanan. Ketersediaan supplier memakai status `active`, `available`, dan pengecekan terakhir maksimal lima menit (`lhie_product_available`), serta batas modal tidak pernah melebihi harga jual efektif (`max_cost_idr <= LEAST(price, discount_price)`). Worker `runLhieTick` otomatis memperbarui snapshot katalog via `lhie_save_catalog_snapshot` bila terdapat lebih dari satu mapping aktif.
4. Pelunasan lewat saldo, gateway, atau verifikasi manual mengubah pekerjaan menjadi `awaiting_approval`. Di **Admin → Transaksi → Supplier Lhie Store**, sesi portal admin dengan izin `settings.manage` dan `payments.verify` dapat mengecek saldo, memantau metrik laba realisasi/proyeksi, dan menyetujui total IDR hingga batas modal SKU dan subtotal item. Kutipan berlaku lima menit untuk dispatch pertama; jeda atau perubahan kredensial menuntut kutipan baru jika belum dikirim.
5. Sebelum mengirim POST, worker memeriksa ulang refund dan masa berlaku hak akses sambil mencatat niat kirim. Worker memakai payload dan key yang sama saat hasil pembelian tidak pasti. Jika refund mulai sesudah pemeriksaan dan pembelian telanjur diterima Lhie, database mencatat invoice supplier untuk review tanpa menyerahkan hasil. Worker baru menerima satu unit utuh saat API melaporkan pengiriman `ready` dan pemenuhan `complete`, tanpa status refund atau review.
6. Database menerima penyerahan terenkripsi hanya dari worker yang memegang klaim pemrosesan yang masih aktif. Backend pembeli harus menurunkan identitas dari sesi terverifikasi saat membaca hasil. Refund menahan akses; hasil siap tidak mengubah pesanan menjadi `completed` tanpa konfirmasi pembeli.

Kode Lhie tidak masuk stok lokal atau notifikasi. Integrasi ini tidak menambah saldo, mengubah pencairan seller, membuka API reseller untuk seller lain, atau melakukan refund supplier otomatis.

## Cara mengulang pengujian

```powershell
node .\node_modules\vitest\vitest.mjs run src/lib/__tests__/lhie-store.test.ts src/lib/__tests__/lhie-admin-credentials.test.ts src/lib/__tests__/lhie-margin.test.ts
$env:EBRY_PGLITE_MODULE='<path absolut modul @electric-sql/pglite lokal>'
node .\node_modules\vitest\vitest.mjs run src/lib/__tests__/lhie-pilot-sql.test.ts
```

Fixture berjalan di PostgreSQL PGlite terisolasi. Tes memanggil fungsi pelunasan dan penerimaan yang diambil dari migrasi repo, dengan skema pendukung yang dipangkas. Ini bukan uji seluruh histori migrasi Supabase atau bukti kompatibilitas produksi.

## Pengoperasian dan batas rilis

- API key Lhie Store dan status aktif/nonaktif koneksi dikonfigurasi langsung dari **Admin → Transaksi → Supplier Lhie Store** (bukan di `.env`). Key dienkripsi di server memakai `crypto.server.ts` (AES-256-GCM; memakai `SETTINGS_ENCRYPTION_KEY` bila diset atau turunan HKDF dari `SUPABASE_SERVICE_ROLE_KEY`) lalu disimpan di `lhie_private.control.api_key_enc` dan tidak pernah dikirim kembali ke browser atau `audit_logs`. Cabut key yang sudah bocor sebelum memasang pengganti; jangan mengirim key lewat chat atau mengulang rotasi kunci enkripsi saat masih ada hasil lama tanpa prosedur migrasi.
- Jadwalkan `POST /api/public/jobs/lhie-fulfillment` satu kali per menit dengan `Authorization: Bearer <JOBS_CRON_TOKEN>` melalui scheduler internal. Endpoint membatasi satu tick per menit untuk akun pilot; tiap tick menangani paling banyak satu job dan satu pemeriksaan SKU. Pengecekan admin dibatasi terpisah maksimal enam per menit. Pantau `503` dan antrean review, bukan hanya HTTP 200. Scheduler belum dijalankan di VPS.
- Jeda menutup checkout dan dispatch baru. Permintaan yang telah mendapat izin dispatch masih dapat diterima Lhie. Pembelian yang sudah diketahui tetap dipantau saat jeda, kecuali ada refund atau hak akses diblokir. Jika refund ditolak dan akses kembali sah, polling hanya dilanjutkan untuk pembelian yang ID-nya sudah diketahui; niat yang belum pernah dikirim perlu persetujuan baru.
- Sebelum aktivasi, cocokkan histori dan definisi RPC Supabase yang aktif, uji migrasi di staging terisolasi, dan verifikasi jalur bayar, admin, worker, serta pembeli. Akses baca Lhie dan satu pembelian nyata perlu persetujuan terpisah. Jangan aktifkan mapping di produksi untuk pengujian ini.
- Jika staging tidak lulus, biarkan pembelian dijeda dan jangan hapus tabel job atau hasil terenkripsi. Untuk pilot yang sudah pernah menerima pesanan, selesaikan pengiriman atau rekonsiliasi sebelum mematikan worker atau mengembalikan versi aplikasi yang belum bisa membuka hasil.

### Rekonsiliasi debit dan rotasi key

1. Untuk invoice supplier yang tercatat, cocokkan ID pesanan lokal, invoice, nominal IDR, SKU, dan status refund di akun Lhie yang sama. Jangan menyalin hasil pembeli ke log, tiket, atau dashboard admin.
2. Jika invoice belum tercatat setelah dispatch, cek riwayat Lhie dan minta konfirmasi supplier bila pencocokan tidak pasti. Jangan beli ulang dengan key idempotensi baru atau me-refund otomatis hanya karena timeout. Retry otomatis memakai payload identik dan versi kredensial yang sama paling lama 23 jam sejak dispatch pertama, serta tetap mengikuti batas percobaan.
3. API tidak menyediakan identitas akun stabil melalui `/balance`. Pilot memakai fingerprint server-only dari kredensial (bukan key mentah). Setelah perubahan key, pesanan yang belum dikirim dapat dikutip ulang; pesanan yang pernah dikirim masuk review, termasuk jika key baru ternyata milik akun yang sama. Untuk rotasi terencana, jeda pembelian dan selesaikan antrean sebelum mengganti key. Jika key terpapar, cabut segera dan lakukan rekonsiliasi manual. Jangan mengganti akun reseller di tengah pilot.
4. Catat hasil penelusuran di kanal operasional privat tanpa kredensial. Kasus ambigu tetap ditahan. Pilot belum menyediakan tombol untuk membebaskan hold rekonsiliasi atau melakukan refund supplier; gunakan proses refund Ebrystore dengan otorisasi yang berlaku bila barang tidak bisa diserahkan.

### Keputusan tampilan

Admin memakai energi/ritme/gerak 1/2/1: antrean ada di atas karena keputusan debit lebih penting dari konfigurasi; angka tabular membantu membandingkan total dan batas modal. Hasil pembeli memakai panel penerimaan Ebrystore yang sama agar membuka produk tidak disalahartikan sebagai konfirmasi. Form mengikuti panduan `forms`, khususnya label terlihat, validasi native, POST, dan umpan balik saat submit.
