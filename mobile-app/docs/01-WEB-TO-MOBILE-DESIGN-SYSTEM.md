# Laporan Bedah Design System Web Ebrystore untuk Pengembangan Aplikasi Mobile

**Sumber Fakta Kode Web:** `DESIGN.md`, `src/styles.css`, `src/routes/__root.tsx`, `src/components/ebry/status.tsx`, `src/components/ebry/states.tsx`, `src/components/ebry/cards.tsx`, `src/components/threads/threads-nav-rail.tsx`, `src/components/seller/seller-bottom-nav.tsx`, `src/components/chat/chat-split.tsx`, `src/components/chat/chat-window.tsx`, `src/routes/_authenticated/dashboard.tsx`, `src/routes/_authenticated/seller.tsx`, `src/routes/_authenticated/seller.index.tsx`.

---

## 1. Ringkasan Identitas & 3 Register Visual Web

Versi web Ebrystore **tidak memakai satu tampilan generik** untuk semua halaman. Secara aktual, web menggunakan **3 register visual terukur** yang berbagi fondasi tipografi, radius kontrol, dan aturan aksesibilitas yang sama:

| Register Visual | Cakupan Layar | Karakter Permukaan | Aksen Dominan |
| :--- | :--- | :--- | :--- |
| **1. Marketplace & Seller** | Beranda katalog, Produk/Jasa, Checkout, Pesanan, Struk, Dashboard Seller (`/seller/*`) | Kertas ivory hangat (`#FBFAF6`) di terang, deep ink-teal (`#02181A`) di gelap; kartu putih (`#FFFFFF`) dengan border tipis `1px` dan elevasi rendah. Kartu saldo Seller memakai permukaan vault gelap (`#002A2D`) berpola titik halus. | Deep Ink-Teal (`#003F42` light / `#73D1CA` dark), harga coral-brick (`#A52C18` / `#F28058`), amber hangat (`#F4B93C`). |
| **2. Teras Sosial-Commerce** | Feed Teras, Klip/Reels, Profil Sosial, Utas, Pengaturan Teras (`/dashboard`, `/dashboard/profil`, `/dashboard/thread/*`) | Monokrom bersih bergaya Meta Threads / iOS: latar `#FFFFFF` / `#FAFAFA` (light) dan `#0A0A0A` / `#050505` (dark), garis pemisah halus, tab aktif bergaris bawah tunggal tanpa pil ganda, dock bawah kaca buram tipis. | Teks/ikon monokrom kontras tinggi; Ink-Teal hanya untuk lencana unread, tautan commerce, dan CTA Beli Cepat. |
| **3. Chat Modern & Pop-Up Transaksi** | Chat Pembeli (`/dashboard/chat/*`), Chat Seller (`/seller/chat/*`), Quick Checkout, Top-Up Sheet, Struk | Seluruh chat memakai token `.buyer-chat` (kanvas latar netral, header kartu bersih tanpa bar hijau WhatsApp dan tanpa badge teknis `Live`, bubble keluar memakai tint `11%` primary di atas card). Pop-up singkat memakai material kaca tipis (`blur 12px`); form panjang & konfirmasi destruktif wajib permukaan solid/opak. | Ink-Teal untuk tombol kirim, badge unread, filter aktif, dan centang baca biru (`#0084C5` / `#4DBDE5`). |

**Pelajaran penting untuk tim Mobile:** jangan mencampur latar krem Marketplace ke dalam feed Teras, dan jangan mengembalikan header hijau WhatsApp lama pada layar Chat. Pertahankan pemisahan 3 register ini lewat `theme.surfaces` agar aplikasi mobile langsung terasa satu merek dengan web.

---

## 2. Tabel Token Warna Web (OKLCH) ke Mobile (Hex Terverifikasi)

React Native (`StyleSheet`) dan Jetpack Compose (`Color(0xFF...)`) membutuhkan nilai sRGB/Hex yang pasti (bukan `oklch(...)` atau `color-mix(...)`). Tabel berikut dikonversi secara matematis langsung dari `src/styles.css` (Light `:root`, Dark `.dark`, dan `.buyer-chat`):

### 2.1 Token Inti Marketplace, Seller, & Chat

