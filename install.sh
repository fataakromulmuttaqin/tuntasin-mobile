#!/usr/bin/env bash
# Tuntasin Mobile (versi HP) — installer.
# Jalankan di Termux:  bash install.sh   (dari folder hasil: git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp)
# Yang dipasang: proot-distro Debian + Chromium ARM64 + Openbox + Termux:X11,
# lalu folder extension/ (kode ekstensi Tuntasin) disalin ke /opt/tuntasin/ekstensi-tuntasin.
set -euo pipefail

DISTRO="debian"
EXT_DST_DIR="/opt/tuntasin"
EXT_DST="${EXT_DST_DIR}/ekstensi-tuntasin"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
EXT_SRC="${REPO_DIR}/extension"
PREFIX_DIR="${PREFIX:-/data/data/com.termux/files/usr}"
# proot-distro >= 5.x memakai layout baru: containers/<distro>/rootfs
# versi lama memakai: installed-rootfs/<distro>
ROOTFS_NEW="${PREFIX_DIR}/var/lib/proot-distro/containers/${DISTRO}/rootfs"
ROOTFS_LEGACY="${PREFIX_DIR}/var/lib/proot-distro/installed-rootfs/${DISTRO}"
ROOTFS="${ROOTFS_NEW}"
detect_rootfs() {
  if [ -d "${ROOTFS_NEW}" ]; then ROOTFS="${ROOTFS_NEW}"; return 0; fi
  if [ -d "${ROOTFS_LEGACY}" ]; then ROOTFS="${ROOTFS_LEGACY}"; return 0; fi
  return 1
}

if ! command -v pkg >/dev/null 2>&1; then
  echo "Script ini harus dijalankan di dalam Termux (Android)." >&2
  exit 1
fi

if [ ! -f "${EXT_SRC}/manifest.json" ]; then
  echo "Folder extension/ tidak ditemukan di ${REPO_DIR} (manifest.json tidak ada)." >&2
  echo "Pastikan kamu meng-clone repo tuntasin-mobile dengan lengkap: git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git" >&2
  exit 1
fi

echo "==> [1/5] Update paket Termux..."
pkg update -y || true
pkg upgrade -y || true

echo "==> [2/5] Install proot-distro, git & nodejs (untuk Web Monitor/panel kontrol)..."
pkg install -y proot-distro git nodejs || true
pkg install -y x11-repo || true
pkg install -y termux-x11-nightly || pkg install -y termux-x11 || true

if ! command -v termux-x11 >/dev/null 2>&1; then
  echo "PERINGATAN: perintah 'termux-x11' belum ada. Pasang aplikasi Termux:X11 (APK dari F-Droid/GitHub)"
  echo "           lalu jalankan lagi: pkg install x11-repo && pkg install termux-x11-nightly" >&2
fi

if ! command -v proot-distro >/dev/null 2>&1; then
  echo "proot-distro belum terpasang, mencoba pkg update + install ulang..."
  pkg update -y || true
  pkg install -y proot-distro || true
fi
if ! command -v proot-distro >/dev/null 2>&1; then
  echo "GAGAL: proot-distro tidak terpasang. Coba ganti mirror (termux-change-mirror), lalu:" >&2
  echo "  rm -rf \$PREFIX/var/lib/apt/lists/* && pkg update -y && pkg install -y proot-distro" >&2
  exit 1
fi

