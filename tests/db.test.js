// Database tests: run the real migrations and seed in PGlite (Postgres compiled to WASM),
// with Supabase's roles and auth.uid() stubbed, then check every rule as each kind of user.
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../supabase/', import.meta.url);
const ADMIN = '11111111-1111-4111-8111-111111111111';
const TEACHER = '22222222-2222-4222-8222-222222222222';
const ACCOUNTANT = '33333333-3333-4333-8333-333333333333';
const NOROLE = '44444444-4444-4444-8444-444444444444';
const S1 = '00000000-0000-4000-8000-000000000001';
const S2 = '00000000-0000-4000-8000-000000000002';

let db;

// Run fn as a signed-in user (or anon when id is null), the way PostgREST does.
async function as(id, fn) {
  await db.exec(id ? 'set role authenticated' : 'set role anon');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id || '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await rows(sql, params))[0];
async function fails(promise, pattern) {
  await expect(promise).rejects.toThrow(pattern);
}
async function balance(fund) {
  return Number((await one(`select balance from public.fund_balances where fund = $1`, [fund])).balance);
}

beforeAll(async () => {
  db = new PGlite();
  // Minimal Supabase environment, like a NEW Supabase project: the API roles get no access to
  // tables or functions automatically, so the migrations must grant everything the app needs.
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    revoke usage on schema public from public;
    alter default privileges in schema public revoke execute on functions from public;
  `);
  for (const f of readdirSync(new URL('migrations/', root)).sort()) {
    await db.exec(readFileSync(new URL(`migrations/${f}`, root), 'utf8'));
  }
  await db.exec(readFileSync(new URL('seed.sql', root), 'utf8'));
  await db.query(
    `insert into auth.users (id, email) values ($1, 'admin@x.pk'), ($2, 'teacher@x.pk'), ($3, 'acct@x.pk'), ($4, 'new@x.pk')`,
    [ADMIN, TEACHER, ACCOUNTANT, NOROLE]
  );
  await db.query(`update public.profiles set role = 'admin' where id = $1`, [ADMIN]);
  await db.query(`update public.profiles set role = 'teacher' where id = $1`, [TEACHER]);
  await db.query(`update public.profiles set role = 'accountant' where id = $1`, [ACCOUNTANT]);
});

describe('setup', () => {
  it('loads both migrations and the seed', async () => {
    expect(Number((await one('select count(*) n from public.students')).n)).toBe(14);
  });
  it('fills staff emails from auth.users', async () => {
    expect((await one('select email from public.profiles where id = $1', [TEACHER])).email).toBe('teacher@x.pk');
  });
  it('seeded paid fees have receipt numbers and a paid date', async () => {
    const bad = await one(`select count(*) n from public.fees where status = 'paid' and (receipt_no is null or paid_on is null)`);
    expect(Number(bad.n)).toBe(0);
  });
});

describe('who can see what', () => {
  it('a new account with no role sees nothing', async () => {
    await as(NOROLE, async () => {
      expect(await rows('select * from public.students')).toHaveLength(0);
      expect(await rows('select * from public.donations')).toHaveLength(0);
    });
  });
  it('anon (signed out) is refused every table, and only parent_view is open', async () => {
    const tables = (await db.query(`select table_name from information_schema.tables where table_schema = 'public'`)).rows.map((r) => r.table_name);
    expect(tables.length).toBeGreaterThan(10);
    await as(null, async () => {
      for (const t of tables) await fails(rows(`select * from public.${t}`), /permission denied/);
      expect(await one(`select public.parent_view('nope') as v`)).toEqual({ v: null });
    });
  });
  it('the server functions’ service role can update profiles (sets staff roles)', async () => {
    await db.exec('set role service_role');
    try {
      const r = await db.query(`update public.profiles set full_name = full_name where id = $1 returning id`, [TEACHER]);
      expect(r.rows).toHaveLength(1);
    } finally {
      await db.exec('reset role');
    }
  });
  it('teacher reads students, attendance and hifz, but not fees or funds', async () => {
    await as(TEACHER, async () => {
      expect((await rows('select * from public.students')).length).toBe(14);
      expect((await rows('select * from public.attendance')).length).toBeGreaterThan(0);
      expect((await rows('select * from public.hifz')).length).toBeGreaterThan(0);
      expect(await rows('select * from public.fees')).toHaveLength(0);
      expect(await rows('select * from public.donations')).toHaveLength(0);
      expect(await rows('select * from public.voids')).toHaveLength(0);
    });
  });
  it('accountant reads fees and funds, but not attendance or hifz', async () => {
    await as(ACCOUNTANT, async () => {
      expect((await rows('select * from public.fees')).length).toBeGreaterThan(0);
      expect((await rows('select * from public.donations')).length).toBeGreaterThan(0);
      expect(await rows('select * from public.attendance')).toHaveLength(0);
      expect(await rows('select * from public.hifz')).toHaveLength(0);
    });
  });
  it('only admin adds students', async () => {
    const sql = `insert into public.students (name, father_name, class, category) values ('T', 'F', 'Hifz A', 'Hifz')`;
    await as(TEACHER, () => fails(db.query(sql), /row-level security/));
    await as(ACCOUNTANT, () => fails(db.query(sql), /row-level security/));
    await as(ADMIN, () => db.query(sql));
  });
  it('internal functions cannot be called by app users', async () => {
    await as(TEACHER, () => fails(db.query(`select public.fund_balance('zakat')`), /permission denied/));
    await as(null, () => fails(db.query(`select public.create_month_fees('2026-01')`), /permission denied/));
  });
});

describe('attendance', () => {
  it('one record per student, date and session', async () => {
    await as(TEACHER, async () => {
      await db.query(`insert into public.attendance (student_id, date, session, status) values ($1, '2020-01-01', 'Fajr', 'present')`, [S1]);
      await fails(
        db.query(`insert into public.attendance (student_id, date, session, status) values ($1, '2020-01-01', 'Fajr', 'late')`, [S1]),
        /duplicate key/
      );
    });
  });
});

describe('fund limit', () => {
  it('blocks an expense above the fund balance', async () => {
    const bal = await balance('lillah');
    await as(ACCOUNTANT, () =>
      fails(db.query(`insert into public.expenses (fund, amount, purpose) values ('lillah', $1, 'Too much')`, [bal + 1]), /Not enough balance/)
    );
  });
  it('allows spending the exact balance', async () => {
    const bal = await balance('sadaqah');
    await as(ACCOUNTANT, () => db.query(`insert into public.expenses (fund, amount, purpose) values ('sadaqah', $1, 'All of it')`, [bal]));
    expect(await balance('sadaqah')).toBe(0);
  });
  it('donations and expenses cannot be edited or deleted, even by admin', async () => {
    const d = await one('select id, amount from public.donations limit 1');
    await as(ADMIN, async () => {
      await db.query('update public.donations set amount = 1 where id = $1', [d.id]);
      await db.query('delete from public.donations where id = $1', [d.id]);
      await db.query('delete from public.expenses');
    });
    expect(Number((await one('select amount from public.donations where id = $1', [d.id])).amount)).toBe(Number(d.amount));
    expect(Number((await one('select count(*) n from public.expenses')).n)).toBeGreaterThan(0);
  });
});

describe('voids', () => {
  it('voiding an expense gives the money back to the fund', async () => {
    const e = await one(`select id, amount from public.expenses where fund = 'general' order by created_at limit 1`);
    const before = await balance('general');
    await as(ADMIN, () => db.query(`insert into public.voids (kind, record_id, reason) values ('expense', $1, 'Entered twice')`, [e.id]));
    expect(await balance('general')).toBe(before + Number(e.amount));
  });
  it('the same record cannot be voided twice', async () => {
    const v = await one('select record_id from public.voids limit 1');
    await as(ADMIN, () => fails(db.query(`insert into public.voids (kind, record_id, reason) values ('expense', $1, 'Again')`, [v.record_id]), /duplicate key/));
  });
  it('a donation whose money was spent cannot be voided', async () => {
    // sadaqah was spent down to 0 above
    const d = await one(`select id from public.donations where fund = 'sadaqah' limit 1`);
    await as(ADMIN, () =>
      fails(db.query(`insert into public.voids (kind, record_id, reason) values ('donation', $1, 'Wrong')`, [d.id]), /already been spent/)
    );
  });
  it('voiding an unspent donation removes it from the balance', async () => {
    await as(ACCOUNTANT, () => db.query(`insert into public.donations (fund, amount, donor_name) values ('zakat', 5000, 'Test')`));
    const d = await one(`select id from public.donations where donor_name = 'Test'`);
    const before = await balance('zakat');
    await as(ADMIN, () => db.query(`insert into public.voids (kind, record_id, reason) values ('donation', $1, 'Test entry')`, [d.id]));
    expect(await balance('zakat')).toBe(before - 5000);
  });
  it('only admin can void, and the record must exist', async () => {
    const e = await one(`select id from public.expenses where id not in (select record_id from public.voids) limit 1`);
    await as(ACCOUNTANT, () => fails(db.query(`insert into public.voids (kind, record_id, reason) values ('expense', $1, 'x')`, [e.id]), /row-level security/));
    await as(ADMIN, () =>
      fails(db.query(`insert into public.voids (kind, record_id, reason) values ('expense', gen_random_uuid(), 'x')`), /Record not found/)
    );
  });
});

describe('fees', () => {
  let feeId;
  beforeAll(async () => {
    feeId = (await one(`select id from public.fees where status = 'due' limit 1`)).id;
  });
  it('marking paid sets the date, method and a database receipt number', async () => {
    await as(ACCOUNTANT, () =>
      db.query(`update public.fees set status = 'paid', method = 'jazzcash', reference = 'TX123', receipt_no = 'FAKE-1' where id = $1`, [feeId])
    );
    const f = await one('select * from public.fees where id = $1', [feeId]);
    expect(f.receipt_no).toMatch(/^FR-\d{4}-\d{5}$/);
    expect(f.method).toBe('jazzcash');
    expect(f.reference).toBe('TX123');
    expect(f.paid_on).not.toBeNull();
  });
  it('a paid fee keeps its receipt number and amount', async () => {
    const before = await one('select receipt_no from public.fees where id = $1', [feeId]);
    await as(ACCOUNTANT, async () => {
      await db.query(`update public.fees set receipt_no = 'FAKE-2' where id = $1`, [feeId]);
      await fails(db.query(`update public.fees set amount = 1 where id = $1`, [feeId]), /cannot change amount/);
    });
    expect((await one('select receipt_no from public.fees where id = $1', [feeId])).receipt_no).toBe(before.receipt_no);
  });
  it('marking due again clears the payment', async () => {
    await as(ACCOUNTANT, () => db.query(`update public.fees set status = 'due' where id = $1`, [feeId]));
    const f = await one('select * from public.fees where id = $1', [feeId]);
    expect([f.paid_on, f.method, f.receipt_no, f.reference]).toEqual([null, null, null, '']);
  });
  it('a due fee amount can be changed (discount)', async () => {
    await as(ACCOUNTANT, () => db.query(`update public.fees set amount = 500 where id = $1`, [feeId]));
    expect(Number((await one('select amount from public.fees where id = $1', [feeId])).amount)).toBe(500);
  });
  it('monthly fees skip students who have left', async () => {
    await as(ADMIN, () => db.query(`update public.students set active = false, left_on = current_date where id = $1`, [S2]));
    const n = await as(ACCOUNTANT, async () => (await one(`select public.create_month_fees('2031-05') n`)).n);
    const got = await rows(`select student_id from public.fees where month = '2031-05'`);
    expect(got.map((r) => r.student_id)).not.toContain(S2);
    expect(n).toBe(got.length);
    await as(ADMIN, () => db.query(`update public.students set active = true, left_on = null where id = $1`, [S2]));
  });
  it('a student who left must have a leaving date', async () => {
    await as(ADMIN, () => fails(db.query(`update public.students set active = false where id = $1`, [S2]), /students_left_on/));
  });
});

describe('staff roles', () => {
  it('admin sets another user’s role', async () => {
    await as(ADMIN, () => db.query(`update public.profiles set role = 'teacher' where id = $1`, [NOROLE]));
    expect((await one('select role from public.profiles where id = $1', [NOROLE])).role).toBe('teacher');
  });
  it('admin cannot remove their own admin role', async () => {
    await as(ADMIN, () => fails(db.query(`update public.profiles set role = 'teacher' where id = $1`, [ADMIN]), /own admin role/));
  });
  it('email cannot be changed through profiles', async () => {
    await as(ADMIN, () => db.query(`update public.profiles set email = 'x@y.z' where id = $1`, [TEACHER]));
    expect((await one('select email from public.profiles where id = $1', [TEACHER])).email).toBe('teacher@x.pk');
  });
  it('non-admins cannot change roles', async () => {
    await as(TEACHER, () => db.query(`update public.profiles set role = 'admin' where id = $1`, [TEACHER]));
    expect((await one('select role from public.profiles where id = $1', [TEACHER])).role).toBe('teacher');
  });
});

describe('announcements', () => {
  it('staff read, only admin posts', async () => {
    await as(ADMIN, () => db.query(`insert into public.announcements (title, body, audience) values ('Eid holidays', 'Closed', 'parents')`));
    await as(TEACHER, async () => {
      expect((await rows('select title from public.announcements')).map((r) => r.title)).toContain('Eid holidays');
      await fails(db.query(`insert into public.announcements (title) values ('x')`), /row-level security/);
    });
  });
});

describe('parent portal', () => {
  let token;
  beforeAll(async () => {
    token = await as(ADMIN, async () => (await one(`insert into public.parent_links (student_id) values ($1) returning token`, [S1])).token);
  });
  it('tokens are 64 hex characters', () => {
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });
  it('a parent with the link sees only their child', async () => {
    const v = await as(null, async () => (await one('select public.parent_view($1) v', [token])).v);
    expect(v.student.name).toBe('Muhammad Ahmed');
    expect(v.hifz.length).toBeGreaterThan(0);
    expect(v.hifz.length).toBeLessThanOrEqual(14);
    expect(v.announcements.map((a) => a.title)).toContain('Eid holidays');
    expect(v.announcements.map((a) => a.title)).not.toContain('Monthly fee collection'); // staff-only
    expect(JSON.stringify(v)).not.toContain('Abdullah Khan'); // another student
  });
  it('a wrong token returns nothing', async () => {
    const v = await as(null, async () => (await one('select public.parent_view($1) v', ['0'.repeat(64)])).v);
    expect(v).toBeNull();
  });
  it('the link stops working when the student leaves', async () => {
    await as(ADMIN, () => db.query(`update public.students set active = false, left_on = current_date where id = $1`, [S1]));
    expect((await as(null, async () => one('select public.parent_view($1) v', [token]))).v).toBeNull();
    await as(ADMIN, () => db.query(`update public.students set active = true, left_on = null where id = $1`, [S1]));
  });
  it('only admin can see or make links', async () => {
    await as(TEACHER, async () => {
      expect(await rows('select * from public.parent_links')).toHaveLength(0);
      await fails(db.query(`insert into public.parent_links (student_id) values ($1)`, [S2]), /row-level security/);
    });
  });
});
