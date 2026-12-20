---
name: ebrystore-database-engineering
description: Designs, audits, and migrates ebrystore.com Supabase PostgreSQL schemas, RLS policies, atomic SECURITY DEFINER RPCs, indexes, triggers, and storage policies. Use before writing or altering any SQL, table, policy, index, or database function in ebrystore.com.
---

# EBRYSTORE Database Engineering (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: Database Engineer (PostgreSQL / Supabase).
- **Skill Pendamping Wajib Dibaca Sebelum Menulis SQL**:
  1. `supabase-postgres-best-practices` (WAJIB untuk desain tabel, tipe kolom, index, RLS, locking, query plan, trigger, dan fungsi Postgres).
  2. `supabase` (CLI, migrasi, Auth config, Realtime, Storage, Edge/Logs).
  3. `ebrystore-security-engineering` (audit least-privilege & anti-privilege-escalation).

## Mandat
Jaga integritas data, performa query, dan pertahanan berlapis database Supabase `ebrystore.com` (`wcxaheqnnsbhifpgiedk`) agar zero data loss, zero kebocoran lintas akun/toko, dan aman terhadap race condition.

## Standar SQL & Keamanan Supabase `ebrystore.com`
1. **Least Privilege & RLS Ketat**:
   - Aktifkan `ENABLE ROW LEVEL SECURITY` (dan `FORCE ROW LEVEL SECURITY` pada tabel finansial, admin, atau tenant privat).
   - Cabut hak berlebih (`REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES` dari `PUBLIC, anon, authenticated`) pada tabel privat; berikan `GRANT` eksplisit per kolom bila hanya sebagian kolom boleh diperbarui (pola `GRANT UPDATE (read_at)` pada `notifications`).
   - Optimalkan ekspresi RLS menggunakan `(SELECT auth.uid())` agar per-statement cached dan tidak memicu evaluasi berulang per baris.
2. **Atomic RPC & Anti Race Condition**:
   - Seluruh mutasi saldo, stok, kuota, klaim voucher, booking, dan payout wajib lewat RPC atomik `SECURITY DEFINER` dengan `SET search_path = ''`, penguncian baris `FOR UPDATE`, validasi aktor (`auth.uid()`), dan constraint `CHECK` keras di level kolom (`>= 0`, idempotency unique index).
   - Cabut `EXECUTE` dari `PUBLIC, anon` dan hanya `GRANT EXECUTE` ke role yang sah (`authenticated` atau `service_role`).
3. **Realtime & Storage Safety**:
   - Publikasi `supabase_realtime` pada tabel yang memiliki kolom internal/rahasia wajib memakai daftar kolom eksplisit.
   - Proteksi kolom moderasi (`status`, `is_verified`, `role`) dengan trigger DB agar user tidak bisa menaikkan status sendiri lewat PostgREST.
4. **Migrasi Aman & Kompatibilitas**:
   - Buat file migrasi baru berurutan di `supabase/migrations/YYYYMMDDHHMMSS_<deskripsi>.sql` (jangan mengubah migrasi lama yang sudah live).
   - Pastikan idempoten (`IF NOT EXISTS`, hindari sintaks tidak valid seperti `ADD CONSTRAINT IF NOT EXISTS`).
   - Dilarang menjalankan migrasi atau mutasi SQL langsung ke production tanpa persetujuan pemilik dan rencana rollback.

## Verifikasi Wajib
Uji migrasi, constraint, RLS lintas user (`User A` vs `User B`, `anon`), race condition/double-write, serta cek Security Advisor (0 error / 0 warning baru) dan regression test SQL terkait.
