// Ready-made Urdu messages. Used for the one-click WhatsApp button, and as the
// starting text in the message writer when AI is not connected (demo mode).
import { FUNDS, MADRASA_NAME, formatDateUr, formatPKR, monthLabelUr } from './utils';

const SESSION_UR = {
  'Morning class': 'صبح کی کلاس',
  'Evening class': 'شام کی کلاس',
  Fajr: 'فجر',
  Zuhr: 'ظہر',
  Asr: 'عصر',
  Maghrib: 'مغرب',
  Isha: 'عشاء',
};
const sessionUr = (s) => SESSION_UR[s] || s;
const amountUr = (n) => `${Number(n).toLocaleString('en-PK')} روپے`;

export const MESSAGE_KINDS = {
  fee_reminder: 'Fee reminder',
  absence: 'Absence notice',
  late: 'Late arrival notice',
  hifz_summary: 'Hifz progress summary',
  general: 'General message',
};
const fundUr = (key) => FUNDS.find((f) => f.key === key)?.ur ?? key;

export function templateMessage(kind, d) {
  const greet = `السلام علیکم ورحمۃ اللہ وبرکاتہ\nمحترم ${d.father_name} صاحب،`;
  const sign = `جزاکم اللہ خیراً\n${MADRASA_NAME}`;
  switch (kind) {
    case 'fee_reminder':
      return `${greet}\nامید ہے آپ خیریت سے ہوں گے۔ آپ کی خدمت میں یاد دہانی عرض ہے کہ ${d.name} کی ${monthLabelUr(d.month)} کی فیس ${amountUr(d.amount)} ابھی باقی ہے۔ اپنی سہولت کے مطابق جلد ادائیگی فرما دیں۔ اگر ادائیگی ہو چکی ہے تو اس پیغام کو نظر انداز کر دیں۔\n${sign}`;
    case 'absence':
      return `${greet}\nآپ کو اطلاع دی جاتی ہے کہ آج (${formatDateUr(d.date)}) ${d.name} ${sessionUr(d.session)} میں حاضر نہیں تھے۔ اگر کوئی وجہ ہو تو براہِ کرم ہمیں آگاہ فرما دیں تاکہ ان کی پڑھائی کا حرج نہ ہو۔\n${sign}`;
    case 'late':
      return `${greet}\nآپ کو اطلاع دی جاتی ہے کہ آج (${formatDateUr(d.date)}) ${d.name} ${sessionUr(d.session)} میں تاخیر سے پہنچے۔ براہِ کرم وقت کی پابندی میں ہمارا ساتھ دیں۔\n${sign}`;
    case 'hifz_summary': {
      const e = d.entries || [];
      const last = e[0];
      const manzilDays = e.filter((x) => x.manzil).length;
      if (!last) return `${greet}\n${d.name} کا ابھی کوئی حفظ ریکارڈ موجود نہیں۔\n${sign}`;
      return `${greet}\n${d.name} نے پچھلے دو ہفتوں میں ${e.length} دن سبق سنایا۔ تازہ سبق: ${last.sabaq}۔\nسبقی: ${last.sabqi || '—'}۔ اس عرصے میں ${manzilDays} دن منزل سنائی گئی۔\nگھر پر روزانہ دہرائی میں ان کی مدد فرمائیں۔\n${sign}`;
    }
    default:
      return `${greet}\n${d.name} کے بارے میں: \n${sign}`;
  }
}

// Donation receipt for WhatsApp. donation.fund is the fund key (zakat, lillah, ...).
export function receiptMessage(donation) {
  const to = !donation.donor_name || donation.donor_name === 'Anonymous' ? 'محترم عطیہ دہندہ' : `محترم ${donation.donor_name}`;
  return `السلام علیکم ورحمۃ اللہ وبرکاتہ\n${to}،\nآپ کا عطیہ ${amountUr(donation.amount)} (${fundUr(donation.fund)}) موصول ہو گیا ہے۔ رسید نمبر: ${donation.receipt_no}۔\nاللہ تعالیٰ آپ کو بہترین جزا عطا فرمائے۔\n${MADRASA_NAME}`;
}

export function feeReceiptMessage(fee, student) {
  return `السلام علیکم ورحمۃ اللہ وبرکاتہ\nمحترم ${student.father_name} صاحب،\n${student.name} کی ${monthLabelUr(fee.month)} کی فیس ${amountUr(fee.amount)} وصول ہو گئی ہے۔ رسید نمبر: ${fee.receipt_no}، تاریخ: ${formatDateUr(fee.paid_on)}۔\nجزاکم اللہ خیراً\n${MADRASA_NAME}`;
}

export function announcementMessage(a) {
  return `${MADRASA_NAME}\n\n${a.title}\n${a.body}`.trim();
}

export function parentLinkMessage(student, url) {
  return `السلام علیکم ورحمۃ اللہ وبرکاتہ\nمحترم ${student.father_name} صاحب،\nاس لنک پر آپ ${student.name} کی حاضری، فیس اور حفظ کی تفصیل دیکھ سکتے ہیں:\n${url}\nیہ لنک صرف آپ کے لیے ہے، براہِ کرم کسی اور کو نہ بھیجیں۔\n${MADRASA_NAME}`;
}

// Monthly fund report in plain Urdu, from numbers the system calculated (feature 12).
// data: { month, funds: [{ fund, opening, received, spent, closing, expenses: [{ purpose, amount }] }] }
export function templateFundReport(data) {
  const lines = [`${MADRASA_NAME}: ${monthLabelUr(data.month)} کی فنڈ رپورٹ`, ''];
  for (const f of data.funds) {
    lines.push(
      `${fundUr(f.fund)}: مہینے کے شروع میں ${amountUr(f.opening)} تھے۔ اس مہینے ${amountUr(f.received)} موصول ہوئے اور ${amountUr(f.spent)} خرچ ہوئے۔ مہینے کے آخر میں ${amountUr(f.closing)} باقی ہیں۔`
    );
    if (f.expenses.length) lines.push(`خرچ کی تفصیل: ${f.expenses.map((e) => `${e.purpose} (${amountUr(e.amount)})`).join('، ')}۔`);
    lines.push('');
  }
  lines.push('تمام رقوم نظام نے ریکارڈ سے حساب کی ہیں۔');
  return lines.join('\n');
}

export { formatPKR };
