'use strict';

// ── Endpoints (built off API_BASE_URL, same convention as fee-management.js) ──
var API_ICARD_PHOTO_UPLOAD = API_BASE_URL + '/icard/photo/upload';   // multipart: file + studentId
var API_ICARD_ASSET_UPLOAD = API_BASE_URL + '/icard/asset/upload';   // multipart: file + kind
var API_ICARD_DRAFT        = API_BASE_URL + '/icard/draft';
var API_ICARD_PREVIEW      = API_BASE_URL + '/icard/preview';

// ── State ──────────────────────────────────────────────────────────
var S = {
  step:        1,
  fields:      ['name', 'class', 'rollno', 'dob'],
  tpl:         'T01',
  strapStyle:  'S01',
  strapPos:    'center',
  flipped:     null,
  name:        '',
  email:       '',
  logoUrl:     null,
  logoZoom:    100,
  logoPosX:    50, 
  logoPosY:    50, 
  signatureUrl:null,
  sigZoom:     100,
  sigPosX:     50, 
  sigPosY:     50, 
  schoolBgUrl: null,
  bgOpacity:   12,    
  bgZoom:      200,  
  bgPosX:      50,     
  bgPosY:      50,
  classes:     [],
  selectedClassId: '',
  studentsByClass: {},   // classId -> [students]
  students:    [],       // students of the currently selected class
  selected:    {},       // studentId -> student (chosen for the order)
  photos:      {},       // studentId -> publicUrl (mirror of student.photo for quick UI)
  cards:       {},       // studentId -> the card's data from the server (class, route, session ... as printed)
};

// ── Catalog ────────────────────────────────────────────────────────
var FIELDS = [
  {key:'name',label:'Student Name',icon:'👤',star:true},
  {key:'class',label:'Class / Section',icon:'📚',star:true},
  {key:'rollno',label:'Roll Number',icon:'#️⃣',star:true},
  {key:'dob',label:'Date of Birth',icon:'🎂',star:true},
  {key:'father',label:"Father's Name",icon:'👨',star:false},
  {key:'mother',label:"Mother's Name",icon:'👩',star:false},
  {key:'phone',label:'Parent Contact',icon:'📞',star:false},
  {key:'address',label:'Address',icon:'📍',star:false},
  {key:'bloodgroup',label:'Blood Group',icon:'🩸',star:false},
  {key:'admno',label:'Admission No.',icon:'🔖',star:false},
  {key:'transport',label:'Transport Route',icon:'🚌',star:false},
  {key:'session',label:'Academic Session',icon:'📅',star:false},
];
var TPLS = [
  {id:'T01',name:'Classic Navy',      desc:'Navy band · logo'},
  {id:'T02',name:'Maroon Crest',      desc:'Traditional crest'},
  {id:'T03',name:'Emerald Band',      desc:'Clean green header'},
  {id:'T04',name:'Minimal Slate',     desc:'Modern minimal'},
  {id:'T05',name:'Royal Sidebar',     desc:'Side band · logo'},
  {id:'T06',name:'Friendly Teal',     desc:'Rounded · primary'},
  {id:'T07',name:'Corporate Graphite',desc:'Pro · horizontal'},
  {id:'T08',name:'Azure Curve',       desc:'Curved header'},
  {id:'T09',name:'Crimson Split',     desc:'Bold split'},
  {id:'T10',name:'Heritage Bordered', desc:'Premium framed'},
  {id:'T11',name:'Horizontal Wave',   desc:'Landscape · side photo'},
  {id:'T12',name:'Gold & Pink Elegant', desc:'Portrait · curved accents'}, 
];

// ════════════════════════════════════════════════════════════════════
//  NAVIGATION
// ════════════════════════════════════════════════════════════════════
function goStep(n) {
  syncName();

  if (n >= 3 && Object.keys(S.selected).length === 0) {
    showToast('Select at least one student first', 'error');
    return;
  }
  document.getElementById('step' + S.step).style.display = 'none';
  document.querySelectorAll('.step').forEach(function (el, i) {
    el.classList.remove('active');
    if (i + 1 < n) el.classList.add('done'); else el.classList.remove('done');
  });
  S.step = n;
  var el = document.getElementById('step' + n);
  el.style.display = 'block';
  document.getElementById('s' + n).classList.add('active');
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  var mine = document.getElementById('ordersCard');
  if (mine) mine.style.display = n === 1 && mine.dataset.has ? 'block' : 'none';

  if (n === 2) loadClasses();
  if (n === 3) { renderFields(); loadCards().then(renderGrid); }
  if (n === 4) { document.getElementById('optCount').textContent = selectedCount(); }
  if (n === 5) { 
    S.previewIndex = 0; 
    updateCost(); 
    loadCards().then(renderLivePreview);
  }
}

function syncName() {
  S.name = document.getElementById('instName').value.trim();
  if (S.step === 3) renderGrid();
}

// What is printed about the school: only what the school typed, never an example text
function inst() {
  var v = function (id) { return (document.getElementById(id).value || '').trim(); };
  return { name: v('instName'), phone: v('instPhone'), city: v('instCity'), addr: v('instAddr'), email: S.email || '' };
}

// The chosen students as the server will print them (class, route, session, address)
function loadCards() {
  var ids = Object.keys(S.selected).filter(function (id) { return !S.cards[id]; });
  if (!ids.length) return Promise.resolve();
  return apiPost(API_ICARD_PREVIEW, { studentIds: ids }, true).then(function (r) {
    S.session = r.data && r.data.session;
    ((r.data && r.data.students) || []).forEach(function (c) { S.cards[String(c.studentId)] = c; });
  }).catch(function (e) { showToast(e.message || 'The cards could not be loaded', 'error'); });
}
function chosen() { return Object.keys(S.selected).map(function (id) { return S.selected[id]; }); }

// ════════════════════════════════════════════════════════════════════
//  STEP 2 — CLASSES, STUDENTS, PHOTOS
// ════════════════════════════════════════════════════════════════════
function loadClasses() {
  if (S.classes.length) { fillClassDropdown(); return Promise.resolve(); }
  return apiGet(API_ENDPOINTS.CLASSES, true)
    .then(function (r) {
      S.classes = (r.data || []).filter(function (c) { return c.isActive !== false; });
      fillClassDropdown();
    })
    .catch(function (e) { showToast(e.message || 'Failed to load classes', 'error'); });
}

function fillClassDropdown() {
  var sel = document.getElementById('classSelect');
  sel.innerHTML = '<option value="">Choose a class…</option>' +
    S.classes.map(function (c) {
      return '<option value="' + c._id + '">' + escapeHtml(c.className) + '</option>';
    }).join('');
  if (S.selectedClassId) sel.value = S.selectedClassId;
}

