# Tuntasin v2.44.7 - Panduan Lengkap

> **Baru di v2.44.7 - Mode cepat opsional + prioritas nilai besar:**
> - **Mode cepat** (tab Setelan, global, default nonaktif): pagu efektif **like & view**
>   naik otomatis dalam batas aman (Instagram like 16/jam·130/hari, TikTok like 15/jam·130/hari,
>   view 45/jam·190/hari, X like 8/50 · view 24/110) dan istirahat manusiawi 4–9 mnt menjadi
>   2–4 mnt (25%: 9–16 mnt → 4–7 mnt). Pagu follow, komentar IG/YouTube (2/jam · 10/hari),
>   jeda captcha 10–15 dtk, jeda upload 15–20 dtk, screenshot full-page, dan breaker tetap.
> - **Prioritas nilai besar** (di tiap tab mode; USD untuk PR.Social/FoxiGrow, EUR untuk
>   TurboAbonnes; default nonaktif, ambang 0.05): task bernominal ≥ ambang dideteksi
>   (jumlah + total nominal muncul di popup) dan dikerjakan lebih dulu sebelum retry
>   bernominal kecil. Di TurboAbonnes semua halaman task dipindai dulu agar task bernilai
>   besar di halaman mana pun tidak terlewat. Kuota, pacing, cooldown, breaker, trap skip,
>   dan filter reward minimal tetap berlaku.

> **Baru di v2.44.6 - Kurangi task IG/TikTok batal karena gangguan sesaat:**
> - **Upload bukti PR.Social & Premium**: tiap percobaan dibatasi 40 dtk; bila gagal
>   jaringan (`Failed to fetch`/HTTP_0/timeout) bot mencoba ulang hingga **4x** dengan
>   jeda 2,5/6/12 dtk, dan tab PR.Social disegarkan setelah 2x gagal agar koneksi macet
>   tidak langsung membatalkan task yang komentarnya sudah terlanjur dikirim.
> - **Follow Instagram/TikTok**: bila tombol Follow tidak ditemukan, profil dimuat ulang
>   sekali lalu aksi dicoba lagi sebelum task dibatalkan. Tombol IG berstatus
>   `Friends`/`Teman` dianggap sudah follow (bukan `not_found`).
> - **Follow TikTok dibatasi**: bila UI menampilkan `Following` tetapi server TikTok
>   menyimpan relation 0, aksi follow TikTok langsung dijeda 60 menit (bertingkat
>   3j/6j) agar task sejenis tidak diambil lalu dibatalkan berulang.

> **v2.44.5 - Screenshot full-page & jeda upload 15–20 detik sebelum submit:**
> - **Screenshot bukti penuh**: semua bukti screenshot (PR.Social, Premium, FoxiGrow,
>   TurboAbonnes) diambil **full-page/full-screen** — bukan potongan viewport. Utamanya
>   lewat `chrome.debugger` (`Page.captureScreenshot` dengan `captureBeyondViewport`,
>   maks 1920×5200 JPEG) lalu fallback maximize + `captureVisibleTab`. Validasi gambar
>   kosong dan retake otomatis tetap berlaku.
> - **Jeda upload 15–20 detik sebelum submit** di ketiga platform: PR.Social/Premium
>   (sebelum POST multipart `/submit` karena upload+submit satu request), FoxiGrow
>   (setelah `/api/v1/upload/image` sebelum `/submit` atau `/submit-step`), dan
>   TurboAbonnes (setelah `wire.upload` screenshot selesai sebelum `wire.call('submit')`,
>   termasuk jalur timer dan kirim ulang task ditolak). Jeda bisa dibatalkan saat bot dihentikan.
> - **Izin ekstensi baru `debugger`**: setelah update, buka `chrome://extensions` lalu
>   reload ekstensi Tuntasin (atau `./tuntasin update` di versi HP) agar izin aktif.

> **Baru di v2.44.4 - TikTok Like & Komentar: verifikasi stabil, tidak kirim hasil palsu:**
> - **Like/Favorite TikTok** tidak lagi lolos hanya karena `apiCheck`; tombol harus
>   benar-benar aktif (`aria-pressed`/Unlike/warna pink baru) dan bertahan ±1,8 dtk.
>   UI TikTok bisa optimistis (hati merah) walau server tidak menyimpan like.
> - **Komentar TikTok** hanya dianggap sukses bila teks tampil di daftar komentar
>   resmi (`comment-level-1`) **dan** author-nya akun yang dipakai (`/@username`),
>   lalu bertahan ±1,8 dtk — mencegah false-positive dari komentar user lain yang
>   teksnya sama. Bila hilang/ditahan TikTok → `unconfirmed` (tidak dikirim ke PR.Social).
> - **Status `unconfirmed`** ikut dihitung circuit breaker aksi.
> - **Circuit breaker Like per platform**: ≥2 like ditolak PR.Social dalam 6 jam →
>   semua aksi like platform dijeda 6 jam lalu 12 jam (termasuk antrean coba ulang).

> **Baru di v2.44.3 - FoxiGrow: diam 10 dtk setelah start & bukti X Live Broadcast:**
> - Setelah quest FoxiGrow di-start/claim, bot diam dulu **10–12 detik** sebelum membuka
>   target/mengerjakan aksi (dan 10–12 dtk setelah captcha terverifikasi sebelum claim ulang).
> - Task **Twitter (X) Live Broadcast View (5 minutes)**: video live diputar & dicek tetap
>   playing selama 5 menit; sebelum screenshot video di-scroll ke tengah + username (@handle)
>   dipastikan terlihat di sidebar/menu akun; bila tidak terlihat, ditambah screenshot halaman
>   X `/home` yang menampilkan akun (keduanya diunggah sebagai bukti).

> **Baru di v2.44.2 - Mitigasi komentar gagal/disembunyikan platform:**
> - Handler komentar (IG/YouTube/TikTok/X/generic) tidak lagi menganggap kolom input yang
>   kosong sebagai sukses — komentar harus benar-benar tampil di DOM; jika tidak, task
>   dibatalkan dengan status `unconfirmed` sebelum dikirim ke PR.Social.
> - Order komentar yang ditolak "Komentar tidak dapat dikonfirmasi" tidak diulang otomatis;
>   circuit breaker menjeda semua komentar platform itu 6–12 jam bila ≥2 penolakan dalam 6 jam.
> - Kuota komentar Instagram & YouTube diturunkan sementara ke maks **2/jam & 10/hari**.

> **Baru di v2.44.1 - Captcha: tunggu 10–15 detik dulu:**
> - Saat captcha/verifikasi muncul (`verify you are human`, `complete the captcha`, `verify to
>   continue`, `drag the slider`, `fit the puzzle`, `turnstile`, `robot`, `challenge`), bot menunggu
>   **10–15 detik** dulu lalu cek ulang (hingga 2 putaran) sebelum menganggapnya pembatasan/manual.
> - Bila captcha hilang setelah menunggu, aksi/task lanjut otomatis; bila tetap ada, fallback lama
>   (jeda platform / manual / skip) berlaku.

> **Baru di v2.44.0 - Task menonton/iklan di 3 platform:**
> - **PR.Social**: alur resmi tonton YouTube (`watch-open` → tonton `watch_sec` → subscribe/like →
>   api-check, `too_fast`+`watch` = tonton ulang), aksi Tayangan iklan (`ads_view`/`bot_ads_view`/
>   `search_ads_view`) didukung; timeout & tunggu tonton s/d 15 menit. Jelajah/surf belum (butuh
>   tab depan + picture check manual, captcha tidak di-bypass).
> - **FoxiGrow**: durasi VIEW dihormati (Live Broadcast View 5 menit = tonton 300 dtk) & quest
>   `KEYWORD_SEARCH` (cari + tonton YouTube 3 menit + like + share + screenshot bukti).
> - **TurboAbonnes**: deteksi tombol cek (`check*/verify*/confirm*`, `checkMethod` dinamis),
>   tunggu durasi task view, cabang verifikasi timer, log diagnostik bukti tak dikenal.

> **Baru di v2.43.1 - Fix X/Twitter Like "tombol Like X tidak ditemukan":**
> - Tombol Like dicari di artikel tweet target (sesuai ID status), aria-label Like/Liked/Suka/Menyukai
>   dibuat lebih toleran, fallback ikon hati & urutan tombol engagement; tunggu render 12 dtk + detail error.

> **Baru di v2.43.0 - `cli.html` untuk Tuntasin Mobile CLI:**
> - Halaman kosong `cli.html` menjadi jembatan CDP agar CLI Termux bisa mengontrol ekstensi
>   (start/stop/status/logs/lisensi) tanpa membuka UI popup/dashboard. Versi desktop tetap sama.

> **Baru di v2.42.2 - Repo versi HP publik + panduan lisensi wajib:**
> - Repo **tuntasin-mobile** kini **publik**: `git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp`
>   bisa langsung dijalankan di Termux tanpa login GitHub.
> - Lisensi **wajib aktif**: tempel License Key `ATLIC1...` di halaman **Aktivasi Lisensi** saat `bash start.sh`
>   lalu klik **Aktifkan Lisensi**. Tanpa lisensi valid bot tidak bisa dimulai (termasuk mode headless).

> **Baru di v2.42.1 - Versi HP pindah ke repo GitHub terpisah:**
> - **Versi HP / Tuntasin Mobile:** `https://github.com/fataakromulmuttaqin/tuntasin-mobile` (repo publik,
>   branch `main`). Clone: `git clone https://github.com/fataakromulmuttaqin/tuntasin-mobile.git ~/tuntasin-hp`,
>   lalu `bash install.sh`, `bash start.sh` (login/setelan), `bash start-bg.sh` (harian headless).
> - Repo ini (`tuntasin`) murni **versi asli ekstensi Chrome desktop**; branch `mobile` sudah dihapus.

> **Baru di v2.42.0 - Dua versi terpisah:**
> - Branch `main` (repo ini) = **versi asli ekstensi Chrome desktop** saja.
> - **Versi HP (Termux/Chromium)** ada di branch `mobile` (paket mandiri + salinan ekstensi).
>   Clone: `git clone -b mobile https://github.com/fataakromulmuttaqin/tuntasin.git ~/tuntasin-hp`,
>   lalu `bash install.sh`, `bash start.sh` (login/setelan), `bash start-bg.sh` (harian headless).

> **Baru di v2.41.0 - Versi HP headless + panel kontrol Start/Stop:**
> - `mobile/termux/start-bg.sh` menjalankan Chromium `--headless=new` + ekstensi Tuntasin yang sama tanpa
>   jendela/Termux:X11 (profil sama dengan mode layar `start.sh` yang tetap dipakai untuk login pertama).
> - Panel kontrol lokal `http://127.0.0.1:8787/control` (dibuka dari browser HP) punya tombol Mulai/Hentikan
>   bot + status & log; butuh Web Monitor aktif di popup Tuntasin.

> **Baru di v2.40.0 - Versi HP (Android via Termux):**
> - Paket `mobile/termux/`: `install.sh`, `start.sh`, `stop.sh`, `update.sh` menjalankan ekstensi Tuntasin
>   yang sama di Chromium ARM64 + Termux:X11 di dalam proot-distro Debian. Panduan: `mobile/termux/README.md`.

> **Baru di v2.39.0 - Gate TikTok like: reload tab TurboAbonnes saat snapshot Livewire basi:**
> - Jika scan melaporkan gate likes TikTok, tab `/tasks` dimuat ulang dulu (maks 1×/5 menit) lalu scan ulang;
>   snapshot `likesInvite` lama tidak lagi menahan gate TikTok like saat setelan sudah "Liked videos = Everyone".

> **Baru di v2.38.0 - Gate TikTok like otomatis terbuka setelah setelan "Liked videos = Everyone":**
> - Status gate TikTok like kini mengikuti scan terbaru (tidak sticky); saat notifikasi "Make your liked
>   videos public" tidak muncul lagi, gate dibuka otomatis dan task TikTok Like kembali dikerjakan
>   (tetap menunggu cooldown 429 TikTok berakhir). Bila masih terkunci, scan menutup gate lagi.

> **Baru di v2.37.0 - Batas captcha harian FoxiGrow (`CAPTCHA_VERIFY_DAILY_LIMITED`):**
> - Batas verifikasi captcha harian bukan kesalahan quest: mode FoxiGrow dijeda sampai reset harian
>   berikutnya (±07:00 WIB / UTC midnight), quest **tidak** di-skip 24 jam dan eskalasi 360 menit tidak dipakai.

> **Baru di v2.36.0 - Fix upload screenshot bukti FoxiGrow:**
> - Upload bukti ke `/api/v1/upload/image` kini memakai header `Authorization: Bearer <questwall_token>`;
>   sebelumnya tanpa header sehingga selalu ditolak (`JWT token is missing`) dan quest MANUAL/CUSTOM_TASK
>   gagal `need_proof · QUEST_PROOF_IMAGE_REQUIRED`.
> - Quest high-value Reddit Join a Subreddit dan quest `requiresProofImage` lain bisa mengirim bukti lengkap.

