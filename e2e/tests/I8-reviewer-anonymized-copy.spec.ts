import { randomBytes } from 'node:crypto';
import { expect, test, type Page, type Response } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  coAuthorBlock,
  ensureChairWorkspace,
  loginViaUi,
  makeUser,
  openSubmitFormForConference,
  registerAndVerifyViaUi,
  selectChairConference,
} from '../helpers/app';
import { query } from '../helpers/db';
import { waitForMail } from '../helpers/mail';
import { readState, requireState } from '../helpers/state';

interface FailedRequest {
  method: string;
  url: string;
  status: number | null;
  errorCode: string | null;
  errorMessage?: string;
}

interface ReviewerFileProbe {
  source: 'ui-download' | 'api-probe';
  url: string;
  status: number | null;
  errorCode: string | null;
  errorMessage?: string;
  uiState: string;
}

const pathOf = (rawUrl: string): string => {
  const parsed = new URL(rawUrl);
  return `${parsed.pathname}${parsed.search}`;
};

const errorFromResponse = async (
  response: Response
): Promise<{ errorCode: string | null; errorMessage?: string }> => {
  try {
    const body = await response.json();
    return {
      errorCode: typeof body?.error?.code === 'string' ? body.error.code : null,
      ...(typeof body?.error?.message === 'string' ? { errorMessage: body.error.message } : {}),
    };
  } catch {
    return { errorCode: null };
  }
};

const trackFailedRequests = (page: Page) => {
  const failed: FailedRequest[] = [];
  const pending: Promise<void>[] = [];

  page.on('response', (response) => {
    if (response.status() < 400) return;
    pending.push(
      (async () => {
        const details = await errorFromResponse(response);
        failed.push({
          method: response.request().method(),
          url: pathOf(response.url()),
          status: response.status(),
          ...details,
        });
      })()
    );
  });

  page.on('requestfailed', (request) => {
    failed.push({
      method: request.method(),
      url: pathOf(request.url()),
      status: null,
      errorCode: 'REQUEST_FAILED',
      ...(request.failure()?.errorText ? { errorMessage: request.failure()!.errorText } : {}),
    });
  });

  return {
    failed,
    flush: async () => {
      await Promise.allSettled(pending);
      return failed;
    },
  };
};

const buildTwoMegabyteThreePagePdf = async (
  authorName: string,
  authorEmail: string,
  coAuthorName: string,
  coAuthorEmail: string
): Promise<Buffer> => {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const first = doc.addPage([612, 792]);
  first.drawText('Double-Blind Reviewer Copy Reproduction Study', {
    x: 72,
    y: 720,
    size: 18,
    font: bold,
    maxWidth: 468,
  });
  first.drawText(`${authorName} and ${coAuthorName}`, { x: 72, y: 684, size: 12, font: regular });
  first.drawText('Metro Institute and Pacific Research Lab', { x: 72, y: 666, size: 11, font: regular });
  first.drawText(`${authorEmail}, ${coAuthorEmail}`, { x: 72, y: 648, size: 10, font: regular });
  first.drawText('Abstract', { x: 72, y: 610, size: 12, font: bold });
  first.drawText(
    'This three page manuscript is a reproduction fixture for the double-blind reviewer copy workflow. It contains identifying author and co-author names, affiliations, and e-mail addresses on page one.',
    { x: 72, y: 590, size: 10, font: regular, maxWidth: 468, lineHeight: 14 }
  );

  const second = doc.addPage([612, 792]);
  second.drawText('1. Introduction', { x: 72, y: 720, size: 12, font: bold });
  second.drawText(
    'The second page contains only non-identifying body text so that it can be copied unchanged into the review copy.',
    { x: 72, y: 696, size: 10, font: regular, maxWidth: 468, lineHeight: 14 }
  );

  const third = doc.addPage([612, 792]);
  third.drawText('2. Evaluation', { x: 72, y: 720, size: 12, font: bold });
  third.drawText(
    'The third page is also non-identifying body text. An attached random byte payload brings the uploaded manuscript to approximately two megabytes without changing the three visible pages.',
    { x: 72, y: 696, size: 10, font: regular, maxWidth: 468, lineHeight: 14 }
  );

  doc.setTitle('Double-Blind Reviewer Copy Reproduction Study');
  doc.setAuthor(`${authorName}; ${coAuthorName}`);
  doc.setCreator('AICMS reproduction fixture');
  doc.setProducer('AICMS reproduction fixture');
  doc.attach(randomBytes(2_100_000), 'size-padding.bin', {
    mimeType: 'application/octet-stream',
    description: 'Incompressible payload used to reach approximately 2 MB.',
  });

  const bytes = await doc.save();
  return Buffer.from(bytes);
};

