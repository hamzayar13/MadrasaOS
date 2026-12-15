import { useState } from 'react';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { MADRASA_NAME, addMonths, can, currentMonth, formatPKR, fundLabel, fundSummary, monthLabel, todayISO, voidedIds } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, Loading, PageHead, useLoad, useToast } from '../components/ui';

export default function Reports() {
  const t = useT();
  const [tab, setTab] = useState('month');
  return (
    <>
      <PageHead title={t('Reports')} sub={t('Numbers are calculated from your records. Print or save as PDF.')} />
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'month'} onClick={() => setTab('month')}>
          {t('Monthly fund report')}
        </button>
        <button role="tab" aria-selected={tab === 'year'} onClick={() => setTab('year')}>
          {t('Annual report')}
        </button>
      </div>
      {tab === 'month' ? <MonthlyFundReport /> : <AnnualReport />}
    </>
  );
}

// Live (not voided) donations and expenses.
async function loadFunds() {
  const [donations, expenses, voids] = await Promise.all([api.listDonations(), api.listExpenses(), api.listVoids()]);
  const dv = voidedIds(voids, 'donation');
  const ev = voidedIds(voids, 'expense');
  return { donations: donations.filter((d) => !dv.has(d.id)), expenses: expenses.filter((e) => !ev.has(e.id)) };
}

const lastDay = (month) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

