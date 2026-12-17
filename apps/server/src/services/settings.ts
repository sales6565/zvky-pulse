/**
 * Organisation settings (Phase 6, `settings.manage`, Super Administrators only by default). Only operational
 * settings are editable here; calculation rules stay fixed (owner: "no unrestricted editing of core calculation
 * formulas"): the working week, idle / ending-soon thresholds and status colours are shown read-only.
 * Every change: validated, permission-checked, version-checked (optimistic lock on settings.version), audited in
 * the same transaction, and bumps the data version so every screen reloads. Secrets never live in settings.
 */
import { z } from 'zod';
import { defaultSettings } from '@pulse/core';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { writeAudit } from './audit.js';
import { auditActor, bumpDataVersion, inTx, invalid, stale, type Actor } from './common.js';
import { DEFAULT_HISTORY_DAYS } from './state.js';

const validTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Editable organisation settings: key → schema and default. */
export const ORG_SETTINGS = {
  studioTimeZone: {
    schema: z
      .string()
      .min(3)
      .max(64)
      .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/)
      .refine(validTimeZone, 'Unknown time zone.'),
    fallback: 'Asia/Kolkata' as unknown,
    label: 'Studio time zone',
  },
  bookingHistoryPolicy: {
    schema: z.strictObject({ lockPast: z.boolean() }),
    fallback: { lockPast: true } as unknown,
    label: 'Historical editing policy',
  },
  stateHistoryDays: {
    schema: z.number().int().min(90).max(3650),
    fallback: DEFAULT_HISTORY_DAYS as unknown,
    label: 'Booking history loaded by the planning screens (days)',
  },
  misPreviewHours: {
    schema: z.number().int().min(1).max(168),
    fallback: 24 as unknown,
    label: 'MIS import previews expire after (hours)',
  },
} as const;
export type OrgSettingKey = keyof typeof ORG_SETTINGS;
const isKey = (k: string): k is OrgSettingKey => Object.hasOwn(ORG_SETTINGS, k);

/** Read-only calculation settings, shown for reference (changing them needs an owner decision). */
const FIXED = ['workDays', 'longIdleDays', 'endingSoonDays'] as const;

export async function getOrgSettings(db: Db) {
  const rows = await db.setting.findMany({
    where: { key: { in: [...Object.keys(ORG_SETTINGS), ...FIXED] } },
  });
  const by = new Map(rows.map((r) => [r.key, r]));
  const d = defaultSettings() as unknown as Record<string, unknown>;
  return {
    editable: (Object.keys(ORG_SETTINGS) as OrgSettingKey[]).map((key) => {
      const r = by.get(key);
      return {
        key,
        label: ORG_SETTINGS[key].label,
        value: r ? r.value : ORG_SETTINGS[key].fallback,
        version: r?.version ?? 0,
        updatedAt: r?.updatedAt.toISOString() ?? null,
        updatedBy: r?.updatedBy ?? null,
      };
    }),
    fixed: FIXED.map((key) => ({ key, value: by.get(key)?.value ?? d[key] })),
  };
}

/** Refuse (and audit) a settings change by someone without settings.manage — checked before any validation. */
export async function assertCanManageSettings(db: Db, actor: Actor, key: string): Promise<void> {
  if (!actor.access.permissions.has('settings.manage')) {
    await writeAudit(db, {
      actor: auditActor(actor),
      action: 'setting.update',
      outcome: 'denied',
      entityType: 'setting',
      entityId: key.slice(0, 64),
      requestId: actor.requestId,
    }).catch(() => undefined);
    throw new AppError(403, 'FORBIDDEN', 'You don’t have permission to change application settings.');
  }
}

export async function updateOrgSetting(
  db: Db,
  actor: Actor,
  key: string,
  input: { version: number; value: unknown },
) {
  await assertCanManageSettings(db, actor, key);
  if (!isKey(key)) throw new AppError(404, 'NOT_FOUND', 'That setting cannot be changed here.');
  const parsed = ORG_SETTINGS[key].schema.safeParse(input.value);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? 'The value is not valid.');
  const value = parsed.data as Prisma.InputJsonValue;
  // A setting never changed before has no row, and FOR UPDATE on a missing row locks nothing: two first-time
  // saves with version 0 would both succeed (last save wins, X12). Make sure the row exists first, holding the
  // default value at version 0 (equivalent to "no row"), in its own statement so the lock below always has a row.
  await db.setting.createMany({
    data: [{ key, value: ORG_SETTINGS[key].fallback as Prisma.InputJsonValue, version: 0 }],
    skipDuplicates: true,
  });
  return inTx(db, async (tx) => {
    const [row] = await tx.$queryRaw<{ version: number }[]>`
      SELECT version FROM settings WHERE \`key\` = ${key} FOR UPDATE`;
    const current = row ? Number(row.version) : 0;
    if (current !== input.version) throw stale('This setting', current);
    const old = row ? await tx.setting.findUnique({ where: { key } }) : null;
    const before = old ? old.value : ORG_SETTINGS[key].fallback;
    const saved = await tx.setting.upsert({
      where: { key },
      update: { value, version: { increment: 1 }, updatedBy: actor.user.name },
      create: { key, value, version: 1, updatedBy: actor.user.name },
    });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'setting.update',
      entityType: 'setting',
      entityId: key,
      target: ORG_SETTINGS[key].label,
      oldValue: { value: before },
      newValue: { value },
      requestId: actor.requestId,
    });
    await bumpDataVersion(tx);
    return { key, value: saved.value, version: saved.version };
  });
}
