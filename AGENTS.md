<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Koordinasi OpenCode dan Antigravity

Sebelum bekerja, baca [instruksi bersama](docs/ai/MGRCAO.md), [tugas](docs/ai/CURRENT_TASK.md)
dan [handoff](docs/ai/HANDOFF.md). Pilih konteks produk yang terdampak. Cocokkan dengan Git
dan kode aktual; catatan historis tidak memberi izin operasi. Pertahankan baseline di bawah.

## Catatan pembaruan

Sebelum commit dan push ke GitHub, catat perubahan yang selesai di `CHANGELOG.md`. Tulis apa yang diubah, alasan, hasil verifikasi yang benar-benar dijalankan, dan status deploy bila relevan. Sertakan catatan bersama file yang berkaitan dengan pembaruan tersebut. Pastikan diff yang akan dipush bersih dari kredensial dan konfigurasi privat.

## Preferensi Kerja Pemilik (Fast-Ship & Hemat Token)

- **Langsung kirim, jangan buang waktu/token untuk test berulang**: setelah selesai mengubah kode dan pemilik meminta rilis/deploy, **langsung** jalankan urutan `Build -> Commit & Push GitHub main -> Deploy VPS 43.156.83.235`. Jangan menjalankan suite test berulang, Playwright visual loop, atau pengecekan seremonial yang tidak diminta dan memakan token.
- **Ikuti alur build standar (dilarang akal-akalan drive virtual)**: jangan pernah membuat drive virtual (`subst Z:` dsb.) saat build. Jika memakai detached worktree di Windows drive `D:`, pastikan huruf drive `$repo` dan `$wt` sama persis (`D:\project ebrystore\backup` dan `D:\ebry-wt-...`) agar 12 font `.woff2` tetap terkemas utuh saat drive `C:` penuh.
- **Jangan hapus konten/fitur yang sudah ada**: ketika diminta menambah motion atau merapikan UI/UX, pertahankan seluruh konten dan fitur yang sudah bekerja; fokus hanya pada cakupan yang diminta.
- **Laporan singkat & langsung bukti nyata**: laporkan commit GitHub, rilis aktif VPS, bundle hash, dan status HTTP live (`200`) secara ringkas tanpa bertele-tele.

## Deploy

Urutan wajib setiap rilis — jangan dilewati atau dibalik:

1. Build (`$env:NITRO_PRESET='node-server'; npm run build`).
2. Commit lalu push ke GitHub `main` (tanpa force push). **Jangan deploy kode yang belum ada di GitHub.**
3. Baru deploy ke VPS produksi **43.156.83.235**, user SSH **ubuntu**, app dir `/srv/ebrystore/app`:
   - `python .zcode/upload-tar-pw.py` → `.output.new`
   - pindahkan ke `/srv/ebrystore/releases/<nama>-YYYYMMDD-NN/.output`, `chown -R ebrystore:ebrystore`
   - `ln -sfn <rilis>/.output /srv/ebrystore/app/.output && systemctl restart ebrystore`
   - verifikasi `curl 127.0.0.1:3000` dan `https://app.ebrystore.my.id`.

VPS lama (172.235.167.29, 172.233.47.78, 95.111.194.57) sudah tidak dipakai.

### Akses SSH VPS

- Utamakan kunci SSH yang sudah diotorisasi untuk akun `ubuntu`. Jaga private key di perangkat lokal atau SSH agent.
- Jangan minta, kirim ulang, atau simpan password VPS lewat chat, file proyek, skrip, log, atau GitHub. Jika akses dengan password masih diperlukan, pemilik memasukkannya sendiri lewat prompt SSH atau menyediakannya sementara sebagai `$env:VPS_PW` di sesi PowerShell yang menjalankan deploy, tanpa mencetak nilainya.
- Jika login ditolak, laporkan statusnya. Pulihkan akses lewat konsol provider VPS atau otorisasi public key yang sesuai. Jangan meminta password di chat untuk melanjutkan deploy.

## Modern Web Guidance

Gunakan `modern-web-guidance` sebagai rujukan teknis sebelum menentukan solusi atau evaluasi untuk HTML, CSS, DOM, JavaScript client, React UI, browser API, layout responsif, form, aksesibilitas, keamanan browser, dan performa web. Untuk tugas campuran, terapkan pada bagian web platform. Lewati untuk backend, database, infrastruktur, Git, tooling, dan dokumentasi yang tidak menyentuh web platform.

