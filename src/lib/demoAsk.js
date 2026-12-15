// Question assistant in demo mode (feature 13). AI isn't connected, so only the suggested
// questions are answered, straight from the records. With Supabase + AI, any question works.
import { addDays, can, currentMonth, formatPKR, fundLabel, liveBalances, manzilAlerts, monthLabel, todayISO } from './utils';

export const SUGGESTED_QUESTIONS = [
  { q: 'Whose fees are due this month?', need: 'fees' },
  { q: 'Who was absent in the last 7 days?', need: 'attendance' },
  { q: 'Which Hifz students have not recited Manzil for 7 days?', need: 'hifz' },
  { q: 'How much is in each fund?', need: 'funds' },
  { q: 'How many students do we have?', need: null },
];

const list = (items) => items.map((x) => `• ${x}`).join('\n');

export function demoAnswer(question, db, role, t = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v?.[k] ?? '')) {
  const NO_ACCESS = t('Your role cannot see these records, so I cannot answer this.');
  const q = question.toLowerCase();
  const active = db.students.filter((s) => s.active !== false);
  const name = (id) => db.students.find((s) => s.id === id)?.name ?? 'Unknown';
  const today = todayISO();

  if (/fee|فیس/.test(q)) {
    if (!can(role, 'fees')) return { text: NO_ACCESS, source: 'demo' };
    const m = currentMonth();
    const due = db.fees.filter((f) => f.month === m && f.status === 'due');
    if (!due.length) return { text: t('No fees are due for {month}.', { month: monthLabel(m) }), source: 'demo' };
    const total = due.reduce((t, f) => t + Number(f.amount), 0);
    return {
      text: `${t('{n} fees are due for {month}, {total} in total:', { n: due.length, month: monthLabel(m), total: formatPKR(total) })}\n${list(due.map((f) => `${name(f.student_id)}: ${formatPKR(f.amount)}`))}`,
      source: 'demo',
    };
  }
  if (/absent|غیر حاضر|attendance|حاضری/.test(q)) {
    if (!can(role, 'attendance')) return { text: NO_ACCESS, source: 'demo' };
    const from = addDays(today, -6);
    const rows = db.attendance.filter((a) => a.date >= from && a.status === 'absent');
    if (!rows.length) return { text: t('Nobody was marked absent in the last 7 days.'), source: 'demo' };
    const count = new Map();
    for (const a of rows) count.set(a.student_id, (count.get(a.student_id) || 0) + 1);
    return {
      text: `${t('{n} students were marked absent in the last 7 days:', { n: count.size })}\n${list([...count].map(([id, n]) => `${name(id)}: ${t('{n} times', { n })}`))}`,
      source: 'demo',
    };
  }
  if (/manzil|منزل/.test(q)) {
    if (!can(role, 'hifz')) return { text: NO_ACCESS, source: 'demo' };
    const last = new Map();
    for (const h of db.hifz) if (h.manzil?.trim() && (!last.has(h.student_id) || last.get(h.student_id) < h.date)) last.set(h.student_id, h.date);
    const alerts = manzilAlerts(active, [...last].map(([student_id, last_manzil_date]) => ({ student_id, last_manzil_date })), today);
    if (!alerts.length) return { text: t('Every Hifz student has recited Manzil in the last 7 days.'), source: 'demo' };
    return {
      text: `${t('{n} Hifz students have not recited Manzil for 7 days or more:', { n: alerts.length })}\n${list(alerts.map((a) => `${a.student.name}: ${a.days === null ? t('No Manzil recorded yet.') : t('{n} days', { n: a.days })}`))}`,
      source: 'demo',
    };
  }
  if (/fund|zakat|lillah|sadaqah|فنڈ|زکوٰۃ|balance/.test(q)) {
    if (!can(role, 'funds')) return { text: NO_ACCESS, source: 'demo' };
    const b = liveBalances(db.donations, db.expenses, db.voids || []);
    return { text: `${t('Current fund balances:')}\n${list(b.map((x) => `${t(fundLabel(x.fund))}: ${formatPKR(x.balance)}`))}`, source: 'demo' };
  }
  if (/how many students|students|طلبہ|طالب/.test(q)) {
    const hifz = active.filter((s) => s.category === 'Hifz').length;
    return { text: t('{n} students are enrolled: {h} Hifz and {z} Nazra.', { n: active.length, h: hifz, z: active.length - hifz }), source: 'demo' };
  }
  return {
    text: t('In demo mode I can only answer the suggested questions. When AI is connected (see README), you can ask anything about your own records.'),
    source: 'demo',
  };
}
