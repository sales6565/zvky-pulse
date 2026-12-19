/**
 * Planning visuals shared by the Phase 4 screens, ported from the prototype: the time jogger (scrubHtml), the
 * six-week table (sixWeekTable / weekCell), the scrollable timeline (timelineHtml), day cells (dayCell), the
 * cell popover (openCellPop) and a confirm-then-save runner for server writes that may answer
 * NEEDS_CONFIRMATION. All figures come from lib/calc.ts (one engine matrix). Display only.
 */
import { readableInk } from '../lib/ink';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  addDays,
  availability,
  dow,
  fmt,
  iso2n,
  MON,
  n2iso,
  rangesOn,
  segments,
  ST,
  statusAt,
  WD,
  weekGrid,
  DAY,
  type Range,
  type State,
} from '@pulse/core';
import type { BookingPlan } from '@pulse/shared';
import { useAuth } from '../auth/AuthContext';
import { useStudio, type ResourceView } from '../data/studio';
import {
  bkActive,
  bkCellOk,
  colorOf,
  graphSeries,
  holidayName,
  isWorkIso,
  monthBounds,
  monthLabel,
  plural,
  refLabel,
  stLabel,
  weekStart,
  workRuns,
  type BkFilter,
  type Calc,
  needsMapping,
} from '../lib/calc';
import { Icon } from '../icons';
import { useWorkingDate } from './WorkingDate';
import { ConfirmPanel, FormError, Modal, planOf, StatusTag, statusKey, type ConfirmChoice } from './planning';
import { Legend } from './Legend';

// ---------------------------------------------------------------- time jogger