function onClassChange() {
  var cid = document.getElementById('classSelect').value;
  S.selectedClassId = cid;
  var grid = document.getElementById('studentGrid');
  if (!cid) {
    grid.innerHTML = '<div class="empty-note">Choose a class above to load its students.</div>';
    document.getElementById('selectBar').style.display = 'none';
    document.getElementById('readiness').classList.remove('show');
    return;
  }
  if (!S.studentsByClass[cid]) grid.innerHTML = '<div class="empty-note">⏳ Loading students…</div>';
  loadStudentsOf(cid)
    .then(function (list) { if (S.selectedClassId !== cid) return; S.students = list; renderStudents(); })
    .catch(function (e) { grid.innerHTML = '<div class="empty-note">Failed: ' + escapeHtml(e.message) + '</div>'; });
}

function loadStudentsOf(cid) {
  if (S.studentsByClass[cid]) return Promise.resolve(S.studentsByClass[cid]);
  return apiGet(API_ENDPOINTS.STUDENTS + '?classId=' + encodeURIComponent(cid) + '&limit=5000&isActive=true&_t=' + Date.now(), true).then(function (r) {
    var list = r.data || [];
    list.forEach(function (s) { if (s.photo) S.photos[String(s._id)] = s.photo; });
    S.studentsByClass[cid] = list;
    return list;
  });
}

function renderStudents() {
  var grid = document.getElementById('studentGrid');
  if (!S.students.length) {
    grid.innerHTML = '<div class="empty-note">No students found in this class.</div>';
    document.getElementById('selectBar').style.display = 'none';
    document.getElementById('readiness').classList.remove('show');
    return;
  }
  document.getElementById('selectBar').style.display = 'flex';
  grid.innerHTML = S.students.map(function (s) { return studentTile(s); }).join('');
  updateSelectionUi();
}

function studentTile(s) {
  var id = String(s._id);
  var sel = !!S.selected[id];
  var photo = S.photos[id] || s.photo || null;
  
  var avatar = photo
    ? '<img src="' + escapeAttr(photo) + '" alt="" onclick="viewPhoto(\'' + id + '\'); event.stopPropagation();" style="cursor:zoom-in;">'
    : '<span class="ph-none">👤</span>';
    
  var badge = photo
    ? '<span class="ph-badge ok">✓</span>'
    : '<span class="ph-badge no">!</span>';
    
  var roll = s.rollNo ? 'Roll ' + escapeHtml(s.rollNo) : 'No roll no.';

  var trashBtn = photo 
    ? '<button class="photo-act" onclick="clearPhoto(\'' + id + '\')" style="flex:0.4; border-color:var(--danger); color:var(--danger);">🗑️</button>' 
    : '';

  return '<div class="stu-tile ' + (sel ? 'sel' : '') + '" id="stu-' + id + '">' +
      '<div class="stu-tile-top" onclick="toggleStudent(\'' + id + '\')">' +
        '<div class="stu-avatar">' + avatar + badge + '</div>' +
        '<div class="stu-meta">' +
          '<div class="stu-name">' + escapeHtml(s.name) + '</div>' +
          '<div class="stu-sub">' + roll + '</div>' +
        '</div>' +
        '<div class="stu-checkbox">' + (sel ? '✓' : '') + '</div>' +
      '</div>' +
      '<div class="stu-photo-actions">' +
        '<label class="photo-act" id="upbtn-' + id + '">📁 Upload' +
          '<input type="file" accept="image/*" onchange="onPhotoFile(\'' + id + '\', this)">' +
        '</label>' +
        '<button class="photo-act" onclick="openCamera(\'' + id + '\')">📸 Camera</button>' +
        trashBtn +
      '</div>' +
    '</div>';
}

function toggleStudent(id) {
  var s = S.students.find(function (x) { return String(x._id) === id; });
  if (!s) return;
  if (S.selected[id]) delete S.selected[id]; else S.selected[id] = s;
  var tile = document.getElementById('stu-' + id);
  if (tile) {
    var on = !!S.selected[id];
    tile.classList.toggle('sel', on);
    tile.querySelector('.stu-checkbox').textContent = on ? '✓' : '';
  }
  updateSelectionUi();
}

function selectAllStudents(on) {
  S.students.forEach(function (s) {
    var id = String(s._id);
    if (on) S.selected[id] = s; else delete S.selected[id];
  });
  renderStudents();
}

function selectedCount() { return Object.keys(S.selected).length; }

function updateSelectionUi() {
  document.getElementById('selCount').textContent = selectedCount();
  var sel = Object.values(S.selected);
  var ready = document.getElementById('readiness');
  if (!sel.length) { ready.classList.remove('show'); return; }
  ready.classList.add('show');
  var withPhoto = sel.filter(function (s) { return S.photos[String(s._id)] || s.photo; });
  var missing = sel.filter(function (s) { return !(S.photos[String(s._id)] || s.photo); });
  document.getElementById('readyCount').textContent = withPhoto.length + ' / ' + sel.length;
  document.getElementById('readyFill').style.width = Math.round((withPhoto.length / sel.length) * 100) + '%';
  var miss = document.getElementById('readyMissing');
  if (missing.length) {
    var names = missing.slice(0, 4).map(function (s) { return s.name.split(' ')[0]; }).join(', ');
    miss.textContent = '⚠ ' + missing.length + ' missing photo' + (missing.length > 1 ? 's' : '') +
      ' (' + names + (missing.length > 4 ? '…' : '') + ')';
    miss.style.color = 'var(--danger)';
  } else {
    miss.textContent = '✓ All selected students have photos';
    miss.style.color = 'var(--success)';
  }
}

// ── Photo Compression ──
// 🚨 BUG FIX INCLUDED HERE: Supports preserving aspect ratio for backgrounds!
// keepClear: a logo or signature saved with a see-through background stays PNG (as JPEG the background turned black).
function compressImage(file, size, quality, preserveAspect, keepClear) {
  size = size || 600; quality = quality || 0.82;
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    var img = new Image();
    reader.onload = function (e) { img.src = e.target.result; };
    reader.onerror = function () { reject(new Error('Could not read file')); };
    img.onload = function () {
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      var png = keepClear && /png|webp|gif|svg/i.test(file.type);
      var white = function () { if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); } };

      if (preserveAspect) {
        // Keep original proportions (for building photos)
        var ratio = Math.min(size / img.width, size / img.height);
        var targetW = img.width * ratio;
        var targetH = img.height * ratio;
        canvas.width = targetW;
        canvas.height = targetH;
        white();
        ctx.drawImage(img, 0, 0, targetW, targetH);
      } else {
        // Square Crop (for student photos and logos)
        var side = Math.min(img.width, img.height);
        var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
        canvas.width = size; canvas.height = size;
        white();
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      }

      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('Compression failed')); }, png ? 'image/png' : 'image/jpeg', quality);
    };
    img.onerror = function () { reject(new Error('Invalid image')); };
    reader.readAsDataURL(file);
  });
}

