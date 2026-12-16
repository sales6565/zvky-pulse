// Ported verbatim from prototype PulseCore (app.js): workbook helpers, parsePlanner, parseRunning,
// ckey, splitProject, normLevel. Handoff doc 05. Contact columns of the Info sheet are never read.
import { classify, type CellClass } from './classify.js';
import { dow, n2iso, serial2n } from './dates.js';
import { clean, compact, key } from './strings.js';
import type { Holiday, SheetLike, WorkBookLike, XlsxLike } from './types.js';

// ---------- workbook helpers (SheetJS-compatible API) ----------
export const rowsOf = (XLSX: XlsxLike, ws: SheetLike): unknown[][] => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
export const isSerialDate = (v: unknown): v is number => typeof v === 'number' && v > 40000 && v < 60000;

export interface PlannerPerson { name: string; dept: string; skill: string; type: string; sln: unknown; cells: (CellClass | null)[] }
export interface InfoEntry { designation: string; seniority: string; skills: string[]; empId: string }
export interface PlannerParse {
  sheet: string; start: string; days: number; people: PlannerPerson[]; info: Record<string, InfoEntry>;
  junk: { name: string; date: string; value: string | undefined }[]; stats: { weekendIdle: number; weekendWork: number }; holidays: Holiday[];
}

export function parsePlanner(XLSX: XlsxLike, wb: WorkBookLike): PlannerParse {
  let best: { name: string; rows: unknown[][]; hr: number; score: number } | null = null;
  for (const name of wb.SheetNames) {
    const rows = rowsOf(XLSX, wb.Sheets[name]);
    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const row = rows[r] || [];
      const nd = row.filter(isSerialDate).length;
      const hasRes = row.some((c) => key(c) === 'resource');
      if (hasRes && nd >= 10) {
        const score = nd + (/studio planner/i.test(name) ? 10000 : 0);
        if (!best || score > best.score) best = { name, rows, hr: r, score };
      }
    }
  }
  if (!best) throw new Error('Could not find the planner sheet. Expected a header row with "Resource" and date columns.');
  const B = best;
  const hdr = B.rows[B.hr];
  const col = (label: string) => hdr.findIndex((c) => key(c) === label);
  const cRes = col('resource'), cDept = col('department'), cSkill = col('primary skill'), cType = col('resource type'), cSln = col('sln');
  const dateCols: number[] = []; hdr.forEach((c, i) => { if (isSerialDate(c)) dateCols.push(i); });
  const days = dateCols.map((i) => serial2n(hdr[i] as number));
  const start = days[0], n = days[days.length - 1] - start + 1;
  const people: PlannerPerson[] = []; const junk: PlannerParse['junk'] = [];
  for (let r = B.hr + 1; r < B.rows.length; r++) {
    const row = B.rows[r] || [];
    const name = clean(row[cRes]);
    if (!name) continue;
    const cells: (CellClass | null)[] = new Array(n).fill(null);
    dateCols.forEach((ci, j) => {
      const v = row[ci];
      const c = classify(v);
      if (c && c.t === 'junk') { junk.push({ name, date: n2iso(days[j]), value: c.l }); return; }
      cells[days[j] - start] = c;
    });
    people.push({ name, dept: clean(row[cDept]), skill: clean(row[cSkill]), type: clean(row[cType]), sln: row[cSln], cells: [] });
    people[people.length - 1].cells = cells;
  }
  // Info sheet enrichment (skills, designation, employee id) — contact details deliberately ignored
  const info: Record<string, InfoEntry> = {};
  const infoName = wb.SheetNames.find((s) => /^info$/i.test(s));
  if (infoName) {
    const rows = rowsOf(XLSX, wb.Sheets[infoName]);
    const hr = rows.findIndex((r) => r && r.some((c) => key(c) === 'name') && r.some((c) => key(c) === 'designation'));
    if (hr >= 0) {
      const h = rows[hr]; const ci = (l: string) => h.findIndex((c) => key(c) === l);
      const cN = ci('name'), cE = ci('emp id'), cD = ci('designation');
      const cS = ['primary (new)', 'secondary (new)', 'primary (old)', 'secondary (old)', 'tertiary', 'quatenary'].map(ci).filter((i) => i >= 0);
      const cLvl = cD + 1; // un-named seniority column sits right after Designation
      for (let r = hr + 1; r < rows.length; r++) {
        const row = rows[r]; if (!row) continue; const nm = clean(row[cN]); if (!nm || key(nm) === 'name') continue;
        if (info[key(nm)]) continue;
        const skills = [...new Set(cS.map((i) => clean(row[i])).filter(Boolean))];
        const emp = row[cE]; const empId = emp != null && clean(emp) && !/^int$/i.test(clean(emp)) ? clean(emp) : '';
        info[key(nm)] = { designation: clean(row[cD]), seniority: clean(row[cLvl]), skills, empId };
      }
    }
  }
  // weekend / holiday observations
  const stats = { weekendIdle: 0, weekendWork: 0 };
  for (const p of people) p.cells.forEach((c, i) => { const d = dow(start + i); if ((d === 0 || d === 6) && c) { if (c.t === 'idle') stats.weekendIdle++; else stats.weekendWork++; } });
  const holidays: Holiday[] = [];
  // MIS marks weekends and holidays with a red date header: a red weekday is a holiday (needs the file read with cellStyles)
  const ws0 = wb.Sheets[B.name]; const rng = ws0 && ws0['!ref'] ? XLSX.utils.decode_range(ws0['!ref']) : null;
  if (rng) dateCols.forEach((ci, j) => { const cell = ws0[XLSX.utils.encode_cell({ r: rng.s.r + B.hr, c: rng.s.c + ci })] as { s?: { fgColor?: { rgb?: string } } } | undefined; const rgb = cell && cell.s && cell.s.fgColor && String(cell.s.fgColor.rgb || '').toUpperCase();
    const d = dow(days[j]); if (rgb && /^(FF)?FF0000$/.test(rgb) && d !== 0 && d !== 6) holidays.push({ d: n2iso(days[j]), label: 'Holiday (marked in MIS planner)', detected: true }); });
  for (let i = 0; i < n; i++) {
    const d = dow(start + i); if (d === 0 || d === 6) continue;
    if (holidays.some((h) => h.d === n2iso(start + i))) continue;
    const joined = people.filter((p) => { const f = firstIdx(p.cells); return f >= 0 && f <= i; });
    const vals = joined.map((p) => p.cells[i]);
    if (!joined.length) continue;
    if (vals.every((v) => !v)) holidays.push({ d: n2iso(start + i), label: 'Studio holiday (no planner entries)', detected: true });
    else if (vals.every((v) => v && v.t === 'idle') && vals.length >= 5) holidays.push({ d: n2iso(start + i), label: 'Studio holiday (everyone marked Idle)', detected: true });
  }
  return { sheet: B.name, start: n2iso(start), days: n, people, info, junk, stats, holidays };
}
export function firstIdx(cells: unknown[]): number { for (let i = 0; i < cells.length; i++) if (cells[i]) return i; return -1; }

