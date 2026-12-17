/**
 * Leave (prototype VIEWS.leave): leave board (timeline of leave with ranges, zoom, search, department, "only
 * people with leave"), list (upcoming / past / all, working days, type filter) and national holidays (year
 * navigation). Leave and holidays reduce availability but are never counted as idle. Leave never removes
 * bookings. No HR approval, balances or payroll (owner instruction). Leave-tracker import is Phase 5.
 */
import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fmt, key } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, LoadingBlock } from '../../components/planning';
import { Timeline } from '../../components/schedule';
import { Icon } from '../../icons';
import { useStudio } from '../../data/studio';
import { LeaveImportButton } from '../mis/LeaveImportModal';
import { allLeave, depts, leaveRange, plural, workDaysBetween, type LeaveRangeKey } from '../../lib/calc';
import { useViewState } from '../../lib/viewState';
import { usePlanning } from './actions';
import { useLeaveScope } from './LeaveModals';

type Tab = 'board' | 'list' | 'holidays';

export function LeavePage() {
  const { calc: c, error, reload } = useStudio();
  const { can } = useAuth();
  const mayEdit = useLeaveScope();
  const pl = usePlanning();
  const [u, setU] = useViewState('lv', {
    tab: 'board' as Tab,
    when: 'upcoming' as 'upcoming' | 'past' | 'all',
    q: '',
    type: '',
    range: 'next' as LeaveRangeKey,
    who: 'onleave' as 'onleave' | 'all',
    zoom: 'day' as 'day' | 'week' | 'month',
    dept: '',
    a: '',
    b: '',
    year: '',
  });
  const [qs, setQs] = useSearchParams();
  useEffect(() => {
    const t = qs.get('tab');
    if (t === 'board' || t === 'list' || t === 'holidays') {
      setU({ tab: t });
      setQs({}, { replace: true });
    }
  }, [qs, setQs, setU]);
  const leaves = useMemo(() => (c ? allLeave(c) : []), [c]);
  if (error && !c) return <ErrorBlock message={error} onRetry={reload} />;
  if (!c) return <LoadingBlock label="Loading leave…" />;
  const canLeave = can('leave.edit');
  const canHol = can('holidays.edit');
  const q = key(u.q);
  const head = (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">People</div>
          <h1>Leave</h1>
          <div className="sub">
            Leave and national holidays reduce availability but are never counted as idle.
          </div>
        </div>
        <div className="acts">
          <LeaveImportButton />
          {canHol && (
            <button className="btn" onClick={() => pl.holiday()}>
              <Icon name="plus" /> Holiday
            </button>
          )}
          {canLeave && (
            <button className="btn pri" onClick={() => pl.leave()}>
              <Icon name="plus" /> Add leave
            </button>
          )}
        </div>
      </div>
      <div className="tabs" role="tablist">
        {(
          [
            ['board', 'Leave board'],
            ['list', 'List'],
            ['holidays', 'National holidays'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={u.tab === k}
            className={u.tab === k ? 'on' : ''}
            onClick={() => setU({ tab: k })}
          >
            {l}
          </button>
        ))}
      </div>
    </>
  );
  let body: React.ReactNode;
  if (u.tab === 'board') {
    const [a, b] = leaveRange(c, u);
    const inRange = leaves.filter((x) => x.a.e >= a && x.a.s <= b);
    const onLeave = new Set(inRange.map((x) => x.r.id));
    const firstOf = new Map<string, string>();
    for (const x of leaves) if (x.a.e >= a && !firstOf.has(x.r.id)) firstOf.set(x.r.id, x.a.s);
    let people = c.data.resources.filter(
      (r) => r.status !== 'Inactive' && (!q || key(r.name).includes(q)) && (!u.dept || r.dept === u.dept),
    );
    if (u.who === 'onleave') people = people.filter((r) => onLeave.has(r.id));
    people.sort(
      (x, y) =>
        (firstOf.get(x.id) ?? '~').localeCompare(firstOf.get(y.id) ?? '~') || x.name.localeCompare(y.name),
    );
    const cw = { day: 30, week: 14, month: 6 }[u.zoom];
    body = (
      <div className="sec">
        <div className="filters">
          <div className="seg">
            {(
              [
                ['next', 'Next 10 weeks'],
                ['month', 'This month'],
                ['3m', '3 months'],
                ['custom', 'Custom'],
              ] as [LeaveRangeKey, string][]
            ).map(([k, l]) => (
              <button key={k} className={u.range === k ? 'on' : ''} onClick={() => setU({ range: k })}>
                {l}
              </button>
            ))}
          </div>
          {u.range === 'custom' && (
            <>
              <input
                type="date"
                className="inp"
                value={a}
                onChange={(e) => setU({ a: e.target.value })}
                aria-label="From"
              />
              <span className="muted">to</span>
              <input
                type="date"
                className="inp"
                value={b}
                onChange={(e) => setU({ b: e.target.value })}
                aria-label="To"
              />
            </>
          )}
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
          <input
            className="inp q"
            placeholder="Search person"
            value={u.q}
            onChange={(e) => setU({ q: e.target.value })}
            aria-label="Search person"
          />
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
          <select
            className="inp"
            value={u.who}
            onChange={(e) => setU({ who: e.target.value as 'onleave' | 'all' })}
            aria-label="Who"
          >
            <option value="onleave">Only people with leave</option>
            <option value="all">Everyone</option>
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {plural(people.length, 'person', 'people')}
          </span>
        </div>
        <Timeline
          c={c}
          rows={people.map((r) => ({ r }))}
          from={a}
          to={b}
          cw={cw}
          mode="leave"
          testId="leave-board"
          onLeaveBar={(rid, id) => canLeave && pl.leave(rid, undefined, id)}
          onEmpty={(rid, iso) => {
            const r = c.R(rid);
            if (r && mayEdit(r)) pl.leave(rid, iso);
          }}
        />
        <div className="legend-row" style={{ marginTop: 10 }}>
          <span>
            <span className="sw" style={{ background: 'var(--lv-bar)' }} />
            Leave
          </span>
          <span>
            <span className="sw" style={{ background: 'var(--lv-half)' }} />
            Half day
          </span>
          <span>
            <span className="sw" style={{ background: 'var(--hol)' }} />
            National holiday
          </span>
          <span>
            <span className="sw off" />
            Weekend
          </span>
          <span className="muted">
            {canLeave ? 'Click an empty day to add leave · click a bar to edit it' : 'Read only'}
          </span>
        </div>
      </div>
    );
  } else if (u.tab === 'holidays') {
    const years = [
      ...new Set([...c.data.settings.holidays.map((h) => h.d.slice(0, 4)), c.date.slice(0, 4)]),
    ].sort();
    const yr = u.year || c.date.slice(0, 4);
    const hol = c.data.settings.holidays
      .filter((h) => h.d.startsWith(yr))
      .sort((x, y) => (x.d < y.d ? -1 : 1));
    body = (
      <div className="sec" data-testid="holidays">
        <div className="sec-h">
          <h2>National holidays</h2>
          <div className="seg" role="group" aria-label="Year">
            <button onClick={() => setU({ year: String(+yr - 1) })} aria-label="Previous year">
              <Icon name="left" />
            </button>
            <button className="on" data-testid="holiday-year">
              {yr}
            </button>
            <button onClick={() => setU({ year: String(+yr + 1) })} aria-label="Next year">
              <Icon name="right" />
            </button>
          </div>
          <span className="count-pill">
            {hol.length} in {yr}
          </span>
          <div className="acts">
            {canHol && (
              <button className="btn sm pri" onClick={() => pl.holiday()}>
                <Icon name="plus" /> Add holiday
              </button>
            )}
          </div>
        </div>
        <div className="small muted" style={{ margin: '-4px 0 10px' }}>
          Add next year’s holidays at the start of each year. Nobody is counted as idle on a holiday. Past
          holidays are kept; changing one needs a reason.
          {years.length > 1 ? ` Years with holidays: ${years.join(', ')}.` : ''}
        </div>
        <table className="t" style={{ maxWidth: 760 }}>
          <tbody>
            {hol.length ? (
              hol.map((h) => (
                <tr key={h.d} style={h.d < c.today ? { opacity: 0.55 } : undefined}>
                  <td className="nowrap num" style={{ width: 180 }}>
                    <span className="hol-dot" />
                    {fmt(h.d, { wd: 1, y: 1 })}
                  </td>
                  <td>{h.label}</td>
                  <td className="right nowrap">
                    {canHol && (
                      <button className="btn sm" onClick={() => pl.holiday(h.d)}>
                        <Icon name="edit" /> Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="muted">No holidays in {yr}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  } else {
    let list = leaves.filter(
      (x) =>
        (u.when === 'all' ? true : u.when === 'upcoming' ? x.a.e >= c.date : x.a.e < c.date) &&
        (!q || key(x.r.name).includes(q)) &&
        (!u.type || (x.a.lt || 'Leave') === u.type),
    );
    if (u.when === 'past') list = list.slice().reverse();
    const types = [...new Set(leaves.map((x) => x.a.lt || 'Leave'))].sort();
    body = (
      <div className="sec">
        <div className="filters">
          <div className="seg">
            {(
              [
                ['upcoming', 'Upcoming'],
                ['past', 'Past'],
                ['all', 'All'],
              ] as ['upcoming' | 'past' | 'all', string][]
            ).map(([k, l]) => (
              <button key={k} className={u.when === k ? 'on' : ''} onClick={() => setU({ when: k })}>
                {l}
              </button>
            ))}
          </div>
          <input
            className="inp q"
            placeholder="Search person"
            value={u.q}
            onChange={(e) => setU({ q: e.target.value })}
            aria-label="Search person"
          />
          <select
            className="inp"
            value={u.type}
            onChange={(e) => setU({ type: e.target.value })}
            aria-label="Leave type"
          >
            <option value="">All leave types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {plural(list.length, 'entry', 'entries')}
          </span>
        </div>
        <div className="tw" tabIndex={0} style={{ maxHeight: 'calc(100vh - 330px)' }}>
          <table className="t" data-testid="leave-list">
            <thead>
              <tr>
                <th>Person</th>
                <th>From</th>
                <th>To</th>
                <th className="right">Working days</th>
                <th>Type</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.length ? (
                list.map((x) => (
                  <tr key={x.r.id + x.a.id}>
                    <td className="name">
                      <Link to={`/resources/${x.r.id}`}>{x.r.name}</Link>
                    </td>
                    <td className="nowrap">{fmt(x.a.s, { wd: 1 })}</td>
                    <td className="nowrap">{fmt(x.a.e, { wd: 1, y: 1 })}</td>
                    <td className="right num">
                      {x.a.lt === 'Half Day' ? '½' : workDaysBetween(c, x.a.s, x.a.e)}
                    </td>
                    <td className="small">{x.a.lt || 'Leave'}</td>
                    <td className="small muted">{x.a.note || ''}</td>
                    <td className="right nowrap">
                      {mayEdit(x.r) && (
                        <button className="btn sm" onClick={() => pl.leave(x.r.id, undefined, x.a.id)}>
                          <Icon name="edit" /> Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>
                    <div className="empty">
                      <b>No leave here.</b>
                      {canLeave ? 'Add leave with the button above.' : ''}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return (
    <>
      {head}
      {body}
      {pl.node}
    </>
  );
}
