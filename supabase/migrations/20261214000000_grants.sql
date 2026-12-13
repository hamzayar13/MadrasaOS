-- MadrasaOS: third migration (run after the first two). Safe to run more than once.
-- Newer Supabase projects no longer give the app's database roles access to new tables
-- automatically, so it is granted here. Row level security (first two migrations) still
-- decides which rows each staff role may read or change: for example, donations and expenses
-- have no update or delete policy, so nobody can change them even with these grants.

grant usage on schema public to anon, authenticated, service_role;

-- Signed-in staff.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- The server functions' service key (staff-admin sets roles with it; it bypasses RLS).
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Functions the app and the security rules call. (fund_balance stays internal.)
grant execute on function public.has_role(text[]) to authenticated;
grant execute on function public.create_month_fees(text) to authenticated;
grant execute on function public.parent_view(text) to anon, authenticated;

-- Signed-out visitors get no table access at all. The parent page only calls parent_view().
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
