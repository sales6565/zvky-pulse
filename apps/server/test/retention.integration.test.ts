/**
 * Phase 7 data retention (B-19, provisional): dry run reports counts and deletes nothing; --apply needs an
 * operator; the audit log, import history and snapshots stay until the policy is approved; protected rows (two
 * newest snapshots, imports they point to, pending previews) and planning history are never touched; every
 * applied run is audited. Real MariaDB; only rows created here (marked "t7ret") are aged.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { createDb } from '../src/db.js';
import { RETENTION_DEFAULTS, retentionPolicy, runRetention } from '../src/services/retention.js';
import { backupPlanning, restorePlanning, wipePlanning } from './support/planning-tables.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const NOW = new Date('2030-01-15T00:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const day = (iso: string) => new Date(iso + 'T00:00:00Z');

describe('retention policy configuration', () => {
  it('uses the provisional defaults, not approved', () => {
    const p = retentionPolicy({});
    expect(p).toMatchObject({ ...RETENTION_DEFAULTS, approved: false });
    expect(p.auditOperationalDays).toBe(730);
    expect(p.auditSecurityDays).toBe(365);
  });
  it('accepts overrides within safe bounds and refuses dangerous values', () => {
    expect(retentionPolicy({ RETENTION_AUDIT_SECURITY_DAYS: '400' }).auditSecurityDays).toBe(400);
    expect(() => retentionPolicy({ RETENTION_AUDIT_OPERATIONAL_DAYS: '0' })).toThrow(/between 180/);
    expect(() => retentionPolicy({ RETENTION_SNAPSHOT_DAYS: 'abc' })).toThrow();
    expect(retentionPolicy({ RETENTION_POLICY_APPROVED: 'yes' }).approved).toBe(false);
    expect(retentionPolicy({ RETENTION_POLICY_APPROVED: 'true' }).approved).toBe(true);
  });
});

describe.skipIf(!TEST_DB)('retention clean-up (MariaDB)', () => {
  let db: Db;
  beforeAll(async () => {
    db = createDb(TEST_DB!);
    await backupPlanning(db);
  });
  afterAll(async () => {
    if (db) {
      await db.activityLog.deleteMany({
        where: { OR: [{ target: 't7ret' }, { action: 'retention.cleanup' }] },
      });
      await restorePlanning(db);
    }
    await db?.$disconnect();
  });

  beforeEach(async () => {
    await wipePlanning(db);
    await db.activityLog.deleteMany({
      where: { OR: [{ target: 't7ret' }, { action: 'retention.cleanup' }] },
    });
    // Planning history that must survive any run.
    await db.client.create({ data: { id: 'c-t7ret', name: 'T7R Client A', color: '#3E5BD8' } });
    await db.resource.create({
      data: {
        id: 'r-t7ret',
        name: 'T7R Person',
        aliases: [],
        secondary: [],
        software: [],
        proficiency: {},
        edited: {},
      },
    });
    await db.allocation.create({
      data: {
        id: 'a-t7ret',
        resourceId: 'r-t7ret',
        s: day('2020-01-06'),
        e: day('2020-01-10'),
        t: 'internal',
        seq: 0,
      },
    });
    const log = (action: string, at: Date) =>
      db.activityLog.create({ data: { action, at, byName: 'system', target: 't7ret' } });
    await log('booking.create', ago(800)); // operational, expired
    await log('booking.create', ago(100)); // operational, kept
    await log('auth.login', ago(400)); // security, expired
    await log('access.denied', ago(400)); // security, expired
    await log('auth.login', ago(30)); // security, kept
    const imp = (createdAt: Date, status: 'applied' | 'previewed' = 'applied') =>
      db.import.create({ data: { createdAt, status, expiresAt: ago(799) } });
    const old1 = await imp(ago(900));
    const old2 = await imp(ago(850));
    const old3 = await imp(ago(800));
    await imp(ago(800), 'previewed'); // abandoned preview: payload cleared, row kept
    await db.snapshot.create({
      data: { id: day('2027-06-07'), importId: old1.id, data: {}, createdAt: ago(900) },
    });
    await db.snapshot.create({
      data: { id: day('2027-06-14'), importId: old2.id, data: {}, createdAt: ago(850) },
    });
    await db.snapshot.create({
      data: { id: day('2027-06-21'), importId: old3.id, data: {}, createdAt: ago(800) },
    });
  });

  const counts = (rows: Awaited<ReturnType<typeof runRetention>>) =>
    Object.fromEntries(rows.map((r) => [r.category.split(' (')[0], [r.count, r.outcome]]));

  it('dry run reports what has expired and deletes nothing', async () => {
    const before = await db.activityLog.count({ where: { target: 't7ret' } });
    const rows = await runRetention(db, { apply: false, now: NOW, policy: retentionPolicy({}) });
    const c = counts(rows);
    expect(c['Activity log — operational']![0]).toBeGreaterThanOrEqual(1);
    expect(c['Activity log — security and sign-in']![0]).toBeGreaterThanOrEqual(2);
    // Three old snapshots, the two newest protected → one goes; with it its import. The imports of the two
    // kept snapshots and the abandoned (still "previewed") import are not counted.
    expect(c['MIS comparison snapshots']).toEqual([1, 'reported']);
    expect(c['MIS import history']).toEqual([1, 'reported']);
    expect(await db.activityLog.count({ where: { target: 't7ret' } })).toBe(before);
    expect(await db.activityLog.count({ where: { action: 'retention.cleanup' } })).toBe(0);
  });

  it('apply needs an operator; without approval the audit log, imports and snapshots are kept', async () => {
    await expect(runRetention(db, { apply: true, now: NOW })).rejects.toThrow(/operator/);
    const rows = await runRetention(db, {
      apply: true,
      operator: 'Synthetic Operator',
      now: NOW,
      policy: retentionPolicy({}),
    });
    for (const r of rows.filter((x) => x.needsApproval))
      expect(r.outcome).toBe('blocked: policy not approved');
    expect(await db.activityLog.count({ where: { target: 't7ret' } })).toBe(5);
    expect(await db.snapshot.count()).toBe(3);
    expect(await db.import.count()).toBe(4);
    // The abandoned preview was cleared (always allowed) but its history row stays.
    expect(await db.import.count({ where: { status: 'discarded' } })).toBe(1);
    const audit = await db.activityLog.findFirstOrThrow({ where: { action: 'retention.cleanup' } });
    expect(audit.byName).toMatch(/Synthetic Operator/);
    expect(JSON.parse(audit.newValue!).approved).toBe(false);
  });

  it('once approved, removes only expired rows and keeps protected and planning data', async () => {
    const rows = await runRetention(db, {
      apply: true,
      operator: 'Synthetic Operator',
      now: NOW,
      policy: retentionPolicy({ RETENTION_POLICY_APPROVED: 'true' }),
    });
    expect(rows.every((r) => r.outcome === 'deleted')).toBe(true);
    const left = (await db.activityLog.findMany({ where: { target: 't7ret' }, orderBy: { at: 'asc' } })).map(
      (r) => r.action,
    );
    expect(left).toEqual(['booking.create', 'auth.login']);
    // Two newest snapshots kept, with their imports; the oldest snapshot and its import removed.
    expect(
      (await db.snapshot.findMany({ orderBy: { id: 'asc' } })).map((s) => s.id.toISOString().slice(0, 10)),
    ).toEqual(['2027-06-14', '2027-06-21']);
    expect(await db.import.count({ where: { status: 'applied' } })).toBe(2);
    // Planning history untouched.
    expect(await db.allocation.count({ where: { id: 'a-t7ret' } })).toBe(1);
    expect(await db.resource.count({ where: { id: 'r-t7ret' } })).toBe(1);
    expect(await db.client.count({ where: { id: 'c-t7ret' } })).toBe(1);
    expect(await db.activityLog.count({ where: { action: 'retention.cleanup' } })).toBe(1);
  });
});
