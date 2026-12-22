# Classroom accounts

## Local verification

Use the Supabase CLI and Docker. `supabase start` applies the additive migration to the local project and starts an email catcher. Use `supabase status` to get the local URL, publishable key, and server-only secret key. Run the app with these values in `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`. Set `ENABLE_CLASSROOM_REGISTRATION=true` **only in the local test environment** to exercise registration. Locally, the API listens on port 54381 and the email catcher on port 54384. The end-to-end test expects the app on `http://127.0.0.1:3331`.

Open the [local email inbox](http://localhost:54384) for verification and recovery codes during local testing. The signup and recovery forms link to it when the app uses this local stack. Local messages stay in the email catcher.

Run `node tests/tools/classroom-auth.mjs` against this disposable stack with Playwright Chromium installed. Set `CLASSROOM_TEST_EXPIRE_CODES=1` to include the expired verification-code test. The test creates synthetic accounts, never sends external mail, and deletes the accounts after a successful run. Run `tests/classroom-permissions.sql` only against a disposable database with the migration applied. Its SQL fixtures roll back.

## Hosted release gate

1. In the target project's Auth configuration, confirm that email/password sign-in and confirmation are enabled, and disable public signup while setting up delivery. Configure a custom SMTP sender, verification and recovery email templates, and the correct site and redirect URLs. The provided templates use Supabase's typed email codes. Keep API and mail credentials in deployment secrets.
2. Review and apply the versioned migration in isolated staging. It creates an unexposed `learning` schema with RLS on every table and a service-role-only command. The Next.js server verifies the caller with Supabase Auth and the database checks profile role, classroom ownership, and membership before returning private data. The linked project starts with fresh classroom records. Existing Prisma/SQLite and legacy class records are left in place.
3. Verify signup and recovery emails to an address outside the project team, valid and expired sessions, database persistence, assignment privacy, account deletion, and browser regressions. Set `APP_ORIGIN` to the app's exact hosted origin. Only enable provider signup and `ENABLE_CLASSROOM_REGISTRATION` once these checks and the school data policy are approved. Keep the verified competition deployment available until then.

If rollout must be reversed, stop public signup in both the app and Supabase Auth, and redeploy the verified previous version. Preserve the additive schema and its records. Review any grant rollback separately. Keep classroom and Auth credentials out of the verified competition deployment unless that version requires them.

## Student data policy

The roster exposes a display name, membership status, and completion counts. It does not include student email addresses. An assignment attachment is returned only through an authorized download. The app stores it privately in Postgres and limits it to one PDF, PNG, or JPEG up to 2 MB per worksheet. Teachers see explicitly turned-in work and its versions for classrooms they own. Drafts, personal progress, and independent work are private to the student. Account worksheets use the existing local diagnosis engine. The public synthetic Judge Demo does not write to account or classroom data.

Active classes show profiles to their teacher and current members. The bio and pronouns are private until the account owner turns on each field’s sharing toggle. Photo requests check current classroom access and are served without shared caching. Uploads are resized to WebP in private Postgres storage, with a 1 MB source limit and support for PNG, JPEG, and WebP. Removing a photo or deleting its account removes the stored image.

Library covers are owner-only thumbnails stored with private independent worksheets. Saving a photo problem creates a JPEG cover up to 480 pixels on its longest side. The app serves the cover only after checking the student account and worksheet ownership. Deleting the account removes its saved worksheets and covers.

Archiving is reversible and retains classroom data. Removing or leaving a classroom revokes future access. Work already turned in remains visible to the owning teacher while the student account exists. Confirmed student deletion removes private work, identifying membership records, progress, and submitted versions. Confirmed teacher deletion removes owned classrooms, assignments, files, and submissions. Other students keep their independent work. These deletes change live data. Backup expiry follows the actual Supabase retention schedule for the deployed plan. A school rollout needs a published retention schedule, consent and access review, and a description of any external AI processing used elsewhere in the app.
