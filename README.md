# Tuntasin Mobile (Versi HP) — CLI untuk Termux

Ini adalah **repo terpisah untuk versi HP / Tuntasin Mobile** — antarmuka utamanya **CLI (terminal)**:
input lisensi, mulai/hentikan bot, status, log, dan watch semua dari Termux lewat perintah `./tuntasin ...`.
Mesin bot tetap memakai ekstensi Tuntasin yang sama (`extension/`) di Chromium headless di dalam Debian
(proot-distro), jadi tidak ada logika bot yang ditulis ulang.

- **Versi asli ekstensi Chrome (desktop):** `https://github.com/fataakromulmuttaqin/tuntasin`
- **Versi HP (repo ini, publik):** `https://github.com/fataakromulmuttaqin/tuntasin-mobile`

> Chromium hanya dipakai sebagai mesin di background (headless) — untuk pemakaian harian kamu **tidak perlu
> membuka jendela browser atau UI popup/dashboard**. Browser layar (Termux:X11) hanya dipakai sekali untuk
> login akun sosial / saat sesi habis.

## Kebutuhan
- HP **Android ARM64** (64-bit), **RAM 6–8 GB** disarankan (minimum 6 GB), storage kosong **±4–5 GB**.
- **Termux** dari F-Droid atau GitHub Releases (jangan versi Play Store yang usang).
- Aplikasi **Termux:X11** (APK dari F-Droid atau GitHub `termux/termux-x11`) — hanya untuk login akun.
- Koneksi internet (unduhan pertama ±500–800 MB).
- Matikan **optimasi baterai** untuk Termux dan Termux:X11 (Setelan Android → Aplikasi → Baterai → Tanpa batas).
- Android 12+ membatasi jumlah proses anak per aplikasi (phantom process killer, ±32 proses). Bila Termux
  pernah berhenti dengan `[Process completed (signal 9)]`, lihat troubleshooting **signal 9** di bawah
  (opsi Developer options / ADB, mode minimal, atau mode headless).
- Charger terpasang saat bot jalan (boros baterai).

## Isi paket versi HP
| File | Fungsi |
|---|---|
| `tuntasin` | Perintah CLI utama (jalankan `./tuntasin help`). |
| `tuntasin-cli.mjs` | Implementasi CLI (Node.js) — bicara ke service worker ekstensi lewat CDP lokal (port 9223). |
| `install.sh` | Pasang `proot-distro` Debian + Chromium ARM64 + Openbox + Termux:X11 + nodejs, salin `extension/` & launcher ke Debian. |
| `start.sh` / `launch-chromium.sh` | **Mode layar (X11)**: login akun, aktivasi lisensi lewat UI bila mau, ganti setelan popup. |
| `start-bg.sh` / `launch-chromium-bg.sh` | **Mode headless**: Chromium `--headless=new` + `--remote-debugging-port=9223` (dipakai CLI) + opsional Web Monitor. |
| `stop.sh` | Hentikan Chromium (layar/headless), Termux:X11, monitor-server, wake-lock. |
| `update.sh` | `git pull --ff-only` lalu salin ulang `extension/` + launcher ke Debian. |
| `extension/` | Kode ekstensi Tuntasin (sama dengan repo desktop; versi di `extension/version.json`). |

## Instalasi step-by-step (sekali saja)
> Repo ini **publik** — perintah `git clone` bisa langsung dijalankan tanpa login GitHub.

1. Pasang **Termux** dan **Termux:X11**, lalu matikan optimasi baterai keduanya.
2. Buka Termux, jalankan:
   ```bash
   pkg update -y && pkg upgrade -y
   pkg install -y git
   git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp
   cd ~/tuntasin-hp
   bash install.sh
   ```
3. **Login akun sekali** (butuh jendela browser, mode layar):
   ```bash
   bash start.sh   # atau: ./tuntasin login
   ```
   Di jendela **Termux:X11** yang terbuka, Chromium otomatis membuka tab login untuk semua platform umum:
   **PR.Social · FoxiGrow · TurboAbonnes · Instagram · TikTok · YouTube · X (Twitter) · Telegram · GitHub · Discord · MAX · Reddit**
   (plus tab Dashboard & Popup Tuntasin). Cukup login akun yang mau dipakai — tab akun yang sudah login
   langsung menampilkan halaman akunnya, dan tab yang tidak diperlukan bisa ditutup. Setelah selesai, tutup
   jendela Chromium lalu tekan `Ctrl+C` di Termux (atau jalankan `bash stop.sh`). Sesi tersimpan permanen
   di profil `/root/.config/tuntasin-chromium`.
