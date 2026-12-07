# Peta Layar, Navigasi, & Pola Interaksi Aplikasi Mobile EBRYSTORE

Dokumen ini memetakan seluruh layar mobile berdasarkan alur pengguna nyata pada web EBRYSTORE, dioptimalkan untuk ukuran ponsel `360px` hingga `430px` (one-handed ergonomics) serta mendukung mode **Pembeli (Buyer + Teras)** dan **Seller** dalam satu aplikasi dengan perpindahan peran yang mulus.

---

## 1. Struktur Navigasi Utama (Dual-Mode Shell)

Seperti versi web (`DashboardLayout` vs `SellerLayout`), pengguna dapat beralih mulus antara mode **Akun Pembeli** dan **Dashboard Toko** (jika akun memiliki toko aktif, atau tombol **Buka Toko** bila belum).

### 1.1 Mode Pembeli - 5 Tab Bawah (`BuyerTabs`)
Menggabungkan akses cepat Marketplace dan Teras Sosial-Commerce tanpa menumpuk header berlapis:

| Tab | Ikon Dual-State | Layar Utama | Register Visual | Badge |
| :---: | :--- | :--- | :--- | :--- |
| **1. Jelajah** | Beranda / Katalog | Beranda Marketplace: pencarian omni, `ActionRequiredCard` (bila ada order pending), kategori cepat, produk digital & jasa pilihan | Marketplace (`#FBFAF6` / `#02181A`) | - |
| **2. Teras** | Feed Sosial | Linimasa Teras (`Untuk Anda` / `Mengikuti` / `Klip`), Teras Notes 24 Jam, tombol `+` komposer cepat | Teras Monokrom (`#FFFFFF` / `#0A0A0A`) | Titik utas baru |
| **3. Pesanan** | Tas Belanja | Daftar Pesanan & Produk Saya (akses unduhan, kode stok, jasa aktif, struk digital) | Marketplace | Angka order aktif/belum bayar |
| **4. Chat** | Gelembung Pesan | Inbox Chat Toko modern (pencarian, filter `Semua / Belum dibaca / Aktif / Disematkan`) | Chat Modern (`.buyer-chat`) | Angka chat belum dibaca |
| **5. Akun** | Avatar / Profil | Profil sosial + saldo MyPay, menu **Dashboard Toko / Buka Toko**, Disukai, PO Custom, Notifikasi, Pengaturan & Tema | Marketplace / Teras | Titik notifikasi belum dibaca |

### 1.2 Mode Seller - 5 Tab Bawah (`SellerTabs`, selaras `seller-bottom-nav.tsx`)
Jika pengguna menekan **Dashboard Toko** (dan `store.status === "active"`), aplikasi berpindah ke shell navigasi Seller:

| Tab | Ikon Dual-State | Layar Utama | Badge |
| :---: | :--- | :--- | :--- |
| **1. Toko** | Store | Ringkasan Toko: Kartu Vault **Saldo siap tarik**, 3 kartu metrik (`Pendapatan dilepas`, `Katalog aktif`, `Reputasi toko`), grid 2-kolom `Yang perlu dikerjakan`, grafik tren 7/14/30 hari, `Langkah biar toko makin ramai`, dan pintasan **Kembali ke Mode Pembeli** | - |
| **2. Pesanan** | Struk | Pesanan Produk Digital & Pesanan Jasa Seller (tab switch, filter status, kirim hasil/kode) | Total order + order jasa butuh aksi |
| **3. Produk** | Kotak | Katalog Produk Digital & Jasa Seller + tombol aksi cepat **+ Jual** (`SellerQuickCreateSheet`) | - |
| **4. Chat** | Gelembung Pesan | Inbox Chat Pelanggan modern (filter `Semua / Belum dibaca / Terbuka / Ditutup / Disematkan`) | Jumlah chat pelanggan belum dibaca |
| **5. Saldo** | Dompet | Keuangan Toko, histori ledger rekber, **Tarik Saldo**, performa toko, & pengaturan toko | - |

*Aturan penting:* saat membuka detail ruang percakapan (`/chat/[id]` atau `/seller/chat/[id]`), **bottom tab bar otomatis disembunyikan** agar ruang baca pesan dan area keyboard composer maksimal, persis seperti perilaku `isChatThreadMobile` / `isMobileChatThread` di web.

---

## 2. Daftar Layar Lengkap (Route Tree Expo Router)

