# Audit beranda NataGamestore, 28 Desember 2026

Baseline `29d3612`, repository `D:\project ebrystore\backup`. `C:\Users\febry\Documents\backup` hanya berisi fragmen sumber. Worktree terpisah di drive D menjaga perubahan lokal. Instruksi terakhir melarang browser. Observasi berasal dari HTML HTTP 200, kode dan SQL baca-saja. Risiko visual di bawah adalah inferensi dari struktur, belum pengamatan piksel.

## Batas produk dan data

- `src/routes/nata/index.tsx` memasang `NataHomeCounterView` dalam `NataShell`. Domain mandiri menggunakan `/`, alias lama `/nata`. `terasppob.tsx` memakai `NataHomeView` terpisah. `DESIGN.md` di root berisi arah teal EbryStore. Nata memiliki token sendiri dalam `natagamestore.css`.
- React 19, TanStack Start/Router, Query, Vite, Nitro, motion/react, Supabase JS. HTTP awal memuat kerangka; `getNataStorefrontHome` mengisi game, harga minimum, jumlah SKU siap, banner, nominal kilat, promo, artikel, turnamen, skor, status layanan dan QRIS. Logo URL kosong, aksen `#E11D48`, PPOB aktif. SQL: 28 layanan aktif, 16 ditandai populer, tiga banner aktif tanpa gambar.
- `digiflazz.server.ts` dan `matchSkusForGame` memasangkan merek, SKU dan ketersediaan. Harga jual, pembulatan, margin, flash sale dan kuota dihitung server. `topup.$slug` menerima SKU; checkout memvalidasi tujuan, voucher, biaya dan total. Pembayaran saldo member atau QRIS, invoice, worker pengiriman, refund dan riwayat tetap menggunakan kontrak lama. Pembelian langsung tanpa keranjang.
- Sesi member Nata dan token tamu terpisah dari admin. RLS aktif dan SELECT anon ditolak pada `nata_games`, `nata_brand_settings`, `nata_dedicated_catalog_cache`, `nata_flash_sales`, `nata_orders`, `nata_members`. Pemeriksaan terbatas pada tabel itu. Jalur beranda memakai server functions; tidak ditemukan Edge Function bernama Nata di `supabase/functions`. Kunci server tetap di server. Canonical dan metadata dikelola route induk.
- Ikon WebP lokal 256 px, SVG kategori dan sampul yang diatur admin melalui `NataGameAppIcon`. Tidak memerlukan aset baru.

## Temuan dan prioritas

1. HTML awal menampilkan enam pintasan statis sebelum verifikasi visibilitas. Nilai `is_popular` merupakan pilihan admin, bukan data frekuensi pencarian. Paket `featured-*` tanpa kuota dapat muncul di Promo. Footer menjanjikan biaya nol meski biaya dinamis.
2. Tautan beli ulang membawa UID dan zona di URL serta belum menyaring transaksi gagal. Riwayat lokal berisi tautan invoice, berbeda dari beli ulang member.
3. Hasil pencarian muncul dua kali. Pencarian teks literal tidak mengerti contoh FF di placeholder. Tab kategori mereset kata kunci. Tidak ada pengurutan harga. Daftar kiri memakan lebar grid desktop.
4. Banner tanpa gambar, jalur pintasan dan top-up kilat bersaing di awal halaman. Banner bergerak otomatis; teks klaim waktu dan biaya tidak mengikuti status. Mobile menempatkan pilihan nominal setelah seluruh banner. Judul utama tidak ada di HTML awal.
5. Jalur utama: pilih produk atau cari, pilih nominal, cek tujuan dan total, bayar, lacak. Pertahankan fitur promo terjadwal, komunitas, legal, profil, reward dan tautan lama. Jangan menambah testimoni tanpa bukti.
