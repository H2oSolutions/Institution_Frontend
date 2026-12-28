// basic-info.js - Part 1: Basic Information (designations, classes, staff, subjects, students, levels)
// Editing or deleting asks for the owner's security code when one is set (js/security-code.js).
// Everything a school typed is shown through escStu(): a name like <Aman> or O'Brien must not break the page.

let currentSection = 'designations';
let designationsData = [];
let classesData = [];
let staffData = [];
let subjectsData = [];
let studentsData = [];
let classStatistics = [];

// ===================================
// UTILITY FUNCTIONS
// ===================================

function validateMobile(mobile) {
    if (!mobile) return false;
    const cleaned = mobile.replace(/\D/g, '');
    return cleaned.length === 10 && /^[6-9]\d{9}$/.test(cleaned);
}

function populateDropdown(selectElement, data, valueKey, textKey) {
    if (!selectElement) return;
    selectElement.innerHTML = '<option value="">-- Select --</option>';
    data.forEach(item => {
        const option = document.createElement('option');
        option.value = typeof valueKey === 'function' ? valueKey(item) : item[valueKey];
        option.textContent = typeof textKey === 'function' ? textKey(item) : item[textKey];
        selectElement.appendChild(option);
    });
}

// ===================================
// MESSAGE FUNCTIONS
// ===================================

function showLoading(message = 'Loading...') {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error-message');
    const successEl = document.getElementById('success-message');
    const overlay = document.getElementById('message-overlay');

    if (errorEl) { errorEl.classList.remove('show'); errorEl.style.display = 'none'; }
    if (successEl) { successEl.classList.remove('show'); successEl.style.display = 'none'; }
    if (overlay) overlay.classList.add('show');

    if (loadingEl) {
        loadingEl.textContent = message;
        loadingEl.style.display = 'block';
        loadingEl.classList.add('show');
    }
}

function hideLoading() {
    const loadingEl = document.getElementById('loading');
    const overlay = document.getElementById('message-overlay');

    if (loadingEl) { loadingEl.classList.remove('show'); loadingEl.style.display = 'none'; }

    const errorEl = document.getElementById('error-message');
    const successEl = document.getElementById('success-message');
    const anyMessageShowing = (errorEl && errorEl.classList.contains('show')) ||
                              (successEl && successEl.classList.contains('show'));

    if (overlay && !anyMessageShowing) overlay.classList.remove('show');
}

function showSuccess(message) {
    const successEl = document.getElementById('success-message');
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error-message');
    const overlay = document.getElementById('message-overlay');

    if (loadingEl) { loadingEl.classList.remove('show'); loadingEl.style.display = 'none'; }
    if (errorEl) { errorEl.classList.remove('show'); errorEl.style.display = 'none'; }
    if (overlay) overlay.classList.add('show');

    if (successEl) {
        successEl.textContent = message;
        successEl.style.display = 'block';
        successEl.classList.add('show');
        setTimeout(() => {
            successEl.classList.remove('show');
            successEl.style.display = 'none';
            if (overlay) overlay.classList.remove('show');
        }, 5000);
    }
}

function showError(message) {
    const errorEl = document.getElementById('error-message');
    const loadingEl = document.getElementById('loading');
    const successEl = document.getElementById('success-message');
    const overlay = document.getElementById('message-overlay');

    if (loadingEl) { loadingEl.classList.remove('show'); loadingEl.style.display = 'none'; }
    if (successEl) { successEl.classList.remove('show'); successEl.style.display = 'none'; }
    if (overlay) overlay.classList.add('show');

    if (errorEl) {
        errorEl.textContent = message;
        errorEl.style.display = 'block';
        errorEl.classList.add('show');
        setTimeout(() => {
            errorEl.classList.remove('show');
            errorEl.style.display = 'none';
            if (overlay) overlay.classList.remove('show');
        }, 7000);
    }
}

// ===================================
// CLASS STATISTICS FUNCTIONS
// ===================================

async function loadClassStatistics() {
    try {
        const [classesResponse, next] = await Promise.all([apiGet(API_ENDPOINTS.CLASSES, true), NEW_ADMISSIONS ? newAdmissionCounts() : null]);
        if (classesResponse.success) {
            classStatistics = next ? classesResponse.data.map(c => ({ ...c, studentCount: next[c._id] || 0 })) : classesResponse.data;
            displayClassStatistics();
        }
    } catch (error) {
        console.error('❌ Failed to load class statistics:', error);
    }
}

function displayClassStatistics() {
    const totalClassesEl  = document.getElementById('total-classes-count');
    const totalStudentsEl = document.getElementById('total-students-count');
    const classListEl     = document.getElementById('class-list');

    if (!totalClassesEl || !totalStudentsEl || !classListEl) return;

    const totalClasses  = classStatistics.length;
    const totalStudents = classStatistics.reduce((sum, cls) => sum + (cls.studentCount || 0), 0);

    totalClassesEl.textContent = totalClasses;
    totalStudentsEl.textContent = totalStudents;

    if (classStatistics.length === 0) {
        classListEl.innerHTML = '<p style="text-align:center;color:var(--gray-500);padding:var(--space-4);">No classes available</p>';
        return;
    }

    classListEl.innerHTML = classStatistics.map(cls => `
        <div class="class-list-item"
            onclick="openClassStudentsModal('${cls._id}')"
            style="cursor:pointer; transition:all 0.18s;"
            onmouseover="this.style.background='#eff6ff';this.style.transform='translateX(5px)'"
            onmouseout="this.style.background='white';this.style.transform='translateX(0)'">
            <span class="class-name">
    ${escStu(cls.className)}${cls.nickname ? ` <span style="font-size:12px;font-weight:600;color:#6b7280;">(${escStu(cls.nickname)})</span>` : ''}
</span>
            <div style="display:flex;align-items:center;gap:8px;">
                <span class="class-student-count">${cls.studentCount || 0} students</span>
                <span style="font-size:11px;color:#93c5fd;font-weight:600;">tap ›</span>
            </div>
        </div>
    `).join('');
}

// ===================================
// INITIALIZATION
// ===================================

document.addEventListener('DOMContentLoaded', function() {
    console.log('Part 1 - Basic Info initializing...');

    if (!checkAuth()) {
        console.error('Authentication failed');
        return;
    }

    // links can open a tab directly, e.g. part1-basic-info.html#students (Sessions page → new admissions)
    const startTab = (location.hash || '').replace('#', '');
    if (NEW_ADMISSIONS) startNewAdmissions();
    showSection(NEW_ADMISSIONS ? 'students' : ['designations', 'classes', 'staff', 'subjects', 'students', 'hierarchy'].includes(startTab) ? startTab : 'designations');

    loadJoinChoice();
    loadDesignations();
    loadClasses();
    loadStaff();
    loadSubjects();
    loadStudents();
    loadHierarchy();

    const addDesForm      = document.getElementById('add-designation-form');
    const addClassForm    = document.getElementById('add-class-form');
    const addStaffForm    = document.getElementById('add-staff-form');
    const addSubjectForm  = document.getElementById('add-subject-form');
    const addStudentForm  = document.getElementById('add-student-form');
    const bulkUploadForm  = document.getElementById('bulk-upload-form');
    const hierarchyForm   = document.getElementById('hierarchy-form');

    if (addDesForm)     addDesForm.addEventListener('submit', handleAddDesignation);
    if (addClassForm)   addClassForm.addEventListener('submit', handleAddClass);
    if (addStaffForm)   addStaffForm.addEventListener('submit', handleAddStaff);
    if (addSubjectForm) addSubjectForm.addEventListener('submit', handleAddSubject);
    if (addStudentForm) addStudentForm.addEventListener('submit', handleAddStudent);
    if (bulkUploadForm) bulkUploadForm.addEventListener('submit', handleBulkUpload);
    if (hierarchyForm)  hierarchyForm.addEventListener('submit', handleSaveHierarchy);

    const staffMobile   = document.getElementById('staff-mobile');
    const studentMobile = document.getElementById('student-mobile');

    function validatePhoneInput(input) {
        if (!input) return;
        input.addEventListener('input', function() {
            this.value = this.value.replace(/[^0-9]/g, '');
            if (this.value.length === 10) {
                this.classList.remove('phone-invalid');
                this.classList.add('phone-valid');
            } else if (this.value.length > 0) {
                this.classList.remove('phone-valid');
                this.classList.add('phone-invalid');
            } else {
                this.classList.remove('phone-valid', 'phone-invalid');
            }
        });
    }

    validatePhoneInput(staffMobile);
    validatePhoneInput(studentMobile);
    validatePhoneInput(document.getElementById('student-whatsapp'));

    console.log('✅ All event listeners attached');
});

