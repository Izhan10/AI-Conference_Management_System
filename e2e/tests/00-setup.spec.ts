import { expect, test } from '@playwright/test';
import {
  approveConferenceViaUi,
  ensureChairWorkspace,
  loginViaUi,
  makeUser,
  proposeConferenceViaUi,
  publishCfpViaUi,
  registerAndVerifyViaUi,
  selectChairConference,
  type ConferenceSpec,
} from '../helpers/app';
import { query, queryOne } from '../helpers/db';
import { writeState } from '../helpers/state';

const futureDates = () => ({
  submission: '2027-06-15',
  bidding: '2027-07-01',
  review: '2027-08-01',
  notification: '2027-08-15',
  cameraReady: '2027-09-15',
});

test('bootstrap users and two approved conferences through the real UI', async ({ page }) => {
  test.setTimeout(240_000);

  const admin = makeUser('admin', 'E2E Admin', 'AICMS Governance', 'United States');
  const chair = makeUser('chair', 'Dr. Clara Chair', 'Summit University', 'United Kingdom');
  const author = makeUser('author', 'Alex Author', 'Metro Institute', 'Germany');
  const registeredCoAuthor = makeUser(
    'coauthor-reg',
    'Dr. Maya Registered',
    'Pacific Research Lab',
    'Japan'
  );

  // 1. Register and email-verify all users via the real UI + file mail outbox.
  for (const user of [admin, chair, author, registeredCoAuthor]) {
    await registerAndVerifyViaUi(page, user);
  }

  // ALLOWED SETUP SHORTCUT #1: Grant SystemRole.ADMIN to the verified admin user directly in the TEST DB
  // (equivalent to `npm run admin:bootstrap -- <email>`, since there is intentionally no HTTP endpoint).
  const adminRow = await queryOne('SELECT id FROM "User" WHERE email = $1', [admin.email]);
  expect(adminRow?.id).toBeTruthy();
  await query(
    `INSERT INTO "UserSystemRole" ("userId", "role")
     VALUES ($1, 'ADMIN')
     ON CONFLICT ("userId", "role") DO NOTHING`,
    [adminRow.id]
  );

  const chairRow = await queryOne('SELECT id FROM "User" WHERE email = $1', [chair.email]);
  const authorRow = await queryOne('SELECT id FROM "User" WHERE email = $1', [author.email]);
  const regCoAuthorRow = await queryOne('SELECT id FROM "User" WHERE email = $1', [
    registeredCoAuthor.email,
  ]);
  expect(chairRow?.id).toBeTruthy();
  expect(authorRow?.id).toBeTruthy();
  expect(regCoAuthorRow?.id).toBeTruthy();

  const deadlines = futureDates();
  const conf1: ConferenceSpec = {
    name: 'E2E Conference Alpha',
    acronym: 'E2EA',
    year: 2027,
    contactEmail: 'alpha@e2e.aicms.test',
    deadlines,
  };
  const conf2: ConferenceSpec = {
    name: 'E2E Conference Beta',
    acronym: 'E2EB',
    year: 2027,
    contactEmail: 'beta@e2e.aicms.test',
    deadlines: {
      submission: '2027-07-15',
      bidding: '2027-08-01',
      review: '2027-09-01',
      notification: '2027-09-15',
      cameraReady: '2027-10-15',
    },
  };

  // 2. Chair proposes two conferences through the real UI.
  await loginViaUi(page, chair.email, chair.password);
  await proposeConferenceViaUi(page, conf1);
  await proposeConferenceViaUi(page, conf2);

  // 3. Admin approves both conferences through the real Admin approval UI.
  await loginViaUi(page, admin.email, admin.password);
  await approveConferenceViaUi(page, conf1.acronym);
  await approveConferenceViaUi(page, conf2.acronym);

  // 4. Chair configures and saves CFP deadlines for both conferences through the UI.
  await loginViaUi(page, chair.email, chair.password);
  await ensureChairWorkspace(page);
  await selectChairConference(page, conf1.acronym, conf1.year);
  await publishCfpViaUi(page, conf1);
  await selectChairConference(page, conf2.acronym, conf2.year);
  await publishCfpViaUi(page, conf2);

  const conf1Db = await queryOne(
    'SELECT id, name, acronym, year, status FROM "Conference" WHERE acronym = $1 AND year = $2',
    [conf1.acronym, conf1.year]
  );
  const conf2Db = await queryOne(
    'SELECT id, name, acronym, year, status FROM "Conference" WHERE acronym = $1 AND year = $2',
    [conf2.acronym, conf2.year]
  );
  expect(conf1Db?.id).toBeTruthy();
  expect(conf2Db?.id).toBeTruthy();

  writeState({
    admin: { email: admin.email, password: admin.password, userId: adminRow.id },
    chair: { email: chair.email, password: chair.password, userId: chairRow.id },
    users: {
      author: { ...author, userId: authorRow.id },
      registeredCoAuthor: { ...registeredCoAuthor, userId: regCoAuthorRow.id },
    },
    conferences: {
      conf1: { id: conf1Db.id, acronym: conf1Db.acronym, year: conf1Db.year, name: conf1Db.name },
      conf2: { id: conf2Db.id, acronym: conf2Db.acronym, year: conf2Db.year, name: conf2Db.name },
    },
  });
});
