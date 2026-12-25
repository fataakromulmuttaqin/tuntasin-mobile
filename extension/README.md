# Tuntasin — Bot Tugas Otomatis PR.Social

Ekstensi Chrome/Chromium (Manifest V3) untuk mengerjakan task PR.Social secara otomatis di banyak jaringan: Instagram, TikTok, YouTube, Telegram, GitHub, X/Twitter, dan jaringan lain via handler generik.

Versi saat ini: **v2.44.7**

## Fitur utama

- **Mode TurboAbonnes (`https://app.turboabonnes.com/tasks`)**: tab ke-3 di popup dengan ringkasan + setelan sendiri (`settings.turbo`). Bot mengerjakan task desk Livewire TurboAbonnes memakai tab `app.turboabonnes.com` yang sudah login: scan daftar task (halaman 1–4) → pilih kandidat sesuai jenis tugas (**hanya Follow/Subscribe, Like, Komentar** — 3 switch) & jaringan (**hanya TikTok, YouTube, Facebook, Instagram** — 4 switch) + pagu per platform + filter reward minimal → `select(id)` → buka target & jalankan aksi (handler `cs-actions.js`) → **Check my follow** (verifikasi otomatis, tanpa screenshot) atau upload screenshot + **Send for review** (Facebook follow & task komentar). Task auto-check TikTok memakai cooldown `ready_at` per `tiktok:follow`; gate TikTok like (`likesInvite`, syarat "Liked videos = Everyone") ditutup otomatis dan task like TikTok dilewati. Tab **TurboAbonnes** menampilkan **Saldo** (EUR dari Wallet TurboAbonnes), **Dalam tinjauan**, **Hari ini**, **Total**, **Task**, **Sesi**, **Harian** (`x / 200`), status Wallet (terkunci sisa task approved / payout address / gate likes), **Riwayat saldo**, ticker task, hitung mundur jeda, dan catatan `[TurboAbonnes]`.
- **Tiga mode jalan bersamaan**: PR.Social, FoxiGrow, dan TurboAbonnes punya switch on/off **independen** di banner masing-masing tab (switch mode di tab **Setelan** sudah dihapus sejak v2.19.0 — Setelan berisi **Mode cepat** (opsional), Jam tidur, Web Monitor, dan Laporan Telegram; minimal satu mode aktif, semua switch banner sinkron). Bot memakai satu orkestrator `loop` yang bergiliran adil (`modeCursor`) menjalankan semua mode yang aktif — bisa 1, 2, atau ketiganya sekaligus — dan memanggil auto-withdraw untuk tiap mode aktif setiap putaran. Jeda khusus mode (gate/sesi FoxiGrow, sesi PR.Social) hanya menjeda mode itu saat multi-mode; jam tidur dan jeda keamanan tetap global. Data tiap mode tetap terpisah: profil setelan, statistik sesi, riwayat, ticker, catatan (`logsPrs`/`logsFoxi`/`logsTurbo`), dan kotak jeda sendiri.
- **Mode FoxiGrow (`foxigrow.com/dashboard`)**: popup punya 4 tab — **PR Social**, **FoxiGrow**, **TurboAbonnes**, dan **Setelan**. Tiap mode punya ringkasan + setelan sendiri yang tersimpan terpisah (`settings.prs`, `settings.foxi` & `settings.turbo`): jenis tugas, sosmed aktif (PR Social: 33 jaringan + Lainnya; **FoxiGrow: hanya 10 jaringan yang didukung** — Telegram, X (Twitter), Instagram, Facebook, GitHub, Binance Square, TikTok, YouTube, Reddit, LinkedIn), pagu per platform, filter reward minimal, plus tarik saldo otomatis khusus PR.Social. **Default setelan FoxiGrow disamakan dengan PR Social sesuai kaidah human behaviour**: IG Follow 12/100, TikTok Follow 10/100, YouTube/Telegram/Lainnya Follow 11/150, X Follow 4/30, Like 5/40, Komentar 2/15, View 15/70, Other 3/25 (jam/hari); semua jenis tugas & jaringan aktif. Switch per jaringan FoxiGrow ikut menyimpan `binance_square`, dan baris pagu **Lainnya** mencakup Facebook, GitHub, Binance Square, Reddit, LinkedIn. **Switch on/off mode ada di banner tab PR Social, tab FoxiGrow, dan tab TurboAbonnes** (independen; tab Setelan tidak memuat switch mode): nyalakan 1, 2, atau ketiganya agar bot mengerjakan tugas dari mode yang aktif secara bergiliran; menekan **Mulai bot** dari tab mode langsung memastikan mode tersebut aktif (tab aktif diberi titik merah). Saat mode FoxiGrow aktif, bot membaca quest dari API internal FoxiGrow memakai tab `foxigrow.com/dashboard` yang sudah login, klaim quest (`claim?g=1`), mengambil `targetUrl` + timer `verifyDelay`/`slotExpiresAt`, menjalankan aksi di halaman target memakai handler `cs-actions.js` yang sama (X/Twitter, TikTok, YouTube, Telegram, Reddit/generic), lalu verify otomatis (`/quests/{id}/submit`) dengan throttle 10 dtk & retry sampai slot habis. Mendukung komentar positif (pakai `assignedContent` bila ada, atau template positif ≥5 kata), task MANUAL/CUSTOM_TASK dengan screenshot + upload (`/upload/image`) + `proofField`, quest multi-step (`/progress` + `/submit-step`, proof TEXT/LINK/IMAGE, jeda `unlockAt`/`cooldownSeconds`), serta penanganan captcha/bind/limit/drip/trust-score. **Reddit warm-up guard (panduan `order.foxigrow.com/guides/reddit-account-warmup`)**: status akun Reddit (`/api/v1/social-account/REDDIT/status`) dibaca untuk mengetahui karma, umur akun, kualitas/CQS, dan status banned/filtered. Quest Reddit dibatasi otomatis per fase — **Lurk** (umur <3 hari: hanya upvote maks 3/hari), **Probe** (umur <14 hari atau karma <100: upvote 5, join 2, komentar 3, lainnya 0 per hari), **Growing** (umur <30 hari / karma <300 / comment karma <100: upvote 8, join 3, komentar 5, lainnya 1), **Established** (30+ hari, 300+ karma, 100+ comment karma: pagu normal). Komentar Reddit memakai 12 template natural 2 kalimat tanpa link/promosi dan dijeda minimal 10 menit; akun yang belum bind/dibatasi/difilter → semua quest Reddit dilewati. Data tiap mode terpisah total: tab **FoxiGrow** membaca saldo, pendapatan, riwayat saldo, ticker quest, catatan `[FoxiGrow]`, dan statistik sesi dari **FoxiGrow** (`GET /api/v1/payout/balance`, `/payout/rewards/all`, `/payout/history` via `foxigrow.com` — butuh header `Authorization: Bearer` dari `localStorage.questwall_token`), sedangkan tab **PR Social** tetap membaca data PR.Social saja. Setelan global (berlaku semua mode): mode bot, jam tidur, Web Monitor, Laporan Telegram. Log FoxiGrow diberi prefix `[FoxiGrow]`.
- Engine multi-jaringan (`sw.js`): memilih task berdasarkan reward, kuota individual per platform, cooldown, jeda pacing, dan dukungan handler.
- Handler DOM (`cs-actions.js`): follow, like, comment (termasuk Draft.js TikTok), subscribe YouTube, share TikTok, Telegram join/request/start, GitHub star/fork/follow (**star** mendukung link langsung ke repo maupun link profil — bot memilih 1 repo publik lalu membuka halaman repo itu dan klik Star), X/Twitter follow/like/repost, Discord join, MAX join/request/start bot, Pinterest follow, Mastodon follow, dll.
- Jaringan baru didukung: **Discord** (join server), **MAX / max.ru** (join / request bergabung channel & start bot), **Pinterest** (follow), **Mastodon** (follow), **X/Twitter**, **GitHub** (follow & star), **Facebook** (handler generik). Preflight login tersedia untuk tiap jaringan dan hanya berjalan saat ada task tersedia.
- Catatan MAX: task MAX diarahkan otomatis dari `max.ru/...` ke `web.max.ru/...`; web MAX harus sudah login manual (QR/nomor HP) di browser yang dipakai bot. Aksi **`request`** (minta bergabung / request to join, termasuk alias `join_request`, `request_join`, `request_to_join`, `send_request`, `request_access`) diperlakukan setara `join` dan masuk kuota Follow — tombol **Request / Request to join / Send request / Запросить доступ / Отправить запрос / Подать заявку / minta bergabung** diklik otomatis, dialog konfirmasi ditangani, dan status **Requested / Request sent / Заявка отправлена** dianggap sukses (menunggu persetujuan admin channel). Aksi `join` di MAX juga otomatis memakai tombol Request bila tombol Join/Subscribe tidak ada.
- Keamanan akun: batas aman per platform (IG Follow 12/jam, TikTok Follow 10/jam, dll), pacing merata sesuai kuota per jam dengan jitter manusiawi, jeda minimum antar aksi lintas jenis per jaringan, istirahat berkala 4-16 menit, trap skip bertingkat, deteksi limit/captcha/login. **Mode cepat** (opsional, default nonaktif) hanya menaikkan pagu like/view dalam batas aman & mempersingkat istirahat menjadi 2-4 menit; pagu follow/komentar dan jeda keamanan tetap. **Prioritas nilai besar** (opsional per mode) mendeteksi task bernominal ≥ ambang lalu mendahulukannya tanpa melewati filter keamanan.
- Deteksi pembatasan aktivitas universal: membaca dialog/toast/alert/banner/heading/halaman error (ID/EN/RU) sebelum & sesudah aksi + HTTP 429 dari API platform; platform yang dibatasi dijeda 60–72 menit lalu otomatis lanjut (eskalasi 2x/4x bila berulang dalam 24 jam, mengikuti waktu tunggu bila disebut), pacing diperlambat 24 jam, dan bila 3 platform berbeda dibatasi dalam 30 menit seluruh bot dijeda keamanan minimal 1 jam.
- **Auto tarik saldo PR.Social** (default **aktif** sejak v2.18.0; bisa dimatikan): di tab PR Social → Tarik saldo ada switch + threshold (default $0.50). Hanya berjalan saat mode PR.Social aktif & bot berjalan; bot otomatis mendeteksi metode & alamat pembayaran yang terdaftar di akun PR.Social (prioritas metode terakhir dipakai → USDT BEP20 → minimum terendah; mendukung USDT BEP20, USDT TON, TRX, GRAM TON, USDT TRC20, kartu bank RUB). Bila saldo tersedia ≥ threshold & minimum metode, bot menarik seluruh saldo tersedia (floor 2 desimal), memantau status hold 5 menit → antrean → paid tanpa submit ganda, dan retry otomatis maks 2× (jeda 15 menit) bila ditolak/dibatalkan. Log + notifikasi untuk setiap tahap.
- **Auto tarik saldo FoxiGrow** (default **aktif**): tab FoxiGrow → Tarik saldo — switch + threshold minimal **$2** (mengikuti minimum API `GET /api/v1/payout/balance`) + **alamat USDT BEP20** (`0x...` 40 hex). Saat mode FoxiGrow aktif, bot refresh saldo lalu memanggil `POST /api/v1/payout/withdraw` `{asset:"USDT", amount, toAddress}` bila saldo USDT ≥ threshold dan tidak ada penarikan PENDING; amount dibulatkan ke bawah 3 desimal. Alamat kosong/tidak valid → penarikan ditunda + notifikasi. Fee 5% bila penarikan < $5 (info dari API).
- **Auto tarik saldo TurboAbonnes** (default **aktif**): tab TurboAbonnes → Tarik saldo — switch + threshold default **€0,10** (minimal €0,10) + kolom opsional **kode email withdraw**. Bot membaca Wallet TurboAbonnes lalu menjalankan sheet Withdraw (amount → kode email → sent) bila saldo ≥ threshold. Penarikan resmi TurboAbonnes baru terbuka setelah **20 task approved**, butuh **payout address** tersimpan di Wallet (penambahan alamat butuh kode email), dan langkah verifikasi **kode email**; bila kode belum diisi bot berhenti di langkah kode + notifikasi, lalu lanjut otomatis setelah kode diisi di Setelan.
- **Auto retake screenshot**: screenshot bukti diambil **full-page/full-screen** lewat `chrome.debugger` (fallback maximize + `captureVisibleTab`), lalu hasilnya divalidasi (format, ukuran, dan deteksi gambar kosong/seragam via OffscreenCanvas). Jika gagal/kosong, bot otomatis mengambil ulang hingga 2 kali (maks 3 percobaan) dengan jeda aman ±2–3,5 detik; berlaku untuk bukti task reguler, Premium, FoxiGrow, dan TurboAbonnes. Jika tetap gagal, task dibatalkan/dilewati seperti sebelumnya.
- **Pagu khusus X (Twitter)**: baris **X (Twitter)** sendiri di Setelan → Pagu per platform (terpisah dari **Lainnya**), dengan kuota jam/hari untuk Follow, Like, Komentar, View, dan Save/Share/Repost. Default aman X: Follow 4/30, Like 5/40, Komentar 2/15, View 15/70, Other 3/25 (jam/hari); plafon 8/60, 10/60, 4/25, 30/150, 6/40. Kuota, pacing, dan riwayat aksi X tidak lagi berbagi hitungan dengan Facebook/Threads/GitHub dll.
- **Switch per sosial media**: di Setelan → **Sosmed aktif** ada 33 switch per jaringan (Instagram, TikTok, YouTube, Telegram, X/Twitter, Facebook, Threads, LinkedIn, Discord, GitHub, Pinterest, Mastodon, MAX, Reddit, Snapchat, Twitch, Kick, SoundCloud, Spotify, Bluesky, VK, OK, Dzen, Bilibili, Rumble, Clapper, Quora, Likee, Lemon8, Jaco, Kwai, Vimeo, Website) + **Lainnya**, semua default aktif. Jaringan yang dimatikan otomatis dilewati bot untuk semua task (reguler, coba ulang order gagal, preflight login, kuota individual, dan task Premium di-skip/cancel otomatis). Minimal satu jaringan harus aktif; pengaturan terkunci saat bot berjalan/jeda; pengaturan lama (`networks.other=false`) dimigrasikan otomatis.
- **Jam tidur opsional (WIB)** di Setelan: default nonaktif, rentang default 23:00–04:30 WIB, bisa dicustom; bot menjeda otomatis selama rentang tersebut lalu lanjut sendiri (hitung mundur tampil di popup/dashboard).
- **Laporan pendapatan Telegram** (Setelan → Laporan Telegram): kirim ringkasan pendapatan **PR.Social (USD), FoxiGrow (USDT + FG Coin + check-in), dan TurboAbonnes (EUR + dalam tinjauan + progres withdraw + tugas harian)** ke chat Telegram. Aktif default bila token & chat ID tersedia; dikirim otomatis sesuai interval (default 60 menit) saat bot berjalan, saat bot dimulai, dan tombol **Kirim laporan sekarang**. Token/chat ID bisa dari `telegram-config.json` (lokal, di-ignore git; contoh di `telegram-config.example.json`) atau diisi lewat Setelan (disimpan di storage lokal, ditampilkan tersamar). Notifikasi opsional kejadian penting: auto-withdraw dan jeda otomatis (captcha FoxiGrow / aksi gagal berulang).
- **Skip cepat link invalid / HTTP 403**: status HTTP main_frame (400/401/403/404/410/451), URL invalid, atau error navigasi permanen (DNS/sertifikat/diblokir) → task langsung dibatalkan & dilewati, bot lanjut tugas berikutnya tanpa reload/SPA fallback; task Premium juga.
- Ukuran font UI dinaikkan ±2–3 px di popup, dashboard, dan halaman lisensi.
- Popup ringan ditangani otomatis tanpa menunggu user: cookie consent (Reject all/Only essential, fallback Accept all), prompt notifikasi (Not now/No thanks/tutup), prompt open-in-app (Continue in browser/Stay on web/Not now), info/OK ringan, tombol tutup (×/Close/Tutup/Escape). Login wall tidak ditutup paksa; popup pembatasan tetap memicu jeda platform. Semua tab task (termasuk tab tambahan dari `target=_blank`/`window.open`) selalu ditutup setelah selesai/dibatalkan.
- Sinkronisasi PR.Social: `GET /api/cabinet/my-tasks` untuk pendapatan hari ini/total, status review, dan rekonsiliasi `pendingReview`.
- Deteksi penolakan & coba ulang aman: notifikasi `task_not_confirmed` + baris `rejected` dibaca untuk mengetahui alasan penolakan; target yang ditolak diprioritaskan lagi saat muncul di daftar task (maks 2 percobaan) tanpa melewati kuota, cooldown, atau pacing.
- Retry semua tugas gagal: seluruh riwayat `rejected` dari halaman Tugas Saya disinkronkan (semua halaman) dan tugasnya dijalankan ulang langsung seperti tombol **Coba lagi** PR.Social (`POST /api/tasks/{order_id}/start`) — maks 5 percobaan lokal per order (sama dengan batas PR.Social), tetap lewat kuota/pacing/cooldown, dan captcha/login tidak mengurangi jatah percobaan.
- Task Premium aman: bot tidak berhenti saat ada task Premium in-progress; jenis sederhana (follow/subscribe/like/star/repost 1 screenshot) dicoba dikerjakan dan dikirim lewat `/api/premium/submit/{tc}`, sisanya (laporan, ulasan, instalasi aplikasi, marketplace, dll.) dibatalkan otomatis lalu bot lanjut ke task biasa.
- Popup **Tuntasin**: tab Ringkasan/Setelan, stempel status JALAN/JEDA/SIAGA/LIMIT, ticker task, baris platform dengan akun tertaut, catatan log, pagu per platform, filter reward, Web Monitor.
- Dashboard **Buku Besar / Monitor 3 platform**: tema kertas/ledger Tuntasin — stempel status global, **chip status 3 platform** (PR.Social/FoxiGrow/TurboAbonnes: NONAKTIF/SIAGA/AKTIF/BEKERJA/JEDA/JEDA TIDUR/JEDA AMAN), panel **Saldo & Pendapatan** per platform (USD PR.Social, USDT+FG FoxiGrow, EUR TurboAbonnes), **kartu Status 3 Platform** (status, saldo, hari ini/total, task sesi, kuota/Reddit/status wallet, error, auto-withdraw, task berjalan, penjelasan fungsi & aturan auto-withdraw masing-masing), **Alur Kerja 6 fase** dengan label mengikuti mode yang sedang dikerjakan, **Catatan Aktivitas** dengan filter platform + Perlu perhatian per platform, **Penyetelan Cepat khusus PR.Social** (dilabeli jelas), log developer, tautan ke Tasks/Wallet tiap platform, dan kontrol mulai/hentikan.
- Cek update dari repo privat GitHub (lihat bagian Update).
- **Lisensi Ed25519 offline** (`license-core.js`, `license.html`, `license.js`, `license.css`): format `ATLIC1.…` dengan public key yang sama seperti RX-78 Alpha Trade / Alpha-Trade. Instalasi baru otomatis membuka halaman aktivasi; popup, dashboard, dan service worker terkunci sampai License Key valid (LIFETIME atau berbatas waktu) dimasukkan. Dilengkapi penjaga jam (waktu internet + High-Water Mark HMAC) agar masa berlaku tidak bisa diakali dengan memundurkan jam PC. **Masa aktif lisensi ditampilkan langsung di popup (strip lisensi di dock) dan dashboard (badge header + footer)**: LIFETIME atau sisa hari/jam beserta tanggal berakhir, dengan peringatan merah bila sisa ≤ 3 hari.

