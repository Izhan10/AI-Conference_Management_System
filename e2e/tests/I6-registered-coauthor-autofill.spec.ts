import path from 'node:path';
import { expect, test } from '@playwright/test';
import { coAuthorBlock, loginViaUi, openSubmitFormForConference } from '../helpers/app';
import { queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { buildManuscriptPdf } from '../helpers/pdf';
import { readState, requireState } from '../helpers/state';

test('I6: Registered co-author details are filled in automatically', async ({ page }) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const regCoAuthor = requireState(state.users?.registeredCoAuthor, 'users.registeredCoAuthor');
  const conf2 = requireState(state.conferences?.conf2, 'conferences.conf2');

  // Verify user exists in DB with expected profile fields
  const dbUser = await queryOne(
    'SELECT id, name, affiliation, country FROM "User" WHERE email = $1',
    [regCoAuthor.email]
  );
  expect(dbUser).not.toBeNull();

  await loginViaUi(page, author.email, author.password);
  await openSubmitFormForConference(page, conf2.id);

  const pdf = await buildManuscriptPdf('I6-registered-autofill');
  await page
    .locator('input[type="file"][accept=".pdf,application/pdf"]')
    .setInputFiles({ name: 'I6-registered-autofill.pdf', mimeType: 'application/pdf', buffer: pdf });
  const continueStep1 = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueStep1).toBeEnabled({ timeout: 90_000 });
  await continueStep1.click();

  await expect(page.getByRole('heading', { name: 'Paper details' })).toBeVisible();

  // Add registered co-author by email ONLY and click Check
  await page.getByRole('button', { name: '+ Add co-author' }).click();
  const block = coAuthorBlock(page, 0);
  await block.locator('input[type="email"]').fill(regCoAuthor.email);
  await block.getByRole('button', { name: 'Check', exact: true }).click();

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I6.png'), fullPage: true });

  // Expect Full name, Affiliation, and Country to be auto-filled from the database
  await expect(block.locator('label:has-text("Full name") + input')).toHaveValue(dbUser.name, {
    timeout: 10_000,
  });
  await expect(block.locator('label:has-text("Affiliation") + input')).toHaveValue(
    dbUser.affiliation,
    { timeout: 10_000 }
  );
  await expect(block.locator('label:has-text("Country") + input')).toHaveValue(dbUser.country, {
    timeout: 10_000,
  });
});
