# Plan — the enrolment email uses the template chosen in Settings → Mail template (2026-12-10)

Operator: "i want to send mail by this Email template not static as currently we have" — and, asked what happens
when a workshop has chosen no template: **"Send no email."**

## Today
- `workshopenrolledwatti` (cloud-function/functions/components/workshop.js) sends, on every new
  `workshop participant enrolled` doc with status enrolled / enrollednotstarted:
  - WhatsApp `eiflixworkshopv7` (unchanged by this plan);
  - an email from one of three fixed Postmark templates picked by workshop type (evergreen → 45591602
    `WorkshopEnrolledMessageEvergreen`, category-based → 43859890 `WorkshopEnrolledMessage1`, else 48350274
    `workshopenrollmail`), filled from `workshopconfiguration.mailTemplate` {subject, description, liveCallText};
    skipped unless subject and description are both filled (9 Dec).
- Settings → Mail template → "Email template" (live since 18 Nov, plan 2026-11-17-workshop-mail-template-mapping)
  saves `workshopsettings/{workshop id}.mail = { templateid, emailData }`. Nothing reads it.

## Change
1. **Cloud function** — replace the fixed email with the chosen one:
   - read `workshopsettings/{workshop doc id}.mail`; no `templateid` → **no email** (logged);
   - load `email templates/{templateid}`; missing, or not active + Postmark-approved + validated + not rejected
     (`callPopupEmailTemplateReady`, the popup's rule) → no email, logged as failed;
   - TemplateModel from `emailData`: name → person's name, workshopname → the workshop's title, workshopurl → its
     link, static → the typed text (unknown sources left out); dotted names nested like the popup
     (`callPopupEmailModel`, which also turns `{{name}}` in a static text into the name);
   - one `email archive` row in the popup sender's shape (subject / body / server / Postmark id / alias /
     attachments from the chosen template), `broadcastname` "Workshop Enrolled", `type` "workshopenrolled",
     metadata {workshopid, enrolledid}. The archive sender sends it and skips delivery-held profiles itself, as
     the old enrolment mail relied on.
   - WhatsApp, Slack and Customer.io untouched. `mailTemplate` subject/description/liveCallText are no longer read.
2. **Settings screen** — the old Subject / Description / Live call text boxes are hidden (nothing reads them any
   more; their stored values are kept, the form still writes back what it loaded). The Email template help says it
   is the email each person gets when they enrol, and that with none chosen no enrolment email is sent. New hook
   `ws-mail-enrol-note` on that line.
3. **Tests** — jest unit tests for the model and the queue step (cloud-function `test/unit`, local only: that folder
   is gitignored); hub spec for the screen change in its own file, gated by the new hook.

## Consequence the operator accepted
After the function is deployed, **every workshop with no template chosen sends no enrolment email** — today 0 of 21
workshops have one chosen (19 had the old subject + description filled). Choose templates before deploying.

## Not done here
Deploy (operator), committing the app and cloud-function repos (operator), choosing templates per workshop.
