/**
 * Google Workspace OpenID Connect (authorization code flow + PKCE S256 + state + nonce) using `openid-client`.
 * `openid-client` validates the authorization response, PKCE, state, and the ID token claims (iss, aud, azp, exp,
 * iat, nonce) — but, as the OIDC spec allows for tokens received directly from the token endpoint, NOT the
 * signature. Pulse therefore also verifies the ID token signature itself against the issuer's published JWKS
 * (RS256 only) with `jose`, re-checking issuer, audience and expiry. Pulse then requires a verified e-mail and an
 * approved Workspace domain. Access/refresh tokens are never
 * stored: only the ID-token claims are used, then everything is discarded.
 * Scopes requested: openid email profile (no Google API permissions).
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import * as oidc from 'openid-client';
import type { LoginFailure } from '@pulse/shared';
import { oidcIssuer, type Config } from '../config.js';

export interface VerifiedIdentity {
  sub: string;
  email: string;
  name: string;
  hd: string;
}

export class LoginError extends Error {
  constructor(
    public readonly reason: LoginFailure,
    message: string,
    public readonly detail?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export class OidcClient {
  private configPromise: Promise<oidc.Configuration> | null = null;
  private jwks: JWTVerifyGetKey | null = null;
  readonly issuer: string;
  readonly redirectUri: string;

  constructor(private readonly config: Config) {
    this.issuer = oidcIssuer(config);
    this.redirectUri = new URL('/api/auth/callback', config.APP_BASE_URL).toString();
  }

  get enabled(): boolean {
    return !!this.config.GOOGLE_CLIENT_ID && !!this.config.GOOGLE_CLIENT_SECRET;
  }

  private discover(): Promise<oidc.Configuration> {
    if (!this.configPromise) {
      const insecure = this.config.NODE_ENV !== 'production' && this.issuer.startsWith('http://');
      this.configPromise = oidc
        .discovery(
          new URL(this.issuer),
          this.config.GOOGLE_CLIENT_ID!,
          { redirect_uris: [this.redirectUri], response_types: ['code'] },
          oidc.ClientSecretBasic(this.config.GOOGLE_CLIENT_SECRET!),
          // Plain-http issuers are allowed only for the local mock identity provider, never in production.
          insecure ? { execute: [oidc.allowInsecureRequests], timeout: 10 } : { timeout: 10 },
        )
        .catch((e: unknown) => {
          this.configPromise = null;
          throw e;
        });
    }
    return this.configPromise;
  }

  async authorizationUrl(p: { state: string; nonce: string; codeVerifier: string }): Promise<URL> {
    const cfg = await this.discover();
    const params: Record<string, string> = {
      redirect_uri: this.redirectUri,
      scope: 'openid email profile',
      response_type: 'code',
      state: p.state,
      nonce: p.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(p.codeVerifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    };
    // `hd` only pre-selects the account chooser; the domain is always verified from the ID token.
    if (this.config.GOOGLE_ALLOWED_DOMAINS.length === 1) params.hd = this.config.GOOGLE_ALLOWED_DOMAINS[0]!;
    return oidc.buildAuthorizationUrl(cfg, params);
  }

  /** Exchange the code and verify the identity. Throws LoginError with a user-safe reason. */
  async verifyCallback(
    currentUrl: URL,
    checks: { state: string; nonce: string; codeVerifier: string },
  ): Promise<VerifiedIdentity> {
    const cfg = await this.discover().catch(() => {
      throw new LoginError('provider_error', 'identity provider unavailable');
    });
    let claims: oidc.IDToken | undefined;
    try {
      const tokens = await oidc.authorizationCodeGrant(cfg, currentUrl, {
        pkceCodeVerifier: checks.codeVerifier,
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        idTokenExpected: true,
      });
      claims = tokens.claims();
      if (!tokens.id_token || !claims) throw new Error('no ID token');
      await this.verifySignature(cfg, tokens.id_token);
    } catch (e) {
      throw new LoginError('invalid_response', 'authorization response rejected', {
        error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : 'unknown',
      });
    }
    if (!claims) throw new LoginError('invalid_response', 'no ID token');
    return checkClaims(claims, this.config.GOOGLE_ALLOWED_DOMAINS);
  }

  private async verifySignature(cfg: oidc.Configuration, idToken: string): Promise<void> {
    const meta = cfg.serverMetadata();
    if (!meta.jwks_uri) throw new Error('issuer publishes no JWKS');
    this.jwks ??= createRemoteJWKSet(new URL(meta.jwks_uri), {
      timeoutDuration: 10_000,
      cooldownDuration: 30_000,
    });
    await jwtVerify(idToken, this.jwks, {
      issuer: meta.issuer,
      audience: this.config.GOOGLE_CLIENT_ID!,
      algorithms: ['RS256'],
      clockTolerance: 60,
    });
  }
}

/** Pulse's own claim rules on top of the library's token validation. Exported for unit tests. */
export function checkClaims(
  claims: Record<string, unknown>,
  allowedDomains: readonly string[],
): VerifiedIdentity {
  const sub = typeof claims.sub === 'string' ? claims.sub : '';
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!sub || sub.length > 255 || !email) throw new LoginError('invalid_response', 'missing sub or email');
  if (claims.email_verified !== true) throw new LoginError('unverified', 'e-mail not verified', { email });
  const emailDomain = email.split('@')[1] ?? '';
  const hd = typeof claims.hd === 'string' ? claims.hd.trim().toLowerCase() : '';
  // Both the Workspace domain claim and the e-mail domain must be approved (consumer accounts have no `hd`).
  if (!hd || !allowedDomains.includes(hd) || !allowedDomains.includes(emailDomain)) {
    throw new LoginError('domain', 'domain not approved', { domain: hd || emailDomain || 'none' });
  }
  const name = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : email;
  return { sub, email, name: name.slice(0, 191), hd };
}
