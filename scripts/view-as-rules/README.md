# View as participant: read-only rules

Admins can open the real Breakthroughs app as a participant from the Segment Board. The app signs in
with a pass from the `viewAsToken` Cloud Function (starlabs-cloud-function, `components/view_as.js`).
That pass carries the claim `viewer: true`. These scripts make every Firestore database and Storage
refuse writes from such a pass, without changing anyone else's access.

The live rules are edited in the Firebase console and are not kept in a repo, so always work from a
fresh pull. Do NOT use `firebase deploy --only firestore:rules` here: `firebase.test.json` points at
the open `firestore.rules` test copy and would replace the live rules.

Only `starlabs-test` for now. Production gets its own plan.

```bash
export ACCESS_TOKEN=$(gcloud auth print-access-token)
cd scripts/view-as-rules
node pull.js starlabs-test                       # live/*.rules + live/releases.json
for f in live/*.rules; do node transform.js "$f" "out/$(basename "$f")"; done
node test.js starlabs-test                       # Rules API test call, deploys nothing
node deploy.js starlabs-test --yes               # refuses if the console changed since the pull
node deploy.js starlabs-test --rollback          # points every release back to the pulled ruleset
```

What `transform.js` changes: it adds `function isViewer()` and turns every write rule
`allow read, write: if C;` into `allow read: if C; allow write: if (C) && !isViewer();`. Reads and
`if false` rules are untouched, and so are comments.

What `test.js` proves, for every write rule's path, against both live and new rules on Google's
evaluator: signed-in and signed-out users get the same answers as before, viewers read exactly what
the user can read, and viewers can never create or delete.

Plan: https://claude.ai/artifact/4CgBWvKr3taYp9etS8NqcT
