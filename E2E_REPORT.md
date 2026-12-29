# E2E Test Report — Requirements I1 to I7

**Date:** 2026-12-29  
**Command:** `npm run test:e2e`  
**Stack tested:** React/Vite frontend (`http://127.0.0.1:3100`) + Node/Express/Prisma backend (`http://127.0.0.1:4100`) + separate PostgreSQL test database (`TEST_DATABASE_URL` in `.env.e2e`, verified separate from main DB; no secrets printed) + `MAIL_TRANSPORT=file` (`e2e/.runtime/mail-outbox`).  
**Playwright HTML report:** `e2e/playwright-report/index.html`  
**Application code changes:** None. All real failures remain `FAIL`.

## Prior State Found Before Testing

Before this run, **none of I1–I7 had been tested**:
- No `*.spec.ts` files, no `playwright.config.ts`, no `"test:e2e"` npm script, no screenshots, and no `E2E_REPORT.md` existed.
- Setup pieces already present: `@playwright/test` (`^1.66.1`) and Chromium installed, `.env.e2e` with a separate `TEST_DATABASE_URL`, and helper/script files under `e2e/helpers/` and `e2e/scripts/`.

## Allowed Setup Shortcuts Used

1. **Admin role grant (`e2e/tests/00-setup.spec.ts`):** Registered and e-mail-verified `admin@e2e.aicms.test` through the real UI and file mail outbox, then inserted `('ADMIN')` into `"UserSystemRole"` in the **test database only** (equivalent to `npm run admin:bootstrap`, since there is intentionally no HTTP endpoint for admin privilege escalation).
2. **Passed submission deadline (`e2e/tests/I4-update-deadline.spec.ts`):** After verifying before-deadline updates through the real UI, API, and DB, updated `"CallForPapers"."submissionDeadline"` for `E2EA` to `NOW() - INTERVAL '2 days'` (`2026-12-27`) in the **test database only** to test post-deadline enforcement.

All other users (`chair`, `author`, `registeredCoAuthor`, `invitedUser`), both conferences (`E2EA 2027`, `E2EB 2027`), Admin approvals, CFP saves, paper uploads, and co-author invitation acceptance were performed through the real UI and file mail outbox.

## Summary Results (Two Clean Runs)

Both clean runs executed from a freshly truncated test database (39 public tables truncated via `e2e/scripts/reset-db.mjs`) and cleared outbox/storage/state. Results were **100% identical** across both runs:

| Test | Requirement | Run 1 | Run 2 | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| `00-setup` | Bootstrap users & two approved conferences | pass (95.2s) | pass (97.4s) | PASS | `e2e/playwright-report/index.html` |
| **I1** | An Author can upload a paper to a conference. | pass (28.4s) | pass (32.2s) | **PASS** | `e2e/screenshots/I1.png` |
| **I2** | Submitting a paper makes the user an Author of that conference, and a user can be an Author in several conferences. | pass (29.7s) | pass (33.2s) | **PASS** | `e2e/screenshots/I2.png` |
| **I3** | The Author dashboard shows the paper count, paper details, submission status and conference information for the selected conference only. | pass (13.3s) | pass (13.9s) | **PASS** | `e2e/screenshots/I3.png` |
| **I4** | A submitted paper can be updated before the deadline but not after it (check both the UI and the API). | fail (44.7s) | fail (44.1s) | **FAIL** | `e2e/screenshots/I4.png`, `e2e/test-results/I4-update-deadline-I4-Subm-c1d18-e-but-not-after-UI-and-API--requirements/trace.zip` |
| **I5** | An Author adds a co-author by e-mail and the system checks whether that person is registered. | fail (31.1s) | fail (30.3s) | **FAIL** | `e2e/screenshots/I5.png`, `e2e/test-results/I5-coauthor-email-check-I5-0186e-r-that-person-is-registered-requirements/trace.zip` |
| **I6** | A registered co-author's details are filled in automatically. | fail (26.5s) | fail (25.9s) | **FAIL** | `e2e/screenshots/I6.png`, `e2e/test-results/I6-registered-coauthor-aut-da613-are-filled-in-automatically-requirements/trace.zip` |
| **I7** | An unregistered co-author gets an e-mail invitation, and after registering, their details are linked to the paper. | pass (60.2s) | pass (60.5s) | **PASS** | `e2e/screenshots/I7.png` |