| Token | Web OKLCH (Light) | Mobile Hex (Light) | Web OKLCH (Dark) | Mobile Hex (Dark) | Penggunaan di Mobile |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `background` | `oklch(0.985 0.006 95)` | `#FBFAF6` | `oklch(0.19 0.03 205)` | `#02181A` | Kanvas layar Marketplace, Seller, & area riwayat Chat |
| `foreground` | `oklch(0.22 0.03 205)` | `#071F21` | `oklch(0.96 0.008 95)` | `#F3F2EC` | Teks utama, judul, angka saldo & harga normal |
| `card` | `oklch(1 0 0)` | `#FFFFFF` | `oklch(0.24 0.035 203)` | `#062427` | Permukaan kartu, header Chat, bubble masuk (`chatIn`) |
| `surface` | `oklch(0.965 0.01 95)` | `#F5F3EC` | `oklch(0.23 0.033 203)` | `#062124` | Sub-panel, empty state well, chip filter inaktif |
| `surfaceSelected` | `oklch(0.94 0.024 195)` | `#DAF1F0` | `oklch(0.31 0.045 200)` | `#0D3739` | Ikon shortcut aktif, baris terseleksi, quote hover |
| `primary` | `oklch(0.33 0.062 200)` | `#003F42` | `oklch(0.8 0.09 190)` | `#73D1CA` | CTA utama, filter aktif, badge unread, tombol kirim chat |
| `primaryForeground` | `oklch(0.98 0.008 95)` | `#FAF8F3` | `oklch(0.19 0.03 205)` | `#02181A` | Teks/ikon di atas `primary` |
| `secondary` | `oklch(0.94 0.014 195)` | `#E1EEEE` | `oklch(0.29 0.04 203)` | `#0E3134` | Tombol sekunder & kontainer lembut |
| `secondaryForeground` | `oklch(0.3 0.05 200)` | `#023538` | `oklch(0.96 0.008 95)` | `#F3F2EC` | Teks di atas `secondary` |
| `muted` | `oklch(0.95 0.009 190)` | `#E8F0F0` | `oklch(0.28 0.032 203)` | `#142E30` | Input search, skeleton shimmer, latar avatar inisial |
| `mutedForeground` | `oklch(0.5 0.024 205)` | `#54676A` | `oklch(0.72 0.022 200)` | `#95A9AA` | Subtitle, timestamp, label metadata |
| `accent` | `oklch(0.52 0.098 195)` | `#007A7A` | `oklch(0.68 0.1 192)` | `#3AACA8` | Ring fokus, tautan aktif, sorotan sekunder |
| `accentForeground` | `oklch(0.99 0.005 195)` | `#F8FDFD` | `oklch(0.16 0.03 200)` | `#001112` | Teks di atas `accent` |
| `border` | `oklch(0.9 0.012 195)` | `#D5E1E0` | `oklch(1 0 0 / 12%)` | `rgba(255,255,255,0.12)` | Garis tepi kartu `1px` dan pembatas baris |
| `destructive` | `oklch(0.55 0.21 27)` | `#D01D21` | `oklch(0.66 0.19 25)` | `#F05653` | Aksi batal/hapus, error state, status danger |
| `success` | `oklch(0.6 0.13 158)` | `#219761` | `oklch(0.68 0.13 158)` | `#42B079` | Status lunas/selesai/toko aktif |
| `warning` | `oklch(0.78 0.15 78)` | `#EBAA2D` | `oklch(0.8 0.14 78)` | `#EFB146` | Status menunggu, peringatan rekber, bintang rating |
| `warningForeground` | `oklch(0.26 0.05 78)` | `#312003` | `oklch(0.22 0.05 78)` | `#271700` | Teks di atas chip/banner `warning` (light) |
| `info` | `oklch(0.6 0.11 235)` | `#2D8AB8` | `oklch(0.7 0.1 235)` | `#5AA8D4` | Status diproses/verifikasi |
| `aurora` | `oklch(0.82 0.15 82)` | `#F4B93C` | `oklch(0.82 0.15 82)` | `#F4B93C` | Aksen hangat promo terbatas / sorotan finansial |
| `price` | `oklch(0.48 0.16 32)` | `#A52C18` | `oklch(0.72 0.15 40)` | `#F28058` | Nominal harga utama pada kartu produk/jasa |
| `discount` | `oklch(0.58 0.18 30)` | `#CF4232` | `oklch(0.68 0.16 32)` | `#EA6D56` | Badge persentase potongan harga |
| `vaultBg` (`--sidebar`) | `oklch(0.26 0.045 202)` | `#002A2D` | `oklch(0.22 0.035 203)` | `#021F22` | Kartu Saldo Siap Tarik Seller (`.seller-vault-surface`) |
| `vaultFg` | `oklch(0.95 0.01 95)` | `#F0EEE7` | `oklch(0.95 0.01 95)` | `#F0EEE7` | Teks & angka saldo di dalam Kartu Vault Seller |
| `chatOut` (11% mix) | `color-mix(primary 11%, card)` | `#E2E8E8` | `color-mix(primary 11%, card)` | `#103436` | Bubble pesan keluar milik sendiri (Buyer & Seller) |
| `chatTickRead` | `oklch(0.58 0.145 238)` | `#0084C5` | `oklch(0.75 0.115 225)` | `#4DBDE5` | Centang ganda status pesan sudah dibaca |

