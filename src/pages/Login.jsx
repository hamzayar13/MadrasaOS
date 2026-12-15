import { useState } from 'react';
import { useAuth } from '../App';
import { isDemo } from '../lib/api';
import { DEMO_LOGINS, DEMO_PASSWORD } from '../lib/demoApi';
import { MADRASA_NAME, ROLES, hijriDate, todayISO, weekdayDate } from '../lib/utils';
import { LangSwitch, useLang, useT } from '../lib/i18n';
import { Icon, Logo } from '../components/ui';

export default function Login() {
  const t = useT();
  useLang(); // re-render the dates when the language changes
  const today = todayISO();
  const { signIn } = useAuth();
  const [email, setEmail] = useState(isDemo ? DEMO_LOGINS[0].email : '');
  const [password, setPassword] = useState(isDemo ? DEMO_PASSWORD : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <aside className="login-side">
        <div className="brand big">
          <Logo size={40} />
          <div>
            <b>MadrasaOS</b>
            <small className="urdu" lang="ur">
              مدرسہ کا نظام، آسان
            </small>
          </div>
        </div>
        <div className="login-pitch">
          <h1>{t('The madrasa office, in one place.')}</h1>
          <ul>
            <li>
              <Icon name="check" size={18} /> {t('Attendance and Hifz, class by class')}
            </li>
            <li>
              <Icon name="wallet" size={18} /> {t('Fees with receipts and WhatsApp reminders')}
            </li>
            <li>
              <Icon name="fund" size={18} /> {t('Zakat, Lillah and Sadaqah kept separate')}
            </li>
          </ul>
        </div>
        <p className="login-date">
          <span>{weekdayDate(today)}</span>
          <span>{hijriDate(today)}</span>
        </p>
      </aside>
      <div className="login-main">
        <div className="login-card">
          <div className="login-top">
            <span className="login-madrasa">{MADRASA_NAME}</span>
            <LangSwitch className="btn s sm" />
          </div>
          <h2>{t('Staff sign in')}</h2>
          <p className="login-sub">{t('Use the email and password your admin gave you.')}</p>
          <form onSubmit={submit} className="stack">
            <label className="field">
              <span>{t('Email')}</span>
              <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </label>
            <div className="field">
              <label htmlFor="password">{t('Password')}</label>
              <div className="password-wrap">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="eye-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t('Hide password') : t('Show password')}
                  title={showPassword ? t('Hide password') : t('Show password')}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
                </button>
              </div>
            </div>
            {error && (
              <p className="err" role="alert">
                {t(error)}
              </p>
            )}
            <button className="btn p" disabled={busy}>
              {busy ? t('Signing in…') : t('Sign in')}
            </button>
            <button type="button" className="link-btn" onClick={() => setForgot(!forgot)} aria-expanded={forgot}>
              {t('Forgot password?')}
            </button>
            {forgot && (
              <p className="note">
                {t(
                  'Ask your madrasa admin to set a new password for you on the Staff page. If the admin has forgotten their own password, the person who set up MadrasaOS can reset it by running the setup again.',
                )}
              </p>
            )}
          </form>
          {isDemo && !forgot && (
            <div className="note">
              <b>{t('Demo logins')}</b> ({t('password')} <span dir="ltr">{DEMO_PASSWORD}</span>):
              <ul className="demo-logins">
                {DEMO_LOGINS.map((l) => (
                  <li key={l.email}>
                    <button type="button" className="link-btn" onClick={() => (setEmail(l.email), setPassword(DEMO_PASSWORD))}>
                      {t(ROLES[l.role])}
                    </button>{' '}
                    <span dir="ltr">{l.email}</span>
                  </li>
                ))}
              </ul>
              {t('This demo uses sample data only.')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
