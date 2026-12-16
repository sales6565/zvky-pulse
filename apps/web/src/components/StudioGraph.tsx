/**
 * "Studio over time" chart with the prototype's six switchable styles (drawGraph): weekly, daily bars, area,
 * idle spotlight, lanes and idle calendar. The series come from lib/calc graphSeries (the shared engine
 * matrix). The SVG is built from numbers, month abbreviations and fixed words only — no user text — so the
 * markup string is safe to inject.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, dow, fmt, iso2n, MON } from '@pulse/core';
import type { ChartStyle } from '@pulse/shared';
import { graphSeries, weekStart, type Calc, type GDay, type GWeek } from '../lib/calc';

export const GSTYLES: [ChartStyle, string][] = [
  ['weekly', 'Weekly'],
  ['bars', 'Daily bars'],
  ['area', 'Area'],
  ['diverge', 'Idle spotlight'],
  ['lanes', 'Lanes'],
  ['cal', 'Idle calendar'],
];

const w = (b: string) => `<svg viewBox="0 0 28 18" width="28" height="18" aria-hidden="true">${b}</svg>`;
const B = 'var(--booked)',
  D = 'var(--idle)',
  L = 'var(--leave)';
/** Small style icons (prototype GICON). */
export const GICON: Record<ChartStyle, string> = {
  weekly: w(
    [3, 9, 15, 21]
      .map(
        (x, i) =>
          `<rect x="${x}" y="${6 + (i % 2)}" width="4" height="${11 - (i % 2)}" fill="${B}" rx="1"/><rect x="${x}" y="${3 + (i % 2)}" width="4" height="2.4" fill="${D}"/>`,
      )
      .join(''),
  ),
  bars: w(
    [...Array(12)]
      .map(
        (_, i) =>
          `<rect x="${1 + i * 2.25}" y="${5 + (i % 3)}" width="1.6" height="${12 - (i % 3)}" fill="${B}"/><rect x="${1 + i * 2.25}" y="${3 + (i % 3)}" width="1.6" height="1.8" fill="${D}"/>`,
      )
      .join(''),
  ),
  area: w(
    `<path d="M1 9 L7 7 L13 10 L19 6 L27 8 L27 17 L1 17Z" fill="${B}"/><path d="M1 6 L7 4 L13 7 L19 3 L27 5 L27 8 L19 6 L13 10 L7 7 L1 9Z" fill="${D}"/>`,
  ),
  diverge: w(
    `<path d="M1 8 L7 5 L13 7 L19 3 L27 6 L27 9 L1 9Z" fill="${B}"/><path d="M1 10 L27 10 L27 14 L19 12 L13 15 L7 13 L1 12Z" fill="${D}"/>`,
  ),
  lanes: w(
    `<path d="M1 4 L8 3 L15 5 L27 3" stroke="${B}" stroke-width="1.6" fill="none"/><path d="M1 10 L8 8 L15 11 L27 9" stroke="${D}" stroke-width="1.6" fill="none"/><path d="M1 16 L8 15 L15 14 L27 16" stroke="${L}" stroke-width="1.6" fill="none"/>`,
  ),
  cal: w(
    [0, 1, 2]
      .map((r) =>
        [0, 1, 2, 3, 4]
          .map(
            (c) =>
              `<rect x="${1 + c * 5.4}" y="${1 + r * 5.6}" width="4.6" height="4.8" rx="1" fill="${D}" fill-opacity="${[0.25, 0.5, 0.85, 0.4, 0.65, 0.3, 1, 0.55, 0.2, 0.75, 0.45, 0.9, 0.35, 0.6, 0.8][r * 5 + c]}"/>`,
          )
          .join(''),
      )
      .join(''),
  ),
};

export type GraphRange = 'past' | 'all' | 'next';
interface Pick {
  kind: 'day' | 'week' | 'cell';
  at?: (fx: number) => number;
  x?: (k: number) => number;
  y?: (k: number) => number;
}