## Dua versi di repo terpisah
- **Versi asli — ekstensi desktop** (repo ini: `https://github.com/fataakromulmuttaqin/tuntasin`, branch `main`):
  muat folder ini di `chrome://extensions` (Load unpacked) atau pasang dari rilis ekstensi.
  Semua file di root repo ini adalah ekstensi Chrome MV3.
- **Versi HP — Tuntasin Mobile (Termux)** ada di **repo terpisah**
  `https://github.com/fataakromulmuttaqin/tuntasin-mobile` sebagai paket mandiri
  (installer + salinan `extension/` + panduan, tidak tercampur file desktop):

  ```bash
  git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp
  cd ~/tuntasin-hp
  bash install.sh        # sekali: Debian proot + Chromium ARM64 + Termux:X11
  bash start.sh          # mode layar: login pertama, lisensi, aktifkan Web Monitor di popup
  bash start-bg.sh       # harian: headless (tanpa jendela browser) + panel kontrol http://127.0.0.1:8787/control
  ```
  Kebutuhan HP: Android ARM64, RAM 6–8 GB, storage ±4–5 GB. Detail & troubleshooting ada di `README.md`
  repo `tuntasin-mobile`.
- Perubahan kode ekstensi di repo ini disinkronkan ke `extension/` di repo `tuntasin-mobile` saat rilis.
- Panel kontrol lokal `http://127.0.0.1:8787/control` (tombol Mulai/Hentikan bot) tersedia di kedua versi:
  di desktop jalankan `node monitor-server.mjs` lalu buka URL tersebut; tombol bekerja bila Web Monitor aktif di popup.

## Riwayat update sejak v2.7.0

Ringkasan perubahan dari **v2.7.0** (deteksi penolakan + coba ulang aman) sampai **v2.44.7**:

### v2.8.0 — v2.8.1: Retry semua tugas gagal
- Bot menyinkronkan seluruh riwayat tugas berstatus `rejected` dari PR.Social (semua halaman `/api/cabinet/my-tasks/list?src=site&st=rejected`) dan mencoba ulang langsung seperti tombol **Coba lagi** (`POST /api/tasks/{order_id}/start`).
- Antrean diproses otomatis dengan **maks 2 percobaan lokal per order** (PR.Social mengizinkan sampai 5), tetap mematuhi kuota per platform, cooldown, pacing, trap skip, dan filter reward minimal. Error permanen ditutup dari antrean; captcha/login/verifikasi manual tidak membakar jatah percobaan.
- Jeda aman antar percobaan coba ulang; perbaikan deteksi tombol Share TikTok (halaman video & profil).

### v2.9.0 — v2.9.2: Jaringan baru & task Premium aman
- Dukungan jaringan baru: **Discord** (join server), **MAX / max.ru** (join channel & start bot; perlu login manual `web.max.ru`), **Pinterest** (follow), **Mastodon** (follow), **X/Twitter**, **GitHub** (follow & star), **Facebook** (handler generik), plus preflight login per jaringan.
- Bukti **Pinterest Follow** menampilkan identitas akun (menu akun dibuka sebelum screenshot); sukses hanya bila tombol benar-benar berubah menjadi Mengikuti/Following.
- **Task Premium tidak menghentikan bot**: jenis sederhana (follow/subscribe/like/star/repost 1 screenshot) dicoba dan dikirim ke endpoint Premium resmi; jenis lain/butuh manual/gagal dibatalkan otomatis lalu bot lanjut ke task biasa.

### v2.10.0 — v2.11.1: Lisensi Ed25519 & masa aktif
- **Lisensi Ed25519 offline** format `ATLIC1.…` dengan public key sama seperti RX-78 Alpha Trade / Alpha-Trade; halaman **Aktivasi Lisensi** otomatis terbuka untuk instalasi baru; popup, dashboard, dan service worker terkunci tanpa lisensi valid.
- Penjaga jam: waktu internet + High-Water Mark HMAC (dua salinan) mendeteksi jam PC dimundurkan; mendukung LIFETIME maupun batas tanggal.
- **Masa aktif lisensi tampil live** di strip dock popup, badge + footer dashboard, dan panel halaman aktivasi (sisa hari/jam/menit, peringatan merah bila sisa ≤ 3 hari).

### v2.11.0: Perilaku manusiawi & deteksi pembatasan universal
- **Jeda antar aksi lintas jenis per jaringan** (25–250 detik dengan jitter acak; jaringan ketat seperti X, Instagram, TikTok, Facebook, Threads lebih pelan) dan **istirahat berkala 4–16 menit** setiap 8–15 aksi atau 32–60 menit kerja.
- **Pacing per platform+bucket** lebih bervariasi (jitter 0.78×–1.52×, minimal 45 detik, jeda ekstra sesekali) + perlambatan otomatis 24 jam setelah pembatasan.
- **Deteksi pembatasan aktivitas universal** di semua platform: dialog, toast, alert, banner, heading, halaman error/challenge (Indonesia/Inggris/Rusia), plus HTTP 429 API — dicek sebelum & sesudah aksi.
- Platform yang dibatasi dijeda **60–72 menit** (eskalasi 2×/4× bila berulang dalam 24 jam, mengikuti waktu tunggu bila disebut), jaringan lain tetap jalan; **jeda keamanan total minimal 1 jam** bila 3 platform berbeda dibatasi dalam 30 menit; captcha/verifikasi manual dijeda 60 menit lalu lanjut otomatis.

### v2.12.0: Popup & tab task beres otomatis
- **Popup ringan ditangani bot sendiri tanpa menunggu user**: cookie consent, prompt notifikasi, open-in-app, info/OK, dan tombol tutup (×/Close/Tutup/Escape); tombol target dicoba ulang sekali setelah popup ditutup.
- Login wall/OAuth tidak ditutup paksa; popup pembatasan aktivitas tetap memicu jeda platform.
- **Semua tab task selalu ditutup** setelah selesai/gagal/dibatalkan, termasuk tab tambahan dari `target=_blank`/`window.open`; tab sisa dibersihkan sebelum task baru dan saat bot mulai.

### v2.13.0 — v2.13.1: Jam tidur, font, skip cepat link invalid
- **Jam tidur opsional (WIB)**: default nonaktif, rentang default **23:00–04:30 WIB**, bisa dicustom (termasuk lewat tengah malam); bot jeda otomatis dengan hitung mundur lalu lanjut sendiri via alarm.
- **Font UI dinaikkan ±2–3 px** (popup, dashboard, halaman lisensi) dan popup memakai scroll internal maks 600px tanpa scrollbar horizontal.
- **Skip cepat link invalid / HTTP 403**: status HTTP main_frame 400/401/403/404/410/451, URL invalid, atau error navigasi permanen (DNS/sertifikat/diblokir) → task langsung dibatalkan & dilewati tanpa reload/SPA fallback; order invalid ditutup (`LINK_INVALID`) dan di-trap-skip 8 jam; error sementara tetap reload 1×; berlaku juga untuk task Premium.

### v2.14.0: Switch per sosial media
- Di **Setelan → Sosmed aktif** ada **33 switch per jaringan** + **Lainnya** (semua default aktif).
- Jaringan yang dimatikan otomatis dilewati untuk semua task: reguler, coba ulang order gagal, preflight login, kuota individual, dan task Premium (di-skip/cancel otomatis). Minimal satu jaringan harus aktif; pengaturan terkunci saat bot berjalan/jeda; pengaturan lama dimigrasikan otomatis.

### v2.15.0 — v2.15.1: Pagu khusus X & auto retake screenshot
- **Pagu khusus X (Twitter)** terpisah dari Lainnya: baris sendiri di **Setelan → Pagu per platform** dengan default aman Follow 4/30, Like 5/40, Komentar 2/15, View 15/70, Save/Share/Repost 3/25 (jam/hari); kuota, pacing, dan riwayat aksi X tidak lagi berbagi hitungan dengan Facebook/Threads/GitHub dll.
- **Auto retake screenshot**: hasil `captureVisibleTab` divalidasi (format, ukuran, deteksi gambar kosong/seragam via OffscreenCanvas); bila gagal/kosong bot mengambil ulang hingga 2× (maks 3 percobaan) dengan jeda aman ±2–3,5 detik. Berlaku untuk bukti task reguler dan Premium.

### v2.16.0 — v2.16.1: Auto tarik saldo PR.Social (opsional)
- **Default NONAKTIF**, hanya berjalan saat bot aktif: di **Setelan → Tarik saldo** ada switch + threshold default **$0.50** (bisa diubah 0.10–1000).
- Bot membaca dompet langsung (`GET /api/cabinet/wallet`), menarik **seluruh saldo tersedia** (floor 2 desimal) saat threshold & minimum metode tercapai, dengan idempotency key ke `POST /api/wallet/withdraw`, lalu memantau status **hold 5 menit → antrean → paid** tanpa submit ganda.
- **Deteksi otomatis metode & alamat pembayaran tersimpan tiap akun** (tidak ada alamat di-hardcode): USDT BEP20, USDT TON, TRX (Tron), GRAM (TON), USDT TRC20, dan kartu bank RUB (validasi Luhn, nomor disamarkan). Prioritas: metode terakhir dipakai → USDT BEP20 → minimum terendah; minimum & biaya tiap metode mengikuti aturan Dompet.
- Alamat belum ada/tidak valid/sedang direview/ditolak → penarikan ditunda + notifikasi, alamat tidak pernah diganti otomatis. Jika permintaan ditolak/dibatalkan, dana kembali ke saldo dan bot coba lagi otomatis maks **2×** (jeda 15 menit) lalu berhenti + notifikasi. Semua tahap tercatat di log & notifikasi.

