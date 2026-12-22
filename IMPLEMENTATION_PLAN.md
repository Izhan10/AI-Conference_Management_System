# AICMS Implementation Plan

Status date: 2026-12-21

This document records the Phase 1 codebase audit, the Phase 2 foundation and
Phase 3 real identity/authentication that have been implemented, and the
remaining phased work. Phases 2 and 3 are complete and tested. The existing
React UI is still a client-side prototype for conference domain data until the
later phases replace its store with API calls; authentication is now
server-backed.

## 1. Phase 1 audit findings

### Current architecture

- The repository is a Vite + React 19 + TypeScript single-page application
  (approximately 92 source files and 25,000 lines under `src/`).
- `src/store/AppContext.tsx` is about 3,000 lines and contains authentication,
  roles, conference approvals, invitations, papers, reviews, deadlines and
  messaging logic. State is persisted to `localStorage` under
  `aicms_prototype_unified_store_v2_memberships`.
- There was no server, database, API client, schema migration or automated test
  suite before Phase 2.
- The production configuration (`netlify.toml`) only describes a static SPA
  deployment; it cannot run a Node.js API.

### Findings and risks

| Area | Finding | Risk | Planned phase |
| --- | --- | --- | --- |
| Persistence | Browser `localStorage` is the primary database. Files are held in browser memory/object URLs. | Data is device-specific, editable by the user, and not private or durable. | 5, 9 |
| Credentials | Demo users in `src/data/seed.ts` and registered users are stored with plaintext passwords in local storage. | Plaintext credential exposure and password reuse risk. | 2 (schema), 3, 9 |
| Default session | A fresh browser can auto-sign in as the first seed user. | No real authentication boundary. | 3, 9 |
| Registration | Registration collects no password and the store injects a hardcoded fallback password. | Account takeover and unusable real authentication. | 3, 9 |
| Login | Password verification happens only in the browser; missing password input can bypass the check. | Trivial authentication bypass. | 3, 9 |
| Email verification | The verification page accepts an e-mail from the query string without a token. | Anyone can mark an arbitrary e-mail verified. | 3 |
| Password reset | "Forgot password" opens reset directly, and reset falls back to the first user when the e-mail is unknown. | Account takeover and broken account recovery. | 3 |
| Two-factor auth | Any six-digit code except `000000` is accepted; codes and setup are simulated. | False security guarantee. | 3 |
| OAuth / demo / invitations | Provider buttons and invitation fallbacks call `demoLogin`; unknown invitation tokens use fake fallback data. | Unauthorized access and misleading UI. | 3, 4, 9 |
| Authorization | Roles, conference memberships, approvals and reviewer isolation are enforced only in client code. | Any user can alter client state or call data directly. | 3, 4, 6, 9 |
| Deadlines / dates | Deadlines are checked in the browser and a demo clock control changes dates. | Deadline and state-transition bypass. | 5, 6 |
| Double-blind review | Original and anonymized files are both handled in the browser; anonymization covers page 1 and common metadata, with a warning if no author block is found. | Original identity and full document metadata can leak to reviewers. | 5 |
| AI | `src/services/mockAI.ts` produces mostly hardcoded outputs. `trackEmbedder.ts` runs a real on-device MiniLM model with keyword fallback; `pdfExtractor.ts` performs real text/author-block extraction. | Hardcoded "AI" results can be mistaken for real analysis. | 8 |
| Tests | No unit, integration or end-to-end tests existed. | Regressions and security assumptions are unverified. | 2 onward |
| Configuration / deployment | No backend environment contract or secret separation existed. | Risk of secrets leaking into a client bundle or misconfigured deployments. | 2, 10 |

### Prototype behavior worth preserving

- The existing visual design, routes and dashboard flows.
- Four roles (Admin, Chair, Reviewer, Author) with per-conference memberships
  and multiple roles in one conference.
- Conference proposal and Admin approval flow, reviewer invitations and
  conference switching.
- Paper submission, version history concepts, author-side update flow and
  double-blind presentation.
- Real PDF text/author-block extraction and the local MiniLM track-suggestion
  model with keyword fallback.