function build(
  c: Calc,
  style: ChartStyle,
  days: GDay[],
  weeks: GWeek[],
  W: number,
  css: (n: string) => string,
) {
  const n = days.length;
  const t = c.today;
  const col = {
    b: css('--booked'),
    d: css('--idle'),
    l: css('--leave'),
    surf: css('--surface'),
    ink: css('--ink'),
  };
  const tK = days.findIndex((x) => x.iso >= t),
    sK = days.findIndex((x) => x.iso >= c.date);
  const selWeek = weekStart(c.date);
  const pat = `<defs><pattern id="g-lp" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="${col.l}"/><rect width="1.4" height="5" fill="${col.surf}" fill-opacity=".55"/></pattern></defs>`;
  const txt = (x: number, y: number, s: string | number, o = '') =>
    `<text x="${x}" y="${y}" font-size="10.5" fill="currentColor" fill-opacity=".5" ${o}>${s}</text>`;
  const grid = (top: number, h: number, max: number, step: number, x0 = 0) => {
    let s = '';
    for (let g = step; g <= max; g += step) {
      const y = top + h - (g / max) * h;
      s +=
        `<line x1="${x0}" x2="${W}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity=".08"/>` +
        txt(x0 + 3, y - 3, g);
    }
    return s;
  };
  const months = (xOf: (k: number) => number, y0: number, y1: number, H: number) => {
    let s = '',
      last = -1;
    days.forEach((x, k) => {
      const m = +x.iso.slice(5, 7) - 1;
      if (m !== last) {
        last = m;
        const X = xOf(k);
        s +=
          `<line x1="${X}" x2="${X}" y1="${y0}" y2="${y1}" stroke="currentColor" stroke-opacity=".12"/>` +
          txt(X + 4, H - 6, MON[m]!, 'font-size="11" fill-opacity=".6"');
      }
    });
    return s;
  };
  const todayLine = (x: number | null, y0: number, y1: number) =>
    x == null
      ? ''
      : `<line x1="${x}" x2="${x}" y1="${y0}" y2="${y1}" stroke="${col.ink}" stroke-opacity=".45" stroke-width="1.3" stroke-dasharray="4 3"/><text x="${x + 4}" y="${y0 + 9}" font-size="10.5" fill="${col.ink}" fill-opacity=".6">Today</text>`;
  const selBox = (x: number | null, bw: number, y0: number, h: number) =>
    x == null
      ? ''
      : `<rect x="${x - 1}" y="${y0}" width="${Math.max(3, bw + 2)}" height="${h}" fill="none" stroke="currentColor" stroke-width="1.6" rx="3"/>`;
  const niceMax = (m: number) => Math.max(10, Math.ceil(m / 25) * 25);
  let svg: string,
    pick: Pick,
    H = 220;
  const totMax = niceMax(Math.max(...days.map((x) => x.b + x.d + x.l)));

  if (style === 'bars' || style === 'area') {
    const top = 14,
      bot = 24,
      h = H - top - bot;
    const bw = W / n;
    const xOf =
      style === 'bars' ? (k: number) => k * bw : (k: number) => (n === 1 ? W / 2 : (k / (n - 1)) * W);
    const yOf = (val: number) => top + h - (val / totMax) * h;
    let body = '';
    if (style === 'bars') {
      const gap = bw > 4 ? 1 : 0;
      days.forEach((x, k) => {
        let y = top + h;
        const past = x.iso < t;
        (
          [
            [x.b, col.b],
            [x.d, col.d],
            [x.l, 'url(#g-lp)'],
          ] as [number, string][]
        ).forEach(([val, cc]) => {
          if (!val) return;
          const hh = (val / totMax) * h;
          y -= hh;
          body += `<rect x="${xOf(k).toFixed(1)}" y="${(y + 0.5).toFixed(1)}" width="${Math.max(1, bw - gap).toFixed(1)}" height="${Math.max(0, hh - 1).toFixed(1)}" fill="${cc}" opacity="${past ? 0.55 : 1}"/>`;
        });
      });
    } else {
      const layer = (lo: (x: GDay) => number, hi: (x: GDay) => number) =>
        'M' +
        days.map((x, k) => `${xOf(k).toFixed(1)},${yOf(hi(x)).toFixed(1)}`).join('L') +
        'L' +
        days
          .map((x, k) => [k, x] as const)
          .reverse()
          .map(([k, x]) => `${xOf(k).toFixed(1)},${yOf(lo(x)).toFixed(1)}`)
          .join('L') +
        'Z';
      const tx = tK < 0 ? W : xOf(tK);
      body = `<defs><linearGradient id="g-fade" x1="0" x2="${W}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="${tx / W}" stop-color="#fff" stop-opacity=".55"/><stop offset="${tx / W}" stop-color="#fff" stop-opacity="1"/></linearGradient><mask id="g-m"><rect width="${W}" height="${H}" fill="url(#g-fade)"/></mask></defs>
        <g mask="url(#g-m)"><path d="${layer(
          () => 0,
          (x) => x.b,
        )}" fill="${col.b}"/><path d="${layer(
          (x) => x.b,
          (x) => x.b + x.d,
        )}" fill="${col.d}" stroke="${col.surf}" stroke-width="1.2"/><path d="${layer(
          (x) => x.b + x.d,
          (x) => x.b + x.d + x.l,
        )}" fill="url(#g-lp)" stroke="${col.surf}" stroke-width="1.2"/></g>`;
    }
    const bw2 = style === 'bars' ? bw : 2;
    svg =
      grid(top, h, totMax, totMax > 60 ? 25 : 10) +
      `<g class="graph-g">${body}</g>` +
      months(xOf, top, top + h + 4, H) +
      todayLine(tK < 0 ? null : xOf(tK), top - 6, top + h) +
      (sK >= 0 && days[sK]!.iso === c.date
        ? selBox(xOf(sK) - (style === 'area' ? 1 : 0), bw2, top - 4, h + 6)
        : '');
    pick = {
      kind: 'day',
      at: (fx) => {
        if (style === 'bars') return Math.max(0, Math.min(n - 1, Math.floor(fx / bw)));
        let k = 0,
          best = 1e9;
        days.forEach((_, i) => {
          const dx = Math.abs(xOf(i) - fx);
          if (dx < best) {
            best = dx;
            k = i;
          }
        });
        return k;
      },
      x: (k) => xOf(k) + (style === 'bars' ? bw / 2 : 0),
      y: (k) => yOf(days[k]!.b + days[k]!.d + days[k]!.l),
    };
  } else if (style === 'weekly') {
    H = 240;
    const top = 26,
      bot = 38,
      h = H - top - bot,
      nw = weeks.length,
      x0 = 28,
      slot = (W - x0) / nw,
      bw = Math.min(46, slot * 0.66);
    const wMax = niceMax(Math.max(...weeks.map((wk) => wk.B + wk.D + wk.L)));
    let body = '';
    weeks.forEach((wk, k) => {
      const x = x0 + k * slot + (slot - bw) / 2;
      let y = top + h;
      const past = wk.days[wk.days.length - 1]!.iso < t;
      (
        [
          [wk.B, col.b],
          [wk.D, col.d],
          [wk.L, 'url(#g-lp)'],
        ] as [number, string][]
      ).forEach(([val, cc], j) => {
        if (val < 0.05) return;
        const hh = (val / wMax) * h;
        y -= hh;
        body += `<rect x="${x}" y="${y + 1}" width="${bw}" height="${Math.max(0, hh - 2)}" fill="${cc}" opacity="${past ? 0.55 : 1}" ${j === 0 ? 'rx="3"' : ''}/>`;
      });
      if (slot > 22)
        body += `<text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" font-size="11" font-weight="600" fill="${col.d}">${Math.round(wk.D)}</text>`;
      if (slot > 30 || k % 2 === 0)
        body += txt(x + bw / 2, H - bot + 15, +wk.k.slice(8), 'text-anchor="middle"');
      if (k === 0 || wk.k.slice(5, 7) !== weeks[k - 1]!.k.slice(5, 7))
        body += txt(x, H - 6, MON[+wk.k.slice(5, 7) - 1]!, 'font-size="11" fill-opacity=".6"');
      if (wk.k === selWeek) body += selBox(x - 3, bw + 4, top - 2, h + 4);
    });
    const tw = weeks.findIndex((wk) => wk.days.some((x) => x.iso >= t));
    svg =
      grid(top, h, wMax, wMax > 60 ? 25 : 10) +
      `<g class="graph-g">${body}</g>` +
      (tw >= 0
        ? `<line x1="${x0 + tw * slot}" x2="${x0 + tw * slot}" y1="${top + 8}" y2="${top + h}" stroke="${col.ink}" stroke-opacity=".45" stroke-width="1.3" stroke-dasharray="4 3"/><text x="${x0 + tw * slot + 4}" y="${top + h - 4}" font-size="10.5" fill="${col.ink}" fill-opacity=".6">Today</text>`
        : '') +
      txt(W, 11, 'Red number = average resources idle per day', 'text-anchor="end"');
    pick = {
      kind: 'week',
      at: (fx) => Math.max(0, Math.min(nw - 1, Math.floor((fx - x0) / slot))),
      x: (k) => x0 + (k + 0.5) * slot,
      y: (k) => top + h - ((weeks[k]!.B + weeks[k]!.D + weeks[k]!.L) / wMax) * h,
    };
  } else if (style === 'diverge') {
    H = 300;
    const top = 14,
      bot = 24,
      upH = 150,
      base = top + upH,
      dnH = H - top - bot - upH - 8;
    const dnMax = niceMax(Math.max(...days.map((x) => x.d + x.l)) * 1.05);
    const xOf = (k: number) => (n === 1 ? W / 2 : (k / (n - 1)) * W),
      yUp = (val: number) => base - (val / totMax) * upH,
      yDn = (val: number) => base + 8 + (val / dnMax) * dnH;
    const path = (f: (x: GDay) => number, g: (x: GDay) => number) =>
      'M' +
      days.map((x, k) => `${xOf(k).toFixed(1)},${f(x).toFixed(1)}`).join('L') +
      'L' +
      days
        .map((x, k) => [k, x] as const)
        .reverse()
        .map(([k, x]) => `${xOf(k).toFixed(1)},${g(x).toFixed(1)}`)
        .join('L') +
      'Z';
    let g = '';
    [0.5, 1].forEach((f) => {
      const val = Math.round(totMax * f);
      g +=
        `<line x1="0" x2="${W}" y1="${yUp(val)}" y2="${yUp(val)}" stroke="currentColor" stroke-opacity=".08"/>` +
        txt(3, yUp(val) - 3, val);
    });
    [0.5, 1].forEach((f) => {
      const val = Math.round(dnMax * f);
      g +=
        `<line x1="0" x2="${W}" y1="${yDn(val)}" y2="${yDn(val)}" stroke="currentColor" stroke-opacity=".08"/>` +
        txt(3, yDn(val) - 3, val);
    });
    svg =
      g +
      `<g class="graph-g"><path d="${path(
        (x) => yUp(x.b),
        () => base,
      )}" fill="${col.b}" opacity=".9"/><path d="${path(
        (x) => yDn(x.d),
        () => base + 8,
      )}" fill="${col.d}"/><path d="${path(
        (x) => yDn(x.d + x.l),
        (x) => yDn(x.d),
      )}" fill="url(#g-lp)"/></g>
      <line x1="0" x2="${W}" y1="${base + 4}" y2="${base + 4}" stroke="currentColor" stroke-opacity=".35"/>
      <text x="${W - 6}" y="${base - 8}" text-anchor="end" font-size="11" font-weight="600" fill="#fff">▲ Resources Booked</text><text x="${W - 6}" y="${H - bot - 6}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".7">▼ Resources Idle (red) + leave (grey)</text>` +
      months(xOf, top, H - bot + 4, H) +
      todayLine(tK < 0 ? null : xOf(tK), top - 6, H - bot) +
      (sK >= 0 && days[sK]!.iso === c.date
        ? `<line x1="${xOf(sK)}" x2="${xOf(sK)}" y1="${top}" y2="${H - bot}" stroke="currentColor" stroke-width="2"/>`
        : '');
    pick = {
      kind: 'day',
      at: (fx) => Math.max(0, Math.min(n - 1, Math.round((fx / W) * (n - 1)))),
      x: xOf,
      y: (k) => yUp(days[k]!.b),
    };
  } else if (style === 'lanes') {
    const laneH = 64,
      gap = 12,
      left = 124,
      bot = 24;
    H = laneH * 3 + gap * 2 + bot + 8;
    const iw = W - left;
    const xOf = (k: number) => left + (n === 1 ? iw / 2 : (k / (n - 1)) * iw);
    const ref = sK >= 0 ? days[sK]! : days[days.length - 1]!;
    let body = '';
    (
      [
        ['Resources Booked', 'b', col.b],
        ['Resources Idle', 'd', col.d],
        ['Leave', 'l', css('--ink-3')],
      ] as [string, 'b' | 'd' | 'l', string][]
    ).forEach(([name, k2, cc], j) => {
      const mx = niceMax(Math.max(...days.map((x) => x[k2])));
      const y0 = 8 + j * (laneH + gap),
        yOf = (val: number) => y0 + laneH - (val / mx) * laneH;
      const line = 'M' + days.map((x, k) => `${xOf(k).toFixed(1)},${yOf(x[k2]).toFixed(1)}`).join('L');
      body += `<rect x="${left}" y="${y0}" width="${iw}" height="${laneH}" fill="currentColor" fill-opacity=".03" rx="6"/><path d="${line}L${xOf(n - 1)},${y0 + laneH}L${xOf(0)},${y0 + laneH}Z" fill="${cc}" fill-opacity=".16"/><path d="${line}" fill="none" stroke="${cc}" stroke-width="2" stroke-linejoin="round"/>`;
      if (sK >= 0)
        body += `<circle cx="${xOf(sK)}" cy="${yOf(ref[k2])}" r="4" fill="${cc}" stroke="${col.surf}" stroke-width="2"/>`;
      body +=
        `<text x="0" y="${y0 + 18}" font-size="12" font-weight="600" fill="currentColor">${name}</text>` +
        txt(0, y0 + 34, `${fmt(ref.iso)}: ${ref[k2]}`) +
        txt(left + 4, y0 + 11, mx);
    });
    svg =
      `<g class="graph-g">${body}</g>` +
      months(xOf, 8, H - bot + 4, H) +
      todayLine(tK < 0 ? null : xOf(tK), 8, H - bot);
    pick = {
      kind: 'day',
      at: (fx) => Math.max(0, Math.min(n - 1, Math.round(((fx - left) / iw) * (n - 1)))),
      x: xOf,
      y: () => 10,
    };
  } else {
    const left = 54,
      top = 22,
      gp = 3,
      cw = Math.max(26, Math.min(70, (W - left - 150) / 5 - gp)),
      ch = 22;
    H = top + weeks.length * (ch + gp) + 8;
    const mx = Math.max(1, ...days.map((x) => x.d));
    let body = '';
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].forEach(
      (d, j) => (body += txt(left + j * (cw + gp) + cw / 2, 14, d, 'text-anchor="middle"')),
    );
    weeks.forEach((wk, r) => {
      const y = top + r * (ch + gp);
      body += txt(0, y + 15, `${+wk.k.slice(8)} ${MON[+wk.k.slice(5, 7) - 1]}`);
      wk.days.forEach((x) => {
        const j = (dow(iso2n(x.iso)) + 6) % 7;
        if (j > 4) return;
        const al = 0.08 + 0.92 * (x.d / mx);
        const X = left + j * (cw + gp);
        body +=
          `<rect data-iso="${x.iso}" x="${X}" y="${y}" width="${cw}" height="${ch}" rx="4" fill="${col.d}" fill-opacity="${al.toFixed(2)}" ${x.iso === c.date ? `stroke="${col.ink}" stroke-width="2"` : x.iso === t ? `stroke="${col.ink}" stroke-opacity=".5" stroke-width="1.5" stroke-dasharray="3 2"` : ''}/>` +
          `<text x="${X + cw / 2}" y="${y + 15}" text-anchor="middle" font-size="11" pointer-events="none" fill="${al > 0.55 ? '#fff' : 'currentColor'}" fill-opacity="${al > 0.55 ? 1 : 0.7}">${x.d}</text>`;
      });
    });
    const lx = left + 5 * (cw + gp) + 24;
    if (W - lx > 120) {
      body += `<text x="${lx}" y="${top + 14}" font-size="11" fill="currentColor" fill-opacity=".7">Idle people per day</text>`;
      [0, 0.25, 0.5, 0.75, 1].forEach(
        (f, k) =>
          (body += `<rect x="${lx + k * 22}" y="${top + 22}" width="20" height="12" rx="3" fill="${col.d}" fill-opacity="${0.08 + 0.92 * f}"/>`),
      );
      body += txt(lx, top + 48, 0) + txt(lx + 108, top + 48, mx, 'text-anchor="end"');
    }
    svg = body;
    pick = { kind: 'cell' };
  }
  return { html: pat + svg, H, pick };
}

