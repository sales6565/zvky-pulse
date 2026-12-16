/** API envelope types shared by server and web app (see API.md). */
export interface ApiError {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}
export interface HealthResponse {
  status: 'ok';
  version: string;
  uptimeSeconds: number;
}
export interface ReadyResponse {
  status: 'ready' | 'unavailable';
  database: 'ok' | 'not_configured' | 'unreachable' | 'migrations_incomplete';
  migrationsApplied?: number;
}
