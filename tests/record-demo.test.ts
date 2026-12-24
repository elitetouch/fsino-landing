import { describe, expect, it } from 'vitest';

import {
  DEMO_CAPTION,
  DEMO_EXAMPLES,
  formatNaira,
  readSentence,
  readSpans,
  saveLabel,
  type DemoVertical,
} from '@/lib/record-demo';

/**
 * The demo claims to be the app's own reader. These are the checks
 * that keep that claim worth making.
 *
 * The important ones are not the happy paths. They are:
 *
 *  - every shipped example actually reads, so a page cannot ship a
 *    sentence that shows a visitor an empty box;
 *  - the greenhouse page never answers a crate with an egg count,
 *    which the shipped parser will do if nothing stops it;
 *  - nothing throws, on any input, because this runs on keystroke.
 */

const VERTICALS: DemoVertical[] = [
  'poultry',
  'aquaculture',
  'greenhouse',
  'irrigation',
  'cold-chain',
];

describe('every shipped example reads', () => {
  for (const vertical of VERTICALS) {
    for (const sentence of DEMO_EXAMPLES[vertical]) {
      it(`${vertical}: "${sentence}"`, () => {
        const r = readSentence(vertical, sentence);

        // A demo sentence that produces no chip is a demo that shows
        // a visitor an empty box and makes the product look broken.
        expect(r.chips.length, 'produced no chips').toBeGreaterThan(0);
        expect(r.understoodNothing).toBe(false);

        // Every chip must be readable: a label and a value, no
        // "undefined" leaking into the page.
        for (const chip of r.chips) {
          expect(chip.label.trim()).not.toBe('');
          expect(chip.value.trim()).not.toBe('');
          expect(chip.label).not.toContain('undefined');
          expect(chip.value).not.toContain('undefined');
        }
      });
    }
  }
});

describe('the examples earn their place', () => {
  it('poultry leads with the sentence that shows three records at once', () => {
    const r = readSentence('poultry', DEMO_EXAMPLES.poultry[0]);

    // This is the sentence the home page opens with. It has to show
    // more than one record, or it demonstrates nothing a form could
    // not do.
    expect(r.chips.length).toBeGreaterThanOrEqual(3);
    expect(r.saveLabel).toBe('Save 3 entries');

    // And it has to show the unit conversion, which is the detail
    // that makes a farmer believe it was read rather than matched.
    const eggs = r.chips.find((c) => c.label === 'Eggs');
    expect(eggs?.value).toBe('360 eggs');
    expect(eggs?.note).toContain('12 crates');
  });

  it('reads money said the way people say it', () => {
    const r = readSentence('poultry', 'sold 200 birds for 1.8 million');
    const sold = r.chips.find((c) => c.label === 'Sold');

    expect(sold?.value).toBe('200');
    expect(sold?.note).toBe('for \u20a61,800,000');
  });

  it('reads a fish farm sentence with fish words', () => {
    const r = readSentence('aquaculture', '20 fish died and I gave them 3 bags of feed');

    expect(r.chips.map((c) => c.label)).toEqual(['Died', 'Feed']);
    expect(r.chips[0].value).toBe('20');
    expect(r.chips[1].value).toBe('3 bags');
  });

  it('reads stock through a door for cold chain', () => {
    const r = readSentence('cold-chain', 'moved 12 cartons of fish into the cold room');

    expect(r.chips).toHaveLength(1);
    expect(r.chips[0].label).toBe('Moved: fish');
    expect(r.chips[0].value).toBe('12 cartons to cold room');
  });
});

describe('the greenhouse page does not invent an egg harvest', () => {
  // THE ONE THAT MATTERS.
  //
  // The shipped parser reads any crate as a crate of eggs and
  // multiplies by thirty, without consulting the noun. "harvested 40
  // crates of tomatoes" comes back as 1,200 eggs. That is a real
  // defect in the app and it is reported as one; what must not happen
  // is a marketing page repeating it to a grower.
  const CROP_SENTENCES = [
    'harvested 40 crates of tomatoes',
    'picked 40 crates of tomatoes',
    'harvested 12 crates of pepper today',
  ];

  for (const sentence of CROP_SENTENCES) {
    it(`"${sentence}" is refused, not answered with eggs`, () => {
      const r = readSentence('greenhouse', sentence);

      expect(r.chips.find((c) => c.label === 'Eggs')).toBeUndefined();
      expect(r.chips.some((c) => c.value.includes('egg'))).toBe(false);

      // Refused with a reason the visitor can read, not silently
      // dropped. Silence would look like the reader failed.
      expect(r.refused.length).toBeGreaterThan(0);
      expect(r.refused[0]).toContain('egg harvest');

      // Worded for a visitor, not lifted from the app's settings
      // screen: someone reading a marketing page has never seen
      // "Daily record settings" and has nothing to turn on.
      expect(r.refused[0]).toContain('greenhouse');
      expect(r.refused[0]).not.toContain('Daily record settings');
    });
  }

  it('still answers the same sentence with eggs on the poultry page', () => {
    // Proving the guard is the vertical's settings and not a blanket
    // ban: a layer farm saying "12 crates" does mean eggs.
    const r = readSentence('poultry', 'collected 12 crates');

    expect(r.chips.find((c) => c.label === 'Eggs')?.value).toBe('360 eggs');
    expect(r.refused).toHaveLength(0);
  });
});

