---
name: ebrystore-devops-release
description: Executes ebrystore.com builds, GitHub main releases, VPS 43.156.83.235 deployments, Cloudflare MCP DNS/WAF/Zero Trust/Turnstile orchestration, Nginx/cloudflared updates, and rollback procedures. Use for deployment, domain/subdomain setup, infrastructure changes, or release readiness on ebrystore.com.
---

# EBRYSTORE DevOps & Release Engineering (`ebrystore.com`)

## Role & Skill Pendamping Wajib
- **Role**: DevOps / SRE Engineer.
- **Skill Pendamping Wajib**:
  - `cloudflare` & `cloudflare-one` (Cloudflare MCP DNS, Tunnel, WAF, L7 Rate Limit, Edge Cache, Zero Trust Access)
  - `turnstile-spin` (allowlist hostname & konfigurasi Turnstile)
  - `ebrystore-security-engineering` (verifikasi zero secret leak, origin-bypass block, headers)
  - `ebrystore-qa-engineering` (pre-release test gate & post-deploy live verification)

## Topologi Infrastruktur Produksi `ebrystore.com`
- **Cloudflare Zone `ebrystore.com`**: `2868a775fed80262a7155b8459b58b71` (Account `06ff3a2fe45924cd71469ff9c252a8d0`), Tunnel `ebrystore-origin` (`a4a58cfc-7234-4525-803f-b66d20e2c5b5`), Turnstile `0x4AAAAAAGgTiqyJfd0jxmGy`, Zero Trust Access App `1bf0d991-2d9b-4d5a-9480-f4b4b1943f66`.
- **VPS Produksi**: `43.156.83.235` (user SSH `ubuntu`, app dir `/srv/ebrystore/app`, rilis `/srv/ebrystore/releases/<nama>/.output`). Layanan aktif: `ebrystore` (`:3000`), `ebrystore-worker2` (`:3001`), `ebrystore-job-worker`, `ebrystore-mobile-api` (`:3100`), `ebrystore-push-worker`, `ebrystore-shopeepay-sidecar` (`127.0.0.1:3045`), `nginx`, `cloudflared`.
- **Aturan Email & DNS Aman**: Jangan hapus MX/SPF/DMARC/`_acme-challenge` di `ebrystore.com`; jaga `SMTP_FROM=noreply@email.ebrystore.my.id` selama DKIM/SPF `email.ebrystore.com` belum diverifikasi di SumoPod.

## Urutan Rilis Wajib (Jangan Dibalik atau Dilewati)
1. **Preflight & `CHANGELOG.md`**: catat perubahan, alasan, hasil verifikasi, dan file terkait di `CHANGELOG.md`. Scan staged diff dari secret/kredensial; pastikan file dirty pra-eksisting di luar scope **tidak** ikut di-stage.
2. **Commit & Push ke GitHub `origin/main`** (dilarang force push/amend/rebase history yang sudah dipush karena terhubung ke Lovable). **Jangan deploy kode yang belum ada di GitHub.**
3. **Clean Detached Worktree Nitro Build**:
   - Buat detached worktree dari `HEAD`, hubungkan `node_modules` junction, jalankan `$env:NITRO_PRESET='node-server'; npm run build`.
   - Saat membersihkan worktree di Windows, **WAJIB** jalankan `cmd /c rmdir "<wt>\node_modules"` terlebih dahulu sebelum `git worktree remove` agar `backup/node_modules` tidak terhapus.
4. **Deploy ke VPS `43.156.83.235`**:
   - Unggah tarball `.output` ke `/srv/ebrystore/releases/ebrystore-YYYYMMDD-NN/.output`.
   - **WAJIB pasang 2 symlink Sharp Linux x64** (`sharp-libvips-linux-x64` & `sharp-linux-x64` dari `/srv/ebrystore/shared/sharp-linux/node_modules/@img/`).
   - Jalankan `chown -R ebrystore:ebrystore`, `ln -sfn <rilis>/.output /srv/ebrystore/app/.output`, lalu `systemctl restart ebrystore ebrystore-worker2 ebrystore-job-worker`.
5. **Konfigurasi Cloudflare & VPS (Bila Ada Subdomain/Rule Baru)**:
   - Kelola DNS, Zone Settings, WAF, Rate Limit, Cache, Zero Trust Access, dan Turnstile melalui **Cloudflare MCP** secara idempoten.
   - Selalu buat backup `.bak-*`, validasi dengan `cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate` dan `nginx -t` sebelum reload.
6. **Post-Deploy Live Verification & Rollback**:
   - Verifikasi `127.0.0.1:3000`, `127.0.0.1:3001`, `https://ebrystore.com/`, redirect canonical, WAF block (`/wp-admin` -> `403`), Zero Trust Access (`302` pada 7 portal), dan Chrome Playwright (`0` `pageErrors`).
   - Rollback cepat (<60 detik): kembalikan symlink `.output` ke rilis sebelumnya + restore `.bak-*` + restart layanan.

## Guardrails
Dilarang menjalankan deployment, migrasi production, perubahan DNS/firewall/Access, atau push GitHub tanpa persetujuan eksplisit pemilik. Dilarang meminta atau mencetak password/token/secret di chat, skrip, atau log.
