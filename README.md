# Tuntasin Mobile (Versi HP) — Termux + Chromium (Android ARM64)

Ini adalah **repo terpisah untuk versi HP / Tuntasin Mobile**, tidak tercampur dengan versi ekstensi desktop:
- **Versi asli ekstensi Chrome (desktop):** `https://github.com/fataakromulmuttaqin/tuntasin` (branch `main`).
- **Versi HP (repo ini):** `https://github.com/fataakromulmuttaqin/tuntasin-mobile` — paket mandiri: skrip installer &
  launcher di root + salinan kode ekstensi Tuntasin di folder **`extension/`** (disinkronkan dari repo desktop).

Di HP, Termux menjalankan **Linux Debian ringan (proot-distro) + Chromium desktop ARM64 + layar virtual
Termux:X11**, lalu memuat folder `extension/` ke Chromium tersebut.

> Android Chrome tidak bisa memasang ekstensi Chrome, jadi versi HP memakai Chromium desktop di dalam
> Termux. Ini bukan aplikasi Android native.

## Isi paket versi HP
| File | Fungsi |
|---|---|
| `install.sh` | Pasang proot-distro Debian + Chromium ARM64 + Openbox + Termux:X11 + font, lalu salin `extension/` & launcher ke Debian (`/opt/tuntasin/`). |
| `start.sh` | **Mode layar (X11)**: login pertama, aktivasi lisensi, ganti setelan popup, login ulang akun sosial. |
| `start-bg.sh` | **Mode harian headless**: Chromium `--headless=new` tanpa jendela/Termux:X11 + menyalakan Web Monitor/panel kontrol. |
| `stop.sh` | Hentikan Chromium (layar/headless), Termux:X11, monitor-server, wake-lock. |
| `update.sh` | `git pull --ff-only` lalu salin ulang `extension/` ke Debian. |
| `launch-chromium.sh` / `launch-chromium-bg.sh` | Launcher Chromium (dijalankan di dalam Debian oleh `start.sh` / `start-bg.sh`). |
| `extension/` | Kode ekstensi Tuntasin (sama dengan branch `main`; versi terlihat di `extension/version.json`). |

## Kebutuhan
- HP **Android ARM64** (64-bit), **RAM 6–8 GB** disarankan (minimum 6 GB), storage kosong **±4–5 GB**.
- **Termux** dari F-Droid atau GitHub Releases (jangan versi Play Store yang sudah usang).
- Aplikasi **Termux:X11** (APK dari F-Droid atau GitHub `termux/termux-x11`).
- Koneksi internet (unduhan pertama ±500–800 MB).
- Matikan **optimasi baterai** untuk Termux dan Termux:X11 (Setelan Android → Aplikasi → Baterai → Tanpa batas).
- Charger terpasang saat bot jalan (boros baterai).

## Instalasi step-by-step (sekali saja)
> Repo ini **publik** — perintah `git clone` di bawah bisa langsung dijalankan tanpa login GitHub.

1. Pasang **Termux** dan **Termux:X11** (APK dari F-Droid/GitHub), lalu matikan optimasi baterai keduanya.
2. Buka Termux, jalankan:
   ```bash
   pkg update -y && pkg upgrade -y
   pkg install -y git
   git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp
   cd ~/tuntasin-hp
   bash install.sh
   ```
   Installer akan (otomatis, sekali saja):
   - install `proot-distro`, `nodejs`, `termux-x11` di Termux,
   - install **Debian** di proot-distro,
   - install **Chromium ARM64, Openbox, font** di dalam Debian,
   - menyalin `extension/` ke `/opt/tuntasin/ekstensi-tuntasin` + launcher ke `/opt/tuntasin/`.
3. Jalankan mode layar untuk login & aktivasi lisensi:
   ```bash
   bash start.sh
   ```
4. Di jendela **Termux:X11** yang terbuka, Chromium membuka halaman **Aktivasi Lisensi**:
   - Tempel **License Key** (format `ATLIC1...`) di kolom lisensi, lalu klik **Aktifkan Lisensi**.
   - **Lisensi wajib aktif**: tanpa lisensi valid, tombol **Mulai bot** ditolak (`Lisensi belum aktif`) dan
     bot tidak akan berjalan di mode headless.
