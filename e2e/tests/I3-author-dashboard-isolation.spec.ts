import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loginViaUi } from '../helpers/app';
import { queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { readState, requireState } from '../helpers/state';

test('I3: Author dashboard shows count, details, status, and info for the selected conference only', async ({
  page,
}) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const conf1 = requireState(state.conferences?.conf1, 'conferences.conf1');
  const conf2 = requireState(state.conferences?.conf2, 'conferences.conf2');
  const i1Paper = requireState(state.papers?.i1Paper, 'papers.i1Paper');
  const i2Paper = requireState(state.papers?.i2Paper, 'papers.i2Paper');

  // DB ground truth counts for this author per conference
  const c1CountRow = await queryOne(
    `SELECT count(*)::int AS n FROM "Paper" p
     WHERE p."conferenceId" = $1
       AND (p."submitterId" = $2 OR EXISTS (
         SELECT 1 FROM "PaperAuthor" pa WHERE pa."paperId" = p.id AND LOWER(pa.email) = LOWER($3)
       ))`,
    [conf1.id, author.userId, author.email]
  );
  const c2CountRow = await queryOne(
    `SELECT count(*)::int AS n FROM "Paper" p
     WHERE p."conferenceId" = $1
       AND (p."submitterId" = $2 OR EXISTS (
         SELECT 1 FROM "PaperAuthor" pa WHERE pa."paperId" = p.id AND LOWER(pa.email) = LOWER($3)
       ))`,
    [conf2.id, author.userId, author.email]
  );

  await loginViaUi(page, author.email, author.password);
  await page.goto('/#/author/dashboard');

  const openConf = async (acronym: string, year: number, expectedName: string) => {
    const confRow = page
      .locator('div.flex.flex-wrap.items-center.justify-between', {
        hasText: `${acronym} ${year} — ${expectedName}`,
      })
      .first();
    await expect(confRow).toBeVisible();
    const openBtn = confRow.getByRole('button', { name: 'Open', exact: true });
    if (await openBtn.isVisible()) {
      await openBtn.click();
    }
    await expect(page.getByText(`${acronym} ${year} · submit, track and update your papers here`)).toBeVisible();
  };

  // Select CONF1 and verify ONLY CONF1 paper, count, status, and info appear in the table/stats
  await openConf(conf1.acronym, conf1.year, conf1.name);
  const countCard1 = page.locator('div.card', { hasText: 'Papers submitted' }).first();
  await expect(countCard1).toContainText(String(c1CountRow.n));
  await expect(countCard1).toContainText(`${conf1.acronym} ${conf1.year}`);
  const papersTable = page.locator('table.tbl');
  await expect(papersTable).toContainText(i1Paper.title);
  await expect(papersTable).toContainText('Submitted');
  await expect(papersTable).not.toContainText(i2Paper.title);

  // Switch to CONF2 and verify ONLY CONF2 paper, count, status, and info appear
  await openConf(conf2.acronym, conf2.year, conf2.name);
  const countCard2 = page.locator('div.card', { hasText: 'Papers submitted' }).first();
  await expect(countCard2).toContainText(String(c2CountRow.n));
  await expect(countCard2).toContainText(`${conf2.acronym} ${conf2.year}`);
  await expect(papersTable).toContainText(i2Paper.title);
  await expect(papersTable).toContainText('Submitted');
  await expect(papersTable).not.toContainText(i1Paper.title);

  // API check confirms filtered endpoint returns only selected conference papers
  const apiRes1 = await page.request.get(`/api/v1/papers?conferenceId=${conf1.id}`);
  expect(apiRes1.status()).toBe(200);
  const apiJson1 = await apiRes1.json();
  expect(apiJson1.data.papers.length).toBe(c1CountRow.n);
  expect(apiJson1.data.papers.every((p: any) => p.conferenceId === conf1.id)).toBe(true);

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I3.png'), fullPage: true });
});
