/**
 * Executive report (Phase 6; handoff doc 02 "Reports", doc 07 "Executive report access", acceptance test 13).
 *
 * Access is the `report_access` list only (B-05, X10, P-06): a role — Super Administrator included — never opens
 * the report by itself. The list is reloaded with the session on every request, so a revocation applies to the
 * next request. Refusals are audited. The figures come from @pulse/calc `executiveReport`, the same module every
 * planning screen uses, on the same engine matrix. No financial data.
 */
import { addDays, buildMatrix, fmt, type State } from '@pulse/core';
import {
  EXEC_WEEKS,
  executiveReport,
  horizonOf,
  makeCalc,
  type ExecWeeks,
  type ExecutiveReport,
  type StudioState,
} from '@pulse/calc';
import { tableWorkbookBytes, type TableSheet, type TableValue, type TableCell } from '@pulse/xlsx';
import { z } from 'zod';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { auditActor, type Actor } from './common.js';
import { getState } from './state.js';

export const ExecQuery = z
  .object({
    weeks: z.coerce
      .number()
      .int()
      .refine((n) => (EXEC_WEEKS as readonly number[]).includes(n), 'Period must be 4, 6 or 8 weeks.')
      .default(6),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    /** `print`: the print / PDF view; audited as an export. */
    purpose: z.enum(['view', 'print']).optional(),
  })
  .strict();
export type ExecQuery = z.infer<typeof ExecQuery>;

/** How far from today the report date may move (bounded work per request). */
export const EXEC_DATE_RANGE_DAYS = 366;

export interface ReportDeps {
  db: Db;
  now?: () => Date;
}

/** Refuse (and audit) anyone not on the executive report's access list. */
export async function requireExecutive(db: Db, actor: Actor, what: string): Promise<void> {
  if (actor.access.executiveAccess) return;
  await writeAudit(db, {
    actor: auditActor(actor),
    action: 'report.executive',
    outcome: 'denied',
    entityType: 'report',
    entityId: 'executive',
    newValue: { what },
    requestId: actor.requestId,
  }).catch(() => undefined);
  throw new AppError(
    403,
    'REPORT_LOCKED',
    'The executive report is restricted. Only people on its access list can open it.',
  );
}

export async function buildExecutive(
  deps: ReportDeps,
  actor: Actor,
  q: ExecQuery,
): Promise<{ report: ExecutiveReport; generatedAt: string }> {
  await requireExecutive(deps.db, actor, 'view');
  const now = deps.now?.() ?? new Date();
  const state = (await getState(deps.db, actor.access, now)) as unknown as StudioState;
  const date = q.date ?? state.today;
  if (date < addDays(state.today, -EXEC_DATE_RANGE_DAYS) || date > addDays(state.today, EXEC_DATE_RANGE_DAYS))
    throw new AppError(422, 'INVALID', 'The report date must be within a year of today.');
  const M = buildMatrix(state as unknown as State, horizonOf(state, date));
  const c = makeCalc(state, M, date);
  return { report: executiveReport(c, q.weeks as ExecWeeks), generatedAt: now.toISOString() };
}

/** Audit an export (Excel download, or the print / PDF view) of the report. */
/** Who can open the report (names and roles only), for people on the list and administrators. */
export async function executiveAccessList(db: Db, actor: Actor) {
  if (!actor.access.executiveAccess && actor.user.role !== 'admin')
    await requireExecutive(db, actor, 'access-list');
  const rows = await db.reportAccess.findMany({
    include: { user: { select: { id: true, name: true, role: true, status: true, version: true } } },
  });
  return rows
    .map((r) => ({
      id: r.user.id,
      name: r.user.name,
      role: r.user.role,
      status: r.user.status,
      version: r.user.version,
      owner: r.isOwner,
      grantedAt: r.grantedAt.toISOString(),
    }))
    .sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name));
}

export async function auditExecutiveExport(db: Db, actor: Actor, format: 'xlsx' | 'pdf', q: ExecQuery) {
  await writeAudit(db, {
    actor: auditActor(actor),
    action: 'report.executive.export',
    entityType: 'report',
    entityId: 'executive',
    newValue: { format, weeks: q.weeks, date: q.date ?? null },
    requestId: actor.requestId,
  });
}

const d1 = (iso: string | null | undefined, o: Parameters<typeof fmt>[1] = {}) => (iso ? fmt(iso, o) : '');