## 2. Phase 2 foundation (implemented and tested)

### Scope boundary

Phase 2 adds the backend, database schema, API foundation, validation/error
infrastructure, environment validation, frontend API client/proxy, tests and
documentation. It intentionally does not add unauthenticated domain CRUD.
Authentication endpoints and business endpoints begin in Phase 3, after the
Phase 2 test suite passes. The existing UI store has not been migrated yet.

### Backend structure

```text
server/
  package.json
  prisma.config.ts
  tsconfig.json
  tsconfig.build.json
  vitest.config.ts
  .env.example
  prisma/
    schema.prisma
    migrations/
      migration_lock.toml
      20261221000000_init/migration.sql
  src/
    server.ts
    config/env.ts
    config/logger.ts
    config/safeError.ts
    db/prisma.ts
    http/app.ts
    http/errors.ts
    http/respond.ts
    http/middleware/requestId.ts
    http/middleware/validate.ts
    http/middleware/errorHandler.ts
    http/routes/health.ts
    types/express.d.ts
  tests/
    helpers/database.ts
    config.test.ts
    http.test.ts
    validate.test.ts
    database.test.ts
```

The backend uses Node.js, Express 5, TypeScript, PostgreSQL and Prisma 7.10.1
with the `@prisma/adapter-pg` driver adapter. The generated Prisma client is
written to `server/src/generated/prisma`, which is git-ignored and regenerated
by the scripts.

### Database schema

`server/prisma/schema.prisma` contains 39 models and 27 enums covering:

- **Identity and auth:** users, global Admin role, OAuth identities, sessions
  (token hashes only), e-mail verification tokens, password reset tokens,
  2FA credentials (encrypted secret field), recovery-code hashes and 2FA
  challenges. Token records carry hashes, expiry and single-use timestamps.
- **Conferences and roles:** conferences with approval workflow, tracks, call
  for papers and deadlines, approval events, per-conference memberships and
  multiple role assignments, reviewer profiles and reviewer invitations.
- **Papers and files:** papers, authors, co-author invitations, version history,
  separate original/anonymized file records with distinct access
  classifications, anonymization status and review metadata.
- **Review workflow:** conflicts of interest, bids, assignments, review form
  configuration and criteria, reviews and scores, and decisions/recommendations.
- **Programme and communications:** session slots and papers, programme
  publication, announcements, notifications, delivery metadata (never bodies or
  tokens) and audit logs/activity events.
- **Advisory AI:** recommendation records with model, prompt version, input
  hash, input summary and output. Records have a status requiring explicit
  human review before approval.

The initial PostgreSQL migration was generated from the schema with
`prisma migrate diff` and committed at
`server/prisma/migrations/20261221000000_init/migration.sql`. Production must
apply committed migrations with `prisma migrate deploy`; `db push` is not used.

### HTTP foundation

Implemented under `/api/v1`:

- `GET /api/v1` - API metadata and endpoint discovery.
- `GET /api/v1/health/live` - process liveness.
- `GET /api/v1/health/ready` - checks PostgreSQL connectivity via `SELECT 1`.

Foundation behavior:

- Request IDs: preserves safe inbound `X-Request-Id` values or generates a
  UUID; echoes the ID in response headers and error bodies.
- Structured logs through Pino/Pino-HTTP. Only method, path without query string,
  status code and sanitized error name/code are logged; headers, cookies, query
  strings, raw error messages and stack traces are excluded.
- Security headers via Helmet and disabled `X-Powered-By`.
- Credentialed CORS restricted to configured origins; disallowed origins receive
  a JSON error without an `Access-Control-Allow-Origin` header.
- JSON body parsing with a configurable size limit; malformed JSON returns a
  structured `400` and oversized bodies return a structured `413`.
- Baseline IP rate limiting on `/api/v1` using `express-rate-limit`.
- Reusable Zod validation middleware that stores parsed values in
  `req.validated` and returns `422 VALIDATION_ERROR` with field errors.
- Centralized error handler with a consistent envelope:
  - success: `{ "data": ... }`
  - failure: `{ "error": { "code", "message", "requestId", "fieldErrors?" } }`
