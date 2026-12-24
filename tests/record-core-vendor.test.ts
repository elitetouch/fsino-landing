import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The claim on the page, kept honest.
 *
 * The demo tells a visitor that the box they are typing into runs
 * the same reader the farm app runs. That is a factual claim about
 * two repositories, and the only thing standing between it and
 * marketing is this file.
 *
 * Two checks, with different jobs:
 *
 *  1. The vendored files still hash to what the sync recorded. This
 *     catches the likely accident, which is not sabotage: it is
 *     someone fixing a lint warning, renaming a variable, or letting
 *     a formatter run over src/ and quietly turning the copy into a
 *     fork. Runs everywhere, needs nothing.
 *
 *  2. When a checkout of the app is reachable, the recorded commit
 *     still matches what is in it. This catches the slow one, which
 *     is the app's parser moving on while the site keeps telling
 *     visitors it is current. Skipped where the checkout is not
 *     there, which includes the deploy build.
 *
 * Check 2 is a warning by design rather than a failure. The site
 * must stay deployable while the app is mid-change, and a marketing
 * build that will not ship because another repository moved is a
 * worse problem than a demo a few commits behind.
 */

const DIR = join(process.cwd(), 'src', 'vendor', 'record-core');
const MANIFEST = join(DIR, 'SYNCED-FROM.json');

type Manifest = {
  repo: string;
  path: string;
  ref: string;
  commit: string;
  files: Record<string, string>;
};

const manifest: Manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));

describe('the vendored parser is the app\u2019s parser', () => {
  it('records where it came from', () => {
    expect(manifest.repo).toBe('elitetouch/fsino-use');
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.keys(manifest.files).length).toBeGreaterThanOrEqual(7);
  });

  it('every vendored file still hashes to what was synced', () => {
    const wrong: string[] = [];

    for (const [name, expected] of Object.entries(manifest.files)) {
      const file = join(DIR, name);
      if (!existsSync(file)) {
        wrong.push(`${name}: missing`);
        continue;
      }
      const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
      if (actual !== expected) {
        wrong.push(`${name}: edited since the sync`);
      }
    }

    // If this fails, do not fix the hash. Either undo the edit, or
    // make the change in elitetouch/fsino-use and re-run
    // `npm run sync:record-core`. Editing the copy here forks the
    // parser and makes the page's claim false.
    expect(wrong).toEqual([]);
  });

  it('vendors nothing the manifest does not list', () => {
    // A stray .ts in here would be code the page runs that nothing
    // checked and no sync produced.
    const stray = readdirSync(DIR)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => !(f in manifest.files));

    expect(stray).toEqual([]);
  });

  it('is still the current commit of the app, or says how far behind', () => {
    // Where the app's checkout is not reachable, there is nothing to
    // compare against. That is the normal case on a deploy builder.
    const appPath = process.env.FSINO_USE_PATH ?? join(process.cwd(), '..', 'fsino-use');
    if (!existsSync(join(appPath, '.git'))) {
      console.log(`record-core: no checkout at ${appPath}, drift not checked`);
      return;
    }

    let head: string;
    try {
      head = execFileSync('git', ['-C', appPath, 'rev-parse', manifest.ref], {
        encoding: 'utf8',
      }).trim();
    } catch {
      console.log(`record-core: cannot read ${manifest.ref} in ${appPath}, drift not checked`);
      return;
    }

    if (head === manifest.commit) return;

    // Behind is not automatically wrong: the parser files may not
    // have moved at all. Compare the files themselves and only speak
    // up when one of them actually changed.
    let changed: string[] = [];
    try {
      changed = execFileSync(
        'git',
        [
          '-C',
          appPath,
          'diff',
          '--name-only',
          manifest.commit,
          head,
          '--',
          manifest.path,
        ],
        { encoding: 'utf8' },
      )
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .filter((l) => Object.keys(manifest.files).some((f) => l.endsWith(`/${f}`)));
    } catch {
      console.log('record-core: cannot diff against the recorded commit, drift not checked');
      return;
    }

    if (changed.length > 0) {
      console.warn(
        `record-core: the app's parser has moved since this was vendored.\n` +
          `  vendored: ${manifest.commit.slice(0, 9)}\n` +
          `  ${manifest.ref} now: ${head.slice(0, 9)}\n` +
          `  changed: ${changed.join(', ')}\n` +
          `  run: npm run sync:record-core`,
      );
    }

    // Deliberately not an assertion. See the docblock.
    expect(true).toBe(true);
  });
});
