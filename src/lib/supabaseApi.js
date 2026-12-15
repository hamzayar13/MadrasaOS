// Supabase backend. Row level security in the database decides what the signed-in
// user may read and write; fund limits, voids and fee receipts are enforced by triggers.
import { createClient } from '@supabase/supabase-js';
import { fundBalances as calcBalances } from './utils';
import { templateFundReport, templateMessage } from './messages';
import { cacheGet, cacheSet, isNetworkError } from './offline';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const supabase = url && key ? createClient(url, key) : null;

const STAFF_ROLES = ['admin', 'teacher', 'accountant'];

// Supabase's own messages, in plain words. The Login page and toasts translate these to Urdu.
export function friendlyAuthError(error) {
  const m = String(error?.message || error || '');
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password. Check both and try again. Capital and small letters are different.';
  if (/email not confirmed/i.test(m)) return 'This account is not activated yet. Ask your admin to add you again on the Staff page.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute, then try again.';
  if (/fetch|network|load failed/i.test(m)) return 'No internet connection. Check the connection and try again.';
  if (/banned|disabled/i.test(m)) return 'This account has been turned off. Ask your admin.';
  return m;
}

function check({ data, error }) {
  if (error) {
    if (/row-level security/i.test(error.message)) throw new Error('You don’t have permission to do this.');
    if (/duplicate key/i.test(error.message)) throw new Error('This record already exists.');
    throw new Error(error.message);
  }
  return data;
}

// Edge Function errors carry a JSON body { error }.
async function invoke(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    let code;
    try {
      const body = await error.context.json();
      msg = body.error || msg;
      code = body.code;
    } catch {
      /* keep default message */
    }
    throw Object.assign(new Error(friendlyAuthError(msg)), { code });
  }
  return data;
}