describe('it never throws, whatever is typed', () => {
  const NASTY = [
    '',
    '   ',
    '\u0000\u0001',
    'a'.repeat(5000),
    '15 birds died'.repeat(400),
    '<script>alert(1)</script>',
    '{{constructor.constructor("alert(1)")()}}',
    '\u202e\u202d\u200b',
    '🐔🐔🐔',
    '-9999999999999 birds died',
    'NaN birds died and Infinity bags of feed',
    '٣ birds died',
    '15 birds died\n\n\n and 2 bags',
  ];

  for (const vertical of VERTICALS) {
    for (const input of NASTY) {
      it(`${vertical}: ${JSON.stringify(input.slice(0, 28))}`, () => {
        expect(() => readSentence(vertical, input)).not.toThrow();

        const r = readSentence(vertical, input);
        expect(Array.isArray(r.chips)).toBe(true);
        expect(typeof r.saveLabel).toBe('string');

        // Nothing typed may reach the page as markup. The chips are
        // rendered as text by React, but a value carrying a tag would
        // still mean the parser echoed input it should have rejected.
        for (const chip of r.chips) {
          expect(chip.value).not.toContain('<script');
          expect(chip.label).not.toContain('<script');
        }
      });
    }
  }

  it('survives a non-string', () => {
    // Belt and braces: this is reachable from an untyped caller.
    expect(() => readSentence('poultry', undefined as never)).not.toThrow();
    expect(() => readSentence('poultry', 42 as never)).not.toThrow();
    expect(() => readSentence('poultry', {} as never)).not.toThrow();
  });
});

describe('the small things that read as careless', () => {
  it('counts entries in the singular when there is one', () => {
    expect(saveLabel(0)).toBe('Nothing to save yet');
    expect(saveLabel(1)).toBe('Save 1 entry');
    expect(saveLabel(2)).toBe('Save 2 entries');
  });

  it('never builds a plural by adding s', () => {
    const r = readSentence('poultry', 'gave 1 bag of feed');
    const feed = r.chips.find((c) => c.label === 'Feed');

    expect(feed?.value).toBe('1 bag');
    expect(feed?.value).not.toContain('1 bags');
  });

  it('writes naira grouped, with no kobo', () => {
    expect(formatNaira(45000)).toBe('\u20a645,000');
    expect(formatNaira(1800000)).toBe('\u20a61,800,000');
    expect(formatNaira(999.6)).toBe('\u20a61,000');
  });

  it('shows what it could not place instead of swallowing it', () => {
    const r = readSentence('poultry', '3 birds died and the generator broke again');

    expect(r.chips.length).toBeGreaterThan(0);
    expect(r.unread).not.toBe('');
  });

  it('gives every vertical a caption and at least two examples', () => {
    for (const vertical of VERTICALS) {
      expect(DEMO_CAPTION[vertical], vertical).toBeTruthy();
      expect(DEMO_EXAMPLES[vertical].length, vertical).toBeGreaterThanOrEqual(2);
    }
  });

  it('writes no em dashes in the captions', () => {
    for (const vertical of VERTICALS) {
      expect(DEMO_CAPTION[vertical]).not.toContain('\u2014');
    }
  });
});

describe('the marks never claim a word the reader did not act on', () => {
  const marked = (vertical: DemoVertical, text: string) => {
    const spans = readSpans(text, readSentence(vertical, text));
    return spans
      .filter((s) => s.read)
      .flatMap((s) => s.text.trim().split(/\s+/))
      .filter(Boolean)
      .map((w) => w.toLowerCase());
  };

  it('leaves the weather alone', () => {
    // THE ONE THAT CAUGHT THE FIRST VERSION.
    //
    // The parser reads "the rain was heavy so 12 fish died" as a
    // single clause, so marking the clause lit up the rain. Nothing
    // read the rain, and the line above the box says these are the
    // words it used.
    const words = marked('aquaculture', 'the rain was heavy so 12 fish died and i fed them 5 bags');

    expect(words).not.toContain('rain');
    expect(words).not.toContain('heavy');
    expect(words).not.toContain('was');
    expect(words).not.toContain('the');

    // And it still marks what did the work.
    expect(words).toContain('12');
    expect(words).toContain('died');
    expect(words).toContain('5');
    expect(words).toContain('bags');
  });

  it('marks the verb and the number, not the filler around them', () => {
    const words = marked('poultry', 'well anyway i think about 15 birds died overnight unfortunately');

    expect(words).toContain('15');
    expect(words).toContain('died');
    for (const filler of ['well', 'anyway', 'think', 'about', 'unfortunately']) {
      expect(words, `marked "${filler}"`).not.toContain(filler);
    }
  });

  it('marks nothing at all when nothing was read', () => {
    const spans = readSpans(
      'nothing much happened today honestly',
      readSentence('poultry', 'nothing much happened today honestly'),
    );

    expect(spans.every((s) => !s.read)).toBe(true);
  });

  it('rebuilds the typed text exactly, character for character', () => {
    // The marks render in a layer behind a transparent textarea. If
    // the runs do not concatenate back to the input, the highlight
    // slides out from under the caret and the whole effect breaks.
    for (const vertical of VERTICALS) {
      for (const sentence of [
        ...DEMO_EXAMPLES[vertical],
        '  leading and trailing  ',
        'two\n\nnewlines and 3 birds died',
        'tabs\there 15 birds died',
        '15 birds died 🐔 and 2 bags',
      ]) {
        const spans = readSpans(sentence, readSentence(vertical, sentence));
        expect(spans.map((s) => s.text).join(''), `${vertical}: ${JSON.stringify(sentence)}`).toBe(
          sentence,
        );
      }
    }
  });

  it('never throws on hostile input', () => {
    for (const vertical of VERTICALS) {
      for (const input of ['', '   ', 'a'.repeat(4000), '🐔'.repeat(200), '\u202e\u200b']) {
        expect(() => readSpans(input, readSentence(vertical, input))).not.toThrow();
      }
    }
  });
});