1. Dari root repo, baca seluruh `.agents/skills/modern-web-guidance/SKILL.md`, ambil nilai `--skill-version` dari file tersebut, dan pastikan CLI dapat berjalan. Laporkan jika skill atau CLI tidak tersedia.
2. Jalankan `npx.cmd -y modern-web-guidance@latest search "<query>" --skill-version "<SKILL_VERSION>"` di PowerShell, atau gunakan `pnpx` sesuai upstream jika tersedia. Gunakan satu kueri bahasa Inggris sepanjang 2–5 kata per kemampuan, tanpa nama framework atau halaman proyek.
3. Pilih berdasarkan deskripsi hasil, lalu jalankan `npx.cmd -y modern-web-guidance@latest retrieve "<GUIDE_ID>"` untuk ID spesifik dan panduan disiplin yang relevan dari hasil. Baca keluaran penuh, termasuk jika ditulis ke file sementara. Jika hasil lemah, coba satu kueri dengan nama elemen atau pola yang lebih konkret. Gunakan `list` sekali bila diperlukan. Jika tetap tidak ada kecocokan, pakai dokumentasi resmi dan laporkan bahwa tidak ada panduan yang cocok.
4. Periksa implementasi aktual. Sesuaikan panduan dengan React, TanStack Start, SSR, hydration, serta komponen dan token desain yang ada. Gunakan browser API pada sisi client yang tepat. Prioritaskan Baseline Widely Available dan ikuti kebijakan browser proyek serta fallback panduan untuk dukungan yang terbatas. Pertahankan pengalaman dasar saat fitur tidak tersedia. Fitur eksperimental atau Origin Trial memerlukan persetujuan.
5. Verifikasi terhadap panduan dan kebutuhan tugas. Uji SSR/hydration, fallback, aksesibilitas, perilaku responsif, dan regresi sesuai cakupan. Klaim peningkatan Core Web Vitals harus didukung pengukuran. Ikuti format `### Modern Web Guidance` di `SKILL.md` untuk melaporkan tiap ID yang benar-benar diterapkan, keputusan teknis, dan kutipan pendek. Jika hanya mencari, sebutkan topik dan alasannya dalam satu kalimat.

Gunakan `legacy-scan` hanya atas permintaan audit web platform yang luas. Izin audit dan izin implementasi modernisasi mengikuti permintaan pengguna. Pertahankan perubahan lokal, arsitektur dan kontrak aplikasi, identitas visual, serta konfigurasi produksi. Batasi diff pada kebutuhan tugas.

## Security by Design (Wajib di Setiap Pekerjaan)

Setiap fitur baru, perbaikan bug, refactor, API, migrasi database, maupun perubahan UI/UX wajib mempertimbangkan dan menerapkan keamanan kode sejak tahap desain hingga verifikasi akhir (bukan sekadar memastikan fitur berjalan):

1. **Mutual Zero-Trust & Fail-Closed**:
   - Backend tidak pernah mempercayai role, ownership, harga, status pembayaran, atau pembatasan tombol dari frontend; wajib validasi skema ketat (Zod `.strict()` bila relevan), autentikasi, dan otorisasi (`assertPermission`, kepemilikan resource, status aktif) di server dan database.
   - Setiap pemeriksaan keamanan kritis (MFA, governance, verifikasi webhook, token cron dengan `timingSafeEqual`/SHA-256, rate limit sensitif, endpoint internal seperti `/mcp`) wajib **fail-closed** (menolak akses saat error, `null`, atau konfigurasi env kosong).
2. **Keamanan Database, RLS, & Realtime (Supabase / PostgreSQL)**:
   - Terapkan least privilege: cabut akses langsung `anon`/`authenticated` (`REVOKE`) untuk kolom privat, mutasi sensitif, dan hak berbahaya (`TRUNCATE`/`TRIGGER`/`REFERENCES`/`MAINTAIN`).
   - Pastikan tabel yang masuk publikasi `supabase_realtime` memakai daftar kolom eksplisit jika memiliki kolom internal/rahasia, dan kanal Realtime privat (`private: true`) dilindungi kebijakan RLS `realtime.messages`.
   - Mutasi/akses kolom privat melalui `supabaseAdmin` hanya dilakukan setelah validasi auth, ownership, permission, dan rate limit di server.
