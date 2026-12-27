---
description: Aturan permanen preferensi kerja pemilik proyek EBRYSTORE (fast-ship hemat token, tanpa test berulang pasca coding, tanpa akal-akalan drive virtual saat build, dan jaga kesamaan huruf drive D: pada detached worktree).
trigger: always_on
---

# Preferensi Kerja Pemilik (Fast-Ship & Hemat Token)

1. **Selesai coding -> langsung build, push GitHub `main`, dan deploy VPS**:
   - Jangan membuang waktu dan token dengan menjalankan suite test berulang, Playwright berulang, atau eksperimen pengecekan yang tidak menghasilkan perubahan sistem setelah coding selesai.
   - Jalankan test hanya bila diminta secara eksplisit oleh pemilik atau bila menyentuh area wajib baseline/migrasi berisiko tinggi (secara ringkas, 1 kali saja, tidak berulang-ulang).
2. **Build Nitro standar tanpa drive virtual**:
   - Dilarang keras memakai `subst` atau drive virtual apa pun untuk build.
   - Untuk detached worktree di Windows saat drive `C:` penuh, gunakan drive `D:` dengan huruf drive kapital yang **identik** pada `$repo` (`D:\project ebrystore\backup`) dan `$wt` (`D:\ebry-wt-YYYYMMDD-NN`) serta `$env:TEMP = 'D:\ebry-tmp-build'`, lalu verifikasi `CLIENT_HAS_SUPABASE_URL=True` dan `WOFF2_COUNT >= 12` sebelum `tar` dan upload ke VPS `43.156.83.235`.
3. **Sertakan bukti ringkas dan konkret**:
   - Selalu cantumkan commit hash `origin/main`, path rilis aktif VPS `/srv/ebrystore/releases/<nama>/.output`, nama bundle `/assets/index-*.js`, dan hasil cek `curl` live (`:3000`, `:3001`, domain publik) dalam laporan singkat.
4. **Pertahankan konten yang sudah ada**:
   - Jangan menghapus bagian/fitur halaman yang sudah berjalan baik saat melakukan peningkatan UI/UX atau motion.