// ===================================
// SECTION SWITCHING
// ✅ FIX: reload students fresh every time students tab is opened
// ===================================

function showSection(sectionName) {
    const sections = document.querySelectorAll('.section');
    sections.forEach(s => s.style.display = 'none');

    const tabs = document.querySelectorAll('#section-tabs button');
    tabs.forEach(t => t.style.fontWeight = 'normal');

    const section = document.getElementById('section-' + sectionName);
    const tab     = document.getElementById('tab-' + sectionName);

    if (section) section.style.display = 'block';
    if (tab)     tab.style.fontWeight = 'bold';

    currentSection = sectionName;

    // ✅ FIX: always re-fetch fresh data when switching to students tab
    // This ensures changes made in data-management (transfers) are reflected here
    if (sectionName === 'students') {
        loadClassStatistics();
        loadStudents();
    }
}

// ===================================
// 1. DESIGNATIONS MANAGEMENT
// ===================================

async function loadDesignations() {
    try {
        showLoading('Loading designations...');
        const response = await apiGet(API_ENDPOINTS.DESIGNATIONS, true);
        hideLoading();
        if (response.success) {
            designationsData = response.data;
            displayDesignations();
        }
    } catch (error) {
        hideLoading();
        showError('Failed to load designations: ' + error.message);
    }
}

function displayDesignations() {
    const tbody = document.querySelector('#designations-table tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (designationsData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center">No designations found. Add one above.</td></tr>';
        return;
    }

    designationsData.forEach(des => {
        const row = tbody.insertRow();
        row.innerHTML = `
            <td>${escStu(des.name)}</td>
            <td>${des.staffCount || 0}</td>
            <td>
                <button onclick="editDesignation('${des._id}')">Edit</button>
                <button onclick="deleteDesignation('${des._id}')">Delete</button>
            </td>
        `;
    });
}

async function handleAddDesignation(e) {
    e.preventDefault();
    const name = document.getElementById('des-name').value.trim();
    if (!name) { showError('Please enter a designation name'); return; }

    const token = localStorage.getItem('token');
    if (!token) { showError('Please login again'); window.location.href = 'login.html'; return; }

    try {
        showLoading('Adding designation...');
        const response = await fetch(API_ENDPOINTS.DESIGNATIONS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ name })
        });
        const data = await response.json();
        hideLoading();
        if (response.ok && data.success) {
            showSuccess(data.message || 'Designation added successfully');
            document.getElementById('add-designation-form').reset();
            loadDesignations();
        } else {
            showError(data.message || 'Failed to add designation');
        }
    } catch (error) {
        hideLoading();
        showError('Error: ' + error.message);
    }
}

async function editDesignation(id) {
    const des = designationsData.find(d => d._id === id);
    if (!des) return;
    openEditModal('designation', id, des);
}

async function deleteDesignation(id) {
    if (!confirm('Are you sure you want to delete this designation?')) return;
    try {
        showLoading('Deleting designation...');
        const response = await withSecurityCode(code => apiDelete(API_ENDPOINTS.DESIGNATIONS + '/' + id, true, securityCodeHeader(code)));
        hideLoading();
        if (response.success) { showSuccess(response.message); loadDesignations(); }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// ===================================
// 2. CLASSES MANAGEMENT
// ===================================

async function loadClasses() {
    try {
        showLoading('Loading classes...');
        const response = await apiGet(API_ENDPOINTS.CLASSES, true);
        hideLoading();
        if (response.success) {
            classesData = response.data;
            displayClasses();
            if (currentSection === 'students') {
                if (NEW_ADMISSIONS) loadClassStatistics();      // counts of the next session only
                else { classStatistics = classesData; displayClassStatistics(); }
            }
        }
    } catch (error) {
        hideLoading();
        showError('Failed to load classes: ' + error.message);
    }
}

function displayClasses() {
    const tbody = document.querySelector('#classes-table tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (classesData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">No classes found. Add one above.</td></tr>';
        return;
    }

    classesData.forEach(cls => {
        const row = tbody.insertRow();
        const subjects = (cls.assignedSubjects || []).map(s => s.subjectName).join(', ') || '-';
        row.innerHTML = `
            <td>${escStu(cls.className)}</td>
            <td>${escStu(cls.nickname || '-')}</td>
            <td>${cls.studentCount || 0}</td>
            <td>${escStu(subjects)}</td>
            <td>
                <button onclick="editClass('${cls._id}')">Edit</button>
                <button onclick="deleteClass('${cls._id}')">Delete</button>
            </td>
        `;
    });

    const studentClassSelect = document.getElementById('student-class');
    const bulkClassSelect    = document.getElementById('bulk-class-select');

    if (studentClassSelect) populateDropdown(studentClassSelect, classesData, '_id', data => data.nickname ? `${data.className} (${data.nickname})` : data.className);
    if (bulkClassSelect)    populateDropdown(bulkClassSelect,    classesData, '_id', data => data.nickname ? `${data.className} (${data.nickname})` : data.className);
}

// made changes in this part for boht nickname and class name and also added nickname in display of class in dropdowns

async function handleAddClass(e) {
    e.preventDefault();
    const className = document.getElementById('class-name').value.trim();
    const nickname  = document.getElementById('class-nickname').value.trim();

    if (!className) { showError('Please enter a class name'); return; }

    const token = localStorage.getItem('token');
    if (!token) { showError('Please login again'); window.location.href = 'login.html'; return; }

    try {
        showLoading('Adding class...');
        const response = await fetch(API_ENDPOINTS.CLASSES, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ className, nickname: nickname || null })
        });
        const data = await response.json();
        hideLoading();
        if (response.ok && data.success) {
            showSuccess(data.message || 'Class added successfully');
            document.getElementById('add-class-form').reset();
            loadClasses();
        } else {
            showError(data.message || 'Failed to add class');
        }
    } catch (error) {
        hideLoading();
        showError('Error: ' + error.message);
    }
}

async function editClass(id) {
    const cls = classesData.find(c => c._id === id);
    if (!cls) return;
    openEditModal('class', id, cls);
}

