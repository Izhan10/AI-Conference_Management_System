import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loginViaUi, submitPaperViaUi } from '../helpers/app';
import { query } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { readState, requireState, writeState } from '../helpers/state';

test('I2: Submitting makes user Author of that conference and supports multiple conferences', async ({
  page,
}) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const conf1 = requireState(state.conferences?.conf1, 'conferences.conf1');
  const conf2 = requireState(state.conferences?.conf2, 'conferences.conf2');

  await loginViaUi(page, author.email, author.password);

  // Confirm Author role in CONF1 from I1 submission
  const conf1Roles = await query(
    `SELECT ra.role
     FROM "ConferenceMembership" m
     JOIN "ConferenceRoleAssignment" ra ON ra."membershipId" = m.id
     WHERE m."userId" = $1 AND m."conferenceId" = $2 AND m.status = 'ACTIVE'`,
    [author.userId, conf1.id]
  );
  expect(conf1Roles.map((r) => r.role)).toContain('AUTHOR');

  // Submit a second paper to CONF2
  const conf2Title = 'I2 Multi-Conference Author Membership Study';
  const paper2Id = await submitPaperViaUi(page, {
    conferenceId: conf2.id,
    title: conf2Title,
    abstract:
      'This paper confirms that submitting to a second conference grants the user the Author role in both conferences independently.',
    keywords: 'roles, author, multi-conference',
    track: 'Embodied AI & Foundation Models',
    paperType: 'Full Paper',
    pdfMarker: 'I2-conf2-manuscript',
  });

  // DB check: user is now ACTIVE AUTHOR in BOTH conf1 and conf2
  const allAuthorConfs = await query(
    `SELECT m."conferenceId", ra.role
     FROM "ConferenceMembership" m
     JOIN "ConferenceRoleAssignment" ra ON ra."membershipId" = m.id
     WHERE m."userId" = $1 AND ra.role = 'AUTHOR' AND m.status = 'ACTIVE'`,
    [author.userId]
  );
  const authorConfIds = allAuthorConfs.map((r) => r.conferenceId);
  expect(authorConfIds).toContain(conf1.id);
  expect(authorConfIds).toContain(conf2.id);

  // UI check: Author dashboard lists both conferences under "My Author conferences"
  await page.goto('/#/author/dashboard');
  const myConfsCard = page.locator('div.card', { hasText: 'My Author conferences' });
  await expect(myConfsCard).toContainText(`${conf1.acronym} ${conf1.year}`);
  await expect(myConfsCard).toContainText(`${conf2.acronym} ${conf2.year}`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I2.png'), fullPage: true });

  // API check: papers exist across both conferences for this user
  const apiRes = await page.request.get('/api/v1/papers');
  expect(apiRes.status()).toBe(200);
  const apiJson = await apiRes.json();
  const apiConfIds = new Set(apiJson.data.papers.map((p: any) => p.conferenceId));
  expect(apiConfIds.has(conf1.id)).toBe(true);
  expect(apiConfIds.has(conf2.id)).toBe(true);

  writeState({
    papers: {
      i2Paper: { id: paper2Id, conferenceKey: 'conf2', title: conf2Title, authorKey: 'author' },
    },
  });
});
