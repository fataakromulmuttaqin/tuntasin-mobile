/**
 * Tuntasin - Service Worker (sw.js) v2.44.7
 *
 * Mesin otomatisasi PR.Social untuk banyak jaringan & jenis task:
 *   - Instagram : follow, like, comment, save, share, view, comment_like
 *   - YouTube   : subscribe/follow, like, comment, view, save, share
 *   - TikTok    : follow, like, favorite/save, comment, share, repost, view
 *   - Telegram  : join, bot_start, view (butuh login di web.telegram.org)
 *   - GitHub    : star, fork, follow, comment, view
 *   - X/Twitter : follow, like, retweet, comment, save, view
 *   - Jaringan lain + website visit: handler generik (follow/like/comment/view/dll)
 *
 * Cara kerja singkat:
 *   1. Ambil daftar task dari API internal PR.Social melalui tab pr.social yang login.
 *   2. Pilih task dengan reward tertinggi yang platform & jenis task-nya diizinkan,
 *      belum kena batas kuota/jeda, dan didukung handler.
 *   3. Start task lewat API PR.Social (sama seperti klik Start di halaman).
 *   4. Buka halaman target di tab baru, inject cs-actions.js, jalankan aksi (follow/like/dll).
 *   5. Jika task "site check" (tanpa screenshot): panggil api-check sampai approved/queued.
 *      Jika butuh bukti: ambil screenshot asli tab target lalu upload ke /submit.
 *   6. Catat kuota, pacing, cooldown, lalu ulangi.
 *
 * Semua aksi tetap memakai sesi login & akun yang sudah terhubung di PR.Social.
 */

import './license-core.js';

// ─── Konstanta ────────────────────────────────────────────────────────────────
const PR_TASKS_URL = 'https://pr.social/tasks';
const STORE = chrome.storage.local;
const get = async (k) => (await STORE.get(k))[k];
const put = (o) => STORE.set(o);
const now = () => Date.now();

const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const DELAY_MIN = 10000;
const DELAY_MAX = 18000;
const PACE_MAX_MS = 10 * 60 * 1000;
const ABS_MAX_PER_HOUR = 20;
const DEFAULT_MAX_PER_HOUR = 12;
const ABS_MIN_PER_DAY = 50;
const ABS_MAX_PER_DAY = 200;
const DEFAULT_MAX_PER_DAY = 100;
const MONITOR_PUSH_URL = 'http://127.0.0.1:8787/api/push';
const MONITOR_CMD_URL = 'http://127.0.0.1:8787/api/command';

// Batas aman per platform (jam/hari) agar akun tidak mudah kena limit platform.
// Catatan v2.44.2: kuota komentar Instagram & YouTube diturunkan sementara (2/jam, 10/hari)
// karena komentar beruntun mudah disembunyikan/ditandai spam oleh platform.
const PLATFORM_LIMIT_CAPS = {
  instagram: { follow: [12, 100], like: [20, 150], comment: [2, 10], view: [60, 200], other: [20, 100] },
  tiktok: { follow: [10, 100], like: [15, 150], comment: [8, 50], view: [60, 200], other: [20, 100] },
  youtube: { follow: [15, 150], like: [20, 150], comment: [2, 10], view: [60, 200], other: [20, 100] },
  telegram: { follow: [15, 150], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
  twitter: { follow: [8, 60], like: [10, 60], comment: [4, 25], view: [30, 150], other: [6, 40] },
  other: { follow: [15, 150], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
};
const DEFAULT_FOLLOW_PER_PLATFORM = {
  instagram: [12, 100],
  tiktok: [10, 100],
  youtube: [11, 150],
  telegram: [11, 150],
  twitter: [4, 30],
  other: [11, 150],
};
// Default aman khusus X untuk bucket selain follow (di bawah pagu "Lainnya").
const DEFAULT_BUCKET_PER_PLATFORM = {
  twitter: { like: [5, 40], comment: [2, 15], view: [15, 70], other: [3, 25] },
};

// Mode cepat (opsional): hanya menaikkan pagu efektif like/view dalam batas aman;
// pagu follow & komentar (termasuk IG/YouTube 2/jam 10/hari) tidak disentuh.
// Nilai efektif = max(pagu profil aktif, target di bawah) lalu tetap dipotong PLATFORM_LIMIT_CAPS.
const FAST_MODE_LIMITS = {
  instagram: { like: [16, 130], view: [45, 190] },
  tiktok: { like: [15, 130], view: [45, 190] },
  youtube: { like: [16, 130], view: [45, 190] },
  telegram: { like: [16, 130], view: [45, 190] },
  twitter: { like: [8, 50], view: [24, 110] },
  other: { like: [16, 130], view: [45, 190] },
};
const HIGH_VALUE_DEFAULT_MIN = 0.05; // ambang nominal prioritas nilai besar (USD/EUR sesuai mode)

const BUCKETS = ['follow', 'like', 'comment', 'view', 'other'];
const PLATFORM_NAMES = {
  instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', telegram: 'Telegram',
  twitter: 'X (Twitter)', facebook: 'Facebook', threads: 'Threads', linkedin: 'LinkedIn',
  discord: 'Discord', reddit: 'Reddit', pinterest: 'Pinterest', snapchat: 'Snapchat', github: 'GitHub',
  twitch: 'Twitch', kick: 'Kick', soundcloud: 'SoundCloud', spotify: 'Spotify',
  bluesky: 'Bluesky', mastodon: 'Mastodon', vkontakte: 'VK', "odnoklassniki": 'OK',
  dzen: 'Dzen', bilibili: 'Bilibili', rumble: 'Rumble', clapper: 'Clapper', quora: 'Quora',
  likee: 'Likee', lemon8: 'Lemon8', max: 'MAX', jaco: 'Jaco', kwai: 'Kwai', vimeo: 'Vimeo',
  binance_square: 'Binance Square',
  site: 'Website', other: 'Lainnya',
};
const platformName = (net) => PLATFORM_NAMES[net] || net || 'Lainnya';

// Log deteksi tugas bernilai besar (maks 1x/2 menit per mode agar tidak spam saat jumlah task berubah).
const highValueLogAt = { prs: 0, foxi: 0, turbo: 0 };
function logHighValueDetection(mode, prefix, noun, hv, symbol = '$') {
  if (!hv || !(Number(hv.count) > 0)) return;
  const ts = now();
  if (ts - (highValueLogAt[mode] || 0) < 120000) return;
  highValueLogAt[mode] = ts;
  log(`${prefix}Terdeteksi ${Number(hv.count) || 0} ${noun} bernilai besar (>= ${symbol}${Number(hv.threshold || 0).toFixed(4)}): total ${symbol}${Number(hv.total || 0).toFixed(4)} - diprioritaskan.`, 'info');
}

// ─── Setting Pengguna ─────────────────────────────────────────────────────────
let userMaxPerHour = DEFAULT_MAX_PER_HOUR;
let userMaxPerDay = DEFAULT_MAX_PER_DAY;
let followEnabled = true;
let likeEnabled = true;
let commentEnabled = true;
let viewEnabled = true;
let otherEnabled = true;
let likeMaxPerHour = 12;
let likeMaxPerDay = 100;
let commentMaxPerHour = 6;
let commentMaxPerDay = 50;
let viewMaxPerHour = 30;
let viewMaxPerDay = 150;
let otherMaxPerHour = 15;
let otherMaxPerDay = 80;
let minRewardEnabled = false;
let minRewardValue = 0.0019;
let highValueEnabled = false;          // prioritas nilai besar: deteksi task >= highValueMin dulu
let highValueMin = HIGH_VALUE_DEFAULT_MIN; // ambang nominal (USD PR.Social/FoxiGrow, EUR TurboAbonnes)
let fastModeEnabled = false;           // mode cepat opsional (pagu like/view naik + istirahat 2-4 mnt)
let sleepEnabled = false;        // jam tidur opsional (default NONAKTIF)
let sleepStart = '23:00';        // WIB (UTC+7)
let sleepEnd = '04:30';          // WIB (UTC+7)
let autoWithdrawEnabled = true;  // tarik saldo otomatis (default AKTIF untuk semua mode)
let autoWithdrawMin = 0.5;       // threshold saldo tersedia (USD) PR.Social
let prsEnabled = true;           // mode PR.Social aktif (bisa bersamaan dengan FoxiGrow & TurboAbonnes)
let foxiEnabled = false;         // mode FoxiGrow (foxigrow.com/dashboard)
let turboEnabled = false;        // mode TurboAbonnes (app.turboabonnes.com/tasks)

const NETWORK_KEYS = ['instagram', 'telegram', 'tiktok', 'youtube', 'other'];
const LIMIT_KEYS = ['instagram', 'tiktok', 'youtube', 'telegram', 'twitter', 'other'];
// Kuota efektif gabungan lintas 3 platform = nilai terkecil dari pagu profil tiap mode aktif
// dan batas aman platform yang sudah dipakai sebelumnya (PLATFORM_LIMIT_CAPS).
// Daftar jaringan yang punya switch aktif/nonaktif sendiri di Setelan.
const SWITCH_PLATFORM_KEYS = [
  'instagram', 'tiktok', 'youtube', 'telegram', 'twitter', 'facebook', 'threads', 'linkedin',
  'discord', 'github', 'pinterest', 'mastodon', 'max', 'reddit', 'snapchat', 'twitch', 'kick',
  'soundcloud', 'spotify', 'bluesky', 'vkontakte', 'odnoklassniki', 'dzen', 'bilibili',
  'rumble', 'clapper', 'quora', 'likee', 'lemon8', 'jaco', 'kwai', 'vimeo', 'binance_square', 'site',
];
const OTHER_SWITCH_KEYS = SWITCH_PLATFORM_KEYS.filter(k => !NETWORK_KEYS.includes(k) && k !== 'site');
const ALL_NETWORK_SWITCH_KEYS = [...SWITCH_PLATFORM_KEYS, 'other'];
let networksEnabled = { instagram: true, telegram: true, tiktok: true, youtube: true, other: true };
for (const k of SWITCH_PLATFORM_KEYS) networksEnabled[k] = true;
// Kuota individual per platform: platformLimits[platformKey][bucket] = { hour, day }
let platformLimits = {};

function networkSettingKey(net) {
  if (net === 'site') return 'site';
  return NETWORK_KEYS.includes(net) ? net : 'other';
}
function isNetworkEnabled(net) {
  const n = String(net || '').toLowerCase();
  if (!n) return true;
  if (SWITCH_PLATFORM_KEYS.includes(n)) return networksEnabled[n] !== false;
  const key = networkSettingKey(n);
  return networksEnabled[key] !== false;
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeQuotaSettings(rawHour, rawDay) {
  const currentHour = countBucket('follow', HOUR_MS);
  const currentDay = countBucket('follow', DAY_MS);
  const minHour = Math.max(1, currentHour);
  const hour = Math.min(ABS_MAX_PER_HOUR, Math.max(minHour, Math.round(Number(rawHour) || DEFAULT_MAX_PER_HOUR)));
  const minDay = Math.max(ABS_MIN_PER_DAY, currentDay, hour);
  let day = Math.min(ABS_MAX_PER_DAY, Math.max(minDay, Math.round(Number(rawDay) || DEFAULT_MAX_PER_DAY)));
  if (day < hour) day = Math.max(minDay, hour);
  return { hour, day };
}

function normalizeSimple(rawH, rawD, defH, defD) {
  const h = clampInt(rawH, 1, 100, defH);
  const d = clampInt(rawD, 1, 500, defD);
  return { h, d: Math.max(h, d) };
}

// ─── Kuota Individual per Platform ───────────────────────────────────────────
function platformCapFor(platformKey, bucket) {
  const caps = PLATFORM_LIMIT_CAPS[platformKey] || PLATFORM_LIMIT_CAPS.other;
  return caps[bucket] || [ABS_MAX_PER_HOUR, ABS_MAX_PER_DAY];
}

function defaultLimitFor(platformKey, bucket) {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  const [capH, capD] = platformCapFor(key, bucket);
  if (bucket === 'follow') {
    const [dh, dd] = DEFAULT_FOLLOW_PER_PLATFORM[key] || DEFAULT_FOLLOW_PER_PLATFORM.other;
    const h = Math.max(1, Math.min(userMaxPerHour || DEFAULT_MAX_PER_HOUR, dh, capH));
    // Default human behaviour per platform (mis. YouTube/Telegram/Lainnya 11/150) tidak dipotong kuota global.
    const d = Math.max(h, Math.min(dd, capD));
    return { hour: h, day: d };
  }
  const platformDefault = DEFAULT_BUCKET_PER_PLATFORM[key] && DEFAULT_BUCKET_PER_PLATFORM[key][bucket];
  if (platformDefault) {
    const h = Math.max(1, Math.min(platformDefault[0], capH, maxHourForBucket(bucket)));
    const d = Math.max(h, Math.min(platformDefault[1], capD, 500));
    return { hour: h, day: d };
  }
  const map = {
    like: [likeMaxPerHour, likeMaxPerDay],
    comment: [commentMaxPerHour, commentMaxPerDay],
    view: [viewMaxPerHour, viewMaxPerDay],
    other: [otherMaxPerHour, otherMaxPerDay],
  };
  const [dh, dd] = map[bucket] || map.other;
  const h = Math.max(1, Math.min(dh, capH, maxHourForBucket(bucket)));
  const d = Math.max(h, Math.min(dd, capD, 500));
  return { hour: h, day: d };
}

function maxHourForBucket(bucket) {
  if (bucket === 'follow') return 20;
  if (bucket === 'like' || bucket === 'comment') return 50;
  if (bucket === 'view') return 100;
  return 50;
}

function clampPlatformLimit(bucket, rawH, rawD, fallback, platformKey = 'other') {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  const [capH, capD] = platformCapFor(key, bucket);
  const def = fallback || defaultLimitFor(key, bucket);
  const maxH = Math.min(maxHourForBucket(bucket), capH);
  const fallbackH = clampInt(def.hour, 1, maxH, 1);
  const h = clampInt(rawH, 1, maxH, fallbackH);
  const maxD = Math.min(500, capD);
  const fallbackD = clampInt(def.day, h, maxD, Math.max(h, Math.min(maxD, 100)));
  const d = clampInt(rawD, h, maxD, fallbackD);
  return { hour: h, day: Math.max(h, d) };
}

function buildDefaultPlatformLimits() {
  const out = {};
  for (const key of LIMIT_KEYS) {
    out[key] = {};
    for (const b of BUCKETS) {
      const def = defaultLimitFor(key, b);
      out[key][b] = clampPlatformLimit(b, def.hour, def.day, def, key);
    }
  }
  return out;
}

function parsePlatformLimits(raw, base) {
  const out = {};
  for (const key of LIMIT_KEYS) {
    out[key] = {};
    for (const b of BUCKETS) {
      const src = raw && raw[key] && raw[key][b] && typeof raw[key][b] === 'object' ? raw[key][b] : null;
      const def = defaultLimitFor(key, b);
      const prev = base && base[key] && base[key][b] ? base[key][b] : def;
      const h = src ? (src.hour !== undefined ? src.hour : (src.h !== undefined ? src.h : prev.hour)) : prev.hour;
      const d = src ? (src.day !== undefined ? src.day : (src.d !== undefined ? src.d : prev.day)) : prev.day;
      out[key][b] = clampPlatformLimit(b, h, d, def, key);
    }
  }
  return out;
}

function clonePlatformLimits(src = platformLimits) {
  const out = {};
  for (const key of LIMIT_KEYS) {
    out[key] = {};
    for (const b of BUCKETS) {
      out[key][b] = { ...(src && src[key] && src[key][b] ? src[key][b] : defaultLimitFor(key, b)) };
    }
  }
  return out;
}

function applySettingsObject(saved, isBoot = false) {
  if (!saved) return;
  const q = normalizeQuotaSettings(saved.maxPerHour ?? userMaxPerHour, saved.maxPerDay ?? userMaxPerDay);
  userMaxPerHour = q.hour;
  userMaxPerDay = q.day;

  if (typeof saved.followEnabled === 'boolean') followEnabled = saved.followEnabled;
  if (typeof saved.likeEnabled === 'boolean') likeEnabled = saved.likeEnabled;
  if (typeof saved.commentEnabled === 'boolean') commentEnabled = saved.commentEnabled;
  if (typeof saved.viewEnabled === 'boolean') viewEnabled = saved.viewEnabled;
  if (typeof saved.otherEnabled === 'boolean') otherEnabled = saved.otherEnabled;
  if (!followEnabled && !likeEnabled && !commentEnabled && !viewEnabled && !otherEnabled) followEnabled = true;

  const lq = normalizeSimple(saved.likeMaxPerHour, saved.likeMaxPerDay, 12, 100);
  likeMaxPerHour = lq.h; likeMaxPerDay = lq.d;
  const cq = normalizeSimple(saved.commentMaxPerHour, saved.commentMaxPerDay, 6, 50);
  commentMaxPerHour = cq.h; commentMaxPerDay = cq.d;
  const vq = normalizeSimple(saved.viewMaxPerHour, saved.viewMaxPerDay, 30, 150);
  viewMaxPerHour = vq.h; viewMaxPerDay = vq.d;
  const oq = normalizeSimple(saved.otherMaxPerHour, saved.otherMaxPerDay, 15, 80);
  otherMaxPerHour = oq.h; otherMaxPerDay = oq.d;

  if (typeof saved.minRewardEnabled === 'boolean') minRewardEnabled = saved.minRewardEnabled;
  if (typeof saved.minRewardValue === 'number' && Number.isFinite(saved.minRewardValue) && saved.minRewardValue >= 0) {
    minRewardValue = Number(saved.minRewardValue.toFixed(4));
  }
  if (typeof saved.highValueEnabled === 'boolean') highValueEnabled = saved.highValueEnabled;
  if (saved.highValueMin !== undefined) {
    const hv = parseFloat(saved.highValueMin);
    if (Number.isFinite(hv) && hv >= 0) highValueMin = Number(hv.toFixed(4));
  }
  if (typeof saved.sleepEnabled === 'boolean') sleepEnabled = saved.sleepEnabled;
  if (saved.sleepStart !== undefined) sleepStart = normalizeSleepTime(saved.sleepStart, sleepStart);
  if (saved.sleepEnd !== undefined) sleepEnd = normalizeSleepTime(saved.sleepEnd, sleepEnd);
  if (typeof saved.autoWithdrawEnabled === 'boolean') autoWithdrawEnabled = saved.autoWithdrawEnabled;
  if (saved.autoWithdrawMin !== undefined) {
    const aw = parseFloat(saved.autoWithdrawMin);
    if (Number.isFinite(aw)) autoWithdrawMin = Math.min(1000, Math.max(0.10, Number(aw.toFixed(2))));
  }
  if (typeof saved.foxiEnabled === 'boolean') foxiEnabled = saved.foxiEnabled;
  if (saved.networks && typeof saved.networks === 'object') {
    for (const k of NETWORK_KEYS) {
      if (saved.networks[k] !== undefined) networksEnabled[k] = !!saved.networks[k];
    }
    // 'other' juga mencakup jaringan di luar 4 utama; kalau pengguna mengisi key lain, hormati
    for (const [k, v] of Object.entries(saved.networks)) {
      if (!NETWORK_KEYS.includes(k)) networksEnabled[k] = !!v;
    }
    // Migrasi dari versi lama: networks.other === false tanpa switch per-platform = semua jaringan 'other' dimatikan.
    if (saved.networks.other === false) {
      for (const p of OTHER_SWITCH_KEYS) {
        if (saved.networks[p] === undefined) networksEnabled[p] = false;
      }
    }
    for (const p of SWITCH_PLATFORM_KEYS) {
      if (typeof networksEnabled[p] !== 'boolean') networksEnabled[p] = true;
    }
  }
  const rawPlatformLimits = saved.platformLimits && typeof saved.platformLimits === 'object' ? saved.platformLimits : null;
  platformLimits = parsePlatformLimits(rawPlatformLimits, buildDefaultPlatformLimits());
  if (!isBoot) {
    const anyNet = ALL_NETWORK_SWITCH_KEYS.some(k => networksEnabled[k] !== false);
    if (!anyNet) networksEnabled.other = true;
  }
}

// ─── Profil Setelan per Mode (PR.Social, FoxiGrow, TurboAbonnes) ──────────────
// Variabel runtime di atas selalu mencerminkan profil PR.Social. FoxiGrow & TurboAbonnes
// membaca profilnya sendiri lewat profileOf(mode) (bisa aktif bersamaan).
// Tiap mode punya setelan terpisah: jenis tugas, sosmed aktif, pagu per platform, filter reward,
// tarik saldo otomatis. Jam tidur, Web Monitor, dan switch aktif mode bersifat global.
const MODE_KEYS = ['prs', 'foxi', 'turbo'];
const FOXI_MIN_WITHDRAW_USD = 2;
const TURBO_MIN_WITHDRAW_EUR = 0.10;
const RETRY_MAX_ATTEMPTS = 3; // total percobaan (1 awal + 2 retry) untuk FoxiGrow & TurboAbonnes

// ─── Database Komentar Positif (dipakai PR.Social, FoxiGrow, TurboAbonnes) ────
// Semua komentar minimal 5 kata, positif, natural, tanpa link/promosi. Dipilih acak
// tanpa mengulang komentar yang baru dipakai (anti copy-paste).
const POSITIVE_COMMENT_DB = [
  'This is such a wonderful post, thank you for sharing it!',
  'Really love this content, it truly made my day better!',
  'Amazing work here, keep sharing more great posts like this!',
  'Fantastic quality content, I really enjoyed reading every part of it!',
  'Such a helpful post, this is exactly what I needed today!',
  'Great job on this, the effort really shows in every detail!',
  'Brilliant content as always, I look forward to seeing more!',
  'This honestly made me smile, thanks for the positive energy!',
  'So inspiring to see this, keep up the amazing work!',
  'Very well explained, I learned something new and useful here!',
  'Lovely post, the message really resonates with me today!',
  'Awesome share, this deserves so much more attention and love!',
  'Beautifully written and very thoughtful, thank you for posting this!',
  'This is pure gold, saving it to read again later!',
  'Superb content, it is clear how much care went into this!',
  'Thanks for this uplifting post, it made my day brighter!',
  'What a great reminder, I really needed to see this today!',
  'Excellent post, every point here is clear and valuable!',
  'Love the positive vibes here, keep them coming please!',
  'Such a refreshing perspective, I totally agree with your point!',
  'This is really well done, congrats on the amazing work!',
  'Wonderful insight, I am glad this showed up on my feed!',
  'Great content, it is both entertaining and genuinely useful!',
  'Honestly inspiring, this motivates me to do my best too!',
  'Very thoughtful and well presented, thanks for putting this together!',
  'Amazing energy in this post, I really enjoyed every second of it!',
  'This made my afternoon, such a lovely and positive update!',
  'Top quality post, I would love to see more content like this!',
  'Thanks for sharing your experience, this is really encouraging!',
  'Such a great idea, I hope more people get to see this!',
  'Really appreciate the details here, everything is so well explained!',
  'This is fantastic, the dedication behind it really shines through!',
  'Love this so much, it is both inspiring and practical!',
  'Great perspective, I never thought about it that way before!',
  'Awesome post, keep inspiring everyone with your wonderful content!',
  'This is such a gem, thank you for taking the time to share!',
  'Very nice work, the presentation is clean and easy to follow!',
  'Such positive energy, this post genuinely brightened my day!',
  'Really well said, I could not agree more with this message!',
  'What a fantastic share, this deserves all the praise it gets!',
  'Great read, short sweet and packed with useful information!',
  'I love how clear and honest this post is, thank you!',
  'This is awesome, thanks for bringing such good vibes here!',
  'Really enjoyed this, looking forward to your next great post!',
  'Such a cool idea, I am excited to try this myself soon!',
  'Wonderful content, it is obvious that a lot of thought went into it!',
  'Bravo on this post, it is inspiring and very well made!',
  'This totally made my day, thank you for the positivity!',
  'Such a valuable share, I will definitely keep this in mind!',
  'Great stuff, this is the kind of content I love seeing!',
  'Really nice explanation, it makes everything so much easier to understand!',
  'Love this update, congratulations on the progress and hard work!',
  'This is really inspiring, thank you for sharing your journey with us!',
  'Awesome results, all that effort clearly paid off in the end!',
  'So happy to see this, wishing you even more success ahead!',
  'Excellent work, this is genuinely helpful and easy to appreciate!',
  'Such a sweet post, it put a big smile on my face!',
  'Thank you for this, the positivity here is truly contagious!',
  'This is brilliantly done, I am impressed by the quality!',
  'Great little reminder to stay positive and keep going everyone!',
  'Really solid post, every detail is on point and meaningful!',
  'Such a breath of fresh air, I really needed this positivity today!',
];
let positiveCommentRecent = [];
function commentWordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}
function pickPositiveComment(opts = {}) {
  const minWords = Math.max(5, Number(opts && opts.minWords) || 5);
  const pool = POSITIVE_COMMENT_DB.filter(t => commentWordCount(t) >= minWords);
  if (!pool.length) return 'This is such a wonderful post, thank you for sharing it!';
  const recent = new Set(Array.isArray(positiveCommentRecent) ? positiveCommentRecent : []);
  let candidates = pool.filter(t => !recent.has(t));
  if (!candidates.length) candidates = pool.slice();
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  positiveCommentRecent.push(pick);
  const keepMax = Math.min(16, Math.max(4, pool.length - 1));
  while (positiveCommentRecent.length > keepMax) positiveCommentRecent.shift();
  return pick;
}
let modeProfiles = { prs: null, foxi: null, turbo: null };

function enabledModeKeys() {
  const arr = [];
  if (prsEnabled) arr.push('prs');
  if (foxiEnabled) arr.push('foxi');
  if (turboEnabled) arr.push('turbo');
  return arr;
}
function profileOf(modeKey) {
  if (modeProfiles && modeProfiles[modeKey]) return modeProfiles[modeKey];
  return (modeProfiles && modeProfiles.prs) || {};
}
function activeModeKey() { return 'prs'; } // legacy: runtime selalu PRS

function cloneJson(obj) {
  try { return JSON.parse(JSON.stringify(obj)); } catch { return obj; }
}

function captureActiveModeProfile() {
  return {
    maxPerHour: userMaxPerHour, maxPerDay: userMaxPerDay,
    followEnabled, likeEnabled, commentEnabled, viewEnabled, otherEnabled,
    likeMaxPerHour, likeMaxPerDay, commentMaxPerHour, commentMaxPerDay,
    viewMaxPerHour, viewMaxPerDay, otherMaxPerHour, otherMaxPerDay,
    minRewardEnabled, minRewardValue,
    highValueEnabled, highValueMin,
    autoWithdrawEnabled, autoWithdrawMin,
    networks: { ...networksEnabled },
    platformLimits: clonePlatformLimits(),
  };
}

function normalizeAutoWithdrawConfig(mode, profile) {
  const p = profile && typeof profile === 'object' ? profile : {};
  if (mode === 'foxi') {
    p.autoWithdrawEnabled = p.autoWithdrawEnabled !== false;
    let m = parseFloat(p.autoWithdrawMin);
    if (!Number.isFinite(m)) m = FOXI_MIN_WITHDRAW_USD;
    p.autoWithdrawMin = Math.min(100000, Math.max(FOXI_MIN_WITHDRAW_USD, Number(m.toFixed(2))));
    const addr = String(p.autoWithdrawAddress || '').trim();
    p.autoWithdrawAddress = /^0x[a-fA-F0-9]{40}$/.test(addr) ? addr : '';
  } else if (mode === 'turbo') {
    p.autoWithdrawEnabled = p.autoWithdrawEnabled !== false;
    let m = parseFloat(p.autoWithdrawMin);
    if (!Number.isFinite(m)) m = TURBO_MIN_WITHDRAW_EUR;
    p.autoWithdrawMin = Math.min(100000, Math.max(TURBO_MIN_WITHDRAW_EUR, Number(m.toFixed(2))));
    p.autoWithdrawEmailCode = String(p.autoWithdrawEmailCode || '').trim().slice(0, 12);
  } else {
    p.autoWithdrawEnabled = p.autoWithdrawEnabled !== false;
    let m = parseFloat(p.autoWithdrawMin);
    if (!Number.isFinite(m)) m = 0.5;
    p.autoWithdrawMin = Math.min(1000, Math.max(0.10, Number(m.toFixed(2))));
  }
  return p;
}

function defaultTurboProfileFrom(base) {
  const p = cloneJson(base || {});
  p.followEnabled = base && base.followEnabled !== undefined ? !!base.followEnabled : true;
  p.likeEnabled = base && base.likeEnabled !== undefined ? !!base.likeEnabled : true;
  p.commentEnabled = base && base.commentEnabled !== undefined ? !!base.commentEnabled : true;
  p.viewEnabled = false;
  p.otherEnabled = false;
  p.autoWithdrawEnabled = true;
  p.autoWithdrawMin = TURBO_MIN_WITHDRAW_EUR;
  p.autoWithdrawEmailCode = '';
  return p;
}

// Normalisasi profil mode non-PRS tanpa mengubah runtime PR.Social secara permanen.
function normalizeProfileForMode(mode, candidate, fallback) {
  const prsSnap = cloneJson(captureActiveModeProfile());
  const globalPart = { sleepEnabled, sleepStart, sleepEnd };
  const base = candidate && typeof candidate === 'object' ? candidate : (fallback || {});
  applySettingsObject(Object.assign({}, base, globalPart), true);
  const cap = captureActiveModeProfile();
  const out = normalizeAutoWithdrawConfig(mode, Object.assign({}, base, cap));
  // runtime PR.Social dikembalikan
  applySettingsObject(Object.assign({}, prsSnap, globalPart), true);
  return out;
}

function restoreSettingsFromStored(saved) {
  saved = saved && typeof saved === 'object' ? saved : {};
  const legacyFormat = !('turboEnabled' in saved) && !(saved.prs && saved.foxi && saved.turbo);
  // 1) Terapkan setelan flat lama ke runtime untuk mendapat basis default PR.Social.
  applySettingsObject(saved, true);
  const baseSnap = captureActiveModeProfile();
  const prsRaw = saved.prs && typeof saved.prs === 'object' ? cloneJson(saved.prs) : baseSnap;
  const foxiRaw = saved.foxi && typeof saved.foxi === 'object' ? cloneJson(saved.foxi) : cloneJson(prsRaw);
  const turboRaw = saved.turbo && typeof saved.turbo === 'object' ? cloneJson(saved.turbo) : defaultTurboProfileFrom(prsRaw);
  if (legacyFormat) {
    // Migrasi dari versi single-mode: aktifkan auto withdraw untuk ketiga mode.
    prsRaw.autoWithdrawEnabled = true;
    if (prsRaw.autoWithdrawMin == null) prsRaw.autoWithdrawMin = 0.5;
    foxiRaw.autoWithdrawEnabled = true;
    foxiRaw.autoWithdrawMin = Math.max(FOXI_MIN_WITHDRAW_USD, Number(foxiRaw.autoWithdrawMin) >= FOXI_MIN_WITHDRAW_USD ? Number(foxiRaw.autoWithdrawMin) : FOXI_MIN_WITHDRAW_USD);
    turboRaw.autoWithdrawEnabled = true;
    turboRaw.autoWithdrawMin = TURBO_MIN_WITHDRAW_EUR;
  }
  prsEnabled = typeof saved.prsEnabled === 'boolean' ? saved.prsEnabled : (legacyFormat ? !saved.foxiEnabled : true);
  foxiEnabled = typeof saved.foxiEnabled === 'boolean' ? saved.foxiEnabled : false;
  turboEnabled = typeof saved.turboEnabled === 'boolean' ? saved.turboEnabled : false;
  if (!prsEnabled && !foxiEnabled && !turboEnabled) prsEnabled = true;
  if (typeof saved.sleepEnabled === 'boolean') sleepEnabled = saved.sleepEnabled;
  if (saved.sleepStart !== undefined) sleepStart = normalizeSleepTime(saved.sleepStart, sleepStart);
  if (saved.sleepEnd !== undefined) sleepEnd = normalizeSleepTime(saved.sleepEnd, sleepEnd);
  if (typeof saved.fastModeEnabled === 'boolean') fastModeEnabled = saved.fastModeEnabled;
  const globalPart = { sleepEnabled, sleepStart, sleepEnd };

  // 2) PR.Social → runtime permanen (dinormalisasi)
  applySettingsObject(Object.assign({}, prsRaw, globalPart), true);
  modeProfiles = { prs: null, foxi: null, turbo: null };
  modeProfiles.prs = normalizeAutoWithdrawConfig('prs', Object.assign({}, prsRaw, captureActiveModeProfile()));
  applySettingsObject(Object.assign({}, modeProfiles.prs, globalPart), true);
  modeProfiles.prs = normalizeAutoWithdrawConfig('prs', Object.assign({}, prsRaw, captureActiveModeProfile()));
  // 3) FoxiGrow & TurboAbonnes dinormalisasi terpisah
  modeProfiles.foxi = normalizeProfileForMode('foxi', Object.assign({}, foxiRaw, normalizeAutoWithdrawConfig('foxi', foxiRaw)), modeProfiles.prs);
  modeProfiles.turbo = normalizeProfileForMode('turbo', Object.assign({}, turboRaw, normalizeAutoWithdrawConfig('turbo', turboRaw)), modeProfiles.prs);
}

function buildStoredSettings() {
  const prs = normalizeAutoWithdrawConfig('prs', Object.assign({}, modeProfiles.prs || {}, captureActiveModeProfile()));
  modeProfiles.prs = prs;
  return Object.assign({}, prs, {
    prsEnabled, foxiEnabled, turboEnabled,
    sleepEnabled, sleepStart, sleepEnd,
    fastModeEnabled,
    prs, foxi: modeProfiles.foxi, turbo: modeProfiles.turbo,
  });
}

async function loadSettings() {
  const saved = await get('settings');
  restoreSettingsFromStored(saved);
}

function currentSettingsSnapshot() {
  const snap = captureActiveModeProfile();
  return Object.assign({}, snap, {
    mode: 'prs',
    prsEnabled, foxiEnabled, turboEnabled,
    enabledModes: enabledModeKeys(),
    sleepEnabled, sleepStart, sleepEnd,
    fastModeEnabled,
  });
}

// ─── Jam Tidur Opsional (WIB / UTC+7) ────────────────────────────────────────
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
function normalizeSleepTime(raw, fallback = '23:00') {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw == null ? '' : raw).trim());
  if (!m) return fallback;
  const h = Number(m[1]), mi = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return fallback;
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}
function parseHmToMinutes(raw) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw == null ? '' : raw).trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return h * 60 + mi;
}
function formatWibTime(ms) {
  const d = new Date(Number(ms) + WIB_OFFSET_MS);
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}
// Status jam tidur pada waktu tertentu (ms epoch). Mendukung rentang lewat tengah malam (mis. 23:00–04:30).
function sleepWindowStatus(atMs = Date.now()) {
  if (!sleepEnabled) return null;
  const sMin = parseHmToMinutes(sleepStart);
  const eMin = parseHmToMinutes(sleepEnd);
  if (sMin == null || eMin == null || sMin === eMin) return null;
  const wibMs = Number(atMs) + WIB_OFFSET_MS;
  const wib = new Date(wibMs);
  const cur = wib.getUTCHours() * 60 + wib.getUTCMinutes();
  const y = wib.getUTCFullYear(), mo = wib.getUTCMonth(), d = wib.getUTCDate();
  const atWib = (dayOffset, minutes) => Date.UTC(y, mo, d + dayOffset, Math.floor(minutes / 60), minutes % 60, 0, 0) - WIB_OFFSET_MS;
  let active = false, startAt = 0, endAt = 0;
  if (sMin < eMin) {
    active = cur >= sMin && cur < eMin;
    if (active) {
      startAt = atWib(0, sMin);
      endAt = atWib(0, eMin);
    } else if (cur < sMin) {
      startAt = atWib(0, sMin);
      endAt = atWib(0, eMin);
    } else {
      startAt = atWib(1, sMin);
      endAt = atWib(1, eMin);
    }
  } else {
    active = cur >= sMin || cur < eMin;
    if (active) {
      if (cur < eMin) {
        startAt = atWib(-1, sMin);
        endAt = atWib(0, eMin);
      } else {
        startAt = atWib(0, sMin);
        endAt = atWib(1, eMin);
      }
    } else {
      startAt = atWib(0, sMin);
      endAt = atWib(1, eMin);
    }
  }
  return { active, startAt, endAt, start: sleepStart, end: sleepEnd, nowWib: formatWibTime(atMs) };
}
function sleepPauseMessage(sw) {
  return `Jam tidur aktif (${sw.start}–${sw.end} WIB). Bot lanjut otomatis pkl ${formatWibTime(sw.endAt)} WIB.`;
}

// Terapkan field setelan flat (payload profil / dashboard legacy) ke variabel runtime (mode aktif).
function applyFlatSettingsToRuntime(settings) {
  settings = settings || {};
  const oldGlobals = {
    followHour: userMaxPerHour, followDay: userMaxPerDay,
    likeHour: likeMaxPerHour, likeDay: likeMaxPerDay,
    commentHour: commentMaxPerHour, commentDay: commentMaxPerDay,
    viewHour: viewMaxPerHour, viewDay: viewMaxPerDay,
    otherHour: otherMaxPerHour, otherDay: otherMaxPerDay,
  };
  const prevAutoWithdrawEnabled = autoWithdrawEnabled;
  const prevAutoWithdrawMin = autoWithdrawMin;
  const q = normalizeQuotaSettings(
    settings.maxPerHour !== undefined ? settings.maxPerHour : userMaxPerHour,
    settings.maxPerDay !== undefined ? settings.maxPerDay : userMaxPerDay
  );
  userMaxPerHour = q.hour; userMaxPerDay = q.day;

  const nf = settings.followEnabled !== undefined ? !!settings.followEnabled : followEnabled;
  const nl = settings.likeEnabled !== undefined ? !!settings.likeEnabled : likeEnabled;
  const nc = settings.commentEnabled !== undefined ? !!settings.commentEnabled : commentEnabled;
  const nv = settings.viewEnabled !== undefined ? !!settings.viewEnabled : viewEnabled;
  const no = settings.otherEnabled !== undefined ? !!settings.otherEnabled : otherEnabled;
  if (nf || nl || nc || nv || no) {
    followEnabled = nf; likeEnabled = nl; commentEnabled = nc; viewEnabled = nv; otherEnabled = no;
  }

  const lq = normalizeSimple(settings.likeMaxPerHour !== undefined ? settings.likeMaxPerHour : likeMaxPerHour,
    settings.likeMaxPerDay !== undefined ? settings.likeMaxPerDay : likeMaxPerDay, 12, 100);
  likeMaxPerHour = lq.h; likeMaxPerDay = lq.d;
  const cq = normalizeSimple(settings.commentMaxPerHour !== undefined ? settings.commentMaxPerHour : commentMaxPerHour,
    settings.commentMaxPerDay !== undefined ? settings.commentMaxPerDay : commentMaxPerDay, 6, 50);
  commentMaxPerHour = cq.h; commentMaxPerDay = cq.d;
  const vq = normalizeSimple(settings.viewMaxPerHour !== undefined ? settings.viewMaxPerHour : viewMaxPerHour,
    settings.viewMaxPerDay !== undefined ? settings.viewMaxPerDay : viewMaxPerDay, 30, 150);
  viewMaxPerHour = vq.h; viewMaxPerDay = vq.d;
  const oq = normalizeSimple(settings.otherMaxPerHour !== undefined ? settings.otherMaxPerHour : otherMaxPerHour,
    settings.otherMaxPerDay !== undefined ? settings.otherMaxPerDay : otherMaxPerDay, 15, 80);
  otherMaxPerHour = oq.h; otherMaxPerDay = oq.d;

  if (settings.networks && typeof settings.networks === 'object') {
    const next = { ...networksEnabled };
    for (const k of Object.keys(settings.networks)) {
      next[k] = !!settings.networks[k];
    }
    // Migrasi lama: networks.other=false tanpa switch per-platform → matikan jaringan 'other'.
    if (settings.networks.other === false) {
      for (const p of OTHER_SWITCH_KEYS) {
        if (settings.networks[p] === undefined) next[p] = false;
      }
    }
    if (ALL_NETWORK_SWITCH_KEYS.some(k => next[k] !== false)) networksEnabled = next;
  }

  const hasPlatformPayload = settings.platformLimits && typeof settings.platformLimits === 'object';
  if (hasPlatformPayload) {
    platformLimits = parsePlatformLimits(settings.platformLimits, platformLimits);
  } else {
    // Simpan dari dashboard/legacy: kalau batas default diubah, terapkan ke semua platform untuk bucket itu.
    const changed = (hVal, dVal, oh, od) =>
      (hVal !== undefined && Number(hVal) !== oh) || (dVal !== undefined && Number(dVal) !== od);
    const syncAll = (bucket, changedFlag) => {
      if (!changedFlag) return;
      let h, d;
      if (bucket === 'follow') { h = userMaxPerHour; d = userMaxPerDay; }
      else if (bucket === 'like') { h = likeMaxPerHour; d = likeMaxPerDay; }
      else if (bucket === 'comment') { h = commentMaxPerHour; d = commentMaxPerDay; }
      else if (bucket === 'view') { h = viewMaxPerHour; d = viewMaxPerDay; }
      else { h = otherMaxPerHour; d = otherMaxPerDay; }
      for (const key of LIMIT_KEYS) {
        if (!platformLimits[key]) platformLimits[key] = {};
        platformLimits[key][bucket] = clampPlatformLimit(bucket, h, d, defaultLimitFor(key, bucket), key);
      }
    };
    syncAll('follow', changed(settings.maxPerHour, settings.maxPerDay, oldGlobals.followHour, oldGlobals.followDay));
    syncAll('like', changed(settings.likeMaxPerHour, settings.likeMaxPerDay, oldGlobals.likeHour, oldGlobals.likeDay));
    syncAll('comment', changed(settings.commentMaxPerHour, settings.commentMaxPerDay, oldGlobals.commentHour, oldGlobals.commentDay));
    syncAll('view', changed(settings.viewMaxPerHour, settings.viewMaxPerDay, oldGlobals.viewHour, oldGlobals.viewDay));
    syncAll('other', changed(settings.otherMaxPerHour, settings.otherMaxPerDay, oldGlobals.otherHour, oldGlobals.otherDay));
  }

  if (typeof settings.autoWithdrawEnabled === 'boolean') autoWithdrawEnabled = settings.autoWithdrawEnabled;
  if (settings.autoWithdrawMin !== undefined) {
    const aw = parseFloat(settings.autoWithdrawMin);
    if (Number.isFinite(aw)) autoWithdrawMin = Math.min(1000, Math.max(0.10, Number(aw.toFixed(2))));
  }
  if (settings.minRewardEnabled !== undefined) minRewardEnabled = !!settings.minRewardEnabled;
  if (settings.minRewardValue !== undefined) {
    const parsed = parseFloat(settings.minRewardValue);
    if (Number.isFinite(parsed) && parsed >= 0) minRewardValue = Number(parsed.toFixed(4));
  }
  if (typeof settings.highValueEnabled === 'boolean') highValueEnabled = settings.highValueEnabled;
  if (settings.highValueMin !== undefined) {
    const parsed = parseFloat(settings.highValueMin);
    if (Number.isFinite(parsed) && parsed >= 0) highValueMin = Number(parsed.toFixed(4));
  }
  return autoWithdrawEnabled !== prevAutoWithdrawEnabled || Math.abs(autoWithdrawMin - prevAutoWithdrawMin) > 1e-9;
}

async function saveSettings(settings) {
  settings = settings || {};
  const locked = STATE.running || STATE.phase === 'paused';
  const targetMode = ['prs', 'foxi', 'turbo'].includes(settings.mode) ? settings.mode : 'prs';
  const hasProfile = !!(settings.profile && typeof settings.profile === 'object' && !Array.isArray(settings.profile));
  if (!modeProfiles.prs) restoreSettingsFromStored({});

  if (!locked) {
    if (hasProfile) {
      const incoming = Object.assign({}, settings.profile);
      if (targetMode === 'prs') {
        const prevEn = autoWithdrawEnabled, prevMin = autoWithdrawMin;
        applyFlatSettingsToRuntime(incoming);
        const base = Object.assign({}, modeProfiles.prs || {}, incoming);
        modeProfiles.prs = normalizeAutoWithdrawConfig('prs', Object.assign({}, base, captureActiveModeProfile()));
        applySettingsObject(Object.assign({}, modeProfiles.prs, { sleepEnabled, sleepStart, sleepEnd }), true);
        if (autoWithdrawEnabled !== prevEn || Math.abs(autoWithdrawMin - prevMin) > 1e-9) resetAutoWithdrawEpisode();
      } else {
        const base = Object.assign({}, modeProfiles[targetMode] || modeProfiles.prs);
        const merged = Object.assign({}, base, incoming);
        modeProfiles[targetMode] = normalizeProfileForMode(targetMode, merged, modeProfiles.prs);
        if (targetMode === 'foxi') {
          foxiWallet.lastTryAt = 0;
          if (foxiEnabled) { STATE.foxiLastError = ''; }
        } else if (targetMode === 'turbo') {
          turboWallet.lastTryAt = 0;
          turboSummary.lastTryAt = 0;
          if (turboEnabled) { STATE.turboLastError = ''; }
        }
      }
    } else {
      // Flat/legacy (dashboard): terapkan ke profil PR.Social.
      const prevEn = autoWithdrawEnabled, prevMin = autoWithdrawMin;
      applyFlatSettingsToRuntime(settings);
      modeProfiles.prs = normalizeAutoWithdrawConfig('prs', Object.assign({}, modeProfiles.prs || {}, captureActiveModeProfile()));
      applySettingsObject(Object.assign({}, modeProfiles.prs, { sleepEnabled, sleepStart, sleepEnd }), true);
      if (autoWithdrawEnabled !== prevEn || Math.abs(autoWithdrawMin - prevMin) > 1e-9) resetAutoWithdrawEpisode();
    }

    // Switch aktif/nonaktif tiap mode (independen, minimal satu mode aktif)
    const prevStates = { prs: prsEnabled, foxi: foxiEnabled, turbo: turboEnabled };
    if (typeof settings.prsEnabled === 'boolean') prsEnabled = settings.prsEnabled;
    if (typeof settings.foxiEnabled === 'boolean') foxiEnabled = settings.foxiEnabled;
    if (typeof settings.turboEnabled === 'boolean') turboEnabled = settings.turboEnabled;
    if (!prsEnabled && !foxiEnabled && !turboEnabled) prsEnabled = true;
    if (prsEnabled !== prevStates.prs && prsEnabled) STATE.lastError = '';
    if (foxiEnabled !== prevStates.foxi) {
      if (foxiEnabled) { STATE.foxiLastError = ''; foxiWallet.lastTryAt = 0; }
    }
    if (turboEnabled !== prevStates.turbo) {
      if (turboEnabled) { STATE.turboLastError = ''; turboWallet.lastTryAt = 0; turboSummary.lastTryAt = 0; turboSessionPausedUntil = 0; }
    }
  }

  if (typeof settings.sleepEnabled === 'boolean') sleepEnabled = settings.sleepEnabled;
  if (settings.sleepStart !== undefined) sleepStart = normalizeSleepTime(settings.sleepStart, sleepStart);
  if (settings.sleepEnd !== undefined) sleepEnd = normalizeSleepTime(settings.sleepEnd, sleepEnd);
  if (typeof settings.fastModeEnabled === 'boolean') {
    const prevFastMode = fastModeEnabled;
    fastModeEnabled = settings.fastModeEnabled;
    if (fastModeEnabled !== prevFastMode) {
      log(fastModeEnabled
        ? 'Mode cepat diaktifkan: pagu like/view naik dalam batas aman + istirahat manusiawi 2-4 mnt (follow & komentar tetap).'
        : 'Mode cepat dinonaktifkan: pacing standar (like 12/jam, view 30/jam, istirahat 4-9 mnt).', 'info');
    }
  }

  const stored = buildStoredSettings();
  await put({ settings: stored });
  resetModeWaitUntil();
  const nextSnap = currentSettingsSnapshot();

  // Jika jam tidur baru diaktifkan saat bot sedang berjalan dan sekarang masuk rentangnya → jeda tidur.
  const swSettings = sleepWindowStatus(now());
  if (STATE.running && STATE.phase !== 'paused' && swSettings && swSettings.active) {
    await enterCooldownPause('sleep', swSettings.endAt, sleepPauseMessage(swSettings));
    return nextSnap;
  }

  // Jika sedang pause global tapi kuota PRS baru memungkinkan lanjut, langsung resume
  if (STATE.running && STATE.phase === 'paused' && hasAnyAvailableSlot() && !(swSettings && swSettings.active)) {
    await resumeFromPause('Pengaturan dinaikkan oleh pengguna — melanjutkan bot...');
  } else {
    updateBadge();
    broadcastState();
  }
  return nextSnap;
}

// ─── State Mesin ──────────────────────────────────────────────────────────────
let STATE = {
  running: false,
  phase: 'idle',
  prTabId: null,
  targetTabId: null,
  taskCount: 0,
  confirmedCount: 0,
  errorCount: 0,
  skippedCount: 0,
  earnedSessionMicro: 0,
  prTodayUsd: null,
  prTodayTasks: 0,
  prTodayDate: '',
  prTotalUsd: null,
  prCounts: null,
  prSyncAt: 0,
  prBalanceUsd: null,
  prWithdrawnUsd: null,
  prWithdrawnCount: 0,
  prWithdrawPendingUsd: 0,
  prWithdrawPendingCount: 0,
  prSavedPaymentCount: 0,
  prWalletAt: 0,
  prWalletError: '',
  accountNames: {},
  lastError: '',
  lastAction: '',
  logs: [],
  startedAt: 0,
  pauseType: null,
  pauseUntil: 0,
  waitUntilTs: 0,
  waitReason: '',
  igFollowLimitUntil: 0,
  followCooldownReason: null,
  recheck: { active: false, done: 0, total: 0, currentUser: '', summary: '' },
  currentTask: null,
  currentTaskMode: '',
  networkCounts: {},
  platformStatus: {},
  pendingReview: [],
  cancelledByUser: false,
  foxiStats: { taskCount: 0, confirmedCount: 0, errorCount: 0, skippedCount: 0, earnedSessionMicro: 0 },
  foxiLastError: '',
  turboStats: { taskCount: 0, confirmedCount: 0, errorCount: 0, skippedCount: 0, earnedSessionMicro: 0 },
  turboLastError: '',
  highValue: { prs: null, foxi: null, turbo: null }, // ringkasan deteksi tugas bernilai besar per mode
};

function defaultTurboStats() {
  return { taskCount: 0, confirmedCount: 0, errorCount: 0, skippedCount: 0, earnedSessionMicro: 0 };
}
function ensureTurboStats() {
  if (!STATE.turboStats || typeof STATE.turboStats !== 'object') STATE.turboStats = defaultTurboStats();
  for (const k of ['taskCount', 'confirmedCount', 'errorCount', 'skippedCount', 'earnedSessionMicro']) {
    const n = Number(STATE.turboStats[k]);
    STATE.turboStats[k] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  return STATE.turboStats;
}

function defaultFoxiStats() {
  return { taskCount: 0, confirmedCount: 0, errorCount: 0, skippedCount: 0, earnedSessionMicro: 0 };
}
function ensureFoxiStats() {
  if (!STATE.foxiStats || typeof STATE.foxiStats !== 'object') STATE.foxiStats = defaultFoxiStats();
  for (const k of ['taskCount', 'confirmedCount', 'errorCount', 'skippedCount', 'earnedSessionMicro']) {
    const n = Number(STATE.foxiStats[k]);
    STATE.foxiStats[k] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  return STATE.foxiStats;
}

let actionHistory = [];        // [{ t, type, platform, action }]
let earningHistory = [];       // [{ at, micro, mode: 'prs'|'foxi'|'turbo' }] — legacy tanpa mode = PR.Social
let earnedTotalMicro = 0;      // total lokal PR.Social (fallback bila server PR.Social belum tersinkron)
let foxiEarnedTotalMicro = 0;  // total lokal FoxiGrow (fallback bila wallet FoxiGrow belum termuat)
let turboEarnedTotalMicro = 0; // total lokal TurboAbonnes (fallback bila wallet TurboAbonnes belum termuat)
let devLogsByDate = {};        // { "YYYY-MM-DD": [{ time, level, msg }] }
let platformCooldownUntil = {}; // net -> epoch ms
let platformCooldownReason = {}; // net -> string
let platformRestrictionLog = {}; // net -> [epoch ms] sinyal pembatasan 24 jam terakhir
let platformSlowdownUntil = {};  // net -> epoch ms (24 jam perlambatan setelah pembatasan)
let netPaceUntil = {};           // net -> epoch ms (jeda minimum antar aksi lintas jenis per jaringan)
let recentGlobalRestrictions = []; // [{ net, at }] untuk jeda total bila >= 3 platform berbeda dibatasi dalam 30 menit
let humanBreak = { actions: 0, nextAfter: 0, nextAt: 0 }; // jeda istirahat manusiawi berkala
let apiPauses = {};            // "net:action" -> epoch ms
let actionBreakerUntil = {};   // "net:act" -> { until, trips, lastTripAt, reason } jeda otomatis bila aksi gagal berulang
let actionFailStreak = {};     // "net:act" -> { count, firstAt, lastAt, reason }
let lastOverviewAt = 0;
let lastOverview = null;

// ─── Update Repo Privat (GitHub) ─────────────────────────────────────────────
const UPDATE_DEFAULT_REPO = {
  owner: 'fataakromulmuttaqin',
  repo: 'tuntasin',
  branch: 'main',
  metaPath: 'version.json',
};
let updateConfig = { ...UPDATE_DEFAULT_REPO, token: '', loaded: false };
let cachedUpdateInfo = null;
let updateDismissedVersion = '';
let updateRequestInFlight = null;

// ─── Deteksi Penolakan Task & Antrean Coba Ulang ──────────────────────────────
const MAX_FAILED_ORDER_RETRIES = 5; // batas coba ulang lokal per order gagal (sama dengan batas percobaan PR.Social)
const FAILED_ORDER_SYNC_INTERVAL_MS = 6 * HOUR_MS;
const FAILED_ORDER_PRUNE_MS = 7 * DAY_MS;
const FAILED_ORDER_STALE_GRACE_MS = 20000; // abaikan status rejected basi sesaat setelah task dimulai ulang
let rejectionTracker = {
  notificationBaselineReady: false,
  rejectedBaselineReady: false,
  lastNotificationId: 0,
  seenRejectedIds: [],
  retryTargets: [],
  failedOrders: [],   // riwayat tugas rejected dari /api/cabinet/my-tasks/list?src=site&st=rejected
  failedSyncAt: 0,
  lastReason: null,
};
let lastRejectionCheckAt = 0;
let lastFailedOrdersSyncTryAt = 0;
let failedOrdersSyncInFlight = null;

// ─── Auto Tarik Saldo (opsional, default NONAKTIF) ────────────────────────────
const AUTO_WITHDRAW_PREFERRED_METHOD = 'usdt_bep20';
const AUTO_WITHDRAW_METHODS = {
  usdt_bep20: { label: 'USDT BEP20', test: (a) => /^0x[a-fA-F0-9]{40}$/.test(a) },
  usdt_ton: { label: 'USDT TON', test: (a) => /^(?:[EU]Q[A-Za-z0-9_-]{46}|0:[a-fA-F0-9]{64})$/.test(a) },
  trx: { label: 'TRX (Tron)', test: (a) => /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) },
  toncoin: { label: 'GRAM (TON)', test: (a) => /^(?:[EU]Q[A-Za-z0-9_-]{46}|0:[a-fA-F0-9]{64})$/.test(a) },
  usdt_trc20: { label: 'USDT TRC20', test: (a) => /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) },
  card_rub: { label: 'Kartu bank (RUB)', card: true, test: (a) => autoWithdrawCardNoOk(a) || /^[•*]{4} ?\d{4}$/.test(a) },
};
const AUTO_WITHDRAW_MAX_RETRIES = 2;             // 2x coba ulang setelah permintaan pertama
const AUTO_WITHDRAW_CHECK_INTERVAL_MS = 60 * 1000;
const AUTO_WITHDRAW_PENDING_INTERVAL_MS = 30 * 1000;
const AUTO_WITHDRAW_RETRY_DELAY_MS = 15 * 60 * 1000;
const AUTO_WITHDRAW_UNCERTAIN_RECHECK_MS = 2 * 60 * 1000;
let autoWithdrawState = {
  status: 'idle',      // idle | pending | uncertain | retry_wait | gave_up | blocked
  pending: null,       // { key, id, amount, address, submittedAt, holdUntil, lastStatus }
  retryCount: 0,
  retryAfter: 0,
  lastCheckedAt: 0,
  lastPaidId: '',
  lastMessage: '',
  blockedKey: '',
};
let autoWithdrawInFlight = false;

let nextReadyByType = { follow: 0, like: 0, comment: 0, view: 0, other: 0 };
let nextReadyByPlatform = {};  // "platformKey:bucket" -> epoch ms (pacing merata per platform)
let lastMyTasksAt = 0;
let lastPrSyncKey = '';
let loopRunning = false;
let modeCursor = 0;
let modeWaitUntil = {};        // mode -> epoch ms (orkestrator tidak memanggil mode sebelum waitMs-nya habis)
function resetModeWaitUntil() { modeWaitUntil = {}; }
let prsSessionPausedUntil = 0;
let runId = 0;
let consecutiveErrors = 0;
let idleBackoffStep = 0;
let filterWarned = new Set();
let trapSkips = {};            // rowId -> { count, until }
let taskExtraTabIds = new Set(); // tab tambahan yang dibuka dari tab target (window.open/target=_blank)
const targetNavStatus = new Map(); // tabId -> { status, url, error, at } respons navigasi tab target
const HARD_FAIL_HTTP_STATUS = new Set([400, 401, 403, 404, 410, 451]);
const PERMANENT_NAV_ERROR_RX = /net::ERR_NAME_NOT_RESOLVED|net::ERR_INVALID_URL|net::ERR_CERT_|net::ERR_SSL_|net::ERR_BLOCKED_BY_CLIENT|net::ERR_UNSAFE_PORT|net::ERR_ADDRESS_INVALID|net::ERR_ADDRESS_UNREACHABLE|net::ERR_TOO_MANY_REDIRECTS/i;
const TRANSIENT_NAV_ERROR_RX = /net::ERR_CONNECTION_|net::ERR_TIMED_OUT|net::ERR_NETWORK_|net::ERR_EMPTY_RESPONSE|net::ERR_PROXY_|net::ERR_QUIC_|net::ERR_INTERNET_DISCONNECTED/i;
let premiumSkipped = {};       // orderId -> { until, reason } (task Premium yang dilewati)
let lastPremiumFeedAt = 0;     // throttle cek daftar task Premium terbuka
let keepAliveTimer = null;
let limitHandling = false;

// ─── Status Lisensi (Ed25519 offline, format ATLIC1) ─────────────────────────
const LICENSE_RECHECK_MS = 60 * 1000;
let licenseStatus = {
  valid: false, code: 'checking', reason: 'Memeriksa lisensi...',
  id: '', buyer: '', plan: '', masked: '', has_token: false,
  is_lifetime: false, issued_at_str: null, expires_at_str: null,
  days_left: null, hours_left: null, clock_source: 'local', clock_tampered: false,
  checked_at: 0,
};
let licenseLastCheckAt = 0;
let licenseCheckPromise = null;

function publicLicenseStatus(res) {
  const r = res || {};
  return {
    valid: !!r.valid,
    code: String(r.code || 'missing'),
    reason: String(r.reason || ''),
    id: String(r.id || ''),
    buyer: String(r.buyer || ''),
    plan: String(r.plan || ''),
    masked: String(r.masked || ''),
    has_token: !!r.has_token,
    is_lifetime: !!r.is_lifetime,
    issued_at_str: r.issued_at_str || null,
    expires_at_str: r.expires_at_str || null,
    days_left: r.days_left != null ? r.days_left : null,
    hours_left: r.hours_left != null ? r.hours_left : null,
    clock_source: String(r.clock_source || 'local'),
    clock_tampered: !!r.clock_tampered,
    issued_at: r.issued_at != null ? Number(r.issued_at) : null,
    expires_at: r.expires_at != null ? Number(r.expires_at) : null,
    checked_at: Number(r.checked_at || now()),
  };
}

async function refreshLicenseStatus(opts = {}) {
  if (licenseCheckPromise) return licenseCheckPromise;
  licenseCheckPromise = (async () => {
    try {
      const TL = globalThis.TuntasinLicense;
      if (!TL || typeof TL.loadStored !== 'function') {
        licenseStatus = publicLicenseStatus({
          valid: false, code: 'license_module_missing',
          reason: 'Modul lisensi tidak termuat. Muat ulang ekstensi Tuntasin.',
        });
        return licenseStatus;
      }
      const res = await TL.loadStored({ allowNetwork: opts.allowNetwork !== false });
      licenseStatus = publicLicenseStatus(res);
    } catch (e) {
      licenseStatus = publicLicenseStatus({
        valid: false, code: 'license_error',
        reason: 'Gagal memeriksa lisensi: ' + String((e && e.message) || e),
      });
    } finally {
      licenseLastCheckAt = now();
      licenseCheckPromise = null;
    }
    return licenseStatus;
  })();
  return licenseCheckPromise;
}

async function activateLicenseInSw(token) {
  const TL = globalThis.TuntasinLicense;
  if (!TL || typeof TL.activate !== 'function') {
    return { ok: false, error: 'Modul lisensi tidak termuat. Muat ulang ekstensi Tuntasin.' };
  }
  const res = await TL.activate(String(token || '').trim(), { allowNetwork: true });
  const status = publicLicenseStatus(res);
  if (res.valid) {
    licenseStatus = status;
    licenseLastCheckAt = now();
    const expTxt = status.is_lifetime ? 'LIFETIME' : (status.plan ? status.plan + ' · ' : '') + 's/d ' + (status.expires_at_str || '-');
    log(`Lisensi aktif: ${status.buyer || status.id || 'License Key'} (${expTxt}).`, 'success');
    broadcastState();
    return { ok: true, license: status };
  }
  return { ok: false, error: res.reason || 'Lisensi tidak valid.', license: status };
}

const alive = (id) => STATE.running && id === runId;

// ─── Log & Monitor ────────────────────────────────────────────────────────────
const MONITOR_ENABLED = false;
let monitorPushEnabled = false;
let monitorToken = '';
let monitorTimer = null;

// ─── Laporan Pendapatan Telegram ──────────────────────────────────────────────
// Token default bisa disimpan di telegram-config.json (di-ignore git) atau diisi lewat Setelan.
const TELEGRAM_DEFAULT_CONFIG = { enabled: true, token: '', chatId: '', intervalMin: 60, events: true };
let telegramFileCfg = null;
let telegramCfg = { enabled: false, token: '', chatId: '', intervalMin: 60, events: true, tokenFromFile: false };
let lastTelegramReportAt = 0;
let telegramLastError = '';
let telegramInFlight = false;
let telegramTimer = null;
let telegramNextTryAt = 0;

function pushToLocalMonitor(snapshot) {
  if (!monitorPushEnabled) return;
  if (monitorTimer) clearTimeout(monitorTimer);
  monitorTimer = setTimeout(() => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 500);
    const headers = { 'Content-Type': 'application/json' };
    if (monitorToken) headers['X-Monitor-Token'] = monitorToken;
    fetch(MONITOR_PUSH_URL, {
      method: 'POST', headers, body: JSON.stringify(snapshot), signal: ac.signal,
    }).catch(() => {}).finally(() => clearTimeout(t));
  }, 150);
}

// ─── Panel kontrol lokal (Web Monitor): polling perintah Start/Stop ──────────
// Server lokal (monitor-server.mjs) menyimpan satu perintah one-shot di /api/command.
// Saat bot berjalan, loop aktif membuat service worker tetap hidup → polling tiap 3 dtk.
// Saat bot berhenti, alarm 'monitor-cmd' (1 mnt) membangunkan service worker untuk mengambil perintah.
let monitorCmdInFlight = false;
let monitorCmdTimer = null;
let lastMonitorCmdId = '';

async function pollMonitorCommand() {
  if (!monitorPushEnabled || monitorCmdInFlight) return;
  monitorCmdInFlight = true;
  try {
    const headers = {};
    if (monitorToken) headers['X-Monitor-Token'] = monitorToken;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 2500);
    let res = null;
    try {
      res = await fetch(MONITOR_CMD_URL, { headers, cache: 'no-store', signal: ac.signal });
    } finally { clearTimeout(t); }
    if (!res || !res.ok) return;
    const data = await res.json().catch(() => null);
    const action = String((data && data.action) || '').toLowerCase();
    if (!data || !action) return;
    const id = String(data.id || '');
    if (id && id === lastMonitorCmdId) return;
    lastMonitorCmdId = id;
    if (action === 'start') {
      if (!STATE.running) {
        log('Perintah MULAI bot dari panel kontrol lokal (Web Monitor).', 'info');
        await startBot({ source: 'monitor' });
      }
    } else if (action === 'stop') {
      if (STATE.running) {
        log('Perintah HENTIKAN bot dari panel kontrol lokal (Web Monitor).', 'info');
        await stopBot('monitor');
      }
    }
  } catch {} finally {
    monitorCmdInFlight = false;
  }
}

function ensureMonitorCommandPolling() {
  try {
    if (monitorPushEnabled) {
      try { chrome.alarms.create('monitor-cmd', { periodInMinutes: 1 }); } catch {}
      if (!monitorCmdTimer) monitorCmdTimer = setInterval(() => { pollMonitorCommand(); }, 3000);
      // Jangan panggil langsung saat boot restore masih berjalan — beri jeda singkat.
      setTimeout(() => { pollMonitorCommand(); }, 2500);
    } else {
      try { chrome.alarms.clear('monitor-cmd'); } catch {}
      if (monitorCmdTimer) { clearInterval(monitorCmdTimer); monitorCmdTimer = null; }
    }
  } catch {}
}

function classifyLogLevel(msg) {
  const m = String(msg || '').toLowerCase();
  if (m.includes('limit') || m.includes('gagal') || m.includes('error') || m.includes('tidak ditemukan')) return 'error';
  if (m.includes('berhasil') || m.includes('terkonfirmasi') || m.includes('selesai. melanjutkan') || m.includes('terkirim') || m.includes('approved') || m.includes('tervalidasi')) return 'success';
  if (m.includes('pause') || m.includes('jeda') || m.includes('menunggu') || m.includes('dilewati') || m.includes('dibatalkan') || m.includes('warn')) return 'warn';
  return 'info';
}

const MAX_DEV_LOG_DAYS = 14;
const MAX_DEV_LOGS_PER_DAY = 500;
let saveLogsTimer = null;

function getLocalDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function pruneDevLogs(map) {
  const keys = Object.keys(map || {}).sort();
  if (keys.length > MAX_DEV_LOG_DAYS) {
    for (const oldKey of keys.slice(0, keys.length - MAX_DEV_LOG_DAYS)) delete map[oldKey];
  }
  return map;
}

function scheduleSaveLogs() {
  if (saveLogsTimer) clearTimeout(saveLogsTimer);
  saveLogsTimer = setTimeout(() => {
    saveLogsTimer = null;
    pruneDevLogs(devLogsByDate);
    put({ logs: STATE.logs, devLogsByDate }).catch(() => {});
  }, 800);
}

function log(msg, level = 'info') {
  const d = new Date();
  const ts = d.toTimeString().slice(0, 8);
  const dateKey = getLocalDateKey(d);
  if (level === 'info' && /gagal|error|limit|dilewati|dibatalkan|jeda|menunggu/i.test(msg)) level = classifyLogLevel(msg);
  const entry = { time: ts, level, msg: String(msg) };
  console.log(`[PRBot][${dateKey} ${ts}] ${msg}`);
  if (!Array.isArray(devLogsByDate[dateKey])) devLogsByDate[dateKey] = [];
  devLogsByDate[dateKey].unshift(entry);
  if (devLogsByDate[dateKey].length > MAX_DEV_LOGS_PER_DAY) devLogsByDate[dateKey].length = MAX_DEV_LOGS_PER_DAY;

  STATE.lastAction = String(msg);
  STATE.logs.unshift(entry);
  if (STATE.logs.length > 80) STATE.logs.length = 80;
  scheduleSaveLogs();
  broadcastState();
}

const throttleLogMap = new Map();
function logThrottled(msg, ms = 20000, level = 'info') {
  const last = throttleLogMap.get(msg) || 0;
  if (now() - last < ms) return;
  throttleLogMap.set(msg, now());
  if (throttleLogMap.size > 80) {
    const oldest = Array.from(throttleLogMap.entries()).sort((a, b) => a[1] - b[1]).slice(0, 40);
    oldest.forEach(([k]) => throttleLogMap.delete(k));
  }
  log(msg, level);
}

let saveEngineTimer = null;
function scheduleSaveEngineState() {
  if (saveEngineTimer) clearTimeout(saveEngineTimer);
  saveEngineTimer = setTimeout(() => {
    saveEngineTimer = null;
    put({ engineState: extractEngineState(), botState: sanitizedState() }).catch(() => {});
  }, 500);
}

function extractEngineState() {
  return {
    running: STATE.running,
    phase: STATE.phase,
    taskCount: STATE.taskCount,
    confirmedCount: STATE.confirmedCount,
    errorCount: STATE.errorCount,
    startedAt: STATE.startedAt,
    pauseType: STATE.pauseType,
    pauseUntil: STATE.pauseUntil,
    igFollowLimitUntil: STATE.igFollowLimitUntil,
    earnedSessionMicro: STATE.earnedSessionMicro,
    foxiStats: STATE.foxiStats ? { ...STATE.foxiStats } : defaultFoxiStats(),
    foxiLastError: STATE.foxiLastError || '',
    turboStats: STATE.turboStats ? { ...STATE.turboStats } : defaultTurboStats(),
    turboLastError: STATE.turboLastError || '',
    currentTaskMode: STATE.currentTaskMode || '',
    prTabId: STATE.prTabId,
    foxiTabId: foxiTabId || null,
    targetTabId: STATE.targetTabId,
    lastError: STATE.lastError,
  };
}

function broadcastState() {
  const snap = sanitizedState();
  scheduleSaveEngineState();
  try { chrome.runtime.sendMessage({ type: 'STATE_UPDATE', state: snap }).catch(() => {}); } catch {}
  pushToLocalMonitor(snap);
}

function pruneActionHistory() {
  const cutoff = now() - DAY_MS - 60000;
  let changed = false;
  if (!Array.isArray(actionHistory)) actionHistory = [];
  const before = actionHistory.length;
  actionHistory = actionHistory.filter(e => e && typeof e.t === 'number' && e.t >= cutoff && BUCKETS.includes(e.type));
  if (actionHistory.length !== before) changed = true;
  return changed;
}

function countBucket(type, windowMs) {
  const cutoff = now() - windowMs;
  let c = 0;
  for (const e of actionHistory || []) {
    if (e && e.type === type && e.t >= cutoff) c++;
  }
  return c;
}

function recordBucketAction(type, platform, action, targetKey = '', mode = '') {
  if (!BUCKETS.includes(type)) return;
  actionHistory.push({ t: now(), type, platform: platform || '', action: action || '', target: String(targetKey || '').slice(0, 300), mode: mode || '' });
  pruneActionHistory();
  put({ actionHistory }).catch(() => {});
  humanBreak.actions = (Number(humanBreak.actions) || 0) + 1;
}

// Cek apakah target+aksi yang sama sudah dikerjakan mode lain (platform lain) baru-baru ini.
// Mencegah akun sosial yang sama melakukan aksi ganda pada target yang sama dari 2–3 platform.
function targetRecentlyActed(net, action, rawTarget, ts = now(), selfMode = '') {
  const tk = normalizeTargetKey(rawTarget);
  if (!tk) return false;
  const netKey = platformKeyForTask(net);
  const actKey = handlerKind(action) || String(action || '').toLowerCase();
  const win = /comment/.test(actKey) ? 6 * HOUR_MS : DAY_MS;
  const cutoff = ts - win;
  for (const e of actionHistory || []) {
    if (!e || !(Number(e.t) >= cutoff)) continue;
    if (platformKeyForHistory(e.platform) !== netKey) continue;
    if (!e.target || e.target !== tk) continue;
    if (!e.mode || (selfMode && e.mode === selfMode)) continue;
    const eAct = handlerKind(e.action) || String(e.action || '').toLowerCase();
    if (eAct !== actKey) continue;
    return true;
  }
  return false;
}

function recordEarning(micro, mode) {
  if (!(micro > 0)) return;
  const m = mode === 'foxi' || mode === 'turbo' || mode === 'prs' ? mode : 'prs';
  if (m === 'foxi') {
    ensureFoxiStats();
    STATE.foxiStats.earnedSessionMicro = (STATE.foxiStats.earnedSessionMicro || 0) + micro;
    foxiEarnedTotalMicro = (foxiEarnedTotalMicro || 0) + micro;
  } else if (m === 'turbo') {
    ensureTurboStats();
    STATE.turboStats.earnedSessionMicro = (STATE.turboStats.earnedSessionMicro || 0) + micro;
    turboEarnedTotalMicro = (turboEarnedTotalMicro || 0) + micro;
  } else {
    STATE.earnedSessionMicro = (STATE.earnedSessionMicro || 0) + micro;
    earnedTotalMicro = (earnedTotalMicro || 0) + micro;
  }
  const cutoff = now() - 7 * DAY_MS;
  earningHistory = (earningHistory || []).filter(e => e && e.at >= cutoff);
  earningHistory.push({ at: now(), micro, mode: m });
  put({ earningHistory, earnedTotalMicro, foxiEarnedTotalMicro, turboEarnedTotalMicro }).catch(() => {});
}

function getEarnedTodayMicro(mode = 'prs') {
  const m = mode === 'foxi' ? 'foxi' : (mode === 'turbo' ? 'turbo' : 'prs');
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const start = d.getTime();
  return (earningHistory || []).filter(e => e && e.at >= start && (e.mode || 'prs') === m).reduce((s, e) => s + (e.micro || 0), 0);
}

// ─── Kuota & Setting per Bucket ───────────────────────────────────────────────
function bucketConfig() {
  return {
    follow: { enabled: followEnabled, hourMax: userMaxPerHour, dayMax: userMaxPerDay },
    like: { enabled: likeEnabled, hourMax: likeMaxPerHour, dayMax: likeMaxPerDay },
    comment: { enabled: commentEnabled, hourMax: commentMaxPerHour, dayMax: commentMaxPerDay },
    view: { enabled: viewEnabled, hourMax: viewMaxPerHour, dayMax: viewMaxPerDay },
    other: { enabled: otherEnabled, hourMax: otherMaxPerHour, dayMax: otherMaxPerDay },
  };
}

// Normalisasi nama jaringan agar kunci pacing lintas mode konsisten (X/twitter, fb, ig, yt, dll.).
function canonicalNetKey(net) {
  const n = String(net || '').toLowerCase().trim();
  if (n === 'x' || n === 'twitter') return 'twitter';
  if (n === 'fb') return 'facebook';
  if (n === 'ig') return 'instagram';
  if (n === 'yt' || n === 'youtu.be') return 'youtube';
  if (n === 'tt') return 'tiktok';
  if (n === 'tg') return 'telegram';
  return n;
}
function netPacingUntilFor(net) {
  const raw = String(net || '').toLowerCase().trim();
  const canon = canonicalNetKey(raw);
  return Math.max(Number(netPaceUntil[canon] || 0), Number(netPaceUntil[raw] || 0), 0);
}

function platformKeyForTask(net) {
  const n = canonicalNetKey(net);
  if (n === 'twitter') return 'twitter';
  if (n === 'site') return 'other';
  return NETWORK_KEYS.includes(n) ? n : 'other';
}

function platformKeyForHistory(p) {
  const n = canonicalNetKey(p);
  if (n === 'twitter') return 'twitter';
  if (n === 'site') return 'other';
  return NETWORK_KEYS.includes(n) ? n : 'other';
}

function countPlatformBucket(platformKey, type, windowMs) {
  const cutoff = now() - windowMs;
  let c = 0;
  for (const e of actionHistory || []) {
    if (!e || e.type !== type || e.t < cutoff) continue;
    if (platformKeyForHistory(e.platform) === platformKey) c++;
  }
  return c;
}

function getPlatformLimit(platformKey, bucket) {
  const lim = platformLimits && platformLimits[platformKey] && platformLimits[platformKey][bucket];
  return lim || defaultLimitFor(platformKey, bucket);
}

function keyEnabledForLimits(key) {
  if (key === 'other') {
    return networksEnabled.other !== false || OTHER_SWITCH_KEYS.some(p => networksEnabled[p] !== false);
  }
  return networksEnabled[key] !== false;
}

function activeLimitKeys() {
  const counts = STATE.networkCounts || {};
  const hasInfo = Object.keys(counts).length > 0;
  if (!hasInfo) return LIMIT_KEYS.filter(k => keyEnabledForLimits(k));
  const linkedKeys = new Set();
  for (const [net, info] of Object.entries(counts)) {
    if (info && info.linked && isNetworkEnabled(net)) linkedKeys.add(platformKeyForTask(net));
  }
  return LIMIT_KEYS.filter(k => keyEnabledForLimits(k) && linkedKeys.has(k));
}

function slotAllowed(platformKey, bucket) {
  const cfg = bucketConfig()[bucket];
  if (!cfg || !cfg.enabled) return false;
  if (!keyEnabledForLimits(platformKey)) return false;
  // Kuota gabungan lintas mode: akun sosial yang sama tidak boleh melebihi batas aman bersama.
  const lim = sharedPlatformLimit(platformKey, bucket);
  return countPlatformBucket(platformKey, bucket, HOUR_MS) < lim.hour &&
         countPlatformBucket(platformKey, bucket, DAY_MS) < lim.day;
}

function hasAnySlotForBucket(bucket) {
  return activeLimitKeys().some(k => slotAllowed(k, bucket));
}

function pacingKey(platformKey, bucket) {
  return `${platformKey}:${bucket}`;
}

function isPacingReady(platformKey, bucket) {
  const at = nextReadyByPlatform[pacingKey(platformKey, bucket)] || 0;
  return now() >= at;
}

// ─── Helper profil-aware untuk mode non-PR.Social (runtime global = PR.Social) ──
function profileBucketConfig(profile) {
  const p = profile || {};
  return {
    follow: { enabled: p.followEnabled !== false, hourMax: p.maxPerHour ?? 12, dayMax: p.maxPerDay ?? 100 },
    like: { enabled: p.likeEnabled !== false, hourMax: p.likeMaxPerHour ?? 12, dayMax: p.likeMaxPerDay ?? 100 },
    comment: { enabled: p.commentEnabled !== false, hourMax: p.commentMaxPerHour ?? 6, dayMax: p.commentMaxPerDay ?? 50 },
    view: { enabled: p.viewEnabled !== false, hourMax: p.viewMaxPerHour ?? 30, dayMax: p.viewMaxPerDay ?? 150 },
    other: { enabled: p.otherEnabled !== false, hourMax: p.otherMaxPerHour ?? 15, dayMax: p.otherMaxPerDay ?? 80 },
  };
}
function profileBucketEnabled(profile, bucket) {
  const cfg = profileBucketConfig(profile)[bucket];
  return !!(cfg && cfg.enabled);
}
function profileNetworkEnabled(profile, net) {
  const nets = (profile && profile.networks) || {};
  const n = String(net || '').toLowerCase();
  if (!n) return true;
  if (SWITCH_PLATFORM_KEYS.includes(n)) return nets[n] !== false;
  const key = networkSettingKey(n);
  if (nets[key] !== undefined) return nets[key] !== false;
  if (key === 'other' && nets.other === false) return false;
  return true;
}
function profilePlatformLimit(profile, platformKey, bucket) {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  const lim = profile && profile.platformLimits && profile.platformLimits[key] && profile.platformLimits[key][bucket];
  if (lim) return { hour: Math.max(1, Number(lim.hour) || 1), day: Math.max(1, Number(lim.day) || 1) };
  return defaultLimitFor(key, bucket);
}
function sharedPlatformLimit(platformKey, bucket, extraProfile = null) {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  let hour = Infinity, day = Infinity;
  const add = (lim) => {
    if (!lim) return;
    const h = Number(lim.hour), d = Number(lim.day);
    if (Number.isFinite(h) && h > 0) hour = Math.min(hour, h);
    if (Number.isFinite(d) && d > 0) day = Math.min(day, d);
  };
  if (prsEnabled) add(getPlatformLimit(key, bucket));
  if (foxiEnabled && modeProfiles && modeProfiles.foxi) add(profilePlatformLimit(modeProfiles.foxi, key, bucket));
  if (turboEnabled && modeProfiles && modeProfiles.turbo) add(profilePlatformLimit(modeProfiles.turbo, key, bucket));
  if (extraProfile) add(profilePlatformLimit(extraProfile, key, bucket));
  // Mode cepat (opsional): pagu efektif like/view dinaikkan ke target aman; follow & komentar tidak disentuh.
  if (fastModeEnabled && (bucket === 'like' || bucket === 'view') && Number.isFinite(hour) && Number.isFinite(day)) {
    const fast = FAST_MODE_LIMITS[key] && FAST_MODE_LIMITS[key][bucket];
    if (fast) { hour = Math.max(hour, fast[0]); day = Math.max(day, fast[1]); }
  }
  // Batas aman platform yang sudah dipakai sebelumnya (PLATFORM_LIMIT_CAPS) tetap menjadi plafon.
  const cap = PLATFORM_LIMIT_CAPS[key] && PLATFORM_LIMIT_CAPS[key][bucket];
  if (cap) { hour = Math.min(hour, cap[0]); day = Math.min(day, cap[1]); }
  const fallback = getPlatformLimit(key, bucket) || { hour: 12, day: 100 };
  if (!Number.isFinite(hour) || hour <= 0) hour = Number(fallback.hour) || 12;
  if (!Number.isFinite(day) || day <= 0) day = Number(fallback.day) || 100;
  return { hour: Math.max(1, Math.round(hour)), day: Math.max(1, Math.round(day)) };
}

function profileSlotAllowed(profile, platformKey, bucket) {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  if (!profileBucketEnabled(profile, bucket)) return false;
  // Pagu efektif = terkecil dari pagu profil mode ini, pagu mode aktif lain, & batas aman gabungan.
  const lim = sharedPlatformLimit(key, bucket, profile);
  return countPlatformBucket(key, bucket, HOUR_MS) < lim.hour &&
         countPlatformBucket(key, bucket, DAY_MS) < lim.day;
}

// Jeda antar aksi disebar merata sesuai kuota per jam platform (bukan burst di awal jam).
// Ditambah jitter lebar + sesekali micro-break + perlambatan 24 jam pasca pembatasan.
function platformPacingGap(platformKey, bucket, profile = null) {
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  // Pacing memakai kuota gabungan lintas mode agar aksi pada akun sosial yang sama tetap tersebar merata.
  const lim = sharedPlatformLimit(key, bucket, profile);
  const hourly = Math.max(1, Number(lim.hour) || 1);
  const avg = HOUR_MS / hourly;
  let gap = avg * (0.78 + Math.random() * 0.74);           // 0.78x–1.52x rata-rata
  if (Math.random() < 0.08) gap *= 1.55 + Math.random() * 0.85; // 8% sesekali ambil jeda lebih panjang
  if ((platformSlowdownUntil[key] || 0) > now() || (platformSlowdownUntil[platformKey] || 0) > now()) gap *= 1.35; // pasca-pembatasan: lebih pelan 24 jam
  // Multi-mode pada akun yang sama: perlambat sedikit karena ada 2–3 sumber antrean.
  const activeModes = (typeof enabledModeKeys === 'function' ? enabledModeKeys().length : 1);
  if (activeModes >= 2) gap *= (1 + 0.1 * (activeModes - 1));
  return Math.max(45000, Math.round(gap));                 // minimal 45 detik per platformKey+bucket
}

function pruneNetPacing() {
  const ts = now();
  for (const [k, v] of Object.entries(netPaceUntil)) {
    if (!v || v <= ts) delete netPaceUntil[k];
  }
}

function minNetPaceWaitMs() {
  let min = Infinity;
  const ts = now();
  for (const v of Object.values(netPaceUntil)) {
    const at = Number(v) || 0;
    if (at > ts) min = Math.min(min, at - ts);
  }
  return Number.isFinite(min) ? min : 0;
}

// Jeda minimum antar aksi lintas jenis task pada SATU jaringan (mis. setelah follow belum langsung like).
function netPacingGapMs(net, bucket) {
  const baseMap = {
    follow: [80, 200], subscribe: [80, 200], join: [80, 200],
    like: [50, 140], react: [50, 140], vote: [55, 150],
    comment: [105, 250],
    view: [25, 75], play: [25, 75], visit: [25, 75],
    other: [70, 190],
  };
  const range = baseMap[bucket] || baseMap.other;
  let sec = range[0] + Math.random() * (range[1] - range[0]);
  const n = String(net || '').toLowerCase();
  if (['twitter', 'x', 'instagram', 'tiktok', 'facebook', 'threads'].includes(n)) sec *= 1.18;
  // Multi-mode pada akun yang sama: jeda antar aksi lintas jenis di jaringan yang sama diperpanjang.
  const activeModes = (typeof enabledModeKeys === 'function' ? enabledModeKeys().length : 1);
  if (activeModes >= 2) sec *= (1 + 0.12 * (activeModes - 1));
  if ((platformSlowdownUntil[n] || 0) > now()) sec *= 1.55; // pasca-pembatasan: lebih pelan 24 jam
  if (Math.random() < 0.07) sec *= 1.7 + Math.random() * 0.8; // sesekali jeda ekstra
  return Math.round(Math.max(25000, Math.min(22 * 60 * 1000, sec * 1000)));
}

function markNetworkPacing(net, bucket) {
  const n = canonicalNetKey(net);
  if (!n) return;
  netPaceUntil[n] = Math.max(netPaceUntil[n] || 0, now() + netPacingGapMs(n, bucket));
  put({ netPaceUntil }).catch(() => {});
  put({ humanBreak }).catch(() => {});
}

function markPlatformBucketPacing(platformKey, bucket, profile = null) {
  if (!bucket) return;
  const key = LIMIT_KEYS.includes(platformKey) ? platformKey : 'other';
  nextReadyByPlatform[pacingKey(key, bucket)] = now() + platformPacingGap(key, bucket, profile);
  put({ nextReadyByPlatform }).catch(() => {});
}

// ─── Jeda Istirahat Manusiawi Berkala ────────────────────────────────────────
function initHumanBreak(force = false) {
  if (force || !humanBreak.nextAt || !humanBreak.nextAfter) {
    humanBreak.actions = 0;
    humanBreak.nextAfter = 8 + Math.floor(Math.random() * 8); // 8–15 aksi
    humanBreak.nextAt = now() + Math.round((32 + Math.random() * 28) * 60 * 1000); // 32–60 menit
  }
}

async function maybeHumanBreak(id) {
  if (!alive(id)) return;
  initHumanBreak(false);
  const idleTooLong = humanBreak.actions === 0 && now() >= humanBreak.nextAt;
  if (idleTooLong) {
    humanBreak.nextAt = now() + Math.round((32 + Math.random() * 28) * 60 * 1000);
    return;
  }
  const hitActions = humanBreak.actions >= humanBreak.nextAfter;
  const hitTime = humanBreak.actions > 0 && now() >= humanBreak.nextAt;
  if (!hitActions && !hitTime) return;
  const doneActions = humanBreak.actions;
  const roll = Math.random();
  const mins = fastModeEnabled
    ? (roll < 0.75 ? (2 + Math.random() * 2) : (4 + Math.random() * 3))   // mode cepat: 2-4 mnt atau 4-7 mnt
    : (roll < 0.75 ? (4 + Math.random() * 5) : (9 + Math.random() * 7));  // standar: 4-9 mnt atau 9-16 mnt
  const ms = Math.round(mins * 60 * 1000);
  humanBreak.actions = 0;
  humanBreak.nextAfter = 8 + Math.floor(Math.random() * 8);
  humanBreak.nextAt = now() + ms + Math.round((32 + Math.random() * 28) * 60 * 1000);
  put({ humanBreak }).catch(() => {});
  log(`Istirahat sejenak ${Math.round(mins)} menit setelah ${doneActions} aksi (jeda manusiawi${fastModeEnabled ? ' · mode cepat' : ''}).`, 'info');
  await sleepAlive(ms, id, `Istirahat sejenak ${Math.round(mins)} menit`);
}

function hasAnyReadySlotForBucket(bucket) {
  return activeLimitKeys().some(k => slotAllowed(k, bucket) && isPacingReady(k, bucket));
}

function minPacingWaitMs() {
  let min = Infinity;
  const nowTs = now();
  for (const key of activeLimitKeys()) {
    for (const b of BUCKETS) {
      if (!slotAllowed(key, b)) continue;
      const at = nextReadyByPlatform[pacingKey(key, b)] || 0;
      if (at > nowTs) min = Math.min(min, at - nowTs);
      else return 0;
    }
  }
  return Number.isFinite(min) ? min : 0;
}

function hasAnyAvailableSlot(onlyBucket = null) {
  for (const key of activeLimitKeys()) {
    for (const b of BUCKETS) {
      if (onlyBucket && b !== onlyBucket) continue;
      if (slotAllowed(key, b)) return true;
    }
  }
  return false;
}

function earliestSlotAvailableAt(platformKey, bucket) {
  const lim = sharedPlatformLimit(platformKey, bucket);
  const nowTs = now();
  const list = (actionHistory || []).filter(e => e && e.type === bucket && platformKeyForHistory(e.platform) === platformKey);
  const hourTs = list.filter(e => e.t > nowTs - HOUR_MS).map(e => e.t).sort((a, b) => a - b);
  const dayTs = list.filter(e => e.t > nowTs - DAY_MS).map(e => e.t).sort((a, b) => a - b);
  let t = nowTs;
  if (hourTs.length >= lim.hour) {
    const idx = Math.max(0, hourTs.length - lim.hour);
    t = Math.max(t, hourTs[idx] + HOUR_MS + 1500);
  }
  if (dayTs.length >= lim.day) {
    const idx = Math.max(0, dayTs.length - lim.day);
    t = Math.max(t, dayTs[idx] + DAY_MS + 1500);
  }
  return t;
}

function computeQuotaPause() {
  const enabledBuckets = BUCKETS.filter(b => bucketConfig()[b].enabled);
  if (enabledBuckets.length === 0) return null;
  const keys = activeLimitKeys();
  if (keys.length === 0) return null;
  const times = [];
  for (const key of keys) {
    for (const b of enabledBuckets) {
      const lim = sharedPlatformLimit(key, b);
      const dayBlocked = countPlatformBucket(key, b, DAY_MS) >= lim.day;
      times.push({ key, b, dayBlocked, at: earliestSlotAvailableAt(key, b) });
    }
  }
  if (times.length === 0) return null;
  times.sort((a, b) => a.at - b.at);
  const allDay = times.every(t => t.dayBlocked);
  return { until: Math.max(times[0].at, now() + 1000), type: allDay ? 'daily' : 'hourly' };
}

// ─── Util ─────────────────────────────────────────────────────────────────────
const randDelay = (min = DELAY_MIN, max = DELAY_MAX) =>
  Math.floor(min + Math.random() * (max - min));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function sleepAlive(ms, id, reason = '') {
  const end = now() + ms;
  if (reason && ms >= 3000) {
    STATE.waitUntilTs = end;
    STATE.waitReason = reason;
    broadcastState();
  }
  try {
    while (now() < end && alive(id)) await sleep(Math.min(1000, end - now()));
  } finally {
    if (STATE.waitUntilTs === end) {
      STATE.waitUntilTs = 0;
      STATE.waitReason = '';
      broadcastState();
    }
  }
}

async function callWithTimeout(fn, ms, fallback = null) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(fn),
      new Promise(resolve => { timer = setTimeout(() => resolve(fallback), ms); }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resetBackoff() { idleBackoffStep = 0; }
function nextBackoffMs() {
  const steps = [5000, 15000, 45000, 120000, 300000];
  const base = steps[Math.min(idleBackoffStep, steps.length - 1)];
  if (idleBackoffStep < steps.length - 1) idleBackoffStep++;
  return Math.round(base + base * (0.1 + Math.random() * 0.1));
}

function sanitizedState() {
  // expired cooldowns dibersihkan
  for (const [net, until] of Object.entries(platformCooldownUntil)) {
    if (!until || until <= now()) {
      delete platformCooldownUntil[net];
      delete platformCooldownReason[net];
    }
  }
  if (STATE.igFollowLimitUntil && STATE.igFollowLimitUntil <= now()) {
    STATE.igFollowLimitUntil = 0;
    STATE.followCooldownReason = null;
  }

  const cfg = bucketConfig();
  const linkedKeySet = new Set();
  for (const [net, info] of Object.entries(STATE.networkCounts || {})) {
    if (info && info.linked && isNetworkEnabled(net)) linkedKeySet.add(platformKeyForTask(net));
  }
  let aggKeys = LIMIT_KEYS.filter(k => keyEnabledForLimits(k) && linkedKeySet.has(k));
  if (aggKeys.length === 0) aggKeys = LIMIT_KEYS.filter(k => keyEnabledForLimits(k));
  const quota = {};
  for (const b of BUCKETS) {
    let hMax = 0, dMax = 0;
    const readyTimes = [];
    for (const key of aggKeys) {
      const lim = sharedPlatformLimit(key, b);
      hMax += lim.hour;
      dMax += lim.day;
      if (slotAllowed(key, b)) readyTimes.push(nextReadyByPlatform[pacingKey(key, b)] || 0);
    }
    const nextReadyAt = readyTimes.length ? Math.min(...readyTimes) : 0;
    quota[b] = {
      enabled: cfg[b].enabled,
      hour: countBucket(b, HOUR_MS),
      hourMax: cfg[b].enabled ? hMax : 0,
      day: countBucket(b, DAY_MS),
      dayMax: cfg[b].enabled ? dMax : 0,
      nextReadyAt,
    };
  }
  const platformQuota = {};
  for (const key of LIMIT_KEYS) {
    platformQuota[key] = {};
    for (const b of BUCKETS) {
      const lim = getPlatformLimit(key, b);
      platformQuota[key][b] = {
        hour: countPlatformBucket(key, b, HOUR_MS), hourMax: lim.hour,
        day: countPlatformBucket(key, b, DAY_MS), dayMax: lim.day,
      };
    }
  }

  const platforms = {};
  for (const net of ['instagram', 'telegram', 'tiktok', 'youtube']) {
    const info = STATE.networkCounts[net] || { linked: false, count: 0 };
    const st = STATE.platformStatus[net] || {};
    const blocked = (platformCooldownUntil[net] || 0) > now();
    let status = st.status || (info.linked ? 'ready' : 'unlinked');
    if (!info.linked) status = 'unlinked';
    else if (blocked && (platformCooldownReason[net] === 'needs_login')) status = 'needs_login';
    else if (blocked && (platformCooldownReason[net] === 'rate_limit')) status = 'rate_limited';
    else if (blocked) status = 'blocked';
    else if (st.status === 'needs_login' && !blocked) status = 'needs_login';
    platforms[net] = {
      linked: !!info.linked,
      count: info.count || 0,
      enabled: isNetworkEnabled(net),
      status,
      detail: st.detail || '',
      account: (STATE.accountNames && STATE.accountNames[net]) || '',
      cooldownUntil: platformCooldownUntil[net] || 0,
    };
  }

  ensureFoxiStats();
  ensureTurboStats();
  const foxiStats = STATE.foxiStats;
  const turboStats = STATE.turboStats;
  const pendingMicro = (STATE.pendingReview || []).reduce((s, p) => s + Math.round((Number(p.reward) || 0) * 10000), 0);
  const version = (typeof chrome !== 'undefined' && chrome.runtime?.getManifest?.().version) || '2.29.1';
  const followTotalHour = quota.follow.hour;
  const followTotalDay = quota.follow.day;
  const todayKey = getLocalDateKey();

  // ── PR.Social (hanya data PR.Social) ──────────────────────────────────────
  const localTodayUsd = Number((getEarnedTodayMicro('prs') / 10000).toFixed(4));
  const localTotalUsd = Number(((earnedTotalMicro || 0) / 10000).toFixed(4));
  const serverTodayUsd = (STATE.prTodayUsd != null && Number.isFinite(STATE.prTodayUsd)
    && (!STATE.prTodayDate || STATE.prTodayDate === todayKey)) ? STATE.prTodayUsd : null;
  const serverTotalUsd = (STATE.prTotalUsd != null && Number.isFinite(STATE.prTotalUsd)) ? STATE.prTotalUsd : null;
  const earnedTodayUsd = serverTodayUsd != null ? serverTodayUsd : localTodayUsd;
  const earnedTotalUsd = serverTotalUsd != null ? serverTotalUsd : localTotalUsd;
  const localPendingCount = (STATE.pendingReview || []).length;
  const serverPendingCount = STATE.prCounts && Number.isFinite(Number(STATE.prCounts.pendingReview))
    ? Number(STATE.prCounts.pendingReview) : null;
  const pendingCount = serverPendingCount != null ? serverPendingCount : localPendingCount;

  // ── FoxiGrow (hanya data FoxiGrow: wallet API / statistik mode foxi) ───────
  const foxiWalletReady = !!(foxiWallet && foxiWallet.ok);
  const foxiWalletFreshToday = foxiWalletReady && foxiWallet.earnedTodayDate === todayKey;
  const foxiTodayLocalUsd = Number((getEarnedTodayMicro('foxi') / 10000).toFixed(4));
  const foxiTotalLocalUsd = Number(((foxiEarnedTotalMicro || 0) / 10000).toFixed(4));
  const foxiTodayUsd = foxiWalletFreshToday ? Number(foxiWallet.earnedTodayUsd || 0) : foxiTodayLocalUsd;
  const foxiTotalUsd = foxiWalletReady && Number.isFinite(Number(foxiWallet.totalEarnedUsd)) ? Number(foxiWallet.totalEarnedUsd) : foxiTotalLocalUsd;
  const redditWarm = foxiReddit && foxiReddit.ok ? foxiRedditWarmup(foxiReddit) : null;

  const turboWalletReady = !!(turboWallet && turboWallet.ok);
  const turboTodayLocalEur = Number((getEarnedTodayMicro('turbo') / 10000).toFixed(4));
  const turboTotalLocalEur = Number(((turboEarnedTotalMicro || 0) / 10000).toFixed(4));
  const turboTodayEur = turboWalletReady && Number.isFinite(Number(turboWallet.earnedTodayEur)) ? Number(turboWallet.earnedTodayEur) : turboTodayLocalEur;
  const turboTotalEur = turboWalletReady && Number.isFinite(Number(turboWallet.earnedTotalEur)) ? Number(turboWallet.earnedTotalEur) : turboTotalLocalEur;

  const currentTaskSnap = STATE.currentTask ? {
    platform: STATE.currentTask.platform,
    action: STATE.currentTask.action,
    label: STATE.currentTask.label,
    reward: STATE.currentTask.reward,
    bucket: STATE.currentTask.bucket,
    stage: STATE.currentTask.stage,
    startedAt: STATE.currentTask.startedAt,
  } : null;
  const activeTaskMode = STATE.currentTaskMode || '';
  const prsCurrentTaskSnap = activeTaskMode === 'prs' ? currentTaskSnap : null;
  const foxiCurrentTaskSnap = activeTaskMode === 'foxi' ? currentTaskSnap : null;
  const turboCurrentTaskSnap = activeTaskMode === 'turbo' ? currentTaskSnap : null;

  // Log dipisah per mode: foxiLog prefix [FoxiGrow], turboLog prefix [TurboAbonnes].
  const isFoxiLogEntry = (l) => /\[FoxiGrow\]/i.test(String((l && l.msg) || '')) || /^\s*FoxiGrow\b/i.test(String((l && l.msg) || ''));
  const isTurboLogEntry = (l) => /\[TurboAbonnes\]/i.test(String((l && l.msg) || '')) || /^\s*TurboAbonnes\b/i.test(String((l && l.msg) || ''));
  const allLogsSnap = STATE.logs.slice(0, 80);
  const foxiLogsSnap = allLogsSnap.filter(isFoxiLogEntry);
  const turboLogsSnap = allLogsSnap.filter(isTurboLogEntry);
  const prsLogsSnap = allLogsSnap.filter(l => !isFoxiLogEntry(l) && !isTurboLogEntry(l));

  return {
    running: STATE.running,
    phase: STATE.phase,
    taskCount: STATE.taskCount,
    confirmedCount: STATE.confirmedCount,
    errorCount: STATE.errorCount,
    skippedCount: STATE.skippedCount,
    earnedSession: Number(((STATE.earnedSessionMicro || 0) / 10000).toFixed(4)),
    earnedToday: earnedTodayUsd,
    earnedTodayLocal: localTodayUsd,
    earnedTodaySource: serverTodayUsd != null ? 'pr_social' : 'local',
    earnedTotal: earnedTotalUsd,
    earnedTotalLocal: localTotalUsd,
    balanceUsd: STATE.prBalanceUsd != null ? Number(STATE.prBalanceUsd) : null,
    withdrawnUsd: STATE.prWithdrawnUsd != null ? Number(STATE.prWithdrawnUsd) : null,
    withdrawnCount: Number(STATE.prWithdrawnCount) || 0,
    withdrawPendingUsd: Number(STATE.prWithdrawPendingUsd) || 0,
    withdrawPendingCount: Number(STATE.prWithdrawPendingCount) || 0,
    savedPaymentCount: Number(STATE.prSavedPaymentCount) || 0,
    walletAt: STATE.prWalletAt || 0,
    walletError: STATE.prWalletError || '',
    pendingReviewCount: pendingCount,
    pendingReviewLocalCount: localPendingCount,
    pendingReviewUsd: Number((pendingMicro / 10000).toFixed(4)),
    prTodayUsd: STATE.prTodayUsd,
    prTodayTasks: STATE.prTodayTasks || 0,
    prTodayDate: STATE.prTodayDate || '',
    prTotalUsd: serverTotalUsd,
    prCounts: STATE.prCounts || null,
    prSyncAt: STATE.prSyncAt || 0,
    lastError: STATE.lastError,
    lastAction: STATE.lastAction,
    logs: allLogsSnap,
    logsPrs: prsLogsSnap.slice(0, 40),
    logsFoxi: foxiLogsSnap.slice(0, 40),
    logsTurbo: turboLogsSnap.slice(0, 40),
    startedAt: STATE.startedAt,
    pauseType: STATE.pauseType,
    pauseUntil: STATE.pauseUntil,
    waitUntilTs: STATE.waitUntilTs || 0,
    waitReason: STATE.waitReason || '',
    igFollowLimitUntil: Math.max(0, STATE.igFollowLimitUntil || 0),
    followCooldownUntil: Math.max(0, STATE.igFollowLimitUntil || 0),
    followCooldownReason: STATE.followCooldownReason || null,
    isFollowLimited: !hasAnyAvailableSlot('follow') || (platformCooldownUntil.instagram || 0) > now(),
    recheck: STATE.recheck || { active: false, done: 0, total: 0, currentUser: '', summary: '' },
    followsThisHour: followTotalHour,
    followsToday: followTotalDay,
    maxPerHour: userMaxPerHour,
    maxPerDay: userMaxPerDay,
    followEnabled, likeEnabled, commentEnabled, viewEnabled, otherEnabled,
    likeMaxPerHour, likeMaxPerDay, commentMaxPerHour, commentMaxPerDay,
    viewMaxPerHour, viewMaxPerDay, otherMaxPerHour, otherMaxPerDay,
    quota,
    platformQuota,
    platforms,
    currentTask: prsCurrentTaskSnap,
    activeTaskMode,
    absMax: ABS_MAX_PER_HOUR,
    absMinDay: ABS_MIN_PER_DAY,
    absMaxDay: ABS_MAX_PER_DAY,
    minRewardEnabled,
    minRewardValue,
    fastModeEnabled,
    highValue: STATE.highValue || { prs: null, foxi: null, turbo: null },
    prsEnabled,
    foxiEnabled,
    turboEnabled,
    activeModes: enabledModeKeys(),
    activeMode: 'prs',
    foxi: {
      enabled: foxiEnabled,
      running: !!STATE.running && foxiEnabled,
      taskCount: foxiStats.taskCount || 0,
      confirmedCount: foxiStats.confirmedCount || 0,
      errorCount: foxiStats.errorCount || 0,
      skippedCount: foxiStats.skippedCount || 0,
      earnedSession: Number(((foxiStats.earnedSessionMicro || 0) / 10000).toFixed(4)),
      earnedToday: foxiTodayUsd,
      earnedTodayLocal: foxiTodayLocalUsd,
      earnedTodaySource: foxiWalletFreshToday ? 'foxigrow' : 'local',
      earnedTotal: foxiTotalUsd,
      earnedTotalLocal: foxiTotalLocalUsd,
      earnedTotalFg: foxiWalletReady ? Number(foxiWallet.totalEarnedFg || 0) : null,
      withdrawnUsd: foxiWalletReady ? Number(foxiWallet.withdrawnUsd || 0) : null,
      withdrawnCount: foxiWalletReady ? Number(foxiWallet.withdrawnCount || 0) : 0,
      withdrawPendingUsd: foxiWalletReady ? Number(foxiWallet.withdrawPendingUsd || 0) : 0,
      withdrawPendingCount: foxiWalletReady ? Number(foxiWallet.withdrawPendingCount || 0) : 0,
      balanceUsd: foxiWalletReady ? Number(foxiWallet.usdt || 0) : null,
      points: foxiWalletReady ? Number(foxiWallet.points || 0) : null,
      frozenUsd: Number((foxiWallet && foxiWallet.frozenUsdt) || 0),
      frozenReason: (foxiWallet && foxiWallet.frozenReason) || '',
      minWithdraw: foxiWallet && foxiWallet.minWithdraw != null ? Number(foxiWallet.minWithdraw) : null,
      feeRate: foxiWallet && foxiWallet.feeRate != null ? Number(foxiWallet.feeRate) : null,
      feeFreeThreshold: foxiWallet && foxiWallet.feeFreeThreshold != null ? Number(foxiWallet.feeFreeThreshold) : null,
      totalCompletedQuests: foxiWalletReady && foxiWallet.totalCompletedQuests != null ? Number(foxiWallet.totalCompletedQuests) : null,
      walletOk: foxiWalletReady,
      walletAt: (foxiWallet && foxiWallet.fetchedAt) || 0,
      walletError: (foxiWallet && foxiWallet.error) || '',
      history: (foxiWallet && Array.isArray(foxiWallet.history) ? foxiWallet.history : []).slice(0, 15),
      currentTask: foxiCurrentTaskSnap,
      lastError: STATE.foxiLastError || '',
      logs: foxiLogsSnap.slice(0, 40),
      sessionPausedUntil: foxiSessionPausedUntil || 0,
      gateUntil: foxiGateUntil || 0,
      checkin: {
        ok: !!foxiCheckin.ok, fetchedAt: foxiCheckin.fetchedAt || 0, todayChecked: !!foxiCheckin.todayChecked,
        streak: Number(foxiCheckin.streak) || 0, totalCheckIns: Number(foxiCheckin.totalCheckIns) || 0,
        todayReward: Number(foxiCheckin.todayReward) || 0, todayQuestCount: Number(foxiCheckin.todayQuestCount) || 0,
        canCheckIn: !!foxiCheckin.canCheckIn, lastCheckIn: foxiCheckin.lastCheckIn || '',
      },
      retryDue: typeof foxiRetryDueCount === 'function' ? foxiRetryDueCount() : 0,
      retryCount: Object.keys(foxiRetryState || {}).length,
      reddit: {
        ok: !!(foxiReddit && foxiReddit.ok),
        bound: !!(foxiReddit && foxiReddit.bound),
        username: (foxiReddit && foxiReddit.username) || '',
        ageDays: (foxiReddit && foxiReddit.ageDays) || 0,
        totalKarma: (foxiReddit && foxiReddit.totalKarma) || 0,
        commentKarma: (foxiReddit && foxiReddit.commentKarma) || 0,
        linkKarma: (foxiReddit && foxiReddit.linkKarma) || 0,
        qualityScore: (foxiReddit && foxiReddit.qualityScore) || 0,
        qualityLevel: (foxiReddit && foxiReddit.qualityLevel) || '',
        engagementLevel: (foxiReddit && foxiReddit.engagementLevel) || '',
        activityLevel: (foxiReddit && foxiReddit.activityLevel) || '',
        status: (foxiReddit && foxiReddit.status) || '',
        banned: !!(foxiReddit && foxiReddit.banned),
        filtered: !!(foxiReddit && foxiReddit.filtered),
        fetchedAt: (foxiReddit && foxiReddit.fetchedAt) || 0,
        error: (foxiReddit && foxiReddit.error) || '',
        stage: redditWarm ? redditWarm.stage : 'unknown',
        stageLabel: redditWarm ? redditWarm.label : '',
        caps: redditWarm && redditWarm.caps ? redditWarm.caps : null,
      },
    },
    turbo: {
      enabled: turboEnabled,
      running: !!STATE.running && turboEnabled,
      taskCount: turboStats.taskCount || 0,
      confirmedCount: turboStats.confirmedCount || 0,
      errorCount: turboStats.errorCount || 0,
      skippedCount: turboStats.skippedCount || 0,
      earnedSession: Number(((turboStats.earnedSessionMicro || 0) / 10000).toFixed(4)),
      earnedToday: turboTodayEur,
      earnedTodayLocal: turboTodayLocalEur,
      earnedTodaySource: turboWalletReady && Number.isFinite(Number(turboWallet.earnedTodayEur)) ? 'turboabonnes' : 'local',
      earnedTodayTasks: turboWalletReady ? Number(turboWallet.earnedTodayTasks || 0) : 0,
      earnedTotal: turboTotalEur,
      earnedTotalLocal: turboTotalLocalEur,
      withdrawnEur: turboWalletReady ? Number(turboWallet.withdrawnEur || 0) : null,
      withdrawnCount: turboWalletReady ? Number(turboWallet.withdrawnCount || 0) : 0,
      withdrawPendingEur: turboWalletReady ? Number(turboWallet.withdrawPendingEur || 0) : 0,
      withdrawPendingCount: turboWalletReady ? Number(turboWallet.withdrawPendingCount || 0) : 0,
      balanceEur: turboWallet.ok ? Number(turboWallet.balanceEur || 0) : null,
      inReviewEur: Number(turboSummary.inReviewEur) || 0,
      walletOk: !!turboWallet.ok,
      walletAt: turboWallet.fetchedAt || 0,
      walletError: turboWallet.error || '',
      loginNeeded: !!turboWallet.loginNeeded,
      withdrawalsLocked: !!turboWallet.withdrawalsLocked,
      tasksToGo: turboWallet.tasksToGo != null ? Number(turboWallet.tasksToGo) : null,
      approvedTasks: turboWallet.approvedTasks != null ? Number(turboWallet.approvedTasks) : null,
      payoutAddressSet: !!turboWallet.payoutAddressSet,
      payoutAddressText: turboWallet.payoutAddressText || '',
      withdrawButtonAvailable: !!turboWallet.withdrawButtonAvailable,
      history: Array.isArray(turboWallet.history) ? turboWallet.history.slice(0, 15) : [],
      sheet: turboWallet.sheet || null,
      notice: turboSummary.notice || turboWallet.notice || '',
      dailyCount: Number(turboSummary.dailyCount) || 0,
      dailyLimit: Number(turboSummary.dailyLimit) || 200,
      openTasks: Number(turboSummary.openTasks) || 0,
      likesGate: !!turboLikesGateClosed || !!turboSummary.likesGate,
      cooldowns: { ...turboActionCooldowns },
      activeTaskId: turboActiveTaskId || null,
      currentTask: turboCurrentTaskSnap,
      lastError: STATE.turboLastError || '',
      logs: turboLogsSnap.slice(0, 40),
      sessionPausedUntil: turboSessionPausedUntil || 0,
      retryCount: Object.keys(turboRetryState || {}).length,
      retryDue: Object.values(turboRetryState || {}).filter(st => st && (Number(st.attempts) || 0) < RETRY_MAX_ATTEMPTS && (Number(st.nextAt) || 0) <= now()).length,
    },
    prsSessionPausedUntil: prsSessionPausedUntil || 0,
    autoWithdraw: {
      prs: {
        enabled: autoWithdrawEnabled !== false,
        min: Number(autoWithdrawMin) || 0.5,
        lastMessage: (autoWithdrawState && autoWithdrawState.lastMessage) || '',
        status: (autoWithdrawState && autoWithdrawState.status) || 'idle',
      },
      foxi: {
        enabled: !(modeProfiles && modeProfiles.foxi) || modeProfiles.foxi.autoWithdrawEnabled !== false,
        min: modeProfiles && modeProfiles.foxi && modeProfiles.foxi.autoWithdrawMin != null ? Number(modeProfiles.foxi.autoWithdrawMin) : FOXI_MIN_WITHDRAW_USD,
        addressSet: !!(modeProfiles && modeProfiles.foxi && modeProfiles.foxi.autoWithdrawAddress),
        address: (modeProfiles && modeProfiles.foxi && modeProfiles.foxi.autoWithdrawAddress) || '',
        lastMessage: (foxiWithdrawState && foxiWithdrawState.lastMessage) || '',
      },
      turbo: {
        enabled: !(modeProfiles && modeProfiles.turbo) || modeProfiles.turbo.autoWithdrawEnabled !== false,
        min: modeProfiles && modeProfiles.turbo && modeProfiles.turbo.autoWithdrawMin != null ? Number(modeProfiles.turbo.autoWithdrawMin) : TURBO_MIN_WITHDRAW_EUR,
        emailCodeSet: !!(modeProfiles && modeProfiles.turbo && modeProfiles.turbo.autoWithdrawEmailCode),
        waitingCode: !!(turboWithdrawState && turboWithdrawState.waitingCode),
        lastMessage: (turboWithdrawState && turboWithdrawState.lastMessage) || '',
      },
    },
    license: licenseStatus,
    update: buildUpdateView(),
  };
}

// ─── Fungsi Update Repo Privat ───────────────────────────────────────────────
function updateRepoPath(cfg) {
  return `${cfg.owner}/${cfg.repo}`;
}

function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function decodeBase64Utf8(b64) {
  const clean = String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function loadUpdateConfig() {
  if (updateConfig.loaded) return updateConfig;
  updateConfig.loaded = true;
  try {
    const res = await fetch(chrome.runtime.getURL('update-config.json'), { cache: 'no-store' });
    if (res.ok) {
      const raw = await res.json();
      if (raw && typeof raw === 'object') {
        updateConfig = {
          ...updateConfig,
          owner: String(raw.owner || updateConfig.owner),
          repo: String(raw.repo || updateConfig.repo),
          branch: String(raw.branch || updateConfig.branch),
          metaPath: String(raw.metaPath || raw.path || updateConfig.metaPath),
          token: String(raw.token || ''),
        };
      }
    }
  } catch {}
  return updateConfig;
}

function buildUpdateView() {
  const currentVersion = chrome.runtime?.getManifest?.().version || '2.44.6';
  if (cachedUpdateInfo) {
    return {
      ...cachedUpdateInfo,
      currentVersion,
      dismissedVersion: updateDismissedVersion || cachedUpdateInfo.dismissedVersion || '',
    };
  }
  const cfg = updateConfig || UPDATE_DEFAULT_REPO;
  const hasRepo = !!(cfg.owner && cfg.repo);
  return {
    currentVersion,
    latestVersion: currentVersion,
    hasUpdate: false,
    changelog: [],
    downloadUrl: '',
    pageUrl: hasRepo ? `https://github.com/${cfg.owner}/${cfg.repo}` : '',
    releasedAt: '',
    lastCheckedAt: 0,
    lastError: '',
    dismissedVersion: updateDismissedVersion || '',
    repo: hasRepo ? updateRepoPath(cfg) : '',
    branch: cfg.branch || 'main',
  };
}

function makeUpdateError(message) {
  const currentVersion = chrome.runtime?.getManifest?.().version || '2.44.6';
  const cfg = updateConfig || UPDATE_DEFAULT_REPO;
  const hasRepo = !!(cfg.owner && cfg.repo);
  return {
    currentVersion,
    latestVersion: '',
    hasUpdate: false,
    changelog: [],
    downloadUrl: '',
    pageUrl: hasRepo ? `https://github.com/${cfg.owner}/${cfg.repo}` : '',
    releasedAt: '',
    lastCheckedAt: now(),
    lastError: String(message || 'Gagal memeriksa update'),
    dismissedVersion: updateDismissedVersion || '',
    repo: hasRepo ? updateRepoPath(cfg) : '',
    branch: cfg.branch || 'main',
  };
}

async function fetchUpdateMeta() {
  const cfg = await loadUpdateConfig();
  if (!cfg.owner || !cfg.repo) throw new Error('Repo update belum dikonfigurasi');
  const metaPath = String(cfg.metaPath || 'version.json').replace(/^\/+/, '');
  const encodedPath = metaPath.split('/').map(encodeURIComponent).join('/');
  const ref = encodeURIComponent(cfg.branch || 'main');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}?ref=${ref}`;
  const headers = {
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;

  let res;
  try {
    res = await fetch(url, { headers, cache: 'no-store' });
  } catch (e) {
    throw new Error(`Tidak dapat menghubungi GitHub: ${(e && e.message) || e}`);
  }
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); detail = j && j.message ? j.message : ''; } catch {}
    if (res.status === 401) throw new Error('Token repo update tidak valid/kedaluwarsa (HTTP 401)');
    if (res.status === 403) throw new Error(`Akses repo ditolak (HTTP 403${detail ? ': ' + detail : ''})`);
    if (res.status === 404) {
      throw new Error(cfg.token
        ? 'version.json/repo tidak ditemukan atau token tidak punya akses (HTTP 404)'
        : 'Repo privat butuh token di update-config.json (HTTP 404)');
    }
    throw new Error(`GitHub HTTP ${res.status}${detail ? ': ' + detail : ''}`);
  }

  let payload;
  try { payload = await res.json(); } catch { throw new Error('Respons GitHub tidak valid'); }
  if (!payload || typeof payload.content !== 'string') throw new Error('version.json tidak ditemukan di repo');
  const text = decodeBase64Utf8(payload.content);
  let meta;
  try { meta = JSON.parse(text); } catch { throw new Error('Format version.json tidak valid'); }
  if (!meta || typeof meta !== 'object') throw new Error('Format version.json tidak valid');
  const latestVersion = String(meta.version || meta.latestVersion || '').trim().replace(/^v/i, '');
  if (!latestVersion) throw new Error('version.json tidak memiliki field version');
  return { cfg, meta, latestVersion };
}

async function checkForUpdate({ reason = 'manual', silent = false } = {}) {
  if (updateRequestInFlight) return updateRequestInFlight;
  const task = (async () => {
    const currentVersion = chrome.runtime?.getManifest?.().version || '2.44.6';
    const checkedAt = now();
    try {
      const { cfg, meta, latestVersion } = await fetchUpdateMeta();
      const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
      const changelog = Array.isArray(meta.changelog)
        ? meta.changelog.map(String).slice(0, 8)
        : (typeof meta.changelog === 'string' && meta.changelog ? [meta.changelog] : []);
      const pageUrl = typeof meta.pageUrl === 'string' && /^https?:\/\//i.test(meta.pageUrl)
        ? meta.pageUrl
        : `https://github.com/${cfg.owner}/${cfg.repo}`;
      const downloadUrl = typeof meta.downloadUrl === 'string' && /^https?:\/\//i.test(meta.downloadUrl)
        ? meta.downloadUrl
        : `https://github.com/${cfg.owner}/${cfg.repo}/archive/refs/heads/${encodeURIComponent(cfg.branch || 'main')}.zip`;
      cachedUpdateInfo = {
        currentVersion,
        latestVersion,
        hasUpdate,
        changelog,
        downloadUrl,
        pageUrl,
        releasedAt: String(meta.releasedAt || meta.released_at || ''),
        lastCheckedAt: checkedAt,
        lastError: '',
        dismissedVersion: updateDismissedVersion || '',
        repo: updateRepoPath(cfg),
        branch: cfg.branch || 'main',
      };
      await put({ updateCache: cachedUpdateInfo }).catch(() => {});
      if (!silent) {
        log(hasUpdate
          ? `Update tersedia: v${latestVersion} (terpasang v${currentVersion}).`
          : `Cek update: v${currentVersion} sudah terbaru.`);
      } else if (reason === 'auto') {
        logThrottled(hasUpdate
          ? `Update tersedia: v${latestVersion} (terpasang v${currentVersion}).`
          : `Cek update repo: v${currentVersion} terbaru.`, 6 * 60 * 60 * 1000);
      }
      broadcastState();
      return cachedUpdateInfo;
    } catch (e) {
      const message = String((e && e.message) || e);
      cachedUpdateInfo = makeUpdateError(message);
      cachedUpdateInfo.lastCheckedAt = checkedAt;
      await put({ updateCache: cachedUpdateInfo }).catch(() => {});
      if (!silent) log(`Cek update gagal: ${message}`, 'warn');
      else if (reason === 'auto') logThrottled(`Cek update repo gagal: ${message}`, 60 * 60 * 1000, 'warn');
      broadcastState();
      return cachedUpdateInfo;
    }
  })();
  updateRequestInFlight = task;
  try {
    return await task;
  } finally {
    if (updateRequestInFlight === task) updateRequestInFlight = null;
  }
}

async function getUpdateDownloadInfo() {
  const cfg = await loadUpdateConfig();
  if (!cfg.owner || !cfg.repo) return { ok: false, error: 'Repo update belum dikonfigurasi' };
  const branch = cfg.branch || 'main';
  const latestVersion = (cachedUpdateInfo && cachedUpdateInfo.latestVersion) || chrome.runtime?.getManifest?.().version || 'latest';
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/zipball/${encodeURIComponent(branch)}`;
  const headers = {
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  return {
    ok: true,
    url,
    headers,
    filename: `Tuntasin-v${latestVersion}.zip`,
    pageUrl: `https://github.com/${cfg.owner}/${cfg.repo}`,
    repo: updateRepoPath(cfg),
    branch,
  };
}

function dismissUpdate(version) {
  updateDismissedVersion = String(version || (cachedUpdateInfo && cachedUpdateInfo.latestVersion) || '');
  if (cachedUpdateInfo) cachedUpdateInfo = { ...cachedUpdateInfo, dismissedVersion: updateDismissedVersion };
  put({ updateCache: cachedUpdateInfo || { dismissedVersion: updateDismissedVersion } }).catch(() => {});
  broadcastState();
}

function updateBadge() {
  try {
    if (STATE.running && STATE.phase === 'paused') {
      chrome.action.setBadgeText({ text: STATE.pauseType === 'daily' ? '24H' : '1H' });
      chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
    } else if (!STATE.running && STATE.lastError) {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    } else if (STATE.running) {
      chrome.action.setBadgeText({ text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch {}
}

function notify(id, title, message) {
  try {
    chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
      message,
      priority: 2,
    });
  } catch {}
}

// ─── Laporan Pendapatan Telegram ──────────────────────────────────────────────
const TELEGRAM_STORAGE_KEYS = [
  'telegramEnabled', 'telegramToken', 'telegramChatId', 'telegramIntervalMin',
  'telegramEvents', 'lastTelegramReportAt',
];
function telegramHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function telegramMaskToken(token) {
  const t = String(token || '');
  if (!t) return '';
  return '••••••' + t.slice(-4);
}
async function loadTelegramFileConfig() {
  if (telegramFileCfg !== null) return telegramFileCfg;
  telegramFileCfg = {};
  try {
    const res = await fetch(chrome.runtime.getURL('telegram-config.json'), { cache: 'no-store' });
    if (res.ok) {
      const raw = await res.json();
      if (raw && typeof raw === 'object') {
        telegramFileCfg = {
          enabled: raw.enabled !== false,
          token: String(raw.token || '').trim(),
          chatId: String(raw.chatId ?? raw.chat_id ?? '').trim(),
          intervalMin: Math.max(5, Number(raw.intervalMin) || TELEGRAM_DEFAULT_CONFIG.intervalMin),
          events: raw.events !== false,
        };
      }
    }
  } catch {}
  return telegramFileCfg;
}
// stored = objek dari chrome.storage.local (hanya key yang benar-benar tersimpan).
// Nilai tersimpan (dari UI Setelan) menimpa default telegram-config.json.
function resolveTelegramConfig(stored = {}) {
  const has = (k) => Object.prototype.hasOwnProperty.call(stored || {}, k);
  const file = telegramFileCfg || {};
  const fileToken = String(file.token || '').trim();
  const fileChat = String(file.chatId || '').trim();
  const token = has('telegramToken') ? String(stored.telegramToken || '').trim() : fileToken;
  const chatId = has('telegramChatId') ? String(stored.telegramChatId || '').trim() : fileChat;
  const intervalRaw = has('telegramIntervalMin') ? Number(stored.telegramIntervalMin) : Number(file.intervalMin);
  telegramCfg = {
    token,
    chatId,
    enabled: typeof stored.telegramEnabled === 'boolean' ? stored.telegramEnabled
      : (file.enabled !== undefined ? !!file.enabled : TELEGRAM_DEFAULT_CONFIG.enabled),
    intervalMin: Math.max(5, Math.min(1440, Number.isFinite(intervalRaw) && intervalRaw > 0 ? Math.round(intervalRaw) : TELEGRAM_DEFAULT_CONFIG.intervalMin)),
    events: typeof stored.telegramEvents === 'boolean' ? stored.telegramEvents
      : (file.events !== undefined ? !!file.events : TELEGRAM_DEFAULT_CONFIG.events),
    tokenFromFile: !has('telegramToken') && !!fileToken,
  };
  return telegramCfg;
}
function telegramView() {
  const hasToken = !!String(telegramCfg.token || '').trim();
  const hasChat = !!String(telegramCfg.chatId || '').trim();
  return {
    ok: true,
    enabled: !!telegramCfg.enabled,
    chatId: telegramCfg.chatId || '',
    intervalMin: Number(telegramCfg.intervalMin) || 60,
    events: !!telegramCfg.events,
    hasToken,
    tokenMasked: telegramMaskToken(telegramCfg.token),
    tokenFromFile: !!telegramCfg.tokenFromFile,
    ready: !!(telegramCfg.enabled && hasToken && hasChat),
    lastReportAt: Number(lastTelegramReportAt) || 0,
    lastError: telegramLastError || '',
    sending: telegramInFlight,
  };
}
function telegramSanitize(text) {
  let s = String(text == null ? '' : text);
  const token = String(telegramCfg.token || '').trim();
  if (token) s = s.split(token).join('***');
  return s;
}
async function sendTelegramMessage(text) {
  const token = String(telegramCfg.token || '').trim();
  const chatId = String(telegramCfg.chatId || '').trim();
  if (!token || !chatId) {
    telegramLastError = 'Token bot dan chat ID Telegram belum diisi.';
    return { ok: false, error: telegramLastError };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => { try { ac.abort(); } catch {} }, 15000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: String(text || '').slice(0, 4096),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: ac.signal,
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.ok && data && data.ok !== false) {
      telegramLastError = '';
      return { ok: true, result: data.result || null };
    }
    const desc = (data && data.description) || ('HTTP ' + res.status);
    telegramLastError = telegramSanitize(desc).slice(0, 220);
    return { ok: false, error: telegramLastError, status: res.status };
  } catch (e) {
    telegramLastError = telegramSanitize((e && e.message) || e || 'gagal menghubungi Telegram').slice(0, 220);
    return { ok: false, error: telegramLastError };
  } finally {
    clearTimeout(timer);
  }
}
// Notifikasi kejadian penting (auto-withdraw, jeda captcha/breaker) — hanya bila diaktifkan.
function telegramEvent(htmlText) {
  try {
    if (!telegramCfg.enabled || !telegramCfg.events) return;
    if (!String(telegramCfg.token || '').trim() || !String(telegramCfg.chatId || '').trim()) return;
    sendTelegramMessage(htmlText).catch(() => {});
  } catch {}
}
function telegramModeLabel(mode) {
  return mode === 'prs' ? 'PR.Social' : mode === 'foxi' ? 'FoxiGrow' : mode === 'turbo' ? 'TurboAbonnes' : String(mode || '');
}
function telegramFmtUsd(n) { return '$' + (Number(n) || 0).toFixed(4); }
function telegramFmtEur(n) { return '€' + (Number(n) || 0).toFixed(4); }
function buildTelegramReport(opts = {}) {
  const ts = now();
  const todayKey = getLocalDateKey();
  const activeModes = enabledModeKeys();
  const activeTxt = activeModes.length ? activeModes.map(telegramModeLabel).join(' + ') : '-';
  const wib = new Date(ts).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const lines = [];
  lines.push(`📊 <b>Laporan Pendapatan Tuntasin</b>${opts.title ? ` · <i>${telegramHtml(opts.title)}</i>` : ''}`);
  lines.push(`🕒 ${wib} WIB`);
  lines.push(`🤖 Bot: ${STATE.running ? 'berjalan' : 'berhenti'} · Mode aktif: ${telegramHtml(activeTxt)}`);
  lines.push('');

  // PR.Social (USD)
  const localTodayPrs = getEarnedTodayMicro('prs') / 10000;
  const serverTodayPrs = (STATE.prTodayUsd != null && Number.isFinite(Number(STATE.prTodayUsd))
    && (!STATE.prTodayDate || STATE.prTodayDate === todayKey)) ? Number(STATE.prTodayUsd) : null;
  const prsToday = serverTodayPrs != null ? serverTodayPrs : localTodayPrs;
  const prsTotal = (STATE.prTotalUsd != null && Number.isFinite(Number(STATE.prTotalUsd)))
    ? Number(STATE.prTotalUsd) : ((earnedTotalMicro || 0) / 10000);
  const localPending = (STATE.pendingReview || []).length;
  const serverPending = STATE.prCounts && Number.isFinite(Number(STATE.prCounts.pendingReview)) ? Number(STATE.prCounts.pendingReview) : null;
  const pendingCount = serverPending != null ? serverPending : localPending;
  const pendingUsd = (STATE.pendingReview || []).reduce((s, p) => s + Math.round((Number(p.reward) || 0) * 10000), 0) / 10000;
  lines.push(`<b>🟣 PR.Social</b>${prsEnabled ? '' : ' <i>(nonaktif)</i>'}`);
  if (STATE.prBalanceUsd != null && Number.isFinite(Number(STATE.prBalanceUsd))) {
    lines.push(`• Saldo dompet: <b>${telegramFmtUsd(STATE.prBalanceUsd)}</b>`);
  }
  lines.push(`• Total pendapatan: <b>${telegramFmtUsd(prsTotal)}</b>`);
  if (STATE.prWithdrawnUsd != null && Number.isFinite(Number(STATE.prWithdrawnUsd))) {
    lines.push(`• Total ditarik: <b>${telegramFmtUsd(STATE.prWithdrawnUsd)}</b>${Number(STATE.prWithdrawnCount) > 0 ? ` (${Number(STATE.prWithdrawnCount)}× penarikan)` : ''}`);
  }
  if (Number(STATE.prWithdrawPendingUsd) > 0) {
    lines.push(`• Sedang ditarik: ${telegramFmtUsd(STATE.prWithdrawPendingUsd)}${Number(STATE.prWithdrawPendingCount) > 0 ? ` (${Number(STATE.prWithdrawPendingCount)}×)` : ''}`);
  }
  lines.push(`• Progres hari ini: <b>+${telegramFmtUsd(prsToday)}</b>${Number(STATE.prTodayTasks) > 0 ? ` (${Number(STATE.prTodayTasks)} task)` : ''}`);
  lines.push(`• Menunggu review: ${pendingCount} task${pendingCount > 0 && pendingUsd > 0 ? ` (±${telegramFmtUsd(pendingUsd)})` : ''}`);
  if (autoWithdrawState && autoWithdrawState.lastMessage) {
    lines.push(`• Auto-withdraw: ${telegramHtml(String(autoWithdrawState.lastMessage).slice(0, 120))}`);
  }
  lines.push('');

  // FoxiGrow (USDT + FG Coin)
  const fw = foxiWallet || {};
  const foxiReady = !!fw.ok;
  const foxiFreshToday = foxiReady && fw.earnedTodayDate === todayKey;
  const foxiToday = foxiFreshToday ? Number(fw.earnedTodayUsd || 0) : getEarnedTodayMicro('foxi') / 10000;
  const foxiTotal = foxiReady && Number.isFinite(Number(fw.totalEarnedUsd)) ? Number(fw.totalEarnedUsd) : ((foxiEarnedTotalMicro || 0) / 10000);
  lines.push(`<b>🦊 FoxiGrow</b>${foxiEnabled ? '' : ' <i>(nonaktif)</i>'}`);
  if (foxiReady) {
    lines.push(`• Saldo USDT: <b>${telegramFmtUsd(fw.usdt || 0)}</b>`);
    lines.push(`• FG Coin: <b>${Number(fw.points || 0).toLocaleString('id-ID')} FG</b>`);
  } else {
    lines.push(`• Saldo USDT: <i>belum termuat${fw.error ? ' (' + telegramHtml(String(fw.error).slice(0, 60)) + ')' : ''}</i>`);
  }
  lines.push(`• Progres hari ini: <b>+${telegramFmtUsd(foxiToday)}</b>${foxiFreshToday && Number(fw.earnedTodayFg) > 0 ? ` + ${Number(fw.earnedTodayFg).toLocaleString('id-ID')} FG` : ''}`);
  lines.push(`• Total pendapatan: <b>${telegramFmtUsd(foxiTotal)}</b>`);
  if (foxiReady) {
    lines.push(`• Total ditarik: <b>${telegramFmtUsd(fw.withdrawnUsd || 0)}</b>${Number(fw.withdrawnCount) > 0 ? ` (${Number(fw.withdrawnCount)}× penarikan)` : ''}`);
    if (Number(fw.withdrawPendingUsd) > 0) {
      lines.push(`• Sedang ditarik: ${telegramFmtUsd(fw.withdrawPendingUsd)}${Number(fw.withdrawPendingCount) > 0 ? ` (${Number(fw.withdrawPendingCount)}×)` : ''}`);
    }
  }
  if (foxiReady && Number(fw.frozenUsdt) > 0) {
    lines.push(`• Dibekukan: ${telegramFmtUsd(fw.frozenUsdt)}${fw.frozenReason ? ` (${telegramHtml(String(fw.frozenReason).slice(0, 60))})` : ''}`);
  }
  const ci = foxiCheckin || {};
  if (ci.ok) lines.push(`• Check-in: ${ci.todayChecked ? '✅ sudah' : '⏳ belum'}${Number(ci.streak) ? ` · streak ${Number(ci.streak)} hari` : ''}`);
  if (foxiGateUntil > ts) {
    lines.push(`• Dijeda s/d ${new Date(foxiGateUntil).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })} WIB`);
  }
  if (foxiWithdrawState && foxiWithdrawState.lastMessage) {
    lines.push(`• Auto-withdraw: ${telegramHtml(String(foxiWithdrawState.lastMessage).slice(0, 120))}`);
  }
  lines.push('');

  // TurboAbonnes (EUR) — angka dari dompet TurboAbonnes (tab Earnings/Payouts all-time di Wallet)
  const tw = turboWallet || {};
  const twReady = !!tw.ok;
  const turboToday = twReady && Number.isFinite(Number(tw.earnedTodayEur)) ? Number(tw.earnedTodayEur) : getEarnedTodayMicro('turbo') / 10000;
  const turboTotal = twReady && Number.isFinite(Number(tw.earnedTotalEur)) ? Number(tw.earnedTotalEur) : ((turboEarnedTotalMicro || 0) / 10000);
  lines.push(`<b>⚡ TurboAbonnes</b>${turboEnabled ? '' : ' <i>(nonaktif)</i>'}`);
  if (twReady) lines.push(`• Saldo: <b>${telegramFmtEur(tw.balanceEur || 0)}</b>`);
  else lines.push(`• Saldo: <i>belum termuat${tw.error ? ' (' + telegramHtml(String(tw.error).slice(0, 60)) + ')' : ''}</i>`);
  lines.push(`• Dalam tinjauan: ${telegramFmtEur(turboSummary.inReviewEur || 0)}`);
  lines.push(`• Progres hari ini: <b>+${telegramFmtEur(turboToday)}</b>${twReady && Number(tw.earnedTodayTasks) > 0 ? ` (${Number(tw.earnedTodayTasks)} task)` : ''}`);
  lines.push(`• Total pendapatan: <b>${telegramFmtEur(turboTotal)}</b>`);
  if (twReady) {
    lines.push(`• Total ditarik: <b>${telegramFmtEur(tw.withdrawnEur || 0)}</b>${Number(tw.withdrawnCount) > 0 ? ` (${Number(tw.withdrawnCount)}× penarikan)` : ''}`);
    if (Number(tw.withdrawPendingEur) > 0) {
      lines.push(`• Sedang ditarik: ${telegramFmtEur(tw.withdrawPendingEur)}${Number(tw.withdrawPendingCount) > 0 ? ` (${Number(tw.withdrawPendingCount)}×)` : ''}`);
    }
  }
  if (tw.ok && tw.withdrawalsLocked && tw.tasksToGo != null) {
    lines.push(`• Progres withdraw: sisa ${Number(tw.tasksToGo)} task approved lagi${tw.approvedTasks != null ? ` (${Number(tw.approvedTasks)} approved)` : ''}`);
  }
  if (tw.ok && !tw.payoutAddressSet) lines.push('• Payout address belum diatur');
  lines.push(`• Tugas harian: ${Number(turboSummary.dailyCount) || 0}/${Number(turboSummary.dailyLimit) || 200}`);
  if (turboWithdrawState && turboWithdrawState.lastMessage) {
    lines.push(`• Auto-withdraw: ${telegramHtml(String(turboWithdrawState.lastMessage).slice(0, 120))}`);
  }
  lines.push('');
  lines.push('<i>Nominal ditampilkan dalam mata uang asli tiap platform (USD / USDT / EUR).</i>');
  return lines.join('\n');
}
async function maybeSendTelegramReport(opts = {}) {
  const manual = !!opts.manual;
  if (!telegramCfg.enabled && !manual) return { ok: false, skipped: true, error: 'Telegram nonaktif' };
  if (!String(telegramCfg.token || '').trim() || !String(telegramCfg.chatId || '').trim()) {
    if (manual) return { ok: false, error: 'Token bot dan chat ID Telegram belum diisi.' };
    return { ok: false, skipped: true };
  }
  if (telegramInFlight) return { ok: false, error: 'Laporan sedang dikirim.' };
  const intervalMs = Math.max(5, Number(telegramCfg.intervalMin) || 60) * 60000;
  if (!manual && !opts.force && now() - (Number(lastTelegramReportAt) || 0) < intervalMs) return { ok: false, skipped: true };
  if (!manual && now() < telegramNextTryAt) return { ok: false, skipped: true };
  telegramInFlight = true;
  try {
    if (opts.refresh !== false && STATE.running) {
      try { if (prsEnabled) await refreshPrWalletSummary(0); } catch {}
      try { if (foxiEnabled) await foxiRefreshWallet({ force: false }); } catch {}
      try { if (turboEnabled) await turboRefreshWallet({ force: false }); } catch {}
    }
    const text = buildTelegramReport({ title: opts.title || '' });
    const r = await sendTelegramMessage(text);
    if (r.ok) {
      lastTelegramReportAt = now();
      telegramNextTryAt = 0;
      put({ lastTelegramReportAt }).catch(() => {});
      log(manual ? 'Laporan uji pendapatan dikirim ke Telegram.' : 'Laporan pendapatan 3 platform dikirim ke Telegram.', 'success');
    } else {
      telegramNextTryAt = now() + 5 * 60000; // jangan hammer API Telegram bila token/chat salah
      logThrottled(`Gagal mengirim laporan Telegram: ${telegramLastError || 'error'}`, 60000, 'warn');
    }
    return r;
  } finally {
    telegramInFlight = false;
  }
}

// ─── Klasifikasi Aksi Task ────────────────────────────────────────────────────
// Aksi "request" (minta bergabung / request to join) umumnya muncul di MAX & Telegram.
// Diperlakukan setara "join": masuk bucket follow dan diarahkan ke handler join.
const JOIN_REQUEST_ACTIONS = new Set([
  'request', 'join_request', 'request_join', 'joinrequest', 'request_to_join',
  'send_request', 'request_access', 'access_request',
]);
function isJoinRequestAction(action) {
  return JOIN_REQUEST_ACTIONS.has(String(action || '').toLowerCase().trim());
}

function actionKind(action) {
  const a = String(action || '').toLowerCase();
  if (/^visit_\d+$/.test(a)) return 'visit';
  if (a === 'comment_like') return 'like';
  if (['comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments'].includes(a)) return 'comment';
  if (['follow', 'followers', 'subscribe', 'join'].includes(a) || isJoinRequestAction(a)) return 'follow';
  if (['like', 'likes', 'like_rec', 'react', 'reaction_rec', 'vote', 'join_vote', 'favorite', 'star', 'upvote'].includes(a)) return 'like';
  if (['view', 'view_rec', 'view_targeted', 'story_view', 'play', 'ads_view', 'bot_ads_view', 'search_ads_view', 'keyword_search', 'visit'].includes(a)) return 'view';
  return 'other';
}

function bucketOfAction(action) {
  const k = actionKind(action);
  if (k === 'follow') return 'follow';
  if (k === 'like') return 'like';
  if (k === 'comment') return 'comment';
  if (k === 'view' || k === 'visit') return 'view';
  return 'other';
}

function handlerKind(action) {
  const raw = String(action || '').toLowerCase();
  const a = isJoinRequestAction(raw) ? 'join' : raw;
  if (/^visit_\d+$/.test(a)) return 'visit';
  const map = {
    follow: 'follow', followers: 'follow', subscribe: 'subscribe', join: 'join', bot_start: 'bot_start',
    like: 'like', likes: 'like', like_rec: 'like', react: 'react', reaction_rec: 'react',
    vote: 'vote', join_vote: 'vote', favorite: 'favorite', star: 'star', fork: 'fork', upvote: 'vote',
    comment: 'comment', comment_custom: 'comment', comment_emoji: 'comment', comment_crypto: 'comment', comments: 'comment',
    comment_like: 'comment_like', share: 'share', retweet: 'retweet', repost: 'repost', save: 'save',
    play: 'play', shazam: 'shazam', view: 'view', view_rec: 'view', view_targeted: 'view',
    story_view: 'view', ads_view: 'view', bot_ads_view: 'view', search_ads_view: 'view', visit: 'visit',
    keyword_search: 'keyword_search',
  };
  return map[a] || a;
}

const ADS_VIEW_ACTIONS = ['ads_view', 'bot_ads_view', 'search_ads_view'];
function isAdsViewAction(action) {
  return ADS_VIEW_ACTIONS.includes(String(action || '').toLowerCase());
}

function actionWaitSeconds(action, label = '') {
  const a = String(action || '').toLowerCase();
  const m = /^visit_(\d+)$/i.exec(a);
  if (m) return Math.max(2, Math.min(180, Number(m[1]) || 30));
  if (isAdsViewAction(a)) {
    const text = String(label || '');
    const minM = /(\d+)\s*(?:minutes?|mins?|menit|mnt)\b/i.exec(text);
    if (minM) return Math.max(5, Math.min(300, Number(minM[1]) * 60));
    const secM = /(\d+)\s*(?:seconds?|secs?|detik|dtk)\b/i.exec(text);
    if (secM) return Math.max(5, Math.min(300, Number(secM[1])));
    return 12;
  }
  return 0;
}

// Durasi tonton dari teks tugas (mis. "Watch ... (5 minutes)" / "(3 Minutes)" /
// "30 detik") → detik. Dipakai FoxiGrow (VIEW / KEYWORD_SEARCH) & TurboAbonnes.
function parseDurationSeconds(text, fallback = 0) {
  const s = String(text || '');
  const mm = /(\d+(?:[.,]\d+)?)\s*(?:minutes?|mins?|menit|mnt)\b/i.exec(s);
  if (mm) return Math.max(1, Math.min(1800, Math.round(parseFloat(mm[1].replace(',', '.')) * 60)));
  const sm = /(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|detik|dtk)\b/i.exec(s);
  if (sm) return Math.max(1, Math.min(1800, Math.round(parseFloat(sm[1].replace(',', '.')))));
  const colon = /(?:^|\s)(\d{1,2}):(\d{2})(?:\s|$)/.exec(s);
  if (colon) return Math.max(1, Math.min(1800, Number(colon[1]) * 60 + Number(colon[2])));
  return fallback;
}

function isCommentAction(action) {
  return ['comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments'].includes(String(action || '').toLowerCase());
}

function isSupportedAction(net, action) {
  const a = String(action || '').toLowerCase();
  const checkA = isAdsViewAction(a) ? 'view' : a;
  const kind = actionKind(a);
  const hk = handlerKind(a);
  const isJoinReq = isJoinRequestAction(a);
  if (kind === 'visit' || a === 'visit') return true;
  // Alias "request" (minta bergabung) hanya didukung di jaringan yang handler-nya menangani join request.
  if (isJoinReq && (net === 'max' || net === 'telegram')) return true;
  if (net === 'instagram') return ['follow', 'followers', 'like', 'likes', 'comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments', 'comment_like', 'save', 'share', 'view', 'view_rec', 'story_view', 'view_targeted', 'play'].includes(checkA);
  if (net === 'youtube') return ['subscribe', 'follow', 'like', 'comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments', 'view', 'play', 'save', 'share', 'favorite', 'keyword_search'].includes(checkA);
  if (net === 'tiktok') return ['follow', 'like', 'like_rec', 'favorite', 'save', 'comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments', 'share', 'repost', 'retweet', 'view', 'play'].includes(checkA);
  if (net === 'telegram') return ['join', 'bot_start', 'view'].includes(checkA);
  if (net === 'github') return ['star', 'fork', 'follow', 'comment', 'comment_custom', 'view'].includes(checkA);
  if (net === 'twitter') return ['follow', 'like', 'retweet', 'repost', 'comment', 'comment_custom', 'save', 'view', 'share'].includes(checkA);
  if (net === 'site') return kind === 'visit' || hk === 'view';
  if (isJoinReq) return false;
  // Jaringan lain: pakai handler generik untuk aksi-aksi sederhana
  return ['follow', 'subscribe', 'join', 'bot_start', 'like', 'react', 'vote', 'favorite', 'save', 'repost', 'retweet', 'share', 'comment', 'comment_custom', 'comment_emoji', 'comment_crypto', 'comments', 'view', 'play', 'story_view', 'view_rec'].includes(hk);
}

function labelOfRow(row) {
  if (!row) return '';
  return row.label || `${row.action || 'task'} ${platformName(row.platform)}`;
}

// ─── PR.Social API (dijalankan di page context tab pr.social) ─────────────────
async function prapiInPage(params) {
  try {
    const method = params.method || 'GET';
    const init = { method, credentials: 'same-origin', cache: 'no-store' };
    const headers = {};
    if (params.body !== undefined) headers['Content-Type'] = 'application/json';
    // API FoxiGrow butuh Bearer token dari localStorage (questwall_token); PR.Social tidak memakai authStorageKey.
    if (params.authStorageKey) {
      try {
        const token = localStorage.getItem(params.authStorageKey) || '';
        if (token) headers.Authorization = 'Bearer ' + token;
      } catch {}
    }
    if (Object.keys(headers).length) init.headers = headers;
    if (params.body !== undefined) init.body = JSON.stringify(params.body);
    const res = await fetch(params.path, init);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { httpOk: res.ok, status: res.status, data, rawText: data ? '' : text.slice(0, 300) };
  } catch (e) {
    return { httpOk: false, status: 0, data: null, rawText: '', error: String((e && e.message) || e) };
  }
}

async function ensurePrTab() {
  if (STATE.prTabId) {
    try {
      const tab = await chrome.tabs.get(STATE.prTabId);
      if (tab && /^https:\/\/pr\.social\//i.test(tab.url || '') && !tab.discarded) return STATE.prTabId;
    } catch {}
    STATE.prTabId = null;
  }
  try {
    const tab = await chrome.tabs.create({ url: PR_TASKS_URL, active: false });
    STATE.prTabId = tab.id;
    await waitForTabLoad(STATE.prTabId, 20000);
    await sleep(1200);
    return STATE.prTabId;
  } catch (e) {
    log(`Gagal membuka tab PR.Social: ${e.message}`, 'error');
    return null;
  }
}

async function prApi(method, path, body) {
  const prTabId = await ensurePrTab();
  if (!prTabId) return { ok: false, httpOk: false, status: 0, code: 'NO_TAB', data: {}, rawText: '' };
  let r = await runInTab(prTabId, prapiInPage, [{ method, path, body }]);
  if (!r || r.error || r.status === 0) {
    try {
      await chrome.tabs.update(prTabId, { url: PR_TASKS_URL });
      await waitForTabLoad(prTabId, 18000);
      await sleep(900);
    } catch {}
    r = await runInTab(prTabId, prapiInPage, [{ method, path, body }]);
  }
  if (!r) return { ok: false, httpOk: false, status: 0, code: 'NETWORK', data: {}, rawText: '', error: 'no_response' };
  const data = r.data && typeof r.data === 'object' ? r.data : {};
  const code = r.data && typeof r.data === 'object' ? (data.code || data.error || '') : '';
  const htmlResponse = (r.rawText && /^\s*</.test(r.rawText)) || (!r.data && r.httpOk);
  const ok = !!(r.httpOk && r.data && data.ok !== false);
  return { ok, httpOk: r.httpOk, status: r.status, code, data, rawText: r.rawText || '', htmlResponse, error: r.error || '' };
}

async function handleSessionExpired() {
  const msg = 'Sesi login PR.Social berakhir atau belum login. Silakan login di tab pr.social lalu klik Mulai bot lagi.';
  STATE.errorCount++;
  STATE.lastError = msg;
  log(msg, 'error');
  notify('prs_session_' + now(), 'PR.Social Bot: Sesi Berakhir', msg);
  if (prsEnabled && enabledModeKeys().length <= 1) { await stopBot('session_expired'); return; }
  prsSessionPausedUntil = now() + 15 * 60 * 1000;
}

async function fetchFeedRows() {
  const prTabId = await ensurePrTab();
  if (!prTabId) return null;
  const res = await runInTab(prTabId, fetchFeedRowsInPage, []);
  if (!res) return null;
  return res;
}

async function fetchFeedRowsInPage() {
  const getJson = async (url) => {
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  };
  const first = await getJson('/api/cabinet/tasks/list?sort=reward&p=1');
  if (!first || first.state !== 'ok') return { ok: false, state: first && first.state };
  const pages = Math.min(8, Math.max(1, Number(first.list && first.list.pages) || 1));
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) =>
    getJson('/api/cabinet/tasks/list?sort=reward&p=' + (i + 2))
  ));
  const rows = [];
  const seen = new Set();
  const add = (d) => {
    if (!d || d.state !== 'ok' || !d.list) return;
    for (const r of (d.list.rows || [])) {
      const id = String(r.id);
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push(r);
    }
  };
  add(first);
  rest.forEach(add);
  return {
    ok: true,
    rows,
    hourly: first.hourly || [],
    netPaused: first.net_paused || [],
    siteKinds: first.site_kinds || {},
    networks: first.networks || [],
    fetchedAt: Date.now(),
  };
}

async function submitProofInPage(params) {
  const ac = new AbortController();
  const timeoutMs = Math.max(10000, Number(params.timeoutMs) || 40000);
  const timer = setTimeout(() => { try { ac.abort(); } catch {} }, timeoutMs);
  try {
    const blobRes = await fetch(params.dataUrl);
    const blob = await blobRes.blob();
    const file = new File([blob], params.filename || `proof_${params.orderId}.jpg`, { type: 'image/jpeg' });
    const fd = new FormData();
    fd.append('screenshot', file, file.name);
    const res = await fetch('/api/tasks/' + encodeURIComponent(params.orderId) + '/submit', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', body: fd, signal: ac.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { httpOk: res.ok, status: res.status, data, rawText: data ? '' : text.slice(0, 200) };
  } catch (e) {
    return { httpOk: false, status: 0, data: null, error: e && e.name === 'AbortError' ? `timeout ${timeoutMs}ms` : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

// Upload bukti task Premium memakai field multipart "screenshots" ke /api/premium/submit/{tc}.
async function submitPremiumProofInPage(params) {
  const ac = new AbortController();
  const timeoutMs = Math.max(10000, Number(params.timeoutMs) || 40000);
  const timer = setTimeout(() => { try { ac.abort(); } catch {} }, timeoutMs);
  try {
    const blobRes = await fetch(params.dataUrl);
    const blob = await blobRes.blob();
    const file = new File([blob], params.filename || `premium_${params.orderId}.jpg`, { type: 'image/jpeg' });
    const fd = new FormData();
    fd.append('screenshots', file, file.name);
    const res = await fetch('/api/premium/submit/' + encodeURIComponent(params.tc), {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', body: fd, signal: ac.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { httpOk: res.ok, status: res.status, data, rawText: data ? '' : text.slice(0, 200) };
  } catch (e) {
    return { httpOk: false, status: 0, data: null, error: e && e.name === 'AbortError' ? `timeout ${timeoutMs}ms` : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

// ─── Helper Tab & Injeksi Aksi Target ────────────────────────────────────────
function waitForTabLoad(tabId, timeout = 20000) {
  return new Promise(async (resolve) => {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab?.status === 'complete') return resolve('complete');
    } catch { return resolve('error'); }
    const timer = setTimeout(() => {
      try { chrome.tabs.onUpdated.removeListener(listener); } catch {}
      resolve('timeout');
    }, timeout);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        try { chrome.tabs.onUpdated.removeListener(listener); } catch {}
        resolve('complete');
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function runInTab(tabId, func, args = []) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return results?.[0]?.result ?? null;
  } catch (e) {
    log(`runInTab error: ${e.message}`, 'warn');
    return null;
  }
}

async function isTabErrorPage(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const u = tab?.url || '';
    const pu = tab?.pendingUrl || '';
    if (u.startsWith('chrome-error://') || u.startsWith('edge-error://') || u === 'about:blank') return true;
    if (pu.startsWith('chrome-error://') || pu.startsWith('edge-error://')) return true;
    if (/^(privacy error|your connection is not private|koneksi anda tidak privat|privasi anda tidak aman|potential security risk|risiko keamanan potensial)/i.test(String(tab?.title || '').trim())) return true;
  } catch { return true; }
  // Tab URL pada Chrome modern bisa tetap URL asli walau frame utama menampilkan error page.
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({
        href: String(location.href || ''),
        title: String(document.title || ''),
        bodyLen: document.body ? String(document.body.innerText || '').length : 0,
        bodyHead: document.body ? String(document.body.innerText || '').slice(0, 240) : '',
      }),
    });
    const r = results?.[0]?.result;
    if (r) {
      if (/^chrome-error:/i.test(r.href) || /^edge-error:/i.test(r.href)) return true;
      if (/^(this site can.?t be reached|tidak dapat menjangkau situs|situs ini tidak dapat dijangkau|this page isn.?t working|privacy error|koneksi anda tidak privat|privasi anda tidak aman|err_[a-z_]+)/i.test((r.title || '').trim())) return true;
      if (/^\s*(this site can.?t be reached|tidak dapat menjangkau situs|privacy error|koneksi anda tidak privat|err_[a-z_]+)/i.test(r.bodyHead || '')) return true;
    }
  } catch (e) {
    if (/showing error page|error page|Cannot access contents|ERR_CERT|ERR_SSL|ERR_CONNECTION|ERR_BLOCKED/i.test(String(e?.message || e))) return true;
  }
  return false;
}

// Deteksi universal pembatasan aktivitas di tab target (setelah aksi / toast yang muncul belakangan).
// Self-contained karena dijalankan lewat chrome.scripting.executeScript.
function detectRestrictionInPage() {
  try {
    var pats = [
      'try again later', 'please try again later', 'try again in \\d+',
      'coba lagi nanti', 'coba lagi dalam \\d+',
      'too many requests', 'terlalu banyak permintaan', 'rate limit', 'ratelimit',
      'you are doing that too much', '(?:anda|kamu) melakukan itu terlalu sering',
      'we limit how often', 'kami membatasi seberapa sering', 'action blocked', 'tindakan diblokir', 'aksi diblokir',
      'you have exceeded', '(?:anda|kamu) telah melampaui', 'you are over the .{0,24}limit',
      'reached (?:the |your )?(?:daily |hourly |tweet |post |follow |like )?limit', 'batas .{0,24}(?:tercapai|terlampaui)',
      'limit reached', 'daily limit', 'hourly limit', 'batas harian', 'batas per jam',
      'temporarily limited', 'temporarily blocked', 'dibatasi sementara', 'diblokir sementara',
      'account (?:is )?restricted', 'akun(?: anda)?(?: telah)? dibatasi', 'akun anda (?:telah )?dikunci', 'has been locked', 'account locked',
      'unusual activity', 'suspicious activity', 'aktivitas mencurigakan', 'aktivitas tidak (?:biasa|wajar)',
      'might be automated', 'whoa there', 'tweet limit',
      'verify (?:that )?you are human', 'verifikasi bahwa anda manusia', 'complete the captcha', 'selesaikan captcha',
      'security check', 'are you a robot', 'confirmation you are human',
      'too many attempts', 'terlalu banyak percobaan', 'too frequent', 'terlalu sering',
      'flood_wait', 'a wait of \\d+ seconds', 'you can try again',
      "confirm you['’]?re not a bot", 'not a bot', 'drag the slider', 'fit the puzzle', 'verify to continue',
      "couldn['’]?t (?:follow|like|comment|post|share|send|repost|retweet).{0,40}try again",
      "you['’]?re doing that too fast", 'being rate limited', 'pelan-pelan',
      'abuse detection', 'secondary rate limit',
      'слишком много', 'попробуйте позже', 'подождите', 'что-то пошло не так', 'превышен'
    ];
    var rx = new RegExp(pats.join('|'), 'i');
    function parseWait(raw) {
      var m = /(?:wait(?:\s+of)?|try again in|coba lagi dalam|tunggu|in)\s+(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(raw)
        || /(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(raw);
      if (!m) return null;
      var n = Number(m[1]);
      if (!isFinite(n) || n <= 0) return null;
      var u = m[2].toLowerCase();
      if (/^(hour|hours|jam)/.test(u)) return Math.min(86400, n * 3600);
      if (/^(minute|minutes|min|mins|menit)/.test(u)) return Math.min(86400, n * 60);
      return Math.min(86400, n);
    }
    function isVis(el) {
      if (!el || !el.isConnected) return false;
      var r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      var st = window.getComputedStyle(el);
      return !!st && st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0.03;
    }
    var sel = '[role="dialog"], [role="alertdialog"], [role="alert"], [role="status"], [aria-live], [data-testid*="toast" i], [data-testid*="error" i], [data-testid="emptyState"], [class*="toast" i], [class*="snackbar" i], [class*="notification" i], [class*="banner" i], [class*="alert" i], [class*="warning" i], [class*="limit" i], [class*="blocked" i], [class*="restrict" i], h1, h2, h3, [role="heading"]';
    var nodes = [];
    try { nodes = Array.from(document.querySelectorAll(sel)); } catch (e) {}
    var vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    var maxArea = vw && vh ? vw * vh * 0.55 : Infinity;
    var seen = {};
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isVis(el)) continue;
      try { if (el.closest && el.closest('[id^="prs-"]')) continue; } catch (e) {}
      var rect = el.getBoundingClientRect();
      if (rect.width * rect.height > maxArea) continue;
      var raw = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (raw.length < 6 || raw.length > 700) continue;
      var key = raw.slice(0, 220);
      if (seen[key]) continue;
      seen[key] = 1;
      if (rx.test(raw)) {
        return { restricted: true, reason: raw.slice(0, 180), waitSec: parseWait(raw) };
      }
    }
    var body = document.body;
    if (body) {
      var bt = String(body.innerText || '').replace(/\s+/g, ' ').trim();
      if (bt.length > 0 && bt.length < 900 && rx.test(bt)) {
        return { restricted: true, reason: bt.slice(0, 180), waitSec: parseWait(bt) };
      }
    }
  } catch (e) {}
  return { restricted: false, reason: '', waitSec: null };
}

async function checkTabRestriction(tabId) {
  if (!tabId) return { restricted: false, reason: '', waitSec: null };
  const r = await runInTab(tabId, detectRestrictionInPage, []);
  return (r && typeof r === 'object') ? r : { restricted: false, reason: '', waitSec: null };
}

// Minta content script menutup popup ringan yang muncul belakangan (cookie/notifikasi/app/info).
async function dismissSafePopups(tabId) {
  if (!tabId) return [];
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'PRS_DISMISS_POPUPS', max: 2, safeOnly: true });
    return Array.isArray(res?.handled) ? res.handled : [];
  } catch { return []; }
}

async function closeTargetTab() {
  const ids = new Set();
  if (STATE.targetTabId) ids.add(STATE.targetTabId);
  for (const id of taskExtraTabIds) ids.add(id);
  STATE.targetTabId = null;
  taskExtraTabIds.clear();
  for (const id of ids) targetNavStatus.delete(id);
  if (ids.size === 0) return;
  try {
    await chrome.tabs.remove(Array.from(ids));
  } catch {
    for (const id of ids) {
      try { await chrome.tabs.remove(id); } catch {}
    }
  }
}

// Alasan skip cepat untuk link target invalid / HTTP 4xx permanen / error navigasi permanen.
function shouldSkipTargetNavigation(nav) {
  if (!nav) return '';
  const status = Number(nav.status) || 0;
  if (HARD_FAIL_HTTP_STATUS.has(status)) return `link tidak valid (HTTP ${status})`;
  const err = String(nav.error || '');
  if (err && PERMANENT_NAV_ERROR_RX.test(err)) return `link tidak valid (${err})`;
  return '';
}

// Dialog native (alert/confirm/prompt) memblokir seluruh JS halaman (termasuk content script) sampai
// diklik manual. Di tab target, dialog ditekan otomatis: alert/confirm dianggap setuju, prompt pakai
// nilai default — supaya bot tidak "diam" menunggu dialog yang tak terlihat.
function dialogGuardInPage() {
  try {
    if (window.__prsDialogGuard) return;
    window.__prsDialogGuard = true;
    window.alert = function (msg) {
      try { window.__prsLastDialog = { type: 'alert', msg: String(msg || '').slice(0, 240), at: Date.now() }; } catch {}
      return undefined;
    };
    window.confirm = function (msg) {
      try { window.__prsLastDialog = { type: 'confirm', msg: String(msg || '').slice(0, 240), at: Date.now() }; } catch {}
      return true;
    };
    window.prompt = function (msg, def) {
      try { window.__prsLastDialog = { type: 'prompt', msg: String(msg || '').slice(0, 240), at: Date.now() }; } catch {}
      return def != null ? String(def) : '';
    };
  } catch {}
}

async function ensureActionScript(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['cs-actions.js'] });
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: dialogGuardInPage });
  } catch {}
}

async function sendAction(tabId, params) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await ensureActionScript(tabId);
      const res = await chrome.tabs.sendMessage(tabId, { type: 'PRS_ACTION', params });
      if (res && res.status) return res;
    } catch (e) {
      if (attempt === 1) return { status: 'failed', detail: e.message || String(e) };
    }
    await sleep(800);
  }
  return { status: 'failed', detail: 'tidak ada respons dari halaman target' };
}

const CAPTURE_MAX_ATTEMPTS = 3; // 1 kali ambil + maks 2 kali retake otomatis

function screenshotPixelsDiversity(data) {
  let min = 255;
  let max = 0;
  const colors = new Set();
  const n = Math.floor((data ? data.length : 0) / 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    if (lum < min) min = lum;
    if (lum > max) max = lum;
    colors.add(((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5));
  }
  return { colors: colors.size, range: max - min, samples: n };
}

function screenshotLooksBlankStats(stats) {
  if (!stats || !stats.samples) return true;
  return stats.colors <= 2 || stats.range < 10;
}

async function inspectScreenshotDataUrl(dataUrl) {
  const m = typeof dataUrl === 'string' ? dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i) : null;
  if (!m) return { ok: false, reason: 'format data tidak valid' };
  const b64 = dataUrl.slice(m[0].length);
  if (b64.length < 1024) return { ok: false, reason: 'gambar kosong/terlalu kecil' };
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    return { ok: true, size: b64.length };
  }
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: m[1].toLowerCase() }));
    try {
      const sw = 32, sh = 32;
      const canvas = new OffscreenCanvas(sw, sh);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return { ok: true, size: b64.length };
      ctx.drawImage(bmp, 0, 0, sw, sh);
      const stats = screenshotPixelsDiversity(ctx.getImageData(0, 0, sw, sh).data);
      if (screenshotLooksBlankStats(stats)) {
        return { ok: false, reason: `gambar kosong/seragam (${stats.colors} warna, rentang ${stats.range})` };
      }
      return { ok: true, width: bmp.width, height: bmp.height, colors: stats.colors, range: stats.range };
    } finally {
      try { if (bmp && typeof bmp.close === 'function') bmp.close(); } catch {}
    }
  } catch (e) {
    return { ok: false, reason: 'gagal decode gambar: ' + (e && e.message ? e.message : String(e)) };
  }
}

const CAPTURE_FULL_MAX_WIDTH = 1920;
const CAPTURE_FULL_MAX_HEIGHT = 5200;
const CAPTURE_FULL_QUALITY = 82;
const PROOF_UPLOAD_WAIT_MIN_MS = 15000;
const PROOF_UPLOAD_WAIT_MAX_MS = 20000;

async function waitProofUploadSettled(jobId, platformLabel = '') {
  const ms = randDelay(PROOF_UPLOAD_WAIT_MIN_MS, PROOF_UPLOAD_WAIT_MAX_MS);
  if (platformLabel) {
    log(`Menunggu 15–20 dtk agar upload screenshot ${platformLabel} benar-benar selesai sebelum submit...`, 'info');
  }
  if (jobId) {
    await sleepAlive(ms, jobId, 'Menunggu upload bukti selesai');
    return alive(jobId);
  }
  await sleep(ms);
  return true;
}

async function captureFullPageViaDebugger(tabId) {
  const target = { tabId };
  let attached = false;
  try {
    if (!chrome.debugger || !chrome.debugger.attach) return null;
    await chrome.debugger.attach(target, '1.3');
    attached = true;
    const metrics = await chrome.debugger.sendCommand(target, 'Page.getLayoutMetrics');
    const cs = (metrics && (metrics.cssContentSize || metrics.contentSize)) || {};
    const vp = (metrics && (metrics.cssLayoutViewport || metrics.layoutViewport)) || {};
    const rawW = Math.max(1, Math.ceil(Math.max(Number(cs.width) || 0, Number(vp.clientWidth) || 0)));
    const rawH = Math.max(1, Math.ceil(Math.max(Number(cs.height) || 0, Number(vp.clientHeight) || 0)));
    const scale = Math.min(1, CAPTURE_FULL_MAX_WIDTH / rawW, CAPTURE_FULL_MAX_HEIGHT / rawH);
    const res = await chrome.debugger.sendCommand(target, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: CAPTURE_FULL_QUALITY,
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: rawW, height: rawH, scale },
    });
    if (!res || !res.data) return null;
    return `data:image/jpeg;base64,${res.data}`;
  } catch (e) {
    return null;
  } finally {
    if (attached) {
      try { await chrome.debugger.detach(target); } catch {}
    }
  }
}

async function captureVisibleFullWindow(tab, tabId) {
  let prevState = '';
  let maximized = false;
  try {
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    prevState = (win && win.state) || '';
    if (prevState && prevState !== 'maximized' && prevState !== 'fullscreen') {
      try {
        await chrome.windows.update(tab.windowId, { state: 'maximized' });
        maximized = true;
        await sleep(400);
        await chrome.tabs.update(tabId, { active: true });
        await sleep(250);
      } catch { maximized = false; }
    }
    return await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 });
  } finally {
    if (maximized) {
      try { await chrome.windows.update(tab.windowId, { state: prevState || 'normal' }); } catch {}
    }
  }
}

async function captureTargetTab(tabId) {
  let lastReason = '';
  for (let attempt = 1; attempt <= CAPTURE_MAX_ATTEMPTS; attempt++) {
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return null;
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(tabId, { active: true });
      await sleep(attempt === 1 ? 900 : randDelay(900, 1500));
      let dataUrl = await captureFullPageViaDebugger(tabId);
      let mode = 'full-page';
      if (!dataUrl) {
        mode = 'visible';
        dataUrl = await captureVisibleFullWindow(tab, tabId);
      }
      let check = await inspectScreenshotDataUrl(dataUrl);
      if (check && check.ok) {
        if (attempt > 1) log(`Screenshot target berhasil diambil setelah retake (percobaan ${attempt}/${CAPTURE_MAX_ATTEMPTS}).`, 'info');
        return dataUrl;
      }
      if (mode === 'full-page') {
        lastReason = (check && check.reason) || 'gambar full-page tidak valid';
        const fallback = await captureVisibleFullWindow(tab, tabId);
        const fallbackCheck = await inspectScreenshotDataUrl(fallback);
        if (fallbackCheck && fallbackCheck.ok) {
          log(`Screenshot full-page tidak valid (${lastReason}) — memakai tangkapan layar penuh sebagai fallback.`, 'warn');
          return fallback;
        }
        lastReason = (fallbackCheck && fallbackCheck.reason) || lastReason;
      } else {
        lastReason = (check && check.reason) || 'gambar tidak valid';
      }
    } catch (e) {
      lastReason = e && e.message ? e.message : String(e);
    }
    if (attempt < CAPTURE_MAX_ATTEMPTS) {
      log(`Screenshot target gagal/kosong (${lastReason}) — retake otomatis ${attempt}/${CAPTURE_MAX_ATTEMPTS - 1}...`, 'warn');
      await sleep(randDelay(1100, 2000));
    }
  }
  log(`Screenshot target tetap gagal setelah ${CAPTURE_MAX_ATTEMPTS} percobaan (${lastReason || 'tidak diketahui'}).`, 'warn');
  return null;
}

/** Fallback untuk TikTok: navigasi penuh ke URL video bisa ditolak; buka lewat SPA dari halaman explore. */
async function openTikTokViaSpa(tabId, targetUrl) {
  try {
    await chrome.tabs.update(tabId, { url: 'https://www.tiktok.com/explore' });
    await waitForTabLoad(tabId, 24000);
    await sleep(2600);
    if (await isTabErrorPage(tabId)) return false;
    let path = '';
    try {
      const u = new URL(targetUrl);
      path = u.pathname + (u.search || '');
    } catch { return false; }
    if (!path || path === '/') return false;
    await runInTab(tabId, (pathStr) => {
      try {
        const old = document.getElementById('prs-tiktok-spa-link');
        if (old) old.remove();
        const a = document.createElement('a');
        a.id = 'prs-tiktok-spa-link';
        a.href = pathStr;
        a.style.cssText = 'position:fixed;left:8px;top:8px;z-index:2147483647;padding:4px 8px;background:#fff;color:#000;font-size:10px;border:1px solid #000';
        a.textContent = 'open';
        document.body.appendChild(a);
        a.click();
        return true;
      } catch { return false; }
    }, [path]);
    const deadline = now() + 10000;
    while (now() < deadline) {
      await sleep(500);
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const u = tab?.url || '';
      if (u && !/\/explore\/?(\?|$)/.test(u) && /tiktok\.com/i.test(u) && !u.startsWith('chrome-error://')) {
        await sleep(2200);
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^tg:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ''; // tolak javascript:, data:, ftp:, dll.
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(s) || s.includes('/')) return 'https://' + s.replace(/^\/+/, '');
  return '';
}

function telegramWebUrl(raw) {
  try {
    let host = '';
    let pathname = '';
    if (/^tg:\/\//i.test(raw)) {
      const tg = new URL(raw);
      const action = tg.hostname.toLowerCase();
      const domain = tg.searchParams.get('domain');
      const invite = tg.searchParams.get('invite');
      const post = tg.searchParams.get('post');
      let tgaddr;
      if (action === 'join' && invite) tgaddr = 'tg://join?invite=' + encodeURIComponent(invite);
      else if (domain) tgaddr = 'tg://resolve?domain=' + encodeURIComponent(domain) + (post ? '&post=' + encodeURIComponent(post) : '');
      else return '';
      return 'https://web.telegram.org/a/#?tgaddr=' + encodeURIComponent(tgaddr);
    }
    const u = new URL(raw);
    host = u.hostname.toLowerCase();
    pathname = u.pathname;
    if (!['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me'].includes(host)) return raw;
    const segs = pathname.split('/').filter(Boolean);
    if (segs.length === 0) return raw;
    let tgaddr = '';
    if (segs[0] === 'joinchat' && segs[1]) {
      tgaddr = 'tg://join?invite=' + encodeURIComponent(segs[1]);
    } else if (segs[0].startsWith('+')) {
      tgaddr = 'tg://join?invite=' + encodeURIComponent(segs[0].slice(1));
    } else if (segs[0] === 'c') {
      return raw;
    } else if (segs[0] === 's' && segs[1]) {
      tgaddr = 'tg://resolve?domain=' + encodeURIComponent(segs[1]);
    } else {
      const post = segs[1] && /^\d+$/.test(segs[1]) ? segs[1] : '';
      tgaddr = 'tg://resolve?domain=' + encodeURIComponent(segs[0]) + (post ? '&post=' + encodeURIComponent(post) : '');
    }
    return 'https://web.telegram.org/a/#?tgaddr=' + encodeURIComponent(tgaddr);
  } catch { return raw; }
}

function fallbackTargetUrl(task) {
  const net = task.platform;
  const action = task.action;
  let h = String(task.target || '').trim().replace(/^@/, '');
  if (!h) return '';
  if (h.includes('/') || /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(h)) {
    return normalizeHttpUrl(h) || '';
  }
  if (['follow', 'followers', 'subscribe', 'join'].includes(action)) {
    const bases = {
      instagram: 'https://www.instagram.com/', youtube: 'https://www.youtube.com/@',
      tiktok: 'https://www.tiktok.com/@', telegram: 'https://t.me/',
      twitter: 'https://x.com/', github: 'https://github.com/',
      facebook: 'https://www.facebook.com/', threads: 'https://www.threads.net/@',
      pinterest: 'https://www.pinterest.com/', mastodon: 'https://mastodon.social/@',
      max: 'https://web.max.ru/',
    };
    if (bases[net]) return bases[net] + h;
  }
  return '';
}

function resolveTargetUrl(task) {
  let url = normalizeHttpUrl(task.targetUrl) || fallbackTargetUrl(task);
  if (!url) return '';
  if (task.platform === 'telegram') {
    const hk = handlerKind(task.action);
    if (hk === 'join' || hk === 'bot_start') url = telegramWebUrl(url);
  }
  if (task.platform === 'tiktok') {
    // Navigasi penuh ke URL video TikTok tanpa parameter webapp bisa ditolak (ERR_HTTP_RESPONSE_CODE_FAILURE).
    try {
      const u = new URL(url);
      if (/(?:^|\.)tiktok\.com$/i.test(u.hostname) && !u.searchParams.has('is_from_webapp')) {
        u.searchParams.set('is_from_webapp', '1');
        u.searchParams.set('sender_device', 'pc');
        url = u.toString();
      }
    } catch {}
  }
  if (task.platform === 'max') {
    // Link max.ru/... adalah landing page (deep link max://); web app-nya ada di web.max.ru dengan path yang sama.
    try {
      const u = new URL(url);
      if (/(?:^|\.)max\.ru$/i.test(u.hostname) && u.hostname.toLowerCase() !== 'web.max.ru') {
        url = 'https://web.max.ru' + u.pathname + u.search + u.hash;
      }
    } catch {}
  }
  try {
    const parsed = new URL(url);
    if (!/^https?:$/i.test(parsed.protocol)) return '';
    if (!parsed.hostname) return '';
    url = parsed.toString();
  } catch { return ''; }
  return url;
}

// ─── Preflight Login Platform ────────────────────────────────────────────────
function loginHint(net) {
  if (net === 'telegram') return 'Buka https://web.telegram.org/a/ lalu scan QR dari HP (Telegram > Settings > Devices > Add Device). Setelah masuk, klik Mulai bot lagi.';
  if (net === 'instagram') return 'Login ke https://www.instagram.com di browser ego ini.';
  if (net === 'youtube') return 'Login ke akun Google/YouTube di browser ego ini.';
  if (net === 'tiktok') return 'Login ke https://www.tiktok.com di browser ego ini.';
  if (net === 'twitter') return 'Login ke https://x.com di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'github') return 'Login ke https://github.com di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'discord') return 'Login ke https://discord.com/channels/@me di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'mastodon') return 'Login ke https://mastodon.social di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'pinterest') return 'Login ke https://www.pinterest.com di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'facebook') return 'Login ke https://www.facebook.com di browser ego ini, lalu klik Mulai bot lagi.';
  if (net === 'max') return 'Buka https://web.max.ru lalu login (scan QR / nomor HP) di browser ego ini. Setelah masuk, klik Mulai bot lagi.';
  return '';
}

async function preflightCheckInPage(net) {
  try {
    if (net === 'telegram') {
      const appEl = document.querySelector('.chat-list, .messages-container, .MessageList, .composer, [contenteditable="true"], .ChatInfo, .chat-info, .MiddleColumn');
      const loginEl = Array.from(document.querySelectorAll('.Login, .auth-form, [class*="Login" i]')).some(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (loginEl) return 'needs_login';
      if (appEl) return 'ready';
      const txt = (document.body.innerText || '').toLowerCase();
      if (/log in to telegram|qr code|add device|open telegram on your phone/i.test(txt)) return 'needs_login';
      return 'unknown';
    }
    if (net === 'instagram') {
      if (location.pathname.includes('/accounts/login')) return 'needs_login';
      const loginInput = document.querySelector('input[name="username"]');
      const nav = document.querySelector('svg[aria-label="Home" i], a[href="/direct/inbox/"], a[href*="/explore/"], [aria-label="Home"]');
      if (loginInput && !nav) return 'needs_login';
      return nav ? 'ready' : 'unknown';
    }
    if (net === 'youtube') {
      if (location.hostname.includes('accounts.google') || location.pathname.includes('signin')) return 'needs_login';
      const signIn = Array.from(document.querySelectorAll('a,button')).some(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /^(sign in|masuk|log in)$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim());
      });
      const avatar = !!document.querySelector('button[aria-label*="Account" i], button[aria-label*="Akun" i], img[src*="yt3"], ytd-topbar-menu-button-renderer');
      if (signIn && !avatar) return 'needs_login';
      return avatar || !signIn ? 'ready' : 'unknown';
    }
    if (net === 'tiktok') {
      const loginBtn = Array.from(document.querySelectorAll('button,a')).some(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /^(log ?in|sign ?up|masuk|daftar)$/i.test((el.innerText || '').trim());
      });
      const logged = !!document.querySelector('[data-e2e="profile-icon"], [data-e2e="nav-messages"], [data-e2e="inbox-icon"], [data-e2e="upload-icon"]');
      if (loginBtn) return 'needs_login';
      if (logged) return 'ready';
      if (/\/login|\/signup/.test(location.pathname)) return 'needs_login';
      return 'unknown';
    }
    if (net === 'twitter') {
      if (/\/i\/flow\/login|\/login/i.test(location.pathname)) return 'needs_login';
      if (document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"], [data-testid="AppTabBar_Profile_Link"], a[aria-label="Profile"]')) return 'ready';
      const txt = (document.body.innerText || '').slice(0, 1600).toLowerCase();
      if (/sign in to x|join x today|log in to x|sign in to continue|create your account/.test(txt)) return 'needs_login';
      return 'unknown';
    }
    if (net === 'github') {
      if (/^\/login/i.test(location.pathname)) return 'needs_login';
      const meta = document.querySelector('meta[name="user-login"], meta[name="octolytics-dimension-user_login"]');
      if ((meta && meta.content) || document.querySelector('button[aria-label*="Open user navigation menu" i], summary[aria-label*="Open user navigation menu" i], img.avatar-user')) return 'ready';
      const txt = (document.body.innerText || '').slice(0, 1600).toLowerCase();
      if ((/sign in to github|log in to github|sign in\b.*github/.test(txt) && document.querySelector('a[href="/login"], input[name="login"]'))) return 'needs_login';
      return 'unknown';
    }
    if (net === 'discord') {
      if (/^\/(login|register)/i.test(location.pathname)) return 'needs_login';
      const txt = (document.body.innerText || '').slice(0, 1700).toLowerCase();
      const app = document.querySelector('[class*="guilds" i], [data-list-id="guildsnav"], [aria-label*="Servers" i], [aria-label*="Direct Messages" i]');
      if (document.querySelector('input[type="password"]') || ((/welcome back|log in to discord|email or phone number|forgot your password|masuk ke discord/.test(txt)) && !app)) return 'needs_login';
      if (app || /friends|direct messages|add a server/.test(txt)) return 'ready';
      return 'unknown';
    }
    if (net === 'mastodon') {
      if (/^\/auth(\/|$)/i.test(location.pathname)) return 'needs_login';
      if (document.querySelector('input[type="password"]')) return 'needs_login';
      const txt = (document.body.innerText || '').slice(0, 1400).toLowerCase();
      if (/sign in to mastodon|log in to mastodon|masuk ke mastodon/.test(txt) && !document.querySelector('a[href="/home"], a[href*="/notifications"]')) return 'needs_login';
      if (document.querySelector('a[href="/home"], a[href*="/notifications"], a[href*="/messages"]')) return 'ready';
      return 'unknown';
    }
    if (net === 'pinterest') {
      if (/^\/(login|signup)/i.test(location.pathname)) return 'needs_login';
      if (document.querySelector('input[type="password"]')) return 'needs_login';
      if (document.querySelector('[data-test-id="home-tab"], [data-testid="home-tab"], [data-test-id="header-profile"], [data-testid="header-profile"], [aria-label="Beranda"], [aria-label="Home"], [aria-label="Disimpan"], [aria-label="Saved"]')) return 'ready';
      const loginBtn = Array.from(document.querySelectorAll('button,a,[role="button"]')).some(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /^(log in|login|sign up|masuk|daftar)$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim());
      });
      return loginBtn ? 'needs_login' : 'unknown';
    }
    if (net === 'facebook') {
      if (/\/login|\/checkpoint/i.test(location.pathname)) return 'needs_login';
      if (document.querySelector('#email, #pass, input[name="email"], input[name="pass"]')) return 'needs_login';
      const txt = (document.body.innerText || '').slice(0, 1500).toLowerCase();
      if (/log in to facebook|create new account|masuk ke facebook/.test(txt) && !document.querySelector('[role="feed"], [data-pagelet*="Feed" i]')) return 'needs_login';
      if (document.querySelector('[aria-label="Your profile" i], [aria-label="Profil Anda" i], [aria-label="Home" i], [aria-label="Beranda" i], [role="feed"], [data-pagelet*="Feed" i]')) return 'ready';
      return 'unknown';
    }
    if (net === 'max') {
      if (!/(?:^|\.)web\.max\.ru$/i.test(location.hostname)) return 'unknown';
      const txt = (document.body.innerText || '').slice(0, 1800);
      if (/sign in to max|sign in with phone number|scan the qr code|войти в max|войти по номеру|отсканируйте qr/i.test(txt)) return 'needs_login';
      if (txt.trim().length > 30 || document.querySelector('textarea, [contenteditable="true"], [class*="chat" i], [class*="Chat" i]')) return 'ready';
      return 'unknown';
    }
    return 'ready';
  } catch { return 'unknown'; }
}

async function preflightPlatform(net) {
  const urls = {
    instagram: 'https://www.instagram.com/',
    youtube: 'https://www.youtube.com/',
    tiktok: 'https://www.tiktok.com/',
    telegram: 'https://web.telegram.org/a/',
    twitter: 'https://x.com/home',
    github: 'https://github.com/',
    discord: 'https://discord.com/channels/@me',
    mastodon: 'https://mastodon.social/home',
    pinterest: 'https://www.pinterest.com/',
    facebook: 'https://www.facebook.com/',
    max: 'https://web.max.ru/',
  };
  const url = urls[net];
  if (!url) return 'ready';
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url, active: false });
    await waitForTabLoad(tab.id, 22000);
    const waitMs = net === 'max' ? 5500 : ['discord', 'pinterest', 'mastodon', 'twitter'].includes(net) ? 4000 : 2500;
    await sleep(waitMs);
    const res = await runInTab(tab.id, preflightCheckInPage, [net]);
    try { await chrome.tabs.remove(tab.id); } catch {}
    return res || 'unknown';
  } catch (e) {
    if (tab?.id) { try { await chrome.tabs.remove(tab.id); } catch {} }
    return 'error';
  }
}

function updateNetworksFromOverview(overview) {
  if (!overview) return;
  const map = {};
  for (const n of overview.networks || []) {
    if (!n || !n.platform) continue;
    map[n.platform] = { linked: !!n.linked, count: Number(n.count) || 0 };
  }
  STATE.networkCounts = map;
  if (Array.isArray(overview.accounts)) {
    const names = { ...(STATE.accountNames || {}) };
    for (const a of overview.accounts) {
      if (!a || !a.platform || !a.username) continue;
      if (a.state && a.state !== 'ok') continue;
      if (!names[a.platform] || a.current) names[a.platform] = String(a.username);
    }
    STATE.accountNames = names;
  }
  lastOverview = overview;
  lastOverviewAt = now();
}

async function ensurePreflights(overview, id) {
  const PREFLIGHT_NETS = ['instagram', 'youtube', 'tiktok', 'telegram', 'twitter', 'github', 'discord', 'mastodon', 'pinterest', 'facebook', 'max'];
  const nets = (overview.networks || [])
    .filter(n => n && n.linked && isNetworkEnabled(n.platform) && PREFLIGHT_NETS.includes(n.platform) && (Number(n.count) || 0) > 0)
    .map(n => n.platform);
  for (const net of nets) {
    if (!alive(id)) return;
    if ((platformCooldownUntil[net] || 0) > now()) continue;
    const st = STATE.platformStatus[net];
    if (st && st.checkedAt && (now() - st.checkedAt) < 30 * 60 * 1000 && st.status && st.status !== 'error') continue;
    const res = await preflightPlatform(net);
    if (!alive(id)) return;
    STATE.platformStatus[net] = { status: res === 'needs_login' ? 'needs_login' : res === 'ready' ? 'ready' : 'unknown', checkedAt: now(), detail: '' };
    if (res === 'needs_login') {
      const hint = loginHint(net);
      STATE.platformStatus[net].detail = hint;
      applyPlatformCooldown(net, 30 * 60 * 1000, 'needs_login', hint);
      log(`Preflight ${platformName(net)}: belum login di browser. ${hint}`, 'warn');
      notify('prs_login_' + net + '_' + Math.floor(now() / 1800000), `Login ${platformName(net)} Dibutuhkan`, hint);
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
    } else if (res === 'ready') {
      STATE.platformStatus[net] = { status: 'ready', checkedAt: now(), detail: '' };
      log(`Preflight ${platformName(net)}: sesi login siap.`);
    } else {
      STATE.platformStatus[net] = { status: 'unknown', checkedAt: now(), detail: 'status login tidak terdeteksi' };
    }
    broadcastState();
  }
}

function applyPlatformCooldown(net, ms, reason, detail = '') {
  const until = now() + Math.max(1000, ms);
  if ((platformCooldownUntil[net] || 0) < until) {
    platformCooldownUntil[net] = until;
    platformCooldownReason[net] = reason;
  }
  if (reason === 'needs_login') {
    STATE.platformStatus[net] = { status: 'needs_login', checkedAt: now(), detail };
  } else if (reason === 'rate_limit') {
    STATE.platformStatus[net] = { status: 'rate_limited', checkedAt: now(), detail };
  }
  updateBadge();
}

// ─── Trap Skip & API Pause ────────────────────────────────────────────────────
function pruneTrapSkips() {
  for (const [k, v] of Object.entries(trapSkips)) {
    if (!v || v.until <= now()) delete trapSkips[k];
  }
}
function recordTrapSkip(rowId, reason = '') {
  if (!rowId) return;
  pruneTrapSkips();
  const k = String(rowId);
  const raw = String(reason || '');
  const r = raw.toLowerCase();
  const isActionFailure = /aksi gagal|verifikasi|upload bukti|screenshot|exception|menunggu render|unconfirmed|failed|timeout/i.test(raw);
  const isConflict = !isActionFailure && /SLOTS_TAKEN|DRIP_COOLDOWN|ALREADY_CLAIMED|TASK_IN_PROGRESS|COOLDOWN/i.test(raw);
  const isPermanent = !isActionFailure && /MAX_ATTEMPTS|NO_COMMENTS|OWN_ORDER|NOT_FOUND|NOT_MAIN_ACCOUNT|belum didukung|invalid_start_data|link target kosong|link tidak valid|HTTP (?:400|401|403|404|410|451)|halaman target (?:tidak dapat dibuka|gagal dimuat)|teks komentar kosong|tidak ditemukan/i.test(raw);
  const prev = trapSkips[k];
  const count = Math.min(10, (prev?.count || 0) + 1);
  let ttl;
  if (/invalid_link|link (task )?tidak valid|dialihkan ke beranda|channel tidak ditemukan/i.test(raw)) {
    // Link task mati/dialihkan: cek ulang 1 jam sekali; di antara itu dilewati agar bot lanjut task lain.
    ttl = 60 * 60 * 1000;
  } else if (isConflict) {
    ttl = [2, 5, 10][Math.min(2, count - 1)] * 60 * 1000;
  } else if (/captcha/i.test(raw)) {
    // Quest/aksi yang memicu captcha dihindari 24 jam agar tidak mengulang captcha yang sama.
    ttl = 24 * 60 * 60 * 1000;
  } else if (isPermanent) {
    ttl = 8 * 60 * 60 * 1000;
  } else {
    // Kegagalan aksi/verifikasi: makin sering gagal, makin lama task dihindari (15m, 1j, 6j, 24j).
    ttl = [15, 60, 360, 1440][Math.min(3, count - 1)] * 60 * 1000;
  }
  trapSkips[k] = { count, until: now() + ttl, reason: raw.slice(0, 80) };
  const keys = Object.keys(trapSkips);
  if (keys.length > 600) {
    keys.sort((a, b) => (trapSkips[a]?.until || 0) - (trapSkips[b]?.until || 0));
    for (const kk of keys.slice(0, keys.length - 600)) delete trapSkips[kk];
  }
  put({ trapSkips }).catch(() => {});
  return count;
}
function isTrapSkipped(rowId) {
  const k = String(rowId);
  const v = trapSkips[k];
  if (!v) return false;
  if (v.until <= now()) { delete trapSkips[k]; return false; }
  return true;
}

// Trap tingkat TARGET+AKSI: bila aksi ke target tertentu gagal, semua row lain dengan target yang sama
// (mis. beberapa order Join MAX Channel / Reply X untuk postingan yang sama) ikut dilewati sementara.
function trapTargetKey(net, action, rawTarget) {
  const tk = normalizeTargetKey(rawTarget);
  if (!tk) return '';
  const netKey = canonicalNetKey(net) || 'other';
  const actKey = handlerKind(action) || String(action || '').toLowerCase();
  return `tgt:${netKey}:${actKey}:${tk}`;
}
function isTargetTrapSkipped(net, action, rawTarget) {
  const k = trapTargetKey(net, action, rawTarget);
  return k ? isTrapSkipped(k) : false;
}
function recordTargetTrap(net, action, rawTarget, reason = '') {
  const k = trapTargetKey(net, action, rawTarget);
  if (!k) return 0;
  return recordTrapSkip(k, reason);
}

// ─── Circuit Breaker Aksi (gagal UI berulang) ────────────────────────────────
// Bila aksi yang sama (mis. MAX join / X comment) gagal not_found/failed beberapa kali berturut-turut,
// jenis aksi itu dijeda sementara (60m → 3j → 6j) alih-alih membakar puluhan task.
const ACTION_BREAKER_THRESHOLD = 4;
const ACTION_BREAKER_WINDOW_MS = 20 * 60 * 1000;
function actionBreakerKey(net, action) {
  return `${canonicalNetKey(net) || 'other'}:${handlerKind(action) || String(action || '').toLowerCase()}`;
}
function pruneActionBreakers() {
  // Simpan riwayat breaker yang sudah kedaluwarsa selama 12 jam untuk menentukan jeda bertingkat
  // (60m → 3j → 6j), buang hanya yang sudah lama.
  for (const [k, v] of Object.entries(actionBreakerUntil)) {
    if (!v) { delete actionBreakerUntil[k]; continue; }
    const last = Number(v.lastTripAt) || Number(v.until) || 0;
    if (now() - last > 12 * HOUR_MS) delete actionBreakerUntil[k];
  }
}
function isActionBreakerPaused(net, action, ts = now()) {
  const k = actionBreakerKey(net, action);
  const v = actionBreakerUntil[k];
  if (!v) return false;
  return Number(v.until) > ts;
}
function recordActionSuccess(net, action) {
  const k = actionBreakerKey(net, action);
  if (actionFailStreak[k]) delete actionFailStreak[k];
}
function recordActionFailure(net, action, status = 'failed', detail = '') {
  const st = String(status || '').toLowerCase();
  // Hanya kegagalan UI/aksi berulang (bukan login/limit/captcha) yang dihitung.
  if (!['not_found', 'failed', 'unconfirmed'].includes(st)) return;
  const netKey = canonicalNetKey(net) || 'other';
  const actKey = handlerKind(action) || String(action || '').toLowerCase();
  const k = `${netKey}:${actKey}`;
  const ts = now();
  const cur = actionFailStreak[k];
  if (!cur || ts - (Number(cur.firstAt) || 0) > ACTION_BREAKER_WINDOW_MS) {
    actionFailStreak[k] = { count: 0, firstAt: ts, lastAt: ts, reason: '' };
  }
  const streak = actionFailStreak[k];
  streak.count = (Number(streak.count) || 0) + 1;
  streak.lastAt = ts;
  streak.reason = `${st}${detail ? ' · ' + String(detail).slice(0, 120) : ''}`;
  if (streak.count < ACTION_BREAKER_THRESHOLD) return;
  pruneActionBreakers();
  const prev = actionBreakerUntil[k];
  const trips = prev ? Math.min(2, (Number(prev.trips) || 0)) : 0;
  const mins = [60, 180, 360][Math.min(2, trips)];
  actionBreakerUntil[k] = {
    until: ts + mins * 60000,
    trips: trips + 1,
    lastTripAt: ts,
    reason: streak.reason,
    count: streak.count,
  };
  delete actionFailStreak[k];
  put({ actionBreakerUntil }).catch(() => {});
  const label = `${platformName(netKey)} ${actKey}`;
  const msg = `Aksi ${label} gagal ${ACTION_BREAKER_THRESHOLD}x berturut-turut (${streak.reason}) — jenis task ini dijeda ${mins} menit agar tidak boros, akan dicoba lagi otomatis.`;
  log(msg, 'warn');
  notify('breaker_' + k.replace(/[^a-z0-9]+/gi, '_') + '_' + Math.floor(ts / 600000), `Tuntasin: ${platformName(netKey)} ${actKey} Dijeda`, msg);
  telegramEvent(`⏸️ <b>Jeda otomatis</b>\n${telegramHtml(msg)}`);
}

// Paksa breaker aksi aktif sekarang (mis. TikTok menampilkan Following palsu = akun dibatasi/limit follow)
// agar task sejenis tidak terus diambil lalu dibatalkan satu per satu.
function forceActionBreaker(net, action, reason = '') {
  const netKey = canonicalNetKey(net) || 'other';
  const actKey = handlerKind(action) || String(action || '').toLowerCase();
  const k = `${netKey}:${actKey}`;
  const ts = now();
  pruneActionBreakers();
  const prev = actionBreakerUntil[k];
  const trips = prev ? Math.min(2, Number(prev.trips) || 0) : 0;
  const mins = [60, 180, 360][trips];
  actionBreakerUntil[k] = {
    until: ts + mins * 60000,
    trips: trips + 1,
    lastTripAt: ts,
    reason: String(reason || '').slice(0, 160),
    count: ACTION_BREAKER_THRESHOLD,
  };
  delete actionFailStreak[k];
  put({ actionBreakerUntil }).catch(() => {});
  const label = `${platformName(netKey)} ${actKey}`;
  const msg = `Aksi ${label} dijeda ${mins} menit: ${reason || 'pembatasan akun terdeteksi'} — task lain tetap jalan.`;
  log(msg, 'warn');
  notify('breaker_' + k.replace(/[^a-z0-9]+/gi, '_') + '_' + Math.floor(ts / 600000), `Tuntasin: ${platformName(netKey)} ${actKey} Dijeda`, msg);
  telegramEvent(`⏸️ <b>Jeda otomatis</b>\n${telegramHtml(msg)}`);
  return mins;
}

// ─── Circuit Breaker Penolakan Komentar (dari PR.Social rejected orders) ─────
// Komentar yang "tidak dapat dikonfirmasi PR.Social" bukan kegagalan UI; kalau beruntun
// di satu platform, hentikan sementara semua aksi komentar di platform itu (6 jam lalu 12 jam).
const COMMENT_REJECT_BREAKER_THRESHOLD = 2;
const COMMENT_REJECT_BREAKER_WINDOW_MS = 6 * 60 * 60 * 1000;
function isCommentNotConfirmedReason(reason) {
  return /komentar tidak dapat dikonfirmasi|tindakan\/komentar tidak ditemukan|komentar anda tidak ditemukan|comment not (?:found|confirmed)|could not confirm your comment/i.test(String(reason || ''));
}
function isRejectedCommentNotConfirmed(entry) {
  return !!entry && isCommentAction(entry.action) && isCommentNotConfirmedReason(entry.reason || entry.closedReason);
}
function noteCommentRejectionBreaker(entry, ts = now()) {
  if (!entry || !isCommentAction(entry.action) || !isCommentNotConfirmedReason(entry.reason)) return false;
  const net = canonicalNetKey(entry.platform) || String(entry.platform || '').toLowerCase();
  if (!net) return false;
  const list = (Array.isArray(rejectionTracker.failedOrders) ? rejectionTracker.failedOrders : []).filter(e => e
    && (canonicalNetKey(e.platform) || String(e.platform || '').toLowerCase()) === net
    && isCommentAction(e.action)
    && isCommentNotConfirmedReason(e.reason)
    && Math.abs(ts - (Number(e.rejectedAt) || 0)) <= COMMENT_REJECT_BREAKER_WINDOW_MS);
  if (list.length < COMMENT_REJECT_BREAKER_THRESHOLD) return false;
  if (isActionBreakerPaused(net, 'comment', ts)) return false;
  pruneActionBreakers();
  const key = actionBreakerKey(net, 'comment');
  const prev = actionBreakerUntil[key];
  const trips = prev ? Math.min(1, Number(prev.trips) || 0) : 0;
  const mins = [360, 720][trips];
  actionBreakerUntil[key] = {
    until: ts + mins * 60000,
    trips: trips + 1,
    lastTripAt: ts,
    reason: `penolakan komentar beruntun (${list.length}x dalam 6 jam): ${String(entry.reason || '').slice(0, 100)}`,
    count: list.length,
  };
  put({ actionBreakerUntil }).catch(() => {});
  const msg = `Komentar ${platformName(net)} ditolak PR.Social ${list.length}x dalam <6 jam — semua aksi komentar ${platformName(net)} dijeda ${mins / 60} jam (task lain tetap jalan).`;
  log(msg, 'warn');
  notify('comment_breaker_' + net + '_' + Math.floor(ts / 600000), `Tuntasin: Komentar ${platformName(net)} Dijeda`, msg);
  return true;
}

// ─── Circuit Breaker Penolakan Like (dari PR.Social rejected orders) ─────────
// Banyak like TikTok ditolak "Like tidak dapat dikonfirmasi" walau UI sempat berubah.
// Bila >=2 like platform yang sama ditolak dalam 6 jam, jeda semua aksi like platform itu (6j lalu 12j).
const LIKE_REJECT_BREAKER_THRESHOLD = 2;
const LIKE_REJECT_BREAKER_WINDOW_MS = 6 * 60 * 60 * 1000;
function isLikeNotConfirmedReason(reason) {
  return /like tidak dapat dikonfirmasi|like not confirmed|could not find your like|could not confirm your like/i.test(String(reason || ''));
}
function isRejectedLikeNotConfirmed(entry) {
  return !!entry && actionKind(entry.action) === 'like' && isLikeNotConfirmedReason(entry.reason || entry.closedReason);
}
function noteLikeRejectionBreaker(entry, ts = now()) {
  if (!entry || actionKind(entry.action) !== 'like' || !isLikeNotConfirmedReason(entry.reason)) return false;
  const net = canonicalNetKey(entry.platform) || String(entry.platform || '').toLowerCase();
  if (!net) return false;
  const list = (Array.isArray(rejectionTracker.failedOrders) ? rejectionTracker.failedOrders : []).filter(e => e
    && (canonicalNetKey(e.platform) || String(e.platform || '').toLowerCase()) === net
    && actionKind(e.action) === 'like'
    && isLikeNotConfirmedReason(e.reason)
    && Math.abs(ts - (Number(e.rejectedAt) || 0)) <= LIKE_REJECT_BREAKER_WINDOW_MS);
  if (list.length < LIKE_REJECT_BREAKER_THRESHOLD) return false;
  if (isActionBreakerPaused(net, 'like', ts)) return false;
  pruneActionBreakers();
  const key = actionBreakerKey(net, 'like');
  const prev = actionBreakerUntil[key];
  const trips = prev ? Math.min(1, Number(prev.trips) || 0) : 0;
  const mins = [360, 720][trips];
  actionBreakerUntil[key] = {
    until: ts + mins * 60000,
    trips: trips + 1,
    lastTripAt: ts,
    reason: `penolakan like beruntun (${list.length}x dalam 6 jam): ${String(entry.reason || '').slice(0, 100)}`,
    count: list.length,
  };
  put({ actionBreakerUntil }).catch(() => {});
  const msg = `Like ${platformName(net)} ditolak PR.Social ${list.length}x dalam <6 jam — semua aksi like ${platformName(net)} dijeda ${mins / 60} jam (task lain tetap jalan).`;
  log(msg, 'warn');
  notify('like_breaker_' + net + '_' + Math.floor(ts / 600000), `Tuntasin: Like ${platformName(net)} Dijeda`, msg);
  return true;
}

function pruneApiPauses() {
  for (const [k, until] of Object.entries(apiPauses)) {
    if (!until || until <= now()) delete apiPauses[k];
  }
}
function pauseApiKey(key, ms) {
  apiPauses[key] = Math.max(apiPauses[key] || 0, now() + Math.max(1000, ms));
  put({ apiPauses }).catch(() => {});
}
function isApiPaused(net, action) {
  pruneApiPauses();
  const k = `${net}:${action}`;
  return (apiPauses[k] || 0) > now();
}

function isFeedHourlyPaused(net, action, feed) {
  const nowTs = now();
  const base = (feed && feed.fetchedAt) || nowTs;
  for (const p of (feed?.hourly || [])) {
    if (!p || p.platform !== net) continue;
    if (p.action && p.action !== action) continue;
    const until = base + (Number(p.retry_min) || 60) * 60000;
    if (nowTs < until) return true;
  }
  for (const p of (feed?.netPaused || [])) {
    if (!p || p.platform !== net) continue;
    const until = Date.parse(p.until || '');
    if (Number.isFinite(until) && until > nowTs) return true;
  }
  return false;
}

// ─── Pemilihan Task ───────────────────────────────────────────────────────────
function chooseTaskRow(rows, ctx) {
  const nowTs = now();
  const linked = ctx.linked;
  const feed = ctx.feed || {};
  const reasons = { locked: 0, platOff: 0, bucketOff: 0, paused: 0, breaker: 0, trap: 0, pace: 0, dup: 0, unsupported: 0, left: 0, minReward: 0, cool: 0 };
  let highestBelowMin = 0;
  const eligible = [];
  const hvOn = !!highValueEnabled;
  const hvMin = Math.max(0, Number(highValueMin) || 0);
  let hvCount = 0, hvTotal = 0;
  const retryTargets = Array.isArray(rejectionTracker.retryTargets) ? rejectionTracker.retryTargets : [];
  const retryForRow = (row, net, action) => {
    if (retryTargets.length === 0) return null;
    const key = normalizeTargetKey(row.target);
    if (!key) return null;
    return retryTargets.find(rt =>
      rt && rt.platform === net && rt.action === action &&
      normalizeTargetKey(rt.target) === key &&
      (Number(rt.attempts) || 0) < 2 &&
      !(rt.pendingOrderId && (nowTs - (Number(rt.startedAt) || Number(rt.at) || 0)) < 12 * HOUR_MS) &&
      (nowTs - (Number(rt.at) || 0)) < 2 * DAY_MS
    ) || null;
  };

  for (const row of rows || []) {
    if (!row || row.id == null) continue;
    const net = String(row.platform || '').toLowerCase();
    const action = String(row.action || '').toLowerCase();
    const reward = Number(row.reward) || 0;
    // Deteksi tugas bernilai besar (nominal >= ambang) untuk ringkasan popup/log.
    if (hvOn && reward >= hvMin && Number(row.left) > 0 && linked.has(net) && isNetworkEnabled(net)
        && isSupportedAction(net, action) && !isTrapSkipped(row.id) && !isTargetTrapSkipped(net, action, row.target)) {
      hvCount++;
      hvTotal += reward;
    }
    if (!linked.has(net)) { reasons.locked++; continue; }
    if (!isNetworkEnabled(net)) { reasons.platOff++; continue; }
    if ((platformCooldownUntil[net] || 0) > nowTs) { reasons.cool++; continue; }
    if (netPacingUntilFor(net) > nowTs) { reasons.pace++; continue; }
    if (Number(row.left) <= 0) { reasons.left++; continue; }
    if (isTrapSkipped(row.id)) { reasons.trap++; continue; }
    if (isTargetTrapSkipped(net, action, row.target)) { reasons.trap++; continue; }
    const retryEntry = retryForRow(row, net, action);
    // Target yang sama sudah dikerjakan platform lain (FoxiGrow/TurboAbonnes) → jangan aksi ganda.
    if (!retryEntry && targetRecentlyActed(net, action, row.target, nowTs, 'prs')) { reasons.dup++; continue; }
    if (isActionBreakerPaused(net, action, nowTs) || (actionKind(action) === 'like' && isActionBreakerPaused(net, 'like', nowTs))) { reasons.breaker++; continue; }
    if (isApiPaused(net, action) || isFeedHourlyPaused(net, action, feed)) { reasons.paused++; continue; }
    const bucket = bucketOfAction(action);
    if (!slotAllowed(platformKeyForTask(net), bucket)) { reasons.bucketOff++; continue; }
    if (!isPacingReady(platformKeyForTask(net), bucket)) { reasons.pace++; continue; }
    if (!isSupportedAction(net, action)) {
      reasons.unsupported++;
      if (!filterWarned.has(`${net}:${action}`)) {
        filterWarned.add(`${net}:${action}`);
        log(`Jenis task ${action} di ${platformName(net)} belum didukung handler — dilewati.`);
      }
      continue;
    }
    if (minRewardEnabled && reward < minRewardValue) {
      reasons.minReward++;
      if (reward > highestBelowMin) highestBelowMin = reward;
      continue;
    }
    eligible.push({ row, reward, retry: retryEntry, highValue: hvOn && reward >= hvMin });
  }

  if (!STATE.highValue) STATE.highValue = { prs: null, foxi: null, turbo: null };
  STATE.highValue.prs = hvOn
    ? { at: nowTs, threshold: hvMin, count: hvCount, total: Number(hvTotal.toFixed(4)), currency: 'USD' }
    : null;

  if (eligible.length === 0) {
    if (reasons.minReward > 0) {
      return { status: 'below_min', highest: highestBelowMin, reasons };
    }
    const parts = [];
    if (reasons.locked) parts.push(`${reasons.locked} terkunci`);
    if (reasons.platOff) parts.push(`${reasons.platOff} platform nonaktif`);
    if (reasons.bucketOff) parts.push(`${reasons.bucketOff} jenis task nonaktif/kuota`);
    if (reasons.paused) parts.push(`${reasons.paused} dalam jeda`);
    if (reasons.breaker) parts.push(`${reasons.breaker} jenis aksi dijeda otomatis`);
    if (reasons.pace) parts.push(`${reasons.pace} menunggu jeda antar aksi`);
    if (reasons.dup) parts.push(`${reasons.dup} target sudah dikerjakan mode lain`);
    if (reasons.trap) parts.push(`${reasons.trap} dilewati sementara`);
    if (reasons.unsupported) parts.push(`${reasons.unsupported} belum didukung`);
    if (reasons.cool) parts.push(`${reasons.cool} cooldown`);
    return { status: 'none', summary: parts.join(', ') || 'daftar kosong', reasons };
  }

  eligible.sort((a, b) => {
    // Prioritas nilai besar (opsional): task >= ambang didahulukan; sesama nilai besar diurut nominal terbesar.
    const ha = a.highValue ? 0 : 1;
    const hb = b.highValue ? 0 : 1;
    if (ha !== hb) return ha - hb;
    const ra = a.retry ? 0 : 1;
    const rb = b.retry ? 0 : 1;
    const rd = (Number(b.reward) || 0) - (Number(a.reward) || 0);
    const idc = String(a.row.id).localeCompare(String(b.row.id));
    if (a.highValue) return rd || (ra - rb) || idc;
    if (ra !== rb) return ra - rb;
    return rd || idc;
  });
  return { status: 'selected', row: eligible[0].row, retry: eligible[0].retry || null, highValue: !!eligible[0].highValue };
}

function linkedSetFromOverview(overview) {
  const set = new Set();
  for (const n of overview?.networks || []) {
    if (n && n.linked) set.add(String(n.platform).toLowerCase());
  }
  return set;
}

function pickAccountFor(overview, platform) {
  const accounts = (overview?.accounts || []).filter(a => a && a.platform === platform && (!a.state || a.state === 'ok'));
  if (accounts.length === 0) return null;
  return accounts.find(a => a.current) || accounts[0];
}

// ─── Memetakan Task dari API ──────────────────────────────────────────────────
function mapStartTask(row, d, siteKinds) {
  const given = d && d.given ? d.given : null;
  const id = String((given && given.id) || row.id);
  const platform = String((given && given.platform) || row.platform || '').toLowerCase();
  const action = String((given && given.action) || row.action || '').toLowerCase();
  const label = (given && given.label) || row.label || `${action} ${platformName(platform)}`;
  const reward = Number((given && given.reward) ?? row.reward ?? 0);
  const target = (given && given.target) || row.target || '';
  const targetUrl = (d && d.task && d.task.target_url) || '';
  const comment = (d && d.completion && d.completion.assigned_comment) || d.comment || '';
  const expiresInSec = Number(d.expires_in_sec || 0);
  const submitAfterSec = Number(d.submit_after_sec || 0);
  const apiCheck = !!d.api_check_enabled || !!(siteKinds && siteKinds[platform + ':' + action]);
  return {
    id, platform, action, label, reward, target, targetUrl, comment, apiCheck,
    expiresAt: expiresInSec > 0 ? now() + expiresInSec * 1000 : 0,
    submitAfterAt: submitAfterSec > 0 ? now() + submitAfterSec * 1000 : 0,
    waitSeconds: actionWaitSeconds(action, label),
    yt: (given && given.yt) || (d && d.watch) || row.yt || null,
    resumed: false,
  };
}

function mapActiveTask(a, siteKinds) {
  if (!a) return null;
  const id = String(a.order_id ?? a.id ?? '');
  const platform = String(a.platform || '').toLowerCase();
  const action = String(a.action || '').toLowerCase();
  if (!id || !platform) return null;
  const heldUntil = a.held_until ? Date.parse(a.held_until) : 0;
  const sendAfter = a.send_after ? Date.parse(a.send_after) : 0;
  const apiCheck = !!a.site_check || !!(siteKinds && siteKinds[platform + ':' + action]);
  return {
    id, platform, action,
    label: a.label || `${action} ${platformName(platform)}`,
    reward: Number(a.reward || 0),
    target: a.target || '',
    targetUrl: a.target_url || '',
    comment: a.comment || '',
    apiCheck,
    expiresAt: Number.isFinite(heldUntil) ? heldUntil : 0,
    submitAfterAt: Number.isFinite(sendAfter) ? sendAfter : 0,
    waitSeconds: actionWaitSeconds(action, a.label || ''),
    yt: a.watch || null,
    resumed: true,
    checking: !!a.checking,
    account: a.account || '',
  };
}

// ─── API Aksi Task ────────────────────────────────────────────────────────────
async function cancelTaskApi(orderId) {
  try {
    return await prApi('POST', `/api/tasks/${encodeURIComponent(orderId)}/cancel`, {});
  } catch { return null; }
}

async function submitProof(orderId, dataUrl) {
  const prTabId = await ensurePrTab();
  if (!prTabId) return { httpOk: false, status: 0, data: null, error: 'no_pr_tab' };
  return await runInTab(prTabId, submitProofInPage, [{
    orderId, dataUrl, filename: `proof_${orderId}_${Date.now()}.jpg`,
  }]);
}

// ─── Penanganan Limit, Pembatasan Aktivitas & Login ─────────────────────────
function parseWaitSecondsFromText(text) {
  const s = String(text || '');
  const m = /(?:wait(?:\s+of)?|try again in|coba lagi dalam|tunggu)\s+(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(s)
    || /(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(s);
  if (!m) return 0;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const u = m[2].toLowerCase();
  let sec = n;
  if (/^(hour|hours|jam)/.test(u)) sec = n * 3600;
  else if (/^(minute|minutes|min|mins|menit)/.test(u)) sec = n * 60;
  return Math.min(86400, sec);
}

function isCaptchaLikeText(text) {
  return /captcha|verify (?:that )?you are human|verifikasi bahwa anda manusia|complete the captcha|selesaikan captcha|security check|are you a robot|confirmation you are human|confirm you.?re not a bot|not a bot|drag the slider|fit the puzzle|verify to continue|turnstile|challenge/i.test(String(text || ''));
}

// Menjeda SATU platform (default 60–72 menit; berulang dalam 24 jam: 2x–4x; ikut waitSec bila disebut).
// Platform lain tetap berjalan. Bila >= 3 platform berbeda dibatasi dalam 30 menit → jeda total (safety).
async function applyRestrictionPause(platform, detail = '', waitSec = null) {
  const net = String(platform || '').toLowerCase() || 'other';
  const ts = now();
  const prev = (platformRestrictionLog[net] || []).filter(t => Number.isFinite(Number(t)) && ts - Number(t) < DAY_MS).map(Number);
  const repeatCount = prev.length;
  let waitS = Number(waitSec) || 0;
  if (!waitS && detail) waitS = parseWaitSecondsFromText(detail) || 0;
  const baseMs = 60 * 60 * 1000 + Math.floor(Math.random() * 12 * 60 * 1000); // 60–72 menit
  let ms = baseMs * Math.min(4, Math.pow(2, Math.min(repeatCount, 2)));        // 1x, 2x, 4x (~4–4.8 jam)
  if (waitS > 0) ms = Math.max(ms, Math.min(24 * 3600 * 1000, waitS * 1000 + 5000));
  const existingUntil = platformCooldownUntil[net] || 0;
  const until = Math.max(existingUntil, ts + ms);
  const effMs = Math.max(1000, until - ts);
  platformRestrictionLog[net] = prev.concat(ts).slice(-6);
  platformSlowdownUntil[net] = Math.max(platformSlowdownUntil[net] || 0, ts + DAY_MS);
  applyPlatformCooldown(net, effMs, 'rate_limit', detail || 'Pembatasan aktivitas terdeteksi');
  if (net === 'instagram') {
    STATE.igFollowLimitUntil = Math.max(STATE.igFollowLimitUntil || 0, until);
    STATE.followCooldownReason = 'ig_warning';
    put({ followCooldownUntil: STATE.igFollowLimitUntil, followCooldownReason: 'ig_warning' }).catch(() => {});
  }
  const mins = Math.max(1, Math.round(effMs / 60000));
  const repeatTxt = repeatCount > 0 ? ' (berulang dalam 24 jam → jeda diperpanjang)' : '';
  STATE.lastError = `Pembatasan aktivitas ${platformName(net)} terdeteksi${detail ? ' (' + String(detail).slice(0, 140) + ')' : ''}. ${platformName(net)} dijeda ${mins} menit${repeatTxt}; jaringan lain tetap jalan.`;
  log(STATE.lastError, 'warn');
  notify('prs_limit_' + net + '_' + Math.floor(ts / 60000), `Pembatasan ${platformName(net)} Terdeteksi`, `Bot menjeda ${platformName(net)} ${mins} menit. Jaringan lain tetap berjalan.`);
  recentGlobalRestrictions = (recentGlobalRestrictions || []).filter(e => e && ts - e.at < 30 * 60 * 1000);
  if (!recentGlobalRestrictions.some(e => e.net === net)) recentGlobalRestrictions.push({ net, at: ts });
  await put({ platformCooldowns: platformCooldownUntil, platformRestrictionLog, platformSlowdownUntil }).catch(() => {});
  broadcastState();
  if (recentGlobalRestrictions.length >= 3 && STATE.running) {
    const nets = recentGlobalRestrictions.map(e => platformName(e.net)).join(', ');
    const globalMs = Math.max(effMs, 60 * 60 * 1000);
    recentGlobalRestrictions = [];
    await enterCooldownPause('safety', ts + globalMs, `Pembatasan aktivitas terdeteksi di ${nets} dalam 30 menit — bot dijeda total ${Math.round(globalMs / 60000)} menit untuk keamanan akun.`);
  }
  return { until, ms: effMs, repeatCount };
}

async function handlePlatformRateLimit(platform, detail = '', orderId = '', waitSec = null) {
  if (limitHandling) return;
  limitHandling = true;
  try {
    const already = (platformCooldownUntil[platform] || 0) > now() + 5000;
    if (!already) {
      await applyRestrictionPause(platform, detail || 'Limit terdeteksi', waitSec);
    }
    const activeId = orderId || (STATE.currentTask ? STATE.currentTask.id : '');
    if (activeId) {
      if (STATE.currentTask && String(STATE.currentTask.id) === String(activeId)) STATE.currentTask.aborted = true;
      await cancelTaskApi(activeId);
      await closeTargetTab();
    }
    broadcastState();
  } finally {
    limitHandling = false;
  }
}

// ─── PR.Social: metadata tonton YouTube (row.yt / start.watch) ───────────────
// Tugas YouTube "Watch the video → Subscribe → We check the subscription" memakai
// alur resmi: POST /api/tasks/{id}/watch-open → buka video & tonton watch_sec →
// aksi (subscribe/like/dll) → api-check (too_fast + watch = ulangi sesuai sisa waktu).
function prParseTimeMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string' && raw.trim()) {
    const p = Date.parse(raw);
    if (Number.isFinite(p)) return p;
  }
  return 0;
}
function prYtWatchSec(w) {
  const n = Number(w && w.watch_sec);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(1800, Math.round(n))) : 60;
}
function prYtWatchEnd(w) {
  const start = prParseTimeMs(w && w.opened_at);
  return start ? start + prYtWatchSec(w) * 1000 : 0;
}
function prYtWatchUrl(task, watch) {
  const w = watch || {};
  const raw = [w.url, w.video_url, w.videoUrl, task && task.targetUrl].map(v => String(v || '').trim()).filter(Boolean);
  for (const c of raw) {
    let u = c;
    if (u.startsWith('//')) u = 'https:' + u;
    if (/^https?:\/\//i.test(u)) return u;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(u)) return 'https://' + u;
  }
  if (w.video_id) return 'https://www.youtube.com/watch?v=' + encodeURIComponent(String(w.video_id));
  return '';
}
async function prYtWatchOpen(orderId, task) {
  const r = await prApi('POST', `/api/tasks/${encodeURIComponent(orderId)}/watch-open`, {});
  if (r.ok && r.data && r.data.watch && typeof r.data.watch === 'object') {
    task.yt = Object.assign({}, task.yt || {}, r.data.watch);
    return { ok: true, watch: task.yt, r };
  }
  return { ok: false, r };
}
function prYtWatchRemainingSec(watch) {
  const w = watch || {};
  const end = prYtWatchEnd(w);
  const sec = end ? Math.ceil((end - now()) / 1000) : prYtWatchSec(w);
  // buffer 2 dtk agar server menganggap waktu tonton lunas
  return Math.max(0, Math.min(1800, sec + 2));
}
function prYtWatchParams(url, waitSec, orderId = '', task = null) {
  return {
    platform: 'youtube', action: 'view', kind: 'view', target: '', url: url || '',
    comment: '', account: '', waitSeconds: waitSec, apiCheck: false, taskId: orderId || '',
  };
}

// ─── Siklus Task ──────────────────────────────────────────────────────────────
async function processTask(task, row, resumed, id) {
  if (!alive(id)) return;
  const orderId = String(task.id);
  const platform = task.platform;
  const action = task.action;
  const bucket = bucketOfAction(action);
  const hk = handlerKind(action);
  const label = task.label || `${action} ${platformName(platform)}`;
  const reward = Number(task.reward) || 0;
  const isAborted = () => !alive(id) || (STATE.currentTask && String(STATE.currentTask.id) === orderId && STATE.currentTask.aborted);

  STATE.currentTask = {
    id: orderId, platform, action, label, reward, bucket,
    stage: 'starting', startedAt: now(), aborted: false,
  };
  STATE.currentTaskMode = 'prs';
  broadcastState();

  log(`${resumed ? 'Melanjutkan task in-progress' : 'Mengambil task'}: ${label} · $${reward.toFixed(4)}`);
  let targetUrl = resolveTargetUrl(task);

  const cleanup = async (opts = {}) => {
    if (opts.cancel) {
      const reason = opts.reason || 'gagal';
      log(`Membatalkan task ${label} di PR.Social (${reason})...`, 'warn');
      await cancelTaskApi(orderId);
      releaseRetryPending(orderId);
      releaseFailedOrderAfterAbort(orderId, reason);
      // Butuh login/captcha manual bukan salah task; yt_before ditutup tanpa penalti; jangan skip selamanya.
      if (!/butuh login|butuh manual|captcha|verifikasi manual|tanpa penalti/i.test(reason)) {
        if (row && row.id) recordTrapSkip(row.id, reason);
        recordTargetTrap(platform, action, targetUrl || (task && task.target) || '', reason);
      }
    }
    await closeTargetTab();
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
  };

  if (!isSupportedAction(platform, action)) {
    STATE.skippedCount++;
    log(`Task ${label} belum didukung handler (${platform}/${action}). Membatalkan...`, 'warn');
    if (task.apiCheck) {
      // auto-check task yang belum didukung: batalkan agar tidak macet
    }
    await cleanup({ cancel: true, reason: 'aksi belum didukung' });
    return;
  }

  // Tugas YouTube dengan metadata tonton (row.yt / start.watch): panggil watch-open dulu
  // (timer tonton server mulai), pakai URL video dari watch, baru buka tab target.
  let ytWatch = (platform === 'youtube' && task.yt && typeof task.yt === 'object') ? task.yt : null;
  if (ytWatch) {
    if (!ytWatch.opened_at || !ytWatch.video_id) {
      const wo = await prYtWatchOpen(orderId, task);
      if (wo.ok) {
        ytWatch = wo.watch;
      } else {
        const wr = wo.r || {};
        if (wr.status === 401 || wr.code === 'NO_SESSION' || wr.htmlResponse) {
          await handleSessionExpired();
          await cleanup({ cancel: false });
          return;
        }
        log(`watch-open ${label} gagal (${wr.code || wr.status || 'error'}) — lanjut dengan data tonton yang ada.`, 'warn');
      }
    }
    const watchUrl = prYtWatchUrl(task, ytWatch);
    if (watchUrl) targetUrl = watchUrl;
  }

  if (!targetUrl) {
    STATE.skippedCount++;
    log(`Link target tidak valid/kosong untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
    await cleanup({ cancel: true, reason: 'link target kosong' });
    return;
  }
  if (isCommentAction(action) && !String(task.comment || '').trim()) {
    // Server tidak memberi teks komentar → pakai database komentar positif (min 5 kata, acak).
    task.comment = pickPositiveComment({ minWords: 5 });
    log(`Teks komentar PR.Social kosong — memakai komentar positif acak (${commentWordCount(task.comment)} kata): "${task.comment}".`, 'info');
  }
  if (task.expiresAt && task.expiresAt <= now() + 3000) {
    await cleanup({ cancel: true, reason: 'waktu task habis' });
    return;
  }

  // ── Buka halaman target ──────────────────────────────────────────────────
  STATE.phase = 'opening_instagram';
  if (STATE.currentTask) STATE.currentTask.stage = 'opening_target';
  broadcastState();

  await closeTargetTab(); // pastikan tab task lama/popup sisa sudah tertutup
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: targetUrl, active: true });
    STATE.targetTabId = tab.id;
    targetNavStatus.delete(tab.id);
  } catch (e) {
    STATE.errorCount++;
    STATE.lastError = `Gagal buka tab target: ${e.message}`;
    await cleanup({ cancel: true, reason: 'gagal buka tab' });
    return;
  }

  try {
    const loadStatus = await waitForTabLoad(tab.id, 28000);
    if (isAborted()) { await cleanup({ cancel: false }); return; }

    // Cek status HTTP / error navigasi tab target: 403/404/link invalid → langsung skip, lanjut task berikutnya.
    let nav = targetNavStatus.get(tab.id) || null;
    if (!nav || (!nav.status && !nav.error)) {
      await sleep(150);
      nav = targetNavStatus.get(tab.id) || null;
    }
    const navSkipReason = shouldSkipTargetNavigation(nav);
    if (navSkipReason) {
      STATE.skippedCount++;
      log(`Link target tidak valid (${navSkipReason.replace(/^link tidak valid\s*/, '')}) untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
      await cleanup({ cancel: true, reason: navSkipReason });
      return;
    }

    // Error page (koneksi/DNS/sertifikat/TikTok SPA) — putuskan cepat, jangan menunggu lama.
    if (await isTabErrorPage(tab.id)) {
      const navErr = String(nav && nav.error || '');
      let recovered = false;
      if (platform === 'tiktok' && /tiktok\.com/i.test(targetUrl) && !PERMANENT_NAV_ERROR_RX.test(navErr) && !/ERR_CERT_|ERR_SSL_|ERR_BLOCKED|ERR_NAME|ERR_INVALID_URL/i.test(navErr)) {
        log('Navigasi langsung TikTok gagal; mencoba buka lewat halaman explore (SPA)...', 'warn');
        recovered = await openTikTokViaSpa(tab.id, targetUrl);
        if (recovered) {
          await waitForTabLoad(tab.id, 12000);
          await sleep(1200);
          if (await isTabErrorPage(tab.id)) recovered = false;
        }
        if (recovered) log('Halaman TikTok berhasil dibuka lewat SPA.');
      }
      // Hanya error koneksi sementara yang dicoba reload 1x; error permanen langsung skip.
      const canReload = !recovered && (!navErr || TRANSIENT_NAV_ERROR_RX.test(navErr));
      if (!recovered && canReload) {
        log(`Halaman target gagal dimuat (${navErr || loadStatus || 'error'}), mencoba reload 1x...`, 'warn');
        try { await chrome.tabs.reload(tab.id); } catch {}
        await waitForTabLoad(tab.id, 25000);
        await sleep(600);
        if (isAborted()) { await cleanup({ cancel: false }); return; }
        nav = targetNavStatus.get(tab.id) || null;
        const navSkip2 = shouldSkipTargetNavigation(nav);
        if (navSkip2) {
          STATE.skippedCount++;
          log(`Link target tidak valid (${navSkip2.replace(/^link tidak valid\s*/, '')}) untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
          await cleanup({ cancel: true, reason: navSkip2 });
          return;
        }
        recovered = !(await isTabErrorPage(tab.id));
      }
      if (!recovered) {
        STATE.skippedCount++;
        const reason = navErr ? `link tidak valid (${navErr})` : 'halaman target tidak dapat dibuka';
        log(`Link target tidak dapat dibuka (${navErr || loadStatus || 'error'}) untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
        await cleanup({ cancel: true, reason });
        return;
      }
    }

    // Jeda baca manusiawi: 1,5–3,3 dtk, sesekali berhenti sejenak 1,5–3,2 dtk lagi.
    await sleep(randDelay(1500, 3300));
    if (isAborted()) { await cleanup({ cancel: false }); return; }
    if (Math.random() < 0.12) {
      await sleep(randDelay(1500, 3200));
      if (isAborted()) { await cleanup({ cancel: false }); return; }
    }

    // ── Jalankan aksi di halaman target ─────────────────────────────────────
    STATE.phase = 'waiting_follow';
    if (STATE.currentTask) STATE.currentTask.stage = 'acting';
    broadcastState();

    const accountUsername = task.account || (pickAccountFor(lastOverview, platform)?.username || '');
    const params = {
      platform, action, kind: hk, target: task.target || '', url: targetUrl,
      comment: task.comment || '', account: accountUsername,
      waitSeconds: ytWatch ? 0 : (task.waitSeconds || 0), apiCheck: !!task.apiCheck,
      taskId: orderId,
    };
    let ytWatchRes = null;
    if (ytWatch) {
      const remainSec = prYtWatchRemainingSec(ytWatch);
      const needSec = prYtWatchSec(ytWatch);
      STATE.phase = 'waiting_follow';
      if (STATE.currentTask) STATE.currentTask.stage = 'watching';
      broadcastState();
      log(`Menonton video YouTube ${remainSec > 0 ? `±${remainSec} dtk` : '(durasi sudah terpenuhi)'} untuk ${label} (syarat ${needSec} dtk)...`);
      if (remainSec > 0) {
        ytWatchRes = await callWithTimeout(
          () => sendAction(tab.id, prYtWatchParams(targetUrl, remainSec, orderId, task)),
          Math.max(240000, (remainSec + 90) * 1000),
          { status: 'failed', detail: 'timeout menonton video YouTube' }
        );
      } else {
        ytWatchRes = { status: 'ok', detail: 'durasi tonton sudah terpenuhi' };
      }
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      log(`Tonton video YouTube: ${ytWatchRes.status}${ytWatchRes.detail ? ' · ' + ytWatchRes.detail : ''}`, (ytWatchRes.status === 'ok' || ytWatchRes.status === 'already') ? 'info' : 'warn');
    }
    let actionRes;
    if (ytWatch) {
      if (!['ok', 'already'].includes(ytWatchRes?.status || '') || ['view', 'play'].includes(hk)) {
        actionRes = ytWatchRes || { status: 'failed', detail: 'menonton video gagal' };
      } else {
        STATE.phase = 'waiting_follow';
        if (STATE.currentTask) STATE.currentTask.stage = 'acting';
        broadcastState();
        actionRes = await callWithTimeout(() => sendAction(tab.id, params), 240000, { status: 'failed', detail: 'timeout aksi target' });
      }
    } else {
      actionRes = await callWithTimeout(() => sendAction(tab.id, params), 240000, { status: 'failed', detail: 'timeout aksi target' });
    }
    if (!ytWatch && platform === 'tiktok' && actionRes?.status === 'failed' && /error page/i.test(actionRes.detail || '') && alive(id)) {
      log('Halaman TikTok error page saat menjalankan aksi; membuka ulang lewat SPA...', 'warn');
      const recovered = await openTikTokViaSpa(tab.id, targetUrl);
      if (recovered && alive(id)) {
        await waitForTabLoad(tab.id, 12000);
        await sleep(1200);
        if (!(await isTabErrorPage(tab.id))) {
          actionRes = await callWithTimeout(() => sendAction(tab.id, params), 240000, { status: 'failed', detail: 'timeout aksi target' });
        }
      }
    }
    // Tombol Follow bisa gagal ter-render (profil masih skeleton / sesi baru redirect); muat ulang sekali
    // sebelum membatalkan task agar kegagalan sesaat tidak membuang order.
    if (alive(id) && !ytWatch && hk === 'follow' && (platform === 'instagram' || platform === 'tiktok')
        && actionRes?.status === 'not_found') {
      log(`Tombol Follow ${platformName(platform)} tidak ditemukan — muat ulang profil sekali sebelum batalkan task...`, 'warn');
      try {
        await chrome.tabs.update(tab.id, { url: targetUrl });
        await waitForTabLoad(tab.id, 22000);
        await sleep(randDelay(1800, 2800));
        if (alive(id) && !(await isTabErrorPage(tab.id))) {
          await dismissSafePopups(tab.id);
          actionRes = await callWithTimeout(() => sendAction(tab.id, params), 240000, { status: 'failed', detail: 'timeout aksi target' });
        }
      } catch (e) {
        log(`Muat ulang profil ${platformName(platform)} gagal: ${e.message}`, 'warn');
      }
    }
    // Aksi multi-langkah (mis. GitHub star dari link profil): konten bisa meminta membuka halaman
    // lanjutan dulu (pilih repo -> halaman repo), lalu aksi dijalankan ulang di halaman baru itu.
    let navHops = 0;
    while (alive(id) && actionRes && actionRes.status === 'navigate' && actionRes.navigateUrl && navHops < 2) {
      let hopUrl = '';
      try {
        const u = new URL(String(actionRes.navigateUrl), targetUrl);
        if (/^https?:$/i.test(u.protocol)) hopUrl = u.toString();
      } catch {}
      if (!hopUrl) break;
      navHops++;
      log(`Aksi ${platformName(platform)} ${hk}: ${actionRes.detail || 'membuka halaman lanjutan'} -> ${hopUrl}`, 'info');
      STATE.phase = 'opening_instagram';
      if (STATE.currentTask) STATE.currentTask.stage = 'opening_target';
      broadcastState();
      targetNavStatus.delete(tab.id);
      try {
        await chrome.tabs.update(tab.id, { url: hopUrl });
      } catch (e) {
        actionRes = { status: 'failed', detail: 'gagal membuka halaman lanjutan: ' + e.message };
        break;
      }
      await waitForTabLoad(tab.id, 28000);
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      const hopNav = targetNavStatus.get(tab.id) || null;
      const hopSkip = shouldSkipTargetNavigation(hopNav);
      if (hopSkip) {
        STATE.skippedCount++;
        log(`Link lanjutan tidak valid (${hopSkip.replace(/^link tidak valid\s*/, '')}) untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
        await cleanup({ cancel: true, reason: hopSkip });
        return;
      }
      if (await isTabErrorPage(tab.id)) {
        STATE.skippedCount++;
        log(`Halaman lanjutan tidak dapat dibuka untuk ${label} — task dilewati, lanjut tugas berikutnya.`, 'warn');
        await cleanup({ cancel: true, reason: 'halaman lanjutan tidak dapat dibuka' });
        return;
      }
      STATE.phase = 'waiting_follow';
      if (STATE.currentTask) STATE.currentTask.stage = 'acting';
      broadcastState();
      await sleep(randDelay(1500, 2800));
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      // Jalankan ulang aksi di halaman lanjutan (maks. 2 lompatan total).
      actionRes = await callWithTimeout(() => sendAction(tab.id, params), 240000, { status: 'failed', detail: 'timeout aksi target' });
    }
    if (isAborted()) { await cleanup({ cancel: false }); return; }
    const status = actionRes?.status || 'failed';
    const detail = actionRes?.detail || '';
    if (Array.isArray(actionRes?.popups) && actionRes.popups.length) {
      log(`Popup ditangani otomatis: ${actionRes.popups.slice(0, 3).join('; ')}`, 'info');
    }
    log(`Aksi ${platformName(platform)} ${hk}: ${status}${detail ? ' · ' + detail : ''}`, (status === 'ok' || status === 'already') ? 'info' : 'warn');
    if (platform === 'tiktok' && actionKind(action) === 'follow' && status === 'failed'
        && /tidak tersimpan di server|dibatasi\/limit follow/i.test(detail)) {
      if (!isActionBreakerPaused(platform, action)) {
        forceActionBreaker(platform, action, 'TikTok membatasi follow (tombol Following palsu / relation server 0)');
      }
    }
    if (status === 'ok' || status === 'already') recordActionSuccess(platform, action);
    else if (!['needs_login', 'rate_limited', 'needs_manual', 'skipped', 'aborted'].includes(status)) recordActionFailure(platform, action, status, detail);

    if (status === 'needs_login') {
      const hint = loginHint(platform) || `Login ke ${platformName(platform)} di browser ini lalu klik Mulai bot lagi.`;
      applyPlatformCooldown(platform, 30 * 60 * 1000, 'needs_login', hint);
      STATE.platformStatus[platform] = { status: 'needs_login', checkedAt: now(), detail: hint };
      STATE.errorCount++;
      STATE.lastError = `Butuh login ${platformName(platform)}: ${hint}`;
      log(STATE.lastError, 'warn');
      notify('prs_login_' + platform + '_' + Math.floor(now() / 1800000), `Login ${platformName(platform)} Dibutuhkan`, hint);
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      await cleanup({ cancel: true, reason: 'butuh login' });
      return;
    }

    if (status === 'rate_limited') {
      await handlePlatformRateLimit(platform, detail || 'peringatan limit', orderId, actionRes?.waitSec);
      if (STATE.currentTask) STATE.currentTask = null;
      broadcastState();
      return;
    }

    if (status === 'needs_manual') {
      const isCaptcha = /captcha|slider|puzzle|verifikasi|verify|robot/i.test(detail || '');
      const coolMs = isCaptcha ? 60 * 60 * 1000 : 30 * 60 * 1000; // captcha/verifikasi = jeda 1 jam (aman)
      const manualHint = detail || 'butuh interaksi manual (captcha/verifikasi)';
      applyPlatformCooldown(platform, coolMs, 'manual', manualHint);
      STATE.platformStatus[platform] = { status: 'blocked', checkedAt: now(), detail: manualHint };
      STATE.errorCount++;
      STATE.lastError = `Aksi ${label} butuh interaksi manual: ${manualHint}`;
      log(STATE.lastError, 'warn');
      notify('prs_manual_' + platform + '_' + Math.floor(now() / 300000), `Verifikasi ${platformName(platform)} Dibutuhkan`, `${manualHint} ${platformName(platform)} dijeda ${Math.round(coolMs / 60000)} menit; bot tetap jalan di jaringan lain dan lanjut otomatis.`);
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      await cleanup({ cancel: true, reason: 'butuh manual' });
      return;
    }

    if (status === 'invalid_link') {
      // Link task mati/tidak valid (mis. invite MAX kedaluwarsa) bukan kesalahan bot/aksi:
      // skip task ini tanpa mengaktifkan circuit breaker, lanjut task lain; dicoba ulang ±1 jam lagi.
      STATE.skippedCount++;
      STATE.lastError = `Link task ${label} tidak valid: ${detail || 'link mati'}`;
      log(`Link task ${label} tidak valid — dilewati & akan dicek ulang ±1 jam lagi; bot lanjut ke task lain.`, 'warn');
      await cleanup({ cancel: true, reason: 'link tidak valid (invalid_link)' });
      return;
    }

    if (status !== 'ok' && status !== 'already') {
      STATE.errorCount++;
      STATE.lastError = `Aksi ${label} gagal: ${status}${detail ? ' (' + detail + ')' : ''}`;
      await cleanup({ cancel: true, reason: `aksi gagal: ${status}` });
      return;
    }

    // Aksi berhasil (atau sudah dilakukan sebelumnya)
    if (status === 'ok') {
      recordBucketAction(bucket, platform, action, normalizeTargetKey(targetUrl || task.target || ''), 'prs');
      markPlatformBucketPacing(platformKeyForTask(platform), bucket);
      markNetworkPacing(platform, bucket);
    }
    STATE.platformStatus[platform] = { status: 'ready', checkedAt: now(), detail: '' };

    // Jeda pendek manusiawi lalu cek pembatasan yang mungkin muncul belakangan (toast/banner).
    await sleep(randDelay(900, 1600));
    if (isAborted()) { await cleanup({ cancel: false }); return; }
    const latePopups = await dismissSafePopups(tab.id);
    if (latePopups.length) log(`Popup ditutup otomatis: ${latePopups.slice(0, 3).join('; ')}`, 'info');
    if (isAborted()) { await cleanup({ cancel: false }); return; }
    let tabRestr = await checkTabRestriction(tab.id);
    if (tabRestr && tabRestr.restricted && isCaptchaLikeText(tabRestr.reason)) {
      log(`Captcha/verifikasi ${platformName(platform)} terdeteksi setelah aksi — menunggu 10–15 dtk dulu sebelum lanjut...`, 'warn');
      await sleepAlive(randDelay(10000, 15000), id, 'Menunggu captcha hilang');
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      await dismissSafePopups(tab.id);
      tabRestr = await checkTabRestriction(tab.id);
    }
    if (tabRestr && tabRestr.restricted) {
      log(`Pembatasan aktivitas ${platformName(platform)} terdeteksi setelah aksi: ${tabRestr.reason}`, 'warn');
      await handlePlatformRateLimit(platform, 'pembatasan terdeteksi: ' + tabRestr.reason, orderId, tabRestr.waitSec);
      if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
      broadcastState();
      return;
    }

    // ── Verifikasi Otomatis (tanpa screenshot) ──────────────────────────────
    if (task.apiCheck) {
      await closeTargetTab();
      STATE.phase = 'clicking_check';
      if (STATE.currentTask) STATE.currentTask.stage = 'verifying';
      broadcastState();
      const result = await runAutoCheckLoop(task, id);
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      if (result.status === 'approved') {
        STATE.taskCount++;
        STATE.confirmedCount++;
        STATE.lastError = '';
        const micro = Math.round(reward * 10000);
        if (micro > 0) recordEarning(micro, 'prs');
        log(`✓ Terkonfirmasi PR.Social! ${label} +$${(micro / 10000).toFixed(4)} (sesi: $${((STATE.earnedSessionMicro || 0) / 10000).toFixed(4)} | hari ini: $${(getEarnedTodayMicro('prs') / 10000).toFixed(4)})`, 'success');
        if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
        broadcastState();
        return;
      }
      if (result.status === 'queued') {
        STATE.taskCount++;
        STATE.lastError = '';
        await addPendingReview(task);
        log(`Task ${label} terkirim & masuk antrean review otomatis PR.Social.`, 'success');
        if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
        broadcastState();
        await refreshRejections(2000);
        await refreshMyTasks(2000);
        return;
      }
      if (result.kind === 'close_no_penalty') {
        STATE.skippedCount++;
        log(`Task ${label} ditutup tanpa penalti: ${result.reason || 'sudah subscribe sebelum task'}.`, 'warn');
        await cleanup({ cancel: true, reason: 'tanpa penalti: ' + (result.reason || 'sudah subscribe sebelum task') });
        return;
      }
      // auto-check gagal
      STATE.errorCount++;
      STATE.lastError = `Verifikasi ${label} tidak berhasil: ${result.reason || 'tidak diketahui'}`;
      log(STATE.lastError, 'warn');
      if (result.kind === 'platform_issue') {
        if (result.blockPlatformMs && result.blockPlatformMs > 10 * 60 * 1000) {
          applyPlatformCooldown(platform, result.blockPlatformMs, 'manual', result.reason || '');
        }
        if (result.pauseKey) pauseApiKey(result.pauseKey, result.blockPlatformMs || 30 * 60 * 1000);
      }
      await cleanup({ cancel: true, reason: result.reason || 'verifikasi gagal' });
      return;
    }

    // ── Task dengan Bukti Screenshot ────────────────────────────────────────
    if (task.expiresAt && task.expiresAt <= now() + 3000) {
      await cleanup({ cancel: true, reason: 'waktu task habis sebelum upload' });
      return;
    }
    if (task.submitAfterAt && task.submitAfterAt > now()) {
      const waitMs = Math.min(90000, task.submitAfterAt - now() + 300);
      log(`Menunggu waktu kirim bukti ${Math.ceil(waitMs / 1000)} detik...`);
      await sleepAlive(waitMs, id, 'Menunggu waktu kirim bukti');
      if (isAborted()) { await cleanup({ cancel: false }); return; }
    }

    STATE.phase = 'returning_prsocial';
    if (STATE.currentTask) STATE.currentTask.stage = 'screenshot';
    broadcastState();
    await sleep(randDelay(650, 1400));
    if (isAborted()) { await cleanup({ cancel: false }); return; }

    const dataUrl = await captureTargetTab(tab.id);
    if (isAborted()) { await cleanup({ cancel: false }); return; }
    if (!dataUrl) {
      STATE.errorCount++;
      STATE.lastError = `Screenshot bukti gagal diambil untuk ${label}`;
      await cleanup({ cancel: true, reason: 'screenshot gagal' });
      return;
    }
    await closeTargetTab();

    STATE.phase = 'clicking_check';
    if (STATE.currentTask) STATE.currentTask.stage = 'uploading';
    broadcastState();
    if (!(await waitProofUploadSettled(id, 'PR.Social')) || isAborted()) {
      await cleanup({ cancel: false });
      return;
    }

    let uploadRes = null;
    const uploadBackoff = [2500, 6000, 12000];
    for (let attempt = 0; attempt < 4; attempt++) {
      if (isAborted()) { await cleanup({ cancel: false }); return; }
      uploadRes = await submitProof(orderId, dataUrl);
      if (!uploadRes) uploadRes = { httpOk: false, status: 0, data: null, error: 'no_response' };
      if (uploadRes.httpOk && uploadRes.data && uploadRes.data.ok !== false) break;
      const code = (uploadRes.data && (uploadRes.data.code || uploadRes.data.error)) || (uploadRes.httpOk ? '' : 'HTTP_' + uploadRes.status);
      if (code === 'TOO_EARLY') {
        const waitSec = Number(uploadRes.data?.wait_sec) || 3;
        log(`Bukti dikirim terlalu cepat, menunggu ${waitSec} detik lalu kirim ulang...`, 'warn');
        await sleepAlive(waitSec * 1000 + 500, id, 'Menunggu waktu kirim bukti');
        continue;
      }
      if (code === 'STATE_CHANGED' || code === 'NOT_ACTIVE') break;
      if ((uploadRes.status === 0 || uploadRes.status >= 500) && attempt < 3) {
        const waitMs = uploadBackoff[attempt] || 12000;
        log(`Upload bukti gagal (${uploadRes.error || code || uploadRes.status}) — mencoba lagi (${attempt + 2}/4) dalam ${Math.round(waitMs / 1000)} dtk...`, 'warn');
        await sleepAlive(waitMs, id, 'Retry upload bukti');
        if (isAborted()) { await cleanup({ cancel: false }); return; }
        // Setelah 2x gagal jaringan, muat ulang tab PR.Social untuk membuang koneksi yang macet.
        if (attempt >= 1) {
          try {
            const prTabId = await ensurePrTab();
            if (prTabId) {
              await chrome.tabs.update(prTabId, { url: PR_TASKS_URL });
              await waitForTabLoad(prTabId, 15000);
              await sleepAlive(800, id, 'Menyegarkan tab PR.Social');
            }
          } catch {}
          if (isAborted()) { await cleanup({ cancel: false }); return; }
        }
        continue;
      }
      break;
    }

    if (isAborted()) { await cleanup({ cancel: false }); return; }
    const uploadOk = !!(uploadRes && uploadRes.httpOk && uploadRes.data && uploadRes.data.ok !== false);
    if (!uploadOk) {
      const code = (uploadRes?.data && (uploadRes.data.code || uploadRes.data.error)) || uploadRes?.error || ('HTTP ' + (uploadRes?.status || 0));
      STATE.errorCount++;
      STATE.lastError = `Gagal mengirim bukti ${label}: ${code}`;
      log(STATE.lastError, 'warn');
      await cleanup({ cancel: true, reason: 'upload bukti gagal: ' + code });
      return;
    }

    STATE.taskCount++;
    STATE.lastError = '';
    await addPendingReview(task);
    log(`Bukti ${label} terkirim ke PR.Social — menunggu review. (sesi: ${STATE.taskCount} task)`, 'success');
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
    await refreshRejections(2000);
    await refreshMyTasks(2000);
  } catch (e) {
    STATE.errorCount++;
    STATE.lastError = `Error task ${label}: ${e.message}`;
    log(STATE.lastError, 'error');
    await cleanup({ cancel: true, reason: 'exception: ' + e.message });
  }
}

// ─── Loop Verifikasi Otomatis (api-check) ────────────────────────────────────
const API_CHECK_MSG = {
  checking: 'server sedang memeriksa',
  rechecking: 'masih diverifikasi server (bisa 1-2 menit)',
  too_fast: 'terlalu cepat, tunggu sebentar',
  busy: 'verifikasi sibuk',
  not_found: 'aksi belum terdeteksi server',
  private: 'daftar akun disembunyikan oleh platform',
  cooldown: 'follow tidak tersimpan di platform',
  unlinked: 'akun terputus dari PR.Social',
  rechecking_gh: 'GitHub masih diverifikasi',
  attempts_exhausted: 'batas percobaan verifikasi habis',
  comment_not_found: 'komentar belum terdeteksi',
  comment_rejected: 'komentar ditolak/tidak ditemukan',
  queued: 'masuk antrean review',
  yt_not_found: 'langganan YouTube belum terdeteksi',
  yt_gone: 'channel/langganan YouTube tidak ditemukan',
  yt_before: 'sudah subscribe sebelum task (ditutup tanpa penalti)',
  yt_hidden: 'daftar langganan YouTube disembunyikan',
};

async function prYtWatchMore(task, id, watch) {
  task.yt = Object.assign({}, task.yt || {}, watch || {});
  const url = prYtWatchUrl(task, task.yt) || resolveTargetUrl(task);
  const remainSec = prYtWatchRemainingSec(task.yt);
  if (!url || remainSec <= 0) return;
  log(`Verifikasi meminta waktu tonton tambahan: menonton video YouTube ${remainSec} dtk...`, 'info');
  let tabId = null;
  try {
    const tab = await chrome.tabs.create({ url, active: true });
    tabId = tab.id; STATE.targetTabId = tabId;
    await waitForTabLoad(tabId, 28000);
    if (!alive(id)) return;
    await sleep(randDelay(1500, 2800));
    if (!alive(id)) return;
    await callWithTimeout(
      () => sendAction(tabId, prYtWatchParams(url, remainSec, String(task.id), task)),
      Math.max(240000, (remainSec + 90) * 1000),
      { status: 'failed', detail: 'timeout menonton tambahan' }
    );
  } catch {}
  finally {
    try { if (tabId != null) await chrome.tabs.remove(tabId); } catch {}
    if (STATE.targetTabId === tabId) STATE.targetTabId = null;
  }
}

async function runAutoCheckLoop(task, id) {
  const key = `${task.platform}:${task.action}`;
  const ytTask = task.platform === 'youtube' && !!task.yt && typeof task.yt === 'object';
  const maxChecks = ytTask ? 10 : 6;
  const deadline = now() + (ytTask ? 12 : 4) * 60 * 1000;
  let lastReason = '';
  let lastCode = '';
  for (let i = 0; i < maxChecks; i++) {
    if (!alive(id)) return { status: 'aborted' };
    const r = await prApi('POST', `/api/tasks/${encodeURIComponent(task.id)}/api-check`, {});
    if (!alive(id)) return { status: 'aborted' };
    if (!r) return { status: 'failed', reason: 'tidak ada respons API' };
    if (r.status === 401 || r.code === 'NO_SESSION' || r.htmlResponse) { await handleSessionExpired(); return { status: 'failed', reason: 'sesi berakhir' }; }
    if (r.httpOk) {
      const d = r.data || {};
      if (d.approved === true) return { status: 'approved' };
      if (d.code === 'queued') return { status: 'queued' };
      if (d.eligible === false) {
        lastReason = 'api-check belum eligible';
        lastCode = 'not_eligible';
        await sleepAlive(5000, id, 'Menunggu verifikasi otomatis');
        continue;
      }
      const code = String(d.code || '');
      lastCode = code;
      lastReason = API_CHECK_MSG[code] || code || 'belum terkonfirmasi';
      const waitSec = Number(d.wait) || Number(d.wait_sec) || 0;
      log(`Verifikasi otomatis ${platformName(task.platform)} ${task.action}: ${lastReason}${waitSec ? ` (tunggu ${waitSec} detik)` : ''}`, 'warn');
      if (code === 'too_fast' && d.watch && ytTask) {
        if (i >= maxChecks - 1) break;
        await prYtWatchMore(task, id, d.watch);
        if (!alive(id)) return { status: 'aborted' };
        lastReason = 'waktu tonton YouTube belum cukup, sudah ditonton ulang';
        continue;
      }
      if (code === 'yt_before') {
        return { status: 'failed', reason: 'sudah subscribe sebelum task — task ditutup tanpa penalti', kind: 'close_no_penalty' };
      }
      if (code === 'yt_hidden') {
        return { status: 'failed', reason: 'langganan YouTube disembunyikan — buka youtube.com/account_privacy → Subscriptions → matikan opsi privat', kind: 'platform_issue', blockPlatformMs: 30 * 60 * 1000 };
      }
      if (['private', 'comment_rejected', 'attempts_exhausted', 'unlinked'].includes(code)) {
        let blockMs = 0, pauseKey = null;
        let kind = 'failed';
        if (code === 'private') { blockMs = 30 * 60 * 1000; kind = 'platform_issue'; }
        if (code === 'unlinked') { blockMs = 30 * 60 * 1000; kind = 'platform_issue'; }
        if (code === 'attempts_exhausted') { blockMs = 10 * 60 * 1000; pauseKey = key; kind = 'platform_issue'; }
        return { status: 'failed', reason: lastReason, kind, blockPlatformMs: blockMs, pauseKey };
      }
      if (code === 'cooldown') {
        let waitMs = 30 * 60 * 1000;
        if (d.wait_sec) waitMs = Number(d.wait_sec) * 1000;
        else if (d.wait_min) waitMs = Number(d.wait_min) * 60000;
        pauseApiKey(key, waitMs);
        return { status: 'failed', reason: lastReason, kind: 'platform_issue', pauseKey: key, blockPlatformMs: waitMs };
      }
      if (i === maxChecks - 1) break;
      const defaultWait = (code === 'not_found' || code === 'comment_not_found' || code === 'rechecking' || code === 'yt_not_found' || code === 'yt_gone') ? 30 : 15;
      const waitMs = Math.max(3000, Math.min(95000, (waitSec || defaultWait) * 1000 + 500));
      if (now() + waitMs > deadline) { lastReason = 'batas waktu verifikasi habis'; break; }
      await sleepAlive(waitMs, id, 'Menunggu verifikasi otomatis');
      continue;
    }
    // HTTP error
    const code = r.code || '';
    lastCode = code;
    if (code === 'NOT_ACTIVE' || code === 'STATE_CHANGED') {
      return { status: 'failed', reason: 'task sudah tidak aktif/berubah' };
    }
    if (code === 'NO_SESSION') { await handleSessionExpired(); return { status: 'failed', reason: 'sesi berakhir' }; }
    lastReason = `API error ${code || r.status}`;
    log(`API check ${platformName(task.platform)} error (${lastReason}), mencoba lagi...`, 'warn');
    if (i === maxChecks - 1) break;
    await sleepAlive(5000, id, 'Menunggu retry verifikasi');
  }
  return { status: 'failed', reason: lastReason || 'verifikasi otomatis belum berhasil', kind: lastCode === 'private' ? 'platform_issue' : 'failed' };
}

function normalizeTargetKey(raw) {
  return String(raw || '').trim().toLowerCase().replace(/^@+/, '').replace(/\/+$/, '');
}

function describeRejectionNotification(n) {
  if (!n) return '';
  const type = String(n.type || '');
  const title = String(n.title || '');
  const msg = String(n.message || '');
  const all = `${title} ${msg}`.toLowerCase();
  if (type === 'task_not_confirmed' || /not confirmed|tidak (dapat )?dikonfirmasi|tidak terkonfirmasi/i.test(all)) {
    if (/follow|ikuti/i.test(all)) {
      return 'Follow tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan setelah beberapa pemeriksaan. Pastikan pakai akun tertaut, aplikasi resmi tanpa VPN, profil publik; lalu coba task baru.';
    }
    if (/comment|komentar/i.test(all)) return 'Komentar tidak dapat dikonfirmasi PR.Social — tindakan/komentar tidak ditemukan saat pemeriksaan.';
    if (/like|suka/i.test(all)) return 'Like tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan saat pemeriksaan.';
    return 'Tindakan tidak dapat dikonfirmasi PR.Social setelah beberapa pemeriksaan.';
  }
  if (/reject|ditolak/i.test(all)) return `Task ditolak PR.Social: ${title || msg || type}`;
  return `${title || type || 'Notifikasi PR.Social'}${msg ? ': ' + msg : ''}`;
}

function rejectionGuidanceForAction(action) {
  const a = String(action || '').toLowerCase();
  if (/follow|subscribe|join/.test(a)) {
    return 'Follow tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan setelah beberapa pemeriksaan. Pastikan pakai akun tertaut, aplikasi resmi tanpa VPN, profil publik; lalu coba task baru.';
  }
  if (/comment/.test(a)) return 'Komentar tidak dapat dikonfirmasi PR.Social — tindakan/komentar tidak ditemukan saat pemeriksaan.';
  if (/like|react|vote/.test(a)) return 'Like tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan saat pemeriksaan.';
  if (/view|play|watch/.test(a)) return 'View/tonton tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan saat pemeriksaan.';
  if (/save|favorite|bookmark/.test(a)) return 'Simpan/favorit tidak dapat dikonfirmasi PR.Social — tindakan tidak ditemukan saat pemeriksaan.';
  return '';
}

function describeTrackerReason(row) {
  const guide = row ? rejectionGuidanceForAction(row.action) : '';
  const lr = rejectionTracker && rejectionTracker.lastReason;
  const latest = lr ? describeRejectionNotification(lr) : '';
  if (guide) return guide;
  if (latest) return latest;
  return 'Task ditolak/tidak dapat dikonfirmasi PR.Social (tindakan belum ditemukan saat pemeriksaan).';
}

function pruneRetryTargets() {
  const nowTs = now();
  const list = Array.isArray(rejectionTracker.retryTargets) ? rejectionTracker.retryTargets : [];
  rejectionTracker.retryTargets = list.filter(rt =>
    rt && rt.platform && rt.action && rt.target &&
    nowTs - (Number(rt.at) || 0) < 2 * DAY_MS
  ).slice(-80);
}

function saveRejectionTracker() {
  pruneRetryTargets();
  pruneFailedOrders();
  if (Array.isArray(rejectionTracker.seenRejectedIds) && rejectionTracker.seenRejectedIds.length > 1200) {
    rejectionTracker.seenRejectedIds = rejectionTracker.seenRejectedIds.slice(-1200);
  }
  put({
    rejectionTracker: {
      notificationBaselineReady: !!rejectionTracker.notificationBaselineReady,
      rejectedBaselineReady: !!rejectionTracker.rejectedBaselineReady,
      lastNotificationId: Number(rejectionTracker.lastNotificationId) || 0,
      seenRejectedIds: rejectionTracker.seenRejectedIds || [],
      retryTargets: rejectionTracker.retryTargets || [],
      failedOrders: (rejectionTracker.failedOrders || []).map(e => ({
        orderId: String(e.orderId || ''),
        platform: String(e.platform || ''),
        action: String(e.action || ''),
        target: String(e.target || ''),
        targetUrl: String(e.targetUrl || ''),
        label: String(e.label || ''),
        reward: Number(e.reward) || 0,
        account: String(e.account || ''),
        rejectedAt: Number(e.rejectedAt) || 0,
        serverAttempts: Number(e.serverAttempts) || 0,
        tries: Number(e.tries) || 0,
        state: String(e.state || 'queued'),
        startedAt: Number(e.startedAt) || 0,
        lastTryAt: Number(e.lastTryAt) || 0,
        reason: String(e.reason || '').slice(0, 220),
        closedReason: String(e.closedReason || '').slice(0, 220),
      })),
      failedSyncAt: Number(rejectionTracker.failedSyncAt) || 0,
      lastReason: rejectionTracker.lastReason || null,
    },
  }).catch(() => {});
}

function addRetryTargetFromRow(r, reason = '') {
  if (!r || !r.platform || !r.action || !r.target) return null;
  const net = String(r.platform).toLowerCase();
  const action = String(r.action).toLowerCase();
  const target = String(r.target).trim();
  const key = normalizeTargetKey(target);
  if (!key || !isSupportedAction(net, action)) return null;
  pruneRetryTargets();
  const nowTs = now();
  const list = rejectionTracker.retryTargets;
  const existing = list.find(rt => rt.platform === net && rt.action === action && normalizeTargetKey(rt.target) === key);
  if (existing) {
    // Jangan reset hitungan percobaan yang sudah berjalan; cukup perbarui alasan & lepas status pending.
    existing.at = nowTs;
    existing.reason = String(reason || existing.reason || '').slice(0, 260);
    existing.pendingOrderId = null;
    existing.startedAt = 0;
    return existing;
  }
  const entry = {
    platform: net,
    action,
    target,
    attempts: 0,
    at: nowTs,
    reason: String(reason || '').slice(0, 260),
    reward: Number(r.reward) || 0,
    pendingOrderId: null,
    startedAt: 0,
  };
  list.push(entry);
  rejectionTracker.retryTargets = list.slice(-80);
  return entry;
}

function markRetryStarted(entry, orderId) {
  if (!entry || !Array.isArray(rejectionTracker.retryTargets)) return;
  const nowTs = now();
  entry.attempts = Math.min(2, (Number(entry.attempts) || 0) + 1);
  entry.startedAt = nowTs;
  entry.at = nowTs;
  entry.pendingOrderId = orderId ? String(orderId) : null;
  saveRejectionTracker();
}

function releaseRetryPending(orderId) {
  if (!orderId || !Array.isArray(rejectionTracker.retryTargets)) return;
  const id = String(orderId);
  let changed = false;
  for (const rt of rejectionTracker.retryTargets) {
    if (rt && rt.pendingOrderId && String(rt.pendingOrderId) === id) {
      rt.pendingOrderId = null;
      rt.startedAt = 0;
      changed = true;
    }
  }
  if (changed) saveRejectionTracker();
}

function releaseFailedOrderAfterAbort(orderId, reason = '') {
  if (!orderId || !Array.isArray(rejectionTracker.failedOrders)) return;
  const id = String(orderId);
  const entry = rejectionTracker.failedOrders.find(e => e && String(e.orderId) === id);
  if (!entry || entry.state !== 'started') return;
  const raw = String(reason || '');
  const isPlatformBlock = /butuh login|butuh manual|captcha|verifikasi manual|intervensi manual/i.test(raw);
  const isInvalidLink = /link target kosong|link tidak valid|halaman target (?:tidak dapat dibuka|gagal dimuat)|HTTP (?:400|401|403|404|410|451)/i.test(raw);
  let changed = false;
  if (isInvalidLink) {
    // Link invalid / 403 / 404 / halaman tidak bisa dibuka: tutup order ini, jangan dicoba ulang.
    entry.state = 'closed';
    entry.reason = 'LINK_INVALID';
    changed = true;
  } else if (isPlatformBlock) {
    // Captcha / login / verifikasi manual bukan kesalahan task: jangan bakar jatah coba ulang.
    const tries = Number(entry.tries) || 0;
    if (tries > 0) { entry.tries = tries - 1; changed = true; }
    entry.state = 'queued';
    entry.startedAt = 0;
    entry.closedReason = '';
    changed = true;
  } else if ((Number(entry.tries) || 0) >= MAX_FAILED_ORDER_RETRIES) {
    entry.state = 'closed';
    entry.reason = 'LOCAL_RETRY_LIMIT';
    entry.closedReason = 'LOCAL_RETRY_LIMIT';
    changed = true;
  } else {
    entry.state = 'queued';
    entry.startedAt = 0;
    entry.closedReason = '';
    changed = true;
  }
  if (changed) saveRejectionTracker();
}

function clearRetryTargetForApproved(r) {
  if (!r || !r.target || !Array.isArray(rejectionTracker.retryTargets)) return false;
  const net = String(r.platform || '').toLowerCase();
  const action = String(r.action || '').toLowerCase();
  const key = normalizeTargetKey(r.target);
  const before = rejectionTracker.retryTargets.length;
  rejectionTracker.retryTargets = rejectionTracker.retryTargets.filter(rt =>
    !(rt.platform === net && rt.action === action && normalizeTargetKey(rt.target) === key)
  );
  return rejectionTracker.retryTargets.length !== before;
}

// ─── Antrean "Coba Lagi" untuk semua tugas rejected di halaman Tugas Saya ─────
function pruneFailedOrders() {
  const nowTs = now();
  let list = Array.isArray(rejectionTracker.failedOrders) ? rejectionTracker.failedOrders : [];
  // Order komentar yang ditolak "Komentar tidak dapat dikonfirmasi" TIDAK diulang otomatis:
  // komentar sudah terkirim (sering disembunyikan platform); retry hanya menambah risiko spam.
  for (const e of list) {
    if (e && (e.state === 'queued' || e.state === 'started') && isRejectedCommentNotConfirmed(e)) {
      e.state = 'closed';
      e.closedReason = 'COMMENT_NOT_CONFIRMED';
    }
  }
  list = list.filter(e => {
    if (!e || !e.orderId || !e.platform || !e.action) return false;
    const ref = Math.max(Number(e.rejectedAt) || 0, Number(e.startedAt) || 0, Number(e.lastTryAt) || 0);
    if (e.state === 'closed') return nowTs - ref < FAILED_ORDER_PRUNE_MS;
    if (e.state === 'started') return nowTs - (Number(e.startedAt) || ref) < FAILED_ORDER_PRUNE_MS;
    if (e.state === 'queued') return nowTs - (Number(e.rejectedAt) || 0) < 30 * DAY_MS;
    return true;
  });
  list.sort((a, b) => (Number(b.rejectedAt) || 0) - (Number(a.rejectedAt) || 0));
  if (list.length > 1500) list = list.slice(0, 1500);
  rejectionTracker.failedOrders = list;
}

function upsertRejectedFailedOrder(r, opts = {}) {
  const orderId = String(r && (r.order_id ?? r.id) || '');
  if (!orderId || !r || r.premium) return { changed: false, entry: null };
  const net = String(r.platform || '').toLowerCase();
  const action = String(r.action || '').toLowerCase();
  if (!net || !action) return { changed: false, entry: null };
  if (!Array.isArray(rejectionTracker.failedOrders)) rejectionTracker.failedOrders = [];
  const list = rejectionTracker.failedOrders;
  let entry = list.find(e => e && String(e.orderId) === orderId);
  const nowTs = now();
  const rejectedAt = Date.parse(r.at || '') || nowTs;
  const reason = opts.reason != null ? String(opts.reason).slice(0, 220) : '';
  const targetUrl = String(r.target_url || r.targetUrl || '');
  const noRetryComment = isCommentAction(action) && isCommentNotConfirmedReason(reason);
  if (!entry) {
    entry = {
      orderId, platform: net, action,
      target: String(r.target || ''), targetUrl,
      label: String(r.label || `${action} ${platformName(net)}`),
      reward: Number(r.reward) || 0, account: String(r.account || ''),
      rejectedAt, serverAttempts: Number(r.attempts) || 0,
      tries: 0, state: noRetryComment ? 'closed' : 'queued', closedReason: noRetryComment ? 'COMMENT_NOT_CONFIRMED' : '',
      startedAt: 0, lastTryAt: 0, reason,
    };
    list.push(entry);
    return { changed: true, entry, added: true, requeued: false, closed: noRetryComment };
  }
  let changed = false;
  let requeued = false;
  let closed = false;
  const set = (k, v) => { if (entry[k] !== v) { entry[k] = v; changed = true; } };
  if (r.target) set('target', String(r.target));
  if (targetUrl) set('targetUrl', targetUrl);
  if (r.label) set('label', String(r.label));
  if (r.reward !== undefined && r.reward !== null) set('reward', Number(r.reward) || 0);
  if (r.account) set('account', String(r.account));
  if (r.attempts !== undefined && r.attempts !== null) set('serverAttempts', Number(r.attempts) || 0);
  if (reason && entry.reason !== reason) set('reason', reason);
  if (noRetryComment && entry.state !== 'closed') {
    set('state', 'closed');
    set('closedReason', 'COMMENT_NOT_CONFIRMED');
    closed = true;
  }
  if (opts.rejectedNow) {
    if (rejectedAt && entry.rejectedAt !== rejectedAt) set('rejectedAt', rejectedAt);
    if (entry.state === 'started') {
      const sinceStart = nowTs - (Number(entry.startedAt) || 0);
      if (sinceStart >= FAILED_ORDER_STALE_GRACE_MS) {
        if ((Number(entry.tries) || 0) >= MAX_FAILED_ORDER_RETRIES) {
          entry.state = 'closed';
          entry.reason = 'LOCAL_RETRY_LIMIT';
          entry.closedReason = 'LOCAL_RETRY_LIMIT';
          changed = true;
          closed = true;
        } else {
          entry.state = 'queued';
          entry.closedReason = '';
          changed = true;
          requeued = true;
        }
      }
    }
  }
  return { changed, entry, added: false, requeued, closed };
}

function removeFailedOrderByApproved(r) {
  if (!r || !Array.isArray(rejectionTracker.failedOrders)) return false;
  const id = String(r.order_id ?? r.id ?? '');
  if (!id) return false;
  const before = rejectionTracker.failedOrders.length;
  rejectionTracker.failedOrders = rejectionTracker.failedOrders.filter(e => String(e.orderId) !== id);
  return rejectionTracker.failedOrders.length !== before;
}

function closeFailedOrder(orderId, reason) {
  if (!orderId || !Array.isArray(rejectionTracker.failedOrders)) return false;
  const e = rejectionTracker.failedOrders.find(x => x && String(x.orderId) === String(orderId));
  if (!e) return false;
  const why = String(reason || 'CLOSED').slice(0, 220);
  if (e.state === 'closed' && (e.closedReason || e.reason) === why) return false;
  e.state = 'closed';
  e.reason = why;
  e.closedReason = why;
  e.lastTryAt = now();
  saveRejectionTracker();
  return true;
}

function markFailedOrderStarted(entry, startedOrderId) {
  if (!entry || !Array.isArray(rejectionTracker.failedOrders)) return;
  const e = rejectionTracker.failedOrders.find(x => x && String(x.orderId) === String(entry.orderId)) || entry;
  const nowTs = now();
  e.tries = Math.min(MAX_FAILED_ORDER_RETRIES + 1, (Number(e.tries) || 0) + 1);
  e.state = 'started';
  e.startedAt = nowTs;
  e.lastTryAt = nowTs;
  const rtList = Array.isArray(rejectionTracker.retryTargets) ? rejectionTracker.retryTargets : [];
  const key = normalizeTargetKey(e.target);
  const rt = rtList.find(x => x && x.platform === e.platform && x.action === e.action && normalizeTargetKey(x.target) === key);
  if (rt) {
    rt.attempts = Math.min(2, (Number(rt.attempts) || 0) + 1);
    rt.startedAt = nowTs;
    rt.at = nowTs;
    rt.pendingOrderId = String(startedOrderId || e.orderId);
  }
  saveRejectionTracker();
}

function noteFailedOrderStartError(entry, startRes) {
  if (!entry) return;
  const code = String(startRes.code || (startRes.data && (startRes.data.code || startRes.data.error)) || (startRes.status ? `HTTP_${startRes.status}` : 'UNKNOWN'));
  const permanentCodes = ['MAX_ATTEMPTS', 'NOT_FOUND', 'OWN_ORDER', 'NO_COMMENTS', 'SLOTS_TAKEN', 'DRIP_COOLDOWN', 'ALREADY_CLAIMED', 'NOT_MAIN_ACCOUNT'];
  if (permanentCodes.includes(code) || startRes.status === 404 || startRes.status === 410) {
    const wasClosed = closeFailedOrder(entry.orderId, code);
    if (wasClosed) log(`Tugas ditolak ${labelOfRow(entry)}${entry.target ? ' → ' + entry.target : ''} ditutup dari antrean coba ulang (${code}).`, 'warn');
  }
}

function reconcileFailedOrderHistory(rows) {
  let changed = false;
  for (const r of rows || []) {
    if (!r || r.status !== 'rejected' || r.premium) continue;
    const id = String(r.order_id ?? r.id ?? '');
    if (!id) continue;
    const isNewRejected = !rejectionTracker.seenRejectedIds.includes(id);
    if (isNewRejected) rejectionTracker.seenRejectedIds.push(id);
    const res = upsertRejectedFailedOrder(r, { rejectedNow: true, reason: describeTrackerReason(r), fromSync: true });
    if (res.changed) changed = true;
    if (res.entry) {
      noteCommentRejectionBreaker(res.entry, now());
      noteLikeRejectionBreaker(res.entry, now());
    }
  }
  pruneFailedOrders();
  if (Array.isArray(rejectionTracker.seenRejectedIds) && rejectionTracker.seenRejectedIds.length > 1200) {
    rejectionTracker.seenRejectedIds = rejectionTracker.seenRejectedIds.slice(-1200);
  }
  return changed;
}

async function fetchRejectedRowsInPage() {
  const getJson = async (url) => {
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  };
  const rows = [];
  const seen = new Set();
  let before = '';
  let pages = 0;
  let more = true;
  while (more && pages < 80) {
    const url = '/api/cabinet/my-tasks/list?src=site&st=rejected' + (before ? '&before=' + encodeURIComponent(before) : '');
    const d = await getJson(url);
    if (!d || d.ok === false || !Array.isArray(d.rows)) return { ok: false, rows: [], pages };
    pages++;
    for (const r of d.rows) {
      const id = String(r.order_id ?? r.id ?? '');
      if (id && !seen.has(id)) { seen.add(id); rows.push(r); }
    }
    const next = d.next != null ? String(d.next) : '';
    more = !!d.more && !!next && next !== before;
    before = next;
    if (d.rows.length === 0) break;
  }
  return { ok: true, rows, pages };
}

async function fetchRejectedHistory() {
  const prTabId = await ensurePrTab();
  if (!prTabId) return null;
  const res = await runInTab(prTabId, fetchRejectedRowsInPage, []);
  return res || null;
}

async function syncFailedOrders(force = false) {
  if (!force && now() - (Number(rejectionTracker.failedSyncAt) || 0) < FAILED_ORDER_SYNC_INTERVAL_MS) return false;
  if (!force && now() - lastFailedOrdersSyncTryAt < 60000) return false;
  if (failedOrdersSyncInFlight) return failedOrdersSyncInFlight;
  lastFailedOrdersSyncTryAt = now();
  failedOrdersSyncInFlight = (async () => {
    try {
      const res = await fetchRejectedHistory();
      if (!res || !res.ok || !Array.isArray(res.rows)) {
        logThrottled('Gagal sinkronisasi riwayat tugas ditolak PR.Social; dicoba lagi nanti.', 60000, 'warn');
        return false;
      }
      reconcileFailedOrderHistory(res.rows);
      rejectionTracker.failedSyncAt = now();
      saveRejectionTracker();
      const queuedEntries = (rejectionTracker.failedOrders || []).filter(e => e.state === 'queued');
      const counts = {};
      for (const e of queuedEntries) {
        const k = `${platformName(e.platform)} ${e.action}`;
        counts[k] = (counts[k] || 0) + 1;
      }
      const breakdown = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
      log(`Sinkronisasi tugas ditolak PR.Social: ${res.rows.length} tugas · ${queuedEntries.length} siap dicoba ulang${breakdown ? ` (${breakdown})` : ''}.`, 'info');
      return true;
    } catch {
      return false;
    } finally {
      failedOrdersSyncInFlight = null;
    }
  })();
  return failedOrdersSyncInFlight;
}

function chooseFailedOrderRow(ctx) {
  const nowTs = now();
  const linked = ctx.linked;
  const feed = ctx.feed || {};
  const list = (Array.isArray(rejectionTracker.failedOrders) ? rejectionTracker.failedOrders : [])
    .filter(e => e && e.state === 'queued' && (Number(e.tries) || 0) < MAX_FAILED_ORDER_RETRIES)
    .sort((a, b) => (Number(b.rejectedAt) || 0) - (Number(a.rejectedAt) || 0));
  for (const e of list) {
    const net = String(e.platform || '').toLowerCase();
    const action = String(e.action || '').toLowerCase();
    if (!linked.has(net)) continue;
    if (!isNetworkEnabled(net)) continue;
    if ((platformCooldownUntil[net] || 0) > nowTs) continue;
    if (netPacingUntilFor(net) > nowTs) continue;
    if (targetRecentlyActed(net, action, e.target || e.targetUrl, nowTs, 'prs')) continue;
    if (isTrapSkipped(e.orderId)) continue;
    if (isTargetTrapSkipped(net, action, e.target || e.targetUrl)) continue;
    if (isActionBreakerPaused(net, action, nowTs) || (actionKind(action) === 'like' && isActionBreakerPaused(net, 'like', nowTs))) continue;
    if (isApiPaused(net, action) || isFeedHourlyPaused(net, action, feed)) continue;
    const bucket = bucketOfAction(action);
    if (!slotAllowed(platformKeyForTask(net), bucket)) continue;
    if (!isPacingReady(platformKeyForTask(net), bucket)) continue;
    if (!isSupportedAction(net, action)) continue;
    if (minRewardEnabled && (Number(e.reward) || 0) < minRewardValue) continue;
    const row = {
      id: String(e.orderId), platform: net, action,
      label: e.label || `${action} ${platformName(net)}`,
      reward: Number(e.reward) || 0, target: e.target || '', target_url: e.targetUrl || '',
      left: 1, failedRetry: true, retryTries: Number(e.tries) || 0,
    };
    return { status: 'selected', row, retryOrder: e, retry: null };
  }
  return { status: 'none', reasons: {} };
}

// Deteksi notifikasi penolakan PR.Social (mis. task_not_confirmed / "Follow not confirmed").
async function refreshRejections(minIntervalMs = 30000) {
  if (now() - lastRejectionCheckAt < minIntervalMs) return;
  lastRejectionCheckAt = now();
  try {
    const r = await prApi('GET', '/api/notifications?page=1&limit=20');
    if (!r || !r.ok || !r.data) return;
    const d = r.data;
    const list = Array.isArray(d.notifications) ? d.notifications : [];
    const unread = Number(d.unread) || 0;
    const maxId = list.reduce((m, n) => Math.max(m, Number(n && n.id) || 0), 0);

    if (!rejectionTracker.notificationBaselineReady) {
      rejectionTracker.notificationBaselineReady = true;
      rejectionTracker.lastNotificationId = Math.max(Number(rejectionTracker.lastNotificationId) || 0, maxId);
      const latest = list[0];
      if (latest) {
        rejectionTracker.lastReason = {
          type: latest.type || '', title: latest.title || '', message: latest.message || '',
          createdAt: latest.created_at || '', at: now(),
        };
        if (unread > 0) {
          log(`PR.Social: ${unread} notifikasi belum dibaca. Terbaru: ${describeRejectionNotification(latest)}`, 'warn');
        }
      }
      saveRejectionTracker();
      return;
    }

    const lastId = Number(rejectionTracker.lastNotificationId) || 0;
    const fresh = list
      .filter(n => (Number(n && n.id) || 0) > lastId)
      .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
    if (fresh.length === 0) {
      if (maxId > lastId) {
        rejectionTracker.lastNotificationId = maxId;
        saveRejectionTracker();
      }
      return;
    }
    const newest = fresh[fresh.length - 1];
    rejectionTracker.lastReason = {
      type: newest.type || '', title: newest.title || '', message: newest.message || '',
      createdAt: newest.created_at || '', at: now(),
    };
    rejectionTracker.lastNotificationId = Math.max(lastId, maxId);
    log(`Notifikasi penolakan PR.Social (${fresh.length} baru): ${describeRejectionNotification(newest)}`, 'warn');
    if (fresh.length > 1) {
      const types = {};
      fresh.forEach(n => { types[n.type || 'notif'] = (types[n.type || 'notif'] || 0) + 1; });
      log(`Rincian penolakan baru: ${Object.entries(types).map(([k, v]) => `${k} ×${v}`).join(', ')}`, 'warn');
    }
    saveRejectionTracker();
  } catch {}
}

// Cocokkan baris my-tasks berstatus rejected dengan alasan notifikasi; masukkan target ke antrean coba ulang.
function handleRejectedRows(rows) {
  if (!Array.isArray(rows)) return;
  const nowTs = now();

  if (!rejectionTracker.rejectedBaselineReady) {
    rejectionTracker.rejectedBaselineReady = true;
    let seeded = 0;
    let newestRejected = null;
    for (const r of rows) {
      if (!r || r.status !== 'rejected') continue;
      const id = String(r.order_id ?? r.id ?? '');
      if (id && !rejectionTracker.seenRejectedIds.includes(id)) rejectionTracker.seenRejectedIds.push(id);
      if (!newestRejected) newestRejected = r;
      const atMs = Date.parse(r.at || '') || 0;
      const isRecent = !atMs || (nowTs - atMs) < 24 * HOUR_MS;
      if (seeded < 4 && isRecent && r.target) {
        if (addRetryTargetFromRow(r, describeTrackerReason(r))) seeded++;
      }
      const upBase = upsertRejectedFailedOrder(r, { rejectedNow: true, reason: describeTrackerReason(r) });
      if (upBase.entry) {
        noteCommentRejectionBreaker(upBase.entry, nowTs);
        noteLikeRejectionBreaker(upBase.entry, nowTs);
      }
    }
    if (newestRejected) {
      const label = newestRejected.label || `${newestRejected.action || 'task'} ${platformName(newestRejected.platform)}`;
      log(`PR.Social: task terakhir ditolak — ${label}${newestRejected.target ? ' (' + newestRejected.target + ')' : ''}. Alasan: ${describeTrackerReason(newestRejected)}`, 'warn');
    }
    if (seeded > 0) log(`${seeded} target yang ditolak masuk antrean coba ulang saat muncul lagi di daftar task.`, 'info');
    pruneFailedOrders();
    saveRejectionTracker();
    return;
  }

  let changed = false;
  for (const r of rows) {
    if (!r) continue;
    const status = String(r.status || '');
    if (status === 'rejected') {
      const id = String(r.order_id ?? r.id ?? '');
      if (!id) continue;
      const isNew = !rejectionTracker.seenRejectedIds.includes(id);
      const reason = describeTrackerReason(r);
      const label = r.label || `${r.action || 'task'} ${platformName(r.platform)}`;
      if (isNew) {
        rejectionTracker.seenRejectedIds.push(id);
        log(`Task ditolak PR.Social: ${label}${r.target ? ' → ' + r.target : ''}. Alasan: ${reason}`, 'warn');
        addRetryTargetFromRow(r, reason);
      }
      const up = upsertRejectedFailedOrder(r, { rejectedNow: true, reason });
      if (up.entry) {
        noteCommentRejectionBreaker(up.entry, nowTs);
        noteLikeRejectionBreaker(up.entry, nowTs);
      }
      if (up.changed) {
        changed = true;
        if (isNew) {
          // sudah dicatat di log di atas; antrean "Coba lagi" otomatis terisi lewat sync/refresh.
        } else if (up.requeued) {
          const tries = Number(up.entry && up.entry.tries) || 0;
          log(`Tugas ditolak ${label}${r.target ? ' → ' + r.target : ''} akan dicoba ulang (percobaan ${tries + 1}/${MAX_FAILED_ORDER_RETRIES}).`, 'warn');
        } else if (up.closed) {
          log(`Tugas ditolak ${label}${r.target ? ' → ' + r.target : ''} ditutup dari antrean coba ulang (batas ${MAX_FAILED_ORDER_RETRIES} percobaan).`, 'warn');
        }
      }
    } else if (status === 'approved') {
      if (clearRetryTargetForApproved(r)) changed = true;
      if (removeFailedOrderByApproved(r)) changed = true;
    }
  }
  if (changed) saveRejectionTracker();
}

function reconcilePendingReview(rows) {
  if (!Array.isArray(STATE.pendingReview)) STATE.pendingReview = [];
  const byId = new Map();
  for (const r of rows || []) {
    const id = String(r.order_id ?? r.id ?? '');
    if (id) byId.set(id, r);
  }
  let changed = false;
  if (byId.size > 0) {
    const before = STATE.pendingReview.length;
    STATE.pendingReview = STATE.pendingReview.filter(p => {
      const r = byId.get(String(p.orderId));
      if (!r) return true;
      return r.status === 'pending_review' || r.status === 'in_progress';
    });
    const existingIds = new Set(STATE.pendingReview.map(p => String(p.orderId)));
    for (const r of byId.values()) {
      if (r.status !== 'pending_review') continue;
      const id = String(r.order_id ?? r.id ?? '');
      if (!id || existingIds.has(id)) continue;
      const at = Date.parse(r.at || '') || now();
      STATE.pendingReview.unshift({
        orderId: id, platform: r.platform || '', action: r.action || '', label: r.label || '',
        reward: Number(r.reward) || 0, at, synced: true,
      });
      existingIds.add(id);
      changed = true;
    }
    if (STATE.pendingReview.length !== before) changed = true;
  }
  const cutoff = now() - 3 * DAY_MS;
  const pruned = STATE.pendingReview.filter(p => p && (Number(p.at) || 0) >= cutoff);
  if (pruned.length !== STATE.pendingReview.length) changed = true;
  STATE.pendingReview = pruned;
  if (STATE.pendingReview.length > 2000) {
    STATE.pendingReview.length = 2000;
    changed = true;
  }
  if (changed) put({ pendingReview: STATE.pendingReview }).catch(() => {});
}

function savePrSyncState() {
  put({
    prSync: {
      date: STATE.prTodayDate, today: STATE.prTodayUsd, todayTasks: STATE.prTodayTasks,
      total: STATE.prTotalUsd, counts: STATE.prCounts, at: STATE.prSyncAt,
      balance: STATE.prBalanceUsd, withdrawn: STATE.prWithdrawnUsd, withdrawnCount: STATE.prWithdrawnCount,
      withdrawPending: STATE.prWithdrawPendingUsd, withdrawPendingCount: STATE.prWithdrawPendingCount,
      savedPaymentCount: STATE.prSavedPaymentCount || 0,
      walletAt: STATE.prWalletAt || 0, walletError: STATE.prWalletError || '',
    },
  }).catch(() => {});
}

// Ringkasan dompet PR.Social dari GET /api/cabinet/wallet (angka sama dengan dashboard Dompet):
// balance = saldo tersedia, earned = total pendapatan, payouts.paid = total ditarik (n kali),
// payouts.waiting/pending/hot(hold|queue|sending) = penarikan yang masih diproses.
function normalizePrWalletData(data) {
  const d = data && typeof data === 'object' ? data : null;
  if (!d) return null;
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const payouts = d.payouts && typeof d.payouts === 'object' ? d.payouts : {};
  const paid = payouts.paid && typeof payouts.paid === 'object' ? payouts.paid : null;
  const waiting = payouts.waiting && typeof payouts.waiting === 'object' ? payouts.waiting : null;
  const hot = Array.isArray(payouts.hot) ? payouts.hot : [];
  const paidHot = hot.filter(r => r && r.kind === 'pay' && String(r.state || '').toLowerCase() === 'paid');
  let withdrawnUsd = paid ? num(paid.sum) : 0;
  let withdrawnCount = paid ? num(paid.n) : 0;
  if (!paid && paidHot.length) {
    withdrawnUsd = paidHot.reduce((s, r) => s + num(r.net != null ? r.net : r.amount), 0);
    withdrawnCount = paidHot.length;
  }
  const pendingHot = hot.filter(r => r && r.kind === 'pay' && ['hold', 'queue', 'sending'].includes(String(r.state || '').toLowerCase()));
  const hotPendingSum = pendingHot.reduce((s, r) => s + num(r.amount), 0);
  let withdrawPendingUsd = waiting ? num(waiting.sum) : 0;
  if (hotPendingSum > withdrawPendingUsd) withdrawPendingUsd = hotPendingSum;
  const withdrawPendingCount = Math.max(waiting ? num(waiting.n) : 0, pendingHot.length, num(payouts.pending));
  const earnedUsd = d.earned != null && Number.isFinite(Number(d.earned)) ? num(d.earned) : null;
  // Daftar metode pembayaran yang sudah tersimpan/dipilih user di halaman Dompet PR.Social.
  const withdraw = d.withdraw && typeof d.withdraw === 'object' ? d.withdraw : {};
  const methods = Array.isArray(withdraw.methods) ? withdraw.methods : [];
  const addresses = withdraw.addresses && typeof withdraw.addresses === 'object' ? withdraw.addresses : {};
  let savedPaymentCount = 0;
  for (const m of methods) {
    if (!m || !m.id) continue;
    const stored = addresses[String(m.id).toLowerCase()];
    const addr = stored && typeof stored === 'object' ? String(stored.address || '').trim() : '';
    if (addr) savedPaymentCount++;
  }
  if (!methods.length) {
    for (const stored of Object.values(addresses)) {
      const addr = stored && typeof stored === 'object' ? String(stored.address || '').trim() : '';
      if (addr) savedPaymentCount++;
    }
  }
  return {
    ok: true,
    balanceUsd: d.balance != null && Number.isFinite(Number(d.balance)) ? num(d.balance) : null,
    earnedUsd,
    withdrawnUsd: Number(withdrawnUsd.toFixed(4)),
    withdrawnCount,
    withdrawPendingUsd: Number(withdrawPendingUsd.toFixed(4)),
    withdrawPendingCount,
    savedPaymentCount,
    restricted: !!d.restricted,
    fetchedAt: now(),
  };
}

function applyPrWalletData(data) {
  const sum = normalizePrWalletData(data);
  if (!sum) return null;
  STATE.prBalanceUsd = sum.balanceUsd;
  STATE.prWithdrawnUsd = sum.withdrawnUsd;
  STATE.prWithdrawnCount = sum.withdrawnCount;
  STATE.prWithdrawPendingUsd = sum.withdrawPendingUsd;
  STATE.prWithdrawPendingCount = sum.withdrawPendingCount;
  STATE.prSavedPaymentCount = Number(sum.savedPaymentCount) || 0;
  if (sum.earnedUsd != null) STATE.prTotalUsd = sum.earnedUsd;
  STATE.prWalletAt = sum.fetchedAt;
  STATE.prWalletError = '';
  savePrSyncState();
  return sum;
}

let lastPrWalletAt = 0;
async function refreshPrWalletSummary(minIntervalMs = 60000) {
  if (now() - lastPrWalletAt < minIntervalMs) return null;
  lastPrWalletAt = now();
  try {
    const wr = await prApi('GET', '/api/cabinet/wallet');
    if (!wr || wr.status === 401) return null;
    if (!wr.ok || !wr.data) {
      STATE.prWalletError = `Gagal membaca dompet PR.Social (${wr.code || wr.status || 'error'})`;
      return null;
    }
    const sum = applyPrWalletData(wr.data);
    broadcastState();
    return sum;
  } catch (e) {
    STATE.prWalletError = `Gagal membaca dompet PR.Social: ${e.message}`;
    return null;
  }
}

function applyMyTasksData(d) {
  if (!d || typeof d !== 'object') return;
  const periods = d.periods || {};
  const today = periods.today || {};
  if (typeof today.sum === 'number' && Number.isFinite(today.sum)) {
    STATE.prTodayUsd = today.sum;
    STATE.prTodayTasks = Number(today.tasks) || 0;
    STATE.prTodayDate = getLocalDateKey();
  }
  if (periods.all && typeof periods.all.sum === 'number' && Number.isFinite(periods.all.sum)) {
    STATE.prTotalUsd = periods.all.sum;
  } else if (periods.month && typeof periods.month.sum === 'number' && Number.isFinite(periods.month.sum)) {
    STATE.prTotalUsd = periods.month.sum;
  }
  const counts = d.counts && d.counts.manual && typeof d.counts.manual === 'object'
    ? d.counts.manual
    : (d.counts && typeof d.counts === 'object' ? d.counts : null);
  if (counts) {
    STATE.prCounts = {
      inProgress: Number(counts.in_progress) || 0,
      pendingReview: Number(counts.pending_review) || 0,
      rejected: Number(counts.rejected) || 0,
      approved: Number(counts.approved) || 0,
      total: Number(counts.total) || 0,
    };
  }
  const rows = d.list && Array.isArray(d.list.rows) ? d.list.rows : [];
  reconcilePendingReview(rows);
  handleRejectedRows(rows);
  STATE.prSyncAt = now();
  const syncKey = JSON.stringify([
    STATE.prTodayDate, STATE.prTodayUsd, STATE.prTodayTasks, STATE.prTotalUsd, STATE.prCounts,
    STATE.prBalanceUsd, STATE.prWithdrawnUsd, STATE.prWithdrawnCount, STATE.prWithdrawPendingUsd,
    STATE.prWithdrawPendingCount, STATE.prSavedPaymentCount, STATE.prWalletAt,
  ]);
  if (syncKey !== lastPrSyncKey) {
    lastPrSyncKey = syncKey;
    savePrSyncState();
  }
}

async function refreshMyTasks(minIntervalMs = 30000) {
  if (now() - lastMyTasksAt < minIntervalMs) return;
  lastMyTasksAt = now();
  try {
    const r = await prApi('GET', '/api/cabinet/my-tasks');
    if (r && r.ok && r.data) applyMyTasksData(r.data);
  } catch {}
}

async function addPendingReview(task) {
  if (!Array.isArray(STATE.pendingReview)) STATE.pendingReview = [];
  const cutoff = now() - 3 * DAY_MS;
  const id = String(task.id);
  STATE.pendingReview = STATE.pendingReview.filter(p => p && p.at >= cutoff && String(p.orderId) !== id);
  STATE.pendingReview.unshift({
    orderId: id, platform: task.platform, action: task.action,
    label: task.label, reward: Number(task.reward) || 0, at: now(),
  });
  if (STATE.pendingReview.length > 2000) STATE.pendingReview.length = 2000;
  await put({ pendingReview: STATE.pendingReview }).catch(() => {});
  broadcastState();
}

// ─── Auto Tarik Saldo (opsional, default NONAKTIF) ────────────────────────────
function floorUsdCents(v) {
  const n = Number(v) || 0;
  return Math.floor((n + 1e-9) * 100) / 100;
}
function fmtUsd2(v) { return '$' + (Number(v) || 0).toFixed(2); }
function fmtUsd4(v) { return '$' + (Number(v) || 0).toFixed(4); }
function shortWalletAddr(a) {
  const s = String(a || '');
  return s.length > 14 ? s.slice(0, 6) + '…' + s.slice(-4) : s;
}
function autoWithdrawCardNoOk(a) {
  const d = String(a || '').replace(/[\s-]/g, '');
  if (!/^\d{16,19}$/.test(d)) return false;
  let sum = 0, dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let x = d.charCodeAt(i) - 48;
    if (dbl) { x *= 2; if (x > 9) x -= 9; }
    sum += x; dbl = !dbl;
  }
  return sum % 10 === 0;
}
function autoWithdrawMethodInfo(id) {
  const k = String(id || '').toLowerCase();
  return AUTO_WITHDRAW_METHODS[k] || null;
}
function autoWithdrawMethodLabel(id) {
  const info = autoWithdrawMethodInfo(id);
  return info ? info.label : String(id || 'metode');
}
function shortWithdrawWallet(id, address) {
  const a = String(address || '');
  const info = autoWithdrawMethodInfo(id);
  if (info && info.card) return a.length >= 4 ? '•••• ' + a.slice(-4) : a;
  return shortWalletAddr(a);
}
function autoWithdrawMethodMin(m, feePct) {
  let min = Math.max(0.01, Number(m && m.min) || 0.10);
  const pct = m && m.fee_pct != null ? Number(m.fee_pct) : (Number(feePct) || 0);
  const rate = Number(m && m.rate) || 0;
  const minFiat = Number(m && m.min_fiat) || 0;
  if (m && m.fiat && rate > 0 && minFiat > 0) {
    const cardMin = Math.ceil((minFiat / rate / (1 - pct / 100)) * 100 - 1e-6) / 100;
    if (Number.isFinite(cardMin)) min = Math.max(min, cardMin);
  }
  return min;
}
function autoWithdrawFee(amount, m, feePct) {
  const pct = m && m.fee_pct != null ? Number(m.fee_pct) : (Number(feePct) || 0);
  const fix = Number(m && m.fee) || 0;
  const fee = Math.round((Number(amount) || 0) * 1e4 * pct / 100) / 1e4 + fix;
  return Math.max(0, Number(fee.toFixed(4)));
}
// Pilih otomatis metode penarikan yang tersedia di PR.Social + alamat tersimpan yang valid.
function pickAutoWithdrawMethod(w, available, threshold) {
  const methods = Array.isArray(w && w.methods) ? w.methods : [];
  const addresses = (w && w.addresses && typeof w.addresses === 'object') ? w.addresses : {};
  const lastIds = w && w.last && typeof w.last === 'object' ? Object.keys(w.last).map(k => String(k).toLowerCase()) : [];
  const feePct = Number(w && w.fee_pct) || 0;
  const all = [];
  const invalid = [];
  let supportedCount = 0;
  for (let i = 0; i < methods.length; i++) {
    const m = methods[i];
    if (!m || !m.id) continue;
    const id = String(m.id).toLowerCase();
    const info = autoWithdrawMethodInfo(id);
    if (!info || typeof info.test !== 'function') continue;
    supportedCount++;
    const stored = addresses[id] && typeof addresses[id] === 'object' ? addresses[id] : null;
    const addr = String((stored && stored.address) || '').trim();
    if (!addr) continue;
    if (!info.test(addr)) { invalid.push({ id, info, label: info.label }); continue; }
    const status = stored && stored.refused ? 'refused' : (stored && stored.review ? 'review' : 'ok');
    all.push({
      id, method: m, info, address: addr,
      min: autoWithdrawMethodMin(m, feePct),
      label: info.label, status, order: i,
      lastUsed: lastIds.includes(id) ? lastIds.indexOf(id) : -1,
    });
  }
  const ready = all.filter(c => c.status === 'ok' && available + 1e-9 >= Math.max(threshold, c.min));
  if (ready.length) {
    ready.sort((a, b) => {
      const aLast = a.lastUsed >= 0 ? 0 : 1, bLast = b.lastUsed >= 0 ? 0 : 1;
      if (aLast !== bLast) return aLast - bLast;
      if (aLast === 0 && a.lastUsed !== b.lastUsed) return a.lastUsed - b.lastUsed;
      const aPref = a.id === AUTO_WITHDRAW_PREFERRED_METHOD ? 0 : 1;
      const bPref = b.id === AUTO_WITHDRAW_PREFERRED_METHOD ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
      if (Math.abs(a.min - b.min) > 1e-9) return a.min - b.min;
      return a.order - b.order;
    });
    return { chosen: ready[0], all };
  }
  const okAddr = all.filter(c => c.status === 'ok');
  if (okAddr.length) {
    okAddr.sort((a, b) => a.min - b.min || a.order - b.order);
    return { chosen: null, needs: okAddr[0], all };
  }
  const blocked = all.find(c => c.status === 'refused') || all.find(c => c.status === 'review');
  if (blocked) return { chosen: null, blocked, all };
  if (invalid.length) return { chosen: null, invalid: invalid[0], all };
  return { chosen: null, none: true, supportedCount, all };
}
function parseServerDateMs(s) {
  if (!s) return 0;
  const t = String(s).trim();
  if (!t) return 0;
  const norm = /[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t.replace(' ', 'T') : t.replace(' ', 'T') + 'Z';
  const ms = Date.parse(norm);
  return Number.isFinite(ms) ? ms : 0;
}
function newAutoWithdrawKey() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  try {
    const arr = new Uint8Array(24);
    crypto.getRandomValues(arr);
    for (let i = 0; i < 24; i++) out += chars[arr[i] % chars.length];
  } catch {
    for (let i = 0; i < 24; i++) out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
function sanitizeAutoWithdrawState(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let pending = null;
  if (r.pending && typeof r.pending === 'object' && r.pending.key) {
    pending = {
      key: String(r.pending.key).slice(0, 64),
      id: r.pending.id != null && String(r.pending.id) !== '' ? String(r.pending.id) : null,
      amount: Math.max(0, Number(r.pending.amount) || 0),
      method: String(r.pending.method || AUTO_WITHDRAW_PREFERRED_METHOD).toLowerCase(),
      address: String(r.pending.address || ''),
      submittedAt: Number(r.pending.submittedAt) || 0,
      holdUntil: Number(r.pending.holdUntil) || 0,
      lastStatus: String(r.pending.lastStatus || ''),
    };
  }
  const statuses = ['idle', 'pending', 'uncertain', 'retry_wait', 'gave_up', 'blocked'];
  let status = statuses.includes(r.status) ? r.status : 'idle';
  if (pending && status !== 'pending' && status !== 'uncertain') status = 'pending';
  if (!pending && (status === 'pending' || status === 'uncertain')) status = 'idle';
  return {
    status,
    pending,
    retryCount: Math.max(0, Math.min(AUTO_WITHDRAW_MAX_RETRIES, Math.round(Number(r.retryCount) || 0))),
    retryAfter: Number(r.retryAfter) || 0,
    lastCheckedAt: Number(r.lastCheckedAt) || 0,
    lastPaidId: String(r.lastPaidId || ''),
    lastMessage: String(r.lastMessage || '').slice(0, 240),
    blockedKey: String(r.blockedKey || '').slice(0, 200),
  };
}
function saveAutoWithdrawState() {
  put({
    autoWithdrawState: {
      ...autoWithdrawState,
      pending: autoWithdrawState.pending ? { ...autoWithdrawState.pending } : null,
    },
  }).catch(() => {});
}
function resetAutoWithdrawEpisode() {
  if (autoWithdrawState.pending) return;
  autoWithdrawState.status = 'idle';
  autoWithdrawState.retryCount = 0;
  autoWithdrawState.retryAfter = 0;
  autoWithdrawState.blockedKey = '';
  autoWithdrawState.lastCheckedAt = 0;
  autoWithdrawState.lastMessage = '';
  saveAutoWithdrawState();
}
function autoWithdrawNotify(title, message) {
  try {
    notify('tuntasin_wd_' + now() + '_' + Math.floor(Math.random() * 1000), title, message);
  } catch {}
}
function autoWithdrawBlockData(blockKey, message) {
  if (autoWithdrawState.blockedKey === blockKey) return;
  autoWithdrawState.blockedKey = blockKey;
  autoWithdrawState.lastMessage = message;
  saveAutoWithdrawState();
  log(`Auto tarik saldo ditunda: ${message}`, 'warn');
  autoWithdrawNotify('Tuntasin: Auto Tarik Saldo Ditunda', message);
}
function autoWithdrawClearBlock(save = true) {
  if (!autoWithdrawState.blockedKey) return;
  if (autoWithdrawState.blockedKey === 'no_saved_payment') autoWithdrawState.lastMessage = '';
  autoWithdrawState.blockedKey = '';
  if (save) saveAutoWithdrawState();
}
function handleAutoWithdrawCreateError(code, httpStatus, methodLabel = 'metode penarikan') {
  const st = autoWithdrawState;
  const manualCodes = {
    SUSPICIOUS: 'Akun PR.Social ditandai mencurigakan — auto tarik saldo dihentikan. Cek halaman Dompet/dukungan.',
    EMAIL_UNVERIFIED: 'Email PR.Social belum terverifikasi — verifikasi dulu sebelum menarik saldo.',
    BAD_ADDRESS: `Alamat ${methodLabel} ditolak PR.Social — periksa alamat di halaman Dompet.`,
    ADDRESS_TAKEN: `Alamat ${methodLabel} sudah dipakai akun lain.`,
    ADDRESS_BLOCKED: `Alamat ${methodLabel} diblokir PR.Social.`,
    ADDRESS_KEPT: `Alamat ${methodLabel} tidak sesuai alamat tersimpan — auto-withdraw tidak mengganti alamat.`,
    SOFTWARE_RETURN_NEEDED: 'PR.Social meminta pengembalian dana software sebelum penarikan.',
  };
  if (manualCodes[code]) {
    st.status = 'blocked';
    st.blockedKey = 'api:' + code;
    st.retryAfter = 0;
    st.lastMessage = manualCodes[code];
    saveAutoWithdrawState();
    log(`Auto tarik saldo dihentikan: ${manualCodes[code]} (${code})`, 'error');
    autoWithdrawNotify('Tuntasin: Auto Tarik Saldo Dihentikan', manualCodes[code]);
    return;
  }
  const tempCodes = {
    INSUFFICIENT_BALANCE: 'Saldo tidak mencukupi saat permintaan diproses — coba lagi nanti.',
    TOO_MANY_PENDING: 'Masih ada permintaan penarikan lain yang menunggu — auto-withdraw menunggu sampai selesai.',
    WITHDRAWALS_PAUSED: 'Penarikan PR.Social sedang dijeda sementara.',
    METHOD_OFF: `Metode ${methodLabel} sedang dinonaktifkan sementara.`,
    BAD_METHOD: `Metode ${methodLabel} tidak dikenali server.`,
    REJECT_COOLDOWN: 'Masih dalam cooldown penarikan PR.Social.',
    BELOW_MINIMUM: 'Jumlah di bawah minimum PR.Social.',
    PROMO_LOCKED: 'Sebagian saldo bonus belum bisa ditarik sampai payout pertama.',
    CARD_FUNDS: 'Saldo dari top-up kartu tidak bisa ditarik.',
    RATE_UNAVAILABLE: 'Kurs metode tidak tersedia sementara.',
    SOFTWARE_HOLD: 'Penarikan ditahan sementara oleh PR.Social.',
    SOFTWARE_CHECKING: 'PR.Social masih memeriksa akun — coba lagi nanti.',
  };
  const msg = tempCodes[code] || `Permintaan ditolak PR.Social (${code || 'HTTP ' + httpStatus}).`;
  st.lastMessage = msg;
  saveAutoWithdrawState();
  logThrottled(`Auto tarik saldo ditunda: ${msg}`, 120000, 'warn');
}
async function findAutoWithdrawPayoutInHistory(id) {
  if (!id) return null;
  const res = await prApi('GET', '/api/cabinet/wallet/list?type=pay');
  if (!res || !res.ok || !res.data) return null;
  const rows = res.data.list && Array.isArray(res.data.list.rows) ? res.data.list.rows : [];
  return rows.find(r => r && r.kind === 'pay' && String(r.n) === String(id)) || null;
}
async function findRecentAutoWithdrawRow(pending, hot) {
  const match = (r) => {
    if (!r || r.kind !== 'pay') return false;
    if (String(r.method || '') !== String(pending.method || '')) return false;
    if (Math.abs((Number(r.amount) || 0) - (Number(pending.amount) || 0)) > 1e-6) return false;
    const atMs = parseServerDateMs(r.at);
    return !!atMs && !!pending.submittedAt && atMs >= pending.submittedAt - 120000 && atMs <= now() + 120000;
  };
  for (const r of (Array.isArray(hot) ? hot : [])) if (match(r)) return r;
  const res = await prApi('GET', '/api/cabinet/wallet/list?type=pay');
  const rows = res && res.ok && res.data && res.data.list && Array.isArray(res.data.list.rows) ? res.data.list.rows : [];
  return rows.find(match) || null;
}
async function reconcileAutoWithdrawPending(data, hot, id) {
  const st = autoWithdrawState;
  const pending = st.pending;
  if (!pending) return 'none';
  const payouts = (data && data.payouts) || {};
  const waiting = Number(payouts.waiting && payouts.waiting.n) || 0;
  const pendCount = Number(payouts.pending) || 0;
  const hotWaiting = (Array.isArray(hot) ? hot : []).some(r =>
    r && r.kind === 'pay' && ['hold', 'queue', 'sending'].includes(String(r.state || '').toLowerCase()));
  let row = null;
  if (pending.id) {
    row = (Array.isArray(hot) ? hot : []).find(r => r && r.kind === 'pay' && String(r.n) === String(pending.id)) || null;
    if (!row) row = await findAutoWithdrawPayoutInHistory(pending.id);
  } else {
    row = await findRecentAutoWithdrawRow(pending, hot);
    if (row && row.n != null) {
      pending.id = String(row.n);
      pending.amount = Number(row.amount) || pending.amount;
      pending.holdUntil = parseServerDateMs(row.hold_until);
    }
  }
  if (!alive(id)) return 'stop';
  if (!row) {
    if (pending.id) {
      if (pendCount > 0 || waiting > 0 || hotWaiting) {
        saveAutoWithdrawState();
        return 'wait';
      }
      if (now() - Number(pending.submittedAt || 0) > 60 * 60 * 1000) {
        st.pending = null;
        st.status = 'blocked';
        st.blockedKey = 'pending_missing';
        st.lastMessage = `Permintaan penarikan #${pending.id} tidak ditemukan di dompet PR.Social.`;
        saveAutoWithdrawState();
        log(`Auto tarik saldo: ${st.lastMessage} Auto-withdraw dihentikan sementara — cek manual lalu mulai ulang bot.`, 'error');
        autoWithdrawNotify('Tuntasin: Auto Tarik Saldo Terhenti', st.lastMessage);
        return 'stop';
      }
      return 'wait';
    }
    const elapsed = now() - Number(pending.submittedAt || 0);
    if (elapsed < AUTO_WITHDRAW_UNCERTAIN_RECHECK_MS) return 'wait';
    if (pendCount > 0 || waiting > 0 || hotWaiting) return 'wait';
    log('Auto tarik saldo: permintaan sebelumnya tidak ditemukan di dompet PR.Social — menganggap belum terkirim dan mencoba lagi.', 'warn');
    st.pending = null;
    st.status = 'idle';
    saveAutoWithdrawState();
    return 'cleared';
  }
  const state = String(row.state || '').toLowerCase();
  const rowAmt = Number(row.amount) || pending.amount || 0;
  const prevStatus = pending.lastStatus;
  if (row.method) pending.method = String(row.method).toLowerCase();
  const methodLabel = autoWithdrawMethodLabel(pending.method);
  const addrShort = shortWithdrawWallet(pending.method, pending.address);
  pending.id = row.n != null ? String(row.n) : pending.id;
  pending.amount = rowAmt;
  pending.holdUntil = parseServerDateMs(row.hold_until) || pending.holdUntil || 0;
  pending.lastStatus = state;
  if (['hold', 'queue', 'sending'].includes(state)) {
    if (state !== prevStatus) {
      const statusLabel = state === 'hold' ? 'masa hold keamanan' : state === 'queue' ? 'antrean pencairan' : 'sedang dikirim';
      log(`Auto tarik saldo #${pending.id}: ${statusLabel} (${fmtUsd2(rowAmt)} ke ${methodLabel} ${addrShort}).`, 'info');
    }
    st.status = 'pending';
    saveAutoWithdrawState();
    return 'wait';
  }
  if (state === 'paid') {
    const tx = String(row.tx || '');
    const net = Number(row.net != null ? row.net : rowAmt) || rowAmt;
    st.pending = null;
    st.retryCount = 0;
    st.retryAfter = 0;
    st.status = 'idle';
    st.lastPaidId = String(pending.id || '');
    st.lastMessage = `#${pending.id} dibayar ${fmtUsd2(net)}${tx ? ' · tx ' + tx.slice(0, 12) + '…' : ''}`;
    st.blockedKey = '';
    st.lastCheckedAt = now();
    saveAutoWithdrawState();
    log(`Auto tarik saldo BERHASIL: #${pending.id} ${fmtUsd2(net)} sudah dicairkan ke ${methodLabel} ${addrShort}${tx ? ' · tx ' + tx.slice(0, 18) + '…' : ''}.`, 'success');
    autoWithdrawNotify('Tuntasin: Penarikan Berhasil', `Penarikan #${pending.id} sebesar ${fmtUsd2(net)} sudah dicairkan ke ${methodLabel} ${addrShort}.`);
    return 'stop';
  }
  if (state === 'rejected' || state === 'cancelled') {
    const why = String(row.why || '').trim();
    st.pending = null;
    st.lastCheckedAt = now();
    st.blockedKey = '';
    if (st.retryCount < AUTO_WITHDRAW_MAX_RETRIES) {
      st.retryCount += 1;
      st.status = 'retry_wait';
      st.retryAfter = now() + AUTO_WITHDRAW_RETRY_DELAY_MS;
      st.lastMessage = `#${pending.id} ${state === 'cancelled' ? 'dibatalkan' : 'ditolak'}${why ? ' (' + why + ')' : ''}`;
      saveAutoWithdrawState();
      const mins = Math.round(AUTO_WITHDRAW_RETRY_DELAY_MS / 60000);
      log(`Auto tarik saldo: permintaan #${pending.id} ${state === 'cancelled' ? 'dibatalkan' : 'ditolak'} PR.Social${why ? ' (' + why + ')' : ''}. Dana kembali ke saldo; coba lagi otomatis ${st.retryCount}/${AUTO_WITHDRAW_MAX_RETRIES} dalam ±${mins} menit.`, 'warn');
      autoWithdrawNotify(`Tuntasin: Penarikan ${state === 'cancelled' ? 'Dibatalkan' : 'Ditolak'} — Akan Dicoba Lagi`, `Penarikan #${pending.id} (${fmtUsd2(rowAmt)}) ${state === 'cancelled' ? 'dibatalkan' : 'ditolak'}${why ? ': ' + why : ''}. Dana kembali ke saldo; bot akan mencoba lagi (${st.retryCount}/${AUTO_WITHDRAW_MAX_RETRIES}) ±${mins} menit lagi.`);
    } else {
      st.status = 'gave_up';
      st.retryAfter = 0;
      st.lastMessage = `#${pending.id} ${state === 'cancelled' ? 'dibatalkan' : 'ditolak'} — batas coba ulang tercapai`;
      saveAutoWithdrawState();
      log(`Auto tarik saldo: permintaan #${pending.id} ${state === 'cancelled' ? 'dibatalkan' : 'ditolak'} lagi${why ? ' (' + why + ')' : ''}. Batas coba ulang ${AUTO_WITHDRAW_MAX_RETRIES}× tercapai — berhenti mencoba otomatis; cek manual lalu mulai ulang bot atau ubah setelan.`, 'error');
      autoWithdrawNotify('Tuntasin: Auto Tarik Saldo Berhenti', `Penarikan #${pending.id} (${fmtUsd2(rowAmt)}) ditolak lagi${why ? ': ' + why : ''}. Sudah dicoba ulang ${AUTO_WITHDRAW_MAX_RETRIES}×; auto-withdraw berhenti sampai bot dijalankan ulang atau setelan diubah.`);
    }
    return 'stop';
  }
  saveAutoWithdrawState();
  return 'wait';
}
async function maybeAutoWithdraw(id = runId) {
  if (!prsEnabled) return; // auto tarik saldo khusus mode PR.Social
  if (!autoWithdrawEnabled) return;
  if (!alive(id)) return;
  const st = autoWithdrawState;
  const ts = now();
  if (st.status === 'gave_up' || st.status === 'blocked') return;
  if (autoWithdrawInFlight) return;
  if (st.status === 'retry_wait') {
    if (ts < Number(st.retryAfter || 0)) return;
    st.status = 'idle';
    st.retryAfter = 0;
    saveAutoWithdrawState();
  }
  const interval = st.pending ? AUTO_WITHDRAW_PENDING_INTERVAL_MS : AUTO_WITHDRAW_CHECK_INTERVAL_MS;
  if (ts - (Number(st.lastCheckedAt) || 0) < interval) return;
  autoWithdrawInFlight = true;
  st.lastCheckedAt = ts;
  saveAutoWithdrawState();
  try {
    const wr = await prApi('GET', '/api/cabinet/wallet');
    if (!alive(id)) return;
    if (!wr || wr.status === 401 || wr.code === 'NO_SESSION' || wr.htmlResponse) {
      await handleSessionExpired();
      return;
    }
    if (!wr.ok || !wr.data) {
      logThrottled(`Auto tarik saldo: gagal membaca dompet PR.Social (${wr.code || wr.status || 'ERROR'}).`, 120000, 'warn');
      return;
    }
    const data = wr.data || {};
    applyPrWalletData(data);
    const w = data.withdraw || {};
    const payouts = data.payouts || {};
    const hot = Array.isArray(payouts.hot) ? payouts.hot : [];
    if (st.pending) {
      const rec = await reconcileAutoWithdrawPending(data, hot, id);
      if (!alive(id)) return;
      if (rec !== 'cleared') return;
    }
    if (st.status === 'gave_up' || st.status === 'blocked') return;
    if (w.email && w.email.required && !w.email.verified) {
      autoWithdrawBlockData('email_unverified', 'Email PR.Social belum terverifikasi — auto tarik saldo ditunda.');
      return;
    }
    if (data.restricted) {
      autoWithdrawBlockData('restricted', 'Akun PR.Social sedang dibatasi — penarikan tidak tersedia.');
      return;
    }
    if (w.paused) {
      logThrottled('Auto tarik saldo: penarikan PR.Social sedang dijeda sementara.', 300000, 'warn');
      return;
    }
    if (w.problem) {
      const pb = typeof w.problem === 'string' ? w.problem : JSON.stringify(w.problem);
      autoWithdrawBlockData('problem:' + pb.slice(0, 80), `PR.Social menahan penarikan: ${pb.slice(0, 180)}`);
      return;
    }
    const coolMs = parseServerDateMs(w.cooldown_until);
    if (coolMs > now()) {
      logThrottled(`Auto tarik saldo: masih cooldown PR.Social sampai ${new Date(coolMs).toLocaleString('id-ID')}.`, 300000, 'warn');
      return;
    }
    const waiting = Number(payouts.waiting && payouts.waiting.n) || 0;
    const pendCount = Number(payouts.pending) || 0;
    const waitMax = Number(w.wait_max) || 0;
    const hotWaiting = hot.some(r => r && r.kind === 'pay' && ['hold', 'queue', 'sending'].includes(String(r.state || '').toLowerCase()));
    if (waiting > 0 || pendCount > 0 || hotWaiting || (waitMax > 0 && pendCount >= waitMax)) {
      logThrottled('Auto tarik saldo: masih ada permintaan penarikan yang menunggu/diproses — belum submit baru.', 300000, 'info');
      return;
    }
    const bal = Number(data.balance) || 0;
    const locked = (Number(w.card_locked) || 0) + (Number(w.promo_locked) || 0) + (Number(w.sw_held) || 0);
    const available = Math.max(0, bal - locked);
    const threshold = Math.max(0.10, Number(autoWithdrawMin) || 0.50);
    const pick = pickAutoWithdrawMethod(w, available, threshold);
    // Aturan: kalau belum ada metode/alamat pembayaran yang dipilih & tersimpan user di PR.Social,
    // auto-withdraw DILEWATI (tidak submit, tidak diulang-ulang) — tarik manual di halaman Dompet.
    const hasSavedPayment = !!(pick.chosen || pick.needs || pick.blocked || pick.invalid || (pick.all && pick.all.length));
    if (!hasSavedPayment) {
      autoWithdrawBlockData('no_saved_payment', 'Belum ada metode/alamat pembayaran tersimpan di PR.Social — auto-withdraw dilewati, tarik manual di halaman Dompet PR.Social.');
      return;
    }
    if (autoWithdrawState.blockedKey === 'no_saved_payment') autoWithdrawClearBlock(false);
    if (available + 1e-9 < threshold) {
      autoWithdrawClearBlock();
      return;
    }
    if (!pick.chosen) {
      if (pick.blocked) {
        const b = pick.blocked;
        if (b.status === 'refused') autoWithdrawBlockData('address_refused:' + b.id, `Alamat ${b.label} ditolak PR.Social — periksa di halaman Dompet.`);
        else autoWithdrawBlockData('address_review:' + b.id, `Alamat ${b.label} baru sedang ditinjau tim PR.Social — penarikan menunggu keputusan.`);
      } else if (pick.invalid) {
        autoWithdrawBlockData('address_invalid:' + pick.invalid.id, `Alamat ${pick.invalid.label} tersimpan tidak valid — periksa di halaman Dompet PR.Social.`);
      } else if (pick.needs) {
        logThrottled(`Auto tarik saldo: saldo tersedia ${fmtUsd4(available)} belum cukup untuk ${pick.needs.label} (butuh ${fmtUsd2(Math.max(threshold, pick.needs.min))}; min metode ${fmtUsd2(pick.needs.min)}).`, 600000, 'info');
      } else if (pick.supportedCount === 0) {
        autoWithdrawBlockData('no_saved_payment', 'Tidak ada metode penarikan yang tersedia di PR.Social — auto-withdraw dilewati, tarik manual di halaman Dompet.');
      } else {
        autoWithdrawBlockData('no_saved_payment', 'Belum ada metode/alamat pembayaran tersimpan di PR.Social — auto-withdraw dilewati, tarik manual di halaman Dompet PR.Social.');
      }
      return;
    }
    const chosen = pick.chosen;
    const method = chosen.method;
    const methodId = chosen.id;
    const methodLabel = chosen.label;
    const addr = chosen.address;
    const minAmount = chosen.min;
    const amount = floorUsdCents(available);
    if (amount < minAmount || amount < threshold - 1e-9) {
      logThrottled(`Auto tarik saldo: saldo tersedia ${fmtUsd4(available)} belum cukup untuk ${methodLabel} (butuh ${fmtUsd2(Math.max(threshold, minAmount))}).`, 600000, 'info');
      return;
    }
    autoWithdrawClearBlock(false);
    const key = newAutoWithdrawKey();
    st.pending = { key, id: null, amount, method: methodId, address: addr, submittedAt: now(), holdUntil: 0, lastStatus: 'submitting' };
    st.status = 'pending';
    st.lastMessage = 'mengirim permintaan...';
    st.blockedKey = '';
    saveAutoWithdrawState();
    log(`Auto tarik saldo: mengirim permintaan ${fmtUsd2(amount)} ke ${methodLabel} ${shortWithdrawWallet(methodId, addr)} (saldo tersedia ${fmtUsd4(available)}, threshold ${fmtUsd2(threshold)})...`, 'info');
    const post = await prApi('POST', '/api/wallet/withdraw', { amount, method: methodId, wallet_address: addr, key });
    if (!alive(id)) return;
    if (post.status === 401 || post.code === 'NO_SESSION' || post.htmlResponse) {
      st.status = 'uncertain';
      st.pending.submittedAt = now();
      st.lastMessage = 'sesi PR.Social berakhir saat submit';
      saveAutoWithdrawState();
      await handleSessionExpired();
      return;
    }
    if (post.ok && post.data) {
      const idv = post.data.withdrawalId != null ? String(post.data.withdrawalId) : '';
      const retAmt = Number(post.data.amount) || amount;
      const holdUntil = parseServerDateMs(post.data.holdUntil);
      st.pending.id = idv || null;
      st.pending.amount = retAmt;
      st.pending.holdUntil = holdUntil;
      st.pending.lastStatus = 'hold';
      st.status = 'pending';
      st.lastCheckedAt = now();
      st.lastMessage = `#${idv || '?'} dibuat`;
      saveAutoWithdrawState();
      const holdTxt = holdUntil ? ` Hold s/d ${new Date(holdUntil).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}.` : '';
      const fee = autoWithdrawFee(retAmt, method, w.fee_pct);
      const net = Math.max(0, Number((retAmt - fee).toFixed(4)));
      const feeTxt = fee > 0 ? ` Biaya ${fmtUsd2(fee)}, diterima ±${fmtUsd2(net)}.` : '';
      log(`Auto tarik saldo: permintaan #${idv || '?'} dibuat — ${fmtUsd2(retAmt)} ke ${methodLabel} ${shortWithdrawWallet(methodId, addr)}.${feeTxt}${holdTxt} Tidak submit lagi sampai lunas.`, 'success');
      autoWithdrawNotify('Tuntasin: Permintaan Tarik Saldo Dibuat', `Permintaan #${idv || '?'} sebesar ${fmtUsd2(retAmt)} ke ${methodLabel} ${shortWithdrawWallet(methodId, addr)} dibuat.${feeTxt}${holdTxt}`);
      telegramEvent(`💸 <b>Auto tarik PR.Social</b>\nPermintaan #${telegramHtml(idv || '?')} sebesar ${telegramHtml(fmtUsd2(retAmt))} ke ${telegramHtml(methodLabel)} dibuat.${telegramHtml(holdTxt)}`);
      return;
    }
    const code = String(post.code || '');
    const httpStatus = Number(post.status) || 0;
    if (httpStatus === 0 || code === 'NETWORK' || code === 'SERVER' || httpStatus >= 500 || post.error) {
      st.pending.submittedAt = now();
      st.status = 'uncertain';
      st.lastMessage = `hasil submit belum pasti (${code || httpStatus || post.error || 'network'})`;
      saveAutoWithdrawState();
      log(`Auto tarik saldo: hasil permintaan belum pasti (${code || httpStatus || post.error || 'network'}). Bot memeriksa dompet dulu sebelum mengirim ulang.`, 'warn');
      return;
    }
    st.pending = null;
    st.status = 'idle';
    st.lastMessage = `ditolak server: ${code || httpStatus}`;
    handleAutoWithdrawCreateError(code, httpStatus, methodLabel);
    saveAutoWithdrawState();
  } catch (e) {
    logThrottled(`Auto tarik saldo error: ${e && e.message ? e.message : e}`, 60000, 'warn');
  } finally {
    autoWithdrawInFlight = false;
  }
}

// ─── Loop Utama (diperbaiki di bawah: fungsi processTask lengkap) ─────────────
// CATATAN: processTask di atas sengaja dipecah; implementasi final ada di bagian lanjutan file ini.

async function enterCooldownPause(type, until, customMsg = '') {
  if (!STATE.running) return;
  runId++;
  STATE.phase = 'paused';
  STATE.pauseType = type;
  STATE.pauseUntil = until;
  STATE.waitUntilTs = 0;
  STATE.waitReason = '';
  await closeTargetTab();

  try {
    await chrome.alarms.clear('resume_pause');
    chrome.alarms.create('resume_pause', { when: until });
  } catch {}

  const label = customMsg || (type === 'daily'
    ? `Semua jenis task aktif mencapai batas harian. Jeda sampai ${new Date(until).toLocaleString('id-ID')}.`
    : `Semua jenis task aktif mencapai batas per jam. Jeda sampai ${new Date(until).toLocaleTimeString('id-ID')}.`);
  log(label, 'warn');
  updateBadge();
  await put({ engineState: extractEngineState(), botState: sanitizedState() }).catch(() => {});
  broadcastState();
}

async function resumeFromPause(customMsg = '') {
  if (!STATE.running) return;
  try { await chrome.alarms.clear('resume_pause'); } catch {}
  STATE.pauseType = null;
  STATE.pauseUntil = 0;
  STATE.waitUntilTs = 0;
  STATE.waitReason = '';
  STATE.phase = 'idle';
  resetModeWaitUntil();
  pruneActionHistory();
  log(customMsg || 'Hitung mundur jeda selesai. Melanjutkan bot otomatis...');
  updateBadge();
  await put({ botState: sanitizedState() }).catch(() => {});
  broadcastState();
  loopSafe(++runId);
}

async function waitForOnline(id = runId) {
  const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!isOffline()) return true;
  const MAX_ATTEMPTS = 5;
  const ATTEMPT_MS = 30000;
  STATE.phase = 'reconnecting';
  log('Koneksi internet terputus. Memulai percobaan sambung ulang (1/5)...', 'warn');
  broadcastState();
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (!alive(id)) return false;
    const reason = `Koneksi terputus — mencoba ulang (${attempt}/${MAX_ATTEMPTS})`;
    STATE.waitUntilTs = now() + ATTEMPT_MS;
    STATE.waitReason = reason;
    broadcastState();
    const deadline = now() + ATTEMPT_MS;
    while (now() < deadline && alive(id)) {
      if (!isOffline()) {
        STATE.waitUntilTs = 0;
        STATE.waitReason = '';
        STATE.phase = 'idle';
        log('Koneksi internet kembali! Melanjutkan...', 'success');
        broadcastState();
        return true;
      }
      await sleep(1000);
    }
  }
  STATE.waitUntilTs = 0;
  STATE.waitReason = '';
  if (alive(id)) {
    STATE.lastError = 'Koneksi internet terputus setelah 5 percobaan. Bot dihentikan.';
    log(STATE.lastError, 'error');
    await stopBot('network_lost');
  }
  return false;
}

function handleStartError(row, r) {
  return (async () => {
    const code = r.code || (r.status ? `HTTP_${r.status}` : 'UNKNOWN');
    const d = r.data || {};
    const net = String(row.platform || '').toLowerCase();
    const action = String(row.action || '').toLowerCase();
    const label = labelOfRow(row);

    if (r.status === 401 || code === 'NO_SESSION' || r.htmlResponse) {
      await handleSessionExpired();
      return { action: 'stop' };
    }
    if (code === 'TASK_IN_PROGRESS') { await sleep(800); return { action: 'continue' }; }
    if (code === 'COOLDOWN') {
      const sec = Math.max(1, Number(d.wait_sec) || 5);
      log(`Jeda antar start ${sec} detik...`);
      await sleepAlive(sec * 1000 + 400, runId, 'Jeda antar pengambilan task');
      return { action: 'continue' };
    }
    if (['SLOTS_TAKEN', 'DRIP_COOLDOWN', 'ALREADY_CLAIMED'].includes(code)) {
      recordTrapSkip(row.id, code);
      log(`Task diambil orang lain (${code}) — mencoba task lain...`, 'warn');
      await sleepAlive(randDelay(800, 1800), runId, 'Mencari task lain');
      return { action: 'continue' };
    }
    if (code === 'HOURLY_LIMIT') {
      const min = Number(d.retry_after_min) || 60;
      pauseApiKey(`${net}:${action}`, min * 60000 + 5000);
      log(`Batas per jam ${label}${d.limit ? ' (' + d.limit + ')' : ''} tercapai. Jeda ${min} menit untuk aksi ini.`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'KIND_DAILY_LIMIT') {
      let min = Number(d.retry_after_min) || 0;
      if (!min) {
        const dnow = new Date();
        const mid = new Date(Date.UTC(dnow.getUTCFullYear(), dnow.getUTCMonth(), dnow.getUTCDate() + 1));
        min = Math.max(5, Math.ceil((mid.getTime() - now()) / 60000) + 2);
      }
      pauseApiKey(`${net}:${action}`, min * 60000 + 5000);
      log(`Batas harian jenis task ${label} tercapai. Jeda ${min} menit.`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'DAILY_LIMIT') {
      let sec = Number(d.retry_after_sec) || 0;
      if (!sec) {
        const dnow = new Date();
        const mid = new Date(Date.UTC(dnow.getUTCFullYear(), dnow.getUTCMonth(), dnow.getUTCDate() + 1));
        sec = Math.max(60, Math.ceil((mid.getTime() - now()) / 1000) + 60);
      }
      const until = now() + Math.max(60000, sec * 1000 + 2000);
      log(`Batas harian PR.Social tercapai. Jeda sampai ${new Date(until).toLocaleString('id-ID')}.`, 'warn');
      await enterCooldownPause('daily', until);
      return { action: 'stop' };
    }
    if (code === 'NO_SOCIAL_ACCOUNT' || code === 'INVALID_ACCOUNT') {
      const reason = code === 'NO_SOCIAL_ACCOUNT' ? 'Akun platform belum ditautkan/approved di PR.Social.' : 'Akun platform tidak valid.';
      applyPlatformCooldown(net, 30 * 60 * 1000, 'account', reason);
      log(`${platformName(net)}: ${reason} Jaringan ini dilewati 30 menit.`, 'warn');
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      return { action: 'continue' };
    }
    if (code === 'NOT_MAIN_ACCOUNT') {
      const acc = d.account && d.account.username ? `@${d.account.username}` : '';
      recordTrapSkip(row.id, code);
      log(`Satu akun per platform: ${platformName(net)} memakai akun utama ${acc}. Melewati task ini...`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'MAX_ATTEMPTS') {
      recordTrapSkip(row.id, code);
      log(`Batas percobaan untuk ${label} tercapai — lewati task ini.`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'NO_COMMENTS') {
      recordTrapSkip(row.id, code);
      log(`Stok teks komentar habis untuk ${label} — lewati.`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'OWN_ORDER') {
      recordTrapSkip(row.id, code);
      log('Task milik sendiri — dilewati.');
      return { action: 'continue' };
    }
    if (code === 'NOT_FOUND') {
      recordTrapSkip(row.id, code);
      log('Task tidak ditemukan — dilewati.');
      return { action: 'continue' };
    }
    if (code === 'SUSPICIOUS') {
      const msg = 'Akun ditandai mencurigakan oleh PR.Social. Bot dihentikan demi keamanan.';
      STATE.errorCount++;
      STATE.lastError = msg;
      log(msg, 'error');
      notify('prs_suspicious_' + now(), 'PR.Social Bot Berhenti', msg);
      await stopBot('suspicious');
      return { action: 'stop' };
    }
    if (code === 'TASKS_PAUSED') {
      log('PR.Social sedang menjeda pembagian task. Menunggu 2 menit...', 'warn');
      await sleepAlive(120000, runId, 'PR.Social pause');
      return { action: 'continue' };
    }
    if (code === 'NETWORK_PAUSED') {
      let ms = 30 * 60000;
      if (d.until) {
        const t = Date.parse(d.until);
        if (Number.isFinite(t)) ms = Math.max(60000, t - now());
      }
      const detail = `PR.Social menjeda jaringan ${platformName(net)}${d.until ? ' sampai ' + new Date(d.until).toLocaleString('id-ID') : ''}.`;
      applyPlatformCooldown(net, ms, 'network_paused', detail);
      log(detail, 'warn');
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      return { action: 'continue' };
    }
    if (code === 'LEVEL_REQUIRED' || code === 'LEVEL_C') {
      const detail = 'Social Score / level akun belum memenuhi syarat task ini.';
      applyPlatformCooldown(net, 60 * 60 * 1000, 'level', detail);
      log(`${platformName(net)}: ${detail} Dilewati 1 jam.`, 'warn');
      return { action: 'continue' };
    }
    if (code === 'IG_ACCOUNT_PRIVATE') {
      const detail = 'Akun Instagram private — jadikan public agar task IG bisa diambil.';
      applyPlatformCooldown('instagram', 60 * 60 * 1000, 'private', detail);
      log(detail, 'warn');
      return { action: 'continue' };
    }
    if (code === 'IG_ACCOUNT_GONE') {
      const detail = 'Akun Instagram tidak ditemukan/terhapus.';
      applyPlatformCooldown('instagram', 60 * 60 * 1000, 'gone', detail);
      log(detail, 'warn');
      return { action: 'continue' };
    }
    if (code === 'TT_LIKES_HIDDEN') {
      pauseApiKey('tiktok:like', 45 * 60 * 1000);
      log('Like TikTok disembunyikan pengaturan privasi akun. Jeda Like TikTok 45 menit.', 'warn');
      return { action: 'continue' };
    }
    if (code === 'TT_ACCOUNT_PRIVATE') {
      pauseApiKey('tiktok:follow', 60 * 60 * 1000);
      applyPlatformCooldown('tiktok', 60 * 60 * 1000, 'private', 'Akun TikTok private.');
      log('Akun TikTok private — task TikTok dilewati 1 jam.', 'warn');
      return { action: 'continue' };
    }
    if (code === 'IG_FIRST_FOLLOWS') {
      pauseApiKey('instagram:follow', 3 * 60 * 1000);
      log('PR.Social masih memverifikasi follow pertama Instagram. Jeda Follow IG 3 menit.', 'warn');
      return { action: 'continue' };
    }
    // Kode umum/baru
    STATE.errorCount++;
    const msg = d.message || d.error || code;
    STATE.lastError = `Gagal start ${label}: ${msg}`;
    recordTrapSkip(row.id, code);
    log(STATE.lastError, 'warn');
    await sleepAlive(randDelay(1500, 2500), runId, 'Mencari task lain');
    return { action: 'continue' };
  })();
}

// ─── Task Premium (opsional; jika tidak bisa dikerjakan → dilewati) ──────────
// Aturan PR.Social: hanya satu task aktif dalam satu waktu. Task Premium yang
// sedang in-progress tidak boleh menghentikan bot: bila jenisnya sederhana
// (follow/subscribe/like/star/repost dengan 1 screenshot) bot mencoba
// mengerjakannya; jika tidak didukung/gagal, task Premium dibatalkan otomatis
// agar bot bisa lanjut ke task biasa.
const PREMIUM_SIMPLE_ACTIONS = new Set(['follow', 'subscribe', 'like', 'star', 'repost', 'retweet']);
const PREMIUM_SKIP_TTL = 6 * 60 * 60 * 1000;     // 6 jam
const PREMIUM_FEED_POLL_MS = 90 * 1000;          // cek task Premium terbuka maks tiap 90 dtk

function prunePremiumSkipped() {
  for (const [k, v] of Object.entries(premiumSkipped)) {
    if (!v || (Number(v.until) || 0) <= now()) delete premiumSkipped[k];
  }
}
function markPremiumSkipped(orderId, reason = '', ttlMs = PREMIUM_SKIP_TTL) {
  if (!orderId) return;
  prunePremiumSkipped();
  premiumSkipped[String(orderId)] = {
    until: now() + Math.max(60000, Number(ttlMs) || PREMIUM_SKIP_TTL),
    reason: String(reason || '').slice(0, 120),
  };
  const keys = Object.keys(premiumSkipped);
  if (keys.length > 200) {
    keys.sort((a, b) => (premiumSkipped[a].until || 0) - (premiumSkipped[b].until || 0));
    for (const k of keys.slice(0, keys.length - 200)) delete premiumSkipped[k];
  }
  put({ premiumSkipped }).catch(() => {});
}
function isPremiumSkipped(orderId) {
  prunePremiumSkipped();
  return !!premiumSkipped[String(orderId)];
}

async function fetchPremiumData() {
  const r = await prApi('GET', '/api/cabinet/premium?lang=en');
  if (!r) return { ok: false, session: false, code: 'NO_RESPONSE' };
  if (r.status === 401 || r.code === 'NO_SESSION' || r.htmlResponse) return { ok: false, session: true, code: 'NO_SESSION' };
  if (!r.ok || !r.data) return { ok: false, session: false, code: r.code || ('HTTP_' + (r.status || 0)) };
  return { ok: true, data: r.data };
}

async function cancelPremiumTask(tc) {
  if (!tc) return { ok: false, code: 'NO_TC' };
  const r = await prApi('POST', `/api/premium/cancel/${encodeURIComponent(tc)}`, {});
  const code = String((r && r.code) || '');
  const ok = !!(r && (r.ok || code === 'TC_NOT_FOUND' || code === 'NOT_IN_PROGRESS'));
  return { ok, code: code || (r && r.status ? 'HTTP_' + r.status : 'ERROR') };
}

async function submitPremiumProof(tc, orderId, dataUrl) {
  const prTabId = await ensurePrTab();
  if (!prTabId) return { httpOk: false, status: 0, data: null, error: 'no_pr_tab' };
  const r = await runInTab(prTabId, submitPremiumProofInPage, [{
    tc, orderId, dataUrl, filename: `premium_${orderId}_${Date.now()}.jpg`,
  }]);
  return r || { httpOk: false, status: 0, data: null, error: 'no_response' };
}

function premiumPlanFor(row, kinds) {
  if (!row) return null;
  const id = String(row.id || '');
  const kind = String(row.kind || '');
  const net = String(row.platform || '').toLowerCase();
  const action = String(row.action || '').toLowerCase();
  if (!id || !kind || !net || !action) return null;
  if (row.free) return null;                         // jenis bebas/bebas akun → biar dikerjakan manual
  if (!PREMIUM_SIMPLE_ACTIONS.has(action)) return null;
  if (['telegram', 'site', 'discord', 'max'].includes(net)) return null;
  if (!isSupportedAction(net, action)) return null;
  const info = kinds && kinds[kind];
  if (!info) return null;
  const shots = Array.isArray(info.shots) ? info.shots : [];
  if (shots.length !== 1) return null;               // butuh 2 screenshot / tanpa screenshot → skip
  if (Array.isArray(info.rules) && info.rules.length > 0) return null;
  const link = normalizeHttpUrl(row.link || '');
  if (!link) return null;
  const until = row.until ? Date.parse(row.until) : 0;
  return { kind, net, action, link, until: Number.isFinite(until) ? until : 0, info };
}

function premiumLabel(row) {
  return row.label || `${row.action || 'task'} ${platformName(String(row.platform || '').toLowerCase())}`;
}

async function skipPremiumRow(row, reason, ttlMs) {
  const orderId = String(row.id || '');
  const label = premiumLabel(row);
  markPremiumSkipped(orderId, reason, ttlMs);
  const cr = await cancelPremiumTask(row.tc);
  if (cr.ok) {
    log(`Task Premium "${label}" dilewati (${reason}) — dibatalkan, bot lanjut ke task biasa.`, 'warn');
    return { cancelled: true, label };
  }
  logThrottled(`Task Premium "${label}" dilewati (${reason}), tetapi pembatalan belum berhasil (${cr.code}) — dicoba lagi.`, 15000, 'warn');
  return { cancelled: false, label, code: cr.code };
}

// Menangani task Premium yang sedang in-progress (overview.active.premium).
// Return: 'attempted' | 'cancelled' | 'cancel_failed' | 'session'
async function handleActivePremium(active, id) {
  const activeOrderId = String(active.order_id ?? active.id ?? '');
  const res = await fetchPremiumData();
  if (!alive(id)) return 'cancel_failed';
  if (res.session) { await handleSessionExpired(); return 'session'; }
  if (!res.ok) {
    logThrottled(`Gagal membaca data task Premium (${res.code || 'ERROR'}) — mencoba lagi tanpa menghentikan bot.`, 15000, 'warn');
    return 'cancel_failed';
  }
  const data = res.data || {};
  if (data.state && data.state !== 'ok') {
    logThrottled(`Halaman Premium berstatus "${data.state}" — mencoba membatalkan task Premium aktif agar bot lanjut...`, 30000, 'warn');
    const r = await prApi('POST', `/api/tasks/${encodeURIComponent(activeOrderId)}/cancel`, {});
    if (r && (r.ok || ['NOT_ACTIVE', 'NOT_FOUND', 'TC_NOT_FOUND'].includes(String(r.code || '')))) return 'cancelled';
    return 'cancel_failed';
  }
  const row = (data.mine || []).find(m => m && String(m.id) === activeOrderId) || null;
  if (!row) {
    // Tidak ada di daftar Premium: coba batalkan lewat endpoint task biasa agar tidak memblokir bot.
    logThrottled(`Task Premium aktif #${activeOrderId} tidak ditemukan di daftar Premium — mencoba membatalkan...`, 15000, 'warn');
    const r = await prApi('POST', `/api/tasks/${encodeURIComponent(activeOrderId)}/cancel`, {});
    if (r && (r.ok || r.code === 'NOT_ACTIVE' || r.code === 'NOT_FOUND' || r.code === 'TC_NOT_FOUND')) return 'cancelled';
    return 'cancel_failed';
  }
  const label = premiumLabel(row);
  if (isPremiumSkipped(activeOrderId)) {
    const sk = await skipPremiumRow(row, 'sudah dilewati sebelumnya', PREMIUM_SKIP_TTL);
    return sk.cancelled ? 'cancelled' : 'cancel_failed';
  }
  const plan = premiumPlanFor(row, data.kinds);
  if (!plan) {
    const sk = await skipPremiumRow(row, 'jenis task Premium ini tidak didukung otomatis', PREMIUM_SKIP_TTL);
    return sk.cancelled ? 'cancelled' : 'cancel_failed';
  }
  if (!isNetworkEnabled(plan.net)) {
    const sk = await skipPremiumRow(row, 'jaringan dimatikan di pengaturan', PREMIUM_SKIP_TTL);
    return sk.cancelled ? 'cancelled' : 'cancel_failed';
  }
  const remainMs = plan.until ? (plan.until - now()) : 20 * 60 * 1000;
  if (remainMs < 45000) {
    const sk = await skipPremiumRow(row, 'waktu task Premium hampir habis', PREMIUM_SKIP_TTL);
    return sk.cancelled ? 'cancelled' : 'cancel_failed';
  }
  log(`Task Premium aktif: "${label}"${row.target ? ' → ' + row.target : ''} · $${Number(row.reward || 0).toFixed(4)} — mencoba dikerjakan bot...`, 'info');
  await processPremiumTask(row, plan, id);
  return 'attempted';
}

async function processPremiumTask(row, plan, id) {
  const orderId = String(row.id);
  const net = plan.net;
  const action = plan.action;
  const hk = handlerKind(action);
  const bucket = bucketOfAction(action);
  const label = premiumLabel(row);
  const reward = Number(row.reward) || 0;
  const tc = row.tc || '';
  const until = plan.until || (now() + 25 * 60 * 1000);
  const isAborted = () => !alive(id) || (STATE.currentTask && String(STATE.currentTask.id) === orderId && STATE.currentTask.aborted);
  const targetUrl = resolveTargetUrl({ platform: net, action, targetUrl: plan.link, target: row.target || '' });

  STATE.currentTask = {
    id: orderId, platform: net, action, label, reward, bucket,
    stage: 'starting', startedAt: now(), aborted: false, premium: true,
    target: row.target || '', targetUrl,
  };
  STATE.currentTaskMode = 'prs';
  broadcastState();
  if (!targetUrl || !tc) {
    await skipPremiumRow(row, 'data task Premium tidak lengkap', PREMIUM_SKIP_TTL);
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
    return;
  }
  log(`Mengambil task Premium: "${label}"${row.target ? ' → ' + row.target : ''} · $${reward.toFixed(4)}`);

  const abortSkip = async (reason) => {
    await closeTargetTab();
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
    await skipPremiumRow(row, reason, PREMIUM_SKIP_TTL);
  };

  if (until <= now() + 30000) { await abortSkip('waktu task Premium habis'); return; }

  await closeTargetTab();
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: targetUrl, active: true });
    STATE.targetTabId = tab.id;
    targetNavStatus.delete(tab.id);
  } catch (e) {
    await abortSkip('gagal membuka tab target');
    return;
  }

  try {
    const loadStatus = await waitForTabLoad(tab.id, 28000);
    if (isAborted()) { await closeTargetTab(); return; }
    let nav = targetNavStatus.get(tab.id) || null;
    if (!nav || (!nav.status && !nav.error)) {
      await sleep(150);
      nav = targetNavStatus.get(tab.id) || null;
    }
    const navSkip = shouldSkipTargetNavigation(nav);
    if (navSkip) {
      log(`Task Premium "${label}" dilewati: ${navSkip}.`, 'warn');
      await abortSkip(navSkip);
      return;
    }
    const navErr = String(nav && nav.error || '');
    let errorPage = await isTabErrorPage(tab.id);
    if (errorPage && net === 'tiktok' && !PERMANENT_NAV_ERROR_RX.test(navErr)) {
      const recovered = await openTikTokViaSpa(tab.id, targetUrl);
      if (recovered) {
        await waitForTabLoad(tab.id, 12000);
        await sleep(1200);
        errorPage = await isTabErrorPage(tab.id);
      }
    }
    if (errorPage) {
      await abortSkip(navErr ? `link tidak valid (${navErr})` : `halaman target tidak bisa dibuka (${loadStatus || 'error'})`);
      return;
    }
    await sleep(randDelay(1400, 3200));
    if (isAborted()) { await closeTargetTab(); return; }

    STATE.phase = 'waiting_follow';
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask.stage = 'acting';
    broadcastState();

    const accountUsername = pickAccountFor(lastOverview, net)?.username || '';
    const params = {
      platform: net, action, kind: hk, target: row.target || '', url: targetUrl,
      comment: '', account: accountUsername, waitSeconds: 0, apiCheck: false,
      taskId: orderId, premium: true,
    };
    const actionRes = await callWithTimeout(() => sendAction(tab.id, params), 180000, { status: 'failed', detail: 'timeout aksi target' });
    if (isAborted()) { await closeTargetTab(); return; }
    const status = actionRes?.status || 'failed';
    const detail = actionRes?.detail || '';
    if (Array.isArray(actionRes?.popups) && actionRes.popups.length) {
      log(`Popup ditangani otomatis: ${actionRes.popups.slice(0, 3).join('; ')}`, 'info');
    }
    log(`Aksi Premium ${platformName(net)} ${hk}: ${status}${detail ? ' · ' + detail : ''}`, (status === 'ok' || status === 'already') ? 'info' : 'warn');
    if (status === 'needs_login') {
      const hint = loginHint(net) || `Login ke ${platformName(net)} di browser ini lalu klik Mulai bot lagi.`;
      applyPlatformCooldown(net, 30 * 60 * 1000, 'needs_login', hint);
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      await abortSkip('butuh login ' + platformName(net));
      return;
    }
    if (status === 'needs_manual') {
      applyPlatformCooldown(net, 60 * 60 * 1000, 'manual', detail || 'butuh verifikasi manual');
      await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
      await abortSkip('butuh verifikasi manual');
      return;
    }
    if (status === 'rate_limited') {
      await applyRestrictionPause(net, detail || 'limit terdeteksi', actionRes?.waitSec);
      await abortSkip('kena limit platform');
      return;
    }
    if (status !== 'ok' && status !== 'already') { await abortSkip(`aksi ${status}`); return; }
    if (status === 'ok') {
      try {
        recordBucketAction(bucket, net, action, normalizeTargetKey(targetUrl || row.target || ''), 'prs');
        markPlatformBucketPacing(platformKeyForTask(net), bucket);
        markNetworkPacing(net, bucket);
      } catch {}
    }
    STATE.platformStatus[net] = { status: 'ready', checkedAt: now(), detail: '' };

    // Siapkan bukti: kembali ke atas halaman agar tombol status (Following) dan
    // avatar/identitas akun di kanan atas terlihat dalam satu layar penuh.
    try { await runInTab(tab.id, () => { try { window.scrollTo(0, 0); } catch {} return true; }); } catch {}
    await sleep(randDelay(900, 1400));
    if (isAborted()) { await closeTargetTab(); return; }
    const latePopups = await dismissSafePopups(tab.id);
    if (latePopups.length) log(`Popup ditutup otomatis: ${latePopups.slice(0, 3).join('; ')}`, 'info');
    if (isAborted()) { await closeTargetTab(); return; }
    let tabRestr = await checkTabRestriction(tab.id);
    if (tabRestr && tabRestr.restricted && isCaptchaLikeText(tabRestr.reason)) {
      log(`Captcha/verifikasi ${platformName(net)} terdeteksi setelah aksi Premium — menunggu 10–15 dtk dulu...`, 'warn');
      await sleepAlive(randDelay(10000, 15000), id, 'Menunggu captcha hilang');
      if (!alive(id)) { await closeTargetTab(); return; }
      await dismissSafePopups(tab.id);
      tabRestr = await checkTabRestriction(tab.id);
    }
    if (tabRestr && tabRestr.restricted) {
      log(`Pembatasan aktivitas ${platformName(net)} terdeteksi setelah aksi Premium: ${tabRestr.reason}`, 'warn');
      await applyRestrictionPause(net, 'pembatasan terdeteksi: ' + tabRestr.reason, tabRestr.waitSec);
      await abortSkip('kena limit platform');
      return;
    }
    if (until <= now() + 5000) { await abortSkip('waktu task Premium habis sebelum kirim bukti'); return; }
    const dataUrl = await captureTargetTab(tab.id);
    await closeTargetTab();
    if (!dataUrl) {
      await skipPremiumRow(row, 'screenshot bukti gagal diambil', PREMIUM_SKIP_TTL);
      if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
      broadcastState();
      return;
    }

    STATE.phase = 'clicking_check';
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask.stage = 'uploading';
    broadcastState();
    if (!(await waitProofUploadSettled(id, 'PR.Social Premium')) || isAborted()) {
      if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
      broadcastState();
      return;
    }

    let uploadRes = null;
    const uploadBackoff = [2500, 6000, 12000];
    for (let attempt = 0; attempt < 4; attempt++) {
      if (isAborted()) { if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null; broadcastState(); return; }
      uploadRes = await submitPremiumProof(tc, orderId, dataUrl);
      if (uploadRes && uploadRes.httpOk && uploadRes.data && uploadRes.data.ok !== false) break;
      const code = (uploadRes?.data && (uploadRes.data.code || uploadRes.data.error)) || '';
      if (['TC_NOT_FOUND', 'NOT_IN_PROGRESS', 'NOT_TRUSTED', 'PREMIUM_OFF'].includes(code)) break;
      if (attempt < 3) {
        const waitMs = uploadBackoff[attempt] || 12000;
        const errCode = (uploadRes?.data && (uploadRes.data.code || uploadRes.data.error)) || uploadRes?.error || ('HTTP_' + (uploadRes?.status || 0));
        log(`Upload bukti Premium gagal (${errCode}) — mencoba lagi (${attempt + 2}/4) dalam ${Math.round(waitMs / 1000)} dtk...`, 'warn');
        await sleepAlive(waitMs, id, 'Retry kirim bukti Premium');
      }
    }
    const uploadOk = !!(uploadRes && uploadRes.httpOk && uploadRes.data && uploadRes.data.ok !== false);
    if (isAborted()) { if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null; broadcastState(); return; }
    if (!uploadOk) {
      const upCode = (uploadRes?.data && (uploadRes.data.code || uploadRes.data.error)) || uploadRes?.error || ('HTTP_' + (uploadRes?.status || 0));
      await skipPremiumRow(row, `upload bukti Premium gagal (${upCode})`, PREMIUM_SKIP_TTL);
      if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
      broadcastState();
      return;
    }

    STATE.taskCount++;
    STATE.lastError = '';
    markPremiumSkipped(orderId, 'sudah dikirim', PREMIUM_SKIP_TTL);
    await addPendingReview({ id: orderId, platform: net, action, label, reward });
    log(`Bukti task Premium "${label}" terkirim ke PR.Social — menunggu review.`, 'success');
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
    await refreshMyTasks(2000);
  } catch (e) {
    // Error task Premium tidak boleh menghentikan bot.
    log(`Error task Premium "${label}": ${e.message} — dilewati, bot lanjut.`, 'warn');
    await closeTargetTab();
    if (STATE.currentTask && String(STATE.currentTask.id) === orderId) STATE.currentTask = null;
    broadcastState();
    await skipPremiumRow(row, 'error: ' + e.message, 30 * 60 * 1000);
  }
}

// Mengambil satu task Premium terbuka yang didukung (jenis sederhana) bila ada.
async function takeOpenPremiumTask(id) {
  const res = await fetchPremiumData();
  if (!alive(id)) return 'abort';
  if (res.session) { await handleSessionExpired(); return 'session'; }
  if (!res.ok) return 'none';
  const data = res.data || {};
  if (data.state && data.state !== 'ok') return 'none';
  const kinds = data.kinds || {};
  prunePremiumSkipped();
  const candidates = (Array.isArray(data.tasks) ? data.tasks : [])
    .filter(t => t && t.id != null && Number(t.left) > 0 && String(t.id) !== String(STATE.currentTask?.id || '') && !isPremiumSkipped(t.id))
    .map(t => ({ t, plan: premiumPlanFor(t, kinds) }))
    .filter(x => x.plan && isNetworkEnabled(x.plan.net) && (platformCooldownUntil[x.plan.net] || 0) <= now() && netPacingUntilFor(x.plan.net) <= now() && !isApiPaused(x.plan.net, x.plan.action) && !isActionBreakerPaused(x.plan.net, x.plan.action, now()) && !isTargetTrapSkipped(x.plan.net, x.plan.action, x.plan.targetUrl || x.plan.target) && !targetRecentlyActed(x.plan.net, x.plan.action, x.plan.targetUrl || x.plan.target, now(), 'prs'))
    .sort((a, b) => (Number(b.t.reward) || 0) - (Number(a.t.reward) || 0));
  if (candidates.length === 0) return 'none';
  const cand = candidates[0];
  const orderId = String(cand.t.id);
  const label = premiumLabel(cand.t);
  log(`Menemukan task Premium yang didukung: "${label}"${cand.t.target ? ' → ' + cand.t.target : ''} · $${Number(cand.t.reward || 0).toFixed(4)} — mengambil...`, 'info');
  const startRes = await prApi('POST', `/api/premium/start/${encodeURIComponent(orderId)}`, {});
  if (!alive(id)) return 'abort';
  if (startRes.status === 401 || startRes.code === 'NO_SESSION' || startRes.htmlResponse) { await handleSessionExpired(); return 'session'; }
  if (!startRes.ok) {
    const code = startRes.code || ('HTTP_' + (startRes.status || 0));
    const shortCodes = ['ALREADY_TAKEN', 'SOLD_OUT', 'ORDER_NOT_FOUND', 'COOLDOWN'];
    const ttl = shortCodes.includes(code) ? 30 * 60 * 1000 : PREMIUM_SKIP_TTL;
    markPremiumSkipped(orderId, 'start: ' + code, ttl);
    log(`Task Premium "${label}" tidak bisa diambil (${code}) — dilewati sementara.`, 'warn');
    return 'none';
  }
  const tc = (startRes.data && (startRes.data.tc_id || startRes.data.tc)) || '';
  // Ambil detail terbaru (tc & batas waktu) dari daftar Premium; fallback ke data lokal.
  const fresh = await fetchPremiumData();
  const freshData = fresh.ok ? (fresh.data || {}) : {};
  const mineRow = (freshData.mine || []).find(m => m && String(m.id) === orderId) || null;
  const untilMs = mineRow && mineRow.until ? Date.parse(mineRow.until) : now() + 30 * 60 * 1000;
  const row = Object.assign({}, cand.t, mineRow || {}, {
    id: orderId,
    platform: String((mineRow && mineRow.platform) || cand.t.platform || '').toLowerCase(),
    action: String((mineRow && mineRow.action) || cand.t.action || '').toLowerCase(),
    link: (mineRow && mineRow.link) || cand.t.link || '',
    tc: tc || (mineRow && mineRow.tc) || '',
    until: new Date(Number.isFinite(untilMs) ? untilMs : now() + 30 * 60 * 1000).toISOString(),
  });
  if (!row.tc) {
    markPremiumSkipped(orderId, 'tc tidak ditemukan', 15 * 60 * 1000);
    log(`Task Premium "${label}" sudah diambil tetapi kode tugas tidak ditemukan — dilewati.`, 'warn');
    return 'done';
  }
  const plan = premiumPlanFor(row, (freshData.kinds && Object.keys(freshData.kinds).length ? freshData.kinds : kinds)) || cand.plan;
  await processPremiumTask(row, plan, id);
  return 'done';
}

// ─── FoxiGrow Engine (foxigrow.com/dashboard) ────────────────────────────────
// Modul mode FoxiGrow: memakai tab foxigrow.com/dashboard yang sudah login (cookie sesi),
// mengklaim quest lewat API internal /api/v1, menjalankan aksi di halaman target memakai
// handler cs-actions.js yang sudah ada, lalu verify (termasuk retry throttle 10 dtk),
// bukti screenshot untuk task MANUAL, dan quest multi-step (progress + submit-step).
const FOXI_DASH_URL = 'https://foxigrow.com/dashboard';
const FOXI_API_BASE = '/api/v1';
const FOXI_VERIFY_THROTTLE_MS = 10500; // jeda aman antar submit/verify (server membatasi ~10 dtk)
const FOXI_SLOT_SAFETY_MS = 8000;      // berhenti verify sebelum slot habis
const FOXI_START_QUIET_MS = 10000;     // diam dulu 10-12 dtk setelah start/claim (captcha/verifikasi awal dianggap sukses)

const FOXI_QUEST_TYPES = {
  FOLLOW_TWITTER:    { platform: 'twitter',  action: 'follow' },
  LIKE_TWITTER:      { platform: 'twitter',  action: 'like' },
  RETWEET_TWITTER:   { platform: 'twitter',  action: 'retweet' },
  COMMENT_TWITTER:   { platform: 'twitter',  action: 'comment' },
  FOLLOW_TIKTOK:     { platform: 'tiktok',   action: 'follow' },
  LIKE_TIKTOK:       { platform: 'tiktok',   action: 'like' },
  REPOST_TIKTOK:     { platform: 'tiktok',   action: 'repost' },
  COMMENT_TIKTOK:    { platform: 'tiktok',   action: 'comment' },
  SUBSCRIBE_YOUTUBE: { platform: 'youtube',  action: 'subscribe' },
  LIKE_YOUTUBE:      { platform: 'youtube',  action: 'like' },
  COMMENT_YOUTUBE:   { platform: 'youtube',  action: 'comment' },
  JOIN_CHANNEL:      { platform: 'telegram', action: 'join' },
  JOIN_GROUP:        { platform: 'telegram', action: 'join' },
};
const FOXI_PROOF_TYPES = {
  FOLLOW_TWITTER: 'twitter_follow', LIKE_TWITTER: 'twitter_like', RETWEET_TWITTER: 'twitter_retweet', COMMENT_TWITTER: 'twitter_comment',
  FOLLOW_TIKTOK: 'tiktok_follow', LIKE_TIKTOK: 'tiktok_like', REPOST_TIKTOK: 'tiktok_repost', COMMENT_TIKTOK: 'tiktok_comment',
  JOIN_CHANNEL: 'telegram_channel', JOIN_GROUP: 'telegram_group',
  CUSTOM_TASK: 'custom_task',
};
const FOXI_CUSTOM_ACTIONS = {
  FOLLOW: 'follow', SUBSCRIBE: 'subscribe', JOIN: 'join', JOIN_GROUP: 'join', JOIN_CHANNEL: 'join', JOIN_SUBREDDIT: 'join',
  LIKE: 'like', UPVOTE: 'vote', REACT: 'react', VOTE: 'vote', COMMENT: 'comment', SHARE: 'share', REPOST: 'repost',
  RETWEET: 'retweet', FAVORITE: 'favorite', SAVE: 'save', STAR: 'star', FORK: 'fork', VIEW: 'view', VISIT: 'view', PLAY: 'view',
  WATCH: 'view', KEYWORD_SEARCH: 'keyword_search', SEARCH: 'keyword_search',
};
// Komentar Reddit: 2 kalimat, natural/personal, tanpa link & tanpa promosi — sesuai panduan
// warm-up Reddit FoxiGrow (hindari komentar pendek/AI-sounding & copy-paste berulang).
const FOXI_REDDIT_COMMENTS = [
  "I've been following this topic for a while and your take made me look at it differently. The part about staying consistent really matches what I've seen in practice.",
  "Honestly this is a solid point that doesn't get brought up enough. I ran into something similar last year and learned the hard way that patience matters more than rushing.",
  "Thanks for putting this together, it's way clearer than most explanations I've come across. I'm going to try this approach over the weekend and see how it goes.",
  "This matches what I've seen in practice, especially the bit about taking things step by step. A lot of people skip that part and then wonder why nothing sticks.",
  "Not gonna lie, I opened this expecting the usual generic advice and got something actually useful. The example you gave makes the whole thing make sense for me.",
  "Really good breakdown, I appreciate that you kept it practical instead of just theory. Saving this to come back to when I have more time to dig in.",
  "I had a different experience at first, but after reading this I think I was missing the bigger picture. Thanks for sharing your perspective, it gives me something to think about.",
  "This is the kind of post that makes me glad I still browse these threads. Clear, honest, and easy to follow without feeling like a lecture.",
  "Good read, I especially liked how you explained the reasoning behind it. Most people just share the result and skip the why.",
  "I've tried a couple of similar things before and this feels much more realistic. Definitely going to keep this in mind next time.",
  "Your point about starting small really hit home for me. I rushed into it before and burned out fast, so this time I'm taking it slower.",
  "Appreciate you sharing what actually worked instead of just repeating the usual tips. The details make it easy to see why it made a difference.",
];
let foxiRedditRecentComments = [];

let foxiTabId = null;        // tab foxigrow.com/dashboard untuk fetch API page-context
let foxiTabOwned = false;    // true bila tab foxigrow dibuka otomatis oleh ekstensi
let foxiGateUntil = 0;       // jeda global FoxiGrow (join gate / akun dibatasi / trust score)
let foxiTypePauses = {};     // tipe quest (uppercase) -> epoch ms (typeRateLimit)
let foxiDoneIds = {};        // questId -> { at, status } catatan lokal
let foxiRetryState = {};     // questId -> { attempts, nextAt, lastAt, reason } antrean retry quest gagal
let foxiMyCache = { at: 0, items: [] }; // cache quest IN_PROGRESS/EXPIRED dari /quests/my
let foxiCheckin = {
  ok: false, fetchedAt: 0, lastTryAt: 0, error: '',
  todayChecked: false, streak: 0, totalCheckIns: 0, todayReward: 0, todayQuestCount: 0,
  canCheckIn: false, lastCheckIn: '', checkInHistory: [], config: null,
};

// ── Dompet / saldo FoxiGrow (sumber data: API foxigrow.com, dipisah dari PR.Social) ──
const FOXI_WALLET_REFRESH_MS = 60000; // jarak refresh saldo saat bot FoxiGrow berjalan
const FOXI_WALLET_RETRY_MS = 60000;   // jarak coba ulang bila wallet gagal dimuat
let foxiWallet = {
  ok: false, fetchedAt: 0, lastTryAt: 0, error: '', session: false,
  usdt: null, points: null, frozenUsdt: 0, frozenReason: '',
  minWithdraw: null, feeRate: null, feeFreeThreshold: null, totalCompletedQuests: null,
  earnedTodayUsd: 0, earnedTodayFg: 0, earnedTodayDate: '',
  totalEarnedUsd: 0, totalEarnedFg: 0,
  withdrawnUsd: 0, withdrawnCount: 0, withdrawPendingUsd: 0, withdrawPendingCount: 0,
  rewards: [], withdrawals: [], history: [],
};
let foxiWalletInFlight = null;

function defaultFoxiWallet() {
  return {
    ok: false, fetchedAt: 0, lastTryAt: 0, error: '', session: false,
    usdt: null, points: null, frozenUsdt: 0, frozenReason: '',
    minWithdraw: null, feeRate: null, feeFreeThreshold: null, totalCompletedQuests: null,
    earnedTodayUsd: 0, earnedTodayFg: 0, earnedTodayDate: '',
    totalEarnedUsd: 0, totalEarnedFg: 0,
    withdrawnUsd: 0, withdrawnCount: 0, withdrawPendingUsd: 0, withdrawPendingCount: 0,
    rewards: [], withdrawals: [], history: [],
  };
}

// ── Status akun Reddit FoxiGrow + warm-up guard ───────────────────────────────
// Panduan: https://order.foxigrow.com/guides/reddit-account-warmup (Kill Zone <100 karma,
// lurk hari 1-3, probe hari 4-14, growing s/d 300 karma/30 hari, established 300+ karma & 30+ hari,
// rate limit low-karma 1 komentar/10 menit, tanpa link di komentar).
const FOXI_REDDIT_GAP_MS = 10 * 60 * 1000;

let foxiReddit = {
  ok: false, fetchedAt: 0, error: '', bound: false, username: '',
  ageDays: 0, totalKarma: 0, commentKarma: 0, linkKarma: 0,
  qualityScore: 0, qualityLevel: '', engagementLevel: '', activityLevel: '',
  status: '', banned: false, filtered: false, profileUrl: '', accountCreatedAt: '',
};

function defaultFoxiReddit() {
  return {
    ok: false, fetchedAt: 0, error: '', bound: false, username: '',
    ageDays: 0, totalKarma: 0, commentKarma: 0, linkKarma: 0,
    qualityScore: 0, qualityLevel: '', engagementLevel: '', activityLevel: '',
    status: '', banned: false, filtered: false, profileUrl: '', accountCreatedAt: '',
  };
}

function normalizeFoxiRedditStatus(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const meta = d.platformMeta && typeof d.platformMeta === 'object' ? d.platformMeta : {};
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  return {
    ok: true,
    fetchedAt: now(),
    error: '',
    bound: d.bound === true || (d.bound !== false && !!d.username),
    username: String(d.username || ''),
    ageDays: Math.max(0, num(d.accountAgeDays)),
    totalKarma: Math.max(0, num(meta.total_karma != null ? meta.total_karma : d.totalKarma)),
    commentKarma: Math.max(0, num(meta.comment_karma != null ? meta.comment_karma : d.commentKarma)),
    linkKarma: Math.max(0, num(meta.link_karma != null ? meta.link_karma : d.linkKarma)),
    qualityScore: num(d.qualityScore),
    qualityLevel: String(d.qualityLevel || ''),
    engagementLevel: String(d.engagementLevel || ''),
    activityLevel: String(d.activityLevel || ''),
    status: String(d.status || '').toUpperCase(),
    banned: d.is_banned === true || d.isBanned === true || meta.is_banned === true,
    filtered: d.is_content_filtered === true || d.isContentFiltered === true || meta.is_content_filtered === true,
    profileUrl: String(d.profileUrl || ''),
    accountCreatedAt: String(d.accountCreatedAt || ''),
  };
}

function foxiRedditWarmup(st) {
  const s = st && typeof st === 'object' ? st : {};
  const ageDays = Math.max(0, Number(s.ageDays) || 0);
  const totalKarma = Math.max(0, Number(s.totalKarma) || 0);
  const commentKarma = Math.max(0, Number(s.commentKarma) || 0);
  let stage = 'established';
  let label = 'Established';
  let caps = null;
  let minCommentGapMs = 0;
  if (ageDays < 3) {
    stage = 'lurk'; label = 'Lurk (Hari 1-3)';
    caps = { upvote: 3, join: 0, comment: 0, other: 0 };
    minCommentGapMs = FOXI_REDDIT_GAP_MS;
  } else if (ageDays < 14 || totalKarma < 100) {
    stage = 'probe'; label = 'Probe (Hari 4-14 / karma <100)';
    caps = { upvote: 5, join: 2, comment: 3, other: 0 };
    minCommentGapMs = FOXI_REDDIT_GAP_MS;
  } else if (ageDays < 30 || totalKarma < 300 || commentKarma < 100) {
    stage = 'growing'; label = 'Growing (menuju 300 karma / 30 hari)';
    caps = { upvote: 8, join: 3, comment: 5, other: 1 };
    minCommentGapMs = FOXI_REDDIT_GAP_MS;
  }
  return { stage, label, ageDays, totalKarma, commentKarma, caps, minCommentGapMs };
}

function foxiRedditActionClass(action) {
  const a = String(action || '').toLowerCase();
  if (/upvote|vote|like|react|favorite|star/.test(a)) return 'upvote';
  if (/join|follow|subscribe/.test(a)) return 'join';
  if (/comment|reply/.test(a)) return 'comment';
  return 'other';
}

// Alasan quest Reddit dilewati ('' = boleh). Batas harian dihitung dari actionHistory (platform reddit)
// agar aktivitas PR.Social + FoxiGrow di akun Reddit yang sama ikut terhitung.
function foxiRedditGuardReason(st, meta, ts = now()) {
  if (!st || !st.ok) return 'redditUnknown';
  if (!st.bound) return 'redditUnbound';
  if (st.banned || st.filtered || (st.status && st.status !== 'ACTIVE')) return 'redditBlocked';
  const warm = foxiRedditWarmup(st);
  if (!warm.caps) return '';
  const cls = foxiRedditActionClass(meta && (meta.action || meta.type || meta.actionCode));
  const cap = Number(warm.caps[cls] != null ? warm.caps[cls] : 0);
  if (cap <= 0) return 'redditWarmup';
  const d = new Date(ts); d.setHours(0, 0, 0, 0);
  const start = d.getTime();
  let count = 0, lastCommentAt = 0;
  for (const e of actionHistory || []) {
    if (!e || !(e.t >= start)) continue;
    if (String(e.platform || '').toLowerCase() !== 'reddit') continue;
    const c = foxiRedditActionClass(e.action);
    if (c === cls) count++;
    if (c === 'comment') lastCommentAt = Math.max(lastCommentAt, e.t || 0);
  }
  if (count >= cap) return 'redditWarmup';
  if (cls === 'comment' && warm.minCommentGapMs > 0 && lastCommentAt && ts - lastCommentAt < warm.minCommentGapMs) return 'redditPace';
  return '';
}

function foxiNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normalizeFoxiReward(raw) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const cur = String(raw.currency || raw.asset || '').toUpperCase();
  const currency = cur === 'FG' || cur === 'USDT' ? cur : (cur || 'USDT');
  const amt = foxiNum(raw.amount);
  const direction = String(raw.direction || '').toLowerCase() === 'out' || amt < 0 ? 'out' : 'in';
  return {
    id: String(raw.id || ''),
    kind: 'reward',
    type: String(raw.type || 'REWARD'),
    title: String(raw.title || raw.description || 'Reward FoxiGrow'),
    currency,
    direction,
    amount: Math.abs(amt),
    balanceAfter: raw.balanceAfter != null && Number.isFinite(Number(raw.balanceAfter)) ? Number(raw.balanceAfter) : null,
    at: foxiTsMs(raw.createdAt || raw.at || raw.time),
  };
}

function foxiWithdrawStatusClass(status) {
  const s = String(status || '').toLowerCase();
  if (/reject|fail|cancel|refund|error|ditolak|batal|gagal/.test(s)) return 'failed';
  if (/paid|complete|success|approved|done|sent|confirmed|selesai|berhasil/.test(s)) return 'paid';
  // Default aman: status kosong/unknown dianggap belum cair (pending) agar tidak salah dihitung ditarik.
  return 'pending';
}

function normalizeFoxiWithdraw(raw) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const cur = String(raw.currency || raw.asset || 'USDT').toUpperCase();
  const title = raw.title || raw.methodName || raw.method || raw.description || 'Penarikan saldo';
  const statusRaw = String(raw.status || raw.state || raw.payoutStatus || '').toLowerCase();
  return {
    id: String(raw.id || raw.payoutId || ''),
    kind: 'withdraw',
    type: 'WITHDRAW',
    title: String(title),
    currency: cur === 'FG' ? 'FG' : 'USDT',
    direction: 'out',
    amount: Math.abs(foxiNum(raw.amount != null ? raw.amount : (raw.usdt != null ? raw.usdt : raw.value))),
    fee: raw.fee != null ? Math.abs(foxiNum(raw.fee)) : null,
    net: raw.net != null ? Math.abs(foxiNum(raw.net)) : null,
    balanceAfter: raw.balanceAfter != null && Number.isFinite(Number(raw.balanceAfter)) ? Number(raw.balanceAfter) : null,
    status: statusRaw,
    statusClass: foxiWithdrawStatusClass(statusRaw),
    at: foxiTsMs(raw.createdAt || raw.at || raw.time || raw.created_at || raw.updatedAt || raw.processedAt),
  };
}

// Bangun ringkasan dompet FoxiGrow dari respons API (pure function agar mudah diuji).
function foxiBuildWallet(balanceData, rewardItems, withdrawItems, dayStartMs) {
  const b = balanceData && typeof balanceData === 'object' ? balanceData : {};
  const balances = b.balances && typeof b.balances === 'object' ? b.balances : {};
  const dayStart = Number.isFinite(Number(dayStartMs)) ? Number(dayStartMs) : (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const rewards = (Array.isArray(rewardItems) ? rewardItems : []).map(normalizeFoxiReward).filter(x => x.at || x.amount);
  const withdrawals = (Array.isArray(withdrawItems) ? withdrawItems : []).map(normalizeFoxiWithdraw).filter(x => x.at || x.amount);
  let totalUsd = 0, totalFg = 0, todayUsd = 0, todayFg = 0;
  for (const it of rewards) {
    if (it.direction !== 'in') continue;
    if (it.currency === 'USDT') totalUsd += it.amount;
    else if (it.currency === 'FG') totalFg += it.amount;
    if (it.at >= dayStart) {
      if (it.currency === 'USDT') todayUsd += it.amount;
      else if (it.currency === 'FG') todayFg += it.amount;
    }
  }
  // Total dana yang sudah ditarik (status paid/completed) dan yang masih diproses (pending/review).
  let withdrawnUsd = 0, withdrawnCount = 0, withdrawPendingUsd = 0, withdrawPendingCount = 0;
  for (const w of withdrawals) {
    if (!w || w.currency === 'FG' || !(w.amount > 0)) continue;
    if (w.statusClass === 'paid') { withdrawnUsd += w.amount; withdrawnCount++; }
    else if (w.statusClass === 'pending') { withdrawPendingUsd += w.amount; withdrawPendingCount++; }
  }
  const history = [...rewards, ...withdrawals].sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 30);
  return {
    usdt: foxiNum(balances.usdt),
    points: foxiNum(balances.points),
    frozenUsdt: foxiNum(b.frozen && b.frozen.amount),
    frozenReason: String((b.frozen && b.frozen.reason) || ''),
    minWithdraw: b.minWithdrawAmount != null ? foxiNum(b.minWithdrawAmount) : null,
    feeRate: b.feeRate != null ? foxiNum(b.feeRate) : null,
    feeFreeThreshold: b.feeFreeThreshold != null ? foxiNum(b.feeFreeThreshold) : null,
    totalCompletedQuests: b.totalCompletedQuests != null && Number.isFinite(Number(b.totalCompletedQuests)) ? Number(b.totalCompletedQuests) : null,
    earnedTodayUsd: Number(todayUsd.toFixed(4)),
    earnedTodayFg: Number(todayFg.toFixed(4)),
    earnedTodayDate: getLocalDateKey(new Date(dayStart)),
    totalEarnedUsd: Number(totalUsd.toFixed(4)),
    totalEarnedFg: Number(totalFg.toFixed(4)),
    withdrawnUsd: Number(withdrawnUsd.toFixed(4)),
    withdrawnCount,
    withdrawPendingUsd: Number(withdrawPendingUsd.toFixed(4)),
    withdrawPendingCount,
    rewards: rewards.slice(0, 40),
    withdrawals: withdrawals.slice(0, 30),
    history,
  };
}

// Ambil saldo & riwayat saldo dari API FoxiGrow. Mengembalikan foxiWallet (tidak pernah melempar).
async function foxiRefreshWallet(opts = {}) {
  const force = !!opts.force;
  const gap = foxiWallet.ok ? FOXI_WALLET_REFRESH_MS : FOXI_WALLET_RETRY_MS;
  if (!force && foxiWallet.lastTryAt && now() - foxiWallet.lastTryAt < gap) return foxiWallet;
  if (foxiWalletInFlight) return foxiWalletInFlight;
  foxiWalletInFlight = (async () => {
    foxiWallet.lastTryAt = now();
    try {
      const balRes = await foxiApi('GET', '/payout/balance');
      if (balRes.status === 401) {
        // Jangan tinggalkan tab foxigrow kosong di background bila bot tidak berjalan dan tab dibuat ekstensi.
        if (!STATE.running && foxiTabOwned && foxiTabId != null) {
          try { await chrome.tabs.remove(foxiTabId); } catch {}
          foxiTabId = null; foxiTabOwned = false;
        }
        foxiWallet = { ...defaultFoxiWallet(), lastTryAt: now(), error: 'Login foxigrow.com diperlukan untuk memuat saldo.', session: true };
        return foxiWallet;
      }
      if (!balRes.ok || !balRes.data) {
        const err = `Gagal memuat saldo FoxiGrow (${balRes.code || balRes.status || 'error'}).`;
        foxiWallet = { ...foxiWallet, ok: foxiWallet.fetchedAt > 0, error: err };
        return foxiWallet;
      }
      const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
      const dayStartMs = dayStart.getTime();
      const rewardItems = [];
      let page = 1, totalPages = 1;
      for (let guard = 0; guard < 10 && page <= totalPages; guard++) {
        const rr = await foxiApi('GET', `/payout/rewards/all?page=${page}&pageSize=50`);
        if (!rr.ok || !rr.data) break;
        const items = Array.isArray(rr.data.items) ? rr.data.items : [];
        totalPages = Math.max(1, Number(rr.data.totalPages) || 1);
        rewardItems.push(...items);
        if (!items.length) break;
        page++;
      }
      const withdrawItems = [];
      let wpage = 1, wtotalPages = 1;
      for (let guard = 0; guard < 10 && wpage <= wtotalPages; guard++) {
        const whRes = await foxiApi('GET', `/payout/history?page=${wpage}&pageSize=50`);
        if (!whRes.ok || !whRes.data) break;
        const items = Array.isArray(whRes.data.items) ? whRes.data.items : [];
        wtotalPages = Math.max(1, Number(whRes.data.totalPages) || 1);
        withdrawItems.push(...items);
        if (!items.length) break;
        wpage++;
      }
      const built = foxiBuildWallet(balRes.data, rewardItems, withdrawItems, dayStartMs);
      foxiWallet = { ...defaultFoxiWallet(), ...built, ok: true, fetchedAt: now(), lastTryAt: now(), error: '' };
      put({ foxiWallet }).catch(() => {});
      // Status akun Reddit (karma/umur/kualitas) untuk warm-up guard — gagal tidak menggagalkan wallet.
      try {
        const rdRes = await foxiApi('GET', '/social-account/REDDIT/status');
        if (rdRes.ok && rdRes.data && rdRes.data.success !== false) {
          foxiReddit = normalizeFoxiRedditStatus(rdRes.data);
          put({ foxiReddit }).catch(() => {});
        } else if (!foxiReddit.ok) {
          foxiReddit = { ...defaultFoxiReddit(), error: rdRes.status === 401 ? 'Login foxigrow.com diperlukan.' : `Status Reddit gagal dimuat (${rdRes.code || rdRes.status || 'error'}).` };
        }
      } catch {}
      return foxiWallet;
    } catch (e) {
      foxiWallet = { ...foxiWallet, ok: foxiWallet.fetchedAt > 0, error: `Gagal memuat data FoxiGrow: ${e.message}` };
      return foxiWallet;
    } finally {
      foxiWalletInFlight = null;
    }
  })();
  return foxiWalletInFlight;
}

// ── Check-in harian FoxiGrow ─────────────────────────────────────────────────
// API: GET /api/v1/checkin/status?tz=<offset> → status hari ini; POST /api/v1/checkin {timezoneOffset}.
function normalizeFoxiCheckin(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const hist = Array.isArray(d.checkInHistory) ? d.checkInHistory.slice(-30).map(String) : [];
  return {
    ok: true, fetchedAt: now(), error: '',
    todayChecked: d.todayChecked === true,
    streak: Math.max(0, num(d.streak)),
    totalCheckIns: Math.max(0, num(d.totalCheckIns)),
    todayReward: num(d.todayReward),
    todayQuestCount: Math.max(0, num(d.todayQuestCount)),
    canCheckIn: d.todayChecked !== true && d.canCheckIn !== false,
    lastCheckIn: String(d.lastCheckIn || (hist.length ? hist[hist.length - 1] : '')) || '',
    checkInHistory: hist,
    config: d.config && typeof d.config === 'object' ? d.config : null,
  };
}

async function foxiRefreshCheckin(opts = {}) {
  const force = !!opts.force;
  // Saat sudah check-in hari ini cukup cek ulang tiap 30 menit (untuk pergantian hari);
  // kalau belum check-in dicek maks tiap 5 menit.
  const gap = foxiCheckin.ok && foxiCheckin.todayChecked ? 30 * 60 * 1000 : 5 * 60 * 1000;
  if (!force && foxiCheckin.lastTryAt && now() - foxiCheckin.lastTryAt < gap) return foxiCheckin;
  foxiCheckin.lastTryAt = now();
  try {
    const r = await foxiApi('GET', `/checkin/status?tz=${new Date().getTimezoneOffset()}`);
    if (r.status === 401) return foxiCheckin;
    if (r.ok && r.data && typeof r.data === 'object') {
      foxiCheckin = normalizeFoxiCheckin(r.data);
      put({ foxiCheckin }).catch(() => {});
    }
  } catch {}
  return foxiCheckin;
}

async function foxiDoCheckin(id) {
  if (!alive(id)) return false;
  try {
    const r = await foxiApi('POST', '/checkin', { timezoneOffset: new Date().getTimezoneOffset() });
    if (r.status === 401) { await handleFoxiSessionExpired(); return false; }
    const raw = r.data || {};
    const d = (raw.data && typeof raw.data === 'object' && (raw.data.success !== undefined || raw.data.reward !== undefined || raw.data.streak !== undefined)) ? raw.data : raw;
    if (d.success === true || (r.ok && d.success !== false && (Number(d.reward) > 0 || Number(d.streak) > 0))) {
      const reward = Number(d.reward) || Number(foxiCheckin.todayReward) || 0;
      const streak = Number(d.streak) || (Number(foxiCheckin.streak) || 0) + 1;
      foxiCheckin = {
        ...foxiCheckin, ok: true, fetchedAt: now(), error: '', todayChecked: true, canCheckIn: false,
        streak, totalCheckIns: (Number(foxiCheckin.totalCheckIns) || 0) + 1,
        lastCheckIn: new Date().toISOString().slice(0, 10),
      };
      put({ foxiCheckin }).catch(() => {});
      foxiLog(`Check-in harian FoxiGrow BERHASIL: streak ${streak} hari${reward ? `, +${reward} FG Coin` : ''}.`, 'success');
      clearFoxiError();
      try { await foxiRefreshWallet({ force: true }); broadcastState(); } catch {}
      return true;
    }
    const msg = String(d.message || d.msg || d.error || d.code || '').trim();
    if (/already|sudah|checked/i.test(msg)) {
      foxiCheckin = { ...foxiCheckin, ok: true, todayChecked: true, canCheckIn: false };
      put({ foxiCheckin }).catch(() => {});
      return false;
    }
    foxiLog(`Check-in harian FoxiGrow gagal${msg ? ': ' + msg : ''}.`, 'warn');
    return false;
  } catch (e) {
    foxiLog(`Check-in harian FoxiGrow error: ${e.message}`, 'warn');
    return false;
  }
}

// ── Retry otomatis FoxiGrow (maks RETRY_MAX_ATTEMPTS percobaan per quest) ────
function pruneFoxiRetryState() {
  const cutoff = now() - 2 * DAY_MS;
  for (const [k, v] of Object.entries(foxiRetryState)) {
    if (!v || !(Number(v.lastAt) > cutoff)) delete foxiRetryState[k];
  }
}
function foxiRetryMark(questId, reason) {
  const k = String(questId);
  const prev = foxiRetryState[k];
  const nowTs = now();
  const sameEpisode = prev && (nowTs - (Number(prev.lastAt) || 0) < 24 * HOUR_MS);
  const attempts = Math.min(RETRY_MAX_ATTEMPTS + 1, sameEpisode ? (Number(prev.attempts) || 0) + 1 : 1);
  const backoffMs = attempts === 1 ? (2 + Math.random() * 2) * 60000
    : attempts === 2 ? (5 + Math.random() * 4) * 60000
      : 12 * HOUR_MS;
  foxiRetryState[k] = { attempts, nextAt: nowTs + Math.round(backoffMs), lastAt: nowTs, reason: String(reason || '').slice(0, 120) };
  pruneFoxiRetryState();
  put({ foxiRetryState }).catch(() => {});
  return foxiRetryState[k];
}
function foxiRetryClear(questId) {
  const k = String(questId);
  if (foxiRetryState[k]) { delete foxiRetryState[k]; put({ foxiRetryState }).catch(() => {}); }
}
function foxiRetryDueCount(ts = now()) {
  let n = 0;
  for (const st of Object.values(foxiRetryState)) {
    if (st && (Number(st.attempts) || 0) < RETRY_MAX_ATTEMPTS && (Number(st.nextAt) || 0) <= ts) n++;
  }
  return n;
}

let foxiSessionPausedUntil = 0;
let foxiCaptchaLog = []; // epoch ms kemunculan captcha FoxiGrow (12 jam terakhir) untuk jeda bertingkat
let foxiWithdrawState = { inFlight: false, lastTryAt: 0, lastNoticeAt: 0, lastMessage: '', skipKey: '' };
function foxiLog(msg, level = 'info') { log(`[FoxiGrow] ${msg}`, level); }
async function foxiEnterGatePause(until, msg) {
  foxiGateUntil = Math.max(foxiGateUntil || 0, until || 0);
  if (foxiEnabled && enabledModeKeys().length <= 1) {
    await enterCooldownPause('foxi_gate', foxiGateUntil, msg);
    return true;
  }
  foxiLog(msg, 'warn');
  return false;
}
// Captcha FoxiGrow = pemeriksaan level akun/questwall (berlaku untuk semua jaringan), bukan kesalahan
// jaringan tertentu. Jeda seluruh mode FoxiGrow bertingkat (60 → 120 → 240 → 360 menit dalam 12 jam),
// jangan cooldown per jaringan karena membuat quest jaringan lain ikut terbuang satu per satu.
async function foxiPauseCaptcha(meta, label, phase = 'claim', questId = '') {
  const ts = now();
  foxiCaptchaLog = (Array.isArray(foxiCaptchaLog) ? foxiCaptchaLog : [])
    .map(Number).filter(t => Number.isFinite(t) && ts - t < 12 * HOUR_MS).slice(-12);
  const mins = [60, 120, 240, 360][Math.min(3, foxiCaptchaLog.length)];
  foxiCaptchaLog.push(ts);
  const until = ts + mins * 60000;
  const m = `FoxiGrow: captcha muncul saat ${phase} "${label}" — seluruh mode FoxiGrow dijeda ${mins} menit (jaringan lain tetap jalan).`;
  if (questId) {
    recordTrapSkip(`foxi:${questId}`, 'captcha_required');
    foxiLog(`Quest "${label}" (#${questId}) memicu captcha — quest ini dilewati 24 jam agar tidak mengulang captcha.`, 'warn');
  }
  setFoxiError(m);
  notify('foxi_captcha_' + Math.floor(ts / 300000), 'FoxiGrow: Captcha', m);
  telegramEvent(`⏸️ <b>FoxiGrow dijeda</b>\n${telegramHtml(m)}`);
  await foxiEnterGatePause(until, m);
  // Simpan SETELAH foxiGateUntil di-set agar jeda captcha tetap berlaku setelah service worker reload.
  saveFoxiState();
}
function foxiSolveCaptchaDailyPauseUntil(ts = now()) {
  // Batas verifikasi captcha harian FoxiGrow direset harian (UTC midnight = 07:00 WIB).
  const d = new Date(ts);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 5);
}
async function foxiPauseCaptchaDaily(reason) {
  // Batas verifikasi captcha harian FoxiGrow = batas akun (bukan kesalahan quest):
  // jeda mode FoxiGrow sampai reset harian berikutnya, TANPA trapSkip quest & tanpa eskalasi captchaLog.
  const ts = now();
  const until = Math.max(ts + 30 * 60 * 1000, foxiSolveCaptchaDailyPauseUntil(ts));
  foxiGateUntil = Math.max(foxiGateUntil || 0, until);
  const m = `FoxiGrow: batas verifikasi captcha harian tercapai (${reason || 'CAPTCHA_VERIFY_DAILY_LIMITED'}) — mode FoxiGrow dijeda s/d ${new Date(until).toLocaleString('id-ID')} (reset harian), quest tidak di-skip.`;
  setFoxiError(m);
  foxiLog(m, 'warn');
  notify('foxi_captcha_daily_' + Math.floor(ts / 600000), 'FoxiGrow: Batas Captcha Harian', m);
  await foxiEnterGatePause(until, m);
  saveFoxiState();
}
function setFoxiError(msg) {
  STATE.foxiLastError = String(msg || '');
}
function clearFoxiError() {
  STATE.foxiLastError = '';
}

function foxiTsMs(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') { if (!Number.isFinite(v)) return 0; return v < 1e12 ? Math.round(v * 1000) : Math.round(v); }
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : 0;
}

function saveFoxiState() {
  try {
    const cutoff = now() - 3 * DAY_MS;
    for (const [k, v] of Object.entries(foxiDoneIds)) if (!v || Number(v.at) < cutoff) delete foxiDoneIds[k];
    for (const [k, v] of Object.entries(foxiTypePauses)) if (!(Number(v) > now())) delete foxiTypePauses[k];
  } catch {}
  put({ foxiState: { gateUntil: foxiGateUntil, typePauses: foxiTypePauses, doneIds: foxiDoneIds, captchaLog: (foxiCaptchaLog || []).slice(-12) } }).catch(() => {});
}

function foxiNetOfQuest(q) {
  const t = String((q && q.type) || '').toUpperCase();
  if (FOXI_QUEST_TYPES[t]) return FOXI_QUEST_TYPES[t].platform;
  const p = String((q && q.platform) || '').toLowerCase();
  if (p === 'x') return 'twitter';
  if (/^youtube/.test(p)) return 'youtube';
  if (/^twitter/.test(p)) return 'twitter';
  if (/^tiktok/.test(p)) return 'tiktok';
  if (/^instagram/.test(p)) return 'instagram';
  if (/^reddit/.test(p)) return 'reddit';
  return p || 'other';
}

function foxiQuestIsMulti(q) {
  const t = String((q && q.type) || '').toUpperCase();
  return !!(q && q.isMultiStep) || /MULTI_STEP/.test(t);
}

function foxiQuestAction(q) {
  const t = String((q && q.type) || '').toUpperCase();
  if (FOXI_QUEST_TYPES[t]) return FOXI_QUEST_TYPES[t].action;
  const code = String((q && (q.actionCode || (Array.isArray(q.subTasks) && q.subTasks[0] && q.subTasks[0].type))) || '').toUpperCase();
  if (FOXI_CUSTOM_ACTIONS[code]) return FOXI_CUSTOM_ACTIONS[code];
  const low = code.toLowerCase();
  if (['follow', 'like', 'comment', 'share', 'subscribe', 'join', 'save', 'favorite', 'repost', 'retweet', 'view', 'play', 'vote'].includes(low)) return low;
  return null;
}

function foxiQuestBucket(q) {
  const action = foxiQuestAction(q);
  if (action) return bucketOfAction(action);
  const code = String((q && q.actionCode) || '').toLowerCase();
  if (code) return bucketOfAction(code);
  return 'other';
}

function foxiQuestMeta(q) {
  const type = String((q && q.type) || '').toUpperCase();
  const net = foxiNetOfQuest(q);
  const isMulti = foxiQuestIsMulti(q);
  const verifyMethod = String((q && q.stepDetails && q.stepDetails.verifyMethod) || '').toUpperCase();
  const proofFields = (q && q.stepDetails && Array.isArray(q.stepDetails.proofFields)) ? q.stepDetails.proofFields : [];
  const requiresProof = !!(q && q.requiresProofImage) || verifyMethod === 'MANUAL' || proofFields.length > 0 || type === 'CUSTOM_TASK';
  const rewardUsd = Number(q && q.reward && q.reward.amount) || 0;
  const rewardPts = Number(q && q.reward && q.reward.points) || 0;
  const label = (q && q.title) || `${type} ${platformName(net)}`;
  const action = foxiQuestAction(q);
  return { type, net, isMulti, verifyMethod, proofFields, requiresProof, rewardUsd, rewardPts, label, action };
}

// ── API page-context helpers ─────────────────────────────────────────────────
async function foxiUploadImageInPage(params) {
  try {
    const blobRes = await fetch(params.dataUrl);
    const blob = await blobRes.blob();
    const type = blob.type || 'image/jpeg';
    const file = new File([blob], (params.filename || 'proof') + '.jpg', { type });
    const fd = new FormData();
    fd.append('file', file);
    // Endpoint upload FoxiGrow butuh JWT dari localStorage (tanpa ini dibalas 200 {success:false, UNAUTHORIZED}).
    const headers = {};
    try {
      const tok = localStorage.getItem('questwall_token') || '';
      if (tok) headers.Authorization = 'Bearer ' + tok;
    } catch {}
    const res = await fetch('/api/v1/upload/image', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers, body: fd });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { httpOk: res.ok, status: res.status, data };
  } catch (e) {
    return { httpOk: false, status: 0, data: null, error: String((e && e.message) || e) };
  }
}

async function ensureFoxiTab() {
  if (foxiTabId) {
    try {
      const tab = await chrome.tabs.get(foxiTabId);
      if (tab && /^https:\/\/foxigrow\.com\//i.test(tab.url || '') && !tab.discarded) return foxiTabId;
    } catch {}
    foxiTabId = null;
    foxiTabOwned = false;
  }
  // Pakai tab foxigrow.com yang sudah terbuka (mis. tab user yang sudah login) agar tidak buka tab ganda.
  try {
    const tabs = await chrome.tabs.query({ url: 'https://foxigrow.com/*' });
    const found = (tabs || []).find(t => t && t.id != null && !t.discarded && /^https:\/\/foxigrow\.com\//i.test(t.url || ''));
    if (found) { foxiTabId = found.id; foxiTabOwned = false; return foxiTabId; }
  } catch {}
  try {
    const tab = await chrome.tabs.create({ url: FOXI_DASH_URL, active: false });
    foxiTabId = tab.id;
    foxiTabOwned = true;
    await waitForTabLoad(foxiTabId, 25000);
    await sleep(1800);
    return foxiTabId;
  } catch (e) {
    foxiLog(`Gagal membuka tab FoxiGrow: ${e.message}`, 'error');
    return null;
  }
}

async function foxiApi(method, path, body) {
  const tabId = await ensureFoxiTab();
  if (!tabId) return { ok: false, httpOk: false, status: 0, code: 'NO_TAB', data: {} };
  const call = (tId) => runInTab(tId, prapiInPage, [{ method, path: FOXI_API_BASE + path, body, authStorageKey: 'questwall_token' }]);
  let r = await call(tabId);
  if (!r || r.error || r.status === 0) {
    try {
      await chrome.tabs.update(tabId, { url: FOXI_DASH_URL });
      await waitForTabLoad(tabId, 18000);
      await sleep(900);
    } catch {}
    r = await call(tabId);
  }
  if (!r) return { ok: false, httpOk: false, status: 0, code: 'NETWORK', data: {}, error: 'no_response' };
  const data = (r.data && typeof r.data === 'object') ? r.data : {};
  const code = String(data.code || data.error || data.msg || '');
  const ok = !!(r.httpOk && r.data && data.ok !== false && data.success !== false);
  const htmlResponse = (r.rawText && /^\s*</.test(r.rawText)) || (!r.data && r.httpOk);
  return { ok, httpOk: r.httpOk, status: r.status, code, data, rawText: r.rawText || '', htmlResponse, error: r.error || '' };
}

async function foxiRunInMain(tabId, func, args = []) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
    return results && results[0] ? results[0].result : null;
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Jalankan widget Cloudflare Turnstile resmi FoxiGrow di halaman (MAIN world).
// Jangan klik langsung saat widget muncul: tunggu ±10-12 dtk sampai checklist/centang hijau,
// baru (bila belum ada token) klik lembut sekali di area checkbox, lalu tunggu token callback.
async function foxiTurnstileInPage(params) {
  const siteKey = String((params && params.siteKey) || '').trim();
  if (!siteKey) return { ok: false, error: 'captchaSiteKey kosong' };
  const loadTs = () => new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
    let waited = 0;
    const poll = setInterval(() => {
      if (window.turnstile) { clearInterval(poll); resolve(window.turnstile); }
      else if ((waited += 250) > 15000) { clearInterval(poll); reject(new Error('Turnstile script timeout')); }
    }, 250);
    if (existing) return;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true; s.defer = true;
    s.onerror = () => { clearInterval(poll); reject(new Error('Turnstile script gagal dimuat')); };
    document.head.appendChild(s);
  });
  let wrap = document.getElementById('__tuntasin_ts_wrap');
  if (wrap) { try { wrap.remove(); } catch {} }
  wrap = document.createElement('div');
  wrap.id = '__tuntasin_ts_wrap';
  wrap.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#fff;color:#111;padding:6px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.28);min-width:300px;min-height:65px;display:flex;align-items:center;justify-content:center;';
  if (document.body) document.body.appendChild(wrap);
  let widgetId = null;
  try {
    const ts = await loadTs();
    const out = await new Promise((resolve) => {
      let done = false;
      const finish = (r) => {
        if (done) return;
        done = true;
        resolve(r);
      };
      const waitMs = Math.max(15000, Math.min(90000, Number(params.waitMs) || 60000));
      const hardTimer = setTimeout(() => finish({ ok: false, error: 'timeout menunggu checklist hijau Turnstile' }), waitMs);
      try {
        widgetId = ts.render(wrap, {
          sitekey: siteKey,
          theme: 'light',
          callback: (tok) => { clearTimeout(hardTimer); finish({ ok: true, token: String(tok || '') }); },
          'error-callback': () => { clearTimeout(hardTimer); finish({ ok: false, error: 'Turnstile error-callback' }); },
          'expired-callback': () => {},
        });
      } catch (e) {
        clearTimeout(hardTimer);
        return finish({ ok: false, error: String((e && e.message) || e) });
      }
      // Jangan klik widget: checklist hijau Turnstile muncul otomatis (biasanya ±5-15 dtk di tab aktif).
    });
    return Object.assign({ widgetId }, out);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    setTimeout(() => {
      try { if (window.turnstile && widgetId != null) window.turnstile.remove(widgetId); } catch {}
      try { wrap.remove(); } catch {}
    }, 900);
  }
}

async function foxiSolveCaptcha(siteKey, label = '', jobId = null) {
  const key = String(siteKey || '').trim();
  if (!key) return { ok: false, error: 'captchaSiteKey kosong' };
  const tabId = await ensureFoxiTab();
  if (!tabId) return { ok: false, error: 'tab FoxiGrow tidak tersedia' };
  // Widget Turnstile butuh tab FoxiGrow aktif/terlihat: di tab background challenge-nya bisa timeout.
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.windowId != null) { try { await chrome.windows.update(tab.windowId, { focused: true }); } catch {} }
    await chrome.tabs.update(tabId, { active: true });
    await sleep(500);
  } catch {}
  foxiLog(`Captcha FoxiGrow muncul${label ? ` untuk "${label}"` : ''} — menunggu checklist Turnstile hijau (tidak klik instan)...`, 'warn');
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await foxiRunInMain(tabId, foxiTurnstileInPage, [{ siteKey: key, waitMs: 60000 }]);
    if (res && res.ok && res.token) break;
    if (attempt === 0) {
      foxiLog(`Turnstile belum hijau (${(res && res.error) || 'tidak ada token'}) — mencoba ulang widget sekali...`, 'warn');
      await sleep(1500);
    }
  }
  if (!res || !res.ok || !res.token) {
    return { ok: false, error: (res && res.error) || 'Turnstile tidak menghasilkan token' };
  }
  const vr = await foxiApi('POST', '/captcha/verify', { token: res.token });
  const vd = (vr && vr.data) || {};
  if (vr && vr.ok && vd.success !== false && vd.blocked !== true && vd.authExpired !== true) {
    foxiLog('Captcha FoxiGrow terverifikasi (checklist Turnstile hijau) — melanjutkan quest.', 'success');
    return { ok: true, data: vd };
  }
  const reason = String(vd.message || vd.msg || vd.code || (vr && vr.code) || '').trim();
  if (vd.dailyLimited || /DAILY/i.test(reason)) return { ok: false, daily: true, error: reason || 'batas verifikasi harian' };
  if (vd.rateLimited) return { ok: false, rateLimited: true, error: reason || 'rate limited' };
  if (vd.blocked || vd.authExpired) return { ok: false, blocked: true, error: reason || 'blocked/authExpired' };
  return { ok: false, error: reason || 'verify captcha gagal' };
}

async function handleFoxiSessionExpired() {
  const msg = 'Sesi login FoxiGrow berakhir. Login ulang di https://foxigrow.com lalu klik Mulai bot lagi.';
  setFoxiError(msg);
  foxiLog(msg, 'error');
  notify('foxi_session_' + now(), 'FoxiGrow: Login Dibutuhkan', msg);
  if (foxiEnabled && enabledModeKeys().length <= 1) {
    await stopBot('foxi_session_expired');
    return;
  }
  foxiSessionPausedUntil = now() + 15 * 60 * 1000;
}

async function foxiBindOrLoginPause(net, detail) {
  const p = String(net || '').toLowerCase();
  const key = ['twitter', 'tiktok', 'youtube', 'instagram', 'facebook'].includes(p) ? p : 'other';
  const ms = 2 * 60 * 60 * 1000;
  const hint = detail || `Bind akun ${platformName(key)} di foxigrow.com (Profile) lalu klik Mulai bot lagi.`;
  applyPlatformCooldown(key, ms, 'needs_login', hint);
  const msg = `FoxiGrow butuh bind/login ${platformName(key)}: ${hint}`;
  setFoxiError(msg);
  foxiLog(msg, 'warn');
  notify('foxi_bind_' + key + '_' + Math.floor(now() / 1800000), 'FoxiGrow: Akun Belum Terhubung', msg);
}

async function foxiFetchQuests() {
  const out = [];
  let page = 1, totalPages = 1;
  for (let guard = 0; guard < 6; guard++) {
    const r = await foxiApi('GET', `/quests?lang=en&page=${page}&pageSize=50`);
    if (r.status === 401) return { session: true };
    if (!r.httpOk || !r.data || r.data.ok === false) return { ok: false, code: r.code || ('HTTP_' + r.status), status: r.status };
    const items = Array.isArray(r.data.items) ? r.data.items : [];
    out.push(...items);
    totalPages = Math.max(1, Number(r.data.totalPages) || 1);
    if (page >= totalPages) break;
    page++;
  }
  return { ok: true, rows: out };
}

// Daftar quest milik user (My Tasks): IN_PROGRESS / CHECKING / COMPLETED / EXPIRED.
async function foxiFetchMyQuests(statusGroup) {
  try {
    const r = await foxiApi('GET', `/quests/my?statusGroup=${encodeURIComponent(statusGroup)}&page=1&pageSize=20`);
    if (r.status === 401) return { session: true, items: [] };
    if (!r.httpOk || !r.data) return { ok: false, items: [] };
    return { ok: true, items: Array.isArray(r.data.items) ? r.data.items : [] };
  } catch { return { ok: false, items: [] }; }
}

function foxiMyQuestToCandidate(it) {
  if (!it || !it.quest) return null;
  const q = { ...it.quest };
  q.id = String(it.questId || it.quest.id || '');
  if (!q.id) return null;
  q.userStatus = String(it.status || q.userStatus || '').toUpperCase();
  q.buttonType = String(it.buttonType || 'restart').toLowerCase();
  q.canRetry = it.canRetry !== false;
  q._fromMy = true;
  q._forceReclaim = true;
  return q;
}

async function foxiAbandon(questId) {
  try {
    const r = await foxiApi('POST', `/quests/${encodeURIComponent(questId)}/abandon`, {});
    return !!(r.data && r.data.success);
  } catch { return false; }
}

async function foxiUploadProofImage(dataUrl, questId, jobId = '') {
  const tabId = await ensureFoxiTab();
  if (!tabId) return '';
  const r = await runInTab(tabId, foxiUploadImageInPage, [{ dataUrl, filename: `foxi_${questId}_${Date.now()}` }]);
  if (r && r.httpOk && r.data && r.data.success && r.data.url) {
    if (!(await waitProofUploadSettled(jobId, 'FoxiGrow'))) return '';
    return String(r.data.url);
  }
  return '';
}

// ── Pemilihan quest ──────────────────────────────────────────────────────────
function foxiQuestEligible(q, ts = now(), opts = {}) {
  if (!q || q.id == null) return { ok: false, reason: 'invalid' };
  const status = String(q.status || '').toUpperCase();
  if (status && status !== 'ACTIVE') return { ok: false, reason: 'status' };
  if (q.hidden === true) return { ok: false, reason: 'hidden' };
  if (q.locked === true) return { ok: false, reason: 'locked' };
  if (Array.isArray(q.lockedConditions) && q.lockedConditions.length > 0) return { ok: false, reason: 'locked' };
  const us = String(q.userStatus || '').toUpperCase();
  const btn = String(q.buttonType || '').trim().toLowerCase();
  const retryLike = ['restart', 'retry', 'continue'].includes(btn) || q.canRetry === true || q._fromMy === true;
  if (us && !['ABANDONED', 'EXPIRED'].includes(us)) {
    if (['CLAIMED', 'IN_PROGRESS', 'REJECTED'].includes(us) && retryLike) {
      // Boleh di-restart / lanjutkan dengan forceReclaim (slot dicek di bawah).
    } else if (['SUBMITTED', 'CHECKING', 'VERIFYING', 'PENDING', 'PENDING_REVIEW'].includes(us)) {
      return { ok: false, reason: 'pendingReview' };
    } else if (!retryLike) {
      return { ok: false, reason: 'userStatus' };
    }
  }
  const slotEnd = foxiTsMs(q.slotExpiresAt);
  if (q.hasSlot && slotEnd > ts && !(q._fromMy && retryLike)) return { ok: false, reason: 'slot' };
  // Quest Reddit "Join a Subreddit" (high-value) kini diizinkan lagi: captcha ditangani Turnstile;
  // bila tetap gagal, foxiPauseCaptcha menjeda mode FoxiGrow + melewati quest itu 24 jam.
  const meta = foxiQuestMeta(q);
  if (!meta.isMulti && !meta.action) return { ok: false, reason: 'unsupported' };
  if (meta.action && !isSupportedAction(meta.net, meta.action)) return { ok: false, reason: 'unsupported' };
  if (meta.proofFields.some(f => f && f.required && !['link', 'text'].includes(String(f.type || '').toLowerCase()))) return { ok: false, reason: 'unsupported' };
  if (!profileNetworkEnabled(profileOf('foxi'), meta.net)) return { ok: false, reason: 'platformOff' };
  if (meta.net === 'reddit') {
    const redditReason = foxiRedditGuardReason(foxiReddit, meta, ts);
    if (redditReason) return { ok: false, reason: redditReason };
  }
  const key = platformKeyForTask(meta.net);
  if ((platformCooldownUntil[meta.net] || 0) > ts || (platformCooldownUntil[key] || 0) > ts) return { ok: false, reason: 'cool' };
  if (netPacingUntilFor(meta.net) > ts) return { ok: false, reason: 'netPace' };
  if (q.targetUrl && !meta.isMulti && meta.action && targetRecentlyActed(meta.net, meta.action, q.targetUrl, ts, 'foxi')) return { ok: false, reason: 'dupTarget' };
  if ((foxiTypePauses[meta.type] || 0) > ts) return { ok: false, reason: 'typePause' };
  const bucket = foxiQuestBucket(q);
  const fprof = profileOf('foxi');
  if (!profileSlotAllowed(fprof, key, bucket)) return { ok: false, reason: 'quota' };
  if (!isPacingReady(key, bucket)) return { ok: false, reason: 'pacing' };
  if (fprof.minRewardEnabled && meta.rewardUsd < Number(fprof.minRewardValue)) return { ok: false, reason: 'minReward' };
  if (isTrapSkipped('foxi:' + q.id)) return { ok: false, reason: 'trap' };
  if (meta.action && isActionBreakerPaused(meta.net, meta.action, ts)) return { ok: false, reason: 'breaker' };
  if (q.targetUrl && !meta.isMulti && meta.action && isTargetTrapSkipped(meta.net, meta.action, q.targetUrl)) return { ok: false, reason: 'trap' };
  const rs = foxiRetryState[String(q.id)];
  let retryDue = false;
  if (rs && !opts.ignoreRetry) {
    const due = (Number(rs.nextAt) || 0) <= ts;
    if (!due) {
      return { ok: false, reason: (Number(rs.attempts) || 0) >= RETRY_MAX_ATTEMPTS ? 'retryExhausted' : 'retryWait' };
    }
    if ((Number(rs.attempts) || 0) >= RETRY_MAX_ATTEMPTS) {
      // Jeda panjang (12 jam) selesai → mulai episode retry baru.
      delete foxiRetryState[String(q.id)];
      put({ foxiRetryState }).catch(() => {});
    }
    retryDue = true;
  }
  return { ok: true, meta, bucket, key, retryDue };
}

function foxiPickQuest(rows, opts = {}) {
  const fp = profileOf('foxi') || {};
  const hvOn = !!fp.highValueEnabled;
  const hvMin = Math.max(0, Number(fp.highValueMin) || 0);
  const reasons = { status: 0, hidden: 0, locked: 0, userStatus: 0, pendingReview: 0, slot: 0, unsupported: 0, platformOff: 0, cool: 0, netPace: 0, dupTarget: 0, typePause: 0, quota: 0, pacing: 0, minReward: 0, trap: 0, breaker: 0, retryWait: 0, retryExhausted: 0, redditUnknown: 0, redditUnbound: 0, redditBlocked: 0, redditWarmup: 0, redditPace: 0 };
  const elig = [];
  let hvCount = 0, hvTotal = 0;
  for (const q of rows || []) {
    const r = foxiQuestEligible(q);
    if (hvOn && q && q.id != null) {
      const qm = r.meta || foxiQuestMeta(q);
      const qReward = Number(qm && qm.rewardUsd) || 0;
      const st = String(q.status || '').toUpperCase();
      const activeLike = (!st || st === 'ACTIVE') && q.hidden !== true && q.locked !== true
        && !(Array.isArray(q.lockedConditions) && q.lockedConditions.length > 0)
        && profileNetworkEnabled(fp, qm.net)
        && (qm.isMulti ? true : !!(qm.action && isSupportedAction(qm.net, qm.action)))
        && !(qm.proofFields || []).some(f => f && f.required && !['link', 'text'].includes(String(f.type || '').toLowerCase()))
        && !isTrapSkipped('foxi:' + q.id);
      if (qReward >= hvMin && activeLike) { hvCount++; hvTotal += qReward; }
    }
    if (!r.ok) { if (reasons[r.reason] !== undefined) reasons[r.reason]++; continue; }
    elig.push({ q, meta: r.meta, bucket: r.bucket, retryDue: r.retryDue, highValue: hvOn && (Number(r.meta.rewardUsd) || 0) >= hvMin });
  }
  if (opts.trackSummary) {
    if (!STATE.highValue) STATE.highValue = { prs: null, foxi: null, turbo: null };
    STATE.highValue.foxi = hvOn
      ? { at: now(), threshold: hvMin, count: hvCount, total: Number(hvTotal.toFixed(4)), currency: 'USD' }
      : null;
  }
  if (!elig.length) {
    const parts = Object.entries(reasons).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
    return { status: 'none', summary: parts.join(', ') || 'daftar kosong', reasons };
  }
  // Prioritas: nilai besar (opsional; sesama nilai besar diurut nominal terbesar) → retry → reward tertinggi → multi-step belakangan.
  elig.sort((a, b) => {
    const ha = a.highValue ? 0 : 1;
    const hb = b.highValue ? 0 : 1;
    if (ha !== hb) return ha - hb;
    const rwa = Number(a.meta.rewardUsd) || 0, rwb = Number(b.meta.rewardUsd) || 0;
    const ra = a.retryDue ? 0 : 1, rb = b.retryDue ? 0 : 1;
    if (a.highValue) return (rwb - rwa) || (ra - rb) || ((a.meta.isMulti ? 1 : 0) - (b.meta.isMulti ? 1 : 0));
    return (ra - rb) || (rwb - rwa) || ((a.meta.isMulti ? 1 : 0) - (b.meta.isMulti ? 1 : 0));
  });
  return Object.assign({ status: 'selected' }, elig[0]);
}

// ── Komentar positif & konten tugas ──────────────────────────────────────────
function foxiWalkStrings(obj, depth = 0) {
  if (obj == null || depth > 3) return [];
  if (typeof obj === 'string') return [obj];
  if (typeof obj === 'number' || typeof obj === 'boolean') return [];
  if (Array.isArray(obj)) return obj.flatMap(x => foxiWalkStrings(x, depth + 1));
  if (typeof obj === 'object') return Object.values(obj).flatMap(x => foxiWalkStrings(x, depth + 1));
  return [];
}

function foxiExtractAssignedText(assigned) {
  if (assigned == null) return '';
  let obj = assigned;
  if (typeof obj === 'string') {
    const s = obj.trim();
    if (!s) return '';
    if (/^[\[{]/.test(s)) { try { obj = JSON.parse(s); } catch { return s; } } else return s;
  }
  if (obj && typeof obj === 'object') {
    const keys = ['comment', 'commentText', 'comment_text', 'text', 'content', 'body', 'message', 'quote', 'answer', 'value'];
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    for (const k of keys) {
      if (obj[k] && typeof obj[k] === 'object') {
        const inner = foxiExtractAssignedText(obj[k]);
        if (inner) return inner;
      }
    }
    const strs = foxiWalkStrings(obj).map(s => s.trim()).filter(s => s && !/^https?:\/\//i.test(s) && s.length >= 3);
    if (strs.length) return strs.sort((a, b) => b.length - a.length)[0];
  }
  return '';
}

function foxiCommentText(assigned, quest, net) {
  const isReddit = String(net || '').toLowerCase() === 'reddit';
  const fromAssigned = foxiExtractAssignedText(assigned);
  // Akun Reddit tidak boleh posting link (red line warm-up) — pakai template natural tanpa link.
  if (fromAssigned && !(isReddit && /https?:\/\//i.test(fromAssigned))) {
    // Semua komentar minimal 5 kata (termasuk Reddit: template natural 2 kalimat).
    if (commentWordCount(fromAssigned) >= 5) return fromAssigned;
  }
  const ps = quest && quest.postSpec;
  if (ps && typeof ps === 'object') {
    for (const k of ['comment', 'commentText', 'text', 'requiredText']) {
      if (typeof ps[k] === 'string' && ps[k].trim()) {
        const txt = ps[k].trim();
        if (isReddit && /https?:\/\//i.test(txt)) continue;
        if (commentWordCount(txt) >= 5) return txt;
      }
    }
  }
  if (isReddit) {
    const pool = FOXI_REDDIT_COMMENTS;
    const recent = foxiRedditRecentComments.filter(i => Number.isInteger(i) && i >= 0 && i < pool.length);
    let candidates = pool.map((_, i) => i).filter(i => !recent.includes(i));
    if (!candidates.length) candidates = pool.map((_, i) => i);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    foxiRedditRecentComments.push(pick);
    while (foxiRedditRecentComments.length > 6) foxiRedditRecentComments.shift();
    return pool[pick];
  }
  // Komentar positif acak dari database (minimal 5 kata, anti-ulang).
  return pickPositiveComment({ minWords: 5 });
}

function foxiBuildProofObj(meta, extra) {
  const type = FOXI_PROOF_TYPES[meta.type] || (meta.type === 'CUSTOM_TASK' ? 'custom_task' : (meta.action || (meta.type || 'task').toLowerCase()));
  const proof = { type };
  if (extra && extra.tweetLink) proof.tweetLink = extra.tweetLink;
  if (extra && extra.proofField) proof.proofField = extra.proofField;
  return proof;
}

// ── Klasifikasi respons submit/claim ─────────────────────────────────────────
function foxiClassifySubmit(data) {
  const d = data || {};
  const code = String(d.code || d.msg || d.message || '').toUpperCase();
  if (d.authExpired) return 'auth';
  if (d.captchaRequired) return 'captcha';
  if (d.typeRateLimit) return 'type_rate_limit';
  if (d.blocked || d.duplicateTarget) return 'blocked';
  if (d.requiresPlatformBind) return 'bind';
  if (d.questEnded || code === 'QUEST_NOT_ACTIVE') return 'ended';
  if (d.slotExpired || d.needReclaim) return 'expired';
  if (d.quotaFull) return 'quota';
  if (d.notInTargetGroup) return 'not_qualified';
  if (d.alreadyCompleted) return 'already';
  if (d.verifying) return 'verifying';
  if (d.retryLater || d.notYet) return 'retry';
  if (d.requiresProofImage) return 'need_proof';
  if (d.pendingReview || code === 'QUEST_SUBMITTED_PENDING' || (d.data && String(d.data.status || '').toUpperCase() === 'SUBMITTED')) return 'pending';
  if (d.success || d.verified || String(d.status || '').toUpperCase() === 'REWARDED') return 'rewarded';
  return 'failed';
}

function foxiClassifyStepSubmit(data) {
  const d = data || {};
  const code = String(d.code || d.msg || d.message || '').toUpperCase();
  if (d.authExpired) return 'auth';
  if (d.captchaRequired) return 'captcha';
  if (d.typeRateLimit) return 'type_rate_limit';
  if (d.blocked || d.duplicateTarget) return 'blocked';
  if (d.requiresPlatformBind) return 'bind';
  if (d.questEnded) return 'ended';
  if (d.stepExpired || code === 'QUEST_STEP_EXPIRED' || d.slotExpired || d.needReclaim) return 'expired';
  if (d.quotaFull) return 'quota';
  if (d.pendingReview || code === 'QUEST_SUBMITTED_PENDING' || (d.data && String(d.data.status || '').toUpperCase() === 'SUBMITTED')) return 'pending';
  if (d.success) return (d.data && d.data.hasNextStep === false) ? 'success_last' : 'success';
  if (d.retryLater || d.notYet) return 'retry';
  return 'failed';
}

async function foxiClaim(quest, forceReclaim = false) {
  const r = await foxiApi('POST', `/quests/${encodeURIComponent(quest.id)}/claim?g=1`, { forceReclaim: !!forceReclaim });
  if (r.status === 401 || r.authExpired) return { ok: false, kind: 'auth', data: {}, message: 'Sesi FoxiGrow berakhir.' };
  const d = (r.data && typeof r.data === 'object') ? r.data : {};
  const code = String(d.code || d.msg || d.error || '').toUpperCase();
  const message = String(d.message || d.msg || d.error || '').trim();
  if (d.slotExpired || d.needReclaim || /SLOT_EXPIRED|NEED_RECLAIM/.test(code)) return { ok: false, kind: 'reclaim', data: d, message };
  if (d.captchaRequired) return { ok: false, kind: 'captcha', data: d, message };
  if (d.requiresPlatformBind) return { ok: false, kind: 'bind', data: d, message, platform: String(d.platform || '').toLowerCase() };
  if (d.requiresTwitterBind) return { ok: false, kind: 'bind', data: d, message, platform: 'twitter' };
  if (d.requiresJoinCommunity) return { ok: false, kind: 'join_gate', data: d, message };
  if (d.typeRateLimit) return { ok: false, kind: 'type_rate_limit', data: d, message };
  if (d.throttled || code === 'QUEST_BUSY') return { ok: false, kind: 'busy', data: d, message };
  if (d.blocked) return { ok: false, kind: 'blocked', data: d, message };
  if (d.authExpired) return { ok: false, kind: 'auth', data: d, message };
  if (d.notInTargetGroup) return { ok: false, kind: 'not_qualified', data: d, message };
  if (d.questEnded || code === 'QUEST_NOT_ACTIVE') return { ok: false, kind: 'ended', data: d, message };
  if (d.targetingCooldown || code === 'QUEST_TARGETING_COOLDOWN') return { ok: false, kind: 'targeting', data: d, message };
  if (d.quotaFull || code === 'QUEST_CONTENT_POOL_EMPTY' || /QUOTA|DRIP|CONTENT_POOL/.test(code)) return { ok: false, kind: 'quota', data: d, message };
  if (code === 'QUEST_ACCESS_BLOCKED') return { ok: false, kind: 'blocked', data: d, message };
  if (code === 'QUEST_CLAIM_TRUST_SCORE_TOO_LOW') return { ok: false, kind: 'join_gate', data: d, message: message || 'Trust score belum cukup untuk klaim.' };
  if (d.success === false) return { ok: false, kind: 'failed', data: d, message: message || code || 'claim ditolak' };
  if (r.httpOk && (d.success || d.slotExpiresAt || d.slotTtlSeconds || d.targetUrl || d.subTaskTargets || d.verifyDelay != null)) return { ok: true, kind: 'ok', data: d, message };
  if (!r.httpOk) return { ok: false, kind: 'failed', data: d, message: message || `HTTP ${r.status}` };
  return { ok: false, kind: 'failed', data: d, message: message || 'Respons claim tidak dikenal' };
}

async function foxiHandleClaimFailure(quest, meta, claim, id) {
  const orderKey = `foxi:${quest.id}`;
  const kind = (claim && claim.kind) || 'failed';
  const msg = (claim && claim.message) || '';
  if (kind === 'auth') { await handleFoxiSessionExpired(); return; }
  if (kind === 'captcha') {
    await foxiPauseCaptcha(meta, meta.label, 'claim', quest.id);
    return;
  }
  if (kind === 'bind') { await foxiBindOrLoginPause((claim && claim.platform) || '', msg || ''); return; }
  if (kind === 'join_gate') {
    foxiGateUntil = now() + 6 * HOUR_MS; saveFoxiState();
    const m = `FoxiGrow meminta syarat komunitas/trust score dulu${msg ? ' (' + msg + ')' : ''}. Bot dijeda 6 jam; penuhi syaratnya lalu jalankan lagi.`;
    foxiLog(m, 'warn');
    notify('foxi_joingate_' + now(), 'FoxiGrow: Jeda Syarat Akun', m);
    await foxiEnterGatePause(foxiGateUntil, m);
    return;
  }
  if (kind === 'type_rate_limit') {
    const type = String(meta.type || '').toUpperCase();
    let at = foxiTsMs(claim && claim.data && claim.data.nextAvailableAt);
    if (!(at > now())) at = now() + 15 * 60 * 1000;
    foxiTypePauses[type] = at; saveFoxiState();
    foxiLog(`Batas tipe task ${type}: ${msg || 'terlalu sering'} — tipe ini dijeda s/d ${new Date(at).toLocaleTimeString('id-ID')}.`, 'warn');
    return;
  }
  if (kind === 'busy') { recordTrapSkip(orderKey, 'DRIP_COOLDOWN sibuk'); foxiLog(`Quest "${meta.label}" sibuk (${msg || 'busy'}) — coba lagi nanti.`, 'warn'); return; }
  if (kind === 'quota') { recordTrapSkip(orderKey, 'QUOTA_FULL_COOLDOWN'); foxiLog(`Quest "${meta.label}" kuota/drip penuh (${msg || 'quotaFull'}) — dilewati sementara.`, 'warn'); return; }
  if (kind === 'targeting') {
    let until = foxiTsMs(claim && claim.data && claim.data.cooldownUntil);
    if (!(until > now())) until = now() + 10 * 60 * 1000;
    pruneTrapSkips();
    trapSkips[orderKey] = { count: 1, until, reason: 'QUEST_TARGETING_COOLDOWN' };
    put({ trapSkips }).catch(() => {});
    foxiLog(`Quest "${meta.label}" cooldown target s/d ${new Date(until).toLocaleTimeString('id-ID')}.`, 'warn');
    return;
  }
  if (kind === 'not_qualified') { ensureFoxiStats(); STATE.foxiStats.skippedCount++; recordTrapSkip(orderKey, 'NOT_FOUND tidak memenuhi kriteria target'); return; }
  if (kind === 'ended') { ensureFoxiStats(); STATE.foxiStats.skippedCount++; recordTrapSkip(orderKey, 'NOT_FOUND quest ended'); return; }
  if (kind === 'blocked') {
    foxiGateUntil = now() + 6 * HOUR_MS; saveFoxiState();
    const m = `FoxiGrow: akun dibatasi/duplikat target (${msg || 'blocked'}). Bot FoxiGrow dijeda 6 jam.`;
    setFoxiError(m);
    foxiLog(m, 'error');
    notify('foxi_blocked_' + now(), 'FoxiGrow: Akun Dibatasi', m);
    await foxiEnterGatePause(foxiGateUntil, m);
    return;
  }
  if (kind === 'reclaim') {
    const rs = foxiRetryMark(quest.id, 'butuh reclaim slot: ' + (msg || 'slotExpired'));
    foxiLog(`Quest "${meta.label}" butuh reclaim (${msg || 'slotExpired'}) — dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'warn');
    return;
  }
  ensureFoxiStats();
  STATE.foxiStats.skippedCount++;
  const rs = foxiRetryMark(quest.id, 'claim gagal: ' + (msg || 'failed'));
  foxiLog(`Gagal claim "${meta.label}"${msg ? ': ' + msg : ''} — akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'warn');
}

// ── Aksi DOM di halaman target (pakai cs-actions.js yang sudah ada) ──────────
function foxiResolveTarget(net, action, rawUrl) {
  const task = { platform: net, action: action || 'view', targetUrl: rawUrl, target: '' };
  try { return resolveTargetUrl(task); } catch { return normalizeHttpUrl(rawUrl) || ''; }
}

// ── FoxiGrow KEYWORD_SEARCH (cari & tonton video YouTube + like + share) ─────
function foxiExtractSearchQuery(assigned, quest, claimData) {
  const rawCandidates = [];
  const add = (value, keyHint = '') => {
    if (value == null) return;
    if (typeof value === 'string') {
      const s = value.trim();
      if (!s) return;
      if (/^[\[{]/.test(s)) { try { add(JSON.parse(s), keyHint); return; } catch {} }
      rawCandidates.push({ s, keyHint });
      return;
    }
    if (typeof value === 'number') { rawCandidates.push({ s: String(value), keyHint }); return; }
    if (Array.isArray(value)) { for (const x of value) add(x, keyHint); return; }
    if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) add(v, k);
    }
  };
  add(assigned, 'assigned');
  if (claimData && typeof claimData === 'object') {
    for (const k of ['searchQuery', 'search_query', 'query', 'keyword', 'keywords', 'searchKeyword', 'videoTitle', 'video_title', 'title', 'content', 'text', 'assignedContent', 'targetUrl', 'url', 'videoUrl', 'link']) add(claimData[k], k);
    if (Array.isArray(claimData.subTaskTargets)) for (const st of claimData.subTaskTargets) { if (st && st.targetUrl) rawCandidates.push({ s: String(st.targetUrl), keyHint: 'subTaskTargetUrl' }); }
  }
  if (!rawCandidates.length) {
    add(quest && quest.description, 'description');
    add(quest && quest.targetUrl, 'targetUrl');
  }
  const score = (c) => {
    let s = 2;
    if (/keyword|query|search|title|video/i.test(c.keyHint || '')) s = 0;
    else if (/content|text|assigned/i.test(c.keyHint || '')) s = 1;
    if (/youtube\.com|youtu\.be/i.test(c.s)) s -= 1;
    return s;
  };
  rawCandidates.sort((a, b) => score(a) - score(b));
  for (const c of rawCandidates) {
    let s = String(c.s || '').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(s)) return { query: '', url: s };
    if (/^https?:\/\//i.test(s)) continue;
    s = s.replace(/^[\[{]\s*|\s*[\]}]$/g, '').trim();
    const quoted = /["“”'`]([^"“”'`]{2,90})["“”'`]/.exec(s);
    if (quoted) s = quoted[1].trim();
    if (s.length > 90) {
      const parts = s.split(/\s[-–—|]\s|[:\n]/).map(x => x.trim()).filter(Boolean);
      if (parts[0] && parts[0].length <= 90) s = parts[0]; else continue;
    }
    if (s.length < 2) continue;
    if (/^(search|watch|open|go to|find|like|share|subscribe|cari|tonton|buka)\b/i.test(s) && s.split(/\s+/).length > 5) continue;
    if (/^(keyword|query|search|title|content|text|url|none|null)$/i.test(s)) continue;
    return { query: s.replace(/^["'“”`]+|["'“”`]+$/g, '').trim(), url: '' };
  }
  return null;
}

function foxiFindYoutubeResultInPage(args) {
  const params = (Array.isArray(args) ? args[0] : args) || {};
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const q = norm(params.query);
  const words = q.split(/\s+/).filter(w => w.length > 2);
  const links = Array.from(document.querySelectorAll('a#video-title, a#video-title-link, ytd-video-renderer a#video-title-link, ytd-video-renderer a#video-title, ytd-rich-item-renderer a#video-title-link, a.yt-simple-endpoint[href*="/watch?v="], a[href*="/shorts/"]'));
  const seen = new Set();
  const out = [];
  for (const a of links) {
    const href = a.href || a.getAttribute('href') || '';
    if (!/\/watch\?v=|\/shorts\//.test(href)) continue;
    let u; try { u = new URL(href, location.origin); } catch { continue; }
    const key = u.searchParams.get('v') || u.pathname;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const title = norm(a.getAttribute('title') || a.textContent || (a.closest('ytd-video-renderer, ytd-rich-item-renderer') || {}).innerText || '');
    if (!title) continue;
    const matchAll = q && words.length > 0 && words.every(w => title.includes(w));
    const score = (q && title.includes(q)) ? 0 : (matchAll ? 1 : 2);
    out.push({ url: u.toString(), title: title.slice(0, 160), score });
  }
  out.sort((a, b) => a.score - b.score);
  return out.slice(0, 5);
}

async function foxiRunKeywordSearch(quest, meta, parsed, opts) {
  const { jobId, orderKey, waitSec } = opts;
  let videoUrl = '';
  if (parsed.url) {
    videoUrl = /^https?:\/\//i.test(parsed.url) ? parsed.url : (normalizeHttpUrl(parsed.url) || '');
  }
  if (!videoUrl) {
    const query = String(parsed.query || '').trim();
    if (!query) return { ok: false, detail: 'kata kunci pencarian kosong' };
    const searchUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
    foxiLog(`Keyword search YouTube: "${query}"`);
    await closeTargetTab();
    let tab = null;
    try {
      tab = await chrome.tabs.create({ url: searchUrl, active: true });
      STATE.targetTabId = tab.id;
      targetNavStatus.delete(tab.id);
    } catch (e) {
      return { ok: false, detail: 'gagal buka YouTube: ' + e.message };
    }
    await waitForTabLoad(tab.id, 28000);
    await sleep(randDelay(2500, 4200));
    if (!alive(jobId)) return { ok: false, aborted: true };
    if (await isTabErrorPage(tab.id)) { await closeTargetTab(); return { ok: false, detail: 'halaman pencarian YouTube gagal dimuat' }; }
    let results = await runInTab(tab.id, foxiFindYoutubeResultInPage, [{ query }]);
    if (!Array.isArray(results)) results = [];
    if (!results.length) {
      results = await runInTab(tab.id, () => {
        const out = [];
        for (const a of document.querySelectorAll('a[href*="/watch?v="]')) {
          const href = a.href || '';
          if (!href || out.some(x => x.url === href)) continue;
          out.push({ url: href, title: (a.textContent || '').trim().slice(0, 120), score: 2 });
          if (out.length >= 5) break;
        }
        return out;
      }, []);
      if (!Array.isArray(results)) results = [];
    }
    if (!results.length) {
      foxiLog(`Hasil pencarian YouTube untuk "${query}" tidak ditemukan.`, 'warn');
      await closeTargetTab();
      return { ok: false, detail: 'video YouTube tidak ditemukan' };
    }
    videoUrl = results[0].url;
    foxiLog(`Video YouTube ditemukan: ${results[0].title || videoUrl}`);
    await closeTargetTab();
    await sleep(randDelay(700, 1500));
  }
  if (!alive(jobId)) return { ok: false, aborted: true };
  foxiLog(`Menonton video YouTube ${waitSec} dtk: ${videoUrl}`);
  const viewRes = await foxiRunDomAction(videoUrl, 'youtube', 'view', '', orderKey, jobId, waitSec);
  if (!alive(jobId)) return { ok: false, aborted: true };
  foxiLog(`Tonton video YouTube: ${viewRes.status}${viewRes.detail ? ' · ' + viewRes.detail : ''}`, (viewRes.status === 'ok' || viewRes.status === 'already') ? 'info' : 'warn');
  if (!['ok', 'already'].includes(viewRes.status)) return { ok: false, detail: viewRes.detail || viewRes.status };
  const tabId = viewRes.tabId || STATE.targetTabId;
  if (!tabId) return { ok: false, detail: 'tab video YouTube tidak ditemukan' };
  for (const act of ['like', 'share']) {
    if (!alive(jobId)) return { ok: false, aborted: true };
    const params = { platform: 'youtube', action: act, kind: act, target: '', url: videoUrl, comment: '', account: '', waitSeconds: 0, apiCheck: false, taskId: orderKey };
    const rr = await callWithTimeout(() => sendAction(tabId, params), 90000, { status: 'failed', detail: 'timeout ' + act });
    foxiLog(`Aksi YouTube ${act}: ${rr.status}${rr.detail ? ' · ' + rr.detail : ''}`, ['ok', 'already', 'unconfirmed'].includes(rr.status) ? 'info' : 'warn');
    await sleep(randDelay(900, 1800));
  }
  return { ok: true, videoUrl };
}

async function foxiRunDomAction(rawUrl, net, action, comment, orderKey, jobId, waitSeconds = 0) {
  const url = foxiResolveTarget(net, action, rawUrl);
  if (!url) return { status: 'skipped', detail: 'link target kosong', url: '' };
  await closeTargetTab();
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url, active: true });
    STATE.targetTabId = tab.id;
    targetNavStatus.delete(tab.id);
  } catch (e) {
    return { status: 'failed', detail: 'gagal buka tab: ' + e.message, url };
  }
  const loadStatus = await waitForTabLoad(tab.id, 28000);
  if (!alive(jobId)) return { status: 'aborted', detail: 'dihentikan', url };
  let nav = targetNavStatus.get(tab.id) || null;
  if (!nav || (!nav.status && !nav.error)) { await sleep(150); nav = targetNavStatus.get(tab.id) || null; }
  const skipReason = shouldSkipTargetNavigation(nav);
  if (skipReason) return { status: 'skipped', detail: skipReason, url: url };
  if (await isTabErrorPage(tab.id)) {
    const navErr = String((nav && nav.error) || '');
    const canReload = !navErr || TRANSIENT_NAV_ERROR_RX.test(navErr);
    if (canReload) {
      targetLog(orderKey, `Halaman target gagal dimuat (${navErr || loadStatus || 'error'}), reload 1x...`, 'warn');
      try { await chrome.tabs.reload(tab.id); } catch {}
      await waitForTabLoad(tab.id, 25000);
      await sleep(900);
      if (!alive(jobId)) return { status: 'aborted', detail: 'dihentikan', url };
      if (await isTabErrorPage(tab.id)) return { status: 'skipped', detail: 'halaman target tidak dapat dibuka', url: url };
      nav = targetNavStatus.get(tab.id) || null;
      const skip2 = shouldSkipTargetNavigation(nav);
      if (skip2) return { status: 'skipped', detail: skip2, url: url };
    } else {
      return { status: 'skipped', detail: 'link tidak valid' + (navErr ? ` (${navErr})` : ''), url: url };
    }
  }
  await sleep(randDelay(1500, 3000));
  if (!alive(jobId)) return { status: 'aborted', detail: 'dihentikan', url };
  const params = {
    platform: net, action, kind: handlerKind(action), target: '', url,
    comment: comment || '', account: '', waitSeconds: Number(waitSeconds) || 0, apiCheck: false, taskId: orderKey,
  };
  const actionTimeoutMs = Math.max(240000, (Number(waitSeconds) || 0) * 1000 + 90000);
  let actionRes = await callWithTimeout(() => sendAction(tab.id, params), actionTimeoutMs, { status: 'failed', detail: 'timeout aksi target' });
  // Dukung aksi multi-langkah (mis. GitHub star dari link profil → buka repo dulu).
  let navHops = 0;
  while (alive(jobId) && actionRes && actionRes.status === 'navigate' && actionRes.navigateUrl && navHops < 2) {
    let hopUrl = '';
    try { const u = new URL(String(actionRes.navigateUrl), url); if (/^https?:$/i.test(u.protocol)) hopUrl = u.toString(); } catch {}
    if (!hopUrl) break;
    navHops++;
    targetNavStatus.delete(tab.id);
    try { await chrome.tabs.update(tab.id, { url: hopUrl }); } catch { break; }
    await waitForTabLoad(tab.id, 28000);
    if (!alive(jobId)) return { status: 'aborted', detail: 'dihentikan', url };
    if (await isTabErrorPage(tab.id)) break;
    await sleep(randDelay(1500, 2600));
    actionRes = await callWithTimeout(() => sendAction(tab.id, params), actionTimeoutMs, { status: 'failed', detail: 'timeout aksi target' });
  }
  return Object.assign({ status: 'failed', detail: '' }, actionRes || {}, { url, tabId: tab.id });
}

// ── Bukti screenshot + proofField (task MANUAL / CUSTOM_TASK) ────────────────
// Persiapan bukti X/Twitter: pastikan video live terlihat & diputar, dan username
// (@handle) terlihat di sidebar/menu akun sebelum screenshot diambil (syarat review FoxiGrow).
function foxiXProofPrepInPage() {
  try {
    var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
    var isVis = function (el) { if (!el || !el.isConnected) return false; var r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; var st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden'; };
    var vids = Array.prototype.slice.call(document.querySelectorAll('video')).sort(function (a, b) { return (b.offsetWidth * b.offsetHeight) - (a.offsetWidth * a.offsetHeight); });
    var vid = vids[0] || null;
    if (vid) {
      try { vid.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { try { vid.scrollIntoView(); } catch (e2) {} }
      try {
        if (vid.paused) {
          var p = vid.play();
          if (p && p.catch) p.catch(function () { try { vid.muted = true; var p2 = vid.play(); if (p2 && p2.catch) p2.catch(function () {}); } catch (e3) {} });
        }
      } catch (e) {}
    }
    var acct = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') || document.querySelector('button[aria-label*="Account menu" i]');
    var hasHandle = false;
    if (acct && isVis(acct)) {
      if (/@[A-Za-z0-9_]{2,}/.test(norm(acct.innerText || acct.getAttribute('aria-label') || ''))) hasHandle = true;
      else { try { acct.click(); } catch (e) {} }
    }
    return { video: !!vid, acct: !!(acct && isVis(acct)), hasHandle: hasHandle };
  } catch (e) { return { video: false, acct: false, hasHandle: false }; }
}
function foxiXAccountVisibleInPage() {
  try {
    var isVis = function (el) { if (!el || !el.isConnected) return false; var r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= (window.innerHeight || 0)) return false; var st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden'; };
    var sels = ['[data-testid="SideNav_AccountSwitcher_Button"]', 'button[aria-label*="Account menu" i]', '[role="menu"]', '[role="menuitem"]', '[data-testid="UserCell"]', '[data-testid="Dropdown"]'];
    for (var s = 0; s < sels.length; s++) {
      var els = document.querySelectorAll(sels[s]);
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (!isVis(el)) continue;
        var t = (el.innerText || '') + ' ' + (el.getAttribute('aria-label') || '');
        if (/@[A-Za-z0-9_]{2,}/.test(t)) {
          var r = el.getBoundingClientRect();
          if (r.width > 30 && r.height > 12) return true;
        }
      }
    }
    return false;
  } catch (e) { return false; }
}
async function foxiCaptureXAccountProof(quest, jobId = '') {
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: 'https://x.com/home', active: true });
    await waitForTabLoad(tab.id, 28000);
    await sleep(randDelay(4000, 6000));
    await runInTab(tab.id, foxiXProofPrepInPage, []);
    await sleep(1000);
    let visible = await runInTab(tab.id, foxiXAccountVisibleInPage, []);
    if (visible === false) { await sleep(1800); visible = await runInTab(tab.id, foxiXAccountVisibleInPage, []); }
    const dataUrl = await captureTargetTab(tab.id);
    if (!dataUrl) return '';
    return await foxiUploadProofImage(dataUrl, `xaccount_${quest && quest.id ? quest.id : 'quest'}`, jobId);
  } catch (e) {
    return '';
  } finally {
    if (tab && tab.id != null) { try { await chrome.tabs.remove(tab.id); } catch {} }
  }
}

async function foxiCollectProof(meta, quest, targetUrl, jobId = '') {
  const out = { proofImages: [], proofField: '', tweetLink: '', error: '' };
  const tabId = STATE.targetTabId;
  let xAccountVisible = true;
  if (!tabId) {
    out.error = 'tidak ada tab target untuk screenshot';
  } else {
    if (meta.net === 'twitter') {
      try {
        await chrome.tabs.update(tabId, { active: true });
        await runInTab(tabId, foxiXProofPrepInPage, []);
        await sleep(1100);
        const vis = await runInTab(tabId, foxiXAccountVisibleInPage, []);
        xAccountVisible = vis === true;
        if (!xAccountVisible) foxiLog(`Username X belum terlihat di halaman bukti "${meta.label}" — menyiapkan screenshot akun tambahan.`, 'warn');
      } catch {}
    }
    await sleep(randDelay(600, 1200));
    const dataUrl = await captureTargetTab(tabId);
    if (!dataUrl) out.error = 'screenshot bukti gagal diambil';
    else {
      const url = await foxiUploadProofImage(dataUrl, String(quest.id || 'quest'), jobId);
      if (url) {
        out.proofImages = [url];
        if (meta.net === 'twitter' && !xAccountVisible) {
          const accUrl = await foxiCaptureXAccountProof(quest, jobId);
          if (accUrl) out.proofImages.push(accUrl);
          else foxiLog('Screenshot bukti akun X tambahan gagal dibuat (username mungkin tidak terlihat di bukti).', 'warn');
        }
      } else out.error = 'upload screenshot bukti ke FoxiGrow gagal';
    }
  }
  // Link bukti: khusus Reddit pakai URL profil Reddit (bukan link subreddit/post);
  // jaringan lain memakai link target (tweet/video/channel).
  const redditProfile = meta.net === 'reddit'
    ? (String((foxiReddit && foxiReddit.profileUrl) || '').trim() || (foxiReddit && foxiReddit.username ? `https://www.reddit.com/user/${encodeURIComponent(foxiReddit.username)}/` : ''))
    : '';
  const defaultProof = redditProfile || targetUrl || '';
  const fields = Array.isArray(meta.proofFields) ? meta.proofFields : [];
  for (const f of fields) {
    const type = String((f && f.type) || '').toLowerCase();
    if (type === 'link' || type === 'text') {
      if (!out.proofField) out.proofField = defaultProof;
    }
  }
  if (!out.proofField && fields.some(f => f && ['link', 'text'].includes(String(f.type || '').toLowerCase()))) out.proofField = defaultProof;
  if (meta.net === 'twitter' && (meta.action === 'like' || meta.action === 'retweet')) out.tweetLink = targetUrl || '';
  return out;
}

// ── Loop submit/verify dengan throttle 10 dtk & retry sampai slot habis ──────
async function foxiSubmitLoop(quest, meta, opts) {
  const { jobId, orderKey, slotExpiresAt, targetUrl, proofBase } = opts;
  let slotEnd = slotExpiresAt;
  let proof = Object.assign({}, proofBase || {});
  let proofImages = [];
  let proofBuilt = false;
  let lastAt = 0, attempt = 0, lastCls = 'failed', lastData = null, lastMsg = '';
  const maxAttempts = 24;
  while (alive(jobId) && attempt < maxAttempts) {
    if (now() >= slotEnd - FOXI_SLOT_SAFETY_MS) return { kind: 'expired_local', data: lastData, message: lastMsg };
    if (lastAt) {
      const waitMs = lastAt + FOXI_VERIFY_THROTTLE_MS - now();
      if (waitMs > 0) {
        await sleepAlive(Math.min(waitMs, Math.max(0, slotEnd - FOXI_SLOT_SAFETY_MS - now())), jobId, 'Jeda verify FoxiGrow');
        if (!alive(jobId)) return { kind: 'aborted' };
      }
    }
    if (now() >= slotEnd - 4000) return { kind: 'expired_local', data: lastData, message: lastMsg };
    STATE.phase = 'foxi_verify';
    if (STATE.currentTask) STATE.currentTask.stage = 'verifying';
    broadcastState();
    const needProofFirst = !!meta.requiresProof && !proofBuilt;
    if (needProofFirst) {
      proofBuilt = true;
      const info = await foxiCollectProof(meta, quest, targetUrl, jobId);
      if (info.proofImages.length) proofImages = info.proofImages;
      proof = foxiBuildProofObj(meta, Object.assign({}, info, proofBase || {}));
      if (info.error) foxiLog(`Bukti "${meta.label}": ${info.error}`, 'warn');
      if (!alive(jobId)) return { kind: 'aborted' };
    }
    const body = { proof };
    if (proofImages.length) body.proofImages = proofImages;
    const r = await foxiApi('POST', `/quests/${encodeURIComponent(quest.id)}/submit`, body);
    lastAt = now(); attempt++;
    if (r.status === 401) return { kind: 'auth' };
    const d = r.data || {};
    lastData = d;
    const cls = foxiClassifySubmit(d);
    lastCls = cls;
    const msg = String(d.message || d.msg || d.error || d.code || '').trim();
    lastMsg = msg;
    foxiLog(`Verify "${meta.label}" (#${quest.id}) percobaan ${attempt}: ${cls}${msg ? ' · ' + msg : ''}`, (cls === 'rewarded' || cls === 'pending' || cls === 'already' || cls === 'verifying') ? 'info' : 'warn');
    if (cls === 'captcha') {
      const capKey = (d && (d.captchaSiteKey || d.siteKey)) || '';
      const capRes = await foxiSolveCaptcha(capKey, meta.label, jobId);
      if (capRes.ok) continue;
      foxiLog(`Captcha verifikasi FoxiGrow "${meta.label}" belum terlewati: ${capRes.error || 'tidak diketahui'}.`, 'warn');
      return { kind: 'captcha', data: d, message: msg, attempts: attempt };
    }
    const newSlot = foxiTsMs(d.slotExpiresAt);
    if (newSlot > now()) slotEnd = newSlot;
    else if (Number(d.slotTtlSeconds) > 0) slotEnd = now() + Number(d.slotTtlSeconds) * 1000;
    // Server minta bukti screenshot/link → kumpulkan sekarang lalu submit ulang.
    if (cls === 'need_proof' || (cls === 'pending' && meta.requiresProof && !proofImages.length)) {
      if (proofImages.length) return { kind: 'pending', data: d, message: msg };
      proofBuilt = true;
      const info = await foxiCollectProof(meta, quest, targetUrl, jobId);
      if (info.error) foxiLog(`Bukti "${meta.label}": ${info.error}`, 'warn');
      if (!info.proofImages.length && quest.requiresProofImage) return { kind: 'failed', data: d, message: info.error || msg || 'bukti gambar gagal disiapkan' };
      proofImages = info.proofImages || [];
      proof = foxiBuildProofObj(meta, Object.assign({}, info, proofBase || {}));
      continue;
    }
    if (['auth', 'bind', 'captcha', 'type_rate_limit', 'blocked', 'expired', 'ended', 'quota', 'not_qualified', 'rewarded', 'already', 'pending', 'verifying'].includes(cls)) {
      return { kind: cls, data: d, message: msg, attempts: attempt };
    }
    // retry / failed: selama slot masih ada, tunggu throttle lalu coba verify lagi.
    if (now() >= slotEnd - FOXI_SLOT_SAFETY_MS - 2500) return { kind: 'failed', data: d, message: msg, attempts: attempt };
    continue;
  }
  return { kind: alive(jobId) ? 'exhausted' : 'aborted', data: lastData, message: lastMsg, cls: lastCls, attempts: attempt };
}

async function foxiFinalizeQuest(quest, meta, bucket, orderKey, res, jobId) {
  const kind = (res && res.kind) || 'failed';
  const msg = (res && res.message) || '';
  const rewardMicro = Math.round((meta.rewardUsd || 0) * 10000);
  if (kind === 'aborted') { foxiLog(`Quest "${meta.label}" dihentikan (bot berhenti).`, 'warn'); return; }
  if (kind === 'auth') { await handleFoxiSessionExpired(); return; }
  if (kind === 'bind') { await foxiBindOrLoginPause((res.data && res.data.platform) || meta.net || '', msg || ''); return; }
  if (kind === 'rate_limit') {
    await applyRestrictionPause(meta.net, msg || 'pembatasan aktivitas terdeteksi', (res && res.waitSec) || null);
    await foxiAbandon(quest.id);
    return;
  }
  if (kind === 'captcha') {
    await foxiPauseCaptcha(meta, meta.label, 'verifikasi', quest.id);
    return;
  }
  if (kind === 'type_rate_limit') {
    const type = String(meta.type || '').toUpperCase();
    let at = foxiTsMs(res.data && res.data.nextAvailableAt);
    if (!(at > now())) at = now() + 15 * 60 * 1000;
    foxiTypePauses[type] = at; saveFoxiState();
    foxiLog(`Batas tipe task ${type} — dijeda s/d ${new Date(at).toLocaleTimeString('id-ID')}.`, 'warn');
    return;
  }
  if (kind === 'blocked') {
    foxiGateUntil = now() + 6 * HOUR_MS; saveFoxiState();
    const m = `FoxiGrow: akun dibatasi/duplikat target (${msg || 'blocked'}). Bot FoxiGrow dijeda 6 jam.`;
    setFoxiError(m);
    foxiLog(m, 'error');
    notify('foxi_blocked_' + now(), 'FoxiGrow: Akun Dibatasi', m);
    await foxiEnterGatePause(foxiGateUntil, m);
    return;
  }
  ensureFoxiStats();
  if (kind === 'not_qualified') { STATE.foxiStats.skippedCount++; recordTrapSkip(orderKey, 'NOT_FOUND tidak memenuhi kriteria target'); return; }
  if (kind === 'rewarded' || kind === 'already') {
    STATE.foxiStats.taskCount++;
    foxiDoneIds[String(quest.id)] = { at: now(), status: kind }; saveFoxiState();
    foxiRetryClear(quest.id);
    if (kind === 'rewarded') {
      STATE.foxiStats.confirmedCount++;
      if (rewardMicro > 0) recordEarning(rewardMicro, 'foxi');
      foxiLog(`Quest "${meta.label}" BERHASIL! +$${meta.rewardUsd.toFixed(4)}${meta.rewardPts ? ` +${meta.rewardPts} FG` : ''} (sesi: $${((STATE.foxiStats.earnedSessionMicro || 0) / 10000).toFixed(4)} | hari ini: $${(getEarnedTodayMicro('foxi') / 10000).toFixed(4)})`, 'success');
      clearFoxiError();
      try { await foxiRefreshWallet({ force: true }); broadcastState(); } catch {}
    } else {
      foxiLog(`Quest "${meta.label}" sudah pernah selesai (alreadyCompleted).`, 'info');
    }
    return;
  }
  if (kind === 'pending' || kind === 'verifying') {
    STATE.foxiStats.taskCount++;
    foxiDoneIds[String(quest.id)] = { at: now(), status: 'pending' }; saveFoxiState();
    foxiRetryClear(quest.id);
    foxiLog(`Quest "${meta.label}" terkirim & menunggu review FoxiGrow${msg ? ' · ' + msg : ''}.`, 'success');
    clearFoxiError();
    try { await foxiRefreshWallet({ force: true }); broadcastState(); } catch {}
    return;
  }
  if (kind === 'quota') { STATE.foxiStats.skippedCount++; recordTrapSkip(orderKey, 'QUOTA_FULL_COOLDOWN'); foxiLog(`Quest "${meta.label}": kuota/drip penuh (${msg || 'quotaFull'}) — dilewati sementara.`, 'warn'); return; }
  if (kind === 'expired' || kind === 'expired_local') {
    STATE.foxiStats.skippedCount++;
    await foxiAbandon(quest.id);
    const rs = foxiRetryMark(quest.id, 'slot habis: ' + (msg || kind));
    foxiLog(`Quest "${meta.label}": slot habis/kedaluwarsa — akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'warn');
    return;
  }
  if (kind === 'ended') { STATE.foxiStats.skippedCount++; recordTrapSkip(orderKey, 'NOT_FOUND quest ended'); return; }
  STATE.foxiStats.errorCount++;
  STATE.foxiStats.skippedCount++;
  const failMsg = `Verifikasi FoxiGrow "${meta.label}" gagal${msg ? ': ' + msg : ''}`;
  setFoxiError(failMsg);
  foxiLog(failMsg, 'warn');
  await foxiAbandon(quest.id);
  const retryInfo = foxiRetryMark(quest.id, 'verifikasi gagal: ' + (msg || kind));
  foxiLog(`Quest "${meta.label}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((retryInfo.nextAt - now()) / 60000))} mnt (percobaan ${retryInfo.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
}

// ── Multi-step quests (progress + submit-step) ───────────────────────────────
function foxiNormalizeSteps(data, ts = now()) {
  const arr = Array.isArray(data && data.steps) ? data.steps.slice().sort((a, b) => (Number(a.stepIndex) || 0) - (Number(b.stepIndex) || 0)) : [];
  const curIdx = Math.max(0, Math.min(Number(data && data.currentStep) || 0, Math.max(0, arr.length - 1)));
  const steps = arr.map((s, i) => {
    const st = String((s && s.status) || '').toUpperCase();
    const unlockAt = foxiTsMs(s && s.unlockAt);
    const deadline = foxiTsMs(s && s.stepDeadline);
    let state = 'todo';
    if (['VERIFIED', 'REWARDED', 'COMPLETED'].includes(st)) state = 'done';
    else if (st === 'SUBMITTED') state = 'review';
    else if (st === 'REJECTED') state = 'returned';
    else if (st === 'FINAL_REJECTED') state = 'final';
    else if (st === 'EXPIRED') state = 'expired';
    else if (st === 'LOCKED' && unlockAt > ts) state = 'locked';
    else if (i === curIdx) state = 'now';
    return {
      i, state, rawStatus: st, unlockAt, deadline,
      proofType: String((s && s.proofType) || 'IMAGE').toUpperCase(),
      label: String((s && (s.label || s.title)) || `Step ${i + 1}`),
      desc: String((s && s.description) || ''),
      targetUrl: (s && s.targetUrl) || '',
      ttl: Number(s && s.stepTtl) || 0,
      waitBefore: i > 0 ? (Number(arr[i - 1] && arr[i - 1].cooldownSeconds) || 0) : 0,
      rejectReason: (s && s.rejectReason) || '',
    };
  });
  const status = String((data && data.status) || '').toUpperCase();
  const cur = steps.find(s => s.state === 'now') || steps.find(s => ['todo', 'locked', 'returned'].includes(s.state)) || null;
  return {
    steps, cur, total: steps.length,
    status,
    expired: !!(data && data.expired) || status === 'EXPIRED',
    assignedContent: (data && data.assignedContent) || null,
    submitted: steps.filter(s => s.state === 'review' || s.state === 'done').length,
  };
}

function foxiStepAction(step, meta) {
  const txt = `${step.label || ''} ${step.desc || ''}`.toLowerCase();
  const lbl = String(step.label || '').toLowerCase();
  if (/\b(comment|komentar|reply|balas)\b/.test(txt)) return 'comment';
  if (/\b(retweet|repost|share|bagikan)\b/.test(txt)) return /tiktok/i.test(meta.net) ? 'repost' : 'retweet';
  if (/\b(like|suka|favorite|favourite|upvote)\b/.test(txt)) return meta.net === 'tiktok' ? 'favorite' : 'like';
  if (/\b(follow|ikuti|subscribe)\b/.test(txt)) return meta.net === 'youtube' ? 'subscribe' : 'follow';
  if (/\b(join|gabung|bergabung)\b/.test(txt)) return 'join';
  if (meta.action && !/^(get content|publish|submit link|review|copi|salin)/i.test(lbl)) return meta.action;
  return 'view';
}

async function foxiRunMultiStep(quest, meta, opts) {
  const { jobId, orderKey, slotEnd: claimSlotEnd, claimedTarget, assigned: claimAssigned, onActionDone } = opts;
  let slotEnd = claimSlotEnd || (now() + 15 * 60 * 1000);
  let assigned = claimAssigned || null;
  let pendingUnlockAt = 0;
  let justSubmitted = -1, justAt = 0;
  let lastRes = { kind: 'failed', message: 'tidak ada step yang bisa dikerjakan' };
  for (let round = 0; round < 30 && alive(jobId); round++) {
    const pr = await foxiApi('GET', `/quests/${encodeURIComponent(quest.id)}/progress?_t=${Date.now()}`);
    if (pr.status === 401) { lastRes = { kind: 'auth' }; break; }
    const pdata = pr.data && pr.data.success ? pr.data.data : null;
    if (!pdata) {
      const d = pr.data || {};
      if (d.reason === 'NOT_MULTI_STEP_QUEST' || d.msg === 'NOT_MULTI_STEP_QUEST') { lastRes = { kind: 'failed', message: 'bukan multi-step quest' }; break; }
      await sleepAlive(4000, jobId, 'Memuat progres FoxiGrow');
      continue;
    }
    if (pdata.assignedContent) assigned = pdata.assignedContent;
    const prog = foxiNormalizeSteps(pdata);
    const stepSlot = foxiTsMs(pdata.slotExpiresAt);
    if (stepSlot > slotEnd) slotEnd = stepSlot;
    if (prog.expired) { lastRes = { kind: 'expired' }; break; }
    if (prog.status === 'REWARDED' || prog.status === 'VERIFIED') { lastRes = { kind: 'rewarded', data: pdata }; break; }
    if (prog.status === 'SUBMITTED') { lastRes = { kind: 'pending', data: pdata }; break; }
    if (!prog.cur) { lastRes = { kind: 'pending', data: pdata }; break; }
    const step = prog.cur;
    // Progres bisa belum ter-update sesaat setelah submit-step sukses → tunggu & muat ulang dulu.
    if (justSubmitted === step.i && now() - justAt < 9000) {
      await sleepAlive(2000, jobId, `Menunggu progres step ${step.i + 1} FoxiGrow`);
      continue;
    }
    if (STATE.currentTask) { STATE.currentTask.label = `${meta.label} · step ${step.i + 1}/${prog.total}`; STATE.currentTask.stage = 'acting'; }
    broadcastState();
    foxiLog(`Step ${step.i + 1}/${prog.total} "${step.label}"${step.desc ? ' — ' + step.desc.slice(0, 120) : ''} (proof ${step.proofType}${step.rawStatus ? ', status ' + step.rawStatus : ''})`);
    const waitUntil = Math.max(step.unlockAt || 0, pendingUnlockAt || 0);
    if (waitUntil > now()) {
      const waitMs = Math.min(waitUntil - now() + 1200, 30 * 60 * 1000);
      foxiLog(`Step ${step.i + 1} belum terbuka — menunggu ${Math.ceil(waitMs / 1000)} dtk...`);
      await sleepAlive(waitMs, jobId, `Menunggu step ${step.i + 1} FoxiGrow`);
      pendingUnlockAt = 0;
      continue;
    }
    pendingUnlockAt = 0;
    if (step.deadline && step.deadline <= now() + 2000) { lastRes = { kind: 'expired', message: 'batas waktu step habis' }; break; }
    // 1) Aksi di halaman target step (bila ada)
    const stepTarget = step.targetUrl || (step.i === 0 ? claimedTarget : '') || '';
    const stepAction = foxiStepAction(step, meta);
    let actionUrl = stepTarget;
    if (stepTarget) {
      STATE.phase = 'foxi_act'; broadcastState();
      const commentText = stepAction === 'comment' ? foxiCommentText(assigned, quest, meta.net) : '';
      const stepWaitSec = (stepAction === 'view' || stepAction === 'play') ? parseDurationSeconds(`${meta.label || ''} ${step.label || ''} ${step.desc || ''}`, 4) : 0;
      const domRes = await foxiRunDomAction(stepTarget, meta.net, stepAction, commentText, orderKey, jobId, stepWaitSec);
      actionUrl = domRes.url || stepTarget;
      foxiLog(`Aksi step ${step.i + 1} ${platformName(meta.net)} ${stepAction}: ${domRes.status}${domRes.detail ? ' · ' + domRes.detail : ''}`, (domRes.status === 'ok' || domRes.status === 'already') ? 'info' : 'warn');
      if (domRes.status === 'needs_login') { lastRes = { kind: 'bind', message: domRes.detail || '', data: { platform: meta.net } }; break; }
      if (domRes.status === 'rate_limited' || domRes.status === 'needs_manual') { lastRes = { kind: 'rate_limit', message: domRes.detail || 'pembatasan aktivitas', waitSec: domRes.waitSec }; break; }
      if (domRes.status === 'aborted') { lastRes = { kind: 'aborted' }; break; }
      const softOk = ['ok', 'already', 'unconfirmed'].includes(domRes.status) && !(domRes.status === 'unconfirmed' && stepAction === 'comment');
      if (!softOk) { lastRes = { kind: 'failed', message: `aksi step ${step.i + 1} gagal: ${domRes.status}${domRes.detail ? ' · ' + domRes.detail : ''}` }; break; }
      if (domRes.status === 'ok') { try { onActionDone && onActionDone(stepTarget || actionUrl || ''); } catch {} }
    }
    // 2) Susun proof sesuai proofType step
    const assignedText = foxiExtractAssignedText(assigned);
    const proofBody = { stepIndex: step.i, proof: { customContent: assignedText || null, stepLabel: step.label || null, proofType: step.proofType } };
    if (step.proofType === 'TEXT') {
      proofBody.proofText = assignedText || foxiCommentText(assigned, quest, meta.net);
    } else if (step.proofType === 'LINK') {
      let link = actionUrl || stepTarget || claimedTarget || '';
      if (!/^https?:\/\//i.test(link)) {
        const m = String(step.desc || '').match(/https?:\/\/[^\s)]+/i);
        if (m) link = m[0];
      }
      if (!/^https?:\/\//i.test(link)) { lastRes = { kind: 'failed', message: `step ${step.i + 1} butuh proofLink tetapi link tidak tersedia` }; break; }
      proofBody.proofLink = link;
      proofBody.proofText = link;
    } else if (step.proofType === 'IMAGE') {
      const dataUrl = STATE.targetTabId ? await captureTargetTab(STATE.targetTabId) : null;
      if (!dataUrl) { lastRes = { kind: 'failed', message: `screenshot step ${step.i + 1} gagal diambil` }; break; }
      const upUrl = await foxiUploadProofImage(dataUrl, `${quest.id}_s${step.i}`, jobId);
      if (!upUrl) { lastRes = { kind: 'failed', message: `upload bukti step ${step.i + 1} gagal` }; break; }
      proofBody.proofImages = [upUrl];
      proofBody.proofImage = upUrl;
    } else if (step.proofType === 'VIDEO') {
      lastRes = { kind: 'failed', message: `step ${step.i + 1} butuh bukti video (manual)` };
      break;
    }
    // 3) submit-step (retry throttle)
    let stepFinished = false;
    for (let att = 0; att < 5 && alive(jobId); att++) {
      if (att > 0) await sleepAlive(FOXI_VERIFY_THROTTLE_MS, jobId, 'Jeda submit step FoxiGrow');
      if (now() >= slotEnd - 3000) { lastRes = { kind: 'expired', message: 'slot habis sebelum submit step' }; stepFinished = true; break; }
      STATE.phase = 'foxi_verify';
      if (STATE.currentTask) STATE.currentTask.stage = 'verifying';
      broadcastState();
      const sr = await foxiApi('POST', `/quests/${encodeURIComponent(quest.id)}/submit-step`, proofBody);
      if (sr.status === 401) { lastRes = { kind: 'auth' }; stepFinished = true; break; }
      const sd = sr.data || {};
      const sCls = foxiClassifyStepSubmit(sd);
      const smsg = String(sd.message || sd.msg || sd.error || sd.code || '').trim();
      foxiLog(`Submit step ${step.i + 1}/${prog.total}: ${sCls}${smsg ? ' · ' + smsg : ''}`, (sCls === 'success' || sCls === 'success_last' || sCls === 'pending') ? 'info' : 'warn');
      if (sCls === 'auth') { lastRes = { kind: 'auth' }; stepFinished = true; break; }
      if (sCls === 'success' || sCls === 'success_last') {
        const nx = foxiTsMs(sd.data && sd.data.nextUnlockAt);
        if (nx > 0) pendingUnlockAt = nx;
        justSubmitted = step.i; justAt = now();
        await sleepAlive(900, jobId, '');
        lastRes = { kind: 'continue' };
        stepFinished = true;
        break;
      }
      if (sCls === 'pending') { lastRes = { kind: 'pending', data: sd, message: smsg }; stepFinished = true; break; }
      if (['blocked', 'quota', 'type_rate_limit', 'bind', 'captcha', 'expired', 'ended'].includes(sCls)) {
        lastRes = { kind: sCls, data: sd, message: smsg };
        stepFinished = true;
        break;
      }
      // retry / failed → coba lagi setelah throttle
    }
    if (!stepFinished) { lastRes = { kind: 'failed', message: `submit step ${step.i + 1} gagal setelah beberapa percobaan` }; break; }
    if (lastRes.kind === 'continue') continue;
    break;
  }
  return lastRes;
}

// ── Proses satu quest (quick / manual / multi-step) ──────────────────────────
async function foxiProcessQuest(quest, id, opts = {}) {
  const meta = foxiQuestMeta(quest);
  const bucket = foxiQuestBucket(quest);
  const orderKey = `foxi:${quest.id}`;
  const btnLow = String(quest.buttonType || '').trim().toLowerCase();
  const usUp = String(quest.userStatus || '').toUpperCase();
  const forceReclaim = !!(opts.forceReclaim || quest._forceReclaim || ['restart', 'retry', 'continue'].includes(btnLow) || ['CLAIMED', 'IN_PROGRESS', 'REJECTED'].includes(usUp) || quest.canRetry === true);
  STATE.currentTask = {
    id: orderKey, platform: meta.net, action: meta.action || meta.type.toLowerCase(), label: meta.label,
    reward: meta.rewardUsd, bucket, stage: 'starting', startedAt: now(), aborted: false,
  };
  STATE.currentTaskMode = 'foxi';
  STATE.phase = 'foxi_claim';
  broadcastState();
  const fpHigh = profileOf('foxi');
  const foxiHighTag = fpHigh && fpHigh.highValueEnabled && meta.rewardUsd >= (Number(fpHigh.highValueMin) || 0) ? ' · prioritas nilai besar' : '';
  foxiLog(`Mengambil quest "${meta.label}" (#${quest.id} · ${platformName(meta.net)}) · $${meta.rewardUsd.toFixed(4)}${meta.rewardPts ? ` +${meta.rewardPts} FG` : ''}${forceReclaim ? ' · mode restart/reclaim' : ''}${foxiHighTag}`);
  // Tandai aksi selesai → kuota + pacing per platform + jeda antar aksi lintas jenis (human behaviour).
  let actionRecorded = false;
  const markActionDone = (targetRaw = '') => {
    if (actionRecorded || !bucket) return;
    actionRecorded = true;
    const fprof = profileOf('foxi');
    const key = platformKeyForTask(meta.net);
    recordBucketAction(bucket, meta.net, meta.action || meta.type.toLowerCase(), normalizeTargetKey(targetRaw || ''), 'foxi');
    markPlatformBucketPacing(key, bucket, fprof);
    markNetworkPacing(meta.net, bucket);
  };
  const cleanup = async () => {
    foxiMyCache.at = 0;
    await closeTargetTab();
    if (STATE.currentTask && String(STATE.currentTask.id) === orderKey) STATE.currentTask = null;
    broadcastState();
  };
  const isAborted = () => !alive(id) || (STATE.currentTask && String(STATE.currentTask.id) === orderKey && STATE.currentTask.aborted);
  try {
    let claim = await foxiClaim(quest, forceReclaim);
    if (!claim.ok && !forceReclaim && (claim.kind === 'reclaim' || (claim.data && (claim.data.needReclaim || claim.data.slotExpired)))) {
      foxiLog(`Quest "${meta.label}" minta reclaim slot — mencoba klaim ulang dengan forceReclaim...`, 'warn');
      claim = await foxiClaim(quest, true);
    }
    // Captcha FoxiGrow = Cloudflare Turnstile: tunggu checklist hijau (±10 dtk) lalu verifikasi token
    // dan ulangi claim; jangan langsung menyerah/pause saat percobaan pertama.
    let dailyCaptcha = false;
    for (let capTry = 0; !claim.ok && claim.kind === 'captcha' && capTry < 2; capTry++) {
      const capKey = (claim.data && (claim.data.captchaSiteKey || claim.data.siteKey)) || '';
      const capRes = await foxiSolveCaptcha(capKey, meta.label, id);
      if (!capRes.ok) {
        if (capRes.daily) {
          dailyCaptcha = true;
          await foxiPauseCaptchaDaily(capRes.error);
        } else {
          foxiLog(`Captcha FoxiGrow "${meta.label}" belum terlewati: ${capRes.error || 'tidak diketahui'}.`, 'warn');
        }
        break;
      }
      // Captcha sudah terverifikasi: beri jeda 10-12 dtk agar dianggap sukses server sebelum claim ulang.
      const captchaQuietMs = FOXI_START_QUIET_MS + Math.floor(Math.random() * 2000);
      foxiLog(`Captcha FoxiGrow "${meta.label}" terverifikasi — tunggu ${Math.ceil(captchaQuietMs / 1000)} dtk sebelum lanjut claim...`);
      await sleepAlive(captchaQuietMs, id, 'Menunggu captcha FoxiGrow dianggap sukses');
      if (isAborted()) return;
      claim = await foxiClaim(quest, forceReclaim);
    }
    if (!claim.ok && dailyCaptcha) { await cleanup(); return; }
    if (!claim.ok) { await foxiHandleClaimFailure(quest, meta, claim, id); await cleanup(); return; }
    // Kebijakan: setelah start/claim quest FoxiGrow sukses, diam dulu 10-12 dtk
    // (captcha/verifikasi awal sering butuh waktu dianggap sukses) sebelum buka target & aksi.
    const startQuietMs = FOXI_START_QUIET_MS + Math.floor(Math.random() * 2000);
    foxiLog(`Quest "${meta.label}" sudah di-start — diam dulu ${Math.ceil(startQuietMs / 1000)} dtk (biar captcha/start dianggap sukses) sebelum dikerjakan...`);
    await sleepAlive(startQuietMs, id, 'Diam setelah start quest FoxiGrow');
    if (isAborted()) return;
    const cd = claim.data || {};
    const estWatchSec = parseDurationSeconds(`${meta.label || ''} ${quest.description || ''}`, 0);
    const defaultSlotMs = meta.isMulti ? 15 * 60000 : Math.max(5 * 60000, (estWatchSec + 120) * 1000);
    const slotEnd = foxiTsMs(cd.slotExpiresAt) || (Number(cd.slotTtlSeconds) > 0 ? now() + Number(cd.slotTtlSeconds) * 1000 : now() + defaultSlotMs);
    if (meta.isMulti) {
      const mres = await foxiRunMultiStep(quest, meta, { jobId: id, orderKey, slotEnd, claimedTarget: String(cd.targetUrl || quest.targetUrl || '').trim(), assigned: cd.assignedContent || quest.assignedContent || null, onActionDone: markActionDone });
      if (!isAborted()) await foxiFinalizeQuest(quest, meta, bucket, orderKey, mres || { kind: 'failed' }, id);
      return;
    }
    const delayRaw = (cd.verifyDelay != null ? Number(cd.verifyDelay) : (quest.claimVerifyDelay != null ? Number(quest.claimVerifyDelay) : 60));
    const delaySec = Number.isFinite(delayRaw) && delayRaw >= 0 ? delayRaw : 60;
    let verifyAt = now() + delaySec * 1000;
    verifyAt = Math.min(verifyAt, Math.max(now(), slotEnd - 10000));
    const assigned = cd.assignedContent || quest.assignedContent || null;
    const subTaskTargets = Array.isArray(cd.subTaskTargets) ? cd.subTaskTargets : [];
    const claimedTarget = String(cd.targetUrl || quest.targetUrl || '').trim();
    if (meta.action === 'keyword_search') {
      const parsed = foxiExtractSearchQuery(assigned, quest, cd);
      if (!parsed || (!parsed.query && !parsed.url)) {
        foxiLog(`Quest "${meta.label}" (KEYWORD_SEARCH) tidak memberi kata kunci/link video — dilepas.`, 'warn');
        await foxiAbandon(quest.id);
        recordTrapSkip(orderKey, 'keyword search tanpa kata kunci');
        ensureFoxiStats(); STATE.foxiStats.skippedCount++;
        return;
      }
      const searchWaitSec = parseDurationSeconds(`${meta.label} ${quest.description || ''}`, 180);
      STATE.phase = 'foxi_act';
      if (STATE.currentTask) STATE.currentTask.stage = 'acting';
      broadcastState();
      const ks = await foxiRunKeywordSearch(quest, meta, parsed, { jobId: id, orderKey, waitSec: searchWaitSec });
      if (isAborted()) return;
      if (!ks || !ks.ok) {
        const why = (ks && ks.detail) || 'gagal keyword search';
        foxiLog(`Quest "${meta.label}" gagal dijalankan: ${why} — slot dilepas.`, 'warn');
        ensureFoxiStats(); STATE.foxiStats.errorCount++; setFoxiError(`FoxiGrow ${meta.label}: ${why}`);
        await foxiAbandon(quest.id);
        const rs = foxiRetryMark(quest.id, 'keyword search gagal: ' + why);
        foxiLog(`Quest "${meta.label}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
        return;
      }
      recordActionSuccess(meta.net, 'keyword_search');
      markActionDone(ks.videoUrl || '');
      const kwWaitMs = verifyAt - now();
      if (kwWaitMs > 1500) {
        foxiLog(`Menunggu timer verify ${Math.ceil(kwWaitMs / 1000)} dtk untuk "${meta.label}"...`);
        await sleepAlive(Math.min(kwWaitMs, Math.max(0, slotEnd - now() - 6000)), id, 'Menunggu timer verify FoxiGrow');
      }
      if (isAborted()) return;
      if (now() >= slotEnd - 3000) {
        foxiLog(`Slot quest "${meta.label}" habis sebelum verify.`, 'warn');
        ensureFoxiStats(); STATE.foxiStats.skippedCount++;
        await foxiAbandon(quest.id);
        const rs = foxiRetryMark(quest.id, 'slot habis sebelum verify');
        foxiLog(`Quest "${meta.label}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
        return;
      }
      const kwSubmit = await foxiSubmitLoop(quest, meta, { jobId: id, orderKey, slotExpiresAt: slotEnd, targetUrl: ks.videoUrl || claimedTarget, proofBase: foxiBuildProofObj(meta, {}) });
      if (!isAborted()) await foxiFinalizeQuest(quest, meta, bucket, orderKey, kwSubmit, id);
      return;
    }
    const targets = [];
    if (meta.type === 'CUSTOM_TASK' && Array.isArray(quest.subTasks) && quest.subTasks.length > 0) {
      for (const st of quest.subTasks) {
        const mp = subTaskTargets.find(x => x && String(x.id) === String(st.id));
        const url = (mp && mp.targetUrl) || st.targetUrl || claimedTarget || '';
        const act = FOXI_CUSTOM_ACTIONS[String(st.type || '').toUpperCase()] || meta.action || 'view';
        if (url) targets.push({ url, action: act, label: st.label || st.type || meta.label });
      }
    }
    if (!targets.length) {
      const firstMap = subTaskTargets[0] && subTaskTargets[0].targetUrl;
      const url = claimedTarget || firstMap || '';
      if (url) targets.push({ url, action: meta.action || 'view', label: meta.label });
    }
    if (!targets.length) {
      foxiLog(`Quest "${meta.label}" tidak memberi link target — dibatalkan.`, 'warn');
      await foxiAbandon(quest.id);
      recordTrapSkip(orderKey, 'link target kosong');
      ensureFoxiStats(); STATE.foxiStats.skippedCount++;
      return;
    }
    // Lindungi akun sosial: target+aksi yang sama mungkin sudah dikerjakan platform lain (PR.Social/TurboAbonnes).
    const freshTargets = targets.filter(tg => !targetRecentlyActed(meta.net, tg.action, tg.url, now(), 'foxi'));
    if (freshTargets.length !== targets.length) {
      if (!freshTargets.length) {
        foxiLog(`Quest "${meta.label}" dilewati: target sudah dikerjakan platform lain baru-baru ini (cegah aksi ganda di akun sosial yang sama).`, 'info');
        await foxiAbandon(quest.id);
        ensureFoxiStats(); STATE.foxiStats.skippedCount++;
        return;
      }
      foxiLog(`Sebagian target "${meta.label}" sudah dikerjakan platform lain — hanya target baru yang dikerjakan.`, 'info');
      targets.length = 0; targets.push(...freshTargets);
    }
    const commentText = targets.some(t => t.action === 'comment') ? foxiCommentText(assigned, quest, meta.net) : '';
    const watchHint = `${meta.label} ${quest.description || ''}`;
    let lastTargetUrl = targets[targets.length - 1].url;
    let actionFail = null;
    let didAction = false;
    let actionTargetKey = '';
    for (const tg of targets) {
      if (isAborted()) return;
      STATE.phase = 'foxi_act';
      if (STATE.currentTask) { STATE.currentTask.stage = 'acting'; STATE.currentTask.action = tg.action; }
      broadcastState();
      foxiLog(`Mengerjakan target ${platformName(meta.net)} (${tg.action}) -> ${tg.url}`);
      if (tg.action === 'comment' && commentText) foxiLog(`Komentar positif (${commentWordCount(commentText)} kata): "${commentText}"`);
      const actWait = (tg.action === 'view' || tg.action === 'play') ? parseDurationSeconds(`${watchHint} ${tg.label || ''}`, 8) : 0;
      if (actWait > 0) foxiLog(`Menonton ${platformName(meta.net)} ${actWait} dtk sebelum verifikasi...`);
      const res = await foxiRunDomAction(tg.url, meta.net, tg.action, commentText, orderKey, id, actWait);
      lastTargetUrl = res.url || tg.url;
      foxiLog(`Aksi ${platformName(meta.net)} ${tg.action}: ${res.status}${res.detail ? ' · ' + res.detail : ''}`, (res.status === 'ok' || res.status === 'already') ? 'info' : 'warn');
      if (res.status === 'ok' || res.status === 'already') {
        recordActionSuccess(meta.net, tg.action);
      } else if (!['needs_login', 'rate_limited', 'needs_manual', 'aborted', 'unconfirmed'].includes(res.status)) {
        recordActionFailure(meta.net, tg.action, res.status, res.detail || '');
        recordTargetTrap(meta.net, tg.action, tg.url, `aksi gagal: ${res.status}`);
      }
      if (res.status === 'needs_login') { await foxiBindOrLoginPause(meta.net, res.detail || ''); actionFail = 'login'; break; }
      if (res.status === 'rate_limited') { await applyRestrictionPause(meta.net, res.detail || 'pembatasan aktivitas', res.waitSec || null); actionFail = 'rate_limit'; break; }
      if (res.status === 'needs_manual') { applyPlatformCooldown(meta.net, 60 * 60 * 1000, 'manual', res.detail || 'butuh verifikasi manual'); notify('foxi_manual_' + meta.net + '_' + Math.floor(now() / 1800000), `FoxiGrow: ${platformName(meta.net)} Butuh Manual`, res.detail || 'Selesaikan verifikasi manual lalu jalankan lagi.'); actionFail = 'manual'; break; }
      if (res.status === 'aborted') return;
      if (!['ok', 'already', 'unconfirmed'].includes(res.status) || (res.status === 'unconfirmed' && tg.action === 'comment')) { actionFail = `${res.status}${res.detail ? ': ' + res.detail : ''}`; break; }
      if (res.status === 'ok') { didAction = true; actionTargetKey = lastTargetUrl || tg.url; }
    }
    if (didAction) markActionDone(actionTargetKey);
    if (actionFail) {
      foxiLog(`Quest "${meta.label}" dihentikan (${actionFail}) — slot dilepas.`, 'warn');
      if (!['login', 'rate_limit', 'manual'].includes(actionFail)) {
        ensureFoxiStats(); STATE.foxiStats.errorCount++; setFoxiError(`FoxiGrow ${meta.label}: ${actionFail}`);
      }
      await foxiAbandon(quest.id);
      if (!['login', 'rate_limit', 'manual'].includes(actionFail)) {
        const rs = foxiRetryMark(quest.id, 'aksi gagal: ' + actionFail);
        foxiLog(`Quest "${meta.label}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
      }
      return;
    }
    const waitMs = verifyAt - now();
    if (waitMs > 1500) {
      foxiLog(`Menunggu timer verify ${Math.ceil(waitMs / 1000)} dtk untuk "${meta.label}"...`);
      await sleepAlive(Math.min(waitMs, Math.max(0, slotEnd - now() - 6000)), id, 'Menunggu timer verify FoxiGrow');
    }
    if (isAborted()) return;
    if (now() >= slotEnd - 3000) {
      foxiLog(`Slot quest "${meta.label}" habis sebelum verify.`, 'warn');
      ensureFoxiStats(); STATE.foxiStats.skippedCount++;
      await foxiAbandon(quest.id);
      const rs = foxiRetryMark(quest.id, 'slot habis sebelum verify');
      foxiLog(`Quest "${meta.label}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
      return;
    }
    const submitRes = await foxiSubmitLoop(quest, meta, { jobId: id, orderKey, slotExpiresAt: slotEnd, targetUrl: lastTargetUrl, proofBase: foxiBuildProofObj(meta) });
    if (!isAborted()) await foxiFinalizeQuest(quest, meta, bucket, orderKey, submitRes, id);
  } catch (e) {
    ensureFoxiStats();
    STATE.foxiStats.errorCount++;
    const msg = `Error quest FoxiGrow ${meta && meta.label ? meta.label : quest.id}: ${e.message}`;
    setFoxiError(msg);
    foxiLog(msg, 'error');
    try { await foxiAbandon(quest.id); } catch {}
    try {
      const rs = foxiRetryMark(quest.id, 'error: ' + e.message);
      foxiLog(`Quest "${meta && meta.label ? meta.label : quest.id}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
    } catch {}
  } finally {
    await cleanup();
  }
}

// ── Satu iterasi loop FoxiGrow (non-blocking; waitMs dikembalikan ke orkestrator) ──
async function foxiLoopIteration(id) {
  if (foxiSessionPausedUntil > now()) {
    return { waitMs: Math.min(foxiSessionPausedUntil - now(), 10 * 60 * 1000), reason: 'FoxiGrow dijeda sementara' };
  }
  if (foxiGateUntil > now()) {
    if (foxiEnabled && enabledModeKeys().length <= 1) {
      await enterCooldownPause('foxi_gate', foxiGateUntil, `FoxiGrow dijeda sementara s/d ${new Date(foxiGateUntil).toLocaleString('id-ID')}.`);
      return { stop: true };
    }
    return { waitMs: Math.max(5000, Math.min(foxiGateUntil - now(), 10 * 60 * 1000)), reason: 'FoxiGrow dijeda' };
  }
  // Check-in harian FoxiGrow (sekali per hari; dicek berkala).
  try {
    await foxiRefreshCheckin({ force: false });
    if (foxiCheckin.ok && !foxiCheckin.todayChecked && foxiCheckin.canCheckIn !== false) {
      await foxiDoCheckin(id);
      if (!alive(id)) return { stop: true };
    }
  } catch {}
  // Perbarui saldo & riwayat saldo dari foxigrow.com (throttled; tidak memblokir quest).
  try {
    const beforeAt = foxiWallet.fetchedAt;
    await foxiRefreshWallet({ force: false });
    if (foxiWallet.fetchedAt !== beforeAt) broadcastState();
  } catch {}
  if (!alive(id)) return { stop: true };
  STATE.phase = 'foxi_pick';
  broadcastState();
  // 1) Tugas FoxiGrow terpending / perlu restart dari My Tasks (IN_PROGRESS & EXPIRED).
  let myPick = { status: 'none', summary: 'daftar kosong' };
  try {
    if (now() - (Number(foxiMyCache.at) || 0) > 25000 || !Array.isArray(foxiMyCache.items)) {
      const [ip, ex] = await Promise.all([foxiFetchMyQuests('IN_PROGRESS'), foxiFetchMyQuests('EXPIRED')]);
      if (!alive(id)) return { stop: true };
      if ((ip && ip.session) || (ex && ex.session)) { await handleFoxiSessionExpired(); return { waitMs: 5 * 60 * 1000 }; }
      const rows = [...((ip && ip.items) || []), ...((ex && ex.items) || [])];
      const actionable = [];
      for (const it of rows) {
        if (!it || !it.quest) continue;
        const stt = String(it.status || '').toUpperCase();
        const btype = String(it.buttonType || '').toLowerCase();
        if (['COMPLETED', 'REWARDED', 'CHECKING', 'SUBMITTED', 'VERIFYING'].includes(stt)) continue;
        if (!(it.canRetry || ['restart', 'retry', 'continue'].includes(btype) || ['CLAIMED', 'EXPIRED', 'REJECTED', 'IN_PROGRESS'].includes(stt))) continue;
        const q = foxiMyQuestToCandidate(it);
        if (q) actionable.push(q);
      }
      foxiMyCache = { at: now(), items: actionable };
    }
    myPick = foxiPickQuest(foxiMyCache.items || []);
  } catch {}
  if (!alive(id)) return { stop: true };
  let sel = myPick.status === 'selected' ? Object.assign({ fromMy: true }, myPick) : null;
  let pickSummary = '';
  if (!sel) {
    const qRes = await foxiFetchQuests();
    if (!alive(id)) return { stop: true };
    if (qRes.session) { await handleFoxiSessionExpired(); return { waitMs: 5 * 60 * 1000 }; }
    if (!qRes.ok) {
      logThrottled(`[FoxiGrow] Gagal membaca daftar quest (${qRes.code || 'error'}). Mencoba lagi...`, 15000, 'warn');
      return { waitMs: 6000, reason: 'Gagal baca daftar quest FoxiGrow' };
    }
    const pick = foxiPickQuest(qRes.rows, { trackSummary: true });
    if (pick.status === 'selected') sel = pick;
    else pickSummary = pick.summary || '';
    logHighValueDetection('foxi', '[FoxiGrow] ', 'quest FoxiGrow', STATE.highValue && STATE.highValue.foxi, '$');
  }
  if (!sel) {
    const paceWait = minPacingWaitMs();
    const waitMs = Math.min(60000, Math.max(5000, paceWait > 0 ? Math.min(paceWait, 60000) : 15000));
    const summary = [myPick.status !== 'none' && myPick.status !== 'selected' && myPick.summary ? `pending: ${myPick.summary}` : '', pickSummary].filter(Boolean).join(' | ') || 'daftar kosong';
    logThrottled(`[FoxiGrow] Belum ada quest yang bisa diambil (${summary}). Menunggu ${Math.round(waitMs / 1000)} dtk...`, 60000, 'info');
    return { waitMs, reason: 'Menunggu quest FoxiGrow' };
  }
  await foxiProcessQuest(sel.q, id, { forceReclaim: !!sel.fromMy || !!sel.q._forceReclaim || !!sel.retryDue });
  if (!alive(id)) return { stop: true };
  return { didWork: true, waitMs: randDelay(1500, 2800) };
}

// ─── Mode TurboAbonnes (app.turboabonnes.com) ─────────────────────────────────
// Laravel Livewire app: membaca daftar task, start, checkFollow, upload screenshot + submit via
// Livewire API di tab app.turboabonnes.com. Tiap mode (PR.Social/FoxiGrow/TurboAbonnes) bisa aktif bersamaan.
const TURBO_TASKS_URL = 'https://app.turboabonnes.com/tasks';
const TURBO_WALLET_URL = 'https://app.turboabonnes.com/wallet';
let turboTabId = null;
let turboTabOwned = false;
let turboWalletTabId = null;
let turboWalletTabOwned = false;
let turboHistoryTabId = null;
let turboHistoryTabOwned = false;
let turboLastHistoryAt = 0;
let turboHistoryTried = {};
let turboSessionPausedUntil = 0;
let turboLikesGateClosed = false;
let turboGateReloadAt = 0; // terakhir kali tab TurboAbonnes dimuat ulang untuk cek ulang gate likes TikTok
let turboActionCooldowns = {};
let turboFailedIds = {};
let turboRetryState = {}; // taskId -> { attempts, nextAt, lastAt, reason } antrean retry task gagal
let turboActiveTaskId = null;
let turboOrphanActiveSince = 0;
let turboWallet = {
  ok: false, fetchedAt: 0, lastTryAt: 0, error: '', loginNeeded: false,
  balanceEur: 0, withdrawalsLocked: false, tasksToGo: null, approvedTasks: null,
  payoutAddressSet: false, payoutAddressText: '', withdrawButtonAvailable: false,
  earnedTodayEur: 0, earnedTotalEur: 0, earnedTodayTasks: 0,
  withdrawnEur: 0, withdrawnCount: 0, withdrawPendingEur: 0, withdrawPendingCount: 0,
  history: [], sheetText: '', sheet: null, notice: '', sentId: null, amount: '', code: '',
};
let turboSummary = {
  fetchedAt: 0, lastTryAt: 0, error: '', dailyCount: 0, dailyLimit: 200,
  inReviewEur: 0, openTasks: 0, notice: '', page: 1, totalPages: 1, likesGate: false,
};
let turboWithdrawState = { inFlight: false, lastTryAt: 0, lastNoticeAt: 0, lastMessage: '', waitingCode: false, skipKey: '' };

function turboLog(msg, level = 'info') { log(`[TurboAbonnes] ${msg}`, level); }
function turboLogThrottled(msg, ms = 20000, level = 'info') { logThrottled(`[TurboAbonnes] ${msg}`, ms, level); }
function targetLog(orderKey, msg, level = 'info') {
  if (String(orderKey || '').startsWith('turbo:')) turboLog(msg, level);
  else foxiLog(msg, level);
}
function setTurboError(msg) {
  STATE.turboLastError = String(msg || '');
}
function clearTurboError() {
  STATE.turboLastError = '';
}

function defaultTurboWallet() {
  return {
    ok: false, fetchedAt: 0, lastTryAt: 0, error: '', loginNeeded: false,
    balanceEur: 0, withdrawalsLocked: false, tasksToGo: null, approvedTasks: null,
    payoutAddressSet: false, payoutAddressText: '', withdrawButtonAvailable: false,
    earnedTodayEur: 0, earnedTotalEur: 0, earnedTodayTasks: 0,
    withdrawnEur: 0, withdrawnCount: 0, withdrawPendingEur: 0, withdrawPendingCount: 0,
    history: [], sheetText: '', sheet: null, notice: '', sentId: null, amount: '', code: '',
  };
}
function defaultTurboSummary() {
  return {
    fetchedAt: 0, lastTryAt: 0, error: '', dailyCount: 0, dailyLimit: 200,
    inReviewEur: 0, openTasks: 0, notice: '', page: 1, totalPages: 1, likesGate: false,
  };
}

function parseEuroNumber(txt) {
  let s = String(txt == null ? '' : txt).replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
function turboBucketOfAction(action) {
  const a = String(action || '').toLowerCase();
  if (/join|follow|subscribe/.test(a)) return 'follow';
  if (/like|upvote|react|favorite/.test(a)) return 'like';
  if (/comment|reply/.test(a)) return 'comment';
  if (/view|watch|play|visit/.test(a)) return 'view';
  return 'other';
}
function turboParseListText(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  let action = '';
  const am = /^\s*(follow|subscribe|like|comment|view|watch|join|save|share|repost)\b/i.exec(text);
  if (am) action = am[1].toLowerCase();
  if (action === 'watch' || action === 'play') action = 'view';
  const nm = /\b(TikTok|YouTube|Facebook|Instagram)\b/i.exec(text);
  const net = nm ? nm[1].toLowerCase() : '';
  const rm = text.match(/([\d\s.,]+)\s*€\s*$/);
  const rewardEur = rm ? parseEuroNumber(rm[1]) : 0;
  const lm = text.match(/([\d][\d\s.,]*?)\s*left\b/i);
  const left = lm ? Math.round(parseEuroNumber(lm[1])) : 0;
  const title = text.replace(/\s*·\s*[\d.,]+\s*left.*$/i, '').trim();
  return { action, net, rewardEur, left, title, bucket: turboBucketOfAction(action) };
}

// Ambil teks komentar wajib dari panel task TurboAbonnes (jika situs memberikannya).
// Aturan TurboAbonnes: posting hanya teks komentar yang diberikan; jika tidak ada teks,
// pemanggil memakai database komentar positif acak (min 5 kata).
function turboExtractCommentText(panel, copyBlocks) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const blocks = (Array.isArray(copyBlocks) ? copyBlocks : []).map(clean).filter(Boolean);
  const usable = blocks.filter(s => s && !/^https?:\/\//i.test(s) && !/^(?:www\.)?(?:tiktok|instagram|facebook|youtube|youtu\.be)\./i.test(s) && !/^@[\w.]+$/.test(s) && commentWordCount(s) >= 2 && !/^(copy|salin|open|send|check|cancel|report)\b/i.test(s));
  if (usable.length) {
    usable.sort((a, b) => commentWordCount(b) - commentWordCount(a));
    return usable[0].slice(0, 400);
  }
  const text = clean(panel);
  if (!text) return '';
  const patterns = [
    /(?:write|post|leave|add|ketik|tulis)\s+(?:a\s+|this\s+|the\s+)?(?:positive\s+)?comment[^:."]{0,80}?[:]\s*["“”']?([^"“”']{8,400})/i,
    /(?:comment(?:\s+text)?|komentar)\s*[:]\s*["“”']?([^"“”']{8,400})/i,
    /(?:comment|komentar)\s*["“]([^"”]{8,400})["”]/i,
    /["“]([^"”]{15,400})["”]/,
  ];
  for (const rx of patterns) {
    const m = rx.exec(text);
    if (!m || !m[1]) continue;
    const cand = clean(m[1]).replace(/\s+(?:Copy|Cancel task|Send for review|Check my follow|Report|Link does not work).*$/i, '').trim();
    if (!cand || commentWordCount(cand) < 3) continue;
    if (/^(follow|like|open|show|send|add a screenshot|check|watch|tap|use a new)/i.test(cand)) continue;
    return cand.slice(0, 400);
  }
  return '';
}

function turboParseActiveFromScan(scan) {
  const act = scan && scan.active;
  if (!act) return null;
  const panel = String(act.panelText || act.textTail || '');
  const titleM = panel.match(/My tasks and reviews\s+(.+?)\s+(?:In progress|REWARD|Reward)/i);
  const title = titleM ? titleM[1].trim() : (panel.replace(/^My tasks and reviews\s+/i, '').split(/\s{2,}|REWARD/i)[0] || '').trim().slice(0, 120);
  const links = Array.isArray(act.links) ? act.links : [];
  const targetUrl = (links.find(l => /(tiktok|facebook|youtube|youtu\.be|instagram)\.com/i.test(l.href || '')) || links[0] || {}).href || '';
  let net = '';
  const host = (() => { try { return new URL(targetUrl).hostname.toLowerCase(); } catch { return ''; } })();
  if (/tiktok/.test(host) || /tiktok/i.test(title) || /tiktok/i.test(panel)) net = 'tiktok';
  else if (/facebook|fb\.com/.test(host) || /facebook/i.test(title) || /facebook/i.test(panel)) net = 'facebook';
  else if (/youtube|youtu\.be/.test(host) || /youtube/i.test(title) || /youtube/i.test(panel)) net = 'youtube';
  else if (/instagram/.test(host) || /instagram/i.test(title) || /instagram/i.test(panel)) net = 'instagram';
  let action = '';
  const titleLow = title.toLowerCase();
  if (/\bsubscribe\b/.test(titleLow)) action = 'subscribe';
  else if (/\bcomment\b/.test(titleLow)) action = 'comment';
  else if (/\blike\b/.test(titleLow)) action = 'like';
  else if (/\bfollow\b/.test(titleLow)) action = 'follow';
  else if (/subscribe/i.test(panel)) action = 'subscribe';
  else if (/comment|write.*comment|leave.*comment/i.test(panel)) action = 'comment';
  else if (/open the video and like|like it\b/i.test(panel)) action = 'like';
  else if (/open the (profile|page) and follow|follow it|follow from/i.test(panel)) action = 'follow';
  else if (/watch|view/i.test(panel)) action = 'view';
  if (!action) action = turboParseListText(title).action || '';
  const bucket = turboBucketOfAction(action);
  const rm = panel.match(/REWARD\s*([\d\s.,]+)\s*€/i) || panel.match(/\+?\s*([\d.,]+)\s*€/i);
  const rewardEur = rm ? parseEuroNumber(rm[1]) : 0;
  const accM = panel.match(/FROM ACCOUNT\s*@?([^\s]+)/i) || panel.match(/follow it from\s*@([^\s.]+)/i);
  const account = accM ? accM[1].replace(/[.,;]+$/, '') : '';
  const autoVerifyHint = /auto(matic(ally)?)?[- ]?(check|verify)|verification|sedang (?:di)?periksa|in review|menunggu (?:verifikasi|review)|we check/i.test(panel);
  const proofMode = act.hasCheck ? 'check' : (act.hasSubmit || act.hasFileInput ? 'submit' : (act.hasProofLinkInput ? 'submit' : ((Number(act.timerEnd) || 0) > 0 && autoVerifyHint ? 'timer' : 'unknown')));
  const copyBlocks = Array.isArray(act.copyBlocks) ? act.copyBlocks.filter(t => t && !/^https?:\/\//i.test(t) && !/^(tiktok|facebook|youtube|instagram)\.com/i.test(t)) : [];
  const commentText = action === 'comment' ? turboExtractCommentText(panel, copyBlocks) : '';
  return {
    id: turboActiveTaskId || 'active',
    title, net, action, bucket, rewardEur, account, targetUrl, proofMode,
    checkMethod: act.checkMethod || (act.hasCheck ? 'checkFollow' : 'submit'),
    commentText, copyBlocks,
    timerEnd: Number(act.timerEnd) || 0,
    panelText: panel.slice(0, 1200),
  };
}

function turboPickCandidate(scan, profile, ts = now()) {
  const rows = (scan && Array.isArray(scan.list)) ? scan.list : [];
  const prof = profile || {};
  const hvOn = !!prof.highValueEnabled;
  const hvMin = Math.max(0, Number(prof.highValueMin) || 0);
  const reasons = { parsed: 0, netOff: 0, typeOff: 0, quota: 0, pacing: 0, netPace: 0, cooldown: 0, breaker: 0, gate: 0, minReward: 0, trap: 0, fail: 0, retryWait: 0 };
  const eligible = [];
  let hvCount = 0, hvTotal = 0;
  for (const row of rows) {
    const info = turboParseListText(row.text);
    if (!info.net || !info.action) { reasons.parsed++; continue; }
    if (!['tiktok', 'youtube', 'facebook', 'instagram'].includes(info.net)) { reasons.netOff++; continue; }
    if (hvOn && info.rewardEur >= hvMin && profileNetworkEnabled(prof, info.net)) {
      hvCount++;
      hvTotal += info.rewardEur;
    }
    if (!profileNetworkEnabled(prof, info.net)) { reasons.netOff++; continue; }
    if (!profileBucketEnabled(prof, info.bucket)) { reasons.typeOff++; continue; }
    const key = platformKeyForTask(info.net);
    if (!profileSlotAllowed(prof, key, info.bucket)) { reasons.quota++; continue; }
    if (!isPacingReady(key, info.bucket)) { reasons.pacing++; continue; }
    if (netPacingUntilFor(info.net) > ts) { reasons.netPace++; continue; }
    const cdKey = `${info.net}:${info.action}`;
    if ((turboActionCooldowns[cdKey] || 0) > ts) { reasons.cooldown++; continue; }
    if (isActionBreakerPaused(info.net, info.action, ts)) { reasons.breaker++; continue; }
    if (info.net === 'tiktok' && info.action === 'like' && turboLikesGateClosed) { reasons.gate++; continue; }
    if (profile.minRewardEnabled && info.rewardEur < Number(profile.minRewardValue || 0)) { reasons.minReward++; continue; }
    if (isTrapSkipped('turbo:' + row.id)) { reasons.trap++; continue; }
    const fail = turboFailedIds[row.id];
    if (fail && now() - fail.at < 10 * 60 * 1000) { reasons.fail++; continue; }
    // Antrean retry otomatis: task gagal boleh diambil lagi setelah jeda (maks RETRY_MAX_ATTEMPTS).
    const rs = turboRetryState[String(row.id)];
    let retryDue = false;
    if (rs) {
      const due = (Number(rs.nextAt) || 0) <= ts;
      if (!due) {
        if ((Number(rs.attempts) || 0) >= RETRY_MAX_ATTEMPTS) reasons.fail++;
        else reasons.retryWait++;
        continue;
      }
      if ((Number(rs.attempts) || 0) >= RETRY_MAX_ATTEMPTS) {
        // Jeda panjang (12 jam) selesai → mulai episode retry baru.
        delete turboRetryState[String(row.id)];
        put({ turboRetryState }).catch(() => {});
      }
      retryDue = true;
    }
    eligible.push({ id: row.id, text: row.text, ...info, retryDue, highValue: hvOn && info.rewardEur >= hvMin });
  }
  if (!STATE.highValue) STATE.highValue = { prs: null, foxi: null, turbo: null };
  STATE.highValue.turbo = hvOn
    ? { at: ts, threshold: hvMin, count: hvCount, total: Number(hvTotal.toFixed(4)), currency: 'EUR' }
    : null;
  if (!eligible.length) {
    const parts = Object.entries(reasons).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
    return { status: 'none', summary: parts.join(', ') || 'daftar kosong', reasons };
  }
  // Prioritas: nilai besar (opsional; sesama nilai besar diurut nominal terbesar) → retry → reward tertinggi → sisa slot terbanyak.
  eligible.sort((a, b) => {
    const ha = a.highValue ? 0 : 1;
    const hb = b.highValue ? 0 : 1;
    if (ha !== hb) return ha - hb;
    const ra = a.retryDue ? 0 : 1, rb = b.retryDue ? 0 : 1;
    if (a.highValue) return (b.rewardEur - a.rewardEur) || (ra - rb) || (b.left - a.left);
    return (ra - rb) || (b.rewardEur - a.rewardEur) || (b.left - a.left);
  });
  return { status: 'selected', task: eligible[0], highValue: !!eligible[0].highValue };
}

// Fungsi injeksi MAIN world untuk semua operasi Livewire TurboAbonnes (self-contained).
async function turboInPageOp(args = {}) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const parseEuro = (txt) => {
    let s = String(txt || '').replace(/[^\d.,-]/g, '');
    if (!s) return 0;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
  };
  const getComp = (name) => document.querySelector('[wire\\:name="' + name + '"]');
  const getSnap = (el) => { try { return JSON.parse(el.getAttribute('wire:snapshot')).data || {}; } catch { return {}; } };
  const getWire = (el) => {
    if (!el) return null;
    try { const snap = JSON.parse(el.getAttribute('wire:snapshot')); return window.Livewire.find(snap.memo.id); } catch { return null; }
  };

  const parseHistoryRows = () => {
    const card = getComp('wallet-history-card');
    if (!card) return [];
    const rows = [];
    const rowEls = [...card.querySelectorAll('div')].filter((d) => {
      const cls = String(d.className || '');
      return /border-t/.test(cls) && /items-center/.test(cls) && d.querySelector('p') && /€/.test(d.innerText || '');
    });
    for (const row of rowEls) {
      const directSpans = [...row.children].filter((c) => c.tagName === 'SPAN' || (c.querySelector && c.querySelector('span')));
      const badge = row.querySelector('span.flex.flex-col');
      const bSpans = badge ? [...badge.querySelectorAll('span')].map((x) => (x.textContent || '').trim()) : [];
      const ps = [...row.querySelectorAll('p')].map((x) => (x.textContent || '').replace(/\s+/g, ' ').trim());
      let amountText = '';
      for (const s of row.querySelectorAll('span')) {
        const t = (s.textContent || '').replace(/\s+/g, ' ').trim();
        if (/€/.test(t) && /\d/.test(t) && t.length < 30) amountText = t;
      }
      const amountEur = Math.abs(parseEuro(amountText));
      rows.push({
        day: bSpans[0] || '', month: bSpans[1] || '',
        title: ps[0] || '', subtitle: ps.slice(1).join(' · ') || '',
        amountText, amountEur,
        positive: /\+/.test(amountText) || !/-/.test(amountText),
        raw: (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      });
    }
    return rows;
  };

  const walletScan = () => {
    const root = getComp('wallet-desk');
    if (!root) return { ok: false, login: /\/login/i.test(location.pathname), url: location.href, error: 'wallet-desk tidak ditemukan' };
    const snap = getSnap(root);
    const sec = root.querySelector('[data-tour="wallet-balance"]');
    const secText = ((sec && sec.innerText) || '').replace(/\s+/g, ' ');
    const balP = sec ? [...sec.querySelectorAll('p')].find((p) => /€/.test(p.textContent || '') && !/withdrawals open|first payout/i.test(p.textContent || '')) : null;
    const balanceEur = parseEuro(balP ? balP.textContent : (secText.match(/([\d\s.,]+)\s*€/) || [])[1]);
    let tasksToGo = null, approvedTasks = null, withdrawalsLocked = false;
    const lockM = secText.match(/Withdrawals open after (\d+) approved tasks\.?\s*(\d+)\s*to go/i);
    if (lockM) { approvedTasks = Math.max(0, Number(lockM[1]) - Number(lockM[2])); tasksToGo = Number(lockM[2]); withdrawalsLocked = tasksToGo > 0; }
    const addrBtn = root.querySelector('[wire\\:click="openSheet(\'address\')"]');
    const addrText = addrBtn ? (addrBtn.innerText || '').replace(/\s+/g, ' ').trim() : '';
    const payoutAddressSet = !!addrBtn && !/not added yet/i.test(addrText);
    const clickables = [...root.querySelectorAll('[wire\\:click]')].map((e) => ({ click: e.getAttribute('wire:click'), text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100), tag: e.tagName }));
    const inputs = [...root.querySelectorAll('input, select, textarea')].map((i) => ({ tag: i.tagName, type: i.getAttribute('type'), model: i.getAttribute('wire:model') || i.getAttribute('wire:model.live'), placeholder: i.getAttribute('placeholder'), value: i.value || '' }));
    const withdrawBtn = clickables.find((c) => /openSheet\(['"]withdraw['"]\)/.test(c.click || '')) || [...root.querySelectorAll('button, a')].find((b) => /^withdraw$/i.test((b.textContent || '').trim()));
    const wh = getComp('wallet-history-card');
    const whText = wh ? (wh.innerText || '').replace(/\s+/g, ' ').trim() : '';
    const historyLines = wh ? (wh.innerText || '').split(/\n+/).map((s) => s.trim()).filter((s) => s && !/^(History|Nothing found|7 days|30 days|All time|All|Earnings|Payouts|Other|\d+ days)$/i.test(s)) : [];
    const wdSec = root.querySelector('[data-tour="withdrawals"]');
    const wdLines = wdSec ? (wdSec.innerText || '').split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
    const wdText = wdLines.join(' ').replace(/\s+/g, ' ').trim();
    const rootText = (root.innerText || '').replace(/\s+/g, ' ').trim();
    return {
      ok: true, url: location.href, snap, balanceEur, secText,
      withdrawalsLocked, tasksToGo, approvedTasks, payoutAddressSet, payoutAddressText: addrText,
      withdrawButtonAvailable: !!withdrawBtn,
      sheet: snap.sheet || null, error: snap.error || null, notice: snap.notice || null, sentId: snap.sentId || null,
      amount: snap.amount || '', code: snap.code || '',
      clickables, inputs, rootTextTail: rootText.slice(-1500),
      historyText: whText, historyLines: historyLines.slice(0, 20),
      historyRows: parseHistoryRows(),
      withdrawalsSectionText: wdText.slice(0, 1200),
      withdrawalsSectionLines: wdLines.slice(0, 40),
      noWithdrawals: /no withdrawals yet|belum ada penarikan/i.test(wdText),
    };
  };

  // Scan lengkap dompet: saldo + ringkasan semua tab riwayat (Earnings all-time, Payouts all-time)
  // supaya total pendapatan & total ditarik sama dengan dashboard Wallet TurboAbonnes.
  const walletScanFull = async () => {
    const base = walletScan();
    if (!base.ok) return base;
    const wh = getComp('wallet-history-card');
    const wire = getWire(wh);
    let earnRows = [], payRows = [], allRows = [], filterError = '';
    if (wire) {
      try {
        await wire.call('setDays', 0);
        await sleep(420);
        await wire.call('setTab', 'earn');
        await sleep(650);
        earnRows = parseHistoryRows();
        await wire.call('setTab', 'pay');
        await sleep(650);
        payRows = parseHistoryRows();
        await wire.call('setTab', 'all');
        await sleep(650);
        allRows = parseHistoryRows();
        await wire.call('setDays', 30);
        await sleep(280);
      } catch (e) {
        filterError = String((e && e.message) || e);
      }
    }
    if (!earnRows.length && !payRows.length && !allRows.length) allRows = parseHistoryRows();
    return { ...base, earnRows, payRows, allRows, filterError };
  };

  const scanDesk = () => {
    const root = getComp('task-desk');
    if (!root) return { ok: false, login: /\/login/i.test(location.pathname), url: location.href, error: 'task-desk tidak ditemukan' };
    const snap = getSnap(root);
    const text = (root.innerText || '').replace(/\s+/g, ' ').trim();
    const $all = (sel) => [...root.querySelectorAll(sel)];
    const clickables = $all('[wire\\:click]').map((e) => ({ click: e.getAttribute('wire:click') || '', text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140), tag: e.tagName }));
    const inputs = $all('input, textarea').map((i) => ({ tag: i.tagName, type: i.getAttribute('type'), model: i.getAttribute('wire:model') || i.getAttribute('wire:model.live'), placeholder: i.getAttribute('placeholder'), accept: i.getAttribute('accept') }));
    const links = $all('a[target="_blank"]').map((a) => ({ text: (a.textContent || '').trim().slice(0, 80), href: a.getAttribute('href') || '' })).filter((l) => l.href && !/app\.turboabonnes\.com/i.test(l.href));
    const list = [];
    for (const c of clickables) {
      const m = /^select\((\d+)\)$/.exec(c.click);
      if (m) list.push({ id: Number(m[1]), text: c.text });
    }
    const ofM = text.match(/(\d+)\s*[–-]\s*(\d+)\s+of\s+(\d+)/);
    const page = Number(snap.page) || 1;
    const goBtns = clickables.filter((c) => /^goToPage\(/.test(c.click)).map((c) => Number((c.click.match(/goToPage\((\d+)\)/) || [])[1]));
    const nextPage = goBtns.find((p) => p > page) || null;
    const dayM = text.match(/(\d+)\s*\/\s*(\d+)\s*today/i);
    const revM = text.match(/([\d.,]+)\s*€\s*in review/i);
    const openM = text.match(/(\d+)\s*open\b/i);
    const gateLikes = !!snap.likesInvite || /Make your liked videos public/i.test(text);
    const noticeM = text.match(/@[^:]{1,40}:\s*we are checking[^.]*\.[^.]*\.[^.]*\./i);
    const clickName = (c) => String((c && c.click) || '').replace(/\(.*$/, '').trim();
    const activeButtons = clickables.filter((c) => {
      const n = clickName(c);
      return /^(check|verify|confirm|validate)/i.test(n) || /^submit$/i.test(n) || /^(cancel|report)$/i.test(n);
    });
    const checkBtn = activeButtons.find((c) => /^(check|verify|confirm|validate)/i.test(clickName(c)));
    const hasCheck = !!checkBtn;
    const hasSubmit = activeButtons.some((c) => /^submit$/i.test(clickName(c)));
    const checkMethod = checkBtn ? clickName(checkBtn) : '';
    const isActive = hasCheck || hasSubmit || /In progress\s*·/.test(text);
    let active = null;
    if (isActive) {
      const startIdx = text.lastIndexOf('My tasks and reviews');
      const panelText = (startIdx >= 0 ? text.slice(startIdx) : text).slice(0, 1700);
      const timerEl = root.querySelector('[x-data*="end:"]');
      let timerEnd = 0;
      if (timerEl) { const tm = /end:\s*(\d+)/.exec(timerEl.getAttribute('x-data') || ''); if (tm) timerEnd = Number(tm[1]) * 1000; }
      const copyBlocks = $all('[x-data]').map((e) => {
        const xt = e.getAttribute('x-data') || '';
        if (!/c\s*:/.test(xt)) return '';
        return (e.textContent || '').replace(/\bCopy\b/g, '').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);
      active = {
        panelText, links, buttons: activeButtons, clickables,
        inputs: inputs.filter((i) => i.type === 'file' || /proof/i.test(i.model || '')),
        hasFileInput: inputs.some((i) => i.type === 'file'),
        hasProofLinkInput: inputs.some((i) => /proof/i.test(i.model || '')),
        hasCheck, hasSubmit, checkMethod, timerEnd, copyBlocks, textTail: text.slice(-1500),
      };
    }
    const pageSize = ofM ? Math.max(1, Number(ofM[2]) - Number(ofM[1]) + 1) : 10;
    return {
      ok: true, url: location.href, snap,
      summary: { dailyCount: dayM ? Number(dayM[1]) : null, dailyLimit: dayM ? Number(dayM[2]) : null, inReviewEur: revM ? parseEuro(revM[1]) : null, openTasks: openM ? Number(openM[1]) : null },
      gateLikes, notice: noticeM ? noticeM[0] : '',
      page, totalPages: ofM ? Math.max(1, Math.ceil(Number(ofM[3]) / pageSize)) : page, nextPage,
      list, active, clickables, textTail: text.slice(-900),
      selectedId: snap.selectedId || null, sent: snap.sent || null, error: snap.error || null, likesInvite: !!snap.likesInvite,
    };
  };

  const historyScan = () => {
    const isLogin = /\/login/i.test(location.pathname) || !!document.querySelector('input[type="password"]');
    if (isLogin) return { ok: false, login: true, url: location.href, items: [] };
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const forms = [...document.querySelectorAll('form[action*="/history/"][action$="/screenshot"]')];
    const seen = new Set();
    const items = [];
    for (const form of forms) {
      const action = form.getAttribute('action') || '';
      const idm = /\/history\/(\d+)\/screenshot/.exec(action);
      if (!idm) continue;
      const id = idm[1];
      if (seen.has(id)) continue;
      seen.add(id);
      const box = form.closest('[x-data]') || form.closest('.bb-card') || form.parentElement;
      const btn = box ? (box.querySelector('button') || null) : null;
      const rawLines = ((btn ? btn.innerText : (box ? box.innerText : '')) || '').split(/\n+/).map(clean).filter(Boolean);
      const title = rawLines[0] || '';
      const subLine = rawLines.find((l, i) => i > 0 && /@[\w.]+/.test(l)) || '';
      const handleM = /@([\w.]+)/.exec(subLine) || /@([\w.]+)/.exec((box && box.innerText) || '');
      const boxText = box ? (box.innerText || '') : '';
      // Ambil baris reward murni angka (hindari jam "21:31" ikut terbaca).
      const boxLines = String(boxText).split(/\n+/).map(clean).filter(Boolean);
      const rewardLine = boxLines.find((l) => /^[\d][\d\s.,]*\s*€$/.test(l)) || '';
      const rewardM = rewardLine ? rewardLine.match(/([\d\s.,]+)\s*€/) : null;
      const netEl = box ? box.querySelector('[title]') : null;
      let net = String((netEl && netEl.getAttribute('title')) || '').toLowerCase();
      if (/tiktok/.test(net)) net = 'tiktok';
      else if (/facebook/.test(net)) net = 'facebook';
      else if (/youtube/.test(net)) net = 'youtube';
      else if (/instagram/.test(net)) net = 'instagram';
      if (!['tiktok', 'facebook', 'youtube', 'instagram'].includes(net)) {
        if (/tiktok/i.test(title)) net = 'tiktok';
        else if (/facebook/i.test(title)) net = 'facebook';
        else if (/youtube/i.test(title)) net = 'youtube';
        else if (/instagram/i.test(title)) net = 'instagram';
        else net = '';
      }
      const targetLink = box ? [...box.querySelectorAll('a[href^="http"]')].map((a) => a.getAttribute('href') || '').find((h) => /(tiktok|instagram|facebook|youtube|youtu\.be)\.com/i.test(h) && !/app\.turboabonnes\.com/i.test(h)) : '';
      const errEl = box ? [...box.querySelectorAll('p')].find((p) => /could not|rejected|confirm|not found|unable|we could/i.test(p.textContent || '')) : null;
      const instrEl = [...form.querySelectorAll('p')].find((p) => /show |screenshot|comment|following|liked|profile/i.test(p.textContent || ''));
      const tokenEl = form.querySelector('input[name="_token"]');
      items.push({
        id, action, token: tokenEl ? tokenEl.value : '',
        net, title, handle: handleM ? handleM[1] : '',
        rewardEur: rewardM ? parseEuro(rewardM[1]) : 0,
        error: clean(errEl ? errEl.innerText : ''), instruction: clean(instrEl ? instrEl.innerText : ''),
        targetUrl: targetLink || '',
      });
    }
    const bodyTxt = clean(document.body.innerText || '');
    const rejM = bodyTxt.match(/(\d+)\s*rejected/i);
    const revM = bodyTxt.match(/(\d+)\s*in review/i);
    return { ok: true, url: location.href, login: false, items, rejectedCount: rejM ? Number(rejM[1]) : items.length, inReviewCount: revM ? Number(revM[1]) : 0 };
  };

  if (args.op === 'scan' || !args.op) return scanDesk();
  if (args.op === 'walletScan') return await walletScanFull();
  if (args.op === 'historyScan') return historyScan();
  if (args.op === 'historySubmit') {
    try {
      const action = String(args.action || '');
      if (!/\/history\/\d+\/screenshot/.test(action)) return { ok: false, error: 'action URL tidak valid' };
      const blob = await (await fetch(args.screenshotDataUrl)).blob();
      const file = new File([blob], args.filename || 'screenshot.jpg', { type: blob.type || 'image/jpeg' });
      const fd = new FormData();
      if (args.token) fd.append('_token', String(args.token));
      fd.append('screenshot', file);
      const res = await fetch(action, { method: 'POST', credentials: 'same-origin', body: fd, redirect: 'follow', headers: { Accept: 'text/html,application/xhtml+xml' } });
      const html = await res.text().catch(() => '');
      const bodyNorm = String(html || '').replace(/\s+/g, ' ');
      const idm = /\/history\/(\d+)\/screenshot/.exec(action);
      const reqId = idm ? idm[1] : '';
      // Setelah redirect, halaman rejected terbaru tidak lagi memuat form action untuk id ini bila diterima.
      const stillListed = !!(reqId && String(html || '').includes(`/history/${reqId}/screenshot`));
      const errM = stillListed ? bodyNorm.match(/(?:The [^.]{0,80}(?:required|invalid|must be)[^.]{0,120}\.|(?:screenshot|file|image|upload)[^.]{0,60}(?:required|invalid|must be|too large|failed)[^.]{0,80}\.)/i) : null;
      const bodyOk = /(sent|received|review|thanks|success|berhasil|terkirim)/i.test(bodyNorm);
      const httpOk = !!(res.ok || res.redirected) && res.status < 400;
      const ok = httpOk && !stillListed;
      return {
        ok, status: res.status, url: res.url || '', bodyOk, stillListed,
        error: ok ? '' : (stillListed ? String((errM && errM[0]) || 'server masih menampilkan form screenshot rejected').trim().slice(0, 160) : ('HTTP ' + res.status)),
      };
    } catch (e) { return { ok: false, error: String((e && (e.message || e)) || e) }; }
  }
  const root = getComp('task-desk') || getComp('wallet-desk');
  const wire = getWire(root);
  if (!wire) return { ok: false, error: 'Livewire component tidak ditemukan' };

  if (args.op === 'dismissLikes') { try { await wire.call('likesLater'); } catch {} await sleep(450); return scanDesk(); }
  if (args.op === 'goPage') { try { await wire.call('goToPage', args.page); } catch (e) { return { ok: false, error: String(e) }; } await sleep(450); return scanDesk(); }
  if (args.op === 'start') { try { await wire.call('start', args.id); } catch (e) { return { ok: false, error: String(e) }; } await sleep(500); return scanDesk(); }
  if (args.op === 'check') { try { await wire.call(String(args.method || 'checkFollow')); } catch (e) { return { ok: false, error: String(e) }; } await sleep(550); return scanDesk(); }
  if (args.op === 'cancel') { try { await wire.call('cancel'); } catch (e) { return { ok: false, error: String(e) }; } await sleep(450); return scanDesk(); }
  if (args.op === 'report') { try { await wire.call('report'); } catch (e) { return { ok: false, error: String(e) }; } await sleep(450); return scanDesk(); }
  if (args.op === 'uploadProof') {
    try {
      const blob = await (await fetch(args.screenshotDataUrl)).blob();
      const file = new File([blob], args.filename || 'screenshot.jpg', { type: blob.type || 'image/jpeg' });
      await new Promise((resolve, reject) => {
        let done = false;
        const t = setTimeout(() => { if (!done) { done = true; reject(new Error('upload timeout')); } }, 20000);
        wire.upload('screenshot', file, () => { if (!done) { done = true; clearTimeout(t); resolve(); } }, (err) => { if (!done) { done = true; clearTimeout(t); reject(new Error(String((err && (err.message || err)) || 'upload gagal'))); } }, () => {});
      });
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && (e.message || e)) || e) }; }
  }
  if (args.op === 'submit') {
    try {
      if (args.screenshotDataUrl) {
        const blob = await (await fetch(args.screenshotDataUrl)).blob();
        const file = new File([blob], args.filename || 'screenshot.jpg', { type: blob.type || 'image/jpeg' });
        await new Promise((resolve, reject) => {
          let done = false;
          const t = setTimeout(() => { if (!done) { done = true; reject(new Error('upload timeout')); } }, 20000);
          wire.upload('screenshot', file, () => { if (!done) { done = true; clearTimeout(t); resolve(); } }, (err) => { if (!done) { done = true; clearTimeout(t); reject(new Error(String((err && (err.message || err)) || 'upload gagal'))); } }, () => {});
        });
        await sleep(400);
      }
      if (args.proofLink != null && args.proofLink !== '') {
        try { await wire.set('proofLink', String(args.proofLink)); } catch {}
        await sleep(350);
      }
      await wire.call('submit');
    } catch (e) { return { ok: false, error: String((e && (e.message || e)) || e) }; }
    await sleep(650);
    return scanDesk();
  }
  if (args.op === 'walletOpenWithdraw') {
    const w = getWire(getComp('wallet-desk'));
    if (!w) return { ok: false, error: 'wallet-desk tidak ditemukan' };
    try { await w.call('openSheet', 'withdraw'); } catch (e) { return { ok: false, error: String(e) }; }
    await sleep(500);
    return walletScan();
  }
  if (args.op === 'walletWithdrawStep') {
    const wroot = getComp('wallet-desk');
    const w = getWire(wroot);
    if (!w) return { ok: false, error: 'wallet-desk tidak ditemukan' };
    const setInput = (el, val) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, String(val)); else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const clickPrimary = () => {
      const btns = [...wroot.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent !== null);
      const btn = btns.find((b) => /^(withdraw|confirm|continue|request|send|send request|submit|verify|confirm request)/i.test((b.textContent || '').replace(/\s+/g, ' ').trim()))
        || btns.find((b) => /withdraw|confirm|continue|request|verify/i.test((b.textContent || '').replace(/\s+/g, ' ').trim()));
      if (btn) { btn.click(); return (btn.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60); }
      return null;
    };
    try {
      if (getSnap(wroot).sheet !== 'withdraw') { await w.call('openSheet', 'withdraw'); await sleep(550); }
      const amtInput = wroot.querySelector('input[wire\\:model*="amount"]') || [...wroot.querySelectorAll('input')].find((i) => /amount/i.test((i.getAttribute('wire:model') || i.getAttribute('wire:model.live') || '')));
      if (args.amount != null && !args.codeOnly) {
        if (amtInput) { setInput(amtInput, args.amount); await sleep(850); }
        else { try { await w.set('amount', String(args.amount)); await sleep(500); } catch {} }
        const clicked = clickPrimary();
        await sleep(1200);
        if (!clicked) return { ok: false, error: 'tombol withdraw tidak ditemukan', scan: walletScan() };
      }
      const codeInput = wroot.querySelector('input[wire\\:model*="code"]') || [...wroot.querySelectorAll('input')].find((i) => /code/i.test((i.getAttribute('wire:model') || i.getAttribute('wire:model.live') || '')));
      if (args.code) {
        if (codeInput) { setInput(codeInput, args.code); await sleep(750); }
        else { try { await w.set('code', String(args.code)); await sleep(500); } catch {} }
        clickPrimary();
        await sleep(1200);
      }
    } catch (e) { return { ok: false, error: String((e && (e.message || e)) || e) }; }
    return { ok: true, scan: walletScan() };
  }
  return { ok: false, error: 'op tidak dikenal: ' + args.op };
}

async function runInTabMain(tabId, func, args = []) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
    return results && results[0] ? results[0].result : null;
  } catch (e) {
    turboLogThrottled(`Gagal menjalankan skrip halaman: ${e.message}`, 15000, 'warn');
    return null;
  }
}
async function turboRunOp(tabId, op, extra = {}) {
  if (!tabId) return null;
  return await runInTabMain(tabId, turboInPageOp, [{ op, ...extra }]);
}

async function turboSubmitProofWithUpload(tabId, extra, jobId) {
  const up = await turboRunOp(tabId, 'uploadProof', {
    screenshotDataUrl: extra.screenshotDataUrl,
    filename: extra.filename,
  });
  if (!up || !up.ok) return { ok: false, error: (up && up.error) || 'upload screenshot gagal' };
  if (!(await waitProofUploadSettled(jobId, 'TurboAbonnes')) || !alive(jobId)) return null;
  return await turboRunOp(tabId, 'submit', { proofLink: extra.proofLink });
}

async function turboEnsureTasksTab() {
  if (turboTabId != null) {
    try {
      const tab = await chrome.tabs.get(turboTabId);
      if (tab && /^https:\/\/app\.turboabonnes\.com\//i.test(tab.url || '') && !tab.discarded) {
        if (!/\/tasks(\?|#|$)/i.test(tab.url || '')) {
          await chrome.tabs.update(turboTabId, { url: TURBO_TASKS_URL });
          await waitForTabLoad(turboTabId, 25000);
          await sleep(1500);
        }
        return turboTabId;
      }
    } catch {}
    turboTabId = null; turboTabOwned = false;
  }
  try {
    const tabs = await chrome.tabs.query({ url: 'https://app.turboabonnes.com/tasks*' });
    const found = (tabs || []).find(t => t && t.id != null && !t.discarded);
    if (found) { turboTabId = found.id; turboTabOwned = false; await sleep(300); return turboTabId; }
  } catch {}
  try {
    const tab = await chrome.tabs.create({ url: TURBO_TASKS_URL, active: false });
    turboTabId = tab.id; turboTabOwned = true;
    await waitForTabLoad(turboTabId, 25000);
    await sleep(1800);
    return turboTabId;
  } catch (e) {
    turboLog(`Gagal membuka tab TurboAbonnes: ${e.message}`, 'error');
    return null;
  }
}

async function turboEnsureWalletTab() {
  // Selalu muat ulang halaman Wallet sebelum scan agar saldo & riwayat sama dengan dashboard
  // (tab yang sudah lama terbuka bisa menampilkan DOM basi).
  const reloadWalletTab = async (tabId) => {
    try {
      await chrome.tabs.update(tabId, { url: TURBO_WALLET_URL });
      await waitForTabLoad(tabId, 25000);
      await sleep(1400);
    } catch {}
    return tabId;
  };
  if (turboWalletTabId != null) {
    try {
      const tab = await chrome.tabs.get(turboWalletTabId);
      if (tab && /^https:\/\/app\.turboabonnes\.com\/wallet/i.test(tab.url || '') && !tab.discarded) return await reloadWalletTab(turboWalletTabId);
    } catch {}
    turboWalletTabId = null; turboWalletTabOwned = false;
  }
  try {
    const tabs = await chrome.tabs.query({ url: 'https://app.turboabonnes.com/wallet*' });
    const found = (tabs || []).find(t => t && t.id != null && !t.discarded);
    if (found) { turboWalletTabId = found.id; turboWalletTabOwned = false; return await reloadWalletTab(turboWalletTabId); }
  } catch {}
  try {
    const tab = await chrome.tabs.create({ url: TURBO_WALLET_URL, active: false });
    turboWalletTabId = tab.id; turboWalletTabOwned = true;
    await waitForTabLoad(turboWalletTabId, 25000);
    await sleep(1600);
    return turboWalletTabId;
  } catch (e) {
    turboLog(`Gagal membuka tab Wallet TurboAbonnes: ${e.message}`, 'error');
    return null;
  }
}

// ── Halaman My tasks (/history): task ditolak yang bisa dikirim ulang screenshot ──
const TURBO_HISTORY_URL = 'https://app.turboabonnes.com/history?period=week&show=rejected';
async function turboEnsureHistoryTab() {
  if (turboHistoryTabId != null) {
    try {
      const tab = await chrome.tabs.get(turboHistoryTabId);
      if (tab && /^https:\/\/app\.turboabonnes\.com\/history/i.test(tab.url || '') && !tab.discarded) {
        await chrome.tabs.update(turboHistoryTabId, { url: TURBO_HISTORY_URL });
        await waitForTabLoad(turboHistoryTabId, 25000);
        await sleep(1200);
        return turboHistoryTabId;
      }
    } catch {}
    turboHistoryTabId = null; turboHistoryTabOwned = false;
  }
  try {
    const tabs = await chrome.tabs.query({ url: 'https://app.turboabonnes.com/history*' });
    const found = (tabs || []).find(t => t && t.id != null && !t.discarded);
    if (found) {
      turboHistoryTabId = found.id; turboHistoryTabOwned = false;
      await chrome.tabs.update(turboHistoryTabId, { url: TURBO_HISTORY_URL });
      await waitForTabLoad(turboHistoryTabId, 25000);
      await sleep(1200);
      return turboHistoryTabId;
    }
  } catch {}
  try {
    const tab = await chrome.tabs.create({ url: TURBO_HISTORY_URL, active: false });
    turboHistoryTabId = tab.id; turboHistoryTabOwned = true;
    await waitForTabLoad(turboHistoryTabId, 25000);
    await sleep(1400);
    return turboHistoryTabId;
  } catch (e) {
    turboLog(`Gagal membuka halaman My tasks TurboAbonnes: ${e.message}`, 'warn');
    return null;
  }
}

function turboActionFromHistoryTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/\bcomment\b/.test(t)) return 'comment';
  if (/\blike\b/.test(t)) return 'like';
  if (/\bsubscribe\b/.test(t)) return 'subscribe';
  if (/\bfollow\b/.test(t)) return 'follow';
  return 'follow';
}

function turboHistoryTargetUrl(item) {
  if (!item) return '';
  if (item.targetUrl) return item.targetUrl;
  const h = String(item.handle || '').replace(/^@/, '').trim();
  if (!h) return '';
  if (item.net === 'tiktok') return `https://www.tiktok.com/@${h}`;
  if (item.net === 'instagram') return `https://www.instagram.com/${h}/`;
  if (item.net === 'facebook') return `https://www.facebook.com/${h}`;
  if (item.net === 'youtube') return `https://www.youtube.com/@${h}`;
  return '';
}

// Cek berkala halaman My tasks TurboAbonnes: task ditolak ("To confirm") dikirim ulang
// screenshot-nya (sesuai FAQ: task ditolak bisa dicoba lagi / kirim screenshot).
async function turboHandleHistoryPending(id) {
  if (!alive(id)) return { didWork: false };
  if (now() - turboLastHistoryAt < 60000) return { didWork: false };
  turboLastHistoryAt = now();
  const histTabId = await turboEnsureHistoryTab();
  if (!histTabId) return { didWork: false };
  const scan = await turboRunOp(histTabId, 'historyScan');
  if (!alive(id)) return { didWork: false };
  if (!scan || !scan.ok || !Array.isArray(scan.items) || !scan.items.length) {
    // Tidak ada task ditolak → cek lagi ±3 menit lagi (hemat tab & navigasi).
    turboLastHistoryAt = now() + 120000;
    return { didWork: false };
  }
  for (const item of scan.items) {
    if (!alive(id)) return { didWork: false };
    const tried = turboHistoryTried[item.id];
    if (tried && now() - tried < 15 * 60 * 1000) continue;
    const net = item.net || 'tiktok';
    const action = turboActionFromHistoryTitle(item.title);
    const targetUrl = turboHistoryTargetUrl(item);
    if (!targetUrl) { turboHistoryTried[item.id] = now(); continue; }
    const orderKey = `turbo:history:${item.id}`;
    STATE.currentTask = {
      id: orderKey, platform: net, action, label: `${item.title || 'Task'} (#${item.id} · screenshot ulang)`,
      reward: Number(item.rewardEur) || 0, bucket: turboBucketOfAction(action), stage: 'acting', startedAt: now(), aborted: false,
    };
    STATE.currentTaskMode = 'turbo';
    STATE.phase = 'turbo_act';
    broadcastState();
    turboLog(`Mengirim ulang bukti task TurboAbonnes yang ditolak (#${item.id} · ${item.title || action}${item.handle ? ' @' + item.handle : ''}) — buka target, screenshot, kirim.`);
    let screenshotUrl = '';
    try {
      const comment = action === 'comment' ? pickPositiveComment({ minWords: 5 }) : '';
      const res = await foxiRunDomAction(targetUrl, net, action, comment, orderKey, id);
      if (!alive(id)) break;
      turboLog(`Aksi ulang ${platformName(net)} ${action}: ${res.status}${res.detail ? ' · ' + res.detail : ''}`, (res.status === 'ok' || res.status === 'already' || res.status === 'unconfirmed') ? 'info' : 'warn');
      if (res.status === 'ok' || res.status === 'already') {
        recordActionSuccess(net, action);
      } else if (!['needs_login', 'rate_limited', 'needs_manual', 'aborted', 'unconfirmed'].includes(res.status)) {
        recordActionFailure(net, action, res.status, res.detail || '');
        recordTargetTrap(net, action, targetUrl, `aksi gagal: ${res.status}`);
      }
      if (res.status === 'needs_login') { turboHistoryTried[item.id] = now(); return { didWork: true }; }
      if (!['ok', 'already', 'unconfirmed'].includes(res.status) || (res.status === 'unconfirmed' && action === 'comment')) { turboHistoryTried[item.id] = now(); continue; }
      await sleepAlive(randDelay(1600, 3000), id, 'Jeda sebelum screenshot ulang TurboAbonnes');
      if (!alive(id)) break;
      const targetTab = STATE.targetTabId;
      for (let cap = 0; cap < 2 && !screenshotUrl && targetTab; cap++) {
        screenshotUrl = await captureTargetTab(targetTab);
        if (!screenshotUrl) await sleep(randDelay(1800, 2600));
      }
      await closeTargetTab();
      if (!screenshotUrl) { turboHistoryTried[item.id] = now(); continue; }
      if (!(await waitProofUploadSettled(id, 'TurboAbonnes')) || !alive(id)) break;
      const sub = await turboRunOp(histTabId, 'historySubmit', {
        action: item.action, token: item.token, screenshotDataUrl: screenshotUrl, filename: `turbo_history_${item.id}_${Date.now()}.jpg`,
      });
      if (!alive(id)) break;
      if (!sub || !sub.ok) {
        turboHistoryTried[item.id] = now();
        turboLog(`Kirim screenshot ulang #${item.id} gagal${sub && sub.error ? ': ' + sub.error : ''}.`, 'warn');
        continue;
      }
      // POST fetch tidak memperbarui DOM halaman — muat ulang halaman My tasks dulu sebelum verifikasi.
      await sleep(1200);
      let rescan = null;
      const histReloadId = await turboEnsureHistoryTab();
      if (histReloadId) {
        await sleep(700);
        rescan = await turboRunOp(histReloadId, 'historyScan');
      }
      if (!alive(id)) break;
      const verified = !!(rescan && rescan.ok && Array.isArray(rescan.items));
      const stillThere = verified && rescan.items.some(x => String(x.id) === String(item.id));
      if (stillThere) {
        turboHistoryTried[item.id] = now();
        turboLog(`Screenshot ulang #${item.id} terkirim tetapi item masih muncul di My tasks (mungkin ditolak server) — akan dicek ulang nanti.`, 'warn');
      } else if (!verified) {
        turboHistoryTried[item.id] = now();
        turboLog(`Screenshot ulang #${item.id} terkirim, status daftar My tasks belum bisa diverifikasi — akan dicek ulang nanti.`, 'warn');
      } else {
        ensureTurboStats();
        STATE.turboStats.taskCount++;
        turboLog(`Screenshot ulang task ditolak #${item.id} (${item.title || action}) BERHASIL dikirim & item hilang dari daftar rejected.`, 'success');
        clearTurboError();
        delete turboHistoryTried[item.id];
        try { await turboRefreshWallet({ force: true }); broadcastState(); } catch {}
      }
      return { didWork: true };
    } catch (e) {
      turboHistoryTried[item.id] = now();
      turboLog(`Error kirim ulang bukti #${item.id}: ${e.message}`, 'warn');
    } finally {
      await closeTargetTab();
      if (STATE.currentTask && String(STATE.currentTask.id) === orderKey) { STATE.currentTask = null; STATE.currentTaskMode = ''; }
      broadcastState();
    }
  }
  return { didWork: false };
}

function applyTurboHistoryLines(lines) {
  return (Array.isArray(lines) ? lines : []).map(l => String(l || '').trim()).filter(Boolean).slice(0, 15).map((text) => ({
    text,
    amountEur: Math.abs(parseEuroNumber((text.match(/([+-]?\s*[\d\s.,]+)\s*€/) || [])[1] || '')),
    positive: /\+/.test(text),
  }));
}

function turboWithdrawStatusClass(row) {
  const t = `${row && row.title || ''} ${row && row.subtitle || ''} ${row && row.raw || ''}`.toLowerCase();
  if (/reject|cancel|fail|refund|ditolak|dibatalkan|gagal/.test(t)) return 'failed';
  if (/pending|process|hold|review|queue|request|waiting|menunggu|diproses|dalam tinjauan/.test(t)) return 'pending';
  return 'paid';
}

function parseTurboWithdrawSectionLines(lines) {
  const out = [];
  let buf = [];
  for (const raw of (Array.isArray(lines) ? lines : [])) {
    const line = String(raw || '').trim();
    if (!line) continue;
    buf.push(line);
    if (/€/.test(line) && /\d/.test(line)) {
      const amountEur = Math.abs(parseEuroNumber((line.match(/([+-]?\s*[\d\s.,]+)\s*€/) || [])[1] || ''));
      const text = buf.join(' · ');
      out.push({ title: buf[0] || '', subtitle: text.slice(0, 180), amountText: line, amountEur, raw: text });
      buf = [];
    }
  }
  return out.filter(r => r.amountEur > 0);
}

// Ringkasan dompet TurboAbonnes dari hasil walletScanFull (pure function, mudah diuji).
// earnedRows = tab Earnings (all-time), payRows = tab Payouts (all-time) pada kartu History Wallet.
function turboBuildWallet(res) {
  const s = res && typeof res === 'object' ? res : {};
  const num = (v) => Math.abs(Number(v) || 0);
  let earnRows = Array.isArray(s.earnRows) ? s.earnRows : [];
  let payRows = Array.isArray(s.payRows) ? s.payRows : [];
  const allRows = Array.isArray(s.allRows) ? s.allRows : [];
  if (!earnRows.length && allRows.length) {
    earnRows = allRows.filter(r => r && r.positive !== false && num(r.amountEur) > 0 && !/payout|withdraw|penarikan/i.test(`${r.title || ''} ${r.subtitle || ''}`));
  }
  if (!payRows.length && allRows.length) {
    payRows = allRows.filter(r => r && (r.positive === false || /payout|withdraw|penarikan/i.test(`${r.title || ''} ${r.subtitle || ''}`)));
  }
  const earnPos = earnRows.filter(r => r && r.positive !== false && num(r.amountEur) > 0 && !/reject|cancel|refund|ditolak|batal/i.test(`${r.title || ''} ${r.subtitle || ''}`));
  const round4 = (v) => Number((Number(v) || 0).toFixed(4));
  const totalEarned = earnPos.reduce((sum, r) => sum + num(r.amountEur), 0);
  const todayRows = earnPos.filter(r => {
    const t = `${r.subtitle || ''} ${r.raw || ''}`;
    return /\btoday\b|\bhari ini\b/i.test(t) && !/yesterday|kemarin/i.test(t);
  });
  const todayEarned = todayRows.reduce((sum, r) => sum + num(r.amountEur), 0);
  let todayTasks = 0;
  for (const r of todayRows) {
    const m = /(\d+)\s*(?:tasks?|tugas)\b/i.exec(`${r.subtitle || ''} ${r.raw || ''}`);
    if (m) todayTasks += Number(m[1]) || 0;
  }
  let paySource = payRows;
  if (!Array.isArray(s.payRows) || !s.payRows.length) {
    if (!paySource.length && s.withdrawalsSectionLines && !s.noWithdrawals) {
      paySource = parseTurboWithdrawSectionLines(s.withdrawalsSectionLines);
    }
  }
  let withdrawn = 0, withdrawnCount = 0, pendingW = 0, pendingCount = 0;
  for (const r of paySource) {
    if (!r) continue;
    const amt = num(r.amountEur);
    if (!(amt > 0)) continue;
    const cls = turboWithdrawStatusClass(r);
    if (cls === 'failed') continue;
    if (cls === 'pending') { pendingW += amt; pendingCount++; }
    else { withdrawn += amt; withdrawnCount++; }
  }
  const historyRows = [
    ...earnPos.map(r => ({ ...r, kind: 'earn' })),
    ...paySource.map(r => ({ ...r, kind: 'pay' })),
  ].slice(0, 20).map((r) => ({
    text: `${r.title || 'Riwayat'}${r.subtitle ? ' · ' + r.subtitle : ''}${r.amountText ? ' ' + r.amountText : ''}`.trim(),
    amountEur: round4(num(r.amountEur)),
    positive: r.kind === 'earn' ? true : false,
    title: r.title || '',
    subtitle: r.subtitle || '',
    kind: r.kind,
  }));
  return {
    structured: earnPos.length > 0 || paySource.length > 0,
    earnedTodayEur: round4(todayEarned),
    earnedTodayTasks: todayTasks,
    earnedTotalEur: round4(totalEarned),
    withdrawnEur: round4(withdrawn),
    withdrawnCount,
    withdrawPendingEur: round4(pendingW),
    withdrawPendingCount: pendingCount,
    history: historyRows.length ? historyRows : applyTurboHistoryLines(s.historyLines),
  };
}

async function turboRefreshWallet(opts = {}) {
  const force = !!opts.force;
  const gap = turboWallet.ok ? 60000 : 60000;
  if (!force && turboWallet.lastTryAt && now() - turboWallet.lastTryAt < gap) return turboWallet;
  if (!force && !turboEnabled && !STATE.running) { /* popup tetap boleh minta force */ }
  const tabId = await turboEnsureWalletTab();
  if (!tabId) { turboWallet = { ...turboWallet, error: 'Gagal membuka Wallet TurboAbonnes.' }; return turboWallet; }
  turboWallet.lastTryAt = now();
  const res = await turboRunOp(tabId, 'walletScan');
  if (!res) { turboWallet = { ...turboWallet, ok: turboWallet.fetchedAt > 0, error: 'Gagal membaca halaman Wallet TurboAbonnes.' }; return turboWallet; }
  if (!res.ok) {
    if (res.login) {
      if (!STATE.running && turboWalletTabOwned && turboWalletTabId != null) { try { await chrome.tabs.remove(turboWalletTabId); } catch {} turboWalletTabId = null; turboWalletTabOwned = false; }
      turboWallet = { ...defaultTurboWallet(), lastTryAt: now(), loginNeeded: true, error: 'Login app.turboabonnes.com diperlukan untuk memuat saldo.' };
    } else {
      turboWallet = { ...turboWallet, ok: turboWallet.fetchedAt > 0, error: 'Gagal membaca Wallet TurboAbonnes.' };
    }
    return turboWallet;
  }
  const built = turboBuildWallet(res);
  turboWallet = {
    ...defaultTurboWallet(),
    ok: true, fetchedAt: now(), lastTryAt: now(), error: '', loginNeeded: false,
    balanceEur: Number(res.balanceEur) || 0,
    withdrawalsLocked: !!res.withdrawalsLocked,
    tasksToGo: res.tasksToGo != null ? Number(res.tasksToGo) : null,
    approvedTasks: res.approvedTasks != null ? Number(res.approvedTasks) : null,
    payoutAddressSet: !!res.payoutAddressSet,
    payoutAddressText: String(res.payoutAddressText || ''),
    withdrawButtonAvailable: !!res.withdrawButtonAvailable,
    earnedTodayEur: built.earnedTodayEur,
    earnedTodayTasks: built.earnedTodayTasks,
    earnedTotalEur: built.earnedTotalEur,
    withdrawnEur: built.withdrawnEur,
    withdrawnCount: built.withdrawnCount,
    withdrawPendingEur: built.withdrawPendingEur,
    withdrawPendingCount: built.withdrawPendingCount,
    history: built.history,
    sheet: res.sheet || null, sheetText: String(res.rootTextTail || ''), notice: res.notice || '', sentId: res.sentId || null,
    amount: res.amount || '', code: res.code || '',
  };
  put({ turboWallet }).catch(() => {});
  return turboWallet;
}

function applyTurboSummaryFromScan(scan) {
  if (!scan || !scan.ok) return;
  const s = scan.summary || {};
  const prev = turboSummary || defaultTurboSummary();
  turboSummary = {
    ...defaultTurboSummary(),
    fetchedAt: now(), lastTryAt: now(), error: '',
    dailyCount: s.dailyCount != null ? Number(s.dailyCount) : (Number(prev.dailyCount) || 0),
    dailyLimit: s.dailyLimit != null ? Number(s.dailyLimit) : (Number(prev.dailyLimit) || 200),
    inReviewEur: s.inReviewEur != null ? Number(s.inReviewEur) : (Number(prev.inReviewEur) || 0),
    openTasks: s.openTasks != null ? Number(s.openTasks) : (Number(prev.openTasks) || 0),
    notice: scan.notice || prev.notice || '', page: Number(scan.page) || 1, totalPages: Number(scan.totalPages) || 1,
    likesGate: !!scan.gateLikes,
  };
  if (scan.gateLikes) turboLikesGateClosed = true;
  else turboLikesGateClosed = false;
  put({ turboSummary }).catch(() => {});
}

function handleTurboLoginNeeded() {
  const msg = 'Sesi login TurboAbonnes berakhir. Login ulang di https://app.turboabonnes.com lalu jalankan bot lagi.';
  setTurboError(msg);
  turboSessionPausedUntil = now() + 10 * 60 * 1000;
  if (!turboWithdrawState.lastNoticeAt || now() - turboWithdrawState.lastNoticeAt > 30 * 60 * 1000) {
    turboWithdrawState.lastNoticeAt = now();
    turboLog(msg, 'error');
    notify('turbo_session_' + now(), 'TurboAbonnes: Login Dibutuhkan', msg);
  }
}
function recordTurboTaskFail(id, reason) {
  if (id == null) return;
  turboFailedIds[String(id)] = { at: now(), reason: String(reason || '').slice(0, 120) };
  pruneTurboState();
}
function pruneTurboState() {
  const cutoff = now() - 2 * 60 * 60 * 1000;
  for (const [k, v] of Object.entries(turboFailedIds)) if (!v || v.at < cutoff) delete turboFailedIds[k];
  for (const [k, v] of Object.entries(turboActionCooldowns)) if (!v || v < now() - 60000) delete turboActionCooldowns[k];
  const retryCutoff = now() - 2 * DAY_MS;
  for (const [k, v] of Object.entries(turboRetryState)) if (!v || !(Number(v.lastAt) > retryCutoff)) delete turboRetryState[k];
  for (const [k, at] of Object.entries(turboHistoryTried)) if (!(Number(at) > retryCutoff)) delete turboHistoryTried[k];
}
// Retry otomatis task TurboAbonnes yang gagal (maks RETRY_MAX_ATTEMPTS percobaan; sesuai FAQ: task ditolak bisa dicoba lagi).
function turboRetryMark(id, reason) {
  if (id == null) return null;
  const k = String(id);
  const prev = turboRetryState[k];
  const nowTs = now();
  const sameEpisode = prev && (nowTs - (Number(prev.lastAt) || 0) < 24 * HOUR_MS);
  const attempts = Math.min(RETRY_MAX_ATTEMPTS + 1, sameEpisode ? (Number(prev.attempts) || 0) + 1 : 1);
  const backoffMs = attempts === 1 ? (2 + Math.random() * 2) * 60000
    : attempts === 2 ? (5 + Math.random() * 4) * 60000
      : 12 * HOUR_MS;
  turboRetryState[k] = { attempts, nextAt: nowTs + Math.round(backoffMs), lastAt: nowTs, reason: String(reason || '').slice(0, 120) };
  pruneTurboState();
  put({ turboRetryState }).catch(() => {});
  return turboRetryState[k];
}
function turboRetryClear(id) {
  const k = String(id);
  if (turboRetryState[k]) { delete turboRetryState[k]; put({ turboRetryState }).catch(() => {}); }
}

async function turboReloadTasks() {
  if (turboTabId == null) return;
  try {
    await chrome.tabs.reload(turboTabId);
    await waitForTabLoad(turboTabId, 20000);
    await sleep(1400);
  } catch {}
}

function turboResultLooksSuccess(scan) {
  if (!scan) return false;
  const sent = Array.isArray(scan.sent) ? scan.sent : [];
  const sentObj = sent.find(x => x && typeof x === 'object' && !x.s);
  const tail = String((scan.active && scan.active.textTail) || scan.textTail || '');
  if (sentObj) return true;
  if (/Done, we check it soon|Sent for review|in review|we check it soon|already (done|completed)|approved/i.test(tail) && !/In progress\s*·/.test(tail)) return true;
  return false;
}

async function turboProcessTask(info, scan, id) {
  const orderKey = `turbo:${info.id}`;
  const bucket = info.bucket || turboBucketOfAction(info.action);
  const net = info.net || 'other';
  STATE.currentTask = {
    id: orderKey, platform: net, action: info.action || 'task', label: info.title || `Task ${net}`,
    reward: Number(info.rewardEur) || 0, bucket, stage: 'starting', startedAt: now(), aborted: false,
  };
  STATE.currentTaskMode = 'turbo';
  ensureTurboStats();
  STATE.phase = 'turbo_claim';
  broadcastState();
  const tpHv = profileOf('turbo');
  const turboHighTag = tpHv && tpHv.highValueEnabled && (Number(info.rewardEur) || 0) >= (Number(tpHv.highValueMin) || 0) ? ' · prioritas nilai besar' : '';
  turboLog(`Mengambil task "${info.title || info.action}" (#${info.id} · ${platformName(net)}) · €${(Number(info.rewardEur) || 0).toFixed(4)}${turboHighTag}`);
  const cleanup = async () => {
    await closeTargetTab();
    if (STATE.currentTask && String(STATE.currentTask.id) === orderKey) { STATE.currentTask = null; STATE.currentTaskMode = ''; }
    broadcastState();
  };
  const isAborted = () => !alive(id) || (STATE.currentTask && String(STATE.currentTask.id) === orderKey && STATE.currentTask.aborted);
  let actionRecorded = false;
  const markTurboActionDone = () => {
    if (actionRecorded || !bucket) return;
    actionRecorded = true;
    const tprof = profileOf('turbo');
    const key = platformKeyForTask(net);
    recordBucketAction(bucket, net, info.action || 'task', normalizeTargetKey(info.targetUrl || ''), 'turbo');
    markPlatformBucketPacing(key, bucket, tprof);
    markNetworkPacing(net, bucket);
  };
  let ok = false;
  try {
    if (!info.targetUrl) {
      turboLog(`Task "${info.title || info.action}" tidak memberi link target — dibatalkan.`, 'warn');
      await turboRunOp(turboTabId, 'cancel');
      STATE.turboStats.skippedCount++;
      return { ok: false };
    }
    if (info.action === 'comment' && !String(info.commentText || '').trim()) {
      // Situs tidak memberi teks komentar → pakai database komentar positif (min 5 kata, acak).
      info.commentText = pickPositiveComment({ minWords: 5 });
      turboLog(`Task komentar "${info.title}" tanpa teks dari situs — memakai komentar positif acak (${commentWordCount(info.commentText)} kata): "${info.commentText}".`, 'info');
    }
    if (info.action === 'comment') turboLog(`Komentar positif (${commentWordCount(info.commentText)} kata): "${info.commentText}"`);
    // Lindungi akun sosial: target+aksi yang sama mungkin sudah dikerjakan platform lain (PR.Social/FoxiGrow).
    if (targetRecentlyActed(net, info.action, info.targetUrl, now(), 'turbo')) {
      turboLog(`Task "${info.title || info.action}" dilewati: target sudah dikerjakan platform lain baru-baru ini (cegah aksi ganda di akun sosial yang sama).`, 'info');
      await turboRunOp(turboTabId, 'cancel');
      STATE.turboStats.skippedCount++;
      return { ok: false };
    }
    STATE.phase = 'turbo_act';
    if (STATE.currentTask) { STATE.currentTask.stage = 'acting'; }
    broadcastState();
    turboLog(`Mengerjakan target ${platformName(net)} (${info.action}) -> ${info.targetUrl}`);
    let turboWait = 0;
    if (info.action === 'view' || info.action === 'play') {
      const wm = /(?:watch|view|tonton|selama|for|during)\b[^.\n]{0,30}?(\d+)\s*(seconds?|secs?|detik|dtk|minutes?|mins?|menit)\b/i.exec(`${info.title || ''} ${info.panelText || ''}`);
      if (wm) {
        const mult = /^(m|menit)/i.test(wm[2]) ? 60 : 1;
        turboWait = Math.max(3, Math.min(600, Number(wm[1]) * mult));
      } else {
        turboWait = net === 'youtube' ? 20 : 12;
      }
    }
    const actionRes = await foxiRunDomAction(info.targetUrl, net, info.action, info.commentText || '', orderKey, id, turboWait);
    if (isAborted()) return { ok: false };
    turboLog(`Aksi ${platformName(net)} ${info.action}: ${actionRes.status}${actionRes.detail ? ' · ' + actionRes.detail : ''}`, (actionRes.status === 'ok' || actionRes.status === 'already' || actionRes.status === 'unconfirmed') ? 'info' : 'warn');
    if (actionRes.status === 'ok' || actionRes.status === 'already') {
      recordActionSuccess(net, info.action);
    } else if (!['needs_login', 'rate_limited', 'needs_manual', 'aborted', 'unconfirmed'].includes(actionRes.status)) {
      recordActionFailure(net, info.action, actionRes.status, actionRes.detail || '');
      recordTargetTrap(net, info.action, info.targetUrl, `aksi gagal: ${actionRes.status}`);
    }
    const actionOk = ['ok', 'already', 'unconfirmed'].includes(actionRes.status) && !(actionRes.status === 'unconfirmed' && info.action === 'comment');
    if (!actionOk) {
      STATE.turboStats.errorCount++;
      setTurboError(`TurboAbonnes ${info.title || info.action}: ${actionRes.status}${actionRes.detail ? ' — ' + actionRes.detail : ''}`);
      try { await turboRunOp(turboTabId, actionRes.status === 'skipped' ? 'report' : 'cancel'); } catch {}
      const rs = turboRetryMark(info.id, 'aksi ' + actionRes.status + (actionRes.detail ? ': ' + actionRes.detail : ''));
      turboLog(`Task "${info.title || info.action}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
      return { ok: false };
    }
    if (actionRes.status === 'ok') markTurboActionDone();
    await sleepAlive(randDelay(2500, 4500), id, 'Jeda sebelum verifikasi TurboAbonnes');
    if (isAborted()) return { ok: false };

    let finalScan = scan || null;
    if (info.proofMode === 'check') {
      let checkScan = null, success = false, lastAttemptMsg = '';
      for (let attempt = 1; attempt <= 3 && !isAborted(); attempt++) {
        STATE.phase = 'turbo_verify';
        if (STATE.currentTask) { STATE.currentTask.stage = 'verifying'; }
        broadcastState();
        checkScan = await turboRunOp(turboTabId, 'check', { method: info.checkMethod || 'checkFollow' });
        if (!checkScan) { lastAttemptMsg = 'tidak ada respons'; await sleepAlive(3000, id, 'Menunggu cek TurboAbonnes'); continue; }
        if (turboResultLooksSuccess(checkScan)) { success = true; break; }
        lastAttemptMsg = String(checkScan.error || checkScan.notice || (checkScan.textTail || '').slice(-160) || '').trim();
        turboLog(`Cek task "${info.title || info.action}" percobaan ${attempt}: belum berhasil${lastAttemptMsg ? ' · ' + lastAttemptMsg : ''}`, 'warn');
        if (attempt < 3) await sleepAlive(4000 + attempt * 1500, id, 'Menunggu cek TurboAbonnes');
      }
      if (!success) {
        STATE.turboStats.errorCount++;
        STATE.turboStats.skippedCount++;
        setTurboError(`Verifikasi TurboAbonnes "${info.title || info.action}" belum berhasil${lastAttemptMsg ? ': ' + lastAttemptMsg : ''}`);
        turboLog(STATE.turboLastError, 'warn');
        const rs = turboRetryMark(info.id, 'verifikasi gagal' + (lastAttemptMsg ? ': ' + lastAttemptMsg : ''));
        turboLog(`Task "${info.title || info.action}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
        if (alive(id)) { try { await turboRunOp(turboTabId, 'cancel'); } catch {} }
        return { ok: false };
      }
      ok = true;
      finalScan = checkScan;
    } else if (info.proofMode === 'submit') {
      let submitScan = null, success = false, lastAttemptMsg = '';
      for (let attempt = 1; attempt <= 2 && !isAborted(); attempt++) {
        STATE.phase = 'turbo_verify';
        if (STATE.currentTask) { STATE.currentTask.stage = 'screenshot'; }
        broadcastState();
        let dataUrl = null;
        for (let cap = 0; cap < 2 && !dataUrl; cap++) {
          dataUrl = await captureTargetTab(STATE.targetTabId);
          if (!dataUrl) await sleep(randDelay(1800, 2800));
        }
        if (!dataUrl) { lastAttemptMsg = 'screenshot gagal diambil'; continue; }
        if (STATE.currentTask) { STATE.currentTask.stage = 'uploading'; }
        broadcastState();
        const proofLink = (info.copyBlocks && info.copyBlocks.length && info.action === 'comment') ? '' : info.targetUrl;
        submitScan = await turboSubmitProofWithUpload(turboTabId, {
          screenshotDataUrl: dataUrl,
          filename: `turbo_${info.id}_${Date.now()}.jpg`,
          proofLink: scan && scan.active && scan.active.hasProofLinkInput ? proofLink : '',
        }, id);
        if (isAborted()) return { ok: false };
        if (!submitScan) { lastAttemptMsg = 'tidak ada respons submit'; await sleepAlive(3000, id, 'Menunggu submit TurboAbonnes'); continue; }
        if (submitScan.ok !== false && turboResultLooksSuccess(submitScan)) { success = true; break; }
        lastAttemptMsg = String(submitScan.error || submitScan.notice || (submitScan.textTail || '').slice(-180) || '').trim();
        turboLog(`Kirim bukti "${info.title || info.action}" percobaan ${attempt}: belum berhasil${lastAttemptMsg ? ' · ' + lastAttemptMsg : ''}`, 'warn');
        if (attempt < 2) await sleepAlive(3500, id, 'Menunggu submit TurboAbonnes');
      }
      if (!success) {
        STATE.turboStats.errorCount++;
        STATE.turboStats.skippedCount++;
        setTurboError(`Kirim bukti TurboAbonnes "${info.title || info.action}" gagal${lastAttemptMsg ? ': ' + lastAttemptMsg : ''}`);
        turboLog(STATE.turboLastError, 'warn');
        const rs = turboRetryMark(info.id, 'submit gagal' + (lastAttemptMsg ? ': ' + lastAttemptMsg : ''));
        turboLog(`Task "${info.title || info.action}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
        if (alive(id)) { try { await turboRunOp(turboTabId, 'cancel'); } catch {} }
        return { ok: false };
      }
      ok = true;
      finalScan = submitScan;
    } else if (info.proofMode === 'timer') {
      let timerScan = null, success = false, lastAttemptMsg = '';
      const tEnd = Number(info.timerEnd) || 0;
      const firstWait = tEnd > now() ? Math.min(6 * 60 * 1000, tEnd - now() + 1500) : 1500;
      STATE.phase = 'turbo_verify';
      if (STATE.currentTask) { STATE.currentTask.stage = 'verifying'; }
      broadcastState();
      turboLog(`Menunggu timer verifikasi "${info.title || info.action}" ${Math.max(1, Math.ceil(firstWait / 1000))} dtk...`);
      await sleepAlive(firstWait, id, 'Menunggu timer verifikasi TurboAbonnes');
      if (isAborted()) return { ok: false };
      for (let attempt = 1; attempt <= 5 && !isAborted(); attempt++) {
        timerScan = await turboRunOp(turboTabId, 'scan');
        if (!timerScan) { lastAttemptMsg = 'tidak ada respons scan'; await sleepAlive(3000, id, 'Menunggu scan TurboAbonnes'); continue; }
        if (timerScan.active && timerScan.active.hasCheck) {
          timerScan = await turboRunOp(turboTabId, 'check', { method: timerScan.active.checkMethod || 'checkFollow' });
        } else if (timerScan.active && timerScan.active.hasSubmit) {
          let dataUrl = null;
          for (let cap = 0; cap < 2 && !dataUrl; cap++) {
            dataUrl = await captureTargetTab(STATE.targetTabId);
            if (!dataUrl) await sleep(randDelay(1600, 2600));
          }
          if (dataUrl) {
            timerScan = await turboSubmitProofWithUpload(turboTabId, {
              screenshotDataUrl: dataUrl,
              filename: `turbo_${info.id}_${Date.now()}.jpg`,
              proofLink: '',
            }, id);
            if (isAborted()) return { ok: false };
          }
        }
        if (timerScan && turboResultLooksSuccess(timerScan)) { success = true; break; }
        if (timerScan && !timerScan.active) {
          const tail = String(timerScan.textTail || '');
          if (/in review|approved|done|sent|berhasil|menunggu/i.test(tail)) { success = true; break; }
        }
        lastAttemptMsg = String((timerScan && (timerScan.error || timerScan.notice)) || (timerScan && timerScan.textTail || '').slice(-160) || '').trim();
        if (attempt < 5) await sleepAlive(attempt === 1 ? 3000 : 5000, id, 'Menunggu verifikasi timer TurboAbonnes');
      }
      if (!success) {
        STATE.turboStats.errorCount++;
        STATE.turboStats.skippedCount++;
        setTurboError(`Verifikasi timer TurboAbonnes "${info.title || info.action}" belum berhasil${lastAttemptMsg ? ': ' + lastAttemptMsg : ''}`);
        turboLog(STATE.turboLastError, 'warn');
        const rs = turboRetryMark(info.id, 'verifikasi timer gagal' + (lastAttemptMsg ? ': ' + lastAttemptMsg : ''));
        turboLog(`Task "${info.title || info.action}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
        if (alive(id)) { try { await turboRunOp(turboTabId, 'cancel'); } catch {} }
        return { ok: false };
      }
      ok = true;
      finalScan = timerScan;
    } else {
      const diag = scan && scan.active
        ? ` [tombol: ${(scan.active.buttons || []).map(b => b.click).filter(Boolean).slice(0, 6).join(', ') || '-'}; input: ${(scan.active.inputs || []).map(i => i.type || i.model).filter(Boolean).slice(0, 4).join(', ') || '-'}; timerEnd: ${scan.active.timerEnd || 0}]`
        : '';
      STATE.turboStats.errorCount++;
      setTurboError(`TurboAbonnes "${info.title || info.action}": jenis bukti tidak dikenali — dilewati.${diag}`);
      turboLog(STATE.turboLastError, 'warn');
      const rs = turboRetryMark(info.id, 'proof tidak dikenal');
      if (alive(id)) { try { await turboRunOp(turboTabId, 'cancel'); } catch {} }
      return { ok: false };
    }

    if (ok) {
      ensureTurboStats();
      STATE.turboStats.taskCount++;
      STATE.turboStats.confirmedCount++;
      const rewardMicro = Math.round((Number(info.rewardEur) || 0) * 10000);
      if (rewardMicro > 0) recordEarning(rewardMicro, 'turbo');
      turboRetryClear(info.id);
      // Cooldown dari ready_at (snapshot sent[0].ready_at) untuk aksi yang sama
      const sentArr = (finalScan || {}).sent;
      const sentObj = Array.isArray(sentArr) ? sentArr.find(x => x && typeof x === 'object' && !x.s) : null;
      const readyAt = sentObj ? Number(sentObj.ready_at) * 1000 : 0;
      if (readyAt > now() && readyAt < now() + 3 * 60 * 60 * 1000) {
        turboActionCooldowns[`${net}:${info.action}`] = readyAt;
      }
      clearTurboError();
      turboLog(`Task "${info.title || info.action}" BERHASIL (menunggu review) +€${(Number(info.rewardEur) || 0).toFixed(4)} (sesi: €${((STATE.turboStats.earnedSessionMicro || 0) / 10000).toFixed(4)})`, 'success');
    }
    return { ok };
  } catch (e) {
    ensureTurboStats();
    STATE.turboStats.errorCount++;
    const msg = `Error task TurboAbonnes ${info && (info.title || info.id) ? (info.title || info.id) : ''}: ${e.message}`;
    setTurboError(msg);
    turboLog(msg, 'error');
    if (alive(id)) { try { await turboRunOp(turboTabId, 'cancel'); } catch {} }
    try {
      if (info && info.id != null) {
        const rs = turboRetryMark(info.id, 'error: ' + e.message);
        turboLog(`Task "${info.title || info.id}" akan dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
      }
    } catch {}
    return { ok: false };
  } finally {
    await cleanup();
  }
}

async function turboLoopIteration(id) {
  const tprof = profileOf('turbo');
  if (turboSessionPausedUntil > now()) {
    return { waitMs: Math.min(turboSessionPausedUntil - now(), 10 * 60 * 1000), reason: 'TurboAbonnes dijeda sementara' };
  }
  try { await turboRefreshWallet({ force: false }); } catch {}
  if (!alive(id)) return { stop: true };
  // Task TurboAbonnes yang ditolak & bisa dikirim ulang screenshot (halaman My tasks).
  const histRes = await turboHandleHistoryPending(id);
  if (!alive(id)) return { stop: true };
  if (histRes && histRes.didWork) return { didWork: true, waitMs: 2800 };
  const tabId = await turboEnsureTasksTab();
  if (!tabId) { setTurboError('Gagal membuka tab TurboAbonnes.'); return { waitMs: 30000 }; }
  let scan = await turboRunOp(tabId, 'scan');
  if (!alive(id)) return { stop: true };
  if (!scan || !scan.ok) {
    if (scan && scan.login) { handleTurboLoginNeeded(); return { waitMs: 5 * 60 * 1000 }; }
    setTurboError('Gagal membaca halaman TurboAbonnes.');
    return { waitMs: 15000 };
  }
  applyTurboSummaryFromScan(scan);
  clearTurboError();
  if (scan.gateLikes || scan.likesInvite) {
    const wasGate = !!turboLikesGateClosed || !!(turboSummary && turboSummary.likesGate);
    turboLikesGateClosed = true;
    // Tab TurboAbonnes yang lama terbuka bisa menyimpan snapshot Livewire basi (likesInvite true)
    // walau setelan TikTok sudah diubah. Muat ulang tab (maks 1x/5 mnt) lalu scan ulang.
    let after = null;
    if (now() - turboGateReloadAt > 5 * 60 * 1000) {
      turboGateReloadAt = now();
      try {
        await chrome.tabs.update(tabId, { url: TURBO_TASKS_URL });
        await waitForTabLoad(tabId, 25000);
        await sleep(1600);
        after = await turboRunOp(tabId, 'scan');
      } catch {}
    }
    if (!after || !after.ok) after = await turboRunOp(tabId, 'dismissLikes');
    if (after && after.ok) { scan = after; applyTurboSummaryFromScan(scan); }
    else return { waitMs: 1500 };
    if (scan.gateLikes || scan.likesInvite) {
      turboLogThrottled('TikTok like tasks butuh setelan "Liked videos = Everyone" di TikTok — task like TikTok dilewati.', 10 * 60 * 1000, 'warn');
    } else if (wasGate) {
      turboLog('Gate TikTok like dibuka: tab TurboAbonnes dimuat ulang & notifikasi "Liked videos = Everyone" sudah tidak muncul.', 'info');
    }
  }
  if (scan.active) {
    if (!turboActiveTaskId) {
      // Task aktif dari sesi sebelumnya / tab lain: adopsi bila Livewire memberi ID task.
      const selId = scan.selectedId != null && String(scan.selectedId).trim() !== '' && String(scan.selectedId) !== '0' && String(scan.selectedId) !== 'null'
        ? scan.selectedId : null;
      if (selId != null) {
        turboActiveTaskId = selId;
        turboOrphanActiveSince = 0;
        put({ turboActiveTask: { id: selId, at: now() } }).catch(() => {});
        turboLog(`Melanjutkan task TurboAbonnes aktif di luar sesi bot ini (#${selId}).`, 'info');
      } else {
        if (!turboOrphanActiveSince) turboOrphanActiveSince = now();
        if (now() - turboOrphanActiveSince > 3 * 60 * 1000) {
          turboLog('Task aktif TurboAbonnes tidak bisa diadopsi (ID tidak diketahui) — dibatalkan agar bot tidak macet.', 'warn');
          await turboRunOp(tabId, 'cancel');
          turboOrphanActiveSince = 0;
          return { didWork: true, waitMs: 1500 };
        }
        turboLogThrottled('Ada task TurboAbonnes aktif di luar sesi bot ini — menunggu selesai/kedaluwarsa.', 90000, 'warn');
        return { waitMs: 12000, reason: 'Menunggu task TurboAbonnes aktif' };
      }
    } else {
      turboOrphanActiveSince = 0;
    }
    const info = turboParseActiveFromScan(scan);
    if (!info) {
      turboLog('Instruksi task aktif TurboAbonnes tidak terbaca — dibatalkan.', 'warn');
      await turboRunOp(tabId, 'cancel');
      turboActiveTaskId = null; put({ turboActiveTask: null }).catch(() => {});
      return { didWork: true, waitMs: 1500 };
    }
    info.id = turboActiveTaskId;
    const res = await turboProcessTask(info, scan, id);
    if (!alive(id)) return { stop: true };
    if (res && res.ok) { try { await turboRunOp(tabId, 'close'); } catch {} }
    turboActiveTaskId = null; put({ turboActiveTask: null }).catch(() => {});
    await turboReloadTasks();
    return { didWork: true, waitMs: res && res.ok ? 1800 : 3000 };
  }
  turboOrphanActiveSince = 0;
  const sum = scan.summary || {};
  if (sum.dailyLimit && sum.dailyCount >= sum.dailyLimit) {
    return { waitMs: 10 * 60 * 1000, reason: 'Batas harian TurboAbonnes tercapai' };
  }
  let pick;
  const totalPagesAll = Math.max(1, Number(scan.totalPages) || 1);
  if (tprof.highValueEnabled && totalPagesAll <= 8) {
    // Mode prioritas nilai besar: kumpulkan daftar dari semua halaman dulu agar task bernominal
    // terbesar di halaman mana pun terdeteksi & dikerjakan lebih dulu.
    const curPage = Math.max(1, Number(scan.page) || 1);
    const totalPages = Math.min(8, Math.max(curPage, totalPagesAll));
    const byId = new Map();
    const pageById = new Map();
    const collectRows = (list, pg) => {
      for (const row of (Array.isArray(list) ? list : [])) {
        if (!row || row.id == null) continue;
        if (!byId.has(row.id)) byId.set(row.id, row);
        pageById.set(String(row.id), pg);
      }
    };
    collectRows(scan.list, curPage);
    let tabPage = curPage;
    for (let pg = 1; pg <= totalPages; pg++) {
      if (pg === curPage) continue;
      const pScan = await turboRunOp(tabId, 'goPage', { page: pg });
      if (!alive(id)) return { stop: true };
      if (!pScan || !pScan.ok) continue;
      tabPage = pg;
      collectRows(pScan.list, pg);
    }
    pick = turboPickCandidate({ list: [...byId.values()] }, tprof);
    if (pick.status === 'selected') {
      const wantPage = pageById.get(String(pick.task.id)) || 1;
      if (tabPage !== wantPage) {
        const back = await turboRunOp(tabId, 'goPage', { page: wantPage });
        if (!alive(id)) return { stop: true };
        if (!back || !back.ok) {
          turboLog(`Gagal membuka halaman ${wantPage} untuk task bernilai besar #${pick.task.id} - coba lagi nanti.`, 'warn');
          return { waitMs: 2500 };
        }
      }
    } else if (tabPage !== 1) {
      await turboRunOp(tabId, 'goPage', { page: 1 });
      if (!alive(id)) return { stop: true };
    }
    logHighValueDetection('turbo', '[TurboAbonnes] ', 'task TurboAbonnes', STATE.highValue && STATE.highValue.turbo, '€');
    if (pick.status !== 'selected') {
      turboLogThrottled(`Belum ada task yang bisa diambil (${pick.summary}). Menunggu...`, 60000, 'info');
      return { waitMs: 12000, reason: 'Menunggu task TurboAbonnes' };
    }
  } else {
    pick = turboPickCandidate(scan, tprof);
    if (pick.status !== 'selected') {
      if (scan.nextPage) {
        await turboRunOp(tabId, 'goPage', { page: scan.nextPage });
        return { waitMs: 700, reason: 'Cek halaman task TurboAbonnes berikutnya' };
      }
      if (Number(scan.page) > 1) { await turboRunOp(tabId, 'goPage', { page: 1 }); return { waitMs: 700 }; }
      turboLogThrottled(`Belum ada task yang bisa diambil (${pick.summary}). Menunggu...`, 60000, 'info');
      return { waitMs: 12000, reason: 'Menunggu task TurboAbonnes' };
    }
  }
  const task = pick.task;
  STATE.phase = 'turbo_claim';
  broadcastState();
  const started = await turboRunOp(tabId, 'start', { id: task.id });
  if (!alive(id)) return { stop: true };
  if (!started || !started.ok) {
    const reason = 'start gagal' + (started && started.error ? ': ' + started.error : '');
    const rs = turboRetryMark(task.id, reason);
    turboLog(`Gagal start task #${task.id} (${reason}) — dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'warn');
    return { didWork: false, waitMs: 4000 };
  }
  if (started.gateLikes || started.likesInvite) {
    turboLikesGateClosed = true;
    turboLogThrottled('TikTok like tasks butuh setelan "Liked videos = Everyone" di TikTok — task like TikTok dilewati.', 10 * 60 * 1000, 'warn');
    await turboRunOp(tabId, 'dismissLikes');
    recordTurboTaskFail(task.id, 'gate likes');
    return { waitMs: 1500, reason: 'Butuh setelan TikTok likes publik' };
  }
  if (!started.active) {
    const err = String(started.error || 'panel task tidak muncul').slice(0, 160);
    turboLog(`Gagal start task "${task.title || '#' + task.id}": ${err}`, 'warn');
    const rs = turboRetryMark(task.id, err);
    turboLog(`Task #${task.id} dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
    return { waitMs: 3000, reason: 'Gagal start task TurboAbonnes' };
  }
  const info = turboParseActiveFromScan(started);
  if (!info) {
    await turboRunOp(tabId, 'cancel');
    const rs = turboRetryMark(task.id, 'instruksi tidak terbaca');
    turboLog(`Instruksi task #${task.id} tidak terbaca — dicoba ulang otomatis dalam ±${Math.max(1, Math.ceil((rs.nextAt - now()) / 60000))} mnt (percobaan ${rs.attempts}/${RETRY_MAX_ATTEMPTS}).`, 'info');
    return { waitMs: 2500 };
  }
  info.id = task.id;
  if (!info.rewardEur) info.rewardEur = task.rewardEur;
  if (!info.bucket || info.bucket === 'other') info.bucket = task.bucket;
  if (!info.net) info.net = task.net;
  if (!info.action) info.action = task.action;
  turboActiveTaskId = task.id;
  put({ turboActiveTask: { id: task.id, at: now() } }).catch(() => {});
  await turboProcessTask(info, started, id);
  if (!alive(id)) return { stop: true };
  turboActiveTaskId = null; put({ turboActiveTask: null }).catch(() => {});
  await turboReloadTasks();
  return { didWork: true, waitMs: 1800 };
}

// ── Auto tarik saldo FoxiGrow (min $2) ────────────────────────────────────────
async function maybeAutoWithdrawFoxi(id = runId) {
  const prof = profileOf('foxi');
  if (!foxiEnabled || !prof || prof.autoWithdrawEnabled === false) return;
  if (!alive(id)) return;
  // Aturan: tanpa alamat pembayaran (payment) tersimpan, auto-withdraw DILEWATI — tidak submit,
  // tidak diulang, dan tidak spam notifikasi. Tarik manual di foxigrow.com sampai alamat diisi.
  const addr = String(prof.autoWithdrawAddress || '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
    if (foxiWithdrawState.skipKey !== 'no_saved_payment') {
      foxiWithdrawState.skipKey = 'no_saved_payment';
      const msg = 'Belum ada alamat pembayaran USDT BEP20 tersimpan — auto-withdraw FoxiGrow dilewati. Tarik manual di foxigrow.com atau isi alamat di Setelan → FoxiGrow.';
      foxiWithdrawState.lastMessage = msg;
      foxiLog(msg, 'warn');
      notify('foxi_withdraw_skip_' + Math.floor(now() / 3600000), 'FoxiGrow: Auto Withdraw Dilewati', msg);
      telegramEvent(`⏭️ <b>Auto tarik FoxiGrow dilewati</b>\n${telegramHtml(msg)}`);
    }
    return;
  }
  if (foxiWithdrawState.skipKey === 'no_saved_payment') {
    foxiWithdrawState.skipKey = '';
    foxiWithdrawState.lastMessage = '';
  }
  if (foxiWithdrawState.inFlight) return;
  if (now() - foxiWithdrawState.lastTryAt < 60000) return;
  foxiWithdrawState.inFlight = true; foxiWithdrawState.lastTryAt = now();
  try {
    await foxiRefreshWallet({ force: false });
    const w = foxiWallet;
    if (!w || !w.ok) return;
    const minUsd = Math.max(FOXI_MIN_WITHDRAW_USD, Number(w.minWithdraw) || FOXI_MIN_WITHDRAW_USD, Number(prof.autoWithdrawMin) || FOXI_MIN_WITHDRAW_USD);
    const usdt = Number(w.usdt) || 0;
    if (usdt < minUsd) return;
    const pending = (w.withdrawals || []).some(x => /pending|processing|frozen|review|hold/i.test(String(x && x.status || '')));
    if (pending) return;
    const amount = Math.floor(usdt * 1000) / 1000;
    if (!(amount >= minUsd)) return;
    foxiLog(`Auto tarik saldo FoxiGrow: mengirim ${amount.toFixed(3)} USDT ke ${addr.slice(0, 6)}…${addr.slice(-4)}...`);
    const r = await foxiApi('POST', '/payout/withdraw', { asset: 'USDT', amount, toAddress: addr });
    const d = (r && r.data) || {};
    if (d.success) {
      const idv = (d.data && d.data.id) ? ` #${d.data.id}` : '';
      const msg = `Auto tarik saldo FoxiGrow BERHASIL: ${amount.toFixed(3)} USDT${idv} menunggu review FoxiGrow.`;
      foxiLog(msg, 'success'); notify('foxi_withdraw_ok_' + Math.floor(now() / 600000), 'FoxiGrow: Penarikan Berhasil', msg);
      telegramEvent(`💸 <b>Auto tarik FoxiGrow</b>\n${telegramHtml(msg)}`);
      await foxiRefreshWallet({ force: true });
      broadcastState();
    } else {
      const msg = `Auto tarik saldo FoxiGrow ditolak: ${d.message || d.msg || d.code || ('HTTP ' + (r && r.status || 0))}`;
      foxiWithdrawState.lastMessage = msg;
      foxiLog(msg, 'warn');
      telegramEvent(`⚠️ <b>Auto tarik FoxiGrow</b>\n${telegramHtml(msg)}`);
      if (now() - foxiWithdrawState.lastNoticeAt > 30 * 60 * 1000) {
        foxiWithdrawState.lastNoticeAt = now();
        notify('foxi_withdraw_fail_' + Math.floor(now() / 1800000), 'FoxiGrow: Auto Withdraw Gagal', msg);
      }
    }
  } catch (e) {
    foxiWithdrawState.lastMessage = `Auto tarik saldo FoxiGrow error: ${e.message}`;
  } finally {
    foxiWithdrawState.inFlight = false;
  }
}

// ── Auto tarik saldo TurboAbonnes (min €0,10) ────────────────────────────────
async function maybeAutoWithdrawTurbo(id = runId) {
  const prof = profileOf('turbo');
  if (!turboEnabled || !prof || prof.autoWithdrawEnabled === false) return;
  if (turboWithdrawState.inFlight) return;
  if (now() - turboWithdrawState.lastTryAt < 60000) return;
  if (!alive(id)) return;
  turboWithdrawState.inFlight = true; turboWithdrawState.lastTryAt = now();
  try {
    await turboRefreshWallet({ force: false });
    const w = turboWallet;
    if (!w || !w.ok || w.loginNeeded) return;
    // Aturan: kalau Wallet belum punya payout address tersimpan (payment belum dipilih user),
    // auto-withdraw DILEWATI — tidak submit, tidak diulang, cukup info sekali. Tarik manual.
    if (!w.payoutAddressSet) {
      if (turboWithdrawState.skipKey !== 'no_saved_payment') {
        turboWithdrawState.skipKey = 'no_saved_payment';
        const msg = 'Belum ada payout address tersimpan di Wallet TurboAbonnes — auto-withdraw dilewati. Tambahkan payout address lalu tarik manual di app.turboabonnes.com/wallet.';
        turboWithdrawState.lastMessage = msg;
        turboLog(msg, 'warn');
        notify('turbo_withdraw_skip_' + Math.floor(now() / 3600000), 'TurboAbonnes: Auto Withdraw Dilewati', msg);
        telegramEvent(`⏭️ <b>Auto tarik TurboAbonnes dilewati</b>\n${telegramHtml(msg)}`);
      }
      return;
    }
    if (turboWithdrawState.skipKey === 'no_saved_payment') {
      turboWithdrawState.skipKey = '';
      turboWithdrawState.lastMessage = '';
    }
    const minEur = Math.max(TURBO_MIN_WITHDRAW_EUR, Number(prof.autoWithdrawMin) || TURBO_MIN_WITHDRAW_EUR);
    const bal = Number(w.balanceEur) || 0;
    if (bal < minEur) return;
    const notifyOnce = (key, msg, level = 'warn') => {
      if (now() - turboWithdrawState.lastNoticeAt <= 30 * 60 * 1000) return;
      turboWithdrawState.lastNoticeAt = now();
      turboLog(msg, level);
      notify('turbo_withdraw_' + key + '_' + Math.floor(now() / 1800000), 'TurboAbonnes: Auto Withdraw', msg);
    };
    if (w.withdrawalsLocked) {
      notifyOnce('lock', `Auto tarik saldo TurboAbonnes: saldo €${bal.toFixed(4)} siap, tapi penarikan baru terbuka setelah 20 task approved${w.tasksToGo != null ? ` (sisa ${w.tasksToGo})` : ''}.`);
      return;
    }
    const tabId = await turboEnsureWalletTab();
    if (!tabId) return;
    if (turboWithdrawState.waitingCode && !prof.autoWithdrawEmailCode) return;
    const amountStr = (Math.floor(bal * 100) / 100).toFixed(2);
    let step = await turboRunOp(tabId, 'walletWithdrawStep', { amount: amountStr });
    let scan = step && step.scan ? step.scan : null;
    if (!step || !step.ok) {
      turboWithdrawState.lastMessage = (step && step.error) || 'langkah withdraw gagal';
      notifyOnce('err', `Auto tarik saldo TurboAbonnes gagal: ${turboWithdrawState.lastMessage}`);
      return;
    }
    const codeInputOf = (sc) => (sc && Array.isArray(sc.inputs) ? sc.inputs.find(i => /code/i.test(i.model || '')) : null);
    const successNow = (sc) => {
      const s = sc || scan;
      if (!s) return false;
      const txt = String(s.notice || s.rootTextTail || '');
      if (s.sentId) return true;
      if (codeInputOf(s) || /add a payout address|code sent|enter (the )?code|verification code|we (sent|emailed)|kode verifikasi/i.test(txt)) return false;
      return /withdrawal (requested|submitted|sent|is being processed)|request submitted|successfully|berhasil/i.test(txt);
    };
    const finishOk = async () => {
      const msg = `Auto tarik saldo TurboAbonnes BERHASIL: €${amountStr} sedang diproses (hold 24 jam).`;
      turboLog(msg, 'success'); notify('turbo_withdraw_ok_' + Math.floor(now() / 600000), 'TurboAbonnes: Penarikan Diminta', msg);
      telegramEvent(`💸 <b>Auto tarik TurboAbonnes</b>\n${telegramHtml(msg)}`);
      turboWithdrawState.waitingCode = false; turboWithdrawState.lastMessage = msg;
      await turboRefreshWallet({ force: true }); broadcastState();
    };
    if (successNow(scan)) { await finishOk(); return; }
    const bodyTxt = String((scan && (scan.rootTextTail || scan.notice)) || '');
    const needCode = !!codeInputOf(scan) || /enter (the )?code|verification code|we (sent|emailed) (you )?a code|kode verifikasi/i.test(bodyTxt);
    if (needCode) {
      const code = String(prof.autoWithdrawEmailCode || '').trim();
      if (code) {
        const step2 = await turboRunOp(tabId, 'walletWithdrawStep', { code, codeOnly: true });
        const scan2 = step2 && step2.scan ? step2.scan : null;
        if (step2 && step2.ok && successNow(scan2)) {
          await finishOk();
          return;
        }
        const msg = `Auto tarik saldo TurboAbonnes: kode email ditolak/gagal (${(step2 && step2.error) || (scan && scan.error) || 'cek Wallet'}).`;
        turboWithdrawState.lastMessage = msg;
        if (now() - turboWithdrawState.lastNoticeAt > 30 * 60 * 1000) { turboWithdrawState.lastNoticeAt = now(); turboLog(msg, 'warn'); notify('turbo_withdraw_codefail_' + Math.floor(now() / 1800000), 'TurboAbonnes: Kode Withdraw Gagal', msg); }
        return;
      }
      turboWithdrawState.waitingCode = true;
      turboWithdrawState.lastMessage = 'need_code';
      if (now() - turboWithdrawState.lastNoticeAt > 30 * 60 * 1000) {
        turboWithdrawState.lastNoticeAt = now();
        const msg = `Auto tarik saldo TurboAbonnes: permintaan €${amountStr} menunggu KODE EMAIL. Buka Setelan → TurboAbonnes, isi "Kode email withdraw" lalu bot lanjut otomatis.`;
        turboLog(msg, 'warn'); notify('turbo_withdraw_code_' + Math.floor(now() / 1800000), 'TurboAbonnes: Butuh Kode Email Withdraw', msg);
      }
      return;
    }
    const msg = `Auto tarik saldo TurboAbonnes: langkah withdraw belum selesai (${(scan && (scan.error || scan.notice)) || 'cek Wallet'}).`;
    turboWithdrawState.lastMessage = msg;
    if (now() - turboWithdrawState.lastNoticeAt > 30 * 60 * 1000) { turboWithdrawState.lastNoticeAt = now(); turboLog(msg, 'warn'); }
  } catch (e) {
    turboWithdrawState.lastMessage = `Auto tarik saldo TurboAbonnes error: ${e.message}`;
  } finally {
    turboWithdrawState.inFlight = false;
  }
}

function loopSafe(id = ++runId) {
  const start = () => {
    if (!alive(id)) return;
    if (loopRunning) { setTimeout(start, 500); return; }
    loop(id).catch(async (e) => {
      log(`Error loop: ${e.message}`, 'error');
      STATE.errorCount++;
      consecutiveErrors++;
      STATE.lastError = e.message;
      STATE.phase = 'idle';
      broadcastState();
      if (consecutiveErrors >= 5) {
        STATE.lastError = `Bot dihentikan otomatis setelah ${consecutiveErrors} error beruntun: ${e.message}`;
        notify('prs_too_many_errors_' + now(), 'PR.Social Bot Berhenti', STATE.lastError);
        await stopBot('too_many_errors');
        return;
      }
      if (alive(id)) setTimeout(() => loopSafe(id), 5000);
    });
  };
  start();
}

// ── Satu iterasi PR.Social (non-blocking; hasil waitMs/didWork diteruskan ke orkestrator) ──
async function prsLoopIteration(id) {
  if (!prsEnabled) return { waitMs: 15000 };
  if (prsSessionPausedUntil > now()) {
    return { waitMs: Math.min(prsSessionPausedUntil - now(), 10 * 60 * 1000), reason: 'PR.Social dijeda sementara' };
  }
  // Kuota individual per platform & bucket (profil PR.Social)
  const cfg = bucketConfig();
  const anyEnabled = BUCKETS.some(b => cfg[b].enabled);
  if (!anyEnabled) {
    logThrottled('Tidak ada jenis task yang aktif di pengaturan. Aktifkan minimal satu jenis task.', 30000, 'warn');
    return { waitMs: 15000, reason: 'Tidak ada jenis task PR.Social aktif' };
  }
  if (!hasAnyAvailableSlot()) {
    const info = computeQuotaPause();
    if (info) {
      if (enabledModeKeys().length <= 1) { await enterCooldownPause(info.type, info.until); return { stop: true }; }
      const wait = Math.max(5000, Math.min(info.until - now(), 10 * 60 * 1000));
      return { waitMs: wait, reason: 'Kuota PR.Social penuh' };
    }
    return { waitMs: 15000, reason: 'Menunggu kuota PR.Social' };
  }
  const readyBuckets = BUCKETS.filter(b => hasAnyReadySlotForBucket(b));
  if (readyBuckets.length === 0) {
    const minWait = minPacingWaitMs() || 1000;
    if (minWait > 500) {
      logThrottled(`Jeda antar aksi: ${Math.round(minWait / 1000)} detik.`, 8000);
      return { waitMs: Math.min(minWait, PACE_MAX_MS), reason: 'Jeda antar aksi PR.Social' };
    }
  }

  // 1. PR.Social overview
  if (STATE.phase !== 'clicking_start') STATE.phase = 'clicking_start';
  const prTabId = await ensurePrTab();
  if (!alive(id)) return { stop: true };
  if (!prTabId) return { waitMs: 5000, reason: 'Menunggu tab PR.Social' };

  const ovRes = await prApi('GET', '/api/cabinet/tasks?lang=en&sort=reward&p=1');
  if (!alive(id)) return { stop: true };
  if (ovRes.status === 401 || ovRes.code === 'NO_SESSION' || ovRes.htmlResponse) {
    await handleSessionExpired();
    return { waitMs: prsSessionPausedUntil > now() ? 5 * 60 * 1000 : 1000 };
  }
  if (!ovRes.ok) {
    logThrottled(`Gagal membaca data PR.Social (${ovRes.code || ovRes.status}). Mencoba lagi...`, 15000, 'warn');
    return { waitMs: 5000, reason: 'Gagal baca PR.Social' };
  }
  const overview = ovRes.data || {};
  updateNetworksFromOverview(overview);
  if (overview.today && typeof overview.today.sum === 'number') {
    STATE.prTodayUsd = overview.today.sum;
    STATE.prTodayTasks = Number(overview.today.tasks) || 0;
    STATE.prTodayDate = getLocalDateKey();
  }
  const siteKinds = overview.site_kinds || {};
  broadcastState();
  await refreshRejections(30000);
  if (!alive(id)) return { stop: true };
  await refreshMyTasks(30000);
  if (!alive(id)) return { stop: true };
  // Ringkasan dompet (saldo, total ditarik) dari API Dompet PR.Social — disamakan dengan dashboard.
  await refreshPrWalletSummary(60000);
  if (!alive(id)) return { stop: true };

  if (overview.state && overview.state !== 'ok') {
    if (overview.state === 'restricted') {
      const msg = 'Akun PR.Social berstatus restricted/dibatasi.';
      STATE.errorCount++; STATE.lastError = msg;
      log(msg, 'error');
      notify('prs_restricted_' + now(), 'PR.Social: Akun Dibatasi', msg + ' Mode PR.Social dijeda.');
      if (enabledModeKeys().length <= 1) { await stopBot('restricted'); return { stop: true }; }
      prsSessionPausedUntil = now() + 60 * 60 * 1000;
      return { waitMs: 60000, reason: 'PR.Social restricted' };
    }
    logThrottled(`Halaman PR.Social berstatus "${overview.state}". Menunggu 60 detik...`, 30000, 'warn');
    return { waitMs: 60000, reason: 'PR.Social pause' };
  }

  // 1a. Task in-progress di akun PR.Social
  if (overview.active) {
    if (overview.active.premium) {
      const hp = await handleActivePremium(overview.active, id);
      if (!alive(id)) return { stop: true };
      if (hp === 'session') return { waitMs: 5 * 60 * 1000 };
      if (hp === 'cancel_failed') return { waitMs: 8000, reason: 'Menunggu pembatalan task Premium' };
      return { didWork: true, waitMs: randDelay(1200, 2200) };
    }
    const activeTask = mapActiveTask(overview.active, siteKinds);
    if (activeTask) {
      if (!activeTask.label) activeTask.label = `${activeTask.action} ${platformName(activeTask.platform)}`;
      log(`Ada task in-progress di PR.Social: ${activeTask.label}. Melanjutkan...`, 'warn');
      await processTask(activeTask, null, true, id);
      if (!alive(id)) return { stop: true };
      return { didWork: true, waitMs: randDelay(1500, 3000) };
    }
  }

  // 1a-2b. Task Premium terbuka (jenis sederhana; gagal → skip)
  const premMeta = overview.premium || null;
  if (!overview.active && premMeta && premMeta.visible !== false && premMeta.trusted && !premMeta.paused
      && Number(premMeta.open) > 0 && now() - lastPremiumFeedAt >= PREMIUM_FEED_POLL_MS) {
    lastPremiumFeedAt = now();
    const took = await takeOpenPremiumTask(id);
    if (!alive(id)) return { stop: true };
    if (took === 'session') return { waitMs: 5 * 60 * 1000 };
    if (took === 'done') return { didWork: true, waitMs: randDelay(1500, 2800) };
  }

  // 1a-2. Sinkronisasi riwayat tugas ditolak ("Coba lagi")
  await syncFailedOrders(false);
  if (!alive(id)) return { stop: true };

  // 1b. Preflight login & daftar task
  await ensurePreflights(overview, id);
  if (!alive(id)) return { stop: true };

  const feed = await fetchFeedRows();
  if (!alive(id)) return { stop: true };
  if (!feed || !feed.ok) {
    logThrottled('Gagal mengambil daftar task PR.Social. Mencoba lagi...', 15000, 'warn');
    return { waitMs: 6000, reason: 'Gagal ambil daftar task' };
  }
  if (feed.siteKinds) Object.assign(siteKinds, feed.siteKinds);

  const linked = linkedSetFromOverview({ networks: feed.networks && feed.networks.length ? feed.networks : overview.networks });
  const failedSel = chooseFailedOrderRow({ linked, feed, overview });
  const freshSel = chooseTaskRow(feed.rows || [], { linked, feed, overview });
  let sel = freshSel;
  if (failedSel.status === 'selected') {
    // Prioritas nilai besar (opsional): task baru bernominal besar didahulukan atas antrean "Coba lagi".
    const freshReward = freshSel.status === 'selected' ? (Number(freshSel.row && freshSel.row.reward) || 0) : 0;
    const failedReward = Number(failedSel.row && failedSel.row.reward) || 0;
    const freshHigh = freshSel.status === 'selected' && highValueEnabled && freshReward >= Number(highValueMin || 0);
    const failedHigh = highValueEnabled && failedReward >= Number(highValueMin || 0);
    if (freshHigh && (!failedHigh || freshReward > failedReward)) sel = freshSel;
    else sel = failedSel;
  }
  logHighValueDetection('prs', '', 'task PR.Social', STATE.highValue && STATE.highValue.prs, '$');
  if (sel.status === 'below_min') {
    const waitMs = nextBackoffMs();
    logThrottled(`Task yang memenuhi filter lain berada di bawah reward minimal $${minRewardValue.toFixed(4)} (tertinggi $${sel.highest.toFixed(4)}). Menunggu ${Math.round(waitMs / 1000)} dtk...`, 20000);
    return { waitMs, reason: 'Reward di bawah minimal' };
  }
  if (sel.status === 'none') {
    let waitMs = nextBackoffMs();
    const paceWait = minNetPaceWaitMs();
    if (sel.reasons && sel.reasons.pace > 0 && paceWait > 0) {
      waitMs = Math.min(waitMs, Math.max(1500, paceWait + Math.floor(Math.random() * 1500)));
    }
    logThrottled(`Belum ada task yang bisa diambil (${sel.summary}). Menunggu ${Math.round(waitMs / 1000)} dtk...`, 45000);
    return { waitMs, reason: 'Tidak ada task tersedia' };
  }

  // 2. Start task terpilih
  const row = sel.row;
  const acc = pickAccountFor(overview, row.platform);
  if (sel.retryOrder) {
    const retryNo = Math.min(MAX_FAILED_ORDER_RETRIES, (Number(sel.retryOrder.tries) || 0) + 1);
    const queuedCount = (rejectionTracker.failedOrders || []).filter(e => e && e.state === 'queued').length;
    log(`Mencoba lagi tugas yang ditolak (Coba lagi): ${labelOfRow(row)}${row.target ? ' → ' + row.target : ''} (percobaan ${retryNo}/${MAX_FAILED_ORDER_RETRIES}, antrean ${queuedCount}).`, 'info');
  } else if (sel.retry) {
    const retryNo = Math.min(2, (Number(sel.retry.attempts) || 0) + 1);
    log(`Mencoba ulang task yang sebelumnya ditolak: ${labelOfRow(row)}${row.target ? ' → ' + row.target : ''} (percobaan ke-${retryNo}).`, 'info');
  }
  const rowHigh = highValueEnabled && (Number(row.reward) || 0) >= Number(highValueMin || 0);
  logThrottled(`Memilih task ${labelOfRow(row)} · $${Number(row.reward).toFixed(4)}${rowHigh ? ' · prioritas nilai besar' : ''}${acc ? ` (akun ${acc.username})` : ''}...`, 1000);
  const startRes = await prApi('POST', `/api/tasks/${encodeURIComponent(row.id)}/start`, acc ? { social_account_id: acc.id } : {});
  if (!alive(id)) return { stop: true };
  if (!startRes.ok) {
    if (sel.retryOrder) noteFailedOrderStartError(sel.retryOrder, startRes);
    const handled = await handleStartError(row, startRes);
    if (handled.action === 'stop' || !alive(id)) return { stop: true };
    return { waitMs: sel.retryOrder ? randDelay(1500, 3000) : 2000, reason: 'Start task PR.Social gagal' };
  }
  const task = mapStartTask(row, startRes.data || {}, siteKinds);
  if (!task || !task.id) {
    if (sel.retryOrder) closeFailedOrder(sel.retryOrder.orderId, 'INVALID_START_DATA');
    recordTrapSkip(row.id, 'invalid_start_data');
    await cancelTaskApi(row.id);
    log('Respons start PR.Social tidak valid — task dibatalkan.', 'warn');
    return { didWork: false, waitMs: 1200 };
  }
  resetBackoff();
  consecutiveErrors = 0;
  if (sel.retryOrder) markFailedOrderStarted(sel.retryOrder, task.id);
  else if (sel.retry) markRetryStarted(sel.retry, task.id);
  await processTask(task, row, false, id);
  if (!alive(id)) return { stop: true };
  return { didWork: true, waitMs: randDelay(1500, 2800) };
}

async function loop(id = runId) {
  if (!alive(id) || loopRunning) return;
  loopRunning = true;
  try {
    while (alive(id)) {
      // ── 0. Lisensi wajib valid (dan dicek ulang berkala) ────────────────
      if (!licenseStatus.valid || now() - licenseLastCheckAt >= LICENSE_RECHECK_MS) {
        const lst = await refreshLicenseStatus({ allowNetwork: true });
        if (!alive(id)) break;
        if (!lst.valid) {
          STATE.lastError = lst.reason || 'Lisensi tidak valid.';
          log(`Lisensi tidak valid (${lst.code}): ${STATE.lastError} Bot dihentikan.`, 'error');
          notify('prs_license_' + now(), 'Tuntasin: Lisensi Tidak Valid', lst.reason || 'Masukkan License Key yang valid.');
          await stopBot('license_invalid');
          break;
        }
      }

      // ── 0b. Internet ───────────────────────────────────────────────────
      if (!(await waitForOnline(id))) break;

      // ── 0-aw. Auto tarik saldo untuk semua mode yang aktif ─────────────
      if (prsEnabled) { await maybeAutoWithdraw(id); if (!alive(id)) break; }
      if (foxiEnabled) { await maybeAutoWithdrawFoxi(id); if (!alive(id)) break; }
      if (turboEnabled) { await maybeAutoWithdrawTurbo(id); if (!alive(id)) break; }

      // ── 0a. Jeda istirahat manusiawi berkala (4–16 menit) ──────────────
      await maybeHumanBreak(id);
      if (!alive(id)) break;

      // ── 0a-2. Jam tidur opsional (default 23:00–04:30 WIB) ─────────────
      if (sleepEnabled) {
        const swNow = sleepWindowStatus(now());
        if (swNow && swNow.active) {
          await enterCooldownPause('sleep', swNow.endAt, sleepPauseMessage(swNow));
          break;
        }
      }

      // ── Update check berkala ───────────────────────────────────────────
      if (now() - (Number(cachedUpdateInfo && cachedUpdateInfo.lastCheckedAt) || 0) > 6 * HOUR_MS) {
        checkForUpdate({ reason: 'auto', silent: true }).catch(() => {});
      }

      // ── Orkestrator multi-mode: PR.Social + FoxiGrow + TurboAbonnes ─────
      const modes = enabledModeKeys();
      if (!modes.length) {
        resetModeWaitUntil();
        await sleepAlive(8000, id, 'Menunggu mode aktif');
        continue;
      }
      for (const m of Object.keys(modeWaitUntil)) if (!modes.includes(m)) delete modeWaitUntil[m];
      // Laporan pendapatan Telegram berkala (throttle internal sesuai interval).
      if (telegramCfg.enabled) maybeSendTelegramReport().catch(() => {});
      let didWork = false;
      let minWait = 30000;
      for (let k = 0; k < modes.length && alive(id); k++) {
        const idx = (modeCursor + k) % modes.length;
        const mode = modes[idx];
        // Hormati waitMs masing-masing mode: jangan scan ulang mode yang masih menunggu
        // hanya karena mode lain punya wait lebih pendek (penyebab log berulang).
        const waitLeft = (modeWaitUntil[mode] || 0) - now();
        if (waitLeft > 0) {
          minWait = Math.min(minWait, waitLeft);
          continue;
        }
        if (STATE.phase === 'idle' || STATE.phase === 'paused') STATE.phase = 'idle';
        let res = null;
        try {
          if (mode === 'prs') res = await prsLoopIteration(id);
          else if (mode === 'foxi') res = await foxiLoopIteration(id);
          else if (mode === 'turbo') res = await turboLoopIteration(id);
        } catch (e) {
          logThrottled(`Error mode ${mode}: ${e.message}`, 10000, 'error');
          res = { waitMs: 8000 };
        }
        if (!alive(id)) break;
        res = res || {};
        if (res.stop) { return; }
        if (res.didWork) {
          didWork = true;
          delete modeWaitUntil[mode];
          modeCursor = (idx + 1) % modes.length; // rotasi ke mode berikutnya agar adil
          break;
        }
        if (Number.isFinite(res.waitMs) && res.waitMs > 0) {
          modeWaitUntil[mode] = now() + res.waitMs;
          minWait = Math.min(minWait, res.waitMs);
        }
      }
      if (!alive(id)) break;
      if (didWork) {
        STATE.phase = 'idle';
        broadcastState();
        const wait = 1200 + Math.floor(Math.random() * 1300);
        await sleepAlive(wait, id, 'Jeda singkat antar tugas');
        continue;
      }
      if (modes.length > 1) modeCursor = (modeCursor + 1) % modes.length;
      const waitMs = Math.max(1500, Math.min(minWait, 60000));
      await sleepAlive(waitMs, id, 'Menunggu tugas berikutnya');
    }
  } finally {
    loopRunning = false;
  }
}

// ─── Start / Stop / Boot ─────────────────────────────────────────────────────
async function startBot(opts) {
  if (STATE.running) return { ok: true };
  const lst = await refreshLicenseStatus({ allowNetwork: true });
  if (!lst.valid) {
    STATE.lastError = lst.reason || 'Lisensi belum aktif. Masukkan License Key yang valid.';
    log(`Bot tidak bisa dimulai: ${STATE.lastError}`, 'warn');
    broadcastState();
    return { ok: false, error: STATE.lastError, code: 'license_invalid', license: lst };
  }
  // Mode aktif dipilih lewat switch masing-masing mode (bisa 1, 2, atau ketiganya sekaligus).
  if (!prsEnabled && !foxiEnabled && !turboEnabled) prsEnabled = true;
  await closeTargetTab();
  const myId = ++runId;
  STATE.running = true;
  STATE.phase = 'idle';
  STATE.taskCount = 0;
  STATE.confirmedCount = 0;
  STATE.earnedSessionMicro = 0;
  STATE.errorCount = 0;
  STATE.skippedCount = 0;
  STATE.foxiStats = defaultFoxiStats();
  STATE.foxiLastError = '';
  STATE.turboStats = defaultTurboStats();
  STATE.turboLastError = '';
  STATE.lastError = '';
  prsSessionPausedUntil = 0;
  foxiSessionPausedUntil = 0;
  turboSessionPausedUntil = 0;
  foxiGateUntil = 0;
  foxiMyCache = { at: 0, items: [] };
  foxiCheckin.lastTryAt = 0;
  turboLastHistoryAt = 0;
  turboLikesGateClosed = false;
  turboGateReloadAt = 0;
  turboActionCooldowns = {};
  turboFailedIds = {};
  turboOrphanActiveSince = 0;
  turboWithdrawState.waitingCode = false;
  modeCursor = 0;
  resetModeWaitUntil();
  STATE.pauseType = null;
  STATE.pauseUntil = 0;
  STATE.waitUntilTs = 0;
  STATE.waitReason = '';
  STATE.recheck = { active: false, done: 0, total: 0, currentUser: '', summary: '' };
  STATE.startedAt = now();
  STATE.cancelledByUser = false;
  STATE.currentTask = null;
  STATE.currentTaskMode = '';
  consecutiveErrors = 0;
  idleBackoffStep = 0;
  filterWarned = new Set();
  throttleLogMap.clear();
  nextReadyByType = { follow: 0, like: 0, comment: 0, view: 0, other: 0 };
  nextReadyByPlatform = {};
  lastMyTasksAt = 0;
  lastPremiumFeedAt = 0;
  initHumanBreak(true);
  resetAutoWithdrawEpisode();
  recentGlobalRestrictions = [];
  STATE.platformStatus = {};
  pruneTrapSkips();
  // Mulai ulang manual: buka blokir yang sifatnya menunggu pengguna (login / captcha / verifikasi manual).
  let clearedManualCooldown = false;
  for (const net of Object.keys(platformCooldownUntil)) {
    const reason = platformCooldownReason[net];
    if (reason === 'needs_login' || reason === 'manual') {
      delete platformCooldownUntil[net];
      delete platformCooldownReason[net];
      clearedManualCooldown = true;
    }
  }
  if (clearedManualCooldown) {
    await put({ platformCooldowns: platformCooldownUntil }).catch(() => {});
  }

  try { await chrome.alarms.clear('resume_pause'); } catch {}
  ensureKeepAlive();
  const swStart = sleepWindowStatus(now());
  if (swStart && swStart.active) {
    const sleepMsg = `Bot dimulai saat jam tidur (${swStart.start}–${swStart.end} WIB) — otomatis lanjut pkl ${formatWibTime(swStart.endAt)} WIB.`;
    if (foxiEnabled && enabledModeKeys().length === 1) foxiLog(sleepMsg, 'info');
    else if (turboEnabled && enabledModeKeys().length === 1) turboLog(sleepMsg, 'info');
    else log(sleepMsg, 'info');
    await enterCooldownPause('sleep', swStart.endAt, sleepPauseMessage(swStart));
    return { ok: true, license: licenseStatus, sleeping: true };
  }
  updateBadge();
  const activeList = enabledModeKeys();
  if (prsEnabled) log(`Bot PR.Social dimulai. Mode aktif: ${activeList.map(m => m === 'prs' ? 'PR.Social' : m === 'foxi' ? 'FoxiGrow' : 'TurboAbonnes').join(' + ')}.`);
  if (fastModeEnabled) log('Mode cepat aktif: pagu like/view naik dalam batas aman + istirahat manusiawi 2-4 mnt (follow & komentar tetap).', 'info');
  if (foxiEnabled) foxiLog('Bot FoxiGrow dimulai.');
  if (turboEnabled) turboLog('Bot TurboAbonnes dimulai.');
  broadcastState();
  await put({ botState: sanitizedState() }).catch(() => {});
  loopSafe(myId);
  if (foxiEnabled) { foxiRefreshWallet({ force: true }).then(() => broadcastState()).catch(() => {}); }
  if (turboEnabled) { turboRefreshWallet({ force: true }).then(() => broadcastState()).catch(() => {}); }
  if (telegramCfg.enabled) {
    if (telegramTimer) clearTimeout(telegramTimer);
    telegramTimer = setTimeout(() => {
      telegramTimer = null;
      maybeSendTelegramReport({ refresh: true }).catch(() => {});
    }, 9000);
  }
  return { ok: true, license: licenseStatus };
}

async function stopBot(reason = 'manual') {
  runId++;
  STATE.running = false;
  STATE.phase = 'idle';
  STATE.pauseType = null;
  STATE.pauseUntil = 0;
  STATE.waitUntilTs = 0;
  STATE.waitReason = '';
  STATE.cancelledByUser = true;
  STATE.currentTask = null;
  STATE.currentTaskMode = '';
  if (telegramTimer) { clearTimeout(telegramTimer); telegramTimer = null; }
  try { await chrome.alarms.clear('resume_pause'); } catch {}
  if (reason !== 'rate_limit' && reason !== 'needs_login') {
    // badge diurus updateBadge
  }
  log(`Bot dihentikan (${reason}).`);
  await closeTargetTab();
  updateBadge();
  broadcastState();
  await put({ botState: sanitizedState() }).catch(() => {});
}

function ensureKeepAlive() {
  if (keepAliveTimer) return;
  keepAliveTimer = setInterval(() => {
    if (!STATE.running) return;
    try { chrome.runtime.getPlatformInfo(() => {}); } catch {}
  }, 20000);
}

// ─── Event Listeners ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !msg.type) return;
  switch (msg.type) {
    case 'START_BOT':
      startBot(msg).then(r => reply(r || { ok: true })).catch(e => reply({ ok: false, err: e.message }));
      return true;

    case 'STOP_BOT':
      stopBot('manual').then(() => reply({ ok: true })).catch(e => reply({ ok: false, err: e.message }));
      return true;

    case 'GET_LICENSE':
      bootReady.then(async () => {
        if (!licenseLastCheckAt || now() - licenseLastCheckAt > 5000) {
          await refreshLicenseStatus({ allowNetwork: true });
        }
        reply({ ok: true, license: licenseStatus });
      }).catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'ACTIVATE_LICENSE':
      bootReady.then(() => activateLicenseInSw(msg.token || ''))
        .then(r => reply(r))
        .catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'OPEN_LICENSE_PAGE':
      chrome.tabs.create({ url: chrome.runtime.getURL('license.html') });
      reply({ ok: true });
      return false;

    case 'GET_STATE':
      bootReady.then(() => {
        if (STATE.running && STATE.phase === 'paused' && STATE.pauseUntil > 0 && now() >= STATE.pauseUntil) {
          resumeFromPause().then(() => reply({ ok: true, state: sanitizedState() }));
        } else {
          reply({ ok: true, state: sanitizedState() });
        }
      });
      return true;

    case 'REFRESH_PRS_DATA':
      bootReady.then(async () => {
        lastMyTasksAt = 0;
        lastPrWalletAt = 0;
        await refreshMyTasks(0);
        await refreshPrWalletSummary(0);
        broadcastState();
        reply({
          ok: true,
          state: sanitizedState(),
          wallet: {
            balanceUsd: STATE.prBalanceUsd, withdrawnUsd: STATE.prWithdrawnUsd, withdrawnCount: STATE.prWithdrawnCount,
            earnedTotal: STATE.prTotalUsd, withdrawPendingUsd: STATE.prWithdrawPendingUsd, error: STATE.prWalletError || '',
          },
        });
      }).catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'REFRESH_FOXI_DATA':
      bootReady.then(async () => {
        const w = await foxiRefreshWallet({ force: !!msg.force });
        try { await foxiRefreshCheckin({ force: true }); } catch {}
        return w;
      })
        .then(w => { broadcastState(); reply({ ok: !!(w && w.ok), wallet: w, checkin: foxiCheckin, error: (w && w.error) || '' }); })
        .catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'REFRESH_TURBO_DATA':
      bootReady.then(async () => {
        const w = await turboRefreshWallet({ force: true });
        let scan = null;
        const tabId = await turboEnsureTasksTab();
        if (tabId) {
          await sleep(350);
          scan = await turboRunOp(tabId, 'scan');
          if (scan && scan.ok) applyTurboSummaryFromScan(scan);
          if (scan && scan.login) {
            handleTurboLoginNeeded();
            if (!STATE.running && turboTabOwned && turboTabId != null) {
              try { await chrome.tabs.remove(turboTabId); } catch {}
              turboTabId = null; turboTabOwned = false;
            }
          }
        }
        broadcastState();
        reply({ ok: !!(w && w.ok) || !!(scan && scan.ok), wallet: w, summary: turboSummary, error: (w && w.error) || (scan && scan.error) || '' });
      }).catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'SET_SETTINGS':
      bootReady.then(() => saveSettings(msg.settings || {}))
        .then(s => reply({ ok: true, settings: s }))
        .catch(e => reply({ ok: false, err: e.message }));
      return true;

    case 'GET_SETTINGS':
      bootReady.then(() => {
        const snap = captureActiveModeProfile();
        reply({
          ok: true,
          settings: currentSettingsSnapshot(),
          profiles: {
            prs: cloneJson(modeProfiles.prs || snap),
            foxi: cloneJson(modeProfiles.foxi || modeProfiles.prs || snap),
            turbo: cloneJson(modeProfiles.turbo || modeProfiles.prs || snap),
          },
          prsEnabled, foxiEnabled, turboEnabled,
          enabledModes: enabledModeKeys(),
          activeMode: 'prs',
          absMax: ABS_MAX_PER_HOUR,
          absMinDay: ABS_MIN_PER_DAY,
          absMaxDay: ABS_MAX_PER_DAY,
        });
      });
      return true;

    case 'GET_MONITOR':
      bootReady.then(() => reply({ ok: true, enabled: monitorPushEnabled, token: monitorToken }));
      return true;

    case 'SET_MONITOR':
      bootReady.then(async () => {
        monitorPushEnabled = !!msg.enabled;
        await put({ monitorPushEnabled });
        ensureMonitorCommandPolling();
        reply({ ok: true, enabled: monitorPushEnabled });
      });
      return true;

    case 'GET_TELEGRAM':
      bootReady.then(() => reply(telegramView())).catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'SET_TELEGRAM':
      bootReady.then(async () => {
        const patch = {};
        if (typeof msg.enabled === 'boolean') patch.telegramEnabled = msg.enabled;
        if (typeof msg.chatId === 'string') patch.telegramChatId = msg.chatId.trim();
        if (msg.intervalMin !== undefined) {
          const n = Number(msg.intervalMin);
          patch.telegramIntervalMin = Math.max(5, Math.min(1440, Number.isFinite(n) && n > 0 ? Math.round(n) : 60));
        }
        if (typeof msg.events === 'boolean') patch.telegramEvents = msg.events;
        if (typeof msg.token === 'string' && msg.token.trim()) patch.telegramToken = msg.token.trim();
        if (msg.clearToken === true) patch.telegramToken = '';
        if (Object.keys(patch).length) await put(patch);
        const cur = await chrome.storage.local.get(TELEGRAM_STORAGE_KEYS);
        await loadTelegramFileConfig();
        resolveTelegramConfig(cur || {});
        reply(telegramView());
      }).catch(e => reply({ ok: false, error: e.message }));
      return true;

    case 'TEST_TELEGRAM':
      bootReady.then(async () => {
        const r = await maybeSendTelegramReport({ manual: true, refresh: true, title: 'Laporan Uji' });
        reply({ ...telegramView(), ok: !!(r && r.ok), error: (r && r.error) || '' });
      }).catch(e => reply({ ...telegramView(), ok: false, error: e.message }));
      return true;

    case 'IG_TAB_HELLO':
      reply(Boolean(STATE.running && sender.tab?.id && sender.tab.id === STATE.targetTabId && STATE.currentTask && STATE.currentTask.platform === 'instagram'));
      return false;

    case 'IG_LIMIT_DETECTED':
      if (STATE.running && sender.tab?.id && sender.tab.id === STATE.targetTabId) {
        const activeId = STATE.currentTask ? STATE.currentTask.id : '';
        handlePlatformRateLimit('instagram', 'Try Again Later', activeId);
      }
      return false;

    case 'CLEAR_LOGS':
      STATE.logs = [];
      put({ logs: [] }).catch(() => {});
      broadcastState();
      reply({ ok: true });
      return false;

    case 'GET_DEV_LOGS':
      bootReady.then(() => reply({ ok: true, devLogsByDate }));
      return true;

    case 'CLEAR_DEV_LOGS':
      if (msg.date && devLogsByDate[msg.date]) delete devLogsByDate[msg.date];
      else if (!msg.date) devLogsByDate = {};
      put({ devLogsByDate }).catch(() => {});
      reply({ ok: true, devLogsByDate });
      return false;

    case 'OPEN_DASHBOARD':
      chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
      reply({ ok: true });
      return false;

    case 'CHECK_UPDATE': {
      bootReady
        .then(() => checkForUpdate({ reason: 'manual' }))
        .then(update => reply({ ok: true, update }))
        .catch(e => reply({ ok: false, error: e.message, update: makeUpdateError(e.message) }));
      return true;
    }

    case 'GET_UPDATE_DOWNLOAD': {
      bootReady
        .then(() => getUpdateDownloadInfo())
        .then(info => reply(info))
        .catch(e => reply({ ok: false, error: e.message }));
      return true;
    }

    case 'DISMISS_UPDATE':
      bootReady.then(() => {
        dismissUpdate(msg.version || (cachedUpdateInfo && cachedUpdateInfo.latestVersion) || '');
        reply({ ok: true });
      });
      return true;
  }
});

// Rekam status HTTP / error navigasi main_frame tab target (untuk skip cepat link invalid / 403 / 404).
if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      if (details.type !== 'main_frame') return;
      if (details.tabId == null || details.tabId < 0) return;
      if (!STATE.currentTask) return;
      if (STATE.targetTabId && details.tabId !== STATE.targetTabId) return;
      const prev = targetNavStatus.get(details.tabId) || {};
      targetNavStatus.set(details.tabId, {
        ...prev,
        status: Number(details.statusCode) || 0,
        url: details.url || prev.url || '',
        at: now(),
      });
    },
    { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }
  );
  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      if (details.type !== 'main_frame') return;
      if (details.tabId == null || details.tabId < 0) return;
      if (!STATE.currentTask) return;
      if (STATE.targetTabId && details.tabId !== STATE.targetTabId) return;
      const prev = targetNavStatus.get(details.tabId) || {};
      targetNavStatus.set(details.tabId, {
        ...prev,
        error: String(details.error || ''),
        url: details.url || prev.url || '',
        at: now(),
      });
    },
    { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }
  );
}

// Deteksi HTTP limit Instagram dari network tab target
if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      if (!STATE.running) return;
      if (details.tabId !== STATE.targetTabId) return;
      if (details.statusCode === 403 || details.statusCode === 429) {
        const activeId = STATE.currentTask ? STATE.currentTask.id : '';
        log(`Network limit terdeteksi: HTTP ${details.statusCode} pada ${details.url}`, 'warn');
        handlePlatformRateLimit('instagram', `HTTP ${details.statusCode}`, activeId);
      }
    },
    {
      urls: [
        'https://www.instagram.com/api/v1/*friendships*',
        'https://instagram.com/api/v1/*friendships*',
      ],
    }
  );
}

// Deteksi HTTP 429 (rate limit API) dari jaringan apa pun di tab target bot.
const API_429_RULES = [
  { rx: /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/i\/api\//i, platform: 'twitter' },
  { rx: /^https:\/\/api\.(?:x|twitter)\.com\//i, platform: 'twitter' },
  { rx: /^https:\/\/(?:www\.)?tiktok\.com\/api\//i, platform: 'tiktok' },
  { rx: /^https:\/\/(?:www\.|i\.)?instagram\.com\/(?:api|graphql)\//i, platform: 'instagram' },
  { rx: /^https:\/\/(?:www\.)?youtube\.com\/(?:youtubei|api)\//i, platform: 'youtube' },
  { rx: /^https:\/\/api\.github\.com\//i, platform: 'github' },
  { rx: /^https:\/\/(?:discord\.com|discordapp\.com)\/api\//i, platform: 'discord' },
  { rx: /^https:\/\/(?:[^/]+\.)?mastodon\.social\/api\//i, platform: 'mastodon' },
  { rx: /^https:\/\/(?:www\.)?pinterest\.com\/resource\//i, platform: 'pinterest' },
  { rx: /^https:\/\/(?:www\.|graph\.)?facebook\.com\/(?:api|v\d+\.\d+)\//i, platform: 'facebook' },
  { rx: /^https:\/\/(?:www\.)?threads\.(?:net|com)\/api\//i, platform: 'threads' },
  { rx: /^https:\/\/(?:www\.)?reddit\.com\/svc\//i, platform: 'reddit' },
  { rx: /^https:\/\/(?:www\.)?linkedin\.com\/voyager\/api\//i, platform: 'linkedin' },
  { rx: /^https:\/\/api\.(?:max\.ru|oneme\.ru)\//i, platform: 'max' },
];
const API_429_URLS = [
  'https://x.com/i/api/*', 'https://twitter.com/i/api/*', 'https://api.x.com/*', 'https://api.twitter.com/*',
  'https://www.tiktok.com/api/*', 'https://tiktok.com/api/*',
  'https://www.instagram.com/api/*', 'https://instagram.com/api/*', 'https://www.instagram.com/graphql/*', 'https://i.instagram.com/api/*',
  'https://www.youtube.com/youtubei/*', 'https://www.youtube.com/api/*',
  'https://api.github.com/*',
  'https://discord.com/api/*', 'https://discordapp.com/api/*',
  'https://mastodon.social/api/*',
  'https://www.pinterest.com/resource/*',
  'https://www.facebook.com/api/*', 'https://graph.facebook.com/*',
  'https://www.threads.net/api/*', 'https://www.threads.com/api/*',
  'https://www.reddit.com/svc/*', 'https://www.linkedin.com/voyager/api/*',
  'https://api.max.ru/*', 'https://api.oneme.ru/*',
];
function restrictionPlatformForApiUrl(url) {
  const u = String(url || '');
  for (const rule of API_429_RULES) {
    if (rule.rx.test(u)) return rule.platform;
  }
  return '';
}
if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      if (!STATE.running || details.statusCode !== 429) return;
      if (details.tabId !== STATE.targetTabId) return;
      const platform = restrictionPlatformForApiUrl(details.url);
      if (!platform) return;
      if ((platformCooldownUntil[platform] || 0) > now() + 5000) return;
      const activeId = STATE.currentTask ? STATE.currentTask.id : '';
      log(`HTTP 429 dari API ${platformName(platform)} terdeteksi — menjeda platform.`, 'warn');
      handlePlatformRateLimit(platform, 'HTTP 429 (API rate limit)', activeId, null);
    },
    { urls: API_429_URLS, types: ['xmlhttprequest', 'main_frame', 'sub_frame', 'other'] }
  );
}

chrome.tabs.onCreated.addListener((tab) => {
  try {
    if (!tab || tab.id == null || !STATE.targetTabId || !STATE.currentTask) return;
    if (tab.id === STATE.targetTabId) return;
    if (tab.openerTabId === STATE.targetTabId || taskExtraTabIds.has(tab.openerTabId)) {
      taskExtraTabIds.add(tab.id);
    }
  } catch {}
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === STATE.prTabId) {
    STATE.prTabId = null;
  }
  if (tabId === STATE.targetTabId) {
    STATE.targetTabId = null;
  }
  if (taskExtraTabIds.has(tabId)) taskExtraTabIds.delete(tabId);
  targetNavStatus.delete(tabId);
});

// Instalasi baru: otomatis buka halaman aktivasi lisensi bila belum ada lisensi valid.
chrome.runtime.onInstalled.addListener((details) => {
  if (!details || details.reason !== 'install') return;
  bootReady.then(() => {
    if (!licenseStatus.valid) {
      try { chrome.tabs.create({ url: chrome.runtime.getURL('license.html?welcome=1') }); } catch {}
    }
  }).catch(() => {});
});

chrome.alarms.create('watchdog', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  // Polling perintah panel kontrol lokal juga saat bot berhenti (service worker dibangunkan alarm).
  if (alarm && alarm.name === 'monitor-cmd') {
    await bootReady;
    await pollMonitorCommand();
  }
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  await bootReady;
  if (!alarm) return;
  if (alarm.name === 'resume-follow') {
    STATE.igFollowLimitUntil = 0;
    STATE.followCooldownReason = null;
    delete platformCooldownUntil.instagram;
    delete platformCooldownReason.instagram;
    await put({ followCooldownUntil: 0, followCooldownReason: null, platformCooldowns: platformCooldownUntil }).catch(() => {});
    log('Cooldown Follow Instagram selesai. Task IG aktif kembali.');
    broadcastState();
    return;
  }
  if (!STATE.running) return;
  if (alarm.name === 'resume_pause') {
    if (STATE.phase === 'paused') {
      if (now() >= STATE.pauseUntil) await resumeFromPause();
      else {
        try { chrome.alarms.create('resume_pause', { when: STATE.pauseUntil }); } catch {}
      }
    }
    return;
  }
  if (alarm.name === 'watchdog') {
    if (STATE.phase === 'paused') {
      if (STATE.pauseUntil > 0 && now() >= STATE.pauseUntil) await resumeFromPause();
      else {
        try {
          const existing = await chrome.alarms.get('resume_pause');
          if (!existing) chrome.alarms.create('resume_pause', { when: STATE.pauseUntil });
        } catch {}
      }
      return;
    }
    if (!loopRunning) {
      log('Watchdog: loop terhenti, memulai ulang...', 'warn');
      loopSafe(++runId);
    }
  }
});

// ─── Boot: restore state & pengaturan ────────────────────────────────────────
const bootReady = chrome.storage.local.get([
  'engineState', 'settings', 'actionHistory', 'igActionHistory',
  'earningHistory', 'earnedTotalMicro', 'foxiEarnedTotalMicro', 'turboEarnedTotalMicro', 'logs', 'devLogsByDate',
  'monitorPushEnabled', 'monitorToken', 'followCooldownUntil', 'followCooldownReason',
  'platformCooldowns', 'platformRestrictionLog', 'platformSlowdownUntil', 'netPaceUntil', 'humanBreak', 'nextReadyByPlatform',
  'apiPauses', 'actionBreakerUntil', 'pendingReview', 'trapSkips', 'premiumSkipped', 'prSync', 'updateCache', 'rejectionTracker', 'autoWithdrawState',
  'lastRunVersion',
  'foxiState', 'foxiWallet', 'foxiReddit', 'foxiCheckin', 'foxiRetryState', 'turboWallet', 'turboSummary', 'turboActiveTask', 'turboRetryState', 'turboHistoryTried',
  ...TELEGRAM_STORAGE_KEYS,
]).then(async (stored) => {
  const {
    engineState, settings, actionHistory: savedActionHistory, igActionHistory: savedIgHistory,
    earningHistory: savedEarningHistory, earnedTotalMicro: savedEarnedTotal, foxiEarnedTotalMicro: savedFoxiEarnedTotal,
    turboEarnedTotalMicro: savedTurboEarnedTotal,
    logs: savedLogs, devLogsByDate: savedDevLogs,
    monitorPushEnabled: savedPush, monitorToken: savedToken,
    followCooldownUntil: savedFcUntil, followCooldownReason: savedFcReason,
    platformCooldowns: savedPlatformCooldowns,
    platformRestrictionLog: savedPlatformRestrictionLog, platformSlowdownUntil: savedPlatformSlowdownUntil,
    netPaceUntil: savedNetPaceUntil, humanBreak: savedHumanBreak, nextReadyByPlatform: savedNextReadyByPlatform,
    apiPauses: savedApiPauses, actionBreakerUntil: savedActionBreakerUntil,
    pendingReview: savedPendingReview, trapSkips: savedTrapSkips, premiumSkipped: savedPremiumSkipped, prSync: savedPrSync,
    updateCache: savedUpdateCache, rejectionTracker: savedRejectionTracker, autoWithdrawState: savedAutoWithdrawState,
    foxiState: savedFoxiState, foxiWallet: savedFoxiWallet, foxiReddit: savedFoxiReddit,
    foxiCheckin: savedFoxiCheckin, foxiRetryState: savedFoxiRetryState,
    turboWallet: savedTurboWallet, turboSummary: savedTurboSummary, turboActiveTask: savedTurboActiveTask,
    turboRetryState: savedTurboRetryState, turboHistoryTried: savedTurboHistoryTried,
  } = stored || {};

  // Lisensi diperiksa sebelum memulihkan bot yang sedang berjalan.
  await refreshLicenseStatus({ allowNetwork: true });

  // Konfigurasi Telegram: telegram-config.json (ignored) sebagai default, nilai tersimpan menimpa.
  await loadTelegramFileConfig();
  const tgStored = {};
  for (const k of TELEGRAM_STORAGE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(stored || {}, k)) tgStored[k] = stored[k];
  }
  resolveTelegramConfig(tgStored);
  lastTelegramReportAt = Number(tgStored.lastTelegramReportAt) || 0;

  updateBadge();

  // migrasi action history lama (IG-only) ke actionHistory baru
  if (Array.isArray(savedActionHistory)) {
    actionHistory = savedActionHistory;
    pruneActionHistory();
  } else if (Array.isArray(savedIgHistory)) {
    const cutoff = now() - DAY_MS;
    actionHistory = savedIgHistory
      .filter(e => e && typeof e.t === 'number' && e.t >= cutoff && ['follow', 'like', 'comment'].includes(e.type))
      .map(e => ({ t: e.t, type: e.type, platform: 'instagram', action: e.type }));
    put({ actionHistory }).catch(() => {});
  } else {
    actionHistory = [];
  }

  if (Array.isArray(savedEarningHistory)) {
    const cutoff = now() - 7 * DAY_MS;
    earningHistory = savedEarningHistory.filter(e => e && e.at >= cutoff && e.micro > 0);
  }
  if (typeof savedEarnedTotal === 'number' && Number.isFinite(savedEarnedTotal) && savedEarnedTotal >= 0) {
    earnedTotalMicro = savedEarnedTotal;
  } else if (earningHistory.length > 0) {
    earnedTotalMicro = earningHistory.filter(e => (e.mode || 'prs') === 'prs').reduce((s, e) => s + (e.micro || 0), 0);
  }
  if (typeof savedFoxiEarnedTotal === 'number' && Number.isFinite(savedFoxiEarnedTotal) && savedFoxiEarnedTotal >= 0) {
    foxiEarnedTotalMicro = savedFoxiEarnedTotal;
  } else if (earningHistory.length > 0) {
    foxiEarnedTotalMicro = earningHistory.filter(e => e.mode === 'foxi').reduce((s, e) => s + (e.micro || 0), 0);
  }
  if (typeof savedTurboEarnedTotal === 'number' && Number.isFinite(savedTurboEarnedTotal) && savedTurboEarnedTotal >= 0) {
    turboEarnedTotalMicro = savedTurboEarnedTotal;
  } else if (earningHistory.length > 0) {
    turboEarnedTotalMicro = earningHistory.filter(e => e.mode === 'turbo').reduce((s, e) => s + (e.micro || 0), 0);
  }

  if (savedLogs && Array.isArray(savedLogs)) {
    const bootMsgs = STATE.logs.slice();
    STATE.logs = [...bootMsgs, ...savedLogs].slice(0, 80);
  }
  if (savedDevLogs && typeof savedDevLogs === 'object') {
    const merged = { ...savedDevLogs };
    for (const [k, arr] of Object.entries(devLogsByDate)) {
      if (Array.isArray(arr) && arr.length > 0) {
        merged[k] = [...arr, ...(Array.isArray(merged[k]) ? merged[k] : [])].slice(0, MAX_DEV_LOGS_PER_DAY);
      }
    }
    devLogsByDate = pruneDevLogs(merged);
  }

  monitorPushEnabled = savedPush === true;
  if (savedToken && typeof savedToken === 'string') monitorToken = savedToken;
  else {
    monitorToken = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2));
    put({ monitorToken }).catch(() => {});
  }
  try { ensureMonitorCommandPolling(); } catch {}

  if (Array.isArray(savedPendingReview)) {
    const cutoff = now() - 3 * DAY_MS;
    STATE.pendingReview = savedPendingReview.filter(p => p && (Number(p.at) || 0) >= cutoff).slice(0, 2000);
  }
  if (savedTrapSkips && typeof savedTrapSkips === 'object') {
    for (const [k, v] of Object.entries(savedTrapSkips)) {
      if (v && typeof v === 'object' && typeof v.until === 'number' && v.until > now()) {
        trapSkips[k] = { count: Math.max(1, Number(v.count) || 1), until: v.until, reason: String(v.reason || '') };
      }
    }
  }
  if (savedPremiumSkipped && typeof savedPremiumSkipped === 'object') {
    for (const [k, v] of Object.entries(savedPremiumSkipped)) {
      if (v && typeof v === 'object' && Number(v.until) > now()) {
        premiumSkipped[k] = { until: Number(v.until), reason: String(v.reason || '') };
      }
    }
  }
  if (savedPrSync && typeof savedPrSync === 'object') {
    if (typeof savedPrSync.total === 'number' && Number.isFinite(savedPrSync.total)) STATE.prTotalUsd = savedPrSync.total;
    if (savedPrSync.counts && typeof savedPrSync.counts === 'object') STATE.prCounts = savedPrSync.counts;
    if (typeof savedPrSync.at === 'number') STATE.prSyncAt = savedPrSync.at;
    if (typeof savedPrSync.balance === 'number' && Number.isFinite(savedPrSync.balance)) STATE.prBalanceUsd = savedPrSync.balance;
    if (typeof savedPrSync.withdrawn === 'number' && Number.isFinite(savedPrSync.withdrawn)) STATE.prWithdrawnUsd = savedPrSync.withdrawn;
    STATE.prWithdrawnCount = Math.max(0, Number(savedPrSync.withdrawnCount) || 0);
    STATE.prWithdrawPendingUsd = Math.max(0, Number(savedPrSync.withdrawPending) || 0);
    STATE.prWithdrawPendingCount = Math.max(0, Number(savedPrSync.withdrawPendingCount) || 0);
    STATE.prSavedPaymentCount = Math.max(0, Number(savedPrSync.savedPaymentCount) || 0);
    STATE.prWalletAt = Number(savedPrSync.walletAt) || 0;
    STATE.prWalletError = String(savedPrSync.walletError || '');
    const todayKey = getLocalDateKey();
    if (savedPrSync.date === todayKey && typeof savedPrSync.today === 'number' && Number.isFinite(savedPrSync.today)) {
      STATE.prTodayDate = todayKey;
      STATE.prTodayUsd = savedPrSync.today;
      STATE.prTodayTasks = Number(savedPrSync.todayTasks) || 0;
    } else {
      STATE.prTodayDate = todayKey;
      STATE.prTodayUsd = null;
      STATE.prTodayTasks = 0;
    }
  }

  if (savedUpdateCache && typeof savedUpdateCache === 'object') {
    cachedUpdateInfo = { ...savedUpdateCache };
    updateDismissedVersion = String(savedUpdateCache.dismissedVersion || '');
    if (!cachedUpdateInfo.repo) {
      cachedUpdateInfo.repo = updateRepoPath(updateConfig);
      cachedUpdateInfo.branch = updateConfig.branch || 'main';
    }
  }
  if (savedRejectionTracker && typeof savedRejectionTracker === 'object') {
    rejectionTracker = {
      notificationBaselineReady: !!savedRejectionTracker.notificationBaselineReady,
      rejectedBaselineReady: !!savedRejectionTracker.rejectedBaselineReady,
      lastNotificationId: Number(savedRejectionTracker.lastNotificationId) || 0,
      seenRejectedIds: Array.isArray(savedRejectionTracker.seenRejectedIds)
        ? savedRejectionTracker.seenRejectedIds.map(String).slice(-400) : [],
      retryTargets: Array.isArray(savedRejectionTracker.retryTargets)
        ? savedRejectionTracker.retryTargets.filter(rt => rt && rt.platform && rt.action && rt.target).slice(-80) : [],
      failedOrders: Array.isArray(savedRejectionTracker.failedOrders)
        ? savedRejectionTracker.failedOrders.filter(e => e && e.orderId && e.platform && e.action).map(e => ({
            orderId: String(e.orderId || ''), platform: String(e.platform || ''), action: String(e.action || ''),
            target: String(e.target || ''), targetUrl: String(e.targetUrl || ''), label: String(e.label || ''),
            reward: Number(e.reward) || 0, account: String(e.account || ''),
            rejectedAt: Number(e.rejectedAt) || 0, serverAttempts: Number(e.serverAttempts) || 0,
            tries: Number(e.tries) || 0, state: String(e.state || 'queued'),
            startedAt: Number(e.startedAt) || 0, lastTryAt: Number(e.lastTryAt) || 0,
            reason: String(e.reason || '').slice(0, 220),
            closedReason: String(e.closedReason || '').slice(0, 220),
          })).slice(0, 1500) : [],
      failedSyncAt: Number(savedRejectionTracker.failedSyncAt) || 0,
      lastReason: savedRejectionTracker.lastReason && typeof savedRejectionTracker.lastReason === 'object'
        ? savedRejectionTracker.lastReason : null,
    };
  }
  autoWithdrawState = sanitizeAutoWithdrawState(savedAutoWithdrawState);
  if (savedFoxiWallet && typeof savedFoxiWallet === 'object') {
    foxiWallet = { ...defaultFoxiWallet(), ...savedFoxiWallet, lastTryAt: 0 };
    foxiWallet.rewards = Array.isArray(foxiWallet.rewards) ? foxiWallet.rewards : [];
    foxiWallet.withdrawals = Array.isArray(foxiWallet.withdrawals) ? foxiWallet.withdrawals : [];
    foxiWallet.history = Array.isArray(foxiWallet.history) ? foxiWallet.history : [];
    if (!foxiWallet.fetchedAt || foxiWallet.fetchedAt > now() + 60000) { foxiWallet.fetchedAt = 0; foxiWallet.ok = false; }
  }
  if (savedFoxiReddit && typeof savedFoxiReddit === 'object') {
    foxiReddit = { ...defaultFoxiReddit(), ...savedFoxiReddit };
    if (!foxiReddit.fetchedAt || foxiReddit.fetchedAt > now() + 60000) { foxiReddit = defaultFoxiReddit(); }
  }
  if (savedFoxiCheckin && typeof savedFoxiCheckin === 'object') {
    const saved = normalizeFoxiCheckin(savedFoxiCheckin);
    const fresh = Number(savedFoxiCheckin.fetchedAt) > 0 && Number(savedFoxiCheckin.fetchedAt) <= now() + 60000
      && (now() - Number(savedFoxiCheckin.fetchedAt) < 24 * 60 * 60 * 1000);
    foxiCheckin = fresh ? { ...saved, fetchedAt: Number(savedFoxiCheckin.fetchedAt), lastTryAt: 0 } : { ...foxiCheckin, lastTryAt: 0 };
  }
  if (savedFoxiRetryState && typeof savedFoxiRetryState === 'object') {
    for (const [k, v] of Object.entries(savedFoxiRetryState)) {
      if (v && typeof v === 'object' && Number(v.lastAt) > now() - 2 * DAY_MS) {
        foxiRetryState[k] = { attempts: Math.max(1, Number(v.attempts) || 1), nextAt: Number(v.nextAt) || 0, lastAt: Number(v.lastAt) || 0, reason: String(v.reason || '').slice(0, 120) };
      }
    }
  }
  if (savedTurboRetryState && typeof savedTurboRetryState === 'object') {
    for (const [k, v] of Object.entries(savedTurboRetryState)) {
      if (v && typeof v === 'object' && Number(v.lastAt) > now() - 2 * DAY_MS) {
        turboRetryState[k] = { attempts: Math.max(1, Number(v.attempts) || 1), nextAt: Number(v.nextAt) || 0, lastAt: Number(v.lastAt) || 0, reason: String(v.reason || '').slice(0, 120) };
      }
    }
  }
  if (savedTurboHistoryTried && typeof savedTurboHistoryTried === 'object') {
    for (const [k, at] of Object.entries(savedTurboHistoryTried)) {
      if (Number(at) > now() - 2 * DAY_MS) turboHistoryTried[k] = Number(at);
    }
  }
  if (savedTurboWallet && typeof savedTurboWallet === 'object') {
    turboWallet = { ...defaultTurboWallet(), ...savedTurboWallet, lastTryAt: 0 };
    turboWallet.history = Array.isArray(turboWallet.history) ? turboWallet.history : [];
    if (!turboWallet.fetchedAt || turboWallet.fetchedAt > now() + 60000) { turboWallet = defaultTurboWallet(); }
  }
  if (savedTurboSummary && typeof savedTurboSummary === 'object') {
    turboSummary = { ...defaultTurboSummary(), ...savedTurboSummary, lastTryAt: 0 };
    if (!turboSummary.fetchedAt || turboSummary.fetchedAt > now() + 60000) { turboSummary = defaultTurboSummary(); }
  }
  if (savedTurboActiveTask && typeof savedTurboActiveTask === 'object' && savedTurboActiveTask.id != null && Number(savedTurboActiveTask.at) > now() - 30 * 60 * 1000) {
    turboActiveTaskId = savedTurboActiveTask.id;
  }
  if (savedFoxiState && typeof savedFoxiState === 'object') {
    foxiGateUntil = Number(savedFoxiState.gateUntil) || 0;
    if (Array.isArray(savedFoxiState.captchaLog)) {
      foxiCaptchaLog = savedFoxiState.captchaLog.map(Number).filter(t => Number.isFinite(t) && now() - t < 12 * HOUR_MS).slice(-12);
    }
    // Sejak v2.29.1 jeda captcha selalu tersimpan di gateUntil; tidak ada lagi pemulihan otomatis
    // dari captchaLog (agar jeda lama bisa dilepas setelah logika skip quest pemicu captcha aktif).
    if (savedFoxiState.typePauses && typeof savedFoxiState.typePauses === 'object') {
      for (const [k, v] of Object.entries(savedFoxiState.typePauses)) if (Number(v) > now()) foxiTypePauses[k] = Number(v);
    }
    if (savedFoxiState.doneIds && typeof savedFoxiState.doneIds === 'object') {
      const cutoffFoxi = now() - 3 * DAY_MS;
      for (const [k, v] of Object.entries(savedFoxiState.doneIds)) {
        if (v && Number(v.at) > cutoffFoxi) foxiDoneIds[k] = { at: Number(v.at), status: String(v.status || '') };
      }
    }
  }
  if (savedPlatformCooldowns && typeof savedPlatformCooldowns === 'object') {
    for (const [net, until] of Object.entries(savedPlatformCooldowns)) {
      if (typeof until === 'number' && until > now()) platformCooldownUntil[net] = until;
    }
  }
  if (savedPlatformRestrictionLog && typeof savedPlatformRestrictionLog === 'object') {
    for (const [net, list] of Object.entries(savedPlatformRestrictionLog)) {
      if (!Array.isArray(list)) continue;
      const keep = list.map(Number).filter(t => Number.isFinite(t) && now() - t < DAY_MS).slice(-6);
      if (keep.length) platformRestrictionLog[net] = keep;
    }
  }
  if (savedPlatformSlowdownUntil && typeof savedPlatformSlowdownUntil === 'object') {
    for (const [net, until] of Object.entries(savedPlatformSlowdownUntil)) {
      if (typeof until === 'number' && until > now()) platformSlowdownUntil[net] = until;
    }
  }
  if (savedNetPaceUntil && typeof savedNetPaceUntil === 'object') {
    for (const [net, until] of Object.entries(savedNetPaceUntil)) {
      if (typeof until === 'number' && until > now() && until <= now() + DAY_MS) netPaceUntil[canonicalNetKey(net)] = Math.max(netPaceUntil[canonicalNetKey(net)] || 0, until);
    }
  }
  if (savedNextReadyByPlatform && typeof savedNextReadyByPlatform === 'object') {
    for (const [k, until] of Object.entries(savedNextReadyByPlatform)) {
      if (typeof until === 'number' && until > now() && until <= now() + DAY_MS) nextReadyByPlatform[k] = until;
    }
  }
  if (savedHumanBreak && typeof savedHumanBreak === 'object') {
    const hbNext = Number(savedHumanBreak.nextAt) || 0;
    if (hbNext > now() && hbNext < now() + 2 * 60 * 60 * 1000) {
      humanBreak = {
        actions: Math.max(0, Number(savedHumanBreak.actions) || 0),
        nextAfter: Math.max(1, Number(savedHumanBreak.nextAfter) || 10),
        nextAt: hbNext,
      };
    }
  }
  if (Array.isArray(savedApiPauses)) {
    for (const [k, until] of savedApiPauses) if (typeof until === 'number' && until > now()) apiPauses[k] = until;
  } else if (savedApiPauses && typeof savedApiPauses === 'object') {
    for (const [k, until] of Object.entries(savedApiPauses)) {
      if (typeof until === 'number' && until > now()) apiPauses[k] = until;
    }
  }
  if (savedActionBreakerUntil && typeof savedActionBreakerUntil === 'object') {
    for (const [k, v] of Object.entries(savedActionBreakerUntil)) {
      if (v && typeof v === 'object' && (Number(v.until) > now() || now() - (Number(v.lastTripAt) || 0) < 12 * HOUR_MS)) {
        actionBreakerUntil[k] = {
          until: Number(v.until) || 0,
          trips: Math.max(1, Number(v.trips) || 1),
          lastTripAt: Number(v.lastTripAt) || now(),
          reason: String(v.reason || '').slice(0, 220),
          count: Number(v.count) || 0,
        };
      }
    }
  }

  // Terapkan aturan mitigasi komentar & like pada data rejected yang sudah tersimpan:
  // tutup order komentar "tidak dapat dikonfirmasi" dari antrean coba ulang & aktifkan
  // circuit breaker komentar/like per platform bila sudah ada >=2 penolakan dalam 6 jam terakhir.
  pruneFailedOrders();
  try {
    const seenNets = new Map();
    const seenLikeNets = new Map();
    for (const e of (rejectionTracker.failedOrders || [])) {
      if (isRejectedCommentNotConfirmed(e)) {
        const net = canonicalNetKey(e.platform) || String(e.platform || '').toLowerCase();
        if (net && !seenNets.has(net)) seenNets.set(net, e);
      }
      if (isRejectedLikeNotConfirmed(e)) {
        const net = canonicalNetKey(e.platform) || String(e.platform || '').toLowerCase();
        if (net && !seenLikeNets.has(net)) seenLikeNets.set(net, e);
      }
    }
    for (const e of seenNets.values()) noteCommentRejectionBreaker(e, now());
    for (const e of seenLikeNets.values()) noteLikeRejectionBreaker(e, now());
  } catch {}

  // v2.27.0/v2.28.0: handler MAX react, MAX join, GitHub follow, X like/reply/follow, TikTok comment,
  // dan Discord join sudah diperbaiki. Saat upgrade pertama dari versi lama, lepaskan jeda otomatis
  // yang tersimpan untuk aksi-aksi itu agar task langsung dicoba lagi dengan handler baru.
  const curRunVer = chrome.runtime?.getManifest?.().version || '';
  const prevRunVer = String(stored && stored.lastRunVersion || '');
  if (curRunVer && curRunVer !== prevRunVer) {
    let breakerChanged = false;
    if (compareVersions(prevRunVer || '0.0.0', '2.27.0') < 0 && actionBreakerUntil['max:react']) {
      delete actionBreakerUntil['max:react'];
      breakerChanged = true;
      log(`Jeda otomatis MAX react dari versi lama dilepas setelah upgrade ke v${curRunVer} (handler react sudah diperbaiki).`, 'info');
    }
    if (compareVersions(prevRunVer || '0.0.0', '2.28.0') < 0) {
      const fixedActions = ['max:join', 'github:follow', 'twitter:like', 'twitter:comment', 'twitter:follow', 'twitter:retweet', 'twitter:save', 'tiktok:comment', 'discord:join'];
      const released = fixedActions.filter(k => actionBreakerUntil[k]);
      for (const k of released) delete actionBreakerUntil[k];
      if (released.length) {
        breakerChanged = true;
        log(`Jeda otomatis aksi yang handler-nya diperbaiki di v${curRunVer} dilepas (${released.join(', ')}) agar task langsung dicoba ulang.`, 'info');
      }
    }
    // v2.30.0: link task mati (mis. invite MAX kedaluwarsa) sekarang di-skip per-task & dicek ulang tiap 1 jam
    // tanpa memicu circuit breaker; lepas breaker max:join lama sekali agar task MAX Join langsung dicoba lagi.
    if (compareVersions(prevRunVer || '0.0.0', '2.30.0') < 0 && actionBreakerUntil['max:join']) {
      delete actionBreakerUntil['max:join'];
      breakerChanged = true;
      log(`Jeda otomatis max:join dari versi lama dilepas setelah upgrade ke v${curRunVer} (link invalid kini dilewati per-task 1 jam tanpa breaker).`, 'info');
    }
    // v2.31.0: captcha FoxiGrow kini ditangani via widget Turnstile resmi (tunggu checklist hijau lalu verify).
    // Lepaskan jeda captcha FoxiGrow lama sekali agar langsung diuji dengan handler baru.
    if (compareVersions(prevRunVer || '0.0.0', '2.31.0') < 0 && foxiGateUntil > now()) {
      foxiGateUntil = 0;
      saveFoxiState();
      log(`Jeda captcha FoxiGrow lama dilepas setelah upgrade ke v${curRunVer} (handler captcha Turnstile baru aktif) — FoxiGrow langsung mencoba quest lain.`, 'info');
    }
    // v2.29.1: logika skip quest pemicu captcha sudah aktif. Lepaskan jeda captcha FoxiGrow lama
    // sekali (dari versi lama) agar mode FoxiGrow langsung jalan mengambil quest lain; quest Join a
    // Subreddit tetap dihindari 24 jam dan setiap quest yang memicu captcha di-skip 24 jam.
    if (compareVersions(prevRunVer || '0.0.0', '2.29.1') < 0 && foxiGateUntil > now()) {
      foxiGateUntil = 0;
      saveFoxiState();
      log(`Jeda captcha FoxiGrow lama dilepas setelah upgrade ke v${curRunVer} (quest pemicu captcha otomatis dilewati 24 jam).`, 'info');
    }
    // v2.32.0: batas coba ulang lokal dinaikkan 2 -> 5 (sama dengan batas percobaan PR.Social).
    // Antrekan ulang order rejected yang masih punya jatah server, plus order 'started' yang macet.
    if (compareVersions(prevRunVer || '0.0.0', '2.32.0') < 0) {
      const failedList = Array.isArray(rejectionTracker.failedOrders) ? rejectionTracker.failedOrders : [];
      const permanentClose = new Set(['LINK_INVALID', 'MAX_ATTEMPTS', 'NOT_FOUND', 'OWN_ORDER', 'NO_COMMENTS', 'SLOTS_TAKEN', 'DRIP_COOLDOWN', 'ALREADY_CLAIMED', 'NOT_MAIN_ACCOUNT', 'INVALID_START_DATA']);
      const nowTs = now();
      let requeuedCount = 0;
      for (const e of failedList) {
        if (!e) continue;
        if (e.state === 'closed') {
          const code = String(e.closedReason || '');
          if (code && permanentClose.has(code)) continue;
          if ((Number(e.serverAttempts) || 0) >= MAX_FAILED_ORDER_RETRIES) continue;
          if ((Number(e.tries) || 0) >= MAX_FAILED_ORDER_RETRIES) e.tries = 0;
          e.state = 'queued';
          e.startedAt = 0;
          e.closedReason = '';
          requeuedCount++;
        } else if (e.state === 'started' && nowTs - (Number(e.startedAt) || 0) > 30 * 60 * 1000) {
          e.state = 'queued';
          e.startedAt = 0;
          requeuedCount++;
        }
      }
      if (requeuedCount > 0) {
        saveRejectionTracker();
        log(`Antrean coba ulang PR.Social: ${requeuedCount} order ditolak diantrekan ulang setelah upgrade ke v${curRunVer} (batas coba ulang lokal kini ${MAX_FAILED_ORDER_RETRIES}x; TikTok menunggu cooldown).`, 'info');
      }
    }
    // v2.34.0: handler Reddit join baru membaca tombol Join/Joined di shadow DOM (shreddit-join-button).
    // Bersihkan trap target & antrean retry FoxiGrow yang tercatat karena kegagalan handler lama.
    if (compareVersions(prevRunVer || '0.0.0', '2.34.0') < 0) {
      let redditJoinCleaned = 0;
      for (const k of Object.keys(trapSkips || {})) {
        if (/^tgt:reddit:join:/i.test(k)) { delete trapSkips[k]; redditJoinCleaned++; }
      }
      if (redditJoinCleaned > 0) put({ trapSkips }).catch(() => {});
      for (const [qid, rs] of Object.entries(foxiRetryState || {})) {
        if (rs && /tombol join tidak ditemukan/i.test(String(rs.reason || ''))) { delete foxiRetryState[qid]; redditJoinCleaned++; }
      }
      if (redditJoinCleaned > 0) {
        put({ foxiRetryState }).catch(() => {});
        log(`Trap target Reddit join & antrean retry quest FoxiGrow dari handler lama dibersihkan setelah upgrade ke v${curRunVer} (handler Reddit join shadow DOM aktif).`, 'info');
      }
    }
    // v2.35.0: solver Turnstile kini mengaktifkan tab FoxiGrow dulu (tab background bikin widget timeout
    // lalu memicu jeda 360 menit + trap quest). Lepas jeda & trap dari kegagalan captcha solver lama.
    if (compareVersions(prevRunVer || '0.0.0', '2.35.0') < 0) {
      let capReleased = false;
      const lastFoxiErr = String((engineState && engineState.foxiLastError) || STATE.foxiLastError || '');
      if (foxiGateUntil > now() && /captcha/i.test(lastFoxiErr)) {
        foxiGateUntil = 0;
        if (Array.isArray(foxiCaptchaLog) && foxiCaptchaLog.length) {
          const lastCap = Number(foxiCaptchaLog[foxiCaptchaLog.length - 1]) || 0;
          if (lastCap && now() - lastCap < 15 * 60 * 1000) foxiCaptchaLog = foxiCaptchaLog.slice(0, -1);
        }
        saveFoxiState();
        capReleased = true;
      }
      let newestKey = '', newestUntil = 0;
      for (const [k, v] of Object.entries(trapSkips || {})) {
        if (!/^foxi:/.test(k) || !v || v.reason !== 'captcha_required') continue;
        const u = Number(v.until) || 0;
        if (u > newestUntil) { newestUntil = u; newestKey = k; }
      }
      if (newestKey && newestUntil > now() && newestUntil - now() > 2 * HOUR_MS) {
        delete trapSkips[newestKey];
        put({ trapSkips }).catch(() => {});
        capReleased = true;
      }
      if (capReleased) log(`Jeda/trap captcha FoxiGrow dari kegagalan solver Turnstile lama dilepas setelah upgrade ke v${curRunVer} (tab FoxiGrow kini diaktifkan saat menyelesaikan Turnstile).`, 'info');
    }
    // v2.37.0: batas verifikasi captcha harian FoxiGrow bukan kesalahan quest. Lepas jeda 360m + trap quest
    // dari kegagalan daily-limit lama, lalu jeda mode FoxiGrow dengan benar sampai reset harian (07:00 WIB).
    if (compareVersions(prevRunVer || '0.0.0', '2.37.0') < 0 && foxiGateUntil > now()) {
      // Trap captcha_required foxi:* yang tersisa > 23 jam dibuat < 1 jam lalu = akibat kegagalan daily-limit ini.
      const freshCapTrap = Object.entries(trapSkips || {}).some(([k, v]) => /^foxi:/.test(k) && v && v.reason === 'captcha_required' && (Number(v.until) || 0) - now() > 23 * HOUR_MS);
      if (freshCapTrap) {
        foxiGateUntil = 0;
        if (Array.isArray(foxiCaptchaLog) && foxiCaptchaLog.length) {
          const lastCap = Number(foxiCaptchaLog[foxiCaptchaLog.length - 1]) || 0;
          if (lastCap && now() - lastCap < 15 * 60 * 1000) foxiCaptchaLog = foxiCaptchaLog.slice(0, -1);
        }
        let newestKey = '', newestUntil = 0;
        for (const [k, v] of Object.entries(trapSkips || {})) {
          if (!/^foxi:/.test(k) || !v || v.reason !== 'captcha_required') continue;
          const u = Number(v.until) || 0;
          if (u > newestUntil) { newestUntil = u; newestKey = k; }
        }
        if (newestKey && newestUntil > now() && newestUntil - now() > 2 * HOUR_MS) {
          delete trapSkips[newestKey];
          put({ trapSkips }).catch(() => {});
        }
        const until = Math.max(now() + 30 * 60 * 1000, foxiSolveCaptchaDailyPauseUntil(now()));
        foxiGateUntil = until;
        const m = `FoxiGrow: batas verifikasi captcha harian tercapai (CAPTCHA_VERIFY_DAILY_LIMITED) — mode FoxiGrow dijeda s/d ${new Date(until).toLocaleString('id-ID')} (reset harian), quest tidak di-skip.`;
        setFoxiError(m);
        saveFoxiState();
        await foxiEnterGatePause(until, m);
        log(`Jeda FoxiGrow disesuaikan ke reset harian captcha (${new Date(until).toLocaleString('id-ID')}) setelah upgrade ke v${curRunVer}; trap quest dari kegagalan daily-limit dilepas.`, 'info');
      }
    }
    // v2.38.0: gate TikTok like tidak lagi sticky — status dibuka & dicek ulang oleh scan TurboAbonnes
    // (setelan TikTok "Liked videos = Everyone" sudah diubah user; scan akan menutup lagi bila masih terkunci).
    if (compareVersions(prevRunVer || '0.0.0', '2.38.0') < 0) {
      turboLikesGateClosed = false;
      if (turboSummary && turboSummary.likesGate) {
        turboSummary = { ...turboSummary, likesGate: false };
        put({ turboSummary }).catch(() => {});
        log(`Gate TikTok like dibuka setelah upgrade ke v${curRunVer} (status dicek ulang oleh scan TurboAbonnes; setelan Liked videos = Everyone).`, 'info');
      }
    }
    // v2.39.0: saat scan TurboAbonnes masih melaporkan gate likes, tab /tasks dimuat ulang sekali (maks 1x/5 mnt)
    // agar snapshot Livewire basi (likesInvite true) tidak menahan gate TikTok like selamanya.
    if (compareVersions(prevRunVer || '0.0.0', '2.39.0') < 0) {
      turboGateReloadAt = 0;
      turboLikesGateClosed = false;
      if (turboSummary && turboSummary.likesGate) {
        turboSummary = { ...turboSummary, likesGate: false };
        put({ turboSummary }).catch(() => {});
      }
      log(`Cek ulang gate TikTok like aktif setelah upgrade ke v${curRunVer}: tab TurboAbonnes akan dimuat ulang saat scan melaporkan likesInvite.`, 'info');
    }
    if (breakerChanged) put({ actionBreakerUntil }).catch(() => {});
    put({ lastRunVersion: curRunVer }).catch(() => {});
  }

  if (settings) restoreSettingsFromStored(settings);

  // cooldown follow IG lama
  if (typeof savedFcUntil === 'number' && savedFcUntil > now()) {
    STATE.igFollowLimitUntil = savedFcUntil;
    STATE.followCooldownReason = savedFcReason || 'hourly_cap';
    if (!platformCooldownUntil.instagram || platformCooldownUntil.instagram < savedFcUntil) {
      platformCooldownUntil.instagram = savedFcUntil;
      platformCooldownReason.instagram = 'rate_limit';
    }
    try { chrome.alarms.create('resume-follow', { when: savedFcUntil }); } catch {}
  } else if (savedFcUntil) {
    put({ followCooldownUntil: 0, followCooldownReason: null }).catch(() => {});
  }

  // restore engine state
  if (engineState) {
    if (engineState.prTabId && !STATE.prTabId) STATE.prTabId = engineState.prTabId;
    if (engineState.foxiTabId && !foxiTabId) foxiTabId = engineState.foxiTabId;
    if (engineState.lastError) STATE.lastError = engineState.lastError;
    if (engineState.foxiLastError) STATE.foxiLastError = String(engineState.foxiLastError || '');
    if (engineState.foxiStats && typeof engineState.foxiStats === 'object') {
      STATE.foxiStats = { ...defaultFoxiStats(), ...engineState.foxiStats };
      ensureFoxiStats();
    }
    if (engineState.turboLastError) STATE.turboLastError = String(engineState.turboLastError || '');
    if (engineState.turboStats && typeof engineState.turboStats === 'object') {
      STATE.turboStats = { ...defaultTurboStats(), ...engineState.turboStats };
      ensureTurboStats();
    }
    if (engineState.currentTaskMode) STATE.currentTaskMode = String(engineState.currentTaskMode || '');
    if (engineState.running && licenseStatus.valid) {
      STATE.running = true;
      STATE.phase = engineState.phase === 'paused' ? 'paused' : 'idle';
      STATE.taskCount = engineState.taskCount || 0;
      STATE.confirmedCount = engineState.confirmedCount || 0;
      STATE.errorCount = engineState.errorCount || 0;
      STATE.startedAt = engineState.startedAt || now();
      STATE.pauseType = engineState.pauseType || null;
      STATE.pauseUntil = engineState.pauseUntil || 0;
      STATE.earnedSessionMicro = engineState.earnedSessionMicro || 0;
      ensureKeepAlive();
      updateBadge();
      broadcastState();
      if (STATE.phase === 'paused') {
        if (STATE.pauseUntil && now() >= STATE.pauseUntil) {
          resumeFromPause();
        } else if (STATE.pauseUntil) {
          try { chrome.alarms.create('resume_pause', { when: STATE.pauseUntil }); } catch {}
        }
      } else {
        setTimeout(() => { if (STATE.running && !loopRunning) loopSafe(++runId); }, 800);
      }
    } else if (engineState.running) {
      // Lisensi tidak valid/kedaluwarsa: jangan lanjutkan bot otomatis.
      STATE.running = false;
      STATE.phase = 'idle';
      STATE.currentTask = null;
      STATE.lastError = licenseStatus.reason || 'Lisensi tidak valid. Masukkan License Key yang valid.';
      STATE.cancelledByUser = true;
      await put({ engineState: extractEngineState(), botState: sanitizedState() }).catch(() => {});
    } else if (engineState.prTabId) {
      // biarkan prTabId jika tab masih ada; ensurePrTab akan memvalidasi
      STATE.prTabId = engineState.prTabId;
    }
  }
  broadcastState();
  const lastUpdateCheck = Number(cachedUpdateInfo && cachedUpdateInfo.lastCheckedAt) || 0;
  if (now() - lastUpdateCheck > 6 * HOUR_MS) {
    setTimeout(() => { checkForUpdate({ reason: 'auto', silent: true }).catch(() => {}); }, 2800);
  }
}).catch((e) => {
  console.error('Boot restore error', e);
});

// ─── Catatan implementasi processTask bagian screenshot ─────────────────────
// (processTask di atas sudah lengkap; tidak ada kode tambahan setelah boot.)

