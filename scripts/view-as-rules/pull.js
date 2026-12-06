#!/usr/bin/env node
/*
 * pull.js — save the LIVE rules of a project into live/, plus live/releases.json recording which
 * ruleset each release pointed to at pull time (deploy.js refuses to run if that has changed).
 *
 *   ACCESS_TOKEN=$(gcloud auth print-access-token) node pull.js starlabs-test
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { client, localName } = require("./rulesApi");

(async () => {
  const project = process.argv[2];
  const token = process.env.ACCESS_TOKEN;
  if (!project || !token) {
    console.error("usage: ACCESS_TOKEN=$(gcloud auth print-access-token) node pull.js <project>");
    process.exit(2);
  }
  const api = client(project, token);
  const dir = path.join(__dirname, "live");
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { project, pulledAt: new Date().toISOString(), releases: {} };
  for (const r of await api.releases()) {
    const id = r.name.split("/releases/")[1];
    const file = localName(id);
    if (!file) continue;
    const rs = await api.ruleset(r.rulesetName);
    fs.writeFileSync(path.join(dir, file), rs.source.files[0].content);
    manifest.releases[id] = { file, rulesetName: r.rulesetName, sourceFileName: rs.source.files[0].name };
    console.log(`${id} → live/${file} (${r.rulesetName.split("/").pop()})`);
  }
  fs.writeFileSync(path.join(dir, "releases.json"), JSON.stringify(manifest, null, 2) + "\n");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