type Unit = 'day' | 'week' | 'month';
/** A draggable playhead over a small strip of resources idle per working day (prototype scrubHtml). */
export function Scrubber({ c, unit, hint }: { c: Calc; unit: Unit; hint?: string }) {
  const { horizon } = useStudio();
  const { setDate } = useWorkingDate();
  const hz = horizon!;
  const t = c.today;
  let end = [hz.dataEnd || t, t, c.date].sort().pop()!;
  end = addDays(end, 28);
  if (end > hz.end) end = hz.end;
  const a0 = unit === 'week' ? weekStart(hz.start) : unit === 'month' ? monthBounds(hz.start)[0] : hz.start;
  const idxOf = (iso: string) =>
    unit === 'day'
      ? iso2n(iso) - iso2n(a0)
      : unit === 'week'
        ? Math.floor((iso2n(iso) - iso2n(a0)) / 7)
        : (+iso.slice(0, 4) - +a0.slice(0, 4)) * 12 + (+iso.slice(5, 7) - +a0.slice(5, 7));
  const isoOf = (v: number) => {
    if (unit === 'day') return addDays(a0, v);
    if (unit === 'week') return addDays(a0, v * 7);
    const y = +a0.slice(0, 4),
      m = +a0.slice(5, 7) - 1 + v;
    return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  };
  const max = Math.max(1, idxOf(end)),
    val = Math.max(0, Math.min(max, idxOf(c.date))),
    tv = idxOf(t);
  const span = iso2n(end) - iso2n(a0) || 1;
  const pct = (iso: string) => ((iso2n(iso) - iso2n(a0)) / span) * 100;
  const ticks: { p: number; l: string }[] = [];
  for (let d = monthBounds(a0)[0]; d <= end; d = n2iso(iso2n(monthBounds(d)[1]) + 1)) {
    const p = pct(d);
    if (p >= 0 && p <= 100)
      ticks.push({ p, l: MON[+d.slice(5, 7) - 1]! + (d.slice(5, 7) === '01' ? ' ' + d.slice(0, 4) : '') });
  }
  const strip = useMemo(() => {
    const { days } = graphSeries(c, a0, end);
    if (days.length < 2) return '';
    const mI = Math.max(4, ...days.map((x) => x.d));
    const X = (iso: string) => (pct(iso) * 10).toFixed(1);
    const idle = days.map((x) => `${X(x.iso)},${(29 - (x.d / mI) * 19).toFixed(1)}`).join(' L');
    return { idle, first: X(days[0]!.iso), last: X(days[days.length - 1]!.iso) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.M, a0, end]);
  const lbl =
    unit === 'day'
      ? fmt(c.date, { wd: 1, y: 1 })
      : unit === 'week'
        ? `Week of ${fmt(weekStart(c.date), { y: 1 })}`
        : monthLabel(c.date);
  const step = (k: number) =>
    setDate(unit === 'day' ? addDays(c.date, k) : unit === 'week' ? addDays(c.date, 7 * k) : isoOf(val + k));
  return (
    <div className="scrub" data-testid="scrubber">
      <button className="ibtn sbtn" onClick={() => step(-1)} aria-label={`Back one ${unit}`}>
        <Icon name="left" />
      </button>
      <div className="scrub-mid">
        <div className="scrub-top">
          <b className="scrub-lbl">{lbl}</b>
          <span className="scrub-hint">
            {hint ?? `Drag the marker to move through ${fmt(hz.start)} – ${fmt(end, { y: 1 })}`}
          </span>
          <span className="scrub-key">
            <i className="k-idle" />
            Resources idle per day
          </span>
          {tv >= 0 && tv <= max && c.date !== t && (
            <button className="tbtn" onClick={() => setDate(t)}>
              Today
            </button>
          )}
        </div>
        <div className="scrub-track">
          {strip && (
            <svg className="scrub-strip" viewBox="0 0 1000 30" preserveAspectRatio="none" aria-hidden="true">
              <path
                d={`M${strip.first},30 L${strip.idle} L${strip.last},30Z`}
                fill="var(--idle)"
                fillOpacity=".10"
              />
              <path
                d={`M${strip.idle}`}
                fill="none"
                stroke="var(--idle)"
                strokeWidth="1.6"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {tv >= 0 && tv <= max && <i className="scrub-today" style={{ left: `${pct(t)}%` }} title="Today" />}
          <input
            type="range"
            className="scrub-in"
            min={0}
            max={max}
            step={1}
            value={val}
            aria-label="Move through dates"
            onChange={(e) => {
              const iso = isoOf(+e.target.value);
              setDate(
                unit === 'week'
                  ? addDays(weekStart(iso), (iso2n(c.date) - iso2n(weekStart(c.date))) % 7)
                  : iso,
              );
            }}
          />
        </div>
        <div className="scrub-ticks">
          {ticks.map((x) => (
            <span key={x.p} style={{ left: `${x.p}%` }}>
              {x.l}
            </span>
          ))}
        </div>
      </div>
      <button className="ibtn sbtn" onClick={() => step(1)} aria-label={`Forward one ${unit}`}>
        <Icon name="right" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- six weeks

interface WeekDom {
  st: number;
  ref: Range | null;
}
function weekLabel(
  c: Calc,
  dom: WeekDom | null,
): { text: string; sub?: string; cls?: string; color?: string } {
  if (!dom) return { text: 'Holiday', cls: 'off' };
  const k = statusKey(dom.st);
  if (dom.st === ST.WORK) {
    const p = dom.ref?.p ? c.PR(dom.ref.p) : undefined;
    const cl = c.CL(dom.ref?.c);
    return {
      text: p ? p.name : cl ? cl.name : 'Booked',
      sub: p && cl ? cl.name : '',
      color: colorOf(c, dom.ref),
    };
  }
  if (dom.st === ST.INTERNAL) return { text: dom.ref?.l || 'Internal', cls: 'internal' };
  const t: Record<string, string> = {
    idle: 'Idle',
    training: 'Training',
    leave: 'Leave',
    unplanned: 'Not booked',
    na: 'Not joined',
    off: 'Holiday',
  };
  return { text: t[k] ?? '', cls: k };
}
function DayTick({ c, d }: { c: Calc; d: { iso: string; st: number; ref: Range | null } }) {
  const when = fmt(d.iso, { wd: 1 });
  if (d.st === ST.OFF) return <i className="t off" title={`${when}: ${holidayName(c, d.iso) || 'Off'}`} />;
  if (d.st === ST.WORK)
    return (
      <i className="t" style={{ background: colorOf(c, d.ref) }} title={`${when}: ${refLabel(c, d.ref)}`} />
    );
  return <i className={`t ${statusKey(d.st)}`} title={`${when}: ${refLabel(c, d.ref) || stLabel(d.st)}`} />;
}
export function freeLabel(c: Calc, st: number, a: ReturnType<typeof availability>) {
  if (st === ST.IDLE) return <b className="warnmark">Now</b>;
  if (a?.freeFrom) return a.freeFrom <= c.date ? <b>Now</b> : <b>{fmt(a.freeFrom, { wd: 1 })}</b>;
  return <span className="muted small">—</span>;
}

/** Six-week table (prototype sixWeekTable): dominant booking per week with daily ticks, plus "Available from". */
export function SixWeekTable({
  c,
  rows,
  weeks = 6,
  legend = true,
  onCell,
}: {
  c: Calc;
  rows: { r: ResourceView; st?: number; a?: ReturnType<typeof availability> }[];
  weeks?: number;
  legend?: boolean;
  onCell?: (rid: string, iso: string, el: HTMLElement) => void;
}) {
  const m = weekStart(c.date);
  const heads = Array.from({ length: weeks }, (_, w) => {
    const a = addDays(m, w * 7);
    return { a, b: addDays(a, 4), label: w === 0 ? 'This week' : 'Week ' + (w + 1) };
  });
  return (
    <>
      <div className="tw six">
        <table className="t six-t" style={{ minWidth: 260 + weeks * 118 }}>
          <colgroup>
            <col style={{ width: 190 }} />
            {heads.map((h) => (
              <col key={h.a} />
            ))}
            <col style={{ width: 104 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="sticky-c">Resource</th>
              {heads.map((h) => (
                <th key={h.a}>
                  <div>{h.label}</div>
                  <div className="tiny muted" style={{ fontWeight: 500 }}>
                    {fmt(h.a)} – {fmt(h.b)}
                  </div>
                </th>
              ))}
              <th>Available from</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((x) => {
                const g = weekGrid(c.M, x.r.id, m, weeks) as {
                  days: { iso: string; st: number; ref: Range | null; multi: number }[];
                  dom: WeekDom | null;
                  mixed: boolean;
                }[];
                const a = x.a ?? availability(c.M, x.r.id, c.date);
                const st = x.st ?? statusAt(c.M, x.r.id, c.date).st;
                return (
                  <tr key={x.r.id}>
                    <td className="sticky-c">
                      <Link
                        className="name"
                        to={`/resources/${x.r.id}`}
                        style={{ fontWeight: 600, textDecoration: 'none' }}
                      >
                        {x.r.name}
                      </Link>
                      <div className="tiny muted">
                        {x.r.level} · {x.r.primary || x.r.dept}
                      </div>
                    </td>
                    {g.map((w) => {
                      const L = weekLabel(c, w.dom);
                      const first = (w.days.find((d) => d.st !== ST.OFF) ?? w.days[0]!).iso;
                      return (
                        <td className="wcell" key={w.days[0]!.iso}>
                          <div
                            className={`w6 ${L.cls ?? ''}`}
                            style={L.color ? { background: L.color, color: readableInk(L.color) } : undefined}
                            title={
                              L.text + (L.sub ? ' · ' + L.sub : '') + (w.mixed ? ' (part of the week)' : '')
                            }
                            onClick={onCell ? (e) => onCell(x.r.id, first, e.currentTarget) : undefined}
                            role={onCell ? 'button' : undefined}
                          >
                            <span className="w6-t">{L.text}</span>
                            {w.days.some((d) => d.multi) && (
                              <span className="w6-warn" title="Double-booked this week">
                                !
                              </span>
                            )}
                          </div>
                          <div className="w6-d">
                            {w.days.map((d) => (
                              <DayTick key={d.iso} c={c} d={d} />
                            ))}
                          </div>
                        </td>
                      );
                    })}
                    <td className="nowrap small">{freeLabel(c, st, a)}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={weeks + 2}>
                  <div className="empty">
                    <b>Nobody matches.</b>Clear the filters to see everyone.
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {legend && (
        <div style={{ marginTop: 10 }}>
          <Legend />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- timeline

const weekendBg = (fromIso: string, cw: number) => {
  const d0 = dow(iso2n(fromIso));
  const s = (6 - d0 + 7) % 7;
  const P = 7 * cw;
  const off = 'var(--tl-weekend)';
  if (s <= 5)
    return `repeating-linear-gradient(90deg, transparent 0 ${s * cw}px, ${off} ${s * cw}px ${(s + 2) * cw}px, transparent ${(s + 2) * cw}px ${P}px)`;
  return `repeating-linear-gradient(90deg, ${off} 0 ${cw}px, transparent ${cw}px ${6 * cw}px, ${off} ${6 * cw}px ${P}px)`;
};

export interface TimelineProps {
  c: Calc;
  rows: { r: ResourceView }[];
  from: string;
  to: string;
  cw: number;
  mode?: 'booking' | 'leave';
  compact?: boolean;
  filter?: BkFilter | null;
  /** Clicked a booking bar (or, in booking mode, an empty working day). */
  onCell?: (rid: string, iso: string, el: HTMLElement) => void;
  /** Leave mode: clicked a leave bar / an empty day. */
  onLeaveBar?: (rid: string, id: string) => void;
  onEmpty?: (rid: string, iso: string, el: HTMLElement) => void;
  testId?: string;
}

/** Scrollable timeline with sticky names and date headers (prototype timelineHtml / tlAfter). */
export function Timeline(o: TimelineProps) {
  const { c, from, to, cw } = o;
  const mode = o.mode ?? 'booking';
  const F = iso2n(from),
    T = iso2n(to),
    D = T - F + 1,
    W = D * cw;
  const x = (iso: string) => (iso2n(iso) - F) * cw;
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 700);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 700);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const NW = o.compact ? 0 : narrow ? 132 : 210;
  const scroll = useRef<HTMLDivElement>(null);
  const live = useRef({ c, o });
  useEffect(() => {
    live.current = { c, o };
  });
  // Scroll so the working date is in view (prototype tlAfter): always when the range changes, and on a date
  // change only when the date is off-screen. The visible window is tracked from scroll / resize events so a
  // date step does not force a layout of the whole grid (Phase 4 performance).
  const view = useRef({ left: 0, width: 0, key: '' });
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const onScroll = () => (view.current.left = el.scrollLeft);
    const ro = new ResizeObserver(() => (view.current.width = el.clientWidth));
    el.addEventListener('scroll', onScroll, { passive: true });
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const v = view.current;
    const pos = (iso2n(c.date) - F) * cw;
    const key = F + '|' + cw;
    const visible = v.key === key && v.width > 0 && pos >= v.left && pos + cw <= v.left + v.width - NW;
    v.key = key;
    if (!visible) el.scrollLeft = v.left = Math.max(0, pos - 5 * cw);
  }, [c.date, F, cw, NW]);

  const months: ReactNode[] = [];
  for (let n = F; n <= T;) {
    const d = new Date(n * DAY);
    const y = d.getUTCFullYear(),
      m = d.getUTCMonth();
    const end = Math.min(T, Math.round(Date.UTC(y, m + 1, 1) / DAY) - 1);
    months.push(
      <span key={n} style={{ left: (n - F) * cw, width: (end - n + 1) * cw }}>
        {MON[m]} {y}
      </span>,
    );
    n = end + 1;
  }
  const tN = iso2n(c.today),
    sN = iso2n(c.date);
  const days: ReactNode[] = [];
  for (let n = F; n <= T; n++) {
    const dw = dow(n),
      iso = n2iso(n),
      hol = holidayName(c, iso);
    const cls =
      (n === tN ? ' today' : '') +
      (n === sN ? ' sel' : '') +
      (hol ? ' hol' : '') +
      (dw === 0 || dw === 6 ? ' we' : '');
    if (cw >= 18)
      days.push(
        <span
          key={n}
          className={cls}
          style={{ left: (n - F) * cw, width: cw }}
          title={`${fmt(iso, { wd: 1, y: 1 })}${hol ? ' — ' + hol : ''}`}
        >
          <b>{new Date(n * DAY).getUTCDate()}</b>
          <i>{WD[dw]![0]}</i>
        </span>,
      );
    else if (cw >= 8 && dw === 1)
      days.push(
        <span key={n} className={'wk' + cls} style={{ left: (n - F) * cw, width: 7 * cw }}>
          {fmt(iso)}
        </span>,
      );
  }
  const hols = c.data.settings.holidays.filter((h) => h.d >= from && h.d <= to);
  const laneDate = (el: HTMLElement, clientX: number) => {
    const r = el.getBoundingClientRect();
    return n2iso(F + Math.floor((clientX - r.left) / cw));
  };

  // The rows (bars) do not depend on the working date, so they are memoised: moving the date only moves the
  // selected-day marker (Phase 4 performance). Click handlers read the latest props through `live`.
  const rowKey = o.rows.map((x) => x.r.id).join(',');
  const body = useMemo(
    () =>
      o.rows.map(({ r }) => {
        const bars: ReactNode[] = [];
        if (mode === 'leave') {
          for (const a of (c.data.alloc[r.id] ?? []).filter(
            (l) => l.t === 'leave' && l.e >= from && l.s <= to,
          )) {
            const s0 = a.s < from ? from : a.s,
              e0 = a.e > to ? to : a.e;
            const half = a.lt === 'Half Day';
            for (const [s, e] of workRuns(c, s0, e0)) {
              const w = (iso2n(e) - iso2n(s) + 1) * cw - 3;
              bars.push(
                <div
                  key={a.id + s}
                  className={`tlx-bar lv${half ? ' half' : ''}`}
                  style={{ left: x(s) + 1, width: Math.max(4, w) }}
                  data-testid="leave-bar"
                  title={`${r.name}: ${a.lt || 'Leave'} · ${fmt(a.s)} – ${fmt(a.e, { y: 1 })}${a.note ? ' · ' + a.note : ''}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    live.current.o.onLeaveBar?.(r.id, a.id!);
                  }}
                >
                  {w > 46 ? (
                    <span>{half ? 'Half day' : a.lt === 'Sick / Casual Leave' ? 'Sick' : 'Leave'}</span>
                  ) : null}
                </div>,
              );
            }
          }
        } else {
          for (const sg of segments(c.M, r.id, from, to)) {
            if (sg.st === ST.OFF || sg.st === ST.UNPLANNED) continue;
            const k = statusKey(sg.st);
            const dim = o.filter && bkActive(o.filter) && !bkCellOk(o.filter, sg.st, sg.ref) ? ' dim' : '';
            const p = sg.ref?.p ? c.PR(sg.ref.p) : undefined;
            const lbl =
              sg.st === ST.WORK
                ? p
                  ? p.name
                  : (c.CL(sg.ref?.c)?.name ?? 'Booked')
                : sg.st === ST.NA
                  ? 'Not joined'
                  : refLabel(c, sg.ref) || stLabel(sg.st);
            const col = sg.st === ST.WORK ? colorOf(c, sg.ref) : '';
            for (const [s, e] of workRuns(c, sg.s, sg.e)) {
              const w = (iso2n(e) - iso2n(s) + 1) * cw - 3;
              bars.push(
                <div
                  key={sg.k + s}
                  className={`tlx-bar ${sg.st === ST.WORK ? '' : k}${sg.multi ? ' multi' : ''}${dim}`}
                  style={{
                    left: x(s) + 1,
                    width: Math.max(3, w),
                    ...(col ? { background: col, color: readableInk(col) } : {}),
                  }}
                  title={`${r.name}: ${sg.st === ST.WORK ? refLabel(c, sg.ref) : lbl} · ${fmt(sg.s)} – ${fmt(sg.e, { y: 1 })} (${plural(sg.days, 'working day')})`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const L = live.current;
                    if (sg.st !== ST.NA)
                      L.o.onCell?.(
                        r.id,
                        s < L.c.date && e >= L.c.date && isWorkIso(L.c, L.c.date) ? L.c.date : s,
                        ev.currentTarget,
                      );
                  }}
                >
                  {w > 30 ? <span>{lbl}</span> : null}
                </div>,
              );
            }
          }
        }
        return (
          <div className="tlx-row" key={r.id}>
            <div className="tlx-name">
              {o.compact ? null : (
                <>
                  <Link to={`/resources/${r.id}`}>{r.name}</Link>
                  <small>
                    {r.level} · {r.primary || r.dept}
                  </small>
                </>
              )}
            </div>
            <div
              className="tlx-lane"
              style={{ width: W }}
              onClick={(ev) => {
                const iso = laneDate(ev.currentTarget, ev.clientX);
                const L = live.current;
                if (mode === 'leave') L.o.onEmpty?.(r.id, iso, ev.currentTarget);
                else if (isWorkIso(L.c, iso)) (L.o.onEmpty ?? L.o.onCell)?.(r.id, iso, ev.currentTarget);
              }}
            >
              {bars}
            </div>
          </div>
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [c.M, c.data, rowKey, from, to, cw, mode, o.filter, o.compact],
  );
  return (
    <div
      className={`tlx ${mode} ${o.compact ? 'compact' : ''}`}
      style={{ ['--tlnw' as string]: `${NW}px` }}
      data-testid={o.testId}
    >
      <div className="tlx-scroll" ref={scroll} tabIndex={0} role="region" aria-label="Timeline">
        <div className="tlx-in" style={{ width: NW + W }}>
          <div className="tlx-head">
            <div className="tlx-corner">{o.compact ? '' : mode === 'leave' ? 'Person' : 'Resource'}</div>
            <div className="tlx-hdr" style={{ width: W }}>
              <div className="tlx-months">{months}</div>
              <div className={`tlx-days ${cw < 18 ? 'thin' : ''}`}>{days}</div>
            </div>
          </div>
          <div className="tlx-body">
            <div className="tlx-bg" style={{ left: NW, width: W, background: weekendBg(from, cw) }}>
              {hols.map((h) => (
                <div key={h.d} className="tlx-hol" style={{ left: x(h.d), width: cw }} title={h.label}>
                  {cw >= 18 && !o.compact && mode === 'leave' ? <span>{h.label}</span> : null}
                </div>
              ))}
              {tN >= F && tN <= T && <div className="tlx-today" style={{ left: (tN - F) * cw + cw / 2 }} />}
              {sN >= F && sN <= T && sN !== tN && (
                <div className="tlx-sel" style={{ left: (sN - F) * cw, width: cw }} />
              )}
            </div>
            {o.rows.length ? (
              body
            ) : (
              <div className="empty" style={{ position: 'relative' }}>
                {mode === 'leave' ? (
                  <>
                    <b>No leave in this range.</b>Switch to “Everyone” to add leave for anyone.
                  </>
                ) : (
                  <b>Nobody matches.</b>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- day cell

/** One day in the week / month / range grid (prototype dayCell): the label shows once per run. */
export function DayCell({
  c,
  rid,
  iso,
  compact,
  u,
  first,
  onCell,
}: {
  c: Calc;
  rid: string;
  iso: string;
  compact: boolean;
  u?: BkFilter;
  first?: string;
  onCell?: (rid: string, iso: string, el: HTMLElement) => void;
}) {
  const s = statusAt(c.M, rid, iso);
  let cont = false;
  if (!compact && first && s.st !== ST.OFF) {
    let p = addDays(iso, -1);
    while (p >= first && !isWorkIso(c, p)) p = addDays(p, -1);
    if (p >= first) {
      const q = statusAt(c.M, rid, p);
      const r1 = s.ref ?? ({} as Range),
        r0 = q.ref ?? ({} as Range);
      cont = q.st === s.st && r0.c === r1.c && r0.p === r1.p && (r0.l || '') === (r1.l || '');
    }
  }
  if (cont) compact = true;
  if (s.st === ST.OFF) return <div className="cell off" title={holidayName(c, iso) || 'Weekend'} />;
  const dim = u && bkActive(u) && !bkCellOk(u, s.st, s.ref) ? ' dim' : '';
  const title = `${fmt(iso, { wd: 1 })}: ${refLabel(c, s.ref) || stLabel(s.st)}${s.multi ? ' — double-booked' : ''}`;
  const click =
    onCell && s.st !== ST.NA
      ? (e: React.MouseEvent<HTMLDivElement>) => onCell(rid, iso, e.currentTarget)
      : undefined;
  if (s.st === ST.WORK) {
    const col = colorOf(c, s.ref);
    const p = s.ref?.p ? c.PR(s.ref.p) : undefined;
    const lbl = compact ? '' : (p ? p.name : c.CL(s.ref?.c)?.name) || '';
    return (
      <div
        className={`cell${s.multi ? ' multi' : ''}${cont ? ' cont' : ''}${dim}`}
        style={{ background: col, color: readableInk(col) }}
        title={title}
        onClick={click}
        data-cell={`${rid}|${iso}`}
      >
        {lbl}
      </div>
    );
  }
  const k = statusKey(s.st);
  const lbls: Record<string, string> = {
    idle: 'Idle',
    training: 'Training',
    leave: 'Leave',
    internal: s.ref?.l || 'Internal',
    unplanned: '',
    na: '',
  };
  return (
    <div
      className={`cell ${k}${cont ? ' cont' : ''}${dim}`}
      title={title}
      onClick={click}
      data-cell={`${rid}|${iso}`}
    >
      {compact ? '' : lbls[k]}
    </div>
  );
}

// ---------------------------------------------------------------- cell popover

export interface CellActions {
  edit: (rid: string, range: Range) => void;
  map: (rid: string, range: Range) => void;
  leave: (rid: string, s: string, id?: string) => void;
  daySet: (rid: string, iso: string, status: 'training' | 'idle') => void;
  allocate: (rid: string, s: string) => void;
}
export interface PopAt {
  rid: string;
  iso: string;
  rect: DOMRect;
}

/**
 * Day popover (prototype openCellPop): bookings on the day with Edit / Assign to project, "Set this day to"
 * Leave / Training / Idle, and Allocate from this day. Buttons appear only for actions this user may take; the
 * server re-checks every one.
 */
export function CellPopover({
  c,
  at,
  onClose,
  act,
}: {
  c: Calc;
  at: PopAt;
  onClose: () => void;
  act: CellActions;
}) {
  const { can, me } = useAuth();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: at.rect.left,
    top: at.rect.bottom + 6,
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const b = at.rect,
      pw = el.offsetWidth,
      ph = el.offsetHeight;
    const left = Math.min(window.innerWidth - pw - 10, Math.max(10, b.left));
    let top = b.bottom + 6;
    if (top + ph > window.innerHeight - 10) top = Math.max(10, b.top - ph - 6);
    setPos({ left, top });
  }, [at]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => document.addEventListener('mousedown', onDoc), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [onClose]);
  const r = c.R(at.rid);
  if (!r) return null;
  const s = statusAt(c.M, at.rid, at.iso);
  const list = rangesOn(c.data as unknown as State, at.rid, at.iso);
  const editAny = can('bookings.edit_any');
  const canBook = editAny || can('bookings.edit');
  const teams = new Set((me?.teams ?? []).map((t) => t.trim().toLowerCase()));
  const inTeam =
    editAny ||
    (can('bookings.edit_team') && [r.dept, ...r.teams].some((t) => t && teams.has(t.trim().toLowerCase())));
  const canLeave =
    can('leave.edit') &&
    (editAny ||
      me?.resourceScope === 'all' ||
      inTeam ||
      [r.dept, ...r.teams].some((t) => t && teams.has(t.trim().toLowerCase())));
  const work = isWorkIso(c, at.iso);
  return (
    <div
      className="pop"
      role="dialog"
      aria-label={`${r.name} on ${fmt(at.iso)}`}
      ref={ref}
      style={pos}
      data-testid="cell-pop"
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <h3>
            <Link to={`/resources/${r.id}`} onClick={onClose}>
              {r.name}
            </Link>
          </h3>
          <div className="small muted">
            {fmt(at.iso, { wd: 1, y: 1 })}
            {!work ? ' · ' + (holidayName(c, at.iso) || 'Weekend') : ''}
          </div>
        </div>
        <button className="ibtn" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <div style={{ margin: '10px 0' }}>
        <StatusTag st={s.st} refRange={s.ref} />
      </div>
      {list
        .filter((a) => a.t !== 'idle' || s.st === ST.IDLE)
        .map((a) => (
          <div
            key={a.id}
            style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '8px 10px', marginBottom: 6 }}
          >
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span
                className={`sw ${a.t === 'client' ? '' : a.t}`}
                style={a.t === 'client' ? { background: colorOf(c, a) } : undefined}
              />
              <b className="small">{refLabel(c, a) || a.t}</b>
            </div>
            <div className="tiny muted">
              {fmt(a.s)} – {fmt(a.e)}
              {a.pct && a.pct < 100 ? ` · ${a.pct}%` : ''}
              {a.note ? ' · ' + a.note : ''}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              {a.t === 'leave'
                ? canLeave && (
                    <button className="btn sm" onClick={() => act.leave(at.rid, a.s, a.id)}>
                      <Icon name="edit" /> Edit
                    </button>
                  )
                : (canBook || inTeam) && (
                    <button className="btn sm" onClick={() => act.edit(at.rid, a)}>
                      <Icon name="edit" /> Edit
                    </button>
                  )}
              {needsMapping(a) && (
                <button
                  className="btn sm"
                  onClick={() => act.map(at.rid, a)}
                  title={
                    editAny
                      ? a.p
                        ? 'This project was never confirmed by a person — confirm or change it'
                        : 'Assign this client-level booking to a project'
                      : 'Only MIS or an administrator can assign historical bookings (P-11)'
                  }
                  disabled={!editAny}
                >
                  {a.p ? 'Confirm project' : 'Assign to project'}
                </button>
              )}
            </div>
          </div>
        ))}
      {s.multi ? (
        <div className="conflict small" style={{ margin: '6px 0' }}>
          ⚠ Overlapping work on this day.
        </div>
      ) : null}
      {work && (canLeave || inTeam) && (
        <>
          <div className="small muted" style={{ margin: '8px 0 4px', fontWeight: 600 }}>
            Set this day to
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {canLeave && (
              <button className="btn sm" onClick={() => act.leave(at.rid, at.iso)}>
                <span className="sw leave" />
                Leave
              </button>
            )}
            {inTeam && (
              <>
                <button className="btn sm" onClick={() => act.daySet(at.rid, at.iso, 'training')}>
                  <span className="sw training" />
                  Training
                </button>
                <button className="btn sm" onClick={() => act.daySet(at.rid, at.iso, 'idle')}>
                  <span className="sw idle" />
                  Idle
                </button>
              </>
            )}
          </div>
        </>
      )}
      {canBook && work && s.st !== ST.NA && (
        <button
          className="btn pri sm"
          style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
          onClick={() => act.allocate(at.rid, at.iso)}
        >
          <Icon name="plus" /> Allocate from this day
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- confirm-then-save

/**
 * Runs a server write; if the server answers NEEDS_CONFIRMATION, shows what would change (ConfirmPanel) and
 * sends it again only after the user confirms (with a reason when required). Used for Set day status and
 * leave cancellation, which have no form of their own.
 */
export function ConfirmWrite({
  title,
  run,
  onDone,
  onClose,
  done,
}: {
  title: string;
  run: (extra: object) => Promise<unknown>;
  onDone: (msg: string) => void;
  onClose: () => void;
  done: string;
}) {
  const [plan, setPlan] = useState<BookingPlan | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const send = async (extra: object) => {
    setBusy(true);
    setErr(null);
    try {
      await run(extra);
      onDone(done);
    } catch (e) {
      const p = planOf(e);
      if (p) setPlan(p);
      else setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void send({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const confirm = (ch: ConfirmChoice) =>
    void send({ confirm: true, ...(ch.reason ? { reason: ch.reason } : {}) });
  return (
    <Modal title={title} onClose={onClose}>
      {plan ? (
        <ConfirmPanel plan={plan} busy={busy} onConfirm={confirm} onBack={onClose} />
      ) : busy ? (
        <div className="muted small">Checking…</div>
      ) : null}
      <FormError error={err} />
      {err ? (
        <div className="mf" style={{ padding: 0, marginTop: 10 }}>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      ) : null}
    </Modal>
  );
}