- No stack traces, connection strings or raw database errors are returned to
  clients or written to logs.

### Configuration and environment

- `server/src/config/env.ts` validates `NODE_ENV`, `PORT`, `DATABASE_URL`,
  `APP_ORIGIN`, `LOG_LEVEL`, `TRUST_PROXY`, `STORAGE_ROOT`,
  `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` and `JSON_BODY_LIMIT` with Zod.
- Invalid configuration fails startup. Error messages identify the invalid
  variable but never echo its value.
- Production requires an HTTPS `APP_ORIGIN`.
- `TRUST_PROXY` accepts `false` or a hop count; permissive `true` is rejected so
  rate limiting cannot be bypassed by spoofing forwarded headers.
- Real environment files are git-ignored; only placeholder `.env.example` files
  are committed. `VITE_*` variables are treated as public browser values.

### Frontend boundary work

- `src/services/api.ts` is a typed API client with `/api/v1` default base,
  credentialed requests, JSON handling and normalized error objects.
- `vite.config.ts` proxies `/api` to `http://localhost:4000` by default,
  configurable through `API_PROXY_TARGET` for development.
- Existing UI, store, layout and demo behavior are intentionally unchanged in
  Phase 2. The client is not yet wired into `AppContext`.

### Verification performed for Phase 2

- `npm run typecheck` passes for both frontend and backend.
- `npm run build` passes for both Vite frontend and TypeScript backend.
- `npm test` runs 25 backend tests in 4 files; all pass.
- `npm run verify:frontend` scans production frontend output and confirms that
  no backend configuration markers or database URL patterns are present in the
  browser bundle.
- Integration tests start a real PostgreSQL-compatible engine (PGlite compiled
  to WASM) exposed over the PostgreSQL wire protocol, apply the committed
  migration and connect through the production Prisma adapter path. No external
  PostgreSQL server or Docker was available in the development environment.

Residual Phase 2 notes:

- PGlite validates PostgreSQL behavior and Prisma adapter integration for tests,
  but a deployment should still be smoke-tested against the chosen managed or
  self-hosted PostgreSQL version (for example PostgreSQL 16/17).
- `npm audit` currently reports 3 high-severity advisories in the Prisma CLI's
  dependency chain (`prisma` -> `@prisma/config` -> `effect`, ReDoS advisory).
  Prisma 7.10.1 is the current stable release checked; no patched stable 7.x was
  available. The CLI is a build/development tool and is not part of request
  handling, where only `@prisma/client` and `@prisma/adapter-pg` run.
- The prototype UI still uses demo data and plaintext browser storage. This is
  expected at the Phase 2 boundary and must not be deployed as a real service.

## 3. Phase 3 - Real identity and authentication (implemented and tested)

### Scope delivered

Phase 3 replaces fake browser authentication with server-side identity backed
by PostgreSQL. Conference, paper, review and messaging domain state remains in
the prototype `AppContext`/`localStorage` until later phases.

Backend modules added under `server/src/`:

- `auth/crypto.ts` - Argon2id password hashing/verification (memory 19 MiB,
  time cost 2, parallelism 1, 8-128 character passwords) with a dummy-hash
  path for unknown accounts; opaque token generation and SHA-256 hashing;
  HMAC helpers; AES-256-GCM encryption/decryption for TOTP secrets.
- `auth/totp.ts` - RFC 6238 TOTP (SHA-1, 6 digits, 30-second step, +/-1 step
  window), base32 secret encoding, `otpauth://` URI construction, recovery-code
  generation/normalization and verification.
- `auth/session.ts` - opaque 32-byte session issuance (only SHA-256 hashes are
  stored), 20-active-session cap, expiry, cookie options (`HttpOnly`,
  `SameSite=Lax`, `Secure` in production) and CSRF token binding.
- `auth/audit.ts` - audit-log persistence, IP hashing and user-agent
  sanitization. Passwords, tokens, cookies, query strings and e-mail bodies
  are excluded from logs.
- `auth/authService.ts` - registration, e-mail verification/resend, login,
  TOTP/recovery-code challenge verification, logout, profile update, password
  change/forgot/reset, 2FA setup/enable/disable, session listing/revocation
  and fail-closed 2FA behavior.
