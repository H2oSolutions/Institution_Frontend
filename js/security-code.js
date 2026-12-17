// js/security-code.js — the owner's security code for changes that need it (class change,
// making a student active / inactive, deleting). The server says when it needs the code
// (DELETE_CODE_REQUIRED); only then is it asked for. A code that worked is kept 15 minutes.
(function () {
  'use strict';
  var cache = { code: null, at: 0 };
  var KEEP_MS = 15 * 60 * 1000;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function ask(note) {
    return new Promise(function (resolve, reject) {
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit';
      ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:360px;width:100%;padding:26px;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
        '<div style="font-weight:800;font-size:1.1rem;color:#1f2937;margin-bottom:6px">&#128274; Security code</div>' +
        '<div style="font-size:.85rem;color:#6b7280;margin-bottom:' + (note ? '8px' : '16px') + '">This change needs the owner\'s security code.</div>' +
        (note ? '<div style="font-size:.82rem;color:#b91c1c;font-weight:700;margin-bottom:12px">' + esc(note) + '</div>' : '') +
        '<input type="password" id="sec-code-input" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px 14px;border:2px solid #e5e7eb;border-radius:10px;font-size:1rem;letter-spacing:.1em;margin-bottom:16px">' +
        '<div style="display:flex;gap:10px">' +
          '<button type="button" id="sec-code-cancel" style="flex:1;padding:10px;border-radius:10px;border:none;background:#f3f4f6;color:#374151;font-weight:700;cursor:pointer">Cancel</button>' +
          '<button type="button" id="sec-code-ok" style="flex:1;padding:10px;border-radius:10px;border:none;background:#4f46e5;color:#fff;font-weight:700;cursor:pointer">Confirm</button>' +
        '</div></div>';
      document.body.appendChild(ov);
      var input = ov.querySelector('#sec-code-input');
      setTimeout(function () { input.focus(); }, 50);
      function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
      ov.querySelector('#sec-code-cancel').onclick = function () { close(); reject(new Error('Cancelled')); };
      ov.querySelector('#sec-code-ok').onclick = function () { var v = input.value.trim(); if (!v) { input.focus(); return; } close(); resolve(v); };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') ov.querySelector('#sec-code-ok').click(); });
    });
  }

  /**
   * withSecurityCode(function (code) { return apiPut(url, code ? {...body, deleteCode: code} : body, true); })
   * Resolves with the call's answer; rejects with "Not changed (no security code)" if the code is not given.
   */
  window.withSecurityCode = function (call) {
    var cached = cache.code && (Date.now() - cache.at) < KEEP_MS ? cache.code : null;
    function attempt(code, left) {
      return Promise.resolve().then(function () { return call(code); }).then(function (r) {
        if (code) { cache.code = code; cache.at = Date.now(); }
        return r;
      }).catch(function (e) {
        var m = e && e.message;
        if ((m !== 'DELETE_CODE_REQUIRED' && m !== 'Incorrect code') || left <= 0) throw e;
        cache.code = null;
        return ask(m === 'Incorrect code' && code ? 'That code is not right. Try again.' : null).then(function (c) { return attempt(c, left - 1); });
      });
    }
    return attempt(cached, 3).catch(function (e) {
      if (e && e.message === 'Cancelled') throw new Error('Not changed (no security code)');
      throw e;
    });
  };
  window.securityCodeBody = function (body, code) { var b = {}; for (var k in body) b[k] = body[k]; if (code) b.deleteCode = code; return b; };
  window.securityCodeHeader = function (code) { return code ? { 'x-delete-code': code } : {}; };
})();
