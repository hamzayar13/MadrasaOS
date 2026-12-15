// Rules the demo backend enforces, which must match the database (see db.test.js).
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Browser storage for the demo backend.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
vi.useFakeTimers({ toFake: ['setTimeout'] });

const utils = await import('../src/lib/utils.js');
const { demoApi, DEMO_PASSWORD } = await import('../src/lib/demoApi.js');
const { demoAnswer } = await import('../src/lib/demoAsk.js');
const { translate } = await import('../src/lib/i18n.jsx');

const signIn = (role) => demoApi.signIn(`${role}@demo.madrasa`, DEMO_PASSWORD);
const run = async (p) => {
  const r = p;
  await vi.runAllTimersAsync();
  return r;
};

describe('utils', () => {
  it('turns Pakistani numbers into WhatsApp numbers', () => {
    expect(utils.toWaNumber('0300-1234567')).toBe('923001234567');
    expect(utils.toWaNumber('+92 300 1234567')).toBe('923001234567');
    expect(utils.isValidPkMobile('0300-123456')).toBe(false);
  });
  it('fee rules match the database trigger', () => {
    let n = 0;
    const next = (y) => `FR-${y}-${String(++n).padStart(5, '0')}`;
    const due = { id: 'f1', amount: 1500, status: 'due', paid_on: null, method: null, reference: '', receipt_no: null };
    const paid = utils.applyFeeChange(due, { status: 'paid', method: 'raast', reference: 'TX1', paid_on: '2026-03-04', receipt_no: 'FAKE' }, next);
    expect(paid).toMatchObject({ status: 'paid', method: 'raast', paid_on: '2026-03-04', receipt_no: 'FR-2026-00001' });
    expect(() => utils.applyFeeChange(paid, { amount: 1 }, next)).toThrow(/cannot change amount/);
    expect(utils.applyFeeChange(paid, { receipt_no: 'X' }, next).receipt_no).toBe('FR-2026-00001');
    expect(utils.applyFeeChange(paid, { status: 'due' }, next)).toMatchObject({ paid_on: null, method: null, reference: '', receipt_no: null });
  });
  it('CSV escapes commas, quotes and spreadsheet formulas', () => {
    const csv = utils.toCSV([{ a: 'x, "y"', b: '=SUM(A1)' }], [
      { label: 'A', value: 'a' },
      { label: 'B', value: 'b' },
    ]);
    expect(csv).toBe('A,B\r\n"x, ""y""",\'=SUM(A1)');
  });
  it('fund summary: opening + received - spent = closing, per fund', () => {
    const d = [
      { fund: 'zakat', amount: 100, date: '2026-01-05' },
      { fund: 'zakat', amount: 50, date: '2026-02-03' },
    ];
    const e = [{ fund: 'zakat', amount: 30, date: '2026-02-10', purpose: 'Books' }];
    const z = utils.fundSummary(d, e, '2026-02-01', '2026-02-28').find((f) => f.fund === 'zakat');
    expect(z).toMatchObject({ opening: 100, received: 50, spent: 30, closing: 120 });
    expect(z.expenses).toEqual([{ purpose: 'Books', amount: 30, date: '2026-02-10' }]);
  });
  it('Manzil alert: Hifz only, 7 days or more, or never', () => {
    const s = [
      { id: 'a', category: 'Hifz' },
      { id: 'b', category: 'Hifz' },
      { id: 'c', category: 'Hifz' },
      { id: 'd', category: 'Nazra' },
    ];
    const last = [
      { student_id: 'a', last_manzil_date: '2026-03-04' },
      { student_id: 'b', last_manzil_date: '2026-03-03' },
    ];
    expect(utils.manzilAlerts(s, last, '2026-03-10').map((r) => r.student.id)).toEqual(['c', 'b']);
  });
  it('translate fills placeholders in both languages', () => {
    expect(translate('en', '{n} days', { n: 3 })).toBe('3 days');
    expect(translate('ur', '{n} days', { n: 3 })).toBe('3 دن');
  });
});

