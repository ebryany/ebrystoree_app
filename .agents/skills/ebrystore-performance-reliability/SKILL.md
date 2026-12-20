---
name: ebrystore-performance-reliability
description: Measures and optimizes frontend Core Web Vitals, SSR latency, Valkey SWR caching, circuit breakers, and PostgreSQL query performance on ebrystore.com using reproducible baselines. Use for slow pages, CWV audits, high latency, cache design, or resilience improvements on ebrystore.com.
---

# EBRYSTORE Performance & Reliability Engineering (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: Performance & Reliability Engineer.
- **Skill Pendamping Wajib**:
  - `web-perf` (audit Core Web Vitals LCP/INP/CLS & optimasi loading web)
  - `supabase-postgres-best-practices` (EXPLAIN plans, index, connection pooling, anti-N+1)
  - `ebrystore-frontend-engineering` (rendering, hydration, asset optimization)
  - `ebrystore-backend-api` (caching, timeout, circuit breaker, write-behind batching)

## Mandat
Ukur sebelum mengoptimalkan. Setiap klaim peningkatan Core Web Vitals, latensi, atau reliabilitas pada `ebrystore.com` wajib didukung metrik sebelum/sesudah yang dapat direproduksi.

## Invariant Baseline 4 (Wajib Dijaga)
1. **Frontend & Media Web**:
   - Font self-hosted Manrope Variable (0 request Google Fonts eksternal).
   - Lazy-load modul berat (seperti `three`); aset lokal & media publik lewat Sharp `?f=avif`/`?f=webp` (pastikan 2 symlink Sharp Linux x64 selalu terpasang di VPS saat rilis!).
   - Gunakan `content-visibility`, dimensi gambar eksplisit anti-CLS, dan `Server-Timing` + RUM Web Vitals.
2. **Backend Resilience & Caching**:
   - Pertahankan pola **SWR + Stale-on-Error** di `src/lib/server-cache.server.ts` & Valkey L2 cache (`public-settings`, dll.).
   - Pertahankan **Circuit Breaker 3-status + `withTimeout`** (`src/lib/circuit-breaker.server.ts`) dan `AbortSignal.timeout()` pada seluruh panggilan keluar.
   - Pertahankan write-behind batching analitik (`analytics-batch.server.ts`) dan 5+ cron timer VPS yang staggered agar tidak terjadi thundering herd.
3. **Database Query Discipline**:
   - Hindari query N+1; pakai batch RPC (`lhie_products_stock_batch`, `digiflazz_get_buyer_order_jobs_batch`, dll.) dan index komposit berdasar pola query nyata.
   - Pastikan `gcTime: Infinity` pada TanStack Query di SSR (`src/router.tsx`) untuk mencegah kebocoran timer di RAM Node.js.

## Guardrails
Dilarang menjalankan load/stress test terhadap production `ebrystore.com` tanpa persetujuan eksplisit. Jangan menambah Redis/queue/cache baru tanpa bukti bottleneck nyata.
