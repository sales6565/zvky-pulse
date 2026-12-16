/**
 * MOCK OpenID Connect identity provider — local development and automated tests ONLY.
 *
 * Safety: config.ts refuses AUTH_MOCK_ENABLED in production, app.ts never mounts this router when
 * NODE_ENV=production, and createMockIdp() itself throws in production. It implements just enough of OIDC
 * (discovery, JWKS, authorize with PKCE S256, token) for the real `openid-client` flow to run unchanged, with real
 * RS256-signed ID tokens. The `tamper` option deliberately produces invalid responses so tests can prove they are
 * rejected. It holds no real identities: you type any test identity into its form.
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import express, { Router } from 'express';

export const TAMPER = ['none', 'aud', 'iss', 'exp', 'nonce', 'signature', 'state', 'no_id_token'] as const;
export type Tamper = (typeof TAMPER)[number];

export interface MockIdentity {
  email: string;
  name?: string;
  sub?: string;
  hd?: string | null;
  emailVerified?: boolean;
  tamper?: Tamper;
}

interface PendingCode {
  clientId: string;
  redirectUri: string;
  nonce: string;
  challenge: string;
  identity: MockIdentity;
  expires: number;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function createMockIdp(opts: {
  issuer: string;
  clientId: string;
  clientSecret: string;
  nodeEnv: string;
}): Router {
  if (opts.nodeEnv === 'production') throw new Error('The mock identity provider cannot run in production.');
  const kid = 'mock-' + randomBytes(4).toString('hex');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rogue = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const codes = new Map<string, PendingCode>();
  const issuer = opts.issuer.replace(/\/$/, '');

  const jwt = (payload: Record<string, unknown>, key: KeyObject) => {
    const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
    const body = b64url(JSON.stringify(payload));
    return `${head}.${body}.${b64url(sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key))}`;
  };

  const r = Router();
  r.use(express.urlencoded({ extended: false, limit: '10kb' }));

  r.get('/.well-known/openid-configuration', (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'email', 'profile'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      code_challenge_methods_supported: ['S256'],
      claims_supported: ['sub', 'email', 'email_verified', 'name', 'hd', 'nonce'],
    });
  });

  r.get('/jwks', (_req, res) => {
    res.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] });
  });

  r.get('/style.css', (_req, res) => {
    res
      .type('text/css')
      .send(
        'body{font:15px system-ui,sans-serif;background:#EDEFF2;color:#1C2230;margin:0;display:grid;place-items:center;min-height:100vh}' +
          'form{background:#fff;border:1px solid #DCE0E6;border-radius:14px;padding:24px 28px;width:min(440px,92vw)}' +
          'h1{font-size:18px;margin:0 0 4px}p{color:#5F6879;font-size:13px;margin:0 0 16px}' +
          'label{display:block;font-size:12px;color:#394254;margin:10px 0 4px}' +
          'input,select{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #C9CED6;border-radius:8px;font:inherit}' +
          '.row{display:flex;gap:8px;align-items:center}.row input{width:auto}' +
          'button{margin-top:18px;width:100%;padding:10px;border:0;border-radius:8px;background:#8E1216;color:#fff;font:600 14px system-ui}' +
          '.warn{background:#FDF1E2;border:1px solid #E58A1F;border-radius:8px;padding:8px 10px;font-size:12px;margin-bottom:12px}',
      );
  });

  r.get('/authorize', (req, res) => {
    const q = req.query as Record<string, string>;
    if (q.client_id !== opts.clientId || q.response_type !== 'code' || !q.redirect_uri || !q.state) {
      res.status(400).send('invalid authorization request');
      return;
    }
    if (q.code_challenge_method !== 'S256' || !q.code_challenge) {
      res.status(400).send('PKCE S256 required');
      return;
    }
    const hidden = ['client_id', 'redirect_uri', 'state', 'nonce', 'code_challenge']
      .map((k) => `<input type="hidden" name="${k}" value="${esc(String(q[k] ?? ''))}">`)
      .join('');
    const hintDomain = typeof q.hd === 'string' ? q.hd : 'example.test';
    res.type('html')
      .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mock sign-in</title>
<link rel="stylesheet" href="${issuer}/style.css"></head><body>
<form method="post" action="${issuer}/authorize">${hidden}
<div class="warn">Mock identity provider — development and testing only. Not available in production.</div>
<h1>Choose a test identity</h1><p>Any e-mail works; Pulse decides whether it is approved.</p>
<label for="email">E-mail</label><input id="email" name="email" type="email" required value="admin@${esc(hintDomain)}">
<label for="name">Display name</label><input id="name" name="name" value="Test Administrator">
<label for="hd">Workspace domain claim (hd) — empty for a consumer account</label><input id="hd" name="hd" value="${esc(hintDomain)}">
<div class="row"><input id="ev" name="email_verified" type="checkbox" value="true" checked><label for="ev">E-mail verified</label></div>
<label for="tamper">Response (for negative tests)</label><select id="tamper" name="tamper">${TAMPER.map((t) => `<option>${t}</option>`).join('')}</select>
<button type="submit">Continue</button></form></body></html>`);
  });

  r.post('/authorize', (req, res) => {
    const b = req.body as Record<string, string>;
    if (b.client_id !== opts.clientId || !b.redirect_uri || !b.state || !b.email) {
      res.status(400).send('invalid request');
      return;
    }
    const tamper = (TAMPER as readonly string[]).includes(b.tamper ?? '') ? (b.tamper as Tamper) : 'none';
    const code = randomUUID();
    codes.set(code, {
      clientId: b.client_id,
      redirectUri: b.redirect_uri,
      nonce: b.nonce ?? '',
      challenge: b.code_challenge ?? '',
      identity: {
        email: b.email.trim().toLowerCase(),
        name: b.name || undefined,
        sub: b.sub || undefined,
        hd: b.hd === undefined ? undefined : b.hd.trim() || null,
        emailVerified: b.email_verified === 'true',
        tamper,
      },
      expires: Date.now() + 60_000,
    });
    const u = new URL(b.redirect_uri);
    u.searchParams.set('code', code);
    u.searchParams.set('state', tamper === 'state' ? b.state + 'x' : b.state);
    u.searchParams.set('iss', issuer);
    res.redirect(303, u.toString());
  });

  r.post('/token', (req, res) => {
    const b = req.body as Record<string, string>;
    let id = b.client_id;
    let secret = b.client_secret;
    const auth = req.headers.authorization;
    if (auth?.startsWith('Basic ')) {
      const [u, p] = Buffer.from(auth.slice(6), 'base64').toString().split(':');
      id = decodeURIComponent(u ?? '');
      secret = decodeURIComponent(p ?? '');
    }
    if (id !== opts.clientId || secret !== opts.clientSecret) {
      res.status(401).json({ error: 'invalid_client' });
      return;
    }
    const c = b.code ? codes.get(b.code) : undefined;
    if (b.code) codes.delete(b.code);
    if (
      !c ||
      c.expires < Date.now() ||
      c.redirectUri !== b.redirect_uri ||
      b.grant_type !== 'authorization_code'
    ) {
      res.status(400).json({ error: 'invalid_grant' });
      return;
    }
    const challenge = createHash('sha256')
      .update(b.code_verifier ?? '')
      .digest('base64url');
    if (challenge !== c.challenge) {
      res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE verification failed' });
      return;
    }
    const i = c.identity;
    const now = Math.floor(Date.now() / 1000);
    const domain = i.email.split('@')[1] ?? '';
    const claims: Record<string, unknown> = {
      iss: i.tamper === 'iss' ? issuer + '/other' : issuer,
      aud: i.tamper === 'aud' ? 'another-client' : c.clientId,
      azp: c.clientId,
      sub: i.sub ?? 'mock-' + createHash('sha256').update(i.email).digest('hex').slice(0, 20),
      email: i.email,
      email_verified: i.emailVerified !== false,
      name: i.name ?? i.email,
      iat: i.tamper === 'exp' ? now - 7200 : now,
      exp: i.tamper === 'exp' ? now - 3600 : now + 300,
      nonce: i.tamper === 'nonce' ? 'not-the-nonce' : c.nonce,
    };
    const hd = i.hd === undefined ? domain : i.hd;
    if (hd) claims.hd = hd;
    const body: Record<string, unknown> = {
      access_token: randomBytes(24).toString('base64url'),
      token_type: 'Bearer',
      expires_in: 300,
      scope: 'openid email profile',
    };
    if (i.tamper !== 'no_id_token')
      body.id_token = jwt(claims, i.tamper === 'signature' ? rogue : privateKey);
    res.set('Cache-Control', 'no-store').json(body);
  });

  return r;
}