### v2.16.2: Perbaikan task MAX "request" & GitHub star dari link profil
- **MAX — aksi `request` didukung** (termasuk alias `join_request`, `request_join`, `joinrequest`, `request_to_join`, `send_request`, `request_access`, `access_request`): dikenali setara `join` — masuk bucket/kuota **Follow** dan diarahkan ke handler join (berlaku di MAX & Telegram).
- **Handler MAX** kini mengenali tombol minta bergabung: *Request*, *Request to join*, *Request access*, *Send request*, *Ask to join*, *Запросить доступ*, *Отправить запрос*, *Подать заявку*, *Minta bergabung*, *Ajukan permintaan*, *Kirim permintaan* — selain tombol Join/Subscribe yang lama.
- Dialog konfirmasi permintaan (mis. "Отправить запрос?" / "Send request?") diklik otomatis; status **Requested / Request sent / Request pending / Заявка отправлена / Запрос отправлен / Menunggu persetujuan** dianggap sukses (task selesai & bukti dikirim, menunggu persetujuan admin channel).
- Tombol MAX dicari juga pada elemen ber-class `button`/`btn`/`tabindex` bila bukan elemen `<button>`; aksi `join` di MAX otomatis memakai tombol Request bila tombol Join/Subscribe tidak ada.
- Alias `request` juga ditangani tombolnya di Telegram (*Request to Join*, *Join request*, *Send request*).
- **GitHub star — link profil (tanpa repo):** jika link task hanya mengarah ke `github.com/<user>` (atau `/orgs/<org>`), bot memilih 1 repositori publik milik profil itu (utamakan non-fork & non-archive; repo yang sudah di-star dilewati bila ada kandidat lain), membuka halaman repo tersebut, lalu klik **Star** seperti biasa — screenshot bukti menampilkan halaman repo yang sudah di-star.
- **Aksi multi-langkah di `sw.js`**: content script bisa membalas `status: 'navigate'` + `navigateUrl`; SW membuka halaman lanjutan (tunggu load, cek error/HTTP), lalu menjalankan ulang aksi di halaman baru (maks. 2 lompatan). Dipakai GitHub star dari link profil; jika daftar repo tidak bisa diambil lewat fetch, SW membuka tab `?tab=repositories` dulu sebagai fallback.

### v2.17.0: Mode FoxiGrow (quest foxigrow.com/dashboard)
- **Switch "Mode FoxiGrow"** di Setelan → Sumber tugas (default nonaktif; aktif = quest FoxiGrow, nonaktif = PR.Social). Butuh login `foxigrow.com` di browser yang sama dan akun sosial yang sudah di-bind di FoxiGrow. Pengaturan terkunci saat bot berjalan.
- **Engine FoxiGrow di `sw.js`**: fetch daftar quest `/api/v1/quests` lewat tab dashboard yang login → filter (status, slot, platform aktif, kuota/pacing, jeda tipe, trap skip) → `POST /quests/{id}/claim?g=1` → ambil `targetUrl`/`subTaskTargets`, `verifyDelay`, `slotExpiresAt`, `assignedContent` → aksi DOM di halaman target (handler X/Twitter, TikTok, YouTube, Telegram, generic yang sudah ada) → `POST /quests/{id}/submit` untuk verify.
- **Timer & retry**: menghormati `verifyDelay`/`claimVerifyDelay` (fallback 60 dtk, cap slot−10 dtk) sebelum verify; throttle antar verify 10,5 dtk; respons `retryLater/notYet`/belum terdeteksi diulang otomatis sampai `slotExpiresAt` (sisa aman 8 dtk). Mapping proof: `twitter_follow/like/retweet/comment`, `tiktok_follow/like/repost/comment`, `telegram_channel/group`, `custom_task`.
- **Komentar positif**: task `COMMENT_TWITTER`/`COMMENT_TIKTOK` memakai teks `assignedContent` (content pool) bila tersedia; jika tidak, bot memilih template komentar positif ≥5 kata.
- **Task MANUAL / CUSTOM_TASK**: screenshot tab target (auto retake) → upload `/api/v1/upload/image` → submit `proof` (`custom_task`, `twitter_like` + `tweetLink`, dll.) + `proofImages` + `proofField` (link/text) → status `pendingReview` dicatat sebagai tugas terkirim.
- **Quest multi-step**: `GET /quests/{id}/progress` → normalisasi step (done/submitted/locked/unlockAt/deadline) → tunggu `unlockAt`/`nextUnlockAt` → aksi DOM bila step punya target → `POST /quests/{id}/submit-step` dengan proof `TEXT`/`LINK`/`IMAGE` (upload) sesuai `proofType`; step `VIDEO` dilewati (butuh manual).
- **Penanganan error/limit FoxiGrow**: `authExpired` (stop + notifikasi login), `requiresPlatformBind`/`requiresTwitterBind` (jeda platform + hint bind), `captchaRequired` (jeda 60 menit + notifikasi), `typeRateLimit` (jeda tipe task s/d `nextAvailableAt`), `requiresJoinCommunity`/trust score & `blocked` (jeda global FoxiGrow 6 jam), `quotaFull`/drip (`QUOTA_FULL_COOLDOWN` trap skip), `targetingCooldown` (skip s/d `cooldownUntil`), `notInTargetGroup`/`questEnded` (skip 8 jam), `slotExpired` (lepas slot). Slot dilepas via `/quests/{id}/abandon` saat aksi/verifikasi gagal permanen.
- Kuota individual, pacing, riwayat aksi, jam tidur, istirahat berkala, dan auto tarik saldo PR.Social tetap berjalan seperti sebelumnya; auto-withdraw hanya relevan di mode PR.Social.

### v2.17.1: Popup 3 tab & setelan terpisah per mode
- **Tab PR Social** (dulu "Ringkasan"): ringkasan PR.Social + setelan khusus mode PR.Social (jenis tugas, sosmed aktif, pagu per platform, filter reward, tarik saldo otomatis).
- **Tab FoxiGrow**: ringkasan FoxiGrow (pendapatan hari ini/total, jumlah task, ticker quest berjalan, hitung mundur jeda, catatan `[FoxiGrow]`) + setelan khusus mode FoxiGrow (jenis tugas, sosmed aktif, pagu per platform, filter reward).
- **Tab Setelan**: setelan global — Mode bot (PR.Social/FoxiGrow), Jam tidur (WIB), Web Monitor; dilengkapi catatan bahwa setelan mode diatur di tab masing-masing.
- **Penyimpanan terpisah**: `settings.prs` & `settings.foxi` (migrasi otomatis dari setelan lama; profil FoxiGrow mulai dari salinan PR.Social, auto-withdraw dimatikan). Mengubah setelan satu mode tidak menimpa mode lain; edit profil mode non-aktif dinormalisasi tanpa mengubah runtime mode aktif.
- **Mulai bot dari tab mode** langsung mengaktifkan mode tersebut (`START_BOT` dengan `mode: 'prs'|'foxi'`); label tombol mengikuti tab ("Mulai bot PR Social" / "Mulai bot FoxiGrow"). Badge AKTIF/NONAKTIF di banner tiap tab + titik merah di tab mode aktif; judul kecil di masthead ikut berganti.
- **Auto tarik saldo PR.Social** tidak berjalan saat mode FoxiGrow aktif (`maybeAutoWithdraw` di-skip di mode FoxiGrow).

### v2.17.2: Switch on/off mode di banner tiap tab
- **Switch on/off di banner tab PR Social (`#toggleModePrs`) dan tab FoxiGrow (`#toggleModeFoxi`)**: nyalakan salah satu untuk menentukan dari mana bot mengerjakan tugas (PR.Social atau FoxiGrow). Switch saling eksklusif dan sinkron dengan switch **Setelan → Mode bot**; menyalakan satu otomatis mematikan yang lain dan mengirim `SET_SETTINGS { foxiEnabled }`.
- Mode aktif tidak bisa dimatikan dari switch tab mode (switch kembali ON, minimal satu mode aktif). Switch terkunci saat bot berjalan/jeda.
- Banner AKTIF/NONAKTIF, titik merah di tab, judul masthead, dan label tombol Mulai bot ikut menyesuaikan mode yang dipilih.

### v2.17.3: Setelan FoxiGrow — 10 jaringan didukung & default human behaviour
- **Sosmed aktif di tab FoxiGrow dibatasi ke 10 jaringan resmi FoxiGrow**: Telegram, X (Twitter), Instagram, Facebook, GitHub, Binance Square, TikTok, YouTube, Reddit, LinkedIn — masing-masing punya switch on/off sendiri (minimal satu aktif), terpisah dari daftar 33 jaringan + Lainnya di tab PR Social.
- **Dukungan `binance_square` di engine**: `PLATFORM_NAMES` & `SWITCH_PLATFORM_KEYS` di `sw.js` kini mengenal Binance Square, sehingga switch FoxiGrow benar-benar menyaring quest Binance Square (kuota bucket **Lainnya**). Quest `CUSTOM_TASK` GitHub juga mengenali aksi `STAR`/`FORK`.
- **Default setelan FoxiGrow = default PR Social (kaidah human behaviour)**: IG Follow 12/100, TikTok Follow 10/100, YouTube/Telegram/Lainnya Follow 11/150, X Follow 4/30, Like 5/40, Komentar 2/15, View 15/70, Other 3/25 (jam/hari); semua jenis tugas aktif; semua jaringan aktif. Profil FoxiGrow tetap tersimpan terpisah di `settings.foxi` (auto-withdraw PR.Social nonaktif).
- **Default pagu per platform konsisten**: `defaultLimitFor` di `sw.js` tidak lagi memotong default hari Follow YouTube/Telegram/Lainnya oleh kuota global, sehingga fresh install (PR Social maupun FoxiGrow) menampilkan 11/150 sesuai kaidah human behaviour.
- Catatan di tab FoxiGrow menjelaskan daftar 10 jaringan didukung dan cakupan baris **Lainnya** (Facebook, GitHub, Binance Square, Reddit, LinkedIn).

### v2.17.4: Pemisahan data PR.Social vs FoxiGrow (saldo & riwayat saldo dari API foxigrow.com)
- **Tab FoxiGrow tidak lagi menampilkan saldo/riwayat PR.Social**: kartu ringkasan FoxiGrow kini menampilkan **Saldo FoxiGrow** (USDT siap tarik dari `GET /api/v1/payout/balance`), **FG Coin**, **Hari ini** & **Total** pendapatan USDT (dari `GET /api/v1/payout/rewards/all`), **Task** (`totalCompletedQuests`), dan **Sesi** (jumlah quest FoxiGrow sesi ini). Ditambah bagian **Riwayat saldo FoxiGrow** (reward & penarikan terakhir dari `/payout/rewards/all` + `/payout/history`) dan catatan `[FoxiGrow]` hanya dari log FoxiGrow (tidak fallback ke log PR.Social).
- **Tiap fungsi membaca data websitenya sendiri**: PR.Social → `earnedToday`/`earnedTotal`/`taskCount`/log/ticker/cooldown PR.Social; FoxiGrow → objek `state.foxi` (wallet API, statistik `STATE.foxiStats`, `currentTask` khusus mode foxi, `foxiLastError`). Statistik sesi, riwayat pendapatan lokal (`earningHistory` berlabel mode), ticker, catatan, dan kotak jeda dipisah per mode sehingga tidak tercampur saat bot berjalan di salah satu mode. **Dashboard Buku Besar** ikut menyesuaikan mode aktif (Saldo FoxiGrow vs Total pendapatan PR.Social, log & judul).
- **Auth API FoxiGrow diperbaiki**: `prapiInPage` kini mengirim header `Authorization: Bearer <questwall_token>` untuk request FoxiGrow (sebelumnya tanpa token → 401), dan `ensureFoxiTab` memakai ulang tab `foxigrow.com` yang sudah terbuka (tab yang dibuat otomatis ditutup lagi bila belum login dan bot tidak berjalan).
- **Refresh saldo otomatis**: wallet FoxiGrow diambil saat popup membuka tab FoxiGrow / mode FoxiGrow diaktifkan, saat bot FoxiGrow mulai, tiap ±60 dtk di loop FoxiGrow, dan setelah quest berhasil/dikirim. Data terakhir disimpan di storage (`foxiWallet`). Bila belum login, tab FoxiGrow menampilkan pesan login — bukan angka PR.Social.

### v2.17.5: FoxiGrow Reddit warm-up guard (panduan FoxiGrow)
- **Status akun Reddit dari FoxiGrow**: `foxiRefreshWallet` kini juga mengambil `GET /api/v1/social-account/REDDIT/status` (disimpan di `foxiReddit`) → username, `accountAgeDays`, `total_karma`, `comment_karma`, `link_karma`, `qualityScore`/`qualityLevel`, `engagementLevel`, `activityLevel`, status/`is_banned`/`is_content_filtered`.
- **Guard warm-up di `foxiQuestEligible`** (hanya untuk quest `platform: REDDIT`, sesuai `order.foxigrow.com/guides/reddit-account-warmup`):
  - **Belum termuat** → `redditUnknown` (skip); **belum bind** → `redditUnbound` (skip); **banned / filtered / status ≠ ACTIVE** → `redditBlocked` (skip total — red line).
  - **Lurk** (umur <3 hari): hanya upvote maks 3/hari; join/komentar/lainnya 0.
  - **Probe** (umur <14 hari ATAU total karma <100 — termasuk akun lama ber-karma rendah / Kill Zone): upvote 5, join 2, komentar 3, lainnya 0 per hari.
  - **Growing** (umur <30 hari ATAU karma <300 ATAU comment karma <100): upvote 8, join 3, komentar 5, lainnya 1 per hari.
  - **Established** (umur ≥30 hari, karma ≥300, comment karma ≥100): memakai pagu normal FoxiGrow.
  - Komentar/join dijeda minimal **10 menit** (rate limit low-karma) → `redditPace`; batas harian dihitung dari `actionHistory` platform `reddit` (termasuk aksi FoxiGrow yang masih `pending` review) supaya aksi PR.Social + FoxiGrow pada akun Reddit yang sama ikut terhitung. Reason `reddit*` ditampilkan di ringkasan `foxiPickQuest`.
- **Komentar Reddit natural**: 12 template baru (`FOXI_REDDIT_COMMENTS`) berisi 2 kalimat, personal, tanpa link/promosi, tidak AI-sounding; rotasi 6 terakhir mencegah copy-paste berulang; `assignedContent`/`postSpec` yang mengandung URL diganti template tanpa link untuk Reddit.
- **UI tab FoxiGrow**: bagian **Reddit warm-up** menampilkan akun (`u/username`), karma total & komentar, umur akun, kualitas (level + skor), fase warm-up aktif (Lurk/Probe/Growing/Established), dan batas hariannya; akun dibatasi/difilter/belum bind ditandai jelas.

