/* ClassTrack - single page app (plain JavaScript, no build step, no server) */
'use strict';

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monthStr = () => todayStr().slice(0, 7);
const monthName = (ym) => new Date(ym + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: 'numeric' });
const dateNice = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dmy = (d) => { const [y, m, dd] = d.split('-'); return `${dd}-${m}-${y}`; };
const shiftDate = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const state = { user: null, classes: [], hasPassword: false };

// All data calls go to the browser-side data layer (js/api.js).
async function api(path, opts = {}) {
  try {
    return await LocalApi.call(path, opts.method || 'GET', opts.body);
  } catch (e) {
    if (e.status === 401 && !opts.noAuth) { showAuth(); throw new Error('Please log in.'); }
    throw e;
  }
}

let toastTimer;
function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, isErr ? 4500 : 2500);
}
const fail = (e) => { if (e.message !== 'Please log in.') toast(e.message, true); };
window.addEventListener('ct-save-error', () => toast('Could not save! Your browser storage is full or blocked. Download a backup now.', true));

function openModal(title, html, { wide = false } = {}) {
  $('#modal-box').className = 'modal-box' + (wide ? ' wide' : '');
  $('#modal-box').innerHTML = `<div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>${html}`;
  $('#modal').classList.remove('hidden');
  const first = $('#modal-box input:not([type=hidden]), #modal-box select');
  if (first && !wide) first.focus();
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-box').innerHTML = ''; $('#modal-box').onclick = null; }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeModal();
  const r = e.target.closest('[data-receipt]');
  if (r) printReceipt(r.dataset.receipt).catch(fail);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function confirmBox(message, okLabel = 'Delete') {
  return new Promise((resolve) => {
    openModal('Are you sure?', `<p>${esc(message)}</p><div class="modal-foot"><button class="btn ghost" data-close id="c-no">Cancel</button><button class="btn danger" id="c-yes">${esc(okLabel)}</button></div>`);
    $('#c-yes').onclick = () => { closeModal(); resolve(true); };
    $('#c-no').onclick = () => resolve(false);
  });
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());
const classOptions = (sel, all) => (all ? '<option value="">All classes</option>' : '') +
  state.classes.map((c) => `<option value="${c.id}" ${String(sel) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const pctPill = (p) => p === null || p === undefined ? '<span class="pill gray">-</span>'
  : `<span class="pill ${p >= 75 ? 'green' : p >= 50 ? 'amber' : 'red'}">${p}%</span>`;
const pendPill = (n) => n > 0 ? `<span class="pill red">${money(n)} due</span>` : n < 0 ? `<span class="pill blue">Advance ${money(-n)}</span>` : '<span class="pill green">Paid up</span>';
const noClassesHtml = '<div class="card empty">Create a class first, then add students to it.<br><a class="btn" href="#/classes">Add a class</a></div>';

async function loadClasses() { state.classes = await api('/classes'); }

// ---------- download / print helpers ----------
function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Opens a clean page the teacher can print or "Save as PDF".
function printDoc(title, bodyHtml, { landscape = false, size = '' } = {}) {
  const w = window.open('', '_blank');
  if (!w) { toast('Please allow pop-ups for this site, then try again.', true); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
@page{size:${size || 'A4'} ${landscape ? 'landscape' : 'portrait'};margin:12mm}
body{font-family:"Segoe UI",system-ui,Arial,sans-serif;color:#1d2622;margin:0;padding:16px;font-size:13px}
h1{font-size:20px;margin:0 0 2px;color:#1f5f4a}.sub{color:#555;margin:0 0 12px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #cfd8d3;padding:4px 6px;text-align:left}
th{background:#1f5f4a;color:#fff;font-size:11px}tr:nth-child(even) td{background:#f3f1ec}
td.c,th.c{text-align:center;padding:4px 2px}td.r,th.r{text-align:right}
.bar{position:sticky;top:0;background:#fff;padding:8px 0 12px;display:flex;gap:8px}
.bar button{font:inherit;font-weight:600;padding:8px 16px;border-radius:8px;border:1px solid #1f5f4a;background:#1f5f4a;color:#fff;cursor:pointer}
.bar span{color:#555;align-self:center}
.receipt{max-width:460px;margin:0 auto;border:2px solid #1f5f4a;border-radius:10px;padding:24px}
.receipt h1{text-align:center;font-size:22px}.receipt .tag{text-align:center;color:#555;letter-spacing:.1em;margin-bottom:16px}
.receipt dl{display:grid;grid-template-columns:130px 1fr;gap:6px 10px;margin:0}.receipt dt{color:#555}.receipt dd{margin:0;font-weight:600}
.amt{background:#eef5f1;color:#1f5f4a;font-size:18px;font-weight:700;padding:12px 14px;border-radius:8px;margin:16px 0 10px}
.sign{margin-top:48px;text-align:right;color:#555}
@media print{.bar{display:none}body{padding:0}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Print / Save as PDF</button><span>Tip: choose “Save as PDF” as the printer to get a PDF file.</span></div>
${bodyHtml}</body></html>`);
  w.document.close();
}

async function printReceipt(id) {
  const d = await api(`/payments/${id}/receipt`);
  const f = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  printDoc(d.receipt_no, `<div class="receipt"><h1>${esc(d.institute)}</h1><div class="tag">FEE RECEIPT</div>
    <dl><dt>Receipt No.</dt><dd>${esc(d.receipt_no)}</dd><dt>Date</dt><dd>${esc(dmy(d.paid_on))}</dd>
    <dt>Student</dt><dd>${esc(d.student)}</dd><dt>Class</dt><dd>${esc(d.class_name)}</dd>
    ${d.guardian ? `<dt>Guardian</dt><dd>${esc(d.guardian)}</dd>` : ''}
    <dt>Fee for month</dt><dd>${esc(d.month_label)}</dd><dt>Payment mode</dt><dd>${esc(d.mode)}</dd>
    ${d.note ? `<dt>Note</dt><dd>${esc(d.note)}</dd>` : ''}</dl>
    <div class="amt">Amount received: Rs. ${f(d.amount)}</div>
    <div style="color:#555">Balance pending after this payment: Rs. ${f(d.pending)}</div>
    <div class="sign">Received with thanks<br>Teacher's signature</div></div>`, { size: 'A5' });
}

