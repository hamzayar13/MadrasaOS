import { useState } from 'react';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { SUGGESTED_QUESTIONS } from '../lib/demoAsk';
import { can } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, PageHead } from '../components/ui';

// Question assistant (feature 13). Answers come only from the madrasa's own records,
// and only from records this user's role may see.
export default function Ask() {
  const t = useT();
  const { session } = useAuth();
  const role = session.user.role;
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]); // [{ q, a, source, error }]
  const [busy, setBusy] = useState(false);
  const suggestions = SUGGESTED_QUESTIONS.filter((s) => !s.need || can(role, s.need));

  async function ask(q) {
    q = q.trim();
    if (!q || busy) return;
    setBusy(true);
    setQuestion('');
    try {
      const res = await api.ask(q, t);
      setHistory((h) => [{ q, a: res.text, source: res.source }, ...h]);
    } catch (e) {
      setHistory((h) => [{ q, a: t(e.message), error: true }, ...h]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title={t('Ask a question')} sub={t('Answers come only from your own records')} />
      <form
        className="ask-box"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('e.g. Whose fees are due this month?')} aria-label={t('Your question')} maxLength={500} />
        <button className="btn p" disabled={busy || !question.trim()}>
          <Icon name="chat" size={18} /> {busy ? t('Thinking…') : t('Ask')}
        </button>
      </form>
      <div className="chips">
        {suggestions.map((s) => (
          <button key={s.q} className="chip" onClick={() => ask(t(s.q))} disabled={busy}>
            {t(s.q)}
          </button>
        ))}
      </div>
      {isDemo && <p className="hint">{t('Demo mode: AI is not connected, so only the suggested questions are answered, straight from the sample records.')}</p>}

      {history.map((h, i) => (
        <section key={history.length - i} className="card answer">
          <p className="q">
            <b>{h.q}</b>
          </p>
          <p className={h.error ? 'err' : 'a'}>{h.a}</p>
          {!h.error && <p className="hint">{h.source === 'ai' ? t('Answered by AI from your records. Check important details before acting on them.') : t('Answered from the sample records.')}</p>}
        </section>
      ))}
    </>
  );
}
