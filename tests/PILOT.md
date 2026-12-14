# Registration and approval tests

Use fictional data on the functional-mvp pilot. After saving a pending registration, the pilot administrator can click **Send test acknowledgment** on the confirmation screen or in the participant's history. Do this before approval. In **Host directory** or **Guest directory**, expand the profile and choose **Edit user** → **Approve**. **Send test welcome** then appears under **Test email history** on the profile. If you approved from **Pending vetting**, reopen the person in the corresponding directory. Neither step sends automatically. The library's separate template preview uses sample values.

The four saved templates may be drafts in test mode. Registration uses host_welcome or guest_welcome. Approval uses host_approval or guest_approval. Personalization uses the current first name only. All messages use the same fixed test inbox. Provider acceptance does not establish delivery.

## Data and recovery

The migration adds a separate staff-readable event table, outside the delivery queue. No backfill. An insert with pending status and the first approval each create at most one event per participant. Approval, rejection or loss of consent retires ineligible unsent tests. Changing status back does not regenerate them. Permanent participant deletion cascades to this history.

Only the Edge Function can claim a test. A failed attempt can be retried explicitly. Unknown results and stale sending records stay locked. Check provider records and the test inbox before reconciling those manually. A registration or approval remains saved even if the test fails.

## Local verification

From the repository root, use Node 24 with Playwright, Chromium and @electric-sql/pglite installed. The database suite uses an in-memory fixture. The browser and handler suites use mocked services exclusively.

```sh
node tests/pilot-db.mjs
node tests/pilot-email.mjs
node tests/pilot-browser.cjs
```

Set CHROME_BIN to use an existing Chromium installation. A live inbox test is separate and requires owner authorization.

## Deployment notes

Apply the migration before deploying the function and frontend. The repository tracks the test handler. The existing pilot user ID and inbox are private deployment configuration. Preserve the deployed index.ts and logos.ts when replacing handler.ts through Supabase. The entrypoint imports createHandler from ./handler.ts and logos from ./logos.ts and calls Deno.serve(createHandler(pilotId, inbox, logos, Deno.env.get.bind(Deno.env))). Never take these values from the request. The function validates the session with Supabase Auth and checks staff membership before using its internal service role for the claim and completion only. Keep credentials in Supabase. No participant delivery, SMS, or scheduling is configured.
