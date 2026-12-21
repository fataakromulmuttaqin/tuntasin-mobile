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

# Bersihkan sesi X11 lama + socket/lock basi (kalau ada).
pkill -f "termux-x11" 2>/dev/null || true
sleep 1
mkdir -p "${PREFIX_DIR}/tmp"
rm -f "${PREFIX_DIR}/tmp/.X11-unix/X0" "${PREFIX_DIR}/tmp/.X0-lock" 2>/dev/null || true

echo "Menyalakan Termux:X11 (display :0)..."
termux-x11 :0 -ac >"${PREFIX_DIR}/tmp/tuntasin-x11.log" 2>&1 &
sleep 2

# Buka aplikasi Termux:X11 (kalau terpasang).
am start -n com.termux.x11/.MainActivity >/dev/null 2>&1 \
  || monkey -p com.termux.x11 -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 \
  || true
sleep 2

# Tunggu socket X11 siap (maks 15 dtk) sebelum Chromium dijalankan.
X11_READY=0
X11_WAIT=0
while [ "${X11_WAIT}" -lt 30 ]; do
  if [ -S "${PREFIX_DIR}/tmp/.X11-unix/X0" ]; then X11_READY=1; break; fi
  X11_WAIT=$((X11_WAIT + 1))
  sleep 0.5
done
if [ "${X11_READY}" != "1" ]; then
  echo "GAGAL: X server Termux:X11 belum siap / tidak bisa dihubungi." >&2
  echo "Log Termux:X11 (${PREFIX_DIR}/tmp/tuntasin-x11.log):" >&2
  tail -n 20 "${PREFIX_DIR}/tmp/tuntasin-x11.log" >&2 2>/dev/null || true
  echo "Pastikan aplikasi Termux:X11 (APK dari F-Droid/GitHub) terpasang & bisa dibuka." >&2
  echo "Tutup paksa aplikasi Termux:X11, lalu jalankan ulang: bash start.sh" >&2
  exit 1
fi

echo "Menjalankan Chromium + Tuntasin di dalam Debian..."
echo "(Biarkan Termux & Termux:X11 tetap berjalan; hentikan dengan: bash stop.sh)"
# proot-distro >= 5.x butuh --shared-x11 untuk bind socket X11; versi lama tidak punya flag ini.
X11_FLAG=""
if proot-distro login --help 2>&1 | grep -q -- '--shared-x11'; then X11_FLAG="--shared-x11"; fi
proot-distro login "${DISTRO}" --shared-tmp ${X11_FLAG} -- bash /opt/tuntasin/launch-chromium.sh
