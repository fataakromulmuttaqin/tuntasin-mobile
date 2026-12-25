/**
 * Tuntasin — Popup Script
 * 4 tab: PR Social, FoxiGrow, TurboAbonnes (ringkasan + setelan masing-masing mode),
 * Setelan (global: switch mode bot multi-aktif, jam tidur, web monitor). Setelan tiap mode terpisah.
 */

const send = msg => chrome.runtime.sendMessage(msg).catch(() => null);

// ── DOM Refs ──────────────────────────────────────────────────────────────────
const screenEl        = document.getElementById('appScreen');
const statusCard      = document.getElementById('statusCard');
const statusLabel     = document.getElementById('statusLabel');
const statusTime      = document.getElementById('statusTime');
const tabMeta         = document.getElementById('tabMeta');
const brandKicker     = document.getElementById('brandKicker');
const tabs            = Array.from(document.querySelectorAll('.tab'));
const views           = Array.from(document.querySelectorAll('.view'));
const tabPrs          = document.getElementById('tabPrs');
const tabFoxi         = document.getElementById('tabFoxi');
const tabTurbo        = document.getElementById('tabTurbo');

const cooldownBox     = document.getElementById('cooldownBox');
const cooldownTag     = document.getElementById('cooldownTag');
const cooldownSub     = document.getElementById('cooldownSub');
const cooldownTimer   = document.getElementById('cooldownTimer');
const recheckBox      = document.getElementById('recheckBox');
const recheckDot      = document.getElementById('recheckDot');
const recheckText     = document.getElementById('recheckText');

const syncLabel       = document.getElementById('syncLabel');
const statEarnedTotal = document.getElementById('statEarnedTotal');
const statEarnedAll   = document.getElementById('statEarnedAll');
const statPendingReview = document.getElementById('statPendingReview');
const statWithdrawn     = document.getElementById('statWithdrawn');
const statSessionCount  = document.getElementById('statSessionCount');

const tickerLabel     = document.getElementById('tickerLabel');
const tickerTask      = document.getElementById('tickerTask');
const tickerAccount   = document.getElementById('tickerAccount');
const tickerReward    = document.getElementById('tickerReward');
const tickerStage     = document.getElementById('tickerStage');
const platformRowsEl  = document.getElementById('platformRows');
const notesListEl     = document.getElementById('notesList');

// PR Social / FoxiGrow / TurboAbonnes mode banners
const prsModeBanner   = document.getElementById('prsModeBanner');
const prsModeText     = document.getElementById('prsModeText');
const toggleModePrs   = document.getElementById('toggleModePrs');
const foxiModeBanner  = document.getElementById('foxiModeBanner');
const foxiModeText    = document.getElementById('foxiModeText');
const toggleModeFoxi  = document.getElementById('toggleModeFoxi');
const turboModeBanner = document.getElementById('turboModeBanner');
const turboModeText   = document.getElementById('turboModeText');
const toggleModeTurbo = document.getElementById('toggleModeTurbo');
// Switch mode ada di banner tab masing-masing (PR Social / FoxiGrow / TurboAbonnes); tab Setelan tidak punya switch mode.

// FoxiGrow summary widgets (semua data dari state.foxi — bukan state PR.Social)
const foxiSyncLabel    = document.getElementById('foxiSyncLabel');
const foxiBalanceUsd   = document.getElementById('foxiBalanceUsd');
const foxiPoints       = document.getElementById('foxiPoints');
const foxiEarnToday    = document.getElementById('foxiEarnToday');
const foxiEarnAll      = document.getElementById('foxiEarnAll');
const foxiWithdrawn    = document.getElementById('foxiWithdrawn');
const foxiTaskCount    = document.getElementById('foxiTaskCount');
const foxiSessionCount = document.getElementById('foxiSessionCount');
const foxiWalletNote   = document.getElementById('foxiWalletNote');
const foxiHistoryList  = document.getElementById('foxiHistory');
const foxiHistoryMeta  = document.getElementById('foxiHistoryMeta');
const foxiRedditNote   = document.getElementById('foxiRedditNote');
const foxiRedditStage  = document.getElementById('foxiRedditStage');
const foxiCooldownBox = document.getElementById('foxiCooldownBox');
const foxiCooldownTag = document.getElementById('foxiCooldownTag');
const foxiCooldownSub = document.getElementById('foxiCooldownSub');
const foxiCooldownTimer = document.getElementById('foxiCooldownTimer');
const foxiTickerLabel = document.getElementById('foxiTickerLabel');
const foxiTickerTask  = document.getElementById('foxiTickerTask');
const foxiTickerReward = document.getElementById('foxiTickerReward');
const foxiTickerStage = document.getElementById('foxiTickerStage');
const foxiTickerPulse = document.getElementById('foxiTickerPulse');
const foxiNotesList   = document.getElementById('foxiNotes');

// TurboAbonnes summary widgets (semua data dari state.turbo)
const turboSyncLabel    = document.getElementById('turboSyncLabel');
const turboBalanceEur   = document.getElementById('turboBalanceEur');
const turboInReview     = document.getElementById('turboInReview');
const turboEarnToday    = document.getElementById('turboEarnToday');
const turboEarnAll      = document.getElementById('turboEarnAll');
const turboWithdrawn    = document.getElementById('turboWithdrawn');
const turboTaskCount    = document.getElementById('turboTaskCount');
const turboSessionCount = document.getElementById('turboSessionCount');
const turboDailyCount   = document.getElementById('turboDailyCount');
const turboWalletNote   = document.getElementById('turboWalletNote');
const turboHistoryList  = document.getElementById('turboHistory');
const turboHistoryMeta  = document.getElementById('turboHistoryMeta');
const turboCooldownBox  = document.getElementById('turboCooldownBox');
const turboCooldownTag  = document.getElementById('turboCooldownTag');
const turboCooldownSub  = document.getElementById('turboCooldownSub');
const turboCooldownTimer = document.getElementById('turboCooldownTimer');
const turboTickerLabel  = document.getElementById('turboTickerLabel');
const turboTickerTask   = document.getElementById('turboTickerTask');
const turboTickerReward = document.getElementById('turboTickerReward');
const turboTickerStage  = document.getElementById('turboTickerStage');
const turboTickerPulse  = document.getElementById('turboTickerPulse');
const turboNotesList    = document.getElementById('turboNotes');

const btnStart        = document.getElementById('btnStart');
const btnStartLabel   = document.getElementById('btnStartLabel');
const btnStop         = document.getElementById('btnStop');
const btnMonitor      = document.getElementById('btnMonitor');

const lockNotices     = Array.from(document.querySelectorAll('.mode-lock'));
const saveStatusEls   = Array.from(document.querySelectorAll('.js-save-status'));
const settingsLockNotice = lockNotices[0] || null;
const saveStatus      = saveStatusEls[0] || null;

const toggleAutoWithdraw = document.getElementById('toggleAutoWithdraw');
const inputAutoWithdrawMin = document.getElementById('inputAutoWithdrawMin');
const autoWithdrawRow = document.getElementById('autoWithdrawRow');
const autoWithdrawInputBox = document.getElementById('autoWithdrawInputBox');
const autoWithdrawNote = document.getElementById('autoWithdrawNote');
const foxiToggleAutoWithdraw = document.getElementById('foxiToggleAutoWithdraw');
const foxiInputAutoWithdrawMin = document.getElementById('foxiInputAutoWithdrawMin');
const foxiInputAutoWithdrawAddress = document.getElementById('foxiInputAutoWithdrawAddress');
const foxiAutoWithdrawRow = document.getElementById('foxiAutoWithdrawRow');
const foxiAutoWithdrawInputBox = document.getElementById('foxiAutoWithdrawInputBox');
const foxiAutoWithdrawNote = document.getElementById('foxiAutoWithdrawNote');
const turboToggleAutoWithdraw = document.getElementById('turboToggleAutoWithdraw');
const turboInputAutoWithdrawMin = document.getElementById('turboInputAutoWithdrawMin');
const turboInputAutoWithdrawCode = document.getElementById('turboInputAutoWithdrawCode');
const turboAutoWithdrawRow = document.getElementById('turboAutoWithdrawRow');
const turboAutoWithdrawInputBox = document.getElementById('turboAutoWithdrawInputBox');
const turboAutoWithdrawNote = document.getElementById('turboAutoWithdrawNote');
const toggleSleep      = document.getElementById('toggleSleep');
const inputSleepStart  = document.getElementById('inputSleepStart');
const inputSleepEnd    = document.getElementById('inputSleepEnd');
const sleepRange       = document.getElementById('sleepRange');
const sleepNote        = document.getElementById('sleepNote');
const toggleFastMode   = document.getElementById('toggleFastMode');
const fastModeNote     = document.getElementById('fastModeNote');

const sliderMax       = document.getElementById('sliderMax');
const inputMax        = document.getElementById('inputMax');
const sliderMaxDay    = document.getElementById('sliderMaxDay');
const inputMaxDay     = document.getElementById('inputMaxDay');

const updateBanner     = document.getElementById('updateBanner');
const updateBadgeText  = document.getElementById('updateBadgeText');
const updateCurrentVer = document.getElementById('updateCurrentVer');
const updateChangelog  = document.getElementById('updateChangelog');
const updateMeta       = document.getElementById('updateMeta');
const btnDownloadUpdate = document.getElementById('btnDownloadUpdate');
const linkReleaseNotes = document.getElementById('linkReleaseNotes');
const btnDismissUpdate = document.getElementById('btnDismissUpdate');
const btnCheckUpdate   = document.getElementById('btnCheckUpdate');
const appVersionLabel  = document.getElementById('appVersionLabel');
const licenseLine      = document.getElementById('licenseLine');
const licenseText      = document.getElementById('licenseText');
const licenseExtra     = document.getElementById('licenseExtra');

// ── Consts & State ────────────────────────────────────────────────────────────
const PHASE_LABELS = {
  idle:               'Siap dijalankan',
  clicking_start:     'Mengambil task PR.Social...',
  waiting_link:       'Membaca detail task...',
  opening_instagram:  'Membuka akun target...',
  waiting_follow:     'Menjalankan aksi di target...',
  returning_prsocial: 'Mengambil bukti...',
  clicking_check:     'Verifikasi / kirim bukti...',
  foxi_pick:          'Memilih quest FoxiGrow...',
  foxi_claim:         'Mengklaim quest FoxiGrow...',
  foxi_act:           'Mengerjakan target FoxiGrow...',
  foxi_verify:        'Verifikasi / kirim bukti FoxiGrow...',
  turbo_pick:         'Memilih task TurboAbonnes...',
  turbo_claim:        'Mengambil task TurboAbonnes...',
  turbo_act:          'Mengerjakan target TurboAbonnes...',
  turbo_verify:       'Verifikasi / kirim bukti TurboAbonnes...',
  paused:             'Dalam masa jeda kuota',
  reconnecting:       'Koneksi terputus',
};

const STAGE_LABELS = {
  idle: 'siaga',
  starting: 'menyiapkan',
  opening_target: 'membuka',
  acting: 'aksi',
  verifying: 'verifikasi',
  screenshot: 'bukti',
  uploading: 'unggah',
};

const PLATFORM_ROWS = [
  { key: 'instagram', mark: 'IG', name: 'Instagram', fallbackFollow: 12 },
  { key: 'tiktok',    mark: 'TT', name: 'TikTok',    fallbackFollow: 10 },
  { key: 'youtube',   mark: 'YT', name: 'YouTube',   fallbackFollow: 11 },
  { key: 'telegram',  mark: 'TG', name: 'Telegram',  fallbackFollow: 11 },
];
const PLATFORM_MARKS = { tiktok: 'TT', instagram: 'IG', youtube: 'YT', telegram: 'TG', twitter: 'X', other: 'LN' };

// Konfigurasi elemen setelan per mode (ID berbeda di tiap tab)
const MODE_SETTINGS = {
  prs: {
    key: 'prs', label: 'PR Social',
    follow: 'toggleFollow', like: 'toggleLike', comment: 'toggleComment', view: 'toggleView', other: 'toggleOther',
    platformTogglesId: 'platformToggles', platformLimitsId: 'platformLimitsList',
    minRewardToggle: 'toggleMinReward', minRewardInput: 'inputMinReward', minRewardRow: 'rewardRow', minRewardBox: 'rewardInputBox',
    highValueToggle: 'toggleHighValue', highValueInput: 'inputHighValueMin', highValueRow: 'highValueRow', highValueBox: 'highValueInputBox', highValueStat: 'highValueStat',
    autoWithdrawToggle: 'toggleAutoWithdraw', autoWithdrawInput: 'inputAutoWithdrawMin', autoWithdrawRow: 'autoWithdrawRow',
    autoWithdrawInputBox: 'autoWithdrawInputBox', autoWithdrawNote: 'autoWithdrawNote',
  },
  foxi: {
    key: 'foxi', label: 'FoxiGrow',
    follow: 'foxiToggleFollow', like: 'foxiToggleLike', comment: 'foxiToggleComment', view: 'foxiToggleView', other: 'foxiToggleOther',
    platformTogglesId: 'foxiPlatformToggles', platformLimitsId: 'foxiPlatformLimitsList',
    minRewardToggle: 'foxiToggleMinReward', minRewardInput: 'foxiInputMinReward', minRewardRow: 'foxiRewardRow', minRewardBox: 'foxiRewardInputBox',
    highValueToggle: 'foxiToggleHighValue', highValueInput: 'foxiInputHighValueMin', highValueRow: 'foxiHighValueRow', highValueBox: 'foxiHighValueInputBox', highValueStat: 'foxiHighValueStat',
    autoWithdrawToggle: 'foxiToggleAutoWithdraw', autoWithdrawInput: 'foxiInputAutoWithdrawMin', autoWithdrawAddress: 'foxiInputAutoWithdrawAddress',
    autoWithdrawRow: 'foxiAutoWithdrawRow', autoWithdrawInputBox: 'foxiAutoWithdrawInputBox', autoWithdrawNote: 'foxiAutoWithdrawNote',
  },
  turbo: {
    key: 'turbo', label: 'TurboAbonnes',
    follow: 'turboToggleFollow', like: 'turboToggleLike', comment: 'turboToggleComment', view: null, other: null,
    platformTogglesId: 'turboPlatformToggles', platformLimitsId: 'turboPlatformLimitsList',
    minRewardToggle: 'turboToggleMinReward', minRewardInput: 'turboInputMinReward', minRewardRow: 'turboRewardRow', minRewardBox: 'turboRewardInputBox',
    highValueToggle: 'turboToggleHighValue', highValueInput: 'turboInputHighValueMin', highValueRow: 'turboHighValueRow', highValueBox: 'turboHighValueInputBox', highValueStat: 'turboHighValueStat',
    autoWithdrawToggle: 'turboToggleAutoWithdraw', autoWithdrawInput: 'turboInputAutoWithdrawMin', autoWithdrawCode: 'turboInputAutoWithdrawCode',
    autoWithdrawRow: 'turboAutoWithdrawRow', autoWithdrawInputBox: 'turboAutoWithdrawInputBox', autoWithdrawNote: 'turboAutoWithdrawNote',
  },
};
const MODE_KEYS = ['prs', 'foxi', 'turbo'];
let modeProfilesUI = { prs: null, foxi: null, turbo: null };
let modeEnabledUI = { prs: true, foxi: false, turbo: false };
let currentTabName = 'prs';
let lastStateForUi = null;

