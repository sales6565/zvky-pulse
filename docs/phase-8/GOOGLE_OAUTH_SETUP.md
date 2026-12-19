# Google Workspace sign-in — setup for staging and production

Who does this: a ZVKY Google Workspace super-administrator (or someone they delegate with Google Cloud
project rights), together with the person who configures the hosting environment.

**Secrets never go into chat, e-mail, tickets or Git.** The client secret is copied from Google Cloud directly into
the host's environment settings (cPanel *Setup Node.js App* variables, or the protected environment file on a VPS)
and, for deployments, into GitHub *Environment secrets* if a workflow needs it (it does not — see §8).

Everything below is taken from the code: redirect path `apps/server/src/auth/oidc.ts`, scopes and checks
`oidc.ts`, variables `apps/server/src/config.ts`.

## 1. Facts Pulse needs

| Item | Staging | Production |
|---|---|---|
| Public base URL (`APP_BASE_URL`) | `https://pulse-staging.zvky.com` | `https://pulse.zvky.com` |
| Authorised redirect URI | `https://pulse-staging.zvky.com/api/auth/callback` | `https://pulse.zvky.com/api/auth/callback` |
| Authorised JavaScript origins | none (server-side code flow) | none |
| Scopes | `openid`, `email`, `profile` only | same |
| OAuth client | its own client | its own client |
| `GOOGLE_ALLOWED_DOMAINS` | the approved Workspace domain(s) (B-15a — **owner to supply**) | same list unless decided otherwise |

The redirect URI is always `APP_BASE_URL` + `/api/auth/callback`. It is not configurable; register it exactly
(scheme, host, path, no trailing slash).

## 2. Google Cloud project

1. Sign in to `console.cloud.google.com` with a ZVKY Workspace administrator account.
2. Project picker → **New project**. Name: `ZVKY Pulse`. Organisation: the ZVKY Workspace organisation (so the
   project belongs to the company, not to a person). Create.
3. Make sure the new project is selected for every step below.
4. **IAM & Admin → IAM:** give a second administrator *Owner* (continuity), and nobody else.

No Google APIs need to be enabled for sign-in (do not enable Gmail, Drive, Calendar etc.).

## 3. OAuth consent screen ("Google Auth Platform")

1. **APIs & Services → OAuth consent screen** (newer consoles: **Google Auth Platform → Branding / Audience**).
2. **User type / Audience: Internal.** Only accounts of the ZVKY Workspace organisation can sign in at Google's end;
   Pulse additionally checks the domain and the invitation. (If more than one Workspace organisation must sign in,
   Internal is not possible — then choose External, keep the app in *Testing* or verify it, and rely on Pulse's
   domain and invite checks. Decide with B-15a.)
3. App name `Pulse`; user support e-mail: a ZVKY administrative mailbox (not a personal address); app logo optional
   (the Pulse icon); developer contact: the same administrative mailbox.
4. Authorised domain: `zvky.com`.
5. **Data access / Scopes:** add only `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Nothing else.
6. Save.

## 4. OAuth client (one per environment)

1. **APIs & Services → Credentials → Create credentials → OAuth client ID** (newer consoles: **Google Auth Platform →
   Clients → Create client**).
2. Application type **Web application**. Name `Pulse staging` (later `Pulse production`).
3. Authorised JavaScript origins: leave empty.
4. Authorised redirect URIs: add exactly `https://pulse-staging.zvky.com/api/auth/callback`.
5. Create. Google shows the **Client ID** and **Client secret**. Do not paste them anywhere except the host setting
   (step 5). Download the JSON only if your policy requires it, store it in the company password manager, and
   delete the downloaded file.
6. Repeat for production when Phase 10 is approved, with `https://pulse.zvky.com/api/auth/callback`. Never reuse
   the staging client in production.

## 5. Environment variables for sign-in (set in the host, never in Git)

| Variable | Staging value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | staging runs in production mode (mock sign-in impossible) |
| `APP_BASE_URL` | `https://pulse-staging.zvky.com` | must be https; the server refuses to start otherwise |
| `GOOGLE_CLIENT_ID` | from step 4 | required |
| `GOOGLE_CLIENT_SECRET` | from step 4 | **secret**; required |
| `GOOGLE_ALLOWED_DOMAINS` | e.g. `zvky.com` (B-15a) | comma-separated; both the Workspace `hd` claim and the e-mail domain must be in the list |
| `OIDC_ISSUER` | leave unset | defaults to `https://accounts.google.com`; any other value is refused in production |
| `AUTH_MOCK_ENABLED` | leave unset or `false` | `true` stops the server from starting in production |
| `BOOTSTRAP_ADMIN_EMAILS` | the first administrator's work e-mail | used once (§6) |
| `SESSION_SECRET` | 48+ random bytes, generated on the server: `openssl rand -base64 48` | **secret**; ≥ 32 characters; different per environment |