4. **Input lisensi lewat CLI** (wajib — tanpa lisensi valid bot tidak mau jalan):
   ```bash
   ./tuntasin license
   ```
   Tempel **License Key** format `ATLIC1...` lalu tekan Enter. (Bisa juga langsung:
   `./tuntasin license ATLIC1...`.) CLI otomatis menyalakan mesin headless dan memvalidasi lisensi;
   hasilnya `✔ Lisensi berhasil diaktifkan!` / alasan bila gagal.
5. **Jalankan bot:**
   ```bash
   ./tuntasin start
   ```
6. **Pantau dari terminal:**
   ```bash
   ./tuntasin status      # status bot, lisensi, saldo 3 platform, log terakhir
   ./tuntasin watch       # live refresh tiap 3 dtk (Ctrl+C keluar)
   ./tuntasin logs 50     # 50 log terakhir
   ```
7. **Hentikan:**
   ```bash
   ./tuntasin stop        # bot berhenti, mesin headless tetap siaga
   ./tuntasin off         # matikan semuanya (Chromium headless + monitor + wake-lock)
   ```

## Daftar perintah CLI
```bash
./tuntasin help
```
| Perintah | Fungsi |
|---|---|
| `./tuntasin license [KEY]` | Input/aktivasi License Key (`ATLIC1...`) dari terminal — wajib sebelum bot bisa mulai. |
| `./tuntasin start` | Jalankan bot; otomatis menyalakan mesin headless (`start-bg.sh`) bila belum jalan. |
| `./tuntasin stop` | Hentikan bot (mesin headless tetap siaga). |
| `./tuntasin status` | Ringkasan bot, lisensi, mode, pendapatan & saldo PR.Social/FoxiGrow/TurboAbonnes, log terakhir. |
| `./tuntasin watch [detik]` | Mode live (default 3 dtk). |
| `./tuntasin logs [n]` | Tampilkan n log terakhir (default 30). |
| `./tuntasin login` | Mode layar Termux:X11 + tab login otomatis semua platform umum (untuk login awal / sesi habis). |
| `./tuntasin off` | Matikan semua proses Tuntasin (Chromium, X11, monitor, wake-lock). |
| `./tuntasin update` | Update repo + salin ulang ekstensi ke Debian (setelahnya `./tuntasin start`). |
| `./tuntasin doctor` | Cek kesehatan instalasi (node, rootfs, CDP, konflik mode layar). |
| `./tuntasin version` | Versi ekstensi & CLI. |

## Update ke versi terbaru
```bash
cd ~/tuntasin-hp
./tuntasin update      # git pull + salin ulang extension/ + launcher ke Debian
./tuntasin off         # pastikan Chromium lama berhenti
./tuntasin start       # nyalakan lagi (headless + CLI)
```

## Opsional: panel web lokal & Web Monitor
Masih tersedia bila mau: `bash start-bg.sh` menyalakan Web Monitor di `http://127.0.0.1:8787` dan panel HTML
`http://127.0.0.1:8787/control` (tombol Mulai/Hentikan) — dibuka dari browser HP. Ini **tidak wajib**; CLI
sudah mencakup semuanya.

