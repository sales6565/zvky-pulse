/**
 * Activity log (audit.view; Phase 6). Read-only: there is no edit or delete anywhere in the app or the API.
 * Filters run on the server (date range, who, action, entity type, resource, client, project, outcome) with keyset
 * pagination; values were sanitised when written (no tokens, secrets or workbook contents).
 */
import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AuditEntry } from '@pulse/shared';
import { useStudio } from '../../data/studio';
import { getJson } from '../../lib/api';
import { ACTION_LABEL, errorText, useFetch, when } from './common';

const PREFIXES = [
  { v: '', label: 'All actions' },
  { v: 'auth.', label: 'Sign-in and sign-out' },
  { v: 'user.', label: 'User changes' },
  { v: 'permission.', label: 'Permissions' },
  { v: 'executive_access.', label: 'Executive report access' },
  { v: 'session.', label: 'Sessions' },
  { v: 'admin.', label: 'Administrators' },
  { v: 'booking.', label: 'Bookings' },
  { v: 'booking.override', label: 'Conflict overrides' },
  { v: 'booking.map', label: 'Project mapping' },
  { v: 'leave.', label: 'Leave' },
  { v: 'holiday.', label: 'Holidays' },
  { v: 'resource.', label: 'Resources' },
  { v: 'client.', label: 'Clients' },
  { v: 'project.', label: 'Projects' },
  { v: 'list.', label: 'Skills and lists' },
  { v: 'setting.', label: 'Settings' },
  { v: 'mis.', label: 'MIS import and export' },
  { v: 'report.', label: 'Executive report use' },
];
const ENTITY_TYPES = [
  'user',
  'resource',
  'client',
  'project',
  'holiday',
  'import',
  'export',
  'report',
  'setting',
  'auth',
];

type Page = { entries: AuditEntry[]; nextBefore: string | null };

function pretty(v: unknown) {
  if (v === null || v === undefined) return '—';
  return JSON.stringify(v, null, 2);
}

/** One entry in full: before and after, reason, override details and the import it belongs to. */
function Detail({ e }: { e: AuditEntry }) {
  const nv = (e.newValue ?? {}) as Record<string, unknown>;
  const ov = (e.oldValue ?? {}) as Record<string, unknown>;
  const importId =
    e.entityType === 'import' ? e.entityId : typeof nv.importId === 'number' ? String(nv.importId) : null;
  return (
    <div className="audit-detail small" data-testid="audit-detail">
      <div
        className="grid-f"
        style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8, marginBottom: 8 }}
      >
        <div>
          <div className="tiny muted">When</div>
          {new Date(e.at).toLocaleString()}
        </div>
        <div>
          <div className="tiny muted">Who</div>
          {e.byName}
        </div>
        <div>
          <div className="tiny muted">Affected</div>
          {e.entityType ?? '—'} {e.entityId ?? ''} {e.target ? `· ${e.target}` : ''}
        </div>
        <div>
          <div className="tiny muted">Outcome</div>
          {e.outcome}
        </div>
      </div>
      {e.reason && (
        <div className="note" style={{ marginBottom: 8 }}>
          <b>Reason:</b> {e.reason}
        </div>
      )}
      {e.action === 'booking.override' && (
        <div className="note warn" style={{ marginBottom: 8 }}>
          <b>Conflict override.</b> The original conflict is under “Before”; the resulting allocation under
          “After”.
        </div>
      )}
      {importId && (
        <div style={{ marginBottom: 8 }}>
          Import reference: <Link to={`/import?history=${importId}`}>#{importId}</Link>
        </div>
      )}
      <div className="cols c2">
        <div>
          <div className="tiny muted">Before</div>
          <pre className="audit-json">{pretty(Object.keys(ov).length ? e.oldValue : null)}</pre>
        </div>
        <div>
          <div className="tiny muted">After</div>
          <pre className="audit-json">{pretty(Object.keys(nv).length ? e.newValue : null)}</pre>
        </div>
      </div>
    </div>
  );
}

const short = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = JSON.stringify(v);
  return s.length > 120 ? s.slice(0, 117) + '…' : s;
};

