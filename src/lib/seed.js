// Sample data only. Names and phone numbers are made up.
// Dates are stored as "days ago" / "months ago" so the demo always looks current.
// Used by demo mode (browser) and by scripts/make-seed-sql.mjs (Supabase seed).

export const seedStudents = [
  { n: 1, name: 'Muhammad Ahmed', father_name: 'Abdul Rehman', class: 'Hifz A', category: 'Hifz', guardian_whatsapp: '0300-1112233', monthly_fee: 1500 },
  { n: 2, name: 'Abdullah Khan', father_name: 'Imran Khan', class: 'Hifz A', category: 'Hifz', guardian_whatsapp: '0301-2223344', monthly_fee: 1500 },
  { n: 3, name: 'Hamza Ali', father_name: 'Ali Raza', class: 'Hifz A', category: 'Hifz', guardian_whatsapp: '0302-3334455', monthly_fee: 1500 },
  { n: 4, name: 'Usman Tariq', father_name: 'Tariq Mehmood', class: 'Hifz A', category: 'Hifz', guardian_whatsapp: '0303-4445566', monthly_fee: 1200 },
  { n: 5, name: 'Bilal Hussain', father_name: 'Sajid Hussain', class: 'Hifz B', category: 'Hifz', guardian_whatsapp: '0304-5556677', monthly_fee: 1500 },
  { n: 6, name: 'Zain ul Abideen', father_name: 'Naveed Akhtar', class: 'Hifz B', category: 'Hifz', guardian_whatsapp: '0305-6667788', monthly_fee: 1500 },
  { n: 7, name: 'Saad Farooq', father_name: 'Umar Farooq', class: 'Hifz B', category: 'Hifz', guardian_whatsapp: '0306-7778899', monthly_fee: 1000 },
  { n: 8, name: 'Talha Siddiqui', father_name: 'Kamran Siddiqui', class: 'Hifz B', category: 'Hifz', guardian_whatsapp: '0307-8889900', monthly_fee: 1500 },
  { n: 9, name: 'Ayesha Noor', father_name: 'Noor Muhammad', class: 'Nazra A', category: 'Nazra', guardian_whatsapp: '0308-9990011', monthly_fee: 800 },
  { n: 10, name: 'Fatima Zahra', father_name: 'Zahid Iqbal', class: 'Nazra A', category: 'Nazra', guardian_whatsapp: '0309-1231234', monthly_fee: 800 },
  { n: 11, name: 'Ibrahim Yousaf', father_name: 'Yousaf Ali', class: 'Nazra A', category: 'Nazra', guardian_whatsapp: '0310-2342345', monthly_fee: 800 },
  { n: 12, name: 'Maryam Bibi', father_name: 'Ghulam Rasool', class: 'Nazra A', category: 'Nazra', guardian_whatsapp: '0311-3453456', monthly_fee: 0 },
  { n: 13, name: 'Huzaifa Nawaz', father_name: 'Shahid Nawaz', class: 'Nazra B', category: 'Nazra', guardian_whatsapp: '0312-4564567', monthly_fee: 2000 },
  { n: 14, name: 'Muaz Qureshi', father_name: 'Asif Qureshi', class: 'Nazra B', category: 'Nazra', guardian_whatsapp: '0313-5675678', monthly_fee: 2000 },
];

// Hifz progress per student: current para (juz) and the days since their last Manzil.
// Students 3, 6 and 8 have not recited Manzil for 7+ days, so they will trigger the alert.
const hifzPlan = {
  1: { juz: 12, manzilGap: 1 },
  2: { juz: 7, manzilGap: 2 },
  3: { juz: 18, manzilGap: 9 },
  4: { juz: 3, manzilGap: 1 },
  5: { juz: 21, manzilGap: 3 },
  6: { juz: 9, manzilGap: 12 },
  7: { juz: 5, manzilGap: 2 },
  8: { juz: 15, manzilGap: 8 },
};

export const seedHifz = (() => {
  const out = [];
  for (const [n, p] of Object.entries(hifzPlan)) {
    let line = 1;
    for (let daysAgo = 13; daysAgo >= 0; daysAgo--) {
      if (daysAgo % 7 === 5) continue; // weekly off day
      const page = 4 + Math.floor((13 - daysAgo) / 2);
      out.push({
        student_n: Number(n),
        daysAgo,
        sabaq: `Para ${p.juz}, page ${page}, lines ${line}–${line + 6}`,
        sabqi: `Para ${p.juz}, pages ${Math.max(1, page - 3)}–${page - 1}`,
        manzil: daysAgo >= p.manzilGap ? `Para ${((daysAgo + Number(n)) % Math.max(1, p.juz - 1)) + 1}` : '',
      });
      line = line >= 9 ? 1 : line + 7;
    }
  }
  return out;
})();

