import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABEL, ROLES, type AdminUserDetail, type AdminUserSummary, type Role } from '@pulse/shared';
import { Icon } from '../../icons';
import { api } from '../../lib/api';
import { errorText, StatusPill, useFetch, when } from './common';

/** Users & access: list of Pulse application users (not studio resources) and the invite form. */
export function UsersPage() {
  const { data, error, loading } = useFetch<{ users: AdminUserSummary[] }>('/api/admin/users');
  const [inviting, setInviting] = useState(false);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.users ?? []).filter(
      (u) =>
        !s ||
        u.name.toLowerCase().includes(s) ||
        u.email.includes(s) ||
        ROLE_LABEL[u.role].toLowerCase().includes(s),
    );
  }, [data, q]);

  return (
    <div className="fade-in" data-testid="users-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">Administration</div>
          <h1>Users &amp; access</h1>
          <div className="sub">
            People who can sign in to Pulse. Studio resources (artists) are managed separately and don’t need
            a login.
          </div>
        </div>
        <div className="acts">
          <button className="btn pri" onClick={() => setInviting(true)} data-testid="invite-open">
            <Icon name="plus" /> Invite user
          </button>
        </div>
      </div>
      {inviting ? <InviteDialog onClose={() => setInviting(false)} /> : null}
      <div className="sec">
        <div className="sec-h">
          <h2>Users</h2>
          <span className="count-pill">{data?.users.length ?? '…'}</span>
          <div className="acts">
            <input
              className="inp"
              style={{ width: 240 }}
              placeholder="Filter by name, email or role"
              aria-label="Filter users"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        {loading ? <div className="muted small">Loading users…</div> : null}
        {error ? <div className="note warn">{error}</div> : null}
        {data ? (
          <div className="tw" tabIndex={0}>
            <table className="t" data-testid="users-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Executive reports</th>
                  <th>Last sign-in</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id}>
                    <td className="name">
                      <Link to={`/admin/users/${u.id}`}>{u.name}</Link>
                      <div className="tiny muted" style={{ fontWeight: 400 }}>
                        {u.email}
                      </div>
                    </td>
                    <td>
                      <span className="tag">{ROLE_LABEL[u.role]}</span>
                    </td>
                    <td>
                      <StatusPill status={u.status} />
                    </td>
                    <td className="small">{u.executiveAccess ? 'Yes' : '—'}</td>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>
                      {when(u.lastLoginAt)}
                    </td>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>
                      {when(u.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const { user } = await api<{ user: AdminUserDetail }>('POST', '/api/admin/users', {
        email,
        name,
        role,
      });
      nav(`/admin/users/${user.id}`);
    } catch (x) {
      setErr(errorText(x));
      setBusy(false);
    }
  };
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-h"
        onSubmit={(e) => void submit(e)}
        data-testid="invite-dialog"
      >
        <div className="mh">
          <h2 id="invite-h">Invite a user</h2>
          <div className="small muted">
            They can sign in with this Google Workspace address once invited. No email is sent by Pulse — let
            them know.
          </div>
        </div>
        <div className="mb" style={{ display: 'grid', gap: 12 }}>
          <label className="f">
            Work email
            <input
              className="inp"
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="invite-email"
            />
          </label>
          <label className="f">
            Name
            <input
              className="inp"
              required
              maxLength={191}
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="invite-name"
            />
          </label>
          <label className="f">
            Role
            <select
              className="inp"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              data-testid="invite-role"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            <span className="hint">You can adjust permissions, project and team scope after inviting.</span>
          </label>
          {err ? (
            <div className="form-err" role="alert">
              {err}
            </div>
          ) : null}
        </div>
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn pri" disabled={busy} data-testid="invite-submit">
            {busy ? 'Inviting…' : 'Invite'}
          </button>
        </div>
      </form>
    </>
  );
}
