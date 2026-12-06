// rulesApi.js — the few Firebase Rules API calls pull.js and deploy.js need.
"use strict";

const API = "https://firebaserules.googleapis.com/v1";

function client(project, token) {
  const headers = { Authorization: `Bearer ${token}`, "x-goog-user-project": project, "Content-Type": "application/json" };
  async function call(method, url, body) {
    const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    if (!res.ok) throw new Error(`Rules API ${method} ${url} → ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
    return json;
  }
  return {
    async releases() {
      const out = [];
      let pageToken = "";
      do {
        const j = await call("GET", `${API}/projects/${project}/releases?pageSize=100${pageToken ? `&pageToken=${pageToken}` : ""}`);
        out.push(...(j.releases || []));
        pageToken = j.nextPageToken || "";
      } while (pageToken);
      return out;
    },
    ruleset: (rulesetName) => call("GET", `${API}/${rulesetName}`),
    createRuleset: (fileName, content) =>
      call("POST", `${API}/projects/${project}/rulesets`, { source: { files: [{ name: fileName, content }] } }),
    pointRelease: (releaseName, rulesetName) =>
      call("PATCH", `${API}/${releaseName}`, { release: { name: releaseName, rulesetName } }),
  };
}

// cloud.firestore → default.firestore.rules; cloud.firestore/firestore-forms → firestore-forms.firestore.rules;
// firebase.storage/<bucket> → storage.storage.rules
function localName(releaseId) {
  if (releaseId === "cloud.firestore") return "default.firestore.rules";
  if (releaseId.startsWith("cloud.firestore/")) return `${releaseId.split("/")[1]}.firestore.rules`;
  if (releaseId.startsWith("firebase.storage/")) return "storage.storage.rules";
  return null;
}

module.exports = { client, localName };
