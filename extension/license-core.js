/**
 * Tuntasin — Verifikasi Lisensi Offline (Ed25519) & Penjaga Jam
 * =============================================================
 * Format token sama dengan RX-78 Alpha Trade / Alpha-Trade:
 *     ATLIC1.<base64url(canonical_json)>.<base64url(ed25519_sig_64b)>
 * Pesan yang ditandatangani: ASCII "ATLIC1:<payload_b64>".
 *
 * Public key Ed25519 di bawah ini TIDAK bisa dipakai untuk membuat lisensi.
 * Private key tetap berada di tools keygen milik pemilik aplikasi.
 *
 * Verifikasi Ed25519 diimplementasikan murni dengan BigInt + WebCrypto
 * SHA-512, sehingga berjalan di semua Chrome 116+ tanpa library luar.
 * Token yang ditandatangani keygen yang sama otomatis berlaku di Tuntasin
 * selama tanda tangan valid dan belum kedaluwarsa (field `logins` milik
 * RX-78/Alpha-Trade tidak diikat ke akun MT5 di sini).
 */
(function initTuntasinLicense(root) {
  'use strict';

  var PREFIX = 'ATLIC1';
  var PUBLIC_KEY_B64 = 'UfWpmBXtJ8BFUsttVK5neFofU2fDnYipZr2jwVOMRkI';
  var TOKEN_KEY = 'licenseToken';
  var CLOCK_KEY = 'licenseClock';
  var CLOCK_BACKUP_KEY = 'licenseClockBackup';
  var TIME_CHECK_URLS = [
    'https://www.google.com/generate_204',
    'https://www.cloudflare.com',
    'https://api.github.com',
  ];
  var NET_CACHE_TTL_MS = 5 * 60 * 1000;
  var NET_TIMEOUT_MS = 1800;

  var netCache = { at: 0, ts: 0 };
  var hmacKeyPromise = null;

  // ── Base64URL ────────────────────────────────────────────────────────────
  function b64uDecode(str) {
    var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    var pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    var bin = atob(s + pad);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function b64uEncode(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function utf8(str) { return new TextEncoder().encode(String(str)); }
  function hex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  // ── Ed25519 verifikasi (RFC 8032) ────────────────────────────────────────
  var P = (1n << 255n) - 19n;
  var L = (1n << 252n) + 27742317777372353535851937790883648493n;
  var D = mod(-121665n * modInv(121666n), P);
  var SQRT_M1 = modPow(2n, (P - 1n) / 4n, P);

  function mod(a, m) {
    var mm = m || P;
    var r = a % mm;
    return r >= 0n ? r : r + mm;
  }
  function modPow(b, e, m) {
    var mm = m || P;
    var r = 1n;
    var base = mod(b, mm);
    var exp = e;
    while (exp > 0n) {
      if (exp & 1n) r = (r * base) % mm;
      base = (base * base) % mm;
      exp >>= 1n;
    }
    return r;
  }
  function modInv(a) { return modPow(mod(a), P - 2n); }

  // Extended twisted Edwards coordinates [X, Y, Z, T], a = -1.
  function pointAdd(p, q) {
    var X1 = p[0], Y1 = p[1], Z1 = p[2], T1 = p[3];
    var X2 = q[0], Y2 = q[1], Z2 = q[2], T2 = q[3];
    var A = mod((Y1 - X1) * (Y2 - X2));
    var B = mod((Y1 + X1) * (Y2 + X2));
    var C = mod(T1 * 2n * D * T2);
    var Dd = mod(Z1 * 2n * Z2);
    var E = mod(B - A);
    var F = mod(Dd - C);
    var G = mod(Dd + C);
    var H = mod(B + A);
    return [mod(E * F), mod(G * H), mod(F * G), mod(E * H)];
  }
  function scalarMul(point, scalar) {
    var r = [0n, 1n, 1n, 0n];
    var b = point;
    var e = scalar;
    while (e > 0n) {
      if (e & 1n) r = pointAdd(r, b);
      b = pointAdd(b, b);
      e >>= 1n;
    }
    return r;
  }
  function leToBigInt(bytes) {
    var r = 0n;
    for (var i = bytes.length - 1; i >= 0; i--) r = (r << 8n) | BigInt(bytes[i]);
    return r;
  }
  function decodePoint(bytes) {
    if (!bytes || bytes.length !== 32) return null;
    var y = 0n;
    for (var i = 31; i >= 0; i--) y = (y << 8n) | BigInt(bytes[i]);
    var sign = (y >> 255n) & 1n;
    y &= (1n << 255n) - 1n;
    if (y >= P) return null;
    var y2 = mod(y * y);
    var u = mod(y2 - 1n);
    var v = mod(D * y2 + 1n);
    var x2 = mod(u * modInv(v));
    var x = modPow(x2, (P + 3n) / 8n);
    if (mod(x * x) !== x2) x = mod(x * SQRT_M1);
    if (mod(x * x) !== x2) return null;
    if (x === 0n && sign === 1n) return null;
    if ((x & 1n) !== sign) x = mod(-x);
    return [x, y, 1n, mod(x * y)];
  }
  function pointEqual(p, q) {
    var x1z2 = mod(p[0] * q[2]);
    var x2z1 = mod(q[0] * p[2]);
    if (x1z2 !== x2z1) return false;
    var y1z2 = mod(p[1] * q[2]);
    var y2z1 = mod(q[1] * p[2]);
    return y1z2 === y2z1;
  }
  var BASE_POINT = decodePoint(Uint8Array.from([
    0x58, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66,
    0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66,
    0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66,
    0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66, 0x66,
  ]));

  async function sha512(bytes) {
    var buf = await crypto.subtle.digest('SHA-512', bytes);
    return new Uint8Array(buf);
  }
  async function ed25519Verify(pubBytes, msgBytes, sigBytes) {
    try {
      if (!pubBytes || pubBytes.length !== 32 || !sigBytes || sigBytes.length !== 64) return false;
      var A = decodePoint(pubBytes);
      if (!A) return false;
      var Rbytes = sigBytes.slice(0, 32);
      var R = decodePoint(Rbytes);
      if (!R) return false;
      var S = leToBigInt(sigBytes.slice(32));
      if (S >= L) return false;
      var msg = new Uint8Array(64 + msgBytes.length);
      msg.set(Rbytes, 0);
      msg.set(pubBytes, 32);
      msg.set(msgBytes, 64);
      var kHash = await sha512(msg);
      var k = leToBigInt(kHash) % L;
      var SB = scalarMul(BASE_POINT, S);
      var kA = scalarMul(A, k);
      var RkA = pointAdd(R, kA);
      return pointEqual(SB, RkA);
    } catch (e) {
      return false;
    }
  }

  // ── Waktu tepercaya & High-Water Mark ────────────────────────────────────
  function chromeLocal() {
    try {
      if (root.chrome && root.chrome.storage && root.chrome.storage.local) return root.chrome.storage.local;
    } catch (e) {}
    return null;
  }

  async function hmacKey() {
    if (!hmacKeyPromise) {
      hmacKeyPromise = (async function () {
        var raw = await sha512(utf8('TUNTASIN_CLOCK_V1:' + PUBLIC_KEY_B64));
        return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      })();
    }
    return hmacKeyPromise;
  }
  async function signClock(maxTs) {
    var key = await hmacKey();
    var sigBuf = await crypto.subtle.sign('HMAC', key, utf8(String(maxTs)));
    return { max_ts: Number(maxTs), sig: hex(new Uint8Array(sigBuf)) };
  }
  async function readClockObj(obj) {
    if (obj == null) return { ts: 0, bad: false };
    if (typeof obj !== 'object' || typeof obj.max_ts !== 'number' || typeof obj.sig !== 'string') {
      return { ts: 0, bad: true };
    }
    try {
      var key = await hmacKey();
      var expectBuf = await crypto.subtle.sign('HMAC', key, utf8(String(obj.max_ts)));
      var expect = hex(new Uint8Array(expectBuf));
      var got = obj.sig.trim().toLowerCase();
      var ok = expect.length === got.length;
      var diff = 0;
      for (var i = 0; i < expect.length; i++) diff |= expect.charCodeAt(i) ^ got.charCodeAt(i);
      if (!ok || diff !== 0) return { ts: 0, bad: true };
      var ts = Math.floor(Number(obj.max_ts));
      if (!Number.isFinite(ts) || ts <= 0) return { ts: 0, bad: true };
      return { ts: ts, bad: false };
    } catch (e) {
      return { ts: 0, bad: true };
    }
  }
  async function readHwm(useStorage) {
    var hwm = 0;
    var corrupt = false;
    if (!useStorage) return { hwm: 0, corrupt: false };
    var store = chromeLocal();
    if (!store) return { hwm: 0, corrupt: false };
    try {
      var got = await store.get([CLOCK_KEY, CLOCK_BACKUP_KEY]);
      var keys = [CLOCK_KEY, CLOCK_BACKUP_KEY];
      for (var i = 0; i < keys.length; i++) {
        var parsed = await readClockObj(got ? got[keys[i]] : null);
        if (parsed.bad) corrupt = true;
        else if (parsed.ts > hwm) hwm = parsed.ts;
      }
    } catch (e) {
      // storage read error: anggap tidak ada catatan
    }
    return { hwm: hwm, corrupt: corrupt };
  }
  async function saveHwm(maxTs) {
    var store = chromeLocal();
    if (!store) return;
    try {
      var payload = await signClock(maxTs);
      var data = {};
      data[CLOCK_KEY] = payload;
      data[CLOCK_BACKUP_KEY] = payload;
      await store.set(data);
    } catch (e) {}
  }

  async function fetchNetworkUtc(opts) {
    opts = opts || {};
    if (typeof opts.networkTime === 'function') {
      try { return Math.floor(Number(await opts.networkTime())); } catch (e) { return null; }
    }
    var nowMs = Date.now();
    if (netCache.ts > 0 && nowMs - netCache.at >= 0 && nowMs - netCache.at < NET_CACHE_TTL_MS) {
      return Math.floor(netCache.ts + (nowMs - netCache.at) / 1000);
    }
    if (typeof fetch !== 'function') return null;
    var attempts = TIME_CHECK_URLS.map(function (url) {
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, NET_TIMEOUT_MS) : null;
      var init = { method: 'HEAD', cache: 'no-store', credentials: 'omit' };
      if (ctl) init.signal = ctl.signal;
      return fetch(url, init).then(function (res) {
        if (timer) clearTimeout(timer);
        var hdr = res.headers && res.headers.get('date');
        if (!hdr) throw new Error('no_date');
        var ts = Math.floor(Date.parse(hdr) / 1000);
        if (!Number.isFinite(ts) || ts <= 0) throw new Error('bad_date');
        return ts;
      }, function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
    });
    try {
      var best = await Promise.any(attempts);
      netCache = { at: Date.now(), ts: best };
      return Math.floor(best + (Date.now() - netCache.at) / 1000);
    } catch (e) {
      return null;
    }
  }

  async function resolveTrustedTime(opts) {
    opts = opts || {};
    var useStorage = opts.useStorage !== false;
    var allowNetwork = opts.allowNetwork !== false;
    var localNow = typeof opts.localTime === 'function'
      ? Math.floor(Number(await opts.localTime()))
      : Math.floor(Date.now() / 1000);
    if (!Number.isFinite(localNow)) localNow = Math.floor(Date.now() / 1000);
    var netNow = allowNetwork ? await fetchNetworkUtc(opts) : null;
    if (!Number.isFinite(netNow) || netNow <= 0) netNow = null;
    var hw = await readHwm(useStorage);
    var base = Math.max(localNow, netNow || 0, hw.hwm);

    if (hw.corrupt) {
      return { ts: base, source: 'tampered', tampered: true, reason: 'Penanda waktu lisensi lokal terdeteksi dimodifikasi.' };
    }
    if (netNow !== null && localNow < netNow - 600) {
      return { ts: Math.max(netNow, hw.hwm), source: 'internet', tampered: true, reason: 'Jam PC terdeteksi dimundurkan dibanding waktu internet.' };
    }
    if (hw.hwm > 0 && localNow < hw.hwm - 3600) {
      return { ts: Math.max(hw.hwm, netNow || 0), source: 'hwm', tampered: true, reason: 'Jam PC terdeteksi dimundurkan dari catatan waktu sebelumnya.' };
    }
    var eff = base;
    var src = netNow !== null ? 'internet' : 'local';
    if (useStorage && eff > hw.hwm) await saveHwm(eff);
    return { ts: eff, source: src, tampered: false, reason: '' };
  }

  // ── Util ─────────────────────────────────────────────────────────────────
  function fmtUtc(ts) {
    if (ts === null || ts === undefined) return null;
    try {
      var d = new Date(Number(ts) * 1000);
      if (!Number.isFinite(d.getTime())) return null;
      return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    } catch (e) { return null; }
  }
  function maskToken(token, head, tail) {
    var tok = String(token || '').trim();
    var h = head || 16;
    var t = tail || 4;
    if (!tok) return '—';
    if (tok.length <= h + t + 3) return tok.slice(0, Math.max(4, h)) + '…';
    return tok.slice(0, h) + '…' + tok.slice(-t);
  }

  // ── Verifikasi token ─────────────────────────────────────────────────────
  async function verifyToken(token, opts) {
    opts = opts || {};
    var tok = String(token || '').trim();
    if (!tok) {
      return {
        valid: false, code: 'missing',
        reason: 'Lisensi belum dimasukkan. Masukkan License Key untuk membuka Tuntasin.',
        clock_source: 'local', clock_tampered: false,
      };
    }
    var parts = tok.split('.');
    if (parts.length !== 3 || parts[0] !== PREFIX || !parts[1] || !parts[2]) {
      return { valid: false, code: 'invalid_format', reason: 'Format lisensi tidak valid (harus diawali ATLIC1).', clock_source: 'local', clock_tampered: false };
    }
    var payloadB64 = parts[1];
    var sigB64 = parts[2];
    var sigBytes, payloadBytes, pubBytes;
    try {
      sigBytes = b64uDecode(sigB64);
      payloadBytes = b64uDecode(payloadB64);
      pubBytes = b64uDecode(PUBLIC_KEY_B64);
    } catch (e) {
      return { valid: false, code: 'invalid_format', reason: 'Format lisensi rusak / tidak dapat dibaca.', clock_source: 'local', clock_tampered: false };
    }
    var signedMsg = utf8(PREFIX + ':' + payloadB64);
    var sigOk = await ed25519Verify(pubBytes, signedMsg, sigBytes);
    if (!sigOk) {
      return { valid: false, code: 'invalid_signature', reason: 'License Key tidak asli atau rusak (verifikasi Ed25519 gagal).', clock_source: 'local', clock_tampered: false };
    }
    var payload = null;
    try { payload = JSON.parse(new TextDecoder().decode(payloadBytes)); } catch (e) { payload = null; }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Number(payload.v) !== 1) {
      return { valid: false, code: 'invalid_payload', reason: 'Versi payload lisensi tidak didukung.', clock_source: 'local', clock_tampered: false };
    }

    var licId = String(payload.id || '');
    var buyer = String(payload.buyer || '');
    var plan = String(payload.plan || '');
    var logins = Array.isArray(payload.logins) ? payload.logins.map(String) : [];
    var iat = Number.isFinite(Number(payload.iat)) && payload.iat !== null ? Number(payload.iat) : null;
    var exp = payload.exp === null || payload.exp === undefined ? null : Number(payload.exp);
    if (exp !== null && !Number.isFinite(exp)) exp = 0;
    var isLifetime = exp === null;

    var clock = await resolveTrustedTime(opts);
    var baseInfo = {
      id: licId, buyer: buyer, plan: plan, logins: logins,
      is_lifetime: isLifetime,
      issued_at: iat, issued_at_str: fmtUtc(iat),
      expires_at: exp, expires_at_str: isLifetime ? 'LIFETIME' : fmtUtc(exp),
      clock_source: clock.source, clock_tampered: !!clock.tampered,
      checked_at: Date.now(),
    };

    if (clock.tampered) {
      return Object.assign({ valid: false, code: 'clock_tampered', reason: 'Akses dikunci: ' + clock.reason + ' Perbaiki jam PC ke waktu otomatis.', days_left: null, hours_left: null }, baseInfo);
    }
    if (iat !== null && iat > clock.ts + 86400) {
      return Object.assign({ valid: false, code: 'clock_tampered', reason: 'Akses dikunci: jam sistem tertinggal jauh sebelum tanggal terbit lisensi.', clock_tampered: true, days_left: null, hours_left: null }, baseInfo);
    }
    var daysLeft = null;
    var hoursLeft = null;
    if (!isLifetime) {
      var rem = exp - clock.ts;
      if (rem <= 0) {
        return Object.assign({
          valid: false, code: 'expired',
          reason: 'Lisensi sudah EXPIRED sejak ' + fmtUtc(exp) + '. Perpanjang lisensi untuk membuka Tuntasin.',
          days_left: 0, hours_left: 0,
        }, baseInfo);
      }
      daysLeft = Math.floor(rem / 86400);
      hoursLeft = Math.floor((rem % 86400) / 3600);
    }
    return Object.assign({
      valid: true, code: 'ok',
      reason: isLifetime ? 'Lisensi valid (LIFETIME)' : 'Lisensi aktif (' + daysLeft + ' hari ' + hoursLeft + ' jam tersisa)',
      days_left: daysLeft, hours_left: hoursLeft,
    }, baseInfo);
  }

  // ── Penyimpanan token & status ───────────────────────────────────────────
  async function readStoredToken() {
    var store = chromeLocal();
    if (!store) return '';
    try {
      var got = await store.get([TOKEN_KEY]);
      return String((got && got[TOKEN_KEY]) || '').trim();
    } catch (e) { return ''; }
  }
  async function loadStored(opts) {
    var tok = await readStoredToken();
    var res = await verifyToken(tok, opts);
    res.has_token = !!tok;
    res.masked = tok ? maskToken(tok) : '';
    return res;
  }
  async function activate(token, opts) {
    var tok = String(token || '').trim();
    var res = await verifyToken(tok, opts);
    if (!res.valid) return res;
    var store = chromeLocal();
    if (store) {
      try {
        var data = {};
        data[TOKEN_KEY] = tok;
        await store.set(data);
      } catch (e) {}
    }
    res.has_token = true;
    res.masked = maskToken(tok);
    return res;
  }
  async function clearStored() {
    var store = chromeLocal();
    if (!store) return;
    try { await store.remove([TOKEN_KEY]); } catch (e) {}
  }
  function clearNetCache() { netCache = { at: 0, ts: 0 }; }

  root.TuntasinLicense = {
    PREFIX: PREFIX,
    PUBLIC_KEY_B64: PUBLIC_KEY_B64,
    TOKEN_KEY: TOKEN_KEY,
    CLOCK_KEY: CLOCK_KEY,
    CLOCK_BACKUP_KEY: CLOCK_BACKUP_KEY,
    verifyToken: verifyToken,
    loadStored: loadStored,
    activate: activate,
    clearStored: clearStored,
    readStoredToken: readStoredToken,
    maskToken: maskToken,
    formatUtc: fmtUtc,
    clearNetCache: clearNetCache,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
