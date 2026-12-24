#!/usr/bin/env node
// Tuntasin Mobile CLI — kontrol Tuntasin versi HP langsung dari terminal Termux.
// Berkomunikasi dengan service worker ekstensi Tuntasin di Chromium headless lewat CDP lokal.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PREFIX = process.env.PREFIX || '/data/data/com.termux/files/usr';
const ROOTFS_NEW = path.join(PREFIX, 'var/lib/proot-distro/containers/debian/rootfs');
const ROOTFS_LEGACY = path.join(PREFIX, 'var/lib/proot-distro/installed-rootfs/debian');
const ROOTFS = fs.existsSync(ROOTFS_NEW) ? ROOTFS_NEW : ROOTFS_LEGACY;
const CDP_PORT = Number(process.env.TUNTASIN_CDP_PORT || 9223);
const CDP = `http://127.0.0.1:${CDP_PORT}`;
const EXT_GUEST = '/opt/tuntasin/ekstensi-tuntasin';
const EXT_PROFILE_DEFAULT = path.join(ROOTFS, 'root/.config/tuntasin-chromium/Default');
const EXT_URL_RX = /^chrome-extension:\/\/([a-p]{32})\/(sw\.js|license\.html|dashboard\.html|popup\.html|cli\.html)(?:[?#/]|$)/;
const NO_COLOR = Boolean(process.env.NO_COLOR);
const paint = (code) => (s) => (NO_COLOR ? String(s) : `\x1b[${code}m${s}\x1b[0m`);
const bold = paint('1');
const dim = paint('2');
const red = paint('31');
const green = paint('32');
const yellow = paint('33');
const cyan = paint('36');
const gray = paint('90');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (v, cur = '$', digits = 4) => (v == null || v === '' || Number.isNaN(Number(v)) ? '—' : `${cur}${Number(v).toFixed(digits)}`);
const num = (v, d = 2) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(d));
const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false }) : '-');
const fmtDateTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false, day: '2-digit', month: 'short' }) : '-');
const tzNow = () => new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false });

function extVersion() {
  try { return String(JSON.parse(fs.readFileSync(path.join(DIR, 'extension', 'version.json'), 'utf8')).version || '?'); } catch { return '?'; }
}

const PHASE_LABEL = {
  idle: 'Siaga', starting: 'Memulai', paused: 'Jeda', waiting_follow: 'Menunggu follow', clicking_start: 'Memulai task',
  opening_instagram: 'Membuka Instagram', opening_tiktok: 'Membuka TikTok', opening_youtube: 'Membuka YouTube',
  opening_target: 'Membuka target', acting: 'Aksi berjalan', verifying: 'Verifikasi',
  foxi_pick: 'FoxiGrow: pilih quest', foxi_claim: 'FoxiGrow: klaim', foxi_act: 'FoxiGrow: aksi', foxi_verify: 'FoxiGrow: verifikasi',
  turbo_scan: 'TurboAbonnes: scan', turbo_claim: 'TurboAbonnes: ambil task', turbo_act: 'TurboAbonnes: aksi', turbo_verify: 'TurboAbonnes: verifikasi',
};
const phaseLabel = (p) => PHASE_LABEL[String(p || '')] || String(p || '-').replace(/_/g, ' ');

function fmtLicense(licWrap) {
  const l = licWrap && licWrap.license ? licWrap.license : licWrap;
  if (!l) return red('TIDAK AKTIF') + dim(' (belum ada lisensi — jalankan: ./tuntasin license)');
  if (l.valid) {
    const exp = l.is_lifetime ? 'LIFETIME' : `${l.plan ? l.plan + ' · ' : ''}s/d ${l.expires_at_str || '-'}${l.days_left != null ? ` (sisa ${l.days_left} hari)` : ''}`;
    return green('AKTIF') + ' · ' + bold(exp) + (l.buyer ? dim(` · ${l.buyer}`) : '');
  }
  return red('TIDAK AKTIF') + (l.code ? dim(` (${l.code})`) : '') + (l.reason ? ` — ${l.reason}` : '');
}

function fmtLogLine(l) {
  if (typeof l === 'string') return l;
  const lvl = String(l.level || 'info').toLowerCase();
  const tag = lvl === 'error' ? 'ERR ' : lvl === 'warn' ? 'WARN' : lvl === 'success' ? 'OK  ' : 'INFO';
  let t = '';
  if (typeof l.time === 'number') t = fmtTime(l.time);
  else if (typeof l.time === 'string' && l.time) t = l.time;
  return `${t ? t + ' ' : ''}[${tag}] ${l.msg || ''}`;
}

