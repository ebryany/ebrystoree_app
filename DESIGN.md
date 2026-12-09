# DESIGN.md — Arah Desain UI Ebrystore (Admin & Marketplace)

Sumber: keputusan Owner terdokumentasi (AGENTS.md, Decision Register M-10, sesi
redesign 2026-10-02). File ini adalah direction untuk filter anti-slop — bukan
gaya baru yang diada-adakan. Setiap aturan punya alasan satu baris.

## Identitas

- **Kepribadian**: friendly, fast, simple, trustworthy — platform jual-beli produk
  digital yang terasa aman untuk seller dan pembeli.
- **Aksen**: ink-teal (satu aksen, dipakai hemat pada elemen aktif/fokus).
- **Elevasi**: low elevation — border tipis + `bg-card`; shadow hanya untuk elemen
  mengambang sesungguhnya (popover, dialog).
- **Mobile-first**: semua halaman wajib lolos 390px tanpa horizontal overflow.

## Dials (ENERGY / RHYTHM / MOTION)

| Konteks | ENERGY | RHYTHM | MOTION | Alasan |
|---|---|---|---|---|
| Halaman data (laporan, tabel admin) | 1 | 2 | 1 | Keterbacaan angka > dekorasi |
| Halaman publik/storefront | 2 | 2-3 | 2 | Perlu hidup tapi tetap cepat |
| Landing/marketing | 2-3 | 3 | 2-3 | Satu-satunya tempat ekspresi bebas |

## Palet

Maksimal 2-3 warna inti + 1 aksen, diambil dari token yang ada: `card`, `border`,
`muted`, `primary` (ink-teal), `chart-1..5` untuk data. Neutral (putih/hitam/abu)
tidak dihitung. **Tidak ada hue baru** tanpa kebutuhan semantik (danger, warning).

## Tipografi

Stack aktual di `src/styles.css`: **Sora** (`--font-display`), **Manrope** (`--font-sans`), dan **JetBrains Mono** (`--font-mono`). Angka data selalu `tabular-nums`. Uppercase tracking-wide hanya untuk label kecil (dt, KPI label), tidak untuk heading panjang.

## Motion (purpose test wajib)

- **Dipakai**:
  - **CSS Scroll-Driven Animations 1:1 (`animation-timeline: view()` & `scroll()` dengan timing `linear`)** pada landing page `/` untuk scroll progress hairline, reveal section, dan hairline draw di GPU compositor thread tanpa time-based easing yang melambat. Wajib dibungkus `@media (prefers-reduced-motion: no-preference)` dan `@supports ((animation-timeline: view()) and (animation-range: entry))`.
  - **Motion Primitives lokal (`src/components/home/motion-primitives.tsx`)**: `SlidingNumber` (SSR plain text) pada angka nyata hero & metrik, `BorderTrail` ink-teal hemat (maks 1 elemen fokus per viewport), `SpotlightCard` khusus perangkat pointer-hover, `TransitionPanel` (<= 200ms) untuk ganti tab, dan `ProgressiveBlurEdge`.
  - **Micro-interaction CSS (`transitions.dev` pattern)**: hover lift/border crisp (<= 180ms) dan tombol **Jeda / Putar** (WCAG 2.2.2) pada marquee atau latar bergerak.
- **Dilarang**: stagger template lambat ke semua elemen, parallax di halaman data, bounce, neon glow beranimasi, atau scroll hijacking yang memblokir scroll native.
- Semua animasi hormat `prefers-reduced-motion` dan tidak pernah menyisakan `opacity: 0` di SSR maupun browser lama.

## Tekstur & Background

- **Landing page (`/`)**: Pola **PatternCraft** (grid arsitektural CSS murni bermask radial) dan wash **FeralUI** (soft radial mesh warna resmi Ink-Teal + Ivory + Amber tipis, 0 KB JS) di Hero & CTA Seller.
- **Halaman data**: **tanpa** background animasi. Pola statis inline (SVG/CSS) hanya boleh di zona dekoratif yang ditunjuk dengan opasitas rendah, tidak menembus area angka.
- Dilarang: CDN eksternal (CSP self-only), gambar gradient berat, animasi JS untuk background, atau duplikasi library WebGL baru.

## Adopsi Library (purpose test per library)

| Library | Keputusan | Dipakai untuk |
|---|---|---|
| motion (terpasang, 13.5) | Aktif | `SlidingNumber`, `TransitionPanel`, `ScrollDepthFrame` scrubbed 1:1 |
| motion-primitives.com | Diport ke lokal | `src/components/home/motion-primitives.tsx` (0 dependency baru, 100% token Ebrystore) |
| transitions.dev | Diport ke CSS | `.ebry-transition-card`, `.ebry-cta-sheen`, transisi tab/disclosure compositor murni |
| patterncraft.store & feralui.dev | Diport ke CSS | `.ebry-patterncraft-grid` & `.ebry-feral-mesh` di `src/styles.css` (Light & Dark) |
| ui-layouts.com | Pola selektif | Pola marquee (`src/components/ui/marquee.tsx`) + sticky/depth scroll showcase |
| beautifului.dev | Khusus portal AI | Hanya relevan untuk `/as/ai/chat`, bukan landing page publik `/` |
| neat.firecms.co | Tidak diinstall | Redundan dengan `EbryWebglSurface` (Three.js existing) dan berat di mobile |
| uiverse.io | Ditolak | Rawan inkonsistensi visual, neon glow AI slop, dan aksesibilitas lemah |

Aturan porting: komponen dari library ditulis ulang memakai token + komponen UI
existing (Radix/shadcn), bukan ditempel mentah — supaya palet, radius, dan aksesibilitas
konsisten.

## Hard Gates (turunan anti-slop)

Em-dash 0 pada copy UI · tidak ada angka tanpa sumber (R-17) · semua kontrol berfungsi
(R-26) · tiga state UI (R-27) · keyboard + focus visible (R-32) · mobile 390px (R-03) ·
bukti klik-through sebelum deliver (R-35) · tanpa klaim/testimoni palsu (R-36).
