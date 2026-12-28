// js/activity-management.js — Activity Management: prizes with their certificates, TC, CC, register.
// Server: /api/activity (controllers/activityController.js). Printing builds the pages in #print-area.
(function () {
  'use strict';

  var API = (typeof API_BASE_URL !== 'undefined' ? API_BASE_URL : '') + '/activity';
  // give: the ticked students (also of other classes): { studentId: { s: student, pos: '1st' } }
  var S = { meta: null, students: {}, give: {}, cls: null, need: false, prizes: [], open: {}, all: false, code: null, codeAt: 0, design: { cert: 'classic', tc: 'classic', cc: 'classic' } };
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
    Array.prototype.forEach.call(document.querySelectorAll('.toast'), function (old) { old.remove(); });      // never two on top of each other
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

  /* ───────────────────────── prizes: the form ───────────────────────── */

  var TOOK_PART = 'Participation';      // always there: a certificate for a student who won nothing
  function positions() { return ((S.meta && S.meta.positions) || ['1st', '2nd', '3rd', 'Special prize', 'Consolation prize']).concat(TOOK_PART); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function chips(on) {
    return positions().map(function (p) { return '<button type="button" class="chip' + (p === on ? ' on' : '') + '" data-pos="' + esc(p) + '" aria-pressed="' + (p === on) + '">' + esc(p) + '</button>'; }).join('');
  }
  function given() { return Object.keys(S.give); }
  function without() { return given().filter(function (id) { return !S.give[id].pos; }); }

  function studentRow(s, withClass) {
    var g = S.give[s.studentId];
    return '<div class="pick' + (g ? ' on' : '') + (g && !g.pos && S.need ? ' need' : '') + '" data-row="' + s.studentId + '"><label><input type="checkbox" data-sid="' + s.studentId + '"' + (g ? ' checked' : '') + '><span>' + esc(s.name) +
      ' <span class="m">' + (withClass ? esc(s.className) + ' · ' : '') + 'S/O ' + esc(s.fatherName || '-') + (s.rollNo ? ' · Roll ' + esc(s.rollNo) : '') + '</span></span></label>' +
      (g ? '<div class="chips" role="group" aria-label="Position of ' + esc(s.name) + '">' + chips(g.pos) + '</div>' : '') + '</div>';
  }
  function renderStudents() {
    var box = $('p-students'), list = S.cls, here = {};
    (list || []).forEach(function (s) { here[s.studentId] = 1; });
    var others = given().filter(function (id) { return !here[id]; });
    box.innerHTML = (others.length ? '<div class="pick other">Already ticked in other classes</div>' + others.map(function (id) { return studentRow(S.give[id].s, true); }).join('') : '') +
      (!list ? '<div class="empty">' + ($('p-class').value ? 'Loading…' : 'Choose a class') + '</div>'
        : !list.length ? '<div class="empty">No students in this class.</div>'
          : '<div class="pick all"><label><input type="checkbox" data-all> Select all (' + list.length + ')</label></div>' + list.map(function (s) { return studentRow(s, false); }).join(''));
    summary();
  }
  /** what is ticked: the "Select all" box, the number, and one tap for everybody who has no position yet */
  function summary() {
    var n = given().length, none = without().length, all = $('p-students').querySelector('[data-all]');
    if (!none) S.need = false;
    if (all) { var t = S.cls.filter(function (s) { return S.give[s.studentId]; }).length; all.checked = t === S.cls.length; all.indeterminate = t > 0 && t < S.cls.length; }
    $('p-count').textContent = n ? plural(n, 'student', 'students') + ' ticked' + (none ? ', ' + none + ' without a position' : '') : '';
    $('p-rest').hidden = none < 2;
    $('p-rest').innerHTML = none < 2 ? '' : '<span>' + none + ' ticked students have no position yet. The same for all of them:</span><div class="chips">' + chips('') + '</div>';
  }
  function redrawRow(id, focus) {
    var el = $('p-students').querySelector('[data-row="' + id + '"]'), s = (S.give[id] || {}).s || (S.cls || []).filter(function (x) { return x.studentId === id; })[0];
    if (!el || !s || !(S.cls || []).some(function (x) { return x.studentId === id; })) { renderStudents(); return; }
    el.outerHTML = studentRow(s, false);
    var again = focus && $('p-students').querySelector('[data-row="' + id + '"] ' + focus); if (again) again.focus();
    summary();
  }
  function onTick(e) {
    var c = e.target, id = c.getAttribute('data-sid');
    if (c.hasAttribute('data-all')) {
      S.cls.forEach(function (s) { if (!c.checked) delete S.give[s.studentId]; else if (!S.give[s.studentId]) S.give[s.studentId] = { s: s, pos: '' }; });
      renderStudents(); return;
    }
    if (!id) return;
    if (c.checked) S.give[id] = { s: S.cls.filter(function (s) { return s.studentId === id; })[0], pos: '' }; else delete S.give[id];
    redrawRow(id, 'input');
  }
  function onChip(e) {
    var b = e.target.closest('[data-pos]'); if (!b) return;
    var pos = b.getAttribute('data-pos'), row = b.closest('[data-row]');
    if (!row) { without().forEach(function (id) { S.give[id].pos = pos; }); renderStudents(); return; }        // the bar "same for all of them"
    var id = row.getAttribute('data-row'); S.give[id].pos = S.give[id].pos === pos ? '' : pos;
    redrawRow(id, '.chip[data-pos="' + (window.CSS && CSS.escape ? CSS.escape(pos) : pos) + '"]');
  }
  function onPrizeClass() {
    var cid = $('p-class').value;
    S.cls = null; renderStudents();
    if (!cid) return;
    // only the class chosen now may fill the list, not a slow answer for the class before
    loadStudents(cid).then(function (list) { if ($('p-class').value === cid) { S.cls = list; renderStudents(); } })
      .catch(function (e) { if ($('p-class').value === cid) $('p-students').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  /* the title: Achievement, Merit, or the school's own ones; the last line of the list makes a new one */
  var OWN = 'own:', NEW = 'new';
  function ownTitle() { var v = $('p-kind').value; return v.indexOf(OWN) === 0 ? v.slice(OWN.length) : ''; }
  function fillTitles(want) {
    var own = S.meta && S.meta.titles;                    // a server from before own titles: only the first two
    $('p-kind').innerHTML = '<option value="prize">' + TITLES.prize + '</option><option value="merit">' + TITLES.merit + '</option>' +
      (own || []).map(function (t) { return '<option value="' + esc(OWN + t) + '">' + esc(t) + '</option>'; }).join('') +
      (own ? '<option value="' + NEW + '">+ Create / remove a title…</option>' : '');
    $('p-kind').value = want; if ($('p-kind').selectedIndex < 0) $('p-kind').value = 'prize';
    S.title = $('p-kind').value;
  }
  function onTitle() {
    if ($('p-kind').value === NEW) { $('p-kind').value = S.title; ownTitles(); return; }
    S.title = $('p-kind').value; look(); renderPicker('d-cert', 'cert');
    try { localStorage.setItem('actTitle', S.title); } catch (e) { /* */ }
  }
  function look() { $('p-look').textContent = $('p-kind').selectedOptions[0].text + ', ' + DESIGN_NAMES.cert[S.design.cert]; }

  function savePrizes(print) {
    var ids = given(), event = $('p-event').value.trim(), none = without(), order = positions();
    if (!ids.length) { toast('Tick the students first', true); return; }
    if (!event) { toast('Enter the event / activity', true); $('p-event').focus(); return; }
    if (none.length) {
      S.need = true; renderStudents();
      var first = $('p-students').querySelector('.need'); if (first) first.scrollIntoView({ block: 'center' });
      toast('Choose a position for ' + (none.length === 1 ? S.give[none[0]].s.name : none.length + ' students'), true); return;
    }
    if (!S.meta || !S.meta.positions) { toast('The server is being updated. Try again in a few minutes.', true); return; }
    ids.sort(function (a, b) { return order.indexOf(S.give[a].pos) - order.indexOf(S.give[b].pos) || S.give[a].s.name.localeCompare(S.give[b].s.name); });
    var body = { event: event, level: $('p-level').value, date: $('p-date').value, kind: ownTitle() ? 'prize' : $('p-kind').value, title: ownTitle(), text: $('p-text').value.trim(), note: $('p-note').value.trim(),
      rows: ids.map(function (id) { return { studentId: id, position: S.give[id].pos }; }) };
    var B = [$('p-save'), $('p-print')]; B.forEach(function (b) { b.disabled = true; });
    req('POST', API + '/achievements', body).then(function (j) {
      toast(j.message);
      S.give = {}; S.need = false; ['p-event', 'p-text', 'p-note', 'p-filter', 'p-find'].forEach(function (id) { $(id).value = ''; });
      renderStudents();
      S.open = {}; S.open[eventKey({ event: event, level: body.level, date: body.date || new Date() })] = true;
      return print ? printPrizes(j.data.ids, 'Saved, but the certificates could not be made: ') : loadPrizes();
    }).catch(function (e) { toast(e.message, true); }).then(function () { B.forEach(function (b) { b.disabled = false; }); });
  }

  /* the school's own positions: "Best actor", "Consolation prize" … */
  function ownPositions() {
    ownList({
      url: '/positions', name: 'Positions', one: 'New position', max: 30, back: 'p-own', keep: 'Prizes already saved keep it.',
      sub: 'Write your own position, for example: Best actor, Consolation prize, Runner-up.',
      fixed: function (p) { return p === TOOK_PART; }, list: positions,
      changed: function (d) {
        S.meta.positions = d.positions;
        given().forEach(function (id) { if (positions().indexOf(S.give[id].pos) < 0) S.give[id].pos = ''; });
        renderStudents();
      },
    });
  }
  /* the school's own certificate titles: a new one is chosen at once */
  function ownTitles() {
    var first = [TITLES.prize, TITLES.merit];
    ownList({
      url: '/titles', name: 'Certificate titles', one: 'New title', max: 45, back: 'p-kind', keep: 'Certificates already saved keep it.',
      sub: 'Write your own title, for example: Certificate of Excellence, Certificate of Appreciation. It is printed for every student you save with it.',
      fixed: function (t) { return first.indexOf(t) >= 0; }, list: function () { return first.concat(S.meta.titles); },
      changed: function (d, added) { S.meta.titles = d.titles; fillTitles(added ? OWN + d.titles[d.titles.length - 1] : S.title); onTitle(); },
    });
  }
  /** a small window with a list of names: add one, remove one (owner's code) */
  function ownList(o) {
    var bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-label="' + o.name + '"><h3>' + o.name + '</h3><div class="sub">' + o.sub + '</div>' +
      '<div class="row" style="flex-wrap:nowrap"><input id="op-name" maxlength="' + o.max + '" autocomplete="off" aria-label="' + o.one + '" placeholder="' + o.one + '"><button type="button" class="btn" id="op-add">Add</button></div>' +
      '<div class="own-list" id="op-list"></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn sec sm" id="op-done">Done</button></div></div>';
    document.body.appendChild(bg);
    var inp = bg.querySelector('#op-name'), add = bg.querySelector('#op-add');
    function draw() {
      bg.querySelector('#op-list').innerHTML = o.list().map(function (p) {
        return '<div class="own"><span>' + esc(p) + '</span>' + (o.fixed(p) ? '<span class="muted">always there</span>' : '<button type="button" class="btn red sm" data-rm="' + esc(p) + '">Remove</button>') + '</div>';
      }).join('');
    }
    function changed(j, added) { o.changed(j.data, added); draw(); toast(j.message); }
    function close() { bg.remove(); document.removeEventListener('keydown', esckey); $(o.back).focus(); }
    function esckey(e) { var open = document.querySelectorAll('.modal-bg'); if (e.key === 'Escape' && open[open.length - 1] === bg) close(); }      // not while the security code is asked
    add.onclick = function () {
      var name = inp.value.trim(); if (!name) { inp.focus(); return; }
      add.disabled = true;
      req('POST', API + o.url, { name: name }).then(function (j) { inp.value = ''; changed(j, true); })
        .catch(function (e) { toast(e.message, true); }).then(function () { add.disabled = false; inp.focus(); });
    };
    inp.onkeydown = function (e) { if (e.key === 'Enter') add.onclick(); };
    bg.querySelector('#op-list').onclick = function (e) {
      var b = e.target.closest('[data-rm]'); if (!b) return;
      var name = b.getAttribute('data-rm');
      if (!window.confirm('Remove "' + name + '" from the list? ' + o.keep)) return;
      withCode(function (code) { var b = { name: name }; if (code) b.deleteCode = code; return req('DELETE', API + o.url, b); })
        .then(function (j) { changed(j, false); }).catch(function (e) { if (e.message !== 'Cancelled') toast(e.message, true); });
    };
    bg.querySelector('#op-done').onclick = close;
    bg.onmousedown = function (e) { if (e.target === bg) close(); };
    document.addEventListener('keydown', esckey);
    draw(); inp.focus();
  }

  /* ───────────────────────── prizes: the saved ones, one box per event ───────────────────────── */

  function eventKey(r) { return [String(r.event).trim().replace(/\s+/g, ' ').toLowerCase(), r.level || '', iso(r.date)].join('|'); }
  function resultOf(r) { return r.kind === 'participation' ? TOOK_PART : r.position === 'Special' ? 'Special prize' : r.position || KIND[r.kind]; }
  function rank(r) { var i = positions().indexOf(resultOf(r)); return r.kind === 'participation' ? 1000 : i < 0 ? 900 : i; }

  function loadPrizes() {
    var cid = $('p-filter').value;
    $('p-list-title').textContent = 'Saved prizes — ' + (S.meta ? S.meta.sessionLabel : '');
    return req('GET', API + '/achievements' + (cid ? '?classId=' + encodeURIComponent(cid) : '')).then(function (j) {
      if ($('p-filter').value !== cid) return;
      S.prizes = j.data; drawPrizes();
      if (cid) return;
      var seen = {};                       // events of this session, offered again while typing
      $('p-events').innerHTML = j.data.filter(function (r) { var k = r.event.trim().toLowerCase(); return seen[k] ? false : (seen[k] = true); }).slice(0, 100).map(function (r) { return '<option value="' + esc(r.event) + '">'; }).join('');
    }).catch(function (e) { $('p-list').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  function drawPrizes() {
    var find = $('p-find').value.trim().toLowerCase(), by = {}, evs = [];
    S.prizes.forEach(function (r) {
      if (find && [r.studentName, r.fatherName, r.className, r.event, resultOf(r)].join(' ').toLowerCase().indexOf(find) < 0) return;
      var k = eventKey(r); if (!by[k]) { by[k] = { key: k, rows: [], at: '' }; evs.push(by[k]); }
      by[k].rows.push(r); if (String(r.at || '') > by[k].at) by[k].at = String(r.at || '');
    });
    if (!evs.length) { $('p-list').innerHTML = '<div class="empty">' + (find ? 'Nothing found.' : 'Nothing saved yet.') + '</div>'; return; }
    evs.sort(function (a, b) { return new Date(b.rows[0].date || 0) - new Date(a.rows[0].date || 0) || (a.at < b.at ? 1 : -1); });
    S.shown = by;
    var show = find || S.all ? evs : evs.slice(0, 10);
    $('p-list').innerHTML = show.map(function (ev) {
      ev.rows.sort(function (a, b) { return rank(a) - rank(b) || a.studentName.localeCompare(b.studentName); });
      var r = ev.rows[0], n = ev.rows.length, open = !!find || !!S.open[ev.key], left = ev.rows.filter(function (x) { return !x.certificate; }).length;
      var winners = ev.rows.filter(function (x) { return x.kind !== 'participation'; }), more = winners.length - 3, part = n - winners.length;
      var line = winners.slice(0, 3).map(function (x) { return resultOf(x) + ' ' + x.studentName; }).concat(more > 0 ? more + ' more' : [], part ? part + ' took part' : []).join(' · ');
      return '<div class="ev" data-ev="' + esc(ev.key) + '"><div class="ev-h"><button type="button" class="ev-t" data-toggle aria-expanded="' + open + '">' + (open ? '&#9662; ' : '&#9656; ') + '<b>' + esc(r.event) + '</b> <span class="muted">' +
        [r.level ? esc(r.level) + ' level' : '', day(r.date), plural(n, 'student', 'students')].filter(Boolean).join(' · ') + '</span>' + (open ? '' : '<div class="muted">' + esc(line) + '</div>') + '</button>' +
        '<button type="button" class="btn sec sm" data-evprint>' + (left ? 'Print certificates' : 'Print again') + ' (' + n + ')</button></div>' +
        (open ? '<div style="overflow:auto"><table class="tbl"><tbody>' + ev.rows.map(prizeRow).join('') + '</tbody></table></div>' : '') + '</div>';
    }).join('') + (show.length < evs.length ? '<div class="empty" style="padding:10px"><button type="button" class="btn sec sm" data-more>Show all ' + evs.length + ' events</button></div>' : '');
  }
  function prizeRow(r) {
    return '<tr><td><b>' + esc(r.studentName) + '</b><div class="muted">' + esc(r.className) + (r.fatherName ? ' · S/O ' + esc(r.fatherName) : '') + '</div></td>' +
      '<td><span class="tag t-' + r.kind + '">' + esc(resultOf(r)) + '</span>' + (r.title ? ' <span class="muted">' + esc(r.title) + '</span>' : r.kind === 'merit' && r.position ? ' <span class="muted">Merit</span>' : '') + (r.note ? '<div class="muted">' + esc(r.note) + '</div>' : '') + '</td>' +
      '<td style="white-space:nowrap;text-align:right">' +
      (r.certificate ? '<button type="button" class="btn sec sm" data-cert="' + r._id + '" title="' + esc(r.certificate.serialNo) + '">Print again</button>' : '<button type="button" class="btn sec sm" data-cert="' + r._id + '">Certificate</button>') +
      ' <button type="button" class="btn red sm" data-del="' + r._id + '">Delete</button></td></tr>';
  }
  /** One certificate per saved prize. A prize that has one is printed again with the same number. */
  function printPrizes(ids, before) {
    return req('POST', API + '/certificates', { achievementIds: ids, details: { design: S.design.cert } })
      .then(function (j) { toast(j.message); printDocs(j.data); }, function (e) { toast((before || '') + e.message, true); })
      .then(loadPrizes);
  }
  function onPrizeList(e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-more')) { S.all = true; drawPrizes(); return; }
    var box = b.closest('[data-ev]'), ev = S.shown[box.getAttribute('data-ev')];
    if (b.hasAttribute('data-toggle')) { if ($('p-find').value.trim()) return; S.open[ev.key] = !S.open[ev.key]; drawPrizes(); return; }
    if (b.hasAttribute('data-evprint')) { b.disabled = true; printPrizes(ev.rows.map(function (r) { return r._id; })); return; }
    if (b.hasAttribute('data-cert')) { b.disabled = true; printPrizes([b.getAttribute('data-cert')]); return; }
    if (!b.hasAttribute('data-del')) return;
    if (!window.confirm('Delete this prize? (A certificate already printed stays in the Register.)')) return;
    withCode(function (code) { return req('DELETE', API + '/achievements/' + b.getAttribute('data-del'), code ? { deleteCode: code } : {}); })
      .then(function (j) { toast(j.message); return loadPrizes(); })
      .catch(function (e) { if (e.message !== 'Cancelled') toast(e.message, true); });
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
            (d.event ? '<div class="muted">' + esc(d.event) + (d.position ? ' · ' + esc(d.position) : '') + (d.title ? ' · ' + esc(d.title) : '') + '</div>' : '') + '</td>' +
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
  var POS_WORD = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH', 'TENTH'];
  /** "secured FIRST position", "been awarded the Consolation prize", "been awarded Best actor", "been declared Runner-up" */
  function won(p, merit) {
    if (!p) return merit ? '' : 'secured a prize';
    var m = /^(\d{1,2})(st|nd|rd|th)$/i.exec(p), w = m ? POS_WORD[m[1] - 1] || p : POS_WORD.indexOf(p.toUpperCase()) >= 0 ? p.toUpperCase() : '';
    if (w) return (merit ? 'for securing ' : 'secured ') + '<b>' + esc(w) + '</b> position';
    if (p === 'Special' || /position$/i.test(p)) return (merit ? 'for securing ' : 'secured ') + '<b>' + esc(p) + '</b>';        // "Special": as printed before Dec 2026
    if (/(winner|champion|runner[\s-]?up|captain|topper)$/i.test(p)) return (merit ? 'as ' : 'been declared ') + '<b>' + esc(p) + '</b>';
    return (merit ? 'for ' : 'been awarded ') + (/(prize|trophy|medal|cup|shield|award)$/i.test(p) ? 'the ' : '') + '<b>' + esc(p) + '</b>';
  }
  function certPage(c) {
    var d = c.details || {}, H = schoolHead(c), SG = signsOf(c, 'cert');
    var where = '<b>' + esc(d.event) + '</b>' + (d.level ? ' (' + esc(d.level) + ' level)' : '') + (d.date ? ' held on <b>' + day(d.date) + '</b>' : '');
    var line = c.type === 'participation' ? 'has participated in ' + where
      : c.type === 'prize' ? 'has ' + won(d.position) + ' in ' + where
        : 'is awarded this certificate of merit ' + (d.position ? won(d.position, true) + ' ' : '') + 'in ' + where;
    return '<div class="pg cert d-' + esc(d.design || 'classic') + '"><div class="fr"><span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span><div class="in">' +
      (H.logo ? '<img class="logo" src="' + esc(H.logo) + '" alt="">' : '') +
      '<div class="school">' + esc(H.name) + '</div>' + addrHtml(H) +
      '<div class="title">' + esc(d.title || TITLES[c.type]) + '</div><div class="ribbon">Session ' + esc(d.session || '') + '</div>' +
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
      var c = sample(group !== 'cert' ? group : $('p-kind').value === 'merit' ? 'merit' : 'prize', key);
      if (group === 'cert' && ownTitle()) c.details.title = ownTitle();
      var html = group === 'tc' ? tcPage(c) : group === 'cc' ? ccPage(c) : certPage(c);
      return '<div class="dz' + (S.design[group] === key ? ' on' : '') + '" data-design="' + key + '"><div class="mini" style="width:' + w + 'px;height:' + Math.round(ph * k) + 'px">' +
        '<div style="transform:scale(' + k + ');width:' + pw + 'px">' + html + '</div></div>' + names[key] + '</div>';
    }).join('');
    fit(box);
    Array.prototype.forEach.call(box.querySelectorAll('.dz'), function (el) {
      el.onclick = function () {
        setDesign(group, el.getAttribute('data-design'));
        renderPicker(boxId, group);
        if (group === 'cert') { $('p-design').value = S.design.cert; look(); }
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

  function renderPickers() { renderPicker('d-cert', 'cert'); renderPicker('d-tc', 'tc'); renderPicker('d-cc', 'cc'); $('p-design').value = S.design.cert; look(); }

  /* ───────────────────────── start ───────────────────────── */

  function showTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.classList.toggle('on', t.getAttribute('data-tab') === name); });
    ['prizes', 'tc', 'cc', 'register', 'settings'].forEach(function (n) { $('tab-' + n).hidden = n !== name; });
    fit($('tab-' + name));
    if (name === 'register') loadRegister();
    if (name === 'prizes') loadPrizes();
    if (name === 'settings') loadSettings();
  }

  if (typeof checkAuth === 'function' && !checkAuth()) return;
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.onclick = function () { showTab(t.getAttribute('data-tab')); }; });
  $('p-date').value = today();
  $('p-kind').onchange = onTitle;
  $('p-class').onchange = onPrizeClass; $('p-students').onchange = onTick; $('p-students').onclick = onChip; $('p-rest').onclick = onChip; $('p-own').onclick = ownPositions;
  $('p-save').onclick = function () { savePrizes(false); }; $('p-print').onclick = function () { savePrizes(true); };
  $('p-more').ontoggle = function () { fit($('d-cert')); };
  $('p-list').onclick = onPrizeList; $('p-filter').onchange = loadPrizes; $('p-find').oninput = drawPrizes;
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
  $('p-design').onchange = function () { setDesign('cert', $('p-design').value); renderPicker('d-cert', 'cert'); look(); };
  $('r-search').oninput = function () { clearTimeout(searchTimer); searchTimer = setTimeout(loadRegister, 300); };

  req('GET', API + '/meta').then(function (j) {
    S.meta = j.data;
    $('hdr-session').textContent = 'Session ' + j.data.sessionLabel;
    ['p-class', 't-class', 'k-class'].forEach(function (id) { classOptions($(id), false); });
    classOptions($('p-filter'), true);
    var last = 'prize'; try { last = localStorage.getItem('actTitle') || last; } catch (e) { /* */ }
    fillTitles(last);
    renderPickers();
    // First visit: ask the school to set the details that print on certificates.
    if (!j.data.settingsSaved) { showTab('settings'); toast('First, check the school details that print on certificates, TC and CC, then Save.'); }
    else loadPrizes();
  }).catch(function (e) { toast(e.message, true); });
})();
