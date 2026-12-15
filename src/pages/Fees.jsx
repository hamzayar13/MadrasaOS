import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../lib/api';
import { MADRASA_NAME, PAY_METHODS, addMonths, currentMonth, cx, downloadCSV, formatDate, formatPKR, monthLabel, payMethodLabel, todayISO, voucherNo } from '../lib/utils';
import { feeReceiptMessage, templateMessage } from '../lib/messages';
import { useT } from '../lib/i18n';
import { Empty, Icon, Loading, Logo, Modal, PageHead, useLoad, useToast } from '../components/ui';
import { MessageWriter, WhatsAppButton } from '../components/MessageWriter';

export default function Fees() {
  const t = useT();
  const toast = useToast();
  const [month, setMonth] = useState(currentMonth());
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [writing, setWriting] = useState(null);
  const [paying, setPaying] = useState(null);
  const [amountFor, setAmountFor] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [vouchers, setVouchers] = useState(null);
  const [busy, setBusy] = useState(false);

  const { data, error, reload } = useLoad(async () => {
    const [students, fees] = await Promise.all([api.listStudents(), api.listFees(month)]);
    return { students, fees };
  }, [month]);

  if (!data) return <Loading error={error} />;
  const byId = new Map(data.students.map((s) => [s.id, s]));
  const rows = data.fees
    .map((f) => ({ ...f, student: byId.get(f.student_id) }))
    .filter((r) => r.student)
    .sort((a, b) => (a.status === b.status ? a.student.name.localeCompare(b.student.name) : a.status === 'due' ? -1 : 1));
  const term = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      (!term || r.student.name.toLowerCase().includes(term) || voucherNo(r).toLowerCase().includes(term) || (r.receipt_no || '').toLowerCase().includes(term)),
  );
  const total = (st) => rows.filter((r) => r.status === st).reduce((sum, r) => sum + Number(r.amount), 0);
  const missing = data.students.filter((s) => s.active !== false && Number(s.monthly_fee) > 0 && !data.fees.some((f) => f.student_id === s.id)).length;
  const due = rows.filter((r) => r.status === 'due');

  async function markDue(r) {
    if (
      !confirm(
        t('Mark {name}’s fee as Due? Receipt {no} will no longer be valid.', {
          name: r.student.name,
          no: r.receipt_no,
        }),
      )
    )
      return;
    try {
      await api.setFeeStatus(r.id, 'due');
      toast(t('{name}: marked Due', { name: r.student.name }));
      reload();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function createFees() {
    setBusy(true);
    try {
      const n = await api.createMonthFees(month);
      toast(
        n
          ? t('Added {n} fee records for {month}', {
              n,
              month: monthLabel(month),
            })
          : t('All students already have a fee for this month'),
      );
      reload();
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  function exportCSV() {
    downloadCSV(`fees-${month}.csv`, rows, [
      { label: 'Voucher', value: (r) => voucherNo(r) },
      { label: 'Student', value: (r) => r.student.name },
      { label: 'Father name', value: (r) => r.student.father_name },
      { label: 'Class', value: (r) => r.student.class },
      { label: 'Month', value: 'month' },
      { label: 'Amount', value: (r) => Number(r.amount) },
      { label: 'Status', value: 'status' },
      { label: 'Paid on', value: (r) => r.paid_on || '' },
      { label: 'Method', value: (r) => payMethodLabel(r.method) },
      { label: 'Transaction ID', value: (r) => r.reference || '' },
      { label: 'Receipt', value: (r) => r.receipt_no || '' },
    ]);
  }

  const feeData = (r) => ({
    name: r.student.name,
    father_name: r.student.father_name,
    month: r.month,
    amount: r.amount,
  });

  return (
    <>
      <PageHead title={t('Fees')} sub={monthLabel(month)}>
        <div className="month-nav">
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label={t('Previous month')}>
            <span className="flip">‹</span>
          </button>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('Month')} />
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label={t('Next month')}>
            <span className="flip">›</span>
          </button>
        </div>
      </PageHead>

      <div className="kpis three">
        <div className="kpi">
          <small>{t('Collected')}</small>
          <b>{formatPKR(total('paid'))}</b>
          <span>{t('{n} students paid', { n: rows.length - due.length })}</span>
        </div>
        <div className="kpi">
          <small>{t('Due')}</small>
          <b className="due-text">{formatPKR(total('due'))}</b>
          <span>{t('{n} students due', { n: due.length })}</span>
        </div>
        <div className="kpi">
          <small>{t('Fee records')}</small>
          <b>{rows.length}</b>
          <span>{missing ? t('{n} students without a fee yet', { n: missing }) : t('All students included')}</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {['all', 'due', 'paid'].map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
              {f === 'all' ? t('All') : f === 'due' ? t('Due') : t('Paid')}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder={t('Name, voucher or receipt no.')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search fees')} />
        </label>
        {missing > 0 && (
          <button className="btn s sm" onClick={createFees} disabled={busy}>
            <Icon name="plus" size={16} /> {t('Add this month’s fees ({n})', { n: missing })}
          </button>
        )}
        {due.length > 0 && (
          <button className="btn s sm" onClick={() => setVouchers(due)}>
            <Icon name="printer" size={16} /> {t('Vouchers ({n})', { n: due.length })}
          </button>
        )}
        <button className="btn s sm" onClick={exportCSV} disabled={!rows.length}>
          <Icon name="download" size={16} /> {t('Export CSV')}
        </button>
      </div>

      {shown.length === 0 ? (
        <Empty>{rows.length ? t('Nothing here.') : t('No fees recorded for {month} yet. Use “Add this month’s fees”.', { month: monthLabel(month) })}</Empty>
      ) : (
        <ul className="list grid-list fee-list" style={{ '--acts': '162px' }}>
          <li className="list-head" aria-hidden="true">
            <span>{t('Student')}</span>
            <span>{t('Voucher / receipt')}</span>
            <span>{t('Payment')}</span>
            <span className="num">{t('Amount')}</span>
            <span>{t('Status')}</span>
            <span />
          </li>
          {shown.map((r) => (
            <li key={r.id} className={cx('row-card', r.status === 'due' && 'is-due')}>
              <div className="grow">
                <b>{r.student.name}</b>
                <small>
                  {r.student.class}
                  <span className="mobile-inline">, {formatPKR(r.amount)}</span>
                </small>
                {r.status === 'paid' ? (
                  <small className="muted mobile-only">
                    {t('Paid {date} by {method}', {
                      date: formatDate(r.paid_on),
                      method: t(payMethodLabel(r.method)),
                    })}
                    {r.reference && <span dir="ltr"> ({r.reference})</span>}, <span className="mono">{r.receipt_no}</span>
                  </small>
                ) : (
                  <small className="muted mono mobile-only">{voucherNo(r)}</small>
                )}
              </div>
              <span className="cell mono">{r.status === 'paid' ? r.receipt_no : voucherNo(r)}</span>
              <span className="cell">
                {r.status === 'paid' ? (
                  <>
                    {formatDate(r.paid_on)}
                    <small>
                      {t(payMethodLabel(r.method))}
                      {r.reference && <span dir="ltr"> ({r.reference})</span>}
                    </small>
                  </>
                ) : (
                  <span className="muted">{t('Not paid')}</span>
                )}
              </span>
              <span className="cell num strong">{formatPKR(r.amount)}</span>
              {r.status === 'due' ? (
                <>
                  <button className="status-pill due" onClick={() => setPaying(r)} title={t('Record payment')}>
                    {t('Due')}
                  </button>
                  <div className="row-actions">
                    <WhatsAppButton compact phone={r.student.guardian_whatsapp} text={templateMessage('fee_reminder', feeData(r))} />
                    <button
                      className="icon-btn"
                      title={t('Write reminder with AI')}
                      aria-label={t('Write fee reminder for {name}', {
                        name: r.student.name,
                      })}
                      onClick={() => setWriting(r)}
                    >
                      <Icon name="sparkle" size={18} />
                    </button>
                    <button
                      className="icon-btn"
                      title={t('Fee voucher')}
                      aria-label={t('Fee voucher for {name}', {
                        name: r.student.name,
                      })}
                      onClick={() => setVouchers([r])}
                    >
                      <Icon name="qr" size={18} />
                    </button>
                    <button
                      className="icon-btn"
                      title={t('Change amount')}
                      aria-label={t('Change fee amount for {name}', {
                        name: r.student.name,
                      })}
                      onClick={() => setAmountFor(r)}
                    >
                      <Icon name="edit" size={18} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button className="status-pill paid" onClick={() => markDue(r)} title={t('Mark as Due')}>
                    {t('Paid')}
                  </button>
                  <div className="row-actions">
                    <button
                      className="icon-btn"
                      title={t('Receipt')}
                      aria-label={t('Receipt for {name}', {
                        name: r.student.name,
                      })}
                      onClick={() => setReceipt(r)}
                    >
                      <Icon name="receipt" size={18} />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="hint">{t('Online payment collection is not connected. When a parent pays by JazzCash, Easypaisa, Raast or bank transfer, record it here with the transaction ID.')}</p>

      {writing && <MessageWriter kind="fee_reminder" data={feeData(writing)} phone={writing.student.guardian_whatsapp} onClose={() => setWriting(null)} />}
      {paying && (
        <PayDialog
          fee={paying}
          onClose={() => setPaying(null)}
          onPaid={(f) => {
            setPaying(null);
            reload();
            setReceipt({ ...f, student: paying.student });
          }}
        />
      )}
      {amountFor && (
        <AmountDialog
          fee={amountFor}
          onClose={() => setAmountFor(null)}
          onSaved={() => {
            setAmountFor(null);
            reload();
          }}
        />
      )}
      {receipt && <FeeReceipt fee={receipt} onClose={() => setReceipt(null)} />}
      {vouchers && <Vouchers fees={vouchers} onClose={() => setVouchers(null)} />}
    </>
  );
}

function PayDialog({ fee, onClose, onPaid }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({
    method: 'cash',
    reference: '',
    paid_on: todayISO(),
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (f.method !== 'cash' && !f.reference.trim()) return setErr(t('Enter the transaction ID for this payment'));
    setBusy(true);
    try {
      const saved = await api.setFeeStatus(fee.id, 'paid', {
        ...f,
        reference: f.reference.trim(),
      });
      toast(
        t('{name}: fee paid. Receipt {no}', {
          name: fee.student.name,
          no: saved.receipt_no,
        }),
      );
      onPaid(saved);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Record payment')} onClose={onClose}>
      <p>
        <b>{fee.student.name}</b>, {monthLabel(fee.month)}, <b>{formatPKR(fee.amount)}</b>
      </p>
      <form onSubmit={submit} className="form-grid">
        <label className="field">
          <span>{t('Paid by')}</span>
          <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {PAY_METHODS.map((m) => (
              <option key={m.key} value={m.key}>
                {t(m.label)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('Date paid')}</span>
          <input type="date" value={f.paid_on} max={todayISO()} onChange={(e) => setF({ ...f, paid_on: e.target.value })} required />
        </label>
        {f.method !== 'cash' && (
          <label className="field full">
            <span>{t('Transaction ID')}</span>
            <input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} dir="ltr" placeholder="e.g. 0123456789" />
          </label>
        )}
        {err && <p className="err full">{err}</p>}
        <div className="form-actions full">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Mark paid and make receipt')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AmountDialog({ fee, onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [amount, setAmount] = useState(String(fee.amount));
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (amount === '' || Number(amount) < 0) return;
    setBusy(true);
    try {
      await api.setFeeAmount(fee.id, Number(amount));
      toast(t('Fee changed to {amount}', { amount: formatPKR(amount) }));
      onSaved();
    } catch (e2) {
      toast(e2.message, 'bad');
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Change fee amount')} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <p className="muted">{t('{name}, {month} only. The student’s usual monthly fee does not change.', { name: fee.student.name, month: monthLabel(fee.month) })}</p>
        <label className="field">
          <span>{t('Amount (Rs)')}</span>
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} required />
        </label>
        <div className="form-actions">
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

function QR({ text, size = 104 }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { margin: 1, width: size * 2 }).then((url) => alive && setSrc(url));
    return () => {
      alive = false;
    };
  }, [text, size]);
  return src ? <img src={src} width={size} height={size} alt="QR code" /> : <span style={{ width: size, height: size, display: 'inline-block' }} />;
}

// Printable fee vouchers with a QR code (feature 19). The QR holds the voucher details,
// so the office can check a voucher by scanning it or by searching its number.
function Vouchers({ fees, onClose }) {
  const t = useT();
  return (
    <Modal title={fees.length === 1 ? t('Fee voucher') : t('Fee vouchers ({n})', { n: fees.length })} onClose={onClose} wide>
      <div id="print-area" className="vouchers">
        {fees.map((f) => {
          const no = voucherNo(f);
          return (
            <div key={f.id} className="voucher">
              <div className="receipt-head">
                <Logo size={32} />
                <div className="grow">
                  <b>{MADRASA_NAME}</b>
                  <small>{t('Fee voucher')}</small>
                </div>
                <QR text={`${MADRASA_NAME}\nFee voucher ${no}\n${f.student.name} s/o ${f.student.father_name}\n${monthLabel(f.month)}: Rs ${Number(f.amount)}`} />
              </div>
              <dl>
                <dt>{t('Voucher no.')}</dt>
                <dd className="mono">{no}</dd>
                <dt>{t('Student')}</dt>
                <dd>
                  {f.student.name} ({f.student.class})
                </dd>
                <dt>{t('Father’s name')}</dt>
                <dd>{f.student.father_name}</dd>
                <dt>{t('Month')}</dt>
                <dd>{monthLabel(f.month)}</dd>
                <dt>{t('Amount')}</dt>
                <dd className="amt">{formatPKR(f.amount)}</dd>
              </dl>
              <p className="hint">{t('Pay at the madrasa office. If you pay by JazzCash, Easypaisa, Raast or bank transfer, give the transaction ID to the office.')}</p>
            </div>
          );
        })}
      </div>
      <div className="form-actions">
        <button className="btn p sm" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> {t('Print')}
        </button>
      </div>
    </Modal>
  );
}

function FeeReceipt({ fee: f, onClose }) {
  const t = useT();
  return (
    <Modal title={t('Receipt {no}', { no: f.receipt_no })} onClose={onClose}>
      <div className="receipt" id="print-area">
        <div className="receipt-head">
          <Logo size={36} />
          <div>
            <b>{MADRASA_NAME}</b>
            <small>{t('Fee receipt')}</small>
          </div>
        </div>
        <dl>
          <dt>{t('Receipt no.')}</dt>
          <dd className="mono">{f.receipt_no}</dd>
          <dt>{t('Date paid')}</dt>
          <dd>{formatDate(f.paid_on)}</dd>
          <dt>{t('Student')}</dt>
          <dd>
            {f.student.name} ({f.student.class})
          </dd>
          <dt>{t('Month')}</dt>
          <dd>{monthLabel(f.month)}</dd>
          <dt>{t('Paid by')}</dt>
          <dd>
            {t(payMethodLabel(f.method))}
            {f.reference && <span dir="ltr"> ({f.reference})</span>}
          </dd>
          <dt>{t('Amount')}</dt>
          <dd className="amt">{formatPKR(f.amount)}</dd>
        </dl>
        <p className="urdu center">جزاک اللہ خیراً</p>
      </div>
      <div className="form-actions">
        <button className="btn s sm" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> {t('Print')}
        </button>
        <WhatsAppButton phone={f.student.guardian_whatsapp} text={feeReceiptMessage(f, f.student)} label="Send to parent" />
      </div>
    </Modal>
  );
}
