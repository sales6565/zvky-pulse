/**
 * Studio calculations shared by every Phase 4 screen (dashboard, bookings, load, idle analysis, leave, profiles).
 * Ported from the prototype's view helpers (app.js: counts, availSoon, allLeave, attention, graphSeries, whoData,
 * idleData, ownerLoad, crewLoad, peopleRows, bk*, workRuns, ownersFor). Every figure comes from ONE engine matrix
 * (@pulse/core buildMatrix / metrics / statusAt / availability), so the screens always reconcile with each other.
 * No new formulas: load % = (booked + internal) ÷ scheduled days, exactly as the engine and the prototype.
 * Display only — the server recomputes and re-checks everything that is stored.
 */
import {
  addDays,
  availability,
  dow,
  iso2n,
  key,
  metrics,
  mkIsWork,
  MON,
  n2iso,
  scan,
  ST,
  statusAt,
  WORK,
  warnings,
  DAY,
  type Availability,
  type Matrix,
  type Range,
  type State,
  type Warning,
} from '@pulse/core';
import type { ClientView, ProjectView, ResourceView, StudioState } from '../data/studio';

/** Everything a calculation needs: the loaded state, its matrix, the working date and the studio's today. */
export interface Calc {
  data: StudioState;
  M: Matrix;
  /** Selected working date (header). */
  date: string;
  /** Today in the studio time zone (server `today`). */
  today: string;
  R: (id: string | null | undefined) => ResourceView | undefined;
  CL: (id: string | null | undefined) => ClientView | undefined;
  PR: (id: string | null | undefined) => ProjectView | undefined;
  /** Open projects per client (prototype maps.clientProjects). */
  clientProjects: Map<string, ProjectView[]>;
  /** Engine warnings for the working date (prototype S.W). */
  W: Warning[];
  isWork: (n: number) => boolean;
}

export const OPEN = (p: Pick<ProjectView, 'status' | 'archived'>) =>
  !['Closed', 'Completed'].includes(p.status) && !p.archived;

export function makeCalc(data: StudioState, M: Matrix, date: string): Calc {
  const res = new Map(data.resources.map((r) => [r.id, r]));
  const cli = new Map(data.clients.map((c) => [c.id, c]));
  const pro = new Map(data.projects.map((p) => [p.id, p]));
  const clientProjects = new Map<string, ProjectView[]>();
  for (const p of data.projects)
    if (!['Closed', 'Completed'].includes(p.status))
      clientProjects.set(p.clientId, [...(clientProjects.get(p.clientId) ?? []), p]);
  let W: Warning[] | null = null;
  return {
    data,
    M,
    date,
    today: data.today,
    R: (id) => (id ? res.get(id) : undefined),
    CL: (id) => (id ? cli.get(id) : undefined),
    PR: (id) => (id ? pro.get(id) : undefined),
    clientProjects,
    get W() {
      return (W ??= warnings(data as unknown as State, M, date));
    },
    isWork: mkIsWork(data.settings),
  };
}

// ---------------------------------------------------------------- dates

export function weekStart(iso: string) {
  const n = iso2n(iso);
  return n2iso(n - ((dow(n) + 6) % 7));
}
export function monthBounds(iso: string): [string, string] {
  const y = +iso.slice(0, 4),
    m = +iso.slice(5, 7);
  const a = `${y}-${String(m).padStart(2, '0')}-01`;
  const b = n2iso(Math.round(Date.UTC(y, m, 1) / DAY) - 1);
  return [a, b];
}
export function monthLabel(iso: string) {
  const d = new Date(iso2n(iso) * DAY);
  return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
}
export function isWorkIso(c: Calc, iso: string) {
  const i = iso2n(iso) - c.M.min;
  return i >= 0 && i < c.M.n ? !c.M.off[i] : c.isWork(iso2n(iso));
}
export function holidayName(c: Calc, iso: string) {
  return c.data.settings.holidays.find((x) => x.d === iso)?.label ?? '';
}
export function workDaysBetween(c: Calc, a: string, b: string) {
  let n = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (isWorkIso(c, d)) n++;
  return n;
}
export const monday = (c: Calc) => weekStart(c.date);
export const weeksEnd = (c: Calc, n = 6) => addDays(monday(c), n * 7 - 1);

/** Matrix horizon (prototype horizon()): earliest booking → 180 days past the latest of data end, today, date. */
export function horizonOf(s: Pick<StudioState, 'alloc' | 'today'>, date: string) {
  let start: string | null = null,
    dataEnd: string | null = null;
  for (const id in s.alloc)
    for (const x of s.alloc[id]!) {
      if (!start || x.s < start) start = x.s;
      if (x.t !== 'leave' && (!dataEnd || x.e > dataEnd)) dataEnd = x.e;
    }
  if (!start) start = addDays(s.today, -60);
  if (!dataEnd) dataEnd = s.today;
  // The working date only widens the horizon when it falls outside it, so moving the date normally does not
  // rebuild the matrix (Phase 4 performance).
  if (date < start) start = addDays(date, -30);
  const end = addDays([dataEnd, s.today, date].sort().pop()!, 180);
  return { start, end, planEnd: end, dataEnd };
}