export interface RunningParse {
  producers: { producer: string; full: string; block: number }[];
  leads: { lead: string; full: string }[];
  producerNames: string[];
  leadNames: string[];
}

export function parseRunning(XLSX: XlsxLike, wb: WorkBookLike): RunningParse {
  const out: RunningParse = { producers: [], leads: [], producerNames: [], leadNames: [] };
  for (const name of wb.SheetNames) {
    const isLead = /lead/i.test(name), isProd = /producer/i.test(name);
    if (!isLead && !isProd) continue;
    const rows = rowsOf(XLSX, wb.Sheets[name]);
    let block = 0;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const slIdx = row.findIndex((c) => key(c) === 'sl no');
      if (slIdx < 0) continue;
      block++;
      const people: { c: number; name: string }[] = [];
      for (let c = slIdx + 1; c < row.length; c++) if (clean(row[c])) people.push({ c, name: clean(row[c]) });
      for (const p of people) { const list = isLead ? out.leadNames : out.producerNames; if (!list.includes(p.name)) list.push(p.name); }
      for (let rr = r + 1; rr < rows.length; rr++) {
        const d = rows[rr] || [];
        if (d.some((c) => key(c) === 'sl no' || key(c) === 'number of projects')) break;
        for (const p of people) {
          const v = clean(d[p.c]); if (!v) continue;
          if (isLead) out.leads.push({ lead: p.name, full: v });
          else out.producers.push({ producer: p.name, full: v, block });
        }
      }
    }
  }
  return out;
}

// Split "Client - Project" using the longest matching known client label
/** Company key: trailing words such as "Games", "Studios", "Creations" are ignored, and spacing/punctuation too. */
export function ckey(name: string): string { let k = compact(name); let prev; do { prev = k; k = k.replace(/(games|game|gaming|studios|studio|creations|interactive|entertainment|limited|ltd|pvt|inc|llc)$/, ''); } while (k !== prev && k.length > 2); return k || compact(name); }
export function splitProject(full: string, clientLabels: string[]): { client: string; project: string; known: boolean } {
  const toks = clean(full).split(/\s+-\s+/);
  const set = new Map<string, string>(); clientLabels.forEach((c) => { if (!set.has(ckey(c))) set.set(ckey(c), c); });
  for (let k = toks.length - 1; k >= 1; k--) {
    const cand = toks.slice(0, k).join(' - ');
    if (set.has(ckey(cand))) return { client: set.get(ckey(cand)) as string, project: toks.slice(k).join(' - ') || cand, known: true };
  }
  return { client: toks[0], project: toks.slice(1).join(' - ') || toks[0], known: false };
}
export const DISC = /\s+-\s+(static art|static|animation)\s*$/i;

export function normLevel(type: string, inf: { designation?: string; seniority?: string } | null): string {
  const d = key(inf && inf.designation), s = key(inf && inf.seniority), t = key(type);
  if (/^intern|\bintern\b/.test(d)) return 'Intern';
  if (/^trainee|\btrainee\b/.test(d)) return 'Trainee';
  if (/lead|supervisor/.test(s)) return 'Lead';
  if (/senior/.test(t)) return 'Senior';
  if (/junior/.test(t)) return 'Junior';
  if (/mid/.test(t)) return 'Mid-Level';
  if (/principal/.test(t)) return 'Principal';
  return clean(type) || 'Mid-Level';
}
