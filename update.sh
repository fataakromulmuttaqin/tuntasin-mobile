#!/usr/bin/env bash
# Tuntasin Mobile (versi HP) — tarik update dari repo tuntasin-mobile lalu salin ke Debian.
# Pemakaian:  bash update.sh
set -euo pipefail

DISTRO="debian"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
EXT_SRC="${REPO_DIR}/extension"
PREFIX_DIR="${PREFIX:-/data/data/com.termux/files/usr}"
ROOTFS_NEW="${PREFIX_DIR}/var/lib/proot-distro/containers/${DISTRO}/rootfs"
ROOTFS_LEGACY="${PREFIX_DIR}/var/lib/proot-distro/installed-rootfs/${DISTRO}"
if [ -d "${ROOTFS_NEW}" ]; then ROOTFS="${ROOTFS_NEW}"; else ROOTFS="${ROOTFS_LEGACY}"; fi
EXT_DST_DIR="/opt/tuntasin"
EXT_DST="${EXT_DST_DIR}/ekstensi-tuntasin"

if [ ! -d "${ROOTFS}${EXT_DST_DIR}" ]; then
  echo "Belum terinstall. Jalankan dulu: bash install.sh" >&2
  exit 1
fi

if [ -d "${REPO_DIR}/.git" ] && command -v git >/dev/null 2>&1; then
  echo "==> git pull --ff-only (repo tuntasin-mobile)..."
  git -C "${REPO_DIR}" pull --ff-only || echo "PERINGATAN: git pull gagal (offline / repo privat) — memakai file lokal yang ada."
fi

if [ ! -f "${EXT_SRC}/manifest.json" ]; then
  echo "Folder extension/ tidak ditemukan di ${REPO_DIR}. Pastikan clone repo tuntasin-mobile dengan lengkap." >&2
  exit 1
fi

echo "==> Menyalin ulang ekstensi + launcher ke rootfs Debian..."
rm -rf "${ROOTFS}${EXT_DST}.new"
cp -a "${EXT_SRC}" "${ROOTFS}${EXT_DST}.new"
rm -rf "${ROOTFS}${EXT_DST}"
mv "${ROOTFS}${EXT_DST}.new" "${ROOTFS}${EXT_DST}"
cp "${REPO_DIR}/launch-chromium.sh" "${ROOTFS}${EXT_DST_DIR}/launch-chromium.sh"
cp "${REPO_DIR}/launch-chromium-bg.sh" "${ROOTFS}${EXT_DST_DIR}/launch-chromium-bg.sh"

EXT_ID="$(printf '%s' "${EXT_DST}" | sha256sum | cut -c1-32 | tr '0123456789abcdef' 'abcdefghijklmnop')"
printf '%s' "${EXT_ID}" > "${ROOTFS}${EXT_DST_DIR}/ext-id"

echo "Selesai. Versi ekstensi sekarang: $(grep -o '"version"[^,]*' "${EXT_SRC}/manifest.json" | head -1)"
echo "Kalau Chromium sedang berjalan: jalankan 'bash stop.sh' lalu 'bash start-bg.sh' (atau 'bash start.sh') lagi."