function renderStatus(st, licWrap, { compact = false } = {}) {
  const lic = licWrap && licWrap.license ? licWrap.license : licWrap;
  const now = Date.now();
  const out = [];
  out.push(`${bold('TUNTASIN MOBILE')} ${dim('· CLI v' + extVersion())}   ${dim(tzNow())}`);
  out.push('');
  const runBadge = st.running ? (st.pauseType ? yellow('● JEDA') : green('● JALAN')) : red('○ BERHENTI');
  out.push(`${bold('Bot')}       : ${runBadge}${st.phase ? dim(' · fase: ' + phaseLabel(st.phase)) : ''}${st.pauseType ? dim(` (${st.pauseType}${st.pauseUntil ? ' s/d ' + fmtDateTime(st.pauseUntil) : ''})`) : ''}`);
  out.push(`${bold('Lisensi')}   : ${fmtLicense(lic)}`);
  const modes = (st.activeModes || []).map((m) => (m === 'prs' ? 'PR.Social' : m === 'foxi' ? 'FoxiGrow' : m === 'turbo' ? 'TurboAbonnes' : m)).join(' · ') || '-';
  out.push(`${bold('Mode')}      : ${modes}`);
  if (st.currentTask && st.currentTask.label) out.push(`${bold('Task')}      : ${st.currentTask.label}${st.currentTask.stage ? dim(' · ' + st.currentTask.stage) : ''}`);
  if (st.lastAction) out.push(dim('Aksi terakhir : ' + String(st.lastAction).slice(0, 160)));
  if (st.lastError) out.push(red('Error terakhir: ' + String(st.lastError).slice(0, 180)));
  out.push(`${bold('Sesi')}      : ${st.taskCount ?? 0} task · ${st.confirmedCount ?? 0} terkonfirmasi · ${st.errorCount ?? 0} error · ${st.skippedCount ?? 0} dilewati`);
  out.push('');
  out.push(bold('PENDAPATAN & SALDO'));
  out.push(`  ${bold('PR.Social')}    hari ini ${money(st.prTodayUsd)} · total ${money(st.prTotalUsd)} · saldo ${money(st.balanceUsd)} · ditarik ${money(st.withdrawnUsd)}${st.withdrawnCount ? dim(` (${st.withdrawnCount}×)`) : ''} · tinjau ${st.pendingReviewCount ?? 0}`);
  const f = st.foxi || {};
  const fGate = f.gateUntil > now ? yellow(` · jeda s/d ${fmtDateTime(f.gateUntil)}`) : '';
  out.push(`  ${bold('FoxiGrow')}    saldo ${money(f.balanceUsd)} · FG ${num(f.points)} · hari ini ${money(f.earnedToday)} · total ${money(f.earnedTotal)} · task ${f.taskCount ?? 0} (${f.confirmedCount ?? 0} ok)${fGate}`);
  const tb = st.turbo || {};
  const tbGate = tb.likesGate ? yellow(' · gate TikTok like tertutup') : '';
  out.push(`  ${bold('TurboAbonnes')} saldo ${money(tb.balanceEur, '€')} · hari ini ${money(tb.earnedToday, '€')} · total ${money(tb.earnedTotal, '€')} · ditarik ${money(tb.withdrawnEur, '€')} · tinjauan ${money(tb.inReviewEur, '€')}${tbGate}`);
  const notes = [];
  if (f.gateUntil > now) notes.push(`FoxiGrow dijeda s/d ${fmtDateTime(f.gateUntil)}`);
  for (const [net, p] of Object.entries(st.platforms || {})) {
    if (p && p.cooldownUntil > now) notes.push(`${net} cooldown s/d ${fmtTime(p.cooldownUntil)}`);
  }
  if (notes.length) out.push(`${yellow('Catatan')}   : ${notes.join(' | ')}`);
  if (!compact) {
    const logs = Array.isArray(st.logs) ? st.logs.slice(0, 7) : [];
    if (logs.length) {
      out.push('');
      out.push(bold('LOG TERAKHIR'));
      for (const l of logs) out.push('  ' + dim(fmtLogLine(l)));
    }
  }
  return out.join('\n');
}

class BridgeError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

