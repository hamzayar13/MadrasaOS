// Supabase Edge Function: read-register (feature 14, register photo import)
// Reads student rows from a photo of a paper register. Nothing is saved here: the app
// shows every row to the admin, who corrects and confirms them before they are added.
// Uses Gemini or Claude (see _shared/ai.ts).
import Anthropic from 'npm:@anthropic-ai/sdk';
import { cors, json, staffFromRequest } from '../_shared/common.ts';
import { aiProvider, geminiErrorResponse, geminiJson, noAi } from '../_shared/ai.ts';

const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
type MediaType = (typeof MEDIA_TYPES)[number];
const MAX_BASE64 = 7_000_000; // about 5 MB of image

const SCHEMA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          father_name: { type: 'string' },
          class: { type: 'string' },
          category: { type: 'string', enum: ['Hifz', 'Nazra', ''] },
          guardian_whatsapp: { type: 'string' },
          monthly_fee: { type: ['integer', 'null'] },
          unclear: { type: 'boolean' },
        },
        required: ['name', 'father_name', 'class', 'category', 'guardian_whatsapp', 'monthly_fee', 'unclear'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string' },
  },
  required: ['rows', 'notes'],
  additionalProperties: false,
};

const SYSTEM = `You read photos of student registers from a madrasa in Pakistan and copy each student row exactly.

- The register may be in English or Urdu, handwritten or printed. Write names in the script they appear in; do not translate or transliterate.
- One row per student. Skip headings, totals and empty lines.
- category: "Hifz" or "Nazra" only if the register says so (or the class name does); otherwise "".
- guardian_whatsapp: the phone number as written, or "" if none. monthly_fee: the number in rupees, or null if none.
- Never guess a value you cannot read. Leave it "" (or null) and set unclear to true for that row. Set unclear to true whenever any part of the row is hard to read.
- notes: one short sentence about anything staff should check (for example, a torn or blurred part). Empty string if nothing.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const staff = await staffFromRequest(req, ['admin']);
  if (staff instanceof Response) return staff;

  let image = '';
  let mediaType = '';
  try {
    const body = await req.json();
    image = String(body.image ?? '');
    mediaType = String(body.media_type ?? '');
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  if (!MEDIA_TYPES.includes(mediaType as MediaType)) return json({ error: 'Use a JPG, PNG or WebP photo.' }, 400);
  if (!image || image.length > MAX_BASE64 || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
    return json({ error: 'The photo is missing or larger than 5 MB.' }, 400);
  }

  const provider = aiProvider();
  if (!provider) return noAi();
  const tooLong = 'The register is too long for one photo. Try a photo of fewer rows.';
  if (provider === 'gemini') {
    try {
      const parsed = (await geminiJson(
        SYSTEM,
        [{ inlineData: { mimeType: mediaType, data: image } }, { text: 'Copy every student row from this register.' }],
        SCHEMA,
        16000,
        tooLong,
      )) as { rows?: unknown; notes?: unknown };
      if (!Array.isArray(parsed?.rows)) return json({ error: 'AI returned an unreadable result. Please try again.' }, 502);
      return json({ rows: parsed.rows.slice(0, 200), notes: String(parsed.notes ?? '') });
    } catch (err) {
      return geminiErrorResponse(err);
    }
  }

  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType as MediaType, data: image } },
            { type: 'text', text: 'Copy every student row from this register.' },
          ],
        },
      ],
    });

    if (response.stop_reason === 'refusal') return json({ error: 'AI could not read this photo.' }, 422);
    if (response.stop_reason === 'max_tokens') return json({ error: tooLong }, 422);
    const text = response.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    let parsed: { rows: unknown[]; notes: string };
    try {
      parsed = JSON.parse(text);
    } catch {
      return json({ error: 'AI returned an unreadable result. Please try again.' }, 502);
    }
    if (!Array.isArray(parsed.rows)) return json({ error: 'AI returned an unreadable result. Please try again.' }, 502);
    return json({ rows: parsed.rows.slice(0, 200), notes: String(parsed.notes ?? '') });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy. Please try again in a minute.' }, 429);
    if (err instanceof Anthropic.AuthenticationError) return json({ error: 'AI is not set up (API key).' }, 500);
    if (err instanceof Anthropic.BadRequestError) return json({ error: 'AI could not use this photo. Try a clearer JPG or PNG.' }, 400);
    if (err instanceof Anthropic.APIError) return json({ error: `AI error (${err.status}). Please try again.` }, 502);
    console.error(err);
    return json({ error: 'Could not reach AI. Please try again.' }, 502);
  }
});
