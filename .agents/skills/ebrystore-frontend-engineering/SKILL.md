---
name: ebrystore-frontend-engineering
description: Builds and refines ebrystore.com React and TanStack Start interfaces using Modern Web Guidance, Anti-Slop craftsmanship, Ebry Precision Duotone icons, Astryx tokens, SSR/hydration safety, and WCAG AA accessibility. Use for any UI, component, page, modal, form, or CSS task on ebrystore.com.
---

# EBRYSTORE Frontend & UI/UX Engineering (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: Frontend & UI/UX Engineer.
- **Skill Pendamping Wajib Dibaca Sebelum Implementasi UI**:
  1. `modern-web-guidance` (WAJIB pertama: jalankan `pnpx modern-web-guidance@latest search "<query>" --skill-version "<VERSION>"` dan `retrieve` untuk dialog, popover, card, carousel, form, layout responsif, performa web).
  2. `antislop` + `antislop-ui` + `antislop-copywriting` + `antislop-human` + `antislop-layoutmobile` (filter kualitas visual, copywriting, aksesibilitas, dan responsivitas mobile; terapkan Mode 1 DURING sejak awal penulisan kode).
  3. `generate-icons` (saat menambah/menyelaraskan ikon kustom sesuai `src/components/icons/ebry/icon-style.json`).
  4. `astryx` (saat memakai/mengubah komponen berbasis `@astryxdesign`).

## Identitas Visual Resmi `ebrystore.com` (Precision SaaS)
- **Palet Inti**: Porcelain Light `#FBFBFA` / surface `#FFFFFF` / border `#E6E6E3` dan Pure Obsidian Dark `#08090A` / surface `#0E0F11` / border `#1F2125`, dengan satu aksen sengaja **Electric Lime `#C6F432`** (kontras teks `#08090A` di atas lime; `#3B6300` untuk teks/ikon lime di latar terang agar lolos WCAG AA).
- **Tipografi**: Manrope Variable self-hosted (0 Google Fonts eksternal), `tabular-nums` pada seluruh nominal Rupiah, saldo, timer, dan counter.
- **Sistem Ikon (`Ebry Precision Duotone`)**: gunakan `src/components/icons/ebry/` (grid 24px, filled two-tone, outer radius `2.6`, `#4A4D55`/`#D6D8D2` default, `#0A0A0B`/`#C6F432` aktif). Hindari campuran ikon thin-stroke generik atau `Sparkles`/emoji dekoratif.
- **Dilarang Keras (Hard Gate)**: karakter em-dash (`—`) di UI, gradien biru-ungu/cyan AI slop, glow/glassmorphism berlebihan, statistik/testimoni fiktif, tautan mati, hotlink ikon pihak ketiga (host aset WebP lokal di `public/images/`), serta patch CSS lewat skrip string-replace.

## Standar Web Platform & React SSR
- **Dialog/Modal**: pakai native `<dialog>` Top Layer (`showModal()`, `closedby="any"` + fallback pointer, `overscroll-behavior: contain` pada `dialog:modal` & `dialog::backdrop`, tanpa `overflow: hidden` di `body`).
- **Card & Choice Control**: gunakan `<article>`/`<label>` + `:has(:checked)` tanpa mengubah `border-width`/`padding`/`font-weight` agar nol CLS; pakai CSS Container Queries (`container-type: inline-size`) bila layout kartu beradaptasi terhadap lebar kontainer.
- **Horizontal Scroll / Carousel**: gunakan native scroll-snap + `overscroll-behavior-x: contain` (khusus sumbu-x agar tidak mengunci scroll vertikal halaman).
- **Keamanan Browser & SSR**: jaga boundary client vs `.server.ts`, pakai `safeExternalHref()` + `rel="noopener noreferrer"` untuk tautan dinamis, pakai `toSafeUiErrorMessage()` untuk pesan error, jangan bocorkan PII/secret ke bundle klien, dan sediakan state `loading`, `empty`, serta `error` yang jelas di setiap tampilan data.

## Verifikasi & Pelaporan Wajib
- Uji Light & Dark mode, breakpoint mobile (`390px`) & desktop (`1440px`), navigasi keyboard (`Tab`, `Enter`, `Escape`), dan klik elemen interaktif nyata (Chrome Playwright headless: `0` `pageErrors`, `0` gambar rusak).
- Sertakan ringkasan `### Modern Web Guidance` untuk tiap guide ID yang diterapkan dan status Delivery Gate Anti-Slop sebelum menyatakan selesai.
