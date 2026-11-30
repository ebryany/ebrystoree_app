# EBRYSTORE: Handoff Antigravity untuk OpenCode

Konteks default untuk proyek ini. `AGENTS.md` tetap menjadi aturan proyek dan panduan rilis. Changelog dan arsip Antigravity adalah catatan, bukan bukti status terkini atau persetujuan untuk bertindak.

## Alur kerja

1. Mulai dengan `ebrystore-orchestrator`. Cek `git status` dan `git worktree list` sebelum mengubah file. Jika worktree sesi berbeda dari checkout utama, periksa keduanya saat mencari pekerjaan yang belum selesai; jangan memindahkan atau menimpa perubahan lokal.
2. Baca `CHANGELOG.md`, `docs/README.md`, dan dokumen sesuai cakupan. Gunakan `docs/system-design/` untuk arsitektur, `docs/qa/` untuk QA, dan `docs/09-deployment/deployment-plan.md` untuk gerbang rilis dan rollback. Baca dokumen domain yang relevan sebelum implementasi; bedakan aturan aktif, rencana, dan arsip audit.
3. Tetapkan cakupan dan kriteria lulus. Pilih skill spesialis sesuai `AGENTS.md`, kerjakan perubahan kecil yang teruji per tahap, dan gunakan review independen untuk perubahan besar atau lintas domain. Untuk UI, ikuti `DESIGN.md`, konfirmasi mode anti-slop sebelum mulai, dan gunakan `modern-web-guidance` untuk bagian web sesuai `AGENTS.md`.
4. Verifikasi di lokal atau staging dengan data sintetis. Laporkan `PASS`, `FAIL`, `NOT RUN`, atau `BLOCKED` dengan bukti; jangan memakai hasil lama sebagai hasil tes baru. Catat perubahan dan hasil yang benar-benar dijalankan di `CHANGELOG.md` sebelum commit dan push.
5. Pisahkan persetujuan implementasi dari operasi rilis. Commit, push, migrasi produksi, dan deploy memerlukan persetujuan eksplisit sesuai `AGENTS.md`. Rilis web: build Nitro `node-server`, commit, push ke `main` tanpa force push, lalu deploy artefak dari commit yang sama. Siapkan rollback, cek kompatibilitas migrasi, dan verifikasi fitur yang berubah setelah deploy, bukan hanya HTTP 200.

## Snapshot handoff, 28 November 2026

| Area | Status saat diperiksa | Bukti dan batas |
|---|---|---|
| Web produksi | GitHub `main` di `e40c2d7`; VPS aktif di `ebrystore-20261127-05` | `git ls-remote`, target symlink `.output`, layanan `ebrystore` dan `ebrystore-worker2` aktif; origin dan situs publik merespons HTTP 200. Tidak membuktikan semua fitur berfungsi. |
| Threads Realtime | Patch diperbaiki di checkout utama dan belum di-commit; rilis `ebrystore-20261128-01` tidak aktif saat diperiksa | `CHANGELOG.md` checkout utama memuat perubahan dan bukti terbaru. `supabase/.temp/cli-latest` bukan bagian dari patch. |
| Supabase | Management API produksi bisa dibaca lewat login CLI yang sudah ada | Gunakan `supabase db query --remote=<project-ref> --read-only` (terverifikasi di CLI 3.4.0), bukan koneksi PostgreSQL langsung yang meminta password. `20261128003000` dan `20261128010000` tidak tercatat; tabel suara mentah sudah dipublikasikan dan sinyal pengganti belum ada. Histori tidak sepenuhnya mencerminkan skema aktif; jangan pakai `db push` massal. |
| Android native | Repo terpisah `ebrystore-android`, Kotlin/Compose tanpa WebView; pekerjaan dijeda sesuai catatan pemilik | `CHANGELOG.md` Android mencatat chat native, push interaktif, 39 tes lulus, dan APK berhasil dibangun. Hasil historis, bukan pemeriksaan baru. Worker Firebase punya prosedur terpisah di `docs/engineering/firebase-push-setup.md`. |

Sebelum rilis Threads Realtime, uji dengan dua akun sintetis di lokal atau staging: kirim balasan ke utas yang sudah berisi lebih dari 12 balasan, ubah suara polling, hapus balasan dan utas, dan ulangi saat salah satu klien offline lalu tersambung lagi. Periksa linimasa, detail, profil, tab Tersimpan, penghitung interaksi, dan regresi chat. Fixture SQL dan mock socket bukan pengganti tes ini.

## Rujukan historis

- Arsip Android dan laporan audit Antigravity ada di `~/.gemini/antigravity/brain/945950c2-8424-4d21-a95c-7e59bfaaa35f/`, jika tersedia. Baca artefak Markdown terkait tugas; jangan impor log mentah, sesi login, atau kredensial.
- Jalur Supabase Management API pernah dipakai untuk migrasi yang disetujui, sebagaimana tercatat di `docs/remediation/2026-10-02-evidence-pembayaran-manual-escrow.md`. Itu bukan bukti bahwa migrasi Threads sudah diterapkan, bukan izin pakai ulang kredensial, dan bukan perubahan konfigurasi MCP.
