// STARLABS web version (plan 2026-12-02-participant-web-release). Local build: build 0, version "dev".
// The deploy workflow (.github/workflows/deploy_19.yml, "Stamp version") overwrites this file — and
// src/assets/build-info.json — right before `ng build`: version = <major.minor from package.json>.<build>,
// build = the workflow's run number, e.g. 1.0.145.
export const WEB_BUILD = 0;
export const WEB_VERSION = 'dev';
