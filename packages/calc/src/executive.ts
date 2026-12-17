/**
 * Executive report model (handoff doc 02 "Reports", doc 04 §6 "capacity by week", §8 "Needs attention"; prototype
 * execHtml / capacityByWeek). Built on the server for people on the report's access list and rendered by the web
 * app, the print (PDF) view and the Excel export, so all three show the same figures.
 *
 * Every figure comes from the same engine matrix and the same helpers as the dashboard, bookings, load and idle
 * analysis screens (calc.ts). Nothing here is a new formula: the extra Phase 6 sections only re-use `metrics`,
 * `crewLoad` / `avgLoad`, `ownerLoad`, `upcomingJoiners` and `leavingSoon` over the report period.
 * No financial data of any kind (owner, Phase 6).
 */
import { addDays, availability, metrics, ST, statusAt, textOn, weekGrid, type Range } from '@pulse/core';
import {
  activeRes,
  attention,
  availSoon,
  avgLoad,
  colorOf,
  crewLoad,
  dayFigures,
  holidayName,
  isWorkIso,
  leavingSoon,
  monday,
  OPEN,
  ownerLoad,
  peopleRows,
  refLabel,
  stLabel,
  upcomingJoiners,
  upcomingLeave,
  weeksEnd,
  workDaysBetween,
  counts,
  type Attention,
  type Calc,
} from './calc.js';

export const EXEC_WEEKS = [4, 6, 8] as const;
export type ExecWeeks = (typeof EXEC_WEEKS)[number];

const STATUS_KEY = ['off', 'work', 'internal', 'idle', 'leave', 'training', 'unplanned', 'na'];
export const statusKeyOf = (st: number) => STATUS_KEY[st] ?? 'na';

export interface ExecTick {
  iso: string;
  k: string;
  color?: string;
  title: string;
}
export interface ExecWeekCell {
  text: string;
  sub: string;
  cls: string;
  color?: string;
  ink?: string;
  mixed: boolean;
  multi: boolean;
  ticks: ExecTick[];
}
export interface ExecPerson {
  id: string;
  name: string;
  dept: string;
  primary: string;
  level: string;
}
export interface ExecPeriodDays {
  from: string;
  to: string;
  /** Calendar working days (Mon–Fri minus holidays) in the period. */
  workingDays: number;
  /** Person-days people are scheduled to work (joined, active, not weekend/holiday). */
  scheduled: number;
  /** Person-days booked on client or internal work. */
  booked: number;
  idle: number;
  leave: number;
  training: number;
  notBooked: number;
  /** True when the period starts before the loaded booking history (P-26): figures may be incomplete. */
  partial: boolean;
}
export interface ExecutiveReport {
  date: string;
  today: string;
  weeks: ExecWeeks;
  period: { from: string; to: string };
  status: {
    /** Headcount: active people who have joined by the date. */
    total: number;
    booked: number;
    idle: number;
    training: number;
    leave: number;
    notBooked: number;
    pctBooked: number;
  };
  idleNow: ExecPerson[];
  /** Average people per working day per week (doc 04 §6). */
  capacity: {
    label: string;
    from: string;
    to: string;
    workingDays: number;
    booked: number;
    idle: number;
    leave: number;
    notBooked: number;
    total: number;
  }[];
  grid: {
    heads: { from: string; to: string; label: string }[];
    rows: (ExecPerson & { cells: ExecWeekCell[]; availableFrom: string | null; idleNow: boolean })[];
  };
  availability: (ExecPerson & {
    currentlyOn: string;
    color?: string;
    bookingEnds: string | null;
    availableFrom: string;
  })[];
  leave: (ExecPerson & {
    from: string;
    to: string;
    workingDays: number | null;
    halfDay: boolean;
    type: string;
  })[];
  holidays: { d: string; label: string }[];
  attention: Attention[];
  /** Utilisation: mean of per-person load % over the report period (same as the Load page). */
  utilisation: { artists: number; artistCount: number; animators: number; animatorCount: number };
  /** Person-days for the report period (future/current) and the same length just before it (historical). */
  days: { current: ExecPeriodDays; previous: ExecPeriodDays };
  projects: { active: number; clientsToday: number };
  producers: { name: string; projects: number; people: number }[];
  leads: { name: string; projects: number; people: number }[];
  joining: (ExecPerson & { joining: string })[];
  leaving: (ExecPerson & { exit: string })[];
}