### v2.18.0: Mode TurboAbonnes, 3 mode jalan bersamaan & auto withdraw semua mode
- **Tab TurboAbonnes (ke-4)**: banner on/off mode, ringkasan saldo EUR (Wallet TurboAbonnes), dalam tinjauan, hari ini/total, task & sesi, harian (`x / 200`), catatan wallet (terkunci sisa task approved / payout address / gate likes TikTok), kotak jeda, ticker, riwayat saldo, catatan `[TurboAbonnes]`; setelan sendiri (`settings.turbo`): jenis tugas hanya **Follow/Subscribe, Like, Komentar** (view & other nonaktif), jaringan hanya **TikTok, YouTube, Facebook, Instagram**, pagu 4 baris (tiktok/youtube/instagram/other), filter reward minimal, tarik saldo otomatis (min €0,10 + kode email opsional).
- **Engine TurboAbonnes di `sw.js`**: tab `app.turboabonnes.com` dikelola otomatis; operasi halaman dijalankan di MAIN world via `chrome.scripting.executeScript` (`window.Livewire.find(id).call(...)`): `scan`, `goPage`, `dismissLikes`, `start`, `check`, `cancel`, `report`, `submit` (upload screenshot), `walletScan`, `walletOpenWithdraw`, `walletWithdrawStep`. Task desk Livewire: `select(id)` → panel aktif (judul, reward EUR, akun asal, link target, timer) → `start(id)` → buka target → aksi DOM (`cs-actions.js`) → **Check my follow** (`checkFollow`) atau upload screenshot + `submit` (+ `proofLink` bila ada). Sukses dicek dari snapshot `sent`/teks "Done, we check it soon"; `ready_at` disimpan sebagai cooldown `tiktok:follow`; `likesInvite` gate ditutup via `likesLater` dan task like TikTok dilewati; task Facebook follow & komentar memakai screenshot.
- **Multi-mode simultan**: switch mode independen (tidak lagi saling eksklusif) di banner tiap tab + Setelan global; `loop` menjadi orkestrator yang memanggil `prsLoopIteration`, `foxiLoopIteration`, `turboLoopIteration` secara bergiliran untuk semua mode aktif, dengan jeda per mode (`foxiEnterGatePause`, `foxiSessionPausedUntil`, `prsSessionPausedUntil`) yang tidak memblokir mode lain saat multi-mode. `START_BOT` menjalankan semua mode yang aktif; `sanitizedState()` memuat `prsEnabled/foxiEnabled/turboEnabled`, `activeModes`, `logsPrs/logsFoxi/logsTurbo`, objek `foxi` & `turbo` lengkap.
- **Migrasi & default baru**: format setelan lama otomatis dimigrasikan ke 3 profil (`settings.prs/foxi/turbo`) dan auto-withdraw **diaktifkan untuk ketiga mode**; profil TurboAbonnes baru disalin dari PR.Social dengan view/other off, jaringan hanya 4 platform resmi, min withdraw €0,10.
- **Auto withdraw FoxiGrow**: alamat USDT BEP20 (validasi `0x` + 40 hex) + threshold min $2; `maybeAutoWithdrawFoxi` membaca `GET /api/v1/payout/balance`, menolak bila ada withdrawal PENDING, dan `POST /api/v1/payout/withdraw` `{asset:"USDT", amount, toAddress}`.
- **Auto withdraw TurboAbonnes**: `maybeAutoWithdrawTurbo` cek `withdrawalsLocked` (20 task approved), `payoutAddressSet`, lalu jalankan `walletWithdrawStep` (amount 2 desimal) dan bila diminta kode email mengirim kode dari setelan atau menunggu (`waitingCode`) + notifikasi. Deteksi sukses dari `sentId` / teks konfirmasi eksplisit (bukan dari teks "code sent").
- **Dashboard & popup**: dashboard mengenali 3 mode (`singleActiveMode`): TurboAbonnes only → "Saldo TurboAbonnes" (€), tautan Wallet TurboAbonnes, log turbo, fase `turbo_*`; multi-mode → tampilan PR.Social + log PRS. Popup menampilkan ticker, catatan, kotak jeda, dan auto-withdraw per mode, serta tombol "Mulai bot (N mode)".

### v2.19.0: Setelan mode dirapikan & Monitor 3 platform
- **Tab Setelan** kini hanya berisi setelan global (**Jam tidur WIB** dan **Web Monitor**). Blok "Mode bot" berisi switch PR.Social/FoxiGrow/TurboAbonnes dihapus karena switch on/off mode sudah ada di **banner masing-masing tab** (PR Social, FoxiGrow, TurboAbonnes); Setelan hanya menampilkan catatan bahwa mode diatur di tab masing-masing. `popup.js` memakai switch banner (`toggleModePrs`/`toggleModeFoxi`/`toggleModeTurbo`) sebagai satu-satunya sumber status mode; perubahan Jam tidur tetap mengirim flag mode terkini.
- **Monitor Buku Besar dirombak untuk 3 platform**:
  - **Status Mesin**: judul global (Bot bekerja / Bot tidur (jam tidur) / Bot dijeda keamanan / Bot jeda / Bot istirahat), **chip status 3 platform** + catatan jumlah mode aktif, recheck PR.Social, banner jeda global, kontrol mulai/hentikan.
  - **Saldo & Pendapatan**: tiga blok terpisah — PR.Social (total USD, hari ini, sesi, tinjauan), FoxiGrow (saldo USDT, FG Coin, hari ini, total, sesi), TurboAbonnes (saldo EUR, dalam tinjauan, hari ini, total, sesi); platform nonaktif diredupkan.
  - **Status 3 Platform**: tiga kartu (PR.Social, FoxiGrow, TurboAbonnes) dengan badge status (NONAKTIF/SIAGA/AKTIF/BEKERJA/JEDA/JEDA TIDUR/JEDA AMAN), status lengkap, statistik masing-masing (PR.Social: hari ini/total/task/antrean tinjauan/kuota follow-like-komentar/error/auto-withdraw; FoxiGrow: saldo USDT/FG Coin/hari ini/total/quest sesi/quest selesai/Reddit warm-up/error/auto-withdraw; TurboAbonnes: saldo/tinjauan/hari ini/total/task/harian/status wallet/gate like TikTok/error/auto-withdraw), task/quest berjalan, serta penjelasan singkat **fungsi** dan aturan **auto-withdraw** tiap platform.
  - **Alur Kerja**: 6 langkah dengan label yang berganti sesuai mode yang sedang dikerjakan (PR.Social / FoxiGrow / TurboAbonnes) dan penanda langkah aktif dari fase bot.
  - **Catatan Aktivitas**: filter platform **Semua / PR.Social / FoxiGrow / TurboAbonnes** + toggle **Perlu perhatian** (menghitung warn/error pada platform terpilih), scope tag, dan **Salin** mengikuti filter aktif.
  - **Penyetelan Cepat · PR.Social**: diberi label & catatan jelas bahwa panel ini hanya mengubah profil PR.Social; setelan FoxiGrow & TurboAbonnes diatur di popup tab masing-masing. Tautan atas menuju PR.Social Tasks, FoxiGrow Wallet, dan TurboAbonnes Wallet (redup bila mode nonaktif).
- **State monitoring** (`sanitizedState`) menambah `autoWithdraw` per platform (`enabled/min/addressSet/address/emailCodeSet/waitingCode/lastMessage/status`) dan `prsSessionPausedUntil` sehingga monitor bisa menampilkan status auto-withdraw & jeda tiap platform dengan jelas.

### v2.20.0: FoxiGrow high-value + check-in, retry 3 platform, database komentar positif & TurboAbonnes sesuai FAQ
- **FoxiGrow tugas biasa & High-value**: engine FoxiGrow kini mengambil juga quest High-value (`CUSTOM_TASK` Reddit/Binance Square/Twitter dll. dengan reward tinggi) dan quest yang perlu **restart/reclaim**: item `My Tasks` berstatus `IN_PROGRESS`/`EXPIRED`/`REJECTED` (`canRetry`, `buttonType` restart/retry/continue) serta quest di daftar utama dengan `userStatus: CLAIMED` + tombol restart. Klaim memakai `forceReclaim: true` (otomatis diulang bila server membalas `slotExpired/needReclaim`). Bukti link untuk quest Reddit memakai URL profil Reddit (`foxiReddit.profileUrl` / `reddit.com/user/<username>`), bukan link subreddit.
- **FoxiGrow check-in harian**: `foxiRefreshCheckin` membaca `GET /api/v1/checkin/status?tz=<offset>`; bila `todayChecked` false dan `canCheckIn` true, `foxiDoCheckin` memanggil `POST /api/v1/checkin {timezoneOffset}` (hadiah FG Coin + streak), dicatat di log, state `foxi.checkin`, catatan wallet tab FoxiGrow, dan kartu FoxiGrow di dashboard.
- **Retry otomatis FoxiGrow & TurboAbonnes**: `foxiRetryState` / `turboRetryState` (maks `RETRY_MAX_ATTEMPTS = 3` percobaan: jeda 2–4 menit, lalu 5–9 menit, lalu 12 jam) dengan prioritas quest/task yang sudah waktunya retry; tidak langsung di-trap-skip. Kegagalan aksi, verifikasi, submit, screenshot, start, atau instruksi tidak terbaca dijadwalkan ulang; sukses/pending menghapus antrean retry. State retry disimpan di storage & dipulihkan saat boot. PR.Social tetap memakai retry tugas gagal (`failedOrders`) yang sudah ada.
- **TurboAbonnes My tasks (`/history`)**: `turboInPageOp` mendapat operasi `historyScan` & `historySubmit`. `turboHandleHistoryPending` (dicek berkala ±60 dtk) membuka task ditolak berstatus **To confirm** (mis. "We could not confirm your follow on TikTok. Send a screenshot to get paid."), menjalankan ulang aksi di target (atau mendeteksi sudah dilakukan), mengambil screenshot baru, lalu mengirim form multipart `POST /history/{id}/screenshot` (`_token` + `screenshot`); item hilang dari daftar rejected = berhasil.
- **Database komentar positif (`POSITIVE_COMMENT_DB`)**: 62 komentar bahasa Inggris bernada positif, **minimal 5 kata**, natural, tanpa link; `pickPositiveComment()` memilih acak tanpa mengulang komentar yang baru dipakai. Dipakai untuk: PR.Social saat `assigned_comment` kosong (tidak lagi membatalkan task komentar), FoxiGrow saat tidak ada `assignedContent`/teks wajib atau teks <5 kata (Twitter minimal 5 kata), dan TurboAbonnes saat task komentar tidak menyertakan teks (bila situs memberi teks wajib, teks itu yang dipakai sesuai aturan TurboAbonnes). Template Reddit 2 kalimat tetap dipakai untuk akun Reddit.
- **TurboAbonnes parsing komentar**: `turboExtractCommentText` membaca teks komentar wajib dari copy block atau pola "write/post/comment: ..." di panel instruksi; task komentar tanpa teks tidak lagi dilewati.
- **Human behaviour disamakan dengan PR.Social**: `platformPacingGap`/`markPlatformBucketPacing` menerima profil mode sehingga FoxiGrow & TurboAbonnes memakai pagu platform profilnya sendiri; setelah aksi DOM sukses (`status: ok`) langsung dicatat `recordBucketAction` (kuota + hitungan istirahat berkala) + pacing platform/bucket + `markNetworkPacing` (jeda minimum lintas jenis per jaringan); `netPaceUntil` dicek di `foxiQuestEligible` & `turboPickCandidate`; bug platform actionHistory TurboAbonnes (`'turbo'` → `'other'`) diperbaiki menjadi nama jaringan asli.
- **TurboAbonnes sesuai FAQ/Rules**: screenshot baru tiap task, bukti ditolak bisa dikirim ulang (maks 7 hari), komentar memakai teks dari situs, batas harian 200/350/500 sesuai level, status wallet & payout address ditampilkan di monitor.

### v2.21.0: Keamanan akun sosial bersama (3 platform) & pemanasan manusiawi (iklan YouTube dll.)
- **Kuota gabungan lintas platform**: karena PR.Social, FoxiGrow, dan TurboAbonnes memakai akun sosial yang sama, kuota efektif per jaringan+bucket kini diambil dari **nilai terkecil** antara pagu profil mode aktif, pagu PR.Social, dan **batas aman gabungan** `SHARED_NET_SAFE_CAPS` (IG/TikTok/YouTube/Telegram/X/Lainnya). `slotAllowed`, `profileSlotAllowed`, `platformPacingGap`, `earliestSlotAvailableAt`, `computeQuotaPause`, dan tampilan kuota memakai `sharedPlatformLimit` sehingga total aksi lintas 3 platform tidak melebihi batas satu akun aman.
- **Distribusi & pacing lintas mode**: aksi sukses mode mana pun mencatat `recordBucketAction` + pacing platform/bucket + jeda antar aksi lintas jenis per jaringan (`netPaceUntil`) yang dipakai bersama; saat 2–3 mode aktif, `platformPacingGap` dan `netPacingGapMs` diperpanjang otomatis (10–12% per mode tambahan, tetap dalam batas maksimum). Orkestrator tetap merotasi mode (`modeCursor`) setelah tiap aksi sukses sehingga tugas tersebar adil ke ketiga platform, sementara jaringan yang baru dipakai terkunci sementara oleh `netPaceUntil`.
- **Pemanasan manusiawi di halaman target (`cs-actions.js`)**: `humanWarmup` dijalankan sebelum aksi di semua platform — pointer bergerak halus, scroll pelan, dan waktu baca beberapa detik (Instagram 4,5–11 dtk, Facebook 4,5–8,5 dtk, X/Twitter 4–8 dtk, Reddit 3,5–7,5 dtk, TikTok nonton video 8–15 dtk / profil 3,5–7 dtk, Telegram 1,4–2,8 dtk, generic 2,5–5,5 dtk).
- **YouTube — iklan & tonton dulu**: `ytWarmupHuman` menunggu pemutar, membiarkan iklan berjalan, mengklik tombol **Skip Ad / Lewati iklan** (selector `.ytp-ad-skip-button*`, `.ytp-skip-ad-button`, tombol berteks Skip/Lewati) atau menutup overlay iklan / menunggu iklan unskippable selesai, memutar video konten, **menonton 10–15 detik** sambil memantau iklan di tengah video, lalu untuk task komentar menggulir ke area komentar & membaca sebentar sebelum `ytComment` menulis komentar.

