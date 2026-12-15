import { Link } from 'react-router-dom';
import { useAuth } from '../App';
import { api } from '../lib/api';
import { FUNDS, can, cx, currentMonth, formatDate, formatPKR, manzilAlerts, monthLabel, todayISO } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, Loading, PageHead, useLoad } from '../components/ui';

// The "Today" page: the day's open work first, then the figures behind it.
// Each role loads only what it may read (same rules as the database).
export default function Dashboard() {
  const t = useT();
  const role = useAuth().session.user.role;
  const today = todayISO();
  const month = currentMonth();
  const seesClass = can(role, 'attendance');
  const seesMoney = can(role, 'fees');

  const { data, error } = useLoad(async () => {
    const [students, attendance, lastManzil, fees, balances, announcements] = await Promise.all([
      api.listStudents(),
      seesClass ? api.attendanceOn(today) : [],
      seesClass ? api.lastManzil() : [],
      seesMoney ? api.listFees(month) : [],
      seesMoney ? api.fundBalances() : [],
      api.listAnnouncements(),
    ]);
    return {
      students: students.filter((s) => s.active !== false),
      attendance,
      lastManzil,
      fees,
      balances,
      announcements,
    };
  });

  if (!data) return <Loading error={error} />;
  const { students, attendance, lastManzil, fees, balances, announcements } = data;

  // Attendance marked today, per session
  const sessions = {};
  for (const a of attendance) {
    sessions[a.session] ||= { present: 0, late: 0, absent: 0 };
    if (a.status in sessions[a.session]) sessions[a.session][a.status]++;
  }
  const sessionRows = Object.entries(sessions);

  const sum = (list) => list.reduce((total, f) => total + Number(f.amount), 0);
  const paid = fees.filter((f) => f.status === 'paid');
  const due = fees.filter((f) => f.status === 'due');
  const expected = sum(fees);
  const pct = expected ? Math.round((sum(paid) / expected) * 100) : 0;
  const withoutFee = seesMoney ? students.filter((s) => Number(s.monthly_fee) > 0 && !fees.some((f) => f.student_id === s.id)).length : 0;
  const alerts = seesClass ? manzilAlerts(students, lastManzil, today) : [];
  const latest = announcements[0];
  const hifz = students.filter((s) => s.category === 'Hifz').length;

  // The work list. done = nothing to do; the row still shows, so staff can see it was checked.
  const tasks = [];
  if (seesClass) {
    tasks.push(
      sessionRows.length
        ? {
            key: 'att',
            done: true,
            title: t('Attendance marked'),
            detail: sessionRows.map(([s]) => t(s)).join(', '),
            to: '/attendance',
            action: t('View'),
          }
        : {
            key: 'att',
            done: false,
            title: t('Attendance not marked yet today'),
            detail: t('{n} students on the register', { n: students.length }),
            to: '/attendance',
            action: t('Mark attendance'),
          },
    );
    tasks.push(
      alerts.length
        ? {
            key: 'manzil',
            done: false,
            title: t('{n} Hifz students have no Manzil for 7+ days', {
              n: alerts.length,
            }),
            detail:
              alerts
                .slice(0, 3)
                .map((a) => a.student.name)
                .join(', ') + (alerts.length > 3 ? ` ${t('and {n} more', { n: alerts.length - 3 })}` : ''),
            to: '/hifz',
            action: t('Record Hifz'),
          }
        : {
            key: 'manzil',
            done: true,
            title: t('Manzil is up to date'),
            detail: t('All Hifz students have recited Manzil in the last 7 days.'),
            to: '/hifz',
            action: t('View'),
          },
    );
  }
  if (seesMoney) {
    if (withoutFee)
      tasks.push({
        key: 'nofee',
        done: false,
        title: t('{n} students have no fee record for {month}', {
          n: withoutFee,
          month: monthLabel(month),
        }),
        detail: t('Add this month’s fees on the Fees page.'),
        to: '/fees',
        action: t('Open Fees'),
      });
    tasks.push(
      due.length
        ? {
            key: 'due',
            done: false,
            title: t('{n} fees due for {month}', {
              n: due.length,
              month: monthLabel(month),
            }),
            detail: t('{amount} outstanding', { amount: formatPKR(sum(due)) }),
            to: '/fees',
            action: t('Send reminders'),
          }
        : {
            key: 'due',
            done: true,
            title: t('No fees due for {month}', { month: monthLabel(month) }),
            detail: fees.length ? t('Every fee this month is paid.') : t('No fee records yet.'),
            to: '/fees',
            action: t('View'),
          },
    );
  }
  const open = tasks.filter((x) => !x.done).length;

  return (
    <>
      <PageHead title={t('Today')} sub={open ? t('{n} items need attention', { n: open }) : t('Nothing is waiting. All of today’s checks are done.')} />

      <div className="dash">
        <div className="dash-main">
          <section className="panel">
            <header className="panel-head">
              <h2>{t('Work for today')}</h2>
              <span className="count">
                {t('{a} of {b} done', {
                  a: tasks.length - open,
                  b: tasks.length,
                })}
              </span>
            </header>
            <ul className="tasks">
              {tasks.map((x) => (
                <li key={x.key} className={cx('task', x.done ? 'done' : 'open')}>
                  <span className="task-mark" role="img" aria-label={x.done ? t('Done') : t('Open')}>
                    {x.done && <Icon name="tick" size={14} />}
                  </span>
                  <div className="grow">
                    <b>{x.title}</b>
                    <small>{x.detail}</small>
                  </div>
                  <Link to={x.to} className={x.done ? 'btn s sm' : 'btn p sm'}>
                    {x.action}
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {seesMoney && (
            <section className="panel">
              <header className="panel-head">
                <h2>{t('Fund ledger')}</h2>
                <Link to="/funds" className="panel-link">
                  {t('All funds')}
                </Link>
              </header>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('Fund')}</th>
                      <th className="num hide-sm">{t('Received')}</th>
                      <th className="num hide-sm">{t('Spent')}</th>
                      <th className="num">{t('Balance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balances.map((b) => {
                      const f = FUNDS.find((x) => x.key === b.fund);
                      return (
                        <tr key={b.fund}>
                          <td>
                            {t(f.label)} <span className="urdu muted fund-ur">{f.ur}</span>
                          </td>
                          <td className="num hide-sm">{formatPKR(b.received)}</td>
                          <td className="num hide-sm">{formatPKR(b.spent)}</td>
                          <td className="num strong">{formatPKR(b.balance)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="total-row">
                      <td>{t('Total')}</td>
                      <td className="num hide-sm">{formatPKR(balances.reduce((s, b) => s + b.received, 0))}</td>
                      <td className="num hide-sm">{formatPKR(balances.reduce((s, b) => s + b.spent, 0))}</td>
                      <td className="num">{formatPKR(balances.reduce((s, b) => s + b.balance, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="panel-foot">{t('Each fund is kept separate. Spending above a fund’s balance is blocked.')}</p>
            </section>
          )}

          {seesClass && !seesMoney && alerts.length > 0 && (
            <section className="panel">
              <header className="panel-head">
                <h2>{t('Manzil alert')}</h2>
                <Link to="/hifz" className="panel-link">
                  {t('Record Hifz')}
                </Link>
              </header>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('Student')}</th>
                      <th>{t('Class')}</th>
                      <th>{t('Last Manzil')}</th>
                      <th className="num">{t('Days')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map(({ student, days, last }) => (
                      <tr key={student.id}>
                        <td>{student.name}</td>
                        <td>{student.class}</td>
                        <td>{last ? formatDate(last) : t('never')}</td>
                        <td className="num bad-text">{days === null ? '—' : days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <div className="dash-side">
          {seesMoney && (
            <section className="panel">
              <header className="panel-head">
                <h2>{t('Fees, {month}', { month: monthLabel(month) })}</h2>
                <span className="count">{t('{n}% collected', { n: pct })}</span>
              </header>
              <div className="panel-body">
                <div className="meter" role="img" aria-label={t('{n}% collected', { n: pct })}>
                  <i style={{ width: `${pct}%` }} />
                </div>
                <dl className="figures">
                  <dt>{t('Collected')}</dt>
                  <dd>{formatPKR(sum(paid))}</dd>
                  <dt>{t('Due')}</dt>
                  <dd className="bad-text">{formatPKR(sum(due))}</dd>
                  <dt>{t('Expected')}</dt>
                  <dd>{formatPKR(expected)}</dd>
                </dl>
              </div>
            </section>
          )}

          {seesClass && (
            <section className="panel">
              <header className="panel-head">
                <h2>{t('Today’s attendance')}</h2>
                <Link to="/attendance" className="panel-link">
                  {t('Open')}
                </Link>
              </header>
              {sessionRows.length === 0 ? (
                <p className="panel-body muted">{t('Not marked yet today')}</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('Session')}</th>
                        <th className="num">{t('Present')}</th>
                        <th className="num">{t('Late')}</th>
                        <th className="num">{t('Absent')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionRows.map(([s, c]) => (
                        <tr key={s}>
                          <td>{t(s)}</td>
                          <td className="num">{c.present}</td>
                          <td className="num">{c.late}</td>
                          <td className={cx('num', c.absent > 0 && 'bad-text')}>{c.absent}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section className="panel">
            <header className="panel-head">
              <h2>{t('Students')}</h2>
              <Link to="/students" className="panel-link">
                {t('Open')}
              </Link>
            </header>
            <dl className="figures panel-body">
              <dt>{t('Enrolled')}</dt>
              <dd>{students.length}</dd>
              <dt>{t('Hifz')}</dt>
              <dd>{hifz}</dd>
              <dt>{t('Nazra')}</dt>
              <dd>{students.length - hifz}</dd>
            </dl>
          </section>

          {latest && (
            <section className="panel">
              <header className="panel-head">
                <h2>{t('Latest announcement')}</h2>
                <Link to="/announcements" className="panel-link">
                  {t('All')}
                </Link>
              </header>
              <div className="panel-body">
                <b className="block">{latest.title}</b>
                <p className="muted clamp">{latest.body}</p>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
