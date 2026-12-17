/**
 * Phase 3 API contracts: resource master, teams, clients, projects and bookings. Shared by the server (which
 * validates every request with these schemas) and the web app. Business rules live on the server; see API.md
 * and DECISIONS (X1–X12, B-01, B-24…B-28, P-11…P-20).
 *
 * Every write carries the version the client last saw (optimistic locking, X12). Booking writes carry the
 * booked person's `allocVersion` (the version of that person's whole booking list).
 */
import { z } from 'zod';
import { hexColor, isoDate, Priority, ProjectStatus, ResourceStatus } from './schemas.js';
import { MIN_REASON_LENGTH } from './permissions.js';

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional();
const entityId = z.string().regex(/^[a-z]-[a-z0-9-]{1,93}$/, 'invalid id');
const version = z.number().int().min(0);
const reason = z.string().trim().max(500).optional();

/** Reasons for overrides and past-date changes must be meaningful (X7, B-27). */
export const isMeaningfulReason = (r: string | null | undefined): boolean =>
  !!r && r.trim().replace(/\s+/g, ' ').length >= MIN_REASON_LENGTH && /[a-z]{3}/i.test(r);

// ---------------------------------------------------------------- resources

const resourceFields = {
  name: z.string().trim().min(1).max(191),
  empId: optText(32),
  /** Ask the server for a temporary ID (TMP-…) when no official ID is known yet (B-24). */
  tempEmpId: z.boolean().optional(),
  dept: optText(64),
  designation: optText(128),
  primary: optText(128),
  secondary: z.array(text(128).min(1)).max(8).default([]),
  software: z.array(text(64).min(1)).max(40).default([]),
  /** Skill or software name → proficiency level (configurable list, P-16). */
  proficiency: z.record(text(128), text(32)).default({}),
  level: optText(64),
  joining: isoDate.optional().or(z.literal('')),
  exit: isoDate.optional().or(z.literal('')),
  status: ResourceStatus.default('Active'),
};

export const ResourceCreate = z
  .strictObject(resourceFields)
  .refine((r) => !r.joining || !r.exit || r.exit >= r.joining, {
    message: 'The exit date is before the joining date.',
    path: ['exit'],
  });
export type ResourceCreate = z.infer<typeof ResourceCreate>;

export const ResourceUpdate = z
  .strictObject({ version, ...resourceFields })
  .refine((r) => !r.joining || !r.exit || r.exit >= r.joining, {
    message: 'The exit date is before the joining date.',
    path: ['exit'],
  });
export type ResourceUpdate = z.infer<typeof ResourceUpdate>;

/** "Mark as left" (P-18): exit date required; the person stays bookable up to and including it (X3). */
export const ResourceLeave = z.strictObject({ version, exit: isoDate });
export const ResourceReactivate = z.strictObject({ version });

// ---------------------------------------------------------------- master lists (Skills & levels)

export const LIST_KEYS = ['software', 'levels', 'departments', 'disciplines', 'proficiencyLevels'] as const;
export type ListKey = (typeof LIST_KEYS)[number];
export const LIST_LABEL: Record<ListKey, string> = {
  software: 'Software skills',
  levels: 'Levels',
  departments: 'Departments',
  disciplines: 'Skills',
  proficiencyLevels: 'Proficiency levels',
};
export const ListChange = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), version, value: text(64).min(1) }),
  z.strictObject({ op: z.literal('rename'), version, value: text(64).min(1), to: text(64).min(1) }),
  z.strictObject({ op: z.literal('remove'), version, value: text(64).min(1) }),
  z.strictObject({ op: z.literal('move'), version, value: text(64).min(1), dir: z.enum(['up', 'down']) }),
]);
export type ListChange = z.infer<typeof ListChange>;

// ---------------------------------------------------------------- clients

/** Reserved status colours (prototype): no client may look like Idle (red) or Training (orange). */
export const RESERVED_COLORS: readonly [string, string][] = [
  ['Idle', '#CC3B33'],
  ['Training', '#E58A1F'],
];
const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16));
/** Perceptual colour distance used by the prototype's client form ("redmean"). */
export function colorDist(a: string, b: string): number {
  const x = rgb(a),
    y = rgb(b);
  const rm = (x[0] + y[0]) / 2;
  return Math.sqrt(
    (2 + rm / 256) * (x[0] - y[0]) ** 2 +
      4 * (x[1] - y[1]) ** 2 +
      (2 + (255 - rm) / 256) * (x[2] - y[2]) ** 2,
  );
}
/** Names of the reserved status colours that `hex` is too close to (prototype threshold 110). */
export const reservedClash = (hex: string): string[] =>
  RESERVED_COLORS.filter(([, h]) => colorDist(h, hex) < 110).map(([n]) => n);

