/**
 * The complete planning state in the engine's data shape (handoff doc 03), for the MIS import merge and the MIS
 * export. Unlike GET /api/state it includes every booking (no history window): the merge must see the whole of
 * a person's list, and exports may cover any period.
 *
 * Also computes the import fingerprint (DECISIONS P-34): a SHA-256 over the versions of everything the merge
 * reads. If any of it changes between preview and apply, the preview is stale.
 */
import { createHash } from 'node:crypto';
import { defaultSettings, type Range, type State } from '@pulse/core';
import type { Tx } from '../audit.js';
import { rowToRange, toIso } from '../common.js';
import { clientView, projectView } from '../master.js';
import { resourceView } from '../resources.js';

/** Settings the merge reads or writes. */
export const MERGE_SETTINGS = [
  'departments',
  'disciplines',
  'software',
  'levels',
  'misOrder',
  'removedHolidays',
  'workDays',
];

export interface EngineState extends State {
  /** Row versions, keyed by id (for writes and the fingerprint). */
  v: {
    resources: Map<string, { version: number; allocVersion: number }>;
    projects: Map<string, number>;
    clients: Map<string, number>;
    settings: Map<string, number>;
  };
  /** "date:version" of every holiday, in date order. */
  holidayVersions: string;
}

export async function loadEngineState(tx: Tx): Promise<EngineState> {
  const [settingRows, holidays, resources, clients, projects, allocs, members] = await Promise.all([
    tx.setting.findMany(),
    tx.holiday.findMany({ orderBy: { d: 'asc' } }),
    tx.resource.findMany({ orderBy: { id: 'asc' } }),
    tx.client.findMany({ orderBy: { id: 'asc' } }),
    tx.project.findMany({
      include: { owners: { orderBy: { position: 'asc' } }, client: true },
      orderBy: { id: 'asc' },
    }),
    tx.allocation.findMany({ orderBy: [{ resourceId: 'asc' }, { seq: 'asc' }] }),
    tx.teamMember.findMany({ include: { team: true } }),
  ]);
  const settings: Record<string, unknown> = { ...defaultSettings() };
  const sv = new Map<string, number>();
  for (const s of settingRows) {
    settings[s.key] = s.value;
    sv.set(s.key, s.version);
  }
  settings.holidays = holidays.map((h) => ({
    d: toIso(h.d)!,
    label: h.label,
    ...(h.detected ? { detected: true } : {}),
  }));
  const holidayVersions = holidays.map((h) => `${toIso(h.d)}:${h.version}`).join(',');
  const teamsOf = new Map<string, string[]>();
  for (const m of members)
    if (!m.team.archivedAt) teamsOf.set(m.resourceId, [...(teamsOf.get(m.resourceId) ?? []), m.team.name]);
  const alloc: Record<string, Range[]> = {};
  for (const r of resources) alloc[r.id] = [];
  for (const a of allocs) (alloc[a.resourceId] ??= []).push(rowToRange(a));
  return {
    settings,
    resources: resources.map((r) => resourceView(r, (teamsOf.get(r.id) ?? []).sort())),
    clients: clients.map(clientView),
    projects: projects.map((p) => ({
      ...projectView(p),
      inProducerList: p.inProducerList ?? undefined,
      inLeadList: p.inLeadList ?? undefined,
    })),
    alloc,
    v: {
      resources: new Map(resources.map((r) => [r.id, { version: r.version, allocVersion: r.allocVersion }])),
      projects: new Map(projects.map((p) => [p.id, p.version])),
      clients: new Map(clients.map((c) => [c.id, c.version])),
      settings: sv,
    },
    holidayVersions,
  } as unknown as EngineState;
}

export function fingerprint(st: EngineState): string {
  const h = createHash('sha256');
  for (const [id, v] of st.v.resources) h.update(`r|${id}|${v.version}|${v.allocVersion}\n`);
  for (const [id, v] of st.v.projects) h.update(`p|${id}|${v}\n`);
  for (const [id, v] of st.v.clients) h.update(`c|${id}|${v}\n`);
  for (const k of MERGE_SETTINGS) h.update(`s|${k}|${st.v.settings.get(k) ?? -1}\n`);
  h.update(`h|${st.holidayVersions}\n`);
  return h.digest('hex');
}
