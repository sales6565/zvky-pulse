/**
 * Learn the MIS export style rules from an MIS Studio Planner workbook (DECISIONS P-31).
 *
 * The prototype's export used a constant (`MIS_FMT`) that its authors extracted by hand from the MIS team's own
 * November file. It names real clients, so it cannot live in the code. Instead an authorised user uploads an MIS
 * planner and Pulse extracts the same three things, which are stored in the `misFormat` setting:
 *  - `cf`: the planner sheet's conditional-format rules that apply to the day grid ("equals" and "contains text"),
 *    in priority order, de-duplicated by (kind, text): fill colour, font colour and bold;
 *  - `staticFill`: for each label in the day grid, the most common solid cell fill (the MIS team's manual fills);
 *  - `clients`: the List sheet's client column (C, from row 3), exactly as written.
 * Nothing else is read (the Info sheet with contact columns is ignored).
 */
import type ExcelJS from 'exceljs';
import type { MisCfRule, MisFormat } from './mis-write.js';
import { nameToCol, rawValue } from './index.js';
import { WorkbookRejected } from './zip-guard.js';

interface Rect {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}
function rects(ref: string): Rect[] {
  return ref
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      const [a, b] = part.split(':');
      const p = (x: string) => {
        const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(x)!;
        return { c: nameToCol(m[1]!) + 1, r: parseInt(m[2]!, 10) };
      };
      const s = p(a!),
        e = b ? p(b) : s;
      return { c1: s.c, r1: s.r, c2: e.c, r2: e.r };
    });
}

function plannerSheet(wb: ExcelJS.Workbook): {
  ws: ExcelJS.Worksheet;
  headerRow: number;
  firstDayCol: number;
} {
  const candidates = wb.worksheets
    .slice()
    .sort((a, b) => (b.name === 'Studio Planner' ? 1 : 0) - (a.name === 'Studio Planner' ? 1 : 0));
  for (const ws of candidates) {
    for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
      const row = ws.getRow(r);
      let hasResource = false,
        dates = 0,
        first = 0;
      row.eachCell((cell, c) => {
        const v = rawValue(cell.value);
        if (typeof v === 'string' && v.trim().toLowerCase() === 'resource') hasResource = true;
        if (typeof v === 'number' && v > 30000 && v < 80000) {
          dates++;
          if (!first) first = c;
        }
      });
      if (hasResource && dates >= 10) return { ws, headerRow: r, firstDayCol: first };
    }
  }
  throw new WorkbookRejected('No Studio Planner sheet found (a "Resource" header with day columns).');
}

const argbOf = (c: unknown): string | null => {
  const a = c && typeof c === 'object' ? (c as { argb?: string }).argb : undefined;
  return a ? String(a).toUpperCase() : null;
};

function ruleText(rule: Record<string, unknown>): string | null {
  if (typeof rule.text === 'string') return rule.text;
  const f = Array.isArray(rule.formulae) ? String(rule.formulae[0] ?? '') : '';
  if (rule.type === 'cellIs') {
    const m = /^"((?:[^"]|"")*)"$/.exec(f.trim());
    return m ? m[1]!.replace(/""/g, '"') : null;
  }
  const m = /SEARCH\(\(?"((?:[^"]|"")*)"\)?/i.exec(f);
  return m ? m[1]!.replace(/""/g, '"') : null;
}

export function learnMisFormat(wb: ExcelJS.Workbook): MisFormat & { stats: Record<string, number> } {
  const { ws, headerRow, firstDayCol } = plannerSheet(wb);
  const grid: Rect = { c1: firstDayCol, r1: headerRow + 1, c2: ws.columnCount, r2: ws.rowCount };
  const hits = (r: Rect) => r.c2 >= grid.c1 && r.r2 >= grid.r1 && r.c1 <= grid.c2 && r.r1 <= grid.r2;
  type Found = MisCfRule & { p: number };
  const found: Found[] = [];
  const cfs = (
    ws as unknown as { conditionalFormattings?: { ref: string; rules: Record<string, unknown>[] }[] }
  ).conditionalFormattings;
  for (const cf of cfs ?? []) {
    if (!rects(cf.ref).some(hits)) continue;
    for (const rule of cf.rules) {
      const isEq = rule.type === 'cellIs' && rule.operator === 'equal';
      const isHas =
        rule.type === 'containsText' ||
        (rule.type === 'expression' && /SEARCH\(/i.test(String(rule.formulae)));
      if (!isEq && !isHas) continue;
      const t = ruleText(rule);
      if (t == null) continue;
      const style = (rule.style ?? {}) as {
        fill?: { bgColor?: unknown; fgColor?: unknown };
        font?: { color?: unknown; bold?: boolean };
      };
      found.push({
        k: isEq ? 'eq' : 'has',
        t,
        bg: argbOf(style.fill?.bgColor) ?? argbOf(style.fill?.fgColor),
        fc: argbOf(style.font?.color),
        b: !!style.font?.bold,
        p: Number(rule.priority ?? 0),
      });
    }
  }
  found.sort((a, b) => a.p - b.p);
  const seen = new Set<string>();
  const cf: MisCfRule[] = [];
  for (const f of found) {
    const k = f.k + '\u0000' + f.t;
    if (seen.has(k)) continue;
    seen.add(k);
    cf.push({ k: f.k, t: f.t, bg: f.bg, fc: f.fc, b: f.b });
  }
  // Static fills: most common solid fill per label in the day grid.
  const tally = new Map<string, Map<string, number>>();
  for (let r = grid.r1; r <= grid.r2; r++) {
    const row = ws.getRow(r);
    row.eachCell((cell, c) => {
      if (c < grid.c1) return;
      const v = rawValue(cell.value);
      if (typeof v !== 'string' || !v.trim()) return;
      const f = cell.fill as ExcelJS.FillPattern | undefined;
      if (!f || f.type !== 'pattern' || f.pattern !== 'solid') return;
      const a = argbOf(f.fgColor);
      if (!a || a === 'FFFFFFFF') return;
      const m = tally.get(v) ?? new Map<string, number>();
      m.set(a, (m.get(a) ?? 0) + 1);
      tally.set(v, m);
    });
  }
  const staticFill: Record<string, string> = {};
  for (const [label, m] of tally) {
    if (/^(idle|leave)$/i.test(label.trim())) continue;
    staticFill[label] = [...m.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  }
  // Client master list.
  const ls = wb.worksheets.find((w) => w.name.trim().toLowerCase() === 'list');
  const clients: string[] = [];
  if (ls)
    for (let r = 3; r <= ls.rowCount; r++) {
      const v = rawValue(ls.getCell(r, 3).value);
      if (typeof v === 'string' && v.trim()) clients.push(v);
    }
  return {
    cf,
    staticFill,
    clients,
    stats: { rules: cf.length, fills: Object.keys(staticFill).length, clients: clients.length },
  };
}
