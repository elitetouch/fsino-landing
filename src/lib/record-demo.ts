import { enabledKinds } from '@/vendor/record-core/enabled-kinds';
import { parseQuickRecord } from '@/vendor/record-core/parse';
import { parseStockMoves } from '@/vendor/record-core/stock-move';
import type { DailyRecordPrefs } from '@/vendor/record-core/types';
import { KEYWORDS, type FieldKind } from '@/vendor/record-core/vocabulary';

/**
 * The live demo's brain.
 *
 * The site says the box on the page runs the same reader the farm app
 * runs. This module is what makes that true rather than a slogan: it
 * calls the app's own parseQuickRecord and parseStockMoves, vendored
 * verbatim from elitetouch/fsino-use (see
 * src/vendor/record-core/SYNCED-FROM.json for the commit), and turns
 * what comes back into chips.
 *
 * No React in here. The thing worth guarding is what the page claims
 * a sentence means, and that is testable without rendering anything.
 *
 * THE HONESTY PROBLEM, AND HOW THIS SOLVES IT
 *
 * The parser grew up on a poultry-only app, and its vocabulary still
 * shows it. Ask it to read "harvested 40 crates of tomatoes" and it
 * answers with 1,200 eggs, because it reads any crate as a crate of
 * eggs and multiplies by thirty. It does the same for "picked 40
 * crates of tomatoes". The word tomatoes is not consulted.
 *
 * On a poultry-only app that was harmless. On a marketing page for
 * five verticals it is not, and the wrong fix would be for the demo
 * to quietly drop egg chips on the greenhouse page. That hides a real
 * defect behind marketing, which is worse than the defect.
 *
 * So the demo asks the question the app asks. Each vertical is given
 * the daily-record preferences a real farm of that kind would have,
 * and every field goes through the app's own enabledKinds. A
 * greenhouse farm does not record eggs, so the egg chip is refused
 * with the app's own words, the same refusal a real greenhouse farmer
 * would see. Nothing is hidden; the reason is printed.
 *
 * The gap is real and it is reported, not papered over. Until the
 * parser learns crops, the greenhouse and irrigation pages demo what
 * genuinely works today, which is money.
 */

export type DemoVertical =
  | 'poultry'
  | 'aquaculture'
  | 'greenhouse'
  | 'irrigation'
  | 'cold-chain';

export interface DemoChip {
  /** The farmer's word for it: "Died", "Feed", "Spent". */
  readonly label: string;
  /** Already formatted for reading: "15", "2 bags", "₦45,000". */
  readonly value: string;
  /** A unit conversion the parser made, shown so it can be checked. */
  readonly note?: string;
  /** `low` is rendered differently. The app never silently drops these. */
  readonly confidence: 'high' | 'low';
  /** Why to look twice, from the parser, never free text. */
  readonly caution?: string;
}

export interface DemoReading {
  readonly chips: readonly DemoChip[];
  /** Words the reader could not place. Shown, never swallowed. */
  readonly unread: string;
  /**
   * What this vertical does not record, and what it would mean
   * somewhere else. Written for a visitor, not for a farmer inside
   * the app.
   */
  readonly refused: readonly string[];
  readonly understoodNothing: boolean;
  /** "Save 3 entries", or "Save 1 entry". Never "Save 1 entries". */
  readonly saveLabel: string;
  /**
   * The normalised clauses the reader built fields from.
   *
   * Exposed so readSpans can mark the typed words in place. Not for
   * display: these are lowercased and rewritten, not the farmer's
   * own words.
   */
  readonly sources: readonly string[];
}

/**
 * What a real farm of each kind records.
 *
 * These mirror the daily-record settings the tenant app ships for
 * each vertical. They are the reason the demo can be run on five
 * pages without claiming five things that are not true.
 */