function reportCsv(d) {
  const e = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [d.columns.map((c) => e(c.label)).join(',')];
  d.rows.forEach((r) => lines.push(d.columns.map((c) => e(r[c.key])).join(',')));
  return '\ufeff' + lines.join('\r\n');
}
function reportPrint(d, institute) {
  const cls = (c) => (c.align === 'right' ? 'r' : c.align === 'center' ? 'c' : '');
  const num = ['fee', 'paid', 'month_balance', 'total_pending'];
  const body = `<h1>${esc(institute)} – ${esc(d.title)}</h1><p class="sub">${esc(d.subtitle)}</p>
    <table><thead><tr>${d.columns.map((c) => `<th class="${cls(c)}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
    ${d.rows.map((r) => `<tr>${d.columns.map((c) => `<td class="${cls(c)}">${esc(num.includes(c.key) ? Number(r[c.key]).toLocaleString('en-IN') : r[c.key])}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${d.columns.length}">No records found.</td></tr>`}
    </tbody></table>
    ${d.totals ? `<p><strong>Collected for this month: Rs. ${d.totals.paid.toLocaleString('en-IN')} &nbsp;·&nbsp; Total pending (all months): Rs. ${d.totals.pending.toLocaleString('en-IN')}</strong></p>` : ''}`;
  printDoc(d.title, body, { landscape: !!d.landscape });
}

// ---------- first-time setup / unlock ----------
function showAuth() {
  $('#app').classList.add('hidden');
  $('#auth').classList.remove('hidden');
  api('/auth/status', { noAuth: true }).then((s) => {
    const form = $('#auth-form');
    $('#auth-error').textContent = '';
    if (s.setup_needed) {
      $('#auth-title').textContent = 'Welcome to ClassTrack';
      $('#auth-sub').textContent = 'Set up once. Your records are saved privately in this browser.';
      form.innerHTML = `
        <div class="field"><label for="a-name">Your name</label><input id="a-name" name="name" required maxlength="100" autocomplete="name"></div>
        <div class="field"><label for="a-inst">School / class name (printed on receipts)</label><input id="a-inst" name="institute_name" required maxlength="150" placeholder="e.g. Sunrise Tuition Classes"></div>
        <div class="field"><label for="a-pass">Password lock (optional, 4+ characters)</label><input id="a-pass" name="password" type="password" minlength="4" autocomplete="new-password" placeholder="Leave empty for no password"></div>
        <button class="btn" type="submit">Start using ClassTrack</button>`;
      form.onsubmit = (e) => submitAuth(e, '/auth/setup');
    } else {
      $('#auth-title').textContent = 'Enter your password';
      $('#auth-sub').textContent = 'ClassTrack is locked.';
      form.innerHTML = `
        <div class="field"><label for="a-pass">Password</label><input id="a-pass" name="password" type="password" required autocomplete="current-password"></div>
        <button class="btn" type="submit">Unlock</button>`;
      form.onsubmit = (e) => submitAuth(e, '/auth/login');
      $('#a-pass').focus();
    }
  });
}

async function submitAuth(e, path) {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    await api(path, { method: 'POST', body: formData(e.target), noAuth: true });
    await startApp();
  } catch (err) { $('#auth-error').textContent = err.message; }
  btn.disabled = false;
}

async function startApp() {
  const s = await api('/auth/status', { noAuth: true });
  if (!s.user) return showAuth();
  state.user = s.user;
  state.hasPassword = s.has_password;
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#logout').classList.toggle('hidden', !s.has_password);
  $('#brand-name').textContent = s.user.institute_name;
  $('#top-user').textContent = s.user.name;
  document.title = s.user.institute_name + ' – ClassTrack';
  await loadClasses();
  if (!location.hash || location.hash === '#/') location.hash = '#/dashboard';
  route();
}

$('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST', noAuth: true }); state.user = null; showAuth(); };

// ---------- router ----------
const routes = { dashboard, attendance, students, fees, classes, reports, settings };
const titles = { dashboard: 'Dashboard', attendance: 'Attendance', students: 'Students', fees: 'Fees', classes: 'Classes', reports: 'Reports', settings: 'Backup & Settings' };

function route() {
  if (!state.user) return;
  const name = (location.hash.replace('#/', '').split('?')[0]) || 'dashboard';
  const fn = routes[name] || dashboard;
  const key = routes[name] ? name : 'dashboard';
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === key));
  $('#page-title').textContent = titles[key];
  closeMenu();
  $('#view').onclick = null;
  $('#view').innerHTML = '<p class="muted">Loading…</p>';
  Promise.resolve(fn()).catch((e) => { if (e.message !== 'Please log in.') $('#view').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; });
}
window.addEventListener('hashchange', route);

const openMenu = () => { $('#side').classList.add('open'); $('#scrim').classList.add('open'); };
const closeMenu = () => { $('#side').classList.remove('open'); $('#scrim').classList.remove('open'); };
$('#menu').onclick = openMenu;
$('#scrim').onclick = closeMenu;

// ---------- dashboard ----------
async function dashboard() {
  const d = await api('/dashboard');
  const t = d.today;
  const marked = t.present + t.absent + t.leave;
  const seg = (k, n) => `<i class="${k}" style="width:${d.students ? (n / d.students) * 100 : 0}%"></i>`;
  const daysSince = d.last_backup ? Math.floor((new Date(todayStr()) - new Date(d.last_backup)) / 864e5) : null;
  const needBackup = d.students > 0 && (daysSince === null || daysSince >= 14);
  const list = (items, kind) => items.length ? items.map((s) => `
      <div class="list-row"><div><a class="n" href="#/students" data-open="${s.id}">${esc(s.name)}</a><div class="muted" style="font-size:13px">${esc(s.class_name)}${s.phone ? ' · ' + esc(s.phone) : ''}</div></div>
      <div>${kind === 'due' ? `<span class="pill red">${money(s.pending)}</span>` : pctPill(s.att_pct)}</div></div>`).join('')
    : `<p class="muted">${kind === 'due' ? 'No pending fees. 🎉' : 'Nobody is below ' + d.low_threshold + '% this month.'}</p>`;

  $('#view').innerHTML = `
    ${needBackup ? `<div class="notice"><span><strong>Save a backup copy.</strong> ${daysSince === null ? 'You have not downloaded a backup yet.' : `Your last backup was ${daysSince} days ago.`} Your records live only in this browser, so a backup protects you if the phone or browser is reset.</span><a class="btn sm" href="#/settings">Back up now</a></div>` : ''}
    ${d.students === 0 ? `<div class="card empty" style="margin-bottom:1rem">Welcome! Start by adding a class, then your students.<br><a class="btn" href="#/classes">Add a class</a></div>` : ''}
    <div class="grid stats">
      <div class="card stat"><div class="k">Students</div><div class="v">${d.students}</div><div class="s">${d.classes} class${d.classes === 1 ? '' : 'es'}</div></div>
      <div class="card stat"><div class="k">Present today</div><div class="v">${t.present}<span class="muted" style="font-size:1rem"> / ${d.students}</span></div><div class="s">${t.unmarked} not marked yet</div></div>
      <div class="card stat"><div class="k">Collected in ${monthName(d.month)}</div><div class="v">${money(d.collected_this_month)}</div></div>
      <div class="card stat"><div class="k">Total pending fees</div><div class="v" style="color:var(--red)">${money(d.total_dues)}</div><div class="s">${d.overdue_count} student${d.overdue_count === 1 ? '' : 's'}</div></div>
    </div>
    <div class="card" style="margin-bottom:1rem">
      <div class="att-head"><h2 style="margin:0">Today · ${dateNice(d.date)}</h2><a class="btn sm" href="#/attendance">Mark attendance</a></div>
      <div class="bar">${seg('P', t.present)}${seg('A', t.absent)}${seg('L', t.leave)}</div>
      <div class="att-counts"><span class="pill green">Present ${t.present}</span><span class="pill red">Absent ${t.absent}</span><span class="pill amber">Leave ${t.leave}</span><span class="pill gray">Not marked ${t.unmarked}</span></div>
      ${marked === 0 && d.students ? '<p class="muted" style="margin:.7rem 0 0">Attendance has not been marked today.</p>' : ''}
    </div>
    <div class="grid two">
      <div class="card"><div class="att-head"><h2 style="margin:0">Pending fees</h2><a class="btn ghost sm" href="#/fees">View all</a></div>${list(d.overdue, 'due')}</div>
      <div class="card"><div class="att-head"><h2 style="margin:0">Low attendance (this month)</h2></div>${list(d.low_attendance, 'att')}</div>
    </div>`;
  $('#view').onclick = (e) => { const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); studentDetail(a.dataset.open); } };
}

// ---------- attendance ----------
async function attendance() {
  if (!state.classes.length) { $('#view').innerHTML = noClassesHtml; return; }
  let classId = Number(store.get('att_class', 0));
  if (!state.classes.some((c) => c.id === classId)) classId = state.classes[0].id;
  let date = todayStr();
  let rows = [];
  let dirty = false;

  $('#view').innerHTML = `
    <div class="toolbar">
      <div class="field fixed"><label for="att-class">Class</label><select id="att-class">${classOptions(classId)}</select></div>
      <div class="field"><label for="att-date">Date</label>
        <div style="display:flex;gap:.3rem"><button class="icon-btn" id="d-prev" aria-label="Previous day">‹</button>
        <input type="date" id="att-date" value="${date}" max="${todayStr()}" style="width:auto"><button class="icon-btn" id="d-next" aria-label="Next day">›</button></div></div>
      <button class="btn ghost" id="att-today">Today</button>
    </div>
    <div id="att-body"></div>`;

  const body = $('#att-body');
  const refreshCounts = () => {
    const c = { P: 0, A: 0, L: 0, none: 0 };
    rows.forEach((r) => { c[r.status || 'none']++; });
    $('#att-counts').innerHTML = `<span class="pill green">Present ${c.P}</span><span class="pill red">Absent ${c.A}</span><span class="pill amber">Leave ${c.L}</span><span class="pill gray">Not marked ${c.none}</span>`;
  };

  async function load() {
    if (dirty && !(await confirmBox('You have unsaved changes. Leave without saving?', 'Discard'))) { $('#att-class').value = classId; $('#att-date').value = date; return; }
    classId = Number($('#att-class').value);
    date = $('#att-date').value || todayStr();
    store.set('att_class', classId);
    body.innerHTML = '<p class="muted">Loading…</p>';
    const d = await api(`/attendance?class_id=${classId}&date=${date}`);
    rows = d.students;
    dirty = false;
    render();
  }

  function render() {
    if (!rows.length) { body.innerHTML = '<div class="card empty">No students in this class yet.<br><a class="btn" href="#/students">Add students</a></div>'; return; }
    body.innerHTML = `
      <div class="att-head"><strong>${dateNice(date)}</strong><div class="att-counts" id="att-counts"></div></div>
      <div class="card" style="padding:0" id="att-list">
        ${rows.map((r, i) => `<div class="att-row"><div class="att-name">${r.roll_no ? `<small>${esc(r.roll_no)}</small>` : ''}${esc(r.name)}</div>
          <div class="seg" data-i="${i}">${['P', 'A', 'L'].map((s) => `<button class="${s} ${r.status === s ? 'on' : ''}" data-s="${s}" aria-label="${{ P: 'Present', A: 'Absent', L: 'Leave' }[s]}" title="${{ P: 'Present', A: 'Absent', L: 'Leave' }[s]}">${s}</button>`).join('')}</div></div>`).join('')}
      </div>
      <div class="savebar"><button class="btn ghost" id="all-p">Mark all present</button><button class="btn ghost" id="clear">Clear</button><span class="spacer"></span><button class="btn" id="save">Save attendance</button></div>`;
    refreshCounts();
  }

  body.onclick = async (e) => {
    const b = e.target.closest('.seg button');
    if (b) {
      const i = Number(b.parentElement.dataset.i);
      rows[i].status = rows[i].status === b.dataset.s ? null : b.dataset.s;
      b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.s === rows[i].status));
      dirty = true; refreshCounts(); return;
    }
    if (e.target.id === 'all-p') { rows.forEach((r) => { r.status = 'P'; }); dirty = true; render(); }
    if (e.target.id === 'clear') { rows.forEach((r) => { r.status = null; }); dirty = true; render(); }
    if (e.target.id === 'save') {
      e.target.disabled = true;
      try {
        await api('/attendance', { method: 'POST', body: { class_id: classId, date, records: rows.map((r) => ({ student_id: r.id, status: r.status })) } });
        dirty = false; toast('Attendance saved ✓');
      } catch (err) { fail(err); }
      e.target.disabled = false;
    }
  };
  $('#att-class').onchange = () => load().catch(fail);
  $('#att-date').onchange = () => load().catch(fail);
  $('#d-prev').onclick = () => { $('#att-date').value = shiftDate($('#att-date').value || todayStr(), -1); load().catch(fail); };
  $('#d-next').onclick = () => { const n = shiftDate($('#att-date').value || todayStr(), 1); if (n <= todayStr()) { $('#att-date').value = n; load().catch(fail); } };
  $('#att-today').onclick = () => { $('#att-date').value = todayStr(); load().catch(fail); };
  window.onbeforeunload = () => (dirty ? true : undefined);
  window.addEventListener('hashchange', () => { window.onbeforeunload = null; }, { once: true });
  await load();
}

// ---------- students ----------
async function students() {
  let classId = store.get('stu_class', '');
  if (classId && !state.classes.some((c) => String(c.id) === classId)) classId = '';
  let q = '', status = 'active';

  $('#view').innerHTML = `
    <div class="toolbar">
      <div class="field grow"><label for="s-q">Search</label><input id="s-q" type="search" placeholder="Name, roll no, phone…"></div>
      <div class="field fixed"><label for="s-class">Class</label><select id="s-class">${classOptions(classId, true)}</select></div>
      <div class="field fixed"><label for="s-status">Show</label><select id="s-status"><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option></select></div>
      <button class="btn" id="s-add">+ Add student</button>
    </div>
    <div id="s-list"></div>`;

  async function load() {
    const params = new URLSearchParams({ status });
    if (classId) params.set('class_id', classId);
    if (q) params.set('q', q);
    const rows = await api('/students?' + params);
    const box = $('#s-list');
    if (!rows.length) {
      box.innerHTML = `<div class="card empty">${q || classId ? 'No students match.' : 'No students yet.'}${state.classes.length ? '' : '<br><a class="btn" href="#/classes">Add a class first</a>'}</div>`;
      return;
    }
    box.innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Roll</th><th>Name</th><th class="hide-sm">Class</th><th>Attendance (${monthName(monthStr())})</th><th>Fees</th><th></th></tr></thead><tbody>
      ${rows.map((s) => `<tr class="click" data-id="${s.id}"><td>${esc(s.roll_no || '')}</td>
        <td><strong>${esc(s.name)}</strong>${s.active ? '' : ' <span class="pill gray">inactive</span>'}<div class="muted" style="font-size:12px">${esc(s.phone || '')}</div></td>
        <td class="hide-sm">${esc(s.class_name)}</td><td>${pctPill(s.att_pct)}</td><td>${pendPill(s.pending)}</td>
        <td class="actions"><button class="btn sm" data-pay="${s.id}">Add payment</button></td></tr>`).join('')}
      </tbody></table></div><p class="muted" style="font-size:13px">${rows.length} student${rows.length === 1 ? '' : 's'}. Tap a row to see attendance and fee history.</p>`;
  }

  let timer;
  $('#s-q').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { q = e.target.value.trim(); load().catch(fail); }, 250); };
  $('#s-class').onchange = (e) => { classId = e.target.value; store.set('stu_class', classId); load().catch(fail); };
  $('#s-status').onchange = (e) => { status = e.target.value; load().catch(fail); };
  $('#s-add').onclick = () => studentForm();
  $('#s-list').onclick = (e) => {
    const pay = e.target.closest('[data-pay]');
    if (pay) return paymentForm(Number(pay.dataset.pay));
    const tr = e.target.closest('tr[data-id]');
    if (tr) studentDetail(tr.dataset.id);
  };
  await load();
}