```text
apps/mobile/src/app/
├── (auth)/
│   ├── login.tsx                    # Login email/password + OAuth (Supabase Auth)
│   ├── register.tsx                 # Daftar akun baru
│   └── reset-password.tsx           # Lupa kata sandi
├── (buyer)/
│   ├── _layout.tsx                  # Buyer 5-tab dock + safe-area bottom
│   ├── index.tsx                    # Beranda Katalog & Pencarian Omni
│   ├── teras.tsx                    # Feed Teras + Teras Notes 24 Jam + Klip
│   ├── orders.tsx                   # Pesanan Saya + tab Produk Saya (entitlements)
│   ├── chat.tsx                     # Inbox Chat Pembeli (persist scroll & filter)
│   └── account.tsx                  # Profil, Saldo MyPay, Switch ke Seller, Notifikasi, Pengaturan
├── (seller)/
│   ├── _layout.tsx                  # Seller 5-tab dock (guard toko aktif)
│   ├── index.tsx                    # Ringkasan Toko (Vault + 3 Metrik + Antrean + Tren)
│   ├── orders.tsx                   # Pesanan Produk & Jasa Seller
│   ├── catalog.tsx                  # Kelola Produk & Jasa + Quick Create Sheet
│   ├── chat.tsx                     # Inbox Chat Pelanggan (persist scroll & filter)
│   └── finance.tsx                  # Saldo, Ledger Rekber, Penarikan Dana, Pengaturan Toko
├── product/[slug].tsx               # Detail Produk Digital + varian + CTA Beli Cepat / Chat
├── service/[id].tsx                 # Detail Jasa Seller + durasi/revisi + pesan jasa
├── store/[slug].tsx                 # Etalase Publik Toko + rating + katalog
├── order/[id].tsx                   # Detail Pesanan, QRIS/Manual Pay, Timeline, Struk Digital, Unduh/Kode, Konfirmasi Terima, Refund
├── service-order/[id].tsx           # Detail Pesanan Jasa, serah terima, revisi, komplain, batal overdue
├── chat/[id].tsx                    # Ruang Chat Universal (mode buyer / seller, tanpa bottom dock)
├── thread/[id].tsx                  # Detail Utas Teras & balasan inline
├── notifications.tsx                # Pusat Notifikasi Multi-User + filter domain + tandai semua dibaca
├── wallet.tsx                       # Saldo MyPay, riwayat mutasi, Top-Up bottom sheet
├── help.tsx                         # Pusat Bantuan ringkas & status artikel
└── modals/
    ├── quick-checkout.tsx           # Bottom sheet checkout cepat + pilihan metode bayar
    ├── topup-sheet.tsx              # Bottom sheet isi saldo MyPay
    ├── omni-search.tsx              # Pencarian lintas Produk, Jasa, Toko, dan Teras
    └── compose-thread.tsx           # Komposer utas Teras + lampiran kartu produk/jasa
```

---

## 3. Peta Deep-Link Notifikasi Push (FCM -> Layar Mobile)

Menyelaraskan `action_url` / `metadata.target_url` dari `ebrystore-push-worker.service` ke rute aplikasi mobile (dengan validator internal strict, menolak URL eksternal):

| Path Web (`action_url`) | Tujuan Layar Mobile |
| :--- | :--- |
| `/dashboard/pesanan/:id` | `/order/[id]` |
| `/dashboard/jasa/:id` | `/service-order/[id]` |
| `/dashboard/produk-saya` | `/(buyer)/orders?tab=library` |
| `/dashboard/chat/:id` | `/chat/[id]?mode=customer` |
| `/dashboard/thread/:id` | `/thread/[id]` |
| `/dashboard/notifikasi` | `/notifications` |
| `/dashboard/saldo` | `/wallet` |
| `/seller` | `/(seller)` |
| `/seller/pesanan` | `/(seller)/orders?tab=products` |
| `/seller/jasa-pesanan` | `/(seller)/orders?tab=services` |
| `/seller/chat/:id` | `/chat/[id]?mode=seller` |
| `/seller/keuangan` | `/(seller)/finance` |
| `/seller/produk` | `/(seller)/catalog` |

---

## 4. Aturan Ergonomi & Responsif Layar Kecil (`360px` - `430px`)

1. **Tidak ada header bertumpuk:** maksimal 1 top bar (`56px`) + safe-area top. Pada layar Chat Inbox & Chat Detail, tidak ada banner identitas toko tambahan di atas header chat.
2. **Grid Katalog 2 Kolom Konsisten:** jarak antar kartu `12px` (`gutter`), rasio thumbnail `1:1` atau `4:3`, judul maksimal 2 baris (`numberOfLines={2}`), harga `tabular-nums` memakai warna `price`, rating & terjual ringkas 1 baris.
3. **Kartu Ringkasan Seller:** kartu Vault **Saldo siap tarik** tampil penuh di atas, diikuti grid 2 kolom untuk `Pendapatan dilepas` + `Katalog aktif`, lalu kartu penuh `Reputasi toko` (persis pola `.seller-metric-wide-mobile` pada web!).
4. **Keyboard Handling di Chat & Checkout:** gunakan `KeyboardAvoidingView` / `react-native-keyboard-controller` agar input pesan dan tombol bayar selalu melayang rapi tepat di atas keyboard tanpa melompat atau menutupi pesan terakhir.
5. **Mode Offline & Jaringan Lambat:** tampilkan banner status koneksi ringkas di atas layar Chat (sesuai web: `"Pesan akan dikirim saat internet tersambung"` + antrean kirim lokal di MMKV) dan tombol **Coba lagi** pada seluruh state gagal muat.
