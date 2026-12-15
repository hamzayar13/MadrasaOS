// Demo backend: same functions as supabaseApi, but data lives in localStorage.
// It enforces the same rules as the database: role permissions, the fund limit, voids,
// one attendance record per student/date/session, one fee per student/month, fee receipts.
import { seedStudents, seedHifz, seedAttendance, seedFees, seedDonations, seedExpenses, seedAnnouncements } from './seed';
import { ROLES, addDays, addMonths, applyFeeChange, can, currentMonth, liveBalances, todayISO } from './utils';
import { templateMessage, templateFundReport } from './messages';
import { demoAnswer } from './demoAsk';

const KEY = 'madrasaos-demo-v1';
const SESSION_KEY = 'madrasaos-demo-session';
const PASSWORD = 'demo1234';
export const DEMO_LOGINS = [
  { email: 'admin@demo.madrasa', name: 'Demo Admin', role: 'admin' },
  { email: 'teacher@demo.madrasa', name: 'Hafiz Abdul Basit', role: 'teacher' },
  { email: 'accountant@demo.madrasa', name: 'Qari Shoaib', role: 'accountant' },
];
export const DEMO_LOGIN = { email: DEMO_LOGINS[0].email, password: PASSWORD };
export const DEMO_PASSWORD = PASSWORD;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
const sid = (n) => `s${n}`;
const token64 = () => (uid() + uid()).replace(/-/g, '').slice(0, 64).padEnd(64, '0');

function nextFeeReceipt(year) {
  db.feeReceiptCounter += 1;
  return `FR-${year}-${String(db.feeReceiptCounter).padStart(5, '0')}`;
}

const seedAnnouncementRows = (today) =>
  seedAnnouncements.map(({ daysAgo, ...a }) => ({ id: uid(), ...a, created_at: `${addDays(today, -daysAgo)}T09:00:00` }));
const seedStaffRows = (today) => [
  ...DEMO_LOGINS.map((l, i) => ({ id: `u${i + 1}`, full_name: l.name, email: l.email, role: l.role, created_at: today })),
  { id: 'u4', full_name: 'Maulana Tariq', email: 'tariq@demo.madrasa', role: null, created_at: today },
];

function buildSeed() {
  const today = todayISO();
  const month = currentMonth();
  let receipt = 0;
  const year = today.slice(0, 4);
  db = {
    students: seedStudents.map(({ n, ...s }) => ({ id: sid(n), ...s, active: true, left_on: null, created_at: today })),
    hifz: seedHifz.map(({ student_n, daysAgo, ...h }) => ({ id: uid(), student_id: sid(student_n), date: addDays(today, -daysAgo), ...h })),
    attendance: seedAttendance.map(({ student_n, daysAgo, ...a }) => ({ id: uid(), student_id: sid(student_n), date: addDays(today, -daysAgo), ...a })),
    fees: [],
    donations: seedDonations
      .slice()
      .sort((a, b) => b.daysAgo - a.daysAgo)
      .map(({ daysAgo, ...d }) => ({ id: uid(), receipt_no: `MOS-${year}-${String(++receipt).padStart(5, '0')}`, date: addDays(today, -daysAgo), ...d })),
    expenses: seedExpenses.map(({ daysAgo, ...e }) => ({ id: uid(), date: addDays(today, -daysAgo), ...e })),
    voids: [],
    announcements: seedAnnouncementRows(today),
    parentLinks: [],
    staff: seedStaffRows(today),
    receiptCounter: receipt,
    feeReceiptCounter: 0,
  };
  for (const { student_n, monthsAgo, paidDay, ...f } of seedFees) {
    const m = addMonths(month, -monthsAgo);
    const paidOn = f.status === 'paid' ? [`${m}-${String(paidDay).padStart(2, '0')}`, today].sort()[0] : null;
    db.fees.push(applyFeeChange(null, { id: uid(), student_id: sid(student_n), month: m, ...f, paid_on: paidOn }, nextFeeReceipt, today));
  }
  return db;
}