const firstVisible = async (page: Page, selectors: string[]): Promise<string[]> => {
  const found: string[] = [];
  for (const selector of selectors) {
    const texts = await page.locator(selector).allTextContents().catch(() => []);
    found.push(...texts.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean));
  }
  return Array.from(new Set(found)).slice(-12);
};

test('I7: reviewer can open the anonymized copy of a 2 MB submission', async ({ page }) => {
  test.setTimeout(420_000);

  const tracker = trackFailedRequests(page);
  const state = readState();
  const author = requireState(state.users?.author, 'users.author');
  const chair = requireState(state.chair, 'chair');
  const conf = requireState(state.conferences?.conf1, 'conferences.conf1');

  const marker = Date.now().toString(36);
  const title = `Double-Blind Reviewer Copy Reproduction ${marker}`;
  const coAuthor = {
    name: 'Quinn Coauthor',
    email: `quinn.coauthor.${marker}@e2e.aicms.test`,
    affiliation: 'Pacific Research Lab',
    country: 'Japan',
  };
  const abstract =
    'This manuscript verifies that a large submission with identifying author information on page one produces an anonymized reviewer copy that the assigned reviewer can download.';
  const keywords = 'double blind, anonymization, reviewer copy';
  const track = 'Embodied AI & Foundation Models';
  const paperType = 'Full Paper';

  const reviewer = makeUser(
    `reviewer-copy-${marker}`,
    'Dr. Rita Reviewer',
    'Review Institute',
    'Canada'
  );

  const pdf = await buildTwoMegabyteThreePagePdf(
    author.name,
    author.email,
    coAuthor.name,
    coAuthor.email
  );
  expect(await PDFDocument.load(pdf).then((doc) => doc.getPageCount())).toBe(3);
  expect(pdf.length).toBeGreaterThanOrEqual(2_000_000);
  console.log(
    `STEP1_FIXTURE ${JSON.stringify({ pages: 3, sizeBytes: pdf.length, author: author.name, coAuthor: coAuthor.name })}`
  );

  let paperId: string | null = null;
  let reviewerRegistered = false;
  let assignmentAttempted = false;
  let reviewerFlowState = 'not reached';
  let reviewerFileProbe: ReviewerFileProbe | null = null;

  // 1. Author submits a generated 2 MB, 3-page PDF with one co-author.
  await loginViaUi(page, author.email, author.password);
  await openSubmitFormForConference(page, conf.id);
  await page
    .locator('input[type="file"][accept=".pdf,application/pdf"]')
    .setInputFiles({ name: `reproduction-${marker}.pdf`, mimeType: 'application/pdf', buffer: pdf });

  const continueStep1 = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueStep1).toBeEnabled({ timeout: 120_000 });
  await continueStep1.click();
  await expect(page.getByRole('heading', { name: 'Paper details' })).toBeVisible({ timeout: 20_000 });

  await page.locator('label:has-text("Paper title") + input').fill(title);
  await page.locator('label:has-text("Abstract") + textarea').fill(abstract);
  await page.locator('label:has-text("Keywords") + input').fill(keywords);
  await page.locator('label:has-text("Track") + select').selectOption({ label: track });
  await page.locator('label:has-text("Paper type") + select').selectOption({ label: paperType });

  const coAuthorAlreadyExtracted = (await coAuthorBlock(page, 0).count()) > 0;
  if (!coAuthorAlreadyExtracted) {
    await page.getByRole('button', { name: '+ Add co-author' }).click();
  }
  const coAuthorFields = coAuthorBlock(page, 0);
  await coAuthorFields.locator('input[type="email"]').fill(coAuthor.email);
  await coAuthorFields.locator('label:has-text("Full name") + input').fill(coAuthor.name);
  await coAuthorFields.locator('label:has-text("Affiliation") + input').fill(coAuthor.affiliation);
  await coAuthorFields.locator('label:has-text("Country") + input').fill(coAuthor.country);

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Confirm submission' }).click();

  const submissionSucceeded = await page
    .waitForURL(/#\/author\/submit\/success\?id=/, { timeout: 60_000 })
    .then(() => true)
    .catch(() => false);

  if (submissionSucceeded) {
    const url = new URL(page.url().replace('#/', ''));
    paperId = url.searchParams.get('id');
  }
  const submissionUiMessages = submissionSucceeded
    ? []
    : await firstVisible(page, ['[role="alert"]', '[role="status"]', '.toast', '.alert']);

  if (paperId) {
    // 2a. Register and verify a Reviewer account, then have the Chair invite them.
    await page.context().clearCookies();
    await page.goto('about:blank');
    await registerAndVerifyViaUi(page, reviewer);
    reviewerRegistered = true;

    await loginViaUi(page, chair.email, chair.password);
    await ensureChairWorkspace(page);
    await selectChairConference(page, conf.acronym, conf.year);
    await page.goto('/#/chair/committee');
    await expect(
      page.getByRole('heading', { name: /Program Committee & Reviewer Pool/i })
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Invite Reviewers' }).click();
    await page.locator('label:has-text("Candidate Email") + input').fill(reviewer.email);
    await page.locator('label:has-text("Candidate Name") + input').fill(reviewer.name);
    await page.getByRole('button', { name: 'Dispatch Invitation' }).click();

    const inviteMail = await waitForMail(
      (message) =>
        message.to.toLowerCase() === reviewer.email.toLowerCase() &&
        message.text.includes('/#/invite/'),
      30_000
    );
    const inviteMatch = inviteMail.text.match(/#(\/invite\/[A-Za-z0-9_-]+)/);
    if (!inviteMatch) throw new Error('Reviewer invitation link was not found in the outbox mail.');
    const invitePath = inviteMatch[1];

    // 2b. Reviewer accepts the invitation, activating the Reviewer role.
    await loginViaUi(page, reviewer.email, reviewer.password);
    await page.goto(`/#${invitePath}`);
    await expect(page.getByRole('heading', { name: 'Program Committee Invitation' })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Accept Review Invitation' }).click();
    await page.getByRole('button', { name: 'Confirm & Activate' }).click();
    await expect(page).toHaveURL(/#\/invite\/.+\/accepted/, { timeout: 30_000 });

    // 3. Chair assigns the reviewer to the submitted paper.
    await loginViaUi(page, chair.email, chair.password);
    await ensureChairWorkspace(page);
    await selectChairConference(page, conf.acronym, conf.year);
    await page.goto(`/#/chair/assignment?paper=${encodeURIComponent(paperId)}`);
    await expect(page.getByRole('heading', { name: 'Reviewer Assignment' })).toBeVisible({
      timeout: 20_000,
    });
    const candidateRow = page.locator('tbody tr', { hasText: reviewer.name }).first();
    await expect(candidateRow).toBeVisible({ timeout: 20_000 });
    const assignResponsePromise = page
      .waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `/api/v1/conferences/${conf.id}/assignments`,
        { timeout: 20_000 }
      )
      .catch(() => null);
    assignmentAttempted = true;
    await candidateRow.getByRole('button', { name: 'Assign', exact: true }).click();
    await assignResponsePromise;
    await page.waitForTimeout(1_000);

    // 4. Reviewer opens the paper and attempts to download the review file.
    await loginViaUi(page, reviewer.email, reviewer.password);
    await page.goto('/#/reviewer/assigned');
    await expect(page.getByRole('heading', { name: 'Assigned Papers' })).toBeVisible({
      timeout: 20_000,
    });
    const assignedPaperButton = page.getByRole('button', { name: title, exact: true });
    const listedForReviewer = await assignedPaperButton
      .waitFor({ state: 'visible', timeout: 12_000 })
      .then(() => true)
      .catch(() => false);

    if (listedForReviewer) {
      await assignedPaperButton.click();
      await expect(page).toHaveURL(
        new RegExp(`#/reviewer/papers/${paperId}/summary`),
        { timeout: 20_000 }
      );
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible({
        timeout: 20_000,
      });

      const downloadButton = page.getByRole('button', { name: 'Download PDF', exact: true });
      const downloadEnabled = await downloadButton.isEnabled().catch(() => false);
      if (downloadEnabled) {
        const fileResponsePromise = page
          .waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                `/api/v1/reviewer/papers/${paperId}/file` &&
              response.request().method() === 'GET',
            { timeout: 20_000 }
          )
          .catch(() => null);
        await downloadButton.click();
        const fileResponse = await fileResponsePromise;
        if (fileResponse) {
          const details = await errorFromResponse(fileResponse);
          reviewerFileProbe = {
            source: 'ui-download',
            url: `/api/v1/reviewer/papers/${paperId}/file`,
            status: fileResponse.status(),
            ...details,
            uiState: 'Reviewer clicked Download PDF on the summary page.',
          };
        } else {
          const toastTexts = await firstVisible(page, ['[role="alert"]', '[role="status"]', '.toast']);
          reviewerFileProbe = {
            source: 'ui-download',
            url: `/api/v1/reviewer/papers/${paperId}/file`,
            status: null,
            errorCode: 'NO_RESPONSE',
            uiState: `Download click produced no file response. UI messages: ${toastTexts.join(' | ')}`,
          };
        }
      } else {
        reviewerFlowState = 'Download PDF button is disabled on the reviewer summary page.';
      }
    } else {
      reviewerFlowState = 'Paper is not listed on the reviewer Assigned Papers page.';
    }

    if (!reviewerFileProbe) {
      const apiResponse = await page.request.get(
        `/api/v1/reviewer/papers/${encodeURIComponent(paperId)}/file`
      );
      let details: { errorCode: string | null; errorMessage?: string } = { errorCode: null };
      try {
        const body = await apiResponse.json();
        details = {
          errorCode: typeof body?.error?.code === 'string' ? body.error.code : null,
          ...(typeof body?.error?.message === 'string' ? { errorMessage: body.error.message } : {}),
        };
      } catch {
        // A successful download is a PDF, not JSON.
      }
      reviewerFileProbe = {
        source: 'api-probe',
        url: `/api/v1/reviewer/papers/${paperId}/file`,
        status: apiResponse.status(),
        ...details,
        uiState: reviewerFlowState,
      };
    }
  }

  // 5. Collect database evidence from the separate test database.
  const paperRow = paperId
    ? { id: paperId }
    : (
        await query('SELECT id FROM "Paper" WHERE title = $1', [title])
      )[0] ?? null;

  const paperFileRows = paperId
    ? await query(
        `SELECT kind, "accessClass", "anonymizationStatus", "anonymizationWarning",
                "authorBlockFound", "originalFileName", "sizeBytes"
           FROM "PaperFile"
          WHERE "paperId" = $1
          ORDER BY "createdAt" ASC`,
        [paperId]
      )
    : [];

  const assignmentRows = paperId
    ? await query(
        `SELECT a.id, a.status, a."reviewerId", u.email AS "reviewerEmail"
           FROM "Assignment" a
           JOIN "User" u ON u.id = a."reviewerId"
          WHERE a."paperId" = $1
            AND LOWER(u.email) = LOWER($2)`,
        [paperId, reviewer.email]
      )
    : [];

  const failedRequests = await tracker.flush();

  console.log(
    `STEP1_REPORT ${JSON.stringify(
      {
        paperId,
        paperExists: Boolean(paperRow),
        failedRequests,
        paperFileRows,
        assignmentRows,
        assignmentAttempted,
        reviewerRegistered,
        reviewerFileProbe,
        submissionSucceeded,
        submissionUiMessages,
      },
      null,
      2
    )}`
  );

  expect(paperId, 'The 2 MB submission should create a paper').not.toBeNull();
  expect(reviewerFileProbe, 'The reviewer should attempt to open the review file').not.toBeNull();
  expect(reviewerFileProbe?.status, 'The reviewer should receive the anonymized copy').toBe(200);
});
