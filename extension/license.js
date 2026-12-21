/**
 * Tuntasin — Halaman Aktivasi Lisensi (license.js)
 * Berkomunikasi dengan service worker: GET_LICENSE / ACTIVATE_LICENSE.
 */
(function initLicensePage() {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var licForm = $('licForm');
  var licenseKey = $('licenseKey');
  var btnActivate = $('btnActivate');
  var btnActivateLabel = $('btnActivateLabel');
  var licMsg = $('licMsg');
  var licReason = $('licReason');
  var licActive = $('licActive');
  var licActions = $('licActions');
  var licActivePlan = $('licActivePlan');
  var licBuyer = $('licBuyer');
  var licPlan = $('licPlan');
  var licExpiry = $('licExpiry');
  var licMasked = $('licMasked');
  var welcomeNote = $('welcomeNote');
  var licEyebrow = $('licEyebrow');
  var licTitle = $('licTitle');
  var licSub = $('licSub');
  var linkOpenApp = $('linkOpenApp');
  var btnReloadPopup = $('btnReloadPopup');
  var licVersion = $('licVersion');

  var params = new URLSearchParams(location.search);
  var fromPopup = params.get('from') === 'popup';
  var welcome = params.get('welcome') === '1';
  var nextParam = params.get('next') || '';
  var nextUrl = (nextParam === 'dashboard.html' || nextParam === 'popup.html') ? nextParam : '';
  var redirectTimer = null;
  var lastLicense = null;

  if (fromPopup) document.documentElement.classList.add('is-popup');
  if (welcome) welcomeNote.classList.remove('hidden');
  if (licVersion) {
    try {
      var ver = chrome.runtime.getManifest().version;
      licVersion.textContent = 'Tuntasin v' + ver;
    } catch (e) {}
  }

  function send(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message || 'no_reply' });
            return;
          }
          resolve(res || { ok: false, error: 'no_reply' });
        });
      } catch (e) {
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  function showMsg(text, ok) {
    if (!licMsg) return;
    if (!text) {
      licMsg.classList.add('hidden');
      licMsg.textContent = '';
      return;
    }
    licMsg.textContent = text;
    licMsg.classList.remove('hidden');
    licMsg.classList.toggle('is-ok', !!ok);
  }

  function showReason(text, info) {
    if (!licReason) return;
    if (!text) {
      licReason.classList.add('hidden');
      licReason.textContent = '';
      return;
    }
    licReason.textContent = text;
    licReason.classList.remove('hidden');
    licReason.classList.toggle('is-info', !!info);
  }

  function formatRemaining(lic) {
    if (!lic) return '';
    if (lic.is_lifetime) return 'LIFETIME (selamanya)';
    var exp = Number(lic.expires_at) || 0;
    if (!exp) {
      return lic.days_left != null ? 'sisa ' + lic.days_left + ' hari ' + (lic.hours_left || 0) + ' jam' : '';
    }
    var rem = Math.floor(exp - Date.now() / 1000);
    if (rem <= 0) return 'kedaluwarsa';
    var d = Math.floor(rem / 86400);
    var h = Math.floor((rem % 86400) / 3600);
    var m = Math.floor((rem % 3600) / 60);
    if (d > 0) return 'sisa ' + d + ' hari ' + h + ' jam';
    if (h > 0) return 'sisa ' + h + ' jam ' + m + ' menit';
    return 'sisa ' + Math.max(1, m) + ' menit';
  }
  function formatExpiryLocal(expSec) {
    var exp = Number(expSec) || 0;
    if (!exp) return '';
    try {
      return new Date(exp * 1000).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function renderValid(lic) {
    lastLicense = lic || null;
    var valid = !!(lic && lic.valid);
    licActive.classList.toggle('hidden', !valid);
    licForm.classList.toggle('hidden', valid);
    if (valid) {
      if (licEyebrow) licEyebrow.textContent = 'Status Lisensi';
      if (licTitle) licTitle.textContent = 'Lisensi Aktif';
      if (licSub) licSub.classList.add('hidden');
      showReason('');
      showMsg('');
      var expiry = lic.is_lifetime
        ? 'LIFETIME (selamanya)'
        : (formatExpiryLocal(lic.expires_at) || lic.expires_at_str || '—') + ' · ' + formatRemaining(lic);
      licBuyer.textContent = lic.buyer || '—';
      licPlan.textContent = lic.plan || '—';
      licExpiry.textContent = expiry;
      licMasked.textContent = lic.masked || '—';
      licActivePlan.textContent = lic.is_lifetime
        ? 'Lifetime · semua fitur Tuntasin terbuka'
        : 'Aktif · ' + (lic.plan || 'Lisensi') + ' · ' + formatRemaining(lic);
      licActions.classList.remove('hidden');
      if (btnReloadPopup) btnReloadPopup.classList.toggle('hidden', !fromPopup);
      if (linkOpenApp) linkOpenApp.classList.toggle('hidden', fromPopup);
      if (nextUrl && !fromPopup && !redirectTimer) {
        redirectTimer = setTimeout(function () { location.replace(nextUrl); }, 1100);
      } else if (fromPopup && !redirectTimer) {
        redirectTimer = setTimeout(function () { location.replace('popup.html'); }, 900);
      }
    } else {
      if (licEyebrow) licEyebrow.textContent = 'Aktivasi Lisensi';
      if (licTitle) licTitle.textContent = 'Masukkan License Key';
      if (licSub) licSub.classList.remove('hidden');
      licActions.classList.add('hidden');
      licForm.classList.remove('hidden');
      if (lic && lic.reason) showReason(lic.reason);
    }
  }

  function setBusy(busy) {
    if (!btnActivate) return;
    btnActivate.disabled = !!busy;
    btnActivateLabel.textContent = busy ? 'Memeriksa lisensi...' : 'Aktifkan Lisensi';
  }

  async function loadState() {
    setBusy(true);
    showMsg('');
    var res = await send({ type: 'GET_LICENSE' });
    setBusy(false);
    if (res && res.ok && res.license) {
      renderValid(res.license);
      if (!res.license.valid) {
        // Kalau belum ada key tersimpan, jangan tampilkan alasan "belum dimasukkan" sebagai error merah.
        if (res.license.code === 'missing' || !res.license.has_token) showReason('');
        if (licenseKey && !licenseKey.value) {
          try { licenseKey.focus(); } catch (e) {}
        }
      }
    } else {
      showReason('Gagal memeriksa status lisensi' + (res && res.error ? ': ' + res.error : '') + '. Coba muat ulang halaman ini.');
      licForm.classList.remove('hidden');
    }
  }

  if (licForm) {
    licForm.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (btnActivate && btnActivate.disabled) return;
      var raw = String((licenseKey && licenseKey.value) || '').replace(/\s+/g, '');
      if (!raw) {
        showMsg('License Key wajib diisi.');
        if (licenseKey) { try { licenseKey.focus(); } catch (e) {} }
        return;
      }
      setBusy(true);
      showMsg('');
      var res = await send({ type: 'ACTIVATE_LICENSE', token: raw });
      setBusy(false);
      if (res && res.ok && res.license && res.license.valid) {
        showMsg('Lisensi aktif. Membuka Tuntasin...', true);
        renderValid(res.license);
      } else {
        var errText = (res && (res.error || (res.license && res.license.reason))) || 'Lisensi tidak valid.';
        showMsg(errText);
        showReason(errText);
        if (licenseKey) { try { licenseKey.focus(); licenseKey.select(); } catch (e) {} }
      }
    });
  }

  if (licenseKey) {
    licenseKey.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
        ev.preventDefault();
        if (licForm) licForm.requestSubmit ? licForm.requestSubmit() : licForm.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    });
  }

  if (btnReloadPopup) {
    btnReloadPopup.addEventListener('click', function () { location.replace('popup.html'); });
  }

  setInterval(function () {
    if (lastLicense && lastLicense.valid && !lastLicense.is_lifetime) renderValid(lastLicense);
  }, 30000);

  loadState();
})();
