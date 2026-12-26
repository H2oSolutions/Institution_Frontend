/* icard-designs.js — draws an I-Card (front and back) in one of the 12 designs.
   The SAME file is in the website (js/) and in the admin panel's folder: what the school sees in its preview is
   what is printed. After a change copy it to the other place too. (Styles: icard-designs.css)

   order: the school's order, or the same fields while it is being made: institutionName, institutionPhone,
          institutionAddr, institutionCity, institutionEmail, session, selectedFields, logoUrl/Zoom/PosX/PosY,
          signatureUrl + sigZoom/PosX/PosY, schoolBgUrl + bgOpacity/Zoom/PosX/PosY
   card:  one student as the server prints it: name, className, rollNo, photoUrl, dateOfBirth, fatherName, ...
   Only real details are printed. What the school did not give stays empty, never an example text. */
(function () {
  'use strict';
  var LABEL = { name: 'Name', class: 'Class', rollno: 'Roll No', dob: 'DOB', father: 'Father', mother: 'Mother', phone: 'Phone', address: 'Address',
    bloodgroup: 'Blood', admno: 'Adm No', transport: 'Route', session: 'Session' };
  var FIELD = { name: 'name', class: 'className', rollno: 'rollNo', father: 'fatherName', mother: 'motherName', phone: 'mobileNo', address: 'address',
    bloodgroup: 'bloodGroup', admno: 'admissionNo', transport: 'transportRoute', session: 'academicYear' };
  var PERSON = '<svg style="width:55%;opacity:.35" viewBox="0 0 24 24"><path d="M3 21c0-5 4-8.5 9-8.5s9 3.5 9 8.5" fill="currentColor" opacity=".5"/><circle cx="12" cy="7.5" r="3.5" fill="currentColor" opacity=".7"/></svg>';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function num(v, dflt) { var n = Number(v); return v === undefined || v === null || v === '' || isNaN(n) ? dflt : n; }

  /** an address or a long name gets a smaller letter and more lines, so that it is not cut off */
  function longer(text, limit) { return String(text == null ? '' : text).length > limit ? ' long' : ''; }

  function value(card, key, order) {
    if (key === 'dob') {
      var d = card.dateOfBirth ? new Date(card.dateOfBirth) : null;
      return d && !isNaN(d) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-';
    }
    return String(card[FIELD[key]] || (key === 'session' && order.session) || '-');
  }
  function nameSize(order) { return longer(order.institutionName, 30) + (longer(order.institutionName, 62) && ' xl'); }   // T11: the name stands in one line up to 30 letters

  function pairs(card, order, leaveOut) {
    var keys = order.selectedFields && order.selectedFields.length ? order.selectedFields : ['name', 'class', 'dob', 'rollno'];
    return keys.filter(function (k) { return LABEL[k] && (!leaveOut || leaveOut.indexOf(k) < 0); }).slice(0, 6).map(function (k) { var v = value(card, k, order); return [LABEL[k], esc(v), v]; });
  }
  function rows(list) { return list.map(function (p) { return '<div class="fr"><span class="fk">' + p[0] + '</span><span class="fv' + longer(p[2], 45) + '">' + p[1] + '</span></div>'; }).join(''); }

  function logo(order) {
    if (order.logoUrl) {
      var zoom = num(order.logoZoom, 100) / 100, x = (num(order.logoPosX, 50) - 50) * 2, y = (num(order.logoPosY, 50) - 50) * 2;
      return '<div style="width:100%; height:100%; border-radius:inherit; overflow:hidden; display:flex; align-items:center; justify-content:center;">' +
        '<img src="' + esc(order.logoUrl) + '" alt="" style="width:85%; height:85%; object-fit:contain; transform:translate(' + x + '%, ' + y + '%) scale(' + zoom + '); display:block;"></div>';
    }
    var first = String(order.institutionName || '').trim().charAt(0);
    return esc((first || 'S').toUpperCase());
  }
  /** the signature, or the empty place for it */
  function signature(order, height, below) {
    if (!order.signatureUrl) return '<div style="height:' + height + 'cqi;"></div>';
    var zoom = num(order.sigZoom, 100) / 100, x = (num(order.sigPosX, 50) - 50) * 2, y = (num(order.sigPosY, 50) - 50) * 4;
    return '<img src="' + esc(order.signatureUrl) + '" style="width:100%; height:' + height + 'cqi; max-height:none !important; object-fit:contain; transform:translate(' + x + '%, ' + y + '%) scale(' + zoom +
      '); mix-blend-mode:multiply; filter:grayscale(1) contrast(4) brightness(1.2); display:block; margin: 0 auto' + (below || '') + ';">';
  }

  function front(id, card, order) {
    var sc = esc(order.institutionName), nm = esc(card.name);
    var photo = card.photoUrl ? '<img src="' + esc(card.photoUrl) + '" alt="" style="width:100%; height:100%; object-fit:cover;">' : PERSON;
    var p = pairs(card, order), r = rows(p), lg = logo(order);

    switch (id) {
      case 'T01': return '<div class="t01-i"><div class="hd"><div class="lg">' + lg + '</div><div class="sn">' + sc + '</div></div><div class="bd"><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div><div class="ft"></div></div>';
      case 'T02': return '<div class="t02-i"><div class="crest">' + lg + '</div><div class="sn">' + sc + '</div><div class="rule"></div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div>';
      case 'T03': return '<div class="t03-i"><div class="hd"><div class="sn">' + sc + '</div><div class="tag">Student Identity Card</div></div><div class="bd"><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div><div class="ft"></div></div>';
      case 'T04': return '<div class="t04-i"><div class="rail"></div><div class="sn">' + sc + '</div><div class="tag">Identity Card</div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div><div class="role">Student</div>' + r + '</div>';
      case 'T05': return '<div class="t05-band"><div class="lg">' + lg + '</div><div class="vsn">' + sc + '</div></div><div class="t05-i"><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div>';
      case 'T06': return '<div class="t06-i"><div class="hd"><div class="sn">' + sc + '</div></div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div>';
      case 'T07': return '<div class="t07-i"><div class="hd"><div class="sn">' + sc + '</div><div class="idtag">ID</div></div><div class="bd"><div class="ph">' + photo + '</div><div class="col"><div class="nm">' + nm + '</div>' + r + '</div></div></div>';
      case 'T08': return '<div class="t08-i"><div class="hd"><div class="sn">' + sc + '</div></div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div>';
      case 'T09': return '<div class="t09-i"><div class="top"><div class="sn">' + sc + '</div></div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div>';
      case 'T10': return '<div class="t10-frame"><div class="t10-i"><div class="mono">' + lg + '</div><div class="sn">' + sc + '</div><div class="rule"></div><div class="ph">' + photo + '</div><div class="nm">' + nm + '</div>' + r + '</div></div>';
      case 'T11': {
        var sess = order.session || card.academicYear;
        return '<div class="t11-i"><div class="t11-hd"></div><div class="t11-w1"></div><div class="t11-w2"></div><div class="t11-logo">' + lg + '</div><div class="t11-sn' + nameSize(order) + '">' + sc + '</div>' +
          (sess ? '<div class="t11-sess">SESSION:- ' + esc(sess) + '</div>' : '') + '<div class="t11-ph">' + photo + '</div>' +
          '<div class="t11-sig" style="border-top:none; padding-top:0;">' + signature(order, 7) + '<div style="border-top: 0.5cqi solid #111; padding-top: 0.8cqi; white-space: nowrap;">Principal\'s Sign.</div></div>' +
          '<div class="t11-fields">' + p.map(function (x) { return '<div class="t11-fr"><div class="t11-fk">' + x[0] + '</div><div class="t11-fc">:</div><div class="t11-fv' + longer(x[2], 27) + '">' + x[1] + '</div></div>'; }).join('') + '</div><div class="t11-fbw"></div></div>';
      }
      case 'T12': {
        // name and class stand above; the other chosen fields go in the list (it used to print only the first four of all)
        var reg = card.admissionNo || card.rollNo, phone = order.institutionPhone, email = order.institutionEmail;
        return '<div class="t12-i"><div class="t12-bg-curve"></div><div class="t12-blob-tl"></div><div class="t12-diag-tr"></div><div class="t12-logo-wrap">' + lg + '</div>' +
          '<div class="t12-ph-wrap"><div class="t12-ph-ring"></div><div class="t12-ph-circle">' + photo + '</div>' +
          (reg ? '<svg class="t12-arc-svg" viewBox="0 0 100 100"><path id="t12arc" d="M 78,12 A 46,46 0 0 1 78,88" fill="none" stroke="#c81d5e" stroke-width="14" stroke-linecap="round"/>' +
            '<text font-size="7" fill="#fff" font-weight="700" font-family="Arial, sans-serif"><textPath href="#t12arc" startOffset="50%" text-anchor="middle">Reg. No. ' + esc(reg) + '</textPath></text></svg>' : '') + '</div>' +
          '<div class="t12-mid"><div class="t12-name-sec"><div class="t12-name">' + nm + '</div>' + (card.className ? '<div class="t12-cls">CLASS - ' + esc(card.className) + '</div>' : '') + '</div>' +
          '<div class="t12-fields">' + pairs(card, order, ['name', 'class']).map(function (x) { return '<div class="t12-fr"><div class="t12-f-ic"></div><div class="t12-fk">' + x[0] + '</div><div class="t12-fc">-</div><div class="t12-fv' + longer(x[2], 29) + '">' + x[1] + '</div></div>'; }).join('') + '</div></div>' +
          '<div class="t12-bot-line"></div><div class="t12-school">' + sc + '</div>' +
          '<div class="t12-bot-contact">' + (phone ? '<div class="t12-bc-row"><span class="t12-bc-ic">☎</span> ' + esc(phone) + '</div>' : '') + (email ? '<div class="t12-bc-row"><span class="t12-bc-ic">✉</span> ' + esc(email) + '</div>' : '') + '</div><div class="t12-bot-diag"></div></div>';
      }
    }
    return '';
  }

  function back(id, order) {
    var sc = esc(order.institutionName), phone = order.institutionPhone, addr = order.institutionAddr;
    var body = '<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; text-align:center; padding: 4% 2%;">' +
      '<div style="font-size:3.5cqi; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:1px;">If found, please return to:</div>' +
      '<div style="font-size:5.5cqi; font-weight:700; color:#0f172a; margin-bottom:1px; line-height:1.2;">' + sc + '</div>' +
      (addr ? '<div style="font-size:3.5cqi; color:#334155; line-height:1.3; margin-bottom:2px; max-width:90%;">' + esc(addr) + '</div>' : '') +
      (phone ? '<div style="font-size:3.8cqi; font-weight:600; color:#0f172a; margin-bottom:4px;">📞 ' + esc(phone) + '</div>' : '') +
      '<div style="width:15%; height:1px; background:#cbd5e1; margin-bottom:4px;"></div>' +
      '<div style="font-size:3cqi; color:#94a3b8; line-height:1.4;">This card is institutional property.<br>Report any loss immediately.</div></div>';
    var sig = signature(order, 12, ' 2px') + '<div style="border-top: 0.6cqi solid currentColor; padding-top: 1.5cqi; width: 100%; font-size: 2.5cqi;">Authorised Signatory</div>';

    // the school's building behind the text
    var op = num(order.bgOpacity, 12) / 100, place = num(order.bgPosX, 50) + '% ' + num(order.bgPosY, 50) + '% / ' + num(order.bgZoom, 200) + '% auto no-repeat';
    var picture = order.schoolBgUrl ? 'position:absolute; inset:0; width:100%; height:100%; z-index:0; background:url(\'' + esc(String(order.schoolBgUrl).replace(/'/g, '%27')) + '\') ' + place + '; opacity:' + op + ';' : '';
    var wm = picture ? '<div style="' + picture + ' pointer-events:none;"></div>' : '';
    var inner = function (style) { return '<div class="bbd" style="flex:1; display:flex; flex-direction:column; position:relative; z-index:2;"><div class="btx" style="flex:1; display:flex; align-items:center; justify-content:center;">' + body + '</div><div class="sig" style="position:relative; z-index:2; border-top:none; padding-top:0;">' + sig + '</div></div>'; };

    if (id === 'T10') return wm + '<div class="t10b-i"><div class="bttl" style="position:relative; z-index:2;">Information</div>' + inner() + '</div>';
    if (id === 'T11') {
      return '<div class="t11b-i">' + (picture ? '<div class="t11-bg-img" style="' + picture + '"></div>' : '') + '<div class="t11-hd"></div><div class="t11-w1"></div><div class="t11-w2"></div><div class="t11-logo">' + logo(order) + '</div><div class="t11-sn' + nameSize(order) + '">' + sc + '</div><div class="t11-info">' +
        (addr ? '<div class="t11-line"><div class="t11-icon">📍</div>' + esc(addr) + '</div>' : '') + (phone ? '<div class="t11-line"><div class="t11-icon">📞</div>' + esc(phone) + '</div>' : '') +
        '</div><div class="t11-bbw1"></div><div class="t11-bbw2"></div><div class="t11-sig-b" style="border-top:none; padding-top:0;">' + signature(order, 7) + '<div style="border-top: 0.5cqi solid #111; padding-top: 0.8cqi; white-space: nowrap;">Principal\'s Sign.</div></div></div>';
    }
    if (id === 'T12') {
      var rule = function (t) { return '<div class="t12b-inst-row"><div class="t12b-inst-dot"></div><div class="t12b-inst-text">' + t + '</div></div>'; };
      return wm + '<div class="t12b-i"' + (wm ? ' style="background:transparent"' : '') + '><div class="t12-bg-curve"></div><div class="t12b-blob-tl"></div><div class="t12b-blob-br"></div><div class="t12b-diag-tr"></div><div class="t12b-diag-bl"></div><div class="t12b-logo-wrap">' + logo(order) + '</div>' +
        '<div class="t12b-mid"><div class="t12b-sn-wrap"><div class="t12b-sn">' + sc + '</div>' + (order.institutionCity ? '<div class="t12b-sub">' + esc(order.institutionCity) + '</div>' : '') + '</div><div class="t12b-sep"></div>' +
        '<div class="t12b-inst-wrap"><div class="t12b-inst-title">INSTRUCTIONS</div><div class="t12b-inst-list">' + rule('This ID card is the property of ' + sc + '.') + rule('It must be carried daily by the student.') + rule('It should be shown on demand.') + rule('In case of loss, inform the school immediately.') + '</div></div></div></div>';
    }
    var lc = id.toLowerCase();
    return wm + '<div class="' + lc + 'b-i"><div class="bhd" style="position:relative; z-index:2;"><div class="bttl">Information</div></div>' + inner() + '<div class="ft" style="position:relative; z-index:2;"></div></div>';
  }

  window.HSCards = { front: front, back: back, LABEL: LABEL };
})();
