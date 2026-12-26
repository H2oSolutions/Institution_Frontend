'use strict';

var API_FEE_HEADS        = API_BASE_URL + '/fee/heads';
var API_FEE_STRUCTURE    = API_BASE_URL + '/fee/structure';
var API_FEE_STATUS       = API_BASE_URL + '/fee/status';
var API_FEE_PAY          = API_BASE_URL + '/fee/pay';
var API_FEE_PAY_BULK     = API_BASE_URL + '/fee/pay/bulk';
var API_TRANSPORT_ROUTES = API_BASE_URL + '/transport/routes';
var API_TRANSPORT_BUSES  = API_BASE_URL + '/transport/buses';
var API_TRANSPORT_ASSIGN = API_BASE_URL + '/transport/assign';
var API_TRANSPORT_STATS  = API_BASE_URL + '/transport/route-stats';
var API_TRANSPORT_ROSTER = API_BASE_URL + '/transport/bus-roster';
var API_FEE_CONCESSIONS  = API_BASE_URL + '/fee/concessions';
var API_FEE_DELETE_PROTECTION_STATUS = API_BASE_URL + '/fee/delete-protection/status';
var API_FEE_DELETE_PROTECTION        = API_BASE_URL + '/fee/delete-protection';
var API_SESSIONS                     = API_BASE_URL + '/sessions';


// ══════════════════════════════════════════════
//  FEE DELETE/EDIT PROTECTION
// ══════════════════════════════════════════════
var _deleteCodeCache     = undefined; // undefined = not fetched yet, null = protection off, string = cached code
var _deleteCodeCachedAt  = 0;
var DELETE_CODE_CACHE_MS = 15 * 60 * 1000; // re-ask every 15 minutes

function checkDeleteProtectionStatus() {
  return apiGet(API_FEE_DELETE_PROTECTION_STATUS, true)
    .then(function(res) { return !!(res.success && res.data.enabled); })
    .catch(function() { return false; }); // fail-open if the status check itself errors
}

// Resolves with the code string if protection is on, or null if it's off.
// Rejects only if the user cancels. Caches the entered code for 15 minutes
// so staff aren't re-prompted on every single edit/delete.
function getDeleteProtectionCode() {
  if (_deleteCodeCache !== undefined && (Date.now() - _deleteCodeCachedAt) < DELETE_CODE_CACHE_MS) {
    return Promise.resolve(_deleteCodeCache);
  }
  return checkDeleteProtectionStatus().then(function(isOn) {
    if (!isOn) { _deleteCodeCache = null; _deleteCodeCachedAt = Date.now(); return null; }
    return new Promise(function(resolve, reject) {
      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px;';
      overlay.innerHTML =
        '<div style="background:#fff;border-radius:16px;max-width:360px;width:100%;padding:28px;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:Inter,sans-serif;">' +
          '<div style="font-weight:800;font-size:1.1rem;color:#1f2937;margin-bottom:6px;">\ud83d\udd12 Security code</div>' +
          '<div style="font-size:.85rem;color:#6b7280;margin-bottom:16px;">Enter the code to edit or delete this fee receipt.</div>' +
          '<input type="text" id="dpc-input" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px 14px;border:2px solid #e5e7eb;border-radius:10px;font-size:1rem;letter-spacing:.1em;margin-bottom:16px;">' +
          '<div style="display:flex;gap:10px;">' +
            '<button id="dpc-cancel" style="flex:1;padding:10px;border-radius:10px;border:none;background:#f3f4f6;color:#374151;font-weight:700;cursor:pointer;">Cancel</button>' +
            '<button id="dpc-submit" style="flex:1;padding:10px;border-radius:10px;border:none;background:#4f46e5;color:#fff;font-weight:700;cursor:pointer;">Confirm</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(overlay);
      var input = overlay.querySelector('#dpc-input');
      setTimeout(function() { input.focus(); }, 50);
      function cleanup() { document.body.removeChild(overlay); }
      overlay.querySelector('#dpc-cancel').onclick = function() { cleanup(); reject(new Error('Cancelled')); };
      overlay.querySelector('#dpc-submit').onclick = function() {
        var val = input.value.trim();
        if (!val) { input.focus(); return; }
        _deleteCodeCache = val; _deleteCodeCachedAt = Date.now();
        cleanup(); resolve(val);
      };
      input.addEventListener('keydown', function(e) { if (e.key === 'Enter') overlay.querySelector('#dpc-submit').click(); });
    });
  });
}

// Thin wrappers around apiDelete/apiPut for fee-payment calls specifically —
// auto-clear the cached code if the server says it was wrong, so the NEXT
// attempt re-prompts instead of silently failing again for 15 minutes.
function apiDeleteFeePayment(url, code) {
  return apiDelete(url, true, code ? {'x-delete-code': code} : {})
    .catch(function(e) {
      if (e && (e.message === 'Incorrect code' || e.message === 'DELETE_CODE_REQUIRED')) _deleteCodeCache = undefined;
      throw e;
    });
}
function apiPutFeePayment(url, body, code) {
  var b = Object.assign({}, body, { deleteCode: code });
  return apiPut(url, b, true).catch(function(e) {
    if (e && (e.message === 'Incorrect code' || e.message === 'DELETE_CODE_REQUIRED')) _deleteCodeCache = undefined;
    throw e;
  });
}

// Asks for the owner's security code (no status check first: only called after the server asked).
function askSecurityCode(note) {
  return new Promise(function(resolve, reject) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML =
      '<div style="background:#fff;border-radius:16px;max-width:360px;width:100%;padding:28px;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:Inter,sans-serif;">' +
        '<div style="font-weight:800;font-size:1.1rem;color:#1f2937;margin-bottom:6px;">\ud83d\udd12 Security code</div>' +
        '<div style="font-size:.85rem;color:#6b7280;margin-bottom:' + (note ? '8px' : '16px') + ';">This change needs the owner\'s security code.</div>' +
        (note ? '<div style="font-size:.82rem;color:#b91c1c;font-weight:700;margin-bottom:12px;">' + escH(note) + '</div>' : '') +
        '<input type="password" id="dpc-input" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px 14px;border:2px solid #e5e7eb;border-radius:10px;font-size:1rem;letter-spacing:.1em;margin-bottom:16px;">' +
        '<div style="display:flex;gap:10px;">' +
          '<button id="dpc-cancel" style="flex:1;padding:10px;border-radius:10px;border:none;background:#f3f4f6;color:#374151;font-weight:700;cursor:pointer;">Cancel</button>' +
          '<button id="dpc-submit" style="flex:1;padding:10px;border-radius:10px;border:none;background:#4f46e5;color:#fff;font-weight:700;cursor:pointer;">Confirm</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    var input = overlay.querySelector('#dpc-input');
    setTimeout(function() { input.focus(); }, 50);
    function cleanup() { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }
    overlay.querySelector('#dpc-cancel').onclick = function() { cleanup(); reject(new Error('Cancelled')); };
    overlay.querySelector('#dpc-submit').onclick = function() {
      var val = input.value.trim();
      if (!val) { input.focus(); return; }
      cleanup(); resolve(val);
    };
    input.addEventListener('keydown', function(e) { if (e.key === 'Enter') overlay.querySelector('#dpc-submit').click(); });
  });
}

// Runs call(code). If the server asks for the owner's security code (or the code was wrong), asks and
// tries again. A code that worked is remembered for 15 minutes (as for receipts).
function withCode(call) {
  var cached = (typeof _deleteCodeCache === 'string' && (Date.now() - _deleteCodeCachedAt) < DELETE_CODE_CACHE_MS) ? _deleteCodeCache : null;
  function attempt(code, triesLeft) {
    return call(code).then(function(r) {
      if (code) { _deleteCodeCache = code; _deleteCodeCachedAt = Date.now(); }
      return r;
    }).catch(function(e) {
      var m = e && e.message;
      if ((m !== 'DELETE_CODE_REQUIRED' && m !== 'Incorrect code') || triesLeft <= 0) throw e;
      _deleteCodeCache = undefined;
      return askSecurityCode(m === 'Incorrect code' && code ? 'That code is not right. Try again.' : null)
        .then(function(c) { return attempt(c, triesLeft - 1); });
    });
  }
  return attempt(cached, 3).catch(function(e) {
    if (e && e.message === 'Cancelled') { var x = new Error('Not changed (no security code)'); x.cancelled = true; throw x; }
    throw e;
  });
}
function codeHeader(code) { return code ? { 'x-delete-code': code } : {}; }
function withCodeBody(body, code) { return code ? Object.assign({}, body, { deleteCode: code }) : body; }

var MONTHS       = ['January','February','March','April','May','June','July','August','September','October','November','December'];
var SHORT_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

var feeHeads          = [];
var classes           = [];
var allStudents       = [];
var transportRoutes   = [];
var routeBusCache     = {};
var routeStuCache     = {};
var fbs               = {};
var startMonth        = 3;
var transportFbs      = {};   // Tab 3: the session chosen there
var routeMonths       = {};   // Tab 2: months a route is charged, in the session this page shows
var feeStatusData     = [];
var filteredStatus    = [];
var expandedStudentId = null;
var fhEditId          = null;
var currentSession    = '';
var lastReceiptData   = null;
var feeStatusDirty = false;

var pendingBusSelections = {};

var PAY_REG = {};
var payIdx  = 0;
function regPay(d) { var k = 'p' + (payIdx++); PAY_REG[k] = d; return k; }

var FLEET_REG = {};
var fleetIdx  = 0;
var BUS_DIR_REG = {};
var busDirIdx   = 0;
function regBusDir(d) { var k = 'bd' + (busDirIdx++); BUS_DIR_REG[k] = d; return k; }
function regFleet(d) { 
  var k = 'f' + (fleetIdx++); 
  FLEET_REG[k] = d; 
  return k; 
}

var pendingSinglePay   = null;
var bulkMap            = {};
var bulkStudentId      = null;

var regBulkMap         = {};
var regBulkStudentId   = null;
var currentBulkMode    = 'transport';

// Auto-due months the user has UNTICKED in the checkout panel (so they aren't paid).
// Keyed by studentId → { 'reg'|'trn': { monthIndex: true } }
var autoDueExcluded    = {};
function isAutoExcluded(sid, type, mi) {
  return !!(autoDueExcluded[sid] && autoDueExcluded[sid][type] && autoDueExcluded[sid][type][mi]);
}
function toggleAutoDue(sid, type, mi, checked) {
  if (!autoDueExcluded[sid]) autoDueExcluded[sid] = {};
  if (!autoDueExcluded[sid][type]) autoDueExcluded[sid][type] = {};
  if (checked) delete autoDueExcluded[sid][type][mi];
  else autoDueExcluded[sid][type][mi] = true;
  var amtInput = document.getElementById((type === 'reg' ? 'reg' : 'trn') + '-amount-' + sid);
  if (amtInput) amtInput.dataset.touched = '';
  calcLiveCheckout(sid, type);
}

var pendingMonthPay    = null;
var pendingMonthEdit   = null;
var pendingMonthDelete = null;

// ══════════════════════════════════════════════
//  SESSIONS — the school's current session comes from the server (it changes only when the school
//  switches it on the Sessions page with the owner's code, never by the calendar). The page can also
//  show a previous session (to collect old dues) or the next one (being set up).
// ══════════════════════════════════════════════
var SESSION_INFO = null;

function dateSessionOf(d) {
  var mo = d.getMonth() + 1, y = d.getFullYear();
  return mo >= 4 ? (y + '-' + String(y + 1).slice(2)) : ((y - 1) + '-' + String(y).slice(2));
}
function sessionLabelOf(s) { var p = String(s || '').split('-'); return p.length === 2 ? p[0] + ' - 20' + p[1] : String(s || ''); }
function sessionPosition(s) {
  if (!SESSION_INFO) return 'current';
  if (s === SESSION_INFO.current) return 'current';
  return String(s) < String(SESSION_INFO.current) ? 'past' : 'next';
}
window.sessionPosition = sessionPosition;

function loadSessionInfo(fallback) {
  return new Promise(function(resolve) {
    var done = false;
    var t = setTimeout(function() { if (!done) { done = true; resolve(fallback); } }, 6000);
    apiGet(API_SESSIONS, true).then(function(r) {
      if (done) return;
      done = true; clearTimeout(t);
      SESSION_INFO = (r && r.data && r.data.current) ? r.data : null;   // an older server answers without sessions
      window.SESSION_INFO = SESSION_INFO;
      var view = null;
      try { view = sessionStorage.getItem('feeViewSession'); } catch (e) {}
      var known = SESSION_INFO && (SESSION_INFO.sessions || []).some(function(x) { return x.session === view; });
      resolve(known ? view : (SESSION_INFO ? SESSION_INFO.current : fallback));
    }).catch(function() { if (!done) { done = true; clearTimeout(t); resolve(fallback); } });
  });
}

function refreshSessionInfo() {
  return apiGet(API_SESSIONS, true).then(function(r) {
    if (r && r.data && r.data.current) SESSION_INFO = r.data;
    window.SESSION_INFO = SESSION_INFO;
    buildSessionDropdown(document.getElementById('fs-session').value || currentSession);
    renderSessionBanner();
  }).catch(function() {});
}

function switchViewSession(s, openStudentId, openClassId) {
  try {
    if (SESSION_INFO && s === SESSION_INFO.current) sessionStorage.removeItem('feeViewSession');
    else sessionStorage.setItem('feeViewSession', s);
    if (openStudentId) sessionStorage.setItem('feeOpenStudent', openStudentId);
    if (openClassId) sessionStorage.setItem('feeOpenClass', openClassId); else sessionStorage.removeItem('feeOpenClass');
  } catch (e) {}
  window.location.reload();
}

// After "Collect old dues" switched the session: go straight to that student in Fee Status (Tab 4)
function openStudentAfterSwitch() {
  var sid = null, cls = null, tab = null;
  try { sid = sessionStorage.getItem('feeOpenStudent'); cls = sessionStorage.getItem('feeOpenClass'); sessionStorage.removeItem('feeOpenClass');
    tab = sessionStorage.getItem('feeOpenTab'); sessionStorage.removeItem('feeOpenTab'); } catch (e) {}
  // the Sessions page sends the school to Fee Setup / Transport of the next session
  if (tab && /^[1-8]$/.test(tab) && !sid) { switchTab(Number(tab)); return; }
  if (!sid) return;
  switchTab(4);
  var sel = document.getElementById('st-class');
  if (sel && cls && Array.prototype.some.call(sel.options, function(o) { return o.value === cls; })) sel.value = cls;
  loadFeeStatus();   // opens the student (fee-receipts.js reads feeOpenStudent)
}
window.switchViewSession = switchViewSession;

function toggleSessionMenu(ev) {
  if (ev) ev.stopPropagation();
  var old = document.getElementById('session-menu');
  if (old) { old.parentNode.removeChild(old); return; }
  var list = sessionList();
  var m = document.createElement('div');
  m.id = 'session-menu';
  m.className = 'session-menu';
  var sw = (SESSION_INFO && SESSION_INFO.switchTo) || [];
  m.innerHTML = '<div class="sm-title">Look at session</div>' + list.filter(function(o) { return o.prepared !== false; }).map(function(o) {
    var what = o.position === 'current' ? 'Current session' : o.position === 'past' ? 'Finished &middot; old dues' : 'Next &middot; being set up';
    return '<button type="button" class="' + (o.session === currentSession ? 'on' : '') + '" onclick="switchViewSession(\'' + o.session + '\')"><b>' + escH(sessionLabelOf(o.session)) + '</b><span>' + what + '</span></button>';
  }).join('') +
  (sw.length && window.HSSession ? '<div class="sm-title" style="margin-top:6px">Change the school\'s current session</div>' + sw.map(function(o) {
    return '<button type="button" onclick="HSSession.openSwitch(\'' + o.session + '\')"><b>' + (o.direction === 'next' ? 'Switch to ' : 'Switch back to ') + escH(sessionLabelOf(o.session)) + '</b><span>Owner\'s security code</span></button>';
  }).join('') : '') +
  '<a class="sm-link" href="sessions.html">&#128197; New session &amp; promoting students &rarr;</a>';
  document.body.appendChild(m);
  var b = document.getElementById('header-session-badge').getBoundingClientRect();
  m.style.top = (b.bottom + 6 + window.scrollY) + 'px';
  m.style.right = Math.max(8, window.innerWidth - b.right) + 'px';
  setTimeout(function() {
    document.addEventListener('click', function close(e) {
      if (!m.contains(e.target)) { if (m.parentNode) m.parentNode.removeChild(m); document.removeEventListener('click', close); }
    });
  }, 0);
}

function renderSessionBanner() {
  var el = document.getElementById('session-banner');
  if (!el) return;
  var I = SESSION_INFO;
  if (!I) { el.innerHTML = ''; return; }
  var pos = sessionPosition(currentSession);
  var html = '';
  if (pos === 'past') {
    html += '<div class="ses-banner ses-past"><b>&#128197; You are looking at ' + escH(sessionLabelOf(currentSession)) + ' &mdash; a finished session.</b> ' +
      'Collect old dues here; receipts get ' + escH(I.current) + ' numbers. Fees and concessions of this session are kept as they were.' +
      ' <button type="button" onclick="switchViewSession(\'' + I.current + '\')">Back to ' + escH(sessionLabelOf(I.current)) + '</button></div>';
  } else if (pos === 'next') {
    html += '<div class="ses-banner ses-next"><b>&#128197; You are looking at ' + escH(sessionLabelOf(currentSession)) + ' &mdash; the next session (the school is still in ' + escH(I.current) + ').</b> ' +
      'Only promoted students and new admissions are listed; money taken now is in advance for ' + escH(currentSession) + '.' +
      ' <button type="button" onclick="switchViewSession(\'' + I.current + '\')">Back to ' + escH(sessionLabelOf(I.current)) + '</button> <a href="sessions.html">New Session page</a></div>';
  }
  el.innerHTML = html;
}

(function boot() {
  var fallback = dateSessionOf(new Date());
  currentSession = fallback;
  applySession(fallback);
  loadSessionInfo(fallback).then(function(s) {
    currentSession = s;
    applySession(s);
    renderSessionBanner();
    return Promise.all([loadFeeHeads(), loadClasses(), loadTransportRoutes()]);
  }).then(openStudentAfterSwitch);
})();

(function enforceStaffPermissions() {
  var userType = localStorage.getItem('userType');
  if (userType !== 'staff') return; // Admins get everything

  var perms = {};
  try {
    perms = JSON.parse(localStorage.getItem('feePermissions') || '{}');
  } catch (e) {
    perms = {};
  }

  // 1. Hide tabs directly based on their specific permission
  if (!perms.tab1) { var t1 = document.getElementById('tab1-btn'); if (t1) t1.style.display = 'none'; }
  if (!perms.tab2) { var t2 = document.getElementById('tab2-btn'); if (t2) t2.style.display = 'none'; }
  if (!perms.tab3) { var t3 = document.getElementById('tab3-btn'); if (t3) t3.style.display = 'none'; }
  if (!perms.tab4) { var t4 = document.getElementById('tab4-btn'); if (t4) t4.style.display = 'none'; }
  if (!perms.tab5) { var t5 = document.getElementById('tab5-btn'); if (t5) t5.style.display = 'none'; }
  if (!perms.tab6) { var t6 = document.getElementById('tab6-btn'); if (t6) t6.style.display = 'none'; }
  if (!perms.tab7) { var t7 = document.getElementById('tab7-btn'); if (t7) t7.style.display = 'none'; }
  // History (who changed what) is for the school admin only
  var t8 = document.getElementById('tab8-btn'); if (t8) t8.style.display = 'none';

  // 2. Auto-route to the first available tab
  if (perms.tab4) switchTab(4); // Priority: Fee Collection
  else if (perms.tab5) switchTab(5);
  else if (perms.tab6) switchTab(6);
  else if (perms.tab7) switchTab(7);
  else if (perms.tab1) switchTab(1);
  else if (perms.tab2) switchTab(2);
  else if (perms.tab3) switchTab(3);
  else {
    // 3. Absolute fallback: No tabs checked
    var tabsBar = document.querySelector('.fm-tabs');
    if (tabsBar) tabsBar.style.display = 'none';
    [1,2,3,4,5,6,7].forEach(function(i) {
      var t = document.getElementById('tab' + i);
      if (t) t.style.display = 'none';
    });
    
    document.querySelector('.fm-container').innerHTML += 
      '<div class="fm-card" style="text-align:center; padding:40px 20px; margin-top:20px;">' +
        '<div style="font-size:40px; margin-bottom:10px;">🔒</div>' +
        '<div class="fm-card-title" style="justify-content:center;">Access Restricted</div>' +
        '<div class="fm-card-sub">You do not have permission to access any Fee modules. Please contact the administrator.</div>' +
      '</div>';
  }
})();

function applySession(s) {
  var label = sessionLabelOf(s);
  var pos = sessionPosition(s);
  var badge = document.getElementById('header-session-badge');
  badge.innerHTML = '&#128197; ' + escH(label) + (pos === 'past' ? ' &middot; previous' : pos === 'next' ? ' &middot; next' : '') + ' &#9662;';
  badge.title = 'Change session';
  badge.style.cursor = 'pointer';
  badge.onclick = toggleSessionMenu;
  badge.classList.toggle('not-current', pos !== 'current');
  document.getElementById('st-session').value = s;
  document.getElementById('tab4-session-pill').textContent = 'Session: ' + label +
    (pos === 'past' ? ' (finished — old dues)' : pos === 'next' ? ' (next — in advance)' : '');
  buildSessionDropdown(s);
}

// [{ session, position: past|current|next, prepared }] — from the server, else around the date
function sessionList() {
  if (SESSION_INFO) {
    var arr = (SESSION_INFO.sessions || []).map(function(x) { return { session: x.session, position: x.position, prepared: true }; });
    if (!SESSION_INFO.nextPrepared) arr.push({ session: SESSION_INFO.next, position: 'next', prepared: false });
    return arr;
  }
  var y1 = parseInt(String(currentSession).split('-')[0]);
  return [
    { session: (y1 - 1) + '-' + String(y1).slice(2), position: 'past', prepared: true },
    { session: y1 + '-' + String(y1 + 1).slice(2), position: 'current', prepared: true },
    { session: (y1 + 1) + '-' + String(y1 + 2).slice(2), position: 'next', prepared: true }
  ];
}

function buildSessionDropdown(active) {
  var sel = document.getElementById('fs-session');
  sel.innerHTML = sessionList().map(function(o) {
    var tag = o.position === 'current' ? ' (Current)' : o.position === 'past' ? ' (Previous)' : (o.prepared ? ' (Next)' : ' (Next — not set up yet)');
    return '<option value="' + o.session + '"' + (o.session === active ? ' selected' : '') + '>' + sessionLabelOf(o.session) + tag + '</option>';
  }).join('');
}

function loadFeeHeads() {
  return apiGet(API_FEE_HEADS, true)
    .then(function(r) { feeHeads = r.data || []; renderFeeHeadList(); })
    .catch(function(e) { document.getElementById('fh-list').innerHTML = '<div class="fm-empty"><div class="ei">!</div>' + escH(e.message) + '</div>'; });
}

function loadClasses() {
  return apiGet(API_ENDPOINTS.CLASSES, true)
    .then(function(r) { classes = (r.data || []).filter(function(c) { return c.isActive !== false; }); populateClassDropdowns(); })
    .catch(function() { toast('Failed to load classes', 'error'); });
}

// place of a class in the school's class list (the server sends it in order: Nursery, 1-A, 2-A, 10-B)
function classPlace(id) { var i = classes.findIndex(function(c) { return String(c._id) === String(id); }); return i < 0 ? 9999 : i; }

function loadTransportRoutes() {
  return apiGet(API_TRANSPORT_ROUTES, true)
    .then(function(r) {
      transportRoutes = r.data || [];
      renderRoutesList();
      initTransportBuilderState();
      loadRouteMonths();
    })
    .catch(function(e) { document.getElementById('routes-list').innerHTML = '<div class="fm-card"><div class="fm-empty">!' + escH(e.message) + '</div></div>'; });
}

// Months each route is charged in this session. (They used to share one list with Tab 3: after looking at
// another session there, "Save Fee Months" wrote that session's months into this one.)
function loadRouteMonths() {
  if (!currentSession) return Promise.resolve();
  return apiGet(API_FEE_STRUCTURE + '?session=' + encodeURIComponent(currentSession), true)
    .then(function(res) {
      routeMonths = {};
      if (!res.data) return;
      if (res.data.startMonth !== undefined) startMonth = res.data.startMonth;
      (res.data.transportEntries || []).forEach(function(te) {
        var rid = String((te.routeId && te.routeId._id) ? te.routeId._id : te.routeId);
        if (rid) routeMonths[rid] = Array.from(te.dueMonths || []);
      });
    }).catch(function() {});
}
function routeMonthsOf(rid) {
  if (!routeMonths[rid]) routeMonths[rid] = getSessionMonths().slice();
  return routeMonths[rid];
}

function loadAllStudents() {
  return apiGet(API_ENDPOINTS.STUDENTS + '?limit=9999&isActive=true', true)
    .then(function(r) {
      allStudents = r.data || [];
      var pagination = r.pagination;

      if (pagination && pagination.totalPages > 1) {
        var pagePromises = [];
        for (var p = 2; p <= pagination.totalPages; p++) {
          pagePromises.push(
            apiGet(API_ENDPOINTS.STUDENTS + '?limit=9999&isActive=true&page=' + p, true)
              .then(function(res) { return res.data || []; })
          );
        }
        return Promise.all(pagePromises).then(function(pages) {
          pages.forEach(function(page) {
            allStudents = allStudents.concat(page);
          });
          // ── DEDUP: backend may return overlapping pages when limit=9999
          //    but totalPages is calculated from a smaller default limit ──
          var seen = {};
          allStudents = allStudents.filter(function(s) {
            var id = String(s._id);
            if (seen[id]) return false;
            seen[id] = true;
            return true;
          });
        });
      }
    })
    .catch(function() { toast('Failed to load students', 'error'); });
}

function switchTab(n) {
  [1, 2, 3, 4, 5, 6, 7, 8].forEach(function(i) {
    var el = document.getElementById('tab' + i);
    var btn = document.getElementById('tab' + i + '-btn');
    if (el) el.style.display = i === n ? 'block' : 'none';
    if (btn) btn.classList.toggle('active', i === n);
  });
  
  if (n === 3) initFeeSetupTab();
  if (n === 2) refreshTransport();
  if (n === 4) {
    populateClassDropdowns();
    if (feeStatusDirty && feeStatusData.length > 0) {
      feeStatusDirty = false;
      loadFeeStatus();
    }
  }
  if (n === 5) { initReportTab(); initFinancialOverview(); }
  if (n === 6) { initDuesTab(); }
  if (n === 7) { populateExtraFeeClasses(); }
  if (n === 8 && typeof window.frOpenHistory === 'function') window.frOpenHistory();
}



function renderFeeHeadList() {
  var el = document.getElementById('fh-list');
  if (!feeHeads.length) { el.innerHTML = '<div class="fm-empty"><div class="ei">?</div>No fee heads yet.</div>'; return; }
  el.innerHTML = feeHeads.map(function(fh) {
    return '<div class="fh-item">' +
      '<span class="color-dot ' + fh.color + '"></span>' +
      '<div style="flex:1"><div class="fh-name">' + escH(fh.name) + '</div>' +
      (fh.description ? '<div class="fh-desc">' + escH(fh.description) + '</div>' : '') +
      '</div><div class="fh-actions">' +
      '<button class="btn-edit" onclick="editFH(\'' + fh._id + '\')">Edit</button>' +
      '<button class="btn-danger" onclick="deleteFH(\'' + fh._id + '\')">Del</button>' +
      '</div></div>';
  }).join('');
}

function saveFeeHead() {
  var name  = document.getElementById('fh-name').value.trim();
  var desc  = document.getElementById('fh-desc').value.trim();
  var color = (document.querySelector('input[name="fh-color"]:checked') || {}).value || 'dot-blue';
  if (!name) { toast('Name required', 'error'); return; }
  var btn = document.getElementById('fh-save-btn');
  setLoading(btn, true);
  var editId = fhEditId;
  var p = editId
    ? withCode(function(code) { return apiPut(API_FEE_HEADS + '/' + editId, withCodeBody({name: name, description: desc, color: color}, code), true); })
    : apiPost(API_FEE_HEADS, {name: name, description: desc, color: color}, true);
  p.then(function() {
    if (fhEditId) { toast('Updated'); cancelEditFH(); }
    else { toast('Fee head added'); document.getElementById('fh-name').value = ''; document.getElementById('fh-desc').value = ''; }
    return loadFeeHeads();
  }).catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = fhEditId ? 'Save Changes' : '+ Add Fee Head'; });
}

function editFH(id) {
  var fh = feeHeads.find(function(f) { return f._id === id; });
  if (!fh) return;
  fhEditId = id;
  document.getElementById('fh-name').value = fh.name;
  document.getElementById('fh-desc').value = fh.description || '';
  var r = document.querySelector('input[name="fh-color"][value="' + fh.color + '"]');
  if (r) r.checked = true;
  document.getElementById('fh-form-title').textContent = 'Edit Fee Head';
  document.getElementById('fh-save-btn').innerHTML = 'Save Changes';
  document.getElementById('fh-cancel-btn').style.display = 'inline-flex';
  document.getElementById('fh-form-card').scrollIntoView({behavior: 'smooth', block: 'start'});
}

function cancelEditFH() {
  fhEditId = null;
  document.getElementById('fh-name').value = '';
  document.getElementById('fh-desc').value = '';
  document.getElementById('fh-form-title').textContent = 'Create Fee Head';
  document.getElementById('fh-save-btn').innerHTML = '+ Add Fee Head';
  document.getElementById('fh-cancel-btn').style.display = 'none';
}

function deleteFH(id) {
  if (!confirm('Delete this fee head?')) return;
  withCode(function(code) { return apiDelete(API_FEE_HEADS + '/' + id, true, codeHeader(code)); })
    .then(function() { toast('Deleted'); return loadFeeHeads(); })
    .catch(function(e) { toast(e.message, 'error'); });
}

function addRoute() {
  var name   = document.getElementById('rt-name').value.trim();
  var from   = document.getElementById('rt-from').value.trim();
  var to     = document.getElementById('rt-to').value.trim();
  var amount = document.getElementById('rt-amount').value.trim() !== '' ? parseInt(document.getElementById('rt-amount').value) : null;
  if (amount === null) { toast('Amount is required (enter 0 if free)', 'error'); return; }
  if (!name || !from || !to) { toast('Name, From, To required', 'error'); return; }
  if (amount < 0 || isNaN(amount)) { toast('Enter a valid amount (0 or more)', 'error'); return; }
  var btn = document.getElementById('add-route-btn');
  setLoading(btn, true);
  apiPost(API_TRANSPORT_ROUTES, {name: name, from: from, to: to, amount: amount}, true)
    .then(function() {
      toast('Route added');
      feeStatusDirty = true;
      ['rt-name', 'rt-from', 'rt-to', 'rt-amount'].forEach(function(id) { document.getElementById(id).value = ''; });
      toggleAddRouteBox(false);
      return loadTransportRoutes();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Add Route'; });
}

var t2CtsStatus = 'all';

function toggleAddRouteBox(forceState) {
  var box = document.getElementById('t2-add-route-wrap');
  var btn = document.getElementById('t2-toggle-add-btn');
  if (!box) return;
  var shouldShow = typeof forceState === 'boolean' ? forceState : (box.style.display === 'none');
  box.style.display = shouldShow ? 'block' : 'none';
  if (btn) btn.textContent = shouldShow ? 'Close Form' : '+ Add Route';
  if (shouldShow) {
    var inp = document.getElementById('rt-name');
    if (inp) setTimeout(function() { inp.focus(); }, 40);
  }
}

function jumpToTab2Section(sectionId) {
  var el = document.getElementById(sectionId);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearTab2Search() {
  var inp = document.getElementById('t2-search');
  if (inp) inp.value = '';
  filterTab2Transport();
}

function setCtsStatusFilter(status, btnEl) {
  t2CtsStatus = status;
  document.querySelectorAll('#t2-cts-pills .t2-status-pill').forEach(function(b) {
    b.classList.toggle('active', b === btnEl);
  });
  filterTab2Transport();
}

function filterTab2Transport() {
  var inp = document.getElementById('t2-search');
  var q = inp ? inp.value.toLowerCase().trim() : '';
  var clearBtn = document.getElementById('t2-search-clear');
  var statusEl = document.getElementById('t2-search-status');
  if (clearBtn) clearBtn.classList.toggle('show', q.length > 0);

  var routeMatches = 0;
  var busMatches = 0;
  var studentMatches = 0;

  // 1. Filter Routes List
  document.querySelectorAll('#routes-list .route-card').forEach(function(card) {
    var rid = card.id.replace('rc-', '');
    var headerText = ((card.querySelector('.route-header') || card).textContent || '').toLowerCase();
    var onRoute = routeSearchText[rid] || '';

    var chips = card.querySelectorAll('.stu-chip-sm');
    var anyChipMatch = false;
    chips.forEach(function(chip) {
      var hit = q && chip.textContent.toLowerCase().indexOf(q) > -1;
      chip.classList.toggle('t2-match', hit);
      if (hit) anyChipMatch = true;
    });

    var visible = !q || headerText.indexOf(q) > -1 || onRoute.indexOf(q) > -1 || anyChipMatch;
    card.style.display = visible ? '' : 'none';
    if (visible && q) routeMatches++;
  });

  // 2. Filter Fleet Overview
  document.querySelectorAll('#fleet-overview-container .fov2-item').forEach(function(item) {
    var routeText = ((item.querySelector('.fov2-route-info') || {}).textContent || '').toLowerCase();
    var routeHit = q && routeText.indexOf(q) > -1;
    var tiles = item.querySelectorAll('.fov2-bus-tile');
    var visibleTiles = 0;

    tiles.forEach(function(tile) {
      var tileHit = !q || routeHit || tile.textContent.toLowerCase().indexOf(q) > -1;
      tile.style.display = tileHit ? '' : 'none';
      if (tileHit) {
        visibleTiles++;
        if (q) busMatches++;
      }
    });

    var showItem = !q || routeHit || visibleTiles > 0;
    item.style.display = showItem ? '' : 'none';
    var body = item.querySelector('.fov2-body');
    if (q && showItem) {
      if (!item.classList.contains('fov2-open')) {
        item.classList.add('fov2-open');
        item.setAttribute('data-search-opened', '1');
        if (body) body.style.display = 'block';
      }
    } else if (!q && item.getAttribute('data-search-opened') === '1') {
      item.classList.remove('fov2-open');
      item.removeAttribute('data-search-opened');
      if (body) body.style.display = 'none';
    }
  });

  // 3. Filter Bus Directory
  var dirContainer = document.getElementById('bus-directory-container');
  if (dirContainer) {
    var dirCards = dirContainer.querySelectorAll('.fleet-card, .fov2-bus-tile, .bus-card');
    if (!dirCards.length && dirContainer.firstElementChild && dirContainer.firstElementChild.children.length > 1) {
      dirCards = dirContainer.firstElementChild.children;
    }
    Array.prototype.forEach.call(dirCards, function(card) {
      var hit = !q || card.textContent.toLowerCase().indexOf(q) > -1;
      card.style.display = hit ? '' : 'none';
    });
  }

  // 4. Filter Students by Class
  document.querySelectorAll('#class-transport-summary-container .cts-item').forEach(function(item) {
    var clsHeaderText = ((item.querySelector('.cts-header') || {}).textContent || '').toLowerCase();
    var clsHit = q && clsHeaderText.indexOf(q) > -1;
    var rows = item.querySelectorAll('.cts-stu-row');
    var visibleRows = 0;

    rows.forEach(function(row) {
      var rowText = row.textContent.toLowerCase();
      var isUnassigned = rowText.indexOf('unassigned') > -1 || rowText.indexOf('not assigned') > -1 || rowText.indexOf('no route') > -1;
      var statusOk = t2CtsStatus === 'all' ||
        (t2CtsStatus === 'unassigned' && isUnassigned) ||
        (t2CtsStatus === 'assigned' && !isUnassigned);
      var textOk = !q || clsHit || rowText.indexOf(q) > -1;

      var showRow = statusOk && textOk;
      row.style.display = showRow ? '' : 'none';
      if (showRow) {
        visibleRows++;
        if (q) studentMatches++;
      }
    });

    var showClass = visibleRows > 0 || (!rows.length && (!q || clsHit));
    item.style.display = showClass ? '' : 'none';
    var body = item.querySelector('.cts-body');
    var shouldAutoOpen = (q.length > 0 || t2CtsStatus !== 'all') && showClass;

    if (shouldAutoOpen) {
      if (!item.classList.contains('cts-open')) {
        item.classList.add('cts-open');
        item.setAttribute('data-search-opened', '1');
        if (body) body.style.display = 'block';
      }
    } else if (!shouldAutoOpen && item.getAttribute('data-search-opened') === '1') {
      item.classList.remove('cts-open');
      item.removeAttribute('data-search-opened');
      if (body) body.style.display = 'none';
    }
  });

  if (statusEl) {
    if (!q) {
      statusEl.classList.remove('show');
    } else {
      var totalHits = routeMatches + busMatches + studentMatches;
      statusEl.textContent = totalHits > 0
        ? (routeMatches + ' route' + (routeMatches !== 1 ? 's' : '') + ' · ' + busMatches + ' bus' + (busMatches !== 1 ? 'es' : '') + ' · ' + studentMatches + ' student' + (studentMatches !== 1 ? 's' : ''))
        : 'No matches found';
      statusEl.classList.add('show');
    }
  }
}

function renderRoutesList() {
  var el = document.getElementById('routes-list');
  if (!transportRoutes.length) {
    el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">?</div>No routes yet.</div></div>';
    return;
  }
  
  el.innerHTML = transportRoutes.map(function(rt) {
    return '<div class="route-card" id="rc-' + rt._id + '">' +
      '<div class="route-header" onclick="toggleRoute(\'' + rt._id + '\')">' +
      '<div class="route-icon">&#128652;</div>' +
      '<div class="route-info"><div class="route-name">' + escH(rt.name) + '</div>' +
      '<div class="route-path"><span>' + escH(rt.from) + '</span><span class="arrow">&#8594;</span><span>' + escH(rt.to) + '</span></div></div>' +
      '<div class="route-badges"><span class="rb rb-amount">Rs.' + (rt.amount || 0).toLocaleString() + '/mo</span>' +
      '<span class="rb rb-buses" id="rbc-' + rt._id + '">...</span>' +
      '<span class="rb rb-students" id="rsc-' + rt._id + '">...</span></div>' +
      '<div class="route-actions" onclick="event.stopPropagation()">' +
      '<button class="btn-edit" onclick="openEditRouteModal(\'' + rt._id + '\')">Edit</button>' +
      '<button class="btn-danger" onclick="deleteRoute(\'' + rt._id + '\')">Del</button></div>' +
      '<div class="route-chevron">&#9660;</div></div>' +
      '<div class="route-body" id="rb-' + rt._id + '"><div class="fm-empty" style="padding:14px 0">Click to expand</div></div>' +
      '</div>';
  }).join('');

  // ONE batch call for all badge counts instead of N×2 calls
  apiGet(API_TRANSPORT_STATS + '?session=' + encodeURIComponent(currentSession || ''), true)
    .then(function(r) {
      var stats = r.data || {};
      transportRoutes.forEach(function(rt) {
        var s  = stats[rt._id] || { busCount: 0, studentCount: 0 };
        var bc = document.getElementById('rbc-' + rt._id);
        var sc = document.getElementById('rsc-' + rt._id);
        if (bc) bc.textContent = s.busCount + ' bus' + (s.busCount !== 1 ? 'es' : '');
        if (sc) sc.textContent = s.studentCount + ' student' + (s.studentCount !== 1 ? 's' : '');
      });
    })
    .catch(function() {
      transportRoutes.forEach(function(rt) {
        var bc = document.getElementById('rbc-' + rt._id);
        var sc = document.getElementById('rsc-' + rt._id);
        if (bc) bc.textContent = '?';
        if (sc) sc.textContent = '?';
      });
    });
}

/* Fleet overview, bus directory and "students by class" show the same list, so they share ONE request
   (each asked for it separately, and the class list made one more request per route). */
var _roster = null;
var routeSearchText = {};   // routeId → names of its students and buses, for the search box
function loadRoster() {
  if (_roster && _roster.session === currentSession) return _roster.promise;
  var mine = { session: currentSession };
  mine.promise = apiGet(API_TRANSPORT_ROSTER + '?session=' + encodeURIComponent(currentSession), true).then(function(r) {
    routeSearchText = {};
    (r.data || []).forEach(function(rt) {
      var t = (rt.unassigned || []).map(function(s) { return s.name; });
      (rt.buses || []).forEach(function(b) { t.push(b.busNumber, b.driverName); b.students.forEach(function(s) { t.push(s.name); }); });
      routeSearchText[String(rt._id)] = t.filter(Boolean).join(' ').toLowerCase();
    });
    return r;
  });
  mine.promise.catch(function() { if (_roster === mine) _roster = null; });
  _roster = mine;
  return mine.promise;
}
function refreshTransport() {
  _roster = null;
  loadFleetOverview();
  loadBusDirectory();
  Promise.resolve(loadClassTransportSummary()).then(filterTab2Transport);
}

// ── FLEET OVERVIEW ──────────────────────────────────────────────
function loadFleetOverview() {
  FLEET_REG = {};
  var el = document.getElementById('fleet-overview-container');
  if (!el) return;
  el.innerHTML = '<div class="fm-empty" style="padding:18px 0"><div class="ei">⏳</div>Loading fleet...</div>';
 
  if (!currentSession) return;
 
  loadRoster()
    .then(function(r) {
      var routes = r.data || [];
      if (!routes.length) {
        el.innerHTML = '<div class="fm-empty">No routes or buses yet. Add routes in Tab 2.</div>';
        return;
      }
 
      var html = '';
 
      routes.forEach(function(route) {
        var buses       = route.buses      || [];
        var unassigned  = route.unassigned || [];
        var totalStus   = buses.reduce(function(s, b) { return s + b.students.length; }, 0) + unassigned.length;
        var totalCap    = buses.reduce(function(s, b) { return s + (b.capacity || 0); }, 0);
        var totalOnBus  = buses.reduce(function(s, b) { return s + b.students.length; }, 0);
        var overallOcc  = totalCap > 0 ? Math.round((totalOnBus / totalCap) * 100) : null;
        var occColor    = overallOcc === null ? '#6366f1'
          : overallOcc >= 90 ? '#ef4444'
          : overallOcc >= 70 ? '#f59e0b' : '#10b981';
 
        /* ── Header ── */
        html += '<div class="fov2-item" id="fov2-' + route._id + '">';
        html += '<div class="fov2-header" onclick="toggleFov2(\'' + route._id + '\')">';
        html += '<span class="fov2-icon">&#128652;</span>';
        html += '<div class="fov2-route-info">';
        html += '<div class="fov2-route-name">' + escH(route.name) + '</div>';
        html += '<div class="fov2-route-path">' + escH(route.from) + ' \u2192 ' + escH(route.to) + '</div>';
        html += '</div>';
 
        /* stat badges */
        html += '<div class="fov2-stat-badges">';
        html += '<span class="fov2-badge fov2-b-bus">' + buses.length + ' bus' + (buses.length !== 1 ? 'es' : '') + '</span>';
        html += '<span class="fov2-badge fov2-b-stu">' + totalStus + ' student' + (totalStus !== 1 ? 's' : '') + '</span>';
        if (overallOcc !== null) {
          html += '<span class="fov2-badge" style="background:' + occColor + '18;color:' + occColor + ';border-color:' + occColor + '44">' + overallOcc + '% full</span>';
        }
        if (unassigned.length) {
          html += '<span class="fov2-badge fov2-b-warn">&#9888; ' + unassigned.length + ' unassigned</span>';
        }
        html += '</div>'; /* badges */
 
        html += '<span class="fov2-chevron">&#9660;</span>';
        html += '</div>'; /* header */
 
        /* ── Body (hidden by default) ── */
        html += '<div class="fov2-body" id="fov2body-' + route._id + '">';
 
        if (buses.length || unassigned.length) {
          html += '<div class="fov2-bus-grid">';
 
          /* regular bus tiles */
          buses.forEach(function(bus) {
            var k = regFleet({
              bus: bus, routeId: route._id, students: bus.students,
              route: route, isUnassigned: false
            });
            var occ   = bus.capacity ? Math.round((bus.students.length / bus.capacity) * 100) : null;
            var oc    = occ === null ? '#6366f1' : occ >= 90 ? '#ef4444' : occ >= 70 ? '#f59e0b' : '#10b981';
            var pct   = bus.capacity ? Math.min(100, Math.round((bus.students.length / bus.capacity) * 100)) : 0;
 
            html += '<div class="fov2-bus-tile" onclick="openBusRosterFromReg(\'' + k + '\')">';
            html += '<div class="fov2-tile-top">';
            html += '<div class="fov2-tile-num">' + escH(bus.busNumber || 'No No.') + '</div>';
            if (occ !== null) {
              html += '<div style="font-size:9px;font-weight:800;background:' + oc + '18;color:' + oc + ';border:1.5px solid ' + oc + '33;border-radius:4px;padding:1px 5px">' + occ + '%</div>';
            }
            html += '</div>';
            html += '<div class="fov2-tile-driver">&#128100; ' + escH(bus.driverName) + '</div>';
            html += '<div class="fov2-tile-count" style="color:' + oc + '">';
            html += bus.students.length + '<span>/' + (bus.capacity || '?') + ' seats</span></div>';
            if (bus.capacity) {
              html += '<div class="fov2-occ-bar"><div class="fov2-occ-fill" style="width:' + pct + '%;background:' + oc + '"></div></div>';
            }
            html += '<div class="fov2-tile-hint">Tap to view roster \u2192</div>';
            html += '</div>'; /* bus-tile */
          });
 
          /* unassigned tile */
          if (unassigned.length) {
            var ku = regFleet({
              bus: null, routeId: route._id, students: unassigned,
              route: route, isUnassigned: true
            });
            html += '<div class="fov2-bus-tile fov2-tile-unassigned" onclick="openBusRosterFromReg(\'' + ku + '\')">';
            html += '<div class="fov2-tile-top">';
            html += '<div class="fov2-tile-num" style="color:#c2410c">No Bus</div>';
            html += '<div style="font-size:9px;font-weight:800;background:#fff7ed;color:#c2410c;border:1.5px solid #fed7aa;border-radius:4px;padding:1px 5px">!</div>';
            html += '</div>';
            html += '<div class="fov2-tile-driver" style="color:#c2410c">&#9888; Not assigned to bus</div>';
            html += '<div class="fov2-tile-count" style="color:#c2410c">' + unassigned.length + '<span style="color:#ea580c"> students</span></div>';
            html += '<div class="fov2-tile-hint" style="color:#c2410c">Tap to view \u2192</div>';
            html += '</div>';
          }
 
          html += '</div>'; /* bus-grid */
        } else {
          html += '<div class="fov2-no-buses">No buses added to this route yet.</div>';
        }
 
        html += '</div>'; /* fov2-body */
        html += '</div>'; /* fov2-item */
      });
 
      el.innerHTML = html;
      filterTab2Transport();
    })
    .catch(function(e) {
      el.innerHTML = '<div class="fm-empty">Failed to load fleet: ' + escH(e.message) + '</div>';
    });
}

function toggleFov2(routeId) {
  var item = document.getElementById('fov2-' + routeId);
  var body = document.getElementById('fov2body-' + routeId);
  if (!item || !body) return;

  var isOpen = item.classList.contains('fov2-open');
  item.classList.toggle('fov2-open', !isOpen);
  body.style.display = isOpen ? 'none' : 'block';

  if (!isOpen) {
    setTimeout(function() {
      item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }
}

function openBusRosterModal(bus, routeId, students, route, isUnassigned) {
  var modal = document.getElementById('bus-roster-modal');
  var title = document.getElementById('brm-title');
  var sub   = document.getElementById('brm-sub');
  var info  = document.getElementById('brm-bus-info');
  var tbody = document.getElementById('brm-student-tbody');
  var cnt   = document.getElementById('brm-student-count');

  window._busRosterData = { bus: bus, route: route, students: students, isUnassigned: isUnassigned };

  if (isUnassigned) {
    title.textContent = 'Unassigned Students — ' + (route ? route.name : '');
    sub.textContent   = 'Students on this route not assigned to any specific bus';
    info.innerHTML    = '<div class="brm-info-grid">' +
      '<div><div class="brm-il">Route</div><div class="brm-iv">' + escH(route.name) + '</div></div>' +
      '<div><div class="brm-il">Path</div><div class="brm-iv">' + escH(route.from) + ' → ' + escH(route.to) + '</div></div>' +
      '<div><div class="brm-il">Monthly Fee</div><div class="brm-iv">Rs.' + (route.amount || 0).toLocaleString() + '</div></div>' +
    '</div>';
  } else {
    title.textContent = 'Bus Roster — ' + (bus.busNumber || 'No Bus No.');
    sub.textContent   = route ? route.name + '  (' + route.from + ' → ' + route.to + ')' : '';
    info.innerHTML    = '<div class="brm-info-grid">' +
      '<div><div class="brm-il">Bus Number</div><div class="brm-iv brm-bus-no">' + escH(bus.busNumber || 'Not Set') + '</div></div>' +
      '<div><div class="brm-il">Driver</div><div class="brm-iv">&#128100; ' + escH(bus.driverName) + '</div></div>' +
      '<div><div class="brm-il">Driver Contact</div><div class="brm-iv">&#128222; ' + escH(bus.driverContact) + '</div></div>' +
      '<div><div class="brm-il">Capacity</div><div class="brm-iv">' + (bus.capacity ? bus.capacity + ' seats' : 'Not set') + '</div></div>' +
      '<div><div class="brm-il">Route</div><div class="brm-iv">' + escH(route ? route.name : '') + '</div></div>' +
      '<div><div class="brm-il">Monthly Fee</div><div class="brm-iv">Rs.' + (route ? (route.amount || 0).toLocaleString() : '0') + '</div></div>' +
    '</div>';
  }

  cnt.textContent = students.length + ' student' + (students.length !== 1 ? 's' : '');

  if (!students.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:18px;color:var(--text3);font-size:13px">No students assigned.</td></tr>';
  } else {
    tbody.innerHTML = students.map(function(s, idx) {
      return '<tr>' +
        '<td style="color:var(--text3);font-size:11px;font-weight:600">' + (idx + 1) + '</td>' +
        '<td>' +
          '<div style="font-size:13px;font-weight:800;color:#0f172a">' + escH(s.name) + '</div>' +
          (s.rollNo ? '<div style="font-size:10px;color:var(--text3)">Roll ' + escH(s.rollNo) + '</div>' : '') +
        '</td>' +
        '<td style="font-size:12px;font-weight:600">' + escH(s.class || '-') + '</td>' +
        '<td>' +
          '<div style="font-size:12px;font-weight:700">' + escH(s.fatherName || '-') + '</div>' +
        '</td>' +
        '<td>' +
          (s.phone ? '<a href="tel:' + escH(s.phone) + '" style="font-size:12px;font-weight:700;color:var(--brand);text-decoration:none">&#128222; ' + escH(s.phone) + '</a>' : '<span style="color:var(--text3);font-size:11px">—</span>') +
        '</td>' +
      '</tr>';
    }).join('');
  }

  openModal('bus-roster-modal');
}

function printBusRoster() {
  var d = window._busRosterData;
  if (!d) return;
  var route = d.route || {};
  var bus   = d.bus   || {};
  var students = d.students || [];
  var isUnassigned = d.isUnassigned;

  var dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

  var rows = students.map(function(s, idx) {
    return '<tr>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#64748b">' + (idx + 1) + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;font-weight:700;color:#0f172a">' +
        escH(s.name) + (s.rollNo ? '<br><span style="font-size:10px;color:#94a3b8;font-weight:600">Roll ' + escH(s.rollNo) + '</span>' : '') +
      '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;font-weight:600;color:#334155">' + escH(s.class || '-') + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;font-weight:700;color:#0f172a">' + escH(s.fatherName || '-') + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;font-weight:700;color:#4f46e5">' + escH(s.phone || '—') + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;width:80px"></td>' +
    '</tr>';
  }).join('');

  var busBlock = isUnassigned ? '' :
    '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:24px">' +
      _infoBox('Bus Number', bus.busNumber || 'Not Set') +
      _infoBox('Driver Name', bus.driverName || '—') +
      _infoBox('Driver Contact', bus.driverContact || '—') +
      _infoBox('Capacity', bus.capacity ? bus.capacity + ' seats' : 'Not set') +
      _infoBox('Route', route.name || '—') +
      _infoBox('Monthly Fee', 'Rs.' + (route.amount || 0).toLocaleString()) +
    '</div>';

  function _infoBox(label, value) {
    return '<div style="background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:9px;padding:10px 13px">' +
      '<div style="font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;font-weight:700;margin-bottom:3px">' + label + '</div>' +
      '<div style="font-size:14px;font-weight:800;color:#1e293b">' + escH(String(value)) + '</div>' +
    '</div>';
  }

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Bus Roster</title>' +
    '<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Segoe UI",Arial,sans-serif;background:#eef2ff;padding:28px;color:#0f172a}' +
    '.wrap{max-width:900px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 10px 40px rgba(99,102,241,.18)}' +
    '.hdr{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;padding:26px 32px}' +
    '.hdr-title{font-size:22px;font-weight:900;margin-bottom:3px}' +
    '.hdr-sub{font-size:12px;opacity:.75;font-weight:600}' +
    '.hdr-date{font-size:11px;opacity:.65;margin-top:6px}' +
    '.body{padding:26px 32px}' +
    'table{width:100%;border-collapse:collapse;border:1.5px solid #e2e8f0;border-radius:10px;overflow:hidden}' +
    'thead tr{background:linear-gradient(135deg,#4f46e5,#7c3aed)}' +
    'thead th{padding:10px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.09em;color:#fff;font-weight:800;text-align:left}' +
    'tbody tr:nth-child(even){background:#f8fafc}' +
    '.foot{border-top:1px dashed #e2e8f0;padding:16px 32px;display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#94a3b8;background:#fafbff}' +
    '.sig{text-align:center}.sig-line{width:130px;border-top:1.5px solid #cbd5e1;margin-bottom:4px}' +
    '@media print{body{background:#fff;padding:0}.wrap{box-shadow:none;border-radius:0}.pabtn{display:none!important}}' +
    '.pabtn{display:flex;justify-content:center;gap:12px;padding:16px 32px 24px}' +
    '.pabtn button{border-radius:9px;padding:10px 24px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;border:none}' +
    '</style></head><body><div class="wrap">' +
    '<div class="hdr">' +
      '<div class="hdr-title">&#127979; ' + escH(schoolTitle()) + ' — Bus Roster</div>' +
      '<div class="hdr-sub">' + (isUnassigned ? 'Unassigned Students — ' : 'Bus: ') + escH(isUnassigned ? route.name : (bus.busNumber || 'No Bus No.')) + '</div>' +
      '<div class="hdr-date">Printed: ' + dateStr + ' &nbsp;·&nbsp; Session: ' + escH(currentSession || '') + '</div>' +
    '</div>' +
    '<div class="body">' +
      busBlock +
      '<div style="font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin-bottom:10px;display:flex;align-items:center;gap:8px">' +
        'Student Roster <span style="color:#4f46e5;font-size:13px;font-weight:900">' + students.length + '</span>' +
        '<span style="flex:1;height:1px;background:#e2e8f0;margin-left:6px"></span>' +
      '</div>' +
      '<table><thead><tr>' +
        '<th style="width:36px">#</th>' +
        '<th>Student Name</th>' +
        '<th>Class</th>' +
        '<th>Father\'s Name</th>' +
        '<th>Phone</th>' +
        '<th>Signature</th>' +
      '</tr></thead><tbody>' +
        (rows || '<tr><td colspan="6" style="text-align:center;padding:18px;color:#94a3b8">No students assigned.</td></tr>') +
      '</tbody></table>' +
    '</div>' +
    '<div class="foot">' +
      '<div>Hello School &middot; Transport Management &middot; ' + escH(currentSession || '') + '</div>' +
      '<div class="sig"><div class="sig-line"></div><div style="font-size:10px;color:#64748b;font-weight:700">Authorised Signatory</div></div>' +
    '</div>' +
    '<div class="pabtn">' +
      '<button style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff" onclick="window.print()">&#128424; Print Roster</button>' +
      '<button style="background:#f1f5f9;color:#475569;border:1.5px solid #e2e8f0" onclick="window.close()">Close</button>' +
    '</div>' +
  '</div></body></html>';

  var w = window.open('', '_blank', 'width=960,height=900');
  if (!w) { toast('Please allow popups to print', 'error'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

function loadRouteStats(rid) {
  // This is now only called when a specific route card is expanded.
  // It fetches full bus + assignment arrays for that one route only.
  return Promise.all([
    apiGet(API_TRANSPORT_BUSES + '?routeId=' + rid, true),
    apiGet(API_TRANSPORT_ASSIGN + '?routeId=' + rid + '&session=' + encodeURIComponent(currentSession || ''), true)
  ]).then(function(results) {
    routeBusCache[rid] = results[0].data || [];
    routeStuCache[rid] = results[1].data || [];
    var bc = document.getElementById('rbc-' + rid);
    var sc = document.getElementById('rsc-' + rid);
    if (bc) bc.textContent = routeBusCache[rid].length + ' bus' + (routeBusCache[rid].length !== 1 ? 'es' : '');
    if (sc) sc.textContent = routeStuCache[rid].length + ' student' + (routeStuCache[rid].length !== 1 ? 's' : '');
  });
}

function toggleRoute(rid) {
  var card = document.getElementById('rc-' + rid);
  var isExpanding = card.classList.toggle('expanded');
  if (isExpanding) {
    var body = document.getElementById('rb-' + rid);
    body.innerHTML = '<div class="fm-empty" style="padding:14px 0">Loading...</div>';
    loadRouteStats(rid).then(function() {
      renderRouteBody(rid);
    }).catch(function(e) {      // never show a route that did not load as one without buses and students
      body.innerHTML = '<div class="fm-empty" style="padding:14px 0;color:var(--red)">Could not be loaded (' + escH(e.message) + '). Close the route and open it again.</div>';
    });
  }
}

function renderRouteBody(rid) {
  var buses = routeBusCache[rid] || [];
  var stus  = routeStuCache[rid] || [];
  var html  = '<div class="sec-title">Buses</div>';
  if (buses.length) {
    html += '<div class="bus-grid">' + buses.map(function(b) {
      return '<div class="bus-card">' +
        (b.busNumber ? '<div class="bus-num">' + escH(b.busNumber) + '</div>' : '<div class="bus-num-empty">No Bus No.</div>') +
        '<div class="bus-detail">Driver: ' + escH(b.driverName) + '</div>' +
        '<div class="bus-detail">Ph: ' + escH(b.driverContact) + '</div>' +
        (b.capacity ? '<div class="bus-detail">Seats: ' + b.capacity + '</div>' : '') +
        '<div style="display:flex;gap:5px;margin-top:8px">' +
        '<button class="btn-edit" onclick="openBusModal(\'' + rid + '\',\'' + b._id + '\')">Edit</button>' +
        '<button class="btn-danger" onclick="deleteBus(\'' + b._id + '\',\'' + rid + '\')">Del</button>' +
        '</div></div>';
    }).join('') + '</div>';
  } else {
    html += '<div style="font-size:12px;color:var(--text3);padding:5px 0 11px">No buses added.</div>';
  }
  html += '<button class="add-bus-btn" onclick="openBusModal(\'' + rid + '\',null)">+ Add Bus</button>';
  // ── Fee months for this route ──
  var mthsR  = getSessionMonths();
  var monR   = routeMonthsOf(rid);
  var allSelR = monR.length === 12;
  html += '<div class="sec-title" style="margin-top:16px">Fee Charged Months</div>';
  html += '<div style="font-size:11px;color:var(--text3);font-weight:600;margin-bottom:7px">Deselect months when transport fee is NOT charged (e.g. summer vacation)</div>';
  html += '<div class="month-grid" id="rb-tfbmon-' + rid + '">' +
    '<div class="m-chip all-m ' + (allSelR ? 'selected' : '') + '" onclick="rbTFbToggleAllMon(\'' + rid + '\')">All</div>' +
    mthsR.map(function(m) {
      return '<div class="m-chip ' + (monR.indexOf(m) > -1 ? 'selected' : '') +
        '" onclick="rbTFbToggleMon(\'' + rid + '\',' + m + ')">' + SHORT_MONTHS[m] + '</div>';
    }).join('') + '</div>';
  html += '<button class="btn-primary" style="font-size:11px;padding:6px 14px;margin-top:9px;margin-bottom:4px" ' +
    'onclick="saveRouteMonths(\'' + rid + '\')">&#128190; Save Fee Months</button>';
  html += '<div class="sec-title" style="margin-top:16px">Assigned Students</div>';
  if (stus.length) {
    html += '<div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:9px">' + stus.map(function(s) {
      var nm = (s.student && s.student.name) ? s.student.name : '?';
      var cn = (s.student && s.student.class && s.student.class.className) ? s.student.class.className : '';
      var busInfo = s.busNumber ? ' · ' + escH(s.busNumber) : '';
      var busId = s.busId ? String(s.busId._id || s.busId) : '';
return '<div class="stu-chip-sm">' +
  '<div class="stu-av-sm">' + nm.charAt(0).toUpperCase() + '</div>' +
  escH(nm) +
  '<span style="color:var(--text3);font-size:10px">' + escH(cn) + busInfo + '</span>' +
  '<button onclick="openChangeBusModal(\'' + s._id + '\',\'' + escA(nm) + '\',\'' + busId + '\',\'' + rid + '\')"' +
    ' style="font-size:9px;font-weight:800;background:#eff6ff;color:#3b82f6;border:1px solid #bfdbfe;border-radius:4px;padding:1px 5px;cursor:pointer;font-family:inherit;margin-left:2px">Bus</button>' +
  '<span class="stu-chip-remove" onclick="removeAssignment(\'' + s._id + '\',\'' + rid + '\')">X</span>' +
  '</div>';
    }).join('') + '</div>';
  } else {
    html += '<div style="font-size:12px;color:var(--text3);padding:5px 0 9px">No students assigned.</div>';
  }
  html += '<button class="btn-green" onclick="openAssignModal(\'' + rid + '\')">+ Assign Students</button>';
  document.getElementById('rb-' + rid).innerHTML = html;
}


function openChangeBusModal(assignmentId, studentName, currentBusId, rid) {
  var buses = routeBusCache[rid] || [];
  document.getElementById('cbm2-aid').value  = assignmentId;
  document.getElementById('cbm2-rid').value  = rid;
  document.getElementById('cbm2-sub').textContent = 'Changing bus for: ' + studentName;

  var sel = document.getElementById('cbm2-bus');
  sel.innerHTML =
    '<option value="">No specific bus</option>' +
    buses.map(function(b) {
      return '<option value="' + b._id + '"' + (String(b._id) === currentBusId ? ' selected' : '') + '>' +
        escH(b.busNumber || 'Bus') + ' — ' + escH(b.driverName) + '</option>';
    }).join('');

  openModal('change-bus-modal');
}

function saveChangeBus() {
  var aid     = document.getElementById('cbm2-aid').value;
  var rid     = document.getElementById('cbm2-rid').value;
  var newBusId = document.getElementById('cbm2-bus').value || null;
  var session = currentSession;

  // Find the studentId from cache
  var assignment = (routeStuCache[rid] || []).find(function(a) {
    return String(a._id) === String(aid);
  });
  if (!assignment) { toast('Assignment not found', 'error'); return; }

  var sid = String(assignment.studentId || (assignment.student && assignment.student._id));

  var btn = document.getElementById('cbm2-save-btn');
  setLoading(btn, true);

  apiPost(API_TRANSPORT_ASSIGN, { studentId: sid, routeId: rid, busId: newBusId, session: session }, true)
    .then(function() {
      toast('Bus updated');
      closeModal('change-bus-modal');
      routeStuCache[rid] = null;
      return loadRouteStats(rid);
    })
    .then(function() {
      var card = document.getElementById('rc-' + rid);
      if (card && card.classList.contains('expanded')) renderRouteBody(rid);
      refreshTransport();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save'; });
}

function openEditRouteModal(id) {
  var rt = transportRoutes.find(function(r) { return r._id === id; });
  if (!rt) return;
  document.getElementById('er-id').value     = id;
  document.getElementById('er-name').value   = rt.name;
  document.getElementById('er-amount').value = rt.amount;
  document.getElementById('er-from').value   = rt.from;
  document.getElementById('er-to').value     = rt.to;
  openModal('edit-route-modal');
}

function saveEditRoute() {
  var id     = document.getElementById('er-id').value;
  var name   = document.getElementById('er-name').value.trim();
  var amount = parseInt(document.getElementById('er-amount').value) || 0;
  var from   = document.getElementById('er-from').value.trim();
  var to     = document.getElementById('er-to').value.trim();
  if (!name || !from || !to || amount == null || isNaN(amount) || amount < 0) { toast('All fields required', 'error'); return; }
  var btn = document.getElementById('er-save-btn');
  setLoading(btn, true);
  withCode(function(code) { return apiPut(API_TRANSPORT_ROUTES + '/' + id, withCodeBody({name: name, amount: amount, from: from, to: to}, code), true); })
    .then(function() {
  toast('Route updated — fee status will now reflect the new amount automatically');
  closeModal('edit-route-modal');

  feeStatusDirty = true;

  return loadTransportRoutes();
})
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save'; });
}

function openBusRosterFromReg(k) {
  var d = FLEET_REG[k];
  if (!d) {
    console.error("Invalid key:", k);
    return;
  }

  openBusRosterModal(
    d.bus,
    d.routeId,
    d.students,
    d.route,
    d.isUnassigned
  );
}

function deleteRoute(id) {
  if (!confirm('Delete this route?')) return;
  withCode(function(code) { return apiDelete(API_TRANSPORT_ROUTES + '/' + id, true, codeHeader(code)); })
    .then(function() { toast('Route deleted'); feeStatusDirty = true; return loadTransportRoutes(); })
    .catch(function(e) { toast(e.message, 'error'); });
}

function openBusModal(rid, busId) {
  document.getElementById('bm-route-id').value = rid;
  document.getElementById('bm-bus-id').value   = busId || '';
  if (busId) {
    var b = (routeBusCache[rid] || []).find(function(x) { return x._id === busId; });
    document.getElementById('bm-num').value      = (b && b.busNumber)     || '';
    document.getElementById('bm-capacity').value = (b && b.capacity)      || '';
    document.getElementById('bm-driver').value   = (b && b.driverName)    || '';
    document.getElementById('bm-contact').value  = (b && b.driverContact) || '';
    document.getElementById('bus-modal-title').textContent = 'Edit Bus';
  } else {
    ['bm-num', 'bm-capacity', 'bm-driver', 'bm-contact'].forEach(function(id) { document.getElementById(id).value = ''; });
    document.getElementById('bus-modal-title').textContent = 'Add Bus';
  }
  openModal('bus-modal');
}

function saveBus() {
  var rid           = document.getElementById('bm-route-id').value;
  var bid           = document.getElementById('bm-bus-id').value;
  var busNumber     = document.getElementById('bm-num').value.trim().toUpperCase() || null;
  var capacity      = parseInt(document.getElementById('bm-capacity').value) || null;
  var driverName    = document.getElementById('bm-driver').value.trim();
  var driverContact = document.getElementById('bm-contact').value.trim();
  if (!driverName || !driverContact) { toast('Driver name and contact required', 'error'); return; }
  var btn = document.getElementById('bm-save-btn');
  setLoading(btn, true);
  var p = bid
    ? withCode(function(code) { return apiPut(API_TRANSPORT_BUSES + '/' + bid, withCodeBody({busNumber: busNumber, capacity: capacity, driverName: driverName, driverContact: driverContact}, code), true); })
    : apiPost(API_TRANSPORT_BUSES, {routeId: rid, busNumber: busNumber, capacity: capacity, driverName: driverName, driverContact: driverContact}, true);
  p.then(function() {
    toast(bid ? 'Bus updated' : 'Bus added');
    closeModal('bus-modal');
    return loadRouteStats(rid);
  }).then(function() {
    var card = document.getElementById('rc-' + rid);
    if (card && card.classList.contains('expanded')) renderRouteBody(rid);
    refreshTransport();
  }).catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save Bus'; });
}

function deleteBus(bid, rid) {
  if (!confirm('Delete this bus?')) return;
  withCode(function(code) { return apiDelete(API_TRANSPORT_BUSES + '/' + bid, true, codeHeader(code)); })
    .then(function() {
      toast('Bus deleted');
      return loadRouteStats(rid);
    }).then(function() {
      var card = document.getElementById('rc-' + rid);
      if (card && card.classList.contains('expanded')) renderRouteBody(rid);
      refreshTransport();
    }).catch(function(e) { toast(e.message, 'error'); });
}

function openAssignModal(rid) {
  var cachePromise = routeStuCache[rid] ? Promise.resolve() : loadRouteStats(rid);
  var loadPromise  = allStudents.length  ? Promise.resolve() : loadAllStudents();

  return Promise.all([cachePromise, loadPromise]).then(function() {
    document.getElementById('am-route-id').value = rid;
    var rt = transportRoutes.find(function(r) { return r._id === rid; });
    document.getElementById('assign-modal-sub').textContent =
      'Assigning to: ' + ((rt && rt.name) || 'Route');

    var amCls = document.getElementById('am-class');
    amCls.innerHTML = '<option value="">All Classes</option>' +
      classes.map(function(c) {
        return '<option value="' + c._id + '">' + escH(c.className) + '</option>';
      }).join('');
    document.getElementById('am-search').value = '';
    pendingBusSelections = {};

    // ── Populate & show global bus selector ──
    var buses      = routeBusCache[rid] || [];
    var amBusRow   = document.getElementById('am-bus-row');
    var amBusSel   = document.getElementById('am-bus');
    if (buses.length > 0 && amBusRow && amBusSel) {
      amBusSel.innerHTML =
        '<option value="">Tap to select bus</option>' +
        buses.map(function(b) {
          return '<option value="' + b._id + '">' +
            escH(b.busNumber || 'Bus') + ' — ' + escH(b.driverName) + '</option>';
        }).join('');
      amBusSel.onchange = applyGlobalBus;
      amBusRow.style.display = 'block';
    } else if (amBusRow) {
      amBusRow.style.display = 'none';
    }

    filterAssignStudents();
    openModal('assign-modal');
  }).catch(function(e) { toast(e.message, 'error'); });
}

// Called when global bus selector changes — applies to ALL checked students
function applyGlobalBus() {
  var globalBusId = document.getElementById('am-bus').value;
  document.querySelectorAll('#assign-student-list input[type="checkbox"]:checked').forEach(function(cb) {
    var sid = cb.value;
    if (globalBusId) {
      pendingBusSelections[sid] = globalBusId;
    } else {
      delete pendingBusSelections[sid];
    }
    // Visually update per-student dropdown too
    var perSelect = document.querySelector(
      '#assign-student-list .bus-select[data-student-id="' + sid + '"]'
    );
    if (perSelect) perSelect.value = globalBusId || perSelect.options[0].value;
  });
  var count = document.querySelectorAll('#assign-student-list input[type="checkbox"]:checked').length;
  if (globalBusId && count > 0) {
    toast(count + ' student(s) set to this bus');
  }
}

// Called when a student checkbox is checked/unchecked
function onStudentCheck(cb) {
  var sid = cb.value;
  if (!cb.checked) {
    delete pendingBusSelections[sid];
    return;
  }
  // Auto-apply global bus to newly checked student
  var globalBusId = document.getElementById('am-bus') && document.getElementById('am-bus').value;
  if (globalBusId) {
    pendingBusSelections[sid] = globalBusId;
    var perSelect = document.querySelector(
      '#assign-student-list .bus-select[data-student-id="' + sid + '"]'
    );
    if (perSelect) perSelect.value = globalBusId;
  }
}

function filterAssignStudents() {
  var cls    = document.getElementById('am-class').value;
  var search = document.getElementById('am-search').value.toLowerCase().trim();
  var rid    = document.getElementById('am-route-id').value;
  var buses  = routeBusCache[rid] || [];

  // Build map of already-assigned student IDs
  var assignedMap = {};
  (routeStuCache[rid] || []).forEach(function(a) {
    var sid = String(a.studentId || (a.student && a.student._id));
    assignedMap[sid] = true;
  });

  // Only show UNASSIGNED students
  var list = allStudents.filter(function(s) {
    if (assignedMap[String(s._id)]) return false; // already on route — hide
    if (cls) {
      var cid = s.classId && s.classId._id ? String(s.classId._id) : String(s.classId || '');
      if (cid !== String(cls)) return false;
    }
    if (search) {
      if (!(s.name && s.name.toLowerCase().includes(search)) &&
          !String(s.rollNo || '').includes(search)) return false;
    }
    return true;
  });

  var el = document.getElementById('assign-student-list');
  el.style.alignItems = 'stretch';

  if (!list.length) {
    el.innerHTML = '<div class="fm-empty">No unassigned students found for this route.</div>';
    return;
  }

  var hasBuses = buses.length > 0;

 el.innerHTML = list.map(function(s) {
  var cn      = (s.classId && s.classId.className) || (s.class && s.class.className) || '';
  var initial = s.name.charAt(0).toUpperCase();

  return '<label style="display:flex;flex-direction:column;padding:10px 12px;border-radius:8px;cursor:pointer;' +
    'border:1.5px solid #e2e8f0;background:#fff;width:100%;list-style:none">' +
    '<div style="display:flex;align-items:center;gap:12px;width:100%">' +
      '<input type="checkbox" value="' + s._id + '"' +
        ' onchange="onStudentCheck(this)"' +
        ' style="width:16px;height:16px;flex-shrink:0;cursor:pointer;accent-color:#4f46e5;margin:0">' +
      '<div style="width:34px;height:34px;border-radius:8px;background:#4f46e5;display:flex;align-items:center;' +
        'justify-content:center;font-size:13px;font-weight:700;color:#fff;flex-shrink:0">' + initial + '</div>' +
      '<div style="flex:1;min-width:0">' +
        '<div style="font-size:13px;font-weight:700;color:#0f172a">' + escH(s.name) + '</div>' +
        '<div style="font-size:11px;color:#94a3b8;margin-top:1px">' +
          escH(cn) + (s.rollNo ? ' · Roll ' + s.rollNo : '') +
          (s.fatherName ? ' · S/O ' + escH(s.fatherName) : '') +
        '</div>' +
      '</div>' +
    '</div>' +
  '</label>';
}).join('');
}

function saveAssignments() {
  var rid     = document.getElementById('am-route-id').value;
  var session = currentSession || document.getElementById('st-session').value;
  if (!session) { toast('Session not loaded yet', 'error'); return; }

  var students = [];
  document.querySelectorAll('#assign-student-list input[type="checkbox"]:checked').forEach(function(cb) {
  var sid = cb.value;
  if (!sid || sid === 'undefined') return; // ← skip invalid IDs
  var busId = pendingBusSelections[sid] || null;
  if (!busId) {
    var globalSel = document.getElementById('am-bus');
    busId = (globalSel && globalSel.value) ? globalSel.value : null;
  }
  students.push({ studentId: sid, busId: busId });
});

  if (!students.length) { toast('Select at least one student', 'error'); return; }

  var btn = document.getElementById('am-save-btn');
  setLoading(btn, true);

  // The server takes the whole list of the route. It is read again right before saving, so a student
  // somebody else has just added is not taken off.
  apiGet(API_TRANSPORT_ASSIGN + '?routeId=' + rid + '&session=' + encodeURIComponent(session), true)
    .then(function(r) {
      var picked = {};
      students.forEach(function(x) { picked[x.studentId] = true; });
      var list = (r.data || []).map(function(a) {
        return { studentId: String(a.studentId && a.studentId._id ? a.studentId._id : a.studentId || (a.student && a.student._id) || ''),
                 busId: a.busId ? String(a.busId._id || a.busId) : null };
      }).filter(function(x) { return /^[0-9a-f]{24}$/i.test(x.studentId) && !picked[x.studentId]; }).concat(students);
      return withCode(function(code) { return apiPost(API_TRANSPORT_ASSIGN, withCodeBody({ routeId: rid, students: list, session: session }, code), true); });
    })
    .then(function() {
      toast(students.length + ' student(s) assigned');
      closeModal('assign-modal');
      pendingBusSelections = {};
      routeStuCache[rid] = null;
      routeBusCache[rid] = null;
      return loadRouteStats(rid);
    })
    .then(function() {
      var card = document.getElementById('rc-' + rid);
      if (card && card.classList.contains('expanded')) renderRouteBody(rid);
      refreshTransport();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save'; });
}

function removeAssignment(aid, rid) {
  if (!confirm('Remove from route?')) return;
  withCode(function(code) { return apiDelete(API_TRANSPORT_ASSIGN + '/' + aid, true, codeHeader(code)); })
    .then(function() {
      toast('Removed');
      routeStuCache[rid] = null;
      return loadRouteStats(rid);
    }).then(function() { 
      renderRouteBody(rid); 
      feeStatusDirty = true;
      refreshTransport();
    })
    .catch(function(e) { toast(e.message, 'error'); });
}

function initFeeSetupTab() {
  initBuilderState();
  initTransportBuilderState();
  renderFeeBuilder();
  renderTransportFeeBuilder();
  updateTransportNote();
  var session = document.getElementById('fs-session').value;
  if (session) loadExistingStructure(session);
}

function getSessionMonths() {
  var months = [];
  for (var i = 0; i < 12; i++) months.push((startMonth + i) % 12);
  return months;
}

function initBuilderState() {
  feeHeads.forEach(function(fh) {
    if (!fbs[fh._id]) fbs[fh._id] = {name: fh.name, color: fh.color, enabled: false, amount: '', classIds: [], dueMonths: []};
  });
}

function initTransportBuilderState() {
  transportRoutes.forEach(function(rt) {
    if (!transportFbs[rt._id]) {
      transportFbs[rt._id] = { dueMonths: getSessionMonths().slice() };
    }
  });
}

function onSessionChange() {
  var session = document.getElementById('fs-session').value;
  if (!session) return;
  Object.keys(fbs).forEach(function(k) { fbs[k].enabled = false; fbs[k].amount = ''; fbs[k].classIds = []; fbs[k].dueMonths = []; });
  transportFbs = {};
  initTransportBuilderState();
  renderFeeBuilder();
  renderTransportFeeBuilder();
  buildPreview();
  loadExistingStructure(session);
}

// Fee Setup of the next session: copy this session's fees as they are, or build by hand
function renderFeeSetupSessionNote(session, hasStructure) {
  var box = document.getElementById('fs-session-note');
  if (!box) return;
  var pos = sessionPosition(session);
  var I = SESSION_INFO;
  if (pos === 'next' && !hasStructure && I) {
    box.innerHTML = '<div class="copy-box"><div class="cb-title">&#128203; ' + escH(sessionLabelOf(session)) + ' is not created yet</div>' +
      '<div class="cb-sub">Copy the fees and transport prices of ' + escH(sessionLabelOf(I.current)) + ' into it exactly as they are, then change what you need here. ' +
      'After that the two sessions are separate. (Or build it below by hand.)</div>' +
      '<div class="cb-row"><button type="button" class="btn-primary" id="fs-copy-btn" onclick="copyFeesToNext()">Copy fees from ' + escH(I.current) + '</button></div></div>';
  } else if (pos === 'past') {
    box.innerHTML = '<div class="copy-box cb-past">&#128274; ' + escH(sessionLabelOf(session)) + ' is finished. Its transport prices are kept as they were; ' +
      'change fees here only to correct a mistake (security code).</div>';
  } else if (pos === 'next') {
    box.innerHTML = '<div class="copy-box cb-next">&#128197; Fees of the next session. Changes here do not touch ' + escH(I ? I.current : 'this session') + '. ' +
      'Transport prices for ' + escH(session) + ' are set per route below.</div>';
  } else {
    box.innerHTML = '';
  }
}

function copyFeesToNext() {
  var btn = document.getElementById('fs-copy-btn');
  setLoading(btn, true);
  apiPost(API_SESSIONS + '/create', {}, true)
    .then(function(r) {
      toast(r.message || 'Fees copied');
      return refreshSessionInfo().then(function() { onSessionChange(); });
    })
    .catch(function(e) { toast(e.message, 'error'); setLoading(btn, false); });
}
window.copyFeesToNext = copyFeesToNext;


function chosenStartMonth() {
  var n = parseInt(document.getElementById('fs-start-month').value, 10);
  return n >= 0 && n <= 11 ? n : 3;      // January is 0
}
function onStartMonthChange() {
  startMonth = chosenStartMonth();
  feeHeads.forEach(function(fh) { if (fbs[fh._id] && fbs[fh._id].enabled) renderFBMonths(fh._id); });
  renderTransportFeeBuilder();
  buildPreview();
}

var fsReq = 0, fsLoadedFor = null;      // which session's saved fees are on the screen (null: not loaded, nothing may be saved over them)
function loadExistingStructure(session) {
  var my = ++fsReq;
  fsLoadedFor = null;
  return apiGet(API_FEE_STRUCTURE + '?session=' + encodeURIComponent(session), true)
    .then(function(res) {
      if (my !== fsReq) return;           // another session was picked in the meantime
      fsLoadedFor = session;
      renderFeeSetupSessionNote(session, !!res.data);
      if (!res.data) return;
      var s = res.data;
      if (s.startMonth !== undefined) {
        startMonth = s.startMonth;
        document.getElementById('fs-start-month').value = s.startMonth;
      }
      (s.entries || []).forEach(function(e) {
        var id = String((e.feeHeadId && e.feeHeadId._id) ? e.feeHeadId._id : e.feeHeadId);
        if (fbs[id]) {
          fbs[id].enabled   = true;
          fbs[id].amount    = e.amount;
          fbs[id].classIds  = (e.classIds || []).map(function(c) { return String(c && c._id ? c._id : c); });
          fbs[id].dueMonths = Array.from(e.dueMonths || []);
        }
      });
      (s.transportEntries || []).forEach(function(te) {
        var rid = String((te.routeId && te.routeId._id) ? te.routeId._id : te.routeId);
        if (rid) {
          transportFbs[rid] = { dueMonths: Array.from(te.dueMonths || []), amount: te.amount };
        }
      });
      // a finished session keeps the route prices it had
      (s.frozenTransportPrices || []).forEach(function(fp) {
        var rid = String((fp.routeId && fp.routeId._id) ? fp.routeId._id : fp.routeId);
        if (!rid) return;
        if (!transportFbs[rid]) transportFbs[rid] = { dueMonths: getSessionMonths().slice() };
        transportFbs[rid].frozen = fp.amount;
      });
      renderTransportFeeBuilder();

      renderFeeBuilder();
      buildPreview();
     // toast('Structure loaded');
    }).catch(function(e) {
      if (my !== fsReq) return;
      var box = document.getElementById('fs-session-note');
      if (box) box.innerHTML = '<div class="copy-box cb-past">&#9888;&#65039; The saved fees of ' + escH(sessionLabelOf(session)) + ' could not be loaded (' + escH(e.message) + '). ' +
        'What you see below is not your saved setup. <div class="cb-row"><button type="button" class="btn-primary" onclick="onSessionChange()">Try again</button></div></div>';
    });
}

function updateTransportNote() {
  var el = document.getElementById('transport-note-text');
  if (!el) return;
  if (!transportRoutes.length) {
    el.textContent = 'No transport routes. Add routes in Tab 2 first.';
    return;
  }
  el.textContent = transportRoutes.length + ' transport route' +
    (transportRoutes.length !== 1 ? 's' : '') +
    ' auto-added to fee structure. Fee per student is set per route in Tab 2. ' +
    'Use the cards above to configure which months each route is charged.';
}

function renderTransportFeeBuilder() {
  var section = document.getElementById('transport-builder-section');
  var el      = document.getElementById('transport-builder-list');
  if (!section || !el) return;

  if (!transportRoutes.length) {
    section.style.display = 'none';
    return;
  }
  section.style.display = 'block';

  var fsSession = (document.getElementById('fs-session') || {}).value || currentSession;
  var fsPos = sessionPosition(fsSession);
  el.innerHTML = transportRoutes.map(function(rt) {
    var tfb    = transportFbs[rt._id] || { dueMonths: getSessionMonths().slice() };
    var months = getSessionMonths();
    var allSel = tfb.dueMonths.length === 12;
    var price  = routePriceFor(rt, fsSession);
    var priceHtml = fsPos === 'next'
      ? '<div class="fm-form-group" style="margin-bottom:10px"><label class="fm-label">Fee per month in ' + escH(fsSession) + ' (Rs.)</label>' +
          '<input type="number" min="1" class="fm-input" style="max-width:160px" value="' + price + '" oninput="tFbAmount(\'' + rt._id + '\', this.value)">' +
          (price !== Number(rt.amount) ? ' <span class="fm-card-sub" style="display:inline">now Rs.' + rt.amount + '</span>' : '') + '</div>'
      : fsPos === 'past'
        ? '<div class="fm-card-sub" style="margin-bottom:8px">Rs.' + price + ' a month in ' + escH(fsSession) + ' (kept as it was)</div>'
        : '';

    var monthChips =
      '<div class="m-chip all-m ' + (allSel ? 'selected' : '') + '" onclick="tFbToggleAllMon(\'' + rt._id + '\')">All</div>' +
      months.map(function(m) {
        return '<div class="m-chip ' + (tfb.dueMonths.indexOf(m) > -1 ? 'selected' : '') +
          '" onclick="tFbToggleMon(\'' + rt._id + '\',' + m + ')">' + SHORT_MONTHS[m] + '</div>';
      }).join('');

    return '<div class="fb-card on" style="border-color:#fed7aa">' +
      '<div class="fb-header" style="background:#fff7ed">' +
        '<div style="width:28px;height:28px;border-radius:7px;background:linear-gradient(135deg,#ea580c,#f97316);display:flex;align-items:center;justify-content:center;font-size:13px;flex-shrink:0">&#128652;</div>' +
        '<div class="fb-title">' + escH(rt.name) +
          ' <span style="font-size:11px;font-weight:600;color:var(--text3)">' + escH(rt.from) + ' → ' + escH(rt.to) + '</span></div>' +
        '<div class="fb-summary ok" id="tfbsum-' + rt._id + '">Rs.' + price + ' × ' + tfb.dueMonths.length + 'mo</div>' +
      '</div>' +
      '<div class="fb-body" style="border-top:1.5px solid #fed7aa;background:#fffbf5">' + priceHtml +
        '<div class="fm-form-group" style="margin-bottom:0"><label class="fm-label">Due Months (deselect months when transport is not charged)</label>' +
        '<div class="month-grid" id="tfbmon-' + rt._id + '">' + monthChips + '</div></div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function tFbToggleMon(rid, m) {
  if (!transportFbs[rid]) transportFbs[rid] = { dueMonths: [] };
  var idx = transportFbs[rid].dueMonths.indexOf(m);
  if (idx > -1) transportFbs[rid].dueMonths.splice(idx, 1);
  else          transportFbs[rid].dueMonths.push(m);
  renderTransportMonthChips(rid);
  updateTransportFBSummary(rid);
}

function tFbToggleAllMon(rid) {
  if (!transportFbs[rid]) transportFbs[rid] = { dueMonths: [] };
  transportFbs[rid].dueMonths = transportFbs[rid].dueMonths.length === 12
    ? []
    : getSessionMonths().slice();
  renderTransportMonthChips(rid);
  updateTransportFBSummary(rid);
}

function renderTransportMonthChips(rid) {
  var el = document.getElementById('tfbmon-' + rid);
  if (!el) return;
  var tfb    = transportFbs[rid] || { dueMonths: [] };
  var months = getSessionMonths();
  var allSel = tfb.dueMonths.length === 12;
  el.innerHTML =
    '<div class="m-chip all-m ' + (allSel ? 'selected' : '') + '" onclick="tFbToggleAllMon(\'' + rid + '\')">All</div>' +
    months.map(function(m) {
      return '<div class="m-chip ' + (tfb.dueMonths.indexOf(m) > -1 ? 'selected' : '') +
        '" onclick="tFbToggleMon(\'' + rid + '\',' + m + ')">' + SHORT_MONTHS[m] + '</div>';
    }).join('');
}

function updateTransportFBSummary(rid) {
  var el = document.getElementById('tfbsum-' + rid);
  if (!el) return;
  var rt  = transportRoutes.find(function(r) { return r._id === rid; });
  var tfb = transportFbs[rid] || { dueMonths: [] };
  var fsSession = (document.getElementById('fs-session') || {}).value || currentSession;
  el.textContent = (rt ? 'Rs.' + routePriceFor(rt, fsSession) + ' × ' : '') + tfb.dueMonths.length + 'mo';
  el.className = 'fb-summary' + (tfb.dueMonths.length > 0 ? ' ok' : '');
}

// A route's monthly price in a session: the current session uses the route's price (Tab 2), the next
// session its own price (set below), a finished session the price it had.
function routePriceFor(rt, session) {
  var tfb = transportFbs[rt._id] || {};
  var pos = sessionPosition(session);
  if (pos === 'past' && tfb.frozen != null) return Number(tfb.frozen) || 0;
  if (pos !== 'current' && Number(tfb.amount) > 0) return Number(tfb.amount);
  return Number(rt.amount) || 0;
}

function tFbAmount(rid, v) {
  if (!transportFbs[rid]) transportFbs[rid] = { dueMonths: getSessionMonths().slice() };
  var n = parseInt(v, 10);
  transportFbs[rid].amount = n > 0 ? n : null;
  updateTransportFBSummary(rid);
}
window.tFbAmount = tFbAmount;

function rbTFbToggleMon(rid, m) {
  var list = routeMonthsOf(rid), idx = list.indexOf(m);
  if (idx > -1) list.splice(idx, 1); else list.push(m);
  rbRefreshMonthChips(rid);
}

function rbTFbToggleAllMon(rid) {
  routeMonths[rid] = routeMonthsOf(rid).length === 12 ? [] : getSessionMonths().slice();
  rbRefreshMonthChips(rid);
}

function rbRefreshMonthChips(rid) {
  var el = document.getElementById('rb-tfbmon-' + rid);
  if (!el) return;
  var list = routeMonthsOf(rid), months = getSessionMonths();
  el.innerHTML =
    '<div class="m-chip all-m ' + (list.length === 12 ? 'selected' : '') + '" onclick="rbTFbToggleAllMon(\'' + rid + '\')">All</div>' +
    months.map(function(m) {
      return '<div class="m-chip ' + (list.indexOf(m) > -1 ? 'selected' : '') +
        '" onclick="rbTFbToggleMon(\'' + rid + '\',' + m + ')">' + SHORT_MONTHS[m] + '</div>';
    }).join('');
}

// Saves the months of ONE route. Everything else of the fee setup is sent back exactly as the server has it.
function saveRouteMonths(rid) {
  var session = currentSession;
  if (!session) { toast('Session not loaded', 'error'); return; }
  var months = routeMonthsOf(rid).slice();
  if (!months.length) { toast('Choose at least one month. (For a free route set its price to 0.)', 'error'); return; }
  var route = transportRoutes.find(function(x) { return String(x._id) === String(rid); });
  if (!route || Number(route.amount) < 1) { toast('This route is free (Rs.0), so no months are charged', 'error'); return; }

  var btn = document.querySelector('[onclick="saveRouteMonths(\'' + rid + '\')"]');
  if (btn) { btn.disabled = true; btn.innerHTML = '...'; }
  function idOf(x) { return String((x && x._id) ? x._id : x); }

  apiGet(API_FEE_STRUCTURE + '?session=' + encodeURIComponent(session), true)
    .then(function(res) {
      var existing = res.data || {};
      var entries = (existing.entries || []).map(function(e) {
        return { feeHeadId: idOf(e.feeHeadId), amount: e.amount, classIds: (e.classIds || []).map(idOf), dueMonths: e.dueMonths };
      });
      var saved = {};
      (existing.transportEntries || []).forEach(function(te) { saved[idOf(te.routeId)] = te; });
      var now = sessionPosition(session) === 'current';
      var transportEntries = transportRoutes.map(function(rt) {
        var te = saved[String(rt._id)] || {};
        return {
          routeId:   rt._id,
          // this session: the route's price (Tab 2); another session keeps its own prices
          amount:    now ? rt.amount : (Number(te.amount) > 0 ? Number(te.amount) : rt.amount),
          dueMonths: String(rt._id) === String(rid) ? months : (te.dueMonths && te.dueMonths.length ? te.dueMonths : getSessionMonths())
        };
      }).filter(function(te) { return Number(te.amount) >= 1; });

      return withCode(function(code) {
        return apiPost(API_FEE_STRUCTURE, withCodeBody({
          session: session, startMonth: existing.startMonth != null ? existing.startMonth : startMonth,
          entries: entries, transportEntries: transportEntries
        }, code), true);
      });
    })
    .then(function() { toast('Fee months saved'); feeStatusDirty = true; })
    .catch(function(e) { toast(e.message, 'error'); return loadRouteMonths().then(function() { rbRefreshMonthChips(rid); }); })
    .finally(function() { if (btn) { btn.disabled = false; btn.innerHTML = '&#128190; Save Fee Months'; } });
}

function renderFeeBuilder() {
  var el = document.getElementById('reg-builder-list');
  if (!feeHeads.length) { el.innerHTML = '<div class="builder-empty">No fee heads. Add in Tab 1.</div>'; return; }
  el.innerHTML = feeHeads.map(function(fh) {
    var s   = fbs[fh._id] || {};
    var sum = fbSummary(fh._id);
    return '<div class="fb-card ' + (s.enabled ? 'on' : '') + '" id="fbc-' + fh._id + '">' +
      '<div class="fb-header" onclick="toggleFBCard(\'' + fh._id + '\')">' +
      '<label class="toggle-wrap" onclick="event.stopPropagation()">' +
      '<div class="toggle-sw"><input type="checkbox" id="fbtog-' + fh._id + '" ' + (s.enabled ? 'checked' : '') +
      ' onchange="onFBToggle(\'' + fh._id + '\',this.checked)"><div class="slider"></div></div></label>' +
      '<span class="color-dot ' + fh.color + '"></span>' +
      '<div class="fb-title">' + escH(fh.name) + '</div>' +
      '<div class="fb-summary ' + (s.enabled && sum ? 'ok' : '') + '" id="fbsum-' + fh._id + '">' + (sum || (s.enabled ? 'Configure below' : 'Off')) + '</div>' +
      '</div>' +
      '<div class="fb-body" ' + (s.enabled ? '' : 'style="display:none"') + '>' +
      '<div class="fm-grid-2" style="margin-bottom:13px">' +
      '<div class="fm-form-group" style="margin-bottom:0"><label class="fm-label">Amount per month</label>' +
      '<input type="number" id="fbamt-' + fh._id + '" class="fm-input" placeholder="e.g. 1500" min="1" value="' + (s.amount || '') + '"' +
      ' oninput="onFbAmtInput(\'' + fh._id + '\',this.value)"></div></div>' +
      '<div class="fm-form-group"><label class="fm-label">Applicable Classes</label><div class="chip-grid" id="fbcls-' + fh._id + '"></div></div>' +
      '<div class="fm-form-group" style="margin-bottom:0"><label class="fm-label">Due Months</label><div class="month-grid" id="fbmon-' + fh._id + '"></div></div>' +
      '</div></div>';
  }).join('');
  feeHeads.forEach(function(fh) { if (fbs[fh._id] && fbs[fh._id].enabled) { renderFBClasses(fh._id); renderFBMonths(fh._id); } });
}

function onFbAmtInput(fhId, val) {
  fbs[fhId].amount = parseInt(val) || '';
  updateFBSummary(fhId);
  buildPreview();
}

function toggleFBCard(id) {
  if (!fbs[id] || !fbs[id].enabled) return;
  var b = document.querySelector('#fbc-' + id + ' .fb-body');
  if (b) b.style.display = b.style.display === 'none' ? 'block' : 'none';
}

function onFBToggle(id, checked) {
  if (!fbs[id]) return;
  fbs[id].enabled = checked;
  var card = document.getElementById('fbc-' + id);
  if (card) card.classList.toggle('on', checked);
  var b = document.querySelector('#fbc-' + id + ' .fb-body');
  if (b) b.style.display = checked ? 'block' : 'none';
  updateFBSummary(id);
  if (checked) { renderFBClasses(id); renderFBMonths(id); }
  buildPreview();
}

function renderFBClasses(id) {
  var el = document.getElementById('fbcls-' + id);
  if (!el) return;
  var s      = fbs[id] || {};
  var allSel = classes.length > 0 && s.classIds.length === classes.length;
  var html   = '<div class="c-chip all-c ' + (allSel ? 'selected' : '') + '" onclick="fbToggleAllCls(\'' + id + '\')">' +
    '<div class="cb"></div>All</div>';
  html += classes.map(function(c) {
    var sel = s.classIds.indexOf(String(c._id)) > -1;
    return '<div class="c-chip ' + (sel ? 'selected' : '') + '" onclick="fbToggleCls(\'' + id + '\',\'' + c._id + '\')">' +
      '<div class="cb"></div>' + escH(c.className) + '</div>';
  }).join('');
  el.innerHTML = html;
}

function fbToggleCls(id, cid) {
  var s = fbs[id]; if (!s) return;
  var idx = s.classIds.indexOf(String(cid));
  if (idx > -1) s.classIds.splice(idx, 1); else s.classIds.push(String(cid));
  renderFBClasses(id); updateFBSummary(id); buildPreview();
}

function fbToggleAllCls(id) {
  var s = fbs[id]; if (!s) return;
  s.classIds = s.classIds.length === classes.length ? [] : classes.map(function(c) { return String(c._id); });
  renderFBClasses(id); updateFBSummary(id); buildPreview();
}

function renderFBMonths(id) {
  var el = document.getElementById('fbmon-' + id);
  if (!el) return;
  var s      = fbs[id] || {};
  var months = getSessionMonths();
  var html   = '<div class="m-chip all-m ' + (s.dueMonths.length === 12 ? 'selected' : '') + '" onclick="fbToggleAllMon(\'' + id + '\')">All</div>';
  html += months.map(function(m) {
    return '<div class="m-chip ' + (s.dueMonths.indexOf(m) > -1 ? 'selected' : '') + '" onclick="fbToggleMon(\'' + id + '\',' + m + ')">' + SHORT_MONTHS[m] + '</div>';
  }).join('');
  el.innerHTML = html;
}

function fbToggleMon(id, m) {
  var s = fbs[id]; if (!s) return;
  var idx = s.dueMonths.indexOf(m);
  if (idx > -1) s.dueMonths.splice(idx, 1); else s.dueMonths.push(m);
  renderFBMonths(id); updateFBSummary(id); buildPreview();
}

function fbToggleAllMon(id) {
  var s = fbs[id]; if (!s) return;
  s.dueMonths = s.dueMonths.length === 12 ? [] : getSessionMonths();
  renderFBMonths(id); updateFBSummary(id); buildPreview();
}

function fbSummary(id) {
  var s = fbs[id];
  if (!s || !s.enabled || !s.amount || !s.classIds.length || !s.dueMonths.length) return '';
  var cls = s.classIds.length === classes.length ? 'All Classes' : s.classIds.length + ' class' + (s.classIds.length > 1 ? 'es' : '');
  return 'Rs.' + Number(s.amount).toLocaleString() + ' / ' + cls + ' / ' + s.dueMonths.length + 'mo';
}

function updateFBSummary(id) {
  var el = document.getElementById('fbsum-' + id);
  if (!el) return;
  var s = fbSummary(id);
  el.textContent = s || ((fbs[id] && fbs[id].enabled) ? 'Configure below' : 'Off');
  el.className = 'fb-summary' + (s ? ' ok' : '');
}

function buildPreview() {

  var pc = document.getElementById('preview-card');
  if (!pc) return;

  pc.style.display = 'block';

  // Hide old table
  document.querySelector('#preview-table').style.display = 'none';

  var active = feeHeads.filter(function(fh) {
    return fbs[fh._id] && fbs[fh._id].enabled;
  });

  var classMap = {};

  active.forEach(function(fh) {

    var fb = fbs[fh._id];

    (fb.classIds || []).forEach(function(cid) {

      if (!classMap[cid]) classMap[cid] = {};

      classMap[cid][fh._id] = {
        amount: fb.amount,
        months: fb.dueMonths || []
      };

    });

  });

  // Session
  var session = document.getElementById('fs-session').value;

  // Build Cards
  var cardsHtml = Object.keys(classMap).map(function(cid) {

    var fhMap = classMap[cid];

    var cls = classes.find(function(c) {
      return String(c._id) === cid;
    });

    var clsName = (cls && cls.className) || cid;

    // Fee Head Rows
    var fhRows = active.map(function(fh) {

      var d = fhMap[fh._id];

      if (!d) return '';

      var dotClass = fh.color || 'dot-blue';

      return '' +

      '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #f1f5f9">' +

        '<div style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--text2)">' +

          '<span class="color-dot ' + dotClass + '"></span>' +
          escH(fh.name) +

        '</div>' +

        '<span style="font-family:\'JetBrains Mono\',monospace;font-size:12px;font-weight:800;color:var(--text)">' +

          'Rs.' + Number(d.amount).toLocaleString() +
          ' × ' + d.months.length + 'mo' +

        '</span>' +

      '</div>';

    }).join('');

    // Transport Row
    var transportRow = transportRoutes.length

      ? '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0">' +

          '<div style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#ea580c">' +

            '🚌 Transport' +

          '</div>' +

          '<span style="font-size:11px;color:#ea580c;font-weight:700">' +

            'Auto per student' +

          '</span>' +

        '</div>'

      : '';

    // Final Card
    return '' +

    '<div style="background:#fff;border:1.5px solid var(--border);border-radius:13px;padding:14px 16px;transition:.18s"' +

      ' onmouseover="this.style.borderColor=\'#c7d2fe\'"' +

      ' onmouseout="this.style.borderColor=\'var(--border)\'">' +

      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">' +

        '<span class="class-badge" style="font-size:13px;padding:4px 12px"' +

          ' onclick="openClassBreakdown(\'' + cid + '\',\'' + escA(clsName) + '\',\'' + session + '\')">' +

          escH(clsName) +

        '</span>' +

        '<div style="display:flex;gap:5px">' +

          '<button class="btn-edit"' +

            ' onclick="openEditEntryModal(\'' + cid + '\',\'' + escA(clsName) + '\')">' +

            'Edit' +

          '</button>' +

          '<button class="btn-danger"' +

            ' onclick="removeClassFromEntries(\'' + cid + '\',\'' + escA(clsName) + '\')">' +

            'Del' +

          '</button>' +

        '</div>' +

      '</div>' +

      fhRows +

      transportRow +

    '</div>';

  }).join('');

  // Create Grid Container
  var gridEl = document.getElementById('preview-card-grid');

  if (!gridEl) {

    gridEl = document.createElement('div');

    gridEl.id = 'preview-card-grid';

    gridEl.style.cssText =
      'display:grid;' +
      'grid-template-columns:repeat(auto-fill,minmax(280px,1fr));' +
      'gap:10px;' +
      'margin-top:12px';

    document.getElementById('preview-card').appendChild(gridEl);
  }

  // Empty State
  gridEl.innerHTML = cardsHtml ||

    '<div style="text-align:center;color:var(--text3);padding:13px;font-size:12px">' +

      'Toggle on fee heads to see preview.' +

    '</div>';
}

function openEditEntryModal(cid, clsName) {
  var activeFHs = feeHeads.filter(function(fh) {
    return fbs[fh._id] && fbs[fh._id].enabled && (fbs[fh._id].classIds || []).indexOf(String(cid)) > -1;
  });
  if (!activeFHs.length) { toast('No fee heads for this class', 'error'); return; }
  document.getElementById('eem-sub').textContent = 'Fees of ' + clsName + '. A fee head has one amount for all its classes, so a change here counts for each of them.';
  var clsEl = document.getElementById('eem-classes');
  var monEl = document.getElementById('eem-months');
  var months = getSessionMonths();
  var dynArea = document.getElementById('eem-dyn-area');
  if (!dynArea) {
    dynArea = document.createElement('div');
    dynArea.id = 'eem-dyn-area';
    document.getElementById('eem-amount').parentElement.after(dynArea);
  }
  dynArea.innerHTML = activeFHs.map(function(fh) {
    var s = fbs[fh._id];
    return '<div style="background:var(--surface2);border:1.5px solid var(--border);border-radius:10px;padding:14px;margin-bottom:10px">' +
      '<div style="display:flex;align-items:center;gap:7px;margin-bottom:10px"><span class="color-dot ' + fh.color + '"></span><span style="font-size:13px;font-weight:800">' + escH(fh.name) + '</span>' +
      '<span style="margin-left:auto;font-size:11px;font-weight:700;color:var(--text3)">' + (s.classIds.length > 1 ? 'for ' + s.classIds.length + ' classes' : 'only this class') + '</span></div>' +
      '<div class="fm-form-group" style="margin-bottom:10px"><label class="fm-label">Amount per month</label>' +
      '<input type="number" id="eem-amt-' + fh._id + '" class="fm-input" value="' + (s.amount || '') + '" min="1"' +
      ' oninput="onEemAmtInput(\'' + fh._id + '\',this.value)"></div>' +
      '<label class="fm-label">Due Months</label>' +
      '<div class="month-grid" style="margin-top:5px">' +
      months.map(function(m) {
        return '<div class="m-chip ' + (s.dueMonths.indexOf(m) > -1 ? 'selected' : '') + '" onclick="eemToggleMon(\'' + fh._id + '\',' + m + ',this)">' + SHORT_MONTHS[m] + '</div>';
      }).join('') + '</div></div>';
  }).join('');
  document.getElementById('eem-amount').style.display = 'none';
  clsEl.parentElement.style.display = 'none';
  monEl.parentElement.style.display = 'none';
  openModal('edit-entry-modal');
}

function onEemAmtInput(fhId, val) {
  fbs[fhId].amount = parseInt(val) || '';
  buildPreview();
}

function eemToggleMon(fhId, m, el) {
  var s = fbs[fhId]; if (!s) return;
  var idx = s.dueMonths.indexOf(m);
  if (idx > -1) { s.dueMonths.splice(idx, 1); el.classList.remove('selected'); }
  else { s.dueMonths.push(m); el.classList.add('selected'); }
  updateFBSummary(fhId); buildPreview();
}

function saveEditEntry() { renderFeeBuilder(); buildPreview(); closeModal('edit-entry-modal'); toast('Updated'); }

function removeClassFromEntries(cid, clsName) {
  if (!confirm('Remove "' + clsName + '" from all fee entries?')) return;
  feeHeads.forEach(function(fh) {
    if (fbs[fh._id]) fbs[fh._id].classIds = fbs[fh._id].classIds.filter(function(id) { return id !== String(cid); });
  });
  renderFeeBuilder(); buildPreview(); toast(clsName + ' removed');
}

function openClassBreakdown(cid, clsName, session) {
  document.getElementById('cbm-title').textContent = clsName + ' Fee Breakdown';
  document.getElementById('cbm-sub').textContent   = 'Session: ' + session;
  var thead = document.querySelector('#cls-bk-table thead');
  var tbody = document.querySelector('#cls-bk-table tbody');
  var activeFHs = feeHeads.filter(function(fh) {
    return fbs[fh._id] && fbs[fh._id].enabled && (fbs[fh._id].classIds || []).indexOf(String(cid)) > -1;
  });
  thead.innerHTML = '<tr><th>Student</th>' + activeFHs.map(function(fh) { return '<th>' + escH(fh.name) + '</th>'; }).join('') + '<th>Transport</th><th>Total/Year</th></tr>';
  tbody.innerHTML = '<tr><td colspan="99" style="text-align:center;color:var(--text3);padding:14px">Loading...</td></tr>';
  openModal('cls-breakdown-modal');

  var stuPromise = allStudents.length
    ? Promise.resolve({data: allStudents.filter(function(s) {
        var v = s.classId && s.classId._id ? String(s.classId._id) : String(s.classId || '');
        return v === String(cid);
      })})
    : apiGet(API_ENDPOINTS.STUDENTS + '?classId=' + cid + '&limit=500', true);

  Promise.all([stuPromise, apiGet(API_TRANSPORT_ROSTER + '?session=' + encodeURIComponent(session), true)])
    .then(function(got) {
      var students = got[0].data || [];
      var aMap = {};
      (got[1].data || []).forEach(function(rt) {
        var info = { routeName: rt.name, amount: routePriceFor(rt, session),
                     months: ((transportFbs[rt._id] || {}).dueMonths || getSessionMonths()).length };
        var put = function(s) { aMap[String(s._id)] = info; };
        (rt.unassigned || []).forEach(put);
        (rt.buses || []).forEach(function(b) { b.students.forEach(put); });
      });
      if (!students.length) {
        tbody.innerHTML = '<tr><td colspan="99" style="text-align:center;color:var(--text3);padding:14px">No students.</td></tr>';
        return;
      }
      tbody.innerHTML = students.map(function(stu) {
        var total = 0;
        var cells = activeFHs.map(function(fh) {
          var s  = fbs[fh._id];
          var ya = s.amount * s.dueMonths.length;
          total += ya;
          return '<td class="mono">Rs.' + Number(s.amount).toLocaleString() + '/mo<br><span style="font-size:10px;color:var(--text3)">' + s.dueMonths.length + 'mo = Rs.' + ya.toLocaleString() + '</span></td>';
        }).join('');
        var assign = aMap[String(stu._id)];
        var tCell  = '<td style="color:var(--text3);font-size:11px;font-weight:600">-</td>';
        if (assign) {
          var tA = assign.amount || 0, tY = tA * assign.months;
          total += tY;
          tCell = '<td class="transport-cell">Rs.' + tA.toLocaleString() + '/mo<br><span style="font-size:10px;color:var(--text3)">' + escH(assign.routeName || '') + ', ' + assign.months + 'mo = Rs.' + tY.toLocaleString() + '</span></td>';
        }
        return '<tr><td style="font-weight:700">' + escH(stu.name) + (stu.rollNo ? '<br><span style="font-size:10px;color:var(--text3)">Roll ' + stu.rollNo + '</span>' : '') + '</td>' + cells + tCell + '<td class="total-cell">Rs.' + total.toLocaleString() + '</td></tr>';
      }).join('');
    }).catch(function(e) {
      tbody.innerHTML = '<tr><td colspan="99" style="text-align:center;color:var(--red);padding:14px">' + escH(e.message) + '</td></tr>';
    });
}

function saveFeeStructure() {
  var session = document.getElementById('fs-session').value;
  var sm      = chosenStartMonth();
  if (!session) { toast('Session not loaded yet', 'error'); return; }
  if (fsLoadedFor !== session) { toast('The saved fees are not loaded yet, so nothing is saved over them. Wait a moment or press "Try again".', 'error'); return; }
  var entries = [];
  for (var i = 0; i < feeHeads.length; i++) {
    var fh = feeHeads[i];
    var s  = fbs[fh._id];
    if (!s || !s.enabled) continue;
    if (!s.amount || s.amount < 1) { toast('Enter amount for "' + fh.name + '"', 'error'); return; }
    if (!s.classIds.length)        { toast('Select classes for "' + fh.name + '"', 'error'); return; }
    if (!s.dueMonths.length)       { toast('Select due months for "' + fh.name + '"', 'error'); return; }
    entries.push({feeHeadId: fh._id, amount: s.amount, classIds: s.classIds, dueMonths: s.dueMonths});
  }
  var noMonths = null;
  var transportEntries = transportRoutes.map(function(rt) {
    var tfb = transportFbs[rt._id] || {};
    // this session's own price (the current session: the route's price from Tab 2)
    var amount = sessionPosition(session) === 'current' ? rt.amount : (Number(tfb.amount) > 0 ? Number(tfb.amount) : rt.amount);
    if (Number(amount) >= 1 && tfb.dueMonths && !tfb.dueMonths.length && !noMonths) noMonths = rt.name;
    return { routeId: rt._id, amount: amount, dueMonths: tfb.dueMonths || getSessionMonths() };
  }).filter(function(te) { return Number(te.amount) >= 1; });   // a free route has no fee row
  if (noMonths) { toast('Choose at least one month for the route "' + noMonths + '"', 'error'); return; }
  if (!entries.length && !transportEntries.length) { toast('Enable at least one fee head', 'error'); return; }
  var btn = document.getElementById('save-structure-btn');
  setLoading(btn, true);
  withCode(function(code) {
    return apiPost(API_FEE_STRUCTURE, withCodeBody({session: session, startMonth: sm, entries: entries, transportEntries: transportEntries}, code), true);
  })
    .then(function() {
      toast('Fee structure saved');
      feeStatusDirty = true;
      if (session === currentSession) loadRouteMonths();
      if (sessionPosition(session) === 'next' && SESSION_INFO && !SESSION_INFO.nextPrepared) refreshSessionInfo();
      renderFeeSetupSessionNote(session, true);
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save Fee Structure'; });
}

function loadFeeStatus() {
  var session = document.getElementById('st-session').value;
  var classId = document.getElementById('st-class').value;
  if (!session) { toast('Session not loaded yet', 'error'); return; }
  var el = document.getElementById('stu-list-container');
  el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">...</div>Loading...</div></div>';
  expandedStudentId = null;
  clearBulkSelection();
  clearRegBulkSelection();
  PAY_REG = {};
  payIdx = 0;
  var url = API_FEE_STATUS + '?session=' + encodeURIComponent(session);
  if (classId) url += '&classId=' + encodeURIComponent(classId);
  apiGet(url, true)
    .then(function(res) {
      feeStatusData = res.data || [];
      if (!feeStatusData.length) {
        el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">' + (res.structure ? 'ok' : '!') + '</div>' +
          (res.structure ? 'No students found.' : 'No fee structure for ' + session + '. Go to Fee Setup (Tab 3) first.') + '</div></div>';
        return;
      }
      filterStudents();
    })
    .catch(function(e) {
      el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">!</div>' + escH(e.message) + '</div></div>';
    });
}

function filterStudents() {
  var q = (document.getElementById('st-search') ? document.getElementById('st-search').value : '').toLowerCase();
  filteredStatus = q
    ? feeStatusData.filter(function(s) { return (s.name && s.name.toLowerCase().includes(q)) || String(s.rollNo || '').includes(q); })
    : feeStatusData.slice();
  renderStudentList();
}

function renderStudentList() {
  var el = document.getElementById('stu-list-container');
  if (!filteredStatus.length) { el.innerHTML = '<div class="fm-card"><div class="fm-empty">No match.</div></div>'; return; }
  el.innerHTML = filteredStatus.map(function(s) {
    var className = (s.class && s.class.className) ? s.class.className : '-';
    return '<div class="stu-row ' + (expandedStudentId === s.studentId ? 'expanded' : '') + '" id="sr-' + s.studentId + '">' +
      '<div class="stu-summary" onclick="toggleStudent(\'' + s.studentId + '\')">' +
      '<div class="stu-av">' + s.name.charAt(0).toUpperCase() + '</div>' +
      '<div class="stu-info"><div class="stu-name">' + escH(s.name) +
      (s.concessions && s.concessions.length ? ' <span title="Concession active" style="font-size:11px">&#127942;</span>' : '') + '</div>' +
      '<div class="stu-sub">' + escH(className) + (s.rollNo ? ' Roll ' + s.rollNo : '') + (s.fatherName ? ' S/O ' + escH(s.fatherName) : '') + '</div></div>' +
      '<div class="stu-badges">' +
      '<span class="s-badge sb-paid">Rs.' + s.totalPaid.toLocaleString() + '</span>' +
      (function() {
        var od = calcDueTillNow(s);
        return od.total > 0
          ? '<span class="s-badge sb-due">Rs.' + od.total.toLocaleString() + ' overdue</span>'
          : '<span class="s-badge sb-zero">Rs.0 overdue</span>';
      })() +
      (function() {
        var sd = calcSessionDue(s);
        return sd.total > 0
          ? '<span class="s-badge sb-due" style="opacity:.7">Rs.' + sd.total.toLocaleString() + ' session</span>'
          : '<span class="s-badge sb-zero">All clear</span>';
      })() +
      '</div><div class="stu-chevron">&#9660;</div></div>' +
'<div class="stu-detail" id="sd-' + s.studentId + '"></div></div>';
  }).join('');
  if (expandedStudentId) {
    ['reg', 'trn'].forEach(function(t) {
      var amtInput = document.getElementById(t + '-amount-' + expandedStudentId);
      if (amtInput) { amtInput.dataset.touched = ''; calcLiveCheckout(expandedStudentId, t); }
    });
  }
}

function toggleStudent(sid) {
  if (expandedStudentId === sid) {
    var prev = document.getElementById('sr-' + sid);
    if (prev) prev.classList.remove('expanded');
    expandedStudentId = null;
  } else {
    if (expandedStudentId) {
      var old = document.getElementById('sr-' + expandedStudentId);
      if (old) old.classList.remove('expanded');
    }
    expandedStudentId = sid;
    var row = document.getElementById('sr-' + sid);

    if (row) { row.classList.add('expanded'); row.scrollIntoView({behavior: 'smooth', block: 'nearest'}); }

    var detailEl = document.getElementById('sd-' + sid);
    if (detailEl && !detailEl.innerHTML.trim()) {
      var stuData = feeStatusData.find(function(s) { return s.studentId === sid; });
      if (stuData) detailEl.innerHTML = buildStudentDetail(stuData);
    }

    // auto-seed both checkout panels with previous dues
    ['reg', 'trn'].forEach(function(t) {
      var amtInput = document.getElementById(t + '-amount-' + sid);
      if (amtInput) { amtInput.dataset.touched = ''; calcLiveCheckout(sid, t); }
    });
  }
}

function sessionOrderOf(m) {
  return ((m - (startMonth || 3) + 12) % 12);
}

// ─────────────────────────────────────────────────────────────────
//  FIX: Added isPaid check so fully-paid months return 0 remaining
//  This prevents Pay button showing on already-paid months
// ─────────────────────────────────────────────────────────────────
function calcRemaining(m) {
  if (m.isRecovered) return 0;
  if (m.isPaid && !m.isPartial) return 0;
  var base = m.baseAmount != null ? m.baseAmount : m.amount;
  var effDue = m.effectiveDue != null ? m.effectiveDue : base;
  var lateFee = m.lateFee || 0;
  
  if (m.isPartial) {
    return Math.max(0, effDue + lateFee - (m.paidAmount || 0));
  }
  return Math.max(0, effDue);
}

// Dues up to the CURRENT month — now from the SAME source as the Pay Remaining buttons
function calcDueTillNow(stu) {
  var currentOrder = sessionOrderOf(new Date().getMonth());
  var regItems = gatherTrueRemaining(stu.studentId, 'reg');
  var trnItems = gatherTrueRemaining(stu.studentId, 'trn');
  var reg = regItems.reduce(function(s, i) {
    return sessionOrderOf(i.monthIndex) <= currentOrder ? s + i.due : s;
  }, 0);
  var trn = trnItems.reduce(function(s, i) {
    return sessionOrderOf(i.monthIndex) <= currentOrder ? s + i.due : s;
  }, 0);
  return { reg: reg, trn: trn, total: reg + trn };
}

// Full-session dues — identical source as the Pay Remaining buttons
function calcSessionDue(stu) {
  var reg = gatherTrueRemaining(stu.studentId, 'reg').reduce(function(s, i) { return s + i.due; }, 0);
  var trn = gatherTrueRemaining(stu.studentId, 'trn').reduce(function(s, i) { return s + i.due; }, 0);
  return { reg: reg, trn: trn, total: reg + trn };
}

function buildStudentDetail(stu) {
  var session = currentSession || document.getElementById('st-session').value;
  var sid     = stu.studentId;
  var sessDue = calcSessionDue(stu);   // single source of truth — matches the Pay Remaining buttons

  var monthMap = {};
  (stu.entries || []).forEach(function(entry) {
    entry.months.forEach(function(m) {
      if (!monthMap[m.monthIndex]) monthMap[m.monthIndex] = [];
      monthMap[m.monthIndex].push({entry: entry, month: m});
    });
  });
  
 var sortedMonths = Object.keys(monthMap).map(Number).filter(function(mi) {
    return monthMap[mi].some(function(i) {
      return !i.month.isCarryOnly || calcRemaining(i.month) > 0 || (i.month.paidAmount || 0) > 0;
    });
  }).sort(function(a, b) {
    return sessionOrderOf(a) - sessionOrderOf(b);
  });

  var html = '<div class="stu-detail-header">' +
    '<div class="stu-detail-av">' + stu.name.charAt(0).toUpperCase() + '</div>' +
    '<div style="flex:1;min-width:0"><div class="stu-full-name">' + escH(stu.name) + '</div>' +
    '<div class="stu-detail-sub">' +
    '<span>' + escH((stu.class && stu.class.className) || '-') + '</span>' +
    (stu.rollNo     ? '<span>Roll ' + stu.rollNo + '</span>'           : '') +
    (stu.fatherName ? '<span>S/O ' + escH(stu.fatherName) + '</span>' : '') +
    (stu.phone      ? '<span>' + stu.phone + '</span>'                 : '') +
    '</div></div>' +
    '<div class="stu-sum-badges">' +
    '<div class="sum-box sum-paid"><div class="sl">Paid</div><div class="sv">Rs.' + stu.totalPaid.toLocaleString('en-IN') + '</div></div>' +
    (function() {
      var od = calcDueTillNow(stu);
      var mn = SHORT_MONTHS[new Date().getMonth()];
      return '<div class="sum-box sum-due"><div class="sl">Reg Due till ' + mn + '</div><div class="sv">Rs.' + od.reg.toLocaleString('en-IN') + '</div></div>' +
             '<div class="sum-box sum-due" style="border-color:#fed7aa;background:#fff7ed"><div class="sl" style="color:#fdba74">&#128652; Trn Due till ' + mn + '</div><div class="sv" style="color:#ea580c">Rs.' + od.trn.toLocaleString('en-IN') + '</div></div>';
    })() +
    '<div class="sum-box sum-due" style="opacity:.8"><div class="sl">Session Due</div><div class="sv">Rs.' + sessDue.total.toLocaleString('en-IN') + '</div></div>' +
    '<div class="sum-box sum-total"><div class="sl">Total</div><div class="sv">Rs.' + (stu.totalPaid + sessDue.total).toLocaleString('en-IN') + '</div></div>' +
    '</div></div>';

  html += '<div class="transport-row">' +
    '<div class="tl">Transport: ' + (stu.transport
      ? '<b>' + escH(stu.transport.routeName) + '</b>'
      : '<span style="color:var(--text3)">Not Assigned</span>') + '</div>' +
    '<select onchange="quickAssignTransport(\'' + sid + '\',this.value,\'' + session + '\')">' +
    '<option value="">No Transport</option>' +
    transportRoutes.map(function(rt) {
      return '<option value="' + rt._id + '"' +
        (stu.transport && stu.transport.routeId === rt._id ? ' selected' : '') + '>' +
        escH(rt.name) + ' Rs.' + rt.amount + '/mo</option>';
    }).join('') + '</select></div>';

  // ── CONCESSION ROW ──
  var isAdminUser = (localStorage.getItem('userType') || '') === 'institution';
  var cons = stu.concessions || [];
  html += '<div class="transport-row" style="border-color:#fde68a;background:#fffbeb">' +
    '<div class="tl" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">&#127942; Concession: ' +
    (cons.length
      ? cons.map(function(c) {
          return '<span style="display:inline-flex;align-items:center;gap:5px;background:#fef3c7;border:1.5px solid #fcd34d;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:800;color:#92400e">' +
            escH(c.label) +
            ' <span style="font-size:9px;color:#b45309">(' + (c.appliesTo === 'both' ? 'reg+trn' : c.appliesTo) + ')</span>' +
            (isAdminUser
              ? ' <span onclick="removeConcession(\'' + c._id + '\')" style="cursor:pointer;color:#b91c1c;font-weight:900">\u2715</span>'
              : '') +
          '</span>';
        }).join('')
      : '<span style="color:var(--text3)">None</span>') +
    '</div>' +
    (isAdminUser
      ? '<button class="btn-primary" style="font-size:11px;padding:6px 14px" onclick="openConcessionModal(\'' + sid + '\')">+ Add</button>'
      : '') +
    '</div>';

  if (sortedMonths.length) {
    html += '<div style="font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin-bottom:8px;display:flex;align-items:center;gap:8px">' +
      'Monthly Fee Schedule' +
      '<span style="flex:1;height:1px;background:var(--border)"></span></div>';

    var totalRegDue = sortedMonths.reduce(function(acc, mi) {
      var hasPartial = monthMap[mi].some(function(i) { return i.month.isPartial && !i.month.isRecovered; });
      if (hasPartial) return acc;
      return acc + monthMap[mi].reduce(function(s2, i) { return s2 + calcRemaining(i.month); }, 0);
    }, 0);
    
    // (Select-All moved into the checkout panel as "Select all upcoming")

    // --- INJECT LIVE REGULAR CHECKOUT ---
    html += buildCheckoutPanel(sid, 'reg');

    html += '<div class="month-rows-list" id="mrl-' + sid + '">';
    sortedMonths.forEach(function(mi, idx) {
      var nextMi = sortedMonths[idx + 1];
      html += buildMonthRow(
        sid, mi, monthMap[mi], nextMi != null ? MONTHS[nextMi] : null, idx, sortedMonths, monthMap
      );
    });
    html += '</div>';
    var regRem = gatherTrueRemaining(sid, 'reg');
    var regRemTotal = regRem.reduce(function(s, i) { return s + i.due; }, 0);
    if (regRemTotal > 0) {
      html += '<div style="display:flex;justify-content:flex-end;margin-top:4px">' +
        '<button class="btn-primary" style="font-size:12px;padding:9px 18px" onclick="payRemainingBalance(\'' + sid + '\',\'reg\')">' +
        '&#128176; Pay Remaining Balance \u2014 Rs.' + regRemTotal.toLocaleString('en-IN') + '</button></div>';
    }
  } else {
    html += '<div style="text-align:center;padding:16px;color:var(--text3);font-size:13px">No regular fee entries for this student.</div>';
  }

  // ── TRANSPORT SECTION ──
  if (stu.transport && stu.transport.months && stu.transport.months.length) {
    var ucT = stu.transport.months.filter(function(m) {
      return calcRemaining(m) > 0 && !m.isPartial && !m.isRecovered;
    }).length;
    var busInfo = '';
    if (stu.transport.buses) {
      var busNums = stu.transport.buses
        .filter(function(b) { return b.busNumber; })
        .map(function(b) { return escH(b.busNumber); });
      if (busNums.length) busInfo = ' <span style="font-size:10px;font-weight:600;color:var(--text3)">(' + busNums.join(', ') + ')</span>';
    }

    html += '<div class="transport-section-label">' +
      '<span class="tsl-icon">&#128652;</span>' +
      '<div>' +
        '<div class="tsl-title">Transport Fee</div>' +
        '<div style="font-size:10px;color:#ea580c;font-weight:600;margin-top:1px">' + escH(stu.transport.routeName) + busInfo + '</div>' +
      '</div>' +
      (ucT > 0
        ? '<span class="tsl-badge" style="background:#fff7ed;border-color:#fed7aa;color:#c2410c">' + ucT + ' due</span>'
        : '<span class="tsl-badge" style="background:#f0fdf4;border-color:#bbf7d0;color:#16a34a">All Clear &#10003;</span>') +
    '</div>';

    // --- INJECT LIVE TRANSPORT CHECKOUT ---
    html += buildCheckoutPanel(sid, 'trn');

    html += '<div class="month-rows-list" id="tmrl-' + sid + '">' +
    stu.transport.months.map(function(m, idx) {
      var nextM = stu.transport.months[idx + 1];
      return buildTransportMonthRow(
        sid, m, stu.transport.routeName, session, stu.transport.routeId, nextM ? MONTHS[nextM.monthIndex] : null, idx, stu.transport.months
      );
    }).join('') +
    '</div>';
    var trnRem = gatherTrueRemaining(sid, 'trn');
    var trnRemTotal = trnRem.reduce(function(s, i) { return s + i.due; }, 0);
    if (trnRemTotal > 0) {
      html += '<div style="display:flex;justify-content:flex-end;margin-top:8px">' +
        '<button class="btn-primary" style="font-size:12px;padding:9px 18px;background:linear-gradient(135deg,#ea580c,#f97316)" onclick="payRemainingBalance(\'' + sid + '\',\'trn\')">' +
        '&#128176; Pay Remaining Transport \u2014 Rs.' + trnRemTotal.toLocaleString('en-IN') + '</button></div>';
    }
  }

  var sessionBalance = sessDue.total;
  if (sessionBalance > 0) {
    var sd = sessDue;
    html += '<div style="margin-top:14px;padding:12px 14px;background:linear-gradient(135deg,#fef2f2,#fff1f2);border:1.5px solid #fecaca;border-radius:10px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
        '<div style="display:flex;align-items:center;gap:8px">' +
          '<span style="font-size:18px">&#9888;</span>' +
          '<div><div style="font-size:12px;font-weight:900;color:#b91c1c;text-transform:uppercase;letter-spacing:.06em">Session Outstanding</div>' +
          '<div style="font-size:11px;color:#dc2626;font-weight:600;margin-top:2px">Total remaining dues for ' + (currentSession || 'this session') + '</div></div>' +
        '</div>' +
        '<div style="font-family:\'JetBrains Mono\',monospace;font-size:18px;font-weight:900;color:#dc2626">Rs.' + sessionBalance.toLocaleString('en-IN') + '</div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' +
        '<div style="flex:1;min-width:120px;background:#fff;border:1.5px solid #fecaca;border-radius:8px;padding:7px 11px;display:flex;justify-content:space-between;align-items:center">' +
          '<span style="font-size:11px;font-weight:800;color:#6366f1">&#127991; Regular</span>' +
          '<span style="font-family:\'JetBrains Mono\',monospace;font-size:13px;font-weight:900;color:#6366f1">Rs.' + sd.reg.toLocaleString('en-IN') + '</span>' +
        '</div>' +
        '<div style="flex:1;min-width:120px;background:#fff;border:1.5px solid #fed7aa;border-radius:8px;padding:7px 11px;display:flex;justify-content:space-between;align-items:center">' +
          '<span style="font-size:11px;font-weight:800;color:#ea580c">&#128652; Transport</span>' +
          '<span style="font-family:\'JetBrains Mono\',monospace;font-size:13px;font-weight:900;color:#ea580c">Rs.' + sd.trn.toLocaleString('en-IN') + '</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  } else if (stu.totalPaid > 0) {
    html += '<div style="margin-top:14px;padding:12px 14px;background:linear-gradient(135deg,#f0fdf4,#ecfdf5);border:1.5px solid #bbf7d0;border-radius:10px;display:flex;align-items:center;gap:8px">' +
      '<span style="font-size:18px">&#10003;</span>' +
      '<div style="font-size:12px;font-weight:900;color:#059669">All Clear \u2014 No outstanding dues for ' + (currentSession || 'this session') + '</div>' +
    '</div>';
  }

  return html;
}

function buildMonthRow(sid, monthIndex, items, nextMonthName, idx, sortedMonths, monthMap) {
  var displayItems = items.filter(function(i) {
    return !i.month.isCarryOnly || calcRemaining(i.month) > 0 || (i.month.paidAmount || 0) > 0;
  });
  if (!displayItems.length) return '';

  var allPaid    = displayItems.every(function(i) { return i.month.isPaid && !i.month.isPartial; });
  var anyPartial = displayItems.some(function(i)  { return i.month.isPartial && !i.month.isRecovered; });
  var isFullyRecovered = !allPaid && displayItems.every(function(i) {
    return (i.month.isPaid && !i.month.isPartial) || i.month.isRecovered;
  });

  var totalDue = displayItems.reduce(function(s, i) { return s + calcRemaining(i.month); }, 0);
  var totalPaidAmt = displayItems.reduce(function(s, i) { return s + (i.month.paidAmount || 0); }, 0);
  var baseTotal    = displayItems.reduce(function(s, i) {
    // A carry-only row is money rolled over from an earlier month, not a fee
    // charged this month. Counting it here inflated the month's base.
    if (i.month.isCarryOnly) return s;
    return s + (i.month.baseAmount != null ? i.month.baseAmount : (i.month.amount || 0));
  }, 0);
  var hasPayment = displayItems.some(function(i) { return !!i.month.paymentId; });
  var canPay     = totalDue > 0 && !anyPartial;
  var isFutureRow = sessionOrderOf(monthIndex) > sessionOrderOf(new Date().getMonth());

  var stateClass = allPaid ? 'mr-paid'
    : isFullyRecovered ? 'mr-covered'
    : anyPartial ? 'mr-partial'
    : totalDue <= 0 ? 'mr-covered'
    : 'mr-unpaid';

  var fhChips = displayItems.map(function(i) {
    var base    = i.month.baseAmount != null ? i.month.baseAmount : i.month.amount;
    var dispAmt = allPaid          ? (i.month.paidAmount || base)
                : isFullyRecovered ? (i.month.paidAmount || 0)
                : i.month.isCarryOnly ? calcRemaining(i.month)
                : base;

    // Carried-forward money belongs to the MONTH, not to a fee head. Showing it
    // as "Exam Fee (prev. carry) Rs.490" reads like an exam fee is due, which it
    // isn't. Render it as its own clearly-labelled chip instead.
    if (i.month.isCarryOnly) {
      return '<span class="mr-fh-chip" style="background:#fef2f2;border-color:#fecaca">' +
        '<span style="color:#b91c1c;font-weight:900">Previous Dues</span>' +
        ' <b>Rs.' + Number(dispAmt).toLocaleString('en-IN') + '</b>' +
        '</span>';
    }

    var partialTag = (i.month.isPartial && !i.month.isRecovered)
      ? ' <span style="color:#ea580c;font-size:9px;font-weight:900">(partial)</span>'
      : '';
    return '<span class="mr-fh-chip">' +
      '<span class="color-dot ' + i.entry.color + '" style="width:8px;height:8px"></span>' +
      escH(i.entry.feeHeadName) + partialTag +
      ' <b>Rs.' + Number(dispAmt).toLocaleString('en-IN') + '</b>' +
      '</span>';
  }).join('');

  var carryTo = nextMonthName || 'next month';
  var badge = '';

  if (allPaid) {
    badge = '<span class="mr-status mr-status-paid">\u2713 Paid \u2014 Rs.' + totalPaidAmt.toLocaleString('en-IN') + '</span>';
  } else if (isFullyRecovered) {
    badge = '<span class="mr-status mr-status-covered">\u2192 Carried forward to ' + carryTo + '</span>';
  } else if (anyPartial) {
    var isLastMonth = sessionOrderOf(monthIndex) === 11;
    badge = '<span class="mr-status mr-status-partial">~ Rs.' + totalPaidAmt.toLocaleString('en-IN') +
      ' paid \u00b7 Rs.' + totalDue.toLocaleString('en-IN') +
      (isLastMonth ? ' still due' : ' carried to ' + carryTo) + '</span>';
  } else {
    badge = '<span class="mr-status mr-status-due">Rs.' + totalDue.toLocaleString('en-IN') + ' due</span>';
  }

  var carryParts = [];
  displayItems.forEach(function(i) {
    var m       = i.month;
    var credit  = m.previousCredit || 0;
    var carry   = m.previousDue != null ? m.previousDue : (m.carryDue || 0);
    
    if (!m.isPaid && !m.isRecovered && carry > 0) {
      carryParts.push('+Rs.' + carry.toLocaleString('en-IN') + ' carry');
    }
    if (credit > 0) {
      carryParts.push('\u2212Rs.' + credit.toLocaleString('en-IN') + ' credit');
    }
    if ((m.waiverAmount || 0) > 0) {
      carryParts.push('\u2212Rs.' + m.waiverAmount.toLocaleString('en-IN') + ' waiver');
    }
    if ((m.lateFee || 0) > 0) {
      carryParts.push('+Rs.' + m.lateFee.toLocaleString('en-IN') + ' late fee');
    }
  });

  if (carryParts.length && !isFullyRecovered) {
    badge += ' <span class="mr-carry">' + carryParts.join(' \u00b7 ') + '</span>';
  }
  if (canPay && !isFutureRow) {
    badge += ' <span class="mr-carry" style="background:#eef2ff;color:#4338ca;border-color:#c7d2fe">\u2191 pay in checkout above</span>';
  }

  if (allPaid || anyPartial) {
    var paidAtItem = displayItems.find(function(i) { return i.month.paidAt; });
    if (paidAtItem) {
      var d = new Date(paidAtItem.month.paidAt);
      badge += ' <span class="mr-date">' +
        d.toLocaleDateString('en-IN', {day:'2-digit', month:'short', year:'numeric'}) +
        ' ' + d.toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit', hour12:true}) +
      '</span>';
    }
    var bulkItem = displayItems.find(function(i) { return i.month.bulkGroupId; });
    if (bulkItem) {
      var bgid = bulkItem.month.bulkGroupId;
      var stuRef = feeStatusData.find(function(s) { return s.studentId === sid; });
      if (stuRef) {
        var bMIs = [];
        (stuRef.entries || []).forEach(function(entry) {
          entry.months.forEach(function(m) {
            if (m.bulkGroupId === bgid && bMIs.indexOf(m.monthIndex) === -1) bMIs.push(m.monthIndex);
          });
        });
        if (bMIs.length > 1) {
          var bNames = bMIs.sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
            .map(function(mi){ return SHORT_MONTHS[mi]; }).join(', ');
          badge += '<br><span class="mr-bulk-tag">&#128230; Bulk payment: ' + bNames + '</span>';
        }
      }
    }
  }

  var cbHtml = (canPay && isFutureRow)
    ? '<input type="checkbox" class="mp-checkbox" id="reg-cb-' + sid + '-' + monthIndex + '"' +
      ' style="margin-bottom:3px"' +
      ' onclick="event.stopPropagation()" onchange="toggleRegBulkMonth(\'' + sid + '\',' + monthIndex + ',this.checked)">'
    : '';

  // Calculate the absolute shortfall for this specific month, ignoring 'isRecovered'
  var actualShortfall = displayItems.reduce(function(s, i) {
    var base = i.month.baseAmount != null ? i.month.baseAmount : (i.month.amount || 0);
    var effDue = i.month.effectiveDue != null ? i.month.effectiveDue : base;
    var lf = i.month.lateFee || 0;
    return s + Math.max(0, effDue + lf - (i.month.paidAmount || 0));
  }, 0);

  var hasPartialPaymentAndShortfall = displayItems.some(function(i) { return (i.month.paidAmount || 0) > 0; }) && actualShortfall > 0;
  var isUnpaidAndCarriedForward = totalPaidAmt === 0 && isFullyRecovered;
  // This month's shortfall was already COLLECTED through a later month's carry.
  // Showing "Pay Due" here would collect the same money a second time.
  var carryAlreadyCollected = displayItems.some(function(i) { return i.month.isCarryCollected === true; });

  var actions = '';
  if (canPay && isFutureRow) {
    actions += '<button class="mr-btn mr-btn-pay" onclick="event.stopPropagation(); quickSelectMonth(\'' + sid + '\', ' + monthIndex + ', \'reg\')">Pay</button>';
  }

  // NEW: Force the Pay Due button to appear if there is a shortfall
  if (actualShortfall > 0 && !carryAlreadyCollected && (hasPartialPaymentAndShortfall || isUnpaidAndCarriedForward)) {
    actions += '<button class="mr-btn mr-btn-pay" style="background:linear-gradient(135deg,#dc2626,#ef4444);color:#fff;border-color:#b91c1c" onclick="event.stopPropagation(); payArrearsModal(\'' + sid + '\', \'reg\', ' + monthIndex + ')">Pay Due</button>';
  }

  if (hasPayment) {
    actions += '<button class="mr-btn mr-btn-edit" onclick="event.stopPropagation();openMonthEditModal(\'' + sid + '\',' + monthIndex + ')">Edit</button>';
    actions += '<button class="mr-btn mr-btn-del"  onclick="event.stopPropagation();openMonthDeleteModal(\'' + sid + '\',' + monthIndex + ')">Del</button>';
    
    // Count COLLECTION EVENTS for the month (a bulk payment across heads = 1 event;
    // installments over time = separate events). One receipt per event.
    var stuRef2 = feeStatusData.find(function(s) { return s.studentId === sid; });
    var eventCount = stuRef2 ? buildMonthEvents(stuRef2, monthIndex, 'reg').events.length : 0;
    if (eventCount > 1) {
        actions += '<button class="mr-btn" style="background:#fefce8;color:#a16207;border-color:#fef08a" onclick="event.stopPropagation(); openReceiptHistoryModal(\'' + sid + '\',' + monthIndex + ', \'reg\')">&#128424; PDFs (' + eventCount + ')</button>';
    } else if (eventCount === 1) {
        actions += '<button class="mr-btn" style="background:#eff6ff;color:#3b82f6;border-color:#bfdbfe" onclick="event.stopPropagation();printMonthEventReceipt(\'' + sid + '\',' + monthIndex + ',\'reg\',0)">&#128424; PDF</button>';
    } else {
        actions += '<button class="mr-btn" style="background:#eff6ff;color:#3b82f6;border-color:#bfdbfe" onclick="event.stopPropagation();printMonthRowReceipt(\'' + sid + '\',' + monthIndex + ')">&#128424; PDF</button>';
    }
  }

  return '<div class="month-row ' + stateClass + '" id="mrow-' + sid + '-' + monthIndex + '">' +
    '<div class="mr-month-col">' +
      cbHtml +
      '<div class="mr-month-name">' + SHORT_MONTHS[monthIndex] + '</div>' +
      '<div class="mr-base-total">Rs.' + Number(baseTotal).toLocaleString('en-IN') + '</div>' +
    '</div>' +
    '<div class="mr-detail-col">' +
      '<div class="mr-fh-list">' + fhChips + '</div>' +
      '<div class="mr-badges">' + badge + '</div>' +
    '</div>' +
    '<div class="mr-actions-col">' + actions + '</div>' +
    '</div>';
}

// ─────────────────────────────────────────────────────────────────
//  TRANSPORT MONTH ROW  (new row-based design, matches reg fees UI)
// ─────────────────────────────────────────────────────────────────
function buildTransportMonthRow(sid, m, routeName, session, routeId, nextMonthName, idx, months) {
  var remaining  = calcRemaining(m);
  var base       = m.baseAmount != null ? m.baseAmount : m.amount;
  var canPay     = remaining > 0 && !m.isPartial;
  var hasPayment = !!m.paymentId;
  var isFutureRow = sessionOrderOf(m.monthIndex) > sessionOrderOf(new Date().getMonth());

  var k = null;
  if (canPay) {
    var stuRef = feeStatusData.find(function(s) { return s.studentId === sid; });
    k = regPay({
      studentId:    sid,
      feeHeadId:    null,
      routeId:      routeId,
      monthIndex:   m.monthIndex,
      amount:       remaining,
      baseAmount:   base,
      type:         'transport',
      session:      session,
      name:         (stuRef && stuRef.name) || '',
      fhName:       'Transport \u2014 ' + routeName,
      carryDue:     m.carryDue    || 0,
      carryCredit:  m.carryCredit || 0,
      waiverAmount: m.waiverAmount || 0,
      lateFee:      m.lateFee     || 0,
      paidAmount:   m.paidAmount  || 0,
      isPartial:    m.isPartial   || false,
      isRecovered:  m.isRecovered || false
    });
  }

  var stateClass = (m.isPaid && !m.isPartial) ? 'mr-paid'
    : m.isRecovered  ? 'mr-covered'
    : m.isPartial    ? 'mr-partial'
    : remaining <= 0 ? 'mr-covered'
    : 'mr-unpaid';

  var carryTo = nextMonthName || 'next month';
  var badge   = '';

  if (m.isPaid && !m.isPartial) {
    badge = '<span class="mr-status mr-status-paid">&#10003; Paid \u2014 Rs.' + (m.paidAmount || 0).toLocaleString('en-IN') + '</span>';
    if (m.paidAt) badge += ' <span class="mr-date">' + new Date(m.paidAt).toLocaleDateString('en-IN') + '</span>';
  } else if (m.isRecovered) {
    badge = '<span class="mr-status mr-status-covered">\u2192 Carried forward to ' + escH(carryTo) + '</span>';
  } else if (remaining <= 0 && m.previousCredit > 0) {
    badge = '<span class="mr-status mr-status-covered">&#10003; Covered by advance</span>';
  } else if (m.isPartial) {
    var isLastMonthT = sessionOrderOf(m.monthIndex) === 11;
    badge = '<span class="mr-status mr-status-partial">~ Rs.' + (m.paidAmount || 0).toLocaleString('en-IN') +
      ' paid &middot; Rs.' + remaining.toLocaleString('en-IN') +
      (isLastMonthT ? ' still due' : ' carried to ' + escH(carryTo)) + '</span>';
  } else {
    badge = '<span class="mr-status mr-status-due">Rs.' + remaining.toLocaleString('en-IN') + ' due</span>';
  }

  if ((m.carryDue || 0) > 0 && m.displayStatus !== 'settled') {
    badge += ' <span class="mr-carry">+Rs.' + (m.previousDue || m.carryDue || 0).toLocaleString('en-IN') + ' carry</span>';
  }
  if ((m.waiverAmount || 0) > 0) {
    badge += ' <span class="mr-carry" style="background:#fef9c3;color:#78350f;border-color:var(--amber)">\u2212Rs.' + m.waiverAmount.toLocaleString('en-IN') + ' waiver</span>';
  }
  if ((m.lateFee || 0) > 0) {
    badge += ' <span class="mr-carry" style="background:#fff7ed;color:#c2410c;border-color:#fed7aa">+Rs.' + m.lateFee.toLocaleString('en-IN') + ' late</span>';
  }
  if (canPay && !isFutureRow) {
    badge += ' <span class="mr-carry" style="background:#eef2ff;color:#4338ca;border-color:#c7d2fe">\u2191 pay in checkout above</span>';
  }

  if (m.isPaid || m.isPartial) {
    if (m.paidAt) {
      var pd = new Date(m.paidAt);
      badge += ' <span class="mr-date">' +
        pd.toLocaleDateString('en-IN', {day:'2-digit', month:'short', year:'numeric'}) +
        ' ' + pd.toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit', hour12:true}) +
      '</span>';
    }
    if (m.bulkGroupId) {
      var stuRef2 = feeStatusData.find(function(s) { return s.studentId === sid; });
      if (stuRef2 && stuRef2.transport && stuRef2.transport.months) {
        var tbMIs = [];
        stuRef2.transport.months.forEach(function(tm) {
          if (tm.bulkGroupId === m.bulkGroupId && tbMIs.indexOf(tm.monthIndex) === -1)
            tbMIs.push(tm.monthIndex);
        });
        (stuRef2.entries || []).forEach(function(entry) {
          entry.months.forEach(function(em) {
            if (em.bulkGroupId === m.bulkGroupId && tbMIs.indexOf(em.monthIndex) === -1)
              tbMIs.push(em.monthIndex);
          });
        });
        if (tbMIs.length > 1) {
          var tbNames = tbMIs
            .sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
            .map(function(mi){ return SHORT_MONTHS[mi]; }).join(', ');
          badge += '<br><span class="mr-bulk-tag">&#128230; Bulk payment: ' + tbNames + '</span>';
        }
      }
    }
  }

  var cbHtml = (canPay && k && isFutureRow)
    ? '<input type="checkbox" class="mp-checkbox" id="tcb-' + sid + '-' + m.monthIndex + '"' +
      ' data-key="' + k + '" style="margin-bottom:3px"' +
      ' onclick="event.stopPropagation()" onchange="toggleBulkItem(\'' + k + '\',this.checked)">'
    : '';

  var base       = m.baseAmount != null ? m.baseAmount : m.amount;
  var effDue     = m.effectiveDue != null ? m.effectiveDue : base;
  var lf         = m.lateFee || 0;
  var actualShortfall = Math.max(0, effDue + lf - (m.paidAmount || 0));

  var hasPartialPaymentAndShortfall = (m.paidAmount || 0) > 0 && actualShortfall > 0;
  var isUnpaidAndCarriedForward = (m.paidAmount || 0) === 0 && m.isRecovered;

  var actions = '';

  if (canPay && k && isFutureRow) {
    actions += '<button class="mr-btn mr-btn-pay" onclick="event.stopPropagation(); quickSelectMonth(\'' + sid + '\', ' + m.monthIndex + ', \'trn\', \'' + k + '\')">Pay</button>';
  }

  // NEW: Force the Pay Due button to appear if there is a shortfall
  if (actualShortfall > 0 && (hasPartialPaymentAndShortfall || isUnpaidAndCarriedForward) && m.isCarryCollected !== true) {
    actions += '<button class="mr-btn mr-btn-pay" style="background:linear-gradient(135deg,#dc2626,#ef4444);color:#fff;border-color:#b91c1c" onclick="event.stopPropagation(); payArrearsModal(\'' + sid + '\', \'trn\', ' + m.monthIndex + ')">Pay Due</button>';
  }

  if (hasPayment) {
    actions += '<button class="mr-btn mr-btn-edit" onclick="event.stopPropagation();openTransportEditModal(...)">Edit</button>';
    actions += '<button class="mr-btn mr-btn-del" onclick="event.stopPropagation();openTransportMonthDeleteModal(\'' + sid + '\',' + m.monthIndex + ')">Del</button>';
    
    // Count collection events (installments over time = separate PDFs).
    var stuRefT = feeStatusData.find(function(s) { return s.studentId === sid; });
    var evCountT = stuRefT ? buildMonthEvents(stuRefT, m.monthIndex, 'trn').events.length : 0;
    if (evCountT > 1) {
         actions += '<button class="mr-btn" style="background:#fefce8;color:#a16207;border-color:#fef08a" onclick="event.stopPropagation(); openReceiptHistoryModal(\'' + sid + '\',' + m.monthIndex + ', \'trn\')">&#128424; PDFs (' + evCountT + ')</button>';
    } else if (evCountT === 1) {
         actions += '<button class="mr-btn" style="background:#eff6ff;color:#3b82f6;border-color:#bfdbfe" onclick="event.stopPropagation();printMonthEventReceipt(\'' + sid + '\',' + m.monthIndex + ',\'trn\',0)">&#128424; PDF</button>';
    } else {
         actions += '<button class="mr-btn" style="background:#eff6ff;color:#3b82f6;border-color:#bfdbfe" onclick="event.stopPropagation();printTransportMonthReceipt(\'' + sid + '\',' + m.monthIndex + ')">&#128424; PDF</button>';
    }
  }

  return '<div class="month-row mr-transport ' + stateClass + '" id="trow-' + sid + '-' + m.monthIndex + '">' +
    '<div class="mr-month-col">' +
      cbHtml +
      '<div style="font-size:14px;margin-bottom:2px">&#128652;</div>' +
      '<div class="mr-month-name">' + SHORT_MONTHS[m.monthIndex] + '</div>' +
      '<div class="mr-base-total">Rs.' + Number(base).toLocaleString('en-IN') + '</div>' +
    '</div>' +
    '<div class="mr-detail-col">' +
      '<div class="mr-fh-list">' +
        '<span class="mr-fh-chip"><span style="font-size:12px;flex-shrink:0">&#128652;</span>' + escH(routeName) + '</span>' +
      '</div>' +
      '<div class="mr-badges">' + badge + '</div>' +
    '</div>' +
    '<div class="mr-actions-col">' + actions + '</div>' +
  '</div>';
}

// Select all unpaid transport months for a student (checkbox + bulk bar)
function selectAllTransportRows(sid) {
  var container = document.getElementById('tmrl-' + sid);
  if (!container) return;
  container.querySelectorAll('.mp-checkbox').forEach(function(cb) {
    if (!cb.checked) {
      var k = cb.getAttribute('data-key');
      if (k) { cb.checked = true; toggleBulkItem(k, true); }
    }
  });
}

// Select all unpaid regular months for a student
function selectAllRegMonths(sid) {
  var container = document.getElementById('mrl-' + sid);
  if (!container) return;
  container.querySelectorAll('.mp-checkbox').forEach(function(cb) {
    if (!cb.checked) {
      var parts = cb.id.replace('reg-cb-', '').split('-');
      var monthIdx = parseInt(parts[parts.length - 1]);
      toggleRegBulkMonth(sid, monthIdx, true);
      cb.checked = true;
    }
  });
}

// ─────────────────────────────────────────────────────────────────
//  TRANSPORT EDIT MODAL  (delete + re-record with new amounts)
// ─────────────────────────────────────────────────────────────────
function openTransportEditModal(pid, currentPaid, label, remark, baseAmount, sid, monthIndex, routeId, session) {
  document.getElementById('tem-id').value    = pid;
  document.getElementById('tem-sub').textContent =
    'Transport \u2014 ' + label + '  (base: Rs.' + baseAmount.toLocaleString() + '/mo)';
  document.getElementById('tem-base-display').innerHTML =
    '<span style="color:var(--text2)">Base amount:</span> ' +
    '<b style="font-family:\'JetBrains Mono\',monospace">Rs.' + baseAmount.toLocaleString() + '</b>' +
    ' &nbsp;&middot;&nbsp; ' +
    '<span style="color:var(--text2)">Currently recorded:</span> ' +
    '<b style="font-family:\'JetBrains Mono\',monospace">Rs.' + currentPaid.toLocaleString() + '</b>';
  document.getElementById('tem-amount').value  = currentPaid;
  document.getElementById('tem-waiver').value  = 0;
  document.getElementById('tem-latefee').value = 0;
  document.getElementById('tem-remark').value  = remark || '';

  window._temCtx = {
    pid:        pid,
    baseAmount: baseAmount,
    sid:        sid,
    monthIndex: monthIndex,
    routeId:    routeId,
    session:    session
  };

  updateTransportEditPreview();
  openModal('transport-edit-modal');
}

function updateTransportEditPreview() {
  var ctx = window._temCtx; if (!ctx) return;
  var waiver        = Math.max(0, parseInt(document.getElementById('tem-waiver').value)  || 0);
  var lateFeeV      = Math.max(0, parseInt(document.getElementById('tem-latefee').value) || 0);
  var paidAmt       = parseInt(document.getElementById('tem-amount').value) || 0;
  var adjBase       = Math.max(0, ctx.baseAmount - waiver);
  var paidTowardBase = Math.max(0, paidAmt - lateFeeV);

  var box = document.getElementById('tem-preview');
  box.className = 'pay-preview';
  if (!paidAmt) { box.classList.remove('show'); return; }

  if (paidTowardBase < adjBase) {
    box.innerHTML = '&#9888; Partial \u2014 Rs.' + (adjBase - paidTowardBase).toLocaleString() +
      ' will carry forward to next month';
    box.classList.add('show', 'partial');
  } else if (paidTowardBase > adjBase) {
    box.innerHTML = '&#10003; Full + Rs.' + (paidTowardBase - adjBase).toLocaleString() +
      ' advance \u2014 credited to next month automatically';
    box.classList.add('show', 'advance');
  } else {
    box.innerHTML = '&#10003; Exact full payment' +
      (waiver   ? ' (Rs.' + waiver.toLocaleString()    + ' waiver applied)' : '') +
      (lateFeeV ? ' + Rs.' + lateFeeV.toLocaleString() + ' late fee' : '');
    box.classList.add('show', 'full');
  }
}

function saveTransportEditPayment() {
  var ctx = window._temCtx; if (!ctx) return;
  var paidAmt  = parseInt(document.getElementById('tem-amount').value)  || 0;
  var waiver   = Math.max(0, parseInt(document.getElementById('tem-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('tem-latefee').value) || 0);
  var remark   = document.getElementById('tem-remark').value.trim();

  if (paidAmt < 1) { toast('Enter a valid amount', 'error'); return; }

  var btn = document.getElementById('tem-save-btn');
  setLoading(btn, true);

  // Delete old record then re-create with new values
  getDeleteProtectionCode().then(function(code) {
    return apiDeleteFeePayment(API_FEE_PAY + '/' + ctx.pid, code);
  })
    .then(function() {
      return apiPost(API_FEE_PAY, { allowAdvance: true,
        studentId:    ctx.sid,
        feeHeadId:    null,
        routeId:      ctx.routeId,
        monthIndex:   ctx.monthIndex,
        amount:       ctx.baseAmount,
        paidAmount:   paidAmt,
        waiverAmount: waiver,
        lateFee:      lateFeeV,
        type:         'transport',
        session:      ctx.session,
        remark:       remark || null
      }, true);
    })
    .then(function() {
      toast('Transport payment updated');
      closeModal('transport-edit-modal');
      window._temCtx = null;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save Changes'; });
}

function openMonthPayModal(studentId, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === studentId; });
  if (!stu) return;

  var items = [];
  (stu.entries || []).forEach(function(entry) {
    var m = entry.months.find(function(mo) { return mo.monthIndex === monthIndex; });
    if (m && !m.paymentId && calcRemaining(m) > 0) {
      items.push({ entry: entry, month: m });
    }
  });

  if (!items.length) { toast('Nothing to pay for this month', 'info'); return; }

  var totalDue = items.reduce(function(sum, i) { return sum + calcRemaining(i.month); }, 0);

  var html = '';
  items.forEach(function(i) {
    var m       = i.month;
    var base    = m.baseAmount   != null ? m.baseAmount   : (m.amount || 0);
    var adjBase = m.adjustedBase != null ? m.adjustedBase : base;
    var effDue  = m.effectiveDue != null ? m.effectiveDue : adjBase;
    var carry   = Math.max(0, Math.round(effDue - adjBase));
    var credit  = m.previousCredit || 0;
    var waiver  = m.waiverAmount   || 0;

    html += '<div class="mpm-fee-row">' +
      '<span class="color-dot ' + i.entry.color + '" style="width:9px;height:9px;border-radius:50%;flex-shrink:0;display:inline-block"></span>' +
      '<span style="flex:1;font-size:13px;font-weight:700">' + escH(i.entry.feeHeadName) + '</span>' +
      '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:800;font-size:13px">Rs.' + Number(base).toLocaleString() + '</span></div>';

    if (waiver > 0) html += '<div style="padding:2px 13px 2px 26px;font-size:11px;color:#4f46e5;font-weight:700">\u2212 Rs.' + waiver.toLocaleString() + ' waiver applied</div>';
    if (carry > 0)  html += '<div style="padding:2px 13px 2px 26px;font-size:11px;color:#d97706;font-weight:700">+ Rs.' + carry.toLocaleString() + ' carried from previous month</div>';
    if (credit > 0) html += '<div style="padding:2px 13px 2px 26px;font-size:11px;color:#059669;font-weight:700">\u2212 Rs.' + credit.toLocaleString() + ' advance credit applied</div>';
    if (carry > 0 || credit > 0 || waiver > 0) {
      html += '<div style="padding:2px 13px 6px 26px;font-size:11px;font-weight:900;color:var(--brand);border-bottom:1px dashed #e2e8f0">= Rs.' + calcRemaining(m).toLocaleString() + ' effective due</div>';
    }
  });

  document.getElementById('mpm-fee-list').innerHTML = html;
  document.getElementById('mpm-total-due').textContent  = 'Rs.' + totalDue.toLocaleString();
  document.getElementById('mpm-title').textContent      = stu.name + ' \u2014 ' + MONTHS[monthIndex];
  document.getElementById('mpm-sub').textContent        = 'Session: ' + currentSession;
  document.getElementById('mpm-amount').value           = totalDue;
  document.getElementById('mpm-waiver').value           = 0;
  document.getElementById('mpm-latefee').value          = 0;
  document.getElementById('mpm-remark').value           = '';
  
  // Clear checkbox
  var moCheckbox = document.getElementById('mpm-manual-online');
  if (moCheckbox) moCheckbox.checked = false;

  var totalCarry = items.reduce(function(sum, i) {
    var m = i.month;
    var adjBase = m.adjustedBase != null ? m.adjustedBase : (m.baseAmount != null ? m.baseAmount : m.amount);
    var effDue  = m.effectiveDue != null ? m.effectiveDue : adjBase;
    return sum + Math.max(0, effDue - adjBase);
  }, 0);
  
  var carryBox = document.getElementById('mpm-carry-info');
  if (totalCarry > 0) {
    carryBox.innerHTML = '\u26a0 Rs.' + totalCarry.toLocaleString() + ' carried from previous unpaid month(s) — already included in the total above';
    carryBox.classList.add('show');
  } else {
    carryBox.classList.remove('show');
  }

  pendingMonthPay = { sid: studentId, monthIndex: monthIndex, items: items, totalDue: totalDue, session: currentSession };
  updateMonthPayPreview();
  openModal('month-pay-modal'); 
}

function updateMonthPayPreview() {
  if (!pendingMonthPay) return;
  var waiver   = Math.max(0, parseInt(document.getElementById('mpm-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('mpm-latefee').value) || 0);
  var paid     = parseInt(document.getElementById('mpm-amount').value) || 0;
  var adjDue   = Math.max(0, pendingMonthPay.totalDue - waiver);
  var paidTowardBase = Math.max(0, paid - lateFeeV);

  var box = document.getElementById('mpm-preview');
  box.className = 'pay-preview';
  if (!paid) { box.classList.remove('show'); return; }

  if (paidTowardBase < adjDue) {
    box.innerHTML = '&#9888; Partial \u2014 Rs.' + (adjDue - paidTowardBase).toLocaleString() +
      ' remaining will carry forward across unpaid fee heads';
    box.classList.add('show', 'partial');
  } else if (paidTowardBase > adjDue) {
    box.innerHTML = '&#10003; Full + Rs.' + (paidTowardBase - adjDue).toLocaleString() +
      ' extra \u2014 credited to next applicable month automatically';
    box.classList.add('show', 'advance');
  } else {
    box.innerHTML = '&#10003; Exact \u2014 all ' + pendingMonthPay.items.length + ' fee head' +
      (pendingMonthPay.items.length !== 1 ? 's' : '') + ' for ' + SHORT_MONTHS[pendingMonthPay.monthIndex] + ' will be marked paid' +
      (waiver   ? ' (Rs.' + waiver.toLocaleString()   + ' waiver)' : '') +
      (lateFeeV ? ' + Rs.' + lateFeeV.toLocaleString() + ' late fee' : '');
    box.classList.add('show', 'full');
  }
}

function confirmMonthPayment() {
  if (!pendingMonthPay) return;
  var d        = pendingMonthPay;
  var paidAmt  = parseInt(document.getElementById('mpm-amount').value) || d.totalDue;
  var waiver   = Math.max(0, parseInt(document.getElementById('mpm-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('mpm-latefee').value) || 0);
  var remark   = document.getElementById('mpm-remark').value.trim();

  var remainingWaiver = waiver;
  var distributedWaivers = d.items.map(function(item) {
    var base = item.month.baseAmount != null ? item.month.baseAmount : (item.month.amount || 0);
    var alloc = Math.min(remainingWaiver, base);
    remainingWaiver -= alloc;
    return alloc;
  });
  if (remainingWaiver > 0 && distributedWaivers.length > 0) { distributedWaivers[0] += remainingWaiver; }

  var adjItemDues = d.items.map(function(item, idx) {
    var due = calcRemaining(item.month);
    var wv  = distributedWaivers[idx];
    var lf  = (idx === d.items.length - 1) ? lateFeeV : 0;
    return Math.max(0, due - wv) + lf;
  });

  var isManualOnline = document.getElementById('mpm-manual-online').checked;
  var pSource = isManualOnline ? 'manual_online' : 'cash';

  var remaining = paidAmt;
  var payments  = d.items.map(function(item, idx) {
    var alloc = Math.min(remaining, adjItemDues[idx]);
    remaining -= alloc;
    return {
      type: 'regular', feeHeadId: item.entry.feeHeadId, routeId: null,
      monthIndex: d.monthIndex,
      amount: item.month.baseAmount != null ? item.month.baseAmount : (item.month.amount || 1),
      paidAmount:   alloc,
      waiverAmount: distributedWaivers[idx],
      lateFee:      idx === d.items.length - 1 ? lateFeeV : 0,
      paymentSource: pSource,
      carryDueAtPayment:       item.month.previousDue    || item.month.carryDue    || 0,
      previousCreditAtPayment: item.month.previousCredit || item.month.carryCredit || 0
    };
  });

  if (remaining > 0 && payments.length > 0) payments[payments.length - 1].paidAmount += remaining;

  var adjDue = Math.max(0, d.totalDue - waiver);
  var paidTowardFee = Math.max(0, paidAmt - lateFeeV);

  // ── GUARD: waiver bigger than the payable amount is almost always a typo ──
  if (waiver > d.totalDue) {
    if (!confirm('Waiver Rs.' + waiver.toLocaleString('en-IN') +
        ' is more than the Rs.' + Number(d.totalDue).toLocaleString('en-IN') + ' payable.' +
        '\n\nOnly Rs.' + Number(d.totalDue).toLocaleString('en-IN') + ' will be waived; the rest has no effect.\n\nContinue?')) return;
  }

  // ── GUARD: same protection for the single-month payment path ──
  if (paidTowardFee > adjDue) {
    var exM = paidTowardFee - adjDue;
    var mMsg = 'You are collecting Rs.' + exM.toLocaleString('en-IN') +
               ' MORE than the Rs.' + adjDue.toLocaleString('en-IN') + ' due.\n\n';
    if (waiver > 0) {
      mMsg += '\u26a0 A waiver of Rs.' + waiver.toLocaleString('en-IN') +
              ' was applied, so the payable amount is lower.\n' +
              'Collecting the full fee anyway is usually a mistake.\n\n';
    }
    mMsg += 'Rs.' + exM.toLocaleString('en-IN') + ' will be stored as ADVANCE CREDIT.\n\nContinue?';
    if (!confirm(mMsg)) return;
  }
  if (paidTowardFee < adjDue) { payments = payments.filter(function(p) { return p.amount > 0; }); } 
  else { payments = payments.filter(function(p) { return p.paidAmount > 0 || (p.waiverAmount || 0) > 0; }); }

  var btn = document.getElementById('mpm-confirm-btn');
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true, studentId: d.sid, session: d.session, payments: payments, remark: remark || null, markedBy: getMarkedBy() }, true)
    .then(function() {
      closeModal('month-pay-modal');
      var stu = feeStatusData.find(function(s) { return s.studentId === d.sid; });
      var totalBase = 0, totalCarry = 0, totalCredit = 0, totalWaiver = 0, totalLateFee = 0;

      var richItems = d.items.map(function(item, idx) {
        var m       = item.month;
        var base    = m.baseAmount   != null ? m.baseAmount   : (m.amount || 0);
        var adjBase = m.adjustedBase != null ? m.adjustedBase : base;
        var effDue  = m.effectiveDue != null ? m.effectiveDue : adjBase;
        var credit  = m.previousCredit || 0;   
        var carry   = m.previousDue != null ? m.previousDue : (m.carryDue || 0);
        var wv      = distributedWaivers[idx];      
        var lf      = (idx === d.items.length - 1) ? lateFeeV : 0; 
        var paidRow = payments[idx] ? payments[idx].paidAmount : 0;

        totalBase    += base;
        totalCarry   += carry;
        totalCredit  += credit;
        totalWaiver  += wv;
        totalLateFee += lf;
        var rowEffDue = Math.max(0, adjBase - wv) - credit + carry + lf;

        return {
          feeHead: item.entry.feeHeadName, month: MONTHS[d.monthIndex], base: base, waiver: wv, carry: carry, credit: credit, lateFee: lf, effectiveDue: rowEffDue, paid: paidRow, isPaid: paidRow >= rowEffDue, isPartial: paidRow > 0 && paidRow < rowEffDue
        };
      });

      showReceipt({
        studentName:  (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        rollNo:       (stu && stu.rollNo)     || '', fatherName: (stu && stu.fatherName) || '', phone: (stu && stu.phone) || '', session: d.session, total: paidAmt, totalBase: totalBase, totalCarry: totalCarry, totalCredit: totalCredit, totalWaiver: totalWaiver, totalLateFee: totalLateFee, totalFeeDue: totalBase - totalWaiver + totalCarry - totalCredit + totalLateFee, balance: Math.max(0, paidAmt - lateFeeV) - adjDue, paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception', remark: remark, items: richItems, paidAt: new Date(), receiptType: 'Monthly Fee Receipt \u2014 ' + MONTHS[d.monthIndex]
      });

      pendingMonthPay = null;
      clearBulkSelection();
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Confirm Payment'; });
}

function openMonthEditModal(sid, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) return;

  var items = [];
  (stu.entries || []).forEach(function(entry) {
    var m = entry.months.find(function(mo) { return mo.monthIndex === monthIndex; });
    if (m && m.paymentId) items.push({entry: entry, month: m});
  });
  if (!items.length) { toast('No payment records found for this month', 'error'); return; }

  var totalPaid = items.reduce(function(s, i) { return s + (i.month.paidAmount || 0); }, 0);

  document.getElementById('mem-title').textContent = stu.name + ' \u2014 ' + MONTHS[monthIndex];
  document.getElementById('mem-amount').value = totalPaid;
  document.getElementById('mem-remark').value = (items[0].month.remark || '');

  pendingMonthEdit = {
    sid: sid, monthIndex: monthIndex,
    items: items, session: currentSession
  };
  openModal('month-edit-modal');
}

function confirmMonthEdit() {
  if (!pendingMonthEdit) return;
  var d        = pendingMonthEdit;
  var newTotal = parseInt(document.getElementById('mem-amount').value) || 0;
  var remark   = document.getElementById('mem-remark').value.trim();

  if (newTotal < 1) { toast('Enter a valid amount', 'error'); return; }

  var btn = document.getElementById('mem-confirm-btn');
  setLoading(btn, true);

  getDeleteProtectionCode().then(function(code) {
    var deletePromises = d.items
      .filter(function(i) { return i.month.paymentId; })
      .map(function(i) { return apiDeleteFeePayment(API_FEE_PAY + '/' + i.month.paymentId, code); });
    return Promise.all(deletePromises);
  })
    .then(function() {
      var remaining = newTotal;
      var payments  = d.items.map(function(item) {
    var base    = item.month.baseAmount != null ? item.month.baseAmount : (item.month.amount || 0);
    // A carry-only month has no fee of its own: its base is genuinely 0.
    // Sending effectiveDue here would store the CARRIED amount as a fee and
    // double-count it on the next recalculation.
    var sendAmt = base > 0 ? base : 0;
    var alloc   = Math.min(remaining, sendAmt);
    remaining -= alloc;
    return {
      type: 'regular', feeHeadId: item.entry.feeHeadId, routeId: null,
      monthIndex: d.monthIndex, amount: sendAmt, paidAmount: alloc
    };
});
      if (remaining > 0 && payments.length > 0) {
        payments[payments.length - 1].paidAmount += remaining;
      }
      return apiPost(API_FEE_PAY_BULK, { allowAdvance: true,
        studentId: d.sid, session: d.session,
        payments: payments, remark: remark || null
      }, true);
    })
    .then(function() {
      toast('Payment updated for ' + SHORT_MONTHS[d.monthIndex]);
      closeModal('month-edit-modal');
      pendingMonthEdit = null;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save Changes'; });
}

function openMonthDeleteModal(sid, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });

  // Detect bulk group
  var bulkGroupId = null;
  var bulkMonthIndices = [];
  if (stu) {
    (stu.entries || []).forEach(function(entry) {
      var m = entry.months.find(function(mo) { return mo.monthIndex === monthIndex; });
      if (m && m.bulkGroupId) bulkGroupId = m.bulkGroupId;
    });
    if (bulkGroupId) {
      (stu.entries || []).forEach(function(entry) {
        entry.months.forEach(function(m) {
          if (m.bulkGroupId === bulkGroupId && bulkMonthIndices.indexOf(m.monthIndex) === -1)
            bulkMonthIndices.push(m.monthIndex);
        });
      });
    }
  }

  var subText;
  if (bulkGroupId && bulkMonthIndices.length > 1) {
    var bNames = bulkMonthIndices
      .sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
      .map(function(mi){ return MONTHS[mi]; }).join(', ');
    subText = '\u26a0 This was a bulk payment covering ' + bNames +
      '. Deleting will remove ALL ' + bulkMonthIndices.length +
      ' months\u2019 payments for ' + (stu ? stu.name : 'this student') + '.';
  } else {
    subText = 'Delete ALL payments for ' + MONTHS[monthIndex] +
      (stu ? ' \u2014 ' + stu.name : '') + '?';
  }

  document.getElementById('mdm-sub').textContent = subText;
  pendingMonthDelete = { sid: sid, monthIndex: monthIndex };
  openModal('month-delete-modal');
}

function confirmMonthDelete() {
  if (!pendingMonthDelete) return;
  var d   = pendingMonthDelete;
  if (d.isTransport) { confirmTransportMonthDelete(); return; }
  var stu = feeStatusData.find(function(s) { return s.studentId === d.sid; });
  if (!stu) return;

  var paymentIds  = [];
  var bulkGroupId = null;

  (stu.entries || []).forEach(function(entry) {
    var m = entry.months.find(function(mo) { return mo.monthIndex === d.monthIndex; });
    if (m && m.paymentId) {
      paymentIds.push(m.paymentId);
      if (m.bulkGroupId) bulkGroupId = m.bulkGroupId;
    }
  });

  if (!paymentIds.length) { toast('No payments to delete for this month', 'error'); return; }

  var btn = document.getElementById('mdm-confirm-btn');
  setLoading(btn, true);

  if (bulkGroupId) {
    // Fetch full group then delete all payments in it
    getDeleteProtectionCode().then(function(code) {
      return apiGet(API_FEE_PAY + '/group/' + encodeURIComponent(bulkGroupId), true)
        .then(function(res) {
          var groupPayments = res.data || [];
          var allIds = groupPayments.map(function(p) { return p._id; });
          paymentIds.forEach(function(pid) { if (allIds.indexOf(pid) === -1) allIds.push(pid); });
          return Promise.all(allIds.map(function(pid) {
            return apiDeleteFeePayment(API_FEE_PAY + '/' + pid, code);
          }));
        });
    })
      .then(function() {
        // Collect month names that were part of this bulk group
        var bMIs = [];
        (stu.entries || []).forEach(function(entry) {
          entry.months.forEach(function(m) {
            if (m.bulkGroupId === bulkGroupId && bMIs.indexOf(m.monthIndex) === -1)
              bMIs.push(m.monthIndex);
          });
        });
        var bNames = bMIs
          .sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
          .map(function(mi){ return SHORT_MONTHS[mi]; }).join(', ');
        toast('Bulk payment deleted \u2014 ' + bNames + ' reverted to unpaid');
        closeModal('month-delete-modal');
        pendingMonthDelete = null;
        return loadFeeStatus();
      })
      .catch(function(e) { toast(e.message, 'error'); })
      .finally(function() { setLoading(btn, false); btn.innerHTML = 'Yes, Delete All'; });

  } else {
    getDeleteProtectionCode().then(function(code) {
      return Promise.all(paymentIds.map(function(pid) {
        return apiDeleteFeePayment(API_FEE_PAY + '/' + pid, code);
      }));
    })
      .then(function() {
        toast(SHORT_MONTHS[d.monthIndex] + ' payments deleted \u2014 month reverted to unpaid');
        closeModal('month-delete-modal');
        pendingMonthDelete = null;
        return loadFeeStatus();
      })
      .catch(function(e) { toast(e.message, 'error'); })
      .finally(function() { setLoading(btn, false); btn.innerHTML = 'Yes, Delete All'; });
  }
}

function buildMonthTile(m, k, isTransport) {
  var base         = m.baseAmount != null ? m.baseAmount : m.amount;
  var effectiveDue = m.effectiveDue != null ? m.effectiveDue : m.amount;
  var remaining    = calcRemaining(m);

  var stateClass, isInteractive;

  if (m.isPaid && !m.isPartial) {
    stateClass    = isTransport ? 't-paid' : (m.paymentStatus === 'advance' ? 'advance' : 'paid');
    isInteractive = false;
  } else if (m.isRecovered) {
    stateClass    = isTransport ? 't-covered' : 'covered';
    isInteractive = false;
  } else if (m.isPartial) {
    stateClass    = isTransport ? 't-partial' : 'partial';
    isInteractive = remaining > 0;
  } else if (remaining <= 0) {
    stateClass    = isTransport ? 't-covered' : 'covered';
    isInteractive = false;
  } else {
    stateClass    = isTransport ? 't-unpaid' : 'unpaid';
    isInteractive = true;
  }

  var isSelected   = !!(bulkMap[k]);
  var carryDueTag  = m.carryDue    > 0 ? '<span class="carry-tag due">+Rs.' + m.carryDue.toLocaleString() + ' carry</span>' : '';
  var carryCrTag   = m.carryCredit > 0 ? '<span class="carry-tag credit">-Rs.' + m.carryCredit.toLocaleString() + ' credit</span>' : '';
  var waiverTag    = m.waiverAmount > 0 ? '<span class="carry-tag waiver">-Rs.' + m.waiverAmount.toLocaleString() + ' waiver</span>' : '';
  var lateFeeTag   = m.lateFee     > 0 ? '<span class="carry-tag late">+Rs.' + m.lateFee.toLocaleString() + ' late</span>' : '';

  var statusLine;
  if (m.isRecovered) {
    statusLine = '<div class="mp-status">Covered</div>';
  } else if (m.isPartial) {
    statusLine = '<div class="mp-status">Paid Rs.' + (m.paidAmount || 0).toLocaleString() + ', <b>Rs.' + remaining.toLocaleString() + ' left</b></div>';
  } else if (m.isPaid) {
    statusLine = '<div class="mp-status">Paid</div>';
  } else if (remaining <= 0) {
    statusLine = '<div class="mp-status">Covered</div>';
  } else {
    statusLine = '<div class="mp-status">Tap to pay</div>';
  }

  var dateLine = (m.isPaid || m.isPartial) && m.paidAt
    ? '<div class="mp-date">' + new Date(m.paidAt).toLocaleDateString('en-IN') + '</div>' : '';

  var editLine = (m.isPaid || m.isPartial) && m.paymentId && !m.isRecovered
    ? '<div class="paid-actions">' +
      '<button class="pab" onclick="event.stopPropagation();openEditPay(\'' + m.paymentId + '\',' + (m.paidAmount || m.amount) + ',\'' + escA(SHORT_MONTHS[m.monthIndex]) + '\',\'' + escA(m.remark || '') + '\')">E</button>' +
      '<button class="pab del" onclick="event.stopPropagation();openDelPay(\'' + m.paymentId + '\',\'' + SHORT_MONTHS[m.monthIndex] + '\')">D</button>' +
      '</div>' : '';

  var cbHtml = isInteractive
    ? '<input type="checkbox" class="mp-checkbox"' + (isSelected ? ' checked' : '') +
      ' onclick="event.stopPropagation()" onchange="toggleBulkItem(\'' + k + '\',this.checked)">'
    : '';

  var clickAttr = isInteractive ? 'onclick="openSinglePay(\'' + k + '\')"' : '';
  var displayAmt = remaining;

  return '<div class="mp-tile ' + stateClass + (isSelected ? ' selected-bulk' : '') + '" id="mpt-' + k + '" ' + clickAttr + '>' +
    '<div class="mp-top-row">' + cbHtml + '<span class="mp-month">' + SHORT_MONTHS[m.monthIndex] + '</span></div>' +
    '<div class="mp-amount">Rs.' + displayAmt.toLocaleString() + '</div>' +
    carryDueTag + carryCrTag + waiverTag + lateFeeTag +
    statusLine + dateLine + editLine + '</div>';
}

function toggleBulkItem(k, checked) {
  var d = PAY_REG[k]; if (!d) return;
  
  // Clear touched state so math auto-updates
  var amtInput = document.getElementById('trn-amount-' + d.studentId);
  if(amtInput) amtInput.dataset.touched = '';

  if (bulkStudentId && bulkStudentId !== d.studentId) clearBulkSelection();
  if (checked) { bulkMap[k] = d; bulkStudentId = d.studentId; }
  else { delete bulkMap[k]; if (!Object.keys(bulkMap).length) bulkStudentId = null; }
  updateBulkBar();
  var tile = document.getElementById('mpt-' + k);
  if (tile) tile.classList.toggle('selected-bulk', checked);
}

function clearBulkSelection() {
  Object.keys(bulkMap).forEach(function(k) {
    var tile = document.getElementById('mpt-' + k);
    if (tile) { tile.classList.remove('selected-bulk'); var cb = tile.querySelector('.mp-checkbox'); if (cb) cb.checked = false; }
  });
  // Also clear transport row checkboxes
  document.querySelectorAll('[id^="tcb-"]').forEach(function(cb) { cb.checked = false; });
  bulkMap = {}; bulkStudentId = null; updateBulkBar();
}

function toggleRegBulkMonth(sid, monthIndex, checked) {
  var key = sid + '-' + monthIndex;
  
  // Clear touched state so math auto-updates
  var amtInput = document.getElementById('reg-amount-' + sid);
  if(amtInput) amtInput.dataset.touched = '';

  if (checked) {
    if (regBulkStudentId && regBulkStudentId !== sid) clearRegBulkSelection();
    var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
    if (!stu) return;
    var items = [];
    (stu.entries || []).forEach(function(entry) {
      var m = entry.months.find(function(mo) { return mo.monthIndex === monthIndex; });
      if (m && !m.paymentId && calcRemaining(m) > 0) {
        items.push({entry: entry, month: m});
      }
    });
    var totalDue = items.reduce(function(s, i) { return s + calcRemaining(i.month); }, 0);
    regBulkMap[key] = {sid: sid, monthIndex: monthIndex, totalDue: totalDue, items: items};
    regBulkStudentId = sid;
    var row = document.getElementById('mrow-' + sid + '-' + monthIndex);
    if (row) row.classList.add('selected-bulk');
  } else {
    delete regBulkMap[key];
    var row2 = document.getElementById('mrow-' + sid + '-' + monthIndex);
    if (row2) row2.classList.remove('selected-bulk');
    if (!Object.keys(regBulkMap).length) regBulkStudentId = null;
  }
  updateBulkBar();
}

function clearRegBulkSelection() {
  Object.keys(regBulkMap).forEach(function(key) {
    var cb = document.getElementById('reg-cb-' + key);
    if (cb) cb.checked = false;
    var row = document.getElementById('mrow-' + key);
    if (row) row.classList.remove('selected-bulk');
  });
  regBulkMap = {};
  regBulkStudentId = null;
  updateBulkBar();
}

// --- THE LIVE MATH ENGINE ---
// A month's effectiveDue ALREADY contains the carry rolled forward from the
// month before it. Summing consecutive selected months therefore counts the
// SAME carry twice (Jul Rs.20 + Aug Rs.20 = Rs.40 when only Rs.20 is owed).
// Fix: drop a month's carry-in when the month immediately before it is also
// selected, because that carry is already covered by that month's own line.
function bulkSelectionTotal(keys, mapRef) {
  var m = mapRef || bulkMap;
  var items = keys.map(function (k) { return m[k]; }).filter(Boolean);
  var picked = {};
  items.forEach(function (d) { picked[sessionOrderOf(d.monthIndex)] = true; });
  return items.reduce(function (sum, d) {
    var amt = d.amount || 0;
    if (picked[sessionOrderOf(d.monthIndex) - 1] === true) amt -= (d.carryDue || 0);
    return sum + Math.max(0, amt);
  }, 0);
}

function updateBulkBar() {
  var bar = document.getElementById('bulk-bar');
  if (bar) bar.style.display = 'none';

  if (!expandedStudentId) return;

  // Refresh both panels for the open student.
  // (ticked → selected-month total; nothing ticked → auto previous-dues)
  if (document.getElementById('reg-amount-' + expandedStudentId)) calcLiveCheckout(expandedStudentId, 'reg');
  if (document.getElementById('trn-amount-' + expandedStudentId)) calcLiveCheckout(expandedStudentId, 'trn');
}

// 1. Pushes the specific month up to the Live Checkout panel
function openReceiptHistoryModal(sid, monthIndex, type) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) { toast('Student data not loaded', 'error'); return; }

  // One row per collection event (a bulk payment counts as one, installments count separately).
  var events = buildMonthEvents(stu, monthIndex, type).events;
  if (!events.length) { toast('No receipts found for this month', 'error'); return; }

  var html = events.map(function(ev, idx) {
      var d = new Date(ev.paidAt).toLocaleString('en-IN');
      return '<div style="display:flex;justify-content:space-between;padding:10px;border-bottom:1px solid #f1f5f9;align-items:center;gap:8px;">' +
             '<div style="flex:1;min-width:0"><b>Part ' + (idx + 1) + '</b><br><span style="font-size:10px;color:var(--text3)">' + d + '</span></div>' +
             '<div style="font-family:monospace;font-weight:bold;font-size:14px;color:var(--brand)">Rs.' + Number(ev.paid || 0).toLocaleString() + '</div>' +
             '<button class="mr-btn" style="background:#eff6ff;color:#3b82f6;border-color:#bfdbfe" onclick="printMonthEventReceipt(\'' + sid + '\',' + monthIndex + ',\'' + type + '\',' + idx + ')">&#128424; Print PDF</button>' +
             '</div>';
  }).join('');
  document.getElementById('rhm-list').innerHTML = html;
  openModal('receipt-history-modal');
}

// Compact a list of fee-head names: show up to 4, then "+N more".
function _fmtHeadList(arr) {
  if (!arr || !arr.length) return '';
  if (arr.length <= 4) return arr.join(', ');
  return arr.slice(0, 3).join(', ') + ' +' + (arr.length - 3) + ' more';
}

// Build the payment "collection events" for a month + the month's total fee.
// One event = one collection: payments sharing a bulkGroupId, OR made at the exact
// same time, count as a single event.
function buildMonthEvents(stu, monthIndex, type) {
  var txns = [];
  var monthTotalFee = 0;
  var headNames = [];
  var mBase = 0, mWaiver = 0, mLate = 0, mPrevDue = 0, mPrevCredit = 0;

  if (type === 'reg') {
    (stu.entries || []).forEach(function(e) {
      var m = (e.months || []).find(function(mo) { return mo.monthIndex === monthIndex; });
      if (!m) return;
      var fee = (m.effectiveDue != null ? m.effectiveDue : (m.baseAmount != null ? m.baseAmount : (m.amount || 0)));
      monthTotalFee += fee;
      mBase += (m.baseAmount != null ? m.baseAmount : (m.amount || 0));
      mWaiver += (m.waiverAmount || 0); mLate += (m.lateFee || 0);
      mPrevDue += (m.previousDue || 0); mPrevCredit += (m.previousCredit || 0);
      if (e.feeHeadName) headNames.push(e.feeHeadName);
      var hist = (m.history && m.history.length)
        ? m.history
        : (m.paidAmount > 0 ? [{ paidAmount: m.paidAmount, waiverAmount: 0, lateFee: 0, paymentSource: m.paymentSource, paidAt: m.paidAt, bulkGroupId: m.bulkGroupId }] : []);
            hist.forEach(function(t, hIdx) { txns.push({ txn: t, paymentId: m.paymentId, historyIndex: (m.history && m.history.length) ? hIdx : null }); });
    });
  } else if (stu.transport && stu.transport.months) {
    var mt = stu.transport.months.find(function(mo) { return mo.monthIndex === monthIndex; });
    if (mt) {
      monthTotalFee += (mt.effectiveDue != null ? mt.effectiveDue : (mt.baseAmount != null ? mt.baseAmount : (mt.amount || 0)));
      mBase += (mt.baseAmount != null ? mt.baseAmount : (mt.amount || 0));
      mWaiver += (mt.waiverAmount || 0); mLate += (mt.lateFee || 0);
      mPrevDue += (mt.previousDue || 0); mPrevCredit += (mt.previousCredit || 0);
      headNames.push('Transport' + (stu.transport.routeName ? ' — ' + stu.transport.routeName : ''));
      var thist = (mt.history && mt.history.length)
        ? mt.history
        : (mt.paidAmount > 0 ? [{ paidAmount: mt.paidAmount, waiverAmount: 0, lateFee: 0, paymentSource: mt.paymentSource, paidAt: mt.paidAt, bulkGroupId: mt.bulkGroupId }] : []);
            thist.forEach(function(t, hIdx) { txns.push({ txn: t, paymentId: mt.paymentId, historyIndex: (mt.history && mt.history.length) ? hIdx : null }); });
    }
  }

  var map = {}, order = [];
  txns.forEach(function(row) {
    var key = row.txn.bulkGroupId ? ('bg:' + row.txn.bulkGroupId) : ('at:' + new Date(row.txn.paidAt).getTime());
        if (!map[key]) { map[key] = { key: key, bulkGroupId: row.txn.bulkGroupId || null, paidAt: row.txn.paidAt, paid: 0, waiver: 0, lateFee: 0, source: row.txn.paymentSource, remark: row.txn.remark, parts: [] }; order.push(key); }
    var ev = map[key];
    ev.paid    += (row.txn.paidAmount   || 0);
    ev.waiver  += (row.txn.waiverAmount || 0);
    ev.lateFee += (row.txn.lateFee      || 0);
    ev.parts.push({ paymentId: row.paymentId || null, historyIndex: row.historyIndex });
    if (new Date(row.txn.paidAt) < new Date(ev.paidAt)) ev.paidAt = row.txn.paidAt;
    if (!ev.remark && row.txn.remark) ev.remark = row.txn.remark;
  });
  var events = order.map(function(k) { return map[k]; });
  events.sort(function(a, b) { return new Date(a.paidAt) - new Date(b.paidAt); });
  return { events: events, monthTotalFee: monthTotalFee, headNames: headNames,
           base: mBase, waiver: mWaiver, late: mLate, prevDue: mPrevDue, prevCredit: mPrevCredit };
}

// For a bulk payment, list every month it covered with that month's fee + amount paid.
function buildBulkMonths(stu, bulkGroupId, type) {
  var mm = {};
  function add(mi, o) {
    if (!mm[mi]) mm[mi] = { monthIndex: mi, fee: 0, paid: 0, heads: [], base: 0, waiver: 0, late: 0, prevDue: 0, prevCredit: 0 };
    var x = mm[mi];
    x.fee += o.fee; x.paid += o.paid; x.base += o.base; x.waiver += o.waiver; x.late += o.late; x.prevDue += o.prevDue; x.prevCredit += o.prevCredit;
    if (o.headName && x.heads.indexOf(o.headName) === -1) x.heads.push(o.headName);
  }
  function money(m) {
    return {
      fee: (m.effectiveDue != null ? m.effectiveDue : (m.baseAmount || m.amount || 0)),
      base: (m.baseAmount != null ? m.baseAmount : (m.amount || 0)),
      waiver: m.waiverAmount || 0, late: m.lateFee || 0,
      prevDue: m.previousDue || 0, prevCredit: m.previousCredit || 0
    };
  }
  if (type === 'reg') {
    (stu.entries || []).forEach(function(e) {
      (e.months || []).forEach(function(m) {
        var paid = 0, hit = false;
        if (m.history && m.history.length) {
          m.history.forEach(function(t) { if (t.bulkGroupId === bulkGroupId) { hit = true; paid += (t.paidAmount || 0); } });
        } else if (m.paidAmount > 0 && m.bulkGroupId === bulkGroupId) {
          hit = true; paid += m.paidAmount;
        }
        if (hit) { var mo = money(m); mo.paid = paid; mo.headName = e.feeHeadName; add(m.monthIndex, mo); }
      });
    });
  } else if (stu.transport && stu.transport.months) {
    stu.transport.months.forEach(function(m) {
      var paid = 0, hit = false;
      if (m.history && m.history.length) {
        m.history.forEach(function(t) { if (t.bulkGroupId === bulkGroupId) { hit = true; paid += (t.paidAmount || 0); } });
      } else if (m.paidAmount > 0 && m.bulkGroupId === bulkGroupId) {
        hit = true; paid += m.paidAmount;
      }
      if (hit) { var mo = money(m); mo.paid = paid; mo.headName = 'Transport' + (stu.transport.routeName ? ' — ' + stu.transport.routeName : ''); add(m.monthIndex, mo); }
    });
  }
  var arr = Object.keys(mm).map(function(k) { return mm[k]; });
  arr.sort(function(a, b) { return sessionOrderOf(a.monthIndex) - sessionOrderOf(b.monthIndex); });
  return arr;
}

// Shared clean receipt renderer. `money` carries the itemized breakdown.
function renderMonthReceipt(src, items, money, receiptType, targetWin) {
  printDetailedReceipt({
    studentName: src.studentName || src.name || '-',
    className:   src.className || (src.class && src.class.className) || '',
    rollNo:      (src.rollNo && src.rollNo !== '-') ? src.rollNo : '',
    fatherName:  (src.fatherName && src.fatherName !== '-') ? src.fatherName : '',
    phone:       (src.phone && src.phone !== '-') ? src.phone : '',
    session:     src.session || currentSession,
    total: money.paidThis,
    totalBase: (money.base != null ? money.base : money.grandTotal),
    totalCarry: 0,
    totalCredit: money.prevPaid || 0,
    totalWaiver: money.waiver || 0,
    totalLateFee: money.late || 0,
    totalPrevDue: money.prevDue || 0,
    totalFeeDue: money.grandTotal,
    balance: money.balance,
    paymentMode: src.paymentMode || (src.paymentSource === 'manual_online' ? 'Online — Desk' : (src.paymentSource === 'online' ? 'Online — App' : 'Cash — Reception')),
    remark: src.remark || '', items: items, paidAt: new Date(src.paidAt || Date.now()),
    receiptType: receiptType
  }, targetWin);
}

// Print ONE collection event at the month level. Bulk across months → multi-month
// receipt (one line per month). Otherwise → single compact month line.
function printMonthEventReceipt(sid, monthIndex, type, eventIdx, targetWin) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) { if (targetWin) { try { targetWin.close(); } catch (e) {} } toast('Student data not loaded', 'error'); return; }

  var info = buildMonthEvents(stu, monthIndex, type);
  var events = info.events;
  if (!events.length || eventIdx == null || eventIdx >= events.length) { if (targetWin) { try { targetWin.close(); } catch (e) {} } toast('Receipt details not found', 'error'); return; }
  var ev = events[eventIdx];
  var src = { name: stu.name, className: (stu.class && stu.class.className) || '', rollNo: stu.rollNo, fatherName: stu.fatherName, phone: stu.phone, session: currentSession, remark: ev.remark, paidAt: ev.paidAt, paymentSource: ev.source };

  // Bulk covering multiple months → multi-month receipt, same for every month in the bulk.
  // FIX: Bypass bulk receipt generation if this month was paid in multiple installments (events.length > 1)
  if (ev.bulkGroupId && events.length === 1) {
    var bm = buildBulkMonths(stu, ev.bulkGroupId, type);
    if (bm.length > 1) {
      var items = bm.map(function(x) {
        return { month: MONTHS[x.monthIndex], heads: _fmtHeadList(x.heads), gross: x.base };
      });
      var tBase = bm.reduce(function(s, x) { return s + x.base; }, 0);
      var tWaiv = bm.reduce(function(s, x) { return s + x.waiver; }, 0);
      var tLate = bm.reduce(function(s, x) { return s + x.late; }, 0);
      var tPrev = bm.reduce(function(s, x) { return s + x.prevDue; }, 0);
      var tCred = bm.reduce(function(s, x) { return s + x.prevCredit; }, 0);
      var grand = bm.reduce(function(s, x) { return s + x.fee; }, 0) + tLate;
      var paid  = bm.reduce(function(s, x) { return s + x.paid; }, 0);
      var rem   = grand - paid;
      var names = bm.map(function(x) { return SHORT_MONTHS[x.monthIndex]; }).join(', ');
      renderMonthReceipt(src, items, { grandTotal: grand, paidThis: paid, prevPaid: tCred, balance: (rem > 0 ? -rem : (rem < 0 ? Math.abs(rem) : 0)), base: tBase, waiver: tWaiv, late: tLate, prevDue: tPrev }, 'Multi-Month Fee Receipt — ' + names, targetWin);
      return;
    }
  }

  // Single month → one compact line (gross), with waiver/late itemized.
  var prevPaid = 0;
  for (var i = 0; i < eventIdx; i++) { prevPaid += (events[i].paid || 0) + (events[i].waiver || 0); }
  var grandTotal = info.monthTotalFee + (info.late || 0);
  var paidThis   = ev.paid || 0;
  var rem2       = grandTotal - (prevPaid + paidThis);
  var multi      = events.length > 1;
  var items2 = [{ month: MONTHS[monthIndex], heads: _fmtHeadList(info.headNames), gross: info.base }];
  renderMonthReceipt(src, items2, { grandTotal: grandTotal, paidThis: paidThis, prevPaid: (multi ? prevPaid : info.prevCredit), balance: (rem2 > 0 ? -rem2 : (rem2 < 0 ? Math.abs(rem2) : 0)), base: info.base, waiver: info.waiver, late: info.late, prevDue: info.prevDue }, (multi ? 'Installment Receipt — ' : 'Fee Receipt — ') + MONTHS[monthIndex], targetWin);
}

function calcLiveCheckout(sid, type, isManualEdit) {
  var pfx = type === 'reg' ? 'reg' : 'trn';
  var amtInput = document.getElementById(pfx + '-amount-' + sid);
  if (!amtInput) return;

  var waiver  = Math.max(0, parseInt(document.getElementById(pfx + '-waiver-' + sid).value)  || 0);
  var lateFee = Math.max(0, parseInt(document.getElementById(pfx + '-latefee-' + sid).value) || 0);
  if (isManualEdit) amtInput.dataset.touched = 'true';

  var autoDues = gatherAutoDues(sid, type);
var monthMap = {};
var monthMeta = {};
autoDues.forEach(function(i) {
  monthMap[i.monthIndex] = (monthMap[i.monthIndex] || 0) + i.due;
  if (!monthMeta[i.monthIndex]) monthMeta[i.monthIndex] = { carry: 0, credit: 0, base: 0 };
  monthMeta[i.monthIndex].carry  += i.previousDue    || 0;
  monthMeta[i.monthIndex].credit += i.previousCredit || 0;
  monthMeta[i.monthIndex].base   += i.base           || 0;
});

  // Ticked future months
  var futureMap = {};
  gatherTickedFuture(sid, type).forEach(function(f) {
    futureMap[f.monthIndex] = (futureMap[f.monthIndex] || 0) + f.due;
  });

  // Combined, oldest-first display rows
  var rows = [];
  Object.keys(monthMap).forEach(function(mi) {
  var meta = monthMeta[+mi] || {};
  rows.push({ mi: +mi, due: monthMap[mi], future: false, carry: meta.carry || 0, credit: meta.credit || 0, base: meta.base || 0 });
});
Object.keys(futureMap).forEach(function(mi) {
  var carry = 0, credit = 0, base = 0;
  var miNum = +mi;
  if (type === 'reg') {
    var key = sid + '-' + miNum;
    if (regBulkMap[key]) {
      regBulkMap[key].items.forEach(function(item) {
        carry  += item.month.previousDue    || item.month.carryDue    || 0;
        credit += item.month.previousCredit || item.month.carryCredit || 0;
        base   += item.month.baseAmount != null ? item.month.baseAmount : (item.month.amount || 0);
      });
    }
  } else {
    Object.keys(bulkMap).forEach(function(k) {
      var d = bulkMap[k];
      if (+d.monthIndex === miNum && d.studentId === sid) {
        carry  += d.carryDue    || 0;
        credit += d.carryCredit || 0;
        base   += d.baseAmount  || 0;
      }
    });
  }
  rows.push({ mi: miNum, due: futureMap[mi], future: true, carry: carry, credit: credit, base: base || futureMap[mi] });
});

  rows.sort(function(a, b) { return sessionOrderOf(a.mi) - sessionOrderOf(b.mi); });

  // Total counts only CHECKED rows (future are always checked; auto can be unticked)
  var total = rows.reduce(function(s, r) {
    if (!r.future && isAutoExcluded(sid, type, r.mi)) return s;
    return s + r.due;
  }, 0);

  var listEl = document.getElementById(pfx + '-items-' + sid);
  if (listEl) {
    listEl.innerHTML = rows.length
  ? rows.map(function(r) {
      var excluded = !r.future && isAutoExcluded(sid, type, r.mi);
      var cb = r.future
        ? '<span style="width:15px;display:inline-block"></span>'
        : '<input type="checkbox" ' + (excluded ? '' : 'checked') +
          ' onchange="toggleAutoDue(\'' + sid + '\',\'' + type + '\',' + r.mi + ',this.checked)"' +
          ' onclick="event.stopPropagation()" style="width:15px;height:15px;accent-color:var(--brand);cursor:pointer;flex-shrink:0">';

      var subLine = '';
      if (r.carry > 0 || r.credit > 0) {
        subLine = '<div style="padding:1px 12px 5px 40px;font-size:10px;border-bottom:1px solid #f1f5f9">' +
          (r.carry  > 0 ? '<span style="color:#c2410c;font-weight:700">+Rs.' + Number(r.carry).toLocaleString('en-IN')  + ' carry</span>' : '') +
          (r.carry  > 0 && r.credit > 0 ? ' &nbsp;·&nbsp; ' : '') +
          (r.credit > 0 ? '<span style="color:#059669;font-weight:700">−Rs.' + Number(r.credit).toLocaleString('en-IN') + ' advance</span>' : '') +
          (r.base > 0 && (r.carry > 0 || r.credit > 0) ? '<span style="color:var(--text3);margin-left:6px">base Rs.' + Number(r.base).toLocaleString('en-IN') + '</span>' : '') +
        '</div>';
      }

      return '<div>' +
        '<div style="display:flex;align-items:center;gap:9px;padding:6px 12px;' + (subLine ? '' : 'border-bottom:1px solid #f1f5f9;') + 'font-size:12px;' + (excluded ? 'opacity:.45' : '') + '">' +
          cb +
          '<span style="flex:1;font-weight:700;color:var(--text2)">' + SHORT_MONTHS[r.mi] +
            (r.future ? ' <span style="font-size:9px;font-weight:800;color:#2563eb;background:#eff6ff;border:1px solid #bfdbfe;border-radius:4px;padding:0 5px;margin-left:3px">upcoming</span>' : '') +
            (excluded ? ' <span style="font-size:9px;font-weight:800;color:var(--text3)">(skipped)</span>' : '') +
          '</span>' +
          '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:800' + (excluded ? ';text-decoration:line-through' : '') + '">Rs.' + Number(r.due).toLocaleString('en-IN') + '</span>' +
        '</div>' +
        subLine +
      '</div>';
    }).join('')
  : '<div style="padding:10px 12px;font-size:12px;color:var(--text3);text-align:center">No dues right now.</div>';
  }

  var autoChecked = Object.keys(monthMap).filter(function(mi) { return !isAutoExcluded(sid, type, +mi); }).length;
  var futCount    = Object.keys(futureMap).length;
  var countEl = document.getElementById(pfx + '-count-' + sid);
  if (countEl) countEl.textContent = (autoChecked + futCount) === 0
    ? 'Nothing selected'
    : autoChecked + ' due' + (autoChecked !== 1 ? 's' : '') + (futCount ? ' + ' + futCount + ' upcoming' : '');

  var totalEl = document.getElementById(pfx + '-total-' + sid);
  if (totalEl) totalEl.textContent = 'Rs.' + total.toLocaleString('en-IN');

  var adjBase    = Math.max(0, total - waiver);
  var netPayable = adjBase + lateFee;
  var netEl = document.getElementById(pfx + '-net-' + sid);
  if (netEl) netEl.textContent = 'Rs.' + netPayable.toLocaleString('en-IN');

  if (amtInput.dataset.touched !== 'true') amtInput.value = netPayable > 0 ? netPayable : '';

  var checkedCount = autoChecked + futCount;
  var paidAmt = parseInt(amtInput.value) || 0;
  var box = document.getElementById(pfx + '-preview-' + sid);
  box.className = 'pay-preview';
  if (!paidAmt) {
    box.classList.remove('show');
  } else if (paidAmt < netPayable) {
    box.innerHTML = '&#9888; Partial \u2014 Rs.' + (netPayable - paidAmt).toLocaleString('en-IN') + ' will stay due (pay the rest later)';
    box.classList.add('show', 'partial');
  } else if (paidAmt > netPayable) {
    box.innerHTML = '&#10003; Advance \u2014 Rs.' + (paidAmt - netPayable).toLocaleString('en-IN') + ' extra (credits forward)';
    box.classList.add('show', 'advance');
  } else {
    box.innerHTML = '&#10003; Exact \u2014 clears all ' + checkedCount + ' month' + (checkedCount !== 1 ? 's' : '') + ' selected';
    box.classList.add('show', 'full');
  }
}

function quickSelectMonth(sid, monthIndex, type, trnKey) {
  var cbId = type === 'reg' ? 'reg-cb-' + sid + '-' + monthIndex : 'tcb-' + sid + '-' + monthIndex;
  var cb = document.getElementById(cbId);
  
  // Clear touched state so calculator auto-updates
  var amtInput = document.getElementById((type === 'reg' ? 'reg' : 'trn') + '-amount-' + sid);
  if(amtInput) amtInput.dataset.touched = '';

  if(cb && !cb.checked) {
      cb.checked = true;
      if(type === 'reg') toggleRegBulkMonth(sid, monthIndex, true);
      else toggleBulkItem(trnKey, true);
  } else {
      updateBulkBar(); // refresh if already checked
  }
  
  // Scroll to checkout panel smoothly
  var panelId = type === 'reg' ? 'reg-checkout-' + sid : 'trn-checkout-' + sid;
  var panel = document.getElementById(panelId);
  if(panel) {
      panel.scrollIntoView({behavior: 'smooth', block: 'center'});
  }
}

function submitLiveCheckout(sid, type) {
  var pfx = type === 'reg' ? 'reg' : 'trn';
  var currentOrder = sessionOrderOf(new Date().getMonth());

  var tickedFuture = (type === 'reg')
    ? (regBulkStudentId === sid ? Object.keys(regBulkMap).map(function(k){ return regBulkMap[k].monthIndex; }) : [])
    : (bulkStudentId === sid ? Object.keys(bulkMap).map(function(k){ return bulkMap[k].monthIndex; }) : []);

  var items = gatherTrueRemaining(sid, type).filter(function(i) {
    if (sessionOrderOf(i.monthIndex) <= currentOrder) return !isAutoExcluded(sid, type, i.monthIndex);
    return tickedFuture.indexOf(i.monthIndex) > -1;
  });
  if (!items.length) { toast('Nothing selected to pay', 'info'); return; }

  var remark   = document.getElementById(pfx + '-remark-' + sid).value.trim();
  var waiver   = Math.max(0, parseInt(document.getElementById(pfx + '-waiver-' + sid).value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById(pfx + '-latefee-' + sid).value) || 0);
  var amtRaw   = document.getElementById(pfx + '-amount-' + sid).value;
  var isManualOnline = document.getElementById(pfx + '-manual-online-' + sid).checked;
  var pSource  = isManualOnline ? 'manual_online' : 'cash';

  var total = items.reduce(function(s, i) { return s + i.due; }, 0);

  var remW = waiver;
  var wAlloc = items.map(function(i) { var a = Math.min(remW, i.due); remW -= a; return a; });
  if (remW > 0 && wAlloc.length) wAlloc[wAlloc.length - 1] += remW;

  var adjDues = items.map(function(i, idx) {
    var lf = (idx === items.length - 1) ? lateFeeV : 0;
    return Math.max(0, i.due - wAlloc[idx]) + lf;
  });
  var netPayable = adjDues.reduce(function(s, v) { return s + v; }, 0);

  var paidAmt = parseInt(amtRaw);
  if (amtRaw === '' || isNaN(paidAmt)) paidAmt = netPayable;

  var remaining = paidAmt;
  var payments = items.map(function(i, idx) {
    var alloc = Math.min(remaining, adjDues[idx]);
    remaining -= alloc;
    return {
      type: i.type, feeHeadId: i.feeHeadId, routeId: i.routeId,
      monthIndex: i.monthIndex, amount: i.base,
      paidAmount: alloc, waiverAmount: wAlloc[idx],
      lateFee: idx === items.length - 1 ? lateFeeV : 0,
      paymentSource: pSource,
      carryDueAtPayment:       i.previousDue    || 0,
      previousCreditAtPayment: i.previousCredit || 0
    };
  });
  if (remaining > 0 && payments.length) payments[payments.length - 1].paidAmount += remaining;

  payments = payments.filter(function(p) { return (p.paidAmount || 0) > 0 || (p.waiverAmount || 0) > 0; });
  if (!payments.length) { toast('Enter an amount to pay', 'error'); return; }

  var btn = document.getElementById(pfx + '-confirm-btn-' + sid);
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true,
    studentId: sid, session: currentSession,
    payments: payments, remark: remark || null, markedBy: getMarkedBy()
  }, true)
    .then(function() {
      var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
      var collected = payments.reduce(function(s, p) { return s + (p.paidAmount || 0); }, 0);

      var totalBase   = items.reduce(function(s, i) { return s + (i.base || 0); }, 0);
      var totalCarry  = items.reduce(function(s, i) { return s + (i.previousDue    || 0); }, 0);
      var totalCredit = items.reduce(function(s, i) { return s + (i.previousCredit || 0); }, 0);

      var rItems = items.map(function(i, idx) {
        var lf  = idx === items.length - 1 ? lateFeeV : 0;
        var pay = payments.find(function(p) {
          return p.monthIndex === i.monthIndex && p.feeHeadId === i.feeHeadId && p.routeId === i.routeId;
        });
        return {
          feeHead: i.label, month: MONTHS[i.monthIndex],
          base: i.base, waiver: wAlloc[idx] || 0,
          carry: i.previousDue || 0, credit: i.previousCredit || 0,
          lateFee: lf, effectiveDue: i.due,
          paid: pay ? pay.paidAmount : 0,
          isPaid:    pay ? (pay.paidAmount >= adjDues[idx]) : false,
          isPartial: pay ? (pay.paidAmount > 0 && pay.paidAmount < adjDues[idx]) : false
        };
      });

      showReceipt({
        studentName: (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        fatherName: (stu && stu.fatherName) || '', session: currentSession,
        total: collected, totalBase: totalBase, totalCarry: totalCarry, totalCredit: totalCredit,
        totalFeeDue: netPayable, totalWaiver: waiver, totalLateFee: lateFeeV,
        balance: collected - netPayable,
        paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception',
        remark: remark, items: rItems,
        receiptType: type === 'reg' ? 'Fee Payment Receipt' : 'Transport Fee Receipt'
      });
      clearRegBulkSelection();
      clearBulkSelection();
      if (autoDueExcluded[sid]) delete autoDueExcluded[sid];
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Pay Now'; });
}

function selectAllForHead(sid, headId, type) {
  Object.keys(PAY_REG).forEach(function(k) {
    var d = PAY_REG[k];
    if (d.studentId !== sid || d.type !== type) return;
    var matches = type === 'transport' ? d.routeId === headId : d.feeHeadId === headId;
    if (!matches) return;
    var tile = document.getElementById('mpt-' + k); if (!tile) return;
    var cb = tile.querySelector('.mp-checkbox');
    if (cb && !cb.disabled) { cb.checked = true; toggleBulkItem(k, true); }
  });
}

function openSinglePay(k) {
  var d = PAY_REG[k]; if (!d) return;
  pendingSinglePay = k;
  var remaining = d.amount;   

  document.getElementById('pay-modal-title').textContent  = d.name;
  document.getElementById('pay-modal-sub').textContent    = d.fhName + ' \u2014 ' + MONTHS[d.monthIndex];
  document.getElementById('pay-modal-amount').textContent = 'Rs.' + Number(remaining).toLocaleString();
  document.getElementById('pay-amount-input').value = remaining;
  document.getElementById('pay-waiver').value  = 0;
  document.getElementById('pay-latefee').value = 0;
  document.getElementById('pay-remark').value  = '';
  
  // Clear checkbox
  var moCheckbox = document.getElementById('pay-manual-online');
  if (moCheckbox) moCheckbox.checked = false;

  var amtLabel = document.querySelector('#pay-modal .pay-amt-box .pal');
  if (amtLabel) amtLabel.textContent = d.isPartial ? 'Remaining Due This Month' : 'Effective Due Amount';

  var base    = d.baseAmount  || remaining;
  var waiver  = d.waiverAmount || 0;
  var credit  = d.carryCredit  || 0; 
  var adjBase = Math.max(0, base - waiver);
  var carry = Math.max(0, remaining + credit - adjBase);

  var bodyHtml = '<div style="border:1.5px solid var(--border);border-radius:10px;overflow:hidden;margin-bottom:14px;background:var(--surface2)">';
  bodyHtml += '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 13px;border-bottom:1px solid #f1f5f9">' +
    '<span style="font-size:13px;font-weight:800;color:var(--text)">' + escH(d.fhName) + '</span>' +
    '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:800;font-size:13px;color:var(--text)">Rs.' + Number(base).toLocaleString() + '</span></div>';

  if (d.isPartial && !d.isRecovered && (d.paidAmount || 0) > 0) {
    bodyHtml += '<div style="display:flex;justify-content:space-between;padding:5px 13px 5px 26px;font-size:11px;color:#d97706;font-weight:700;background:#fffbeb">' +
      '<span>\u2714 Already paid this month</span><span style="font-family:\'JetBrains Mono\',monospace">\u2212 Rs.' + Number(d.paidAmount).toLocaleString() + '</span></div>';
  }
  if (waiver > 0) {
    bodyHtml += '<div style="display:flex;justify-content:space-between;padding:5px 13px 5px 26px;font-size:11px;color:#4338ca;font-weight:700;background:#f5f3ff">' +
      '<span>\u2212 Waiver / discount applied</span><span style="font-family:\'JetBrains Mono\',monospace">\u2212 Rs.' + Number(waiver).toLocaleString() + '</span></div>';
  }
  if (carry > 0) {
    bodyHtml += '<div style="display:flex;justify-content:space-between;padding:6px 13px 6px 26px;font-size:11px;color:#c2410c;font-weight:700;background:#fff7ed;border-top:1px dashed #fed7aa">' +
      '<span>&#128336; Previous month unpaid — carried to this month</span><span style="font-family:\'JetBrains Mono\',monospace">+ Rs.' + Number(carry).toLocaleString() + '</span></div>';
  }
  if (credit > 0) {
    bodyHtml += '<div style="display:flex;justify-content:space-between;padding:5px 13px 5px 26px;font-size:11px;color:#059669;font-weight:700;background:#f0fdf4">' +
      '<span>\u2212 Advance credit applied from previous month</span><span style="font-family:\'JetBrains Mono\',monospace">\u2212 Rs.' + Number(credit).toLocaleString() + '</span></div>';
  }

  var hasAdj = carry > 0 || credit > 0 || waiver > 0 || d.isPartial;
  var effLabel = hasAdj ? '= Effective Due This Month' : 'Amount Due This Month';
  bodyHtml += '<div style="display:flex;justify-content:space-between;padding:9px 13px;font-weight:900;color:var(--brand);font-size:13px;font-family:\'JetBrains Mono\',monospace;border-top:2px solid var(--brand);background:#eef2ff">' +
    '<span style="font-family:\'Plus Jakarta Sans\',sans-serif">' + effLabel + '</span><span>Rs.' + Number(remaining).toLocaleString() + '</span></div></div>';

  document.getElementById('pay-modal-body').innerHTML = bodyHtml;
  document.getElementById('pay-carry-info').classList.remove('show');
  document.getElementById('pay-prev-warn').classList.remove('show');

  updatePayPreview();
  openModal('pay-modal');
}

function updatePayPreview() {
  var k = pendingSinglePay; if (!k) return;
  var d = PAY_REG[k]; if (!d) return;
  var waiver   = Math.max(0, parseInt(document.getElementById('pay-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('pay-latefee').value) || 0);
  var paidAmt  = parseInt(document.getElementById('pay-amount-input').value) || 0;
  var remaining = d.amount;
  var adjBase   = Math.max(0, remaining - waiver);
  var paidBase  = Math.max(0, paidAmt - lateFeeV);

  var box = document.getElementById('pay-preview');
  box.className = 'pay-preview';
  if (!paidAmt) { box.classList.remove('show'); return; }

  if (paidBase < adjBase) {
    box.innerHTML = 'Partial \u2014 Rs.' + (adjBase - paidBase).toLocaleString() + ' will carry to next month';
    box.classList.add('show', 'partial');
  } else if (paidBase > adjBase) {
    box.innerHTML = 'Full payment + Rs.' + (paidBase - adjBase).toLocaleString() + ' advance credit to next month' + (lateFeeV ? ' (incl. Rs.' + lateFeeV.toLocaleString() + ' late fee)' : '');
    box.classList.add('show', 'advance');
  } else {
    box.innerHTML = 'Full payment' + (d.isPartial ? ' \u2014 clears this month completely' : '') + (lateFeeV ? ' + Rs.' + lateFeeV.toLocaleString() + ' late fee' : '') + (waiver ? ' (Rs.' + waiver.toLocaleString() + ' waiver applied)' : '');
    box.classList.add('show', 'full');
  }
}

function confirmPayment() {
  var k = pendingSinglePay; if (!k) return;
  var d = PAY_REG[k]; if (!d) return;
  var remark   = document.getElementById('pay-remark').value.trim();
  var paidAmt  = parseInt(document.getElementById('pay-amount-input').value) || d.amount;
  var waiver   = Math.max(0, parseInt(document.getElementById('pay-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('pay-latefee').value) || 0);
  
  var isManualOnline = document.getElementById('pay-manual-online').checked;
  var pSource = isManualOnline ? 'manual_online' : 'cash';
  
  var btn = document.getElementById('pay-confirm-btn');
  setLoading(btn, true);

  apiPost(API_FEE_PAY, { allowAdvance: true,
    studentId:    d.studentId,
    feeHeadId:    d.feeHeadId,
    monthIndex:   d.monthIndex,
    amount:       d.baseAmount,
    paidAmount:   paidAmt,
    waiverAmount: waiver,
    lateFee:      lateFeeV,
    type:         d.type,
    routeId:      d.routeId,
    session:      d.session,
    remark:       remark || null,
    markedBy:     getMarkedBy(),
    paymentSource: pSource,
    carryDueAtPayment:       d.carryDue    || 0,
    previousCreditAtPayment: d.carryCredit || 0
  }, true)
    .then(function() {
      closeModal('pay-modal');
      var stu = feeStatusData.find(function(s) { return s.studentId === d.studentId; });
      
      // Fix PDF math specifically for Arrears transactions
      var base = d.isArrears ? d.amount : (d.baseAmount  || d.amount);
      var credit = d.carryCredit || 0;
      var adjBase = Math.max(0, base - waiver);
      var carry = d.isArrears ? 0 : Math.max(0, d.amount + credit - adjBase);
      var effDue = adjBase - credit + carry + lateFeeV;
      var adjDue = Math.max(0, d.amount - waiver);
      var paidToBase = Math.max(0, paidAmt - lateFeeV);

      var richItem = {
        feeHead: d.isArrears ? d.fhName + ' (Arrears)' : d.fhName, 
        month: MONTHS[d.monthIndex], base: base, waiver: waiver, carry: carry, credit: credit, lateFee: lateFeeV, effectiveDue: effDue, paid: paidAmt, isPaid: paidToBase >= adjBase, isPartial: paidToBase < adjBase && paidToBase > 0
      };

      showReceipt({
        studentName: (stu && stu.name) || d.name, className: (stu && stu.class && stu.class.className) || '', rollNo: (stu && stu.rollNo) || '', fatherName: (stu && stu.fatherName) || '', phone: (stu && stu.phone) || '', session: d.session, total: paidAmt, totalBase: base, totalCarry: carry, totalCredit: credit, totalWaiver: waiver, totalLateFee: lateFeeV, totalFeeDue: effDue, balance: paidToBase - adjBase, paymentMode: isManualOnline ? 'Online — Desk' : 'Cash — Reception', remark: remark, items: [richItem], paidAt: new Date(), 
        receiptType: d.isArrears ? 'Arrears Clearance Receipt — ' + MONTHS[d.monthIndex] : (d.type === 'transport' ? 'Transport Fee Receipt — ' + MONTHS[d.monthIndex] : 'Fee Receipt — ' + MONTHS[d.monthIndex])
      });

      clearBulkSelection();
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Confirm Payment'; });
}

function openBulkPayModal() {
  currentBulkMode = 'transport';
  var keys = Object.keys(bulkMap); if (!keys.length) return;
  var total = bulkSelectionTotal(keys);
  var modal = document.getElementById('bulk-pay-modal');
  modal.querySelector('h3').textContent = 'Bulk Transport Payment';
  modal.querySelector('.modal-sub').textContent = 'Review selected transport months. Adjust amount for lump-sum or partial, distributed oldest-first.';
  
  document.getElementById('bulk-items-list').innerHTML = keys.map(function(k) {
    var d = bulkMap[k];
    return '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;font-size:12px">' +
      '<span style="font-weight:700">' + escH(d.fhName) + ' <span style="color:var(--text3)">' + SHORT_MONTHS[d.monthIndex] + '</span>' +
      (d.isPartial ? ' <span style="font-size:9px;color:#c2410c;font-weight:800;background:#fff7ed;border-radius:3px;padding:1px 4px">partial</span>' : '') +
      (d.carryDue > 0 ? ' <span style="font-size:9px;color:#b91c1c;font-weight:800">(+Rs.' + d.carryDue.toLocaleString() + ' carry)</span>' : '') + '</span>' +
      '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:700">Rs.' + Number(d.amount).toLocaleString() + '</span></div>';
  }).join('');
  
  document.getElementById('bulk-total-display').textContent = 'Rs.' + total.toLocaleString();
  document.getElementById('bulk-custom-amount').value = total;
  document.getElementById('bulk-waiver').value  = 0;
  document.getElementById('bulk-latefee').value = 0;
  document.getElementById('bulk-remark').value  = '';
  
  // Clear checkbox
  var moCheckbox = document.getElementById('bulk-manual-online');
  if (moCheckbox) moCheckbox.checked = false;

  updateBulkAmtPreview(total);
  document.getElementById('bulk-confirm-btn').onclick = confirmBulkPayment;
  openModal('bulk-pay-modal');
}

function openTransportMonthDeleteModal(sid, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu || !stu.transport) return;

  var tMonth = (stu.transport.months || []).find(function(m) { return m.monthIndex === monthIndex; });
  if (!tMonth || !tMonth.paymentId) { toast('No payment record found', 'error'); return; }

  var bulkGroupId = tMonth.bulkGroupId || null;
  var subText;

  if (bulkGroupId) {
    // Collect all monthIndices in this bulk group (transport + regular)
    var bMIs = [];
    (stu.transport.months || []).forEach(function(m) {
      if (m.bulkGroupId === bulkGroupId && bMIs.indexOf(m.monthIndex) === -1)
        bMIs.push(m.monthIndex);
    });
    (stu.entries || []).forEach(function(entry) {
      entry.months.forEach(function(m) {
        if (m.bulkGroupId === bulkGroupId && bMIs.indexOf(m.monthIndex) === -1)
          bMIs.push(m.monthIndex);
      });
    });
    var bNames = bMIs
      .sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
      .map(function(mi){ return MONTHS[mi]; }).join(', ');
    subText = '\u26a0 This was a bulk payment covering ' + bNames +
      '. Deleting will remove ALL ' + bMIs.length +
      ' months\u2019 payments for ' + (stu ? stu.name : 'this student') + '.';
  } else {
    subText = 'Delete transport payment for ' + MONTHS[monthIndex] +
      (stu ? ' \u2014 ' + stu.name : '') + '?';
  }

  document.getElementById('mdm-sub').textContent = subText;
  pendingMonthDelete = { sid: sid, monthIndex: monthIndex, isTransport: true };
  openModal('month-delete-modal');
}

function confirmTransportMonthDelete() {
  if (!pendingMonthDelete) return;
  var d   = pendingMonthDelete;
  var stu = feeStatusData.find(function(s) { return s.studentId === d.sid; });
  if (!stu || !stu.transport) return;

  var tMonth = (stu.transport.months || []).find(function(m) { return m.monthIndex === d.monthIndex; });
  if (!tMonth || !tMonth.paymentId) { toast('No payment record found', 'error'); return; }

  var btn = document.getElementById('mdm-confirm-btn');
  setLoading(btn, true);

  var bulkGroupId = tMonth.bulkGroupId || null;

  if (bulkGroupId) {
    getDeleteProtectionCode().then(function(code) {
      return apiGet(API_FEE_PAY + '/group/' + encodeURIComponent(bulkGroupId), true)
        .then(function(res) {
          var groupPayments = res.data || [];
          var allIds = groupPayments.map(function(p) { return p._id; });
          if (allIds.indexOf(tMonth.paymentId) === -1) allIds.push(tMonth.paymentId);
          return Promise.all(allIds.map(function(pid) {
            return apiDeleteFeePayment(API_FEE_PAY + '/' + pid, code);
          }));
        });
    })
      .then(function() {
        var bMIs = [];
        (stu.transport.months || []).forEach(function(m) {
          if (m.bulkGroupId === bulkGroupId && bMIs.indexOf(m.monthIndex) === -1)
            bMIs.push(m.monthIndex);
        });
        (stu.entries || []).forEach(function(entry) {
          entry.months.forEach(function(m) {
            if (m.bulkGroupId === bulkGroupId && bMIs.indexOf(m.monthIndex) === -1)
              bMIs.push(m.monthIndex);
          });
        });
        var bNames = bMIs
          .sort(function(a,b){ return sessionOrderOf(a)-sessionOrderOf(b); })
          .map(function(mi){ return SHORT_MONTHS[mi]; }).join(', ');
        toast('Bulk payment deleted \u2014 ' + bNames + ' reverted to unpaid');
        closeModal('month-delete-modal');
        pendingMonthDelete = null;
        return loadFeeStatus();
      })
      .catch(function(e) { toast(e.message, 'error'); })
      .finally(function() { setLoading(btn, false); btn.innerHTML = 'Yes, Delete All'; });
  } else {
    getDeleteProtectionCode().then(function(code) {
      return apiDeleteFeePayment(API_FEE_PAY + '/' + tMonth.paymentId, code);
    })
      .then(function() {
        toast(SHORT_MONTHS[d.monthIndex] + ' transport payment deleted \u2014 reverted to unpaid');
        closeModal('month-delete-modal');
        pendingMonthDelete = null;
        return loadFeeStatus();
      })
      .catch(function(e) { toast(e.message, 'error'); })
      .finally(function() { setLoading(btn, false); btn.innerHTML = 'Yes, Delete All'; });
  }
}

function openRegBulkPayModal() {
  currentBulkMode = 'regular';
  var keys = Object.keys(regBulkMap); if (!keys.length) return;
  var sorted = keys.slice().sort(function(a, b) {
    return sessionOrderOf(regBulkMap[a].monthIndex) - sessionOrderOf(regBulkMap[b].monthIndex);
  });
  var total = sorted.reduce(function(s, k) { return s + regBulkMap[k].totalDue; }, 0);
  var modal = document.getElementById('bulk-pay-modal');
  modal.querySelector('h3').textContent = 'Pay Multiple Months';
  modal.querySelector('.modal-sub').textContent = 'Review selected months. Amount distributed oldest-first across all fee heads.';
  
  document.getElementById('bulk-items-list').innerHTML = sorted.map(function(k) {
    var d = regBulkMap[k];
    return '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;font-size:12px">' +
      '<span style="font-weight:700">' + MONTHS[d.monthIndex] +
      ' <span style="color:var(--text3)">' + d.items.length + ' fee head' + (d.items.length !== 1 ? 's' : '') + '</span></span>' +
      '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:700">Rs.' + Number(d.totalDue).toLocaleString() + '</span></div>';
  }).join('');
  
  document.getElementById('bulk-total-display').textContent = 'Rs.' + total.toLocaleString();
  document.getElementById('bulk-custom-amount').value = total;
  document.getElementById('bulk-waiver').value  = 0;
  document.getElementById('bulk-latefee').value = 0;
  document.getElementById('bulk-remark').value  = '';
  
  // Clear checkbox
  var moCheckbox = document.getElementById('bulk-manual-online');
  if (moCheckbox) moCheckbox.checked = false;

  updateBulkAmtPreview(total);
  document.getElementById('bulk-confirm-btn').onclick = confirmRegBulkPayment;
  openModal('bulk-pay-modal');
}

function updateBulkAmtPreview(val) {
  var waiver   = Math.max(0, parseInt(document.getElementById('bulk-waiver').value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById('bulk-latefee').value) || 0);
  var total;
  if (currentBulkMode === 'regular') {
    var rk = Object.keys(regBulkMap);
    total = rk.reduce(function(s, k) { return s + regBulkMap[k].totalDue; }, 0);
  } else {
    var tk = Object.keys(bulkMap);
    total = bulkSelectionTotal(tk);
  }
  var adjBase = Math.max(0, total - waiver);
  var v   = parseInt(val) || 0;
  var paidTowardBase = Math.max(0, v - lateFeeV);
  var box = document.getElementById('bulk-preview');
  box.className = 'pay-preview';
  if (!v) { box.classList.remove('show'); return; }
  if (paidTowardBase < adjBase) {
    box.innerHTML = 'Rs.' + (adjBase - paidTowardBase).toLocaleString() + ' short \u2014 distributed as partials, oldest month first';
    box.classList.add('show', 'partial');
  } else if (paidTowardBase > adjBase) {
    box.innerHTML = 'Rs.' + (paidTowardBase - adjBase).toLocaleString() + ' extra \u2014 credited to next applicable month';
    box.classList.add('show', 'advance');
  } else {
    var cnt = currentBulkMode === 'regular' ? Object.keys(regBulkMap).length : Object.keys(bulkMap).length;
    box.innerHTML = 'Exact \u2014 all ' + cnt + ' item' + (cnt !== 1 ? 's' : '') + ' will be fully paid'
      + (waiver   ? ' (Rs.' + waiver.toLocaleString()   + ' waiver applied)' : '')
      + (lateFeeV ? ' + Rs.' + lateFeeV.toLocaleString() + ' late fee' : '');
    box.classList.add('show', 'full');
  }
}

function confirmBulkPayment() {
  var keys = Object.keys(bulkMap); if (!keys.length) return;
  var remark    = document.getElementById('bulk-remark').value.trim();
  var waiver    = Math.max(0, parseInt(document.getElementById('bulk-waiver').value)  || 0);
  var lateFeeV  = Math.max(0, parseInt(document.getElementById('bulk-latefee').value) || 0);
  var customAmt = parseInt(document.getElementById('bulk-custom-amount').value);
  var sid       = bulkStudentId;
  var session   = currentSession || document.getElementById('st-session').value;
  var sortedKeys = keys.slice().sort(function(a, b) { return sessionOrderOf(bulkMap[a].monthIndex) - sessionOrderOf(bulkMap[b].monthIndex); });

  var remainingWaiver = waiver;
  var distributedWaivers = sortedKeys.map(function(k) {
    var d = bulkMap[k];
    var base = d.baseAmount != null ? d.baseAmount : (d.amount || 0);
    var alloc = Math.min(remainingWaiver, base);
    remainingWaiver -= alloc;
    return alloc;
  });
  if (remainingWaiver > 0 && distributedWaivers.length > 0) distributedWaivers[0] += remainingWaiver;

  var adjAmounts = sortedKeys.map(function(k, idx) {
    var d = bulkMap[k];
    var wv = distributedWaivers[idx];
    var lf = (idx === sortedKeys.length - 1) ? lateFeeV : 0;
    return Math.max(0, d.amount - wv) + lf;
  });

  var isManualOnline = document.getElementById('bulk-manual-online').checked;
  var pSource = isManualOnline ? 'manual_online' : 'cash';

  var remaining = customAmt || adjAmounts.reduce(function(s, v) { return s + v; }, 0);
  var payments = sortedKeys.map(function(k, idx) {
    var d = bulkMap[k];
    var alloc = Math.min(remaining, adjAmounts[idx]);
    remaining -= alloc;
    return {
      type: d.type, feeHeadId: d.feeHeadId, routeId: d.routeId,
      monthIndex: d.monthIndex, amount: d.baseAmount,
      paidAmount:   alloc,
      waiverAmount: distributedWaivers[idx],
      lateFee:      idx === sortedKeys.length - 1 ? lateFeeV : 0,
      paymentSource: pSource,
      carryDueAtPayment:       d.carryDue    || 0,
      previousCreditAtPayment: d.carryCredit || 0
    };
  });

  if (remaining > 0 && payments.length > 0) payments[payments.length - 1].paidAmount += remaining;

  // ── GUARD: a waiver larger than what is actually payable is a typo. ──
  // The waiver now clears own fee first, then carried-forward dues; anything
  // beyond that has no effect, so warn rather than silently swallow it.
  var payableNow = adjAmounts.reduce(function(s2, v) { return s2 + v; }, 0);
  if (waiver > payableNow) {
    if (!confirm('Waiver Rs.' + waiver.toLocaleString('en-IN') +
        ' is more than the Rs.' + payableNow.toLocaleString('en-IN') + ' payable.' +
        '\n\nOnly Rs.' + payableNow.toLocaleString('en-IN') + ' will be waived; the rest has no effect.\n\nContinue?')) return;
  }

  // ── GUARD: collecting MORE than is due silently becomes advance credit. ──
  // This is how full-waiver months ended up with the full fee still collected.
  var totalDueNow = adjAmounts.reduce(function(s, v) { return s + v; }, 0);
  var payingNow   = customAmt || totalDueNow;
  var excessNow   = payingNow - totalDueNow;
  if (excessNow > 0) {
    var wMsg = 'You are collecting Rs.' + excessNow.toLocaleString('en-IN') +
               ' MORE than the Rs.' + totalDueNow.toLocaleString('en-IN') + ' due.\n\n';
    if (waiver > 0) {
      wMsg += '\u26a0 A waiver of Rs.' + waiver.toLocaleString('en-IN') +
              ' was applied, so the payable amount is lower.\n' +
              'Collecting the full fee anyway is usually a mistake.\n\n';
    }
    wMsg += 'Rs.' + excessNow.toLocaleString('en-IN') + ' will be stored as ADVANCE CREDIT.\n\nContinue?';
    if (!confirm(wMsg)) return;
  }

  var btn = document.getElementById('bulk-confirm-btn');
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true,studentId: sid, session: session, payments: payments, remark: remark || null, markedBy: getMarkedBy() }, true)
    .then(function() {
      var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
      var collected = payments.reduce(function(s, p) { return s + (p.paidAmount || 0); }, 0);
      var byMonthB = {}, monthOrderB = [];
      payments.forEach(function(p) {
        var mn = MONTHS[p.monthIndex];
        if (byMonthB[mn] == null) { byMonthB[mn] = 0; monthOrderB.push(mn); }
        byMonthB[mn] += p.paidAmount || 0;
      });
      var items = monthOrderB.map(function(mn) { return { month: mn, amount: byMonthB[mn] }; });
      var totalDueForBulk = bulkSelectionTotal(sortedKeys);
      closeModal('bulk-pay-modal');
      showReceipt({
        studentName: (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        fatherName: (stu && stu.fatherName) || '', session: session,
        total: collected, totalFeeDue: totalDueForBulk,
        totalWaiver: waiver, totalLateFee: lateFeeV,
        balance: collected - (Math.max(0, totalDueForBulk - waiver) + lateFeeV),
        paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception', remark: remark, items: items
      });
      clearBulkSelection();
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Confirm All'; });
}

function confirmRegBulkPayment() {
  var keys = Object.keys(regBulkMap); if (!keys.length) return;
  var remark    = document.getElementById('bulk-remark').value.trim();
  var waiver    = Math.max(0, parseInt(document.getElementById('bulk-waiver').value)  || 0);
  var lateFeeV  = Math.max(0, parseInt(document.getElementById('bulk-latefee').value) || 0);
  var customAmt = parseInt(document.getElementById('bulk-custom-amount').value);
  var sid       = regBulkStudentId;
  var session   = currentSession;

  var sorted = keys.slice().sort(function(a, b) { return sessionOrderOf(regBulkMap[a].monthIndex) - sessionOrderOf(regBulkMap[b].monthIndex); });
  var flatItems = [];
  sorted.forEach(function(k) { regBulkMap[k].items.forEach(function(item) { flatItems.push({ item: item, monthIndex: regBulkMap[k].monthIndex }); }); });

  var remainingWaiver = waiver;
  var distributedWaivers = flatItems.map(function(fi) {
    var base = fi.item.month.baseAmount != null ? fi.item.month.baseAmount : (fi.item.month.amount || 0);
    var alloc = Math.min(remainingWaiver, base);
    remainingWaiver -= alloc;
    return alloc;
  });
  if (remainingWaiver > 0 && distributedWaivers.length > 0) distributedWaivers[0] += remainingWaiver;

  var isManualOnline = document.getElementById('bulk-manual-online').checked;
  var pSource = isManualOnline ? 'manual_online' : 'cash';

  var totalItems = flatItems.length;
  var adjItemDues = flatItems.map(function(fi, idx) {
    var due = calcRemaining(fi.item.month);
    var wv  = distributedWaivers[idx];
    var lf  = (idx === totalItems - 1) ? lateFeeV : 0;
    return Math.max(0, due - wv) + lf;
  });

  var remaining = customAmt || adjItemDues.reduce(function(s, v) { return s + v; }, 0);
  var payments  = [];
  flatItems.forEach(function(fi, idx) {
    var alloc = Math.min(remaining, adjItemDues[idx]);
    remaining -= alloc;
    payments.push({
      type: 'regular', feeHeadId: fi.item.entry.feeHeadId, routeId: null,
      monthIndex: fi.monthIndex,
      amount: fi.item.month.baseAmount != null ? fi.item.month.baseAmount : (fi.item.month.amount || 1),
      paidAmount:   alloc,
      waiverAmount: distributedWaivers[idx],
      lateFee:      idx === totalItems - 1 ? lateFeeV : 0,
      paymentSource: pSource,
      carryDueAtPayment:       fi.item.month.previousDue    || fi.item.month.carryDue    || 0,
      previousCreditAtPayment: fi.item.month.previousCredit || fi.item.month.carryCredit || 0
    });
  });

  if (remaining > 0 && payments.length > 0) payments[payments.length - 1].paidAmount += remaining;

  var totalBulkDue = sorted.reduce(function(s, k) { return s + regBulkMap[k].totalDue; }, 0);
  var adjBulkDue = Math.max(0, totalBulkDue - waiver);
  var isBulkPartial = Math.max(0, (customAmt || adjBulkDue) - lateFeeV) < adjBulkDue;

  if (isBulkPartial) { payments = payments.filter(function(p) { return p.amount > 0; }); } 
  else { payments = payments.filter(function(p) { return p.paidAmount > 0 || (p.waiverAmount || 0) > 0; }); }

  var btn = document.getElementById('bulk-confirm-btn');
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true,studentId: sid, session: session, payments: payments, remark: remark || null, markedBy: getMarkedBy()}, true)
    .then(function() {
      var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
      var collected = payments.reduce(function(s, p) { return s + (p.paidAmount || 0); }, 0);
      var items = sorted.map(function(k) { return {label: MONTHS[regBulkMap[k].monthIndex], amount: regBulkMap[k].totalDue}; });
      
      closeModal('bulk-pay-modal');
      showReceipt({
        studentName: (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        fatherName: (stu && stu.fatherName) || '', session: session,
        total: collected, totalFeeDue: totalBulkDue,
        totalWaiver: waiver, totalLateFee: lateFeeV,
        balance: Math.max(0, collected - lateFeeV) - adjBulkDue,
        paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception', remark: remark, items: items
      });
      clearRegBulkSelection();
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Confirm All'; });
}

// ── PAY REMAINING BALANCE — settle leftover when partial months hide the Pay button ──
// The true base fee for a month. A carry-only row (money rolled over from an
// earlier month) has NO fee of its own, so its base is 0 - not 1.
// Never use `|| 1` here: 0 is falsy in JS, so it would silently invent a Rs.1
// fee that computeCarryChain then treats as real forever.
function carryBaseOf(m) {
  var b = (m.baseAmount != null) ? m.baseAmount : m.amount;
  return Number(b) || 0;
}

function gatherTrueRemaining(sid, type) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) return [];

  function trueRem(m) {
    if (m.isRecovered) return 0;
    if (m.isPaid && !m.isPartial) return 0;
    var base   = m.baseAmount != null ? m.baseAmount : (m.amount || 0);
    var effDue = m.effectiveDue != null ? m.effectiveDue : base;
    var lf     = m.lateFee || 0;
    if (m.isPartial) return Math.max(0, effDue + lf - (m.paidAmount || 0));
    return Math.max(0, effDue);
  }

  var items = [];
  if (type === 'reg') {
    (stu.entries || []).forEach(function(entry) {
      (entry.months || []).forEach(function(m) {
        var rem = trueRem(m);
        if (rem > 0) items.push({
          type: 'regular', feeHeadId: entry.feeHeadId, routeId: null,
          label: entry.feeHeadName, monthIndex: m.monthIndex,
          base: carryBaseOf(m), due: rem,
          paidAmount: (m.paidAmount || 0), hasPayment: !!m.paymentId,
          previousDue:    m.previousDue    || 0,
          previousCredit: m.previousCredit || 0
        });
      });
    });
  } else if (stu.transport && stu.transport.months) {
    stu.transport.months.forEach(function(m) {
      var rem = trueRem(m);
      if (rem > 0) items.push({
        type: 'transport', feeHeadId: null, routeId: stu.transport.routeId,
        label: 'Transport \u2014 ' + stu.transport.routeName, monthIndex: m.monthIndex,
        base: carryBaseOf(m), due: rem,
        paidAmount: (m.paidAmount || 0), hasPayment: !!m.paymentId,
        previousDue:    m.previousDue    || 0,
        previousCredit: m.previousCredit || 0
      });
    });
  }
  items.sort(function(a, b) { return sessionOrderOf(a.monthIndex) - sessionOrderOf(b.monthIndex); });
  return items;
}

function gatherPreviousDues(sid, type) {
  var currentOrder = sessionOrderOf(new Date().getMonth());
  return gatherTrueRemaining(sid, type).filter(function(i) {
    if (sessionOrderOf(i.monthIndex) < currentOrder) return true;
    return (i.paidAmount || 0) > 0 || i.hasPayment;
  });
}

// Auto-included dues = every outstanding month UP TO AND INCLUDING the current month
// (Apr, May, Jun in June). Locked into the checkout panel — no checkbox.
function gatherAutoDues(sid, type) {
  var currentOrder = sessionOrderOf(new Date().getMonth());
  return gatherTrueRemaining(sid, type).filter(function(i) {
    return sessionOrderOf(i.monthIndex) <= currentOrder;
  });
}

// Ticked FUTURE months — checkboxes now live only on future rows.
function gatherTickedFuture(sid, type) {
  var out = [];
  if (type === 'reg') {
    if (regBulkStudentId !== sid) return out;
    Object.keys(regBulkMap).forEach(function(key) {
      out.push({ monthIndex: regBulkMap[key].monthIndex, due: regBulkMap[key].totalDue });
    });
  } else {
    if (bulkStudentId !== sid) return out;
    Object.keys(bulkMap).forEach(function(k) {
      out.push({ monthIndex: bulkMap[k].monthIndex, due: (bulkMap[k].amount || 0) });
    });
  }
  return out;
}

// Distinct FUTURE months still owing — for the "Select all upcoming" button label.
function countFutureDueMonths(sid, type) {
  var currentOrder = sessionOrderOf(new Date().getMonth());
  var seen = {};
  gatherTrueRemaining(sid, type).forEach(function(i) {
    if (sessionOrderOf(i.monthIndex) > currentOrder) seen[i.monthIndex] = true;
  });
  return Object.keys(seen).length;
}

// Pay Now in AUTO mode → settle the previous dues oldest-first.
// Pays only what's given; any shortfall stays due (can be paid later in parts).
function submitPreviousDues(sid, type) {
  var pfx = type === 'reg' ? 'reg' : 'trn';
  var items = gatherPreviousDues(sid, type);
  if (!items.length) { toast('No previous dues to pay', 'info'); return; }

  var remark   = document.getElementById(pfx + '-remark-' + sid).value.trim();
  var waiver   = Math.max(0, parseInt(document.getElementById(pfx + '-waiver-' + sid).value)  || 0);
  var lateFeeV = Math.max(0, parseInt(document.getElementById(pfx + '-latefee-' + sid).value) || 0);
  var amtRaw   = document.getElementById(pfx + '-amount-' + sid).value;
  var isManualOnline = document.getElementById(pfx + '-manual-online-' + sid).checked;
  var pSource  = isManualOnline ? 'manual_online' : 'cash';

  var total = items.reduce(function(s, i) { return s + i.due; }, 0);

  // waiver oldest-first
  var remW = waiver;
  var wAlloc = items.map(function(i) { var a = Math.min(remW, i.due); remW -= a; return a; });
  if (remW > 0 && wAlloc.length) wAlloc[wAlloc.length - 1] += remW;

  // each month's payable (late fee lands on the last item)
  var adjDues = items.map(function(i, idx) {
    var lf = (idx === items.length - 1) ? lateFeeV : 0;
    return Math.max(0, i.due - wAlloc[idx]) + lf;
  });
  var netPayable = adjDues.reduce(function(s, v) { return s + v; }, 0);

  var paidAmt = parseInt(amtRaw);
  if (amtRaw === '' || isNaN(paidAmt)) paidAmt = netPayable;

  // distribute oldest-first, capped at each month's own due (never overpays a month)
  var remaining = paidAmt;
  var payments = items.map(function(i, idx) {
    var alloc = Math.min(remaining, adjDues[idx]);
    remaining -= alloc;
    return {
      type: i.type, feeHeadId: i.feeHeadId, routeId: i.routeId,
      monthIndex: i.monthIndex, amount: i.base,
      paidAmount: alloc, waiverAmount: wAlloc[idx],
      lateFee: idx === items.length - 1 ? lateFeeV : 0,
      paymentSource: pSource,
      carryDueAtPayment:       i.previousDue    || 0,
      previousCreditAtPayment: i.previousCredit || 0
    };
  });
  if (remaining > 0 && payments.length) payments[payments.length - 1].paidAmount += remaining;

  // keep only months that actually got money or a waiver — the rest stay untouched (still due)
  payments = payments.filter(function(p) { return (p.paidAmount || 0) > 0 || (p.waiverAmount || 0) > 0; });
  if (!payments.length) { toast('Enter an amount to pay', 'error'); return; }

  var btn = document.getElementById(pfx + '-confirm-btn-' + sid);
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true,
    studentId: sid, session: currentSession,
    payments: payments, remark: remark || null, markedBy: getMarkedBy()
  }, true)
    .then(function() {
      var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
      var collected = payments.reduce(function(s, p) { return s + (p.paidAmount || 0); }, 0);
      var rItems = items.map(function(i) {
        return { label: i.label + ' \u2014 ' + SHORT_MONTHS[i.monthIndex], amount: i.due };
      });
      showReceipt({
        studentName: (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        fatherName: (stu && stu.fatherName) || '', session: currentSession,
        total: collected, totalFeeDue: total, totalWaiver: waiver, totalLateFee: lateFeeV,
        balance: collected - netPayable,
        paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception',
        remark: remark, items: rItems,
        receiptType: type === 'reg' ? 'Previous Dues Receipt' : 'Transport Previous Dues Receipt'
      });
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Pay Now'; });
}

function payArrearsModal(sid, type, targetMonthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) return;

  var shortfall = 0;
  var baseAmt = 0;
  var fhName = '';
  var feeHeadId = null;
  var routeId = null;
  var carryDue = 0;
  var carryCr = 0;
  var paidAmt = 0;

  if (type === 'reg') {
    (stu.entries || []).forEach(function(entry) {
      var m = entry.months.find(function(mo) { return mo.monthIndex === targetMonthIndex; });
      if (m) {
        var mBase = m.baseAmount != null ? m.baseAmount : (m.amount || 0);
        var mEff = m.effectiveDue != null ? m.effectiveDue : mBase;
        var mLf = m.lateFee || 0;
        var mShortfall = Math.max(0, mEff + mLf - (m.paidAmount || 0));
        if (mShortfall > 0) {
          shortfall += mShortfall;
          baseAmt += mBase;
          paidAmt += (m.paidAmount || 0);
          carryDue += (m.previousDue || 0);
          carryCr += (m.previousCredit || 0);
          fhName = entry.feeHeadName;
          feeHeadId = entry.feeHeadId;
        }
      }
    });
  } else {
     if (stu.transport && stu.transport.months) {
      var m = stu.transport.months.find(function(mo) { return mo.monthIndex === targetMonthIndex; });
      if (m) {
        var mBase = m.baseAmount != null ? m.baseAmount : (m.amount || 0);
        var mEff = m.effectiveDue != null ? m.effectiveDue : mBase;
        var mLf = m.lateFee || 0;
        var mShortfall = Math.max(0, mEff + mLf - (m.paidAmount || 0));
        if (mShortfall > 0) {
          shortfall += mShortfall;
          baseAmt += mBase;
          paidAmt += (m.paidAmount || 0);
          carryDue += (m.previousDue || 0);
          carryCr += (m.previousCredit || 0);
          fhName = 'Transport — ' + stu.transport.routeName;
          routeId = stu.transport.routeId;
        }
      }
    }
  }

  if (shortfall <= 0) { toast('No arrears for this month', 'info'); return; }

  // Register this specific arrears payment into PAY_REG so openSinglePay handles it cleanly
  var k = regPay({
    studentId: sid,
    feeHeadId: feeHeadId,
    routeId: routeId,
    monthIndex: targetMonthIndex,
    amount: shortfall,        // Exactly the remaining due (e.g. 800)
    baseAmount: baseAmt,
    type: type === 'reg' ? 'regular' : 'transport',
    session: currentSession,
    name: stu.name,
    fhName: fhName,
    carryDue: carryDue,
    carryCredit: carryCr,
    waiverAmount: 0,
    lateFee: 0,
    paidAmount: paidAmt,
    isPartial: true,
    isArrears: true
  });

  // This opens the main single-pay modal which contains Waiver, Late Fee, and Remark fields!
  openSinglePay(k);
}

function payRemainingBalance(sid, type) {
  var items = gatherTrueRemaining(sid, type);
  if (!items.length) { toast('Nothing left to pay', 'info'); return; }
  var total = items.reduce(function(s, i) { return s + i.due; }, 0);
  var stu   = feeStatusData.find(function(s) { return s.studentId === sid; });

  window._payRemCtx = { sid: sid, type: type, items: items, total: total };
  document.getElementById('prm-title').textContent =
    (type === 'reg' ? 'Pay Remaining Regular Balance' : 'Pay Remaining Transport Balance');
  document.getElementById('prm-sub').textContent =
    (stu ? stu.name + ' \u2014 ' : '') + 'Settles the leftover across unpaid months. Paid months stay untouched.';
  document.getElementById('prm-items').innerHTML = items.map(function(i) {
    return '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;font-size:12px">' +
      '<span style="font-weight:700">' + escH(i.label) + ' <span style="color:var(--text3)">' + SHORT_MONTHS[i.monthIndex] + '</span></span>' +
      '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:700">Rs.' + Number(i.due).toLocaleString() + '</span></div>';
  }).join('');
  document.getElementById('prm-total-display').textContent = 'Rs.' + total.toLocaleString();
  document.getElementById('prm-amount').value = total;
  document.getElementById('prm-remark').value = '';
  var mo = document.getElementById('prm-manual-online'); if (mo) mo.checked = false;
  updateRemainingPreview();
  openModal('pay-remaining-modal');
}

function updateRemainingPreview() {
  var ctx = window._payRemCtx; if (!ctx) return;
  var paid = parseInt(document.getElementById('prm-amount').value) || 0;
  var box  = document.getElementById('prm-preview');
  box.className = 'pay-preview';
  if (!paid) { box.classList.remove('show'); return; }
  if (paid < ctx.total) {
    box.innerHTML = '&#9888; Partial \u2014 Rs.' + (ctx.total - paid).toLocaleString() + ' will still remain';
    box.classList.add('show', 'partial');
  } else if (paid > ctx.total) {
    box.innerHTML = '&#10003; Full + Rs.' + (paid - ctx.total).toLocaleString() + ' advance (credited forward)';
    box.classList.add('show', 'advance');
  } else {
    box.innerHTML = '&#10003; Exact \u2014 clears the entire remaining balance';
    box.classList.add('show', 'full');
  }
}

function confirmPayRemaining() {
  var ctx = window._payRemCtx; if (!ctx) return;
  var paidAmt = parseInt(document.getElementById('prm-amount').value) || ctx.total;
  var remark  = document.getElementById('prm-remark').value.trim();
  var isManualOnline = document.getElementById('prm-manual-online').checked;
  var pSource = isManualOnline ? 'manual_online' : 'cash';

  // Oldest-first, top each month up to its OWN base (never overpays a month)
  var remaining = paidAmt;
  var payments = ctx.items.map(function(i) {
    var alloc = Math.min(remaining, i.due);
    remaining -= alloc;
    return {
      type: i.type, feeHeadId: i.feeHeadId, routeId: i.routeId,
      monthIndex: i.monthIndex, amount: i.base, paidAmount: alloc, paymentSource: pSource,
      carryDueAtPayment:       i.previousDue    || 0,
      previousCreditAtPayment: i.previousCredit || 0
    };
  }).filter(function(p) { return p.paidAmount > 0; });

  if (remaining > 0 && payments.length > 0) payments[payments.length - 1].paidAmount += remaining;
  if (!payments.length) { toast('Enter an amount to pay', 'error'); return; }

  var btn = document.getElementById('prm-confirm-btn');
  setLoading(btn, true);

  apiPost(API_FEE_PAY_BULK, { allowAdvance: true, studentId: ctx.sid, session: currentSession, payments: payments, remark: remark || null, markedBy: getMarkedBy() }, true)
    .then(function() {
      var stu = feeStatusData.find(function(s) { return s.studentId === ctx.sid; });
      var collected = payments.reduce(function(s, p) { return s + (p.paidAmount || 0); }, 0);
      var rItems = payments.map(function(p) {
        var match = ctx.items.find(function(i) {
          return i.monthIndex === p.monthIndex && i.feeHeadId === p.feeHeadId && i.routeId === p.routeId;
        });
        var lbl = match ? match.label : (ctx.type === 'reg' ? 'Fee' : 'Transport');
        return { label: lbl + ' \u2014 ' + SHORT_MONTHS[p.monthIndex], amount: p.paidAmount };
      });
      closeModal('pay-remaining-modal');
      showReceipt({
        studentName: (stu && stu.name) || '', className: (stu && stu.class && stu.class.className) || '',
        fatherName: (stu && stu.fatherName) || '', session: currentSession,
        total: collected, totalFeeDue: ctx.total, totalWaiver: 0, totalLateFee: 0,
        balance: collected - ctx.total,
        paymentMode: isManualOnline ? 'Online \u2014 Desk' : 'Cash \u2014 Reception',
        remark: remark, items: rItems,
        receiptType: ctx.isArrears 
          ? (ctx.type === 'reg' ? 'Arrears Clearance Receipt — ' + MONTHS[ctx.items[0].monthIndex] : 'Transport Arrears Receipt — ' + MONTHS[ctx.items[0].monthIndex])
          : (ctx.type === 'reg' ? 'Remaining Balance Receipt' : 'Transport Remaining Balance Receipt')
      });
      window._payRemCtx = null;
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Pay Remaining'; });
}

function showReceipt(data) {
  lastReceiptData = data;

  // Normalise items: rich format uses .feeHead + .paid; simple uses .label + .amount
  var _rawItems = (data.items || []).map(function(i) {
    var lbl = i.label != null ? i.label : (i.month != null ? i.month : (i.feeHead || '-'));
    var amt = i.amount != null ? i.amount : (i.paid != null ? i.paid : 0);
    return { label: lbl, amount: amt };
  });
  var _grouped = {}, _groupOrder = [];
  _rawItems.forEach(function(di) {
    if (_grouped[di.label] == null) { _grouped[di.label] = 0; _groupOrder.push(di.label); }
    _grouped[di.label] += di.amount;
  });
  var displayItems = _groupOrder.map(function(lbl) {
    return { label: lbl, amount: _grouped[lbl] };
  });

  document.getElementById('rc-amount').textContent  = 'Rs.' + Number(data.total || 0).toLocaleString();
  document.getElementById('rc-date').textContent    = new Date().toLocaleString('en-IN');
  document.getElementById('rc-student').textContent = data.studentName || '-';
  document.getElementById('rc-class').textContent   = data.className  || '';
  document.getElementById('rc-session').textContent = data.session    || '';
  document.getElementById('rc-total').textContent   = 'Rs.' + Number(data.total || 0).toLocaleString();

  // Father name row
  var fatherRow = document.getElementById('rc-father-row');
  if (fatherRow) {
    if (data.fatherName) {
      document.getElementById('rc-father').textContent = data.fatherName;
      fatherRow.style.display = '';
    } else {
      fatherRow.style.display = 'none';
    }
  }

  // Items list (using normalised display items — never NaN)
  document.getElementById('rc-items').innerHTML = displayItems.map(function(i) {
    return '<div class="receipt-row">' +
      '<span style="color:var(--text2)">' + escH(i.label) + '</span>' +
      '<span style="font-family:\'JetBrains Mono\',monospace;font-weight:700">Rs.' +
      Number(i.amount || 0).toLocaleString() + '</span></div>';
  }).join('');

  // Balance row
  var balanceRow = document.getElementById('rc-balance-row');
  if (balanceRow) {
    if (data.balance != null) {
      var balLabel = document.getElementById('rc-balance-label');
      var balVal   = document.getElementById('rc-balance');
      if (data.balance > 0) {
        balLabel.textContent = 'Advance (next month)';
        balVal.textContent   = 'Rs.' + Math.round(data.balance).toLocaleString();
        balVal.style.color   = 'var(--green)';
      } else if (data.balance < 0) {
        balLabel.textContent = 'Carried Forward';
        balVal.textContent   = 'Rs.' + Math.round(Math.abs(data.balance)).toLocaleString();
        balVal.style.color   = 'var(--red)';
      } else {
        balLabel.textContent = 'Balance';
        balVal.textContent   = 'Fully Settled';
        balVal.style.color   = 'var(--text2)';
      }
      balanceRow.style.display = '';
    } else {
      balanceRow.style.display = 'none';
    }
  }

  // Payment mode
  var modeRow = document.getElementById('rc-mode-row');
  if (modeRow) {
    document.getElementById('rc-mode').textContent = data.paymentMode || 'Cash \u2014 Reception';
    modeRow.style.display = '';
  }

  // Remark
  var remRow = document.getElementById('rc-remark-row');
  if (data.remark) {
    document.getElementById('rc-remark').textContent = data.remark;
    remRow.style.display = '';
  } else {
    remRow.style.display = 'none';
  }

  openModal('receipt-modal');
}

function printReceipt() {
  if (!lastReceiptData) return;
  var d   = lastReceiptData;
  var stu = feeStatusData.find(function(s) { return s.studentId === (d.studentId || ''); });
  printDetailedReceipt({
    studentName:  d.studentName,
    className:    d.className,
    rollNo:       d.rollNo  || (stu && stu.rollNo)  || '',
    fatherName:   d.fatherName || (stu && stu.fatherName) || '',
    phone:        d.phone   || (stu && stu.phone)   || '',
    session:      d.session,
    total:        d.total,
    totalBase:    d.totalBase,
    totalCarry:   d.totalCarry,
    totalCredit:  d.totalCredit,
    totalWaiver:  d.totalWaiver,
    totalLateFee: d.totalLateFee,
    totalFeeDue:  d.totalFeeDue,
    balance:      d.balance,
    paymentMode:  d.paymentMode || 'Cash \u2014 Reception',
    remark:       d.remark,
    items:        d.items,
    paidAt:       d.paidAt || new Date(),
    receiptType:  d.receiptType || 'Fee Receipt'
  });
}



function openEditPay(pid, amount, label, remark) {
  document.getElementById('epm-id').value         = pid;
  document.getElementById('epm-sub').textContent  = label;
  document.getElementById('epm-amount').value     = amount;
  document.getElementById('epm-remark').value     = remark || '';
  openModal('edit-pay-modal');
}

function saveEditPayment() {
  var id     = document.getElementById('epm-id').value;
  var amount = parseInt(document.getElementById('epm-amount').value) || 0;
  var remark = document.getElementById('epm-remark').value.trim();
  if (amount < 1) { toast('Enter valid amount', 'error'); return; }
  var btn = document.getElementById('epm-save-btn');
  setLoading(btn, true);
  getDeleteProtectionCode().then(function(code) {
    return apiPutFeePayment(API_FEE_PAY + '/' + id, {amount: amount, remark: remark}, code);
  })
    .then(function() { toast('Payment updated'); closeModal('edit-pay-modal'); return loadFeeStatus(); })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save'; });
}

function openDelPay(pid, label) {
  document.getElementById('dpm-id').value        = pid;
  document.getElementById('dpm-sub').textContent = 'Delete payment for: ' + label + '?';
  openModal('del-pay-modal');
}

function confirmDeletePayment() {
  var id  = document.getElementById('dpm-id').value;
  var btn = document.getElementById('dpm-confirm-btn');
  setLoading(btn, true);
  getDeleteProtectionCode().then(function(code) {
    return apiDeleteFeePayment(API_FEE_PAY + '/' + id, code);
  })
    .then(function() { toast('Payment deleted'); closeModal('del-pay-modal'); return loadFeeStatus(); })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Yes, Delete'; });
}

function quickAssignTransport(sid, rid, session) {
  withCode(function(code) { return apiPost(API_TRANSPORT_ASSIGN, withCodeBody({studentId: sid, routeId: rid || null, session: session}, code), true); })
    .then(function() { toast(rid ? 'Transport assigned' : 'Transport removed'); })
    .catch(function(e) { toast(e.message, 'error'); })
    .then(function() { return loadFeeStatus(); });   // also after a refusal: the box shows the real route again
}

function populateClassDropdowns() {
  var d4 = document.getElementById('st-class');
  if (d4) {
    d4.innerHTML = '<option value="">All Classes</option>' + classes.map(function(c) {
      return '<option value="' + c._id + '">' + escH(c.className) + '</option>';
    }).join('');
  }
  var am = document.getElementById('am-class');
  if (am) {
    am.innerHTML = '<option value="">All Classes</option>' + classes.map(function(c) {
      return '<option value="' + c._id + '">' + escH(c.className) + '</option>';
    }).join('');
  }
}

function openModal(id)  { document.getElementById(id).classList.add('show');    document.body.style.overflow = 'hidden'; }
function closeModal(id) { document.getElementById(id).classList.remove('show'); document.body.style.overflow = ''; }

document.querySelectorAll('.modal-overlay').forEach(function(el) {
  el.addEventListener('click', function(e) { if (e.target === this) closeModal(this.id); });
});

function setLoading(btn, on) { btn.disabled = on; if (on) btn.innerHTML = '...'; }

function escH(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A text inside onclick="f('...')". An apostrophe (O'Neil) ended the JavaScript text and the button did nothing.
function escA(s) {
  return escH(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' '));
}

/* ─── Professional PDF Receipt ─────────────────────────────────── */
function numberToWords(num) {
  var ones = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine',
    'Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen',
    'Seventeen','Eighteen','Nineteen'];
  var tens = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  if (!num || num === 0) return 'Zero Rupees';
  function cvt(n) {
    if (n < 20)      return ones[n];
    if (n < 100)     return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    if (n < 1000)    return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + cvt(n % 100) : '');
    if (n < 100000)  return cvt(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + cvt(n % 1000) : '');
    if (n < 10000000)return cvt(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 ? ' ' + cvt(n % 100000) : '');
    return cvt(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 ? ' ' + cvt(n % 10000000) : '');
  }
  return 'Rupees ' + cvt(Math.floor(num));
}






function printMonthRowReceipt(sid, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) return;

  var rawItems = [];
  (stu.entries || []).forEach(function(entry) {
    var m = entry.months.find(function(mo) { return mo.monthIndex === monthIndex; });
    if (m && m.paymentId) rawItems.push({ entry: entry, month: m });
  });

  if (!rawItems.length) { toast('No payment record found for this month', 'error'); return; }

  // Only treat this as a bulk (multi-month) receipt when EVERY paid head of this
  // month belongs to the same bulk group. If heads were paid separately (mixed or
  // null bulkGroupId), a single head's group would drop the other heads — so fall
  // through to the full all-heads month receipt instead.
  var firstBulkId = rawItems[0].month.bulkGroupId;
  var allSameBulk = firstBulkId && rawItems.every(function(i) { return i.month.bulkGroupId === firstBulkId; });
  if (allSameBulk) {
    var bulkGroupId = firstBulkId;
    // Open immediately to bypass popup blocker
    var printWin = window.open('', '_blank', 'width=490,height=780');
    if (!printWin) { toast('Please allow popups to print', 'error'); return; }
    printWin.document.write('<div style="font-family:sans-serif;text-align:center;padding:40px;color:#666;">Loading receipt...</div>');

    apiGet(API_FEE_PAY + '/group/' + encodeURIComponent(bulkGroupId), true)
      .then(function(res) {
        var groupPayments = res.data || [];
        _buildAndPrintGroupReceipt(stu, groupPayments, bulkGroupId, printWin);
      })
      .catch(function() {
        printWin.close(); toast('Error loading bulk data', 'error');
      });
    return;
  }
  _buildAndPrintSingleMonthReceipt(stu, rawItems, monthIndex, null);
}

function _buildAndPrintSingleMonthReceipt(stu, rawItems, monthIndex, printWin) {
  var paidAt  = rawItems[0].month.paidAt ? new Date(rawItems[0].month.paidAt) : new Date();
  var remark  = rawItems[0].month.remark || '';
  
  var payMode = rawItems[0].month.paymentSource === 'online' ? 'Online \u2014 App' 
              : rawItems[0].month.paymentSource === 'manual_online' ? 'Online \u2014 Desk' 
              : 'Cash \u2014 Reception';

  var receiptItems = [];
  var totalBase = 0, totalCarry = 0, totalCredit = 0;
  var totalWaiver = 0, totalLateFee = 0, totalDue = 0, totalPaid = 0;

  rawItems.forEach(function(i) {
    var m       = i.month;
    var base    = m.baseAmount   != null ? m.baseAmount   : (m.amount || 0);
    var adjBase = m.adjustedBase != null ? m.adjustedBase : base;
    var effDue  = m.effectiveDue != null ? m.effectiveDue : adjBase;
    var credit  = m.previousCredit || 0;
    var carry   = Math.max(0, Math.round(effDue + credit - adjBase));
    var waiver  = m.waiverAmount   || 0;
    var lateFee = m.lateFee        || 0;
    var paidAmt = m.paidAmount     || 0;

    totalBase    += base;
    totalCarry   += carry;
    totalCredit  += credit;
    totalWaiver  += waiver;
    totalLateFee += lateFee;
    totalDue     += effDue + lateFee;
    totalPaid    += paidAmt;

    receiptItems.push({
      feeHead:      i.entry.feeHeadName, month: MONTHS[monthIndex], base: base, waiver: waiver, carry: carry, credit: credit, lateFee: lateFee, effectiveDue: effDue + lateFee, paid: paidAmt, isPaid: m.isPaid && !m.isPartial, isPartial: m.isPartial
    });
  });

  printDetailedReceipt({
    studentName:  stu.name, className: (stu.class && stu.class.className) || '', rollNo: stu.rollNo || '', fatherName: stu.fatherName || '', phone: stu.phone || '', session: currentSession, total: totalPaid, totalBase: totalBase, totalCarry: totalCarry, totalCredit: totalCredit, totalWaiver: totalWaiver, totalLateFee: totalLateFee, totalFeeDue: totalDue, balance: totalPaid - totalDue, paymentMode: payMode, remark: remark, items: receiptItems, paidAt: paidAt, receiptType: 'Monthly Fee Receipt \u2014 ' + MONTHS[monthIndex]
  }, printWin);
}

function _buildAndPrintGroupReceipt(stu, groupPayments, bulkGroupId, printWin) {
  var monthGroups = {};
  groupPayments.forEach(function(p) {
    var mi = p.monthIndex;
    if (!monthGroups[mi]) monthGroups[mi] = [];
    monthGroups[mi].push(p);
  });

  var sortedMonthIndices = Object.keys(monthGroups).map(Number).sort(function(a, b) { return sessionOrderOf(a) - sessionOrderOf(b); });

  var receiptItems = [];
  var totalBase = 0, totalCarry = 0, totalCredit = 0;
  var totalWaiver = 0, totalLateFee = 0, totalDue = 0, totalPaid = 0;

  var paidAt  = new Date(groupPayments[0].paidAt || Date.now());
  var remark  = groupPayments[0].remark || '';
  
  var payMode = groupPayments[0].paymentSource === 'online' ? 'Online \u2014 App' 
              : groupPayments[0].paymentSource === 'manual_online' ? 'Online \u2014 Desk' 
              : 'Cash \u2014 Reception';

  var stuData = feeStatusData.find(function(s) { return s.studentId === stu.studentId; });

  var earliestMi = sortedMonthIndices[0];

  sortedMonthIndices.forEach(function(mi) {
    var isEarliest = (mi === earliestMi);
    var payments = monthGroups[mi];
    payments.forEach(function(p) {
      var mData = null;
      var fhName = 'Fee';

      if (p.type === 'transport' && stuData && stuData.transport) {
        fhName = 'Transport Fee';
        mData = (stuData.transport.months || []).find(function(m) { return m.monthIndex === mi; });
      } else if (p.feeHeadId && stuData) {
        var entry = (stuData.entries || []).find(function(e) { return String(e.feeHeadId) === String(p.feeHeadId); });
        if (entry) {
          fhName = entry.feeHeadName;
          mData = (entry.months || []).find(function(m) { return m.monthIndex === mi; });
        }
      }

            var base    = mData && mData.baseAmount != null ? mData.baseAmount : (p.amount || 0);
      var waiver  = mData ? (mData.waiverAmount || 0) : (p.waiverAmount || 0);
      var lateFee = mData ? (mData.lateFee || 0) : (p.lateFee || 0);

      // Only count what was paid under THIS bulk group — not the record's
      // current running total, which may include a later top-up made under
      // a different bulkGroupId on a different date.
      var paidAmt = 0;
      if (p.history && p.history.length) {
        p.history.forEach(function(h) {
          if (h.bulkGroupId === bulkGroupId) paidAmt += (h.paidAmount || 0);
        });
      } else {
        paidAmt = p.paidAmount || 0;
      }

      var rawCredit = mData ? (mData.previousCredit || 0) : 0;
      var rawCarry  = mData && mData.previousDue != null ? mData.previousDue : (mData ? (mData.carryDue || 0) : 0);
      var credit = isEarliest ? rawCredit : 0;
      var carry  = isEarliest ? rawCarry  : 0;

      var adjBase = Math.max(0, base - waiver);
      var lineEffDue = Math.max(0, adjBase - credit + carry + lateFee);

      totalBase    += base;
      totalCarry   += carry;
      totalCredit  += credit;
      totalWaiver  += waiver;
      totalLateFee += lateFee;
      totalPaid    += paidAmt;

      receiptItems.push({
        feeHead: fhName, month: MONTHS[mi], base: base, waiver: waiver, carry: carry, credit: credit, lateFee: lateFee, effectiveDue: lineEffDue, paid: paidAmt, isPaid: mData ? (mData.isPaid && !mData.isPartial) : (p.isPaid && p.paymentStatus !== 'partial'), isPartial: mData ? mData.isPartial : (p.paymentStatus === 'partial')
      });
    });
  });

  var totalFeeDue = Math.max(0, totalBase - totalWaiver) - totalCredit + totalCarry + totalLateFee;

  var monthNames = sortedMonthIndices.map(function(mi) { return SHORT_MONTHS[mi]; }).join(', ');

  printDetailedReceipt({
    studentName: stu.name, className: (stu.class && stu.class.className) || '', rollNo: stu.rollNo || '', fatherName: stu.fatherName || '', phone: stu.phone || '', session: currentSession, total: totalPaid, totalBase: totalBase, totalCarry: totalCarry, totalCredit: totalCredit, totalWaiver: totalWaiver, totalLateFee: totalLateFee, totalFeeDue: totalFeeDue, balance: totalPaid - totalFeeDue, paymentMode: payMode, remark: remark, items: receiptItems, paidAt: paidAt, receiptType: 'Multi-Month Fee Receipt \u2014 ' + monthNames
  }, printWin);
}

function printTransportMonthReceipt(sid, monthIndex) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu || !stu.transport) return;

  var tMonths  = stu.transport.months || [];
  var tMonth   = tMonths.find(function(m) { return m.monthIndex === monthIndex; });
  if (!tMonth || !tMonth.paymentId) { toast('No payment record found', 'error'); return; }

  var bulkGroupId = tMonth.bulkGroupId;
  if (bulkGroupId) {
    var printWin = window.open('', '_blank', 'width=490,height=780');
    if (!printWin) { toast('Please allow popups to print', 'error'); return; }
    printWin.document.write('<div style="font-family:sans-serif;text-align:center;padding:40px;color:#666;">Loading receipt...</div>');

    apiGet(API_FEE_PAY + '/group/' + encodeURIComponent(bulkGroupId), true)
      .then(function(res) {
        var groupPayments = res.data || [];
        _buildAndPrintGroupReceipt(stu, groupPayments, bulkGroupId, printWin);
      })
      .catch(function() {
         printWin.close(); toast('Error loading bulk data', 'error');
      });
    return;
  }
  _printSingleTransportReceipt(stu, tMonth, monthIndex, null);
}

function _printSingleTransportReceipt(stu, tMonth, monthIndex, printWin) {
  var routeName   = (stu.transport && stu.transport.routeName) || 'Transport';
  var session     = currentSession;
  var paidAt      = tMonth.paidAt ? new Date(tMonth.paidAt) : new Date();
  var paySource   = tMonth.paymentSource || 'cash';
  
  var payMode = paySource === 'online' ? 'Online \u2014 App' 
              : paySource === 'manual_online' ? 'Online \u2014 Desk' 
              : 'Cash \u2014 Reception';

  var paidAmount  = tMonth.paidAmount || 0;
  var base    = tMonth.baseAmount != null ? tMonth.baseAmount : paidAmount;
  var waiver  = tMonth.waiverAmount  || 0;
  var lateFee = tMonth.lateFee       || 0;
  var credit  = tMonth.previousCredit || 0;
  var adjBase = Math.max(0, base - waiver);
  var effDue  = tMonth.effectiveDue != null ? tMonth.effectiveDue : adjBase;
  var carry   = Math.max(0, Math.round(effDue + credit - adjBase));

  var richItem = {
    feeHead: 'Transport Fee — ' + routeName, month: MONTHS[monthIndex], base: base, waiver: waiver, carry: carry, credit: credit, lateFee: lateFee, effectiveDue: effDue + lateFee, paid: paidAmount, isPaid: tMonth.isPaid && !tMonth.isPartial, isPartial: tMonth.isPartial || false
  };

  printDetailedReceipt({
    studentName: stu.name, className: (stu.class && stu.class.className) || '', rollNo: stu.rollNo || '', fatherName: stu.fatherName || '', phone: stu.phone || '', session: session, total: paidAmount, totalBase: base, totalCarry: carry, totalCredit: credit, totalWaiver: waiver, totalLateFee: lateFee, totalFeeDue: effDue + lateFee, balance: paidAmount - (effDue + lateFee), paymentMode: payMode, remark: tMonth.remark || '', items: [richItem], paidAt: paidAt, receiptType: 'Transport Fee Receipt — ' + MONTHS[monthIndex]
  }, printWin);
}

var toastTimer;
function toast(msg, type) {
  type = type || 'success';
  var t = document.getElementById('fm-toast');
  t.textContent = msg;
  t.className = 'fm-toast ' + type + ' show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function() { t.classList.remove('show'); }, 3000);
}

async function exportBusRosterExcel() {
  var d = window._busRosterData;
  if (!d) return;
  var route        = d.route    || {};
  var bus          = d.bus      || {};
  var students     = d.students || [];
  var isUnassigned = d.isUnassigned;

  var title = isUnassigned
    ? 'Unassigned Students — ' + (route.name || '')
    : 'Bus Roster — ' + (bus.busNumber || 'No Bus No.');

  var workbook  = new ExcelJS.Workbook();
  workbook.creator = 'Hello School';
  workbook.created = new Date();

  var sheetName = (isUnassigned ? 'Unassigned' : (bus.busNumber || 'Roster')).slice(0, 31);
  var ws = workbook.addWorksheet(sheetName);

  ws.columns = [
    { width: 5  },  // #
    { width: 26 },  // Student Name
    { width: 14 },  // Class
    { width: 26 },  // Father's Name
    { width: 18 },  // Phone
    { width: 22 },  // Signature
  ];

  // ── Color palette ──
  var C = {
    purple:      'FF4F46E5',
    purple2:     'FF7C3AED',
    lightPurple: 'FFEEF2FF',
    midPurple:   'FFC7D2FE',
    white:       'FFFFFFFF',
    gray:        'FFF8FAFC',
    darkText:    'FF0F172A',
    mutedText:   'FF94A3B8',
    orange:      'FFEA580C',
    lightOrange: 'FFFFF7ED',
    green:       'FF059669',
    lightGreen:  'FFF0FDF4',
  };

  function mkFill(argb)  { return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } }; }
  function mkFont(opts)  { return Object.assign({ name: 'Arial' }, opts); }
  function mkBorder(col) {
    var s = { style: 'thin', color: { argb: col || 'FFE2E8F0' } };
    return { top: s, left: s, bottom: s, right: s };
  }
  function mkAlign(h, v) { return { horizontal: h || 'left', vertical: v || 'middle', wrapText: false }; }

  function mergeStyle(r1, c1, r2, c2, val, fontOpts, fillArgb, alignH) {
    var addr = ws.getCell(r1, c1).address + ':' + ws.getCell(r2, c2).address;
    ws.mergeCells(addr);
    var cell = ws.getCell(r1, c1);
    cell.value     = val;
    cell.font      = mkFont(fontOpts);
    cell.fill      = mkFill(fillArgb);
    cell.alignment = mkAlign(alignH || 'left', 'middle');
    return cell;
  }

  var row = 1;

  // ── Row 1: Big header ──
  ws.getRow(row).height = 40;
  mergeStyle(row, 1, row, 6, '🏫  ' + schoolTitle() + ' — Bus Roster',
    { bold: true, size: 16, color: { argb: C.white } }, C.purple, 'center');
  row++;

  // ── Row 2: Title ──
  ws.getRow(row).height = 26;
  mergeStyle(row, 1, row, 6, title,
    { bold: true, size: 12, color: { argb: C.white } }, C.purple2, 'center');
  row++;

  // ── Row 3: Session | Date ──
  ws.getRow(row).height = 20;
  var addr3a = ws.getCell(row, 1).address + ':' + ws.getCell(row, 3).address;
  ws.mergeCells(addr3a);
  var c3a = ws.getCell(row, 1);
  c3a.value = 'Session: ' + (currentSession || '');
  c3a.font = mkFont({ size: 10, color: { argb: C.darkText } });
  c3a.fill = mkFill(C.lightPurple);
  c3a.alignment = mkAlign('left', 'middle');

  var addr3b = ws.getCell(row, 4).address + ':' + ws.getCell(row, 6).address;
  ws.mergeCells(addr3b);
  var c3b = ws.getCell(row, 4);
  c3b.value = 'Printed: ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  c3b.font = mkFont({ size: 10, color: { argb: C.darkText } });
  c3b.fill = mkFill(C.lightPurple);
  c3b.alignment = mkAlign('right', 'middle');
  row++;

  // ── Spacer ──
  ws.getRow(row).height = 10;
  row++;

  // ── Bus info block ──
  if (!isUnassigned && bus.busNumber) {
    ws.getRow(row).height = 18;
    mergeStyle(row, 1, row, 6, 'BUS INFORMATION',
      { bold: true, size: 9, color: { argb: C.purple } }, C.lightPurple, 'left');
    row++;

    var infoData = [
      ['Bus Number', bus.busNumber || '—'],
      ['Driver',     bus.driverName || '—'],
      ['Contact',    String(bus.driverContact || '—')],
      ['Capacity',   bus.capacity ? bus.capacity + ' seats' : 'Not set'],
      ['Route',      route.name || '—'],
      ['Path',       (route.from || '') + ' → ' + (route.to || '')],
      ['Monthly Fee','Rs.' + (route.amount || 0).toLocaleString()],
    ];

    for (var i = 0; i < infoData.length; i += 2) {
      ws.getRow(row).height = 20;

      var lc1 = ws.getCell(row, 1);
      lc1.value = infoData[i][0];
      lc1.font  = mkFont({ bold: true, size: 9, color: { argb: C.mutedText } });
      lc1.fill  = mkFill(C.gray);
      lc1.alignment = mkAlign('left', 'middle');

      var addr_v1 = ws.getCell(row, 2).address + ':' + ws.getCell(row, 3).address;
      ws.mergeCells(addr_v1);
      var vc1 = ws.getCell(row, 2);
      vc1.value = infoData[i][1];
      vc1.font  = mkFont({ bold: true, size: 10, color: { argb: C.darkText } });
      vc1.fill  = mkFill(C.white);
      vc1.alignment = mkAlign('left', 'middle');

      if (infoData[i + 1]) {
        var lc2 = ws.getCell(row, 4);
        lc2.value = infoData[i + 1][0];
        lc2.font  = mkFont({ bold: true, size: 9, color: { argb: C.mutedText } });
        lc2.fill  = mkFill(C.gray);
        lc2.alignment = mkAlign('left', 'middle');

        var addr_v2 = ws.getCell(row, 5).address + ':' + ws.getCell(row, 6).address;
        ws.mergeCells(addr_v2);
        var vc2 = ws.getCell(row, 5);
        vc2.value = infoData[i + 1][1];
        vc2.font  = mkFont({ bold: true, size: 10, color: { argb: C.darkText } });
        vc2.fill  = mkFill(C.white);
        vc2.alignment = mkAlign('left', 'middle');
      }
      row++;
    }
    ws.getRow(row).height = 10;
    row++;
  }

  // ── Student count label ──
  ws.getRow(row).height = 18;
  mergeStyle(row, 1, row, 6,
    'STUDENT ROSTER — ' + students.length + ' STUDENT' + (students.length !== 1 ? 'S' : ''),
    { bold: true, size: 9, color: { argb: C.purple } }, C.lightPurple, 'left');
  row++;

  // ── Table header ──
  ws.getRow(row).height = 26;
  var headers = ['#', 'Student Name', 'Class', "Father's Name", 'Phone', 'Signature'];
  headers.forEach(function(h, i) {
    var cell = ws.getCell(row, i + 1);
    cell.value     = h;
    cell.font      = mkFont({ bold: true, size: 10, color: { argb: C.white } });
    cell.fill      = mkFill(C.purple);
    cell.alignment = mkAlign('center', 'middle');
    cell.border    = mkBorder('FF4F46E5');
  });
  row++;

  // ── Student rows ──
  students.forEach(function(s, idx) {
    ws.getRow(row).height = 22;
    var rowFill = idx % 2 === 1 ? C.gray : C.white;
    var vals = [idx + 1, s.name || '', s.class || '', s.fatherName || '', String(s.phone || ''), ''];
    vals.forEach(function(v, i) {
      var cell = ws.getCell(row, i + 1);
      cell.value     = v;
      cell.font      = mkFont({ size: 10, color: { argb: C.darkText }, bold: i === 1 });
      cell.fill      = mkFill(rowFill);
      cell.alignment = mkAlign(i === 0 ? 'center' : 'left', 'middle');
      cell.border    = mkBorder();
    });
    row++;
  });

  // ── Footer ──
  ws.getRow(row).height = 20;
  var addr_fl = ws.getCell(row, 1).address + ':' + ws.getCell(row, 4).address;
  ws.mergeCells(addr_fl);
  var fl = ws.getCell(row, 1);
  fl.value     = 'Hello School · Transport Management · ' + (currentSession || '');
  fl.font      = mkFont({ size: 9, color: { argb: C.mutedText }, italic: true });
  fl.fill      = mkFill(C.lightPurple);
  fl.alignment = mkAlign('left', 'middle');

  var addr_fr = ws.getCell(row, 5).address + ':' + ws.getCell(row, 6).address;
  ws.mergeCells(addr_fr);
  var fr = ws.getCell(row, 5);
  fr.value     = 'Authorised Signatory';
  fr.font      = mkFont({ size: 9, color: { argb: C.mutedText } });
  fr.fill      = mkFill(C.lightPurple);
  fr.alignment = mkAlign('center', 'middle');

  // ── Download ──
  var buffer = await workbook.xlsx.writeBuffer();
  var blob   = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var url    = URL.createObjectURL(blob);
  var a      = document.createElement('a');
  a.href     = url;
  a.download = title.replace(/[^a-z0-9]/gi, '_') + '.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Excel file downloaded');
  
}


// ═══════════════════════════════════════════════════════════════
//  TAB 5 — COLLECTION REPORT DASHBOARD
// ═══════════════════════════════════════════════════════════════


// ── Globals ─────────────────────────────────────────────────────
var rptAllRows     = [];
var rptFilteredReg = [];
var rptFilteredTrn = [];
var rptSummary     = {};
var RPT_ROW_REG    = {};   // paymentId → row data (for receipt reprint)


// ── Get current logged-in user for "Received By" tracking ──
function getMarkedBy() {
  var userType = localStorage.getItem('userType') || '';
  
  if (userType === 'staff') {
    // Decode JWT token to extract staff name (no secret needed for payload)
    try {
      var token   = localStorage.getItem('token') || '';
      var payload = JSON.parse(atob(token.split('.')[1]));
      var name    = payload.name || payload.staffName || payload.userName || '';
      return name ? 'Staff: ' + name : 'Staff';
    } catch(e) {
      var loginId = localStorage.getItem('loginId') || '';
      return loginId ? 'Staff: ' + loginId : 'Staff';
    }
  }
  
  return 'institution'; // → shows as "Admin" in Collection Report
}

// ── Init (called when tab 5 is opened) ─────────────────────────
function initReportTab() {

  initFinancialOverview();
  // Populate class dropdown from the existing `classes` array
  var cls = document.getElementById('rpt-class');
  if (cls && cls.options.length === 1) {
    classes.forEach(function(c) {
      var o = document.createElement('option');
      o.value = c._id;
      o.textContent = c.className + (c.nickname ? ' (' + c.nickname + ')' : '');
      cls.appendChild(o);
    });
  }
  // Default dates to today (local date, not UTC) if not already set
  var _d = new Date();
  var today = _d.getFullYear() + '-' + String(_d.getMonth() + 1).padStart(2, '0') + '-' + String(_d.getDate()).padStart(2, '0');
  var fromEl = document.getElementById('rpt-from');
  var toEl   = document.getElementById('rpt-to');
  if (fromEl && !fromEl.value) { fromEl.value = today; }
  if (toEl   && !toEl.value)   { toEl.value   = today; }
  // Show the report straight away (today, all filters the first time; the chosen filters after that)
  if (typeof loadCollectionReport === 'function') loadCollectionReport();
}

// ── Quick Date Presets ──────────────────────────────────────────
function rptPreset(preset) {
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var from, to;

  if (preset === 'today') {
    from = to = new Date(today);
  } else if (preset === 'yesterday') {
    from = new Date(today); from.setDate(from.getDate() - 1);
    to   = new Date(from);
  } else if (preset === 'week') {
    from = new Date(today); from.setDate(today.getDate() - today.getDay());
    to   = new Date(today);
  } else if (preset === 'month') {
    from = new Date(today.getFullYear(), today.getMonth(), 1);
    to   = new Date(today);
  } else if (preset === 'last7') {
    from = new Date(today); from.setDate(today.getDate() - 6);
    to   = new Date(today);
  } else if (preset === 'last30') {
    from = new Date(today); from.setDate(today.getDate() - 29);
    to   = new Date(today);
  }

  function fmt(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }
  document.getElementById('rpt-from').value = fmt(from);
  document.getElementById('rpt-to').value   = fmt(to);

  // The receipts version keeps the full "Received by" list; the old version rebuilds it from the rows.
  var recvSel = document.getElementById('rpt-recv-by');
  if (recvSel && !(window.FEE_RECEIPTS && window.FEE_RECEIPTS.mode === 'receipts')) recvSel.innerHTML = '<option value="">All</option>';

  // Highlight active preset button
  document.querySelectorAll('.rpt-preset').forEach(function(b) {
    b.classList.remove('active');
    if (b.getAttribute('onclick') && b.getAttribute('onclick').indexOf("'" + preset + "'") > -1) {
      b.classList.add('active');
    }
  });
  if (typeof loadCollectionReport === 'function') loadCollectionReport();
}

// ── Main Load ───────────────────────────────────────────────────
function loadCollectionReport() {
  var from    = document.getElementById('rpt-from').value;
  var to      = document.getElementById('rpt-to').value;
  var mode    = document.getElementById('rpt-mode').value;
  var classId = document.getElementById('rpt-class').value;
  var type    = document.getElementById('rpt-type').value;

  if (!from || !to) { toast('Select a date range first', 'error'); return; }

  var btn = document.getElementById('rpt-get-btn');
  btn.disabled  = true;
  btn.innerHTML = '&#9203; Loading...';

  // Reset UI
  document.getElementById('rpt-initial-prompt').style.display       = 'none';
  document.getElementById('rpt-no-data').style.display              = 'none';
  document.getElementById('rpt-results').style.display              = 'block';
  document.getElementById('rpt-regular-section').style.display      = 'block';
  document.getElementById('rpt-transport-section').style.display    = 'block';
  document.getElementById('rpt-recv-strip').style.display           = 'none';
  document.getElementById('rpt-reg-tbody').innerHTML =
    '<tr><td colspan="13" class="rpt-loading">&#9203; Fetching data...</td></tr>';
  document.getElementById('rpt-trn-tbody').innerHTML =
    '<tr><td colspan="15" class="rpt-loading">&#9203; Fetching data...</td></tr>';

  // Build URL
  var url = API_ENDPOINTS.FEE_REPORT +
    '?from='  + encodeURIComponent(from) +
    '&to='    + encodeURIComponent(to)   +
    '&mode='  + encodeURIComponent(mode) +
    '&type='  + encodeURIComponent(type);
  if (classId) url += '&classId=' + encodeURIComponent(classId);

  apiGet(url, true)
    .then(function(res) {
      rptAllRows  = (res.data && res.data.rows)    || [];
      rptSummary  = (res.data && res.data.summary) || {};

      // Build fast lookup for reprint
      RPT_ROW_REG = {};
      rptAllRows.forEach(function(r) { RPT_ROW_REG[r._id] = r; });

      rptRenderKPIs(rptSummary, rptAllRows);

      // Populate Received By dropdown
var recvSel2 = document.getElementById('rpt-recv-by');

if (recvSel2) {
  var currentVal = recvSel2.value;

  recvSel2.innerHTML = '<option value="">All</option>';

  var recvList2 = rptSummary.receivedBySummary || [];

  recvList2.forEach(function(r) {
    var o = document.createElement('option');

    o.value = r.name;
    o.textContent = r.name;

    recvSel2.appendChild(o);
  });

  // restore old selection
  if (currentVal) recvSel2.value = currentVal;
}
      rptRenderReceivedBy(rptSummary);
      rptFilterRows();   // applies live search + renders tables

      if (!rptAllRows.length) {
        document.getElementById('rpt-no-data').style.display           = 'block';
        document.getElementById('rpt-regular-section').style.display   = 'none';
        document.getElementById('rpt-transport-section').style.display = 'none';
      }
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() {
      btn.disabled  = false;
      btn.innerHTML = '&#128202; Get Report';
    });
}

// ── KPI Cards ───────────────────────────────────────────────────
function rptRenderKPIs(summary, rows) {
  function fmt(n) { return 'Rs.' + Number(n || 0).toLocaleString('en-IN'); }
  var cashRows   = rows.filter(function(r) { return r.paymentSource === 'cash'; });
  var onlineRows = rows.filter(function(r) { return r.paymentSource === 'online' || r.paymentSource === 'razorpay' || r.paymentSource === 'manual_online'; });
  var regRows    = rows.filter(function(r) { return r.type === 'regular'; });
  var trnRows    = rows.filter(function(r) { return r.type === 'transport'; });

  document.getElementById('kpi-total').textContent       = fmt(summary.totalCollected);
  document.getElementById('kpi-total-sub').textContent   = rows.length + ' transaction' + (rows.length !== 1 ? 's' : '');
  document.getElementById('kpi-cash').textContent        = fmt(summary.totalCash);
  document.getElementById('kpi-cash-sub').textContent    = cashRows.length + ' transaction' + (cashRows.length !== 1 ? 's' : '');
  document.getElementById('kpi-online').textContent      = fmt(summary.totalOnline);
  document.getElementById('kpi-online-sub').textContent  = onlineRows.length + ' transaction' + (onlineRows.length !== 1 ? 's' : '');
  document.getElementById('kpi-regular').textContent     = fmt(summary.totalRegular);
  document.getElementById('kpi-regular-sub').textContent = regRows.length + ' transaction' + (regRows.length !== 1 ? 's' : '');
  document.getElementById('kpi-transport').textContent   = fmt(summary.totalTransport);
  document.getElementById('kpi-transport-sub').textContent = trnRows.length + ' transaction' + (trnRows.length !== 1 ? 's' : '');
  document.getElementById('kpi-students').textContent    = summary.uniqueStudents || 0;
  document.getElementById('kpi-bulk-sub').textContent    = (summary.bulkGroupCount || 0) + ' bulk group' + (summary.bulkGroupCount !== 1 ? 's' : '');
}

// ── Received By Strip ───────────────────────────────────────────
function rptRenderReceivedBy(summary) {
  var strip = document.getElementById('rpt-recv-strip');
  var list  = summary.receivedBySummary || [];
  if (!list.length) { strip.style.display = 'none'; return; }

  strip.style.display = 'flex';
  strip.innerHTML =
    '<span style="font-size:11px;font-weight:800;color:var(--text3);align-self:center;margin-right:4px">&#128100; Cash by:</span>' +
    list.map(function(r) {
      var initial = (r.name || 'A').charAt(0).toUpperCase();
      return '<div class="rpt-recv-chip">' +
        '<div class="ra">' + initial + '</div>' +
        escH(r.name) + '&nbsp;' +
        '<span class="amt">Rs.' + Number(r.amount).toLocaleString('en-IN') + '</span>' +
        '&nbsp;<span style="font-size:10px;color:var(--text3)">(' + r.count + ')</span>' +
        '</div>';
    }).join('');
}

// ── Live Search / Filter ────────────────────────────────────────
function rptFilterRows() {
  var q = (document.getElementById('rpt-search').value || '').toLowerCase().trim();
  var recvBy = (document.getElementById('rpt-recv-by') && document.getElementById('rpt-recv-by').value) || '';

  var filtered = rptAllRows.filter(function(r) {
    if (q) {
      var matchQ =
        (r.studentName && r.studentName.toLowerCase().includes(q)) ||
        (r.fatherName && r.fatherName.toLowerCase().includes(q)) ||
        (r.rollNo && String(r.rollNo).toLowerCase().includes(q)) ||
        (r.className && r.className.toLowerCase().includes(q)) ||
        (r.feeHeadName && r.feeHeadName.toLowerCase().includes(q)) ||
        (r.routeName && r.routeName.toLowerCase().includes(q)) ||
        (r.receivedBy && r.receivedBy.toLowerCase().includes(q)) ||
        (r.phone && r.phone.includes(q)) ||
        (r.paymentSource === 'manual_online' && 'online desk manual neft upi'.includes(q)) ||
        ((r.paymentSource === 'online' || r.paymentSource === 'razorpay') && 'online app parent razorpay'.includes(q));
      if (!matchQ) return false;
    }
    if (recvBy && r.receivedBy !== recvBy) { return false; }
    return true;
  });

  rptFilteredReg = filtered.filter(function(r) { return r.type === 'regular'; });
  rptFilteredTrn = filtered.filter(function(r) { return r.type === 'transport'; });

  rptRenderRegTable(rptFilteredReg);
  rptRenderTrnTable(rptFilteredTrn);
  rptUpdateActionBar(filtered);

  document.getElementById('rpt-regular-section').style.display = rptFilteredReg.length ? 'block' : 'none';
  document.getElementById('rpt-transport-section').style.display = rptFilteredTrn.length ? 'block' : 'none';
  document.getElementById('rpt-no-data').style.display = filtered.length ? 'none' : (rptAllRows.length ? 'block' : 'none');
}

// ── Dot color map ────────────────────────────────────────────────
var RPT_DOT_COLORS = {
  'dot-blue': '#3b82f6', 'dot-green': '#10b981', 'dot-orange': '#f97316',
  'dot-purple': '#8b5cf6', 'dot-red': '#ef4444', 'dot-teal': '#14b8a6'
};

// ── Regular Fee Table ───────────────────────────────────────────
function rptRenderRegTable(rows) {
   var tbody = document.getElementById('rpt-reg-tbody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="13" class="rpt-empty">No regular fee records match your filters.</td></tr>';
    return;
  }

  var groups = [];
  var bulkSeen = {};
  rows.forEach(function(r) {
    if (r.bulkGroupId) {
      if (bulkSeen[r.bulkGroupId] !== undefined) { groups[bulkSeen[r.bulkGroupId]].push(r); } 
      else { bulkSeen[r.bulkGroupId] = groups.length; groups.push([r]); }
    } else { groups.push([r]); }
  });
  document.getElementById('rpt-reg-count').textContent = groups.length;

  var rowNum = 0;
  tbody.innerHTML = groups.map(function(grp) {
    rowNum++;
    var first   = grp[0];
    var uniqueMonths = [];
    grp.forEach(function(r) { if (uniqueMonths.indexOf(r.monthName) === -1) uniqueMonths.push(r.monthName); });
    var isBulk = uniqueMonths.length > 1;
    
    var modeTag = first.paymentSource === 'cash'
      ? '<span class="rpt-mode-cash">&#128181; Cash</span>'
      : first.paymentSource === 'manual_online'
      ? '<span style="background:#e0f2fe;color:#2563eb;border:1px solid #bae6fd;border-radius:5px;padding:2px 7px;font-size:10px;font-weight:800;white-space:nowrap">&#128241; Desk Online</span>'
      : '<span class="rpt-mode-online">&#128247; Parent App</span>';

    var seenFHs = {};
    var uniqueFHList = [];
    grp.forEach(function(r) {
        if (!seenFHs[r.feeHeadName]) {
            seenFHs[r.feeHeadName] = true;
            uniqueFHList.push({ name: r.feeHeadName, color: r.feeHeadColor });
        }
    });
    var fhHtml = uniqueFHList.map(function(fh) {
        var dotColor = RPT_DOT_COLORS[fh.color] || '#6366f1';
        return '<div style="display:inline-flex;align-items:center;gap:4px;margin-bottom:2px"><span style="width:8px;height:8px;border-radius:50%;background:' + dotColor + ';flex-shrink:0;display:inline-block"></span>' + escH(fh.name) + '</div>';
    }).join('<br>');

    var months = [];
    grp.forEach(function(r) { if (months.indexOf(r.monthName) === -1) months.push(r.monthName); });
    var monthHtml = months.length > 4 ? months.slice(0, 3).join(', ') + ' +' + (months.length - 3) + ' more' : months.join(', ');

    var totalAmt = grp.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);
    var totalWaiver = grp.reduce(function(s, r) { return s + (r.waiverAmount || 0); }, 0);
    var totalLateFee = grp.reduce(function(s, r) { return s + (r.lateFee || 0); }, 0);

    return '<tr class="' + (isBulk ? 'rpt-bulk-row' : '') + '">' +
      '<td style="color:var(--text3);font-size:11px;font-weight:700">' + rowNum + '</td>' +
      '<td><div style="font-size:12px;font-weight:700">' + escH(first.paidTime) + '</div><div class="rpt-sub">' + escH(first.paidDate) + '</div></td>' +
      '<td><div class="rpt-name">' + escH(first.studentName) + '</div>' + (first.rollNo && first.rollNo !== '-' ? '<div class="rpt-sub">Roll ' + escH(first.rollNo) + '</div>' : '') + '</td>' +
      '<td><span style="background:#eef2ff;color:#4f46e5;border-radius:5px;padding:2px 7px;font-size:11px;font-weight:800">' + escH(first.className) + '</span></td>' +
      '<td style="font-size:12px;font-weight:600">' + escH(first.fatherName) + '</td>' +
      '<td>' + (first.phone && first.phone !== '-' ? '<a href="tel:' + escH(first.phone) + '" style="font-size:11px;font-weight:700;color:var(--brand);text-decoration:none">&#128222; ' + escH(first.phone) + '</a>' : '<span style="color:var(--text3);font-size:11px">—</span>') + '</td>' +
      '<td>' + fhHtml + (isBulk ? '<div class="rpt-bulk-tag">&#128230; Bulk (' + uniqueMonths.length + ' months)</div>' : '') + '</td>' +
      '<td style="font-size:12px;font-weight:800;color:var(--text2)">' + escH(monthHtml) + '</td>' +
      '<td class="mono">Rs.' + Number(totalAmt).toLocaleString('en-IN') +
        (totalWaiver  ? '<div style="font-size:9px;color:#4338ca;font-weight:700">\u2212Rs.' + Number(totalWaiver).toLocaleString('en-IN') + ' waiver</div>' : '') +
        (totalLateFee ? '<div style="font-size:9px;color:#dc2626;font-weight:700">+Rs.' + Number(totalLateFee).toLocaleString('en-IN') + ' late</div>' : '') +
      '</td>' +
      '<td>' + modeTag + '</td>' +
      '<td><span class="rpt-recv-name">' + escH(first.receivedBy) + '</span></td>' +
      '<td style="font-size:11px;color:var(--text3);max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escH(first.remark || '—') + '</td>' +
      '<td><button class="rpt-reprint-btn" onclick="rptReprintReceipt(\'' + first._id + '\')">&#128424; PDF</button></td>' +
    '</tr>';
  }).join('');
}

// ── Transport Fee Table ─────────────────────────────────────────
function rptRenderTrnTable(rows) {
  var tbody = document.getElementById('rpt-trn-tbody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="rpt-empty">No transport fee records match your filters.</td></tr>';
    return;
  }

  var groups = [];
  var bulkSeen = {};
  rows.forEach(function(r) {
    if (r.bulkGroupId) {
      if (bulkSeen[r.bulkGroupId] !== undefined) { groups[bulkSeen[r.bulkGroupId]].push(r); } 
      else { bulkSeen[r.bulkGroupId] = groups.length; groups.push([r]); }
    } else { groups.push([r]); }
  });

  document.getElementById('rpt-trn-count').textContent = groups.length;

  tbody.innerHTML = groups.map(function(grp, idx) {
    var first    = grp[0];
    var isBulk   = grp.length > 1;
    var totalAmt = grp.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);

    var uniqueMonths = [];
    grp.forEach(function(r) { if (uniqueMonths.indexOf(r.monthName) === -1) uniqueMonths.push(r.monthName); });
    var monthHtml = uniqueMonths.length > 3 ? uniqueMonths.slice(0, 2).join(', ') + ' +' + (uniqueMonths.length - 2) + ' more' : uniqueMonths.join(', ');

    var modeTag = first.paymentSource === 'cash'
      ? '<span class="rpt-mode-cash">&#128181; Cash</span>'
      : first.paymentSource === 'manual_online'
      ? '<span style="background:#e0f2fe;color:#2563eb;border:1px solid #bae6fd;border-radius:5px;padding:2px 7px;font-size:10px;font-weight:800;white-space:nowrap">&#128241; Desk Online</span>'
      : '<span class="rpt-mode-online">&#128247; Parent App</span>';

    return '<tr class="' + (isBulk ? 'rpt-bulk-row' : '') + '">' +
      '<td style="color:var(--text3);font-size:11px;font-weight:700">' + (idx + 1) + '</td>' +
      '<td><div style="font-size:12px;font-weight:700">' + escH(first.paidTime) + '</div><div class="rpt-sub">' + escH(first.paidDate) + '</div></td>' +
      '<td><div class="rpt-name">' + escH(first.studentName) + '</div>' + (first.rollNo && first.rollNo !== '-' ? '<div class="rpt-sub">Roll ' + escH(first.rollNo) + '</div>' : '') + (first.fatherName ? '<div class="rpt-sub">S/O ' + escH(first.fatherName) + '</div>' : '') + (first.phone && first.phone !== '-' ? '<a href="tel:' + escH(first.phone) + '" style="font-size:10px;font-weight:700;color:var(--brand);text-decoration:none">&#128222; ' + escH(first.phone) + '</a>' : '') + '</td>' +
      '<td><span style="background:#fff7ed;color:#c2410c;border-radius:5px;padding:2px 7px;font-size:11px;font-weight:800">' + escH(first.className) + '</span></td>' +
      '<td><div style="font-size:12px;font-weight:800">' + escH(first.routeName) + '</div><div class="rpt-sub">' + escH(first.routeFrom) + ' \u2192 ' + escH(first.routeTo) + '</div>' +
        (first.busNumber && first.busNumber !== '-' ? '<div style="font-size:11px;font-weight:800;color:#4f46e5;margin-top:2px">&#128652; ' + escH(first.busNumber) + (first.driverName && first.driverName !== '-' ? ' &middot; ' + escH(first.driverName) : '') + '</div>' : '') +
        (first.driverContact && first.driverContact !== '-' ? '<a href="tel:' + escH(first.driverContact) + '" style="font-size:10px;font-weight:700;color:#ea580c;text-decoration:none">&#128222; ' + escH(first.driverContact) + '</a>' : '') +
        (isBulk ? '<div class="rpt-bulk-tag">&#128230; Bulk (' + uniqueMonths.length + ' months)</div>' : '') +
      '</td>' +
      '<td style="font-size:12px;font-weight:800;color:var(--text2)">' + escH(monthHtml) + '</td>' +
      '<td class="mono" style="font-weight:800">Rs.' + Number(totalAmt).toLocaleString('en-IN') + '</td>' +
      '<td>' + modeTag + '</td>' +
      '<td><span class="rpt-recv-name">' + escH(first.receivedBy) + '</span></td>' +
      '<td><button class="rpt-reprint-btn" onclick="rptReprintReceipt(\'' + first._id + '\')">&#128424; PDF</button></td>' +
    '</tr>';
  }).join('');
}

// ── Action Bar (count + total) ──────────────────────────────────
function rptUpdateActionBar(rows) {
  var total = rows.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);
  document.getElementById('rpt-visible-count').textContent = rows.length;
  document.getElementById('rpt-visible-total').textContent = 'Rs.' + Number(total).toLocaleString('en-IN');
}
function loadBusDirectory() {
  BUS_DIR_REG = {};
  busDirIdx   = 0;
  var el = document.getElementById('bus-directory-container');
  if (!el) return;
  el.innerHTML = '<div class="fm-empty" style="padding:18px 0"><div class="ei">&#9203;</div>Loading buses...</div>';

  if (!currentSession) return;

  loadRoster()
    .then(function(r) {
      var routes = r.data || [];

      // Deduplicate buses by busNumber — same physical bus can serve multiple routes
      var busMap = {}; // busNumber → { busNumber, driverName, driverContact, capacity, routeGroups: [{route, students}] }

      routes.forEach(function(route) {
        (route.buses || []).forEach(function(bus) {
          var key = (bus.busNumber || ('__noid__' + bus._id)).toUpperCase().trim();
          if (!busMap[key]) {
            busMap[key] = {
              busNumber:    bus.busNumber,
              driverName:   bus.driverName,
              driverContact: bus.driverContact,
              capacity:     bus.capacity,
              routeGroups:  []
            };
          }
          if (bus.students && bus.students.length > 0) {
            busMap[key].routeGroups.push({
              route:    route,
              students: bus.students
            });
          } else {
            // Bus exists but no students — still show it
            if (!busMap[key].routeGroups.length) {
              busMap[key].routeGroups.push({ route: route, students: [] });
            }
          }
        });
      });

      var busList = Object.values(busMap);

      if (!busList.length) {
        el.innerHTML = '<div class="fm-empty">No buses found. Add buses to routes first.</div>';
        return;
      }

      var html = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px">';

      busList.forEach(function(item) {
        var k = regBusDir(item);

        var totalStudents = item.routeGroups.reduce(function(s, g) { return s + g.students.length; }, 0);
        var occ    = item.capacity ? Math.round((totalStudents / item.capacity) * 100) : null;
        var oc     = occ === null ? '#6366f1' : occ >= 90 ? '#ef4444' : occ >= 70 ? '#f59e0b' : '#10b981';
        var pct    = item.capacity ? Math.min(100, Math.round((totalStudents / item.capacity) * 100)) : 0;

        // Monthly revenue from this bus
        var monthlyRevenue = item.routeGroups.reduce(function(s, g) {
          return s + g.students.length * (g.route.amount || 0);
        }, 0);

        // Route pills (unique routes)
        var routePills = item.routeGroups.map(function(g) {
          return '<span style="display:inline-flex;align-items:center;gap:3px;background:#fff7ed;border:1.5px solid #fed7aa;border-radius:5px;padding:2px 7px;font-size:9px;font-weight:800;color:#c2410c;margin:1px">' +
            '&#128652; ' + escH(g.route.name) +
            ' <span style="color:#ea580c;font-family:\'JetBrains Mono\',monospace">Rs.' + (g.route.amount || 0).toLocaleString() + '</span>' +
          '</span>';
        }).join('');

        html +=
          '<div style="background:#fff;border:1.5px solid var(--border);border-radius:13px;padding:14px 15px;cursor:pointer;transition:.2s" ' +
          'onmouseover="this.style.borderColor=\'#c7d2fe\';this.style.transform=\'translateY(-2px)\';this.style.boxShadow=\'0 4px 18px rgba(99,102,241,.12)\'"' +
          'onmouseout="this.style.borderColor=\'var(--border)\';this.style.transform=\'\';this.style.boxShadow=\'\'"' +
          'onclick="openBusDirectoryRoster(\'' + k + '\')">' +

          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">' +
            '<div style="font-size:14px;font-weight:900;color:#4f46e5;font-family:\'JetBrains Mono\',monospace;letter-spacing:.02em">' + escH(item.busNumber || 'No No.') + '</div>' +
            (occ !== null ? '<div style="font-size:9px;font-weight:800;background:' + oc + '18;color:' + oc + ';border:1.5px solid ' + oc + '33;border-radius:4px;padding:2px 6px">' + occ + '%</div>' : '') +
          '</div>' +

          '<div style="font-size:11px;font-weight:700;color:var(--text2);margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">&#128100; ' + escH(item.driverName) + '</div>' +
          '<div style="font-size:11px;font-weight:600;color:var(--text3);margin-bottom:7px">&#128222; ' + escH(item.driverContact) + '</div>' +

          '<div style="display:flex;flex-wrap:wrap;gap:2px;margin-bottom:8px">' + routePills + '</div>' +

          '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:5px">' +
            '<div style="font-size:18px;font-weight:900;font-family:\'JetBrains Mono\',monospace;color:' + oc + '">' +
              totalStudents + '<span style="font-size:11px;font-weight:600;color:var(--text3)">/' + (item.capacity || '?') + ' seats</span>' +
            '</div>' +
            '<div style="font-size:10px;font-weight:900;color:#059669;font-family:\'JetBrains Mono\',monospace;text-align:right">' +
              'Rs.' + monthlyRevenue.toLocaleString() + '<br>' +
              '<span style="font-size:9px;font-weight:600;color:var(--text3)">/month revenue</span>' +
            '</div>' +
          '</div>' +

          (item.capacity ?
            '<div style="height:4px;background:#f1f5f9;border-radius:99px;overflow:hidden;margin-bottom:7px">' +
              '<div style="height:100%;width:' + pct + '%;background:' + oc + ';border-radius:99px"></div>' +
            '</div>'
          : '') +

          '<div style="font-size:10px;color:var(--brand);font-weight:700">Tap to view roster &#8594;</div>' +
          '</div>';
      });

      html += '</div>';
      el.innerHTML = html;
    })
    .catch(function(e) {
      el.innerHTML = '<div class="fm-empty">Failed: ' + escH(e.message) + '</div>';
    });
}

function openBusDirectoryRoster(k) {
  var d = BUS_DIR_REG[k];
  if (!d) return;

  window._busDirRosterData = d;

  var totalStudents = d.routeGroups.reduce(function(s, g) { return s + g.students.length; }, 0);
  var monthlyRevenue = d.routeGroups.reduce(function(s, g) {
    return s + g.students.length * (g.route.amount || 0);
  }, 0);

  document.getElementById('bdm-title').textContent =
    'Bus ' + (d.busNumber || 'No No.') + ' \u2014 Full Student Roster';

  document.getElementById('bdm-sub').textContent =
    d.routeGroups.length + ' route' + (d.routeGroups.length !== 1 ? 's' : '') +
    ' \u2014 ' + totalStudents + ' student' + (totalStudents !== 1 ? 's' : '') +
    ' \u2014 Rs.' + monthlyRevenue.toLocaleString() + '/month estimated revenue';

  // Bus info block
  var routeNames = d.routeGroups.map(function(g) { return g.route.name; }).join(', ');
  document.getElementById('bdm-info').innerHTML =
    '<div class="brm-info-grid">' +
      '<div><div class="brm-il">Bus Number</div><div class="brm-iv brm-bus-no">' + escH(d.busNumber || 'Not Set') + '</div></div>' +
      '<div><div class="brm-il">Driver Name</div><div class="brm-iv">&#128100; ' + escH(d.driverName) + '</div></div>' +
      '<div><div class="brm-il">Driver Contact</div><div class="brm-iv">&#128222; ' + escH(d.driverContact) + '</div></div>' +
      '<div><div class="brm-il">Capacity</div><div class="brm-iv">' + (d.capacity ? d.capacity + ' seats' : 'Not set') + '</div></div>' +
      '<div><div class="brm-il">Routes Served</div><div class="brm-iv" style="font-size:12px">' + escH(routeNames) + '</div></div>' +
      '<div><div class="brm-il">Est. Monthly Revenue</div><div class="brm-iv" style="color:#059669;font-size:15px">Rs.' + monthlyRevenue.toLocaleString() + '</div></div>' +
    '</div>';

  document.getElementById('bdm-count').textContent =
    totalStudents + ' student' + (totalStudents !== 1 ? 's' : '');

  var tbody = document.getElementById('bdm-tbody');

  if (!totalStudents) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:18px;color:var(--text3)">No students assigned to this bus.</td></tr>';
  } else {
    var rows = '';
    var serial = 1;
    d.routeGroups.forEach(function(g) {
      if (!g.students.length) return;
      // Section header row for each route group
      rows += '<tr>' +
        '<td colspan="7" style="padding:6px 10px;background:linear-gradient(135deg,#fff7ed,#ffedd5);border-top:2px solid #fed7aa">' +
          '<span style="font-size:11px;font-weight:900;color:#c2410c;text-transform:uppercase;letter-spacing:.06em">&#128652; ' + escH(g.route.name) + '</span>' +
          '<span style="font-size:11px;font-weight:700;color:#ea580c;margin-left:8px">' + escH(g.route.from) + ' \u2192 ' + escH(g.route.to) + '</span>' +
          '<span style="font-family:\'JetBrains Mono\',monospace;font-size:11px;font-weight:900;color:#059669;float:right">Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month</span>' +
        '</td>' +
      '</tr>';
      g.students.forEach(function(s) {
        rows += '<tr style="border-bottom:1px solid #f1f5f9">' +
          '<td style="padding:9px 10px;color:var(--text3);font-size:11px;font-weight:600">' + serial++ + '</td>' +
          '<td style="padding:9px 10px">' +
            '<div style="font-size:13px;font-weight:800;color:#0f172a">' + escH(s.name) + '</div>' +
            (s.rollNo ? '<div style="font-size:10px;color:var(--text3)">Roll ' + escH(s.rollNo) + '</div>' : '') +
          '</td>' +
          '<td style="padding:9px 10px;font-size:12px;font-weight:800;color:#4f46e5">' + escH(s.class || '\u2014') + '</td>' +
          '<td style="padding:9px 10px;font-size:12px;font-weight:700">' + escH(s.fatherName || '\u2014') + '</td>' +
          '<td style="padding:9px 10px">' +
            (s.phone
              ? '<a href="tel:' + escH(s.phone) + '" style="font-size:12px;font-weight:700;color:var(--brand);text-decoration:none">&#128222; ' + escH(s.phone) + '</a>'
              : '<span style="color:var(--text3);font-size:11px">\u2014</span>') +
          '</td>' +
          '<td style="padding:9px 10px">' +
            '<div style="font-size:11px;font-weight:800;color:#c2410c;background:#fff7ed;border:1.5px solid #fed7aa;border-radius:6px;padding:3px 8px;display:inline-block">&#128652; ' + escH(g.route.name) + '</div>' +
          '</td>' +
          '<td style="padding:9px 10px;font-family:\'JetBrains Mono\',monospace;font-weight:900;color:#059669;font-size:13px">Rs.' + Number(g.route.amount || 0).toLocaleString() + '/mo</td>' +
        '</tr>';
      });
    });
    tbody.innerHTML = rows;
  }

  // Update table header to include Class
  var thead = document.querySelector('#bus-dir-modal table thead tr');
  if (thead) {
    thead.innerHTML =
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left;width:36px">#</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Student</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Class</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Father\'s Name</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Contact</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Route</th>' +
      '<th style="padding:9px 10px;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#fff;font-weight:800;text-align:left">Transport Fee</th>';
  }

  openModal('bus-dir-modal');
}

// The name of the school on everything it prints or exports (GET /api/fee-collection/mode brings it)
function nStudents(n) { return n + (n === 1 ? ' student' : ' students'); }
function schoolTitle() { return window.SCHOOL_NAME || (window.duesMeta && window.duesMeta.schoolName) || 'Hello School'; }

function printBusDirectoryRoster() {
  var d = window._busDirRosterData;
  if (!d) return;

  var dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

  var totalStudents  = d.routeGroups.reduce(function(s, g) { return s + g.students.length; }, 0);
  var monthlyRevenue = d.routeGroups.reduce(function(s, g) {
    return s + g.students.length * (g.route.amount || 0);
  }, 0);
  var routeNames = d.routeGroups.map(function(g) { return g.route.name; }).join(', ');

  // Build table body with route section headers
  var rows = '';
  var serial = 1;
  d.routeGroups.forEach(function(g) {
    if (!g.students.length) return;
    rows += '<tr>' +
      '<td colspan="8" style="padding:7px 11px;background:linear-gradient(135deg,#fff7ed,#ffedd5);border-top:2px solid #fed7aa">' +
        '<span style="font-size:11px;font-weight:900;color:#c2410c;text-transform:uppercase;letter-spacing:.06em">&#128652; ' + escH(g.route.name) + '</span>' +
        '<span style="font-size:11px;color:#ea580c;font-weight:700;margin-left:8px">' + escH(g.route.from) + ' \u2192 ' + escH(g.route.to) + '</span>' +
        '<span style="font-family:monospace;font-size:11px;font-weight:900;color:#059669;float:right">Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month \u00d7 ' + nStudents(g.students.length) + ' = Rs.' + (g.students.length * (g.route.amount || 0)).toLocaleString() + '/month</span>' +
      '</td>' +
    '</tr>';
    g.students.forEach(function(s) {
      rows += '<tr>' +
        '<td>' + serial++ + '</td>' +
        '<td>' +
          '<div style="font-size:13px;font-weight:700;color:#0f172a">' + escH(s.name) + '</div>' +
          (s.rollNo ? '<div style="font-size:10px;color:#94a3b8">Roll ' + escH(s.rollNo) + '</div>' : '') +
        '</td>' +
        '<td style="font-weight:800;color:#4f46e5">' + escH(s.class || '\u2014') + '</td>' +
        '<td style="font-weight:700">' + escH(s.fatherName || '\u2014') + '</td>' +
        '<td style="font-weight:700;color:#4f46e5;white-space:nowrap">' + escH(s.phone || '\u2014') + '</td>' +
        '<td>' +
          '<div style="font-weight:800;color:#c2410c">' + escH(g.route.name) + '</div>' +
          '<div style="font-size:10px;color:#94a3b8">' + escH(g.route.from) + ' \u2192 ' + escH(g.route.to) + '</div>' +
        '</td>' +
        '<td style="font-family:monospace;font-weight:900;color:#059669;white-space:nowrap">Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month</td>' +
        '<td style="width:90px"></td>' +
      '</tr>';
    });
  });

  // Revenue summary rows per route
  var revRows = d.routeGroups.map(function(g) {
    return '<tr>' +
      '<td style="font-size:12px;font-weight:800;color:#c2410c">&#128652; ' + escH(g.route.name) + '</td>' +
      '<td style="font-family:monospace;font-weight:700">' + nStudents(g.students.length) + '</td>' +
      '<td style="font-family:monospace;font-weight:700">Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month</td>' +
      '<td style="font-family:monospace;font-weight:900;color:#059669">Rs.' + Number(g.students.length * (g.route.amount || 0)).toLocaleString() + '/month</td>' +
    '</tr>';
  }).join('');

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<title>Bus Roster \u2014 ' + escH(d.busNumber || '') + '</title>' +
    '<style>' +
      '*{box-sizing:border-box;margin:0;padding:0}' +
      'body{font-family:"Segoe UI",Arial,sans-serif;background:#eef2ff;padding:28px;color:#0f172a}' +
      '.wrap{max-width:980px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 10px 40px rgba(99,102,241,.18)}' +
      '.hdr{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;padding:26px 32px;position:relative;overflow:hidden}' +
      '.hdr::before{content:"";position:absolute;right:-40px;top:-40px;width:200px;height:200px;border-radius:50%;background:rgba(255,255,255,.06)}' +
      '.hdr-title{font-size:22px;font-weight:900;margin-bottom:4px;position:relative}' +
      '.hdr-sub{font-size:11px;opacity:.75;position:relative}' +
      '.body{padding:26px 32px}' +
      '.info-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:22px}' +
      '.ibox{background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:10px;padding:11px 14px}' +
      '.il{font-size:9px;text-transform:uppercase;letter-spacing:.09em;color:#94a3b8;font-weight:700;margin-bottom:3px}' +
      '.iv{font-size:14px;font-weight:800;color:#1e293b}' +
      '.iv.green{color:#059669;font-size:16px}' +
      '.sec-lbl{font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin:16px 0 9px;display:flex;align-items:center;gap:8px}' +
      '.sec-lbl::after{content:"";flex:1;height:1px;background:#e2e8f0;margin-left:4px}' +
      'table.main-tbl{width:100%;border-collapse:collapse;border:1.5px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:22px}' +
      'table.main-tbl thead tr{background:linear-gradient(135deg,#4f46e5,#7c3aed)}' +
      'table.main-tbl thead th{padding:10px 8px;font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:#fff;font-weight:800;text-align:left}' +
      'table.main-tbl tbody tr:nth-child(even){background:#f8fafc}' +
      'table.main-tbl tbody td{padding:9px 8px;border-bottom:1px solid #f1f5f9;vertical-align:middle;font-size:12px;overflow-wrap:break-word}' +
      'table.rev-tbl{width:100%;border-collapse:collapse;border:1.5px solid #e2e8f0;border-radius:10px;overflow:hidden}' +
      'table.rev-tbl thead tr{background:linear-gradient(135deg,#059669,#10b981)}' +
      'table.rev-tbl thead th{padding:9px 11px;font-size:9px;text-transform:uppercase;letter-spacing:.09em;color:#fff;font-weight:800;text-align:left}' +
      'table.rev-tbl tbody td{padding:9px 11px;border-bottom:1px solid #f1f5f9;font-size:12px}' +
      '.tr-tot td{background:#f0fdf4;font-weight:900;font-size:13px;color:#059669;border-top:2px solid #bbf7d0;font-family:monospace}' +
      '.foot{border-top:2px dashed #e2e8f0;padding:18px 32px;display:flex;justify-content:space-between;align-items:flex-end;background:#fafbff}' +
      '.sig{text-align:center}.sig-line{width:130px;border-top:1.5px solid #cbd5e1;margin-bottom:4px}' +
      '.sig-lbl{font-size:10px;color:#94a3b8;font-weight:600}' +
      '.pabtn{display:flex;justify-content:center;gap:12px;padding:16px 32px 24px}' +
      '.pabtn button{border-radius:9px;padding:10px 24px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;border:none}' +
      '@page{size:A4 landscape;margin:8mm}@media print{body{background:#fff;padding:0}.wrap{box-shadow:none;border-radius:0;max-width:none}.pabtn{display:none!important}}' +
    '</style></head><body>' +
    '<div class="wrap">' +

    '<div class="hdr">' +
      '<div class="hdr-title">&#127979; ' + escH(schoolTitle()) + ' \u2014 Bus Roster</div>' +
      '<div class="hdr-sub">' +
        'Bus: <b>' + escH(d.busNumber || 'No No.') + '</b>' +
        ' &nbsp;&middot;&nbsp; Routes: <b>' + escH(routeNames) + '</b>' +
        ' &nbsp;&middot;&nbsp; ' + dateStr +
      '</div>' +
    '</div>' +

    '<div class="body">' +

      '<div class="info-grid">' +
        '<div class="ibox"><div class="il">Bus Number</div><div class="iv">' + escH(d.busNumber || 'Not Set') + '</div></div>' +
        '<div class="ibox"><div class="il">Driver Name</div><div class="iv">' + escH(d.driverName) + '</div></div>' +
        '<div class="ibox"><div class="il">Driver Contact</div><div class="iv">' + escH(d.driverContact) + '</div></div>' +
        '<div class="ibox"><div class="il">Capacity</div><div class="iv">' + (d.capacity ? d.capacity + ' seats' : 'Not set') + '</div></div>' +
        '<div class="ibox"><div class="il">Total Students</div><div class="iv">' + nStudents(totalStudents) + '</div></div>' +
        '<div class="ibox"><div class="il">Est. Monthly Revenue</div><div class="iv green">Rs.' + monthlyRevenue.toLocaleString() + '</div></div>' +
      '</div>' +

      '<div class="sec-lbl">Student Roster &nbsp;<span style="color:#4f46e5;font-size:13px;font-weight:900">' + nStudents(totalStudents) + '</span></div>' +

      '<table class="main-tbl"><thead><tr>' +
        '<th style="width:34px">#</th>' +
        '<th>Student Name</th>' +
        '<th>Class</th>' +
        '<th>Father\'s Name</th>' +
        '<th>Contact</th>' +
        '<th>Route</th>' +
        '<th>Transport Fee</th>' +
        '<th style="width:90px">Signature</th>' +
      '</tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="8" style="text-align:center;padding:18px;color:#94a3b8">No students assigned.</td></tr>') + '</tbody>' +
      '</table>' +

      '<div class="sec-lbl">Route-wise Revenue Summary</div>' +
      '<table class="rev-tbl"><thead><tr>' +
        '<th>Route</th><th>Students</th><th>Fee per Student</th><th>Monthly Revenue</th>' +
      '</tr></thead><tbody>' +
        revRows +
        '<tr class="tr-tot">' +
          '<td colspan="2">Total</td>' +
          '<td>' + nStudents(totalStudents) + '</td>' +
          '<td>Rs.' + monthlyRevenue.toLocaleString() + '/month</td>' +
        '</tr>' +
      '</tbody></table>' +

    '</div>' +

    '<div class="foot">' +
      '<div>' +
        '<div style="font-size:11px;color:#64748b;font-weight:700">Hello School &middot; Transport Management &middot; ' + escH(currentSession || '') + '</div>' +
        '<div style="font-size:10px;color:#94a3b8;margin-top:3px">Printed: ' + dateStr + '</div>' +
      '</div>' +
      '<div class="sig"><div class="sig-line"></div><div class="sig-lbl">Authorised Signatory</div></div>' +
    '</div>' +

    '<div class="pabtn">' +
      '<button style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff" onclick="window.print()">&#128424; Print Roster</button>' +
      '<button style="background:#f1f5f9;color:#475569;border:1.5px solid #e2e8f0" onclick="window.close()">Close</button>' +
    '</div>' +

    '</div></body></html>';

  var w = window.open('', '_blank', 'width=990,height=980');
  if (!w) { toast('Please allow popups to print', 'error'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

async function exportBusDirectoryExcel() {
  var d = window._busDirRosterData;
  if (!d) return;

  var totalStudents  = d.routeGroups.reduce(function(s, g) { return s + g.students.length; }, 0);
  var monthlyRevenue = d.routeGroups.reduce(function(s, g) {
    return s + g.students.length * (g.route.amount || 0);
  }, 0);

  var workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hello School';
  workbook.created = new Date();

  var sheetName = ('Bus ' + (d.busNumber || 'Roster')).slice(0, 31);
  var ws = workbook.addWorksheet(sheetName);

  ws.columns = [
    { width: 5  },   // #
    { width: 26 },   // Student Name
    { width: 14 },   // Class
    { width: 26 },   // Father's Name
    { width: 18 },   // Contact
    { width: 22 },   // Route
    { width: 18 },   // Transport Fee
    { width: 22 },   // Signature
  ];

  var C = {
    purple:      'FF4F46E5',
    purple2:     'FF7C3AED',
    lightPurple: 'FFEEF2FF',
    white:       'FFFFFFFF',
    gray:        'FFF8FAFC',
    darkText:    'FF0F172A',
    mutedText:   'FF94A3B8',
    orange:      'FFEA580C',
    lightOrange: 'FFFFF7ED',
    green:       'FF059669',
    lightGreen:  'FFF0FDF4',
    sectionBg:   'FFFFEDD5',
    sectionBdr:  'FFFED7AA',
  };

  function mkFill(argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } }; }
  function mkFont(opts) { return Object.assign({ name: 'Arial' }, opts); }
  function mkBorder(col) {
    var s = { style: 'thin', color: { argb: col || 'FFE2E8F0' } };
    return { top: s, left: s, bottom: s, right: s };
  }
  function mkAlign(h, v) { return { horizontal: h || 'left', vertical: v || 'middle', wrapText: false }; }

  function mergeStyle(r1, c1, r2, c2, val, fontOpts, fillArgb, alignH) {
    var addr = ws.getCell(r1, c1).address + ':' + ws.getCell(r2, c2).address;
    ws.mergeCells(addr);
    var cell = ws.getCell(r1, c1);
    cell.value     = val;
    cell.font      = mkFont(fontOpts);
    cell.fill      = mkFill(fillArgb);
    cell.alignment = mkAlign(alignH || 'left', 'middle');
    return cell;
  }

  var row = 1;

  // ── Row 1: Big header ──
  ws.getRow(row).height = 40;
  mergeStyle(row, 1, row, 8, '🏫  ' + schoolTitle() + ' — Bus Roster',
    { bold: true, size: 16, color: { argb: C.white } }, C.purple, 'center');
  row++;

  // ── Row 2: Bus number title ──
  ws.getRow(row).height = 26;
  mergeStyle(row, 1, row, 8, 'Bus: ' + (d.busNumber || 'No Bus No.'),
    { bold: true, size: 13, color: { argb: C.white } }, C.purple2, 'center');
  row++;

  // ── Row 3: Session | Date ──
  ws.getRow(row).height = 20;
  var a3a = ws.getCell(row, 1).address + ':' + ws.getCell(row, 4).address;
  ws.mergeCells(a3a);
  var c3a = ws.getCell(row, 1);
  c3a.value = 'Session: ' + (currentSession || '');
  c3a.font  = mkFont({ size: 10, color: { argb: C.darkText } });
  c3a.fill  = mkFill(C.lightPurple);
  c3a.alignment = mkAlign('left', 'middle');

  var a3b = ws.getCell(row, 5).address + ':' + ws.getCell(row, 8).address;
  ws.mergeCells(a3b);
  var c3b = ws.getCell(row, 5);
  c3b.value = 'Printed: ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  c3b.font  = mkFont({ size: 10, color: { argb: C.darkText } });
  c3b.fill  = mkFill(C.lightPurple);
  c3b.alignment = mkAlign('right', 'middle');
  row++;

  // ── Spacer ──
  ws.getRow(row).height = 10;
  row++;

  // ── Bus Info block ──
  ws.getRow(row).height = 18;
  mergeStyle(row, 1, row, 8, 'BUS INFORMATION',
    { bold: true, size: 9, color: { argb: C.purple } }, C.lightPurple, 'left');
  row++;

  var infoData = [
    ['Bus Number',    d.busNumber    || '—'],
    ['Driver Name',   d.driverName   || '—'],
    ['Driver Contact', String(d.driverContact || '—')],
    ['Capacity',      d.capacity ? d.capacity + ' seats' : 'Not set'],
    ['Total Students', totalStudents + ' students'],
    ['Est. Monthly Revenue', 'Rs.' + monthlyRevenue.toLocaleString()],
  ];

  for (var i = 0; i < infoData.length; i += 2) {
    ws.getRow(row).height = 20;

    var lc1 = ws.getCell(row, 1);
    lc1.value = infoData[i][0];
    lc1.font  = mkFont({ bold: true, size: 9, color: { argb: C.mutedText } });
    lc1.fill  = mkFill(C.gray);
    lc1.alignment = mkAlign('left', 'middle');

    var av1 = ws.getCell(row, 2).address + ':' + ws.getCell(row, 4).address;
    ws.mergeCells(av1);
    var vc1 = ws.getCell(row, 2);
    vc1.value = infoData[i][1];
    vc1.font  = mkFont({ bold: true, size: 11, color: { argb: i === 10 ? C.green : C.darkText } });
    vc1.fill  = mkFill(C.white);
    vc1.alignment = mkAlign('left', 'middle');

    if (infoData[i + 1]) {
      var lc2 = ws.getCell(row, 5);
      lc2.value = infoData[i + 1][0];
      lc2.font  = mkFont({ bold: true, size: 9, color: { argb: C.mutedText } });
      lc2.fill  = mkFill(C.gray);
      lc2.alignment = mkAlign('left', 'middle');

      var av2 = ws.getCell(row, 6).address + ':' + ws.getCell(row, 8).address;
      ws.mergeCells(av2);
      var vc2 = ws.getCell(row, 6);
      vc2.value = infoData[i + 1][1];
      vc2.font  = mkFont({ bold: true, size: 11, color: { argb: i === 8 ? C.green : C.darkText } });
      vc2.fill  = mkFill(C.white);
      vc2.alignment = mkAlign('left', 'middle');
    }
    row++;
  }

  ws.getRow(row).height = 10;
  row++;

  // ── Student Roster header ──
  ws.getRow(row).height = 18;
  mergeStyle(row, 1, row, 8,
    'STUDENT ROSTER — ' + totalStudents + ' STUDENT' + (totalStudents !== 1 ? 'S' : ''),
    { bold: true, size: 9, color: { argb: C.purple } }, C.lightPurple, 'left');
  row++;

  // ── Loop route groups ──
  var serial = 1;

  d.routeGroups.forEach(function(g) {
    if (!g.students.length) return;

    // Route section header
    ws.getRow(row).height = 22;
    var routeLabel = '🚌  ' + g.route.name + '   ' + g.route.from + ' → ' + g.route.to +
      '     Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month  ×  ' +
      g.students.length + ' students  =  Rs.' +
      Number(g.students.length * (g.route.amount || 0)).toLocaleString() + '/month';

    mergeStyle(row, 1, row, 8, routeLabel,
      { bold: true, size: 10, color: { argb: C.orange } }, C.sectionBg, 'left');
    row++;

    // Column headers for this group
    ws.getRow(row).height = 24;
    var colHeaders = ['#', 'Student Name', 'Class', "Father's Name", 'Contact', 'Route', 'Transport Fee', 'Signature'];
    colHeaders.forEach(function(h, ci) {
      var cell = ws.getCell(row, ci + 1);
      cell.value     = h;
      cell.font      = mkFont({ bold: true, size: 9, color: { argb: C.white } });
      cell.fill      = mkFill(C.purple);
      cell.alignment = mkAlign('center', 'middle');
      cell.border    = mkBorder('FF4F46E5');
    });
    row++;

    // Student rows
    g.students.forEach(function(s, idx) {
      ws.getRow(row).height = 22;
      var rowFill = idx % 2 === 1 ? C.gray : C.white;
      var vals = [
        serial++,
        s.name || '',
        s.class || '',
        s.fatherName || '',
        String(s.phone || ''),
        g.route.name,
        'Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month',
        ''
      ];
      vals.forEach(function(v, ci) {
        var cell = ws.getCell(row, ci + 1);
        cell.value     = v;
        cell.font      = mkFont({
          size: 10,
          color: { argb: ci === 6 ? C.green : C.darkText },
          bold: ci === 1 || ci === 6
        });
        cell.fill      = mkFill(rowFill);
        cell.alignment = mkAlign(ci === 0 ? 'center' : 'left', 'middle');
        cell.border    = mkBorder();
      });
      row++;
    });

    ws.getRow(row).height = 8;
    row++;
  });

  // ── Revenue Summary ──
  ws.getRow(row).height = 18;
  mergeStyle(row, 1, row, 8, 'ROUTE-WISE REVENUE SUMMARY',
    { bold: true, size: 9, color: { argb: C.green } }, C.lightGreen, 'left');
  row++;

  // Revenue header
  ws.getRow(row).height = 22;
  var revHeaders = ['Route', 'Path', 'Students', 'Fee / Student', 'Monthly Revenue'];
  revHeaders.forEach(function(h, ci) {
    var cell = ws.getCell(row, ci + 1);
    cell.value     = h;
    cell.font      = mkFont({ bold: true, size: 9, color: { argb: C.white } });
    cell.fill      = mkFill(C.green);
    cell.alignment = mkAlign('center', 'middle');
    cell.border    = mkBorder('FF059669');
  });
  row++;

  d.routeGroups.forEach(function(g, idx) {
    ws.getRow(row).height = 20;
    var revFill = idx % 2 === 1 ? C.gray : C.white;
    var revVals = [
      g.route.name,
      g.route.from + ' → ' + g.route.to,
      g.students.length,
      'Rs.' + Number(g.route.amount || 0).toLocaleString() + '/month',
      'Rs.' + Number(g.students.length * (g.route.amount || 0)).toLocaleString() + '/month'
    ];
    revVals.forEach(function(v, ci) {
      var cell = ws.getCell(row, ci + 1);
      cell.value     = v;
      cell.font      = mkFont({ size: 10, color: { argb: ci === 4 ? C.green : C.darkText }, bold: ci === 4 });
      cell.fill      = mkFill(revFill);
      cell.alignment = mkAlign(ci === 2 ? 'center' : 'left', 'middle');
      cell.border    = mkBorder();
    });
    row++;
  });

  // Total row
  ws.getRow(row).height = 24;
  var totVals = ['TOTAL', '', totalStudents + ' students', '', 'Rs.' + monthlyRevenue.toLocaleString() + '/month'];
  totVals.forEach(function(v, ci) {
    var cell = ws.getCell(row, ci + 1);
    cell.value     = v;
    cell.font      = mkFont({ bold: true, size: 11, color: { argb: ci === 4 ? C.green : C.darkText } });
    cell.fill      = mkFill(C.lightGreen);
    cell.alignment = mkAlign(ci === 2 ? 'center' : 'left', 'middle');
    cell.border    = mkBorder('FF059669');
  });
  row++;

  // ── Footer ──
  ws.getRow(row).height = 20;
  var afL = ws.getCell(row, 1).address + ':' + ws.getCell(row, 5).address;
  ws.mergeCells(afL);
  var fL = ws.getCell(row, 1);
  fL.value     = 'Hello School · Transport Management · ' + (currentSession || '');
  fL.font      = mkFont({ size: 9, color: { argb: C.mutedText }, italic: true });
  fL.fill      = mkFill(C.lightPurple);
  fL.alignment = mkAlign('left', 'middle');

  var afR = ws.getCell(row, 6).address + ':' + ws.getCell(row, 8).address;
  ws.mergeCells(afR);
  var fR = ws.getCell(row, 6);
  fR.value     = 'Authorised Signatory';
  fR.font      = mkFont({ size: 9, color: { argb: C.mutedText } });
  fR.fill      = mkFill(C.lightPurple);
  fR.alignment = mkAlign('center', 'middle');

  // ── Download ──
  var buffer = await workbook.xlsx.writeBuffer();
  var blob   = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var url    = URL.createObjectURL(blob);
  var a      = document.createElement('a');
  a.href     = url;
  a.download = ('Bus_' + (d.busNumber || 'Roster')).replace(/[^a-z0-9]/gi, '_') + '.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Excel file downloaded');
}

function loadClassTransportSummary() {
  var el = document.getElementById('class-transport-summary-container');
  if (!el) return;
  el.innerHTML = '<div class="fm-empty" style="padding:10px 0"><div class="ei">&#9203;</div>Loading...</div>';

  var studentsPromise = allStudents.length ? Promise.resolve() : loadAllStudents();

  return Promise.all([studentsPromise, loadRoster()]).then(function(got) {
    // studentId → route
    var assignMap = {};
    (got[1].data || []).forEach(function(rt) {
      var put = function(s) { assignMap[String(s._id)] = { routeName: rt.name, routeId: rt._id }; };
      (rt.unassigned || []).forEach(put);
      (rt.buses || []).forEach(function(b) { b.students.forEach(put); });
    });

    // Group by class
    var classMap = {};
    allStudents.forEach(function(s) {
      var cid = s.classId && s.classId._id ? String(s.classId._id) : String(s.classId || 'unknown');
      var cn  = (s.classId && s.classId.className) || 'Unknown Class';
      if (!classMap[cid]) classMap[cid] = { className: cn, students: [] };
      classMap[cid].students.push({
        id: String(s._id), name: s.name, rollNo: s.rollNo,
        route: assignMap[String(s._id)] || null
      });
    });

    var entries = Object.keys(classMap).map(function(cid) {
      return { cid: cid, className: classMap[cid].className, students: classMap[cid].students };
    }).sort(function(a, b) { return classPlace(a.cid) - classPlace(b.cid); });

    if (!entries.length) { el.innerHTML = '<div class="fm-empty">No students found.</div>'; return; }

    el.innerHTML = entries.map(function(cls) {
      var assigned   = cls.students.filter(function(s) { return s.route; });
      var unassigned = cls.students.filter(function(s) { return !s.route; });

      var unassignedRows = unassigned.map(function(s) {
        return '<div class="cts-stu-row" style="background:var(--red-bg);border:1.5px solid var(--red-border)">' +
          '<div style="width:26px;height:26px;border-radius:7px;background:#ef4444;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#fff;flex-shrink:0">' + s.name.charAt(0).toUpperCase() + '</div>' +
          '<div style="flex:1"><div style="font-size:13px;font-weight:800">' + escH(s.name) + '</div>' +
          (s.rollNo ? '<div style="font-size:10px;color:var(--text3)">Roll ' + s.rollNo + '</div>' : '') + '</div>' +
          '<span style="font-size:10px;font-weight:800;color:var(--red);background:var(--red-bg);border:1px solid var(--red-border);border-radius:5px;padding:2px 8px">No Route</span>' +
          '</div>';
      }).join('');

      var assignedRows = assigned.map(function(s) {
        return '<div class="cts-stu-row" style="background:var(--green-bg);border:1.5px solid var(--green-border)">' +
          '<div style="width:26px;height:26px;border-radius:7px;background:#10b981;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#fff;flex-shrink:0">' + s.name.charAt(0).toUpperCase() + '</div>' +
          '<div style="flex:1"><div style="font-size:13px;font-weight:800">' + escH(s.name) + '</div>' +
          (s.rollNo ? '<div style="font-size:10px;color:var(--text3)">Roll ' + s.rollNo + '</div>' : '') + '</div>' +
          '<span style="font-size:11px;font-weight:800;color:#059669;background:var(--green-bg);border:1.5px solid var(--green-border);border-radius:6px;padding:3px 10px">&#128652; ' + escH(s.route.routeName) + '</span>' +
          '</div>';
      }).join('');

      return '<div class="cts-item" id="cts-' + cls.cid + '">' +
        '<div class="cts-header" onclick="toggleCtsItem(\'' + cls.cid + '\')">' +
          '<div style="width:34px;height:34px;border-radius:9px;background:var(--brand-grad);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:900;color:#fff;flex-shrink:0">' + cls.className.charAt(0).toUpperCase() + '</div>' +
          '<div style="flex:1">' +
            '<div style="font-size:14px;font-weight:800">' + escH(cls.className) + '</div>' +
            '<div style="font-size:11px;color:var(--text3);font-weight:600">' + cls.students.length + ' students total</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
            '<span style="background:var(--green-bg);color:#059669;border:1.5px solid var(--green-border);border-radius:6px;padding:3px 9px;font-size:11px;font-weight:800">&#10003; ' + assigned.length + ' assigned</span>' +
            (unassigned.length > 0
              ? '<span style="background:var(--amber-bg);color:#92400e;border:1.5px solid var(--amber-border);border-radius:6px;padding:3px 9px;font-size:11px;font-weight:800">&#9888; ' + unassigned.length + ' not assigned</span>'
              : '<span style="background:var(--green-bg);color:#059669;border:1.5px solid var(--green-border);border-radius:6px;padding:3px 9px;font-size:11px;font-weight:800">All set</span>'
            ) +
          '</div>' +
          '<div style="font-size:10px;color:var(--text3);margin-left:5px;transition:transform .25s" id="cts-chev-' + cls.cid + '">&#9660;</div>' +
        '</div>' +
        '<div class="cts-body" id="ctsb-' + cls.cid + '">' +
          (unassigned.length
            ? '<div style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:var(--red);margin-bottom:8px;display:flex;align-items:center;gap:6px">Not assigned<span style="flex:1;height:1px;background:#fecaca"></span></div>' + unassignedRows
            : '') +
          (assigned.length
            ? '<div style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:#059669;margin:' + (unassigned.length ? '14px' : '0') + ' 0 8px;display:flex;align-items:center;gap:6px">Assigned to routes<span style="flex:1;height:1px;background:var(--green-border)"></span></div>' + assignedRows
            : '') +
        '</div>' +
      '</div>';
    }).join('');

  }).catch(function(e) {
    el.innerHTML = '<div class="fm-empty">Failed: ' + escH(e.message) + '</div>';
  });
}

function toggleCtsItem(cid) {
  var item = document.getElementById('cts-'      + cid);
  var body = document.getElementById('ctsb-'     + cid);
  var chev = document.getElementById('cts-chev-' + cid);
  if (!body) return;
  var open = item.classList.toggle('cts-open');
  body.style.display        = open ? 'block' : 'none';
  if (chev) chev.style.transform = open ? 'rotate(180deg)' : '';
}

// ── Helper to group rows exactly like the screen UI ──
function groupReportRows(rows) {
  var groups = [];
  var bulkSeen = {};
  rows.forEach(function(r) {
    if (r.bulkGroupId) {
      if (bulkSeen[r.bulkGroupId] !== undefined) { groups[bulkSeen[r.bulkGroupId]].push(r); } 
      else { bulkSeen[r.bulkGroupId] = groups.length; groups.push([r]); }
    } else { groups.push([r]); }
  });
  return groups;
}

// ── Print Full Collection Report PDF (FIXED GROUPING) ──
function printCollectionReport() {
  var from = document.getElementById('rpt-from').value;
  var to   = document.getElementById('rpt-to').value;
  var allVisible = rptFilteredReg.concat(rptFilteredTrn);

  if (!allVisible.length) { toast('No data to print', 'error'); return; }

  function sh(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  var dateLabel = from === to ? from : from + ' to ' + to;

  // KPI & Received By Summaries
  var kpiHtml =
    '<div class="kpi"><div class="kl">Total Collected</div><div class="kv">Rs.' + Number(rptSummary.totalCollected || 0).toLocaleString('en-IN') + '</div></div>' +
    '<div class="kpi"><div class="kl">Cash</div><div class="kv">Rs.' + Number(rptSummary.totalCash || 0).toLocaleString('en-IN') + '</div></div>' +
    '<div class="kpi"><div class="kl">Online</div><div class="kv">Rs.' + Number(rptSummary.totalOnline || 0).toLocaleString('en-IN') + '</div></div>' +
    '<div class="kpi"><div class="kl">Regular Fees</div><div class="kv">Rs.' + Number(rptSummary.totalRegular || 0).toLocaleString('en-IN') + '</div></div>' +
    '<div class="kpi"><div class="kl">Transport</div><div class="kv">Rs.' + Number(rptSummary.totalTransport || 0).toLocaleString('en-IN') + '</div></div>' +
    '<div class="kpi"><div class="kl">Students Paid</div><div class="kv">' + (rptSummary.uniqueStudents || 0) + '</div></div>';

  var recvList = rptSummary.receivedBySummary || [];
  var recvHtml = recvList.length
    ? '<div class="stitle">Cash Collected By</div>' +
      '<table class="recv-tbl"><thead><tr><th>Name</th><th>Receipts</th><th>Amount</th></tr></thead><tbody>' +
      recvList.map(function(r) {
        return '<tr><td><b>' + sh(r.name) + '</b></td><td>' + r.count + ' receipts</td>' +
          '<td style="font-family:monospace;font-weight:800;color:#4f46e5">Rs.' + Number(r.amount).toLocaleString('en-IN') + '</td></tr>';
      }).join('') +
      '</tbody></table>'
    : '';

  // ── Regular table HTML (Now grouped using bulkGroupId!)
  var regHtml = '';
  if (rptFilteredReg.length) {
    var regGroups = groupReportRows(rptFilteredReg);
    var regRows = regGroups.map(function(grp, i) {
      var first = grp[0];
      var uniqueMonths = [];
      grp.forEach(function(r) { if (uniqueMonths.indexOf(r.monthName) === -1) uniqueMonths.push(r.monthName); });
      var isBulk = uniqueMonths.length > 1;
      
      var seenFHs = {};
      var uniqueFHList = [];
      grp.forEach(function(r) {
          if (!seenFHs[r.feeHeadName]) {
              seenFHs[r.feeHeadName] = true;
              uniqueFHList.push({ name: r.feeHeadName, color: r.feeHeadColor });
          }
      });
      var fhHtml = uniqueFHList.map(function(fh) {
          var dotColor = RPT_DOT_COLORS[fh.color] || '#6366f1';
          return '<span style="display:inline-flex;align-items:center;gap:3px"><span style="width:7px;height:7px;border-radius:50%;background:' + dotColor + ';display:inline-block;flex-shrink:0"></span>' + sh(fh.name) + '</span>';
      }).join('<br>');

      var monthHtml = uniqueMonths.join(', ');
      var totalAmt = grp.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);

      return '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + sh(first.paidTime) + '<br><span style="font-size:9px;color:#94a3b8">' + sh(first.paidDate) + '</span></td>' +
        '<td><b>' + sh(first.studentName) + '</b>' + (first.rollNo && first.rollNo !== '-' ? '<br><span style="font-size:9px;color:#94a3b8">Roll ' + sh(first.rollNo) + '</span>' : '') + '</td>' +
        '<td>' + sh(first.className) + '</td>' +
        '<td>' + sh(first.fatherName) + '</td>' +
        '<td>' + sh(first.phone !== '-' ? first.phone : '—') + '</td>' +
        '<td>' + fhHtml + (isBulk ? '<br><span style="background:#f5f3ff;color:#7c3aed;border-radius:3px;padding:1px 4px;font-size:8px;font-weight:800;display:inline-block;margin-top:2px">BULK (' + uniqueMonths.length + ' months)</span>' : '') + '</td>' +
        '<td>' + sh(monthHtml) + '</td>' +
        '<td style="font-family:monospace;font-weight:700">Rs.' + Number(totalAmt).toLocaleString('en-IN') + '</td>' +
        '<td>' + (first.paymentSource === 'cash' ? 'Cash' : (first.paymentSource === 'manual_online' ? 'Desk Online' : 'Online')) + '</td>' +
        '<td><b>' + sh(first.receivedBy) + '</b></td>' +
      '</tr>';
    }).join('');

    regHtml = '<div class="stitle">Regular Fee Collections (' + rptFilteredReg.length + ')</div>' +
      '<table><thead><tr><th>#</th><th>Time</th><th>Student</th><th>Class</th><th>Father</th><th>Contact</th><th>Fee Head</th><th>Month</th><th>Amount</th><th>Mode</th><th>Received By</th></tr></thead>' +
      '<tbody>' + regRows +
      '<tr class="tr-tot"><td colspan="8">Total Regular</td><td colspan="3" style="font-family:monospace">Rs.' + Number(rptSummary.totalRegular || 0).toLocaleString('en-IN') + '</td></tr>' +
      '</tbody></table>';
  }

  // ── Transport table HTML (Now grouped using bulkGroupId!)
  var trnHtml = '';
  if (rptFilteredTrn.length) {
    var trnGroups = groupReportRows(rptFilteredTrn);
    var trnRows = trnGroups.map(function(grp, i) {
      var first = grp[0];
      var uniqueMonths = [];
      grp.forEach(function(r) { if (uniqueMonths.indexOf(r.monthName) === -1) uniqueMonths.push(r.monthName); });
      var isBulk = uniqueMonths.length > 1;
      var monthHtml = uniqueMonths.join(', ');
      var totalAmt = grp.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);

      return '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + sh(first.paidTime) + '<br><span style="font-size:9px;color:#94a3b8">' + sh(first.paidDate) + '</span></td>' +
        '<td><b>' + sh(first.studentName) + '</b>' + (first.rollNo && first.rollNo !== '-' ? '<br><span style="font-size:9px;color:#94a3b8">Roll ' + sh(first.rollNo) + '</span>' : '') + '</td>' +
        '<td>' + sh(first.className) + '</td>' +
        '<td>' + sh(first.fatherName) + '</td>' +
        '<td>' + sh(first.phone !== '-' ? first.phone : '—') + '</td>' +
        '<td>' + sh(first.routeName) + '<br><span style="font-size:9px;color:#94a3b8">' + sh(first.routeFrom) + ' \u2192 ' + sh(first.routeTo) + '</span>' + 
        (isBulk ? '<br><span style="background:#fff7ed;color:#ea580c;border-radius:3px;padding:1px 4px;font-size:8px;font-weight:800;display:inline-block;margin-top:2px">BULK (' + uniqueMonths.length + ' months)</span>' : '') + '</td>' +
        '<td style="font-weight:800;color:#4f46e5">' + sh(first.busNumber !== '-' ? first.busNumber : '—') + '</td>' +
        '<td>' + sh(first.driverName !== '-' ? first.driverName : '—') + '</td>' +
        '<td>' + sh(monthHtml) + '</td>' +
        '<td style="font-family:monospace;font-weight:700">Rs.' + Number(totalAmt).toLocaleString('en-IN') + '</td>' +
        '<td>' + (first.paymentSource === 'cash' ? 'Cash' : (first.paymentSource === 'manual_online' ? 'Desk Online' : 'Online')) + '</td>' +
        '<td><b>' + sh(first.receivedBy) + '</b></td>' +
      '</tr>';
    }).join('');

    trnHtml = '<div class="stitle">Transport Fee Collections (' + rptFilteredTrn.length + ')</div>' +
      '<table class="trn-tbl"><thead><tr><th>#</th><th>Time</th><th>Student</th><th>Class</th><th>Father</th><th>Contact</th><th>Route</th><th>Bus No.</th><th>Driver</th><th>Month</th><th>Amount</th><th>Mode</th><th>Received By</th></tr></thead>' +
      '<tbody>' + trnRows +
      '<tr class="tr-tot"><td colspan="9">Total Transport</td><td colspan="3" style="font-family:monospace">Rs.' + Number(rptSummary.totalTransport || 0).toLocaleString('en-IN') + '</td></tr>' +
      '</tbody></table>';
  }

  var css = [
    '*{box-sizing:border-box;margin:0;padding:0}',
    'body{font-family:"Segoe UI",Arial,sans-serif;background:#f1f5f9;padding:24px;color:#0f172a}',
    '.wrap{max-width:1150px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 8px 40px rgba(0,0,0,.12)}',
    '.hdr{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;padding:22px 28px}',
    '.hdr h1{font-size:19px;font-weight:900;margin-bottom:3px}',
    '.hdr p{font-size:11px;opacity:.75}',
    '.kpi-row{display:grid;grid-template-columns:repeat(6,1fr);border-bottom:1px solid #e2e8f0}',
    '.kpi{padding:12px 14px;border-right:1px solid #e2e8f0;text-align:center}',
    '.kpi:last-child{border-right:none}',
    '.kl{font-size:8px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:#94a3b8;margin-bottom:4px}',
    '.kv{font-size:14px;font-weight:900;color:#1e293b;font-family:monospace}',
    '.body{padding:20px 28px}',
    '.stitle{font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin:16px 0 9px;display:flex;align-items:center;gap:8px}',
    '.stitle::after{content:"";flex:1;height:1px;background:#e2e8f0}',
    'table{width:100%;border-collapse:collapse;font-size:10px;margin-bottom:14px}',
    'thead tr{background:linear-gradient(135deg,#4f46e5,#7c3aed)}',
    'thead th{padding:7px 8px;font-size:8px;font-weight:800;text-transform:uppercase;color:#fff;text-align:left;white-space:nowrap}',
    'tbody tr:nth-child(even){background:#f8fafc}',
    'tbody td{padding:7px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top}',
    '.tr-tot td{font-weight:900;background:#eef2ff;color:#4f46e5;font-size:11px}',
    '.recv-tbl thead tr{background:linear-gradient(135deg,#059669,#10b981)}',
    '.trn-tbl thead tr{background:linear-gradient(135deg,#ea580c,#f97316)}',
    '.foot{padding:12px 28px;background:#f8fafc;border-top:1px dashed #e2e8f0;font-size:10px;color:#94a3b8;display:flex;justify-content:space-between}',
    '.pabtn{display:flex;justify-content:center;gap:10px;padding:14px 28px 20px}',
    '.pabtn button{border-radius:8px;padding:9px 22px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;border:none}',
    '@media print{body{padding:0;background:#fff}.wrap{box-shadow:none;border-radius:0}.pabtn{display:none!important}}'
  ].join('');

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Fee Collection Report</title><style>' + css + '</style></head><body>' +
    '<div class="wrap">' +
    '<div class="hdr">' +
      '<h1>&#128202; Fee Collection Report &mdash; ' + escH(schoolTitle()) + '</h1>' +
      '<p>Date Range: ' + sh(dateLabel) + ' &nbsp;&middot;&nbsp; Session: ' + sh(currentSession) + ' &nbsp;&middot;&nbsp; Generated: ' + new Date().toLocaleString('en-IN') + '</p>' +
    '</div>' +
    '<div class="kpi-row">' + kpiHtml + '</div>' +
    '<div class="body">' + recvHtml + regHtml + trnHtml + '</div>' +
    '<div class="foot">' +
      '<span>Hello School &middot; Fee Management &middot; ' + sh(currentSession) + '</span>' +
      '<span>Grand Total: Rs.' + Number(rptSummary.totalCollected || 0).toLocaleString('en-IN') + '</span>' +
    '</div>' +
    '<div class="pabtn">' +
      '<button style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff" onclick="window.print()">&#128424;&nbsp; Print Report</button>' +
      '<button style="background:#f1f5f9;color:#475569;border:1.5px solid #e2e8f0!important" onclick="window.close()">Close</button>' +
    '</div>' +
    '</div></body></html>';

  var w = window.open('', '_blank', 'width=1150,height=900');
  if (!w) { toast('Please allow popups to print', 'error'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

async function exportCollectionExcel() {
  // Check which types of data are currently visible based on user filters
  var hasReg = rptFilteredReg.length > 0;
  var hasTrn = rptFilteredTrn.length > 0;

  if (!hasReg && !hasTrn) { toast('No data to export', 'error'); return; }

  var from = document.getElementById('rpt-from').value;
  var to   = document.getElementById('rpt-to').value;
  var dateLabel = from === to ? from : from + ' to ' + to;

  var workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hello School';

  function mkFont(opts) { return Object.assign({ name: 'Arial' }, opts); }
  function mkFill(argb) { return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb } }; }

  var ws = workbook.addWorksheet('Collection Report');

  // 1. DYNAMIC COLUMNS & HEADERS
  var cols = [
    { width: 6,  key: 'sn' },     // #
    { width: 18, key: 'time' },   // Date & Time
    { width: 25, key: 'name' },   // Student Name
    { width: 12, key: 'roll' },   // Roll No
    { width: 15, key: 'class' },  // Class
    { width: 25, key: 'fname' },  // Father's Name
    { width: 15, key: 'phone' }   // Contact
  ];
  var headers = ['#', 'Date & Time', 'Student Name', 'Roll No', 'Class', 'Father\'s Name', 'Contact'];

  // Adjust middle columns based on what data is present
  if (hasReg && hasTrn) {
    cols.push({ width: 15, key: 'type' }); headers.push('Fee Type');
    cols.push({ width: 30, key: 'part' }); headers.push('Particulars');
    cols.push({ width: 16, key: 'bus' });  headers.push('Bus No.');
    cols.push({ width: 22, key: 'drv' });  headers.push('Driver');
  } else if (hasReg) {
    cols.push({ width: 30, key: 'part' }); headers.push('Fee Head');
  } else if (hasTrn) {
    cols.push({ width: 30, key: 'part' }); headers.push('Route');
    cols.push({ width: 16, key: 'bus' });  headers.push('Bus No.');
    cols.push({ width: 22, key: 'drv' });  headers.push('Driver');
  }

  // Shared trailing columns
  cols.push({ width: 22, key: 'month' }); headers.push('Months');
  cols.push({ width: 15, key: 'amt' });   headers.push('Amount (Rs.)');
  cols.push({ width: 15, key: 'mode' });  headers.push('Mode');
  cols.push({ width: 20, key: 'by' });    headers.push('Received By');
  cols.push({ width: 25, key: 'rem' });   headers.push('Remark');

  ws.columns = cols;
  var totalCols = cols.length;

  // Header 1: Title
  ws.mergeCells(1, 1, 1, totalCols);
  var c1 = ws.getCell(1, 1);
  var rptTitle = (hasReg && hasTrn) ? 'Combined Fee Collection Report' : (hasReg ? 'Regular Fee Collection Report' : 'Transport Fee Collection Report');
  c1.value = rptTitle;
  c1.font = mkFont({ bold: true, size: 14, color: { argb: 'FFFFFFFF' } });
  c1.fill = mkFill(hasTrn && !hasReg ? 'FFEA580C' : 'FF4F46E5');
  c1.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 30;

  // Header 2: Meta Info
  ws.mergeCells(2, 1, 2, totalCols);
  var c2 = ws.getCell(2, 1);
  c2.value = 'Date Range: ' + dateLabel + ' | Session: ' + currentSession + ' | Generated: ' + new Date().toLocaleString('en-IN');
  c2.font = mkFont({ size: 10, color: { argb: 'FF475569' } });
  c2.fill = mkFill('FFF8FAFC');
  c2.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 20;

  // Header 3: Apply Columns
  ws.getRow(3).values = headers;
  ws.getRow(3).height = 22;
  headers.forEach(function(h, i) {
    var c = ws.getCell(3, i + 1);
    c.font = mkFont({ bold: true, size: 10, color: { argb: 'FFFFFFFF' } });
    c.fill = mkFill(hasTrn && !hasReg ? 'FFF97316' : 'FF7C3AED');
    c.alignment = { vertical: 'middle' };
  });

  var totalCollected = 0;
  var runningIdx = 1;

  // Find the index of the Amount column dynamically to apply styles
  var amtColIdx = headers.indexOf('Amount (Rs.)') + 1;

  // 2. DATA POPULATOR HELPER
  function appendGroups(filteredData, isTransport) {
      if (!filteredData.length) return;
      var groups = groupReportRows(filteredData);

      groups.forEach(function(grp) {
        var first = grp[0];
        var uniqueMonths = [];
        grp.forEach(function(r) { if (uniqueMonths.indexOf(r.monthName) === -1) uniqueMonths.push(r.monthName); });
        var monthHtml = uniqueMonths.join(', ');

        var totalAmt = grp.reduce(function(s, r) { return s + (r.paidAmount || 0); }, 0);
        totalCollected += totalAmt;

        var particularsText;
        if (isTransport) {
            particularsText = first.routeName + (uniqueMonths.length > 1 ? ' (BULK)' : '');
        } else {
            var seenFHs = {};
            var uniqueFHList = [];
            grp.forEach(function(r) {
                if (!seenFHs[r.feeHeadName]) {
                    seenFHs[r.feeHeadName] = true;
                    uniqueFHList.push(r.feeHeadName);
                }
            });
            particularsText = uniqueFHList.join(', ') + (uniqueMonths.length > 1 ? ' (BULK)' : '');
        }

        var modeText = first.paymentSource === 'cash' ? 'Cash' : (first.paymentSource === 'manual_online' ? 'Desk Online' : 'App Online');

        // Build array matching dynamic columns
        var rowData = [];
        rowData.push(runningIdx++);
        rowData.push(first.paidDate + ' ' + first.paidTime);
        rowData.push(first.studentName);
        rowData.push(first.rollNo !== '-' ? first.rollNo : '');
        rowData.push(first.className);
        rowData.push(first.fatherName);
        rowData.push(first.phone !== '-' ? first.phone : '');

        if (hasReg && hasTrn) {
            rowData.push(isTransport ? 'Transport' : 'Regular');
            rowData.push(particularsText);
            rowData.push(isTransport && first.busNumber !== '-' ? first.busNumber : '');
            rowData.push(isTransport && first.driverName !== '-' ? first.driverName : '');
        } else if (hasReg) {
            rowData.push(particularsText);
        } else if (hasTrn) {
            rowData.push(particularsText);
            rowData.push(first.busNumber !== '-' ? first.busNumber : '');
            rowData.push(first.driverName !== '-' ? first.driverName : '');
        }

        rowData.push(monthHtml);
        rowData.push(totalAmt);
        rowData.push(modeText);
        rowData.push(first.receivedBy);
        rowData.push(first.remark || '');

        var row = ws.addRow(rowData);

        // Emphasize amount column with distinct colors based on type
        row.getCell(amtColIdx).font = mkFont({ bold: true, color: { argb: isTransport ? 'FFEA580C' : 'FF4F46E5' } });

        // Add subtle zebra striping
        if (row.number % 2 === 0) {
           for(var j=1; j<=totalCols; j++) {
               row.getCell(j).fill = mkFill('FFF8FAFC');
           }
        }
      });
  }

  // 3. INJECT DATA
  if (hasReg) appendGroups(rptFilteredReg, false);
  if (hasTrn) appendGroups(rptFilteredTrn, true);

  // 4. FINAL GRAND TOTAL ROW
  var totRowData = Array(totalCols).fill('');
  totRowData[amtColIdx - 2] = 'GRAND TOTAL';
  totRowData[amtColIdx - 1] = totalCollected;
  
  var totRow = ws.addRow(totRowData);
  totRow.height = 24;

  totRow.getCell(amtColIdx - 2).font = mkFont({ bold: true, size: 11 });
  totRow.getCell(amtColIdx - 2).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(amtColIdx - 1).font = mkFont({ bold: true, size: 12, color: { argb: 'FF059669' } });

  // Highlight Total Row Background
  for(var j=1; j<=totalCols; j++) {
      totRow.getCell(j).fill = mkFill('FFF0FDF4');
  }

  // Trigger browser download
  var buffer = await workbook.xlsx.writeBuffer();
  var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  
  // Format filename nicely based on filters
  var typeStr = (hasReg && hasTrn) ? 'Combined' : (hasReg ? 'Regular' : 'Transport');
  a.download = 'Fee_Collection_Report_' + typeStr + '_' + from + '_to_' + to + '.xlsx';
  
  a.click();
  URL.revokeObjectURL(url);
  toast('Excel file downloaded');
}

// ═══════════════════════════════════════════════════════════════
//  FINANCIAL OVERVIEW — Admin Only
// ═══════════════════════════════════════════════════════════════

var _foData = null;

// Called when Tab 5 opens — show/hide section based on userType
function initFinancialOverview() {
  var userType = localStorage.getItem('userType') || '';
  var section  = document.getElementById('fo-section');
  if (!section) return;

  if (userType !== 'institution') {
    section.style.display = 'none';
    return;
  }

  section.style.display = 'block';

  // Populate session selector
  var sel = document.getElementById('fo-session');
  if (sel && sel.options.length <= 1) {
    sel.innerHTML = sessionList().filter(function(o) { return o.prepared !== false; }).map(function(o) {
      return '<option value="' + o.session + '"' + (o.session === currentSession ? ' selected' : '') + '>' +
        escH(sessionLabelOf(o.session)) + (o.position === 'current' ? ' (Current)' : '') + '</option>';
    }).join('');
  }
}

function loadFinancialOverview() {
  var session = document.getElementById('fo-session').value;
  if (!session) { toast('Select a session first', 'error'); return; }

  var btn = document.getElementById('fo-load-btn');
  btn.disabled  = true;
  btn.innerHTML = '...';

  document.getElementById('fo-initial').style.display  = 'none';
  document.getElementById('fo-loading').style.display  = 'block';
  document.getElementById('fo-results').style.display  = 'none';

  apiGet(API_ENDPOINTS.FEE_FINANCIAL_OVERVIEW + '?session=' + encodeURIComponent(session), true)
    .then(function(res) {
      _foData = res.data;
      foRenderAll(_foData);
      document.getElementById('fo-loading').style.display = 'none';
      document.getElementById('fo-results').style.display = 'block';
    })
    .catch(function(e) {
      toast(e.message, 'error');
      document.getElementById('fo-loading').style.display = 'none';
      document.getElementById('fo-initial').style.display = 'block';
    })
    .finally(function() {
      btn.disabled  = false;
      btn.innerHTML = '&#128200; Generate';
    });
}

function foRenderAll(d) {
  foRenderYearSummary(d);
  foRenderBreakdown('fo-regular-card',   d.regular,   '&#127991; Regular Fees',  '#6366f1');
  foRenderBreakdown('fo-transport-card', d.transport, '&#128652; Transport Fees', '#ea580c');
  foRenderTrendChart(d.monthlyTrend);
}


function foRenderYearSummary(d) {
  var el  = document.getElementById('fo-year-summary');
  var pct = d.collectionPercent || 0;
  var barColor = pct >= 80 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444';

  el.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">' +
      '<div style="font-size:14px;font-weight:900;color:#1e293b">&#127974; Session ' + escH(d.session) + ' — Overall Summary</div>' +
      '<div style="font-size:12px;font-weight:800;background:#fff;border:1.5px solid #c7d2fe;border-radius:999px;padding:4px 14px;color:#4f46e5">' +
        pct + '% Collected' +
      '</div>' +
    '</div>' +
    '<div class="fo-year-grid">' +
      foStatBox('Expected Total',   'Rs.' + Number(d.expectedTotal).toLocaleString('en-IN'),   'All students × all months', 'fo-expected') +
      foStatBox('Collected So Far', 'Rs.' + Number(d.collectedTotal).toLocaleString('en-IN'),  'All modes combined',    'fo-collected') +
      foStatBox('Outstanding Dues', 'Rs.' + Number(d.outstandingTotal).toLocaleString('en-IN'),'Still unpaid',              'fo-outstanding') +
      foStatBox('Late Fee Earned',  'Rs.' + Number(d.lateFeeTotal || 0).toLocaleString('en-IN'),'Extra income',             'fo-percent') +
    '</div>' +
    '<div class="fo-progress-bar" style="margin-top:12px">' +
      '<div class="fo-progress-fill" style="width:' + Math.min(pct, 100) + '%;background:linear-gradient(135deg,' + barColor + ',#059669)"></div>' +
    '</div>' +
    '<div style="display:flex;justify-content:space-between;font-size:10px;font-weight:700;color:var(--text3);margin-top:5px">' +
      '<span>0%</span><span>' + pct + '% collected</span><span>100%</span>' +
    '</div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">' +
      '<div style="background:#fff;border:1.5px solid #c7d2fe;border-radius:8px;padding:7px 13px;font-size:11px;font-weight:700;color:#4f46e5">&#128181; Cash: Rs.' + Number(d.cashTotal || 0).toLocaleString('en-IN') + '</div>' +
      '<div style="background:#fff;border:1.5px solid #c7d2fe;border-radius:8px;padding:7px 13px;font-size:11px;font-weight:700;color:#4f46e5">&#128247; App: Rs.' + Number(d.onlineTotal || 0).toLocaleString('en-IN') + '</div>' +
      '<div style="background:#fff;border:1.5px solid #bae6fd;border-radius:8px;padding:7px 13px;font-size:11px;font-weight:700;color:#0284c7">&#128241; Desk: Rs.' + Number(d.manualOnlineTotal || 0).toLocaleString('en-IN') + '</div>' +
      '<div style="background:#fff;border:1.5px solid #fecaca;border-radius:8px;padding:7px 13px;font-size:11px;font-weight:700;color:#dc2626">&#128281; Waiver Given: Rs.' + Number(d.waiverTotal || 0).toLocaleString('en-IN') + '</div>' +
      '<div style="background:#fff;border:1.5px solid #fcd34d;border-radius:8px;padding:7px 13px;font-size:11px;font-weight:700;color:#b45309">&#127942; Concession: Rs.' + Number(d.concessionTotal || 0).toLocaleString('en-IN') + '</div>' +
    '</div>';
}

function foRenderBreakdown(containerId, data, title, color) {
  var el = document.getElementById(containerId);
  if (!el || !data) return;

  // % against what's actually collectible (expected minus waived), so a fully
  // settled head reads 100% instead of appearing short by the waived amount.
  var collectible = Math.max(0, (data.expected || 0) - (data.waiver || 0));
  var pct = collectible > 0 ? Math.round((data.collected / collectible) * 100) : (data.collected > 0 ? 100 : 0);

  el.innerHTML =
    '<div class="fo-breakdown-card">' +
      '<div class="fo-bc-head" style="color:' + color + '">' + title + '</div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">Expected</span><span class="fo-bc-val purple">Rs.' + Number(data.expected).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">Collected</span><span class="fo-bc-val green">Rs.' + Number(data.collected).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">Outstanding</span><span class="fo-bc-val red">Rs.' + Number(data.outstanding).toLocaleString('en-IN') + '</span></div>' +
      '<div style="height:1px;background:#f1f5f9;margin:6px 0"></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">&#128181; Cash</span><span class="fo-bc-val green">Rs.' + Number(data.cash || 0).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">&#128247; Online (App)</span><span class="fo-bc-val blue">Rs.' + Number(data.online || 0).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">&#128241; Online (Desk)</span><span class="fo-bc-val blue" style="color:#0284c7">Rs.' + Number(data.manual_online || 0).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">Late Fee</span><span class="fo-bc-val amber">Rs.' + Number(data.lateFee || 0).toLocaleString('en-IN') + '</span></div>' +
      '<div class="fo-bc-row"><span class="fo-bc-label">Waiver Given</span><span class="fo-bc-val red">Rs.' + Number(data.waiver || 0).toLocaleString('en-IN') + '</span></div>' +
      '<div style="height:5px;background:#f1f5f9;border-radius:999px;margin-top:10px;overflow:hidden">' +
        '<div style="height:100%;width:' + Math.min(pct,100) + '%;background:' + color + ';border-radius:999px;transition:width .6s"></div>' +
      '</div>' +
      '<div style="font-size:10px;font-weight:800;color:var(--text3);margin-top:4px;text-align:right">' + pct + '% collected</div>' +
    '</div>';
}

function foStatBox(label, val, sub, cls) {
  return '<div class="fo-stat ' + cls + '">' +
    '<div class="fo-stat-label">' + label + '</div>' +
    '<div class="fo-stat-val">' + val + '</div>' +
    '<div class="fo-stat-sub">' + sub + '</div>' +
  '</div>';
}

function foRenderTrendChart(trend) {
  var el = document.getElementById('fo-trend-card');
  if (!el || !trend || !trend.length) {
    el.innerHTML = '<div class="fo-trend-card"><div class="fm-empty" style="padding:14px 0">No collection data available for chart.</div></div>';
    return;
  }

  var maxVal = Math.max.apply(null, trend.map(function(t) { return t.total || 0; })) || 1;

  var bars = trend.map(function(t) {
    var regH = Math.round(((t.regular || 0) / maxVal) * 110);
    var trnH = Math.round(((t.transport || 0) / maxVal) * 110);
    return '<div class="fo-bar-group">' +
      '<div class="fo-bars">' +
        '<div class="fo-bar fo-bar-reg" style="height:' + Math.max(regH, 2) + 'px" title="Regular: Rs.' + Number(t.regular || 0).toLocaleString('en-IN') + '"></div>' +
        '<div class="fo-bar fo-bar-trn" style="height:' + Math.max(trnH, 2) + 'px" title="Transport: Rs.' + Number(t.transport || 0).toLocaleString('en-IN') + '"></div>' +
      '</div>' +
      '<div class="fo-bar-month">' + escH(t.monthName ? t.monthName.slice(0, 3) : '') + '</div>' +
      '<div style="font-size:9px;font-weight:700;color:var(--text3)">Rs.' + (t.total >= 1000 ? (t.total / 1000).toFixed(1) + 'k' : t.total) + '</div>' +
    '</div>';
  }).join('');

  el.innerHTML =
    '<div style="font-size:13px;font-weight:900;color:#1e293b;margin-bottom:10px">&#128200; Month-wise Collection Trend</div>' +
    '<div class="fo-chart-legend">' +
      '<div class="fo-legend-item"><div class="fo-legend-dot" style="background:#6366f1"></div>Regular Fees</div>' +
      '<div class="fo-legend-item"><div class="fo-legend-dot" style="background:#ea580c"></div>Transport Fees</div>' +
    '</div>' +
    '<div class="fo-chart-wrap"><div class="fo-chart">' + bars + '</div></div>';
}

// ═══════════════════════════════════════════════════════════════
//  TAB 6 — DUES & DEFAULTERS REPORT (Current Month + Split Fees)
// ═══════════════════════════════════════════════════════════════

var duesData = [];


// NEW: Helper to format the selected range for printing/PDF
function getDuesDateRangeLabel() {
  var fromVal = document.getElementById('dues-from').value;
  var toVal = document.getElementById('dues-to').value;
  var fM = fromVal ? MONTHS[parseInt(fromVal.split('-')[1], 10) - 1] : 'Start';
  var tM = toVal   ? MONTHS[parseInt(toVal.split('-')[1], 10) - 1] : 'End';
  return fM + ' to ' + tM;
}

// Months of a session for the two month boxes: from its first month till this month (a finished session: all 12)
function setDuesMonths(session) {
  var y = parseInt(String(session).split('-')[0], 10);
  if (!y) return;
  var ym = function(k) { var m = startMonth + k; return (y + Math.floor(m / 12)) + '-' + String(m % 12 + 1).padStart(2, '0'); };
  var d = new Date(), now = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), last = 11;
  if (sessionPosition(session) !== 'past') {
    if (now < ym(0)) last = 0;                                    // not started yet
    else for (var k = 0; k < 12; k++) if (ym(k) === now) last = k;
  }
  document.getElementById('dues-from').value = ym(0);
  document.getElementById('dues-to').value = ym(last);
}
function initDuesTab() {
  // The session on this page unless another one was chosen here. (The list was copied from Fee Setup with that tab's
  // choice: after working on the next session there, this report opened on the next session and said "All clear".)
  var ses = document.getElementById('dues-session'), cls = document.getElementById('dues-class'), hadS = ses.value, hadC = cls.value;
  ses.innerHTML = sessionList().filter(function(o) { return o.prepared !== false; }).map(function(o) {
    return '<option value="' + o.session + '">' + escH(sessionLabelOf(o.session)) + (o.position === 'current' ? ' (Current)' : o.position === 'next' ? ' (Next)' : ' (Previous)') + '</option>';
  }).join('');
  ses.value = hadS || currentSession;
  if (ses.selectedIndex < 0) ses.value = currentSession;
  cls.innerHTML = '<option value="">All Classes</option>' + classes.map(function(c) {
    return '<option value="' + c._id + '">' + escH(c.className) + '</option>';
  }).join('');
  cls.value = hadC;
  if (cls.selectedIndex < 0) cls.value = '';
  if (!document.getElementById('dues-from').value || !document.getElementById('dues-to').value) setDuesMonths(ses.value);
}
function duesSessionChanged() { setDuesMonths(document.getElementById('dues-session').value); duesFiltersChanged(); }

// Changing the session, class or months only clears the old results. Nothing loads until
// "Dues Report" or "Fee Chart" is pressed, so picking months never starts a report nobody asked for.
function duesFiltersChanged() {
  var r = document.getElementById('dues-results'); if (r) r.style.display = 'none';
  var c = document.getElementById('fr-chart-results'); if (c) c.style.display = 'none';
}

function loadDuesReport() {
  var session = document.getElementById('dues-session').value;
  var classId = document.getElementById('dues-class').value;
  if (!session) return;

  var fromVal = document.getElementById('dues-from').value;
  var toVal   = document.getElementById('dues-to').value;

  // FIX 1: Safely default to the actual start and end of the academic session
  var fromMonthIdx = fromVal ? parseInt(fromVal.split('-')[1], 10) - 1 : startMonth; 
  var toMonthIdx   = toVal   ? parseInt(toVal.split('-')[1], 10) - 1 : (startMonth + 11) % 12; 

  var fromOrder = sessionOrderOf(fromMonthIdx);
  var toOrder   = sessionOrderOf(toMonthIdx);

  // FIX 2: Prevent users from searching backward in time
  if (fromOrder > toOrder) {
      toast('"From" month cannot be after "To" month', 'error');
      return;
  }

  var btn = document.getElementById('dues-get-btn');
  setLoading(btn, true);
  document.getElementById('dues-results').style.display = 'none';

  var url = API_FEE_STATUS + '?session=' + encodeURIComponent(session);
  if (classId) url += '&classId=' + encodeURIComponent(classId);

  apiGet(url, true)
    .then(function(res) {
      duesData = (res.data || []).map(function(s) {
        var regDue = 0;
        var trnDue = 0;

        // Calculate Regular Dues within selected date range
        (s.entries || []).forEach(function(e) {
          (e.months || []).forEach(function(m) {
            var mOrder = sessionOrderOf(m.monthIndex);
            if (mOrder >= fromOrder && mOrder <= toOrder) {
              var base = m.baseAmount != null ? m.baseAmount : (m.amount || 0);
              var eff = m.effectiveDue != null ? m.effectiveDue : base;
              var lf = m.lateFee || 0;
              if (!m.isPaid && !m.isRecovered) {
                regDue += Math.max(0, eff + lf - (m.paidAmount || 0));
              }
            }
          });
        });

        // Calculate Transport Dues within selected date range
        if (s.transport && s.transport.months) {
          s.transport.months.forEach(function(m) {
            var mOrder = sessionOrderOf(m.monthIndex);
            if (mOrder >= fromOrder && mOrder <= toOrder) {
              var base = m.baseAmount != null ? m.baseAmount : (m.amount || 0);
              var eff = m.effectiveDue != null ? m.effectiveDue : base;
              var lf = m.lateFee || 0;
              if (!m.isPaid && !m.isRecovered) {
                trnDue += Math.max(0, eff + lf - (m.paidAmount || 0));
              }
            }
          });
        }

        s.calculatedRegDue = regDue;
        s.calculatedTrnDue = trnDue;
        s.calculatedTotalDue = regDue + trnDue;
        return s;
      }).filter(function(s) { return s.calculatedTotalDue > 0; });
      
      duesData.sort(function(a, b) {
        return classPlace(a.class && a.class._id) - classPlace(b.class && b.class._id) || String(a.name).localeCompare(String(b.name));
      });

      renderDuesTable();
      document.getElementById('dues-results').style.display = 'block';
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = '&#128202; Dues Report'; });
}

function renderDuesTable() {
  var tbody = document.getElementById('dues-tbody');
  var searchQuery = (document.getElementById('dues-search').value || '').toLowerCase().trim();

  var filteredDues = duesData.filter(function(s) {
    if (!searchQuery) return true;
    return (s.name || '').toLowerCase().includes(searchQuery);
  });

  if (!filteredDues.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="rpt-empty">No pending dues match your search. All clear! &#10003;</td></tr>';
    document.getElementById('dues-count').textContent = '0';
    document.getElementById('dues-total').textContent = 'Rs.0';
    updateDuesSendBar();
    return;
  }

  var totalOutstanding = 0;
  var html = filteredDues.map(function(s, i) {
    totalOutstanding += s.calculatedTotalDue;
    var clsName = (s.class && s.class.className) ? s.class.className : '-';
    var phoneText = (s.phone && s.phone !== '-') ? s.phone : '—';

    var waBtn = '';
    // WhatsApp goes to the student's WhatsApp number if the school saved one, else to the mobile number
    var waNumber = (s.whatsapp && s.whatsapp !== '-') ? s.whatsapp : ((s.phone && s.phone !== '-') ? s.phone : '');
    if (waNumber) {
      var waText = (typeof window.frDuesWhatsappText === 'function' && window.frDuesWhatsappText(s, clsName)) ||
        ("Dear Parent (" + (s.fatherName || "Guardian") + "),\n\n" +
        "Reminder from " + schoolTitle() + ": Pending dues of Rs. " + s.calculatedTotalDue.toLocaleString('en-IN') +
        " for *" + s.name + "* (Class: " + clsName + "). Please clear at your earliest convenience.");
      var waMsg = encodeURIComponent(waText);
      var cleanPhone = waNumber.replace(/\D/g,'');
      if(cleanPhone.length === 10) cleanPhone = '91' + cleanPhone;
      waBtn = '<br><a href="https://wa.me/' + cleanPhone + '?text=' + waMsg + '" target="_blank" class="dues-wa-btn" title="Send to ' + escH(waNumber) + (s.whatsapp ? ' (WhatsApp number)' : ' (mobile number)') + '" ' +
              'style="display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800;color:#059669;background:#dcfce7;border:1px solid #bbf7d0;padding:2px 6px;border-radius:4px;text-decoration:none;margin-top:4px">' +
              '&#128222; WhatsApp Reminder</a>' + (s.whatsapp && s.whatsapp !== s.phone ? '<div style="font-size:10px;color:#059669;font-weight:700;margin-top:2px">WA ' + escH(s.whatsapp) + '</div>' : '');
    }

    var dueColor = s.calculatedTotalDue >= 5000 ? '#991b1b' : 'var(--red)';
    var warningIcon = s.calculatedTotalDue >= 5000 ? '<span style="font-size:10px;margin-right:4px">⚠️</span>' : '';

    return '<tr>' +
      '<td style="text-align:center">' +
        '<input type="checkbox" class="dues-cb" value="' + s.studentId + '"' +
          ' onchange="updateDuesSendBar()" style="width:16px;height:16px;accent-color:var(--brand);cursor:pointer">' +
      '</td>' +
      '<td style="color:var(--text3);font-size:11px;font-weight:700">' + (i + 1) + '</td>' +
      '<td>' +
        '<div class="rpt-name">' + escH(s.name) + '</div>' +
        (s.rollNo ? '<div class="rpt-sub">Roll ' + escH(s.rollNo) + '</div>' : '') +
      '</td>' +
      '<td><span style="background:#fff7ed;color:#c2410c;border-radius:5px;padding:2px 7px;font-size:11px;font-weight:800">' + escH(clsName) + '</span></td>' +
      '<td style="font-size:12px;font-weight:600">' + escH(s.fatherName || '-') + '</td>' +
      '<td style="font-size:12px;font-weight:700">' + escH(phoneText) + waBtn + '</td>' +
      '<td style="font-size:12px;font-weight:800;color:#c2410c">' +
        (s.transport
          ? escH(s.transport.routeName || '-') +
            (s.transport.from ? '<div style="font-size:10px;color:var(--text3);font-weight:600">' + escH(s.transport.from) + ' \u2192 ' + escH(s.transport.to || '') + '</div>' : '')
          : '<span style="color:var(--text3)">No Transport</span>') +
      '</td>' +
      '<td style="font-family:\'JetBrains Mono\',monospace;font-weight:800;font-size:13px;text-align:right;color:#6366f1">' +
        'Rs.' + s.calculatedRegDue.toLocaleString('en-IN') +
      '</td>' +
      '<td style="font-family:\'JetBrains Mono\',monospace;font-weight:800;font-size:13px;text-align:right;color:#ea580c">' +
        'Rs.' + s.calculatedTrnDue.toLocaleString('en-IN') +
      '</td>' +
      '<td style="font-family:\'JetBrains Mono\',monospace;font-weight:900;font-size:14px;text-align:right;color:' + dueColor + '">' +
        warningIcon + 'Rs.' + s.calculatedTotalDue.toLocaleString('en-IN') +
      '</td>' +
    '</tr>';
  }).join('');

  tbody.innerHTML = html;
  document.getElementById('dues-count').textContent = filteredDues.length;
  document.getElementById('dues-total').textContent = 'Rs.' + totalOutstanding.toLocaleString('en-IN');
  updateDuesSendBar();
}

// ── Select-all toggle for dues checkboxes ──
function toggleAllDues(masterCb) {
  document.querySelectorAll('#dues-tbody .dues-cb').forEach(function(cb) {
    cb.checked = masterCb.checked;
  });
  updateDuesSendBar();
}

// ── Update the "send" bar count + button state ──
function updateDuesSendBar() {
  var checked = document.querySelectorAll('#dues-tbody .dues-cb:checked').length;
  var btn = document.getElementById('dues-send-app-btn');
  var lbl = document.getElementById('dues-selected-count');
  if (lbl) lbl.textContent = checked;
  if (btn) btn.disabled = checked === 0;

  // keep master checkbox in sync
  var master = document.getElementById('dues-select-all');
  var total  = document.querySelectorAll('#dues-tbody .dues-cb').length;
  if (master) master.checked = total > 0 && checked === total;
}

// ── Send in-app fee reminder to all selected defaulters ──
function sendDuesViaApp() {
  var userType = localStorage.getItem('userType') || '';
  if (userType !== 'institution') {
    toast('Only the institution admin can send app reminders', 'error');
    return;
  }

  var selectedIds = Array.prototype.map.call(
    document.querySelectorAll('#dues-tbody .dues-cb:checked'),
    function(cb) { return cb.value; }
  );
  if (!selectedIds.length) { toast('Select at least one defaulter', 'error'); return; }

  var selected = duesData.filter(function(s) {
    return selectedIds.indexOf(String(s.studentId)) > -1;
  });
  if (!selected.length) { toast('No matching students found', 'error'); return; }

  if (!confirm('Send an in-app fee reminder to ' + selected.length + ' parent(s)? It will appear in their Fee Notices section.')) return;

  var btn = document.getElementById('dues-send-app-btn');
  setLoading(btn, true);

  // the last day of this month, written from the local date (toISOString gave the day before in India)
  var now = new Date();
  var last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  var dueDateStr = last.getFullYear() + '-' + String(last.getMonth() + 1).padStart(2, '0') + '-' + String(last.getDate()).padStart(2, '0');
  var rangeLabel = getDuesDateRangeLabel();   // the months of the report on the screen

  // Build the per-student payload with custom title + description each
  var studentsPayload = selected.map(function(s) {
    var parts = [];
    if (s.calculatedRegDue > 0) parts.push('Regular Rs.' + s.calculatedRegDue.toLocaleString('en-IN'));
    if (s.calculatedTrnDue > 0) parts.push('Transport Rs.' + s.calculatedTrnDue.toLocaleString('en-IN'));
    var splitText = parts.length ? ' (' + parts.join(' + ') + ')' : '';

    return {
      studentId:   s.studentId,
      amount:      s.calculatedTotalDue,
      title:       'Fee Reminder — Rs.' + s.calculatedTotalDue.toLocaleString('en-IN') + ' due',
      description: 'Pending fee dues (' + rangeLabel + ')' +
                   ' total Rs.' + s.calculatedTotalDue.toLocaleString('en-IN') + splitText +
                   '. Kindly clear the outstanding amount at the school office or via the app.'
    };
  });

  apiPost(API_ENDPOINTS.FEE_NOTICES + '/bulk-personal', {
    title:   'Fee Reminder',
    dueDate: dueDateStr,
    students: studentsPayload
  }, true)
  .then(function(res) {
    var sent    = res.created || 0;
    var skipped = res.skipped || 0;
    if (skipped === 0) {
      toast(sent + ' reminder(s) sent to the app');
    } else {
      toast(sent + ' sent, ' + skipped + ' skipped', 'error');
      console.warn('Skipped reminders:', res.skippedDetails);
    }
    document.querySelectorAll('#dues-tbody .dues-cb:checked').forEach(function(cb){ cb.checked = false; });
    var master = document.getElementById('dues-select-all');
    if (master) master.checked = false;
  })
  .catch(function(e) { toast(e.message || 'Failed to send reminders', 'error'); })
  .finally(function() {
    setLoading(btn, false);
    btn.innerHTML = '&#128241; Send Reminder via App (<span id="dues-selected-count">0</span>)';
    updateDuesSendBar();
  });
}

function printDuesPDF() {
  if (!duesData.length) { toast('No data to print', 'error'); return; }

  var clsSelect = document.getElementById('dues-class');
  var clsFilter = clsSelect.options[clsSelect.selectedIndex].text;
  var session = document.getElementById('dues-session').value;
  var dateStr = new Date().toLocaleString('en-IN');
  
  var totalReg = duesData.reduce(function(s, d) { return s + d.calculatedRegDue; }, 0);
  var totalTrn = duesData.reduce(function(s, d) { return s + d.calculatedTrnDue; }, 0);
  var total = duesData.reduce(function(s, d) { return s + d.calculatedTotalDue; }, 0);
  
  var rangeLabel = getDuesDateRangeLabel(); // Use the custom range label

  var rows = duesData.map(function(s, i) {
    var routeText = s.transport ? escH(s.transport.routeName || '-') : '—';
    var routePath = s.transport && s.transport.from
      ? escH(s.transport.from) + ' \u2192 ' + escH(s.transport.to || '')
      : '';
    return '<tr>' +
      '<td>' + (i + 1) + '</td>' +
      '<td><b>' + escH(s.name) + '</b>' + (s.rollNo ? '<br><span style="font-size:9px;color:#64748b">Roll ' + escH(s.rollNo) + '</span>' : '') + '</td>' +
      '<td>' + escH(s.class && s.class.className ? s.class.className : '-') + '</td>' +
      '<td>' + escH(s.fatherName || '-') + '</td>' +
      '<td>' + escH(s.phone || '-') + '</td>' +
      '<td style="color:#c2410c;font-weight:800;font-size:11px">' + routeText + (routePath ? '<br><span style="font-size:9px;color:#64748b">' + routePath + '</span>' : '') + '</td>' +
      '<td style="text-align:right;font-family:monospace;font-weight:800;color:#4f46e5;font-size:12px">Rs.' + s.calculatedRegDue.toLocaleString('en-IN') + '</td>' +
      '<td style="text-align:right;font-family:monospace;font-weight:800;color:#ea580c;font-size:12px">Rs.' + s.calculatedTrnDue.toLocaleString('en-IN') + '</td>' +
      '<td style="text-align:right;font-family:monospace;font-weight:900;color:#dc2626;font-size:13px">Rs.' + s.calculatedTotalDue.toLocaleString('en-IN') + '</td>' +
    '</tr>';
  }).join('');

  var css = [
    'body{font-family:"Segoe UI",Arial,sans-serif;padding:30px;color:#0f172a}',
    'h2{margin:0 0 5px;font-size:20px;font-weight:900;color:#dc2626}',
    '.info{font-size:11px;color:#64748b;margin-bottom:20px}',
    'table{width:100%;border-collapse:collapse;border:1.5px solid #e2e8f0;border-radius:10px;overflow:hidden}',
    'thead tr{background:linear-gradient(135deg, #ef4444, #dc2626)}',
    'th{padding:10px;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#fff;text-align:left}',
    'td{padding:9px 10px;border-bottom:1px solid #f1f5f9;font-size:12px}',
    'tbody tr:nth-child(even){background:#f8fafc}',
    '.tot-row td{background:#fef2f2;font-weight:900;color:#b91c1c;border-top:2px solid #fca5a5;padding:12px 10px}',
    '@media print{body{padding:0}}'
  ].join('');

  var html = '<!DOCTYPE html><html><head><title>Dues Report</title><style>' + css + '</style></head><body>' +
    '<h2>' + escH(schoolTitle()) + ' — Dues &amp; Defaulters Report</h2>' +
    '<div class="info">Session: <b>' + escH(session) + '</b> &middot; Class: <b>' + escH(clsFilter === 'All Classes' ? 'All' : clsFilter) + '</b> &middot; Range: <b>' + rangeLabel + '</b> &middot; Total Defaulters: <b>' + duesData.length + '</b> &middot; Generated: ' + dateStr + '</div>' +
    '<table><thead><tr><th>#</th><th>Student Name</th><th>Class</th><th>Father\'s Name</th><th>Contact No.</th><th>Route</th><th style="text-align:right">Regular Fee</th><th style="text-align:right">Transport Fee</th><th style="text-align:right">Total Due</th></tr></thead>' +
    '<tbody>' + rows + 
    '<tr class="tot-row"><td colspan="6">Grand Total Outstanding (' + rangeLabel + ')</td>' +
    '<td style="text-align:right;font-size:14px;font-family:monospace;color:#4f46e5">Rs.' + totalReg.toLocaleString('en-IN') + '</td>' +
    '<td style="text-align:right;font-size:14px;font-family:monospace;color:#ea580c">Rs.' + totalTrn.toLocaleString('en-IN') + '</td>' +
    '<td style="text-align:right;font-size:15px;font-family:monospace">Rs.' + total.toLocaleString('en-IN') + '</td></tr>' +
    '</tbody></table>' +
    '<script>window.print();</script></body></html>';

  var w = window.open('', '_blank');
  if (!w) { toast('Please allow popups to print', 'error'); return; }
  w.document.write(html);
  w.document.close();
}

async function exportDuesExcel() {
  if (!duesData.length) { toast('No data to export', 'error'); return; }
  
  var clsSelect = document.getElementById('dues-class');
  var clsFilter = clsSelect.options[clsSelect.selectedIndex].text;
  var session = document.getElementById('dues-session').value;
  var rangeLabel = getDuesDateRangeLabel();

  var workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hello School';
  var ws = workbook.addWorksheet('Dues Report');

  ws.columns = [
    { width: 6 },  // #
    { width: 28 }, // Name
    { width: 12 }, // Roll
    { width: 15 }, // Class
    { width: 28 }, // Father
    { width: 16 }, // Contact
    { width: 22 }, // Route
    { width: 16 }, // Reg Due
    { width: 16 }, // Trn Due
    { width: 18 }  // Total Due
  ];

  function mkFont(opts) { return Object.assign({ name: 'Arial' }, opts); }

  // Header 
  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = schoolTitle() + ' — Dues & Defaulters Report';
  ws.getCell('A1').font = mkFont({ bold: true, size: 14, color: { argb: 'FFFFFFFF' } });
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDC2626' } };
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 30;

  // Sub Header
  ws.mergeCells('A2:I2');
  ws.getCell('A2').value = 'Session: ' + session + ' | Class: ' + (clsFilter === 'All Classes' ? 'All' : clsFilter) + ' | Range: ' + rangeLabel + ' | Generated: ' + new Date().toLocaleDateString('en-IN');
  ws.getCell('A2').font = mkFont({ size: 10, color: { argb: 'FF475569' } });
  ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 20;

  // Columns
  var headers = ['#', 'Student Name', 'Roll No', 'Class', "Father's Name", 'Contact No.', 'Route', 'Regular Fee', 'Transport Fee', 'Total Due (Rs.)'];
  ws.getRow(3).values = headers;
  ws.getRow(3).height = 22;
  headers.forEach(function(h, i) {
    var c = ws.getCell(3, i + 1);
    c.font = mkFont({ bold: true, size: 10, color: { argb: 'FFFFFFFF' } });
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEF4444' } };
    c.alignment = { horizontal: (i >= 6) ? 'right' : 'left', vertical: 'middle' };
  });

  // Data
  var totalReg = 0, totalTrn = 0, total = 0;
  duesData.forEach(function(s, i) {
    totalReg += s.calculatedRegDue;
    totalTrn += s.calculatedTrnDue;
    total += s.calculatedTotalDue;
    var routeLabel = s.transport
      ? (s.transport.routeName || '-') + (s.transport.from ? ' (' + s.transport.from + ' \u2192 ' + (s.transport.to || '') + ')' : '')
      : 'No Transport';
    var row = ws.addRow([
      i + 1,
      s.name,
      s.rollNo || '-',
      s.class && s.class.className ? s.class.className : '-',
      s.fatherName || '-',
      s.phone || '-',
      routeLabel,
      s.calculatedRegDue,
      s.calculatedTrnDue,
      s.calculatedTotalDue
    ]);
    row.getCell(7).font = mkFont({ bold: true, color: { argb: 'FF4F46E5' } });
    row.getCell(8).font = mkFont({ bold: true, color: { argb: 'FFEA580C' } });
    row.getCell(9).font = mkFont({ bold: true, color: { argb: 'FFDC2626' } });
  });

  // Footer Total
  var totalRow = ws.addRow(['', '', '', '', '', '', 'GRAND TOTAL', totalReg, totalTrn, total]);
  totalRow.height = 24;
  totalRow.getCell(7).font = mkFont({ bold: true, size: 11 });
  totalRow.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
  totalRow.getCell(8).font = mkFont({ bold: true, size: 12, color: { argb: 'FF4F46E5' } });
  totalRow.getCell(9).font = mkFont({ bold: true, size: 12, color: { argb: 'FFEA580C' } });
  totalRow.getCell(10).font = mkFont({ bold: true, size: 12, color: { argb: 'FFB91C1C' } });
  
  ['8','9','10'].forEach(col => {
     totalRow.getCell(Number(col)).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
  });

  var buffer = await workbook.xlsx.writeBuffer();
  var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'Dues_Report_' + (clsFilter === 'All Classes' ? 'All' : clsFilter).replace(/[^a-z0-9]/gi, '_') + '.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}


// --- LIVE CHECKOUT HTML GENERATOR ---
function buildCheckoutPanel(sid, type) {
  var pfx = type === 'reg' ? 'reg' : 'trn';
  var title = type === 'reg' ? '&#127991; Regular Fee Checkout' : '&#128652; Transport Fee Checkout';
  var colorClass = type === 'reg' ? 'var(--brand)' : '#ea580c';
  var btnBg = type === 'reg' ? 'var(--brand-grad)' : 'linear-gradient(135deg, #ea580c, #f97316)';

  var futCount = countFutureDueMonths(sid, type);
  var selAllFn = type === 'reg' ? 'selectAllRegMonths' : 'selectAllTransportRows';
  var clearFn  = type === 'reg' ? 'clearRegBulkSelection' : 'clearBulkSelection';
  var upcomingBtns = futCount > 0
    ? '<div style="display:flex;gap:6px;margin-bottom:10px">' +
        '<button type="button" onclick="' + selAllFn + '(\'' + sid + '\')" style="flex:1;font-size:11px;font-weight:800;padding:6px 10px;border-radius:7px;border:1.5px solid ' + colorClass + ';background:#fff;color:' + colorClass + ';cursor:pointer">+ Select all upcoming (' + futCount + ')</button>' +
        '<button type="button" onclick="' + clearFn + '()" style="font-size:11px;font-weight:800;padding:6px 12px;border-radius:7px;border:1.5px solid var(--border);background:#fff;color:var(--text2);cursor:pointer">Clear</button>' +
      '</div>'
    : '';

  return '<div class="live-checkout" id="' + pfx + '-checkout-' + sid + '" style="border-color:' + colorClass + ';position:static;top:auto">' +
      '<div class="lc-header" style="color:' + colorClass + '">' +
          '<span>' + title + '</span>' +
          '<span id="' + pfx + '-count-' + sid + '" style="font-size:11px;background:#f1f5f9;color:var(--text2);padding:2px 8px;border-radius:6px">No dues</span>' +
      '</div>' +
      '<div id="' + pfx + '-items-' + sid + '" style="border:1.5px solid var(--border);border-radius:9px;max-height:132px;overflow-y:auto;margin-bottom:8px;background:#fff"></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;background:#f8fafc;border:1.5px solid var(--border);border-radius:9px;padding:8px 12px;margin-bottom:12px">' +
          '<span style="font-size:11px;font-weight:700;color:var(--text3)">Total Dues <b id="' + pfx + '-total-' + sid + '" style="color:var(--text);font-family:\'JetBrains Mono\',monospace;font-size:13px;margin-left:4px">Rs.0</b></span>' +
          '<span style="font-size:11px;font-weight:700;color:var(--text3)">Net Payable <b id="' + pfx + '-net-' + sid + '" style="color:' + colorClass + ';font-family:\'JetBrains Mono\',monospace;font-size:15px;margin-left:4px">Rs.0</b></span>' +
      '</div>' +
      upcomingBtns +
      '<div class="lc-inputs">' +
          '<div>' +
              '<label class="fm-label">Waiver (Rs.)</label>' +
              '<input type="number" id="' + pfx + '-waiver-' + sid + '" class="fm-input" placeholder="0" min="0" oninput="calcLiveCheckout(\'' + sid + '\', \'' + type + '\')">' +
          '</div>' +
          '<div>' +
              '<label class="fm-label">Late Fee (Rs.)</label>' +
              '<input type="number" id="' + pfx + '-latefee-' + sid + '" class="fm-input" placeholder="0" min="0" oninput="calcLiveCheckout(\'' + sid + '\', \'' + type + '\')">' +
          '</div>' +
          '<div>' +
              '<label class="fm-label">Amount Receiving (Rs.)</label>' +
              '<input type="number" id="' + pfx + '-amount-' + sid + '" class="fm-input" placeholder="Total" min="1" oninput="calcLiveCheckout(\'' + sid + '\', \'' + type + '\', true)" style="border-color:' + colorClass + '; background:#f8faff; font-weight:bold; font-family: monospace; font-size:16px;">' +
          '</div>' +
      '</div>' +
      '<div id="' + pfx + '-preview-' + sid + '" class="pay-preview" style="margin-bottom:12px;"></div>' +
      '<div class="lc-footer">' +
          '<div style="flex:1">' +
              '<input type="text" id="' + pfx + '-remark-' + sid + '" class="fm-input" placeholder="Remark (Optional)..." style="margin-bottom:8px;">' +
              '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:11px;font-weight:700;color:var(--text2)">' +
                  '<input type="checkbox" id="' + pfx + '-manual-online-' + sid + '" style="width:14px;height:14px;accent-color:' + colorClass + ';cursor:pointer">' +
                  'Mark as Online (Desk)' +
              '</label>' +
          '</div>' +
          '<button class="btn-primary" id="' + pfx + '-confirm-btn-' + sid + '" onclick="submitLiveCheckout(\'' + sid + '\', \'' + type + '\')" style="background:' + btnBg + '; padding: 12px 24px; font-size:14px;">Pay Now</button>' +
      '</div>' +
  '</div>';
}

// ═══════════════════════════════════════════════════════════════
//  STUDENT CONCESSIONS (auto-discount)
// ═══════════════════════════════════════════════════════════════

function openConcessionModal(sid) {
  var stu = feeStatusData.find(function(s) { return s.studentId === sid; });
  if (!stu) return;
  document.getElementById('cm-sid').value = sid;
  document.getElementById('cm-sub').textContent =
    stu.name + ' \u2014 Session ' + currentSession + ' (auto-applies to every month, set once)';
  document.getElementById('cm-value').value    = '';
  document.getElementById('cm-remark').value   = '';
  document.getElementById('cm-category').value = 'staff_ward';
  document.getElementById('cm-type').value     = 'percent';
  document.getElementById('cm-applies').value  = 'regular';

  // Only the fee heads assigned to THIS student's class (same list as the
  // Monthly Fee Schedule). De-duped by id so a head can never appear twice.
  var _seen = {};
  var applicableHeads = [];
  (stu.entries || []).forEach(function(e) {
    var id = String(e.feeHeadId);
    if (_seen[id]) return;
    _seen[id] = true;
    applicableHeads.push({ _id: id, name: e.feeHeadName });
  });
  document.getElementById('cm-feeheads').innerHTML = applicableHeads.length
    ? applicableHeads.map(function(fh) {
        return '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;' +
          'background:#f8fafc;border:1.5px solid var(--border);border-radius:8px;padding:5px 10px;cursor:pointer">' +
          '<input type="checkbox" class="cm-fh-cb" value="' + fh._id + '" style="accent-color:var(--brand)">' +
          escH(fh.name) + '</label>';
      }).join('')
    : '<span style="font-size:11px;color:var(--text3)">No regular fee heads for this class.</span>';

  openModal('concession-modal');
}

function saveConcession() {
  var sid   = document.getElementById('cm-sid').value;
  var type  = document.getElementById('cm-type').value;
  var value = parseFloat(document.getElementById('cm-value').value) || 0;
  if (value <= 0) { toast('Enter a valid value', 'error'); return; }
  if (type === 'percent' && value > 100) { toast('Percent cannot exceed 100', 'error'); return; }

  var feeHeadIds = [];
  document.querySelectorAll('.cm-fh-cb:checked').forEach(function(cb) { feeHeadIds.push(cb.value); });

  var btn = document.getElementById('cm-save-btn');
  setLoading(btn, true);

  apiPost(API_FEE_CONCESSIONS, {
    studentId:  sid,
    session:    currentSession,
    category:   document.getElementById('cm-category').value,
    type:       type,
    value:      value,
    appliesTo:  document.getElementById('cm-applies').value,
    feeHeadIds: feeHeadIds,
    remark:     document.getElementById('cm-remark').value.trim() || null
  }, true)
    .then(function(r) {
      toast(r.message || 'Concession granted');
      closeModal('concession-modal');
      feeStatusDirty = true;
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Grant Concession'; });
}

function removeConcession(cid, after) {
  if (!confirm('Remove this concession? Dues will recalculate to the FULL fee for the whole session.')) return;
  withCode(function(code) { return apiDelete(API_FEE_CONCESSIONS + '/' + cid, true, codeHeader(code)); })
    .then(function(r) {
      toast(r.message || 'Concession removed');
      feeStatusDirty = true;
      if (typeof after === 'function') return after();
      return loadFeeStatus();
    })
    .catch(function(e) { toast(e.message, 'error'); });
}

/* ─── Professional PDF Receipt ─────────────────────────────────── */
function printDetailedReceipt(data, targetWin) {
  function sh(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  var SCHOOL_NAME    = 'Hello School';
  var SCHOOL_ADDRESS = '';
  var SCHOOL_PHONE   = '';

  var receiptNo = 'RCP-' + Date.now().toString().slice(-10);
  var paidDate  = data.paidAt instanceof Date ? data.paidAt : new Date(data.paidAt || Date.now());
  var dateStr   = paidDate.toLocaleDateString('en-IN', {day:'2-digit', month:'short', year:'numeric'});
  var timeStr   = paidDate.toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit', hour12:true});
  var amtWords  = numberToWords(data.total || 0);
  var balance   = data.balance != null ? data.balance : null;

var prevDue = (data.items || []).reduce(function(s, i) { return s + (i.carry || 0); }, 0);
var currentFee = (data.totalBase != null)
  ? Math.max(0, data.totalBase)
  : (data.items || []).reduce(function(s, i){ return s + (i.base || i.amount || 0); }, 0);

// Previously Paid = sum of credit fields across items (installment context)
var previouslyPaid = (data.items || []).reduce(function(s, i) { return s + (i.credit || 0); }, 0);

  // PERFECT FIX: Prioritize Fee Head + Month for the Particulars list
  var monthOrder = [];
  var monthSums  = {};
  var monthHeads = {};   // particularName -> compact head-names sub-line
  var _headsArr  = {};   // particularName -> [head names] gathered from per-head items
  (data.items || []).forEach(function(item) {
    var particularName = '';
    var headForSub = null;
    if (item.heads !== undefined) {                 // already a month line with a heads sub-line
      particularName = item.month || item.feeHead || 'Fee';
      monthHeads[particularName] = item.heads;
    } else if (item.feeHead && item.month) {        // per-head item → group by month, head to sub-line
      particularName = item.month;
      headForSub = item.feeHead;
    } else {
      particularName = item.feeHead || item.label || item.month || 'Fee';
    }

    var amt = (item.gross != null)
      ? item.gross
      : ((item.effectiveDue != null && item.effectiveDue > 0)
        ? item.effectiveDue
        : (item.base != null && item.base > 0 ? item.base : (item.amount != null ? item.amount : (item.paid || 0))));
    if (monthSums[particularName] == null) { monthSums[particularName] = 0; monthOrder.push(particularName); }
    monthSums[particularName] += amt;
    if (headForSub) {
      if (!_headsArr[particularName]) _headsArr[particularName] = [];
      if (_headsArr[particularName].indexOf(headForSub) === -1) _headsArr[particularName].push(headForSub);
    }
  });
  // Turn gathered per-head names into the compact "+N more" sub-line.
  Object.keys(_headsArr).forEach(function(k) { if (monthHeads[k] == null) monthHeads[k] = _fmtHeadList(_headsArr[k]); });

  var itemRowsHtml = monthOrder.map(function(name, idx) {
    var sub = monthHeads[name];
    var headHtml = (sub && String(sub).length)
      ? ' <span style="font-weight:400;color:#64748b;font-size:11px">\u2014 ' + sh(sub) + '</span>'
      : '';
    return '<tr>' +
      '<td class="c-sn">' + (idx + 1) + '</td>' +
      '<td class="c-pt"><span class="rpt-lbl" style="font-size:15px">' + sh(name) + '</span>' + headHtml + '</td>' +
      '<td class="c-amt">\u20b9' + Number(monthSums[name]).toLocaleString('en-IN') + '</td>' +
    '</tr>';
  }).join('');

  var isInstallmentReceipt = (data.receiptType && (data.receiptType.includes('Arrears') || data.receiptType.includes('Installment')));
  var grandTotalVal = Number(data.totalFeeDue != null ? data.totalFeeDue : data.total).toLocaleString('en-IN');
  var prevDueShown = (data.totalPrevDue != null) ? data.totalPrevDue : prevDue;
  var hasAdj = (prevDueShown > 0) || ((data.totalLateFee || 0) > 0) || ((data.totalWaiver || 0) > 0) || (!isInstallmentReceipt && (data.totalCredit || 0) > 0);

  var rows = '';
  // Show the gross "Current Fee" subtotal whenever adjustments follow, so the line
  // items visibly add up before waiver / late fee / carry are applied.
  if (hasAdj && currentFee > 0) rows += '<tr><td class="t-lbl">Current Fee</td><td class="t-val">\u20b9' + Number(currentFee).toLocaleString('en-IN') + '</td></tr>';
  if (prevDueShown > 0) rows += '<tr><td class="t-lbl">Previous Month Due</td><td class="t-val">+\u20b9' + Number(prevDueShown).toLocaleString('en-IN') + '</td></tr>';
  if ((data.totalLateFee || 0) > 0) rows += '<tr><td class="t-lbl">Fine / Late Fee</td><td class="t-val">+\u20b9' + Number(data.totalLateFee).toLocaleString('en-IN') + '</td></tr>';
  if ((data.totalWaiver || 0) > 0) rows += '<tr><td class="t-lbl">Waiver</td><td class="t-val">\u2212\u20b9' + Number(data.totalWaiver).toLocaleString('en-IN') + '</td></tr>';

  if (isInstallmentReceipt) {
  // Clear running ledger: full fee → already paid → what's still owed → this payment.
  rows += '<tr class="t-grand"><td class="t-lbl">Grand Total</td><td class="t-val">\u20b9' + grandTotalVal + '</td></tr>';
  if ((data.totalCredit || 0) > 0) {
    rows += '<tr><td class="t-lbl">Previously Paid</td><td class="t-val">\u2212\u20b9' + Number(data.totalCredit).toLocaleString('en-IN') + '</td></tr>';
    var amtDueNow = Math.max(0, (data.totalFeeDue != null ? data.totalFeeDue : data.total) - (data.totalCredit || 0));
    rows += '<tr><td class="t-lbl">Amount Due</td><td class="t-val">\u20b9' + Number(amtDueNow).toLocaleString('en-IN') + '</td></tr>';
  }
  rows += '<tr class="t-paid"><td class="t-lbl">Paid Now</td><td class="t-val">\u20b9' + Number(data.total || 0).toLocaleString('en-IN') + '</td></tr>';
} else {
  if ((data.totalCredit || 0) > 0) rows += '<tr><td class="t-lbl">Advance Credit Applied</td><td class="t-val">\u2212\u20b9' + Number(data.totalCredit).toLocaleString('en-IN') + '</td></tr>';
  rows += '<tr class="t-grand"><td class="t-lbl">Grand Total</td><td class="t-val">\u20b9' + grandTotalVal + '</td></tr>';
  rows += '<tr class="t-paid"><td class="t-lbl">Paid Amount</td><td class="t-val">\u20b9' + Number(data.total || 0).toLocaleString('en-IN') + '</td></tr>';
}
  var balBanner = '';
  if (balance != null && balance > 0) balBanner = '<div class="bal-adv">Advance \u2014 \u20b9' + Number(balance).toLocaleString('en-IN') + ' carried forward</div>';
  else if (balance != null && balance < 0) balBanner = '<div class="bal-due">Balance Due \u2014 \u20b9' + Number(Math.abs(balance)).toLocaleString('en-IN') + '</div>';
  else if (isInstallmentReceipt && (data.totalCredit || 0) > 0) balBanner = '<div class="bal-adv">\u2713 Fully Paid</div>';

  function chip(l, v) { return '<span class="pc"><i>' + l + '</i> ' + sh(v) + '</span>'; }
  var partics = chip('Student', data.studentName || '-') + chip('Class', data.className || '-') + (data.rollNo ? chip('Roll', data.rollNo) : '') + (data.fatherName ? chip('Father', data.fatherName) : '') + chip('Session', data.session || '-') + chip('Mode', data.paymentMode || 'Cash');

  var headerExtra = '';
  if (SCHOOL_ADDRESS) headerExtra += '<div class="sch-sub">' + sh(SCHOOL_ADDRESS) + '</div>';
  if (SCHOOL_PHONE)   headerExtra += '<div class="sch-sub">' + sh(SCHOOL_PHONE) + '</div>';

  var css = [
    '*{box-sizing:border-box;margin:0;padding:0} body{font-family:"Segoe UI",Arial,sans-serif;background:#eef1f6;padding:10px;color:#1e293b} .rcpt{max-width:384px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-top:3px solid #4f46e5;border-radius:10px;overflow:hidden;box-shadow:0 6px 22px rgba(15,23,42,.12)}',
    '.head{display:flex;justify-content:space-between;align-items:flex-start;padding:9px 14px 7px;border-bottom:1px solid #eef2f7} .sch-name{font-family:Georgia,"Times New Roman",serif;font-size:17px;font-weight:700;color:#0f172a;line-height:1.05} .sch-sub{font-size:9px;color:#64748b;margin-top:1px}',
    '.rcpt-label{font-size:8.5px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#4f46e5;margin-top:3px} .hd-r{text-align:right;font-size:9px;color:#94a3b8;line-height:1.45} .hd-r b{color:#0f172a;font-weight:800;font-size:10px}',
    '.parts{padding:6px 14px;background:#f8fafc;border-bottom:1px solid #eef2f7;display:flex;flex-wrap:wrap;gap:2px 12px} .pc{font-size:10.5px;color:#0f172a;font-weight:700;white-space:nowrap} .pc i{color:#94a3b8;font-style:normal;font-weight:600;font-size:9.5px;margin-right:1px}',
    '.body{padding:6px 14px 0} table.fee{width:100%;border-collapse:collapse} table.fee thead th{text-align:left;font-size:8.5px;text-transform:uppercase;letter-spacing:.06em;color:#94a3b8;font-weight:800;padding:0 6px 4px;border-bottom:1.5px solid #0f172a}',
    '.c-sn{width:20px;color:#cbd5e1;font-size:10px;font-weight:700} .c-amt{text-align:right;width:76px;font-family:"JetBrains Mono",monospace;font-weight:800;font-size:12px;color:#0f172a}',
    'table.fee tbody td{padding:3px 6px;border-bottom:1px solid #f4f6f9;vertical-align:top} .rpt-lbl{font-weight:700;color:#0f172a} .rmon{font-size:10px;color:#64748b;font-weight:600}',
    '.totals{display:flex;justify-content:flex-end;padding:2px 14px 6px} table.tot{width:62%;border-collapse:collapse} table.tot td{padding:1px 6px;font-size:10.5px} .t-lbl{color:#64748b;font-weight:600}',
    '.t-val{text-align:right;font-family:"JetBrains Mono",monospace;font-weight:800;color:#1e293b} .t-grand td{border-top:1.5px solid #0f172a;font-size:12.5px;font-weight:900;padding-top:3px;color:#0f172a} .t-grand .t-val{color:#0f172a}',
    '.t-paid .t-lbl{color:#4f46e5;font-weight:800}.t-paid .t-val{color:#4f46e5;font-size:12.5px} .bal-due{text-align:center;font-size:11.5px;font-weight:900;color:#fff;background:#dc2626;padding:4px;letter-spacing:.02em}',
    '.bal-adv{text-align:center;font-size:11px;font-weight:800;color:#065f46;background:#d1fae5;padding:4px} .words{padding:4px 14px;background:#f8fafc;border-top:1px solid #eef2f7;border-bottom:1px solid #eef2f7;font-size:9.5px;color:#64748b}',
    '.words b{color:#0f172a} .remark{padding:3px 14px;font-size:9.5px;color:#64748b}.remark b{color:#0f172a} .foot{display:flex;justify-content:space-between;align-items:flex-end;padding:7px 14px 9px}',
    '.recd{font-size:10px;font-weight:800;color:#059669} .sig{text-align:center}.sig-line{width:110px;border-top:1px solid #cbd5e1;margin-bottom:3px} .sig-lbl{font-size:8.5px;color:#94a3b8;font-weight:700}',
    '.pabtn{display:flex;justify-content:center;gap:8px;padding:0 14px 12px} .pabtn button{border-radius:7px;padding:7px 20px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;border:none}',
    '.btn-pr{background:#4f46e5;color:#fff;box-shadow:0 2px 8px rgba(79,70,229,.3)} .btn-cl{background:#f1f5f9;color:#475569;border:1px solid #cbd5e1!important} @media print{body{padding:0;background:#fff}.rcpt{border:none;border-radius:0;max-width:100%;box-shadow:none}.pabtn{display:none!important}}'
  ].join('');

  var receiptLabel = (data.receiptType && data.receiptType.toLowerCase().includes('transport')) ? 'Transport Receipt' : 'Fee Receipt';

  var html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<title>' + sh(data.receiptType || 'Fee Receipt') + '</title>' +
    '<style>' + css + '</style></head><body>' +
    '<div class="rcpt"><div class="head">' +
        '<div><div class="sch-name">' + sh(SCHOOL_NAME) + '</div>' + headerExtra +
          '<div class="rcpt-label">' + receiptLabel + '</div></div>' +
        '<div class="hd-r"><b>' + receiptNo + '</b><br>' + dateStr + '<br>' + timeStr + '</div>' +
      '</div><div class="parts">' + partics + '</div><div class="body">' +
        '<table class="fee"><thead><tr><th class="c-sn">#</th><th>Particulars</th><th class="c-amt">Amount</th></tr></thead><tbody>' +
          (itemRowsHtml || '<tr><td colspan="3" style="text-align:center;padding:11px;color:#94a3b8">No items</td></tr>') +
        '</tbody></table></div><div class="totals"><table class="tot">' + rows + '</table></div>' +
      balBanner + '<div class="words">In words: <b>' + sh(amtWords) + ' Only</b></div>' +
      (data.remark ? '<div class="remark"><b>Remark:</b> ' + sh(data.remark) + '</div>' : '') +
      '<div class="foot"><div class="recd">\u2713 Received with thanks</div><div class="sig"><div class="sig-line"></div><div class="sig-lbl">Authorised Signatory</div></div></div>' +
      '<div class="pabtn"><button class="btn-pr" onclick="window.print()">&#128424; Print</button><button class="btn-cl" onclick="window.close()">Close</button></div>' +
    '</div></body></html>';

  // Opens target window if provided, else creates a new one
  var w = targetWin;
  if (!w) {
    w = window.open('', '_blank', 'width=490,height=780');
    if (!w) { toast('Please allow popups to print', 'error'); return; }
  }
  w.document.open(); 
  w.document.write(html); 
  w.document.close();
}

function rptReprintReceipt(paymentId) {
  var r = RPT_ROW_REG[paymentId];
  if (!r) { toast('Receipt data not available', 'error'); return; }

  var printWin = window.open('', '_blank', 'width=490,height=780');
  if (!printWin) { toast('Please allow popups to print', 'error'); return; }
  printWin.document.write('<div style="font-family:sans-serif;text-align:center;padding:40px;color:#666;">Loading receipt...</div>');

   var type = r.type;                                      // 'regular' | 'transport' (report-row format)
  var evType = (r.type === 'transport') ? 'trn' : 'reg';  // format Tab 4's receipt functions expect
  var session = r.session || currentSession;

  // 1. Check if we already have the full student ledger in Tab 4's cache
  var existing = feeStatusData.find(function(s) { return String(s.studentId) === String(r.studentId); });
  
  var fetchPromise;
  if (existing) {
      fetchPromise = Promise.resolve({ data: [existing] });
  } else {
      // 2. Fetch full history for this student so previous dues/installments calculate correctly!
      fetchPromise = apiGet(API_FEE_STATUS + '?session=' + encodeURIComponent(session) + '&studentId=' + encodeURIComponent(r.studentId), true);
  }

  fetchPromise.then(function(res) {
      var stus = res.data || [];
      var stu = stus.find(function(s) { return String(s.studentId) === String(r.studentId); });
      if (!stu) throw new Error('Student data not found');

      // Cache it for next time
      if (!existing) feeStatusData.push(stu);

            // A bulk payment covering just ONE month must look exactly like Tab 4's receipt,
      // so only genuine multi-month bulk groups use the group receipt.
      var bulkMonthCount = r.bulkGroupId ? buildBulkMonths(stu, r.bulkGroupId, evType).length : 0;
      if (r.bulkGroupId && bulkMonthCount !== 1) {
          // Bulk payment -> Multi-month receipt
          apiGet(API_FEE_PAY + '/group/' + encodeURIComponent(r.bulkGroupId), true)
            .then(function(groupRes) {
                var groupPayments = groupRes.data || [];
                _buildAndPrintGroupReceipt(stu, groupPayments, r.bulkGroupId, printWin);
            })
            .catch(function(e) {
                printWin.close(); toast('Error loading bulk data', 'error');
            });
      } else {
          // Single month -> Let Tab 4's logic handle the exact math (Installment vs Full)
                    var info = buildMonthEvents(stu, r.monthIndex, evType);
          var events = info.events;
          
                   // Match the exact record + installment first — reliable even when
          // two installments share a timestamp or amount.
          var eventIdx = events.findIndex(function(ev) {
              return ev.parts && ev.parts.some(function(part) {
                  return part.paymentId === r.paymentId && part.historyIndex === r.historyIndex;
              });
          });

          // Fallbacks for older records that predate paymentId/historyIndex tracking
          if (eventIdx === -1) {
              var targetTime = new Date(r.paidAt).getTime();
              eventIdx = events.findIndex(function(ev) { 
                  return new Date(ev.paidAt).getTime() === targetTime; 
              });
          }
          if (eventIdx === -1) {
              eventIdx = events.findIndex(function(ev) { return ev.paid === r.paidAmount; });
          }
          
          if (eventIdx > -1) {
                            printMonthEventReceipt(stu.studentId, r.monthIndex, evType, eventIdx, printWin);
          } else {
              // Absolute fallback
              if (type === 'transport') {
                 var tMonths = stu.transport.months || [];
                 var tMonth = tMonths.find(function(m) { return m.monthIndex === r.monthIndex; });
                 if (tMonth) _printSingleTransportReceipt(stu, tMonth, r.monthIndex, printWin);
                 else { printWin.close(); toast('Receipt details not found', 'error'); }
             } else {
                 var rawItems = [];
                 (stu.entries || []).forEach(function(entry) {
                   var m = entry.months.find(function(mo) { return mo.monthIndex === r.monthIndex; });
                   if (m && m.paymentId) rawItems.push({ entry: entry, month: m });
                 });
                 if (rawItems.length) _buildAndPrintSingleMonthReceipt(stu, rawItems, r.monthIndex, printWin);
                 else { printWin.close(); toast('Receipt details not found', 'error'); }
             }
          }
      }
  }).catch(function(e) {
      printWin.close(); toast(e.message || 'Failed to load student data', 'error');
  });
}

// ═══════════════════════════════════════════════════════════════
//  TAB 7 — EXTRA DUES / FEES
// ═══════════════════════════════════════════════════════════════

function populateExtraFeeClasses() {
  var d = document.getElementById('ef-class');
  if (d && d.options.length <= 1) {
    d.innerHTML = '<option value="">Select Class...</option>' + classes.map(function(c) {
      return '<option value="' + c._id + '">' + escH(c.className) + '</option>';
    }).join('');
  }
  loadExtraDuesHistory(); // Load history when tab opens
}

function loadExtraFeeStudents() {
  var cid = document.getElementById('ef-class').value;
  var sec = document.getElementById('ef-students-section');
  var list = document.getElementById('ef-student-list');

  if (!cid) { sec.style.display = 'none'; return; }

  sec.style.display = 'block';
  document.getElementById('ef-search').value = ''; // Reset search
  list.innerHTML = '<div class="fm-empty" style="padding:10px;">Loading students...</div>';

  apiGet(API_ENDPOINTS.STUDENTS + '?classId=' + cid + '&limit=500', true)
    // only the class chosen now may fill the list, not a slow answer for the class before
    .then(function(res) { if (document.getElementById('ef-class').value === cid) renderExtraFeeStudentCheckboxes(res.data || []); })
    .catch(function(e) { if (document.getElementById('ef-class').value === cid) list.innerHTML = '<div class="fm-empty" style="color:var(--red);">Could not be loaded: ' + escH(e.message) + '</div>'; });
}

function renderExtraFeeStudentCheckboxes(stus) {
  var list = document.getElementById('ef-student-list');
  if (!stus.length) {
    list.innerHTML = '<div class="fm-empty" style="padding:10px;">No students found in this class.</div>';
    return;
  }
  list.innerHTML = stus.map(function(s) {
    return '<label class="ef-stu-label" style="display:flex; align-items:center; gap:10px; padding:8px 10px; background:#fff; border:1.5px solid var(--border); border-radius:8px; cursor:pointer; transition:.15s;" onmouseover="this.style.borderColor=\'#c7d2fe\'" onmouseout="this.style.borderColor=\'var(--border)\'">' +
           '<input type="checkbox" class="ef-stu-cb" value="' + s._id + '" style="width:16px;height:16px;accent-color:var(--brand);margin:0;">' +
           '<div style="width:28px;height:28px;border-radius:6px;background:var(--brand-grad);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:900;font-size:12px;">' + s.name.charAt(0).toUpperCase() + '</div>' +
           '<div style="flex:1;">' +
             '<div class="ef-stu-name" style="font-size:13px;font-weight:800;color:var(--text);">' + escH(s.name) + '</div>' +
             '<div style="font-size:10px;color:var(--text3);">' + (s.rollNo ? 'Roll ' + s.rollNo : 'No Roll') + '</div>' +
           '</div></label>';
  }).join('');
}

// 1. Live Search Feature
function filterExtraFeeStudents() {
  var q = document.getElementById('ef-search').value.toLowerCase().trim();
  document.querySelectorAll('.ef-stu-label').forEach(function(lbl) {
    var name = lbl.querySelector('.ef-stu-name').textContent.toLowerCase();
    lbl.style.display = name.includes(q) ? 'flex' : 'none';
  });
}

function selectAllExtraFeeStudents(select) {
  document.querySelectorAll('.ef-stu-label').forEach(function(lbl) {
    if(lbl.style.display !== 'none') { // Only check visible/searched students
      lbl.querySelector('.ef-stu-cb').checked = select;
    }
  });
}

function submitExtraFees() {
  var title = document.getElementById('ef-title').value.trim();
  var amount = parseInt(document.getElementById('ef-amount').value);
  var dueDate = document.getElementById('ef-duedate').value;
  var classId = document.getElementById('ef-class').value;
  var desc = document.getElementById('ef-desc').value.trim();

  if (!title || !amount || !dueDate || !classId) {
    toast('Please fill all required fields', 'error');
    return;
  }

  var studentIds = [];
  document.querySelectorAll('.ef-stu-cb:checked').forEach(function(cb) { studentIds.push(cb.value); });

  if (!studentIds.length) {
    toast('Please select at least one student', 'error');
    return;
  }

  // 3. Smart Confirmation Feature
  var totalVal = amount * studentIds.length;
  if (!confirm('You are about to assign "' + title + '" (Rs. ' + amount + ') to ' + studentIds.length + ' student(s).\n\nTotal Value generated: Rs. ' + totalVal.toLocaleString() + '.\n\nProceed?')) {
    return;
  }

  var btn = document.getElementById('ef-submit-btn');
  setLoading(btn, true);

  var payload = { title: title, amount: amount, dueDate: dueDate, classId: classId, studentIds: studentIds, description: desc, session: currentSession };

  apiPost(API_BASE_URL + '/fee/extra-dues', payload, true)
    .then(function() {
      toast('Extra fees assigned successfully!');
      document.getElementById('ef-title').value = '';
      document.getElementById('ef-amount').value = '';
      document.getElementById('ef-desc').value = '';
      selectAllExtraFeeStudents(false);
      loadExtraDuesHistory(); // Refresh table immediately
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Assign Extra Fees'; });
}

// 2. The list: search, filters and pages (it showed the last 100 entries of the whole school and no more)
var efPage = 1, efReq = 0, efTimer = null;
function efFilterChanged(typing) {
  clearTimeout(efTimer);
  efTimer = setTimeout(function() { loadExtraDuesHistory(1); }, typing ? 350 : 0);
}
function initExtraDuesFilters() {
  var ses = document.getElementById('efh-session'), cls = document.getElementById('efh-class');
  if (ses && !ses.options.length) {
    ses.innerHTML = '<option value="">All sessions</option>' + sessionList().filter(function(o) { return o.prepared !== false; }).map(function(o) {
      return '<option value="' + o.session + '">' + escH(sessionLabelOf(o.session)) + '</option>';
    }).join('');
  }
  if (cls && cls.options.length <= 1) {
    cls.innerHTML = '<option value="">All classes</option>' + classes.map(function(c) { return '<option value="' + c._id + '">' + escH(c.className) + '</option>'; }).join('');
  }
}
function loadExtraDuesHistory(page) {
  var tbody = document.getElementById('ef-history-tbody'); 
  if (!tbody) return;
  initExtraDuesFilters();
  if (typeof page === 'number') efPage = page;
  var val = function(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
  var q = ['page=' + efPage, 'limit=50'];
  [['q', 'efh-q'], ['status', 'efh-status'], ['classId', 'efh-class'], ['session', 'efh-session']].forEach(function(f) {
    if (val(f[1])) q.push(f[0] + '=' + encodeURIComponent(val(f[1])));
  });
  var filtered = q.length > 2, my = ++efReq;

  tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;">Loading...</td></tr>';

  apiGet(API_BASE_URL + '/fee/extra-dues?' + q.join('&'), true)
    .then(function(res) {
      if (my !== efReq) return;
      var notices = res.data || [];
      var pg = res.pagination || { page: 1, totalPages: 1 }, tot = res.totals;
      // the last entry of the last page was deleted
      if (!notices.length && efPage > 1 && pg.totalPages >= 1) return loadExtraDuesHistory(Math.min(pg.totalPages, efPage - 1));
      var rs = function(n) { return 'Rs.' + Number(n || 0).toLocaleString('en-IN'); };
      var totEl = document.getElementById('efh-totals');
      if (totEl) totEl.innerHTML = tot && tot.count ? '<b>' + tot.count + '</b> entr' + (tot.count === 1 ? 'y' : 'ies') + ' &middot; <b style="color:#dc2626">' + rs(tot.pending) + '</b> still to pay (' + tot.pendingCount + ') &middot; <b style="color:#059669">' + rs(tot.paid) + '</b> paid' : '';
      var pager = document.getElementById('efh-pager');
      if (pager) pager.innerHTML = pg.totalPages > 1
        ? '<button class="btn-edit" ' + (efPage <= 1 ? 'disabled ' : '') + 'onclick="loadExtraDuesHistory(' + (efPage - 1) + ')">&larr; Newer</button>' +
          '<span>Page ' + efPage + ' of ' + pg.totalPages + '</span>' +
          '<button class="btn-edit" ' + (efPage >= pg.totalPages ? 'disabled ' : '') + 'onclick="loadExtraDuesHistory(' + (efPage + 1) + ')">Older &rarr;</button>'
        : '';

      if (notices.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color: var(--slate-500); padding: 20px;">' + (filtered ? 'Nothing found with this search.' : 'No extra dues assigned yet.') + '</td></tr>';
        return;
      }

      var html = '';
      notices.forEach(function(n) {
        // 1. Encoded description for Edit modal
        var safeDesc = encodeURIComponent(n.description || '');
        
        // 2. Dates
        var formattedDueDate = n.dueDate ? n.dueDate.split('T')[0] : '';
        var displayDueDate = n.dueDate ? new Date(n.dueDate).toLocaleDateString('en-IN') : 'N/A';
        var assignDate = n.createdAt ? new Date(n.createdAt).toLocaleDateString('en-IN') : '-';
        
        // 3. Arguments for Edit Modal
        var editArgs = `'${n._id}', '${escA(n.title)}', ${n.amount}, '${formattedDueDate}', '${safeDesc}'`;

        // 4. Status Badge
        var statusHtml = n.isPaid 
            ? `<span style="color: #10B981; font-weight: 800; font-size: 10px; background: #D1FAE5; padding: 3px 8px; border-radius: 6px; border: 1px solid #A7F3D0;">PAID</span>`
            : `<span style="color: #EF4444; font-weight: 800; font-size: 10px; background: #FEE2E2; padding: 3px 8px; border-radius: 6px; border: 1px solid #FECACA;">PENDING</span>`;

        // 5. Actions
        var actions = '';
        if (!n.isPaid) {
          actions += `<button class="btn-edit" onclick="openEditExtraDue(${editArgs})" style="margin-right: 6px;">Edit</button>`;
          actions += `<button class="btn-danger" onclick="deleteExtraDue('${n._id}')" style="margin-right: 10px;">Del</button>`;
          actions += `<button class="btn-primary" style="padding: 5px 10px; font-size: 11px; border-radius: 6px;" onclick="openOfflinePaymentModal('${n._id}')">Receive Pay</button>`;
        } else {
          // Format the payment source beautifully based on your rules
          var source = (n.paymentSource || 'online').toLowerCase();
          var paidVia = 'App Online'; // Default for App
          
          if (source === 'cash' || source === 'cheque') {
            paidVia = source.charAt(0).toUpperCase() + source.slice(1) + ' (Desk Offline)';
          } else if (source === 'pos' || source === 'desk_upi' || source === 'manual_online') {
            paidVia = 'QR / POS (Desk Online)';
          }

          // Show the specific payment mode label
          actions += `<span style="font-size: 10px; font-weight: 800; color: #059669; background: #D1FAE5; padding: 4px 8px; border-radius: 6px; border: 1px solid #A7F3D0; margin-right: 8px;">&#10003; via ${paidVia}</span>`;
          
          // Add the new UNDO button
          actions += `<button class="btn-danger" style="padding: 4px 8px; font-size: 10px; border-radius: 6px;" onclick="revertExtraDuePayment('${n._id}')" title="Undo Payment">&#8634; Undo</button>`;
        }

        // 6. Student Info formatting
        var stuName = (n.studentId && n.studentId.name) ? escH(n.studentId.name) : 'Unknown Student';
        var stuClass = (n.studentId && n.studentId.classId && n.studentId.classId.className) ? escH(n.studentId.classId.className) : '';
        var stuRoll = (n.studentId && n.studentId.rollNo) ? escH(n.studentId.rollNo) : '';
        
        var stuSubText = [];
        if (stuClass) stuSubText.push('Class ' + stuClass);
        if (stuRoll) stuSubText.push('Roll ' + stuRoll);
        var stuSubHtml = stuSubText.length > 0 ? `<div style="font-size: 10px; color: var(--text3); margin-top: 2px; font-weight: 600;">${stuSubText.join(' • ')}</div>` : '';

        // 7. Render exactly 7 columns to match the 7 <th> headers
        html += `<tr>
          <td style="font-size: 12px; font-weight: 600; color: var(--text2);">${assignDate}</td>
          <td>
            <div style="font-weight: 800; color: var(--text); font-size: 13px;">${stuName}</div>
            ${stuSubHtml}
          </td>
          <td>
            <div style="font-weight: 700; color: var(--slate-800); font-size: 13px;">${escH(n.title)}</div>
            ${n.description ? `<div style="font-size: 10px; color: var(--text3); margin-top: 2px; max-width: 180px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escH(n.description)}">${escH(n.description)}</div>` : ''}
          </td>
          <td style="font-size: 12px; font-weight: 700; color: var(--text2);">${displayDueDate}</td>
          <td style="font-family: 'JetBrains Mono', monospace; font-weight: 800; color: var(--brand); font-size: 14px;">Rs.${n.amount.toLocaleString('en-IN')}</td>
          <td>${statusHtml}</td>
          <td style="display: flex; align-items: center; border-bottom: none;">${actions}</td>
        </tr>`;
      });

      tbody.innerHTML = html;
    })
    .catch(function(e) {
      if (my !== efReq) return;
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color: #EF4444; padding: 15px;">Failed to load history: ${escH(e.message)}</td></tr>`;
    });
}

function openEditExtraDue(id, title, amount, dueDate, safeDesc) {
  document.getElementById('eed-id').value = id;
  document.getElementById('eed-title').value = title;
  document.getElementById('eed-amount').value = amount;
  document.getElementById('eed-duedate').value = dueDate;
  document.getElementById('eed-desc').value = decodeURIComponent(safeDesc || ''); // <-- ADDED
  openModal('edit-extradue-modal');
}

function saveEditExtraDue() {
  var id = document.getElementById('eed-id').value;
  var title = document.getElementById('eed-title').value.trim();
  var amount = parseInt(document.getElementById('eed-amount').value);
  var dueDate = document.getElementById('eed-duedate').value;
  var desc = document.getElementById('eed-desc').value.trim(); // <-- ADDED

  if(!title || !amount || !dueDate) { toast('All fields required', 'error'); return; }

  var btn = document.getElementById('eed-save-btn');
  setLoading(btn, true);

  // <-- ADDED description to the payload
  withCode(function(code) { return apiPut(API_BASE_URL + '/fee/extra-dues/' + id, withCodeBody({ title: title, amount: amount, dueDate: dueDate, description: desc }, code), true); })
    .then(function() {
      toast('Extra Due updated successfully');
      closeModal('edit-extradue-modal');
      loadExtraDuesHistory(); 
    })
    .catch(function(e) { toast(e.message, 'error'); })
    .finally(function() { setLoading(btn, false); btn.innerHTML = 'Save Changes'; });
}

function deleteExtraDue(id) {
  if(!confirm('Are you sure you want to delete this unpaid fee?')) return;
  withCode(function(code) { return apiDelete(API_BASE_URL + '/fee/extra-dues/' + id, true, codeHeader(code)); })
    .then(function() {
      toast('Extra Due deleted');
      loadExtraDuesHistory(); // Refresh Table
    })
    .catch(function(e) { toast(e.message, 'error'); });
}

// Open the modal
function openOfflinePaymentModal(noticeId) {
  document.getElementById('offline-extradue-id').value = noticeId;
  document.getElementById('offline-extradue-mode').value = 'cash';
  document.getElementById('offline-extradue-remark').value = '';
  openModal('mark-extradue-paid-modal');
}

// Submit to backend
function submitOfflineExtraDuePayment() {
  var id = document.getElementById('offline-extradue-id').value;
  var mode = document.getElementById('offline-extradue-mode').value;
  var remark = document.getElementById('offline-extradue-remark').value.trim();

  var btn = document.getElementById('offline-extradue-save-btn');
  setLoading(btn, true);

  apiPost(API_BASE_URL + '/fee/extra-dues/' + id + '/mark-paid', { paymentMode: mode, remark: remark }, true)
    .then(function() {
      toast('Payment marked successfully!', 'success');
      closeModal('mark-extradue-paid-modal');
      loadExtraDuesHistory(); // Refresh the table
    })
    .catch(function(e) {
      toast(e.message, 'error');
    })
    .finally(function() {
      setLoading(btn, false);
      btn.innerHTML = 'Confirm Payment';
    });
}

function revertExtraDuePayment(id) {
  if (!confirm('Are you sure you want to UNDO this payment?\n\nThis will mark the fee as UNPAID again and it will reappear in the parent\'s app as pending.')) {
    return;
  }

  withCode(function(code) { return apiPost(API_BASE_URL + '/fee/extra-dues/' + id + '/revert', withCodeBody({}, code), true); })
    .then(function() {
      toast('Payment reverted successfully!', 'success');
      loadExtraDuesHistory(); // Refresh the table
    })
    .catch(function(e) {
      toast(e.message, 'error');
    });
}