function uploadStudentPhoto(studentId, blob) {
  var fd = new FormData();
  fd.append('file', blob, studentId + '.jpg');
  fd.append('studentId', studentId);
  return apiPostFormData(API_ICARD_PHOTO_UPLOAD, fd, true).then(function (r) {
    if (!r || !r.success) throw new Error((r && r.message) || 'Upload failed');
    return r.data.photoUrl;
  });
}

function onPhotoFile(studentId, input) {
  var file = input.files && input.files[0];
  if (!file) return;
  setPhotoBusy(studentId, true);
  compressImage(file)
    .then(function (blob) { return uploadStudentPhoto(studentId, blob); })
    .then(function (url) { applyPhoto(studentId, url); showToast('Photo saved', 'success'); })
    .catch(function (e) { showToast(e.message || 'Upload failed', 'error'); })
    .finally(function () { setPhotoBusy(studentId, false); input.value = ''; });
}

function applyPhoto(studentId, url) {
  S.photos[studentId] = url;
  var s = S.students.find(function (x) { return String(x._id) === studentId; });
  if (s) s.photo = url;
  
  // 🚨 FIX: Explicitly update selected student object
  if (S.selected[studentId]) {
    S.selected[studentId].photo = url;
  }

  if (S.cards[studentId]) S.cards[studentId].photoUrl = url;
  redrawTile(studentId);
  updateSelectionUi();
}

function redrawTile(id) {
  var tile = document.getElementById('stu-' + id), s = S.students.find(function (x) { return String(x._id) === id; });
  if (tile && s) tile.outerHTML = studentTile(s);
}

function setPhotoBusy(studentId, on) {
  var up = document.getElementById('upbtn-' + studentId);
  if (up) up.classList.toggle('busy', on);
}

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function bulkPhotoMatch(files) {
  if (!S.students.length) { showToast('Select a class first', 'error'); return; }
  var arr = Array.prototype.slice.call(files || []);
  if (!arr.length) return;

  var byName = {};
  S.students.forEach(function (s) {
    var k = normName(s.name);
    (byName[k] = byName[k] || []).push(s);
  });

  var autoJobs = [];      
  var conflicts = [];     

  arr.forEach(function (file) {
    var base = file.name.replace(/\.[^.]+$/, '');   
    var key = normName(base);
    var matches = byName[key] || [];
    if (matches.length === 1) {
      autoJobs.push({ file: file, student: matches[0] });
    } else {
      conflicts.push({ file: file, candidates: matches.length ? matches : S.students });
    }
  });

  if (autoJobs.length) {
    showToast('Uploading ' + autoJobs.length + ' matched photo' + (autoJobs.length > 1 ? 's' : '') + ' in batches…', 'success');
    
    uploadMany(autoJobs.map(function (j) { return { file: j.file, id: String(j.student._id) }; }));
  }

  if (conflicts.length) {
    openBulkResolver(conflicts);
  } else if (!autoJobs.length) {
    showToast('No filenames matched any student name', 'error');
  }
  document.getElementById('bulkInput').value = '';
}

/* Uploads 5 at a time. jobs: [{ file, id }]. Says how many really arrived (it said "all" even when some failed). */
async function uploadMany(jobs) {
  var failed = [];
  for (let i = 0; i < jobs.length; i += 5) {
    await Promise.all(jobs.slice(i, i + 5).map(function (j) {
      setPhotoBusy(j.id, true);
      return compressImage(j.file)
        .then(function (blob) { return uploadStudentPhoto(j.id, blob); })
        .then(function (url) { applyPhoto(j.id, url); })
        .catch(function (e) { failed.push(j.file.name + ': ' + (e.message || 'failed')); })
        .finally(function () { setPhotoBusy(j.id, false); });
    }));
  }
  var ok = jobs.length - failed.length;
  if (failed.length) { console.warn('Photos not uploaded:', failed); showToast(ok + ' photo(s) saved, ' + failed.length + ' failed (' + failed[0] + ')', 'error'); }
  else showToast(ok + ' photo(s) saved', 'success');
}

var _bulkConflicts = [];
function openBulkResolver(conflicts) {
  _bulkConflicts = conflicts;
  var rows = conflicts.map(function (c, i) {
    var opts = c.candidates.map(function (s) {
  var roll = s.rollNo ? 'Roll ' + s.rollNo : 'No Roll';
  var father = s.fatherName ? 'S/O ' + s.fatherName : '';
  return '<option value="' + String(s._id) + '">' + escapeHtml(s.name) + ' — ' + escapeHtml(roll) + ' ' + escapeHtml(father) + 
         (s.photo || S.photos[String(s._id)] ? ' (has photo)' : '') + '</option>';
}).join('');
    var label = c.candidates.length > 1
      ? 'Multiple students named like this — pick one:'
      : 'No exact name match — choose the right student:';
    return '<div style="margin-bottom:14px;padding:12px;background:var(--panel);border:1px solid var(--rim);border-radius:10px">' +
        '<div style="font-size:12px;color:var(--silver);margin-bottom:6px">📄 <b>' + escapeHtml(c.file.name) + '</b></div>' +
        '<div style="font-size:11px;color:var(--muted);margin-bottom:8px">' + label + '</div>' +
        '<select id="bres-' + i + '" style="width:100%">' +
          '<option value="">— Skip this file —</option>' + opts +
        '</select>' +
      '</div>';
  }).join('');

  var html =
    '<div class="cam-overlay show" id="bulkResolver" style="z-index:1001">' +
      '<div class="cam-box" style="max-width:480px;text-align:left;max-height:80vh;overflow:auto">' +
        '<div class="cam-title" style="text-align:center">Resolve ' + conflicts.length + ' photo' + (conflicts.length > 1 ? 's' : '') + '</div>' +
        '<div class="cam-sub" style="text-align:center">These filenames didn\'t map to exactly one student.</div>' +
        rows +
        '<div class="btn-row" style="justify-content:center">' +
          '<button class="btn btn-out" onclick="closeBulkResolver()">Cancel</button>' +
          '<button class="btn btn-gold" onclick="applyBulkResolver()">Upload selected</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  var wrap = document.createElement('div');
  wrap.id = 'bulkResolverWrap';
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
}

function closeBulkResolver() {
  var w = document.getElementById('bulkResolverWrap');
  if (w) w.remove();
  _bulkConflicts = [];
}

function applyBulkResolver() {
  var tasks = [];
  _bulkConflicts.forEach(function (c, i) {
    var sel = document.getElementById('bres-' + i);
    var sid = sel && sel.value;
    if (!sid) return;                    // skipped
    tasks.push({ file: c.file, sid: sid });
  });

  if (!tasks.length) { closeBulkResolver(); showToast('Nothing selected', 'error'); return; }
  showToast('Uploading ' + tasks.length + ' photo(s) in batches…', 'success');

  closeBulkResolver();
  uploadMany(tasks.map(function (x) { return { file: x.file, id: x.sid }; }));
}

