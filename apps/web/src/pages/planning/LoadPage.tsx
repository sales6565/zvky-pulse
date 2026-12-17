/**
 * Load (prototype VIEWS.load / ownerLoad / crewLoad): producers and leads (open projects, people booked under
 * them today, shared clients) and artists / animators (load % = booked + internal working days ÷ scheduled
 * days, the engine's definition; averages are the mean of per-person %). No new formulas.
 */
import { Link, useNavigate } from 'react-router-dom';
import { key } from '@pulse/core';
import { fmt } from '@pulse/core';
import { ErrorBlock, initials, LoadingBlock, StatusTag } from '../../components/planning';
import { freeLabel } from '../../components/schedule';
import { useStudio, type ProjectView } from '../../data/studio';
import {
  avgLoad,
  bandOf,
  colorOf,
  crewLoad,
  depts,
  loadPeriod,
  ownerLoad,
  plural,
  type Calc,
  type LoadPeriodKey,
} from '../../lib/calc';
import { useViewState } from '../../lib/viewState';
import { statusAt, ST, type Range } from '@pulse/core';

type Tab = 'producers' | 'leads' | 'artists' | 'animators';

export function LoadPage() {
  const { calc: c, error, reload } = useStudio();
  const [u, setU] = useViewState('ld', {
    tab: 'producers' as Tab,
    p: 'w4' as LoadPeriodKey,
    q: '',
    sort: 'load',
    dept: '',
  });
  if (error && !c) return <ErrorBlock message={error} onRetry={reload} />;
  if (!c) return <LoadingBlock label="Loading workload…" />;
  const owner = u.tab === 'producers' || u.tab === 'leads';
  return (
    <>
      <div className="page-h">
        <div>
          <div className="eyebrow">Workload</div>
          <h1>Load</h1>
          <div className="sub">
            {owner
              ? 'Which projects each person is running, and how much of the studio sits under them.'
              : 'How much of their time is booked, and on what.'}
          </div>
        </div>
      </div>
      <div className="tabs big" role="tablist">
        {(
          [
            ['producers', 'Producers'],
            ['leads', 'Leads'],
            ['artists', 'Artists'],
            ['animators', 'Animators'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={u.tab === k}
            className={u.tab === k ? 'on' : ''}
            onClick={() => setU({ tab: k, sort: k === 'producers' || k === 'leads' ? 'load' : 'load' })}
          >
            {l}
          </button>
        ))}
      </div>
      {owner ? (
        <OwnerLoad c={c} isP={u.tab === 'producers'} u={u} setU={setU} />
      ) : (
        <CrewLoad c={c} anim={u.tab === 'animators'} u={u} setU={setU} />
      )}
    </>
  );
}

type U = { q: string; sort: string; p: LoadPeriodKey; dept: string };

function ProjChip({ c, p }: { c: Calc; p: ProjectView }) {
  const cl = c.CL(p.clientId);
  return (
    <Link
      className="pchip"
      to={`/projects/${p.id}`}
      style={{ ['--cc' as string]: cl?.color ?? '#999' }}
      title={`${cl?.name ?? ''} · ${p.name}`}
    >
      <i />
      {p.name}
    </Link>
  );
}
function RefChip({ c, r }: { c: Calc; r: Range }) {
  const p = r.p ? c.PR(r.p) : undefined;
  const cl = c.CL(r.c);
  const label = p ? p.name : cl ? cl.name : r.l || 'Booked';
  return (
    <span
      className="pchip"
      style={{ ['--cc' as string]: r.t === 'client' ? colorOf(c, r) : 'var(--internal)' }}
      title={(cl ? cl.name : '') + (p ? ' · ' + p.name : '')}
    >
      <i />
      {label}
    </span>
  );
}

function OwnerLoad({ c, isP, u, setU }: { c: Calc; isP: boolean; u: U; setU: (p: Partial<U>) => void }) {
  const { rows: base, unowned, openProjects } = ownerLoad(c, isP);
  const q = key(u.q);
  const data = base
    .filter((d) => !q || key(d.n).includes(q))
    .sort((a, b) =>
      u.sort === 'name'
        ? a.n.localeCompare(b.n)
        : u.sort === 'team'
          ? b.direct.size + b.onClient.size - (a.direct.size + a.onClient.size) || a.n.localeCompare(b.n)
          : b.ps.length - a.ps.length || a.n.localeCompare(b.n),
    );
  const maxP = Math.max(1, ...data.map((d) => d.ps.length));
  const maxT = Math.max(1, ...data.map((d) => d.direct.size + d.onClient.size));
  const tot = data.reduce((s, d) => s + d.ps.length, 0);
  const withP = data.filter((d) => d.ps.length).length;
  const word = isP ? 'producer' : 'lead';
  return (
    <>
      <div className="scards" style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))' }}>
        <div className="scard total">
          <span className="scard-l">{isP ? 'Producers' : 'Leads'}</span>
          <span className="scard-n">{data.length}</span>
          <span className="scard-s">{withP} with active projects</span>
        </div>
        <div className="scard total">
          <span className="scard-l">Active projects</span>
          <span className="scard-n">{openProjects}</span>
          <span className="scard-s">
            {tot} {word} assignments
          </span>
        </div>
        <div className="scard total">
          <span className="scard-l">Average per {word}</span>
          <span className="scard-n">{withP ? (tot / withP).toFixed(1) : 0}</span>
          <span className="scard-s">projects, counting {word}s who have any</span>
        </div>
        <Link className={`scard ${unowned.length ? 'idle' : 'plain'}`} to="/projects">
          <span className="scard-l">Projects without a {word}</span>
          <span className="scard-n">{unowned.length}</span>
        </Link>
      </div>
      <div className="sec">
        <div className="filters">
          <input
            className="inp q"
            placeholder={`Search ${word}`}
            value={u.q}
            onChange={(e) => setU({ q: e.target.value })}
            aria-label={`Search ${word}`}
          />
          <select
            className="inp"
            value={u.sort}
            onChange={(e) => setU({ sort: e.target.value })}
            aria-label="Sort"
          >
            <option value="load">Sort: most projects</option>
            <option value="team">Sort: most people</option>
            <option value="name">Sort: name</option>
          </select>
          <span className="muted small" style={{ marginLeft: 'auto', maxWidth: 560 }}>
            People today: booked on their projects, plus booked on the same client. The MIS planner books
            people by client, not project, so people on a client are shared by everyone working for that
            client.
          </span>
        </div>
        <div className="load-list" data-testid="owner-load">
          {data.length ? (
            data.map((d) => {
              const s = d.asRes ? statusAt(c.M, d.asRes.id, c.date) : null;
              return (
                <div className="load-row" key={d.n} data-testid="owner-row">
                  <div className="lr-who">
                    <span className="mini-av lg">{initials(d.n)}</span>
                    <div>
                      <b>{d.n}</b>
                      <div className="tiny muted">
                        {plural(d.clients.length, 'client')}
                        {d.disc
                          ? ` · ${d.disc.s} static · ${d.disc.a} animation${d.disc.lines !== d.ps.length ? ` (${d.disc.lines} lines in the MIS Lead sheet)` : ''}`
                          : ''}
                        {s ? (
                          <>
                            {' '}
                            · also on the team: <StatusTag st={s.st} refRange={s.ref} />
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="lr-metric">
                    <div className="lr-n" data-testid="owner-projects">
                      {d.ps.length}
                    </div>
                    <div className="tiny muted">projects</div>
                    <div className="capbar">
                      <i style={{ width: `${(d.ps.length / maxP) * 100}%`, background: 'var(--ink)' }} />
                    </div>
                  </div>
                  <div className="lr-metric">
                    <div className="lr-n">{d.direct.size + d.onClient.size}</div>
                    <div
                      className="tiny muted"
                      title={`${d.direct.size} booked on their projects, ${d.onClient.size} booked on the same client${d.sharedWith.length ? '. Shared with ' + d.sharedWith.join(', ') : ''}`}
                    >
                      people today
                      {d.sharedWith.length && d.onClient.size ? ` · shared with ${d.sharedWith.length}` : ''}
                    </div>
                    <div className="capbar">
                      <i style={{ width: `${(d.direct.size / maxT) * 100}%`, background: 'var(--booked)' }} />
                      <i
                        style={{
                          width: `${(d.onClient.size / maxT) * 100}%`,
                          background: 'color-mix(in srgb,var(--booked) 40%,transparent)',
                        }}
                      />
                    </div>
                  </div>
                  <div className="lr-projects">
                    {d.ps.length ? (
                      d.ps.map((p) => <ProjChip key={p.id} c={c} p={p} />)
                    ) : (
                      <span className="muted small">No active projects</span>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="empty">Nobody matches.</div>
          )}
        </div>
      </div>
      {unowned.length ? (
        <div className="sec">
          <div className="sec-h">
            <h2>Projects without a {word}</h2>
            <span className="count-pill">{unowned.length}</span>
          </div>
          <div className="lr-projects">
            {unowned.map((p) => (
              <ProjChip key={p.id} c={c} p={p} />
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

function CrewLoad({ c, anim, u, setU }: { c: Calc; anim: boolean; u: U; setU: (p: Partial<U>) => void }) {
  const nav = useNavigate();
  const [a, b, label] = loadPeriod(c, u.p);
  const q = key(u.q);
  const rows = crewLoad(c, anim, a, b).filter(
    (x) =>
      (!u.dept || x.r.dept === u.dept) &&
      (!q || key(x.r.name + ' ' + x.r.primary + ' ' + x.r.software.join(' ')).includes(q)),
  );
  const keyOf: Record<string, (x: (typeof rows)[number]) => string | number> = {
    load: (x) => -x.load,
    free: (x) => (x.s.st === ST.IDLE ? '0' : x.av?.freeFrom ? '1' + x.av.freeFrom : '9'),
    name: (x) => x.r.name,
    idle: (x) => -x.m.idle,
  };
  const kf = keyOf[u.sort] ?? keyOf.load!;
  rows.sort((x, y) => {
    const kx = kf(x),
      ky = kf(y);
    return kx < ky ? -1 : kx > ky ? 1 : x.r.name.localeCompare(y.r.name);
  });
  const full = rows.filter((x) => x.load >= 0.99).length,
    low = rows.filter((x) => x.load < 0.5).length,
    avg = avgLoad(rows);
  const idleNow = rows.filter((x) => x.s.st === ST.IDLE).length;
  const word = anim ? 'animator' : 'artist';
  return (
    <>
      <div className="scards">
        <div className="scard total">
          <span className="scard-l">{anim ? 'Animators' : 'Artists'}</span>
          <span className="scard-n">{rows.length}</span>
          <span className="scard-s">{anim ? 'primary skill is animation' : 'concept, colour, UI, 3D…'}</span>
        </div>
        <div className="scard booked">
          <span className="scard-l">Average load</span>
          <span className="scard-n" data-testid="avg-load">
            {Math.round(avg * 100)}%
          </span>
          <span className="scard-s">{label}</span>
        </div>
        <div className="scard booked">
          <span className="scard-l">Fully booked</span>
          <span className="scard-n">{full}</span>
          <span className="scard-s">every working day</span>
        </div>
        <div className="scard idle">
          <span className="scard-l">Under 50% booked</span>
          <span className="scard-n">{low}</span>
          <span className="scard-s">capacity to give</span>
        </div>
        <div className="scard idle">
          <span className="scard-l">Resources Idle today</span>
          <span className="scard-n">{idleNow}</span>
        </div>
      </div>
      <div className="sec">
        <div className="filters">
          <div className="seg">
            {(
              [
                ['w2', 'Next 2 weeks'],
                ['w4', 'Next 4 weeks'],
                ['w6', 'Next 6 weeks'],
                ['m', 'This month'],
              ] as [LoadPeriodKey, string][]
            ).map(([k, l]) => (
              <button key={k} className={u.p === k ? 'on' : ''} onClick={() => setU({ p: k })}>
                {l}
              </button>
            ))}
          </div>
          <input
            className="inp q"
            placeholder={`Search ${word}, skill, software`}
            value={u.q}
            onChange={(e) => setU({ q: e.target.value })}
            aria-label={`Search ${word}`}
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
            value={u.sort}
            onChange={(e) => setU({ sort: e.target.value })}
            aria-label="Sort"
          >
            <option value="load">Sort: most loaded</option>
            <option value="free">Sort: available soonest</option>
            <option value="idle">Sort: most idle days</option>
            <option value="name">Sort: name</option>
          </select>
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {fmt(a)} – {fmt(b, { y: 1 })} · {plural(rows.length, word)}
          </span>
        </div>
        <div className="tw" tabIndex={0} style={{ maxHeight: 'calc(100vh - 360px)' }}>
          <table className="t load-t" data-testid="crew-load">
            <thead>
              <tr>
                <th>{anim ? 'Animator' : 'Artist'}</th>
                <th style={{ width: '26%' }}>Load · {label}</th>
                <th>Working on</th>
                <th className="right">Idle</th>
                <th className="right">Leave</th>
                <th>Available from</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((x) => {
                  const [bl, bc] = bandOf(x.load);
                  const sch = x.m.scheduled || 1;
                  return (
                    <tr key={x.r.id} className="click" onClick={() => nav(`/resources/${x.r.id}`)}>
                      <td className="name">
                        <span className="mini-av">{initials(x.r.name)}</span>
                        {x.r.name}
                        <div className="tiny muted" style={{ fontWeight: 400, marginLeft: 33 }}>
                          {x.r.level} · {x.r.primary}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div className="capbar" style={{ flex: 1 }}>
                            <i
                              style={{
                                width: `${((x.m.alloc + x.m.internal) / sch) * 100}%`,
                                background: 'var(--booked)',
                              }}
                            />
                            <i style={{ width: `${(x.m.idle / sch) * 100}%`, background: 'var(--idle)' }} />
                            <i
                              style={{
                                width: `${(x.m.leave / sch) * 100}%`,
                                background: 'var(--leave-soft)',
                              }}
                            />
                            <i
                              style={{
                                width: `${(x.m.training / sch) * 100}%`,
                                background: 'var(--training)',
                              }}
                            />
                          </div>
                          <b className="num" style={{ minWidth: 42, textAlign: 'right' }}>
                            {Math.round(x.load * 100)}%
                          </b>
                          <span className={`band ${bc}`}>{bl}</span>
                        </div>
                      </td>
                      <td>
                        <div className="lr-projects tight">
                          {x.refs.length ? (
                            x.refs.map((r) => <RefChip key={r.id} c={c} r={r} />)
                          ) : (
                            <span className="muted small">—</span>
                          )}
                        </div>
                      </td>
                      <td className="right num" style={{ color: x.m.idle ? 'var(--idle)' : '' }}>
                        {x.m.idle}d
                      </td>
                      <td className="right num">{x.m.leave}d</td>
                      <td className="nowrap small">{freeLabel(c, x.s.st, x.av)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6}>
                    <div className="empty">No {word}s match.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="legend-row" style={{ marginTop: 10 }}>
          <span>
            <span className="sw" style={{ background: 'var(--booked)' }} />
            Booked
          </span>
          <span>
            <span className="sw idle" />
            Idle
          </span>
          <span>
            <span className="sw" style={{ background: 'var(--leave-soft)' }} />
            Leave
          </span>
          <span>
            <span className="sw training" />
            Training
          </span>
          <span className="muted">
            Load = booked working days ÷ working days in the period (weekends and holidays excluded).
          </span>
        </div>
      </div>
    </>
  );
}
