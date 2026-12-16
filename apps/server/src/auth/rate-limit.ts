/**
 * Fixed-window rate limiting stored in MariaDB (`rate_limits`), so limits hold across restarts and across
 * worker processes (Passenger may run several). One atomic upsert per request.
 */
import type { Db } from '../db.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function hitRateLimit(
  db: Db,
  key: string,
  max: number,
  windowMinutes: number,
): Promise<RateLimitResult> {
  const k = key.slice(0, 191);
  await db.$executeRaw`
    INSERT INTO rate_limits (\`key\`, count, reset_at)
    VALUES (${k}, 1, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${windowMinutes} MINUTE))
    ON DUPLICATE KEY UPDATE
      count = IF(reset_at <= UTC_TIMESTAMP(3), 1, count + 1),
      reset_at = IF(reset_at <= UTC_TIMESTAMP(3), DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${windowMinutes} MINUTE), reset_at)`;
  const rows = await db.$queryRaw<{ count: number; secs: bigint | number }[]>`
    SELECT count, GREATEST(0, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(3), reset_at)) AS secs
    FROM rate_limits WHERE \`key\` = ${k}`;
  const count = Number(rows[0]?.count ?? 1);
  return {
    allowed: count <= max,
    remaining: Math.max(0, max - count),
    retryAfterSeconds: Number(rows[0]?.secs ?? windowMinutes * 60),
  };
}

export async function purgeRateLimits(db: Db): Promise<void> {
  await db.$executeRaw`DELETE FROM rate_limits WHERE reset_at <= UTC_TIMESTAMP(3)`;
}
