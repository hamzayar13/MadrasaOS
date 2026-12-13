#!/usr/bin/env node
// MadrasaOS setup: `npm run setup`
//
// Sets up MadrasaOS in the user's OWN Supabase account, so all data stays with them:
//   1. picks (or creates) their Supabase project
//   2. creates the database tables and security rules (supabase/migrations)
//   3. creates (or resets) the admin login
//   4. turns off public sign-ups (only the admin adds staff, on the Staff page)
//   5. uploads the server functions (staff accounts, AI) and their settings
//   6. writes .env and builds the website into dist/
// Safe to run again: finished steps are skipped. Running it again is also how a forgotten
// admin password is reset.
//
// It uses the Supabase Management API with a personal access token that the user pastes in.
// The token is only kept in memory while this runs; it is never saved.

import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';
import { createClient } from '@supabase/supabase-js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.supabase.com';
const MIGRATIONS = [
  'supabase/migrations/20261212000000_init.sql',
  'supabase/migrations/20261213000000_features.sql',
  'supabase/migrations/20261214000000_grants.sql',
];
const FUNCTIONS = ['staff-admin', 'ai-writer', 'ask', 'read-register'];
const REGION = 'ap-south-1'; // Mumbai, the closest Supabase region to Pakistan

// ---------------------------------------------------------------- console helpers
const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const step = (n, s) => console.log(`\n${bold(`Step ${n}.`)} ${s}`);
const ok = (s) => console.log(`  ${green('✓')} ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class SetupError extends Error {}
const fail = (msg) => {
  throw new SetupError(msg);
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let hiding = false;
const write = rl._writeToOutput?.bind(rl);
if (write) {
  rl._writeToOutput = (s) => {
    if (!hiding) return write(s);
    if (s.includes('\n') || s.includes('\r')) return write('\n');
    write('*'.repeat(s.length));
  };
}
function question(q) {
  return new Promise((resolve) => rl.question(q, resolve));
}
async function ask(label, { hidden = false, fallback = '', check } = {}) {
  for (;;) {
    const prompt = `  ${label}${fallback ? dim(` [${fallback}]`) : ''}: `;
    let answer;
    if (hidden) {
      process.stdout.write(prompt);
      hiding = true;
      answer = await question('');
      hiding = false;
    } else {
      answer = await question(prompt);
    }
    answer = answer.trim() || fallback;
    const problem = check?.(answer);
    if (!problem) return answer;
    console.log(`  ${red(problem)}`);
  }
}
async function choose(label, options) {
  options.forEach((o, i) => console.log(`    ${i + 1}. ${o}`));
  const n = await ask(label, {
    fallback: options.length === 1 ? '1' : '',
    check: (a) => (Number(a) >= 1 && Number(a) <= options.length ? '' : `Type a number from 1 to ${options.length}.`),
  });
  return Number(n) - 1;
}
const yes = async (label, fallback = 'n') => /^y/i.test(await ask(`${label} (y/n)`, { fallback }));

// ---------------------------------------------------------------- Supabase Management API
let TOKEN = '';
async function mgmt(method, path, body, { form } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: { Authorization: `Bearer ${TOKEN}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
        body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
    } catch {
      if (attempt < 3) {
        await sleep(3000);
        continue;
      }
      fail('Cannot reach Supabase. Check the internet connection and run `npm run setup` again.');
    }
    if (res.status === 429 && attempt < 5) {
      await sleep(Number(res.headers.get('x-ratelimit-reset') || 10) * 1000);
      continue;
    }
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    if (res.status === 401) fail('Supabase did not accept the access token. Make a new one and try again.');
    if (!res.ok) {
      const msg = (data && (data.message || data.error || data.msg)) || text || res.statusText;
      const err = new Error(`${method} ${path.split('?')[0]}: ${res.status} ${msg}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
}
const sql = (ref, query) => mgmt('POST', `/v1/projects/${ref}/database/query`, { query });
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`; // SQL string literal

// ---------------------------------------------------------------- steps
async function getToken() {
  step(1, 'Connect to your Supabase account');
  console.log(`  Open ${bold('https://supabase.com/dashboard/account/tokens')} (sign in or sign up first),`);
  console.log('  click "Generate new token", give it any name, and copy it.');
  TOKEN = await ask('Paste the token here (it is hidden as you paste)', {
    hidden: true,
    check: (a) => (a.length > 20 ? '' : 'That does not look like a token. Copy the whole token.'),
  });
  const orgs = await mgmt('GET', '/v1/organizations');
  if (!orgs.length) fail('This Supabase account has no organization yet. Open supabase.com/dashboard once, create an organization (free plan), then run setup again.');
  ok('Connected');
  return orgs;
}

async function pickProject(orgs) {
  step(2, 'Choose the Supabase project for MadrasaOS');
  const org = orgs.length === 1 ? orgs[0] : orgs[await choose('Which organization?', orgs.map((o) => o.name))];
  const projects = (await mgmt('GET', '/v1/projects')).filter((p) => p.organization_slug === org.slug);
  const options = [...projects.map((p) => `Use "${p.name}" (${p.ref})`), 'Create a new project for MadrasaOS'];
  const pick = await choose('Which one?', options);
  if (pick < projects.length) {
    ok(`Using ${projects[pick].name}`);
    return projects[pick].ref;
  }
  const name = await ask('Project name', { fallback: 'MadrasaOS' });
  let project;
  try {
    project = await mgmt('POST', '/v1/projects', {
      name,
      organization_slug: org.slug,
      db_pass: randomBytes(24).toString('base64url'), // not needed by the app; can be reset in the dashboard
      region_selection: { type: 'specific', code: REGION },
    });
  } catch (e) {
    if (e.status === 402) fail('Supabase says the free plan limit is reached (2 active projects). Pause or delete an unused project at supabase.com/dashboard, or choose an existing project, then run setup again.');
    throw e;
  }
  ok(`Created "${name}" in Mumbai (${project.ref})`);
  return project.ref;
}

async function waitUntilReady(ref) {
  step(3, 'Wait for the project to be ready');
  const started = Date.now();
  let shown = '';
  for (;;) {
    const p = await mgmt('GET', `/v1/projects/${ref}`);
    if (p.status === 'ACTIVE_HEALTHY') break;
    if (['INACTIVE', 'PAUSING'].includes(p.status)) fail('This project is paused. Restore it at supabase.com/dashboard, then run setup again.');
    if (['INIT_FAILED', 'REMOVED', 'RESTORE_FAILED', 'PAUSE_FAILED'].includes(p.status)) fail(`Supabase reports this project as ${p.status}. Choose or create another project.`);
    if (Date.now() - started > 15 * 60_000) fail('The project is taking too long to start. Wait a few minutes and run setup again.');
    if (p.status !== shown) console.log(dim(`  Supabase status: ${p.status} (a new project takes about 2 minutes)…`));
    shown = p.status;
    await sleep(5000);
  }
  // The database can lag a few seconds behind the status.
  for (let i = 0; ; i++) {
    try {
      await sql(ref, 'select 1');
      break;
    } catch (e) {
      if (i > 24) throw e;
      await sleep(5000);
    }
  }
  ok('Ready');
}

async function setUpDatabase(ref) {
  step(4, 'Create the database tables and security rules');
  const [state] = await sql(
    ref,
    `select to_regclass('public.students') is not null as v1,
            to_regclass('public.announcements') is not null as v2,
            to_regclass('public.announcements') is not null
              and has_table_privilege('authenticated', 'public.announcements', 'SELECT')
              and has_table_privilege('service_role', 'public.profiles', 'UPDATE') as v3,
            (select count(*) from information_schema.tables where table_schema = 'public') as tables`,
  );
  if (!state.v1 && Number(state.tables) > 0) {
    fail('This project already has other tables in it. Use a new project for MadrasaOS so nothing of yours is changed.');
  }
  const todo = MIGRATIONS.filter((_, i) => ![state.v1, state.v2, state.v3][i]);
  for (const file of todo) {
    await sql(ref, readFileSync(join(ROOT, file), 'utf8'));
    ok(`Ran ${file.split('/').pop()}`);
  }
  if (!todo.length) ok('Already done');

  const [{ n }] = await sql(ref, 'select count(*) as n from public.students');
  if (Number(n) === 0 && (await yes('Add sample students and records to try it out? (you can delete them later)'))) {
    await sql(ref, readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8'));
    ok('Sample data added');
  }
}

async function getKeys(ref) {
  const keys = await mgmt('GET', `/v1/projects/${ref}/api-keys?reveal=true`);
  const find = (test) => keys.find((k) => k.api_key && test(k))?.api_key;
  // The older anon / service_role keys work with every client; the newer keys are the fallback.
  const publicKey = find((k) => k.name === 'anon') || find((k) => k.type === 'publishable');
  const serviceKey = find((k) => k.name === 'service_role') || find((k) => k.type === 'secret');
  if (!publicKey || !serviceKey) fail('Could not read the project API keys. Make sure your token belongs to the owner of this project.');
  return { publicKey, serviceKey };
}

async function setUpAdmin(ref, url, keys) {
  const serviceKey = keys.serviceKey;
  step(5, 'Admin login');
  await mgmt('PATCH', `/v1/projects/${ref}/config/auth`, { disable_signup: true, external_email_enabled: true });
  ok('Public sign-up is off: only the admin can add staff (Staff page)');

  const admins = await sql(ref, `select full_name, email from public.profiles where role = 'admin' order by created_at`);
  if (admins.length) {
    console.log(`  Admin account(s): ${admins.map((a) => a.email).join(', ')}`);
    if (!(await yes('Set a new password for an admin? (for a forgotten password)'))) return admins[0].email;
  }
  console.log(dim('  The admin signs in with this email and password. The email does not need to be real.'));
  const email = (await ask('Admin email', { fallback: admins[0]?.email ?? '', check: (a) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? '' : 'Enter an email address.') })).toLowerCase();
  const name = await ask('Admin name', { fallback: admins.find((a) => a.email === email)?.full_name || '', check: (a) => (a ? '' : 'Enter a name.') });
  console.log(dim('  The password is shown as you type, so you can check it. Capital and small letters are different.'));
  const password = await ask('Admin password (at least 8 characters)', {
    check: (a) => (a.length < 8 ? 'At least 8 characters.' : /\s/.test(a) ? 'No spaces, please.' : ''),
  });

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const [existing] = await sql(ref, `select id from auth.users where lower(email) = ${lit(email)}`);
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (error) fail(`Could not set the password: ${error.message}`);
  } else {
    const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
    if (error) fail(`Could not create the admin account: ${error.message}`);
  }
  const updated = await sql(
    ref,
    `update public.profiles p set role = 'admin', full_name = ${lit(name)}
       from auth.users u where u.id = p.id and lower(u.email) = ${lit(email)} returning p.id`,
  );
  if (updated.length !== 1) fail('The admin account was created but could not be made admin. Run setup again.');
  ok(`${email} is admin`);

  // Prove it: sign in the same way the app does, with the public key.
  const app = createClient(url, keys.publicKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error: signInError } = await app.auth.signInWithPassword({ email, password });
  if (signInError) fail(`The password was saved, but a test sign-in failed (${signInError.message}). Run setup again.`);
  await app.auth.signOut();
  ok('Test sign-in worked');
  console.log(`  ${bold('Sign in to MadrasaOS with:')}  email ${bold(email)}   password ${bold(password)}`);
  return email;
}

// Files a function needs: its index.ts and every local file it imports (e.g. ../_shared/common.ts).
function functionFiles(slug) {
  const files = new Map();
  const visit = (rel) => {
    if (files.has(rel)) return;
    const text = readFileSync(join(ROOT, rel), 'utf8');
    files.set(rel, text);
    for (const m of text.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) visit(posix.normalize(posix.join(posix.dirname(rel), m[1])));
  };
  visit(`supabase/functions/${slug}/index.ts`);
  return files;
}

// Checks a key by listing the provider's models (a free request), so a typo is caught now.
async function checkGeminiKey(key) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } });
  return r.ok ? '' : `Google did not accept this key (${r.status}).`;
}
async function checkAnthropicKey(key) {
  const r = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
  return r.ok ? '' : `Anthropic did not accept this key (${r.status}).`;
}
async function askKey(label, check) {
  for (;;) {
    const key = await ask(label, { hidden: true, check: (a) => (a.length > 20 ? '' : 'That does not look like a key. Copy the whole key.') });
    let problem;
    try {
      problem = await check(key);
    } catch {
      problem = 'Could not check the key (no internet?).';
    }
    if (!problem) {
      ok('Key works');
      return key;
    }
    console.log(`  ${red(problem)}`);
    if (!(await yes('Try another key?', 'y'))) return key;
  }
}