function studentForm(s) {
  if (!state.classes.length) return toast('Create a class first.', true);
  const edit = !!s;
  s = s || { name: '', class_id: Number(store.get('stu_class', 0)) || state.classes[0].id, roll_no: '', guardian_name: '', phone: '', joined_on: todayStr(), active: 1 };
  if (!edit) s.monthly_fee = (state.classes.find((c) => c.id === s.class_id) || state.classes[0]).monthly_fee;
  openModal(edit ? 'Edit student' : 'Add student', `
    <form id="sf">
      <div class="field"><label for="f-name">Student name *</label><input id="f-name" name="name" required maxlength="100" value="${esc(s.name)}"></div>
      <div class="row">
        <div class="field"><label for="f-class">Class *</label><select id="f-class" name="class_id">${classOptions(s.class_id)}</select></div>
        <div class="field"><label for="f-roll">Roll no.</label><input id="f-roll" name="roll_no" maxlength="20" value="${esc(s.roll_no || '')}"></div>
      </div>
      <div class="row">
        <div class="field"><label for="f-guard">Parent / guardian</label><input id="f-guard" name="guardian_name" maxlength="100" value="${esc(s.guardian_name || '')}"></div>
        <div class="field"><label for="f-phone">Phone</label><input id="f-phone" name="phone" type="tel" maxlength="20" value="${esc(s.phone || '')}"></div>
      </div>
      <div class="row">
        <div class="field"><label for="f-fee">Monthly fee (₹) *</label><input id="f-fee" name="monthly_fee" type="number" min="0" step="0.01" required value="${s.monthly_fee}"></div>
        <div class="field"><label for="f-join">Joining date *</label><input id="f-join" name="joined_on" type="date" required value="${s.joined_on}"></div>
      </div>
      <label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Active student (inactive students are hidden from attendance and dues)</label>
      <p class="error" id="sf-err"></p>
      <div class="modal-foot">
        ${edit ? '<button type="button" class="btn danger" id="sf-del" style="margin-right:auto">Delete</button>' : ''}
        <button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">${edit ? 'Save changes' : 'Add student'}</button>
      </div>
    </form>`);
  let feeTouched = edit;
  $('#f-fee').oninput = () => { feeTouched = true; };
  $('#f-class').onchange = (e) => { if (!feeTouched) $('#f-fee').value = state.classes.find((c) => String(c.id) === e.target.value).monthly_fee; };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const body = formData(e.target);
    body.active = e.target.active.checked;
    try {
      await api(edit ? `/students/${s.id}` : '/students', { method: edit ? 'PUT' : 'POST', body });
      closeModal(); toast(edit ? 'Student updated ✓' : 'Student added ✓');
      await loadClasses(); refreshView();
    } catch (err) { $('#sf-err').textContent = err.message; }
  };
  if (edit) $('#sf-del').onclick = async () => {
    if (!(await confirmBox(`Delete ${s.name}? Their attendance and payment records will also be deleted. (Tip: mark the student Inactive to keep the history.)`))) return;
    try { await api(`/students/${s.id}`, { method: 'DELETE' }); toast('Student deleted'); closeModal(); refreshView(); } catch (err) { fail(err); }
  };
}

