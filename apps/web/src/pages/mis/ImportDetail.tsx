/**
 * Import history detail (Phase 6): everything Pulse keeps about one import — file names, sizes and checksums, who
 * and when, status, counts, warnings, decisions (conflicts, kept-open projects, kept-active people, confirmed
 * holidays), the correction reason, the snapshot it made and its audit trail. The workbook itself is never kept
 * (B-09), so it cannot be downloaded; there is no undo (Phase 5 rule).
 */
import { fmt } from '@pulse/core';
import { ErrorBlock, LoadingBlock, Modal } from '../../components/planning';
import { useFetch } from '../admin/common';
import { kb } from './misApi';

interface Detail {
  id: number;
  kind: 'mis' | 'leave';
  status: string;
  asOf: string | null;
  plannerName: string | null;
  plannerBytes: number | null;
  plannerSha256: string | null;
  runningName: string | null;
  runningBytes: number | null;
  runningSha256: string | null;
  counts: Record<string, unknown> | null;
  validationErrors: unknown;
  decisions: {
    conflicts?: Record<string, 'keep' | 'mis'>;
    keepOpen?: string[];
    keepActive?: string[];
    closeMissingProjects?: boolean;
    deactivateMissing?: boolean;
    confirmHolidays?: string[];
  } | null;
  reason: string | null;
  error: string | null;
  createdAt: string;
  createdByName?: string;
  appliedAt: string | null;
  appliedByName?: string;
  snapshots?: { id: string; createdAt: string }[];
  events?: {
    id: string;
    at: string;
    byName: string;
    action: string;
    outcome: string;
    reason: string | null;
  }[];
  // A preview that is still open returns its full preview instead (the import page shows it).
  files?: unknown;
}

const STATUS: Record<string, string> = {
  previewed: 'Preview (not applied)',
  applied: 'Applied',
  discarded: 'Discarded',
  failed: 'Failed',
  expired: 'Preview expired',
};

function Row({ l, children }: { l: string; children: React.ReactNode }) {
  return (
    <tr>
      <th className="small" style={{ width: 190, textAlign: 'left' }}>
        {l}
      </th>
      <td className="small">{children}</td>
    </tr>
  );
}