async function fetchJson(url, opts = {}, timeout = 2500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function cdpList() { try { return await fetchJson(`${CDP}/json/list`, {}, 1500); } catch { return null; } }
function chromiumProcessRunning() {
  const r = spawnSync('pgrep', ['-f', 'tuntasin-chromium'], { stdio: 'ignore' });
  return r.status === 0;
}
function extIdFromTargets(list) {
  if (!Array.isArray(list)) return '';
  for (const t of list) {
    const m = EXT_URL_RX.exec(String((t && t.url) || ''));
    if (m) return m[1];
  }
  return '';
}
function extIdFromProfile() {
  try {
    for (const name of ['Secure Preferences', 'Preferences']) {
      const f = path.join(EXT_PROFILE_DEFAULT, name);
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const settings = (j && j.extensions && j.extensions.settings) || {};
      for (const [id, e] of Object.entries(settings)) {
        if (!/^[a-p]{32}$/.test(id)) continue;
        const p = String((e && e.path) || '').replace(/\\/g, '/');
        if (p === EXT_GUEST || p.endsWith('/ekstensi-tuntasin')) return id;
      }
    }
  } catch {}
  try {
    const f = path.join(ROOTFS, 'opt/tuntasin/ext-id');
    if (fs.existsSync(f)) {
      const id = fs.readFileSync(f, 'utf8').trim();
      if (/^[a-p]{32}$/.test(id)) return id;
    }
  } catch {}
  return '';
}
function resolveExtId(list) {
  const fromTargets = extIdFromTargets(list);
  if (fromTargets) return fromTargets;
  const envId = String(process.env.TUNTASIN_EXT_ID || '').trim();
  if (/^[a-p]{32}$/.test(envId)) return envId;
  return extIdFromProfile();
}
function swReady(list) { return Boolean(extIdFromTargets(list)); }

async function withBridge(fn) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('Node.js di Termux terlalu lama (butuh WebSocket bawaan). Jalankan: pkg install nodejs');
  }
  const list = await cdpList();
  if (!list) throw new BridgeError('not_running');
  const extId = resolveExtId(list);
  if (!extId) throw new BridgeError('wrong_ext');
  let target = list.find((t) => t.type === 'page' && String(t.url || '').startsWith(`chrome-extension://${extId}/cli.html`));
  if (!target) {
    try {
      target = await fetchJson(`${CDP}/json/new?${encodeURIComponent(`chrome-extension://${extId}/cli.html`)}`, { method: 'PUT' });
    } catch {
      throw new BridgeError('not_loaded', 'Gagal membuka halaman jembatan CLI di ekstensi Tuntasin.');
    }
  }
  if (!target || !target.webSocketDebuggerUrl) throw new BridgeError('not_loaded', 'Halaman jembatan CLI ekstensi Tuntasin tidak bisa dibuka.');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('Gagal konek ke CDP Chromium'));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(String(ev.data)); } catch { return; }
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id); pending.delete(m.id);
      if (m.error) reject(new Error(m.error.message || 'CDP error')); else resolve(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout: ' + method)); } }, 20000);
  });
  const callExt = async (msg) => {
    const expression = `(async () => { try { const r = await chrome.runtime.sendMessage(${JSON.stringify(msg)}); return { ok: true, res: r }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()`;
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r && r.exceptionDetails) throw new Error('Gagal memanggil ekstensi: ' + (r.exceptionDetails.text || ''));
    const v = r && r.result ? r.result.value : null;
    if (!v || !v.ok) throw new Error((v && v.error) || 'Tidak ada respons dari ekstensi Tuntasin.');
    return v.res;
  };
  await send('Runtime.enable');
  // Pastikan halaman cli.html benar-benar halaman ekstensi (bukan halaman error
  // "blocked by Chromium" / ERR_BLOCKED_BY_CLIENT karena ID ekstensi tidak cocok).
  let pageReady = false;
  for (let i = 0; i < 40; i++) {
    try {
      const probe = await send('Runtime.evaluate', {
        expression: "(() => { try { return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id); } catch (e) { return false; } })()",
        returnByValue: true,
      });
      if (probe && probe.result && probe.result.value === true) { pageReady = true; break; }
    } catch {}
    await sleep(250);
  }
  if (!pageReady) {
    try { ws.close(); } catch {}
    throw new BridgeError('not_loaded', 'Halaman ekstensi Tuntasin tidak termuat di Chromium (chrome.runtime tidak tersedia).');
  }
  try {
    return await fn(callExt);
  } finally {
    try { ws.close(); } catch {}
  }
}

