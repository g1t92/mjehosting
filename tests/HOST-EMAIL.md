# Approved match test emails

Apply 20261215142000_host_email_tests.sql to the MJE pilot before deploying mje-host-email with the same gateway settings as mje-test-email. The handler verifies the bearer token via Supabase Auth and checks staff membership. Its SHA-256 pin covers the existing administrator UUID, a colon and the lowercase test email in UTF-8. It uses the existing RESEND_API_KEY. Deploy the UI on functional-mvp only. Keep production disabled pending domain verification and owner approval.

Use fictional records. Under Approved matches choose **Send host email**. Check the test inbox address, guest and meal details. Cancel to exit without sending. Obtain owner approval before confirming a live test. Reopening shows the last result and time. Each accepted attempt requires an explicit resend confirmation. The Friday dinner date is one day before the stored Saturday.

Resend acceptance does not establish inbox delivery. Retry a rejected attempt after resolving the error. For unknown or stuck sending records, reconcile the provider record and test inbox before an administrator changes the attempt status. No automatic retry runs. Deleting the match deletes its test history.

Run locally with Node 24, @electric-sql/pglite and Playwright with Chromium installed.

    node tests/host-email.mjs
    node tests/weekly-browser.cjs
    node tests/dashboard-links.cjs

The integration test uses in-memory PostgreSQL and mocked HTTP. Browser tests intercept network requests. No credentials are needed.
