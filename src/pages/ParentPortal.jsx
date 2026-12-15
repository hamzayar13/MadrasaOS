import { useParams } from 'react-router-dom';
import { api, isDemo } from '../lib/api';
import { MADRASA_NAME, formatDate, formatPKR, monthLabel } from '../lib/utils';
import { LangSwitch, useT } from '../lib/i18n';
import { Loading, Logo, useLoad } from '../components/ui';

const LABEL = { present: 'Present', absent: 'Absent', late: 'Late' };

// Parent portal (feature 17): opened from a private link, no account needed.
// Shows one student's last 30 days of attendance, fees, Hifz progress and notices.
export default function ParentPortal() {
  const t = useT();
  const { token } = useParams();
  const { data, error } = useLoad(async () => ({ view: await api.parentView(token) }), [token]);

  return (
    <div className="portal">
      <header className="portal-head">
        <div className="brand">
          <Logo size={32} />
          <div>
            <b>{MADRASA_NAME}</b>
            <small>{t('Parent page')}</small>
          </div>
        </div>
        <LangSwitch />
      </header>
      {!data ? <Loading error={error} /> : !data.view ? <NotFound /> : <View v={data.view} />}
    </div>
  );
}

function NotFound() {
  const t = useT();
  return (
    <div className="card">
      <h1>{t('This link is not working')}</h1>
      <p className="muted">{t('The link may have been turned off or replaced. Please ask the madrasa office for a new one.')}</p>
      {isDemo && <p className="hint">{t('Demo mode: parent links only work in the browser where they were made.')}</p>}
    </div>
  );
}

function View({ v }) {
  const t = useT();
  const { student, attendance, fees, hifz, announcements } = v;
  const n = (st) => attendance.filter((a) => a.status === st).length;
  const due = fees.filter((f) => f.status === 'due');

  return (
    <>
      <h1>{student.name}</h1>
      <p className="muted">
        {t('s/o')} {student.father_name}, {student.class} ({t(student.category)})
      </p>

      <section className="card">
        <h2 className="card-title">{t('Attendance, last 30 days')}</h2>
        <div className="mini-stats">
          <span>
            {t('Present')} <b>{n('present')}</b>
          </span>
          <span>
            {t('Late')} <b>{n('late')}</b>
          </span>
          <span>
            {t('Absent')} <b>{n('absent')}</b>
          </span>
        </div>
        {attendance.filter((a) => a.status !== 'present').length > 0 && (
          <ul className="ledger">
            {attendance
              .filter((a) => a.status !== 'present')
              .map((a, i) => (
                <li key={i}>
                  <span>
                    {formatDate(a.date)}
                    <small>{t(a.session)}</small>
                  </span>
                  <span className={`badge ${a.status}`}>{t(LABEL[a.status])}</span>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">{t('Fees')}</h2>
        {due.length > 0 && (
          <p className="note warn">{t('{n} months due, {amount} in total.', { n: due.length, amount: formatPKR(due.reduce((s, f) => s + Number(f.amount), 0)) })}</p>
        )}
        {fees.length === 0 ? (
          <p className="muted">{t('No fee records.')}</p>
        ) : (
          <ul className="ledger">
            {fees.map((f) => (
              <li key={f.month}>
                <span>
                  {monthLabel(f.month)}
                  <small>{f.status === 'paid' ? t('Paid {date}, receipt {no}', { date: formatDate(f.paid_on), no: f.receipt_no }) : t('Due')}</small>
                </span>
                <b className={f.status === 'due' ? 'due-text' : undefined}>{formatPKR(f.amount)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {student.category === 'Hifz' && (
        <section className="card table-wrap">
          <h2 className="card-title">{t('Hifz progress')}</h2>
          {hifz.length === 0 ? (
            <p className="muted">{t('No entries yet.')}</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Date')}</th>
                  <th>{t('Sabaq')}</th>
                  <th>{t('Sabqi')}</th>
                  <th>{t('Manzil')}</th>
                </tr>
              </thead>
              <tbody>
                {hifz.map((h, i) => (
                  <tr key={i}>
                    <td className="nowrap">{formatDate(h.date)}</td>
                    <td>{h.sabaq || '—'}</td>
                    <td>{h.sabqi || '—'}</td>
                    <td>{h.manzil || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {announcements.length > 0 && (
        <section className="card">
          <h2 className="card-title">{t('Announcements')}</h2>
          {announcements.map((a, i) => (
            <div key={i} className="portal-notice">
              <b>{a.title}</b> <small className="muted">{formatDate(String(a.created_at).slice(0, 10))}</small>
              {a.body && <p className="pre">{a.body}</p>}
            </div>
          ))}
        </section>
      )}
      <p className="hint center">{t('This page is private to your family. Please do not share the link.')}</p>
    </>
  );
}
