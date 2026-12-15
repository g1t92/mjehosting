# Approved match test emails

Apply the host_email_tests migration once to the MJE pilot before deploying mje-host-email with the same gateway settings as mje-test-email. The handler verifies the bearer token via Supabase Auth and checks staff membership. Its SHA-256 pin covers the existing administrator UUID, a colon and the lowercase test email in UTF-8. It uses the existing RESEND_API_KEY. Deploy the UI on functional-mvp only. Keep production disabled pending domain verification and owner approval.

Use fictional records. Approving a suggested match as pilot administrator automatically attempts two separate test messages. Each requires the corresponding email consent. Other staff can approve without sending. The guest receives meal and date details without host contact information. The host receives the guest name and phone. Approval persists even if an email fails. Check mje_match_email_tests by match_id and audience before investigating missing or uncertain messages. No automatic backfill or guest retry runs.

For manual host delivery or resend, use fictional records. Under Approved matches choose **Send host email**. Check the test inbox address, guest and meal details. Cancel to exit without sending. Reopening shows the last result and time. Each accepted attempt requires an explicit resend confirmation. The Friday dinner date is one day before the stored Saturday.

Resend acceptance does not establish inbox delivery. Retry a rejected attempt after resolving the error. For unknown or stuck sending records, reconcile the provider record and test inbox before an administrator changes the attempt status. No automatic retry runs. Deleting the match deletes its test history.

Run locally with Node 24, @electric-sql/pglite and Playwright with Chromium installed.

    node tests/host-email.mjs
    node tests/weekly-browser.cjs
    node tests/dashboard-links.cjs

The integration test uses in-memory PostgreSQL and mocked HTTP. Browser tests intercept network requests. No credentials are needed.

## Manual matching

In Matching select Friday dinner or Shabbat lunch. Select an unmatched guest and a host with open seats. Save for approval reserves a seat and sends nothing. Review the pending pair and choose Approve to initiate the two test emails, or Cancel to free the seat. Pending pairs use the existing suggested status in Supabase. Guest signup already collects required name and phone sharing permission. Missing or withdrawn permission blocks pairing.