- `auth/oauthService.ts` - Google and Microsoft OAuth 2.0 authorization-code
  flow with PKCE (S256), HMAC-signed expiry-bound single-use state, token
  exchange and userinfo fetch through an injectable `fetch`. Links accounts
  only from provider-verified e-mail addresses, creates verified OAuth-only
  users, and returns a 2FA challenge when the account has 2FA enabled.
- `auth/middleware.ts` - cookie session attachment and constant-time CSRF
  validation against both the CSRF cookie and `X-CSRF-Token` header.
- `services/mailer.ts` and `services/transactionalEmail.ts` - SMTP transport
  in production, JSON file outbox (`server/.mail-outbox/`) in development and
  tests, metadata-only `EmailDelivery` records; verification/reset links use
  `${APP_URL}/#/verify-email?token=...` and
  `${APP_URL}/#/reset-password?token=...`.
- `http/routes/auth.ts` - `/api/v1/auth/*` routes with Zod validation,
  per-route rate limits and CSRF protection on authenticated mutations.

Implemented auth endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Create account (Argon2id hash) and send verification link |
| `POST` | `/api/v1/auth/login` | Verify credentials; issue session or 2FA challenge |
| `POST` | `/api/v1/auth/two-factor/verify` | Verify TOTP or single-use recovery code |
| `POST` | `/api/v1/auth/email/verify` | Consume single-use verification token |
| `POST` | `/api/v1/auth/email/resend` | Generic resend response (no enumeration) |
| `POST` | `/api/v1/auth/password/forgot` | Generic reset response (no enumeration) |
| `POST` | `/api/v1/auth/password/reset` | Consume reset token, set new password, revoke sessions |
| `GET` | `/api/v1/auth/me` | Current authenticated profile |
| `PATCH` | `/api/v1/auth/me` | Update own profile (interests, COI institutions, etc.) |
| `POST` | `/api/v1/auth/password/change` | Change password with current password |
| `POST` | `/api/v1/auth/logout` | Revoke current session and clear cookies |
| `POST` | `/api/v1/auth/2fa/setup` | Create encrypted TOTP secret and `otpauth` URI |
| `POST` | `/api/v1/auth/2fa/enable` | Confirm TOTP code; enable 2FA and return recovery codes once |
| `POST` | `/api/v1/auth/2fa/disable` | Disable 2FA after password + TOTP/recovery code |
| `GET` | `/api/v1/auth/sessions` | List own active sessions |
| `DELETE` | `/api/v1/auth/sessions/:id` | Revoke one own session |
| `POST` | `/api/v1/auth/sessions/revoke-others` | Revoke all other own sessions |
| `GET` | `/api/v1/auth/oauth/:provider` | Start Google/Microsoft OAuth with PKCE |
| `GET` | `/api/v1/auth/oauth/:provider/callback` | Complete OAuth, link/create account, redirect to frontend |

`GET /api/v1` now advertises whether auth is mounted and which OAuth providers
are configured.

Key security behavior:

- Verification tokens live 24 hours, reset tokens 30 minutes; both are random,
  stored as SHA-256 hashes, single-use and revoke sessions on reset where
  applicable.
- TOTP secrets are stored encrypted (`v1.<iv>.<tag>.<ciphertext>`) with
  AES-256-GCM; `lastUsedStep` blocks code replay. Ten recovery codes are shown
  once and stored as HMAC-SHA256 hashes.
- 2FA challenges are 10-minute, single-use, attempt-limited (max 5) records
  keyed by a hashed cookie token. Login fails closed with
  `409 TWO_FACTOR_UNAVAILABLE` if an account has 2FA enabled without a usable
  credential.
- OAuth callback redirects expose only `OAUTH_NOT_CONFIGURED`,
  `OAUTH_STATE_INVALID`, `OAUTH_DENIED` or `OAUTH_FAILED` codes, never raw
  provider errors or tokens.
- Production configuration rejects missing/short `AUTH_SECRET`, invalid
  `TWO_FACTOR_ENCRYPTION_KEY`, non-SMTP `MAIL_TRANSPORT`, missing `SMTP_URL`
  and non-HTTPS `APP_ORIGIN`/`APP_URL`/OAuth redirect URLs.
