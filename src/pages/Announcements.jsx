import { useState } from 'react';
import { useAuth } from '../App';
import { api } from '../lib/api';
import { can, formatDate } from '../lib/utils';
import { announcementMessage } from '../lib/messages';
import { useT } from '../lib/i18n';
import { Empty, Icon, Loading, Modal, PageHead, useLoad, useToast } from '../components/ui';

const AUDIENCE = { all: 'Everyone', parents: 'Parents', staff: 'Staff' };

// Announcements (feature 21). Parent and "everyone" notices also show in the parent portal.
export default function Announcements() {
  const t = useT();
  const toast = useToast();
  const { session } = useAuth();
  const canPost = can(session.user.role, 'postAnnouncements');
  const { data, error, reload } = useLoad(() => api.listAnnouncements());
  const [adding, setAdding] = useState(false);

  if (!data) return <Loading error={error} />;

  async function remove(a) {
    if (!confirm(t('Delete “{title}”?', { title: a.title }))) return;
    try {
      await api.deleteAnnouncement(a.id);
      toast(t('Announcement deleted'));
      reload();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function share(a) {
    const text = announcementMessage(a);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        /* cancelled: fall back to copying */
      }
    }
    await navigator.clipboard.writeText(text);
    toast(t('Copied. Paste it in your WhatsApp group.'));
  }

  return (
    <>
      <PageHead title={t('Announcements')} sub={t('Notices for parents and staff')}>
        {canPost && (
          <button className="btn p" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> {t('New announcement')}
          </button>
        )}
      </PageHead>
      {data.length === 0 ? (
        <Empty>{t('No announcements yet.')}</Empty>
      ) : (
        data.map((a) => (
          <section key={a.id} className="card">
            <div className="card-row">
              <div className="grow">
                <h2 className="card-title">{a.title}</h2>
                <small className="muted">
                  {formatDate(String(a.created_at).slice(0, 10))}, {t('for')} {t(AUDIENCE[a.audience])}
                </small>
              </div>
              <div className="row-actions">
                <button className="icon-btn" onClick={() => share(a)} aria-label={t('Share {title}', { title: a.title })} title={t('Share')}>
                  <Icon name="copy" size={18} />
                </button>
                {canPost && (
                  <button className="icon-btn" onClick={() => remove(a)} aria-label={t('Delete {title}', { title: a.title })} title={t('Delete')}>
                    <Icon name="close" size={18} />
                  </button>
                )}
              </div>
            </div>
            {a.body && <p className="pre">{a.body}</p>}
          </section>
        ))
      )}
      {adding && (
        <AnnouncementForm
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </>
  );
}

function AnnouncementForm({ onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ title: '', body: '', audience: 'all' });
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!f.title.trim()) return;
    setBusy(true);
    try {
      await api.addAnnouncement({ title: f.title.trim(), body: f.body.trim(), audience: f.audience });
      toast(t('Announcement posted'));
      onSaved();
    } catch (e2) {
      toast(e2.message, 'bad');
      setBusy(false);
    }
  }

  return (
    <Modal title={t('New announcement')} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>{t('Title')}</span>
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={120} />
        </label>
        <label className="field">
          <span>{t('Message')}</span>
          <textarea rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={2000} />
        </label>
        <label className="field">
          <span>{t('Who is it for?')}</span>
          <select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
            {Object.entries(AUDIENCE).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">{t('Notices for parents or everyone also appear on each parent’s private link.')}</p>
        <div className="form-actions">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Post')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
