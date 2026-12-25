# MadrasaOS

A mobile-first web app for small and medium madaris in Pakistan: students, attendance, Hifz, fees and donation funds, in English or Urdu. **The demo uses sample data only.**

## Run it now (demo mode, no setup)

```bash
npm install
npm run dev        # http://localhost:5180
```

Sign in with one of the demo logins (password `demo1234` for all three):

| Role | Email | Sees |
|---|---|---|
| Admin | `admin@demo.madrasa` | everything |
| Teacher | `teacher@demo.madrasa` | students, attendance, Hifz, announcements |
| Accountant | `accountant@demo.madrasa` | students, fees, funds, reports, announcements |

In demo mode, data is saved in your browser. To start over, use **Reset demo data** in the sidebar (on a phone, it's the **Reset** link at the top).

```bash
npm test           # 55 tests: database rules (real Postgres in memory), app rules, translations
npm run build      # production build in dist/
npm run preview    # serve the build at http://localhost:5181
```

## What's built

| # | Feature | Where |
|---|---|---|
| 1 | Login and a "Today" work list for each role | Today |
| 2 | Add, edit, search and export students (Hifz or Nazra); mark a student as left | Students |
| 3 | Attendance: Present / Absent / Late, one record per student per date and session | Attendance |
| 4 | Hifz entry: Sabaq, Sabqi, Manzil | Hifz |
| 5 | Fees by month: record payment (cash, JazzCash, Easypaisa, Raast, bank) with transaction ID, numbered fee receipt, change amount | Fees |
| 6 | Fund protection: Zakat, Lillah, Sadaqah and General kept separate; spending above a fund's balance is blocked | Funds |
| 7 | Donation receipt (print or WhatsApp); correct a mistake by voiding with a reason | Funds |
| 8 | Manzil alert: Hifz students with no Manzil for 7 days | Home, Hifz |
| 9 | WhatsApp button (`wa.me` link with a ready message) | Students, Attendance, Fees, receipts |
| 10 | Urdu message writer with AI | Sparkle buttons |
| 11 | Hifz progress summary for parents | Hifz |
| 12 | Teacher and Accountant screens; admin adds staff, sets roles and passwords | Staff |
| 13 | Monthly fund report and annual report, print or PDF; AI explains it in plain words | Reports |
| 14 | Ask a question about your records (AI) | Ask |
| 15 | Read a photo of a paper register into student rows (AI), check, then add | Import register |
| 16 | Urdu interface, right to left | اردو link |
| 17 | Fee vouchers with QR code, printed for all due students at once | Fees → Vouchers |
| 18 | Parent page: a private link per student showing attendance, fees, Hifz and notices, no login | Students → link button |
| 19 | Announcements for parents or staff, shared on WhatsApp | Announcements |
| 20 | Works offline: attendance saved while offline uploads when the internet returns | Attendance |
| 21 | CSV export | Students, Fees, Funds |

**Not built** (listed on the *Not built yet* page): online payment collection (needs a JazzCash/Easypaisa merchant account), emails (invitations or password-reset links; the admin sets passwords on the Staff page), and parent accounts.

**Rules enforced** (in the database, and the same in demo mode):
- **Fund limit:** an expense above the fund balance is refused.
- **Audit trail:** donations and expenses can't be edited or deleted. A mistake is voided with a reason, by an admin only; voiding a donation that has already been spent is refused.
- **Fee receipts:** the receipt number is made by the database (`FR-2026-00001`), can't be typed in, and the amount of a paid fee can't change.
- **Attendance:** one record per student, date and session.
- **Students who left** get no new monthly fees.
- **Roles:** row level security per role; new users get no role until an admin grants one; an admin can't remove their own admin role.
- **Parent link:** shows one student only; turning it off or making a new one stops the old link.
- **AI:** messages always open in an editable box; nothing is sent until the user presses Send in WhatsApp. The AI is told not to give religious rulings.

## Set it up for a madrasa (`npm run setup`)

Everything is stored in the madrasa's **own** free Supabase account. Nothing is stored with the developer.

**Needs:** a computer with [Node.js](https://nodejs.org) 22.12 or newer, and internet.

```bash
npm install
npm run setup
```

The setup asks a few questions and does the rest:

1. **Supabase access token.** Sign up at supabase.com (free), open supabase.com/dashboard/account/tokens, click **Generate new token**, and paste it in. It is used only while setup runs and is never saved.
2. **Project.** Create a new one (in Mumbai, closest to Pakistan) or pick an existing empty one.
3. It creates the database tables and security rules. Sample data is optional.
4. **Admin login:** email, name and password. Public sign-up is switched off; the admin adds staff on the **Staff** page.
5. **Madrasa name**, and the **AI** to use: Google Gemini (free tier, key from aistudio.google.com/apikey), Claude (paid, console.anthropic.com), or none. The key is tested before it is saved. Without AI, messages use ready-made Urdu templates and everything else works.
6. It uploads the server functions, writes `.env`, and builds the website into `dist/`.

**Put it online** (so staff can use their phones): open app.netlify.com/drop, sign in (free), and drag the `dist` folder onto the page. Netlify gives the website address. After an update, run `npm run build` and drag `dist` onto the same site again.

**Running setup again** is safe: finished steps are skipped. It is also how to:
- reset a forgotten **admin** password (staff passwords are reset by the admin on the Staff page)
- add or change the AI (Gemini or Claude), or change the madrasa name

### Staff accounts

The admin adds each person on the **Staff** page (name, email, role, password) and tells them their login. The email does not need to be real. No emails are sent, so there is no "reset by email": when someone forgets their password, the admin sets a new one on the Staff page.

### Server functions

| Function | Used by | Who |
|---|---|---|
| `staff-admin` | adding staff, setting passwords | admin |
| `ai-writer` | Urdu messages, report explanation | staff; reports admin and accountant only |
| `ask` | Ask page | staff; answers only from data their role can see |
| `read-register` | Import register | admin |

The AI is Google Gemini (`gemini-3.5-flash-lite`; change it with a `GEMINI_MODEL` secret) or Claude (`claude-opus-5-5`, with Anthropic's server-side fallback on), whichever key setup saved.

**Gemini free tier: dummy data only.** Google's terms say not to send personal information to the free tier: Google may use it to improve its products, and human reviewers may read it. For real student data, use Gemini's paid tier or Claude.
 Each function checks the caller's sign-in and role itself and reads data with the caller's own permissions (`staff-admin` uses the service key for account changes only). The service key and the AI key stay in Supabase and never reach the browser.

## Project layout

```
src/
  lib/api.js           picks Supabase or demo backend; offline queue for attendance
  lib/supabaseApi.js   Supabase calls
  lib/demoApi.js       same functions in browser storage, same rules
  lib/demoAsk.js       demo answers for the Ask page
  lib/offline.js       offline cache and upload queue
  lib/i18n.jsx, ur.js  Urdu interface and dictionary
  lib/seed.js          sample data (also makes supabase/seed.sql: npm run seed:sql)
  lib/messages.js      Urdu message templates
  pages/               one file per screen
supabase/
  migrations/          tables, rules, row level security
  functions/           staff-admin, ai-writer, ask, read-register (+ _shared)
scripts/setup.mjs      npm run setup
scripts/ui-strings.mjs lists any screen text missing an Urdu translation
tests/                 vitest
landing/               product landing page (plain HTML; drag the folder onto app.netlify.com/drop).
                       The demo address is set once, in DEMO_URL at the bottom of landing/index.html
public/sw.js           offline app cache (production build only)
```