- Per-route auth rate limits use a 15-minute window (for example register 10,
  login 20, forgot-password 5, resend-verification 5, reset 10, 2FA verify 20).

Frontend wiring:

- `src/services/api.ts` now exposes the typed auth API surface, attaches
  `X-CSRF-Token` from the CSRF cookie on non-safe methods, always sends
  credentials and normalizes API errors (including field errors).
- `src/store/AppContext.tsx` no longer accepts browser passwords or demo
  passwords. `login`, `verify2FA`, `registerUser`, `verifyEmailToken`,
  `resendVerificationEmail`, `requestPasswordReset`, `resetPassword`,
  `changePassword`, `updateUserProfile`, `startTwoFactorSetup`,
  `enableTwoFactor`, `disableTwoFactor` and `logout` call the API. Identity is
  restored from `GET /auth/me` on load (`authReady`), never persisted in
  `localStorage`; legacy password fields are stripped from stored payloads.
  `demoLogin` and `toggle2FA` were removed. `resetDemoData` resets only domain
  data and preserves the server-authenticated identity.
- `src/App.tsx` waits for `authReady` through `AuthGate` before route guards
  run. `TopBar`, role layouts and account pages await logout before
  navigating.
- `LoginPage`, `RegisterPage`, `VerifyEmailPage`, `ForgotPasswordPage`,
  `ResetPasswordPage` and `TwoFactorPage` now use the real API with loading
  and error states, password confirmation fields, resend-verification help,
  TOTP/recovery-code entry and configured OAuth provider buttons. All fake
  passwords, `000000` TOTP acceptance, fake social buttons and fake reset
  flows were removed.
- `AuthorAccountPage` now edits the server profile, changes password, runs
  real 2FA enrollment (secret, `otpauth` link, code confirmation, one-time
  recovery codes) and 2FA disablement (password + code), and lists/revokes
  active sessions. `AdminAccountPage` and `ReviewerProfilePage` await the
  API-backed profile/password actions; the backend now accepts and persists
  `coiInstitutions`.
- `GuidedDemoModal` was deleted and `DemoPanel` lost persona switching and the
  guided-demo button while keeping the prototype screen navigator, date
  simulator, e-mail outbox and reset controls. `InviteAcceptedPage` now sends
  users to sign in instead of issuing a demo session.

### Verification performed for Phase 3

- `npm run verify` passes: frontend and backend typechecks, backend tests,
  frontend and backend builds, and frontend bundle marker scan.
- Backend tests: 7 files, 65 tests passing, including
  `server/tests/authCrypto.test.ts`, `config.test.ts`, `auth.test.ts` (15
  endpoint/security tests) and `oauth.test.ts` (8 mocked provider flow tests).
- `npm run db:status` reports the Neon project database is up to date with
  the committed migration (no new schema migration was needed for Phase 3).
- Live Neon smoke test passed through the real Prisma/pg adapter path:
  register -> unverified login blocked (`403 EMAIL_NOT_VERIFIED`) -> e-mail
  verification token read from the dev file outbox -> verify -> login ->
  `/auth/me` -> PATCH rejected without CSRF (`403 CSRF_INVALID`) -> PATCH
  accepted with CSRF -> session list -> logout -> `/auth/me` returns `401`.
  The smoke user, audit/delivery rows and outbox file were removed afterwards.

Residual Phase 3 notes:

- No real SMTP provider or Google/Microsoft OAuth client credentials are
  configured in the repository. Development uses the file mail transport;
  OAuth is covered by mocked provider tests and provider buttons stay hidden
  until credentials are set.
- Seeded prototype persona accounts cannot sign in; they remain demos for
  domain data only.
- System role support covers `ADMIN` at the schema/API level, but there is no
  bootstrap or management interface yet.

## 4. Later phases (not started)

### Phase 4 - Conferences, memberships, approvals and invitations (complete)

