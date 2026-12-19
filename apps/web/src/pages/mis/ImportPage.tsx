/**
 * Import weekly MIS files (prototype importView / importPreviewHtml; handoff doc 05; doc 08 issue 8).
 * pick → Compare (server preview, nothing saved) → choose conflicts / exclusions → Apply (one transaction) → done.
 * The browser decides nothing: every count, conflict and refusal comes from the server.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fmt } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, FormError, LoadingBlock, plural, useToast } from '../../components/planning';
import { useStudio } from '../../data/studio';
import { Icon } from '../../icons';
import { ApiError } from '../../lib/api';
import { playSound } from '../../lib/sound';
import { MisExportButton } from './MisExportModal';
import { ImportDetail } from './ImportDetail';
import {
  fileToUpload,
  kb,
  misApi,
  type ImportDecisions,
  type ImportPreview,
  type ImportRow,
  type MisFormatInfo,
  type UploadFile,
} from './misApi';

type Stage = 'pick' | 'preview' | 'applying' | 'done';
// P-35: closing projects missing from the Running Project List is off until the importer selects them.
const DEFAULT_DEC: ImportDecisions = {
  closeMissingProjects: false,
  deactivateMissing: false,
  conflicts: {},
  keepOpen: [],
  keepActive: [],
};
const d = (iso: string | null | undefined, y = true) => (iso ? fmt(iso, y ? { y: 1 } : {}) : '—');

function Drop({
  label,
  hint,
  file,
  onFile,
  testId,
}: {
  label: string;
  hint: string;
  file: File | null;
  onFile: (f: File | null) => void;
  testId: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`drop${file ? ' ok' : ''}${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFile(e.dataTransfer.files[0] ?? null);
      }}
    >
      <input
        type="file"
        accept=".xlsx"
        data-testid={testId}
        onChange={(e) => {
          onFile(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      <Icon name="dl" />
      <b>{label}</b>
      <span className="small muted">{file ? `${file.name} · ${kb(file.size)}` : hint}</span>
    </label>
  );
}

function List<T>({
  title,
  items,
  render,
  open,
  testId,
}: {
  title: ReactNode;
  items: T[];
  render: (x: T, i: number) => ReactNode;
  open?: boolean;
  testId?: string;
}) {
  if (!items.length) return null;
  return (
    <details className="x" open={open} data-testid={testId}>
      <summary>
        {title} <span className="count-pill">{items.length}</span>
      </summary>
      <div className="xb small" style={{ display: 'grid', gap: 4 }}>
        {items.map((x, i) => (
          <div key={i}>{render(x, i)}</div>
        ))}
      </div>
    </details>
  );
}

export function ImportPage() {
  const { can } = useAuth();
  const { reload } = useStudio();
  const canImport = can('mis.import');
  const canSeeHistory = canImport || can('mis.reconcile');
  const [stage, setStage] = useState<Stage>('pick');
  const [files, setFiles] = useState<{ planner: File | null; running: File | null }>({
    planner: null,
    running: null,
  });
  const [asOf, setAsOf] = useState('');
  const [pv, setPv] = useState<ImportPreview | null>(null);
  const [dec, setDec] = useState<ImportDecisions>(DEFAULT_DEC);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [replace, setReplace] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hist, setHist] = useState<ImportRow[] | null>(null);
  const [histErr, setHistErr] = useState<string | null>(null);
  const { toast, node } = useToast();

  const loadHistory = useCallback(() => {
    if (!canSeeHistory) return;
    misApi
      .history()
      .then((r) => {
        setHist(r.imports);
        setHistErr(null);
      })
      .catch((e: unknown) => setHistErr(e instanceof Error ? e.message : String(e)));
  }, [canSeeHistory]);
  useEffect(loadHistory, [loadHistory]);

  const setFile = (k: 'planner' | 'running', f: File | null) => {
    setFiles((x) => ({ ...x, [k]: f }));
    setErr(null);
  };

  const compare = async () => {
    if (!files.planner || !files.running) return;
    setBusy(true);
    setErr(null);
    try {
      const up: UploadFile[] = await Promise.all([fileToUpload(files.planner), fileToUpload(files.running)]);
      const r = await misApi.preview(up, asOf || undefined);
      setPv(r);
      setDec({
        ...DEFAULT_DEC,
        ...r.decisions,
        closeMissingProjects: false,
        keepOpen: [],
        keepActive: [],
        confirmCloseProjects: false,
        confirmHolidays: [],
      });
      setReplace(false);
      setReason('');
      setStage('preview');
      loadHistory();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  // Every change of a decision is re-planned on the server (the preview and its fingerprint stay in step).
  const seq = useRef(0);
  const decide = async (next: ImportDecisions) => {
    if (!pv) return;
    setDec(next);
    const mine = ++seq.current;
    try {
      const r = await misApi.repreview(pv.id, next);
      if (mine === seq.current) {
        setPv(r);
        setErr(null);
      }
    } catch (e) {
      if (mine === seq.current) setErr(e);
    }
  };
  const refresh = () => pv && decide(dec);

  const apply = async () => {
    if (!pv) return;
    setStage('applying');
    setErr(null);
    setProgress(15);
    const tick = setInterval(() => setProgress((p) => Math.min(90, p + 8)), 300);
    try {
      await misApi.apply(pv.id, {
        decisions: dec,
        reason: reason.trim() || undefined,
        replaceSnapshot: replace || undefined,
      });
      setProgress(100);
      playSound('save');
      setStage('done');
      reload();
      loadHistory();
    } catch (e) {
      setErr(e);
      setStage('preview');
      if (e instanceof ApiError && e.code === 'ALREADY_APPLIED') loadHistory();
    } finally {
      clearInterval(tick);
    }
  };

  const reset = async (discard: boolean) => {
    if (discard && pv && stage === 'preview') await misApi.discard(pv.id).catch(() => undefined);
    setStage('pick');
    setPv(null);
    setFiles({ planner: null, running: null });
    setAsOf('');
    setErr(null);
    setDec(DEFAULT_DEC);
    loadHistory();
  };

  const lastApplied = hist?.find((h) => h.kind === 'mis' && h.status === 'applied');
  const e = err instanceof ApiError ? err : null;
  const past = pv ? pv.pastChanges.people.length + pv.pastChanges.holidays.length : 0;

  return (
    <div className="page" data-testid="import-page">
      {node}
      <div className="page-h">
        <div>
          <div className="eyebrow">MIS</div>
          <h1>Import weekly MIS files</h1>
          <div className="sub">
            Drop in the latest Studio Planner and Running Project List, check what changes, then apply.
            Nothing is saved until you click Apply.
            {lastApplied && (
              <>
                {' '}
                Last import: <b>{d(lastApplied.asOf)}</b> by {lastApplied.appliedByName || '—'}.
              </>
            )}
          </div>
        </div>
        <div className="acts">
          <Link className="btn" to="/changes">
            What changed
          </Link>
          <MisExportButton />
        </div>
      </div>

      {!canImport && (
        <div className="note" data-testid="import-readonly">
          You can see the import history, but importing MIS files needs the “Import MIS files” permission.
        </div>
      )}

      {canImport && (stage === 'pick' || stage === 'preview') && (
        <>
          <div className="cols c2" style={{ marginBottom: 16 }}>
            <Drop
              label="Studio Planner"
              hint="The weekly planner (.xlsx), one column per day"
              file={files.planner}
              onFile={(f) => setFile('planner', f)}
              testId="file-planner"
            />
            <Drop
              label="Running Project List"
              hint="Producers and Lead sheets (.xlsx)"
              file={files.running}
              onFile={(f) => setFile('running', f)}
              testId="file-running"
            />
          </div>
          {stage === 'pick' && (
            <div className="sec">
              <div className="filters" style={{ margin: 0 }}>
                <label className="f" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  Snapshot date
                  <input
                    type="date"
                    className="inp"
                    value={asOf}
                    onChange={(x) => setAsOf(x.target.value)}
                    style={{ width: 170 }}
                    data-testid="imp-asof"
                  />
                </label>
                <span className="small muted">
                  Leave empty to take it from the planner’s file name (09_15 → 15 Sep, year from the planner’s
                  dates), otherwise today.
                </span>
                <button
                  className="btn pri"
                  style={{ marginLeft: 'auto' }}
                  disabled={!files.planner || !files.running || busy}
                  onClick={compare}
                  data-testid="imp-compare"
                >
                  {busy ? 'Reading the files…' : 'Compare'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {err != null && stage !== 'applying' && (
        <ImportError
          error={err}
          onRefresh={e?.code === 'PREVIEW_STALE' ? refresh : undefined}
          onRestart={e?.code === 'PREVIEW_EXPIRED' ? () => reset(false) : undefined}
          onReplace={e?.code === 'SNAPSHOT_EXISTS' ? () => setReplace(true) : undefined}
          replace={replace}
        />
      )}

      {stage === 'preview' && pv && (
        <Preview
          pv={pv}
          dec={dec}
          decide={decide}
          reason={reason}
          setReason={setReason}
          past={past}
          replace={replace}
          onCancel={() => reset(true)}
          onApply={apply}
        />
      )}

      {stage === 'applying' && (
        <div className="sec center" data-testid="imp-applying">
          <h2>Applying import…</h2>
          <div className="progress" style={{ maxWidth: 420, margin: '14px auto' }}>
            <div style={{ width: `${progress}%` }} />
          </div>
          <div className="small muted">
            Everything is saved together, or nothing is. Don’t close this page.
          </div>
        </div>
      )}

      {stage === 'done' && pv && (
        <div className="sec center" style={{ padding: 34 }} data-testid="imp-done">
          <div className="celebrate">
            <svg
              width="36"
              height="36"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#fff"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12l5 5 9-10" />
            </svg>
          </div>
          <h2>Import applied</h2>
          <p className="muted">
            The MIS data from {d(pv.asOf)} is now in Pulse. Leave, holidays, colours and changes made in Pulse
            were kept.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <Link className="btn pri" to="/dashboard">
              Go to dashboard
            </Link>
            <Link className="btn" to="/changes">
              What changed
            </Link>
            <button className="btn" onClick={() => reset(false)}>
              Import again
            </button>
          </div>
        </div>
      )}

      <div className="sec">
        <h2>What the import does</h2>
        <div className="small ink2" style={{ maxWidth: '78ch', display: 'grid', gap: 6 }}>
          <div>
            • The new planner replaces the previous MIS bookings in its date range. Bookings, leave and
            project assignments made in Pulse are kept; where MIS disagrees with a Pulse change, you choose
            which wins.
          </div>
          <div>
            • People, clients and projects are matched by name. Details edited in Pulse are not overwritten.
          </div>
          <div>
            • Projects missing from the new Running Project List are closed unless you untick them. People
            missing from the planner are only marked inactive if you ask for it.
          </div>
          <div>• Changes to dates before today need permission to edit past bookings and a reason.</div>
          <div>• Weekends are never counted as idle, even where the planner says Idle.</div>
          <div>• The files themselves are not kept: only their names, sizes and checksums.</div>
        </div>
      </div>

      {canSeeHistory && <History rows={hist} error={histErr} onRetry={loadHistory} />}
      {can('mis.export') && <FormatSection onSaved={(m) => toast(m)} />}
    </div>
  );
}

function ImportError({
  error,
  onRefresh,
  onRestart,
  onReplace,
  replace,
}: {
  error: unknown;
  onRefresh?: () => void;
  onRestart?: () => void;
  onReplace?: () => void;
  replace: boolean;
}) {
  const e = error instanceof ApiError ? error : null;
  if (e?.code === 'PREVIEW_STALE')
    return (
      <div className="conflict" role="alert" data-testid="imp-stale">
        <h3>Pulse data changed after this preview</h3>
        <div className="small">{e.message} Nothing was saved.</div>
        <div style={{ marginTop: 10 }}>
          <button className="btn" onClick={onRefresh} data-testid="imp-refresh">
            Refresh the preview
          </button>
        </div>
      </div>
    );
  if (e?.code === 'SNAPSHOT_EXISTS')
    return (
      <div className="conflict" role="alert" data-testid="imp-snapshot-exists">
        <h3>There is already an import for this date</h3>
        <div className="small">{e.message}</div>
        <label className="chip" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={replace} onChange={onReplace} data-testid="imp-replace" /> Replace
          the earlier snapshot, then click Apply again
        </label>
      </div>
    );
  if (e?.code === 'PREVIEW_EXPIRED')
    return (
      <div className="conflict" role="alert">
        <h3>This preview has expired</h3>
        <div className="small">{e.message}</div>
        <div style={{ marginTop: 10 }}>
          <button className="btn" onClick={onRestart}>
            Start again
          </button>
        </div>
      </div>
    );
  if (e?.code === 'WORKBOOK_REJECTED')
    return (
      <div className="conflict" role="alert" data-testid="imp-rejected">
        <h3>That file couldn’t be read</h3>
        <div className="small">{e.message}</div>
      </div>
    );
  return <FormError error={error} />;
}

function Preview({
  pv,
  dec,
  decide,
  reason,
  setReason,
  past,
  replace,
  onCancel,
  onApply,
}: {
  pv: ImportPreview;
  dec: ImportDecisions;
  decide: (d: ImportDecisions) => void;
  reason: string;
  setReason: (s: string) => void;
  past: number;
  replace: boolean;
  onCancel: () => void;
  onApply: () => void;
}) {
  const c = pv.counts;
  const box = (n: number | undefined, l: string, red?: boolean) => (
    <div>
      <div className="n" style={red && n ? { color: 'var(--idle-ink)' } : undefined}>
        {n ?? 0}
      </div>
      <div className="l">{l}</div>
    </div>
  );
  const toggleIn = (k: 'keepOpen' | 'keepActive', id: string) => {
    const s = new Set(dec[k] ?? []);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    decide({ ...dec, [k]: [...s] });
  };
  // P-35: per-project selection. Selected = closed; everything else is listed in keepOpen.
  const allMissing = pv.closedProjects.map((p) => p.id);
  const selectedClose = new Set(
    dec.closeMissingProjects ? allMissing.filter((id) => !(dec.keepOpen ?? []).includes(id)) : [],
  );
  const setClose = (ids: Set<string>) =>
    decide({
      ...dec,
      closeMissingProjects: ids.size > 0,
      keepOpen: allMissing.filter((id) => !ids.has(id)),
      confirmCloseProjects: ids.size > 0 ? dec.confirmCloseProjects : false,
    });
  const toggleClose = (id: string) => {
    const n = new Set(selectedClose);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setClose(n);
  };
  const toClose = pv.closedProjects.filter((p) => !p.kept).length;
  const confirmedHol = new Set(dec.confirmHolidays ?? []);
  const toggleHoliday = (day: string) => {
    const n = new Set(confirmedHol);
    if (n.has(day)) n.delete(day);
    else n.add(day);
    decide({ ...dec, confirmHolidays: [...n].sort() });
  };
  const holidays = pv.holidays.map((h) =>
    typeof h === 'string' ? { d: h, label: '' } : { label: '', ...h },
  );
  const reasonOk = (!past || reason.trim().length >= 10) && (!toClose || !!dec.confirmCloseProjects);
  return (
    <>
      <div className="sec" data-testid="imp-preview">
        <div className="sec-h">
          <h2>Import preview</h2>
          <span className="muted small">
            {plural(c.people ?? 0, 'person', 'people')} · {c.projects ?? 0} projects · plan{' '}
            {d(pv.window.start, false)} – {d(pv.window.end)} · snapshot {d(pv.asOf)}
          </span>
        </div>
        <div className="pv-grid">
          {box(c.newResources, 'New resources')}
          {box(c.newProjects, 'New projects')}
          {box(c.newClients, 'New clients')}
          {box(c.changedAlloc, 'People with changed allocations')}
          {box(c.conflicts, 'Potential conflicts', true)}
          {box(toClose, 'Projects to close')}
          {box(c.missingResources, 'Missing from planner', true)}
          {box(c.ownerChanges, 'Producer / lead changes')}
          {box(c.unmapped, 'Client-only bookings (assign to project)')}
          {box(pv.mapping.carried, 'Bookings keeping a confirmed project')}
          {box(c.ambiguousHolidays, 'Possible holidays to confirm', true)}
        </div>
        {pv.notes.map((n) => (
          <div key={n} className="note" style={{ marginTop: 10 }}>
            {n}
          </div>
        ))}
        {pv.warnings.map((w) => (
          <div key={w.code + w.message} className="note warn" style={{ marginTop: 10 }}>
            {w.message}
          </div>
        ))}
        {holidays.length > 0 && (
          <div className="note warn" style={{ marginTop: 10 }} data-testid="imp-holidays">
            <b>Holidays found in the planner:</b> {holidays.map((h) => d(h.d)).join(', ')}. They are added as
            company holidays (days off for everyone). If one is not a real holiday, remove it on the Leave
            page afterwards.
          </div>
        )}
      </div>

      {pv.ambiguousHolidays.length > 0 && (
        <div className="sec" data-testid="imp-ambiguous">
          <div className="sec-h">
            <h2>Possible holidays — please confirm</h2>
            <span className="muted small">Not added unless you tick them.</span>
          </div>
          <p className="small muted" style={{ marginTop: 0 }}>
            On these weekdays the planner has no entries for anyone, or everyone is marked Idle, but the date
            header is not marked red. That can mean a holiday or simply an unplanned day, and the file cannot
            tell which. Tick a day only if it is a company holiday.
          </p>
          <div style={{ display: 'grid', gap: 6 }}>
            {pv.ambiguousHolidays.map((h) => (
              <label key={h.d} className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={confirmedHol.has(h.d)}
                  onChange={() => toggleHoliday(h.d)}
                  aria-label={`Confirm ${h.d} as a holiday`}
                />
                <b>{d(h.d)}</b>
                <span className="muted">
                  — {h.reason === 'allIdle' ? 'everyone marked Idle' : 'no planner entries'}
                  {confirmedHol.has(h.d) ? ' · will be added as a holiday' : ' · stays a working day'}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {pv.conflicts.length > 0 && (
        <div className="sec" style={{ borderColor: 'var(--idle)' }} data-testid="imp-conflicts">
          <div className="sec-h">
            <h2 className="warnmark">⚠ Pulse changes that disagree with MIS</h2>
            <span className="muted small">By default, the Pulse change is kept.</span>
          </div>
          <div className="tw" tabIndex={0}>
            <table className="t">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>In Pulse</th>
                  <th>New MIS says</th>
                  <th>Dates</th>
                  <th>Keep</th>
                </tr>
              </thead>
              <tbody>
                {pv.conflicts.map((x) => {
                  const v = dec.conflicts?.[x.id] ?? 'keep';
                  return (
                    <tr key={x.id}>
                      <td className="name">{x.name}</td>
                      <td className="small">
                        {x.pulse.label}
                        {x.pulse.project ? ` · ${x.pulse.project}` : ''}
                      </td>
                      <td className="small">{x.mis.label}</td>
                      <td className="num small">
                        {d(x.mis.s, false)} – {d(x.mis.e, false)}
                      </td>
                      <td>
                        <div className="seg" role="radiogroup" aria-label={`Keep for ${x.name}`}>
                          {(['keep', 'mis'] as const).map((k) => (
                            <button
                              key={k}
                              className={v === k ? 'on' : ''}
                              role="radio"
                              aria-checked={v === k}
                              onClick={() => decide({ ...dec, conflicts: { ...dec.conflicts, [x.id]: k } })}
                            >
                              {k === 'keep' ? 'Pulse' : 'MIS'}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="sec">
        <h2>Details</h2>
        <List
          title="New resources"
          items={pv.newResources}
          render={(x) => x.name}
          open
          testId="imp-new-res"
        />
        <List
          title="Updated from MIS"
          items={pv.updatedResources}
          render={(x) => (
            <>
              <b>{x.name}</b>:{' '}
              {x.fields.map((f) => `${f.field} ${String(f.from || '—')} → ${String(f.to || '—')}`).join('; ')}
            </>
          )}
        />
        <List
          title="Kept because they were edited in Pulse"
          items={pv.protectedFields}
          render={(x) => (
            <>
              <b>{x.name}</b>: {x.field} stays <b>{String(x.pulse)}</b> (MIS says {String(x.mis)})
            </>
          )}
        />
        <List title="New projects" items={pv.newProjects} render={(x) => x.name} />
        <List
          title="New clients (colour assigned automatically — change it any time)"
          items={pv.newClients}
          render={(x) => x}
        />
        <List
          title="Projects not in the new Running Project List (stay open unless you select them)"
          items={pv.closedProjects}
          testId="imp-closed"
          render={(x) => (
            <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <input
                type="checkbox"
                checked={selectedClose.has(x.id)}
                onChange={() => toggleClose(x.id)}
                aria-label={`Close ${x.name}`}
              />
              <b>{x.name}</b>
              <span className="muted">
                {x.status || '—'} · producer {x.producer || '—'}
                {x.coProducers.length ? ` (+ ${x.coProducers.join(', ')})` : ''} ·{' '}
                {plural(x.bookings, 'booking')} for {plural(x.people, 'person', 'people')},{' '}
                {x.currentOrFutureBookings} current or future
              </span>
              {x.kept ? (
                <span className="muted">— stays open</span>
              ) : (
                <span style={{ color: 'var(--idle-ink)' }}>— will be closed (bookings are kept)</span>
              )}
            </label>
          )}
        />
        <List
          title="Reopened (were closed by an earlier import)"
          items={pv.reopenedProjects}
          render={(x) => x.name}
        />
        <List
          title="People missing from the new planner"
          items={pv.missingResources}
          testId="imp-missing"
          render={(x) => (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={!!dec.deactivateMissing && !(dec.keepActive ?? []).includes(x.id)}
                disabled={!dec.deactivateMissing}
                onChange={() => toggleIn('keepActive', x.id)}
                aria-label={`Mark ${x.name} inactive`}
              />
              {x.name}{' '}
              {x.deactivate ? (
                <span className="muted">— will be marked inactive</span>
              ) : (
                <span className="muted">— stays active</span>
              )}
            </label>
          )}
        />
        <List
          title="Producer / lead changes"
          items={pv.ownerChanges}
          render={(x) => `${x.name}: ${x.field} ${x.from || '—'} → ${x.to || '—'}`}
        />
        <List title="People whose allocations change" items={pv.changedAlloc} render={(x) => x.name} />
        <List
          title="Client-only bookings with one open project for the client (suggestion only — not applied)"
          items={pv.mapping.suggestions}
          testId="imp-map-suggest"
          render={(x) => (
            <>
              <b>{x.name}</b>: {x.clientName} {d(x.s, false)} – {d(x.e, false)} → could be{' '}
              <b>{x.projectName}</b>. Assign it on the Bookings page after the import if that is right.
            </>
          )}
        />
        {pv.mapping.carried + pv.mapping.unmapped > 0 && (
          <div className="small muted" style={{ marginTop: 8 }} data-testid="imp-mapping">
            Project mapping: {plural(pv.mapping.carried, 'booking')} keep a project a person confirmed
            earlier; {plural(pv.mapping.unmapped, 'booking')} stay client-level and show "Assign to project".
            Pulse never guesses a project.
          </div>
        )}

        <div className="filters" style={{ marginTop: 12 }}>
          {pv.closedProjects.length > 0 && (
            <label className={`chip ${selectedClose.size === allMissing.length ? 'on' : ''}`}>
              <input
                type="checkbox"
                className="sr"
                checked={selectedClose.size === allMissing.length}
                onChange={() =>
                  setClose(selectedClose.size === allMissing.length ? new Set() : new Set(allMissing))
                }
                data-testid="imp-close-toggle"
              />
              Select all missing projects to close
            </label>
          )}
          <label className={`chip ${dec.deactivateMissing ? 'on' : ''}`}>
            <input
              type="checkbox"
              className="sr"
              checked={!!dec.deactivateMissing}
              onChange={() => decide({ ...dec, deactivateMissing: !dec.deactivateMissing })}
              data-testid="imp-deactivate-toggle"
            />
            Mark missing people inactive
          </label>
        </div>

        {past > 0 && (
          <div className="note warn" style={{ marginTop: 12 }} data-testid="imp-past">
            <b>This import changes dates before today</b> (from {d(pv.earliestChange)}):{' '}
            {pv.pastChanges.people.length > 0 && plural(pv.pastChanges.people.length, 'person', 'people')}
            {pv.pastChanges.people.length > 0 && pv.pastChanges.holidays.length > 0 && ' and '}
            {pv.pastChanges.holidays.length > 0 && plural(pv.pastChanges.holidays.length, 'holiday')}. This
            needs permission to edit past bookings and a reason.
            <label className="f" style={{ marginTop: 8 }}>
              Reason (at least 10 characters)
              <input
                className="inp"
                value={reason}
                maxLength={500}
                onChange={(x) => setReason(x.target.value)}
                data-testid="imp-reason"
              />
            </label>
          </div>
        )}

        {toClose > 0 && (
          <label className="note warn" style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <input
              type="checkbox"
              checked={!!dec.confirmCloseProjects}
              onChange={() => decide({ ...dec, confirmCloseProjects: !dec.confirmCloseProjects })}
              data-testid="imp-close-confirm"
            />
            <span>
              I confirm closing {plural(toClose, 'project')}. Their bookings are kept; no new work can be
              booked on them until they are reopened.
            </span>
          </label>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn" onClick={onCancel} data-testid="imp-cancel">
            Cancel
          </button>
          <button className="btn pri" onClick={onApply} disabled={!reasonOk} data-testid="imp-apply">
            {replace ? 'Apply and replace snapshot' : 'Apply import'}
          </button>
        </div>
      </div>
    </>
  );
}

const STATUS: Record<string, string> = {
  previewed: 'Preview (not applied)',
  applied: 'Applied',
  discarded: 'Discarded',
  failed: 'Failed',
};

function History({
  rows,
  error,
  onRetry,
}: {
  rows: ImportRow[] | null;
  error: string | null;
  onRetry: () => void;
}) {
  // ?history=<id> (from the activity log) opens that import's detail.
  const [qs, setQs] = useSearchParams();
  const fromLink = Number(qs.get('history')) || null;
  const [openId, setOpenId] = useState<number | null>(null);
  const shown = openId ?? fromLink;
  const close = () => {
    setOpenId(null);
    if (fromLink) setQs({}, { replace: true });
  };
  return (
    <div className="sec" data-testid="imp-history">
      <div className="sec-h">
        <h2>Import history</h2>
        <span className="muted small">Only file names, sizes and checksums are kept — never the files.</span>
      </div>
      {error ? (
        <ErrorBlock message={error} onRetry={onRetry} />
      ) : !rows ? (
        <LoadingBlock />
      ) : !rows.length ? (
        <div className="empty">
          <b>No imports yet.</b>The first applied import creates the first snapshot.
        </div>
      ) : (
        <div className="tw" tabIndex={0}>
          <table className="t">
            <thead>
              <tr>
                <th>When</th>
                <th>Type</th>
                <th>Files</th>
                <th>Snapshot</th>
                <th>Status</th>
                <th>By</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const c = (r.counts ?? {}) as Record<string, number>;
                return (
                  <tr
                    key={r.id}
                    className="click"
                    onClick={() => setOpenId(r.id)}
                    title="Show details"
                    data-testid={`imp-row-${r.id}`}
                  >
                    <td className="num small">{new Date(r.createdAt).toLocaleString()}</td>
                    <td className="small">{r.kind === 'leave' ? 'Leave tracker' : 'MIS pair'}</td>
                    <td className="small">
                      {[r.plannerName, r.runningName].filter(Boolean).join(' + ')}
                      <div className="muted tiny">
                        {[kb(r.plannerBytes), kb(r.runningBytes)].filter(Boolean).join(' + ')}
                      </div>
                    </td>
                    <td className="num small">{r.asOf ? d(r.asOf) : '—'}</td>
                    <td className="small">{STATUS[r.status] ?? r.status}</td>
                    <td className="small">{r.appliedByName || r.createdByName}</td>
                    <td className="small">
                      {r.kind === 'leave'
                        ? `${c.add ?? 0} leave entries, ${c.duplicates ?? 0} already there, ${c.unmatched ?? 0} names not found`
                        : `${c.newResources ?? 0} new people, ${c.newProjects ?? 0} new projects, ${c.changedAlloc ?? 0} changed, ${c.conflicts ?? 0} conflicts`}
                      {r.reason && <div className="muted tiny">Reason: {r.reason}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {shown && <ImportDetail id={shown} onClose={close} />}
    </div>
  );
}

function FormatSection({ onSaved }: { onSaved: (m: string) => void }) {
  const [f, setF] = useState<MisFormatInfo | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    misApi
      .format()
      .then(setF)
      .catch((e: unknown) => setErr(e));
  }, []);
  useEffect(load, [load]);
  const learn = async (file: File) => {
    if (!f) return;
    setBusy(true);
    setErr(null);
    try {
      await misApi.learnFormat(await fileToUpload(file), f.version);
      onSaved('MIS colours learned from the planner');
      load();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!f || !window.confirm('Forget the learned MIS colours? Exports will use client colours only.'))
      return;
    setErr(null);
    try {
      await misApi.resetFormat(f.version);
      onSaved('MIS colours reset');
      load();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <div className="sec" data-testid="mis-format">
      <div className="sec-h">
        <h2>MIS export colours</h2>
        <span className="muted small">
          {f?.learned
            ? `${f.rules} colour rules, ${f.clients} list entries — learned ${f.updatedAt ? new Date(f.updatedAt).toLocaleDateString() : ''}${f.updatedBy ? ` by ${f.updatedBy}` : ''}`
            : 'Not learned yet: exports use client colours only.'}
        </span>
      </div>
      <div className="small ink2" style={{ maxWidth: '78ch', marginBottom: 10 }}>
        So that exported planners look like the MIS team’s own, Pulse copies the colour rules and the client
        list from one of their planners. Choose a recent Studio Planner; only its formatting is read and
        nothing else is kept.
      </div>
      <FormError error={err} onReload={load} />
      <div style={{ display: 'flex', gap: 8 }}>
        <label className={`btn${busy ? ' disabled' : ''}`}>
          <input
            type="file"
            accept=".xlsx"
            style={{ display: 'none' }}
            disabled={busy || !f}
            data-testid="mis-format-file"
            onChange={(e) => {
              const x = e.target.files?.[0];
              e.target.value = '';
              if (x) void learn(x);
            }}
          />
          {busy ? 'Reading…' : 'Learn from a Studio Planner'}
        </label>
        {f?.learned && (
          <button className="btn ghost" onClick={reset}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}