export function AuditPage() {
  const { data: studio } = useStudio();
  const [f, setF] = useState({
    action: '',
    outcome: '',
    from: '',
    to: '',
    userId: '',
    entityType: '',
    resource: '',
    client: '',
    project: '',
  });
  const [open, setOpen] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const qs = useMemo(
    () =>
      new URLSearchParams({
        limit: '50',
        ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)),
      }),
    [f],
  );
  const { data, error, setData } = useFetch<Page>(`/api/admin/audit?${qs.toString()}`);
  const actors = useFetch<{ actors: { id: number; name: string }[] }>('/api/admin/audit/actors');
  const [more, setMore] = useState<string | null>(null);
  const loadMore = async () => {
    if (!data?.nextBefore) return;
    try {
      const q = new URLSearchParams(qs);
      q.set('before', data.nextBefore);
      const next = await getJson<Page>(`/api/admin/audit?${q.toString()}`);
      setData({ entries: [...data.entries, ...next.entries], nextBefore: next.nextBefore });
    } catch (e) {
      setMore(errorText(e));
    }
  };
  const sel = (k: keyof typeof f, label: string, opts: { v: string; l: string }[], w = 180) => (
    <select
      className="inp"
      style={{ width: w }}
      value={f[k]}
      onChange={(e) => set(k, e.target.value)}
      aria-label={label}
    >
      {opts.map((o) => (
        <option key={o.v} value={o.v}>
          {o.l}
        </option>
      ))}
    </select>
  );
  const active = Object.values(f).some(Boolean);
  return (
    <div className="fade-in" data-testid="audit-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">Administration</div>
          <h1>Activity log</h1>
          <div className="sub">
            Every sign-in, access change, booking, import, export and setting change, newest first. Entries
            can’t be edited or deleted.
          </div>
        </div>
      </div>
      <div className="sec">
        <div className="filters" data-testid="audit-filters" style={{ flexWrap: 'wrap', gap: 8 }}>
          <label className="small">
            From{' '}
            <input type="date" className="inp" value={f.from} onChange={(e) => set('from', e.target.value)} />
          </label>
          <label className="small">
            To <input type="date" className="inp" value={f.to} onChange={(e) => set('to', e.target.value)} />
          </label>
          {sel('userId', 'Filter by person', [
            { v: '', l: 'Anyone' },
            ...(actors.data?.actors ?? []).map((a) => ({ v: String(a.id), l: a.name })),
          ])}
          {sel(
            'action',
            'Filter by action',
            PREFIXES.map((p) => ({ v: p.v, l: p.label })),
            210,
          )}
          {sel('entityType', 'Filter by entity type', [
            { v: '', l: 'Any entity' },
            ...ENTITY_TYPES.map((t) => ({ v: t, l: t[0]!.toUpperCase() + t.slice(1) })),
          ])}
          {sel('resource', 'Filter by resource', [
            { v: '', l: 'Any resource' },
            ...(studio?.resources ?? []).map((r) => ({ v: r.id, l: r.name })),
          ])}
          {sel('client', 'Filter by client', [
            { v: '', l: 'Any client' },
            ...(studio?.clients ?? []).map((c) => ({ v: c.id, l: c.name })),
          ])}
          {sel('project', 'Filter by project', [
            { v: '', l: 'Any project' },
            ...(studio?.projects ?? []).map((p) => ({ v: p.id, l: p.name })),
          ])}
          {sel(
            'outcome',
            'Filter by outcome',
            [
              { v: '', l: 'Any outcome' },
              { v: 'success', l: 'Success' },
              { v: 'denied', l: 'Denied' },
              { v: 'failure', l: 'Failure' },
            ],
            150,
          )}
          {active && (
            <button
              className="btn sm ghost"
              onClick={() =>
                setF({
                  action: '',
                  outcome: '',
                  from: '',
                  to: '',
                  userId: '',
                  entityType: '',
                  resource: '',
                  client: '',
                  project: '',
                })
              }
            >
              Clear filters
            </button>
          )}
        </div>
        {(f.client || f.project) && (!f.from || !f.to) && (
          <div className="note small" style={{ marginTop: 8 }}>
            Choose a date range (up to a year) to filter by client or project.
          </div>
        )}
        {error ? <div className="note warn">{error}</div> : null}
        {!data ? (
          <div className="muted small">Loading…</div>
        ) : !data.entries.length ? (
          <div className="empty">
            <b>No entries</b>Nothing matches these filters.
          </div>
        ) : (
          <div className="tw" tabIndex={0}>
            <table className="t" data-testid="audit-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What</th>
                  <th>Affected</th>
                  <th>Outcome</th>
                  <th>Before → after</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <Fragment key={e.id}>
                    <tr
                      className="click"
                      onClick={() => setOpen(open === e.id ? null : e.id)}
                      // Keyboard: Tab to the row, Enter or Space opens the details (aria-expanded is not valid
                      // on a table row, so the state is given in the title).
                      tabIndex={0}
                      onKeyDown={(k) => {
                        if (k.key === 'Enter' || k.key === ' ') {
                          k.preventDefault();
                          setOpen(open === e.id ? null : e.id);
                        }
                      }}
                      title={open === e.id ? 'Hide details' : 'Show details'}
                    >
                      <td className="small nowrap">{when(e.at)}</td>
                      <td className="small">{e.byName}</td>
                      <td className="small">
                        <b>{ACTION_LABEL[e.action] ?? e.action}</b>
                        <div className="tiny muted">{e.action}</div>
                        {e.reason ? <div className="tiny muted">{e.reason}</div> : null}
                      </td>
                      <td className="small">{e.target ?? e.entityId ?? '—'}</td>
                      <td>
                        <span
                          className={`status-pill ${e.outcome === 'success' ? 'active' : e.outcome === 'denied' ? 'disabled' : 'invited'}`}
                        >
                          {e.outcome}
                        </span>
                      </td>
                      <td>
                        <div className="audit-json">
                          {short(e.oldValue)}
                          {e.oldValue !== null && e.newValue !== null ? ' → ' : ''}
                          {short(e.newValue)}
                        </div>
                      </td>
                    </tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={6}>
                          <Detail e={e} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more ? <div className="note warn">{more}</div> : null}
        {data?.nextBefore ? (
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <button className="btn" onClick={() => void loadMore()}>
              Show older entries
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
