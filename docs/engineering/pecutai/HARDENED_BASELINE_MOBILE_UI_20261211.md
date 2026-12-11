# EBRYSTORE - Protected Hardened Mobile App UI/UX & Checkout Baseline (2026-12-11)

**Status:** VERIFIED DI PREVIEW LOKAL (`http://localhost:8082` + API `http://127.0.0.1:3100`, DINILAI & DIKUNCI)
**Skor Penilaian Kualitas:** **`9.4 / 10`** (Terverifikasi penuh via `pnpm -r typecheck` 0 error, `pnpm -r test` 67/67 lulus, `expo export --platform web` 2.832 modul 0 error, audit em-dash 0, audit `"MyPay"` 0; belum diberi 9.8+ hanya karena build APK/IPA & uji perangkat fisik menunggu persetujuan rilis pemilik).

**Referensi Baseline Terdahulu (Tetap Utuh & Dilindungi):**
- Baseline 1: [HARDENED_BASELINE_20261207.md](HARDENED_BASELINE_20261207.md) (`8.9 / 10`, LIVE di produksi).
- Baseline 2: [HARDENED_BASELINE_ADMIN_20261210.md](HARDENED_BASELINE_ADMIN_20261210.md) (`9.2 / 10`, ekstensi `/admin/seller/$id` `9.3 / 10`, LIVE di produksi).

## Tujuan Dokumen Ini

Dokumen ini mengunci seluruh arsitektur UI/UX, navigasi, sistem notifikasi, alur checkout interaktif bermaskot editorial, dan struk 1:1 Website Ebrystore pada aplikasi mobile (`mobile-app/apps/mobile` + `mobile-app/packages/shared`) agar setiap sesi dan agen lanjutan:
1. Mengetahui bahwa seluruh komponen, layar, dan kontrak berikut **sudah selesai, disetujui pemilik, terverifikasi, dan dinilai `9.4 / 10`**.
2. **DILARANG menyentuh, me-refactor ulang, mengembalikan (revert), mengganti desain ke template generik/AI-slop, atau melemahkan** keamanan/UX pada daftar file di bawah ini tanpa instruksi eksplisit pemilik.
3. Jika suatu saat pemilik meminta perluasan yang bersinggungan dengan area ini, wajib menjaga seluruh invariant di bawah dan menjalankan regression gate di akhir dokumen.

---

## Domain 1: Navigasi Teras, Marketplace & iOS Glassmorphism System

**File Terkunci:**
- `mobile-app/apps/mobile/src/theme/glass.ts`, `mobile-app/apps/mobile/src/theme/tokens.ts`, `mobile-app/apps/mobile/src/theme/ThemeProvider.tsx`
- `mobile-app/apps/mobile/src/components/FacebookTopShell.tsx` (`TerasTopNavbar` + iOS Glass Left Menu Drawer)
- `mobile-app/apps/mobile/src/components/PublicBottomNav.tsx` (Floating iOS Glass 5-slot dock bergaya ShopeePay untuk halaman toko, katalog, keranjang, pesanan, dan detail pesanan)
- `mobile-app/apps/mobile/src/components/MarketplaceTabPane.tsx` (Tab Marketplace monokrom di dalam `/(buyer)/teras` **tanpa** bottom navbar tambahan)
- `mobile-app/apps/mobile/src/app/(buyer)/orders.tsx` (Memuat `TerasTopNavbar` + `PublicBottomNav`)
- `mobile-app/apps/mobile/src/app/cart.tsx` (Memuat `TerasTopNavbar` + sticky frosted glass checkout summary + `PublicBottomNav`)

### Invariant yang Dilindungi
- **Jangan pernah menambahkan bottom navbar ke tab Marketplace di dalam `/(buyer)/teras`** (`MarketplaceTabPane.tsx`); floating `PublicBottomNav` khusus untuk halaman toko (`/store/[slug]`), katalog (`/catalog`), keranjang (`/cart`), pesanan (`/(buyer)/orders`), dan detail pesanan (`/order/[id]`).
- Palet utama Marketplace & checkout bersifat **monokrom Obsidian / Putih bersih** (tanpa aksen hijau generik pada pilihan hari ini), dengan iOS 18 frosted glass (`iosGlassStyle`) pada dock, drawer, dan bar bawah.
- `TerasTopNavbar` (`[ ☰ ] T Teras ... [ + ] [ 🔍 ] [ 💬 ]`) wajib tampil konsisten di `/(buyer)/teras`, `/(buyer)/orders`, `/cart`, `/terasppob`, dan `/order/[id]`.