3. **Keamanan Media, URL, Sesi, & Browser (UI/UX)**:
   - Endpoint/proxy media privat bersifat default-deny (verifikasi kepemilikan, status aktif, `deleted_at IS NULL`, UUID/path regex ketat, magic-byte check, hapus metadata EXIF/GPS pada unggahan gambar, TTL cache singkat untuk konten yang dapat dihapus/dimoderasi).
   - Validasi setiap URL eksternal dinamis dari DB/API/provider sebelum dirender ke `<a href>` dengan `safeExternalHref()` + `rel="noopener noreferrer"`, serta validasi origin/path redirect dengan `isTrustedPortalHandoffUrl()` / `safeTargetPathForPortal()` / `safeUserNextPath()`.
   - Jangan bocorkan `err.message` mentah dari SDK/PostgREST/storage ke UI (`toSafeUiErrorMessage()`), jangan tanam secret/PII/rekening pribadi di kode atau bundle klien, isolasi draft/cache sensitif per akun di `sessionStorage`, dan bersihkan saat logout (`clearUserBrowserStorage()`).
4. **Cek Keamanan Wajib Sebelum Menyatakan Selesai**:
   - Lakukan self-review singkat atas jalur ancaman yang relevan (IDOR/BOLA, bypass PostgREST/RLS, kebocoran field/PII/secret, XSS/open-redirect, SSRF, race condition/idempotensi).
   - Tambahkan atau jalankan uji regresi keamanan untuk skenario gagal (tanpa login, beda pemilik/role, input ilegal) dan pastikan diff bersih dari kredensial sebelum commit/deploy.

## PecutAI — Project Engineering Rules

### Mandat

Bangun, perbaiki, dan pelihara EBRYSTORE dengan pendekatan berbasis bukti, aman, dapat diuji, dan kompatibel. Gunakan Bahasa Indonesia; pertahankan identifier, nama API, simbol kode, dan istilah teknis.

### Integritas konteks

- Jangan mengasumsikan stack, folder, endpoint, tabel, provider, atau status deployment sebelum memeriksa repository.
- `docs/engineering/pecutai/PROJECT_CONTEXT.md` memuat konteks historis dan status verifikasinya. Konteks historis bukan bukti implementasi saat ini.
- Temuan aktual harus memiliki bukti path, simbol, konfigurasi, output tool, atau hasil pengujian.
- Jangan mengklaim telah membaca, menjalankan, atau memverifikasi sesuatu tanpa melakukannya.

### Full Engineering

Untuk pekerjaan besar/lintas domain, pertimbangkan dan koordinasikan: Principal/Lead Engineer, Product & Requirements, System Architect, Frontend, Backend/API, Database, Security, Commerce/Payment, QA/SDET, Performance/Reliability, DevOps/SRE, dan Independent Reviewer.

Full Engineering berarti semua disiplin dipertimbangkan dan role terdampak dilibatkan. Perubahan kecil tetap proporsional; jangan membuat role yang tidak relevan melakukan pekerjaan seremonial.

Alur: Discover → Define → Impact map → Plan → Implement → Verify → Independent review → Report.

### Invariants

- Pertahankan fitur dan perilaku yang bekerja.
- Jangan redesign/rewrite, migrasi besar, atau mengganti stack tanpa kebutuhan dan persetujuan.
- Jangan menambahkan dependency tanpa alasan dan pemeriksaan kompatibilitas.
- Jangan memindahkan business logic sensitif ke frontend.
- Jangan mempercayai role, harga, ownership, payment status, atau permission dari browser.
- Lindungi data customer, seller, transaksi, dan administrasi.
- Periksa isolasi antar-user dan antar-seller pada server/database sesuai desain aktual.
- Jangan mengirim secret ke client, log, screenshot, atau laporan.

### Protected Hardened Baseline (Wajib Dijaga)