// ---------------------------------------------------------------- people and labels

/**
 * P-45 project-mapping provenance of a client booking: `manual` (a person chose the project), `carried` (an import
 * kept a project a person confirmed earlier), `review` (a project from before provenance was recorded — needs a
 * person to confirm it) or `unmapped` (client-level, "Assign to project").
 */
export function mappingOf(
  r: Pick<Range, 't' | 'p'> & { mp?: unknown },
): 'manual' | 'carried' | 'review' | 'unmapped' | null {
  if (r.t !== 'client') return null;
  if (!r.p) return 'unmapped';
  return r.mp === 'manual' || r.mp === 'carried' ? r.mp : 'review';
}
/** A booking that needs "Assign to project" or a confirmation of its project. */
export const needsMapping = (r: Pick<Range, 't' | 'p'> & { mp?: unknown }) => {
  const m = mappingOf(r);
  return m === 'unmapped' || m === 'review';
};
export const activeRes = (c: Calc) => c.data.resources.filter((r) => r.status !== 'Inactive');
export const isAnim = (r: Pick<ResourceView, 'primary'>) => /anim/i.test(r.primary || '');
export const depts = (c: Calc) =>
  [...new Set(activeRes(c).map((r) => r.dept))].filter(Boolean).sort((a, b) => a.localeCompare(b));

export function refLabel(c: Calc, ref: Range | null | undefined): string {
  if (!ref) return '';
  if (ref.t === 'client') {
    const cl = c.CL(ref.c);
    const p = ref.p ? c.PR(ref.p) : undefined;
    return (cl ? cl.name : 'Client') + (p ? ' · ' + p.name : '');
  }
  if (ref.t === 'internal') return ref.l || 'Internal';
  if (ref.t === 'training') return ref.l || 'Training';
  if (ref.t === 'leave') return 'Leave';
  if (ref.t === 'idle') return 'Idle';
  return '';
}
export function colorOf(c: Calc, ref: Range | null | undefined) {
  if (!ref) return '#999';
  const cl = ref.c ? c.CL(ref.c) : undefined;
  return cl ? cl.color : '#8A93A3';
}
export function stLabel(st: number) {
  return (
    {
      0: 'Holiday / weekend',
      1: 'Booked',
      2: 'Internal',
      3: 'Idle',
      4: 'Leave',
      5: 'Training',
      6: 'Not booked',
      7: 'Not joined',
    } as Record<number, string>
  )[st]!;
}

/** Producer / lead for a booking; client-level bookings fall back to the client's projects (prototype ownersFor). */
export function ownersFor(ref: Range | null | undefined, r: ResourceView, projects: ProjectView[]) {
  if (!ref || !WORK.has(ref.t)) return { producer: '', leads: [] as string[] };
  const want = isAnim(r) ? 'Animation' : 'Static Art';
  const pickLead = (p: ProjectView) => {
    const m = p.leads.filter((l) => l.discipline === want);
    return (m.length ? m : p.leads).map((l) => l.name);
  };
  const p = ref.p ? projects.find((x) => x.id === ref.p) : undefined;
  if (p) return { producer: p.producer, leads: pickLead(p) };
  const ps = projects.filter((x) => x.clientId === ref.c && !['Closed', 'Completed'].includes(x.status));
  return {
    producer: [...new Set(ps.map((x) => x.producer).filter(Boolean))].join(', '),
    leads: [...new Set(ps.flatMap(pickLead))],
  };
}

// ---------------------------------------------------------------- dashboard

/** People per status on a day (prototype counts): index = ST code. */
export function counts(c: Calc, iso: string) {
  const out = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const r of c.data.resources) out[statusAt(c.M, r.id, iso).st]!++;
  return out;
}
/** Headline figures for a day: total = active people who have joined (not NA); booked = client + internal. */
export function dayFigures(c: Calc, iso: string) {
  const n = counts(c, iso);
  const total = activeRes(c).filter((r) => statusAt(c.M, r.id, iso).st !== ST.NA).length;
  const booked = n[ST.WORK]! + n[ST.INTERNAL]!;
  return {
    total,
    booked,
    idle: n[ST.IDLE]!,
    leave: n[ST.LEAVE]!,
    training: n[ST.TRAINING]!,
    unplanned: n[ST.UNPLANNED]!,
    pctBooked: total ? Math.round((booked / total) * 100) : 0,
    counts: n,
  };
}

