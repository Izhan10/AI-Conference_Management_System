import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  loginViaUi,
  makeUser,
  submitPaperViaUi,
  verifyViaUi,
} from '../helpers/app';
import { queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { latestCoAuthorInviteFor } from '../helpers/mail';
import { readState, requireState } from '../helpers/state';

test('I7: Unregistered co-author gets email invitation and is linked to paper after registering', async ({
  page,
}) => {
  test.setTimeout(180_000);

  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const conf2 = requireState(state.conferences?.conf2, 'conferences.conf2');

  const invitedUser = makeUser(
    'coauthor-new',
    'Noah Invited',
    'Northern Tech University',
    'Canada'
  );

  // Confirm email is NOT registered before submission
  expect(await queryOne('SELECT id FROM "User" WHERE email = $1', [invitedUser.email])).toBeNull();

  // 1. Author submits a paper to CONF2 listing the unregistered co-author
  await loginViaUi(page, author.email, author.password);
  const paperId = await submitPaperViaUi(page, {
    conferenceId: conf2.id,
    title: 'I7 Co-Author Email Invitation & Linking Study',
    abstract:
      'This manuscript verifies that adding an unregistered co-author sends an email invitation and links their account to the paper once they register.',
    keywords: 'coauthor, invitation, linking',
    track: 'Embodied AI & Foundation Models',
    paperType: 'Full Paper',
    coAuthors: [
      {
        email: invitedUser.email,
        name: invitedUser.name,
        affiliation: invitedUser.affiliation,
        country: invitedUser.country,
      },
    ],
    pdfMarker: 'I7-unregistered-coauthor',
  });

  // 2. Verify invitation email was written to the real file mail outbox
  const inviteMail = await latestCoAuthorInviteFor(invitedUser.email);
  expect(inviteMail.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

  const pendingInviteDb = await queryOne(
    'SELECT status, "paperId", email FROM "CoAuthorInvitation" WHERE "paperId" = $1 AND LOWER(email) = LOWER($2)',
    [paperId, invitedUser.email]
  );
  expect(pendingInviteDb).not.toBeNull();
  expect(pendingInviteDb.status).toBe('PENDING');

  // 3. Log out author, open the invitation link in a clean page, and register the new co-author through the real UI
  await page.context().clearCookies();
  await page.goto('about:blank');
  await page.goto(`/#${inviteMail.path}`);
  await expect(page.getByRole('heading', { name: /invited to co-author/i })).toBeVisible({
    timeout: 20_000,
  });

  await page.getByRole('link', { name: /Register with this e-mail/i }).click();
  await expect(page).toHaveURL(/#\/register\?/);
  await page.locator('label:has-text("Full name") + input').fill(invitedUser.name);
  await page.locator('label:text-is("Password") + input').fill(invitedUser.password);
  await page.locator('label:text-is("Confirm password") + input').fill(invitedUser.password);
  await page.locator('label:has-text("Affiliation") + input').fill(invitedUser.affiliation);
  await page.locator('label:has-text("Country") + input').fill(invitedUser.country);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/#\/verify-email/);

  // 4. Verify email using the 6-digit OTP from the outbox
  await verifyViaUi(page, invitedUser.email);

  // 5. Log in as the newly registered co-author (following the invitation link to complete linking)
  await loginViaUi(page, invitedUser.email, invitedUser.password);
  await page.goto(`/#${inviteMail.path}`);
  await expect(page.getByRole('heading', { name: /Paper linked to your account/i })).toBeVisible({
    timeout: 30_000,
  });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I7.png'), fullPage: true });

  // 6. Verify via API that the paper is now visible to the co-author with their userId linked
  const newUserRow = await queryOne('SELECT id FROM "User" WHERE email = $1', [invitedUser.email]);
  expect(newUserRow?.id).toBeTruthy();

  const apiRes = await page.request.get(`/api/v1/papers/${paperId}`);
  expect(apiRes.status()).toBe(200);
  const apiPaper = (await apiRes.json()).data.paper;
  const apiCoAuthor = apiPaper.authors.find(
    (a: any) => a.email.toLowerCase() === invitedUser.email.toLowerCase()
  );
  expect(apiCoAuthor).toBeTruthy();
  expect(apiCoAuthor.userId).toBe(newUserRow.id);

  // 7. Verify directly in DB: PaperAuthor.userId is linked & CoAuthorInvitation.status is ACCEPTED
  const paperAuthorRow = await queryOne(
    'SELECT "userId", name, affiliation, country FROM "PaperAuthor" WHERE "paperId" = $1 AND LOWER(email) = LOWER($2)',
    [paperId, invitedUser.email]
  );
  expect(paperAuthorRow).not.toBeNull();
  expect(paperAuthorRow.userId).toBe(newUserRow.id);

  const acceptedInviteDb = await queryOne(
    'SELECT status, "acceptedById" FROM "CoAuthorInvitation" WHERE "paperId" = $1 AND LOWER(email) = LOWER($2)',
    [paperId, invitedUser.email]
  );
  expect(acceptedInviteDb.status).toBe('ACCEPTED');
  expect(acceptedInviteDb.acceptedById).toBe(newUserRow.id);
});
