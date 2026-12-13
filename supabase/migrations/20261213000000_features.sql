-- MadrasaOS: second migration (run after 20261212000000_init.sql)
-- Adds: staff emails and role safety, students who have left, fee payment details and
-- receipts, voiding donations/expenses with a reason, announcements, parent portal links.

-- ============ staff ============
alter table public.profiles add column email text not null default '';
update public.profiles p set email = coalesce(u.email, '') from auth.users u where u.id = p.id;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.email, ''));
  return new;
end $$;

-- Admins change only name and role. Nobody can remove their own admin role (no lock-out).
create function public.profiles_before_update() returns trigger
language plpgsql set search_path = public as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  if old.id = auth.uid() and old.role = 'admin' and new.role is distinct from 'admin' then
    raise exception 'You cannot remove your own admin role.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_before_update();

-- ============ students who have left ============
alter table public.students
  add column active boolean not null default true,
  add column left_on date,
  add constraint students_left_on check (active = (left_on is null));

-- Monthly fees are only created for students who are still enrolled.
create or replace function public.create_month_fees(p_month text) returns integer
language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  insert into fees (student_id, month, amount, status)
  select id, p_month, monthly_fee, 'due' from students where monthly_fee > 0 and active
  on conflict (student_id, month) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============ fee payments ============
create sequence public.fee_receipt_seq;
alter table public.fees
  add column paid_on date,
  add column method text check (method in ('cash', 'jazzcash', 'easypaisa', 'raast', 'bank')),
  add column reference text not null default '',
  add column receipt_no text unique;

-- Paid fees get a date, a method and a receipt number from the database, so receipt
-- numbers can't be chosen by the app. Marking a fee Due again clears the payment.
create function public.fees_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'paid' and new.status = 'paid' then
      if new.amount <> old.amount then
        raise exception 'A paid fee cannot change amount. Mark it Due first.' using errcode = 'P0001';
      end if;
      new.receipt_no := old.receipt_no;
      return new;
    end if;
  end if;
  if new.status = 'paid' then
    new.paid_on := coalesce(new.paid_on, current_date);
    new.method := coalesce(new.method, 'cash');
    new.receipt_no := 'FR-' || to_char(new.paid_on, 'YYYY') || '-' || lpad(nextval('public.fee_receipt_seq')::text, 5, '0');
  else
    new.paid_on := null;
    new.method := null;
    new.reference := '';
    new.receipt_no := null;
  end if;
  return new;
end $$;
create trigger fees_payment before insert or update on public.fees
  for each row execute function public.fees_before_write();

-- ============ voids ============
-- Donations and expenses are never edited or deleted. A mistake is corrected by voiding
-- the record with a reason: it stays visible, marked void, and stops counting in balances.
create table public.voids (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('donation', 'expense')),
  record_id uuid not null,
  reason text not null check (length(trim(reason)) > 0),
  voided_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, record_id)
);

create function public.fund_balance(p_fund public.fund_type) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(d.amount) from donations d where d.fund = p_fund
                     and not exists (select 1 from voids v where v.kind = 'donation' and v.record_id = d.id)), 0)
       - coalesce((select sum(e.amount) from expenses e where e.fund = p_fund
                     and not exists (select 1 from voids v where v.kind = 'expense' and v.record_id = e.id)), 0);
$$;
-- internal: used by the triggers below, not callable from the app (it skips row level security)
revoke execute on function public.fund_balance(public.fund_type) from public, anon, authenticated;

create or replace function public.check_fund_balance() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('fund:' || new.fund::text));
  if new.amount > public.fund_balance(new.fund) then
    raise exception 'Not enough balance in this fund.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create function public.voids_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f public.fund_type;
  amt numeric;
begin
  new.voided_by := auth.uid();
  new.created_at := now();
  if new.kind = 'donation' then
    select fund, amount into f, amt from donations where id = new.record_id;
  else
    select fund, amount into f, amt from expenses where id = new.record_id;
  end if;
  if f is null then
    raise exception 'Record not found.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('fund:' || f::text));
  -- Voiding a donation must not leave the fund below zero (money already spent).
  if new.kind = 'donation' and public.fund_balance(f) - amt < 0 then
    raise exception 'Cannot void: money from this donation has already been spent.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger voids_check before insert on public.voids
  for each row execute function public.voids_before_insert();

