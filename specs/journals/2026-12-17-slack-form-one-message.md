# Form submissions arrive in Slack as one message

**Symptom:** forms connected on `/slackwebhookurls` sometimes reached Slack in halves.

**Cause:** `particpantFormSubmit_SlackIntegration` (cloud functions repo, `queuesystem.js`) posted whatever it
had at about 2,900 characters and started a new message. Only the first had the participant's name. The
webhook screen and its config were fine, and so were the saved responses.

**Why the fix looks like this** (`components/form-slack-message.js`)
- Slack's 3,000 limit is per section, not per message, so a long form is one message with several sections.
- Messages are capped at 12,000 characters: Slack has a `msg_blocks_too_long` error but does not document the
  size. Anything bigger continues in another message that repeats the name and says "Part 1 of 2".
- `&`, `<`, `>` are escaped, so answers containing them show correctly and the length count is right.
- The name falls back to `new_user_data`, then "Name not found". Before this the function crashed for anyone without
  `profile_data` (144 times in 14 days, none on a form with a webhook).
- The function no longer reads the whole `delivery forms` collection on every submission (106 docs today, up to 80
  submissions sharing 256 MB). It looks up the submitted form's name only. Two forms sharing a name: last one wins, as before.

**Checked:** 567 real responses replayed locally, all answers present and in order. Of 126 responses to connected
forms, 124 become one message and 2 become two.

**Released 2026-12-17:** `particpantFormSubmit_SlackIntegration` deployed to testing and production from branch
`fix/slack-form-one-message` (commits 3615463, 024c001), pushed to `development` the same day (the automatic testing deploy
on that push failed on a missing GitHub secret, as it has for every recent push).

**Found while deploying**
- The loop guard needs Java 21 (`JAVA_HOME=/opt/homebrew/opt/openjdk@21/...`); this Mac defaults to 17.
- The manifest generator read the neighbour's trigger for short functions: 47 of 171 entries were wrong. Fixed in 024c001.
- The guard says "passed" even when it runs nothing. In a worktree, link `.cicd-hub/starlabs-cloud-function` to the worktree or no
  function loads. Its execution counter stayed at 0 even when the emulator log showed the function running once.
