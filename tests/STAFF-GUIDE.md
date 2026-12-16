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

### Hosting households

Use Add host or the host registration form and select Yes under Hosting with a spouse. For an existing host, open Edit user in the host directory. Save spouse details separately. Selecting No and saving removes the spouse. Keep both names and all host contact details private. The host initiates contact. Hosting email permission is separate and does not enable delivery during the pilot. The primary host retains one weekly link and one set of seat totals.

### Staff changes to weekly seats

Load the Friday in the weekly dashboard. Edit host seats and Edit guest requests show all approved participants, including people who declined or have yet to respond. Open Edit availability or Edit request and save each change. Staff can do this before and after the Tuesday deadline. Check the meal for one guest seat and Two seats for a companion. Cancel an affected match first if changing a reserved guest party or reducing host seats below reservations.

For guests, open Edit user, enter the spouse’s full name with permission, then choose Save spouse details. Clear the name and save to remove it. Check the confirmation in the profile. A saved name can be used for a two-seat request. It does not reserve a seat or change existing matches.
