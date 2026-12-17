import { useCallback, useEffect, useState } from 'react';
import { USER_STATUS_LABEL, type AuditEntry, type UserStatus } from '@pulse/shared';
import { ApiError, getJson } from '../../lib/api';

/** Small fetch hook: data, error, loading and a reload function. */
export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    const ac = new AbortController();
    getJson<T>(path, ac.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => ac.abort();
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading: !data && !error, reload, setData };
}

export const errorText = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.';

export const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export function StatusPill({ status }: { status: UserStatus }) {
  return <span className={`status-pill ${status}`}>{USER_STATUS_LABEL[status]}</span>;
}

/** Human labels for audit actions (falls back to the raw action id). */
export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Sign-in',
  'auth.logout': 'Signed out',
  'admin.bootstrap': 'First administrator set up',
  'admin.recovery': 'Administrator recovery (server console)',
  'admin.nominated': 'Made a Super Administrator',
  'user.created': 'User invited',
  'user.updated': 'User details changed',
  'user.role_changed': 'Role changed',
  'user.activated': 'User activated',
  'user.activated_on_first_sign_in': 'First sign-in (invitation accepted)',
  'user.deactivated': 'User deactivated',
  'user.resource_scope_changed': 'Resource scope changed',
  'permission.granted': 'Permission granted',
  'permission.revoked': 'Permission grant removed',
  'permission.denied': 'Permission withheld',
  'permission.deny_removed': 'Permission restriction removed',
  'user.project_scope_changed': 'Project scope changed',
  'user.team_scope_changed': 'Team scope changed',
  'executive_access.granted': 'Executive report access granted',
  'executive_access.revoked': 'Executive report access removed',
  'session.revoked': 'Sessions revoked',
  'resource.create': 'Resource added',
  'resource.update': 'Resource details changed',
  'resource.mark_left': 'Marked as left',
  'resource.reactivate': 'Reactivated',
  'client.create': 'Client created',
  'client.update': 'Client changed',
  'client.archive': 'Client archived',
  'client.unarchive': 'Client restored',
  'project.create': 'Project created',
  'project.update': 'Project changed',
  'project.close': 'Project closed',
  'project.archive': 'Project archived',
  'project.reopen': 'Project reopened',
  'booking.create': 'Booked',
  'booking.update': 'Booking changed',
  'booking.cancel': 'Booking cancelled',
  'booking.reassign': 'Booking moved to another person',
  'booking.map': 'Assigned to project',
  'booking.day_status': 'Day status set',
  'booking.override': 'Conflict override',
  'list.add': 'List item added',
  'list.rename': 'List item renamed',
  'list.remove': 'List item removed',
  'list.move': 'List reordered',
  'holiday.create': 'Holiday added',
  'holiday.update': 'Holiday changed',
  'holiday.delete': 'Holiday removed',
  'leave.create': 'Leave added',
  'leave.update': 'Leave changed',
  'leave.cancel': 'Leave cancelled',
  'leave.import': 'Leave tracker imported',
  'leave.import.preview': 'Leave tracker previewed',
  'leave.import.apply': 'Leave tracker applied',
  'setting.update': 'Setting changed',
  'mis.import.preview': 'MIS files previewed',
  'mis.import.apply': 'MIS import applied',
  'mis.import.discard': 'MIS preview discarded',
  'mis.export': 'Exported for MIS',
  'mis.format.learn': 'MIS format learned',
  'mis.format.reset': 'MIS format reset',
  'report.executive': 'Executive report',
  'report.executive.export': 'Executive report exported',
};

const short = (v: unknown) =>
  v === null || v === undefined ? '' : JSON.stringify(v).replace(/,"/g, ', "').replace(/":/g, '": ');

export function AuditTable({ entries, showTarget = true }: { entries: AuditEntry[]; showTarget?: boolean }) {
  if (!entries.length)
    return (
      <div className="empty">
        <b>No entries</b>
      </div>
    );
  return (
    <div className="tw" tabIndex={0}>
      <table className="t" data-testid="audit-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
            {showTarget ? <th>Affected</th> : null}
            <th>Outcome</th>
            <th>Before → after</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="small" style={{ whiteSpace: 'nowrap' }}>
                {when(e.at)}
              </td>
              <td className="small">{e.byName}</td>
              <td className="small">
                <b>{ACTION_LABEL[e.action] ?? e.action}</b>
                <div className="tiny muted">{e.action}</div>
                {e.reason ? <div className="tiny muted">{e.reason}</div> : null}
              </td>
              {showTarget ? <td className="small">{e.target ?? '—'}</td> : null}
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
          ))}
        </tbody>
      </table>
    </div>
  );
}