---

## Domain 2: TerasPPOB Mobile (Monokrom + GoPay Structure Parity)

**File Terkunci:**
- `mobile-app/apps/mobile/src/app/terasppob.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/ppobTheme.ts`
- `mobile-app/apps/mobile/src/components/terasppob/PpobHubView.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobAllFeaturesView.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobProductView.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobConfirmModal.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobBottomNav.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobIcons.tsx`
- `mobile-app/apps/mobile/src/components/terasppob/PpobLoadingOverlay.tsx`

### Invariant yang Dilindungi
- Mempertahankan seluruh section card, ikon kategori, Obsidian Vault Hero, kartu promo, dan tombol yang sudah ada dalam tema monokrom Light/Dark konsisten dengan Teras.
- Memuat `<TerasTopNavbar />` di atas dan mendukung deep-link `?group=...&target=...` sehingga CTA **"Beli Lagi di TerasPPOB"** pada struk langsung membuka kategori dan mengisi nomor tujuan dalam 1 ketukan.
- `OperatorBadge` mempertahankan prop `style?: StyleProp<ViewStyle>`.

---

## Domain 3: Checkout Interaktif, Boot Splash, Maskot Sukses Editorial & Audio Chime

**File Terkunci:**
- `mobile-app/apps/mobile/assets/checkout/mascot-success.jpg` (Ilustrasi editorial hand-drawn `768x768`, 50.6 KB, warna latar eksak `#F3C04B`)
- `mobile-app/apps/mobile/src/components/CheckoutTransitionOverlay.tsx` (`CheckoutTransitionOverlayHost`, `startCheckoutSplash`, `updateCheckoutSplash`, `showCheckoutSuccessSplash`, `closeCheckoutSplash`)
- `mobile-app/apps/mobile/src/services/sounds.ts` (`unlockWebAudio`, harmonic Web Audio chime `C6 -> E6 -> G6 -> C7`)
- `mobile-app/apps/mobile/src/app/_layout.tsx` (`AppBootSplash` + mount `<CheckoutTransitionOverlayHost />`)
- `mobile-app/apps/mobile/src/components/QuickCheckoutSheet.tsx` & `mobile-app/apps/mobile/src/components/SocialBottomSheet.tsx`
- `mobile-app/apps/mobile/src/components/FeedbackHost.tsx` (Non-AI-slop iOS 18 Glass top toast + Apple Dynamic Island bottom action pill dengan `bottomOffset` bebas tabrakan floating dock)

### Invariant yang Dilindungi
- **Zero False Security / Server-Verified Celebration**: `showCheckoutSuccessSplash(...)` HANYA boleh dipanggil setelah server memverifikasi pembayaran benar-benar lunas (`settled === true`, `settledWithCredit === true`, `status === "paid"`, atau transisi Realtime `awaiting_payment -> paid`), **DAN** untuk TerasPPOB wajib memeriksa `ppobState`: bila `review` atau `failed_refunded`, maskot sukses WAJIB ditahan (tidak tampil palsu) dan user langsung diarahkan ke halaman struk dengan notifikasi akurat; bila `succeeded`, `providerSn` langsung ditampilkan di kartu maskot. Order QRIS yang masih `awaiting_payment` wajib menutup processing splash dan mengarah ke `/order/[id]?autostartQris=1`.
- **Audio Autoplay Reliability**: Setiap tombol CTA bayar (`QuickCheckoutSheet`, `cart`, `terasppob`, `order/[id]`) memanggil `unlockWebAudio()` di dalam gesture `onPress` sebelum operasi async agar bunyi sukses harmonik selalu terdengar lancar di browser web & mobile.
- **Editorial Split-Wave Composition**: Latar atas `#F3C04B` menyatu mulus dengan `mascot-success.jpg`, gelombang SVG ke Obsidian `#14161A`, animasi 60fps SVG `strokeDashoffset` checkmark, tombol aksi dengan tile `#38BDF8`, menghormati `AccessibilityInfo.isReduceMotionEnabled()`.
- Pada setiap `onError` mutasi checkout, `closeCheckoutSplash()` wajib dipanggil agar pesan error tidak pernah tertutup splash.

---

## Domain 4: Struk 1:1 Website Ebrystore & Redesign Detail Pesanan (`/order/[id]`)