## Detailed Findings

### I1 — PASS
- **What was checked:** Author logs in, navigates through `Conferences` → `Submit paper` for `E2EA 2027`, uploads a real byte-unique PDF generated with `pdf-lib`, enters metadata manually (title, abstract, keywords, track `Embodied AI & Foundation Models`, `Full Paper`), and submits. Verified confirmation screen, `GET /api/v1/papers/:id` (`200`, `SUBMITTED`, file metadata present), and PostgreSQL `"Paper"` and `"PaperFile"` rows (`ORIGINAL_MANUSCRIPT`, valid size and SHA-256).
- **Evidence:** `e2e/screenshots/I1.png`

### I2 — PASS
- **What was checked:** Confirmed in PostgreSQL (`"ConferenceMembership"` + `"ConferenceRoleAssignment"`) that submitting to `E2EA 2027` created an `ACTIVE` `AUTHOR` role for `E2EA`. Then submitted a second paper to `E2EB 2027` and verified `ACTIVE` `AUTHOR` roles exist in both `E2EA` and `E2EB` in the DB, both appear under `"My Author conferences (current and past)"` in the UI, and `GET /api/v1/papers` returns papers from both conferences.
- **Evidence:** `e2e/screenshots/I2.png`

### I3 — PASS
- **What was checked:** Switched between `E2EA 2027` and `E2EB 2027` on `/#/author/dashboard`. Verified the `Papers submitted` count card, conference label, paper title, and `Submitted` status match PostgreSQL ground-truth counts for the selected conference only, and the other conference's paper is excluded from the table. Verified `GET /api/v1/papers?conferenceId=<id>` returns only papers belonging to that conference.
- **Evidence:** `e2e/screenshots/I3.png`

### I4 — FAIL
- **What was checked:**
  1. **Before deadline (passed):** Updated paper title through the UI (`Update` button → `/#/author/papers/:id/update` → `Save changes`), verified updated title on screen, via `GET /api/v1/papers/:id`, and in PostgreSQL `"Paper"`.
  2. **After deadline (failed on UI):** Moved `E2EA`'s `submissionDeadline` to `2026-12-27` (2 days before today, `2026-12-29`) in the test DB, reloaded, re-selected `E2EA 2027`, and opened `/#/author/papers/:id/update`.
- **Reason for failure:** Instead of locking updates, the UI rendered `"You can update this paper until 2026-12-27. After that date this page is locked."` with the full editable form and `Save changes` button still enabled. Root cause observed in source (`src/store/AppContext.tsx:853`): `simulatedCurrentDate` defaults to `'2026-11-09'`, so the UI evaluates `'2026-11-09' > '2026-12-27'` as `false`. Because the UI assertion failed before the API check line, the post-deadline API `PUT /api/v1/papers/:id` check did not execute in the automated test.
- **Evidence:** `e2e/screenshots/I4.png`, `e2e/test-results/I4-update-deadline-I4-Subm-c1d18-e-but-not-after-UI-and-API--requirements/trace.zip`

### I5 — FAIL
- **What was checked:** Confirmed in PostgreSQL that `coauthor-reg@e2e.aicms.test` exists and `unregistered.i5@e2e.aicms.test` does not. In the submission wizard, added both by e-mail and clicked `Check` for each.
- **Reason for failure:** For the **unregistered** e-mail, the UI correctly reported `"Not registered yet..."`. For the **registered** e-mail (`coauthor-reg@e2e.aicms.test`), the UI **also** reported `"Not registered yet — enter the full name below. We will e-mail an invitation to register when you submit, and the rest of their details are linked after they register."` Root cause observed in source (`src/pages/author/AuthorSubmitPage.tsx:453`): `handleCheckCoAuthor` searches only the client-side `users` array (`users.find(...)`) instead of calling a backend lookup endpoint.
- **Evidence:** `e2e/screenshots/I5.png`, `e2e/test-results/I5-coauthor-email-check-I5-0186e-r-that-person-is-registered-requirements/trace.zip`

