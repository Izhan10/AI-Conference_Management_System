import path from 'node:path';
import { expect, test } from '@playwright/test';
import { loginViaUi, submitPaperViaUi } from '../helpers/app';
import { queryOne } from '../helpers/db';
import { SCREENSHOT_DIR } from '../helpers/env';
import { readState, requireState, writeState } from '../helpers/state';

test('I1: Author can upload a paper to a conference', async ({ page }) => {
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const conf1 = requireState(state.conferences?.conf1, 'conferences.conf1');

  await loginViaUi(page, author.email, author.password);

  const title = 'I1 Automated Manuscript Upload Study';
  const paperId = await submitPaperViaUi(page, {
    conferenceId: conf1.id,
    title,
    abstract:
      'This manuscript verifies that an authenticated author can upload a real PDF paper to a selected conference and persist metadata and file records.',
    keywords: 'upload, pdf, conference',
    track: 'Embodied AI & Foundation Models',
    paperType: 'Full Paper',
    pdfMarker: 'I1-manuscript',
  });

  // Visible screen check
  await expect(page.getByRole('heading', { name: /submitted/i })).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'I1.png'), fullPage: true });

  // API check
  const apiRes = await page.request.get(`/api/v1/papers/${paperId}`);
  expect(apiRes.status()).toBe(200);
  const apiJson = await apiRes.json();
  expect(apiJson.data.paper.title).toBe(title);
  expect(apiJson.data.paper.conferenceId).toBe(conf1.id);
  expect(apiJson.data.paper.status).toBe('SUBMITTED');
  expect(apiJson.data.paper.files.length).toBeGreaterThanOrEqual(1);

  // Database check
  const paperRow = await queryOne(
    'SELECT id, title, "conferenceId", status, "currentVersion" FROM "Paper" WHERE id = $1',
    [paperId]
  );
  expect(paperRow).not.toBeNull();
  expect(paperRow.title).toBe(title);
  expect(paperRow.conferenceId).toBe(conf1.id);
  expect(paperRow.status).toBe('SUBMITTED');

  const fileRow = await queryOne(
    'SELECT id, "originalFileName", "sizeBytes", sha256 FROM "PaperFile" WHERE "paperId" = $1 AND kind = $2',
    [paperId, 'ORIGINAL_MANUSCRIPT']
  );
  expect(fileRow).not.toBeNull();
  expect(fileRow.sizeBytes).toBeGreaterThan(0);
  expect(fileRow.sha256).toMatch(/^[a-f0-9]{64}$/i);

  writeState({
    papers: {
      i1Paper: { id: paperId, conferenceKey: 'conf1', title, authorKey: 'author' },
    },
  });
});
