// js/fee-receipts.js — Fee collection with saved receipts (desk: Previous Due + months ticked in order)
// Load AFTER js/fee-management.js. Only for schools switched to the new fee collection
// (GET /api/fee-collection/mode = 'receipts', set by scripts/feeMode.js). For every other
// school the old screens of fee-management.js run exactly as before. For 'receipts' it replaces:
//   Tab 4 Fee Status  : list, student detail, checkout (Previous Due + months ticked in order), month history
//   Receipts          : saved on the server, numbered RCPT/2026-27/000001, reprint = identical copy
//   Tab 5 Collection  : built from saved receipts
//   Tab 6 Dues        : built from month balances
// Everything else in fee-management.js (Fee Heads, Transport, Fee Setup, Other Dues,
// concession modal, transport assignment, delete-code prompt, toasts) is reused as-is.
//
// Money rules (same as the server, utils/feeLedger.js planDesk - the server re-checks everything and is final):
//   • Previous Due = what earlier receipts left unpaid (minus = advance paid earlier). Always included.
//   • Months nobody has taken yet are ticked in order, oldest first, no skipping. Nothing starts ticked.
//   • Money clears the Previous Due first, then the ticked months (oldest first).
//   • Less money: the rest is the next Previous Due. More money: advance on the next months
//     (shows as minus Previous Due next time); beyond the session → refused.
//   • Each month still keeps its own balance (nothing is moved between months).
//   • late fee only on months that are due (never upcoming); waiver goes on one month of the receipt
//   • whole rupees only

