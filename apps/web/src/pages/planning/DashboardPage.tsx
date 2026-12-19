/**
 * Studio dashboard (prototype VIEWS.dashboard): time jogger, headline cards, "Studio over time" in six styles,
 * who is idle / on leave, becoming free, upcoming leave and needs attention — plus the Phase 4 additions the
 * owner listed: artist / animator load, active projects and clients, upcoming joiners and people serving
 * notice, and a department filter. Every figure is computed by lib/calc.ts from the one engine matrix, so it
 * reconciles with Bookings, Load, Idle analysis, Leave and the profiles.
 *
 * Headcount (people today) vs utilisation (load %, working days ÷ scheduled days) are labelled separately.
 */
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmt } from '@pulse/core';
import type { ChartStyle } from '@pulse/shared';
import { useAuth } from '../../auth/AuthContext';
import { useWorkingDate } from '../../components/WorkingDate';
import { ErrorBlock, initials, LoadingBlock } from '../../components/planning';
import { Scrubber } from '../../components/schedule';
import { GICON, GSTYLES, StudioGraph, type GraphRange } from '../../components/StudioGraph';
import { Icon } from '../../icons';
import { useStudio } from '../../data/studio';
import {
  attention,
  availSoon,
  dashboardFigures,
  depts,
  holidayName,
  isWorkIso,
  leavingSoon,
  plural,
  refLabel,
  stLabel,
  upcomingJoiners,
  upcomingLeave,
  whoData,
  type Calc,
  type WhoScope,
} from '../../lib/calc';
import { useViewState } from '../../lib/viewState';
import { usePlanning } from './actions';