### v2.21.1: Popup diperbesar & font dinaikkan 2–3 px
- **Lebar popup 360px → 520px**: keempat tab (PR Social, FoxiGrow, TurboAbonnes, Setelan) + penghitung tugas (`№`) terlihat penuh dalam satu baris tanpa terpotong scrollbar; tab lebih rapat (padding 7px) dan header kicker multi-mode membungkus rapi (tidak tertutup stempel status).
- **Semua font di popup naik 2 px** (font dasar 15→18px): tab 12→14px, judul setelan 13→15px, label kecil 10→12px, catatan 13→15px, judul brand 29→31px, angka saldo 50→52px, dll.
- Penyesuaian tata letak: kolom catatan (waktu/tag) 42px/50px, baris platform 32px + meter 96px, input nominal 60×22px, input pagu 32×20px; diverifikasi tidak ada elemen yang terpotong di keempat tab.

### v2.21.2: Popup lebih panjang ke bawah
- Tinggi maksimal popup `.screen` dinaikkan dari **600px → 780px** memakai `max-height: min(780px, 100vh)`.
- Di browser yang mengizinkan popup lebih tinggi, lebih banyak section terlihat sekaligus (scroll jauh lebih pendek); di browser yang membatasi popup 600px (Chrome), `100vh` mengikuti tinggi popup sehingga scroll internal tetap normal dan tidak ada konten terpotong.

### v2.21.3: Perbaikan popup mengecil drastis (hapus `100vh`) + tinggi adaptif
- **Bug v2.21.2 diperbaiki**: `max-height: min(780px, 100vh)` membuat popup kolaps/mengecil drastis karena unit `100vh` di popup Chrome bisa bernilai sangat kecil saat sizing. Semua unit `vh` dihapus.
- Tinggi popup kini kembali aman **600px** secara default, dan memanjang otomatis lewat media query tinggi viewport: **620px** (viewport ≥ 640px), **700px** (≥ 720px), **780px** (≥ 800px). Di Chrome (batas popup 600px) tampilan normal dengan scroll internal; di panel/browser yang lebih tinggi popup memanjang ke bawah.

### v2.22.0: Orkestrator 3 platform — bagi tugas adil + batas aman akun sosial bersama
- **Bagi tugas adil**: `loop` merotasi mode setelah tiap aksi sukses (`modeCursor`: PR.Social → FoxiGrow → TurboAbonnes; satu task per giliran). Mode tanpa tugas mengembalikan `waitMs` dan dicoba lagi di putaran yang sama/berikutnya; saat semua menunggu, loop tidur memakai `waitMs` tercepat. Diuji: 3 mode bergiliran, 2 mode bergantian saat satu mode kosong, 1 mode saja, auto-withdraw hanya untuk mode aktif.
- **Batas aman existing dipakai ulang**: `sharedPlatformLimit` kini memakai **`PLATFORM_LIMIT_CAPS`** (batas aman platform yang sudah ada: IG Follow 12/100, TikTok 10/100, YouTube/Telegram/Other 15/150, X Follow 8/60 dll.) sebagai plafon, digabung nilai terkecil pagu profil tiap mode aktif. `slotAllowed`, `profileSlotAllowed`, `platformPacingGap`, `earliestSlotAvailableAt`, `computeQuotaPause`, dan tampilan kuota memakai batas gabungan ini — total aksi lintas 3 platform pada akun yang sama tidak melebihi batas satu platform.
- **Pacing & jeda lintas mode**: `recordBucketAction` + `markPlatformBucketPacing` + `markNetworkPacing` dipanggil setelah aksi DOM sukses di ketiga mode; `netPaceUntil` dan `nextReadyByPlatform` kini dipulihkan setelah service worker restart (sebelumnya pacing hilang saat SW restart). Multi-mode menambah 10–12% jeda per mode tambahan.
- **Anti tugas ganda lintas platform**: `recordBucketAction(type, platform, action, targetKey, mode)` menyimpan target & mode di `actionHistory`; `targetRecentlyActed(net, action, target, ts, selfMode)` memblokir target+aksi yang sama jika sudah dikerjakan **platform lain** dalam 24 jam (komentar 6 jam), sedangkan retry di mode yang sama tetap boleh. Dicek di PR.Social (`chooseTaskRow`, retry feed, rencana Premium), FoxiGrow (pra-claim lewat `targetUrl`, pasca-claim filter `targets`, multi-step), dan TurboAbonnes (sebelum aksi).
- **Normalisasi jaringan**: `canonicalNetKey` / `netPacingUntilFor` menyamakan `x`/`twitter`, `fb`, `ig`, `yt`, `tt`, `tg` untuk kunci kuota, pacing, dan `netPaceUntil`; `platformKeyForTask`/`platformKeyForHistory` mengenali `x` sebagai `twitter`.

### v2.23.0: Audit log — anti-spam kegagalan, captcha FoxiGrow global, Turbo adopt/verifikasi, orkestrator wait per mode, laporan Telegram
- **Audit log runtime menemukan & memperbaiki**: MAX join `not_found` berulang tiap ~30 dtk untuk puluhan row berbeda, captcha FoxiGrow beruntun yang menjeda 5 jaringan satu per satu, log `Ada task TurboAbonnes aktif di luar sesi bot ini` berulang tiap ~30 dtk, `Screenshot ulang ... masih muncul di My tasks` (rescan DOM basi), dan PRS `Belum ada task ... Menunggu 350 dtk` berulang tiap ~8–15 dtk karena wait Foxi/Turbo lebih pendek.
- **Trap target+aksi lintas row**: `recordTargetTrap(net, action, target)` menyimpan trap `tgt:<net>:<aksi>:<target>` (TTL 15m → 1j → 6j → 24j; link invalid/permanen 8j) sehingga semua row lain dengan target+aksi yang sama ikut dilewati. Dicek di PR.Social (`chooseTaskRow`, retry order gagal, Premium), FoxiGrow (`foxiQuestEligible`), dan dicatat dari kegagalan aksi PR.Social/FoxiGrow/TurboAbonnes.
- **Circuit breaker aksi**: kegagalan `not_found`/`failed` 4× berturut-turut dalam 20 menit untuk kombinasi jaringan+jenis aksi yang sama (mis. MAX join / X comment) → aksi itu dijeda otomatis **60 mnt → 3 jam → 6 jam** (pulih sendiri, tersimpan setelah SW restart), dengan notifikasi + log jelas. Mencegah puluhan task hangus saat handler/DOM platform berubah. Sukses mereset hitungan; `unconfirmed`/login/limit/captcha tidak dihitung.
- **Captcha FoxiGrow = jeda global FoxiGrow**: menggantikan `applyPlatformCooldown` per jaringan; `foxiPauseCaptcha` menjeda seluruh mode FoxiGrow **60 → 120 → 240 → 360 menit** (berulang dalam 12 jam, tersimpan di `foxiState.captchaLog`), tanpa ikut mengunci jaringan untuk PR.Social/TurboAbonnes. Quest tidak di-trap karena captcha bukan kesalahan quest; jaringan lain tetap jalan.
- **TurboAbonnes**: task aktif di luar sesi diadopsi lewat `scan.selectedId` lalu dilanjutkan (bukan menunggu terus); bila ID tidak tersedia, task orphan dibatalkan setelah 3 menit. `historySubmit` kini memeriksa respons server (action id masih tampil = ditolak) dan setelah kirim ulang halaman My tasks di-reload dulu sebelum `historyScan` sehingga status "hilang dari daftar rejected" terverifikasi, bukan membaca DOM basi.
- **Orkestrator `modeWaitUntil`**: tiap mode diingat `waitMs`-nya; mode yang masih menunggu dilewati sampai waktunya habis (tidur memakai sisa tunggu terpendek, clamp 1,5–60 dtk). PR.Social yang minta 350 dtk tidak lagi discan ulang tiap 8–15 dtk hanya karena FoxiGrow/TurboAbonnes punya wait lebih pendek. Direset saat start/resume/ubah setelan. Throttle log "Belum ada task/quest" diperjarang (45–60 dtk).
- **Handler**: `twComment` (X) menunggu tombol reply lebih sabar (7 dtk), menunggu kolom reply 8 dtk, mendeteksi `/i/flow/login` & login wall; `mxJoin` (MAX) mendeteksi halaman yang hanya menampilkan tombol buka aplikasi sebagai `needs_login` alih-alih `not_found`.
- **Laporan pendapatan Telegram**: pesan HTML rapi berisi PR.Social (total & hari ini USD, menunggu review, auto-withdraw), FoxiGrow (saldo USDT, FG Coin, hari ini/total, dibekukan, check-in/streak, jeda), TurboAbonnes (saldo EUR, dalam tinjauan, hari ini/total, progres withdraw approved, payout address, tugas harian). Config: `telegram-config.json` (di-ignore git, contoh `telegram-config.example.json`) → bisa ditimpa lewat Setelan; token ditampilkan tersamar (`••••••xxxx`) dan tidak pernah ditulis ke log. Interval default 60 menit, kirim otomatis saat bot jalan & 9 dtk setelah mulai, throttle 5 menit bila gagal kirim, tombol uji manual. Event opsional (toggle): auto-withdraw sukses/gagal & jeda otomatis.

