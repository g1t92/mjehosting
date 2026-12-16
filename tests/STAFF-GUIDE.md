# MJE Shabbat Connections pilot

Use fictional details during testing. The pilot email restriction still applies. No automatic rejection email is sent.

## Add participants

On Dashboard choose Add host or Add guest. Mark someone pre-approved only after MJE review. Record each permission separately. Guest name and phone sharing must be authorized. Host observance answers help staff decide when to follow up. The system makes no automatic rejection decisions.

For groups, download the template under Import CSV. Keep the headers, use one row per person and save as a UTF-8 CSV. Use host or guest, UES or UWS, pending or approved and yes or no for each consent. Blank status means pending. Empty permissions mean no. Optional host answers are Yes, No or Discuss. Review the preview before import. Duplicate role and email combinations block the batch. Existing profiles are never overwritten.

For an applicant who is declined, open Communications and choose Application decision. Review and personalize the draft. Test messages go only to the pilot administrator.

## Reserve two seats

A guest may request two seats for either or both meals for the same companion. A spouse can join without a profile. Another guest must already have an approved profile, sharing permission and no separate request for the same meal. Staff link that profile at matching. Resolve a duplicate request with the guest before proceeding. Names alone cannot identify duplicate spouse bookings across accounts.

Check the previous pairing notice before saving a match. Saving reserves the whole party. Cancel an existing reservation before changing its size or companion. Approval still requires staff action. Test emails include the party size and use the primary guest for coordination.

## Follow up

In either directory, expand a profile to record staff notes or open match history. On or after the meal date, record each seat as attended or no-show. Leave an uncertain result unrecorded. For older records without an approval timestamp the date is left blank.

Analytics counts a pair as one match and two seats. Only linked accounts count as unique participants. Each attended seat counts as one visit. Attendance rates exclude unrecorded seats. Export the weekly report to view outcomes by week.

## Local checks

Use Node 24, Playwright with Chromium, and @electric-sql/pglite. Run node tests/groups.mjs and node tests/participants.cjs for synthetic database and browser checks. The separate pilot-db script targets external infrastructure and is outside this offline suite.