// The picture's box in step 1: the picture itself or the "upload" sign
function showAsset(kind) {
  var url = kind === 'logo' ? S.logoUrl : kind === 'signature' ? S.signatureUrl : S.schoolBgUrl;
  var id = kind === 'signature' ? 'sig' : kind;
  var img = document.getElementById(id + 'Prev');
  if (url) img.src = url; else img.removeAttribute('src');
  img.style.display = url ? 'block' : 'none';
  document.getElementById(id + 'Icon').style.display = url ? 'none' : 'block';
  document.getElementById(id + 'Del').style.display = url ? 'flex' : 'none';
}

// ── Upload Asset ──
function uploadAsset(input, kind) {
  var file = input.files && input.files[0];
  if (!file) return;
  var size = kind === 'schoolBg' ? 800 : 400; 
  // 🚨 NEW BUG FIX: Tell the compressor to preserve the rectangular shape for Signatures, Logos, AND Backgrounds!
  var preserveAspect = (kind === 'schoolBg' || kind === 'signature' || kind === 'logo'); 

  compressImage(file, size, 0.85, preserveAspect, kind !== 'schoolBg')
    .then(function (blob) {
      var fd = new FormData();
      fd.append('file', blob, kind + (blob.type === 'image/png' ? '.png' : '.jpg'));
      fd.append('kind', kind);
      return apiPostFormData(API_ICARD_ASSET_UPLOAD, fd, true);
    })
    .then(function (r) {
      if (!r || !r.success) throw new Error((r && r.message) || 'Upload failed');
      var url = r.data.url;
      if (kind === 'logo') S.logoUrl = url; 
      else if (kind === 'signature') S.signatureUrl = url;
      else if (kind === 'schoolBg') S.schoolBgUrl = url;
      
      showAsset(kind);
      evaluateMasterPanel();
      
      var tsg = kind === 'logo' ? 'Logo' : kind === 'signature' ? 'Signature' : 'School Photo';
      showToast(tsg + ' uploaded', 'success');
      
      syncDraftToCloud();
      if (S.step >= 3) renderGrid(); 
      if (S.step === 5) renderLivePreview();
    })
    .catch(function (e) { showToast(e.message || 'Upload failed', 'error'); })
    .finally(function () { input.value = ''; });
}

// ── Handle Delete Buttons ──
function removeAsset(kind) {
  if (kind === 'logo') S.logoUrl = null;
  else if (kind === 'signature') S.signatureUrl = null;
  else if (kind === 'schoolBg') S.schoolBgUrl = null;

  showAsset(kind);
  evaluateMasterPanel();

  syncDraftToCloud();
  if (S.step >= 3) renderGrid();
  if (S.step === 5) renderLivePreview();
}

// ── Watermark Adjustments (Slider + Typing Two-Way Sync) ──
function updateBgSettings(key, val) {
  var numId, sliderId;
  
  if (key === 'opacity') {
      S.bgOpacity = parseInt(val) || 0;
      numId = 'opNum'; sliderId = 'opSlider';
  } else if (key === 'zoom') {
      S.bgZoom = parseInt(val) || 100;
      numId = 'zoomNum'; sliderId = 'zoomSlider';
  } else if (key === 'posY') {
      S.bgPosY = parseInt(val) || 0;
      numId = 'posYNum'; sliderId = 'posYSlider';
  } else if (key === 'posX') {
      S.bgPosX = parseInt(val) || 0;
      numId = 'posXNum'; sliderId = 'posXSlider';
  }
  
  // Two-way data binding: Sync both the slider and the number input
  var numEl = document.getElementById(numId);
  var sliderEl = document.getElementById(sliderId);
  if (numEl && numEl.value !== val) numEl.value = val;
  if (sliderEl && sliderEl.value !== val) sliderEl.value = val;

  // 🚨 WE DELETED syncDraftToCloud() HERE TO STOP THE 429 DDoS ATTACK!
  // The 15-second background interval will save the changes naturally.

  if (S.step >= 3) renderGrid();
  if (S.step === 5) renderLivePreview();
}

// ── Asset Adjustments (Logo & Signature Zoom / Position Two-Way Sync) ──
function updateAssetSettings(type, key, val) {
  var numId, sliderId;
  var parsedVal = parseInt(val) || 0;

  if (type === 'logo') {
    if (key === 'zoom') { S.logoZoom = parsedVal; numId = 'logoZoomNum'; sliderId = 'logoZoomSlider'; }
    else if (key === 'posX') { S.logoPosX = parsedVal; numId = 'logoPosXNum'; sliderId = 'logoPosXSlider'; }
    else if (key === 'posY') { S.logoPosY = parsedVal; numId = 'logoPosYNum'; sliderId = 'logoPosYSlider'; }
  } else if (type === 'signature') {
    if (key === 'zoom') { S.sigZoom = parsedVal; numId = 'sigZoomNum'; sliderId = 'sigZoomSlider'; }
    else if (key === 'posX') { S.sigPosX = parsedVal; numId = 'sigPosXNum'; sliderId = 'sigPosXSlider'; }
    else if (key === 'posY') { S.sigPosY = parsedVal; numId = 'sigPosYNum'; sliderId = 'sigPosYSlider'; }
  }

  var numEl = document.getElementById(numId);
  var sliderEl = document.getElementById(sliderId);
  if (numEl && numEl.value !== val) numEl.value = val;
  if (sliderEl && sliderEl.value !== val) sliderEl.value = val;

  if (S.step >= 3) renderGrid();
  if (S.step === 5) renderLivePreview();
}

// ── Unified Panel Manager ──
function evaluateMasterPanel() {
  var sel = document.getElementById('assetSelect');
  if (!sel) return;
  var oldVal = sel.value;
  sel.innerHTML = ''; // Clear dropdown

  if (S.schoolBgUrl) sel.innerHTML += '<option value="bg">🏢 Background Watermark</option>';
  if (S.logoUrl) sel.innerHTML += '<option value="logo">🏫 School Logo</option>';
  if (S.signatureUrl) sel.innerHTML += '<option value="sig">✍️ Principal\'s Signature</option>';

  var masterPanel = document.getElementById('masterAdjustmentPanel');
  if (sel.options.length === 0) {
      masterPanel.style.display = 'none'; // Hide if no images uploaded
      return;
  }
  
  masterPanel.style.display = 'flex'; // Show if at least one image exists

  // Try to keep previous selection, otherwise default to first available
  var hasOldVal = Array.from(sel.options).some(function(o) { return o.value === oldVal; });
  if (hasOldVal) sel.value = oldVal;
  else sel.selectedIndex = 0;

  switchAdjustmentPanel();
}