async function ensureBridge({ quiet = false } = {}) {
  let list = await cdpList();
  if (list && swReady(list)) return;
  if (list) {
    // Chromium sudah jalan & CDP merespons; beri waktu ekstensi selesai dimuat sebelum menyerah.
    for (let i = 0; i < 40; i++) {
      await sleep(300);
      list = await cdpList();
      if (list && swReady(list)) return;
    }
    throw new BridgeError('not_loaded', `Chromium berjalan di port ${CDP_PORT} tetapi ekstensi Tuntasin tidak terdeteksi termuat.`);
  }
  if (chromiumProcessRunning()) {
    throw new BridgeError('headful', 'Chromium Tuntasin sedang berjalan TANPA koneksi CLI (mode layar/X11).\n  Hentikan dulu : bash stop.sh   (atau: ./tuntasin off)\n  Lalu jalankan : ./tuntasin start');
  }
  if (!fs.existsSync(path.join(ROOTFS, 'opt/tuntasin/ekstensi-tuntasin/manifest.json'))) {
    throw new Error('Tuntasin belum terinstall di Debian. Jalankan dulu: bash install.sh');
  }
  if (!quiet) console.log(dim('Menyalakan mesin Tuntasin (Chromium headless)…'));
  const r = spawnSync('bash', [path.join(DIR, 'start-bg.sh')], { cwd: DIR, encoding: 'utf8' });
  if (r.status !== 0) {
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    throw new Error('Gagal menjalankan start-bg.sh' + (out ? `:\n${out}` : ''));
  }
  for (let i = 0; i < 120; i++) {
    list = await cdpList();
    if (list && swReady(list)) return;
    await sleep(300);
  }
  throw new Error(`Chromium headless belum siap di port ${CDP_PORT}${list ? ' (CDP merespons, tetapi ekstensi Tuntasin tidak terdeteksi termuat)' : ''}. Cek log: ${PREFIX}/tmp/tuntasin-bg.log`);
}

function handleBridgeError(e) {
  if (e instanceof BridgeError) {
    if (e.code === 'not_running') {
      console.error(red('Mesin Tuntasin (headless) belum berjalan.') + ' Jalankan: ' + bold('./tuntasin start'));
      return 1;
    }
    if (e.code === 'wrong_ext') {
      console.error(red('Ekstensi Tuntasin tidak ditemukan di Chromium.') + ' Hentikan lalu jalankan ulang: bash stop.sh && ./tuntasin start');
      return 1;
    }
    if (e.code === 'not_loaded') {
      console.error(red('Ekstensi Tuntasin tidak termuat di Chromium.'));
      if (e.message) console.error(dim('  ' + e.message));
      console.error(dim(`  Cek log headless: ${PREFIX}/tmp/tuntasin-bg.log`));
      console.error(dim('  Coba: bash stop.sh && bash start.sh (mode layar) — pastikan ekstensi muncul di chrome://extensions — lalu ./tuntasin start'));
      return 1;
    }
    if (e.code === 'headful') { console.error(red(e.message)); return 1; }
  }
  console.error(red('Gagal: ') + (e && e.message ? e.message : e));
  return 1;
}

async function fetchStatus(callExt) {
  const [stRes, licRes] = await Promise.all([callExt({ type: 'GET_STATE' }), callExt({ type: 'GET_LICENSE' })]);
  if (!stRes || !stRes.state) throw new Error('State ekstensi tidak terbaca.');
  return { st: stRes.state, lic: licRes || {} };
}

function askLine(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(promptText, (ans) => { rl.close(); resolve(String(ans || '').trim()); });
  });
}

const HELP = `
${bold('TUNTASIN MOBILE CLI')} ${dim('v' + extVersion())} — bot Tuntasin di Termux

${bold('Pemakaian:')}  ./tuntasin <perintah> [opsi]

${bold('Perintah:')}
  ${cyan('license')} [KEY]     Input/aktivasi License Key (ATLIC1...) dari terminal
  ${cyan('start')}             Jalankan bot (otomatis menyalakan mesin headless bila perlu)
  ${cyan('stop')}              Hentikan bot (mesin headless tetap siaga di background)
  ${cyan('status')}            Tampilkan status bot, lisensi, saldo, pendapatan & log terakhir
  ${cyan('watch')} [detik]     Pantau status live (refresh tiap N detik, default 3, Ctrl+C keluar)
  ${cyan('logs')} [n]          Tampilkan n log terakhir (default 30)
  ${cyan('login')}             Mode layar (Termux:X11) + tab login otomatis semua platform umum
  ${cyan('off')}               Matikan semuanya (Chromium headless, monitor, wake-lock)
  ${cyan('update')}            Update repo tuntasin-mobile + salin ulang ekstensi ke Debian
  ${cyan('doctor')}            Cek kesehatan instalasi (node, rootfs, CDP, Chromium)
  ${cyan('version')}           Versi ekstensi & CLI
  ${cyan('help')}              Bantuan ini

${bold('Alur pertama kali:')}
  1. bash install.sh
  2. bash start.sh      ${dim('(mode layar + tab login otomatis semua platform, login lalu tutup)')}
  3. ./tuntasin license ${dim('(tempel License Key ATLIC1... lalu Enter)')}
  4. ./tuntasin start   ${dim('(headless) lalu ./tuntasin status atau ./tuntasin watch')}

${dim('Tips: perintah dapat dipanggil dari mana saja selama di folder repo ini.')}
${dim('Opsional: panel web lokal http://127.0.0.1:8787/control (bila Web Monitor aktif di popup).')}
`;