const clientFields = {
  name: z.string().trim().min(1).max(191),
  code: optText(32),
  color: hexColor,
  notes: z.string().max(5000).optional(),
};
export const ClientCreate = z.strictObject(clientFields);
export const ClientUpdate = z.strictObject({ version, ...clientFields });
export const VersionOnly = z.strictObject({ version });
export type ClientCreate = z.infer<typeof ClientCreate>;
export type ClientUpdate = z.infer<typeof ClientUpdate>;

// ---------------------------------------------------------------- projects

export const OwnerInput = z.strictObject({
  name: z.string().trim().min(1).max(191),
  /** Optional link to a Pulse login: gives that user this project in their scope. */
  userId: z.number().int().positive().nullable().optional(),
});
const projectFields = {
  name: z.string().trim().min(1).max(191),
  clientId: entityId,
  producer: optText(191),
  producerUserId: z.number().int().positive().nullable().optional(),
  coProducers: z.array(OwnerInput).max(20).default([]),
  leads: z
    .array(OwnerInput.extend({ discipline: z.enum(['', 'Static Art', 'Animation']) }))
    .max(40)
    .default([]),
  start: isoDate.optional().or(z.literal('')),
  end: isoDate.optional().or(z.literal('')),
  status: ProjectStatus.default('Active'),
  priority: Priority.default('Normal'),
  headcount: z.number().int().min(0).max(500).nullable().optional(),
  notes: z.string().max(5000).optional(),
};
const datesOk = (p: { start?: string; end?: string }) => !p.start || !p.end || p.end >= p.start;
export const ProjectCreate = z
  .strictObject(projectFields)
  .refine(datesOk, { message: 'The end date is before the start date.', path: ['end'] });
export const ProjectUpdate = z
  .strictObject({ version, ...projectFields })
  .refine(datesOk, { message: 'The end date is before the start date.', path: ['end'] });
export type ProjectCreate = z.infer<typeof ProjectCreate>;
export type ProjectUpdate = z.infer<typeof ProjectUpdate>;
/** Projects that accept new bookings: not Closed/Completed and not archived (X2). */
export const OPEN_PROJECT_STATUSES = ['Active', 'Starting soon', 'On hold'] as const;

// ---------------------------------------------------------------- bookings

/**
 * Booking kinds offered in Pulse. "client" (client-level, no project) exists only for historical MIS bookings:
 * it can be kept when editing such a booking but never chosen for a new one (B-01).
 */
export const BookingKind = z.enum(['project', 'client', 'internal', 'training', 'idle']);
export type BookingKind = z.infer<typeof BookingKind>;

/** How to resolve a conflict: replace the clashing bookings, or keep both (an authorised override, X7). */
export const ConflictMode = z.enum(['replace', 'double']);
export type ConflictMode = z.infer<typeof ConflictMode>;

/** Common confirmation fields. Without them the server answers 409 NEEDS_CONFIRMATION with the details. */
const confirmFields = {
  mode: ConflictMode.optional(),
  /** Explicit confirmation of the changes the server listed (conflicts, replaced work, past dates). */
  confirm: z.boolean().optional(),
  /** Mandatory for overrides and past-date changes (≥ 10 characters, X7 / B-27). */
  reason,
  /** Compute and return the plan without saving anything. */
  dryRun: z.boolean().optional(),
};
const what = {
  kind: BookingKind,
  projectId: entityId.optional(),
  clientId: entityId.optional(),
  label: optText(191),
  s: isoDate,
  e: isoDate,
  pct: z.number().int().min(1).max(100).default(100),
  note: optText(500),
};
const whatOk = (b: { s: string; e: string }) => b.e >= b.s;
const versionRef = z.strictObject({ id: entityId, allocVersion: version });

export const BookingCreate = z
  .strictObject({
    ...what,
    resources: z.array(versionRef).min(1).max(200),
    /** Book only the people without a conflict and skip the others. */
    skipConflicted: z.boolean().optional(),
    ...confirmFields,
  })
  .refine(whatOk, { message: 'The end date is before the start date.', path: ['e'] });
export type BookingCreate = z.infer<typeof BookingCreate>;

export const BookingUpdate = z
  .strictObject({ ...what, resourceId: entityId, allocVersion: version, ...confirmFields })
  .refine(whatOk, { message: 'The end date is before the start date.', path: ['e'] });
export type BookingUpdate = z.infer<typeof BookingUpdate>;

export const BookingCancel = z.strictObject({
  resourceId: entityId,
  allocVersion: version,
  confirm: z.boolean().optional(),
  reason,
  dryRun: z.boolean().optional(),
});
export type BookingCancel = z.infer<typeof BookingCancel>;

/** Move a booking (or the part between s and e) to another person. */
export const BookingReassign = z
  .strictObject({
    resourceId: entityId,
    allocVersion: version,
    toResourceId: entityId,
    toAllocVersion: version,
    s: isoDate.optional(),
    e: isoDate.optional(),
    ...confirmFields,
  })
  .refine((b) => !b.s || !b.e || b.e >= b.s, {
    message: 'The end date is before the start date.',
    path: ['e'],
  });
