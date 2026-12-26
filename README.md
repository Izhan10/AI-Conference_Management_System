# AICMS - AI-Powered Conference Management System

AICMS is a conference management application covering author submissions,
double-blind review, chair/decision workflows and conference administration.

The repository is being migrated in phases from a client-only React/Vite
prototype to a PostgreSQL-backed Node.js API. **Phase 2 (backend foundation)
and Phase 3 (real identity and authentication) are complete and tested.**
Account registration, login, e-mail verification, password reset, TOTP
two-factor authentication, OAuth sign-in and session management are backed by
the server and PostgreSQL. Conference, paper, review and messaging data still
use the prototype's browser `localStorage` store until later phases replace
it; this build must not be treated as a production domain-data system yet.
See [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) for the audit findings,
phase details, verification results and the roadmap.

## Architecture

| Part | Location | Technology |
| --- | --- | --- |
| Frontend UI | `src/` | React 19, TypeScript, Vite, Tailwind CSS |
| Browser API client | `src/services/api.ts` | Fetch client for `/api/v1` with CSRF + cookie support |
| Backend API | `server/` | Node.js, Express 5, TypeScript, Zod, Pino |
| Database | `server/prisma/` | PostgreSQL, Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`) |
| Auth | `server/src/auth/` | Argon2id, opaque cookie sessions, CSRF, TOTP, OAuth 2.0 + PKCE |
| Tests | `server/tests/` | Vitest, Supertest, PGlite (PostgreSQL in WASM) |
| Build checks | `scripts/verify-frontend-build.mjs` | Scans frontend output for backend markers |

Implemented endpoints under `/api/v1`:

- Operational: `GET /`, `GET /health/live`, `GET /health/ready`
- Registration and e-mail: `POST /auth/register`, `POST /auth/email/verify`,
  `POST /auth/email/resend`
- Sign-in: `POST /auth/login`, `POST /auth/two-factor/verify`,
  `POST /auth/logout`
- Password: `POST /auth/password/forgot`, `POST /auth/password/reset`,
  `POST /auth/password/change`
- Account: `GET /auth/me`, `PATCH /auth/me`
- Two-factor: `POST /auth/2fa/setup`, `POST /auth/2fa/enable`,
  `POST /auth/2fa/disable`
- Sessions: `GET /auth/sessions`, `DELETE /auth/sessions/:id`,
  `POST /auth/sessions/revoke-others`
- OAuth (Google, Microsoft): `GET /auth/oauth/:provider`,
  `GET /auth/oauth/:provider/callback`

`GET /api/v1` reports which OAuth providers are configured. Domain routes for
conferences, papers, reviews, programme and messaging are intentionally absent
until Phases 4-8. Never place backend credentials in `.env` files exposed
through `VITE_*` variables; every `VITE_*` value is public in the browser
bundle.

## Prerequisites

- Node.js 22 or newer and npm (tested with Node.js 24.19.0, npm 11.17.0)
- PostgreSQL for running the API in development/production
- No PostgreSQL server or Docker is required for automated tests; they start
  an embedded PGlite PostgreSQL engine for test execution

## Setup

### 1. Install dependencies

```bash
npm install
```

This is an npm workspace repository; backend dependencies live in
`server/package.json` and are installed from the root.

### 2. Configure the backend

```bash
cp server/.env.example server/.env
```

Edit `server/.env` with a real PostgreSQL `DATABASE_URL`, generate the two
auth secrets, and adjust `APP_ORIGIN` if needed. Do not commit `server/.env`.

```bash
# AUTH_SECRET (at least 32 characters)
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# TWO_FACTOR_ENCRYPTION_KEY (exactly 32 bytes, hex or base64url)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

In development the server uses `MAIL_TRANSPORT=file` by default and writes
e-mail messages to `server/.mail-outbox/` (git-ignored). Those files contain
real verification codes and password-reset links; never commit or share them.
Production requires `MAIL_TRANSPORT=smtp` with `SMTP_URL`.

For production, set environment variables through the hosting platform instead
of a file. `NODE_ENV=production` requires:

