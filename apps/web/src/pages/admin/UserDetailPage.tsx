import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ROLE_LABEL,
  ROLES,
  type AdminUserDetail,
  type AuditEntry,
  type Permission,
  type ResourceScope,
  type Role,
  type ScopeOptions,
} from '@pulse/shared';
import { useAuth } from '../../auth/AuthContext';
import { api } from '../../lib/api';
import { AuditTable, errorText, StatusPill, useFetch, when } from './common';

interface Catalog {
  roles: { role: Role; label: string; defaults: Permission[]; defaultResourceScope: ResourceScope }[];
  permissions: { id: Permission; label: string; group: string; description: string; adminOnly: boolean }[];
}

type Tab = 'profile' | 'permissions' | 'projects' | 'teams' | 'activity';
const TABS: { key: Tab; label: string }[] = [
  { key: 'profile', label: 'Role & profile' },
  { key: 'permissions', label: 'Permissions' },
  { key: 'projects', label: 'Projects' },
  { key: 'teams', label: 'Teams' },
  { key: 'activity', label: 'Sessions & history' },
];

/** One Pulse user: role, permissions, scopes, executive access, status, sessions and history. */
export function UserDetailPage() {
  const id = Number(useParams().id);
  const { me, refresh } = useAuth();
  const { data, error, setData } = useFetch<{ user: AdminUserDetail }>(
    Number.isInteger(id) ? `/api/admin/users/${id}` : null,
  );
  const catalog = useFetch<Catalog>('/api/admin/permissions-catalog').data;
  const options = useFetch<ScopeOptions>('/api/admin/scope-options').data;
  const [tab, setTab] = useState<Tab>('profile');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; text: ReactNode; go: () => Promise<void> } | null>(
    null,
  );

  const user = data?.user;
  if (error) return <div className="note warn">{error}</div>;
  if (!user || !catalog || !options) return <div className="muted small">Loading…</div>;

  /** Runs a change, replaces the user with the server's answer and reports the outcome. */
  const run = async (path: string, method: 'POST' | 'PUT' | 'PATCH', body: object, ok: string) => {
    setMsg(null);
    try {
      const res = await api<{ user: AdminUserDetail }>(method, path, { version: user.version, ...body });
      setData({ user: res.user });
      setMsg({ ok: true, text: ok });
      if (user.id === me?.user.id) await refresh();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
  };
  const base = `/api/admin/users/${user.id}`;
  const self = user.id === me?.user.id;

  return (
    <div className="fade-in" data-testid="user-detail">
      <div className="page-h">
        <div>
          <div className="eyebrow">
            <Link to="/admin/users">Users &amp; access</Link>
          </div>
          <h1 data-testid="user-name">{user.name}</h1>
          <div className="sub">
            {user.email} · <span className="tag">{ROLE_LABEL[user.role]}</span>{' '}
            <StatusPill status={user.status} />
            {user.executiveAccess ? (
              <span className="tag" style={{ marginLeft: 6 }}>
                Executive reports
              </span>
            ) : null}
          </div>
        </div>
        <div className="acts">
          {user.status === 'disabled' ? (
            <button
              className="btn"
              onClick={() => void run(`${base}/activate`, 'POST', {}, 'User re-activated.')}
              data-testid="activate"
            >
              Activate
            </button>
          ) : (
            <button
              className="btn warn"
              disabled={self}
              title={self ? 'You can’t deactivate yourself.' : undefined}
              onClick={() =>
                setConfirm({
                  title: `Deactivate ${user.name}?`,
                  text: 'They are signed out everywhere at once and can’t sign in until re-activated. Their history is kept.',
                  go: () => run(`${base}/deactivate`, 'POST', {}, 'User deactivated and signed out.'),
                })
              }
              data-testid="deactivate"
            >
              Deactivate
            </button>
          )}
          <button
            className="btn"
            disabled={user.activeSessions === 0}
            onClick={() =>
              setConfirm({
                title: 'Sign this user out everywhere?',
                text: `Ends ${user.activeSessions} active session(s). They can sign in again.`,
                go: () => run(`${base}/revoke-sessions`, 'POST', {}, 'Sessions revoked.'),
              })
            }
            data-testid="revoke-sessions"
          >
            Revoke sessions ({user.activeSessions})
          </button>
        </div>
      </div>

      {msg ? (
        <div
          className={`note${msg.ok ? '' : ' warn'}`}
          role={msg.ok ? 'status' : 'alert'}
          style={{ marginBottom: 14 }}
          data-testid="detail-msg"
        >
          {msg.text}
        </div>
      ) : null}

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? 'on' : ''}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* key=version: a successful save re-initialises the forms from the server's answer. */}
      {tab === 'profile' ? (
        <ProfileTab
          key={user.version}
          user={user}
          options={options}
          catalog={catalog}
          onSave={(body, nominating) =>
            nominating
              ? setConfirm({
                  title: `Make ${user.name} a Super Administrator?`,
                  text: 'Super Administrators have every permission, including managing users, settings and the audit log.',
                  go: () => run(base, 'PATCH', body, 'Saved.'),
                })
              : void run(base, 'PATCH', body, 'Saved.')
          }
        />
      ) : null}
      {tab === 'permissions' ? (
        <PermissionsTab
          key={user.version}
          user={user}
          catalog={catalog}
          onSave={(grants, denies) =>
            void run(`${base}/permissions`, 'PUT', { grants, denies }, 'Permissions saved.')
          }
          onExec={(access) =>
            void run(
              `${base}/executive-access`,
              'PUT',
              { access },
              access ? 'Executive report access granted.' : 'Executive report access removed.',
            )
          }
        />
      ) : null}
      {tab === 'projects' ? (
        <ProjectsTab
          key={user.version}
          user={user}
          options={options}
          onSave={(projectIds) =>
            void run(`${base}/project-scopes`, 'PUT', { projectIds }, 'Project scope saved.')
          }
        />
      ) : null}
      {tab === 'teams' ? (
        <TeamsTab
          key={user.version}
          user={user}
          options={options}
          onSave={(teams) => void run(`${base}/team-scopes`, 'PUT', { teams }, 'Team scope saved.')}
        />
      ) : null}
      {tab === 'activity' ? <ActivityTab user={user} /> : null}

      {confirm ? <Confirm {...confirm} onClose={() => setConfirm(null)} /> : null}
    </div>
  );
}