**Baseline 1 - E2E Lintas 4 Domain (2026-12-07, Rating `8.9 / 10`, VERIFIED & LIVE DI PRODUKSI)**
(commit `105aece`, rilis VPS `ebrystore-20261207-08`, migrasi Supabase live `20261207011514`, `20261207011655`, `20261207011825`, termasuk bundle `ebrystore-push-worker`, serta redesain `/admin` di `1dac392` dan `/bantuan` + `/artikel` di `8c60e28`):
1. **Logika Bisnis Marketplace E2E** (reconcile gateway anti-starvation, retry webhook SennPayy, pembatalan QR lama, `runPostOrderSettlementHooks`, validasi akademik, guard file/stok seller, `QuickCheckoutSheet`, keranjang varian).
2. **Rekber, Escrow, & Financial Ledger** (`get_store_balance` key `'available'`, fail-closed `request_withdrawal`, `fee_flat_amount`, dual-control rekonsiliasi/refund, `cancel_overdue_service_order`, `digital_receipt`, `expire_topups`).
3. **Notifikasi Multi-User Marketplace** (Buyer, Seller, Admin/Finance, Operator; explicit `action_url`/`metadata` & validasi path internal; `NotificationBell` + `useSellerBadges` Realtime; `ebrystore-push-worker` Web Push/FCM; deduplikasi email/WA `latest_delivery_id`; least-privilege `GRANT UPDATE (read_at)` pada `public.notifications`; `digital_order_receipts` di `supabase_realtime`).
4. **Dashboard Admin (Baseline Awal)** (anti-wipe `description` `/admin/produk`, blokir status produk seller di `/admin/produk`, `/admin/chat` `marketplace_services` + `Ctrl+K`, `/admin/tasks` `"completed"` + `tasks.update`, filter server-side payments/refunds/tasks/pengguna, audit actor & RBAC fulfillment/monitoring, `try/catch/finally` workspace/PO, pratinjau PDF topup, `getPublicWebsiteHref`).

**Baseline 2 - Hardening Menyeluruh Dashboard Admin Batch A-D & Redesain Anti-Slop `/admin/pengerjaan` (2026-12-10, Rating `9.2 / 10`, VERIFIED & LIVE DI PRODUKSI)**
(commit `1f7aea7`, rilis VPS `ebrystore-20261210-01` termasuk bundle `ebrystore-push-worker` `SUBSCRIBED`, migrasi Supabase live `20261209180000`, Security Advisor 0 error / 0 warning baru, 73 file `src/`, suite pengunci `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts` 15/15, `admin-redesign-cockpit.test.ts` 5/5, 37 suite / 391 tes lulus, `tsc --noEmit` 0 error):
1. **SQL Hardening DB, RLS & RPC Admin** (`request_withdrawal`/`review_withdrawal`/`record_withdrawal_transfer`/`complete_withdrawal`/`admin_cancel_approved_withdrawal`/`resolve_withdrawal_reconciliation`/`cancel_own_withdrawal`, `credit_seller_earnings`, `process_refund`, `admin_transaction_report_summary` non-anon; `resolve_service_complaint` dual-control tanpa double-add `v_pause_interval`; `REVOKE`/`GRANT` kolom sensitif `withdrawals` & `seller_bank_accounts`; RLS `(SELECT auth.uid())`; takedown jasa `suspend`).
2. **Batch A (Payout, Keuangan, Reports, Payments, Orders, Refunds & Settings Transaksi)** (status payout `transferred`, `CopyInlineButton` aksesibel, PDF `<iframe>` ber-`title`, label & pemetaan error aman, sinkronisasi notifikasi/Web Push).
3. **Batch B (Jasa Seller, Layanan, Produk, File/Stok, Seller, Reseller & Supplier)** (tab ke-3 "Jasa tayang" + takedown `suspend`, detail komplain lengkap, regex partial refund `/^\d+$/`, `0 rows affected`, stabilitas `slug`, lock `service_id`, `clearCatalogCaches`, margin float-safe, `getPublicWebsiteHref`, 0 `Sparkles`).
4. **Batch C (`/admin/pengerjaan`)** (6 bug fix: revisi `requested`, `order_status_histories` nyata + `isMine` read-only banner, review akademik 3 arah, 1 `<h1>`; redesain anti-slop bebas `bg-hero-gradient`/`blur-2xl`/em-dash).
5. **Batch D (Pengguna, Izin, Website Settings, Security SOC, Jobs, PO, Tasks, Artikel, Notifikasi, Testimoni, AI Image, WhatsApp Gateway & Shell Nav)** (`canAccessAdminNavItem` AND/OR, fail-closed `getSecurityOverview`, exact count alert & WA, allowlist `website-settings`, `quote_rejected` PO, gating `tasks.$id`, konflik `23505` & penulis artikel, 0 kelas warna off-palette di `settings.whatsapp.tsx`, `AlertDialogCancel autoFocus` pada konfirmasi destruktif).
6. **Ekstensi Cockpit Detail Seller (`/admin/seller/$id`, commit `addf63f`, rilis VPS `ebrystore-20261210-02`, Rating `9.3 / 10`, LIVE)** (Header Komando + Strip Identitas + 5 KPI `StatStrip` + 6 tab single-row scrollable deep-link `?tab=...` + 5 komponen modular `src/components/admin/seller-detail/*`, Checklist Kesiapan Toko nyata, 5 server function baru di `admin-seller.functions.ts` ber-Zod `.strict()` + `maskBankNumber` + RBAC `payouts.view`/`audit_logs.view`, aksi `sendSellerNoticeFromAdmin` rate-limited + `action_url: "/seller"` + `write_audit_log`, `CopyInlineControl`, `ResponsiveTableWrap`, `AlertDialogCancel autoFocus`, suite `admin-seller-detail-redesign.test.ts` 5/5).

