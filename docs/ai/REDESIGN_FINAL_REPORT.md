# Beranda NataGamestore, 28 Desember 2026

## Hasil implementasi

Beranda mandiri merender katalog publik di server. Produk utama mengikuti pilihan Top Up Kilat. Harga, status, dan tautan nominal berasal dari katalog Nata. Pencarian mendukung alias, kombinasi kategori, filter ketersediaan dan pengurutan. Promo memerlukan SKU yang cocok, diskon, kuota dan waktu berlaku. Banner admin tetap dapat dibuka manual. Klaim biaya nol diperiksa terhadap konfigurasi QRIS dan tingkatan biaya aktif.

Cache server 10 detik hanya menyimpan data publik. React Query memakai kunci terpisah, waktu segar 25 detik dan pembaruan berkala 60 detik. Harga dan ketersediaan dapat berubah sebelum checkout. Beli ulang dari beranda meneruskan nomor invoice lewat sessionStorage. Alur verifikasi checkout, pembayaran, harga, markup, saldo, autentikasi, dan halaman TerasPPOB tetap memakai implementasi sebelumnya.

## Bukti nonvisual

- Build Nitro `node-server` berhasil. Ada 12 WOFF2. Bundle `nata-WdcGD-pA.js`, SHA-256 `2b002b99c34b07a7f495b1364840e00210577c0e23043edc8c1aaf36b0d4b82e`.
- HTML awal sebelum perubahan tidak memiliki H1. Build final memuat satu H1, 12 kartu awal dan tautan sesuai host. Pemeriksaan lokal mencakup 41 URL tautan dan gambar, tanpa kegagalan. Nilai rahasia yang tersedia untuk pemeriksaan lokal tidak ditemukan di HTML dan JS publik.
- ESLint terarah dan `git diff --check` lulus. Lima tes baru lulus. Uji React sementara di Node memeriksa ganti game, SKU, filter, urutan, pencarian, reset dan dompet. Simulasi SQL refund lokal lulus.
- Suite lengkap awal: 1.345 lulus, 26 gagal, 3 dilewati, satu suite gagal dimuat. Pada 19 berkas bermasalah di `29d3612` ditemukan 25 kegagalan dan satu suite gagal dimuat. Regresi tambahan pada tautan masuk diperbaiki. Uji ulang terarah Nata: 33/34 lulus; tes lama mengharapkan `200020` di adaptor ShopeePay. Suite lengkap tidak diulang setelah perbaikan.
- TypeScript masih melaporkan delapan kesalahan pada modul SEO dan `digiflazz-runtime.server.ts`, tanpa temuan pada berkas yang diubah.
- Pemeriksaan deklarasi CSS: 2 kolom pada 360/390/430, 4 pada 768, 5 pada 1024 dan 6 pada 1280/1440/1920 px. Kontras putih terhadap #E11D48 sebesar 4,70:1. Browser, tangkapan layar, layout aktual, fokus visual, hidrasi dan pengukuran Core Web Vitals belum diuji.

## Kondisi operasional

Saat uji awal tersedia lima tautan nominal. Saat uji akhir pengaman deposit aktif: saldo sumber `shared_ebrystore` berada di bawah batas Nata menurut SQL baca-saja. Beranda menampilkan pesan jeda dan menonaktifkan nominal. Tidak dilakukan pengisian saldo, perubahan pengaman, pembayaran, OTP, refund nyata atau migrasi. Informasi waktu pemrosesan dari banner admin belum dibuktikan dengan transaksi nyata.
