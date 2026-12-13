// Supabase Edge Function: ai-writer
// Writes polite Urdu messages for parents, with Gemini or Claude (see _shared/ai.ts).
// The AI key lives only here, as a Supabase secret, and never reaches the browser.
//
// The browser sends { kind, data }. The prompt is built here from a fixed list of
// message types, so the function cannot be used as a general-purpose chatbot.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { MADRASA_NAME, cors, json, staffFromRequest } from '../_shared/common.ts';
import { aiProvider, geminiErrorResponse, geminiText, noAi } from '../_shared/ai.ts';

const SYSTEM = `You write short WhatsApp messages in Urdu from a madrasa in Pakistan to a student's parent or guardian.

Style:
- Polite, warm and respectful, as a madrasa office would write to a parent. Begin with "السلام علیکم ورحمۃ اللہ وبرکاتہ" and address the father as "محترم <name> صاحب".
- Simple everyday Urdu in Urdu script. Keep numbers, dates and lesson references (Para, page) as given.
- 3 to 6 short lines. No emojis, no headings, no English unless it is a name.
- End with "جزاکم اللہ خیراً" and the madrasa name on its own line.
- Use only the facts provided. Do not invent amounts, dates, reasons or progress.
- Never threaten, shame or pressure the family.

Religious rulings: you do not give fatwas or rulings on any religious question (for example Zakat eligibility). If the facts ask for one, do not answer it; the institution's scholar decides those.

Reply with the message text only.`;

// Monthly fund report for the madrasa committee (feature 12). The numbers are calculated
// by the system; AI only explains them in words and must never change one.
const REPORT_SYSTEM = `You explain a madrasa's monthly fund report to its committee, in simple Urdu (Urdu script).

- Use every number exactly as given. Never add, change, round or invent an amount, and do not do new arithmetic.
- Go fund by fund: what came in, what was spent and on what, and what is left.
- Keep it short and plain: one short paragraph per fund, then one closing line. No emojis, no headings.
- Do not give religious rulings (for example, whether a use of Zakat is permitted). If the figures raise such a question, say only that the scholar should review it.

Reply with the report text only.`;

type FundRow = { fund: string; opening: number; received: number; spent: number; closing: number; expenses?: { purpose: string; amount: number }[] };

type Entry = { date: string; sabaq?: string; sabqi?: string; manzil?: string };
type Data = {
  name: string;
  father_name: string;
  class?: string;
  month?: string;
  amount?: number;
  date?: string;
  session?: string;
  entries?: Entry[];
  funds?: FundRow[];
};

const clip = (v: unknown, n = 120) => String(v ?? '').slice(0, n);

function buildPrompt(kind: string, d: Data): string | null {
  const who = `Student: ${clip(d.name)}. Father: ${clip(d.father_name)}.${d.class ? ` Class: ${clip(d.class)}.` : ''}`;
  switch (kind) {
    case 'fee_reminder':
      return `${who}\nWrite a gentle fee reminder. Month: ${clip(d.month, 7)}. Amount due: Rs ${Number(d.amount) || 0}. Say kindly that if it has already been paid, they can ignore this message.`;
    case 'absence':
      return `${who}\nWrite an absence notice. The student was absent on ${clip(d.date, 10)} in ${clip(d.session, 30)}. Ask the parent to let the madrasa know the reason.`;
    case 'late':
      return `${who}\nWrite a short note that the student arrived late on ${clip(d.date, 10)} in ${clip(d.session, 30)}. Ask for help with punctuality.`;
    case 'hifz_summary': {
      const rows = (d.entries ?? []).slice(0, 14).map((e) => `- ${clip(e.date, 10)} | Sabaq: ${clip(e.sabaq) || '—'} | Sabqi: ${clip(e.sabqi) || '—'} | Manzil: ${clip(e.manzil) || '—'}`);
      return `${who}\nWrite a Hifz progress report for the parent in 3–4 lines: current Sabaq position, how regular Sabqi and Manzil have been, and one gentle suggestion for revision at home. Base it only on these records from the last two weeks:\n${rows.join('\n') || '(no records)'}`;
    }
    case 'general':
      return `${who}\nWrite a short, polite general message to the parent, leaving a clear place where staff will add the details.`;
    default:
      return null;
  }
}

const FUNDS = ['zakat', 'lillah', 'sadaqah', 'general'];
const rs = (n: unknown) => `Rs ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;

function buildReportPrompt(d: Data): string | null {
  const funds = (d.funds ?? []).filter((f) => FUNDS.includes(f.fund));
  if (!/^\d{4}-\d{2}$/.test(String(d.month)) || !funds.length) return null;
  const lines = funds.map((f) => {
    const items = (f.expenses ?? []).slice(0, 30).map((e) => `${clip(e.purpose, 100)} ${rs(e.amount)}`);
    return `${f.fund}: opening ${rs(f.opening)}, received ${rs(f.received)}, spent ${rs(f.spent)}, closing ${rs(f.closing)}.${items.length ? ` Spent on: ${items.join('; ')}.` : ' Nothing spent.'}`;
  });
  return `Fund report for ${d.month}.\n${lines.join('\n')}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // Any signed-in staff member with a role; fund reports only for admin and accountant.
  const staff = await staffFromRequest(req, ['admin', 'teacher', 'accountant']);
  if (staff instanceof Response) return staff;

  let body: { kind?: string; data?: Data };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  let system = SYSTEM;
  let prompt: string | null;
  if (body.kind === 'fund_report') {
    if (staff.role === 'teacher') return json({ error: 'Your account does not have access to this.' }, 403);
    prompt = buildReportPrompt(body.data ?? ({} as Data));
    system = REPORT_SYSTEM;
  } else {
    if (!body.data?.name || !body.data?.father_name) return json({ error: 'Missing student details' }, 400);
    prompt = buildPrompt(body.kind ?? '', body.data);
  }
  if (!prompt) return json({ error: 'Unknown message type' }, 400);
  const userText = `${prompt}\nMadrasa name: ${MADRASA_NAME}`;

  const provider = aiProvider();
  if (!provider) return noAi();
  if (provider === 'gemini') {
    try {
      return json({ text: await geminiText(system, userText, 2000) });
    } catch (err) {
      return geminiErrorResponse(err);
    }
  }

  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low' }, // short, simple messages
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: userText }],
    });

    if (response.stop_reason === 'refusal') {
      return json({ error: 'AI could not write this message. Please write it yourself.' }, 422);
    }
    if (response.stop_reason === 'max_tokens') {
      return json({ error: 'AI stopped before finishing. Please try again.' }, 502);
    }
    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('')
      .trim();
    if (!text) return json({ error: 'AI returned an empty message. Please try again.' }, 502);
    return json({ text });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy. Please try again in a minute.' }, 429);
    if (err instanceof Anthropic.AuthenticationError) return json({ error: 'AI is not set up (API key).' }, 500);
    if (err instanceof Anthropic.APIError) return json({ error: `AI error (${err.status}). Please try again.` }, 502);
    console.error(err);
    return json({ error: 'Could not reach AI. Please try again.' }, 502);
  }
});