function switchAdjustmentPanel() {
  var val = document.getElementById('assetSelect').value;
  document.getElementById('panel-bg').style.display = (val === 'bg') ? 'block' : 'none';
  document.getElementById('panel-logo').style.display = (val === 'logo') ? 'block' : 'none';
  document.getElementById('panel-sig').style.display = (val === 'sig') ? 'block' : 'none';
}

// ════════════════════════════════════════════════════════════════════
//  CAMERA CAPTURE
// ════════════════════════════════════════════════════════════════════
var _camStream = null, _camStudentId = null;
var _camFacing = 'environment'; 

function openCamera(studentId) {
  _camStudentId = studentId;
  var s = S.students.find(function (x) { return String(x._id) === studentId; });
  document.getElementById('camTitle').textContent = 'Capture — ' + ((s && s.name) || 'Student');
  document.getElementById('camOverlay').classList.add('show');

  if (_camStream) { 
    _camStream.getTracks().forEach(function(t) { t.stop(); }); 
  }

  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: _camFacing }, width: 720, height: 720 }, audio: false })
    .then(function (stream) {
      _camStream = stream;
      var v = document.getElementById('camVideo');
      v.srcObject = stream; v.play();
    })
    .catch(function () { showToast('Could not access camera. Allow permission or upload a file.', 'error'); closeCamera(); });
}

function flipCamera() {
  _camFacing = _camFacing === 'environment' ? 'user' : 'environment';
  if (_camStudentId) {
    openCamera(_camStudentId); 
  }
}

function captureCamera() {
  var v = document.getElementById('camVideo');
  var side = Math.min(v.videoWidth, v.videoHeight) || 600;
  var sx = (v.videoWidth - side) / 2, sy = (v.videoHeight - side) / 2;
  var canvas = document.getElementById('camCanvas');
  canvas.width = 600; canvas.height = 600;
  canvas.getContext('2d').drawImage(v, sx, sy, side, side, 0, 0, 600, 600);
  var sid = _camStudentId;
  var btn = document.getElementById('camShoot');
  btn.disabled = true; btn.textContent = 'Saving…';
  canvas.toBlob(function (blob) {
    uploadStudentPhoto(sid, blob)
      .then(function (url) { applyPhoto(sid, url); showToast('Photo saved', 'success'); closeCamera(); })
      .catch(function (e) { showToast(e.message || 'Save failed', 'error'); })
      .finally(function () { btn.disabled = false; btn.textContent = '📸 Capture & Save'; });
  }, 'image/jpeg', 0.85);
}

function closeCamera() {
  if (_camStream) { _camStream.getTracks().forEach(function (t) { t.stop(); }); _camStream = null; }
  document.getElementById('camOverlay').classList.remove('show');
  _camStudentId = null;
}

// ════════════════════════════════════════════════════════════════════
//  STEP 3 — FIELDS + TEMPLATE
// ════════════════════════════════════════════════════════════════════
function renderFields() {
  document.getElementById('fieldsGrid').innerHTML = FIELDS.map(function (f) {
    var on = S.fields.includes(f.key);
    return '<div class="fchip ' + (on ? 'on' : '') + '" onclick="togField(\'' + f.key + '\')">' +
      '<div class="chk">' + (on ? '✓' : '') + '</div>' + f.icon + ' ' + f.label + (f.star ? ' ★' : '') + '</div>';
  }).join('');
  document.getElementById('fieldCount').textContent = S.fields.length;
}

function togField(k) {
  if (S.fields.includes(k)) { S.fields = S.fields.filter(function (x) { return x !== k; }); }
  else { if (S.fields.length >= 6) { showToast('Max 6 fields', 'error'); return; } S.fields.push(k); }
  renderFields();
  renderGrid(); 
}

/* The drawing itself is in js/icard-designs.js (the admin panel prints with the same file). It gets one student as
   the server will print it, and the order as it is on this page now. */
function cardOf(s) {
  var id = String(s._id), c = S.cards[id] || { name: s.name, rollNo: s.rollNo, className: s.classId && s.classId.className, fatherName: s.fatherName, motherName: s.motherName,
    mobileNo: s.mobileNo, dateOfBirth: s.dateOfBirth, bloodGroup: s.bloodGroup, admissionNo: s.admissionNo, address: s.simpleAddress };
  return Object.assign({}, c, { photoUrl: S.photos[id] || c.photoUrl || null });
}
function orderNow() { return Object.assign(buildOrderPayload(), { institutionEmail: S.email, session: S.session || '' }); }
function cardFace(id, side, stu, order) {
  return '<div class="icard ' + id.toLowerCase() + (side === 'back' ? 'b' : '') + '">' + (side === 'back' ? HSCards.back(id, order) : HSCards.front(id, cardOf(stu), order)) + '</div>';
}

function renderGrid() {
  var grid = document.getElementById('tplGrid');
  if (!grid) return;
  grid.innerHTML = '';
  
  var student = chosen()[0], order = orderNow();
  if (!student) return;

  TPLS.forEach(function (t) {
    var sc = document.createElement('div');
    sc.className = 'tpl-scene' + (S.tpl === t.id ? ' picked' : '');
    sc.id = 'tsc-' + t.id;
    sc.innerHTML = '<div class="tpl-flip-hint">flip ⟳</div><div class="tpl-check">✓</div>' +
      '<div class="tpl-body" id="tb-' + t.id + '">' +
        '<div class="tpl-face">' + cardFace(t.id, 'front', student, order) + '</div>' +
        '<div class="tpl-backface">' + cardFace(t.id, 'back', student, order) + '</div>' +
      '</div>' +
      '<div class="tpl-label"><div class="tpl-label-name">' + t.name + '</div><div class="tpl-label-desc">' + t.desc + '</div></div>';
    sc.addEventListener('click', function () { clickTpl(t.id, t.name); });
    grid.appendChild(sc);
  });
  
  if (document.getElementById('tplPreview').classList.contains('show')) {
    var cur = TPLS.find(function (t) { return t.id === S.tpl; });
    if (cur) updateTplPreview(cur.id, cur.name);
  }
}