create or replace view public.fund_balances with (security_invoker = true) as
select f.fund,
       coalesce(d.total, 0) as received,
       coalesce(e.total, 0) as spent,
       coalesce(d.total, 0) - coalesce(e.total, 0) as balance
from unnest(enum_range(null::public.fund_type)) as f (fund)
left join (select x.fund, sum(x.amount) total from public.donations x
           where not exists (select 1 from public.voids v where v.kind = 'donation' and v.record_id = x.id)
           group by x.fund) d using (fund)
left join (select x.fund, sum(x.amount) total from public.expenses x
           where not exists (select 1 from public.voids v where v.kind = 'expense' and v.record_id = x.id)
           group by x.fund) e using (fund);

-- ============ announcements ============
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  body text not null default '',
  audience text not null default 'all' check (audience in ('all', 'parents', 'staff')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ============ parent portal ============
-- Each student can have one private link. The token is 64 random hex characters.
create table public.parent_links (
  student_id uuid primary key references public.students (id) on delete cascade,
  token text not null unique
    default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now()
);

-- What a parent sees, by token only. Runs as the owner so parents need no account,
-- and returns only this one student's records.
create function public.parent_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.students;
begin
  if p_token is null or length(p_token) <> 64 then
    return null;
  end if;
  select st.* into s from parent_links l join students st on st.id = l.student_id
  where l.token = p_token and st.active;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'student', jsonb_build_object('name', s.name, 'father_name', s.father_name, 'class', s.class, 'category', s.category),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('date', a.date, 'session', a.session, 'status', a.status) order by a.date desc, a.session)
      from attendance a where a.student_id = s.id and a.date >= current_date - 30), '[]'::jsonb),
    'fees', coalesce((
      select jsonb_agg(jsonb_build_object('month', f.month, 'amount', f.amount, 'status', f.status, 'paid_on', f.paid_on, 'receipt_no', f.receipt_no) order by f.month desc)
      from fees f where f.student_id = s.id and f.month >= to_char(current_date - interval '11 months', 'YYYY-MM')), '[]'::jsonb),
    'hifz', case when s.category = 'Hifz' then coalesce((
      select jsonb_agg(h.x order by h.d desc, h.c desc)
      from (select jsonb_build_object('date', date, 'sabaq', sabaq, 'sabqi', sabqi, 'manzil', manzil) x, date d, created_at c
            from hifz where student_id = s.id order by date desc, created_at desc limit 14) h), '[]'::jsonb)
      else '[]'::jsonb end,
    'announcements', coalesce((
      select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc)
      from (select * from announcements where audience in ('all', 'parents') order by created_at desc limit 10) n), '[]'::jsonb)
  );
end $$;
revoke execute on function public.parent_view(text) from public;
grant execute on function public.parent_view(text) to anon, authenticated;

-- ============ row level security ============
alter table public.voids enable row level security;
alter table public.announcements enable row level security;
alter table public.parent_links enable row level security;

create policy "acct read voids" on public.voids for select using (public.has_role('admin', 'accountant'));
create policy "admin adds voids" on public.voids for insert with check (public.has_role('admin'));

create policy "staff read announcements" on public.announcements for select using (public.has_role('admin', 'teacher', 'accountant'));
create policy "admin adds announcements" on public.announcements for insert with check (public.has_role('admin'));
create policy "admin removes announcements" on public.announcements for delete using (public.has_role('admin'));

create policy "admin reads parent links" on public.parent_links for select using (public.has_role('admin'));
create policy "admin adds parent links" on public.parent_links for insert with check (public.has_role('admin'));
create policy "admin removes parent links" on public.parent_links for delete using (public.has_role('admin'));

grant usage on sequence public.fee_receipt_seq to authenticated;