The complete variable inventory is in `docs/phase-8/STAGING_DEPLOYMENT_PLAN.md` §4.

## 6. First administrator (B-22)

1. Set `BOOTSTRAP_ADMIN_EMAILS` to the work e-mail of the person who will be the first Super Administrator (the
   owner nominates them; it is not written in the code or docs).
2. Restart the app. Open `https://pulse-staging.zvky.com`, click **Sign in with Google**, choose that account.
3. Pulse creates that account as an active Super Administrator **only if no administrator has ever existed** in this
   database, in one transaction with an `admin.bootstrap` audit row; afterwards the bootstrap is permanently off
   (`meta.admin_bootstrap = done`), even if administrators are later deactivated.
4. Optionally clear `BOOTSTRAP_ADMIN_EMAILS` afterwards (it is ignored once used).

## 7. Approved accounts and the backup administrator

- **Account registry = Admin → Users & access.** Only invited accounts can sign in (B-15): the administrator clicks
  *Invite user*, enters the work e-mail and name, chooses the role (Super Administrator, Management, Producer, Lead,
  MIS, Viewer) and any extra permissions, projects or teams. Pulse sends no e-mail (P-10); tell the person yourself.
- **Backup administrator (B-06):** the first administrator invites the nominated second person with the role
  *Super Administrator*. Two active administrators should exist before staging acceptance. Nobody can deactivate
  themselves, and the last active administrator cannot be deactivated.
- **Executive report access** is separate (Admin → Users → executive access); nobody can change their own.
- **Lock-out recovery:** server console only — `npm run admin:recover -- --email <work e-mail> --name "<name>"`
  (dry run), then add `--confirm`. Audited as `admin.recovery`. See `DEPLOYMENT.md`.

## 8. Verification (mandatory staging acceptance — live Google, not the mock)

Record date, tester and result in `docs/phase-8/STAGING_ACCEPTANCE.md` (section A).

| # | Test | Expected |
|---|---|---|
| G-1 | Approved, invited account signs in | lands on the dashboard; `auth.login` success in the activity log |
| G-2 | Approved domain, **not invited** | "access denied" screen; `auth.login` failure (reason not invited) |
| G-3 | Personal Gmail or another domain | refused at Google (Internal app) or by Pulse (domain); never signed in |
| G-4 | Deactivated account | refused; an open session ends on the next request |
| G-5 | Sign out | session ends; the back button does not return to data |
| G-6 | Session cookie | browser dev tools show `__Host-pulse_sid`, `Secure`, `HttpOnly`, `SameSite=Lax`, no `Domain` |
| G-7 | Wrong redirect (tampered `state` / replayed callback URL) | refused, "sign-in failed" |
| G-8 | Mock provider unreachable | `https://pulse-staging.zvky.com/__mock-idp/.well-known/openid-configuration` returns the app page, not JSON |
| G-9 | Consent screen | shows only name, e-mail and profile picture access |

## 9. Credential rotation

| Credential | When | How | Effect |
|---|---|---|---|
| Google client secret | yearly, on staff change with access, or if exposed | Google Cloud → the client → *Add secret*; put the new value in `GOOGLE_CLIENT_SECRET`; restart; test G-1; then *disable* and delete the old secret | no sign-outs |
| `SESSION_SECRET` | if exposed, or yearly | generate a new value on the server; replace; restart | **every session ends**; everyone signs in again |
| Database passwords | yearly or on staff change | change in MariaDB/cPanel, update `DATABASE_URL` (and `MIGRATION_DATABASE_URL`), restart | brief restart |
| Backup passphrase | on staff change | new passphrase file; keep the old one (password manager) until the last backup made with it has expired | old backups need the old passphrase |
| Deploy SSH key | yearly or on staff change | new key pair; add public key on the server; replace GitHub Environment secret; remove old public key | none |

After any exposure: rotate first, then review the activity log for sign-ins in the exposure window.
