import { describe, expect, it } from 'vitest';
import { loadConfig, oidcIssuer } from '../src/config.js';
import { checkClaims, LoginError } from '../src/auth/oidc.js';
import { createMockIdp } from '../src/auth/mock-idp.js';
import { safeReturnTo } from '../src/routes/auth.js';
import { sanitize } from '../src/services/audit.js';

const prod = {
  NODE_ENV: 'production',
  APP_BASE_URL: 'https://pulse.example.test',
  DATABASE_URL: 'mysql://u:p@localhost/pulse',
  SESSION_SECRET: 'x'.repeat(40),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_ALLOWED_DOMAINS: 'example.test',
};

describe('mock identity provider can never run in production', () => {
  it('configuration refuses AUTH_MOCK_ENABLED in production', () => {
    expect(() => loadConfig({ ...prod, AUTH_MOCK_ENABLED: 'true' })).toThrow(/AUTH_MOCK_ENABLED/);
  });
  it('production uses Google as issuer and refuses any other', () => {
    expect(oidcIssuer(loadConfig(prod))).toBe('https://accounts.google.com');
    expect(() => loadConfig({ ...prod, OIDC_ISSUER: 'http://localhost:9999' })).toThrow(/OIDC_ISSUER/);
  });
  it('the mock factory itself throws in production', () => {
    expect(() =>
      createMockIdp({ issuer: 'http://x', clientId: 'a', clientSecret: 'b', nodeEnv: 'production' }),
    ).toThrow();
  });
  it('production requires Google credentials and an allowed-domain list (no hard-coded domains)', () => {
    expect(() => loadConfig({ ...prod, GOOGLE_ALLOWED_DOMAINS: '' })).toThrow(/GOOGLE_ALLOWED_DOMAINS/);
    expect(() => loadConfig({ ...prod, GOOGLE_CLIENT_SECRET: '' })).toThrow(/GOOGLE_CLIENT_SECRET/);
    expect(() => loadConfig({ ...prod, GOOGLE_ALLOWED_DOMAINS: 'not a domain' })).toThrow(
      /GOOGLE_ALLOWED_DOMAINS/,
    );
  });
  it('development uses the in-app mock only when enabled', () => {
    expect(oidcIssuer(loadConfig({ NODE_ENV: 'development', AUTH_MOCK_ENABLED: 'true' }))).toBe(
      'http://localhost:3000/__mock-idp',
    );
    expect(oidcIssuer(loadConfig({ NODE_ENV: 'development' }))).toBe('https://accounts.google.com');
  });
});

describe('ID token claim rules', () => {
  const base = {
    sub: '123',
    email: 'A.Person@Example.test',
    email_verified: true,
    hd: 'example.test',
    name: 'A Person',
  };
  const reason = (c: Record<string, unknown>) => {
    try {
      checkClaims(c, ['example.test']);
      return 'ok';
    } catch (e) {
      return (e as LoginError).reason;
    }
  };
  it('accepts a verified identity from an approved Workspace domain (e-mail lower-cased)', () => {
    expect(checkClaims(base, ['example.test'])).toEqual({
      sub: '123',
      email: 'a.person@example.test',
      name: 'A Person',
      hd: 'example.test',
    });
  });
  it('rejects unverified, wrong-domain, consumer and incomplete identities', () => {
    expect(reason({ ...base, email_verified: false })).toBe('unverified');
    expect(reason({ ...base, email_verified: 'true' })).toBe('unverified');
    expect(reason({ ...base, hd: 'other.test' })).toBe('domain');
    expect(reason({ ...base, hd: undefined })).toBe('domain');
    expect(reason({ ...base, email: 'a@other.test' })).toBe('domain');
    expect(reason({ ...base, sub: '' })).toBe('invalid_response');
    expect(reason({ ...base, email: undefined })).toBe('invalid_response');
  });
});

describe('helpers', () => {
  it('safeReturnTo allows only same-site, non-API paths', () => {
    expect(safeReturnTo('/bookings?d=2026-12-08')).toBe('/bookings?d=2026-12-08');
    for (const bad of [
      'https://evil.test',
      '//evil.test',
      '/\\evil',
      '/api/me',
      'bookings',
      '/x\r\nSet-Cookie: a=b',
      42,
    ])
      expect(safeReturnTo(bad)).toBe('/dashboard');
  });
  it('audit sanitiser drops secret-looking keys and truncates', () => {
    expect(
      sanitize({ role: 'lead', csrfToken: 'x', sessionId: 'y', password: 'z', nested: { secret: 1, ok: 2 } }),
    ).toBe('{"role":"lead","nested":{"ok":2}}');
    expect(sanitize('a'.repeat(5000))!.length).toBe(4000);
    expect(sanitize(undefined)).toBeNull();
  });
});