describe('demo backend', () => {
  beforeEach(async () => {
    store.clear();
    await signIn('admin');
    await demoApi.resetDemo();
  });

  it('rejects a wrong password', async () => {
    await expect(demoApi.signIn('admin@demo.madrasa', 'x')).rejects.toThrow(/Wrong email/);
  });
  it('teacher cannot read fees or funds; accountant cannot read attendance', async () => {
    await signIn('teacher');
    await expect(demoApi.listFees(utils.currentMonth())).rejects.toThrow(/permission/);
    await expect(demoApi.fundBalances()).rejects.toThrow(/permission/);
    expect((await demoApi.attendanceOn(utils.todayISO())).length).toBeGreaterThan(0);
    await signIn('accountant');
    await expect(demoApi.attendanceOn(utils.todayISO())).rejects.toThrow(/permission/);
    await expect(demoApi.saveStudent({ name: 'x' })).rejects.toThrow(/permission/);
  });
  it('blocks spending above a fund balance', async () => {
    const bal = (await demoApi.fundBalances()).find((b) => b.fund === 'lillah').balance;
    await expect(demoApi.addExpense({ fund: 'lillah', amount: bal + 1, purpose: 'x', date: utils.todayISO() })).rejects.toThrow(/Not enough/);
  });
  it('voids: expense money comes back; spent donation cannot be voided; only admin', async () => {
    const e = (await demoApi.listExpenses()).find((x) => x.fund === 'general');
    const before = (await demoApi.fundBalances()).find((b) => b.fund === 'general').balance;
    await demoApi.voidRecord('expense', e.id, 'Twice');
    expect((await demoApi.fundBalances()).find((b) => b.fund === 'general').balance).toBe(before + e.amount);
    await expect(demoApi.voidRecord('expense', e.id, 'Again')).rejects.toThrow(/already void/);
    const bal = (await demoApi.fundBalances()).find((b) => b.fund === 'sadaqah').balance;
    await demoApi.addExpense({ fund: 'sadaqah', amount: bal, purpose: 'All', date: utils.todayISO() });
    const d = (await demoApi.listDonations()).find((x) => x.fund === 'sadaqah');
    await expect(demoApi.voidRecord('donation', d.id, 'x')).rejects.toThrow(/already been spent/);
    await signIn('accountant');
    await expect(demoApi.voidRecord('donation', d.id, 'x')).rejects.toThrow(/permission/);
  });
  it('paid fees get receipts; students who left get no new fees', async () => {
    const m = utils.currentMonth();
    const due = (await demoApi.listFees(m)).find((f) => f.status === 'due');
    const paid = await demoApi.setFeeStatus(due.id, 'paid', { method: 'jazzcash', reference: 'TX9' });
    expect(paid.receipt_no).toMatch(/^FR-\d{4}-\d{5}$/);
    const s = (await demoApi.listStudents()).find((x) => Number(x.monthly_fee) > 0);
    await demoApi.saveStudent({ ...s, active: false, left_on: utils.todayISO() });
    const next = utils.addMonths(m, 1);
    await demoApi.createMonthFees(next);
    expect((await demoApi.listFees(next)).some((f) => f.student_id === s.id)).toBe(false);
  });
  it('admin adds staff with checks; others cannot', async () => {
    const good = { full_name: 'Qari Saleem', email: 'Saleem@Example.com', role: 'teacher', password: 'longenough' };
    await expect(demoApi.addStaff({ ...good, password: 'short' })).rejects.toThrow(/at least 8/);
    await expect(demoApi.addStaff({ ...good, role: 'owner' })).rejects.toThrow(/Choose a role/);
    await expect(demoApi.addStaff({ ...good, email: 'teacher@demo.madrasa' })).rejects.toThrow(/already has an account/);
    const s = await demoApi.addStaff(good);
    expect(s).toMatchObject({ email: 'saleem@example.com', role: 'teacher' });
    await expect(demoApi.addStaff(good)).rejects.toThrow(/already has an account/);
    expect((await demoApi.listStaff()).some((x) => x.id === s.id)).toBe(true);
    await signIn('teacher');
    await expect(demoApi.addStaff({ ...good, email: 'x@y.zz' })).rejects.toThrow(/permission/);
  });
  it('admin cannot remove their own admin role', async () => {
    await expect(demoApi.setStaffRole('u1', 'teacher')).rejects.toThrow(/own admin role/);
  });
  it('parent link shows one student, and stops when turned off', async () => {
    const s = (await demoApi.listStudents()).find((x) => x.category === 'Hifz');
    const token = await demoApi.createParentLink(s.id);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    await demoApi.signOut();
    const v = await demoApi.parentView(token);
    expect(v.student.name).toBe(s.name);
    expect(v.announcements.every((a) => a.audience !== 'staff')).toBe(true);
    await signIn('admin');
    await demoApi.revokeParentLink(s.id);
    expect(await demoApi.parentView(token)).toBeNull();
  });
  it('demo assistant answers only what the role may see', async () => {
    await signIn('teacher');
    const raw = JSON.parse(store.get('madrasaos-demo-v1'));
    expect(demoAnswer('Whose fees are due?', raw, 'teacher').text).toMatch(/cannot see/);
    expect(demoAnswer('How many students do we have?', raw, 'teacher').text).toMatch(/^14 students/);
    expect(demoAnswer(translate('ur', 'Whose fees are due this month?'), raw, 'admin').text).toMatch(/fees are due/);
  });
});
