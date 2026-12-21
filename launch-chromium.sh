#!/usr/bin/env bash
# Dijalankan DI DALAM proot-distro Debian oleh start.sh (bukan di Termux host).
# Mode LAYAR (Termux:X11): untuk login pertama akun sosial, aktivasi lisensi, ganti setelan popup,
# atau saat Turnstile/sesi butuh tampilan. Untuk pemakaian harian tanpa jendela pakai start-bg.sh.
# Menyalakan Openbox (window manager) lalu Chromium dengan profil persisten + ekstensi Tuntasin.
set -u

export DISPLAY="${DISPLAY:-:0}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp}"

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
# lalu tutup tab yang tidak diperlukan. Mode headless (start-bg.sh) tidak membuka tab ini.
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
URLS=("chrome-extension://${EXT_ID}/dashboard.html" "chrome-extension://${EXT_ID}/popup.html" "${LOGIN_URLS[@]}")

# Flag penting untuk HP/proot:
#  - --no-sandbox / --disable-gpu / --disable-dev-shm-usage : stabilitas di proot & RAM terbatas
#  - --disable-background-timer-throttling / --disable-renderer-backgrounding /
#    --disable-backgrounding-occluded-windows : tab background & service worker bot tidak di-throttle Android
#  - --load-extension + --disable-extensions-except : memuat ekstensi Tuntasin dari folder repo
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
)

echo "Menjalankan Chromium dengan ekstensi Tuntasin (ID: ${EXT_ID})..."
echo "Membuka tab login otomatis: PR.Social, FoxiGrow, TurboAbonnes, Instagram, TikTok, YouTube, X, Telegram, GitHub, Discord, MAX, Reddit."
echo "Login akun yang diperlukan, lalu tutup jendela Chromium ini dan jalankan: ./tuntasin start"
exec "${CHROME_BIN}" "${FLAGS[@]}" "${URLS[@]}"
