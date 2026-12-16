 
// Ported verbatim from prototype PulseCore (app.js): mergeImport. Handoff doc 05 "Merging into the existing data".
// Loosely typed on purpose: the body is kept line-for-line identical to the validated original.
import { assignColors } from './colors.js';
import { iso2n, n2iso } from './dates.js';
import type { Incoming } from './incoming.js';
import { normalizeRanges, subtract, WORK } from './ranges.js';
import { compact, key, slug, uid } from './strings.js';
import type { Range, State } from './types.js';

export interface MergeDecisions { closeMissingProjects?: boolean; deactivateMissing?: boolean; conflicts?: Record<string, 'keep' | 'mis'> }
export interface MergePreview {
  newResources: string[]; missingResources: string[]; updatedResources: { id: string; fields: string[] }[]; newClients: string[];
  newProjects: string[]; closedProjects: string[]; reopenedProjects: string[]; ownerChanges: any[]; changedAlloc: string[];
  conflicts: any[]; holidays: any[]; notes: string[];
}

/**
 * Merge an incoming import into the current state. Returns {state, preview}.
 * decisions: { closeMissingProjects: bool, deactivateMissing: bool, conflicts: {id: 'keep'|'mis'} }
 */
export function mergeImport(current: State, inc: Incoming, opts: { by?: string; at?: string; decisions?: MergeDecisions } = {}): { state: State; preview: MergePreview } {
  const st: any = JSON.parse(JSON.stringify(current));
  const s = st.settings; const by = opts.by || 'MIS import'; const at = opts.at || new Date().toISOString();
  const dec: MergeDecisions = opts.decisions || {};
  const pv: MergePreview = { newResources: [], missingResources: [], updatedResources: [], newClients: [], newProjects: [], closedProjects: [], reopenedProjects: [], ownerChanges: [], changedAlloc: [], conflicts: [], holidays: [], notes: [] };
  // holidays
  for (const h of inc.holidays || []) if (!s.holidays.some((x: any) => x.d === h.d)) { s.holidays.push(h); pv.holidays.push(h); }
  s.holidays.sort((a: any, b: any) => (a.d < b.d ? -1 : 1));
  if (inc.misOrder) s.misOrder = inc.misOrder; // column order of the Running Project List, reused by the MIS export
  // vocab
  const addUniq = (arr: string[], v: string) => { if (v && !arr.some((x) => key(x) === key(v))) arr.push(v); };
  inc.resources.forEach((r) => { addUniq(s.departments, r.dept); addUniq(s.disciplines, r.primary); r.secondary.forEach((x) => addUniq(s.disciplines, x)); r.software.forEach((x) => addUniq(s.software, x)); addUniq(s.levels, r.level); });
  // clients
  const cByKey = new Map<string, any>(st.clients.map((c: any) => [compact(c.name), c]));
  for (const nm of inc.clients) {
    if (!cByKey.has(compact(nm))) { const c = { id: 'c-' + slug(nm), name: nm, code: '', color: '', notes: '', src: 'mis', created: at, createdBy: by }; while (st.clients.some((x: any) => x.id === c.id)) c.id += '-2'; st.clients.push(c); cByKey.set(compact(nm), c); pv.newClients.push(nm); }
  }
  assignColors(st.clients, inc.usage);
  // projects
  const pByKey = new Map<string, any>(st.projects.map((p: any) => [p.key || compact(cByKey.get(compact(p.clientName || ''))?.name || '') + '|' + compact(p.name), p]));
  const seen = new Set<string>();
  for (const ip of inc.projects) {
    const c = cByKey.get(compact(ip.client));
    let p = pByKey.get(ip.key);
    seen.add(ip.key);
    const producer = ip.producers[0] || '';
    if (!p) {
      p = { id: 'p-' + slug(ip.client) + '-' + slug(ip.name), key: ip.key, name: ip.name, clientId: c.id, producer, coProducers: ip.producers.slice(1), leads: ip.leads, start: '', end: '', status: 'Active', priority: 'Normal', headcount: null, notes: (ip.block as number) > 1 ? 'Listed in the second table of the Producers sheet.' : '', src: 'mis', inProducerList: ip.from.includes('producer'), inLeadList: ip.from.includes('lead'), created: at, createdBy: by, edited: {} };
      while (st.projects.some((x: any) => x.id === p.id)) p.id += '-2';
      st.projects.push(p); pByKey.set(ip.key, p); pv.newProjects.push(p.id);
    } else {
      const ed = p.edited || {};
      if (!ed.producer && producer && p.producer !== producer) { pv.ownerChanges.push({ id: p.id, field: 'Producer', from: p.producer, to: producer }); p.producer = producer; }
      if (!ed.leads) { const a = JSON.stringify(p.leads), b = JSON.stringify(ip.leads); if (ip.leads.length && a !== b) { pv.ownerChanges.push({ id: p.id, field: 'Lead', from: p.leads.map((l: any) => l.name).join(', '), to: ip.leads.map((l) => l.name).join(', ') }); p.leads = ip.leads; } }
      p.inProducerList = ip.from.includes('producer'); p.inLeadList = ip.from.includes('lead');
      if (p.status === 'Closed' && p.closedBy === 'import') { p.status = 'Active'; delete p.closedBy; pv.reopenedProjects.push(p.id); }
    }
  }
  for (const p of st.projects) if (p.src === 'mis' && !seen.has(p.key) && !['Closed', 'Completed'].includes(p.status)) {
    pv.closedProjects.push(p.id);
    if (dec.closeMissingProjects !== false) { p.status = 'Closed'; p.closedBy = 'import'; p.closedAt = at; }
  }
  // resources
  const rByKey = new Map<string, any>(); st.resources.forEach((r: any) => { rByKey.set(key(r.name), r); (r.aliases || []).forEach((a: string) => rByKey.set(key(a), r)); });
  const incKeys = new Set<string>();
  for (const ir of inc.resources) {
    incKeys.add(ir.key);
    let r = rByKey.get(ir.key);
    if (!r) {
      r = { id: 'r-' + slug(ir.name), name: ir.name, empId: ir.empId, dept: ir.dept, primary: ir.primary, secondary: ir.secondary, software: ir.software, proficiency: {}, level: ir.level, sourceLevel: ir.sourceLevel, designation: ir.designation, joining: ir.joining, status: 'Active', src: 'mis', aliases: [], edited: {}, created: at, createdBy: by };
      while (st.resources.some((x: any) => x.id === r.id)) r.id += '-2';
      st.resources.push(r); rByKey.set(ir.key, r); pv.newResources.push(r.id);
    } else {
      const ed = r.edited || {}; const ch: string[] = [];
      for (const f of ['dept', 'primary', 'level']) if (!ed[f] && ir[f] && r[f] !== ir[f]) { ch.push(f); r[f] = ir[f]; }
      r.sourceLevel = ir.sourceLevel; if (!r.designation && ir.designation) r.designation = ir.designation; if (!r.empId && ir.empId) r.empId = ir.empId;
      if (!ed.joining && ir.joining && !r.joining) r.joining = ir.joining;
      if (!ed.software) ir.software.forEach((x) => { if (!r.software.includes(x)) r.software.push(x); });
      if (!ed.secondary) ir.secondary.forEach((x) => { if (!r.secondary.includes(x)) r.secondary.push(x); });
      if (r.status === 'Inactive' && r.inactiveBy === 'import') { r.status = 'Active'; delete r.inactiveBy; }
      if (ch.length) pv.updatedResources.push({ id: r.id, fields: ch });
    }
    // allocations
    const old: any[] = st.alloc[r.id] || [];
    const oldMis = old.filter((a) => a.src === 'mis'); const manual = old.filter((a) => a.src !== 'mis');
    const projFor = (clientId: string, s0: number, e0: number): { p: string | null; auto?: boolean } => { // inherit mapping from previous MIS week or unique active project
      const prev = oldMis.find((a) => a.c === clientId && a.p && iso2n(a.s) <= e0 && iso2n(a.e) >= s0);
      if (prev) return { p: prev.p, auto: prev.auto };
      const act = st.projects.filter((p: any) => p.clientId === clientId && !['Closed', 'Completed'].includes(p.status));
      return act.length === 1 ? { p: act[0].id, auto: true } : { p: null };
    };
    let fresh: any[] = ir.runs.map((run) => {
      const a: any = { id: uid('a'), s: n2iso(run.s), e: n2iso(run.e), t: run.t, pct: 100, src: 'mis' };
      if (run.t === 'client') { const c = cByKey.get(compact(run.l)); a.c = c.id; const m = projFor(c.id, run.s, run.e); if (m.p) { a.p = m.p; if (m.auto) a.auto = true; } }
      else if (run.l) a.l = run.l;
      return a;
    });
    // reconcile manual edits against fresh MIS
    for (const m of manual) {
      if (m.t === 'leave') continue;
      const ms = iso2n(m.s), me = iso2n(m.e); const next: any[] = [];
      for (const f of fresh) {
        const fs = iso2n(f.s), fe = iso2n(f.e);
        if (fe < ms || fs > me || f.t === 'leave') { next.push(f); continue; }
        const sameWork = WORK.has(m.t) && m.t === f.t && m.c === f.c;
        const bothWork = WORK.has(m.t) && WORK.has(f.t);
        let choice = 'keep';
        if (bothWork && !sameWork) {
          const cid = r.id + ':' + m.id + ':' + f.s;
          pv.conflicts.push({ id: cid, resource: r.id, manual: { s: m.s, e: m.e, c: m.c, p: m.p, t: m.t, l: m.l }, mis: { s: n2iso(Math.max(fs, ms)), e: n2iso(Math.min(fe, me)), c: f.c, t: f.t, l: f.l } });
          choice = (dec.conflicts && dec.conflicts[cid]) || 'keep';
        }
        if (choice === 'mis') { next.push(f); m._drop = m._drop || []; m._drop.push([Math.max(fs, ms), Math.min(fe, me)]); }
        else next.push(...subtract({ ...f, s: fs, e: fe }, ms, me).map((x: any) => ({ ...x, s: n2iso(x.s), e: n2iso(x.e) })));
      }
      fresh = next;
    }
    const keptManual: any[] = [];
    for (const m of manual) {
      if (!m._drop) { keptManual.push(m); continue; }
      let parts: any[] = [{ ...m, s: iso2n(m.s), e: iso2n(m.e) }];
      for (const [a, b] of m._drop) parts = parts.flatMap((p) => subtract(p, a, b));
      parts.forEach((p) => { delete p._drop; keptManual.push({ ...p, s: n2iso(p.s), e: n2iso(p.e) }); });
    }
    keptManual.forEach((m) => delete m._drop);
    const merged = normalizeRanges(fresh.concat(keptManual));
    const sig = (arr: Range[]) => arr.filter((a) => a.src === 'mis').map((a) => a.s + a.e + a.t + (a.c || '') + (a.l || '')).join('|');
    if (sig(old) !== sig(merged)) pv.changedAlloc.push(r.id);
    st.alloc[r.id] = merged;
  }
  for (const r of st.resources) if (r.src === 'mis' && r.status !== 'Inactive' && !incKeys.has(key(r.name)) && !(r.aliases || []).some((a: string) => incKeys.has(key(a)))) {
    pv.missingResources.push(r.id);
    if (dec.deactivateMissing) { r.status = 'Inactive'; r.inactiveBy = 'import'; }
  }
  if (inc.stats && inc.stats.weekendIdle) pv.notes.push(`The planner marks ${inc.stats.weekendIdle.toLocaleString()} weekend cells as Idle. Weekends are non-working days in Pulse, so these are not counted as idle capacity.`);
  if (inc.junk && inc.junk.length) pv.notes.push(`${inc.junk.length} stray numeric cell(s) in the planner were ignored.`);
  return { state: st, preview: pv };
}
