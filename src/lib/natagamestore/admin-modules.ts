/**
 * Single source of truth untuk 40 Modul Dashboard Admin NataGamestore,
 * Skema Pengaturan Website 1:1 Ebrystore (disesuaikan Web Top-Up Game & PPOB),
 * dan helper keamanan OWASP (Anti-XSS URL, Anti-SQLi/PostgREST filter,
 * Anti-CSV Formula Injection, SSRF Allowlist).
 *
 * Client & server safe (tanpa import `node:*` atau `.server`).
 */

export type NataAdminDomainKey =
  | "operations"
  | "catalog"
  | "finance"
  | "supplier"
  | "marketing"
  | "community"
  | "system";

export type NataModuleFrequency = "harian" | "mingguan" | "setup" | "darurat";

export type NataPermissionDomain =
  | "orders"
  | "catalog"
  | "finance"
  | "digiflazz"
  | "marketing"
  | "community"
  | "settings"
  | "security";

export interface NataAdminModuleDef {
  number: number;
  key: string;
  domain: NataAdminDomainKey;
  label: string;
  technicalAlias: string;
  shortDesc: string;
  helpGuide: string;
  frequency: NataModuleFrequency;
  isDailyCore?: boolean;
  href: string;
  ownerOnly?: boolean;
  permissionDomain: NataPermissionDomain;
  intentKeywords: string[];
}

export const NATA_ADMIN_DOMAINS: Array<{
  key: NataAdminDomainKey;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: "operations",
    label: "1. Operasional & Pesanan",
    shortLabel: "Operasional",
    description: "Pantau transaksi masuk, bereskan pesanan macet, refund, dan bukti struk.",
  },
  {
    key: "catalog",
    label: "2. Game, PPOB & Harga",
    shortLabel: "Katalog & Harga",
    description: "Kelola daftar game, ubah harga jual & margin massal, serta pantau produk gangguan.",
  },
  {
    key: "finance",
    label: "3. Pembayaran, QRIS & Laba",
    shortLabel: "Keuangan & QRIS",
    description: "Atur QRIS ShopeePay Anda, cocokkan uang masuk, dan baca laporan untung bersih.",
  },
  {
    key: "supplier",
    label: "4. Supplier Digiflazz & Anti Rugi",
    shortLabel: "Digiflazz",
    description: "Hubungkan akun Digiflazz, jaga saldo modal agar tidak rugi, dan uji sandbox.",
  },
  {
    key: "marketing",
    label: "5. Promo, Banner & Afiliasi",
    shortLabel: "Promo",
    description: "Naikkan penjualan lewat banner, voucher, flash sale, Top Up Kilat, dan referral.",
  },
  {
    key: "community",
    label: "6. Pengguna, Member & Explore",
    shortLabel: "Pengguna & Konten",
    description: "Kelola pembeli guest & member, poin reward, artikel, turnamen, dan livescore.",
  },
  {
    key: "system",
    label: "7. Pengaturan Website, Notifikasi & Keamanan",
    shortLabel: "Pengaturan & Sistem",
    description: "Branding, kontak, navigasi, SEO, SMTP/Mailgun, WhatsApp Gateway, tim, dan audit.",
  },
];

