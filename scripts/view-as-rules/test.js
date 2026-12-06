#!/usr/bin/env node
/*
 * test.js — prove the transformed rules (out/) behave like the live rules (live/) for everyone except
 * View-as viewers, and that viewers can read but never write. Uses Google's Rules API "test" call,
 * which evaluates a rules SOURCE against test requests on Google's evaluator WITHOUT deploying it.
 *
 *   ACCESS_TOKEN=$(gcloud auth print-access-token) node test.js [project=starlabs-test]
 *
 * For every allow statement it builds a concrete document path from the enclosing match blocks,
 * then asks, against both sources: create as signed-in user, as viewer, signed out; get as user, as
 * viewer. Pass = user and signed-out results identical before/after, viewer create always DENIED
 * after, viewer get after == user get before.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const PROJECT = process.argv[2] || "starlabs-test";
const TOKEN = process.env.ACCESS_TOKEN;
if (!TOKEN) {
  console.error("Set ACCESS_TOKEN (gcloud auth print-access-token).");
  process.exit(2);
}
const BUCKET = `${PROJECT}.firebasestorage.app`;

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, "");
}

// Walk match blocks; return [{matchPath, line}] for every allow statement that grants a write.
function writeRulePaths(src) {
  const code = stripComments(src);
  const out = [];
  const stack = []; // entries: {match: string|null}
  // A match path is "/", plain segment chars, and {wildcard} tokens (no spaces inside); the block's
  // own "{" follows it, with or without a space (e.g. "match/dashboard/{doc}{").
  const re = /match\s*(\/(?:\{[^}\s\/]*\}|[^\s{\/]+|\/)*)\s*\{|\{|\}|allow\s+([a-z,\s]+?)\s*:\s*if\s+[^;]+;/g;
  let m;
  while ((m = re.exec(code))) {
    if (m[1] !== undefined) stack.push({ match: m[1] });
    else if (m[0] === "{") stack.push({ match: null });
    else if (m[0] === "}") stack.pop();
    else {
      const methods = m[2].split(",").map((s) => s.trim());
      if (methods.some((x) => ["write", "create", "update", "delete"].includes(x))) {
        const full = stack.filter((s) => s.match).map((s) => s.match).join("");
        out.push({ matchPath: full, line: code.slice(0, m.index).split("\n").length });
      }
    }
  }
  return out;
}

// /databases/{database}/documents/A/{x}/B/{rest=**}  →  /databases/(default)/documents/A/x_1/B/d1
function concretize(matchPath, isStorage) {
  const prefix = isStorage ? /^\/b\/\{bucket\}\/o/ : /^\/databases\/\{database\}\/documents/;
  if (!prefix.test(matchPath)) return null;
  const rest = matchPath.replace(prefix, "").split("/").filter(Boolean);
  const fixed = rest.filter((s) => !/=\*\*\}$/.test(s)).length;
  const hasGlob = rest.some((s) => /=\*\*\}$/.test(s));
  if (!isStorage && !hasGlob && fixed % 2 === 1) return null; // collection-level match, no document
  const globLen = isStorage ? 1 : fixed % 2 === 1 ? 1 : 2;
  const segs = [];
  for (const s of rest) {
    if (/=\*\*\}$/.test(s)) for (let i = 1; i <= globLen; i++) segs.push(`deep${i}`);
    else if (/^\{.*\}$/.test(s)) segs.push(`${s.slice(1, -1)}_1`);
    else segs.push(s);
  }
  const base = isStorage ? `/b/${BUCKET}/o` : "/databases/(default)/documents";
  return `${base}/${segs.join("/")}`;
}

const AUTH = {
  user: { uid: "test_user_1", token: {} },
  viewer: { uid: "test_user_1", token: { viewer: true, viewerBy: "admin_1" } },
  out: null,
};

async function runCases(source, fileName, cases) {
  const results = [];
  for (let i = 0; i < cases.length; i += 100) {
    const chunk = cases.slice(i, i + 100);
    const body = {
      source: { files: [{ name: fileName, content: source }] },
      testSuite: {
        testCases: chunk.map((c) => ({
          expectation: "ALLOW",
          request: { auth: AUTH[c.who], path: c.path, method: c.method },
        })),
      },
    };
    const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "x-goog-user-project": PROJECT, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`Rules API ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
    if (json.issues && json.issues.some((x) => x.severity === "ERROR")) {
      throw new Error(`Rules do not compile: ${JSON.stringify(json.issues).slice(0, 400)}`);
    }
    for (const r of json.testResults) results.push(r.state === "SUCCESS" ? "ALLOW" : "DENY");
  }
  return results;
}

async function checkFile(name) {
  const isStorage = name.endsWith(".storage.rules");
  const live = fs.readFileSync(path.join(__dirname, "live", name), "utf8");
  const next = fs.readFileSync(path.join(__dirname, "out", name), "utf8");
  const rules = writeRulePaths(live);
  const paths = [...new Set(rules.map((r) => concretize(r.matchPath, isStorage)).filter(Boolean))];
  const skipped = rules.filter((r) => !concretize(r.matchPath, isStorage));
  const cases = [];
  for (const p of paths) {
    for (const [who, method] of [["user", "create"], ["viewer", "create"], ["out", "create"], ["user", "get"], ["viewer", "get"], ["user", "delete"], ["viewer", "delete"]]) {
      cases.push({ path: p, who, method });
    }
  }
  const fileName = isStorage ? "storage.rules" : "firestore.rules";
  const before = await runCases(live, fileName, cases);
  const after = await runCases(next, fileName, cases);
  const fails = [];
  let viewerWritesDenied = 0, userWritesAllowedBefore = 0;
  cases.forEach((c, i) => {
    const key = `${c.who} ${c.method} ${c.path}`;
    const isWrite = c.method !== "get";
    if (c.who === "viewer" && isWrite) {
      if (after[i] !== "DENY") fails.push(`viewer can still write: ${key}`);
      else viewerWritesDenied++;
    } else if (c.who === "viewer") {
      const userGetBefore = before[cases.findIndex((d) => d.path === c.path && d.who === "user" && d.method === "get")];
      if (after[i] !== userGetBefore) fails.push(`viewer read differs from user read: ${key}`);
    } else {
      if (before[i] !== after[i]) fails.push(`changed for ${c.who}: ${key} (${before[i]} → ${after[i]})`);
      if (c.who === "user" && isWrite && before[i] === "ALLOW") userWritesAllowedBefore++;
    }
  });
  console.log(`${name}: ${rules.length} write rules, ${paths.length} test paths, ${cases.length} cases per source`);
  console.log(`  user writes allowed (live): ${userWritesAllowedBefore}, viewer writes denied (new): ${viewerWritesDenied}, skipped collection-level matches: ${skipped.length}`);
  if (skipped.length) console.log(`  skipped: ${skipped.map((s) => s.matchPath).join(", ")}`);
  if (fails.length) {
    console.log(`  FAIL (${fails.length}):`);
    fails.slice(0, 20).forEach((f) => console.log(`   - ${f}`));
  } else console.log("  PASS");
  return fails.length === 0;
}

(async () => {
  const names = fs.readdirSync(path.join(__dirname, "live")).filter((f) => f.endsWith(".rules")).sort();
  let ok = true;
  for (const n of names) ok = (await checkFile(n)) && ok;
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
