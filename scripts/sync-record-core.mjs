#!/usr/bin/env node
/**
 * Copy the app's record parser into this site, verbatim.
 *
 * The landing page tells a visitor that the box they are typing into
 * runs the same reader the farm app runs. That sentence is either
 * true or it is marketing, and the difference is this script.
 *
 * It copies the files from a real checkout of the app, at a named git
 * ref, and records the commit and a sha256 of every file in
 * SYNCED-FROM.json. tests/record-core-vendor.test.ts then checks the
 * files still hash to what was recorded, so a well-meaning edit to
 * the vendored copy fails the build instead of quietly making the
 * page's claim false.
 *
 * Why vendor at all, rather than depend on the package: the two repos
 * deploy separately. Vercel builds this site from this repo alone and
 * has never heard of the app's checkout, so a file: dependency or a
 * workspace would build here and fail there. A published package
 * would be better and is the right answer the day there is a registry
 * to publish to. Until then, copy it and make drift loud.
 *
 * Usage:
 *   node scripts/sync-record-core.mjs [path-to-fsino-use] [ref]
 *
 * Defaults to ../fsino-use and main.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The transitive closure of parseQuickRecord and parseStockMoves,
 * plus enabled-kinds.
 *
 * enabled-kinds is not needed to parse a sentence; it is needed to be
 * honest about one. It is how the app decides that a farm which does
 * not keep layers has no use for an egg count, and the demo asks it
 * the same question for the same reason. Without it the greenhouse
 * page would answer "harvested 40 crates of tomatoes" with an egg
 * harvest, because the shipped vocabulary reads any crate as eggs.
 */
const FILES = [
  'parse.ts',
  'stock-move.ts',
  'enabled-kinds.ts',
  'vocabulary.ts',
  'stock-vocabulary.ts',
  'overlay.ts',
  'protocol.ts',
  'types.ts',
];

const UPSTREAM_REPO = 'elitetouch/fsino-use';
const UPSTREAM_PATH = 'src/record-core/src';
const DEST = 'src/vendor/record-core';

const appRoot = resolve(process.argv[2] ?? '../fsino-use');
const ref = process.argv[3] ?? 'main';

const git = (...args) =>
  execFileSync('git', ['-C', appRoot, ...args], { encoding: 'utf8' }).trim();

let commit;
try {
  commit = git('rev-parse', ref);
} catch {
  console.error(`Cannot read ${ref} in ${appRoot}.`);
  console.error('Pass the path to a checkout of the app:');
  console.error('  node scripts/sync-record-core.mjs ../fsino-use main');
  process.exit(1);
}

mkdirSync(DEST, { recursive: true });

const files = {};
for (const name of FILES) {
  // Read the file AT THE REF, not from the working tree. Syncing from
  // whatever happens to be checked out is how you end up shipping
  // somebody's half-finished branch to the marketing site.
  const body = git('show', `${ref}:${UPSTREAM_PATH}/${name}`);
  const withNewline = body.endsWith('\n') ? body : `${body}\n`;
  writeFileSync(join(DEST, name), withNewline);
  files[name] = createHash('sha256').update(withNewline).digest('hex');
}

writeFileSync(
  join(DEST, 'SYNCED-FROM.json'),
  `${JSON.stringify(
    {
      _comment:
        'Written by scripts/sync-record-core.mjs. Do not edit by hand, and do not edit the .ts files beside it: both are checked by tests/record-core-vendor.test.ts. This file is what makes the live demo\u2019s claim checkable.',
      repo: UPSTREAM_REPO,
      path: UPSTREAM_PATH,
      ref,
      commit,
      syncedAt: new Date().toISOString().slice(0, 10),
      files,
    },
    null,
    2,
  )}\n`,
);

console.log(`Synced ${FILES.length} files from ${UPSTREAM_REPO}@${commit.slice(0, 9)} (${ref})`);
for (const name of FILES) {
  const lines = readFileSync(join(DEST, name), 'utf8').split('\n').length;
  console.log(`  ${name.padEnd(22)} ${String(lines).padStart(5)} lines`);
}
