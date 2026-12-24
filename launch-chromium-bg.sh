#!/bin/bash
# Dijalankan DI DALAM proot-distro Debian oleh start-bg.sh (mode headless / tanpa jendela browser).
# Memakai profil Chromium yang SAMA dengan mode X11 (/root/.config/tuntasin-chromium), jadi login
# yang sudah dilakukan di mode X11 langsung terpakai. Jangan jalankan bersamaan dengan mode X11.
# ID ekstensi dideteksi dari CDP setelah Chromium jalan (tidak dihitung dari path), lalu tab
# Dashboard dibuka memakai ID asli agar tidak muncul ERR_BLOCKED_BY_CLIENT.
set -u

EXT_DIR="/opt/tuntasin/ekstensi-tuntasin"
PROFILE="/root/.config/tuntasin-chromium"
CDP_PORT=9223

if [ ! -f "${EXT_DIR}/manifest.json" ]; then
  echo "Ekstensi belum disalin ke ${EXT_DIR}. Jalankan install/update dari Termux dulu." >&2
  exit 1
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

open_dashboard() {
  local list="" ext_id="" enc="" i
  for i in $(seq 1 80); do
    list="$(curl -fsS --max-time 2 "http://127.0.0.1:${CDP_PORT}/json/list" 2>/dev/null || true)"
    if [ -n "${list}" ]; then
      ext_id="$(printf '%s' "${list}" | grep -o 'chrome-extension://[a-p]\{32\}/\(sw\.js\|license\.html\|dashboard\.html\|popup\.html\|cli\.html\)' | head -n 1 | sed 's#chrome-extension://##; s#/.*##')"
      if [ -n "${ext_id}" ]; then break; fi
    fi
    sleep 0.5
  done
  if [ -z "${ext_id}" ]; then
    echo "PERINGATAN: ekstensi Tuntasin belum terdeteksi termuat di Chromium headless." >&2
    echo "  Coba: bash stop.sh ; bash start.sh (mode layar) untuk memastikan ekstensi muncul di chrome://extensions," >&2
    echo "  atau buka chrome://extensions -> Load unpacked -> ${EXT_DIR}" >&2
    return 0
  fi
  # Simpan ID asli untuk diagnosa/fallback CLI.
  printf '%s' "${ext_id}" > /opt/tuntasin/ext-id 2>/dev/null || true
  echo "Ekstensi Tuntasin termuat (ID: ${ext_id}). Membuka tab Dashboard..."
  enc="chrome-extension%3A%2F%2F${ext_id}%2Fdashboard.html"
  curl -fsS -X PUT "http://127.0.0.1:${CDP_PORT}/json/new?${enc}" >/dev/null 2>&1 || true
}

echo "Menjalankan Chromium HEADLESS dengan ekstensi Tuntasin (ID dideteksi otomatis)..."

"${CHROME_BIN}" \
  --headless=new \
  --no-sandbox \
  --disable-gpu \
  --disable-dev-shm-usage \
  --remote-debugging-port="${CDP_PORT}" \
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
  about:blank &
CHROME_PID=$!
trap 'kill "${CHROME_PID}" 2>/dev/null || true' INT TERM HUP
open_dashboard &
TABS_PID=$!
wait "${CHROME_PID}"
EXIT_CODE=$?
kill "${TABS_PID}" 2>/dev/null || true
exit "${EXIT_CODE}"