/** The Excel workbook (prototype exportXlsx sheets, plus the Phase 6 utilisation / workload sheet). */
export function executiveSheets(rep: ExecutiveReport, generatedAt: string): TableSheet[] {
  const n = rep.weeks;
  const when = `${d1(rep.date, { wd: 1, y: 1 })}`;
  const grid: (TableValue | TableCell)[][] = [
    [
      'Resource',
      'Department',
      'Level',
      ...rep.grid.heads.map((h) => `${h.label} (${d1(h.from)}–${d1(h.to)})`),
      'Available from',
    ],
    ...rep.grid.rows.map((x) => [
      x.name,
      x.dept,
      x.level,
      ...x.cells.map((w): TableCell => ({
        v: w.text + (w.sub ? ` (${w.sub})` : '') + (w.mixed ? ' *' : ''),
        fill:
          w.color ??
          (w.cls === 'idle'
            ? '#CC3B33'
            : w.cls === 'training'
              ? '#E58A1F'
              : w.cls === 'leave'
                ? '#CDD1D8'
                : undefined),
        ink: w.color ? w.ink : w.cls === 'idle' || w.cls === 'training' ? '#FFFFFF' : undefined,
      })),
      x.idleNow
        ? { v: 'Now', ink: '#CC3B33', bold: true }
        : x.availableFrom
          ? d1(x.availableFrom, { wd: 1 })
          : '-',
    ]),
    [],
    ['* = part of the week is something else; see Pulse for day detail.'],
  ];
  const s = rep.status;
  return [
    {
      name: 'Snapshot',
      widths: [26, 22],
      rows: [
        [{ v: 'ZVKY Pulse — executive report', bold: true }],
        ['Report date', when],
        ['Period', `Next ${n} weeks: ${d1(rep.period.from)} – ${d1(rep.period.to, { y: 1 })}`],
        ['Generated', generatedAt],
        [],
        ['Total resources (headcount)', s.total],
        ['Resources Booked', s.booked],
        ['Resources Idle', s.idle],
        ['Training', s.training],
        ['Leave', s.leave],
        ['Not booked', s.notBooked],
        [],
        ['Idle now', ...rep.idleNow.map((r) => r.name)],
      ],
    },
    {
      name: `Next ${n} weeks`,
      headerRow: 0,
      widths: [28, 12, 12, ...rep.grid.heads.map(() => 26), 16],
      rows: grid,
    },
    {
      name: 'Capacity by week',
      headerRow: 0,
      widths: [12, 12, 12, 14, 18, 18, 16, 20],
      rows: [
        [
          'Week',
          'From',
          'To',
          'Working days',
          'Resources Booked (avg/day)',
          'Resources Idle (avg/day)',
          'Leave (avg/day)',
          'Not booked (avg/day)',
        ],
        ...rep.capacity.map((w) => [
          w.label,
          w.from,
          w.to,
          w.workingDays,
          w.booked,
          w.idle,
          w.leave,
          w.notBooked,
        ]),
      ],
    },
    {
      name: 'Availability',
      headerRow: 0,
      widths: [28, 34, 14, 14, 14, 22, 12],
      rows: [
        ['Resource', 'Currently on', 'Booking ends', 'Available from', 'Department', 'Skill', 'Level'],
        ...rep.availability.map((x) => [
          x.name,
          x.color ? { v: x.currentlyOn, fill: x.color } : x.currentlyOn,
          x.bookingEnds ?? '',
          x.availableFrom,
          x.dept,
          x.primary,
          x.level,
        ]),
      ],
    },
    {
      name: 'Upcoming leave',
      headerRow: 0,
      widths: [28, 12, 12, 14, 22],
      rows: [
        ['Person', 'From', 'To', 'Working days', 'Type'],
        ...rep.leave.map((x) => [x.name, x.from, x.to, x.halfDay ? 0.5 : x.workingDays, x.type]),
        [],
        [{ v: 'Holidays', bold: true }],
        ...rep.holidays.map((h) => [h.label, h.d]),
      ],
    },
    {
      name: 'Capacity changes',
      headerRow: 0,
      widths: [36, 24, 110],
      rows: [['Item', 'Who', 'Detail'], ...rep.attention.map((x) => [x.title, x.who, x.text])],
    },
    {
      name: 'Utilisation and workload',
      widths: [34, 16, 16, 16],
      rows: [
        [{ v: 'Utilisation (mean of per-person load %, report period from the report date)', bold: true }],
        ['Artists', `${rep.utilisation.artists}%`, `${rep.utilisation.artistCount} people`],
        ['Animators', `${rep.utilisation.animators}%`, `${rep.utilisation.animatorCount} people`],
        [],
        [{ v: 'Person-days', bold: true }, 'This period', 'Previous period'],
        ['From', rep.days.current.from, rep.days.previous.from],
        ['To', rep.days.current.to, rep.days.previous.to],
        ['Working days (calendar)', rep.days.current.workingDays, rep.days.previous.workingDays],
        ['Scheduled person-days', rep.days.current.scheduled, rep.days.previous.scheduled],
        ['Booked (client + internal)', rep.days.current.booked, rep.days.previous.booked],
        ['Idle', rep.days.current.idle, rep.days.previous.idle],
        ['Leave', rep.days.current.leave, rep.days.previous.leave],
        ['Training', rep.days.current.training, rep.days.previous.training],
        ['Not booked', rep.days.current.notBooked, rep.days.previous.notBooked],
        ...(rep.days.previous.partial
          ? [
              [
                'Note',
                'The previous period starts before the loaded booking history; its figures may be incomplete.',
              ],
            ]
          : []),
        [],
        ['Active projects', rep.projects.active],
        ['Clients with people booked today', rep.projects.clientsToday],
        [],
        [{ v: 'Producer', bold: true }, 'Open projects', 'People booked today'],
        ...rep.producers.map((p) => [p.name, p.projects, p.people]),
        [],
        [{ v: 'Lead', bold: true }, 'Open projects', 'People booked today'],
        ...rep.leads.map((p) => [p.name, p.projects, p.people]),
        [],
        [{ v: 'Joining in the period', bold: true }, 'Joining date'],
        ...rep.joining.map((r) => [r.name, r.joining]),
        [],
        [{ v: 'Leaving in the period', bold: true }, 'Exit date'],
        ...rep.leaving.map((r) => [r.name, r.exit]),
      ],
    },
  ];
}

export async function executiveWorkbook(rep: ExecutiveReport, generatedAt: string) {
  const bytes = await tableWorkbookBytes(executiveSheets(rep, generatedAt), {
    title: 'ZVKY Pulse executive report',
  });
  const name = `ZVKY-Pulse-executive-report-${rep.date}-next-${rep.weeks}-weeks.xlsx`;
  return { bytes, name };
}