async function setUpFunctions(ref, keys, madrasaName) {
  step(6, 'Server functions (staff accounts and AI)');
  const existing = new Set((await mgmt('GET', `/v1/projects/${ref}/secrets`)).map((x) => x.name));
  const current = existing.has('GEMINI_API_KEY') ? 'Google Gemini' : existing.has('ANTHROPIC_API_KEY') ? 'Claude' : 'none';
  console.log(dim('  AI writes Urdu messages, answers questions about your records and reads register photos.'));
  console.log(dim('  Everything else works without it: messages then use ready-made Urdu templates.'));
  console.log(`  AI now: ${bold(current)}`);
  const pick = await choose('Which AI?', [
    'Google Gemini: free tier. Use ONLY dummy/test data: Google may use free-tier data to improve its products.',
    'Claude (Anthropic): paid, data not used for training',
    current === 'none' ? 'No AI for now' : `Keep ${current}`,
  ]);

  const secrets = [
    { name: 'MADRASA_NAME', value: madrasaName },
    { name: 'MADRASA_PUBLIC_KEY', value: keys.publicKey },
    { name: 'MADRASA_SERVICE_KEY', value: keys.serviceKey },
  ];
  let remove = [];
  if (pick === 0) {
    console.log(dim('  Get a key at https://aistudio.google.com/apikey (sign in with Google, "Create API key").'));
    const key = await askKey('Gemini API key (hidden)', checkGeminiKey);
    secrets.push({ name: 'GEMINI_API_KEY', value: key });
    remove = ['ANTHROPIC_API_KEY'];
  } else if (pick === 1) {
    console.log(dim('  Get a key at https://console.anthropic.com/settings/keys (needs a payment method).'));
    const key = await askKey('Anthropic API key (hidden)', checkAnthropicKey);
    secrets.push({ name: 'ANTHROPIC_API_KEY', value: key });
    remove = ['GEMINI_API_KEY'];
  }
  await mgmt('POST', `/v1/projects/${ref}/secrets`, secrets);
  remove = remove.filter((n) => existing.has(n));
  if (remove.length) await mgmt('DELETE', `/v1/projects/${ref}/secrets`, remove);
  ok(`Settings saved. AI: ${pick === 0 ? 'Google Gemini' : pick === 1 ? 'Claude' : current}`);

  const failed = [];
  for (const slug of FUNCTIONS) {
    const files = functionFiles(slug);
    const form = new FormData();
    form.append(
      'metadata',
      JSON.stringify({
        name: slug,
        entrypoint_path: `supabase/functions/${slug}/index.ts`,
        import_map_path: '',
        static_patterns: [],
        verify_jwt: false, // each function checks the caller's sign-in and role itself
      }),
    );
    for (const [rel, text] of files) form.append('file', new Blob([text], { type: 'application/typescript' }), rel);
    try {
      await mgmt('POST', `/v1/projects/${ref}/functions/deploy?slug=${slug}`, undefined, { form });
      ok(`Uploaded ${slug}`);
    } catch (e) {
      failed.push(slug);
      console.log(`  ${red('✗')} ${slug}: ${e.message}`);
    }
  }
  if (failed.length) {
    console.log(`  ${red('Some functions did not upload.')} The rest of the app works; adding staff from the app and AI need them.`);
    console.log('  Run `npm run setup` again later to retry.');
  }
  return failed;
}

