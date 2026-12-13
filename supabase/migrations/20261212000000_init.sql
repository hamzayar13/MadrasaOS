-- MadrasaOS: initial schema
-- Row level security is ON for every table. Only signed-in staff with a role can
-- read or write, and each role only touches its own tables.

-- ============ roles ============
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  role text check (role in ('admin', 'teacher', 'accountant')),  -- null = no access yet
  created_at timestamptz not null default now()
);

-- New sign-ups get a profile with NO role. An admin must grant one (see README).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- has_role('admin','teacher') → true if the current user has one of those roles
create function public.has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = any (roles));
$$;

-- ============ tables ============
create table public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  father_name text not null check (length(trim(father_name)) > 0),
  class text not null,
  category text not null check (category in ('Hifz', 'Nazra')),
  guardian_whatsapp text not null default '',
  monthly_fee numeric(10, 0) not null default 0 check (monthly_fee >= 0),
  created_at timestamptz not null default now()
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  date date not null,
  session text not null,                       -- class session or prayer time
  status text not null check (status in ('present', 'absent', 'late')),
  updated_at timestamptz not null default now(),
  unique (student_id, date, session)           -- rule: one record per student per date and session
);

create table public.hifz (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  date date not null,
  sabaq text not null default '',
  sabqi text not null default '',
  manzil text not null default '',
  created_at timestamptz not null default now()
);
create index hifz_student_date on public.hifz (student_id, date desc);

create table public.fees (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- 'YYYY-MM'
  amount numeric(10, 0) not null check (amount >= 0),
  status text not null default 'due' check (status in ('paid', 'due')),
  unique (student_id, month)
);

create type public.fund_type as enum ('zakat', 'lillah', 'sadaqah', 'general');

create sequence public.receipt_seq;
create table public.donations (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique
    default ('MOS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.receipt_seq')::text, 5, '0')),
  donor_name text not null default 'Anonymous',
  phone text not null default '',
  fund public.fund_type not null,
  amount numeric(12, 0) not null check (amount > 0),
  date date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  fund public.fund_type not null,
  amount numeric(12, 0) not null check (amount > 0),
  purpose text not null check (length(trim(purpose)) > 0),
  date date not null default current_date,
  created_at timestamptz not null default now()
);

-- ============ rule: fund limit ============
-- An expense above the fund's balance is refused, even if the app is bypassed.
-- The advisory lock stops two expenses from overspending the same fund at once.
create function public.check_fund_balance() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  bal numeric;
begin
  perform pg_advisory_xact_lock(hashtext('fund:' || new.fund::text));
  select coalesce((select sum(amount) from donations where fund = new.fund), 0)
       - coalesce((select sum(amount) from expenses where fund = new.fund), 0)
    into bal;
  if new.amount > bal then
    raise exception 'Not enough balance in this fund.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger expenses_fund_limit before insert on public.expenses
  for each row execute function public.check_fund_balance();

-- ============ views ============
create view public.fund_balances with (security_invoker = true) as
select f.fund,
       coalesce(d.total, 0) as received,
       coalesce(e.total, 0) as spent,
       coalesce(d.total, 0) - coalesce(e.total, 0) as balance
from unnest(enum_range(null::public.fund_type)) as f (fund)
left join (select fund, sum(amount) total from public.donations group by fund) d using (fund)
left join (select fund, sum(amount) total from public.expenses group by fund) e using (fund);

create view public.manzil_status with (security_invoker = true) as
select student_id, max(date) as last_manzil_date
from public.hifz
where length(trim(manzil)) > 0
group by student_id;

-- Create due fee records for a month from each student's monthly fee. Returns rows added.
create function public.create_month_fees(p_month text) returns integer
language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  insert into fees (student_id, month, amount, status)
  select id, p_month, monthly_fee, 'due' from students where monthly_fee > 0
  on conflict (student_id, month) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============ row level security ============
alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.attendance enable row level security;
alter table public.hifz enable row level security;
alter table public.fees enable row level security;
alter table public.donations enable row level security;
alter table public.expenses enable row level security;

-- profiles: everyone reads their own; admins read and change all
create policy "own profile" on public.profiles for select using (id = auth.uid() or public.has_role('admin'));
create policy "admin edits profiles" on public.profiles for update using (public.has_role('admin')) with check (public.has_role('admin'));

-- students: all staff can read; admin manages
create policy "staff read students" on public.students for select using (public.has_role('admin', 'teacher', 'accountant'));
create policy "admin adds students" on public.students for insert with check (public.has_role('admin'));
create policy "admin edits students" on public.students for update using (public.has_role('admin')) with check (public.has_role('admin'));
create policy "admin removes students" on public.students for delete using (public.has_role('admin'));

-- attendance + hifz: admin and teacher
create policy "teach read attendance" on public.attendance for select using (public.has_role('admin', 'teacher'));
create policy "teach add attendance" on public.attendance for insert with check (public.has_role('admin', 'teacher'));
create policy "teach edit attendance" on public.attendance for update using (public.has_role('admin', 'teacher')) with check (public.has_role('admin', 'teacher'));

create policy "teach read hifz" on public.hifz for select using (public.has_role('admin', 'teacher'));
create policy "teach add hifz" on public.hifz for insert with check (public.has_role('admin', 'teacher'));
create policy "teach edit hifz" on public.hifz for update using (public.has_role('admin', 'teacher')) with check (public.has_role('admin', 'teacher'));

-- fees: admin and accountant
create policy "acct read fees" on public.fees for select using (public.has_role('admin', 'accountant'));
create policy "acct add fees" on public.fees for insert with check (public.has_role('admin', 'accountant'));
create policy "acct edit fees" on public.fees for update using (public.has_role('admin', 'accountant')) with check (public.has_role('admin', 'accountant'));

-- donations + expenses: admin and accountant may read and add.
-- No update or delete policies: receipts and spending records cannot be changed or removed.
create policy "acct read donations" on public.donations for select using (public.has_role('admin', 'accountant'));
create policy "acct add donations" on public.donations for insert with check (public.has_role('admin', 'accountant'));
create policy "acct read expenses" on public.expenses for select using (public.has_role('admin', 'accountant'));
create policy "acct add expenses" on public.expenses for insert with check (public.has_role('admin', 'accountant'));

-- the receipt number sequence is used by inserts from signed-in staff
grant usage on sequence public.receipt_seq to authenticated;
revoke execute on function public.create_month_fees(text) from public, anon;
grant execute on function public.create_month_fees(text) to authenticated;
