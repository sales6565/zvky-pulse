import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The SPA is built to apps/web/dist and served by the Express server in production (single Node app).
// In development Vite proxies /api to the server on PORT (default 3000).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@pulse/core': src('../../packages/core/src/index.ts'),
      '@pulse/shared': src('../../packages/shared/src/index.ts'),
      '@pulse/calc': src('../../packages/calc/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // /__mock-idp is the development-only mock sign-in provider (AUTH_MOCK_ENABLED); harmless when absent.
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.PORT ?? 3000}`, changeOrigin: false },
      '/__mock-idp': { target: `http://127.0.0.1:${process.env.PORT ?? 3000}`, changeOrigin: false },
    },
  },
  build: { outDir: 'dist', sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
});