function writeEnvAndBuild(url, publicKey, madrasaName) {
  step(7, 'Build the website');
  const env = [
    '# Written by `npm run setup`. These two values are public (they are inside the website anyway);',
    '# the data is protected by the database rules.',
    `VITE_SUPABASE_URL=${url}`,
    `VITE_SUPABASE_ANON_KEY=${publicKey}`,
    `VITE_MADRASA_NAME=${madrasaName}`,
    '',
  ].join('\n');
  if (existsSync(join(ROOT, '.env'))) copyFileSync(join(ROOT, '.env'), join(ROOT, '.env.backup'));
  writeFileSync(join(ROOT, '.env'), env);
  ok('Saved .env');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) fail('The build failed. Run `npm install` and then `npm run setup` again.');
  ok('Website built in the dist folder');
}

// ---------------------------------------------------------------- main
async function main() {
  console.log(bold('\nMadrasaOS setup'));
  console.log('This sets up MadrasaOS in your own Supabase account. Your data stays in your account.');
  console.log(dim('You can stop at any time with Ctrl+C and run `npm run setup` again; finished steps are skipped.'));

  const orgs = await getToken();
  const ref = await pickProject(orgs);
  await waitUntilReady(ref);
  await setUpDatabase(ref);
  const url = `https://${ref}.supabase.co`;
  const keys = await getKeys(ref);
  const adminEmail = await setUpAdmin(ref, url, keys);

  const currentName = existsSync(join(ROOT, '.env')) ? /VITE_MADRASA_NAME=(.*)/.exec(readFileSync(join(ROOT, '.env'), 'utf8'))?.[1] : '';
  const madrasaName = await ask('Madrasa name (shown in the app and on receipts)', { fallback: currentName || '', check: (a) => (a ? '' : 'Enter the name.') });
  const failed = await setUpFunctions(ref, keys, madrasaName);
  writeEnvAndBuild(url, keys.publicKey, madrasaName);

  console.log(`\n${green(bold('MadrasaOS is set up.'))}`);
  console.log(`  Sign in as ${bold(adminEmail)} with the password you chose.`);
  console.log(`  Try it on this computer: ${bold('npm run preview')}  then open http://localhost:5181`);
  console.log(`  Put it online for staff phones: open ${bold('https://app.netlify.com/drop')}, sign in (free),`);
  console.log(`  and drag the ${bold('dist')} folder onto the page. Netlify gives you the website address.`);
  console.log('  After any change (or running setup again), drag the new dist folder onto the same Netlify site.');
  console.log(`  Supabase dashboard: https://supabase.com/dashboard/project/${ref}`);
  if (failed.length) console.log(red(`  Not uploaded: ${failed.join(', ')}. Run setup again to retry.`));
}

main()
  .catch((e) => {
    console.log(`\n${red(bold('Setup stopped:'))} ${e instanceof SetupError ? e.message : e.stack || e.message}`);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
