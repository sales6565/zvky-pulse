import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_LABEL } from '@pulse/shared';
import { useAuth } from '../auth/AuthContext';
import { Icon } from '../icons';

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** Header user chip (prototype .who) with the profile menu: name, role, admin links, sign out. */
export function ProfileMenu() {
  const { me, can, logout, logoutEverywhere } = useAuth();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!me) return null;
  const close = () => setOpen(false);
  return (
    <>
      <button
        ref={btn}
        className="who"
        title="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="profile-button"
      >
        <span className="avatar" aria-hidden="true">
          {initials(me.user.name)}
        </span>
        <span className="wn small">
          {me.user.name.split(' ')[0]} · <span className="muted">{ROLE_LABEL[me.user.role]}</span>
        </span>
      </button>
      {open ? (
        <>
          <div className="pmenu-scrim" onClick={close} />
          <div className="pop pmenu" role="menu" aria-label="Account" data-testid="profile-menu">
            <div className="pm-h">
              <span className="avatar">{initials(me.user.name)}</span>
              <span>
                <b data-testid="profile-name">{me.user.name}</b>
                <span className="tiny muted">{me.user.email}</span>
                <div className="pm-tags">
                  <span className="tag" data-testid="profile-role">
                    {ROLE_LABEL[me.user.role]}
                  </span>
                  {me.executiveAccess ? <span className="tag">Executive reports</span> : null}
                </div>
              </span>
            </div>
            <Link role="menuitem" to="/settings" onClick={close} data-testid="menu-settings">
              <Icon name="set" /> Settings
            </Link>
            {can('users.manage') ? (
              <Link role="menuitem" to="/admin/users" onClick={close}>
                <Icon name="res" /> Users &amp; access
              </Link>
            ) : null}
            {can('audit.view') ? (
              <Link role="menuitem" to="/admin/audit" onClick={close}>
                <Icon name="log" /> Activity log
              </Link>
            ) : null}
            <hr />
            <button className="mi" role="menuitem" onClick={() => void logout()} data-testid="signout">
              <Icon name="lock" /> Sign out
            </button>
            <button
              className="mi"
              role="menuitem"
              onClick={() => void logoutEverywhere()}
              title="Ends your Pulse sessions on every device"
            >
              <Icon name="x" /> Sign out everywhere
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}