function Confirm({
  title,
  text,
  go,
  onClose,
}: {
  title: string;
  text: ReactNode;
  go: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cf-h"
        data-testid="confirm"
      >
        <div className="mh">
          <h2 id="cf-h">{title}</h2>
        </div>
        <div className="mb">
          <p className="muted">{text}</p>
        </div>
        <div className="mf">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn pri"
            autoFocus
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void go().finally(onClose);
            }}
            data-testid="confirm-ok"
          >
            Confirm
          </button>
        </div>
      </div>
    </>
  );
}

function ProfileTab({
  user,
  options,
  catalog,
  onSave,
}: {
  user: AdminUserDetail;
  options: ScopeOptions;
  catalog: Catalog;
  onSave: (body: object, nominatingAdmin: boolean) => void;
}) {
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [resourceId, setResourceId] = useState(user.resourceId ?? '');
  const [scope, setScope] = useState<'' | ResourceScope>(user.resourceScope ?? '');
  const roleDefault = catalog.roles.find((r) => r.role === role)?.defaultResourceScope ?? 'all';
  const dirty =
    name !== user.name ||
    role !== user.role ||
    resourceId !== (user.resourceId ?? '') ||
    scope !== (user.resourceScope ?? '');
  return (
    <div className="sec">
      <div
        className="cols c2"
        style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))' }}
      >
        <label className="f">
          Name
          <input className="inp" value={name} maxLength={191} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="f">
          Role
          <select
            className="inp"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            data-testid="role-select"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <span className="hint">The role sets default permissions; adjust them in the Permissions tab.</span>
        </label>
        <label className="f">
          Linked resource record (optional)
          <select className="inp" value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
            <option value="">— None —</option>
            {options.resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.dept ? ` · ${r.dept}` : ''}
              </option>
            ))}
          </select>
          <span className="hint">
            Only if this user is also a studio resource (for example a lead who is booked).
          </span>
        </label>
        <label className="f">
          Resource scope
          <select
            className="inp"
            value={scope}
            onChange={(e) => setScope(e.target.value as '' | ResourceScope)}
          >
            <option value="">Role default ({roleDefault === 'all' ? 'all resources' : 'their teams'})</option>
            <option value="all">All resources</option>
            <option value="teams">Only their teams</option>
          </select>
          <span className="hint">
            Which people this user may book or edit. Everyone with “View studio data” can still see the
            studio.
          </span>
        </label>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button
          className="btn pri"
          disabled={!dirty || !name.trim()}
          onClick={() =>
            onSave(
              {
                ...(name !== user.name ? { name } : {}),
                ...(role !== user.role ? { role } : {}),
                ...(resourceId !== (user.resourceId ?? '') ? { resourceId: resourceId || null } : {}),
                ...(scope !== (user.resourceScope ?? '') ? { resourceScope: scope || null } : {}),
              },
              role === 'admin' && user.role !== 'admin',
            )
          }
          data-testid="profile-save"
        >
          Save
        </button>
      </div>
    </div>
  );
}

