/**
 * PR.Social Multi-Network Bot — Content Script Aksi Target (cs-actions.js)
 *
 * Di-inject oleh service worker ke tab target setelah halaman dimuat.
 * Mendengarkan pesan { type: 'PRS_ACTION', params } lalu menjalankan aksi DOM
 * sesuai platform & jenis task, dan membalas dengan { status, detail }.
 *
 * status: ok | already | needs_login | rate_limited | needs_manual | not_found | failed | unconfirmed
 */
(() => {
  'use strict';

  if (window.__prsActionsLoaded) return;
  window.__prsActionsLoaded = true;

  // ── Helpers Umum ──────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  const attr = (el, name) => (el && el.getAttribute ? (el.getAttribute(name) || '') : '');
  const plainText = (el) => norm(el && (el.innerText || el.textContent || el.value || ''));
  const ariaText = (el) => norm(attr(el, 'aria-label') || attr(el, 'title'));
  const allText = (el) => norm(`${el && (el.innerText || el.textContent || el.value || '')} ${attr(el, 'aria-label') || ''} ${attr(el, 'title') || ''}`);

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    if (!st) return false;
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    if (parseFloat(st.opacity || '1') <= 0.03) return false;
    return true;
  }

  const qsa = (sel, root = document) => {
    try { return Array.from(root.querySelectorAll(sel)); } catch { return []; }
  };
  const visibleAll = (sel, root = document) => qsa(sel, root).filter(isVisible);

  function scrollIntoViewSafe(el, block = 'center') {
    try { el.scrollIntoView({ behavior: 'instant', block, inline: 'center' }); }
    catch { try { el.scrollIntoView(); } catch {} }
  }

  function clickEl(el, doScroll = true) {
    if (!el) return false;
    try { if (doScroll) scrollIntoViewSafe(el, 'center'); } catch {}
    const r = el.getBoundingClientRect();
    const x = r.left + Math.max(1, r.width / 2);
    const y = r.top + Math.max(1, r.height / 2);
    const base = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
    const fire = (Type, type) => { try { el.dispatchEvent(new Type(type, base)); } catch {} };
    if (typeof PointerEvent === 'function') {
      fire(PointerEvent, 'pointerover'); fire(PointerEvent, 'pointerenter');
      fire(PointerEvent, 'pointerdown'); fire(PointerEvent, 'pointerup');
    }
    fire(MouseEvent, 'mouseover'); fire(MouseEvent, 'mouseenter');
    fire(MouseEvent, 'mousedown'); fire(MouseEvent, 'mouseup');
    try { el.click(); } catch { fire(MouseEvent, 'click'); }
    return true;
  }

  function isDisabled(el) {
    return !el || el.disabled === true || attr(el, 'aria-disabled') === 'true' || (el.hasAttribute && el.hasAttribute('disabled'));
  }

  async function waitFor(fn, timeout = 8000, interval = 250) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try { const v = await fn(); if (v) return v; } catch {}
      await sleep(interval);
    }
    return null;
  }

  function dialogText() {
    return visibleAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
      .map(d => (d.innerText || d.textContent || '')).join(' ');
  }

  function hasRateLimitDialog() {
    const txt = dialogText();
    return /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu|too many requests|rate limit/i.test(txt);
  }

  function hasLoginText() {
    const txt = norm((document.body.innerText || '').slice(0, 2500));
    return /\b(log in|sign in|masuk)\b.{0,40}\b(continue|to continue|untuk melanjutkan|see|view|comment|like|follow)\b|sign in to x|log in to instagram|masuk ke akun/i.test(txt);
  }

  function findButton(scope, regex, opts = {}) {
    const sel = opts.selector || 'button, [role="button"], a';
    const items = visibleAll(sel, scope || document)
      .filter(el => !isDisabled(el))
      .filter(el => {
        const txt = combined(el);
        if (!regex.test(txt)) return false;
        const r = el.getBoundingClientRect();
        if (opts.maxHeight && r.height > opts.maxHeight) return false;
        if (opts.maxTextLen && txt.length > opts.maxTextLen && !opts.allowAriaOnly) return false;
        if (opts.excludeRegex && opts.excludeRegex.test(txt)) return false;
        return true;
      })
      .sort((a, b) => {
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        return (ra.top - rb.top) || (ra.left - rb.left);
      });
    return items[0] || null;
  }

  function combined(el) {
    return norm(`${plainText(el)} ${ariaText(el)}`);
  }

  async function fillText(el, text) {
    if (!el) return false;
    try {
      const want = norm(text);
      const snippet = want.slice(0, 24);
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const checkVal = (node) => !!(node && node.isConnected && norm(node.value).includes(snippet));
        const setNative = (node, value) => {
          const proto = tag === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(node, value); else node.value = value;
        };
        el.focus();
        try { el.click(); } catch {}
        await sleep(120);
        try {
          setNative(el, text);
          el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch {}
        await sleep(240);
        if (checkVal(el)) return true;
        // Fallback: native editing command (lebih dikenali React/controlled input)
        try {
          el.focus();
          try { el.select(); } catch {}
          document.execCommand('insertText', false, text);
        } catch {}
        await sleep(260);
        if (checkVal(el)) return true;
        // Fallback terakhir: setter + Event input biasa
        try {
          setNative(el, text);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch {}
        await sleep(220);
        return checkVal(el);
      }
      // contenteditable (termasuk Draft.js / Lexical / React)
      const currentEditor = () => {
        if (el.isConnected && el.getAttribute && el.getAttribute('contenteditable') === 'true') return el;
        if (el.isConnected && el.querySelector) {
          const inner = el.querySelector('[contenteditable="true"]');
          if (inner && isVisible(inner)) return inner;
        }
        const active = document.activeElement;
        if (active && active.isConnected && active.getAttribute && active.getAttribute('contenteditable') === 'true' && isVisible(active)) return active;
        return null;
      };
      const check = () => {
        const t = currentEditor();
        return !!(t && norm(t.innerText || t.textContent || '').includes(snippet));
      };
      const placeCaret = (selectAll = false) => {
        const t = currentEditor();
        if (!t) return;
        try { t.focus(); } catch {}
        try {
          const block = t.querySelector('[data-block="true"] [data-offset-key], [data-block="true"] .public-DraftStyleDefault-block, [data-block="true"], p, div') || t;
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(block);
          if (!selectAll) range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } catch {}
      };
      const fillStart = () => {
        try {
          el.focus();
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          el.click();
        } catch {}
      };
      fillStart();
      await sleep(220);
      const isDraftLike = !!(el.closest && el.closest('.public-DraftEditor-content, [data-contents="true"], [data-e2e="comment-input"], [data-e2e="comment-text"], [data-lexical-editor="true"]'));
      const stable = async () => {
        if (!check()) return false;
        await sleep(260);
        return check();
      };
      const tryExec = async () => {
        try {
          placeCaret(check());
          document.execCommand('insertText', false, text);
        } catch {}
        await sleep(340);
        return stable();
      };
      const tryPaste = async () => {
        try {
          const t = currentEditor();
          if (!t) return false;
          placeCaret(check());
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          let ev;
          try {
            ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
          } catch {
            ev = new Event('paste', { bubbles: true, cancelable: true });
            try { Object.defineProperty(ev, 'clipboardData', { value: dt }); } catch {}
          }
          t.dispatchEvent(ev);
        } catch {}
        await sleep(360);
        return stable();
      };
      const tryBeforeInput = async () => {
        try {
          const t = currentEditor();
          if (!t) return false;
          placeCaret(check());
          const be = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text });
          t.dispatchEvent(be);
          if (!be.defaultPrevented) {
            t.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text }));
          }
        } catch {}
        await sleep(280);
        return check();
      };
      const tryTextContent = async () => {
        try {
          const t = currentEditor();
          if (!t) return false;
          t.textContent = text;
          placeCaret(false);
          t.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text }));
          t.dispatchEvent(new Event('change', { bubbles: true }));
        } catch {}
        await sleep(200);
        return check();
      };
      if (isDraftLike) {
        // Draft.js/Lexical membuang mutasi DOM dari execCommand saat re-render; paste lebih dulu.
        if (await tryPaste()) return true;
        if (await tryBeforeInput()) return true;
        if (await tryExec()) return true;
      } else {
        if (await tryExec()) return true;
        if (await tryPaste()) return true;
        if (await tryBeforeInput()) return true;
      }
      return await tryTextContent();
    } catch {
      return false;
    }
  }

  function nearestButton(el) {
    if (!el) return null;
    return el.closest('button, [role="button"], a') || el;
  }

  function findShareMenu() {
    const optionRx = /send to|add to story|copy link|salin tautan|kirim ke|tambah ke cerita|share to|share on|repost|retweet|copy url|salin url|\bcopy\b|\bembed\b|whatsapp|telegram|facebook/i;
    const containers = visibleAll('[role="dialog"], [role="menu"], [role="alertdialog"], [class*="share" i], [class*="modal" i], [class*="sheet" i], [class*="popover" i], [class*="overlay" i], [class*="dialog" i], [class*="TUXModal" i], [data-e2e*="share" i]');
    for (const el of containers) {
      const t = (el.innerText || el.textContent || '');
      if (t.length > 0 && t.length < 3500 && optionRx.test(t)) return el;
    }
    const opt = visibleAll('button, [role="button"], [role="menuitem"], li, div, span, a').find(el => {
      if (el.children.length > 2) return false;
      const t = (el.innerText || '').trim();
      return t.length > 1 && t.length < 40 &&
        /^(send to|add to story|copy link|copy|salin tautan|kirim ke|tambah ke cerita|share to|share on|repost|retweet|copy url|salin url|embed)$/i.test(t);
    });
    if (opt) {
      return opt.closest('[role="dialog"], [role="menu"], [class*="share" i], [class*="modal" i], [class*="sheet" i], [class*="popover" i], [class*="TUXModal" i], div') || opt;
    }
    const dlg = visibleAll('[role="dialog"], [role="alertdialog"]')
      .find(d => /share|bagikan|copy link|salin tautan|send to|kirim ke|add to story|tambah ke cerita|\bstory\b|repost|retweet|whatsapp|embed/i.test((d.innerText || '').slice(0, 1800)));
    return dlg || null;
  }

  function hasVisibleLoginForm() {
    const pw = visibleAll('input[type="password"]');
    if (pw.length > 0) return true;
    const txt = norm((document.body.innerText || '').slice(0, 1800));
    return /log in to (continue|see|instagram|tiktok|telegram)|sign in to (continue|see|x)|masuk untuk melanjutkan/i.test(txt);
  }

  // ── INSTAGRAM ─────────────────────────────────────────────────────────────
  function igLoginModal() {
    const dlg = visibleAll('[role="dialog"], [aria-modal="true"]')
      .find(d => /(log in to instagram|sign up|masuk ke instagram|buat akun|continue with (google|facebook)|log in with|sign in with)/i.test(d.innerText || ''));
    if (!dlg) return false;
    if (visibleAll('input', dlg).length > 0) return true;
    return visibleAll('button, a', dlg).some(b => /^(log ?in|sign ?in|masuk|continue|lanjutkan|sign ?up|daftar|create account|buat akun)$/i.test(`${plainText(b)} ${ariaText(b)}`.trim()));
  }
  function igLoginWall() {
    if (/\/accounts\/login/.test(location.pathname)) return true;
    const nav = document.querySelector('svg[aria-label="Home" i], a[href="/direct/inbox/"], a[href*="/explore/"]');
    if (visibleAll('input[name="username"]').length > 0 && !nav) return true;
    if (igLoginModal() && !nav) return true;
    return false;
  }

  function igTopButton(scope, regex) {
    return visibleAll('button, [role="button"]', scope)
      .filter(b => {
        const t = norm(b.innerText || b.textContent || '');
        if (!regex.test(t)) return false;
        const r = b.getBoundingClientRect();
        return r.top >= 0 && r.top < 850;
      })
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0] || null;
  }

  async function igFollow() {
    await waitFor(() => document.querySelector('main') || document.body, 8000);
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
    const scope = document.querySelector('main') || document.body;
    const followRx = /^(follow|follow back|ikuti|ikuti balik)$/;
    const stateRx = /^(following|requested|mengikuti|diminta|friends|teman)$/;
    await waitFor(() => igTopButton(scope, followRx) || igTopButton(scope, stateRx), 8000);
    const stateBtn = igTopButton(scope, stateRx);
    const followBtn = igTopButton(scope, followRx);
    // Tombol state (Following) yang berada di header profil (paling atas) menandakan sudah follow
    if (stateBtn && (!followBtn || stateBtn.getBoundingClientRect().top <= followBtn.getBoundingClientRect().top + 30)) {
      scrollIntoViewSafe(stateBtn, 'center');
      return { status: 'already', detail: 'sudah follow' };
    }
    if (!followBtn) {
      if (igLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Follow tidak ditemukan' };
    }
    const clickedTop = followBtn.getBoundingClientRect().top;
    clickEl(followBtn);
    let confirmed = false;
    for (let i = 0; i < 34; i++) {
      await sleep(350);
      if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
      if (igLoginWall()) return { status: 'needs_login' };
      const nowState = igTopButton(scope, stateRx);
      if (nowState && nowState.getBoundingClientRect().top <= clickedTop + 120) { confirmed = true; break; }
    }
    try { window.scrollTo(0, 0); } catch {}
    await sleep(250);
    return confirmed
      ? { status: 'ok', detail: 'follow berhasil' }
      : { status: 'unconfirmed', detail: 'tombol belum berubah jadi Following' };
  }

  function igBigLikeSvg() {
    // ikon like postingan berukuran besar; ikon like komentar kecil (~12px)
    return visibleAll('svg[aria-label="Like" i], svg[aria-label="Suka" i]')
      .map(svg => ({ svg, rect: svg.getBoundingClientRect() }))
      .filter(x => Math.max(x.rect.width, x.rect.height) >= 16)
      .sort((a, b) => (Math.max(b.rect.width, b.rect.height) - Math.max(a.rect.width, a.rect.height)) || (a.rect.top - b.rect.top))[0]?.svg || null;
  }

  function igBigUnlikeSvg() {
    return visibleAll('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')
      .map(svg => ({ svg, rect: svg.getBoundingClientRect() }))
      .filter(x => Math.max(x.rect.width, x.rect.height) >= 16)
      .sort((a, b) => (Math.max(b.rect.width, b.rect.height) - Math.max(a.rect.width, a.rect.height)) || (a.rect.top - b.rect.top))[0]?.svg || null;
  }

  async function igLike(params) {
    await waitFor(() => document.querySelector('main, article') || document.body, 8000);
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
    // Tutup dialog komentar jika terbuka agar tidak salah klik like komentar
    try {
      const openDialog = visibleAll('div[role="dialog"]').find(d => /\b(comments|komentar)\b/i.test(d.innerText || '') || d.querySelector('textarea, input[placeholder*="comment" i], input[placeholder*="komentar" i]'));
      if (openDialog && !igBigLikeSvg()) {
        const closeBtn = openDialog.querySelector('svg[aria-label="Close" i], svg[aria-label="Tutup" i]')?.closest('button, [role="button"]');
        if (closeBtn) { clickEl(closeBtn, false); await sleep(400); }
      }
    } catch {}

    await waitFor(() => igBigUnlikeSvg() || igBigLikeSvg() || document.querySelector('video'), 9000);
    if (igBigUnlikeSvg()) {
      scrollIntoViewSafe(igBigUnlikeSvg(), 'center');
      return { status: 'already', detail: 'postingan sudah di-like' };
    }
    const svg = await waitFor(() => igBigLikeSvg(), 9000);
    if (!svg) {
      if (igLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Like postingan tidak ditemukan' };
    }
    const btn = nearestButton(svg);
    clickEl(btn);
    const confirmed = await waitFor(() => igBigUnlikeSvg(), 6000, 300);
    await sleep(400);
    if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
    if (confirmed) return { status: 'ok', detail: 'like berhasil' };
    if (params.apiCheck) return { status: 'ok', detail: 'like diklik (verifikasi API)' };
    return { status: 'unconfirmed', detail: 'status like belum terlihat' };
  }

  function igFindCommentInput() {
    const scopes = [];
    const dlg = visibleAll('div[role="dialog"]').sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0];
    if (dlg) scopes.push(dlg);
    scopes.push(document.querySelector('main') || document.body);
    const sels = [
      'textarea[placeholder*="comment" i]', 'textarea[placeholder*="komentar" i]',
      'input[placeholder*="comment" i]', 'input[placeholder*="komentar" i]',
      'textarea[aria-label*="comment" i]', 'textarea[aria-label*="komentar" i]',
      'div[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"]',
    ];
    for (const scope of scopes) {
      for (const sel of sels) {
        const el = visibleAll(sel, scope).find(e => !looksLikeSearchBox(e));
        if (el) return { input: el, scope };
      }
    }
    return { input: null, scope: scopes[0] || document };
  }

  function looksLikeSearchBox(el) {
    const t = norm(`${attr(el, 'placeholder')} ${attr(el, 'aria-label')} ${attr(el, 'name')} ${el.className || ''}`);
    return /search|cari|pesan|message/.test(t);
  }

  async function igComment(params) {
    const text = params.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
    await waitFor(() => document.querySelector('main, article, div[role="dialog"]'), 8000);

    let input = null;
    ({ input } = igFindCommentInput());
    if (!input) {
      // klik ikon komentar untuk membuka panel
      const commentSvg = visibleAll('svg[aria-label="Comment" i], svg[aria-label="Komentar" i]')
        .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
      if (commentSvg) { clickEl(nearestButton(commentSvg)); await sleep(1000); }
      input = await waitFor(() => igFindCommentInput().input, 5000);
    }
    if (!input) return { status: 'not_found', detail: 'kolom komentar Instagram tidak ditemukan' };

    scrollIntoViewSafe(input, 'center');
    await sleep(350);
    let filled = await fillText(input, text);
    if (!filled) {
      const retryInput = igFindCommentInput().input || input;
      filled = await fillText(retryInput, text);
      if (filled) input = retryInput;
    }
    if (!filled) return { status: 'failed', detail: 'gagal mengisi kolom komentar' };
    await sleep(600);

    const snippet = norm(text).slice(0, 36);
    const currentInput = () => {
      const found = igFindCommentInput().input;
      if (found) return found;
      return input && input.isConnected && isVisible(input) ? input : null;
    };
    const inputHasText = () => {
      const cur = currentInput();
      return !!(cur && norm(cur.value || cur.innerText || '').includes(snippet));
    };
    const findPost = () => {
      const cur = currentInput() || input;
      const formScope = cur.closest('form') || cur.parentElement?.parentElement || document;
      const ok = (b) => !isDisabled(b) && /^(post|posting|kirim)$/i.test(plainText(b)) && !/cancel|batal/i.test(plainText(b));
      return visibleAll('button, [role="button"]', formScope).find(ok)
        || visibleAll('button, [role="button"]').find(b => ok(b) && !!b.closest('form') && b.closest('form').contains(cur))
        || null;
    };
    const findPosted = () => {
      const els = visibleAll('span, div, li').filter(el => {
        if (el.children.length > 3) return false;
        if (el.closest('textarea, input, form, [contenteditable="true"]')) return false;
        return norm(el.innerText || '').includes(snippet);
      });
      els.sort((a, b) => {
        const exact = (el) => (norm(el.innerText || '') === snippet ? 1 : 0);
        return exact(b) - exact(a) || (a.innerText || '').length - (b.innerText || '').length;
      });
      return els[0] || null;
    };
    const commentError = () => {
      const txt = norm(visibleAll('[role="dialog"], [role="alert"], [class*="toast" i], [class*="snackbar" i]').map(d => d.innerText || '').join(' '));
      if (/try again later|coba lagi nanti|we limit|kami membatasi|action blocked|tindakan diblokir|too many requests/i.test(txt)) return 'rate_limited';
      if (/something went wrong|comment couldn.?t be posted|komentar tidak dapat|gagal memposting|unable to post/i.test(txt)) return 'error';
      return '';
    };
    const waitResult = async (ms) => {
      const end = Date.now() + ms;
      let clearedSince = 0;
      while (Date.now() < end) {
        await sleep(400);
        const err = commentError();
        if (err === 'rate_limited') return 'rate_limited';
        if (err === 'error') return 'error';
        const posted = findPosted();
        if (posted) {
          scrollIntoViewSafe(posted, 'center');
          await sleep(350);
          return 'posted';
        }
        // Setelah submit sukses, Instagram mengosongkan textarea (elemen tetap ada).
        // Beri waktu daftar komentar merender dulu agar screenshot bukti menampilkan komentar.
        const cur = currentInput();
        const clearedNow = !!(cur && norm(cur.value || cur.innerText || '') === '' && !cur.textContent);
        if (clearedNow) {
          if (!clearedSince) clearedSince = Date.now();
          if (Date.now() - clearedSince >= 3200) return 'cleared';
        } else {
          clearedSince = 0;
        }
      }
      return clearedSince ? 'cleared' : '';
    };
    const accept = async (r) => {
      if (r === 'posted') return { status: 'ok', detail: 'komentar terkirim' };
      if (r === 'cleared') {
        // Jangan anggap kolom yang dikosongkan sebagai sukses: pastikan komentar benar-benar tampil.
        const late = await waitFor(findPosted, 7000, 400);
        if (late) {
          scrollIntoViewSafe(late, 'center');
          await sleep(350);
          return { status: 'ok', detail: 'komentar terkirim' };
        }
        return null;
      }
      if (r === 'rate_limited') return { status: 'rate_limited', detail: 'dialog limit Instagram' };
      return null;
    };

    // Penting: jangan pakai pointerdown/mousedown sintetis pada tombol Post IG (diproses React);
    // .click() native langsung terbukti mengirim komentar.
    const postBtn = await waitFor(findPost, 3500, 200);
    if (postBtn) {
      try { postBtn.click(); } catch {}
      const r = await waitResult(5000);
      const ok = await accept(r);
      if (ok) return ok;
    }
    // Fallback 1: Enter pada kolom komentar
    if (inputHasText()) {
      try {
        const cur = currentInput() || input;
        cur.focus();
        for (const type of ['keydown', 'keypress', 'keyup']) {
          cur.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        }
      } catch {}
      const r = await waitResult(4500);
      const ok = await accept(r);
      if (ok) return ok;
    }
    // Fallback 2: submit form langsung
    const form = (currentInput() || input).closest('form');
    if (form && inputHasText()) {
      try { form.requestSubmit(); } catch {}
      const r = await waitResult(4000);
      const ok = await accept(r);
      if (ok) return ok;
    }
    if (hasRateLimitDialog()) return { status: 'rate_limited', detail: 'dialog limit Instagram' };
    return inputHasText()
      ? { status: 'failed', detail: 'komentar belum terkirim (masih di kolom input)' }
      : { status: 'unconfirmed', detail: 'komentar tidak tampil di daftar setelah dikirim (bisa disembunyikan/ditahan Instagram)' };
  }

  async function igCommentLike(params) {
    await waitFor(() => document.querySelector('main, article, div[role="dialog"]'), 8000);
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited' };
    // Cari ikon like kecil (komentar), bukan like postingan besar
    const smallLikes = () => visibleAll('svg[aria-label="Like" i], svg[aria-label="Suka" i]')
      .map(svg => ({ svg, r: svg.getBoundingClientRect() }))
      .filter(x => Math.max(x.r.width, x.r.height) >= 8 && Math.max(x.r.width, x.r.height) <= 18)
      .sort((a, b) => a.r.top - b.r.top);
    const smallUnlikes = () => visibleAll('svg[aria-label="Unlike" i], svg[aria-label="Batal Suka" i]')
      .map(svg => ({ svg, r: svg.getBoundingClientRect() }))
      .filter(x => Math.max(x.r.width, x.r.height) >= 8 && Math.max(x.r.width, x.r.height) <= 18);
    if (smallUnlikes().length > 0) return { status: 'already', detail: 'komentar sudah di-like' };
    const target = await waitFor(() => smallLikes()[0], 8000);
    if (!target) return { status: 'not_found', detail: 'tombol like komentar tidak ditemukan' };
    clickEl(nearestButton(target.svg));
    const confirmed = await waitFor(() => smallUnlikes().length > 0, 4000, 300);
    if (confirmed || params.apiCheck) return { status: confirmed ? 'ok' : 'ok', detail: 'like komentar diklik' };
    return { status: 'unconfirmed', detail: 'status like komentar belum terlihat' };
  }

  async function igSave(params) {
    await waitFor(() => document.querySelector('main, article, div[role="dialog"]'), 8000);
    if (igLoginWall()) return { status: 'needs_login' };
    const saved = visibleAll('svg[aria-label="Remove" i], svg[aria-label="Hapus" i], svg[aria-label="Saved" i], svg[aria-label="Tersimpan" i]')
      .filter(s => /remove|hapus|saved|tersimpan/i.test(ariaText(s)) && Math.max(s.getBoundingClientRect().width, s.getBoundingClientRect().height) >= 16);
    if (saved.length > 0) return { status: 'already', detail: 'postingan sudah disimpan' };
    const saveSvg = visibleAll('svg[aria-label="Save" i], svg[aria-label="Simpan" i]')
      .filter(s => Math.max(s.getBoundingClientRect().width, s.getBoundingClientRect().height) >= 16)
      .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    if (!saveSvg) return { status: 'not_found', detail: 'tombol simpan tidak ditemukan' };
    clickEl(nearestButton(saveSvg));
    await sleep(900);
    // Kadang muncul dialog "Save to collection"
    const dlg = visibleAll('[role="dialog"]').find(d => /save|simpan|collection|koleksi/i.test(d.innerText || ''));
    if (dlg) {
      const done = visibleAll('button, [role="button"]', dlg).find(b => /^(done|save|selesai|simpan)$/i.test(plainText(b)));
      if (done) { clickEl(done, false); await sleep(500); }
    }
    const toast = await waitFor(() => /\b(saved|tersimpan)\b/i.test(document.body.innerText || '') ? true : null, 3000, 300);
    if (toast || params.apiCheck) return { status: 'ok', detail: 'postingan disimpan' };
    return { status: 'unconfirmed', detail: 'konfirmasi simpan tidak terlihat' };
  }

  async function igShare() {
    await waitFor(() => document.querySelector('main, article, div[role="dialog"]'), 8000);
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited' };
    const candidates = [];
    visibleAll('svg[aria-label="Share" i], svg[aria-label="Bagikan" i]').forEach(svg => {
      const r = svg.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      if (size >= 12) candidates.push({ btn: nearestButton(svg), size, top: r.top });
    });
    visibleAll('button, [role="button"]').forEach(b => {
      const txt = plainText(b);
      const aria = ariaText(b);
      if (/^(share|bagikan)$/i.test(txt) || /^(share|bagikan)( post| video| this post| this video)?$/i.test(aria)) {
        const r = b.getBoundingClientRect();
        candidates.push({ btn: b, size: Math.max(r.width, r.height), top: r.top });
      }
    });
    candidates.sort((a, b) => b.size - a.size || a.top - b.top);
    const target = candidates[0];
    if (!target) return { status: 'not_found', detail: 'tombol Share Instagram tidak ditemukan' };
    clickEl(target.btn);
    const menu = await waitFor(() => findShareMenu(), 5000, 250);
    if (menu) {
      await sleep(500);
      return { status: 'ok', detail: 'menu share Instagram terbuka' };
    }
    const confirm = await waitFor(() => /link copied|tautan disalin|\bcopied\b|\bdisalin\b|\bshared\b|dibagikan/i.test(document.body.innerText || '') ? true : null, 2000, 250);
    if (confirm) return { status: 'ok', detail: 'konfirmasi share terlihat' };
    return { status: 'unconfirmed', detail: 'menu share Instagram tidak muncul' };
  }

  async function igView(params) {
    if (igLoginWall()) return { status: 'needs_login' };
    if (hasRateLimitDialog()) return { status: 'rate_limited' };
    const waitSeconds = Math.max(3, Math.min(90, Number(params.waitSeconds) || 12));
    await waitFor(() => document.querySelector('main, article, video, img'), 8000);
    const vid = document.querySelector('video');
    if (vid) { try { if (vid.paused) await vid.play(); } catch {} }
    await sleep(waitSeconds * 1000);
    if (hasRateLimitDialog()) return { status: 'rate_limited' };
    return { status: 'ok', detail: `menonton/membuka ${waitSeconds} detik` };
  }

  async function instagramHandler(p) {
    switch (p.kind) {
      case 'follow': return igFollow();
      case 'like': return igLike(p);
      case 'comment': return igComment(p);
      case 'comment_like': return igCommentLike(p);
      case 'save': return igSave(p);
      case 'share': return igShare();
      case 'view': case 'play': return igView(p);
      default: return genericAction(p);
    }
  }

  // ── YOUTUBE ───────────────────────────────────────────────────────────────
  function ytIsSignedOut() {
    if (/accounts\.google\./i.test(location.hostname) || /\/signin/i.test(location.pathname)) return true;
    const signIn = visibleAll('a, button').some(el => /^(sign in|masuk|log in)$/i.test(plainText(el) || ariaText(el)));
    const avatar = !!document.querySelector('button[aria-label*="Account" i], button[aria-label*="Akun" i], ytd-topbar-menu-button-renderer, img[src*="yt3"]');
    return signIn && !avatar;
  }

  function ytSubscribeCandidates() {
    const scope = document.querySelector('ytd-channel-header, #owner, ytd-watch-metadata, #page-header') || document;
    return visibleAll('button, ytd-subscribe-button-renderer button, yt-button-shape button', scope).map(b => ({
      b, text: plainText(b), aria: ariaText(b), pressed: attr(b, 'aria-pressed'),
      top: b.getBoundingClientRect().top,
    }));
  }

  function ytIsSubscribedState(x) {
    if (!x) return false;
    const text = norm(x.text || '');
    const aria = norm(x.aria || '');
    if (x.pressed === 'true') return true;
    // UI Indonesia YouTube sempat menampilkan label tombol "Disubscribe" saat sudah subscribe.
    if (/^(subscribed|disubscribe|unsubscribe|berhenti berlangganan|berhenti langganan|sudah berlangganan|dilanggani|di-subscribe|subscription)$/.test(text)) return true;
    if (/^(subscribed|disubscribe|unsubscribe|berhenti berlangganan|berhenti langganan|dilanggani)\b/.test(aria)) return true;
    if (/notifikasi hasil personalisasi|personalised notifications|setelan notifikasi|notification settings/i.test(aria) && !/^subscribe\b/.test(text)) return true;
    return false;
  }

  function ytIsSubscribeAction(x) {
    if (!x) return false;
    if (ytIsSubscribedState(x)) return false;
    const text = norm(x.text || '');
    const aria = norm(x.aria || '');
    return /^(subscribe|berlangganan|langganan|abonnieren|s'abonner|登録)$/.test(text)
      || /^(subscribe|berlangganan|langganan)\b/.test(aria);
  }

  async function ytSubscribe(p) {
    await waitFor(() => document.querySelector('#page-header, ytd-channel-header, ytd-watch-metadata, #owner, video'), 15000);
    if (ytIsSignedOut()) return { status: 'needs_login' };
    const first = await waitFor(() => {
      const list = ytSubscribeCandidates();
      return list.some(ytIsSubscribedState) || list.some(ytIsSubscribeAction) ? list : null;
    }, 9000);
    const list = ytSubscribeCandidates();
    const already = list.find(ytIsSubscribedState);
    if (already) {
      scrollIntoViewSafe(already.b, 'center');
      return { status: 'already', detail: 'sudah subscribe' };
    }
    const candidates = list.filter(ytIsSubscribeAction).sort((a, b) => a.top - b.top);
    if (candidates.length === 0) {
      if (ytIsSignedOut()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Subscribe tidak ditemukan' };
    }
    const btn = candidates[0].b;
    const beforeAria = ariaText(btn);
    clickEl(btn);
    const ok = await waitFor(() => {
      const cur = ytSubscribeCandidates();
      if (cur.some(ytIsSubscribedState)) return true;
      const still = cur.find(x => x.b === btn);
      return still && ariaText(btn) && ariaText(btn) !== beforeAria && /unsub|disub|berhenti|subscribed|sudah/i.test(ariaText(btn));
    }, 7000, 300);
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); } catch {}
    if (ytIsSignedOut()) return { status: 'needs_login' };
    try { window.scrollTo(0, 0); } catch {}
    await sleep(400);
    return ok ? { status: 'ok', detail: 'subscribe berhasil' } : { status: 'unconfirmed', detail: 'status subscribe belum berubah' };
  }

  function ytLikeButton() {
    const inShorts = /\/shorts\//.test(location.pathname);
    const scope = inShorts ? (document.querySelector('ytd-reel-video-renderer[is-active]') || document) : document;
    const candidates = visibleAll('button[aria-pressed]', scope).map(b => {
      const text = `${plainText(b)} ${ariaText(b)}`;
      return { b, text, pressed: attr(b, 'aria-pressed'), aria: ariaText(b) };
    }).filter(x => {
      if (/dislike|tidak suka|suka negatif/i.test(x.text)) return false;
      return /(suka video ini|like this video|like along|\blike\b|\bsuka\b)/.test(x.text);
    });
    candidates.sort((a, b) => {
      const score = x => /suka video ini|like this video/.test(x.text) ? 0 : 1;
      return score(a) - score(b) || b.b.getBoundingClientRect().width - a.b.getBoundingClientRect().width;
    });
    return candidates[0] || null;
  }

  async function ytLike(p) {
    await waitFor(() => document.querySelector('#movie_player, video, ytd-reel-video-renderer'), 15000);
    if (ytIsSignedOut()) return { status: 'needs_login' };
    const btn = await waitFor(() => ytLikeButton(), 10000);
    if (!btn) return { status: 'not_found', detail: 'tombol Like YouTube tidak ditemukan' };
    if (btn.pressed === 'true') {
      scrollIntoViewSafe(btn.b, 'center');
      return { status: 'already', detail: 'video sudah di-like' };
    }
    clickEl(btn.b);
    const ok = await waitFor(() => { const x = ytLikeButton(); return x && x.pressed === 'true'; }, 7000, 300);
    await sleep(400);
    if (ytIsSignedOut()) return { status: 'needs_login' };
    if (ok) return { status: 'ok', detail: 'like berhasil' };
    if (p.apiCheck) return { status: 'ok', detail: 'like diklik (verifikasi API)' };
    return { status: 'unconfirmed', detail: 'tombol like belum aktif' };
  }

  async function ytComment(p) {
    const text = p.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    await waitFor(() => document.querySelector('video, #movie_player, ytd-watch-metadata'), 15000);
    if (ytIsSignedOut()) return { status: 'needs_login' };

    const findBox = () => {
      const direct = visibleAll('ytd-commentbox #contenteditable-root[contenteditable="true"], ytd-commentbox div[contenteditable="true"], ytd-add-comment-renderer #contenteditable-root[contenteditable="true"], ytd-comment-simplebox-renderer #contenteditable-root[contenteditable="true"], #simple-box #contenteditable-root[contenteditable="true"], #contenteditable-root[contenteditable="true"]');
      if (direct.length > 0) return direct[0];
      const any = visibleAll('div[contenteditable="true"], div[role="textbox"]')
        .find(el => /comment|komentar|tambahkan|add/i.test(`${ariaText(el)} ${attr(el, 'data-placeholder') || ''} ${attr(el, 'placeholder') || ''}`));
      return any || null;
    };
    const findPlaceholder = () => {
      const list = visibleAll('#placeholder-area, #simplebox-placeholder, ytd-comment-simplebox-renderer #placeholder-area, #simple-box [role="textbox"]');
      return list.find(el => /add a comment|tambahkan komentar|tambah komentar|komentar|comment/i.test(`${plainText(el)} ${ariaText(el)}`)) || list[0] || null;
    };
    // Komentar YouTube dimuat lazy: ytd-comments bisa sudah ada tapi masih 0x0.
    // Scroll bertahap sampai placeholder komentar terlihat, lalu klik untuk membuka editor.
    let box = findBox();
    for (let step = 0; step < 8 && !box; step++) {
      const ph = findPlaceholder();
      if (ph) {
        scrollIntoViewSafe(ph, 'center');
        await sleep(300);
        clickEl(ph.closest('#placeholder-area, [role="button"], button') || ph);
        await sleep(1100);
        box = await waitFor(findBox, 4000, 250);
        if (box) break;
      }
      try { window.scrollBy(0, Math.max(450, Math.round(window.innerHeight * 0.8))); } catch {}
      await sleep(1200);
      box = findBox();
    }
    if (!box) {
      const anchor = document.querySelector('#simple-box, ytd-comments');
      if (anchor && anchor.getBoundingClientRect().height > 0) {
        scrollIntoViewSafe(anchor, 'center');
        await sleep(900);
        const ph = findPlaceholder();
        if (ph) {
          clickEl(ph.closest('#placeholder-area, [role="button"], button') || ph);
          await sleep(1100);
          box = await waitFor(findBox, 4500, 250);
        }
      }
    }
    if (!box) {
      if (ytIsSignedOut()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'kolom komentar YouTube tidak ditemukan' };
    }
    scrollIntoViewSafe(box, 'center');
    await sleep(350);
    let filled = await fillText(box, text);
    if (!filled) {
      const retryBox = findBox() || box;
      filled = await fillText(retryBox, text);
      if (filled) box = retryBox;
    }
    if (!filled) return { status: 'failed', detail: 'gagal mengisi komentar YouTube' };
    await sleep(600);

    const container = box.closest('ytd-commentbox, ytd-comment-simplebox-renderer, ytd-add-comment-renderer, form') || document;
    const findSubmit = () => {
      const btns = visibleAll('button, #submit-button button, tp-yt-paper-button, yt-button-shape button', container)
        .filter(b => !isDisabled(b))
        .filter(b => {
          const txt = plainText(b);
          const txtAria = `${combined(b)} ${attr(b, 'aria-label')}`;
          if (/cancel|batal|sort|urutkan/i.test(txtAria)) return false;
          return /^(comment|komentar|kirim|post|posting|reply|balas|submit)$/i.test(txt) || /comment|komentar/i.test(txtAria);
        });
      btns.sort((a, b) => (/submit-button/.test(attr(a, 'id') || (a.closest('#submit-button') ? 'submit-button' : '')) ? -1 : 0) - (/submit-button/.test(attr(b, 'id') || (b.closest('#submit-button') ? 'submit-button' : '')) ? -1 : 0));
      if (btns[0]) return btns[0];
      // Fallback bila tombol submit dirender di luar container komentar
      return visibleAll('#submit-button button, ytd-commentbox #submit-button button, ytd-commentbox #submit-button')
        .filter(b => !isDisabled(b))
        .find(b => /comment|komentar|kirim|post|posting|reply|balas|submit/i.test(`${combined(b)} ${attr(b, 'aria-label')}`) && !/cancel|batal|sort|urutkan/i.test(`${plainText(b)} ${attr(b, 'aria-label')}`)) || null;
    };
    const snippet = norm(text).slice(0, 36);
    const findPosted = () => {
      const items = visibleAll('ytd-comment-thread-renderer, ytd-comment-view-model, #content-text, #content-text span, ytd-comment-renderer');
      return items.find(el => !el.closest('ytd-commentbox, ytd-comment-simplebox-renderer') && norm(el.innerText || '').includes(snippet)) || null;
    };
    const btn = await waitFor(findSubmit, 5000, 200);
    if (!btn) return { status: 'failed', detail: 'tombol kirim komentar YouTube tidak ditemukan/aktif' };
    clickEl(btn, false);

    let posted = null;
    let cleared = false;
    for (let i = 0; i < 42; i++) {
      await sleep(400);
      if (ytIsSignedOut()) return { status: 'needs_login' };
      posted = findPosted();
      if (posted) break;
      const liveBox = findBox();
      if (!liveBox || !norm(liveBox.innerText || '').includes(snippet)) cleared = true;
      if (cleared && i >= 14) break;
    }
    if (posted) {
      const thread = posted.closest('ytd-comment-thread-renderer, ytd-comment-view-model') || posted;
      scrollIntoViewSafe(thread, 'center');
      await sleep(400);
      return { status: 'ok', detail: 'komentar terkirim' };
    }
    if (cleared) {
      // Jangan langsung ok hanya karena kolom input kosong: bisa jadi komentar ditahan/ditinjau.
      const late = await waitFor(findPosted, 8000, 400);
      if (late) {
        const thread = late.closest('ytd-comment-thread-renderer, ytd-comment-view-model') || late;
        scrollIntoViewSafe(thread, 'center');
        await sleep(400);
        return { status: 'ok', detail: 'komentar terkirim' };
      }
      const anchor = document.querySelector('ytd-comments-header-renderer, #simple-box, ytd-comments');
      if (anchor && anchor.getBoundingClientRect().height > 0) scrollIntoViewSafe(anchor, 'start');
      await sleep(300);
      return { status: 'unconfirmed', detail: 'komentar tidak tampil di daftar setelah dikirim (kemungkinan ditahan/ditinjau YouTube)' };
    }
    return { status: 'unconfirmed', detail: 'komentar belum terlihat di daftar' };
  }

  async function ytSave() {
    await waitFor(() => document.querySelector('#movie_player, ytd-watch-metadata, video'), 12000);
    if (ytIsSignedOut()) return { status: 'needs_login' };
    const saveBtn = visibleAll('button').find(b => /save to playlist|simpan ke playlist|^save$|^simpan$/i.test(`${plainText(b)} ${ariaText(b)}`.trim()) && !/offline|unduh/i.test(combined(b)));
    if (!saveBtn) return { status: 'not_found', detail: 'tombol Save YouTube tidak ditemukan' };
    clickEl(saveBtn);
    const dialog = await waitFor(() => visibleAll('ytd-add-to-playlist-renderer, tp-yt-paper-dialog, yt-confirm-dialog-renderer')
      .find(d => /watch later|tonton nanti|playlist/i.test(d.innerText || '')), 5000);
    if (!dialog) return { status: 'unconfirmed', detail: 'dialog playlist tidak muncul' };
    const row = Array.from(dialog.querySelectorAll('ytd-playlist-panel-video-renderer, ytd-add-to-playlist-create-renderer, tp-yt-paper-item, div'))
      .find(el => /watch later|tonton nanti/i.test((el.innerText || '').trim().slice(0, 60)));
    if (row) {
      const checkbox = row.querySelector('tp-yt-paper-checkbox, input[type="checkbox"], [role="checkbox"]');
      const target = checkbox || row;
      if (attr(target, 'aria-checked') !== 'true' && !(target.checked)) clickEl(target);
      await sleep(600);
    }
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); } catch {}
    return { status: 'ok', detail: 'dialog simpan YouTube dibuka/dipilih' };
  }

  async function ytShare() {
    await waitFor(() => document.querySelector('#movie_player, ytd-watch-metadata, video'), 12000);
    const shareBtn = visibleAll('button').find(b => /^(share|bagikan)$/i.test(plainText(b)) || /^(share|bagikan)$/i.test(ariaText(b)) || /^share\b/i.test(ariaText(b)));
    if (!shareBtn) return { status: 'not_found', detail: 'tombol Share YouTube tidak ditemukan' };
    clickEl(shareBtn);
    const menu = await waitFor(() => findShareMenu() || visibleAll('ytd-unified-share-panel-renderer, tp-yt-paper-dialog, yt-dialog-view-model')
      .find(d => /share|bagikan|copy link|salin tautan|embed|send to|add to story/i.test(d.innerText || '')), 5000);
    if (menu) {
      await sleep(400);
      return { status: 'ok', detail: 'panel share YouTube terbuka' };
    }
    return { status: 'unconfirmed', detail: 'panel share tidak muncul' };
  }

  async function ytView(p) {
    await waitFor(() => document.querySelector('video, #movie_player, ytd-watch-metadata, ytd-reel-video-renderer, #page-header'), 15000);
    if (ytIsSignedOut()) return { status: 'needs_login' };
    const waitSeconds = Math.max(3, Math.min(1800, Number(p.waitSeconds) || 20));
    const vid = document.querySelector('video');
    if (vid) {
      try {
        if (vid.paused) {
          await vid.play().catch(async () => { try { vid.muted = true; await vid.play(); } catch {} });
        }
      } catch {}
    }
    try { window.scrollTo(0, 0); } catch {}
    await sleep(waitSeconds * 1000);
    return { status: 'ok', detail: `menonton video ${waitSeconds} detik` };
  }

  async function youtubeHandler(p) {
    switch (p.kind) {
      case 'subscribe': case 'follow': return ytSubscribe(p);
      case 'like': case 'favorite': return ytLike(p);
      case 'comment': return ytComment(p);
      case 'save': return ytSave(p);
      case 'share': return ytShare(p);
      case 'view': case 'play': return ytView(p);
      default: return genericAction(p);
    }
  }

  // ── TIKTOK ────────────────────────────────────────────────────────────────
  function ttHasCaptcha() {
    const txt = document.body.innerText || '';
    if (/drag the slider to fit the puzzle|fit the puzzle|verify to continue|please complete the captcha|too many attempts/i.test(txt)) return true;
    return visibleAll('[class*="captcha" i], [id*="captcha" i]').some(el => {
      const r = el.getBoundingClientRect();
      return r.width > 80 && r.height > 40;
    });
  }

  function ttLoginWall() {
    if (/\/login|\/signup/.test(location.pathname)) return true;
    const loginBtn = visibleAll('button, a').some(el => /^(log ?in|sign ?up|masuk|daftar)$/i.test((el.innerText || '').trim()));
    if (loginBtn) return true;
    const modal = visibleAll('[class*="login-modal" i], [data-e2e*="login-modal" i], div[role="dialog"]')
      .some(d => /log in to tiktok|sign up|masuk ke tiktok|daftar/i.test(d.innerText || ''));
    return modal;
  }

  function ttIsPink(el) {
    if (!el) return false;
    const probe = el.querySelector('svg') || el;
    const c1 = window.getComputedStyle(probe).color || '';
    const c2 = window.getComputedStyle(probe).fill || '';
    const c3 = window.getComputedStyle(el).color || '';
    return /254,\s*44,\s*85|255,\s*59,\s*92|fe2c55|ff3b5c/i.test(`${c1} ${c2} ${c3}`);
  }

  function ttHeaderFollowCandidates() {
    const mapBtn = (b) => {
      const r = b.getBoundingClientRect();
      return { b, r, text: plainText(b), aria: ariaText(b), e2e: attr(b, 'data-e2e') };
    };
    // 1) Tombol resmi TikTok (data-e2e follow-button/following-button).
    // Jangan pernah memakai tombol nav sidebar "Following"/"Friends" (bukan tombol follow target).
    const e2eList = visibleAll('[data-e2e="follow-button"], [data-e2e="following-button"]')
      .map(mapBtn)
      .filter(x => x.r.width > 0 && x.r.height > 0 && x.r.left < window.innerWidth * 0.92);

    if (e2eList.length > 0) {
      // Header profil: tombol utama (tinggi >= 34, area atas) — bukan tombol kecil di kartu saran (y ~450, tinggi ~28).
      const headerMain = e2eList.filter(x =>
        x.r.height >= 34 &&
        x.r.top >= 20 &&
        x.r.top < Math.max(260, Math.min(380, window.innerHeight * 0.45))
      );
      if (headerMain.length > 0) {
        return headerMain.sort((a, b) => (b.r.height - a.r.height) || (a.r.top - b.r.top) || (a.r.left - b.r.left));
      }
      // Fallback: ambil satu tombol resmi paling atas (hindari daftar suggested accounts).
      const topMost = e2eList.slice().sort((a, b) => (a.r.top - b.r.top) || (b.r.height - a.r.height))[0];
      return topMost ? [topMost] : [];
    }

    // 2) Fallback tombol berbasis teks hanya di area header profil, di luar sidebar/navigasi.
    const fallback = visibleAll('button, [role="button"]').map(mapBtn).filter(x => {
      const okText = /^(follow|ikuti|following|mengikuti|friends|teman|follow back|ikuti balik|requested|diminta)$/.test(x.text)
        || /^(follow|following|unfollow|ikuti|mengikuti|friends)\b/.test(x.aria);
      if (!okText) return false;
      if (x.b.closest('nav, [role="navigation"], [data-e2e="nav-search"], [data-e2e="nav-more-menu"], [data-e2e*="side-nav"], [class*="side-nav" i], [class*="SideNav" i], [class*="sidebar" i], [class*="Sidebar" i]')) return false;
      if (x.r.left < 170 || x.r.top < 20 || x.r.top > 380 || x.r.height < 30 || x.r.height > 64) return false;
      return true;
    });
    return fallback.sort((a, b) => (b.r.height - a.r.height) || (a.r.top - b.r.top) || (a.r.left - b.r.left));
  }

  function ttFollowState(x) {
    if (!x) return false;
    const t = `${x.text} ${x.aria}`.trim();
    return x.e2e === 'following-button'
      || /following|mengikuti|friends|teman|\bunfollow\b|berhenti mengikuti/.test(t);
  }

  function ttFollowRequested(x) {
    if (!x) return false;
    const t = `${x.text} ${x.aria}`.trim();
    return /^(requested|diminta|pending)$/.test(x.text) || /\brequested\b|\bdiminta\b/.test(t);
  }

  function ttFollowAction(x) {
    if (!x || ttFollowState(x) || ttFollowRequested(x)) return false;
    return x.e2e === 'follow-button'
      || /^(follow|ikuti|follow back|ikuti balik)$/.test(x.text)
      || /^follow\b/.test(x.aria);
  }

  async function ttFollow(p) {
    await waitFor(() => document.querySelector('[data-e2e="follow-button"], [data-e2e="following-button"], [data-e2e="user-page"]') || document.body, 14000);
    await sleep(700);
    try { window.scrollTo(0, 0); } catch {}
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const expectedHandle = norm(String(p.target || '')).replace(/^@+/, '');
    if (expectedHandle && /^[\w.]+$/.test(expectedHandle)) {
      const seg = decodeURIComponent((location.pathname.split('/').filter(Boolean)[0] || '')).replace(/^@+/, '').toLowerCase();
      if (seg && seg !== expectedHandle) {
        return { status: 'not_found', detail: `Halaman TikTok tidak sesuai target @${expectedHandle} (${location.pathname})` };
      }
    }
    const list = await waitFor(() => {
      const l = ttHeaderFollowCandidates();
      return l.some(ttFollowAction) || l.some(ttFollowState) || l.some(ttFollowRequested) ? l : null;
    }, 10000) || ttHeaderFollowCandidates();
    if (list.some(ttFollowRequested)) {
      return { status: 'failed', detail: 'akun TikTok target private — tombol berstatus Requested, follow belum terkonfirmasi' };
    }
    const state = list.find(ttFollowState);
    if (state) {
      try { window.scrollTo(0, 0); } catch {}
      await sleep(250);
      return { status: 'already', detail: 'sudah follow' };
    }
    const action = list.find(ttFollowAction);
    if (!action) {
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Follow TikTok tidak ditemukan di header profil' };
    }
    const btn = action.b;
    const anchorRect = action.r;
    // Tombol header sudah terlihat: klik tanpa scroll agar posisi tombol tidak berpindah dari area header.
    clickEl(btn, false);
    let confirmed = false;
    for (let i = 0; i < 30; i++) {
      await sleep(350);
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      const cur = ttHeaderFollowCandidates();
      if (cur.some(ttFollowRequested)) {
        return { status: 'failed', detail: 'akun TikTok target private — tombol berstatus Requested, follow belum terkonfirmasi' };
      }
      if (cur.some(ttFollowState)) { confirmed = true; break; }
      const sameBtn = cur.find(x => x.b === btn)
        || cur.find(x => Math.abs(x.r.top - anchorRect.top) < 24 && Math.abs(x.r.left - anchorRect.left) < 24);
      if (sameBtn && ttFollowState(sameBtn)) { confirmed = true; break; }
    }
    await sleep(450);
    if (confirmed) {
      // TikTok bisa mengubah tombol jadi "Following" secara optimistis padahal server tetap relation 0
      // (akun dibatasi/limit follow). Cek ulang halaman profil agar tidak mengirim sukses palsu ke PR.Social.
      const handle = (() => {
        const seg = decodeURIComponent((location.pathname.split('/').filter(Boolean)[0] || '')).replace(/^@+/, '');
        return /^[\w.]+$/.test(seg) ? seg : expectedHandle;
      })();
      let saved = null;
      if (handle) {
        for (let i = 0; i < 3; i++) {
          try {
            const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(handle)}`, { credentials: 'include', cache: 'no-store' });
            if (res.ok) {
              const html = await res.text();
              const m = html.match(/"relation":(\d+)/);
              if (m) { saved = m[1] === '1'; break; }
            }
          } catch {}
          await sleep(900);
        }
      }
      if (saved === false) {
        return { status: 'failed', detail: 'TikTok menampilkan Following tetapi follow tidak tersimpan di server (akun TikTok kemungkinan dibatasi/limit follow)' };
      }
      return { status: 'ok', detail: 'follow berhasil' };
    }
    // Jangan anggap sukses hanya karena apiCheck: kalau tombol belum berubah, PR.Social juga tidak akan menemukan follow-nya.
    return { status: 'unconfirmed', detail: 'tombol Follow belum berubah jadi Following' };
  }

  function ttFindClickable(names) {
    for (const name of names) {
      const els = visibleAll(`[data-e2e="${name}"]`);
      if (els.length > 0) {
        const el = els.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
        return { el, clickable: el.closest('button, [role="button"]') || el };
      }
    }
    return null;
  }

  function ttLikeIcon() {
    for (const name of ['like-icon', 'browse-like-icon', 'like-button']) {
      const els = visibleAll(`[data-e2e="${name}"]`);
      if (els.length > 0) return els[0];
    }
    return null;
  }

  function ttLikeIsOn(el) {
    if (!el) return false;
    const c = el.closest('button, [role="button"]') || el;
    if (attr(el, 'aria-pressed') === 'true' || attr(c, 'aria-pressed') === 'true') return true;
    const lab = `${ariaText(el)} ${ariaText(c)} ${plainText(c)}`;
    return /\bunlike\b|remove like|batal suka|sudah di-like/i.test(lab);
  }

  async function ttLike(p) {
    await waitFor(() => document.querySelector('video, [data-e2e="like-icon"], [data-e2e="like-button"], [data-e2e="browse-like-icon"]'), 14000);
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const found = await waitFor(() => {
      const el = ttLikeIcon();
      return el ? { el, clickable: el.closest('button, [role="button"]') || el } : null;
    }, 10000);
    if (!found) {
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Like TikTok tidak ditemukan' };
    }
    const icon = found.el;
    if (ttLikeIsOn(icon) || ttIsPink(icon)) {
      scrollIntoViewSafe(found.clickable, 'center');
      return { status: 'already', detail: 'video sudah di-like' };
    }
    clickEl(found.clickable);
    // UI TikTok bisa berubah optimistis (hati merah) sebelum server menyimpan like.
    // Jangan pakai apiCheck sebagai alasan menganggap sukses; pastikan state bertahan dulu.
    const likeIsOn = (cur) => !!cur && (ttLikeIsOn(cur) || ttIsPink(cur));
    let seenOn = false;
    let confirmed = false;
    for (let i = 0; i < 28; i++) {
      await sleep(300);
      if (ttLoginWall()) return { status: 'needs_login' };
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      const cur = ttLikeIcon();
      if (likeIsOn(cur)) {
        if (!seenOn) {
          seenOn = true;
          await sleep(1500);
          continue;
        }
        confirmed = true;
        break;
      }
      if (seenOn) seenOn = false;
    }
    if (confirmed) return { status: 'ok', detail: 'like berhasil' };
    return { status: 'unconfirmed', detail: seenOn ? 'tombol Like berubah tetapi belum stabil' : 'like belum terkonfirmasi di UI TikTok' };
  }

  async function ttFavorite(p) {
    await waitFor(() => document.querySelector('video, [data-e2e="favorite-icon"], [data-e2e="browse-favorite-icon"]'), 14000);
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const found = await waitFor(() => ttFindClickable(['favorite-icon', 'browse-favorite-icon', 'favorite-button']), 9000);
    if (!found) {
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Favorite TikTok tidak ditemukan' };
    }
    const icon = found.el;
    const isFavOn = (el) => {
      if (!el) return false;
      if (/remove from favou?rites|added to favou?rites [1-9]/i.test(ariaText(el))) return true;
      if (/favorited|saved/i.test(attr(el, 'class') || '')) return true;
      const probe = el.querySelector('svg') || el;
      const c = `${window.getComputedStyle(probe).color} ${window.getComputedStyle(probe).fill}`;
      return /250,\s*206,\s*21|face15/i.test(c);
    };
    if (isFavOn(icon)) return { status: 'already', detail: 'sudah disimpan' };
    clickEl(found.clickable);
    let seenOn = false;
    let confirmed = false;
    for (let i = 0; i < 26; i++) {
      await sleep(300);
      if (ttLoginWall()) return { status: 'needs_login' };
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      const cur = ttFindClickable(['favorite-icon', 'browse-favorite-icon', 'favorite-button'])?.el;
      if (cur && isFavOn(cur)) {
        if (!seenOn) {
          seenOn = true;
          await sleep(1200);
          continue;
        }
        confirmed = true;
        break;
      }
      if (seenOn) seenOn = false;
    }
    if (confirmed) return { status: 'ok', detail: 'favorite berhasil' };
    return { status: 'unconfirmed', detail: seenOn ? 'status favorite berubah tetapi belum stabil' : 'status favorite belum terlihat' };
  }

  async function ttComment(p) {
    const text = p.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    await waitFor(() => document.querySelector('video, [data-e2e="comment-icon"], [data-e2e="browse-comment-icon"]'), 14000);
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const findEditor = () => {
      const sels = [
        '[data-e2e="comment-input"] [contenteditable="true"]',
        '[data-e2e="comment-input"] .public-DraftEditor-content',
        '[data-e2e="comment-input"] [role="textbox"]',
        '[contenteditable="true"][data-e2e="comment-input"]',
        '[data-e2e="comment-text"] [contenteditable="true"]',
        '.public-DraftEditor-content[contenteditable="true"]',
      ];
      for (const sel of sels) {
        const el = visibleAll(sel)[0];
        if (el) return el;
      }
      return null;
    };
    let editor = findEditor();
    for (let round = 0; round < 3 && !editor; round++) {
      const icons = visibleAll('[data-e2e="comment-icon"], [data-e2e="browse-comment-icon"], [data-e2e="comment-button"]');
      icons.sort((a, b) => {
        const sa = attr(a, 'data-e2e') === 'comment-icon' ? 0 : 1;
        const sb = attr(b, 'data-e2e') === 'comment-icon' ? 0 : 1;
        return sa - sb || b.getBoundingClientRect().width - a.getBoundingClientRect().width;
      });
      if (icons.length === 0) break;
      for (const icon of icons.slice(0, 3)) {
        const clickable = icon.closest('button, [role="button"]') || icon;
        clickEl(clickable);
        editor = await waitFor(findEditor, 5000, 250);
        if (editor) break;
        await sleep(500);
      }
    }
    if (!editor) {
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'kolom komentar TikTok tidak ditemukan' };
    }
    await sleep(350);
    let filled = await fillText(editor, text);
    if (!filled) {
      const fresh = findEditor() || editor;
      filled = await fillText(fresh, text);
      if (filled) editor = fresh;
    }
    if (!filled) return { status: 'failed', detail: 'gagal mengisi komentar TikTok (editor Draft.js)' };
    await sleep(450);

    const snippet = norm(text).slice(0, 28);
    const accountKey = String(p.account || '').trim().replace(/^@+/, '').toLowerCase();
    const editorScope = '[data-e2e="comment-input"], [data-e2e="comment-text"], textarea, input, [contenteditable="true"]';
    const inEditor = (el) => !!(el && el.closest && el.closest(editorScope));
    const commentRowOf = (el) => (el && el.closest && el.closest('div[class*="DivCommentItemWrapper" i], [data-e2e="comment-item"], [data-e2e="comment-list-item"], li')) || el;
    const rowBelongsToAccount = (row) => {
      if (!accountKey || !row || !row.querySelectorAll) return true;
      const links = [...row.querySelectorAll('a[href^="/@"], a[href*="tiktok.com/@"]')]
        .map(a => String(a.getAttribute('href') || '').toLowerCase());
      if (links.length === 0) return true; // DOM tanpa tautan author: jangan memblokir false-negative
      const want = '/@' + accountKey;
      return links.some(h => h.includes(want + '/') || h.endsWith(want) || h.includes(want + '?'));
    };
    const findPostedComment = () => {
      // 1) Konten komentar resmi TikTok dan pastikan berasal dari akun yang dipakai (bukan komentar user lain dengan teks sama).
      const official = visibleAll('[data-e2e="comment-level-1"]').filter(el => {
        if (inEditor(el)) return false;
        if (!norm(el.innerText || '').includes(snippet)) return false;
        return rowBelongsToAccount(commentRowOf(el));
      });
      if (official.length) {
        official.sort((a, b) => {
          const ra = commentRowOf(a).getBoundingClientRect(), rb = commentRowOf(b).getBoundingClientRect();
          return (ra.top - rb.top) || (ra.left - rb.left);
        });
        return official[0];
      }
      // 2) Fallback variasi DOM: hanya di dalam wadah komentar, bukan editor/placeholder.
      const candidates = visibleAll('[data-e2e*="comment" i] p, [data-e2e*="comment" i] span, [data-e2e*="comment" i] div, div[class*="DivCommentItemWrapper" i] p, div[class*="DivCommentItemWrapper" i] span').filter(el => {
        if (el.children.length > 2) return false;
        if (inEditor(el)) return false;
        if (!norm(el.innerText || '').includes(snippet)) return false;
        return rowBelongsToAccount(commentRowOf(el));
      });
      if (!candidates.length) return null;
      candidates.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      return candidates[0];
    };
    const confirmStableComment = async () => {
      const first = findPostedComment();
      if (!first) return null;
      await sleep(1800);
      return findPostedComment();
    };

    const findPostBtn = () => {
      const direct = visibleAll('[data-e2e="comment-post"]').find(b => !isDisabled(b));
      if (direct) return direct;
      return visibleAll('button, [role="button"]').find(b => {
        if (isDisabled(b) || b.closest('[data-e2e="comment-input"]')) return false;
        return /^(post|posting|kirim|send)$/i.test(plainText(b));
      }) || null;
    };
    let postBtn = await waitFor(findPostBtn, 3000, 200);
    if (!postBtn) {
      // Kadang state Draft.js belum sinkron; isi ulang dengan paste lalu tunggu tombol aktif.
      const fresh = findEditor();
      if (fresh) {
        await fillText(fresh, text);
        await sleep(450);
      }
      postBtn = await waitFor(findPostBtn, 2500, 200);
    }
    if (!postBtn) return { status: 'failed', detail: 'tombol kirim komentar TikTok tidak ditemukan/aktif' };
    try { postBtn.click(); } catch {}

    let editorCleared = false;
    let sawOptimistic = false;
    for (let i = 0; i < 34; i++) {
      await sleep(400);
      if (ttLoginWall()) return { status: 'needs_login' };
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (findPostedComment()) sawOptimistic = true;
      const stable = await confirmStableComment();
      if (stable) {
        const container = commentRowOf(stable);
        scrollIntoViewSafe(container, 'center');
        await sleep(350);
        return { status: 'ok', detail: 'komentar terkirim' };
      }
      const edNow = findEditor();
      if (!edNow || !norm(edNow.innerText || '').includes(snippet)) editorCleared = true;
      if (editorCleared && i >= 7) break;
    }
    // Editor kosong setelah tombol Post diklik: jangan langsung anggap sukses —
    // komentar bisa ditahan/ditinjau atau baru muncul belakangan. Tunggu & cek elemen komentar dulu.
    if (editorCleared) {
      for (let i = 0; i < 8; i++) {
        if (findPostedComment()) sawOptimistic = true;
        const stable = await confirmStableComment();
        if (stable) {
          const container = commentRowOf(stable);
          scrollIntoViewSafe(container, 'center');
          await sleep(350);
          return { status: 'ok', detail: 'komentar terkirim' };
        }
        await sleep(650);
      }
      const panel = document.querySelector('[data-e2e="comment-input"]')?.closest('div[class*="comment" i]') || document.querySelector('[data-e2e="comment-input"]')?.parentElement;
      if (panel) scrollIntoViewSafe(panel, 'center');
      return { status: 'unconfirmed', detail: sawOptimistic
        ? 'komentar sempat muncul lalu hilang dari daftar (kemungkinan ditahan/moderasi TikTok)'
        : 'komentar tidak tampil di daftar setelah dikirim (kemungkinan ditahan TikTok)' };
    }
    return { status: 'unconfirmed', detail: 'komentar belum terlihat di daftar' };
  }

  function ttShareButton() {
    const byE2e = ttFindClickable(['share-icon', 'browse-share-icon', 'share-button', 'share-btn']);
    if (byE2e) return byE2e;
    const btn = visibleAll('button, [role="button"]').find(b => {
      if (!b || b.closest('[role="dialog"]')) return false;
      const txt = plainText(b);
      const aria = ariaText(b);
      if (/^(share|bagikan)$/i.test(txt)) return true;
      return /^(share|bagikan)( this video| video| post| profile| account)?$/i.test(aria);
    });
    return btn ? { el: btn, clickable: btn } : null;
  }

  async function ttShare() {
    await waitFor(() => document.querySelector('video, [data-e2e="share-icon"], [data-e2e="browse-share-icon"], [data-e2e="share-button"], [data-e2e="share-btn"]'), 14000);
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const found = await waitFor(() => ttShareButton(), 9000);
    if (!found) {
      if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
      if (ttLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: `tombol Share TikTok tidak ditemukan di halaman ${String(location.pathname || '').slice(0, 60)}` };
    }
    clickEl(found.clickable);
    const menu = await waitFor(() => findShareMenu() || visibleAll('[role="dialog"]').find(d => /share to|copy|embed|bagikan/i.test((d.innerText || '').slice(0, 900))), 5000, 250);
    if (menu) {
      await sleep(500);
      return { status: 'ok', detail: 'menu share TikTok terbuka' };
    }
    const confirm = await waitFor(() => /link copied|tautan disalin|\bcopied\b|\bdisalin\b/i.test(document.body.innerText || '') ? true : null, 2000, 250);
    if (confirm) return { status: 'ok', detail: 'konfirmasi copy link TikTok terlihat' };
    if (ttLoginWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: 'menu share TikTok tidak muncul' };
  }

  async function ttRepost() {
    await waitFor(() => document.querySelector('video, [data-e2e="share-icon"]'), 14000);
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const found = await waitFor(() => ttFindClickable(['share-icon', 'browse-share-icon']), 8000);
    if (!found) return { status: 'not_found', detail: 'tombol Share TikTok tidak ditemukan' };
    clickEl(found.clickable);
    const repostBtn = await waitFor(() => visibleAll('button, [role="button"], div, span')
      .find(el => /^(repost|reposting|bagikan ulang)$/i.test(plainText(el) + ' ' + ariaText(el))), 5000);
    if (!repostBtn) return { status: 'not_found', detail: 'tombol Repost TikTok tidak ditemukan' };
    clickEl(repostBtn);
    await sleep(1200);
    return { status: 'ok', detail: 'repost diklik' };
  }

  async function ttView(p) {
    if (ttHasCaptcha()) return { status: 'needs_manual', detail: 'captcha TikTok muncul — selesaikan verifikasi slider di tab TikTok' };
    if (ttLoginWall()) return { status: 'needs_login' };
    const waitSeconds = Math.max(3, Math.min(90, Number(p.waitSeconds) || 15));
    await waitFor(() => document.querySelector('video, [data-e2e="browse-video"]'), 14000);
    try {
      const vid = document.querySelector('video');
      if (vid && vid.paused) await vid.play().catch(() => {});
    } catch {}
    await sleep(waitSeconds * 1000);
    return { status: 'ok', detail: `menonton video ${waitSeconds} detik` };
  }

  async function tiktokHandler(p) {
    if (!/(^|\.)tiktok\.com$/i.test(location.hostname)) {
      return { status: 'not_found', detail: `link task bukan halaman TikTok (${location.hostname})` };
    }
    switch (p.kind) {
      case 'follow': return ttFollow(p);
      case 'like': return ttLike(p);
      case 'favorite': case 'save': return ttFavorite(p);
      case 'comment': return ttComment(p);
      case 'share': return ttShare(p);
      case 'repost': case 'retweet': return ttRepost();
      case 'view': case 'play': return ttView(p);
      default: return genericAction(p);
    }
  }

  // ── TELEGRAM (web.telegram.org) ───────────────────────────────────────────
  function tgPageState() {
    const appEl = document.querySelector('.chat-list, .messages-container, .MessageList, .composer, [contenteditable="true"], .ChatInfo, .chat-info, .MiddleColumn');
    const loginEl = visibleAll('.Login, .auth-form, [class*="Login" i]').length > 0;
    if (loginEl) return 'login';
    if (appEl) return 'app';
    const txt = norm((document.body.innerText || '').slice(0, 2000));
    if (/log in to telegram|qr code|open telegram on your phone|add device/i.test(txt)) return 'login';
    return 'unknown';
  }

  async function tgJoin() {
    const st = await waitFor(() => { const s = tgPageState(); return s === 'login' || s === 'app' ? s : null; }, 15000, 400);
    if (st === 'login') return { status: 'needs_login' };
    // Kadang Telegram web menampilkan popup "Open in app / Open Telegram" / konfirmasi lebih dulu.
    await autoHandlePopups(2, true);
    const findJoin = () => visibleAll('button, [role="button"], a, [class*="Button"], [class*="button"]').find(b => {
      if (isDisabled(b)) return false;
      const t = plainText(b) || ariaText(b);
      if (/^(open in app|open telegram|open in telegram|download|unduh|buka di aplikasi)\b/.test(t)) return false;
      return /^(join|join channel|join group|join chat|gabung|gabung channel|gabung grup|bergabung)$/.test(t)
        || /^join\b.*(channel|group|chat)/.test(t)
        || /^(request to join(\s+(channel|group|chat))?|join request|send request|request|minta bergabung)$/.test(t);
    });
    const joinedSignal = () => !!document.querySelector('.composer, [contenteditable="true"]')
      || visibleAll('button, [role="button"]').some(b => /^(mute|unmute|leave|leave channel|leave group|bisukan|keluar)$/i.test((plainText(b) || ariaText(b)).trim()));
    let joinBtn = null;
    for (let i = 0; i < 45; i++) {
      const s = tgPageState();
      if (s === 'login') return { status: 'needs_login' };
      joinBtn = findJoin();
      if (joinBtn) break;
      if (i >= 12 && s === 'app' && joinedSignal()) return { status: 'already', detail: 'sudah bergabung' };
      await sleep(400);
    }
    if (!joinBtn) {
      if (tgPageState() === 'login') return { status: 'needs_login' };
      const chatOpen = !!document.querySelector('.composer, [contenteditable="true"], .ChatInfo, .chat-info');
      if (chatOpen) return { status: 'already', detail: 'sudah bergabung' };
      if (isBlockingLoginPopup()) return { status: 'needs_login', detail: 'popup login Telegram muncul' };
      return { status: 'not_found', detail: 'tombol Join tidak ditemukan (chat Telegram belum terbuka?)' };
    }
    clickEl(joinBtn);
    let ok = false;
    let confirmClicked = 0;
    for (let i = 0; i < 34; i++) {
      await sleep(400);
      if (tgPageState() === 'login') return { status: 'needs_login' };
      const stillJoin = findJoin();
      if (!stillJoin && (joinedSignal() || i >= 4)) { ok = true; break; }
      if (stillJoin && confirmClicked < 3 && i >= 2) {
        const confirmBtn = visibleAll('[role="dialog"] button, .popup button, .Popup button, .Modal button, .modal button, [class*="confirm" i] button, [class*="Popup" i] button, [class*="Modal" i] button, [class*="Dialog" i] button')
          .find(b => !isDisabled(b) && /^(join|join channel|join group|join chat|confirm|yes|ok|gabung|ya|request|send request|kirim permintaan|bergabung)$/i.test((plainText(b) || ariaText(b)).trim()));
        if (confirmBtn) { clickEl(confirmBtn); confirmClicked++; await sleep(600); continue; }
      }
    }
    await sleep(700);
    if (ok) return { status: 'ok', detail: 'join channel/group berhasil' };
    if (tgPageState() === 'login') return { status: 'needs_login' };
    if (!findJoin() && joinedSignal()) return { status: 'ok', detail: 'join channel/group berhasil' };
    return { status: 'unconfirmed', detail: 'tombol Join masih terlihat' };
  }

  async function tgBotStart() {
    const st = await waitFor(() => { const s = tgPageState(); return s === 'login' || s === 'app' ? s : null; }, 15000, 400);
    if (st === 'login') return { status: 'needs_login' };
    await autoHandlePopups(2, true);
    const findStart = () => visibleAll('button, [role="button"], a')
      .find(b => !isDisabled(b) && /^(start|mulai|start bot|restart bot)$/i.test((plainText(b) || ariaText(b)).trim()));
    const startBtn = await waitFor(findStart, 8000);
    if (!startBtn) {
      if (document.querySelector('.composer, [contenteditable="true"]')) return { status: 'already', detail: 'bot sudah dimulai' };
      return { status: 'not_found', detail: 'tombol Start bot tidak ditemukan' };
    }
    clickEl(startBtn);
    let ok = false;
    let confirmClicked = 0;
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      if (tgPageState() === 'login') return { status: 'needs_login' };
      if (document.querySelector('.composer, [contenteditable="true"]')) { ok = true; break; }
      if (confirmClicked < 2 && i >= 2) {
        const confirmBtn = visibleAll('[role="dialog"] button, .popup button, .Popup button, .Modal button, .modal button, [class*="confirm" i] button, [class*="Popup" i] button, [class*="Modal" i] button, [class*="Dialog" i] button')
          .find(b => !isDisabled(b) && /^(start|start bot|confirm|yes|ok|mulai|ya|lanjut|continue)$/i.test((plainText(b) || ariaText(b)).trim()));
        if (confirmBtn) { clickEl(confirmBtn); confirmClicked++; await sleep(500); continue; }
      }
    }
    if (ok) return { status: 'ok', detail: 'bot di-start' };
    // Sebagian bot langsung membuka chat tanpa composer terdeteksi; tombol Start hilang = dianggap berhasil.
    if (!findStart()) return { status: 'ok', detail: 'bot di-start (tombol Start hilang)' };
    return { status: 'unconfirmed', detail: 'tombol Start masih terlihat' };
  }

  async function tgView(p) {
    await sleep(1200);
    if (tgPageState() === 'login') return { status: 'needs_login' };
    const waitSeconds = Math.max(2, Math.min(180, Number(p.waitSeconds) || 6));
    await sleep(waitSeconds * 1000);
    return { status: 'ok', detail: `halaman Telegram dibuka ${waitSeconds} detik` };
  }

  async function telegramHandler(p) {
    switch (p.kind) {
      case 'join': return tgJoin();
      case 'bot_start': return tgBotStart();
      case 'view': return tgView(p);
      default: return genericAction(p);
    }
  }

  // ── GITHUB ────────────────────────────────────────────────────────────────
  function ghUserLogin() {
    const meta = document.querySelector('meta[name="user-login"]');
    if (meta && meta.content) return meta.content;
    const oct = document.querySelector('meta[name="octolytics-dimension-user_login"]');
    if (oct && oct.content) return oct.content;
    if (document.querySelector('button[aria-label*="Open user navigation menu" i], summary[aria-label*="Open user navigation menu" i], img.avatar-user')) return 'session';
    return '';
  }

  const GH_NON_REPO_SEGMENTS = new Set(['followers', 'following', 'repositories', 'projects', 'packages', 'stars', 'sponsors', 'tab', 'watching', 'gists', 'achievements', 'pulls', 'issues', 'discussions', 'codespaces', 'dotfiles', 'marketplace', 'settings']);
  const GH_RESERVED_TOP = new Set(['settings', 'notifications', 'explore', 'marketplace', 'pulls', 'issues', 'codespaces', 'sponsors', 'topics', 'trending', 'collections', 'events', 'login', 'signup', 'join', 'new', 'organizations', 'search', 'dashboard', 'account', 'sessions', 'features', 'enterprise', 'pricing', 'security', 'about', 'apps', 'team', 'solutions', 'resources', 'site', 'contact']);

  // Kenali jenis halaman GitHub dari URL: repo (owner/repo), profil (owner), atau lainnya.
  function ghPageContext() {
    const segs = location.pathname.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } });
    if (!segs.length) return { type: 'other' };
    const first = segs[0].toLowerCase();
    if (first === 'orgs' && segs.length >= 2) return { type: 'profile', user: segs[1], org: true };
    if (first === 'users' && segs.length >= 2) return { type: 'profile', user: segs[1] };
    if (GH_RESERVED_TOP.has(first)) return { type: 'other' };
    if (segs.length === 1) return { type: 'profile', user: segs[0] };
    return { type: 'repo', owner: segs[0], repo: segs[1].replace(/\.git$/i, '') };
  }

  // Kumpulkan kandidat repo publik milik seorang user/org dari DOM (tab Repositories, repo pinned, dll.).
  // Urutan: non-fork & non-archive dulu, lalu archive, lalu fork.
  function ghRepoCandidates(user, doc = document) {
    const uname = String(user || '').trim().toLowerCase();
    if (!uname) return [];
    const seen = new Set();
    const good = [], archived = [], forks = [];
    const consider = (raw, isFork, isArchived) => {
      const r = String(raw || '').replace(/\.git$/i, '').trim();
      if (!r) return;
      const key = r.toLowerCase();
      if (seen.has(key) || GH_NON_REPO_SEGMENTS.has(key)) return;
      seen.add(key);
      const item = { owner: user, repo: r };
      if (isFork) forks.push(item);
      else if (isArchived) archived.push(item);
      else good.push(item);
    };
    try {
      const items = Array.from(doc.querySelectorAll('#user-repositories-list li, #org-repositories li, [data-testid="repositories-list"] li, [data-testid="org-repositories-list"] li, .repo-list li, li[itemprop="owns"]'));
      for (const li of items) {
        const a = li.querySelector('a[itemprop="name codeRepository"], h3 a[href], a[href]');
        if (!a) continue;
        const m = String(attr(a, 'href')).match(/^\/([^/?#]+)\/([^/?#]+)\/?$/);
        if (!m || m[1].toLowerCase() !== uname) continue;
        const txt = norm(li.textContent || '');
        const isFork = li.classList.contains('fork') || /\bforked from\b/.test(txt) || !!li.querySelector('.octicon-repo-forked, [class*="forked" i]');
        const isArchived = /\b(public archive|archived)\b/.test(txt);
        consider(m[2], isFork, isArchived);
      }
      if (!good.length && !archived.length && !forks.length) {
        const root = doc.querySelector('main') || doc;
        for (const a of Array.from(root.querySelectorAll('a[href]'))) {
          const href = attr(a, 'href');
          if (!href || /[?#]/.test(href)) continue;
          const m = String(href).match(/^\/([^/]+)\/([^/]+)\/?$/);
          if (!m || m[1].toLowerCase() !== uname) continue;
          const li = a.closest ? a.closest('li') : null;
          const wrapTxt = norm((li ? li.textContent : '') || '');
          const isFork = !!a.closest('.fork') || /\bforked from\b/.test(wrapTxt);
          consider(m[2], isFork, false);
        }
      }
    } catch {}
    return good.concat(archived, forks);
  }

  // Deteksi dari HTML halaman repo apakah repo sudah di-star akun yang login.
  function ghDocRepoStarred(doc) {
    try {
      if (doc.querySelector('form[action$="/unstar"]')) return true;
      if (Array.from(doc.querySelectorAll('form[action*="/star"]')).some(f => /\/unstar\/?$/i.test(attr(f, 'action')))) return true;
      const btn = doc.querySelector('[data-testid="star-button"]');
      if (btn && (attr(btn, 'aria-pressed') === 'true' || /\b(starred|unstar)\b/i.test(`${btn.textContent || ''} ${attr(btn, 'aria-label')}`))) return true;
    } catch {}
    return false;
  }

  // Pilih 1 repo dari profil untuk di-star: coba dari DOM dulu, lalu fetch tab Repositories.
  async function ghPickRepoForStar(user, isOrg) {
    let cands = ghRepoCandidates(user, document);
    if (!cands.length) {
      const listUrls = isOrg
        ? [`https://github.com/orgs/${encodeURIComponent(user)}/repositories`, `https://github.com/${encodeURIComponent(user)}?tab=repositories`]
        : [`https://github.com/${encodeURIComponent(user)}?tab=repositories`];
      for (const url of listUrls) {
        try {
          const res = await fetch(url, { credentials: 'include', cache: 'no-store', headers: { 'Accept': 'text/html' } });
          if (!res.ok) continue;
          const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
          cands = ghRepoCandidates(user, doc);
          if (cands.length) break;
        } catch {}
      }
    }
    if (!cands.length) return { none: true };
    // Utamakan repo yang belum di-star (cek maks 4 halaman repo via fetch).
    let chosen = cands[0];
    for (let i = 0; i < cands.length && i < 4; i++) {
      const c = cands[i];
      chosen = c;
      try {
        const r = await fetch(`https://github.com/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`, { credentials: 'include', cache: 'no-store', headers: { 'Accept': 'text/html' } });
        if (!r.ok) continue;
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
        if (!ghDocRepoStarred(doc)) break;
      } catch { break; }
    }
    return chosen;
  }

  async function ghStar(p) {
    await waitFor(() => document.querySelector('#repository-container-header, main, [data-testid="star-button"], #user-repositories-list'), 12000);
    await sleep(350);
    const page = ghPageContext();
    if (page.type === 'profile') {
      // Link task hanya mengarah ke profil: pilih 1 repo milik profil itu, lalu minta SW membuka halaman repo-nya.
      if (!ghUserLogin()) return { status: 'needs_login' };
      const picked = await ghPickRepoForStar(page.user, !!page.org);
      if (picked && picked.none) {
        const onRepoTab = /[?&]tab=repositories\b/i.test(location.search) || (page.org && /\/repositories\/?$/i.test(location.pathname));
        if (!onRepoTab && !page.org) {
          // Daftar repo belum ada di DOM & fetch gagal: buka tab Repositories dulu lewat SW.
          return { status: 'navigate', navigateUrl: `https://github.com/${encodeURIComponent(page.user)}?tab=repositories`, detail: `membuka daftar repositori ${page.user}` };
        }
        return { status: 'not_found', detail: `tidak ada repositori publik ditemukan di profil ${page.user}` };
      }
      const repoUrl = `https://github.com/${encodeURIComponent(picked.owner)}/${encodeURIComponent(picked.repo)}`;
      return { status: 'navigate', navigateUrl: repoUrl, detail: `memilih repo ${picked.owner}/${picked.repo} untuk di-star` };
    }
    const head = document.querySelector('#repository-container-header') || document.querySelector('main') || document.body;
    const findState = () => visibleAll('button, a, [role="button"]', head).find(el => {
      const t = `${plainText(el)} ${ariaText(el)}`.trim();
      return /\b(starred|unstar|unstar this repository)\b/i.test(t)
        || (el.getAttribute('aria-pressed') === 'true' && /\bstar\b/i.test(t));
    });
    if (findState()) { scrollIntoViewSafe(findState(), 'center'); return { status: 'already', detail: 'repo sudah di-star' }; }
    if (!ghUserLogin()) return { status: 'needs_login' };
    const findBtn = () => {
      const byTestId = visibleAll('[data-testid="star-button"]', head)[0];
      if (byTestId) return byTestId;
      const byId = document.querySelector('#repo-stars-counter-star');
      if (byId && isVisible(byId)) return byId;
      return visibleAll('button, a, [role="button"]', head).find(el => {
        const txt = plainText(el);
        const aria = ariaText(el);
        if (/unstar|starred/i.test(`${txt} ${aria}`)) return false;
        return /^star(\b|\d|\s|$)/i.test(txt) || /^star\b/i.test(aria);
      });
    };
    const btn = await waitFor(findBtn, 6000);
    if (!btn) return { status: 'not_found', detail: 'tombol Star GitHub tidak ditemukan' };
    clickEl(btn, false);
    const ok = await waitFor(() => {
      const st = findState();
      if (st) { scrollIntoViewSafe(st, 'center'); return true; }
      const b = visibleAll('[data-testid="star-button"]', head)[0] || findBtn();
      return b && /unstar|starred/i.test(`${plainText(b)} ${ariaText(b)}`) ? b : null;
    }, 6500, 300);
    if (ok) return { status: 'ok', detail: 'star berhasil' };
    if (p.apiCheck) return { status: 'ok', detail: 'star diklik (verifikasi API)' };
    return { status: 'unconfirmed', detail: 'status star belum berubah' };
  }

  async function ghFollow(p) {
    await waitFor(() => document.querySelector('main, [data-login], form[action*="/users/"]'), 10000);
    if (!ghUserLogin()) return { status: 'needs_login' };
    const main = document.querySelector('main') || document.body;
    const sel = 'button, a, [role="button"], input[type="submit"], input[type="button"]';
    const ghLabel = (el) => norm(`${el.value || ''} ${plainText(el)} ${ariaText(el)} ${attr(el, 'title')}`.trim());
    // Tombol Follow/Unfollow GitHub berupa <input type="submit" value="Follow"> (bisa tertukar dengan
    // form tersembunyi), jadi hanya elemen terlihat yang dihitung & label diambil dari value + aria.
    const findState = () => visibleAll(sel, main).find(el => {
      if (isDisabled(el)) return false;
      const t = ghLabel(el);
      return /^(unfollow|following)\b/.test(t) || /\bunfollow\b/.test(t);
    });
    if (findState()) return { status: 'already', detail: 'sudah follow' };
    const btn = await waitFor(() => visibleAll(sel, main).find(el => {
      if (isDisabled(el)) return false;
      const t = ghLabel(el);
      if (/^(unfollow|following|sponsor|block|report)\b/.test(t)) return false;
      return /^follow(\s|$)/.test(t);
    }), 6000);
    if (!btn) return { status: 'not_found', detail: 'tombol Follow GitHub tidak ditemukan' };
    clickEl(btn, false);
    const ok = await waitFor(() => findState(), 7000, 300);
    if (ok) { scrollIntoViewSafe(ok, 'center'); return { status: 'ok', detail: 'follow berhasil' }; }
    if (p.apiCheck) return { status: 'ok', detail: 'follow diklik (verifikasi API)' };
    return { status: 'unconfirmed', detail: 'status follow belum berubah' };
  }

  async function ghFork(p) {
    await waitFor(() => document.querySelector('#repository-container-header, main'), 12000);
    const login = ghUserLogin();
    if (!login || login === 'session') {
      // coba ambil dari meta lain; kalau tidak ada, minta login
      if (!document.querySelector('meta[name="user-login"], meta[name="octolytics-dimension-user_login"]')) return { status: 'needs_login' };
    }
    const userLogin = (document.querySelector('meta[name="user-login"]')?.content || document.querySelector('meta[name="octolytics-dimension-user_login"]')?.content || login || '').trim();
    const m = location.pathname.match(/^\/([^/]+)\/([^/]+)/);
    if (!m) return { status: 'failed', detail: 'bukan halaman repository GitHub' };
    const owner = m[1], repo = m[2];
    if (userLogin && userLogin.toLowerCase() !== owner.toLowerCase()) {
      const forkUrl = `https://github.com/${userLogin}/${repo}`;
      const exists = async () => { try { const r = await fetch(forkUrl, { credentials: 'include', cache: 'no-store' }); return r.ok; } catch { return false; } };
      if (await exists()) return { status: 'already', detail: 'fork sudah ada' };
      let token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
      try {
        const fp = await fetch(`${location.origin}/${owner}/${repo}/fork`, { credentials: 'include', cache: 'no-store' });
        const html = await fp.text();
        const tm = html.match(/name="authenticity_token" value="([^"]+)"/) || html.match(/name="csrf-token" content="([^"]+)"/);
        if (tm) token = tm[1];
      } catch {}
      if (!token) return { status: 'failed', detail: 'token CSRF fork tidak ditemukan' };
      try {
        const body = new URLSearchParams();
        body.append('authenticity_token', token);
        const res = await fetch(`${location.origin}/${owner}/${repo}/fork`, {
          method: 'POST', credentials: 'include', redirect: 'follow',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'text/html' },
          body: body.toString(),
        });
        const ok = await waitFor(exists, 25000, 1200);
        if (ok) return { status: 'ok', detail: 'fork dibuat' };
        return p.apiCheck ? { status: 'ok', detail: `fork dikirim (HTTP ${res.status})` } : { status: 'unconfirmed', detail: `fork belum terdeteksi (HTTP ${res.status})` };
      } catch (e) {
        return { status: 'failed', detail: e.message || String(e) };
      }
    }
    return { status: 'failed', detail: 'tidak bisa menentukan akun GitHub login' };
  }

  async function ghComment(p) {
    const text = p.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    await waitFor(() => document.querySelector('main'), 10000);
    if (!ghUserLogin() || /sign in to comment/i.test(document.body.innerText || '')) return { status: 'needs_login' };
    const box = await waitFor(() => visibleAll('textarea[name="comment[body]"], #new_comment_field, textarea').find(el => /comment|komentar/i.test(`${attr(el, 'placeholder')} ${attr(el, 'name')}`)), 6000);
    if (!box) return { status: 'not_found', detail: 'kolom komentar GitHub tidak ditemukan' };
    scrollIntoViewSafe(box, 'center');
    const filled = await fillText(box, text);
    if (!filled) return { status: 'failed', detail: 'gagal mengisi komentar GitHub' };
    const form = box.closest('form') || document;
    const submit = await waitFor(() => visibleAll('button[type="submit"], button', form).find(b => !isDisabled(b) && /^comment$|^komentar$|^comment & (open|close)/i.test(plainText(b))), 4000);
    if (!submit) return { status: 'failed', detail: 'tombol kirim komentar GitHub tidak ditemukan' };
    clickEl(submit, false);
    const snippet = norm(text).slice(0, 36);
    const ok = await waitFor(() => visibleAll('.comment-body, .markdown-body, td.comment-body').find(el => norm(el.innerText || '').includes(snippet)), 9000, 400);
    if (ok) { scrollIntoViewSafe(ok, 'center'); return { status: 'ok', detail: 'komentar terkirim' }; }
    return { status: 'unconfirmed', detail: 'komentar belum terlihat di daftar' };
  }

  async function githubHandler(p) {
    switch (p.kind) {
      case 'star': return ghStar(p);
      case 'fork': return ghFork(p);
      case 'follow': return ghFollow(p);
      case 'comment': return ghComment(p);
      case 'view': await sleep(3000); return { status: 'ok', detail: 'halaman GitHub dibuka' };
      default: return genericAction(p);
    }
  }

  // ── X / TWITTER ───────────────────────────────────────────────────────────
  function twLoggedIn() {
    return !!document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"], [data-testid="AppTabBar_Profile_Link"], a[aria-label="Profile"]');
  }

  function twPrimary() {
    return document.querySelector('[data-testid="primaryColumn"]') || document.querySelector('main') || document.body;
  }

  // UI X (2026) menghapus data-testid; tombol interaksi dikenali dari aria-label + ikon.
  function twTopButtons(scope) {
    const root = scope || twPrimary();
    return visibleAll('button, [role="button"]', root).map(el => {
      const r = el.getBoundingClientRect();
      return { el, aria: ariaText(el), text: plainText(el), pressed: attr(el, 'aria-pressed') === 'true', top: r.top, left: r.left };
    }).sort((a, b) => (a.top - b.top) || (a.left - b.left));
  }

  async function twView(p) {
    const waitSeconds = Math.max(2, Math.min(900, Number(p.waitSeconds) || 8));
    const longWatch = waitSeconds >= 30; // mis. FoxiGrow "X Live Broadcast View (5 minutes)"
    try { window.scrollTo(0, 0); } catch {}
    const pickVideo = () => {
      const vids = visibleAll('video');
      return vids.find(x => x && (x.offsetWidth > 100 || x.offsetHeight > 70)) || vids[0] || null;
    };
    const tryPlay = async (v) => {
      if (!v) return false;
      try {
        if (v.paused) {
          try { await v.play(); } catch { try { v.muted = true; await v.play(); } catch {} }
        }
      } catch {}
      return !v.paused;
    };
    const clickPlayButton = () => {
      const b = visibleAll('button, [role="button"]').find(el => {
        if (isDisabled(el)) return false;
        const t = `${plainText(el)} ${ariaText(el)}`.trim();
        return /^(play|putar|mainkan|play video|putar video|watch|tonton|watch live)$/i.test(t) || /play video|putar video|watch live/i.test(ariaText(el));
      });
      if (b) { try { clickEl(b, false); } catch {} return true; }
      return false;
    };
    let vid = pickVideo();
    if (!vid) {
      clickPlayButton();
      vid = await waitFor(pickVideo, longWatch ? 18000 : 5000, 400);
    }
    if (vid) {
      try { scrollIntoViewSafe(vid, 'center'); } catch {}
      await tryPlay(vid);
      await sleep(1300);
      if (vid.paused) { clickPlayButton(); await sleep(600); await tryPlay(vid); await sleep(1200); }
      if (vid.paused) { try { clickEl(vid, false); } catch {} await sleep(900); await tryPlay(vid); }
      if (longWatch) {
        const t0 = vid.currentTime;
        await sleep(2000);
        if (vid.paused || (vid.readyState < 2 && Math.abs(vid.currentTime - t0) < 0.05)) {
          clickPlayButton();
          await sleep(600);
          await tryPlay(vid);
          await sleep(1500);
        }
      }
    }
    if (longWatch) {
      if (!vid || (vid.paused && vid.readyState < 2)) {
        return { status: 'failed', detail: 'video live X tidak ditemukan/tidak bisa diputar' };
      }
      const endAt = Date.now() + waitSeconds * 1000;
      while (Date.now() < endAt) {
        if (vid.paused) await tryPlay(vid);
        await sleep(Math.min(4000, Math.max(250, endAt - Date.now())));
      }
      return { status: 'ok', detail: `menonton video X ${waitSeconds} detik` };
    }
    await sleep(waitSeconds * 1000);
    return { status: 'ok', detail: `halaman X ditonton ${waitSeconds} detik` };
  }

  async function twFollow(p) {
    await waitFor(() => document.querySelector('[data-testid="primaryColumn"], main'), 12000);
    if (!twLoggedIn() && /\/i\/flow\/login|\/login/.test(location.pathname)) return { status: 'needs_login' };
    const scope = twPrimary();
    const findUnfollow = () => visibleAll('[data-testid$="-unfollow"]', scope)[0]
      || twTopButtons(scope).find(x => x.text === 'following' || /^following\b/.test(x.aria) || /^unfollow\b/.test(x.aria) || /following @/.test(x.aria))?.el || null;
    if (findUnfollow()) return { status: 'already', detail: 'sudah follow' };
    const btn = await waitFor(() => visibleAll('[data-testid$="-follow"]', scope)[0]
      || twTopButtons(scope).find(x => /^follow\s+@/.test(x.aria) || (x.text === 'follow' && !/followers|following/.test(x.aria)))?.el, 8000);
    if (!btn) return { status: notLoggedIn() ? 'needs_login' : 'not_found', detail: 'tombol Follow X tidak ditemukan' };
    clickEl(btn, false);
    const ok = await waitFor(() => findUnfollow(), 6000, 300);
    if (ok) return { status: 'ok', detail: 'follow berhasil' };
    if (notLoggedIn()) return { status: 'needs_login' };
    if (p.apiCheck) return { status: 'ok', detail: 'follow diklik' };
    return { status: 'unconfirmed', detail: 'status follow belum berubah' };
  }

  function notLoggedIn() {
    if (/^\/(i\/flow\/login|login|signup)/i.test(location.pathname) && !twLoggedIn()) return true;
    const txt = norm((document.body.innerText || '').slice(0, 1800));
    return /sign in to x|join x today|sign in to continue|log in to x/i.test(txt) && !twLoggedIn();
  }

  // Ambil artikel tweet utama (bukan balasan/tweet lain di bawahnya) berdasarkan ID status di URL.
  function twFocalArticle(scope) {
    const root = scope || twPrimary();
    const arts = visibleAll('article', root);
    if (!arts.length) return null;
    const m = /\/status\/(\d+)/.exec(String(location.pathname || '')) || /\/status\/(\d+)/.exec(String(location.href || ''));
    const id = m ? m[1] : '';
    if (id) {
      const focal = arts.find(a => {
        const links = a.querySelectorAll('a[href*="/status/"]');
        for (const l of links) if (String(l.getAttribute('href') || '').includes('/status/' + id)) return true;
        return false;
      });
      if (focal) return focal;
    }
    return arts[0];
  }

  async function twLike(p) {
    await waitFor(() => document.querySelector('[data-testid="primaryColumn"], article, main'), 12000);
    if (notLoggedIn()) return { status: 'needs_login' };
    const scope = twPrimary();
    const likeButtons = () => {
      const root = twFocalArticle(scope) || scope;
      const old = visibleAll('[data-testid="like"], [data-testid="unlike"]', root);
      if (old.length) return old.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      // UI X 2026 tanpa data-testid: kenali tombol Like dari aria-label (multi-bahasa) / ikon hati,
      // lalu fallback urutan tombol engagement X (reply, repost, like, bookmark, share).
      const btns = twTopButtons(root);
      const isLikeAria = (a) => {
        const t = String(a || '').trim();
        if (!t) return false;
        if (/\b(?:reply|replies|repost|reposts|bookmark|bookmarks|share|views?)\b/i.test(t) && !/\blikes?\b/i.test(t)) return false;
        return /\b(?:likes?|liked|suka|menyukai|disukai)\b/i.test(t);
      };
      const byAria = btns.filter(x => isLikeAria(x.aria)).map(x => x.el);
      if (byAria.length) return byAria;
      const byIcon = btns.filter(x => /(?:icon-heart|icon-like|icon_like|heart)/i.test(String(x.el.innerHTML || ''))).map(x => x.el);
      if (byIcon.length) return byIcon;
      const eng = btns.filter(x => /x-engagement-button/i.test(String(x.el.className || '')));
      if (eng.length >= 3) return [eng[2].el];
      return [];
    };
    const isLiked = (el) => !!el && (attr(el, 'data-testid') === 'unlike' || attr(el, 'aria-pressed') === 'true'
      || /\b(?:liked|menyukai|disukai)\b/i.test(ariaText(el)) || /^unlike$/.test(ariaText(el)));
    const first = await waitFor(() => likeButtons()[0] || null, 12000, 300);
    if (!first) {
      if (notLoggedIn()) return { status: 'needs_login' };
      const head = norm((document.body.innerText || '').slice(0, 1500));
      const note = /something went wrong|try reloading|whoops/i.test(head) ? ' (halaman X error/timeout)' : '';
      return { status: 'not_found', detail: `tombol Like X tidak ditemukan${note} [${String(location.pathname || '').slice(0, 60)}]` };
    }
    if (isLiked(first)) return { status: 'already', detail: 'postingan sudah di-like' };
    clickEl(first, false);
    const ok = await waitFor(() => {
      const cur = likeButtons()[0];
      if (!cur) return visibleAll('[data-testid="unlike"]', scope).length > 0;
      return isLiked(cur);
    }, 6000, 300);
    if (ok) return { status: 'ok', detail: 'like berhasil' };
    if (notLoggedIn()) return { status: 'needs_login' };
    if (p.apiCheck) return { status: 'ok', detail: 'like diklik' };
    return { status: 'unconfirmed', detail: 'status like belum berubah' };
  }

  async function twRetweet(p) {
    await waitFor(() => document.querySelector('[data-testid="primaryColumn"], article, main'), 12000);
    if (notLoggedIn()) return { status: 'needs_login' };
    const scope = twPrimary();
    const reposted = () => visibleAll('[data-testid="unretweet"]', scope).length > 0
      || twTopButtons(scope).some(x => /\breposted\b/.test(x.aria) || /undo repost/.test(x.aria));
    if (reposted()) return { status: 'already', detail: 'postingan sudah di-repost' };
    const findRepost = () => visibleAll('[data-testid="retweet"]', scope)[0]
      || twTopButtons(scope).find(x => /\breposts?\.\s*repost\b/.test(x.aria) || /^repost\b/.test(x.aria))?.el
      || visibleAll('button, [role="button"], [role="menuitem"]', scope).find(el => /^(repost|retweet)( this post| post)?$/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
    const btn = await waitFor(findRepost, 12000);
    if (!btn) {
      if (notLoggedIn()) return { status: 'needs_login' };
      return { status: 'not_found', detail: `tombol Repost X tidak ditemukan (${String(location.pathname || '').slice(0, 60)})` };
    }
    clickEl(btn, false);
    const confirm = await waitFor(() => visibleAll('[data-testid="retweetConfirm"]')[0]
      || visibleAll('[role="menuitem"], button, [role="button"]').find(el => /^(repost|retweet)$/i.test(plainText(el).trim()) && el !== btn), 5000);
    if (!confirm) return { status: 'unconfirmed', detail: 'menu konfirmasi repost tidak muncul' };
    clickEl(confirm, false);
    const ok = await waitFor(() => reposted(), 6000, 300);
    if (ok) return { status: 'ok', detail: 'repost berhasil' };
    if (p.apiCheck) return { status: 'ok', detail: 'repost dikonfirmasi' };
    return { status: 'unconfirmed', detail: 'status repost belum berubah' };
  }

  async function twComment(p) {
    const text = p.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    await waitFor(() => document.querySelector('[data-testid="primaryColumn"], article, main'), 12000);
    await sleep(900); // beri waktu SPA X merender artikel & tombol reply
    if (notLoggedIn()) return { status: 'needs_login' };
    const scope = twPrimary();
    const findBox = () => visibleAll('textarea[aria-label*="Post your reply" i], textarea[data-testid="tweetTextarea_0"], [contenteditable="true"][data-testid="tweetTextarea_0"]', scope)[0]
      || visibleAll('textarea[aria-label*="reply" i], [role="textbox"][contenteditable="true"]', scope)
        .find(el => !el.closest('[data-testid="SideNav_AccountSwitcher_Button"]')) || null;
    let box = findBox();
    if (!box) {
      const replyBtn = visibleAll('[data-testid="reply"]', scope)[0]
        || twTopButtons(scope).find(x => /\breplies?\.\s*reply\b/.test(x.aria) || /^reply\b/.test(x.aria))?.el;
      if (replyBtn) {
        scrollIntoViewSafe(replyBtn, 'center');
        clickEl(replyBtn, false);
        await sleep(700);
      }
      box = await waitFor(findBox, 8000, 300);
    }
    if (!box) {
      if (notLoggedIn() || /\/i\/flow\/login|\/login/i.test(location.pathname)) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'kolom reply X tidak ditemukan' };
    }
    scrollIntoViewSafe(box, 'center');
    const filled = await fillText(box, text);
    if (!filled) return { status: 'failed', detail: 'gagal mengisi reply X' };
    await sleep(450);
    const findSend = () => {
      const direct = visibleAll('[data-testid="tweetButtonInline"], [data-testid="tweetButton"]', scope).find(b => !isDisabled(b));
      if (direct) return direct;
      const br = box.getBoundingClientRect();
      const cands = visibleAll('button, [role="button"]', scope).filter(b => !isDisabled(b)
        && (/^(reply|post|balas|kirim)$/.test(plainText(b)) || /^(reply|post)$/.test(ariaText(b))));
      return cands.sort((a, b) => {
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const da = Math.abs(ra.top - br.top) + Math.abs(ra.left - br.right);
        const db = Math.abs(rb.top - br.top) + Math.abs(rb.left - br.right);
        return da - db;
      })[0] || null;
    };
    const sendBtn = await waitFor(findSend, 4000, 200);
    if (!sendBtn) return { status: 'failed', detail: 'tombol kirim reply X tidak ditemukan' };
    clickEl(sendBtn, false);
    await sleep(1500);
    if (notLoggedIn()) return { status: 'needs_login' };
    const snippet = norm(text).slice(0, 30);
    const ok = await waitFor(() => visibleAll('span, div, p', scope).find(el => el.children.length <= 3
      && norm(el.innerText || '').includes(snippet)
      && !el.closest('textarea, [contenteditable="true"], input')), 8000, 400);
    if (ok) { scrollIntoViewSafe(ok, 'center'); return { status: 'ok', detail: 'reply terkirim' }; }
    return { status: 'unconfirmed', detail: 'reply belum terlihat di daftar' };
  }

  async function twSave(p) {
    await waitFor(() => document.querySelector('[data-testid="primaryColumn"], article, main'), 12000);
    if (notLoggedIn()) return { status: 'needs_login' };
    const scope = twPrimary();
    const findBookmark = (state) => twTopButtons(scope).find(x => state
      ? (/remove.*bookmark|bookmarked|saved/.test(x.aria) || attr(x.el, 'data-testid') === 'removeBookmark')
      : (/\bbookmarks?\.\s*bookmark\b/.test(x.aria) || x.aria === 'bookmark'))?.el || null;
    if (visibleAll('[data-testid="removeBookmark"]', scope).length > 0 || findBookmark(true)) return { status: 'already', detail: 'postingan sudah disimpan' };
    const btn = await waitFor(() => visibleAll('[data-testid="bookmark"]', scope)[0] || findBookmark(false), 7000);
    if (!btn) return { status: 'not_found', detail: 'tombol Bookmark X tidak ditemukan' };
    clickEl(btn, false);
    const ok = await waitFor(() => visibleAll('[data-testid="removeBookmark"]', scope).length > 0 || findBookmark(true), 5000, 300);
    if (ok || p.apiCheck) return { status: 'ok', detail: 'postingan disimpan' };
    return { status: 'unconfirmed', detail: 'status bookmark belum berubah' };
  }

  async function twitterHandler(p) {
    switch (p.kind) {
      case 'follow': return twFollow(p);
      case 'like': return twLike(p);
      case 'retweet': case 'repost': return twRetweet(p);
      case 'comment': return twComment(p);
      case 'save': return twSave(p);
      case 'view': return twView(p);
      default: return genericAction(p);
    }
  }

  // ── GENERIC / LAINNYA ─────────────────────────────────────────────────────
  function genericIsLoginWall() {
    if (/\/(login|signin|sign-in|auth)(\/|$)/i.test(location.pathname)) return true;
    if (/accounts\.google\.|passport\.|login\.microsoftonline\.|appleid\.apple\.com/i.test(location.hostname)) return true;
    const pw = visibleAll('input[type="password"]');
    if (pw.length > 0) {
      const dialog = pw[0].closest('[role="dialog"], [aria-modal="true"], [class*="login" i], [class*="signin" i], [class*="auth" i], form');
      const dialogText = norm(dialog ? (dialog.innerText || '') : '');
      if (dialog && /log in|sign in|masuk|create (an )?account|daftar|continue/i.test(dialogText)) {
        if (document.querySelector('.Login, .auth-form') || /dialog|modal|login|signin|auth/i.test(`${attr(dialog, 'class')} ${attr(dialog, 'role')}`)) return true;
      }
      const topText = norm((document.body.innerText || '').slice(0, 500));
      if (/^(log in|sign in|login|masuk|welcome back)\b/.test(topText)) return true;
    }
    return false;
  }

  const GENERIC_ACTION_RE = {
    follow: /\b(follow|follow back|ikuti|ikuti balik|abonnieren|s'abonner)\b/,
    subscribe: /\b(subscribe|berlangganan|langganan|abonnieren|s'abonner)\b/,
    join: /\b(join|join group|join channel|gabung|bergabung)\b/,
    like: /\b(like|suka)\b/,
    react: /\b(like|react|reaction|bereaksi|suka)\b/,
    vote: /\b(vote|upvote|pilih)\b/,
    favorite: /\b(favorite|favourite|favorit|save|simpan|bookmark)\b/,
    save: /\b(save|simpan|bookmark)\b/,
    share: /\b(share|bagikan)\b/,
    repost: /\b(repost|reposting|boost)\b/,
    retweet: /\b(repost|retweet)\b/,
    comment: /\b(comment|komentar|reply|balas)\b/,
  };

  const GENERIC_ALREADY_RE = {
    follow: /^(following|unfollow|requested|mengikuti|diminta)\b/,
    subscribe: /^(subscribed|unsubscribe|sudah berlangganan|berhenti berlangganan|berhenti langganan)\b/,
    join: /^(joined|member|leave|keluar|left)\b/,
    like: /^(liked|unlike|disukai|batal suka)\b/,
    react: /^(liked|unlike|disukai|batal suka)\b/,
    vote: /^(voted|upvoted|unvote|sudah vote)\b/,
    favorite: /^(favorited|saved|disimpan|remove|hapus|unfavorite)\b/,
    save: /^(saved|tersimpan|remove|hapus)\b/,
    share: /\b(shared|dibagikan)\b/,
    repost: /\b(reposted|unrepost)\b/,
    retweet: /\b(reposted|unretweet)\b/,
    comment: /\b(comment posted)\b/,
  };

  function genericScope() {
    return document.querySelector('main, [role="main"], article, #content, #main') || document.body;
  }

  function genericFindAlready(kind, scope) {
    const rx = GENERIC_ALREADY_RE[kind];
    if (!rx) return null;
    const els = visibleAll('button, [role="button"], [aria-pressed="true"]', scope);
    return els.find(el => {
      const t = `${plainText(el)} ${ariaText(el)}`.trim();
      return rx.test(t);
    }) || null;
  }

  async function genericComment(p) {
    const text = p.comment;
    if (!text) return { status: 'failed', detail: 'teks komentar kosong' };
    if (genericIsLoginWall()) return { status: 'needs_login' };
    const scope = genericScope();
    const findBox = () => visibleAll('textarea, div[contenteditable="true"], input[type="text"]', scope)
      .find(el => !looksLikeSearchBox(el) && (el.tagName === 'TEXTAREA' || /comment|komentar|reply|balas|tulis|write|add/i.test(`${attr(el, 'placeholder')} ${attr(el, 'aria-label')}`) || el.getAttribute('contenteditable') === 'true'));
    let box = await waitFor(findBox, 6000);
    if (!box) {
      const trigger = visibleAll('button, [role="button"]', scope).find(el => /^(comment|komentar|reply|balas|add a comment|tambah komentar)$/i.test(plainText(el) + ' ' + ariaText(el)));
      if (trigger) { clickEl(trigger); await sleep(700); box = await waitFor(findBox, 4000); }
    }
    if (!box) return { status: 'not_found', detail: 'kolom komentar tidak ditemukan' };
    scrollIntoViewSafe(box, 'center');
    const filled = await fillText(box, text);
    if (!filled) return { status: 'failed', detail: 'gagal mengisi komentar' };
    await sleep(400);
    const form = box.closest('form') || box.parentElement?.parentElement || scope;
    const submit = await waitFor(() => visibleAll('button, [role="button"], input[type="submit"]', form)
      .find(b => !isDisabled(b) && /^(comment|komentar|post|posting|send|kirim|reply|balas|submit)$/i.test(plainText(b) || ariaText(b) || attr(b, 'value'))), 4000);
    if (!submit) return { status: 'failed', detail: 'tombol kirim komentar tidak ditemukan' };
    clickEl(submit, false);
    const snippet = norm(text).slice(0, 30);
    const posted = await waitFor(() => visibleAll('p, span, div, li', scope)
      .find(el => el.children.length <= 3 && norm(el.innerText || '').includes(snippet) && !el.closest('textarea, input, [contenteditable="true"]')), 8000, 400);
    if (posted) { scrollIntoViewSafe(posted, 'center'); return { status: 'ok', detail: 'komentar terkirim' }; }
    if (genericIsLoginWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: 'komentar belum terlihat di daftar' };
  }

  async function genericAction(p) {
    const kind = String(p.kind || '').toLowerCase();
    await sleep(700);
    if (kind === 'visit' || kind === 'view' || kind === 'play') {
      const waitSeconds = Math.max(2, Math.min(900, Number(p.waitSeconds) || (kind === 'visit' ? 30 : 15)));
      if (kind !== 'visit') {
        const vid = document.querySelector('video');
        if (vid) { try { if (vid.paused) await vid.play(); } catch {} }
        else {
          const playBtn = visibleAll('button').find(b => /^(play|putar|mainkan)$/i.test(plainText(b) || ariaText(b)));
          if (playBtn) clickEl(playBtn);
        }
      }
      await sleep(waitSeconds * 1000);
      return { status: 'ok', detail: `membuka halaman ${waitSeconds} detik` };
    }

    if (kind === 'comment') return genericComment(p);
    if (genericIsLoginWall()) return { status: 'needs_login' };
    const rx = GENERIC_ACTION_RE[kind];
    if (!rx) return { status: 'not_found', detail: `aksi generik "${kind}" tidak didukung` };
    const scope = genericScope();
    const already = genericFindAlready(kind, scope);
    if (already) { scrollIntoViewSafe(already, 'center'); return { status: 'already', detail: 'sudah dilakukan' }; }
    const findTarget = () => visibleAll('button, [role="button"], [data-testid]', scope)
      .filter(el => !isDisabled(el) && !looksLikeSearchBox(el))
      .filter(el => {
        const t = plainText(el).slice(0, 40);
        const a = ariaText(el);
        if (t.length > 32 && !a) return false;
        if (/(sign in|log in|login|create account|daftar|masuk)/i.test(`${t} ${a}`)) return false;
        return rx.test(t) || rx.test(a);
      })
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0] || null;
    let target = await waitFor(findTarget, 7000);
    if (!target) {
      // coba klik pemicu menu bila ada lalu cari lagi
      const trigger = visibleAll('button, [role="button"]', scope).find(el => /^(more|more options|options|menu|lainnya|opsi)$/i.test(plainText(el) || ariaText(el)));
      if (trigger) { clickEl(trigger); await sleep(500); target = await waitFor(findTarget, 2500); }
    }
    if (!target) {
      if (genericIsLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: `tombol ${kind} tidak ditemukan di ${location.hostname}` };
    }
    const before = `${plainText(target)} ${ariaText(target)}`;
    clickEl(target);
    await sleep(1200);
    if (genericIsLoginWall()) return { status: 'needs_login' };
    const isShareKind = ['share', 'repost', 'retweet'].includes(kind);
    if (isShareKind) {
      const menu = await waitFor(() => findShareMenu(), 4500, 250);
      if (menu) {
        await sleep(450);
        return { status: 'ok', detail: `menu ${kind} terbuka` };
      }
      const confirm = await waitFor(() => /link copied|tautan disalin|\bcopied\b|\bdisalin\b|\bshared\b|dibagikan/i.test(document.body.innerText || '') ? true : null, 2000, 250);
      if (confirm) return { status: 'ok', detail: `konfirmasi ${kind} terlihat` };
      if (p.apiCheck) return { status: 'ok', detail: `${kind} diklik (verifikasi API)` };
      return { status: 'unconfirmed', detail: `menu ${kind} tidak terdeteksi` };
    }
    const afterAlready = genericFindAlready(kind, genericScope());
    const still = target.isConnected ? `${plainText(target)} ${ariaText(target)}` : '';
    const changed = !!afterAlready || (still && still !== before);
    if (changed) {
      if (afterAlready) scrollIntoViewSafe(afterAlready, 'center');
      return { status: 'ok', detail: `${kind} berhasil` };
    }
    if (p.apiCheck) return { status: 'ok', detail: `${kind} diklik (verifikasi API)` };
    return { status: 'unconfirmed', detail: `status ${kind} belum terlihat berubah` };
  }

  // ── DISCORD ───────────────────────────────────────────────────────────────
  function dcIsLoginWall() {
    if (/^\/(login|register)/i.test(location.pathname)) return true;
    if (visibleAll('input[type="password"]').length > 0) return true;
    const txt = norm((document.body.innerText || '').slice(0, 1800));
    const app = document.querySelector('[class*="guilds" i], [data-list-id="guildsnav"], [aria-label*="Servers" i], [aria-label*="Direct Messages" i]');
    return /welcome back|log in to discord|email or phone number|forgot your password|masuk ke discord/i.test(txt) && !app;
  }

  async function dcJoin() {
    await waitFor(() => (document.body.innerText || '').trim().length > 20 || document.querySelector('[class*="guilds" i], [data-list-id="guildsnav"]'), 15000);
    await sleep(1600);
    const dcLimited = () => /this server'?s features (are|is) limited|temporarily lost access|server is currently unavailable/i.test(norm(document.body.innerText || ''));
    if (dcLimited()) return { status: 'failed', detail: 'server Discord membatasi akses (features limited / temporarily lost access)' };
    // Cookie / open-in-app / popup awal Discord ditangani dulu sebelum mencari tombol undangan.
    await autoHandlePopups(3, true);
    await sleep(350);
    if (dcIsLoginWall()) return { status: 'needs_login' };
    const bodyText = () => norm(document.body.innerText || '');
    if (/invite (is )?(invalid|expired)|undangan (tidak valid|kedaluwarsa)|this invite is invalid/i.test(bodyText())) {
      return { status: 'not_found', detail: 'undangan Discord tidak valid atau kedaluwarsa' };
    }
    const lab = (el) => norm(`${plainText(el)} ${ariaText(el)}`);
    const acceptBtn = () => visibleAll('button, [role="button"], a').find(el => {
      if (isDisabled(el)) return false;
      const t = lab(el);
      if (/^(open discord|open app|buka discord|download|unduh|log in|sign in|masuk)\b/i.test(t)) return false;
      return /^(accept invite|accept the invite|accept|join( .*)?|gabung( .*)?|terima undangan|bergabung( .*)?)\b/i.test(t);
    });
    const openOnly = visibleAll('button, [role="button"], a').find(el => /^(open discord|open app|buka discord|open in app)\b/i.test(lab(el)));
    const alreadyJoined = () => /\/channels\/\d+/.test(location.pathname)
      || !!document.querySelector('[data-list-id="guildsnav"] a[href*="/channels/"], [class*="guilds" i] a[href*="/channels/"]')
      || /(already|you'?re) (a )?member|already joined|sudah (bergabung|member)|kamu sudah bergabung/i.test(bodyText());
    if (!acceptBtn() && openOnly) {
      // Jangan langsung menganggap selesai: tombol "Open Discord/Open in app" juga muncul di app-wall
      // saat undangan belum benar-benar diterima. Coba tombol "Continue in browser/Stay on web" dulu.
      if (alreadyJoined()) return { status: 'already', detail: 'sudah bergabung di server Discord' };
      await autoHandlePopups(2, true);
      await sleep(600);
      if (!acceptBtn()) {
        if (dcIsLoginWall()) return { status: 'needs_login' };
        if (alreadyJoined()) return { status: 'already', detail: 'sudah bergabung di server Discord' };
        return { status: 'unconfirmed', detail: 'Discord hanya menampilkan tombol Open in app / Open Discord — undangan belum diterima' };
      }
    }
    const btn = await waitFor(acceptBtn, 10000, 300);
    if (!btn) {
      if (dcIsLoginWall()) return { status: 'needs_login' };
      if (alreadyJoined()) return { status: 'already', detail: 'sudah bergabung di server Discord' };
      return { status: 'not_found', detail: 'tombol terima undangan Discord tidak ditemukan' };
    }
    clickEl(btn, false);
    await sleep(1600);
    if (dcIsLoginWall()) return { status: 'needs_login' };
    if (dcLimited()) return { status: 'failed', detail: 'server Discord membatasi akses (features limited / temporarily lost access)' };
    // Onboarding Discord (server rules, age gate, pilih role, "Let's get started", "Next", "Finish" dst.):
    // ambil keputusan otomatis — centang persetujuan rules bila perlu, klik langkah lanjut yang aman.
    const onboarding = /^(get started|let'?s go|let'?s do this|next|continue|finish|done|submit|save|complete|join( (the )?(server|guild))?|accept( (the )?invite)?|gabung( .*)?|mulai|lanjut(kan)?|selesai|oke|ok|yes|ya)$/i;
    for (let i = 0; i < 16; i++) {
      await sleep(850);
      if (dcIsLoginWall()) return { status: 'needs_login' };
      if (dcLimited()) return { status: 'failed', detail: 'server Discord membatasi akses (features limited / temporarily lost access)' };
      const openDialogs = visibleAll('[role="dialog"], [aria-modal="true"]');
      if (/\/channels\/\d+/.test(location.pathname) && openDialogs.length === 0) {
        return { status: 'ok', detail: 'berhasil bergabung di server Discord' };
      }
      const dialogs = visibleAll('[role="dialog"], [aria-modal="true"], [class*="modal" i], [class*="onboarding" i]');
      const dlg = dialogs.find(d => {
        const raw = norm(d.innerText || '');
        return /(welcome|rules|guideline|aturan|age|18|onboarding|verify|join|server|agree|setuju|let'?s get started|get started)/i.test(raw);
      });
      if (dlg) {
        const raw = norm(dlg.innerText || '');
        if (/(rules|guidelines|terms|aturan|agree|setuju|18|age|umur|usia)/i.test(raw)) {
          await tickPopupCheckboxes(dlg);
          await sleep(200);
        }
        const stay = visibleAll('button, [role="button"], a', dlg).find(el => !isDisabled(el) && /^(continue in browser|stay on web|open in browser|lanjutkan di browser|tetap di web)$/i.test(plainText(el).trim()));
        if (stay) { clickEl(stay, false); await sleep(500); continue; }
        const nb = visibleAll('button, [role="button"]', dlg).find(el => !isDisabled(el) && onboarding.test(plainText(el).trim()) && !el.closest('[class*="guilds" i]'));
        if (nb) { clickEl(nb, false); await sleep(900); continue; }
      }
      const nb = visibleAll('button, [role="button"]').find(el => !isDisabled(el) && onboarding.test(plainText(el).trim()) && !el.closest('[class*="guilds" i], nav, [role="navigation"]'));
      if (nb) { clickEl(nb, false); await sleep(900); continue; }
      if (!dlg && i >= 2) break;
    }
    await sleep(1200);
    if (dcIsLoginWall()) return { status: 'needs_login' };
    if (dcLimited()) return { status: 'failed', detail: 'server Discord membatasi akses (features limited / temporarily lost access)' };
    if (/invite (is )?(invalid|expired)|this invite is invalid/i.test(bodyText())) return { status: 'not_found', detail: 'undangan Discord tidak valid atau kedaluwarsa' };
    if (alreadyJoined()) return { status: 'ok', detail: 'berhasil bergabung di server Discord' };
    if (!acceptBtn()) return { status: 'ok', detail: 'undangan Discord diterima' };
    return { status: 'unconfirmed', detail: 'status bergabung Discord belum terlihat' };
  }

  async function discordHandler(p) {
    if (p.kind === 'join') return await dcJoin();
    return await genericAction(p);
  }

  // ── MAX (web.max.ru) ──────────────────────────────────────────────────────
  function mxSignInWall() {
    const txt = norm((document.body.innerText || '').slice(0, 1800));
    return /sign in to max|sign in with phone number|scan the qr code|войти в max|войти по номеру|отсканируйте qr|вход в max/i.test(txt);
  }

  const mxLabel = (el) => norm(`${plainText(el)} ${ariaText(el)}`);

  function mxScope() {
    return document.querySelector('main, [role="main"], [class*="chat" i], [class*="Chat" i]') || document.body;
  }

  // Label tombol gabung biasa: Join / Subscribe / Подписаться / Вступить / Gabung / Ikuti.
  const MX_JOIN_RX = /^(присоединиться|подписаться|вступить|стать\s+участником|join|subscribe|follow|gabung|bergabung|ikuti)(\s|$)/i;
  // Label tombol minta bergabung (channel tertutup/butuh persetujuan): "Request",
  // "Request to join", "Send request", "Запросить доступ", "Отправить запрос", "Подать заявку", dll.
  const MX_REQUEST_RX = /^(request(\s+(to\s+)?(join|access|subscribe|channel|chat))?|send\s+request|ask\s+to\s+join|join\s+request|запросить|отправить\s+запрос|подать\s+заявку|minta\s+(bergabung|akses)|ajukan\s+permintaan|kirim\s+permintaan)(\s|$)/i;
  const MX_JOINED_RX = /^(открыть\s+канал|открыть\s+чат|перейти\s+в\s+канал|вы\s+подписаны|вы\s+участник|покинуть\s+канал|отписаться|open\s+channel|open\s+chat|joined|leave\s+channel|unsubscribe|sudah\s+bergabung|keluar|buka\s+kanal)(\s|$)/i;
  // Status setelah permintaan bergabung dikirim (menunggu persetujuan admin channel).
  const MX_REQUESTED_RX = /^(requested|request\s+(sent|pending|submitted)|pending(\s+(approval|confirmation))?|cancel\s+request|withdraw\s+request|отменить\s+(запрос|заявку)|запрос\s+отправлен|заявка\s+отправлена|запрос\s+на\s+(рассмотрении|одобрении)|заявка\s+на\s+(рассмотрении|модерации)|ожидает\s+(подтверждения|одобрения)|на\s+рассмотрении|permintaan\s+(terkirim|dikirim)|menunggu\s+(persetujuan|konfirmasi)|batalkan\s+permintaan)(\s|$)/i;
  const MX_REQUESTED_TOAST_RX = /(заявка отправлена|запрос отправлен|заявка на рассмотрении|запрос на рассмотрении|request sent|request submitted|request pending|permintaan (terkirim|dikirim)|menunggu persetujuan)/i;

  function mxActionKind(el) {
    const t = mxLabel(el);
    if (!t || MX_REQUESTED_RX.test(t)) return '';
    if (MX_JOIN_RX.test(t)) return 'join';
    if (MX_REQUEST_RX.test(t)) return 'request';
    return '';
  }

  function mxIsJoinRequestTask(p) {
    const a = String((p && (p.action || p.kind)) || '').toLowerCase();
    return /^(request|join_?request|request_?join|joinrequest|request_to_join|send_request|request_access|access_request)$/.test(a);
  }

  function mxChannelLoaded() {
    return visibleAll('div.message[role="presentation"]').length > 0
      || visibleAll('[class*="messageWrapper" i]').length > 0
      || visibleAll('button[aria-label]').some(b => /^open\s+.+profile\b/i.test(ariaText(b)));
  }

  async function mxJoin(p) {
    const preferRequest = mxIsJoinRequestTask(p);
    await waitFor(() => (document.body.innerText || '').trim().length > 15 || document.querySelector('[class*="chat" i], [class*="Chat" i], main'), 16000);
    await sleep(1600);
    if (mxSignInWall()) return { status: 'needs_login' };
    const scope = mxScope();
    const allBtns = () => {
      const a = visibleAll('button, [role="button"], a', scope);
      if (scope === document.body) return a;
      const more = visibleAll('button, [role="button"], a', document);
      return a.concat(more.filter(el => !a.includes(el)));
    };
    const findJoined = () => allBtns().find(el => !isDisabled(el) && MX_JOINED_RX.test(mxLabel(el)))
      || visibleAll('textarea, [contenteditable="true"]', document)[0];
    const findRequested = (allowToast = false) => allBtns().find(el => MX_REQUESTED_RX.test(mxLabel(el)))
      || (allowToast && MX_REQUESTED_TOAST_RX.test(norm((document.body.innerText || '').slice(0, 2500))) ? { toast: true } : null);
    const candidates = () => {
      const collect = (root) => {
        let els = visibleAll('button, [role="button"], a', root).filter(el => !isDisabled(el));
        if (!els.some(el => mxActionKind(el))) {
          // Sebagian tombol MAX berupa div/span ber-class button (bukan <button>).
          const extra = visibleAll('[class*="button" i], [class*="btn" i], [tabindex="0"]', root)
            .filter(el => !isDisabled(el) && mxLabel(el).length > 0 && mxLabel(el).length <= 60);
          els = els.concat(extra.filter(el => !els.includes(el)));
        }
        return els;
      };
      let els = collect(scope);
      if (!els.some(el => mxActionKind(el)) && scope !== document.body) {
        // Tombol bisa berada di luar container scope (mis. header channel) -> cari di seluruh dokumen.
        const all = collect(document);
        els = els.concat(all.filter(el => !els.includes(el)));
      }
      return els;
    };
    const findAction = () => {
      const els = candidates();
      const want = preferRequest ? 'request' : 'join';
      const other = preferRequest ? 'join' : 'request';
      return els.find(el => mxActionKind(el) === want) || els.find(el => mxActionKind(el) === other) || null;
    };
    if (!findAction() && findJoined()) return { status: 'already', detail: 'sudah bergabung di channel MAX' };
    if (!findAction() && findRequested()) return { status: 'already', detail: 'permintaan bergabung sudah terkirim (menunggu persetujuan)' };
    let btn = await waitFor(() => findAction() || (mxChannelLoaded() ? { loaded: true } : null), 12000, 300);
    if (!btn || btn.loaded) {
      if (mxSignInWall()) return { status: 'needs_login' };
      const existing = findAction();
      if (existing) {
        btn = existing;
      } else if (findJoined()) {
        return { status: 'already', detail: 'sudah bergabung di channel MAX' };
      } else if (findRequested()) {
        return { status: 'already', detail: 'permintaan bergabung sudah terkirim (menunggu persetujuan)' };
      } else if (mxChannelLoaded()) {
        // Channel terbuka tanpa tombol Join/Request: akun sudah jadi anggota (bar bawah hanya ikon lonceng).
        btn = await waitFor(findAction, 3000, 250);
        if (!btn) return { status: 'already', detail: 'sudah bergabung di channel MAX' };
      } else {
        if (/открыть в браузере|open in browser/i.test(norm(document.body.innerText || ''))) return { status: 'needs_login', detail: 'Buka MAX lewat web.max.ru dan login dulu' };
        if (/открыть в (max|приложении)|open in (max|app)|скачать (max|приложение)|download (max|app)/i.test(norm(document.body.innerText || ''))) {
          return { status: 'needs_login', detail: 'Halaman MAX hanya menampilkan tombol buka aplikasi — buka web.max.ru dan login dulu' };
        }
        const path = location.pathname.replace(/\/+$/, '');
        if (!path || path === '/') return { status: 'invalid_link', detail: 'link channel/invite MAX dialihkan ke beranda (channel/invite tidak ditemukan di web.max.ru)' };
        return { status: 'not_found', detail: 'tombol gabung/request channel MAX tidak ditemukan' };
      }
    }
    const clickedKind = mxActionKind(btn) || (preferRequest ? 'request' : 'join');
    clickEl(btn, false);
    await sleep(900);
    // Dialog konfirmasi request/join (mis. "Отправить запрос?" / "Join channel?") — klik tombol konfirmasinya.
    const confirmBtn = visibleAll('[role="dialog"] button, [role="alertdialog"] button, [class*="modal" i] button, [class*="popup" i] button, [class*="confirm" i] button', document)
      .find(el => !isDisabled(el) && /^(отправить(\s+запрос)?|подать\s+заявку|подтвердить|send(\s+request)?|confirm|kirim(\s+permintaan)?|ya|yes|ok|присоединиться|подписаться|вступить|join(\s+(channel|chat))?|gabung(\s+(channel|chat))?)$/i.test(mxLabel(el)));
    if (confirmBtn) {
      clickEl(confirmBtn, false);
      await sleep(700);
    }
    const ok = await waitFor(() => {
      if (findRequested(true)) return 'requested';
      if (findJoined()) return 'joined';
      if (!findAction() && mxChannelLoaded()) return 'joined';
      return null;
    }, 9000, 350);
    if (ok === 'requested') return { status: 'ok', detail: 'permintaan bergabung channel MAX terkirim (menunggu persetujuan)' };
    if (ok === 'joined') return { status: 'ok', detail: 'bergabung channel MAX berhasil' };
    if (mxSignInWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: clickedKind === 'request' ? 'permintaan bergabung channel MAX belum terkonfirmasi' : 'status gabung channel MAX belum berubah' };
  }

  async function mxBotStart() {
    await waitFor(() => (document.body.innerText || '').trim().length > 15 || document.querySelector('[class*="chat" i], [class*="Chat" i], main'), 16000);
    await sleep(1600);
    if (mxSignInWall()) return { status: 'needs_login' };
    const scope = mxScope();
    const startRx = /^(начать|запустить( бота)?|start( bot)?|mulai( bot)?)\b/i;
    const stateRx = /^(открыть|open|restart|перезапустить|меню|menu|о боте|about)\b/i;
    const btn = await waitFor(() => visibleAll('button, [role="button"], a', scope).find(el => !isDisabled(el) && startRx.test(mxLabel(el))), 10000, 300);
    if (!btn) {
      if (visibleAll('textarea, [contenteditable="true"]', document).length > 0) return { status: 'already', detail: 'bot MAX sudah dimulai' };
      return { status: 'not_found', detail: 'tombol Start bot MAX tidak ditemukan' };
    }
    clickEl(btn, false);
    const ok = await waitFor(() => visibleAll('textarea, [contenteditable="true"]', document).length > 0
      || visibleAll('button, [role="button"], a', scope).some(el => stateRx.test(mxLabel(el)))
      || /(started|dimulai|запущен)/i.test(norm(document.body.innerText || '')), 9000, 300);
    if (ok) return { status: 'ok', detail: 'bot MAX dimulai' };
    if (mxSignInWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: 'status start bot MAX belum berubah' };
  }

  // ── MAX React (web.max.ru) ────────────────────────────────────────────────
  // Postingan channel MAX = div.message[role=presentation]; reaksi = button.reaction (ikon kanvas,
  // tanpa aria-label). Reaksi milik akun ditandai class reaction--active. Link postingan
  // (…/<channel>/<postId>) membuka channel dengan postingan target di posisi atas viewport.
  function mxReactMessages() {
    let list = visibleAll('div.message[role="presentation"]');
    if (!list.length) list = visibleAll('div.message').filter(el => !(el.parentElement && el.parentElement.closest('div.message')));
    return list.filter(m => {
      const r = m.getBoundingClientRect();
      return r.width >= 120 && r.left >= Math.min(240, window.innerWidth * 0.18);
    });
  }

  function mxReactTarget() {
    const msgs = mxReactMessages();
    if (!msgs.length) return null;
    const items = msgs.map(m => ({ m, r: m.getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > 50 && r.top < window.innerHeight - 30);
    if (!items.length) return null;
    const top = items.filter(({ r }) => r.top >= 0 && r.top < Math.min(340, window.innerHeight * 0.5));
    if (top.length) {
      top.sort((a, b) => a.r.top - b.r.top || b.r.height - a.r.height);
      return top[0].m;
    }
    items.sort((a, b) => Math.abs(a.r.top) - Math.abs(b.r.top));
    return items[0].m;
  }

  function mxReactionActive(btn) {
    return !!(btn && (/reaction--active/.test(String(btn.className || '')) || attr(btn, 'aria-pressed') === 'true'));
  }

  function mxHasOwnReaction(msg) {
    return !!(msg && msg.isConnected && qsa('button.reaction', msg).some(mxReactionActive));
  }

  function mxReactionPills(msg) {
    return msg ? qsa('button.reaction', msg).filter(isVisible) : [];
  }

  function mxHoverMessage(msg) {
    if (!msg) return false;
    try {
      const target = msg.querySelector('.bubble, .bubbleContent') || msg;
      const r = target.getBoundingClientRect();
      const base = {
        bubbles: true, cancelable: true, view: window,
        clientX: r.left + Math.max(20, r.width / 2),
        clientY: r.top + Math.min(Math.max(18, r.height / 2), 42),
        button: 0, buttons: 0, pointerType: 'mouse', isPrimary: true,
      };
      for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) {
        const Ev = /^pointer/.test(type) && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
        try { target.dispatchEvent(new Ev(type, base)); } catch {}
      }
      return true;
    } catch { return false; }
  }

  function mxMessageActionsBtn(msg) {
    const btns = visibleAll('button[aria-label="Message actions"]');
    if (!btns.length || !msg) return null;
    const mr = msg.getBoundingClientRect();
    const near = btns.filter(b => {
      const r = b.getBoundingClientRect();
      return Math.abs(r.top - mr.top) < 110 && r.left >= mr.left + Math.max(80, mr.width * 0.5);
    });
    if (near.length) {
      near.sort((a, b) => Math.abs(a.getBoundingClientRect().top - mr.top) - Math.abs(b.getBoundingClientRect().top - mr.top));
      return near[0];
    }
    return btns.length === 1 ? btns[0] : null;
  }

  function mxReactionPicker() {
    const pops = qsa('[role="dialog"], .popover').filter(isVisible)
      .filter(el => /popover/i.test(String(el.className || '')) || attr(el, 'role') === 'dialog');
    for (const pop of pops) {
      const picks = visibleAll('.reactionsSlot button.reaction', pop);
      if (picks.length) return picks;
    }
    return [];
  }

  async function mxReact(p) {
    await waitFor(() => (document.body.innerText || '').trim().length > 15 || document.querySelector('div.message'), 16000, 300);
    if (mxSignInWall()) return { status: 'needs_login' };
    const isHomePath = () => { const path = location.pathname.replace(/\/+$/, ''); return !path || path === '/'; };
    // Link postingan yang tidak valid (postingan dihapus/tidak ada) dialihkan SPA ke beranda "/".
    if (isHomePath() && !mxReactTarget()) {
      await sleep(2500);
      if (!mxReactTarget()) {
        if (mxSignInWall()) return { status: 'needs_login' };
        if (isHomePath()) return { status: 'not_found', detail: 'link postingan MAX dialihkan ke beranda (postingan tidak ditemukan)' };
      }
    }
    await waitFor(() => mxReactTarget() || mxSignInWall(), 11000, 300);
    if (mxSignInWall()) return { status: 'needs_login' };
    // Tunggu deep-link selesai memuat channel dan memposisikan postingan target.
    await sleep(1100);
    let msg = mxReactTarget();
    if (!msg) {
      if (mxSignInWall()) return { status: 'needs_login' };
      if (isHomePath()) return { status: 'not_found', detail: 'link postingan MAX dialihkan ke beranda (postingan tidak ditemukan)' };
      return { status: 'not_found', detail: 'postingan channel MAX tidak ditemukan di halaman' };
    }
    if (mxHasOwnReaction(msg)) {
      const active = qsa('button.reaction', msg).find(mxReactionActive);
      scrollIntoViewSafe(active || msg, 'center');
      return { status: 'already', detail: 'sudah memberi reaksi pada postingan MAX' };
    }

    const verify = async (ref) => await waitFor(() => {
      const cur = ref && ref.isConnected ? ref : mxReactTarget();
      return (mxHasOwnReaction(ref) || mxHasOwnReaction(cur)) ? true : null;
    }, 5000, 250);

    // 1) Buka menu "Message actions" lalu pilih reaksi pertama di reactionsSlot (👍 — ada di daftar
    //    reaksi yang diterima task PR.Social "React in MAX").
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!msg.isConnected) msg = mxReactTarget();
      if (!msg) break;
      if (mxHasOwnReaction(msg)) return { status: 'already', detail: 'sudah memberi reaksi pada postingan MAX' };
      mxHoverMessage(msg);
      const actBtn = await waitFor(() => mxMessageActionsBtn(msg), 3200, 200);
      if (!actBtn) continue;
      clickEl(actBtn, false);
      const picks = await waitFor(() => { const list = mxReactionPicker(); return list.length ? list : null; }, 3500, 200);
      if (picks && picks.length) {
        clickEl(picks[0], false);
        if (await verify(msg)) {
          const cur = msg.isConnected ? msg : (mxReactTarget() || msg);
          const active = qsa('button.reaction', cur || document).find(mxReactionActive);
          scrollIntoViewSafe(active || cur, 'center');
          return { status: 'ok', detail: 'reaksi terpasang di postingan MAX' };
        }
        if (mxSignInWall()) return { status: 'needs_login' };
      }
      try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); } catch {}
      await sleep(400);
    }

    // 2) Fallback: klik pill reaksi yang sudah ada di postingan (toggle menambah reaksi akun).
    if (!msg.isConnected) msg = mxReactTarget();
    if (msg && !mxHasOwnReaction(msg)) {
      const pills = mxReactionPills(msg);
      const pill = pills.find(b => !mxReactionActive(b));
      if (pill) {
        scrollIntoViewSafe(pill, 'center');
        await sleep(350);
        clickEl(pill, false);
        if (await verify(msg)) {
          const cur = msg.isConnected ? msg : (mxReactTarget() || msg);
          const active = qsa('button.reaction', cur || document).find(mxReactionActive);
          scrollIntoViewSafe(active || cur, 'center');
          return { status: 'ok', detail: 'reaksi terpasang di postingan MAX' };
        }
        if (mxSignInWall()) return { status: 'needs_login' };
      }
    }
    if (mxSignInWall()) return { status: 'needs_login' };
    const doneMsg = mxHasOwnReaction(msg) ? msg : mxReactTarget();
    if (mxHasOwnReaction(doneMsg)) {
      const active = qsa('button.reaction', doneMsg).find(mxReactionActive);
      scrollIntoViewSafe(active || doneMsg, 'center');
      return { status: 'already', detail: 'sudah memberi reaksi pada postingan MAX' };
    }
    return { status: 'failed', detail: 'tombol reaksi MAX tidak merespons (reaksi belum terpasang)' };
  }

  async function maxHandler(p) {
    if (p.kind === 'join' || p.kind === 'request') return await mxJoin(p);
    if (p.kind === 'bot_start') return await mxBotStart();
    if (p.kind === 'react' || p.kind === 'like') return await mxReact(p);
    return await genericAction(p);
  }

  // ── PINTEREST ─────────────────────────────────────────────────────────────
  function pinIsLoginWall() {
    if (/^\/(login|signup)/i.test(location.pathname)) return true;
    if (visibleAll('input[type="password"]').length > 0) return true;
    const logged = !!document.querySelector('[data-test-id="home-tab"], [data-testid="home-tab"], [data-test-id="header-profile"], [data-testid="header-profile"], [aria-label="Beranda"], [aria-label="Home"], [aria-label="Disimpan"], [aria-label="Saved"]');
    if (logged) return false;
    return visibleAll('button, a, [role="button"]').some(el => /^(log in|login|sign up|masuk|daftar)$/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
  }

  async function pinArmProof() {
    // Buka menu akun di header kanan agar screenshot bukti menampilkan identitas akun
    // sekaligus tombol "Mengikuti" pada profil target (tanpa menutupi area profil).
    try { window.scrollTo(0, 0); } catch {}
    const menuOpen = () => visibleAll('[data-test-id="HeaderAccountsOptionsMenuAccountRep"], [data-testid="HeaderAccountsOptionsMenuAccountRep"], [data-test-id="header-menu-options-logout"], [data-testid="header-menu-options-logout"]').length > 0;
    if (menuOpen()) return true;
    const btn = visibleAll('[data-test-id="header-accounts-options-button"], [data-testid="header-accounts-options-button"]')[0]
      || document.querySelector('[data-test-id="header-accounts-options-button"], [data-testid="header-accounts-options-button"]');
    if (!btn) return false;
    clickEl(btn, false);
    const ok = await waitFor(menuOpen, 3000, 250);
    await sleep(350);
    return !!ok;
  }

  async function pinFollow() {
    await waitFor(() => document.querySelector('[data-test-id="profile-header"], [data-testid="profile-header"], [data-test-id="home-tab"], [role="main"], .appContent') || document.body, 14000);
    await sleep(1100);
    if (pinIsLoginWall()) return { status: 'needs_login' };
    const stateBtn = () => visibleAll('button, [role="button"]').find(el => {
      const t = plainText(el);
      const a = ariaText(el);
      return /^(mengikuti|following|batal ikuti|unfollow|diikuti)\b/i.test(t) || /^(mengikuti|following|batal ikuti|unfollow)\b/i.test(a);
    });
    if (stateBtn()) {
      await pinArmProof();
      return { status: 'already', detail: 'sudah follow Pinterest' };
    }
    const findFollow = () => visibleAll('button, [role="button"]')
      .filter(el => !isDisabled(el) && (/^(ikuti|follow|ikuti balik|follow back)$/i.test(plainText(el)) || /^(ikuti|follow|ikuti balik|follow back)\b/i.test(ariaText(el))))
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0];
    const btn = await waitFor(findFollow, 10000, 300);
    if (!btn) {
      if (pinIsLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Ikuti Pinterest tidak ditemukan' };
    }
    clickEl(btn, false);
    const ok = await waitFor(() => stateBtn(), 8000, 300);
    if (ok) {
      const st = stateBtn();
      if (st) scrollIntoViewSafe(st, 'center');
      await pinArmProof();
      return { status: 'ok', detail: 'follow Pinterest berhasil' };
    }
    if (pinIsLoginWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: 'status follow Pinterest belum berubah' };
  }

  async function pinterestHandler(p) {
    if (p.kind === 'follow') return await pinFollow();
    return await genericAction(p);
  }

  // ── MASTODON ──────────────────────────────────────────────────────────────
  function mastoIsLoginWall() {
    if (/^\/auth(\/|$)/i.test(location.pathname)) return true;
    if (visibleAll('input[type="password"]').length > 0) return true;
    const txt = norm((document.body.innerText || '').slice(0, 1600));
    return /sign in to mastodon|log in to mastodon|masuk ke mastodon/i.test(txt)
      && !visibleAll('button, [role="button"]').some(el => /^(follow|unfollow|ikuti|mengikuti|following)\b/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
  }

  async function mastoFollow() {
    await waitFor(() => document.querySelector('main, article, [class*="account__header" i]') || document.body, 14000);
    await sleep(700);
    if (mastoIsLoginWall()) return { status: 'needs_login' };
    const scope = document.querySelector('main') || document.body;
    const stateBtn = () => visibleAll('button, [role="button"]', scope).find(el => /^(unfollow|following|mengikuti|batal ikuti|requested|diminta)\b/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
    if (stateBtn()) return { status: 'already', detail: 'sudah follow Mastodon' };
    const findFollow = () => visibleAll('button, [role="button"]', scope).find(el => !isDisabled(el) && /^(follow|ikuti|follow back|ikuti balik)\b/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
    const btn = await waitFor(findFollow, 9000, 300);
    if (!btn) {
      if (mastoIsLoginWall()) return { status: 'needs_login' };
      return { status: 'not_found', detail: 'tombol Follow Mastodon tidak ditemukan' };
    }
    clickEl(btn, false);
    const ok = await waitFor(() => stateBtn() || !findFollow(), 7000, 300);
    if (ok) {
      const st = stateBtn();
      if (st) scrollIntoViewSafe(st, 'center');
      return { status: 'ok', detail: 'follow Mastodon berhasil' };
    }
    if (mastoIsLoginWall()) return { status: 'needs_login' };
    return { status: 'unconfirmed', detail: 'status follow Mastodon belum berubah' };
  }

  async function mastodonHandler(p) {
    if (p.kind === 'follow' || p.kind === 'subscribe') return await mastoFollow();
    return await genericAction(p);
  }

  // ── REDDIT ────────────────────────────────────────────────────────────────
  // UI Reddit baru merender tombol Join/Joined di dalam shadow DOM <shreddit-join-button>,
  // jadi handler generik (light DOM) tidak pernah menemukannya (not_found).
  function rdDeepAll(sel, root = document, out = []) {
    try {
      for (const el of root.querySelectorAll(sel)) out.push(el);
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) rdDeepAll(sel, el.shadowRoot, out);
    } catch {}
    return out;
  }

  function rdIsLoginWall() {
    if (/^\/(login|register|account\/login)/i.test(location.pathname)) return true;
    const loggedIn = !!document.querySelector('#expand-user-drawer-button, [data-testid="user-drawer-button"], shreddit-user-drawer-button, [aria-label*="expand user menu" i], [aria-label*="open user menu" i], [aria-label*="buka menu pengguna" i]');
    if (loggedIn) return false;
    return rdDeepAll('a, button, [role="button"]').some(el => isVisible(el) && /^(log in|login|sign up|daftar|masuk)$/i.test(`${plainText(el)} ${ariaText(el)}`.trim()));
  }

  function rdSubredditFromPath() {
    const m = /^\/r\/([^\/?#]+)/i.exec(location.pathname || '');
    return m ? decodeURIComponent(m[1]).replace(/^r\//i, '').toLowerCase() : '';
  }

  function rdJoinHost() {
    const sub = rdSubredditFromPath();
    const hosts = rdDeepAll('shreddit-join-button');
    if (!hosts.length) return null;
    const nameOf = (h) => String(attr(h, 'name') || attr(h, 'prefixed-name') || '').replace(/^r\//i, '').toLowerCase();
    if (sub) {
      const exact = hosts.find(h => nameOf(h) === sub);
      if (exact) return exact;
    }
    // Fallback: tombol join header komunitas (di shadow DOM / punya atribut subscribed),
    // bukan tombol Join rekomendasi komunitas lain (yang punya data-seed-post-id).
    return hosts.find(h => h.getRootNode() !== document || h.hasAttribute('subscribed') || !attr(h, 'data-seed-post-id')) || null;
  }

  function rdJoinState(host) {
    if (!host) return { joined: false, text: '', btn: null };
    const btn = (host.shadowRoot && host.shadowRoot.querySelector('button')) || host.querySelector('button');
    const text = norm(`${btn ? plainText(btn) + ' ' + ariaText(btn) : ''} ${host.textContent || ''}`);
    const joined = host.hasAttribute('subscribed') || /^(joined|leave|member|keluar)\b/.test(text);
    return { joined, text, btn };
  }

  async function rdJoin(p) {
    await waitFor(() => document.querySelector('main, shreddit-app, #main-content, reddit-header-large') || document.body, 14000);
    await sleep(900);
    if (rdIsLoginWall()) return { status: 'needs_login', detail: 'belum login Reddit di browser ini' };
    const sub = rdSubredditFromPath();
    const host = await waitFor(rdJoinHost, 10000, 300);
    if (!host) {
      if (rdIsLoginWall()) return { status: 'needs_login', detail: 'belum login Reddit di browser ini' };
      return { status: 'not_found', detail: `tombol Join subreddit${sub ? ' r/' + sub : ''} tidak ditemukan di www.reddit.com` };
    }
    const before = rdJoinState(host);
    if (before.joined) {
      try { window.scrollTo(0, 0); } catch {}
      return { status: 'already', detail: `sudah bergabung dengan r/${sub || attr(host, 'name') || 'subreddit'}` };
    }
    try { window.scrollTo(0, 0); } catch {}
    const clickTarget = before.btn || host;
    clickEl(clickTarget, false);
    const joinedNow = () => {
      const cur = rdJoinHost() || host;
      return rdJoinState(cur).joined;
    };
    let joined = await waitFor(() => (joinedNow() ? true : null), 8000, 300);
    if (!joined) {
      // Kadang Reddit menampilkan dialog konfirmasi/onboarding setelah Join diklik.
      const confirm = rdDeepAll('button, [role="button"]').filter(isVisible)
        .find(b => b !== clickTarget && !host.contains(b) && !isDisabled(b) && /^(join|confirm|continue|got it|ok|done|ya|lanjut|lanjutkan)$/i.test(`${plainText(b)} ${ariaText(b)}`.trim()));
      if (confirm) {
        clickEl(confirm, true);
        joined = await waitFor(() => (joinedNow() ? true : null), 6000, 300);
      }
    }
    if (joined) {
      try { window.scrollTo(0, 0); } catch {}
      return { status: 'ok', detail: `berhasil bergabung dengan r/${sub || attr(host, 'name') || 'subreddit'}` };
    }
    if (rdIsLoginWall()) return { status: 'needs_login', detail: 'belum login Reddit di browser ini' };
    return { status: 'failed', detail: `tombol Join r/${sub || 'subreddit'} belum berubah menjadi Joined` };
  }

  async function redditHandler(p) {
    if (p.kind === 'join' || p.kind === 'subscribe') return await rdJoin(p);
    return await genericAction(p);
  }

  // ── Router Aksi + Deteksi Pembatasan Universal ─────────────────────────────
  const RESTRICTION_PATTERNS = [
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
  const RESTRICTION_RX = new RegExp(RESTRICTION_PATTERNS.join('|'), 'i');
  const RESTRICTION_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="alert"], [role="status"], [aria-live], [data-testid*="toast" i], [data-testid*="error" i], [data-testid="emptyState"], [class*="toast" i], [class*="snackbar" i], [class*="notification" i], [class*="banner" i], [class*="alert" i], [class*="warning" i], [class*="limit" i], [class*="blocked" i], [class*="restrict" i], h1, h2, h3, [role="heading"]';

  function parseRestrictionWaitSec(raw) {
    const s = String(raw || '');
    const m = /(?:wait(?:\s+of)?|try again in|coba lagi dalam|tunggu)\s+(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(s)
      || /(\d+)\s*(seconds?|secs?|detik|minutes?|mins?|menit|hours?|jam)\b/i.exec(s);
    if (!m) return null;
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) return null;
    const u = m[2].toLowerCase();
    if (/^(hour|hours|jam)/.test(u)) return Math.min(86400, n * 3600);
    if (/^(minute|minutes|min|mins|menit)/.test(u)) return Math.min(86400, n * 60);
    return Math.min(86400, n);
  }

  function detectRestrictionSignal() {
    try {
      const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
      const maxArea = vw && vh ? vw * vh * 0.55 : Infinity;
      const seen = new Set();
      const check = (el) => {
        if (!el || !isVisible(el)) return null;
        try { if (el.closest && el.closest('[id^="prs-"]')) return null; } catch {}
        const r = el.getBoundingClientRect();
        if (r.width * r.height > maxArea) return null;
        const raw = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (raw.length < 6 || raw.length > 700) return null;
        const key = raw.slice(0, 220);
        if (seen.has(key)) return null;
        seen.add(key);
        if (!RESTRICTION_RX.test(raw)) return null;
        return { restricted: true, reason: raw.slice(0, 180), waitSec: parseRestrictionWaitSec(raw) };
      };
      for (const el of visibleAll(RESTRICTION_SELECTOR)) {
        const hit = check(el);
        if (hit) return hit;
      }
      const body = document.body;
      if (body) {
        const bt = String(body.innerText || '').replace(/\s+/g, ' ').trim();
        if (bt.length > 0 && bt.length < 900 && RESTRICTION_RX.test(bt)) {
          return { restricted: true, reason: bt.slice(0, 180), waitSec: parseRestrictionWaitSec(bt) };
        }
      }
    } catch {}
    return { restricted: false, reason: '', waitSec: null };
  }

  // Captcha/verifikasi sering cuma minta menunggu: beri jeda 10-15 dtk dulu lalu cek ulang
  // sebelum dianggap pembatasan akun (jangan langsung jeda platform sejam).
  const CAPTCHA_WAIT_RX = /captcha|verify (?:that )?you are human|verifikasi bahwa anda manusia|complete the captcha|selesaikan captcha|security check|are you a robot|confirmation you are human|confirm you.?re not a bot|not a bot|drag the slider|fit the puzzle|verify to continue|turnstile|challenge/i;
  function isCaptchaLikeReason(text) { return CAPTCHA_WAIT_RX.test(String(text || '')); }
  async function resolveCaptchaWaitSignal(maxRounds = 2) {
    let sig = detectRestrictionSignal();
    for (let i = 0; i < maxRounds && sig.restricted && isCaptchaLikeReason(sig.reason); i++) {
      const waitMs = Math.round(10000 + Math.random() * 5000);
      await sleep(waitMs);
      try { await autoHandlePopups(1, true); } catch {}
      sig = detectRestrictionSignal();
    }
    return sig;
  }

  // ── Penanganan Popup/Dialog Otomatis ───────────────────────────────────────
  // Bot mengambil keputusan sendiri untuk popup yang muncul sebelum/selama/sesudah aksi:
  // - cookie/consent → tolak semua/only essential (fallback terima)
  // - open-in-app / notifikasi / install / newsletter / survey → tetap di web / not now / tutup
  //   (JANGAN pernah klik "Open in app", "Turn on", "Allow", "Install")
  // - konfirmasi alur task (join channel/grup/server, accept invite, age gate 18+, rules,
  //   confirm follow/like/subscribe) → setujui
  // - error sementara (Something went wrong / Try again / Try reloading) → klik Try again/Reload
  // - login/signup wall → TIDAK diklik (dibiarkan agar handler mengembalikan needs_login)
  var handledPopups = [];
  var POPUP_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-testid*="modal" i], [data-testid*="dialog" i], [data-testid*="sheet" i], [data-testid*="popup" i], [data-testid*="consent" i], [data-testid*="onboarding" i], [data-testid*="app-banner" i], [class*="modal" i], [class*="popup" i], [class*="dialog" i], [class*="sheet" i], [class*="consent" i], [class*="cookie" i], [class*="onboarding" i], [class*="overlay" i], [class*="app-banner" i], [class*="smart-banner" i], [class*="bottom-sheet" i], [class*="interstitial" i], [id*="modal" i], [id*="popup" i], [id*="cookie" i], [id*="consent" i], [aria-label*="cookie" i], [aria-label*="consent" i], shreddit-overlay-display, shreddit-gate, faceplate-dialog, ytd-consent-bump-v2-lightbox, tp-yt-paper-dialog, yt-confirm-dialog-renderer, #onetrust-banner-sdk, #onetrust-consent-sdk, .fc-consent-root, .fc-dialog-overlay';
  var POPUP_LOGIN_RX = /(sign in|log in|login|masuk|daftar|sign ?up|create (an )?account|buat akun|continue with (google|apple|facebook|phone|email)|use phone or email|masuk untuk melanjutkan|log in to continue|sign in to continue|join x today|sign up for)/i;
  var POPUP_CONSENT_RX = /(cookie|consent|privacy|privasi|gdpr|tracking|personalized ads|iklan yang dipersonalisasi|data pribadi|before you continue)/i;
  var POPUP_SAFE_TOPIC_RX = /(cookie|consent|privacy|privasi|notification|notifikasi|turn on|aktifkan|install|download|unduh|pasang|open in app|open in the app|buka di aplikasi|buka aplikasi|use the app|gunakan aplikasi|view in app|lihat di aplikasi|watch in app|tonton di aplikasi|continue in browser|stay on web|open in browser|continue on web|keep using (the )?web|use (the )?web|get the app|dapatkan aplikasi|smart app banner|save login|simpan info|remember me|ingat saya|lokasi|location|newsletter|new version|versi baru|rate (us|this)|rating|feedback|survey|survei|something went wrong|kesalahan|update tersedia|pembaruan|sign in to save|login to save|add to home|home screen|what'?s new|tips|permission|izin|allow notifications)/i;
  var POPUP_SAFE_DISMISS_RX = /^(not now(,? (thanks|thank you))?|no,? thanks?( you)?|no thank you|maybe later|remind me later|later|skip( for now)?|dismiss|close|no|tidak( sekarang|,? terima kasih)?|jangan( sekarang)?|nanti( saja)?|bukan sekarang|lewati( untuk sekarang)?|tutup|batal|tetap di (situs|web|browser)|lanjutkan di (browser|web)|buka di browser|continue in browser|continue on (the )?web|stay on (the )?(web|site|browser)|open in browser|keep using (the )?web( version)?|use (the )?web( version)?|view in browser|go to website|ask me later|don'?t allow|block|never|не сейчас|позже|закрыть|пропустить|остаться в браузере|продолжить в браузере)$/i;
  var POPUP_OK_RX = /^(ok|okay|oke|got it|mengerti|dimengerti|i understand|saya mengerti|continue|lanjutkan|понятно|хорошо)$/i;
  var POPUP_CONSENT_REJECT_RX = /(reject all|decline all|reject|decline|only (allow )?(essential|necessary)|essential only|necessary only|continue without accepting|use necessary cookies only|tolak semua|tolak|hanya (yang )?(diperlukan|esensial|wajib)|lanjutkan tanpa (menerima|menyetujui)|отклонить( все)?|только (необходимые|обязательные))/i;
  var POPUP_CONSENT_ACCEPT_RX = /^(accept all|allow all|accept cookies|accept|agree|i agree|i accept|terima semua|setujui semua|terima|setuju|saya setuju|принять( все)?|согласен|согласна)$/i;
  var POPUP_RISKY_RX = /(turn on|enable|allow|notification|notifikasi|install|download|unduh|open in app|buka di aplikasi|follow|ikuti|like|suka|subscribe|berlangganan|share|bagikan|login|sign in|log in|masuk|daftar|create account|allow access|izinkan|location|lokasi|microphone|kamera|camera|delete|hapus|remove|unfollow|unsubscribe|berhenti|payment|bayar|purchase|beli)/i;
  // Konfirmasi alur task (bukan login): join channel/grup/server, accept invite, age gate, rules, confirm aksi.
  var POPUP_FLOW_RX = /(join (the |this )?(channel|group|chat|server)|join (channel|group|chat|server)|gabung(i)? (channel|grup|grup ini|server)|minta bergabung|request to join|send request|kirim permintaan (bergabung|join)|accept (the )?invite|terima undangan|invite to|you'?re invited|server (rules|guidelines|onboarding)|agree to the (rules|guidelines)|welcome to (the )?(server|channel|group)|let'?s get started|get started|complete onboarding|finish onboarding|are you 18|18 or older|18\+|age[- ]restricted|age verification|mature content|sensitive content|may contain (sensitive|adult|mature)|nsfw|konten dewasa|batas usia|verifikasi usia|confirm (follow|like|subscribe|comment|join|action|request)|are you sure you want to (follow|like|join|subscribe)|want to (follow|join|like|subscribe))/i;
  var POPUP_CONFIRM_RX = /^(join( (channel|group|chat|server))?|accept( (the )?invite)?|terima undangan|confirm|yes|yes,? (i'?m |i am )?(18\+?|over 18|18 or older)|yes,? view( .*)?|i'?m 18\+?|i am 18\+?|18\+?|continue|next|get started|let'?s go|let'?s do this|start|finish|done|complete|submit|save|ok|okay|oke|agree|i agree|setuju|saya setuju|ya|gabung(i)?( (channel|grup|server))?|lanjut(kan)?|selesai|view( (profile|post|media|content))?|show( (post|media|content|profile))?|see (posts?|profile|media)|lihat( .*)?|tampilkan( .*)?)$/i;
  // Error sementara (bukan rate limit): klik Try again / Reload sekali agar aksi lanjut.
  var POPUP_TRANSIENT_RX = /(something went wrong|something isn'?t working|terjadi kesalahan|please try again|try again|try reloading|please reload|coba lagi|gagal memuat|failed to load|temporary error|kesalahan sementara|network error|koneksi (terputus|bermasalah)|unexpected error)/i;
  var POPUP_RETRY_RX = /^(try again|coba lagi|retry|reload( page)?|try reloading|muat ulang|refresh|ok|okay|oke|got it|mengerti)$/i;

  function inFloatingLayer(el) {
    try {
      let cur = el;
      for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
        if (cur.getAttribute && (cur.getAttribute('aria-modal') === 'true' || /^(dialog|alertdialog)$/i.test(cur.getAttribute('role') || ''))) return true;
        const st = window.getComputedStyle(cur);
        if (st && (st.position === 'fixed' || st.position === 'sticky')) return true;
        cur = cur.parentElement;
      }
    } catch {}
    return false;
  }

  // Deteksi popup login/signup yang menutupi halaman (dipakai untuk memutuskan needs_login, bukan diklik).
  function isBlockingLoginPopup() {
    for (const el of visibleAll(POPUP_SELECTOR)) {
      if (!el || el === document.body || el === document.documentElement) continue;
      const raw = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (raw.length < 4 || raw.length > 1200) continue;
      const low = raw.toLowerCase();
      if (!POPUP_LOGIN_RX.test(low) || POPUP_CONSENT_RX.test(low)) continue;
      if (/\b(leave|exit|sign out|log out|keluar)\b/i.test(low) && !/\b(log in|sign in|masuk)\b/i.test(low)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 60) continue;
      const hasAuthInput = visibleAll('input[type="email"], input[type="password"], input[type="tel"], input[type="text"]', el).length > 0;
      const hasLoginBtn = popupButtons(el).some(b => /^(log ?in|sign ?in|masuk|continue|lanjutkan|sign ?up|daftar|create account|buat akun)$/i.test(`${plainText(b)} ${ariaText(b)}`.trim()))
        || popupButtons(el).some(b => /(continue with|sign in with|log in with|masuk dengan|lanjutkan dengan|google|apple|facebook|phone|email)\b/i.test(`${plainText(b)} ${ariaText(b)}`));
      if (hasAuthInput || hasLoginBtn) return true;
    }
    return false;
  }

  // Tombol "stay on web" / tolak cookie di banner mengambang yang tidak terbungkus container popup standar.
  // Sengaja hanya label eksplisit (tanpa "Close"/"No"/"Cancel") dan tidak menyentuh isi dialog resmi
  // agar dialog aksi (share/repost/login) tidak ikut tertutup.
  var GLOBAL_SAFE_LABEL_RX = /^(not now(,? (thanks|thank you))?|no,? thanks?( you)?|maybe later|remind me later|skip for now|continue in browser|continue on (the )?web|stay on (the )?(web|site|browser)|open in browser|use (the )?web( version)?|lanjutkan di (browser|web)|tetap di (web|situs|browser)|buka di browser|go to website|reject all|decline all|only (allow )?(essential|necessary)|essential only|necessary only|continue without accepting|tolak semua|hanya (yang )?(diperlukan|esensial|wajib))$/i;
  function globalSafeDismissButton(tried) {
    const items = visibleAll('button, [role="button"], a').filter(el => !isDisabled(el) && !(tried && tried.has(el)));
    for (const el of items) {
      try { if (el.closest && el.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) continue; } catch {}
      const label = (plainText(el) || ariaText(el) || '').trim();
      if (!label || label.length > 60) continue;
      if (!GLOBAL_SAFE_LABEL_RX.test(label)) continue;
      if (POPUP_LOGIN_RX.test(label)) continue;
      if (!inFloatingLayer(el)) continue;
      try { if (el.closest && el.closest('[class*="guilds" i], nav, [role="navigation"]')) continue; } catch {}
      return el;
    }
    return null;
  }

  function tickPopupCheckboxes(root) {
    try {
      for (const cb of visibleAll('input[type="checkbox"], [role="checkbox"]', root)) {
        if (isDisabled(cb)) continue;
        const checked = cb.checked === true || attr(cb, 'aria-checked') === 'true';
        if (!checked) clickEl(cb, false);
      }
    } catch {}
  }

  function popupButtons(root) {
    return visibleAll('button, [role="button"], a, input[type="button"], input[type="submit"]', root).filter(el => !isDisabled(el));
  }
  function findPopupButton(root, rx) {
    const items = popupButtons(root);
    return items.find(el => rx.test(String(plainText(el) || '').trim()))
      || items.find(el => rx.test(String(ariaText(el) || attr(el, 'value') || '').trim()))
      || null;
  }
  function findPopupCloseButton(root) {
    const items = visibleAll('button, [role="button"], a, [aria-label], [title]', root).filter(el => !isDisabled(el));
    return items.find(el => /^(close|tutup|dismiss|tutup dialog|close dialog|закрыть|×|✕|✖)$/i.test(String(ariaText(el) || attr(el, 'title') || plainText(el) || '').trim()))
      || items.find(el => {
        if (el.tagName !== 'BUTTON' && attr(el, 'role') !== 'button') return false;
        const meta = `${ariaText(el)} ${attr(el, 'title')} ${attr(el, 'class')} ${attr(el, 'data-testid')}`;
        return /(^|[\s_-])(close|tutup|dismiss)([\s_-]|$)/i.test(meta);
      })
      || null;
  }
  function findPopupCandidates(safeOnly) {
    const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    const maxArea = vw && vh ? vw * vh * 0.98 : Infinity;
    const seen = new Set();
    const list = [];
    for (const el of visibleAll(POPUP_SELECTOR)) {
      if (!el || el === document.body || el === document.documentElement) continue;
      try { if (el.closest && el.closest('[id^="prs-"]')) continue; } catch {}
      const r = el.getBoundingClientRect();
      if (r.width < 30 || r.height < 16) continue;
      const area = r.width * r.height;
      if (area > maxArea && el.querySelector && el.querySelector('main, [role="main"], #main, [data-testid="primaryColumn"]')) continue;
      const raw = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (raw.length < 3 || raw.length > 1400) continue;
      if (RESTRICTION_RX.test(raw)) continue; // ditangani sebagai rate_limited
      const low = raw.toLowerCase();
      if (safeOnly && !POPUP_SAFE_TOPIC_RX.test(low)) continue;
      if (POPUP_LOGIN_RX.test(low) && !POPUP_CONSENT_RX.test(low)) {
        const controls = popupButtons(el);
        const hasAuthInput = visibleAll('input[type="email"], input[type="password"], input[type="tel"]', el).length > 0;
        const hasOAuth = controls.some(b => /(continue with|sign in with|log in with|masuk dengan|lanjutkan dengan|google|apple|facebook)\b/i.test(`${plainText(b)} ${ariaText(b)}`));
        if (hasAuthInput || hasOAuth) continue; // biarkan handler mendeteksi needs_login
      }
      const key = raw.slice(0, 180);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ el, raw, low, area });
    }
    list.sort((a, b) => b.area - a.area);
    return list;
  }

  async function autoHandlePopups(maxActions = 3, safeOnly = false, allowFlow = !safeOnly) {
    const done = [];
    const triedGlobal = new Set();
    for (let step = 0; step < maxActions; step++) {
      const cands = findPopupCandidates(safeOnly);
      let acted = false;
      for (const cand of cands) {
        const low = cand.low;
        const label = cand.raw.slice(0, 72);
        // Popup login/signup tidak pernah ditutup/diklik otomatis: biarkan terdeteksi sebagai needs_login.
        if (POPUP_LOGIN_RX.test(low) && !POPUP_CONSENT_RX.test(low)) continue;
        const isFlow = POPUP_FLOW_RX.test(low) && !POPUP_LOGIN_RX.test(low);
        let btn = null;
        let decision = '';
        const isTransient = POPUP_TRANSIENT_RX.test(low) && !RESTRICTION_RX.test(cand.raw);
        if (isTransient) {
          btn = findPopupButton(cand.el, POPUP_RETRY_RX);
          if (btn) decision = 'retry';
        }
        if (!btn && POPUP_CONSENT_RX.test(low)) {
          btn = findPopupButton(cand.el, POPUP_CONSENT_REJECT_RX) || findPopupButton(cand.el, POPUP_CONSENT_ACCEPT_RX);
          if (btn) decision = 'cookie';
        }
        if (!btn) {
          btn = findPopupButton(cand.el, POPUP_SAFE_DISMISS_RX);
          if (btn) decision = 'tutup';
        }
        // Konfirmasi alur task (join channel/grup/server, accept invite, age gate, rules):
        // hanya saat allowFlow (retry setelah aksi gagal), bukan saat pra-aksi/watcher — agar
        // handler platform yang mengeksekusi aksi utama & mencatat kuota/pacing.
        if (!btn && allowFlow && isFlow) {
          if (/(rules|guidelines|terms|aturan|agree|setuju|18|age|umur|usia)/i.test(low)) await tickPopupCheckboxes(cand.el);
          btn = findPopupButton(cand.el, POPUP_CONFIRM_RX);
          if (btn) decision = 'konfirmasi';
        }
        if (!btn && !(isFlow && !allowFlow)) {
          const okBtn = findPopupButton(cand.el, POPUP_OK_RX);
          if (okBtn && !POPUP_RISKY_RX.test(low)) { btn = okBtn; decision = 'ok'; }
        }
        if (!btn && !safeOnly && !(isFlow && !allowFlow)) {
          btn = findPopupCloseButton(cand.el);
          if (btn) decision = 'close';
        }
        if (btn) {
          const actLabel = (plainText(btn) || ariaText(btn) || attr(btn, 'value') || attr(btn, 'title') || 'ok').slice(0, 40);
          clickEl(btn, false);
          const closed = await waitFor(() => !cand.el.isConnected || !isVisible(cand.el), 1000, 150);
          await sleep(closed ? 180 : 420);
          const note = `${decision}: "${label}" → ${actLabel}`;
          done.push(note);
          handledPopups.push(note);
          acted = true;
          break;
        }
        if (!safeOnly && allowFlow && (attr(cand.el, 'aria-modal') === 'true' || /^(dialog|alertdialog)$/i.test(attr(cand.el, 'role') || ''))) {
          try {
            const target = document.activeElement || cand.el;
            target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
            cand.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
          } catch {}
          await sleep(350);
          if (!cand.el.isConnected || !isVisible(cand.el)) {
            const note = `escape: "${label}"`;
            done.push(note);
            handledPopups.push(note);
            acted = true;
            break;
          }
        }
      }
      if (!acted) {
        const gbtn = globalSafeDismissButton(triedGlobal);
        if (gbtn) {
          triedGlobal.add(gbtn);
          const label = (plainText(gbtn) || ariaText(gbtn) || 'ok').slice(0, 40);
          clickEl(gbtn, false);
          await sleep(300);
          const note = `global: → ${label}`;
          done.push(note);
          handledPopups.push(note);
          acted = true;
          await sleep(150);
        }
      }
      if (!acted) break;
    }
    return done;
  }

  function withHandledPopups(res) {
    if (!res || typeof res !== 'object') return res;
    if (handledPopups.length && !res.popups) return Object.assign({}, res, { popups: handledPopups.slice() });
    return res;
  }

  // ── Pemanasan manusiawi sebelum aksi (anti-deteksi bot) ───────────────────
  // Prinsip: biarkan halaman "dimuat & dibaca" dulu seperti manusia — scroll pelan, gerakkan
  // pointer, di YouTube tunggu/lewati iklan (Skip Ad / Lewati iklan) lalu tonton video 10–15
  // detik sebelum like/komentar/subscribe, di TikTok tonton video dulu, di IG/FB/X/Reddit
  // scroll & baca halaman beberapa detik.
  const humanRand = (a, b) => a + Math.random() * (b - a);
  const humanSleep = (minMs, maxMs) => sleep(Math.round(humanRand(minMs, maxMs)));
  function humanPointerWiggle() {
    try {
      const w = window.innerWidth || 1280, h = window.innerHeight || 800;
      for (let i = 0; i < 2; i++) {
        const x = Math.round(humanRand(0.2, 0.8) * w);
        const y = Math.round(humanRand(0.25, 0.75) * h);
        const el = document.elementFromPoint(x, y) || document.body;
        for (const t of ['pointermove', 'mousemove']) {
          try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window })); } catch {}
        }
      }
    } catch {}
  }
  function humanScrollBy(dir = 'down') {
    try {
      const h = window.innerHeight || 800;
      const delta = Math.round(h * humanRand(0.18, 0.42)) * (dir === 'up' ? -1 : 1);
      window.scrollBy({ top: delta, left: 0, behavior: 'smooth' });
    } catch {}
  }
  async function humanBrowse(minMs, maxMs) {
    const end = Date.now() + humanRand(minMs, maxMs);
    let i = 0;
    while (Date.now() < end) {
      humanPointerWiggle();
      if (i === 0 || Math.random() < 0.5) humanScrollBy(i > 0 && Math.random() < 0.22 ? 'up' : 'down');
      i++;
      const left = end - Date.now();
      if (left <= 0) break;
      await sleep(Math.max(150, Math.min(Math.round(humanRand(700, 1300)), left)));
    }
  }
  function ytAdShowing() {
    const pl = document.querySelector('.html5-video-player');
    if (pl && (pl.classList.contains('ad-showing') || pl.classList.contains('ad-interrupting'))) return true;
    if (document.querySelector('.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-preview-container, .ytp-ad-module .ytp-ad-overlay-simple-container')) return true;
    return false;
  }
  function ytFindSkipBtn() {
    const sels = ['.ytp-ad-skip-button', '.ytp-ad-skip-button-modern', '.ytp-skip-ad-button', 'button.ytp-ad-skip-button', '.ytp-ad-skip-button-container button', 'button[class*="ytp-ad-skip"]', 'button[class*="skip-button"]', '[class*="ytp-ad-skip"] button'];
    for (const s of sels) {
      const el = visibleAll(s).find(b => !isDisabled(b));
      if (el) return el;
    }
    return visibleAll('button, [role="button"]').find(b => !isDisabled(b) && /^(skip|skip ad|skip ads|skip video|skip ads in \d+|lewati|lewati iklan|lewati video|lewati iklan video)\b/i.test((plainText(b) || ariaText(b) || '').trim())) || null;
  }
  async function ytHandleAds(maxWaitMs = 38000) {
    const t0 = Date.now();
    let saw = false, skipped = 0;
    while (Date.now() - t0 < maxWaitMs) {
      const ad = ytAdShowing();
      const skip = ytFindSkipBtn();
      const closeBtn = visibleAll('.ytp-ad-overlay-close-button, .ytp-ad-overlay-close-container').find(b => !isDisabled(b));
      if (!ad && !skip) {
        if (closeBtn) { clickEl(closeBtn, false); await sleep(350); continue; }
        break;
      }
      saw = true;
      if (skip) { clickEl(skip, false); skipped++; await sleep(800); continue; }
      if (closeBtn) { clickEl(closeBtn, false); await sleep(400); continue; }
      // Iklan belum bisa di-skip: biarkan berjalan sampai tombol skip muncul atau iklan selesai.
      await sleep(500);
    }
    return { saw, skipped };
  }
  async function ytWarmupHuman(p) {
    const kind = String(p.kind || '').toLowerCase();
    const isVideoPage = /youtube\.com\/(watch|shorts)/i.test(location.href) || !!document.querySelector('.html5-video-player');
    if (!isVideoPage) { await humanBrowse(3500, 7000); return; }
    await waitFor(() => document.querySelector('video, .html5-video-player'), 8000, 250);
    await humanSleep(800, 1500);
    // 1) Biarkan iklan berjalan; klik tombol "Skip Ad"/"Lewati iklan" begitu muncul (atau tunggu iklan selesai).
    await ytHandleAds(38000);
    // 2) Putar video konten bila belum berjalan
    const v = await waitFor(() => document.querySelector('video.html5-main-video, #movie_player video, video'), 5000, 250);
    if (v) {
      try { if (v.paused) await v.play(); } catch {}
      if (v.paused) {
        const btn = visibleAll('.ytp-large-play-button, .ytp-play-button, button[aria-label*="Play" i], button[aria-label*="Putar" i]').find(b => !isDisabled(b));
        if (btn) { clickEl(btn, false); await sleep(450); }
      }
    }
    // 3) Tonton video 10–15 detik dulu sebelum aksi (komentar/like/subscribe dsb.)
    const watchMs = Math.round(humanRand(10000, 15000));
    const t0 = Date.now();
    let scrolled = false;
    while (Date.now() - t0 < watchMs) {
      if (ytAdShowing() || ytFindSkipBtn()) { await ytHandleAds(15000); continue; }
      const vv = document.querySelector('video.html5-main-video, #movie_player video, video');
      if (vv && vv.paused) { try { await vv.play(); } catch {} }
      if (!scrolled && kind === 'comment' && Date.now() - t0 > watchMs * 0.5) { humanScrollBy('down'); scrolled = true; }
      await sleep(450);
    }
    humanPointerWiggle();
    // 4) Untuk komentar: dekati area komentar & baca sebentar sebelum menulis
    if (kind === 'comment') {
      humanScrollBy('down');
      await humanSleep(900, 1700);
    }
  }
  async function humanWarmup(p) {
    const net = String(p.platform || '').toLowerCase();
    const kind = String(p.kind || '').toLowerCase();
    if (net === 'site' || kind === 'visit') return;
    if (net === 'youtube') { await ytWarmupHuman(p); return; }
    if (net === 'tiktok') {
      await waitFor(() => document.querySelector('video, [data-e2e="user-page"], main'), 8000, 300);
      const isProfile = kind === 'follow' || kind === 'subscribe' || /\/@[^/]+\/?$/i.test(location.pathname);
      if (isProfile) { await humanBrowse(3500, 7000); return; }
      const v = document.querySelector('video');
      if (v) { try { if (v.paused) await v.play(); } catch {} }
      const dwell = Math.round(humanRand(kind === 'comment' ? 10000 : 8000, kind === 'comment' ? 15000 : 13000));
      const t0 = Date.now();
      while (Date.now() - t0 < dwell) {
        await sleep(600);
        const vv = document.querySelector('video');
        if (vv && vv.paused) { try { await vv.play(); } catch {} }
      }
      humanPointerWiggle();
      if (kind === 'comment') { humanScrollBy('down'); await humanSleep(800, 1500); }
      return;
    }
    if (net === 'instagram') { await waitFor(() => document.querySelector('main, article, [role="main"]'), 8000, 300); await humanBrowse(kind === 'comment' ? 7000 : 4500, kind === 'comment' ? 11000 : 8000); return; }
    if (net === 'facebook') { await waitFor(() => document.querySelector('[role="main"], main, [data-pagelet]'), 8000, 300); await humanBrowse(4500, 8500); return; }
    if (net === 'twitter' || net === 'x') { await waitFor(() => document.querySelector('[data-testid="primaryColumn"], main, article'), 8000, 300); await humanBrowse(4000, 8000); return; }
    if (net === 'reddit') { await waitFor(() => document.querySelector('main, shreddit-app, #main-content, [data-testid="post-container"]'), 8000, 300); await humanBrowse(3500, 7500); return; }
    if (net === 'telegram') { await humanSleep(1400, 2800); return; }
    await humanBrowse(2500, 5500);
  }

  async function routeAction(p) {
    const net = String(p.platform || '').toLowerCase();
    const kind = String(p.kind || '').toLowerCase();
    if (net === 'site' || kind === 'visit') return await genericAction(p);
    if (net === 'instagram') return await instagramHandler(p);
    if (net === 'youtube') return await youtubeHandler(p);
    if (net === 'tiktok') return await tiktokHandler(p);
    if (net === 'telegram') return await telegramHandler(p);
    if (net === 'github') return await githubHandler(p);
    if (net === 'twitter' || net === 'x') return await twitterHandler(p);
    if (net === 'discord') return await discordHandler(p);
    if (net === 'max') return await maxHandler(p);
    if (net === 'pinterest') return await pinterestHandler(p);
    if (net === 'mastodon') return await mastodonHandler(p);
    if (net === 'reddit') return await redditHandler(p);
    return await genericAction(p);
  }

  async function handleAction(p) {
    handledPopups = [];
    let popupWatch = null;
    let popupWatchBusy = false;
    let popupsDuringAction = 0;
    try {
      let pre = await resolveCaptchaWaitSignal(2);
      if (pre.restricted) {
        return { status: 'rate_limited', detail: 'pembatasan terdeteksi: ' + pre.reason, waitSec: pre.waitSec };
      }
      // Tutup popup yang menghalangi (cookie, open-in-app, notifikasi, error sementara, dll.) sebelum aksi.
      // Konfirmasi alur khusus task (join/accept invite) sengaja tidak diklik di sini agar dieksekusi handler.
      await autoHandlePopups(4, false, false);
      pre = await resolveCaptchaWaitSignal(2);
      if (pre.restricted) {
        return withHandledPopups({ status: 'rate_limited', detail: 'pembatasan terdeteksi: ' + pre.reason, waitSec: pre.waitSec });
      }
      // Popup bisa muncul lagi saat halaman selesai render / saat warmup: pantau selama aksi
      // (hanya kategori aman: cookie, notifikasi, open-in-app, error sementara) agar tidak
      // mengganggu dialog aksi seperti share/repost.
      popupWatch = setInterval(async () => {
        if (popupWatchBusy) return;
        popupWatchBusy = true;
        const beforeN = handledPopups.length;
        try { await autoHandlePopups(1, true); } catch {}
        popupsDuringAction += Math.max(0, handledPopups.length - beforeN);
        popupWatchBusy = false;
      }, 1200);
      // Pemanasan manusiawi: YouTube tunggu/skip iklan + tonton 10–15 dtk; platform lain scroll & baca dulu.
      try { await humanWarmup(p); } catch {}
      await autoHandlePopups(2, true);
      pre = await resolveCaptchaWaitSignal(2);
      if (pre.restricted) {
        return withHandledPopups({ status: 'rate_limited', detail: 'pembatasan terdeteksi: ' + pre.reason, waitSec: pre.waitSec });
      }
      const kind = String(p.kind || '').toLowerCase();
      const noRetryUnconfirmed = ['comment', 'share', 'repost', 'retweet', 'comment_like'].includes(kind);
      let res = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await routeAction(p);
        if (res && res.status === 'rate_limited') return withHandledPopups(res);
        let post = await resolveCaptchaWaitSignal(2);
        if (post.restricted) {
          return withHandledPopups({ status: 'rate_limited', detail: 'pembatasan terdeteksi: ' + post.reason, waitSec: post.waitSec });
        }
        if (!res || res.status === 'needs_login') break;
        if (res.status === 'needs_manual') {
          if (isCaptchaLikeReason(res.detail || '')) {
            // Handler mengenali captcha (mis. slider TikTok) sebelum sinyal teks muncul:
            // tunggu 10-15 dtk lalu coba lagi bila captcha sudah hilang.
            await sleep(Math.round(10000 + Math.random() * 5000));
            const sig = detectRestrictionSignal();
            if (!sig.restricted || !isCaptchaLikeReason(sig.reason)) continue;
          }
          break;
        }
        const retryable = res.status === 'not_found' || res.status === 'failed' || (res.status === 'unconfirmed' && !noRetryUnconfirmed);
        if (!retryable) break;
        // Popup yang tertutup selama aksi atau muncul belakangan bisa membuat tombol target
        // belum ada / klik terblokir / konfirmasi belum terjadi. Tutup dulu, lalu ulangi aksi
        // hanya bila memang ada popup yang ditangani (tidak retry buta).
        const hadPopupDuring = popupsDuringAction > 0;
        popupsDuringAction = 0;
        const safeCleared = await autoHandlePopups(2, true);
        let blockCleared = [];
        if (!safeCleared.length) blockCleared = await autoHandlePopups(2, false);
        const clearedN = safeCleared.length + blockCleared.length;
        if (!hadPopupDuring && !clearedN) break;
        post = detectRestrictionSignal();
        if (post.restricted) {
          return withHandledPopups({ status: 'rate_limited', detail: 'pembatasan terdeteksi: ' + post.reason, waitSec: post.waitSec });
        }
        if (isBlockingLoginPopup()) {
          return withHandledPopups({ status: 'needs_login', detail: 'popup login muncul di halaman target' });
        }
      }
      // Popup login yang menutupi halaman dan membuat aksi gagal → putuskan needs_login
      // (platform dijeda & user diminta login ulang), bukan sekadar failed.
      if (res && ['not_found', 'failed', 'unconfirmed'].includes(res.status) && isBlockingLoginPopup()) {
        res = { status: 'needs_login', detail: 'popup login muncul di halaman target' };
      }
      // Bersihkan sisa popup ringan setelah aksi (hanya topik aman: cookie/notifikasi/info/app)
      // agar tidak menutupi screenshot bukti; dialog aksi (share/repost) tidak diganggu.
      if (res && res.status !== 'needs_login' && res.status !== 'needs_manual' && res.status !== 'rate_limited') {
        await autoHandlePopups(2, true);
      }
      return withHandledPopups(res || { status: 'failed', detail: 'empty response' });
    } catch (e) {
      return withHandledPopups({ status: 'failed', detail: String((e && e.message) || e) });
    } finally {
      if (popupWatch) clearInterval(popupWatch);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return undefined;
    if (msg.type === 'PRS_DISMISS_POPUPS') {
      handledPopups = [];
      autoHandlePopups(Number(msg.max) || 2, msg.safeOnly !== false)
        .then(handled => sendResponse({ handled: handled || [] }))
        .catch(() => sendResponse({ handled: [] }));
      return true;
    }
    if (msg.type !== 'PRS_ACTION') return undefined;
    handleAction(msg.params || {})
      .then(res => sendResponse(res || { status: 'failed', detail: 'empty response' }))
      .catch(err => sendResponse({ status: 'failed', detail: String((err && err.message) || err) }));
    return true;
  });
})();
