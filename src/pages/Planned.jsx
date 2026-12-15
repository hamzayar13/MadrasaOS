import { PageHead } from '../components/ui';
import { useT } from '../lib/i18n';

// What is deliberately not built, and why. Everything else from the plan is in the app.
const ITEMS = [
  {
    title: 'Online payment collection',
    text: 'Parents paying by JazzCash, Easypaisa or Raast inside the app needs a merchant account with a licensed payment provider and their API keys. Until then, staff record these payments with the transaction ID on the Fees page.',
  },
  {
    title: 'Emails from the app',
    text: 'The app sends no emails: no invitations and no password-reset links. The admin adds staff and sets their passwords on the Staff page, and tells each person their login.',
  },
  {
    title: 'Parent accounts',
    text: 'Parents use a private link for their child instead of an account and password. An admin can make a new link at any time, which stops the old one.',
  },
];

export default function Planned() {
  const t = useT();
  return (
    <>
      <PageHead title={t('Not built yet')} sub={t('What the app does not do yet, and what to use instead')} />
      <div className="planned">
        {ITEMS.map((p) => (
          <section key={p.title} className="card">
            <h2 className="card-title">{t(p.title)}</h2>
            <p className="muted">{t(p.text)}</p>
          </section>
        ))}
      </div>
    </>
  );
}
