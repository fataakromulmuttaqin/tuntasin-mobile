#!/usr/bin/env bash
# Dijalankan DI DALAM proot-distro Debian oleh start.sh (bukan di Termux host).
# Mode LAYAR (Termux:X11): untuk login pertama akun sosial, aktivasi lisensi, ganti setelan popup,
# atau saat Turnstile/sesi butuh tampilan. Untuk pemakaian harian tanpa jendela pakai start-bg.sh.
# Menyalakan Openbox (window manager) lalu Chromium dengan profil persisten + ekstensi Tuntasin.
# CATATAN: ID ekstensi TIDAK dihitung dari path. Chromium bisa memberi ID berbeda tergantung
# environment (proot/symlink/versi), sehingga tab chrome-extension:// dengan ID tebakan bisa
# menjadi "This page has been blocked by Chromium / ERR_BLOCKED_BY_CLIENT". Di sini ID asli
# dideteksi dari CDP setelah Chromium jalan, lalu tab Dashboard & Popup dibuka memakai ID itu.
set -u

export DISPLAY="${DISPLAY:-:0}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp}"

EXT_DIR="/opt/tuntasin/ekstensi-tuntasin"
PROFILE="/root/.config/tuntasin-chromium"
CDP_PORT="${TUNTASIN_X11_CDP_PORT:-9222}"

if [ ! -f "${EXT_DIR}/manifest.json" ]; then
  echo "Ekstensi belum disalin ke ${EXT_DIR}. Jalankan install/update dari Termux dulu." >&2
  exit 1
fi

mkdir -p "${PROFILE}"

# Window manager ringan agar fokus/aktivasi tab & dialog berjalan normal.
if command -v openbox >/dev/null 2>&1 && ! pgrep -x openbox >/dev/null 2>&1; then
  openbox >/tmp/tuntasin-openbox.log 2>&1 &
  sleep 1
fi

# Session DBus opsional (beberapa komponen Chromium memerlukannya).
if command -v dbus-launch >/dev/null 2>&1 && [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  eval "$(dbus-launch --sh-syntax 2>/dev/null || true)"
fi

CHROME_BIN=""
for b in chromium chromium-browser; do
  if command -v "$b" >/dev/null 2>&1; then CHROME_BIN="$b"; break; fi
done
if [ -z "${CHROME_BIN}" ]; then
  echo "Chromium tidak ditemukan di Debian. Jalankan ulang install.sh." >&2
  exit 1
fi

# Tab login otomatis (khusus mode layar: bash start.sh / ./tuntasin login).
# Tab akun yang sudah login akan langsung menampilkan halaman akun; cukup login yang belum,
# lalu tutup tab yang tidak diperlukan. Tab Dashboard & Popup dibuka otomatis oleh
# open_extension_tabs() memakai ID ekstensi yang benar-benar termuat di Chromium.
LOGIN_URLS=(
  "https://pr.social/tasks"
  "https://foxigrow.com/dashboard"
  "https://app.turboabonnes.com/tasks"
  "https://www.instagram.com/"
  "https://www.tiktok.com/login"
  "https://accounts.google.com/ServiceLogin?service=youtube"
  "https://x.com/home"
  "https://web.telegram.org/a/"
  "https://github.com/login"
  "https://discord.com/login"
  "https://web.max.ru/"
  "https://www.reddit.com/login/"
)

# Flag penting untuk HP/proot:
#  - --no-sandbox / --disable-gpu / --disable-dev-shm-usage : stabilitas di proot & RAM terbatas
#  - --disable-background-timer-throttling / --disable-renderer-backgrounding /
#    --disable-backgrounding-occluded-windows : tab background & service worker bot tidak di-throttle Android
#  - --load-extension + --disable-extensions-except : memuat ekstensi Tuntasin dari folder repo
#  - --remote-debugging-port : dipakai launcher untuk mendeteksi ID ekstensi asli (port beda dari headless)
FLAGS=(
  --no-sandbox
  --disable-gpu
  --disable-dev-shm-usage
  --no-first-run
  --no-default-browser-check
  --disable-session-crashed-bubble
  --hide-crash-restore-bubble
  --password-store=basic
  --disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion
  --disable-background-timer-throttling
  --disable-renderer-backgrounding
  --disable-backgrounding-occluded-windows
  --ozone-platform=x11
  --user-data-dir="${PROFILE}"
  --load-extension="${EXT_DIR}"
  --disable-extensions-except="${EXT_DIR}"
  --remote-debugging-port="${CDP_PORT}"
)

open_extension_tabs() {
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
    echo "" >&2
    echo "PERINGATAN: ekstensi Tuntasin belum terdeteksi termuat di Chromium." >&2
    echo "  - Tutup jendela Chromium, lalu jalankan ulang: bash start.sh" >&2
    echo "  - Bila tetap: di jendela Chromium buka chrome://extensions -> Load unpacked -> ${EXT_DIR}" >&2
    echo "  - Setelah itu jalankan: ./tuntasin license (bila belum) lalu ./tuntasin start" >&2
    return 0
  fi
  echo "Ekstensi Tuntasin termuat (ID: ${ext_id}). Membuka tab Dashboard & Popup Tuntasin..."
  enc="chrome-extension%3A%2F%2F${ext_id}%2Fdashboard.html"
  curl -fsS -X PUT "http://127.0.0.1:${CDP_PORT}/json/new?${enc}" >/dev/null 2>&1 || true
  sleep 0.4
  enc="chrome-extension%3A%2F%2F${ext_id}%2Fpopup.html"
  curl -fsS -X PUT "http://127.0.0.1:${CDP_PORT}/json/new?${enc}" >/dev/null 2>&1 || true
}

echo "Menjalankan Chromium dengan ekstensi Tuntasin (ID dideteksi otomatis)..."
echo "Membuka tab login otomatis: PR.Social, FoxiGrow, TurboAbonnes, Instagram, TikTok, YouTube, X, Telegram, GitHub, Discord, MAX, Reddit."
echo "Login akun yang diperlukan, lalu tutup jendela Chromium ini dan jalankan: ./tuntasin start"

"${CHROME_BIN}" "${FLAGS[@]}" "${LOGIN_URLS[@]}" &
CHROME_PID=$!
trap 'kill "${CHROME_PID}" 2>/dev/null || true' INT TERM HUP
open_extension_tabs &
TABS_PID=$!
wait "${CHROME_PID}"
EXIT_CODE=$?
kill "${TABS_PID}" 2>/dev/null || true
exit "${EXIT_CODE}"