type Choice = 'default' | 'grant' | 'deny';

function PermissionsTab({
  user,
  catalog,
  onSave,
  onExec,
}: {
  user: AdminUserDetail;
  catalog: Catalog;
  onSave: (grants: Permission[], denies: Permission[]) => void;
  onExec: (access: boolean) => void;
}) {
  const defaults = new Set(catalog.roles.find((r) => r.role === user.role)?.defaults ?? []);
  const [choice, setChoice] = useState<Record<Permission, Choice>>(
    () =>
      Object.fromEntries(
        catalog.permissions.map((p) => [
          p.id,
          user.grants.includes(p.id) ? 'grant' : user.denies.includes(p.id) ? 'deny' : 'default',
        ]),
      ) as Record<Permission, Choice>,
  );
  const isAdmin = user.role === 'admin';
  const groups = [...new Set(catalog.permissions.map((p) => p.group))];
  const grants = catalog.permissions.filter((p) => choice[p.id] === 'grant').map((p) => p.id);
  const denies = catalog.permissions.filter((p) => choice[p.id] === 'deny').map((p) => p.id);
  const same = (a: Permission[], b: Permission[]) => a.length === b.length && a.every((x) => b.includes(x));
  const dirty = !same(grants, user.grants) || !same(denies, user.denies);
  return (
    <>
      <div className="sec">
        <div className="sec-h">
          <h2>Executive reports</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span className="small muted" style={{ flex: 1, minWidth: 240 }}>
            Access to executive reports is granted separately from the role (Management included).
          </span>
          <span className="tag" data-testid="exec-state">
            {user.executiveAccess ? 'Has access' : 'No access'}
          </span>
          <button className="btn sm" onClick={() => onExec(!user.executiveAccess)} data-testid="exec-toggle">
            {user.executiveAccess ? 'Remove access' : 'Grant access'}
          </button>
        </div>
      </div>
      <div className="sec">
        <div className="sec-h">
          <h2>Permissions</h2>
          <span className="small muted">
            Defaults come from the role ({ROLE_LABEL[user.role]}). Grant adds a permission; Withhold removes
            one.
          </span>
        </div>
        {isAdmin ? (
          <div className="note">
            Super Administrators always hold every permission; individual changes don’t apply.
          </div>
        ) : null}
        {groups.map((g) => (
          <div key={g} style={{ marginTop: 12 }}>
            <div
              className="tiny muted"
              style={{ fontWeight: 600, textTransform: 'uppercase', marginBottom: 6 }}
            >
              {g}
            </div>
            <div className="perm-grid">
              {catalog.permissions
                .filter((p) => p.group === g)
                .map((p) => {
                  const on =
                    isAdmin || choice[p.id] === 'grant' || (choice[p.id] === 'default' && defaults.has(p.id));
                  return (
                    <div
                      key={p.id}
                      className={`perm${choice[p.id] === 'default' ? ' def' : ''}`}
                      data-testid={`perm-${p.id}`}
                    >
                      <span className="pl">
                        {on ? '✓' : '–'} {p.label}
                      </span>
                      <select
                        className="inp"
                        aria-label={`${p.label} setting`}
                        value={choice[p.id]}
                        disabled={isAdmin || p.adminOnly}
                        onChange={(e) => setChoice({ ...choice, [p.id]: e.target.value as Choice })}
                      >
                        <option value="default">Role default ({defaults.has(p.id) ? 'on' : 'off'})</option>
                        <option value="grant">Grant</option>
                        <option value="deny">Withhold</option>
                      </select>
                      <span className="pd">{p.description}</span>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button
            className="btn pri"
            disabled={isAdmin || !dirty}
            onClick={() => onSave(grants, denies)}
            data-testid="perm-save"
          >
            Save permissions
          </button>
        </div>
      </div>
    </>
  );
}

function ChipPicker({
  items,
  selected,
  onToggle,
  testid,
}: {
  items: { id: string; label: string; sub?: string }[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  testid: string;
}) {
  if (!items.length)
    return (
      <div className="empty">
        <b>Nothing to choose yet</b>
        <div className="small">These lists fill in when projects and resources are added (Phase 3).</div>
      </div>
    );
  return (
    <div className="chipset" data-testid={testid}>
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          className={`chip${selected.has(i.id) ? ' on' : ''}`}
          aria-pressed={selected.has(i.id)}
          onClick={() => onToggle(i.id)}
          title={i.sub}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

const toggle = (s: Set<string>, id: string) => {
  const n = new Set(s);
  if (n.has(id)) n.delete(id);
  else n.add(id);
  return n;
};

function ProjectsTab({
  user,
  options,
  onSave,
}: {
  user: AdminUserDetail;
  options: ScopeOptions;
  onSave: (ids: string[]) => void;
}) {
  const [sel, setSel] = useState(new Set(user.projectIds));
  const linked = options.projects.filter((p) => user.linkedProjectIds.includes(p.id));
  const dirty = sel.size !== user.projectIds.length || user.projectIds.some((p) => !sel.has(p));
  return (
    <div className="sec">
      <div className="sec-h">
        <h2>Authorised projects</h2>
        <span className="small muted">
          Producers and leads may book only on these projects (plus projects they own).
        </span>
      </div>
      <ChipPicker
        testid="project-chips"
        items={options.projects.map((p) => ({ id: p.id, label: `${p.client} · ${p.name}`, sub: p.status }))}
        selected={sel}
        onToggle={(id) => setSel(toggle(sel, id))}
      />
      {linked.length ? (
        <div className="small muted" style={{ marginTop: 12 }}>
          Also authorised as producer or lead on the project:{' '}
          {linked.map((p) => `${p.client} · ${p.name}`).join(', ')}
        </div>
      ) : null}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button
          className="btn pri"
          disabled={!dirty}
          onClick={() => onSave([...sel])}
          data-testid="projects-save"
        >
          Save projects
        </button>
      </div>
    </div>
  );
}

function TeamsTab({
  user,
  options,
  onSave,
}: {
  user: AdminUserDetail;
  options: ScopeOptions;
  onSave: (teams: string[]) => void;
}) {
  const [sel, setSel] = useState(new Set(user.teams));
  const dirty = sel.size !== user.teams.length || user.teams.some((t) => !sel.has(t));
  return (
    <div className="sec">
      <div className="sec-h">
        <h2>Authorised teams</h2>
        <span className="small muted">
          Used when the resource scope is “Only their teams” (the default for leads). A team is a resource
          department.
        </span>
      </div>
      <ChipPicker
        testid="team-chips"
        items={options.teams.map((t) => ({ id: t, label: t }))}
        selected={sel}
        onToggle={(id) => setSel(toggle(sel, id))}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button
          className="btn pri"
          disabled={!dirty}
          onClick={() => onSave([...sel])}
          data-testid="teams-save"
        >
          Save teams
        </button>
      </div>
    </div>
  );
}

function ActivityTab({ user }: { user: AdminUserDetail }) {
  const { data, error } = useFetch<{ entries: AuditEntry[] }>(
    `/api/admin/users/${user.id}/history?v=${user.version}`,
  );
  return (
    <>
      <div className="sec">
        <div className="stat-row" style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
          <Kv k="Last sign-in" v={when(user.lastLoginAt)} />
          <Kv k="Active sessions" v={String(user.activeSessions)} />
          <Kv k="Added" v={when(user.createdAt)} />
          <Kv k="Last changed" v={when(user.updatedAt)} />
        </div>
      </div>
      <div className="sec">
        <div className="sec-h">
          <h2>History</h2>
          <span className="small muted">Changes to this account and its sign-ins. Read-only.</span>
        </div>
        {error ? <div className="note warn">{error}</div> : null}
        {data ? <AuditTable entries={data.entries} showTarget={false} /> : null}
      </div>
    </>
  );
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div className="tiny muted">{k}</div>
      <div style={{ fontWeight: 600 }}>{v}</div>
    </div>
  );
}
