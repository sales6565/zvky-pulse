/**
 * Reports (prototype VIEWS.reports). Idle analysis (X5): every signed-in user with `idle.view` (all roles by
 * default) sees it read-only — who is idle, who was, who is about to be. It shows work data only (names,
 * department, skill, level, dates); no contact or HR details. Allocation shortcuts appear only for people the
 * user may book. The executive report (Phase 6) opens only for people on its access list; the server refuses
 * its data to everyone else (pages/reports/ExecutiveReport.tsx).
 */
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fmt } from '@pulse/core';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, LoadingBlock } from '../../components/planning';
import { Icon } from '../../icons';
import { useStudio } from '../../data/studio';
import { activeRes, depts, idleData, plural, type Calc, type IdlePeriodKey } from '../../lib/calc';
import { useViewState } from '../../lib/viewState';
import { useBookingRules } from './AllocateDrawer';
import { usePlanning } from './actions';
import { MisActions } from '../mis/MisExportModal';
import { ExecutiveReport } from '../reports/ExecutiveReport';

export function ReportsPage() {
  const { calc: c, error, reload } = useStudio();
  const { me } = useAuth();
  const [qs, setQs] = useSearchParams();
  const [u, setU] = useViewState('rep', { tab: 'idle' as 'exec' | 'idle' });
  useEffect(() => {
    const t = qs.get('tab');
    if (t === 'idle' || t === 'exec') {
      setU({ tab: t });
      setQs({}, { replace: true });
    }
  }, [qs, setQs, setU]);
  if (error && !c) return <ErrorBlock message={error} onRetry={reload} />;
  if (!c) return <LoadingBlock label="Loading reports…" />;
  const exec = !!me?.executiveAccess;
  const tabs = (
    <div className="tabs big no-print" role="tablist">
      <button
        role="tab"
        aria-selected={u.tab === 'exec'}
        className={u.tab === 'exec' ? 'on' : ''}
        onClick={() => setU({ tab: 'exec' })}
      >
        {exec ? null : <Icon name="lock" />} Executive report
      </button>
      <button
        role="tab"
        aria-selected={u.tab === 'idle'}
        className={u.tab === 'idle' ? 'on' : ''}
        onClick={() => setU({ tab: 'idle' })}
      >
        Idle analysis
      </button>
    </div>
  );
  if (u.tab === 'exec')
    return (
      <>
        <div className="page-h no-print">
          <div>
            <div className="eyebrow">Reports</div>
            <h1>Executive report</h1>
            <div className="sub">{fmt(c.date, { wd: 1, y: 1 })}</div>
          </div>
          <div className="acts">
            <MisActions />
          </div>
        </div>
        {tabs}
        {exec ? (
          <ExecutiveReport date={c.date} />
        ) : (
          <div className="sec lock" data-testid="exec-locked">
            <div className="lock-ic">
              <Icon name="lock" size={28} />
            </div>
            <h2>The executive report is restricted</h2>
            <p className="muted">
              Only people on its access list can open it. A Super Administrator who manages executive access
              can add you.
            </p>
          </div>
        )}
      </>
    );
  return (
    <>
      <div className="page-h no-print">
        <div>
          <div className="eyebrow">Reports</div>
          <h1>Idle analysis</h1>
          <div className="sub">
            Who is idle, who was, and who is about to be. Weekends, holidays and leave are never counted as
            idle.
          </div>
        </div>
        <div className="acts">
          <MisActions />
        </div>
      </div>
      {tabs}
      <IdleAnalysis c={c} />
    </>
  );
}