async function main() {
  const argv = process.argv.slice(2);
  const cmd = String(argv[0] || 'help').toLowerCase();
  const args = argv.slice(1);

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return 0; }
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    console.log(`Tuntasin Mobile CLI · ekstensi v${extVersion()}`);
    return 0;
  }

  if (cmd === 'off') {
    const r = spawnSync('bash', [path.join(DIR, 'stop.sh')], { cwd: DIR, stdio: 'inherit' });
    return r.status ?? 0;
  }
  if (cmd === 'update') {
    console.log(dim('Menjalankan update.sh (git pull + salin ulang ekstensi)…'));
    const r = spawnSync('bash', [path.join(DIR, 'update.sh')], { cwd: DIR, stdio: 'inherit' });
    if ((r.status ?? 1) === 0) console.log(dim('\nSetelah update: bash stop.sh  lalu  ./tuntasin start'));
    return r.status ?? 1;
  }
  if (cmd === 'login' || cmd === 'ui') {
    console.log(dim('Menghentikan mesin headless (bila jalan), lalu membuka mode layar + tab login otomatis:'));
    console.log(dim('PR.Social · FoxiGrow · TurboAbonnes · Instagram · TikTok · YouTube · X · Telegram · GitHub · Discord · MAX · Reddit'));
    spawnSync('bash', [path.join(DIR, 'stop.sh')], { cwd: DIR, stdio: 'ignore' });
    const r = spawnSync('bash', [path.join(DIR, 'start.sh')], { cwd: DIR, stdio: 'inherit' });
    console.log(dim('\nMode layar ditutup. Kalau semua akun sudah login, jalankan: ./tuntasin start'));
    return r.status ?? 0;
  }
  if (cmd === 'doctor') {
    const checks = [];
    const add = (ok, label, detail = '') => checks.push(`${ok ? green('✔') : red('✘')} ${label}${detail ? dim(' — ' + detail) : ''}`);
    add(Number(process.versions.node.split('.')[0]) >= 22 && typeof WebSocket !== 'undefined', 'Node.js + WebSocket', 'v' + process.versions.node);
    add(fs.existsSync(path.join(DIR, 'extension', 'manifest.json')), 'Folder extension/ ada', 'v' + extVersion());
    add(fs.existsSync(path.join(ROOTFS, 'opt/tuntasin/ekstensi-tuntasin/manifest.json')), 'Ekstensi tersalin di Debian', '/opt/tuntasin/ekstensi-tuntasin');
    add(fs.existsSync(path.join(ROOTFS, 'opt/tuntasin/launch-chromium-bg.sh')), 'Launcher headless ada di Debian');
    const list = await cdpList();
    const liveExtId = extIdFromTargets(list);
    const headlessReady = Boolean(list && swReady(list));
    add(Boolean(list), 'Chromium headless + CDP :' + CDP_PORT, list ? 'CDP merespons' : 'belum berjalan');
    add(Boolean(liveExtId), 'Ekstensi Tuntasin termuat di Chromium', liveExtId ? ('ID ' + liveExtId) : (list ? 'belum terdeteksi — cek log headless' : 'belum berjalan'));
    add(!chromiumProcessRunning() || headlessReady, 'Tidak ada mode layar yang mengunci profil', chromiumProcessRunning() && !headlessReady ? (list ? 'Chromium headless jalan tetapi ekstensi belum termuat' : 'mode layar aktif — jalankan bash stop.sh') : 'ok');
    console.log(checks.join('\n'));
    return checks.some((c) => c.includes('✘')) ? 1 : 0;
  }

  if (cmd === 'status') {
    try {
      const code = await withBridge(async (call) => {
        const { st, lic } = await fetchStatus(call);
        console.log(renderStatus(st, lic));
        return 0;
      });
      return code;
    } catch (e) { return handleBridgeError(e); }
  }

  if (cmd === 'watch' || cmd === 'mon') {
    const sec = Math.max(1, Number(args[0]) || 3);
    let running = true;
    process.on('SIGINT', () => { running = false; console.log(dim('\nKeluar dari mode watch.')); process.exit(0); });
    while (running) {
      try {
        await withBridge(async (call) => {
          const { st, lic } = await fetchStatus(call);
          if (!NO_COLOR) process.stdout.write('\x1b[2J\x1b[H');
          console.log(renderStatus(st, lic) + dim(`\n\nRefresh tiap ${sec} dtk · Ctrl+C untuk keluar`));
        });
      } catch (e) {
        if (e instanceof BridgeError) process.exit(handleBridgeError(e));
        console.log(red('Gagal: ') + (e.message || e));
      }
      await sleep(sec * 1000);
    }
    return 0;
  }

  if (cmd === 'logs' || cmd === 'log') {
    const n = Math.max(1, Math.min(200, Number(args[0]) || 30));
    try {
      return await withBridge(async (call) => {
        const stRes = await call({ type: 'GET_STATE' });
        const logs = Array.isArray(stRes.state && stRes.state.logs) ? stRes.state.logs : [];
        console.log(dim(`${logs.length} log tersimpan · menampilkan ${Math.min(n, logs.length)} terbaru (terlama → terbaru)`));
        for (const l of logs.slice(0, n).reverse()) console.log(fmtLogLine(l));
        return 0;
      });
    } catch (e) { return handleBridgeError(e); }
  }

  if (cmd === 'stop') {
    try {
      return await withBridge(async (call) => {
        const res = await call({ type: 'STOP_BOT' });
        console.log(green('■ Bot dihentikan.') + dim(' (Mesin headless tetap siaga; matikan total: ./tuntasin off)'));
        return res && res.ok ? 0 : 1;
      });
    } catch (e) { return handleBridgeError(e); }
  }

  if (cmd === 'start') {
    try {
      await ensureBridge();
      return await withBridge(async (call) => {
        const res = await call({ type: 'START_BOT' });
        if (!res || !res.ok) {
          console.error(red('✖ Bot gagal dimulai: ') + (res && res.error ? res.error : 'tidak diketahui'));
          if (res && res.code === 'license_invalid') console.error(dim('  Input/aktivasi lisensi dulu: ./tuntasin license'));
          return 1;
        }
        console.log(green('▶ Bot dijalankan.'));
        await sleep(900);
        const { st, lic } = await fetchStatus(call);
        console.log('');
        console.log(renderStatus(st, lic, { compact: true }));
        console.log(dim('\nPantau terus di terminal: ./tuntasin watch   ·   hentikan: ./tuntasin stop'));
        return 0;
      });
    } catch (e) { return handleBridgeError(e); }
  }

  if (cmd === 'license' || cmd === 'lisensi') {
    try {
      let key = args.join(' ').trim();
      if (!key) key = await askLine('Tempel License Key (ATLIC1...): ');
      key = key.replace(/\s+/g, '');
      if (!key) { console.error(red('License Key kosong.')); return 1; }
      await ensureBridge();
      return await withBridge(async (call) => {
        const res = await call({ type: 'ACTIVATE_LICENSE', token: key });
        if (res && res.ok) {
          console.log('');
          console.log(green('✔ Lisensi berhasil diaktifkan!'));
          console.log(`${bold('Lisensi')} : ${fmtLicense(res.license || res)}`);
          console.log(dim('Langkah berikutnya: ./tuntasin start lalu ./tuntasin status'));
          return 0;
        }
        console.error(red('✖ Lisensi gagal diaktifkan.'));
        const l = res && res.license ? res.license : {};
        console.error('  Alasan : ' + (res && res.error ? res.error : (l.reason || l.code || 'License Key tidak valid')));
        return 1;
      });
    } catch (e) { return handleBridgeError(e); }
  }

  console.error(red(`Perintah tidak dikenal: ${argv[0]}`));
  console.log(dim('Lihat daftar perintah: ./tuntasin help'));
  return 1;
}

main().then((code) => { process.exit(code || 0); }).catch((e) => { console.error(red('Gagal: ') + (e && e.message ? e.message : e)); process.exit(1); });
