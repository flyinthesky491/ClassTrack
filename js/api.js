/* ClassTrack data layer.
 * Everything runs inside the teacher's browser. Data is stored in IndexedDB
 * (with a localStorage fallback). No server, no account, no cost.
 * app.js talks to this file through LocalApi.call(path, method, body),
 * using the same paths the old server had (/students, /payments, ...).
 */
'use strict';
(function () {
  const DB_NAME = 'classtrack-db', STORE = 'kv', KEY = 'data', LS_KEY = 'classtrack_data_v1';
  let data = null;
  let queue = Promise.resolve();

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const bad = (m) => new HttpError(400, m);

  const blank = () => ({
    v: 1,
    settings: { setupDone: false, name: '', institute: 'My Classes', pwHash: null, pwSalt: null, lastBackup: null },
    seq: { class: 0, student: 0, payment: 0 },
    classes: [], students: [], attendance: {}, payments: [],
  });

  // ---------- storage ----------
  function idb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no indexedDB'));
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function load() {
    let d;
    try {
      const db = await idb();
      d = await new Promise((res, rej) => {
        const r = db.transaction(STORE).objectStore(STORE).get(KEY);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    } catch { /* fall through */ }
    if (!d) { try { const s = localStorage.getItem(LS_KEY); if (s) d = JSON.parse(s); } catch { /* ignore */ } }
    data = d || blank();
  }
  function save() {
    queue = queue.then(async () => {
      try {
        const db = await idb();
        await new Promise((res, rej) => {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(data, KEY);
          tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
        });
      } catch {
        try { localStorage.setItem(LS_KEY, JSON.stringify(data)); }
        catch { window.dispatchEvent(new Event('ct-save-error')); }
      }
    });
    return queue;
  }

  // ---------- helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thisMonth = () => today().slice(0, 7);
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00'));
  const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
  const monthRange = (ym) => { const [y, m] = ym.split('-').map(Number); const days = new Date(y, m, 0).getDate(); return { from: `${ym}-01`, to: `${ym}-${pad(days)}`, days }; };
  const monthsCount = (joined, upTo) => { const [jy, jm] = joined.slice(0, 7).split('-').map(Number); const [uy, um] = upTo.split('-').map(Number); return Math.max(0, (uy - jy) * 12 + (um - jm) + 1); };
  const listMonths = (from, to) => { const out = []; let [y, m] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${pad(m)}`); if (++m > 12) { m = 1; y++; } } return out; };
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const clean = (v, max) => { if (v === undefined || v === null) return null; const s = String(v).trim(); return s === '' ? null : s.slice(0, max); };
  const monthTitle = (ym) => new Date(ym + '-01T00:00:00').toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const receiptNo = (id) => 'RCPT-' + String(id).padStart(5, '0');
  const MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Other'];

  async function hash(pw, salt) {
    const enc = new TextEncoder().encode(salt + ':' + pw);
    if (window.crypto && crypto.subtle) {
      const b = await crypto.subtle.digest('SHA-256', enc);
      return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
    }
    let h = 5381; for (const c of enc) h = ((h * 33) ^ c) >>> 0; return 'x' + h;
  }
  const newSalt = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

  const unlocked = () => { try { return sessionStorage.getItem('ct_unlocked') === '1'; } catch { return false; } };
  const setUnlocked = (v) => { try { v ? sessionStorage.setItem('ct_unlocked', '1') : sessionStorage.removeItem('ct_unlocked'); } catch { /* ignore */ } };
  const user = () => ({ name: data.settings.name, institute_name: data.settings.institute });
  const loggedIn = () => data.settings.setupDone && (!data.settings.pwHash || unlocked());

  // ---------- stats (same rules as before) ----------
  function studentStats({ classId, search, month, status = 'active', id } = {}) {
    month = month || thisMonth();
    const { from, to } = monthRange(month);
    const paid = {};
    data.payments.forEach((p) => { paid[p.student_id] = (paid[p.student_id] || 0) + p.amount; });
    const att = {};
    for (const date of Object.keys(data.attendance)) {
      if (date < from || date > to) continue;
      const day = data.attendance[date];
      for (const sid of Object.keys(day)) {
        const a = att[sid] = att[sid] || { P: 0, A: 0, L: 0 };
        a[day[sid]]++;
      }
    }
    const cname = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
    const now = thisMonth();
    const q = (search || '').toLowerCase();
    let rows = data.students.filter((s) => {
      if (id && s.id !== id) return false;
      if (classId && s.class_id !== classId) return false;
      if (status === 'active' && !s.active) return false;
      if (status === 'inactive' && s.active) return false;
      if (q && ![s.name, s.roll_no, s.guardian_name, s.phone].some((v) => (v || '').toLowerCase().includes(q))) return false;
      return true;
    });
    rows = rows.map((s) => {
      const a = att[s.id] || { P: 0, A: 0, L: 0 };
      const counted = a.P + a.A;
      const due = round2(monthsCount(s.joined_on, now) * s.monthly_fee);
      const p = round2(paid[s.id] || 0);
      return {
        ...s, class_name: cname[s.class_id] || '', paid: p,
        present: a.P, absent: a.A, leave_days: a.L,
        att_pct: counted ? Math.round((a.P / counted) * 1000) / 10 : null,
        months_due: monthsCount(s.joined_on, now), total_due: due, pending: round2(due - p),
      };
    });
    const rollKey = (r) => { const n = parseFloat(r); return isNaN(n) ? [1, 0, r || ''] : [0, n, r]; };
    rows.sort((a, b) => {
      if (a.class_name !== b.class_name) return a.class_name.localeCompare(b.class_name);
      const x = rollKey(a.roll_no), y = rollKey(b.roll_no);
      if (x[0] !== y[0]) return x[0] - y[0];
      if (x[1] !== y[1]) return x[1] - y[1];
      return String(x[2]).localeCompare(String(y[2])) || a.name.localeCompare(b.name);
    });
    return rows;
  }

  // ---------- handlers ----------
  function parseClass(b) {
    const name = clean(b.name, 100); const fee = Number(b.monthly_fee);
    if (!name) throw bad('Class name is required.');
    if (!(fee >= 0)) throw bad('Monthly fee must be zero or more.');
    return { name, monthly_fee: fee, schedule: clean(b.schedule, 150) };
  }
  const classNameTaken = (name, exceptId) => data.classes.some((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());

  function parseStudent(b) {
    const name = clean(b.name, 100);
    if (!name) throw bad('Student name is required.');
    const class_id = Number(b.class_id);
    if (!data.classes.some((c) => c.id === class_id)) throw bad('Please choose a class.');
    const fee = Number(b.monthly_fee);
    if (!(fee >= 0)) throw bad('Monthly fee must be zero or more.');
    const joined = b.joined_on || today();
    if (!isDate(joined)) throw bad('Joining date is not valid.');
    return { name, class_id, roll_no: clean(b.roll_no, 20), guardian_name: clean(b.guardian_name, 100), phone: clean(b.phone, 20), monthly_fee: fee, joined_on: joined, active: b.active === false || b.active === 0 ? 0 : 1 };
  }

  function dashboard() {
    const students = studentStats({});
    const date = today();
    const t = { P: 0, A: 0, L: 0 };
    const activeIds = new Set(students.map((s) => s.id));
    const day = data.attendance[date] || {};
    Object.keys(day).forEach((sid) => { if (activeIds.has(Number(sid))) t[day[sid]]++; });
    const { from, to } = monthRange(thisMonth());
    const collected = data.payments.filter((p) => p.paid_on >= from && p.paid_on <= to).reduce((s, p) => s + p.amount, 0);
    const overdue = students.filter((s) => s.pending > 0).sort((a, b) => b.pending - a.pending);
    const low = students.filter((s) => s.att_pct !== null && s.att_pct < 75).sort((a, b) => a.att_pct - b.att_pct);
    const pick = (s) => ({ id: s.id, name: s.name, class_name: s.class_name, att_pct: s.att_pct, pending: s.pending, phone: s.phone });
    return {
      date, month: thisMonth(), low_threshold: 75, classes: data.classes.length, students: students.length,
      today: { present: t.P, absent: t.A, leave: t.L, unmarked: Math.max(0, students.length - t.P - t.A - t.L) },
      collected_this_month: round2(collected), total_dues: round2(overdue.reduce((s, x) => s + x.pending, 0)),
      overdue_count: overdue.length, low_count: low.length,
      overdue: overdue.slice(0, 8).map(pick), low_attendance: low.slice(0, 8).map(pick),
      last_backup: data.settings.lastBackup,
    };
  }

  function reportAttendance(q) {
    const month = isMonth(q.get('month')) ? q.get('month') : thisMonth();
    const classId = Number(q.get('class_id')) || null;
    const { days } = monthRange(month);
    const students = studentStats({ classId, month });
    const rows = students.map((s) => {
      const row = { roll_no: s.roll_no || '', name: s.name, class_name: s.class_name, present: s.present, absent: s.absent, leave_days: s.leave_days, att_pct: s.att_pct === null ? '-' : s.att_pct + '%' };
      for (let d = 1; d <= days; d++) row['d' + d] = (data.attendance[`${month}-${pad(d)}`] || {})[s.id] || '';
      return row;
    });
    const dayCols = Array.from({ length: days }, (_, i) => ({ key: 'd' + (i + 1), label: String(i + 1), align: 'center' }));
    const cls = classId ? (data.classes.find((c) => c.id === classId) || {}).name : 'All classes';
    return {
      title: 'Attendance Report', subtitle: `${cls} | ${monthTitle(month)}   (P = Present, A = Absent, L = Leave; % = P / (P + A))`, month, days,
      columns: [{ key: 'roll_no', label: 'Roll' }, { key: 'name', label: 'Student' }, ...(classId ? [] : [{ key: 'class_name', label: 'Class' }]), ...dayCols,
        { key: 'present', label: 'P', align: 'center' }, { key: 'absent', label: 'A', align: 'center' }, { key: 'leave_days', label: 'L', align: 'center' }, { key: 'att_pct', label: '%', align: 'center' }],
      rows, landscape: true,
    };
  }

  function reportFees(q) {
    const month = isMonth(q.get('month')) ? q.get('month') : thisMonth();
    const classId = Number(q.get('class_id')) || null;
    const students = studentStats({ classId, month });
    const paidMap = {};
    data.payments.filter((p) => p.month_for === month).forEach((p) => { paidMap[p.student_id] = (paidMap[p.student_id] || 0) + p.amount; });
    let totalPaid = 0, totalPending = 0;
    const rows = students.map((s) => {
      const fee = s.joined_on.slice(0, 7) <= month ? s.monthly_fee : 0;
      const p = round2(paidMap[s.id] || 0);
      totalPaid += p; totalPending += Math.max(0, s.pending);
      return { roll_no: s.roll_no || '', name: s.name, class_name: s.class_name, phone: s.phone || '', fee, paid: p, month_balance: round2(fee - p), total_pending: Math.max(0, s.pending), status: fee - p <= 0 ? 'Paid' : p > 0 ? 'Partly paid' : 'Not paid' };
    });
    const cls = classId ? (data.classes.find((c) => c.id === classId) || {}).name : 'All classes';
    return {
      title: 'Fee Report', subtitle: `${cls} | Fee month: ${monthTitle(month)}`, month,
      columns: [{ key: 'roll_no', label: 'Roll' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'phone', label: 'Phone' },
        { key: 'fee', label: 'Fee', align: 'right' }, { key: 'paid', label: 'Paid', align: 'right' }, { key: 'month_balance', label: 'Month balance', align: 'right' },
        { key: 'total_pending', label: 'Total pending', align: 'right' }, { key: 'status', label: 'Status' }],
      rows, totals: { paid: round2(totalPaid), pending: round2(totalPending) },
    };
  }

  function validBackup(d) {
    return d && typeof d === 'object' && Array.isArray(d.classes) && Array.isArray(d.students) && Array.isArray(d.payments) && d.attendance && typeof d.attendance === 'object' && d.seq && d.settings;
  }

  // ---------- router ----------
  async function call(path, method = 'GET', body = {}) {
    method = method.toUpperCase(); body = body || {};
    const u = new URL(path, 'http://x');
    const p = u.pathname.replace(/\/+$/, '');
    const q = u.searchParams;
    let m;
    const s = data.settings;

    // --- auth / lock ---
    if (p === '/auth/status') return { setup_needed: !s.setupDone, has_password: !!s.pwHash, user: loggedIn() ? user() : null };
    if (p === '/auth/setup' && method === 'POST') {
      if (s.setupDone) throw new HttpError(403, 'Setup is already done.');
      const name = clean(body.name, 100); const inst = clean(body.institute_name, 150) || 'My Classes'; const pw = String(body.password || '');
      if (!name) throw bad('Your name is required.');
      if (pw && pw.length < 4) throw bad('Password must be at least 4 characters (or leave it empty).');
      s.name = name; s.institute = inst; s.setupDone = true;
      if (pw) { s.pwSalt = newSalt(); s.pwHash = await hash(pw, s.pwSalt); }
      setUnlocked(true); await save(); return { ok: true };
    }
    if (p === '/auth/login' && method === 'POST') {
      if (!s.pwHash) { setUnlocked(true); return { ok: true }; }
      if ((await hash(String(body.password || ''), s.pwSalt)) !== s.pwHash) throw new HttpError(401, 'Wrong password.');
      setUnlocked(true); return { ok: true };
    }
    if (p === '/auth/logout') { setUnlocked(false); return { ok: true }; }

    if (!loggedIn()) throw new HttpError(401, 'Please log in.');

    if (p === '/auth/password' && method === 'POST') {
      const np = String(body.new_password || '');
      if (s.pwHash && (await hash(String(body.current || ''), s.pwSalt)) !== s.pwHash) throw bad('Current password is wrong.');
      if (np.length < 4) throw bad('New password must be at least 4 characters.');
      s.pwSalt = newSalt(); s.pwHash = await hash(np, s.pwSalt); setUnlocked(true); await save(); return { ok: true };
    }
    if (p === '/auth/remove-password' && method === 'POST') {
      if (s.pwHash && (await hash(String(body.current || ''), s.pwSalt)) !== s.pwHash) throw bad('Current password is wrong.');
      s.pwHash = null; s.pwSalt = null; await save(); return { ok: true };
    }
    if (p === '/auth/profile' && method === 'PUT') {
      const name = clean(body.name, 100), inst = clean(body.institute_name, 150);
      if (!name || !inst) throw bad('Name and school name are required.');
      s.name = name; s.institute = inst; await save(); return { ok: true };
    }

    // --- backup ---
    if (p === '/backup') { s.lastBackup = today(); await save(); return JSON.parse(JSON.stringify(data)); }
    if (p === '/restore' && method === 'POST') {
      if (!validBackup(body.data)) throw bad('This file is not a valid ClassTrack backup.');
      const keepPw = { pwHash: s.pwHash, pwSalt: s.pwSalt };
      data = body.data; data.settings = { ...blank().settings, ...data.settings, ...keepPw, setupDone: true };
      await save(); return { ok: true, students: data.students.length };
    }
    if (p === '/reset' && method === 'POST') {
      const keep = { ...s };
      data = blank(); data.settings = { ...keep, lastBackup: keep.lastBackup }; await save(); return { ok: true };
    }

    // --- dashboard ---
    if (p === '/dashboard') return dashboard();

    // --- classes ---
    if (p === '/classes' && method === 'GET') {
      return [...data.classes].sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ ...c, students: data.students.filter((x) => x.class_id === c.id && x.active).length }));
    }
    if (p === '/classes' && method === 'POST') {
      const d = parseClass(body);
      if (classNameTaken(d.name)) throw bad('A class with this name already exists.');
      const c = { id: ++data.seq.class, ...d }; data.classes.push(c); await save(); return { id: c.id };
    }
    if ((m = p.match(/^\/classes\/(\d+)$/))) {
      const id = Number(m[1]); const c = data.classes.find((x) => x.id === id);
      if (!c) throw new HttpError(404, 'Class not found.');
      if (method === 'PUT') {
        const d = parseClass(body);
        if (classNameTaken(d.name, id)) throw bad('A class with this name already exists.');
        Object.assign(c, d); await save(); return { ok: true };
      }
      if (method === 'DELETE') {
        const n = data.students.filter((x) => x.class_id === id).length;
        if (n > 0) throw bad(`This class still has ${n} student(s). Move or delete them first.`);
        data.classes = data.classes.filter((x) => x.id !== id); await save(); return { ok: true };
      }
    }

    // --- students ---
    if (p === '/students' && method === 'GET') {
      return studentStats({ classId: Number(q.get('class_id')) || null, search: clean(q.get('q'), 60), month: isMonth(q.get('month')) ? q.get('month') : thisMonth(), status: ['active', 'inactive', 'all'].includes(q.get('status')) ? q.get('status') : 'active' });
    }
    if (p === '/students' && method === 'POST') {
      const d = parseStudent(body); const st = { id: ++data.seq.student, ...d }; data.students.push(st); await save(); return { id: st.id };
    }
    if ((m = p.match(/^\/students\/(\d+)$/))) {
      const id = Number(m[1]);
      const st = data.students.find((x) => x.id === id);
      if (!st) throw new HttpError(404, 'Student not found.');
      if (method === 'GET') {
        const month = isMonth(q.get('month')) ? q.get('month') : thisMonth();
        const [s2] = studentStats({ id, month, status: 'all' });
        const { from, to, days } = monthRange(month);
        const attendance = Object.keys(data.attendance).filter((d) => d >= from && d <= to && data.attendance[d][id]).sort().map((d) => ({ att_date: d, status: data.attendance[d][id] }));
        const payments = data.payments.filter((x) => x.student_id === id).sort((a, b) => (b.paid_on.localeCompare(a.paid_on)) || (b.id - a.id));
        const paidBy = {}; payments.forEach((x) => { paidBy[x.month_for] = round2((paidBy[x.month_for] || 0) + x.amount); });
        const months = new Set(listMonths(s2.joined_on.slice(0, 7), thisMonth())); Object.keys(paidBy).forEach((x) => months.add(x));
        const ledger = [...months].sort().reverse().map((mo) => {
          const inRange = mo >= s2.joined_on.slice(0, 7) && mo <= thisMonth();
          const fee = inRange ? s2.monthly_fee : 0; const paid = paidBy[mo] || 0;
          return { month: mo, fee, paid, balance: round2(fee - paid) };
        });
        return { student: s2, month, days_in_month: days, attendance, ledger, payments };
      }
      if (method === 'PUT') { Object.assign(st, parseStudent(body)); await save(); return { ok: true }; }
      if (method === 'DELETE') {
        data.students = data.students.filter((x) => x.id !== id);
        data.payments = data.payments.filter((x) => x.student_id !== id);
        for (const d of Object.keys(data.attendance)) { delete data.attendance[d][id]; if (!Object.keys(data.attendance[d]).length) delete data.attendance[d]; }
        await save(); return { ok: true };
      }
    }

    // --- attendance ---
    if (p === '/attendance' && method === 'GET') {
      const classId = Number(q.get('class_id')); const date = q.get('date') || today();
      if (!classId) throw bad('Choose a class.');
      if (!isDate(date)) throw bad('Date is not valid.');
      const day = data.attendance[date] || {};
      const rows = studentStats({ classId }).filter((x) => x.joined_on <= date).map((x) => ({ id: x.id, name: x.name, roll_no: x.roll_no, status: day[x.id] || null }));
      return { date, students: rows };
    }
    if (p === '/attendance' && method === 'POST') {
      const { date, records } = body; const classId = Number(body.class_id);
      if (!isDate(date)) throw bad('Date is not valid.');
      if (!Array.isArray(records)) throw bad('Nothing to save.');
      const valid = new Set(data.students.filter((x) => x.class_id === classId).map((x) => x.id));
      const day = data.attendance[date] = data.attendance[date] || {};
      for (const r of records) {
        const id = Number(r.student_id); if (!valid.has(id)) continue;
        if (['P', 'A', 'L'].includes(r.status)) day[id] = r.status; else delete day[id];
      }
      if (!Object.keys(day).length) delete data.attendance[date];
      await save(); return { ok: true };
    }

    // --- payments ---
    if (p === '/payments' && method === 'GET') {
      const cls = Number(q.get('class_id')) || null; const sid = Number(q.get('student_id')) || null;
      const range = isMonth(q.get('month')) ? monthRange(q.get('month')) : null;
      const st = Object.fromEntries(data.students.map((x) => [x.id, x]));
      const cn = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
      const rows = data.payments.filter((x) => (!range || (x.paid_on >= range.from && x.paid_on <= range.to)) && (!cls || (st[x.student_id] || {}).class_id === cls) && (!sid || x.student_id === sid))
        .sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.id - a.id)
        .map((x) => ({ ...x, receipt_no: receiptNo(x.id), student_name: (st[x.student_id] || {}).name, roll_no: (st[x.student_id] || {}).roll_no, class_name: cn[(st[x.student_id] || {}).class_id] }));
      return { payments: rows, total: round2(rows.reduce((t, x) => t + x.amount, 0)) };
    }
    if (p === '/payments' && method === 'POST') {
      const sid = Number(body.student_id); const amount = round2(body.amount); const paidOn = body.paid_on || today();
      if (!data.students.some((x) => x.id === sid)) throw bad('Please choose a student.');
      if (!(amount > 0)) throw bad('Amount must be more than zero.');
      if (amount > 9999999) throw bad('Amount is too large.');
      if (!isDate(paidOn)) throw bad('Payment date is not valid.');
      if (!isMonth(body.month_for)) throw bad('Choose the month this fee is for.');
      const pay = { id: ++data.seq.payment, student_id: sid, amount, paid_on: paidOn, month_for: body.month_for, mode: MODES.includes(body.mode) ? body.mode : 'Cash', note: clean(body.note, 255) };
      data.payments.push(pay); await save(); return { id: pay.id, receipt_no: receiptNo(pay.id) };
    }
    if ((m = p.match(/^\/payments\/(\d+)(\/receipt)?$/))) {
      const id = Number(m[1]); const pay = data.payments.find((x) => x.id === id);
      if (!pay) throw new HttpError(404, 'Payment not found.');
      if (m[2] && method === 'GET') {
        const [st] = studentStats({ id: pay.student_id, status: 'all' });
        return { institute: s.institute, receipt_no: receiptNo(pay.id), paid_on: pay.paid_on, student: st.name + (st.roll_no ? ` (Roll ${st.roll_no})` : ''), class_name: st.class_name, guardian: st.guardian_name, month_label: monthTitle(pay.month_for), mode: pay.mode, note: pay.note, amount: pay.amount, pending: Math.max(0, st.pending) };
      }
      if (method === 'DELETE') { data.payments = data.payments.filter((x) => x.id !== id); await save(); return { ok: true }; }
    }

    // --- reports ---
    if (p === '/reports/attendance') return reportAttendance(q);
    if (p === '/reports/fees') return reportFees(q);

    throw new HttpError(404, 'Not found');
  }

  window.LocalApi = { init: load, call, HttpError };
})();
