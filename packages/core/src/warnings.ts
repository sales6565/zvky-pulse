 
// Ported verbatim from prototype PulseCore (app.js): warnings, projectStaff. Handoff doc 04 §8.
import { fmt, iso2n, n2iso } from './dates.js';
import { availability, ST, type Matrix } from './matrix.js';
import { WORK } from './ranges.js';
import type { Project, State } from './types.js';

export interface Warning { kind: string; sev: 'high' | 'mid' | 'low'; title: string; text: string; project?: string; resource?: string; s?: string; e?: string; days?: number }

export function warnings(state: State, M: Matrix, todayIso: string): Warning[] {
  const W: Warning[] = []; const s = state.settings;
  const push = (w: Warning) => W.push(w);
  const active = state.resources.filter((r) => r.status !== 'Inactive');
  const openP = state.projects.filter((p) => !['Closed', 'Completed'].includes(p.status));
  for (const p of openP) {
    if (!p.producer) push({ kind: 'missing-producer', sev: 'high', title: 'Missing producer', project: p.id, text: p.inProducerList === false ? 'In the Leads list but not in the Producers list.' : 'No producer assigned.' });
    if (!p.leads || !p.leads.length) push({ kind: 'missing-lead', sev: 'mid', title: 'Missing lead', project: p.id, text: 'No lead assigned.' });
    if (p.inProducerList === false && p.src === 'mis') push({ kind: 'unknown-project', sev: 'mid', title: 'Project not found in Project Master', project: p.id, text: 'Appears only in the Leads sheet — check the name or add it to the Producers list.' });
  }
  const pIds = new Set(state.projects.map((p) => p.id)); const cIds = new Set(state.clients.map((c) => c.id));
  const tN = iso2n(todayIso);
  for (const r of active) {
    const row = M.rows[r.id]; if (!row) continue;
    // conflicts (current and future only)
    let cs: { s: number; e: number } | null = null;
    for (let i = Math.max(0, tN - M.min - 30); i < M.n; i++) {
      if (row.multi[i] && !M.off[i]) { cs = cs || { s: i, e: i }; cs.e = i; } else if (cs && !M.off[i]) { push({ kind: 'conflict', sev: 'high', title: 'Allocation conflict', resource: r.id, s: n2iso(M.min + cs.s), e: n2iso(M.min + cs.e), text: 'Allocated to overlapping work.' }); cs = null; }
    }
    if (cs) push({ kind: 'conflict', sev: 'high', title: 'Allocation conflict', resource: r.id, s: n2iso(M.min + cs.s), e: n2iso(M.min + cs.e), text: 'Allocated to overlapping work.' });
    // long idle streaks touching today or future
    let run: { s: number; e: number; days: number } | null = null; const emit = () => { if (run && run.days >= s.longIdleDays && M.min + run.e >= tN) push({ kind: 'long-idle', sev: 'mid', title: 'Extended idle capacity', resource: r.id, s: n2iso(M.min + run.s), e: n2iso(M.min + run.e), days: run.days, text: `${run.days} working days idle.` }); run = null; };
    for (let i = Math.max(0, tN - M.min - 60); i < M.n; i++) { if (M.off[i]) continue; if (row.st[i] === ST.IDLE) { run = run || { s: i, e: i, days: 0 }; run.e = i; run.days++; } else emit(); }
    emit();
    // allocation ending soon
    const av = availability(M, r.id, todayIso);
    if (av && (av.cur === ST.WORK || av.cur === ST.INTERNAL) && av.freeFrom && !av.beyondPlan) {
      const d = iso2n(av.freeFrom) - tN; if (d >= 0 && d <= s.endingSoonDays) push({ kind: 'ending', sev: 'low', title: 'Allocation ending soon', resource: r.id, s: av.freeFrom, text: `Free from ${fmt(av.freeFrom, { wd: 1 })}.` });
    }
    // leave overlapping work, unknown refs, dates outside project
    for (const a of state.alloc[r.id] || []) {
      if (a.e < todayIso) continue;
      if (a.c && !cIds.has(a.c)) push({ kind: 'unknown-project', sev: 'mid', title: 'Client not found', resource: r.id, text: 'Allocation references a deleted client.' });
      if (a.p && !pIds.has(a.p)) push({ kind: 'unknown-project', sev: 'mid', title: 'Project not found in Project Master', resource: r.id, s: a.s, e: a.e, text: 'Allocation references a project that no longer exists.' });
      if (a.p && pIds.has(a.p)) { const p = state.projects.find((x) => x.id === a.p) as Project; if ((p.start && a.s < p.start) || (p.end && a.e > p.end)) push({ kind: 'date-conflict', sev: 'mid', title: 'Allocation outside project dates', resource: r.id, project: p.id, s: a.s, e: a.e, text: `Project runs ${fmt(p.start) || '?'} – ${fmt(p.end) || '?'}.` }); }
    }
    // planner gaps in the next 30 days
    let gaps = 0, g0: number | null = null; for (let i = tN - M.min; i < Math.min(M.n, tN - M.min + 30); i++) { if (i < 0 || M.off[i]) continue; if (row.st[i] === ST.UNPLANNED && M.min + i <= M.planEnd) { gaps++; g0 = g0 ?? i; } }
    if (gaps) push({ kind: 'gap', sev: 'low', title: 'Planner gap', resource: r.id, s: n2iso(M.min + (g0 as number)), text: `${gaps} working day(s) with no planner entry in the next 30 days.` });
  }
  // staffing gaps
  for (const p of openP) {
    const st = projectStaff(state, M, p, todayIso, 14);
    if (!st.direct.size && !st.pool.size) push({ kind: 'staffing', sev: 'high', title: 'No resources mapped', project: p.id, text: 'Nobody is allocated to this project or its client in the next 14 days.' });
    else if (p.headcount && st.direct.size < p.headcount) push({ kind: 'staffing', sev: 'mid', title: 'Understaffed', project: p.id, text: `${st.direct.size} of ${p.headcount} planned people mapped.` });
  }
  const order = { high: 0, mid: 1, low: 2 };
  return W.sort((a, b) => order[a.sev] - order[b.sev]);
}

// Who is on a project directly vs via the client pool (client-level MIS allocation without project)
export function projectStaff(state: State, M: Matrix, p: Project, fromIso: string, days?: number) {
  const direct = new Set<string>(), pool = new Set<string>(), directNow = new Set<string>();
  const a = iso2n(fromIso) - M.min, b = a + (days || 0);
  for (const r of state.resources) {
    const row = M.rows[r.id]; if (!row) continue;
    for (let i = Math.max(0, a); i <= Math.min(M.n - 1, b); i++) {
      if (M.off[i]) continue; const all: any[] = row.extra[i] || [row.ref[i]];
      for (const ref of all) { if (!ref || !WORK.has(ref.t)) continue; if (ref.p === p.id) { direct.add(r.id); if (i === a || (i > a && direct.size && !directNow.size)) directNow.add(r.id); } else if (!ref.p && ref.c === p.clientId) pool.add(r.id); }
    }
  }
  return { direct, pool, directNow };
}