## Tips & troubleshooting
- **`[Process completed (signal 9) - press Enter]` + layar Termux:X11 hitam saat `bash start.sh`**: Chromium + 12 tab login membuat terlalu banyak proses anak, lalu **phantom process killer Android** (batas ±32 proses anak) atau RAM penuh membunuh proses Termux/proot dengan SIGKILL (signal 9). Itu bukan bug halaman `ERR_BLOCKED_BY_CLIENT`; tab/ekstensi bisa saja sudah terbuka sebelum dibunuh. Versi terbaru menekan jumlah proses:
  - Launcher memakai `--renderer-process-limit=2 --disable-site-isolation-trials --in-process-gpu` (tab beda situs berbagi renderer; di uji lokal total proses turun dari ±34 ke ±13–14 untuk 12 tab + Dashboard + Popup) dan `exec` Chromium tanpa shell `wait`/wrapper tambahan.
  - Pendeteksi ID ekstensi memakai regex bash (tanpa pipeline `grep`/`sed` per loop) dan berhenti setelah Dashboard/Popup terbuka.

  Update lalu coba lagi:
  ```bash
  cd ~/tuntasin-hp
  ./tuntasin update
  bash stop.sh
  bash start.sh
  ```
  Bila masih muncul signal 9:
  1. **Baterai/background**: matikan optimasi baterai untuk **Termux** dan **Termux:X11** (Setelan Android → Aplikasi → Baterai → **Tanpa batas**), izinkan autostart/aktivitas background (Xiaomi/Oppo/Vivo/Samsung), dan **jangan swipe Termux dari daftar aplikasi terbaru** saat bot jalan.
  2. **Mode minimal** (tanpa 12 tab login; hanya Dashboard/Popup — login akun manual dari address bar Chromium):
     ```bash
     TUNTASIN_MINIMAL=1 bash start.sh
     ```
     Atau pakai **mode headless** untuk pemakaian harian (1 tab Dashboard saja, proses paling sedikit): `./tuntasin start` / `bash start-bg.sh`.
  3. **Developer options**: cari **“Disable child process restrictions”** (Android 12–13, tergantung ROM) → aktifkan. Di Android 14+ opsi ini sering tidak ada walau sudah diaktifkan; gunakan ADB di bawah.
  4. **ADB dari PC** (USB debugging / Wireless debugging aktif). Dari komputer yang terhubung ke HP:
     ```bash
     adb shell "settings put global settings_enable_monitor_phantom_procs false"
     adb shell "device_config put activity_manager max_phantom_processes 2147483647"
     ```
     Android 14+ kadang mereset `device_config` saat sinkronisasi; kunci dulu lalu ulangi perintah kedua:
     ```bash
     adb shell "device_config set_sync_disabled_for_tests persistent"
     adb shell "device_config put activity_manager max_phantom_processes 2147483647"
     ```
     Verifikasi (harus `false` dan angka besar):
     ```bash
     adb shell "settings get global settings_enable_monitor_phantom_procs"
     adb shell "device_config get activity_manager max_phantom_processes"
     ```
     Setelah itu tutup paksa Termux + Termux:X11, buka lagi, lalu jalankan `bash start.sh`. Di sebagian ROM/Android versi baru perintah ADB bisa ditolak atau berubah; cek dokumentasi ROM kamu.
  5. **RAM**: Chromium + Debian butuh RAM cukup (6–8 GB disarankan). Tutup aplikasi lain yang berat, pakai mode headless untuk harian, dan restart HP bila RAM sudah penuh.

  Catatan: error DBus/udev/UPower (`Failed to connect to the bus ... /run/dbus/system_bus_socket`, `Failed to initialize a udev monitor`) hanya peringatan Chromium di proot dan **bukan** penyebab layar hitam/signal 9.