const refreshView = () => route();

async function studentDetail(id, month = monthStr()) {
  const d = await api(`/students/${id}?month=${month}`).catch((e) => { fail(e); return null; });
  if (!d) return;
  const s = d.student;
  const byDay = {};
  d.attendance.forEach((a) => { byDay[Number(a.att_date.slice(8))] = a.status; });
  const chips = Array.from({ length: d.days_in_month }, (_, i) => `<div class="chip ${byDay[i + 1] || ''}" title="${dmy(`${month}-${pad(i + 1)}`)}">${byDay[i + 1] || i + 1}</div>`).join('');
  openModal(s.name, `
    <dl class="kv" style="margin-bottom:1rem">
      <dt>Class</dt><dd>${esc(s.class_name)}${s.roll_no ? ' · Roll ' + esc(s.roll_no) : ''}</dd>
      ${s.guardian_name ? `<dt>Guardian</dt><dd>${esc(s.guardian_name)}</dd>` : ''}
      ${s.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></dd>` : ''}
      <dt>Monthly fee</dt><dd>${money(s.monthly_fee)} <span class="muted">(since ${dmy(s.joined_on)})</span></dd>
    </dl>
    <div class="grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:1rem">
      <div class="card stat" style="padding:.8rem"><div class="k">Paid so far</div><div class="v" style="font-size:1.2rem">${money(s.paid)}</div></div>
      <div class="card stat" style="padding:.8rem"><div class="k">Total due</div><div class="v" style="font-size:1.2rem">${money(s.total_due)}</div></div>
      <div class="card stat" style="padding:.8rem"><div class="k">${s.pending < 0 ? 'Advance' : 'Pending'}</div><div class="v ${s.pending > 0 ? 'neg' : 'pos'}" style="font-size:1.2rem">${money(Math.abs(s.pending))}</div></div>
    </div>

    <div class="att-head"><h3>Attendance</h3>
      <div style="display:flex;gap:.4rem;align-items:center"><input type="month" id="sd-month" value="${month}" style="width:auto" max="${monthStr()}"> ${pctPill(s.att_pct)}</div></div>
    <div class="chips" style="margin-bottom:.4rem">${chips}</div>
    <p class="muted" style="font-size:13px;margin:0 0 1rem">Present ${s.present} · Absent ${s.absent} · Leave ${s.leave_days}</p>

    <h3 style="margin-bottom:.5rem">Fee history</h3>
    <div class="tbl-wrap" style="margin-bottom:1rem"><table><thead><tr><th>Month</th><th class="right">Fee</th><th class="right">Paid</th><th class="right">Balance</th></tr></thead><tbody>
      ${d.ledger.map((l) => `<tr><td>${monthName(l.month)}</td><td class="right">${money(l.fee)}</td><td class="right">${money(l.paid)}</td>
        <td class="right ${l.balance > 0 ? 'neg' : l.balance < 0 ? 'pos' : ''}">${l.balance > 0 ? money(l.balance) : l.balance < 0 ? money(-l.balance) + ' adv.' : '✓'}</td></tr>`).join('')}
    </tbody></table></div>

    <h3 style="margin-bottom:.5rem">Payments</h3>
    ${d.payments.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>For</th><th>Mode</th><th class="right">Amount</th><th></th></tr></thead><tbody>
      ${d.payments.map((p) => `<tr><td>${dmy(p.paid_on)}</td><td>${monthName(p.month_for)}</td><td>${esc(p.mode)}</td><td class="right">${money(p.amount)}</td>
        <td class="actions"><button class="btn sm ghost" data-receipt="${p.id}">Receipt</button><button class="btn sm danger" data-delpay="${p.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No payments recorded yet.</p>'}
    <div class="modal-foot"><button class="btn ghost" id="sd-edit">Edit student</button><button class="btn" id="sd-pay">Add payment</button></div>`, { wide: true });

  $('#sd-month').onchange = (e) => e.target.value && studentDetail(id, e.target.value);
  $('#sd-edit').onclick = () => studentForm(s);
  $('#sd-pay').onclick = () => paymentForm(s.id);
  $('#modal-box').onclick = async (e) => {
    const del = e.target.closest('[data-delpay]');
    if (!del) return;
    if (!(await confirmBox('Delete this payment record? The pending balance will go up by this amount.'))) return;
    try { await api(`/payments/${del.dataset.delpay}`, { method: 'DELETE' }); toast('Payment deleted'); refreshView(); studentDetail(id, month); } catch (err) { fail(err); }
  };
}

// ---------- fees ----------
async function fees() {
  let tab = store.get('fee_tab', 'dues');
  let classId = '', month = monthStr(), allMonths = false;

  $('#view').innerHTML = `
    <div class="tabs"><button data-t="dues">Pending fees</button><button data-t="payments">Payments received</button></div>
    <div class="toolbar">
      <div class="field fixed"><label for="fe-class">Class</label><select id="fe-class">${classOptions('', true)}</select></div>
      <div class="field fixed" id="fe-month-wrap"><label for="fe-month">Month received</label><input type="month" id="fe-month" value="${month}"></div>
      <label class="check" id="fe-all-wrap" style="margin-bottom:.6rem"><input type="checkbox" id="fe-all"> All months</label>
      <span class="spacer"></span><button class="btn" id="fe-add">+ Record payment</button>
    </div>
    <div id="fe-body"></div>`;

  async function load() {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    $('#fe-month-wrap').classList.toggle('hidden', tab !== 'payments');
    $('#fe-all-wrap').classList.toggle('hidden', tab !== 'payments');
    const body = $('#fe-body');
    if (tab === 'dues') {
      const rows = (await api('/students' + (classId ? `?class_id=${classId}` : ''))).filter((s) => s.pending > 0).sort((a, b) => b.pending - a.pending);
      const total = rows.reduce((x, s) => x + s.pending, 0);
      body.innerHTML = rows.length ? `
        <p style="margin:0 0 .8rem"><strong>${rows.length}</strong> student${rows.length === 1 ? '' : 's'} with pending fees · total <strong class="neg">${money(total)}</strong></p>
        <div class="tbl-wrap"><table><thead><tr><th>Student</th><th class="hide-sm">Class</th><th class="hide-sm">Phone</th><th class="right">Due so far</th><th class="right">Paid</th><th class="right">Pending</th><th></th></tr></thead><tbody>
        ${rows.map((s) => `<tr><td><a href="#" data-open="${s.id}"><strong>${esc(s.name)}</strong></a></td><td class="hide-sm">${esc(s.class_name)}</td>
          <td class="hide-sm">${s.phone ? `<a href="tel:${esc(s.phone)}">${esc(s.phone)}</a>` : ''}</td>
          <td class="right">${money(s.total_due)}</td><td class="right">${money(s.paid)}</td><td class="right neg">${money(s.pending)}</td>
          <td class="actions"><button class="btn sm" data-pay="${s.id}">Collect</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="card empty">🎉 No pending fees.</div>';
    } else {
      const p = new URLSearchParams();
      if (classId) p.set('class_id', classId);
      if (!allMonths && month) p.set('month', month);
      const d = await api('/payments?' + p);
      body.innerHTML = d.payments.length ? `
        <p style="margin:0 0 .8rem"><strong>${d.payments.length}</strong> payment${d.payments.length === 1 ? '' : 's'} · total <strong class="pos">${money(d.total)}</strong></p>
        <div class="tbl-wrap"><table><thead><tr><th>Date</th><th class="hide-sm">Receipt</th><th>Student</th><th class="hide-sm">Class</th><th>Fee for</th><th class="hide-sm">Mode</th><th class="right">Amount</th><th></th></tr></thead><tbody>
        ${d.payments.map((x) => `<tr><td>${dmy(x.paid_on)}</td><td class="hide-sm">${esc(x.receipt_no)}</td><td><a href="#" data-open="${x.student_id}"><strong>${esc(x.student_name)}</strong></a></td>
          <td class="hide-sm">${esc(x.class_name)}</td><td>${monthName(x.month_for)}</td><td class="hide-sm">${esc(x.mode)}</td><td class="right">${money(x.amount)}</td>
          <td class="actions"><button class="btn sm ghost" data-receipt="${x.id}">Receipt</button><button class="btn sm danger" data-delpay="${x.id}">Delete</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="card empty">No payments found for this selection.</div>';
    }
  }

  $('#view').onclick = async (e) => {
    const t = e.target.closest('.tabs button');
    if (t) { tab = t.dataset.t; store.set('fee_tab', tab); return load().catch(fail); }
    const pay = e.target.closest('[data-pay]');
    if (pay) return paymentForm(Number(pay.dataset.pay));
    const open = e.target.closest('[data-open]');
    if (open) { e.preventDefault(); return studentDetail(open.dataset.open); }
    const del = e.target.closest('[data-delpay]');
    if (del && (await confirmBox('Delete this payment record?'))) {
      try { await api(`/payments/${del.dataset.delpay}`, { method: 'DELETE' }); toast('Payment deleted'); load(); } catch (err) { fail(err); }
    }
  };
  $('#fe-class').onchange = (e) => { classId = e.target.value; load().catch(fail); };
  $('#fe-month').onchange = (e) => { month = e.target.value; load().catch(fail); };
  $('#fe-all').onchange = (e) => { allMonths = e.target.checked; $('#fe-month').disabled = allMonths; load().catch(fail); };
  $('#fe-add').onclick = () => paymentForm();
  await load();
}

async function paymentForm(studentId) {
  const list = await api('/students').catch((e) => { fail(e); return []; });
  if (!list.length) return toast('Add a student first.', true);
  const sel = list.find((s) => s.id === studentId) || list[0];
  openModal('Record payment', `
    <form id="pf">
      <div class="field"><label for="p-stu">Student *</label>
        <select id="p-stu" name="student_id">${list.map((s) => `<option value="${s.id}" ${s.id === sel.id ? 'selected' : ''}>${esc(s.name)} — ${esc(s.class_name)}</option>`).join('')}</select></div>
      <p class="muted" id="p-info" style="margin:-.4rem 0 .9rem;font-size:13px"></p>
      <div class="row">
        <div class="field"><label for="p-amt">Amount (₹) *</label><input id="p-amt" name="amount" type="number" min="1" step="0.01" required></div>
        <div class="field"><label for="p-date">Payment date *</label><input id="p-date" name="paid_on" type="date" required value="${todayStr()}" max="${todayStr()}"></div>
      </div>
      <div class="row">
        <div class="field"><label for="p-month">Fee for month *</label><input id="p-month" name="month_for" type="month" required value="${monthStr()}"></div>
        <div class="field"><label for="p-mode">Mode</label><select id="p-mode" name="mode"><option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option><option>Cheque</option><option>Other</option></select></div>
      </div>
      <div class="field"><label for="p-note">Note (optional)</label><input id="p-note" name="note" maxlength="255"></div>
      <p class="error" id="pf-err"></p>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Save payment</button></div>
    </form>`);
  const info = () => {
    const s = list.find((x) => String(x.id) === $('#p-stu').value);
    $('#p-info').textContent = s.pending > 0 ? `Pending: ${money(s.pending)} (monthly fee ${money(s.monthly_fee)})` : s.pending < 0 ? `Paid in advance: ${money(-s.pending)}` : `All fees paid up (monthly fee ${money(s.monthly_fee)})`;
    $('#p-amt').value = s.pending > 0 ? Math.min(s.pending, s.monthly_fee > 0 ? s.monthly_fee : s.pending) : s.monthly_fee || '';
  };
  $('#p-stu').onchange = info; info();
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/payments', { method: 'POST', body: formData(e.target) });
      refreshView();
      openModal('Payment saved ✓', `<p>Receipt <strong>${esc(r.receipt_no)}</strong> has been created.</p>
        <div class="modal-foot"><button class="btn ghost" data-close>Done</button><button class="btn" data-receipt="${r.id}">Open receipt (print / PDF)</button></div>`);
    } catch (err) { $('#pf-err').textContent = err.message; }
  };
}

