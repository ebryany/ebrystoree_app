#!/usr/bin/env bash
# =============================================================================
# Pasang Systemd Timer Rekonsiliasi Otomatis NataGamestore (staggered :37)
# Mengecek mutasi QRIS port 3046 & status Digiflazz meski pembeli menutup browser.
# =============================================================================
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Jalankan skrip ini dengan sudo." >&2
  exit 1
fi

cat > /etc/systemd/system/natagamestore-reconcile.service <<'EOF'
[Unit]
Description=NataGamestore QRIS & Digiflazz Reconcile Tick
After=network-online.target

[Service]
Type=oneshot
EnvironmentFile=/srv/ebrystore/app/.env
ExecStart=/bin/bash -lc 'curl -fsS -X POST -H "x-cron-token: ${JOBS_CRON_TOKEN}" http://127.0.0.1:3000/api/public/jobs/nata-reconcile'
EOF

cat > /etc/systemd/system/natagamestore-reconcile.timer <<'EOF'
[Unit]
Description=Run NataGamestore Reconcile every minute at :37

[Timer]
OnCalendar=*-*-* *:*:37
RandomizedDelaySec=2
Persistent=false

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now natagamestore-reconcile.timer
systemctl list-timers --all | grep -i nata || true
