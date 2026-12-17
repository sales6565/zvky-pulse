/**
 * Bookings (prototype VIEWS.bookings): Day, Week, Month, Date range, 6 Weeks and Timeline views with the time
 * jogger / range bar, search, client, project, role and department filters, status chips with counts, sticky
 * names and date headers, and the day popover (edit, assign to project, set day status, leave, allocate).
 * Every save goes through the Phase 3/4 booking services; the grid only displays the engine's matrix.
 */
import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { addDays, availability, fmt, iso2n, metrics, MON, ST, WD, dow } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import {
  ClientChip,
  ErrorBlock,
  initials,
  LoadingBlock,
  ROLES,
  roleOf,
  StatusTag,
  statusKey,
} from '../../components/planning';
import { DayCell, Scrubber, SixWeekTable, Timeline } from '../../components/schedule';
import { Legend } from '../../components/Legend';
import { Icon } from '../../icons';
import { useStudio } from '../../data/studio';
import {
  bkActive,
  bkPeriod,
  bkRange,
  bkRowOk,
  bkRows,
  depts,
  holidayName,
  isWorkIso,
  monthBounds,
  monthLabel,
  OPEN,
  ownersFor,
  peopleRows,
  plural,
  RANGE_MAX,
  weekStart,
  weeksEnd,
  type BkFilter,
  type BkView,
  type Calc,
} from '../../lib/calc';
import { useViewState } from '../../lib/viewState';
import { usePlanning } from './actions';
import { MisExportButton } from '../mis/MisExportModal';

const VIEWS: [BkView, string][] = [
  ['day', 'Day'],
  ['week', 'Week'],
  ['month', 'Month'],
  ['range', 'Date range'],
  ['6w', '6 Weeks'],
  ['timeline', 'Timeline'],
];
const BK_ST: [string, string][] = [
  ['work', 'Resources booked'],
  ['idle', 'Resources idle'],
  ['unplanned', 'Not booked'],
  ['leave', 'Leave'],
  ['training', 'Training'],
  ['internal', 'Internal'],
];
type Ui = BkFilter & { zoom: 'day' | 'week' | 'month'; show: string; sort: string };
const INIT: Ui = {
  v: 'week',
  q: '',
  dept: '',
  role: '',
  client: '',
  proj: '',
  st: [],
  zoom: 'day',
  show: '',
  sort: 'free',
};

