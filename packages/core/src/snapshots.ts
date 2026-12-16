 
// Ported verbatim from prototype PulseCore (app.js): snapshots & diffs. Handoff doc 04 §9.
import { iso2n, n2iso } from './dates.js';
import type { Matrix } from './matrix.js';
import type { State } from './types.js';

export interface Grid { start: string; days: number; codes: string[]; grid: Record<string, string> }

export function gridFromState(state: State, M: Matrix, startIso: string, days: number): Grid {
  const codes = ['']; const idx = new Map([['', 0]]);
  const cname = new Map(state.clients.map((c) => [c.id, c.name]));
  const put = (k: string) => { if (!idx.has(k)) { idx.set(k, codes.length); codes.push(k); } return idx.get(k) as number; };
  const grid: Record<string, string> = {}; const s0 = iso2n(startIso) - M.min;
  for (const r of state.resources) {
    const row = M.rows[r.id]; let str = '';
    for (let d = 0; d < days; d++) {
      const i = s0 + d; let k = '';
      if (row && i >= 0 && i < M.n) {
        const s = row.st[i], ref: any = row.ref[i];
        if (s === 1) k = 'C:' + (cname.get(ref.c) || '?'); else if (s === 2) k = 'N:' + (ref.l || 'Internal'); else if (s === 3) k = 'I'; else if (s === 4) k = 'L'; else if (s === 5) k = 'T:' + (ref.l || 'Training');
      }
      str += put(k).toString(36).padStart(2, '0');
    }
    grid[r.id] = str;
  }
  return { start: startIso, days, codes, grid };
}
export function decodeCell(g: Grid, rid: string, d: number): string | undefined { const s = g.grid[rid]; if (!s) return undefined; return g.codes[parseInt(s.substr(d * 2, 2), 36)]; }

export function makeSnapshot(state: State, M: Matrix, meta: { asOf: string; start: string; days: number; at?: string; by?: string; label?: string; files?: string[] }) {
  const g = gridFromState(state, M, meta.start, meta.days);
  return {
    id: meta.asOf, asOf: meta.asOf, label: meta.label || '', importedAt: meta.at, importedBy: meta.by, files: meta.files || [], ...g,
    resources: state.resources.map((r) => ({ id: r.id, name: r.name, dept: r.dept, level: r.level, status: r.status })),
    projects: state.projects.map((p) => ({ id: p.id, name: p.name, clientId: p.clientId, producer: p.producer, leads: (p.leads || []).map((l) => l.name), status: p.status })),
    clients: state.clients.map((c) => ({ id: c.id, name: c.name })),
  };
}

/** Compare two grids (older A, newer B). from: only dates >= from are compared (future planning). */
export function diffGrids(A: Grid, B: Grid, isWork: (n: number) => boolean, from?: string) {
  const aS = iso2n(A.start), bS = iso2n(B.start);
  const lo = Math.max(aS, bS, from ? iso2n(from) : -Infinity), hi = Math.min(aS + A.days - 1, bS + B.days - 1);
  const out: any = { moved: [], becameIdle: [], noLongerIdle: [], extended: [], reduced: [], changedDays: 0, window: [n2iso(lo), n2iso(hi)] };
  const ids = new Set(Object.keys(B.grid).filter((id) => A.grid[id] != null));
  const cl = (k: string) => (k || '').startsWith('C:') ? k.slice(2) : null;
  for (const id of ids) {
    const moves = new Map<string, any>(); let bi: any = null, nli: any = null;
    const lastA: Record<string, number> = {}, lastB: Record<string, number> = {};
    for (let n = lo; n <= hi; n++) {
      if (!isWork(n)) continue;
      const a = decodeCell(A, id, n - aS) || '', b = decodeCell(B, id, n - bS) || '';
      const ca = cl(a), cb = cl(b);
      if (ca) lastA[ca] = n; if (cb) lastB[cb] = n;
      if (a === b) continue;
      out.changedDays++;
      const aw = a.startsWith('C:') || a.startsWith('N:'), bw = b.startsWith('C:') || b.startsWith('N:');
      if (ca && cb && ca !== cb) { const k = ca + '→' + cb; const m = moves.get(k) || { from: ca, to: cb, s: n, e: n, days: 0 }; m.e = n; m.days++; moves.set(k, m); }
      else if (aw && b === 'I') { bi = bi || { s: n, e: n, days: 0, from: ca || a.slice(2) }; bi.e = n; bi.days++; }
      else if (a === 'I' && bw) { nli = nli || { s: n, e: n, days: 0, to: cb || b.slice(2) }; nli.e = n; nli.days++; }
    }
    moves.forEach((m) => out.moved.push({ id, ...m, s: n2iso(m.s), e: n2iso(m.e) }));
    if (bi) out.becameIdle.push({ id, ...bi, s: n2iso(bi.s), e: n2iso(bi.e) });
    if (nli) out.noLongerIdle.push({ id, ...nli, s: n2iso(nli.s), e: n2iso(nli.e) });
    for (const c of new Set([...Object.keys(lastA), ...Object.keys(lastB)])) {
      const ea = lastA[c], eb = lastB[c];
      if (ea && eb && eb > ea) out.extended.push({ id, client: c, from: n2iso(ea), to: n2iso(eb), days: countWork(isWork, ea + 1, eb) });
      else if (ea && eb && eb < ea) out.reduced.push({ id, client: c, from: n2iso(ea), to: n2iso(eb), days: countWork(isWork, eb + 1, ea) });
    }
  }
  out.newResources = Object.keys(B.grid).filter((id) => A.grid[id] == null);
  out.removedResources = Object.keys(A.grid).filter((id) => B.grid[id] == null);
  return out;
}
export function countWork(isWork: (n: number) => boolean, a: number, b: number): number { let c = 0; for (let n = a; n <= b; n++) if (isWork(n)) c++; return c; }

export function diffMasters(A: any, B: any) {
  const ap = new Map<string, any>((A.projects || []).map((p: any) => [p.id, p])), bp = new Map<string, any>((B.projects || []).map((p: any) => [p.id, p]));
  const openA = (p: any) => p && !['Closed', 'Completed'].includes(p.status);
  return {
    newProjects: [...bp.values()].filter((p) => openA(p) && !openA(ap.get(p.id))).map((p) => p.id),
    closedProjects: [...ap.values()].filter((p) => openA(p) && !openA(bp.get(p.id))).map((p) => p.id),
    newClients: (B.clients || []).filter((c: any) => !(A.clients || []).some((x: any) => x.id === c.id)).map((c: any) => c.id),
    ownerChanges: [...bp.values()].filter((p) => ap.get(p.id) && (ap.get(p.id).producer !== p.producer || String(ap.get(p.id).leads) !== String(p.leads))).map((p) => ({ id: p.id, from: ap.get(p.id).producer, to: p.producer, leadsFrom: ap.get(p.id).leads, leadsTo: p.leads })),
  };
}