Backend status:
- Conference CRUD and proposal submission.
- Administrator approval/rejection history.
- Tracks and CFP publication/deadlines with sequential deadline validation.
- Per-conference memberships, multi-role assignments and conference/role guards.
- Reviewer invitations tied to real accounts, SHA-256 token storage and 7-day TTL.
- Server-enforced authorization and notification creation.
- Local administrator bootstrap CLI: `npm run admin:bootstrap -- <verified-email>`.

Frontend status:
- `src/services/conferenceApi.ts` defines the Phase 4 API boundary and DTO
  mappers.
- `AppContext` synchronizes conference proposals, memberships, invitations and
  notifications from `/api/v1` after session/bootstrap and mutation flows.
- Conference creation, CFP publication, approval/rejection, reviewer invitation,
  invitation acceptance/decline and notification read actions call the API.
- Prototype seed records and later-phase paper/review/programme state remain on
  `localStorage`; UUID server records are not persisted as demo data.

Verification:
- Full `npm run verify`: 75/75 tests passed, web/API typechecks passed, frontend
  and API builds passed, and frontend bundle marker scan passed.
- `npm run db:status`: blocked because the configured Neon endpoint was
  unreachable from the current environment. PGlite migration/test execution
  and the 75-test suite passed.

### Phase 5 - Papers, private files, deadlines and anonymization (complete)

Backend status:
- Paper submission, updates, withdrawal, revision and camera-ready workflows.
- Co-author invitations with SHA-256-hashed opaque tokens and 7-day expiry.
- Server-side CFP submission and camera-ready deadline enforcement.
- Private file storage under `STORAGE_ROOT/papers/` with 0700 directories and
  0600 files. MIME, size and SHA-256 checksum validation is enforced.
- Author and conference Chair access checks for original private downloads.
- Separate original, revision, camera-ready and future anonymized file records;
  camera-ready files use public access, while original manuscripts remain private.
- PGlite integration coverage for submission, unverified/checksum rejection,
  deadlines, revision state, camera-ready transition, private downloads and
  co-author invitation hashing.

Frontend status:
- `src/services/paperApi.ts` provides base64 PDF upload encoding, checksum
  generation and paper/co-author API methods.
- `AppContext` submits, updates, revises, withdraws and uploads camera-ready
  server UUID papers through the API and synchronizes server papers into UI state.
- P-prefixed prototype papers remain on `localStorage`; no server UUID paper is
  fabricated or persisted as demo data.

Verification:
- Full `npm run verify`: 80/80 tests passed, web/API typechecks passed,
  frontend/API builds passed, and frontend bundle marker scan passed.
- `npm run db:status`: blocked because the configured Neon endpoint was
  unreachable from the current environment.

### Phase 6 - Bidding, assignments, reviews and decisions

- Bids, conflict-of-interest detection/overrides, assignment and workload
  management.
- Double-blind reviewer views, draft and submitted reviews, form criteria and
  scores, attestations and chair-only confidential comments.
- Decision drafting, release and author notification with audit trail.

### Phase 7 - Programme, communications and exports

- Session scheduling, programme publication, announcements.
- Notification centre, mail outbox/provider integration using delivery
  metadata only, reminders and background jobs.

### Phase 8 - Real AI assistance with provenance

- Replace hardcoded AI paths with provider-backed features behind server
  configuration, each producing a persisted advisory recommendation record.
- Keep on-device track suggestions as an option; require explicit human
  approval before AI output affects assignments, reviews or decisions.
- Store model/prompt version, input hash, input summary and output; never send
  secrets or unauthorized originals to third-party providers.

### Phase 9 - Frontend migration off localStorage

- Replace `AppContext` persistence with API calls and server state.
- Remove plaintext password storage, demo auto-login, fabricated invitation
  fallbacks and simulated verification/reset/2FA behavior.
- Clearly isolate any optional demo/seed tooling from production flows.

### Phase 10 - Hardening, multi-user testing and deployment

- Automated API integration tests for all endpoints and authorization matrix.
- Multi-user Playwright or equivalent end-to-end tests covering submission,
  review isolation, decisions and deadlines.
- Production deployment documentation for frontend and API, reverse proxy
  configuration, TLS, `trust proxy`, backups, migrations and observability.
