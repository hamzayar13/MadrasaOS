import { useState } from 'react';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { ROLES } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, Loading, Modal, PageHead, useLoad, useToast } from '../components/ui';

// Staff roles (admin only). Same rules as the database: an admin cannot remove their own admin role.
export default function Staff() {
  const t = useT();
  const toast = useToast();
  const { session } = useAuth();
  const { data, error, reload } = useLoad(() => api.listStaff());
  const [adding, setAdding] = useState(false);
  const [passwordFor, setPasswordFor] = useState(null);

  if (!data) return <Loading error={error} />;

  async function setRole(s, role) {
    try {
      await api.setStaffRole(s.id, role);
      toast(role ? t('{name} is now {role}', { name: s.full_name || s.email, role: t(ROLES[role]) }) : t('{name} no longer has access', { name: s.full_name || s.email }));
    } catch (e) {
      toast(t(e.message), 'bad');
    }
    reload();
  }

  return (
    <>
      <PageHead title={t('Staff')} sub={t('Who can use the app, and what they can do')}>
        <button className="btn p" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} /> {t('Add staff member')}
        </button>
      </PageHead>
      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('Name')}</th>
              <th>{t('Email')}</th>
              <th>{t('Role')}</th>
              <th>
                <span className="sr-only">{t('Password')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.full_name || '—'}
                  {s.id === session.user.id && <small className="block muted">{t('You')}</small>}
                </td>
                <td dir="ltr">{s.email}</td>
                <td>
                  <select value={s.role || ''} onChange={(e) => setRole(s, e.target.value)} disabled={s.id === session.user.id} aria-label={t('Role for {name}', { name: s.full_name || s.email })}>
                    <option value="">{t('No access')}</option>
                    {Object.entries(ROLES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {t(v)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button className="btn s sm" onClick={() => setPasswordFor(s)}>
                    {t('Set password')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card">
        <h2 className="card-title">{t('What each role can do')}</h2>
        <ul className="plain">
          <li>
            <b>{t('Admin')}</b>: {t('everything, including staff roles, voiding records and parent links.')}
          </li>
          <li>
            <b>{t('Teacher')}</b>: {t('attendance and Hifz. Can see students, but not fees or funds.')}
          </li>
          <li>
            <b>{t('Accountant')}</b>: {t('fees, donations, expenses and reports. Can see students, but not attendance or Hifz.')}
          </li>
        </ul>
        <p className="hint">
          {isDemo
            ? t('In demo mode these are sample accounts. Sign in as the teacher or accountant to see their screens.')
            : t('Give each person their email and password yourself. If someone forgets their password, set a new one here. Setting “No access” stops them from seeing anything.')}
        </p>
      </section>
      {adding && <AddStaff onClose={() => setAdding(false)} onSaved={() => (setAdding(false), reload())} />}
      {passwordFor && <SetPassword person={passwordFor} onClose={() => setPasswordFor(null)} />}
    </>
  );
}

function AddStaff({ onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ full_name: '', email: '', role: 'teacher', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addStaff(f);
      toast(t('{name} can now sign in', { name: f.full_name.trim() }));
      onSaved();
    } catch (err) {
      toast(t(err.message), 'bad');
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Add staff member')} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>{t('Name')}</span>
          <input value={f.full_name} onChange={set('full_name')} required maxLength={80} />
        </label>
        <label className="field">
          <span>{t('Email')}</span>
          <input type="email" value={f.email} onChange={set('email')} required dir="ltr" autoComplete="off" />
        </label>
        <label className="field">
          <span>{t('Role')}</span>
          <select value={f.role} onChange={set('role')}>
            {Object.entries(ROLES).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('Password (at least 8 characters)')}</span>
          <input type="text" value={f.password} onChange={set('password')} required minLength={8} dir="ltr" autoComplete="new-password" />
        </label>
        <p className="hint">{t('The email does not need to be real, but it must be unique. Tell the person their email and password; no email is sent.')}</p>
        <div className="form-actions">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Add')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SetPassword({ person, onClose }) {
  const t = useT();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.setStaffPassword(person.id, password);
      toast(t('New password set for {name}', { name: person.full_name || person.email }));
      onClose();
    } catch (err) {
      toast(t(err.message), 'bad');
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Set password for {name}', { name: person.full_name || person.email })} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>{t('New password (at least 8 characters)')}</span>
          <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} dir="ltr" autoComplete="new-password" />
        </label>
        <p className="hint">{t('Their old password stops working. Tell them the new one.')}</p>
        <div className="form-actions">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Set password')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
