# Weekly response pilot

Use fictional participants on the private functional-mvp preview. Vercel preview access may be required. Weekly replies use a private link without a separate MJE staff login.

1. Sign into admin.html with an existing staff account. Pick a Friday and click **Load week**. Use a later week if the preceding Tuesday at 9 pm Eastern has passed.
2. Under **Weekly response links**, pick an approved participant who has consented. The pilot administrator can click **Send test invitation** to generate a private link and email it to the fixed test inbox. Open the button in that email in a browser with preview access. To test without email, click **Create test link** and **Open response form**. You can also send that same link before changing the selection or reloading the dashboard.
3. For hosts, enter the number of extra seats per meal. For guests, select dinner, lunch or both and optionally add dietary notes. Choose **Not available this week** to decline. Save, then try **Change response**.
4. Back in admin, click **Load week** to see the counts, responses and guest notes. A participant with two meals counts as one respondent. A decline counts as a response with zero seats. Staff can still record responses manually. Review stale changes before retrying an edit.
5. Use **Revoke link** to close access early. **Replace test link** invalidates the previous address. Both actions preserve saved responses. Existing matches prevent reductions below the number of assigned seats.

Keep links private. Anyone holding a valid token can use the weekly API for that person's response until expiry or revocation. Opening the form removes the token from the address bar. Reopen the original link to return after a refresh. The weekly notes field is visible to the guest. Keep staff-only comments elsewhere. There are no automatic messages or matches.

For the Sunday text preview and Twilio setup, see [SMS.md](SMS.md).

## Reading the dashboard

Open a weekly count to see just the offers, requests or matches for that Shabbat. Use **Declines** or **Awaiting response** to see other replies and follow up. **Edit availability** and **Edit request** affect only that week. Use the directories for contact details, registration status and history.

Offered seats total the extra seats volunteered by approved hosts. Available seats exclude all suggested and approved matches. Approving a suggestion keeps that seat reserved. Cancelling the match releases it. Both counts have separate Friday dinner and Shabbat lunch totals.

## Manual test invitations

The saved host_sunday or guest_sunday template uses the participant’s first name and the selected Friday. Only this manual invitation includes a working response button. The Communications library preview still uses fictional details and inactive links.

In **Host directory** or **Guest directory**, open the participant’s profile and check **Test email history**. Acceptance means the provider accepted the request. Inbox delivery is separate. If the outcome is uncertain, check the inbox and provider history before taking further action. A link from a prior session cannot be recovered from storage. To run a fresh test, explicitly replace it and then send. Replacement invalidates the earlier email link.

The weekly_test_email migration adds a separate test history outside the delivery queue. Apply it after weekly_links and deploy the updated mje-test-email handler as described in PILOT.md. An atomic claim and provider idempotency key prevent duplicate sends per link. Only definitive failures can be retried for that link. Staff can read the history without access to link digests.

## Offline checks

From the repository root, use Node 24 with @electric-sql/pglite, Playwright and Chromium installed. Set CHROME_BIN to an existing Chromium executable if needed.

```sh
node tests/pilot-email.mjs
node tests/weekly.mjs
node tests/weekly-browser.cjs
```

The email suite mocks Auth and the provider. The weekly integration suite uses those mocks and a disposable Postgres database. It checks staff permissions, consent, expiry across seasons, replacement, revocation, conflicting edits and meal limits. The browser suite intercepts all requests and exercises staff and participant screens at mobile and desktop widths.

Friday is the displayed week start. The underlying Saturday key stays unchanged for existing replies, links and matches. The deadline remains the preceding Tuesday at 9 pm Eastern.

## Deployment

Apply the weekly_links migration after the pilot email migration. Deploy supabase/functions/mje-weekly/index.ts with handler.ts. Gateway JWT verification is disabled for this endpoint because the handler verifies each type of credential itself. Management requires an authenticated Supabase user and a database staff check. Read and save require the individual random token. Only the SHA-256 digest is persisted. Only the service role can call the two RPCs through the API. Keep service credentials in Supabase. The allowed browser origin is the functional-mvp branch preview.
