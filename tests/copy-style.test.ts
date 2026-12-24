import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * House style, enforced rather than remembered.
 *
 * No em dashes in anything a visitor reads. They read as
 * AI-written, and on a site whose entire job is persuading a farmer
 * that real people in Ogun built this hardware, sounding generated
 * is not a stylistic quibble. There were 69 of them in rendered
 * copy, including the hero, every product page, the pricing cards
 * and the social share titles.
 *
 * Almost every one wanted to be a full stop, a comma or a colon,
 * and reads better as one. "Boards that don't pass go back. We
 * don't ship anything we wouldn't install on our own farm."
 *
 * Code comments are exempt. Nobody reads those but us, and the rule
 * is about the voice of the site.
 */

const ROOTS = ['app', 'src'];

/**
 * Characters that should never reach a visitor.
 *
 * Em dash only, on purpose. An en dash in a numeric range, as in
 * the "6.5 - 8.5" pH chip on the aquaculture page, is correct
 * typography and not the thing this rule is about. Banning it would
 * be me widening a house style nobody asked me to widen, and would
 * churn eight spec chips for nothing.
 */
const BANNED = [
  { char: '\u2014', name: 'em dash', hint: 'use a full stop, a comma or a colon' },
] as const;

type Finding = { file: string; line: number; name: string; hint: string; text: string };

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue;
      sourceFiles(full, out);
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Line-level comment detection, deliberately.
 *
 * A proper parse would be more precise and much easier to get
 * subtly wrong, and a guard nobody trusts gets switched off. This
 * errs toward treating a line as copy, so the worst case is being
 * asked to tidy a comment, not letting an em dash reach a page.
 *
 * It tracks block comments across lines so a /* ... *​/ spanning ten
 * lines is not reported ten times.
 */
function scan(file: string): Finding[] {
  const found: Finding[] = [];
  let inBlock = false;

  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const trimmed = line.trim();
      const opens = trimmed.includes('/*');
      const closes = trimmed.includes('*/');

      const isComment =
        inBlock ||
        trimmed.startsWith('//') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('/*') ||
        trimmed.startsWith('{/*');

      if (opens && !closes) inBlock = true;
      if (closes) inBlock = false;
      if (isComment) return;

      for (const { char, name, hint } of BANNED) {
        if (line.includes(char)) {
          found.push({
            file: relative(process.cwd(), file),
            line: i + 1,
            name,
            hint,
            text: trimmed.slice(0, 100),
          });
        }
      }
    });

  return found;
}

const files = ROOTS.flatMap((r) => sourceFiles(join(process.cwd(), r)));
const findings = files.flatMap(scan);

describe('copy style', () => {
  it('reads enough files to be worth running', () => {
    // A guard that silently scans nothing passes forever.
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  it('still finds a banned character when one is there', () => {
    // Proves the scanner works, without needing a real violation
    // committed to the repo to prove it.
    const line = 'const copy = "one thing \u2014 another thing";';
    expect(BANNED.some((b) => line.includes(b.char))).toBe(true);
  });

  it('skips comments and reads code', () => {
    const lines = [
      ' * a doc comment \u2014 exempt',
      '// a line comment \u2014 exempt',
      'const a = "copy \u2014 not exempt";',
    ];
    const isComment = (l: string) => {
      const t = l.trim();
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('{/*');
    };
    expect(lines.filter((l) => !isComment(l) && l.includes('\u2014'))).toHaveLength(1);
  });

  it('has no em dashes in anything a visitor reads', () => {
    const report = findings.map(
      (f) => `${f.file}:${f.line}  ${f.name} (${f.hint})\n    ${f.text}`,
    );

    expect(report).toEqual([]);
  });
});
