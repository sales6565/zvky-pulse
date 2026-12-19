/**
 * Executive report (prototype execHtml / exportXlsx / exportPdf; handoff doc 02 "Reports", doc 07, acceptance test
 * 13). The figures come only from the server (GET /api/reports/executive), which refuses anyone not on the access
 * list — the browser never computes or holds report data for them. Excel is generated on the server; "Export PDF"
 * prints these report pages with the browser's own Save as PDF (P-46: no PDF library, full Unicode, no headless
 * browser on the server). Every export is audited.
 */
import { readableInk } from '../../lib/ink';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmt } from '@pulse/core';
import type { ExecutiveReport as Report, ExecWeekCell } from '@pulse/calc';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBlock, LoadingBlock, Modal, plural, useToast } from '../../components/planning';
import { Icon } from '../../icons';
import { api, ApiError, getJson } from '../../lib/api';
import { useViewState } from '../../lib/viewState';
import icon from '../../assets/pulse-icon-96.png';
import logo from '../../assets/zvky-logo.png';

// Fills keep the fixed status colours; text drawn in a status colour uses the contrast-safe ink (P-54).
const GREEN = '#2E9E5B',
  RED = '#CC3B33',
  ORANGE = '#E58A1F',
  INK: Record<string, string> = { [GREEN]: '#237A48', [RED]: '#B8332C', [ORANGE]: '#9A5200' },
  GREY = '#5F6879';

interface Loaded {
  report: Report;
  generatedAt: string;
}
interface AccessRow {
  id: number;
  name: string;
  role: string;
  status: string;
  version: number;
  owner: boolean;
}

const qs = (weeks: number, date: string, purpose?: 'print') =>
  new URLSearchParams({ weeks: String(weeks), date, ...(purpose ? { purpose } : {}) }).toString();

async function download(path: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The server could not be reached. Check your connection and try again.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    throw new ApiError(
      res.status,
      body?.error?.code ?? `HTTP_${res.status}`,
      body?.error?.message ?? `Export failed (${res.status}).`,
    );
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i);
  const name = m ? decodeURIComponent(m[1]!) : 'ZVKY-Pulse-executive-report.xlsx';
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
  return name;
}