5. Masih di Chromium dalam Termux:X11, login ke **PR.Social**, **FoxiGrow**, dan **TurboAbonnes**, lalu
   login ke akun sosial yang mau dikerjakan (Instagram, TikTok, YouTube, X/Twitter, Telegram, dll.).
   Sesi tersimpan permanen di profil Chromium dalam Debian.
6. Buka tab **Dashboard/Popup** Tuntasin → atur setelan → aktifkan **Web Monitor** (Setelan → Web Monitor) →
   klik **Mulai bot**.
7. Setelah login & lisensi beres, untuk pemakaian harian tanpa jendela:
   ```bash
   bash stop.sh
   bash start-bg.sh
   ```
   lalu buka panel kontrol di Chrome HP: `http://127.0.0.1:8787/control`.

## Login pertama, lisensi & setelan (mode layar)
```bash
bash start.sh
```
1. Termux menyalakan wake-lock dan Termux:X11 (display `:0`); aplikasi Termux:X11 terbuka.
2. Di dalam Debian, Openbox + Chromium dijalankan dengan profil persisten
   `/root/.config/tuntasin-chromium`, memuat ekstensi Tuntasin, lalu membuka tab **Dashboard** dan **Popup**.
3. Di Chromium dalam Termux:X11:
   - **Aktivasi lisensi (wajib):** halaman **Aktivasi Lisensi** terbuka otomatis saat instalasi pertama
     (kalau tidak, buka dari ikon ekstensi Tuntasin atau `chrome://extensions` → Tuntasin → opsi/extension page).
     Tempel **License Key** `ATLIC1...` di kolom input lisensi lalu klik **Aktifkan Lisensi**. Status lisensi
     tampil di popup & dashboard; bot tidak mau mulai bila lisensi belum/tidak valid.
   - Login ke **PR.Social**, **FoxiGrow**, dan **TurboAbonnes**.
   - Login ke akun sosial yang mau dikerjakan (Instagram, TikTok, YouTube, X/Twitter, Telegram, dll.)
     di tab browser yang sama — sesi tersimpan permanen di profil Chromium dalam Debian.
   - Buka tab Dashboard/Popup Tuntasin, atur setelan, **aktifkan Web Monitor** di Setelan, lalu klik **Mulai bot**.

> Kalau tab `chrome-extension://...` tidak terbuka otomatis (ID ekstensi bisa berbeda di sebagian build
> Chromium): buka `chrome://extensions` → aktifkan **Developer mode** → **Load unpacked** →
> pilih `/opt/tuntasin/ekstensi-tuntasin` (di dialog file X11 tekan `Ctrl+L` lalu ketik path itu).
> Setelah itu klik ikon Tuntasin di toolbar Chromium atau buka URL ekstensinya.

## Mode harian tanpa jendela browser (headless) — disarankan
Setelah login pertama & Web Monitor diaktifkan, pemakaian harian **tidak perlu membuka Termux:X11 / jendela
Chromium**:

```bash
cd ~/tuntasin-hp
bash start-bg.sh
```

- Menjalankan **Chromium `--headless=new`** di dalam Debian dengan **profil yang sama**
  (`/root/.config/tuntasin-chromium`) dan ekstensi Tuntasin yang sama — tanpa X11, lebih hemat RAM & baterai.
- Sekaligus menyalakan **Web Monitor + panel kontrol** di `http://127.0.0.1:8787`.
- Buka di **Chrome HP biasa** (bukan di Termux):
  - **Panel kontrol:** `http://127.0.0.1:8787/control` — tombol **▶ Mulai bot** / **■ Hentikan bot** + status & log singkat.
  - **Dashboard lengkap:** `http://127.0.0.1:8787/`
- Tombol panel kontrol bekerja bila **Web Monitor aktif di popup Tuntasin** (Setelan → Web Monitor; aktifkan
  sekali saat mode layar). Saat bot sedang berhenti, perintah "Mulai" diproses ≤ 1 menit (polling alarm).
- Log headless: `${PREFIX}/tmp/tuntasin-bg.log`, log monitor: `${PREFIX}/tmp/tuntasin-monitor.log`.
- Mode layar (`start.sh`) tetap dipakai bila perlu **login akun baru / sesi habis / ganti setelan popup**.
  Jangan jalankan `start.sh` dan `start-bg.sh` bersamaan (profil Chromium sama → terkunci).

