import { useState } from 'react';
import type { AuditEntry } from '@pulse/shared';
import { getJson } from '../../lib/api';
import { ACTION_LABEL, AuditTable, errorText, useFetch } from './common';

const PREFIXES = [
  { v: '', label: 'All actions' },
  { v: 'auth.', label: 'Sign-in and sign-out' },
  { v: 'user.', label: 'User changes' },
  { v: 'permission.', label: 'Permissions' },
  { v: 'executive_access.', label: 'Executive report access' },
  { v: 'session.', label: 'Sessions' },
  { v: 'admin.', label: 'Administrators' },
];

/** Read-only audit log (audit.view). There is no edit or delete anywhere in the app or API. */
export function AuditPage() {
  const [action, setAction] = useState('');
  const [outcome, setOutcome] = useState('');
  const qs = new URLSearchParams({
    limit: '50',
    ...(action ? { action } : {}),
    ...(outcome ? { outcome } : {}),
  });
  const { data, error, setData } = useFetch<{ entries: AuditEntry[]; nextBefore: string | null }>(
    `/api/admin/audit?${qs.toString()}`,
  );
  const [more, setMore] = useState<string | null>(null);
  const loadMore = async () => {
    if (!data?.nextBefore) return;
    try {
      qs.set('before', data.nextBefore);
      const next = await getJson<{ entries: AuditEntry[]; nextBefore: string | null }>(
        `/api/admin/audit?${qs.toString()}`,
      );
      setData({ entries: [...data.entries, ...next.entries], nextBefore: next.nextBefore });
    } catch (e) {
      setMore(errorText(e));
    }
  };
  return (
    <div className="fade-in" data-testid="audit-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">Administration</div>
          <h1>Audit log</h1>
          <div className="sub">
            Every sign-in and access change, newest first. Entries can’t be edited or deleted.
          </div>
        </div>
      </div>
      <div className="sec">
        <div className="sec-h">
          <select
            className="inp"
            style={{ width: 230 }}
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label="Filter by action"
          >
            {PREFIXES.map((p) => (
              <option key={p.v} value={p.v}>
                {p.label}
              </option>
            ))}
          </select>
          <select
            className="inp"
            style={{ width: 160 }}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            aria-label="Filter by outcome"
          >
            <option value="">Any outcome</option>
            <option value="success">Success</option>
            <option value="denied">Denied</option>
            <option value="failure">Failure</option>
          </select>
          <span className="tiny muted">{Object.keys(ACTION_LABEL).length} kinds of event are recorded.</span>
        </div>
        {error ? <div className="note warn">{error}</div> : null}
        {data ? <AuditTable entries={data.entries} /> : <div className="muted small">Loading…</div>}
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