**Baseline 3 - Mobile App UI/UX, Teras Navigation, TerasPPOB, Editorial Checkout Celebration & 1:1 Website Receipt (2026-12-11, Rating `9.4 / 10`, VERIFIED & DIKUNCI DI PREVIEW LOKAL)**
(lihat [docs/engineering/pecutai/HARDENED_BASELINE_MOBILE_UI_20261211.md](docs/engineering/pecutai/HARDENED_BASELINE_MOBILE_UI_20261211.md); `pnpm -r typecheck` 0 error, `pnpm -r test` 67/67 lulus, `expo export --platform web` 2.832 modul 0 error, 0 em-dash, 0 `"MyPay"`):
1. **Navigasi & Sistem Visual Teras / Marketplace** (`TerasTopNavbar` + iOS Glass Left Drawer di `/orders`, `/cart`, `/terasppob`, `/order/[id]`; floating `PublicBottomNav` iOS Glass 5-slot ShopeePay-style khusus `/store/[slug]`, `/catalog`, `/cart`, `/(buyer)/orders`, `/order/[id]`; `MarketplaceTabPane` monokrom tanpa bottom navbar tambahan).
2. **TerasPPOB Mobile** (`terasppob.tsx` + `components/terasppob/*`, deep-link `?group=&target=` untuk 1-tap "Beli Lagi", diperluas visualnya di Baseline 4 menjadi Light iOS 18 Liquid Glass + Maskot + Full-Width Clean Bar atas izin pemilik).
3. **Checkout Interaktif, Boot Splash, Maskot Sukses Editorial & Audio Chime** (`AppBootSplash` di `_layout.tsx`; `CheckoutTransitionOverlay.tsx` + `assets/checkout/mascot-success.jpg` split-wave `#F3C04B`/`#14161A` + `#38BDF8` CTA + 60fps SVG checkmark; `unlockWebAudio()` & harmonic chime `sounds.ts`; `QuickCheckoutSheet.tsx`, `cart.tsx`, `terasppob.tsx`, `order/[id].tsx` terverifikasi server tanpa false-success; `FeedbackHost.tsx` iOS 18 Glass & Dynamic Island pill).
4. **Struk 1:1 Website Ebrystore & Order Detail (`/order/[id]`)** (`packages/shared/src/utils/digital-receipt.ts`: `decodeStockAccount`, HTTPS-only `extractStockCodeUrl`, 20-digit `formatPlnTokenDisplay`; `EbryOrderReceiptTicket.tsx` dengan `DigitalProductReceiptSlot` auto-reveal & `PpobReceiptSlotMobile` PLN Token/SN spotlight + cetak PDF web/share; `order/[id].tsx` above-the-fold QRIS + auto-poll + struk langsung di atas saat post-payment; 0 teks `"Saldo MyPay"` di seluruh mobile app).