### 2.2 Override Register Teras Sosial (Monokrom)

| Token Teras | Light | Dark | Penggunaan |
| :--- | :--- | :--- | :--- |
| `terasCanvas` | `#FFFFFF` | `#0A0A0A` | Kolom feed utama, layar profil sosial, layar detail utas |
| `terasBackdrop` | `#FAFAFA` | `#050505` | Area luar kolom (tablet/foldable) |
| `terasDockBg` | `rgba(255,255,255,0.88)` (fallback `#FFFFFF`) | `rgba(18,19,20,0.86)` (fallback `#0A0A0A`) | Bottom dock 5-tab Teras dengan blur halus |
| `terasComposeBg` | `rgba(7,31,33,0.07)` | `rgba(255,255,255,0.10)` | Tombol tengah `+` datar tanpa FAB mengambang |

### 2.3 Verifikasi Kontras WCAG AA (Terhitung dari Nilai Hex di Atas)

Seluruh pasangan warna utama lulus WCAG 2.1 AA (`>= 4.5:1` untuk teks normal):

| Pasangan Warna | Rasio Light | Rasio Dark | Status |
| :--- | :---: | :---: | :---: |
| `foreground` / `background` | `16.39:1` | `16.31:1` | Lulus AAA |
| `foreground` / `card` | `17.12:1` | `14.52:1` | Lulus AAA |
| `mutedForeground` / `card` | `5.96:1` | `6.62:1` | Lulus AA |
| `primaryForeground` / `primary` | `11.06:1` | `10.19:1` | Lulus AAA |
| `foreground` / `chatOut` | `13.81:1` | `11.95:1` | Lulus AAA |
| `vaultFg` / `vaultBg` | `13.21:1` | `14.81:1` | Lulus AAA |
| `price` / `card` | `7.06:1` | `6.21:1` | Lulus AA/AAA |
| `destructive` / `card` | `5.41:1` | `4.78:1` | Lulus AA |

*Catatan implementasi mobile:* pada `StatusPill` nada `waiting` di dark mode, gunakan teks `warning` (`#EFB146`) di atas `rgba(239,177,70,0.20)` seperti implementasi web `status.tsx`, bukan `warningForeground` gelap.

---

## 3. Tipografi, Skala Spasi, Radius, Elevasi, & Motion

### 3.1 Keluarga Font (Sesuai `src/routes/__root.tsx` & `src/styles.css`)

| Peran | Font Web | Bobot Wajib Dibundel Lokal di Mobile | Aturan Penting |
| :--- | :--- | :--- | :--- |
| **Display / Heading** | **Sora** | `500` (Medium), `600` (SemiBold), `700` (Bold) | `letterSpacing: -0.02em` (`-0.3` sampai `-0.5`), hanya untuk judul layar, angka hero saldo, nama toko, dan heading kartu. |
| **Body / UI** | **Manrope** | `400` (Regular), `500` (Medium), `600` (SemiBold), `700` (Bold) | Font bawaan seluruh isi teks, label tombol, chat, dan form. |
| **Monospace / Kode** | **JetBrains Mono** | `400` (Regular), `500` (Medium) | Nomor pesanan (`EBRY-...`), kode lisensi/voucher, karakter counter, dan kode teknis. |