### I6 — FAIL
- **What was checked:** Added registered user `coauthor-reg@e2e.aicms.test` (`Dr. Maya Registered`, `Pacific Research Lab`, `Japan`) by e-mail only in the submission wizard and clicked `Check`.
- **Reason for failure:** Because the lookup in I5 fails to find the registered user, the `Full name` input stayed empty (`""`) instead of auto-filling `"Dr. Maya Registered"` (expected from `"User"` table).
- **Evidence:** `e2e/screenshots/I6.png`, `e2e/test-results/I6-registered-coauthor-aut-da613-are-filled-in-automatically-requirements/trace.zip`

### I7 — PASS
- **What was checked:** Author submitted a paper to `E2EB 2027` with unregistered co-author `coauthor-new@e2e.aicms.test`. Verified an invitation e-mail containing `/#/invite/co-author/<43-char-token>` arrived in `e2e/.runtime/mail-outbox` and `"CoAuthorInvitation".status` was `PENDING`. Cleared session, opened the invitation link, registered `coauthor-new@e2e.aicms.test` through the real UI, verified their 6-digit OTP from the file mail outbox, logged in, and opened the invitation link to complete linking. Verified `"Paper linked to your account"` on screen, `GET /api/v1/papers/:id` shows the co-author's `userId` linked, and PostgreSQL confirms `"PaperAuthor"."userId"` is set and `"CoAuthorInvitation"."status" = 'ACCEPTED'`.
- **Evidence:** `e2e/screenshots/I7.png`

## Test Script Fixes Made (No Application Code Changed)

1. `e2e/scripts/run-suite.mjs`: Invoked `tsx` and `vite` and `playwright` JS entrypoints via `process.execPath` without `shell: true`, fixing Windows path-splitting caused by spaces/parentheses in the workspace directory name.
2. `e2e/scripts/run-suite.mjs` & `playwright.config.ts`: Used `http://127.0.0.1:3100` consistently to match Vite's `--host 127.0.0.1`.
3. `e2e/helpers/app.ts` (`verifyViaUi`): Used `{ name: 'Email verified', exact: true }` to avoid strict-mode collision with the `Email Verified` toast heading.
4. `e2e/helpers/app.ts` (`proposeConferenceViaUi`): Used `.last()` on `Review & Submit` to target the forward button rather than the Step 03 header tab.
5. `e2e/helpers/app.ts` (`loginViaUi`): Cleared cookies and navigated through `about:blank` before `/#/login` so the SPA resets previous in-memory session state, and waited for `networkidle`.
6. `e2e/helpers/app.ts` (`ensureChairWorkspace`): Clicked the `Switch workspace` button on the empty Author workspace gate.
7. `e2e/helpers/app.ts` (`publishCfpViaUi`): Waited for transient `Active context:` toast to dismiss and clicked `getByRole('link', { name: /Call for Papers/ })` (it is a link, not a button).
8. `e2e/helpers/app.ts` (`openSubmitFormForConference`): Navigated via the sidebar `Conferences` button and clicked `Submit paper` on the conference card, and matched heading `'Submit paper'` (exact app heading text).
9. `e2e/tests/I1`, `I2`, `I7`: Changed track label from nonexistent `'Main Track'` to the app's real default track `'Embodied AI & Foundation Models'`.
10. `e2e/tests/I2`: Scoped conference visibility assertions to the `My Author conferences` card instead of matching a hidden `<option>` inside the dropdown.
11. `e2e/tests/I4`: Re-selected `E2EA 2027` after `page.reload()` because the app defaulted back to `E2EB 2027`.
12. `e2e/tests/I7`: Navigated through `about:blank` after clearing cookies before opening the co-author invitation link so the author session did not remain in React state.