export type BookingReassign = z.infer<typeof BookingReassign>;

/** "Assign to project" for a historical client-level booking (B-01, P-11). Only the chosen dates are mapped. */
export const BookingMap = z
  .strictObject({
    resourceId: entityId,
    allocVersion: version,
    projectId: entityId,
    s: isoDate,
    e: isoDate,
    confirm: z.boolean().optional(),
    reason,
    dryRun: z.boolean().optional(),
  })
  .refine(whatOk, { message: 'The end date is before the start date.', path: ['e'] });
export type BookingMap = z.infer<typeof BookingMap>;

/** "Set this day to" Training or Idle (X6). Leave has its own form (Phase 4). */
export const DayStatus = z.strictObject({
  allocVersion: version,
  date: isoDate,
  status: z.enum(['training', 'idle']),
  confirm: z.boolean().optional(),
  reason,
  dryRun: z.boolean().optional(),
});
export type DayStatus = z.infer<typeof DayStatus>;

// ---------------------------------------------------------------- leave and holidays (Phase 4)

const leaveFields = {
  s: isoDate,
  e: isoDate,
  /** One of the configurable leave types (settings.leaveTypes). */
  type: z.string().trim().min(1).max(64),
  note: optText(500),
  confirm: z.boolean().optional(),
  /** Mandatory when dates before today change (B-27). */
  reason,
  dryRun: z.boolean().optional(),
};

/** Leave sits on top of bookings (engine mode "plain"): it never removes a booking (doc 04 §7). */
export const LeaveCreate = z
  .strictObject({ resourceId: entityId, allocVersion: version, ...leaveFields })
  .refine(whatOk, { message: 'The end date is before the start date.', path: ['e'] });
export type LeaveCreate = z.infer<typeof LeaveCreate>;

export const LeaveUpdate = z
  .strictObject({ resourceId: entityId, allocVersion: version, ...leaveFields })
  .refine(whatOk, { message: 'The end date is before the start date.', path: ['e'] });
export type LeaveUpdate = z.infer<typeof LeaveUpdate>;

export const LeaveCancel = BookingCancel;
export type LeaveCancel = BookingCancel;

const holidayLabel = z.string().trim().min(1).max(191);
export const HolidayCreate = z.strictObject({ d: isoDate, label: holidayLabel, reason });
export type HolidayCreate = z.infer<typeof HolidayCreate>;
export const HolidayUpdate = z.strictObject({ version, d: isoDate, label: holidayLabel, reason });
export type HolidayUpdate = z.infer<typeof HolidayUpdate>;
export const HolidayDelete = z.strictObject({ version, reason });
export type HolidayDelete = z.infer<typeof HolidayDelete>;

// ---------------------------------------------------------------- responses

/** A booking range as the API returns it (engine field names, plus override details). */
export interface BookingRange {
  id: string;
  s: string;
  e: string;
  t: 'client' | 'internal' | 'training' | 'leave' | 'idle';
  c?: string;
  p?: string | null;
  auto?: boolean;
  /** Project provenance (P-45): manual = chosen/confirmed by a person, carried = carried forward by an import from a confirmed mapping, review = set but unconfirmed. */
  mp?: 'manual' | 'carried' | 'review';
  l?: string;
  lt?: string;
  note?: string;
  pct?: number;
  src?: string;
  ovBy?: string;
  ovAt?: string;
  ovReason?: string;
}

/** Why a booking write needs the user's confirmation (409 NEEDS_CONFIRMATION, `details`). */
export interface BookingPlanPerson {
  resourceId: string;
  name: string;
  /** Existing bookings that clash with the proposal (engine findConflicts). */
  conflicts: BookingRange[];
  /** Existing bookings that would be removed or shortened (idle excluded: idle always yields). */
  changed: BookingRange[];
  /** Resulting bookings that are new or different. */
  result: BookingRange[];
  /** Earliest date that changes, or null when nothing changes. */
  firstChangedDay: string | null;
  /** Bookings that stay unchanged but are covered by new leave (shown so capacity impact is clear). */
  kept?: BookingRange[];
  /** True when a date before today (studio time zone) changes (B-27). */
  past: boolean;
  /** Set when this person is skipped (skipConflicted). */
  skipped?: boolean;
}
export interface BookingPlan {
  today: string;
  people: BookingPlanPerson[];
  /** What the user must confirm or supply before the write can be saved. */
  needs: {
    conflictChoice: boolean;
    confirm: boolean;
    reason: boolean;
    /** Allowed choices for the conflict. "double" only for work bookings and only with the override permission. */
    modes: ConflictMode[];
  };
  /** Human-readable explanation of each requirement. */
  messages: string[];
}
