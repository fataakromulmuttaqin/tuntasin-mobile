#!/usr/bin/env bash
# Tuntasin Mobile (versi HP) — MODE HEADLESS (tanpa jendela browser / tanpa Termux:X11).
# Pemakaian:  bash start-bg.sh
# Bot berjalan diam-diam di background memakai profil Chromium yang sama dengan mode X11.
# Monitor & tombol Mulai/Hentikan: http://127.0.0.1:8787/control (dibuka dari browser HP biasa).
set -euo pipefail

DISTRO="debian"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PREFIX_DIR="${PREFIX:-/data/data/com.termux/files/usr}"
ROOTFS_NEW="${PREFIX_DIR}/var/lib/proot-distro/containers/${DISTRO}/rootfs"
ROOTFS_LEGACY="${PREFIX_DIR}/var/lib/proot-distro/installed-rootfs/${DISTRO}"
if [ -d "${ROOTFS_NEW}" ]; then ROOTFS="${ROOTFS_NEW}"; else ROOTFS="${ROOTFS_LEGACY}"; fi

if [ ! -f "${ROOTFS}/opt/tuntasin/ekstensi-tuntasin/manifest.json" ]; then
  echo "Belum terinstall. Jalankan dulu: bash install.sh" >&2
  exit 1
fi
if ! command -v proot-distro >/dev/null 2>&1; then
  echo "proot-distro tidak ditemukan. Jalankan install.sh dulu." >&2
  exit 1
fi

mkdir -p "${PREFIX_DIR}/tmp"

if pgrep -f "tuntasin-chromium" >/dev/null 2>&1; then
  echo "Chromium Tuntasin sudah berjalan (headful/headless). Hentikan dulu: bash stop.sh"
  # Tetap pastikan monitor server hidup.
  :
else
  if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock || true; fi

  # Web Monitor + panel kontrol lokal (port 8787) — butuh node di Termux (pkg install nodejs).
  MON_SRV="${REPO_DIR}/extension/monitor-server.mjs"
  if [ -f "${MON_SRV}" ] && command -v node >/dev/null 2>&1; then
    if ! pgrep -f "monitor-server.mjs" >/dev/null 2>&1; then
      nohup node "${MON_SRV}" >"${PREFIX_DIR}/tmp/tuntasin-monitor.log" 2>&1 &
      sleep 1
    fi
  else
    echo "Info: node belum ada di Termux (jalankan: pkg install nodejs) — Web Monitor/panel kontrol tidak aktif, bot tetap jalan."
  fi

  echo "Menjalankan Chromium HEADLESS + Tuntasin di dalam Debian..."
  nohup proot-distro login "${DISTRO}" -- bash /opt/tuntasin/launch-chromium-bg.sh \
    >"${PREFIX_DIR}/tmp/tuntasin-bg.log" 2>&1 &
  disown 2>/dev/null || true
  sleep 3
fi

cat <<EOF
Tuntasin mode headless dijalankan di background.

  Panel kontrol : http://127.0.0.1:8787/control   (buka di Chrome HP yang sama)
  Dashboard     : http://127.0.0.1:8787/
  Log headless  : ${PREFIX_DIR}/tmp/tuntasin-bg.log
  Log monitor   : ${PREFIX_DIR}/tmp/tuntasin-monitor.log
  Hentikan      : bash stop.sh
  Mode layar    : bash start.sh  (untuk login akun / ganti setelan popup)

Catatan:
- Perintah Mulai/Hentikan dari panel kontrol butuh Web Monitor AKTIF di popup Tuntasin
  (Setelan -> Web Monitor). Saat bot berhenti, perintah Mulai diproses <= 1 menit.
- Pertama kali / sesi akun sosial habis: jalankan mode layar (start.sh) untuk login manual.
EOF
