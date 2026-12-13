// Which AI the functions use, and the Gemini calls.
// - GEMINI_API_KEY set     → Google Gemini (free tier available; for dummy/test data only: on the
//                            free tier Google may use what is sent to improve its products)
// - ANTHROPIC_API_KEY set  → Claude
// - neither                → AI is off; the app falls back to ready-made templates
// `npm run setup` sets whichever key is given. Gemini wins if both are set.
import { ApiError, GoogleGenAI, type Part } from 'npm:@google/genai@^3.9.0';
import { z } from 'npm:zod@^4';
import { json } from './common.ts';

export type Provider = 'gemini' | 'claude';

export function aiProvider(): Provider | null {
  if (Deno.env.get('GEMINI_API_KEY')) return 'gemini';
  if (Deno.env.get('ANTHROPIC_API_KEY')) return 'claude';
  return null;
}

// The app looks for code "no_ai" and uses its templates instead.
export const noAi = () => json({ error: 'AI is not set up. Run the setup again with an AI key.', code: 'no_ai' }, 503);

// Gemini 3.5 Flash-Lite: Google's fast, low-cost model with image input, function calling and
// structured output. Override with the GEMINI_MODEL secret if Google retires it.
const MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const client = () => new GoogleGenAI({ apiKey: Deno.env.get('GEMINI_API_KEY')! });

/** Thrown with a message that is safe to show staff, and the HTTP status to send. */
export class AiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type Response = { text?: string; candidates?: { finishReason?: string }[]; promptFeedback?: { blockReason?: string } };

// Gemini reports refusals and cut-offs through finishReason / blockReason, not as errors.
function checkFinish(r: Response, cutOff: string) {
  if (r.promptFeedback?.blockReason) throw new AiError('AI could not do this request.', 422);
  const reason = r.candidates?.[0]?.finishReason;
  if (reason === 'MAX_TOKENS') throw new AiError(cutOff, 422);
  if (reason && reason !== 'STOP') throw new AiError('AI could not do this request.', 422);
}

export function geminiErrorResponse(err: unknown) {
  if (err instanceof AiError) return json({ error: err.message }, err.status);
  if (err instanceof ApiError) {
    if (err.status === 429) return json({ error: 'AI is busy or the free daily limit is used up. Please try again later.' }, 429);
    if (err.status === 401 || err.status === 403) return json({ error: 'AI is not set up correctly (Gemini API key).' }, 500);
    if (err.status === 400) return json({ error: 'AI could not use this request. Please try again.' }, 400);
    return json({ error: `AI error (${err.status}). Please try again.` }, 502);
  }
  console.error(err);
  return json({ error: 'Could not reach AI. Please try again.' }, 502);
}

/** One plain-text answer. */
export async function geminiText(system: string, prompt: string, maxTokens: number): Promise<string> {
  const r = await client().models.generateContent({
    model: MODEL,
    contents: prompt,
    config: { systemInstruction: system, maxOutputTokens: maxTokens },
  });
  checkFinish(r, 'AI stopped before finishing. Please try again.');
  const text = (r.text ?? '').trim();
  if (!text) throw new AiError('AI returned an empty answer. Please try again.', 502);
  return text;
}

/** An answer that must match a JSON schema (parts may include an image). */
export async function geminiJson(system: string, parts: Part[], schema: unknown, maxTokens: number, cutOff: string): Promise<unknown> {
  const r = await client().models.generateContent({
    model: MODEL,
    contents: [{ role: 'user', parts }],
    config: { systemInstruction: system, maxOutputTokens: maxTokens, responseMimeType: 'application/json', responseJsonSchema: schema },
  });
  checkFinish(r, cutOff);
  try {
    return JSON.parse(r.text ?? '');
  } catch {
    throw new AiError('AI returned an unreadable result. Please try again.', 502);
  }
}

export type Tool = {
  name: string;
  description: string;
  schema: z.ZodObject;
  run: (args: never) => Promise<string>;
};

/**
 * Answers a question by letting Gemini call read-only tools, at most `maxSteps` rounds.
 * The chat keeps the full history (including Gemini's thought signatures, which must be sent back).
 * Every tool input is checked against its schema before it runs.
 */
export async function geminiWithTools(system: string, question: string, tools: Tool[], maxSteps: number): Promise<string> {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const chat = client().chats.create({
    model: MODEL,
    config: {
      systemInstruction: system,
      maxOutputTokens: 8000,
      automaticFunctionCalling: { disable: true },
      tools: [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parametersJsonSchema: z.toJSONSchema(t.schema),
          })),
        },
      ],
    },
  });

  let r = await chat.sendMessage({ message: question });
  for (let step = 0; ; step++) {
    const calls = r.functionCalls ?? [];
    if (!calls.length) {
      checkFinish(r, 'The answer was too long. Try asking something more specific.');
      const text = (r.text ?? '').trim();
      if (!text) throw new AiError('AI returned an empty answer. Please try again.', 502);
      return text;
    }
    if (step >= maxSteps) throw new AiError('The question needed too many steps. Try asking something more specific.', 422);

    const results: Part[] = [];
    for (const call of calls) {
      const tool = byName.get(call.name ?? '');
      let output: string;
      if (!tool) {
        output = JSON.stringify({ error: `No tool named ${call.name}.` });
      } else {
        const args = tool.schema.safeParse(call.args ?? {});
        output = args.success ? await tool.run(args.data as never) : JSON.stringify({ error: `Invalid input: ${args.error.message}` });
      }
      results.push({ functionResponse: { id: call.id, name: call.name, response: { output } } });
    }
    r = await chat.sendMessage({ message: results });
  }
}
