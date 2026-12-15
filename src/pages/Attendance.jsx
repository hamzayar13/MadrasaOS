import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { SESSIONS, STATUSES, cx, formatDate, todayISO } from '../lib/utils';
import { templateMessage } from '../lib/messages';
import { useT } from '../lib/i18n';
import { Empty, Icon, Loading, PageHead, useLoad, useToast } from '../components/ui';
import { MessageWriter, WhatsAppButton } from '../components/MessageWriter';

const LABEL = { present: 'Present', absent: 'Absent', late: 'Late' };

export default function Attendance() {
  const t = useT();
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const [session, setSession] = useState(SESSIONS[0]);
  const [cls, setCls] = useState('');
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(null);

  const { data: allStudents, error } = useLoad(() => api.listStudents());
  const students = useMemo(() => (allStudents || []).filter((s) => s.active !== false), [allStudents]);

  // Saved records for this date + session, tagged with the key they were loaded for,
  // so records from a previously selected date are never shown as this date's.
  const key = `${date}|${session}`;
  const existing = useLoad(async () => ({ key, rows: await api.getAttendance(date, session) }), [date, session]);
  const ready = existing.data?.key === key;
  const saved = useMemo(() => (ready ? Object.fromEntries(existing.data.rows.map((a) => [a.student_id, a.status])) : {}), [ready, existing.data]);
  const queuedCount = ready ? existing.data.rows.filter((a) => a.queued).length : 0;

  // Unsaved taps, also tied to the current date + session
  const [editState, setEditState] = useState({ key, marks: {} });
  const edits = editState.key === key ? editState.marks : {};
  const marks = { ...saved, ...edits };
  const setMark = (changes) => setEditState((s) => ({ key, marks: { ...(s.key === key ? s.marks : {}), ...changes } }));

  const classes = useMemo(() => [...new Set(students.map((s) => s.class))].sort(), [students]);
  const shown = students.filter((s) => !cls || s.class === cls);
  const dirty = shown.some((s) => marks[s.id] && marks[s.id] !== saved[s.id]);
  const unmarked = shown.filter((s) => !marks[s.id]).length;

  if (!allStudents) return <Loading error={error} />;

  const counts = STATUSES.map((st) => [st, shown.filter((s) => marks[s.id] === st).length]);

  function markAll(status) {
    setMark(Object.fromEntries(shown.map((s) => [s.id, status])));
  }

  async function save() {
    const rows = shown.filter((s) => marks[s.id]).map((s) => ({ student_id: s.id, status: marks[s.id] }));
    if (!rows.length) return toast(t('Mark at least one student first'), 'bad');
    setBusy(true);
    try {
      const res = await api.saveAttendance(date, session, rows);
      existing.reload();
      toast(res?.queued ? t('No internet: attendance saved on this device. It will upload when you are online.') : t('Attendance saved for {n} students', { n: rows.length }), res?.queued ? 'info' : 'ok');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  const followUp = shown.filter((s) => saved[s.id] === 'absent' || saved[s.id] === 'late');

  return (
    <>
      <PageHead title={t('Attendance')} sub={`${formatDate(date)}, ${t(session)}`} />

      <div className="toolbar wrap">
        <label className="field inline">
          <span>{t('Date')}</span>
          <input type="date" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="field inline">
          <span>{t('Session / prayer')}</span>
          <select value={session} onChange={(e) => setSession(e.target.value)}>
            {SESSIONS.map((s) => (
              <option key={s} value={s}>
                {t(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="field inline">
          <span>{t('Class')}</span>
          <select value={cls} onChange={(e) => setCls(e.target.value)}>
            <option value="">{t('All classes')}</option>
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="att-summary">
        {counts.map(([st, n]) => (
          <span key={st} className={`badge ${st}`}>
            {t(LABEL[st])} {n}
          </span>
        ))}
        {unmarked > 0 && <span className="badge">{t('Not marked {n}', { n: unmarked })}</span>}
        {queuedCount > 0 && <span className="badge late">{t('{n} waiting to upload', { n: queuedCount })}</span>}
        <button className="link-btn" onClick={() => markAll('present')}>
          {t('Mark all present')}
        </button>
      </div>

      {!ready ? (
        <Loading error={existing.error} />
      ) : shown.length === 0 ? (
        <Empty>{t('No students in this class.')}</Empty>
      ) : (
        <ul className="list">
          {shown.map((s) => (
            <li key={s.id} className="row-card att-row">
              <div className="grow">
                <b>{s.name}</b>
                <small>{s.class}</small>
              </div>
              <div className="seg" role="radiogroup" aria-label={t('Attendance for {name}', { name: s.name })}>
                {STATUSES.map((st) => (
                  <button key={st} role="radio" aria-checked={marks[s.id] === st} className={cx(st, marks[s.id] === st && 'on')} onClick={() => setMark({ [s.id]: st })}>
                    {t(LABEL[st])}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="sticky-save">
        <span>{dirty ? t('You have unsaved changes') : t('All changes saved')}</span>
        <button className="btn p" onClick={save} disabled={busy || !dirty}>
          {busy ? t('Saving…') : t('Save attendance')}
        </button>
      </div>

      {followUp.length > 0 && (
        <section className="card">
          <h2 className="card-title">{t('Tell the parents')}</h2>
          <p className="muted">{t('Absent or late in {session}. The WhatsApp button opens a ready Urdu message; you press Send.', { session: t(session) })}</p>
          <ul className="list tight">
            {followUp.map((s) => {
              const kind = saved[s.id] === 'late' ? 'late' : 'absence';
              const d = { name: s.name, father_name: s.father_name, date, session };
              return (
                <li key={s.id} className="row-card">
                  <div className="grow">
                    <b>{s.name}</b>
                    <small>
                      <span className={`badge ${saved[s.id]}`}>{t(LABEL[saved[s.id]])}</span> <span dir="ltr">{s.guardian_whatsapp}</span>
                    </small>
                  </div>
                  <div className="row-actions">
                    <WhatsAppButton phone={s.guardian_whatsapp} text={templateMessage(kind, d)} />
                    <button className="icon-btn" title={t('Write with AI')} aria-label={t('Write message about {name}', { name: s.name })} onClick={() => setWriting({ s, kind, d })}>
                      <Icon name="sparkle" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {writing && <MessageWriter kind={writing.kind} data={writing.d} phone={writing.s.guardian_whatsapp} onClose={() => setWriting(null)} />}
    </>
  );
}
