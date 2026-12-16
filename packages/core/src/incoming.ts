// Ported verbatim from prototype PulseCore (app.js): incomingFrom. Handoff doc 05 "Building the incoming model".
import { SKILL_TO_SOFTWARE } from './defaults.js';
import { iso2n, n2iso } from './dates.js';
import { ckey, DISC, firstIdx, normLevel, splitProject, type PlannerParse, type RunningParse } from './parse.js';
import { mkIsWork, runsFromCells, type Run } from './ranges.js';
import { clean, compact, key } from './strings.js';
import type { Holiday, Lead, Settings } from './types.js';

export interface IncomingResource {
  key: string; name: string; dept: string; primary: string; sourceLevel: string; level: string;
  designation: string; empId: string; secondary: string[]; software: string[]; joining: string; runs: Run[];
  [k: string]: unknown;
}
export interface IncomingProject {
  key: string; client: string; name: string; full: string; producers: string[]; leads: Lead[]; from: string[]; block: number | null;
}
export interface Incoming {
  misOrder: { producers: string[]; leads: string[] };
  start: string; days: number; resources: IncomingResource[]; clients: string[]; usage: Record<string, number>;
  projects: IncomingProject[]; producerNames: string[]; leadNames: string[];
  stats: PlannerParse['stats']; junk: PlannerParse['junk']; holidays: Holiday[];
}

/**
 * Build an "incoming" model from parsed files. Does not touch existing state.
 */
export function incomingFrom(planner: PlannerParse, running: RunningParse, settings: Pick<Settings, 'workDays' | 'holidays'>): Incoming {
  const isWork = mkIsWork(settings);
  const startN = iso2n(planner.start);
  const clientLabels = new Map<string, string>();
  const usage: Record<string, number> = {};
  const resources: IncomingResource[] = planner.people.map((p) => {
    const inf = planner.info[key(p.name)] || null;
    const fi = firstIdx(p.cells);
    const software = new Set<string>(); const skills: string[] = [];
    if (inf) inf.skills.forEach((s) => { if (key(s) !== key(p.skill)) skills.push(s); const sw = SKILL_TO_SOFTWARE[key(s)]; if (sw) software.add(sw); });
    const sw0 = SKILL_TO_SOFTWARE[key(p.skill)]; if (sw0) software.add(sw0);
    const runs = runsFromCells(p.cells, startN, isWork);
    runs.forEach((r) => { if (r.t === 'client') { const k = ckey(r.l as string); if (!clientLabels.has(k)) clientLabels.set(k, r.l as string); const canon = clientLabels.get(k) as string; r.l = canon; usage[canon] = (usage[canon] || 0) + (r.e - r.s + 1); } });
    return {
      key: key(p.name), name: p.name, dept: p.dept, primary: p.skill, sourceLevel: p.type, level: normLevel(p.type, inf),
      designation: inf ? inf.designation : '', empId: inf ? inf.empId : '', secondary: [...new Set(skills)].slice(0, 8), software: [...software],
      joining: fi > 0 ? n2iso(startN + fi) : '', runs,
    };
  });
  // projects
  const labels = [...clientLabels.values()];
  const extra = new Set<string>();
  type P = Omit<IncomingProject, 'from'> & { from: Set<string> };
  const projects = new Map<string, P>();
  const getProj = (full: string, from: string): P => {
    const sp = splitProject(full, labels.concat([...extra]));
    if (!sp.known) { extra.add(sp.client); }
    const k = compact(sp.client) + '|' + compact(sp.project);
    if (!projects.has(k)) projects.set(k, { key: k, client: sp.client, name: clean(sp.project), full: clean(full), producers: [], leads: [], from: new Set(), block: null });
    const pr = projects.get(k) as P; pr.from.add(from); return pr;
  };
  for (const e of running.producers) { const p = getProj(e.full, 'producer'); if (!p.producers.includes(e.producer)) p.producers.push(e.producer); if (p.block == null || e.block < p.block) p.block = e.block; }
  for (const e of running.leads) {
    const m = e.full.match(DISC); const disc = m ? (m[1].toLowerCase() === 'animation' ? 'Animation' : 'Static Art') : '';
    // a producer may list the discipline as its own project: match the full name first
    const sp = splitProject(e.full, labels.concat([...extra])); const fullKey = compact(sp.client) + '|' + compact(sp.project);
    const p = projects.has(fullKey) ? getProj(e.full, 'lead') : getProj(e.full.replace(DISC, ''), 'lead');
    if (!p.leads.some((l) => l.name === e.lead && l.discipline === disc)) p.leads.push({ name: e.lead, discipline: disc });
  }
  const allClients = [...new Set(labels.concat([...extra]))];
  return { misOrder: { producers: (running.producerNames || []).slice(), leads: (running.leadNames || []).slice() }, start: planner.start, days: planner.days, resources, clients: allClients, usage, projects: [...projects.values()].map((p) => ({ ...p, from: [...p.from] })), producerNames: running.producerNames, leadNames: running.leadNames, stats: planner.stats, junk: planner.junk, holidays: planner.holidays };
}
