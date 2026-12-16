import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from '../icons';
import { NAV, NAV_OF } from '../nav';
import { HealthBadge } from './HealthBadge';

export function Nav() {
  const first = useLocation().pathname.split('/').filter(Boolean)[0] ?? 'dashboard';
  const active = NAV_OF[first] ?? first;
  return (
    <nav className="nav" id="nav" aria-label="Main">
      {NAV.map((n) => (
        <NavLink
          key={n.key}
          to={`/${n.key}`}
          className={active === n.key ? 'on' : ''}
          aria-current={active === n.key ? 'page' : undefined}
        >
          <Icon name={n.icon} />
          <span>{n.label}</span>
        </NavLink>
      ))}
      <HealthBadge />
    </nav>
  );
}