// ---------- classes ----------
async function classes() {
  await loadClasses();
  const rows = state.classes;
  $('#view').innerHTML = `
    <div class="toolbar"><span class="spacer"></span><button class="btn" id="c-add">+ Add class</button></div>
    ${rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Class</th><th class="hide-sm">Schedule</th><th class="right">Monthly fee</th><th class="right">Students</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td class="hide-sm">${esc(c.schedule || '')}</td><td class="right">${money(c.monthly_fee)}</td><td class="right">${c.students}</td>
        <td class="actions"><button class="btn sm ghost" data-edit="${c.id}">Edit</button><button class="btn sm danger" data-del="${c.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">No classes yet. A class (or batch) groups students who pay the same fee, like "Class 8 - Maths".</div>'}`;
  $('#c-add').onclick = () => classForm();
  $('#view').onclick = async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) return classForm(rows.find((c) => c.id === Number(ed.dataset.edit)));
    const del = e.target.closest('[data-del]');
    if (del && (await confirmBox('Delete this class? (Only possible when it has no students.)'))) {
      try { await api(`/classes/${del.dataset.del}`, { method: 'DELETE' }); toast('Class deleted'); route(); } catch (err) { fail(err); }
    }
  };
}

function classForm(c) {
  const edit = !!c;
  c = c || { name: '', monthly_fee: '', schedule: '' };
  openModal(edit ? 'Edit class' : 'Add class', `
    <form id="cf">
      <div class="field"><label for="c-name">Class / batch name *</label><input id="c-name" name="name" required maxlength="100" value="${esc(c.name)}" placeholder="e.g. Class 8 - Maths"></div>
      <div class="field"><label for="c-fee">Default monthly fee (₹) *</label><input id="c-fee" name="monthly_fee" type="number" min="0" step="0.01" required value="${c.monthly_fee}"></div>
      <div class="field"><label for="c-sch">Schedule (optional)</label><input id="c-sch" name="schedule" maxlength="150" value="${esc(c.schedule || '')}" placeholder="e.g. Mon-Fri, 5 pm"></div>
      ${edit ? '<p class="muted" style="font-size:13px">Changing the fee here does not change fees of students already added.</p>' : ''}
      <p class="error" id="cf-err"></p>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Save</button></div>
    </form>`);
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(edit ? `/classes/${c.id}` : '/classes', { method: edit ? 'PUT' : 'POST', body: formData(e.target) });
      closeModal(); toast('Class saved ✓'); route();
    } catch (err) { $('#cf-err').textContent = err.message; }
  };
}

