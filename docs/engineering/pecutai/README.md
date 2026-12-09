# EBRYSTORE Engineering Knowledge Base

Dokumentasi harus memiliki sumber dan status verifikasi.
- `PROJECT_CONTEXT.md`: register konteks & status verifikasi sistem aktual.
- `HARDENED_BASELINE_20261207.md`: daftar kontrak terproteksi E2E (Marketplace, Rekber, Notifikasi Multi-User, Dashboard Admin) yang sudah live dan wajib dijaga dari regresi.
- `qa/E2E_ASSESSMENT_20261207.md`: penilaian kualitas dan kesiapan perubahan E2E (`8.9 / 10`) beserta bukti verifikasi dan rekomendasi lanjutan.
- `HARDENED_BASELINE_ADMIN_20261210.md`: daftar kontrak terproteksi Hardening Menyeluruh Dashboard Admin (Batch A-D, SQL RPC/RLS admin, redesain anti-slop `/admin/pengerjaan`, 73 file `src/` + 1 migrasi SQL) yang sudah dinilai dan dikunci dari perubahan tidak sengaja.
- `qa/ADMIN_HARDENING_ASSESSMENT_20261210.md`: penilaian kualitas dan kesiapan Hardening Dashboard Admin (`8.9 / 10` lokal; proyeksi `9.2 / 10` pasca-rilis produksi) beserta bukti verifikasi.
- `architecture/AS_IS.md`: peta sistem aktual.
- `architecture/TO_BE.md`: rancangan usulan.
- `security/THREAT_MODEL.md`: aset, aktor, trust boundaries, threats.
- `qa/TEST_STRATEGY.md`: strategi pengujian.
- `adr/ADR-TEMPLATE.md`: keputusan arsitektur.
- `templates/`: laporan perubahan dan defect.

Jangan menyimpan secret atau data pribadi.
