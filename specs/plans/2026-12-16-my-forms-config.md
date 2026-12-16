# My Forms config (admin) — approved 2026-12-16, built (rows 1 to 5)

Admin picks what participants see in /my-forms: all forms, or only the templates they tick. One list for all participants.

## Edits
| # | Where | Change |
|---|---|---|
| 1 | New screen `/my-forms-config`, `src/app/Participants Profile Management/my-forms-config/` | Table of `delivery forms` templates: name, Show switch. Above it a choice: "All forms" / "Only selected forms". Search, "Shown only" filter, count, Save with unsaved-changes state |
| 2 | Data: one document, `classify/myforms config` (default database; operator's choice) | `{ showall: boolean, formids: string[], lastupdatedby, lastupdatedon }` |
| 3 | `my-forms.component.ts` | Listen to that document, reload when it changes; `showall` → today's query, no form filter; otherwise add `formid in [...]` to the list, count and search queries |
| 3b | `form-overlay-view` (shared dialog) | Say "This form can no longer be displayed" when its template is gone; today it opens blank |
| 4 | `app.routes.ts` | Route for the config screen |
| 5 | starlabs-test index | `formid` asc, `profileid` asc, `date` desc on `formsByClient` (firestore-forms). Production has it |
| 6 | Route Configuration (data) | `/my-forms-config` admin roles; `/my-forms` participant roles |
| 7 | Hub e2e + journal | Both screens, before push |

## Rules
- All forms: everything the person filled, new templates included automatically. The ticks are kept, so switching back restores them.
- Only selected forms: not ticked = hidden. No config document = nothing shown. A new template stays hidden until ticked.
- Forms whose template is deleted (209 of 25,776, none after July 2024) are listed under All forms only; View shows the message from 3b.
- Templates marked deleted (5) are not listed (operator, after the build), so only All forms shows forms filled with them.
- Over 30 ticked: Firestore `in` takes 30, so ids split into groups of 30; each page merges the groups by date.

## Why a separate document, not a flag on the template
Either works (the template editor saves with merge, so a flag would survive). One document means one read on /my-forms, one
save for the whole list with who and when, and no writes to templates that many other screens use.

## Numbers (production, read-only, 2026-12-16)
106 templates, 88 ever filled, 43 form ids used since June 2026, top 30 cover 90.6% of forms.

## Not covered
Hides on the screen only: the forms database still lets any signed-in user read every form. Mobile app unaffected.