### v2.24.0: Popup & dialog otomatis di semua platform — bot mengambil keputusan, tidak diam/menganggap gagal
- **Kategori keputusan popup** (`cs-actions.js`):
  - **Cookie/consent** → klik *Reject all / Only essential / Tolak semua* (fallback *Accept all*); termasuk banner mengambang global (OneTrust, Google FC, `ytd-consent-bump-v2-lightbox`, dll.).
  - **Open-in-app / notifikasi / install / newsletter / survey** → *Continue in browser / Stay on web / Not now / No thanks / Skip for now* atau tombol tutup. Bot **tidak pernah** mengklik *Open in app*, *Turn on*, *Allow*, *Install*.
  - **Konfirmasi alur task** → *Join / Join Channel / Join Group / Accept Invite / Confirm / Yes* (termasuk age gate *Yes, I'm 18+* dan rules onboarding: checkbox persetujuan dicentang lalu *Continue/Finish*). Hanya dijalankan saat retry setelah aksi gagal & di handler platform — bukan di pra-aksi, agar aksi utama tetap dieksekusi handler dan tercatat di kuota/pacing.
  - **Error sementara** (*Something went wrong / Try again / Reload*) → klik *Try again / Reload* lalu aksi diulang.
  - **Login/signup popup** → tidak pernah diklik/ditutup; bila menutupi halaman dan aksi gagal → `needs_login` (platform dijeda + minta login ulang), bukan `failed`/`already` palsu.
- **Watcher popup selama aksi** (tiap 1,2 dtk, hanya kategori aman: cookie/notifikasi/open-in-app/error sementara) + `handleAction` mengulang aksi hingga 2× bila ada popup yang ditangani saat aksi `not_found`/`failed`/`unconfirmed` (komentar tidak di-retry saat `unconfirmed` untuk mencegah dobel). Dialog aksi seperti share/repost/playlist tidak diganggu (mode safe-only).
- **Discord `dcJoin`**: tombol *Open Discord/Open in app* tidak lagi langsung dianggap `already` (harus ada bukti member/joined nyata); onboarding server (rules/checkbox, age gate, *Let's get started/Next/Continue/Join/Finish*) dijalankan sampai masuk `/channels/...`; popup *Continue in browser* ditangani.
- **Telegram `tgJoin`/`tgBotStart`**: popup *Join Channel/Join Group/Confirm* diklik hingga 3× dan konfirmasi Start bot; sukses diverifikasi lewat composer/chat terbuka atau tombol Start hilang (bukan langsung `ok` setelah klik).
- **Instagram**: modal login (`igLoginModal`) terdeteksi sebagai `needs_login`.
- **Dialog native** (`alert`/`confirm`/`prompt`) di tab target dinetralkan lewat injeksi MAIN world sebelum aksi (`confirm → true`, `prompt → nilai default`) agar halaman tidak macet menunggu dialog.
- **Deteksi pembatasan tidak terlalu sensitif**: pola luas `something went wrong...try/reload`, `try reloading`, `silakan coba lagi`, `muat ulang` dihapus dari `RESTRICTION_PATTERNS`/`detectRestrictionInPage`; error sementara kini ditangani sebagai popup retry, bukan jeda platform 60 menit.
- **Diuji real-DOM di browser (18 skenario lulus)**: cookie reject/accept, open-in-app, notifikasi, error sementara retry, konfirmasi join Telegram, age gate 18+, onboarding rules + checkbox Discord, login popup tidak disentuh, banner global, share dialog aman dari watcher, pra-aksi → follow sukses, popup notifikasi di tengah aksi → follow tetap sukses, login popup → `needs_login`, error popup → retry sukses, Telegram `tgJoin` dengan popup konfirmasi → sukses.

### v2.44.7: Mode cepat opsional + prioritas nilai besar
- **Mode cepat** (tab Setelan, global, default nonaktif): menaikkan pagu efektif **like & view** dalam batas aman — Instagram like 16/jam·130/hari, TikTok like 15/jam·130/hari, view 45/jam·190/hari, X like 8/50 · view 24/110 — dan mempersingkat istirahat manusiawi dari 4–9 mnt (25%: 9–16 mnt) menjadi 2–4 mnt (25%: 4–7 mnt). Pagu follow, komentar IG/YouTube (2/jam · 10/hari), jeda captcha 10–15 dtk, jeda upload bukti 15–20 dtk, screenshot full-page, dan breaker komentar/like **tidak diubah**. Saat mulai, log menampilkan `Mode cepat aktif: ...`.
- **Prioritas nilai besar** (per mode; PR.Social/FoxiGrow USD, TurboAbonnes EUR; default nonaktif, ambang 0.05): task dengan nominal ≥ ambang **dideteksi** (jumlah + total nominal tampil di popup, plus log `Terdeteksi N ... bernilai besar`) lalu **didahulukan** — sebelum retry bernominal kecil, lalu retry, lalu reward tertinggi. Di PR.Social task baru bernilai besar juga didahulukan atas antrean "Coba lagi" bernominal kecil; di TurboAbonnes semua halaman daftar task dipindai dulu agar nominal terbesar di halaman mana pun tidak terlewat (bot kembali ke halaman task terpilih sebelum start). Semua filter keamanan (kuota, pacing, cooldown, breaker, filter reward minimal, trap skip) tetap berlaku.

### v2.44.6: Kurangi task IG/TikTok batal karena gangguan sesaat
- **Upload bukti PR.Social & Premium lebih tahan gangguan jaringan**: `submitProofInPage`/`submitPremiumProofInPage` memakai timeout per percobaan 40 dtk; bila gagal jaringan (`status 0` / HTTP 5xx / `Failed to fetch`) bot retry hingga 4 percobaan dengan jeda 2,5/6/12 dtk (abort-aware) dan menyegarkan tab PR.Social setelah 2x gagal sebelum mencoba lagi. Task tidak langsung dibatalkan hanya karena upload gagal sesaat (mis. `Custom Comment on TikTok` yang komentarnya sudah terkirim).
- **Follow Instagram/TikTok**: bila tombol Follow tidak ditemukan (`not_found`), profil dimuat ulang sekali lalu aksi dicoba ulang sebelum task dibatalkan; state IG `Friends`/`Teman` kini dikenali sebagai sudah follow.
- **Follow TikTok terkena limit**: bila UI menampilkan `Following` tetapi verifikasi server menunjukkan relation 0 (`tidak tersimpan di server`), `forceActionBreaker` langsung menjeda aksi follow TikTok 60 menit (bertingkat 3j/6j) agar task follow berikutnya tidak ikut diambil dan dibatalkan.
- Catatan log: `SLOTS_TAKEN` = task diambil orang lain (normal); `Task tidak ditemukan (NOT_FOUND)` pada antrean "Coba lagi" = order lama sudah tidak ada di PR.Social lalu ditutup dari antrean (bukan task baru yang dibatalkan); `N menunggu jeda antar aksi` = antrean menunggu pacing/kuota (bukan batal).

### v2.44.5: Screenshot full-page & jeda upload 15–20 detik sebelum submit
- **Screenshot bukti full-page/full-screen**: `captureTargetTab` kini mengambil seluruh halaman lewat `chrome.debugger` (`Page.getLayoutMetrics` + `Page.captureScreenshot` dengan `captureBeyondViewport: true`, dibatasi maks 1920×5200 JPEG kualitas 82) untuk semua bukti (PR.Social, Premium, FoxiGrow, TurboAbonnes, screenshot akun X tambahan). Bila debugger gagal/tidak didukung, fallback memaksimalkan jendela lalu `captureVisibleTab` (dikembalikan ke ukuran semula); validasi gambar kosong dan retake otomatis tetap berlaku.
- **PR.Social & Premium**: karena upload dan submit menyatu dalam satu POST multipart, bot menunggu **15–20 detik** (abort-aware) setelah screenshot siap sebelum mengirim `/api/tasks/{id}/submit` atau `/api/premium/submit/{tc}`.
- **FoxiGrow**: setelah `/api/v1/upload/image` sukses, bot menunggu **15–20 detik** sebelum `/quests/{id}/submit` maupun `/submit-step` (termasuk screenshot akun X tambahan).
- **TurboAbonnes**: `wire.upload('screenshot', ...)` dipisah dari `wire.call('submit')`; setelah upload selesai bot menunggu **15–20 detik** (bisa dibatalkan bila bot dihentikan) lalu submit — berlaku untuk task biasa, jalur timer, dan kirim ulang task ditolak (`historySubmit`).
- Izin ekstensi baru **`debugger`** di `manifest.json`; reload ekstensi setelah update.

### v2.44.4: TikTok Like & Komentar — verifikasi stabil, tidak kirim hasil palsu
- **Like/Favorite TikTok tidak lagi dianggap sukses lewat `apiCheck`**: `ttLike` & `ttFavorite` wajib melihat tombol berubah aktif (`aria-pressed=true` / label Unlike / warna pink baru `rgb(255, 59, 92)` / `#ff3b5c`) dan stabil ±1,8 dtk sebelum status `ok`; UI TikTok bisa berubah optimistis walau server tidak menyimpan. Bila tidak terkonfirmasi → `unconfirmed`, task dibatalkan sebelum dikirim ke PR.Social.
- **Komentar TikTok hanya sukses bila benar-benar tampil sebagai akun yang dipakai**: verifikasi membaca daftar komentar resmi (`comment-level-1`), mencocokkan teks komentar, dan memastikan tautan author di kartu komentar cocok dengan `@username` akun (mencegah false-positive dari komentar user lain yang teksnya sama pada task Custom Comment), lalu memastikan komentar bertahan ±1,8 dtk; komentar yang hilang/ditahan TikTok → `unconfirmed`.
- **Status `unconfirmed` masuk circuit breaker aksi**: kegagalan UI berulang (termasuk like/komentar TikTok yang tidak terkonfirmasi) kini dihitung dan bisa menjeda jenis aksi tersebut.
- **Circuit breaker Like per platform**: bila ≥2 like platform sama ditolak PR.Social dalam 6 jam, semua aksi like platform itu dijeda **6 jam** lalu **12 jam** (termasuk antrean coba ulang); task lain tetap jalan. Sebelumnya breaker hanya berlaku untuk komentar.

### v2.44.3: FoxiGrow — diam 10 dtk setelah start & bukti X Live Broadcast View
- **Jeda setelah start**: setelah quest FoxiGrow sukses di-claim, bot **diam dulu 10–12 detik** sebelum membuka target/mengerjakan aksi; setelah captcha Turnstile terverifikasi juga menunggu 10–12 detik sebelum claim ulang (agar captcha/start dianggap sukses).
- **X Live Broadcast View (5 minutes)** (#79267 dkk): `twView` kini menunggu video live muncul (hingga 18 dtk), klik tombol play bila perlu, mute-fallback bila autoplay diblokir, memutar ulang bila paused, dan memastikan video tetap berjalan selama 5 menit; bila video live tidak ditemukan/tidak bisa diputar → status `failed` (tidak mengirim bukti yang pasti ditolak).
- **Bukti screenshot X untuk FoxiGrow**: sebelum screenshot, video di-scroll ke tengah & diputar ulang lalu dipastikan username (`@handle`) terlihat di sidebar/menu akun; bila halaman live tidak menampilkan username, bot juga mengambil screenshot halaman `x.com/home` yang menampilkan akun dan mengunggah keduanya sebagai `proofImages`.

### v2.44.2: Mitigasi komentar ditolak / disembunyikan platform
- **Handler komentar tidak lagi menganggap "input cleared" atau `apiCheck` sebagai sukses**: IG, YouTube, TikTok, X, dan generic comment wajib menemukan komentar benar-benar tampil di DOM; bila kolom input kosong tapi komentar tidak muncul setelah ditunggu (detik tambahan), hasilnya `unconfirmed` dengan detail *komentar tidak tampil di daftar (kemungkinan ditahan/disembunyikan platform)* — task dibatalkan sebelum dikirim ke PR.Social. FoxiGrow & TurboAbonnes juga tidak lagi menerima `comment unconfirmed` sebagai sukses.
- **Order komentar yang ditolak "Komentar tidak dapat dikonfirmasi" tidak diulang otomatis**: langsung `closed` (`closedReason: COMMENT_NOT_CONFIRMED`); antrean lama (`queued`/`started`) ditutup saat load/sync.
- **Circuit breaker komentar per platform**: bila ≥2 komentar di platform yang sama ditolak PR.Social dalam 6 jam, semua aksi komentar platform itu dijeda **6 jam** (berikutnya **12 jam**); task lain tetap jalan.
- **Kuota komentar Instagram & YouTube diturunkan sementara**: maksimum **2/jam & 10/hari** (sebelumnya ikut default 6/jam & 50/hari) untuk mengurangi risiko komentar ditandai spam/disembunyikan.

### v2.44.1: Captcha — tunggu 10–15 detik dulu sebelum lanjut
- Saat captcha/verifikasi terdeteksi (`verify you are human`, `complete the captcha`, `verify to continue`, `drag the slider`, `fit the puzzle`, `turnstile`, `robot`, `challenge`, termasuk status `needs_manual` captcha), bot **menunggu 10–15 detik** dulu lalu mengecek ulang (hingga 2 putaran) sebelum menganggapnya pembatasan/manual — karena sering kali captcha hanya meminta menunggu.
- Bila captcha hilang setelah menunggu, aksi/task dilanjutkan otomatis (`cs-actions.js` `handleAction` mengulang aksi; `sw.js` memeriksa ulang `checkTabRestriction` sebelum menjeda platform / membatalkan task Premium).
- Fallback lama tetap berlaku bila captcha tidak hilang setelah menunggu (jeda platform / manual / skip).

### v2.44.0: Dukungan task menonton/iklan (view) di 3 platform
- **PR.Social — tonton YouTube**: mengikuti alur resmi situs: `POST /api/tasks/{id}/watch-open` → buka video & tonton `watch_sec` (`ytView` memutar video, batas tunggu dinaikkan s/d 900 dtk, timeout aksi dinamis) → aksi utama (`subscribe`/`like`/dll.) di halaman video yang sama → `api-check`. Bila verifikasi membalas `too_fast` + `watch`, bot menonton ulang sisa waktu lalu cek lagi; kode `yt_before` ditutup tanpa penalti, `yt_hidden` menjeda YouTube 30 mnt dengan panduan setelan, `yt_not_found`/`yt_gone` dicek ulang berkala; batas cek & tenggat diperpanjang untuk task tonton.
- **PR.Social — Tayangan iklan**: aksi `ads_view`, `bot_ads_view`, `search_ads_view` kini didukung sebagai view di jaringan yang mendukung view (durasi diambil dari label bila ada, default 12 dtk).
- **FoxiGrow — durasi VIEW**: durasi tonton dibaca dari judul/deskripsi (mis. `Twitter (X) Live Broadcast View (5 minutes)` = 300 dtk) dan dipakai untuk menunggu sebelum verifikasi; `twView` memutar video X live otomatis, timeout aksi mengikuti durasi; slot default diperpanjang sesuai durasi.
- **FoxiGrow — `KEYWORD_SEARCH`**: quest "Search for and Watch a YouTube Video by Title + Like + Share on Social Media (3 Minutes)" kini didukung: mengambil kata kunci/URL dari `assignedContent`/claim/subtask, mencari di YouTube, memilih video hasil teratas, menonton 3 menit, Like, Share, lalu kirim screenshot bukti.
- **TurboAbonnes**: deteksi tombol verifikasi diperluas (semua `check*/verify*/confirm*/validate*` + `checkMethod` dinamis, bukan hanya `checkFollow`), durasi tonton untuk task view dibaca dari instruksi, cabang verifikasi berbasis timer, dan log diagnostik (tombol/input/timer) saat jenis bukti tidak dikenali — memperbaiki task TikTok Like yang mengirim `checkMethod` selain `checkFollow`.
- **Catatan**: Jelajah/surf (situs pengiklan) belum diotomatiskan — wajib tab di depan dan picture check manual; captcha tidak di-bypass. Sesi TurboAbonnes perlu login ulang manual bila sudah berakhir.

### v2.43.1: Fix X/Twitter Like — tombol "tidak ditemukan" di UI X terbaru
- `twLike` kini mencari tombol di **artikel tweet target** sesuai ID status di URL (tidak terkecoh tweet/balasan lain di `main`).
- Deteksi aria-label lebih longgar & multi-bahasa: `Like` / `Likes. Like` / `Liked` / `Suka` / `Menyukai` / `Disukai` (tidak lagi mensyaratkan pola persis `Likes. Like`).
- Fallback: ikon hati (`#icon-heart` / heart di HTML tombol) dan urutan tombol engagement X (`x-engagement-button`: reply → repost → like → bookmark → share).
- Tunggu render hingga **12 detik**; bila tetap gagal, detail log menyebutkan penyebab (mis. halaman X error/timeout `Something went wrong`) dan path halaman.
- Status sudah di-like dikenali dari `aria-pressed="true"`, `data-testid="unlike"`, atau aria-label `Liked`/`Menyukai`.

### v2.43.0: `cli.html` — jembatan Tuntasin Mobile CLI
- Tambah halaman kosong `cli.html` di ekstensi sebagai jembatan CDP untuk CLI versi HP (`tuntasin-mobile`): CLI bisa mengirim `GET_STATE`, `GET_LICENSE`, `ACTIVATE_LICENSE`, `START_BOT`, `STOP_BOT` dari terminal.
- Versi desktop tidak berubah; halaman ini hanya dipakai CLI mobile.

### v2.42.2: Repo `tuntasin-mobile` dijadikan publik + panduan lisensi wajib
- Repo versi HP `https://github.com/fataakromulmuttaqin/tuntasin-mobile` kini **publik** — `git clone` di Termux bisa langsung dijalankan tanpa login/token GitHub.
- Panduan step-by-step versi HP diperjelas: lisensi **wajib diinput** (License Key `ATLIC1...` di halaman Aktivasi Lisensi saat `start.sh`), tanpa lisensi valid tombol Mulai bot ditolak dan mode headless tidak menjalankan bot.

### v2.42.1: Versi HP dipindah ke repo GitHub terpisah `tuntasin-mobile`
- Versi HP (Tuntasin Mobile) kini punya repo sendiri: `https://github.com/fataakromulmuttaqin/tuntasin-mobile` (publik sejak v2.42.2, branch `main`, clone tanpa `-b`). Branch `mobile` di repo ekstensi desktop dihapus.
- Repo desktop (`tuntasin`, branch `main`) murni ekstensi Chrome. Perubahan kode ekstensi disinkronkan ke folder `extension/` di repo `tuntasin-mobile` saat rilis.

### v2.42.0: Pemisahan versi — `main` = ekstensi desktop, branch `mobile` = versi HP
- Folder `mobile/termux/` dipindah ke **branch terpisah `mobile`** (paket mandiri: `install.sh`, `start.sh`, `start-bg.sh`, `stop.sh`, `update.sh`, launcher Chromium, `README.md`, plus salinan kode ekstensi di `extension/`). Branch `main` kini murni ekstensi Chrome desktop.
- Versi HP di-clone dengan `git clone -b mobile ...` lalu installer dijalankan dari root paket HP; update HP memakai `bash update.sh` di branch `mobile`.
- Kode ekstensi di kedua versi tetap sama (satu sumber); setiap rilis ekstensi di `main` disinkronkan ke `extension/` pada branch `mobile`.

### v2.41.0: Versi HP headless + panel kontrol Start/Stop Web Monitor
- `mobile/termux/start-bg.sh` + `launch-chromium-bg.sh`: Chromium `--headless=new` dengan profil & ekstensi yang sama (tanpa jendela / Termux:X11 untuk pemakaian harian; hemat RAM). Mode layar `start.sh` tetap untuk login pertama & ganti setelan.
- `monitor-control.html`: panel kontrol lokal `http://127.0.0.1:8787/control` (tombol ▶ Mulai bot / ■ Hentikan bot, status, log) untuk dibuka dari browser HP; `monitor-server.mjs` menambah `/api/command` (POST/GET one-shot, dukung `MONITOR_PORT`).
- Service worker mem-poll perintah tiap 3 dtk saat bot aktif dan lewat alarm `monitor-cmd` (≤1 menit) saat bot berhenti; tombol bekerja bila Web Monitor aktif di popup.
- Diuji lokal: endpoint panel kontrol (`/control`, POST/GET `/api/command`, validasi action, `/api/state`) lulus.

### v2.40.0: Paket versi HP (Termux + Chromium + Termux:X11)
- Tambah `mobile/termux/`: `install.sh`, `start.sh`, `stop.sh`, `update.sh`, `launch-chromium.sh`, dan `README.md`.
- Installer memasang proot-distro Debian, Chromium ARM64, Openbox, font, Termux:X11, lalu menyalin ekstensi Tuntasin ke `/opt/tuntasin/ekstensi-tuntasin` di dalam Debian.
- Launcher menjalankan Chromium dengan profil persisten, memuat ekstensi yang sama, membuka Dashboard + Popup, dan memakai flag anti-throttle tab background agar service worker bot tetap responsif di HP.
- Ditambah `.gitattributes` (`*.sh text eol=lf`) agar skrip tetap LF saat di-clone di Termux.

### v2.39.0: Gate TikTok like — reload tab TurboAbonnes saat snapshot Livewire basi
- Tab TurboAbonnes yang lama terbuka bisa menyimpan `likesInvite: true` di snapshot Livewire walau setelan TikTok sudah "Liked videos = Everyone" dan halaman segar menunjukkan `likesInvite: false`.
- Saat scan melaporkan gate, bot kini memuat ulang tab `/tasks` (maks 1×/5 menit) lalu scan ulang sebelum memutuskan menutup gate; pesan "butuh setelan" hanya muncul bila hasil scan segar masih terkunci. Upgrade v2.39.0 membuka gate tersimpan dan mengaktifkan cek ulang ini.

### v2.38.0: Gate TikTok like tidak sticky — otomatis terbuka setelah setelan "Liked videos = Everyone"
- `turboSummary.likesGate` kini mengikuti hasil scan terbaru (tidak lagi `|| prev.likesGate`) dan `turboLikesGateClosed` dibuka otomatis saat notifikasi "Make your liked videos public" tidak muncul lagi; jika masih terkunci, scan berikutnya menutup gate lagi.
- Upgrade v2.38.0 membuka gate yang tersimpan agar status dicek ulang; task TikTok Like (PR.Social termasuk 28 order ditolak yang diantrekan ulang, TurboAbonnes, FoxiGrow) eligible begitu cooldown 429 TikTok berakhir.

### v2.37.0: `CAPTCHA_VERIFY_DAILY_LIMITED` = jeda sampai reset harian, quest tidak di-skip
- Saat verifikasi Turnstile FoxiGrow dibalas `CAPTCHA_VERIFY_DAILY_LIMITED`, bot kini menjeda mode FoxiGrow sampai reset harian berikutnya (UTC midnight = 07:00 WIB) tanpa `trapSkip` quest dan tanpa eskalasi `captchaLog` 360 menit — batas harian adalah batas akun, bukan kesalahan quest.
- Sebelumnya kondisi ini memicu jeda 360 menit + quest di-skip 24 jam. Upgrade v2.37.0 menyesuaikan jeda/trap dari kegagalan daily-limit ke jeda reset harian.
- Quest high-value #78383 (Join a Subreddit) sudah terkirim & menunggu review FoxiGrow setelah fix upload bukti v2.36.0; #78671 & #78162 menunggu reset batas captcha harian.

### v2.36.0: Fix upload screenshot bukti FoxiGrow (Authorization Bearer)
- `POST /api/v1/upload/image` sebelumnya dikirim tanpa header `Authorization`, sehingga FoxiGrow membalas HTTP 200 `{success:false, message:"... 401 UNAUTHORIZED ... JWT token is missing"}` → upload screenshot selalu gagal dan verifikasi quest MANUAL/CUSTOM_TASK berakhir `need_proof · QUEST_PROOF_IMAGE_REQUIRED`.
- `foxiUploadImageInPage` kini menyertakan `Authorization: Bearer <questwall_token>` dari localStorage; diuji live berhasil mengembalikan URL gambar (`https://oss.foxiimageview.com/...`).
- Quest high-value Reddit Join a Subreddit (butuh screenshot + link bukti) dan quest `requiresProofImage` lain (mis. Like on Twitter) kini bisa mengirim bukti dan lanjut verify.

### v2.35.0: Fix Turnstile timeout saat tab FoxiGrow background
- `foxiSolveCaptcha` kini mengaktifkan & memfokuskan tab FoxiGrow sebelum merender widget Turnstile (challenge di tab background bisa timeout → sebelumnya memicu jeda 360 menit + trap quest).
- Menunggu checklist hijau hingga ±60 dtk tanpa klik sintetis ke iframe (klik sintetis tidak menembus iframe cross-origin Cloudflare); render widget diulang sekali bila belum hijau. Di tab aktif token Turnstile keluar ±9 dtk.
- Upgrade v2.35.0 melepas jeda captcha 360 menit + trap `foxi:*` captcha_required terbaru + entri `captchaLog` terakhir dari kegagalan solver lama.

### v2.34.0: Fix Reddit join (shadow DOM `shreddit-join-button`)
- UI Reddit baru menaruh tombol Join/Joined di dalam shadow DOM `<shreddit-join-button>`; handler generik (light DOM) selalu gagal `not_found · tombol join tidak ditemukan`.
- Handler baru `rdJoin` menelusuri shadow DOM, mencocokkan `name` subreddit target dari URL `/r/<nama>` (tidak salah klik tombol Join rekomendasi komunitas lain), klik Join, verifikasi atribut `subscribed`/teks Joined, mengenali sudah Joined sebagai `already`, dan scroll ke header agar bukti screenshot menampilkan status Joined.
- Upgrade v2.34.0 membersihkan trap target `tgt:reddit:join:*` dan antrean retry FoxiGrow dari kegagalan handler lama agar quest high-value Join a Subreddit langsung dicoba lagi.

### v2.33.0: High-value "Join a Subreddit" diizinkan lagi (captcha via Turnstile, fallback skip 24 jam)
- Aturan skip 24 jam khusus quest Reddit **"Join a Subreddit"** (high-value: #78671, #78383, #78162 — $0.05 + 0.4 FG) dihapus; ketiga quest kini eligible dan diprioritaskan bot (reward tertinggi).
- Captcha FoxiGrow tetap ditangani lewat widget Turnstile resmi (tunggu checklist hijau ±10–12 dtk → verifikasi token → ulang claim/submit). Jika tetap gagal/timeout → fallback lama: mode FoxiGrow dijeda bertingkat 60→120→240→360 menit dan quest pemicu captcha di-skip 24 jam (`trapSkip foxi:<questId>`).
- Warm-up guard Reddit tetap berlaku (akun `u/cryptoranger3` karma <100 → tahap Probe: maks 2 join/hari). Quest yang sebelumnya sudah tercatat memicu captcha (mis. #70419) tetap di-skip 24 jam.

### v2.32.0: Retry order ditolak dinaikkan ke 5 + antrekan ulang yang layak
- Batas coba ulang lokal order ditolak PR.Social dinaikkan dari **2 → 5 percobaan** (sama dengan batas percobaan PR.Social); order yang ditolak lagi tetap diantrekan selama `tries < 5` dan `serverAttempts < 5`.
- Saat upgrade pertama ke v2.32.0, order rejected berstatus `closed` yang masih punya jatah server (`serverAttempts < 5`, bukan penutupan permanen/link invalid) otomatis diantrekan ulang ke antrean **Coba lagi**; order `started` yang macet > 30 menit dikembalikan ke antrean.
- Alasan penutupan lokal (`closedReason`, mis. `SLOTS_TAKEN`, `LOCAL_RETRY_LIMIT`, `LINK_INVALID`) disimpan terpisah sehingga tidak lagi tertimpa alasan penolakan dari server saat sinkronisasi riwayat.
- Antrean baru diproses dari yang paling baru ditolak dan tetap mematuhi semua filter (platform aktif/tertaut, kuota, cooldown termasuk cooldown 429 TikTok, pacing, trap skip, filter reward minimal).

### v2.31.0: Captcha FoxiGrow (Turnstile) — tunggu checklist hijau ±10 dtk lalu verifikasi
- Saat claim/verify mengembalikan `captchaRequired` (`captchaSiteKey`), bot membuka widget **Cloudflare Turnstile resmi** di tab FoxiGrow (MAIN world) dan **menunggu ±12 detik** sampai checklist/centang hijau — tidak klik instan (klik terlalu cepat = gagal).
- Bila token belum keluar setelah ±12 dtk, bot klik lembut sekali di area checkbox lalu menunggu token; setelah token didapat → `POST /api/v1/captcha/verify` → claim/submit diulang otomatis.
- Bila tetap gagal/timeout → fallback ke aturan lama: jeda captcha FoxiGrow bertingkat + quest di-skip 24 jam.
- Upgrade v2.31.0 melepas jeda captcha FoxiGrow lama sekali agar langsung dicoba dengan handler baru.

### v2.30.0: Link task invalid di-skip & dicek ulang 1 jam sekali (tanpa breaker)
- `mxJoin` mengembalikan status **`invalid_link`** bila link channel/invite MAX dialihkan ke beranda (invite mati/kedaluwarsa).
- Bot membatalkan task, mencatat task & target di `trapSkips` dengan TTL **1 jam**, lalu **langsung lanjut ke task lain**; status `invalid_link` tidak dihitung ke circuit breaker aksi (tidak lagi menjeda semua task MAX Join 180 menit karena link mati).
- Setelah 1 jam, trap kedaluwarsa sehingga task/link tersebut otomatis dicek ulang; jika masih invalid → dilewati lagi 1 jam dan lanjut task lain.
- Upgrade v2.30.0 melepas breaker `max:join` lama yang terpicu dari link mati.

### v2.29.1: FoxiGrow langsung jalan setelah upgrade (skip quest pemicu captcha)
- Saat upgrade ke v2.29.1, jeda captcha FoxiGrow lama (17:25 WIB) dilepas otomatis sekali karena logika skip quest pemicu captcha sudah aktif; FoxiGrow langsung mengambil quest lain (Join a Subreddit tetap dihindari 24 jam).
- Restore tidak lagi memulihkan jeda dari `captchaLog`; jeda captcha baru selalu tersimpan di `gateUntil` (sejak v2.28.1) sehingga tetap dihormati setelah reload.

### v2.29.0: FoxiGrow — quest pemicu captcha dilewati 24 jam (rotasi ke quest lain)
- Saat claim/verifikasi FoxiGrow mengembalikan `captchaRequired`, quest tersebut dicatat `foxi:<questId>` di `trapSkips` dengan TTL **24 jam** (`captcha_required`) selain menjeda mode FoxiGrow seperti biasa (60→120→240→360 menit).
- Quest Reddit **"Join a Subreddit"** (pemicu captcha berulang hari ini) otomatis dihindari selama 24 jam sejak captcha FoxiGrow terakhir → setelah jeda selesai bot mengambil 15 quest lain (Twitter, TikTok, Binance Square, Instagram, TG Group) dan tidak mengulang quest yang sama.
- Tetap tanpa bypass captcha: captcha → jeda + notifikasi + retry nanti.

### v2.28.1: Jeda captcha FoxiGrow tersimpan setelah reload
- **Bug**: `foxiPauseCaptcha` memanggil `saveFoxiState()` sebelum `foxiEnterGatePause` mengisi `foxiGateUntil`, sehingga `foxiState.gateUntil` tersimpan `0`. Setelah reload service worker, FoxiGrow tidak tahu sedang dijeda dan langsung mengambil quest lagi → captcha berulang (eskalasi 360 menit).
- **Fix**: `saveFoxiState()` dipanggil setelah `foxiEnterGatePause`; saat restore, jika `gateUntil` 0/kedaluwarsa tetapi `captchaLog` punya catatan < 6 jam, jeda dipulihkan ke captcha terakhir + 360 menit.

### v2.28.0: Fix MAX Join, GitHub Follow, X Like/Reply, TikTok Comment/Follow, Discord Join
- **MAX Join**: channel yang sudah diikuti tidak menampilkan tombol Join/Request (hanya ikon lonceng; contoh target `max.ru/branding`). Sebelumnya `mxJoin` menganggapnya `not_found` lalu memicu breaker. Kini dikenali `already`; setelah klik Join, hilangnya tombol Join pada halaman channel dianggap sukses; dialog konfirmasi Join ikut diklik.
- **GitHub Follow**: tombol Follow/Unfollow adalah `<input type="submit" value="Follow|Unfollow">` (selector lama hanya `button, a, [role="button"]` → selalu `not_found`). Label kini dibaca dari `value + aria + title`, form tersembunyi diabaikan (`isVisible`), klik tombol terlihat, status `already`/`ok` terverifikasi.
- **X/Twitter Like, Reply, Follow, Repost, Bookmark**: UI X terbaru menghapus `data-testid`; handler kini memakai `aria-label`/`aria-pressed`/teks:
  - Like: tombol `aria-label="... Likes. Like"` → setelah klik `"... Likes. Liked"` + `aria-pressed="true"` (atau `unlike`/`data-testid` lama sebagai fallback).
  - Reply: `textarea[aria-label="Post your reply"]` (atau editor modal) → isi → tombol `Reply` di composer yang sama → verifikasi teks reply muncul.
  - Follow: `button[aria-label="Follow @..."]` → `Following`/`Unfollow @...`.
  - Repost & Bookmark: fallback `aria-label` + menu `role="menuitem"`.
- **TikTok Comment**: alur komentar di video TikTok dikonfirmasi berhasil; ditambah penjagaan host sehingga link task yang bukan `tiktok.com` langsung `not_found` dengan detail jelas.
- **TikTok Follow**: setelah tombol berubah `Following`, bot memeriksa ulang halaman profil (`"relation":1`). Jika TikTok hanya mengubah tombol secara optimistis (`relation:0`) → `failed` dengan detail "follow tidak tersimpan di server (akun TikTok kemungkinan dibatasi/limit follow)" sehingga tidak mengirim bukti sukses palsu ke PR.Social.
- **Discord Join**: server dengan pesan *"This server's features are limited / temporarily lost access"* atau undangan invalid/expired dideteksi cepat → `failed`/`not_found` tanpa loop popup ~2 menit.
- **Upgrade v2.28.0**: breaker tersimpan untuk aksi yang diperbaiki (`max:join`, `github:follow`, `twitter:like/comment/follow/retweet/save`, `tiktok:comment`, `discord:join`) dilepas otomatis sekali via `lastRunVersion`.
- **Diuji live**: GitHub follow ok→already (lalu unfollow), X like ok→already (lalu unlike), X reply ok (lalu dihapus), MAX join channel baru ok + already untuk channel yang sudah diikuti (lalu leave channel), TikTok comment ok, Discord invalid invite not_found cepat, TikTok follow `failed` saat relation 0; unit/static check + `node --check` lulus.
- **Catatan manual**: TikTok Like diblokir PR.Social sampai setelan **Liked videos = Everyone** diubah dari aplikasi TikTok (Profile → ☰ → Settings and privacy → Privacy → Liked videos → Everyone; tidak tersedia di web). Auto-withdraw Foxi/Turbo tetap skip sampai alamat pembayaran diisi; captcha FoxiGrow tetap jeda tanpa bypass.

### v2.27.0: Fix MAX react (web.max.ru) — reaksi pada postingan channel + verifikasi
- **Akar masalah**: aksi `react` di MAX jatuh ke `genericAction` yang hanya mencari tombol bertext/aria `like|react|reaction|suka`. UI MAX memakai tombol ikon `button.reaction` (kanvas emoji, tanpa aria-label) di dalam `div.message[role="presentation"]`, sehingga selalu `not_found · tombol react tidak ditemukan di web.max.ru`.
- **Handler baru `mxReact`**: mendeteksi postingan target dari deep link `max.ru/<channel>/<postId>` (channel terbuka dengan postingan target di atas viewport; pesan terpotong di atas dilewati), lalu:
  1. Hover sintetis postingan → klik tombol `aria-label="Message actions"` → pilih reaksi pertama (👍) di popover `.reactionsSlot` (👍 ada di daftar reaksi task React in MAX PR.Social).
  2. Fallback: klik pill `button.reaction` yang sudah ada pada postingan.
- **Verifikasi**: pill reaksi milik akun ditandai class `reaction--active` dan counter bertambah; pill aktif di-scroll ke tengah agar tampak di screenshot bukti. Bila sudah ada `reaction--active` → `already` tanpa klik ulang. Sign-in wall → `needs_login`.
- **Link mati**: bila MAX mengalihkan link postingan ke beranda (`/`) → cepat `not_found` dengan detail "link postingan MAX dialihkan ke beranda (postingan tidak ditemukan)" (tidak menunggu lama).
- **Upgrade**: saat pertama kali jalan di v2.27.0, circuit breaker `max:react` yang tersimpan dari versi lama dilepas otomatis sekali (lewat `lastRunVersion`) supaya task React in MAX langsung dicoba lagi.
- **Diuji**: 18 unit test (fake DOM: picker 👍, already, fallback pill, redirect beranda, login wall, routing & target) + uji live di web.max.ru (postingan baru, postingan lama, sudah react, paksa jalur menu tanpa pill terlihat, link invalid) — semua lulus dan reaksi uji dibersihkan lagi.

### v2.26.0: Auto-withdraw hanya jalan jika ada payment tersimpan (selain itu skip & manual)
- **PR.Social**: `pickAutoWithdrawMethod` dicek sebelum submit. Bila tidak ada metode/alamat pembayaran tersimpan di `withdraw.addresses` (atau tidak ada metode tersedia), auto-withdraw **dilewati** dengan `blockedKey: no_saved_payment` (info + notifikasi sekali, tanpa POST `/api/wallet/withdraw` dan tanpa ulang tiap menit). Begitu user menyimpan alamat di halaman Dompet PR.Social, block dibersihkan dan auto-withdraw aktif kembali.
- **FoxiGrow**: alamat USDT BEP20 di Setelan adalah payment tersimpan. Jika kosong/tidak valid → `maybeAutoWithdrawFoxi` langsung skip (tidak refresh wallet, tidak panggil `/payout/withdraw`, notifikasi + pesan Telegram hanya sekali). Setelah alamat diisi valid, auto-withdraw berjalan normal.
- **TurboAbonnes**: jika Wallet belum punya payout address (`payoutAddressSet: false`) → auto-withdraw skip tanpa membuka alur withdraw; pesan + notifikasi + Telegram sekali (`skipKey: no_saved_payment`). Setelah payout address ditambahkan di Wallet, auto-withdraw aktif kembali; jika masih terkunci (<20 task approved) tetap dijeda seperti sebelumnya.
- **UI**: catatan dompet popup (FoxiGrow/TurboAbonnes) & dashboard menampilkan alasan "auto-withdraw dilewati" dari `lastMessage`; `prSync`/snapshot menyimpan `savedPaymentCount` (jumlah metode/alamat tersimpan PR.Social).
- **Diuji**: 14 test otomatis lulus — PR tanpa saved payment (0 POST, 1 notifikasi meski dipanggil ulang), PR dengan saved payment (POST withdraw 1× dengan alamat tersimpan), Foxi tanpa alamat (skip total, 1 notifikasi), Foxi dengan alamat (auto jalan), Turbo tanpa payout address (skip, 0 op withdraw, 1 notifikasi), Turbo dengan payout address tapi terkunci (skipKey dibersihkan, tidak withdraw), `savedPaymentCount` 1/0.

### v2.25.1: Tab Wallet TurboAbonnes dimuat ulang sebelum scan
- `turboEnsureWalletTab` kini me-reload halaman `app.turboabonnes.com/wallet` sebelum `walletScanFull` (baik tab milik bot maupun tab yang sudah ada). Sebelumnya tab Wallet yang lama terbuka bisa menampilkan saldo DOM basi (mis. €0,0026) padahal riwayat Livewire sudah €0,0071 — sekarang saldo & riwayat selalu segar dan sama dengan dashboard.

### v2.25.0: Pendapatan & penarikan disamakan dengan dashboard tiap platform
- **PR.Social**: `refreshMyTasks` (`/api/cabinet/my-tasks`: periods today/all, counts) + `refreshPrWalletSummary` (`/api/cabinet/wallet`: `balance`, `earned`, `payouts.paid {n,sum}`, `payouts.waiting`, `pending`, `hot` hold/queue/sending). Ringkasan disimpan di `prSync` dan diperbarui tiap 60 dtk saat bot jalan + saat popup dibuka (`REFRESH_PRS_DATA`).
- **FoxiGrow**: `/payout/rewards/all` (semua halaman) untuk total & hari ini (USDT + FG); `/payout/history` (semua halaman) untuk **total ditarik** (status paid/completed) dan **sedang ditarik** (pending/processing/review); status rejected/failed diabaikan. `withdrawnUsd`, `withdrawnCount`, `withdrawPendingUsd`, `withdrawPendingCount` masuk `foxiWallet`.
- **TurboAbonnes**: `walletScanFull` membaca kartu History Wallet via Livewire: tab **Earnings** (All time) untuk total pendapatan + baris **Today** untuk progres hari ini & jumlah task, tab **Payouts** (All time) untuk total ditarik & yang masih pending (fallback: bagian Withdrawals di wallet-desk). Riwayat kini terstruktur (tanggal, judul, keterangan, nominal). Counter harian & dalam tinjauan tidak lagi ter-reset 0 saat halaman task tidak menampilkan teks counter.
- **Tampilan**: popup menambah baris **Ditarik** di ringkasan PR.Social/FoxiGrow/TurboAbonnes; dashboard menambah **Saldo dompet** (PR.Social) & **Total ditarik (n×)** di ketiga kartu + subteks "Hari ini +", "Ditarik", "Saldo"; catatan dompet menampilkan jumlah penarikan & dana yang sedang ditarik. Laporan Telegram memuat **Saldo dompet**, **Total ditarik (n× penarikan)**, **Sedang ditarik**, dan **Progres hari ini (+)** per platform.
- **Diuji**: 16 unit test (normalisasi dompet PR.Social, FoxiGrow, TurboAbonnes + laporan Telegram) lulus; scan langsung Wallet TurboAbonnes di browser membaca saldo €0,0071, pendapatan all-time €0,0071 (1 baris Tasks, 4 task), total ditarik €0, Payouts kosong — sama dengan dashboard.

## Struktur file

| File | Fungsi |
|------|--------|
| `manifest.json` | Manifest ekstensi (MV3) |
| `sw.js` | Service worker / engine bot + updater |
| `cs-actions.js` | Handler aksi DOM per platform |
| `cs-instagram.js`, `cs-prsocial.js` | Content script pendukung |
| `popup.html`, `popup.css`, `popup.js` | Popup UI Tuntasin |
| `dashboard.html`, `dashboard.css`, `dashboard.js` | Dashboard/monitor |
| `monitor-server.mjs`, `start-monitor.bat` | Web monitor lokal opsional |
| `version.json` | Metadata versi & changelog untuk Cek Update |
| `license-core.js` | Verifikasi lisensi Ed25519 (`ATLIC1`) + penjaga jam/HWM (dipakai service worker) |
| `license.html`, `license.css`, `license.js` | Halaman aktivasi lisensi Tuntasin |
| `CARA-PAKAI.md` | Panduan lengkap |
| `update-config.json` | **Lokal, tidak di-commit** — token GitHub repo privat |
| `telegram-config.json` | **Lokal, tidak di-commit** — token bot Telegram, chat ID, interval laporan (contoh: `telegram-config.example.json`) |

## Instalasi

### Browser yang didukung

- Chrome, Chromium, Edge, Brave, atau browser lain berbasis Chromium dengan versi **Chrome 116+** (Manifest V3).
- Firefox dan Safari belum didukung langsung karena memakai manifest Chrome.
- Tidak ada proses build/npm — semua file ekstensi sudah siap pakai.

### Instalasi di browser yang sama

1. Buka `chrome://extensions` (Chrome/Chromium/Edge) atau halaman ekstensi browser ego.
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked** → pilih folder ekstensi ini (atau **Reload** jika sudah terpasang).
4. Login ke `https://pr.social` dan akun sosial yang ditautkan di browser yang sama.
5. Buka popup → **Mulai bot**.

### Install di browser lain / komputer lain (dari repo privat)

Repo ini **private**: `https://github.com/fataakromulmuttaqin/tuntasin` (branch `main`). Untuk mendownload ZIP/clone, kamu harus login GitHub yang punya akses ke repo (atau memakai token).

1. **Ambil file ekstensi** (pilih salah satu):
   - **Download ZIP:** login GitHub → buka repo → **Code → Download ZIP** → ekstrak.
   - **Git clone:** `git clone https://github.com/fataakromulmuttaqin/tuntasin.git tuntasin-extension`
   - **Dari ekstensi lama:** tombol **Unduh update** di popup juga menghasilkan ZIP `Tuntasin-v<versi>.zip`.
2. Pastikan folder yang akan dipilih berisi langsung `manifest.json`, `sw.js`, `cs-actions.js`, `popup.html`, folder `icons/`, dan file pendukung lain. Jika hasil ekstrak berlapis (`tuntasin-main/tuntasin-main`), pilih folder paling dalam yang berisi `manifest.json`.
3. Di browser baru: buka `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`) → aktifkan **Developer mode** → klik **Load unpacked** → pilih folder tadi.
4. Pastikan kartu ekstensi menampilkan **Tuntasin v2.44.7** tanpa tombol **Errors**.
5. Login di browser baru ke `https://pr.social` dan semua akun sosial yang akan dipakai (Instagram, TikTok, YouTube, Telegram Web, GitHub/X, dll), lalu tautkan akun tersebut di PR.Social.
6. Buka popup Tuntasin → tab **Setelan** → atur jaringan aktif, pagu per platform, dan filter reward → klik **Mulai bot**.

Yang perlu diperhatikan saat pindah browser:

- **Sesi login dan cookie tidak ikut pindah** — harus login ulang di browser baru.
- **Data lokal tidak disinkronkan otomatis**: setelan, log, riwayat, `updateCache`, dan antrean retry (`failedOrders`) tersimpan di storage masing-masing browser.
- **`update-config.json` tidak ada di repo/ZIP** (memang di-gitignore). Salin dari folder lama atau buat baru jika ingin tombol **Cek update** berfungsi.
- **`telegram-config.json` juga tidak ikut repo/ZIP** (berisi token bot Telegram). Salin dari folder lama, atau isi token & chat ID lewat tab **Setelan → Laporan Telegram**.
- **Satu akun PR.Social sebaiknya hanya dijalankan satu bot pada saat bersamaan.** Hentikan bot di browser lama sebelum memulai di browser baru agar tidak rebutan task/status in-progress.
- **Web Monitor bersifat opsional.** Untuk mengaktifkannya: install Node.js, jalankan `start-monitor.bat` (Windows) atau `node monitor-server.mjs`, buka `http://127.0.0.1:8787`, lalu aktifkan **Kirim ke Web Monitor** di tab Setelan. Tanpa ini bot tetap berjalan normal.

## Update dari repo privat

Repo ini **private**. Ekstensi membaca `version.json` dari branch `main` lewat GitHub API.

### Konfigurasi token (sekali per mesin)

Buat file `update-config.json` di folder ekstensi ini (sudah masuk `.gitignore`, jangan pernah di-commit):

```json
{
  "owner": "fataakromulmuttaqin",
  "repo": "tuntasin",
  "branch": "main",
  "metaPath": "version.json",
  "token": "TOKEN_GITHUB_ANDA"
}
```

Token butuh akses baca ke repo privat (fine-grained PAT dengan izin **Contents: Read-only**, atau token `gh auth token`). Tanpa token, repo privat akan mengembalikan HTTP 404/401. File ini **tidak ikut** saat mendownload ZIP repo, jadi perlu disalin dari folder lama atau dibuat ulang di browser/komputer baru.

### Cara kerja tombol Cek update

1. Popup mengirim pesan `CHECK_UPDATE` ke service worker.
2. Service worker memanggil GitHub Contents API untuk `version.json` di repo privat (dengan header `Authorization: Bearer <token>`).
3. Versi dibandingkan (`semver` angka); jika versi repo > versi manifest, popup menampilkan banner update + changelog.
4. **Unduh update** memanggil `GET_UPDATE_DOWNLOAD`, service worker mengembalikan URL zipball branch + header auth, popup mengunduh ZIP dan menyimpannya sebagai `Tuntasin-v<versi>.zip`.
5. Ekstrak ZIP menimpa folder ekstensi lama (jangan hapus `update-config.json` lokal), lalu klik **Reload** di halaman ekstensi.

Cek otomatis berjalan saat service worker mulai dan dicek ulang maksimal setiap 6 jam. Pengingat yang ditutup disimpan di `updateCache` dan akan muncul lagi saat versi repo naik.

### Merilis update baru

1. Ubah kode ekstensi.
2. Naikkan `version` di `manifest.json` (dan label versi di popup/docs).
3. Perbarui `version.json` di root repo: `version`, `releasedAt`, `changelog`.
4. Commit & push ke `main`.
5. Pengguna menekan **Cek update** (atau menunggu cek otomatis) untuk menarik versi baru.

## Keamanan

- Jangan pernah commit `update-config.json`; file itu berisi token GitHub.
- Jangan membagikan folder ekstensi yang masih berisi `update-config.json` (hapus dulu atau gunakan `.gitignore` saat zip).
- Bot memakai sesi login browser yang sama seperti pengerjaan manual; tetap patuhi aturan/limit masing-masing platform.
- Saat captcha TikTok muncul, selesaikan slider manual di browser yang sama; bot akan berhenti aman dan memberi cooldown, bukan mencoba menembus captcha.
