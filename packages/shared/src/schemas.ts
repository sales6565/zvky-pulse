/**
 * zod schemas for the confirmed entities, mirroring the prototype data model (handoff doc 03) and the MariaDB
 * schema (DATABASE.md). Used to validate API input from Phase 2 on. Unknown keys are rejected (`strict`).
 * Deliberately no fields for personal contact details, salaries, rates or cost.
 */
import { z } from 'zod';

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), 'invalid date');
export const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'expected #RRGGBB');
const name = z.string().trim().min(1).max(191);
const shortText = z.string().trim().max(191);
const id = z.string().regex(/^[a-z]-[a-z0-9-]{1,93}$/, 'invalid id');

export const RangeType = z.enum(['client', 'internal', 'training', 'leave', 'idle']);
export const ResourceStatus = z.enum(['Active', 'Upcoming', 'Inactive']);
export const ProjectStatus = z.enum(['Active', 'Starting soon', 'On hold', 'Completed', 'Closed']);
export const Priority = z.enum(['High', 'Normal', 'Low']);
export const Discipline = z.enum(['', 'Static Art', 'Animation']);

export const ResourceInput = z.strictObject({
  name,
  empId: z.string().trim().max(32).optional(),
  dept: shortText.optional(),
  primary: z.string().trim().max(128).optional(),
  secondary: z.array(shortText).max(8).default([]),
  software: z.array(shortText).max(40).default([]),
  level: shortText.optional(),
  designation: z.string().trim().max(128).optional(),
  joining: isoDate.optional(),
  exit: isoDate.optional(),
  status: ResourceStatus.default('Active'),
});

export const ClientInput = z.strictObject({
  name,
  code: z.string().trim().max(32).optional(),
  color: hexColor,
  notes: z.string().max(5000).optional(),
});

export const ProjectInput = z.strictObject({
  name,
  clientId: id,
  producer: shortText.optional(),
  coProducers: z.array(shortText).max(20).default([]),
  leads: z
    .array(z.strictObject({ name, discipline: Discipline }))
    .max(40)
    .default([]),
  start: isoDate.optional(),
  end: isoDate.optional(),
  status: ProjectStatus.default('Active'),
  priority: Priority.default('Normal'),
  headcount: z.number().int().min(0).max(500).nullable().optional(),
  color: hexColor.optional(),
  notes: z.string().max(5000).optional(),
});

/** A booking range proposal (s/e inclusive). Business rules (conflicts, overrides) are applied by the server. */
export const RangeInput = z
  .strictObject({
    s: isoDate,
    e: isoDate,
    t: RangeType,
    c: id.optional(),
    p: id.optional(),
    l: z.string().trim().max(191).optional(),
    lt: z.string().trim().max(64).optional(),
    note: z.string().max(500).optional(),
    pct: z.number().int().min(1).max(100).default(100),
  })
  .refine((r) => r.e >= r.s, { message: 'end date must not be before start date', path: ['e'] })
  .refine((r) => r.t !== 'client' || !!r.c || !!r.p, {
    message: 'client bookings need a client or project',
    path: ['c'],
  });

export const HolidayInput = z.strictObject({ d: isoDate, label: name });

export type ResourceInput = z.infer<typeof ResourceInput>;
export type ClientInput = z.infer<typeof ClientInput>;
export type ProjectInput = z.infer<typeof ProjectInput>;
export type RangeInput = z.infer<typeof RangeInput>;
export type HolidayInput = z.infer<typeof HolidayInput>;
