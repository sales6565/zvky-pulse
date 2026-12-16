import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api';

type State = { kind: 'checking' } | { kind: 'ok'; version: string } | { kind: 'down' };

/** Small server-status note at the foot of the nav (replaces the prototype's connection note). */
export function HealthBadge() {
  const [s, setS] = useState<State>({ kind: 'checking' });
  useEffect(() => {
    const ac = new AbortController();
    getHealth(ac.signal)
      .then((h) => setS({ kind: 'ok', version: h.version }))
      .catch(() => !ac.signal.aborted && setS({ kind: 'down' }));
    return () => ac.abort();
  }, []);
  const text =
    s.kind === 'ok'
      ? `Server online · v${s.version}`
      : s.kind === 'down'
        ? 'Server unreachable'
        : 'Checking server…';
  return (
    <div
      className={`note tiny${s.kind === 'down' ? ' warn' : ''}`}
      style={{ margin: 'auto 4px 0' }}
      role="status"
      data-testid="health"
    >
      {text}
    </div>
  );
}
