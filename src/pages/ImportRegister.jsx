import { useState } from 'react';
import { api, isDemo } from '../lib/api';
import { CATEGORIES, isValidPkMobile } from '../lib/utils';
import { useT } from '../lib/i18n';
import { Icon, PageHead, useToast } from '../components/ui';

const MAX_SIDE = 2000; // pixels: enough to read handwriting, small enough to upload quickly

// Shrink the photo in the browser and return base64 JPEG (without the data: prefix).
async function photoToBase64(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

function rowErrors(r, t) {
  const e = [];
  if (!r.name.trim()) e.push(t('name'));
  if (!r.father_name.trim()) e.push(t('father’s name'));
  if (!r.class.trim()) e.push(t('class'));
  if (!CATEGORIES.includes(r.category)) e.push(t('Hifz or Nazra'));
  if (r.guardian_whatsapp && !isValidPkMobile(r.guardian_whatsapp)) e.push(t('phone number'));
  if (r.monthly_fee !== '' && !(Number(r.monthly_fee) >= 0)) e.push(t('fee'));
  return e;
}

// Register photo import (feature 14). AI reads the rows; staff check every row before saving.
export default function ImportRegister() {
  const t = useT();
  const toast = useToast();
  const [preview, setPreview] = useState('');
  const [rows, setRows] = useState(null);
  const [notes, setNotes] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast(t('Choose a photo (JPG or PNG).'), 'bad');
    setBusy(true);
    setRows(null);
    try {
      setPreview(URL.createObjectURL(file));
      const image = await photoToBase64(file);
      const res = await api.readRegister(image, 'image/jpeg');
      setSource(res.source);
      setNotes(res.notes || '');
      setRows(
        res.rows.map((r) => ({
          name: r.name || '',
          father_name: r.father_name || '',
          class: r.class || '',
          category: r.category || '',
          guardian_whatsapp: r.guardian_whatsapp || '',
          monthly_fee: r.monthly_fee ?? '',
          unclear: !!r.unclear,
          use: true,
        }))
      );
    } catch (err) {
      toast(t(err.message), 'bad');
    } finally {
      setBusy(false);
    }
  }

  const set = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const chosen = rows ? rows.filter((r) => r.use) : [];
  const invalid = chosen.filter((r) => rowErrors(r, t).length).length;

  async function save() {
    setBusy(true);
    let added = 0;
    try {
      for (const r of chosen) {
        await api.saveStudent({
          name: r.name.trim(),
          father_name: r.father_name.trim(),
          class: r.class.trim(),
          category: r.category,
          guardian_whatsapp: r.guardian_whatsapp.trim(),
          monthly_fee: Number(r.monthly_fee || 0),
        });
        added++;
      }
      toast(t('Added {n} students', { n: added }));
      setRows(null);
      setPreview('');
    } catch (err) {
      toast(t('Added {n} students, then stopped: {msg}', { n: added, msg: err.message }), 'bad');
      setRows(rows.filter((r) => !r.use).concat(chosen.slice(added)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title={t('Import register')} sub={t('Take a photo of a paper register. AI reads it, and you check every row before saving.')} />

      <label className="btn p file-btn">
        <Icon name="camera" size={18} /> {busy && !rows ? t('Reading the photo…') : t('Choose or take a photo')}
        <input type="file" accept="image/*" capture="environment" onChange={pick} disabled={busy} hidden />
      </label>
      {isDemo && <p className="hint">{t('Demo mode: AI is not connected, so a sample result is shown. It is not read from your photo.')}</p>}

      {preview && <img className="register-photo" src={preview} alt={t('Register photo')} />}

      {rows && (
        <section className="card">
          <h2 className="card-title">{t('Check each row')}</h2>
          {source === 'sample' && <p className="note warn">{t('Sample result, not read from your photo.')}</p>}
          {notes && <p className="note warn">{notes}</p>}
          {rows.length === 0 ? (
            <p className="muted">{t('No student rows were found in this photo.')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table import-table">
                <thead>
                  <tr>
                    <th>{t('Add')}</th>
                    <th>{t('Name')}</th>
                    <th>{t('Father’s name')}</th>
                    <th>{t('Class')}</th>
                    <th>{t('Category')}</th>
                    <th>{t('WhatsApp')}</th>
                    <th>{t('Fee')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const errs = r.use ? rowErrors(r, t) : [];
                    return (
                      <tr key={i} className={r.unclear ? 'unclear' : undefined}>
                        <td>
                          <input type="checkbox" checked={r.use} onChange={(e) => set(i, 'use', e.target.checked)} aria-label={t('Add row {n}', { n: i + 1 })} />
                        </td>
                        <td>
                          <input value={r.name} onChange={(e) => set(i, 'name', e.target.value)} aria-label={t('Name')} />
                          {r.unclear && <small className="block late-text">{t('Hard to read: please check')}</small>}
                          {errs.length > 0 && <small className="block err">{t('Fix: {fields}', { fields: errs.join(', ') })}</small>}
                        </td>
                        <td>
                          <input value={r.father_name} onChange={(e) => set(i, 'father_name', e.target.value)} aria-label={t('Father’s name')} />
                        </td>
                        <td>
                          <input value={r.class} onChange={(e) => set(i, 'class', e.target.value)} aria-label={t('Class')} />
                        </td>
                        <td>
                          <select value={r.category} onChange={(e) => set(i, 'category', e.target.value)} aria-label={t('Category')}>
                            <option value="">—</option>
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {t(c)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input value={r.guardian_whatsapp} onChange={(e) => set(i, 'guardian_whatsapp', e.target.value)} dir="ltr" aria-label={t('WhatsApp')} />
                        </td>
                        <td>
                          <input value={r.monthly_fee} onChange={(e) => set(i, 'monthly_fee', e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" aria-label={t('Fee')} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="form-actions">
            <button className="btn s" onClick={() => (setRows(null), setPreview(''))}>
              {t('Cancel')}
            </button>
            <button className="btn p" onClick={save} disabled={busy || !chosen.length || invalid > 0}>
              {invalid ? t('Fix {n} rows first', { n: invalid }) : t('Add {n} students', { n: chosen.length })}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
