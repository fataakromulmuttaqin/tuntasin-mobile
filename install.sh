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

echo "==> [3/5] Siapkan proot-distro Debian (sekali saja, download ± 100-200 MB)..."
if ! proot-distro login "${DISTRO}" -- true >/dev/null 2>&1; then
  proot-distro install "${DISTRO}"
fi

echo "==> [4/5] Install Chromium + Openbox + font di dalam Debian (download ± 400-600 MB)..."
proot-distro login "${DISTRO}" -- bash -c '
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends \
    chromium openbox x11-utils x11-xserver-utils dbus-x11 \
    fonts-dejavu-core fonts-liberation fonts-noto-color-emoji \
    ca-certificates curl
  apt-get clean
'

echo "==> [5/5] Salin ekstensi Tuntasin + launcher ke dalam Debian..."
ROOTFS="${PREFIX:-/data/data/com.termux/files/usr}/var/lib/proot-distro/installed-rootfs/${DISTRO}"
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

# Hitung extension ID Chromium untuk path unpacked /opt/tuntasin/ekstensi-tuntasin
EXT_ID="$(printf '%s' "${EXT_DST}" | sha256sum | cut -c1-32 | tr '0123456789abcdef' 'abcdefghijklmnop')"
printf '%s' "${EXT_ID}" > "${ROOTFS}${EXT_DST_DIR}/ext-id"

cat <<EOF

Selesai. Ekstensi Tuntasin disalin ke dalam Debian: ${EXT_DST}
Extension ID (perkiraan): ${EXT_ID}

Langkah berikutnya (WAJIB):
  1. Pastikan aplikasi Termux:X11 sudah terpasang di HP (APK dari F-Droid/GitHub).
  2. Matikan optimasi baterai untuk Termux & Termux:X11 (Setelan Android -> Aplikasi -> Baterai -> Tanpa batas).
  3. Jalankan mode layar (login pertama / aktivasi lisensi / ganti setelan):  bash start.sh
  4. Di jendela Chromium (Termux:X11): tempel License Key (ATLIC1...) di halaman Aktivasi Lisensi yang
     terbuka otomatis lalu klik "Aktifkan Lisensi". TANPA LISENSI VALID, bot tidak bisa dimulai.
  5. Login ke PR.Social / FoxiGrow / TurboAbonnes + akun sosial di browser yang sama.
  6. Buka Dashboard/Popup Tuntasin -> aktifkan "Web Monitor" (Setelan) -> klik "Mulai bot".
  7. Untuk pemakaian harian TANPA jendela browser:  bash stop.sh  lalu  bash start-bg.sh
     lalu buka http://127.0.0.1:8787/control di Chrome HP untuk memantau & tombol Mulai/Hentikan.
  8. Update berikutnya:  bash update.sh  lalu  bash stop.sh  dan  bash start-bg.sh (atau start.sh).
EOF
