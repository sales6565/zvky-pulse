import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const alias = {
  '@pulse/core': r('./packages/core/src/index.ts'),
  '@pulse/xlsx': r('./packages/xlsx/src/index.ts'),
  '@pulse/shared': r('./packages/shared/src/index.ts'),
  '@pulse/calc': r('./packages/calc/src/index.ts'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            'packages/*/test/**/*.test.ts',
            'apps/server/test/**/*.test.ts',
            'tests/synthetic/**/*.test.ts',
          ],
          exclude: ['apps/server/test/**/*.integration.test.ts'],
        },
      },
      {
        // Real-database tests (TEST_DATABASE_URL). They share one _test database, so files run one at a time.
        resolve: { alias },
        test: {
          name: 'db',
          environment: 'node',
          include: ['apps/server/test/**/*.integration.test.ts'],
          fileParallelism: false,
          testTimeout: 30000,
        },
      },
      {
        // Private, local-only tests against the real handoff data (git-ignored handoff/ folder).
        // Every test here skips itself when the handoff package is not present (e.g. in CI).
        resolve: { alias },
        test: {
          name: 'reference',
          environment: 'node',
          include: ['tests/reference/**/*.test.ts'],
          testTimeout: 120000,
        },
      },
    ],
  },
});