export const supabaseApi = {
  mode: 'supabase',

  // ---- auth ----
  async getSession() {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null;
    const uid = data.session.user.id;
    let profile;
    try {
      profile = check(await supabase.from('profiles').select('full_name, role').eq('id', uid).maybeSingle());
      cacheSet(`profile:${uid}`, profile);
    } catch (e) {
      // Offline: use the profile saved at the last sign-in, so attendance can still be marked.
      if (!isNetworkError(e)) throw e;
      profile = cacheGet(`profile:${uid}`);
    }
    if (!profile?.role) return null;
    return { user: { id: uid, email: data.session.user.email, name: profile.full_name || data.session.user.email, role: profile.role } };
  },
  async signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(friendlyAuthError(error));
    const session = await this.getSession();
    if (!STAFF_ROLES.includes(session?.user.role)) {
      await supabase.auth.signOut();
      throw new Error('This account has no access. Ask your admin to give you a role on the Staff page.');
    }
    return session;
  },
  async signOut() {
    await supabase.auth.signOut();
  },

  // ---- students ----
  async listStudents() {
    try {
      const rows = check(await supabase.from('students').select('*').order('name'));
      cacheSet('students', rows);
      return rows;
    } catch (e) {
      if (isNetworkError(e) && cacheGet('students')) return cacheGet('students');
      throw e;
    }
  },
  async saveStudent(s) {
    const { id, created_at, ...fields } = s;
    if (fields.active !== false) Object.assign(fields, { active: true, left_on: null });
    if (id) return check(await supabase.from('students').update(fields).eq('id', id).select().single());
    return check(await supabase.from('students').insert(fields).select().single());
  },

  // ---- attendance ----
  async getAttendance(date, session) {
    return check(await supabase.from('attendance').select('*').eq('date', date).eq('session', session));
  },
  async attendanceOn(date) {
    return check(await supabase.from('attendance').select('*').eq('date', date));
  },
  async attendanceRange(from, to) {
    return check(await supabase.from('attendance').select('*').gte('date', from).lte('date', to));
  },
  async saveAttendance(date, session, rows) {
    const payload = rows.map((r) => ({ student_id: r.student_id, date, session, status: r.status, updated_at: new Date().toISOString() }));
    check(await supabase.from('attendance').upsert(payload, { onConflict: 'student_id,date,session' }));
  },

  // ---- hifz ----
  async listHifz(studentId) {
    let q = supabase.from('hifz').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
    if (studentId) q = q.eq('student_id', studentId);
    return check(await q);
  },
  async addHifz(entry) {
    return check(await supabase.from('hifz').insert(entry).select().single());
  },
  async lastManzil() {
    return check(await supabase.from('manzil_status').select('*'));
  },

  // ---- fees ----
  async listFees(month) {
    return check(await supabase.from('fees').select('*').eq('month', month));
  },
  async listFeesRange(from, to) {
    return check(await supabase.from('fees').select('*').gte('month', from).lte('month', to));
  },
  async createMonthFees(month) {
    const data = check(await supabase.rpc('create_month_fees', { p_month: month }));
    return data ?? 0;
  },
  // The database sets paid_on (if empty), method and the receipt number.
  async setFeeStatus(id, status, payment = {}) {
    const fields = status === 'paid' ? { status, method: payment.method || 'cash', reference: payment.reference || '', paid_on: payment.paid_on || null } : { status };
    return check(await supabase.from('fees').update(fields).eq('id', id).select().single());
  },
  async setFeeAmount(id, amount) {
    return check(await supabase.from('fees').update({ amount: Number(amount) }).eq('id', id).select().single());
  },

  // ---- funds ----
  async listDonations() {
    return check(await supabase.from('donations').select('*').order('date', { ascending: false }).order('receipt_no', { ascending: false }));
  },
  async addDonation(d) {
    return check(await supabase.from('donations').insert(d).select().single());
  },
  async listExpenses() {
    return check(await supabase.from('expenses').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }));
  },
  async addExpense(e) {
    return check(await supabase.from('expenses').insert(e).select().single());
  },
  async fundBalances() {
    const rows = check(await supabase.from('fund_balances').select('*'));
    // keep the fixed fund order and fill any fund with no rows yet
    return calcBalances([], []).map((b) => {
      const r = rows.find((x) => x.fund === b.fund);
      return r ? { fund: r.fund, received: Number(r.received), spent: Number(r.spent), balance: Number(r.balance) } : b;
    });
  },
  async listVoids() {
    return check(await supabase.from('voids').select('*'));
  },
  async voidRecord(kind, recordId, reason) {
    return check(await supabase.from('voids').insert({ kind, record_id: recordId, reason: reason.trim() }).select().single());
  },

  // ---- staff ----
  async listStaff() {
    return check(await supabase.from('profiles').select('id, full_name, email, role, created_at').order('created_at'));
  },
  async setStaffRole(id, role) {
    return check(await supabase.from('profiles').update({ role: role || null }).eq('id', id).select().single());
  },
  // Accounts and passwords go through the staff-admin Edge Function (it holds the service key).
  async addStaff({ full_name, email, role, password }) {
    return invoke('staff-admin', { action: 'create', full_name, email, role, password });
  },
  async setStaffPassword(id, password) {
    await invoke('staff-admin', { action: 'set_password', user_id: id, password });
  },

  // ---- announcements ----
  async listAnnouncements() {
    return check(await supabase.from('announcements').select('*').order('created_at', { ascending: false }));
  },
  async addAnnouncement(a) {
    return check(await supabase.from('announcements').insert(a).select().single());
  },
  async deleteAnnouncement(id) {
    check(await supabase.from('announcements').delete().eq('id', id));
  },

  // ---- parent portal ----
  async getParentLink(studentId) {
    return check(await supabase.from('parent_links').select('token').eq('student_id', studentId).maybeSingle())?.token ?? null;
  },
  async createParentLink(studentId) {
    check(await supabase.from('parent_links').delete().eq('student_id', studentId));
    return check(await supabase.from('parent_links').insert({ student_id: studentId }).select('token').single()).token;
  },
  async revokeParentLink(studentId) {
    check(await supabase.from('parent_links').delete().eq('student_id', studentId));
  },
  async parentView(token) {
    return check(await supabase.rpc('parent_view', { p_token: token }));
  },

  // ---- AI, through Edge Functions (the API key never reaches the browser) ----
  async aiWrite(kind, data) {
    try {
      const res = await invoke('ai-writer', { kind, data });
      return { text: res.text, source: 'ai' };
    } catch (e) {
      // No AI key set up: use the same ready-made Urdu templates as the demo.
      if (e.code === 'no_ai') return { text: kind === 'fund_report' ? templateFundReport(data) : templateMessage(kind, data), source: 'template' };
      throw e;
    }
  },
  async ask(question) {
    const res = await invoke('ask', { question });
    return { text: res.text, source: 'ai' };
  },
  async readRegister(image, mediaType) {
    const res = await invoke('read-register', { image, media_type: mediaType });
    return { rows: res.rows, notes: res.notes || '', source: 'ai' };
  },
};
