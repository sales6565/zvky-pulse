/**
 * GET /api/state — the planning data the web app needs, in the engine's data shape (handoff doc 03), so the
 * browser can compute the day matrix for display exactly as the prototype did. Read-only; every write goes
 * through the services, which re-check everything on the server.
 * Never includes personal contact details (none are stored).
 */
import { addDays, defaultSettings, type Range } from '@pulse/core';
import type { Db } from '../db.js';
import type { Access } from '../auth/subject.js';
import { RANGE_COLUMNS, rowToRange, toIso } from './common.js';
import { clientView, projectView } from './master.js';
import { resourceView } from './resources.js';
import { studioToday } from './booking-plan.js';

/** Default history window of GET /api/state (setting `stateHistoryDays`): bookings that ended earlier are left out. */
export const DEFAULT_HISTORY_DAYS = 730;

export async function getState(db: Db, access: Access, now: Date = new Date()) {
  const pre = await db.setting.findMany({ where: { key: { in: ['studioTimeZone', 'stateHistoryDays'] } } });
  const preOf = (k: string) => pre.find((x) => x.key === k)?.value;
  const tz0 =
    typeof preOf('studioTimeZone') === 'string' ? (preOf('studioTimeZone') as string) : 'Asia/Kolkata';
  const days = Number(preOf('stateHistoryDays'));
  const historyDays = Number.isInteger(days) && days >= 90 ? days : DEFAULT_HISTORY_DAYS;
  // Performance (Phase 4): never load unlimited history. Older bookings stay in the database and in exports.
  const historyFrom = addDays(studioToday(tz0, now), -historyDays);
  const [settingRows, holidays, resources, clients, projects, allocs, teams, members, meta] =
    await Promise.all([
      db.setting.findMany(),
      db.holiday.findMany({ orderBy: { d: 'asc' } }),
      db.resource.findMany({ orderBy: { name: 'asc' } }),
      db.client.findMany({ orderBy: { name: 'asc' } }),
      db.project.findMany({
        include: { owners: { orderBy: { position: 'asc' } }, client: true },
        orderBy: { name: 'asc' },
      }),
      db.allocation.findMany({
        where: { e: { gte: new Date(historyFrom + 'T00:00:00Z') } },
        // Only the columns the screens use (Phase 7: halves the cost of the largest query on this endpoint).
        select: RANGE_COLUMNS,
        orderBy: [{ resourceId: 'asc' }, { seq: 'asc' }],
      }),
      db.team.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } }),
      db.teamMember.findMany({ include: { team: true } }),
      db.meta.findUnique({ where: { key: 'data_version' } }),
    ]);
  const settings: Record<string, unknown> = { ...defaultSettings() };
  const settingsVersions: Record<string, number> = {};
  for (const s of settingRows) {
    settings[s.key] = s.value;
    settingsVersions[s.key] = s.version;
  }
  settings.holidays = holidays.map((h) => ({
    d: toIso(h.d)!,
    label: h.label,
    version: h.version,
    ...(h.detected ? { detected: true } : {}),
  }));
  if (!Array.isArray(settings.proficiencyLevels))
    settings.proficiencyLevels = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];

  const teamsOf = new Map<string, string[]>();
  for (const m of members)
    if (!m.team.archivedAt) teamsOf.set(m.resourceId, [...(teamsOf.get(m.resourceId) ?? []), m.team.name]);
  const alloc: Record<string, Range[]> = {};
  for (const r of resources) alloc[r.id] = [];
  for (const a of allocs) (alloc[a.resourceId] ??= []).push(rowToRange(a));

  const canLink = access.permissions.has('clients_projects.edit') || access.permissions.has('users.manage');
  const users = canLink
    ? await db.user.findMany({
        where: { status: { not: 'disabled' } },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const tz = typeof settings.studioTimeZone === 'string' ? settings.studioTimeZone : 'Asia/Kolkata';

  return {
    today: studioToday(tz, now),
    dataVersion: meta?.value ?? '0',
    historyFrom,
    settings,
    settingsVersions,
    resources: resources.map((r) => resourceView(r, (teamsOf.get(r.id) ?? []).sort())),
    clients: clients.map(clientView),
    projects: projects.map(projectView),
    alloc,
    teams: teams.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
    users,
  };
}

/**
 * Phase 7 (load test): every open planning screen reloads the whole studio after each change, so identical
 * requests arrive together. The serialised response is cached in memory under a fingerprint of everything it
 * is built from — the data version, the studio date, and the row count and latest change time of every table
 * read above — so any change to those tables produces a new key, whether or not the writer bumped the data
 * version. One cheap aggregate query per request replaces the full read when nothing changed.
 * Only two variants exist (with or without the user list), so the cache holds at most a handful of entries.
 */
const stateCache = new Map<string, string>();
const CACHE_MAX = 4;

async function stateFingerprint(db: Db): Promise<string> {
  const agg = (t: string, col = 'updated_at') =>
    `(SELECT CONCAT(COUNT(*), ':', IFNULL(MAX(${col}), '')) FROM ${t})`;
  const [row] = await db.$queryRawUnsafe<{ fp: string }[]>(
    `SELECT CONCAT_WS('|',
       IFNULL((SELECT value FROM meta WHERE \`key\` = 'data_version'), ''),
       ${agg('settings')}, ${agg('holidays')}, ${agg('resources')}, ${agg('clients')}, ${agg('projects')},
       ${agg('allocations')}, ${agg('users')}, ${agg('team_members', 'added_at')},
       (SELECT CONCAT(COUNT(*), ':', IFNULL(MAX(created_at), ''), ':', IFNULL(MAX(archived_at), '')) FROM teams),
       (SELECT COUNT(*) FROM project_owners)) AS fp`,
  );
  return row?.fp ?? '';
}

export async function getStateJson(db: Db, access: Access, now: Date = new Date()): Promise<string> {
  const canLink = access.permissions.has('clients_projects.edit') || access.permissions.has('users.manage');
  const tzRow = await db.setting.findUnique({ where: { key: 'studioTimeZone' } });
  const tz = typeof tzRow?.value === 'string' ? tzRow.value : 'Asia/Kolkata';
  const key = `${canLink ? 1 : 0}|${studioToday(tz, now)}|${await stateFingerprint(db)}`;
  const hit = stateCache.get(key);
  if (hit !== undefined) return hit;
  const json = JSON.stringify(await getState(db, access, now));
  if (stateCache.size >= CACHE_MAX) stateCache.delete(stateCache.keys().next().value!);
  stateCache.set(key, json);
  return json;
}

/** Tests only. */
export function clearStateCache(): void {
  stateCache.clear();
}
