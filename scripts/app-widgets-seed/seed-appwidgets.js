// Copy the live Home widget list (appwidgets) from starlabs-test to production fir-sample-aae4a.
//
//   node seed-appwidgets.js            dry run: reads both projects, writes plan.json + prod-backup.json, writes NOTHING
//   node seed-appwidgets.js --write    creates the docs on PRODUCTION (same doc ids as test), all in one batch
//   node seed-appwidgets.js --undo     deletes exactly the doc ids listed in plan.json from PRODUCTION
//
// Each doc is { widget, displayname, delete: false }, the shape STARLABS app-widgets.service.ts writes.
// --write uses create(), so it fails (and writes nothing) if any of those ids already exists on prod.
// Run with NODE_PATH pointing at a firebase-admin install; uses gcloud application-default credentials.
const fs = require("fs");
const path = require("path");
const admin = require("firebase-admin");

const TEST = "starlabs-test";
const PROD = "fir-sample-aae4a";
const here = __dirname;
const mode = process.argv.includes("--write") ? "write" : process.argv.includes("--undo") ? "undo" : "dry";

(async () => {
  const prod = admin.initializeApp({ projectId: PROD }, "prod").firestore();

  if (mode === "undo") {
    const plan = JSON.parse(fs.readFileSync(path.join(here, "plan.json"), "utf8"));
    const batch = prod.batch();
    for (const w of plan) batch.delete(prod.collection("appwidgets").doc(w.id));
    await batch.commit();
    console.log(`UNDO: deleted ${plan.length} appwidgets docs from ${PROD}`);
    return;
  }

  const test = admin.initializeApp({ projectId: TEST }, "test").firestore();
  const live = (await test.collection("appwidgets").get()).docs
    .filter((d) => d.get("delete") !== true)
    .map((d) => ({ id: d.id, widget: String(d.get("widget") || "").trim(), displayname: String(d.get("displayname") || "").trim() }))
    .sort((a, b) => a.displayname.localeCompare(b.displayname));
  const bad = live.filter((w) => !w.widget || !w.displayname);
  if (bad.length) throw new Error("test docs missing a name: " + JSON.stringify(bad));

  const prodNow = (await prod.collection("appwidgets").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  fs.writeFileSync(path.join(here, "prod-backup.json"), JSON.stringify(prodNow, null, 2));
  fs.writeFileSync(path.join(here, "plan.json"), JSON.stringify(live, null, 2));
  console.log(`${TEST}: ${live.length} live widgets. ${PROD}: ${prodNow.length} appwidgets docs now (backup saved).`);
  const clash = live.filter((w) => prodNow.some((p) => p.id === w.id || p.widget === w.widget || p.displayname === w.displayname));
  if (clash.length) throw new Error("already on prod (by id or name): " + clash.map((c) => c.widget).join(", "));
  for (const w of live) console.log(`  ${w.id}  ${w.widget.padEnd(20)} ${w.displayname}`);

  if (mode === "dry") {
    console.log("DRY RUN: nothing written. Run with --write to create these on production.");
    return;
  }
  const batch = prod.batch();
  for (const w of live) batch.create(prod.collection("appwidgets").doc(w.id), { widget: w.widget, displayname: w.displayname, delete: false });
  await batch.commit();
  const after = (await prod.collection("appwidgets").get()).size;
  console.log(`WRITTEN: ${live.length} docs created on ${PROD}; appwidgets now has ${after} docs.`);
})().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