let db = null;
function load() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(KEY));
  } catch {
    db = null;
  }
  if (!db) {
    buildSeed();
    save();
  }
  // Upgrade data saved by an older version of the demo.
  for (const s of db.students) {
    if (!s.category) s.category = /hifz/i.test(s.class) ? 'Hifz' : 'Nazra';
    if (s.active === undefined) Object.assign(s, { active: true, left_on: null });
  }
  if (!db.voids) {
    const today = todayISO();
    Object.assign(db, { voids: [], parentLinks: [], announcements: seedAnnouncementRows(today), staff: seedStaffRows(today), feeReceiptCounter: 0 });
    db.fees = db.fees.map((f) => applyFeeChange(null, f, nextFeeReceipt, today));
    save();
  }
  return db;
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(db));
}

function session() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}
// Same permissions as row level security in the database.
function need(what) {
  if (!can(session()?.user.role, what)) throw new Error('You don’t have permission to do this.');
}

// newest date first; same date → most recently added first
const byDateDesc = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : String(b.created_at || '').localeCompare(String(a.created_at || '')));
const clone = (x) => JSON.parse(JSON.stringify(x));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const demoApi = {
  mode: 'demo',

  // ---- auth ----
  async getSession() {
    return session();
  },
  async signIn(email, password) {
    const login = DEMO_LOGINS.find((l) => l.email === email.trim().toLowerCase());
    if (!login || password !== PASSWORD) throw new Error('Wrong email or password. Use one of the demo logins shown below.');
    const s = { user: { id: `u${DEMO_LOGINS.indexOf(login) + 1}`, email: login.email, name: login.name, role: login.role } };
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    return s;
  },
  async signOut() {
    localStorage.removeItem(SESSION_KEY);
  },
  async resetDemo() {
    buildSeed();
    save();
  },

  // ---- students ----
  async listStudents() {
    return clone(load().students).sort((a, b) => a.name.localeCompare(b.name));
  },
  async saveStudent(s) {
    need('manageStudents');
    load();
    if (s.active === false && !s.left_on) throw new Error('Enter the date the student left.');
    if (s.active !== false) s = { ...s, active: true, left_on: null };
    if (s.id) {
      const i = db.students.findIndex((x) => x.id === s.id);
      db.students[i] = { ...db.students[i], ...s };
      s = db.students[i];
    } else {
      s = { ...s, id: uid(), created_at: todayISO() };
      db.students.push(s);
    }
    save();
    return clone(s);
  },

  // ---- attendance ----
  async getAttendance(date, session) {
    need('attendance');
    return clone(load().attendance.filter((a) => a.date === date && a.session === session));
  },
  async attendanceOn(date) {
    need('attendance');
    return clone(load().attendance.filter((a) => a.date === date));
  },
  async attendanceRange(from, to) {
    need('attendance');
    return clone(load().attendance.filter((a) => a.date >= from && a.date <= to));
  },
  async saveAttendance(date, session, rows) {
    need('attendance');
    load();
    for (const r of rows) {
      const existing = db.attendance.find((a) => a.student_id === r.student_id && a.date === date && a.session === session);
      if (existing) existing.status = r.status;
      else db.attendance.push({ id: uid(), student_id: r.student_id, date, session, status: r.status });
    }
    save();
  },

  // ---- hifz ----
  async listHifz(studentId) {
    need('hifz');
    const rows = load().hifz.filter((h) => !studentId || h.student_id === studentId);
    return clone(rows).sort(byDateDesc);
  },
  async addHifz(entry) {
    need('hifz');
    load();
    const row = { id: uid(), ...entry, created_at: new Date().toISOString() };
    db.hifz.push(row);
    save();
    return clone(row);
  },
  async lastManzil() {
    need('hifz');
    const last = new Map();
    for (const h of load().hifz) {
      if (!h.manzil?.trim()) continue;
      if (!last.has(h.student_id) || last.get(h.student_id) < h.date) last.set(h.student_id, h.date);
    }
    return [...last].map(([student_id, last_manzil_date]) => ({ student_id, last_manzil_date }));
  },

  // ---- fees ----
  async listFees(month) {
    need('fees');
    return clone(load().fees.filter((f) => f.month === month));
  },
  async listFeesRange(from, to) {
    need('fees');
    return clone(load().fees.filter((f) => f.month >= from && f.month <= to));
  },
  async createMonthFees(month) {
    need('fees');
    load();
    let created = 0;
    for (const s of db.students) {
      if (!s.active || !Number(s.monthly_fee)) continue;
      if (db.fees.some((f) => f.student_id === s.id && f.month === month)) continue;
      db.fees.push({ id: uid(), student_id: s.id, month, amount: Number(s.monthly_fee), status: 'due', paid_on: null, method: null, reference: '', receipt_no: null });
      created++;
    }
    save();
    return created;
  },
  // payment: { method, reference, paid_on } when marking paid
  async setFeeStatus(id, status, payment = {}) {
    need('fees');
    load();
    const i = db.fees.findIndex((f) => f.id === id);
    db.fees[i] = applyFeeChange(db.fees[i], { status, ...(status === 'paid' ? payment : {}) }, nextFeeReceipt);
    save();
    return clone(db.fees[i]);
  },
  async setFeeAmount(id, amount) {
    need('fees');
    load();
    const i = db.fees.findIndex((f) => f.id === id);
    db.fees[i] = applyFeeChange(db.fees[i], { amount: Number(amount) }, nextFeeReceipt);
    save();
    return clone(db.fees[i]);
  },

  // ---- funds ----
  async listDonations() {
    need('funds');
    return clone(load().donations).sort(byDateDesc);
  },
  async addDonation(d) {
    need('funds');
    load();
    db.receiptCounter += 1;
    const row = {
      id: uid(),
      receipt_no: `MOS-${todayISO().slice(0, 4)}-${String(db.receiptCounter).padStart(5, '0')}`,
      ...d,
      amount: Number(d.amount),
      created_at: new Date().toISOString(),
    };
    db.donations.push(row);
    save();
    return clone(row);
  },
  async listExpenses() {
    need('funds');
    return clone(load().expenses).sort(byDateDesc);
  },
  async addExpense(e) {
    need('funds');
    load();
    const bal = liveBalances(db.donations, db.expenses, db.voids).find((b) => b.fund === e.fund).balance;
    if (Number(e.amount) > bal) throw new Error('Not enough balance in this fund.');
    const row = { id: uid(), ...e, amount: Number(e.amount), created_at: new Date().toISOString() };
    db.expenses.push(row);
    save();
    return clone(row);
  },
  async fundBalances() {
    need('funds');
    load();
    return liveBalances(db.donations, db.expenses, db.voids);
  },
  async listVoids() {
    need('funds');
    return clone(load().voids);
  },
  async voidRecord(kind, recordId, reason) {
    need('voidRecords');
    load();
    if (!reason?.trim()) throw new Error('Write why this record is being voided.');
    if (db.voids.some((v) => v.kind === kind && v.record_id === recordId)) throw new Error('This record is already void.');
    const rec = (kind === 'donation' ? db.donations : db.expenses).find((r) => r.id === recordId);
    if (!rec) throw new Error('Record not found.');
    if (kind === 'donation') {
      const bal = liveBalances(db.donations, db.expenses, db.voids).find((b) => b.fund === rec.fund).balance;
      if (bal - rec.amount < 0) throw new Error('Cannot void: money from this donation has already been spent.');
    }
    const row = { id: uid(), kind, record_id: recordId, reason: reason.trim(), voided_by: session()?.user.id, created_at: new Date().toISOString() };
    db.voids.push(row);
    save();
    return clone(row);
  },

  // ---- staff ----
  async listStaff() {
    need('staff');
    return clone(load().staff);
  },
  async setStaffRole(id, role) {
    need('staff');
    load();
    const me = session()?.user.id;
    if (id === me && role !== 'admin') throw new Error('You cannot remove your own admin role.');
    const s = db.staff.find((x) => x.id === id);
    s.role = role || null;
    save();
    return clone(s);
  },
  // Same checks as the staff-admin Edge Function.
  async addStaff({ full_name, email, role, password }) {
    need('staff');
    load();
    email = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (!String(full_name || '').trim()) throw new Error('Enter the name.');
    if (!ROLES[role]) throw new Error('Choose a role.');
    if (String(password || '').length < 8) throw new Error('The password must be at least 8 characters.');
    if (db.staff.some((s) => s.email === email) || DEMO_LOGINS.some((l) => l.email === email)) throw new Error('This email already has an account.');
    const s = { id: uid(), full_name: full_name.trim(), email, role, created_at: todayISO() };
    db.staff.push(s);
    save();
    return clone(s);
  },
  async setStaffPassword(id, password) {
    need('staff');
    if (String(password || '').length < 8) throw new Error('The password must be at least 8 characters.');
    if (!load().staff.some((s) => s.id === id)) throw new Error('Staff member not found.');
    throw new Error('In demo mode passwords cannot be changed. The demo password is always demo1234.');
  },

  // ---- announcements ----
  async listAnnouncements() {
    return clone(load().announcements).sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
  async addAnnouncement(a) {
    need('postAnnouncements');
    load();
    const row = { id: uid(), ...a, created_at: new Date().toISOString() };
    db.announcements.push(row);
    save();
    return clone(row);
  },
  async deleteAnnouncement(id) {
    need('postAnnouncements');
    load();
    db.announcements = db.announcements.filter((a) => a.id !== id);
    save();
  },

  // ---- parent portal ----
  async getParentLink(studentId) {
    need('parentLinks');
    return load().parentLinks.find((l) => l.student_id === studentId)?.token ?? null;
  },
  async createParentLink(studentId) {
    need('parentLinks');
    load();
    db.parentLinks = db.parentLinks.filter((l) => l.student_id !== studentId);
    const token = token64();
    db.parentLinks.push({ student_id: studentId, token, created_at: new Date().toISOString() });
    save();
    return token;
  },
  async revokeParentLink(studentId) {
    need('parentLinks');
    load();
    db.parentLinks = db.parentLinks.filter((l) => l.student_id !== studentId);
    save();
  },
  // Same shape as the parent_view() database function. No sign-in needed.
  async parentView(token) {
    load();
    const link = db.parentLinks.find((l) => l.token === token);
    const s = link && db.students.find((x) => x.id === link.student_id && x.active);
    if (!s) return null;
    const today = todayISO();
    const from = addDays(today, -30);
    const fromMonth = addMonths(currentMonth(), -11);
    return clone({
      student: { name: s.name, father_name: s.father_name, class: s.class, category: s.category },
      attendance: db.attendance.filter((a) => a.student_id === s.id && a.date >= from).sort((a, b) => (a.date < b.date ? 1 : -1)),
      fees: db.fees.filter((f) => f.student_id === s.id && f.month >= fromMonth).sort((a, b) => (a.month < b.month ? 1 : -1)),
      hifz: s.category === 'Hifz' ? db.hifz.filter((h) => h.student_id === s.id).sort(byDateDesc).slice(0, 14) : [],
      announcements: db.announcements
        .filter((a) => a.audience !== 'staff')
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 10),
    });
  },

  // ---- AI (not connected in demo mode: ready-made text, clearly labelled) ----
  async aiWrite(kind, data) {
    await wait(400);
    return { text: kind === 'fund_report' ? templateFundReport(data) : templateMessage(kind, data), source: 'template' };
  },
  async ask(question, t) {
    await wait(400);
    return demoAnswer(question, load(), session()?.user.role, t);
  },
  async readRegister() {
    await wait(800);
    return {
      source: 'sample',
      rows: [
        { name: 'Abdul Wahab', father_name: 'Muhammad Iqbal', class: 'Hifz A', category: 'Hifz', guardian_whatsapp: '0314-1234567', monthly_fee: 1500 },
        { name: 'Sumaiya Bibi', father_name: 'Abdul Majeed', class: 'Nazra A', category: 'Nazra', guardian_whatsapp: '', monthly_fee: 800 },
        { name: 'Owais Raza', father_name: 'Raza Ali', class: 'Nazra B', category: 'Nazra', guardian_whatsapp: '0315-7654321', monthly_fee: null },
      ],
    };
  },
};