- **Overlay `X server stalled` menetap + layar Termux:X11 hitam** (Chromium jalan, CDP aktif, ekstensi termuat, tanpa signal 9): ini watchdog APK **Termux:X11** — server X mengirim heartbeat tiap ±1 detik dan overlay muncul bila heartbeat tidak diterima >3 detik. Bila menetap + hitam, penyebab umumnya Android membekukan proses Termux saat kamu pindah ke aplikasi Termux:X11 (Termux dianggap tidak lagi di layar), bukan bug Chromium/ekstensi. Cek dulu dari sesi Termux baru (jangan tutup sesi `start.sh`):
  ```bash
  pgrep -af termux-x11
  ps -o pid,stat,cmd -p "$(pgrep -f 'termux-x11 :0' | head -n 1)" 2>/dev/null || true
  tail -n 40 "$PREFIX/tmp/tuntasin-x11.log"
  ```
  Proses `termux-x11` yang hilang atau berstatus `T`/`D` berarti dibekukan/dibunuh Android. Urutan perbaikan:
  1. **Uji cepat**: jalankan Termux dan Termux:X11 dalam **split-screen** (atau Termux mengambang/floating), lalu `bash stop.sh` dan `TUNTASIN_MINIMAL=1 bash start.sh`. Kalau layar muncul normal saat Termux tetap terlihat, penyebabnya memang background freeze.
  2. **Setelan ROM**: untuk **Termux** dan **Termux:X11** → Baterai → **Tanpa batas**, izinkan **aktivitas background/autostart**, kunci Termux di recent apps, dan jangan swipe Termux saat mode layar jalan. Sebagian ROM (Xiaomi/HyperOS, Oppo/Realme, Vivo, Huawei) tetap membatasi CPU untuk aplikasi yang tidak di layar walau setelan ini sudah diubah.
  3. **Perbaikan resmi dari Termux:X11 (paling ampuh untuk layar hitam/stalled)**: pasang APK **`termux-x11-sharedUid-release.apk`** dari https://github.com/termux/termux-x11/releases/tag/nightly (tersedia juga `termux-x11-default-release.apk`) sebagai pengganti APK Termux:X11 biasa, dan pakai **Termux dari GitHub Releases** (https://github.com/termux/termux-app/releases), bukan F-Droid/Play. Varian sharedUid berjalan sebagai bagian dari Termux sehingga Android tidak menurunkan prioritas CPU-nya saat Termux:X11 tampil di layar. Varian ini **hanya cocok dengan Termux GitHub** karena F-Droid/Play ditandatangani kunci berbeda.
     - **Peringatan backup**: berpindah sumber Termux (F-Droid → GitHub) mengharuskan uninstall Termux lebih dulu (signature berbeda), yang **menghapus data Termux** (`/data/data/com.termux`, termasuk home, repo `~/tuntasin-hp`, dan rootfs Debian). Backup dulu file penting ke penyimpanan luar/PC dan siapkan instal ulang (`install.sh`, login akun, aktivasi lisensi). Uninstall APK Termux:X11 saja tidak menghapus data Termux.
     - **Kalau Termux sudah dipasang dari GitHub**, kamu tidak perlu meng-uninstall Termux atau menyentuh data/rootfs-nya: cukup uninstall APK Termux:X11 lama (tidak menghapus data Termux), lalu pasang `termux-x11-sharedUid-release.apk`. Pastikan paket pendamping juga terbaru: `pkg update && pkg upgrade -y`, lalu `pkg install -y x11-repo termux-x11-nightly`.
     - Uninstall Termux:X11 lama sebelum memasang varian sharedUid; jangan pasang keduanya bersamaan. Setelah itu `bash stop.sh`, buka ulang Termux, dan jalankan `TUNTASIN_MINIMAL=1 bash start.sh`; setelan baterai tanpa batas tetap disarankan.
  4. **Harian**: setelah login/aktivasi selesai, tutup mode layar dan pakai mode headless (`./tuntasin start` / `bash start-bg.sh`) yang tidak bergantung pada Termux:X11.
  Overlay yang hanya muncul sebentar saat Chromium mulai lalu hilang bukan masalah (X server telat heartbeat karena beban start).
- **Layar mati / bot berhenti**: matikan optimasi baterai Termux & Termux:X11, izinkan autostart/background
  (Xiaomi/Oppo/Vivo/Samsung), dan jangan swipe-keluar Termux dari daftar aplikasi terbaru.
- **`./tuntasin status` bilang mesin belum berjalan**: jalankan `./tuntasin start` (otomatis menyalakan mesin).
- **Diminta berhenti karena mode layar**: Chromium layar (X11) sedang jalan; `bash stop.sh` lalu `./tuntasin start`.
  Mode layar hanya untuk login; pemakaian harian pakai CLI/headless.
- **Lisensi ditolak / belum aktif**: `./tuntasin license` → tempel ulang License Key; pastikan internet aktif
  saat aktivasi pertama (lisensi membaca jam internet).
- **Sesi akun sosial habis / login diminta ulang**: `./tuntasin login` → login ulang di jendela Termux:X11 →
  tutup jendela → `./tuntasin start`.