function clickTpl(id, name) {
  var sc = document.getElementById('tsc-' + id);
  if (S.flipped === id) { sc.classList.remove('flipped'); S.flipped = null; }
  else {
    if (S.flipped) { var prev = document.getElementById('tsc-' + S.flipped); if (prev) prev.classList.remove('flipped'); }
    sc.classList.add('flipped'); S.flipped = id;
  }
  if (S.tpl) { var old = document.getElementById('tsc-' + S.tpl); if (old) old.classList.remove('picked'); }
  S.tpl = id; sc.classList.add('picked');
  updateTplPreview(id, name);
  var pan = document.getElementById('tplPreview');
  pan.classList.add('show'); pan.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateTplPreview(id, name) {
  document.getElementById('tplPTitle').textContent = name;
  document.getElementById('tplPBadge').textContent = '✦ ' + id + ' Selected';
  
  var student = chosen()[0], order = orderNow();
  if (!student) return;
  document.getElementById('tplPCards').innerHTML =
    '<div class="preview-item"><div class="preview-item-label">Front Side</div><div class="preview-card-big' + (id === 'T11' ? ' wide' : '') + '">' + cardFace(id, 'front', student, order) + '</div></div>' +
    '<div class="preview-item"><div class="preview-item-label">Back Side</div><div class="preview-card-big' + (id === 'T11' ? ' wide' : '') + '">' + cardFace(id, 'back', student, order) + '</div></div>';
}

// ════════════════════════════════════════════════════════════════════
//  STEP 4 — OPTIONS
// ════════════════════════════════════════════════════════════════════
function toggleStrap() {
  document.getElementById('strapOpts').style.display = document.getElementById('strapToggle').checked ? 'block' : 'none';
  updateCost();
}
function toggleStrapPrint() {
  document.getElementById('strapPrintOpts').style.display = document.getElementById('strapPrintToggle').checked ? 'block' : 'none';
}
function pickStrap(el, v) {
  document.querySelectorAll('.strap-chip').forEach(function (c) { c.classList.remove('on'); });
  el.classList.add('on'); S.strapStyle = v;
}
function pickPos(el, v) {
  document.querySelectorAll('.pos-btn').forEach(function (c) { c.classList.remove('on'); });
  el.classList.add('on'); S.strapPos = v;
}

// ════════════════════════════════════════════════════════════════════
//  STEP 5 — PREVIEW + COST
// ════════════════════════════════════════════════════════════════════
function renderLivePreview() {
  const container = document.getElementById('live-preview-container');
  const counter = document.getElementById('preview-counter');
  const list = chosen();
  if (!list.length) {
    container.innerHTML = '<div style="color: var(--muted);">No student chosen yet.</div>';
    counter.textContent = 'Student 0 of 0';
    return;
  }
  S.previewIndex = Math.min(list.length - 1, Math.max(0, S.previewIndex || 0));
  const stu = list[S.previewIndex];
  const order = orderNow(), wide = S.tpl === 'T11' ? ' wide' : '';
  container.innerHTML = '<div class="live-card' + wide + '">' + cardFace(S.tpl, 'front', stu, order) + '</div><div class="live-card' + wide + '">' + cardFace(S.tpl, 'back', stu, order) + '</div>';
  counter.textContent = 'Student ' + (S.previewIndex + 1) + ' of ' + list.length;
}
function nextPreviewStudent() { S.previewIndex = (S.previewIndex || 0) + 1; renderLivePreview(); }
function prevPreviewStudent() { S.previewIndex = (S.previewIndex || 0) - 1; renderLivePreview(); }

function pricing() {
  var qty   = selectedCount();
  var q     = (document.getElementById('cardQuality') || {}).value || 'normal';
  var strap = (document.getElementById('strapToggle') || {}).checked || false;
  var lam   = (document.getElementById('laminationToggle') || {}).checked || false;
  var base  = { normal: 15, premium: 25, private: 40 }[q];
  var perCard = base + (strap ? 12 : 0) + (lam ? 3 : 0);
  var total = perCard * qty + 1; // +₹1 platform fee
  return { qty: qty, q: q, base: base, strap: strap, lam: lam, perCard: perCard, total: total };
}

function updateCost() {
  var p = pricing();
  var fa = document.getElementById('finalAmt');
  if (!fa) return;
  fa.textContent = '₹' + p.total.toLocaleString();
  document.getElementById('finalSub').textContent = '₹' + p.perCard + ' per card × ' + p.qty + ' cards';
  var rowsData = [
    { k: 'Printing (' + p.qty + ' × ₹' + p.base + ')', v: '₹' + (p.base * p.qty).toLocaleString() },
    p.strap ? { k: 'Strap / Lanyard (₹12/card)', v: '₹' + (12 * p.qty).toLocaleString() } : null,
    p.lam ? { k: 'Lamination (₹3/card)', v: '₹' + (3 * p.qty).toLocaleString() } : null,
    { k: 'Platform Fee', v: '₹1' },
    { k: 'Total', v: '₹' + p.total.toLocaleString(), tot: true },
  ].filter(Boolean);
  document.getElementById('costRows').innerHTML = rowsData.map(function (r) {
    return '<div class="cost-row' + (r.tot ? ' tot' : '') + '"><span class="ck">' + r.k + '</span><span class="cv">' + r.v + '</span></div>';
  }).join('');
}

// ════════════════════════════════════════════════════════════════════
//  ORDER + PAYMENT 
// ════════════════════════════════════════════════════════════════════
function buildOrderPayload() {
  var p = pricing();
  var i = inst();
  return {
    institutionName:  i.name,
    institutionPhone: i.phone || null,
    institutionCity:  i.city || null,
    institutionAddr:  i.addr || null,
    logoUrl:          S.logoUrl,
    logoZoom:         S.logoZoom,
    logoPosX:         S.logoPosX,
    logoPosY:         S.logoPosY,
    signatureUrl:     S.signatureUrl,
    sigZoom:          S.sigZoom,
    sigPosX:          S.sigPosX,
    sigPosY:          S.sigPosY,
    schoolBgUrl:      S.schoolBgUrl,
    bgOpacity:        S.bgOpacity,
    bgZoom:           S.bgZoom,   
    bgPosX:           S.bgPosX,   
    bgPosY:           S.bgPosY,   
    classId:          S.selectedClassId,
    selectedFields:   S.fields,
    templateId:       S.tpl,
    cardQuality:      p.q,
    cardCount:        p.qty,
    studentIds:       Object.keys(S.selected),
    strapRequired:    p.strap,
    strapStyle:       p.strap ? S.strapStyle : null,
    strapPrint:       (document.getElementById('strapPrintToggle') || {}).checked || false,
    strapText:        (document.getElementById('strapText') || {}).value || null,
    strapPosition:    p.strap ? S.strapPos : null,
    lamination:       p.lam,
    holePunch:        (document.getElementById('holeToggle') || {}).checked || false,
    perCardCost:      p.perCard,
    platformFee:      1,
    totalAmount:      p.total,
  };
}

// Before an order or a print: a popup when some chosen students have fees unpaid (js/dues-check.js)
function confirmFeesFirst(what) {
  if (!window.HSDues) return Promise.resolve(true);
  return window.HSDues.confirmBefore(Object.keys(S.selected), what);
}

function initiatePayment() {
  if (selectedCount() === 0) { showToast('No students selected', 'error'); return; }
  confirmFeesFirst('place the order').then(function (go) { if (go) placeOrderNow(); });
}

function placeOrderNow() {
  var btn = document.getElementById('payBtn');
  if (selectedCount() === 0) { showToast('No students selected', 'error'); return; }
  var i = inst();
  var need = [!i.name && 'the school\'s name', !i.phone && 'the contact number', !i.addr && 'the address'].filter(Boolean);
  if (need.length) { goStep(1); showToast('Please fill in ' + need.join(', ') + ': it is printed on every card', 'error'); return; }
  
  var missing = Object.values(S.selected).filter(function (s) { return !(S.photos[String(s._id)] || s.photo); });
  if (missing.length && !confirm(missing.length + ' selected student(s) have no photo. Place the order anyway?')) return;

  btn.disabled = true; 
  btn.textContent = 'Placing the order…';
  
  var payload = buildOrderPayload();

  apiPost(API_BASE_URL + '/icard/order', payload, true)
    .then(function (data) {
      if (!data || !data.success) throw new Error((data && data.message) || 'Failed to place order');
      
      draftOn = false;      // ordered: nothing to resume
      apiPost(API_ICARD_DRAFT, { draftState: null }, true).catch(function () {});
      document.getElementById('sOrdId').textContent = '#' + data.data.orderId;
      document.getElementById('successOverlay').classList.add('show');
    })
    .catch(function (e) {
      showToast(e.message || 'Something went wrong. Please try again.', 'error');
    })
    .finally(function () { 
      btn.disabled = false; 
      btn.textContent = '📦 Place Order'; 
    });
}

// ════════════════════════════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════════════════════════════
function showToast(msg, type) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast ' + (type || '') + ' show';
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(function () { t.classList.remove('show'); }, type === 'error' ? 6000 : 2800);
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

/* The school's details from its profile (name, phone, address, logo); each can be changed here for the cards. */
function prefillInstitution() {
  return apiGet(API_ENDPOINTS.INSTITUTION_PROFILE, true).then(function (r) {
    var d = r.data || {}, a = d.address || {}, c = d.contactsFull || {};      // (contacts is masked: 983700****)
    var put = function (id, v) { var el = document.getElementById(id); if (el && !el.value.trim() && v) el.value = v; };
    put('instName', d.name);
    put('instPhone', c.mobile1);
    put('instCity', [a.city, a.state].filter(Boolean).join(', '));
    put('instAddr', typeof a === 'string' ? a : [a.location, a.city, a.district, a.state].filter(Boolean).join(', '));
    S.email = c.email || '';
    if (d.logo && !S.logoUrl) { S.logoUrl = d.logo; showAsset('logo'); evaluateMasterPanel(); }
    syncName();
  });
}

// ════════════════════════════════════════════════════════════════════
//  THE SCHOOL'S ORDERS
// ════════════════════════════════════════════════════════════════════
var ORDER_STATUS = { new: 'Received', processing: 'Being printed', shipped: 'Sent', delivered: 'Delivered', cancelled: 'Cancelled' };
function loadOrders() {
  var box = document.getElementById('ordersCard');
  if (!box || (localStorage.getItem('userType') || '') === 'staff') return;      // orders belong to the school login
  apiGet(API_BASE_URL + '/icard/orders?limit=10', true).then(function (r) {
    var list = (r.data && r.data.orders) || [];
    if (!list.length) return;
    box.dataset.has = '1';
    document.getElementById('ordersList').innerHTML = list.map(function (o) {
      var open = o.status === 'new' && o.paymentStatus !== 'paid';
      return '<div class="order-row"><div><b>#' + escapeHtml(o.orderId) + '</b><small>' + new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) +
        ' · ' + o.cardCount + ' card' + (o.cardCount === 1 ? '' : 's') + ' · ₹' + Number(o.totalAmount || 0).toLocaleString('en-IN') + '</small></div>' +
        '<div class="order-state ' + escapeAttr(o.status) + '">' + escapeHtml(ORDER_STATUS[o.status] || o.status) + '</div>' +
        '<div class="order-pay">' + (o.status === 'cancelled' ? '' : o.paymentStatus === 'paid' ? '✓ Paid' : 'Not paid yet') + '</div>' +
        (open ? '<button class="mini-btn" onclick="cancelOrder(\'' + o._id + '\', this)">Cancel order</button>' : '') + '</div>';
    }).join('');
    if (S.step === 1) box.style.display = 'block';
  }).catch(function () {});
}
function cancelOrder(id, btn) {
  if (!confirm('Cancel this I-Card order?')) return;
  btn.disabled = true;
  apiPut(API_BASE_URL + '/icard/orders/' + id + '/cancel', {}, true)
    .then(function () { showToast('Order cancelled', 'success'); loadOrders(); })
    .catch(function (e) { btn.disabled = false; showToast(e.message, 'error'); });
}

