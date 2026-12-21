const MON_QS = (() => { try { const t = new URLSearchParams(location.search).get('token'); return t ? '?token=' + encodeURIComponent(t) : ''; } catch { return ''; } })();

/**
 * Tuntasin — Live Monitor Dashboard Script (dashboard.js)
 * Monitor 3 platform: PR.Social, FoxiGrow, TurboAbonnes.
 * Mendukung 2 mode otomatis tanpa duplikasi kode:
 * 1. Extension Tab Mode (chrome.runtime tersedia) — kontrol & pantau 2 arah instan.
 * 2. Localhost Server Mode (http://localhost:8787) — streaming real-time via SSE (/api/stream).
 */

const isExtMode = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const sendExt   = (msg) => isExtMode ? chrome.runtime.sendMessage(msg).catch(() => null) : Promise.resolve(null);

// ── DOM Refs: Masthead ────────────────────────────────────────────────────────
const modeBadge        = document.getElementById('modeBadge');
const dashLicenseBadge = document.getElementById('dashLicenseBadge');
const dashLicenseFooter = document.getElementById('dashLicenseFooter');
const dashBrandKicker  = document.getElementById('dashBrandKicker');
const dashTopbarLinkPrs = document.getElementById('dashTopbarLinkPrs');
const dashTopbarLinkFoxi = document.getElementById('dashTopbarLinkFoxi');
const dashTopbarLinkTurbo = document.getElementById('dashTopbarLinkTurbo');
const dashVersionLabel = document.getElementById('dashVersionLabel');
const dashStamp        = document.getElementById('dashStamp');
const dashStampText    = document.getElementById('dashStampText');
const dashStampTime    = document.getElementById('dashStampTime');
const dashDate         = document.getElementById('dashDate');
const dashLastAction   = document.getElementById('dashLastAction');

// ── DOM Refs: Status mesin ────────────────────────────────────────────────────
const heroStatus      = document.getElementById('heroStatus');
const phaseText       = document.getElementById('phaseText');
const kpiRuntime      = document.getElementById('kpiRuntime');
const modeChipsNote   = document.getElementById('modeChipsNote');
const alertBanner     = document.getElementById('alertBanner');
const alertTitle      = document.getElementById('alertTitle');
const alertText       = document.getElementById('alertText');
const cooldownBanner  = document.getElementById('cooldownBanner');
const cooldownTitle   = document.getElementById('cooldownTitle');
const cooldownDesc    = document.getElementById('cooldownDesc');
const cooldownClock   = document.getElementById('cooldownClock');
const recheckBanner   = document.getElementById('recheckBanner');
const recheckDot      = document.getElementById('recheckDot');
const recheckTitle    = document.getElementById('recheckTitle');
const recheckDesc     = document.getElementById('recheckDesc');
const recheckCount    = document.getElementById('recheckCount');
const btnStart        = document.getElementById('btnStart');
const btnStop         = document.getElementById('btnStop');

// ── DOM Refs: Saldo & pendapatan 3 platform ───────────────────────────────────
const dashEarnSync    = document.getElementById('dashEarnSync');
const earnRowPrs      = document.getElementById('earnRowPrs');
const earnPrsFigure   = document.getElementById('earnPrsFigure');
const earnPrsSub      = document.getElementById('earnPrsSub');
const earnRowFoxi     = document.getElementById('earnRowFoxi');
const earnFoxiFigure  = document.getElementById('earnFoxiFigure');
const earnFoxiSub     = document.getElementById('earnFoxiSub');
const earnRowTurbo    = document.getElementById('earnRowTurbo');
const earnTurboFigure = document.getElementById('earnTurboFigure');
const earnTurboSub    = document.getElementById('earnTurboSub');

// ── DOM Refs: Penyetelan cepat PR.Social ──────────────────────────────────────
const settingsCard    = document.getElementById('settingsCard');
const settingsHeader  = document.getElementById('settingsHeader');
const settingsForm    = document.getElementById('settingsForm');
const cfgHour         = document.getElementById('cfgHour');
const cfgHourNum      = document.getElementById('cfgHourNum');
const cfgDay          = document.getElementById('cfgDay');
const cfgDayNum       = document.getElementById('cfgDayNum');
const cfgMinRewardOn  = document.getElementById('cfgMinRewardOn');
const cfgMinRewardVal = document.getElementById('cfgMinRewardVal');
const cfgRewardBox    = document.getElementById('cfgRewardBox');
const cfgRewardInputBox = document.getElementById('cfgRewardInputBox');
const syncNote        = document.getElementById('syncNote');
const settingsLockNotice = document.getElementById('settingsLockNotice');
const settingsSummary = document.getElementById('settingsSummary');

// ── DOM Refs: Update banner ───────────────────────────────────────────────────
const updateBanner     = document.getElementById('updateBanner');
const updateBadgeText  = document.getElementById('updateBadgeText');
const updateCurrentVer = document.getElementById('updateCurrentVer');
const updateChangelog  = document.getElementById('updateChangelog');
const btnDownloadUpdate = document.getElementById('btnDownloadUpdate');
const linkReleaseNotes = document.getElementById('linkReleaseNotes');
const btnDismissUpdate = document.getElementById('btnDismissUpdate');
const btnCheckUpdate   = document.getElementById('btnCheckUpdate');

// ── DOM Refs: Alur kerja & log ────────────────────────────────────────────────
const pipelineModeTag = document.getElementById('pipelineModeTag');
const pipelineSteps   = Array.from(document.querySelectorAll('#pipeline .step'));
const pipelineLabels  = Array.from(document.querySelectorAll('#pipeline [data-step-label]'));
const logTerminal     = document.getElementById('logTerminal');
const logScopeTag     = document.getElementById('logScopeTag');
const tabLogAll       = document.getElementById('tabLogAll');
const tabLogPrs       = document.getElementById('tabLogPrs');
const tabLogFoxi      = document.getElementById('tabLogFoxi');
const tabLogTurbo     = document.getElementById('tabLogTurbo');
const tabLogWarn      = document.getElementById('tabLogWarn');
const warnCountBadge  = document.getElementById('warnCountBadge');
const btnCopyLogs     = document.getElementById('btnCopyLogs');
const btnClearLogs    = document.getElementById('btnClearLogs');
const devLogDateSelect = document.getElementById('devLogDateSelect');
const btnCopyDevLogs  = document.getElementById('btnCopyDevLogs');
const btnClearDevLogs = document.getElementById('btnClearDevLogs');
const devLogTerminal  = document.getElementById('devLogTerminal');
const devLogStatus    = document.getElementById('devLogStatus');

const MODE_KEYS = ['prs', 'foxi', 'turbo'];
const MODE_LABELS = { prs: 'PR.Social', foxi: 'FoxiGrow', turbo: 'TurboAbonnes' };

// ── State ─────────────────────────────────────────────────────────────────────
let currentState = null;
let serverProfiles = null;
let autoSaveTimer = null;
let savedNoteTimer = null;
let localDismissedUpdateVer = '';

window.__logFilterMode = 'all';       // all | warn
window.__logFilterPlatform = 'all';   // all | prs | foxi | turbo

if (dashDate) {
  try {
    dashDate.textContent = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    dashDate.textContent = new Date().toLocaleDateString();
  }
}

// ── Constants ─────────────────────────────────────────────────────────────────
const PHASE_NAMES = {
  idle:               'Siap dijalankan',
  clicking_start:     'Memilih task PR.Social',
  waiting_link:       'Membaca detail task PR.Social',
  opening_instagram:  'Membuka akun target',
  waiting_follow:     'Menjalankan aksi di target',
  returning_prsocial: 'Mengambil screenshot bukti',
  clicking_check:     'Verifikasi / kirim bukti',
  foxi_pick:          'Memilih quest FoxiGrow',
  foxi_claim:         'Mengklaim quest FoxiGrow',
  foxi_act:           'Mengerjakan target FoxiGrow',
  foxi_verify:        'Verifikasi / kirim bukti FoxiGrow',
  turbo_pick:         'Memilih task TurboAbonnes',
  turbo_claim:        'Mengambil task TurboAbonnes',
  turbo_act:          'Mengerjakan target TurboAbonnes',
  turbo_verify:       'Verifikasi / kirim bukti TurboAbonnes',
  paused:             'Jeda kuota',
  reconnecting:       'Koneksi terputus',
};

const PIPELINE = {
  prs: {
    tag: 'PR.Social · 6 fase',
    labels: ['Ambil task', 'Baca detail', 'Buka target', 'Jalankan aksi', 'Ambil bukti', 'Cek hasil'],
  },
  foxi: {
    tag: 'FoxiGrow · 6 fase',
    labels: ['Ambil quest', 'Klaim quest', 'Buka target', 'Jalankan aksi', 'Ambil bukti', 'Verifikasi quest'],
  },
  turbo: {
    tag: 'TurboAbonnes · 6 fase',
    labels: ['Pilih task', 'Ambil task', 'Buka target', 'Jalankan aksi', 'Unggah bukti', 'Check / Submit'],
  },
};

// Fase → indeks langkah pipeline (urutan langkah sama untuk semua mode).
const PHASE_STEP_INDEX = {
  clicking_start: 0, waiting_link: 1, opening_instagram: 2, waiting_follow: 3, returning_prsocial: 4, clicking_check: 5,
  foxi_pick: 0, foxi_claim: 1, foxi_act: 3, foxi_verify: 5,
  turbo_pick: 0, turbo_claim: 1, turbo_act: 3, turbo_verify: 5,
};

