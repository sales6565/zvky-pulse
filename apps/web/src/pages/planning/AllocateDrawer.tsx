/**
 * Allocate / edit a booking (prototype openAllocate + conflictHtml), "Assign to project" for historical
 * client-level bookings (prototype openMapProject) and the Phase 3 booking actions: cancel and move to another
 * person. Every save goes to the server, which re-checks permissions, scope, dates, eligibility, conflicts and
 * the historical-editing policy. When the server needs a decision it answers NEEDS_CONFIRMATION with a plan,
 * shown here in the ConfirmPanel; nothing is saved until the user confirms.
 */
import { useMemo, useState } from 'react';
import { addDays, findConflicts, fmt, iso2n, key, metrics, WORK, type State } from '@pulse/core';
import type { BookingPlan, BookingRange } from '@pulse/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import {
  ConfirmPanel,
  Drawer,
  FormError,
  Modal,
  opt,
  planOf,
  plural,
  useRefLabel,
  type ConfirmChoice,
} from '../../components/planning';
import { mappingOf } from '../../lib/calc';
import { OPEN, useStudio, type ProjectView, type ResourceView } from '../../data/studio';

export interface AllocateInit {
  rids?: string[];
  pid?: string;
  s?: string;
  e?: string;
  edit?: { rid: string; range: BookingRange | import('@pulse/core').Range };
}
type Kind = 'project' | 'client' | 'internal' | 'training' | 'idle';
interface BookingResult {
  saved: boolean;
  plan: BookingPlan;
}
type Action = { kind: 'save' | 'cancel' | 'reassign'; method: 'POST' | 'PATCH'; path: string; body: object };

const norm = (s: string) => s.trim().toLowerCase();

/** What this user may book (UX only — the server decides). Mirrors canEditBooking (P-05, P-11, P-12, B-03/B-04). */
export function useBookingRules() {
  const { me, can } = useAuth();
  const editAny = can('bookings.edit_any');
  const mine = new Set((me?.teams ?? []).map(norm));
  const inScope = (r: ResourceView) =>
    editAny ||
    me?.resourceScope === 'all' ||
    [r.dept, ...r.teams].filter(Boolean).some((t) => mine.has(norm(t)));
  const canProject = (pid: string) =>
    editAny || (can('bookings.edit') && (me?.projectIds ?? []).includes(pid));
  /** P-12 / P-21: training, internal and idle for people in the user's explicitly listed teams. */
  const editTeam = can('bookings.edit_team') && mine.size > 0;
  const inTeam = (r: ResourceView) =>
    editAny || (editTeam && [r.dept, ...r.teams].filter(Boolean).some((t) => mine.has(norm(t))));
  return {
    editAny,
    editTeam,
    inScope,
    inTeam,
    canProject,
    canEdit: can('bookings.edit'),
    canBook: editAny || can('bookings.edit') || editTeam,
  };
}

function sortProjects(ps: ProjectView[], clientName: (id: string) => string) {
  return ps
    .slice()
    .sort((a, b) => (clientName(a.clientId) + a.name).localeCompare(clientName(b.clientId) + b.name));
}

