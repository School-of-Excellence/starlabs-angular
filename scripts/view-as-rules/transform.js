#!/usr/bin/env node
/*
 * transform.js — make Firebase rules refuse every write from a "View as participant" session.
 *
 *   node transform.js <in.rules> <out.rules>
 *
 * The viewer pass minted by the viewAsToken Cloud Function carries the custom claim viewer:true.
 * Firebase rules can only GRANT access (if any matching allow passes, the request passes), so a
 * separate "deny viewers" block cannot work. Instead this script:
 *   1. adds   function isViewer()   right inside the service's top match block, and
 *   2. rewrites every allow statement that grants a write method (write, create, update, delete):
 *        allow read, write: if C;   →   allow read: if C;
 *                                         allow write: if (C) && !isViewer();
 *      (the write goes on its own line, at the same indent, so the console shows one rule per line)
 *      Read methods (read, get, list) keep their condition exactly. `if false` writes are left alone.
 * Comments and every other line are kept byte for byte, so a diff against the live rules shows only
 * these changes.
 *
 * Run it on the LIVE rules pulled right before a deploy (see README.md): the starlabs-test rules
 * are edited in the Firebase console and are not kept in any repo.
 */
"use strict";
const fs = require("fs");

const READS = new Set(["read", "get", "list"]);
const WRITES = new Set(["write", "create", "update", "delete"]);

const FN = (indent) => [
  `${indent}// View as participant (read-only): passes from the viewAsToken function carry viewer:true.`,
  `${indent}// Added by scripts/view-as-rules/transform.js; every write rule below ends in !isViewer().`,
  `${indent}function isViewer() {`,
  `${indent}  return request.auth != null && request.auth.token.get('viewer', false) == true;`,
  `${indent}}`,
];

// Splits a line into [code, comment] on the first // that starts a comment. Rules match paths here
// never contain "//" (only %20-style escapes), so no string handling is needed; checked by a test.
function splitComment(line) {
  const i = line.indexOf("//");
  return i === -1 ? [line, ""] : [line.slice(0, i), line.slice(i)];
}

const ALLOW_RE = /allow\s+([a-z,\s]+?)\s*:\s*if\s+([^;]+?)\s*;/g;

function rewriteCode(code, stats) {
  const lead = (code.match(/^\s*/) || [""])[0];
  return code.replace(ALLOW_RE, (whole, methodList, cond, offset) => {
    const methods = methodList.split(",").map((m) => m.trim()).filter(Boolean);
    for (const m of methods) {
      if (!READS.has(m) && !WRITES.has(m)) throw new Error(`Unknown rules method "${m}" in: ${whole}`);
    }
    const reads = methods.filter((m) => READS.has(m));
    const writes = methods.filter((m) => WRITES.has(m));
    stats.allows++;
    if (writes.length === 0) return whole;
    if (cond.trim() === "false") return whole;
    stats.rewritten++;
    const w = `allow ${writes.join(", ")}: if (${cond.trim()}) && !isViewer();`;
    if (!reads.length) return w;
    // same indent as this allow when it starts the line, one step deeper when it follows other code
    const indent = code.slice(0, offset).trim() === "" ? lead : lead + "  ";
    return `allow ${reads.join(", ")}: if ${cond.trim()};\n${indent}${w}`;
  });
}

function transform(src) {
  const lines = src.split("\n");
  const out = [];
  const stats = { allows: 0, rewritten: 0, fnInserted: false };
  let inBlock = false;
  const anchor = /^\s*match\s*\/(databases\/\{database\}\/documents|b\/\{bucket\}\/o)\s*\{\s*$/;
  for (const line of lines) {
    if (inBlock) {
      out.push(line);
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (/^\s*\/\*/.test(line) && !line.includes("*/")) {
      inBlock = true;
      out.push(line);
      continue;
    }
    const [code, comment] = splitComment(line);
    out.push(rewriteCode(code, stats) + comment);
    if (!stats.fnInserted && anchor.test(code)) {
      const indent = (line.match(/^\s*/)[0] || "") + "  ";
      out.push(...FN(indent));
      stats.fnInserted = true;
    }
  }
  if (src.includes("function isViewer()")) throw new Error("Input already has isViewer(): run on the live rules, not on an output.");
  if (!stats.fnInserted) throw new Error("Could not find the top match block to add isViewer() to.");
  return { text: out.join("\n"), stats };
}

module.exports = { transform, rewriteCode, splitComment };

if (require.main === module) {
  const [, , inPath, outPath] = process.argv;
  if (!inPath || !outPath) {
    console.error("usage: node transform.js <in.rules> <out.rules>");
    process.exit(2);
  }
  const { text, stats } = transform(fs.readFileSync(inPath, "utf8"));
  fs.writeFileSync(outPath, text);
  console.log(`${inPath} → ${outPath}: ${stats.allows} allow statements, ${stats.rewritten} write rules now end in !isViewer()`);
}
