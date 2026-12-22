# 2026-12-16 — Workshop configuration: popup on a video activity

**Ask (operator):** "the same for the video type": the Zoom call's Popup section (Status, Popup at (seconds), Button name,
Title, Link, Description) on a Video activity inside a set. Then, the same day: "WATI template and WATI message and Email
template Email message also … exact same like in the zoomcall we did". Uncommitted; the operator commits.

**What:** `workshop-configurationv2/challenges/workshop-challengesv2.component.{ts,html}`. Same section, same behaviour as
the Zoom call: fields only while Show popup is on, a clock next to the seconds, Save blocked while the second is missing
("Set 1 activity 2 popup: …").

**Why it is built this way**
- **Same stored keys as the Zoom call** (`showpopup`, `showpopupat`, `popup{title, description, buttonname, link}`), on the
  activity instead of the set, so both apps can reuse the reader they already have (`WorkshopCallPopup.fromSet`).
- **WhatsApp / email: the Zoom call's own blocks** (`#msgChannels`, ids `channelTestIds.video`), form group, checks and save
  code. The first round left them out, because the function could not send for a video; the second round added both sides.
- **Only a video that uses it gets the keys.** Switched off keeps the data with `showpopup: false` (as the Zoom call does).
  Changing the type asks first, then empties it.
- **`channel()` goes by the activity's type.** It told a set from an offer by "has a `popup`"; every activity form has both
  groups now, so an offer would have read its templates from the wrong place.

**The sender (repo `cloud-function`, `functions/components/workshop.js`, `c11b40d` on `nanda-development`, NOT deployed)**
- `claimWorkshopCallPopup` now also takes a video: the app calls it as for an offer, `challengeId` = the set,
  `activityChallengeId` = the video. Whether the id is a video or an offer is read from the live workshop, not from the app.
- Same rules as the Zoom call: the first tap marks `claimed: true` on that video in the person's own copy and sends; later
  taps send nothing; popup off → `notconfigured`; the copy has no such video → `novideo`.
- Its own labels: WATI / Postmark "Workshop Video Popup", archive type `workshopvideopopup`.
- **Deploy it before the apps call it.** The deployed version answers `nooffer` for a video and sends nothing.
- "Move to next" on the workshop dashboard already keeps `claimed` on any activity type, so it does not cause a second send.

**Participants do not see it yet.** The web app and the mobile app read the popup from zoomcall sets only
(`byCallFromConfig` skips the rest). The operator adds it to both apps ("dont do this").

**Known, older than this change:** saving from the old editor (`/workshopconfigold/:id`) rebuilds the curriculum from its own
fields and drops popups and offer messages. The same now goes for video popups.

**Offer: Button name (asked the same day)**
- `buttonname` on an offer activity, always a string ('' when blank); no other type gets the key, a type change empties it.
- It is the activity's own root field, not inside `offermessage`: it is the button's text, shown whether or not a message is on.
- Both apps have to read it; until then their button keeps its fixed text.

**Both templates are optional, everywhere (operator, same day)**
- "some has only wati some has only email and some has both and some dont have anything": Zoom call popup, video popup, offer.
- The popups already allowed it. The offer did not: "Enable send message" on with no template blocked Save ("No WATI or email
  template chosen"). That rule and its red pickers are gone. A chosen template's blank variable still blocks: WATI rejects it.
- The function needed no change. With nothing set up it sends nothing; a popup's tap is still claimed, an offer's is not. So a
  template added to a popup later does not reach people who already tapped; on an offer it does.

**From the review (3 readers + checkers)**
- Fixed: a negative "Popup at" kept Save blocked after the popup was switched off, with no reason shown. `min="0"` adds an
  Angular validator whose error outlives the hidden input; now `[attr.min]`. The Zoom call's input had the same fault.
- Left as is: `claimed` stays when staff change a live, already claimed activity between Video and Offer, so those people do
  not get the new message. Clearing it risks sending twice when the type is changed back; a missed message is the safer side.
- For the app work: the web app's "video finished" write replaces the whole `challenges` list without a transaction. If it
  overlaps the claim it can wipe `claimed`, and a later tap sends again. Finish that write first (the offer already does).

**Tests**
- Hub `workshop-config-video-popup.spec.ts` WVP-01..06 (its own file, so the hub-ahead guard does not hold back the Zoom popup
  cases on branches without the new hooks); WCP-01..06 re-run because of the shared helpers. All pass.
- `cloud-function/functions/test/unit/workshop-popup-claim.test.js` (that folder is gitignored, so local only): the video path,
  plus 13 Zoom call / offer scenarios run through the old and the new function with the same answers, writes and sends.
- WATI and Postmark were never called: both are faked.
