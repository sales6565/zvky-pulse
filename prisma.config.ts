// Prisma 7 configuration. DATABASE_URL (and optionally MIGRATION_DATABASE_URL for a DDL-capable user,
// SHADOW_DATABASE_URL for `migrate dev`) come from the environment — never from this file.
import fs from 'node:fs';
import { defineConfig } from 'prisma/config';

// Load a local .env with Node's built-in loader (no dotenv: this file must work on a production-only install,
// where `npm run db:migrate:deploy` runs). Variables already set (hosting control panel) take precedence.
if (fs.existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed/seed.ts' },
  datasource: {
    // `prisma generate` needs no database, so an unset URL is allowed here; migrate commands fail clearly without one.
    url: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || '',
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