let currentMaxHour = 12;
let absMaxHour     = 20;
let currentMaxDay  = 100;
let absMinDay      = 50;
let absMaxDay      = 200;

let activePauseType  = null;
let activePauseUntil = 0;
let activeRunning    = false;

const autoSaveTimers = { prs: null, foxi: null, turbo: null, global: null };
let savedBadgeTimer = null;
let latestUpdateInfo = null;

// ── Tabs ──────────────────────────────────────────────────────────────────────
function updateStartButtonLabel() {
  if (!btnStartLabel) return;
  const names = [];
  if (modeEnabledUI.prs) names.push('PR Social');
  if (modeEnabledUI.foxi) names.push('FoxiGrow');
  if (modeEnabledUI.turbo) names.push('TurboAbonnes');
  btnStartLabel.textContent = names.length === 1 ? `Mulai bot ${names[0]}` : `Mulai bot (${names.length} mode)`;
  if (btnStart) btnStart.title = `Mode aktif: ${names.join(', ') || '-'}`;
}

function setActiveTab(name) {
  if (!['prs', 'foxi', 'turbo', 'settings'].includes(name)) name = 'prs';
  currentTabName = name;
  tabs.forEach(tab => {
    const active = tab.dataset.tab === name;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  views.forEach(view => {
    const isActive = view.dataset.view === name;
    view.hidden = !isActive;
    view.classList.toggle('hidden', !isActive);
  });
  try { localStorage.setItem('pr_bk_tab', name); } catch {}
  updateStartButtonLabel();
  updateTabMeta();
}

let prsDataRefreshPending = false;
let prsDataRefreshAt = 0;
let foxiDataRefreshPending = false;
let foxiDataRefreshAt = 0;
let turboDataRefreshPending = false;
let turboDataRefreshAt = 0;

// Minta service worker membaca pendapatan & dompet PR.Social langsung dari pr.social.
async function refreshPrsDataLive(force = false) {
  if (prsDataRefreshPending) return;
  if (!force && Date.now() - prsDataRefreshAt < 15000) return;
  prsDataRefreshAt = Date.now();
  prsDataRefreshPending = true;
  try {
    const res = await send({ type: 'REFRESH_PRS_DATA' });
    if (res?.state) renderState(res.state);
    else {
      const st = await send({ type: 'GET_STATE' });
      if (st?.state) renderState(st.state);
    }
  } catch {}
  finally { prsDataRefreshPending = false; }
}

// Minta service worker membaca saldo & riwayat saldo FoxiGrow langsung dari foxigrow.com.
async function refreshFoxiDataLive(force = false) {
  if (foxiDataRefreshPending) return;
  if (!force && Date.now() - foxiDataRefreshAt < 15000) return;
  foxiDataRefreshAt = Date.now();
  foxiDataRefreshPending = true;
  try {
    await send({ type: 'REFRESH_FOXI_DATA', force: true });
    const res = await send({ type: 'GET_STATE' });
    if (res?.state) renderState(res.state);
  } catch {}
  finally { foxiDataRefreshPending = false; }
}

// Minta service worker membaca saldo & ringkasan task TurboAbonnes langsung dari app.turboabonnes.com.
async function refreshTurboDataLive(force = false) {
  if (turboDataRefreshPending) return;
  if (!force && Date.now() - turboDataRefreshAt < 15000) return;
  turboDataRefreshAt = Date.now();
  turboDataRefreshPending = true;
  try {
    await send({ type: 'REFRESH_TURBO_DATA' });
    const res = await send({ type: 'GET_STATE' });
    if (res?.state) renderState(res.state);
  } catch {}
  finally { turboDataRefreshPending = false; }
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => {
    setActiveTab(tab.dataset.tab);
    if (tab.dataset.tab === 'prs') refreshPrsDataLive();
    else if (tab.dataset.tab === 'foxi') refreshFoxiDataLive();
    else if (tab.dataset.tab === 'turbo') refreshTurboDataLive();
  });
  tab.addEventListener('keydown', event => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const dir = event.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(index + dir + tabs.length) % tabs.length];
    next.focus();
    setActiveTab(next.dataset.tab);
    if (next.dataset.tab === 'prs') refreshPrsDataLive();
    else if (next.dataset.tab === 'foxi') refreshFoxiDataLive();
    else if (next.dataset.tab === 'turbo') refreshTurboDataLive();
  });
});

(function initTab() {
  let saved = 'prs';
  try { saved = localStorage.getItem('pr_bk_tab') || 'prs'; } catch {}
  if (saved === 'summary') saved = 'prs';
  setActiveTab(['prs', 'foxi', 'turbo', 'settings'].includes(saved) ? saved : 'prs');
})();

function updateTabMeta() {
  if (!tabMeta) return;
  const s = lastStateForUi;
  if (!s) { tabMeta.textContent = '№ 0'; return; }
  const mode = currentTabName === 'settings' ? 'prs' : currentTabName;
  const n = mode === 'foxi' ? (s.foxi?.taskCount ?? 0) : (mode === 'turbo' ? (s.turbo?.taskCount ?? 0) : (s.taskCount ?? 0));
  tabMeta.textContent = `№ ${Number(n) || 0}`;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
}

function fmtClock(ts) {
  try {
    return new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '--:--';
  }
}

