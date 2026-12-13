// Staff accounts, admin only: add a staff member, or set a new password for one.
// Uses the service role key, which Supabase gives every Edge Function; it never reaches the browser.
// Password reset by email is not used: Supabase's built-in email only reaches the project's own team.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { SERVICE_KEY, cors, json, staffFromRequest } from '../_shared/common.ts';

const ROLES = ['admin', 'teacher', 'accountant'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  const staff = await staffFromRequest(req, ['admin']);
  if (staff instanceof Response) return staff;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }
  const password = String(body.password ?? '');
  if (password.length < 8) return json({ error: 'The password must be at least 8 characters.' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (body.action === 'create') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const role = String(body.role ?? '');
    if (!EMAIL.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
    if (!fullName) return json({ error: 'Enter the name.' }, 400);
    if (!ROLES.includes(role)) return json({ error: 'Choose a role.' }, 400);

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error) {
      const taken = /already|exists|registered/i.test(error.message);
      return json({ error: taken ? 'This email already has an account.' : error.message }, taken ? 409 : 400);
    }
    // The database trigger made the profile with no role; give it the chosen one.
    const { error: roleError } = await admin.from('profiles').update({ role, full_name: fullName }).eq('id', data.user.id);
    if (roleError) return json({ error: roleError.message }, 500);
    return json({ id: data.user.id, email, full_name: fullName, role });
  }

  if (body.action === 'set_password') {
    const userId = String(body.user_id ?? '');
    const { data: profile } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (!profile) return json({ error: 'Staff member not found.' }, 404);
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: 'Unknown action.' }, 400);
});
