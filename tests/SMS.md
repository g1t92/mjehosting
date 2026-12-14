# Sunday text pilot

## Try the preview without a phone

1. Sign in as staff on the [pilot dashboard](https://mjehosting-git-functional-mvp-mje6.vercel.app/admin.html#weekly-links). Load a Friday whose Tuesday 9 pm Eastern deadline is still ahead.
2. In **Weekly response links**, select an approved fictional host or guest with email and text consent. Guests also need consent to share contact details with a matched host.
3. Choose **Preview Sunday text**. Check the first name, Friday date and invitation. The preview alone creates no link and sends nothing.
4. To test the response form, choose **Create link for preview**, then **Share availability** or **Request a meal**. The preview uses a readable label for the private URL. The actual text would contain the full URL and may span multiple SMS segments. Vercel preview access may be required.
5. Submit the fictional response. Reload the same Friday in the dashboard and check the seats or requests. Revoke the link when finished.

A link is private. Anyone who has it can respond until it expires or is revoked. An existing link cannot be recovered from the database. **Replace test link for preview** invalidates the earlier link, including in any earlier email. Saved replies remain intact.

## Twilio setup for a future manual test

Leave **MJE_SMS_TEST_ENABLED** unset or false. No provider account is required for preview. There is no Sunday schedule or participant delivery.

Use a dedicated Twilio API key, an SMS-capable sender and a consenting test phone. Verify the destination for trial accounts. Check sender registration requirements for the destination country and confirm STOP handling before testing. Use only fictional participant data. Twilio will receive the message and private URL during a real test.

Configure the following values only in the MJE hosting project's Supabase Edge Function secrets. Keep credentials, phone numbers and links out of chat, source files and client code.

| Secret | Value |
| --- | --- |
| TWILIO_ACCOUNT_SID | Account SID starting with AC |
| TWILIO_API_KEY_SID | API key SID starting with SK with permission to create messages |
| TWILIO_API_KEY_SECRET | Corresponding API key secret |
| TWILIO_FROM_NUMBER | SMS sender in E.164 format |
| MJE_SMS_TEST_TO | Fixed test phone in E.164 format, different from the sender |
| MJE_SMS_PILOT_USER_ID | Supabase Auth UUID of the designated pilot administrator who is also on the staff list |

Only after owner approval for a real test, set MJE_SMS_TEST_ENABLED to true. The designated administrator must preview a valid private link, click the test send button and confirm. Return the flag to false after the test. Acceptance by Twilio does not establish delivery. Check the phone and Twilio records before taking any further action. Each private link permits only one attempt, including after an uncertain response. There are no automatic retries.

## Deployment and checks

Apply the sunday_sms_tests migration after weekly_links. Deploy mje-test-sms with index.ts and handler.ts. As with the pilot email endpoint, the handler validates the bearer token through Supabase Auth itself with gateway JWT verification disabled. The database function checks staff membership, consent, the deadline and any supplied link. Only the service role can claim an attempt. The audit table stores a link digest and outcome without storing the message, phone numbers or raw URL.

From the repository root with the [weekly test dependencies](WEEKLY.md#offline-checks), run the following offline checks. The provider and authentication calls are mocked.

```sh
node tests/sunday-sms.mjs
node tests/weekly-browser.cjs
node tests/guest-directory.cjs
node tests/dashboard-links.cjs
```