> **Baru di v2.35.0 - Fix Turnstile timeout saat tab FoxiGrow background:**
> - Sebelum merender Turnstile, tab FoxiGrow diaktifkan & difokuskan dulu; bot menunggu checklist hijau
>   hingga ±60 dtk tanpa klik sintetis ke iframe dan mengulang widget sekali bila belum hijau.
> - Jeda captcha 360 menit + trap quest dari kegagalan solver lama dilepas otomatis saat upgrade.

> **Baru di v2.34.0 - Fix Reddit join (tombol Join di shadow DOM):**
> - Tombol Join/Joined Reddit baru ada di dalam shadow DOM `<shreddit-join-button>`; handler `rdJoin`
>   menelusuri shadow DOM, mencocokkan subreddit target dari URL `/r/<nama>`, klik Join, lalu verifikasi
>   atribut `subscribed` / teks **Joined** (sudah Joined → `already`). Trap target Reddit join lama
>   dibersihkan otomatis saat upgrade agar quest high-value langsung dicoba lagi.

> **Baru di v2.33.0 - High-value "Join a Subreddit" diizinkan lagi:**
> - Aturan skip 24 jam khusus quest Reddit **Join a Subreddit** (#78671, #78383, #78162 — $0.05 + 0.4 FG)
>   dihapus; bot kini mengerjakannya (prioritas reward tertinggi).
> - Captcha tetap ditangani Turnstile (tunggu checklist hijau ±10-12 dtk → verifikasi → ulang claim/submit);
>   jika gagal/timeout → fallback jeda FoxiGrow bertingkat + quest di-skip 24 jam.
> - Warm-up guard Reddit tetap berlaku (karma <100 tahap Probe: maks 2 join/hari).

> **Baru di v2.32.0 - Batas coba ulang order ditolak PR.Social naik 2 → 5 + antrekan ulang yang layak:**
> - Batas coba ulang lokal order ditolak dinaikkan dari 2 menjadi **5 percobaan** (sama dengan batas PR.Social).
> - Saat upgrade ke v2.32.0, order `closed` yang masih punya jatah server (`serverAttempts < 5`) otomatis
>   diantrekan ulang ke antrean **Coba lagi**; order `started` yang macet > 30 menit dikembalikan ke antrean.
> - Kode alasan penutupan (`closedReason`) kini disimpan terpisah dan tidak tertimpa alasan dari server saat sync.
> - Antrean tetap mematuhi kuota, pacing, cooldown (termasuk 429 TikTok), trap skip, dan filter reward minimal.

> **Baru di v2.31.0 - Captcha FoxiGrow ditangani via Turnstile (tunggu checklist hijau):**
> - Saat FoxiGrow meminta captcha, bot menunggu widget Turnstile ±10-12 detik sampai hijau,
>   lalu verifikasi token dan lanjut claim/submit (tidak klik instan).
> - Jika tetap gagal, fallback ke jeda captcha bertingkat + quest di-skip 24 jam.

> **Baru di v2.30.0 - Link task invalid di-skip & dicek ulang 1 jam sekali:**
> - Link channel/invite MAX yang mati (dialihkan ke beranda) tidak lagi memicu breaker 180 menit;
>   task dicatat `invalid_link`, di-skip 1 jam, dan bot langsung melanjutkan task lain.
> - Setelah 1 jam, link dicek ulang otomatis; jika masih mati dilewati lagi 1 jam.

> **Baru di v2.29.1 - FoxiGrow langsung jalan setelah upgrade:**
> - Jeda captcha FoxiGrow lama dilepas otomatis sekali saat upgrade karena logika skip quest
>   pemicu captcha sudah aktif; bot langsung mengambil quest lain tanpa menunggu 17:25 WIB.
> - Quest `Join a Subreddit` tetap dihindari 24 jam; setiap quest yang memicu captcha di-skip 24 jam.

> **Baru di v2.29.0 - FoxiGrow: quest pemicu captcha dilewati 24 jam:**
> - Quest yang memicu captcha (mis. `Join a Subreddit` #78383) tidak diulang setelah jeda; bot
>   melewatinya 24 jam dan mengambil quest lain.
> - Tetap tanpa bypass captcha: jeda mode FoxiGrow bertingkat 60→120→240→360 menit tetap berjalan.

> **Baru di v2.28.1 - Jeda captcha FoxiGrow tersimpan:**
> - Jeda captcha FoxiGrow (60→120→240→360 menit) kini disimpan setelah `gateUntil` di-set, sehingga
>   reload service worker tidak memicu bot mengambil quest FoxiGrow lagi saat masih dijeda.

> **Baru di v2.28.0 - Fix MAX Join, GitHub Follow, X Like/Reply, TikTok Comment/Follow, Discord Join:**
> - **MAX Join**: channel yang sudah diikuti (tanpa tombol Join) dikenali `already`; join channel baru
>   terverifikasi saat tombol Join hilang.
> - **GitHub Follow**: tombol `<input type=submit value="Follow">` kini terdeteksi & diklik.
> - **X Like/Reply**: mengikuti UI X terbaru (aria-label `Likes. Like` / textarea `Post your reply`).
> - **TikTok Follow**: verifikasi `relation:1` setelah klik; jika follow tidak tersimpan di server TikTok
>   → `failed` (tidak mengirim sukses palsu ke PR.Social).
> - **TikTok Comment** berjalan di video TikTok; link non-TikTok langsung `not_found`.
> - **Discord Join**: invite invalid/expired atau server "features limited" gagal cepat tanpa loop.
> - **Manual**: TikTok Like butuh setelan **Liked videos = Everyone** di aplikasi TikTok
>   (Profile → ☰ → Settings and privacy → Privacy → Liked videos → Everyone) karena PR.Social memblokir
>   like selama liked videos disembunyikan dan setelan ini tidak ada di web.

> **Baru di v2.27.0 - Fix MAX react (web.max.ru):**
> - Task **React in MAX** kini memakai handler khusus: buka postingan channel dari link target, hover
>   postingan → menu **Message actions** → pilih reaksi **👍** (reaksi pertama yang juga diterima task
>   PR.Social), lalu verifikasi pill reaksi berubah aktif (`reaction--active`) dan counter bertambah.
> - Bila sudah pernah bereaksi → `already` (tidak klik ulang). Bila link postingan tidak valid dan
>   dialihkan ke beranda → `not_found` cepat dengan detail jelas; sign-in wall → `needs_login`.
> - Jeda otomatis (`max:react`) dari versi lama dilepas otomatis sekali saat upgrade ke v2.27.0.

> **Baru di v2.26.0 - Auto-withdraw hanya jika payment tersimpan:**
> - Jika platform terbaca **belum ada metode/alamat pembayaran tersimpan** (PR.Social: `withdraw.addresses`
>   kosong; FoxiGrow: alamat USDT BEP20 di Setelan kosong; TurboAbonnes: payout address belum diisi),
>   auto-withdraw **dilewati** — tidak submit, tidak diulang-ulang, hanya info sekali, dan penarikan
>   dilakukan manual.
> - Begitu daftar payment tersimpan sudah ada (alamat/metode tersimpan di platform atau Setelan),
>   auto-withdraw berjalan otomatis lagi.

> **Baru di v2.25.1:** Tab Wallet TurboAbonnes dimuat ulang sebelum setiap scan (60 dtk & refresh
> popup) sehingga saldo & riwayat selalu segar, tidak lagi membaca DOM basi saat tab sudah lama terbuka.

> **Baru di v2.25.0 — Pendapatan & Penarikan Disamakan dengan Dashboard Tiap Platform:**
> - **Progres hari ini (+)**, **Total pendapatan**, **Total ditarik (n×)**, dan **Saldo** kini dibaca
>   langsung dari data dashboard/dompet masing-masing platform: PR.Social (`/api/cabinet/wallet` +
>   `/api/cabinet/my-tasks`), FoxiGrow (`/payout/rewards/all` + `/payout/history`), TurboAbonnes
>   (tab Earnings & Payouts all-time di History Wallet).
> - Popup & dashboard menampilkan baris **Ditarik** dan kartu **Saldo dompet / Total ditarik**;
>   laporan Telegram menampilkan saldo, total ditarik, dana yang sedang ditarik, dan progres hari ini.
> - Riwayat saldo TurboAbonnes kini terstruktur (tanggal, judul, Today/Yesterday, nominal) dan counter
>   harian/tinjauan tidak lagi ter-reset 0 saat pindah halaman task.

> **Baru di v2.24.0 — Popup & Dialog Otomatis di Semua Platform:**
> - **Bot mengambil keputusan sendiri saat popup muncul**: cookie/consent → tolak; open-in-app,
>   notifikasi, install, newsletter → *Continue in browser / Stay on web / Not now / tutup* (tidak
>   pernah klik *Open in app / Turn on / Allow*); konfirmasi alur task (Join channel/grup/server,
>   Accept Invite, age gate 18+, rules + checkbox, konfirmasi follow/like) → setujui; error
>   sementara (*Something went wrong / Try again*) → klik *Try again/Reload* lalu aksi diulang.
> - **Popup login/signup tidak pernah diklik/ditutup**; bila menutupi halaman dan aksi gagal → bot
>   memutuskan `needs_login` (jeda platform + minta login ulang), bukan gagal/selesai palsu.
> - **Watcher popup saat aksi** (tiap 1,2 dtk, kategori aman) + retry otomatis hingga 2× bila popup
>   ditangani sebelum/selama aksi gagal. Dialog share/repost tidak diganggu.
> - **Discord**: *Open Discord/Open in app* tidak lagi dianggap selesai tanpa bukti member; onboarding
>   server (rules/checkbox, age gate, Next/Continue/Finish) ditangani. **Telegram**: konfirmasi Join
>   Channel/Group & Start bot ditangani + sukses diverifikasi. **Instagram**: modal login → needs_login.
> - **Dialog native** alert/confirm/prompt ditekan otomatis; pola deteksi pembatasan yang terlalu
>   luas dihapus agar error sementara tidak salah memicu jeda platform 60 menit.

> **Baru di v2.23.0 — Audit Log, Anti-Spam Kegagalan, Captcha FoxiGrow Global & Laporan Pendapatan Telegram:**
> - **Laporan pendapatan Telegram**: tab **Setelan → Laporan Telegram** mengirim ringkasan pendapatan
>   **PR.Social (USD)**, **FoxiGrow (USDT + FG Coin + check-in)**, dan **TurboAbonnes (EUR + dalam
>   tinjauan + progres withdraw + tugas harian)** ke chat Telegram. Aktif default bila token & chat ID
>   tersedia (dari `telegram-config.json` lokal yang di-ignore git, atau diisi lewat Setelan).
>   Dikirim otomatis tiap interval (default 60 menit) saat bot berjalan, 9 detik setelah bot mulai,
>   dan tombol **Kirim laporan sekarang**. Notifikasi opsional kejadian penting (auto-withdraw,
>   captcha/jeda otomatis). Token tidak pernah ditampilkan penuh di UI/log.
> - **Trap target+aksi lintas row + circuit breaker**: kegagalan `not_found`/`failed` pada target+aksi
>   yang sama (termasuk beda row id) dilewati sementara (15m→1j→6j→24j); 4× gagal beruntun untuk
>   jaringan+jenis aksi yang sama (mis. MAX join, X comment) → aksi itu dijeda otomatis
>   **60 mnt → 3 jam → 6 jam** (pulih sendiri). Ini menghentikan banjir error & pemborosan task.
> - **Captcha FoxiGrow = jeda seluruh mode FoxiGrow** 60 → 120 → 240 → 360 menit (berulang dalam
>   12 jam), bukan cooldown per jaringan satu per satu. Jaringan lain (PR.Social/TurboAbonnes) dan
>   sosial lain di FoxiGrow tetap jalan setelah jeda berakhir.
> - **TurboAbonnes**: task aktif di luar sesi bot diadopsi lewat `scan.selectedId` (atau dibatalkan
>   bila orphan > 3 menit); verifikasi kirim ulang screenshot dilakukan **setelah reload halaman
>   My tasks** + cek respons server (tidak lagi membaca DOM basi).
> - **Orkestrator `modeWaitUntil`**: tiap mode diingat waktu tunggunya sehingga PR.Social yang minta
>   350 dtk tidak discan ulang tiap 8–15 dtk hanya karena FoxiGrow/TurboAbonnes punya wait lebih
>   pendek. Log "Belum ada task/quest" diperjarang.
> - **Handler X & MAX**: komentar X menunggu tombol reply & kolom reply lebih sabar + deteksi login
>   wall; MAX join mendeteksi halaman app-wall sebagai `needs_login`.

> **Baru di v2.22.0 — Orkestrator 3 Platform: Bagi Tugas Adil + Batas Aman Akun Sosial Bersama:**
> - **Pembagian tugas bergiliran adil**: orkestrator (`loop`) memberi giliran satu task per mode
>   (PR.Social → FoxiGrow → TurboAbonnes) lalu berputar; mode yang tidak punya task dilewati dan
>   dicoba lagi di putaran berikutnya; saat semua menunggu, loop tidur memakai waktu tunggu
>   tercepat. Auto-withdraw hanya dipanggil untuk mode yang aktif.
> - **Batas aman sebelumnya tetap dipakai**: kuota efektif per jaringan+jenis tugas = nilai terkecil
>   dari pagu tiap mode aktif dan `PLATFORM_LIMIT_CAPS` (batas aman platform yang sudah ada).
>   Total aksi ketiga platform pada satu akun sosial tidak akan melebihi batas satu platform
>   (mis. TikTok Follow 10/jam 100/hari, IG Follow 12/100, X Follow 4/30).
> - **Pacing & jeda antar aksi dipakai bersama**: setelah aksi sukses di mode mana pun, pacing
>   platform+bucket dan `netPaceUntil` (jeda antar aksi lintas jenis per jaringan) langsung menahan
>   mode lain; saat 2–3 mode aktif jeda otomatis diperpanjang; status pacing dipulihkan setelah
>   service worker restart.
> - **Anti tugas ganda lintas platform**: target + aksi yang sama (mis. follow akun TikTok yang
>   sama) yang sudah dikerjakan satu platform tidak diulang platform lain dalam 24 jam (komentar
>   6 jam); retry di mode yang sama tetap boleh. Dicek di PR.Social, FoxiGrow, dan TurboAbonnes.
> - **Normalisasi jaringan** (`x`→`twitter`, `fb`, `ig`, `yt`, `tt`, `tg`) agar kuota, pacing,
>   dan jeda jaringan konsisten di ketiga platform.

> **Baru di v2.21.3 — Perbaikan Popup Mengecil Drastis:**
> - Bug pada v2.21.2 (`max-height: min(780px, 100vh)`) yang membuat tampilan popup mengecil
>   drastis sudah diperbaiki — unit `vh` dihapus dan tinggi default dikembalikan aman ke **600px**.
> - Popup tetap memanjang otomatis ke bawah bila viewport/panel browser mengizinkan lewat media
>   query: **620px** (≥640px), **700px** (≥720px), **780px** (≥800px). Di Chrome (batas popup
>   600px) tampilan berjalan normal dengan scroll internal.

> **Baru di v2.21.2 — Popup Lebih Panjang ke Bawah:**
> - Tinggi maksimal popup dinaikkan dari 600px menjadi **780px** (`max-height: min(780px, 100vh)`)
>   supaya lebih banyak section terlihat sekaligus dan tidak perlu scroll panjang. Di browser yang
>   membatasi popup 600px (Chrome), tinggi mengikuti batas tersebut sehingga scroll internal tetap
>   berjalan normal tanpa konten terpotong.

> **Baru di v2.21.1 — Popup Diperbesar & Font Naik 2–3 px:**
> - **Ukuran popup diperlebar dari 360px menjadi 520px** supaya semua tab (PR Social, FoxiGrow,
>   TurboAbonnes, Setelan), penghitung tugas (`№`), menu, dan section terlihat penuh tanpa
>   terpotong.
> - **Semua ukuran font di popup dinaikkan 2 px** (font dasar 15px → 18px) agar lebih nyaman
>   dibaca: tab 14px, judul setelan 15px, label kecil 12px, catatan 15px, angka saldo 52px.
> - Penyesuaian tata letak: tab lebih rapat, kolom catatan & baris platform diperlebar, input
>   nominal/pagu diperbesar, header multi-mode membungkus rapi dan tidak tertutup stempel status.

> **Baru di v2.21.0 — Keamanan Akun Sosial Bersama & Pemanasan Manusiawi (Iklan YouTube dll.):**
> - **Kuota gabungan lintas 3 platform**: karena PR.Social, FoxiGrow, dan TurboAbonnes memakai
>   akun sosial yang sama, batas aktivitas per jaringan+jenis tugas kini dihitung **gabungan**
>   (diambil nilai terkecil dari pagu tiap mode aktif + batas aman gabungan per jaringan).
>   Jadi walau ketiga mode aktif bersamaan, satu akun sosial tidak akan melewati batas aman.
> - **Tugas dibagi adil ke 3 platform**: orkestrator bergiliran antar mode setelah tiap aksi
>   sukses; jaringan yang baru dipakai dikunci sementara (jeda antar aksi lintas jenis
>   `netPaceUntil`) sehingga mode lain tidak langsung menumpuk aksi di akun yang sama. Saat 2–3
>   mode aktif, jeda pacing & jeda antar aksi otomatis diperpanjang (10–12% per mode tambahan).
> - **Pemanasan manusiawi sebelum aksi** (semua platform): pointer bergerak halus, scroll pelan,
>   dan membaca halaman dulu — Instagram 4,5–11 dtk, Facebook 4,5–8,5 dtk, X/Twitter 4–8 dtk,
>   Reddit 3,5–7,5 dtk, TikTok nonton video 8–15 dtk (komentar 10–15 dtk) / profil 3,5–7 dtk,
>   Telegram 1,4–2,8 dtk.
> - **YouTube**: bot membiarkan iklan berjalan lalu mengklik tombol **Skip Ad / Lewati iklan**
>   begitu muncul (atau menunggu iklan selesai bila tidak bisa di-skip), memutar video konten,
>   **menonton 10–15 detik** dulu, baru melakukan aksi (komentar/like/subscribe). Untuk komentar,
>   bot menggulir ke area komentar dan membaca sebentar sebelum menulis komentar positif (min 5
>   kata, dari database komentar atau teks tugas).

> **Baru di v2.20.0 — FoxiGrow High-Value & Check-in, Retry 3 Platform, Database Komentar Positif, TurboAbonnes sesuai FAQ:**
> - **FoxiGrow — tugas biasa & High-value**: bot sekarang mengerjakan quest High-value (Reddit
>   `Join a Subreddit`/`Upvote`, Binance Square, Twitter, dll. dengan reward tinggi) dan quest yang
>   perlu **Restart/Reclaim** dari halaman **My Tasks** (`In progress` / `Expired` / `Rejected`,
>   `canRetry`, tombol `Restart/Retry/Continue`) memakai `forceReclaim`. Quest yang terkunci syarat
>   akun (mis. `Karma≥10`) tetap dilewati sampai syaratnya terpenuhi. Bukti link quest Reddit
>   memakai link profil Reddit akun kamu.
> - **FoxiGrow — check-in harian otomatis**: bot mengecek status check-in
>   (`GET /api/v1/checkin/status`); jika hari itu belum check-in, bot otomatis check-in
>   (`POST /api/v1/checkin`) dan mendapat FG Coin + menambah streak. Status check-in tampil di
>   catatan wallet tab FoxiGrow dan kartu FoxiGrow di Monitor.
> - **Retry otomatis untuk task gagal (FoxiGrow & TurboAbonnes)**: task yang gagal saat aksi,
>   verifikasi, upload screenshot, submit, atau start akan dicoba ulang otomatis maksimal **3
>   percobaan** (jeda ±2–4 menit lalu ±5–9 menit; setelah 3× gagal dijeda 12 jam) dan
>   diprioritaskan saat sudah waktunya. PR.Social sudah punya retry tugas gagal (`Coba lagi`).
> - **TurboAbonnes — task ditolak dikirim ulang screenshot**: bot membuka halaman **My tasks →
>   Rejected** secara berkala; item berstatus **To confirm** (mis. "We could not confirm your
>   follow on TikTok. Send a screenshot to get paid.") dikerjakan ulang: buka target, pastikan
>   aksi sudah dilakukan, ambil screenshot baru yang menunjukkan status (mis. tombol
>   "Following"), lalu kirim lewat form `POST /history/{id}/screenshot`. Sesuai FAQ, task ditolak
>   bisa dicoba lagi sampai 3 kali dan screenshot hanya bisa dikirim sekali per task dalam 7 hari.
> - **Database komentar positif (62 komentar, minimal 5 kata)**: komentar dipilih acak tanpa
>   mengulang komentar yang baru dipakai. Dipakai untuk komentar **PR.Social** (bila server tidak
>   memberi teks), **FoxiGrow** (Twitter minimal 5 kata; Reddit tetap template natural 2 kalimat
>   tanpa link), dan **TurboAbonnes** (jika situs memberi teks komentar wajib, teks itulah yang
>   dipakai sesuai aturan; jika tidak ada, pakai database).
> - **Human behaviour sama seperti PR.Social**: FoxiGrow & TurboAbonnes kini memakai pacing
>   per platform+bucket sesuai pagu profil masing-masing, jeda minimum antar aksi lintas jenis
>   per jaringan, kuota dihitung setelah aksi sukses, dan istirahat berkala tetap berjalan.
> - **TurboAbonnes sesuai FAQ/Rules**: satu screenshot baru per task (tidak pakai ulang), ikuti
>   teks komentar dari situs, batas harian mengikuti level (C/D 200, B 350, A 500), minimum
>   withdraw €0,10, hold 24 jam, dan payout address di Wallet.

> **Baru di v2.19.0 — Setelan Mode Dirapikan & Monitor Buku Besar 3 Platform:**
> - **Switch mode dihapus dari tab Setelan**: tab **Setelan** kini hanya berisi setelan global
>   **Jam tidur (WIB)** dan **Web Monitor**. Switch on/off mode sudah ada di **banner masing-masing
>   tab** — **PR Social**, **FoxiGrow**, dan **TurboAbonnes** — dan tetap bisa aktif bersamaan
>   (pilih satu, dua, atau ketiganya; minimal satu mode aktif). Di Setelan hanya ada catatan
>   pengingat bahwa mode diatur di tab masing-masing.
> - **Monitor Buku Besar (tombol Monitor) dirombak untuk 3 platform**:
>   - **Status Mesin**: status global bot + **chip status 3 platform** (PR.Social, FoxiGrow,
>     TurboAbonnes) + catatan berapa mode yang aktif dan bahwa mode dikerjakan bergiliran.
>   - **Saldo & Pendapatan**: tiga blok terpisah — **PR.Social** (total USD, hari ini, sesi,
>     tinjauan), **FoxiGrow** (saldo USDT, FG Coin, hari ini, total, sesi), **TurboAbonnes** (saldo
>     EUR, dalam tinjauan, hari ini, total, sesi). Platform yang nonaktif diredupkan.
>   - **Status 3 Platform**: tiga kartu berisi status, statistik, task/quest berjalan, dan
>     penjelasan fungsi + aturan auto-withdraw tiap platform:
>     - *PR.Social*: hari ini, total, task sesi, antrean tinjauan, kuota Follow/Like/Komentar,
>       error, auto-withdraw (min $0.50), task berjalan.
>     - *FoxiGrow*: saldo USDT, FG Coin, hari ini, total, quest sesi, quest selesai, Reddit
>       warm-up (fase + akun + karma), error, auto-withdraw (min $2 + alamat BEP20), quest berjalan.
>     - *TurboAbonnes*: saldo wallet EUR, dalam tinjauan, hari ini, total, task sesi, harian
>       (x/200 + tersedia), status wallet (terkunci sisa task approved / payout address / siap
>       withdraw), gate like TikTok, error, auto-withdraw (min €0,10 + kode email), task berjalan.
>   - **Arti badge status**: **NONAKTIF** (mode mati), **SIAGA** (aktif, bot belum jalan),
>     **AKTIF** (aktif, menunggu giliran), **BEKERJA** (sedang mengerjakan task), **JEDA** (jeda
>     khusus mode/kuota), **JEDA TIDUR** (jam tidur — semua mode jeda), **JEDA AMAN** (jeda
>     keamanan global — semua mode jeda).
>   - **Alur Kerja 6 fase** labelnya mengikuti mode yang sedang dikerjakan: PR.Social (Ambil task →
>     Baca detail → Buka target → Jalankan aksi → Ambil bukti → Cek hasil), FoxiGrow (Ambil quest →
>     Klaim quest → Buka target → Jalankan aksi → Ambil bukti → Verifikasi quest), TurboAbonnes
>     (Pilih task → Ambil task → Buka target → Jalankan aksi → Unggah bukti → Check / Submit).
>   - **Catatan Aktivitas**: filter platform **Semua / PR.Social / FoxiGrow / TurboAbonnes** dan
>     tombol **Perlu perhatian** (warn/error pada platform terpilih); **Salin** menyalin log sesuai
>     filter yang aktif.
>   - **Penyetelan Cepat · PR.Social**: diberi label jelas hanya mengubah profil PR.Social
>     (batas & filter); setelan FoxiGrow & TurboAbonnes diatur di popup tab masing-masing.
>   - Tautan atas: **PR.Social Tasks**, **FoxiGrow Wallet**, **TurboAbonnes Wallet** (redup bila
>     mode nonaktif).

> **Baru di v2.18.0 — Mode TurboAbonnes, 3 Mode Jalan Bersamaan & Auto Withdraw Semua Mode:**
> - **Tab baru TurboAbonnes** (`https://app.turboabonnes.com/tasks`) di popup — sekarang ada 4 tab:
>   **PR Social**, **FoxiGrow**, **TurboAbonnes**, **Setelan**. Tab TurboAbonnes punya ringkasan
>   sendiri yang dibaca dari situs TurboAbonnes: **Saldo** (EUR dari Wallet TurboAbonnes),
>   **Dalam tinjauan**, **Hari ini**, **Total**, **Task**, **Sesi**, **Harian** (`x / 200`), status
>   Wallet (terkunci sisa task approved / payout address / gate likes TikTok), **Riwayat saldo**,
>   ticker task, hitung mundur jeda, dan catatan `[TurboAbonnes]`.
> - **Setelan TurboAbonnes terpisah** (`settings.turbo`): jenis tugas hanya **Follow/Subscribe,
>   Like, Komentar** (view/other nonaktif), jaringan hanya **TikTok, YouTube, Facebook, Instagram**,
>   pagu per platform (TikTok/YouTube/Instagram/Lainnya), filter reward minimal, dan tarik saldo
>   otomatis.
> - **Cara kerja bot TurboAbonnes**: scan daftar task di task desk Livewire (semua halaman) →
>   pilih kandidat → `select` → `start` → buka target & jalankan aksi (follow/like/komentar) →
>   **Check my follow** untuk task auto-check (TikTok follow/like) atau **upload screenshot +
>   Send for review** untuk task yang butuh bukti (Facebook follow, komentar). Task TikTok follow
>   memakai cooldown dari `ready_at`; gate TikTok like ("Liked videos = Everyone") ditutup otomatis
>   dan task like TikTok dilewati sampai gate dibuka manual di akun TikTok.
> - **Tiga mode bisa aktif bersamaan**: switch on/off di banner tab PR Social, FoxiGrow,
>   TurboAbonnes dan di **Setelan → Mode bot** kini **independen** (tidak saling eksklusif) —
>   nyalakan 1, 2, atau ketiganya. Bot bergiliran adil mengerjakan semua mode aktif dalam satu
>   orkestrator; jeda khusus satu mode (gate/sesi FoxiGrow, sesi PR.Social) tidak menghentikan
>   mode lain, sedangkan **Jam tidur** dan jeda keamanan tetap berlaku untuk semua mode.
>   Minimal satu mode harus aktif; tombol mulai menampilkan jumlah mode ("Mulai bot (3 mode)").
> - **Auto withdraw untuk ketiga mode (default AKTIF)**, ikut aktif otomatis saat migrasi dari
>   versi lama:
>   - **PR.Social**: threshold default **$0.50**, metode & alamat tersimpan di PR.Social (seperti sebelumnya).
>   - **FoxiGrow**: tab FoxiGrow → Tarik saldo — switch + threshold minimal **$2** + **alamat USDT BEP20**
>     (`0x...` 40 karakter hex). Saldo USDT ≥ threshold otomatis ditarik lewat
>     `POST /api/v1/payout/withdraw {asset:"USDT", amount, toAddress}` (fee 5% bila < $5; ditunda bila
>     alamat kosong/tidak valid atau masih ada penarikan PENDING).
>   - **TurboAbonnes**: tab TurboAbonnes → Tarik saldo — switch + threshold default **€0,10** (minimal
>     €0,10) + kolom opsional **kode email withdraw**. Syarat resmi TurboAbonnes: **20 task approved**,
>     **payout address** sudah tersimpan di Wallet TurboAbonnes (menambah alamat butuh kode email), dan
>     verifikasi **kode email** saat withdraw. Bila kode belum diisi, bot berhenti di langkah kode dan
>     memberi notifikasi; isi kode di tab TurboAbonnes agar bot lanjut otomatis.
> - **Dashboard Buku Besar** mengikuti mode: saat hanya TurboAbonnes aktif, kartu pendapatan menjadi
>   **Saldo TurboAbonnes** (€), tautan atas ke TurboAbonnes Wallet, dan log hanya log TurboAbonnes.

> **Baru di v2.17.5 — FoxiGrow Reddit Warm-Up Guard (Panduan Reddit FoxiGrow):**
> - Bot membaca status akun Reddit dari FoxiGrow (`/api/v1/social-account/REDDIT/status`):
>   username, karma total & komentar, umur akun, kualitas/CQS, status banned/filtered.
> - **Quest Reddit dibatasi otomatis sesuai fase warm-up** (panduan
>   `order.foxigrow.com/guides/reddit-account-warmup`):
>   - **Lurk** (umur <3 hari): hanya upvote maks 3/hari; join/komentar/lainnya 0.
>   - **Probe** (umur <14 hari atau karma <100): upvote 5, join 2, komentar 3, lainnya 0 per hari.
>   - **Growing** (umur <30 hari / karma <300 / comment karma <100): upvote 8, join 3,
>     komentar 5, lainnya 1 per hari.
>   - **Established** (≥30 hari, ≥300 karma, ≥100 comment karma): pagu normal FoxiGrow.
> - **Red line warm-up**: akun belum bind / banned / difilter / status bukan ACTIVE → semua quest
>   Reddit dilewati. Komentar & join dijeda minimal **10 menit**; batas harian dihitung dari
>   aktivitas akun Reddit (termasuk quest FoxiGrow yang masih review).
> - **Komentar Reddit natural**: 12 template 2 kalimat, personal, tanpa link/promosi, dirotasi agar
>   tidak copy-paste; konten tugas yang mengandung URL diganti template tanpa link untuk Reddit.
> - **Tab FoxiGrow** menampilkan bagian **Reddit warm-up**: akun, karma, umur, kualitas, fase, dan
>   batas harian aktif.

> **Baru di v2.17.4 — Saldo & Riwayat Saldo FoxiGrow Diambil dari FoxiGrow (Bukan PR.Social):**
> - **Tab FoxiGrow** kini menampilkan **Saldo FoxiGrow** (USDT siap tarik), **FG Coin**, **Hari ini**,
>   **Total**, **Task** (total quest selesai), dan **Sesi** — semuanya dibaca langsung dari API
>   `foxigrow.com` (`/api/v1/payout/balance`, `/api/v1/payout/rewards/all`) memakai sesi login
>   `foxigrow.com` di browser. Ada juga bagian baru **Riwayat saldo FoxiGrow** (reward USDT/FG &
>   penarikan terakhir dari `/payout/rewards/all` + `/payout/history`).
> - **PR.Social dan FoxiGrow tidak lagi tercampur**: tab **PR Social** hanya memakai data PR.Social
>   (pendapatan, total, tinjau, sesi, ticker task, catatan, jeda); tab **FoxiGrow** hanya memakai data
>   FoxiGrow (saldo, riwayat, ticker quest, catatan `[FoxiGrow]`, statistik sesi, jeda FoxiGrow).
>   Catatan FoxiGrow tidak lagi menampilkan log PR.Social saat belum ada log FoxiGrow.
> - **Dashboard Buku Besar** mengikuti mode aktif: saat mode FoxiGrow aktif, judul pendapatan menjadi
>   **Saldo FoxiGrow**, tautan atas mengarah ke **FoxiGrow Wallet**, dan log yang tampil hanya log
>   FoxiGrow (begitu juga sebaliknya untuk PR.Social).
> - **Perbaikan penting API FoxiGrow**: request ke `foxigrow.com/api/v1/...` kini mengirim header
>   `Authorization: Bearer` dari token login FoxiGrow di browser, dan bot memakai ulang tab
>   `foxigrow.com` yang sudah terbuka. Bila belum login `foxigrow.com`, tab FoxiGrow menampilkan
>   pesan login — bukan angka dari PR.Social.

> **Baru di v2.17.3 — Setelan FoxiGrow Menyesuaikan 10 Jaringan & Default Human Behaviour:**
> - **Tab FoxiGrow → Sosmed aktif** kini hanya menampilkan **10 jaringan yang didukung FoxiGrow**:
>   **Telegram, X (Twitter), Instagram, Facebook, GitHub, Binance Square, TikTok, YouTube, Reddit,
>   LinkedIn** — masing-masing punya switch on/off sendiri, minimal satu jaringan harus aktif.
>   Jaringan di luar daftar itu tidak ditampilkan dan quest-nya tidak dikerjakan mode FoxiGrow.
> - **Binance Square** kini dikenali engine (`binance_square`), sehingga switch-nya benar-benar
>   menyaring quest Binance Square (kuota mengikuti baris pagu **Lainnya**).
> - **Default setelan FoxiGrow sama dengan PR Social sesuai kaidah human behaviour**: IG Follow
>   12/100, TikTok Follow 10/100, YouTube/Telegram/Lainnya Follow 11/150, X Follow 4/30, Like 5/40,
>   Komentar 2/15, View 15/70, Other 3/25 (jam/hari); semua jenis tugas & semua jaringan aktif.
>   Profil FoxiGrow tetap tersimpan terpisah (`settings.foxi`) dari PR Social (`settings.prs`).
> - **Tab FoxiGrow → Pagu per platform**: baris **Lainnya** berlaku untuk Facebook, GitHub,
>   Binance Square, Reddit, dan LinkedIn. Default pagu fresh install kini konsisten 11/150 untuk
>   Follow YouTube/Telegram/Lainnya (tidak terpotong kuota global).
> - Catatan di tab FoxiGrow sudah menjelaskan daftar 10 jaringan didukung dan cakupan baris Lainnya.

> **Baru di v2.17.2 — Switch On/Off Mode di Tiap Tab:**
> - Di banner tab **PR Social** dan tab **FoxiGrow** kini ada **switch on/off** untuk memberi tahu bot
>   harus mengerjakan tugas dari **PR Social** atau **FoxiGrow**. Switch saling eksklusif: menyalakan
>   satu otomatis mematikan mode lain, dan sinkron dengan switch **Setelan → Mode bot**.
> - Mode yang sedang aktif tidak bisa dimatikan dari switch tab mode (switch kembali ON — minimal satu
>   mode aktif). Switch terkunci saat bot berjalan/jeda.
> - Banner AKTIF/NONAKTIF, titik merah di tab, judul masthead, dan label tombol **Mulai bot** ikut
>   menyesuaikan mode yang dipilih. Menekan **Mulai bot** dari tab mode tetap langsung mengaktifkan
>   mode tersebut.

> **Baru di v2.17.1 — Popup 3 Tab & Setelan Terpisah per Mode:**
> - Popup kini punya 3 tab: **PR Social** (dulu Ringkasan), **FoxiGrow**, dan **Setelan**.
> - **Tab PR Social**: ringkasan PR.Social + setelan khusus mode PR.Social — jenis tugas, sosmed aktif
>   (33 jaringan), pagu per platform (jam/hari), filter reward minimal, dan tarik saldo otomatis.
> - **Tab FoxiGrow**: ringkasan FoxiGrow (pendapatan hari ini/total, jumlah task, ticker quest berjalan,
>   hitung mundur jeda, catatan aktivitas `[FoxiGrow]`) + setelan khusus mode FoxiGrow — jenis tugas,
>   sosmed aktif, pagu per platform, filter reward minimal.
> - **Tab Setelan**: setelan global yang berlaku untuk semua mode — **Mode bot** (switch Mode FoxiGrow;
>   aktif = FoxiGrow, nonaktif = PR.Social), **Jam tidur** (WIB), dan **Web Monitor**.
> - Setelan tiap mode disimpan terpisah (`settings.prs` & `settings.foxi`); mengubah setelan satu mode
>   tidak menimpa mode lain. Setelan lama otomatis dimigrasikan (profil FoxiGrow mulai dari salinan
>   PR.Social, tarik saldo otomatis dimatikan di FoxiGrow).
> - **Mulai bot dari tab PR Social atau FoxiGrow langsung mengaktifkan mode tersebut**; label tombol
>   mengikuti tab ("Mulai bot PR Social" / "Mulai bot FoxiGrow", dari tab Setelan memakai mode aktif).
>   Banner AKTIF/NONAKTIF di tiap tab + titik merah di tab mode aktif menunjukkan mode yang sedang dipakai.
> - Setelan terkunci saat bot berjalan/jeda (semua tab). Auto tarik saldo PR.Social tidak berjalan saat
>   mode FoxiGrow aktif.

> **Baru di v2.17.0 — Mode FoxiGrow (Quest foxigrow.com/dashboard):**
> - Switch mode ada di **Setelan → Mode bot** (lihat v2.17.1). Aktif = bot mengerjakan quest FoxiGrow;
>   nonaktif = PR.Social seperti biasa. Pengaturan terkunci saat bot berjalan/jeda.
> - Syarat: login `https://foxigrow.com` di browser yang sama dan akun sosial (X/Twitter, TikTok, dll.)
>   sudah di-bind di FoxiGrow (Profile).
> - Alur: bot membaca `/api/v1/quests` lewat tab dashboard yang login → `claim` → dapat `targetUrl`,
>   timer `verifyDelay`, `slotExpiresAt`, `assignedContent` → buka target & jalankan aksi (handler
>   X/TikTok/YouTube/Telegram/generic yang sama) → `submit` untuk verify.
> - **Timer**: Verify menunggu `verifyDelay`/`claimVerifyDelay` (fallback 60 dtk, maksimal slot−10 dtk);
>   antar verify minimal 10,5 dtk; respons `retryLater`/belum terdeteksi diulang otomatis sampai slot
>   habis (berhenti 8 dtk sebelum `slotExpiresAt`).
> - **Komentar positif**: memakai teks `assignedContent` (content pool) bila ada; jika tidak, bot memilih
>   template komentar positif ≥ 5 kata.
> - **Task MANUAL/CUSTOM_TASK**: screenshot target diambil & diupload (`/api/v1/upload/image`), lalu
>   submit `proof` + `proofImages` + `proofField` (link/text) → pending review.
> - **Quest multi-step**: `progress` → tunggu `unlockAt`/`nextUnlockAt` → aksi step → `submit-step`
>   dengan proof `TEXT`/`LINK`/`IMAGE` sesuai `proofType` (step `VIDEO` tidak didukung otomatis).
> - **Keamanan**: captcha → jeda platform 60 menit + notifikasi; butuh bind akun → jeda + petunjuk;
>   `typeRateLimit` → jeda tipe task; join-gate/trust score/blocked → jeda global FoxiGrow 6 jam;
>   kuota/drip → skip sementara; slot dilepas (`abandon`) bila gagal permanen. Kuota/pacing per platform,
>   jam tidur, dan istirahat berkala tetap memakai pengaturan Tuntasin.

> **Baru di v2.16.2 — Perbaikan Task MAX "Request" & GitHub Star dari Link Profil:**
> - Aksi task **`request`** (minta bergabung / request to join) kini didukung — termasuk alias
>   `join_request`, `request_join`, `joinrequest`, `request_to_join`, `send_request`, `request_access`,
>   `access_request`. Diperlakukan setara `join`: masuk kuota **Follow** dan diarahkan ke handler join
>   (MAX & Telegram).
> - **MAX**: tombol minta bergabung dikenali otomatis — *Request*, *Request to join*, *Request access*,
>   *Send request*, *Ask to join*, *Запросить доступ*, *Отправить запрос*, *Подать заявку*,
>   *Minta bergabung*, *Ajukan permintaan*, *Kirim permintaan* — selain tombol Join/Subscribe yang lama.
> - Dialog konfirmasi permintaan (mis. "Отправить запрос?" / "Send request?") diklik otomatis; status
>   **Requested / Request sent / Request pending / Заявка отправлена / Запрос отправлен / Menunggu
>   persetujuan** dianggap sukses (bukti tetap diambil & dikirim, menunggu persetujuan admin channel).
> - Tombol MAX dicari juga pada elemen ber-class `button`/`btn`/`tabindex` bila bukan `<button>`;
>   aksi `join` di MAX otomatis memakai tombol Request bila tombol Join/Subscribe tidak ada.
> - Telegram: tombol *Request to Join*, *Join request*, *Send request* ikut dikenali untuk alias `request`.
> - **GitHub star dari link profil:** jika link task hanya `github.com/<user>` (atau `/orgs/<org>`),
>   bot memilih 1 repo publik milik profil itu (utamakan non-fork & non-archive; lewati repo yang sudah
>   di-star bila ada kandidat lain), membuka halaman repo lewat aksi multi-langkah (`status: navigate`
>   di SW), lalu klik **Star** — screenshot bukti menampilkan halaman repo yang sudah di-star. Jika link
>   langsung ke repo (`github.com/<user>/<repo>`), alur lama tetap dipakai.

> **Baru di v2.16.1 — Auto Tarik Saldo Mendeteksi Metode & Alamat Tersimpan Otomatis:**
> - Bot tidak memakai alamat yang di-hardcode. Setiap kali cek, bot membaca `withdraw.methods` dan
>   `withdraw.addresses` dari akun PR.Social yang sedang login, lalu memilih otomatis metode yang tersedia
>   dengan alamat tersimpan yang valid: **USDT BEP20, USDT TON, TRX (Tron), GRAM (TON), USDT TRC20,
>   dan kartu bank RUB** (validasi Luhn; nomor kartu disamarkan di log/notifikasi).
> - Prioritas pemilihan: metode **terakhir dipakai** (bila tersedia & alamat valid) → **USDT BEP20** →
>   **minimum terendah**. Minimum & biaya tiap metode (termasuk `fee`, `fee_pct`, dan minimum kartu
>   fiat/rate) dihitung mengikuti aturan Dompet PR.Social. Jika saldo tersedia belum mencapai minimum
>   metode terpilih, bot menunggu sampai cukup.
> - Alamat belum terdaftar / tidak valid / sedang direview / ditolak → bot **tidak mengganti alamat**,
>   menunda penarikan, dan mengirim notifikasi. Jika tidak ada metode yang didukung, bot juga memberi tahu.
> - Semua alur aman v2.16.0 tetap berlaku: default OFF, hanya saat bot berjalan, threshold default $0.50,
>   semua saldo tersedia (floor 2 desimal), idempotency key, pantau hold → antrean → paid, retry maks 2×.

> **Baru di v2.16.0 — Auto Tarik Saldo PR.Social (Opsional, Default Nonaktif):**
> - Di **Setelan → Tarik saldo otomatis** ada switch + threshold (default **$0.50**, bisa 0.10–1000).
>   Fitur hanya berjalan **saat bot sedang berjalan** dan default-nya **NONAKTIF** (harus diaktifkan dulu).
> - Saat aktif dan saldo tersedia ≥ threshold, bot menarik **seluruh saldo tersedia** (dibulatkan ke bawah
>   2 desimal, mis. $0.5123 → $0.51) ke **USDT BEP20 alamat tersimpan** (min $0.10, tanpa biaya saat ini).
>   Bot tidak pernah mengganti alamat; jika alamat belum ada/baru direview, penarikan ditunda + notifikasi.
> - Alur: baca `GET /api/cabinet/wallet` → cek syarat (email terverifikasi, tidak restricted/paused/problem,
>   cooldown 0, tidak ada permintaan pending, `wait_max` dihormati) → `POST /api/wallet/withdraw`
>   `{amount, method:"usdt_bep20", wallet_address, key}` dengan idempotency key → pantau status
>   `hold` (5 menit) → `queue` → `paid`; tidak pernah submit ganda selama masih pending.
> - Jika permintaan **ditolak/dibatalkan**, dana kembali ke saldo; bot coba lagi otomatis maks **2×**
>   (jeda 15 menit) lalu berhenti + notifikasi. Error manual (mis. SUSPICIOUS, email belum terverifikasi,
>   alamat bermasalah) menghentikan auto-withdraw sampai bot dijalankan ulang/setelan diubah.
> - Log dan notifikasi tersedia untuk permintaan dibuat, perubahan status, berhasil dicairkan, ditolak/retry,
>   dan kondisi yang menunda penarikan. Pengaturan dikunci saat bot aktif/jeda.

> **Baru di v2.15.1 — Auto Retake Screenshot:**
> - Bot memeriksa setiap hasil `captureVisibleTab`: format data harus valid, ukuran wajar, dan gambar tidak
>   kosong/seragam (dicek dari sampel piksel via OffscreenCanvas).
> - Jika capture gagal atau gambar terdeteksi kosong/seragam, bot **otomatis mengambil ulang screenshot**
>   hingga 2 kali (maks 3 percobaan), dengan jeda aman ±2–3,5 detik agar tidak terkena batas
>   `captureVisibleTab` (2 panggilan/detik). Log mencatat `retake otomatis 1/2...` dan
>   `Screenshot target berhasil diambil setelah retake`.
> - Berlaku untuk bukti task reguler dan task Premium. Jika setelah 3 percobaan tetap gagal, task
>   dibatalkan/dilewati dan `errorCount` naik seperti perilaku sebelumnya.
> - Retake ini untuk kegagalan capture/gambar kosong; penilaian “bukti tidak jelas” dari PR.Social tetap
>   ditangani lewat antrean **Coba lagi** (mengerjakan ulang task + screenshot baru, maks 2 percobaan lokal).

> **Baru di v2.15.0 — Pagu Khusus X (Twitter):**
> - Di **Setelan → Pagu per platform** kini ada baris **X (Twitter)** sendiri, terpisah dari **Lainnya**.
>   Kuota X tidak lagi berbagi dengan Facebook/Threads/GitHub/dll. untuk Follow/Subscribe/Join,
>   Like/React/Vote, Komentar, View/Play/Visit, dan Save/Share/Repost.
> - **Default aman X:** Follow **4/jam · 30/hari**, Like **5/jam · 40/hari**, Komentar **2/jam · 15/hari**,
>   View **15/jam · 70/hari**, Save/Share/Repost **3/jam · 25/hari**.
> - **Plafon maksimal X** di UI: Follow 8/jam·60/hari, Like 10/jam·60/hari, Komentar 4/jam·25/hari,
>   View 30/jam·150/hari, Save/Share/Repost 6/jam·40/hari. Nilai lebih tinggi otomatis dikoreksi.
> - Hitungan kuota, pacing per bucket, dan riwayat aksi X (`actionHistory`) kini memakai kunci `twitter`
>   sendiri; pengaturan lama otomatis mendapat baris X dengan default aman, nilai platform lain tidak berubah.
> - Ingat: aturan otomasi X tetap melarang like otomatis dan follow/repost agresif — batas ini hanya
>   mengurangi peluang kena limit, bukan membuatnya patuh aturan X.

> **Baru di v2.14.0 — Switch Aktif/Nonaktif per Sosial Media:**
> - Di **Setelan → Sosmed aktif** kini ada **switch per jaringan** (33 jaringan: Instagram, TikTok, YouTube,
>   Telegram, X/Twitter, Facebook, Threads, LinkedIn, Discord, GitHub, Pinterest, Mastodon, MAX, Reddit,
>   Snapchat, Twitch, Kick, SoundCloud, Spotify, Bluesky, VK, OK, Dzen, Bilibili, Rumble, Clapper, Quora,
>   Likee, Lemon8, Jaco, Kwai, Vimeo, Website) plus **Lainnya** untuk jaringan lain di luar daftar.
>   Semua switch **default aktif**.
> - Matikan jaringan yang tidak ingin dikerjakan (mis. X/Twitter dimatikan) → bot **otomatis melewati semua
>   task dari jaringan itu**: task reguler, antrean coba ulang order gagal, preflight login, kuota individual,
>   dan **task Premium** (di-skip/dibatalkan otomatis, bot tetap lanjut ke jaringan lain).
> - Minimal satu jaringan harus aktif. Pengaturan tetap dikunci saat bot berjalan/jeda (hentikan bot dulu
>   untuk mengubah, sama seperti pengaturan lain).
> - Pengaturan lama dengan “Lainnya” nonaktif otomatis dimigrasikan ke switch per-jaringan yang setara.

> **Baru di v2.13.1 — Link Invalid / HTTP 403 Langsung Dilewati:**
> - Bot membaca status HTTP navigasi tab target (main_frame) dan error navigasi browser. Jika halaman mengembalikan
>   **HTTP 400/401/403/404/410/451**, link kosong/tidak valid (`javascript:`, `ftp:`, URL rusak), atau error permanen
>   (`ERR_NAME_NOT_RESOLVED`, `ERR_CERT_*`, `ERR_SSL_*`, `ERR_BLOCKED_BY_CLIENT`, `ERR_ADDRESS_UNREACHABLE`, dll.):
>   task **langsung dibatalkan dan dilewati**, bot lanjut ke tugas berikutnya **tanpa reload/SPA fallback dan tanpa jeda baca panjang**.
> - Error koneksi sementara (`ERR_CONNECTION_*`, `ERR_TIMED_OUT`, `ERR_NETWORK_*`) masih dicoba reload 1x; bila tetap gagal → langsung dilewati.
> - Order yang link-nya invalid/403 ditutup dari antrean coba ulang (`LINK_INVALID`) dan di-trap-skip 8 jam agar tidak diambil berulang.
> - Error seperti ini tidak menaikkan `errorCount`/tidak menghentikan bot; hanya `skippedCount` yang bertambah dan log mencatat alasannya.
> - Berlaku juga untuk task Premium (langsung dibatalkan & dilewati).

> **Baru di v2.13.0 - Jam Tidur Opsional (WIB) & Ukuran Font Lebih Besar:**
> - **Jam tidur opsional** di Setelan → **Jam tidur**: aktif/nonaktif (default **nonaktif**), rentang jam default
>   **23:00 → 04:30 WIB**, bisa dicustom (jam mulai & selesai bebas, mendukung rentang lewat tengah malam maupun di hari yang sama).
> - Saat jam tidur aktif dan waktu WIB masuk rentang: bot masuk mode **JAM TIDUR AKTIF (JEDA OTOMATIS)**, menampilkan
>   hitung mundur di popup/dashboard, lalu **lanjut otomatis** pada jam selesai (pakai alarm, tahan walau SW/browser sempat tidur).
>   Jika tombol Mulai bot ditekan saat jam tidur, bot langsung menunggu sampai jam selesai. Pengaturan jam tidur dikunci
>   saat bot berjalan/jeda (hentikan dulu untuk mengubah, seperti pengaturan lain).
> - **Ukuran font dinaikkan ±2–3 px** di popup, dashboard, halaman lisensi, dan halaman aktivasi agar lebih nyaman dibaca.
>   Popup kini memakai area scroll internal (maks 600px) sehingga tidak ada scrollbar horizontal dan dock tetap di bawah.

> **Baru di v2.12.0 - Popup Ditangani Otomatis & Tab Task Selalu Ditutup:**
> - **Popup ringan ditangani bot sendiri tanpa menunggu user**: cookie consent (pilih *Reject all* / *Only essential*;
>   fallback *Accept all*), prompt notifikasi (*Not now* / *No thanks* / tutup — bukan *Turn on*), prompt aplikasi
>   (*Continue in browser* / *Stay on web* / *Not now*), info/OK ringan, dan tombol tutup (× / Close / Tutup / Escape).
>   Popup dicek **sebelum aksi**, jika tombol target tidak ditemukan popup ditutup lalu aksi **dicoba ulang sekali**,
>   dan sisa popup ringan dibersihkan setelah aksi agar tidak menutupi screenshot bukti.
> - **Login wall / form login tidak ditutup paksa**: tetap terdeteksi `needs_login`; platform dijeda 30 menit dan
>   bot tetap bekerja di jaringan lain.
> - **Popup pembatasan aktivitas** (rate limit/limit/captcha) tetap dianggap `rate_limited` → platform dijeda 60–72 menit,
>   bukan ditutup sebagai popup biasa.
> - **Verifikasi manual/captcha tidak lagi menyuruh user klik “Mulai bot lagi”**: platform dijeda 60 menit, bot otomatis
>   lanjut di jaringan lain dan kembali sendiri setelah cooldown.
> - **Tab task selalu ditutup setelah selesai** (sukses, gagal, dibatalkan, atau saat bot berhenti) — termasuk
>   **tab tambahan/popup** yang terbuka dari tab target (`target=_blank` / `window.open`). Sebelum membuka tab target baru,
>   tab task lama dibersihkan lebih dulu; saat bot mulai, tab task sisa juga ditutup.
> - Popup yang berhasil ditangani dicatat di log: `Popup ditangani otomatis: …` / `Popup ditutup otomatis: …`.

> **Baru di v2.11.1 - Masa Aktif Lisensi Tampil di Bot & Halaman Aktivasi:**
> - **Popup**: strip lisensi di dock bawah menampilkan status & sisa masa aktif secara langsung —
>   `Lisensi LIFETIME · Owner (Fata)` untuk lifetime, atau `Lisensi sisa 29 hari 5 jam · s/d 17 Jan 2027`
>   untuk lisensi berbatas waktu. Jika sisa ≤ 3 hari, strip berubah merah sebagai peringatan.
> - **Dashboard**: badge lisensi di header (`LISENSI · sisa …` / `LISENSI · LIFETIME`) dan baris lisensi di footer
>   (termasuk tanggal berakhir & nama pemilik). Arahkan kursor ke badge untuk detail paket, tanggal berakhir, dan key tersamar.
> - **Halaman Aktivasi**: panel lisensi aktif menampilkan tanggal berakhir + sisa waktu (`sisa X hari Y jam` / `X jam Y menit`)
>   dan diperbarui otomatis tiap 30 detik.
> - Sisa waktu dihitung dari timestamp `expires_at` lisensi (`exp`: null = LIFETIME), jadi selalu akurat mengikuti waktu berjalan.

> **Baru di v2.11.0 - Perilaku Manusiawi & Deteksi Pembatasan Aktivitas Universal:**
> - **Jeda antar aksi per jaringan (lintas jenis task)**: setelah aksi di satu jaringan, jaringan itu belum langsung
>   dipakai untuk aksi berikutnya (follow/like/comment/repost) — minimal ±25–250 detik dengan jitter acak,
>   jaringan ketat (X, Instagram, TikTok, Facebook, Threads) lebih pelan, dan sesekali jeda ekstra lebih panjang.
> - **Pacing per platform+bucket lebih manusiawi**: jitter 0.78x–1.52x rata-rata, minimal 45 detik, 8% peluang jeda
>   lebih panjang, serta perlambatan 1.35x selama 24 jam setelah platform terdeteksi membatasi aktivitas.
> - **Istirahat berkala**: setiap 8–15 aksi atau 32–60 menit kerja, bot berhenti sejenak 4–16 menit
>   (tampil sebagai hitung mundur "Istirahat sejenak").
> - **Deteksi pembatasan aktivitas universal di semua platform**: bot membaca dialog, toast, alert, banner, heading,
>   dan halaman error/challenge (bahasa Inggris, Indonesia, Rusia untuk MAX) sebelum & sesudah aksi, plus deteksi
>   keterlambatan (toast yang muncul belakangan), serta **HTTP 429** dari API X/Twitter, TikTok, Instagram, YouTube,
>   GitHub, Discord, Mastodon, Pinterest, Facebook, Threads, Reddit, LinkedIn, MAX.
> - **Pause 1 jam otomatis**: begitu ada keterangan/pembatasan aktivitas (mis. *"You are over the X limit"*,
>   *"Try again later"*, *"Action blocked"*, *"We limit how often…"*, *"Too many attempts"*, *"temporarily limited"*,
>   *"Too many requests"*, *"Something went wrong. Try reloading"*), platform tersebut dijeda **60–72 menit**
>   lalu otomatis jalan lagi; **jaringan lain tetap berjalan**. Bila berulang dalam 24 jam, jeda dieskalasi
>   2x lalu 4x (maks ±4–4.8 jam); bila pesan menyebut waktu tunggu tertentu, bot mengikuti waktu itu (maks 24 jam).
> - Setelah platform dijeda, pacing platform & jaringan tersebut diperlambat otomatis selama 24 jam.
> - **Jeda keamanan total**: bila 3 platform berbeda terdeteksi dibatasi dalam 30 menit, seluruh bot dijeda
>   minimal 1 jam dulu lalu lanjut otomatis (ditampilkan sebagai "Jeda keamanan (pembatasan platform)").
> - Captcha / verifikasi manual kini menjeda platform 60 menit (sebelumnya 5 menit).
> - Jeda baca sebelum aksi diperpanjang (1,5–3,3 dtk + sesekali 1,5–3,2 dtk ekstra) agar ritme lebih natural.

> **Baru di v2.10.0 — Lisensi Ed25519 (Kompatibel RX-78 Alpha Trade / Alpha-Trade):**
> - Tuntasin kini wajib **License Key** format `ATLIC1.…` yang ditandatangani Ed25519 dengan **public key yang sama**
>   seperti RX-78 Alpha Trade / Alpha-Trade. License Key yang dibuat keygen yang sama langsung berlaku di Tuntasin
>   (field `logins` milik MT5 tidak diikat di Tuntasin).
> - **Instalasi baru** otomatis membuka halaman **Aktivasi Lisensi** (`license.html`). Popup dan Dashboard terkunci
>   dan mengarah ke halaman aktivasi sampai lisensi valid dimasukkan.
> - Service worker menolak `START_BOT` tanpa lisensi valid, menghentikan bot otomatis bila lisensi kedaluwarsa/tidak valid
>   saat berjalan, dan tidak melanjutkan bot otomatis saat boot bila lisensi tidak valid.
> - Mendukung lisensi **LIFETIME** (`exp: null`) maupun berbatas waktu (`exp`), dengan penjaga jam: waktu internet +
>   **High-Water Mark bertanda-tangan HMAC** (dua salinan di `chrome.storage.local`) untuk mendeteksi jam PC dimundurkan.
> - Lisensi diverifikasi **offline**; License Key tidak dikirim ke server mana pun.

> **Baru di v2.9.2 — Task Premium Tidak Menghentikan Bot:**
> - Jika ada task **Premium** in-progress di akun PR.Social, bot tidak lagi berhenti (`premium_active`).
> - Bot mencoba mengerjakan task Premium **jenis sederhana** (follow / subscribe / like / star / repost dengan 1 screenshot)
>   memakai handler yang sama + kirim bukti ke endpoint Premium resmi (`/api/premium/submit/{tc}`).
> - Jika task Premium tidak didukung otomatis (laporan, ulasan, instalasi aplikasi, marketplace, butuh 2 screenshot),
>   butuh login/verifikasi manual, halaman target diblokir (mis. ERR_CERT/ISP), atau gagal: task Premium **dibatalkan otomatis**
>   (`/api/premium/cancel/{tc}`) dan bot langsung lanjut ke task biasa. Order yang dilewati disimpan 6 jam agar tidak diambil berulang.
> - Bot juga otomatis mengambil task Premium terbuka yang didukung dari daftar Premium (hanya jenis sederhana, reward tertinggi dulu).
> - Error halaman target (sertifikat, koneksi, blokir ISP) terdeteksi lebih andal sehingga task Premium langsung dilewati.

> **Baru di v2.9.1 — Bukti Follow Pinterest Lebih Lengkap:**
> - Setelah tombol Follow berubah menjadi *Mengikuti* / *Following*, bot membuka menu akun di kanan atas
>   sebelum mengambil screenshot, sehingga screenshot menampilkan **profil target + tombol Mengikuti + identitas akun**
>   (nama & email) dalam satu layar penuh.
> - Status sukses hanya jika tombol benar-benar berubah menjadi *Mengikuti* / *Following*; jika tidak berubah,
>   task dibatalkan (`unconfirmed`) dan **tidak** mengirim screenshot yang tidak valid — menghemat jatah percobaan.
> - Retry otomatis tetap dibatasi (maks 2 percobaan lokal dari 5 jatah PR.Social) dan selalu mengambil screenshot baru.

> **Baru di v2.9.0 — Dukungan Discord, MAX, Pinterest, Mastodon, X, GitHub & Facebook:**
> - **Discord** (`join`): buka undangan `discord.gg/...`, klik *Accept Invite* / *Join Server*, lewati onboarding,
>   deteksi sudah tergabung atau undangan kedaluwarsa.
> - **MAX / max.ru** (`join` channel, `bot_start`): URL `max.ru/...` otomatis diarahkan ke `web.max.ru/...`,
>   cari tombol gabung/mulai bot (label Inggris, Indonesia, atau Rusia). **Wajib login manual ke https://web.max.ru**
>   (scan QR / nomor HP) di browser yang dipakai bot; preflight akan memberi tahu jika belum login.
> - **Pinterest** (`follow`): klik *Ikuti* / *Follow* → tunggu berubah menjadi *Mengikuti* / *Following*.
> - **Mastodon** (`follow`): klik *Follow* → tunggu berubah menjadi *Unfollow* / *Following*.
> - **GitHub** (`follow`, `star`), **X/Twitter** (`follow`, `like`, dll) dan **Facebook** (handler generik).
> - **Preflight login baru**: X, GitHub, Discord, Mastodon, Pinterest, Facebook, dan MAX hanya dicek bila jaringan
>   tersebut punya task tersedia; hint login ditampilkan di log/notifikasi.
> - Login wajib di browser yang sama: `x.com`, `github.com`, `discord.com`, `mastodon.social`, `pinterest.com`,
>   `facebook.com`, dan `web.max.ru`. PR.Social yang menautkan akun tidak otomatis membuat browser login.

> **Baru di v2.8.1 — Perbaikan Tombol Share TikTok:**
> - Handler **Share on TikTok** kini mengenali tombol Share resmi TikTok di halaman video maupun profil,
>   termasuk `data-e2e="share-btn"` (tombol Share di header profil) selain `share-icon`, `browse-share-icon`,
>   dan `share-button`.
> - Ditambah fallback tombol Share/Bagikan berdasarkan teks atau aria-label, serta pengecekan ulang captcha/login
>   sebelum membatalkan task — sehingga task Share TikTok tidak lagi mudah dibatalkan dengan alasan
>   "tombol Share TikTok tidak ditemukan".

> **Baru di v2.8.0 — Coba Lagi Semua Tugas Gagal (Tab Tugas Saya):**
> - PR.Social menyediakan tombol **Coba lagi** di detail tugas berstatus *Ditolak* (setara `POST /api/tasks/{order_id}/start`).
>   Bot kini menyinkronkan **seluruh riwayat `rejected`** dari `/api/cabinet/my-tasks/list?src=site&st=rejected` (semua halaman)
>   dan memasukkannya ke antrean `failedOrders` yang tersimpan di storage.
> - Saat bot siap mengambil task, order gagal yang memenuhi syarat dijalankan ulang langsung dengan order ID aslinya —
>   tanpa menunggu target muncul lagi sebagai task baru di feed. Antrean diproses dari yang paling baru ditolak.
> - **Tetap aman:** semua filter berlaku (platform aktif/tertaut, kuota per platform, cooldown, pacing, trap skip,
>   filter reward minimal). Bot membatasi **maks 5 percobaan lokal per order** (sama dengan batas PR.Social);
>   error permanen (`MAX_ATTEMPTS`, `NOT_FOUND`, `SLOTS_TAKEN`, `OWN_ORDER`, dll) menutup order dari antrean;
>   tugas yang akhirnya *approved* dihapus dari antrean. Captcha, login, atau verifikasi manual **tidak** membakar
>   jatah coba ulang — order tetap di antrean dan dicoba lagi setelah verifikasi selesai/cooldown.
> - Sinkronisasi riwayat berjalan otomatis saat pertama kali bot berjalan dan setiap 6 jam. Log menampilkan ringkasan
>   seperti: `Sinkronisasi tugas ditolak PR.Social: 389 tugas · 389 siap dicoba ulang (TikTok follow 362, ...)`.

> **Baru di v2.7.0 — Deteksi Penolakan, Coba Ulang Aman & Perbaikan TikTok Follow:**
> - **Deteksi penolakan + alasan:** bot membaca notifikasi PR.Social (`task_not_confirmed`, mis. "Follow not confirmed")
>   dan status `rejected` dari `/api/cabinet/my-tasks`, lalu mencatat alasan penolakan di log (mis. follow tidak
>   dapat dikonfirmasi, tindakan tidak ditemukan setelah beberapa pemeriksaan).
> - **Coba ulang aman:** target yang ditolak dimasukkan ke antrean `retryTargets` (maks 80 target, kedaluwarsa 2 hari).
>   Saat target itu muncul lagi di daftar task (order baru), bot memprioritaskannya — maksimal 2 percobaan — tetapi
>   tetap melewati semua filter keamanan: kuota per platform, cooldown, jeda pacing, trap skip, dan batas reward minimal.
>   Antrean disimpan di storage (`rejectionTracker`) dan dipulihkan saat service worker dimuat ulang.
> - **Akar masalah TikTok Follow diperbaiki:** sebelumnya bot salah mendeteksi tombol "Following" di navigasi samping
>   TikTok sebagai status "sudah follow", sehingga tombol Follow di header profil tidak pernah diklik dan PR.Social
>   menolak task ("tindakan tidak ditemukan"). Kini bot hanya memakai tombol resmi `data-e2e="follow-button"` /
>   `following-button` di area header profil, memverifikasi tombol berubah menjadi Following/Friends sebelum mengirim
>   bukti, dan membatalkan task (bukan menganggap sukses) bila akun target private sehingga tombol berstatus Requested.
> - **Sinkronisasi lebih responsif:** setelah bukti terkirim, notifikasi & `my-tasks` disegarkan lebih cepat
>   (ambang 2 detik) agar penolakan segera terdeteksi dan dijadwalkan ulang.

> **Baru di v2.6.1 — Bersihkan Sisa Nama Lama:**
> - Nama ekstensi di manifest kini cukup **Tuntasin**; judul popup menjadi "Tuntasin — Buku Kerja".
> - Sisa teks nama lama dihapus dari judul halaman, metadata ekstensi, README, dan komentar kode.
> - Tidak ada perubahan fungsi; hanya perapian branding.

> **Baru di v2.6.0 — Redesign Total Dashboard "Buku Besar":**
> - Dashboard/monitor kini sepenuhnya bergaya Tuntasin: kertas ledger, tinta, aksen vermilion,
>   tipografi Fraunces + DM Mono + Instrument Sans, serta logo T✓ di masthead.
> - Layout baru: rel kiri (Status Mesin, Pendapatan tinta, Pagu & Kuota, Penyetelan Cepat,
>   Perlindungan aktif) dan area kanan (Alur Kerja 6 fase, Catatan Aktivitas, Log Developer).
> - Stempel status besar JALAN/JEDA/SIAGA/LIMIT, jam live, ringkasan tugas terakhir, gauge kuota
>   baru, pipeline multi-network, dan log gelap bergaya ledger.
> - Semua fungsi lama tetap: mulai/hentikan bot, filter log, salin/bersihkan log, log developer,
>   batas & filter, monitor token, cek update + unduh update repo privat, dark/light aman terbaca.

> **Baru di v2.5.0 — Rebranding Tuntasin + Logo Baru:**
> - Ekstensi resmi berganti nama menjadi **Tuntasin** (dari "Buku Kerja").
> - Logo/ikon baru: stempel merah Tuntasin dengan huruf **T** dan centang (T✓) di seluruh ukuran
>   ikon ekstensi (16/32/48/128), popup, dan dashboard. Aset logo Rhythm/Patih lama dihapus.
> - Judul popup, footer, dashboard, README, dan metadata ekstensi sudah memakai nama Tuntasin.
> - Repo privat & tombol Cek Update tetap berjalan seperti v2.4.0.

> **Baru di v2.4.0 — Update dari Repo Privat GitHub:**
> - Tombol **Cek update** di popup sekarang benar-benar membaca `version.json` dari repo privat
>   `fataakromulmuttaqin/tuntasin` (branch `main`) lewat GitHub API.
> - Jika versi di repo lebih baru, banner update menampilkan versi, changelog, dan tombol
>   **Unduh update** yang menarik ZIP commit terbaru langsung dari repo (butuh token di
>   `update-config.json` lokal, tidak pernah ikut di-commit).
> - Cek update otomatis berjalan saat service worker mulai dan maksimal sekali per 6 jam;
>   hasil terakhir disimpan (`updateCache`) sehingga banner tetap muncul setelah popup ditutup.
> - Tombol tutup pengingat menyimpan `dismissedVersion`; pengingat muncul lagi saat versi repo naik.
> - Repo privat: https://github.com/fataakromulmuttaqin/tuntasin

> **Baru di v2.3.0 — Keandalan Aksi, Pacing Aman & Sinkronisasi PR.Social:**
> - **Komentar TikTok (Draft.js)**: teks diisi lewat event *paste* native yang dikenali Draft.js,
>   tombol `comment-post` ditunggu sampai aktif, panel komentar dibuka dengan retry, dan komentar
>   diverifikasi muncul sebelum screenshot. Tidak lagi spam gagal "kolom komentar tidak ditemukan".
> - **Komentar Instagram**: submit memakai klik native React (tanpa pointerdown sintetis), dengan
>   fallback Enter / `requestSubmit` dan verifikasi kolom kosong/komentar tampil. Sudah diuji live.
> - **Subscribe YouTube**: mengenali label state baru UI Indonesia (`Disubscribe`) sehingga tidak
>   lagi `unconfirmed`; komentar YouTube menunggu seksi komentar lazy-load + tombol kirim aktif.
> - **Share TikTok**: popup `TUXModal` / `share-copy` / `share-embed` dikenali dengan benar.
> - **Pacing merata per platform**: aksi tidak lagi diburst di awal jam; jeda mengikuti
>   `3600 dtk ÷ kuota/jam` (dengan variasi acak) per platform per jenis task, sehingga lebih aman.
> - **Batas aman platform**: Instagram Follow maks **12/jam · 100/hari**, TikTok Follow maks
>   **10/jam · 100/hari**, Like IG/TikTok maks 20/15 per jam, Komentar IG/TikTok maks 10/8 per jam.
>   Batas lama yang lebih tinggi otomatis diturunkan saat ekstensi dimuat.
> - **Trap skip lebih pintar**: task yang gagal berulang dihindari 15 menit → 1 jam → 6 jam → 24 jam;
>   task yang sudah tidak mungkin (MAX_ATTEMPTS, NO_COMMENTS, OWN_ORDER) dilewati 8 jam; task
>   "diambil orang lain" (SLOTS_TAKEN) hanya 2–10 menit. Skip disimpan di storage.
> - **Sinkronisasi pendapatan & review**: bot membaca `/api/cabinet/my-tasks`, sehingga
>   **Pendapatan hari ini** & **Total** di popup/dashboard mengikuti PR.Social (bukan hanya reward
>   auto-check lokal), dan daftar pending review lokal direkonsiliasi + tidak lagi dipotong di 200 item.
> - **Tampilan popup baru "Buku Kerja" (sekarang Tuntasin)**: desain ledger/kertas asli buatan sendiri (bukan template
>   Rhythm/Patih), dengan tab Ringkasan/Setelan, stempel status JALAN/JEDA/SIAGA, ticker task aktif,
>   baris platform dengan pagu & akun tertaut, catatan 3 log terakhir, serta kontrol setelan baru.
>   Semua ID, logika penyimpanan, kunci setelan, monitor, dan update tetap berfungsi.

> **Baru di v2.2.0 — Fitur Comment & Share Post:**
> - **Share task** (`share`): bot klik tombol Share pada post/reel/video (Instagram, YouTube, TikTok,
>   dan jaringan lain via handler generik), mendeteksi menu share yang berisi opsi «Send to»,
>   «Add to story», «Copy link» / padanannya, membiarkan menu tetap terbuka, lalu mengambil
>   screenshot sebagai bukti ("Shows the share menu or the confirmation").
> - **Comment task** (`comment`, `comment_custom`, `comment_emoji`, dll.): bot mengisi komentar
>   (termasuk editor Draft.js TikTok), klik Post, memverifikasi komentar tampil, menggulirnya ke
>   layar, lalu screenshot & upload bukti.
> - Perbaikan deteksi **error page** frame (termasuk pesan `Frame with ID 0 is showing error page`):
>   tab TikTok yang gagal dimuat langsung dideteksi, di-reload, lalu dibuka lewat fallback SPA
>   halaman explore, dan aksi diulang otomatis. Ini memperbaiki task TikTok seperti
>   "Custom Comment on TikTok" / "Share on TikTok" yang sebelumnya gagal karena error page.

> **Baru di v2.1.0 — Batas individual per platform:** setiap platform (TikTok, Instagram,
> YouTube, Telegram, Lainnya) punya kuota **jam/hari sendiri** untuk Follow/Subscribe/Join,
> Like/React/Vote, Komentar, View/Play/Visit, dan Save/Share/Repost. Default TikTok Follow
> adalah **10/jam** (batas TikTok). Atur di popup → **Batas dan filter → Batas individual per platform**.
> Kuota dihitung terpisah dari `actionHistory` berdasarkan platform masing-masing task.

> **Perbaikan v2.0.2:** izin `<all_urls>` ditambahkan ke `host_permissions` agar
> `chrome.tabs.captureVisibleTab` diizinkan Chrome. Sebelumnya Chrome menolak dengan error
> `Either the '<all_urls>' or 'activeTab' permission is required`, sehingga semua task bukti
> screenshot (Telegram join, TikTok follow/comment) gagal saat mengambil gambar.

Ekstensi ini adalah pengembangan dari **PR.Social IG Follow Bot v1.0.3** (backup asli ada di
`..\extension-ig-backup-v1.0.3`) menjadi bot multi-jaringan & multi-jenis task.

## Perubahan v2.0.1 (perbaikan task bukti TikTok & Telegram)

- **Task TikTok sekarang mengikuti kebutuhan bukti masing-masing task**:
  - Like TikTok yang dicek otomatis (`api_check`) tetap tanpa screenshot.
  - Follow TikTok yang wajib bukti: bot klik tombol Follow di header profil, memastikan tombol berubah
    (Following/Mengikuti/Friends), lalu otomatis mengambil screenshot tab profil dan mengunggahnya ke PR.Social.
  - Comment TikTok yang wajib bukti: bot membuka panel komentar, mengisi editor Draft.js, klik Post,
    memverifikasi komentar muncul, menggulir komentar ke layar, lalu screenshot & upload bukti.
- **Task Telegram Join sekarang menangani bukti bergabung**: deep link `t.me/...` diubah ke
  `https://web.telegram.org/a/#?tgaddr=...` di tab baru, klik tombol *Join Group/Channel*, tunggu
  bergabung, lalu screenshot chat channel dan unggah sebagai bukti.
- Navigasi video TikTok tanpa parameter webapp yang sebelumnya gagal (`ERR_HTTP_RESPONSE_CODE_FAILURE`)
  diperbaiki: URL TikTok otomatis ditambah `is_from_webapp=1&sender_device=pc` + fallback buka lewat SPA.
- Deteksi captcha slider TikTok + notifikasi; login TikTok dicek ulang dengan benar. Restart bot setelah
  login/verifikasi manual akan langsung membuka blokir platform.
- Perbaikan pemilihan tombol Follow TikTok agar hanya mengambil tombol header profil (bukan tombol
  "Following" di sidebar atau tombol saran).

## Cara Pasang / Update

1. Buka `chrome://extensions` (Chrome) atau `edge://extensions` / halaman ekstensi browser ego.
2. Aktifkan **Developer mode**.
3. Jika memakai folder yang sama (`extension-ig`): klik **Reload / Muat ulang** pada kartu ekstensi.
   Jika memasang baru: klik **Load unpacked** → pilih folder `extension-ig` ini.
4. Buka popup ekstensi, atur platform & jenis task yang diinginkan, lalu klik **Mulai bot**.

> Setelah update kode, reload ekstensi agar service worker baru (`sw.js` v2.0.0) terpakai.

## Cara Kerja Bot (v2.0.0)

```
[Mulai]
  → buka tab pr.social (login) untuk memakai API internal situs (daftar task, start, check, submit)
  → preflight login platform (Instagram, YouTube, TikTok, Telegram)
  → ambil daftar task (diurutkan reward tertinggi, beberapa halaman)
  → filter: platform tertaut & aktif, jenis task aktif, kuota jam/hari belum penuh,
            tidak kena jeda (cooldown) & belum didukung? lewati
  → POST /api/tasks/{id}/start
  → buka link target di tab baru
  → inject cs-actions.js lalu jalankan aksi DOM sesuai platform & jenis task
  → jika task "site check / api_check" (tanpa screenshot):
        POST /api/tasks/{id}/api-check sampai approved / queued / gagal
    jika butuh bukti:
        captureVisibleTab (screenshot asli halaman target)
        POST /api/tasks/{id}/submit (multipart screenshot)
  → catat kuota, pacing, jeda platform, lalu ulangi
```

Hal-hal yang dipertahankan dari bot lama:
- Jeda antar aksi per jenis task (Follow 10–18 detik, Like 3–7 detik, Komentar 8–15 detik, View 2–5 detik, Lainnya 5–10 detik).
- Batas aman per jam & per hari (bisa diatur di popup / dashboard).
- Deteksi dialog limit Instagram + HTTP 403/429; kini hanya menjeda **platform Instagram** 65 menit, jaringan lain tetap jalan.
- Pacing & kuota dihitung per kelompok jenis task: Follow/Subscribe/Join, Like/React/Vote, Komentar, View/Play/Visit, Save/Share/Repost/Lainnya.
- Skip task "taken", link rusak, error berulang; jeda otomatis saat kuota penuh; notifikasi desktop.

## Platform & Aksi yang Didukung

| Platform | Jenis task yang ditangani |
|----------|---------------------------|
| **Instagram** | follow, like, comment / comment_custom, comment_like, save, share, view, play |
| **YouTube** | subscribe/follow, like, comment / comment_custom, view, save (Watch later), share |
| **TikTok** | follow, like, favorite/save, comment, share, repost, view |
| **Telegram** | join channel/group (via Telegram Web), request minta bergabung, bot_start, view |
| **GitHub** | star (link langsung ke repo, atau link profil → bot pilih 1 repo publik lalu buka & star), fork, follow, comment, view |
| **X (Twitter)** | follow, like, retweet/repost, comment, save/bookmark, view |
| **MAX (`web.max.ru`)** | join / request (minta bergabung, tombol *Request / Запросить доступ* dll.) channel, bot_start, view |
| **Jaringan lain** (Threads, Facebook, LinkedIn, Reddit, Pinterest, Snapchat, Discord, Twitch, Kick, SoundCloud, Spotify, Bluesky, Mastodon, VK, OK, Dzen, Bilibili, dll.) | handler generik: follow, subscribe, join, like/react/vote, favorite/save, share/repost/retweet, comment, view/play; aksi yang tidak cocok akan dilewati |
| **Website (`site`)** | visit (buka halaman & tunggu sesuai durasi task, lalu screenshot) |

Jenis task lain yang belum punya handler (mis. ads_view, connection, custom, add_to_cart, dll.)
akan otomatis dilewati dan dicatat di log — tidak membuat bot macet.

## Syarat Login di Browser (Penting)

Bot memakai **sesi login browser** kamu, sama seperti kalau kamu mengerjakan task manual.

| Platform | Syarat |
|----------|--------|
| PR.Social | Wajib login di `https://pr.social` pada browser yang sama. |
| Instagram | Login di `https://www.instagram.com` (sudah dipakai bot lama). |
| YouTube | Login akun Google/YouTube di browser (sudah terdeteksi siap). |
| TikTok | Login di `https://www.tiktok.com` (sudah terdeteksi siap). |
| **Telegram** | **Wajib login di `https://web.telegram.org/a/`** (scan QR dari HP: Telegram → Settings → Devices → Add Device). Saat ini sesi Telegram Web di browser ego sudah login; kalau suatu saat logout, login ulang lalu klik **Mulai bot** lagi. |
| Jaringan lain | Tautkan akunnya di PR.Social → Profile, lalu login akun tersebut di browser. |

Preflight login berjalan otomatis saat bot mulai; bila belum login, platform itu
dilewati 30 menit + muncul notifikasi berisi petunjuk. Jaringan lain tetap dikerjakan.

## Keamanan & Batas

- Default kuota: Follow/Subscribe/Join **12/jam · 100/hari**, Like/React/Vote **12/jam · 100/hari**,
  Komentar **6/jam · 50/hari**, View/Play/Visit **30/jam · 150/hari**, Lainnya **15/jam · 80/hari**.
- Batas aman per platform (jam/hari) diterapkan otomatis: Instagram Follow maks **12/100**,
  TikTok Follow maks **10/100**, YouTube/Telegram/Lainnya Follow maks **15/150** (default 11/150);
  **X (Twitter)** punya pagu sendiri: default Follow **4/30**, Like **5/40**, Komentar **2/15**, View **15/70**,
  Save/Share/Repost **3/25** (maks 8/60, 10/60, 4/25, 30/150, 6/40);
  Like IG/YouTube/Telegram maks 20/jam, TikTok 15/jam; Komentar IG maks 10/jam, TikTok 8/jam;
  View maks 60/jam; Other maks 20/jam.
- Jeda antar aksi disebar merata sesuai kuota per jam platform (contoh IG Follow 12/jam ≈ 5 menit
  sekali, TikTok Follow 10/jam ≈ 6 menit sekali) dengan variasi acak, bukan burst di awal jam.
- **Mode cepat** (opsional, tab Setelan) hanya mempercepat **like/view** dalam batas aman di atas
  dan mempersingkat istirahat manusiawi menjadi 2–4 mnt; pagu follow, komentar IG/YouTube,
  jeda captcha 10–15 dtk, jeda upload bukti 15–20 dtk, screenshot full-page, dan breaker tidak berubah.
- **Prioritas nilai besar** (opsional per mode) mendeteksi task dengan nominal ≥ ambang lalu
  mengerjakannya lebih dulu; tetap melewati kuota, pacing, cooldown, breaker, trap skip, dan filter reward.
- Jika semua jenis task aktif mencapai batas, bot pause & otomatis lanjut (1 jam atau 24 jam).
- Batas dari server PR.Social (`HOURLY_LIMIT`, `KIND_DAILY_LIMIT`, `DAILY_LIMIT`, `NETWORK_PAUSED`)
  dihormati: bot menjeda platform/aksi terkait atau seluruh bot sesuai pesan server.
- Jangan berpindah akun / mengubah profil platform saat bot berjalan.

## Pengaturan di Popup

- **Batas individual per platform** (jam / hari) untuk 6 platform (TikTok, Instagram, YouTube, Telegram,
  X (Twitter), Lainnya) dan 5 kelompok task:
  Follow/Subscribe/Join, Like/React/Vote, Komentar, View/Play/Visit, Save/Share/Repost/Lainnya.
  Batas aman yang diterapkan server: TikTok Follow 10/jam·100/hari, Instagram Follow 12/jam·100/hari,
  YouTube/Telegram/Lainnya Follow 15/jam·150/hari; Like maks 20/jam (TikTok 15/jam), Komentar maks
  10/jam (TikTok 8/jam), View maks 60/jam, Other maks 20/jam. Nilai lebih tinggi otomatis dikoreksi.
  Khusus **X (Twitter)**: default Follow 4/30, Like 5/40, Komentar 2/15, View 15/70, Save/Share/Repost 3/25
  (maks 8/60, 10/60, 4/25, 30/150, 6/40) — terpisah dari Lainnya.
  Ringkasan di tiap platform menampilkan pemakaian live, mis. `Follow 3/10 jam`.
- Toggle jenis task: Follow/Subscribe/Join, Like/React/Vote, Komentar, View/Play/Visit, Save/Share/Repost/Lainnya.
- **Sosmed aktif (switch per jaringan)**: 33 switch per sosial media + **Lainnya**; matikan jaringan yang
  tidak diinginkan → task jaringan itu otomatis dilewati bot (termasuk Premium & coba ulang). Minimal satu
  jaringan harus aktif; terkunci saat bot berjalan/jeda.
- **Filter reward minimal**: lewati task di bawah nominal tertentu.
- **Prioritas nilai besar** (opsional, per mode): task dengan nominal ≥ ambang (USD untuk
  PR.Social/FoxiGrow, EUR untuk TurboAbonnes) dideteksi & didahulukan; jumlah + total nominal
  terdeteksi tampil di bawah pengaturan ini saat bot berjalan.
- **Tarik saldo otomatis** (opsional, default **nonaktif**): switch + threshold default **$0.50**.
  Hanya berjalan saat bot aktif; otomatis mendeteksi metode & alamat tersimpan di PR.Social (prioritas
  metode terakhir dipakai → USDT BEP20 → minimum terendah; mendukung USDT BEP20, USDT TON, TRX, GRAM TON,
  USDT TRC20, kartu bank RUB), menarik seluruh saldo tersedia (floor 2 desimal, min sesuai metode),
  memantau hold 5 menit → antrean → paid, dan retry otomatis maks 2× (jeda 15 menit) bila ditolak/dibatalkan.
  Dikunci saat bot berjalan/jeda.
- **Kirim data ke Web Monitor** (opsional) dan tombol **Monitor** untuk dashboard.
- Strip status di atas kuota menampilkan status tiap platform: siap (`✓`), butuh login, kena limit, jeda, atau belum tertaut.
- Dashboard (form lama) mengubah batas default semua platform jika nilainya diubah; pengaturan individual ada di popup.

## Alur Penyelesaian Task Otomatis vs Bukti

- **Auto-check (`site_kinds` / `api_check_enabled`)**: bot menjalankan aksi lalu memanggil
  `api-check`. Jika `approved` → reward dicatat; jika `queued` → masuk antrean review dan
  direkonsiliasi lewat `/api/cabinet/my-tasks`. Bot juga menyinkronkan Pendapatan hari ini & Total
  dari data PR.Social (`periods.today` / `periods.all`) agar angka di popup/dashboard akurat.
- **Bukti screenshot**: bot mengambil screenshot asli (bukan editan) dari tab target sesudah aksi,
  lalu mengunggahnya ke PR.Social. Reward belum dihitung sampai disetujui PR.Social.

## Troubleshooting

| Masalah | Solusi |
|---------|--------|
| Semua task dilewati "belum didukung handler" | Jenis task tersebut memang belum ada handler-nya; lihat tabel dukungan. |
| Platform tiba-tiba "butuh login" | Login ulang di browser, lalu klik Mulai bot lagi (atau tunggu cooldown 30 menit selesai). |
| Task langsung dibatalkan setelah Start | Cek log: bisa karena halaman target gagal dimuat, tombol aksi tidak ditemukan, atau butuh login. Task yang gagal berulang dilewati sementara agar tidak loop. |
| Telegram tidak mengerjakan apa-apa | Login Telegram Web dulu (lihat bagian Syarat Login). |
| TikTok tidak mengerjakan apa-apa / muncul "butuh login" | Cek apakah halaman TikTok menampilkan tombol **Log in / Sign up** (sesi TikTok di browser ego bisa kedaluwarsa). Login akun TikTok di `https://www.tiktok.com`, lalu klik Mulai bot lagi. Jika muncul captcha "Drag the slider to fit the puzzle", selesaikan slider di tab TikTok, lalu klik Mulai bot lagi. |
| Task TikTok follow/comment gagal | Lihat log: bot hanya menganggap sukses jika tombol Follow berubah atau komentar terkirim. Pastikan akun TikTok yang login adalah `ilmu_semenit` (akun yang tertaut di PR.Social) dan bukan mode tamu. |
| Kuota habis | Bot pause otomatis; naikkan batas di popup saat bot berhenti atau tunggu countdown. |
| Ingin kembali ke versi IG-only | Folder backup `..\extension-ig-backup-v1.0.3` bisa di-load unpacked atau ditukar kembali. |
