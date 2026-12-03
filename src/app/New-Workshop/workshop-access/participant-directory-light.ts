// The participant directory, read LIGHT (2026-12-01): only `name` and `email` of every `participant metadata` doc.
//
// WHY. The pickers (Dashboard Access, Affiliate invite) and the workshop dashboard's Enroll dialog need three short
// strings per person, but the client SDKs (full and Lite) always download WHOLE documents — and participant metadata
// docs are large (journeys, products, tiers, …), so the first open of the Enroll dialog sat on "Loading existing
// participants…" while thousands of full documents came down. Firestore's REST `runQuery` takes a field mask
// (`select`), so this asks for the two fields only: the same documents (same reads, same security rules — it is sent
// with the signed-in user's ID token), a small fraction of the bytes. It is a plain request of its own, so it does not
// queue behind the dashboard's live listeners either (see workshop-dashboard.new-user-data.ts).
// Read in pages ordered by document name, so no single response is huge. Emulator builds send it to the emulator.
// Read-only. Not a component (no hooks). The caller falls back to the SDK read when this throws.
import type { FirebaseApp } from 'firebase/app';
import { environment } from '../../../environments/environment';

export interface LightPerson { id: string; name: string; email: string; }

const COLLECTION = 'participant metadata';
export const LIGHT_PAGE_SIZE = 5000;
const PAGE_TIMEOUT_MS = 45_000;

/** The runQuery endpoint for this app: the emulator in emulator builds, Firestore otherwise. */
export function runQueryUrl(projectId: string, emulator?: { host: string; port: number } | null): string {
  const path = `/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:runQuery`;
  return emulator ? `http://${emulator.host}:${emulator.port}${path}` : `https://firestore.googleapis.com${path}`;
}

/** One page: name + email only, ordered by document name, after `afterName` (a full document name) when given. */
export function pageQuery(afterName: string | null, pageSize = LIGHT_PAGE_SIZE): any {
  const q: any = {
    from: [{ collectionId: COLLECTION }],
    select: { fields: [{ fieldPath: 'name' }, { fieldPath: 'email' }] },
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: pageSize,
  };
  if (afterName) q.startAt = { values: [{ referenceValue: afterName }], before: false };
  return { structuredQuery: q };
}

const text = (v: any): string => {
  if (!v || typeof v !== 'object') return '';
  if (typeof v.stringValue === 'string') return v.stringValue.trim();
  if (v.integerValue !== undefined) return String(v.integerValue);
  if (typeof v.doubleValue === 'number') return String(v.doubleValue);
  return '';
};

/** The documents of one runQuery response, and the last document's full name (for the next page). */
export function parsePage(body: unknown): { people: LightPerson[]; lastName: string | null; count: number } {
  const people: LightPerson[] = [];
  let lastName: string | null = null;
  let count = 0;
  for (const row of Array.isArray(body) ? body : []) {
    if (row?.error) throw new Error(row.error.message || 'runQuery failed');
    const d = row?.document;
    if (!d || typeof d.name !== 'string') continue;
    count++;
    lastName = d.name;
    const id = d.name.slice(d.name.lastIndexOf('/') + 1);
    if (!id) continue;
    people.push({ id, name: text(d.fields?.name), email: text(d.fields?.email) });
  }
  return { people, lastName, count };
}

/**
 * Every participant metadata doc's id, name and email. Throws on any failure (no token, HTTP error, a page that
 * timed out) — the caller then falls back to the SDK read, so the pickers never lose people because of this path.
 */
export async function readDirectoryLight(app: FirebaseApp, idToken: string): Promise<LightPerson[]> {
  const projectId = app?.options?.projectId;
  if (!projectId || !idToken) throw new Error('No project or no signed-in user for the light directory read.');
  const env = environment as any;
  const emu = env?.useEmulators ? env?.emulators?.firestore : null;
  const url = runQueryUrl(projectId, emu);
  const out: LightPerson[] = [];
  let after: string | null = null;
  for (let page = 0; page < 1000; page++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PAGE_TIMEOUT_MS);
    let body: unknown;
    // The timer covers the download too, not just the headers: runQuery streams its documents after a 200 (review
    // 2026-12-01). An abort rejects res.json(), and the caller falls back to the SDK read.
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify(pageQuery(after)),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`Directory read failed: HTTP ${res.status}`);
      body = await res.json();
    } finally {
      clearTimeout(timer);
    }
    const { people, lastName, count } = parsePage(body);
    out.push(...people);
    if (count < LIGHT_PAGE_SIZE || !lastName) return out;
    after = lastName;
  }
  return out;
}