export function BookingsPage() {
  const { calc: c, horizon, error, reload } = useStudio();
  const { setDate } = useWorkingDate();
  const { can } = useAuth();
  const nav = useNavigate();
  const [qs, setQs] = useSearchParams();
  const [u, setU] = useViewState<Ui>('bk', INIT);
  const pl = usePlanning();
  // Links such as /bookings?v=day&s=idle (dashboard cards) set the view and status filter once.
  useEffect(() => {
    const v = qs.get('v') as BkView | null;
    const s = qs.get('s');
    const dept = qs.get('dept');
    if (!v && s == null) return;
    // P-27: "booked" is client work plus internal work, exactly as the dashboard card counts it.
    setU({
      ...(v && VIEWS.some(([k]) => k === v) ? { v } : {}),
      ...(s != null ? { st: s ? (s === 'booked' ? ['work', 'internal'] : [s]) : [] } : {}),
      ...(s != null ? { dept: dept ?? '' } : {}),
      ...(s != null ? { client: '', proj: '', role: '', q: '' } : {}),
    });
    setQs({}, { replace: true });
  }, [qs, setQs, setU]);
  const base = useMemo(
    () => (c ? bkRows(c, { ...u, st: [], client: '', proj: '', role: '' }, roleOf) : []),
    [c, u],
  );
  const rows = useMemo(() => (c ? bkRows(c, u, roleOf) : []), [c, u]);
  if (error && !c) return <ErrorBlock message={error} onRetry={reload} />;
  if (!c || !horizon) return <LoadingBlock label="Loading bookings…" />;
  const proj = u.proj && u.client && c.PR(u.proj)?.clientId !== u.client ? '' : u.proj;
  const canBook = can('bookings.edit') || can('bookings.edit_any') || can('bookings.edit_team');
  const head = (title: string, sub: React.ReactNode) => (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">Bookings</div>
          <h1>{title}</h1>
          <div className="sub">{sub}</div>
        </div>
        <div className="acts">
          <MisExportButton />
          {canBook && (
            <button className="btn pri" onClick={() => pl.allocate()}>
              <Icon name="plus" /> Allocate
            </button>
          )}
        </div>
      </div>
      <div className="tabs big" role="tablist">
        {VIEWS.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={u.v === k}
            className={u.v === k ? 'on' : ''}
            onClick={() => setU({ v: k })}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="sec bk-ctl">
        {u.v === 'range' ? (
          <RangeBar c={c} u={u} setU={setU} />
        ) : (
          <Scrubber
            c={c}
            unit={u.v === 'month' ? 'month' : u.v === 'week' || u.v === '6w' ? 'week' : 'day'}
          />
        )}
        <FilterBar c={c} u={{ ...u, proj }} setU={setU} base={base} />
      </div>
    </>
  );
  const nobody = (
    <div className="empty">
      <b>Nobody matches these filters.</b>Clear a filter to widen the list.
    </div>
  );
  const count = (
    <span className="muted small" data-testid="bk-count">
      {plural(rows.length, 'person', 'people')}
      {bkActive(u) ? ` of ${base.length}` : ''}
    </span>
  );

  let body: React.ReactNode;
  if (u.v === 'day') {
    const iso = c.date;
    body = (
      <>
        {head(
          fmt(iso, { wd: 1, y: 1 }),
          !isWorkIso(c, iso)
            ? `${holidayName(c, iso) || 'Weekend'}: non-working day`
            : 'Who is working on what on this date',
        )}
        <div className="sec flush">
          <div className="bk-bar">
            {count}
            <Legend />
          </div>
          <div className="bk-scroll" tabIndex={0} role="region" aria-label="Booking grid">
            <table className="t" data-testid="bk-day">
              <thead>
                <tr>
                  <th className="sticky-c">Resource</th>
                  <th>Department</th>
                  <th>Skill</th>
                  <th>Level</th>
                  <th>Status</th>
                  <th>Client · Project</th>
                  <th>Producer</th>
                  <th>Lead</th>
                  <th>Booked until</th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((x) => {
                    const own = ownersFor(x.ref, x.r, c.data.projects);
                    const until =
                      x.st === ST.WORK || x.st === ST.INTERNAL || x.st === ST.LEAVE || x.st === ST.TRAINING
                        ? availability(c.M, x.r.id, iso)?.allocEnd
                        : null;
                    return (
                      <tr
                        key={x.r.id}
                        className={`click ${statusKey(x.st)}`}
                        onClick={() => nav(`/resources/${x.r.id}`)}
                      >
                        <td className="name sticky-c">
                          <span className="mini-av">{initials(x.r.name)}</span>
                          {x.r.name}
                          {x.multi ? (
                            <span className="warnmark" title="Double-booked">
                              {' '}
                              !
                            </span>
                          ) : null}
                        </td>
                        <td>{x.r.dept}</td>
                        <td className="small">{x.r.primary}</td>
                        <td>{x.r.level}</td>
                        <td onClick={(e) => (e.stopPropagation(), pl.openCell(x.r.id, iso, e.currentTarget))}>
                          <StatusTag st={x.st} refRange={x.ref} />
                        </td>
                        <td>
                          {x.st === ST.WORK ? (
                            <ClientChip
                              id={x.ref?.c}
                              extra={
                                x.ref?.p && c.PR(x.ref.p) ? (
                                  <span className="muted small"> · {c.PR(x.ref.p)!.name}</span>
                                ) : undefined
                              }
                            />
                          ) : null}
                        </td>
                        <td className="small">{own.producer}</td>
                        <td className="small">{own.leads.slice(0, 2).join(', ')}</td>
                        <td className="nowrap small">{until ? fmt(until, { wd: 1 }) : ''}</td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={9}>{nobody}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  } else if (u.v === 'week' || u.v === 'month' || u.v === 'range') {
    const [a, b] = bkPeriod(c, u);
    const days: string[] = [];
    for (let d = a; d <= b; d = addDays(d, 1)) days.push(d);
    const wk = u.v === 'week' || (u.v === 'range' && days.length <= 10);
    const stats = u.v !== 'week';
    const mm = metrics(
      c.M,
      rows.map((x) => x.r.id),
      a,
      b,
    );
    const title =
      u.v === 'range'
        ? `${fmt(a, { wd: 1 })} – ${fmt(b, { wd: 1, y: 1 })}`
        : wk
          ? `Week of ${fmt(a, { y: 1 })}`
          : monthLabel(a);
    const sub = (
      <>
        {mm.alloc} resource-days booked ·{' '}
        <span className="warnmark" style={{ fontWeight: 600 }}>
          {mm.idle} idle
        </span>{' '}
        · {mm.leave} on leave{u.v === 'week' ? '' : ` · ${mm.workingDays} working days`}
      </>
    );
    const th = (d: string) =>
      wk ? (
        <>
          {WD[dow(iso2n(d))]} {fmt(d)}
          {holidayName(c, d) ? (
            <div className="tiny" style={{ fontWeight: 500 }}>
              {holidayName(c, d)}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {u.v === 'range' && (d === a || d.slice(8) === '01') ? (
            <div className="th-mon">{MON[+d.slice(5, 7) - 1]}</div>
          ) : null}
          {+d.slice(8)}
          <div className="tiny" style={{ fontWeight: 400, opacity: 0.7 }}>
            {WD[dow(iso2n(d))]![0]}
          </div>
        </>
      );
    body = (
      <>
        {head(title, sub)}
        <div className="sec flush">
          <div className="bk-bar">
            {count}
            <Legend />
          </div>
          <div className="bk-scroll" tabIndex={0} role="region" aria-label="Booking grid">
            <table className={`cal ${wk ? 'week' : 'month'}`} data-testid="bk-cal">
              <thead>
                <tr>
                  <th className="rn">Resource</th>
                  {days.map((d) => (
                    <th
                      key={d}
                      className={`${!isWorkIso(c, d) ? 'wk' : ''} ${d === c.date ? 'sel' : ''}`}
                      onClick={() => setDate(d)}
                      style={{ cursor: 'pointer', ...(wk ? {} : { padding: '6px 0' }) }}
                      title={`${fmt(d, { wd: 1 })}${holidayName(c, d) ? ': ' + holidayName(c, d) : ''}`}
                    >
                      {th(d)}
                    </th>
                  ))}
                  {stats && (
                    <>
                      <th className="stat" title="Booked days">
                        Booked
                      </th>
                      <th className="stat" title="Idle days">
                        Idle
                      </th>
                      <th className="stat" title="Leave days">
                        Leave
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((x) => {
                    const m = stats ? metrics(c.M, [x.r.id], a, b) : null;
                    return (
                      <tr key={x.r.id}>
                        <td className="rn">
                          <div className="nm" onClick={() => nav(`/resources/${x.r.id}`)}>
                            {x.r.name}
                          </div>
                          <div className="meta">
                            {x.r.level} · {x.r.primary}
                          </div>
                        </td>
                        {days.map((d) => (
                          <td
                            key={d}
                            className={`${!isWorkIso(c, d) ? 'wk' : ''}${d === c.date ? ' sel' : ''}`}
                          >
                            <DayCell
                              c={c}
                              rid={x.r.id}
                              iso={d}
                              compact={!wk || !isWorkIso(c, d)}
                              u={u}
                              first={a}
                              onCell={pl.openCell}
                            />
                          </td>
                        ))}
                        {m && (
                          <>
                            <td className="stat">{m.alloc}</td>
                            <td className="stat" style={{ color: m.idle ? 'var(--idle)' : '' }}>
                              {m.idle}
                            </td>
                            <td className="stat">{m.leave}</td>
                          </>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="rn" />
                    <td colSpan={days.length}>{nobody}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  } else if (u.v === '6w') {
    const ids = new Set(rows.map((x) => x.r.id));
    const r6 = peopleRows(c, { ...u, client: '', sort: u.sort || 'free' }, 6).filter((x) => ids.has(x.r.id));
    body = (
      <>
        {head('Next 6 weeks', 'Who is booked, where, and when they become free')}
        <div className="sec flush">
          <div className="bk-bar">
            <div className="seg">
              {(
                [
                  ['', 'Everyone'],
                  ['free', 'Free within 6 weeks'],
                  ['idle', 'Idle now'],
                  ['booked', 'Booked all 6 weeks'],
                ] as [string, string][]
              ).map(([k, l]) => (
                <button key={k} className={u.show === k ? 'on' : ''} onClick={() => setU({ show: k })}>
                  {l}
                </button>
              ))}
            </div>
            <select
              className="inp"
              style={{ width: 'auto', height: 32 }}
              value={u.sort}
              onChange={(e) => setU({ sort: e.target.value })}
              aria-label="Sort"
            >
              <option value="free">Sort: available soonest</option>
              <option value="name">Sort: name</option>
            </select>
            <span className="muted small" style={{ marginLeft: 'auto' }}>
              {plural(r6.length, 'person', 'people')}
            </span>
          </div>
          <div className="bk-6w" data-testid="bk-6w">
            {r6.length ? <SixWeekTable c={c} rows={r6} onCell={pl.openCell} /> : nobody}
          </div>
        </div>
      </>
    );
  } else {
    const cw = { day: 30, week: 12, month: 5 }[u.zoom];
    body = (
      <>
        {head(
          'Timeline',
          `${fmt(horizon.start, { y: 1 })} – ${fmt(horizon.end, { y: 1 })} · click a bar to edit, or an empty working day to allocate`,
        )}
        <div className="sec flush">
          <div className="bk-bar">
            <div className="seg">
              {(
                [
                  ['day', 'Days'],
                  ['week', 'Weeks'],
                  ['month', 'Months'],
                ] as ['day' | 'week' | 'month', string][]
              ).map(([k, l]) => (
                <button key={k} className={u.zoom === k ? 'on' : ''} onClick={() => setU({ zoom: k })}>
                  {l}
                </button>
              ))}
            </div>
            {count}
            <Legend />
          </div>
          <div style={{ padding: '0 14px 14px' }}>
            <Timeline
              c={c}
              rows={rows}
              from={horizon.start}
              to={horizon.end}
              cw={cw}
              filter={bkActive(u) ? u : null}
              onCell={pl.openCell}
              testId="bk-timeline"
            />
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      {body}
      {pl.node}
    </>
  );
}

function RangeBar({ c, u, setU }: { c: Calc; u: Ui; setU: (p: Partial<Ui>) => void }) {
  const [a, b] = bkRange(c, u);
  const n = iso2n(b) - iso2n(a) + 1;
  let wd = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (isWorkIso(c, d)) wd++;
  const capped = !!u.to && !!u.from && iso2n(u.to) - iso2n(u.from) + 1 > RANGE_MAX;
  const preset = (k: string) => {
    const t = c.date;
    const nm = monthBounds(addDays(monthBounds(t)[1], 1));
    const p: Record<string, [string, string]> = {
      week: [weekStart(t), addDays(weekStart(t), 6)],
      '2w': [t, addDays(t, 13)],
      month: monthBounds(t),
      nmonth: nm,
      '6w': [weekStart(t), weeksEnd(c, 6)],
    };
    const [from, to] = p[k]!;
    setU({ from, to });
  };
  const shift = (k: number) => setU({ from: addDays(a, k * n), to: addDays(b, k * n) });
  return (
    <div className="rng">
      <button className="ibtn sbtn" onClick={() => shift(-1)} aria-label="Previous period">
        <Icon name="left" />
      </button>
      <div className="rng-mid">
        <div className="rng-fields">
          <label className="rng-f">
            <span>From</span>
            <input
              type="date"
              className="inp"
              value={a}
              onChange={(e) => setU({ from: e.target.value })}
              aria-label="From date"
            />
          </label>
          <span className="rng-arrow" aria-hidden="true">
            →
          </span>
          <label className="rng-f">
            <span>To</span>
            <input
              type="date"
              className="inp"
              value={b}
              min={a}
              onChange={(e) => setU({ to: e.target.value })}
              aria-label="To date"
            />
          </label>
          <div className="rng-sum">
            <b>{plural(n, 'day')}</b>
            <span>{plural(wd, 'working day')}</span>
          </div>
        </div>
        <div className="rng-presets">
          {(
            [
              ['week', 'This week'],
              ['2w', 'Next 2 weeks'],
              ['month', 'This month'],
              ['nmonth', 'Next month'],
              ['6w', 'Next 6 weeks'],
            ] as [string, string][]
          ).map(([k, l]) => (
            <button key={k} className="fchip" onClick={() => preset(k)}>
              {l}
            </button>
          ))}
          {capped ? <span className="tiny warnmark">Ranges are limited to {RANGE_MAX} days.</span> : null}
        </div>
      </div>
      <button className="ibtn sbtn" onClick={() => shift(1)} aria-label="Next period">
        <Icon name="right" />
      </button>
    </div>
  );
}

function FilterBar({
  c,
  u,
  setU,
  base,
}: {
  c: Calc;
  u: Ui;
  setU: (p: Partial<Ui>) => void;
  base: { r: { id: string; primary: string; designation: string } }[];
}) {
  const [a, b, per] = bkPeriod(c, u);
  const u0 = { ...u, st: [] as string[] };
  const cntOf = (k: string) => base.filter((x) => bkRowOk(c, { ...u0, st: [k] }, x.r.id, a, b)).length;
  const projs = c.data.projects
    .filter((p) => OPEN(p) && (!u.client || p.clientId === u.client))
    .sort((p, q) => p.name.localeCompare(q.name));
  const people = c.data.resources.filter((r) => r.status !== 'Inactive');
  const nRole = (g: string) => people.filter((r) => roleOf(r) === g).length;
  return (
    <div className="bkf">
      <div className="bkf-row">
        <input
          className="inp q"
          placeholder="Search person, skill"
          value={u.q}
          onChange={(e) => setU({ q: e.target.value })}
          aria-label="Search people"
        />
        <select
          className="inp"
          value={u.client}
          onChange={(e) => setU({ client: e.target.value, proj: '' })}
          aria-label="Client"
        >
          <option value="">All clients</option>
          {c.data.clients
            .slice()
            .sort((p, q) => p.name.localeCompare(q.name))
            .map((cl) => (
              <option key={cl.id} value={cl.id}>
                {cl.name}
              </option>
            ))}
        </select>
        <select
          className="inp"
          value={u.proj}
          onChange={(e) => setU({ proj: e.target.value })}
          aria-label="Project"
        >
          <option value="">{u.client ? 'All projects of this client' : 'All projects'}</option>
          {projs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          className="inp"
          value={u.role}
          onChange={(e) => setU({ role: e.target.value })}
          aria-label="Role"
        >
          <option value="">All roles</option>
          {ROLES.filter((g) => nRole(g)).map((g) => (
            <option key={g} value={g}>
              {g} ({nRole(g)})
            </option>
          ))}
        </select>
        <select
          className="inp"
          value={u.dept}
          onChange={(e) => setU({ dept: e.target.value })}
          aria-label="Department"
        >
          <option value="">All departments</option>
          {depts(c).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        {bkActive(u) || u.q || u.dept || u.role ? (
          <button
            className="btn sm ghost"
            onClick={() => setU({ st: [], client: '', proj: '', q: '', dept: '', role: '' })}
          >
            Clear filters
          </button>
        ) : null}
      </div>
      <div className="bkf-row">
        <span className="bkf-l">Show people {per}:</span>
        {BK_ST.map(([k, l]) => {
          const on = u.st.includes(k);
          return (
            <button
              key={k}
              className={`fchip ${k}${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => setU({ st: on ? u.st.filter((x) => x !== k) : [...u.st, k] })}
              data-testid={`chip-${k}`}
            >
              <span className="fdot" />
              {l}
              <span className="num">{cntOf(k)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