export const NATA_ADMIN_MODULES: readonly NataAdminModuleDef[] = [
  // ── Domain 1: Operasional & Pesanan (1–7) ─────────────────────────────────
  {
    number: 1,
    key: "overview",
    domain: "operations",
    label: "Beranda Toko",
    technicalAlias: "Dashboard Utama & Ringkasan Eksekutif",
    shortDesc: "Pantau omzet, untung bersih, antrean mendesak, dan kesehatan seluruh sistem.",
    helpGuide:
      "Buka halaman ini tiap pagi. Jika kotak 'Perlu Dicek Sekarang' kosong dan semua indikator hijau, artinya toko berjalan lancar tanpa masalah.",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin",
    permissionDomain: "orders",
    intentKeywords: ["beranda", "home", "ringkasan", "untung", "omzet", "dashboard", "hari ini"],
  },
  {
    number: 2,
    key: "orders",
    domain: "operations",
    label: "Pesanan Masuk",
    technicalAlias: "Daftar Pesanan & Transaksi",
    shortDesc: "Cari invoice, cek pembayaran QRIS, kirim ulang ke Digiflazz, atau input SN manual.",
    helpGuide:
      "Gunakan kolom cari memakai nomor invoice, WhatsApp pembeli, atau ID game. Klik 'Kelola' di kanan baris untuk memproses pesanan.",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin/pesanan",
    permissionDomain: "orders",
    intentKeywords: ["order", "pesanan", "transaksi", "invoice", "pembeli", "kirim ulang"],
  },
  {
    number: 3,
    key: "order-queue",
    domain: "operations",
    label: "Pesanan Butuh Tindakan",
    technicalAlias: "Antrean Gagal, Pending & Review Manual",
    shortDesc: "Daftar khusus pesanan gagal kirim, tertahan, atau perlu review manual.",
    helpGuide:
      "Cek halaman ini jika ada pembeli melapor top-up belum masuk. Anda bisa cek status supplier atau kirim ulang langsung dari satu layar.",
    frequency: "darurat",
    href: "/admin/m/order-queue",
    permissionDomain: "orders",
    intentKeywords: ["gagal", "pending", "macet", "komplain", "pembeli", "belum masuk", "review", "antrean"],
  },
  {
    number: 4,
    key: "refunds",
    domain: "operations",
    label: "Pusat Refund & Sengketa",
    technicalAlias: "Pengembalian Dana Terkunci Anti Over-Refund",
    shortDesc: "Catat dan selesaikan pengembalian dana untuk pesanan gagal secara aman.",
    helpGuide:
      "Sistem menolak refund untuk pesanan yang belum lunas atau melebihi nominal bayar. Catat tujuan transfer balik dan bukti agar pembukuan rapi.",
    frequency: "darurat",
    href: "/admin/m/refunds",
    permissionDomain: "orders",
    intentKeywords: ["refund", "kembalikan uang", "sengketa", "komplain", "batal bayar"],
  },
  {
    number: 5,
    key: "sn-lookup",
    domain: "operations",
    label: "Cari Bukti & Kirim Struk WA",
    technicalAlias: "Pencarian Serial Number (SN) & Token PLN",
    shortDesc: "Temukan nomor SN/Token PLN 20-digit dan salin pesan struk siap kirim ke WhatsApp.",
    helpGuide:
      "Ketik nomor HP pembeli, invoice, atau potongan SN. Klik 'Salin Pesan WA' atau 'Buka WhatsApp' untuk langsung mengirim bukti resmi.",
    frequency: "harian",
    href: "/admin/m/sn-lookup",
    permissionDomain: "orders",
    intentKeywords: ["sn", "serial number", "token pln", "struk", "bukti", "wa pembeli", "kirim ulang struk"],
  },
  {
    number: 6,
    key: "target-rules",
    domain: "operations",
    label: "Blokir Akun / Nomor Spam",
    technicalAlias: "Blacklist & Whitelist Target Checkout",
    shortDesc: "Blokir ID game, nomor WA, atau IP spammer agar tidak bisa membuat tagihan palsu.",
    helpGuide:
      "Tambahkan nomor WA atau ID game yang sering membuat tagihan QRIS palsu tanpa dibayar. Aturan blacklist langsung bekerja otomatis saat checkout.",
    frequency: "darurat",
    href: "/admin/m/target-rules",
    permissionDomain: "security",
    intentKeywords: ["blokir", "blacklist", "whitelist", "spam", "fraud", "iseng", "banned"],
  },
  {
    number: 7,
    key: "reconcile-monitor",
    domain: "operations",
    label: "Cek Sinkron Otomatis",
    technicalAlias: "Monitor Job Rekonsiliasi & Auto-Retry (:37)",
    shortDesc: "Pantau pengecekan otomatis mutasi QRIS & status supplier, atau jalankan manual.",
    helpGuide:
      "Server mengecek mutasi QRIS dan pesanan pending otomatis tiap menit. Klik 'Jalankan Sinkron Sekarang' bila ingin mempercepat pengecekan.",
    frequency: "darurat",
    href: "/admin/m/reconcile-monitor",
    permissionDomain: "orders",
    intentKeywords: ["reconcile", "sinkron", "cron", "otomatis", "cek mutasi", "auto retry"],
  },

  // ── Domain 2: Game, PPOB & Harga (8–14) ───────────────────────────────────
  {
    number: 8,
    key: "catalog",
    domain: "catalog",
    label: "Etalase Game & PPOB",
    technicalAlias: "Manajemen Kartu Game, Format Input ID & Urutan",
    shortDesc: "Tambah atau ubah kartu game, format User ID/Zone ID, dan urutan tampil di toko.",
    helpGuide:
      "Atur game mana yang muncul di beranda, tanda Populer, serta panduan cara cari ID game yang muncul di halaman top-up pembeli.",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin/katalog",
    permissionDomain: "catalog",
    intentKeywords: ["game", "katalog", "produk", "mlbb", "free fire", "ppob", "etalase"],
  },
  {
    number: 9,
    key: "sku-pricing",
    domain: "catalog",
    label: "Atur Harga Jual Produk",
    technicalAlias: "Manajemen SKU, Override Harga & Filter 7 Status",
    shortDesc: "Ubah harga jual, harga coret, badge promo, atau matikan nominal tertentu per SKU.",
    helpGuide:
      "Gunakan filter status untuk melihat produk aktif, tidak tayang, atau gangguan. Klik produk untuk mengatur harga jual khusus di luar margin default.",
    frequency: "harian",
    href: "/admin/m/sku-pricing",
    permissionDomain: "catalog",
    intentKeywords: ["sku", "harga", "override", "harga coret", "diamond", "nominal"],
  },
  {
    number: 10,
    key: "bulk-reprice",
    domain: "catalog",
    label: "Ubah Harga Massal (Margin)",
    technicalAlias: "Bulk Reprice & Simulasi Margin 9-Tier",
    shortDesc: "Naikkan atau turunkan harga satu game sekaligus dengan pratinjau untung sebelum simpan.",
    helpGuide:
      "Pilih brand (atau kosongkan untuk semua), tentukan margin % atau Rp dan pembulatan, lalu cek dulu 3 contoh simulasi laba sebelum klik Terapkan.",
    frequency: "mingguan",
    href: "/admin/m/bulk-reprice",
    permissionDomain: "catalog",
    intentKeywords: ["naik harga", "turun harga", "margin", "markup", "bulk reprice", "untung tipis"],
  },
  {
    number: 11,
    key: "sku-health",
    domain: "catalog",
    label: "Produk Lagi Gangguan",
    technicalAlias: "Monitor SKU Gangguan, Stok Kosong & Cut-Off WIB",
    shortDesc: "Lihat produk yang sedang gangguan supplier, stok habis, atau masuk jam cut-off WIB.",
    helpGuide:
      "Pantau daftar ini agar pembeli tidak kecewa. Produk dengan status gangguan otomatis diberi tanda pada etalase supaya tidak bisa dibeli saat mati.",
    frequency: "harian",
    href: "/admin/m/sku-health",
    permissionDomain: "catalog",
    intentKeywords: ["gangguan", "cutoff", "cut off", "kosong", "mati", "stok habis", "sku health"],
  },
  {
    number: 12,
    key: "asset-icons",
    domain: "catalog",
    label: "Ikon Game & Mata Uang",
    technicalAlias: "Galeri 25 Ikon Game/PPOB & 12 Ikon Diamond/UC/VP",
    shortDesc: "Periksa seluruh ikon game, PPOB, dan ikon diamond/UC/VP lokal yang tampil di toko.",
    helpGuide:
      "Semua ikon tersimpan langsung di server Anda (tanpa bergantung link luar) sehingga cepat dimuat dan aman dari tautan rusak.",
    frequency: "setup",
    href: "/admin/m/asset-icons",
    permissionDomain: "catalog",
    intentKeywords: ["ikon", "icon", "diamond", "gambar game", "aset", "mata uang"],
  },
  {
    number: 13,
    key: "catalog-layout",
    domain: "catalog",
    label: "Tampilan Katalog & Storefront",
    technicalAlias: "Konfigurasi Etalase Publik, Tab PPOB & Urutan",
    shortDesc: "Atur tampilkan katalog ke publik, toggle PPOB, urutan default, dan jumlah unggulan.",
    helpGuide:
      "Gunakan halaman ini jika ingin menyembunyikan kategori PPOB sementara atau mengubah cara kartu game diurutkan di halaman depan.",
    frequency: "setup",
    href: "/admin/m/catalog-layout",
    permissionDomain: "catalog",
    intentKeywords: ["storefront", "tampilkan katalog", "ppob", "urutan", "kategori", "tata letak"],
  },
  {
    number: 14,
    key: "cost-history",
    domain: "catalog",
    label: "Perubahan Harga Modal",
    technicalAlias: "Riwayat Naik-Turun Harga Modal Supplier Digiflazz",
    shortDesc: "Lacak produk yang harga modal supplier-nya baru naik supaya margin toko tetap aman.",
    helpGuide:
      "Buka halaman ini tiap minggu. Jika ada lonjakan harga modal tajam (ikon merah), segera sesuaikan harga jual atau jalankan Ubah Harga Massal.",
    frequency: "mingguan",
    href: "/admin/m/cost-history",
    permissionDomain: "catalog",
    intentKeywords: ["modal", "harga naik", "lonjakan", "supplier", "cost history", "rugi"],
  },

  // ── Domain 3: Pembayaran, QRIS & Laba (15–20) ─────────────────────────────
  {
    number: 15,
    key: "payment",
    domain: "finance",
    label: "Rekening QRIS Shopee Anda",
    technicalAlias: "Payment Gateway ShopeePay QRIS 0% & Metode Manual",
    shortDesc: "Sambungkan QRIS statis Shopee Partner milik owner, perbarui token, dan atur metode manual.",
    helpGuide:
      "Uang pembayaran QRIS pembeli langsung masuk ke saldo Shopee Partner Anda (0% biaya admin UMI). Klik 'Cek Token' secara berkala agar verifikasi tetap otomatis.",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin/pembayaran",
    ownerOnly: true,
    permissionDomain: "finance",
    intentKeywords: ["qris", "shopeepay", "shopee", "token shopee", "payment gateway", "pembayaran manual"],
  },
  {
    number: 16,
    key: "qris-pool",
    domain: "finance",
    label: "Cek Uang Masuk QRIS",
    technicalAlias: "Pool Kode Unik & Log Reservasi Mutasi QRIS",
    shortDesc: "Pantau kode unik (+1..+999) yang sedang dipakai tagihan QRIS dan status pelunasannya.",
    helpGuide:
      "Setiap tagihan QRIS memakai kode unik berbeda agar sistem tahu persis pesanan mana yang sudah dibayar. Pool ini 100% terpisah dari toko lain.",
    frequency: "harian",
    href: "/admin/m/qris-pool",
    permissionDomain: "finance",
    intentKeywords: ["uang masuk", "kode unik", "mutasi", "pool qris", "reservasi"],
  },
  {
    number: 17,
    key: "pnl-report",
    domain: "finance",
    label: "Laporan Untung & Omzet",
    technicalAlias: "Laporan Laba Rugi (P&L) & Grafik Tren 7H/30H/90H",
    shortDesc: "Lihat grafik penjualan harian, laba bersih riil, dan perbandingan performa tiap game.",
    helpGuide:
      "Pilih rentang 7 hari, 30 hari, atau 90 hari. Angka 'Laba Bersih Riil' sudah dikurangi diskon voucher dan harga modal Digiflazz.",
    frequency: "mingguan",
    href: "/admin/m/pnl-report",
    permissionDomain: "finance",
    intentKeywords: ["laporan", "laba", "untung", "profit", "omzet", "grafik", "keuangan", "pnl"],
  },
  {
    number: 18,
    key: "cash-reconcile",
    domain: "finance",
    label: "Cocokkan Uang Masuk & Modal",
    technicalAlias: "Rekonsiliasi Kas QRIS vs Modal Digiflazz & Refund",
    shortDesc: "Bandingkan total uang diterima di QRIS terhadap saldo modal Digiflazz yang terpakai.",
    helpGuide:
      "Cocokkan angka ini dengan mutasi saldo Shopee Partner dan sisa deposit Digiflazz Anda setiap tutup buku mingguan.",
    frequency: "mingguan",
    href: "/admin/m/cash-reconcile",
    permissionDomain: "finance",
    intentKeywords: ["cocokkan", "rekonsiliasi", "selisih kas", "tutup buku", "kas qris"],
  },
  {
    number: 19,
    key: "fee-rules",
    domain: "finance",
    label: "Aturan Transaksi & Biaya Admin",
    technicalAlias: "Pengaturan Order, Expiry & Biaya Admin Berjenjang",
    shortDesc: "Atur waktu kedaluwarsa tagihan, prefix invoice, dan biaya admin berdasarkan rentang nominal.",
    helpGuide:
      "Contoh: buat tier Rp1.000–Rp50.000 biaya Rp0, lalu >Rp100.000 biaya Rp500. Pengaturan berlaku otomatis saat pembeli checkout.",
    frequency: "setup",
    href: "/admin/m/fee-rules",
    ownerOnly: true,
    permissionDomain: "finance",
    intentKeywords: ["biaya admin", "fee", "transaksi", "batas nominal", "expiry", "prefix invoice"],
  },
  {
    number: 20,
    key: "accounting-export",
    domain: "finance",
    label: "Unduh Rekap Pembukuan (CSV)",
    technicalAlias: "Ekspor Akuntansi, Rekap Bulanan & Laporan Pajak",
    shortDesc: "Unduh file CSV rapi untuk Excel/Google Sheets: pesanan lunas, refund, dan rekap per game.",
    helpGuide:
      "Pilih jenis laporan dan rentang waktu, lalu klik Unduh. Seluruh sel CSV otomatis diamankan agar bebas dari injeksi formula Excel.",
    frequency: "mingguan",
    href: "/admin/m/accounting-export",
    permissionDomain: "finance",
    intentKeywords: ["export", "csv", "excel", "rekap bulanan", "pembukuan", "akuntansi", "unduh"],
  },

  // ── Domain 4: Supplier Digiflazz & Anti Rugi (21–24) ──────────────────────
  {
    number: 21,
    key: "digiflazz",
    domain: "supplier",
    label: "Saldo & Koneksi Digiflazz",
    technicalAlias: "Supplier Pulsa & Game Digiflazz (Shared / Dedicated) + Cek PLN",
    shortDesc: "Cek saldo modal Digiflazz, sinkron katalog, pilih akun sendiri, dan uji ID Meter PLN.",
    helpGuide:
      "Anda bisa memakai akun Digiflazz server bersama atau memasukkan akun Digiflazz milik Anda sendiri (kunci dienkripsi AES-256-GCM).",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin/digiflazz",
    ownerOnly: true,
    permissionDomain: "digiflazz",
    intentKeywords: ["digiflazz", "saldo", "deposit", "supplier", "pulsa", "cek pln", "sinkron katalog"],
  },
  {
    number: 22,
    key: "anti-boncos",
    domain: "supplier",
    label: "Pengaman Anti Rugi",
    technicalAlias: "Proteksi Anti-Boncos, Deposit Guard, Profit Floor & Spike Hold",
    shortDesc: "Atur batas minimal untung, batas saldo kritis, dan tahan otomatis jika modal melonjak.",
    helpGuide:
      "Aktifkan Deposit Guard agar sistem otomatis menolak transaksi sebelum saldo Digiflazz habis. Tidak ada lagi order lolos tanpa saldo modal.",
    frequency: "setup",
    href: "/admin/m/anti-boncos",
    ownerOnly: true,
    permissionDomain: "digiflazz",
    intentKeywords: ["anti boncos", "anti rugi", "deposit guard", "profit floor", "spike", "order tanpa saldo"],
  },
  {
    number: 23,
    key: "deposit-ledger",
    domain: "supplier",
    label: "Catatan Isi Saldo Modal",
    technicalAlias: "Buku Besar Deposit Digiflazz & Estimasi Burn Rate",
    shortDesc: "Catat setiap kali Anda top-up deposit Digiflazz dan lihat perkiraan saldo cukup berapa hari.",
    helpGuide:
      "Setiap kali transfer isi saldo ke Digiflazz, catat di sini supaya riwayat modal masuk dan pemakaian harian selalu terpantau jelas.",
    frequency: "mingguan",
    href: "/admin/m/deposit-ledger",
    permissionDomain: "digiflazz",
    intentKeywords: ["isi saldo", "topup modal", "buku besar", "deposit ledger", "burn rate"],
  },
  {
    number: 24,
    key: "supplier-logs",
    domain: "supplier",
    label: "Uji Sandbox & Log Supplier",
    technicalAlias: "Sandbox Tester 4 Preset Digiflazz & Log Webhook HMAC-SHA1",
    shortDesc: "Uji transaksi simulasi Digiflazz tanpa potong saldo dan cek log respons kode RC.",
    helpGuide:
      "Gunakan 4 nomor uji resmi Digiflazz di atas untuk mengetes alur sukses/gagal/pending, atau baca tabel bawah saat menelusuri error supplier.",
    frequency: "darurat",
    href: "/admin/m/supplier-logs",
    permissionDomain: "digiflazz",
    intentKeywords: ["sandbox", "webhook", "log digiflazz", "rc", "error supplier", "testing"],
  },

  // ── Domain 5: Promo, Banner & Afiliasi (25–30) ────────────────────────────
  {
    number: 25,
    key: "promo",
    domain: "marketing",
    label: "Banner & Promo Beranda",
    technicalAlias: "Slider Banner Promosi Utama Toko",
    shortDesc: "Kelola slide banner promosi utama yang bergeser di bagian atas halaman beranda.",
    helpGuide:
      "Gunakan gambar lanskap yang jelas dengan tautan langsung ke game promo (mis. /topup/mlbb) agar pembeli langsung masuk halaman beli.",
    frequency: "harian",
    isDailyCore: true,
    href: "/admin/promo",
    permissionDomain: "marketing",
    intentKeywords: ["banner", "slider", "promo", "iklan beranda"],
  },
  {
    number: 26,
    key: "vouchers",
    domain: "marketing",
    label: "Kode Voucher Diskon",
    technicalAlias: "Manajemen Kupon Potongan Harga & Riwayat Klaim",
    shortDesc: "Buat kode promo potongan Rp atau % dengan minimal belanja, kuota, dan khusus game tertentu.",
    helpGuide:
      "Sistem menjaga voucher agar diskon tidak pernah membuat harga menjadi Rp0 atau minus (wajib minimal bayar positif).",
    frequency: "mingguan",
    href: "/admin/m/vouchers",
    permissionDomain: "marketing",
    intentKeywords: ["voucher", "kupon", "diskon", "kode promo", "potongan"],
  },
  {
    number: 27,
    key: "flash-sales",
    domain: "marketing",
    label: "Flash Sale & Gaming Fest",
    technicalAlias: "Jadwal Promo Countdown & Kuota Terbatas",
    shortDesc: "Atur produk promo harga spesial dengan hitung mundur di kotak Nata Gaming Fest.",
    helpGuide:
      "Pastikan harga promo tetap di atas harga modal Digiflazz supaya flash sale tetap untung dan tidak memicu pengaman anti-rugi.",
    frequency: "mingguan",
    href: "/admin/m/flash-sales",
    permissionDomain: "marketing",
    intentKeywords: ["flash sale", "gaming fest", "countdown", "diskon kilat"],
  },
  {
    number: 28,
    key: "quick-topup",
    domain: "marketing",
    label: "Atur Kotak Top Up Kilat",
    technicalAlias: "Konfigurasi Widget Quick Checkout Beranda Kanan",
    shortDesc: "Pilih 5 game prioritas yang muncul di widget TOP UP KILAT sebelah kanan beranda.",
    helpGuide:
      "Masukkan 5 game paling laris di toko Anda agar pembeli bisa langsung pilih nominal dari halaman depan dalam 2 klik.",
    frequency: "setup",
    href: "/admin/m/quick-topup",
    permissionDomain: "marketing",
    intentKeywords: ["top up kilat", "quick checkout", "widget", "game utama"],
  },
  {
    number: 29,
    key: "affiliates",
    domain: "marketing",
    label: "Referral & Afiliasi Kreator",
    technicalAlias: "Kode Afiliasi Streamer/Reseller & Payout Komisi Atomik",
    shortDesc: "Kelola kode referral streamer/teman, tarif komisi %, dan catat pencairan komisi.",
    helpGuide:
      "Pencairan komisi dilindungi kunci transaksi database sehingga mustahil mencairkan melebihi saldo komisi yang tersedia.",
    frequency: "mingguan",
    href: "/admin/m/affiliates",
    permissionDomain: "marketing",
    intentKeywords: ["referral", "afiliasi", "komisi", "streamer", "reseller", "kreator"],
  },
  {
    number: 30,
    key: "announcements",
    domain: "marketing",
    label: "Pengumuman & Pop-Up Promo",
    technicalAlias: "Bar Informasi Atas, Info Checkout & Pop-Up Terjadwal",
    shortDesc: "Tampilkan info jadwal event atau pemberitahuan singkat di bar atas & halaman checkout.",
    helpGuide:
      "Gunakan kalimat singkat 1 baris. Aktifkan tanggal selesai agar pengumuman otomatis menghilang setelah promo berakhir.",
    frequency: "mingguan",
    href: "/admin/m/announcements",
    permissionDomain: "marketing",
    intentKeywords: ["pengumuman", "announcement", "popup", "pop-up", "info promo"],
  },

  // ── Domain 6: Pengguna, Member & Explore (31–35) ──────────────────────────
  {
    number: 31,
    key: "members",
    domain: "community",
    label: "Pengguna & Pelanggan",
    technicalAlias: "Daftar User Aktif, Pembeli, Non-Register (Guest) & Register (Member)",
    shortDesc: "Lihat seluruh pembeli guest (tanpa akun), member terdaftar, user aktif, dan riwayat belanja.",
    helpGuide:
      "Gunakan 5 tab di atas tabel untuk memisahkan pembeli tamu (non-register), member terdaftar, user yang sudah bertransaksi, dan user aktif.",
    frequency: "harian",
    href: "/admin/m/members",
    permissionDomain: "community",
    intentKeywords: ["user", "pengguna", "member", "guest", "pelanggan", "non register", "pembeli"],
  },
  {
    number: 32,
    key: "rewards",
    domain: "community",
    label: "Poin Reward & Tukar Hadiah",
    technicalAlias: "Katalog Hadiah Poin Member & Persetujuan Klaim",
    shortDesc: "Buat hadiah tukar poin (voucher/diamond) dan proses permintaan klaim dari member.",
    helpGuide:
      "Setiap klaim memotong poin member secara atomik di database sehingga poin tidak pernah minus atau terpakai ganda.",
    frequency: "mingguan",
    href: "/admin/m/rewards",
    permissionDomain: "community",
    intentKeywords: ["poin", "reward", "hadiah", "tukar poin", "klaim"],
  },
  {
    number: 33,
    key: "articles",
    domain: "community",
    label: "Artikel & Panduan Game",
    technicalAlias: "CMS Halaman Penuh Artikel Explore (/artikel)",
    shortDesc: "Tulis dan terbitkan artikel panduan top-up, berita patch game, dan tips untuk SEO.",
    helpGuide:
      "Artikel tampil di seksi Explore beranda dan halaman penuh /artikel yang membantu toko Anda muncul di pencarian Google.",
    frequency: "mingguan",
    href: "/admin/m/articles",
    permissionDomain: "community",
    intentKeywords: ["artikel", "blog", "berita", "explore", "panduan", "konten"],
  },
  {
    number: 34,
    key: "tournaments",
    domain: "community",
    label: "Turnamen & Pendaftar Tim",
    technicalAlias: "Manajemen Event Esports & Daftar Tim Terdaftar",
    shortDesc: "Buat turnamen komunitas dan lihat seluruh tim yang sudah mendaftar beserta ekspor CSV.",
    helpGuide:
      "Klik tab 'Pendaftar Tim' untuk melihat nama tim, kapten, dan nomor WhatsApp peserta yang mendaftar dari halaman /turnamen.",
    frequency: "mingguan",
    href: "/admin/m/tournaments",
    permissionDomain: "community",
    intentKeywords: ["turnamen", "esports", "pendaftar", "tim", "lomba", "komunitas"],
  },
  {
    number: 35,
    key: "livescores",
    domain: "community",
    label: "Livescore & Jadwal Match",
    technicalAlias: "Pembaruan Skor Pertandingan Esports 1-Klik",
    shortDesc: "Tambah jadwal pertandingan esports dan perbarui skor Tim A/B dalam 1 klik.",
    helpGuide:
      "Gunakan tombol +1 dan ubah status menjadi LIVE saat pertandingan berlangsung agar kartu Livescore beranda selalu segar.",
    frequency: "mingguan",
    href: "/admin/m/livescores",
    permissionDomain: "community",
    intentKeywords: ["livescore", "skor", "match", "pertandingan", "jadwal"],
  },

  // ── Domain 7: Pengaturan Website, Notifikasi & Keamanan (36–40) ───────────
  {
    number: 36,
    key: "notifications",
    domain: "system",
    label: "Notifikasi, SMTP & WhatsApp",
    technicalAlias: "Email SMTP/Mailgun, Template Struk, WhatsApp Gateway OpenWA & Bot Alert",
    shortDesc: "Atur SMTP/Mailgun + template struk email, hubungkan WhatsApp Gateway OpenWA, dan bot alert.",
    helpGuide:
      "Semua kredensial SMTP & webhook dienkripsi AES-256-GCM. Gunakan tombol 'Tes Kirim' untuk memastikan email & WhatsApp benar-benar terkirim.",
    frequency: "setup",
    href: "/admin/m/notifications",
    ownerOnly: true,
    permissionDomain: "settings",
    intentKeywords: [
      "notifikasi",
      "email",
      "smtp",
      "mailgun",
      "whatsapp",
      "wa gateway",
      "openwa",
      "template struk",
      "discord",
      "telegram",
    ],
  },
  {
    number: 37,
    key: "settings",
    domain: "system",
    label: "Pengaturan Website Lengkap",
    technicalAlias: "Konten Umum, Branding/Focal Point Banner, Kontak Owner, Navigasi, Fitur",
    shortDesc: "Atur logo, warna, banner desktop/mobile + fokus X/Y%, kontak owner, navigasi, dan fitur toko.",
    helpGuide:
      "Disusun setara halaman Pengaturan Website Ebrystore. Pilih tab di atas (Umum, Branding, Kontak, Navigasi, Storefront, Fitur) lalu klik Simpan.",
    frequency: "setup",
    href: "/admin/pengaturan",
    ownerOnly: true,
    permissionDomain: "settings",
    intentKeywords: [
      "pengaturan",
      "website",
      "branding",
      "logo",
      "warna",
      "fokus banner",
      "kontak",
      "navigasi",
      "fitur",
      "domain",
    ],
  },
  {
    number: 38,
    key: "seo-legal",
    domain: "system",
    label: "SEO, OpenGraph & Legal",
    technicalAlias: "Meta Title/Template, Robots, Twitter/X Card, Verifikasi Google/Bing & Legal",
    shortDesc: "Atur judul SEO, template title, canonical, robots, kartu Twitter/X, verifikasi Google & Bing, serta legal.",
    helpGuide:
      "Isi kode verifikasi Google Search Console & Bing Webmaster di sini tanpa perlu mengedit kode. Cek pratinjau tampilan Google di sisi kanan.",
    frequency: "setup",
    href: "/admin/m/seo-legal",
    ownerOnly: true,
    permissionDomain: "settings",
    intentKeywords: ["seo", "meta", "opengraph", "twitter", "google verification", "bing", "robots", "legal", "privasi"],
  },
  {
    number: 39,
    key: "team",
    domain: "system",
    label: "Karyawan & Batas Akses",
    technicalAlias: "Tim Admin NataGamestore & Hak Akses Granular RBAC",
    shortDesc: "Tambah akun Owner/Operator dan pilih domain menu mana saja yang boleh mereka buka.",
    helpGuide:
      "Contoh: untuk staf CS, cukup centang 'Operasional Pesanan' dan 'Pengguna' agar mereka tidak bisa mengubah QRIS atau pengaturan Digiflazz.",
    frequency: "setup",
    href: "/admin/tim",
    ownerOnly: true,
    permissionDomain: "security",
    intentKeywords: ["tim", "karyawan", "admin", "operator", "role", "hak akses", "rbac"],
  },
  {
    number: 40,
    key: "security",
    domain: "system",
    label: "Keamanan, Maintenance & Audit",
    technicalAlias: "Sesi Login Aktif, Mode Tutup Sementara & Audit Log OWASP",
    shortDesc: "Pantau login aktif, keluarkan sesi mencurigakan, aktifkan Mode Maintenance, dan baca Audit Log.",
    helpGuide:
      "Gunakan Mode Maintenance jika ingin menutup sementara NataGamestore tanpa mengganggu Ebrystore. Setiap perubahan penting tercatat di Audit Log.",
    frequency: "darurat",
    href: "/admin/m/security",
    ownerOnly: true,
    permissionDomain: "security",
    intentKeywords: ["keamanan", "security", "audit", "log", "sesi", "maintenance", "tutup toko", "logout paksa"],
  },
] as const;