export interface FreeSoon {
  r: ResourceView;
  a: Availability;
  st: number;
  ref: Range | null;
}
/** People who become free within n weeks (prototype availSoon). */
export function availSoon(c: Calc, n = 6): FreeSoon[] {
  const end = weeksEnd(c, n);
  const out: FreeSoon[] = [];
  for (const r of activeRes(c)) {
    const s = statusAt(c.M, r.id, c.date);
    if (s.st === ST.NA || s.st === ST.IDLE) continue;
    const a = availability(c.M, r.id, c.date);
    if (!a || !a.freeFrom || a.freeFrom > end || a.freeFrom <= c.date) continue;
    out.push({ r, a, st: s.st, ref: s.ref });
  }
  return out.sort((x, y) =>
    x.a.freeFrom! < y.a.freeFrom! ? -1 : x.a.freeFrom! > y.a.freeFrom! ? 1 : x.r.name.localeCompare(y.r.name),
  );
}

export interface LeaveEntry {
  r: ResourceView;
  a: Range;
}
/** Every leave range, de-duplicated against MIS copies of the same leave (prototype allLeave). */
export function allLeave(c: Calc): LeaveEntry[] {
  const out: LeaveEntry[] = [];
  for (const r of c.data.resources) {
    const L = (c.data.alloc[r.id] ?? []).filter((a) => a.t === 'leave');
    const mine = L.filter((a) => a.src !== 'mis');
    const seen = new Set<string>();
    for (const a of L) {
      const k = a.s + a.e;
      if (seen.has(k)) continue;
      if (a.src !== 'mis' || !mine.some((m) => m.s <= a.e && m.e >= a.s)) {
        seen.add(k);
        out.push({ r, a });
      }
    }
  }
  return out.sort((x, y) => (x.a.s < y.a.s ? -1 : x.a.s > y.a.s ? 1 : x.r.name.localeCompare(y.r.name)));
}
export function upcomingLeave(c: Calc, n = 6, all = allLeave(c)) {
  const end = weeksEnd(c, n);
  return all.filter((x) => x.a.e >= c.date && x.a.s <= end);
}

export interface Attention {
  sev: 'high' | 'mid' | 'low';
  title: string;
  who: string;
  rid?: string;
  text: string;
  go?: string;
}
const fmtShort = (iso: string) => {
  const d = new Date(iso2n(iso) * DAY);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};