const LEVEL_LABELS = {
  info:    'info',
  success: 'ok',
  warn:    'warn',
  error:   'error',
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtDuration(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}

function fmtClock(ts) {
  try {
    return new Date(Number(ts) || 0).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch { return '--:--'; }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
const esc = escapeHtml;

const fmtUsd = (v) => '$' + Number(v || 0).toFixed(4);
const fmtEur = (v) => '€' + Number(v || 0).toFixed(4);
const fmtNum = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;

function safeHttpUrl(raw) {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim()) ? raw.trim() : '';
}

function updateSliderFill(el, val, min, max, color) {
  const pct = ((val - min) / Math.max(1, max - min)) * 100;
  el.style.background = `linear-gradient(to right, ${color} 0%, ${color} ${pct}%, #e7dbc3 ${pct}%, #e7dbc3 100%)`;
}

function enabledModeKeys(s) {
  if (!s) return [];
  const out = [];
  const prsOn = s.prsEnabled !== undefined ? s.prsEnabled !== false : true;
  const foxiOn = s.foxiEnabled !== undefined ? !!s.foxiEnabled : !!(s.foxi && s.foxi.enabled);
  const turboOn = s.turboEnabled !== undefined ? !!s.turboEnabled : !!(s.turbo && s.turbo.enabled);
  if (prsOn) out.push('prs');
  if (foxiOn) out.push('foxi');
  if (turboOn) out.push('turbo');
  return out;
}

function modeEnabled(s, mode) {
  if (!s) return false;
  if (mode === 'prs') return s.prsEnabled !== undefined ? s.prsEnabled !== false : true;
  if (mode === 'foxi') return s.foxiEnabled !== undefined ? !!s.foxiEnabled : !!(s.foxi && s.foxi.enabled);
  return s.turboEnabled !== undefined ? !!s.turboEnabled : !!(s.turbo && s.turbo.enabled);
}

/**
 * Status tiap platform: nonaktif / siaga / aktif (menunggu giliran) / bekerja / jeda.
 * Jeda global (jam tidur, jeda keamanan) berlaku untuk semua mode aktif;
 * jeda khusus mode (gate/sesi FoxiGrow, sesi PR.Social, sesi TurboAbonnes) hanya mode itu.
 */
const PRS_PHASE_KEYS = new Set(['clicking_start', 'waiting_link', 'opening_instagram', 'waiting_follow', 'returning_prsocial', 'clicking_check']);

function inferActiveMode(s) {
  if (!s) return '';
  if (['prs', 'foxi', 'turbo'].includes(s.activeTaskMode)) return s.activeTaskMode;
  const ph = String(s.phase || '');
  if (/^foxi_/.test(ph)) return 'foxi';
  if (/^turbo_/.test(ph)) return 'turbo';
  if (PRS_PHASE_KEYS.has(ph)) return 'prs';
  return '';
}

function modeStatusInfo(s, mode) {
  const nowMs = Date.now();
  const enabled = modeEnabled(s, mode);
  if (!enabled) {
    return { enabled: false, badge: 'NONAKTIF', tone: 'off', text: 'Mode nonaktif — nyalakan switch di banner tab popup untuk mengerjakan platform ini.' };
  }
  const running = !!s.running;
  if (!running) {
    return { enabled: true, badge: 'SIAGA', tone: 'idle', text: 'Aktif — menunggu tombol Mulai bot.' };
  }
  const phase = s.phase || 'idle';
  const pauseType = phase === 'paused' ? String(s.pauseType || '') : '';
  const onlyOne = enabledModeKeys(s).length <= 1;
  if (pauseType === 'sleep') {
    return { enabled: true, badge: 'JEDA TIDUR', tone: 'paused', text: `Jam tidur aktif — semua mode dijeda, lanjut otomatis pukul ${fmtClock(s.pauseUntil)}.` };
  }
  if (pauseType === 'safety') {
    return { enabled: true, badge: 'JEDA AMAN', tone: 'paused', text: `Jeda keamanan global — semua mode dijeda s/d ${fmtClock(s.pauseUntil)}.` };
  }
  if (pauseType === 'foxi_gate' && (onlyOne || mode === 'foxi')) {
    return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Gate FoxiGrow aktif s/d ${fmtClock(s.pauseUntil || (s.foxi && s.foxi.gateUntil))} — mode lain tetap jalan.` };
  }
  if (phase === 'paused' && onlyOne) {
    const what = pauseType === 'daily' ? 'kuota harian' : (pauseType === 'hourly' ? 'kuota per jam' : (pauseType || 'kuota'));
    return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Jeda ${what} s/d ${fmtClock(s.pauseUntil)}.` };
  }
  if (mode === 'prs' && (s.prsSessionPausedUntil || 0) > nowMs) {
    return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Sesi PR.Social dijeda sementara s/d ${fmtClock(s.prsSessionPausedUntil)} — mode lain tetap jalan.` };
  }
  if (mode === 'foxi') {
    const gateUntil = (s.foxi && s.foxi.gateUntil) || 0;
    const sessUntil = (s.foxi && s.foxi.sessionPausedUntil) || 0;
    if (gateUntil > nowMs) return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Gate FoxiGrow aktif s/d ${fmtClock(gateUntil)} — mode lain tetap jalan.` };
    if (sessUntil > nowMs) return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Sesi FoxiGrow dijeda sementara s/d ${fmtClock(sessUntil)} — mode lain tetap jalan.` };
  }
  if (mode === 'turbo' && ((s.turbo && s.turbo.sessionPausedUntil) || 0) > nowMs) {
    return { enabled: true, badge: 'JEDA', tone: 'paused', text: `Sesi TurboAbonnes dijeda sementara s/d ${fmtClock(s.turbo.sessionPausedUntil)} — mode lain tetap jalan.` };
  }
  const activeMode = inferActiveMode(s);
  if (activeMode === mode) {
    return { enabled: true, badge: 'BEKERJA', tone: 'run', text: `Sedang bekerja: ${PHASE_NAMES[phase] || phase || 'mengerjakan task'}${s.currentTask && s.currentTask.label ? ' — ' + s.currentTask.label : ''}.` };
  }
  return { enabled: true, badge: 'AKTIF', tone: 'on', text: 'Aktif — menunggu giliran di orkestrator (mode aktif dikerjakan bergiliran).' };
}

function setToneClass(el, tone) {
  if (!el) return;
  el.classList.remove('is-off', 'is-idle', 'is-on', 'is-run', 'is-paused');
  el.classList.add('is-' + (tone || 'off'));
}

// ── Collapsible Settings Panel ────────────────────────────────────────────────
settingsHeader.addEventListener('click', () => {
  const isOpen = settingsCard.classList.toggle('open');
  settingsForm.classList.toggle('hidden', !isOpen);
  settingsHeader.setAttribute('aria-expanded', String(isOpen));
});

// ── Render: Update banner ─────────────────────────────────────────────────────
function renderUpdateBanner(upd) {
  if (dashVersionLabel) {
    const manifestVer = isExtMode ? (chrome.runtime.getManifest?.().version || '2.42.2') : '';
    const ver = upd?.currentVersion || manifestVer;
    if (ver) dashVersionLabel.textContent = `v${ver}`;
  }
  if (!updateBanner) return;
  const show = Boolean(
    upd &&
    upd.hasUpdate &&
    upd.latestVersion &&
    upd.dismissedVersion !== upd.latestVersion &&
    localDismissedUpdateVer !== upd.latestVersion
  );
  if (!show) {
    updateBanner.classList.add('hidden');
    return;
  }
  updateBadgeText.textContent = `Update tersedia · v${upd.latestVersion}`;
  updateCurrentVer.textContent = upd.currentVersion ? `(terpasang v${upd.currentVersion})` : '';
  updateChangelog.textContent = '';
  const items = Array.isArray(upd.changelog) ? upd.changelog.slice(0, 6) : [];
  items.forEach(text => {
    const li = document.createElement('li');
    li.textContent = String(text);
    updateChangelog.appendChild(li);
  });
  updateChangelog.classList.toggle('hidden', items.length === 0);
  const dl = safeHttpUrl(upd.downloadUrl);
  const pg = safeHttpUrl(upd.pageUrl);
  const mainHref = dl || pg;
  if (mainHref) {
    btnDownloadUpdate.href = mainHref;
    btnDownloadUpdate.classList.remove('hidden');
  } else {
    btnDownloadUpdate.classList.add('hidden');
  }
  if (pg && pg !== mainHref) {
    linkReleaseNotes.href = pg;
    linkReleaseNotes.classList.remove('hidden');
  } else {
    linkReleaseNotes.classList.add('hidden');
  }
  updateBanner.classList.remove('hidden');
}

// ── Lisensi: sisa masa aktif ─────────────────────────────────────────────────
function formatLicenseRemaining(lic, nowMs = Date.now()) {
  if (!lic) return '—';
  if (lic.is_lifetime) return 'LIFETIME';
  const exp = Number(lic.expires_at) || 0;
  if (!exp) return lic.days_left != null ? `sisa ${lic.days_left} hari ${lic.hours_left || 0} jam` : (lic.expires_at_str || '—');
  const rem = Math.floor(exp - nowMs / 1000);
  if (rem <= 0) return 'kedaluwarsa';
  const d = Math.floor(rem / 86400);
  const h = Math.floor((rem % 86400) / 3600);
  const m = Math.floor((rem % 3600) / 60);
  if (d > 0) return `sisa ${d} hari ${h} jam`;
  if (h > 0) return `sisa ${h} jam ${m} menit`;
  return `sisa ${Math.max(1, m)} menit`;
}
function formatLicenseDate(expSec) {
  const exp = Number(expSec) || 0;
  if (!exp) return '';
  try {
    return new Date(exp * 1000).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return ''; }
}
function renderLicenseInfo(lic) {
  if (!dashLicenseBadge && !dashLicenseFooter) return;
  if (!lic || !lic.valid) {
    if (dashLicenseBadge) {
      dashLicenseBadge.textContent = 'Lisensi tidak aktif';
      dashLicenseBadge.classList.remove('is-lifetime');
      dashLicenseBadge.classList.add('is-soon');
      dashLicenseBadge.title = (lic && lic.reason) || 'Lisensi tidak valid.';
    }
    if (dashLicenseFooter) {
      dashLicenseFooter.textContent = 'Lisensi tidak aktif';
      dashLicenseFooter.classList.remove('is-lifetime');
      dashLicenseFooter.classList.add('is-soon');
    }
    return;
  }
  const remaining = formatLicenseRemaining(lic);
  const buyer = lic.buyer || '';
  const expSec = Number(lic.expires_at) || 0;
  if (dashLicenseBadge) {
    dashLicenseBadge.classList.remove('is-soon', 'is-lifetime');
    if (lic.is_lifetime) {
      dashLicenseBadge.textContent = 'LISENSI · LIFETIME';
      dashLicenseBadge.classList.add('is-lifetime');
      dashLicenseBadge.title = `Pemilik: ${buyer || '—'} · Paket: ${lic.plan || 'LIFETIME'} · Berlaku selamanya` + (lic.masked ? ` · Key: ${lic.masked}` : '');
    } else {
      const remSec = expSec ? expSec - Date.now() / 1000 : (Number(lic.days_left || 0) * 86400);
      dashLicenseBadge.textContent = `LISENSI · ${remaining}`;
      dashLicenseBadge.classList.toggle('is-soon', remSec <= 3 * 86400);
      dashLicenseBadge.title = `Pemilik: ${buyer || '—'} · Paket: ${lic.plan || '—'} · Berlaku s/d ${lic.expires_at_str || formatLicenseDate(expSec)} (${remaining})` + (lic.masked ? ` · Key: ${lic.masked}` : '');
    }
  }
  if (dashLicenseFooter) {
    dashLicenseFooter.classList.remove('is-soon', 'is-lifetime');
    if (lic.is_lifetime) {
      dashLicenseFooter.textContent = `Lisensi LIFETIME${buyer ? ' · ' + buyer : ''}`;
      dashLicenseFooter.classList.add('is-lifetime');
    } else {
      const expSec2 = Number(lic.expires_at) || 0;
      const remSec = expSec2 ? expSec2 - Date.now() / 1000 : (Number(lic.days_left || 0) * 86400);
      dashLicenseFooter.textContent = `Lisensi aktif · ${remaining}${expSec2 ? ' · s/d ' + formatLicenseDate(expSec2) : ''}${buyer ? ' · ' + buyer : ''}`;
      dashLicenseFooter.classList.toggle('is-soon', remSec <= 3 * 86400);
    }
  }
}

// ── Render: Auto withdraw per platform ────────────────────────────────────────
function autoWithdrawCfg(mode, s) {
  const fromState = s && s.autoWithdraw && s.autoWithdraw[mode];
  if (fromState) return fromState;
  const prof = (serverProfiles && serverProfiles[mode]) || {};
  if (mode === 'foxi') {
    return {
      enabled: prof.autoWithdrawEnabled !== false,
      min: prof.autoWithdrawMin ?? 2,
      addressSet: /^0x[a-fA-F0-9]{40}$/.test(String(prof.autoWithdrawAddress || '')),
      lastMessage: '',
    };
  }
  if (mode === 'turbo') {
    return {
      enabled: prof.autoWithdrawEnabled !== false,
      min: prof.autoWithdrawMin ?? 0.10,
      emailCodeSet: !!prof.autoWithdrawEmailCode,
      waitingCode: false,
      lastMessage: '',
    };
  }
  return { enabled: prof.autoWithdrawEnabled !== false, min: prof.autoWithdrawMin ?? 0.5, lastMessage: '' };
}

function fmtAutoWithdraw(mode, s) {
  const cfg = autoWithdrawCfg(mode, s);
  if (cfg.enabled === false) return 'Nonaktif';
  if (mode === 'prs') {
    let txt = `Aktif · min $${Number(cfg.min ?? 0.5).toFixed(2)}`;
    if (cfg.lastMessage) txt += ` · ${cfg.lastMessage}`;
    return txt;
  }
  if (mode === 'foxi') {
    const addrTxt = cfg.addressSet ? 'alamat BEP20 tersimpan' : 'alamat BEP20 belum diisi';
    let txt = `Aktif · min $${Number(cfg.min ?? 2).toFixed(2)} · ${addrTxt}`;
    if (cfg.lastMessage) txt += ` · ${cfg.lastMessage}`;
    return txt;
  }
  const codeTxt = cfg.waitingCode ? 'menunggu kode email' : (cfg.emailCodeSet ? 'kode email terisi' : 'kode email belum diisi');
  let txt = `Aktif · min €${Number(cfg.min ?? 0.10).toFixed(2)} · ${codeTxt}`;
  if (cfg.lastMessage) txt += ` · ${cfg.lastMessage}`;
  return txt;
}

// ── Render: Kartu 3 platform ──────────────────────────────────────────────────
function fmtQuotaText(item) {
  if (!item || !item.enabled) return 'nonaktif';
  return `jam ${fmtNum(item.hour)}/${fmtNum(item.hourMax)} · hari ${fmtNum(item.day)}/${fmtNum(item.dayMax)}`;
}

function fmtTaskLine(task, mode) {
  if (!task) return 'Belum ada task berjalan.';
  const parts = [];
  if (task.label) parts.push(String(task.label));
  else if (task.action || task.platform) parts.push(`${task.action || 'task'} ${task.platform || ''}`.trim());
  if (task.reward != null && Number.isFinite(Number(task.reward))) {
    parts.push(mode === 'turbo' ? fmtEur(task.reward) : fmtUsd(task.reward));
  }
  if (task.stage) parts.push(String(task.stage));
  return parts.join(' · ') || 'Task berjalan.';
}

function renderPlatformCards(s) {
  const fx = s.foxi || {};
  const tb = s.turbo || {};

  // ── PR.Social ──
  const prsInfo = modeStatusInfo(s, 'prs');
  setToneClass(document.getElementById('pcardPrs'), prsInfo.tone);
  const prsCard = document.getElementById('pcardPrs');
  const prsBadge = document.getElementById('pcardPrsBadge');
  if (prsBadge) { prsBadge.textContent = prsInfo.badge; prsBadge.dataset.tone = prsInfo.tone; }
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('pcardPrsStatus', prsInfo.text);
  setTxt('pcardPrsToday', fmtUsd(s.earnedToday));
  setTxt('pcardPrsTotal', fmtUsd(s.earnedTotal));
  setTxt('pcardPrsBalance', s.balanceUsd != null ? fmtUsd(s.balanceUsd) : '—');
  setTxt('pcardPrsWithdrawn', s.withdrawnUsd != null ? `${fmtUsd(s.withdrawnUsd)}${Number(s.withdrawnCount) ? ` (${fmtNum(s.withdrawnCount)}×)` : ''}` : '—');
  setTxt('pcardPrsTasks', `${fmtNum(s.taskCount)} task · ${fmtNum(s.confirmedCount)} terkirim · ${fmtNum(s.skippedCount)} skip`);
  setTxt('pcardPrsPending', `${fmtNum(s.pendingReviewCount)} task · ${fmtUsd(s.pendingReviewUsd)}`);
  const q = s.quota || {
    follow:  { enabled: true, hour: s.followsThisHour ?? 0, hourMax: s.maxPerHour ?? 12, day: s.followsToday ?? 0, dayMax: s.maxPerDay ?? 100 },
    like:    { enabled: true, hour: 0, hourMax: s.likeMaxPerHour ?? 12, day: 0, dayMax: s.likeMaxPerDay ?? 100 },
    comment: { enabled: true, hour: 0, hourMax: s.commentMaxPerHour ?? 6, day: 0, dayMax: s.commentMaxPerDay ?? 50 },
  };
  setTxt('pcardPrsQuotaFollow', fmtQuotaText(q.follow));
  setTxt('pcardPrsQuotaLike', fmtQuotaText(q.like));
  setTxt('pcardPrsQuotaComment', fmtQuotaText(q.comment));
  setTxt('pcardPrsErrors', `${fmtNum(s.errorCount)}${s.lastError ? ' · ' + s.lastError : ''}`);
  setTxt('pcardPrsWithdraw', fmtAutoWithdraw('prs', s));
  setTxt('pcardPrsTask', fmtTaskLine(prsInfo.enabled ? s.currentTask : null, 'prs'));
  if (prsCard) prsCard.title = `Pagu PR.Social: ${s.maxPerHour ?? 12}/jam, ${s.maxPerDay ?? 100}/hari`;

  // ── FoxiGrow ──
  const foxiInfo = modeStatusInfo(s, 'foxi');
  setToneClass(document.getElementById('pcardFoxi'), foxiInfo.tone);
  const foxiBadge = document.getElementById('pcardFoxiBadge');
  if (foxiBadge) { foxiBadge.textContent = foxiInfo.badge; foxiBadge.dataset.tone = foxiInfo.tone; }
  setTxt('pcardFoxiStatus', foxiInfo.text);
  setTxt('pcardFoxiBalance', fx.walletOk ? fmtUsd(fx.balanceUsd) : (fx.walletError ? 'Belum dimuat' : '—'));
  setTxt('pcardFoxiPoints', fx.walletOk && fx.points != null ? `${Number(fx.points).toFixed(2)} FG` : '—');
  setTxt('pcardFoxiToday', fmtUsd(fx.earnedToday));
  setTxt('pcardFoxiTotal', fmtUsd(fx.earnedTotal));
  setTxt('pcardFoxiWithdrawn', fx.walletOk && fx.withdrawnUsd != null ? `${fmtUsd(fx.withdrawnUsd)}${Number(fx.withdrawnCount) ? ` (${fmtNum(fx.withdrawnCount)}×)` : ''}` : '—');
  setTxt('pcardFoxiTasks', `${fmtNum(fx.taskCount)} quest · ${fmtNum(fx.confirmedCount)} terkirim · ${fmtNum(fx.skippedCount)} skip`);
  setTxt('pcardFoxiCompleted', fx.totalCompletedQuests != null ? `${fmtNum(fx.totalCompletedQuests)} quest` : '—');
  const ck = fx.checkin && fx.checkin.ok ? fx.checkin : null;
  setTxt('pcardFoxiCheckin', ck ? (ck.todayChecked ? `Sudah ✓ · streak ${fmtNum(ck.streak)} hari` : `Belum · streak ${fmtNum(ck.streak)} hari`) : '—');
  const rd = fx.reddit || {};
  const rdStage = String(rd.stageLabel || rd.stage || '').replace(/\s*\(.*$/, '').trim();
  let rdTxt = 'Belum dimuat';
  if (rd.ok) {
    rdTxt = [rdStage || 'aktif', rd.username ? `u/${rd.username}` : '', `karma ${fmtNum(rd.totalKarma)}`].filter(Boolean).join(' · ');
    if (rd.banned) rdTxt += ' · BANNED';
    else if (rd.filtered) rdTxt += ' · FILTERED';
    else if (rd.bound === false) rdTxt += ' · belum bind';
  } else if (rd.error) rdTxt = rd.error;
  setTxt('pcardFoxiReddit', rdTxt);
  setTxt('pcardFoxiErrors', `${fmtNum(fx.errorCount)}${fx.lastError ? ' · ' + fx.lastError : ''}`);
  setTxt('pcardFoxiWithdraw', fmtAutoWithdraw('foxi', s));
  setTxt('pcardFoxiTask', fmtTaskLine(foxiInfo.enabled ? fx.currentTask : null, 'foxi'));

  // ── TurboAbonnes ──
  const turboInfo = modeStatusInfo(s, 'turbo');
  setToneClass(document.getElementById('pcardTurbo'), turboInfo.tone);
  const turboBadge = document.getElementById('pcardTurboBadge');
  if (turboBadge) { turboBadge.textContent = turboInfo.badge; turboBadge.dataset.tone = turboInfo.tone; }
  setTxt('pcardTurboStatus', turboInfo.text);
  setTxt('pcardTurboBalance', tb.walletOk ? fmtEur(tb.balanceEur) : (tb.loginNeeded ? 'Perlu login' : (tb.walletError ? 'Belum dimuat' : '—')));
  setTxt('pcardTurboInReview', fmtEur(tb.inReviewEur));
  setTxt('pcardTurboToday', fmtEur(tb.earnedToday));
  setTxt('pcardTurboTotal', fmtEur(tb.earnedTotal));
  setTxt('pcardTurboWithdrawn', tb.walletOk && tb.withdrawnEur != null ? `${fmtEur(tb.withdrawnEur)}${Number(tb.withdrawnCount) ? ` (${fmtNum(tb.withdrawnCount)}×)` : ''}` : '—');
  setTxt('pcardTurboTasks', `${fmtNum(tb.taskCount)} task · ${fmtNum(tb.confirmedCount)} terkirim · ${fmtNum(tb.skippedCount)} skip`);
  setTxt('pcardTurboDaily', `${fmtNum(tb.dailyCount)} / ${fmtNum(tb.dailyLimit || 200)}${tb.openTasks ? ` · ${fmtNum(tb.openTasks)} tersedia` : ''}`);
  let walletTxt;
  if (tb.loginNeeded) walletTxt = 'Perlu login TurboAbonnes';
  else if (!tb.walletOk) walletTxt = tb.walletError || 'Belum dimuat';
  else if (tb.withdrawalsLocked) walletTxt = `Terkunci · sisa ${tb.tasksToGo != null ? tb.tasksToGo : '?'} task approved (${fmtNum(tb.approvedTasks)} approved)`;
  else if (!tb.payoutAddressSet) walletTxt = 'Payout address belum diisi';
  else walletTxt = 'Siap withdraw';
  setTxt('pcardTurboWallet', walletTxt);
  setTxt('pcardTurboGate', tb.likesGate ? 'Tertutup — like TikTok dilewati (Liked videos = Everyone)' : 'Terbuka');
  setTxt('pcardTurboErrors', `${fmtNum(tb.errorCount)}${tb.lastError ? ' · ' + tb.lastError : ''}`);
  setTxt('pcardTurboWithdraw', fmtAutoWithdraw('turbo', s));
  setTxt('pcardTurboTask', fmtTaskLine(turboInfo.enabled ? tb.currentTask : null, 'turbo'));
}

// ── Render: Log aktivitas ─────────────────────────────────────────────────────
function logsForPlatform(s, platform) {
  if (!s) return [];
  if (platform === 'prs') return Array.isArray(s.logsPrs) ? s.logsPrs : (Array.isArray(s.logs) ? s.logs : []);
  if (platform === 'foxi') return Array.isArray(s.logsFoxi) && s.logsFoxi.length ? s.logsFoxi : (Array.isArray(s.foxi?.logs) ? s.foxi.logs : []);
  if (platform === 'turbo') return Array.isArray(s.logsTurbo) && s.logsTurbo.length ? s.logsTurbo : (Array.isArray(s.turbo?.logs) ? s.turbo.logs : []);
  return Array.isArray(s.logs) ? s.logs : [];
}

function getFilteredLogs(s) {
  const platform = window.__logFilterPlatform || 'all';
  let logs = logsForPlatform(s, platform);
  if (window.__logFilterMode === 'warn') logs = logs.filter(l => l.level === 'warn' || l.level === 'error');
  return logs;
}

function applyLogTabUI() {
  const platform = window.__logFilterPlatform || 'all';
  const warn = window.__logFilterMode === 'warn';
  const map = { all: tabLogAll, prs: tabLogPrs, foxi: tabLogFoxi, turbo: tabLogTurbo };
  Object.entries(map).forEach(([k, el]) => {
    if (!el) return;
    const active = k === platform;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', String(active));
  });
  if (tabLogWarn) {
    tabLogWarn.classList.toggle('active', warn);
    tabLogWarn.setAttribute('aria-selected', String(warn));
  }
}

function renderLogBox(logs, warnOnly, platform) {
  if (!logTerminal) return;
  if (logs.length === 0) {
    const msg = warnOnly
      ? 'Tidak ada log yang perlu perhatian.'
      : (platform === 'all' ? 'Belum ada log aktivitas.' : `Belum ada log ${MODE_LABELS[platform] || platform}.`);
    logTerminal.innerHTML = `<div class="log-empty">${escapeHtml(msg)}</div>`;
    return;
  }
  const renderRow = (item) => {
    const rawLvl = item.level || 'info';
    const label  = LEVEL_LABELS[rawLvl] || rawLvl;
    const cleanMsg = String(item.msg || '').replace(/^Recheck @/i, '@');
    return `
      <div class="log-row">
        <span class="log-time">${escapeHtml(item.time)}</span>
        <span class="log-badge ${escapeHtml(rawLvl)}">${escapeHtml(label)}</span>
        <span class="log-msg">${escapeHtml(cleanMsg)}</span>
      </div>
    `;
  };

  const chunks = [];
  let recheckBuf = [];
  const flushBuf = () => {
    if (recheckBuf.length >= 2) {
      chunks.push(`
        <details class="log-group">
          <summary class="log-group-summary">
            <span>Recheck My Tasks: ${recheckBuf.length} akun dicek</span>
            <span class="log-group-hint">Tampilkan ${recheckBuf.length} baris</span>
          </summary>
          <div class="log-group-items">${recheckBuf.map(renderRow).join('')}</div>
        </details>
      `);
    } else {
      recheckBuf.forEach(item => chunks.push(renderRow(item)));
    }
    recheckBuf = [];
  };

  for (const item of logs) {
    if (/^Recheck @/i.test(item.msg || '')) {
      recheckBuf.push(item);
    } else {
      flushBuf();
      chunks.push(renderRow(item));
    }
  }
  flushBuf();
  logTerminal.innerHTML = chunks.join('');
}

// ── Render utama ──────────────────────────────────────────────────────────────
function renderState(s) {
  if (!s) return;
  // Gerbang lisensi: jika lisensi kedaluwarsa/tidak valid saat dashboard terbuka, arahkan ke aktivasi.
  if (s.license && s.license.valid === false && typeof location !== 'undefined' && /^chrome-extension:/i.test(location.protocol || '')) {
    location.replace('license.html?next=dashboard.html');
    return;
  }
  renderLicenseInfo(s.license);
  currentState = s;
  renderUpdateBanner(s.update);

  const fx = s.foxi || {};
  const tb = s.turbo || {};
  const activeModes = enabledModeKeys(s);
  const activeMode = inferActiveMode(s) || (activeModes.length === 1 ? activeModes[0] : 'prs');
  const modeNames = activeModes.map(k => MODE_LABELS[k]);

  // ── Masthead ──
  if (dashBrandKicker) {
    dashBrandKicker.textContent = activeModes.length === 3
      ? '3 Platform · PR.Social + FoxiGrow + TurboAbonnes'
      : (activeModes.length ? `${activeModes.length} Platform · ${modeNames.join(' + ')}` : 'Monitor · tidak ada mode aktif');
  }
  setToneClass(dashTopbarLinkPrs, modeEnabled(s, 'prs') ? 'on' : 'off');
  setToneClass(dashTopbarLinkFoxi, modeEnabled(s, 'foxi') ? 'on' : 'off');
  setToneClass(dashTopbarLinkTurbo, modeEnabled(s, 'turbo') ? 'on' : 'off');

  // ── Status mesin (global) ──
  const running = !!s.running;
  const phase = s.phase || 'idle';
  const pauseType = phase === 'paused' ? String(s.pauseType || '') : '';
  const prsOn = modeEnabled(s, 'prs');
  const prsErr = s.lastError || '';
  const activeErr = s.lastError || fx.lastError || tb.lastError || '';
  const hasLimitError = !running && prsErr && /limit|try again later/i.test(prsErr);

  heroStatus.textContent = hasLimitError
    ? 'Platform terkena limit'
    : running
      ? (phase === 'paused'
          ? (pauseType === 'sleep' ? 'Bot tidur (jam tidur)' : (pauseType === 'safety' ? 'Bot dijeda keamanan' : 'Bot jeda'))
          : (phase === 'reconnecting' ? 'Koneksi terputus' : 'Bot bekerja'))
      : 'Bot istirahat';

  const stampState = hasLimitError ? 'error' : running ? (phase === 'paused' || phase === 'reconnecting' ? 'paused' : 'running') : 'idle';
  if (dashStamp) dashStamp.dataset.state = stampState;
  if (dashStampText) {
    dashStampText.textContent = hasLimitError
      ? 'LIMIT'
      : !running
        ? 'SIAGA'
        : phase === 'paused'
          ? 'JEDA'
          : phase === 'reconnecting'
            ? 'OFF'
            : 'JALAN';
  }
  if (dashStampTime) dashStampTime.textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const lastActionTxt = (activeMode === 'foxi' ? (fx.logs && fx.logs[0] && fx.logs[0].msg) : activeMode === 'turbo' ? (tb.logs && tb.logs[0] && tb.logs[0].msg) : (s.logsPrs && s.logsPrs[0] && s.logsPrs[0].msg)) || (Array.isArray(s.logs) && s.logs[0] && s.logs[0].msg) || '';
  if (dashLastAction) {
    const lastTxt = lastActionTxt ? `Terakhir (${MODE_LABELS[activeMode] || 'semua'}): ${lastActionTxt}` : 'Terakhir: belum ada aktivitas.';
    dashLastAction.textContent = lastTxt;
    dashLastAction.title = lastActionTxt;
  }
  document.body.classList.toggle('is-idle', !running);
  document.body.classList.toggle('is-paused', running && phase === 'paused');

  if (btnStart) btnStart.classList.toggle('hidden', running);
  if (btnStop) btnStop.classList.toggle('hidden', !running);

  // Alert banner (error terakhir mode aktif / PR.Social)
  if (prsErr && (hasLimitError || (!running && phase !== 'paused'))) {
    alertTitle.textContent = hasLimitError ? 'Peringatan Limit Platform' : 'Pemberitahuan Bot';
    alertText.textContent = prsErr;
    alertBanner.classList.remove('hidden');
  } else if (activeErr && !running && phase !== 'paused') {
    alertTitle.textContent = 'Pemberitahuan Bot';
    alertText.textContent = activeErr;
    alertBanner.classList.remove('hidden');
  } else {
    alertBanner.classList.add('hidden');
  }

  // Mode chips
  ['prs', 'foxi', 'turbo'].forEach(mode => {
    const info = modeStatusInfo(s, mode);
    const chip = document.getElementById('chip' + mode.charAt(0).toUpperCase() + mode.slice(1));
    const st = document.getElementById('chip' + mode.charAt(0).toUpperCase() + mode.slice(1) + 'State');
    setToneClass(chip, info.tone);
    if (st) st.textContent = info.badge;
    if (chip) chip.title = info.text;
  });
  if (modeChipsNote) {
    modeChipsNote.textContent = activeModes.length === 0
      ? 'Tidak ada mode aktif — nyalakan minimal satu switch mode di popup.'
      : (activeModes.length === 1
          ? `Hanya mode ${MODE_LABELS[activeModes[0]]} yang aktif.`
          : `${activeModes.length} mode aktif (${modeNames.join(' + ')}) — dikerjakan bergiliran; jeda satu mode tidak menghentikan mode lain.`);
  }

  // Recheck My Tasks Banner (khusus PR.Social)
  const rc = s.recheck;
  if (prsOn && rc && (rc.active || (running && (phase === 'paused' || s.isFollowLimited) && rc.summary))) {
    recheckBanner.classList.remove('hidden');
    recheckDot.classList.toggle('active', !!rc.active);
    if (rc.active) {
      recheckTitle.textContent = 'Recheck PR.Social My Tasks';
      recheckDesc.textContent  = rc.currentUser ? `Memastikan follow akun @${rc.currentUser}...` : 'Membuka halaman My Tasks...';
      recheckCount.textContent = `${rc.done}/${rc.total}`;
    } else {
      recheckTitle.textContent = 'Recheck My Tasks Selesai';
      recheckDesc.textContent  = rc.summary;
      recheckCount.textContent = `${rc.done}/${rc.total}`;
    }
  } else {
    recheckBanner.classList.add('hidden');
  }

  // ── Saldo & pendapatan 3 platform ──
  if (dashEarnSync) dashEarnSync.textContent = '3 platform';
  setToneClass(earnRowPrs, prsOn ? 'on' : 'off');
  if (earnPrsFigure) earnPrsFigure.textContent = fmtUsd(s.earnedTotal);
  if (earnPrsSub) earnPrsSub.textContent = `Hari ini +${fmtUsd(s.earnedToday)} · Ditarik ${s.withdrawnUsd != null ? fmtUsd(s.withdrawnUsd) : '—'} · Saldo ${s.balanceUsd != null ? fmtUsd(s.balanceUsd) : '—'} · Tinjauan ${fmtNum(s.pendingReviewCount)} task (${fmtUsd(s.pendingReviewUsd)})`;

  const foxiOn = modeEnabled(s, 'foxi');
  setToneClass(earnRowFoxi, foxiOn ? 'on' : 'off');
  if (earnFoxiFigure) earnFoxiFigure.textContent = fx.walletOk ? fmtUsd(fx.balanceUsd) : (foxiOn ? '—' : '$0.0000');
  if (earnFoxiSub) {
    const extra = fx.walletOk
      ? `Hari ini +${fmtUsd(fx.earnedToday)} · Total ${fmtUsd(fx.earnedTotal)} · Ditarik ${fmtUsd(fx.withdrawnUsd || 0)}${Number(fx.withdrawnCount) ? ` (${fmtNum(fx.withdrawnCount)}×)` : ''}${fx.points != null ? ` · ${Number(fx.points).toFixed(2)} FG` : ''}`
      : (fx.walletError || (foxiOn ? (fx.walletOk ? '' : 'Saldo belum dimuat — buka tab FoxiGrow di popup atau login foxigrow.com.') : 'Mode nonaktif.'));
    earnFoxiSub.textContent = extra;
  }

  const turboOn = modeEnabled(s, 'turbo');
  setToneClass(earnRowTurbo, turboOn ? 'on' : 'off');
  if (earnTurboFigure) earnTurboFigure.textContent = tb.walletOk ? fmtEur(tb.balanceEur) : (turboOn ? '—' : '€0.0000');
  if (earnTurboSub) {
    earnTurboSub.textContent = tb.walletOk
      ? `Dalam tinjauan ${fmtEur(tb.inReviewEur)} · Hari ini +${fmtEur(tb.earnedToday)} · Total ${fmtEur(tb.earnedTotal)} · Ditarik ${fmtEur(tb.withdrawnEur || 0)}${Number(tb.withdrawnCount) ? ` (${fmtNum(tb.withdrawnCount)}×)` : ''}`
      : (tb.loginNeeded ? 'Perlu login app.turboabonnes.com di browser ini.' : (tb.walletError || (turboOn ? 'Saldo belum dimuat — buka tab TurboAbonnes di popup.' : 'Mode nonaktif.')));
  }

  // ── Kartu 3 platform ──
  renderPlatformCards(s);

  // ── Alur kerja (label mengikuti mode yang sedang dikerjakan) ──
  const pipeCfg = PIPELINE[activeMode] || PIPELINE.prs;
  if (pipelineModeTag) pipelineModeTag.textContent = pipeCfg.tag;
  pipelineLabels.forEach((el, i) => { el.textContent = pipeCfg.labels[i] || ''; });
  const stepIdx = running ? (PHASE_STEP_INDEX[phase] ?? -1) : -1;
  pipelineSteps.forEach((el, idx) => {
    el.classList.toggle('done', stepIdx > idx);
    el.classList.toggle('active', stepIdx === idx);
  });

  // ── Catatan aktivitas (filter platform + perlu perhatian) ──
  const platform = window.__logFilterPlatform || 'all';
  const warnOnly = window.__logFilterMode === 'warn';
  const baseLogs = logsForPlatform(s, platform);
  const warnLogs = baseLogs.filter(l => l.level === 'warn' || l.level === 'error');
  if (warnCountBadge) warnCountBadge.textContent = String(warnLogs.length);
  if (logScopeTag) {
    logScopeTag.textContent = platform === 'all' ? 'semua platform' : MODE_LABELS[platform] || platform;
    if (warnOnly) logScopeTag.textContent += ' · perlu perhatian';
  }
  applyLogTabUI();
  renderLogBox(warnOnly ? warnLogs : baseLogs, warnOnly, platform);

  // ── Penyetelan cepat (PR.Social) ──
  const isLocked = running || phase === 'paused';
  if (settingsLockNotice) settingsLockNotice.classList.toggle('hidden', !isLocked);

  const hourMax = s.maxPerHour ?? 12;
  const dayMax = s.maxPerDay ?? 100;
  cfgHour.disabled = isLocked;
  cfgHourNum.disabled = isLocked;
  cfgDay.disabled = isLocked;
  cfgDayNum.disabled = isLocked;
  cfgMinRewardOn.disabled = isLocked;
  cfgMinRewardVal.disabled = isLocked || !cfgMinRewardOn.checked;
  ['cfgFollowOn', 'cfgLikeOn', 'cfgLikeHour', 'cfgLikeDay', 'cfgCommentOn', 'cfgCommentHour', 'cfgCommentDay'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = isLocked;
  });
  if (isLocked) {
    cfgHour.value = hourMax;
    cfgHourNum.value = hourMax;
    cfgDay.value = dayMax;
    cfgDayNum.value = dayMax;
    updateSliderFill(cfgHour, hourMax, Number(cfgHour.min) || 1, 20, '#1f5841');
    updateSliderFill(cfgDay, dayMax, Number(cfgDay.min) || 50, 200, '#74500f');
  } else {
    const minH = Math.max(1, s.followsThisHour ?? 0);
    cfgHour.min = minH;
    cfgHourNum.min = minH;
    if (document.activeElement !== cfgHourNum && Number(cfgHourNum.value) < minH) {
      cfgHourNum.value = minH;
      cfgHour.value = minH;
      updateSliderFill(cfgHour, minH, minH, 20, '#1f5841');
    }
    const minD = Math.max(50, s.followsToday ?? 0, Number(cfgHourNum.value) || 1);
    cfgDay.min = minD;
    cfgDayNum.min = minD;
    if (document.activeElement !== cfgDayNum && Number(cfgDayNum.value) < minD) {
      cfgDayNum.value = minD;
      cfgDay.value = minD;
      updateSliderFill(cfgDay, minD, minD, 200, '#74500f');
    }
  }
  if (settingsSummary) settingsSummary.textContent = `${hourMax}/jam, ${dayMax}/hari`;

  // Phase subtitle
  phaseText.textContent = running
    ? `Fase saat ini (${MODE_LABELS[activeMode] || 'semua'}): ${PHASE_NAMES[phase] || phase}`
    : `Fase saat ini: ${PHASE_NAMES[phase] || phase}`;

  updateTimers();
}

// ── Timer & banner cooldown ───────────────────────────────────────────────────
function updateTimers() {
  if (!currentState) return;
  if (dashStampTime) {
    dashStampTime.textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }

  // Runtime
  if (currentState.running && currentState.startedAt) {
    kpiRuntime.textContent = `Durasi aktif: ${fmtDuration(Date.now() - currentState.startedAt)}`;
    kpiRuntime.classList.remove('hidden');
  } else {
    kpiRuntime.classList.add('hidden');
  }

  // Cooldown banner global / PR.Social
  const s = currentState;
  const running = !!s.running;
  const prsOn = modeEnabled(s, 'prs');
  const fcUntil = prsOn ? (s.followCooldownUntil || s.igFollowLimitUntil || 0) : 0;
  if (running && s.phase === 'paused' && s.pauseUntil > 0) {
    const rem = Math.max(0, s.pauseUntil - Date.now());
    const isDaily = s.pauseType === 'daily';
    const isSafety = s.pauseType === 'safety';
    const isSleep = s.pauseType === 'sleep';
    const isFoxiGate = s.pauseType === 'foxi_gate';
    const timeStr = new Date(s.pauseUntil).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    cooldownTitle.textContent = isSleep
      ? 'JAM TIDUR AKTIF (SEMUA MODE DIJEDA)'
      : isSafety
        ? 'JEDA KEAMANAN GLOBAL (SEMUA MODE)'
        : isFoxiGate
          ? 'JEDA FOXIGROW'
          : isDaily ? 'JEDA 24 JAM PR.SOCIAL (KUOTA HARIAN TERCAPAI)' : 'JEDA 1 JAM PR.SOCIAL (KUOTA PER JAM TERCAPAI)';
    cooldownDesc.textContent = isSleep
      ? `Semua mode lanjut otomatis pukul ${timeStr} WIB`
      : isSafety
        ? `Semua mode dijeda total untuk keamanan akun · lanjut otomatis pukul ${timeStr}`
        : isFoxiGate
          ? `Mode FoxiGrow lanjut otomatis pada pukul ${timeStr}`
          : isDaily
            ? `Bot PR.Social otomatis melanjutkan besok pada pukul ${timeStr}`
            : `Bot PR.Social otomatis melanjutkan pada pukul ${timeStr}`;
    cooldownClock.textContent = fmtDuration(rem);
    cooldownBanner.classList.remove('hidden');
  } else if (fcUntil > Date.now()) {
    const rem = Math.max(0, fcUntil - Date.now());
    const remMin = Math.max(1, Math.ceil(rem / 60000));
    const reasonText = s.followCooldownReason === 'ig_warning' ? 'Peringatan limit Instagram' : 'Batas per jam PR.Social tercapai';
    cooldownTitle.textContent = `Follow IG cooldown, ${remMin}m tersisa (${reasonText})`;
    cooldownDesc.textContent  = 'PR.Social: follow Instagram dijeda sementara, task lain tetap jalan';
    cooldownClock.textContent = fmtDuration(rem);
    cooldownBanner.classList.remove('hidden');
  } else if (prsOn && running && (s.quota?.follow?.nextReadyAt || 0) > Date.now()) {
    const rem = Math.max(0, s.quota.follow.nextReadyAt - Date.now());
    cooldownTitle.textContent = 'Jeda antar Follow PR.Social';
    cooldownDesc.textContent  = s.waitReason || 'Menyebar kuota · Like & Komentar tetap jalan';
    cooldownClock.textContent = fmtDuration(rem);
    cooldownBanner.classList.remove('hidden');
  } else if (running && (s.waitUntilTs || 0) > Date.now()) {
    const rem = Math.max(0, s.waitUntilTs - Date.now());
    cooldownTitle.textContent = 'Jeda sementara';
    cooldownDesc.textContent  = s.waitReason || 'Menunggu siklus berikutnya';
    cooldownClock.textContent = fmtDuration(rem);
    cooldownBanner.classList.remove('hidden');
  } else {
    cooldownBanner.classList.add('hidden');
  }
}

// ── Sinkronisasi form setelan cepat (PR.Social) ───────────────────────────────
function syncSettingsForm(cfg) {
  if (!cfg) return;
  const h = cfg.maxPerHour ?? 12;
  const d = cfg.maxPerDay ?? 100;
  cfgHour.value = h;
  cfgHourNum.value = h;
  cfgDay.value = d;
  cfgDayNum.value = d;
  updateSliderFill(cfgHour, h, 1, 20, '#1f5841');
  updateSliderFill(cfgDay, d, 50, 200, '#74500f');

  cfgMinRewardOn.checked = !!cfg.minRewardEnabled;
  if (document.activeElement !== cfgMinRewardVal) {
    cfgMinRewardVal.value = (cfg.minRewardValue ?? 0.0019).toFixed(4);
  }
  cfgRewardBox.classList.toggle('disabled', !cfgMinRewardOn.checked);
  if (cfgRewardInputBox) cfgRewardInputBox.classList.toggle('is-disabled', !cfgMinRewardOn.checked);
  cfgMinRewardVal.disabled = !cfgMinRewardOn.checked || !isExtMode;

  const fOn = document.getElementById('cfgFollowOn');
  const lOn = document.getElementById('cfgLikeOn');
  const cOn = document.getElementById('cfgCommentOn');
  const lH  = document.getElementById('cfgLikeHour');
  const lD  = document.getElementById('cfgLikeDay');
  const cH  = document.getElementById('cfgCommentHour');
  const cD  = document.getElementById('cfgCommentDay');
  if (fOn) fOn.checked = cfg.followEnabled !== false;
  if (lOn) lOn.checked = cfg.likeEnabled !== false;
  if (cOn) cOn.checked = cfg.commentEnabled !== false;
  if (lH && document.activeElement !== lH) lH.value = cfg.likeMaxPerHour ?? 12;
  if (lD && document.activeElement !== lD) lD.value = cfg.likeMaxPerDay ?? 100;
  if (cH && document.activeElement !== cH) cH.value = cfg.commentMaxPerHour ?? 6;
  if (cD && document.activeElement !== cD) cD.value = cfg.commentMaxPerDay ?? 50;
  if (settingsSummary) settingsSummary.textContent = `${h}/jam, ${d}/hari`;
}

// ── Settings Persistence (Extension Mode) ─────────────────────────────────────
const clamp = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

async function persistSettings(normalizeInputs = true) {
  if (!isExtMode) return;
  if (currentState?.running || currentState?.phase === 'paused') return;

  const minH = Math.max(1, Number(cfgHourNum.min) || 1);
  const h    = clamp(cfgHourNum.value, minH, 20, minH);

  const minD = Math.max(Number(cfgDayNum.min) || 50, h);
  let d      = clamp(cfgDayNum.value, minD, 200, Math.max(100, minD));
  if (d < minD) d = minD;

  if (normalizeInputs) {
    cfgHour.value    = h;
    cfgHourNum.value = h;
    cfgDay.value     = d;
    cfgDayNum.value  = d;
    updateSliderFill(cfgHour, h, minH, 20, '#1f5841');
    updateSliderFill(cfgDay, d, minD, 200, '#74500f');
  }

  const rawMin = parseFloat(cfgMinRewardVal.value);
  const minVal = Number.isFinite(rawMin) && rawMin >= 0 ? Number(rawMin.toFixed(4)) : 0.0019;
  if (normalizeInputs) cfgMinRewardVal.value = minVal.toFixed(4);

  const fOn = document.getElementById('cfgFollowOn');
  const lOn = document.getElementById('cfgLikeOn');
  const cOn = document.getElementById('cfgCommentOn');
  const lH  = document.getElementById('cfgLikeHour');
  const lD  = document.getElementById('cfgLikeDay');
  const cH  = document.getElementById('cfgCommentHour');
  const cD  = document.getElementById('cfgCommentDay');

  const likeHourVal = clamp(lH?.value, 1, 20, 12);
  const likeDayVal  = Math.max(likeHourVal, clamp(lD?.value, 1, 200, 100));
  const commHourVal = clamp(cH?.value, 1, 20, 6);
  const commDayVal  = Math.max(commHourVal, clamp(cD?.value, 1, 200, 50));
  if (normalizeInputs) {
    if (lH) lH.value = likeHourVal;
    if (lD) lD.value = likeDayVal;
    if (cH) cH.value = commHourVal;
    if (cD) cD.value = commDayVal;
  }

  // Flat settings → service worker menyimpannya ke profil PR.Social (mode default).
  const res = await sendExt({
    type: 'SET_SETTINGS',
    settings: {
      mode: 'prs',
      maxPerHour: h,
      maxPerDay: d,
      followEnabled: fOn ? !!fOn.checked : true,
      likeEnabled: lOn ? !!lOn.checked : true,
      commentEnabled: cOn ? !!cOn.checked : true,
      likeMaxPerHour: likeHourVal,
      likeMaxPerDay: likeDayVal,
      commentMaxPerHour: commHourVal,
      commentMaxPerDay: commDayVal,
      minRewardEnabled: cfgMinRewardOn.checked,
      minRewardValue: minVal,
    },
  });

  if (res?.ok) {
    syncNote.textContent = 'Tersimpan ✓';
    syncNote.classList.add('saved');
    if (savedNoteTimer) clearTimeout(savedNoteTimer);
    savedNoteTimer = setTimeout(() => {
      syncNote.textContent = 'Tersimpan otomatis';
      syncNote.classList.remove('saved');
    }, 1400);
  }
}

function scheduleAutoSave(normalizeInputs = false) {
  if (!isExtMode) return;
  if (currentState?.running || currentState?.phase === 'paused') return;
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => persistSettings(normalizeInputs), 200);
}

// ── Mode Binding ──────────────────────────────────────────────────────────────
if (isExtMode) {
  modeBadge.classList.add('hidden');
  syncNote.textContent = 'Tersimpan otomatis';

  sendExt({ type: 'GET_STATE' }).then(r => { if (r?.state) renderState(r.state); });
  sendExt({ type: 'GET_SETTINGS' }).then(r => {
    if (!r?.ok) return;
    if (r.profiles) serverProfiles = r.profiles;
    syncSettingsForm(r.settings);
    if (currentState) renderState(currentState);
  });

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.type === 'STATE_UPDATE' && msg.state) renderState(msg.state);
  });

  setInterval(() => {
    sendExt({ type: 'GET_STATE' }).then(r => { if (r?.state) renderState(r.state); });
  }, 2000);

  let cachedDevLogsByDate = {};

  function formatLogsForCopy(logs, datePrefix = '') {
    if (!Array.isArray(logs) || logs.length === 0) return '';
    return logs.map(item => {
      const lvl = (item.level || 'info').toUpperCase();
      const dt = datePrefix ? `${datePrefix} ${item.time}` : item.time;
      return `[${dt}] [${lvl}] ${item.msg}`;
    }).join('\n');
  }

  async function copyTextToClipboard(text, btnEl) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (btnEl) {
        const span = btnEl.querySelector('span');
        const prev = span ? span.textContent : '';
        btnEl.classList.add('copied');
        if (span) span.textContent = 'Tersalin!';
        setTimeout(() => {
          btnEl.classList.remove('copied');
          if (span) span.textContent = prev;
        }, 1500);
      }
    } catch {}
  }

  function renderDevLogs(devLogsByDate) {
    cachedDevLogsByDate = devLogsByDate || {};
    const dates = Object.keys(cachedDevLogsByDate).sort().reverse();
    const prevSelected = devLogDateSelect.value;

    if (dates.length === 0) {
      if (devLogStatus) devLogStatus.textContent = 'Kosong';
      devLogDateSelect.innerHTML = '<option value="">Tidak ada tanggal</option>';
      devLogTerminal.innerHTML = '<div class="log-empty">Belum ada log developer tersimpan.</div>';
      return;
    }
    if (devLogStatus) devLogStatus.textContent = `${dates.length} hari`;

    devLogDateSelect.innerHTML = dates.map(d => `<option value="${esc(d)}">${esc(d)} (${cachedDevLogsByDate[d].length})</option>`).join('');
    const activeDate = dates.includes(prevSelected) ? prevSelected : dates[0];
    devLogDateSelect.value = activeDate;

    const list = Array.isArray(cachedDevLogsByDate[activeDate]) ? cachedDevLogsByDate[activeDate] : [];
    if (list.length === 0) {
      devLogTerminal.innerHTML = '<div class="log-empty">Tidak ada log pada tanggal ini.</div>';
      return;
    }

    devLogTerminal.innerHTML = list.map(item => {
      const rawLvl = item.level || 'info';
      const label  = LEVEL_LABELS[rawLvl] || rawLvl;
      return `
        <div class="log-row">
          <span class="log-time">${esc(item.time)}</span>
          <span class="log-badge ${esc(rawLvl)}">${esc(label)}</span>
          <span class="log-msg">${esc(item.msg)}</span>
        </div>
      `;
    }).join('');
  }

  function refreshDevLogs() {
    sendExt({ type: 'GET_DEV_LOGS' }).then(r => {
      if (r?.ok) renderDevLogs(r.devLogsByDate);
    });
  }

  // Filter log: tab platform + toggle "Perlu perhatian"
  applyLogTabUI();
  const bindLogPlatform = (el) => {
    if (!el) return;
    el.addEventListener('click', () => {
      window.__logFilterPlatform = el.dataset.logPlatform || 'all';
      applyLogTabUI();
      if (currentState) renderState(currentState);
    });
  };
  bindLogPlatform(tabLogAll);
  bindLogPlatform(tabLogPrs);
  bindLogPlatform(tabLogFoxi);
  bindLogPlatform(tabLogTurbo);
  if (tabLogWarn) {
    tabLogWarn.addEventListener('click', () => {
      window.__logFilterMode = window.__logFilterMode === 'warn' ? 'all' : 'warn';
      applyLogTabUI();
      if (currentState) renderState(currentState);
    });
  }

  btnStart.addEventListener('click', () => sendExt({ type: 'START_BOT' }));
  btnStop.addEventListener('click', () => sendExt({ type: 'STOP_BOT' }));
  btnClearLogs.addEventListener('click', () => sendExt({ type: 'CLEAR_LOGS' }));
  btnCopyLogs.addEventListener('click', () => {
    const logs = currentState ? getFilteredLogs(currentState) : [];
    copyTextToClipboard(formatLogsForCopy(logs), btnCopyLogs);
  });
  devLogDateSelect.addEventListener('change', () => renderDevLogs(cachedDevLogsByDate));
  btnCopyDevLogs.addEventListener('click', () => {
    const dateKey = devLogDateSelect.value;
    const text = formatLogsForCopy(cachedDevLogsByDate[dateKey] || [], dateKey);
    copyTextToClipboard(text, btnCopyDevLogs);
  });
  btnClearDevLogs.addEventListener('click', () => {
    const dateKey = devLogDateSelect.value;
    if (!dateKey) return;
    sendExt({ type: 'CLEAR_DEV_LOGS', date: dateKey }).then(r => {
      if (r?.ok) renderDevLogs(r.devLogsByDate);
    });
  });

  refreshDevLogs();
  setInterval(refreshDevLogs, 4000);

  settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    persistSettings(true);
  });

  cfgHour.addEventListener('input', () => {
    const minH = Math.max(1, Number(cfgHour.min) || 1);
    const v    = clamp(cfgHour.value, minH, 20, minH);
    cfgHourNum.value = v;
    updateSliderFill(cfgHour, v, minH, 20, '#1f5841');
    scheduleAutoSave(false);
  });
  cfgHour.addEventListener('change', () => persistSettings(true));
  cfgHourNum.addEventListener('input', () => {
    const minH = Math.max(1, Number(cfgHourNum.min) || 1);
    const v    = clamp(cfgHourNum.value, minH, 20, minH);
    cfgHour.value = v;
    updateSliderFill(cfgHour, v, minH, 20, '#1f5841');
    scheduleAutoSave(false);
  });
  cfgHourNum.addEventListener('blur', () => persistSettings(true));

  cfgDay.addEventListener('input', () => {
    const minD = Math.max(50, Number(cfgDay.min) || 50);
    const v    = clamp(cfgDay.value, minD, 200, minD);
    cfgDayNum.value = v;
    updateSliderFill(cfgDay, v, minD, 200, '#74500f');
    scheduleAutoSave(false);
  });
  cfgDay.addEventListener('change', () => persistSettings(true));
  cfgDayNum.addEventListener('input', () => {
    const minD = Math.max(50, Number(cfgDayNum.min) || 50);
    const raw  = Math.round(Number(cfgDayNum.value));
    if (Number.isFinite(raw) && raw >= minD && raw <= 200) {
      cfgDay.value = raw;
      updateSliderFill(cfgDay, raw, minD, 200, '#74500f');
      scheduleAutoSave(false);
    }
  });
  cfgDayNum.addEventListener('blur', () => persistSettings(true));

  cfgMinRewardOn.addEventListener('change', () => {
    cfgRewardBox.classList.toggle('disabled', !cfgMinRewardOn.checked);
    if (cfgRewardInputBox) cfgRewardInputBox.classList.toggle('is-disabled', !cfgMinRewardOn.checked);
    cfgMinRewardVal.disabled = !cfgMinRewardOn.checked;
    persistSettings(false);
  });
  cfgMinRewardVal.addEventListener('input', () => scheduleAutoSave(false));
  cfgMinRewardVal.addEventListener('change', () => persistSettings(true));

  const dF = document.getElementById('cfgFollowOn');
  const dL = document.getElementById('cfgLikeOn');
  const dC = document.getElementById('cfgCommentOn');
  const dLH = document.getElementById('cfgLikeHour');
  const dLD = document.getElementById('cfgLikeDay');
  const dCH = document.getElementById('cfgCommentHour');
  const dCD = document.getElementById('cfgCommentDay');
  [dF, dL, dC].forEach(sw => {
    if (!sw) return;
    sw.addEventListener('change', () => {
      if (!(dF?.checked || dL?.checked || dC?.checked)) {
        sw.checked = true;
        return;
      }
      persistSettings(false);
    });
  });
  [dLH, dLD, dCH, dCD].forEach(inp => {
    if (!inp) return;
    inp.addEventListener('input', () => scheduleAutoSave(false));
    inp.addEventListener('change', () => persistSettings(true));
  });

  const cfgMonitorOn = document.getElementById('cfgMonitorOn');
  const cfgMonitorTokenRow = document.getElementById('cfgMonitorTokenRow');
  const cfgMonitorTokenField = document.getElementById('cfgMonitorTokenField');
  const cfgBtnCopyToken = document.getElementById('cfgBtnCopyToken');
  if (cfgMonitorOn && cfgMonitorTokenRow && cfgMonitorTokenField && cfgBtnCopyToken) {
    sendExt({ type: 'GET_MONITOR' }).then(monRes => {
      if (monRes?.ok) {
        cfgMonitorOn.checked = !!monRes.enabled;
        cfgMonitorTokenField.value = monRes.token || '';
        cfgMonitorTokenRow.classList.toggle('hidden', !monRes.enabled);
      }
    });
    cfgMonitorOn.addEventListener('change', async () => {
      const res = await sendExt({ type: 'SET_MONITOR', enabled: cfgMonitorOn.checked });
      if (res?.ok) cfgMonitorTokenRow.classList.toggle('hidden', !res.enabled);
    });
    cfgBtnCopyToken.addEventListener('click', () => {
      copyTextToClipboard(cfgMonitorTokenField.value || '', cfgBtnCopyToken);
    });
  }

  if (btnCheckUpdate) {
    let dashResetTimer = null;
    btnCheckUpdate.addEventListener('click', async () => {
      if (dashResetTimer) clearTimeout(dashResetTimer);
      localDismissedUpdateVer = '';
      btnCheckUpdate.disabled = true;
      btnCheckUpdate.textContent = 'Memeriksa...';
      const res = await sendExt({ type: 'CHECK_UPDATE' });
      btnCheckUpdate.disabled = false;
      if (res?.ok && res.update) {
        renderUpdateBanner(res.update);
        btnCheckUpdate.textContent = res.update.lastError
          ? 'Gagal cek'
          : (res.update.hasUpdate ? 'Update ada!' : 'Sudah terbaru');
      } else {
        btnCheckUpdate.textContent = 'Gagal cek';
      }
      dashResetTimer = setTimeout(() => {
        btnCheckUpdate.textContent = 'Cek update';
      }, 3000);
    });
  }
} else {
  // Mode Localhost HTTP + SSE (http://localhost:8787)
  if (btnCheckUpdate) btnCheckUpdate.classList.add('hidden');
  modeBadge.textContent = 'LIVE · LOCALHOST';
  modeBadge.classList.remove('hidden');

  btnStart.disabled = true;
  btnStop.disabled = true;
  btnClearLogs.disabled = true;
  cfgHour.disabled = true;
  cfgHourNum.disabled = true;
  cfgDay.disabled = true;
  cfgDayNum.disabled = true;
  cfgMinRewardOn.disabled = true;
  cfgMinRewardVal.disabled = true;
  ['cfgFollowOn', 'cfgLikeOn', 'cfgLikeHour', 'cfgLikeDay', 'cfgCommentOn', 'cfgCommentHour', 'cfgCommentDay', 'cfgMonitorOn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = true;
  });
  syncNote.textContent = 'Read-Only (Kontrol lewat Ekstensi)';
  applyLogTabUI();

  const bindLogPlatform = (el) => {
    if (!el) return;
    el.addEventListener('click', () => {
      window.__logFilterPlatform = el.dataset.logPlatform || 'all';
      applyLogTabUI();
      if (currentState) renderState(currentState);
    });
  };
  bindLogPlatform(tabLogAll);
  bindLogPlatform(tabLogPrs);
  bindLogPlatform(tabLogFoxi);
  bindLogPlatform(tabLogTurbo);
  if (tabLogWarn) {
    tabLogWarn.addEventListener('click', () => {
      window.__logFilterMode = window.__logFilterMode === 'warn' ? 'all' : 'warn';
      applyLogTabUI();
      if (currentState) renderState(currentState);
    });
  }

  updateSliderFill(cfgHour, 10, 1, 20, '#1f5841');
  updateSliderFill(cfgDay, 100, 50, 200, '#74500f');

  fetch('/api/state' + MON_QS).then(r => r.json()).then(data => {
    renderState(data);
    syncSettingsForm(data);
  }).catch(() => {});

  const es = new EventSource('/api/stream' + MON_QS);
  es.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      renderState(data);
      syncSettingsForm(data);
    } catch {}
  };
  es.onerror = () => {
    modeBadge.textContent = 'RECONNECTING...';
    modeBadge.classList.add('reconnecting');
  };
  es.onopen = () => {
    modeBadge.textContent = 'LIVE · LOCALHOST';
    modeBadge.classList.remove('reconnecting');
  };
}

setInterval(updateTimers, 1000);

if (btnDismissUpdate) {
  btnDismissUpdate.addEventListener('click', async () => {
    const latest = currentState?.update?.latestVersion || '';
    if (latest) localDismissedUpdateVer = latest;
    if (updateBanner) updateBanner.classList.add('hidden');
    if (isExtMode) await sendExt({ type: 'DISMISS_UPDATE' });
  });
}

if (btnDownloadUpdate) {
  btnDownloadUpdate.addEventListener('click', async (event) => {
    if (!isExtMode) return;
    event.preventDefault();
    if (btnDownloadUpdate.getAttribute('aria-busy') === 'true') return;
    const previousText = btnDownloadUpdate.textContent;
    let res = null;
    btnDownloadUpdate.textContent = 'Menyiapkan...';
    btnDownloadUpdate.setAttribute('aria-busy', 'true');
    try {
      res = await sendExt({ type: 'GET_UPDATE_DOWNLOAD' });
      if (!res || !res.ok || !res.url) throw new Error((res && res.error) || 'Gagal menyiapkan unduhan');
      const response = await fetch(res.url, {
        headers: res.headers || {},
        cache: 'no-store',
        redirect: 'follow',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = res.filename || 'Tuntasin-update.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
      btnDownloadUpdate.textContent = 'Terunduh ✓';
      setTimeout(() => { btnDownloadUpdate.textContent = previousText; }, 3000);
    } catch (err) {
      btnDownloadUpdate.textContent = previousText;
      const fallback = safeHttpUrl(res && res.pageUrl)
        || safeHttpUrl(currentState?.update?.pageUrl)
        || safeHttpUrl(btnDownloadUpdate.getAttribute('href'))
        || 'https://github.com/';
      window.open(fallback, '_blank', 'noopener');
    } finally {
      btnDownloadUpdate.removeAttribute('aria-busy');
    }
  });
}
