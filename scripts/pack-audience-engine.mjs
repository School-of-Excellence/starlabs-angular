#!/usr/bin/env node
// Packs the audience engine (src/app/Participant Intelligence/audience-engine) into an npm package
// and installs it into a Cloud Functions folder as `@starlabs/audience-engine` (a file: dependency on
// functions/packages/starlabs-audience-engine-<version>.tgz — the folder communicationPlannerSchedule
// already installs from).
//
//   node scripts/pack-audience-engine.mjs <path-to-functions-folder>
//
// Run by .github/workflows/sync-audience-engine.yml on every push to `development` that touches the
// engine; by hand only to try a change against a local functions checkout.
//
// Why a vendored .tgz: `firebase deploy` uploads functions/ and Cloud Build runs `npm install` there.
// Cloud Build cannot log in to GitHub, so the package has to travel inside the uploaded folder.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'src/app/Participant Intelligence/audience-engine';
const OUT = 'dist/audience-engine';
const PKG = '@starlabs/audience-engine';
const TGZ_PREFIX = 'starlabs-audience-engine-';
// Files outside the engine folder it may use. Each must itself import nothing (checked below), so it
// can never pull Angular or Firebase in.
const ALLOWED_OUTSIDE = ['src/app/Participants Profile Management/participants-analytics/participants-analytics.engine.ts'];

const fnDir = process.argv[2];
if (!fnDir || !fs.existsSync(path.join(fnDir, 'package.json'))) {
  console.error('usage: node scripts/pack-audience-engine.mjs <functions folder containing package.json>');
  process.exit(1);
}
const fn = path.resolve(fnDir);

// version = version.ts + the starlabs-angular commit it was packed from
const base = fs.readFileSync(`${SRC}/version.ts`, 'utf8').match(/ENGINE_VERSION\s*=\s*'([0-9]+\.[0-9]+\.[0-9]+)'/)?.[1];
if (!base) throw new Error(`${SRC}/version.ts: ENGINE_VERSION must be a plain 'x.y.z' string`);
const sha = (process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD']).toString()).trim().slice(0, 8);
const version = `${base}-${sha}`;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1. one CommonJS file for Node 22
const result = await build({
  entryPoints: [`${SRC}/index.ts`],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: `${OUT}/index.cjs`,
  metafile: true,
  logLevel: 'warning',
});

// 2. the engine must be self-contained: no Angular, no Firebase, nothing outside its folder except
//    the allow-listed dependency-free files
const inputs = result.metafile.inputs;
const outside = Object.keys(inputs).filter((f) => !f.startsWith(`${SRC}/`) && !ALLOWED_OUTSIDE.includes(f));
if (outside.length) {
  throw new Error(`audience-engine imports code outside ${SRC}:\n  ${outside.join('\n  ')}`);
}
for (const f of ALLOWED_OUTSIDE) {
  if (inputs[f]?.imports.length) throw new Error(`${f} is allowed in the engine only while it imports nothing`);
}

// 3. type declarations
// (the app compiles with strict off, so the declarations are emitted the same way; the outside
// file's .d.ts lands under OUT with its folder path, which index.d.ts' relative import points at)
execFileSync(
  'npx',
  ['tsc', `${SRC}/index.ts`, '--declaration', '--emitDeclarationOnly', '--skipLibCheck', '--isolatedModules',
    '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', '--rootDir', 'src/app', '--outDir', `${OUT}/types`],
  { stdio: 'inherit' }
);

// 4. package.json + pack
fs.writeFileSync(
  `${OUT}/package.json`,
  JSON.stringify(
    {
      name: PKG,
      version,
      description: 'Participant audience filter engine, packed from starlabs-angular. Do not edit; change the source in starlabs-angular.',
      main: 'index.cjs',
      types: 'types/Participant Intelligence/audience-engine/index.d.ts',
      license: 'UNLICENSED',
      private: true,
    },
    null,
    2
  ) + '\n'
);
// functions/packages: the folder the functions repo already uses for this package (operator, 2026-12-23).
const PKG_DIR = 'packages';
const vendor = path.join(fn, PKG_DIR);
fs.mkdirSync(vendor, { recursive: true });
// only the previous engine tgz is replaced; anything else in packages/ is left alone
for (const f of fs.readdirSync(vendor)) if (f.startsWith(TGZ_PREFIX) && f.endsWith('.tgz')) fs.rmSync(path.join(vendor, f));
execFileSync('npm', ['pack', '--silent', '--pack-destination', vendor], { cwd: OUT, stdio: 'inherit' });
const tgz = `${TGZ_PREFIX}${version}.tgz`;
if (!fs.existsSync(path.join(vendor, tgz))) throw new Error(`npm pack did not produce ${PKG_DIR}/${tgz}`);

// 5. point functions at it (package.json + lock only; node_modules is the deploy's job)
execFileSync('npm', ['install', '--package-lock-only', '--save', '--ignore-scripts', `file:${PKG_DIR}/${tgz}`], { cwd: fn, stdio: 'inherit' });

console.log(`${PKG}@${version} → ${path.relative(process.cwd(), vendor)}/${tgz}`);
