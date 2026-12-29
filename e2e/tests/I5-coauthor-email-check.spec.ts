import path from 'node:path';
import { expect, test } from '@playwright/test';
import { coAuthorBlock, loginViaUi, openSubmitFormForConference } from '../helpers/app';
import { queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { buildManuscriptPdf } from '../helpers/pdf';
import { readState, requireState } from '../helpers/state';

test('I5: Author adds a co-author by email and system checks whether that person is registered', async ({
  page,
}) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const regCoAuthor = requireState(state.users?.registeredCoAuthor, 'users.registeredCoAuthor');
  const conf2 = requireState(state.conferences?.conf2, 'conferences.conf2');
  const unregisteredEmail = 'unregistered.i5@e2e.aicms.test';

  // Confirm DB ground truth: one registered, one not registered
  expect(await queryOne('SELECT id FROM "User" WHERE email = $1', [regCoAuthor.email])).not.toBeNull();
  expect(await queryOne('SELECT id FROM "User" WHERE email = $1', [unregisteredEmail])).toBeNull();

  await loginViaUi(page, author.email, author.password);
  await openSubmitFormForConference(page, conf2.id);

  const pdf = await buildManuscriptPdf('I5-coauthor-check');
  await page
    .locator('input[type="file"][accept=".pdf,application/pdf"]')
    .setInputFiles({ name: 'I5-coauthor-check.pdf', mimeType: 'application/pdf', buffer: pdf });
  const continueStep1 = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueStep1).toBeEnabled({ timeout: 90_000 });
  await continueStep1.click();

  await expect(page.getByRole('heading', { name: 'Paper details' })).toBeVisible();

  // Check unregistered co-author first
  await page.getByRole('button', { name: '+ Add co-author' }).click();
  const unregBlock = coAuthorBlock(page, 0);
  await unregBlock.locator('input[type="email"]').fill(unregisteredEmail);
  await unregBlock.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(
    unregBlock.getByText(/not registered|invitation e-mail|no AICMS account/i)
  ).toBeVisible({ timeout: 10_000 });

  // Check registered co-author
  await page.getByRole('button', { name: '+ Add co-author' }).click();
  const regBlock = coAuthorBlock(page, 1);
  await regBlock.locator('input[type="email"]').fill(regCoAuthor.email);
  await regBlock.getByRole('button', { name: 'Check', exact: true }).click();

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I5.png'), fullPage: true });

  // The system must recognize that regCoAuthor is registered in AICMS
  await expect(
    regBlock.getByText(/Registered user found/i)
  ).toBeVisible({ timeout: 10_000 });
});
