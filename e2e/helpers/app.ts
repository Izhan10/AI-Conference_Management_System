import { expect, type Page } from '@playwright/test';
import { latestOtpFor } from './mail';
import { buildManuscriptPdf } from './pdf';

export interface TestUser {
  name: string;
  email: string;
  password: string;
  affiliation: string;
  country: string;
}

export const TEST_PASSWORD = 'E2e-Test-Passw0rd!';

export const makeUser = (key: string, name: string, affiliation: string, country: string): TestUser => ({
  name,
  email: `${key}@e2e.aicms.test`,
  password: TEST_PASSWORD,
  affiliation,
  country,
});

/** Registers a brand-new account through the real registration form. */
export const registerViaUi = async (page: Page, user: TestUser): Promise<void> => {
  await page.goto('/#/register');
  await page.locator('label:has-text("Full name") + input').fill(user.name);
  await page.locator('label:text-is("Email") + input').fill(user.email);
  await page.locator('label:text-is("Password") + input').fill(user.password);
  await page.locator('label:text-is("Confirm password") + input').fill(user.password);
  await page.locator('label:has-text("Affiliation") + input').fill(user.affiliation);
  await page.locator('label:has-text("Country") + input').fill(user.country);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/#\/verify-email/);
};

/** Enters the 6-digit code that the server e-mailed to the file outbox. */
export const verifyViaUi = async (page: Page, email: string): Promise<void> => {
  const code = await latestOtpFor(email);
  await expect(page.locator('#verify-email')).toBeVisible();
  await page.locator('#verify-email').fill(email);
  await page.locator('#verify-code').fill(code);
  await page.getByRole('button', { name: 'Verify e-mail' }).click();
  await expect(page.getByRole('heading', { name: 'Email verified', exact: true })).toBeVisible({ timeout: 20000 });
};

export const registerAndVerifyViaUi = async (page: Page, user: TestUser): Promise<void> => {
  await registerViaUi(page, user);
  await verifyViaUi(page, user.email);
};

