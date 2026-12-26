import { describe, expect, it } from 'vitest';

import {
  CLEAR_MS,
  DEMO_CAPTION,
  DEMO_EXAMPLES,
  HOLD_MS,
  HOLD_MONEY_BONUS_MS,
  TYPE_MS,
  demoSchedule,
  formatNaira,
  showsMoney,
  readSentence,
  readSpans,
  saveLabel,
  sentenceOnScreen,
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

  it('greenhouse leads with the sentence a form cannot answer', () => {
    const r = readSentence('greenhouse', DEMO_EXAMPLES.greenhouse[0]);

    // Same bar the poultry lead has to clear. One harvest chip
    // demonstrates nothing a dropdown could not do; two crops kept
    // apart in one sentence is the whole argument for typing.
    const picked = r.chips.filter((c) => c.label === 'Harvested');
    expect(picked).toHaveLength(2);
    expect(picked.some((c) => c.value.includes('tomato'))).toBe(true);
    expect(picked.some((c) => c.value.includes('cucumber'))).toBe(true);

    // And nothing of what the visitor typed is left unread.
    expect(r.unread).toBe('');
    expect(r.refused).toHaveLength(0);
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

describe('the greenhouse page reads a crop as a crop', () => {
  // WHAT THIS USED TO ASSERT, and why it changed.
  //
  // The shipped parser read any crate as a crate of eggs and
  // multiplied by thirty without consulting the noun, so
  // "harvested 40 crates of tomatoes" came back as 1,200 eggs.
  // While that was true, the only honest thing a marketing page
  // could do was refuse the sentence, and this block asserted the
  // refusal so the page could never repeat the app's defect to a
  // grower.
  //
  // The app has been fixed. The page now does the better thing it
  // was waiting for: it reads the picking. The old assertion is
  // gone rather than loosened, because "refused" is no longer the
  // behaviour anyone wants to pin.
  const CROP_SENTENCES: ReadonlyArray<readonly [string, number, string]> = [
    ['harvested 40 crates of tomatoes', 40, 'tomato'],
    ['picked 40 crates of tomatoes', 40, 'tomato'],
    ['picked 12 baskets of cucumber', 12, 'cucumber'],
  ];

  for (const [sentence, quantity, crop] of CROP_SENTENCES) {
    it(`"${sentence}" is read as a harvest of ${crop}`, () => {
      const r = readSentence('greenhouse', sentence);

      // Not an egg in sight, which is the original point of this block.
      expect(r.chips.find((c) => c.label === 'Eggs')).toBeUndefined();
      expect(r.chips.some((c) => c.value.includes('egg'))).toBe(false);
      expect(r.refused).toHaveLength(0);

      const chip = r.chips.find((c) => c.label === 'Harvested');
      expect(chip).toBeDefined();
      // The crop reads in the chip itself. "Harvested 40 crates" is
      // the question, not the answer, and the chip is the only
      // thing most visitors read.
      expect(chip!.value).toContain(String(quantity));
      expect(chip!.value).toContain(crop);
    });
  }

  it('does not multiply a crate of tomatoes by thirty', () => {
    // The old answer, pinned so it cannot come back by another route.
    const r = readSentence('greenhouse', 'harvested 40 crates of tomatoes');

    expect(r.chips.some((c) => c.value.includes('1,200'))).toBe(false);
    expect(r.chips.some((c) => c.value.includes('1200'))).toBe(false);
  });

  it('still answers the same crates with eggs on the poultry page', () => {
    // Proving the guard is the noun and not a blanket ban on
    // crates: a layer farm saying "12 crates" does mean eggs.
    const r = readSentence('poultry', 'collected 12 crates');

    expect(r.chips.find((c) => c.label === 'Eggs')?.value).toBe('360 eggs');
    expect(r.refused).toHaveLength(0);
  });

  it('refuses a crop harvest on the poultry page', () => {
    /**
     * THE BUG THIS PINS, which this page had.
     *
     * enabledKinds was called without the vertical, so it treated
     * the vertical as unknown and allowed a harvest everywhere.
     * The poultry page answered "harvested 40 crates of tomatoes"
     * with a tidy harvest chip: a visitor shown the app recording
     * a crop their farm does not grow, on the one page whose job
     * is to prove the verticals are genuinely set up differently.
     */
    const r = readSentence('poultry', 'harvested 40 crates of tomatoes');

    expect(r.chips.find((c) => c.label === 'Harvested')).toBeUndefined();
    expect(r.refused.length).toBeGreaterThan(0);
    // Worded for a visitor, not lifted from the app's settings
    // screen: someone reading a marketing page has never seen
    // "Daily record settings" and has nothing to turn on.
    expect(r.refused[0]).not.toContain('Daily record settings');
  });

  it('reads a harvest on the irrigation page too', () => {
    const r = readSentence('irrigation', 'harvested 30 bags of maize');

    expect(r.chips.find((c) => c.label === 'Harvested')?.value).toContain('maize');
    expect(r.refused).toHaveLength(0);
  });

  it('reads a picking and a cost from one sentence', () => {
    // The sentence the greenhouse page now opens with. Both halves
    // have to land, or the example teaches the wrong lesson.
    const r = readSentence('greenhouse', 'picked 12 baskets of cucumber and spent 12k on netting');

    expect(r.chips.find((c) => c.label === 'Harvested')?.value).toContain('cucumber');
    expect(r.chips.find((c) => c.label === 'Spent')?.value).toBe('\u20a612,000');
    expect(r.refused).toHaveLength(0);
  });
});

describe('what the second sync brought the page', () => {
  // The vendored reader is the app's reader, so a fix in the app
  // reaches the page only when someone syncs it. Between the two
  // syncs the page shipped a demo that was already wrong in the
  // app's own terms. These pin what arrived, so a later sync that
  // drops any of it fails here rather than on the live site.

  it('no longer sells twelve birds off a greenhouse', () => {
    // The worst of the three. A crop was not a saleable item, so
    // the clause fell through to the bird-sale kind: a greenhouse
    // recorded twelve head of livestock leaving a farm that keeps
    // no animals, and the sixty thousand naira vanished, because
    // that kind has no money field to put it in.
    const r = readSentence('greenhouse', 'sold 12 baskets of pepper for 60000');

    expect(r.chips.some((c) => c.label === 'Sold')).toBe(true);
    // The money is the part that was being dropped on the floor.
    expect(r.chips.some((c) => c.value.includes('60,000'))).toBe(true);
    expect(r.refused).toHaveLength(0);
  });

  it('reads two crops in one sentence as two pickings', () => {
    // The reader filed one harvest per sentence, so the cucumber
    // in this sentence went to "Not filed" and a visitor watched
    // the page lose half of what they typed.
    const r = readSentence(
      'greenhouse',
      'harvested 40 crates of tomatoes and picked 12 baskets of cucumber',
    );

    const picked = r.chips.filter((c) => c.label === 'Harvested');
    expect(picked).toHaveLength(2);
    expect(picked.some((c) => c.value.includes('tomato'))).toBe(true);
    expect(picked.some((c) => c.value.includes('cucumber'))).toBe(true);
    expect(r.unread).toBe('');
  });

  it('knows the words a grower actually uses', () => {
    // A thin crop list is worse than no crop list. An unknown crop
    // word does not fail quietly, it gets claimed by whichever
    // poultry rule matches the container: garden egg came back as
    // three eggs, and pepper as three hundred and sixty.
    for (const [sentence, crop] of [
      ['harvested 3 baskets of garden egg', 'garden egg'],
      ['picked 12 baskets of pepper', 'pepper'],
    ] as const) {
      const chip = readSentence('greenhouse', sentence).chips
        .find((c) => c.label === 'Harvested');

      expect(chip, sentence).toBeDefined();
      expect(chip!.value).toContain(crop);
      expect(chip!.value).not.toContain('egg' + 's');
    }
  });

  it('still refuses every one of these on the poultry page', () => {
    // The vertical gate has to hold for the new words too, or the
    // page quietly starts recording crops on a poultry farm again.
    for (const sentence of [
      'picked 12 baskets of pepper',
      'harvested 3 baskets of garden egg',
    ]) {
      const r = readSentence('poultry', sentence);

      expect(r.chips.some((c) => c.label === 'Harvested'), sentence).toBe(false);
      expect(r.refused.length, sentence).toBeGreaterThan(0);
    }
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

describe('the demo types itself', () => {
  const VERTICALS: DemoVertical[] = [
    'poultry',
    'aquaculture',
    'greenhouse',
    'irrigation',
    'cold-chain',
  ];

  it('types the next sentence one character at a time, in order', () => {
    const { frames, endsAt } = demoSchedule(
      'poultry',
      '3 birds died',
      'sold 200 birds for 1.8 million',
    );

    // The clear comes first, then the typing.
    expect(frames[0].text).toBe('');

    const typing = frames.slice(1);
    expect(typing).toHaveLength('sold 200 birds for 1.8 million'.length);

    // Every frame is the sentence one character longer than the last.
    typing.forEach((frame, i) => {
      expect(frame.text).toBe('sold 200 birds for 1.8 million'.slice(0, i + 1));
    });

    // Strictly increasing, or a later frame lands before an earlier
    // one and the box types backwards.
    for (let i = 1; i < frames.length; i += 1) {
      expect(frames[i].at).toBeGreaterThan(frames[i - 1].at);
    }

    expect(frames[frames.length - 1].text).toBe('sold 200 birds for 1.8 million');
    expect(endsAt).toBe(frames[frames.length - 1].at);
  });

  it('holds longer when the finished state puts money on screen', () => {
    // The sentences differ only in whether a figure is left to read.
    const money = demoSchedule('poultry', 'sold 200 birds for 1.8 million', 'x');
    const plain = demoSchedule('poultry', '3 birds died', 'x');

    expect(showsMoney('poultry', 'sold 200 birds for 1.8 million')).toBe(true);
    expect(showsMoney('poultry', '3 birds died')).toBe(false);

    expect(money.frames[0].at).toBe(HOLD_MS + HOLD_MONEY_BONUS_MS);
    expect(plain.frames[0].at).toBe(HOLD_MS);
    expect(money.frames[0].at).toBeGreaterThan(plain.frames[0].at);
  });

  it('starts typing only after the box has been cleared', () => {
    const { frames } = demoSchedule('poultry', '3 birds died', 'hello');
    const cleared = frames[0].at;
    const firstKey = frames[1].at;

    expect(firstKey).toBe(cleared + CLEAR_MS + TYPE_MS);
  });

  it('gets round every vertical in a time a visitor would actually wait', () => {
    for (const vertical of VERTICALS) {
      const examples = DEMO_EXAMPLES[vertical];
      let total = 0;

      for (let i = 0; i < examples.length; i += 1) {
        const current = examples[i];
        const next = examples[(i + 1) % examples.length];
        total += demoSchedule(vertical, current, next).endsAt;
      }

      // A full cycle of three sentences. Long enough that each is
      // readable, short enough that someone who scrolls to this
      // section sees more than one of them. Both ends are asserted:
      // a typo in a constant that made this 90 seconds would show up
      // as a section that looks frozen.
      expect(total).toBeGreaterThan(15_000);
      expect(total).toBeLessThan(45_000);
    }
  });

  it('never schedules a frame at or before zero', () => {
    // A frame at 0 fires in the same tick as the first paint and the
    // server-rendered sentence is gone before it is read.
    for (const vertical of VERTICALS) {
      const examples = DEMO_EXAMPLES[vertical];
      for (let i = 0; i < examples.length; i += 1) {
        const { frames } = demoSchedule(
          vertical,
          examples[i],
          examples[(i + 1) % examples.length],
        );
        for (const frame of frames) {
          expect(frame.at).toBeGreaterThan(0);
        }
      }
    }
  });

  it('types every shipped example to completion', () => {
    // The loop advances on the last frame, so a sentence whose final
    // frame is short of the full text would loop on a truncated one
    // forever.
    for (const vertical of VERTICALS) {
      const examples = DEMO_EXAMPLES[vertical];
      for (let i = 0; i < examples.length; i += 1) {
        const next = examples[(i + 1) % examples.length];
        const { frames } = demoSchedule(vertical, examples[i], next);
        expect(frames[frames.length - 1].text).toBe(next);
      }
    }
  });
});

describe('which sentence the box is showing', () => {
  const A = '3 birds died';
  const B = 'sold 200 birds for 1.8 million';

  it('names the sentence being typed, not the one that finished', () => {
    // THE ONE THAT CAUGHT THE PILL BUG. Mid-type the box holds a
    // prefix of B, and answering A lit the previous sentence's pill
    // for the whole of the next sentence.
    expect(sentenceOnScreen('sold 200 bi', A, B)).toBe(B);
    expect(sentenceOnScreen('s', A, B)).toBe(B);
  });

  it('names the finished sentence while it is being held', () => {
    expect(sentenceOnScreen(A, A, B)).toBe(A);
    expect(sentenceOnScreen(B, A, B)).toBe(B);
  });

  it('names the sentence about to be typed while the box is empty', () => {
    expect(sentenceOnScreen('', A, B)).toBe(B);
  });

  it('leaves a visitor\u2019s own words alone', () => {
    // Once someone types their own farm in, completing it to a demo
    // sentence would throw their words away.
    expect(sentenceOnScreen('9 fish died in pond 4', A, B)).toBe('9 fish died in pond 4');
  });

  it('completes every shipped example from any prefix of it', () => {
    for (const vertical of ['poultry', 'aquaculture', 'greenhouse', 'irrigation', 'cold-chain'] as const) {
      const examples = DEMO_EXAMPLES[vertical];
      for (let i = 0; i < examples.length; i += 1) {
        const current = examples[i];
        const next = examples[(i + 1) % examples.length];
        for (let n = 0; n <= next.length; n += 1) {
          const answer = sentenceOnScreen(next.slice(0, n), current, next);
          // Either the sentence being typed, or the one being held
          // where the prefix is still ambiguous between them. Never
          // a fragment, which is what a visitor would inherit.
          expect([current, next]).toContain(answer);
        }
      }
    }
  });
});
