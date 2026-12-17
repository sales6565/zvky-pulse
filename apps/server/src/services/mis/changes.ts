/**
 * Snapshots and "What changed since last import" (handoff doc 03 Snapshot, doc 08 #9; DECISIONS P-39).
 *
 * Uses the engine's `diffGrids` (moves between clients, becoming idle, no longer idle, extensions, reductions,
 * changed resource-days) and `diffMasters` (new/closed projects, new clients, producer/lead changes) unchanged,
 * and adds, from the same snapshot grids: leave-day changes per person, people joining or leaving, and working-day
 * totals per category for the common window. No new planning formula: these are counts of snapshot cells.
 */
import {
  countWork,
  decodeCell,
  diffGrids,
  diffMasters,
  iso2n,
  mkIsWork,
  n2iso,
  type Grid,
} from '@pulse/core';
import type { Db } from '../../db.js';
import { AppError, notFound } from '../../errors.js';
import { toDate, toIso } from '../common.js';
import { loadEngineState } from './engine-state.js';

interface SnapData extends Grid {
  asOf: string;
  importedAt?: string;
  importedBy?: string;
  files?: string[];
  counts?: Record<string, number>;
  resources: {
    id: string;
    name: string;
    dept?: string;
    level?: string;
    status?: string;
    joining?: string;
    exit?: string;
  }[];
  projects: {
    id: string;
    name: string;
    clientId: string;
    producer?: string;
    leads?: string[];
    status?: string;
  }[];
  clients: { id: string; name: string }[];
}

export async function listSnapshots(db: Db) {
  const rows = await db.snapshot.findMany({ orderBy: { id: 'desc' }, take: 200 });
  return rows.map((r) => {
    const d = r.data as unknown as SnapData;
    return {
      id: toIso(r.id)!,
      asOf: d.asOf ?? toIso(r.id),
      start: d.start,
      days: d.days,
      importedAt: d.importedAt ?? r.createdAt.toISOString(),
      importedBy: d.importedBy ?? '',
      files: d.files ?? [],
      counts: d.counts ?? null,
      importId: r.importId,
    };
  });
}

async function snap(db: Db, id: string): Promise<SnapData> {
  const r = await db.snapshot.findUnique({ where: { id: toDate(id)! } });
  if (!r) throw notFound(`No snapshot for ${id}.`);
  return r.data as unknown as SnapData;
}