## Menghentikan
```bash
bash stop.sh
```
Perintah ini mematikan Chromium (mode layar maupun headless), Termux:X11, monitor-server, dan wake-lock.

## Update ke versi terbaru
```bash
cd ~/tuntasin-hp
bash update.sh
bash stop.sh
bash start-bg.sh   # atau bash start.sh untuk mode layar
```
`update.sh` menjalankan `git pull --ff-only` di repo `tuntasin-mobile` lalu menyalin ulang `extension/` ke dalam
Debian. Kode ekstensi di `extension/` disinkronkan dari repo desktop `tuntasin` setiap rilis.

## Tips & troubleshooting
- **Layar mati / bot berhenti**: pastikan optimasi baterai Termux & Termux:X11 dimatikan, izin notifikasi
  aktif, wake-lock menyala, dan jangan swipe-keluar Termux/Termux:X11 dari daftar aplikasi terbaru.
  Beberapa merek HP (Xiaomi/Oppo/Vivo/Samsung) punya pengaturan tambahan "Autostart / background activity"
  — izinkan untuk kedua aplikasi.
- **Termux:X11 hitam / tidak muncul**: cek log `${PREFIX}/tmp/tuntasin-x11.log`, pastikan APK Termux:X11
  terpasang, lalu jalankan ulang `start.sh`.
- **Chromium lambat / berat**: wajar pada proot tanpa GPU. Tutup tab lain, kurangi mode aktif
  (mis. jalankan PR.Social saja), pastikan charger terpasang; gunakan mode headless untuk harian.
- **Pop-up / dialog tidak terlihat**: di jendela kecil Termux:X11, gunakan tombol maximize/gesture zoom;
  dashboard bersifat responsif.
- **Notifikasi desktop Linux tidak muncul**: tidak masalah — log, Web Monitor (`http://127.0.0.1:8787` di
  HP), dan laporan Telegram tetap berjalan.
- **Login akun sosial diminta ulang**: lakukan login manual sekali di Chromium dalam Termux (mode layar);
  jangan hapus folder profil `/root/.config/tuntasin-chromium`.
- **Mau reset total**: hapus profil (`proot-distro login debian -- rm -rf /root/.config/tuntasin-chromium`)
  lalu jalankan `bash install.sh` bila perlu.
- **Headless: ekstensi tidak termuat / halaman chrome-extension kosong**: cek `${PREFIX}/tmp/tuntasin-bg.log`;
  beberapa build Chromium membatasi `--load-extension` di headless — sebagai alternatif jalankan mode layar
  (`start.sh`) sekali dan pastikan ekstensi muncul di `chrome://extensions`.
- **Headless: screenshot bukti / captcha gagal**: `captureVisibleTab` & Cloudflare Turnstile di mode headless
  belum tentu selancar mode layar. Jika task yang butuh screenshot/captcha sering gagal di headless, jalankan
  mode layar (`start.sh`) untuk sementara.
- **Lisensi belum aktif / ditolak**: jalankan `bash start.sh` (mode layar) → tempel License Key `ATLIC1...`
  di halaman **Aktivasi Lisensi** → klik **Aktifkan Lisensi**. Pastikan HP terhubung internet saat aktivasi
  pertama (lisensi juga membaca jam internet). Tanpa lisensi valid, bot tidak bisa dimulai.
- **Panel kontrol tidak merespons / 403**: pastikan `node` terpasang di Termux (`pkg install nodejs`), Web Monitor
  aktif di popup Tuntasin, dan bila kamu menyetel `MONITOR_TOKEN` di server, buka panel dengan `?token=...`.

## Catatan
- Folder `extension/` adalah salinan kode dari repo desktop `tuntasin`; jangan edit langsung di repo ini —
  perubahan dilakukan di repo desktop lalu disinkronkan ke sini.
- Ekstensi tetap membutuhkan interaksi manusia untuk login/captcha/verifikasi yang tidak bisa diotomatiskan.
- Performa dan stabilitas di HP bergantung pada RAM, suhu, dan kebijakan baterai Android; selalu pantau
  beberapa menit pertama setelah `start.sh` / `start-bg.sh`.