function MonthlyFundReport() {
  const t = useT();
  const toast = useToast();
  const [month, setMonth] = useState(currentMonth());
  const [words, setWords] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data, error } = useLoad(loadFunds);

  if (!data) return <Loading error={error} />;
  const funds = fundSummary(data.donations, data.expenses, `${month}-01`, lastDay(month));
  const total = (k) => funds.reduce((s, f) => s + f[k], 0);

  async function explain() {
    setBusy(true);
    try {
      const res = await api.aiWrite('fund_report', { month, funds });
      setWords(res);
      if (res.source === 'template') toast(t('AI is not connected, so a ready-made Urdu summary was used.'), 'info');
    } catch (e) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="toolbar">
        <div className="month-nav">
          <button className="icon-btn" onClick={() => (setMonth(addMonths(month, -1)), setWords(null))} aria-label={t('Previous month')}>
            <span className="flip">‹</span>
          </button>
          <input type="month" value={month} max={currentMonth()} onChange={(e) => e.target.value && (setMonth(e.target.value), setWords(null))} aria-label={t('Month')} />
          <button className="icon-btn" onClick={() => (setMonth(addMonths(month, 1)), setWords(null))} aria-label={t('Next month')} disabled={month >= currentMonth()}>
            <span className="flip">›</span>
          </button>
        </div>
        <button className="btn s sm" onClick={explain} disabled={busy}>
          <Icon name="sparkle" size={16} /> {busy ? t('Writing…') : t('Explain in plain words')}
        </button>
        <button className="btn p sm" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> {t('Print / PDF')}
        </button>
      </div>

      <div id="print-area" className="report">
        <h2>
          {MADRASA_NAME}: {t('Fund report, {month}', { month: monthLabel(month) })}
        </h2>
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Fund')}</th>
                <th className="num">{t('Start of month')}</th>
                <th className="num">{t('Received')}</th>
                <th className="num">{t('Spent')}</th>
                <th className="num">{t('End of month')}</th>
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <tr key={f.fund}>
                  <td>{t(fundLabel(f.fund))}</td>
                  <td className="num">{formatPKR(f.opening)}</td>
                  <td className="num">{formatPKR(f.received)}</td>
                  <td className="num">{formatPKR(f.spent)}</td>
                  <td className="num">
                    <b>{formatPKR(f.closing)}</b>
                  </td>
                </tr>
              ))}
              <tr className="total-row">
                <td>{t('Total')}</td>
                <td className="num">{formatPKR(total('opening'))}</td>
                <td className="num">{formatPKR(total('received'))}</td>
                <td className="num">{formatPKR(total('spent'))}</td>
                <td className="num">{formatPKR(total('closing'))}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <section className="card">
          <h3 className="card-title">{t('What the money was spent on')}</h3>
          {funds.every((f) => !f.expenses.length) ? (
            <p className="muted">{t('Nothing was spent this month.')}</p>
          ) : (
            funds
              .filter((f) => f.expenses.length)
              .map((f) => (
                <div key={f.fund}>
                  <b>{t(fundLabel(f.fund))}</b>
                  <ul className="ledger">
                    {f.expenses.map((e, i) => (
                      <li key={i}>
                        <span>{e.purpose}</span>
                        <b>{formatPKR(e.amount)}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
          )}
        </section>

        {words && (
          <section className="card">
            <h3 className="card-title">{t('In plain words')}</h3>
            <p className="urdu report-words" dir="rtl" lang="ur">
              {words.text}
            </p>
            <p className="hint">{words.source === 'ai' ? t('Written by AI from the numbers above. Check it against the table before sharing.') : t('Ready-made summary (AI not connected).')}</p>
          </section>
        )}
      </div>
    </>
  );
}

function AnnualReport() {
  const t = useT();
  const { session } = useAuth();
  const role = session.user.role;
  const seesClass = can(role, 'attendance');
  const thisYear = Number(todayISO().slice(0, 4));
  const [year, setYear] = useState(thisYear);

  const { data, error } = useLoad(async () => {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const [students, fees, funds, attendance] = await Promise.all([
      api.listStudents(),
      api.listFeesRange(`${year}-01`, `${year}-12`),
      loadFunds(),
      seesClass ? api.attendanceRange(from, to) : null,
    ]);
    return { students, fees, funds, attendance, from, to };
  }, [year]);

  const years = [thisYear, thisYear - 1, thisYear - 2];
  if (!data) return <Loading error={error} />;
  const { students, fees, funds, attendance, from, to } = data;

  const inYear = (d) => d && String(d).slice(0, 4) === String(year);
  const enrolled = students.filter((s) => s.active !== false);
  const joined = students.filter((s) => inYear(s.created_at)).length;
  const left = students.filter((s) => s.active === false && inYear(s.left_on)).length;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((m) => m <= currentMonth());

  const feeRows = months.map((m) => {
    const f = fees.filter((x) => x.month === m);
    const s = (st) => f.filter((x) => !st || x.status === st).reduce((a, x) => a + Number(x.amount), 0);
    return { month: m, billed: s(), paid: s('paid'), due: s('due') };
  });
  const attRows = attendance
    ? months.map((m) => {
        const a = attendance.filter((x) => x.date.startsWith(m));
        const n = (st) => a.filter((x) => x.status === st).length;
        return { month: m, records: a.length, present: n('present'), late: n('late'), absent: n('absent') };
      })
    : [];
  const fundRows = fundSummary(funds.donations, funds.expenses, from, to);
  const sumOf = (rows, k) => rows.reduce((a, r) => a + r[k], 0);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

  return (
    <>
      <div className="toolbar">
        <label className="field inline">
          <span>{t('Year')}</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <button className="btn p sm" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> {t('Print / PDF')}
        </button>
      </div>

      <div id="print-area" className="report">
        <h2>
          {MADRASA_NAME}: {t('Annual report {year}', { year })}
        </h2>
        {isDemo && <p className="hint">{t('Demo data covers only the last few weeks, so most months are empty.')}</p>}

        <section className="card">
          <h3 className="card-title">{t('Students')}</h3>
          <div className="mini-stats">
            <span>
              {t('Enrolled now')} <b>{enrolled.length}</b>
            </span>
            <span>
              {t('Joined in {year}', { year })} <b>{joined}</b>
            </span>
            <span>
              {t('Left in {year}', { year })} <b>{left}</b>
            </span>
          </div>
        </section>

        {attendance && (
          <section className="card table-wrap">
            <h3 className="card-title">{t('Attendance')}</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Month')}</th>
                  <th className="num">{t('Records')}</th>
                  <th className="num">{t('Present')}</th>
                  <th className="num">{t('Late')}</th>
                  <th className="num">{t('Absent')}</th>
                  <th className="num">{t('Attendance rate')}</th>
                </tr>
              </thead>
              <tbody>
                {attRows.map((r) => (
                  <tr key={r.month}>
                    <td>{monthLabel(r.month)}</td>
                    <td className="num">{r.records}</td>
                    <td className="num">{r.present}</td>
                    <td className="num">{r.late}</td>
                    <td className="num">{r.absent}</td>
                    <td className="num">{pct(r.present + r.late, r.records)}</td>
                  </tr>
                ))}
                <tr className="total-row">
                  <td>{t('Total')}</td>
                  <td className="num">{sumOf(attRows, 'records')}</td>
                  <td className="num">{sumOf(attRows, 'present')}</td>
                  <td className="num">{sumOf(attRows, 'late')}</td>
                  <td className="num">{sumOf(attRows, 'absent')}</td>
                  <td className="num">{pct(sumOf(attRows, 'present') + sumOf(attRows, 'late'), sumOf(attRows, 'records'))}</td>
                </tr>
              </tbody>
            </table>
            <p className="hint">{t('Attendance rate counts late as attended.')}</p>
          </section>
        )}

        <section className="card table-wrap">
          <h3 className="card-title">{t('Fees')}</h3>
          <table className="table">
            <thead>
              <tr>
                <th>{t('Month')}</th>
                <th className="num">{t('Billed')}</th>
                <th className="num">{t('Collected')}</th>
                <th className="num">{t('Still due')}</th>
              </tr>
            </thead>
            <tbody>
              {feeRows.map((r) => (
                <tr key={r.month}>
                  <td>{monthLabel(r.month)}</td>
                  <td className="num">{formatPKR(r.billed)}</td>
                  <td className="num">{formatPKR(r.paid)}</td>
                  <td className="num">{formatPKR(r.due)}</td>
                </tr>
              ))}
              <tr className="total-row">
                <td>{t('Total')}</td>
                <td className="num">{formatPKR(sumOf(feeRows, 'billed'))}</td>
                <td className="num">{formatPKR(sumOf(feeRows, 'paid'))}</td>
                <td className="num">{formatPKR(sumOf(feeRows, 'due'))}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="card table-wrap">
          <h3 className="card-title">{t('Funds')}</h3>
          <table className="table">
            <thead>
              <tr>
                <th>{t('Fund')}</th>
                <th className="num">{t('Start of year')}</th>
                <th className="num">{t('Received')}</th>
                <th className="num">{t('Spent')}</th>
                <th className="num">{t('End of year')}</th>
              </tr>
            </thead>
            <tbody>
              {fundRows.map((f) => (
                <tr key={f.fund}>
                  <td>{t(fundLabel(f.fund))}</td>
                  <td className="num">{formatPKR(f.opening)}</td>
                  <td className="num">{formatPKR(f.received)}</td>
                  <td className="num">{formatPKR(f.spent)}</td>
                  <td className="num">{formatPKR(f.closing)}</td>
                </tr>
              ))}
              <tr className="total-row">
                <td>{t('Total')}</td>
                <td className="num">{formatPKR(sumOf(fundRows, 'opening'))}</td>
                <td className="num">{formatPKR(sumOf(fundRows, 'received'))}</td>
                <td className="num">{formatPKR(sumOf(fundRows, 'spent'))}</td>
                <td className="num">{formatPKR(sumOf(fundRows, 'closing'))}</td>
              </tr>
            </tbody>
          </table>
          {year === thisYear && <p className="hint">{t('This year is not over: “End of year” is the balance today.')}</p>}
        </section>
      </div>
    </>
  );
}
