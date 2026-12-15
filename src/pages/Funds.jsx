import { useState } from 'react';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { FUNDS, MADRASA_NAME, can, cx, downloadCSV, formatDate, formatPKR, fundLabel, isValidPkMobile, todayISO } from '../lib/utils';
import { receiptMessage } from '../lib/messages';
import { useT } from '../lib/i18n';
import { Empty, Icon, Loading, Logo, Modal, PageHead, useLoad, useToast } from '../components/ui';
import { WhatsAppButton } from '../components/MessageWriter';

export default function Funds() {
  const t = useT();
  const { session } = useAuth();
  const canVoid = can(session.user.role, 'voidRecords');
  const [tab, setTab] = useState('overview');
  const [adding, setAdding] = useState(null); // 'donation' | 'expense'
  const [receipt, setReceipt] = useState(null);
  const [voiding, setVoiding] = useState(null); // { kind, record }
  const { data, error, reload } = useLoad(async () => {
    const [balances, donations, expenses, voids] = await Promise.all([api.fundBalances(), api.listDonations(), api.listExpenses(), api.listVoids()]);
    return { balances, donations, expenses, voids };
  });

  if (!data) return <Loading error={error} />;
  const { balances, donations, expenses, voids } = data;
  const voidOf = (kind, id) => voids.find((v) => v.kind === kind && v.record_id === id);
  const liveExpenses = expenses.filter((e) => !voidOf('expense', e.id));

  function exportCSV() {
    const rows = [
      ...donations.map((d) => ({ type: 'Donation', ...d, detail: d.donor_name, v: voidOf('donation', d.id) })),
      ...expenses.map((e) => ({ type: 'Expense', ...e, detail: e.purpose, v: voidOf('expense', e.id) })),
    ].sort((a, b) => (a.date < b.date ? -1 : 1));
    downloadCSV(`funds-${todayISO()}.csv`, rows, [
      { label: 'Date', value: 'date' },
      { label: 'Type', value: 'type' },
      { label: 'Fund', value: (r) => fundLabel(r.fund) },
      { label: 'Amount', value: (r) => Number(r.amount) },
      { label: 'Donor / purpose', value: 'detail' },
      { label: 'Receipt', value: (r) => r.receipt_no || '' },
      { label: 'Void', value: (r) => (r.v ? `Void: ${r.v.reason}` : '') },
    ]);
  }

  return (
    <>
      <PageHead title={t('Funds')} sub={t('Zakat, Lillah, Sadaqah and General are kept separate')}>
        <button className="btn s" onClick={exportCSV}>
          <Icon name="download" size={18} /> {t('Export CSV')}
        </button>
        <button className="btn p" onClick={() => setAdding('donation')}>
          <Icon name="plus" size={18} /> {t('Donation')}
        </button>
        <button className="btn s" onClick={() => setAdding('expense')}>
          <Icon name="plus" size={18} /> {t('Expense')}
        </button>
      </PageHead>

      <div className="funds four">
        {balances.map((b) => {
          const f = FUNDS.find((x) => x.key === b.fund);
          return (
            <div key={b.fund} className="fund">
              <small>
                {t(f.label)} <span className="urdu">{f.ur}</span>
              </small>
              <b>{formatPKR(b.balance)}</b>
              <span className="muted">{t('available')}</span>
            </div>
          );
        })}
      </div>

      <div className="tabs" role="tablist">
        {[
          ['overview', t('Where it was spent')],
          ['donations', t('Donations ({n})', { n: donations.length })],
          ['expenses', t('Expenses ({n})', { n: expenses.length })],
        ].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Report balances={balances} expenses={liveExpenses} />}
      {tab === 'donations' && <Donations donations={donations} voidOf={voidOf} canVoid={canVoid} onReceipt={setReceipt} onVoid={(d) => setVoiding({ kind: 'donation', record: d })} />}
      {tab === 'expenses' && <Expenses expenses={expenses} voidOf={voidOf} canVoid={canVoid} onVoid={(e) => setVoiding({ kind: 'expense', record: e })} />}
      {voids.length > 0 && <p className="hint">{t('Void records are kept for the audit trail but do not count in balances.')}</p>}

      {adding === 'donation' && (
        <DonationForm
          onClose={() => setAdding(null)}
          onSaved={(d) => {
            setAdding(null);
            reload();
            setReceipt(d);
          }}
        />
      )}
      {adding === 'expense' && (
        <ExpenseForm
          balances={balances}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            setTab('expenses');
            reload();
          }}
        />
      )}
      {receipt && <Receipt donation={receipt} voided={voidOf('donation', receipt.id)} onClose={() => setReceipt(null)} />}
      {voiding && (
        <VoidDialog
          {...voiding}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function Report({ balances, expenses }) {
  const t = useT();
  return (
    <div className="report-grid">
      {balances.map((b) => {
        const items = expenses.filter((e) => e.fund === b.fund);
        const pct = Math.round((b.spent / (b.received || 1)) * 100);
        return (
          <section key={b.fund} className="card">
            <h2 className="card-title">{t(fundLabel(b.fund))}</h2>
            <div className="mini-stats">
              <span>
                {t('Received')} <b>{formatPKR(b.received)}</b>
              </span>
              <span>
                {t('Spent')} <b>{formatPKR(b.spent)}</b>
              </span>
              <span>
                {t('Balance')} <b>{formatPKR(b.balance)}</b>
              </span>
            </div>
            <div className="meter" role="img" aria-label={t('{n}% spent', { n: pct })}>
              <i style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
            {items.length === 0 ? (
              <p className="muted">{t('Nothing spent from this fund yet.')}</p>
            ) : (
              <ul className="ledger">
                {items.map((e) => (
                  <li key={e.id}>
                    <span>
                      {e.purpose}
                      <small>{formatDate(e.date)}</small>
                    </span>
                    <b>{formatPKR(e.amount)}</b>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function VoidTag({ v }) {
  const t = useT();
  return (
    <small className="block void-reason">
      {t('Void')}: {v.reason}
    </small>
  );
}

function Donations({ donations, voidOf, canVoid, onReceipt, onVoid }) {
  const t = useT();
  if (!donations.length) return <Empty>{t('No donations yet.')}</Empty>;
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{t('Receipt')}</th>
            <th>{t('Date')}</th>
            <th>{t('Donor')}</th>
            <th>{t('Fund')}</th>
            <th className="num">{t('Amount')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {donations.map((d) => {
            const v = voidOf('donation', d.id);
            return (
              <tr key={d.id} className={cx(v && 'voided')}>
                <td className="nowrap mono">{d.receipt_no}</td>
                <td className="nowrap">{formatDate(d.date)}</td>
                <td>
                  {d.donor_name === 'Anonymous' ? t('Anonymous') : d.donor_name}
                  {d.phone && (
                    <small className="block muted" dir="ltr">
                      {d.phone}
                    </small>
                  )}
                  {v && <VoidTag v={v} />}
                </td>
                <td>
                  <span className="tag">{t(fundLabel(d.fund))}</span>
                </td>
                <td className="num amount">{formatPKR(d.amount)}</td>
                <td className="nowrap">
                  <button className="icon-btn" onClick={() => onReceipt(d)} aria-label={t('Receipt {no}', { no: d.receipt_no })} title={t('Receipt')}>
                    <Icon name="receipt" size={18} />
                  </button>{' '}
                  {canVoid && !v && (
                    <button className="icon-btn" onClick={() => onVoid(d)} aria-label={t('Void receipt {no}', { no: d.receipt_no })} title={t('Void')}>
                      <Icon name="close" size={18} />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Expenses({ expenses, voidOf, canVoid, onVoid }) {
  const t = useT();
  if (!expenses.length) return <Empty>{t('No expenses yet.')}</Empty>;
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{t('Date')}</th>
            <th>{t('Fund')}</th>
            <th>{t('Purpose')}</th>
            <th className="num">{t('Amount')}</th>
            {canVoid && <th />}
          </tr>
        </thead>
        <tbody>
          {expenses.map((e) => {
            const v = voidOf('expense', e.id);
            return (
              <tr key={e.id} className={cx(v && 'voided')}>
                <td className="nowrap">{formatDate(e.date)}</td>
                <td>
                  <span className="tag">{t(fundLabel(e.fund))}</span>
                </td>
                <td>
                  {e.purpose}
                  {v && <VoidTag v={v} />}
                </td>
                <td className="num amount">{formatPKR(e.amount)}</td>
                {canVoid && (
                  <td>
                    {!v && (
                      <button className="icon-btn" onClick={() => onVoid(e)} aria-label={t('Void expense {purpose}', { purpose: e.purpose })} title={t('Void')}>
                        <Icon name="close" size={18} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Records are never edited or deleted. A mistake is voided with a reason, and stays visible.
function VoidDialog({ kind, record, onClose, onDone }) {
  const t = useT();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!reason.trim()) return setErr(t('Write why this record is being voided.'));
    setBusy(true);
    try {
      await api.voidRecord(kind, record.id, reason);
      toast(t('Record voided'));
      onDone();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={kind === 'donation' ? t('Void donation {no}', { no: record.receipt_no }) : t('Void expense')} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <p>
          <b>{formatPKR(record.amount)}</b>, {t(fundLabel(record.fund))}, {formatDate(record.date)}
          {kind === 'expense' ? `: ${record.purpose}` : `: ${record.donor_name}`}
        </p>
        <p className="muted">{t('The record stays in the list, marked void with your reason, and stops counting in the fund balance. This cannot be undone.')}</p>
        <label className="field">
          <span>{t('Reason')}</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('e.g. Entered twice')} required />
        </label>
        {err && (
          <div className="note err-note" role="alert">
            <Icon name="alert" size={18} /> {err}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Void record')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FundSelect({ value, onChange, balances }) {
  const t = useT();
  return (
    <label className="field">
      <span>{t('Fund')}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} required>
        {FUNDS.map((f) => (
          <option key={f.key} value={f.key}>
            {t(f.label)}
            {balances ? ` (${t('available {amount}', { amount: formatPKR(balances.find((b) => b.fund === f.key).balance) })})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

function DonationForm({ onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ donor_name: '', phone: '', fund: 'general', amount: '', date: todayISO() });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0'));
    if (f.phone && !isValidPkMobile(f.phone)) return setErr(t('Phone should be a Pakistani mobile number, e.g. 0300-1234567'));
    setBusy(true);
    try {
      const d = await api.addDonation({ ...f, donor_name: f.donor_name.trim() || 'Anonymous', phone: f.phone.trim(), amount: Number(f.amount) });
      toast(t('Donation saved. Receipt {no}', { no: d.receipt_no }));
      onSaved(d);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Record a donation')} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        <label className="field">
          <span>{t('Donor name')}</span>
          <input value={f.donor_name} onChange={(e) => setF({ ...f, donor_name: e.target.value })} placeholder={t('Leave empty for Anonymous')} />
        </label>
        <label className="field">
          <span>{t('Phone (optional)')}</span>
          <input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="0300-1234567" dir="ltr" />
        </label>
        <FundSelect value={f.fund} onChange={(fund) => setF({ ...f, fund })} />
        <label className="field">
          <span>{t('Amount (Rs)')}</span>
          <input inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d]/g, '') })} required />
        </label>
        <label className="field">
          <span>{t('Date')}</span>
          <input type="date" value={f.date} max={todayISO()} onChange={(e) => setF({ ...f, date: e.target.value })} required />
        </label>
        {err && <p className="err full">{err}</p>}
        <p className="hint full">{t('Which fund a donation belongs to (for example, whether it counts as Zakat) is for your scholar to decide. The app only keeps the record.')}</p>
        <div className="form-actions full">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Save and make receipt')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ExpenseForm({ balances, onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ fund: 'general', amount: '', purpose: '', date: todayISO() });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const available = balances.find((b) => b.fund === f.fund).balance;
  const over = Number(f.amount) > available;

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0'));
    if (!f.purpose.trim()) return setErr(t('Write what the money was spent on'));
    // The database checks this again, so the rule holds even if this screen is bypassed.
    if (over) return setErr(t('Not enough balance in this fund.'));
    setBusy(true);
    try {
      await api.addExpense({ ...f, purpose: f.purpose.trim(), amount: Number(f.amount) });
      toast(t('Expense saved'));
      onSaved();
    } catch (e2) {
      setErr(t(e2.message));
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Record an expense')} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        <FundSelect value={f.fund} onChange={(fund) => setF({ ...f, fund })} balances={balances} />
        <div className="field">
          <label htmlFor="exp-amount">{t('Amount (Rs)')}</label>
          <input id="exp-amount" inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d]/g, '') })} aria-invalid={over} aria-describedby="exp-available" required />
          <em id="exp-available" className={over ? 'err' : 'hint'}>
            {t('Available in {fund}: {amount}', { fund: t(fundLabel(f.fund)), amount: formatPKR(available) })}
          </em>
        </div>
        <label className="field full">
          <span>{t('Purpose')}</span>
          <input value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder={t('e.g. Electricity bill')} required />
        </label>
        <label className="field">
          <span>{t('Date')}</span>
          <input type="date" value={f.date} max={todayISO()} onChange={(e) => setF({ ...f, date: e.target.value })} required />
        </label>
        {err && (
          <div className="note err-note full" role="alert">
            <Icon name="alert" size={18} /> {err}
          </div>
        )}
        <div className="form-actions full">
          <button type="button" className="btn s" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn p" disabled={busy}>
            {busy ? t('Saving…') : t('Save expense')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Receipt({ donation: d, voided, onClose }) {
  const t = useT();
  return (
    <Modal title={t('Receipt {no}', { no: d.receipt_no })} onClose={onClose}>
      <div className="receipt" id="print-area">
        {voided && (
          <p className="note err-note">
            {t('Void')}: {voided.reason}
          </p>
        )}
        <div className="receipt-head">
          <Logo size={40} />
          <div>
            <b>{MADRASA_NAME}</b>
            <small>{isDemo ? t('Donation receipt (sample data)') : t('Donation receipt')}</small>
          </div>
        </div>
        <dl>
          <dt>{t('Receipt no.')}</dt>
          <dd className="mono">{d.receipt_no}</dd>
          <dt>{t('Date')}</dt>
          <dd>{formatDate(d.date)}</dd>
          <dt>{t('Received from')}</dt>
          <dd>{d.donor_name === 'Anonymous' ? t('Anonymous') : d.donor_name}</dd>
          {d.phone && (
            <>
              <dt>{t('Phone')}</dt>
              <dd dir="ltr">{d.phone}</dd>
            </>
          )}
          <dt>{t('Fund')}</dt>
          <dd>{t(fundLabel(d.fund))}</dd>
          <dt>{t('Amount')}</dt>
          <dd className="amt">{formatPKR(d.amount)}</dd>
        </dl>
        <p className="urdu center">جزاک اللہ خیراً</p>
      </div>
      <div className="form-actions">
        <button className="btn s sm" onClick={() => window.print()}>
          <Icon name="printer" size={16} /> {t('Print')}
        </button>
        {d.phone && !voided && <WhatsAppButton phone={d.phone} text={receiptMessage(d)} label="Send to donor" />}
      </div>
    </Modal>
  );
}
