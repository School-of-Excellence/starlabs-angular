#!/usr/bin/env node
/*
 * deploy.js — publish out/*.rules to a project's live releases through the Rules API.
 *
 *   ACCESS_TOKEN=$(gcloud auth print-access-token) node deploy.js starlabs-test --yes
 *
 * Why not `firebase deploy --only firestore:rules`: this repo's firebase.test.json points at the open
 * firestore.rules test copy, which would replace the console-edited live rules.
 *
 * Safety:
 *   - refuses unless live/releases.json is for the same project;
 *   - refuses if ANY release now points to a different ruleset than at pull time (someone edited the
 *     rules in the console since): pull, transform and test again;
 *   - refuses if an out/ file lacks isViewer();
 *   - prints the old ruleset of every release it changes, so a rollback is pointing it back:
 *       node deploy.js <project> --rollback   (uses live/releases.json)
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { client } = require("./rulesApi");

(async () => {
  const [project, flag] = process.argv.slice(2);
  const token = process.env.ACCESS_TOKEN;
  if (!project || !token || !["--yes", "--rollback"].includes(flag)) {
    console.error("usage: ACCESS_TOKEN=... node deploy.js <project> --yes | --rollback");
    process.exit(2);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "live", "releases.json"), "utf8"));
  if (manifest.project !== project) throw new Error(`live/releases.json is for ${manifest.project}, not ${project}.`);
  const api = client(project, token);
  const current = Object.fromEntries((await api.releases()).map((r) => [r.name.split("/releases/")[1], r]));

  if (flag === "--rollback") {
    for (const [id, m] of Object.entries(manifest.releases)) {
      await api.pointRelease(current[id].name, m.rulesetName);
      console.log(`${id}: back to ${m.rulesetName.split("/").pop()}`);
    }
    return;
  }

  for (const [id, m] of Object.entries(manifest.releases)) {
    if (!current[id]) throw new Error(`Release ${id} no longer exists.`);
    if (current[id].rulesetName !== m.rulesetName) {
      throw new Error(`${id} changed since the pull (${m.rulesetName.split("/").pop()} → ${current[id].rulesetName.split("/").pop()}). Pull, transform and test again.`);
    }
    const out = fs.readFileSync(path.join(__dirname, "out", m.file), "utf8");
    if (!out.includes("function isViewer()")) throw new Error(`out/${m.file} has no isViewer(): run transform.js first.`);
  }
  for (const [id, m] of Object.entries(manifest.releases)) {
    const out = fs.readFileSync(path.join(__dirname, "out", m.file), "utf8");
    const created = await api.createRuleset(m.sourceFileName, out);
    await api.pointRelease(current[id].name, created.name);
    console.log(`${id}: ${m.rulesetName.split("/").pop()} → ${created.name.split("/").pop()}`);
  }
  console.log("Deployed. To undo: node deploy.js " + project + " --rollback");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
