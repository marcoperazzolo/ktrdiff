#!/usr/bin/env node
// Prints what CHANGELOG.md says about the version in packages/cli/package.json: the text of its
// GitHub release (.github/workflows/release.yml). It fails when there is no such section, so
// `npm run verify` stops a version nobody described.
//
//   ## 0.5.0            ◀── the version of packages/cli
//   …these lines…       ──▶ stdout
//   ## 0.4.0-dev
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The changelog next to this folder; the packages where npm runs, the root of the repository.
const changelog = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'CHANGELOG.md'), 'utf8');
const versionOf = (name) => JSON.parse(readFileSync(`packages/${name}/package.json`, 'utf8')).version;
const version = versionOf('cli');
if (versionOf('core') !== version) fail(`packages/core is ${versionOf('core')}, packages/cli is ${version}: one engine, one version`);

const section = changelog.split(/^## /m).slice(1).find((s) => s.split(/\r?\n/, 1)[0].trim() === version);
const notes = section?.slice(section.indexOf('\n') + 1).trim();
if (!notes) fail(`CHANGELOG.md has no "## ${version}" section: write what changed for the people who use it`);
process.stdout.write(`${notes}\n`);

function fail(message) { console.error(`release-notes: ${message}`); process.exit(1); }