export function DashboardPage() {
  const { calc: c, horizon, error, reload } = useStudio();
  const { setDate } = useWorkingDate();
  const { can, me, setPreferences } = useAuth();
  const nav = useNavigate();
  const [u, setU] = useViewState('dash', { range: 'all' as GraphRange, who: 'day' as WhoScope, dept: '' });
  const gs: ChartStyle = me?.preferences.chartStyle ?? 'weekly';
  const pl = usePlanning();
  const f = useMemo(() => (c ? dashboardFigures(c, u.dept) : null), [c, u.dept]);
  if (error && !c) return <ErrorBlock message={error} onRetry={reload} />;
  if (!c || !f || !horizon) return <LoadingBlock label="Loading the studio…" />;
  const iso = c.date;
  const off = !isWorkIso(c, iso);
  const inDept = (r: { dept: string }) => !u.dept || r.dept === u.dept;
  const dq = u.dept ? `&dept=${encodeURIComponent(u.dept)}` : '';
  const av = availSoon(c).filter((x) => inDept(x.r));
  const lv = upcomingLeave(c).filter((x) => inDept(x.r));
  const at = attention(c);
  const joiners = upcomingJoiners(c).filter(inDept);
  const leaving = leavingSoon(c).filter(inDept);
  const canBook = can('bookings.edit') || can('bookings.edit_any') || can('bookings.edit_team');
  const card = (
    cls: string,
    n: number | string,
    label: string,
    go: string,
    sub?: string,
    testId?: string,
  ) => (
    <Link className={`scard ${cls}`} to={go} data-testid={testId}>
      <span className="scard-l">{label}</span>
      <span className="scard-n">
        <span className="num">{typeof n === 'number' ? n.toLocaleString() : n}</span>
      </span>
      {sub ? <span className="scard-s">{sub}</span> : null}
    </Link>
  );
  return (
    <>
      <div className="page-h" data-testid="dashboard">
        <div>
          <div className="eyebrow">
            {off ? holidayName(c, iso) || 'Weekend' : iso === c.today ? 'Today' : 'Selected day'}
          </div>
          <h1>{fmt(iso, { wd: 1, y: 1 })}</h1>
          <div className="sub">
            {plural(f.total, 'person', 'people')} in {u.dept ? `the ${u.dept} department` : 'the studio'} ·{' '}
            {f.pctBooked}% booked
          </div>
        </div>
        <div className="acts">
          <select
            className="inp"
            style={{ width: 'auto', height: 36 }}
            value={u.dept}
            onChange={(e) => setU({ dept: e.target.value })}
            aria-label="Department"
            data-testid="dash-dept"
          >
            <option value="">All departments</option>
            {depts(c).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <Link className="btn" to="/bookings?v=6w">
            <Icon name="week" /> 6 weeks
          </Link>
          {canBook && (
            <button className="btn pri" onClick={() => pl.allocate()}>
              <Icon name="plus" /> Allocate
            </button>
          )}
        </div>
      </div>
      <div className="sec jog-sec">
        <Scrubber
          c={c}
          unit="day"
          hint="Drag to see the studio on any day. Cards, chart and lists all follow."
        />
      </div>
      <div className="scards" data-testid="dash-cards">
        {/* P-27 (owner, 2026-12-17): every drill-down shows exactly the population its card counts, under the
            same date and department filter. Booked = client + internal work. */}
        {card('total', f.total, 'Total resources', '/resources', 'People who have joined', 'card-total')}
        {card(
          'booked',
          f.booked,
          'Resources Booked',
          `/bookings?v=day&s=booked${dq}`,
          `${f.pctBooked}% of the studio`,
          'card-booked',
        )}
        {card(
          'idle',
          f.idle,
          'Resources Idle',
          `/bookings?v=day&s=idle${dq}`,
          f.idle ? 'Available for projects' : 'Everyone is busy',
          'card-idle',
        )}
        {card(
          'training',
          f.training,
          'Training',
          `/bookings?v=day&s=training${dq}`,
          undefined,
          'card-training',
        )}
        {card(
          'leave',
          f.leave,
          'Leave',
          '/leave',
          `${lv.filter((x) => x.a.s > iso).length} upcoming`,
          'card-leave',
        )}
      </div>
      <div
        className="scards"
        style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))' }}
        data-testid="dash-capacity"
      >
        {card(
          'booked',
          `${f.artistLoad}%`,
          'Artist load',
          '/load',
          `average of ${plural(f.artists, 'artist')} · next 4 weeks`,
          'card-artist-load',
        )}
        {card(
          'booked',
          `${f.animatorLoad}%`,
          'Animator load',
          '/load',
          `average of ${plural(f.animators, 'animator')} · next 4 weeks`,
          'card-animator-load',
        )}
        {card('plain', f.activeProjects, 'Active projects', '/projects', undefined, 'card-projects')}
        {card(
          'plain',
          f.clientsToday,
          'Clients booked today',
          '/projects',
          'clients with someone booked',
          'card-clients',
        )}
        {card(
          f.idleDays ? 'idle' : 'plain',
          `${f.bookedDays}/${f.capacityDays}`,
          'Booked resource-days',
          '/reports?tab=idle',
          `next 4 weeks · ${f.workingDays} working days · ${f.idleDays} idle`,
          'card-capacity',
        )}
      </div>
      <div className="sec graph-sec">
        <div className="sec-h">
          <h2>Studio over time</h2>
          <span className="muted small">
            Hover for numbers. Click a day or week to see who is idle and on leave.
          </span>
          <div className="acts">
            <div className="seg">
              {(
                [
                  ['past', 'Last 3 months'],
                  ['all', 'All'],
                  ['next', 'Next 3 months'],
                ] as [GraphRange, string][]
              ).map(([k, l]) => (
                <button key={k} className={u.range === k ? 'on' : ''} onClick={() => setU({ range: k })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="gstyles" role="tablist" aria-label="Chart style">
          {GSTYLES.map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={gs === k}
              className={gs === k ? 'on' : ''}
              onClick={() => setPreferences({ chartStyle: k })}
            >
              <span dangerouslySetInnerHTML={{ __html: GICON[k] }} />
              <span>{l}</span>
            </button>
          ))}
        </div>
        <StudioGraph
          c={c}
          style={gs}
          range={u.range}
          start={horizon.start}
          dataEnd={horizon.dataEnd}
          onPick={(d, scope) => {
            setU({ who: scope });
            setDate(d);
          }}
        />
        <div className="legend-row" style={{ marginTop: 8 }}>
          <span>
            <span className="sw" style={{ background: 'var(--booked)' }} />
            Resources Booked
          </span>
          <span>
            <span className="sw idle" />
            Resources Idle
          </span>
          <span>
            <span className="sw leave-st" />
            Leave
          </span>
          <span className="muted">
            Dashed line = today · outlined = selected {gs === 'weekly' ? 'week' : 'day'}
          </span>
        </div>
      </div>
      <WhoIdle c={c} scope={u.who} dept={u.dept} setScope={(who) => setU({ who })} />
      <div className="cols c3">
        <div className="sec" style={{ margin: 0 }}>
          <div className="sec-h">
            <h2>Becoming free</h2>
            <Link className="btn sm acts" to="/bookings?v=6w">
              6 weeks
            </Link>
          </div>
          {av.length ? (
            <table className="t">
              <tbody>
                {av.slice(0, 7).map((x) => (
                  <tr key={x.r.id} className="click" onClick={() => nav(`/resources/${x.r.id}`)}>
                    <td className="name">
                      {x.r.name}
                      <div className="tiny muted" style={{ fontWeight: 400 }}>
                        {refLabel(c, x.ref) || stLabel(x.st)}
                      </div>
                    </td>
                    <td className="right nowrap">
                      <b>{fmt(x.a.freeFrom, { wd: 1 })}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty small">Nobody frees up in the next 6 weeks.</div>
          )}
        </div>
        <div className="sec" style={{ margin: 0 }}>
          <div className="sec-h">
            <h2>Upcoming leave</h2>
            <Link className="btn sm acts" to="/leave">
              Leave board
            </Link>
          </div>
          {lv.length ? (
            <table className="t">
              <tbody>
                {lv.slice(0, 7).map((x) => (
                  <tr key={x.r.id + x.a.id} className="click" onClick={() => nav(`/resources/${x.r.id}`)}>
                    <td className="name">
                      {x.r.name}
                      <div className="tiny muted" style={{ fontWeight: 400 }}>
                        {x.a.lt || 'Leave'}
                      </div>
                    </td>
                    <td className="right nowrap small">
                      {fmt(x.a.s)}
                      {x.a.e !== x.a.s ? ' – ' + fmt(x.a.e) : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty small">No leave in the next 6 weeks.</div>
          )}
        </div>
        <div className="sec" style={{ margin: 0 }}>
          <div className="sec-h">
            <h2>Needs attention</h2>
            <span className="count-pill">{at.length}</span>
          </div>
          {at.length ? (
            at.slice(0, 6).map((x, i) => (
              <div key={i} className="att" onClick={() => nav(x.go ?? `/resources/${x.rid}`)} role="link">
                <span className={`dot ${x.sev}`} />
                <span style={{ flex: 1 }}>
                  <b>{x.title}</b>
                  {x.who ? ' · ' + x.who : ''}
                  <div className="tiny muted">{x.text}</div>
                </span>
              </div>
            ))
          ) : (
            <div className="empty small">Nothing needs attention.</div>
          )}
        </div>
      </div>
      <div className="cols c2" style={{ marginTop: 16 }}>
        <div className="sec" style={{ margin: 0 }} data-testid="joiners">
          <div className="sec-h">
            <h2>Joining soon</h2>
            <span className="count-pill">{joiners.length}</span>
          </div>
          {joiners.length ? (
            <table className="t">
              <tbody>
                {joiners.map((r) => (
                  <tr key={r.id} className="click" onClick={() => nav(`/resources/${r.id}`)}>
                    <td className="name">
                      {r.name}
                      <div className="tiny muted" style={{ fontWeight: 400 }}>
                        {r.level} · {r.primary} · not counted in capacity before joining
                      </div>
                    </td>
                    <td className="right nowrap">
                      <span className="tag">Joins {fmt(r.joining, { wd: 1 })}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty small">Nobody joins in the next 6 weeks.</div>
          )}
        </div>
        <div className="sec" style={{ margin: 0 }} data-testid="leaving">
          <div className="sec-h">
            <h2>Serving notice</h2>
            <span className="count-pill">{leaving.length}</span>
          </div>
          {leaving.length ? (
            <table className="t">
              <tbody>
                {leaving.map((r) => (
                  <tr key={r.id} className="click" onClick={() => nav(`/resources/${r.id}`)}>
                    <td className="name">
                      {r.name}
                      <div className="tiny muted" style={{ fontWeight: 400 }}>
                        {r.level} · {r.primary} · bookable until the exit date
                      </div>
                    </td>
                    <td className="right nowrap">
                      <span className="tag" style={{ color: 'var(--idle-ink)' }}>
                        Leaving on {fmt(r.exit, { wd: 1 })}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty small">Nobody leaves in the next 6 weeks.</div>
          )}
        </div>
      </div>
      {pl.node}
    </>
  );
}

function WhoIdle({
  c,
  scope,
  dept,
  setScope,
}: {
  c: Calc;
  scope: WhoScope;
  dept: string;
  setScope: (s: WhoScope) => void;
}) {
  const nav = useNavigate();
  const w0 = whoData(c, scope);
  const w = {
    ...w0,
    idle: w0.idle.filter((x) => !dept || x.r.dept === dept),
    leave: w0.leave.filter((x) => !dept || x.r.dept === dept),
  };
  const idleDays = w.idle.reduce((s, x) => s + x.days, 0);
  const leaveDays = w.leave.reduce((s, x) => s + x.days, 0);
  const day = w.sc === 'day';
  const nm = (r: { name: string; primary: string; level: string }) => (
    <>
      <span className="mini-av">{initials(r.name)}</span>
      <span>
        <b>{r.name}</b>
        <span className="tiny muted">{[r.primary, r.level].filter(Boolean).join(' · ')}</span>
      </span>
    </>
  );
  const col = (
    cls: 'idle' | 'leave',
    title: string,
    n: number,
    nDays: number,
    items: React.ReactNode,
    empty: string,
  ) => (
    <div className={`who-col ${cls}`} data-testid={`who-${cls}`}>
      <div className="who-h">
        <span className="who-big">{n}</span>
        <span>
          <b>{title}</b>
          <span className="tiny muted">
            {day
              ? n === 1
                ? 'person'
                : 'people'
              : `${n === 1 ? 'person' : 'people'} · ${nDays} ${cls} day${nDays === 1 ? '' : 's'} over ${w.wd} working days`}
          </span>
        </span>
      </div>
      {n ? <ul className="who-list">{items}</ul> : <div className="empty small">{empty}</div>}
    </div>
  );
  return (
    <div className="sec who-sec" id="who">
      <div className="sec-h">
        <h2>Resources idle and on leave</h2>
        <span className="muted small">
          {w.label}
          {day && !isWorkIso(c, c.date) ? ' · non-working day' : ''}
        </span>
        <div className="acts">
          <div className="seg">
            {(
              [
                ['day', 'Selected day'],
                ['week', 'That week'],
                ['4w', 'Next 4 weeks'],
              ] as [WhoScope, string][]
            ).map(([k, l]) => (
              <button key={k} className={w.sc === k ? 'on' : ''} onClick={() => setScope(k)}>
                {l}
              </button>
            ))}
          </div>
          <Link className="btn sm" to="/reports?tab=idle">
            Idle analysis
          </Link>
        </div>
      </div>
      <div className="who-grid">
        {col(
          'idle',
          'Resources Idle',
          w.idle.length,
          idleDays,
          w.idle.map((x) => (
            <li key={x.r.id} onClick={() => nav(`/resources/${x.r.id}`)}>
              {nm(x.r)}
              <span className="who-r">
                {day ? (
                  <>
                    <span className="tiny muted">Idle since {fmt(x.since)}</span>
                    <span className="small">
                      {x.next ? (
                        <>
                          Booked from <b>{fmt(x.next)}</b>
                        </>
                      ) : (
                        <b className="warnmark">No booking yet</b>
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    <b className="who-n idle">{x.days}</b>
                    <span className="tiny muted">idle day{x.days > 1 ? 's' : ''}</span>
                  </>
                )}
              </span>
            </li>
          )),
          'Nobody is idle. Everyone is booked.',
        )}
        {col(
          'leave',
          'On leave',
          w.leave.length,
          leaveDays,
          w.leave.map((x) => (
            <li key={x.r.id} onClick={() => nav(`/resources/${x.r.id}`)}>
              {nm(x.r)}
              <span className="who-r">
                {day ? (
                  <>
                    <span className="tiny muted">{x.ref?.lt || 'Leave'}</span>
                    <span className="small">
                      {x.ref
                        ? x.ref.s === x.ref.e
                          ? 'Today only'
                          : `${fmt(x.ref.s)} – ${fmt(x.ref.e)}`
                        : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <b className="who-n">{x.days}</b>
                    <span className="tiny muted">leave day{x.days > 1 ? 's' : ''}</span>
                  </>
                )}
              </span>
            </li>
          )),
          'Nobody is on leave.',
        )}
      </div>
    </div>
  );
}