const PREFS: Record<DemoVertical, DailyRecordPrefs> = {
  // Layers: the full set, eggs included. The richest demo, and the
  // only vertical where an egg chip is a correct answer.
  poultry: {
    feed: { include: true },
    water: { include: true },
    vaccination: { include: true },
    treatment: { include: true },
    bird_weight: { include: true },
    bird_count: { dead: true, culled: true, sold: true, lost: true },
    eggs: { include: true },
  },
  // Fish die, eat, are weighed and are sold. They do not lay.
  aquaculture: {
    feed: { include: true },
    water: { include: true },
    treatment: { include: true },
    bird_weight: { include: true },
    bird_count: { dead: true, culled: false, sold: true, lost: true },
    eggs: { include: false },
  },
  // A tunnel records what it cost and what it sold. Both of those are
  // ledger entries that no daily-record switch governs, so they work.
  // Everything else here is off, which is what stops a crate of
  // tomatoes being filed as three hundred and sixty eggs.
  greenhouse: {
    feed: { include: false },
    water: { include: true },
    vaccination: { include: false },
    treatment: { include: false },
    bird_weight: { include: false },
    bird_count: {},
    eggs: { include: false },
  },
  irrigation: {
    feed: { include: false },
    water: { include: true },
    vaccination: { include: false },
    treatment: { include: false },
    bird_weight: { include: false },
    bird_count: {},
    eggs: { include: false },
  },
  // Not used: cold chain goes through parseStockMoves, which is a
  // different parser with a different shape. Present so the record is
  // exhaustive and a new vertical cannot be added without deciding.
  'cold-chain': {},
};

/** The farmer's word for each kind, on the chip. */
const CHIP_LABEL: Partial<Record<FieldKind, string>> = {
  dead: 'Died',
  culled: 'Culled',
  sold: 'Sold',
  lost: 'Missing',
  feed: 'Feed',
  water: 'Water',
  eggs: 'Eggs',
  weight: 'Weight',
  vaccination: 'Vaccinated',
  treatment: 'Treated',
  egg_weight: 'Egg weight',
  expense: 'Spent',
  produce_sale: 'Sold',
  harvest: 'Harvested',
};

/**
 * The vertical as the APP spells it.
 *
 * The page uses 'cold-chain' with a hyphen because that is what
 * the URL says, and the app's own tables use 'cold_chain'. One
 * character, and it is the whole difference between
 * enabledKinds answering about a cold store and answering about
 * a vertical it has never heard of.
 */
const APP_VERTICAL: Record<DemoVertical, string> = {
  poultry: 'poultry',
  aquaculture: 'aquaculture',
  greenhouse: 'greenhouse',
  irrigation: 'irrigation',
  'cold-chain': 'cold_chain',
};

/** What this vertical calls itself, in a sentence. */
const VERTICAL_NOUN: Record<DemoVertical, string> = {
  poultry: 'a poultry farm',
  aquaculture: 'a fish farm',
  greenhouse: 'a greenhouse',
  irrigation: 'an irrigated field',
  'cold-chain': 'a cold store',
};

/** What the kind would have been, said for someone outside the app. */
const REFUSAL_NOUN: Partial<Record<FieldKind, string>> = {
  eggs: 'an egg harvest',
  egg_weight: 'an egg weight',
  vaccination: 'a vaccination',
  treatment: 'a treatment',
  weight: 'a weight check',
  feed: 'a feed entry',
  water: 'a watering',
  dead: 'a death',
  culled: 'a cull',
  sold: 'a head of stock sold',
  lost: 'a missing head of stock',
  harvest: 'a crop harvest',
};

/**
 * Where the same words WOULD have landed.
 *
 * This used to be the words "a poultry farm", written into the
 * sentence once, which was true for every kind the table held
 * because every one of them was a poultry kind. A harvest broke
 * that: refused on the poultry page, the old sentence read "a
 * poultry farm does not record a crop harvest. On a poultry farm
 * the same words would." It contradicted itself in nine words.
 *
 * Naming the home vertical per kind is also the more useful
 * sentence. A visitor who sees where their words belong learns
 * something about the product; a visitor told they belong
 * somewhere they already are learns that the page is broken.
 */