const fmtWd = (iso: string) => {
  const d = new Date(iso2n(iso) * DAY);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]} ${fmtShort(iso)}`;
};
export const plural = (n: number, a: string, b?: string) => `${n} ${n === 1 ? a : (b ?? a + 's')}`;

/**
 * Needs attention (prototype attention()), plus the Phase 4 additions the owner listed: people serving notice
 * (exit date within 4 weeks) and upcoming joiners. The extra items only list facts already shown elsewhere
 * (exit and joining dates); they add no calculation.
 */
export function attention(c: Calc, n = 6): Attention[] {
  const items: Attention[] = [];
  const end = weeksEnd(c, n);
  const names = (arr: string[]) =>
    arr.slice(0, 6).join(', ') + (arr.length > 6 ? ` +${arr.length - 6} more` : '');
  c.W.filter((w) => w.kind === 'conflict').forEach((w) =>
    items.push({
      sev: 'high',
      title: 'Double-booked',
      who: c.R(w.resource)?.name ?? '',
      rid: w.resource,
      text: `${fmtShort(w.s!)} – ${fmtShort(w.e!)}: booked on two projects at once.`,
    }),
  );
  const idleNow = activeRes(c).filter((r) => statusAt(c.M, r.id, c.date).st === ST.IDLE);
  const longIdle = c.W.filter((w) => w.kind === 'long-idle' && (w.s ?? '') <= end);
  if (idleNow.length) {
    const days = metrics(
      c.M,
      idleNow.map((r) => r.id),
      c.date,
      end,
    ).idle;
    items.push({
      sev: 'high',
      title: `${plural(idleNow.length, 'person', 'people')} idle now`,
      who: '',
      text: `${days} idle resource-days ahead in the period. ${longIdle.length ? `${plural(longIdle.length, 'person is', 'people are')} idle for 2+ weeks in a row. ` : ''}${names(idleNow.map((r) => r.name))}`,
      go: '/reports?tab=idle',
    });
  }
  const soon = availSoon(c, n).filter((x) => iso2n(x.a.freeFrom!) - iso2n(c.date) <= 14);
  if (soon.length)
    items.push({
      sev: 'mid',
      title: `${plural(soon.length, 'person frees', 'people free')} up within 2 weeks`,
      who: '',
      text: soon.map((x) => `${x.r.name} (${fmtShort(x.a.freeFrom!)})`).join(', '),
      go: '/bookings?v=6w',
    });
  c.data.resources
    .filter(
      (r) => r.status !== 'Inactive' && r.joining && r.joining >= c.date && r.joining <= addDays(c.date, 21),
    )
    .forEach((r) => {
      const booked = (c.data.alloc[r.id] ?? []).some((a) => WORK.has(a.t) && a.e >= r.joining);
      if (!booked)
        items.push({
          sev: 'mid',
          title: 'New joinee not allocated',
          who: r.name,
          rid: r.id,
          text: `Joins ${fmtWd(r.joining)} with no project yet.`,
        });
    });
  const noProd = c.data.projects.filter((p) => OPEN(p) && !p.producer);
  if (noProd.length)
    items.push({
      sev: 'low',
      title: `${plural(noProd.length, 'project has', 'projects have')} no producer`,
      who: '',
      text: names(noProd.map((p) => p.name)),
      go: '/projects',
    });
  return items;
}

/** People joining within n weeks (X4: shown as upcoming; not in capacity before joining). */
export function upcomingJoiners(c: Calc, n = 6) {
  const end = weeksEnd(c, n);
  return c.data.resources
    .filter((r) => r.status !== 'Inactive' && r.joining && r.joining > c.date && r.joining <= end)
    .sort((a, b) => a.joining.localeCompare(b.joining) || a.name.localeCompare(b.name));
}
/** People with an exit date on or after the working date within n weeks (X3: "Leaving on"). */
export function leavingSoon(c: Calc, n = 6) {
  const end = weeksEnd(c, n);
  return c.data.resources
    .filter((r) => r.exit && r.exit >= c.date && r.exit <= end)
    .sort((a, b) => (a.exit ?? '').localeCompare(b.exit ?? '') || a.name.localeCompare(b.name));
}

export interface GDay {
  i: number;
  iso: string;
  b: number;
  d: number;
  l: number;
}
export interface GWeek {
  k: string;
  n: number;
  b: number;
  d: number;
  l: number;
  B: number;
  D: number;
  L: number;
  days: GDay[];
}
/** Booked / idle / leave people per working day and per week (prototype graphSeries). */
export function graphSeries(c: Calc, a: string, b: string) {
  const M = c.M;
  const A = Math.max(0, iso2n(a) - M.min),
    B = Math.min(M.n - 1, iso2n(b) - M.min);
  const ids = activeRes(c)
    .map((r) => r.id)
    .filter((id) => M.rows[id]);
  const days: GDay[] = [];
  for (let i = A; i <= B; i++) {
    if (M.off[i]) continue;
    let bk = 0,
      id = 0,
      lv = 0;
    for (const r of ids) {
      const s = M.rows[r]!.st[i];
      if (s === 1 || s === 2) bk++;
      else if (s === 3) id++;
      else if (s === 4) lv++;
    }
    days.push({ i, iso: n2iso(M.min + i), b: bk, d: id, l: lv });
  }
  const weeks: GWeek[] = [];
  days.forEach((x) => {
    const k = weekStart(x.iso);
    let w = weeks[weeks.length - 1];
    if (!w || w.k !== k) {
      w = { k, n: 0, b: 0, d: 0, l: 0, B: 0, D: 0, L: 0, days: [] };
      weeks.push(w);
    }
    w.n++;
    w.b += x.b;
    w.d += x.d;
    w.l += x.l;
    w.days.push(x);
  });
  weeks.forEach((w) => {
    w.B = w.b / w.n;
    w.D = w.d / w.n;
    w.L = w.l / w.n;
  });
  return { days, weeks };
}

export type WhoScope = 'day' | 'week' | '4w';
export function whoRange(c: Calc, sc: WhoScope) {
  if (sc === 'week') {
    const a = weekStart(c.date);
    return { sc, a, b: addDays(a, 4), label: `Week of ${fmtShort(a)}` };
  }
  if (sc === '4w') {
    const a = weekStart(c.date);
    return { sc, a, b: addDays(a, 25), label: `${fmtShort(a)} – ${fmtShort(addDays(a, 25))}` };
  }
  return { sc: 'day' as const, a: c.date, b: c.date, label: fmtWd(c.date) };
}
/** Who is idle / on leave in a day, week or four weeks (prototype whoData). */
export function whoData(c: Calc, scope: WhoScope) {
  const M = c.M,
    R0 = whoRange(c, scope);
  const A = Math.max(0, iso2n(R0.a) - M.min),
    B = Math.min(M.n - 1, iso2n(R0.b) - M.min);
  let wd = 0;
  for (let i = A; i <= B; i++) if (!M.off[i]) wd++;
  const idle: { r: ResourceView; days: number; since: string; next: string | null; nref: Range | null }[] =
    [];
  const leave: { r: ResourceView; days: number; ref: Range | null }[] = [];
  let idleDays = 0,
    leaveDays = 0;
  for (const r of activeRes(c)) {
    const row = M.rows[r.id];
    if (!row) continue;
    let di = 0,
      dl = 0,
      lref: Range | null = null;
    for (let i = A; i <= B; i++) {
      if (row.st[i] === ST.IDLE) di++;
      else if (row.st[i] === ST.LEAVE) {
        dl++;
        lref = lref || row.ref[i]!;
      }
    }
    if (di) {
      idleDays += di;
      const first = A + [...row.st.slice(A, B + 1)].findIndex((x) => x === ST.IDLE);
      let s0 = first;
      while (s0 > 0 && (row.st[s0 - 1] === ST.IDLE || M.off[s0 - 1])) s0--;
      while (M.off[s0] && s0 < first) s0++;
      let nx = -1;
      for (let i = first + 1; i < M.n; i++) {
        const x = row.st[i];
        if (x === ST.WORK || x === ST.INTERNAL || x === ST.TRAINING) {
          nx = i;
          break;
        }
      }
      idle.push({
        r,
        days: di,
        since: n2iso(M.min + s0),
        next: nx < 0 ? null : n2iso(M.min + nx),
        nref: nx < 0 ? null : row.ref[nx]!,
      });
    }
    if (dl) {
      leaveDays += dl;
      leave.push({ r, days: dl, ref: lref });
    }
  }
  const by = (x: { days: number; r: ResourceView }, y: { days: number; r: ResourceView }) =>
    y.days - x.days || x.r.name.localeCompare(y.r.name);
  idle.sort(
    R0.sc === 'day'
      ? (x, y) => (x.since < y.since ? -1 : x.since > y.since ? 1 : x.r.name.localeCompare(y.r.name))
      : by,
  );
  leave.sort(by);
  return { ...R0, wd, idle, leave, idleDays, leaveDays };
}

// ---------------------------------------------------------------- idle analysis (X5)

export type IdlePeriodKey = 'l30' | 'lm' | 'tm' | 'n30' | 'n60' | 'custom';
export function idlePeriod(c: Calc, k: IdlePeriodKey, custom: { a?: string; b?: string } = {}) {
  const iso = c.date;
  const [m0, m1] = monthBounds(iso);
  const [pm0, pm1] = monthBounds(addDays(m0, -1));
  const t: Record<IdlePeriodKey, [string, string, string]> = {
    l30: [addDays(iso, -30), addDays(iso, -1), 'Last 30 days'],
    lm: [pm0, pm1, monthLabel(pm0)],
    tm: [m0, m1, monthLabel(m0)],
    n30: [iso, addDays(iso, 29), 'Next 30 days'],
    n60: [iso, addDays(iso, 59), 'Next 60 days'],
    custom: [custom.a || m0, custom.b || m1, 'Custom range'],
  };
  const [a, b, label] = t[k] ?? t.tm;
  return b < a ? ([b, a, label] as const) : ([a, b, label] as const);
}
export function idleData(c: Calc, u: { p: IdlePeriodKey; dept: string; a?: string; b?: string }) {
  const [a, b, label] = idlePeriod(c, u.p, u);
  const people = activeRes(c).filter((r) => (!u.dept || r.dept === u.dept) && c.M.rows[r.id]);
  const ids = people.map((r) => r.id);
  const M = c.M;
  const A = Math.max(0, iso2n(a) - M.min),
    B = Math.min(M.n - 1, iso2n(b) - M.min);
  const tot = metrics(M, ids, a, b);
  const per = people
    .map((r) => {
      const row = M.rows[r.id]!;
      let d = 0,
        first: number | null = null,
        streak = 0,
        best = 0;
      for (let i = A; i <= B; i++) {
        if (M.off[i]) continue;
        if (row.st[i] === ST.IDLE) {
          d++;
          first = first ?? i;
          streak++;
          best = Math.max(best, streak);
        } else streak = 0;
      }
      return { r, d, first: first != null ? n2iso(M.min + first) : null, best };
    })
    .filter((x) => x.d)
    .sort((x, y) => y.d - x.d || x.r.name.localeCompare(y.r.name));
  const perDay: { iso: string; c: number }[] = [];
  for (let i = A; i <= B; i++) {
    if (M.off[i]) continue;
    let n = 0;
    for (const id of ids) if (M.rows[id]!.st[i] === ST.IDLE) n++;
    perDay.push({ iso: n2iso(M.min + i), c: n });
  }
  const byDept = new Map<string, { d: number; n: number }>();
  per.forEach((x) => {
    const v = byDept.get(x.r.dept) ?? { d: 0, n: 0 };
    v.d += x.d;
    v.n++;
    byDept.set(x.r.dept, v);
  });
  const idleNow = people.filter((r) => statusAt(M, r.id, c.date).st === ST.IDLE);
  const upcoming = people
    .map((r) => {
      const s = statusAt(M, r.id, c.date);
      if (s.st === ST.IDLE) return null;
      const f = scan(M, r.id, addDays(c.date, 1), (st) => st === ST.IDLE, 45);
      return f != null ? { r, first: n2iso(M.min + f), from: refLabel(c, s.ref) } : null;
    })
    .filter((x): x is { r: ResourceView; first: string; from: string } => !!x)
    .sort((x, y) => (x.first < y.first ? -1 : x.first > y.first ? 1 : x.r.name.localeCompare(y.r.name)));
  return {
    a,
    b,
    label,
    tot,
    per,
    perDay,
    byDept: [...byDept.entries()].sort((x, y) => y[1].d - x[1].d),
    idleNow,
    upcoming,
    people: people.length,
  };
}

// ---------------------------------------------------------------- load

export type LoadPeriodKey = 'w2' | 'w4' | 'w6' | 'm';
export function loadPeriod(c: Calc, k: LoadPeriodKey): [string, string, string] {
  const t = c.date;
  const [m0, m1] = monthBounds(t);
  const p: Record<LoadPeriodKey, [string, string, string]> = {
    w2: [t, addDays(t, 13), 'Next 2 weeks'],
    w4: [t, addDays(t, 27), 'Next 4 weeks'],
    w6: [t, weeksEnd(c, 6), 'Next 6 weeks'],
    m: [m0, m1, monthLabel(t)],
  };
  return p[k] ?? p.w4;
}

/** Producer and lead names: MIS order first, then everyone named on a project (prototype maps.producers/leads). */
export function ownerNames(c: Calc, isP: boolean) {
  const ord = c.data.settings.misOrder?.[isP ? 'producers' : 'leads'] ?? [];
  const people = new Set<string>();
  if (isP)
    c.data.projects.forEach((p) => {
      if (p.producer) people.add(p.producer);
      p.coProducers.forEach((x) => people.add(x));
    });
  else c.data.projects.forEach((p) => p.leads.forEach((l) => people.add(l.name)));
  return [...new Set([...ord, ...[...people].sort()])];
}

export interface OwnerRow {
  n: string;
  ps: ProjectView[];
  direct: Set<string>;
  onClient: Set<string>;
  cids: Set<string>;
  clients: string[];
  disc: { s: number; a: number; lines: number } | null;
  asRes?: ResourceView;
  sharedWith: string[];
}
/** Producer / lead load (prototype ownerLoad): open projects per person and people booked under them today. */
export function ownerLoad(c: Calc, isP: boolean) {
  const names = ownerNames(c, isP);
  const today = new Map<string, Range>();
  for (const r of activeRes(c)) {
    const s = statusAt(c.M, r.id, c.date);
    if (s.st === ST.WORK && s.ref) today.set(r.id, s.ref);
  }
  const subClient = (p: ProjectView) =>
    c.data.clients.find(
      (cl) =>
        cl.id !== p.clientId &&
        (key(p.name) === key(cl.name) || key(p.name).startsWith(key(cl.name) + ' - ')),
    );
  const clientsOf = (p: ProjectView) => {
    const sc = subClient(p);
    return sc ? [sc.id] : [p.clientId];
  };
  // The prototype's OPEN ignores the Phase 3 archive flag; archived projects are always closed, so this matches.
  const open = (p: ProjectView) => !['Closed', 'Completed'].includes(p.status);
  const base: OwnerRow[] = names.map((n) => {
    const ps = c.data.projects.filter(
      (p) =>
        open(p) && (isP ? p.producer === n || p.coProducers.includes(n) : p.leads.some((l) => l.name === n)),
    );
    const pids = new Set(ps.map((p) => p.id));
    const cids = new Set(ps.flatMap(clientsOf));
    const direct = new Set<string>(),
      onClient = new Set<string>();
    for (const [rid, ref] of today) {
      if (ref.p && pids.has(ref.p)) direct.add(rid);
      else if (ref.c && cids.has(ref.c)) onClient.add(rid);
    }
    const clients = [...new Set(ps.map((p) => p.clientId))];
    const mine = isP ? [] : ps.flatMap((p) => p.leads.filter((l) => l.name === n));
    const disc = isP
      ? null
      : {
          s: mine.filter((l) => l.discipline === 'Static Art').length,
          a: mine.filter((l) => l.discipline === 'Animation').length,
          lines: mine.length,
        };
    const asRes = c.data.resources.find((r) => key(r.name) === key(n));
    return { n, ps, direct, onClient, cids, clients, disc, asRes, sharedWith: [] };
  });
  base.forEach((d) => {
    d.sharedWith = base
      .filter((o) => o !== d && o.ps.length && [...o.cids].some((x) => d.cids.has(x)))
      .map((o) => o.n);
  });
  const unowned = c.data.projects.filter((p) => open(p) && (isP ? !p.producer : !p.leads.length));
  return { rows: base, unowned, openProjects: c.data.projects.filter(open).length };
}

export interface CrewRow {
  r: ResourceView;
  m: ReturnType<typeof metrics>;
  s: ReturnType<typeof statusAt>;
  av: Availability | null;
  refs: Range[];
  load: number;
}
/** Artist / animator load in a period (prototype crewLoad). */
export function crewLoad(c: Calc, anim: boolean, a: string, b: string): CrewRow[] {
  return activeRes(c)
    .filter((r) => isAnim(r) === anim)
    .map((r) => {
      const m = metrics(c.M, [r.id], a, b);
      const s = statusAt(c.M, r.id, c.date);
      const av = availability(c.M, r.id, c.date);
      const refs = new Map<string, Range>();
      for (const x of c.data.alloc[r.id] ?? [])
        if (WORK.has(x.t) && x.s <= b && x.e >= a) refs.set((x.c || x.l) + '|' + (x.p || ''), x);
      const load = m.scheduled ? (m.alloc + m.internal) / m.scheduled : 0;
      return { r, m, s, av, refs: [...refs.values()], load };
    })
    .filter((x) => x.m.scheduled > 0);
}
export const bandOf = (l: number): [string, string] =>
  l >= 0.99
    ? ['Full', 'full']
    : l >= 0.75
      ? ['High', 'high']
      : l >= 0.5
        ? ['Part', 'part']
        : l > 0
          ? ['Low', 'low']
          : ['Free', 'free'];
/** Mean of per-person load % (CLAUDE.md: averages are the mean of per-person %). */
export const avgLoad = (rows: { load: number }[]) =>
  rows.length ? rows.reduce((s, x) => s + x.load, 0) / rows.length : 0;

// ---------------------------------------------------------------- six weeks and bookings

export interface PersonRow {
  r: ResourceView;
  st: number;
  ref: Range | null;
  multi?: number;
  a: Availability | null;
}
/** Six-week rows (prototype peopleRows). */
export function peopleRows(
  c: Calc,
  u: { q?: string; dept?: string; client?: string; show?: string; sort?: string },
  n = 6,
): PersonRow[] {
  let rows: PersonRow[] = activeRes(c)
    .map((r) => {
      const s = statusAt(c.M, r.id, c.date);
      return { r, st: s.st, ref: s.ref, multi: s.multi, a: availability(c.M, r.id, c.date) };
    })
    .filter((x) => x.st !== ST.NA || (x.r.joining && x.r.joining <= weeksEnd(c, n)));
  const q = key(u.q || '');
  if (q)
    rows = rows.filter((x) =>
      key(
        [x.r.name, x.r.primary, x.r.dept, x.r.level, x.r.software.join(' '), refLabel(c, x.ref)].join(' '),
      ).includes(q),
    );
  if (u.dept) rows = rows.filter((x) => x.r.dept === u.dept);
  const end = weeksEnd(c, n);
  if (u.client)
    rows = rows.filter((x) =>
      (c.data.alloc[x.r.id] ?? []).some((a) => a.c === u.client && a.e >= monday(c) && a.s <= end),
    );
  if (u.show === 'free')
    rows = rows.filter((x) => x.st === ST.IDLE || (x.a?.freeFrom && x.a.freeFrom <= end));
  if (u.show === 'idle') rows = rows.filter((x) => x.st === ST.IDLE);
  if (u.show === 'booked')
    rows = rows.filter((x) => {
      const m = metrics(c.M, [x.r.id], monday(c), end);
      return m.scheduled && m.alloc + m.internal + m.leave === m.scheduled;
    });
  const k = (x: PersonRow) => (x.st === ST.IDLE ? '0' : x.a?.freeFrom ? '1' + x.a.freeFrom : '9');
  return u.sort === 'name'
    ? rows.sort((a, b) => a.r.name.localeCompare(b.r.name))
    : rows.sort((a, b) => k(a).localeCompare(k(b)) || a.r.name.localeCompare(b.r.name));
}

export type BkView = 'day' | 'week' | 'month' | 'range' | '6w' | 'timeline';
export interface BkFilter {
  v: BkView;
  q: string;
  dept: string;
  role: string;
  client: string;
  proj: string;
  st: string[];
  from?: string;
  to?: string;
}
export const RANGE_MAX = 92;
/** From / To of the Date range view: two weeks from the selected week by default, capped at 92 days. */
export function bkRange(c: Calc, u: Pick<BkFilter, 'from' | 'to'>): [string, string] {
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  let a = ok(u.from) ? u.from! : weekStart(c.date);
  let b = ok(u.to) ? u.to! : addDays(a, 13);
  if (b < a) [a, b] = [b, a];
  if (iso2n(b) - iso2n(a) + 1 > RANGE_MAX) b = addDays(a, RANGE_MAX - 1);
  return [a, b];
}
export function bkPeriod(c: Calc, u: BkFilter): [string, string, string] {
  if (u.v === 'day') return [c.date, c.date, 'on this day'];
  if (u.v === 'week') {
    const a = weekStart(c.date);
    return [a, addDays(a, 6), 'this week'];
  }
  if (u.v === 'month') {
    const [a, b] = monthBounds(c.date);
    return [a, b, 'this month'];
  }
  if (u.v === '6w') return [monday(c), weeksEnd(c, 6), 'in these 6 weeks'];
  if (u.v === 'range') {
    const [a, b] = bkRange(c, u);
    return [a, b, 'in this period'];
  }
  return [c.date, addDays(c.date, 41), 'in the 6 weeks from the selected date'];
}
export const bkActive = (u: Pick<BkFilter, 'st' | 'client' | 'proj'>) =>
  !!(u.st.length || u.client || u.proj);
const statusKeyOf = (st: number) =>
  ['off', 'work', 'internal', 'idle', 'leave', 'training', 'unplanned', 'na'][st] ?? 'na';
/** Does one day (status + booking) pass the client / project / status filters? */
export function bkCellOk(
  u: Pick<BkFilter, 'st' | 'client' | 'proj'>,
  st: number,
  ref: Range | null | undefined,
) {
  if (u.st.length && !u.st.includes(statusKeyOf(st))) return false;
  if (u.proj) return !!ref && ref.p === u.proj;
  if (u.client) return !!ref && ref.c === u.client;
  return true;
}
export function bkRowOk(
  c: Calc,
  u: Pick<BkFilter, 'st' | 'client' | 'proj'>,
  rid: string,
  a: string,
  b: string,
) {
  if (!bkActive(u)) return true;
  const M = c.M,
    row = M.rows[rid];
  if (!row) return false;
  const A = Math.max(0, iso2n(a) - M.min),
    B = Math.min(M.n - 1, iso2n(b) - M.min);
  for (let i = A; i <= B; i++) {
    if (M.off[i]) continue;
    if (bkCellOk(u, row.st[i]!, row.ref[i])) return true;
  }
  return false;
}
export interface BkRow {
  r: ResourceView;
  st: number;
  ref: Range | null;
  multi?: number;
}
export function bkRows(c: Calc, u: BkFilter, roleOf: (r: ResourceView) => string): BkRow[] {
  const q = key(u.q || '');
  const [a, b] = bkPeriod(c, u);
  return c.data.resources
    .map((r) => {
      const s = statusAt(c.M, r.id, c.date);
      return { r, st: s.st, ref: s.ref, multi: s.multi };
    })
    .filter((x) => x.r.status !== 'Inactive' && (x.st !== ST.NA || u.v === 'timeline'))
    .filter(
      (x) =>
        (!q ||
          key(
            [x.r.name, x.r.primary, x.r.dept, x.r.level, x.r.software.join(' '), refLabel(c, x.ref)].join(
              ' ',
            ),
          ).includes(q)) &&
        (!u.dept || x.r.dept === u.dept) &&
        (!u.role || roleOf(x.r) === u.role),
    )
    .filter((x) => bkRowOk(c, u, x.r.id, a, b))
    .sort((p, q2) => p.r.name.localeCompare(q2.r.name));
}

/** Split a date range into runs of working days, so bars never sit on weekends or holidays. */
export function workRuns(c: Calc, a: string, b: string): [string, string][] {
  const out: [string, string][] = [];
  let cur: [string, string] | null = null;
  for (let n = iso2n(a), N = iso2n(b); n <= N; n++) {
    const iso = n2iso(n);
    if (isWorkIso(c, iso)) {
      if (cur) cur[1] = iso;
      else {
        cur = [iso, iso];
        out.push(cur);
      }
    } else cur = null;
  }
  return out;
}

// ---------------------------------------------------------------- leave board

export type LeaveRangeKey = 'next' | 'month' | '3m' | 'custom';
export function leaveRange(c: Calc, u: { range: LeaveRangeKey; a?: string; b?: string }): [string, string] {
  const t = c.date;
  const m0 = monthBounds(t)[0];
  if (u.range === 'month') return monthBounds(t);
  if (u.range === '3m')
    return [m0, monthBounds(addDays(monthBounds(addDays(monthBounds(m0)[1], 1))[1], 1))[1]];
  if (u.range === 'custom') {
    const a = u.a || m0,
      b = u.b || addDays(m0, 90);
    return b < a ? [b, a] : [a, iso2n(b) - iso2n(a) > 366 ? addDays(a, 366) : b];
  }
  return [addDays(weekStart(t), -7), addDays(weekStart(t), 7 * 10 - 1)];
}

/** The dashboard's figures for one department (or the whole studio). Exported for the reconciliation tests. */
export function dashboardFigures(c: Calc, dept = '') {
  const people = activeRes(c).filter((r) => !dept || r.dept === dept);
  const n = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const r of people) n[statusAt(c.M, r.id, c.date).st]!++;
  const total = people.length - n[ST.NA]!;
  const booked = n[ST.WORK]! + n[ST.INTERNAL]!;
  const end = weeksEnd(c, 4);
  const artists = crewLoad(c, false, c.date, end).filter((x) => !dept || x.r.dept === dept);
  const animators = crewLoad(c, true, c.date, end).filter((x) => !dept || x.r.dept === dept);
  const today = new Map<string, number>();
  for (const r of people) {
    const s = statusAt(c.M, r.id, c.date);
    if (s.st === ST.WORK && s.ref?.c) today.set(s.ref.c, (today.get(s.ref.c) ?? 0) + 1);
  }
  const m = metrics(
    c.M,
    people.map((r) => r.id),
    c.date,
    end,
  );
  return {
    total,
    booked,
    idle: n[ST.IDLE]!,
    leave: n[ST.LEAVE]!,
    training: n[ST.TRAINING]!,
    pctBooked: total ? Math.round((booked / total) * 100) : 0,
    artistLoad: Math.round(avgLoad(artists) * 100),
    animatorLoad: Math.round(avgLoad(animators) * 100),
    artists: artists.length,
    animators: animators.length,
    activeProjects: c.data.projects.filter(OPEN).length,
    clientsToday: today.size,
    workingDays: m.workingDays,
    capacityDays: m.scheduled,
    bookedDays: m.alloc + m.internal,
    idleDays: m.idle,
  };
}
