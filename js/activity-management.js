// js/activity-management.js — Activity Management: prizes, certificates, TC, CC, register.
// Server: /api/activity (controllers/activityController.js). Printing builds the pages in #print-area.
(function () {
  'use strict';

  var API = (typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '') + '/activity';
  var S = { meta: null, students: {}, picks: { p: {}, c: {} }, code: null, codeAt: 0, design: { cert: 'classic', tc: 'classic', cc: 'classic' } };
  var DESIGN_NAMES = { cert: { classic: 'Classic gold', modern: 'Modern blue', royal: 'Royal maroon' }, doc: { classic: 'Classic', modern: 'Modern', formal: 'Formal' } };
  try { ['cert', 'tc', 'cc'].forEach(function (g) { var v = localStorage.getItem('actDesign_' + g); if (v) S.design[g] = v; }); } catch (e) { /* */ }
  function setDesign(g, v) { S.design[g] = v; try { localStorage.setItem('actDesign_' + g, v); } catch (e) { /* */ } }
  var $ = function (id) { return document.getElementById(id); };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var KIND = { prize: 'Prize', merit: 'Merit', participation: 'Participation' };
  var TYPE = { prize: 'Prize', merit: 'Merit', participation: 'Participation', tc: 'TC', cc: 'CC' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function day(d) { if (!d) return ''; var x = new Date(d); if (isNaN(x)) return String(d); return x.getDate() + ' ' + MONTHS[x.getMonth()] + ' ' + x.getFullYear(); }
  function iso(d) { if (!d) return ''; var x = new Date(d); if (isNaN(x)) return ''; var o = new Date(x.getTime() - x.getTimezoneOffset() * 60000); return o.toISOString().slice(0, 10); }
  function today() { return iso(new Date()); }
  function toast(msg, err) {
    var t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, err ? 5000 : 3000);
  }

  function req(method, url, body) {
    var token = (typeof getAuthToken === 'function') ? getAuthToken() : localStorage.getItem('token');
    return fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || j.success === false) { var e = new Error(j.message || ('Request failed (' + r.status + ')')); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    });
  }

  // owner's security code (deletes / cancels): asked once, kept 15 minutes
  function askCode(wrong) {
    return new Promise(function (resolve) {
      var bg = document.createElement('div'); bg.className = 'modal-bg';
      bg.innerHTML = '<div class="modal"><h3>&#128274; Security code</h3><div class="sub">' + (wrong ? '<b style="color:#dc2626">Wrong code.</b> ' : '') +
        'Enter the owner\'s security code.</div><input type="password" id="ac-code" autocomplete="off" inputmode="numeric">' +
        '<div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" class="btn sec sm" id="ac-cancel">Cancel</button><button type="button" class="btn sm" id="ac-ok">OK</button></div></div>';
      document.body.appendChild(bg);
      var inp = bg.querySelector('#ac-code'); inp.focus();
      function done(v) { bg.remove(); resolve(v); }
      bg.querySelector('#ac-cancel').onclick = function () { done(null); };
      bg.querySelector('#ac-ok').onclick = function () { done(inp.value.trim() || null); };
      inp.onkeydown = function (e) { if (e.key === 'Enter') done(inp.value.trim() || null); };
    });
  }
  function withCode(call) {
    var cached = S.code && Date.now() - S.codeAt < 15 * 60000 ? S.code : null;
    function attempt(code, wrong, left) {
      return call(code).then(function (r) { if (code) { S.code = code; S.codeAt = Date.now(); } return r; })
        .catch(function (e) {
          var m = e && e.message;
          if ((m !== 'DELETE_CODE_REQUIRED' && m !== 'Incorrect code') || left <= 0) throw e;
          S.code = null;
          return askCode(m === 'Incorrect code').then(function (c) { if (!c) throw new Error('Cancelled'); return attempt(c, true, left - 1); });
        });
    }
    return attempt(cached, false, 3);
  }

  /* ───────────────────────── loading ───────────────────────── */

  function classOptions(sel, withAll) {
    var cls = (S.meta && S.meta.classes) || [];
    sel.innerHTML = (withAll ? '<option value="">All classes</option>' : '<option value="">Choose a class</option>') +
      cls.map(function (c) { return '<option value="' + c._id + '">' + esc(c.className) + '</option>'; }).join('');
  }
  function loadStudents(classId, inactive) {
    var key = classId + (inactive ? ':all' : '');
    if (S.students[key]) return Promise.resolve(S.students[key]);
    return req('GET', API + '/students?classId=' + encodeURIComponent(classId) + (inactive ? '&inactive=1' : '')).then(function (j) { S.students[key] = j.data; return j.data; });
  }

  // checkbox list of a class's students (prizes, certificates)
  function renderPicks(box, list, pickKey, countEl) {
    var P = S.picks[pickKey] = {};
    if (!list.length) { box.innerHTML = '<div class="empty">No students in this class.</div>'; countEl.textContent = ''; return; }
    box.innerHTML = '<label class="pick" style="background:#fff;font-weight:800;text-transform:none;letter-spacing:0;font-size:13px;color:var(--text)"><input type="checkbox" data-all> Select all (' + list.length + ')</label>' +
      list.map(function (s) {
        return '<label class="pick" style="text-transform:none;letter-spacing:0;font-size:14px;color:var(--text);font-weight:600"><input type="checkbox" data-sid="' + s.studentId + '"> <span>' + esc(s.name) +
          ' <span class="m">S/O ' + esc(s.fatherName || '-') + (s.rollNo ? ' · Roll ' + esc(s.rollNo) : '') + '</span></span></label>';
      }).join('');
    function count() { var n = Object.keys(P).filter(function (k) { return P[k]; }).length; countEl.textContent = n ? n + ' selected' : ''; }
    box.querySelector('[data-all]').onchange = function (e) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-sid]'), function (c) { c.checked = e.target.checked; P[c.getAttribute('data-sid')] = e.target.checked; });
      count();
    };
    Array.prototype.forEach.call(box.querySelectorAll('[data-sid]'), function (c) { c.onchange = function () { P[c.getAttribute('data-sid')] = c.checked; count(); }; });
    count();
  }
  function picked(key) { var P = S.picks[key] || {}; return Object.keys(P).filter(function (k) { return P[k]; }); }

  /* ───────────────────────── prizes ───────────────────────── */

  function onPrizeClass() {
    var cid = $('p-class').value;
    if (!cid) { S.picks.p = {}; $('p-students').innerHTML = '<div class="empty">Choose a class</div>'; $('p-count').textContent = ''; return; }
    $('p-students').innerHTML = '<div class="empty">Loading…</div>';
    S.picks.p = {};
    // only the class chosen now may fill the list, not a slow answer for the class before
    loadStudents(cid).then(function (list) { if ($('p-class').value === cid) renderPicks($('p-students'), list, 'p', $('p-count')); })
      .catch(function (e) { if ($('p-class').value === cid) $('p-students').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  function savePrize() {
    var ids = picked('p');
    var body = { studentIds: ids, kind: $('p-kind').value, event: $('p-event').value.trim(), position: $('p-pos').value, level: $('p-level').value, date: $('p-date').value, note: $('p-note').value.trim() };
    if (!ids.length) { toast('Tick the students first', true); return; }
    if (!body.event) { toast('Enter the event / activity', true); return; }
    var b = $('p-save'); b.disabled = true;
    req('POST', API + '/achievements', body).then(function (j) {
      toast(j.message);
      $('p-event').value = ''; $('p-note').value = '';
      onPrizeClass();
      return loadPrizes();
    }).catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  }
  function loadPrizes() {
    var cid = $('p-filter').value;
    $('p-list-title').textContent = 'Prizes & achievements — ' + (S.meta ? S.meta.sessionLabel : '');
    return req('GET', API + '/achievements' + (cid ? '?classId=' + encodeURIComponent(cid) : '')).then(function (j) {
      if ($('p-filter').value !== cid) return;
      var rows = j.data;
      if (!rows.length) { $('p-list').innerHTML = '<div class="empty">Nothing saved yet.</div>'; return; }
      $('p-list').innerHTML = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Student</th><th>Event</th><th>Result</th><th>Date</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td><b>' + esc(r.studentName) + '</b><div class="muted">' + esc(r.className) + (r.fatherName ? ' · S/O ' + esc(r.fatherName) : '') + '</div></td>' +
            '<td>' + esc(r.event) + (r.level ? '<div class="muted">' + esc(r.level) + ' level</div>' : '') + (r.note ? '<div class="muted">' + esc(r.note) + '</div>' : '') + '</td>' +
            '<td><span class="tag t-' + r.kind + '">' + KIND[r.kind] + '</span>' + (r.position ? ' <b>' + esc(r.position) + '</b>' : '') + '</td>' +
            '<td style="white-space:nowrap">' + day(r.date) + '</td>' +
            '<td style="white-space:nowrap;text-align:right">' +
            (r.certificate ? '<button type="button" class="btn sec sm" data-reprint="' + r.certificate._id + '" title="' + esc(r.certificate.serialNo) + '">Reprint certificate</button>'
              : '<button type="button" class="btn sm" data-cert="' + r._id + '" data-kind="' + r.kind + '">Certificate</button>') +
            ' <button type="button" class="btn red sm" data-del="' + r._id + '">Delete</button></td></tr>';
        }).join('') + '</tbody></table></div>';
      Array.prototype.forEach.call($('p-list').querySelectorAll('[data-cert]'), function (b) {
        b.onclick = function () {
          b.disabled = true;
          req('POST', API + '/certificates', { type: b.getAttribute('data-kind'), achievementId: b.getAttribute('data-cert'), details: { design: S.design.cert } })
            .then(function (j) { toast(j.message); printDocs(j.data); return loadPrizes(); })
            .catch(function (e) { b.disabled = false; toast(e.message, true); });
        };
      });
      Array.prototype.forEach.call($('p-list').querySelectorAll('[data-reprint]'), function (b) { b.onclick = function () { reprint(b.getAttribute('data-reprint')); }; });
      Array.prototype.forEach.call($('p-list').querySelectorAll('[data-del]'), function (b) {
        b.onclick = function () {
          if (!window.confirm('Delete this prize / achievement? (A certificate already printed stays in the Register.)')) return;
          withCode(function (code) { return req('DELETE', API + '/achievements/' + b.getAttribute('data-del'), code ? { deleteCode: code } : {}); })
            .then(function (j) { toast(j.message); return loadPrizes(); })
            .catch(function (e) { if (e.message !== 'Cancelled') toast(e.message, true); });
        };
      });
    }).catch(function (e) { $('p-list').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }

  /* ───────────────────────── certificates ───────────────────────── */

  function onCertClass() {
    var cid = $('c-class').value;
    if (!cid) { S.picks.c = {}; $('c-students').innerHTML = '<div class="empty">Choose a class</div>'; $('c-count').textContent = ''; return; }
    $('c-students').innerHTML = '<div class="empty">Loading…</div>';
    S.picks.c = {};
    loadStudents(cid).then(function (list) { if ($('c-class').value === cid) renderPicks($('c-students'), list, 'c', $('c-count')); })
      .catch(function (e) { if ($('c-class').value === cid) $('c-students').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  function issueCerts() {
    var ids = picked('c'), type = $('c-type').value;
    var details = { event: $('c-event').value.trim(), position: type === 'participation' ? '' : $('c-pos').value, level: $('c-level').value, date: $('c-date').value, text: $('c-text').value.trim(), design: S.design.cert };
    if (!ids.length) { toast('Tick the students first', true); return; }
    if (!details.event) { toast('Enter the event / activity', true); return; }
    var b = $('c-go'); b.disabled = true;
    req('POST', API + '/certificates', { type: type, studentIds: ids, details: details })
      .then(function (j) { toast(j.message); printDocs(j.data); })
      .catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  }

  /* ───────────────────────── TC / CC ───────────────────────── */

  function studentSelect(pre) {
    var cid = $(pre + '-class').value, inactive = $(pre + '-inactive').checked;
    $(pre + '-form').hidden = true;
    if (!cid) { $(pre + '-student').innerHTML = '<option value="">Choose a class first</option>'; return; }
    $(pre + '-student').innerHTML = '<option value="">Loading…</option>';
    loadStudents(cid, inactive).then(function (list) {
      if ($(pre + '-class').value !== cid || $(pre + '-inactive').checked !== inactive) return;
      $(pre + '-student').innerHTML = '<option value="">Choose the student</option>' + list.map(function (s) {
        return '<option value="' + s.studentId + '">' + esc(s.name) + ' (S/O ' + esc(s.fatherName || '-') + ')' + (s.isActive ? '' : ' — left') + '</option>';
      }).join('');
    }).catch(function (e) { toast(e.message, true); });
  }
  function currentStudent(pre) {
    var cid = $(pre + '-class').value, key = cid + ($(pre + '-inactive').checked ? ':all' : ''), sid = $(pre + '-student').value;
    return (S.students[key] || []).filter(function (s) { return s.studentId === sid; })[0] || null;
  }
  function fillTC() {
    var s = currentStudent('t');
    $('t-form').hidden = !s;
    if (!s) return;
    $('t-name').value = s.name; $('t-father').value = s.fatherName; $('t-mother').value = s.motherName;
    $('t-dob').value = iso(s.dateOfBirth); $('t-adno').value = s.admissionNo; $('t-admitted').value = iso(s.admittedOn);
    $('t-classname').value = s.className; $('t-leaving').value = today();
    ['t-exam', 't-result', 't-promoted', 't-fees', 't-reason', 't-remarks'].forEach(function (id) { $(id).value = ''; });
    $('t-conduct').value = 'Good';
  }
  function fillCC() {
    var s = currentStudent('k');
    $('k-form').hidden = !s;
    if (!s) return;
    $('k-name').value = s.name; $('k-father').value = s.fatherName; $('k-classname').value = s.className; $('k-adno').value = s.admissionNo;
    $('k-period').value = S.meta ? S.meta.sessionLabel : ''; $('k-conduct').value = 'Good'; $('k-remarks').value = '';
  }
  function issueTC(again) {
    var s = currentStudent('t'); if (!s) return;
    var details = {
      name: $('t-name').value, fatherName: $('t-father').value, motherName: $('t-mother').value, dateOfBirth: $('t-dob').value,
      admissionNo: $('t-adno').value, admittedOn: $('t-admitted').value, className: $('t-classname').value, lastExam: $('t-exam').value,
      result: $('t-result').value, promotedTo: $('t-promoted').value, feesPaidUpTo: $('t-fees').value, leavingDate: $('t-leaving').value,
      reason: $('t-reason').value, conduct: $('t-conduct').value, remarks: $('t-remarks').value, design: S.design.tc,
    };
    var dues = (window.HSDues && !again) ? HSDues.confirmBefore([s.studentId], 'issue the TC') : Promise.resolve(true);
    dues.then(function (go) {
      if (!go) return;
      var b = $('t-go'); b.disabled = true;
      return req('POST', API + '/certificates', { type: 'tc', studentId: s.studentId, details: details, again: !!again })
        .then(function (j) { toast(j.message); printDocs(j.data); })
        .catch(function (e) {
          if (e.body && e.body.code === 'TC_EXISTS') {
            var x = e.body.existing;
            if (window.confirm(e.message + '\n\nOK = issue a DUPLICATE TC (new number, marked "Duplicate")\nCancel = reprint ' + x.serialNo)) issueTC(true);
            else reprint(x._id);
            return;
          }
          toast(e.message, true);
        }).then(function () { b.disabled = false; });
    });
  }
  function issueCC() {
    var s = currentStudent('k'); if (!s) return;
    var details = { name: $('k-name').value, fatherName: $('k-father').value, className: $('k-classname').value, admissionNo: $('k-adno').value,
      period: $('k-period').value, conduct: $('k-conduct').value, remarks: $('k-remarks').value, design: S.design.cc };
    var b = $('k-go'); b.disabled = true;
    req('POST', API + '/certificates', { type: 'cc', studentId: s.studentId, details: details })
      .then(function (j) { toast(j.message); printDocs(j.data); })
      .catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  }

  /* ───────────────────────── register ───────────────────────── */

  var searchTimer = null;
  function loadRegister() {
    var q = [];
    if ($('r-type').value) q.push('type=' + $('r-type').value);
    if ($('r-search').value.trim()) q.push('search=' + encodeURIComponent($('r-search').value.trim()));
    var mine = S.regNo = (S.regNo || 0) + 1;      // typing a search: only the last one may fill the list
    return req('GET', API + '/certificates' + (q.length ? '?' + q.join('&') : '')).then(function (j) {
      if (mine !== S.regNo) return;
      var rows = j.data;
      if (!rows.length) { $('r-list').innerHTML = '<div class="empty">Nothing issued yet.</div>'; return; }
      $('r-list').innerHTML = '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Certificate</th><th>Student</th><th>Issued</th><th></th></tr></thead><tbody>' +
        rows.map(function (c) {
          var d = c.details || {};
          var x = c.status === 'cancelled';
          return '<tr' + (x ? ' style="opacity:.6"' : '') + '><td style="white-space:nowrap"><b>' + esc(c.serialNo) + '</b></td>' +
            '<td><span class="tag t-' + c.type + '">' + TYPE[c.type] + '</span>' + (d.duplicate ? ' <span class="tag t-x">Duplicate</span>' : '') +
            (x ? ' <span class="tag t-x">Cancelled</span><div class="muted">' + esc(c.cancelReason || '') + '</div>' : '') +
            (d.event ? '<div class="muted">' + esc(d.event) + (d.position ? ' · ' + esc(d.position) : '') + '</div>' : '') + '</td>' +
            '<td><b>' + esc(d.name) + '</b><div class="muted">' + esc(d.className || '') + (d.fatherName ? ' · S/O ' + esc(d.fatherName) : '') + '</div></td>' +
            '<td style="white-space:nowrap">' + day(c.issuedAt) + '<div class="muted">' + esc(c.issuedBy || '') + '</div></td>' +
            '<td style="white-space:nowrap;text-align:right"><button type="button" class="btn sec sm" data-print="' + c._id + '">Print</button>' +
            (x ? '' : ' <button type="button" class="btn red sm" data-cancel="' + c._id + '" data-no="' + esc(c.serialNo) + '">Cancel</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      Array.prototype.forEach.call($('r-list').querySelectorAll('[data-print]'), function (b) { b.onclick = function () { reprint(b.getAttribute('data-print')); }; });
      Array.prototype.forEach.call($('r-list').querySelectorAll('[data-cancel]'), function (b) {
        b.onclick = function () {
          var reason = window.prompt('Cancel ' + b.getAttribute('data-no') + '? Why (e.g. wrong details)?', '');
          if (reason === null) return;
          withCode(function (code) { var o = { reason: reason }; if (code) o.deleteCode = code; return req('POST', API + '/certificates/' + b.getAttribute('data-cancel') + '/cancel', o); })
            .then(function (j) { toast(j.message); return loadRegister(); })
            .catch(function (e) { if (e.message !== 'Cancelled') toast(e.message, true); });
        };
      });
    }).catch(function (e) { $('r-list').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  function reprint(id) {
    req('GET', API + '/certificates/' + id).then(function (j) { printDocs([j.data]); }).catch(function (e) { toast(e.message, true); });
  }

  /* ───────────────────────── printing ───────────────────────── */

  // header: the details saved on the certificate when it was issued, else today's school details
  function schoolHead(c) {
    var I = (c && c.details && c.details.school) || (S.meta && S.meta.institution) || {};
    var line2 = [I.phone ? 'Ph: ' + I.phone : '', I.email, I.website].filter(Boolean).join(' · ');
    return { name: I.name || '', addr: I.address || '', addr2: line2, affiliation: I.affiliation || '', logo: I.logo };
  }
  function signsOf(c, group) {
    var sv = c && c.details && Array.isArray(c.details.signs) ? c.details.signs : null;
    var base = (S.meta && S.meta.signs && S.meta.signs[group]) || { cert: ['Class Teacher', 'Principal'], tc: ['Prepared by', 'Checked by', 'Principal'], cc: ['Class Teacher', 'Principal'] }[group];
    return base.map(function (d, i) { return sv && sv[i] != null ? sv[i] : d; });
  }
  function addrHtml(H) {
    return (H.affiliation ? '<div class="addr" style="font-weight:700">' + esc(H.affiliation) + '</div>' : '') +
      (H.addr ? '<div class="addr">' + esc(H.addr) + '</div>' : '') + (H.addr2 ? '<div class="addr">' + esc(H.addr2) + '</div>' : '');
  }
  var TITLES = { merit: 'Certificate of Merit', prize: 'Certificate of Achievement', participation: 'Certificate of Participation' };
  var POS_WORD = { '1st': 'FIRST', '2nd': 'SECOND', '3rd': 'THIRD' };
  function certPage(c) {
    var d = c.details || {}, H = schoolHead(c), SG = signsOf(c, 'cert');
    var pos = d.position ? (POS_WORD[d.position] ? '<b>' + POS_WORD[d.position] + '</b> position' : '<b>' + esc(d.position) + '</b>') : '';
    var where = '<b>' + esc(d.event) + '</b>' + (d.level ? ' (' + esc(d.level) + ' level)' : '') + (d.date ? ' held on <b>' + day(d.date) + '</b>' : '');
    var line = c.type === 'participation' ? 'has participated in ' + where
      : c.type === 'prize' ? 'has secured ' + (pos || 'a prize') + ' in ' + where
        : 'is awarded this certificate of merit ' + (pos ? 'for securing ' + pos + ' ' : '') + 'in ' + where;
    return '<div class="pg cert d-' + esc(d.design || 'classic') + '"><div class="fr"><span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span><div class="in">' +
      (H.logo ? '<img class="logo" src="' + esc(H.logo) + '" alt="">' : '') +
      '<div class="school">' + esc(H.name) + '</div>' + addrHtml(H) +
      '<div class="title">' + TITLES[c.type] + '</div><div class="ribbon">Session ' + esc(d.session || '') + '</div>' +
      '<div class="intro">This is to certify that</div><div class="name">' + esc(d.name) + '</div>' +
      '<div class="meta">S/O / D/O <b>' + esc(d.fatherName || '-') + '</b>' + (d.className ? ' &nbsp;·&nbsp; Class <b>' + esc(d.className) + '</b>' : '') + '</div>' +
      '<div class="body">' + line + '.' + (d.text ? '<br>' + esc(d.text) : '') + '</div>' +
      '<div class="foot"><div class="sig">' + esc(SG[0]) + '</div><div class="serial">Certificate No. ' + esc(c.serialNo) + '<br>Issued on ' + day(c.issuedAt) + '</div><div class="sig">' + esc(SG[1]) + '</div></div>' +
      '</div><div class="seal">&#9733;</div>' + (c.status === 'cancelled' ? '<div class="wm">CANCELLED</div>' : '') + '</div></div>';
  }
  function initials(n) { return String(n || '').split(/\s+/).filter(Boolean).slice(0, 3).map(function (w) { return w[0].toUpperCase(); }).join(''); }
  function docHead(title, c) {
    var H = schoolHead(c);
    return '<div class="head">' + (H.logo ? '<img src="' + esc(H.logo) + '" alt="">' : '') + '<div class="s"><div class="school">' + esc(H.name) + '</div>' + addrHtml(H) + '</div>' +
      (H.logo ? '<div style="width:22mm"></div>' : '') + '</div><div class="dtitle">' + title + '</div>';
  }
  function tcPage(c) {
    var d = c.details || {}, SG = signsOf(c, 'tc');
    var rows = [
      ['Name of the student', d.name], ["Father's name", d.fatherName], ["Mother's name", d.motherName],
      ['Date of birth', day(d.dateOfBirth)], ['Admission number', d.admissionNo], ['Date of admission', day(d.admittedOn)],
      ['Class in which the student last studied', d.className], ['Last examination taken and result', [d.lastExam, d.result].filter(Boolean).join(' — ')],
      ['Whether qualified for promotion to higher class', d.promotedTo], ['Fees paid up to', d.feesPaidUpTo],
      ['Date of leaving the school', day(d.leavingDate)], ['Reason for leaving', d.reason], ['General conduct', d.conduct], ['Any other remarks', d.remarks],
    ];
    return '<div class="pg doc d-' + esc(d.design || 'classic') + '"><div class="fr"><div class="cont"><div class="crest">' + esc(initials(schoolHead(c).name)) + '</div>' + docHead('TRANSFER CERTIFICATE' + (d.duplicate ? ' (DUPLICATE)' : ''), c) +
      '<div class="nos"><span>TC No.: <b>' + esc(c.serialNo) + '</b></span><span>Admission No.: <b>' + esc(d.admissionNo || '-') + '</b></span></div>' +
      '<table>' + rows.map(function (r, i) { return '<tr><td class="n">' + (i + 1) + '.</td><td class="k">' + r[0] + '</td><td class="v">' + esc(r[1] || '—') + '</td></tr>'; }).join('') + '</table>' +
      '<div class="date">Date of issue: <b>' + day(c.issuedAt) + '</b></div></div>' +
      '<div class="signs"><div>' + esc(SG[0]) + '</div><div>' + esc(SG[1]) + '</div><div>' + esc(SG[2]) + '<br><span style="font-weight:500;font-size:9pt">(with seal)</span></div></div>' +
      (c.status === 'cancelled' ? '<div class="wm">CANCELLED</div>' : d.duplicate ? '<div class="wm" style="color:rgba(30,41,59,.08)">DUPLICATE</div>' : '') + '</div></div>';
  }
  function ccPage(c) {
    var d = c.details || {}, H = schoolHead(c), SG = signsOf(c, 'cc');
    return '<div class="pg doc d-' + esc(d.design || 'classic') + '"><div class="fr"><div class="cont"><div class="crest">' + esc(initials(H.name)) + '</div>' + docHead('CHARACTER CERTIFICATE', c) +
      '<div class="nos"><span>CC No.: <b>' + esc(c.serialNo) + '</b></span><span>Admission No.: <b>' + esc(d.admissionNo || '-') + '</b></span></div>' +
      '<div class="para">This is to certify that <b>' + esc(d.name) + '</b>, son / daughter of <b>' + esc(d.fatherName || '-') + '</b>, ' +
      'was a bonafide student of <b>' + esc(H.name) + '</b>' + (d.className ? ' in class <b>' + esc(d.className) + '</b>' : '') + (d.period ? ' during the session <b>' + esc(d.period) + '</b>' : '') + '.</div>' +
      '<div class="para">To the best of our knowledge, the student\'s conduct and character during this period were <b>' + esc(d.conduct || 'Good') + '</b>.' +
      (d.remarks ? ' ' + esc(d.remarks) + '.' : '') + '</div>' +
      '<div class="para">We wish the student every success in life.</div>' +
      '<div class="date">Date of issue: <b>' + day(c.issuedAt) + '</b></div></div>' +
      '<div class="signs"><div>' + esc(SG[0]) + '</div><div style="border:none"></div><div>' + esc(SG[1]) + '<br><span style="font-weight:500;font-size:9pt">(with seal)</span></div></div>' +
      (c.status === 'cancelled' ? '<div class="wm">CANCELLED</div>' : '') + '</div></div>';
  }
  // Long names, addresses or remarks: a TC / CC stays on one page, and the gold seal never covers the text.
  function fit(root) {
    var each = function (sel, f) { Array.prototype.forEach.call(root.querySelectorAll(sel), f); };
    each('.doc', function (g) {
      ['', 'tight', 'tight tighter'].some(function (c) {
        g.classList.remove('tight', 'tighter');
        c.split(' ').forEach(function (x) { if (x) g.classList.add(x); });
        return g.offsetHeight <= 1122;            // A4: 297 mm
      });
    });
    // the seal sits in the middle of the free space between the text and the signatures, smaller if that is narrow
    each('.cert .seal', function (seal) {
      seal.style.cssText = '';
      if (!seal.offsetHeight) return;               // only the royal design has one
      var pg = seal.closest('.cert'), fr = pg.querySelector('.fr');
      var k = pg.getBoundingClientRect().width / pg.offsetWidth;      // the previews are scaled down
      var from = pg.querySelector('.body').getBoundingClientRect().bottom, to = pg.querySelector('.foot').getBoundingClientRect().top;
      var gap = (to - from) / k, size = Math.min(1, (gap - 8) / (seal.offsetHeight + 17));     // 17: its golden ring
      if (size < 0.5) { seal.style.visibility = 'hidden'; return; }
      seal.style.bottom = 'auto';
      seal.style.top = Math.round((from - fr.getBoundingClientRect().top) / k - fr.clientTop + (gap - seal.offsetHeight) / 2) + 'px';
      seal.style.transform = 'translateX(-50%) scale(' + size.toFixed(2) + ')';
    });
  }
  function printDocs(list) {
    if (!list || !list.length) return;
    var landscape = list[0].type !== 'tc' && list[0].type !== 'cc';
    $('print-area').innerHTML = '<style>@page{size:A4 ' + (landscape ? 'landscape' : 'portrait') + ';margin:0}</style>' +
      list.map(function (c) { return c.type === 'tc' ? tcPage(c) : c.type === 'cc' ? ccPage(c) : certPage(c); }).join('');
    var measure = function () {      // laid out outside the screen for a moment, because #print-area only shows on paper
      var A = $('print-area'); A.style.cssText = 'display:block;position:absolute;left:-20000px;top:0;visibility:hidden';
      fit(A); A.style.cssText = '';
    };
    // the print window opens when the logo is really there (at most 5 seconds)
    var imgs = Array.prototype.slice.call($('print-area').querySelectorAll('img'));
    var loaded = Promise.all(imgs.map(function (i) { return i.complete ? null : new Promise(function (ok) { i.onload = i.onerror = ok; }); }));
    var fonts = document.fonts && document.fonts.ready;
    Promise.race([Promise.all([loaded, fonts]), new Promise(function (ok) { setTimeout(ok, 5000); })])
      .then(function () { measure(); setTimeout(function () { window.print(); }, 150); });
  }
  window.HSActivity = { printDocs: printDocs };   // for checks

  /* design picker: a live mini preview of each design, with sample details */
  function sample(type, design) {
    var label = S.meta ? S.meta.sessionLabel : '';
    var d = { name: 'Aarav Sharma', fatherName: 'Rajesh Sharma', motherName: 'Sunita Sharma', className: '7-A', admissionNo: '1024', session: label,
      dateOfBirth: '2014-05-06', admittedOn: '2020-04-01', leavingDate: new Date(), reason: 'Parents transferred', conduct: 'Very good', period: label,
      lastExam: 'Class 7 annual', result: 'Passed', event: 'Annual Sports Day', position: '1st', level: 'School', date: new Date(), design: design };
    return { type: type, serialNo: (type === 'tc' ? 'TC' : type === 'cc' ? 'CC' : 'CERT') + '/sample/0001', issuedAt: new Date(), status: 'issued', details: d };
  }
  function renderPicker(boxId, group) {
    var box = $(boxId); if (!box) return;
    var isDoc = group !== 'cert', names = DESIGN_NAMES[isDoc ? 'doc' : 'cert'];
    var w = isDoc ? 150 : 230, pw = isDoc ? 794 : 1123, ph = isDoc ? 1123 : 794, k = w / pw;
    box.innerHTML = Object.keys(names).map(function (key) {
      var c = sample(group === 'cert' ? 'prize' : group, key);
      var html = group === 'tc' ? tcPage(c) : group === 'cc' ? ccPage(c) : certPage(c);
      return '<div class="dz' + (S.design[group] === key ? ' on' : '') + '" data-design="' + key + '"><div class="mini" style="width:' + w + 'px;height:' + Math.round(ph * k) + 'px">' +
        '<div style="transform:scale(' + k + ');width:' + pw + 'px">' + html + '</div></div>' + names[key] + '</div>';
    }).join('');
    fit(box);
    Array.prototype.forEach.call(box.querySelectorAll('.dz'), function (el) {
      el.onclick = function () {
        setDesign(group, el.getAttribute('data-design'));
        renderPicker(boxId, group);
        if (group === 'cert') $('p-design').value = S.design.cert;
      };
    });
  }
  /* ───────────────────────── school details tab ───────────────────────── */
  var SET_IDS = { name: 'st-name', address: 'st-address', phone: 'st-phone', email: 'st-email', website: 'st-website', affiliation: 'st-affil' };
  function fillSettings(P) {
    Object.keys(SET_IDS).forEach(function (k) { $(SET_IDS[k]).value = (P.school && P.school[k]) || ''; });
    $('st-logo').checked = !(P.school && P.school.showLogo === false);
    var sg = P.signs || {};
    ['sg-c1', 'sg-c2'].forEach(function (id, i) { $(id).value = (sg.cert || [])[i] || ''; });
    ['sg-t1', 'sg-t2', 'sg-t3'].forEach(function (id, i) { $(id).value = (sg.tc || [])[i] || ''; });
    ['sg-k1', 'sg-k2'].forEach(function (id, i) { $(id).value = (sg.cc || [])[i] || ''; });
    $('st-info').textContent = P.updatedAt ? 'Last saved ' + day(P.updatedAt) + (P.updatedBy ? ' by ' + P.updatedBy : '') : 'Not saved yet: the registered details are used.';
    renderSettingsPreview();
  }
  function settingsForm() {
    var school = {}; Object.keys(SET_IDS).forEach(function (k) { school[k] = $(SET_IDS[k]).value.trim(); });
    school.showLogo = $('st-logo').checked;
    return { school: school, signs: {
      cert: [$('sg-c1').value.trim(), $('sg-c2').value.trim()],
      tc: [$('sg-t1').value.trim(), $('sg-t2').value.trim(), $('sg-t3').value.trim()],
      cc: [$('sg-k1').value.trim(), $('sg-k2').value.trim()] } };
  }
  function renderSettingsPreview() {
    var f = settingsForm(), box = $('st-preview'); if (!box) return;
    var logo = S.meta && S.meta.logoAvailable ? S.meta.logoAvailable : (S.meta && S.meta.institution && S.meta.institution.logo);
    var school = Object.assign({}, f.school, { logo: f.school.showLogo ? logo || null : null });
    var mk = function (type, signs, w, pw, ph, html) {
      var k = w / pw;
      return '<div class="dz on" style="cursor:default"><div class="mini" style="width:' + w + 'px;height:' + Math.round(ph * k) + 'px"><div style="transform:scale(' + k + ');width:' + pw + 'px">' + html + '</div></div>' + type + '</div>';
    };
    var c1 = sample('prize', S.design.cert); c1.details.school = school; c1.details.signs = f.signs.cert;
    var c2 = sample('tc', S.design.tc); c2.details.school = school; c2.details.signs = f.signs.tc;
    var c3 = sample('cc', S.design.cc); c3.details.school = school; c3.details.signs = f.signs.cc;
    box.innerHTML = mk('Certificate', f.signs.cert, 300, 1123, 794, certPage(c1)) + mk('TC', f.signs.tc, 200, 794, 1123, tcPage(c2)) + mk('CC', f.signs.cc, 200, 794, 1123, ccPage(c3));
    fit(box);
  }
  function loadSettings() {
    return req('GET', API + '/settings').then(function (j) { S.settings = j.data; fillSettings(j.data); }).catch(function (e) { toast(e.message, true); });
  }
  function saveSettings() {
    var f = settingsForm();
    if (!f.school.name) { toast('Enter the school name', true); return; }
    var b = $('st-save'); b.disabled = true;
    req('PUT', API + '/settings', f).then(function (j) {
      toast(j.message); S.settings = j.data;
      S.meta.institution = j.data.school; S.meta.signs = j.data.signs;   // new certificates + previews use them now
      fillSettings(j.data); renderPickers();
    }).catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  }

  function renderPickers() { renderPicker('d-cert', 'cert'); renderPicker('d-tc', 'tc'); renderPicker('d-cc', 'cc'); $('p-design').value = S.design.cert; }

  /* ───────────────────────── start ───────────────────────── */

  function showTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.classList.toggle('on', t.getAttribute('data-tab') === name); });
    ['prizes', 'certs', 'tc', 'cc', 'register', 'settings'].forEach(function (n) { $('tab-' + n).hidden = n !== name; });
    fit($('tab-' + name));
    if (name === 'register') loadRegister();
    if (name === 'prizes') loadPrizes();
    if (name === 'settings') loadSettings();
  }

  if (typeof checkAuth === 'function' && !checkAuth()) return;
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.onclick = function () { showTab(t.getAttribute('data-tab')); }; });
  $('p-date').value = today(); $('c-date').value = today();
  $('p-kind').onchange = function () { $('p-pos').disabled = $('p-kind').value === 'participation'; };
  $('c-type').onchange = function () { $('c-pos-wrap').hidden = $('c-type').value === 'participation'; };
  $('p-class').onchange = onPrizeClass; $('p-save').onclick = savePrize; $('p-filter').onchange = loadPrizes;
  $('c-class').onchange = onCertClass; $('c-go').onclick = issueCerts;
  $('t-class').onchange = function () { studentSelect('t'); }; $('t-inactive').onchange = function () { studentSelect('t'); }; $('t-student').onchange = fillTC; $('t-go').onclick = function () { issueTC(false); };
  $('k-class').onchange = function () { studentSelect('k'); }; $('k-inactive').onchange = function () { studentSelect('k'); }; $('k-student').onchange = fillCC; $('k-go').onclick = issueCC;
  $('r-type').onchange = loadRegister;
  $('st-save').onclick = saveSettings;
  $('st-reset').onclick = function () {
    var R = S.settings && S.settings.registered; if (!R) return;
    fillSettings({ school: R, signs: { cert: ['Class Teacher', 'Principal'], tc: ['Prepared by', 'Checked by', 'Principal'], cc: ['Class Teacher', 'Principal'] }, updatedAt: S.settings.updatedAt, updatedBy: S.settings.updatedBy });
    toast('Registered details filled in. Click Save to use them.');
  };
  Array.prototype.forEach.call(document.querySelectorAll('#tab-settings input'), function (el) { el.addEventListener('input', renderSettingsPreview); el.addEventListener('change', renderSettingsPreview); });
  $('p-design').onchange = function () { setDesign('cert', $('p-design').value); renderPicker('d-cert', 'cert'); };
  $('r-search').oninput = function () { clearTimeout(searchTimer); searchTimer = setTimeout(loadRegister, 300); };

  req('GET', API + '/meta').then(function (j) {
    S.meta = j.data;
    $('hdr-session').textContent = 'Session ' + j.data.sessionLabel;
    ['p-class', 'c-class', 't-class', 'k-class'].forEach(function (id) { classOptions($(id), false); });
    classOptions($('p-filter'), true);
    renderPickers();
    // First visit: ask the school to set the details that print on certificates.
    if (!j.data.settingsSaved) { showTab('settings'); toast('First, check the school details that print on certificates, TC and CC, then Save.'); }
    else loadPrizes();
  }).catch(function (e) { toast(e.message, true); });
})();