- **CLI error `WebSocket` / Node terlalu lama**: `pkg install nodejs` (butuh Node 22+).
- **Halaman `chrome-extension://... is blocked` / `This page has been blocked by Chromium` (`ERR_BLOCKED_BY_CLIENT`) saat `bash start.sh`**: itu tab Dashboard/Popup yang dibuka memakai Extension ID tebakan dari path; Chromium di proot/HP bisa memakai ID berbeda. Launcher & CLI terbaru mendeteksi ID ekstensi asli dari Chromium (CDP), jadi tab dibuka dengan ID yang benar. Update file mobile lalu jalankan ulang:
  ```bash
  cd ~/tuntasin-hp
  git pull --ff-only          # atau: ./tuntasin update
  bash stop.sh
  bash start.sh               # mode layar: tab Dashboard & Popup harus terbuka normal
  ```
  Jika tetap muncul peringatan `ekstensi Tuntasin belum terdeteksi termuat`: di jendela Chromium buka `chrome://extensions` → aktifkan **Developer mode** → **Load unpacked** → pilih `/opt/tuntasin/ekstensi-tuntasin`, lalu tutup jendela dan jalankan `./tuntasin start`.
- **Headless: ekstensi tidak termuat**: cek `${PREFIX}/tmp/tuntasin-bg.log`; `./tuntasin doctor` menampilkan ID ekstensi asli yang terdeteksi. Sebagian build Chromium membatasi `--load-extension` di headless — jalankan mode layar `bash start.sh` sekali dan pastikan ekstensi ada di `chrome://extensions` (Load unpacked → `/opt/tuntasin/ekstensi-tuntasin`).
- **Headless: screenshot bukti / captcha sering gagal**: `captureVisibleTab` & Cloudflare Turnstile di headless
  belum tentu selancar mode layar; bila sering gagal, pakai mode layar dulu (`bash start.sh`) untuk sementara.
- **Error `rootfs proot-distro tidak ditemukan`**: `proot-distro` versi baru (≥5.x) menyimpan Debian di `.../proot-distro/containers/debian/rootfs` (versi lama: `.../installed-rootfs/debian`). Skrip terbaru sudah mendeteksi keduanya; pastikan repo sudah ter-update:
  ```bash
  cd ~/tuntasin-hp
  git pull --ff-only
  bash install.sh
  ```
  Jika Debian memang belum terpasang:
  ```bash
  proot-distro login debian -- echo OK   # kalau OK, Debian sudah ada
  proot-distro install debian            # kalau belum ada / gagal, ulangi saat koneksi stabil
  bash install.sh
  ```
  Untuk cek lokasi rootfs: `ls -la $PREFIX/var/lib/proot-distro/containers/debian $PREFIX/var/lib/proot-distro/installed-rootfs/debian`. Jika `proot-distro install debian` gagal terus: cek storage (`df -h $PREFIX`, butuh ruang kosong ±2 GB untuk rootfs + ±1 GB Chromium), matikan VPN, ganti jaringan, lalu ulangi.
- **Chromium error `Missing X server or $DISPLAY`**: X server Termux:X11 belum jalan/socket X11 tidak terhubung. Pastikan APK **Termux:X11** (F-Droid/GitHub) terpasang & aplikasinya bisa dibuka. `start.sh` terbaru menunggu socket X11 siap dan menambahkan `--shared-x11` untuk proot-distro ≥5.x. Coba:
  ```bash
  bash stop.sh
  bash start.sh
  ```
  Jika masih gagal lihat log: `cat $PREFIX/tmp/tuntasin-x11.log`. Error `Failed to connect to the bus ... dbus` biasanya hanya peringatan (bukan penyebab utama).
- **Log**: headless `${PREFIX}/tmp/tuntasin-bg.log`, monitor `${PREFIX}/tmp/tuntasin-monitor.log`.

## Catatan
- Folder `extension/` adalah salinan dari repo desktop `tuntasin` (disinkronkan tiap rilis) — jangan edit di sini.
- Lisensi **wajib** diaktivasi (input `ATLIC1...` lewat `./tuntasin license` atau halaman Aktivasi Lisensi).
- Ekstensi tetap membutuhkan interaksi manusia untuk login/captcha/verifikasi yang tidak bisa diotomatiskan.
- Performa & stabilitas di HP bergantung pada RAM, suhu, dan kebijakan baterai Android.
