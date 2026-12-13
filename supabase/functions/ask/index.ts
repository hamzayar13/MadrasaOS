// Supabase Edge Function: ask (feature 13, question assistant)
// Answers staff questions such as "Whose fees are due?" from the madrasa's own records.
// The AI (Gemini or Claude, see _shared/ai.ts) can only read through the tools below, and every
// tool queries the database as the signed-in user, so row level security applies: a teacher's
// question can never see fees.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { betaZodTool } from 'npm:@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'npm:zod@^4';
import { MADRASA_NAME, cors, json, staffFromRequest, todayPK } from '../_shared/common.ts';
import { type Tool, aiProvider, geminiErrorResponse, geminiWithTools, noAi } from '../_shared/ai.ts';

// One definition per tool, used by both AIs. The input is checked against the schema before run().
const tool = <S extends z.ZodObject>(t: { name: string; description: string; schema: S; run: (args: z.infer<S>) => Promise<string> }) =>
  t as unknown as Tool;

const CAN_SEE: Record<string, string> = {
  admin: 'students, attendance, Hifz records, fees and funds',
  teacher: 'students, attendance and Hifz records (not fees or funds)',
  accountant: 'students, fees and funds (not attendance or Hifz records)',
};

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD');
const MAX_ROWS = 200;
const out = (rows: unknown) => JSON.stringify(rows);
const fail = (msg: string) => JSON.stringify({ error: msg });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const staff = await staffFromRequest(req, ['admin', 'teacher', 'accountant']);
  if (staff instanceof Response) return staff;
  const { supabase, role } = staff;

  let question = '';
  try {
    question = String((await req.json()).question ?? '').trim().slice(0, 500);
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  if (!question) return json({ error: 'Type a question first.' }, 400);

  const names = async () => {
    const { data } = await supabase.from('students').select('id, name');
    return new Map((data ?? []).map((s) => [s.id, s.name]));
  };

  const tools: Tool[] = [
    tool({
      name: 'find_students',
      description:
        'Search students by name, father name or class (case-insensitive). An empty query lists all students. Returns id, name, father name, class, category (Hifz/Nazra), monthly fee and whether still enrolled.',
      schema: z.object({ query: z.string(), include_left: z.boolean() }),
      run: async ({ query, include_left }) => {
        let q = supabase.from('students').select('id, name, father_name, class, category, monthly_fee, active, left_on').order('name').limit(MAX_ROWS);
        if (!include_left) q = q.eq('active', true);
        const term = query.trim().replace(/[,%()]/g, ' ');
        if (term) q = q.or(`name.ilike.%${term}%,father_name.ilike.%${term}%,class.ilike.%${term}%`);
        const { data, error } = await q;
        return error ? fail(error.message) : out(data);
      },
    }),
    tool({
      name: 'fee_records',
      description: 'Fee records for one month: student, amount, paid or due, and payment date, method and receipt number when paid.',
      schema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).describe('YYYY-MM'), status: z.enum(['paid', 'due', 'any']) }),
      run: async ({ month, status }) => {
        let q = supabase.from('fees').select('student_id, month, amount, status, paid_on, method, receipt_no').eq('month', month).limit(MAX_ROWS);
        if (status !== 'any') q = q.eq('status', status);
        const { data, error } = await q;
        if (error) return fail(error.message);
        const n = await names();
        return out((data ?? []).map((f) => ({ ...f, student: n.get(f.student_id) ?? 'Unknown' })));
      },
    }),
    tool({
      name: 'attendance_summary',
      description:
        'Attendance between two dates (inclusive, at most 92 days apart), counted per student and status. Optionally only one status. Sessions are class times or prayer times.',
      schema: z.object({ from: date, to: date, status: z.enum(['present', 'absent', 'late', 'any']) }),
      run: async ({ from, to, status }) => {
        if ((Date.parse(to) - Date.parse(from)) / 86400000 > 92) return fail('Range too long: use at most 92 days.');
        let q = supabase.from('attendance').select('student_id, date, session, status').gte('date', from).lte('date', to).limit(5000);
        if (status !== 'any') q = q.eq('status', status);
        const { data, error } = await q;
        if (error) return fail(error.message);
        const n = await names();
        const counts = new Map<string, Record<string, number>>();
        for (const a of data ?? []) {
          const c = counts.get(a.student_id) ?? {};
          c[a.status] = (c[a.status] ?? 0) + 1;
          counts.set(a.student_id, c);
        }
        return out({ records: data?.length ?? 0, per_student: [...counts].map(([id, c]) => ({ student: n.get(id) ?? 'Unknown', ...c })) });
      },
    }),
    tool({
      name: 'hifz_records',
      description: 'Sabaq, Sabqi and Manzil entries for one Hifz student over the last N days. Get the student_id from find_students first.',
      schema: z.object({ student_id: z.string().uuid(), days: z.number().int().min(1).max(90) }),
      run: async ({ student_id, days }) => {
        const from = new Date(Date.parse(todayPK()) - days * 86400000).toISOString().slice(0, 10);
        const { data, error } = await supabase
          .from('hifz')
          .select('date, sabaq, sabqi, manzil')
          .eq('student_id', student_id)
          .gte('date', from)
          .order('date', { ascending: false })
          .limit(MAX_ROWS);
        return error ? fail(error.message) : out(data);
      },
    }),
    tool({
      name: 'last_manzil',
      description: 'For every Hifz student still enrolled: the date Manzil was last recited (null if never). The madrasa alerts after 7 days.',
      schema: z.object({}),
      run: async () => {
        const [{ data: st, error: e1 }, { data: ms, error: e2 }] = await Promise.all([
          supabase.from('students').select('id, name, class').eq('category', 'Hifz').eq('active', true),
          supabase.from('manzil_status').select('student_id, last_manzil_date'),
        ]);
        if (e1 || e2) return fail((e1 ?? e2)!.message);
        const last = new Map((ms ?? []).map((m) => [m.student_id, m.last_manzil_date]));
        return out((st ?? []).map((s) => ({ student: s.name, class: s.class, last_manzil: last.get(s.id) ?? null })));
      },
    }),
    tool({
      name: 'funds',
      description:
        'Current balance of each fund (zakat, lillah, sadaqah, general), plus the donations and expenses between two dates. Voided records are excluded.',
      schema: z.object({ from: date, to: date }),
      run: async ({ from, to }) => {
        const [b, d, e, v] = await Promise.all([
          supabase.from('fund_balances').select('*'),
          supabase.from('donations').select('id, date, donor_name, fund, amount, receipt_no').gte('date', from).lte('date', to).limit(MAX_ROWS),
          supabase.from('expenses').select('id, date, fund, amount, purpose').gte('date', from).lte('date', to).limit(MAX_ROWS),
          supabase.from('voids').select('record_id'),
        ]);
        const err = b.error ?? d.error ?? e.error ?? v.error;
        if (err) return fail(err.message);
        const voided = new Set((v.data ?? []).map((x) => x.record_id));
        const strip = <T extends { id: string }>(rows: T[] | null) => (rows ?? []).filter((r) => !voided.has(r.id)).map(({ id: _id, ...r }) => r);
        return out({ balances: b.data, donations: strip(d.data), expenses: strip(e.data) });
      },
    }),
  ];

  const system = `You answer questions from the staff of ${MADRASA_NAME}, a madrasa in Pakistan, using only its own records.

Today is ${todayPK()} (Pakistan time). This user is ${role === 'admin' ? 'an admin' : `a ${role}`} and can see ${CAN_SEE[role]}. If a question needs records this role cannot see, say so instead of guessing.

- Get every fact from the tools. Never invent names, numbers or dates. If the records don't answer the question, say so.
- Reply in the language of the question (English, or Urdu in Urdu script).
- Be short and direct. Use a plain list when naming several students. Amounts in Rs.
- Do not give religious rulings (for example, who may receive Zakat). Say the madrasa's scholar decides those.
- You can only read records. If asked to change something, say it must be done in the app.`;

  const provider = aiProvider();
  if (!provider) return noAi();
  if (provider === 'gemini') {
    try {
      return json({ text: await geminiWithTools(system, question, tools, 8) });
    } catch (err) {
      return geminiErrorResponse(err);
    }
  }

  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const claudeTools = tools.map((t) =>
    betaZodTool({ name: t.name, description: t.description, inputSchema: t.schema, run: t.run as (args: Record<string, unknown>) => Promise<string> }),
  );
  try {
    const final = await client.beta.messages
      .toolRunner({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        max_iterations: 8,
        output_config: { effort: 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        tools: claudeTools,
        messages: [{ role: 'user', content: question }],
      })
      .runUntilDone();

    if (final.stop_reason === 'refusal') return json({ error: 'AI could not answer this question.' }, 422);
    if (final.stop_reason === 'tool_use' || final.stop_reason === 'max_tokens') {
      return json({ error: 'The question needed too many steps. Try asking something more specific.' }, 422);
    }
    const text = final.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (!text) return json({ error: 'AI returned an empty answer. Please try again.' }, 502);
    return json({ text });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy. Please try again in a minute.' }, 429);
    if (err instanceof Anthropic.AuthenticationError) return json({ error: 'AI is not set up (API key).' }, 500);
    if (err instanceof Anthropic.APIError) return json({ error: `AI error (${err.status}). Please try again.` }, 502);
    console.error(err);
    return json({ error: 'Could not reach AI. Please try again.' }, 502);
  }
});