const REFUSAL_HOME: Partial<Record<FieldKind, string>> = {
  harvest: 'a greenhouse',
};

function refusalFor(vertical: DemoVertical, kind: FieldKind): string | null {
  const noun = REFUSAL_NOUN[kind];
  if (!noun) return null;

  const home = REFUSAL_HOME[kind] ?? 'a poultry farm';
  const here = capitalise(VERTICAL_NOUN[vertical]);

  return `${here} does not record ${noun}, so it filed nothing. On ${home} the same words would.`;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Naira, grouped, no decimals. Nigerian farms do not price in kobo. */
export function formatNaira(amount: number): string {
  return `\u20a6${Math.round(amount).toLocaleString('en-NG')}`;
}

/**
 * A count and its unit, pluralised from a table.
 *
 * Never by adding "s". The app shipped "fishs" once by doing that,
 * and the rule has been in force since.
 */
const UNIT_PLURAL: Record<string, string> = {
  bag: 'bags',
  bags: 'bags',
  crate: 'crates',
  crates: 'crates',
  carton: 'cartons',
  cartons: 'cartons',
  litre: 'litres',
  litres: 'litres',
  kg: 'kg',
  egg: 'eggs',
  eggs: 'eggs',
  hour: 'hours',
  hours: 'hours',
};

function withUnit(value: number, unit?: string): string {
  const n = Number.isInteger(value) ? value.toLocaleString('en-NG') : String(value);
  if (!unit) return n;
  const key = unit.toLowerCase();
  if (value === 1) {
    const singular = Object.entries(UNIT_PLURAL).find(([, p]) => p === UNIT_PLURAL[key])?.[0];
    return `${n} ${singular ?? unit}`;
  }
  return `${n} ${UNIT_PLURAL[key] ?? unit}`;
}

/** "Save 1 entry" / "Save 3 entries". */
export function saveLabel(count: number): string {
  if (count === 0) return 'Nothing to save yet';
  return count === 1 ? 'Save 1 entry' : `Save ${count} entries`;
}

const EMPTY: DemoReading = {
  chips: [],
  unread: '',
  refused: [],
  understoodNothing: false,
  saveLabel: saveLabel(0),
  sources: [],
};

function readFlockSentence(vertical: DemoVertical, text: string): DemoReading {
  const result = parseQuickRecord(text);
  /**
   * THE VERTICAL IS PASSED, AND IT HAS TO BE.
   *
   * Without it enabledKinds treats the vertical as unknown and
   * allows a harvest everywhere, so the poultry page answered
   * "harvested 40 crates of tomatoes" with a tidy harvest chip.
   * A visitor on the poultry page would have been shown the app
   * recording a crop their farm does not grow, on the one page
   * whose whole job is to prove the five verticals are genuinely
   * set up differently.
   */
  const allowed = enabledKinds(PREFS[vertical], APP_VERTICAL[vertical]);

  const chips: DemoChip[] = [];
  const refused: string[] = [];

  for (const field of result.fields) {
    if (!allowed.has(field.kind)) {
      // The decision is the app's, through enabledKinds. The wording
      // is not: notTrackedReason ends with "Turn it on in Daily
      // record settings", which is the right sentence for a farmer
      // standing in the app and a confusing one for a visitor who
      // has never seen it.
      //
      // Saying which vertical refused it, and what the same words
      // would have meant elsewhere, turns the refusal into the
      // clearest evidence on the page that the five verticals are
      // genuinely set up differently.
      const reason = refusalFor(vertical, field.kind);
      if (reason && !refused.includes(reason)) refused.push(reason);
      continue;
    }

    const isMoney = field.kind === 'expense' || field.kind === 'produce_sale';
    /**
     * The crop belongs in the value, not in a note.
     *
     * "Harvested 40 crates" is the question, not the answer, and
     * the chip is the only thing most visitors will read. Written
     * as one phrase for the same reason the app and the server
     * both write it that way: a grower checking the page against
     * their own screen should see the same sentence.
     */
    const crop = typeof field.detail?.cropLabel === 'string'
      ? field.detail.cropLabel.toLowerCase()
      : null;
    const measured = withUnit(field.value, field.unit);

    chips.push({
      label: CHIP_LABEL[field.kind] ?? field.kind,
      value: isMoney
        ? formatNaira(field.value)
        : crop !== null && field.kind === 'harvest'
          ? `${measured} of ${crop}`
          : measured,
      note:
        field.conversionNote ??
        (field.amount !== undefined ? `for ${formatNaira(field.amount)}` : undefined),
      confidence: field.confidence,
      caution: field.caution,
    });
  }

  return {
    chips,
    unread: result.leftover,
    refused,
    understoodNothing: result.understoodNothing,
    saveLabel: saveLabel(chips.length),
    sources: result.fields.filter((f) => allowed.has(f.kind)).map((f) => f.sourceText),
  };
}

function readStockSentence(text: string): DemoReading {
  // Cold chain is a different parser: stock through a door, not
  // events in a pen. No batches or rooms are supplied, so the demo
  // reads the movement and not which consignment it belonged to,
  // which is the part that needs a real farm behind it.
  const result = parseStockMoves(text);

  const chips: DemoChip[] = result.movements.map((m) => {
    const direction = m.verb === 'in' ? 'In' : m.verb === 'out' ? 'Out' : 'Moved';
    const where = m.destination ? ` to ${m.destination}` : '';
    // Quantity and label are both optional: "moved 10 bags into cold
    // room 1" as a second clause comes back with no label at all. The
    // chip says what is known and nothing else, because "undefined"
    // on a marketing page is worse than a shorter chip.
    const amount = m.quantity === undefined ? '' : withUnit(m.quantity, m.unit);
    return {
      label: m.label ? `${direction}: ${m.label}` : direction,
      value: `${amount}${where}`.trim() || 'recorded',
      confidence: m.confidence === 'high' ? 'high' : 'low',
    };
  });

  return {
    chips,
    unread: result.leftover,
    refused: [],
    understoodNothing: result.understoodNothing,
    saveLabel: saveLabel(chips.length),
    sources: result.movements.map((m) => m.sourceText),
  };
}

/**
 * One sentence in, what the app would record out.
 *
 * Never throws. A marketing page that crashes on a typed character is
 * worse than one with no demo, and dictation produces strange input.
 */
export function readSentence(vertical: DemoVertical, text: string): DemoReading {
  if (typeof text !== 'string' || text.trim() === '') return EMPTY;
  try {
    return vertical === 'cold-chain'
      ? readStockSentence(text)
      : readFlockSentence(vertical, text);
  } catch {
    return EMPTY;
  }
}

/** One run of characters from what the visitor typed, kept verbatim. */
export interface ReadSpan {
  readonly text: string;
  /** True when this word is one the reader actually acted on. */
  readonly read: boolean;
}

/**
 * Which of the typed words did the work.
 *
 * This is what the demo marks in place, under the visitor's own
 * sentence, and it is the whole argument the section makes: not "we
 * understood it" but "here is the part we understood". A farmer told
 * that software is clever has no reason to believe it. A farmer who
 * watches four of their own words go green while the other six stay
 * grey has watched it being read.
 *
 * MARKING THE CLAUSE WOULD HAVE BEEN A LIE. The first version of
 * this marked every word of the clause a field came from, which is
 * the obvious thing to do because the parser hands the clause back.
 * Then "the rain was heavy so 12 fish died" came back as one clause
 * and the page lit up the weather. Nothing read the rain. The label
 * over the box says these are the words it used, and "rain" was not
 * used for anything.
 *
 * So a word is marked only when it is one of three things, all taken
 * from the parser rather than guessed at here:
 *
 *   1. a word the shipped KEYWORDS table matched for that field's
 *      kind, which is literally what classified the clause;
 *   2. a number, which is what it carried;
 *   3. the unit it was counted in.
 *
 * Everything else stays grey, filler and subject alike. It looks
 * more modest than marking the clause, and it is the stronger
 * demonstration: a visitor can see the reader picking words out of a
 * sentence rather than swallowing it whole.
 *
 * The runs are returned in order and concatenate back to exactly the
 * input. The component renders them behind a transparent textarea,
 * so any drift would show as text sliding out from under the caret.
 */
export function readSpans(text: string, reading: DemoReading): readonly ReadSpan[] {
  if (typeof text !== 'string' || text === '') return [];
  if (reading.chips.length === 0) return [{ text, read: false }];

  const meaning = new Set<string>();
  const add = (raw: string) => {
    for (const token of raw.split(/\s+/)) {
      const clean = token.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
      if (clean !== '') meaning.add(clean);
    }
  };

  for (const source of reading.sources) {
    // 1. the words that classified it, from the app's own table.
    for (const { re } of KEYWORDS) {
      // The shipped regexes are unanchored and not global; matching
      // once per keyword is enough to know whether its words are in
      // this clause, and a global copy would need its lastIndex
      // managed across clauses.
      const hit = source.match(re);
      if (hit) add(hit[0]);
    }
    // 2 and 3. numbers, and the word that follows one, which is how
    // a unit is written in every sentence this reads.
    for (const m of source.matchAll(/(\d[\d.]*)\s*(\p{L}+)?/gu)) {
      add(m[1]);
      if (m[2]) add(m[2]);
    }
  }

  const parts = text.split(/(\s+)/);
  const spans: ReadSpan[] = [];

  for (const part of parts) {
    if (part === '') continue;
    const clean = part.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    const read = clean !== '' && meaning.has(clean);

    const last = spans[spans.length - 1];
    if (last && last.read === read) {
      spans[spans.length - 1] = { text: last.text + part, read };
    } else {
      spans.push({ text: part, read });
    }
  }

  return spans;
}

/**
 * The sentences each page offers.
 *
 * Every one is covered by a test asserting what it reads, so an
 * example cannot rot into a demo that shows a visitor nothing. They
 * are written the way a farmer talks, not the way a parser likes:
 * lower case, no punctuation to speak of, amounts as "45k" and "1.8
 * million".
 */
export const DEMO_EXAMPLES: Record<DemoVertical, readonly string[]> = {
  poultry: [
    '3 birds died, gave 2 bags of starter and collected 12 crates',
    '15 birds died and I gave them 2 bags of feed',
    'sold 200 birds for 1.8 million',
  ],
  aquaculture: [
    '20 fish died and I gave them 3 bags of feed',
    'sold 150kg of catfish for 450k',
    'gave 3 bags of feed and spent 18k on diesel',
  ],
  greenhouse: [
    // The picking first. It is what a grower runs the tunnel for,
    // and until the reader understood crops these two pages could
    // only show money and water, which is a thin case for a
    // vertical whose whole point is what comes off the plants.
    // Two crops in one sentence, which is the sentence a form
    // cannot answer: a visitor sees the reader keep tomatoes and
    // cucumbers apart instead of adding two different things into
    // one number. The second sync is what made it possible.
    'harvested 40 crates of tomatoes and picked 12 baskets of cucumber',
    'sold 40 crates of tomatoes for 120000',
    'bought 3 bags of fertiliser for 45000',
  ],
  irrigation: [
    'harvested 30 bags of maize',
    'watered for 3 hours and spent 15k on diesel',
    'bought diesel for the pump for 15000',
  ],
  'cold-chain': [
    'moved 12 cartons of fish into the cold room',
    'received 80 bags of maize',
    'moved 40 crates of tomatoes into room 2',
  ],
};

/** The line under each demo, per vertical. Plain, and true. */
export const DEMO_CAPTION: Record<DemoVertical, string> = {
  poultry:
    'This is the reader itself, running on this page. Type anything a farmer would say.',
  aquaculture:
    'The same reader, with the settings a fish farm uses. Deaths, feed, sales and costs.',
  greenhouse:
    'Costs and sales today. The reader does not know crops yet, so it says so rather than guessing.',
  irrigation:
    'Costs, sales and watering today. The reader does not know crops yet, so it says so rather than guessing.',
  'cold-chain':
    'A different reader, for stock going through a door. Quantity, unit, and which room.',
};

/* ------------------------------------------------------------------ *
 * The demo types itself
 * ------------------------------------------------------------------ */

/**
 * Why the section types on its own.
 *
 * A visitor who does not type sees a box with a sentence already in
 * it and has no reason to believe the sentence was read rather than
 * drawn. Watching the words go green one at a time is the whole
 * argument, and it has to happen without being asked for, because
 * most visitors will never click anything.
 *
 * The timings match the demo already running on the farm app's own
 * marketing page, so the two feel like one product rather than two
 * teams. They were measured there against what there is to read, not
 * picked as round numbers.
 */
export const TYPE_MS = 45;
export const HOLD_MS = 4_200;
export const HOLD_MONEY_BONUS_MS = 1_600;
export const CLEAR_MS = 500;

export type DemoFrame = { readonly at: number; readonly text: string };

/**
 * Does the finished state of this sentence put money on screen?
 *
 * A money sentence leaves a figure to read, so it holds longer. Asked
 * of the reader rather than hard-coded per example, so adding a
 * sentence to DEMO_EXAMPLES cannot give it the wrong reading time.
 */
export function showsMoney(vertical: DemoVertical, text: string): boolean {
  // The figure lands in the value for a cost ("\u20a618,000") and in the
  // note for a sale ("200" / "for \u20a61,800,000"), so both are read.
  // Checking only the value made every sale sentence, which is the
  // one a visitor most wants to finish reading, the one that cleared
  // soonest.
  return readSentence(vertical, text).chips.some(
    (chip) =>
      chip.value.includes('\u20a6') || (chip.note?.includes('\u20a6') ?? false),
  );
}

/**
 * One turn of the loop: hold on what is finished, clear it, then type
 * the next sentence a character at a time.
 *
 * Hold first, type second, which is the opposite of the obvious
 * order and the reason the server-rendered page is worth looking at:
 * the first thing painted is a finished reading, with real chips, so
 * the section says what it is before a single timer has fired and
 * says the same thing to a crawler and to a phone that never ran the
 * script.
 */
export function demoSchedule(
  vertical: DemoVertical,
  current: string,
  next: string,
): { frames: readonly DemoFrame[]; endsAt: number } {
  const hold = HOLD_MS + (showsMoney(vertical, current) ? HOLD_MONEY_BONUS_MS : 0);
  const frames: DemoFrame[] = [{ at: hold, text: '' }];

  const startTyping = hold + CLEAR_MS;
  for (let i = 1; i <= next.length; i += 1) {
    frames.push({ at: startTyping + i * TYPE_MS, text: next.slice(0, i) });
  }

  return { frames, endsAt: startTyping + next.length * TYPE_MS };
}

/**
 * Which of the two sentences the box is showing right now.
 *
 * During the hold it is the one that finished; during the typing it
 * is the one being typed, of which the box holds a prefix. Two
 * places need this answer and they must not disagree: the pill that
 * lights up under the box, and the handover that completes the
 * sentence when a visitor takes the box over. Asking the text
 * rather than tracking a phase keeps them the same answer.
 */
export function sentenceOnScreen(
  text: string,
  current: string,
  next: string,
): string {
  if (text === current || text === next) return text;
  if (next.startsWith(text)) return next;
  if (current.startsWith(text)) return current;
  return text;
}