echo "==> [3/5] Siapkan proot-distro Debian (sekali saja, download ± 100-200 MB)..."
if ! proot-distro login "${DISTRO}" -- true >/dev/null 2>&1; then
  for attempt in 1 2 3; do
    echo "==> Install rootfs Debian (percobaan ${attempt}/3)..."
    rm -rf "${PREFIX_DIR}/var/lib/proot-distro/containers/${DISTRO}" "${ROOTFS_LEGACY}" 2>/dev/null || true
    rm -rf "${PREFIX_DIR}/var/lib/proot-distro/cache"/* "${PREFIX_DIR}/var/lib/proot-distro/dlcache"/* 2>/dev/null || true
    if proot-distro install "${DISTRO}"; then break; fi
    echo "Percobaan ${attempt} gagal; coba lagi sebentar..." >&2
    sleep 3
  done
fi
if ! proot-distro login "${DISTRO}" -- true >/dev/null 2>&1 || ! detect_rootfs; then
  echo "Rootfs proot-distro Debian tidak ditemukan." >&2
  echo "Dicek di:" >&2
  echo "  ${ROOTFS_NEW} (layout proot-distro baru)" >&2
  echo "  ${ROOTFS_LEGACY} (layout lama)" >&2
  echo "Kemungkinan install rootfs gagal (koneksi/mirror/storage). Periksa:" >&2
  echo "  pkg install -y proot-distro" >&2
  echo "  proot-distro install ${DISTRO}" >&2
  echo "  ls -la ${PREFIX_DIR}/var/lib/proot-distro" >&2
  echo "Setelah proot-distro install berhasil, jalankan lagi: bash install.sh" >&2
  exit 1
fi

echo "==> [4/5] Install Chromium + Openbox + font di dalam Debian (download ± 400-600 MB)..."
if ! proot-distro login "${DISTRO}" -- bash -c '
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends \
    chromium openbox x11-utils x11-xserver-utils dbus-x11 \
    fonts-dejavu-core fonts-liberation fonts-noto-color-emoji \
    ca-certificates curl
  apt-get clean
'; then
  echo "GAGAL: install Chromium/Openbox di dalam Debian tidak selesai (biasanya koneksi/mirror Debian/storage)." >&2
  echo "Coba jalankan lagi 'bash install.sh' saat koneksi stabil; rootfs Debian tidak dihapus." >&2
  exit 1
fi

echo "==> [5/5] Salin ekstensi Tuntasin + launcher ke dalam Debian..."
if [ ! -d "${ROOTFS}" ]; then
  echo "Rootfs proot-distro tidak ditemukan di ${ROOTFS}" >&2
  exit 1
fi
mkdir -p "${ROOTFS}${EXT_DST_DIR}"
rm -rf "${ROOTFS}${EXT_DST}"
cp -a "${EXT_SRC}/." "${ROOTFS}${EXT_DST}/"
cp "${REPO_DIR}/launch-chromium.sh" "${ROOTFS}${EXT_DST_DIR}/launch-chromium.sh"
cp "${REPO_DIR}/launch-chromium-bg.sh" "${ROOTFS}${EXT_DST_DIR}/launch-chromium-bg.sh"
chmod +x "${ROOTFS}${EXT_DST_DIR}/launch-chromium.sh" "${ROOTFS}${EXT_DST_DIR}/launch-chromium-bg.sh" 2>/dev/null || true

# Catatan: ID ekstensi TIDAK dihitung manual di sini — launcher & CLI mendeteksi ID asli
# dari Chromium yang sedang berjalan (CDP), jadi tidak ada tab chrome-extension:// salah ID.
cat <<EOF

Selesai. Ekstensi Tuntasin disalin ke dalam Debian: ${EXT_DST}

Langkah berikutnya (WAJIB - versi CLI):
  1. Pasang aplikasi Termux:X11 (APK dari F-Droid/GitHub) & matikan optimasi baterai Termux/Termux:X11.
     Jika Termux dimatikan Android dengan "signal 9" saat mode layar, lihat README bagian troubleshooting signal 9.
  2. LOGIN AKUN SEKALI (mode layar + tab login otomatis semua platform):  bash start.sh
     Chromium otomatis membuka tab: PR.Social, FoxiGrow, TurboAbonnes, Instagram, TikTok, YouTube,
     X (Twitter), Telegram, GitHub, Discord, MAX, Reddit. Login akun yang diperlukan, lalu tutup jendela Chromium.
  3. INPUT LISENSI DARI TERMINAL:  ./tuntasin license
     Tempel License Key (ATLIC1...) lalu Enter. TANPA LISENSI VALID, bot tidak bisa dimulai.
  4. JALANKAN BOT (headless + CLI):  ./tuntasin start
  5. PANTAU DI TERMINAL:  ./tuntasin status   atau   ./tuntasin watch
     Log:  ./tuntasin logs 50     Bantuan:  ./tuntasin help
  6. HENTIKAN:  ./tuntasin stop   (matikan total:  ./tuntasin off)
  7. Update berikutnya:  ./tuntasin update  lalu  ./tuntasin off  dan  ./tuntasin start
EOF
