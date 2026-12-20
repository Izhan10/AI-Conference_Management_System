# AICMS - changes made for the requirements document

## Already in the project (checked, not changed)
- Four roles: Author, Reviewer, Chair, Admin
- New users register as Author; no conference is chosen at registration
- Submitting a paper makes the user an Author of that conference
- Per-conference memberships (user + conference + roles + status Active/Invited/Declined)
- Role switching and conference switching (only conferences for the chosen role are shown)
- Conference proposal by non-Admin users, approved by Admin; requester becomes Chair
- Chair invites reviewers by e-mail; an existing account keeps the same login
- Author dashboard filtered by the selected conference

## New / changed
1. Co-authors (AuthorSubmitPage, AppContext, RegisterPage)
   - Registered co-author: details come from their account, they become Author of that conference, and get a notification + e-mail.
   - Not registered: an invitation e-mail with a register link is created (see Mock Outbox). Only e-mail and name are required.
   - When that person registers with the same e-mail, the paper is linked, they become Author of the conference, and their name/affiliation/country are copied into the paper. The submitter is notified.
   - E-mail format and duplicate co-author checks added.
2. Update before deadline (new AuthorUpdatePage, route `/author/papers/:id/update`)
   - Authors can edit title, abstract, keywords, track, type and replace the PDF while the submission deadline is open.
   - After the deadline the Update buttons disappear and the page shows "updates are closed".
   - `getSubmissionUpdateWindow` and `updateSubmission` added to the store. Each update is kept in the version history and the Chair is notified.
3. Double-blind review (new `services/anonymizer.ts`)
   - An anonymized review copy is generated automatically on submit, update and revision (author names, e-mails, affiliations, title-page author block, PDF properties).
   - Reviewers see only the anonymized file name and an abstract with author details redacted. The original file name is no longer shown to them.
   - Chair paper page shows both the original and the review copy. Authors see the review copy name on their paper page.
4. Author dashboard
   - Summary cards for the selected conference only: papers submitted, under review, decided, submission deadline and whether updates are open.
   - "Update" button for papers that can still be updated.

## How to test
- `npm install` then `npm run dev`
- Co-author: log in as author@university.edu > Submit paper > add co-author `newperson@test.com` > Check > confirm. Open the Mock Outbox, click "Register and Join Paper", register, and the paper is linked.
- Update: Author dashboard > Update. Then use the demo date control to move the date past the submission deadline (2026-11-20 for the first conference): Update disappears.
- Double-blind: log in as reviewer, open an assigned paper, and check the anonymized file name and redacted abstract.

`dist/` and `node_modules/` are not included in this zip. Run `npm install` and `npm run build` to rebuild.
