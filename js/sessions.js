// js/sessions.js — New session, the CEO's simple way (see sessions.html):
//   1. Create the next session: fees and bus prices copied as they are (no % formulas)
//   2. Class mapping: where each class goes (1-A → 2-A, or 2-A and 2-B; the last class goes nowhere)
//   3. Promote: one click for a class with one next class, or pick each student's class from a list
//      ("Same class (repeat)" is always there). Promoted students turn green; the rest stay visible.
//   4. Switch the school to the new session - the owner's security code every time (js/session-switch.js)
// For every school. One that does not use Fee Management sees nothing about fees (S.info.fees, showFees()):
// it creates the session, maps the classes, promotes and switches.
// A school that has just joined can start with the coming session instead (S.info.firstSession).
(function () {
  'use strict';

  var API = API_BASE_URL + '/sessions';
  var S = { info: null, order: null, orderSel: {}, orderDirty: false, summary: null, open: null, moves: {}, pick: {}, admissions: null, admPick: {}, code: null, codeAt: 0 };
  var CODE_MS = 15 * 60 * 1000;

  /* ───────────────────────── helpers ───────────────────────── */

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rs(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function label(s) { var p = String(s || '').split('-'); return p.length === 2 ? p[0] + ' - 20' + p[1] : String(s || ''); }
  function day(d) { return d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : ''; }
  function $(id) { return document.getElementById(id); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  function toast(msg, kind) {
    var t = document.createElement('div');
    t.className = 'toast' + (kind === 'error' ? ' error' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'error' ? 5000 : 3200);
  }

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
          e.status = r.status; e.code = j.code;
          if (r.status === 401 && typeof handleAuthError === 'function') handleAuthError(e);
          throw e;
        }
        return j;
      });
    });
  }

  function askCode(note) {
    return new Promise(function (resolve, reject) {
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px';
      ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:360px;width:100%;padding:26px;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
        '<div style="font-weight:900;font-size:17px;margin-bottom:6px">&#128274; Security code</div>' +
        '<div style="font-size:13px;color:#64748b;margin-bottom:' + (note ? '8px' : '14px') + '">This needs the owner\'s security code.</div>' +
        (note ? '<div style="font-size:13px;color:#b91c1c;font-weight:700;margin-bottom:12px">' + esc(note) + '</div>' : '') +
        '<input type="password" id="sc-input" autocomplete="off" style="width:100%;border:1.5px solid #e2e8f0;border-radius:9px;padding:9px 11px;font-size:14px;margin-bottom:14px;letter-spacing:.1em">' +
        '<div class="row"><button type="button" class="btn sec" id="sc-cancel" style="flex:1">Cancel</button><button type="button" class="btn" id="sc-ok" style="flex:1">Confirm</button></div></div>';
      document.body.appendChild(ov);
      var inp = ov.querySelector('#sc-input');
      setTimeout(function () { inp.focus(); }, 50);
      function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
      ov.querySelector('#sc-cancel').onclick = function () { close(); reject(new Error('Cancelled')); };
      ov.querySelector('#sc-ok').onclick = function () { var v = inp.value.trim(); if (!v) { inp.focus(); return; } close(); resolve(v); };
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') ov.querySelector('#sc-ok').click(); });
    });
  }

  // promoting needs the owner's code: asked only when the server wants it, kept 15 minutes
  function withCode(call) {
    var cached = S.code && (Date.now() - S.codeAt) < CODE_MS ? S.code : null;
    function attempt(code, left) {
      return call(code).then(function (r) {
        if (code) { S.code = code; S.codeAt = Date.now(); }
        return r;
      }).catch(function (e) {
        var m = e && e.message;
        if ((m !== 'DELETE_CODE_REQUIRED' && m !== 'Incorrect code') || left <= 0) throw e;
        S.code = null;
        return askCode(m === 'Incorrect code' && code ? 'That code is not right. Try again.' : null).then(function (c) { return attempt(c, left - 1); });
      });
    }
    return attempt(cached, 3).catch(function (e) {
      if (e && e.message === 'Cancelled') throw new Error('Not saved (no security code)');
      throw e;
    });
  }
  function body(b, code) { var o = {}; for (var k in b) o[k] = b[k]; if (code) o.deleteCode = code; return o; }

  /* ───────────────────────── loading ───────────────────────── */

  function load() {
    return req('GET', API).then(function (j) {
      S.info = j.data;
      renderBanners();
      renderStep1();
      renderFees();
      renderStep4();
      if (!S.info.pair.created) {
        $('step2').innerHTML = stepHead(2, 'Class mapping', false) + '<div class="sub">Create ' + esc(S.info.pair.to) + ' first.</div>';
        $('step3').innerHTML = stepHead(3, 'Promote students', false) + '<div class="sub">Create ' + esc(S.info.pair.to) + ' first.</div>';
        $('step-adm').innerHTML = stepHead(4, 'New admissions', false) + '<div class="sub">Create ' + esc(S.info.pair.to) + ' first.</div>';
        return null;
      }
      return Promise.all([loadOrder(), loadSummary(), S.info.pair.switched ? null : loadAdmissions()]).then(function () {
        renderStep2();
        renderStep3();
        renderAdm();
      });
    }).catch(function (e) {
      $('step1').innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
    });
  }
  function loadOrder() {
    return req('GET', API + '/class-order').then(function (j) {
      S.order = j.data;
      S.orderSel = {};
      S.orderDirty = false;
      j.data.classes.forEach(function (c) {
        var src = c.isSet ? c.saved : (c.suggested || { nextClassIds: [], isFinal: false });
        S.orderSel[c._id] = { next: (src.nextClassIds || []).slice(), isFinal: !!src.isFinal, suggested: !c.isSet && !!c.suggested };
      });
    });
  }
  function loadSummary() { return req('GET', API + '/move-summary').then(function (j) { S.summary = j.data; }); }
  function loadAdmissions() { return req('GET', API + '/admissions').then(function (j) { S.admissions = j.data; }).catch(function () { S.admissions = null; }); }
  function loadMoves(classId) {
    return req('GET', API + '/moves?classId=' + encodeURIComponent(classId)).then(function (j) {
      S.moves[classId] = j.data;
      S.pick[classId] = {};
      j.data.students.forEach(function (s) {
        S.pick[classId][s.studentId] = s.decision ? (s.decision.outcome === 'repeat' ? 'repeat' : s.decision.toClassId) : '';
      });
      return j.data;
    });
  }

  // Is anything about fees shown? (Fee Management in use, or fees of this / the next session already saved)
  function showFees() { var f = S.info.fees || { inUse: true }; return !!(f.inUse || f.current || f.next); }
  function switchStep() { return showFees() ? 6 : 5; }

  function stepHead(n, title, done) {
    return '<div class="step-head"><div class="step-num' + (done ? ' done' : '') + '">' + (done ? '&#10003;' : n) + '</div><div class="step-title">' + esc(title) + '</div></div>';
  }

  /* ───────────────────────── banners ───────────────────────── */

  function renderBanners() {
    var I = S.info, P = I.pair, h = '';
    if (!I.protectionEnabled) {
      h += '<div class="banner b-warn">&#128274; <b>Set the security code first</b> (Dashboard &rarr; Security code &rarr; Set Code). ' +
        'Promoting students and switching the session need the owner\'s code.</div>';
    }
    if (P.switched) {
      var left = I.counts.notPromoted;
      h += '<div class="banner b-info"><b>' + esc(label(P.to)) + ' is the current session.</b> ' +
        (left ? plural(left, 'student') + ' of ' + esc(label(P.from)) + ' ' + (left === 1 ? 'is' : 'are') + ' not promoted yet &mdash; promote them below, or make them inactive in the Students list.'
          : 'Every student of ' + esc(label(P.from)) + ' is promoted.') + '</div>';
    } else if (P.created) {
      h += '<div class="banner b-ok"><b>' + esc(label(P.to)) + ' is ready.</b> Steps 2 to ' + (switchStep() - 1) + ' can be done in any order: where each class goes, promote the students, ' +
        'new admissions' + (showFees() ? ', fees' : '') + '. Then switch the school to ' + esc(P.to) + ' (step ' + switchStep() + '). ' +
        'Until you switch, everything works in ' + esc(label(I.current)) + ' as today.</div>';
    }
    // only for a school that has just joined: nothing of this session is recorded yet
    var first = I.firstSession || {};
    if (first.can && !P.created) {
      h += '<div class="banner b-info">&#127793; <b>New in HelloSchool?</b> You are in session ' + esc(label(I.current)) + ' now. ' +
        'If everything you enter is meant for a session that starts later, begin with that one: ' +
        first.options.map(function (o) { return '<button type="button" class="btn sec sm" style="margin:6px 6px 0 0" data-first="' + esc(o) + '">Start with ' + esc(label(o)) + '</button>'; }).join('') +
        '<div class="muted" style="margin-top:6px">Possible only until the first fee, mark or certificate is saved. If you are teaching ' + esc(label(I.current)) + ' now, leave it as it is.</div></div>';
    }
    $('top-banners').innerHTML = h;
    Array.prototype.forEach.call($('top-banners').querySelectorAll('[data-first]'), function (b) {
      b.onclick = function () { startWith(b.getAttribute('data-first'), b); };
    });
  }
  function startWith(session, b) {
    if (!window.confirm('Start with ' + label(session) + '?\n\nIt becomes your current session today. Classes and students stay as they are' +
      (showFees() ? '; fees, buses and concessions you have set up move to ' + session : '') + '.')) return;
    b.disabled = true;
    withCode(function (code) { return req('POST', API + '/first', body({ session: session }, code)); }).then(function (j) {
      toast(j.message || 'Done');
      setTimeout(function () { window.location.reload(); }, 900);
    }).catch(function (e) { b.disabled = false; toast(e.message, 'error'); });
  }

  /* ───────────────────────── 1. create ───────────────────────── */

  function renderStep1() {
    var I = S.info, P = I.pair, F = I.fees || {};
    var h;
    if (!P.created) {
      h = stepHead(1, 'Create ' + label(P.to), false) +
        (F.current ? '<div class="sub">Fee setup, fee types, transport routes and bus prices are copied from ' + esc(label(I.current)) +
            ' <b>exactly as they are</b>. Nothing goes up by itself &mdash; change any fee yourself in Fee Setup afterwards.</div>'
          : showFees() ? '<div class="banner b-warn">Fees of ' + esc(label(I.current)) + ' are not set up yet, so there is nothing to copy. ' +
            '<b>Set them up first</b> (Fee Management &rarr; Fee Setup), or create ' + esc(P.to) + ' without fees and add them later.</div>'
          : '<div class="sub">Nothing changes in ' + esc(label(I.current)) + '. After this you say where each class goes and promote the students; ' +
            'the school moves to ' + esc(P.to) + ' only when you switch.</div>') +
        '<button type="button" class="btn big" id="s1-create">Create ' + esc(P.to) + (showFees() && !F.current ? ' without fees' : '') + '</button>';
    } else {
      h = stepHead(1, label(P.to) + ' is created', true) +
        '<div class="ok-line">&#10003; ' + esc(label(P.to)) + (P.switched ? ' is created and is the current session.'
          : F.next ? ' is created: classes, fees and bus prices copied from ' + esc(label(P.from)) + '. Change fees in step 5.'
          : ' is created.') + '</div>' +
        // next year: start the same steps for the session after this one
        (P.switched ? '<div class="sub" style="margin:14px 0 6px">Next year, when you are ready: create ' + esc(label(I.next)) + (F.current ? ' (fees copied from ' + esc(label(I.current)) + ')' : '') + '.</div>' +
          '<button type="button" class="btn sec sm" id="s1-next">Create ' + esc(I.next) + '</button>' : '');
    }
    $('step1').innerHTML = h;
    if ($('s1-create')) $('s1-create').onclick = function () { create($('s1-create')); };
    if ($('s1-next')) $('s1-next').onclick = function () {
      var left = I.counts.notPromoted;
      if (!window.confirm('Create ' + I.next + ' now?\n\nThis page will then work on ' + I.current + ' → ' + I.next + '.' +
        (left ? ' The ' + left + ' student' + (left === 1 ? '' : 's') + ' of ' + P.from + ' not promoted yet will not be listed here any more.' : ''))) return;
      create($('s1-next'));
    };
  }
  // The server copies the fees when there are any. A school with Fee Management but no fees yet is asked first.
  function create(b) {
    var F = S.info.fees || {}, without = showFees() && !F.current;
    if (without && !window.confirm('Create ' + S.info.next + ' without fees?\n\nFees and bus prices can be added later in Fee Setup, or copied on this page once ' + S.info.current + ' has them.')) return;
    b.disabled = true;
    req('POST', API + '/create', without ? { withoutFees: true } : {}).then(function (j) { toast(j.message || 'Created'); return load(); })
      .catch(function (e) {
        b.disabled = false;
        toast(e.message, 'error');
        if (e.code === 'NO_FEES') load();   // the fees were removed meanwhile: show the right text and button
      });
  }

  /* ───────────────────────── 5. fees ───────────────────────── */

  function renderFees() {
    var I = S.info, P = I.pair, F = I.fees || {}, h;
    $('step-fees').style.display = showFees() ? '' : 'none';
    if (!showFees()) { $('step-fees').innerHTML = ''; return; }
    var hasFees = P.switched ? F.current : F.next;
    if (!P.created) {
      h = stepHead(5, 'Fees and bus prices', false) + '<div class="sub">Create ' + esc(P.to) + ' first.</div>';
    } else if (!hasFees) {
      h = stepHead(5, 'Fees and bus prices for ' + label(P.to), false) +
        '<div class="banner b-warn"><b>' + esc(P.to) + ' has no fees yet.</b> Until they are set, nobody is charged anything in ' + esc(P.to) + '.</div>' +
        '<div class="row">' + (!P.switched && F.current ? '<button type="button" class="btn sm" id="s5-copy">Copy fees and bus prices from ' + esc(P.from) + '</button>' : '') +
        '<button type="button" class="btn sec sm" id="s1-fees">Open Fee Setup for ' + esc(P.to) + '</button></div>';
    } else {
      h = stepHead(5, 'Fees and bus prices for ' + label(P.to), false) +
        '<div class="sub">Right now they are a copy of ' + esc(label(P.from)) + '. Fees are set <b>per class</b>: whatever you set for a class applies to everyone in it in ' + esc(P.to) +
        ' &mdash; promoted students, repeaters and new admissions. So you can change them before or after steps 2&ndash;4. ' +
        esc(P.from) + ' fees never change.</div>' +
        '<div class="row"><button type="button" class="btn sec sm" id="s1-fees">Open Fee Setup for ' + esc(P.to) + '</button>' +
        '<button type="button" class="btn sec sm" id="s1-bus">Open Transport (bus prices)</button></div>';
    }
    $('step-fees').innerHTML = h;
    if ($('s1-fees')) $('s1-fees').onclick = function () { openFeeTab(3); };
    if ($('s1-bus')) $('s1-bus').onclick = function () { openFeeTab(2); };
    if ($('s5-copy')) $('s5-copy').onclick = function () {
      var b = $('s5-copy');
      b.disabled = true;
      withCode(function (code) { return req('POST', API + '/create', body({ copyAgain: true }, code)); })
        .then(function (j) { toast(j.message || 'Copied'); return load(); })
        .catch(function (e) { b.disabled = false; toast(e.message, 'error'); });
    };
  }
  function openFeeTab(n) {
    try {
      var P = S.info.pair;
      if (P.to !== S.info.current) sessionStorage.setItem('feeViewSession', P.to); else sessionStorage.removeItem('feeViewSession');
      sessionStorage.setItem('feeOpenTab', String(n));
    } catch (e) { /* */ }
    window.location.href = 'fee-management.html';
  }
  /* ───────────────────────── 2. class mapping ───────────────────────── */

  function renderStep2() {
    var O = S.order, P = S.info.pair;
    if (!O) return;
    var rows = O.classes;
    var unset = rows.filter(function (c) { var s = S.orderSel[c._id]; return c.studentCount > 0 && !s.isFinal && !s.next.length; });
    var done = O.allSet && !S.orderDirty;
    var h = stepHead(2, 'Class mapping: where each class goes in ' + label(P.to), done) +
      '<div class="sub">Click the class(es) each class goes to. <b>One class</b> &rarr; promoted in one click. <b>Two or more</b> &rarr; you pick each student\'s class. ' +
      '<b>Last class</b> (e.g. 12th) &rarr; not promoted: make those students inactive yourself. A new class? Add it in Part 1 &rarr; Classes first.</div>' +
      (rows.length ? '<div class="tbl-wrap"><table><thead><tr><th>Class (' + esc(P.from) + ')</th><th>Students</th><th>Goes to (' + esc(P.to) + ')</th></tr></thead><tbody>' +
        rows.map(function (c) {
          var sel = S.orderSel[c._id];
          return '<tr><td style="font-weight:900;white-space:nowrap">' + esc(c.className) + (sel.suggested ? '<div class="muted">suggested</div>' : '') + '</td>' +
            '<td>' + c.studentCount + '</td><td><div class="chips">' +
            rows.filter(function (x) { return x._id !== c._id; }).map(function (x) {
              var on = sel.next.indexOf(x._id) > -1;
              return '<button type="button" class="chip' + (on ? ' on' : '') + (on && sel.suggested ? ' sug' : '') + '" data-c="' + c._id + '" data-n="' + x._id + '">' + esc(x.className) + '</button>';
            }).join('') +
            '<button type="button" class="chip last' + (sel.isFinal ? ' on' : '') + '" data-c="' + c._id + '" data-last="1">Last class (not promoted)</button>' +
            '</div></td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">No classes yet. Add them in Part 1 &rarr; Classes.</div>') +
      '<div class="row" style="margin-top:12px">' + (done
        ? '<span class="saved-pill">&#10003; Class mapping saved</span><span class="muted">To change it, click a class above.</span>'
        : '<button type="button" class="btn" id="s2-save">Save class mapping</button>' +
          (unset.length ? '<span class="muted">Still to choose (a class to go to, or "Last class"): <b>' + unset.map(function (c) { return esc(c.className); }).join(', ') + '</b></span>'
            : '<span class="muted">Not saved yet.</span>')) + '</div>';
    $('step2').innerHTML = h;
    Array.prototype.forEach.call($('step2').querySelectorAll('.chip'), function (ch) {
      ch.onclick = function () {
        var sel = S.orderSel[ch.getAttribute('data-c')];
        if (ch.getAttribute('data-last')) { sel.isFinal = !sel.isFinal; if (sel.isFinal) sel.next = []; }
        else {
          var n = ch.getAttribute('data-n');
          var i = sel.next.indexOf(n);
          if (i > -1) sel.next.splice(i, 1); else { sel.next.push(n); sel.isFinal = false; }
        }
        sel.suggested = false;
        S.orderDirty = true;
        renderStep2();
      };
    });
    if ($('s2-save')) $('s2-save').onclick = saveOrder;
  }
  function saveOrder() {
    var b = $('s2-save');
    b.disabled = true;
    var list = S.order.classes.map(function (c, i) {
      var s = S.orderSel[c._id];
      var ord = c.saved.order != null ? c.saved.order : (c.suggested ? c.suggested.order : i);
      return { classId: c._id, nextClassIds: s.next, isFinal: s.isFinal, order: ord };
    });
    req('PUT', API + '/class-order', { classes: list }).then(function (j) {
      toast(j.message || 'Saved');
      return Promise.all([loadOrder(), loadSummary()]).then(function () { renderStep2(); renderStep3(); });
    }).catch(function (e) { b.disabled = false; toast(e.message, 'error'); });
  }

  /* ───────────────────────── 3. promote ───────────────────────── */

  function toText(r) {
    if (r.isFinal) return 'Last class &mdash; not promoted';
    if (!r.next.length) return '<span style="color:#b45309">Not set &mdash; step 2</span>';
    return '&rarr; ' + r.next.map(function (n) { return esc(n.className); }).join(', ');
  }

  function renderStep3() {
    var Sm = S.summary, P = S.info.pair;
    if (!Sm) return;
    var T = Sm.totals;
    var left = T.students - T.promoted;
    var h = stepHead(3, 'Promote students to ' + label(P.to), T.students > 0 && left === 0) +
      '<div class="sub">Promoted students are in <b>both</b> sessions: ' + esc(P.from) + ' keeps their old class (for ' + (showFees() ? 'old dues and ' : '') + 'old report cards), ' + esc(P.to) + ' has the new one. ' +
      (showFees() ? 'Their bus route and concessions come along. ' : '') + (P.switched ? 'You can still promote students now: their class changes today.' : 'Nothing changes for anyone until you switch (step ' + switchStep() + ').') + '</div>' +
      '<div class="stats"><div class="stat"><div class="k">Students of ' + esc(P.from) + '</div><div class="big-num">' + T.students + '</div></div>' +
      '<div class="stat good"><div class="k">Promoted</div><div class="big-num">' + T.promoted + '</div></div>' +
      '<div class="stat' + (left ? ' mid' : '') + '"><div class="k">Not promoted</div><div class="big-num">' + left + '</div></div>' +
      (T.newAdmissions ? '<div class="stat"><div class="k">New admissions ' + esc(P.to) + '</div><div class="big-num">' + T.newAdmissions + '</div></div>' : '') + '</div>' +
      (Sm.classes.length ? '<div class="cls-list">' + Sm.classes.map(classRow).join('') + '</div>' : '<div class="empty">No students in ' + esc(P.from) + '.</div>');
    $('step3').innerHTML = h;
    wireStep3();
  }

  function classRow(r) {
    var done = r.promoted + r.repeat;
    var pct = r.total ? Math.round(done * 100 / r.total) : 0;
    var open = S.open === r.classId;
    var one = !r.isFinal && r.next.length === 1 && r.left > 0;
    return '<div class="cls-row' + (open ? ' open' : '') + '" id="cr-' + r.classId + '">' +
      '<div class="cls-top"><div><div><span class="cls-name">' + esc(r.className) + '</span> <span class="cls-to">' + toText(r) + '</span></div>' +
      '<div class="cls-count">' + plural(r.total, 'student') + ' &middot; <b style="color:#166534">' + r.promoted + ' promoted</b>' +
      (r.repeat ? ' &middot; ' + r.repeat + ' repeat' : '') + ' &middot; ' + (r.left ? '<b style="color:#b45309">' + r.left + ' not yet</b>' : 'all done') + '</div></div>' +
      '<div class="row">' + (one ? '<button type="button" class="btn green sm" data-all="' + r.classId + '" data-to="' + r.next[0]._id + '">Promote all ' + r.left + ' to ' + esc(r.next[0].className) + '</button>' : '') +
      '<button type="button" class="btn sec sm" data-open="' + r.classId + '">' + (open ? 'Close list' : 'Open list') + '</button></div></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      (open ? '<div class="cls-body" id="cb-' + r.classId + '">' + (S.moves[r.classId] ? listHtml(r.classId) : '<div class="empty">Loading...</div>') + '</div>' : '') +
      '</div>';
  }

  function optionsFor(M) {
    var o = M.options;
    return o.next.map(function (n) { return { v: n._id, t: n.className }; }).concat([{ v: 'repeat', t: 'Same class (repeat) - ' + o.repeat.className }]);
  }

  function listHtml(classId) {
    var M = S.moves[classId], P = S.info.pair;
    var opts = optionsFor(M);
    var pick = S.pick[classId];
    var dirty = M.students.filter(function (s) { return isDirty(classId, s); }).length;
    var notYet = M.students.filter(function (s) { return !s.decision; }).length;
    var fill = notYet && opts.length > 1 ? '<div class="row" style="margin-bottom:8px"><span class="muted">Set every student not promoted yet to:</span>' +
      opts.map(function (o) { return '<button type="button" class="btn sec sm" data-fill="' + classId + '" data-v="' + esc(o.v) + '">' + esc(o.v === 'repeat' ? 'Same class' : o.t) + '</button>'; }).join('') + '</div>' : '';
    return fill + '<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Student</th><th>Father\'s name</th><th>Class (' + esc(P.from) + ')</th><th>Goes to (' + esc(P.to) + ')</th><th>Status</th></tr></thead><tbody>' +
      M.students.map(function (s, i) {
        var d = s.decision;
        var cur = pick[s.studentId] || '';
        var status = d
          ? (d.outcome === 'repeat' ? '<span class="tag t-rep">&#10003; Repeat ' + esc(d.toClassName) + '</span>' : '<span class="tag t-up">&#10003; Promoted &rarr; ' + esc(d.toClassName) + '</span>') +
            ' <button type="button" class="linkish" data-undo="' + s.studentId + '" data-cls="' + classId + '">Undo</button>'
          : '<span class="tag t-none">Not promoted</span>';
        var extra = (s.dues ? '<div class="muted">' + rs(s.dues) + ' due in ' + esc(P.from) + '</div>' : '') +
          (s.paidInNext ? '<div class="muted">paid ' + rs(s.paidInNext) + ' in ' + esc(P.to) + '</div>' : '');
        return '<tr class="' + (d ? 'done' : '') + '"><td>' + (i + 1) + '</td><td class="nm" style="font-weight:800">' + esc(s.name) + '</td><td>' + esc(s.fatherName || '-') + '</td>' +
          '<td>' + esc(M.class.className) + '</td>' +
          '<td><select class="in" data-pick="' + s.studentId + '" data-cls="' + classId + '">' +
          (d ? '' : '<option value=""' + (cur === '' ? ' selected' : '') + '>&mdash; choose &mdash;</option>') +
          opts.map(function (o) { return '<option value="' + esc(o.v) + '"' + (cur === o.v ? ' selected' : '') + '>' + esc(o.t) + '</option>'; }).join('') +
          '</select></td><td>' + status + extra + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="sticky-save"><span class="muted">' + (dirty ? plural(dirty, 'student') + ' to save' : 'Choose a class for each student, then click Promote.') + '</span>' +
      '<button type="button" class="btn green" data-save="' + classId + '"' + (dirty ? '' : ' disabled') + '>Promote' + (dirty ? ' ' + plural(dirty, 'student') : '') + '</button></div>';
  }

  function isDirty(classId, s) {
    var v = S.pick[classId][s.studentId] || '';
    if (!v) return false;
    if (!s.decision) return true;
    var saved = s.decision.outcome === 'repeat' ? 'repeat' : s.decision.toClassId;
    return v !== saved;
  }

  function redrawClass(classId) {
    var r = S.summary.classes.filter(function (x) { return x.classId === classId; })[0];
    var el = $('cr-' + classId);
    if (!r || !el) { renderStep3(); return; }
    el.outerHTML = classRow(r);
    wireStep3();
  }

  function wireStep3() {
    var root = $('step3');
    Array.prototype.forEach.call(root.querySelectorAll('[data-open]'), function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-open');
        if (S.open === id) { S.open = null; renderStep3(); return; }
        S.open = id;
        renderStep3();
        loadMoves(id).then(function () { redrawClass(id); }).catch(function (e) { toast(e.message, 'error'); });
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-all]'), function (b) {
      b.onclick = function () { promoteAll(b.getAttribute('data-all'), b.getAttribute('data-to'), b); };
    });
    Array.prototype.forEach.call(root.querySelectorAll('select[data-pick]'), function (sel) {
      sel.onchange = function () { S.pick[sel.getAttribute('data-cls')][sel.getAttribute('data-pick')] = sel.value; redrawClass(sel.getAttribute('data-cls')); };
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-fill]'), function (b) {
      b.onclick = function () {
        var cid = b.getAttribute('data-fill'), v = b.getAttribute('data-v');
        S.moves[cid].students.forEach(function (s) { if (!s.decision) S.pick[cid][s.studentId] = v; });
        redrawClass(cid);
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-save]'), function (b) {
      b.onclick = function () { saveClass(b.getAttribute('data-save'), b); };
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-undo]'), function (b) {
      b.onclick = function () { undoOne(b.getAttribute('data-cls'), b.getAttribute('data-undo')); };
    });
  }

  function decisionsOf(classId, only) {
    var M = S.moves[classId];
    return M.students.filter(function (s) { return only ? only(s) : isDirty(classId, s); }).map(function (s) {
      var v = S.pick[classId][s.studentId];
      return v === 'repeat' ? { studentId: s.studentId, outcome: 'repeat' } : { studentId: s.studentId, outcome: 'promoted', toClassId: v };
    });
  }

  function afterSave(classId, j) {
    var sk = (j.data && j.data.skipped) || [];
    toast(j.message + (sk.length ? ' - ' + sk.map(function (x) { return x.name + ' ' + x.reason; }).join('; ') : ''), sk.length ? 'error' : null);
    return Promise.all([loadSummary(), req('GET', API).then(function (x) { S.info = x.data; }), classId ? loadMoves(classId) : null]).then(function () {
      renderBanners(); renderStep3(); renderStep4();
    });
  }

  function saveClass(classId, btn) {
    var decisions = decisionsOf(classId);
    if (!decisions.length) return;
    btn.disabled = true;
    withCode(function (code) { return req('POST', API + '/moves', body({ decisions: decisions }, code)); })
      .then(function (j) { return afterSave(classId, j); })
      .catch(function (e) { btn.disabled = false; toast(e.message, 'error'); });
  }

  function promoteAll(classId, toClassId, btn) {
    btn.disabled = true;
    loadMoves(classId).then(function (M) {
      var decisions = M.students.filter(function (s) { return !s.decision; })
        .map(function (s) { return { studentId: s.studentId, outcome: 'promoted', toClassId: toClassId }; });
      if (!decisions.length) { toast('Everyone is promoted already'); return afterSave(classId, { message: 'Done', data: {} }); }
      return withCode(function (code) { return req('POST', API + '/moves', body({ decisions: decisions }, code)); })
        .then(function (j) { return afterSave(classId, j); });
    }).catch(function (e) { btn.disabled = false; toast(e.message, 'error'); });
  }

  function undoOne(classId, sid) {
    var s = S.moves[classId].students.filter(function (x) { return x.studentId === sid; })[0];
    if (!window.confirm('Undo the promotion of ' + (s ? s.name : 'this student') + '? ' + (S.info.pair.switched ? 'The student goes back to ' + S.moves[classId].class.className + '.' : ''))) return;
    withCode(function (code) { return req('POST', API + '/moves/undo', body({ studentIds: [sid] }, code)); })
      .then(function (j) { return afterSave(classId, j); })
      .catch(function (e) { toast(e.message, 'error'); });
  }

  /* new admissions: students added for the next session only (before the switch) */
  function renderAdm() {
    var A = S.admissions, P = S.info.pair;
    if (P.switched) {
      $('step-adm').innerHTML = stepHead(4, 'New admissions', false) + '<div class="sub">' + esc(label(P.to)) + ' is the current session: add new students as usual in Part 1 &rarr; Students.</div>';
      return;
    }
    $('step-adm').innerHTML = stepHead(4, 'New admissions for ' + label(P.to), false) + (A ? admissionsHtml() : '<div class="sub">Could not load the new admissions.</div>');
    wireAdmissions();
  }
  function refreshAdm() {
    return Promise.all([loadAdmissions(), loadSummary()]).then(function () { renderStep3(); renderAdm(); });
  }
  function admissionsHtml() {
    var A = S.admissions, P = S.info.pair;
    var marked = A.marked || [], cand = A.candidates || [];
    return '<div class="sub">New students who start in ' + esc(label(P.to)) + '. Add them with the button below: that page is only for ' + esc(P.to) + '. ' +
        'They ' + (showFees() ? 'pay no ' + esc(P.from) + ' fees, ' : '') + 'are not shown anywhere in ' + esc(P.from) + ', and appear in the list below by themselves.</div>' +
      '<div class="row" style="margin:8px 0 12px"><a class="btn sec sm" href="part1-basic-info.html?new=next#students" style="text-decoration:none">+ Add a new admission</a></div>' +
      '<div class="k" style="font-weight:800;margin-bottom:6px">New admissions for ' + esc(label(P.to)) + ' (' + marked.length + ')</div>' +
      (marked.length ? '<div class="tbl-wrap" style="margin-bottom:10px"><table><thead><tr><th>Student</th><th>Class in ' + esc(P.to) + '</th><th></th></tr></thead><tbody>' +
        marked.map(function (s) {
          return '<tr><td style="font-weight:800">' + esc(s.name) + '<div class="muted">S/O ' + esc(s.fatherName || '-') + '</div></td><td>' + esc(s.className || '-') + ' <span class="tag t-new">' + esc(P.to) + ' only</span></td>' +
            '<td><button type="button" class="linkish" style="color:#dc2626" data-deladm="' + s.studentId + '" data-name="' + esc(s.name) + '">Delete</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="muted" style="margin-bottom:10px">None yet.</div>') +
      (cand.length ? '<details class="adm"><summary>Added a new admission as a ' + esc(P.from) + ' student by mistake?</summary><div class="muted" style="margin:6px 0">Students added in the last 4 months' + (showFees() ? ' who paid nothing for ' + esc(P.from) : '') + ' - tick and move them to ' + esc(P.to) + ':</div>' +
        '<div class="tbl-wrap"><table><tbody>' + cand.map(function (s) {
          return '<tr><td style="width:30px"><input type="checkbox" data-adm="' + s.studentId + '"' + (S.admPick[s.studentId] ? ' checked' : '') + '></td><td style="font-weight:800">' + esc(s.name) +
            '<div class="muted">S/O ' + esc(s.fatherName || '-') + '</div></td><td>' + esc(s.className || '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="row" style="margin-top:8px"><button type="button" class="btn sm" id="adm-save">Mark as ' + esc(P.to) + ' only</button></div></details>'
        : '');
  }
  function wireAdmissions() {
    var root = $('step-adm');
    Array.prototype.forEach.call(root.querySelectorAll('[data-adm]'), function (c) {
      c.onchange = function () { S.admPick[c.getAttribute('data-adm')] = c.checked; };
    });
    if ($('adm-save')) $('adm-save').onclick = function () {
      var ids = Object.keys(S.admPick).filter(function (k) { return S.admPick[k]; });
      if (!ids.length) { toast('Tick the students first', 'error'); return; }
      req('POST', API + '/admissions', { studentIds: ids }).then(function (j) {
        S.admPick = {};
        toast(j.message);
        return refreshAdm();
      }).catch(function (e) { toast(e.message, 'error'); });
    };
    // a new admission who does not come (or was added by mistake) is deleted - with the owner's code
    Array.prototype.forEach.call(root.querySelectorAll('[data-deladm]'), function (b) {
      b.onclick = function () {
        var sid = b.getAttribute('data-deladm'), name = b.getAttribute('data-name') || 'this student';
        if (!window.confirm('Delete ' + name + '? The student is removed completely' + (showFees() ? ' (only possible while no fee has been paid)' : '') + '.')) return;
        var STU = API.replace(/\/sessions$/, '/students');
        withCode(function (code) { return req('DELETE', STU + '/' + sid, body({}, code)); }).then(function (j) {
          toast(j.message || 'Deleted');
          return refreshAdm();
        }).catch(function (e) { toast(e.message, 'error'); });
      };
    });
  }

  /* ───────────────────────── 4. switch ───────────────────────── */

  function renderStep4() {
    var I = S.info, P = I.pair;
    var h;
    if (!P.created) {
      h = stepHead(switchStep(), 'Switch the school to ' + label(P.to), false) + '<div class="sub">Create ' + esc(P.to) + ' first.</div>';
    } else if (!P.switched) {
      h = stepHead(switchStep(), 'Switch the school to ' + label(P.to), false) +
        '<div class="sub">When you switch, ' + esc(label(P.to)) + ' becomes the current session for the whole school (website and parent app):</div>' +
        '<ul class="sub" style="margin-left:18px">' +
        '<li>promoted students move to their new class everywhere;</li>' +
        '<li>students not promoted stay in ' + esc(P.from) + ' (' + I.counts.notPromoted + ' now) &mdash; promote them later, or make them inactive;</li>' +
        (showFees() ? '<li>unpaid ' + esc(P.from) + ' fees show as old dues and can still be collected (parents can be told in the app).</li>' : '') + '</ul>' +
        '<div class="sub">The owner\'s security code is asked every time. You can switch back if needed.</div>' +
        '<button type="button" class="btn big" id="s4-go"' + (I.protectionEnabled ? '' : ' disabled') + '>Switch to ' + esc(P.to) + '</button>' +
        (I.protectionEnabled ? '' : ' <span class="muted">Set the security code first (Dashboard).</span>');
    } else {
      var ls = I.lastSwitch;
      h = stepHead(switchStep(), label(P.to) + ' is the current session', true) +
        '<div class="ok-line">&#10003; Switched to ' + esc(P.to) + (ls && ls.to === P.to ? ' on ' + esc(day(ls.at)) + (ls.by ? ' by ' + esc(ls.by) : '') : '') + '.</div>' +
        '<div class="sub" style="margin:8px 0 10px">Switched by mistake? Going back changes every student back to their ' + esc(P.from) + ' class. Nothing is deleted.</div>' +
        '<button type="button" class="btn sec" id="s4-back"' + (I.protectionEnabled ? '' : ' disabled') + '>Switch back to ' + esc(P.from) + '</button>';
    }
    $('step4').innerHTML = h;
    if ($('s4-go')) $('s4-go').onclick = function () { HSSession.openSwitch(P.to); };
    if ($('s4-back')) $('s4-back').onclick = function () { HSSession.openSwitch(P.from); };
  }

  /* ───────────────────────── start ───────────────────────── */

  if (typeof checkAuth === 'function' && !checkAuth()) return;
  HSSession.mount($('hdr-session'));
  load();
})();
