import { describe, expect, it } from 'vitest';
import { assertSeedTarget } from '../../prisma/seed/guard.js';

describe('seed guard (CLAUDE.md rule 9: seeds never touch staging/production)', () => {
  it('accepts local and test databases', () => {
    expect(assertSeedTarget('mysql://u:p@127.0.0.1:3306/pulse_dev', 'development')).toBe('pulse_dev');
    expect(assertSeedTarget('mysql://u:p@127.0.0.1:3306/pulse_test', 'test')).toBe('pulse_test');
    expect(assertSeedTarget('mariadb://u:p@localhost/x_local', undefined)).toBe('x_local');
  });
  it('refuses production environments and non-local database names', () => {
    expect(() => assertSeedTarget('mysql://u:p@h/pulse_dev', 'production')).toThrow(/NODE_ENV/);
    expect(() => assertSeedTarget('mysql://u:p@h/pulse_dev', 'staging')).toThrow(/NODE_ENV/);
    expect(() => assertSeedTarget('mysql://u:p@h/pulse', 'development')).toThrow(/not a local/);
    expect(() => assertSeedTarget('mysql://u:p@h/pulse_prod', 'development')).toThrow(/not a local/);
    expect(() => assertSeedTarget('mysql://u:p@h/pulse_dev_backup', 'development')).toThrow(/not a local/);
    expect(() => assertSeedTarget(undefined, 'development')).toThrow(/not set/);
    expect(() => assertSeedTarget('not a url', 'development')).toThrow(/valid URL/);
  });
});