- a valid `DATABASE_URL`
- at least one HTTPS origin in `APP_ORIGIN` (comma-separated allowed)
- an HTTPS `APP_URL` (defaults to the first `APP_ORIGIN`)
- `AUTH_SECRET` of at least 32 characters
- `TWO_FACTOR_ENCRYPTION_KEY` of exactly 32 bytes
- `MAIL_TRANSPORT=smtp` and an `smtp://` or `smtps://` `SMTP_URL`
- `TRUST_PROXY` set to `false` or the exact number of trusted reverse-proxy
  hops (`true` is rejected)

OAuth is optional. Configure `OAUTH_GOOGLE_*` and/or `OAUTH_MICROSOFT_*` in
`server/.env` to enable provider buttons; see
[OAuth and e-mail verification setup](#oauth-and-e-mail-verification-setup).
Register the callback URLs
`<API_PUBLIC_URL>/api/v1/auth/oauth/google/callback` and
`<API_PUBLIC_URL>/api/v1/auth/oauth/microsoft/callback` with the providers.
Without credentials the buttons are hidden.

### Using Neon

If the repository is linked to a Neon project (through `neon init` or
`neon link`), `neon.ts` describes the branch configuration and `.neon` stores
the local link. Both `.neon` and environment files are git-ignored. Pull the
database credentials into the file the backend actually reads:

```bash
neon env pull --file server/.env -e DATABASE_URL -e DATABASE_URL_UNPOOLED
```

The workspace scripts run with `server/` as their working directory, so Prisma
and the API load `server/.env`. `neon init` may also write unrelated Neon
service credentials to a root `.env.local`; do not expose any of those values
through `VITE_*` variables.

### 3. Apply database migrations

For local development:

```bash
npm run db:migrate
```

For production deployments, always apply committed migrations rather than
pushing schema changes:

```bash
npm run db:deploy
```

Other database commands:

```bash
npm run db:generate   # Generate the Prisma client into server/src/generated/prisma
npm run db:status     # Show migration status
```

### 4. Run the app locally

```bash
npm run dev
```

This starts the Vite frontend on `http://localhost:3000` and the API on
`http://localhost:4000` with `/api` proxied to the API. To run only one side:

```bash
npm run dev:web   # frontend only
npm run dev:api   # backend only
```

Open `http://localhost:3000`, register with a real e-mail address, then read
the six-digit verification code written to `server/.mail-outbox/` (or delivered
to the inbox when SMTP is configured) and enter it on the verification page.
After signing in, the account starts as an Author. The prototype demo personas
in `src/data/seed.ts` are not login accounts and cannot sign in.

Check the backend directly:

```bash
curl http://localhost:4000/api/v1/health/live
curl http://localhost:4000/api/v1/health/ready
```

## Environment variables

### Frontend (`/.env`, see `/.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api/v1` | Public API base URL used by `src/services/api.ts`. Works with the dev proxy or a same-origin production reverse proxy. |
| `API_PROXY_TARGET` | `http://localhost:4000` | Development-only target for the Vite `/api` proxy. Read by Vite in Node, not exposed to the browser. |
| `GEMINI_API_KEY` | empty | Reserved for a future optional feature; not required by the current phases and not exposed to the browser. |

`DISABLE_HMR=true` is still supported by `vite.config.ts` for environments that
need file watching disabled. Backend settings belong in `server/.env`.

### Backend (`server/.env`, see `server/.env.example`)

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test` or `production`. |
| `PORT` | `4000` | API listening port (1-65535). |
| `DATABASE_URL` | required | PostgreSQL connection URL (`postgresql://...`). Never logged or returned in errors. |
| `APP_ORIGIN` | `http://localhost:3000` outside production | Comma-separated browser origins allowed by credentialed CORS. Required and HTTPS-only in production. |
| `APP_URL` | first `APP_ORIGIN` | Public frontend URL used in password-reset links and OAuth/frontend redirects. Verification e-mails use a six-digit code, not a link. HTTPS in production. |
| `API_PUBLIC_URL` | `http://localhost:PORT` outside production | Public API base URL used to derive OAuth callback URLs when `OAUTH_*_REDIRECT_URI` is omitted. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `TRUST_PROXY` | `false` | `false` or number of trusted proxy hops (for example `1`). `true` is rejected. |
| `STORAGE_ROOT` | `./storage` | Private file storage root reserved for the Phase 5 file pipeline; keep it outside the frontend `public/` directory. |
| `STORAGE_BUCKET` | unset | Optional S3-compatible bucket (Neon Object Storage) for paper files. When set, files are read/written there instead of `STORAGE_ROOT` (AWS_* variables configure the client). |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Baseline API rate-limit window in milliseconds. |
| `RATE_LIMIT_MAX` | `300` | Maximum baseline requests per window per client IP. |
| `JSON_BODY_LIMIT` | `1mb` | JSON request body limit, for example `256kb` or `1mb`. |
| `AUTH_SECRET` | required in production | At least 32 characters. Signs CSRF tokens, e-mail/recovery-code hashes, six-digit verification-code HMACs and OAuth state. |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | New accounts must verify with the six-digit e-mail code before login. Production rejects `false`. |
| `TWO_FACTOR_ENCRYPTION_KEY` | required in production | Exactly 32 bytes (hex or base64url). AES-256-GCM key for TOTP secrets at rest. |
| `SESSION_TTL_HOURS` | `336` | Session lifetime in hours (14 days). |
| `SESSION_COOKIE_NAME` | `aicms_session` | Session cookie name; use a `__Host-` prefix in HTTPS production. |
| `MAIL_TRANSPORT` | `file` outside production | `file` (dev outbox files), `smtp` or `disabled`. Production requires `smtp`. File mail contains verification codes and reset tokens. |
| `MAIL_OUTBOX_DIR` | `./.mail-outbox` | Directory for the development file mail transport. |
| `MAIL_FROM` | `AICMS <no-reply@aicms.local>` | Sender address or `Name <address>`. |
| `SMTP_URL` | required for `smtp` | `smtp://` or `smtps://` connection URL. Never logged. |
| `OAUTH_GOOGLE_CLIENT_ID` / `OAUTH_GOOGLE_CLIENT_SECRET` | empty | Enables Google OAuth when both are set. |
| `OAUTH_GOOGLE_REDIRECT_URI` | derived from `API_PUBLIC_URL` | Optional explicit callback URL. HTTPS in production. |
| `OAUTH_MICROSOFT_CLIENT_ID` / `OAUTH_MICROSOFT_CLIENT_SECRET` | empty | Enables Microsoft OAuth when both are set. |
| `OAUTH_MICROSOFT_REDIRECT_URI` | derived from `API_PUBLIC_URL` | Optional explicit callback URL. HTTPS in production. |
| `OAUTH_MICROSOFT_TENANT_ID` | `common` | Tenant id/domain or `common`/`organizations`. |

Invalid configuration fails startup with a message naming the invalid variable
but without echoing secret values. Real `.env*` files are git-ignored;
`.env.example` files contain placeholders only.

## OAuth and e-mail verification setup

### E-mail verification (six-digit OTP)

Standard registration sends a six-digit verification code to the registered
address instead of a verification link. The account cannot sign in until the
code is entered. Codes expire after 10 minutes, allow at most 5 attempts, are
single-use, and resends are limited by a 60-second cooldown. Only a keyed
HMAC-SHA256 hash of the code is stored; the code is never returned by the API
or written to logs, audit records, or delivery metadata.

- Development: use `MAIL_TRANSPORT=file` and read the code from the `.json`
  message file under `server/.mail-outbox/` (or the app's demo outbox viewer).
- Production: set `MAIL_TRANSPORT=smtp`, `SMTP_URL`, and `MAIL_FROM`, keep
  `REQUIRE_EMAIL_VERIFICATION=true`, and configure `AUTH_SECRET` from a secret
  manager. The HMAC key is derived from `AUTH_SECRET`, so changing it
  invalidates outstanding verification codes.
- Standard and new Google registrations require the emailed six-digit code
  before sign-in. Successfully validated ID tokens still prove the provider
  account, but a new Google account remains unverified and receives no session
  until the AICMS code is entered. Existing verified linked accounts and
  providers that return a verified address (Microsoft) do not receive an extra
  code.

### Google OAuth

1. In Google Cloud Console, configure the OAuth consent screen and create an
   OAuth 2.0 Client ID of type **Web application**.
2. Add the exact authorized redirect URI:
   `http://localhost:4000/api/v1/auth/oauth/google/callback` for local
   development or `<API_PUBLIC_URL>/api/v1/auth/oauth/google/callback` over
   HTTPS in production.
3. Set `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET` in
   `server/.env` (or the hosting secret store). Optionally set
   `OAUTH_GOOGLE_REDIRECT_URI`; it must exactly match the Google console URI.
4. AICMS requests only `openid email profile`, verifies the signed ID token
   against Google's JWKS with issuer, audience, expiry, and nonce checks, and
   accepts the account only when Google reports `email_verified: true`.
   Provider passwords and access tokens are never stored.

### Microsoft Entra ID OAuth

1. In the Microsoft Entra admin center, open **App registrations** and register
   (or select) the application. Add a **Web** redirect URI matching
   `http://localhost:4000/api/v1/auth/oauth/microsoft/callback` locally or
   `<API_PUBLIC_URL>/api/v1/auth/oauth/microsoft/callback` over HTTPS in
   production.
2. Create a client secret under **Certificates & secrets** and set
   `OAUTH_MICROSOFT_CLIENT_ID`, `OAUTH_MICROSOFT_CLIENT_SECRET`, and
   `OAUTH_MICROSOFT_REDIRECT_URI` if it is not derived from
   `API_PUBLIC_URL`.
3. Set `OAUTH_MICROSOFT_TENANT_ID` to the tenant UUID/domain for single-tenant
   sign-in, or `common`/`organizations` for multi-tenant sign-in. Domain values
   are resolved through Microsoft's OpenID metadata; the ID token issuer and
   `tid` must match the configured tenant.
4. Under **Token configuration**, ensure ID tokens include a provider-verified
   e-mail claim: either `verified_primary_email`, or the optional `email` claim
   together with `xms_edov: true` (Microsoft emits these when verified).
   AICMS never treats `preferred_username` as a verified e-mail, and rejects
   Microsoft sign-in when no verified e-mail claim is present.
5. AICMS requests only `openid email profile` (no `User.Read`/Graph userinfo
   call) and validates the ID token signature via Microsoft JWKS, issuer,
   audience, expiry, nonce, and tenant claims.

### OAuth account-linking rules

- A provider account already linked to a local user signs in as that user only
  after the AICMS account is e-mail-verified. If an existing Google-linked
  account is still unverified, the callback sends (or respects the 60-second
  cooldown for) a six-digit code and redirects to `/#/verify-email` without
  issuing a session, 2FA challenge, or automatic verification.
- A new provider identity links to an existing local account with the same
  e-mail only when that local account has already verified its e-mail. An
  unverified local pre-registration is rejected and must complete local OTP
  verification first, preventing account pre-hijacking.
- A new Google account is created as a baseline Author with
  `emailVerifiedAt = null`; the Google identity and first OTP are stored
  atomically. The code is e-mailed, and no session is issued until it is
  entered. After verification, the user clicks **Google** again to sign in.
  Returning verified Google users sign in normally.
- Other newly created OAuth accounts are verified from the provider's verified
  e-mail claim and become baseline Authors with no system roles, conference
  memberships, or automatic Reviewer/Chair/Admin role. Existing local password
  login, user IDs, roles, memberships, and invitations are preserved.
- Accounts with TOTP two-factor enabled must still complete the 2FA challenge
  after the OAuth redirect.

## Authentication and security behavior

- **Passwords:** hashed with Argon2id (minimum 8, maximum 128 characters).
  Unknown-account logins verify against a dummy hash to reduce timing leaks.
- **Sessions:** opaque 32-byte random tokens; only SHA-256 hashes are stored.
  The session cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production,
  and expires per `SESSION_TTL_HOURS`. At most 20 active sessions are kept per
  user. Logout and password reset/change revoke sessions.
- **CSRF:** state-changing authenticated requests require both the
  non-`HttpOnly` CSRF cookie and a matching `X-CSRF-Token` header. The token is
  an HMAC of the raw session token and is checked in constant time.
- **E-mail verification (OTP):** registration sends a single-use six-digit code
  that expires after 10 minutes, allows up to 5 attempts, and is rate-limited
  to one resend per 60 seconds. Codes are stored only as keyed HMAC-SHA256
  hashes derived from `AUTH_SECRET`; they are never included in API responses,
  URLs, frontend state, logs, audit entries or delivery metadata. Responses
  and resends are generic to avoid account enumeration. Unverified accounts
  cannot sign in even if `REQUIRE_EMAIL_VERIFICATION` is disabled.
- **Password reset:** generic responses avoid account enumeration. Reset
  tokens are random, stored only as SHA-256 hashes, single-use, and expire
  after 30 minutes.
- **Two-factor authentication:** real RFC 6238 TOTP (SHA-1, 6 digits, 30s
  period, +/-1 step window) with the secret encrypted at rest using
  AES-256-GCM; replay of the same time step is rejected. Enrollment returns
  ten single-use recovery codes shown once and stored as HMAC-SHA256 hashes.
  Sign-in with 2FA enabled uses a 10-minute, single-use, attempt-limited
  challenge cookie. Accounts with 2FA enabled fail closed if their TOTP
  credential is missing.
- **OAuth:** authorization-code flow with PKCE (S256) and an OpenID Connect
  nonce for Google and Microsoft. State is HMAC-signed, expiry-bound and
  single-use. ID tokens are verified against provider JWKS with signature,
  issuer, audience, expiry and nonce checks; provider passwords and access
  tokens are never stored. Google requires `email_verified: true`; Microsoft
  requires `verified_primary_email` or `email` with `xms_edov: true` and never
  trusts `preferred_username`. Existing accounts link only when already
  e-mail-verified. New Google accounts are created unverified, receive a
  six-digit e-mail code, and cannot sign in or start 2FA until the code is
  accepted; pre-existing unverified Google identities are never auto-verified.
  Other new OAuth users are created as verified baseline Authors with no system
  roles or memberships. Accounts with 2FA enabled must still pass a 2FA
  challenge after a completed provider sign-in.
- **Rate limits and audit:** per-route limits on authentication endpoints
  return `429 RATE_LIMITED`, and security events (registration, verification,
  login success/failure, 2FA changes, password changes, session revocations,
  OAuth events) are written to `AuditLog` without passwords, tokens, cookies or
  query strings.
- **Roles:** `User.systemRole` currently supports the `ADMIN` system role, but
  no admin bootstrap or management API exists yet. Conference roles
  (Author/Reviewer/Chair) still come from the prototype membership store, so
  new accounts operate as Author until later phases migrate memberships.

## API conventions

Responses use a consistent envelope:

```json
{ "data": { "user": { "id": "...", "email": "..." } } }
```

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "requestId": "c4e7...",
    "fieldErrors": { "name": ["Too small: expected string to have >=2 characters"] }
  }
}
```

Middleware and behavior:

- `X-Request-Id` is preserved when it matches the safe identifier pattern,
  otherwise a UUID is generated; it is returned in headers and error bodies.
- Helmet security headers and disabled `X-Powered-By`.
- Credentialed CORS for configured origins only; other origins receive `403`.
- Structured Pino request logs containing only method, path without query
  string, status code, timing, request ID and sanitized error name/code.
  Request bodies, headers, cookies, query strings, e-mail contents and tokens
  are never logged.
- Zod validation middleware (`server/src/http/middleware/validate.ts`) exposing
  `req.validated` and returning `422` field errors.
- Malformed JSON returns `400 INVALID_REQUEST_BODY`; oversized JSON returns
  `413 PAYLOAD_TOO_LARGE`; rate limits return `429 RATE_LIMITED`.
- Unexpected errors return `500 INTERNAL_ERROR` without details; a failed
  database probe returns a sanitized `503 DATABASE_UNAVAILABLE`.

## Verification and tests

```bash
npm run typecheck        # Frontend and backend TypeScript checks
npm test                 # Backend tests (Vitest + Supertest + PGlite)
npm run build            # Production frontend and backend builds
npm run verify:frontend  # Requires dist/; checks for leaked backend config markers
npm run verify           # Runs typecheck, test, build and frontend verification
npm run db:status        # Checks committed migrations against the database
```

Verified on 2026-12-21:

- `npm run verify` passes: frontend + backend typechecks, build and frontend
  marker scan.
- Backend tests: 7 files, 65 tests passing, covering configuration, HTTP
  foundation, validation, migrations/schema, auth crypto, auth endpoints and
  OAuth flows.
- Neon migration status reports the database schema is up to date.
- A live API smoke test against the Neon database passed: register, blocked
  unverified login, e-mail verification via the dev file transport, login,
  `/auth/me`, CSRF rejection/acceptance on profile update, session listing and
  logout, followed by cleanup of the test account and message.

OAuth and six-digit OTP verification update verified on 2026-12-26:

- `npm run verify` passes: frontend + backend typechecks, backend tests, build
  and frontend marker scan.
- Backend tests: 11 files, 103 tests passing. OAuth tests sign RS256 ID tokens
  against a mocked provider JWKS and cover state/nonce failures, issuer,
  audience, expiry and signature rejection, Google/Microsoft verified e-mail
  rules, tenant matching, safe account linking, 2FA and session persistence.
- Google registration tests confirm the new account remains unverified and
  signed out, receives one six-digit e-mail code, stays blocked on retry during
  the resend cooldown, gets verified by the code, and signs in only on the next
  Google redirect. Existing verified-account linking and 2FA tests still pass.
- Tests use the local PGlite engine only; real provider credentials and SMTP
  were not exercised by the automated suite.

Test database details:

- No Docker or external PostgreSQL is required.
- `server/tests/helpers/database.ts` starts PGlite, executes every committed SQL
  migration in `server/prisma/migrations`, exposes it over a local PostgreSQL
  wire-protocol socket and connects Prisma through `@prisma/adapter-pg`.
- OAuth provider calls are mocked through an injectable fetch in tests; real
  provider credentials are not required for the suite.
- PGlite is a development/test dependency only; production targets standard
  PostgreSQL. Smoke-test migrations against your production PostgreSQL version
  before rollout.

After building, the compiled API can be started with:

```bash
npm run start:api
```

## Production deployment notes

- Build the frontend (`dist/`) and backend (`server/dist/`) separately.
- Serve the frontend as static files and run the API as a separate Node.js
  process with production environment variables (`NODE_ENV=production`).
- Put the API behind HTTPS and a reverse proxy configured to forward
  `/api/v1`. Set `APP_ORIGIN` to the exact frontend HTTPS origin and set
  `TRUST_PROXY` to the actual number of proxy hops. Do not use
  `TRUST_PROXY=true`. Set `APP_URL` to the public frontend URL.
- Configure a real SMTP provider (`MAIL_TRANSPORT=smtp`, `SMTP_URL`,
  `MAIL_FROM`) before relying on verification or password-reset e-mail.
- Configure `AUTH_SECRET` and `TWO_FACTOR_ENCRYPTION_KEY` from a secret manager.
  Changing `TWO_FACTOR_ENCRYPTION_KEY` invalidates existing TOTP enrollments;
  changing `AUTH_SECRET` invalidates CSRF tokens, OAuth states and recovery
  codes.
- Run `npm run db:deploy` as a release step before starting the API. The
  backend start command is `npm run start:api`; `server/dist` is generated by
  `npm run build`.
- The `netlify.toml` in this repository deploys only the static frontend; the
  API runs separately (see "Live deployment" below).
- Authentication and Phase 4 conference governance are server-backed.
  Conference proposals, CFP/tracks, memberships, reviewer invitations and
  notifications synchronize to the React UI through `/api/v1`; paper,
  review and programme domain data remain intentionally on `localStorage`
  until later migration phases.

## Live deployment

The application is deployed as a static frontend on Netlify plus a Neon Function
for the API, both using the Neon `production` branch database.

- **Frontend:** Netlify site `aicms-conference-system`,
  <https://aicms-conference-system.netlify.app>. `netlify.toml` proxies
  `/api/*` to the Function, so the browser talks to one origin (first-party
  session cookies, no CORS preflight).
- **API:** Neon Function `api`, declared in `neon.ts` and built from
  `server/src/neonFunction.ts` (the Express app adapted to the Fetch API
  runtime). It is deployed on the `production` branch; get its URL with
  `neon functions get api`.
- **Object storage:** paper files are stored in the `uploads` S3-compatible
  bucket when `STORAGE_BUCKET` is set (the deployed Function); local development
  falls back to `STORAGE_ROOT` (`server/storage`).

Redeploy:

```bash
npm run build:neon
neon deploy --env .env.local            # Function (needs AUTH_SECRET etc. in the env file)

npm run build:web
netlify deploy --prod --dir dist --site <netlify-site-id> --no-build
```

The deployed Function uses the Gmail SMTP account configured in `.env.local`
for transactional e-mail. It remains on `NODE_ENV=development` so the seeded
`@aicms.local` demo switcher stays available; OAuth and six-digit e-mail
verification are enforced regardless of that flag.

## Phase 4 implementation status

- Conference proposal submission, CFP/tracks/deadline publication,
  administrator approval/rejection history, per-conference memberships and
  reviewer invitations are implemented and server-authorized.
- `src/services/conferenceApi.ts` and `AppContext` synchronize Phase 4 server
  records while preserving later-phase paper/review/programme records on
  `localStorage`; server UUIDs and server invitation IDs/tokens are not
  synthesized in the prototype seed store.
- Raw reviewer invitation tokens are delivered to the invitee and hashed before
  database storage. Invitation pages resolve server tokens through
  `/invitations/by-token/:token`; only the server invitation id or token may be
  used to respond.
- Bootstrap a system administrator locally with:
  `npm run admin:bootstrap -- <verified-user-email>`.
- Paper/review/programme state remains in prototype `localStorage` until Phase 5+
  migration work. The prototype seed personas and mock e-mail outbox UI remain
  demo domain data and cannot be used to sign in.

## Phase 5 implementation status

- Server-backed paper submission, update, revision and camera-ready workflows
  are implemented under `/api/v1/papers`.
- Manuscript PDFs are validated by MIME type, configured CFP size limits and
  SHA-256 checksum. Private files are written beneath `STORAGE_ROOT/papers/`
  with mode-restricted directories and files.
- Original manuscripts are author/chair private; public camera-ready copies use
  a `PUBLIC` access class. Unrelated users cannot download private file IDs.
- Submission and camera-ready deadline enforcement is server-side. Revisions
  require `REVISION_REQUIRED`, and accepted papers are required for camera-ready
  uploads.
- Paper and co-author server DTOs use real Prisma UUIDs. Co-author invitations
  use 32-byte opaque tokens, SHA-256 storage and a 7-day expiry.
- Paper synchronization remains separate from prototype review/programme state:
  server UUID papers are merged into `AppContext`, while P-prefixed demo papers
  remain on `localStorage`.

## Known limitations

- Google OAuth and Gmail SMTP are configured for the live deployment through
  git-ignored credentials; Microsoft OAuth is not configured. Local development
  defaults to writing verification codes to `server/.mail-outbox/` unless
  `MAIL_TRANSPORT=smtp` is set.
- Live `db:status`/Neon smoke testing was not completed in this pass because
  the configured Neon endpoint was unreachable from the current environment.
  The full PGlite migration/test suite remains independent and passed.
- The server anonymization pipeline currently records PENDING/COMPLETED status;
  a PDF metadata/body redaction implementation for every reviewer-safe copy is
  expanded in later review work. No reviewer download endpoint or reviewer-safe
  copy is exposed as if it were anonymized.
- Browser/device sessions are listed and revocable, but there is no
  administrator view of other users' sessions yet.
- `npm audit` reports 3 high-severity advisories in the Prisma CLI dependency
  chain (`prisma` -> `@prisma/config` -> `effect`, ReDoS advisory). Prisma
  7.10.1 is the current stable release checked; the CLI is a build-time tool,
  not part of the API request path.

## On-device track suggestion model

The author submit page suggests CFP tracks with `Xenova/all-MiniLM-L6-v2`
(quantized) running fully in the browser through `@huggingface/transformers`,
with no backend or API key. The model and ONNX Runtime WASM files are served
from `public/models/`.

If `public/models/` is missing, download the files once:

```bash
npm run download:model
```

If the model cannot be loaded, the page falls back to keyword-based scoring.

## Additional history

See [`CHANGES.md`](./CHANGES.md) for the original prototype changes made against
the requirements document and [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md)
for the audit and phased migration plan.