export const NATA_MODULE_BY_KEY: Record<string, NataAdminModuleDef> = Object.fromEntries(
  NATA_ADMIN_MODULES.map((m) => [m.key, m]),
);

export function searchNataAdminModules(rawQuery: string): NataAdminModuleDef[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...NATA_ADMIN_MODULES];
  const tokens = q.split(/\s+/).filter(Boolean);

  return NATA_ADMIN_MODULES.map((mod) => {
    const hayLabel = mod.label.toLowerCase();
    const hayTech = mod.technicalAlias.toLowerCase();
    const hayDesc = `${mod.shortDesc} ${mod.helpGuide}`.toLowerCase();
    const hayKeys = mod.intentKeywords.join(" ").toLowerCase();
    let score = 0;
    for (const t of tokens) {
      if (hayLabel.includes(t)) score += 10;
      else if (hayKeys.includes(t)) score += 8;
      else if (hayTech.includes(t)) score += 6;
      else if (hayDesc.includes(t)) score += 3;
      else if (String(mod.number) === t) score += 12;
      else return { mod, score: -1 };
    }
    return { mod, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.mod.number - b.mod.number)
    .map((entry) => entry.mod);
}

/* -------------------------------------------------------------------------- */
/* SKEMA PENGATURAN WEBSITE NATAGAMESTORE (1:1 PARITY EBRYSTORE)              */
/* -------------------------------------------------------------------------- */

export interface NataBannerSlideItem {
  imageUrl: string;
  mobileUrl: string;
  alt: string;
  targetUrl: string;
}

export interface NataNavLinkItem {
  label: string;
  url: string;
  location: "header" | "footer_product" | "footer_help" | "footer_legal";
  sort_order: number;
  is_active: boolean;
  open_in_new_tab: boolean;
}

export interface NataCustomPaymentMethod {
  id: string;
  type: "bank" | "ewallet" | "other";
  name: string;
  account_number: string;
  account_holder: string;
  instruction: string;
  is_active: boolean;
}

export interface NataWebsiteSettingsConfig {
  // 1. Konten Umum
  store_name: string;
  site_business_name: string;
  site_tagline: string;
  site_description: string;
  site_language: "id" | "en";
  site_timezone: "Asia/Jakarta" | "Asia/Makassar" | "Asia/Jayapura";
  site_date_format: "dd MMM yyyy" | "dd/MM/yyyy" | "yyyy-MM-dd";
  site_time_format: "HH:mm" | "hh:mm a";
  currency_default: "IDR";
  site_status: "live" | "soft_launch";
  site_primary_email: string;
  domain: string;

  // 2. Branding Lengkap (termasuk Desktop/Mobile Banner, Banner Tambahan, Focal X/Y%)
  site_logo_url: string;
  site_logo_dark_url: string;
  site_favicon_url: string;
  site_square_logo_url: string;
  site_accent_color: string;
  site_website_color: string;
  site_background_color: string;
  site_brand_short: string;
  home_banner_image_url: string;
  home_banner_mobile_image_url: string;
  home_banner_alt: string;
  home_banner_slides: NataBannerSlideItem[];
  home_banner_position_x: number; // 0..100%
  home_banner_position_y: number; // 0..100%

  // 3. Kontak Lengkap (termasuk Pemilik Pembayaran Manual)
  site_support_email: string;
  site_whatsapp: string;
  site_phone: string;
  site_address: string;
  site_operating_hours: string;
  site_help_cta_label: string;
  site_help_url: string;
  instagram_url: string;
  tiktok_url: string;
  discord_url: string;
  manual_payment_holder: string;
  manual_payment_number: string;

  // 4. Navigasi
  site_nav_items: NataNavLinkItem[];

  // 5. SEO Lengkap (1:1 Ebrystore)
  seo_default_title: string;
  seo_title_template: string;
  seo_default_description: string;
  seo_keywords: string;
  seo_canonical_base: string;
  seo_robots: "index, follow" | "noindex, nofollow";
  seo_og_title: string;
  seo_og_description: string;
  seo_og_image: string;
  seo_twitter_card: "summary" | "summary_large_image";
  seo_google_verification: string;
  seo_bing_verification: string;

  // 6. Storefront Web Top-Up
  storefront_show_catalog_public: boolean;
  storefront_show_ppob: boolean;
  storefront_show_flash_sale: boolean;
  storefront_show_quick_topup: boolean;
  storefront_show_explore: boolean;
  storefront_featured_games: number;
  storefront_default_sort: "popular" | "newest" | "name" | "manual";
  storefront_show_strike_price: boolean;
  storefront_show_stock_badge: boolean;

  // 7. Transaksi, Order & Pembayaran Web Top-Up
  order_expiry_minutes: number;
  qris_expiry_minutes: number;
  order_min_amount_idr: number;
  order_max_umi_amount_idr: number;
  invoice_number_prefix: string;
  auto_cancel_unpaid: boolean;
  auto_retry_digiflazz: boolean;
  refund_window_hours: number;
  manual_payment_active: boolean;
  qris_shopeepay_active: boolean;

  // 8. Fitur (Feature Flags Web Top-Up)
  feature_guest_checkout: boolean;
  feature_member_login: boolean;
  feature_rewards_points: boolean;
  feature_referral_affiliate: boolean;
  feature_voucher_promo: boolean;
  feature_flash_sale: boolean;
  feature_explore_articles: boolean;
  feature_tournaments: boolean;
  feature_livescore: boolean;
  feature_ppob_services: boolean;
  feature_wa_receipt: boolean;
  feature_email_receipt: boolean;

  // 9. Maintenance & Legal
  maintenance_active: boolean;
  maintenance_title: string;
  maintenance_message: string;
  maintenance_eta: string;
  maintenance_allow_admin: boolean;
  maintenance_excluded_routes: string[];
  terms_markdown: string;
  privacy_markdown: string;
  announcement_active: boolean;
  announcement_text: string;
}

export const NATA_PROTECTED_NAV_URLS = ["/lacak", "/daftar-harga"] as const;

export const DEFAULT_NATA_WEBSITE_SETTINGS: NataWebsiteSettingsConfig = {
  store_name: "NataGamestore",
  site_business_name: "NataGamestore Digital",
  site_tagline: "Top-Up Game Instan & PPOB 24 Jam - Proses Hitungan Detik",
  site_description:
    "Top-up diamond game populer, voucher game, pulsa, paket data, token PLN, dan e-wallet otomatis 24 jam tanpa perlu buat akun. Bayar QRIS cepat dengan struk SN resmi.",
  site_language: "id",
  site_timezone: "Asia/Jakarta",
  site_date_format: "dd MMM yyyy",
  site_time_format: "HH:mm",
  currency_default: "IDR",
  site_status: "live",
  site_primary_email: "cs@natagamestore.com",
  domain: "natagamestore.com",

  site_logo_url: "",
  site_logo_dark_url: "",
  site_favicon_url: "/favicon.ico",
  site_square_logo_url: "",
  site_accent_color: "#E11D48",
  site_website_color: "#0A0A0B",
  site_background_color: "#08090A",
  site_brand_short: "Nata",
  home_banner_image_url: "",
  home_banner_mobile_image_url: "",
  home_banner_alt: "Promo Top-Up Game Instan NataGamestore",
  home_banner_slides: [],
  home_banner_position_x: 50,
  home_banner_position_y: 50,

  site_support_email: "cs@natagamestore.com",
  site_whatsapp: "",
  site_phone: "",
  site_address: "",
  site_operating_hours: "Otomatis 24 Jam · CS Aktif 08.00–23.00 WIB",
  site_help_cta_label: "Hubungi kami",
  site_help_url: "/lacak",
  instagram_url: "",
  tiktok_url: "",
  discord_url: "",
  manual_payment_holder: "",
  manual_payment_number: "",

  site_nav_items: [
    { label: "Top Up", url: "/", location: "header", sort_order: 1, is_active: true, open_in_new_tab: false },
    { label: "Daftar Harga", url: "/daftar-harga", location: "header", sort_order: 2, is_active: true, open_in_new_tab: false },
    { label: "Lacak Pesanan", url: "/lacak", location: "header", sort_order: 3, is_active: true, open_in_new_tab: false },
    { label: "Artikel", url: "/artikel", location: "header", sort_order: 4, is_active: true, open_in_new_tab: false },
    { label: "Mobile Legends", url: "/topup/mlbb", location: "footer_product", sort_order: 1, is_active: true, open_in_new_tab: false },
    { label: "Free Fire", url: "/topup/free-fire", location: "footer_product", sort_order: 2, is_active: true, open_in_new_tab: false },
    { label: "Cek Status Order", url: "/lacak", location: "footer_help", sort_order: 1, is_active: true, open_in_new_tab: false },
    { label: "Daftar Harga", url: "/daftar-harga", location: "footer_legal", sort_order: 1, is_active: true, open_in_new_tab: false },
  ],

  seo_default_title: "NataGamestore - Top-Up Game Instan, Diamond Murah & PPOB 24 Jam",
  seo_title_template: "%s | NataGamestore",
  seo_default_description:
    "Top-up game populer, voucher game, pulsa, paket data, token PLN, dan e-wallet otomatis 24 jam tanpa login. Bayar QRIS cepat dengan struk SN resmi.",
  seo_keywords:
    "natagamestore, top up game instan, diamond mlbb murah, top up free fire qris, pulsa, token pln, e-wallet",
  seo_canonical_base: "https://natagamestore.com",
  seo_robots: "index, follow",
  seo_og_title: "NataGamestore - Top-Up Game Instan 24 Jam",
  seo_og_description: "Top-up diamond & PPOB otomatis hitungan detik tanpa perlu daftar akun.",
  seo_og_image: "",
  seo_twitter_card: "summary_large_image",
  seo_google_verification: "",
  seo_bing_verification: "",

  storefront_show_catalog_public: true,
  storefront_show_ppob: true,
  storefront_show_flash_sale: true,
  storefront_show_quick_topup: true,
  storefront_show_explore: true,
  storefront_featured_games: 8,
  storefront_default_sort: "popular",
  storefront_show_strike_price: true,
  storefront_show_stock_badge: true,

  order_expiry_minutes: 15,
  qris_expiry_minutes: 15,
  order_min_amount_idr: 1000,
  order_max_umi_amount_idr: 500000,
  invoice_number_prefix: "NTG",
  auto_cancel_unpaid: true,
  auto_retry_digiflazz: true,
  refund_window_hours: 24,
  manual_payment_active: false,
  qris_shopeepay_active: true,

  feature_guest_checkout: true,
  feature_member_login: true,
  feature_rewards_points: true,
  feature_referral_affiliate: true,
  feature_voucher_promo: true,
  feature_flash_sale: true,
  feature_explore_articles: true,
  feature_tournaments: true,
  feature_livescore: true,
  feature_ppob_services: true,
  feature_wa_receipt: true,
  feature_email_receipt: true,

  maintenance_active: false,
  maintenance_title: "Sedang Pemeliharaan Singkat",
  maintenance_message:
    "NataGamestore sedang melakukan pembaruan sistem. Silakan kembali beberapa menit lagi.",
  maintenance_eta: "±15 menit",
  maintenance_allow_admin: true,
  maintenance_excluded_routes: ["/admin", "/api"],
  terms_markdown:
    "1. Pastikan User ID, Zone/Server ID, atau nomor tujuan sudah benar sebelum membayar.\n2. Pembayaran QRIS diproses otomatis setelah nominal pas terdeteksi.\n3. Transaksi yang sudah terkirim ke tujuan tidak dapat dibatalkan.",
  privacy_markdown:
    "1. NataGamestore hanya menyimpan User ID/nomor tujuan dan nomor WhatsApp untuk pengiriman struk serta pelacakan pesanan.\n2. Kami tidak pernah meminta kata sandi akun game Anda.",
  announcement_active: true,
  announcement_text: "Proses otomatis 24 jam · QRIS 0% biaya admin · Tanpa perlu buat akun",
};

export const NATA_PERMISSION_DOMAINS: Array<{
  key: NataPermissionDomain;
  label: string;
  description: string;
}> = [
  { key: "orders", label: "Operasional Pesanan", description: "Beranda, Pesanan, Antrean Gagal, Refund, SN/Struk" },
  { key: "catalog", label: "Katalog Game & Harga", description: "Game/PPOB, Harga SKU, Bulk Reprice, Produk Gangguan" },
  { key: "finance", label: "Keuangan & QRIS", description: "QRIS Shopee, Cek Uang Masuk, Laporan Laba, Ekspor CSV" },
  { key: "digiflazz", label: "Digiflazz & Anti Rugi", description: "Saldo Digiflazz, Pengaman Anti Rugi, Sandbox, Log" },
  { key: "marketing", label: "Promo & Afiliasi", description: "Banner, Voucher, Flash Sale, Top Up Kilat, Referral" },
  { key: "community", label: "Pengguna & Explore", description: "User Guest/Member, Poin Reward, Artikel, Turnamen, Livescore" },
  { key: "settings", label: "Pengaturan & Notifikasi", description: "Website Settings, SEO, SMTP/Mailgun, WhatsApp Gateway" },
  { key: "security", label: "Tim & Keamanan", description: "Blokir Spam, Tim Admin, Sesi Aktif, Maintenance, Audit Log" },
];

/* -------------------------------------------------------------------------- */
/* OWASP SECURITY HELPERS (ANTI-XSS, ANTI-SQLi, ANTI-CSV-INJECTION, SSRF)     */
/* -------------------------------------------------------------------------- */

const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_VERIFY_TOKEN_RE = /^[A-Za-z0-9._~-]{0,120}$/;

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) < 32) return true;
  }
  return false;
}

function stripAsciiControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    out += code < 32 ? " " : value[i];
  }
  return out;
}

/** Validasi URL anti-XSS: hanya izinkan path internal `/...` atau `https://...`. */
export function sanitizeNataUrl(raw: string | null | undefined, allowEmpty = true): string | null {
  const value = (raw ?? "").trim();
  if (!value) return allowEmpty ? "" : null;
  if (hasAsciiControlChar(value) || /[<>`"']/.test(value)) return null;
  const lower = value.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return null;
  }
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return null;
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidHexColor(hex: string): boolean {
  return SAFE_HEX_RE.test(hex.trim());
}

export function isValidVerificationToken(token: string): boolean {
  return SAFE_VERIFY_TOKEN_RE.test(token.trim());
}

/** Sanitasi input pencarian untuk query PostgREST `.or()` / `.ilike()` (anti filter injection). */
export function sanitizePostgrestQuery(raw: string, maxLen = 80): string {
  return stripAsciiControlChars(raw)
    .replace(/[,()\\'"`%_*;]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/** Anti CSV Formula Injection (OWASP): prefix sel yang diawali `=`, `+`, `-`, `@`, tab, CR. */
export function escapeCsvFormulaCell(value: unknown): string {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/** Validasi SSRF ketat untuk URL Webhook Bot Alert (hanya Discord & Telegram resmi via HTTPS). */
export function isSafeBotWebhookUrl(channelType: "discord" | "telegram", rawUrl: string): boolean {
  const value = rawUrl.trim();
  if (!value || hasAsciiControlChar(value) || /\s/.test(value)) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (channelType === "discord") {
      return (
        (host === "discord.com" || host === "discordapp.com") &&
        u.pathname.startsWith("/api/webhooks/")
      );
    }
    if (channelType === "telegram") {
      return host === "api.telegram.org" && /^\/bot[A-Za-z0-9:_-]+\/sendMessage$/.test(u.pathname);
    }
    return false;
  } catch {
    return false;
  }
}

/** Validasi SSRF ketat untuk host SMTP Custom (hanya FQDN publik valid, blokir IP literal & host internal). */
export function isSafeSmtpHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 160 || hasAsciiControlChar(host) || /[\s/:@?#\\]/.test(host)) return false;
  // Tolak IPv6 literal, IPv4 literal, atau numerik murni
  if (host.includes(":") || /^[0-9.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".arpa") ||
    host === "metadata.google.internal"
  ) {
    return false;
  }
  const labels = host.split(".");
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1] ?? "";
  if (!/^[a-z]{2,24}$/.test(tld)) return false;
  return labels.every((lbl) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(lbl));
}

/** Cek apakah alamat IP hasil resolusi DNS termasuk rentang privat / loopback / metadata (Anti-SSRF). */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;
  // IPv6 mapped IPv4 (::ffff:127.0.0.1)
  if (ip.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(ip.slice(7));
  }
  if (ip.includes(":")) {
    return (
      ip === "::" ||
      ip === "::1" ||
      ip.startsWith("fc") ||
      ip.startsWith("fd") ||
      ip.startsWith("fe8") ||
      ip.startsWith("fe9") ||
      ip.startsWith("fea") ||
      ip.startsWith("feb") ||
      ip.startsWith("ff")
    );
  }
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Cloud metadata / link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

export function maskSensitiveValue(raw: string | null | undefined, visibleTail = 4): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  if (s.length <= visibleTail) return "••••";
  return `${"•".repeat(Math.min(8, s.length - visibleTail))}${s.slice(-visibleTail)}`;
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "***";
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}
