# Weekly response pilot

Use fictional participants on the private functional-mvp preview. Vercel preview access may be required. Weekly replies use a private link without a separate MJE staff login.

1. Sign into admin.html with an existing staff account. Pick a Saturday and click **Load week**. Use a later week if the preceding Tuesday at 9 pm Eastern has passed.
2. Under **Weekly response links**, pick an approved participant who has consented. Choose **Create test link** and **Open response form**. The original address can only be copied before changing the selection or reloading the dashboard.
3. For hosts, enter the number of extra seats per meal. For guests, select dinner, lunch or both and optionally add dietary notes. Choose **Not available this week** to decline. Save, then try **Change response**.
4. Back in admin, click **Load week** to see the counts, responses and guest notes. A participant with two meals counts as one respondent. A decline counts as a response with zero seats. Staff can still record responses manually. Review stale changes before retrying an edit.
5. Use **Revoke link** to close access early. **Replace test link** invalidates the previous address. Both actions preserve saved responses. Existing matches prevent reductions below the number of assigned seats.

Keep links private. Anyone holding a valid token can use the weekly API for that person's response until expiry or revocation. Opening the form removes the token from the address bar. Reopen the original link to return after a refresh. The weekly notes field is visible to the guest. Keep staff-only comments elsewhere. No email, text, scheduled job or automatic matching is triggered.

## Offline checks

From the repository root, use Node 24 with @electric-sql/pglite, Playwright and Chromium installed. Set CHROME_BIN to an existing Chromium executable if needed.

```sh
node tests/weekly.mjs
node tests/weekly-browser.cjs
```

The first suite runs the handler with simulated Auth and a disposable Postgres database. It checks staff permissions, consent, expiry across seasons, replacement, revocation, conflicting edits and meal limits. The browser suite intercepts all requests and exercises staff and participant screens at mobile and desktop widths.

## Deployment

Apply the weekly_links migration after the pilot email migration. Deploy supabase/functions/mje-weekly/index.ts with handler.ts. Gateway JWT verification is disabled for this endpoint because the handler verifies each type of credential itself. Management requires an authenticated Supabase user and a database staff check. Read and save require the individual random token. Only the SHA-256 digest is persisted. Only the service role can call the two RPCs through the API. Keep service credentials in Supabase. The allowed browser origin is the functional-mvp branch preview.
