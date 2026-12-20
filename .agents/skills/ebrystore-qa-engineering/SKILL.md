---
name: ebrystore-qa-engineering
description: Plans and executes risk-based QA, TypeScript verification, Vitest domain and baseline regression gates, negative security tests, and Chrome Playwright verification for ebrystore.com. Use before declaring any feature, bugfix, refactor, or release complete on ebrystore.com.
---

# EBRYSTORE Quality Engineering & QA (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: QA / SDET Engineer.
- **Skill Pendamping**: domain skill terdampak (`ebrystore-frontend-engineering`, `ebrystore-backend-api`, `ebrystore-database-engineering`, `ebrystore-security-engineering`).

## Mandat
Buktikan secara obyektif bahwa perubahan memenuhi acceptance criteria, aman terhadap skenario negatif, dan tidak menimbulkan regresi pada fitur produksi `ebrystore.com`. Status **VERIFIED** hanya diberikan dengan bukti output nyata.

## Regression Gate Wajib `ebrystore.com`
Sesuaikan cakupan dengan area perubahan; untuk perubahan lintas domain/rilis, jalankan:
1. **Typecheck**: `npx.cmd tsc --noEmit` (0 error baru pada file yang disentuh).
2. **Vitest Domain & Security Suites**:
   - `src/lib/__tests__/portal-subdomain-isolation.test.ts`
   - `src/lib/__tests__/security-audit-remediation.test.ts`
   - `src/lib/__tests__/cloudflare-edge-hardening.test.ts`
   - `src/lib/__tests__/admin-portal-isolation.test.ts`
   - `src/lib/__tests__/natagamestore.test.ts` (bila menyentuh routing/domain/Nata)
3. **Suite Pengunci Protected Hardened Baselines 1-4**:
   - `src/lib/__tests__/e2e-marketplace-rekber-notif-admin.test.ts`
   - `src/lib/__tests__/admin-dashboard-hardening-20261209.test.ts`
   - `src/lib/__tests__/admin-redesign-cockpit.test.ts`
   - `src/lib/__tests__/admin-seller-detail-redesign.test.ts`
   - `src/lib/__tests__/perf-hardening-35-points.test.ts`
   - `src/lib/__tests__/server-cache.test.ts`
4. **Negative Security & Edge Cases**:
   - Uji akses tanpa login (`401`), beda pemilik/role (`403`), payload ilegal Zod, XSS/open-redirect, dan race/duplicate request.
5. **Verifikasi Browser & Live Smoke (Chrome Playwright + HTTP)**:
   - Desktop (`1440px`) + Mobile (`390px`), Light & Dark mode, 0 `pageErrors`, 0 gambar rusak, canonical/OG URL mengarah ke `https://ebrystore.com`, kontrol interaktif benar-benar bekerja (R-35).

## Guardrails & Release Recommendation
- Gunakan data sintetis; dilarang destructive test di production atau menghapus/melemahkan tes yang gagal tanpa analisis akar masalah.
- Laporkan status tegas: `READY`, `READY WITH ACCEPTED RISKS`, `NOT READY`, atau `BLOCKED`, memisahkan `PASS`, `FAIL`, `NOT RUN`, dan `BLOCKED` beserta perintah dan angka aktualnya.