// ════════════════════════════════════════════════════════════════════
//  DRAFT: an unfinished order is kept on the server, so it can be continued later or on another computer
// ════════════════════════════════════════════════════════════════════
var draftOn = false;          // nothing is saved before the saved draft was looked at
var lastSavedDraftStr = '';
var DRAFT_KEYS = ['fields', 'tpl', 'strapStyle', 'strapPos', 'logoUrl', 'logoZoom', 'logoPosX', 'logoPosY', 'signatureUrl', 'sigZoom', 'sigPosX', 'sigPosY',
  'schoolBgUrl', 'bgOpacity', 'bgZoom', 'bgPosX', 'bgPosY', 'selectedClassId'];
var DRAFT_INPUTS = ['instName', 'instPhone', 'instCity', 'instAddr', 'cardQuality', 'strapText'];
var DRAFT_CHECKS = ['strapToggle', 'strapPrintToggle', 'laminationToggle', 'holeToggle'];

function draftNow() {
  var d = { state: { step: S.step, selectedIds: Object.keys(S.selected), classIds: [] }, inputs: {}, checks: {} };
  DRAFT_KEYS.forEach(function (k) { d.state[k] = S[k]; });
  chosen().forEach(function (s) {
    var cid = String((s.classId && s.classId._id) || s.classId || '');
    if (cid && d.state.classIds.indexOf(cid) < 0) d.state.classIds.push(cid);
  });
  DRAFT_INPUTS.forEach(function (id) { d.inputs[id] = document.getElementById(id).value || ''; });
  DRAFT_CHECKS.forEach(function (id) { d.checks[id] = document.getElementById(id).checked; });
  return d;
}
// only opened and looked at: nothing worth keeping
function worthKeeping(d) {
  var s = (d && d.state) || {};
  return !!((s.selectedIds || []).length || s.signatureUrl || s.schoolBgUrl);
}

function syncDraftToCloud() {
  if (!draftOn) return;
  var d = draftNow(), str = JSON.stringify(d);
  if (str === lastSavedDraftStr || !worthKeeping(d)) return;
  apiPost(API_ICARD_DRAFT, { draftState: d }, true)
    .then(function () { lastSavedDraftStr = str; })
    .catch(function (e) { console.warn('Draft not saved:', e.message); });
}
setInterval(syncDraftToCloud, 15000);