const person = (r: {
  id: string;
  name: string;
  dept: string;
  primary: string;
  level: string;
}): ExecPerson => ({
  id: r.id,
  name: r.name,
  dept: r.dept,
  primary: r.primary,
  level: r.level,
});

function weekCell(
  c: Calc,
  w: {
    days: { iso: string; st: number; ref: Range | null; multi: number }[];
    dom: { st: number; ref: Range | null } | null;
    mixed: boolean;
  },
): ExecWeekCell {
  const ticks: ExecTick[] = w.days.map((d) => {
    if (d.st === ST.OFF) return { iso: d.iso, k: 'off', title: holidayName(c, d.iso) || 'Off' };
    if (d.st === ST.WORK)
      return { iso: d.iso, k: 'work', color: colorOf(c, d.ref), title: refLabel(c, d.ref) };
    return { iso: d.iso, k: statusKeyOf(d.st), title: refLabel(c, d.ref) || stLabel(d.st) };
  });
  const multi = w.days.some((d) => d.multi);
  const dom = w.dom;
  if (!dom) return { text: 'Holiday', sub: '', cls: 'off', mixed: w.mixed, multi, ticks };
  if (dom.st === ST.WORK) {
    const p = dom.ref?.p ? c.PR(dom.ref.p) : undefined;
    const cl = c.CL(dom.ref?.c);
    const color = colorOf(c, dom.ref);
    return {
      text: p ? p.name : cl ? cl.name : 'Booked',
      sub: p && cl ? cl.name : '',
      cls: '',
      color,
      ink: textOn(color),
      mixed: w.mixed,
      multi,
      ticks,
    };
  }
  if (dom.st === ST.INTERNAL)
    return { text: dom.ref?.l || 'Internal', sub: '', cls: 'internal', mixed: w.mixed, multi, ticks };
  const k = statusKeyOf(dom.st);
  const t: Record<string, string> = {
    idle: 'Idle',
    training: 'Training',
    leave: 'Leave',
    unplanned: 'Not booked',
    na: 'Not joined',
    off: 'Holiday',
  };
  return { text: t[k] ?? '', sub: '', cls: k, mixed: w.mixed, multi, ticks };
}

function periodDays(c: Calc, ids: string[], from: string, to: string): ExecPeriodDays {
  const m = metrics(c.M, ids, from, to);
  return {
    from,
    to,
    workingDays: m.workingDays,
    scheduled: m.scheduled,
    booked: m.alloc + m.internal,
    idle: m.idle,
    leave: m.leave,
    training: m.training,
    notBooked: m.unplanned,
    partial: !!c.data.historyFrom && from < c.data.historyFrom,
  };
}