const dayTip = (x: GDay): ReactNode => (
  <>
    <b>{fmt(x.iso, { wd: 1, y: 1 })}</b>
    <br />
    <span style={{ color: '#7fd6a2' }}>● {x.b} resources booked</span> ·{' '}
    <span style={{ color: '#ffb3ad' }}>● {x.d} resources idle</span> · ○ {x.l} leave
    <br />
    <span style={{ opacity: 0.7 }}>Click to see who</span>
  </>
);

export function StudioGraph({
  c,
  style,
  range,
  start,
  dataEnd,
  onPick,
}: {
  c: Calc;
  style: ChartStyle;
  range: GraphRange;
  start: string;
  dataEnd: string;
  onPick: (iso: string, scope: 'day' | 'week') => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(900);
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(320, el.clientWidth || 900)));
    ro.observe(el);
    setW(Math.max(320, el.clientWidth || 900));
    return () => ro.disconnect();
  }, []);
  const t = c.today;
  let a = start,
    b = dataEnd;
  if (range === 'past') {
    a = addDays(t, -91);
    b = t;
  } else if (range === 'next') {
    a = t;
    b = addDays(t, 91);
  }
  if (a < start) a = start;
  const g = useMemo(() => {
    const g0 = graphSeries(c, a, b);
    const last = () => g0.days[g0.days.length - 1]!;
    while (g0.days.length > 1 && !(last().b + last().d + last().l)) g0.days.pop();
    while (g0.weeks.length > 1 && g0.weeks[g0.weeks.length - 1]!.days[0]!.iso > last().iso) g0.weeks.pop();
    return g0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.M, a, b]);
  const built = useMemo(() => {
    if (!g.days.length) return null;
    const cs = getComputedStyle(document.documentElement);
    return build(c, style, g.days, g.weeks, W, (n) => cs.getPropertyValue(n).trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, style, W, c.date, c.today]);
  if (!g.days.length || !built)
    return (
      <div className="graph" ref={box}>
        <div className="empty small">No working days in this range.</div>
      </div>
    );
  const { days, weeks } = g;
  const { pick } = built;
  const fx = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, r.width / W] as const;
  };
  const show = (x: number, y: number, body: ReactNode) =>
    setTip({
      x: Math.min((box.current?.clientWidth ?? W) - 100, Math.max(100, x)),
      y: Math.max(0, y - 66),
      body,
    });
  const move = (e: React.MouseEvent<SVGSVGElement>) => {
    if (pick.kind === 'cell') {
      const cell = (e.target as Element).closest('rect[data-iso]') as SVGRectElement | null;
      if (!cell) return setTip(null);
      const r = e.currentTarget.getBoundingClientRect(),
        bb = cell.getBoundingClientRect();
      const d = days.find((x) => x.iso === cell.dataset.iso);
      if (d) show(bb.left - r.left + bb.width / 2, bb.top - r.top, dayTip(d));
      return;
    }
    const [X, sc] = fx(e);
    const k = pick.at!(X);
    if (pick.kind === 'week') {
      const wk = weeks[k]!;
      show(
        pick.x!(k) * sc,
        pick.y!(k) * sc,
        <>
          <b>Week of {fmt(wk.k)}</b> · average per day
          <br />
          <span style={{ color: '#7fd6a2' }}>● {Math.round(wk.B)} resources booked</span> ·{' '}
          <span style={{ color: '#ffb3ad' }}>● {wk.D.toFixed(1)} resources idle</span> · ○ {wk.L.toFixed(1)}{' '}
          leave
          <br />
          <span style={{ opacity: 0.7 }}>
            {wk.d} idle days · {wk.l} leave days · click to see who
          </span>
        </>,
      );
    } else show(pick.x!(k) * sc, pick.y!(k) * sc, dayTip(days[k]!));
  };
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    if (pick.kind === 'cell') {
      const cell = (e.target as Element).closest('rect[data-iso]') as SVGRectElement | null;
      if (cell?.dataset.iso) onPick(cell.dataset.iso, 'day');
      return;
    }
    const k = pick.at!(fx(e)[0]);
    if (pick.kind === 'week') {
      const wk = weeks[k]!;
      const cur = wk.k <= t ? wk.days.find((x) => x.iso >= t) : undefined;
      onPick(cur ? cur.iso : wk.days[0]!.iso, 'week');
    } else onPick(days[k]!.iso, 'day');
  };
  return (
    <div className="graph" ref={box} data-testid="studio-graph" data-style={style}>
      <svg
        viewBox={`0 0 ${W} ${built.H}`}
        width={W}
        height={built.H}
        style={{ height: built.H, color: 'var(--ink)' }}
        role="img"
        aria-label={`Booked, idle and leave, ${fmt(a)} to ${fmt(b)}`}
        onMouseMove={move}
        onMouseLeave={() => setTip(null)}
        onClick={click}
        dangerouslySetInnerHTML={{ __html: built.html }}
      />
      <div className="tip" style={tip ? { left: tip.x, top: tip.y, opacity: 1 } : { opacity: 0 }}>
        {tip?.body}
      </div>
    </div>
  );
}
