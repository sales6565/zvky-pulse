/**
 * Synthetic development seed. Builds a fictional studio by generating a synthetic MIS pair
 * (tests/support/synthetic-mis.ts — invented names, clients and projects only) and running it through the
 * real import pipeline (ExcelJS reader → PulseCore parse → incomingFrom → mergeImport), then stores the
 * resulting state. No real staff, client or project data is used or needed.
 *
 *   npm run db:seed              seed an EMPTY local database
 *   npm run db:seed -- --reset   wipe the domain tables first (local/test databases only)
 *   npm run db:seed -- --people 60 --seed 7
 */
import 'dotenv/config';
import * as C from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import { createDb } from '../../apps/server/src/db.js';
import { generateSyntheticMis } from '../../tests/support/synthetic-mis.js';
import { assertSeedTarget } from './guard.js';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const d = (iso: string | undefined | null): Date | null => (iso ? new Date(iso + 'T00:00:00Z') : null);
const PROJECT_STATUS: Record<string, 'Active' | 'StartingSoon' | 'OnHold' | 'Completed' | 'Closed'> = {
  Active: 'Active',
  'Starting soon': 'StartingSoon',
  'On hold': 'OnHold',
  Completed: 'Completed',
  Closed: 'Closed',
};
const DISCIPLINE: Record<string, 'none' | 'StaticArt' | 'Animation'> = {
  '': 'none',
  'Static Art': 'StaticArt',
  Animation: 'Animation',
};
const BY = 'seed (synthetic)';