export function ExecutiveReport({ date }: { date: string }) {
  const { me } = useAuth();
  const [u, setU] = useViewState('exec', { weeks: 6 as 4 | 6 | 8 });
  const [data, setData] = useState<Loaded | null>(null);
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [access, setAccess] = useState(false);
  const { toast, node } = useToast();
  const [tick, setTick] = useState(0);
  // Only the newest request may update the screen (an older, slower response is aborted).
  useEffect(() => {
    const ac = new AbortController();
    getJson<Loaded>(`/api/reports/executive?${qs(u.weeks, date)}`, ac.signal)
      .then((r) => {
        setData(r);
        setErr(null);
      })
      .catch((e: Error) => {
        if (!ac.signal.aborted) setErr(e);
      });
    return () => ac.abort();
  }, [u.weeks, date, tick]);
  const load = () => setTick((t) => t + 1);

  const xlsx = async () => {
    setBusy('xlsx');
    try {
      const name = await download(`/api/reports/executive/export?${qs(u.weeks, date)}`);
      toast(`Downloaded ${name}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };
  const pdf = async () => {
    setBusy('pdf');
    try {
      // Re-fetched as a print so the export is audited and the pages show the newest figures.
      const r = await getJson<Loaded>(`/api/reports/executive?${qs(u.weeks, date, 'print')}`);
      setData(r);
      setTimeout(() => window.print(), 60);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  if (err instanceof ApiError && err.status === 403) return <Locked />;
  const isAdmin = me?.user.role === 'admin';
  return (
    <>
      {node}
      <div
        className="sec no-print"
        style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
      >
        <b>Period</b>
        <div className="seg" role="radiogroup" aria-label="Report period">
          {([4, 6, 8] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={u.weeks === k}
              className={u.weeks === k ? 'on' : ''}
              onClick={() => setU({ weeks: k })}
            >
              Next {k} weeks
            </button>
          ))}
        </div>
        {data && (
          <span className="muted small">
            {fmt(data.report.period.from)} – {fmt(data.report.period.to, { y: 1 })}. The PDF and Excel exports
            use this period.
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {isAdmin && (
            <button className="btn" onClick={() => setAccess(true)} data-testid="exec-access">
              <Icon name="lock" /> Manage access
            </button>
          )}
          <button
            className="btn"
            onClick={() => void xlsx()}
            disabled={!data || !!busy}
            data-testid="exec-xlsx"
          >
            <Icon name="dl" /> {busy === 'xlsx' ? 'Preparing…' : 'Excel'}
          </button>
          <button
            className="btn pri"
            onClick={() => void pdf()}
            disabled={!data || !!busy}
            data-testid="exec-pdf"
          >
            <Icon name="dl" /> Export PDF
          </button>
        </span>
      </div>
      {err ? (
        <ErrorBlock message={err.message} onRetry={load} />
      ) : !data ? (
        <LoadingBlock label="Building the executive report…" />
      ) : (
        <ReportPages d={data} />
      )}
      {access && <AccessModal onClose={() => setAccess(false)} />}
    </>
  );
}

function Locked() {
  return (
    <div className="sec lock" data-testid="exec-locked">
      <div className="lock-ic">
        <Icon name="lock" size={28} />
      </div>
      <h2>The executive report is restricted</h2>
      <p className="muted">
        Only people on its access list can open it. A Super Administrator who manages executive access can add
        you.
      </p>
    </div>
  );
}

function Head({ title, d }: { title: string; d: Loaded }) {
  return (
    <div className="rh">
      <div className="rh-l">
        <img className="rh-i" src={icon} alt="" />
        <b className="rh-p">Pulse</b>
        <img className="rh-z" src={logo} alt="ZVKY Design" />
      </div>
      <div className="rt">
        <b>{title}</b>
        Executive report · {fmt(d.report.date, { wd: 1, y: 1 })} · next {d.report.weeks} weeks
      </div>
    </div>
  );
}
function Foot({ d }: { d: Loaded }) {
  return (
    <div className="rep-foot tiny">
      ZVKY Pulse · Internal · Period {fmt(d.report.period.from)} – {fmt(d.report.period.to, { y: 1 })} · All
      departments · Generated {new Date(d.generatedAt).toLocaleString()}
    </div>
  );
}

const cellStyle = (w: ExecWeekCell) =>
  w.color ? { background: w.color, color: readableInk(w.color) } : undefined;

function ReportPages({ d }: { d: Loaded }) {
  const r = d.report;
  const s = r.status;
  const capMax = Math.max(1, ...r.capacity.map((w) => w.booked + w.idle + w.leave + w.notBooked));
  const card = (n: number, l: string, col?: string) => (
    <div>
      <div className="n" style={col ? { color: INK[col] ?? col } : undefined}>
        {n}
      </div>
      <div className="l">
        {col && <span className="sw" style={{ background: col }} />} {l}
      </div>
    </div>
  );
  const cur = r.days.current,
    prev = r.days.previous;
  const delta = (a: number, b: number) => (a === b ? '—' : `${a > b ? '+' : ''}${a - b}`);
  return (
    <div data-testid="exec-report">
      <div className="rep-page">
        <Head title="Current status" d={d} />
        <h2>Current resource status</h2>
        <div className="rep-big" style={{ gridTemplateColumns: 'repeat(5,1fr)' }} data-testid="exec-cards">
          {card(s.total, 'Total resources')}
          {card(s.booked, 'Resources Booked', GREEN)}
          {card(s.idle, 'Resources Idle', RED)}
          {card(s.training, 'Training', ORANGE)}
          {card(s.leave, 'Leave', '#B7BCC6')}
        </div>
        {r.idleNow.length > 0 && (
          <div className="small">
            <b style={{ color: INK[RED] }}>Idle now:</b> {r.idleNow.map((x) => x.name).join(', ')}
          </div>
        )}
        <h3 style={{ marginTop: 20 }}>Capacity by week</h3>
        <div className="small" style={{ color: GREY, marginBottom: 8 }}>
          Average people per working day (headcount, not person-days).
        </div>
        <table className="t cap">
          <thead>
            <tr>
              <th>Week</th>
              <th className="right">Resources Booked</th>
              <th className="right">Resources Idle</th>
              <th className="right">Leave</th>
              <th className="right">Not booked</th>
              <th style={{ width: '40%' }} />
            </tr>
          </thead>
          <tbody>
            {r.capacity.map((w) => (
              <tr key={w.from}>
                <td className="name">
                  {w.label}
                  <div className="tiny" style={{ color: GREY, fontWeight: 400 }}>
                    {fmt(w.from)} – {fmt(w.to)}
                  </div>
                </td>
                <td className="right num" style={{ color: INK[GREEN] }}>
                  <b>{w.booked}</b>
                </td>
                <td className="right num" style={{ color: INK[RED] }}>
                  <b>{w.idle}</b>
                </td>
                <td className="right num">{w.leave}</td>
                <td className="right num" style={{ color: GREY }}>
                  {w.notBooked}
                </td>
                <td>
                  <div className="capbar">
                    <i style={{ width: `${(w.booked / capMax) * 100}%`, background: GREEN }} />
                    <i style={{ width: `${(w.idle / capMax) * 100}%`, background: RED }} />
                    <i style={{ width: `${(w.leave / capMax) * 100}%`, background: '#D6D9DE' }} />
                    <i
                      style={{
                        width: `${(w.notBooked / capMax) * 100}%`,
                        background: 'repeating-linear-gradient(135deg,#E3E6EA 0 3px,#fff 3px 6px)',
                      }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Foot d={d} />
      </div>

      <div className="rep-page">
        <Head title={`Next ${r.weeks} weeks`} d={d} />
        <h2>Resource booking · next {r.weeks} weeks</h2>
        <div className="tw six">
          <table className="t six-t" data-testid="exec-grid">
            <thead>
              <tr>
                <th>Resource</th>
                {r.grid.heads.map((h) => (
                  <th key={h.from}>
                    <div>{h.label}</div>
                    <div className="tiny muted" style={{ fontWeight: 500 }}>
                      {fmt(h.from)} – {fmt(h.to)}
                    </div>
                  </th>
                ))}
                <th>Available from</th>
              </tr>
            </thead>
            <tbody>
              {r.grid.rows.map((x) => (
                <tr key={x.id}>
                  <td>
                    <Link
                      className="name"
                      to={`/resources/${x.id}`}
                      style={{ fontWeight: 600, textDecoration: 'none' }}
                    >
                      {x.name}
                    </Link>
                    <div className="tiny muted">
                      {x.level} · {x.primary || x.dept}
                    </div>
                  </td>
                  {x.cells.map((w, i) => (
                    <td className="wcell" key={i}>
                      <div
                        className={`w6 ${w.cls}`}
                        style={cellStyle(w)}
                        title={w.text + (w.sub ? ' · ' + w.sub : '') + (w.mixed ? ' (part of the week)' : '')}
                      >
                        <span className="w6-t">{w.text}</span>
                        {w.multi && (
                          <span className="w6-warn" title="Double-booked this week">
                            !
                          </span>
                        )}
                      </div>
                      <div className="w6-d">
                        {w.ticks.map((t) => (
                          <i
                            key={t.iso}
                            className={`t ${t.k === 'work' ? '' : t.k}`}
                            style={t.color ? { background: t.color } : undefined}
                            title={`${fmt(t.iso, { wd: 1 })}: ${t.title}`}
                          />
                        ))}
                      </div>
                    </td>
                  ))}
                  <td className="nowrap small">
                    {x.idleNow ? (
                      <b className="warnmark">Now</b>
                    ) : x.availableFrom ? (
                      <b>{fmt(x.availableFrom, { wd: 1 })}</b>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tiny" style={{ color: GREY, marginTop: 8 }}>
          Colours = client. Red = Idle, orange = Training, grey = Leave, light = holiday / not booked. Ticks
          show each weekday.
        </div>
        <Foot d={d} />
      </div>

      <div className="rep-page">
        <Head title="Upcoming availability" d={d} />
        <h2>Upcoming availability</h2>
        <table className="t" data-testid="exec-availability">
          <thead>
            <tr>
              <th>Resource</th>
              <th>Currently on</th>
              <th>Booking ends</th>
              <th>Available from</th>
              <th>Department</th>
              <th>Skill</th>
              <th>Level</th>
            </tr>
          </thead>
          <tbody>
            {r.availability.length ? (
              r.availability.map((x) => (
                <tr key={x.id}>
                  <td className="name">{x.name}</td>
                  <td>
                    {x.color ? (
                      <span className="cchip">
                        <span className="sw" style={{ background: x.color }} />
                        {x.currentlyOn}
                      </span>
                    ) : (
                      x.currentlyOn
                    )}
                  </td>
                  <td className="small">{x.bookingEnds ? fmt(x.bookingEnds) : ''}</td>
                  <td>
                    <b>{fmt(x.availableFrom, { wd: 1 })}</b>
                  </td>
                  <td>{x.dept}</td>
                  <td className="small">{x.primary}</td>
                  <td className="small">{x.level}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7}>Nobody becomes free in the next {r.weeks} weeks.</td>
              </tr>
            )}
          </tbody>
        </table>
        <Foot d={d} />
      </div>

      <div className="rep-page">
        <Head title="Leave & holidays" d={d} />
        <h2>Upcoming leave</h2>
        <table className="t">
          <thead>
            <tr>
              <th>Person</th>
              <th>From</th>
              <th>To</th>
              <th className="right">Working days</th>
              <th>Type</th>
            </tr>
          </thead>
          <tbody>
            {r.leave.length ? (
              r.leave.map((x) => (
                <tr key={x.id + x.from}>
                  <td className="name">{x.name}</td>
                  <td>{fmt(x.from, { wd: 1 })}</td>
                  <td>{fmt(x.to, { wd: 1 })}</td>
                  <td className="right">{x.halfDay ? '½' : x.workingDays}</td>
                  <td className="small">{x.type}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5}>No leave planned.</td>
              </tr>
            )}
          </tbody>
        </table>
        {r.holidays.length > 0 && (
          <div className="small" style={{ marginTop: 10 }}>
            <b>National holidays:</b>{' '}
            {r.holidays.map((h) => `${fmt(h.d, { wd: 1 })} (${h.label})`).join(', ')}
          </div>
        )}
        <Foot d={d} />
      </div>

      <div className="rep-page">
        <Head title="Capacity changes" d={d} />
        <h2>Important upcoming capacity changes</h2>
        {r.attention.length ? (
          <table className="t" data-testid="exec-attention">
            <tbody>
              {r.attention.map((x, i) => (
                <tr key={i}>
                  <td style={{ width: 260 }}>
                    <b style={x.sev === 'high' ? { color: INK[RED] } : undefined}>{x.title}</b>
                    {x.who && <div className="small">{x.who}</div>}
                  </td>
                  <td className="small">{x.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="small">Nothing needs management attention.</div>
        )}
        <Foot d={d} />
      </div>

      <div className="rep-page" data-testid="exec-utilisation">
        <Head title="Utilisation and workload" d={d} />
        <h2>Utilisation and workload</h2>
        <div className="rep-big" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
          {card(
            r.utilisation.artists,
            `Artist average load % (${plural(r.utilisation.artistCount, 'person', 'people')})`,
          )}
          {card(
            r.utilisation.animators,
            `Animator average load % (${plural(r.utilisation.animatorCount, 'person', 'people')})`,
          )}
          {card(r.projects.active, 'Active projects')}
          {card(r.projects.clientsToday, 'Clients with people booked today')}
        </div>
        <div className="small" style={{ color: GREY, marginBottom: 12 }}>
          Load % = (booked + internal) ÷ scheduled days per person, averaged over people, from the report date
          to the end of the period — the same figure as the Load page. Headcount figures (page 1) count
          people; the table below counts person-days.
        </div>
        <div className="cols c2">
          <div>
            <h3>Person-days: this period and the one before</h3>
            <table className="t">
              <thead>
                <tr>
                  <th />
                  <th className="right">
                    Previous
                    <div className="tiny muted">
                      {fmt(prev.from)} – {fmt(prev.to)}
                    </div>
                  </th>
                  <th className="right">
                    This period
                    <div className="tiny muted">
                      {fmt(cur.from)} – {fmt(cur.to)}
                    </div>
                  </th>
                  <th className="right">Change</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Working days (calendar)', 'workingDays'],
                    ['Scheduled person-days', 'scheduled'],
                    ['Booked (client + internal)', 'booked'],
                    ['Idle', 'idle'],
                    ['Leave', 'leave'],
                    ['Training', 'training'],
                    ['Not booked', 'notBooked'],
                  ] as const
                ).map(([l, k]) => (
                  <tr key={k}>
                    <td className="name">{l}</td>
                    <td className="right num">{prev[k]}</td>
                    <td className="right num">
                      <b>{cur[k]}</b>
                    </td>
                    <td className="right num small">{delta(cur[k], prev[k])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="tiny" style={{ color: GREY, marginTop: 6 }}>
              The previous period is history (what was booked); this period mixes the current week and future
              plans.
              {prev.partial &&
                ' The previous period starts before the loaded booking history, so it may be incomplete.'}
            </div>
          </div>
          <div>
            <h3>Producers and leads</h3>
            <table className="t">
              <thead>
                <tr>
                  <th>Producer</th>
                  <th className="right">Open projects</th>
                  <th className="right">People today</th>
                </tr>
              </thead>
              <tbody>
                {r.producers.map((p) => (
                  <tr key={p.name}>
                    <td className="name">{p.name}</td>
                    <td className="right num">{p.projects}</td>
                    <td className="right num">{p.people}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="t" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Lead</th>
                  <th className="right">Open projects</th>
                  <th className="right">People today</th>
                </tr>
              </thead>
              <tbody>
                {r.leads.map((p) => (
                  <tr key={p.name}>
                    <td className="name">{p.name}</td>
                    <td className="right num">{p.projects}</td>
                    <td className="right num">{p.people}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {(r.joining.length > 0 || r.leaving.length > 0) && (
          <div className="small" style={{ marginTop: 12 }}>
            {r.joining.length > 0 && (
              <div>
                <b>Joining:</b> {r.joining.map((x) => `${x.name} (${fmt(x.joining, { wd: 1 })})`).join(', ')}
              </div>
            )}
            {r.leaving.length > 0 && (
              <div>
                <b>Leaving:</b> {r.leaving.map((x) => `${x.name} (${fmt(x.exit, { wd: 1 })})`).join(', ')}
              </div>
            )}
          </div>
        )}
        <Foot d={d} />
      </div>
    </div>
  );
}

/** Manage access (Super Administrators, P-06): the list is the `report_access` table; the owner cannot be removed. */
function AccessModal({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [users, setUsers] = useState<{ id: number; name: string; role: string; status: string }[]>([]);
  const [pick, setPick] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    Promise.all([
      getJson<{ users: AccessRow[] }>('/api/reports/executive/access'),
      getJson<{
        users: { id: number; name: string; role: string; status: string; executiveAccess: boolean }[];
      }>('/api/admin/users'),
    ])
      .then(([a, u]) => {
        setRows(a.users);
        setUsers(u.users.filter((x) => !x.executiveAccess && x.status !== 'disabled'));
      })
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(load, [load]);
  const change = async (id: number, access: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const { user } = await getJson<{ user: { version: number } }>(`/api/admin/users/${id}`);
      await api('PUT', `/api/admin/users/${id}/executive-access`, { version: user.version, access });
      setPick('');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Executive report access"
      sub="Only these people can open the executive report or its exports. Everyone else sees a locked page."
      onClose={onClose}
      footer={
        <button className="btn pri" onClick={onClose}>
          Done
        </button>
      }
    >
      {err && <div className="note warn">{err}</div>}
      {!rows ? (
        <LoadingBlock />
      ) : (
        <div style={{ display: 'grid', gap: 6, marginBottom: 12 }} data-testid="exec-access-list">
          {rows.map((x) => (
            <div key={x.id} className="acc-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1 }}>
                {x.name} <span className="muted small">· {x.role}</span>
                {x.owner && <span className="tag"> Owner</span>}
              </span>
              {!x.owner && (
                <button className="btn sm ghost" disabled={busy} onClick={() => void change(x.id, false)}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <select
          className="inp"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          aria-label="Add a user"
        >
          <option value="">Add a Pulse user…</option>
          {users.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} ({x.role})
            </option>
          ))}
        </select>
        <button className="btn" disabled={!pick || busy} onClick={() => void change(Number(pick), true)}>
          <Icon name="plus" /> Add
        </button>
      </div>
      <div className="small muted" style={{ marginTop: 10 }}>
        Changes apply on the person’s next request and are written to the activity log. A role alone
        (including Super Administrator) never opens the report.
      </div>
    </Modal>
  );
}
