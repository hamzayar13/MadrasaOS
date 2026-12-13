// Lists every English UI string that needs an Urdu translation in src/lib/ur.js.
// Used by tests/i18n.test.js; run directly to print missing ones: node scripts/ui-strings.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|mjs)$/.test(f) && !/(ur|seed)\.js$/.test(f)) files.push(p);
  }
})(src);

const keys = new Set(); // shown through t()
const listed = new Set(); // label/title/text/q values, some of which are CSV headers
const lit = (s) => s.replace(/\\'/g, "'");
for (const f of files) {
  const code = readFileSync(f, 'utf8');
  // t('...') with a literal string
  for (const m of code.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(lit(m[1]));
  // label: '...', title: '...', text: '...', q: '...' in lists that are passed through t()
  for (const m of code.matchAll(/\b(label|title|text|q): '((?:[^'\\]|\\.)*)'/g)) listed.add(lit(m[2]));
  // const LABEL = { present: 'Present', ... }, AUDIENCE, ROLES, MESSAGE_KINDS
  for (const block of code.matchAll(/(?:const|export const) (LABEL|AUDIENCE|ROLES|MESSAGE_KINDS) = \{([^}]*)\}/g)) {
    for (const m of block[2].matchAll(/:\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(lit(m[1]));
  }
  // SESSIONS and CATEGORIES arrays
  for (const block of code.matchAll(/export const (SESSIONS|CATEGORIES) = \[([^\]]*)\]/g)) {
    for (const m of block[2].matchAll(/'((?:[^'\\]|\\.)*)'/g)) keys.add(lit(m[1]));
  }
}
// Messages shown from the demo backend / API layer that pass through t() on screen.
for (const k of ['Not enough balance in this fund.', 'Present', 'Absent', 'Late', 'Hifz', 'Nazra']) keys.add(k);

// CSV column headers stay in English (for spreadsheets), unless the same text is also shown on screen.
const CSV = /^(Name|Father name|Class|Category|Guardian WhatsApp|Monthly fee|Status|Left on|Voucher|Student|Month|Amount|Paid on|Method|Transaction ID|Receipt|Date|Type|Fund|Donor \/ purpose|Void)$/;
for (const k of listed) if (!CSV.test(k) || keys.has(k)) keys.add(k);
export const UI_STRINGS = [...keys].filter((k) => k.trim()).sort();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { UR } = await import('../src/lib/ur.js');
  const missing = UI_STRINGS.filter((k) => !(k in UR));
  console.log(missing.length ? missing.join('\n') : 'All strings translated.');
  console.error(`${UI_STRINGS.length} strings, ${missing.length} missing`);
}
