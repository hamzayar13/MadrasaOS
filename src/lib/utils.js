// Small shared helpers. Dates are plain 'YYYY-MM-DD' strings in local time,
// so "today" means today in Pakistan for a user in Pakistan.

export const MADRASA_NAME = import.meta.env.VITE_MADRASA_NAME || 'Madrasa Noor-ul-Quran';

export const FUNDS = [
  { key: 'zakat', label: 'Zakat', ur: 'زکوٰۃ' },
  { key: 'lillah', label: 'Lillah', ur: 'للّٰہ' },
  { key: 'sadaqah', label: 'Sadaqah', ur: 'صدقہ' },
  { key: 'general', label: 'General', ur: 'عام فنڈ' },
];
export const fundLabel = (key) => FUNDS.find((f) => f.key === key)?.label ?? key;

export const SESSIONS = ['Morning class', 'Evening class', 'Fajr', 'Zuhr', 'Asr', 'Maghrib', 'Isha'];
export const STATUSES = ['present', 'absent', 'late'];

export const CATEGORIES = ['Hifz', 'Nazra'];
export const isHifz = (s) => s?.category === 'Hifz';

export const MANZIL_ALERT_DAYS = 7;

const pad = (n) => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const todayISO = () => toISO(new Date());

export function fromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((fromISO(toIso) - fromISO(fromIso)) / 86400000);
}

export const monthOf = (iso) => iso.slice(0, 7);
export const currentMonth = () => monthOf(todayISO());

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Language for dates and months on screen. LangProvider keeps it in step with the UI.
let displayLang = 'en';
export function setDisplayLang(lang) {
  displayLang = lang === 'ur' ? 'ur' : 'en';
}

