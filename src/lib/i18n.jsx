// Urdu / English switch (feature 16). Text is written in English in the code and looked up
// in the Urdu dictionary (ur.js) when Urdu is chosen. Urdu also switches the page to right-to-left.
// t('Saved for {name}', { name }) fills in {placeholders}.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { UR } from './ur';
import { setDisplayLang } from './utils';

const KEY = 'madrasaos-lang';
const LangCtx = createContext({ lang: 'en', setLang: () => {}, t: (s) => s });

// When {n} is 1, these texts use the singular form (in English and in Urdu).
export const ONE = {
  'Add {n} students': 'Add 1 student',
  'Added {n} fee records for {month}': 'Added 1 fee record for {month}',
  'Added {n} students': 'Added 1 student',
  'Added {n} students, then stopped: {msg}': 'Added 1 student, then stopped: {msg}',
  'Attendance saved for {n} students': 'Attendance saved for 1 student',
  'Fix {n} rows first': 'Fix 1 row first',
  '{n} attendance saves waiting to upload.': '1 attendance save waiting to upload.',
  '{n} fees are due for {month}, {total} in total:': '1 fee is due for {month}, {total} in total:',
  '{n} Hifz students have not recited Manzil for 7 days or more:': '1 Hifz student has not recited Manzil for 7 days or more:',
  '{n} months due, {amount} in total.': '1 month due, {amount} in total.',
  '{n} students are enrolled: {h} Hifz and {z} Nazra.': '1 student is enrolled: {h} Hifz and {z} Nazra.',
  '{n} students due': '1 student due',
  '{n} students paid': '1 student paid',
  '{n} students were marked absent in the last 7 days:': '1 student was marked absent in the last 7 days:',
  '{n} students without a fee yet': '1 student without a fee yet',
  '{n} times': 'once',
  '{n} days': '1 day',
  '{n} Hifz students have no Manzil for 7+ days': '1 Hifz student has no Manzil for 7+ days',
  '{n} fees due for {month}': '1 fee due for {month}',
  '{n} items need attention': '1 item needs attention',
  '{n} students have no fee record for {month}': '1 student has no fee record for {month}',
  '{n} students on the register': '1 student on the register',
};

export function translate(lang, text, vars) {
  if (vars && Number(vars.n) === 1 && ONE[text]) text = ONE[text];
  let s = lang === 'ur' ? (UR[text] ?? text) : text;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => (localStorage.getItem(KEY) === 'ur' ? 'ur' : 'en'));
  setDisplayLang(lang); // before children render, so dates and months match the language
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
  }, [lang]);
  const setLang = useCallback((l) => {
    localStorage.setItem(KEY, l);
    setLangState(l);
  }, []);
  const t = useCallback((text, vars) => translate(lang, text, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
export const useT = () => useContext(LangCtx).t;

export function LangSwitch({ className }) {
  const { lang, setLang } = useLang();
  return (
    <button className={className || 'link-btn'} onClick={() => setLang(lang === 'ur' ? 'en' : 'ur')} lang={lang === 'ur' ? 'en' : 'ur'}>
      {lang === 'ur' ? 'English' : 'اردو'}
    </button>
  );
}
