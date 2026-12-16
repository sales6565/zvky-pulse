import mariadb from 'mariadb';

/**
 * Resets the authentication tables of the disposable E2E database so every run starts before the first
 * administrator exists (bootstrap pending). Refuses any database whose name doesn't end in _test.
 */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  if (!url)
    throw new Error('E2E tests need E2E_DATABASE_URL or TEST_DATABASE_URL (a migrated *_test database).');
  const u = new URL(url);
  const database = decodeURIComponent(u.pathname.slice(1));
  if (!/_test$/.test(database))
    throw new Error(`Refusing to reset "${database}": the name must end in _test.`);
  const conn = await mariadb.createConnection({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database,
  });
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of [
      'sessions',
      'auth_flows',
      'user_permissions',
      'user_project_scopes',
      'user_team_scopes',
      'report_access',
      'user_preferences',
      'activity_log',
      'rate_limits',
    ])
      await conn.query(`DELETE FROM ${t}`);
    await conn.query('UPDATE projects SET producer_user_id = NULL WHERE producer_user_id IS NOT NULL');
    await conn.query('UPDATE project_owners SET user_id = NULL WHERE user_id IS NOT NULL');
    await conn.query('DELETE FROM users');
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    await conn.query(
      "INSERT INTO meta (`key`, `value`) VALUES ('admin_bootstrap', 'pending') ON DUPLICATE KEY UPDATE `value` = 'pending'",
    );
  } finally {
    await conn.end();
  }
}
