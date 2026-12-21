#!/usr/bin/env bash
# Tuntasin Mobile (versi HP) — mode LAYAR (login pertama / aktivasi lisensi / ganti setelan popup).
# Pemakaian:  bash start.sh     (untuk pemakaian harian tanpa jendela: bash start-bg.sh)
set -euo pipefail

DISTRO="debian"
PREFIX_DIR="${PREFIX:-/data/data/com.termux/files/usr}"
ROOTFS_NEW="${PREFIX_DIR}/var/lib/proot-distro/containers/${DISTRO}/rootfs"
ROOTFS_LEGACY="${PREFIX_DIR}/var/lib/proot-distro/installed-rootfs/${DISTRO}"
if [ -d "${ROOTFS_NEW}" ]; then ROOTFS="${ROOTFS_NEW}"; else ROOTFS="${ROOTFS_LEGACY}"; fi

if [ ! -f "${ROOTFS}/opt/tuntasin/ekstensi-tuntasin/manifest.json" ]; then
  echo "Belum terinstall. Jalankan dulu: bash install.sh" >&2
  exit 1
fi

if ! command -v termux-x11 >/dev/null 2>&1; then
  echo "Perintah 'termux-x11' tidak ditemukan. Pasang Termux:X11 (APK) + 'pkg install x11-repo termux-x11-nightly'." >&2
  exit 1
fi
if ! command -v proot-distro >/dev/null 2>&1; then
  echo "proot-distro tidak ditemukan. Jalankan install.sh dulu." >&2
  exit 1
fi

# Cegah Android membunuh proses saat layar mati (tetap butuh optimasi baterai dimatikan).
if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock || true; fi

# Bersihkan sesi X11 lama (kalau ada).
pkill -f "termux-x11" 2>/dev/null || true
sleep 1

echo "Menyalakan Termux:X11 (display :0)..."
termux-x11 :0 -ac >"${PREFIX_DIR}/tmp/tuntasin-x11.log" 2>&1 &
sleep 2

# Buka aplikasi Termux:X11 (kalau terpasang).
am start -n com.termux.x11/.MainActivity >/dev/null 2>&1 \
  || monkey -p com.termux.x11 -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 \
  || true
sleep 2

echo "Menjalankan Chromium + Tuntasin di dalam Debian..."
echo "(Biarkan Termux & Termux:X11 tetap berjalan; hentikan dengan: bash stop.sh)"
proot-distro login "${DISTRO}" --shared-tmp -- bash /opt/tuntasin/launch-chromium.sh