function restoreDraft(d) {
  var s = d.state || {}, inputs = d.inputs || {}, checks = d.checks || {};
  DRAFT_KEYS.forEach(function (k) { if (s[k] !== undefined && s[k] !== null) S[k] = s[k]; });
  DRAFT_INPUTS.forEach(function (id) { if (inputs[id]) document.getElementById(id).value = inputs[id]; });
  DRAFT_CHECKS.forEach(function (id) { if (checks[id] !== undefined) document.getElementById(id).checked = checks[id]; });
  toggleStrap(); toggleStrapPrint();
  document.querySelectorAll('.strap-chip').forEach(function (c) { c.classList.toggle('on', c.dataset.val === S.strapStyle); });
  document.querySelectorAll('.pos-btn').forEach(function (c) { c.classList.toggle('on', c.dataset.pos === S.strapPos); });
  ['logo', 'signature', 'schoolBg'].forEach(showAsset);
  [['zoom', S.logoZoom], ['posX', S.logoPosX], ['posY', S.logoPosY]].forEach(function (x) { updateAssetSettings('logo', x[0], x[1]); });
  [['zoom', S.sigZoom], ['posX', S.sigPosX], ['posY', S.sigPosY]].forEach(function (x) { updateAssetSettings('signature', x[0], x[1]); });
  [['opacity', S.bgOpacity], ['zoom', S.bgZoom], ['posX', S.bgPosX], ['posY', S.bgPosY]].forEach(function (x) { updateBgSettings(x[0], x[1]); });
  evaluateMasterPanel();
  syncName();

  // the chosen students can come from several classes
  var want = {}, classIds = (s.classIds || []).slice();
  (s.selectedIds || []).forEach(function (id) { want[id] = true; });
  if (S.selectedClassId && classIds.indexOf(S.selectedClassId) < 0) classIds.push(S.selectedClassId);
  return loadClasses().then(function () { return Promise.all(classIds.map(loadStudentsOf)); }).then(function (lists) {
    lists.forEach(function (list) { list.forEach(function (st) { if (want[String(st._id)]) S.selected[String(st._id)] = st; }); });
    S.students = S.studentsByClass[S.selectedClassId] || [];
    var step = Number(s.step) || 1, left = Object.keys(want).length - selectedCount();
    goStep(selectedCount() ? step : Math.min(step, 2));
    if (S.selectedClassId) { fillClassDropdown(); renderStudents(); }
    showToast('Your unfinished order is back' + (left > 0 ? ' (' + left + ' of the chosen students are no longer in the class list)' : ''), left > 0 ? 'error' : 'success');
  });
}

(function boot() {
  goStep(1);
  loadOrders();
  prefillInstitution().catch(function () {}).then(function () { return apiGet(API_ICARD_DRAFT, true); }).then(function (r) {
    if (!worthKeeping(r.data)) return;
    if (confirm('You have an I-Card order that is not finished.\n\nContinue with it?')) return restoreDraft(r.data);
    return apiPost(API_ICARD_DRAFT, { draftState: null }, true);
  }).catch(function (e) {
    // the saved draft stays on the server (it used to be deleted when the internet was slow)
    showToast('The unfinished order could not be loaded: ' + e.message, 'error');
  }).then(function () { lastSavedDraftStr = JSON.stringify(draftNow()); draftOn = true; });
})();

function finishOrder() { window.location.reload(); }

function clearPhoto(studentId) {
  if(!confirm("Are you sure you want to completely remove this student's photo?")) return;
  showToast('Deleting photo...', '');

  apiPost(API_BASE_URL + '/icard/photo/delete', { studentId: studentId }, true)
    .then(function (r) {
      if (!r || !r.success) throw new Error((r && r.message) || 'Failed to delete photo');
      
      delete S.photos[studentId];
      var s = S.students.find(function (x) { return String(x._id) === studentId; });
      if (s) s.photo = null;
      if (S.selected[studentId]) S.selected[studentId].photo = null;
      if (S.cards[studentId]) S.cards[studentId].photoUrl = null;
      
      showToast('Photo permanently deleted', 'success');
      renderStudents(); 
    })
    .catch(function (e) {
      showToast(e.message || 'Error deleting photo', 'error');
    });
}

function viewPhoto(id) {
  var s = S.selected[id] || S.students.find(function (x) { return String(x._id) === id; }) || {};
  var url = S.photos[id] || s.photo, name = s.name || '';
  if (!url) return;
  var html = 
    '<div class="cam-overlay show" id="photoViewer" style="z-index:1005;" onclick="this.remove()">' +
      '<div class="cam-box" style="padding:15px; max-width:500px;" onclick="event.stopPropagation()">' +
        '<div class="cam-title" style="margin-bottom:15px;">' + escapeHtml(name) + '</div>' +
        '<img src="' + escapeAttr(url) + '" style="width:100%; border-radius:10px; max-height:60vh; object-fit:contain; background:#000;">' +
        '<button class="btn btn-out" style="margin-top:15px; width:100%;" onclick="document.getElementById(\'photoViewer\').remove()">Close Preview</button>' +
      '</div>' +
    '</div>';
    
  var wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap.firstChild);
}


// ════════════════════════════════════════════════════════════════════
//  PRINT / PDF GENERATION
// ════════════════════════════════════════════════════════════════════
function printCards() {
  if (selectedCount() === 0) {
    showToast('No students selected to print.', 'error');
    return;
  }
  confirmFeesFirst('print the ID cards').then(function (go) { if (go) return loadCards().then(printCardsNow); });
}

function printCardsNow() {
  var selectedArr = Object.values(S.selected);
  if (selectedArr.length === 0) {
    showToast('No students selected to print.', 'error');
    return;
  }

  var id = S.tpl, order = orderNow(), wide = id === 'T11';
  // front and back side by side, at the real size of an ID card; the paper is turned so that they fit
  var page = document.getElementById('hs-card-page') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'hs-card-page' }));
  page.textContent = '@page { size: A4 ' + (wide ? 'portrait' : 'landscape') + '; margin: 8mm; }';

  document.getElementById('printArea').innerHTML = '<div class="print-grid' + (wide ? ' wide' : '') + '">' + selectedArr.map(function (student) {
    return '<div class="print-student-row">' + cardFace(id, 'front', student, order) + cardFace(id, 'back', student, order) + '</div>';
  }).join('') + '</div>';
  showToast('Preparing PDF...', 'success');

  // print only when every photo is really there (with many students they came after the print window had opened)
  var pictures = Array.from(document.querySelectorAll('#printArea img')).map(function (im) { return im.decode().catch(function () {}); });
  Promise.race([Promise.all(pictures), new Promise(function (ok) { setTimeout(ok, 30000); })]).then(function () { setTimeout(function () { window.print(); }, 200); });
}