export function ImportDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: x, error, reload } = useFetch<Detail>(`/api/mis/imports/${id}`);
  const c = (x?.counts ?? {}) as Record<string, unknown>;
  const written = (c.written ?? null) as Record<string, number> | null;
  const conflicts = Object.entries(x?.decisions?.conflicts ?? {});
  const warnings = Array.isArray(x?.validationErrors)
    ? (x!.validationErrors as { code?: string; message?: string }[])
    : x?.validationErrors
      ? [{ message: JSON.stringify(x.validationErrors) }]
      : [];
  const files = x
    ? [
        x.plannerName && { name: x.plannerName, bytes: x.plannerBytes, sha: x.plannerSha256 },
        x.runningName && { name: x.runningName, bytes: x.runningBytes, sha: x.runningSha256 },
      ].filter(Boolean)
    : [];
  return (
    <Modal
      title={`Import #${id}`}
      sub={x ? (x.kind === 'leave' ? 'Leave tracker' : 'MIS pair') : ''}
      onClose={onClose}
    >
      {error ? (
        <ErrorBlock message={error} onRetry={reload} />
      ) : !x ? (
        <LoadingBlock />
      ) : (
        <div data-testid="imp-detail">
          <table className="t">
            <tbody>
              <Row l="Status">{STATUS[x.status] ?? x.status}</Row>
              <Row l="Files">
                {(files as { name: string; bytes: number | null; sha: string | null }[]).map((f) => (
                  <div key={f.name}>
                    <b>{f.name}</b> · {kb(f.bytes)}
                    <div className="tiny muted" style={{ wordBreak: 'break-all' }}>
                      SHA-256 {f.sha ?? '—'}
                    </div>
                  </div>
                ))}
                <div className="tiny muted">
                  The files themselves are never stored, so they cannot be downloaded.
                </div>
              </Row>
              {x.asOf && <Row l="Planner date (snapshot)">{fmt(x.asOf, { wd: 1, y: 1 })}</Row>}
              <Row l="Uploaded">
                {new Date(x.createdAt).toLocaleString()} · {x.createdByName || '—'}
              </Row>
              {x.appliedAt && (
                <Row l="Applied">
                  {new Date(x.appliedAt).toLocaleString()} · {x.appliedByName || '—'}
                </Row>
              )}
              {x.reason && <Row l="Reason (past dates)">{x.reason}</Row>}
              {x.error && <Row l="Error">{x.error}</Row>}
              <Row l="Snapshot">
                {x.snapshots?.length
                  ? x.snapshots.map((s) => fmt(s.id, { y: 1 })).join(', ')
                  : 'None (only applied MIS imports make one)'}
              </Row>
            </tbody>
          </table>

          <h3 style={{ marginTop: 14 }}>Counts</h3>
          <div className="chipset small">
            {Object.entries(c)
              .filter(([k, v]) => k !== 'written' && typeof v === 'number')
              .map(([k, v]) => (
                <span key={k} className="tag">
                  {k}: {String(v)}
                </span>
              ))}
          </div>
          {written && (
            <div className="small" style={{ marginTop: 6 }}>
              <b>Saved:</b>{' '}
              {Object.entries(written)
                .map(([k, v]) => `${k} ${v}`)
                .join(' · ')}
            </div>
          )}

          {warnings.length > 0 && (
            <>
              <h3 style={{ marginTop: 14 }}>Warnings</h3>
              <ul className="small">
                {warnings.slice(0, 50).map((w, i) => (
                  <li key={i}>{w.message ?? w.code}</li>
                ))}
              </ul>
            </>
          )}

          {x.decisions && (
            <>
              <h3 style={{ marginTop: 14 }}>Decisions</h3>
              <ul className="small">
                <li>
                  Conflicts: {conflicts.length ? '' : 'none'}
                  {conflicts.filter(([, v]) => v === 'mis').length > 0 &&
                    `${conflicts.filter(([, v]) => v === 'mis').length} took the MIS value; `}
                  {conflicts.length > 0 &&
                    `${conflicts.filter(([, v]) => v !== 'mis').length} kept the Pulse value (skipped from MIS)`}
                </li>
                <li>
                  Projects missing from the Running List:{' '}
                  {x.decisions.closeMissingProjects
                    ? `closed when chosen; ${x.decisions.keepOpen?.length ?? 0} kept open`
                    : 'kept open (not closed)'}
                </li>
                <li>
                  People missing from the planner:{' '}
                  {x.decisions.deactivateMissing
                    ? `marked inactive when chosen; ${x.decisions.keepActive?.length ?? 0} kept active`
                    : 'kept active'}
                </li>
                {(x.decisions.confirmHolidays?.length ?? 0) > 0 && (
                  <li>
                    Possible holidays confirmed:{' '}
                    {x.decisions.confirmHolidays!.map((h) => fmt(h, { y: 1 })).join(', ')}
                  </li>
                )}
              </ul>
            </>
          )}

          {(x.events?.length ?? 0) > 0 && (
            <>
              <h3 style={{ marginTop: 14 }}>Audit trail</h3>
              <table className="t">
                <tbody>
                  {x.events!.map((e) => (
                    <tr key={e.id}>
                      <td className="small nowrap">{new Date(e.at).toLocaleString()}</td>
                      <td className="small">{e.byName}</td>
                      <td className="small">
                        {e.action} · {e.outcome}
                        {e.reason ? <div className="tiny muted">{e.reason}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <div className="note small" style={{ marginTop: 12 }}>
            Imports can’t be undone from Pulse. To correct data, edit it on the planning screens (audited) or
            import a corrected file.
          </div>
        </div>
      )}
    </Modal>
  );
}
