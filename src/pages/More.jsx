import { Link } from 'react-router-dom';
import { useAuth } from '../App';
import { MOBILE_MAIN, navFor } from '../lib/nav';
import { Icon, PageHead } from '../components/ui';
import { useT } from '../lib/i18n';

// Phones: the pages that don't fit in the bottom bar.
export default function More() {
  const t = useT();
  const { session } = useAuth();
  const items = navFor(session.user.role).slice(MOBILE_MAIN);
  return (
    <>
      <PageHead title={t('More')} />
      <ul className="list">
        {items.map((n) => (
          <li key={n.to}>
            <Link to={n.to} className="row-card more-link">
              <Icon name={n.icon} /> <span className="grow">{t(n.label)}</span> ›
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