// ---------- reports ----------
async function reports() {
  let current = null;
  $('#view').innerHTML = `
    <div class="toolbar">
      <div class="field fixed"><label for="r-type">Report</label><select id="r-type"><option value="attendance">Monthly attendance</option><option value="fees">Monthly fees</option></select></div>
      <div class="field fixed"><label for="r-class">Class</label><select id="r-class">${classOptions('', true)}</select></div>
      <div class="field fixed"><label for="r-month">Month</label><input id="r-month" type="month" value="${monthStr()}"></div>
      <button class="btn" id="r-show">Show</button>
      <button class="btn ghost" id="r-csv">Download CSV</button>
      <button class="btn ghost" id="r-pdf">Print / PDF</button>
    </div>
    <div id="r-body"></div>`;

  async function show() {
    if (!$('#r-month').value) return toast('Choose a month.', true);
    const type = $('#r-type').value;
    const d = await api(`/reports/${type}?class_id=${$('#r-class').value}&month=${$('#r-month').value}`);
    current = { d, type };
    const cell = (c, v) => {
      if (type === 'attendance' && /^d\d+$/.test(c.key)) return `<td style="text-align:center;padding:.4rem .25rem">${v ? `<span class="chip ${v}" style="width:24px;height:24px;font-size:11px;margin:auto">${v}</span>` : '<span class="muted">·</span>'}</td>`;
      if (['fee', 'paid', 'month_balance', 'total_pending'].includes(c.key)) return `<td class="right">${money(v)}</td>`;
      if (c.key === 'status') return `<td><span class="pill ${v === 'Paid' ? 'green' : v === 'Partly paid' ? 'amber' : 'red'}">${esc(v)}</span></td>`;
      return `<td>${esc(v)}</td>`;
    };
    $('#r-body').innerHTML = `<div class="card" style="margin-bottom:.8rem"><strong>${esc(d.title)}</strong><div class="muted">${esc(d.subtitle)}</div>
      ${d.totals ? `<div style="margin-top:.5rem">Collected for this month: <strong class="pos">${money(d.totals.paid)}</strong> · Total pending (all months): <strong class="neg">${money(d.totals.pending)}</strong></div>` : ''}</div>
      ${d.rows.length ? `<div class="tbl-wrap"><table><thead><tr>${d.columns.map((c) => `<th class="${c.align === 'right' ? 'right' : ''}" ${/^d\d+$/.test(c.key) ? 'style="text-align:center;padding:.6rem .25rem"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${d.rows.map((r) => `<tr>${d.columns.map((c) => cell(c, r[c.key])).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="card empty">No students found.</div>'}`;
  }
  ['r-type', 'r-class', 'r-month'].forEach((id) => { $('#' + id).onchange = () => show().catch(fail); });
  $('#r-show').onclick = () => show().catch(fail);
  $('#r-csv').onclick = async () => { await show(); downloadFile(`${current.type}-${current.d.month}.csv`, reportCsv(current.d), 'text/csv;charset=utf-8'); };
  $('#r-pdf').onclick = async () => { await show(); reportPrint(current.d, state.user.institute_name); };
  await show();
}

// ---------- backup & settings ----------
async function settings() {
  const u = state.user;
  const dash = await api('/dashboard');
  $('#view').innerHTML = `
    <div class="card" style="margin-bottom:1rem"><h2>Backup &amp; restore</h2>
      <p style="margin-top:0">All your records are saved <strong>inside this browser on this device</strong>. Nothing is sent to the internet. Download a backup file regularly and keep it safe (Google Drive, email to yourself, pen drive).</p>
      <p class="muted" style="font-size:14px">Last backup: <strong>${dash.last_backup ? dmy(dash.last_backup) : 'never'}</strong></p>
      <div style="display:flex;gap:.6rem;flex-wrap:wrap">
        <button class="btn" id="bk-dl">Download backup</button>
        <button class="btn ghost" id="bk-up">Restore from backup file</button>
        <input type="file" id="bk-file" accept=".json,application/json" class="hidden">
      </div>
      <p class="muted" style="font-size:13px;margin-bottom:0">To use ClassTrack on a new phone or computer: open the website there, finish the setup, then choose “Restore from backup file”.</p>
    </div>
    <div class="grid two">
      <form class="card" id="st-prof"><h2>Profile</h2>
        <div class="field"><label for="st-name">Your name</label><input id="st-name" name="name" required maxlength="100" value="${esc(u.name)}"></div>
        <div class="field"><label for="st-inst">School / class name (shown on receipts)</label><input id="st-inst" name="institute_name" required maxlength="150" value="${esc(u.institute_name)}"></div>
        <button class="btn" type="submit">Save profile</button></form>
      <form class="card" id="st-pass"><h2>Password lock</h2>
        <p class="muted" style="margin-top:0;font-size:14px">${state.hasPassword ? 'ClassTrack asks for a password when opened. This keeps casual visitors out; it does not encrypt your data.' : 'No password is set. Anyone using this browser can open your records.'}</p>
        ${state.hasPassword ? '<div class="field"><label for="st-cur">Current password</label><input id="st-cur" name="current" type="password" required autocomplete="current-password"></div>' : ''}
        <div class="field"><label for="st-new">${state.hasPassword ? 'New password' : 'Set a password'} (4+ characters)</label><input id="st-new" name="new_password" type="password" minlength="4" required autocomplete="new-password"></div>
        <div style="display:flex;gap:.6rem;flex-wrap:wrap"><button class="btn" type="submit">${state.hasPassword ? 'Change password' : 'Set password'}</button>
        ${state.hasPassword ? '<button class="btn danger" type="button" id="pw-remove">Remove password</button>' : ''}</div></form>
    </div>
    <div class="card" style="margin-top:1rem"><h2>How the numbers are worked out</h2>
      <ul style="margin:0;padding-left:1.2rem;line-height:1.7">
        <li><strong>Attendance %</strong> = Present ÷ (Present + Absent) for the month. Leave days are not counted against the student.</li>
        <li><strong>Fees due</strong> = monthly fee × number of months since joining (the joining month counts).</li>
        <li><strong>Pending</strong> = fees due − total payments received. If it is below zero, the student has paid in advance.</li>
      </ul></div>
    <div class="card" style="margin-top:1rem"><h2>Start fresh</h2>
      <p style="margin-top:0" class="muted">Deletes all classes, students, attendance and payments from this browser. Download a backup first.</p>
      <button class="btn danger" id="reset">Delete all data</button></div>`;

  $('#bk-dl').onclick = async () => {
    try {
      const data = await api('/backup');
      downloadFile(`classtrack-backup-${todayStr()}.json`, JSON.stringify(data), 'application/json');
      toast('Backup downloaded ✓'); setTimeout(settings, 300);
    } catch (e) { fail(e); }
  };
  $('#bk-up').onclick = () => $('#bk-file').click();
  $('#bk-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!(await confirmBox('Restoring replaces ALL records currently in this browser with the ones in the file. Continue?', 'Restore'))) return;
      const r = await api('/restore', { method: 'POST', body: { data } });
      await loadClasses(); toast(`Restored ${r.students} students ✓`); route();
    } catch (err) { toast(err instanceof SyntaxError ? 'This file is not a valid ClassTrack backup.' : err.message, true); }
    e.target.value = '';
  };
  $('#st-prof').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/auth/profile', { method: 'PUT', body: formData(e.target) }); toast('Profile saved ✓'); await startApp(); } catch (err) { fail(err); }
  };
  $('#st-pass').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/auth/password', { method: 'POST', body: formData(e.target) }); toast('Password saved ✓'); await startApp(); location.hash = '#/settings'; } catch (err) { fail(err); }
  };
  const rm = $('#pw-remove');
  if (rm) rm.onclick = async () => {
    const cur = $('#st-cur').value;
    if (!cur) return toast('Type your current password first.', true);
    try { await api('/auth/remove-password', { method: 'POST', body: { current: cur } }); toast('Password removed'); await startApp(); location.hash = '#/settings'; } catch (err) { fail(err); }
  };
  $('#reset').onclick = async () => {
    if (!(await confirmBox('Delete ALL classes, students, attendance and payments from this browser? This cannot be undone.', 'Delete everything'))) return;
    try { await api('/reset', { method: 'POST' }); await loadClasses(); toast('All data deleted'); location.hash = '#/dashboard'; route(); } catch (err) { fail(err); }
  };
}

// ---------- boot ----------
LocalApi.init().then(() => {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ignore */ }
  return startApp();
}).catch(() => showAuth());

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
