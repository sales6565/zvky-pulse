// Prisma 7 configuration. DATABASE_URL (and optionally MIGRATION_DATABASE_URL for a DDL-capable user,
// SHADOW_DATABASE_URL for `migrate dev`) come from the environment — never from this file.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed/seed.ts' },
  datasource: {
    // `prisma generate` needs no database, so an unset URL is allowed here; migrate commands fail clearly without one.
    url: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || '',
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