export async function compareSnapshots(db: Db, q: { base?: string; target?: string; from?: string }) {
  let baseId = q.base,
    targetId = q.target;
  if (!baseId || !targetId) {
    const ids = (await db.snapshot.findMany({ orderBy: { id: 'desc' }, take: 2, select: { id: true } })).map(
      (r) => toIso(r.id)!,
    );
    targetId = targetId ?? ids[0];
    baseId = baseId ?? ids.find((x) => x !== targetId);
  }
  if (!baseId || !targetId)
    throw new AppError(
      404,
      'NO_SNAPSHOTS',
      'There are fewer than two imports to compare yet. Changes appear after the second import.',
    );
  if (baseId === targetId) throw new AppError(422, 'INVALID', 'Choose two different snapshots.');
  if (baseId > targetId) [baseId, targetId] = [targetId, baseId];
  const [A, B] = await Promise.all([snap(db, baseId), snap(db, targetId)]);
  const st = await loadEngineState(db);
  const isWork = mkIsWork(st.settings);
  const from = q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from) ? q.from : undefined;
  const grid = diffGrids(A, B, isWork, from);
  const masters = diffMasters(A, B);
  // Names from the newer snapshot first, then the older one.
  const rname = new Map<string, string>();
  for (const r of [...A.resources, ...B.resources]) rname.set(r.id, r.name);
  const pname = new Map<string, string>();
  const cname = new Map<string, string>();
  for (const c of [...A.clients, ...B.clients]) cname.set(c.id, c.name);
  for (const p of [...A.projects, ...B.projects])
    pname.set(p.id, `${cname.get(p.clientId) ?? ''} · ${p.name}`);
  // Leave-day changes and category totals over the compared window.
  const [lo, hi] = grid.window as [string, string];
  const aS = iso2n(A.start),
    bS = iso2n(B.start);
  const cat = (k: string) =>
    k.startsWith('C:') || k.startsWith('N:')
      ? 'work'
      : k === 'I'
        ? 'idle'
        : k === 'L'
          ? 'leave'
          : k.startsWith('T:')
            ? 'training'
            : '';
  const totals = {
    base: { work: 0, idle: 0, leave: 0, training: 0 },
    target: { work: 0, idle: 0, leave: 0, training: 0 },
  };
  const leave: { id: string; name: string; added: number; removed: number; s: string; e: string }[] = [];
  const ids = new Set([...Object.keys(A.grid), ...Object.keys(B.grid)]);
  for (const id of ids) {
    let added = 0,
      removed = 0,
      s = Infinity,
      e = -Infinity;
    for (let n = iso2n(lo); n <= iso2n(hi); n++) {
      if (!isWork(n)) continue;
      const a = decodeCell(A, id, n - aS) ?? '',
        b = decodeCell(B, id, n - bS) ?? '';
      const ca = cat(a),
        cb = cat(b);
      if (ca && A.grid[id] != null) totals.base[ca as keyof typeof totals.base]++;
      if (cb && B.grid[id] != null) totals.target[cb as keyof typeof totals.target]++;
      if ((a === 'L') !== (b === 'L')) {
        if (b === 'L') added++;
        else removed++;
        s = Math.min(s, n);
        e = Math.max(e, n);
      }
    }
    if (added || removed)
      leave.push({ id, name: rname.get(id) ?? id, added, removed, s: n2iso(s), e: n2iso(e) });
  }
  const aR = new Map(A.resources.map((r) => [r.id, r]));
  const leaving = B.resources
    .filter((r) => {
      const was = aR.get(r.id);
      const nowLeaving = (r.exit && r.exit >= lo) || r.status === 'Inactive';
      const wasLeaving = was && ((was.exit && was.exit >= lo) || was.status === 'Inactive');
      return nowLeaving && !wasLeaving;
    })
    .map((r) => ({ id: r.id, name: r.name, exit: r.exit || '', status: r.status }));
  const joining = B.resources
    .filter((r) => !aR.has(r.id) || (r.joining && r.joining >= lo && !aR.get(r.id)?.joining))
    .map((r) => ({ id: r.id, name: r.name, joining: r.joining || '', dept: r.dept || '' }));
  const named = <T extends { id: string }>(xs: T[]) =>
    xs.map((x) => ({ ...x, name: rname.get(x.id) ?? x.id }));
  return {
    base: { id: baseId, asOf: A.asOf, importedAt: A.importedAt, importedBy: A.importedBy },
    target: { id: targetId, asOf: B.asOf, importedAt: B.importedAt, importedBy: B.importedBy },
    window: { from: lo, to: hi, workingDays: countWork(isWork, iso2n(lo), iso2n(hi)) },
    moved: named(grid.moved),
    becameIdle: named(grid.becameIdle),
    noLongerIdle: named(grid.noLongerIdle),
    extended: named(grid.extended),
    reduced: named(grid.reduced),
    changedDays: grid.changedDays,
    newResources: (grid.newResources as string[]).map((id) => ({ id, name: rname.get(id) ?? id })),
    removedResources: (grid.removedResources as string[]).map((id) => ({ id, name: rname.get(id) ?? id })),
    joining,
    leaving,
    leave,
    totals,
    newProjects: masters.newProjects.map((id: string) => ({ id, name: pname.get(id) ?? id })),
    closedProjects: masters.closedProjects.map((id: string) => ({ id, name: pname.get(id) ?? id })),
    newClients: masters.newClients.map((id: string) => ({ id, name: cname.get(id) ?? id })),
    ownerChanges: masters.ownerChanges.map(
      (c: { id: string; from: string; to: string; leadsFrom: string[]; leadsTo: string[] }) => ({
        ...c,
        name: pname.get(c.id) ?? c.id,
      }),
    ),
  };
}