async function deleteClass(id) {
    if (!confirm('Are you sure you want to delete this class?')) return;
    try {
        showLoading('Deleting class...');
        const response = await withSecurityCode(code => apiDelete(API_ENDPOINTS.CLASSES + '/' + id, true, securityCodeHeader(code)));
        hideLoading();
        if (response.success) { showSuccess(response.message); loadClasses(); }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// ===================================
// 3. STAFF MANAGEMENT
// ✅ Designation field removed — assigned in Part 2 Mapping
// ===================================

async function loadStaff() {
    try {
        showLoading('Loading staff...');
        const response = await apiGet(API_ENDPOINTS.STAFF, true);
        hideLoading();
        if (response.success) {
            staffData = response.data;
            displayStaff();
        }
    } catch (error) {
        hideLoading();
        showError('Failed to load staff: ' + error.message);
    }
}

function displayStaff() {
    const tbody = document.querySelector('#staff-table tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (staffData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">No staff found. Add one above.</td></tr>';
        return;
    }

    staffData.forEach(staff => {
        const row = tbody.insertRow();
        const classes     = (staff.assignedClasses || []).map(c => c.className).join(', ') || '-';
        const credentials = staff.hasCredentials
            ? (staff.isCredentialActive ? 'Yes (Active)' : 'Yes (Inactive)')
            : 'No';

        row.innerHTML = `
            <td>${escStu(staff.name)}</td>
            <td>${escStu(staff.mobileNo)}</td>
            <td>${escStu(classes)}</td>
            <td>${credentials}</td>
            <td>
                <button onclick="editStaff('${staff._id}')">Edit</button>
                <button onclick="deleteStaff('${staff._id}')">Delete</button>
            </td>
        `;
    });
}

async function handleAddStaff(e) {
    e.preventDefault();

    const nameInput   = document.getElementById('staff-name');
    const mobileInput = document.getElementById('staff-mobile');

    if (!nameInput || !mobileInput) {
        showError('Form error: Required fields not found');
        return;
    }

    const name     = nameInput.value.trim();
    const mobileNo = mobileInput.value.trim();

    if (!name || !mobileNo) {
        showError('Please fill all required fields');
        return;
    }

    if (!validateMobile(mobileNo)) {
        showError('Please enter a valid 10-digit mobile number starting with 6-9');
        return;
    }

    const token = localStorage.getItem('token');
    if (!token) {
        showError('Please login again');
        setTimeout(() => window.location.href = 'login.html', 2000);
        return;
    }

    try {
        showLoading('Adding staff...');
        const response = await fetch(API_ENDPOINTS.STAFF, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ name, mobileNo })
        });

        const data = await response.json();
        hideLoading();

        if (response.ok && data.success) {
            showSuccess(data.message || 'Staff added successfully!');
            document.getElementById('add-staff-form').reset();
            const staffMobileInput = document.getElementById('staff-mobile');
            if (staffMobileInput) staffMobileInput.classList.remove('phone-valid', 'phone-invalid');
            await loadStaff();
        } else {
            showError(data.message || 'Failed to add staff');
        }
    } catch (error) {
        hideLoading();
        showError('Network error: ' + error.message);
    }
}

async function editStaff(id) {
    const staff = staffData.find(s => s._id === id);
    if (!staff) return;
    openEditModal('staff', id, staff);
}

