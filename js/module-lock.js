// js/module-lock.js — premium module lock (module store, Dec 2026)
// Put on a module page AFTER config-v2.js:
//   <script src="js/module-lock.js" data-module="expense"></script>
// - data-module set: asks /subscription/status once; if that module is not active, the page is covered
//   with a lock card ("your data is safe" + Get it in Premium).
// - Any API answer 403 with a module code (NO_SUBSCRIPTION / PLAN_INSUFFICIENT / SUBSCRIPTION_EXPIRED) for THIS
//   page's module shows the same card, so a module that ends while the page is open locks too. An answer about
//   another module does not: the I-Card page asks Fee Management for unpaid fees, and a school without Fee
//   Management saw "Fee Management is locked" over its I-Cards. (Pages without data-module: any module.)
// Nothing is deleted when a module is locked: it opens again with everything in place once it is active.
(function () {
  'use strict';
  var me = document.currentScript;
  var MODULE = (me && me.getAttribute('data-module')) || '';
  var NAMES = { fee: 'Fee Management', icard: 'I-Card Management', exam: 'Exam Management', expense: 'Expense Management', activity: 'Activity Management' };
  var ICONS = { fee: '💰', icard: '🪪', exam: '📝', expense: '🧾', activity: '🏆' };
  var CODES = { NO_SUBSCRIPTION: 1, PLAN_INSUFFICIENT: 1, SUBSCRIPTION_EXPIRED: 1 };
  var shown = false;

  function isStaff() { try { return localStorage.getItem('userType') === 'staff'; } catch (e) { return false; } }
  function token() { try { return localStorage.getItem('token'); } catch (e) { return null; } }
  function base() { return (typeof API_BASE_URL !== 'undefined' && API_BASE_URL) || ''; }
  function fmt(d) { try { return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function css() {
    if (document.getElementById('ml-style')) return;
    var s = document.createElement('style'); s.id = 'ml-style';
    s.textContent =
      '#ml-lock{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;' +
      'background:rgba(15,23,42,.55);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);font-family:Inter,system-ui,sans-serif}' +
      '#ml-lock .ml-card{background:#fff;color:#0f172a;max-width:430px;width:100%;border-radius:22px;padding:30px 26px 24px;text-align:center;' +
      'box-shadow:0 30px 80px rgba(0,0,0,.35);animation:mlIn .25s ease-out}' +
      '@keyframes mlIn{from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}}' +
      '#ml-lock .ml-ico{width:68px;height:68px;margin:0 auto 14px;border-radius:20px;display:flex;align-items:center;justify-content:center;font-size:32px;' +
      'background:linear-gradient(135deg,#fde68a,#f59e0b);position:relative}' +
      '#ml-lock .ml-ico b{position:absolute;right:-8px;bottom:-8px;font-size:22px;background:#fff;border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.15)}' +
      '#ml-lock h2{margin:0 0 6px;font-size:1.3rem;font-weight:800}' +
      '#ml-lock p{margin:0 0 10px;color:#475569;font-size:.93rem;line-height:1.5}' +
      '#ml-lock .ml-safe{display:inline-flex;align-items:center;gap:6px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;border-radius:999px;padding:6px 12px;font-size:.8rem;font-weight:700;margin:4px 0 18px}' +
      '#ml-lock .ml-btns{display:flex;flex-direction:column;gap:9px}' +
      '#ml-lock a{display:block;text-decoration:none;border-radius:12px;padding:12px 16px;font-weight:800;font-size:.95rem}' +
      '#ml-lock .ml-go{background:linear-gradient(135deg,#f59e0b,#fbbf24);color:#111;box-shadow:0 6px 18px rgba(245,158,11,.35)}' +
      '#ml-lock .ml-back{background:#f1f5f9;color:#334155}';
    document.head.appendChild(s);
  }

  function show(mod, code, expiredOn) {
    if (shown) return; shown = true;
    mod = mod || MODULE;
    var name = NAMES[mod] || 'This module';
    var expired = code === 'SUBSCRIPTION_EXPIRED';
    var staff = isStaff();
    var draw = function () {
      css();
      var d = document.createElement('div'); d.id = 'ml-lock'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
      var line = expired
        ? esc(name) + ' ended on <b>' + esc(fmt(expiredOn)) + '</b>.'
        : esc(name) + ' is not active for your school yet.';
      var ask = staff
        ? 'Please ask your school admin to ' + (expired ? 'renew' : 'get') + ' it from Premium on the dashboard.'
        : (expired ? 'Renew it to carry on from where you left off.' : 'Get it from Premium to start using it.');
      d.innerHTML = '<div class="ml-card">' +
        '<div class="ml-ico">' + (ICONS[mod] || '✦') + '<b>🔒</b></div>' +
        '<h2>' + esc(name) + ' is locked</h2>' +
        '<p>' + line + ' ' + ask + '</p>' +
        '<div class="ml-safe">✓ All your data is safe</div>' +
        '<div class="ml-btns">' +
        (staff ? '' : '<a class="ml-go" href="premium-payment.html?modules=' + encodeURIComponent(mod) + '">' + (expired ? 'Renew in Premium →' : 'Get it in Premium →') + '</a>') +
        '<a class="ml-back" href="' + (staff ? 'staff-dashboard.html' : 'dashboard.html') + '">← Back to dashboard</a>' +
        '</div></div>';
      document.body.appendChild(d);
      document.documentElement.style.overflow = 'hidden';
    };
    if (document.body) draw(); else document.addEventListener('DOMContentLoaded', draw);
  }

  // 403 from any module route → lock card
  if (window.fetch && !window.fetch.__ml) {
    var orig = window.fetch;
    var wrapped = function () {
      return orig.apply(this, arguments).then(function (res) {
        if (res && res.status === 403 && !shown) {
          res.clone().json().then(function (b) {
            if (b && CODES[b.code] && b.module && (!MODULE || b.module === MODULE)) show(b.module, b.code, b.expiredOn);
          }).catch(function () {});
        }
        return res;
      });
    };
    wrapped.__ml = true;
    window.fetch = wrapped;
  }

  // Up-front check for the page's own module
  if (MODULE && token()) {
    fetch(base() + '/subscription/status', { headers: { Authorization: 'Bearer ' + token() } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        if (!b || !b.success) return;                          // could not check: the server still guards every call
        var m = b.data && b.data.modules && b.data.modules[MODULE];
        if (!b.data) return show(MODULE, 'NO_SUBSCRIPTION');
        if (m && !m.active) show(MODULE, m.expiredOn ? 'SUBSCRIPTION_EXPIRED' : 'PLAN_INSUFFICIENT', m.expiredOn);
      })
      .catch(function () {});
  }

  window.HSModuleLock = { show: show };
})();