(function () {
  'use strict';

  var API_FC = API_BASE_URL + '/fee-collection';

  var FR = {
    data: [],          // students from /status
    meta: null,
    state: {},         // checkout state per `${sid}|${type}`
    expanded: null,
    mode: null,        // 'legacy' | 'receipts' (null until the server answered)
    modeReady: null,   // Promise<mode>
    attention: [],     // parent-app payments that fitted no month
  };
  window.FEE_RECEIPTS = FR;  // handy for debugging in the browser console

  // The old page functions this file replaces. They are kept and used again for schools still
  // on the old system ('legacy'): every replaced function asks FR.mode which one to run.
  var TAKEN_OVER = ['loadFeeStatus', 'filterStudents', 'renderStudentList', 'toggleStudent', 'buildStudentDetail',
    'loadCollectionReport', 'rptFilterRows', 'exportCollectionExcel', 'printCollectionReport', 'loadDuesReport'];
  var OLD = {};
  TAKEN_OVER.forEach(function (n) { OLD[n] = window[n]; });

  /* ════════════════════════════ helpers ════════════════════════════ */

  function rs(n) { return 'Rs.' + Number(n || 0).toLocaleString('en-IN'); }
  function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function esc(s) { return (typeof escH === 'function') ? escH(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function newRequestId() {
    var a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function wholeRupees(str) {
    // '' → 0; '12' → 12; '12.5' / '-1' / 'abc' → NaN
    var s = String(str == null ? '' : str).trim();
    if (s === '') return 0;
    if (!/^\d+$/.test(s)) return NaN;
    return parseInt(s, 10);
  }
  function fmtDateTime(d) {
    var dt = new Date(d);
    return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) + ', ' +
      dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  }
  function modeLabel(m) { return m === 'manual_online' ? 'Online (Desk)' : m === 'online' ? 'Online (App)' : 'Cash'; }
  // "December 2026": the receipt's own month in India time (the dues on it were worked out for this month)
  function istMonthYear(d) {
    var t = new Date(d).getTime();
    if (isNaN(t)) return '';
    var dt = new Date(t + 330 * 60000);
    return MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear();
  }
  function stuById(sid) { return FR.data.find(function (s) { return s.studentId === sid; }); }
  function ledgerOf(stu, type) { return type === 'regular' ? stu.regular : stu.transportLedger; }
  function monthOf(led, mi) { return led.months.find(function (m) { return m.monthIndex === mi; }); }
  function monthLabel(m) { return m.monthName + ' ' + m.year; }

  // fetch wrapper that keeps the server's error code/details (api.js drops them)
  function req(method, url, body) {
    var token = (typeof getAuthToken === 'function') ? getAuthToken() : localStorage.getItem('token');
    return fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || j.success === false) {
          var e = new Error(j.message || ('Request failed (' + r.status + ')'));
          e.status = r.status; e.code = j.code; e.details = j.details;
          if (r.status === 401 && typeof handleAuthError === 'function') handleAuthError(e);
          throw e;
        }
        return j;
      });
    });
  }

  /* ═══════════════════════ checkout maths (mirror of server) ═══════════════════════ */

  function st(sid, type) {
    var k = sid + '|' + type;
    if (!FR.state[k]) {
      FR.state[k] = {
        sel: {}, late: 0, lateMode: 'each', lateCustom: {}, waiver: 0, waiverMonth: null,
        amountStr: '', touched: false, online: false, remark: '', requestId: newRequestId(), busy: false,
      };
    }
    return FR.state[k];
  }
  function resetState(sid, type) { delete FR.state[sid + '|' + type]; }

  /** Months already taken by a receipt and still unpaid = the Previous Due (oldest first). */
  function carriedOf(led) { return led.months.filter(function (m) { return m.billed && m.balance > 0; }).sort(function (a, b) { return a.order - b.order; }); }
  /** Months nobody has taken yet = the months to tick, in this order. */
  function openOf(led) { return led.months.filter(function (m) { return !m.billed && m.balance > 0; }).sort(function (a, b) { return a.order - b.order; }); }

  /**
   * Mirror of the server's planDesk (utils/feeLedger.js).
   * Returns { lines, advanceLines, totals, lateMap, waiverMonth, errors[], hint, amount, eligibleLate[], carried[], open[] }
   */
  function compute(stu, type) {
    var led = ledgerOf(stu, type);
    var S = st(stu.studentId, type);
    var out = { lines: [], advanceLines: [], totals: null, lateMap: {}, waiverMonth: null, errors: [], hint: '', amount: 0, eligibleLate: [], carried: [], open: [] };
    if (!led) return out;
    var carried = carriedOf(led), open = openOf(led);
    out.carried = carried; out.open = open;

    // ticked months: the first k open months (the screen only allows that; checked again here)
    var k = 0;
    while (k < open.length && S.sel[open[k].monthIndex]) k++;
    var sel = open.slice(0, k);
    open.slice(k).forEach(function (m) { if (S.sel[m.monthIndex]) out.errors.push('Months are paid in order - tick ' + open[k].monthName + ' first'); });
    var credit = open.filter(function (m) { return m.advancePaid > 0; });
    var missed = credit.filter(function (m) { return !S.sel[m.monthIndex]; })[0];
    if (missed && (k > 0 || carried.length)) out.errors.push(rs(missed.advancePaid) + ' is already paid in advance for ' + missed.monthName + ' - tick up to ' + missed.monthName);
    if (!k && !carried.length) {
      out.hint = credit.length
        ? rs(credit[0].advancePaid) + ' is already paid in advance for ' + credit[0].monthName + ' - tick ' + credit[0].monthName + ' to use it'
        : (open.length ? 'Tick the months to pay, starting with ' + open[0].monthName : 'Nothing is due for this session');
    }

    var onReceipt = carried.map(function (m) { return { m: m, kind: 'carried' }; }).concat(sel.map(function (m) { return { m: m, kind: 'selected' }; }));

    // late fee: months of this receipt that are due
    var eligible = onReceipt.filter(function (x) { return x.m.category !== 'upcoming'; }).map(function (x) { return x.m; });
    out.eligibleLate = eligible.map(function (m) { return m.monthIndex; });
    var late = S.late;
    if (isNaN(late)) out.errors.push('Late fee must be a whole number of rupees');
    else if (S.lateMode === 'custom' && eligible.length > 1) {
      eligible.forEach(function (m) {
        var v = wholeRupees(S.lateCustom[m.monthIndex]);
        if (isNaN(v)) out.errors.push('Late fee for ' + m.monthName + ' must be a whole number');
        else if (v > 0) out.lateMap[m.monthIndex] = v;
      });
    } else if (late > 0) {
      if (!eligible.length) out.errors.push('Late fee can only be added to months that are due (not upcoming months)');
      else if (S.lateMode === 'once' || eligible.length === 1) out.lateMap[eligible[0].monthIndex] = late;
      else eligible.forEach(function (m) { out.lateMap[m.monthIndex] = late; });
    }

    // waiver month: the chosen one -> the last ticked month -> the last Previous Due month.
    // More than that month's balance goes on the other months of this receipt, latest first,
    // so one waiver can clear several months (same rule as the server's planDesk)
    var wv = S.waiver;
    if (isNaN(wv)) out.errors.push('Waiver must be a whole number of rupees');
    else if (wv > 0 && onReceipt.length) {
      var ids = onReceipt.map(function (x) { return x.m.monthIndex; });
      out.waiverMonth = (S.waiverMonth != null && ids.indexOf(S.waiverMonth) > -1) ? S.waiverMonth
        : (sel.length ? sel[sel.length - 1].monthIndex : carried[carried.length - 1].monthIndex);
    } else if (wv > 0) out.errors.push('Tick a month first, then give the waiver');

    function lineOf(m, kind) {
      return { m: m, kind: kind, monthIndex: m.monthIndex, category: m.category, balanceBefore: m.balance,
        fullDue: kind === 'carried' ? m.balance : m.fullDue, advanceBefore: kind === 'carried' ? 0 : m.advancePaid,
        lateFee: 0, waiver: 0, dueNow: m.balance, paid: 0, balanceAfter: m.balance };
    }
    var lines = onReceipt.map(function (x) {
      var l = lineOf(x.m, x.kind);
      l.lateFee = out.lateMap[x.m.monthIndex] || 0;
      l.dueNow = x.m.balance + l.lateFee;
      return l;
    });
    if (wv > 0 && out.waiverMonth != null) {
      var room = lines.reduce(function (s, l) { return s + l.dueNow; }, 0);
      if (wv > room) out.errors.push('Waiver ' + rs(wv) + ' is more than everything on this receipt ' + rs(room));
      else {
        var leftW = wv;
        // amount not typed = pay everything left, so the receipt clears all
        var recv = S.touched ? wholeRupees(S.amountStr) : Infinity;
        if (isNaN(recv)) recv = 0;
        if (wv + recv >= room) {
          // clears everything: chosen month first, then the other months latest first
          lines.filter(function (l) { return l.monthIndex === out.waiverMonth; })
            .concat(lines.filter(function (l) { return l.monthIndex !== out.waiverMonth; }).sort(function (a, b) { return b.m.order - a.m.order; }))
            .forEach(function (l) {
              if (leftW <= 0) return;
              l.waiver = Math.min(leftW, l.dueNow);
              l.dueNow -= l.waiver;
              leftW -= l.waiver;
            });
        } else {
          // something stays unpaid: money on the oldest months, waiver on the next, the rest on the newest
          // month (same rule as the server's planDesk)
          var money = recv;
          lines.forEach(function (l) {
            var byMoney = Math.min(money, l.dueNow);
            money -= byMoney;
            if (leftW > 0 && byMoney < l.dueNow) { l.waiver = Math.min(leftW, l.dueNow - byMoney); leftW -= l.waiver; }
          });
          lines.forEach(function (l) { l.dueNow -= l.waiver; });
        }
      }
    }

    var toBePaid = lines.reduce(function (s, l) { return s + Math.max(0, l.dueNow); }, 0);
    var amount = S.touched ? wholeRupees(S.amountStr) : toBePaid;
    if (isNaN(amount)) { out.errors.push('Amount receiving must be a whole number of rupees'); amount = 0; }
    out.amount = amount;

    // Previous Due first, then the ticked months - oldest first in each
    var left = amount;
    lines.forEach(function (l) { var tk = Math.min(left, Math.max(0, l.dueNow)); l.paid = tk; left -= tk; l.balanceAfter = l.dueNow - tk; });
    // more money: advance on the next months nobody has taken yet
    var adv = [];
    for (var i = k; i < open.length && left > 0; i++) {
      var al = lineOf(open[i], 'advance');
      al.paid = Math.min(left, open[i].balance);
      al.balanceAfter = open[i].balance - al.paid;
      left -= al.paid;
      adv.push(al);
    }
    if (left > 0 && !out.errors.length) out.errors.push('Amount is ' + rs(left) + ' more than everything due for this session');

    var carriedTotal = lines.filter(function (l) { return l.kind === 'carried'; }).reduce(function (s, l) { return s + l.balanceBefore; }, 0);
    var creditUsed = lines.filter(function (l) { return l.kind === 'selected'; }).reduce(function (s, l) { return s + l.advanceBefore; }, 0);
    var previousDue = carriedTotal - creditUsed;
    var monthsDue = lines.filter(function (l) { return l.kind === 'selected'; }).reduce(function (s, l) { return s + l.fullDue; }, 0);
    // before anything is ticked, the box still shows the whole Previous Due (incl. advance as minus)
    var shownPrev = (k || carried.length) ? previousDue : carriedTotal - credit.reduce(function (s, m) { return s + m.advancePaid; }, 0);
    out.totals = {
      previousDue: previousDue, shownPreviousDue: shownPrev, monthsDue: monthsDue,
      totalDues: previousDue + monthsDue,
      lateFee: lines.reduce(function (s, l) { return s + l.lateFee; }, 0),
      waiver: lines.reduce(function (s, l) { return s + l.waiver; }, 0),
      toBePaid: toBePaid, paid: amount,
      advance: adv.reduce(function (s, l) { return s + l.paid; }, 0),
      balanceAfter: toBePaid - amount,
    };
    out.lines = lines;
    out.advanceLines = adv;
    if (!lines.length) { if (!out.errors.length) out.errors.push(out.hint || 'Tick a month to pay'); }
    else if (amount === 0 && !out.totals.waiver && !out.totals.lateFee) out.errors.push('Enter the amount received');
    return out;
  }

  /* ═══════════════════════════ Tab 4: list ═══════════════════════════ */

  window.loadFeeStatus = function () {
    var session = document.getElementById('st-session').value;
    var classId = document.getElementById('st-class').value;
    if (!session) { toast('Session not loaded yet', 'error'); return Promise.resolve(); }
    var el = document.getElementById('stu-list-container');
    el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">&#8987;</div>Loading...</div></div>';
    FR.state = {};
    var url = API_FC + '/status?session=' + encodeURIComponent(session) + (classId ? '&classId=' + encodeURIComponent(classId) : '');
    var mine = FR.listNo = (FR.listNo || 0) + 1;    // class changed again while this one was loading: only the last choice may fill the list
    return req('GET', url).then(function (res) {
      if (mine !== FR.listNo) return;
      FR.data = (res.data || []).map(decorate);
      FR.meta = res.meta || null;
      window.feeStatusData = FR.data;  // used by the concession modal + tab switching
      feeStatusData = FR.data;
      var showWrap = document.getElementById('st-show-wrap');
      if (showWrap) showWrap.style.display = FR.meta && FR.meta.position && FR.meta.position !== 'current' ? 'none' : '';
      if (!FR.data.length) {
        var nextEmpty = res.structure && FR.meta && FR.meta.position === 'next';
        el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">' + (res.structure ? '&#10003;' : '!') + '</div>' +
          (nextEmpty ? 'No students in ' + esc(session) + ' yet. Promote students to ' + esc(session) + ' on the <a href="sessions.html">New Session page</a> first.'
            : res.structure ? 'No students found.' : 'No fee structure for ' + esc(session) + '. Go to Fee Setup (Tab 3) first.') + '</div></div>';
        return;
      }
      if (FR.expanded && !stuById(FR.expanded)) FR.expanded = null;
      // opened from "Collect old dues": show that student straight away
      var want = null;
      try { want = sessionStorage.getItem('feeOpenStudent'); if (want) sessionStorage.removeItem('feeOpenStudent'); } catch (e) {}
      if (want && stuById(want)) FR.expanded = want;
      filterStudents();
      if (want && FR.expanded === want) {
        var row = document.getElementById('sr-' + want);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }).catch(function (e) {
      if (mine !== FR.listNo) return;
      el.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">!</div>' + esc(e.message) + '</div></div>';
    });
  };

  // extra fields older helpers expect (concession modal reads stu.entries)
  function decorate(s) {
    var seen = {};
    s.entries = [];
    (s.regular ? s.regular.months : []).forEach(function (m) {
      (m.heads || []).forEach(function (h) {
        if (h.feeHeadId && !seen[h.feeHeadId]) { seen[h.feeHeadId] = 1; s.entries.push({ feeHeadId: h.feeHeadId, feeHeadName: h.name }); }
      });
    });
    s.totalPaid = s.totals.paid;
    return s;
  }

  window.filterStudents = function () {
    var q = (document.getElementById('st-search') ? document.getElementById('st-search').value : '').toLowerCase().trim();
    var show = document.getElementById('st-show') ? document.getElementById('st-show').value : '';
    window.filteredStatus = FR.data.filter(function (s) {
      if (show === 'old' && !(s.previousDues && s.previousDues.total > 0)) return false;
      return !q || (s.name && s.name.toLowerCase().indexOf(q) > -1) || String(s.rollNo || '').toLowerCase().indexOf(q) > -1 ||
        String(s.fatherName || '').toLowerCase().indexOf(q) > -1;
    });
    renderStudentList();
  };

  /* ═════════════════════ previous session dues (sessions that are over) ═════════════════════ */

  // a light "Defaulter" label next to the name when fees of an earlier session are unpaid (CEO)
  function defaulterTag(s) {
    return s.previousDues && s.previousDues.total > 0
      ? ' <span class="fr-def" title="Unpaid fees of ' + esc(s.previousDues.sessions.map(function (x) { return x.session + ': ' + rs(x.total); }).join(', ')) + '">Defaulter</span>'
      : '';
  }
  function oldDuesBox(stu) {
    var pd = stu.previousDues;
    if (!pd || !(pd.total > 0)) return '';
    return pd.sessions.map(function (x) {
      return '<div class="old-due-box">&#9888; Previous session dues ' + esc(x.session) + (x.className ? ' (' + esc(x.className) + ')' : '') + ': ' + rs(x.total) +
        (x.transport ? ' <span style="font-weight:600">(fees ' + rs(x.regular) + ' + transport ' + rs(x.transport) + ')</span>' : '') +
        ' <button type="button" onclick="frCollectOld(\'' + stu.studentId + '\',\'' + esc(x.session) + '\',\'' + esc(x.classId || '') + '\')">Collect ' + esc(x.session) + ' dues</button></div>';
    }).join('');
  }
  // Old dues are collected in that session's own view (its months and its class), receipt numbered in the current series.
  // The page reloads in that session and opens the student in Fee Status straight away.
  window.frCollectOld = function (sid, session, classId) {
    if (typeof window.switchViewSession === 'function') window.switchViewSession(session, sid, classId || null);
  };

  function rowSummaryHtml(s) {
    var dueNow = s.totals.regDueTillNow + s.totals.trnDueTillNow;
    var cls = s.class ? s.class.className : '-';
    return '<div class="stu-summary" onclick="toggleStudent(\'' + s.studentId + '\')">' +
      '<div class="stu-av">' + esc((s.name || '?').charAt(0).toUpperCase()) + '</div>' +
      '<div class="stu-info"><div class="stu-name">' + esc(s.name) + defaulterTag(s) +
      (s.concessions && s.concessions.length ? ' <span title="Concession active" style="font-size:11px">&#127942;</span>' : '') + '</div>' +
      '<div class="stu-sub">' + esc(cls) + (s.currentClass ? ' <span style="color:#b45309">(now ' + esc(s.currentClass.className) + ')</span>' : '') +
      (s.rollNo ? ' &middot; Roll ' + esc(s.rollNo) : '') + (s.fatherName ? ' &middot; S/O ' + esc(s.fatherName) : '') + '</div></div>' +
      '<div class="stu-badges">' + (s.previousDues && s.previousDues.total > 0 ? '<span class="s-badge sb-old" title="Unpaid fees of earlier sessions">Old ' + rs(s.previousDues.total) + '</span>' : '') +
      '<span class="s-badge sb-paid">' + rs(s.totals.paid) + '</span>' +
      (dueNow > 0 ? '<span class="s-badge sb-due">' + rs(dueNow) + ' due</span>' : '<span class="s-badge sb-zero">Rs.0 due</span>') +
      (s.totals.sessionDue > 0 ? '<span class="s-badge sb-due" style="opacity:.7">' + rs(s.totals.sessionDue) + ' session</span>' : '<span class="s-badge sb-zero">All clear</span>') +
      '</div><div class="stu-chevron">&#9660;</div></div>';
  }

  window.renderStudentList = function () {
    var el = document.getElementById('stu-list-container');
    var list = window.filteredStatus || [];
    if (!list.length) { el.innerHTML = '<div class="fm-card"><div class="fm-empty">No match.</div></div>'; return; }
    el.innerHTML = list.map(function (s) {
      var open = FR.expanded === s.studentId;
      return '<div class="stu-row' + (open ? ' expanded' : '') + '" id="sr-' + s.studentId + '">' +
        '<div id="srs-' + s.studentId + '">' + rowSummaryHtml(s) + '</div>' +
        '<div class="stu-detail" id="sd-' + s.studentId + '">' + (open ? buildDetail(s) : '') + '</div></div>';
    }).join('');
    if (FR.expanded) { refreshPanel(FR.expanded, 'regular'); refreshPanel(FR.expanded, 'transport'); }
  };

  window.toggleStudent = function (sid) {
    var prev = FR.expanded;
    if (prev) {
      var p = document.getElementById('sr-' + prev);
      if (p) p.classList.remove('expanded');
    }
    if (prev === sid) { FR.expanded = null; return; }
    FR.expanded = sid;
    var row = document.getElementById('sr-' + sid);
    var det = document.getElementById('sd-' + sid);
    var stu = stuById(sid);
    if (!row || !det || !stu) return;
    det.innerHTML = buildDetail(stu);
    row.classList.add('expanded');
    refreshPanel(sid, 'regular');
    refreshPanel(sid, 'transport');
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  // the old name, in case anything else calls it
  window.buildStudentDetail = function (stu) { return buildDetail(stu); };

  /* ═══════════════════════════ Tab 4: detail ═══════════════════════════ */

  function buildDetail(stu) {
    var sid = stu.studentId;
    var session = currentSession || document.getElementById('st-session').value;
    var curName = (FR.meta && FR.meta.currentOrder >= 0 && FR.meta.currentOrder <= 11)
      ? SHORT_MONTHS[(FR.meta.startMonth + FR.meta.currentOrder) % 12] : 'now';
    var t = stu.totals;
    var pos = (FR.meta && FR.meta.position) || 'current';
    var html = oldDuesBox(stu) + (pos === 'past' && stu.currentClass
      ? '<div class="fr-note">Class in ' + esc(session) + ': <b>' + esc(stu.class ? stu.class.className : '-') + '</b> &middot; now in <b>' + esc(stu.currentClass.className) + '</b>. ' +
        'Money taken here clears ' + esc(session) + ' dues; the receipt gets a ' + esc((window.SESSION_INFO && window.SESSION_INFO.current) || 'current') + ' number.</div>'
      : '') + '<div class="stu-detail-header">' +
      '<div class="stu-detail-av">' + esc((stu.name || '?').charAt(0).toUpperCase()) + '</div>' +
      '<div style="flex:1;min-width:0"><div class="stu-full-name">' + esc(stu.name) + defaulterTag(stu) + '</div>' +
      '<div class="stu-detail-sub"><span>' + esc(stu.class ? stu.class.className : '-') + '</span>' +
      (stu.rollNo ? '<span>Roll ' + esc(stu.rollNo) + '</span>' : '') +
      (stu.fatherName ? '<span>S/O ' + esc(stu.fatherName) + '</span>' : '') +
      (stu.phone ? '<span>' + esc(stu.phone) + '</span>' : '') + '</div></div>' +
      '<div class="stu-sum-badges">' +
      '<div class="sum-box sum-paid"><div class="sl">Paid</div><div class="sv">' + rs(t.paid) + '</div></div>' +
      '<div class="sum-box sum-due"><div class="sl">Reg Due till ' + curName + '</div><div class="sv">' + rs(t.regDueTillNow) + '</div></div>' +
      '<div class="sum-box sum-due" style="border-color:#fed7aa;background:#fff7ed"><div class="sl" style="color:#fdba74">&#128652; Trn Due till ' + curName + '</div><div class="sv" style="color:#ea580c">' + rs(t.trnDueTillNow) + '</div></div>' +
      '<div class="sum-box sum-due" style="opacity:.8"><div class="sl">Session Due</div><div class="sv">' + rs(t.sessionDue) + '</div></div>' +
      '<div class="sum-box sum-total"><div class="sl">Total</div><div class="sv">' + rs(t.total) + '</div></div>' +
      '</div></div>';

    // Transport assignment (existing helper) — a finished session keeps what it had
    var locked = pos === 'past';
    html += '<div class="transport-row"><div class="tl">Transport: ' +
      (stu.transport ? '<b>' + esc(stu.transport.routeName) + '</b>' + (locked ? ' <span class="fr-muted">Rs.' + stu.transport.amount + '/mo in ' + esc(session) + '</span>' : '') : '<span style="color:var(--text3)">Not Assigned</span>') + '</div>' +
      (locked ? '' : '<select onchange="quickAssignTransport(\'' + sid + '\',this.value,\'' + esc(session) + '\')"><option value="">No Transport</option>' +
      (window.transportRoutes || []).map(function (rt) {
        return '<option value="' + rt._id + '"' + (stu.transport && stu.transport.routeId === rt._id ? ' selected' : '') + '>' + esc(rt.name) + ' Rs.' + (pos === 'current' ? rt.amount : (stu.transport && stu.transport.routeId === rt._id ? stu.transport.amount : rt.amount)) + '/mo</option>';
      }).join('') + '</select>') + '</div>';

    // Concession (existing helpers)
    var isAdmin = (localStorage.getItem('userType') || '') === 'institution' && !locked;
    var cons = stu.concessions || [];
    html += '<div class="transport-row" style="border-color:#fde68a;background:#fffbeb">' +
      '<div class="tl" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">&#127942; Concession: ' +
      (cons.length ? cons.map(function (c) {
        return '<span style="display:inline-flex;align-items:center;gap:5px;background:#fef3c7;border:1.5px solid #fcd34d;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:800;color:#92400e">' +
          esc(c.label) + ' <span style="font-size:9px;color:#b45309">(' + (c.appliesTo === 'both' ? 'reg+trn' : esc(c.appliesTo)) + ')</span>' +
          (isAdmin ? ' <span onclick="removeConcession(\'' + c._id + '\')" style="cursor:pointer;color:#b91c1c;font-weight:900">&#10005;</span>' : '') + '</span>';
      }).join('') : '<span style="color:var(--text3)">None</span>') + '</div>' +
      (isAdmin ? '<button class="btn-primary" style="font-size:11px;padding:6px 14px" onclick="openConcessionModal(\'' + sid + '\')">+ Add</button>' : '') +
      '</div>';
    if (cons.length) {
      html += '<div class="fr-note">Concession applies to months not yet paid. Months that already have a receipt keep the amount printed on it.</div>';
    }

    html += sectionHtml(stu, 'regular');
    if (stu.transportLedger) html += sectionHtml(stu, 'transport');
    html += cancelledHtml(stu);
    if (pos === 'current') html += '<div id="fr-prev-' + sid + '">' + previousHtml(stu) + '</div>';
    if (isAdmin) {
      html += '<div class="fr-hlink"><a href="javascript:void(0)" onclick="frStudentHistory(\'' + sid + '\')">&#128338; See every change for ' + esc(stu.name) + ' (History)</a></div>';
    }
    return html;
  }

  // Every payment of the earlier sessions (e.g. 2026-27), newest first, below this session's months (CEO).
  // The list comes with the student's own record; on the class list it is fetched when the student is opened.
  function previousHtml(stu) {
    var list = stu.previousReceipts;
    if (!list) { loadPrevious(stu.studentId); return '<div class="fr-prev"><div class="fr-prev-title">&#128336; Earlier sessions</div><div class="fr-muted">Loading...</div></div>'; }
    if (!list.length) return '';
    var bySession = {};
    list.forEach(function (r) { (bySession[r.session] = bySession[r.session] || []).push(r); });
    return Object.keys(bySession).sort().reverse().map(function (ses) {
      var rows = bySession[ses];
      var total = rows.reduce(function (x, r) { return x + r.paid; }, 0);
      return '<div class="fr-prev"><div class="fr-prev-title">&#128336; ' + esc(ses) + ' &mdash; payments <span class="fr-muted">' + rows.length + ' receipt' + (rows.length === 1 ? '' : 's') + ', ' + rs(total) + '</span></div>' +
        rows.map(function (r) {
          return '<div class="fr-prev-row"><div><a href="javascript:void(0)" onclick="frPrintReceipt(\'' + r.receiptId + '\')">&#128424; ' + esc(r.receiptNo) + '</a>' +
            '<div class="fr-muted">' + esc(fmtDateTime(r.receivedAt)) + ' &middot; ' + (r.mode === 'cash' ? 'Cash' : 'Online') + (r.source === 'import' ? ' &middot; old system' : r.source === 'parent_app' ? ' &middot; parent app' : '') + '</div></div>' +
            '<div>' + (r.type === 'transport' ? '&#128652; Transport' : 'Regular') + (r.months ? ' &middot; ' + esc(r.months) : '') + '</div>' +
            '<div class="fr-prev-amt">' + rs(r.paid) + '</div></div>';
        }).join('') + '</div>';
    }).join('');
  }
  function loadPrevious(sid) {
    if (FR.prevLoading && FR.prevLoading[sid]) return;
    FR.prevLoading = FR.prevLoading || {};
    FR.prevLoading[sid] = true;
    var session = currentSession || document.getElementById('st-session').value;
    req('GET', API_FC + '/student/' + sid + '?session=' + encodeURIComponent(session)).then(function (res) {
      var stu = stuById(sid);
      if (stu) stu.previousReceipts = (res.data && res.data.previousReceipts) || [];
      var el = document.getElementById('fr-prev-' + sid);
      if (el && stu) el.innerHTML = previousHtml(stu);
    }).catch(function () {
      var el = document.getElementById('fr-prev-' + sid);
      if (el) el.innerHTML = '<div class="fr-prev"><div class="fr-prev-title">&#128336; Earlier sessions</div><div class="fr-muted">Could not be loaded. <a href="javascript:void(0)" onclick="frLoadPrevious(\'' + sid + '\')">Try again</a></div></div>';
    }).then(function () { FR.prevLoading[sid] = false; });
  }
  window.frLoadPrevious = loadPrevious;

  // Cancelled receipts stay on the student's account, so a receipt a parent brings back months later
  // can be found and explained (who cancelled it, when and why). They count for nothing.
  function cancelledHtml(stu) {
    var list = stu.cancelledReceipts || [];
    if (!list.length) return '';
    return '<div class="fr-cx"><div class="fr-cx-title">&#10060; Cancelled receipts <span class="fr-cx-n">' + list.length + '</span>' +
      '<span class="fr-muted">not counted in any total</span></div>' +
      list.map(function (c) {
        return '<div class="fr-cx-row">' +
          '<div class="fr-cx-no"><a href="javascript:void(0)" onclick="frPrintReceipt(\'' + c.receiptId + '\')" title="View / print (shows CANCELLED)">&#128424; ' + esc(c.receiptNo) + '</a>' +
          '<div class="fr-muted">' + (c.type === 'transport' ? 'Transport' : 'Regular') + (c.months && c.months.length ? ' &middot; ' + esc(c.months.join(', ')) : '') +
          ' &middot; made ' + esc(fmtDateTime(c.receivedAt)) + '</div></div>' +
          '<div class="fr-cx-amt"><s>' + rs(c.paid) + '</s></div>' +
          '<div class="fr-cx-why">Cancelled ' + esc(fmtDateTime(c.cancelledAt)) + (c.cancelledBy ? ' by <b>' + esc(c.cancelledBy) + '</b>' : '') +
          '<br>Reason: ' + esc(c.cancelReason || '-') + '</div>' +
        '</div>';
      }).join('') + '</div>';
  }
  FR._cancelledHtml = cancelledHtml;

  function sectionHtml(stu, type) {
    var sid = stu.studentId;
    var led = ledgerOf(stu, type);
    var p = 'fr-' + type + '-' + sid;
    var isT = type === 'transport';
    var hasAny = led.months.some(function (m) { return m.status !== 'none'; });
    var html = '<div class="fr-section' + (isT ? ' fr-trn' : '') + '">' +
      '<div class="fr-sec-title">' + (isT ? '&#128652; Transport Fee' + (stu.transport ? ' <span class="fr-muted">' + esc(stu.transport.routeName) + '</span>' : '') : '&#127991; Regular Fee') + '</div>';
    if (!hasAny) return html + '<div class="fr-empty">No ' + (isT ? 'transport' : 'regular') + ' fee for this student in this session.</div></div>';

    html += '<div class="fr-checkout" id="' + p + '">' +
      '<div class="fr-boxes">' +
        '<div class="fr-box fr-prev"><div class="fr-box-head"><span>Previous Due</span><span id="' + p + '-prevtotal"></span></div><div id="' + p + '-prev"></div></div>' +
        '<div class="fr-box fr-mon"><div class="fr-box-head"><span>Months (tick in order)</span><span id="' + p + '-montotal"></span></div><div id="' + p + '-mon"></div></div>' +
      '</div>' +
      '<div class="fr-sum" id="' + p + '-sum"></div>' +
      '<div class="fr-inputs">' +
        '<div><label class="fm-label">Waiver (Rs.)</label><input class="fm-input" inputmode="numeric" id="' + p + '-waiver" placeholder="0" oninput="frInput(\'' + sid + '\',\'' + type + '\',\'waiver\',this.value)"><div id="' + p + '-wmonth" class="fr-sub"></div></div>' +
        '<div><label class="fm-label">Late Fee (Rs.)</label><input class="fm-input" inputmode="numeric" id="' + p + '-late" placeholder="0" oninput="frInput(\'' + sid + '\',\'' + type + '\',\'late\',this.value)"><div id="' + p + '-latemode" class="fr-sub"></div></div>' +
        '<div><label class="fm-label">Amount Receiving (Rs.)</label><input class="fm-input fr-amt" inputmode="numeric" id="' + p + '-amt" oninput="frInput(\'' + sid + '\',\'' + type + '\',\'amount\',this.value)"></div>' +
      '</div>' +
      '<div id="' + p + '-preview"></div>' +
      '<div class="fr-foot">' +
        '<input class="fm-input" id="' + p + '-remark" maxlength="300" placeholder="Remark (optional)..." oninput="frInput(\'' + sid + '\',\'' + type + '\',\'remark\',this.value)">' +
        '<label class="fr-online"><input type="checkbox" id="' + p + '-online" onchange="frInput(\'' + sid + '\',\'' + type + '\',\'online\',this.checked)"> Mark as Online (Desk)</label>' +
        '<button class="btn-primary fr-pay" id="' + p + '-btn" onclick="frPay(\'' + sid + '\',\'' + type + '\')">Pay Now</button>' +
      '</div>' +
    '</div>';

    html += '<div class="fr-hist-title">Monthly Fee Schedule</div><div class="fr-hist" id="' + p + '-hist">' + historyHtml(stu, type) + '</div>';
    return html + '</div>';
  }

  function historyHtml(stu, type) {
    var led = ledgerOf(stu, type);
    var rows = led.months.filter(function (m) { return m.status !== 'none'; });
    if (!rows.length) return '<div class="fr-empty">Nothing yet.</div>';
    return rows.map(function (m) {
      var chip = m.status === 'paid' ? '<span class="fr-chip fr-c-paid">Paid</span>'
        : m.status === 'partial' ? '<span class="fr-chip fr-c-part">Partly paid</span>'
        : m.category === 'upcoming' ? '<span class="fr-chip fr-c-up">Upcoming</span>'
        : '<span class="fr-chip fr-c-due">Unpaid</span>';
      var heads = (m.heads || []).map(function (h) { return esc(h.name); }).join(', ');
      var parts = ['Fee ' + rs(m.charge)];
      if (m.lateFee) parts.push('+ Late fee ' + rs(m.lateFee));
      if (m.waiver) parts.push('&minus; Waiver ' + rs(m.waiver));
      if (m.paid) parts.push('Paid ' + rs(m.paid));
      var rc = (m.receipts || []).map(function (r) {
        return '<span class="fr-rc"><a href="javascript:void(0)" onclick="frPrintReceipt(\'' + r.receiptId + '\')" title="Reprint">&#128424; ' + esc(r.receiptNo) + '</a>' +
          '<span class="fr-rc-amt">' + rs(r.paid) + '</span>' +
          '<a href="javascript:void(0)" class="fr-rc-x" title="Cancel this receipt" onclick="frCancelReceipt(\'' + r.receiptId + '\',\'' + esc(r.receiptNo) + '\')">&#10005;</a></span>';
      }).join('');
      return '<div class="fr-hrow fr-s-' + m.status + '">' +
        '<div class="fr-hmon"><b>' + esc(monthLabel(m)) + '</b>' + (m.frozen ? ' <span title="Amount locked by an issued receipt">&#128274;</span>' : '') + '<div class="fr-muted">' + heads + '</div></div>' +
        '<div class="fr-hamt">' + parts.join(' &middot; ') + '</div>' +
        '<div class="fr-hbal">' + (m.balance > 0 ? '<span class="fr-red">Due ' + rs(m.balance) + '</span>' : '<span class="fr-green">&#10003;</span>') + '</div>' +
        '<div class="fr-hchip">' + chip + '</div>' +
        (rc ? '<div class="fr-hrc">' + rc + '</div>' : '') +
      '</div>';
    }).join('');
  }

  /* ═══════════════════ checkout rendering (dynamic parts) ═══════════════════ */

  var TAG = { previous: '<span class="fr-tag fr-t-old">overdue</span>', current: '<span class="fr-tag fr-t-cur">this month</span>', upcoming: '<span class="fr-tag fr-t-up">upcoming</span>' };

  /** One month to tick (not taken by any receipt yet). */
  function monthRow(sid, type, m, S, c) {
    var line = c.lines.find(function (l) { return l.monthIndex === m.monthIndex; });
    var advLine = c.advanceLines.find(function (l) { return l.monthIndex === m.monthIndex; });
    var ticked = !!S.sel[m.monthIndex];
    var sub = [];
    if (m.advancePaid > 0) sub.push('<span class="fr-gets">' + rs(m.advancePaid) + ' already paid in advance (in the Previous Due)</span>');
    if (line && line.lateFee) sub.push('<span class="fr-late">+ late fee ' + rs(line.lateFee) + '</span>');
    if (line && line.waiver) sub.push('<span class="fr-waive">&minus; waiver ' + rs(line.waiver) + '</span>');
    if (line && line.paid < line.dueNow) sub.push('<span class="fr-gets">receives ' + rs(line.paid) + ', ' + rs(line.balanceAfter) + ' goes to the next Previous Due</span>');
    if (advLine) sub.push('<span class="fr-gets">gets ' + rs(advLine.paid) + ' as advance</span>');
    var custom = '';
    if (S.lateMode === 'custom' && ticked && m.category !== 'upcoming' && c.eligibleLate.length > 1) {
      custom = '<input class="fr-lc" inputmode="numeric" placeholder="late Rs." value="' + esc(S.lateCustom[m.monthIndex] || '') + '" onclick="event.stopPropagation()" oninput="frLateCustom(\'' + sid + '\',\'' + type + '\',' + m.monthIndex + ',this.value)">';
    }
    return '<div class="fr-row' + (ticked ? ' on' : '') + (advLine ? ' auto' : '') + '">' +
      '<label><input type="checkbox" ' + (ticked ? 'checked' : '') +
      ' onchange="frTick(\'' + sid + '\',\'' + type + '\',' + m.monthIndex + ',this.checked)">' +
      '<span class="fr-mn">' + esc(monthLabel(m)) + ' ' + (TAG[m.category] || '') + '</span></label>' +
      custom +
      '<span class="fr-amtcell">' + rs(m.fullDue) + '</span>' +
      (sub.length ? '<div class="fr-rsub">' + sub.join(' &middot; ') + '</div>' : '') +
    '</div>';
  }

  /** One month of the Previous Due (already on a receipt, still unpaid). */
  function carriedRow(sid, type, m, S, c) {
    var line = c.lines.find(function (l) { return l.monthIndex === m.monthIndex; });
    var sub = ['left on an earlier receipt'];
    if (line && line.lateFee) sub.push('<span class="fr-late">+ late fee ' + rs(line.lateFee) + '</span>');
    if (line && line.waiver) sub.push('<span class="fr-waive">&minus; waiver ' + rs(line.waiver) + '</span>');
    if (line && line.paid < line.dueNow) sub.push('<span class="fr-gets">receives ' + rs(line.paid) + '</span>');
    var custom = '';
    if (S.lateMode === 'custom' && m.category !== 'upcoming' && c.eligibleLate.length > 1) {
      custom = '<input class="fr-lc" inputmode="numeric" placeholder="late Rs." value="' + esc(S.lateCustom[m.monthIndex] || '') + '" oninput="frLateCustom(\'' + sid + '\',\'' + type + '\',' + m.monthIndex + ',this.value)">';
    }
    return '<div class="fr-row on">' +
      '<span class="fr-mn">' + esc(monthLabel(m)) + '</span>' + custom +
      '<span class="fr-amtcell">' + rs(m.balance) + '</span>' +
      '<div class="fr-rsub">' + sub.join(' &middot; ') + '</div>' +
    '</div>';
  }

  function refreshPanel(sid, type) {
    var stu = stuById(sid);
    if (!stu) return;
    var led = ledgerOf(stu, type);
    var p = 'fr-' + type + '-' + sid;
    if (!led || !document.getElementById(p)) return;
    var S = st(sid, type);
    var c = compute(stu, type);
    var T = c.totals;

    // Previous Due box: what earlier receipts left (always included), advance shown as minus
    var credit = c.open.filter(function (m) { return m.advancePaid > 0; });
    var prevHtml = c.carried.map(function (m) { return carriedRow(sid, type, m, S, c); }).join('') +
      credit.map(function (m) {
        return '<div class="fr-row"><span class="fr-mn">Advance paid earlier</span><span class="fr-amtcell fr-green">&minus; ' + rs(m.advancePaid) + '</span>' +
          '<div class="fr-rsub">kept for ' + esc(monthLabel(m)) + ' &mdash; used when ' + esc(m.monthName) + ' is ticked</div></div>';
      }).join('');
    document.getElementById(p + '-prev').innerHTML = prevHtml || '<div class="fr-none">Nothing left from earlier receipts &#10003;</div>';
    var shown = T.shownPreviousDue;
    var prevTotal = document.getElementById(p + '-prevtotal');
    prevTotal.textContent = shown < 0 ? '\u2212 ' + rs(-shown) : rs(shown);
    prevTotal.parentNode.parentNode.classList.toggle('fr-clear', shown <= 0);   // green box when nothing is owed

    // Months box: months nobody has taken yet, in order
    document.getElementById(p + '-mon').innerHTML = c.open.length
      ? c.open.map(function (m) { return monthRow(sid, type, m, S, c); }).join('')
      : '<div class="fr-none fr-green">All months of this session are taken &#10003;</div>';
    document.getElementById(p + '-montotal').textContent = T.monthsDue ? rs(T.monthsDue) : '';

    // Summary bar  Previous Due + Months = Total Dues; − waiver + late fee = To Be Paid
    var neg = function (v) { return v < 0 ? '&minus; ' + rs(-v) : rs(v); };
    document.getElementById(p + '-sum').innerHTML =
      '<div><span>Previous Due</span><b>' + neg(T.shownPreviousDue) + '</b></div>' +
      '<div><span>Months</span><b>' + rs(T.monthsDue) + '</b></div>' +
      '<div><span>Total Dues</span><b>' + neg(c.lines.length ? T.totalDues : T.shownPreviousDue) + '</b></div>' +
      '<div><span>Waiver</span><b>&minus; ' + rs(T.waiver) + '</b></div>' +
      '<div><span>Late Fee</span><b>+ ' + rs(T.lateFee) + '</b></div>' +
      '<div class="fr-tbp"><span>To Be Paid</span><b>' + rs(T.toBePaid) + '</b></div>';

    // waiver month picker (+ the other months a big waiver also covers)
    var wEl = document.getElementById(p + '-wmonth');
    var alsoOn = c.lines.filter(function (l) { return l.waiver > 0 && l.monthIndex !== c.waiverMonth; })
      .sort(function (a, b) { return b.m.order - a.m.order; }).map(function (l) { return l.m.monthName; });
    var also = alsoOn.length ? ' <span class="fr-muted">and ' + esc(alsoOn.join(', ')) + '</span>' : '';
    if (S.waiver > 0 && c.lines.length > 1) {
      wEl.innerHTML = 'Waiver on <select onchange="frWaiverMonth(\'' + sid + '\',\'' + type + '\',this.value)">' +
        c.lines.map(function (l) { return '<option value="' + l.monthIndex + '"' + (l.monthIndex === c.waiverMonth ? ' selected' : '') + '>' + esc(l.m.monthName) + (l.kind === 'carried' ? ' (previous due)' : '') + '</option>'; }).join('') +
        '</select>' + also;
    } else if (S.waiver > 0 && c.waiverMonth != null) {
      wEl.innerHTML = 'Waiver on ' + esc(MONTHS[c.waiverMonth]);
    } else wEl.innerHTML = '';

    // late fee options
    var lEl = document.getElementById(p + '-latemode');
    var elig = c.eligibleLate;
    if ((S.late > 0 || S.lateMode === 'custom') && elig.length > 1) {
      var names = elig.map(function (mi) { return SHORT_MONTHS[mi]; });
      var opt = function (val, label) {
        return '<label class="fr-radio"><input type="radio" name="' + p + '-lm" ' + (S.lateMode === val ? 'checked' : '') +
          ' onchange="frLateMode(\'' + sid + '\',\'' + type + '\',\'' + val + '\')"> ' + label + '</label>';
      };
      lEl.innerHTML =
        opt('each', 'Each due month (' + names.join(', ') + ') = ' + rs((S.late || 0) * elig.length)) +
        opt('once', 'Once, on ' + names[0] + ' = ' + rs(S.late || 0)) +
        opt('custom', 'Set per month');
    } else if (S.late > 0 && elig.length === 1) {
      lEl.innerHTML = 'Late fee on ' + esc(MONTHS[elig[0]]);
    } else if (S.late > 0 && !elig.length) {
      lEl.innerHTML = '<span class="fr-red">Upcoming months cannot have a late fee</span>';
    } else lEl.innerHTML = '';

    // amount field auto-fill: Previous Due + ticked months (until the clerk types an amount)
    var amtEl = document.getElementById(p + '-amt');
    if (!S.touched && document.activeElement !== amtEl) amtEl.value = T.toBePaid > 0 ? String(T.toBePaid) : '';

    // preview
    var pv = document.getElementById(p + '-preview');
    var btn = document.getElementById(p + '-btn');
    if (c.errors.length) {
      var onlyHint = !c.lines.length && c.errors.length === 1 && c.errors[0] === c.hint;
      pv.innerHTML = '<div class="fr-msg ' + (onlyHint ? 'fr-msg-part' : 'fr-msg-err') + '">' + (onlyHint ? '' : '&#9888; ') + c.errors.map(esc).join('<br>') + '</div>';
      btn.disabled = true;
      btn.textContent = 'Pay Now';
    } else {
      var msg;
      if (T.advance > 0) {
        msg = '<div class="fr-msg fr-msg-adv">&#10003; ' + rs(T.advance) + ' extra is kept as advance (for ' +
          c.advanceLines.map(function (l) { return l.m.monthName; }).join(', ') + ') &mdash; shows as &minus;' + rs(T.advance) + ' Previous Due next time</div>';
      } else if (T.balanceAfter > 0) {
        msg = '<div class="fr-msg fr-msg-part">&#9888; ' + rs(T.balanceAfter) + ' stays unpaid &mdash; it will show as Previous Due next time</div>';
      } else {
        msg = '<div class="fr-msg fr-msg-ok">&#10003; Exact &mdash; clears ' + (c.carried.length ? 'the Previous Due' + (c.lines.length > c.carried.length ? ' and ' : '') : '') +
          (c.lines.length > c.carried.length ? (c.lines.length - c.carried.length) + ' month' + (c.lines.length - c.carried.length > 1 ? 's' : '') : '') + '</div>';
      }
      pv.innerHTML = msg;
      btn.disabled = S.busy;
      btn.textContent = S.busy ? 'Saving...' : 'Pay ' + rs(T.paid);
    }
  }

  /* ═══════════════════════ checkout events ═══════════════════════ */

  // Months are paid in order: ticking a month ticks every earlier one; unticking it unticks every later one.
  window.frTick = function (sid, type, mi, on) {
    var S = st(sid, type);
    var open = openOf(ledgerOf(stuById(sid), type));
    var at = open.findIndex(function (m) { return m.monthIndex === mi; });
    if (at < 0) return;
    open.forEach(function (m, i) {
      if (on ? i <= at : i >= at) {
        if (on) S.sel[m.monthIndex] = true;
        else { delete S.sel[m.monthIndex]; delete S.lateCustom[m.monthIndex]; }
      }
    });
    S.touched = false;            // re-fill amount from the new selection
    refreshPanel(sid, type);
  };
  window.frInput = function (sid, type, field, val) {
    var S = st(sid, type);
    if (field === 'waiver') S.waiver = wholeRupees(val);
    else if (field === 'late') S.late = wholeRupees(val);
    else if (field === 'amount') { S.amountStr = val; S.touched = String(val).trim() !== ''; }
    else if (field === 'remark') { S.remark = val; return; }
    else if (field === 'online') { S.online = !!val; return; }
    if (field !== 'amount') S.touched = false;
    refreshPanel(sid, type);
  };
  window.frLateMode = function (sid, type, mode) { st(sid, type).lateMode = mode; st(sid, type).touched = false; refreshPanel(sid, type); };
  window.frLateCustom = function (sid, type, mi, val) {
    var S = st(sid, type);
    S.lateCustom[mi] = val;
    S.touched = false;
    // keep focus: only refresh totals/preview, not the rows the user is typing in
    var stu = stuById(sid), p = 'fr-' + type + '-' + sid;
    var focusId = document.activeElement;
    refreshPanel(sid, type);
    var inputs = document.querySelectorAll('#' + p + ' .fr-lc');
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].getAttribute('oninput').indexOf(',' + mi + ',') > -1) { inputs[i].focus(); var v = inputs[i].value; inputs[i].value = ''; inputs[i].value = v; }
    }
    void stu; void focusId;
  };
  window.frWaiverMonth = function (sid, type, mi) { st(sid, type).waiverMonth = Number(mi); st(sid, type).touched = false; refreshPanel(sid, type); };

  /* ═══════════════════════════ pay ═══════════════════════════ */

  window.frPay = function (sid, type) {
    var stu = stuById(sid);
    var S = st(sid, type);
    if (S.busy) return;
    var c = compute(stu, type);
    if (c.errors.length) { toast(c.errors[0], 'error'); return; }
    var session = currentSession || document.getElementById('st-session').value;
    var body = {
      studentId: sid, session: session, type: type,
      months: c.lines.filter(function (l) { return l.kind === 'selected'; }).map(function (l) { return l.monthIndex; }),
      amountReceived: c.totals.paid,
      lateFees: c.lateMap,
      waiver: c.waiverMonth != null && c.totals.waiver > 0 ? { monthIndex: c.waiverMonth, amount: c.totals.waiver } : null,
      mode: S.online ? 'manual_online' : 'cash',
      remark: (S.remark || '').trim() || null,
      requestId: S.requestId,
      expectedToBePaid: c.totals.toBePaid,
    };
    // open the print window now (inside the click) so pop-up blockers allow it
    var win = window.open('', '_blank', 'width=520,height=820');
    if (win) win.document.write('<div style="font-family:sans-serif;text-align:center;padding:40px;color:#666">Saving payment...</div>');
    S.busy = true;
    refreshPanel(sid, type);
    req('POST', API_FC + '/collect', body).then(function (res) {
      var receipt = res.data.receipt;
      toast(res.data.duplicate ? 'Already saved: ' + receipt.receiptNo : 'Saved ' + receipt.receiptNo + ' — ' + rs(receipt.totals.paid));
      renderReceipt(receipt, win);
      resetState(sid, type);
      return reloadStudent(sid);
    }).catch(function (e) {
      if (win) win.close();
      S.busy = false;
      if (['STALE', 'ALREADY_PAID', 'IN_PREVIOUS_DUE', 'NOT_IN_ORDER', 'ADVANCE_MONTH'].indexOf(e.code) > -1) {
        toast(e.message, 'error');
        resetState(sid, type);
        return reloadStudent(sid);
      }
      toast(e.message, 'error');
      refreshPanel(sid, type);
    });
  };

  function reloadStudent(sid) {
    var session = currentSession || document.getElementById('st-session').value;
    return req('GET', API_FC + '/student/' + sid + '?session=' + encodeURIComponent(session)).then(function (res) {
      var fresh = decorate(res.data);
      var i = FR.data.findIndex(function (s) { return s.studentId === sid; });
      if (i > -1) FR.data[i] = fresh; else FR.data.push(fresh);
      var fi = (window.filteredStatus || []).findIndex(function (s) { return s.studentId === sid; });
      if (fi > -1) window.filteredStatus[fi] = fresh;
      var sum = document.getElementById('srs-' + sid);
      if (sum) sum.innerHTML = rowSummaryHtml(fresh);
      var det = document.getElementById('sd-' + sid);
      if (det && FR.expanded === sid) {
        det.innerHTML = buildDetail(fresh);
        refreshPanel(sid, 'regular');
        refreshPanel(sid, 'transport');
      }
      window.feeStatusDirty = true;
    }).catch(function (e) { toast('Saved, but could not refresh: ' + e.message, 'error'); });
  }

  /* ═══════════════════════ receipts: print / cancel ═══════════════════════ */

  window.frPrintReceipt = function (id) {
    var win = window.open('', '_blank', 'width=520,height=820');
    if (!win) { toast('Please allow pop-ups to print', 'error'); return; }
    win.document.write('<div style="font-family:sans-serif;text-align:center;padding:40px;color:#666">Loading receipt...</div>');
    req('GET', API_FC + '/receipts/' + id).then(function (res) { renderReceipt(res.data, win); })
      .catch(function (e) { win.close(); toast(e.message, 'error'); });
  };

  function receiptHtml(r) {
    var s = r.snapshot || {};
    var T = r.totals || {};
    var isT = r.type === 'transport';
    // "Previous due" = money LEFT on a month that an earlier receipt already part-paid (CEO, Dec 19).
    // An old month nobody paid anything for is just that month - no "Previous due" tag.
    var isPrevDue = function (l) { return l.category !== 'upcoming' && (l.paidBefore || 0) > 0; };
    var tagOf2 = function (l) { return isPrevDue(l) ? 'Previous due' : l.category === 'current' ? 'This month' : l.category === 'upcoming' ? 'Advance' : ''; };
    var rows = (r.lines || []).map(function (l, i) {
      var heads = (l.heads || []).map(function (h) { return esc(h.name); }).join(', ');
      var notes = [];
      if (l.paidBefore || l.waivedBefore) notes.push('Fee ' + inr(l.charge) + (l.lateFeeBefore ? ' + late ' + inr(l.lateFeeBefore) : '') + (l.waivedBefore ? ' &minus; waived ' + inr(l.waivedBefore) : '') + ', earlier paid ' + inr(l.paidBefore));
      if (l.lateFee) notes.push('+ Late fee ' + inr(l.lateFee));
      if (l.waiver) notes.push('&minus; Waiver ' + inr(l.waiver));
      if (l.balanceAfter > 0) notes.push('<span style="color:#dc2626;font-weight:800">' + inr(l.balanceAfter) + ' still due</span>');
      return '<tr><td class="c-sn">' + (i + 1) + '</td><td><b>' + esc(l.monthName) + ' ' + (l.year || '') + '</b> <span class="cat">' + tagOf2(l) + '</span>' +
        (heads ? '<div class="sub">' + heads + '</div>' : '') + (notes.length ? '<div class="sub">' + notes.join(' &middot; ') + '</div>' : '') + '</td>' +
        '<td class="c-amt">' + inr(l.dueNow) + '</td><td class="c-amt">' + inr(l.paid) + '</td></tr>';
    }).join('');
    var tot = '';
    var prevDueAmt = (r.lines || []).filter(isPrevDue).reduce(function (s2, l) { return s2 + (l.dueNow || 0); }, 0);
    var monthsAmt = (T.totalDues || 0) - prevDueAmt - (T.upcoming || 0);
    if (prevDueAmt) tot += '<tr><td>Previous Due</td><td>' + inr(prevDueAmt) + '</td></tr>';
    if (monthsAmt) tot += '<tr><td>Months</td><td>' + inr(monthsAmt) + '</td></tr>';
    if (T.upcoming) tot += '<tr><td>Advance (upcoming)</td><td>' + inr(T.upcoming) + '</td></tr>';
    tot += '<tr><td>Total Dues</td><td>' + inr(T.totalDues) + '</td></tr>';
    if (T.waiver) tot += '<tr><td>Waiver</td><td>&minus; ' + inr(T.waiver) + '</td></tr>';
    if (T.lateFee) tot += '<tr><td>Late Fee</td><td>+ ' + inr(T.lateFee) + '</td></tr>';
    tot += '<tr class="g"><td>To Be Paid</td><td>' + inr(T.toBePaid) + '</td></tr>';
    tot += '<tr class="p"><td>Amount Paid</td><td>' + inr(T.paid) + '</td></tr>';
    if (T.balanceAfter > 0) tot += '<tr><td>Balance</td><td>' + inr(T.balanceAfter) + '</td></tr>';
    // No red or green bars: the big dues line below says what is still due (CEO)
    var imported = '';
    if (r.source === 'import') {
      var parts = (r.legacy && r.legacy.parts) || [];
      var byMonth = {};
      parts.forEach(function (pt) { if (pt.paid > 0) byMonth[pt.monthIndex] = (byMonth[pt.monthIndex] || 0) + pt.paid; });
      var saved = Object.keys(byMonth).map(function (mi) { return MONTHS[mi] + ' ' + inr(byMonth[mi]); }).join(', ');
      var lineMonths = (r.lines || []).filter(function (l) { return l.paid > 0; }).map(function (l) { return String(l.monthIndex); }).sort().join(',');
      var moved = Object.keys(byMonth).sort().join(',') !== lineMonths;
      var cut = r.legacy && r.legacy.waiverReduced > 0
        ? '<br>' + esc(r.legacy.decision || ('Waiver reduced by Rs.' + r.legacy.waiverReduced + ' as decided by the school')) : '';
      imported = '<div class="imp">Imported from the old system' + (parts.length && parts[0].originalDate ? ' &middot; original entry ' + esc(fmtDateTime(parts[0].originalDate)) : '') +
        (saved ? '<br>Old system saved it on: ' + esc(saved) + (moved ? ' &mdash; counted here oldest month first' : '') : '') + cut + '</div>';
    }
    // receipts counted again "oldest month first" (scripts/fixOldestFirst.js): same money, same receipt
    if (r.reflow && r.reflow.at && r.source !== 'import') {
      imported += '<div class="imp">Counted again oldest month first on ' + esc(fmtDateTime(r.reflow.at)) +
        ' &middot; same receipt, same amount; earlier dues are cleared first</div>';
    }
    var gw = r.gateway && r.gateway.easepayid
      ? '<div class="imp">Paid online in the parent app &middot; Easebuzz ID ' + esc(r.gateway.easepayid) + (r.gateway.txnid ? ' &middot; Order ' + esc(r.gateway.txnid) : '') +
        (r.gateway.convenienceFee ? '<br>Convenience fee ' + inr(r.gateway.convenienceFee) + ' paid with this payment (not part of the fee)' : '') + '</div>'
      : '';
    var duesLine = function (extra) {
      if (!r.account) return '';
      var A = r.account;
      var amt = A.dueTillNowAfter;
      // School fee + Transport = Total, so a parent never reads one fee's line as everything owed (CEO).
      // Receipts made before Dec 10, 2026 keep their single line.
      var both = A.otherType && A.otherDueTillNow != null;
      var school = both ? (isT ? A.otherDueTillNow : amt) : 0;
      var trn = both ? (isT ? amt : A.otherDueTillNow) : 0;
      var split = both ? '<div class="acct-split">School fee ' + inr(school) + ' + Transport ' + inr(trn) + ' = ' + inr(school + trn) + '</div>' : '';
      // dues of a finished session, paid later: say which session is left with what
      if (r.collectedInSession) {
        if (both) return '<div class="acct ' + (school + trn > 0 ? 'due' : 'clear') + '">Dues of session ' + esc(r.session) + ' left: <b>' + inr(school + trn) + '</b>' + split + '</div>' + (extra || '');
        return '<div class="acct ' + (amt > 0 ? 'due' : 'clear') + '">' + (isT ? 'Transport dues' : 'Dues') + ' of session ' + esc(r.session) + ' left: <b>' + inr(amt) + '</b></div>' + (extra || '');
      }
      var when = esc(istMonthYear(r.receivedAt));
      if (both) {
        return '<div class="acct ' + (school + trn > 0 ? 'due' : 'clear') + '">Total dues till ' + when + ': <b>' + inr(school + trn) + '</b>' + split + '</div>' + (extra || '');
      }
      return '<div class="acct ' + (amt > 0 ? 'due' : 'clear') + '">Total ' + (isT ? 'transport ' : '') + 'dues till ' + when + ': <b>' + inr(amt) + '</b></div>' + (extra || '');
    };
    var oldNote = r.collectedInSession
      ? '<div class="imp">Previous session dues of ' + esc(r.session) + ', paid in session ' + esc(r.collectedInSession) + '</div>'
      : '';
    var acct = duesLine();
    if (r.layout === 'carry') {
      // Desk receipt the "Previous Due" way: what earlier receipts left + the months taken now
      var signed = function (v) { return v < 0 ? '&minus; ' + inr(-v) : inr(v); };
      var C = r.carry || {};
      var lines = r.lines || [];
      var carriedLines = lines.filter(function (l) { return l.kind === 'carried'; });
      var tagOf = { previous: '', current: 'This month', upcoming: 'Upcoming' };   // no "Overdue" on a paid month the parent holds
      var mLabel = function (x) { return esc(x.monthName) + ' ' + (x.year || ''); };
      var prevParts = (C.items || []).map(function (it) { return mLabel(it) + ' ' + inr(it.amount); });
      var prevNotes = [];
      if (prevParts.length) prevNotes.push('balance of ' + prevParts.join(', '));
      (C.credits || []).forEach(function (it) { prevNotes.push('advance already paid for ' + mLabel(it) + ' &minus;' + inr(it.amount)); });
      carriedLines.forEach(function (l) {
        if (l.lateFee) prevNotes.push('+ late fee ' + inr(l.lateFee) + ' on ' + esc(l.monthName));
        if (l.waiver) prevNotes.push('&minus; waiver ' + inr(l.waiver) + ' on ' + esc(l.monthName));
      });
      var n = 0;
      rows = '';
      if (T.previousDue || prevNotes.length) {
        var prevDueNow = T.previousDue + carriedLines.reduce(function (s, l) { return s + l.lateFee - l.waiver; }, 0);
        rows += '<tr><td class="c-sn">' + (++n) + '</td><td><b>Previous Due</b>' + (prevNotes.length ? '<div class="sub">' + prevNotes.join(' &middot; ') + '</div>' : '') + '</td>' +
          '<td class="c-amt">' + signed(prevDueNow) + '</td><td class="c-amt">' + inr(carriedLines.reduce(function (s, l) { return s + l.paid; }, 0)) + '</td></tr>';
      }
      lines.filter(function (l) { return l.kind === 'selected'; }).forEach(function (l) {
        var heads = (l.heads || []).map(function (h) { return esc(h.name); }).join(', ');
        var notes = [];
        if (l.lateFee) notes.push('+ Late fee ' + inr(l.lateFee));
        if (l.waiver) notes.push('&minus; Waiver ' + inr(l.waiver));
        if (l.balanceAfter > 0) notes.push('<span style="color:#dc2626;font-weight:800">balance due ' + inr(l.balanceAfter) + '</span>');
        rows += '<tr><td class="c-sn">' + (++n) + '</td><td><b>' + esc(l.monthName) + ' ' + (l.year || '') + '</b> <span class="cat">' + (tagOf[l.category] || '') + '</span>' +
          (heads ? '<div class="sub">' + heads + '</div>' : '') + (notes.length ? '<div class="sub">' + notes.join(' &middot; ') + '</div>' : '') + '</td>' +
          '<td class="c-amt">' + inr((l.fullDue != null ? l.fullDue : l.dueNow) + l.lateFee - l.waiver) + '</td><td class="c-amt">' + inr(l.paid) + '</td></tr>';
      });
      lines.filter(function (l) { return l.kind === 'advance'; }).forEach(function (l) {
        rows += '<tr><td class="c-sn">' + (++n) + '</td><td><b>Advance</b> <span class="cat">for ' + esc(l.monthName) + ' ' + (l.year || '') + '</span></td>' +
          '<td class="c-amt">&ndash;</td><td class="c-amt">' + inr(l.paid) + '</td></tr>';
      });
      tot = '<tr><td>Previous Due</td><td>' + signed(T.previousDue) + '</td></tr>' +
        '<tr><td>Months</td><td>' + inr(T.monthsDue) + '</td></tr>' +
        '<tr><td>Total Dues</td><td>' + signed(T.totalDues) + '</td></tr>' +
        (T.waiver ? '<tr><td>Waiver</td><td>&minus; ' + inr(T.waiver) + '</td></tr>' : '') +
        (T.lateFee ? '<tr><td>Late Fee</td><td>+ ' + inr(T.lateFee) + '</td></tr>' : '') +
        '<tr class="g"><td>To Be Paid</td><td>' + inr(T.toBePaid) + '</td></tr>' +
        '<tr class="p"><td>Amount Paid</td><td>' + inr(T.paid) + '</td></tr>' +
        (T.balanceAfter < 0 ? '<tr><td>Advance</td><td>' + inr(-T.balanceAfter) + '</td></tr>' : '<tr><td>Balance</td><td>' + inr(T.balanceAfter) + '</td></tr>');
      // No red or green bars (the Advance rows above already name the months paid ahead)
      var notDue = r.account && r.account.notDueYetAfter > 0
        ? '<div class="acct-sub">' + inr(r.account.notDueYetAfter) + ' (' + esc((r.account.notDueYetMonths || []).join(', ') || 'upcoming months') + ') is due later</div>'
        : '';
      acct = duesLine(notDue);
    }
    var cancelled = r.status === 'cancelled'
      ? '<div class="cxl">CANCELLED</div><div class="cxl-note">Cancelled on ' + esc(fmtDateTime(r.cancelledAt)) + ' by ' + esc(r.cancelledBy ? r.cancelledBy.name : '') + ' &mdash; ' + esc(r.cancelReason || '') + '</div>'
      : '';
    var chip = function (k, v) { return v ? '<span class="pc"><i>' + k + '</i> ' + esc(v) + '</span>' : ''; };
    var css = '*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Segoe UI",Arial,sans-serif;background:#eef1f6;padding:10px;color:#1e293b}' +
      '.rcpt{max-width:420px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-top:3px solid #4f46e5;border-radius:8px;position:relative;overflow:hidden}' +
      '.head{display:flex;justify-content:space-between;gap:10px;padding:10px 14px 8px;border-bottom:1px solid #eef2f7}.sch{font-family:Georgia,serif;font-size:17px;font-weight:700;color:#0f172a}' +
      '.ss{font-size:9.5px;color:#64748b}.lbl{font-size:8.5px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#4f46e5;margin-top:3px}' +
      '.hr{text-align:right;font-size:9.5px;color:#64748b;line-height:1.5;white-space:nowrap}.hr b{color:#0f172a;font-size:10.5px}' +
      '.parts{padding:6px 14px;background:#f8fafc;border-bottom:1px solid #eef2f7;display:flex;flex-wrap:wrap;gap:2px 12px}.pc{font-size:10.5px;font-weight:700}.pc i{color:#94a3b8;font-style:normal;font-weight:600;font-size:9.5px}' +
      'table.fee{width:100%;border-collapse:collapse;margin-top:4px}table.fee th{text-align:left;font-size:8.5px;text-transform:uppercase;color:#94a3b8;padding:4px 6px;border-bottom:1.5px solid #0f172a}' +
      'table.fee td{padding:4px 6px;border-bottom:1px solid #f1f5f9;vertical-align:top;font-size:11.5px}.c-sn{width:18px;color:#cbd5e1}table.fee th.c-amt{text-align:right}.c-amt{text-align:right;white-space:nowrap;font-family:monospace;font-weight:800}' +
      '.cat{font-size:9px;color:#64748b;font-weight:600}.sub{font-size:9.5px;color:#64748b;margin-top:1px}' +
      'table.tot{margin:4px 14px 6px auto;width:62%;border-collapse:collapse}table.tot td{font-size:10.5px;padding:1px 6px;color:#64748b}table.tot td+td{text-align:right;font-family:monospace;font-weight:800;color:#1e293b}' +
      'table.tot tr.g td{border-top:1.5px solid #0f172a;color:#0f172a;font-weight:900;font-size:12px}table.tot tr.p td{color:#4f46e5;font-weight:900;font-size:12.5px}' +
      '.acct{margin:6px 14px 4px;padding:7px 10px;border:1.5px solid #cbd5e1;border-radius:7px;text-align:center;font-size:13px;font-weight:800;color:#0f172a}' +
      '.acct b{font-size:16px;font-family:monospace;margin-left:2px}.acct.due{border-color:#fca5a5;background:#fef2f2;color:#991b1b}.acct.clear{border-color:#a7f3d0;background:#ecfdf5;color:#065f46}' +
      '.acct-split{font-size:11.5px;font-weight:700;margin-top:3px;opacity:.9}' +
      '.acct-sub{text-align:center;font-size:9.5px;color:#64748b;margin:-1px 14px 5px}.words{padding:4px 14px;background:#f8fafc;border-top:1px solid #eef2f7;font-size:9.5px;color:#64748b}.words b{color:#0f172a}' +
      '.rm{padding:3px 14px;font-size:9.5px;color:#64748b}.foot{display:flex;justify-content:space-between;align-items:flex-end;padding:10px 14px}.rec{font-size:10px;font-weight:800;color:#059669}' +
      '.sig{text-align:center}.sl{width:110px;border-top:1px solid #cbd5e1;margin-bottom:3px}.sg{font-size:8.5px;color:#94a3b8;font-weight:700}' +
      '.btns{display:flex;justify-content:center;gap:8px;padding:0 14px 12px}.btns button{border-radius:7px;padding:7px 20px;font-size:12px;font-weight:800;cursor:pointer;border:none}.bp{background:#4f46e5;color:#fff}.bc{background:#f1f5f9;color:#475569}' +
      '.cxl{position:absolute;top:38%;left:-10%;width:120%;text-align:center;transform:rotate(-18deg);font-size:46px;font-weight:900;color:rgba(220,38,38,.18);letter-spacing:.1em;pointer-events:none}' +
      '.cxl-note{background:#fef2f2;color:#991b1b;font-size:10px;font-weight:700;padding:5px 14px;border-bottom:1px solid #fecaca}' +
      '.imp{margin:4px 14px;padding:5px 8px;border:1px dashed #a5b4fc;border-radius:6px;background:#eef2ff;color:#3730a3;font-size:9.5px;font-weight:700;line-height:1.5}' +
      '@media print{body{background:#fff;padding:0}.rcpt{border:none;max-width:100%}.btns{display:none}}';
    return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + esc(r.receiptNo) + '</title><style>' + css + '</style></head><body><div class="rcpt">' + cancelled +
      '<div class="head"><div><div class="sch">' + esc(s.institutionName || 'School') + '</div>' +
      (s.institutionAddress ? '<div class="ss">' + esc(s.institutionAddress) + '</div>' : '') +
      (s.institutionPhone ? '<div class="ss">Ph: ' + esc(s.institutionPhone) + '</div>' : '') +
      '<div class="lbl">' + (isT ? 'Transport Fee Receipt' : 'Fee Receipt') + '</div></div>' +
      '<div class="hr"><b>' + esc(r.receiptNo) + '</b><br>' + esc(fmtDateTime(r.receivedAt)) + '<br>Session ' + esc(r.session) + '</div></div>' +
      '<div class="parts">' + chip('Student', s.studentName) + chip('Class', s.className + (s.currentClassName ? ' (now ' + s.currentClassName + ')' : '')) + chip('Roll', s.rollNo) + chip('Adm', s.admissionNo) +
      chip('Father', s.fatherName) + chip('Route', s.routeName) + chip('Mode', modeLabel(r.mode)) + '</div>' +
      '<div style="padding:0 8px"><table class="fee"><thead><tr><th class="c-sn">#</th><th>Particulars</th><th class="c-amt">Due</th><th class="c-amt">Paid</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<table class="tot">' + tot + '</table>' + acct + oldNote +
      imported + gw +
      '<div class="words">In words: <b>' + esc(s.amountInWords || '') + ' Only</b></div>' +
      (r.remark ? '<div class="rm"><b>Remark:</b> ' + esc(r.remark) + '</div>' : '') +
      '<div class="foot"><div class="rec">&#10003; ' + (r.collectedBy && r.collectedBy.kind === 'parent' ? 'Paid online by parent' : 'Received by ' + esc(r.collectedBy ? r.collectedBy.name : '')) + '</div><div class="sig"><div class="sl"></div><div class="sg">Authorised Signatory</div></div></div>' +
      '<div class="btns"><button class="bp" onclick="window.print()">&#128424; Print</button><button class="bc" onclick="window.close()">Close</button></div>' +
      '</div></body></html>';
  }
  function renderReceipt(r, win) {
    var w = win || window.open('', '_blank', 'width=520,height=820');
    if (!w) { toast('Receipt saved (' + r.receiptNo + '). Allow pop-ups to print it.', 'info'); return; }
    w.document.open(); w.document.write(receiptHtml(r)); w.document.close();
  }
  FR._receiptHtml = receiptHtml;

  window.frCancelReceipt = function (id, no) {
    var overlay = document.createElement('div');
    overlay.className = 'fr-ovl';
    overlay.innerHTML = '<div class="fr-dlg"><div class="fr-dlg-t">Cancel receipt ' + esc(no) + '?</div>' +
      '<div class="fr-dlg-s">The receipt stays on record marked CANCELLED and its amount becomes due again. To correct a payment, cancel it and collect again.</div>' +
      '<label class="fm-label">Reason</label><input class="fm-input" id="fr-cx-reason" maxlength="300" placeholder="e.g. Wrong student / wrong amount">' +
      '<div class="fr-dlg-b"><button class="btn-secondary" id="fr-cx-no">Keep it</button><button class="btn-primary" style="background:#dc2626" id="fr-cx-yes">Cancel receipt</button></div></div>';
    document.body.appendChild(overlay);
    var inp = overlay.querySelector('#fr-cx-reason');
    setTimeout(function () { inp.focus(); }, 30);
    var close = function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.querySelector('#fr-cx-no').onclick = close;
    overlay.querySelector('#fr-cx-yes').onclick = function () {
      var reason = inp.value.trim();
      if (reason.length < 3) { toast('Please write a reason', 'error'); inp.focus(); return; }
      close();
      getDeleteProtectionCode().then(function (code) {
        return req('POST', API_FC + '/receipts/' + id + '/cancel', { reason: reason, deleteCode: code || undefined });
      }).then(function (res) {
        toast(res.message || 'Receipt cancelled');
        var sid = res.data && String(res.data.studentId);
        if (sid && stuById(sid)) { resetState(sid, res.data.type); return reloadStudent(sid); }
      }).catch(function (e) {
        if (e && e.message === 'Cancelled') return;
        if (e && (e.message === 'Incorrect code' || e.message === 'DELETE_CODE_REQUIRED')) window._deleteCodeCache = undefined, _deleteCodeCache = undefined;
        toast(e.message === 'DELETE_CODE_REQUIRED' ? 'The security code is needed' : e.message, 'error');
      });
    };
  };

  /* ═══════════════════════ Tab 5: collection report ═══════════════════════ */

  var RPT = { rows: [], cancelled: [], collectors: null };

  // Who received a receipt, as one key: 'admin', 'parent', 'system' or the staff member's id.
  function collectorKey(r) {
    var c = r.collectedBy || {};
    if (c.kind === 'staff') return c.staffId ? String(c.staffId) : 'staff:' + (c.name || '');
    return c.kind || 'admin';
  }
  function collectorLabel(r) {
    var c = r.collectedBy || {};
    if (c.kind === 'parent') return 'Parent (app)';
    return c.name || (c.kind === 'admin' ? 'Admin' : c.kind === 'system' ? 'System' : '');
  }
  // Everyone who can collect fees (Admin, staff with Fee Status or Collection Report access, parents),
  // plus anyone else found in the loaded receipts (for example a staff member who has since left).
  function fillCollectorFilter() {
    var sel = document.getElementById('rpt-recv-by');
    if (!sel) return;
    var cur = sel.value, seen = {}, opts = [];
    (RPT.collectors || []).forEach(function (c) { if (!seen[c.key]) { seen[c.key] = 1; opts.push({ key: c.key, name: c.name }); } });
    RPT.rows.forEach(function (r) {
      var k = collectorKey(r);
      if (!seen[k]) { seen[k] = 1; opts.push({ key: k, name: (r.collectedBy.kind === 'system' ? 'Imported / System' : collectorLabel(r)) + (r.collectedBy.kind === 'staff' ? ' (no longer collecting)' : '') }); }
    });
    sel.innerHTML = '<option value="">All</option>' + opts.map(function (o) {
      return '<option value="' + esc(o.key) + '"' + (o.key === cur ? ' selected' : '') + '>' + esc(o.name) + '</option>';
    }).join('');
    if (cur && !seen[cur]) sel.value = '';
  }
  function loadCollectors() {
    if (RPT.collectors) return Promise.resolve(RPT.collectors);
    return req('GET', API_FC + '/collectors').then(function (res) { RPT.collectors = res.data || []; return RPT.collectors; })
      .catch(function () { return []; });
  }

  window.loadCollectionReport = function () {
    var from = document.getElementById('rpt-from').value;
    var to = document.getElementById('rpt-to').value;
    if (!from || !to) { toast('Select From and To dates', 'error'); return; }
    if (from > to) { toast('"From" date is after "To" date', 'error'); return; }
    var q = '?from=' + from + '&to=' + to + '&includeCancelled=1' +
      '&mode=' + encodeURIComponent(document.getElementById('rpt-mode').value || 'all') +
      '&type=' + encodeURIComponent(document.getElementById('rpt-type').value || 'all') +
      (document.getElementById('rpt-class').value ? '&classId=' + encodeURIComponent(document.getElementById('rpt-class').value) : '');
    var btn = document.getElementById('rpt-get-btn');
    setLoading(btn, true);
    var mySeq = RPT.seq = (RPT.seq || 0) + 1;   // only the latest request may fill the report
    btn.disabled = false;                        // a new Get Report press replaces a load that is still running
    return Promise.all([req('GET', API_FC + '/receipts' + q), loadCollectors()]).then(function (out) {
      if (mySeq !== RPT.seq) return;
      var res = out[0];
      var all = res.data.receipts || [];
      RPT.rows = all.filter(function (r) { return r.status === 'active'; });
      RPT.cancelled = all.filter(function (r) { return r.status === 'cancelled'; });
      fillCollectorFilter();
      var totals = {}, labels = {};
      RPT.rows.forEach(function (r) { var k = collectorKey(r); totals[k] = (totals[k] || 0) + r.totals.paid; labels[k] = collectorLabel(r); });
      var strip = document.getElementById('rpt-recv-strip');
      var keys = Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; });
      strip.style.display = keys.length ? 'flex' : 'none';
      strip.innerHTML = keys.map(function (k) {
        var n = labels[k] || '';
        return '<span class="rpt-recv-chip"><span class="ra">' + esc(n.charAt(0).toUpperCase()) + '</span>' + esc(n) + ' <span class="amt">' + rs(totals[k]) + '</span></span>';
      }).join('');
      document.getElementById('rpt-results').style.display = 'block';
      var ip = document.getElementById('rpt-initial-prompt'); if (ip) ip.style.display = 'none';
      rptFilterRows();
    }).catch(function (e) { if (mySeq === RPT.seq) toast(e.message, 'error'); })
      .finally(function () { if (mySeq === RPT.seq) { setLoading(btn, false); btn.innerHTML = '&#128202; Get Report'; } });
  };

  function rptVisible() {
    var q = (document.getElementById('rpt-search').value || '').toLowerCase().trim();
    var by = document.getElementById('rpt-recv-by').value;
    return RPT.rows.filter(function (r) {
      if (by && collectorKey(r) !== by) return false;
      if (!q) return true;
      var s = r.snapshot || {};
      return [s.studentName, s.fatherName, s.rollNo, s.className, r.receiptNo, s.mobileNo].some(function (v) { return String(v || '').toLowerCase().indexOf(q) > -1; });
    });
  }
  function monthsText(r) { return (r.lines || []).map(function (l) { return SHORT_MONTHS[l.monthIndex] + (l.balanceAfter > 0 ? '*' : ''); }).join(', '); }

  window.rptFilterRows = function () {
    var vis = rptVisible();
    var reg = vis.filter(function (r) { return r.type === 'regular'; });
    var trn = vis.filter(function (r) { return r.type === 'transport'; });
    var sum = function (a) { return a.reduce(function (s, r) { return s + r.totals.paid; }, 0); };
    var cash = vis.filter(function (r) { return r.mode === 'cash'; });
    var onl = vis.filter(function (r) { return r.mode !== 'cash'; });
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set('kpi-total', rs(sum(vis))); set('kpi-total-sub', vis.length + ' receipts');
    set('kpi-cash', rs(sum(cash))); set('kpi-cash-sub', cash.length + ' receipts');
    set('kpi-online', rs(sum(onl))); set('kpi-online-sub', onl.length + ' receipts');
    set('kpi-regular', rs(sum(reg))); set('kpi-regular-sub', reg.length + ' receipts');
    set('kpi-transport', rs(sum(trn))); set('kpi-transport-sub', trn.length + ' receipts');
    var studs = {}; vis.forEach(function (r) { studs[r.studentId] = 1; });
    set('kpi-students', Object.keys(studs).length);
    set('kpi-bulk-sub', RPT.cancelled.length ? RPT.cancelled.length + ' cancelled (not counted)' : 'no cancelled receipts');
    set('rpt-visible-count', vis.length);
    set('rpt-visible-total', rs(sum(vis)));

    var head = '<tr><th class="c-n">#</th><th class="c-rc">Receipt</th><th class="c-st">Student</th><th class="c-cl">Class</th>' +
      '<th class="c-mo">Months</th><th class="c-am">Amount</th><th class="c-md">Mode &middot; By</th><th class="c-pr">&#128424;</th></tr>';
    var body = function (list) {
      return list.map(function (r, i) {
        var s = r.snapshot || {};
        var extra = [s.fatherName ? 'F: ' + esc(s.fatherName) : '', s.mobileNo ? esc(s.mobileNo) : ''].filter(Boolean).join(' &middot; ');
        return '<tr><td class="c-n" data-l="#">' + (i + 1) + '</td>' +
          '<td class="c-rc" data-l="Receipt"><div class="mono">' + esc(r.receiptNo) + '</div><div class="rpt-sub">' + esc(fmtDateTime(r.receivedAt)) + (r.source === 'import' ? ' &middot; imported' : '') + '</div></td>' +
          '<td class="c-st" data-l="Student"><div class="rpt-name">' + esc(s.studentName) + (s.rollNo ? ' <span class="rpt-sub" style="display:inline">Roll ' + esc(s.rollNo) + '</span>' : '') + '</div>' + (extra ? '<div class="rpt-sub">' + extra + '</div>' : '') + '</td>' +
          '<td class="c-cl" data-l="Class">' + esc(s.className) + '</td>' +
          '<td class="c-mo" data-l="Months">' + esc(monthsText(r)) + (r.type === 'transport' && s.routeName ? '<div class="rpt-sub">' + esc(s.routeName) + '</div>' : '') + (r.remark ? '<div class="rpt-sub">&#128221; ' + esc(r.remark) + '</div>' : '') + '</td>' +
          '<td class="c-am mono" data-l="Amount">' + rs(r.totals.paid) + (r.totals.waiver ? '<div class="rpt-sub">waiver ' + rs(r.totals.waiver) + '</div>' : '') + (r.totals.lateFee ? '<div class="rpt-sub">late fee ' + rs(r.totals.lateFee) + '</div>' : '') + '</td>' +
          '<td class="c-md" data-l="Mode &middot; By">' + modeLabel(r.mode) + '<div class="rpt-sub">' + esc(collectorLabel(r)) + '</div></td>' +
          '<td class="c-pr"><button class="btn-secondary" style="padding:3px 8px;font-size:11px" title="Print receipt" onclick="frPrintReceipt(\'' + r._id + '\')">&#128424;</button></td></tr>';
      }).join('');
    };
    var fill = function (secId, tblId, tbId, cntId, list) {
      var sec = document.getElementById(secId);
      if (!sec) return;
      sec.style.display = list.length ? 'block' : 'none';
      var th = document.querySelector('#' + tblId + ' thead');
      if (th) th.innerHTML = head;
      var tb = document.getElementById(tblId); if (tb) tb.classList.add('rpt-fit');
      document.getElementById(tbId).innerHTML = body(list);
      set(cntId, list.length);
    };
    fill('rpt-regular-section', 'rpt-reg-table', 'rpt-reg-tbody', 'rpt-reg-count', reg);
    fill('rpt-transport-section', 'rpt-trn-table', 'rpt-trn-tbody', 'rpt-trn-count', trn);
    var nd = document.getElementById('rpt-no-data');
    if (nd) nd.style.display = vis.length ? 'none' : 'block';

    // cancelled list (audit) below the tables
    var cx = document.getElementById('fr-rpt-cancelled');
    if (!cx) {
      cx = document.createElement('div');
      cx.id = 'fr-rpt-cancelled';
      var anchor = document.getElementById('rpt-transport-section');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(cx, anchor.nextSibling);
    }
    cx.innerHTML = RPT.cancelled.length
      ? '<div class="rpt-sec-head">&#10060; Cancelled receipts (not counted) <span class="rpt-sec-count">' + RPT.cancelled.length + '</span></div>' +
        '<div class="rpt-table-wrap"><table class="rpt-table"><thead><tr><th>Receipt No.</th><th>Date</th><th>Student</th><th style="text-align:right">Amount</th><th>Cancelled</th><th>Reason</th><th>&#128424;</th></tr></thead><tbody>' +
        RPT.cancelled.map(function (r) {
          return '<tr style="opacity:.75"><td class="mono"><s>' + esc(r.receiptNo) + '</s></td><td>' + esc(fmtDateTime(r.receivedAt)) + '</td><td>' + esc(r.snapshot.studentName) + '</td>' +
            '<td class="mono" style="text-align:right"><s>' + rs(r.totals.paid) + '</s></td><td>' + esc(fmtDateTime(r.cancelledAt)) + ' by ' + esc(r.cancelledBy ? r.cancelledBy.name : '') + '</td>' +
            '<td>' + esc(r.cancelReason || '') + '</td><td><button class="btn-secondary" style="padding:3px 8px;font-size:11px" onclick="frPrintReceipt(\'' + r._id + '\')">&#128424;</button></td></tr>';
        }).join('') + '</tbody></table></div>'
      : '';
  };

  window.exportCollectionExcel = function () {
    var vis = rptVisible();
    if (!vis.length) { toast('No data to export', 'error'); return; }
    if (typeof ExcelJS === 'undefined') { toast('Excel library not loaded', 'error'); return; }
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('Collections');
    ws.columns = [
      { header: '#', key: 'n', width: 5 }, { header: 'Receipt No', key: 'no', width: 22 }, { header: 'Date & Time', key: 'dt', width: 22 },
      { header: 'Type', key: 'type', width: 10 }, { header: 'Student', key: 'stu', width: 24 }, { header: 'Class', key: 'cls', width: 10 },
      { header: 'Roll', key: 'roll', width: 7 }, { header: "Father's Name", key: 'fa', width: 22 }, { header: 'Contact', key: 'ph', width: 13 },
      { header: 'Months', key: 'mo', width: 22 }, { header: 'Waiver', key: 'wv', width: 9 }, { header: 'Late Fee', key: 'lf', width: 9 },
      { header: 'Amount', key: 'amt', width: 11 }, { header: 'Mode', key: 'mode', width: 14 }, { header: 'Received By', key: 'by', width: 18 }, { header: 'Remark', key: 'rm', width: 24 },
    ];
    vis.forEach(function (r, i) {
      var s = r.snapshot || {};
      ws.addRow({ n: i + 1, no: r.receiptNo, dt: fmtDateTime(r.receivedAt), type: r.type === 'transport' ? 'Transport' : 'Regular', stu: s.studentName, cls: s.className,
        roll: s.rollNo, fa: s.fatherName, ph: s.mobileNo, mo: monthsText(r), wv: r.totals.waiver || 0, lf: r.totals.lateFee || 0, amt: r.totals.paid,
        mode: modeLabel(r.mode), by: collectorLabel(r), rm: r.remark || '' });
    });
    var total = vis.reduce(function (s, r) { return s + r.totals.paid; }, 0);
    var tr = ws.addRow({ mo: 'TOTAL', amt: total });
    tr.font = { bold: true };
    ws.getRow(1).font = { bold: true };
    if (RPT.cancelled.length) {
      var wc = wb.addWorksheet('Cancelled');
      wc.columns = [
        { header: '#', key: 'n', width: 5 }, { header: 'Receipt No', key: 'no', width: 22 }, { header: 'Made On', key: 'dt', width: 22 },
        { header: 'Type', key: 'type', width: 10 }, { header: 'Student', key: 'stu', width: 24 }, { header: 'Class', key: 'cls', width: 10 },
        { header: 'Months', key: 'mo', width: 22 }, { header: 'Amount (not counted)', key: 'amt', width: 14 },
        { header: 'Cancelled On', key: 'cdt', width: 22 }, { header: 'Cancelled By', key: 'cby', width: 18 }, { header: 'Reason', key: 'why', width: 36 },
      ];
      RPT.cancelled.forEach(function (r, i) {
        var s = r.snapshot || {};
        wc.addRow({ n: i + 1, no: r.receiptNo, dt: fmtDateTime(r.receivedAt), type: r.type === 'transport' ? 'Transport' : 'Regular', stu: s.studentName, cls: s.className,
          mo: monthsText(r), amt: r.totals.paid, cdt: fmtDateTime(r.cancelledAt), cby: r.cancelledBy ? r.cancelledBy.name : '', why: r.cancelReason || '' });
      });
      wc.getRow(1).font = { bold: true };
    }
    wb.xlsx.writeBuffer().then(function (buf) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = 'Collection_' + document.getElementById('rpt-from').value + '_to_' + document.getElementById('rpt-to').value + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
    });
  };

  window.printCollectionReport = function () {
    var vis = rptVisible();
    if (!vis.length) { toast('No data to print', 'error'); return; }
    var w = window.open('', '_blank');
    if (!w) { toast('Please allow pop-ups to print', 'error'); return; }
    var total = vis.reduce(function (s, r) { return s + r.totals.paid; }, 0);
    var rows = vis.map(function (r, i) {
      var s = r.snapshot || {};
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(r.receiptNo) + '</td><td>' + esc(fmtDateTime(r.receivedAt)) + '</td><td>' + (r.type === 'transport' ? 'Transport' : 'Regular') + '</td>' +
        '<td>' + esc(s.studentName) + '</td><td>' + esc(s.className) + '</td><td>' + esc(monthsText(r)) + '</td><td style="text-align:right">' + rs(r.totals.paid) + '</td>' +
        '<td>' + modeLabel(r.mode) + '</td><td>' + esc(collectorLabel(r)) + '</td></tr>';
    }).join('');
    w.document.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Collection Report</title><style>body{font-family:Arial,sans-serif;font-size:11px;padding:16px}' +
      'table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#eef2ff}h2{margin:0 0 4px}.t{font-weight:900}</style></head><body>' +
      '<h2>' + (window.SCHOOL_NAME ? esc(window.SCHOOL_NAME) + ' &mdash; ' : '') + 'Collection Report</h2><div>' + esc(document.getElementById('rpt-from').value) + ' to ' + esc(document.getElementById('rpt-to').value) + ' &middot; ' + vis.length + ' receipts &middot; Total <b>' + rs(total) + '</b>' +
      (RPT.cancelled.length ? ' &middot; ' + RPT.cancelled.length + ' cancelled receipts not counted' : '') + '</div><br>' +
      '<table><thead><tr><th>#</th><th>Receipt No</th><th>Date</th><th>Type</th><th>Student</th><th>Class</th><th>Months</th><th>Amount</th><th>Mode</th><th>By</th></tr></thead><tbody>' + rows +
      '<tr class="t"><td colspan="7">TOTAL</td><td style="text-align:right">' + rs(total) + '</td><td colspan="2"></td></tr></tbody></table>' +
      '<script>window.onload=function(){window.print()}<\/script></body></html>');
    w.document.close();
  };

  /* ═══════════════════════ Tab 6: dues report ═══════════════════════ */

  window.loadDuesReport = function () {
    var session = document.getElementById('dues-session').value;
    var classId = document.getElementById('dues-class').value;
    if (!session) return;
    var fromVal = document.getElementById('dues-from').value;
    var toVal = document.getElementById('dues-to').value;
    var q = '?session=' + encodeURIComponent(session) + (classId ? '&classId=' + encodeURIComponent(classId) : '');
    if (fromVal) q += '&fromMonth=' + (parseInt(fromVal.split('-')[1], 10) - 1);
    if (toVal) q += '&toMonth=' + (parseInt(toVal.split('-')[1], 10) - 1);
    var btn = document.getElementById('dues-get-btn');
    setLoading(btn, true);
    document.getElementById('dues-results').style.display = 'none';
    var chartBox = document.getElementById('fr-chart-results');
    if (chartBox) chartBox.style.display = 'none';
    return req('GET', API_FC + '/dues' + q).then(function (res) {
      // same shape the existing table / Excel / PDF / app-reminder code reads
      window.duesData = (res.data.rows || []).map(function (d) {
        return {
          studentId: d.studentId, name: d.name, rollNo: d.rollNo, fatherName: d.fatherName, phone: d.phone, whatsapp: d.whatsapp || '',
          class: { _id: d.classId, className: d.className },
          transport: d.routeName ? { routeName: d.routeName, from: d.routeFrom || '', to: d.routeTo || '' } : null,
          calculatedRegDue: d.regularDue, calculatedTrnDue: d.transportDue, calculatedTotalDue: d.totalDue,
          regularMonths: d.regularMonths, transportMonths: d.transportMonths,
        };
      });
      duesData = window.duesData;
      window.duesMeta = { session: res.data.session || session, startMonth: res.data.range ? res.data.range.startMonth : 3, schoolName: res.data.schoolName || '' };
      renderDuesTable();
      document.getElementById('dues-results').style.display = 'block';
    }).catch(function (e) { toast(e.message, 'error'); })
      .finally(function () { setLoading(btn, false); btn.innerHTML = '&#128202; Dues Report'; });
  };

  /* WhatsApp reminder text for one Dues Report row: names the due months, e.g.
     "Fee: Oct, Nov, Dec 2026: ₹4,500". Months of the next calendar year are written with that year. */
  function dueMonthsText(list, meta) {
    var y1 = parseInt(String(meta.session || '').slice(0, 4), 10) || new Date().getFullYear();
    var sm = Number.isInteger(meta.startMonth) ? meta.startMonth : 3;
    var groups = [];
    (list || []).forEach(function (m) {
      var y = m.monthIndex >= sm ? y1 : y1 + 1;
      var g = groups[groups.length - 1];
      if (!g || g.y !== y) groups.push(g = { y: y, names: [] });
      g.names.push(SHORT_MONTHS[m.monthIndex]);
    });
    return groups.map(function (g) { return g.names.join(', ') + ' ' + g.y; }).join(', ');
  }
  window.frDuesWhatsappText = function (s, clsName) {
    var meta = window.duesMeta || {};
    var amt = function (n) { return '\u20B9' + Number(n || 0).toLocaleString('en-IN'); };
    var lines = [];
    if (s.regularMonths && s.regularMonths.length) lines.push('Fee: ' + dueMonthsText(s.regularMonths, meta) + ': ' + amt(s.calculatedRegDue));
    if (s.transportMonths && s.transportMonths.length) lines.push('Transport: ' + dueMonthsText(s.transportMonths, meta) + ': ' + amt(s.calculatedTrnDue));
    if (!lines.length) return null;   // old system: no month details, the page uses its old text
    return 'Dear Parent (' + (s.fatherName || 'Guardian') + '),\n\n' +
      'Fee reminder' + (meta.schoolName ? ' from ' + meta.schoolName : '') + ' for *' + s.name + '* (Class ' + clsName + '):\n\n' +
      lines.join('\n') + (lines.length > 1 ? '\n*Total due: ' + amt(s.calculatedTotalDue) + '*' : '') +
      '\n\nPlease pay at the school office or in the Hello School app. Ignore this message if already paid.';
  };

  /* ═══════════════════════ Tab 6: class fee chart ═══════════════════════ */
  // One page per class: each student's Regular line (and Transport line if they have transport) across the
  // 12 months. ✓ = paid, "500 due" = part-paid (amount still due), "300 paid" = paid ahead for a coming month,
  // blank = not paid, — = no fee that month. Built by the server from the same ledgers as Fee Status.

  var CHART = { data: null };
  FR.chart = CHART;

  function num(n) { return Number(n || 0).toLocaleString('en-IN'); }

  function chartCell(c) {
    if (!c || c.status === 'none') return { cls: 'c-none', text: '—', title: 'No fee this month' };
    if (c.status === 'paid') return { cls: 'c-paid', text: '✓', title: 'Paid ' + num(c.paid) + (c.waiver ? ' + waiver ' + num(c.waiver) : '') };
    if (c.category === 'upcoming') {
      if (c.paid > 0) return { cls: 'c-adv', amt: num(c.paid), word: 'paid', title: 'Paid ahead ' + num(c.paid) + ' of ' + num(c.fee) };
      return { cls: 'c-up', text: '', title: 'Coming month: ' + num(c.fee) };
    }
    if (c.status === 'partial') {
      return { cls: 'c-part', amt: num(c.balance), word: 'due', title: 'Paid ' + num(c.paid) + (c.waiver ? ' + waiver ' + num(c.waiver) : '') + ', still due ' + num(c.balance) };
    }
    return { cls: 'c-due', text: '', title: 'Not paid: ' + num(c.balance) + ' due' };
  }
  function chartCellHtml(x) { return x.amt ? '<b>' + x.amt + '</b><i>' + x.word + '</i>' : esc(x.text); }
  function chartCellText(x) { return x.amt ? x.amt + ' ' + x.word : x.text; }

  var CHART_LEGEND = '✓ paid · "500 due" = part-paid, amount still due · "300 paid" = paid ahead for a coming month · ' +
    'blank = not paid · — = no fee that month · grey columns = coming months';

  function chartTable(d, cls, forPrint) {
    var months = d.months;
    var h = '<table class="fr-ch">';
    if (forPrint) {
      h += '<colgroup><col style="width:2.1%"><col style="width:2.6%"><col style="width:3.6%"><col style="width:8.6%"><col style="width:8%">' +
        '<col style="width:5.6%"><col style="width:5.1%">' + months.map(function () { return '<col style="width:3.65%">'; }).join('') +
        '<col style="width:4.4%"><col style="width:3.9%"><col style="width:3.4%"><col style="width:6.2%"><col style="width:3.5%"></colgroup>';
    }
    h += '<thead><tr><th>Sr</th><th>Roll</th><th>Adm. No.</th><th class="l">Name</th><th class="l">Father\'s Name</th><th>Mobile</th><th>Fee</th>' +
      months.map(function (m) { return '<th class="' + (m.category === 'current' ? 'cur' : m.category === 'upcoming' ? 'up' : '') + '">' + esc(m.label) + '</th>'; }).join('') +
      '<th>Due till today</th><th>Advance</th><th>Prev. year due</th><th class="l">Route</th><th>T. fee / month</th></tr></thead><tbody>';
    cls.students.forEach(function (st, i) {
      var lines = [{ label: 'Regular', line: st.regular, k: 'r' }];
      if (st.transport) lines.push({ label: 'Transport', line: st.transport, k: 't' });
      var span = lines.length;
      lines.forEach(function (ln, j) {
        h += '<tr class="' + (j === 0 ? 'first' : 'second') + '" data-sid="' + esc(st.studentId) + '" data-line="' + ln.k + '">';
        if (j === 0) {
          var rsp = span > 1 ? ' rowspan="' + span + '"' : '';
          h += '<td' + rsp + '>' + (i + 1) + '</td><td' + rsp + '>' + esc(st.rollNo) + '</td><td' + rsp + '>' + esc(st.admissionNo) + '</td>' +
            '<td' + rsp + ' class="l nm">' + esc(st.name) + '</td><td' + rsp + ' class="l">' + esc(st.fatherName) + '</td><td' + rsp + ' class="mono">' + esc(st.phone) + '</td>';
        }
        h += '<td class="ty ty-' + ln.k + '">' + ln.label + '</td>';
        ln.line.months.forEach(function (c) {
          var x = chartCell(c);
          h += '<td class="m ' + x.cls + '"' + (forPrint ? '' : ' title="' + esc(x.title) + '"') + '>' + chartCellHtml(x) + '</td>';
        });
        h += '<td class="n ' + (ln.line.dueTillNow > 0 ? 'neg' : 'zero') + '">' + num(ln.line.dueTillNow) + '</td>' +
          '<td class="n ' + (ln.line.advance > 0 ? 'pos' : 'zero') + '">' + num(ln.line.advance) + '</td>' +
          '<td class="n zero">' + num(ln.line.previousYearDue) + '</td>';
        if (ln.k === 't') h += '<td class="l">' + esc(ln.line.routeName) + '</td><td class="n">' + num(ln.line.monthlyFee) + '</td>';
        else if (span === 1) h += '<td class="l zero">No transport</td><td class="n zero">0</td>';
        else h += '<td></td><td></td>';
        h += '</tr>';
      });
    });
    var t = cls.totals;
    h += '</tbody><tfoot><tr class="tot-col"><td colspan="7" class="l">Collected for the month</td>' +
      t.months.map(function (m) { return '<td class="n">' + num(m.collected) + '</td>'; }).join('') + '<td colspan="5"></td></tr>' +
      '<tr class="tot-due"><td colspan="7" class="l">Still due</td>' +
      t.months.map(function (m, o) { return '<td class="n">' + (months[o].category === 'upcoming' ? '' : num(m.due)) + '</td>'; }).join('') +
      '<td class="n neg">' + num(t.dueTillNow) + '</td><td class="n pos">' + num(t.advance) + '</td><td class="n">' + num(t.previousYearDue) + '</td><td colspan="2"></td></tr>' +
      '</tfoot></table>';
    return h;
  }

  function chartClassLine(cls) {
    var t = cls.totals;
    return t.students + ' students · ' + t.clearTillNow + ' clear till today · due till today ' + rs(t.dueTillNow) + ' · advance ' + rs(t.advance);
  }

  function chartScreenHtml(d) {
    if (!d.structure) return '<div class="fm-card"><div class="fr-none">No fee structure for session ' + esc(d.session) + '.</div></div>';
    if (!d.classes.length) return '<div class="fm-card"><div class="fr-none">No students found.</div></div>';
    return '<div class="fr-ch-bar"><div class="fr-ch-asof">Fee chart &middot; Session ' + esc(d.session) + ' &middot; Position as on ' + esc(fmtDateTime(d.asOf)) + '</div>' +
      '<div style="display:flex;gap:10px"><button class="btn-secondary" id="fr-chart-xls" onclick="frChartExcel()">&#128196; Excel</button>' +
      '<button class="rpt-print-btn" id="fr-chart-print" onclick="frPrintChart()">&#128424; Print' + (d.classes.length > 1 ? ' all ' + d.classes.length + ' classes' : '') + '</button></div></div>' +
      '<div class="fr-ch-legend">' + esc(CHART_LEGEND) + '</div>' +
      d.classes.map(function (cls) {
        return '<div class="fr-ch-class" data-class="' + esc(cls.classId || '') + '"><div class="fr-ch-title">Class ' + esc(cls.className) +
          '<span>' + esc(chartClassLine(cls)) + '</span></div><div class="fr-ch-wrap">' + chartTable(d, cls, false) + '</div></div>';
      }).join('');
  }

  window.frLoadChart = function () {
    var session = document.getElementById('dues-session').value;
    var classId = document.getElementById('dues-class').value;
    if (!session) { toast('Choose a session first', 'error'); return; }
    var btn = document.getElementById('fr-chart-btn');
    var box = document.getElementById('fr-chart-results');
    setLoading(btn, true);
    document.getElementById('dues-results').style.display = 'none';
    box.style.display = 'none';
    return req('GET', API_FC + '/chart?session=' + encodeURIComponent(session) + (classId ? '&classId=' + encodeURIComponent(classId) : ''))
      .then(function (res) {
        CHART.data = res.data;
        box.innerHTML = chartScreenHtml(res.data);
        box.style.display = 'block';
      })
      .catch(function (e) { toast(e.message, 'error'); })
      .finally(function () { setLoading(btn, false); btn.innerHTML = '&#128203; Fee Chart'; });
  };

  function chartPrintDoc(d) {
    var css = '@page{size:A4 landscape;margin:7mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}' +
      'body{font-family:Arial,Helvetica,sans-serif;font-size:8.2px;color:#0f172a;margin:0}' +
      '.pg{page-break-after:always}.pg:last-child{page-break-after:auto}' +
      'h1{font-size:13px;margin:0}.sub{font-size:9.5px;margin:2px 0 3px;color:#1e293b}.leg{font-size:7.6px;color:#475569;margin-bottom:4px}' +
      'table{width:100%;border-collapse:collapse;table-layout:fixed}' +
      'th,td{border:1px solid #94a3b8;padding:1.5px 2px;text-align:center;overflow:hidden;word-wrap:break-word;line-height:1.15}' +
      'thead{display:table-header-group}tr{page-break-inside:avoid}th{background:#e0e7ff;font-size:7.6px}th.cur{background:#a5b4fc}th.up,td.c-up{background:#f1f5f9}' +
      'th.l,td.l{text-align:left}td.n{text-align:right}td.m b{display:block}td.m i{display:block;font-style:normal;font-size:6.6px}' +
      'td.c-paid{background:#dcfce7;font-weight:bold;font-size:10.5px;color:#15803d}td.c-part{background:#ffedd5}td.c-adv{background:#dbeafe}td.c-none{color:#94a3b8}' +
      'td.ty{font-size:6.8px;font-weight:bold;text-transform:uppercase;letter-spacing:0;white-space:nowrap}td.nm{font-weight:bold}td.zero{color:#64748b}td.neg{font-weight:bold}' +
      'tfoot td{font-weight:bold;background:#f1f5f9}';
    var school = esc(d.schoolName || 'School');
    var pages = d.classes.map(function (cls) {
      return '<div class="pg"><h1>' + school + ' — Fee Chart</h1>' +
        '<div class="sub">Class <b>' + esc(cls.className) + '</b> &middot; Session ' + esc(d.session) + ' &middot; Position as on <b>' + esc(fmtDateTime(d.asOf)) + '</b> &middot; ' +
        esc(chartClassLine(cls)) + '</div><div class="leg">' + esc(CHART_LEGEND) + '</div>' + chartTable(d, cls, true) + '</div>';
    }).join('');
    return '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Fee Chart ' + esc(d.session) + '</title><style>' + css + '</style></head><body>' + pages +
      '<script>window.onload=function(){window.print()}<\/script></body></html>';
  }
  FR._chartPrintDoc = chartPrintDoc;

  window.frPrintChart = function () {
    var d = CHART.data;
    if (!d || !d.classes || !d.classes.length) { toast('Load the chart first', 'error'); return; }
    var w = window.open('', '_blank', 'width=1200,height=800');
    if (!w) { toast('Allow pop-ups to print the chart', 'error'); return; }
    w.document.open(); w.document.write(chartPrintDoc(d)); w.document.close();
  };

  // one class block (title, legend, header, student lines, totals) starting at row r0; returns the next free row
  function xlsClassBlock(ws, d, cls, r0) {
    var NC = 24; // 7 info + 12 months + 5
    var fills = { 'c-paid': 'FFDCFCE7', 'c-part': 'FFFFEDD5', 'c-adv': 'FFDBEAFE', 'c-due': 'FFFEE2E2', 'c-up': 'FFF1F5F9' };
    var thin = { style: 'thin', color: { argb: 'FFCBD5E1' } };
    var border = { top: thin, left: thin, bottom: thin, right: thin };
    ws.mergeCells(r0, 1, r0, NC);
    ws.getCell(r0, 1).value = (d.schoolName || 'School') + ' \u2014 Fee Chart \u2014 Class ' + cls.className;
    ws.getCell(r0, 1).font = { bold: true, size: 13 };
    ws.mergeCells(r0 + 1, 1, r0 + 1, NC);
    ws.getCell(r0 + 1, 1).value = 'Session ' + d.session + ' \u00b7 Position as on ' + fmtDateTime(d.asOf) + ' \u00b7 ' + chartClassLine(cls);
    ws.getCell(r0 + 1, 1).font = { size: 10, color: { argb: 'FF334155' } };
    ws.mergeCells(r0 + 2, 1, r0 + 2, NC);
    ws.getCell(r0 + 2, 1).value = CHART_LEGEND;
    ws.getCell(r0 + 2, 1).font = { size: 9, italic: true, color: { argb: 'FF64748B' } };
    var head = ['Sr', 'Roll', 'Adm. No.', 'Name', "Father's Name", 'Mobile', 'Fee'].concat(d.months.map(function (m) { return m.label; }))
      .concat(['Due till today', 'Advance', 'Prev. year due', 'Route', 'T. fee / month']);
    var hr = ws.getRow(r0 + 3);
    hr.values = head;
    hr.height = 30;
    hr.eachCell(function (c, col) {
      var m = d.months[col - 8];
      c.font = { bold: true, size: 9, color: { argb: m && m.category === 'current' ? 'FFFFFFFF' : 'FF1E1B4B' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: m ? (m.category === 'current' ? 'FF4F46E5' : m.category === 'upcoming' ? 'FFF1F5F9' : 'FFE0E7FF') : 'FFE0E7FF' } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = border;
    });
    var r = r0 + 4;
    cls.students.forEach(function (st, i) {
      var lines = [{ label: 'Regular', line: st.regular, k: 'r' }];
      if (st.transport) lines.push({ label: 'Transport', line: st.transport, k: 't' });
      lines.forEach(function (ln, j) {
        var vals = j === 0 ? [i + 1, st.rollNo || '', st.admissionNo || '', st.name, st.fatherName || '', st.phone || ''] : ['', '', '', '', '', ''];
        vals.push(ln.label);
        var xs = ln.line.months.map(chartCell);
        vals = vals.concat(xs.map(chartCellText));
        vals.push(ln.line.dueTillNow, ln.line.advance, ln.line.previousYearDue);
        if (ln.k === 't') vals.push(ln.line.routeName || '', ln.line.monthlyFee);
        else vals.push(lines.length === 1 ? 'No transport' : '', lines.length === 1 ? 0 : '');
        var row = ws.getRow(r);
        row.values = vals;
        row.eachCell({ includeEmpty: true }, function (c, col) {
          if (col > NC) return;
          c.border = border;
          c.font = { size: 9, bold: col === 4 || col === 7 };
          c.alignment = { vertical: 'middle', horizontal: (col === 4 || col === 5 || col === 23) ? 'left' : 'center' };
          if (col >= 8 && col <= 19) {
            var x = xs[col - 8];
            if (fills[x.cls]) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fills[x.cls] } };
            if (x.cls === 'c-paid') c.font = { size: 10, bold: true, color: { argb: 'FF15803D' } };
            if (x.cls === 'c-part') c.font = { size: 9, bold: true, color: { argb: 'FFC2410C' } };
            if (x.cls === 'c-adv') c.font = { size: 9, bold: true, color: { argb: 'FF1D4ED8' } };
          }
          if ((col >= 20 && col <= 22) || col === 24) { c.numFmt = '#,##0'; c.alignment = { vertical: 'middle', horizontal: 'right' }; }
          if (col === 20 && ln.line.dueTillNow > 0) c.font = { size: 9, bold: true, color: { argb: 'FFB91C1C' } };
        });
        r++;
      });
      if (lines.length > 1) for (var col = 1; col <= 6; col++) ws.mergeCells(r - 2, col, r - 1, col);
    });
    var t = cls.totals;
    var c1 = ws.getRow(r);
    c1.values = ['Collected for the month', '', '', '', '', '', ''].concat(t.months.map(function (m) { return m.collected; }));
    ws.mergeCells(r, 1, r, 7);
    var c2 = ws.getRow(r + 1);
    c2.values = ['Still due', '', '', '', '', '', ''].concat(t.months.map(function (m, o) { return d.months[o].category === 'upcoming' ? '' : m.due; }))
      .concat([t.dueTillNow, t.advance, t.previousYearDue]);
    ws.mergeCells(r + 1, 1, r + 1, 7);
    [c1, c2].forEach(function (row) {
      row.eachCell({ includeEmpty: true }, function (c, col) {
        if (col > NC) return;
        c.font = { bold: true, size: 9 };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        c.border = border;
        if (col >= 8) { c.numFmt = '#,##0'; c.alignment = { horizontal: 'right' }; }
      });
    });
    return r + 2;
  }

  // Excel: with several classes, the first sheet "All classes" has every class one after another, each
  // starting on a new printed page (same as Print); each class also gets its own sheet after it.
  window.frChartExcel = function () {
    var d = CHART.data;
    if (!d || !d.classes || !d.classes.length) { toast('Load the chart first', 'error'); return; }
    if (typeof ExcelJS === 'undefined') { toast('Excel export is not available (library not loaded)', 'error'); return; }
    var wb = new ExcelJS.Workbook();
    wb.creator = 'Hello School';
    var widths = [5, 6, 9, 22, 20, 13, 10].concat(d.months.map(function () { return 8; })).concat([11, 9, 9, 16, 9]);
    var setup = function (titleRows) {
      var ps = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 } };
      if (titleRows) ps.printTitlesRow = titleRows;
      return ps;
    };
    var used = {};
    if (d.classes.length > 1) {
      var all = wb.addWorksheet('All classes', { pageSetup: setup(null), views: [{ state: 'frozen', xSplit: 7, ySplit: 0 }] });
      all.columns = widths.map(function (w) { return { width: w }; });
      var r = 1;
      d.classes.forEach(function (cls, i) {
        if (i > 0) all.getRow(r - 1).addPageBreak();   // each class starts on a new printed page
        r = xlsClassBlock(all, d, cls, r);
      });
      used['all classes'] = true;
    }
    d.classes.forEach(function (cls) {
      var name = String(cls.className || 'Class').replace(/[\[\]\*\?\/\\:]/g, ' ').trim().slice(0, 28) || 'Class';
      var base = name, n = 2;
      while (used[name.toLowerCase()]) name = base.slice(0, 25) + ' (' + (n++) + ')';
      used[name.toLowerCase()] = true;
      var ws = wb.addWorksheet(name, { pageSetup: setup('4:4'), views: [{ state: 'frozen', xSplit: 7, ySplit: 4 }] });
      ws.columns = widths.map(function (w) { return { width: w }; });
      xlsClassBlock(ws, d, cls, 1);
    });
    var label = d.classes.length === 1 ? String(d.classes[0].className) : 'All_Classes';
    return wb.xlsx.writeBuffer().then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'Fee_Chart_' + label.replace(/[^a-z0-9]+/gi, '_') + '_' + d.session + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }).catch(function (e) { toast('Excel export failed: ' + e.message, 'error'); });
  };

  function injectChartUi() {
    var getBtn = document.getElementById('dues-get-btn');
    if (getBtn && !document.getElementById('fr-chart-btn')) {
      var b = document.createElement('button');
      b.className = 'rpt-get-btn fr-chart-btn';
      b.id = 'fr-chart-btn';
      b.type = 'button';
      b.innerHTML = '&#128203; Fee Chart';
      b.setAttribute('onclick', 'frLoadChart()');
      getBtn.parentNode.insertBefore(b, getBtn.nextSibling);
    }
    var results = document.getElementById('dues-results');
    if (results && !document.getElementById('fr-chart-results')) {
      var box = document.createElement('div');
      box.id = 'fr-chart-results';
      box.style.display = 'none';
      results.parentNode.insertBefore(box, results.nextSibling);
    }
  }

  /* ═════════════════ Tab 6: Previous session dues · Concession report ═════════════════ */

  var ODUE = { rows: [], sessions: [], current: null, built: false };
  var CREP = { rows: [], summary: null, session: null, built: false };
  var CAT = { staff_ward: 'Staff ward', sibling: 'Sibling', merit: 'Merit', rte: 'RTE', financial: 'Financial help', other: 'Other' };

  function classOptions(first) {
    return '<option value="">' + first + '</option>' + (window.classes || []).map(function (c) {
      return '<option value="' + c._id + '">' + esc(c.className) + '</option>';
    }).join('');
  }
  function isAdminUser() { return (localStorage.getItem('userType') || '') === 'institution'; }
  function downloadXlsx(wb, name) {
    return wb.xlsx.writeBuffer().then(function (buf) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    });
  }

  window.frDuesMode = function (mode) {
    Array.prototype.forEach.call(document.querySelectorAll('#dues-modes button'), function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === mode); });
    document.getElementById('dues-main-view').style.display = mode === 'dues' ? '' : 'none';
    document.getElementById('old-dues-view').style.display = mode === 'old' ? '' : 'none';
    document.getElementById('concession-view').style.display = mode === 'concessions' ? '' : 'none';
    if (mode === 'old') { buildOldDuesView(); window.frOdLoad(); }
    if (mode === 'concessions') { buildConcessionView(); window.frCrLoad(); }
  };

  /* ── previous session dues ── */
  function buildOldDuesView() {
    var box = document.getElementById('old-dues-view');
    if (ODUE.built) { document.getElementById('od-class').innerHTML = classOptions('All classes'); return; }
    ODUE.built = true;
    box.innerHTML = '<div class="fm-card"><div class="fm-card-title">&#128197; Previous session dues</div>' +
      '<div class="fm-card-sub">Unpaid fees of sessions that are over &mdash; also of students who left or passed out, and of students who left during this session. ' +
      'Their dues stay here; when they come back (for example for a TC), make them active and collect. Receipts get the current session\'s numbers.</div>' +
      '<div class="rpt-filter-bar">' +
        '<div class="rpt-filter-group"><label>Session</label><select id="od-session" class="fm-select"><option value="">All</option></select></div>' +
        '<div class="rpt-filter-group"><label>Class (in that session)</label><select id="od-class" class="fm-select">' + classOptions('All classes') + '</select></div>' +
        '<div class="rpt-filter-group"><label>Students</label><select id="od-status" class="fm-select">' +
          '<option value="all">All</option><option value="studying">Studying now</option><option value="left">Left / passed out (inactive)</option></select></div>' +
        '<div class="search-wrap fm-form-group" style="flex:2;margin-bottom:0"><label class="fm-label">Search</label><span class="search-icon">&#128269;</span>' +
          '<input type="text" id="od-search" class="fm-input" placeholder="Student, father, phone..." oninput="frOdRender()"></div>' +
        '<button class="rpt-get-btn" id="od-get-btn" type="button" onclick="frOdLoad()">&#128202; Show</button>' +
      '</div></div><div id="od-results"></div>';
  }

  window.frOdLoad = function () {
    var q = [];
    var sv = document.getElementById('od-session').value, cv = document.getElementById('od-class').value, st = document.getElementById('od-status').value;
    if (sv) q.push('session=' + encodeURIComponent(sv));
    if (cv) q.push('classId=' + encodeURIComponent(cv));
    if (st && st !== 'all') q.push('status=' + st);
    var out = document.getElementById('od-results');
    out.innerHTML = '<div class="fm-card"><div class="fm-empty">&#8987; Loading...</div></div>';
    return req('GET', API_FC + '/old-dues' + (q.length ? '?' + q.join('&') : '')).then(function (res) {
      ODUE.rows = res.data.rows || [];
      ODUE.sessions = res.data.sessions || [];
      ODUE.current = res.data.current;
      ODUE.summary = res.data.summary;
      var sel = document.getElementById('od-session');
      var keep = sel.value;
      sel.innerHTML = '<option value="">All</option>' + ODUE.sessions.map(function (x) {
        return '<option value="' + esc(x) + '"' + (x === keep ? ' selected' : '') + '>' + esc(x) + ' (finished)</option>';
      }).join('') + (ODUE.current ? '<option value="' + esc(ODUE.current) + '"' + (ODUE.current === keep ? ' selected' : '') + '>' + esc(ODUE.current) + ' (students who left)</option>' : '');
      window.frOdRender();
    }).catch(function (e) { out.innerHTML = '<div class="fm-card"><div class="fm-empty">' + esc(e.message) + '</div></div>'; });
  };

  function odVisible() {
    var q = (document.getElementById('od-search').value || '').toLowerCase().trim();
    return ODUE.rows.filter(function (r) {
      return !q || [r.name, r.fatherName, r.phone, r.admissionNo, r.className, r.currentClassName].some(function (v) { return String(v || '').toLowerCase().indexOf(q) > -1; });
    });
  }
  function statusText(r) {
    if (r.isActive) return '<span class="od-tag on">Studying</span>';
    var why = r.outcome === 'passed_out' ? 'Passed out' : r.outcome === 'left' ? 'Left' : 'Inactive';
    return '<span class="od-tag off" title="' + esc(r.deactivatedBy || '') + '">' + why + '</span>';
  }

  window.frOdRender = function () {
    var out = document.getElementById('od-results');
    if (!ODUE.sessions.length && !ODUE.rows.length) {
      out.innerHTML = '<div class="fm-card"><div class="fm-empty"><div class="ei">&#128197;</div>No finished session yet, and no student who left owes fees. ' +
        'After you start a new session, last session\'s unpaid fees show here.</div></div>';
      return;
    }
    var vis = odVisible();
    var sum = function (f) { return vis.reduce(function (x, r) { return x + f(r); }, 0); };
    var admin = isAdminUser();
    out.innerHTML = '<div class="rpt-action-bar"><div class="rpt-total-strip">Students: <span style="color:var(--red)">' + vis.length + '</span>' +
      ' &nbsp;&middot;&nbsp; Total: <span style="color:var(--red)">' + rs(sum(function (r) { return r.total; })) + '</span>' +
      ' <span class="fr-muted">(fees ' + rs(sum(function (r) { return r.regular; })) + ' + transport ' + rs(sum(function (r) { return r.transport; })) + ')</span></div>' +
      '<div style="display:flex;gap:10px">' +
        (vis.some(function (r) { return r.isActive; }) ? '<button class="btn-secondary" type="button" id="od-remind-btn" onclick="frOdRemind()" title="A notification in the app to the parents of the students shown here who study now">&#128276; Remind parents</button>' : '') +
        '<button class="btn-secondary" type="button" onclick="frOdExcel()">&#128196; Export Excel</button></div></div>' +
      (vis.length ? '<div class="rpt-table-wrap"><table class="rpt-table"><thead><tr style="background:linear-gradient(135deg,#f59e0b,#d97706)">' +
        '<th>#</th><th>Student</th><th>Session</th><th>Class then &rarr; now</th><th>Status</th><th>Contact</th>' +
        '<th style="text-align:right">Fees</th><th style="text-align:right">Transport</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>' +
        vis.map(function (r, i) {
          var act = r.isActive
            ? '<button class="btn-primary" style="font-size:11px;padding:5px 12px" type="button" onclick="frCollectOld(\'' + r.studentId + '\',\'' + esc(r.session) + '\',\'' + esc(r.classId || '') + '\')">Collect</button>'
            : (admin ? '<button class="btn-secondary" style="font-size:11px;padding:5px 12px" type="button" onclick="frOdActivate(\'' + r.studentId + '\')">Make active</button>' : '');
          return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b><div class="fr-muted">S/O ' + esc(r.fatherName || '-') + (r.admissionNo ? ' &middot; Adm ' + esc(r.admissionNo) : '') + '</div></td>' +
            '<td>' + esc(r.session) + (r.isCurrentSession ? '<div class="fr-muted">this session</div>' : '') + '</td><td>' + esc(r.className || '-') + (r.currentClassName && r.currentClassName !== r.className ? ' &rarr; ' + esc(r.currentClassName) : '') + '</td>' +
            '<td>' + statusText(r) + '</td><td>' + esc(r.phone || '') + '</td>' +
            '<td style="text-align:right" title="' + esc((r.regularMonths || []).join(', ')) + '">' + rs(r.regular) + '</td>' +
            '<td style="text-align:right" title="' + esc((r.transportMonths || []).join(', ')) + '">' + rs(r.transport) + '</td>' +
            '<td style="text-align:right;font-weight:900;color:var(--red)">' + rs(r.total) + '</td><td>' + act + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="fm-card"><div class="fm-empty"><div class="ei">&#10003;</div>No previous session dues for this choice.</div></div>');
  };

  // a notification in the app to the parents of the students shown (who study now), about these dues
  window.frOdRemind = function () {
    var ids = [];
    odVisible().forEach(function (r) { if (r.isActive && ids.indexOf(r.studentId) < 0) ids.push(r.studentId); });
    if (!ids.length) { toast('No student shown here studies now', 'error'); return; }
    if (!confirm('Send a notification to the parents of ' + ids.length + ' student' + (ids.length === 1 ? '' : 's') + ' about their unpaid fees of earlier sessions?\n\n' +
      'Each parent sees the amount. Only parents who use the app get it, and a student is reminded at most once a day.')) return;
    var b = document.getElementById('od-remind-btn');
    if (b) { b.disabled = true; b.textContent = 'Sending...'; }
    req('POST', API_FC + '/old-dues/remind', { studentIds: ids })
      .then(function (res) { toast(res.message || 'Sent', res.data && !res.data.sent ? 'error' : null); })
      .catch(function (e) { toast(e.message, 'error'); })
      .then(function () { if (b) { b.disabled = false; b.innerHTML = '&#128276; Remind parents'; } });
  };

  window.frOdActivate = function (sid) {
    var r = ODUE.rows.find(function (x) { return x.studentId === sid; });
    if (!r) return;
    // making a student active again needs a reason (kept in the student's history) and the security code
    var overlay = document.createElement('div');
    overlay.className = 'fr-ovl';
    overlay.innerHTML = '<div class="fr-dlg"><div class="fr-dlg-t">Make ' + esc(r.name) + ' active again?</div>' +
      '<div class="fr-dlg-s">To collect the old dues. ' + esc(r.name) + ' will not be charged in ' + esc(ODUE.current || 'this session') + ' unless you add the student to it again (New Session page).</div>' +
      '<label class="fm-label">Reason</label><input class="fm-input" id="fr-act-reason" maxlength="300" placeholder="e.g. Parent came to pay the old dues">' +
      '<div class="fr-dlg-b"><button class="btn-secondary" id="fr-act-no">Cancel</button><button class="btn-primary" id="fr-act-yes">Make active</button></div></div>';
    document.body.appendChild(overlay);
    var inp = overlay.querySelector('#fr-act-reason');
    setTimeout(function () { inp.focus(); }, 30);
    var close = function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.querySelector('#fr-act-no').onclick = close;
    overlay.querySelector('#fr-act-yes').onclick = function () {
      var reason = inp.value.trim();
      if (reason.length < 3) { toast('Please write a reason', 'error'); inp.focus(); return; }
      close();
      withCode(function (code) { return apiPut(API_ENDPOINTS.STUDENTS + '/' + sid, withCodeBody({ isActive: true, reason: reason }, code), true); })
        .then(function () { toast(r.name + ' is active again. Tap Collect.'); return window.frOdLoad(); })
        .catch(function (e) { toast(e.message, 'error'); });
    };
  };

  window.frOdExcel = function () {
    var vis = odVisible();
    if (!vis.length) { toast('No data to export', 'error'); return; }
    if (typeof ExcelJS === 'undefined') { toast('Excel library not loaded', 'error'); return; }
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('Previous session dues');
    ws.columns = [
      { header: '#', key: 'n', width: 5 }, { header: 'Student', key: 'stu', width: 24 }, { header: "Father's Name", key: 'fa', width: 22 },
      { header: 'Adm No', key: 'adm', width: 10 }, { header: 'Session', key: 'ses', width: 10 }, { header: 'Class then', key: 'cls', width: 11 },
      { header: 'Class now', key: 'now', width: 11 }, { header: 'Status', key: 'st', width: 12 }, { header: 'Contact', key: 'ph', width: 13 },
      { header: 'Fees', key: 'reg', width: 11 }, { header: 'Fee months', key: 'rm', width: 26 }, { header: 'Transport', key: 'trn', width: 11 },
      { header: 'Transport months', key: 'tm', width: 26 }, { header: 'Total', key: 'tot', width: 12 },
    ];
    vis.forEach(function (r, i) {
      ws.addRow({ n: i + 1, stu: r.name, fa: r.fatherName, adm: r.admissionNo, ses: r.session, cls: r.className, now: r.isActive ? r.currentClassName : '',
        st: r.isActive ? 'Studying' : (r.outcome === 'passed_out' ? 'Passed out' : r.outcome === 'left' ? 'Left' : 'Inactive'), ph: r.phone,
        reg: r.regular, rm: (r.regularMonths || []).join(', '), trn: r.transport, tm: (r.transportMonths || []).join(', '), tot: r.total });
    });
    var tr = ws.addRow({ ph: 'TOTAL', reg: vis.reduce(function (x, r) { return x + r.regular; }, 0), trn: vis.reduce(function (x, r) { return x + r.transport; }, 0), tot: vis.reduce(function (x, r) { return x + r.total; }, 0) });
    tr.font = { bold: true };
    ws.getRow(1).font = { bold: true };
    downloadXlsx(wb, 'Previous_Session_Dues' + (document.getElementById('od-session').value ? '_' + document.getElementById('od-session').value : '') + '.xlsx')
      .catch(function (e) { toast('Excel export failed: ' + e.message, 'error'); });
  };

  /* ── concession report ── */
  function buildConcessionView() {
    var box = document.getElementById('concession-view');
    var sesOpts = (document.getElementById('fs-session') || {}).innerHTML || '';
    if (CREP.built) {
      document.getElementById('cr-class').innerHTML = classOptions('All classes');
      return;
    }
    CREP.built = true;
    box.innerHTML = '<div class="fm-card"><div class="fm-card-title">&#127942; Concession report</div>' +
      '<div class="fm-card-sub">Every concession of the session: who has it, what it is and what it takes off the session\'s fees. ' +
      'Edit or remove needs the security code. A change only touches months nobody has paid yet.</div>' +
      '<div class="rpt-filter-bar">' +
        '<div class="rpt-filter-group"><label>Session</label><select id="cr-session" class="fm-select">' + sesOpts + '</select></div>' +
        '<div class="rpt-filter-group"><label>Class</label><select id="cr-class" class="fm-select">' + classOptions('All classes') + '</select></div>' +
        '<div class="rpt-filter-group"><label>Category</label><select id="cr-cat" class="fm-select"><option value="all">All</option>' +
          Object.keys(CAT).map(function (k) { return '<option value="' + k + '">' + CAT[k] + '</option>'; }).join('') + '</select></div>' +
        '<div class="rpt-filter-group"><label>On</label><select id="cr-on" class="fm-select"><option value="all">Fees and transport</option>' +
          '<option value="regular">Fees only</option><option value="transport">Transport only</option><option value="both">Both</option></select></div>' +
        '<div class="search-wrap fm-form-group" style="flex:2;margin-bottom:0"><label class="fm-label">Search</label><span class="search-icon">&#128269;</span>' +
          '<input type="text" id="cr-search" class="fm-input" placeholder="Student, concession..." oninput="frCrRender()"></div>' +
        '<button class="rpt-get-btn" id="cr-get-btn" type="button" onclick="frCrLoad()">&#128202; Show</button>' +
      '</div></div><div id="cr-results"></div>';
    var cur = (document.getElementById('st-session') || {}).value;
    if (cur) document.getElementById('cr-session').value = cur;
  }

  window.frCrLoad = function () {
    var session = document.getElementById('cr-session').value;
    if (!session) return;
    var q = '?session=' + encodeURIComponent(session);
    var cv = document.getElementById('cr-class').value, cat = document.getElementById('cr-cat').value, on = document.getElementById('cr-on').value;
    if (cv) q += '&classId=' + encodeURIComponent(cv);
    if (cat && cat !== 'all') q += '&category=' + cat;
    if (on && on !== 'all') q += '&appliesTo=' + on;
    var out = document.getElementById('cr-results');
    out.innerHTML = '<div class="fm-card"><div class="fm-empty">&#8987; Loading...</div></div>';
    return req('GET', API_FC + '/concessions' + q).then(function (res) {
      CREP.rows = res.data.rows || [];
      CREP.summary = res.data.summary;
      CREP.session = session;
      window.frCrRender();
    }).catch(function (e) { out.innerHTML = '<div class="fm-card"><div class="fm-empty">' + esc(e.message) + '</div></div>'; });
  };

  function crVisible() {
    var q = (document.getElementById('cr-search').value || '').toLowerCase().trim();
    return CREP.rows.filter(function (r) {
      return !q || [r.name, r.fatherName, r.className, r.label, r.categoryName, r.remark].some(function (v) { return String(v || '').toLowerCase().indexOf(q) > -1; });
    });
  }
  function valueText(r) { return r.type === 'percent' ? r.value + '%' : rs(r.value) + ' a month'; }
  function onText(r) {
    var on = r.appliesTo === 'both' ? 'Fees + transport' : r.appliesTo === 'transport' ? 'Transport' : 'Fees';
    return on + (r.appliesTo !== 'transport' && r.feeHeads.length ? ' <span class="fr-muted">(' + esc(r.feeHeads.join(', ')) + ')</span>' : '');
  }

  window.frCrRender = function () {
    var out = document.getElementById('cr-results');
    var vis = crVisible();
    var canEdit = isAdminUser() && !(typeof window.sessionPosition === 'function' && window.sessionPosition(CREP.session) === 'past');
    var total = vis.reduce(function (x, r) { return x + r.off; }, 0);
    var students = {};
    vis.forEach(function (r) { students[r.studentId] = 1; });
    out.innerHTML = '<div class="rpt-action-bar"><div class="rpt-total-strip">Concessions: <span style="color:#b45309">' + vis.length + '</span>' +
      ' &nbsp;&middot;&nbsp; Students: <span style="color:#b45309">' + Object.keys(students).length + '</span>' +
      ' &nbsp;&middot;&nbsp; Off this session: <span style="color:#b45309">' + rs(total) + '</span></div>' +
      '<div style="display:flex;gap:10px"><button class="btn-secondary" type="button" onclick="frCrExcel()">&#128196; Export Excel</button></div></div>' +
      (vis.length ? '<div class="rpt-table-wrap"><table class="rpt-table"><thead><tr style="background:linear-gradient(135deg,#f59e0b,#b45309)">' +
        '<th>#</th><th>Student</th><th>Class</th><th>Concession</th><th>How much</th><th>On</th><th style="text-align:right">Off this session</th><th>Given</th><th></th></tr></thead><tbody>' +
        vis.map(function (r, i) {
          return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b>' + (r.isActive ? '' : ' <span class="od-tag off">Inactive</span>') +
            '<div class="fr-muted">S/O ' + esc(r.fatherName || '-') + '</div></td><td>' + esc(r.className || '-') + '</td>' +
            '<td><b>' + esc(r.label) + '</b><div class="fr-muted">' + esc(r.categoryName) + (r.remark ? ' &middot; ' + esc(r.remark) : '') + '</div></td>' +
            '<td>' + valueText(r) + '</td><td>' + onText(r) + '</td>' +
            '<td style="text-align:right;font-weight:900">' + rs(r.off) + '</td>' +
            '<td class="fr-muted">' + esc(r.grantedBy || '') + (r.createdAt ? '<br>' + esc(new Date(r.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })) : '') + '</td>' +
            '<td class="cr-actions">' + (canEdit ? '<button type="button" class="cr-edit" onclick="frCrEdit(\'' + r.concessionId + '\')">Edit</button>' +
              '<button type="button" class="cr-del" onclick="frCrRemove(\'' + r.concessionId + '\')">Remove</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="fm-card"><div class="fm-empty"><div class="ei">&#127942;</div>No concessions for this choice.</div></div>');
  };

  window.frCrRemove = function (cid) {
    if (typeof window.removeConcession === 'function') window.removeConcession(cid, function () { return window.frCrLoad(); });
  };

  window.frCrEdit = function (cid) {
    var r = CREP.rows.find(function (x) { return x.concessionId === cid; });
    if (!r) return;
    var ov = document.createElement('div');
    ov.id = 'cr-edit-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px';
    var opt = function (v, t, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + t + '</option>'; };
    ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:420px;width:100%;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
      '<div style="font-weight:900;font-size:16px;margin-bottom:4px">Edit concession</div>' +
      '<div class="fr-muted" style="margin-bottom:12px">' + esc(r.name) + ' &middot; ' + esc(r.className) + ' &middot; ' + esc(CREP.session) + '</div>' +
      '<label class="fm-label">Name</label><input class="fm-input" id="cre-label" value="' + esc(r.label) + '" style="margin-bottom:8px">' +
      '<label class="fm-label">Category</label><select class="fm-select" id="cre-cat" style="margin-bottom:8px">' +
        Object.keys(CAT).map(function (k) { return opt(k, CAT[k], r.category); }).join('') + '</select>' +
      '<div style="display:flex;gap:8px"><div style="flex:1"><label class="fm-label">Type</label><select class="fm-select" id="cre-type">' +
        opt('percent', 'Percent (%)', r.type) + opt('flat', 'Rupees a month', r.type) + '</select></div>' +
        '<div style="flex:1"><label class="fm-label">Value</label><input class="fm-input" id="cre-value" type="number" min="1" value="' + r.value + '"></div></div>' +
      '<label class="fm-label" style="margin-top:8px">On</label><select class="fm-select" id="cre-on" style="margin-bottom:8px">' +
        opt('regular', 'Fees', r.appliesTo) + opt('transport', 'Transport', r.appliesTo) + opt('both', 'Fees + transport', r.appliesTo) + '</select>' +
      '<label class="fm-label">Remark</label><input class="fm-input" id="cre-remark" value="' + esc(r.remark || '') + '" style="margin-bottom:14px">' +
      '<div style="display:flex;gap:10px"><button type="button" class="btn-secondary" style="flex:1" onclick="document.getElementById(\'cr-edit-overlay\').remove()">Cancel</button>' +
      '<button type="button" class="btn-primary" style="flex:1" id="cre-save">Save</button></div></div>';
    document.body.appendChild(ov);
    document.getElementById('cre-save').onclick = function () {
      var body = {
        label: document.getElementById('cre-label').value.trim(),
        category: document.getElementById('cre-cat').value,
        type: document.getElementById('cre-type').value,
        value: Number(document.getElementById('cre-value').value),
        appliesTo: document.getElementById('cre-on').value,
        remark: document.getElementById('cre-remark').value.trim(),
      };
      if (!body.label) { toast('Enter a name', 'error'); return; }
      if (!(body.value > 0) || (body.type === 'percent' && body.value > 100)) { toast('Enter a valid value', 'error'); return; }
      var btn = this;
      setLoading(btn, true);
      withCode(function (code) { return apiPut(API_FEE_CONCESSIONS + '/' + cid, withCodeBody(body, code), true); })
        .then(function () { toast('Concession updated'); ov.remove(); window.feeStatusDirty = true; return window.frCrLoad(); })
        .catch(function (e) { toast(e.message, 'error'); setLoading(btn, false); btn.innerHTML = 'Save'; });
    };
  };

  window.frCrExcel = function () {
    var vis = crVisible();
    if (!vis.length) { toast('No data to export', 'error'); return; }
    if (typeof ExcelJS === 'undefined') { toast('Excel library not loaded', 'error'); return; }
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('Concessions ' + CREP.session);
    ws.columns = [
      { header: '#', key: 'n', width: 5 }, { header: 'Student', key: 'stu', width: 24 }, { header: "Father's Name", key: 'fa', width: 22 },
      { header: 'Class', key: 'cls', width: 10 }, { header: 'Concession', key: 'lab', width: 24 }, { header: 'Category', key: 'cat', width: 14 },
      { header: 'How much', key: 'val', width: 16 }, { header: 'On', key: 'on', width: 18 }, { header: 'Fee heads', key: 'fh', width: 22 },
      { header: 'Off this session', key: 'off', width: 15 }, { header: 'Given by', key: 'by', width: 14 }, { header: 'Remark', key: 'rm', width: 26 },
    ];
    vis.forEach(function (r, i) {
      ws.addRow({ n: i + 1, stu: r.name + (r.isActive ? '' : ' (inactive)'), fa: r.fatherName, cls: r.className, lab: r.label, cat: r.categoryName,
        val: r.type === 'percent' ? r.value + '%' : 'Rs.' + r.value + ' a month',
        on: r.appliesTo === 'both' ? 'Fees + transport' : r.appliesTo === 'transport' ? 'Transport' : 'Fees',
        fh: r.appliesTo === 'transport' ? '' : (r.feeHeads.length ? r.feeHeads.join(', ') : 'All'), off: r.off, by: r.grantedBy, rm: r.remark });
    });
    var tr = ws.addRow({ fh: 'TOTAL', off: vis.reduce(function (x, r) { return x + r.off; }, 0) });
    tr.font = { bold: true };
    ws.getRow(1).font = { bold: true };
    downloadXlsx(wb, 'Concession_Report_' + CREP.session + '.xlsx').catch(function (e) { toast('Excel export failed: ' + e.message, 'error'); });
  };

  /* ═══════════════════════ Tab 8: History ═══════════════════════ */
  // Every fee change, newest first: who did it, when, what changed. School admin only (the server checks too).

  var HIST = { items: [], loaded: false, truncated: false, student: null };
  FR.history = HIST;
  var AREA = {
    receipt: ['Receipt cancelled', 'h-red'], waiver: ['Waiver', 'h-amber'], feeSetup: ['Fee setup', 'h-indigo'],
    feeHead: ['Fee head', 'h-indigo'], concession: ['Concession', 'h-amber'], otherDue: ['Other due', 'h-teal'],
    notice: ['Fee notice', 'h-teal'], transport: ['Transport', 'h-orange'], security: ['Security code', 'h-grey'],
    session: ['Session', 'h-indigo'], student: ['Student', 'h-teal'],
  };
  function ymdIST(ms) { return new Date(ms + 330 * 60000).toISOString().slice(0, 10); }

  window.frOpenHistory = function () {
    var f = document.getElementById('hist-from'), t = document.getElementById('hist-to');
    if (!f.value) f.value = ymdIST(Date.now() - 30 * 86400000);
    if (!t.value) t.value = ymdIST(Date.now());
    if (!HIST.loaded) window.frLoadHistory();
  };

  window.frLoadHistory = function () {
    var from = document.getElementById('hist-from').value;
    var to = document.getElementById('hist-to').value;
    var area = document.getElementById('hist-area').value || 'all';
    if (!from || !to) { toast('Select From and To dates', 'error'); return; }
    if (from > to) { toast('"From" date is after "To" date', 'error'); return; }
    var q = '?from=' + from + '&to=' + to + '&area=' + encodeURIComponent(area) + (HIST.student ? '&studentId=' + encodeURIComponent(HIST.student.id) : '');
    var btn = document.getElementById('hist-get-btn');
    setLoading(btn, true);
    return req('GET', API_FC + '/activity' + q).then(function (res) {
      HIST.items = (res.data && res.data.items) || [];
      HIST.truncated = !!(res.data && res.data.truncated);
      HIST.loaded = true;
      window.frHistFilter();
    }).catch(function (e) { toast(e.message, 'error'); })
      .finally(function () { setLoading(btn, false); btn.innerHTML = '&#128338; Show'; });
  };

  function histVisible() {
    var s = (document.getElementById('hist-search').value || '').trim().toLowerCase();
    if (!s) return HIST.items;
    return HIST.items.filter(function (it) {
      return [it.summary, it.studentName, it.className, it.receiptNo, it.reason, it.by && it.by.name].concat(it.changes || [])
        .join(' ').toLowerCase().indexOf(s) > -1;
    });
  }

  function histRowHtml(it) {
    var a = AREA[it.area] || [it.area, 'h-grey'];
    var who = it.studentName ? esc(it.studentName) + (it.className ? ' &middot; Class ' + esc(it.className) : '') : (it.className ? 'Class ' + esc(it.className) : '');
    return '<div class="fr-hrow2">' +
      '<div class="fr-hw">' + esc(fmtDateTime(it.at)) + '<div class="fr-muted">' + esc(it.by ? it.by.name : '') + (it.by && it.by.kind === 'staff' ? ' (staff)' : '') + '</div></div>' +
      '<div class="fr-hwhat"><span class="fr-htag ' + a[1] + '">' + esc(a[0]) + '</span> <b>' + esc(it.summary) + '</b>' +
        (who ? '<div class="fr-muted">' + who + '</div>' : '') +
        ((it.changes || []).length ? '<ul class="fr-hch">' + it.changes.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' : '') +
        (it.reason ? '<div class="fr-hwhy">Reason: ' + esc(it.reason) + '</div>' : '') +
      '</div>' +
      '<div class="fr-hamt2">' + (it.amount != null ? rs(it.amount) : '') +
        (it.receiptId ? '<div><a href="javascript:void(0)" onclick="frPrintReceipt(\'' + it.receiptId + '\')">&#128424; View</a></div>' : '') + '</div>' +
    '</div>';
  }

  window.frHistFilter = function () {
    var box = document.getElementById('hist-results');
    if (!box || !HIST.loaded) return;
    var vis = histVisible();
    box.innerHTML = '<div class="fm-card">' +
      '<div class="rpt-action-bar"><div class="rpt-total-strip">' + vis.length + ' change' + (vis.length === 1 ? '' : 's') +
      (HIST.truncated ? ' &middot; only the latest 3,000 are shown, choose fewer days' : '') + '</div>' +
      '<div style="display:flex;gap:10px"><button class="btn-secondary" onclick="frExportHistory()">&#128196; Export Excel</button></div></div>' +
      (vis.length ? '<div class="fr-hist-list">' + vis.map(histRowHtml).join('') + '</div>'
        : '<div class="fm-empty"><div class="ei">&#128338;</div>No changes in these dates.</div>') +
      '</div>';
  };

  // one student's changes (link at the bottom of their fee account)
  window.frStudentHistory = function (sid) {
    var stu = stuById(sid);
    HIST.student = { id: sid, name: stu ? stu.name : 'this student' };
    var bar = document.getElementById('hist-student');
    bar.innerHTML = 'Showing only <b>' + esc(HIST.student.name) + '</b> <a href="javascript:void(0)" onclick="frHistAllStudents()">&#10005; show everyone</a>';
    bar.style.display = 'block';
    document.getElementById('hist-from').value = ymdIST(Date.now() - 366 * 86400000);
    document.getElementById('hist-to').value = ymdIST(Date.now());
    HIST.loaded = true;   // switchTab must not load the unfiltered list first
    switchTab(8);
    return window.frLoadHistory();
  };
  window.frHistAllStudents = function () {
    HIST.student = null;
    var bar = document.getElementById('hist-student');
    bar.style.display = 'none'; bar.innerHTML = '';
    return window.frLoadHistory();
  };

  window.frExportHistory = function () {
    var vis = histVisible();
    if (!vis.length) { toast('Nothing to export', 'error'); return; }
    if (typeof ExcelJS === 'undefined') { toast('Excel library not loaded', 'error'); return; }
    var wb = new ExcelJS.Workbook();
    var ws = wb.addWorksheet('History');
    ws.columns = [
      { header: '#', key: 'n', width: 5 }, { header: 'When', key: 'at', width: 22 }, { header: 'Who', key: 'by', width: 20 },
      { header: 'Type', key: 'type', width: 17 }, { header: 'What', key: 'what', width: 55 }, { header: 'Student', key: 'stu', width: 22 },
      { header: 'Class', key: 'cls', width: 10 }, { header: 'Amount', key: 'amt', width: 11 }, { header: 'Details', key: 'det', width: 60 },
      { header: 'Reason', key: 'why', width: 30 },
    ];
    vis.forEach(function (it, i) {
      ws.addRow({ n: i + 1, at: fmtDateTime(it.at), by: (it.by ? it.by.name : '') + (it.by && it.by.kind === 'staff' ? ' (staff)' : ''),
        type: (AREA[it.area] || [it.area])[0], what: it.summary, stu: it.studentName || '', cls: it.className || '',
        amt: it.amount == null ? '' : it.amount, det: (it.changes || []).join('\n'), why: it.reason || '' });
    });
    ws.getRow(1).font = { bold: true };
    return wb.xlsx.writeBuffer().then(function (buf) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = 'History_' + document.getElementById('hist-from').value + '_to_' + document.getElementById('hist-to').value + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
    });
  };

  /* ═══════════════════════ find a receipt by number ═══════════════════════ */
  // A parent shows a receipt months later: type its number and see it, also when it was cancelled.

  function injectReceiptFinder() {
    var filters = document.querySelector('#tab4 .status-filters');
    if (!filters || document.getElementById('fr-find-no')) return;
    var g = document.createElement('div');
    g.className = 'fm-form-group fr-find';
    g.innerHTML = '<label class="fm-label">Find receipt</label><div class="fr-find-row">' +
      '<input type="text" id="fr-find-no" class="fm-input" maxlength="40" placeholder="Receipt no. e.g. 4 or RCPT/2026-27/000004" onkeydown="if(event.key===\'Enter\')frFindReceipt()">' +
      '<button type="button" class="btn-secondary" id="fr-find-btn" onclick="frFindReceipt()">Find</button></div>';
    filters.appendChild(g);
    var box = document.createElement('div');
    box.id = 'fr-find-results';
    box.style.display = 'none';
    filters.parentNode.insertBefore(box, filters.nextSibling);
  }

  function foundRowHtml(r) {
    var s = r.snapshot || {};
    var cx = r.status === 'cancelled';
    return '<div class="fr-found' + (cx ? ' fr-found-cx' : '') + '">' +
      '<div class="fr-found-main"><span class="fr-chip ' + (cx ? 'fr-c-due">Cancelled' : 'fr-c-paid">Valid') + '</span> ' +
      '<b>' + esc(r.receiptNo) + '</b> &middot; ' + esc(s.studentName || '') + (s.className ? ' (Class ' + esc(s.className) + ')' : '') +
      '<div class="fr-muted">' + (r.type === 'transport' ? 'Transport' : 'Regular') + ' &middot; ' + esc(monthsText(r)) + ' &middot; ' + esc(fmtDateTime(r.receivedAt)) +
      ' &middot; ' + esc(modeLabel(r.mode)) + ' &middot; session ' + esc(r.session) + '</div>' +
      (cx ? '<div class="fr-found-why">Cancelled ' + esc(fmtDateTime(r.cancelledAt)) + (r.cancelledBy ? ' by <b>' + esc(r.cancelledBy.name) + '</b>' : '') +
        ' &middot; Reason: ' + esc(r.cancelReason || '-') + '</div>' : '') + '</div>' +
      '<div class="fr-found-amt">' + (cx ? '<s>' + rs(r.totals.paid) + '</s>' : rs(r.totals.paid)) + '</div>' +
      '<button type="button" class="btn-secondary" onclick="frPrintReceipt(\'' + r._id + '\')">&#128424; View</button>' +
    '</div>';
  }

  window.frFindReceipt = function () {
    var inp = document.getElementById('fr-find-no');
    var box = document.getElementById('fr-find-results');
    var v = (inp.value || '').trim();
    if (!v) { toast('Type a receipt number', 'error'); inp.focus(); return; }
    var btn = document.getElementById('fr-find-btn');
    setLoading(btn, true);
    return req('GET', API_FC + '/receipts?receiptNo=' + encodeURIComponent(v) + '&includeCancelled=1').then(function (res) {
      var list = (res.data && res.data.receipts) || [];
      box.innerHTML = '<div class="fr-find-head"><span>' + (list.length
        ? list.length + ' receipt' + (list.length === 1 ? '' : 's') + ' found'
        : 'No receipt found with number "' + esc(v) + '"') + '</span><a href="javascript:void(0)" onclick="frFindClose()" title="Close">&#10005;</a></div>' +
        list.map(foundRowHtml).join('');
      box.style.display = 'block';
    }).catch(function (e) { toast(e.message, 'error'); })
      .finally(function () { setLoading(btn, false); btn.innerHTML = 'Find'; });
  };
  window.frFindClose = function () { var b = document.getElementById('fr-find-results'); if (b) b.style.display = 'none'; };

  /* ═══════════════════════ page text + styles ═══════════════════════ */

  function patchTexts() {
    var t4 = document.querySelector('#tab4 .fm-card-sub');
    if (t4) t4.innerHTML = 'Open a student to collect fees. <b>Previous Due</b> is what earlier receipts left unpaid (a minus means advance paid earlier). Tick the <b>months</b> being paid, in order. Every payment gives a numbered receipt that never changes.';
    var leg = document.querySelector('#tab4 .fm-card > div[style*="flex-wrap:wrap;gap:10px"]');
    if (leg) leg.style.display = 'none';
    var t6 = document.querySelector('#tab6 .fm-card-sub');
    if (t6) t6.textContent = 'Dues Report: students with unpaid months in the selected range. Fee Chart: every student of the class month by month (\u2713 paid), to view, print or download. Nothing loads until you press one of these two buttons.';
  }

  var css = '' +
    '.fr-note{font-size:11px;color:#92400e;background:#fffbeb;border:1px dashed #fcd34d;border-radius:8px;padding:6px 10px;margin:-4px 0 12px}' +
    '.fr-section{margin-top:14px}.fr-sec-title{font-size:13px;font-weight:900;color:var(--text);margin-bottom:8px}.fr-trn .fr-sec-title{color:#c2410c}' +
    '.fr-muted{font-size:11px;font-weight:600;color:var(--text3)}.fr-empty,.fr-none{font-size:12px;color:var(--text3);padding:8px 10px}' +
    '.fr-checkout{border:1.5px solid #c7d2fe;border-radius:14px;padding:12px;background:#fff}.fr-trn .fr-checkout{border-color:#fed7aa}' +
    '.fr-boxes{display:grid;grid-template-columns:1fr 1.25fr;gap:10px;align-items:start}' +
    '.fr-box{border:1.5px solid var(--border);border-radius:11px;overflow:hidden;background:#fff}.fr-prev{border-color:#fecaca}.fr-mon{border-color:#c7d2fe}' +
    '.fr-box-head{display:flex;justify-content:space-between;align-items:center;padding:7px 10px;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.05em;background:#f8fafc;border-bottom:1px solid var(--border)}' +
    '.fr-prev .fr-box-head{background:#fef2f2;color:#b91c1c}.fr-mon .fr-box-head{background:#eef2ff;color:#4338ca}' +
    '.fr-prev.fr-clear{border-color:#bbf7d0}.fr-prev.fr-clear .fr-box-head{background:#f0fdf4;color:#15803d}' +
    '.fr-tag{font-size:9px;font-weight:900;border-radius:4px;padding:0 5px;text-transform:uppercase;letter-spacing:.03em}.fr-t-old{color:#b91c1c;background:#fee2e2}.fr-t-cur{color:#4338ca;background:#e0e7ff}.fr-t-up{color:#475569;background:#f1f5f9}' +
    '.fr-mon>div:last-child{max-height:360px;overflow-y:auto}' +
    '.fr-box-head label{display:flex;align-items:center;gap:6px;cursor:pointer}.fr-box-head span:last-child{font-family:"JetBrains Mono",monospace;text-transform:none;letter-spacing:0}' +
    '.fr-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:12.5px}.fr-row:last-child{border-bottom:none}' +
    '.fr-row.on{background:#fafaff}.fr-row.auto{background:#eff6ff}.fr-checkout label:not(.fm-label),.fr-checkout label:not(.fm-label):hover{margin:0;padding:0;min-height:0;background:none;text-transform:none;letter-spacing:0;font-size:inherit;color:inherit}.fr-checkout input[type=checkbox],.fr-checkout input[type=radio]{width:15px;height:15px;margin:0}.fr-radio{padding:1px 0!important}.fr-checkout label.fr-online{font-size:12px;font-weight:700;display:flex;gap:6px;align-items:center}.fr-checkout .fr-radio{display:flex;gap:6px;align-items:center;font-size:11.5px}.fr-checkout .fr-box-head label{text-transform:uppercase;letter-spacing:.05em;font-weight:900}.fr-row label{display:flex;align-items:center;gap:8px;flex:1;cursor:pointer;font-weight:800}.fr-prev>div:last-child{max-height:330px;overflow-y:auto}' +
    '.fr-row input[type=checkbox]{width:15px;height:15px;accent-color:var(--brand)}.fr-amtcell{font-family:"JetBrains Mono",monospace;font-weight:800}' +
    '.fr-rsub{flex-basis:100%;padding-left:23px;font-size:10.5px;color:var(--text3);font-weight:600}.fr-late{color:#c2410c}.fr-waive{color:#4338ca}.fr-gets{color:#059669}' +
    '.fr-auto{font-size:9px;font-weight:900;color:#1d4ed8;background:#dbeafe;border-radius:4px;padding:0 5px}' +
    '.fr-lc{width:80px;padding:3px 6px;border:1.5px solid var(--border);border-radius:6px;font-size:11px}' +
    '.fr-chips{display:flex;flex-wrap:wrap;gap:5px;padding:7px 10px}.fr-addchip{border:1.5px dashed #93c5fd;background:#fff;color:#1d4ed8;border-radius:7px;padding:3px 8px;font-size:11px;font-weight:800;cursor:pointer}' +
    '.fr-sum{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;padding:8px;background:#f8fafc;border-radius:10px}' +
    '.fr-sum div{flex:1;min-width:95px;display:flex;flex-direction:column;padding:4px 8px}.fr-sum span{font-size:9.5px;font-weight:900;text-transform:uppercase;color:var(--text3);letter-spacing:.05em}' +
    '.fr-sum b{font-family:"JetBrains Mono",monospace;font-size:13px}.fr-sum .fr-tbp{background:#eef2ff;border-radius:8px}.fr-sum .fr-tbp b{color:var(--brand);font-size:15px}' +
    '.fr-inputs{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}.fr-amt{font-weight:900;border-color:var(--brand)!important}' +
    '.fr-sub{font-size:11px;color:var(--text2);margin-top:4px;font-weight:600}.fr-sub select{font-size:11px;padding:2px 6px;border-radius:5px;width:auto;min-height:0;display:inline-block}' +
    '.fr-radio{display:block;cursor:pointer;margin:2px 0}' +
    '.fr-msg{margin-top:10px;padding:8px 12px;border-radius:9px;font-size:12px;font-weight:800}.fr-msg-ok{background:#ecfdf5;color:#047857}.fr-msg-part{background:#fffbeb;color:#b45309}' +
    '.fr-msg-adv{background:#eff6ff;color:#1d4ed8}.fr-msg-err{background:#fef2f2;color:#b91c1c}' +
    '.fr-foot{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:10px}.fr-foot .fm-input{flex:1;min-width:200px}.fr-online{font-size:12px;font-weight:700;display:flex;gap:6px;align-items:center}' +
    '.fr-pay{min-width:150px}' +
    '.fr-hist-title{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--text3);margin:14px 0 6px}' +
    '.fr-hist{border:1.5px solid var(--border);border-radius:11px;overflow:hidden;background:#fff}' +
    '.fr-hrow{display:grid;grid-template-columns:minmax(130px,1.1fr) 2fr auto auto;gap:8px;align-items:center;padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:12px}' +
    '.fr-hrow:last-child{border-bottom:none}.fr-hamt{color:var(--text2);font-size:11.5px}.fr-hbal{font-family:"JetBrains Mono",monospace;font-weight:800;text-align:right}' +
    '.fr-hrc{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px}.fr-rc{display:inline-flex;gap:6px;align-items:center;background:#f8fafc;border:1px solid var(--border);border-radius:7px;padding:2px 8px;font-size:11px}' +
    '.fr-rc a{color:var(--brand);font-weight:800;text-decoration:none}.fr-rc-amt{font-family:"JetBrains Mono",monospace;color:var(--text2)}.fr-rc .fr-rc-x{color:#dc2626}' +
    '.fr-chip{font-size:10px;font-weight:900;border-radius:999px;padding:2px 8px}.fr-c-paid{background:#dcfce7;color:#15803d}.fr-c-part{background:#ffedd5;color:#c2410c}.fr-c-due{background:#fee2e2;color:#b91c1c}.fr-c-up{background:#e0e7ff;color:#4338ca}' +
    '.fr-red{color:#dc2626}.fr-green{color:#059669}' +
    '.fr-ovl{position:fixed;inset:0;z-index:9999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:16px}' +
    '.fr-dlg{background:#fff;border-radius:16px;max-width:400px;width:100%;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.3)}.fr-dlg-t{font-weight:900;font-size:16px;margin-bottom:6px}' +
    '.fr-dlg-s{font-size:12.5px;color:var(--text3);margin-bottom:12px;line-height:1.5}.fr-dlg-b{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}' +
    '.fr-chart-btn{background:linear-gradient(135deg,#4f46e5,#7c3aed)!important;color:#fff!important}' +
    '.fr-def{display:inline-block;vertical-align:middle;margin-left:6px;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;border-radius:999px;padding:1px 8px;font-size:10.5px;font-weight:800;letter-spacing:.02em}' +
    '.fr-prev{margin-top:14px;border:1.5px solid var(--border);border-radius:12px;padding:10px 12px;background:#f8fafc}' +
    '.fr-prev-title{font-size:13px;font-weight:900;color:#334155;margin-bottom:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
    '.fr-prev-row{display:grid;grid-template-columns:1.4fr 1.4fr .6fr;gap:10px;align-items:start;padding:7px 0;border-top:1px solid #e2e8f0;font-size:12px}' +
    '.fr-prev-row a{font-weight:800;color:#4338ca;text-decoration:none}.fr-prev-amt{font-family:monospace;font-weight:800;text-align:right}' +
    '@media (max-width:600px){.fr-prev-row{grid-template-columns:1fr 1fr}.fr-prev-amt{text-align:left}}' +
    '.fr-cx{margin-top:14px;border:1.5px dashed #fca5a5;border-radius:12px;padding:10px 12px;background:#fffafa}' +
    '.fr-cx-title{font-size:13px;font-weight:900;color:#b91c1c;margin-bottom:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
    '.fr-cx-n{background:#fee2e2;color:#b91c1c;border-radius:999px;padding:1px 8px;font-size:11px}' +
    '.fr-cx-row{display:grid;grid-template-columns:1.4fr .5fr 1.6fr;gap:10px;align-items:start;padding:7px 0;border-top:1px solid #fee2e2;font-size:12px}' +
    '.fr-cx-no a{font-weight:800;color:#991b1b;text-decoration:none}.fr-cx-amt{font-family:monospace;font-weight:800;color:#94a3b8;text-align:right}' +
    '.fr-cx-why{color:#7f1d1d;font-size:11.5px}' +
    '.fr-hlink{margin-top:10px;font-size:12px;font-weight:700}.fr-hlink a{color:#4f46e5;text-decoration:none}' +
    '#hist-student{margin-top:10px;font-size:12.5px;color:#3730a3;background:#eef2ff;border-radius:8px;padding:6px 10px}#hist-student a{margin-left:8px;color:#64748b;text-decoration:none}' +
    '.fr-hrow2{display:grid;grid-template-columns:150px 1fr 110px;gap:12px;padding:9px 4px;border-top:1px solid #eef2f7;font-size:12.5px;align-items:start}' +
    '.fr-hw{font-weight:700;color:#334155}.fr-hwhat b{color:#0f172a}.fr-hch{margin:4px 0 0 18px;padding:0;color:#475569;font-size:12px}.fr-hch li{margin:1px 0}' +
    '.fr-hwhy{margin-top:3px;color:#991b1b;font-size:12px}.fr-hamt2{text-align:right;font-family:monospace;font-weight:800}.fr-hamt2 a{font-family:inherit;font-size:11.5px;color:#4f46e5;text-decoration:none}' +
    '.fr-htag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:10.5px;font-weight:800;margin-right:4px}' +
    '.h-red{background:#fee2e2;color:#b91c1c}.h-amber{background:#fef3c7;color:#92400e}.h-indigo{background:#e0e7ff;color:#3730a3}' +
    '.h-teal{background:#ccfbf1;color:#0f766e}.h-orange{background:#ffedd5;color:#c2410c}.h-grey{background:#f1f5f9;color:#475569}' +
    '@media (max-width:700px){.fr-hrow2{grid-template-columns:1fr}.fr-hamt2{text-align:left}}' +
    '.fr-find{flex:1.3}.fr-find-row{display:flex;gap:6px}.fr-find-row .fm-input{flex:1;min-width:0}' +
    '#fr-find-results{margin-top:10px;border:1.5px solid #c7d2fe;border-radius:12px;padding:8px 12px;background:#f8faff}' +
    '.fr-find-head{display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:#3730a3;margin-bottom:4px}.fr-find-head a{text-decoration:none;color:#64748b}' +
    '.fr-found{display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid #e0e7ff;font-size:12px}.fr-found-main{flex:1;min-width:0}' +
    '.fr-found-amt{font-family:monospace;font-weight:800}.fr-found-cx .fr-found-amt{color:#94a3b8}.fr-found-why{color:#991b1b;font-size:11.5px;margin-top:2px}' +
    '@media (max-width:700px){.fr-cx-row{grid-template-columns:1fr}.fr-cx-amt{text-align:left}}' +
    '.fr-ch-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin:4px 0 8px}' +
    '.fr-ch-asof{font-size:12.5px;font-weight:800;color:var(--text2)}' +
    '.fr-ch-legend{font-size:11px;color:var(--text3);margin-bottom:10px;line-height:1.5}' +
    '.fr-ch-class{background:#fff;border:1.5px solid var(--border);border-radius:14px;margin-bottom:16px;overflow:hidden}' +
    '.fr-ch-title{padding:10px 14px;font-weight:900;font-size:13.5px;border-bottom:1px solid var(--border);background:#f8fafc;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline}' +
    '.fr-ch-title span{font-weight:700;color:var(--text3);font-size:12px}' +
    '.fr-ch-wrap{overflow:auto;max-height:72vh}' +
    'table.fr-ch{border-collapse:separate;border-spacing:0;font-size:11.5px;width:max-content;min-width:100%}' +
    '.fr-ch th{position:sticky;top:0;z-index:2;background:#eef2ff;color:#3730a3;font-size:10.5px;font-weight:900;padding:7px 6px;border-bottom:1px solid #c7d2fe;border-right:1px solid #e0e7ff;white-space:nowrap;text-align:center;text-transform:none;letter-spacing:0}' +
    '.fr-ch th.l{text-align:left}.fr-ch th.cur{background:#4f46e5;color:#fff}.fr-ch th.up{background:#f1f5f9;color:#64748b}' +
    '.fr-ch td{padding:4px 6px;border-bottom:1px solid #f1f5f9;border-right:1px solid #f1f5f9;text-align:center;white-space:nowrap;vertical-align:middle;background:#fff}' +
    '.fr-ch td.l{text-align:left}.fr-ch td.nm{font-weight:800}.fr-ch td.mono{font-family:"JetBrains Mono",monospace;font-size:10.5px}' +
    '.fr-ch td.n{text-align:right;font-family:"JetBrains Mono",monospace}' +
    '.fr-ch td.m{min-width:54px;font-weight:900}.fr-ch td.m b{display:block;font-family:"JetBrains Mono",monospace;font-size:11px}.fr-ch td.m i{display:block;font-style:normal;font-size:9px;font-weight:700;opacity:.85}' +
    '.fr-ch td.c-paid{background:#dcfce7;color:#15803d;font-size:13px}.fr-ch td.c-part{background:#ffedd5;color:#c2410c}.fr-ch td.c-adv{background:#dbeafe;color:#1d4ed8}' +
    '.fr-ch td.c-due{background:#fef2f2}.fr-ch td.c-up{background:#f8fafc}.fr-ch td.c-none{color:#cbd5e1}' +
    '.fr-ch td.ty{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.04em}.fr-ch td.ty-r{color:#4338ca}.fr-ch td.ty-t{color:#c2410c}' +
    '.fr-ch tr.first td{border-top:1px solid #e2e8f0}.fr-ch td.neg{color:#b91c1c;font-weight:800}.fr-ch td.pos{color:#1d4ed8;font-weight:800}.fr-ch td.zero{color:#94a3b8}' +
    '.fr-ch tfoot td{background:#f8fafc;font-weight:900;border-top:2px solid #c7d2fe}' +
    '.fr-att{border:1.5px solid #fca5a5;background:#fef2f2;border-radius:14px;padding:12px 14px;margin-bottom:14px}' +
    '.fr-att-t{font-weight:900;color:#b91c1c;font-size:14px}.fr-att-s{font-size:12px;color:#7f1d1d;margin:4px 0 8px;line-height:1.5}' +
    '.fr-att-row{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#fff;border:1px solid #fecaca;border-radius:10px;padding:8px 10px;margin-top:6px;font-size:12.5px}' +
    '.fr-att-why{font-size:11px;color:#64748b;margin-top:2px}.fr-att-btn{white-space:nowrap}' +
    '@media(max-width:760px){.fr-boxes{grid-template-columns:1fr;grid-template-areas:"prev" "cur" "up"}.fr-hrow{grid-template-columns:1fr auto}.fr-hamt{grid-column:1/-1}.fr-att-row{flex-direction:column;align-items:flex-start}}';

  /* ═══════════════════════ which fee system this school uses ═══════════════════════ */

  function loadMode() {
    return new Promise(function (resolve) {
      var tries = 0;
      (function attempt() {
        req('GET', API_FC + '/mode').then(function (res) {
          window.SCHOOL_NAME = (res && res.data && res.data.schoolName) || '';
          resolve(res && res.data && res.data.mode === 'receipts' ? 'receipts' : 'legacy');
        }).catch(function (e) {
          if (e && e.status === 404) { resolve('legacy'); return; }          // a server without the new fee collection
          if (e && (e.status === 401 || e.status === 403)) return;            // logged out / module locked: the page says so itself
          // No answer: never guess. The old screens would show every paid month as due (and could send
          // reminders about it), so the fee lists wait and the page keeps trying.
          if (++tries >= 2) noAnswer(true);
          setTimeout(attempt, tries < 3 ? 1500 : 8000);
        });
      })();
    }).then(function (m) { FR.mode = m; noAnswer(false); return m; });
  }
  function noAnswer(on) {
    var el = document.getElementById('fr-no-answer');
    if (!on) { if (el) el.parentNode.removeChild(el); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'fr-no-answer';
    el.className = 'fr-att';
    el.innerHTML = '<div class="fr-att-t">&#9888; The server does not answer yet</div>' +
      '<div class="fr-att-s">Fee Deposit, the reports and the dues appear here as soon as it does. Nothing is lost. The page keeps trying; please check the internet connection.</div>';
    var tabs = document.querySelector('.fm-tabs');
    if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(el, tabs.nextSibling); else document.body.insertBefore(el, document.body.firstChild);
  }

  // Each replaced page function runs the new version for 'receipts' schools and the old one otherwise.
  // Calls made before the mode is known wait for it (they return a Promise then).
  function dispatcher(name, mine) {
    return function () {
      var self = this, args = arguments;
      var pick = function () { return (FR.mode === 'receipts' ? mine : OLD[name]).apply(self, args); };
      if (FR.mode) return pick();
      return FR.modeReady.then(pick);
    };
  }
  TAKEN_OVER.forEach(function (n) {
    var mine = window[n];
    if (typeof mine === 'function' && typeof OLD[n] === 'function' && mine !== OLD[n]) window[n] = dispatcher(n, mine);
  });
  FR.modeReady = loadMode();

  /* ═══════════════ online payments that need the school's attention ═══════════════ */

  function loadAttention() {
    return req('GET', API_FC + '/attention').then(function (res) {
      FR.attention = res.data || [];
      renderAttention();
    }).catch(function () { /* not critical: shown again on the next page load */ });
  }
  function renderAttention() {
    var host = document.getElementById('fr-attention');
    if (!host) {
      var t4 = document.getElementById('tab4');
      if (!t4) return;
      host = document.createElement('div');
      host.id = 'fr-attention';
      t4.insertBefore(host, t4.firstChild);
    }
    var rows = FR.attention || [];
    if (!rows.length) { host.innerHTML = ''; host.style.display = 'none'; return; }
    host.style.display = '';
    host.innerHTML = '<div class="fr-att"><div class="fr-att-t">&#9888; ' + rows.length + ' online payment' + (rows.length > 1 ? 's need' : ' needs') + ' your attention</div>' +
      '<div class="fr-att-s">The parent paid in the app, but this money could not go on any unpaid month (for example the month was paid at the desk a moment earlier). ' +
      'Refund it or settle it with the parent, then mark it as done.</div>' +
      rows.map(function (r) {
        return '<div class="fr-att-row"><div><b>' + esc(r.studentName) + '</b>' + (r.className ? ' &middot; ' + esc(r.className) : '') +
          (r.monthName ? ' &middot; ' + esc(r.monthName) : '') + ' &middot; ' + esc(r.type === 'transport' ? 'Transport' : r.type === 'all' ? 'Fee + Transport' : 'Fee') +
          ' &middot; <b>' + rs(r.amount) + '</b>' + (r.mobileNo ? ' &middot; ' + esc(r.mobileNo) : '') +
          '<div class="fr-att-why">' + esc(r.reason) + ' &middot; Easebuzz ID ' + esc(r.easepayid) + (r.receiptNo ? ' &middot; part saved on ' + esc(r.receiptNo) : '') +
          ' &middot; ' + esc(fmtDateTime(r.createdAt)) + '</div></div>' +
          '<button type="button" class="btn-secondary fr-att-btn" onclick="frResolveAttention(\'' + esc(r._id) + '\')">Mark as done</button></div>';
      }).join('') + '</div>';
  }
  window.frResolveAttention = function (id) {
    var r = (FR.attention || []).find(function (x) { return x._id === id; });
    if (!r) return;
    var overlay = document.createElement('div');
    overlay.className = 'fr-ovl';
    overlay.innerHTML = '<div class="fr-dlg"><div class="fr-dlg-t">' + esc(r.studentName) + ' &middot; ' + rs(r.amount) + '</div>' +
      '<div class="fr-dlg-s">Write what was done with this money. It is saved with your name.</div>' +
      '<label class="fm-label">What was done</label><input class="fm-input" id="fr-att-note" maxlength="300" placeholder="e.g. Refunded by UPI on 5 Dec">' +
      '<div class="fr-dlg-b"><button class="btn-secondary" id="fr-att-no">Back</button><button class="btn-primary" id="fr-att-yes">Mark as done</button></div></div>';
    document.body.appendChild(overlay);
    var inp = overlay.querySelector('#fr-att-note');
    setTimeout(function () { inp.focus(); }, 30);
    var close = function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.querySelector('#fr-att-no').onclick = close;
    overlay.querySelector('#fr-att-yes').onclick = function () {
      var note = inp.value.trim();
      if (note.length < 3) { toast('Please write what was done', 'error'); inp.focus(); return; }
      close();
      req('POST', API_FC + '/attention/' + id + '/resolve', { note: note }).then(function (res) {
        toast(res.message || 'Marked as done');
        return loadAttention();
      }).catch(function (e) { toast(e.message, 'error'); loadAttention(); });
    };
  };

  function boot() {
    var s = document.createElement('style');
    s.textContent = css;
    document.head.appendChild(s);
    FR.modeReady.then(function (mode) {
      if (mode !== 'receipts') return;
      patchTexts();
      injectChartUi();
      injectReceiptFinder();
      loadAttention();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // test hooks (used by the automated browser test; harmless in production)
  FR._compute = compute;
  FR._st = st;
})();
