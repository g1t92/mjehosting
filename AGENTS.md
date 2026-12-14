# AGENTS.md — Shabbat Connections by MJE

## Mission and product
A simple, staff-mediated Shabbat hospitality program for Manhattan Jewish Experience (MJE). Hosts volunteer extra seats; guests request meals; staff vet both sides and coordinate matches. No weekly commitment. Keep the experience warm, accessible, mobile-friendly and consistent with existing MJE branding. Recruit a small trusted group of hosts first, then guests. Do not launch public recruitment without product-owner approval.

## Environments
- Repository: g1t92/mjehosting.
- Development branch: functional-mvp; pilot URL https://mjehosting-git-functional-mvp-mje6.vercel.app.
- main / https://mjehosting.vercel.app is the visual demo; do not promote the pilot or merge into production without approval.
- Supabase project MJE hosting, ref npeumtdkuywfhpbjvkxu. Do not modify unrelated projects.
- Vercel project mjehosting; GitHub commits trigger deployments. Verify deployment status and browser behavior separately.
- Static HTML/CSS/JavaScript frontend: index.html (hosts), guest.html (guests), admin.html (staff); mje-live.js (data/auth), mje-admin-live.js (staff operations), mje-communications.js (template editing/preview). Existing MJE logo mje-logo.webp and favicon. Inspect actual files before modifying; this handoff describes last known state, not a substitute for code review.

## User journey and business rules
1. Trusted prospective hosts/guests receive recruitment invitations.
2. Registration captures name, email, phone, neighborhood, MJE connection and explicit communication/privacy consents. Registration acknowledgment is distinct from approval. Staff review pending participants; only approved participants enter matching.
3. Approval triggers a warm welcome with instructions. No weekly commitment.
4. Sunday: invite approved participants to report availability or meal demand. Tuesday 9 PM Eastern: response deadline. Wednesday noon: staff finalize matches. Hosts reach out promptly; current copy says by Thursday evening (confirm with product owner whether to tighten to Wednesday EOD).
5. Friday night dinner and Shabbat lunch are distinct meals. Hosts may offer capacity per meal; guests request at most one seat per meal. No overbooking or duplicate active guest match per meal. Match suggestions require staff approval.
6. Staff share matched guests' names and phone numbers with hosts only after approval and consent. MJE does not directly share host contact details with guests. Unmatched guests receive a courteous follow-up; requests are not guarantees.
7. Future weekly response links should be individualized, opaque, expiring and revocable; avoid requiring guest/host passwords for weekly responses.

## Backend and security
Existing Supabase tables: mje_staff, mje_participants, mje_weeks, mje_responses, mje_matches, mje_invites, mje_communications, mje_email_templates. RLS and restricted privileges are enabled; staff membership gates access. Verify policies, grants and functions against actual database before any changes. Existing database guards cover participant eligibility, capacity, consent, active match uniqueness and cancellation; staff deletion RPC exists. Do not weaken RLS or expose service-role credentials. Public registration is not yet enabled; current registration is staff-authenticated pilot only.
- Use migrations, version-controlled and reviewed; prefer non-destructive changes. Never delete real participant data for tests.
- Validate authentication and staff authorization server-side. Never trust browser-supplied identity or recipient. Do not log tokens, personal data or secrets. Keep sensitive fields out of public responses.
- Public signup needs invite-only or other abuse prevention, rate limits, validation, consent records and privacy review before enablement.
- Do not send real participant emails/SMS, change production domains, promote deployments, or enable scheduled jobs without explicit product-owner approval. Use synthetic records and sandbox recipients.
- Existing Resend secret RESEND_API_KEY is configured by owner in Supabase Edge Function secrets; validity not yet tested. Never retrieve, print, commit or expose it in frontend. Use existing secret only server-side.

## Communications
13 editable draft templates stored in mje_email_templates (staff-only): host_recruit, guest_recruit, host_welcome, guest_welcome (registration thank-you), host_approval, guest_approval (approval and welcome), host_sunday, guest_sunday, host_reminder, guest_reminder, host_match, guest_match, guest_unmatched. Preserve IDs. Template fields include subject, body, CTA label and URL, draft/approved status, category, sort order and updated_at. Existing UI has sample rendering, editing and saving; avoid changing approved copy without review. Placeholders must be resolved with appropriate context and HTML escaped. Test links should be inactive. Production sending requires verified sender/domain, consent, unsubscribe where applicable, idempotency, audit records and retries.

## Immediate priority: verify and complete test email
An Edge Function named mje-test-email was deployed in Supabase. It was designed to verify the Supabase session via Auth API, check staff membership, restrict the caller and recipient to the pilot administrator, fetch a saved template, substitute fictional details, and call Resend's test sender with a [TEST] prefix. Actual delivery has not been verified. Inspect the deployed implementation and check whether frontend integration already exists. The last known frontend integration attempt did not succeed; do not assume the button is active.
- Review the existing UI and endpoint contract; connect the selected saved template to the test button using the existing authenticated session. Preserve every authorization and recipient safeguard. Never move secrets client-side.
- Show sending, accepted and error states; prevent duplicate clicks and require saving edits first. Resend acceptance is not confirmed inbox delivery.
- Review and test unauthorized requests, missing/invalid key, invalid template, repeat clicks, escaping, and allowed test recipient. Use mocks for automated tests and obtain owner approval for real test sends. No production sends.
- If access or safety controls block any operation, stop that operation and report the blocker; do not bypass controls.

## Subsequent milestones
1. Audit existing repo and database, establish reproducible local setup, migration history and tests. Check actual browser behavior and deployments.
2. Complete test email and validate formatting/inbox receipt with owner.
3. Add idempotent registration acknowledgment and approval/welcome events in test mode, with communication audit records; test complete host and guest flows.
4. Secure public/invite-only registration and consent flow.
5. Build expiring personalized weekly links, staff matching and capacity/duplicate tests, then scheduling (Sunday invitations, Tuesday reminders, Wednesday matching follow-up). Keep schedules disabled until approved.
6. Pilot with small vetted group after security/privacy review; SMS later. Document maintenance, backups, incident response, costs and MJE staff handoff.

## Engineering workflow
- Read relevant code, identify assumptions and ask only for material product decisions. Preserve current working behavior and MJE look and feel. Avoid broad rewrites.
- Use small reviewable commits or pull requests targeting functional-mvp; do not overwrite concurrent changes. Prefer tests over manual-only verification. Add lint/test instructions as discovered; do not claim tests passed unless run.
- Separate mock/unit tests from tests that affect external systems. Use fictional data. Report changed files, test results, deployment status, unresolved risks and any required owner actions. Do not claim a feature is live without evidence.
- Product owner: Michael. MJE staff are operational users. Keep documentation understandable for non-engineers.