export function AllocateDrawer({
  init,
  onClose,
  onSaved,
}: {
  init: AllocateInit;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const { data, M, R, CL, PR, reload } = useStudio();
  const { date } = useWorkingDate();
  const label = useRefLabel();
  const rules = useBookingRules();
  const ed = init.edit;
  const orig = ed?.range;
  const origKind: Kind | null = orig
    ? orig.t === 'client'
      ? orig.p
        ? 'project'
        : 'client'
      : (orig.t as Kind)
    : null;
  const p0 = init.pid ? PR(init.pid) : undefined;
  const [f, setF] = useState(() => ({
    t: (origKind ?? 'project') as Kind,
    pid: (orig?.p as string | undefined) ?? init.pid ?? '',
    cid: (orig?.c as string | undefined) ?? p0?.clientId ?? '',
    label: (orig?.l as string | undefined) ?? '',
    s: orig?.s ?? init.s ?? date,
    e: orig?.e ?? init.e ?? addDays(init.s ?? date, 13),
    pct: (orig?.pct as number | undefined) ?? 100,
    note: (orig?.note as string | undefined) ?? '',
  }));
  const [rids, setRids] = useState<Set<string>>(() => new Set(init.rids ?? []));
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [moveTo, setMoveTo] = useState<{ rid: string; s: string; e: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [plan, setPlan] = useState<BookingPlan | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: k === 'pct' ? Number(e.target.value) : e.target.value });

  const st = data as unknown as State;
  const cname = (id: string) => CL(id)?.name ?? '?';
  const workT = f.t === 'project' || f.t === 'client' || f.t === 'internal';
  const engineT = f.t === 'project' ? 'client' : f.t;

  const projects = useMemo(() => {
    if (!data) return [];
    const open = data.projects.filter(
      (p) => (OPEN(p) && !CL(p.clientId)?.archived && rules.canProject(p.id)) || p.id === orig?.p,
    );
    return sortProjects(open, cname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const byClient = useMemo(() => {
    const m = new Map<string, ProjectView[]>();
    for (const p of projects) m.set(cname(p.clientId), [...(m.get(cname(p.clientId)) ?? []), p]);
    return [...m.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  const bookable = (r: ResourceView) =>
    (r.status !== 'Inactive' || (r.exit && r.exit >= f.s)) && (!r.exit || r.exit >= f.s);
  const free = (r: ResourceView) => {
    if (!M) return false;
    const m = metrics(M, [r.id], f.s, f.e);
    return !!m.scheduled && m.idle + m.unplanned === m.scheduled;
  };
  const people = useMemo(() => {
    if (!data || ed) return [];
    const k = key(q);
    let list = data.resources.filter(
      (r) =>
        bookable(r) &&
        (!k || key(r.name + ' ' + r.primary + ' ' + r.software.join(' ')).includes(k)) &&
        (!dept || r.dept === dept),
    );
    if (onlyFree) list = list.filter(free);
    return list.sort(
      (a, b) =>
        Number(rids.has(b.id)) - Number(rids.has(a.id)) ||
        Number(free(b)) - Number(free(a)) ||
        a.name.localeCompare(b.name),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, M, q, dept, onlyFree, f.s, f.e, rids, ed]);

  if (!data || !M) return null;

  /** Availability badge for the picker (prototype rangeBadge; display only). */
  const badge = (r: ResourceView) => {
    const m = metrics(M, [r.id], f.s, f.e);
    if (!m.scheduled) return <span className="tag">Not active</span>;
    if (r.joining && r.joining > f.s) return <span className="small muted">Joins {fmt(r.joining)}</span>;
    if (r.exit && r.exit < f.e) return <span className="small muted">Leaves {fmt(r.exit)}</span>;
    if (m.unplanned === m.scheduled) return <span className="small muted">Free · no planner entry</span>;
    if (m.idle + m.unplanned === m.scheduled) return <span className="st idle">Free · idle</span>;
    const conf = findConflicts(st, r.id, { s: f.s, e: f.e, t: engineT, pct: f.pct }, undefined);
    if (conf.length && WORK.has(engineT))
      return (
        <span className="small" style={{ color: 'var(--idle-ink)' }}>
          Busy · {label(conf[0]).slice(0, 26)}
        </span>
      );
    if (m.idle) return <span className="small">{m.idle}d idle</span>;
    if (m.leave) return <span className="small muted">{m.leave}d leave</span>;
    return <span className="small muted">Booked</span>;
  };

  const what = () => ({
    kind: f.t,
    ...(f.t === 'project' ? { projectId: f.pid } : {}),
    ...(f.t === 'client' ? { clientId: f.cid } : {}),
    ...((f.t === 'internal' || f.t === 'training') && f.label ? { label: f.label } : {}),
    s: f.s,
    e: f.e,
    pct: f.pct,
    ...(f.note ? { note: f.note } : {}),
  });
  const validate = () => {
    if (f.t === 'project' && !f.pid) return 'Choose a project.';
    if (!f.s || !f.e) return 'Set start and end dates.';
    if (f.e < f.s) return 'The end date is before the start date.';
    if (!ed && !rids.size) return 'Select at least one resource.';
    return '';
  };

  const send = async (a: Action, extra: object = {}) => {
    setBusy(true);
    setErr(null);
    try {
      const out = await api<BookingResult>(a.method, a.path, { ...a.body, ...extra });
      const skipped = out.plan?.people.filter((p) => p.skipped).length ?? 0;
      const n = out.plan?.people.filter((p) => !p.skipped).length ?? 1;
      onSaved(
        a.kind === 'cancel'
          ? 'Booking cancelled'
          : a.kind === 'reassign'
            ? 'Booking moved'
            : ed
              ? 'Booking saved'
              : `Booked ${plural(n, 'person', 'people')}${skipped ? ` · ${skipped} skipped` : ''}`,
      );
    } catch (e) {
      const p = planOf(e);
      if (p) {
        setPlan(p);
        setPending(a);
      } else setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const v = validate();
    if (v) return setErr(new Error(v));
    const a: Action = ed
      ? {
          kind: 'save',
          method: 'PATCH',
          path: `/api/bookings/${ed.range.id}`,
          body: { ...what(), resourceId: ed.rid, allocVersion: R(ed.rid)!.allocVersion },
        }
      : {
          kind: 'save',
          method: 'POST',
          path: '/api/bookings',
          body: { ...what(), resources: [...rids].map((id) => ({ id, allocVersion: R(id)!.allocVersion })) },
        };
    void send(a);
  };
  const cancelBooking = () =>
    ed &&
    void send({
      kind: 'cancel',
      method: 'POST',
      path: `/api/bookings/${ed.range.id}/cancel`,
      body: { resourceId: ed.rid, allocVersion: R(ed.rid)!.allocVersion },
    });
  const reassign = () => {
    if (!ed || !moveTo?.rid) return setErr(new Error('Choose who should take over this booking.'));
    void send({
      kind: 'reassign',
      method: 'POST',
      path: `/api/bookings/${ed.range.id}/reassign`,
      body: {
        resourceId: ed.rid,
        allocVersion: R(ed.rid)!.allocVersion,
        toResourceId: moveTo.rid,
        toAllocVersion: R(moveTo.rid)!.allocVersion,
        ...(moveTo.s ? { s: moveTo.s } : {}),
        ...(moveTo.e ? { e: moveTo.e } : {}),
      },
    });
  };
  const confirm = (c: ConfirmChoice) => {
    if (!pending) return;
    void send(pending, {
      confirm: true,
      ...(c.mode ? { mode: c.mode } : {}),
      ...(c.reason ? { reason: c.reason } : {}),
      ...(c.skipConflicted ? { skipConflicted: true } : {}),
    });
  };

  const types: [Kind, string][] = [
    ['project', 'Project'],
    ...(origKind === 'client' ? ([['client', 'Client (no project yet)']] as [Kind, string][]) : []),
    ...(origKind === 'internal' ? ([['internal', 'Internal']] as [Kind, string][]) : []),
    ...(rules.editAny || rules.editTeam || origKind === 'training'
      ? ([['training', 'Training']] as [Kind, string][])
      : []),
    ...(rules.editAny || rules.editTeam || origKind === 'idle'
      ? ([['idle', 'Idle']] as [Kind, string][])
      : []),
  ];
  const working = metrics(M, [], f.s, f.e).workingDays;
  const others = data.resources
    .filter((r) => ed && r.id !== ed.rid && bookable(r) && rules.inScope(r))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Drawer
      wide
      title={ed ? 'Edit allocation' : 'Allocate resources'}
      onClose={onClose}
      footer={
        plan ? null : (
          <>
            {ed && (
              <button
                className="btn"
                style={{ marginRight: 'auto', color: 'var(--idle-ink)' }}
                disabled={busy}
                onClick={cancelBooking}
              >
                Cancel booking
              </button>
            )}
            <button className="btn" onClick={onClose}>
              Close
            </button>
            <button className="btn pri" disabled={busy} onClick={save}>
              {ed ? 'Save changes' : 'Check & allocate'}
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
            Type
          </div>
          <div className="seg" style={{ flexWrap: 'wrap' }} role="radiogroup" aria-label="Type">
            {types.map(([k, l]) => (
              <button
                key={k}
                role="radio"
                aria-checked={f.t === k}
                className={f.t === k ? 'on' : ''}
                onClick={() => setF({ ...f, t: k })}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {f.t === 'project' && (
          <label className="f">
            Project
            <select className="inp" value={f.pid} onChange={up('pid')}>
              <option value="">Choose a project…</option>
              {byClient.map(([cn, ps]) => (
                <optgroup key={cn} label={cn}>
                  {ps.map((p) => opt(p.id, p.name + (OPEN(p) ? '' : ` (${p.status})`)))}
                </optgroup>
              ))}
            </select>
            {!projects.length && (
              <span className="hint">
                No open projects are assigned to you. Ask a producer or an administrator.
              </span>
            )}
          </label>
        )}
        {f.t === 'client' && (
          <div className="note">
            Historical client-level booking for <b>{cname(f.cid)}</b> (no project). New client work must name
            a project; use <b>Assign to project</b> to map it.
          </div>
        )}
        {(f.t === 'internal' || f.t === 'training') && (
          <label className="f">
            Label
            <input
              className="inp"
              value={f.label}
              onChange={up('label')}
              placeholder={f.t === 'training' ? 'e.g. Unity training (optional)' : 'e.g. Portfolio'}
            />
          </label>
        )}
        <div className="grid-f">
          <label className="f">
            Start date
            <input type="date" className="inp" value={f.s} onChange={up('s')} />
          </label>
          <label className="f">
            End date
            <input type="date" className="inp" value={f.e} onChange={up('e')} />
          </label>
          {workT && (
            <label className="f">
              Allocation % <span className="hint">100 = full time</span>
              <input type="number" min={1} max={100} className="inp" value={f.pct} onChange={up('pct')} />
            </label>
          )}
        </div>
        <div className="small muted">
          {working} working days · {f.e >= f.s ? iso2n(f.e) - iso2n(f.s) + 1 : 0} calendar days
          {f.s < data.today && <b style={{ color: 'var(--idle-ink)' }}> · includes past dates</b>}
        </div>
        {!ed && (
          <div>
            <div className="small" style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>
              Resources <span className="count-pill">{rids.size} selected</span>
            </div>
            <div className="filters" style={{ marginBottom: 8 }}>
              <input
                className="inp q"
                placeholder="Search name, skill or software"
                aria-label="Search people"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <select
                className="inp"
                aria-label="Department"
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              >
                {opt('', 'All departments')}
                {data.settings.departments.map((d) => opt(d))}
              </select>
              <label className={`chip ${onlyFree ? 'on' : ''}`}>
                <input
                  type="checkbox"
                  className="sr"
                  checked={onlyFree}
                  onChange={(e) => setOnlyFree(e.target.checked)}
                />
                Free for these dates
              </label>
            </div>
            <div className="picker" data-testid="people-picker">
              {people.length ? (
                people.map((r) => {
                  const sel = rids.has(r.id);
                  const ok =
                    f.t === 'training' || f.t === 'idle' || f.t === 'internal'
                      ? rules.inTeam(r)
                      : rules.inScope(r);
                  const toggle = () => {
                    if (!ok) return;
                    const n = new Set(rids);
                    if (sel) n.delete(r.id);
                    else n.add(r.id);
                    setRids(n);
                  };
                  return (
                    <div
                      key={r.id}
                      className={`pi ${sel ? 'sel' : ''}`}
                      role="checkbox"
                      aria-checked={sel}
                      aria-disabled={!ok}
                      aria-label={r.name}
                      tabIndex={0}
                      style={ok ? undefined : { opacity: 0.5, cursor: 'not-allowed' }}
                      title={ok ? undefined : 'Outside your authorised teams'}
                      onClick={toggle}
                      onKeyDown={(e) =>
                        (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), toggle())
                      }
                    >
                      <input type="checkbox" checked={sel} readOnly tabIndex={-1} aria-hidden="true" />
                      <span>
                        <b>{r.name}</b>{' '}
                        <span className="small muted">
                          {r.level} · {r.primary}
                        </span>
                      </span>
                      {ok ? badge(r) : <span className="small muted">Not in your teams</span>}
                    </div>
                  );
                })
              ) : (
                <div className="empty small">No people match.</div>
              )}
            </div>
          </div>
        )}
        {ed && (
          <div className="note">
            Editing <b>{R(ed.rid)?.name}</b> · {label(ed.range)} · {fmt(ed.range.s)} –{' '}
            {fmt(ed.range.e, { y: 1 })}
          </div>
        )}
        <label className="f">
          Note <span className="hint">optional</span>
          <input className="inp" value={f.note} onChange={up('note')} />
        </label>
        {ed && !plan && (
          <details>
            <summary className="small" style={{ fontWeight: 600, cursor: 'pointer' }}>
              Move to another person
            </summary>
            <div className="grid-f" style={{ marginTop: 8 }}>
              <label className="f">
                New person
                <select
                  className="inp"
                  value={moveTo?.rid ?? ''}
                  onChange={(e) => setMoveTo({ s: '', e: '', ...moveTo, rid: e.target.value })}
                >
                  {opt('', 'Choose…')}
                  {others.map((r) => opt(r.id, `${r.name} · ${r.level}`))}
                </select>
              </label>
              <label className="f">
                From <span className="hint">optional</span>
                <input
                  type="date"
                  className="inp"
                  value={moveTo?.s ?? ''}
                  onChange={(e) => setMoveTo({ rid: '', e: '', ...moveTo, s: e.target.value })}
                />
              </label>
              <label className="f">
                To <span className="hint">optional</span>
                <input
                  type="date"
                  className="inp"
                  value={moveTo?.e ?? ''}
                  onChange={(e) => setMoveTo({ rid: '', s: '', ...moveTo, e: e.target.value })}
                />
              </label>
            </div>
            <div className="small muted" style={{ margin: '6px 0' }}>
              Leave the dates empty to move the whole booking. Only the chosen dates move.
            </div>
            <button className="btn" disabled={busy || !moveTo?.rid} onClick={reassign}>
              Move booking
            </button>
          </details>
        )}
        <FormError error={err} onReload={() => void reload().then(onClose)} />
        {plan && (
          <ConfirmPanel
            plan={plan}
            busy={busy}
            selectedCount={pending?.kind === 'save' && !ed ? rids.size : undefined}
            onBack={() => {
              setPlan(null);
              setPending(null);
            }}
            onConfirm={confirm}
          />
        )}
      </div>
    </Drawer>
  );
}

/** P-45: shows how a client booking got its project (manual / carried forward / needs review / unmapped). */
export function MappingTag({ r }: { r: Pick<BookingRange, 't' | 'p'> & { mp?: unknown } }) {
  const m = mappingOf(r);
  if (!m || m === 'manual') return null;
  const txt =
    m === 'carried'
      ? ['project carried forward', 'An import kept the project a person confirmed for earlier dates']
      : m === 'review'
        ? ['project needs review', 'Mapped before Pulse recorded who chose the project — confirm it']
        : ['assign to project', 'Client-level booking: no project yet. Pulse never guesses one'];
  return (
    <span
      className="tag"
      title={txt[1]}
      style={m === 'carried' ? undefined : { color: 'var(--training-ink)' }}
    >
      {' '}
      {txt[0]}
    </span>
  );
}

/** "Assign to project" for a historical client-level booking (B-01, P-11). Only the chosen dates are mapped. */
export function MapModal({
  rid,
  range,
  onClose,
  onSaved,
}: {
  rid: string;
  range: BookingRange | import('@pulse/core').Range;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const { data, R, CL, reload } = useStudio();
  const { date } = useWorkingDate();
  const c = CL(range.c as string);
  const ps = (data?.projects ?? []).filter((p) => p.clientId === range.c && OPEN(p));
  // P-45: a project that was never confirmed by a person is offered first, to confirm or change.
  const review = range.p ? ps.find((p) => p.id === range.p) : undefined;
  const [pid, setPid] = useState(review?.id ?? ps[0]?.id ?? '');
  const [s, setS] = useState(range.s < date && range.e >= date ? date : range.s);
  const [e, setE] = useState(range.e);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [plan, setPlan] = useState<BookingPlan | null>(null);
  const send = async (extra: object = {}) => {
    setBusy(true);
    setErr(null);
    try {
      await api('POST', `/api/bookings/${range.id}/map`, {
        resourceId: rid,
        allocVersion: R(rid)!.allocVersion,
        projectId: pid,
        s,
        e,
        ...extra,
      });
      onSaved(`Assigned to ${ps.find((p) => p.id === pid)?.name ?? 'project'}`);
    } catch (x) {
      const p = planOf(x);
      if (p) setPlan(p);
      else setErr(x);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={range.p ? 'Confirm the project' : 'Assign to a project'}
      sub={`${R(rid)?.name ?? ''} · ${c?.name ?? ''} · ${fmt(range.s)} – ${fmt(range.e)}`}
      onClose={onClose}
      footer={
        plan ? null : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn pri" disabled={busy || !pid || !ps.length} onClick={() => void send()}>
              Assign
            </button>
          </>
        )
      }
    >
      {ps.length ? (
        <label className="f">
          Project
          <select className="inp" value={pid} onChange={(x) => setPid(x.target.value)}>
            {ps.map((p) => opt(p.id, p.name))}
          </select>
        </label>
      ) : (
        <div className="note warn">{c?.name ?? 'This client'} has no active projects. Create one first.</div>
      )}
      <div className="grid-f">
        <label className="f">
          From
          <input
            type="date"
            className="inp"
            value={s}
            min={range.s}
            max={range.e}
            onChange={(x) => setS(x.target.value)}
          />
        </label>
        <label className="f">
          To
          <input
            type="date"
            className="inp"
            value={e}
            min={range.s}
            max={range.e}
            onChange={(x) => setE(x.target.value)}
          />
        </label>
      </div>
      {range.p && (
        <div className="note small">
          This booking is on {data?.projects.find((p) => p.id === range.p)?.name ?? 'a project'}, but no
          person has confirmed that project (it was mapped before Pulse recorded who chose it). Confirm it or
          pick another.
        </div>
      )}
      <div className="small muted">Only the dates you pick are assigned. Nothing is guessed.</div>
      <FormError error={err} onReload={() => void reload().then(onClose)} />
      {plan && (
        <ConfirmPanel
          plan={plan}
          busy={busy}
          onBack={() => setPlan(null)}
          onConfirm={(ch) => void send({ confirm: true, ...(ch.reason ? { reason: ch.reason } : {}) })}
        />
      )}
    </Modal>
  );
}
