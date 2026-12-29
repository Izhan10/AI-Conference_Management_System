import path from 'node:path';
import { expect, test } from '@playwright/test';
import { csrfTokenOf, loginViaUi } from '../helpers/app';
import { query, queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { readState, requireState } from '../helpers/state';

test('I4: Submitted paper can be updated before the deadline but not after (UI and API)', async ({
  page,
}) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const conf1 = requireState(state.conferences?.conf1, 'conferences.conf1');
  const i1Paper = requireState(state.papers?.i1Paper, 'papers.i1Paper');

  await loginViaUi(page, author.email, author.password);
  await page.goto('/#/author/dashboard');

  // Switch to CONF1 where i1Paper lives
  const confRow = page
    .locator('div.flex.flex-wrap.items-center.justify-between', {
      hasText: `${conf1.acronym} ${conf1.year} — ${conf1.name}`,
    })
    .first();
  const openBtn = confRow.getByRole('button', { name: 'Open', exact: true });
  if (await openBtn.isVisible()) {
    await openBtn.click();
  }

  // --- PART 1: BEFORE DEADLINE ---
  const updatedTitle = 'I1 Automated Manuscript Upload Study (Updated Before Deadline)';
  const row = page.locator('table.tbl tr', { hasText: i1Paper.title }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/author/papers/${i1Paper.id}/update$`));

  await page.locator('label:has-text("Title *") + input').fill(updatedTitle);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/author/papers/${i1Paper.id}$`), { timeout: 30000 });
  await expect(page.getByText(updatedTitle).first()).toBeVisible();

  // Verify saved update via API and DB
  const beforeApi = await page.request.get(`/api/v1/papers/${i1Paper.id}`);
  expect(beforeApi.status()).toBe(200);
  expect((await beforeApi.json()).data.paper.title).toBe(updatedTitle);

  const beforeDb = await queryOne('SELECT title, "currentVersion" FROM "Paper" WHERE id = $1', [
    i1Paper.id,
  ]);
  expect(beforeDb.title).toBe(updatedTitle);

  // --- PART 2: AFTER DEADLINE ---
  // ALLOWED SETUP SHORTCUT #2: Move CONF1's submission deadline to a past date in the TEST DB.
  await query(
    `UPDATE "CallForPapers"
     SET "submissionDeadline" = NOW() - INTERVAL '2 days'
     WHERE "conferenceId" = $1`,
    [conf1.id]
  );

  // Reload to fetch updated conference deadline from the backend, then re-select CONF1
  await page.reload();
  await page.goto('/#/author/dashboard');
  const confRowAfter = page
    .locator('div.flex.flex-wrap.items-center.justify-between', {
      hasText: `${conf1.acronym} ${conf1.year} — ${conf1.name}`,
    })
    .first();
  await expect(confRowAfter).toBeVisible({ timeout: 20000 });
  const openBtnAfter = confRowAfter.getByRole('button', { name: 'Open', exact: true });
  if (await openBtnAfter.isVisible()) {
    await openBtnAfter.click();
  }
  await expect(page.getByText(`${conf1.acronym} ${conf1.year} · submit, track and update your papers here`)).toBeVisible();

  await page.goto(`/#/author/papers/${i1Paper.id}/update`);
  await expect(page.getByText(/Updates are closed/i)).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I4.png'), fullPage: true });

  // Verify Update button is hidden on Author dashboard
  await page.goto('/#/author/dashboard');
  const closedRow = page.locator('table.tbl tr', { hasText: updatedTitle }).first();
  await expect(closedRow).toBeVisible();
  await expect(closedRow.getByRole('button', { name: 'Update', exact: true })).toHaveCount(0);

  // Verify API rejects PUT /api/v1/papers/:id after the deadline
  const csrf = await csrfTokenOf(page);
  const blockedRes = await page.request.put(`/api/v1/papers/${i1Paper.id}`, {
    headers: { 'x-csrf-token': csrf },
    data: { title: 'Should Be Rejected After Deadline' },
  });
  expect(blockedRes.status()).toBeGreaterThanOrEqual(400);
  expect(blockedRes.status()).toBeLessThan(500);

  // DB title must remain unchanged
  const afterDb = await queryOne('SELECT title FROM "Paper" WHERE id = $1', [i1Paper.id]);
  expect(afterDb.title).toBe(updatedTitle);
});