export function monthLabel(month) {
  if (displayLang === 'ur') return monthLabelUr(month);
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

const URDU_MONTHS = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
export function monthLabelUr(month) {
  const [y, m] = month.split('-').map(Number);
  return `${URDU_MONTHS[m - 1]} ${y}`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  if (displayLang === 'ur') return formatDateUr(iso);
  return fromISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateUr(iso) {
  if (!iso) return '—';
  const d = fromISO(iso);
  return `${d.getDate()} ${URDU_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatPKR(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 });
}

// Pakistani numbers: 0300-1234567 → 923001234567 (what wa.me expects)
export function toWaNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(2);
  else if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d;
}

export function isValidPkMobile(phone) {
  return /^923\d{9}$/.test(toWaNumber(phone));
}

export function waLink(phone, text) {
  const n = toWaNumber(phone);
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function fundBalances(donations, expenses) {
  const out = Object.fromEntries(FUNDS.map((f) => [f.key, { fund: f.key, received: 0, spent: 0, balance: 0 }]));
  for (const d of donations) out[d.fund].received += Number(d.amount);
  for (const e of expenses) out[e.fund].spent += Number(e.amount);
  for (const k in out) out[k].balance = out[k].received - out[k].spent;
  return FUNDS.map((f) => out[f.key]);
}

// Manzil alert rule: Hifz-category students only, with no Manzil heard in the last 7 days (or never).
export function manzilAlerts(students, lastManzil, today = todayISO()) {
  const last = new Map(lastManzil.map((r) => [r.student_id, r.last_manzil_date]));
  return students
    .filter(isHifz)
    .map((s) => {
      const date = last.get(s.id) || null;
      return { student: s, last: date, days: date ? daysBetween(date, today) : null };
    })
    .filter((r) => r.days === null || r.days >= MANZIL_ALERT_DAYS)
    .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999));
}

export const cx = (...c) => c.filter(Boolean).join(' ');

// ---------- roles ----------
// Mirrors the database's row level security, so screens only offer what the role can do.
export const ROLES = { admin: 'Admin', teacher: 'Teacher', accountant: 'Accountant' };
const CAN = {
  manageStudents: ['admin'],
  attendance: ['admin', 'teacher'],
  hifz: ['admin', 'teacher'],
  fees: ['admin', 'accountant'],
  funds: ['admin', 'accountant'],
  voidRecords: ['admin'],
  reports: ['admin', 'accountant'],
  staff: ['admin'],
  postAnnouncements: ['admin'],
  parentLinks: ['admin'],
  importRegister: ['admin'],
};
export const can = (role, what) => (CAN[what] || []).includes(role);

// ---------- fee payments ----------
export const PAY_METHODS = [
  { key: 'cash', label: 'Cash' },
  { key: 'jazzcash', label: 'JazzCash' },
  { key: 'easypaisa', label: 'Easypaisa' },
  { key: 'raast', label: 'Raast' },
  { key: 'bank', label: 'Bank transfer' },
];
export const payMethodLabel = (key) => PAY_METHODS.find((m) => m.key === key)?.label ?? key ?? '';

// Same rules as the fees trigger in the database (20261213000000_features.sql).
// nextReceipt(year) returns the next receipt number for that year.
export function applyFeeChange(old, changes, nextReceipt, today = todayISO()) {
  const f = { ...old, ...changes };
  if (old && old.status === 'paid' && f.status === 'paid') {
    if (Number(f.amount) !== Number(old.amount)) throw new Error('A paid fee cannot change amount. Mark it Due first.');
    f.receipt_no = old.receipt_no;
    return f;
  }
  if (f.status === 'paid') {
    f.paid_on = f.paid_on || today;
    f.method = f.method || 'cash';
    f.reference = f.reference || '';
    f.receipt_no = nextReceipt(f.paid_on.slice(0, 4));
  } else {
    Object.assign(f, { paid_on: null, method: null, reference: '', receipt_no: null });
  }
  return f;
}

// Fee voucher number, derived from the fee record: FV-2026-12-1A2B3C
export const voucherNo = (fee) => `FV-${fee.month}-${String(fee.id).replace(/-/g, '').slice(-6).toUpperCase()}`;

// ---------- CSV export ----------
export function toCSV(rows, columns) {
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheets from running it as a formula
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','));
  return [head, ...body].join('\r\n');
}

export function downloadCSV(filename, rows, columns) {
  // BOM so Excel opens Urdu text correctly
  const blob = new Blob(['﻿' + toCSV(rows, columns)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- voids ----------
export const voidedIds = (voids, kind) => new Set(voids.filter((v) => v.kind === kind).map((v) => v.record_id));

// Balances that leave out voided records (same as the fund_balances view).
export function liveBalances(donations, expenses, voids = []) {
  const dv = voidedIds(voids, 'donation');
  const ev = voidedIds(voids, 'expense');
  return fundBalances(donations.filter((d) => !dv.has(d.id)), expenses.filter((e) => !ev.has(e.id)));
}

// Per fund: balance before `from`, money in and out between from and to (inclusive), balance after.
export function fundSummary(donations, expenses, from, to) {
  const sum = (rows) => rows.reduce((s, r) => s + Number(r.amount), 0);
  return FUNDS.map(({ key }) => {
    const d = donations.filter((x) => x.fund === key);
    const e = expenses.filter((x) => x.fund === key);
    const opening = sum(d.filter((x) => x.date < from)) - sum(e.filter((x) => x.date < from));
    const received = sum(d.filter((x) => x.date >= from && x.date <= to));
    const spentRows = e.filter((x) => x.date >= from && x.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
    const spent = sum(spentRows);
    return { fund: key, opening, received, spent, closing: opening + received - spent, expenses: spentRows.map((x) => ({ purpose: x.purpose, amount: Number(x.amount), date: x.date })) };
  });
}


// Header dates: weekday with the Gregorian date, and the Hijri (Umm al-Qura) date.
const URDU_DAYS = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];
export function weekdayDate(iso) {
  const d = fromISO(iso);
  if (displayLang === 'ur') return `${URDU_DAYS[d.getDay()]}، ${formatDateUr(iso)}`;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
export function hijriDate(iso) {
  try {
    const locale = displayLang === 'ur' ? 'ur-PK-u-ca-islamic-umalqura' : 'en-u-ca-islamic-umalqura';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(fromISO(iso));
  } catch {
    return '';
  }
}