// Attendance: this morning's class and the last few school days.
export const seedAttendance = (() => {
  const out = [];
  const pattern = ['present', 'present', 'present', 'late', 'present', 'absent', 'present', 'present', 'present', 'absent', 'present', 'present', 'late', 'present'];
  for (const daysAgo of [0, 1, 3]) {
    seedStudents.forEach((s, i) => {
      const status = pattern[(i + daysAgo * 3) % pattern.length];
      out.push({ student_n: s.n, daysAgo, session: 'Morning class', status });
    });
  }
  return out;
})();

// Fees: last month mostly paid, this month mixed.
// A paid fee was paid on day `paidDay` of its month (never later than today),
// by one of these methods. Receipt numbers come from the database / demo backend.
const PAY_METHODS = ['cash', 'jazzcash', 'cash', 'easypaisa', 'bank'];
export const seedFees = (() => {
  const out = [];
  for (const s of seedStudents) {
    if (!s.monthly_fee) continue; // free seat
    const paid = (status) =>
      status === 'paid'
        ? { paidDay: 2 + (s.n % 6), method: PAY_METHODS[s.n % PAY_METHODS.length], reference: PAY_METHODS[s.n % PAY_METHODS.length] === 'cash' ? '' : `TX${70000 + s.n * 137}` }
        : {};
    const last = s.n === 7 ? 'due' : 'paid';
    const now = [1, 4, 9, 13].includes(s.n) ? 'paid' : 'due';
    out.push({ student_n: s.n, monthsAgo: 1, amount: s.monthly_fee, status: last, ...paid(last) });
    out.push({ student_n: s.n, monthsAgo: 0, amount: s.monthly_fee, status: now, ...paid(now) });
  }
  return out;
})();

export const seedAnnouncements = [
  { daysAgo: 3, audience: 'parents', title: 'Parent meeting on Sunday', body: 'Parents of Hifz students are invited on Sunday after Zuhr to discuss progress.' },
  { daysAgo: 10, audience: 'staff', title: 'Monthly fee collection', body: 'Please send fee reminders to families with dues before the 10th.' },
];

export const seedDonations = [
  { daysAgo: 40, donor_name: 'Haji Abdul Ghafoor', phone: '0321-1000001', fund: 'zakat', amount: 150000 },
  { daysAgo: 35, donor_name: 'Rana Shafiq', phone: '0321-1000002', fund: 'general', amount: 25000 },
  { daysAgo: 28, donor_name: 'Anonymous', phone: '', fund: 'sadaqah', amount: 10000 },
  { daysAgo: 21, donor_name: 'Sheikh Bashir', phone: '0321-1000004', fund: 'lillah', amount: 60000 },
  { daysAgo: 14, donor_name: 'Mrs. Saima Akram', phone: '0321-1000005', fund: 'zakat', amount: 50000 },
  { daysAgo: 9, donor_name: 'Chaudhry Nadeem', phone: '0321-1000006', fund: 'general', amount: 40000 },
  { daysAgo: 5, donor_name: 'Anonymous', phone: '', fund: 'sadaqah', amount: 7500 },
  { daysAgo: 2, donor_name: 'Malik Riaz Ahmed', phone: '0321-1000008', fund: 'lillah', amount: 20000 },
];

export const seedExpenses = [
  { daysAgo: 30, fund: 'zakat', amount: 45000, purpose: 'Uniforms and books for 9 deserving students' },
  { daysAgo: 25, fund: 'general', amount: 18000, purpose: 'Electricity bill' },
  { daysAgo: 20, fund: 'lillah', amount: 35000, purpose: 'Teachers’ honorarium (Hifz section)' },
  { daysAgo: 12, fund: 'sadaqah', amount: 9000, purpose: 'Food for boarding students' },
  { daysAgo: 8, fund: 'zakat', amount: 60000, purpose: 'Monthly stipend for orphan students' },
  { daysAgo: 4, fund: 'general', amount: 12500, purpose: 'Water pump repair' },
];