/** The executive report for the working date `c.date` and the next `n` weeks (default 6). */
export function executiveReport(c: Calc, n: ExecWeeks = 6): ExecutiveReport {
  const iso = c.date;
  const m0 = monday(c);
  const end = weeksEnd(c, n);
  const f = dayFigures(c, iso);
  const active = activeRes(c);
  const ids = active.map((r) => r.id);

  const heads = Array.from({ length: n }, (_, w) => {
    const a = addDays(m0, w * 7);
    return { from: a, to: addDays(a, 4), label: w === 0 ? 'This week' : 'Week ' + (w + 1) };
  });

  // Capacity by week (prototype capacityByWeek): average people per working day, Mon–Sun, rounded.
  const capacity = heads.map((h) => {
    let wd = 0,
      bk = 0,
      id = 0,
      lv = 0,
      nb = 0;
    for (let d = h.from; d <= addDays(h.from, 6); d = addDays(d, 1)) {
      if (!isWorkIso(c, d)) continue;
      wd++;
      const k = counts(c, d);
      bk += k[ST.WORK]! + k[ST.INTERNAL]!;
      id += k[ST.IDLE]!;
      lv += k[ST.LEAVE]!;
      nb += k[ST.UNPLANNED]!;
    }
    const avg = (v: number) => (wd ? Math.round(v / wd) : 0);
    return {
      label: h.label,
      from: h.from,
      to: h.to,
      workingDays: wd,
      booked: avg(bk),
      idle: avg(id),
      leave: avg(lv),
      notBooked: avg(nb),
      total: ids.length,
    };
  });

  const rows = peopleRows(c, { sort: 'free' }, n).map((x) => {
    const g = weekGrid(c.M, x.r.id, m0, n) as Parameters<typeof weekCell>[1][];
    const a = x.a ?? availability(c.M, x.r.id, iso);
    return {
      ...person(x.r),
      cells: g.map((w) => weekCell(c, w)),
      idleNow: x.st === ST.IDLE,
      availableFrom: x.st === ST.IDLE ? iso : (a?.freeFrom ?? null),
    };
  });

  const own = (isP: boolean) =>
    ownerLoad(c, isP)
      .rows.filter((d) => d.ps.length)
      .map((d) => ({ name: d.n, projects: d.ps.length, people: d.direct.size + d.onClient.size }))
      .sort((a, b) => b.projects - a.projects || a.name.localeCompare(b.name));
  const artists = crewLoad(c, false, iso, end);
  const animators = crewLoad(c, true, iso, end);
  const clientsToday = new Set<string>();
  for (const r of active) {
    const s = statusAt(c.M, r.id, iso);
    if (s.st === ST.WORK && s.ref?.c) clientsToday.add(s.ref.c);
  }

  return {
    date: iso,
    today: c.today,
    weeks: n,
    period: { from: m0, to: end },
    status: {
      total: f.total,
      booked: f.booked,
      idle: f.idle,
      training: f.training,
      leave: f.leave,
      notBooked: f.unplanned,
      pctBooked: f.pctBooked,
    },
    idleNow: active.filter((r) => statusAt(c.M, r.id, iso).st === ST.IDLE).map(person),
    capacity,
    grid: { heads, rows },
    availability: availSoon(c, n).map((x) => ({
      ...person(x.r),
      currentlyOn: x.st === ST.WORK ? refLabel(c, x.ref) : refLabel(c, x.ref) || stLabel(x.st),
      ...(x.st === ST.WORK ? { color: colorOf(c, x.ref) } : {}),
      bookingEnds: x.a.allocEnd,
      availableFrom: x.a.freeFrom!,
    })),
    leave: upcomingLeave(c, n).map((x) => {
      const half = x.a.lt === 'Half Day';
      return {
        ...person(x.r),
        from: x.a.s,
        to: x.a.e,
        halfDay: half,
        workingDays: half ? null : workDaysBetween(c, x.a.s < iso ? iso : x.a.s, x.a.e),
        type: String(x.a.lt || 'Leave'),
      };
    }),
    holidays: c.data.settings.holidays
      .filter((h) => h.d >= iso && h.d <= end)
      .map((h) => ({ d: h.d, label: h.label })),
    attention: attention(c, n),
    utilisation: {
      artists: Math.round(avgLoad(artists) * 100),
      artistCount: artists.length,
      animators: Math.round(avgLoad(animators) * 100),
      animatorCount: animators.length,
    },
    days: {
      current: periodDays(c, ids, m0, end),
      previous: periodDays(c, ids, addDays(m0, -n * 7), addDays(m0, -1)),
    },
    projects: { active: c.data.projects.filter(OPEN).length, clientsToday: clientsToday.size },
    producers: own(true),
    leads: own(false),
    joining: upcomingJoiners(c, n).map((r) => ({ ...person(r), joining: r.joining })),
    leaving: leavingSoon(c, n).map((r) => ({ ...person(r), exit: r.exit! })),
  };
}