**Aturan angka wajib:** semua nominal Rupiah, jumlah pesanan, timer kadaluarsa QRIS, badge unread, dan jam pesan wajib memakai `fontVariant: ['tabular-nums']` (React Native) atau `fontFeatureSettings = "tnum"` (Jetpack Compose) agar angka tidak bergetar saat berubah.

**Skala Ukuran Mobile (dp/sp):**
- Hero Saldo / Angka Utama: `28-32` (`Sora-Bold`, lineHeight `1.15`)
- Judul Layar (`h1`): `20-22` (`Sora-Bold`, lineHeight `1.25`)
- Judul Section (`h2`): `16-18` (`Sora-SemiBold`, lineHeight `1.3`)
- Body / Bubble Chat: `14-15` (`Manrope-Regular/Medium`, lineHeight `1.4`)
- Input Form & Chat Composer: minimal `16` (`Manrope-Regular`) agar nyaman dibaca dan bebas zoom paksa di iOS
- Label / Metadata / Timestamp: `12` (`Manrope-Medium`, hindari di bawah `11` kecuali badge angka `10`)

### 3.2 Skala Spasi & Target Sentuh

Diambil dari token kepadatan marketplace `src/styles.css`:
- `hair`: `4` (`0.25rem`) antar badge/label mikro
- `tight`: `8` (`0.5rem`) antar baris teks di dalam kartu
- `gutter`: `12` (`0.75rem`) jarak antar kartu katalog 2 kolom
- `block`: `16` (`1rem`) padding dalam kartu/panel dan margin horizontal layar
- `section`: `20` (`1.25rem`) jarak antar section halaman
- `tapMin`: **`44`** (`2.75rem`) minimum tinggi/lebar seluruh tombol, chip filter mobile, icon button, baris opsi, dan tab dock (WCAG 2.5.5).

### 3.3 Skala Radius

| Token | Nilai | Penggunaan |
| :--- | :---: | :--- |
| `tile` | `4` | Chip diskon mikro, thumbnail kecil |
| `card` / `control` | `8` | Tombol kontrol utama (`rounded-control`), kartu katalog padat, bubble chat (`8`, sudut awal grup `0`) |
| `panel` | `12` | Panel konten, kartu pesanan (`OrderCard`), input pencarian |
| `modal` | `16` | Kartu ringkasan Seller (`rounded-2xl`), dialog, kartu attachment chat |
| `sheet` | `24-28` | Bottom sheet (`QuickCheckout`, `TopUp`), container chat modern |
| `full` | `9999` | Avatar, `StatusPill`, filter chip, tombol kirim bulat |

### 3.4 Elevasi, Glass Budget, & Motion

- **Low Elevation First (`DESIGN.md`):** kartu normal memakai `borderWidth: 1` (`border`) + `backgroundColor: card` tanpa bayangan tebal. Shadow hanya untuk elemen yang benar-benar mengambang (bottom sheet, popover, tombol lompat ke bawah di chat, snackbar).
- **Dosis Glass Material (`styles.css` `.popup-glass`):** efek blur ringan (`intensity` moderat / `blur 12px` ekuivalen di iOS, atau permukaan translusen 92-95% opak di Android murah agar GPU tetap ringan) **hanya** untuk bottom dock, snackbar, dan pop-up ringkas (struk/hasil aksi). Form panjang dan konfirmasi destruktif wajib permukaan **opak penuh**.
- **Motion Budget (`DESIGN.md`):**
  - Transisi standar: `120ms` (`fast`), `200ms` (`base`), `280ms` (`sheet`), kurva `cubic-bezier(0.22, 1, 0.36, 1)` (`--ease-ebry`).
  - Umpan balik sentuh (`press-scale` / `ios-press`): skala `0.97` saat ditekan.
  - Dilarang: animasi glow terus-menerus, shimmer berat pada seluruh layar, stagger daftar panjang, atau animasi latar pada layar data keuangan.
  - Wajib menghormati pengaturan OS `Reduce Motion` (`AccessibilityInfo.isReduceMotionEnabled()`).

