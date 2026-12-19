/**
 * What changed since the last import (handoff doc 04 §9, doc 08 issue 9, acceptance test 12; DECISIONS P-39).
 * Compares two import snapshots (default: the latest two) on working days from a chosen date: moves between
 * clients, becoming idle / no longer idle, extensions and reductions, people joining and leaving, leave changes,
 * new and closed projects, new clients, producer and lead changes. Read-only.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmt } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, LoadingBlock, opt, plural } from '../../components/planning';
import { ApiError } from '../../lib/api';
import { misApi, type Changes, type Snapshot } from './misApi';

const d = (iso: string | null | undefined, y = false) => (iso ? fmt(iso, y ? { y: 1 } : {}) : '—');
const span = (s: string, e: string) => (s === e ? d(s, true) : `${d(s)} – ${d(e, true)}`);

function Block<T>({
  title,
  items,
  render,
  testId,
}: {
  title: string;
  items: T[];
  render: (x: T) => ReactNode;
  testId?: string;
}) {
  if (!items.length) return null;
  return (
    <details className="x" open data-testid={testId}>
      <summary>
        {title} <span className="count-pill">{items.length}</span>
      </summary>
      <div className="xb small" style={{ display: 'grid', gap: 4 }}>
        {items.map((x, i) => (
          <div key={i}>{render(x)}</div>
        ))}
      </div>
    </details>
  );
}

export function ChangesPage() {
  const { can } = useAuth();
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [q, setQ] = useState<{ base?: string; target?: string; from?: string }>({});
  const [ch, setCh] = useState<Changes | null>(null);
  const [err, setErr] = useState<unknown>(null);
  // Only the newest request may update the page (changing a selector quickly never shows older results).
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    Promise.all([misApi.snapshots(), misApi.changes(q)])
      .then(([s, c]) => {
        if (mine !== seq.current) return;
        setSnaps(s.snapshots);
        setCh(c);
        setErr(null);
      })
      .catch((e: unknown) => {
        if (mine !== seq.current) return;
        setErr(e);
        setCh(null);
        if (!(e instanceof ApiError && e.code === 'NO_SNAPSHOTS')) return;
        misApi
          .snapshots()
          .then((s) => setSnaps(s.snapshots))
          .catch(() => undefined);
      });
  }, [q]);
  useEffect(load, [load]);

  const none = err instanceof ApiError && err.code === 'NO_SNAPSHOTS';
  const t = ch?.totals;
  const delta = (k: 'work' | 'idle' | 'leave' | 'training') => (t ? t.target[k] - t.base[k] : 0);
  const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

  return (
    <div className="page" data-testid="changes-page">
      <div className="page-h">
        <div>
          <div className="eyebrow">MIS</div>
          <h1>What changed</h1>
          <div className="sub">
            Differences between two weekly imports, counted on working days. Use it for the weekly planning
            meeting.
          </div>
        </div>
        {can('mis.import') && (
          <div className="acts">
            <Link className="btn" to="/import">
              Import MIS files
            </Link>
          </div>
        )}
      </div>

      {snaps && snaps.length >= 2 && (
        <div className="filters" data-testid="changes-filters">
          <label className="f">
            Older import
            <select
              className="inp"
              value={q.base ?? ch?.base.id ?? ''}
              onChange={(e) => setQ({ ...q, base: e.target.value })}
              data-testid="changes-base"
            >
              {snaps.map((s) => opt(s.id, `${d(s.asOf, true)} · ${s.importedBy || '—'}`))}
            </select>
          </label>
          <label className="f">
            Newer import
            <select
              className="inp"
              value={q.target ?? ch?.target.id ?? ''}
              onChange={(e) => setQ({ ...q, target: e.target.value })}
              data-testid="changes-target"
            >
              {snaps.map((s) => opt(s.id, `${d(s.asOf, true)} · ${s.importedBy || '—'}`))}
            </select>
          </label>
          <label className="f">
            Count from
            <input
              type="date"
              className="inp"
              value={q.from ?? ch?.window.from ?? ''}
              onChange={(e) => setQ({ ...q, from: e.target.value || undefined })}
            />
          </label>
        </div>
      )}

      {!ch && !err ? (
        <LoadingBlock />
      ) : none ? (
        <div className="empty" data-testid="changes-empty">
          <b>Nothing to compare yet.</b>
          Changes appear after the second weekly import
          {snaps?.length === 1 ? ` (one import so far: ${d(snaps[0]!.asOf, true)})` : ''}.
        </div>
      ) : err ? (
        <ErrorBlock message={err instanceof Error ? err.message : String(err)} onRetry={load} />
      ) : ch ? (
        <>
          <div className="sec" data-testid="changes-summary">
            <div className="sec-h">
              <h2>
                {d(ch.base.asOf, true)} → {d(ch.target.asOf, true)}
              </h2>
              <span className="muted small">
                {span(ch.window.from, ch.window.to)} · {plural(ch.window.workingDays, 'working day')} ·{' '}
                {plural(ch.changedDays, 'resource-day')} changed
              </span>
            </div>
            <div className="pv-grid">
              {(
                [
                  [ch.moved.length, 'Moves between clients'],
                  [ch.becameIdle.length, 'Becoming idle', true],
                  [ch.noLongerIdle.length, 'No longer idle'],
                  [ch.extended.length, 'Extensions'],
                  [ch.reduced.length, 'Reductions'],
                  [ch.joining.length, 'Joining'],
                  [ch.leaving.length, 'Leaving', true],
                  [ch.newProjects.length, 'New projects'],
                  [ch.closedProjects.length, 'Closed projects'],
                ] as [number, string, boolean?][]
              ).map(([n, l, red]) => (
                <div key={l}>
                  <div className="n" style={red && n ? { color: 'var(--idle-ink)' } : undefined}>
                    {n}
                  </div>
                  <div className="l">{l}</div>
                </div>
              ))}
            </div>
            {t && (
              <div className="note" style={{ marginTop: 10 }} data-testid="changes-capacity">
                <b>Capacity over this window (resource-days):</b> booked {t.base.work} → {t.target.work} (
                {sign(delta('work'))}), idle {t.base.idle} → {t.target.idle} ({sign(delta('idle'))}), leave{' '}
                {t.base.leave} → {t.target.leave} ({sign(delta('leave'))}), training {t.base.training} →{' '}
                {t.target.training} ({sign(delta('training'))}).
              </div>
            )}
          </div>
          <div className="sec">
            <h2>Details</h2>
            <Block
              title="Moves between clients"
              items={ch.moved}
              testId="changes-moved"
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.from} → {m.to} ({span(m.s, m.e)}, {m.days}d)
                </>
              )}
            />
            <Block
              title="Becoming idle"
              items={ch.becameIdle}
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.from ? `from ${m.from} · ` : ''}
                  {span(m.s, m.e)} ({m.days}d)
                </>
              )}
            />
            <Block
              title="No longer idle"
              items={ch.noLongerIdle}
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.to ? `now ${m.to} · ` : ''}
                  {span(m.s, m.e)}
                </>
              )}
            />
            <Block
              title="Extended"
              items={ch.extended}
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.client ? `${m.client} · ` : ''}until {d(m.to, true)} (was {d(m.from)}, +
                  {m.days}d)
                </>
              )}
            />
            <Block
              title="Reduced"
              items={ch.reduced}
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.client ? `${m.client} · ` : ''}until {d(m.to, true)} (was {d(m.from)}, −
                  {m.days}d)
                </>
              )}
            />
            <Block
              title="Joining"
              items={ch.joining}
              render={(m) => (
                <>
                  <b>{m.name}</b>
                  {m.dept ? ` · ${m.dept}` : ''}
                  {m.joining ? ` · joins ${d(m.joining, true)}` : ''}
                </>
              )}
            />
            <Block
              title="Leaving"
              items={ch.leaving}
              render={(m) => (
                <>
                  <b>{m.name}</b>
                  {m.exit ? ` · leaves ${d(m.exit, true)}` : ''}
                  {m.status === 'Inactive' ? ' · inactive' : ''}
                </>
              )}
            />
            <Block title="New in the planner" items={ch.newResources} render={(m) => m.name} />
            <Block title="No longer in the planner" items={ch.removedResources} render={(m) => m.name} />
            <Block
              title="Leave changes"
              items={ch.leave}
              render={(m) => (
                <>
                  <b>{m.name}</b>: {m.added ? `+${m.added}d leave` : ''}
                  {m.added && m.removed ? ', ' : ''}
                  {m.removed ? `−${m.removed}d leave` : ''} ({span(m.s, m.e)})
                </>
              )}
            />
            <Block title="New projects" items={ch.newProjects} render={(m) => m.name} />
            <Block title="Closed projects" items={ch.closedProjects} render={(m) => m.name} />
            <Block title="New clients" items={ch.newClients} render={(m) => m.name} />
            <Block
              title="Producer / lead changes"
              items={ch.ownerChanges}
              render={(m) => (
                <>
                  <b>{m.name}</b>
                  {m.from !== m.to ? `: producer ${m.from || '—'} → ${m.to || '—'}` : ''}
                  {(m.leadsFrom ?? []).join(', ') !== (m.leadsTo ?? []).join(', ')
                    ? `: leads ${(m.leadsFrom ?? []).join(', ') || '—'} → ${(m.leadsTo ?? []).join(', ') || '—'}`
                    : ''}
                </>
              )}
            />
            {!ch.changedDays &&
              !ch.newProjects.length &&
              !ch.closedProjects.length &&
              !ch.ownerChanges.length && (
                <div className="empty">
                  <b>No differences.</b>The two imports give the same plan for this window.
                </div>
              )}
          </div>
        </>
      ) : null}
    </div>
  );
}
