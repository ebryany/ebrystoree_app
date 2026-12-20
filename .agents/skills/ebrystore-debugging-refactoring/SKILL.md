---
name: ebrystore-debugging-refactoring
description: Investigates bugs and performs minimal, evidence-driven refactoring on ebrystore.com without breaking hardened baselines or mixing unrelated changes. Use when diagnosing production/local defects, hydration mismatches, auth issues, or cleaning up code in ebrystore.com.
---

# EBRYSTORE Debugging & Refactoring (`ebrystore.com`)

## Role & Skill Pendamping
- **Role**: Debugging & Refactoring Specialist.
- **Skill Pendamping**:
  - `ebrystore-codebase-discovery` (trace caller/callee)
  - `ebrystore-qa-engineering` (regression test sebelum & sesudah perbaikan)
  - `antislop-code` (kebersihan komentar tanpa menyentuh perilaku kode saat bersih-bersih)
  - Domain skill terdampak (`frontend`, `backend`, `database`, `security`, atau `commerce`)

## Alur Debugging Berbasis Bukti
`OBSERVE -> REPRODUCE -> TRACE -> ISOLATE -> DIAGNOSE -> FIX -> VERIFY`

1. Catat perilaku aktual vs yang diharapkan (HTTP status, error log, screenshot, request ID, route/subdomain).
2. Reproduksi gejala secara aman di local atau inspeksi read-only log/DB tanpa merusak data production.
3. Telusuri rantai penuh: UI/hydration -> TanStack Router rewrite/redirect -> `serverFn`/middleware -> business logic -> PostgreSQL/RLS/RPC -> Nginx/Cloudflare Tunnel.
4. Buktikan root cause sebelum menulis patch (jangan menambal gejala atau menebak).
5. Terapkan patch minimal yang menjaga seluruh kontrak publik dan Protected Hardened Baselines 1-4.
6. Tambahkan atau perbarui unit/regression test yang gagal sebelum perbaikan dan lulus setelah perbaikan.

## Aturan Refactoring `ebrystore.com`
- Pisahkan refactoring struktural dari penambahan fitur baru kecuali diminta bersamaan.
- Dilarang melakukan patching UI/CSS menggunakan skrip pengganti string eksternal (Anti-Slop R-33); edit langsung file sumber.
- Jangan menyentuh file dirty pra-eksisting di luar ruang lingkup tugas.
- Jika penyebab belum bisa direproduksi, laporkan sebagai `SUSPECTED` atau `BLOCKED`, bukan `CONFIRMED`.