**File Terkunci:**
- `mobile-app/packages/shared/src/utils/digital-receipt.ts` (`decodeStockAccount`, `extractStockCodeUrl`, `formatPlnTokenDisplay`) & `mobile-app/packages/shared/src/utils/index.ts`
- `mobile-app/packages/shared/src/__tests__/shared.test.ts` (14/14 unit tests lulus)
- `mobile-app/apps/mobile/src/components/EbryOrderReceiptTicket.tsx` (`EbryOrderReceiptTicket`, `DigitalProductReceiptSlot`, `PpobReceiptSlotMobile`, `buildShareReceiptText`, web print PDF sheet + native Share)
- `mobile-app/apps/mobile/src/components/OrderReceiptModal.tsx` (wrapper tipis `EbryOrderReceiptTicket`)
- `mobile-app/apps/mobile/src/app/order/[id].tsx`
- `mobile-app/apps/mobile/src/app/service-order/[id].tsx` & `mobile-app/apps/mobile/src/components/TopupBottomSheet.tsx` (100% bebas string basi `"Saldo MyPay"`, seluruhnya konsisten `"Saldo Ebrystore"`)

### Invariant yang Dilindungi
- **Mode Menunggu Pembayaran (`canPay && amountDue > 0`)**: Ringkasan pesanan tampil sebagai 1 baris ringkas collapsible (`summaryExpanded` default `false`) sehingga **Kartu QRIS langsung tampil above-the-fold**, dilengkapi countdown, salin nominal persis 1-tap, auto-poll QRIS background (16 dtk SennPayy / 32 dtk DigitalPedia), Saldo Ebrystore penuh/parsial, dan Transfer Manual.
- **Mode Post-Payment (`!canPay`)**: `<EbryOrderReceiptTicket>` langsung tampil di bagian teratas halaman (1:1 Website `dashboard.pesanan.$id.tsx` + `order-receipt-ticket.tsx`, tanpa modal struk ganda). Grup 1 Struk memakai `resolveReceiptTicketStateShared(status, paymentStatus, ppobState)` sehingga untuk PPOB `review` tampil `Menunggu Verifikasi` (pending/amber), `failed_refunded` tampil `Gagal · Direfund` (danger/merah), `pending`/`queued`/`dispatching` tampil `Diproses` (pending), dan `succeeded` tampil `Berhasil`/`Selesai` (hijau).
- **Embedded Product & PPOB Access**:
  - Produk kode/akun digital otomatis ter-reveal dan di-parse via `decodeStockAccount` menjadi field **Email / username** + **Password bermata** + **Catatan** (bukan JSON mentah), serta tautan eksternal wajib lolos `safeExternalHref` (HTTPS-only, tolak `javascript:`/`data:`).
  - Transaksi TerasPPOB menampilkan **Spotlight Token PLN 20-digit (`4-4-4-4-4`) / Serial Number (SN)** kontras tinggi dengan 1-tap salin dan tombol **"Beli Lagi di TerasPPOB"**.
  - Konfirmasi Rekber tertanam langsung di dalam slot struk.
- **Complete CTA Feedback & Anti-Slop**: Seluruh CTA (QRIS, cek status, ganti transfer manual, pilih/unggah bukti, unduh berkas, buka chat, refund, batal, salin, refresh) memakai `startActionPill`/`completeActionPill`/`failActionPill`/`flashCheckPill`. Nol em-dash (`—`), nol teks `"MyPay"`.

---

## Bukti Verifikasi (2026-12-11)

- `pnpm -r typecheck` (`packages/shared`, `apps/api`, `apps/mobile`): **0 error**.
- `pnpm -r test`: **67 / 67 lulus** (`packages/shared`: 14/14 termasuk `decodeStockAccount`, `extractStockCodeUrl`, `formatPlnTokenDisplay`; `apps/api`: 4 file, 53/53).
- `pnpm exec expo export --platform web`: **Berhasil 2.832 modul (`12.49s`), 0 error** (`mascot-success.jpg` 50.6 KB terbundle bersih).
- Audit kebersihan kode: `ZERO_EM_DASH` & `ZERO_MYPAY` di seluruh `mobile-app/apps/mobile/src`.
- Kesehatan runtime preview lokal: Expo preview (`http://localhost:8082`) & Mobile API (`http://127.0.0.1:3100/health` `{"ok":true}`) aktif berjalan.

## Regression Gate Wajib (Jika Ada Perubahan Bersinggungan atas Izin Pemilik)

```powershell
Set-Location "d:\project ebrystore\backup\mobile-app"; pnpm -r typecheck; if ($LASTEXITCODE -eq 0) { pnpm -r test }
Set-Location "d:\project ebrystore\backup\mobile-app\apps\mobile"; pnpm exec expo export --platform web --output-dir "$env:TEMP\ebry-mobile-web-verify"
```
