// js/session-switch.js — the school's current session, shown at the top of the page (Dashboard,
// Fee Management). Click it to switch the school to the next session (once it is created on the
// Sessions page) or back to the previous one. The owner's security code is asked EVERY time (CEO).
// After a switch the page reloads in the new session.
//   HSSession.mount(element, { onInfo(info) })   draws the pill into element
//   HSSession.openSwitch(session)               the switch dialog for that session
(function () {
  'use strict';
  var INFO = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function label(s) { var p = String(s || '').split('-'); return p.length === 2 ? p[0] + ' - 20' + p[1] : String(s || ''); }
  function token() { return (typeof getAuthToken === 'function' && getAuthToken()) || localStorage.getItem('token') || localStorage.getItem('institutionToken'); }
  function base() { return (typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '') + '/sessions'; }

  function req(method, url, body) {
    return fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || j.success === false) {
          var e = new Error(j.message || ('Request failed (' + r.status + ')'));
          e.status = r.status; e.code = j.code;
          throw e;
        }
        return j;
      });
    });
  }

  function style() {
    if (document.getElementById('hs-session-style')) return;
    var st = document.createElement('style');
    st.id = 'hs-session-style';
    st.textContent =
      '.hs-pill{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.22);border:1.5px solid rgba(255,255,255,.45);color:#fff;border-radius:999px;padding:6px 14px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap}' +
      '.hs-pill:hover{background:rgba(255,255,255,.32)}' +
      '.hs-menu{position:absolute;z-index:100001;background:#fff;color:#0f172a;border:1.5px solid #e2e8f0;border-radius:14px;box-shadow:0 18px 50px rgba(15,23,42,.22);min-width:250px;padding:8px;font-family:inherit}' +
      '.hs-menu .hs-t{font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;padding:6px 10px}' +
      '.hs-menu .hs-cur{padding:4px 10px 10px;font-weight:900;font-size:15px}' +
      '.hs-menu button{display:block;width:100%;text-align:left;background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:10px;padding:9px 11px;margin:5px 0;font-weight:800;font-size:13px;color:#4338ca;cursor:pointer;font-family:inherit}' +
      '.hs-menu button:hover{background:#eef2ff;border-color:#a5b4fc}' +
      '.hs-menu a{display:block;padding:8px 10px 4px;font-size:13px;font-weight:800;color:#6366f1;text-decoration:none}' +
      '.hs-menu .hs-none{font-size:12.5px;color:#64748b;padding:2px 10px 6px;line-height:1.5}' +
      '.hs-ov{position:fixed;inset:0;z-index:100002;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:inherit}' +
      '.hs-box{background:#fff;color:#0f172a;border-radius:18px;max-width:440px;width:100%;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.3)}' +
      '.hs-box h3{margin:0 0 8px;font-size:18px;font-weight:900}' +
      '.hs-box p{margin:0 0 10px;font-size:13.5px;color:#475569;line-height:1.55}' +
      '.hs-box ul{margin:0 0 12px 18px;padding:0;font-size:13px;color:#334155;line-height:1.6}' +
      '.hs-box label.hs-chk{display:flex;gap:8px;align-items:flex-start;font-size:13px;font-weight:700;color:#334155;margin:4px 0 12px;cursor:pointer}' +
      '.hs-box label.hs-chk input{margin-top:2px;width:16px;height:16px}' +
      '.hs-box .hs-code{width:100%;box-sizing:border-box;padding:10px 13px;border:2px solid #e2e8f0;border-radius:10px;font-size:15px;letter-spacing:.12em;margin:4px 0 6px;font-family:inherit}' +
      '.hs-box .hs-err{min-height:18px;font-size:12.5px;font-weight:800;color:#b91c1c;margin-bottom:8px}' +
      '.hs-box .hs-row{display:flex;gap:10px}' +
      '.hs-box .hs-row button{flex:1;padding:11px;border-radius:11px;border:none;font-weight:800;font-size:14px;cursor:pointer;font-family:inherit}' +
      '.hs-box .hs-cancel{background:#f1f5f9;color:#334155}' +
      '.hs-box .hs-go{background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff}' +
      '.hs-box .hs-go:disabled{opacity:.55;cursor:wait}' +
      '.hs-toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:11px 18px;border-radius:12px;font-weight:700;font-size:13px;z-index:100003;font-family:inherit}';
    document.head.appendChild(st);
  }

  function load() {
    return req('GET', base()).then(function (j) { INFO = j.data; return INFO; });
  }

  function closeMenu() { var m = document.getElementById('hs-menu'); if (m && m.parentNode) m.parentNode.removeChild(m); }

  function openMenu(pill, ev) {
    if (ev) ev.stopPropagation();
    if (document.getElementById('hs-menu')) { closeMenu(); return; }
    var I = INFO;
    if (!I) return;
    var m = document.createElement('div');
    m.id = 'hs-menu';
    m.className = 'hs-menu';
    var opts = I.switchTo || [];
    m.innerHTML = '<div class="hs-t">Current session</div><div class="hs-cur">&#128197; ' + esc(label(I.current)) + '</div>' +
      (opts.length ? opts.map(function (o) {
        return '<button type="button" data-s="' + esc(o.session) + '">' + (o.direction === 'next' ? 'Switch to ' : 'Switch back to ') + esc(o.label || label(o.session)) + ' &rarr;</button>';
      }).join('') : '<div class="hs-none">' + esc(label(I.next)) + ' is not created yet. Create it on the New Session page.</div>') +
      '<a href="sessions.html">&#128197; New Session page (create, promote) &rarr;</a>';
    document.body.appendChild(m);
    var b = pill.getBoundingClientRect();
    m.style.top = (b.bottom + 8 + window.scrollY) + 'px';
    m.style.left = Math.max(8, Math.min(b.left + window.scrollX, window.innerWidth - m.offsetWidth - 8)) + 'px';
    Array.prototype.forEach.call(m.querySelectorAll('button[data-s]'), function (btn) {
      btn.onclick = function () { closeMenu(); openSwitch(btn.getAttribute('data-s')); };
    });
    setTimeout(function () {
      document.addEventListener('click', function close(e) {
        if (!m.contains(e.target)) { closeMenu(); document.removeEventListener('click', close); }
      });
    }, 0);
  }

  /** The switch dialog: what happens, (forward) tell parents, and the owner's code - asked every time. */
  function openSwitch(session) {
    style();
    var I = INFO || {};
    var forward = session === I.next;
    var cur = I.current;
    var fees = !I.fees || I.fees.inUse || I.fees.current;   // a school without fees sees nothing about dues
    var ov = document.createElement('div');
    ov.className = 'hs-ov';
    ov.innerHTML = '<div class="hs-box">' +
      '<h3>' + (forward ? 'Switch to ' : 'Switch back to ') + esc(label(session)) + '?</h3>' +
      (forward
        ? '<p>' + esc(label(session)) + ' becomes the current session for the whole school (website and parent app).</p>' +
          '<ul><li>Promoted students move to their new class everywhere.</li>' +
          '<li>Students not promoted stay in ' + esc(label(cur)) + ' &mdash; promote them later, or make them inactive.</li>' +
          (fees ? '<li>Unpaid ' + esc(label(cur)) + ' fees show as old dues and can still be collected.</li>' : '') + '</ul>' +
          (fees ? '<label class="hs-chk"><input type="checkbox" id="hs-notify" checked> Tell parents in the app about unpaid ' + esc(label(cur)) + ' fees</label>' : '')
        : '<p>' + esc(label(session)) + ' becomes the current session again. Every student goes back to their ' + esc(label(session)) +
          ' class. Nothing is deleted: promotions' + (fees ? ' and payments' : '') + ' of ' + esc(label(cur)) + ' stay, and you can switch forward again.</p>') +
      '<div style="font-size:12px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:.04em">Owner\'s security code</div>' +
      '<input type="password" class="hs-code" id="hs-code" autocomplete="off">' +
      '<div class="hs-err" id="hs-err"></div>' +
      '<div class="hs-row"><button type="button" class="hs-cancel" id="hs-cancel">Cancel</button>' +
      '<button type="button" class="hs-go" id="hs-go">' + (forward ? 'Switch to ' : 'Switch back to ') + esc(session) + '</button></div></div>';
    document.body.appendChild(ov);
    var code = ov.querySelector('#hs-code');
    var err = ov.querySelector('#hs-err');
    var go = ov.querySelector('#hs-go');
    setTimeout(function () { code.focus(); }, 50);
    function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
    ov.querySelector('#hs-cancel').onclick = close;
    code.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
    go.onclick = function () {
      var c = code.value.trim();
      if (!c) { err.textContent = 'Enter the security code'; code.focus(); return; }
      var notify = ov.querySelector('#hs-notify');
      go.disabled = true; err.textContent = '';
      req('POST', base() + '/switch', { session: session, notifyParents: notify ? notify.checked : false, deleteCode: c })
        .then(function (r) {
          close();
          var t = document.createElement('div');
          t.className = 'hs-toast';
          t.textContent = r.message || ('Now in ' + session);
          document.body.appendChild(t);
          try { sessionStorage.removeItem('feeViewSession'); } catch (e) { /* */ }
          setTimeout(function () { window.location.reload(); }, 900);
        })
        .catch(function (e) {
          go.disabled = false;
          var m = e.message || 'Could not switch';
          if (m === 'Incorrect code') m = 'That code is not right. Try again.';
          if (m === 'DELETE_CODE_REQUIRED') m = 'Enter the security code';
          err.textContent = m;
          code.select();
        });
    };
  }

  function mount(el, opts) {
    if (!el) return Promise.resolve(null);
    style();
    opts = opts || {};
    return load().then(function (I) {
      el.innerHTML = '<button type="button" class="hs-pill" id="hs-pill" title="Change the school\'s current session">&#128197; Session ' + esc(label(I.current)) + ' &#9662;</button>';
      var pill = el.querySelector('#hs-pill');
      pill.onclick = function (ev) { openMenu(pill, ev); };
      if (opts.onInfo) opts.onInfo(I);
      return I;
    }).catch(function () { el.innerHTML = ''; return null; });   // offline, or no permission: no pill
  }

  window.HSSession = {
    mount: mount,
    openSwitch: function (session) { return (INFO ? Promise.resolve(INFO) : load()).then(function () { openSwitch(session); }); },
    info: function () { return INFO; },
  };
})();
