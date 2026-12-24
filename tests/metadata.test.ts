import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Every page's title and description must survive contact with a
 * search result.
 *
 * Search engines render roughly 600px of title and about 160
 * characters of description, then cut. Past that the text is not
 * merely wasted: a truncated title is one Google is more likely to
 * discard and rewrite from the page body, which hands away the one
 * line we control.
 *
 * This went unnoticed because nothing warns you. The build passes,
 * the page renders, and the tags are all present and correct in the
 * HTML. You only find out by measuring, so this measures.
 *
 * Where it stood when this was written. Titles include the
 * " · Farm Support Innovation" the layout template appends:
 *
 *     /products/cold-chain    96 chars    238 chars
 *     /products/poultry       92          300
 *     /products/aquaculture   89          211
 *     /products/irrigation    89          215
 *     /products/greenhouse    84          239
 *     /rebrand                66          171
 *     / (home)               104          299
 *
 * The five product pages are the ones that rank for the vertical
 * searches, and every one of them was cut mid-phrase.
 */

const APP_DIR = join(process.cwd(), 'app');

/** What the layout appends to a non-absolute title. */
const TITLE_SUFFIX = ' · Farm Support Innovation';

/** Roughly 600px of title. Beyond this a search engine truncates. */
const TITLE_LIMIT = 60;

/** Roughly where a description gets cut in a result. */
const DESCRIPTION_LIMIT = 160;

/**
 * A description short enough to be a stub is its own problem: it
 * leaves free space in the result that a competitor's does not.
 */
const DESCRIPTION_FLOOR = 70;

type PageMeta = {
  route: string;
  file: string;
  title: string | null;
  titleIsAbsolute: boolean;
  description: string | null;
};

function findPages(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) findPages(full, out);
    else if (entry === 'page.tsx') out.push(full);
  }
  return out;
}

/**
 * Pull the literal out of a `key: '...'` inside the metadata export.
 *
 * Deliberately only matches string literals. A title assembled at
 * runtime cannot be measured here, and silently passing one would
 * make this file a decoration. If that ever happens the page shows
 * up as having no title and the test says so.
 */
function literalAfter(block: string, key: string): string | null {
  const re = new RegExp(`${key}:\\s*\\n?\\s*(['"\`])((?:\\\\.|(?!\\1).)*)\\1`);
  const m = re.exec(block);
  return m ? m[2].replace(/\\'/g, "'").replace(/\\"/g, '"') : null;
}

function readMeta(file: string): PageMeta {
  const src = readFileSync(file, 'utf8');
  const route =
    '/' +
    file
      .replace(APP_DIR, '')
      .replace(/^[/\\]/, '')
      .replace(/[/\\]?page\.tsx$/, '')
      .replace(/\\/g, '/');

  const block = /export const metadata[^=]*=\s*\{([\s\S]*?)\n\};/.exec(src)?.[1] ?? '';
  const absolute = /title:\s*\{[\s\S]*?absolute:/.test(block);

  return {
    route: route === '/' ? '/' : route,
    file,
    title: literalAfter(block, absolute ? 'absolute' : 'title'),
    titleIsAbsolute: absolute,
    description: literalAfter(block, 'description'),
  };
}

const pages = findPages(APP_DIR).map(readMeta).sort((a, b) => a.route.localeCompare(b.route));

/** How the title actually appears in a search result. */
function renderedTitle(p: PageMeta): string {
  if (!p.title) return '';
  return p.titleIsAbsolute ? p.title : p.title + TITLE_SUFFIX;
}

describe('page metadata', () => {
  it('finds every page, so this file cannot silently cover nothing', () => {
    expect(pages.length).toBeGreaterThanOrEqual(12);
    expect(pages.map((p) => p.route)).toContain('/products/poultry');
  });

  it('gives every page its own title and description', () => {
    // A page without one inherits the site default, so every result
    // for it reads identically to the home page.
    const missing = pages
      .filter((p) => !p.title || !p.description)
      .map((p) => `${p.route} (title: ${p.title ? 'yes' : 'NO'}, description: ${p.description ? 'yes' : 'NO'})`);

    expect(missing).toEqual([]);
  });

  it('keeps every title inside what a search result shows', () => {
    const over = pages
      .map((p) => ({ route: p.route, len: renderedTitle(p).length, text: renderedTitle(p) }))
      .filter((p) => p.len > TITLE_LIMIT)
      .map((p) => `${p.route}: ${p.len} chars "${p.text}"`);

    expect(over).toEqual([]);
  });

  it('keeps every description inside what a search result shows', () => {
    const over = pages
      .filter((p) => (p.description?.length ?? 0) > DESCRIPTION_LIMIT)
      .map((p) => `${p.route}: ${p.description!.length} chars`);

    expect(over).toEqual([]);
  });

  it('does not leave a description so short it wastes the space', () => {
    const under = pages
      .filter((p) => p.description !== null && p.description.length < DESCRIPTION_FLOOR)
      .map((p) => `${p.route}: ${p.description!.length} chars`);

    expect(under).toEqual([]);
  });

  it('never says the brand twice in one title', () => {
    // A non-absolute title containing the brand gets the brand
    // appended again by the template: "Farmspeak is now Farm Support
    // Innovation · Farm Support Innovation".
    const doubled = pages
      .filter((p) => {
        const t = renderedTitle(p);
        return (t.match(/Farm Support Innovation/g) ?? []).length > 1;
      })
      .map((p) => `${p.route}: "${renderedTitle(p)}"`);

    expect(doubled).toEqual([]);
  });

  it('gives each page a distinct title and description', () => {
    // Duplicates make search engines pick one page and drop the
    // rest, and on a site whose whole point is five verticals, that
    // is four verticals nobody finds.
    const titles = pages.map((p) => renderedTitle(p));
    const descriptions = pages.map((p) => p.description);

    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it('leads every product title with what the page is about', () => {
    // "Smart Poultry Farm Management" earns the click. The brand
    // does not, and it is already appended on the end.
    const products = pages.filter((p) => p.route.startsWith('/products/'));

    expect(products.length).toBe(5);
    for (const p of products) {
      expect(p.title!.startsWith('Farm Support'), `${p.route} leads with the brand`).toBe(false);
    }
  });
});
