/**
 * GET /api/state — the planning data the web app needs, in the engine's data shape (handoff doc 03), so the
 * browser can compute the day matrix for display exactly as the prototype did. Read-only; every write goes
 * through the services, which re-check everything on the server.
 * Never includes personal contact details (none are stored).
 */
import { addDays, defaultSettings, type Range } from '@pulse/core';
import type { Db } from '../db.js';
import type { Access } from '../auth/subject.js';
import { rowToRange, toIso } from './common.js';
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
