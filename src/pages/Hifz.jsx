import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { MANZIL_ALERT_DAYS, addDays, cx, daysBetween, formatDate, isHifz, manzilAlerts, todayISO } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Empty, Icon, Loading, PageHead, useLoad, useToast } from '../components/ui';
import { MessageWriter } from '../components/MessageWriter';

export default function Hifz() {
  const t = useT();
  const toast = useToast();
  const today = todayISO();
  const base = useLoad(async () => {
    const [students, lastManzil] = await Promise.all([api.listStudents(), api.lastManzil()]);
    return { students: students.filter((s) => s.active !== false), lastManzil };
  });
  const [selectedId, setSelectedId] = useState(null);
  const [writing, setWriting] = useState(false);

  const hifzStudents = useMemo(() => (base.data ? base.data.students.filter(isHifz) : []), [base.data]);
  const alertIds = useMemo(() => new Set(base.data ? manzilAlerts(base.data.students, base.data.lastManzil, today).map((a) => a.student.id) : []), [base.data, today]);
  const lastMap = useMemo(() => new Map((base.data?.lastManzil || []).map((r) => [r.student_id, r.last_manzil_date])), [base.data]);

  const student = hifzStudents.find((s) => s.id === selectedId) || hifzStudents[0];
  const history = useLoad(() => (student ? api.listHifz(student.id) : Promise.resolve([])), [student?.id]);

  const [form, setForm] = useState({ date: today, sabaq: '', sabqi: '', manzil: '' });
  const [busy, setBusy] = useState(false);

  if (!base.data) return <Loading error={base.error} />;
  if (!hifzStudents.length) return <Empty>{t('No Hifz students yet. Add a student and choose the Hifz category.')}</Empty>;

  function pick(id) {
    setSelectedId(id);
    setForm({ date: today, sabaq: '', sabqi: '', manzil: '' });
  }

  function prefillFromLast() {
    const last = history.data?.[0];
    if (last) setForm((f) => ({ ...f, sabaq: last.sabaq, sabqi: last.sabqi }));
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.sabaq.trim() && !form.sabqi.trim() && !form.manzil.trim()) return toast(t('Enter at least one of Sabaq, Sabqi or Manzil'), 'bad');
    setBusy(true);
    try {
      await api.addHifz({ student_id: student.id, date: form.date, sabaq: form.sabaq.trim(), sabqi: form.sabqi.trim(), manzil: form.manzil.trim() });
      toast(t('Saved for {name}', { name: student.name }));
      setForm({ date: today, sabaq: '', sabqi: '', manzil: '' });
      history.reload();
      base.reload();
    } catch (e2) {
      toast(e2.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  const last = lastMap.get(student.id);
  const recent = (history.data || []).filter((h) => h.date >= addDays(today, -14));

  return (
    <>
      <PageHead title={t('Hifz')} sub={t('Sabaq, Sabqi and Manzil records')} />

      <div className="hifz-layout">
        <aside className="card student-pick">
          <label className="field mobile-only">
            <span>{t('Student')}</span>
            <select value={student.id} onChange={(e) => pick(e.target.value)}>
              {hifzStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {alertIds.has(s.id) ? '⚠ ' : ''}
                  {s.name} ({s.class})
                </option>
              ))}
            </select>
          </label>
          <ul className="pick-list desktop-only">
            {hifzStudents.map((s) => (
              <li key={s.id}>
                <button className={cx(s.id === student.id && 'on', alertIds.has(s.id) && 'warn')} onClick={() => pick(s.id)}>
                  <span>
                    <b>{s.name}</b>
                    <small>{s.class}</small>
                  </span>
                  {alertIds.has(s.id) && <span className="badge absent">{t('Manzil')}</span>}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="stack">
          <section className={cx('card', alertIds.has(student.id) && 'card-warn')}>
            <div className="card-row">
              <div>
                <h2 className="card-title">{student.name}</h2>
                <p className="muted">
                  {student.class}, {t('s/o')} {student.father_name}
                </p>
              </div>
              <button className="btn gold sm" onClick={() => setWriting(true)}>
                <Icon name="sparkle" size={16} /> {t('Progress summary for parents')}
              </button>
            </div>
            {alertIds.has(student.id) && (
              <div className="note warn">
                <Icon name="alert" size={18} />{' '}
                {last
                  ? t('Manzil not heard for {n} days (last on {date}).', { n: daysBetween(last, today), date: formatDate(last) })
                  : t('No Manzil recorded yet.')}{' '}
                {t('The alert shows after {n} days.', { n: MANZIL_ALERT_DAYS })}
              </div>
            )}

            <form onSubmit={submit} className="form-grid">
              <label className="field">
                <span>{t('Date')}</span>
                <input type="date" value={form.date} max={today} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
              </label>
              <div className="field">
                <span>&nbsp;</span>
                <button type="button" className="btn s sm" onClick={prefillFromLast} disabled={!history.data?.length}>
                  {t('Copy last Sabaq/Sabqi')}
                </button>
              </div>
              <label className="field full">
                <span>{t('Sabaq (new lesson)')}</span>
                <input value={form.sabaq} onChange={(e) => setForm({ ...form, sabaq: e.target.value })} placeholder="e.g. Para 12, page 4, lines 1–7" />
              </label>
              <label className="field full">
                <span>{t('Sabqi (recent revision)')}</span>
                <input value={form.sabqi} onChange={(e) => setForm({ ...form, sabqi: e.target.value })} placeholder="e.g. Para 12, pages 1–3" />
              </label>
              <label className="field full">
                <span>{t('Manzil (older revision)')}</span>
                <input value={form.manzil} onChange={(e) => setForm({ ...form, manzil: e.target.value })} placeholder="e.g. Para 5" />
              </label>
              <div className="form-actions full">
                <button className="btn p" disabled={busy}>
                  {busy ? t('Saving…') : t('Save entry')}
                </button>
              </div>
            </form>
          </section>

          <section className="card">
            <h2 className="card-title">{t('Recent entries')}</h2>
            {!history.data ? (
              <Loading error={history.error} />
            ) : history.data.length === 0 ? (
              <p className="muted">{t('No entries yet.')}</p>
            ) : (
              <div className="table-wrap">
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
                    {history.data.slice(0, 20).map((h) => (
                      <tr key={h.id}>
                        <td className="nowrap">{formatDate(h.date)}</td>
                        <td>{h.sabaq || '—'}</td>
                        <td>{h.sabqi || '—'}</td>
                        <td>{h.manzil || <span className="muted">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      {writing && (
        <MessageWriter
          kind="hifz_summary"
          data={{ name: student.name, father_name: student.father_name, class: student.class, entries: recent }}
          phone={student.guardian_whatsapp}
          onClose={() => setWriting(false)}
        />
      )}
    </>
  );
}