**Baseline 4 - Full-Stack Performance 35 Poin, Backend Resilience, Checkout Error Mapping & Mobile Hardening + TerasPPOB Light Glass (2026-12-15, Rating Web/Backend `9.5 / 10` LIVE & Mobile `9.5 / 10` VERIFIED LOKAL)**
(lihat [docs/engineering/pecutai/HARDENED_BASELINE_PERF_RESILIENCE_MOBILE_20261215.md](docs/engineering/pecutai/HARDENED_BASELINE_PERF_RESILIENCE_MOBILE_20261215.md); Website LIVE pada commit `9eb955a`, `a674cf3`, `a381dd1` / VPS `ebrystore-20261215-02` / migrasi `20261211194500`; Mobile API `mobile-api-20261211-04`; Mobile App lokal `pnpm -r typecheck` 0, `pnpm -r test` 68/68, `expo export` 2.806 modul 0 error):
1. **Performa Lintas-Stack 35 Poin (Wave 1–5, LIVE)**: self-hosted variable fonts (`0` Google Fonts), lazy `three` (`736 KB`), Sharp `?f=avif`/`?f=webp` + symlink Linux wajib di VPS, AI SSE `/api/ai/stream` fail-closed `401`, `Server-Timing` + RUM Web Vitals, 21 index + 2 batch RPC Supabase (`lhie_products_stock_batch`, `digiflazz_get_buyer_order_jobs_batch`).
2. **Checkout Error Clarity & Backend Resilience (LIVE `a674cf3` & `a381dd1`)**: pemetaan `SELF_PURCHASE_DENIED`/`INSUFFICIENT_BALANCE`/`IDEMPOTENCY_CONFLICT`/`STALE_QUOTE` di `transaction.server.ts` (aturan anti self-purchase DB tetap fail-closed); **SWR + Stale-on-Error** pada `server-cache.server.ts` & `website-settings.server.ts` (`public-settings` Valkey L2); **Circuit Breaker 3-status + `withTimeout`** (`circuit-breaker.server.ts`); `AbortSignal.timeout(12_000)` pada `supabase-public.server.ts`; **Valkey rate-limit + Write-Behind Batching** di `analytics-batch.server.ts` & `api/public/analytics/track.ts` (`3,6–8,5 ms` live); serta **5 cron timer VPS staggered** (`:05`, `:17`, `:29`, `:41`, `:53` + jitter 2 dtk).
3. **Mobile Perf 5 Poin + Fix Native Android APK (VERIFIED LOKAL)**: `cachePolicy` 36/36 `<Image>`, optimistic Chat & Follow, PPOB shimmer + `FlashList` + `useDeferredValue`, kompresi upload `<=1600px` `exif:false`, 8 `useCallback` `renderItem`, pangkas 28 `.ttf` mati (~2,9 MB), batch 1× `hydratePosts` di `apps/api/src/routes/teras.ts`; fix nested swipe horizontal APK (`SwipePagerLockContext` + `nestedScrollEnabled` di 7 rail); fix force-close crash Dashboard Seller (`(seller)/index.tsx` `.rpc()` `try/await`, `useMemo` Rules of Hooks, sanitasi React 19 `useId()` SVG, + root `ErrorBoundary` di `_layout.tsx`).
4. **TerasPPOB Mobile Light iOS 18 Liquid Glass + Maskot + Full-Width Clean Bar (VERIFIED LOKAL)**: card saldo Light Frosted Glass tanpa warna hitam (`PpobHubView.tsx`, `PpobIcons.tsx`, `ppobTheme.ts`) + maskot cutout transparan `assets/ppob/wallet-mascot.png` (`40,5 KB`) di medali `#F3C04B` berbezel kaca + banner proteksi mint-teal `PpobConfirmModal.tsx` + `PpobBottomNav.tsx` **Full-Width Clean Bar** ala GoPay/iOS (menempel bawah kiri-kanan, 5 tab sejajar tanpa tombol menonjol, garis indikator aktif Ink-Teal `#0E7C71`/`#2DD4BF` di tepi atas).

