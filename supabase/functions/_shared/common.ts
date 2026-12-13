// Shared by the Edge Functions. Folders starting with "_" are not deployed as functions.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const MADRASA_NAME = Deno.env.get('MADRASA_NAME') ?? 'Madrasa Noor-ul-Quran';

// Keys. `npm run setup` stores them as MADRASA_PUBLIC_KEY / MADRASA_SERVICE_KEY, so the functions
// work with both the newer (sb_publishable / sb_secret) and the older (anon / service_role) keys.
export const PUBLIC_KEY = Deno.env.get('MADRASA_PUBLIC_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!;
export const SERVICE_KEY = Deno.env.get('MADRASA_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

export type Staff = { supabase: SupabaseClient; userId: string; role: 'admin' | 'teacher' | 'accountant' };

// Every function calls this first: it checks the caller's sign-in and role itself (functions are
// deployed with the gateway's JWT check off, which does not work with the newer signing keys).
// Signs in as the caller, so every query below runs under their row level security.
// Returns a Response (to send back as-is) when the caller may not use this function.
export async function staffFromRequest(req: Request, allowed: Staff['role'][]): Promise<Staff | Response> {
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, PUBLIC_KEY, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return json({ error: 'Please sign in again.' }, 401);
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', userData.user.id).maybeSingle();
  const role = profile?.role as Staff['role'] | null;
  if (!role || !allowed.includes(role)) return json({ error: 'Your account does not have access to this.' }, 403);
  return { supabase, userId: userData.user.id, role };
}

// Today in Pakistan (UTC+5, no daylight saving), as YYYY-MM-DD.
export function todayPK(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
}
