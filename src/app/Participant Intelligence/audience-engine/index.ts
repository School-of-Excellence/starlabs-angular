// Audience engine — the participant filter rules shared by starlabs-angular and starlabs-cloud-function.
//
// Give it a filter; it loads what it needs and returns the matching profile ids:
//   resolveProfileIds(db, filter)  -> string[]
//   resolveAudience(db, filter)    -> ids + count, signature, engine version, unapplied parts
// `db` is webDb(firestore) in Angular (../audience-web-db.ts) or adminDb(admin.firestore()) in Cloud
// Functions. `filter` is a FilterModel (full or partial), { savedFilter: doc } or { savedFilterId }.
//
// The source lives ONLY here. On a push to `development` that touches this folder,
// .github/workflows/sync-audience-engine.yml packs it (scripts/pack-audience-engine.mjs) into
// starlabs-cloud-function/functions/packages and pushes it to functions `development`.
// Functions load it with require('@starlabs/audience-engine').
//
// ⚠ CHANGED A FILTER RULE? DEPLOY THE FUNCTIONS BY HAND (operator, 2026-12-23: function deploys stay manual).
// The sync only updates the package in git; the running Cloud Function keeps the OLD rules until deployed.
// After the sync commit lands on functions `development`, from a checkout of it:
//   cd functions && npm ci
//   firebase deploy --only functions:communicationPlannerSchedule --project starlabs-test
//   (then, when released) firebase deploy --only functions:communicationPlannerSchedule --project fir-sample-aae4a
// Any other function that require()s '@starlabs/audience-engine' needs the same redeploy.
// Until then Participant Intelligence and the planner preview use the NEW rules while scheduled sends use the OLD ones.
//
// Nothing in this folder may import Angular, Firebase, rxjs or app code (the one exception is the
// dependency-free participants-analytics.engine.ts): the pack script fails the build if it does.
export * from './version';
export * from './db-port';
export * from './util';
export * from './model';
export * from './rules';
export * from './mapping';
export * from './loader';
export * from './context';
export * from './resolve';
export * from './admin-db';