---

## 4. Peta Komponen Inti Web ke Primitif Mobile

| Komponen Web | Lokasi Web | Implementasi Target di Mobile |
| :--- | :--- | :--- |
| `StatusPill` | `src/components/ebry/status.tsx` | Selalu tampilkan **ikon + label Bahasa Indonesia** (jangan warna saja) untuk 6 tone: `success`, `waiting`, `progress`, `danger`, `info`, `neutral`. Mapping status `ORDER_STATUS_LABEL` & `PAYMENT_STATUS_LABEL` ditaruh di `packages/shared`. |
| `EmptyState`, `ErrorState`, `CardSkeleton` | `src/components/ebry/states.tsx` | Wajib ada di setiap layar data (aturan 3 state UI: loading skeleton, empty dengan CTA jelas, error dengan tombol `Coba lagi` tanpa menampilkan `err.message` mentah). |
| `ActionRequiredCard` | `src/components/ebry/cards.tsx` | Kartu aksen garis vertikal kiri `4px` warna `warning` + latar `warning` 10%; selalu muncul di atas konten promosi jika ada pesanan belum dibayar atau perlu konfirmasi. |
| `OrderCard` | `src/components/ebry/cards.tsx` | Baris atas `StatusPill` + nomor pesanan monospace, judul 2 baris clamp, footer nominal `formatIDR` + tanggal, chevron kanan. |
| `QuickCheckoutSheet` & `TopUpSheet` | `quick-checkout-sheet.tsx`, `topup-sheet-dialog.tsx` | Bottom-to-top modal sheet native (`@gorhom/bottom-sheet` atau `Modal` gesture-dismissible) dengan `safe-area-inset-bottom`, idempotency key per sesi checkout, dan `maxQty = 1` untuk produk `code`/`unique`. |
| `SellerVaultCard` | `seller.index.tsx` + `.seller-vault-surface` | Pita kartu finansial gelap (`#002A2D` / `#021F22`) dengan nominal **Saldo siap tarik** (`tabular-nums`), tombol hide/show saldo, pil `Ditahan` & `Refund`, serta 2 tombol aksi (`Tarik saldo`, `Lihat etalase`). |
| `ChatInbox` & `ChatWindow` | `chat-split.tsx`, `chat-window.tsx`, `inquiry-thread.tsx` | Inbox bersih `.buyer-chat` (search `44px`, filter horizontal scrollable `Semua / Belum dibaca / Aktif-Terbuka / Disematkan`, menu `MoreVertical` selalu tampak `44px`). Ruang chat polos `background`, header netral tanpa badge `Live`, swipe-to-reply, quote, reaksi emoji, voice note, lampiran kartu produk/jasa, slash `/` quick reply (khusus Seller), serta composer aman dari keyboard & home indicator. |
| `ThreadsMobileDock` (Buyer) & `SellerBottomNav` (Seller) | `threads-nav-rail.tsx`, `seller-bottom-nav.tsx` | Bottom tab native 5 slot dengan ikon dual-state (outline saat idle, filled saat aktif), lencana angka `tabular-nums`, dan `safe-area-inset-bottom`. Tersembunyi otomatis saat masuk ke layar ruang chat detail (`/chat/[id]`). |

---

## 5. Hard Gates Anti-Slop (Berlaku Penuh di Mobile)

1. **Nol em-dash (`U+2014`)** di seluruh copy UI dan notifikasi.
2. **Nol data/angka palsu:** semua badge, saldo, rating, dan hitungan antrean berasal dari API/DB aktual.
3. **3 State Wajib:** setiap layar memiliki Loading Skeleton, Empty State jujur, dan Error State dengan tombol muat ulang.
4. **Target sentuh >= 44px** di seluruh elemen interaktif dan aman terhadap notch/gesture bar (`SafeAreaView` / `useSafeAreaInsets`).
5. **Bebas overflow horizontal** mulai dari lebar layar `360px` (Android entry-level) hingga `430px` (iPhone Pro Max).
6. **Pesan error aman:** tidak pernah menampilkan error mentah SQL/PostgREST/stack trace ke pengguna; selalu dipetakan ke pesan ramah Bahasa Indonesia via `toSafeUiErrorMessage`.
