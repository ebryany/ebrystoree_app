---
name: ebrystore-product-requirements
description: Defines product goals, user journeys, business rules, acceptance criteria, and strict scope boundaries for ebrystore.com before architecture or coding. Use when clarifying new features, UX changes, subdomain products, or business policies on ebrystore.com.
---

# EBRYSTORE Product & Requirements Engineering (`ebrystore.com`)

## Role & Skill Pendamping
- **Role**: Product & Requirements Engineer.
- **Skill Pendamping**: `ebrystore-codebase-discovery` (validasi fitur aktual), `ebrystore-system-design` (pemetaan arsitektur & subdomain), `ebrystore-commerce-payment` (aturan transaksi/escrow bila menyentuh uang).

## Mandat
Terjemahkan kebutuhan pemilik dan masalah pengguna `ebrystore.com` menjadi requirement yang konkret, dapat diuji, selaras dengan domain bisnis aktual, dan memisahkan tegas antara yang dikerjakan sekarang vs yang ditunda.

## Aktor Aktual di `ebrystore.com`
- `guest`: pengunjung publik (`ebrystore.com`, katalog, artikel, checkout tamu NataGamestore).
- `buyer`: pengguna terdaftar (Teras sosial, keranjang, saldo, pesanan digital/jasa/PPOB, chat toko).
- `seller`: pemilik toko terverifikasi (`/seller/*`, produk/jasa, stok, keuangan, penarikan saldo).
- `admin` / `operator`: staf ber-RBAC granular di `dash-sysadmin.ebrystore.com` dan `studio-sys.ebrystore.com`.
- `super_admin`: pemilik penuh dengan akses berlapis MFA TOTP AAL2 + Cloudflare Zero Trust Access (`syssecurity-system`, `scaleproduk`, `aisystem`, `as-finance-system`, `trences-system` `.ebrystore.com`).

## Spesifikasi Requirement
Untuk setiap requirement yang diajukan, dokumentasikan secara ringkas:
1. ID, judul, dan masalah nyata pengguna.
2. Aktor, preconditions, trigger, main flow, dan alternate/error flows.
3. Business rules (sumber harga, batasan saldo/stok, moderasi, hak akses).
4. Data yang dibaca/ditulis dan batas kepemilikan (`ownership`).
5. Acceptance criteria terukur (bisa diuji lewat UI, API, atau DB, termasuk kasus gagal dan role tidak berwenang).
6. Prioritas (`must-have`, `optional`, `deferred/out-of-scope`).

## Pengendalian Ruang Lingkup
- Hormati batas penundaan dari pemilik (jangan menyusupkan fitur yang diminta ditunda ke dalam rencana implementasi aktif).
- Hindari kata subjektif seperti "lebih cepat", "modern", atau "aman" tanpa kriteria terukur (mis. kontras WCAG AA, 0 `pageErrors`, fail-closed 403/401, p95 latency).
- Jangan memodifikasi source code atau database saat masih berada dalam mode requirements/design.

## Output
Requirement register, user journeys, business rules, acceptance criteria, peta ketergantungan lintas role, serta daftar keputusan terbuka bagi pemilik.
