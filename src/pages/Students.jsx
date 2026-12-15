import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { CATEGORIES, MADRASA_NAME, can, currentMonth, downloadCSV, formatDate, formatPKR, isValidPkMobile, todayISO } from '../lib/utils';
import { parentLinkMessage } from '../lib/messages';
import { useT } from '../lib/i18n';
import { Avatar, Empty, Icon, Loading, Modal, PageHead, useLoad, useToast } from '../components/ui';
import { MessageWriter, WhatsAppButton } from '../components/MessageWriter';

const EMPTY = {
  name: '',
  father_name: '',
  class: '',
  category: '',
  guardian_whatsapp: '',
  monthly_fee: '',
  active: true,
  left_on: null,
};

export default function Students() {
  const t = useT();
  const { session } = useAuth();
  const isAdmin = can(session.user.role, 'manageStudents');
  const { data: students, error, reload } = useLoad(() => api.listStudents());
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('current');
  const [editing, setEditing] = useState(null);
  const [writing, setWriting] = useState(null);
  const [linking, setLinking] = useState(null);

  const classes = useMemo(() => [...new Set((students || []).map((s) => s.class))].sort(), [students]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (students || []).filter(
      (s) =>
        (status === 'all' || (status === 'current') === (s.active !== false)) &&
        (!cls || s.class === cls) &&
        (!cat || s.category === cat) &&
        (!term || [s.name, s.father_name, s.class, s.category, s.guardian_whatsapp].some((v) => String(v).toLowerCase().includes(term))),
    );
  }, [students, q, cls, cat, status]);

  if (!students) return <Loading error={error} />;
  const current = students.filter((s) => s.active !== false);
  const count = (c) => current.filter((s) => s.category === c).length;

  function exportCSV() {
    downloadCSV(`students-${todayISO()}.csv`, shown, [
      { label: 'Name', value: 'name' },
      { label: 'Father name', value: 'father_name' },
      { label: 'Class', value: 'class' },
      { label: 'Category', value: 'category' },
      { label: 'Guardian WhatsApp', value: 'guardian_whatsapp' },
      { label: 'Monthly fee', value: (s) => Number(s.monthly_fee) || 0 },
      {
        label: 'Status',
        value: (s) => (s.active === false ? 'Left' : 'Current'),
      },
      { label: 'Left on', value: (s) => s.left_on || '' },
    ]);
  }

  return (
    <>
      <PageHead
        title={t('Students')}
        sub={t('{n} enrolled ({h} Hifz, {z} Nazra)', {
          n: current.length,
          h: count('Hifz'),
          z: count('Nazra'),
        })}
      >
        <button className="btn s" onClick={exportCSV}>
          <Icon name="download" size={18} /> {t('Export CSV')}
        </button>
        {isAdmin && (
          <Link className="btn s" to="/import">
            <Icon name="camera" size={18} /> {t('Import register')}
          </Link>
        )}
        {isAdmin && (
          <button className="btn p" onClick={() => setEditing(EMPTY)}>
            <Icon name="plus" size={18} /> {t('Add student')}
          </button>
        )}
      </PageHead>

      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder={t('Search name, father, class or phone')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search students')} />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('Filter by status')}>
          <option value="current">{t('Current students')}</option>
          <option value="left">{t('Left the madrasa')}</option>
          <option value="all">{t('All students')}</option>
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t('Filter by category')}>
          <option value="">{t('Hifz and Nazra')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(c)}
            </option>
          ))}
        </select>
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label={t('Filter by class')}>
          <option value="">{t('All classes')}</option>
          {classes.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {shown.length === 0 ? (
        <Empty>{q.trim() ? t('No students match “{q}”.', { q: q.trim() }) : t('No students match these filters.')}</Empty>
      ) : (
        <ul className="list grid-list st-list" style={{ '--acts': isAdmin ? '162px' : '78px' }}>
          <li className="list-head" aria-hidden="true">
            <span />
            <span>{t('Name')}</span>
            <span>{t('Class')}</span>
            <span>{t('Category')}</span>
            <span>{t('Guardian WhatsApp')}</span>
            <span className="num">{t('Monthly fee')}</span>
            <span />
          </li>
          {shown.map((s) => (
            <li key={s.id} className={s.active === false ? 'row-card is-left' : 'row-card'}>
              <Avatar name={s.name} />
              <div className="grow">
                <b>
                  {s.name} <span className={`tag cat-${s.category} mobile-inline`}>{t(s.category)}</span>
                  {s.active === false && <span className="tag">{t('Left {date}', { date: formatDate(s.left_on) })}</span>}
                </b>
                <small>
                  {t('s/o')} {s.father_name}
                  <span className="mobile-inline">, {s.class}</span>
                </small>
                <small className="muted mobile-only">
                  {s.guardian_whatsapp || t('No WhatsApp')}, {Number(s.monthly_fee) ? t('fee {amount}', { amount: formatPKR(s.monthly_fee) }) : t('free seat')}
                </small>
              </div>
              <span className="cell">{s.class}</span>
              <span className="cell">
                <span className={`tag cat-${s.category}`}>{t(s.category)}</span>
              </span>
              <span className="cell mono" dir="ltr">
                {s.guardian_whatsapp || <span className="muted">—</span>}
              </span>
              <span className="cell num">{Number(s.monthly_fee) ? formatPKR(s.monthly_fee) : <span className="muted">{t('free seat')}</span>}</span>
              <div className="row-actions">
                <WhatsAppButton compact phone={s.guardian_whatsapp} text={`السلام علیکم ورحمۃ اللہ وبرکاتہ\nمحترم ${s.father_name} صاحب،\n\n${MADRASA_NAME}`} />
                <button
                  className="icon-btn"
                  onClick={() => setWriting(s)}
                  aria-label={t('Write Urdu message about {name}', {
                    name: s.name,
                  })}
                  title={t('Urdu message writer')}
                >
                  <Icon name="sparkle" size={18} />
                </button>
                {isAdmin && s.active !== false && (
                  <button className="icon-btn" onClick={() => setLinking(s)} aria-label={t('Parent link for {name}', { name: s.name })} title={t('Parent link')}>
                    <Icon name="link" size={18} />
                  </button>
                )}
                {isAdmin && (
                  <button className="icon-btn" onClick={() => setEditing(s)} aria-label={t('Edit {name}', { name: s.name })}>
                    <Icon name="edit" size={18} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <StudentForm
          student={editing}
          classes={classes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {writing && (
        <MessageWriter
          kind="absence"
          kinds={['absence', 'late', 'fee_reminder', 'general']}
          data={{
            name: writing.name,
            father_name: writing.father_name,
            date: todayISO(),
            session: 'Morning class',
            month: currentMonth(),
            amount: writing.monthly_fee,
          }}
          phone={writing.guardian_whatsapp}
          onClose={() => setWriting(null)}
        />
      )}
      {linking && <ParentLink student={linking} onClose={() => setLinking(null)} />}
    </>
  );
}

// Feature 17: a private link for the parent. Making a new link stops the old one.
function ParentLink({ student, onClose }) {
  const t = useT();
  const toast = useToast();
  const { data, error, reload } = useLoad(async () => ({
    token: await api.getParentLink(student.id),
  }));
  const [busy, setBusy] = useState(false);
  const url = data?.token ? `${location.origin}/p/${data.token}` : '';

  async function run(fn, msg) {
    setBusy(true);
    try {
      await fn();
      toast(msg);
      reload();
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Parent link for {name}', { name: student.name })} onClose={onClose}>
      {!data ? (
        <Loading error={error} />
      ) : !data.token ? (
        <>
          <p className="muted">{t('A private link lets the parent see this student’s attendance, fees and Hifz progress, without an account.')}</p>
          <button className="btn p" disabled={busy} onClick={() => run(() => api.createParentLink(student.id), t('Parent link made'))}>
            <Icon name="link" size={18} /> {t('Make parent link')}
          </button>
        </>
      ) : (
        <div className="stack">
          <input readOnly value={url} dir="ltr" onFocus={(e) => e.target.select()} aria-label={t('Parent link')} />
          {isDemo && <p className="hint">{t('Demo mode: this link only works in this browser, because demo data is saved here.')}</p>}
          <p className="hint">{t('Anyone with this link can see this student’s records. Send it only to the parent.')}</p>
          <div className="form-actions">
            <button className="btn s sm" onClick={() => navigator.clipboard.writeText(url).then(() => toast(t('Link copied')))}>
              <Icon name="copy" size={16} /> {t('Copy')}
            </button>
            <WhatsAppButton phone={student.guardian_whatsapp} text={parentLinkMessage(student, url)} label="Send to parent" />
          </div>
          <div className="form-actions">
            <button
              className="btn s sm"
              disabled={busy}
              onClick={() => confirm(t('Make a new link? The old link will stop working.')) && run(() => api.createParentLink(student.id), t('New link made'))}
            >
              {t('Make a new link')}
            </button>
            <button className="btn s sm" disabled={busy} onClick={() => confirm(t('Turn off this link?')) && run(() => api.revokeParentLink(student.id), t('Link turned off'))}>
              {t('Turn off link')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function StudentForm({ student, classes, onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({
    ...student,
    monthly_fee: student.monthly_fee ?? '',
    left: student.active === false,
    left_on: student.left_on || '',
  });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    const errors = {};
    if (!f.name.trim()) errors.name = t('Enter the student’s name');
    if (!f.father_name.trim()) errors.father_name = t('Enter the father’s name');
    if (!f.class.trim()) errors.class = t('Enter a class');
    if (!CATEGORIES.includes(f.category)) errors.category = t('Choose Hifz or Nazra');
    if (f.guardian_whatsapp && !isValidPkMobile(f.guardian_whatsapp)) errors.guardian_whatsapp = t('Use a Pakistani mobile number, e.g. 0300-1234567');
    if (f.monthly_fee !== '' && (isNaN(f.monthly_fee) || Number(f.monthly_fee) < 0)) errors.monthly_fee = t('Enter 0 or more');
    if (f.left && !f.left_on) errors.left_on = t('Enter the date the student left');
    setErr(errors);
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      const { left, ...rest } = f;
      await api.saveStudent({
        ...rest,
        name: f.name.trim(),
        father_name: f.father_name.trim(),
        class: f.class.trim(),
        guardian_whatsapp: f.guardian_whatsapp.trim(),
        monthly_fee: Number(f.monthly_fee || 0),
        active: !left,
        left_on: left ? f.left_on : null,
      });
      toast(student.id ? t('Student updated') : t('Student added'));
      onSaved();
    } catch (e2) {
      toast(e2.message, 'bad');
      setBusy(false);
    }
  }

  const field = (k, label, props = {}) => (
    <div className="field">
      <label htmlFor={`st-${k}`}>{label}</label>
      <input id={`st-${k}`} value={f[k]} onChange={set(k)} {...props} aria-invalid={!!err[k]} aria-describedby={err[k] ? `st-${k}-err` : undefined} />
      {err[k] && (
        <em className="err" id={`st-${k}-err`}>
          {err[k]}
        </em>
      )}
    </div>
  );

  return (
    <Modal title={student.id ? t('Edit student') : t('Add student')} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        {field('name', t('Name'))}
        {field('father_name', t('Father’s name'))}
        <fieldset className="field" aria-describedby={err.category ? 'st-category-err' : undefined}>
          <legend>{t('Category')}</legend>
          <div className="choice">
            {CATEGORIES.map((c) => (
              <label key={c} className={f.category === c ? 'on' : ''}>
                <input type="radio" name="category" value={c} checked={f.category === c} onChange={set('category')} />
                {t(c)}
              </label>
            ))}
          </div>
          {err.category && (
            <em className="err" id="st-category-err">
              {err.category}
            </em>
          )}
        </fieldset>
        {field('class', t('Class'), {
          list: 'class-list',
          placeholder: f.category === 'Nazra' ? 'e.g. Nazra A' : 'e.g. Hifz A',
        })}
        <datalist id="class-list">
          {classes.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {field('guardian_whatsapp', t('Guardian WhatsApp number'), {
          inputMode: 'tel',
          placeholder: '0300-1234567',
          dir: 'ltr',
        })}
        {field('monthly_fee', t('Monthly fee (Rs, 0 = free seat)'), {
          inputMode: 'numeric',
        })}
        {student.id && (
          <div className="field full">
            <label className="check">
              <input
                type="checkbox"
                checked={f.left}
                onChange={(e) =>
                  setF({
                    ...f,
                    left: e.target.checked,
                    left_on: e.target.checked ? f.left_on || todayISO() : '',
                  })
                }
              />
              {t('This student has left the madrasa')}
            </label>
            {f.left && (
              <>
                <input type="date" value={f.left_on} max={todayISO()} onChange={set('left_on')} aria-label={t('Date left')} aria-invalid={!!err.left_on} />
                <em className={err.left_on ? 'err' : 'hint'}>{err.left_on || t('Students who have left get no new fees and are hidden from attendance and Hifz. Their records are kept.')}</em>
              </>
            )}
          </div>
        )}
        <div className="form-actions full">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
