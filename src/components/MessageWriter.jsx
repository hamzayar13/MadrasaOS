import { useState } from 'react';
import { api } from '../lib/api';
import { MESSAGE_KINDS, templateMessage } from '../lib/messages';
import { isValidPkMobile, waLink } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, Modal, useToast } from './ui';

// One-click WhatsApp: opens wa.me with a ready message. The user still presses
// Send inside WhatsApp, so they can read and change it first.
export function WhatsAppButton({ phone, text, label = 'WhatsApp', compact }) {
  const t = useT();
  const ok = isValidPkMobile(phone);
  return (
    <a
      className={compact ? 'icon-btn wa' : 'btn wa sm'}
      href={ok ? waLink(phone, text) : undefined}
      target="_blank"
      rel="noreferrer"
      aria-disabled={!ok}
      aria-label={compact ? t('WhatsApp') : undefined}
      title={ok ? t('Open WhatsApp to {phone}', { phone }) : t('No valid WhatsApp number')}
      onClick={(e) => !ok && e.preventDefault()}
    >
      <Icon name="whatsapp" size={compact ? 18 : 16} />
      {!compact && <span>{t(label)}</span>}
    </a>
  );
}

// Urdu message writer (feature 10). The message is always shown in an editable box,
// and is only sent when the user opens WhatsApp and presses Send.
export function MessageWriter({ kind: initialKind, data, phone, kinds, onClose }) {
  const t = useT();
  const toast = useToast();
  const [kind, setKind] = useState(initialKind);
  const [text, setText] = useState(() => templateMessage(initialKind, data));
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState('template');

  async function generate() {
    setBusy(true);
    try {
      const res = await api.aiWrite(kind, data);
      setText(res.text);
      setSource(res.source);
      if (res.source === 'template') toast(t('AI is not connected, so a ready-made Urdu template was used.'), 'info');
    } catch (e) {
      toast(t(e.message), 'bad');
    } finally {
      setBusy(false);
    }
  }

  function changeKind(k) {
    setKind(k);
    setText(templateMessage(k, data));
    setSource('template');
  }

  async function copy() {
    await navigator.clipboard.writeText(text);
    toast(t('Message copied'));
  }

  return (
    <Modal title={t('Message to {name}', { name: data.father_name })} onClose={onClose} wide>
      <div className="mw">
        <div className="mw-top">
          {kinds?.length > 1 ? (
            <label className="field inline">
              <span>{t('Message type')}</span>
              <select value={kind} onChange={(e) => changeKind(e.target.value)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {t(MESSAGE_KINDS[k])}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="tag">{t(MESSAGE_KINDS[kind])}</span>
          )}
          <button className="btn gold sm" onClick={generate} disabled={busy}>
            <Icon name="sparkle" size={16} />
            {busy ? t('Writing…') : t('Write with AI')}
          </button>
        </div>

        <textarea className="urdu-box" dir="rtl" lang="ur" rows={9} value={text} onChange={(e) => setText(e.target.value)} aria-label={t('Message text (Urdu)')} />

        <p className="hint">
          {source === 'ai' ? t('Written by AI.') + ' ' : t('Ready-made template.') + ' '}
          {t('Read and edit the message before sending. AI never sends anything by itself, and it does not answer religious questions; your scholar decides those.')}
        </p>

        <div className="mw-actions">
          <button className="btn s sm" onClick={copy}>
            <Icon name="copy" size={16} /> {t('Copy')}
          </button>
          <WhatsAppButton phone={phone} text={text} label="Open in WhatsApp" />
        </div>
      </div>
    </Modal>
  );
}