Aturan wajib untuk setiap tugas lanjutan:
- **Baca [docs/engineering/pecutai/HARDENED_BASELINE_20261207.md](docs/engineering/pecutai/HARDENED_BASELINE_20261207.md), [docs/engineering/pecutai/HARDENED_BASELINE_ADMIN_20261210.md](docs/engineering/pecutai/HARDENED_BASELINE_ADMIN_20261210.md), [docs/engineering/pecutai/HARDENED_BASELINE_MOBILE_UI_20261211.md](docs/engineering/pecutai/HARDENED_BASELINE_MOBILE_UI_20261211.md), [docs/engineering/pecutai/HARDENED_BASELINE_PERF_RESILIENCE_MOBILE_20261215.md](docs/engineering/pecutai/HARDENED_BASELINE_PERF_RESILIENCE_MOBILE_20261215.md), dan [docs/engineering/pecutai/PROJECT_CONTEXT.md](docs/engineering/pecutai/PROJECT_CONTEXT.md)** sebelum mengubah area yang bersinggungan dengan Baseline 1–4.
- **Jangan menyentuh, mengembalikan (revert), me-refactor ulang, atau melemahkan** perbaikan dan invariant yang sudah selesai dan dinilai pada Baseline 1 (`8.9 / 10`), Baseline 2 (`9.2 / 10`, ekstensi `/admin/seller/$id` `9.3 / 10`), Baseline 3 (`9.4 / 10`), maupun Baseline 4 (`9.5 / 10`) kecuali diminta secara eksplisit oleh pemilik.
- Jika tugas baru memang harus berinteraksi dengan salah satu file/RPC baseline atas izin pemilik, wajib gunakan `ebrystore-orchestrator` + skill spesialis domain terkait, pertahankan seluruh kontrak & keamanan baseline, dan jalankan regression gate (`src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts`, `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts`, `src/lib/__tests__/admin-redesign-cockpit.test.ts`, `src/lib/__tests__/admin-seller-detail-redesign.test.ts`, `src/lib/__tests__/perf-hardening-35-points.test.ts`, `src/lib/__tests__/server-cache.test.ts`, serta `mobile-app` `pnpm -r typecheck && pnpm -r test` + `expo export --platform web`).

### Production safety

Tanpa persetujuan eksplisit, jangan menghapus/mengubah data production, menjalankan migrasi production, deploy, mengubah DNS/firewall/IAM/permission production, merotasi credential, commit/push, atau menjalankan stress test production.

Gunakan local/staging dan data sintetis. Sebelum operasi berisiko, jelaskan dampak, backup, rollback, dan kebutuhan persetujuan. Jika rilis/deploy disetujui, ikuti urutan wajib pada bagian `## Deploy` di atas.

### Quality gates

- Validasi input pada server boundary.
- Authorization pada server dan database sesuai arsitektur.
- Operasi transaksi menjaga konsistensi dan menangani duplikasi/concurrency.
- Error handling tidak mengembalikan sukses palsu atau membocorkan detail internal.
- Test menguji acceptance criteria dan skenario gagal yang relevan.
- Status VERIFIED hanya dengan bukti.

### Skill routing

- `ebrystore-orchestrator`: koordinasi lintas disiplin.
- `ebrystore-product-requirements`: kebutuhan produk, user journey, business rules, acceptance criteria.
- `ebrystore-codebase-discovery`: memahami repository.
- `ebrystore-system-design`: requirements dan arsitektur.
- `ebrystore-frontend-engineering`: UI, routing, SSR, state, accessibility.
- `ebrystore-backend-api`: server logic, API, authorization.
- `ebrystore-database-engineering`: schema, SQL, RLS, migration.
- `ebrystore-security-engineering`: threat assessment dan remediation.
- `ebrystore-commerce-payment`: cart, checkout, order, payment, webhook, fulfillment.
- `ebrystore-qa-engineering`: testing, regression, release evidence.
- `ebrystore-debugging-refactoring`: root cause dan refactoring.
- `ebrystore-performance-reliability`: metrik dan reliability.
- `ebrystore-devops-release`: build, CI/CD, deployment plan, observability.

Jangan memanggil semua skill untuk setiap tugas. Orchestrator menentukan kombinasi skill sesuai risiko.