function IdleAnalysis({ c }: { c: Calc }) {
  const nav = useNavigate();
  const rules = useBookingRules();
  const pl = usePlanning();
  const [u, setU] = useViewState('idle', { p: 'tm' as IdlePeriodKey, dept: '', a: '', b: '' });
  const d = idleData(c, u);
  const peak = d.perDay.slice().sort((x, y) => y.c - x.c)[0];
  const future = d.b >= c.date;
  const maxDept = Math.max(1, d.byDept[0]?.[1].d ?? 1);
  const canAlloc = (r: { id: string }) => {
    const res = c.R(r.id);
    return !!res && (rules.editAny || rules.canEdit) && rules.inScope(res);
  };
  return (
    <>
      <div className="sec" data-testid="idle-analysis">
        <div className="filters">
          <div className="seg">
            {(
              [
                ['l30', 'Last 30 days'],
                ['lm', 'Last month'],
                ['tm', 'This month'],
                ['n30', 'Next 30 days'],
                ['n60', 'Next 60 days'],
                ['custom', 'Custom'],
              ] as [IdlePeriodKey, string][]
            ).map(([k, l]) => (
              <button key={k} className={u.p === k ? 'on' : ''} onClick={() => setU({ p: k })}>
                {l}
              </button>
            ))}
          </div>
          {u.p === 'custom' && (
            <>
              <input
                type="date"
                className="inp"
                value={d.a}
                onChange={(e) => setU({ a: e.target.value })}
                aria-label="From"
              />
              <span className="muted">to</span>
              <input
                type="date"
                className="inp"
                value={d.b}
                onChange={(e) => setU({ b: e.target.value })}
                aria-label="To"
              />
            </>
          )}
          <select
            className="inp"
            value={u.dept}
            onChange={(e) => setU({ dept: e.target.value })}
            aria-label="Department"
          >
            <option value="">All departments</option>
            {depts(c).map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {d.label}: {fmt(d.a)} – {fmt(d.b, { y: 1 })}
          </span>
        </div>
        <div className="scards" style={{ margin: '4px 0 16px' }}>
          <div className="scard idle">
            <span className="scard-l">Resources Idle today</span>
            <span className="scard-n" data-testid="idle-now">
              {d.idleNow.length}
            </span>
            <span className="scard-s">{fmt(c.date, { wd: 1 })}</span>
          </div>
          <div className="scard idle">
            <span className="scard-l">Idle resource-days</span>
            <span className="scard-n" data-testid="idle-days">
              {d.tot.idle}
            </span>
            <span className="scard-s">in the period</span>
          </div>
          <div className="scard total">
            <span className="scard-l">People with idle days</span>
            <span className="scard-n">{d.per.length}</span>
            <span className="scard-s">
              of {activeRes(c).filter((r) => !u.dept || r.dept === u.dept).length}
            </span>
          </div>
          <div className="scard total">
            <span className="scard-l">Busiest idle day</span>
            <span className="scard-n">{peak ? peak.c : 0}</span>
            <span className="scard-s">{peak && peak.c ? fmt(peak.iso, { wd: 1 }) : '—'}</span>
          </div>
          <div className={`scard ${future ? 'total' : 'plain'}`}>
            <span className="scard-l">Not booked yet</span>
            <span className="scard-n">{d.tot.unplanned}</span>
            <span className="scard-s">resource-days with nothing planned</span>
          </div>
        </div>
        <h3>Idle people per working day</h3>
        <IdleChart c={c} perDay={d.perDay} />
      </div>
      <div className="cols c2">
        <div className="sec">
          <div className="sec-h">
            <h2>Who has been idle</h2>
            <span className="count-pill">{d.per.length}</span>
          </div>
          <div className="tw" tabIndex={0} style={{ maxHeight: 420 }}>
            <table className="t">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Dept</th>
                  <th>Level</th>
                  <th className="right">Idle days</th>
                  <th className="right">Longest run</th>
                  <th>First idle</th>
                </tr>
              </thead>
              <tbody>
                {d.per.length ? (
                  d.per.map((x) => (
                    <tr key={x.r.id} className="click idle" onClick={() => nav(`/resources/${x.r.id}`)}>
                      <td className="name">
                        {x.r.name}
                        <div className="tiny muted" style={{ fontWeight: 400 }}>
                          {x.r.primary}
                        </div>
                      </td>
                      <td>{x.r.dept}</td>
                      <td className="small">{x.r.level}</td>
                      <td className="right num" style={{ color: 'var(--idle-ink)' }}>
                        <b>{x.d}</b>
                      </td>
                      <td className="right num">{x.best}d</td>
                      <td className="small nowrap">{fmt(x.first)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className="empty">No idle days in this period.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <div className="sec">
            <div className="sec-h">
              <h2>Idle by department</h2>
            </div>
            <table className="t">
              <tbody>
                {d.byDept.length ? (
                  d.byDept.map(([k, v]) => (
                    <tr key={k}>
                      <td className="name">{k}</td>
                      <td className="right small">{plural(v.n, 'person', 'people')}</td>
                      <td className="right num" style={{ color: 'var(--idle-ink)' }}>
                        <b>{v.d}</b> days
                      </td>
                      <td style={{ width: '40%' }}>
                        <div className="capbar">
                          <i style={{ width: `${(v.d / maxDept) * 100}%`, background: 'var(--idle)' }} />
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="muted">No idle days.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="sec">
            <div className="sec-h">
              <h2>Idle now</h2>
              <span className="count-pill">{d.idleNow.length}</span>
            </div>
            {d.idleNow.length ? (
              <table className="t">
                <tbody>
                  {d.idleNow.map((r) => (
                    <tr key={r.id}>
                      <td className="name">
                        <Link to={`/resources/${r.id}`}>{r.name}</Link>
                        <div className="tiny muted" style={{ fontWeight: 400 }}>
                          {r.dept} · {r.primary} · {r.level}
                        </div>
                      </td>
                      <td className="right">
                        {canAlloc(r) ? (
                          <button className="btn sm" onClick={() => pl.allocate({ rids: [r.id], s: c.date })}>
                            <Icon name="plus" /> Allocate
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">Nobody is idle today.</div>
            )}
          </div>
          <div className="sec">
            <div className="sec-h">
              <h2>Going to become idle</h2>
              <span className="muted small">next 45 days</span>
            </div>
            {d.upcoming.length ? (
              <table className="t">
                <tbody>
                  {d.upcoming.map((x) => (
                    <tr key={x.r.id} className="click" onClick={() => nav(`/resources/${x.r.id}`)}>
                      <td className="name">
                        {x.r.name}
                        <div className="tiny muted" style={{ fontWeight: 400 }}>
                          now: {x.from || '—'}
                        </div>
                      </td>
                      <td className="right nowrap">
                        <b style={{ color: 'var(--idle-ink)' }}>Available from {fmt(x.first, { wd: 1 })}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">Nobody is planned to become idle.</div>
            )}
          </div>
        </div>
      </div>
      {pl.node}
    </>
  );
}

function IdleChart({ c, perDay }: { c: Calc; perDay: { iso: string; c: number }[] }) {
  if (!perDay.length)
    return (
      <div className="graph small-g" data-testid="idle-chart">
        <div className="empty small">No working days in this period.</div>
      </div>
    );
  const max = Math.max(1, ...perDay.map((x) => x.c));
  const W = 900,
    H = 150,
    h = 120,
    bw = W / perDay.length;
  const step = Math.ceil(perDay.length / 8);
  return (
    <div className="graph small-g" data-testid="idle-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        style={{ width: '100%', height: 150, display: 'block', color: 'var(--ink)' }}
        role="img"
        aria-label="Idle people per working day"
      >
        {[0.5, 1].map((g) => (
          <g key={g}>
            <line x1="0" x2={W} y1={h - h * g} y2={h - h * g} stroke="currentColor" strokeOpacity=".08" />
            <text x="3" y={h - h * g + 11} fontSize="10" fill="currentColor" fillOpacity=".45">
              {Math.round(max * g)}
            </text>
          </g>
        ))}
        <g className="graph-g">
          {perDay.map((x, k) => {
            const hh = (x.c / max) * h;
            return (
              <rect
                key={x.iso}
                x={k * bw + (bw > 4 ? 1 : 0)}
                y={h - hh}
                width={Math.max(1, bw - (bw > 4 ? 2 : 0))}
                height={hh}
                rx={bw > 8 ? 2 : 0}
                fill="var(--idle)"
                opacity={x.iso < c.today ? 0.6 : 1}
              >
                <title>
                  {fmt(x.iso, { wd: 1 })}: {x.c} idle
                </title>
              </rect>
            );
          })}
        </g>
        {perDay.map((x, k) =>
          k % step === 0 ? (
            <text key={x.iso} x={k * bw + 2} y={H - 6} fontSize="11" fill="currentColor" fillOpacity=".6">
              {fmt(x.iso)}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}