async function main() {
  const dbName = assertSeedTarget(process.env.DATABASE_URL, process.env.NODE_ENV);
  const reset = process.argv.includes('--reset');
  const people = Number(arg('people') ?? 40);
  const seed = Number(arg('seed') ?? 20270301);

  const g = await generateSyntheticMis({ seed, people });
  const P = C.parsePlanner(XLSX, await readWorkbook(g.planner));
  const R = C.parseRunning(XLSX, await readWorkbook(g.running));
  const settings = C.defaultSettings();
  P.holidays.forEach((h) => settings.holidays.push(h));
  const inc = C.incomingFrom(P, R, settings);
  inc.holidays = P.holidays;
  const base = C.emptyState();
  base.settings = settings;
  const { state } = C.mergeImport(base, inc, { by: BY, decisions: { closeMissingProjects: true } });

  const db = createDb(process.env.DATABASE_URL!);
  try {
    const existing = await db.resource.count();
    if (existing > 0 && !reset) {
      throw new Error(
        `Database "${dbName}" already has ${existing} resources. Re-run with --reset to replace them.`,
      );
    }
    await db.$transaction(
      async (tx) => {
        if (reset) {
          await tx.snapshot.deleteMany();
          await tx.import.deleteMany();
          await tx.allocation.deleteMany();
          await tx.teamMember.deleteMany();
          await tx.team.deleteMany();
          await tx.resourceEmpId.deleteMany();
          await tx.projectOwner.deleteMany();
          await tx.project.deleteMany();
          await tx.client.deleteMany();
          await tx.resource.deleteMany();
          await tx.holiday.deleteMany();
          await tx.setting.deleteMany();
        }
        await tx.client.createMany({
          data: state.clients.map((c) => ({
            id: c.id,
            name: c.name,
            code: c.code || null,
            color: c.color,
            notes: c.notes || null,
            src: c.src === 'mis' ? 'mis' : 'manual',
            createdBy: BY,
          })),
        });
        await tx.resource.createMany({
          data: state.resources.map((r) => ({
            id: r.id,
            name: r.name,
            aliases: r.aliases ?? [],
            empId: r.empId || null,
            dept: r.dept || null,
            primarySkill: r.primary || null,
            secondary: r.secondary ?? [],
            software: r.software ?? [],
            proficiency: r.proficiency ?? {},
            level: r.level || null,
            sourceLevel: r.sourceLevel || null,
            designation: r.designation || null,
            joining: d(r.joining),
            exitDate: d(r.exit),
            status: (['Active', 'Upcoming', 'Inactive'].includes(r.status) ? r.status : 'Active') as
              'Active' | 'Upcoming' | 'Inactive',
            inactiveBy: r.inactiveBy || null,
            src: r.src === 'mis' ? 'mis' : 'manual',
            edited: r.edited ?? {},
            createdBy: BY,
          })),
        });
        for (const p of state.projects) {
          await tx.project.create({
            data: {
              id: p.id,
              matchKey: p.key || null,
              name: p.name,
              clientId: p.clientId,
              producer: p.producer || null,
              startDate: d(p.start),
              endDate: d(p.end),
              status: PROJECT_STATUS[p.status] ?? 'Active',
              priority: (['High', 'Normal', 'Low'].includes(p.priority ?? '') ? p.priority : 'Normal') as
                'High' | 'Normal' | 'Low',
              headcount: p.headcount ?? null,
              color: p.color || null,
              notes: p.notes || null,
              src: p.src === 'mis' ? 'mis' : 'manual',
              inProducerList: p.inProducerList ?? null,
              inLeadList: p.inLeadList ?? null,
              closedBy: p.closedBy || null,
              closedAt: p.closedAt ? new Date(p.closedAt) : null,
              edited: p.edited ?? {},
              createdBy: BY,
              owners: {
                create: [
                  ...(p.coProducers ?? []).map((name, position) => ({
                    role: 'co_producer' as const,
                    name,
                    position,
                  })),
                  ...(p.leads ?? []).map((l, position) => ({
                    role: 'lead' as const,
                    name: l.name,
                    discipline: DISCIPLINE[l.discipline] ?? 'none',
                    position,
                  })),
                ],
              },
            },
          });
        }
        // Employee ID register (B-24) and department teams (P-17).
        await tx.resourceEmpId.createMany({
          data: state.resources
            .filter((r) => r.empId)
            .map((r) => ({ empId: r.empId!, resourceId: r.id, kind: 'official' as const, assignedBy: BY })),
          skipDuplicates: true,
        });
        const depts = [
          ...new Set([...state.settings.departments, ...state.resources.map((r) => r.dept ?? '')]),
        ]
          .map((x) => x.trim())
          .filter(Boolean);
        await tx.team.createMany({
          data: depts.map((name) => ({ name, kind: 'department' as const })),
          skipDuplicates: true,
        });
        const teams = new Map((await tx.team.findMany()).map((t) => [t.name, t.id]));
        await tx.teamMember.createMany({
          data: state.resources
            .filter((r) => r.dept && teams.has(r.dept.trim()))
            .map((r) => ({ teamId: teams.get(r.dept!.trim())!, resourceId: r.id })),
        });
        const ranges = Object.entries(state.alloc).flatMap(([resourceId, list]) =>
          list.map((r, seq) => ({
            id: r.id ?? C.uid('a'),
            resourceId,
            s: d(r.s)!,
            e: d(r.e)!,
            t: r.t,
            clientId: r.c || null,
            projectId: r.p || null,
            autoMapped: !!r.auto,
            label: r.l || null,
            leaveType: r.lt || null,
            note: r.note || null,
            pct: r.pct ?? 100,
            src: r.src === 'mis' ? ('mis' as const) : ('manual' as const),
            seq,
            createdBy: BY,
          })),
        );
        for (let i = 0; i < ranges.length; i += 500)
          await tx.allocation.createMany({ data: ranges.slice(i, i + 500) });
        await tx.holiday.createMany({
          data: state.settings.holidays.map((h) => ({
            d: d(h.d)!,
            label: h.label,
            detected: !!h.detected,
            createdBy: BY,
          })),
          skipDuplicates: true,
        });
        const { holidays: _h, ...rest } = {
          ...state.settings,
          studioTimeZone: 'Asia/Kolkata',
          bookingHistoryPolicy: { lockPast: true },
          proficiencyLevels: ['Beginner', 'Intermediate', 'Advanced', 'Expert'],
        };
        // Upsert: a freshly migrated database already holds the defaults the migration inserts.
        for (const [key, value] of Object.entries(rest))
          await tx.setting.upsert({
            where: { key },
            update: { value: value as object, updatedBy: BY },
            create: { key, value: value as object, updatedBy: BY },
          });
        await tx.meta.upsert({
          where: { key: 'data_version' },
          update: { value: String(Date.now()) },
          create: { key: 'data_version', value: String(Date.now()) },
        });
      },
      { timeout: 60_000 },
    );
    const n = Object.values(state.alloc).reduce((a, l) => a + l.length, 0);
    console.log(
      `Seeded "${dbName}" with synthetic data: ${state.resources.length} resources, ${state.clients.length} clients, ` +
        `${state.projects.length} projects, ${n} booking ranges, ${state.settings.holidays.length} holidays.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
