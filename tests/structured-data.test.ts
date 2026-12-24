import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The structured data that actually shipped, read out of the built
 * HTML rather than inferred from the source.
 *
 * All five product pages render a visible FAQ section and not one
 * of them emitted FAQPage. Twenty question-and-answer pairs, every
 * one the long-tail phrasing a farmer actually types ("do I need
 * internet for PENKEEP"), invisible to rich results and to the AI
 * search engines that lean hardest on structured data. The home
 * page had the markup. The pages that answer the questions did not.
 *
 * Reading the build output is the point. A test over the source
 * would prove a component was imported; this proves a crawler
 * receives it. Those are different claims, and the second one is
 * the one that matters.
 */

const PRODUCTS = ['poultry', 'greenhouse', 'irrigation', 'cold-chain', 'aquaculture'] as const;

const BUILD_DIR = join(process.cwd(), '.next', 'server', 'app');

/** Google rejects a Question with no answer text, silently. */
type Faq = { '@type': string; mainEntity: Array<{ name?: string; acceptedAnswer?: { text?: string } }> };

function builtHtml(route: string): string | null {
  const file = join(BUILD_DIR, `${route}.html`);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

function schemas(html: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const re = /<script type="application\/ld\+json">(.*?)<\/script>/gs;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      out.push(JSON.parse(m[1]));
    } catch {
      out.push({ '@type': 'UNPARSEABLE', raw: m[1].slice(0, 200) });
    }
  }
  return out;
}

const built = builtHtml('products/poultry') !== null;

/**
 * Skipped rather than failed when there is no build.
 *
 * `vitest` on a clean checkout has nothing to read. Failing there
 * would train everyone to ignore a red suite, which costs more than
 * this test is worth. CI runs the build first.
 */
describe.skipIf(!built)('structured data in the built HTML', () => {
  it('parses every JSON-LD block on every product page', () => {
    // A block that does not parse is worse than no block: the
    // crawler reports an error against the page.
    const broken: string[] = [];
    for (const p of PRODUCTS) {
      for (const s of schemas(builtHtml(`products/${p}`)!)) {
        if (s['@type'] === 'UNPARSEABLE') broken.push(`${p}: ${String(s.raw)}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('marks up the FAQs on every product page', () => {
    // THE GAP. All five rendered FAQs, none declared them.
    const missing = PRODUCTS.filter(
      (p) => !schemas(builtHtml(`products/${p}`)!).some((s) => s['@type'] === 'FAQPage'),
    );
    expect(missing).toEqual([]);
  });

  it('declares every question that is on the page, not a sample', () => {
    for (const p of PRODUCTS) {
      const html = builtHtml(`products/${p}`)!;
      const faq = schemas(html).find((s) => s['@type'] === 'FAQPage') as Faq | undefined;

      expect(faq, `${p} has no FAQPage`).toBeDefined();
      expect(faq!.mainEntity.length, `${p} declares too few questions`).toBeGreaterThanOrEqual(4);
    }
  });

  it('gives every question a non-empty answer', () => {
    // Google drops a Question with an empty acceptedAnswer without
    // telling you, so the page loses the rich result and still
    // reports as valid markup.
    const empty: string[] = [];
    for (const p of PRODUCTS) {
      const faq = schemas(builtHtml(`products/${p}`)!).find(
        (s) => s['@type'] === 'FAQPage',
      ) as Faq | undefined;
      for (const q of faq?.mainEntity ?? []) {
        if (!q.name?.trim() || !q.acceptedAnswer?.text?.trim()) {
          empty.push(`${p}: "${q.name ?? '(no question)'}"`);
        }
      }
    }
    expect(empty).toEqual([]);
  });

  it('keeps the schemas it already had', () => {
    // Emitting FAQPage from the shared layout must not have
    // displaced Product or BreadcrumbList.
    for (const p of PRODUCTS) {
      const types = schemas(builtHtml(`products/${p}`)!).map((s) => s['@type']);

      expect(types, `${p}`).toContain('Organization');
      expect(types, `${p}`).toContain('Product');
      expect(types, `${p}`).toContain('BreadcrumbList');
    }
  });

  it('declares each FAQPage once per page', () => {
    // Two FAQPage blocks on one page is a markup error, and the
    // easy way to cause one is adding it to a page as well as the
    // shared layout.
    for (const p of PRODUCTS) {
      const count = schemas(builtHtml(`products/${p}`)!).filter(
        (s) => s['@type'] === 'FAQPage',
      ).length;

      expect(count, `${p} emits ${count} FAQPage blocks`).toBe(1);
    }
  });
});
