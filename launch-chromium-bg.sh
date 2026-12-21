#!/bin/bash
# Dijalankan DI DALAM proot-distro Debian oleh start-bg.sh (mode headless / tanpa jendela browser).
# Memakai profil Chromium yang SAMA dengan mode X11 (/root/.config/tuntasin-chromium), jadi login
# yang sudah dilakukan di mode X11 langsung terpakai. Jangan jalankan bersamaan dengan mode X11.
set -u

EXT_DIR="/opt/tuntasin/ekstensi-tuntasin"
EXT_ID_FILE="/opt/tuntasin/ext-id"
PROFILE="/root/.config/tuntasin-chromium"

if [ ! -f "${EXT_DIR}/manifest.json" ]; then
  echo "Ekstensi belum disalin ke ${EXT_DIR}. Jalankan install/update dari Termux dulu." >&2
  exit 1
fi

EXT_ID="$(cat "${EXT_ID_FILE}" 2>/dev/null || true)"
if [ -z "${EXT_ID}" ]; then
  EXT_ID="$(printf '%s' "${EXT_DIR}" | sha256sum | cut -c1-32 | tr '0123456789abcdef' 'abcdefghijklmnop')"
fi

mkdir -p "${PROFILE}"

CHROME_BIN=""
for b in chromium chromium-browser; do
  if command -v "$b" >/dev/null 2>&1; then CHROME_BIN="$b"; break; fi
done
if [ -z "${CHROME_BIN}" ]; then
  echo "Chromium tidak ditemukan di Debian. Jalankan ulang install.sh." >&2
  exit 1
fi

# Satu tab awal (dashboard) agar browser & service worker ekstensi hidup; tidak ada jendela/X11.
URLS=("chrome-extension://${EXT_ID}/dashboard.html")

echo "Menjalankan Chromium HEADLESS dengan ekstensi Tuntasin (ID: ${EXT_ID})..."
exec "${CHROME_BIN}" \
  --headless=new \
  --no-sandbox \
  --disable-gpu \
  --disable-dev-shm-usage \
  --remote-debugging-port=9223 \
  --window-size=1280,900 \
  --hide-scrollbars \
  --no-first-run \
  --no-default-browser-check \
  --disable-session-crashed-bubble \
  --hide-crash-restore-bubble \
  --password-store=basic \
  --disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion \
  --disable-background-timer-throttling \
  --disable-renderer-backgrounding \
  --disable-backgrounding-occluded-windows \
  --user-data-dir="${PROFILE}" \
  --load-extension="${EXT_DIR}" \
  --disable-extensions-except="${EXT_DIR}" \
  "${URLS[@]}"
