/**
 * Seeds run ONLY against local or test databases (CLAUDE.md rule 9). Both checks must pass:
 *  - NODE_ENV is development or test (or unset), never production/staging;
 *  - the database name ends in _dev, _test or _local.
 */
export function assertSeedTarget(databaseUrl: string | undefined, nodeEnv: string | undefined): string {
  if (!databaseUrl) throw new Error('Seed refused: DATABASE_URL is not set.');
  const env = nodeEnv ?? 'development';
  if (env !== 'development' && env !== 'test') throw new Error(`Seed refused: NODE_ENV is "${env}".`);
  let name: string;
  try {
    name = new URL(databaseUrl).pathname.replace(/^\//, '');
  } catch {
    throw new Error('Seed refused: DATABASE_URL is not a valid URL.');
  }
  if (!/_(dev|test|local)$/i.test(name)) {
    throw new Error(
      `Seed refused: database "${name}" is not a local/test database (name must end in _dev, _test or _local).`,
    );
  }
  return name;
}
