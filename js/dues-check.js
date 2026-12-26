// js/dues-check.js — before ID cards (and later a TC): a popup when some of the students have fees
// unpaid (this session till today + earlier sessions). The school can cancel or go ahead.
//   HSDues.confirmBefore(studentIds, 'print the ID cards').then(function (go) { if (go) ... });
// If the check cannot be done (no internet, old fee system, no Fee Management, no permission) it simply goes ahead.
(function () {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rs(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }

  function check(ids) {
    var base = typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '';
    var token = (typeof getAuthToken === 'function') ? getAuthToken() : localStorage.getItem('token');
    return fetch(base + '/fee-collection/dues-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ studentIds: ids }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || j.success === false) throw new Error(j.message || ('Request failed (' + r.status + ')'));
        return j.data || {};
      });
    });
  }

  function popup(d, total, what) {
    return new Promise(function (resolve) {
      var rows = d.students || [];
      var ov = document.createElement('div');
      ov.id = 'dues-popup';
      ov.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      var list = rows.map(function (r) {
        var old = r.previous > 0 ? '<div style="font-size:11.5px;color:#b45309;font-weight:700">incl. ' + rs(r.previous) + ' of ' + esc((r.previousSessions || []).join(', ')) + '</div>' : '';
        var sub = [r.isActive === false ? 'Inactive (left / passed out)' : '', r.className ? esc(r.className) : '', r.rollNo ? 'Roll ' + esc(r.rollNo) : '', r.fatherName ? 'S/O ' + esc(r.fatherName) : '']
          .filter(Boolean).join(' &middot; ');
        return '<tr><td style="padding:7px 8px;border-bottom:1px solid #f1f5f9;color:#0f172a"><b style="color:#0f172a">' + esc(r.name) + '</b>' +
          (sub ? '<div style="font-size:11.5px;color:#64748b">' + sub + '</div>' : '') + '</td>' +
          '<td style="padding:7px 8px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap"><b style="color:#b91c1c">' + rs(r.total) + '</b>' + old + '</td></tr>';
      }).join('');
      ov.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="dues-popup-title" style="background:#fff;color:#0f172a;text-align:left;border-radius:16px;max-width:520px;width:100%;max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
        '<div style="padding:20px 22px 10px">' +
          '<div id="dues-popup-title" style="font-weight:900;font-size:18px;color:#b91c1c">&#9888; Fee not submitted</div>' +
          '<div style="font-size:13.5px;color:#334155;margin-top:6px;line-height:1.45">' +
            '<b style="color:#0f172a">' + rows.length + '</b> of the ' + total + ' student' + (total === 1 ? '' : 's') + ' chosen ' + (rows.length === 1 ? 'has' : 'have') + ' fees unpaid' +
            ' &mdash; ' + rs(d.total) + ' in all (this session till today, and earlier sessions).</div></div>' +
        '<div style="overflow:auto;padding:0 22px;flex:1"><table style="width:100%;border-collapse:collapse;font-size:13px">' + list + '</table></div>' +
        '<div style="padding:14px 22px 20px;display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;border-top:1px solid #f1f5f9">' +
          '<button type="button" id="dues-cancel" style="padding:10px 18px;border-radius:10px;border:1.5px solid #cbd5e1;background:#fff;color:#0f172a;font-weight:800;cursor:pointer;font-family:inherit">Cancel</button>' +
          '<button type="button" id="dues-proceed" style="padding:10px 18px;border-radius:10px;border:0;background:#b91c1c;color:#fff;font-weight:800;cursor:pointer;font-family:inherit">Proceed &mdash; ' + esc(what) + '</button>' +
        '</div></div>';
      document.body.appendChild(ov);
      function done(go) {
        document.removeEventListener('keydown', onKey);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        resolve(go);
      }
      function onKey(e) { if (e.key === 'Escape') done(false); }
      document.addEventListener('keydown', onKey);
      ov.querySelector('#dues-cancel').onclick = function () { done(false); };
      ov.querySelector('#dues-proceed').onclick = function () { done(true); };
      ov.addEventListener('click', function (e) { if (e.target === ov) done(false); });
      setTimeout(function () { ov.querySelector('#dues-cancel').focus(); }, 30);
    });
  }

  window.HSDues = {
    // resolves true to go ahead, false when the school cancels
    confirmBefore: function (studentIds, what) {
      var ids = (studentIds || []).map(String).filter(Boolean);
      if (!ids.length) return Promise.resolve(true);
      return check(ids).then(function (d) {
        if (!d.students || !d.students.length) return true;
        return popup(d, ids.length, what || 'continue');
      }, function (e) {
        if (window.console) console.warn('Fee check skipped:', e && e.message);
        return true;
      });
    },
    _check: check,
  };
})();
