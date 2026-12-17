/**
 * Lightweight runtime monitoring for a single-server deployment (Phase 7): periodic structured log lines with
 * memory, event-loop delay and uptime, so an administrator can spot leaks or a blocked process in the host's
 * log viewer without an external monitoring service. Values only — no request data, no personal data.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Logger } from 'pino';

export function startRuntimeMonitor(logger: Logger, intervalMinutes: number): () => void {
  if (intervalMinutes <= 0) return () => undefined;
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  const mb = (n: number) => Math.round(n / 1048576);
  const timer = setInterval(() => {
    const m = process.memoryUsage();
    const stats = {
      rssMb: mb(m.rss),
      heapUsedMb: mb(m.heapUsed),
      heapTotalMb: mb(m.heapTotal),
      externalMb: mb(m.external),
      eventLoopDelayP99Ms: Math.round(loop.percentile(99) / 1e6),
      eventLoopDelayMaxMs: Math.round(loop.max / 1e6),
      uptimeMinutes: Math.round(process.uptime() / 60),
    };
    // Warn when the process looks unhealthy (thresholds are deliberately generous; see TROUBLESHOOTING.md).
    const unhealthy = stats.eventLoopDelayP99Ms > 500 || stats.rssMb > 1024;
    logger[unhealthy ? 'warn' : 'info'](stats, unhealthy ? 'runtime stats (attention)' : 'runtime stats');
    loop.reset();
  }, intervalMinutes * 60_000);
  timer.unref();
  return () => {
    clearInterval(timer);
    loop.disable();
  };
}
