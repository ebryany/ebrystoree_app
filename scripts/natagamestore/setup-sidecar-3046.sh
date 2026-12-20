#!/usr/bin/env bash
# =============================================================================
# Setup Sidecar ShopeePay QRIS Mutasi Khusus NataGamestore (Port 127.0.0.1:3046)
# Terisolasi penuh dari sidecar Ebrystore (Port 127.0.0.1:3045, user spq-sidecar).
# Jalankan sebagai root/sudo di VPS 43.156.83.235 setelah disetujui pemilik.
# =============================================================================
set -euo pipefail

NATA_USER="spq-nata"
NATA_DIR="/srv/spq-nata"
SOURCE_DIR="/srv/spq-sidecar"
PORT="3046"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Jalankan skrip ini dengan sudo." >&2
  exit 1
fi

if [[ ! -f "${SOURCE_DIR}/server.js" ]]; then
  echo "Source sidecar ${SOURCE_DIR}/server.js tidak ditemukan." >&2
  exit 1
fi

# 1. Buat akun sistem terisolasi spq-nata
if ! id -u "${NATA_USER}" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin "${NATA_USER}"
fi

# 2. Salin kode runtime sidecar (TANPA menyalin .env / token Ebrystore!)
mkdir -p "${NATA_DIR}"
cp -a "${SOURCE_DIR}/package.json" "${NATA_DIR}/"
cp -a "${SOURCE_DIR}/server.js" "${NATA_DIR}/"
if [[ -f "${SOURCE_DIR}/bind-loopback.cjs" ]]; then
  cp -a "${SOURCE_DIR}/bind-loopback.cjs" "${NATA_DIR}/"
fi
if [[ -d "${SOURCE_DIR}/node_modules" ]]; then
  cp -a "${SOURCE_DIR}/node_modules" "${NATA_DIR}/"
fi

# 3. Buat .env baru khusus akun Shopee Partner teman dengan API_KEY acak tersendiri
if [[ ! -f "${NATA_DIR}/.env" ]]; then
  NEW_API_KEY="nata_spq_$(openssl rand -hex 24)"
  cat > "${NATA_DIR}/.env" <<EOF
PORT=${PORT}
HOST=127.0.0.1
API_KEY=${NEW_API_KEY}
SHOPEE_TOKEN=
EOF
  chmod 600 "${NATA_DIR}/.env"
  echo "================================================================"
  echo "API Key Sidecar NataGamestore baru telah dibuat di ${NATA_DIR}/.env"
  echo "Tempel API Key berikut ke Admin NataGamestore -> Menu QRIS Khusus:"
  echo "  ${NEW_API_KEY}"
  echo "================================================================"
else
  echo "${NATA_DIR}/.env sudah ada — tidak ditimpa."
fi

chown -R "${NATA_USER}:${NATA_USER}" "${NATA_DIR}"
chmod 750 "${NATA_DIR}"

# 4. Pasang unit systemd terisolasi dengan MemoryMax=128M
cat > /etc/systemd/system/natagamestore-shopeepay-sidecar.service <<EOF
[Unit]
Description=NataGamestore ShopeePay QRIS Mutasi Sidecar (Loopback 127.0.0.1:${PORT})
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${NATA_USER}
Group=${NATA_USER}
WorkingDirectory=${NATA_DIR}
EnvironmentFile=${NATA_DIR}/.env
Environment=NODE_ENV=production
Environment=NODE_OPTIONS=--require=${NATA_DIR}/bind-loopback.cjs
ExecStart=/usr/bin/node ${NATA_DIR}/server.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
InaccessiblePaths=/srv/ebrystore /srv/spq-sidecar /etc/letsencrypt /root
ReadWritePaths=${NATA_DIR}
MemoryMax=128M
CPUQuota=35%
TasksMax=48

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now natagamestore-shopeepay-sidecar.service
sleep 2
systemctl status --no-pager natagamestore-shopeepay-sidecar.service
echo "Cek listening socket:"
ss -tlnp | grep ":${PORT}" || true
