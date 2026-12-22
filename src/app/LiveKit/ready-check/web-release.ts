import { WEB_BUILD, WEB_VERSION } from '../../build-info';

// STARLABS web version (plan 2026-12-02-participant-web-release, operator 2026-12-02): every deploy is
// <major.minor>.<build>, e.g. 1.0.145 — major.minor set in the deploy step, build = the deploy workflow's run
// number (always increasing). Each participant's call page stores its version as
// openviduroom/<roomId>.releases.<profileId>; the specialist compares the BUILD part with the latest deployed
// build (/assets/build-info.json) and asks anyone behind to reload STARLABS.

export { WEB_BUILD, WEB_VERSION };

/** This app's version: "1.0.145", or "dev" for a local build. Stored in the room doc and FCM_token. */
export function webVersion(build: number = WEB_BUILD, version: string = WEB_VERSION): string {
  return build > 0 && version ? version : 'dev';
}

/** Build number from a stored version: "1.0.145" → 145 (a plain number is accepted too); anything else → NaN. */
export function buildNumber(stored: unknown): number {
  if (typeof stored === 'number') return stored;
  const m = typeof stored === 'string' ? /^\d+\.\d+\.(\d+)$/.exec(stored.trim()) : null;
  return m ? Number(m[1]) : NaN;
}

export interface LatestVersion { build: number; version: string }

/** Latest deployed version, read from the website (not cached). build 0 when unknown — then nobody is flagged. */
export async function fetchLatestVersion(timeoutMs = 5000): Promise<LatestVersion> {
  const unknown = { build: 0, version: '' };
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return unknown;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch('/assets/build-info.json', { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) return unknown;
    const j = await res.json();
    const build = Number(j?.build);
    if (!Number.isFinite(build) || build <= 0) return unknown;
    return { build, version: typeof j?.version === 'string' ? j.version : '' };
  } catch {
    return unknown;
  } finally {
    clearTimeout(timer);
  }
}

/** True when the stored version (missing = an app from before versions were recorded) is behind `latestBuild`. */
export function isOlderVersion(stored: unknown, latestBuild: number): boolean {
  if (!latestBuild) return false;
  const n = buildNumber(stored);
  return !(Number.isFinite(n) && n >= latestBuild);
}

/** Line shown to the specialist for someone behind. */
export function oldVersionMessage(stored: unknown, latest: LatestVersion): string {
  const theirs = typeof stored === 'string' && Number.isFinite(buildNumber(stored)) ? `${stored.trim()}, ` : '';
  const newest = latest.version || `build ${latest.build}`;
  return `Old version (${theirs}latest is ${newest}) — ask them to reload STARLABS`;
}