function fmtQuotaWithWait(item, isRunning) {
  if (!item || !item.enabled) return 'nonaktif';
  const base = `jam ${item.hour}/${item.hourMax} · hari ${item.day}/${item.dayMax}`;
  if (isRunning && item.nextReadyAt && item.nextReadyAt > Date.now()) {
    const rem = item.nextReadyAt - Date.now();
    const totalSec = Math.max(1, Math.ceil(rem / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const tag = m >= 60
      ? `${Math.floor(m / 60)}j ${String(m % 60).padStart(2, '0')}m`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${base} · jeda ${tag}`;
  }
  return base;
}

const PRS_COOLDOWN_TARGET = [cooldownBox, cooldownTag, cooldownSub, cooldownTimer];
const FOXI_COOLDOWN_TARGET = [foxiCooldownBox, foxiCooldownTag, foxiCooldownSub, foxiCooldownTimer];
const TURBO_COOLDOWN_TARGET = [turboCooldownBox, turboCooldownTag, turboCooldownSub, turboCooldownTimer];
const COOLDOWN_TARGET_BY_MODE = { prs: PRS_COOLDOWN_TARGET, foxi: FOXI_COOLDOWN_TARGET, turbo: TURBO_COOLDOWN_TARGET };

function hideCooldownTarget([box]) {
  if (!box) return;
  box.classList.add('hidden');
  box.classList.remove('is-danger');
}

function showCooldownTarget([box, tagEl, subEl, timerEl], tag, sub, ms, danger = false) {
  if (!box) return;
  box.classList.remove('hidden');
  box.classList.toggle('is-danger', !!danger);
  if (tagEl) tagEl.textContent = tag;
  if (subEl) subEl.textContent = sub;
  if (timerEl) timerEl.textContent = formatCountdown(ms);
}

function hideCooldownBoxes() {
  hideCooldownTarget(PRS_COOLDOWN_TARGET);
  hideCooldownTarget(FOXI_COOLDOWN_TARGET);
  hideCooldownTarget(TURBO_COOLDOWN_TARGET);
}

// Tiap kotak jeda hanya menampilkan data mode-nya sendiri. Jeda global (jam tidur/keamanan)
// ditampilkan di semua kotak mode yang aktif; cooldown PR.Social tidak pernah tampil di FoxiGrow/Turbo.
function updateCooldownDisplay() {
  if (statusTime) statusTime.textContent = fmtClock(Date.now());
  if (!cooldownBox && !foxiCooldownBox && !turboCooldownBox) return;
  hideCooldownBoxes();

  const nowTs = Date.now();
  if (activeRunning && activePauseUntil) {
    const remaining = activePauseUntil - nowTs;
    const isDaily = activePauseType === 'daily';
    const isSafety = activePauseType === 'safety';
    const isSleep = activePauseType === 'sleep';
    const isFoxiGate = activePauseType === 'foxi_gate';
    const timeStr = fmtClock(activePauseUntil);
    const tag = isSleep
      ? 'Jam tidur aktif'
      : isSafety
        ? 'Jeda keamanan (pembatasan platform)'
        : isFoxiGate
          ? 'Jeda FoxiGrow'
          : isDaily ? 'Jeda 24 jam (kuota harian)' : 'Jeda 1 jam (kuota per jam)';
    const sub = isSleep
      ? `Lanjut otomatis pkl ${timeStr} WIB`
      : isSafety
        ? `Lanjut otomatis pkl ${timeStr}`
        : isFoxiGate
          ? `Lanjut otomatis pkl ${timeStr}`
          : isDaily ? `Lanjut otomatis besok pkl ${timeStr}` : `Lanjut otomatis pkl ${timeStr}`;
    if (isFoxiGate) {
      showCooldownTarget(FOXI_COOLDOWN_TARGET, tag, sub, remaining, false);
    } else if (isSleep || isSafety) {
      const any = ['prs', 'foxi', 'turbo'].filter(k => modeEnabledUI[k]);
      (any.length ? any : ['prs']).forEach(k => showCooldownTarget(COOLDOWN_TARGET_BY_MODE[k], tag, sub, remaining, isSafety));
    } else {
      showCooldownTarget(PRS_COOLDOWN_TARGET, tag, sub, remaining, false);
    }
    if (remaining <= 0) {
      send({ type: 'GET_STATE' }).then(res => { if (res?.state) renderState(res.state); });
    }
    return;
  }

  // Cooldown khusus PR.Social
  if (modeEnabledUI.prs) {
    const fcUntil = window.__followCooldownUntil || 0;
    if (fcUntil > nowTs) {
      const remaining = fcUntil - nowTs;
      const remMin = Math.max(1, Math.ceil(remaining / 60000));
      const reasonText = window.__followCooldownReason === 'ig_warning' ? 'Peringatan limit Instagram' : 'Batas per jam tercapai';
      showCooldownTarget(PRS_COOLDOWN_TARGET, `Follow IG cooldown, ${remMin}m tersisa`, reasonText, remaining, true);
    } else {
      const followPaceUntil = window.__quotaState?.follow?.nextReadyAt || 0;
      if (activeRunning && followPaceUntil > nowTs) {
        showCooldownTarget(PRS_COOLDOWN_TARGET, 'Jeda antar Follow', window.__waitReason || 'Menyebar kuota · pantau Like & Komen', followPaceUntil - nowTs);
      }
    }
  }

  // Jeda khusus FoxiGrow (gate/rate limit/sesi)
  const s = lastStateForUi || {};
  const fx = s.foxi || {};
  if (modeEnabledUI.foxi && s.running) {
    const fxUntil = Math.max(Number(fx.gateUntil) || 0, Number(fx.sessionPausedUntil) || 0);
    if (fxUntil > nowTs) {
      showCooldownTarget(FOXI_COOLDOWN_TARGET, 'Jeda FoxiGrow', fx.lastError || 'Menunggu FoxiGrow bisa lanjut', fxUntil - nowTs);
    }
  }
  // Jeda khusus TurboAbonnes (sesi login/backoff)
  const tb = s.turbo || {};
  if (modeEnabledUI.turbo && s.running && Number(tb.sessionPausedUntil) > nowTs) {
    showCooldownTarget(TURBO_COOLDOWN_TARGET, 'Jeda TurboAbonnes', tb.lastError || 'Menunggu TurboAbonnes bisa lanjut', Number(tb.sessionPausedUntil) - nowTs);
  }

  const waitUntilTs = window.__waitUntilTs || 0;
  if (activeRunning && waitUntilTs > nowTs) {
    const activeMode = ['prs', 'foxi', 'turbo'].includes(s.activeTaskMode) ? s.activeTaskMode : currentTabName;
    const target = COOLDOWN_TARGET_BY_MODE[activeMode] || PRS_COOLDOWN_TARGET;
    const box = target[0];
    if (box && box.classList.contains('hidden')) {
      showCooldownTarget(target, 'Jeda sementara', window.__waitReason || 'Menunggu siklus berikutnya', waitUntilTs - nowTs);
    }
  }
}

function safeHttpUrl(raw) {
  return typeof raw === 'string' && /^https?:\/\//i.test(raw.trim()) ? raw.trim() : '';
}

function renderUpdateBanner(upd) {
  latestUpdateInfo = upd || null;
  if (appVersionLabel) {
    const manifestVer = chrome.runtime.getManifest?.().version || '2.44.7';
    appVersionLabel.textContent = `v${upd?.currentVersion || manifestVer}`;
  }
  if (!updateBanner) return;

  const show = Boolean(upd && upd.hasUpdate && upd.latestVersion && upd.dismissedVersion !== upd.latestVersion);
  if (!show) {
    updateBanner.classList.add('hidden');
    return;
  }

  updateBadgeText.textContent = `Update v${upd.latestVersion}`;
  updateCurrentVer.textContent = upd.currentVersion ? `dari v${upd.currentVersion}` : '';
  if (updateMeta) {
    const parts = [];
    if (upd.repo) parts.push(`${upd.repo}${upd.branch ? ' @ ' + upd.branch : ''}`);
    if (upd.lastCheckedAt) parts.push(`dicek ${fmtClock(upd.lastCheckedAt)}`);
    if (upd.releasedAt) parts.push(`rilis ${upd.releasedAt}`);
    updateMeta.textContent = parts.join(' · ');
  }

  updateChangelog.textContent = '';
  const items = Array.isArray(upd.changelog) ? upd.changelog.slice(0, 4) : [];
  items.forEach(text => {
    const li = document.createElement('li');
    li.textContent = String(text);
    updateChangelog.appendChild(li);
  });
  updateChangelog.classList.toggle('hidden', items.length === 0);

  const dl = safeHttpUrl(upd.downloadUrl);
  const pg = safeHttpUrl(upd.pageUrl);
  const mainHref = dl || pg;
  if (btnDownloadUpdate) {
    if (mainHref) {
      btnDownloadUpdate.href = mainHref;
      btnDownloadUpdate.classList.remove('hidden');
    } else {
      btnDownloadUpdate.classList.add('hidden');
    }
  }
  if (linkReleaseNotes) {
    if (pg && pg !== mainHref) {
      linkReleaseNotes.href = pg;
      linkReleaseNotes.classList.remove('hidden');
    } else if (pg) {
      linkReleaseNotes.href = pg;
      linkReleaseNotes.classList.remove('hidden');
    } else {
      linkReleaseNotes.classList.add('hidden');
    }
  }

  updateBanner.classList.remove('hidden');
}

// ── Penanda & switch mode (multi-aktif: PR Social, FoxiGrow, TurboAbonnes) ─────
function applyModeIndicators(states) {
  if (typeof states === 'boolean') states = { prs: !states, foxi: states, turbo: false };
  const on = {
    prs: states && states.prs !== undefined ? !!states.prs : true,
    foxi: !!(states && states.foxi),
    turbo: !!(states && states.turbo),
  };
  if (!on.prs && !on.foxi && !on.turbo) on.prs = true;
  modeEnabledUI = { ...on };
  const activeNames = [on.prs ? 'PR Social' : null, on.foxi ? 'FoxiGrow' : null, on.turbo ? 'TurboAbonnes' : null].filter(Boolean);
  if (brandKicker) {
    brandKicker.textContent = activeNames.length > 1
      ? `Multi-mode · ${activeNames.join(' + ')}`
      : (on.turbo ? 'TurboAbonnes · Tasks' : on.foxi ? 'FoxiGrow · Quest Dashboard' : 'PR.Social · Multi-network');
  }
  if (prsModeBanner) prsModeBanner.classList.toggle('is-active', on.prs);
  if (prsModeText) prsModeText.textContent = on.prs ? 'Aktif — task PR.Social.' : 'Nonaktif — nyalakan untuk mengerjakan PR.Social.';
  if (foxiModeBanner) foxiModeBanner.classList.toggle('is-active', on.foxi);
  if (foxiModeText) foxiModeText.textContent = on.foxi ? 'Aktif — quest foxigrow.com/dashboard.' : 'Nonaktif — nyalakan untuk mengerjakan FoxiGrow.';
  if (turboModeBanner) turboModeBanner.classList.toggle('is-active', on.turbo);
  if (turboModeText) turboModeText.textContent = on.turbo ? 'Aktif — task app.turboabonnes.com/tasks.' : 'Nonaktif — nyalakan untuk mengerjakan TurboAbonnes.';
  if (toggleModePrs) toggleModePrs.checked = on.prs;
  if (toggleModeFoxi) toggleModeFoxi.checked = on.foxi;
  if (toggleModeTurbo) toggleModeTurbo.checked = on.turbo;
  if (tabPrs) tabPrs.classList.toggle('is-mode-active', on.prs);
  if (tabFoxi) tabFoxi.classList.toggle('is-mode-active', on.foxi);
  if (tabTurbo) tabTurbo.classList.toggle('is-mode-active', on.turbo);
  updateStartButtonLabel();
  updateCooldownDisplay();
}

function renderModeIndicators(s) {
  applyModeIndicators({ prs: s.prsEnabled !== false, foxi: !!s.foxiEnabled, turbo: !!s.turboEnabled });
}

// ── Ticker, Platform, Catatan ─────────────────────────────────────────────────
function renderTicker(s) {
  if (!tickerLabel || !tickerTask) return;
  const enabled = s.prsEnabled !== false;
  const globalRunning = !!s.running;
  const running = globalRunning && enabled;
  const phase = s.phase || 'idle';
  const paused = running && phase === 'paused';
  const ct = enabled ? (s.currentTask || null) : null;
  const prsErr = s.lastError || '';

  if (!enabled) {
    tickerLabel.textContent = 'Mode PR.Social nonaktif';
    tickerTask.textContent = globalRunning
      ? 'Mode PR.Social sedang nonaktif — bot mengerjakan mode lain yang aktif.'
      : 'Nyalakan switch Mode PR.Social untuk mengerjakan task PR.Social.';
    tickerTask.title = tickerTask.textContent;
    tickerAccount.textContent = '';
    tickerReward.textContent = '';
    tickerStage.textContent = 'nonaktif';
    return;
  }
  if (!running) {
    tickerLabel.textContent = 'Mesin berhenti';
    tickerTask.textContent = prsErr ? prsErr : 'Tidak ada task berjalan';
    tickerTask.title = prsErr || '';
    tickerAccount.textContent = '';
    tickerReward.textContent = '';
    tickerStage.textContent = prsErr ? 'catatan' : 'siaga';
    return;
  }
  if (paused) {
    tickerLabel.textContent = 'Dalam masa jeda';
    tickerTask.textContent = s.waitReason || 'Menunggu siklus berikutnya';
    tickerTask.title = tickerTask.textContent;
    tickerAccount.textContent = '';
    tickerReward.textContent = '';
    tickerStage.textContent = s.pauseType === 'daily' ? 'harian' : s.pauseType === 'safety' ? 'aman' : s.pauseType === 'sleep' ? 'tidur' : s.pauseType === 'foxi_gate' ? 'foxi' : 'jeda';
    return;
  }
  if (ct) {
    tickerLabel.textContent = 'Sedang dikerjakan';
    const label = ct.label || `${ct.action || 'task'} ${ct.platform || ''}`.trim();
    tickerTask.textContent = label;
    tickerTask.title = label;
    tickerAccount.textContent = '';
    tickerReward.textContent = Number(ct.reward) > 0 ? `$${Number(ct.reward).toFixed(4)}` : '';
    const stage = ct.stage || 'acting';
    tickerStage.textContent = STAGE_LABELS[stage] || stage || 'aksi';
    return;
  }
  if (running && s.activeTaskMode && s.activeTaskMode !== 'prs') {
    tickerLabel.textContent = 'Mode PR.Social aktif';
    tickerTask.textContent = 'Menunggu giliran — bot sedang mengerjakan mode lain.';
    tickerTask.title = tickerTask.textContent;
    tickerAccount.textContent = '';
    tickerReward.textContent = '';
    tickerStage.textContent = 'menunggu';
    return;
  }
  tickerLabel.textContent = 'Menyiapkan task';
  tickerTask.textContent = PHASE_LABELS[phase] || 'Mencari task berikutnya';
  tickerTask.title = tickerTask.textContent;
  tickerAccount.textContent = '';
  tickerReward.textContent = '';
  tickerStage.textContent = 'tunggu';
}

function renderFoxiTicker(s) {
  if (!foxiTickerLabel || !foxiTickerTask) return;
  const globalRunning = !!s.running;
  const modeOn = !!s.foxiEnabled;
  const fx = s.foxi || {};
  const running = globalRunning && modeOn;
  const phase = s.phase || 'idle';
  const paused = running && phase === 'paused';
  const ct = modeOn ? (fx.currentTask || null) : null;
  const fxErr = fx.lastError || '';

  if (!modeOn) {
    foxiTickerLabel.textContent = 'Mode FoxiGrow nonaktif';
    foxiTickerTask.textContent = globalRunning
      ? 'Mode FoxiGrow tidak aktif — bot mengerjakan mode lain yang aktif.'
      : 'Nyalakan switch Mode FoxiGrow untuk mengerjakan quest FoxiGrow.';
    foxiTickerTask.title = foxiTickerTask.textContent;
    foxiTickerReward.textContent = '';
    foxiTickerStage.textContent = 'nonaktif';
    return;
  }
  if (!running) {
    foxiTickerLabel.textContent = 'Mode FoxiGrow siap';
    foxiTickerTask.textContent = fxErr ? fxErr : 'Tekan Mulai bot untuk menjalankan FoxiGrow';
    foxiTickerTask.title = foxiTickerTask.textContent;
    foxiTickerReward.textContent = '';
    foxiTickerStage.textContent = fxErr ? 'catatan' : 'siaga';
    return;
  }
  if (paused) {
    foxiTickerLabel.textContent = 'Dalam masa jeda';
    foxiTickerTask.textContent = s.waitReason || 'Menunggu siklus berikutnya';
    foxiTickerTask.title = foxiTickerTask.textContent;
    foxiTickerReward.textContent = '';
    foxiTickerStage.textContent = s.pauseType === 'daily' ? 'harian' : s.pauseType === 'safety' ? 'aman' : s.pauseType === 'sleep' ? 'tidur' : s.pauseType === 'foxi_gate' ? 'foxi' : 'jeda';
    return;
  }
  if (ct) {
    foxiTickerLabel.textContent = 'Quest dikerjakan';
    const label = ct.label || `${ct.action || 'quest'} ${ct.platform || ''}`.trim();
    foxiTickerTask.textContent = label;
    foxiTickerTask.title = label;
    foxiTickerReward.textContent = Number(ct.reward) > 0 ? `$${Number(ct.reward).toFixed(4)}` : '';
    const stage = ct.stage || 'acting';
    foxiTickerStage.textContent = STAGE_LABELS[stage] || stage || 'aksi';
    return;
  }
  if (running && s.activeTaskMode && s.activeTaskMode !== 'foxi') {
    foxiTickerLabel.textContent = 'Mode FoxiGrow aktif';
    foxiTickerTask.textContent = 'Menunggu giliran — bot sedang mengerjakan mode lain.';
    foxiTickerTask.title = foxiTickerTask.textContent;
    foxiTickerReward.textContent = '';
    foxiTickerStage.textContent = 'menunggu';
    return;
  }
  foxiTickerLabel.textContent = 'Menyiapkan quest';
  foxiTickerTask.textContent = PHASE_LABELS[phase] || 'Mencari quest FoxiGrow';
  foxiTickerTask.title = foxiTickerTask.textContent;
  foxiTickerReward.textContent = '';
  foxiTickerStage.textContent = 'tunggu';
}

function renderTurboTicker(s) {
  if (!turboTickerLabel || !turboTickerTask) return;
  const globalRunning = !!s.running;
  const modeOn = !!s.turboEnabled;
  const tb = s.turbo || {};
  const running = globalRunning && modeOn;
  const phase = s.phase || 'idle';
  const paused = running && phase === 'paused';
  const ct = modeOn ? (tb.currentTask || null) : null;
  const tbErr = tb.lastError || '';

  if (!modeOn) {
    turboTickerLabel.textContent = 'Mode TurboAbonnes nonaktif';
    turboTickerTask.textContent = globalRunning
      ? 'Mode TurboAbonnes tidak aktif — bot mengerjakan mode lain yang aktif.'
      : 'Nyalakan switch Mode TurboAbonnes untuk mengerjakan task TurboAbonnes.';
    turboTickerTask.title = turboTickerTask.textContent;
    turboTickerReward.textContent = '';
    turboTickerStage.textContent = 'nonaktif';
    return;
  }
  if (!running) {
    turboTickerLabel.textContent = 'Mode TurboAbonnes siap';
    turboTickerTask.textContent = tbErr ? tbErr : 'Tekan Mulai bot untuk menjalankan TurboAbonnes';
    turboTickerTask.title = turboTickerTask.textContent;
    turboTickerReward.textContent = '';
    turboTickerStage.textContent = tbErr ? 'catatan' : 'siaga';
    return;
  }
  if (paused) {
    turboTickerLabel.textContent = 'Dalam masa jeda';
    turboTickerTask.textContent = s.waitReason || 'Menunggu siklus berikutnya';
    turboTickerTask.title = turboTickerTask.textContent;
    turboTickerReward.textContent = '';
    turboTickerStage.textContent = s.pauseType === 'daily' ? 'harian' : s.pauseType === 'safety' ? 'aman' : s.pauseType === 'sleep' ? 'tidur' : 'jeda';
    return;
  }
  if (ct) {
    turboTickerLabel.textContent = 'Task dikerjakan';
    const label = ct.label || `${ct.action || 'task'} ${ct.platform || ''}`.trim();
    turboTickerTask.textContent = label;
    turboTickerTask.title = label;
    turboTickerReward.textContent = Number(ct.reward) > 0 ? `€${Number(ct.reward).toFixed(4)}` : '';
    const stage = ct.stage || 'acting';
    turboTickerStage.textContent = STAGE_LABELS[stage] || stage || 'aksi';
    return;
  }
  if (running && s.activeTaskMode && s.activeTaskMode !== 'turbo') {
    turboTickerLabel.textContent = 'Mode TurboAbonnes aktif';
    turboTickerTask.textContent = 'Menunggu giliran — bot sedang mengerjakan mode lain.';
    turboTickerTask.title = turboTickerTask.textContent;
    turboTickerReward.textContent = '';
    turboTickerStage.textContent = 'menunggu';
    return;
  }
  turboTickerLabel.textContent = 'Menyiapkan task';
  turboTickerTask.textContent = PHASE_LABELS[phase] || 'Mencari task TurboAbonnes';
  turboTickerTask.title = turboTickerTask.textContent;
  turboTickerReward.textContent = '';
  turboTickerStage.textContent = 'tunggu';
}

function renderPlatformRows(s) {
  if (!platformRowsEl) return;
  platformRowsEl.textContent = '';
  const platforms = s.platforms || {};
  const platformQuota = s.platformQuota || {};
  const current = s.currentTask || null;
  const running = !!s.running && s.prsEnabled !== false;
  const paused = running && s.phase === 'paused';
  const nowTs = Date.now();

  PLATFORM_ROWS.forEach(def => {
    const info = platforms[def.key] || {};
    const followQ = (platformQuota[def.key] && platformQuota[def.key].follow) || {};
    const hourMax = Math.max(1, Number(followQ.hourMax) || def.fallbackFollow || 12);
    const hourVal = Math.max(0, Math.min(hourMax, Number(followQ.hour) || 0));
    const linked = info.linked !== false;
    const enabled = info.enabled !== false;
    const st = info.status || (linked ? 'ready' : 'unlinked');
    const cooldownUntil = Number(info.cooldownUntil) || 0;
    const cooling = cooldownUntil > nowTs;

    let rowCls = '';
    let statusCls = 'ready';
    let statusText = 'siap';

    if (!enabled) {
      rowCls = ' is-paused'; statusCls = 'paused'; statusText = 'off';
    } else if (!linked || st === 'unlinked') {
      rowCls = ' is-paused'; statusCls = 'paused'; statusText = '—';
    } else if (st === 'needs_login') {
      rowCls = ' is-paused'; statusCls = 'paused'; statusText = 'login';
    } else if (st === 'rate_limited' || cooling || st === 'blocked') {
      rowCls = ' is-paused'; statusCls = 'paused';
      statusText = cooling ? `jeda ${Math.max(1, Math.ceil((cooldownUntil - nowTs) / 60000))}m` : 'jeda';
    } else if (st === 'unknown') {
      statusCls = 'ready'; statusText = 'cek';
    }

    if (!rowCls && running && !paused && current && current.platform === def.key) {
      rowCls = ' is-live';
      statusCls = 'live';
      statusText = 'jalan';
    }

    const li = document.createElement('li');
    li.className = 'p-row' + rowCls;

    const mark = document.createElement('span');
    mark.className = 'plat-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = def.mark;

    const copy = document.createElement('span');
    copy.className = 'plat-copy';
    const nameEl = document.createElement('b');
    nameEl.textContent = def.name;
    const accountEl = document.createElement('small');
    const account = info.account || info.username || '';
    accountEl.textContent = account
      ? (account.startsWith('@') ? account : '@' + account)
      : (linked ? 'tertaut' : 'belum tertaut');
    accountEl.title = accountEl.textContent;
    copy.append(nameEl, accountEl);

    const meter = document.createElement('span');
    meter.className = 'meter';
    meter.setAttribute('aria-label', `${hourVal} dari ${hourMax} follow per jam`);
    const pips = document.createElement('span');
    pips.className = 'pips';
    pips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < hourMax; i++) {
      const pip = document.createElement('i');
      if (i < hourVal) pip.className = 'on';
      pips.appendChild(pip);
    }
    const num = document.createElement('span');
    num.className = 'meter-num';
    num.textContent = `${hourVal} / ${hourMax}`;
    meter.append(pips, num);

    const status = document.createElement('span');
    status.className = 'status ' + statusCls;
    status.textContent = statusText;

    li.append(mark, copy, meter, status);
    platformRowsEl.appendChild(li);
  });
}

function buildNoteEntries(logs, fallbackMsg) {
  return (Array.isArray(logs) && logs.length)
    ? logs.map(entry => ({
        time: String(entry.time || '').slice(0, 5) || '--:--',
        level: String(entry.level || 'info').toLowerCase(),
        msg: String(entry.msg || ''),
      }))
    : [{ time: '--:--', level: 'info', msg: fallbackMsg || 'Belum ada aktivitas.' }];
}

function renderNotesInto(listEl, entries) {
  if (!listEl) return;
  listEl.textContent = '';
  entries.forEach(entry => {
    const li = document.createElement('li');
    const timeEl = document.createElement('time');
    timeEl.textContent = entry.time;

    const tagEl = document.createElement('span');
    let tagCls = 'info';
    let tagText = 'info';
    if (entry.tagText) { tagCls = entry.tagCls || 'info'; tagText = entry.tagText; }
    else if (entry.level === 'success') { tagCls = 'ok'; tagText = 'ok'; }
    else if (entry.level === 'warn') { tagCls = 'jeda'; tagText = 'jeda'; }
    else if (entry.level === 'error') { tagCls = 'gagal'; tagText = 'gagal'; }
    tagEl.className = 'note-tag ' + tagCls;
    tagEl.textContent = tagText;

    const msgEl = document.createElement('p');
    msgEl.textContent = entry.msg;
    msgEl.title = entry.msg;

    li.append(timeEl, tagEl, msgEl);
    listEl.appendChild(li);
  });
}

function foxiHistoryEntry(it) {
  const at = Number(it && it.at) || 0;
  const time = at ? fmtClock(at) : '--:--';
  const cur = String((it && it.currency) || 'USDT').toUpperCase() === 'FG' ? 'FG' : 'USDT';
  const amount = Math.abs(Number(it && it.amount) || 0);
  const isOut = (it && (it.direction === 'out' || it.kind === 'withdraw'));
  const sign = isOut ? '-' : '+';
  const amtTxt = `${sign}${amount.toFixed(cur === 'FG' ? 2 : 4)} ${cur}`;
  const title = String((it && it.title) || (isOut ? 'Penarikan saldo' : 'Reward FoxiGrow'));
  const balTxt = it && it.balanceAfter != null ? ` · saldo ${Number(it.balanceAfter).toFixed(cur === 'FG' ? 2 : 4)} ${cur}` : '';
  return {
    time,
    level: isOut ? 'warn' : 'success',
    tagCls: isOut ? 'jeda' : 'ok',
    tagText: isOut ? 'keluar' : 'masuk',
    msg: `${title} · ${amtTxt}${balTxt}`,
  };
}

function renderFoxiHistory(s) {
  if (!foxiHistoryList) return;
  const fx = s.foxi || {};
  const hist = Array.isArray(fx.history) ? fx.history : [];
  if (foxiHistoryMeta) foxiHistoryMeta.textContent = hist.length ? `${Math.min(5, hist.length)} terakhir` : '5 terakhir';
  let entries;
  if (hist.length) {
    entries = hist.slice(0, 5).map(foxiHistoryEntry);
  } else if (fx.walletError) {
    entries = [{ time: '--:--', level: 'info', msg: fx.walletError }];
  } else {
    entries = [{ time: '--:--', level: 'info', msg: 'Belum ada riwayat saldo FoxiGrow.' }];
  }
  renderNotesInto(foxiHistoryList, entries);
}

function renderTurboHistory(s) {
  if (!turboHistoryList) return;
  const tb = s.turbo || {};
  const hist = Array.isArray(tb.history) ? tb.history : [];
  if (turboHistoryMeta) turboHistoryMeta.textContent = hist.length ? `${Math.min(5, hist.length)} terakhir` : '5 terakhir';
  let entries;
  if (hist.length) {
    entries = hist.slice(0, 5).map((h) => {
      const amt = Math.abs(Number(h && h.amountEur) || 0);
      const isPos = !!(h && h.positive);
      return {
        time: '--:--',
        level: isPos ? 'success' : (amt ? 'warn' : 'info'),
        tagCls: isPos ? 'ok' : (amt ? 'jeda' : 'info'),
        tagText: isPos ? 'masuk' : (amt ? 'keluar' : 'info'),
        msg: String((h && h.text) || `${isPos ? '+' : '-'}€${amt.toFixed(4)}`),
      };
    });
  } else if (tb.loginNeeded || tb.walletError) {
    entries = [{ time: '--:--', level: 'info', msg: tb.loginNeeded ? 'Login app.turboabonnes.com diperlukan untuk memuat saldo.' : (tb.walletError || 'Gagal memuat Wallet TurboAbonnes.') }];
  } else {
    entries = [{ time: '--:--', level: 'info', msg: 'Belum ada riwayat saldo TurboAbonnes.' }];
  }
  renderNotesInto(turboHistoryList, entries);
}

function renderFoxiReddit(s) {
  if (!foxiRedditNote) return;
  const rd = s.foxi && s.foxi.reddit ? s.foxi.reddit : null;
  let text = '';
  let stageTxt = '—';
  if (!rd) {
    text = 'Status akun Reddit FoxiGrow belum tersedia.';
  } else if (!rd.ok) {
    text = rd.error || 'Status akun Reddit belum terbaca — quest Reddit dilewati sampai status tersedia.';
  } else if (!rd.bound) {
    text = 'Belum ada akun Reddit yang di-bind di FoxiGrow. Quest Reddit dilewati.';
  } else if (rd.banned || rd.filtered || (rd.status && rd.status !== 'ACTIVE')) {
    stageTxt = 'Dibatasi';
    text = `Akun u/${rd.username || '?'} berstatus ${rd.status || 'BATAS'}. Semua quest Reddit dilewati (red line warm-up).`;
  } else {
    const caps = rd.caps;
    stageTxt = String(rd.stageLabel || rd.stage || '—').split(' (')[0];
    const quality = rd.qualityLevel ? `${rd.qualityLevel}${rd.qualityScore ? ' ' + rd.qualityScore : ''}` : '-';
    const acc = `u/${rd.username || '-'} · karma ${Number(rd.totalKarma) || 0} (komentar ${Number(rd.commentKarma) || 0}) · umur ${Number(rd.ageDays) || 0} hari · kualitas ${quality}`;
    const guard = caps
      ? `Warm-up aktif — batas harian: upvote ${caps.upvote}, join ${caps.join}, komentar ${caps.comment}, lainnya ${caps.other}${rd.stage === 'lurk' ? ' (fase lurk: hanya upvote)' : ''}; komentar dijeda min 10 mnt.`
      : 'Akun siap — pakai pagu normal FoxiGrow; tetap tanpa link di komentar.';
    text = `${acc}. ${guard}`;
  }
  foxiRedditNote.textContent = text;
  if (foxiRedditStage) foxiRedditStage.textContent = stageTxt;
}

function renderNotes(s) {
  const allLogs = Array.isArray(s.logs) ? s.logs : [];
  const isFoxiLog = l => /\[FoxiGrow\]/i.test(String((l && l.msg) || '')) || /^\s*FoxiGrow\b/i.test(String((l && l.msg) || ''));
  const isTurboLog = l => /\[TurboAbonnes\]/i.test(String((l && l.msg) || '')) || /^\s*TurboAbonnes\b/i.test(String((l && l.msg) || ''));
  const prsLogs = Array.isArray(s.logsPrs) ? s.logsPrs : allLogs.filter(l => !isFoxiLog(l) && !isTurboLog(l));
  const foxiLogs = Array.isArray(s.logsFoxi) ? s.logsFoxi : allLogs.filter(isFoxiLog);
  const turboLogs = Array.isArray(s.logsTurbo) ? s.logsTurbo : allLogs.filter(isTurboLog);
  renderNotesInto(notesListEl, buildNoteEntries(prsLogs.slice(0, 3), 'Belum ada aktivitas PR.Social.'));
  if (foxiNotesList) {
    // Hanya log FoxiGrow — jangan pernah fallback ke log PR.Social/TurboAbonnes.
    renderNotesInto(foxiNotesList, buildNoteEntries(foxiLogs.slice(0, 3), 'Belum ada aktivitas FoxiGrow.'));
  }
  if (turboNotesList) {
    // Hanya log TurboAbonnes — tidak tercampur mode lain.
    renderNotesInto(turboNotesList, buildNoteEntries(turboLogs.slice(0, 3), 'Belum ada aktivitas TurboAbonnes.'));
  }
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
function renderLicenseLine(lic) {
  if (!licenseLine || !licenseText || !licenseExtra) return;
  if (!lic || !lic.valid) {
    licenseText.textContent = 'Lisensi tidak aktif';
    licenseExtra.textContent = '';
    licenseLine.title = (lic && lic.reason) || 'Lisensi tidak valid.';
    licenseLine.classList.remove('is-lifetime');
    licenseLine.classList.add('is-soon');
    return;
  }
  const remaining = formatLicenseRemaining(lic);
  licenseLine.classList.remove('is-soon', 'is-lifetime');
  if (lic.is_lifetime) {
    licenseText.textContent = 'Lisensi LIFETIME';
    licenseExtra.textContent = lic.buyer || lic.plan || '';
    licenseLine.classList.add('is-lifetime');
    licenseLine.title = `Pemilik: ${lic.buyer || '—'} · Paket: ${lic.plan || 'LIFETIME'} · Berlaku selamanya` + (lic.masked ? ` · Key: ${lic.masked}` : '');
  } else {
    const expSec = Number(lic.expires_at) || 0;
    const remSec = expSec ? expSec - Date.now() / 1000 : (Number(lic.days_left || 0) * 86400);
    const soon = remSec <= 3 * 86400;
    licenseText.textContent = `Lisensi ${remaining}`;
    licenseExtra.textContent = expSec ? `s/d ${formatLicenseDate(expSec)}` : (lic.plan || '');
    licenseLine.classList.toggle('is-soon', soon);
    licenseLine.title = `Pemilik: ${lic.buyer || '—'} · Paket: ${lic.plan || '—'} · Berlaku s/d ${lic.expires_at_str || formatLicenseDate(expSec)} (${remaining})` + (lic.masked ? ` · Key: ${lic.masked}` : '');
  }
}

// ── Sinkronisasi input setelan global ─────────────────────────────────────────
function syncSleepInputs() {
  const on = !!toggleSleep?.checked;
  const locked = activeRunning || !!activePauseType;
  if (sleepRange) sleepRange.classList.toggle('is-off', !on);
  if (inputSleepStart) inputSleepStart.disabled = locked || !on;
  if (inputSleepEnd) inputSleepEnd.disabled = locked || !on;
  if (sleepNote) {
    sleepNote.textContent = on
      ? `Bot berhenti sementara pada ${inputSleepStart?.value || '23:00'}–${inputSleepEnd?.value || '04:30'} WIB lalu lanjut otomatis.`
      : 'Nonaktif — bot bekerja 24 jam penuh. Aktifkan untuk jeda otomatis pada jam yang dipilih (WIB).';
  }
}

const clampAutoWithdrawMin = (v) => {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1000, Math.max(0.10, Number(n.toFixed(2))));
};
const clampFoxiAutoWithdrawMin = (v) => {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 2;
  return Math.min(100000, Math.max(2, Number(n.toFixed(2))));
};
const clampTurboAutoWithdrawMin = (v) => {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0.10;
  return Math.min(100000, Math.max(0.10, Number(n.toFixed(2))));
};
const clampAutoWithdrawForMode = (modeKey, v) => (modeKey === 'foxi' ? clampFoxiAutoWithdrawMin(v) : (modeKey === 'turbo' ? clampTurboAutoWithdrawMin(v) : clampAutoWithdrawMin(v)));

function syncAutoWithdrawInputs() {
  const on = !!toggleAutoWithdraw?.checked;
  const locked = activeRunning || !!activePauseType;
  const v = clampAutoWithdrawMin(inputAutoWithdrawMin?.value);
  if (autoWithdrawRow) autoWithdrawRow.classList.toggle('disabled', !on);
  if (autoWithdrawInputBox) autoWithdrawInputBox.classList.toggle('is-disabled', !on);
  if (inputAutoWithdrawMin) inputAutoWithdrawMin.disabled = !on || locked;
  if (autoWithdrawNote) {
    autoWithdrawNote.textContent = on
      ? `Aktif — default. Saat mode PR.Social aktif & bot jalan, saldo tersedia ≥ $${v.toFixed(2)} otomatis ditarik ke metode & alamat tersimpan di PR.Social (retry maks 2× bila ditolak).`
      : 'Nonaktif — saat aktif dan bot berjalan, bot memilih metode penarikan PR.Social yang tersedia & alamatnya tersimpan, lalu menarik seluruh saldo tersedia saat mencapai threshold; retry otomatis maks 2× bila ditolak.';
  }
}

function syncModeAutoWithdraw(modeKey) {
  if (modeKey !== 'foxi' && modeKey !== 'turbo') return;
  const cfg = MODE_SETTINGS[modeKey];
  const toggle = document.getElementById(cfg.autoWithdrawToggle);
  const input = document.getElementById(cfg.autoWithdrawInput);
  const row = document.getElementById(cfg.autoWithdrawRow);
  const box = document.getElementById(cfg.autoWithdrawInputBox);
  const note = document.getElementById(cfg.autoWithdrawNote);
  if (!toggle || !input) return;
  const locked = activeRunning || !!activePauseType;
  const on = !!toggle.checked;
  const v = clampAutoWithdrawForMode(modeKey, input.value);
  if (row) row.classList.toggle('disabled', !on);
  if (box) box.classList.toggle('is-disabled', !on);
  input.disabled = !on || locked;
  if (note) {
    if (modeKey === 'foxi') {
      const addr = String(foxiInputAutoWithdrawAddress?.value || '').trim();
      const addrOk = /^0x[a-fA-F0-9]{40}$/.test(addr);
      note.textContent = on
        ? `Aktif — default. Saat mode FoxiGrow aktif dan saldo USDT ≥ $${v.toFixed(2)} (min API $2), bot otomatis withdraw ke alamat BEP20 ${addrOk ? 'tersimpan' : '(belum diisi!)'} · fee 5% bila < $5.`
        : 'Nonaktif — aktifkan agar saldo USDT FoxiGrow ≥ $2 otomatis ditarik ke alamat BEP20 di atas.';
    } else {
      note.textContent = on
        ? `Aktif — default. Saldo ≥ €${v.toFixed(2)} otomatis diminta ke payout address tersimpan di Wallet TurboAbonnes (resmi butuh 20 task approved, hold 24 jam, kode email).`
        : 'Nonaktif — aktifkan agar saldo TurboAbonnes ≥ €0,10 otomatis diminta withdraw ke payout address di Wallet.';
    }
  }
}

// Statistik deteksi tugas bernilai besar per mode (dari state.highValue).
function renderHighValueStats(s) {
  const hvAll = (s && s.highValue) || {};
  MODE_KEYS.forEach(modeKey => {
    const cfg = MODE_SETTINGS[modeKey];
    const el = cfg && cfg.highValueStat ? document.getElementById(cfg.highValueStat) : null;
    if (!el) return;
    const tgl = cfg.highValueToggle ? document.getElementById(cfg.highValueToggle) : null;
    const on = !!(tgl && tgl.checked);
    const hv = hvAll[modeKey];
    if (!on) { el.textContent = 'Fitur nonaktif.'; return; }
    if (!hv || !Number(hv.at)) { el.textContent = 'Menunggu scan pertama…'; return; }
    const sym = hv.currency === 'EUR' ? '€' : '$';
    const th = Number(hv.threshold) || 0;
    const cnt = Number(hv.count) || 0;
    const tot = Number(hv.total) || 0;
    el.textContent = cnt > 0
      ? `Terdeteksi ${cnt} task ≥ ${sym}${th.toFixed(4)} · total ${sym}${tot.toFixed(4)} — diprioritaskan.`
      : `Belum ada task ≥ ${sym}${th.toFixed(4)} pada scan terakhir.`;
  });
}

// ── Render State ──────────────────────────────────────────────────────────────
function renderState(s) {
  if (!s) return;
  lastStateForUi = s;
  renderLicenseLine(s.license);
  renderModeIndicators(s);

  const fx = s.foxi || {};
  const tb = s.turbo || {};
  const running = !!s.running;
  const phase   = s.phase || 'idle';
  const maxHour = s.maxPerHour ?? currentMaxHour;
  const maxDay  = s.maxPerDay  ?? currentMaxDay;
  const activeErr = s.lastError || fx.lastError || tb.lastError || '';
  const hasLimitError = !running && activeErr && /limit|try again later/i.test(activeErr);
  const isPaused = running && phase === 'paused';
  const isLocked = running || phase === 'paused';

  activeRunning    = running;
  activePauseType  = phase === 'paused' ? (s.pauseType || 'hourly') : null;
  activePauseUntil = phase === 'paused' ? (s.pauseUntil || 0) : 0;

  if (screenEl) {
    screenEl.classList.toggle('is-idle', !running);
    screenEl.classList.toggle('is-paused', isPaused);
    screenEl.classList.toggle('is-locked', isLocked);
    screenEl.classList.remove('loading');
  }

  // Stamp status
  const stampState = hasLimitError ? 'error' : running ? (phase === 'paused' ? 'paused' : 'running') : 'idle';
  if (statusCard) {
    statusCard.dataset.state = stampState;
    statusCard.title = `${PHASE_LABELS[phase] || phase}${s.lastAction ? ' · ' + s.lastAction : ''}`;
  }
  if (statusLabel) {
    statusLabel.textContent = hasLimitError
      ? 'LIMIT'
      : !running
        ? 'SIAGA'
        : phase === 'paused'
          ? 'JEDA'
          : phase === 'reconnecting'
            ? 'OFF'
            : 'JALAN';
  }
  if (statusTime) statusTime.textContent = fmtClock(Date.now());
  updateTabMeta();

  renderUpdateBanner(s.update);

  // Pendapatan (ringkasan PR Social — hanya data PR.Social)
  if (statEarnedTotal) statEarnedTotal.textContent = Number(s.earnedToday ?? 0).toFixed(4);
  if (statEarnedAll) statEarnedAll.textContent = '$' + Number(s.earnedTotal ?? 0).toFixed(4);
  if (statWithdrawn) {
    statWithdrawn.textContent = s.withdrawnUsd != null ? '$' + Number(s.withdrawnUsd || 0).toFixed(4) : '—';
    statWithdrawn.title = s.withdrawnUsd != null
      ? `Total dana ditarik dari PR.Social${Number(s.withdrawnCount) ? ` (${Number(s.withdrawnCount)} penarikan)` : ''}${s.balanceUsd != null ? ` · Saldo dompet $${Number(s.balanceUsd).toFixed(4)}` : ''}`
      : 'Dompet PR.Social belum tersinkron';
  }
  if (statPendingReview) {
    statPendingReview.textContent = String(s.pendingReviewCount ?? 0);
    if (s.pendingReviewUsd != null) statPendingReview.title = `Estimasi lokal: $${Number(s.pendingReviewUsd).toFixed(4)}`;
  }
  if (statSessionCount) statSessionCount.textContent = `${Number(s.taskCount) || 0} task`;
  if (syncLabel) {
    const syncAt = Number(s.prSyncAt) || 0;
    const source = s.earnedTodaySource === 'pr_social' ? 'PR.Social' : 'Lokal';
    syncLabel.textContent = syncAt ? `${source} · ${fmtClock(syncAt)}` : source;
    syncLabel.title = s.earnedTodaySource === 'pr_social'
      ? 'Pendapatan hari ini disinkronkan dari PR.Social'
      : 'Belum tersinkron dari PR.Social';
  }

  // Ringkasan FoxiGrow — hanya data FoxiGrow (wallet API foxigrow.com / statistik mode foxi)
  const fxWalletOk = !!fx.walletOk;
  const fxErr = fx.walletError || '';
  if (foxiBalanceUsd) foxiBalanceUsd.textContent = fxWalletOk && fx.balanceUsd != null ? Number(fx.balanceUsd).toFixed(4) : '0.0000';
  if (foxiPoints) foxiPoints.textContent = fxWalletOk && fx.points != null ? Number(fx.points).toFixed(2) : '0.00';
  if (foxiEarnToday) foxiEarnToday.textContent = '$' + Number(fx.earnedToday ?? 0).toFixed(4);
  if (foxiEarnAll) foxiEarnAll.textContent = '$' + Number(fx.earnedTotal ?? 0).toFixed(4);
  if (foxiWithdrawn) {
    foxiWithdrawn.textContent = fxWalletOk && fx.withdrawnUsd != null ? '$' + Number(fx.withdrawnUsd || 0).toFixed(4) : '—';
    foxiWithdrawn.title = fxWalletOk
      ? `Total dana ditarik dari FoxiGrow${Number(fx.withdrawnCount) ? ` (${Number(fx.withdrawnCount)} penarikan)` : ''}${Number(fx.withdrawPendingUsd) > 0 ? ` · Sedang ditarik $${Number(fx.withdrawPendingUsd).toFixed(4)}` : ''}`
      : 'Dompet FoxiGrow belum termuat';
  }
  if (foxiTaskCount) foxiTaskCount.textContent = String(fx.totalCompletedQuests != null ? Number(fx.totalCompletedQuests) : (Number(fx.taskCount) || 0));
  if (foxiSessionCount) foxiSessionCount.textContent = `${Number(fx.taskCount) || 0} task`;
  if (foxiSyncLabel) {
    const fxAt = Number(fx.walletAt) || 0;
    foxiSyncLabel.textContent = fxWalletOk && fxAt ? `FoxiGrow · ${fmtClock(fxAt)}` : 'FoxiGrow';
    foxiSyncLabel.title = fxWalletOk ? 'Saldo & riwayat dari API foxigrow.com' : (fxErr || 'Belum termuat dari foxigrow.com');
  }
  if (foxiWalletNote) {
    let note = '';
    if (fxWalletOk) {
      const parts = [];
      if (fx.minWithdraw != null) parts.push(`Min. tarik $${Number(fx.minWithdraw).toFixed(2)}`);
      if (Number(fx.frozenUsd) > 0) parts.push(`Dibekukan $${Number(fx.frozenUsd).toFixed(4)}`);
      if (Number(fx.withdrawnCount) > 0) parts.push(`Ditarik $${Number(fx.withdrawnUsd || 0).toFixed(4)} (${Number(fx.withdrawnCount)}×)`);
      if (Number(fx.withdrawPendingUsd) > 0) parts.push(`Sedang ditarik $${Number(fx.withdrawPendingUsd).toFixed(4)}`);
      note = parts.join(' · ');
      if (fxErr) note = note ? `${note} · ${fxErr}` : fxErr;
    } else {
      note = fxErr || 'Memuat data FoxiGrow…';
    }
    const ck = fx.checkin && fx.checkin.ok ? fx.checkin : null;
    if (ck) {
      const ckNote = ck.todayChecked
        ? `Check-in harian ✓ streak ${Number(ck.streak) || 0} hari`
        : `Check-in harian belum — streak ${Number(ck.streak) || 0} hari (dikerjakan otomatis)`;
      note = note ? `${note} · ${ckNote}` : ckNote;
    }
    const awF = s.autoWithdraw && s.autoWithdraw.foxi;
    if (awF && awF.lastMessage) note = note ? `${note} · ${awF.lastMessage}` : awF.lastMessage;
    foxiWalletNote.textContent = note;
    foxiWalletNote.classList.toggle('is-error', !!fxErr && (!fxWalletOk || /gagal|login|sesi/i.test(fxErr)));
  }

  // Ringkasan TurboAbonnes — hanya data TurboAbonnes (app.turboabonnes.com)
  const tbWalletOk = !!tb.walletOk;
  const tbErr = tb.walletError || '';
  if (turboBalanceEur) turboBalanceEur.textContent = tbWalletOk && tb.balanceEur != null ? Number(tb.balanceEur).toFixed(4) : '0.0000';
  if (turboInReview) turboInReview.textContent = '€' + Number(tb.inReviewEur ?? 0).toFixed(4);
  if (turboEarnToday) turboEarnToday.textContent = '€' + Number(tb.earnedToday ?? 0).toFixed(4);
  if (turboEarnAll) turboEarnAll.textContent = '€' + Number(tb.earnedTotal ?? 0).toFixed(4);
  if (turboWithdrawn) {
    turboWithdrawn.textContent = tbWalletOk && tb.withdrawnEur != null ? '€' + Number(tb.withdrawnEur || 0).toFixed(4) : '—';
    turboWithdrawn.title = tbWalletOk
      ? `Total dana ditarik dari TurboAbonnes${Number(tb.withdrawnCount) ? ` (${Number(tb.withdrawnCount)} penarikan)` : ''}${Number(tb.withdrawPendingEur) > 0 ? ` · Sedang ditarik €${Number(tb.withdrawPendingEur).toFixed(4)}` : ''}`
      : 'Dompet TurboAbonnes belum termuat';
  }
  if (turboTaskCount) turboTaskCount.textContent = String(Number(tb.taskCount) || 0);
  if (turboSessionCount) turboSessionCount.textContent = `${Number(tb.taskCount) || 0} task`;
  if (turboDailyCount) turboDailyCount.textContent = `${Number(tb.dailyCount) || 0} / ${Number(tb.dailyLimit) || 200}`;
  if (turboSyncLabel) {
    const tbAt = Number(tb.walletAt) || 0;
    turboSyncLabel.textContent = tbWalletOk && tbAt ? `TurboAbonnes · ${fmtClock(tbAt)}` : 'TurboAbonnes';
    turboSyncLabel.title = tbWalletOk ? 'Saldo & riwayat dari app.turboabonnes.com' : (tbErr || 'Belum termuat dari turboabonnes.com');
  }
  if (turboWalletNote) {
    const parts = [];
    if (tbWalletOk) {
      if (tb.withdrawalsLocked && tb.tasksToGo != null) parts.push(`Withdraw terbuka setelah 20 task approved (sisa ${tb.tasksToGo})`);
      if (!tb.payoutAddressSet) parts.push('Payout address belum diisi di Wallet');
      if (Number(tb.withdrawnCount) > 0) parts.push(`Ditarik €${Number(tb.withdrawnEur || 0).toFixed(4)} (${Number(tb.withdrawnCount)}×)`);
      if (Number(tb.withdrawPendingEur) > 0) parts.push(`Sedang ditarik €${Number(tb.withdrawPendingEur).toFixed(4)}`);
      if (tb.likesGate) parts.push('TikTok like butuh Liked videos = Everyone');
      if (tb.notice) parts.push(tb.notice);
    }
    let note = parts.join(' · ') || (tbErr || (tbWalletOk ? `${Number(tb.openTasks) || 0} task open` : 'Memuat data TurboAbonnes…'));
    const awT = s.autoWithdraw && s.autoWithdraw.turbo;
    if (awT && awT.lastMessage) note = note ? `${note} · ${awT.lastMessage}` : awT.lastMessage;
    turboWalletNote.textContent = note;
    turboWalletNote.classList.toggle('is-error', !!(tbErr && (!tbWalletOk || /gagal|login|sesi/i.test(tbErr))) || !!tb.loginNeeded);
  }

  renderTicker(s);
  renderFoxiTicker(s);
  renderTurboTicker(s);
  renderPlatformRows(s);
  renderNotes(s);
  renderFoxiHistory(s);
  renderFoxiReddit(s);
  renderTurboHistory(s);
  renderHighValueStats(s);

  // Recheck My Tasks (khusus PR.Social)
  const rc = s.recheck;
  if (recheckBox && recheckDot && recheckText) {
    if (rc && s.prsEnabled !== false && (rc.active || (running && (phase === 'paused' || s.isFollowLimited) && rc.summary))) {
      recheckBox.classList.remove('hidden');
      recheckDot.classList.toggle('active', !!rc.active);
      if (rc.active) {
        const userPart = rc.currentUser ? ` · @${rc.currentUser}` : '';
        recheckText.textContent = `Recheck My Tasks (${rc.done}/${rc.total})${userPart}`;
      } else {
        recheckText.textContent = rc.summary;
      }
    } else {
      recheckBox.classList.add('hidden');
    }
  }

  // Cooldown / kuota state untuk ticker jeda
  window.__followCooldownUntil  = s.followCooldownUntil || s.igFollowLimitUntil || 0;
  window.__followCooldownReason = s.followCooldownReason || null;
  window.__waitUntilTs          = s.waitUntilTs || 0;
  window.__waitReason           = s.waitReason || '';
  window.__quotaState = s.quota || {
    follow:  { enabled: true, hour: s.followsThisHour ?? 0, hourMax: maxHour, day: s.followsToday ?? 0, dayMax: maxDay },
    like:    { enabled: true, hour: 0, hourMax: 12, day: 0, dayMax: 100 },
    comment: { enabled: true, hour: 0, hourMax: 6,  day: 0, dayMax: 50 },
  };
  window.__platformQuotaState = s.platformQuota || null;
  updateCooldownDisplay();

  // Tombol utama
  if (btnStart) btnStart.classList.toggle('hidden', running);
  if (btnStop) btnStop.classList.toggle('hidden', !running);

  // Kunci setelan saat bot aktif/jeda
  applyLockState(isLocked, isPaused);
}

// ── Settings Helpers ──────────────────────────────────────────────────────────
const clamp = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function updateSliderFill(el, val, min, max, color) {
  if (!el) return;
  const pct = ((val - min) / Math.max(1, max - min)) * 100;
  el.style.background = `linear-gradient(to right, ${color} 0%, ${color} ${pct}%, #d9e4d4 ${pct}%, #d9e4d4 100%)`;
}

function getModeEls(modeKey) {
  const cfg = MODE_SETTINGS[modeKey];
  const byId = (id) => (id ? document.getElementById(id) : null);
  return {
    cfg,
    follow: byId(cfg.follow),
    like: byId(cfg.like),
    comment: byId(cfg.comment),
    view: byId(cfg.view),
    other: byId(cfg.other),
    minToggle: byId(cfg.minRewardToggle),
    minInput: byId(cfg.minRewardInput),
    minRow: byId(cfg.minRewardRow),
    minBox: byId(cfg.minRewardBox),
    highValueToggle: byId(cfg.highValueToggle),
    highValueInput: byId(cfg.highValueInput),
    highValueRow: byId(cfg.highValueRow),
    highValueBox: byId(cfg.highValueBox),
  };
}

function syncModeReward(modeKey) {
  const els = getModeEls(modeKey);
  if (!els.minToggle || !els.minRow || !els.minInput) return;
  const on = els.minToggle.checked;
  const locked = activeRunning || !!activePauseType;
  els.minRow.classList.toggle('disabled', !on);
  if (els.minBox) els.minBox.classList.toggle('is-disabled', !on);
  els.minInput.disabled = !on || locked;
}

function syncModeHighValue(modeKey) {
  const els = getModeEls(modeKey);
  if (!els.highValueToggle || !els.highValueRow || !els.highValueInput) return;
  const on = els.highValueToggle.checked;
  const locked = activeRunning || !!activePauseType;
  els.highValueRow.classList.toggle('disabled', !on);
  if (els.highValueBox) els.highValueBox.classList.toggle('is-disabled', !on);
  els.highValueInput.disabled = !on || locked;
}

function syncFastModeUi() {
  if (!fastModeNote || !toggleFastMode) return;
  const on = !!toggleFastMode.checked;
  fastModeNote.textContent = on
    ? 'Aktif — pagu like/view naik otomatis dalam batas aman (IG like 16/jam · TikTok like 15/jam · view 45/jam; X like 8/jam · view 24/jam) dan istirahat manusiawi 2–4 mnt. Pagu follow, komentar IG/YouTube (2/jam · 10/hari), jeda captcha 10–15 dtk, jeda upload bukti 15–20 dtk, screenshot full-page, dan breaker tidak berubah.'
    : 'Nonaktif — pacing standar (like 12/jam, view 30/jam, istirahat 4–9 mnt). Aktifkan untuk sedikit lebih cepat tanpa mengubah pagu follow/komentar dan jeda keamanan.';
}

function applyLockState(isLocked, isPaused) {
  lockNotices.forEach(el => {
    el.classList.toggle('hidden', !isLocked);
    el.textContent = isPaused
      ? 'Bot sedang jeda — hentikan dulu untuk mengubah setelan.'
      : 'Bot aktif — hentikan dulu untuk mengubah setelan.';
  });
  document.querySelectorAll('.js-lockable').forEach(el => { el.disabled = isLocked; });
  ['sliderMax', 'inputMax', 'sliderMaxDay', 'inputMaxDay'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = isLocked;
  });
  syncSleepInputs();
  syncAutoWithdrawInputs();
  syncModeAutoWithdraw('foxi');
  syncModeAutoWithdraw('turbo');
  MODE_KEYS.forEach(k => { syncModeReward(k); syncModeHighValue(k); });
}

// ── Batas Individual per Platform ────────────────────────────────────────────
const PLATFORM_LIMIT_META = [
  ['tiktok', 'TikTok'],
  ['instagram', 'Instagram'],
  ['youtube', 'YouTube'],
  ['telegram', 'Telegram'],
  ['twitter', 'X (Twitter)'],
  ['other', 'Lainnya'],
];
const BUCKET_SHORT_LABELS = {
  follow: 'Follow',
  like: 'Like',
  comment: 'Komentar',
  view: 'View',
  other: 'Lainnya',
};
const LIMIT_BUCKETS = [
  ['follow', 'Follow / Subscribe / Join', 20, 12, 100],
  ['like', 'Like / React / Vote', 50, 12, 100],
  ['comment', 'Komentar', 50, 6, 50],
  ['view', 'View / Play / Visit', 100, 30, 150],
  ['other', 'Save / Share / Repost', 50, 15, 80],
];
// Samakan dengan batas aman di sw.js (jam, hari) per platform.
const PLATFORM_CAPS = {
  tiktok: { follow: [10, 100], like: [15, 150], comment: [8, 50], view: [60, 200], other: [20, 100] },
  instagram: { follow: [12, 100], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
  youtube: { follow: [15, 150], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
  telegram: { follow: [15, 150], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
  twitter: { follow: [8, 60], like: [10, 60], comment: [4, 25], view: [30, 150], other: [6, 40] },
  other: { follow: [15, 150], like: [20, 150], comment: [10, 50], view: [60, 200], other: [20, 100] },
};
const PLATFORM_FOLLOW_DEFAULTS = {
  tiktok: [10, 100], instagram: [12, 100], youtube: [11, 150], telegram: [11, 150], twitter: [4, 30], other: [11, 150],
};
const PLATFORM_BUCKET_DEFAULTS = {
  twitter: { like: [5, 40], comment: [2, 15], view: [15, 70], other: [3, 25] },
};
const TURBO_PLATFORM_LIMIT_META = [
  ['tiktok', 'TikTok'],
  ['youtube', 'YouTube'],
  ['instagram', 'Instagram'],
  ['other', 'Lainnya'],
];
function platformLimitMeta(modeKey) {
  return modeKey === 'turbo' ? TURBO_PLATFORM_LIMIT_META : PLATFORM_LIMIT_META;
}

function clampNum(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function renderPlatformLimits(limits, modeKey) {
  const cfg = MODE_SETTINGS[modeKey];
  const wrap = document.getElementById(cfg.platformLimitsId);
  if (!wrap) return;
  wrap.textContent = '';
  const src = limits && typeof limits === 'object' ? limits : {};
  const lockedNow = activeRunning || !!activePauseType;
  platformLimitMeta(modeKey).forEach(([key, name]) => {
    const det = document.createElement('details');
    det.className = 'plat-limit limit-item';
    det.dataset.key = key;
    if (key === 'tiktok') det.open = true;

    const sum = document.createElement('summary');
    const mark = document.createElement('span');
    mark.className = 'plat-mark mini';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = PLATFORM_MARKS[key] || '--';
    const nameEl = document.createElement('b');
    nameEl.textContent = name;
    const subEl = document.createElement('span');
    subEl.className = 'plat-limit-sub sum';
    subEl.id = 'platSub-' + modeKey + '-' + key;
    const pm = document.createElement('span');
    pm.className = 'pm';
    pm.setAttribute('aria-hidden', 'true');
    sum.append(mark, nameEl, subEl, pm);
    det.appendChild(sum);

    const body = document.createElement('div');
    body.className = 'plat-limit-body limit-grid';
    LIMIT_BUCKETS.forEach(([bucket, label, maxH, defH, defD]) => {
      const srcLim = (src[key] && src[key][bucket]) || {};
      const cap = (PLATFORM_CAPS[key] && PLATFORM_CAPS[key][bucket]) || [maxH, 500];
      const capH = Math.max(1, Math.min(maxH, cap[0]));
      const capD = Math.max(1, Math.min(500, cap[1]));
      const extraDef = bucket !== 'follow' && PLATFORM_BUCKET_DEFAULTS[key] && PLATFORM_BUCKET_DEFAULTS[key][bucket];
      const fDef = bucket === 'follow'
        ? (PLATFORM_FOLLOW_DEFAULTS[key] || [defH, Math.max(defH, defD)])
        : (extraDef || [defH, Math.max(defH, defD)]);
      const fallbackH = Math.min(capH, fDef[0]);
      const fallbackD = Math.max(fallbackH, Math.min(capD, fDef[1]));

      const row = document.createElement('div');
      row.className = 'plat-limit-row limit-cell';
      const lab = document.createElement('label');
      lab.textContent = BUCKET_SHORT_LABELS[bucket] || label;

      const inputs = document.createElement('div');
      inputs.className = 'plat-limit-inputs limit-pair';
      const makeInput = (kind, min, max, defVal) => {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'num-input plat-limit-input js-lockable';
        inp.min = String(min);
        inp.max = String(max);
        inp.step = '1';
        inp.dataset.mode = modeKey;
        inp.dataset.key = key;
        inp.dataset.bucket = bucket;
        inp.dataset.kind = kind;
        inp.value = String(clampNum(srcLim[kind] ?? defVal, min, max, defVal));
        inp.title = kind === 'hour' ? 'Batas per jam' : 'Batas per hari';
        if (lockedNow) inp.disabled = true;
        return inp;
      };
      const hourInput = makeInput('hour', 1, capH, fallbackH);
      const sep = document.createElement('span');
      sep.className = 'plat-limit-sep';
      sep.textContent = '/';
      const dayInput = makeInput('day', 1, capD, fallbackD);
      inputs.append(hourInput, sep, dayInput);
      row.append(lab, inputs);
      body.appendChild(row);
    });
    det.appendChild(body);
    wrap.appendChild(det);
  });
  refreshAllPlatformSummaries(modeKey);
}

function updatePlatformLimitSummary(key, modeKey) {
  const cfg = MODE_SETTINGS[modeKey];
  const wrap = document.getElementById(cfg.platformLimitsId);
  const det = wrap ? wrap.querySelector(`details.plat-limit[data-key="${key}"]`) : null;
  if (!det) return;
  const sub = det.querySelector('.plat-limit-sub');
  if (!sub) return;
  const val = (bucket, kind) => {
    const el = det.querySelector(`input[data-bucket="${bucket}"][data-kind="${kind}"]`);
    return parseInt(el?.value, 10) || 0;
  };
  sub.textContent = `follow ${val('follow', 'hour')}/${val('follow', 'day')}`;
  const q = window.__platformQuotaState && window.__platformQuotaState[key];
  sub.title = q && q.follow
    ? `Terpakai: ${q.follow.hour}/${q.follow.hourMax} jam · ${q.follow.day}/${q.follow.dayMax} hari`
    : '';
}

function refreshAllPlatformSummaries(modeKey) {
  platformLimitMeta(modeKey).forEach(([key]) => updatePlatformLimitSummary(key, modeKey));
}

function collectPlatformLimits(modeKey) {
  const cfg = MODE_SETTINGS[modeKey];
  const wrap = document.getElementById(cfg.platformLimitsId);
  if (!wrap || !wrap.querySelector('details.plat-limit')) return null;
  const out = {};
  platformLimitMeta(modeKey).forEach(([key]) => {
    const det = wrap.querySelector(`details.plat-limit[data-key="${key}"]`);
    if (!det) return;
    out[key] = {};
    LIMIT_BUCKETS.forEach(([bucket, , maxH, defH, defD]) => {
      const hEl = det.querySelector(`input[data-key="${key}"][data-bucket="${bucket}"][data-kind="hour"]`);
      const dEl = det.querySelector(`input[data-key="${key}"][data-bucket="${bucket}"][data-kind="day"]`);
      const cap = (PLATFORM_CAPS[key] && PLATFORM_CAPS[key][bucket]) || [maxH, 500];
      const capH = Math.max(1, Math.min(maxH, cap[0]));
      const capD = Math.max(1, Math.min(500, cap[1]));
      const h = clampNum(hEl?.value, 1, capH, Math.min(capH, defH));
      const d = clampNum(dEl?.value, h, capD, Math.max(h, Math.min(capD, defD)));
      out[key][bucket] = { hour: h, day: d };
    });
  });
  return out;
}

// ── Switch Sosmed per Jaringan ────────────────────────────────────────────────
const PLATFORM_TOGGLES = [
  { net: 'instagram', name: 'Instagram' },
  { net: 'tiktok', name: 'TikTok' },
  { net: 'youtube', name: 'YouTube' },
  { net: 'telegram', name: 'Telegram' },
  { net: 'twitter', name: 'X (Twitter)' },
  { net: 'facebook', name: 'Facebook' },
  { net: 'threads', name: 'Threads' },
  { net: 'linkedin', name: 'LinkedIn' },
  { net: 'discord', name: 'Discord' },
  { net: 'github', name: 'GitHub' },
  { net: 'pinterest', name: 'Pinterest' },
  { net: 'mastodon', name: 'Mastodon' },
  { net: 'max', name: 'MAX' },
  { net: 'reddit', name: 'Reddit' },
  { net: 'snapchat', name: 'Snapchat' },
  { net: 'twitch', name: 'Twitch' },
  { net: 'kick', name: 'Kick' },
  { net: 'soundcloud', name: 'SoundCloud' },
  { net: 'spotify', name: 'Spotify' },
  { net: 'bluesky', name: 'Bluesky' },
  { net: 'vkontakte', name: 'VK' },
  { net: 'odnoklassniki', name: 'OK' },
  { net: 'dzen', name: 'Dzen' },
  { net: 'bilibili', name: 'Bilibili' },
  { net: 'rumble', name: 'Rumble' },
  { net: 'clapper', name: 'Clapper' },
  { net: 'quora', name: 'Quora' },
  { net: 'likee', name: 'Likee' },
  { net: 'lemon8', name: 'Lemon8' },
  { net: 'jaco', name: 'Jaco' },
  { net: 'kwai', name: 'Kwai' },
  { net: 'vimeo', name: 'Vimeo' },
  { net: 'site', name: 'Website (Visit)' },
  { net: 'other', name: 'Lainnya' },
];
// FoxiGrow hanya mendukung jaringan berikut (daftar resmi FoxiGrow).
const FOXI_PLATFORM_TOGGLES = [
  { net: 'telegram', name: 'Telegram' },
  { net: 'twitter', name: 'X (Twitter)' },
  { net: 'instagram', name: 'Instagram' },
  { net: 'facebook', name: 'Facebook' },
  { net: 'github', name: 'GitHub' },
  { net: 'binance_square', name: 'Binance Square' },
  { net: 'tiktok', name: 'TikTok' },
  { net: 'youtube', name: 'YouTube' },
  { net: 'reddit', name: 'Reddit' },
  { net: 'linkedin', name: 'LinkedIn' },
];
const TURBO_PLATFORM_TOGGLES = [
  { net: 'tiktok', name: 'TikTok' },
  { net: 'youtube', name: 'YouTube' },
  { net: 'facebook', name: 'Facebook' },
  { net: 'instagram', name: 'Instagram' },
];
function platformToggleList(modeKey) {
  if (modeKey === 'foxi') return FOXI_PLATFORM_TOGGLES;
  if (modeKey === 'turbo') return TURBO_PLATFORM_TOGGLES;
  return PLATFORM_TOGGLES;
}
const platformTogglesBuilt = { prs: false, foxi: false, turbo: false };

function applyPlatformToggles(networksCfg, modeKey) {
  const wrap = document.getElementById(MODE_SETTINGS[modeKey].platformTogglesId);
  if (!wrap) return;
  const cfg = networksCfg && typeof networksCfg === 'object' ? networksCfg : {};
  wrap.querySelectorAll('input[data-net]').forEach(input => {
    const net = input.dataset.net;
    let on = cfg[net] !== undefined ? cfg[net] !== false : true;
    if (net !== 'other' && cfg[net] === undefined && cfg.other === false) on = false;
    input.checked = on;
  });
}

function renderPlatformToggles(networksCfg, modeKey) {
  const wrap = document.getElementById(MODE_SETTINGS[modeKey].platformTogglesId);
  if (!wrap) return;
  if (!platformTogglesBuilt[modeKey]) {
    wrap.textContent = '';
    platformToggleList(modeKey).forEach(({ net, name }) => {
      const label = document.createElement('label');
      label.className = 'plat-toggle';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'js-lockable';
      input.dataset.net = net;
      input.dataset.mode = modeKey;
      input.checked = true;
      input.setAttribute('aria-label', `Aktifkan tugas ${name} (${MODE_SETTINGS[modeKey].label})`);
      const span = document.createElement('span');
      span.className = 'pt-name';
      span.textContent = name;
      const sw = document.createElement('span');
      sw.className = 'ink-switch';
      sw.setAttribute('aria-hidden', 'true');
      input.addEventListener('change', () => {
        const boxes = Array.from(wrap.querySelectorAll('input[data-net]'));
        if (!boxes.some(b => b.checked)) {
          input.checked = true;
          return;
        }
        persistModeSettings(modeKey, false);
      });
      label.append(input, span, sw);
      wrap.appendChild(label);
    });
    platformTogglesBuilt[modeKey] = true;
  }
  applyPlatformToggles(networksCfg, modeKey);
  if (activeRunning || activePauseType) {
    wrap.querySelectorAll('input[data-net]').forEach(el => { el.disabled = true; });
  }
}

function collectPlatformNetworks(modeKey) {
  const list = platformToggleList(modeKey);
  const wrap = document.getElementById(MODE_SETTINGS[modeKey].platformTogglesId);
  const out = {};
  if (modeKey === 'prs') {
    // Pertahankan key tersembunyi (mis. binance_square) dari profil PR.Social sebelumnya.
    const prev = (modeProfilesUI[modeKey] && modeProfilesUI[modeKey].networks) || {};
    for (const k of Object.keys(prev)) out[k] = prev[k] !== false;
  }
  list.forEach(({ net }) => {
    const input = wrap ? wrap.querySelector(`input[data-net="${net}"]`) : null;
    out[net] = input ? !!input.checked : true;
  });
  return out;
}

// ── Simpan setelan (per mode / global) ────────────────────────────────────────
function flashSaved() {
  saveStatusEls.forEach(el => {
    el.textContent = 'Tersimpan ✓';
    el.classList.add('saved');
  });
  if (savedBadgeTimer) clearTimeout(savedBadgeTimer);
  savedBadgeTimer = setTimeout(() => {
    saveStatusEls.forEach(el => {
      el.textContent = 'Tersimpan otomatis';
      el.classList.remove('saved');
    });
  }, 1400);
}

function buildModeProfilePayload(modeKey) {
  const els = getModeEls(modeKey);
  const prev = modeProfilesUI[modeKey] || {};
  const rawMin = parseFloat(els.minInput?.value);
  const minVal = Number.isFinite(rawMin) && rawMin >= 0 ? Number(rawMin.toFixed(4)) : 0.0019;
  const rawHigh = parseFloat(els.highValueInput?.value);
  const highVal = Number.isFinite(rawHigh) && rawHigh >= 0 ? Number(rawHigh.toFixed(4)) : 0.05;
  const payload = {
    maxPerHour: prev.maxPerHour ?? currentMaxHour,
    maxPerDay: prev.maxPerDay ?? currentMaxDay,
    likeMaxPerHour: prev.likeMaxPerHour ?? 12, likeMaxPerDay: prev.likeMaxPerDay ?? 100,
    commentMaxPerHour: prev.commentMaxPerHour ?? 6, commentMaxPerDay: prev.commentMaxPerDay ?? 50,
    viewMaxPerHour: prev.viewMaxPerHour ?? 30, viewMaxPerDay: prev.viewMaxPerDay ?? 150,
    otherMaxPerHour: prev.otherMaxPerHour ?? 15, otherMaxPerDay: prev.otherMaxPerDay ?? 80,
    followEnabled: els.follow ? !!els.follow.checked : false,
    likeEnabled: els.like ? !!els.like.checked : false,
    commentEnabled: els.comment ? !!els.comment.checked : false,
    viewEnabled: els.view ? !!els.view.checked : false,
    otherEnabled: els.other ? !!els.other.checked : false,
    minRewardEnabled: !!els.minToggle?.checked,
    minRewardValue: minVal,
    highValueEnabled: !!els.highValueToggle?.checked,
    highValueMin: highVal,
    networks: collectPlatformNetworks(modeKey),
    platformLimits: collectPlatformLimits(modeKey) || prev.platformLimits || null,
  };
  if (modeKey === 'prs') {
    payload.autoWithdrawEnabled = !!toggleAutoWithdraw?.checked;
    payload.autoWithdrawMin = clampAutoWithdrawMin(inputAutoWithdrawMin?.value);
  } else if (modeKey === 'foxi') {
    payload.autoWithdrawEnabled = !!foxiToggleAutoWithdraw?.checked;
    payload.autoWithdrawMin = clampFoxiAutoWithdrawMin(foxiInputAutoWithdrawMin?.value);
    const rawAddr = String(foxiInputAutoWithdrawAddress?.value || '').trim();
    payload.autoWithdrawAddress = /^0x[a-fA-F0-9]{40}$/.test(rawAddr) ? rawAddr : '';
  } else if (modeKey === 'turbo') {
    payload.autoWithdrawEnabled = !!turboToggleAutoWithdraw?.checked;
    payload.autoWithdrawMin = clampTurboAutoWithdrawMin(turboInputAutoWithdrawMin?.value);
    payload.autoWithdrawEmailCode = String(turboInputAutoWithdrawCode?.value || '').trim().slice(0, 12);
  }
  return payload;
}

async function persistModeSettings(modeKey, normalizeInputs = true) {
  if (activeRunning || activePauseType) return;
  const payload = buildModeProfilePayload(modeKey);
  if (normalizeInputs) {
    const els = getModeEls(modeKey);
    if (els.minInput) els.minInput.value = payload.minRewardValue.toFixed(4);
    if (els.highValueInput) els.highValueInput.value = payload.highValueMin.toFixed(4);
    if (modeKey === 'prs' && inputAutoWithdrawMin) inputAutoWithdrawMin.value = clampAutoWithdrawMin(inputAutoWithdrawMin.value).toFixed(2);
    if (modeKey === 'foxi' && foxiInputAutoWithdrawMin) {
      foxiInputAutoWithdrawMin.value = clampFoxiAutoWithdrawMin(foxiInputAutoWithdrawMin.value).toFixed(2);
      if (foxiInputAutoWithdrawAddress) foxiInputAutoWithdrawAddress.value = payload.autoWithdrawAddress || '';
    }
    if (modeKey === 'turbo' && turboInputAutoWithdrawMin) {
      turboInputAutoWithdrawMin.value = clampTurboAutoWithdrawMin(turboInputAutoWithdrawMin.value).toFixed(2);
      if (turboInputAutoWithdrawCode) turboInputAutoWithdrawCode.value = payload.autoWithdrawEmailCode || '';
    }
  }
  const res = await send({ type: 'SET_SETTINGS', settings: { mode: modeKey, profile: payload } });
  if (res?.ok) {
    modeProfilesUI[modeKey] = Object.assign({}, modeProfilesUI[modeKey] || {}, payload);
    if (modeKey === 'foxi' || modeKey === 'turbo') syncModeAutoWithdraw(modeKey);
    flashSaved();
  }
}

function scheduleModeSave(modeKey, normalizeInputs = false) {
  if (activeRunning || activePauseType) return;
  if (autoSaveTimers[modeKey]) clearTimeout(autoSaveTimers[modeKey]);
  autoSaveTimers[modeKey] = setTimeout(() => persistModeSettings(modeKey, normalizeInputs), 200);
}

async function persistGlobalSettings() {
  if (activeRunning || activePauseType) return;
  const states = {
    prs: !!toggleModePrs?.checked,
    foxi: !!toggleModeFoxi?.checked,
    turbo: !!toggleModeTurbo?.checked,
  };
  if (!states.prs && !states.foxi && !states.turbo) {
    states.prs = true;
    applyModeIndicators(states);
  }
  const payload = {
    prsEnabled: states.prs,
    foxiEnabled: states.foxi,
    turboEnabled: states.turbo,
    sleepEnabled: !!toggleSleep?.checked,
    sleepStart: inputSleepStart?.value || '23:00',
    sleepEnd: inputSleepEnd?.value || '04:30',
    fastModeEnabled: !!toggleFastMode?.checked,
  };
  const res = await send({ type: 'SET_SETTINGS', settings: payload });
  if (res?.ok) {
    applyModeIndicators(states);
    flashSaved();
    if (states.foxi) refreshFoxiDataLive(true);
    if (states.turbo) refreshTurboDataLive(true);
    if (states.prs) refreshPrsDataLive(true);
  } else {
    applyModeIndicators(modeEnabledUI);
  }
}

function scheduleGlobalSave() {
  if (activeRunning || activePauseType) return;
  if (autoSaveTimers.global) clearTimeout(autoSaveTimers.global);
  autoSaveTimers.global = setTimeout(() => persistGlobalSettings(), 200);
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  saveStatusEls.forEach(el => { el.textContent = 'Tersimpan otomatis'; });
  // Gerbang lisensi: tanpa lisensi valid, arahkan popup ke halaman aktivasi.
  const licRes = await send({ type: 'GET_LICENSE' });
  if (!licRes || !licRes.ok || !licRes.license || licRes.license.valid !== true) {
    location.replace('license.html?from=popup');
    return;
  }
  const resState = await send({ type: 'GET_STATE' });
  if (resState?.state) renderState(resState.state);

  const resSetting = await send({ type: 'GET_SETTINGS' });
  if (resSetting?.ok) {
    absMaxHour     = resSetting.absMax ?? 20;
    absMinDay      = resSetting.absMinDay ?? 50;
    absMaxDay      = resSetting.absMaxDay ?? 200;
    const legacy   = resSetting.settings || {};
    currentMaxHour = clamp(legacy.maxPerHour, 1, absMaxHour, 12);
    currentMaxDay  = clamp(legacy.maxPerDay, absMinDay, absMaxDay, 100);

    const profiles = resSetting.profiles || {};
    modeProfilesUI.prs = profiles.prs || legacy;
    modeProfilesUI.foxi = profiles.foxi || profiles.prs || legacy;
    modeProfilesUI.turbo = profiles.turbo || profiles.prs || legacy;
    const enabledInit = {
      prs: resSetting.prsEnabled !== undefined ? !!resSetting.prsEnabled : (legacy.prsEnabled !== undefined ? !!legacy.prsEnabled : !legacy.foxiEnabled),
      foxi: resSetting.foxiEnabled !== undefined ? !!resSetting.foxiEnabled : !!legacy.foxiEnabled,
      turbo: resSetting.turboEnabled !== undefined ? !!resSetting.turboEnabled : !!legacy.turboEnabled,
    };
    if (!enabledInit.prs && !enabledInit.foxi && !enabledInit.turbo) enabledInit.prs = true;

    // Global
    if (toggleSleep) toggleSleep.checked = !!legacy.sleepEnabled;
    if (inputSleepStart) inputSleepStart.value = legacy.sleepStart || '23:00';
    if (inputSleepEnd) inputSleepEnd.value = legacy.sleepEnd || '04:30';
    if (toggleFastMode) toggleFastMode.checked = !!legacy.fastModeEnabled;
    syncFastModeUi();
    syncSleepInputs();

    // Profil tiap mode
    MODE_KEYS.forEach(modeKey => {
      const prof = modeProfilesUI[modeKey] || legacy;
      const cfg = MODE_SETTINGS[modeKey];
      const setChk = (id, val, dflt = true) => { const el = id ? document.getElementById(id) : null; if (el) el.checked = val === undefined ? dflt : val !== false; };
      setChk(cfg.follow, prof.followEnabled, true);
      setChk(cfg.like, prof.likeEnabled, true);
      setChk(cfg.comment, prof.commentEnabled, true);
      setChk(cfg.view, prof.viewEnabled, modeKey !== 'turbo');
      setChk(cfg.other, prof.otherEnabled, modeKey !== 'turbo');
      const mt = document.getElementById(cfg.minRewardToggle);
      const mi = document.getElementById(cfg.minRewardInput);
      if (mt) mt.checked = !!prof.minRewardEnabled;
      if (mi) mi.value = (Number.isFinite(Number(prof.minRewardValue)) ? Number(prof.minRewardValue) : (modeKey === 'turbo' ? 0.0001 : 0.0019)).toFixed(4);
      const ht = document.getElementById(cfg.highValueToggle);
      const hi = document.getElementById(cfg.highValueInput);
      if (ht) ht.checked = !!prof.highValueEnabled;
      if (hi) hi.value = (Number.isFinite(Number(prof.highValueMin)) ? Number(prof.highValueMin) : 0.05).toFixed(4);
      renderPlatformToggles(prof.networks || null, modeKey);
      renderPlatformLimits(prof.platformLimits || null, modeKey);
      syncModeReward(modeKey);
      syncModeHighValue(modeKey);

      [cfg.follow, cfg.like, cfg.comment, cfg.view, cfg.other].filter(Boolean).forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('change', () => {
          const anyOn = [cfg.follow, cfg.like, cfg.comment, cfg.view, cfg.other].filter(Boolean).some(x => document.getElementById(x)?.checked);
          if (!anyOn) { el.checked = true; return; }
          persistModeSettings(modeKey, false);
        });
      });
      if (mt) mt.addEventListener('change', () => { syncModeReward(modeKey); persistModeSettings(modeKey, false); });
      if (mi) {
        mi.addEventListener('input', () => scheduleModeSave(modeKey, false));
        mi.addEventListener('change', () => persistModeSettings(modeKey, true));
      }
      if (ht) ht.addEventListener('change', () => { syncModeHighValue(modeKey); persistModeSettings(modeKey, false); });
      if (hi) {
        hi.addEventListener('input', () => scheduleModeSave(modeKey, false));
        hi.addEventListener('change', () => persistModeSettings(modeKey, true));
      }
      const plWrap = document.getElementById(cfg.platformLimitsId);
      if (plWrap) {
        plWrap.addEventListener('input', (e) => {
          const det = e.target.closest && e.target.closest('details.plat-limit');
          if (det) updatePlatformLimitSummary(det.dataset.key, modeKey);
          scheduleModeSave(modeKey, false);
        });
        plWrap.addEventListener('change', (e) => {
          const det = e.target.closest && e.target.closest('details.plat-limit');
          if (det) updatePlatformLimitSummary(det.dataset.key, modeKey);
          persistModeSettings(modeKey, false);
        });
      }
    });

    // Tarik saldo otomatis tiap mode
    const prsProf = modeProfilesUI.prs || {};
    if (toggleAutoWithdraw) toggleAutoWithdraw.checked = prsProf.autoWithdrawEnabled !== false;
    if (inputAutoWithdrawMin) inputAutoWithdrawMin.value = clampAutoWithdrawMin(prsProf.autoWithdrawMin ?? 0.5).toFixed(2);
    syncAutoWithdrawInputs();
    const foxiProf = modeProfilesUI.foxi || {};
    if (foxiToggleAutoWithdraw) foxiToggleAutoWithdraw.checked = foxiProf.autoWithdrawEnabled !== false;
    if (foxiInputAutoWithdrawMin) foxiInputAutoWithdrawMin.value = clampFoxiAutoWithdrawMin(foxiProf.autoWithdrawMin ?? 2).toFixed(2);
    if (foxiInputAutoWithdrawAddress) foxiInputAutoWithdrawAddress.value = foxiProf.autoWithdrawAddress || '';
    syncModeAutoWithdraw('foxi');
    const turboProf = modeProfilesUI.turbo || {};
    if (turboToggleAutoWithdraw) turboToggleAutoWithdraw.checked = turboProf.autoWithdrawEnabled !== false;
    if (turboInputAutoWithdrawMin) turboInputAutoWithdrawMin.value = clampTurboAutoWithdrawMin(turboProf.autoWithdrawMin ?? 0.10).toFixed(2);
    if (turboInputAutoWithdrawCode) turboInputAutoWithdrawCode.value = turboProf.autoWithdrawEmailCode || '';
    syncModeAutoWithdraw('turbo');
    applyModeIndicators(enabledInit);
    if (lastStateForUi) renderHighValueStats(lastStateForUi);
  } else {
    applyModeIndicators({ prs: true, foxi: false, turbo: false });
  }

  // Events switch mode (hanya di banner tab masing-masing; multi-aktif, minimal satu mode aktif)
  const bindModeSwitch = (el, mode) => {
    if (!el) return;
    el.addEventListener('change', () => {
      const next = { ...modeEnabledUI, [mode]: !!el.checked };
      if (!next.prs && !next.foxi && !next.turbo) { el.checked = true; return; }
      applyModeIndicators(next);
      persistGlobalSettings();
    });
  };
  bindModeSwitch(toggleModePrs, 'prs');
  bindModeSwitch(toggleModeFoxi, 'foxi');
  bindModeSwitch(toggleModeTurbo, 'turbo');
  toggleSleep?.addEventListener('change', () => { syncSleepInputs(); persistGlobalSettings(); });
  inputSleepStart?.addEventListener('change', () => { syncSleepInputs(); persistGlobalSettings(); });
  inputSleepEnd?.addEventListener('change', () => { syncSleepInputs(); persistGlobalSettings(); });
  toggleFastMode?.addEventListener('change', () => { syncFastModeUi(); persistGlobalSettings(); });

  // Tarik saldo otomatis PR.Social
  toggleAutoWithdraw?.addEventListener('change', () => { syncAutoWithdrawInputs(); persistModeSettings('prs', false); });
  inputAutoWithdrawMin?.addEventListener('input', () => { syncAutoWithdrawInputs(); scheduleModeSave('prs', false); });
  inputAutoWithdrawMin?.addEventListener('change', () => { syncAutoWithdrawInputs(); persistModeSettings('prs', true); });

  // Tarik saldo otomatis FoxiGrow
  foxiToggleAutoWithdraw?.addEventListener('change', () => { syncModeAutoWithdraw('foxi'); persistModeSettings('foxi', false); });
  foxiInputAutoWithdrawMin?.addEventListener('input', () => { syncModeAutoWithdraw('foxi'); scheduleModeSave('foxi', false); });
  foxiInputAutoWithdrawMin?.addEventListener('change', () => { syncModeAutoWithdraw('foxi'); persistModeSettings('foxi', true); });
  foxiInputAutoWithdrawAddress?.addEventListener('input', () => scheduleModeSave('foxi', false));
  foxiInputAutoWithdrawAddress?.addEventListener('change', () => { syncModeAutoWithdraw('foxi'); persistModeSettings('foxi', true); });

  // Tarik saldo otomatis TurboAbonnes
  turboToggleAutoWithdraw?.addEventListener('change', () => { syncModeAutoWithdraw('turbo'); persistModeSettings('turbo', false); });
  turboInputAutoWithdrawMin?.addEventListener('input', () => { syncModeAutoWithdraw('turbo'); scheduleModeSave('turbo', false); });
  turboInputAutoWithdrawMin?.addEventListener('change', () => { syncModeAutoWithdraw('turbo'); persistModeSettings('turbo', true); });
  turboInputAutoWithdrawCode?.addEventListener('input', () => scheduleModeSave('turbo', false));
  turboInputAutoWithdrawCode?.addEventListener('change', () => { persistModeSettings('turbo', true); });

  applyLockState(activeRunning || !!activePauseType, !!activePauseType);
  if (currentTabName === 'prs' || modeEnabledUI.prs) refreshPrsDataLive();
  if (currentTabName === 'foxi' || modeEnabledUI.foxi) refreshFoxiDataLive();
  if (currentTabName === 'turbo' || modeEnabledUI.turbo) refreshTurboDataLive();

  const toggleMonitor = document.getElementById('toggleMonitor');
  const monitorTokenRow = document.getElementById('monitorTokenRow');
  const monitorTokenField = document.getElementById('monitorTokenField');
  const btnCopyToken = document.getElementById('btnCopyToken');
  if (toggleMonitor && monitorTokenRow && monitorTokenField && btnCopyToken) {
    const monRes = await send({ type: 'GET_MONITOR' });
    if (monRes?.ok) {
      toggleMonitor.checked = !!monRes.enabled;
      monitorTokenField.value = monRes.token || '';
      monitorTokenRow.classList.toggle('hidden', !monRes.enabled);
    }
    toggleMonitor.addEventListener('change', async () => {
      const res = await send({ type: 'SET_MONITOR', enabled: toggleMonitor.checked });
      if (res?.ok) monitorTokenRow.classList.toggle('hidden', !res.enabled);
    });
    btnCopyToken.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(monitorTokenField.value || ''); } catch {}
    });
  }

  // Laporan Telegram
  const toggleTelegram = document.getElementById('toggleTelegram');
  const inputTelegramToken = document.getElementById('inputTelegramToken');
  const inputTelegramChat = document.getElementById('inputTelegramChat');
  const inputTelegramInterval = document.getElementById('inputTelegramInterval');
  const toggleTelegramEvents = document.getElementById('toggleTelegramEvents');
  const btnTelegramTest = document.getElementById('btnTelegramTest');
  const telegramNote = document.getElementById('telegramNote');
  const telegramStatus = document.getElementById('telegramStatus');
  if (toggleTelegram && btnTelegramTest) {
    let tgSaving = false;
    const tgSetStatus = (text, kind = '') => {
      if (!telegramStatus) return;
      telegramStatus.textContent = text || '';
      telegramStatus.classList.toggle('is-ok', kind === 'ok');
      telegramStatus.classList.toggle('is-err', kind === 'err');
    };
    const applyTelegramView = (res) => {
      if (!res || res.enabled === undefined) return;
      toggleTelegram.checked = !!res.enabled;
      if (inputTelegramChat) inputTelegramChat.value = res.chatId || '';
      if (inputTelegramInterval) inputTelegramInterval.value = String(res.intervalMin || 60);
      if (toggleTelegramEvents) toggleTelegramEvents.checked = res.events !== false;
      if (inputTelegramToken) {
        inputTelegramToken.value = '';
        inputTelegramToken.placeholder = res.hasToken
          ? `Tersimpan ${res.tokenMasked || ''}${res.tokenFromFile ? ' (config)' : ''} — isi hanya untuk mengganti`
          : '123456789:AA...';
      }
      if (telegramNote) {
        const lastTxt = res.lastReportAt
          ? new Date(res.lastReportAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          : 'belum pernah';
        const stateTxt = res.ready ? 'Aktif' : (res.hasToken && res.chatId ? 'Nonaktif' : 'Lengkapi token & chat ID');
        telegramNote.textContent = `${stateTxt} · laporan terakhir: ${lastTxt}${res.lastError ? ' · error: ' + res.lastError : ''}`;
      }
    };
    const saveTelegram = async (opts = {}) => {
      if (tgSaving) return null;
      tgSaving = true;
      try {
        const payload = {
          enabled: !!toggleTelegram.checked,
          chatId: inputTelegramChat?.value.trim() || '',
          intervalMin: Number(inputTelegramInterval?.value) || 60,
          events: !!toggleTelegramEvents?.checked,
        };
        const tok = inputTelegramToken?.value.trim() || '';
        if (tok) payload.token = tok;
        const res = await send({ type: 'SET_TELEGRAM', ...payload });
        if (res && res.ok) {
          applyTelegramView(res);
          if (!opts.silent) tgSetStatus('Tersimpan', 'ok');
        } else {
          tgSetStatus((res && res.error) || 'Gagal menyimpan', 'err');
        }
        return res;
      } finally {
        tgSaving = false;
      }
    };
    const tgRes = await send({ type: 'GET_TELEGRAM' });
    applyTelegramView(tgRes);
    toggleTelegram.addEventListener('change', () => saveTelegram());
    inputTelegramChat?.addEventListener('change', () => saveTelegram());
    inputTelegramInterval?.addEventListener('change', () => saveTelegram());
    toggleTelegramEvents?.addEventListener('change', () => saveTelegram());
    inputTelegramToken?.addEventListener('change', () => { if (inputTelegramToken.value.trim()) saveTelegram(); });
    btnTelegramTest.addEventListener('click', async () => {
      btnTelegramTest.disabled = true;
      tgSetStatus('Menyimpan & mengirim...');
      await saveTelegram({ silent: true });
      const res = await send({ type: 'TEST_TELEGRAM' });
      btnTelegramTest.disabled = false;
      if (res && res.ok) {
        applyTelegramView(res);
        tgSetStatus('Terkirim ✓ cek Telegram', 'ok');
      } else {
        applyTelegramView(res);
        tgSetStatus('Gagal: ' + ((res && res.error) || 'tidak diketahui'), 'err');
      }
    });
  }

  document.body.classList.remove('loading');
}

// ── Listeners ─────────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener(msg => {
  if (msg && msg.type === 'STATE_UPDATE' && msg.state) renderState(msg.state);
});

btnStart?.addEventListener('click', async () => {
  btnStart.disabled = true;
  // Semua mode yang aktif (1, 2, atau ketiganya) dijalankan sekaligus oleh service worker.
  await send({ type: 'START_BOT' });
  btnStart.disabled = false;
});

btnStop?.addEventListener('click', async () => {
  btnStop.disabled = true;
  await send({ type: 'STOP_BOT' });
  btnStop.disabled = false;
});

btnMonitor?.addEventListener('click', () => {
  send({ type: 'OPEN_DASHBOARD' });
});

if (btnDismissUpdate) {
  btnDismissUpdate.addEventListener('click', async () => {
    if (updateBanner) updateBanner.classList.add('hidden');
    const version = latestUpdateInfo && latestUpdateInfo.latestVersion ? latestUpdateInfo.latestVersion : '';
    await send({ type: 'DISMISS_UPDATE', version });
  });
}

if (btnDownloadUpdate) {
  btnDownloadUpdate.addEventListener('click', async (event) => {
    event.preventDefault();
    if (btnDownloadUpdate.getAttribute('aria-busy') === 'true') return;
    const previousText = btnDownloadUpdate.textContent;
    let res = null;
    btnDownloadUpdate.textContent = 'Menyiapkan...';
    btnDownloadUpdate.setAttribute('aria-busy', 'true');
    try {
      res = await send({ type: 'GET_UPDATE_DOWNLOAD' });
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
        || safeHttpUrl(latestUpdateInfo && latestUpdateInfo.pageUrl)
        || 'https://github.com/';
      window.open(fallback, '_blank', 'noopener');
    } finally {
      btnDownloadUpdate.removeAttribute('aria-busy');
    }
  });
}

if (btnCheckUpdate) {
  let resetLabelTimer = null;
  btnCheckUpdate.addEventListener('click', async () => {
    if (resetLabelTimer) clearTimeout(resetLabelTimer);
    btnCheckUpdate.disabled = true;
    btnCheckUpdate.textContent = 'Memeriksa...';
    btnCheckUpdate.title = '';
    const res = await send({ type: 'CHECK_UPDATE' });
    btnCheckUpdate.disabled = false;
    if (res?.ok && res.update) {
      renderUpdateBanner(res.update);
      const hasNew = !!res.update.hasUpdate;
      const showUpdate = hasNew && res.update.dismissedVersion !== res.update.latestVersion;
      btnCheckUpdate.textContent = res.update.lastError
        ? 'Gagal cek'
        : (showUpdate ? 'Update ada!' : (hasNew ? 'Pengingat ditutup' : 'Sudah terbaru'));
      btnCheckUpdate.title = res.update.lastError || '';
    } else {
      btnCheckUpdate.textContent = 'Gagal cek';
      btnCheckUpdate.title = (res && res.error) || '';
    }
    resetLabelTimer = setTimeout(() => {
      btnCheckUpdate.textContent = 'Cek update';
    }, 3000);
  });
}

// Tick hitung mundur setiap 1 detik di popup
setInterval(updateCooldownDisplay, 1000);

// Poll status lengkap setiap 2 detik
setInterval(async () => {
  const res = await send({ type: 'GET_STATE' });
  if (res?.state) renderState(res.state);
}, 2000);

init();