/** Signs in through the real login form and waits for the workspace to load. */
export const loginViaUi = async (page: Page, email: string, password: string): Promise<void> => {
  await page.context().clearCookies();
  await page.goto('about:blank');
  await page.goto('/#/login');
  await page.locator('label:text-is("Email") + input').fill(email);
  await page.locator('label:text-is("Password") + input').fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(/#\/(author|chair|reviewer|admin|requests|invite)/, { timeout: 30000 });
  // Wait for post-login redirect/workspace hydration to settle before navigating
  await page.waitForLoadState('networkidle');
};

export interface ConferenceSpec {
  name: string;
  acronym: string;
  year: number;
  contactEmail: string;
  deadlines: {
    submission: string;
    bidding: string;
    review: string;
    notification: string;
    cameraReady: string;
  };
}

/** Proposes a conference through the 3-step charter form (any verified non-admin user). */
export const proposeConferenceViaUi = async (page: Page, spec: ConferenceSpec): Promise<void> => {
  await page.goto('/#/requests/new');
  await page.locator('label:has-text("Conference Full Name") + input').fill(spec.name);
  await page.locator('label:has-text("Acronym") + input').fill(spec.acronym);
  await page.getByRole('button', { name: 'Continue to Dates & Venue' }).click();

  await page.locator('label:has-text("Edition Year") + input').fill(String(spec.year));
  await page.locator('label:has-text("Secretariat Email") + input').fill(spec.contactEmail);
  const dateInputs = page.locator('input[type="date"]');
  await dateInputs.nth(0).fill(spec.deadlines.submission);
  await dateInputs.nth(1).fill(spec.deadlines.bidding);
  await dateInputs.nth(2).fill(spec.deadlines.review);
  await dateInputs.nth(3).fill(spec.deadlines.notification);
  await dateInputs.nth(4).fill(spec.deadlines.cameraReady);
  await page.getByRole('button', { name: 'Review & Submit' }).last().click();

  await page.getByRole('button', { name: 'Submit for Admin Approval' }).click();
  await expect(page).toHaveURL(/#\/requests$/, { timeout: 30000 });
};

/** Approves a pending proposal from the Admin approval queue. */
export const approveConferenceViaUi = async (page: Page, acronym: string): Promise<void> => {
  await page.goto('/#/admin/conferences');
  const row = page.locator('tr', { hasText: acronym }).first();
  await expect(row).toBeVisible({ timeout: 20000 });
  await row.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(row.locator('text=APPROVED')).toBeVisible({ timeout: 20000 });
};

/** Switches the signed-in chair into the Chair workspace if needed. */
export const ensureChairWorkspace = async (page: Page): Promise<void> => {
  if (page.url().includes('#/chair/')) return;
  const switchBtn = page.getByRole('button', { name: 'Switch workspace', exact: true });
  await expect(switchBtn).toBeVisible({ timeout: 20000 });
  await switchBtn.click();
  await expect(page).toHaveURL(/#\/chair\//, { timeout: 20000 });
};

/** Selects a conference in the Chair top-bar conference switcher. */
export const selectChairConference = async (page: Page, acronym: string, year: number): Promise<void> => {
  const switcher = page.locator('button:has(span.font-title-md)').first();
  const currentLabel = await switcher.textContent();
  if (currentLabel && currentLabel.includes(`${acronym} ${year}:`)) return;
  await switcher.click();
  await page
    .locator('div.absolute button', { hasText: `${acronym} ${year}` })
    .first()
    .click();
  await expect(switcher).toContainText(`${acronym} ${year}:`, { timeout: 15000 });
};

/** Publishes the CFP (tracks + deadlines) for the active chair conference. */
export const publishCfpViaUi = async (page: Page, spec: ConferenceSpec): Promise<void> => {
  await expect(page.locator('text=Active context:')).toHaveCount(0, { timeout: 15000 });
  await page.getByRole('link', { name: /Call for Papers/ }).click({ timeout: 20000 });
  await expect(page.getByRole('heading', { name: 'Call for Papers Configuration' })).toBeVisible({
    timeout: 20000,
  });
  const dateInputs = page.locator('input[type="date"]');
  await dateInputs.nth(0).fill(spec.deadlines.submission);
  await dateInputs.nth(1).fill(spec.deadlines.bidding);
  await dateInputs.nth(2).fill(spec.deadlines.review);
  await dateInputs.nth(3).fill(spec.deadlines.notification);
  await dateInputs.nth(4).fill(spec.deadlines.cameraReady);
  await page.getByRole('button', { name: 'Save Configuration' }).click({ timeout: 20000 });
  await expect(page.locator('text=Chronological Deadline Invariant Failed')).toHaveCount(0);
};

export interface CoAuthorInput {
  email: string;
  name?: string;
  affiliation?: string;
  country?: string;
}

export interface SubmissionSpec {
  conferenceId: string;
  title: string;
  abstract: string;
  keywords: string;
  track: string;
  paperType: string;
  coAuthors?: CoAuthorInput[];
  pdfMarker: string;
}

export const coAuthorBlock = (page: Page, index: number) =>
  page.locator('div.mt-4.pt-4').filter({ hasText: `Co-author ${index + 2}` }).first();

export const openSubmitFormForConference = async (
  page: Page,
  conferenceId: string
): Promise<void> => {
  const { readState } = await import('./state');
  const state = readState();
  const conf = Object.values(state.conferences ?? {}).find((c) => c.id === conferenceId);

  await page.getByRole('button', { name: 'Conferences', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Conferences', exact: true })).toBeVisible({
    timeout: 20000,
  });

  if (conf) {
    const card = page
      .locator('div.card > div', { hasText: `${conf.acronym} ${conf.year}` })
      .first();
    await expect(card).toBeVisible({ timeout: 20000 });
    await card.getByRole('button', { name: 'Submit paper', exact: true }).click();
  } else {
    await page.goto(`/#/author/submit?conferenceId=${encodeURIComponent(conferenceId)}`);
  }

  await expect(page.getByRole('heading', { name: 'Submit paper' })).toBeVisible({ timeout: 20000 });
};

/**
 * Completes the real 3-step submission wizard: PDF upload + AI scan,
 * details/authors, confirm. Returns the new paper id from the success URL.
 */
export const submitPaperViaUi = async (page: Page, spec: SubmissionSpec): Promise<string> => {
  await openSubmitFormForConference(page, spec.conferenceId);

  const pdf = await buildManuscriptPdf(spec.pdfMarker);
  await page
    .locator('input[type="file"][accept=".pdf,application/pdf"]')
    .setInputFiles({ name: `${spec.pdfMarker}.pdf`, mimeType: 'application/pdf', buffer: pdf });

  const continueStep1 = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueStep1).toBeEnabled({ timeout: 90000 });
  await continueStep1.click();

  await expect(page.getByRole('heading', { name: 'Paper details' })).toBeVisible({ timeout: 20000 });
  await page.locator('label:has-text("Paper title") + input').fill(spec.title);
  await page.locator('label:has-text("Abstract") + textarea').fill(spec.abstract);
  await page.locator('label:has-text("Keywords") + input').fill(spec.keywords);
  await page.locator('label:has-text("Track") + select').selectOption({ label: spec.track });
  await page.locator('label:has-text("Paper type") + select').selectOption({ label: spec.paperType });

  for (const [index, coAuthor] of (spec.coAuthors ?? []).entries()) {
    await page.getByRole('button', { name: '+ Add co-author' }).click();
    const block = coAuthorBlock(page, index);
    await block.locator('input[type="email"]').fill(coAuthor.email);
    if (coAuthor.name !== undefined) {
      await block.locator('label:has-text("Full name") + input').fill(coAuthor.name);
    }
    if (coAuthor.affiliation !== undefined) {
      await block.locator('label:has-text("Affiliation") + input').fill(coAuthor.affiliation);
    }
    if (coAuthor.country !== undefined) {
      await block.locator('label:has-text("Country") + input').fill(coAuthor.country);
    }
  }

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Confirm submission' }).click();
  await expect(page).toHaveURL(/#\/author\/submit\/success\?id=/, { timeout: 60000 });
  const url = new URL(page.url().replace('#/', ''));
  const id = url.searchParams.get('id');
  if (!id) throw new Error('Submission success URL did not contain a paper id');
  return id;
};

/** Reads the double-submit CSRF cookie for API-level assertions. */
export const csrfTokenOf = async (page: Page): Promise<string> => {
  const cookies = await page.context().cookies();
  const cookie = cookies.find((c) => c.name === 'aicms_csrf' || c.name === '__Host-aicms_csrf');
  if (!cookie) throw new Error('CSRF cookie not found; is the user signed in?');
  return cookie.value;
};
