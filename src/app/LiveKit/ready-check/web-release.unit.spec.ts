// web-release.unit.spec.ts — the "is this participant on an older STARLABS version?" rule
// (plan 2026-12-02-participant-web-release).
//
// WHY UNIT: the rule decides who the specialist is told to ask to reload. The edge cases live in the data,
// not the screen: an app from before versions were recorded writes nothing (must be flagged), a local
// build writes "dev", and an unknown latest build (build-info.json missing / offline) must flag nobody.
// Versions look like 1.0.145 (operator 2026-12-02); only the build part (145) is compared, so bumping
// major.minor in the deploy step never makes everyone look old or new.

import { buildNumber, isOlderVersion, oldVersionMessage, webVersion } from './web-release';

const LATEST = { build: 145, version: '1.0.145' };

describe('web version', () => {
  it('WRL-01 flags a participant behind the latest build', () => {
    expect(isOlderVersion('1.0.143', 145)).toBeTrue();
  });

  it('WRL-02 does not flag the latest build, a newer one, or a major.minor bump', () => {
    expect(isOlderVersion('1.0.145', 145)).toBeFalse();
    expect(isOlderVersion('1.0.146', 145)).toBeFalse();
    expect(isOlderVersion('1.1.145', 145)).toBeFalse();
  });

  it('WRL-03 flags an app that never recorded a version, a local build, or junk', () => {
    expect(isOlderVersion(undefined, 145)).toBeTrue();
    expect(isOlderVersion(null, 145)).toBeTrue();
    expect(isOlderVersion('dev', 145)).toBeTrue();
    expect(isOlderVersion('junk', 145)).toBeTrue();
  });

  it('WRL-04 flags nobody when the latest build is unknown', () => {
    expect(isOlderVersion(undefined, 0)).toBeFalse();
    expect(isOlderVersion('1.0.3', 0)).toBeFalse();
  });

  it('WRL-05 names both versions in the specialist line', () => {
    expect(oldVersionMessage('1.0.143', LATEST)).toBe('Old version (1.0.143, latest is 1.0.145) — ask them to reload STARLABS');
    expect(oldVersionMessage(undefined, LATEST)).toBe('Old version (latest is 1.0.145) — ask them to reload STARLABS');
  });

  it('WRL-06 reads the build part back; a local build is "dev"', () => {
    expect(buildNumber('1.0.145')).toBe(145);
    expect(buildNumber('2.3.7')).toBe(7);
    expect(buildNumber(145)).toBe(145);
    expect(buildNumber('dev')).toBeNaN();
    expect(webVersion(145, '1.0.145')).toBe('1.0.145');
    expect(webVersion(0, 'dev')).toBe('dev');
  });
});