async function deleteStaff(id) {
    if (!confirm('Are you sure you want to delete this staff member?')) return;
    try {
        showLoading('Deleting staff...');
        const response = await withSecurityCode(code => apiDelete(API_ENDPOINTS.STAFF + '/' + id, true, securityCodeHeader(code)));
        hideLoading();
        if (response.success) { showSuccess(response.message); loadStaff(); }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// ===================================
// 4. SUBJECTS MANAGEMENT
// ===================================

async function loadSubjects() {
    try {
        showLoading('Loading subjects...');
        const response = await apiGet(API_ENDPOINTS.SUBJECTS, true);
        hideLoading();
        if (response.success) {
            subjectsData = response.data;
            displaySubjects();
        }
    } catch (error) {
        hideLoading();
        showError('Failed to load subjects: ' + error.message);
    }
}

function displaySubjects() {
    const tbody = document.querySelector('#subjects-table tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (subjectsData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="2" style="text-align:center">No subjects found. Add one above.</td></tr>';
        return;
    }

    subjectsData.forEach(subject => {
        const row = tbody.insertRow();
        row.innerHTML = `
            <td>${escStu(subject.subjectName)}</td>
            <td>
                <button onclick="editSubject('${subject._id}')">Edit</button>
                <button onclick="deleteSubject('${subject._id}')">Delete</button>
            </td>
        `;
    });
}

async function handleAddSubject(e) {
    e.preventDefault();
    const subjectName = document.getElementById('subject-name').value.trim();
    if (!subjectName) { showError('Please enter a subject name'); return; }

    try {
        showLoading('Adding subject...');
        const response = await apiPost(API_ENDPOINTS.SUBJECTS, { subjectName }, true);
        hideLoading();
        if (response.success) {
            showSuccess(response.message || 'Subject added successfully');
            document.getElementById('add-subject-form').reset();
            loadSubjects();
        }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

async function editSubject(id) {
    const subject = subjectsData.find(s => s._id === id);
    if (!subject) return;
    openEditModal('subject', id, subject);
}

async function deleteSubject(id) {
    if (!confirm('Are you sure you want to delete this subject?')) return;
    try {
        showLoading('Deleting subject...');
        const response = await withSecurityCode(code => apiDelete(API_ENDPOINTS.SUBJECTS + '/' + id, true, securityCodeHeader(code)));
        hideLoading();
        if (response.success) { showSuccess(response.message); loadSubjects(); }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// ===================================
// 5. STUDENTS MANAGEMENT
// ===================================

const STU_PAGE = 50;                 // students on one page of the list
let stuPage = 1, stuTotal = 0, stuPages = 1, stuAsked = 0;

// The list: filter + search + page. (It used to load the first 100 students and stop there.)
async function loadStudents(page = 1) {
    const asked = ++stuAsked;
    try {
        showLoading('Loading students...');
        const q = new URLSearchParams({
            limit: STU_PAGE, page, isActive: document.getElementById('student-status-filter').value,
            _t: Date.now(),      // never an old answer from the browser's cache
        });
        const term = document.getElementById('search-student').value.trim();
        if (term) q.set('search', term);
        const response = await apiGet(API_ENDPOINTS.STUDENTS + '?' + q, true);
        hideLoading();
        if (asked !== stuAsked || !response.success) return;       // a newer search is on its way
        const pg = response.pagination || {};
        stuPages = Math.max(1, pg.totalPages || 1);
        stuTotal = pg.totalRecords != null ? pg.totalRecords : (pg.total != null ? pg.total : response.data.length);
        if (page > stuPages) { loadStudents(stuPages); return; }   // the last one of the last page was deleted
        stuPage = page;
        studentsData = response.data;
        displayStudents();
    } catch (error) {
        hideLoading();
        showError('Failed to load students: ' + error.message);
    }
}

function loadAllStudents() {
    document.getElementById('search-student').value = '';
    document.getElementById('student-status-filter').value = NEW_ADMISSIONS ? 'next' : 'all';
    return loadStudents();
}

function searchStudents() { return loadStudents(); }

/** "1–50 of 432 students   ‹ Previous   Page 1 of 9   Next ›" under the table */
function renderStudentPager() {
    let bar = document.getElementById('students-pager');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'students-pager';
        bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin:14px 2px 4px;font-size:14px;color:#475569;font-weight:600';
        document.querySelector('#students-table').closest('.table-wrapper').after(bar);
    }
    const from = stuTotal ? (stuPage - 1) * STU_PAGE + 1 : 0, to = Math.min(stuPage * STU_PAGE, stuTotal);
    bar.innerHTML = `<span>${stuTotal ? `${from}–${to} of ${stuTotal} student${stuTotal === 1 ? '' : 's'}` : ''}</span>` + (stuPages > 1 ? `
        <span style="display:flex;gap:10px;align-items:center">
            <button type="button" ${stuPage <= 1 ? 'disabled style="opacity:.4"' : ''} onclick="loadStudents(${stuPage - 1})">‹ Previous</button>
            <span>Page ${stuPage} of ${stuPages}</span>
            <button type="button" ${stuPage >= stuPages ? 'disabled style="opacity:.4"' : ''} onclick="loadStudents(${stuPage + 1})">Next ›</button>
        </span>` : '');
}

function displayStudents() {
    const tbody = document.querySelector('#students-table tbody');
    if (!tbody) return;

    tbody.innerHTML = '';
    renderStudentPager();

    if (studentsData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center">No students found matching the criteria.</td></tr>';
        return;
    }

    studentsData.forEach((student, index) => {
        const row = tbody.insertRow();
        const formatDate = (dateString) => {
            if (!dateString) return '-';
            try { return new Date(dateString).toLocaleDateString('en-IN'); }
            catch { return '-'; }
        };

        // UI Logic for Status Badges & Buttons
        const isActive = student.isActive !== false; // defaults to true
        
        let statusBadge = '';
        if (isActive) {
            statusBadge = '<span class="status-badge status-active">Active</span>';
        } else {
            let inactiveDetails = '';
            // Who made the student inactive, when and why
            if (student.deactivatedBy && student.deactivatedAt) {
                const deactDate = new Date(student.deactivatedAt).toLocaleString('en-IN', {
                    day: '2-digit', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit'
                });
                inactiveDetails = `
                    <div style="font-size: 11px; color: #ef4444; margin-top: 6px; line-height: 1.3;">
                        <strong>By:</strong> ${escStu(student.deactivatedBy)}<br>
                        <strong>On:</strong> ${deactDate}
                        ${student.deactivatedReason ? `<br><strong>Why:</strong> ${escStu(student.deactivatedReason)}` : ''}
                    </div>`;
            }
            statusBadge = `
                <div style="display: flex; flex-direction: column; align-items: flex-start;">
                    <span class="status-badge status-inactive">Inactive</span>
                    ${inactiveDetails}
                </div>`;
        }
        const histCount = statusHistoryOf(student).length;
        if (histCount) {
            statusBadge += `<button type="button" class="status-hist-link" onclick="showStudentStatusHistory('${student._id}')">History (${histCount})</button>`;
        }
            
        const toggleBtnText = isActive ? 'Deactivate' : 'Activate';
        const toggleBtnStyle = isActive 
            ? 'background: #f59e0b; color: white; border: none;' 
            : 'background: #10b981; color: white; border: none;';

        row.innerHTML = `
            <td>${(stuPage - 1) * STU_PAGE + index + 1}</td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}"><strong>${escStu(student.name)}</strong>${student.rollNo || student.admissionNo ? `<br><span style="font-size:11px;color:#6b7280;font-weight:600">${[student.rollNo ? 'Roll ' + escStu(student.rollNo) : '', student.admissionNo ? 'Adm. ' + escStu(student.admissionNo) : ''].filter(Boolean).join(' · ')}</span>` : ''}${student.joinsIn ? `<br><span title="New admission: starts in ${student.joinsInLabel}, no fees this year" style="display:inline-block;margin-top:4px;padding:2px 8px;border-radius:999px;background:#ede9fe;color:#6d28d9;font-size:11px;font-weight:700;">Joins ${student.joinsInLabel}</span>` : ''}</td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}">${escStu(student.fatherName)}</td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}">${escStu(student.motherName || '-')}</td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}"><strong>${escStu(student.classId?.className || '-')}</strong></td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}">${escStu(student.mobileNo)}${student.whatsappNo ? `<br><span class="wa-chip" title="WhatsApp number: fee reminders go here">WA ${escStu(student.whatsappNo)}</span>` : ''}</td>
            <td style="${!isActive ? 'opacity: 0.6;' : ''}">${formatDate(student.dateOfBirth)}</td>
            <td>${statusBadge}</td>
            <td style="white-space: nowrap;">
                <button onclick="editStudent('${student._id}')">Edit</button>
                <button onclick="toggleStudentStatus('${student._id}', ${isActive})" style="${toggleBtnStyle}">${toggleBtnText}</button>
                <button onclick="deleteStudent('${student._id}')" style="background: #ef4444; color: white; border: none;">Delete</button>
            </td>
        `;
    });
}



function escStu(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Ask why the student is made inactive / active again (required both ways). Resolves with the text.
function askStatusReason(student, deactivating) {
    return new Promise((resolve, reject) => {
        const ov = document.createElement('div');
        ov.id = 'status-reason-modal';
        ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px';
        ov.innerHTML = `<div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.3)">
            <div style="font-weight:800;font-size:1.1rem;color:#1f2937;margin-bottom:6px">${deactivating ? 'Make inactive' : 'Make active again'}: ${escStu(student ? student.name : 'student')}</div>
            <div style="font-size:.85rem;color:#6b7280;margin-bottom:12px">${deactivating
                ? 'They will be hidden from attendance, fee reports and exam lists. Unpaid fees stay visible in Fee Management → Dues Report → Previous session dues.'
                : 'They come back in all active lists. A student who left in an earlier session is not charged this session\'s fees unless added again on the New Session page.'}</div>
            <label style="display:block;font-weight:700;font-size:.85rem;color:#374151;margin-bottom:6px">Reason *</label>
            <textarea id="status-reason-input" class="status-reason-box" maxlength="300" placeholder="${deactivating ? 'e.g. Left the school / TC issued / fees not paid for long' : 'e.g. Came back after leave / wrongly made inactive'}"></textarea>
            <div id="status-reason-err" style="display:none;color:#b91c1c;font-size:.8rem;font-weight:700;margin-top:6px">Please write a reason (at least 3 letters).</div>
            <div style="display:flex;gap:10px;margin-top:16px">
                <button type="button" id="status-reason-cancel" style="flex:1;padding:10px;border-radius:10px;border:none;background:#f3f4f6;color:#374151;font-weight:700;cursor:pointer">Cancel</button>
                <button type="button" id="status-reason-ok" style="flex:1;padding:10px;border-radius:10px;border:none;background:${deactivating ? '#f59e0b' : '#10b981'};color:#fff;font-weight:700;cursor:pointer">${deactivating ? 'Make inactive' : 'Make active'}</button>
            </div></div>`;
        document.body.appendChild(ov);
        const box = ov.querySelector('#status-reason-input');
        setTimeout(() => box.focus(), 50);
        const close = () => ov.remove();
        ov.querySelector('#status-reason-cancel').onclick = () => { close(); reject(new Error('Cancelled')); };
        ov.querySelector('#status-reason-ok').onclick = () => {
            const v = box.value.trim();
            if (v.length < 3) { ov.querySelector('#status-reason-err').style.display = 'block'; box.focus(); return; }
            close(); resolve(v);
        };
    });
}

// Activate / deactivate: reason + the owner's security code (asked only if it is set); the server keeps the history
async function toggleStudentStatus(id, currentStatus) {
    const student = studentsData.find(s => s._id === id);
    let reason;
    try { reason = await askStatusReason(student, currentStatus); } catch (e) { return; }
    try {
        showLoading(`${currentStatus ? 'Deactivating' : 'Activating'} student...`);
        const payload = { isActive: !currentStatus, reason };
        const response = await withSecurityCode(code => apiPut(API_ENDPOINTS.STUDENTS + '/' + id, securityCodeBody(payload, code), true));
        hideLoading();
        if (response.success) {
            showSuccess(currentStatus ? 'Student made inactive' : 'Student made active again');
            await loadStudents(stuPage);
            await loadClasses(); // Refresh counts
            await loadClassStatistics();
        }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// History entries, oldest first. A student made inactive before the history was kept (before Dec 2026)
// has only "deactivatedBy / deactivatedAt": that is shown as one older entry with no reason.
function statusHistoryOf(st) {
    const list = (st.statusHistory || []).slice();
    if (!list.length && st.isActive === false && st.deactivatedAt) {
        list.push({ action: 'deactivate', reason: null, old: true, by: { name: st.deactivatedBy || 'Admin' }, at: st.deactivatedAt });
    }
    return list;
}

// Who made the student inactive / active again, when and why
function showStudentStatusHistory(id) {
    const st = studentsData.find(s => s._id === id);
    if (!st) return;
    const rows = statusHistoryOf(st).reverse().map(h => {
        const when = h.at ? new Date(h.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
        const off = h.action === 'deactivate';
        return `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9">
            <div><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;background:${off ? '#fee2e2' : '#dcfce7'};color:${off ? '#b91c1c' : '#047857'}">${off ? 'Made inactive' : 'Made active'}</span>
            <span style="font-size:12px;color:#6b7280;margin-left:6px">${when} · by ${escStu(h.by && h.by.name ? h.by.name : 'Admin')}</span></div>
            <div style="font-size:13px;color:${h.old ? '#6b7280' : '#111827'};margin-top:4px">${h.old ? 'Reason not recorded (made inactive before the history was kept)' : escStu(h.reason || '-')}</div></div>`;
    }).join('');
    const ov = document.createElement('div');
    ov.id = 'status-history-modal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:20px';
    ov.innerHTML = `<div style="background:#fff;border-radius:16px;max-width:480px;width:100%;max-height:80vh;overflow:auto;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.3)">
        <div style="font-weight:800;font-size:1.1rem;color:#1f2937;margin-bottom:4px">Active / inactive history</div>
        <div style="font-size:.85rem;color:#6b7280;margin-bottom:8px">${escStu(st.name)} · newest first</div>
        ${rows || '<div style="color:#6b7280">No changes yet.</div>'}
        <button type="button" style="margin-top:16px;width:100%;padding:10px;border-radius:10px;border:none;background:#f3f4f6;color:#374151;font-weight:700;cursor:pointer" onclick="this.closest('#status-history-modal').remove()">Close</button></div>`;
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
}

/* ── New admissions of the next session (CEO, Dec 2026) ───────────────────────────────────────
 * New Session page → "Add a new admission" opens this page as part1-basic-info.html?new=next : then
 * everything here is about the next session only. Its new admissions are listed and counted, and a
 * student added here is saved into it (no fees, lists or dues of this session count them).
 * Opened in the normal way, everything is about the current session. So nobody is asked which one.
 */
const NEW_ADMISSIONS = new URLSearchParams(location.search).get('new') === 'next';
const NEW_ADMISSIONS_URL = 'part1-basic-info.html?new=next#students';
let joinChoice = null; // { current, next, currentLabel, nextLabel }: only while the next session is created and not yet switched to

function startNewAdmissions() {
    document.getElementById('section-tabs').style.display = 'none';
    document.getElementById('student-status-filter').value = 'next';
    document.querySelector('.status-filter-wrap').style.display = 'none';
}

/** { classId: number of new admissions of the next session } */
async function newAdmissionCounts() {
    const r = await apiGet(API_ENDPOINTS.STUDENTS + '?isActive=next&limit=9999&_t=' + Date.now(), true), n = {};
    (r.data || []).forEach(s => { const id = s.classId && s.classId._id ? s.classId._id : s.classId; n[id] = (n[id] || 0) + 1; });
    return n;
}

async function loadJoinChoice() {
    try {
        const url = API_ENDPOINTS.STUDENTS.replace(/\/students$/, '/sessions');
        const r = await apiGet(url, true);
        const d = r && r.success ? r.data : null;
        joinChoice = d && d.nextPrepared ? { current: d.current, next: d.next, currentLabel: d.currentLabel, nextLabel: d.nextLabel } : null;
        // the school has switched meanwhile, or the next session is not created: the normal page
        if (NEW_ADMISSIONS && d && !d.nextPrepared) { location.replace('part1-basic-info.html#students'); return; }
        const year = d && (NEW_ADMISSIONS ? d.nextLabel : d.currentLabel);
        if (year) document.getElementById('overview-session').textContent = ' · ' + year;
    } catch (e) {
        joinChoice = null; // no session access: the form stays as before
    }
    const note = document.getElementById('session-note');
    if (!joinChoice) { note.style.display = 'none'; return; }
    note.className = NEW_ADMISSIONS ? 'session-note next' : 'session-note';
    note.innerHTML = NEW_ADMISSIONS
        ? `<b>🟣 New admissions for ${joinChoice.nextLabel}</b><span>Everything on this page is only for ${joinChoice.nextLabel}. Students added here are not shown anywhere in ${joinChoice.currentLabel}.</span><a href="sessions.html">← Back to New Session</a>`
        : `<b>📅 Session ${joinChoice.currentLabel}</b><span>Students added here join now, in ${joinChoice.currentLabel}.</span><a href="${NEW_ADMISSIONS_URL}">New admissions for ${joinChoice.nextLabel} →</a>`;
    note.style.display = '';
    if (NEW_ADMISSIONS) {
        document.getElementById('students-heading').textContent = `🎓 New admissions for ${joinChoice.nextLabel}`;
        document.getElementById('students-list-heading').textContent = `📊 New admissions for ${joinChoice.nextLabel}`;
    }
}

/** The session a student added on this page joins: undefined = the current one. */
function joinsIn() { return NEW_ADMISSIONS && joinChoice ? joinChoice.next : undefined; }

/** A new admission must never be saved into this session because the session was not loaded yet. */
function sessionKnown() {
    if (!NEW_ADMISSIONS || joinChoice) return true;
    showError('The session could not be loaded yet. Check the internet and load the page again.');
    return false;
}

/** Roll no., admission no., gender and blood group from the add / edit form ('' clears a field on edit). */
function cardInputs(pre) {
    const v = id => { const el = document.getElementById(`${pre}-${id}`); return el ? el.value.trim() : undefined; };
    const out = { rollNo: v('roll'), admissionNo: v('admission'), gender: v('gender'), bloodGroup: v('blood') };
    if (pre === 'student') Object.keys(out).forEach(k => { if (!out[k]) delete out[k]; });
    return out;
}
const genderOptions = sel => ['', 'male', 'female', 'other'].map(g => `<option value="${g}" ${(sel || '') === g ? 'selected' : ''}>${g ? g[0].toUpperCase() + g.slice(1) : 'Not given'}</option>`).join('');
const bloodOptions  = sel => ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(g => `<option value="${g}" ${(sel || '') === g ? 'selected' : ''}>${g || 'Not given'}</option>`).join('');

async function handleAddStudent(e) {
    e.preventDefault();

    const nameInput    = document.getElementById('student-name');
    const fatherInput  = document.getElementById('student-father');
    const motherInput  = document.getElementById('student-mother');
    const classInput   = document.getElementById('student-class');
    const mobileInput  = document.getElementById('student-mobile');
    const dobInput     = document.getElementById('student-dob');
    const addressInput = document.getElementById('student-address');
    const waInput      = document.getElementById('student-whatsapp');

    if (!nameInput || !fatherInput || !classInput || !mobileInput) {
        showError('Form error: Required fields not found');
        return;
    }

    const name         = nameInput.value.trim();
    const fatherName   = fatherInput.value.trim();
    const motherName   = motherInput ? motherInput.value.trim() : '';
    const classId      = classInput.value;
    const mobileNo     = mobileInput.value.trim();
    const dateOfBirth  = dobInput ? dobInput.value : '';
    const simpleAddress = addressInput ? addressInput.value.trim() : '';

    if (!name || !fatherName || !classId || !mobileNo) {
        showError('Please fill all required fields');
        return;
    }

    if (!sessionKnown()) return;
    if (!validateMobile(mobileNo)) {
        showError('Please enter a valid 10-digit mobile number starting with 6-9');
        return;
    }
    const whatsappNo = waInput ? waInput.value.trim() : '';
    if (whatsappNo && !validateMobile(whatsappNo)) {
        showError('WhatsApp number must be 10 digits starting with 6-9 (or leave it empty)');
        return;
    }

    try {
        showLoading('Adding student...');
        const response = await apiPost(API_ENDPOINTS.STUDENTS, {
            name,
            fatherName,
            motherName:    motherName   || undefined,
            classId,
            mobileNo,
            dateOfBirth:   dateOfBirth  || undefined,
            simpleAddress: simpleAddress || undefined,
            whatsappNo:    whatsappNo || undefined,
            ...cardInputs('student'),
            joinsIn:       joinsIn()
        }, true);
        hideLoading();

        if (response.success) {
            const classResponse = NEW_ADMISSIONS ? null : await apiGet(API_ENDPOINTS.CLASSES + '/' + classId, true);
            const totalInClass  = NEW_ADMISSIONS ? (await newAdmissionCounts())[classId] || 1 : classResponse.success ? classResponse.data.studentCount : 1;

            showBulkUploadResultsModal({
                className: classesData.find(c => c._id === classId)?.className || 'Class',
                total: 1, successful: 1, failed: 0, totalInClass,
                errors: [], successMessage: response.joinsIn
                    ? `Student added for ${joinChoice ? joinChoice.nextLabel : response.joinsIn} (new admission - no fees this year)`
                    : 'Student added successfully!'
            });

            document.getElementById('add-student-form').reset();
            const studentMobileInput = document.getElementById('student-mobile');
            if (studentMobileInput) studentMobileInput.classList.remove('phone-valid', 'phone-invalid');
            if (waInput) waInput.classList.remove('phone-valid', 'phone-invalid');

            await loadStudents();
            await loadClasses();
            await loadClassStatistics();

        } else if (response.isDuplicate) {
            showBulkUploadResultsModal({
                className: classesData.find(c => c._id === classId)?.className || 'Class',
                total: 1, successful: 0, failed: 1, totalInClass: 0,
                errors: [{ row: 1, message: response.message }]
            });
        }
    } catch (error) {
        hideLoading();
        if (error.message.includes('Duplicate') || error.message.includes('409')) {
            showBulkUploadResultsModal({
                className: 'Class', total: 1, successful: 0, failed: 1, totalInClass: 0,
                errors: [{ row: 1, message: error.message }]
            });
        } else {
            showError(error.message);
        }
    }
}


async function editStudent(id) {
    const student = studentsData.find(s => s._id === id);
    if (!student) return;
    openEditModal('student', id, student);
}

async function deleteStudent(id) {
    const st = studentsData.find(s => s._id === id);
    if (!confirm(`Delete ${st ? st.name : 'this student'}?\n\nThis cannot be undone. A student with fee records cannot be deleted: make them inactive instead.`)) return;
    try {
        showLoading('Deleting student...');
        const response = await withSecurityCode(code => apiDelete(API_ENDPOINTS.STUDENTS + '/' + id, true, securityCodeHeader(code)));
        hideLoading();
        if (response.success) {
            showSuccess(response.message);
            await loadStudents(stuPage);
            await loadClasses();
            await loadClassStatistics();
        }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

// ===================================
// 6. HIERARCHY MANAGEMENT
// ===================================

async function loadHierarchy() {
    try {
        showLoading('Loading hierarchy...');
        const response = await apiGet(API_ENDPOINTS.HIERARCHY, true);
        hideLoading();
        if (response.success && response.data) displayCurrentHierarchy(response.data.numLevels);
    } catch (error) {
        hideLoading();
        console.error('Failed to load hierarchy:', error);
    }
}

async function handleSaveHierarchy(e) {
    e.preventDefault();
    const numLevels = parseInt(document.getElementById('num-levels').value);
    if (!numLevels) { showError('Please select number of levels'); return; }

    try {
        showLoading('Saving hierarchy...');
        const response = await apiPost(API_ENDPOINTS.HIERARCHY, { numLevels }, true);
        hideLoading();
        if (response.success) {
            showSuccess(response.message || 'Hierarchy saved successfully');
            displayCurrentHierarchy(numLevels);
        }
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

function displayCurrentHierarchy(numLevels) {
    const container = document.getElementById('current-hierarchy');
    if (!container) return;

    if (!numLevels || numLevels === 0) {
        container.innerHTML = '<p>No hierarchy defined yet.</p>';
        return;
    }

    let html = '<ul style="list-style-type: none; padding-left: 0;">';
    for (let i = 1; i <= numLevels; i++) {
        html += `<li style="padding: 10px; margin-bottom: 8px; background: white; border-left: 4px solid var(--primary-500); border-radius: 8px;">
            <strong>Level ${i}</strong>
        </li>`;
    }
    html += '</ul>';
    container.innerHTML = html;
}

// ===================================
// EDIT MODAL FUNCTIONS
// ✅ Staff edit modal: designation removed
// ===================================

let currentEditType = null;
let currentEditId   = null;
let currentEditData = null;

function openEditModal(type, id, data) {
    currentEditType = type;
    currentEditId   = id;
    currentEditData = data;

    const modal      = document.getElementById('edit-modal');
    const modalTitle = document.getElementById('modal-title');
    const modalBody  = document.getElementById('modal-body');

    const titles = {
        'designation': 'Edit Designation',
        'class':       'Edit Class',
        'staff':       'Edit Staff Member',
        'subject':     'Edit Subject',
        'student':     'Edit Student'
    };
    modalTitle.textContent = titles[type] || 'Edit Item';

    let fieldsHTML = '';

    switch(type) {
        case 'designation':
            fieldsHTML = `
                <div class="edit-modal-field">
                    <label>Designation Name *</label>
                    <input type="text" id="edit-des-name" value="${escStu(data.name)}" required>
                </div>
            `;
            break;

        case 'class':
            fieldsHTML = `
                <div class="edit-modal-field">
                    <label>Class Name *</label>
                    <input type="text" id="edit-class-name" value="${escStu(data.className)}" required>
                </div>
                <div class="edit-modal-field">
                    <label>Nick Name</label>
                    <input type="text" id="edit-class-nickname" value="${escStu(data.nickname)}">
                </div>
            `;
            break;

        case 'staff':
            fieldsHTML = `
                <div class="edit-modal-field">
                    <label>Name *</label>
                    <input type="text" id="edit-staff-name" value="${escStu(data.name)}" required>
                </div>
                <div class="edit-modal-field">
                    <label>Mobile No * (10 digits)</label>
                    <input type="tel" id="edit-staff-mobile" maxlength="10" value="${escStu(data.mobileNo)}" required class="phone-field">
                </div>
            `;
            break;

        case 'subject':
            fieldsHTML = `
                <div class="edit-modal-field">
                    <label>Subject Name *</label>
                    <input type="text" id="edit-subject-name" value="${escStu(data.subjectName)}" required>
                </div>
            `;
            break;

        case 'student':
            fieldsHTML = `
                <div class="edit-modal-field">
                    <label>Name *</label>
                    <input type="text" id="edit-student-name" value="${escStu(data.name)}" required>
                </div>
                <div class="edit-modal-field">
                    <label>Father Name *</label>
                    <input type="text" id="edit-student-father" value="${escStu(data.fatherName)}" required>
                </div>
                <div class="edit-modal-field">
                    <label>Mother Name</label>
                    <input type="text" id="edit-student-mother" value="${escStu(data.motherName)}">
                </div>
                <div class="edit-modal-field">
                    <label>Class *</label>
                    <select id="edit-student-class" required>
                        ${getClassOptions(data.classId?._id || data.classId)}
                    </select>
                </div>
                <div class="edit-modal-field">
                    <label>Mobile * (10 digits)</label>
                    <input type="tel" id="edit-student-mobile" maxlength="10" value="${escStu(data.mobileNo)}" required class="phone-field">
                </div>
                <div class="edit-modal-field">
                    <label>WhatsApp number (optional)</label>
                    <input type="tel" id="edit-student-whatsapp" maxlength="10" value="${data.whatsappNo || ''}" placeholder="Only if different from mobile" class="phone-field">
                </div>
                <div class="edit-modal-field">
                    <label>Roll No.</label>
                    <input type="text" id="edit-roll" maxlength="20" value="${escStu(data.rollNo)}">
                </div>
                <div class="edit-modal-field">
                    <label>Admission No.</label>
                    <input type="text" id="edit-admission" maxlength="30" value="${escStu(data.admissionNo)}">
                </div>
                <div class="edit-modal-field">
                    <label>Gender</label>
                    <select id="edit-gender">${genderOptions(data.gender)}</select>
                </div>
                <div class="edit-modal-field">
                    <label>Blood group</label>
                    <select id="edit-blood">${bloodOptions(data.bloodGroup)}</select>
                </div>
                <div class="edit-modal-field">
                    <label>Date of Birth</label>
                    <input type="date" id="edit-student-dob" value="${data.dateOfBirth ? data.dateOfBirth.split('T')[0] : ''}">
                </div>
                <div class="edit-modal-field">
                    <label>Address</label>
                    <textarea id="edit-student-address" rows="3">${escStu(data.simpleAddress)}</textarea>
                </div>
            `;
            break;
    }

    modalBody.innerHTML = fieldsHTML + '<div class="edit-modal-field" style="font-size:12px;color:#6b7280">Saving changes needs the owner\'s security code (if it is set).</div>';

    const phoneFields = modalBody.querySelectorAll('.phone-field');
    phoneFields.forEach(field => {
        field.addEventListener('input', function() {
            this.value = this.value.replace(/[^0-9]/g, '');
            if (this.value.length === 10) {
                this.classList.remove('phone-invalid'); this.classList.add('phone-valid');
            } else if (this.value.length > 0) {
                this.classList.remove('phone-valid'); this.classList.add('phone-invalid');
            } else {
                this.classList.remove('phone-valid', 'phone-invalid');
            }
        });
    });

    modal.classList.add('show');
}

function closeEditModal() {
    const modal = document.getElementById('edit-modal');
    modal.classList.remove('show');
    currentEditType = null;
    currentEditId   = null;
    currentEditData = null;
}

async function saveEdit() {
    if (!currentEditType || !currentEditId) return;

    try {
        let updatedData = {};
        let response;

        switch(currentEditType) {
            case 'designation':
                updatedData = { name: document.getElementById('edit-des-name').value };
                showLoading('Updating designation...');
                response = await withSecurityCode(code => apiPut(API_ENDPOINTS.DESIGNATIONS + '/' + currentEditId, securityCodeBody(updatedData, code), true));
                hideLoading();
                if (response.success) { showSuccess(response.message); loadDesignations(); }
                break;

            case 'class':
                updatedData = {
                    className: document.getElementById('edit-class-name').value,
                    nickname:  document.getElementById('edit-class-nickname').value || null
                };
                showLoading('Updating class...');
                response = await withSecurityCode(code => apiPut(API_ENDPOINTS.CLASSES + '/' + currentEditId, securityCodeBody(updatedData, code), true));
                hideLoading();
                if (response.success) {
                    showSuccess(response.message);
                    await loadClasses();
                    await loadClassStatistics();
                }
                break;

            case 'staff':
                const mobileInput = document.getElementById('edit-staff-mobile');
                if (mobileInput.value.length !== 10) {
                    alert('Please enter a valid 10-digit mobile number');
                    return;
                }
                updatedData = {
                    name:     document.getElementById('edit-staff-name').value,
                    mobileNo: mobileInput.value
                };
                showLoading('Updating staff...');
                response = await withSecurityCode(code => apiPut(API_ENDPOINTS.STAFF + '/' + currentEditId, securityCodeBody(updatedData, code), true));
                hideLoading();
                if (response.success) { showSuccess(response.message); loadStaff(); }
                break;

            case 'subject':
                updatedData = { subjectName: document.getElementById('edit-subject-name').value };
                showLoading('Updating subject...');
                response = await withSecurityCode(code => apiPut(API_ENDPOINTS.SUBJECTS + '/' + currentEditId, securityCodeBody(updatedData, code), true));
                hideLoading();
                if (response.success) { showSuccess(response.message); loadSubjects(); }
                break;

            case 'student':
                const studentMobileInput = document.getElementById('edit-student-mobile');
                if (studentMobileInput.value.length !== 10) {
                    alert('Please enter a valid 10-digit mobile number');
                    return;
                }
                const editWa = (document.getElementById('edit-student-whatsapp')?.value || '').trim();
                if (editWa && !validateMobile(editWa)) {
                    alert('WhatsApp number must be 10 digits starting with 6-9 (or leave it empty)');
                    return;
                }
                updatedData = {
                    name:          document.getElementById('edit-student-name').value,
                    fatherName:    document.getElementById('edit-student-father').value,
                    motherName:    document.getElementById('edit-student-mother').value.trim(),      // '' = cleared
                    classId:       document.getElementById('edit-student-class').value,
                    mobileNo:      studentMobileInput.value,
                    whatsappNo:    editWa,
                    dateOfBirth:   document.getElementById('edit-student-dob').value,
                    simpleAddress: document.getElementById('edit-student-address').value.trim(),
                    ...cardInputs('edit')
                };
                showLoading('Updating student...');
                // any change needs the owner's security code (asked only if the server wants it)
                response = await withSecurityCode(code => apiPut(API_ENDPOINTS.STUDENTS + '/' + currentEditId, securityCodeBody(updatedData, code), true));
                hideLoading();
                if (response.success) {
                    showSuccess(response.message);
                    await loadStudents(stuPage);
                    await loadClasses();
                    await loadClassStatistics();
                }
                break;
        }

        closeEditModal();
    } catch (error) {
        hideLoading();
        showError(error.message);
    }
}

function getClassOptions(selectedClass) {
    let options = '<option value="">-- Select Class --</option>';
    classesData.forEach(cls => {
        const selected = cls._id === selectedClass ? 'selected' : '';
        options += `<option value="${cls._id}" ${selected}>${escStu(cls.nickname ? `${cls.className} (${cls.nickname})` : cls.className)}</option>`;
    });
    return options;
}

document.addEventListener('click', function(e) {
    const modal = document.getElementById('upload-results-modal');
    if (e.target === modal) closeUploadModal();
});


// ===================================
// CLASS STUDENTS MODAL
// The whole class at once + live search filter (a class of 60 used to show and PRINT only its first 50)
// ===================================

const CSM_PAGE_SIZE = 1000;
let csmState = {
    classId:    '',
    className:  '',
    nickname:   '',
    page:       1,
    totalPages: 1,
    totalCount: 0,
    allLoaded:  [],   // all fetched students for current page-set
    filtered:   [],   // after search filter
    searchTerm: ''
};

async function openClassStudentsModal(classId) {
    const cls = classStatistics.find(c => c._id === classId) || classesData.find(c => c._id === classId) || {};
    const className = cls.className || '', nickname = cls.nickname || '';
    // Reset state
    csmState = {
        classId, className, nickname,
        page: 1, totalPages: 1, totalCount: 0,
        allLoaded: [], filtered: [], searchTerm: ''
    };

    // Clear search input
    const searchEl = document.getElementById('csm-search');
    if (searchEl) searchEl.value = '';

    // Set title
    document.getElementById('csm-title').textContent =
        nickname ? `${className} (${nickname})` : className;
    document.getElementById('csm-subtitle').textContent = 'Loading...';

    // Show modal
    const modal = document.getElementById('class-students-modal');
    modal.style.display = 'flex';

    // Show loading state
    document.getElementById('csm-body').innerHTML = `
        <div style="text-align:center;padding:50px 20px;color:#94a3b8;">
            <div style="font-size:36px;margin-bottom:12px;">⏳</div>
            <div style="font-size:15px;font-weight:600;">Loading students...</div>
        </div>`;
    document.getElementById('csm-pagination').style.display = 'none';

    await csmFetchPage(1);
}

async function csmFetchPage(page) {
    try {
        const token = localStorage.getItem('token');
        const url = `${API_ENDPOINTS.STUDENTS}?classId=${csmState.classId}&isActive=${NEW_ADMISSIONS ? 'next' : 'true'}&limit=${CSM_PAGE_SIZE}&page=${page}&sortBy=name&sortOrder=asc`;

        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();

        if (!data.success) {
            csmShowError('Failed to load students.');
            return;
        }

        // Update state
        csmState.page       = page;
        csmState.allLoaded  = data.data || [];
        csmState.totalCount = data.pagination?.totalRecords ?? data.data.length;
        csmState.totalPages = data.pagination?.totalPages   ?? 1;
        csmState.searchTerm = (document.getElementById('csm-search')?.value || '').trim().toLowerCase();
        csmState.filtered   = csmApplySearch(csmState.allLoaded, csmState.searchTerm);

        // Update subtitle
        document.getElementById('csm-subtitle').textContent =
            NEW_ADMISSIONS ? `${csmState.totalCount} new admission${csmState.totalCount !== 1 ? 's' : ''}${joinChoice ? ' for ' + joinChoice.nextLabel : ''}`
                : `${csmState.totalCount} student${csmState.totalCount !== 1 ? 's' : ''} total`;

        csmRenderList();
        csmRenderPagination();

    } catch (err) {
        csmShowError('Network error: ' + err.message);
    }
}

function csmApplySearch(students, term) {
    if (!term) return students;
    return students.filter(s =>
        s.name?.toLowerCase().includes(term)       ||
        s.fatherName?.toLowerCase().includes(term) ||
        s.mobileNo?.includes(term)
    );
}

function filterModalStudents() {
    const term = (document.getElementById('csm-search')?.value || '').trim().toLowerCase();
    csmState.searchTerm = term;
    csmState.filtered   = csmApplySearch(csmState.allLoaded, term);
    csmRenderList();
}

function csmRenderList() {
    const body = document.getElementById('csm-body');
    const list = csmState.filtered;

    if (list.length === 0) {
        body.innerHTML = `
            <div style="text-align:center;padding:50px 20px;color:#94a3b8;">
                <div style="font-size:36px;margin-bottom:12px;">🔍</div>
                <div style="font-size:15px;font-weight:600;">
                    ${csmState.searchTerm ? 'No students match your search.' : 'No students in this class yet.'}
                </div>
            </div>`;
        return;
    }

    // Calculate display index offset for current page
    const pageOffset = (csmState.page - 1) * CSM_PAGE_SIZE;

body.innerHTML = `
    <div style="text-align:right; margin-bottom:12px;">
        <button onclick="printClassStudents()" style="
            background:linear-gradient(135deg,#1d4ed8,#3b82f6);
            color:#fff; border:none; padding:9px 18px;
            border-radius:10px; font-size:13px; font-weight:700;
            cursor:pointer; display:inline-flex; align-items:center; gap:7px;
            transition:opacity 0.2s;"
            onmouseover="this.style.opacity='0.85'"
            onmouseout="this.style.opacity='1'">
            🖨️ Print / Save PDF
        </button>
    </div>
    ${list.map((s, i) => `
        <div style="
            display:flex; align-items:center; gap:14px;
            padding:13px 15px; margin-bottom:9px;
            background:#f8fafc; border-radius:13px;
            border-left:4px solid #3b82f6;
            transition:background 0.15s;"
            onmouseover="this.style.background='#eff6ff'"
            onmouseout="this.style.background='#f8fafc'">
            <div style="
                width:36px; height:36px; border-radius:50%;
                background:linear-gradient(135deg,#1d4ed8,#3b82f6);
                color:#fff; display:flex; align-items:center; justify-content:center;
                font-weight:800; font-size:13px; flex-shrink:0; letter-spacing:-0.5px;">
                ${pageOffset + i + 1}
            </div>
            <div style="flex:1; min-width:0;">
                <div style="font-weight:700;color:#0f172a;font-size:15px;
                    white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${escStu(s.name)}
                </div>
                <div style="font-size:12px;color:#64748b;margin-top:2px;">
                    Father: <span style="font-weight:600;color:#475569;">${escStu(s.fatherName)}</span>
                </div>
            </div>
            <div style="
                font-size:12px; font-weight:700; color:#1d4ed8;
                background:#dbeafe; padding:6px 11px;
                border-radius:20px; white-space:nowrap; flex-shrink:0;">
                📞 ${escStu(s.mobileNo)}
            </div>
        </div>
    `).join('')}`;
}

function csmRenderPagination() {
    const pag     = document.getElementById('csm-pagination');
    const info    = document.getElementById('csm-page-info');
    const prevBtn = document.getElementById('csm-prev-btn');
    const nextBtn = document.getElementById('csm-next-btn');

    if (csmState.totalPages <= 1) {
        pag.style.display = 'none';
        return;
    }

    pag.style.display = 'flex';

    const start = (csmState.page - 1) * CSM_PAGE_SIZE + 1;
    const end   = Math.min(csmState.page * CSM_PAGE_SIZE, csmState.totalCount);
    info.textContent = `Showing ${start}–${end} of ${csmState.totalCount}`;

    prevBtn.disabled = csmState.page <= 1;
    nextBtn.disabled = csmState.page >= csmState.totalPages;
    prevBtn.style.opacity = csmState.page <= 1 ? '0.4' : '1';
    nextBtn.style.opacity = csmState.page >= csmState.totalPages ? '0.4' : '1';
}

async function csmChangePage(delta) {
    const newPage = csmState.page + delta;
    if (newPage < 1 || newPage > csmState.totalPages) return;

    // Clear search when changing pages
    const searchEl = document.getElementById('csm-search');
    if (searchEl) searchEl.value = '';
    csmState.searchTerm = '';

    document.getElementById('csm-body').innerHTML = `
        <div style="text-align:center;padding:50px 20px;color:#94a3b8;">
            <div style="font-size:36px;margin-bottom:12px;">⏳</div>
            <div style="font-size:15px;font-weight:600;">Loading page ${newPage}...</div>
        </div>`;

    await csmFetchPage(newPage);
}

function csmShowError(msg) {
    document.getElementById('csm-body').innerHTML = `
        <div style="text-align:center;padding:50px 20px;color:#dc2626;">
            <div style="font-size:36px;margin-bottom:12px;">❌</div>
            <div style="font-size:15px;font-weight:600;">${escStu(msg)}</div>
        </div>`;
    document.getElementById('csm-subtitle').textContent = 'Error';
}

function printClassStudents() {
    const title    = document.getElementById('csm-title')?.textContent  || 'Class';
    const subtitle = document.getElementById('csm-subtitle')?.textContent || '';
    const list     = csmState.filtered;

    if (list.length === 0) return;

    const pageOffset = (csmState.page - 1) * CSM_PAGE_SIZE;

    const rows = list.map((s, i) => `
        <tr>
            <td>${pageOffset + i + 1}</td>
            <td>${escStu(s.name)}</td>
            <td>${escStu(s.fatherName)}</td>
            <td>${escStu(s.mobileNo)}</td>
        </tr>
    `).join('');

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <title>${escStu(title)} - Student List</title>
            <style>
                * { margin:0; padding:0; box-sizing:border-box; }
                body { font-family: 'Segoe UI', sans-serif; padding:32px; color:#0f172a; }

                .header { margin-bottom:24px; }
                .header h2 {
                    font-size:22px; font-weight:800; color:#1d4ed8; margin-bottom:4px;
                }
                .header p { font-size:13px; color:#64748b; }

                table {
                    width:100%; border-collapse:collapse; font-size:13px;
                }
                thead tr {
                    background:#1d4ed8; color:#fff;
                }
                thead th {
                    padding:11px 14px; text-align:left;
                    font-weight:700; letter-spacing:0.05em; font-size:12px;
                    text-transform:uppercase;
                }
                tbody tr:nth-child(even) { background:#f1f5f9; }
                tbody tr:nth-child(odd)  { background:#ffffff; }
                tbody td {
                    padding:10px 14px; border-bottom:1px solid #e2e8f0;
                    color:#1e293b;
                }
                tbody td:first-child {
                    font-weight:700; color:#1d4ed8; width:48px; text-align:center;
                }

                .footer {
                    margin-top:20px; font-size:11px;
                    color:#94a3b8; text-align:right;
                }

                @media print {
                    body { padding:20px; }
                    @page { margin:15mm; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h2>${escStu(title)}</h2>
                <p>${escStu(subtitle)}</p>
            </div>
            <table>
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Student Name</th>
                        <th>Father Name</th>
                        <th>Mobile No</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
            <div class="footer">
                Generated on ${new Date().toLocaleDateString('en-IN', {
                    day:'2-digit', month:'long', year:'numeric'
                })}
            </div>
            <script>
                window.onload = function() { window.print(); }
            <\/script>
        </body>
        </html>
    `;

    const win = window.open('', '_blank');
    if (!win) { showError('The browser blocked the print window. Please allow pop-ups for this site.'); return; }
    win.document.write(html);
    win.document.close();
}

function closeClassStudentsModal() {
    document.getElementById('class-students-modal').style.display = 'none';
}

// Close on backdrop click
document.addEventListener('click', function(e) {
    const modal = document.getElementById('class-students-modal');
    if (e.target === modal) closeClassStudentsModal();
});

console.log('✅ basic-info.js loaded — isActive filter + tab reload fixed');