'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  DEMO_CAPTION,
  DEMO_EXAMPLES,
  demoSchedule,
  readSentence,
  readSpans,
  sentenceOnScreen,
  type DemoVertical,
} from '@/lib/record-demo';

/**
 * The reader, running on the page.
 *
 * INTERACTION THESIS. The words the reader understood are marked
 * where the farmer typed them, so a visitor watching their own
 * sentence go green learns in one glance that it was read and not
 * pattern-matched: a transparent textarea over a mirrored highlight
 * layer, settling in 90ms, because the only doubt a farmer has about
 * talking to a computer is whether it actually heard.
 *
 * Allowed patterns: the mirrored highlight layer; a green mark on
 * understood words; chips under the box; a live entry count; a
 * refusal line when the vertical does not record something.
 *
 * WHY A MIRROR. A textarea cannot colour its own words, so the
 * component renders the same text twice: a div painting the marks,
 * and a transparent textarea on top holding the caret and the
 * keyboard. The two must share every property that affects where a
 * glyph lands (font, size, leading, letter spacing, padding, border
 * width, wrapping), or the marks slide out from under the text. They
 * are set once, in SHARED, and used by both.
 *
 * NO DEPENDENCY, NO NETWORK, NO SERVER. The parser is vendored and
 * pure, so this runs offline, on the first paint, on a cheap Android
 * phone. That is also the honest reason the page may claim it is the
 * app's own reader: it is the same code, not a reimplementation.
 *
 * IT TYPES ITSELF, UNTIL YOU TOUCH IT.
 *
 * The farm app's own marketing page runs this loop in a plain div,
 * on the stated grounds that a focusable control in a decorative
 * loop is a keyboard trap. That is correct for a loop nobody can
 * use. This box is not decorative: it is the real reader and a
 * visitor can type their own farm into it.
 *
 * So the loop drives the real control and gets out of the way the
 * instant anyone arrives. Focus, a key, a pointer, or a tap on an
 * example sentence hands it over, permanently, with no timer left
 * running to steal the caret back mid-word. A visitor who never
 * touches it is shown the product; a visitor who does, owns it.
 *
 * Three things follow from driving a real control rather than a div:
 *
 *   - aria-live stays off while the loop is running. A polite region
 *     updated once per keystroke is not polite, and nobody asked to
 *     hear a sentence they did not type. It comes on at handover,
 *     when the reading is an answer to something the visitor did.
 *   - The caret drawn during the loop is zero width, so adding it
 *     cannot change where a line wraps. The mirror and the textarea
 *     must agree on every wrap or the marks slide off the words.
 *   - The loop stops when the section is off screen or the tab is
 *     hidden. On the audience's phones that is battery and heat.
 */

const SHARED =
  'w-full resize-none rounded-xl px-4 py-3.5 text-[16px] leading-[1.6] ' +
  'font-sans tracking-normal whitespace-pre-wrap break-words border';

export function QuickRecordDemo({
  vertical,
  heading = 'Say what happened. The books write themselves.',
  blurb,
}: {
  vertical: DemoVertical;
  heading?: string;
  blurb?: string;
}) {
  const examples = DEMO_EXAMPLES[vertical];
  const inputId = useId();
  const resultId = useId();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  // Starts on the finished reading of the first example, so the
  // server-rendered page already shows a real sentence with real
  // chips. The loop holds on it before clearing, which is why the
  // first thing anyone sees is never an empty box.
  const [step, setStep] = useState(0);
  const [text, setText] = useState(examples[0]);

  // Once true, never false again. The loop is a way of starting the
  // conversation, not something to take back.
  const [taken, setTaken] = useState(false);
  const [running, setRunning] = useState(false);
  const [reduced, setReduced] = useState(false);

  // A ref as well as state, because the four handover events can all
  // fire for one tap and only the first should do anything.
  const takenRef = useRef(false);

  // Anyone who has asked for less motion gets the finished state and
  // no loop at all. That state is the argument; the typing is only
  // how a visitor who is not reading carefully gets shown it.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // Run only while the section is on screen and the tab is in front.
  // A timer firing every 45ms behind a scrolled-past section is
  // battery that a farmer on a cheap Android phone pays for.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const sync = (onScreen: boolean) => setRunning(onScreen && !document.hidden);
    const io = new IntersectionObserver(
      ([entry]) => sync(Boolean(entry?.isIntersecting)),
      { threshold: 0.25 },
    );
    io.observe(el);

    const onVisibility = () => setRunning((r) => r && !document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const target = examples[step % examples.length];
  const next = examples[(step + 1) % examples.length];

  // Memoised on the two sentences rather than on the text being
  // typed. Keyed on `text` it would rebuild, and so restart, on
  // every character it had just typed.
  const schedule = useMemo(
    () => demoSchedule(vertical, target, next),
    [vertical, target, next],
  );

  /**
   * Hand the box over, finished sentence and all.
   *
   * Freezing wherever the timer happened to be leaves the visitor
   * holding "15 bir" and having to clear it before they can start,
   * which is a worse first move than the one they just made. So the
   * sentence in flight is completed on the way out: tab into the box
   * and you inherit a whole sentence to edit.
   *
   * Which sentence that is comes from the text itself rather than
   * from a phase flag, because the text is the thing that has to end
   * up right.
   */
  const takeOver = useCallback(() => {
    if (takenRef.current) return;
    takenRef.current = true;
    setTaken(true);
    setText((t) => sentenceOnScreen(t, target, next));
  }, [target, next]);

  const showing = taken ? text : sentenceOnScreen(text, target, next);
  const looping = !taken && !reduced && running;

  useEffect(() => {
    if (!looping) return;

    let cancelled = false;
    const timers = schedule.frames.map((frame) =>
      setTimeout(() => {
        if (!cancelled) setText(frame.text);
      }, frame.at),
    );
    timers.push(
      setTimeout(() => {
        if (!cancelled) setStep((s) => s + 1);
      }, schedule.endsAt + 1),
    );

    return () => {
      cancelled = true;
      for (const t of timers) clearTimeout(t);
    };
  }, [looping, schedule]);

  // Scrolling away mid-sentence cancels the timers and would leave
  // half a word sitting in the box. Snap back to the finished state,
  // which is both the correct thing to freeze on and what the next
  // turn of the loop expects to be holding.
  useEffect(() => {
    if (!taken && !running) setText(target);
  }, [taken, running, target]);

  // Parsing is pure and fast, but it runs on every keystroke, so it
  // is memoised on the text rather than left to run twice per render.
  const reading = useMemo(() => readSentence(vertical, text), [vertical, text]);
  const spans = useMemo(() => readSpans(text, reading), [text, reading]);

  const readCount = spans.filter((s) => s.read).length;

  return (
    <section
      ref={hostRef}
      className="border-t border-[var(--color-brand-border)] bg-[var(--color-brand-surface-soft)]"
    >
      <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-14">
          <div>
            <h2 className="text-[26px] font-bold leading-tight tracking-tight text-[var(--color-brand-fg)] sm:text-[30px]">
              {heading}
            </h2>
            <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-[var(--color-brand-fg-soft)]">
              {blurb ??
                'One sentence, the way you already say it. The app sorts it into the right book and shows you what it heard before anything is saved.'}
            </p>

            <dl className="mt-8 space-y-5">
              {POINTS[vertical].map((p) => (
                <div key={p.title}>
                  <dt className="text-[14px] font-bold text-[var(--color-brand-fg)]">
                    {p.title}
                  </dt>
                  <dd className="mt-1 max-w-[44ch] text-[14px] leading-relaxed text-[var(--color-brand-fg-soft)]">
                    {p.body}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <label
              htmlFor={inputId}
              className="block text-[13px] font-bold text-[var(--color-brand-fg)]"
            >
              Type it the way you would say it
            </label>

            {/*
              The mirror and the textarea, stacked.

              The grid puts both in cell 1/1 so they are the same box
              without absolute positioning, which would need a fixed
              height and would clip a long sentence on a narrow phone.
            */}
            <div className="relative mt-2 grid">
              <div
                aria-hidden="true"
                className={`${SHARED} pointer-events-none col-start-1 row-start-1 border-transparent text-transparent`}
              >
                {spans.map((span, i) => (
                  <span
                    key={i}
                    className={
                      span.read
                        ? 'rounded-[3px] bg-[var(--color-brand-accent)] text-transparent ' +
                          'shadow-[inset_0_-2px_0_0_var(--color-brand-primary)] ' +
                          'motion-safe:transition-colors motion-safe:duration-[90ms]'
                        : undefined
                    }
                  >
                    {span.text}
                  </span>
                ))}
                {looping ? (
                  /*
                    Zero width on purpose. An inline box of real width
                    added at the end of the mirror can push the last
                    word onto the next line in the mirror but not in
                    the textarea, and then every mark below it is off
                    by a line. The bar is painted by a child that is
                    taken out of flow.
                  */
                  <span className="relative inline-block w-0 align-baseline">
                    <span
                      aria-hidden="true"
                      className="caret-blink absolute left-0 top-[0.1em] h-[1.15em] w-[2px] bg-[var(--color-brand-primary)]"
                    />
                  </span>
                ) : null}
                {/* A trailing newline is not laid out, so the box would
                    jump a line when the farmer presses return. */}
                {'\u200b'}
              </div>

              <textarea
                id={inputId}
                ref={boxRef}
                value={text}
                onChange={(e) => {
                  takeOver();
                  setText(e.target.value);
                }}
                /*
                  Four ways in, because the loop has to be gone before
                  the first character lands, not after it. onChange
                  alone would let a timer overwrite what someone had
                  already started typing.
                */
                onFocus={takeOver}
                onPointerDown={takeOver}
                onKeyDown={takeOver}
                rows={3}
                spellCheck={false}
                autoComplete="off"
                aria-describedby={resultId}
                className={`${SHARED} col-start-1 row-start-1 bg-transparent text-[var(--color-brand-fg)] caret-[var(--color-brand-primary)] border-[var(--color-brand-input-border)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/25`}
              />
            </div>

            <p className="mt-2 text-[12.5px] text-[var(--color-brand-muted)]">
              {readCount > 0
                ? 'The marked words are the ones it used.'
                : 'Nothing read yet. Try one of the sentences below.'}
            </p>

            {/*
              The result. aria-live so a screen reader hears the
              records appear, polite so it waits for a pause in typing
              rather than interrupting every keystroke.

              Off while the loop is running. A region that re-announces
              itself every 45ms is not polite, and none of it answers
              anything the listener did. It comes on at handover.
            */}
            <div
              id={resultId}
              aria-live={taken ? 'polite' : 'off'}
              className="mt-5 rounded-xl border border-[var(--color-brand-border)] bg-white p-4"
            >
              {reading.chips.length === 0 ? (
                <p className="text-[13.5px] text-[var(--color-brand-muted)]">
                  {text.trim() === ''
                    ? 'Nothing typed yet.'
                    : 'Nothing in that one it could file. It will not guess, and it will not save a record you did not mean.'}
                </p>
              ) : (
                <>
                  <ul className="flex flex-wrap gap-2">
                    {reading.chips.map((chip, i) => (
                      <li
                        key={`${chip.label}-${i}`}
                        className={
                          'rounded-lg border px-3 py-2 ' +
                          (chip.confidence === 'low'
                            ? 'border-dashed border-[var(--color-brand-muted-soft)] bg-white'
                            : 'border-[var(--color-brand-accent-strong)] bg-[var(--color-brand-accent)]')
                        }
                      >
                        <span className="text-[11.5px] font-bold uppercase text-[var(--color-brand-muted)]">
                          {chip.label}
                        </span>
                        <span className="ml-2 text-[14px] font-bold text-[var(--color-brand-fg)]">
                          {chip.value}
                        </span>
                        {chip.note ? (
                          <span className="ml-2 text-[12px] text-[var(--color-brand-fg-soft)]">
                            {chip.note}
                          </span>
                        ) : null}
                        {chip.confidence === 'low' ? (
                          <span className="ml-2 text-[12px] text-[var(--color-brand-muted)]">
                            {chip.caution ?? 'check this one'}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>

                  <p className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[var(--color-brand-primary)] px-4 py-2.5 text-[14px] font-bold text-white">
                    <CheckMark />
                    {reading.saveLabel}
                  </p>
                </>
              )}

              {reading.unread ? (
                <p className="mt-3 text-[12.5px] text-[var(--color-brand-muted)]">
                  Not filed:{' '}
                  <span className="text-[var(--color-brand-fg-soft)]">
                    &ldquo;{reading.unread}&rdquo;
                  </span>
                  . It keeps the words rather than dropping them.
                </p>
              ) : null}

              {reading.refused.map((reason) => (
                <p
                  key={reason}
                  className="mt-3 text-[12.5px] text-[var(--color-brand-muted)]"
                >
                  {reason}
                </p>
              ))}
            </div>

            <p className="mt-6 text-[12.5px] font-bold text-[var(--color-brand-fg)]">
              Or try one of these
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {examples.map((example) => {
                // While the loop runs, the pill for the sentence being
                // typed stays lit the whole way through rather than
                // flicking on for the one frame where the partial text
                // happens to equal the whole example. It has to name
                // the sentence on screen, not the one that finished:
                // lighting `target` during the typing phase lit the
                // previous sentence for the whole of the next one.
                const active = example === showing;
                return (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      takeOver();
                      setText(example);
                      boxRef.current?.focus();
                    }}
                    aria-pressed={active}
                    className={
                      'rounded-full border px-3 py-2 text-left text-[12.5px] leading-snug ' +
                      'focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/40 ' +
                      'motion-safe:transition-colors ' +
                      (active
                        ? 'border-[var(--color-brand-primary)] bg-white font-bold text-[var(--color-brand-primary-deep)]'
                        : 'border-[var(--color-brand-border)] bg-white text-[var(--color-brand-fg-soft)] hover:border-[var(--color-brand-primary)]')
                    }
                  >
                    {example}
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--color-brand-muted)]">
              {DEMO_CAPTION[vertical]}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function CheckMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 8.5l3.2 3.2L13 5" />
    </svg>
  );
}

/**
 * What to say beside the box, per vertical.
 *
 * Written per vertical rather than shared, because a fish farmer and
 * a cold store operator are being sold different things, and a
 * paragraph that covers both covers neither.
 */
const POINTS: Record<DemoVertical, ReadonlyArray<{ title: string; body: string }>> = {
  poultry: [
    {
      title: 'One sentence, every book',
      body: 'Deaths, feed, eggs, what you spent and what you sold, from the way you already talk. It sorts them. You tap save.',
    },
    {
      title: 'Nigerian English, Nigerian money',
      body: 'Pidgin is fine. 45k, forty-five thousand and \u20a645,000 all mean the same thing, and crates become eggs without you doing the arithmetic.',
    },
    {
      title: 'It shows you before it saves',
      body: 'Every figure appears as a chip you can read. Nothing is written until you say so, and anything it is unsure of is marked.',
    },
    {
      title: 'No signal, no problem',
      body: 'The reading happens on the phone itself. Records queue up and go when the network comes back.',
    },
  ],
  aquaculture: [
    {
      title: 'Said in fish, not in birds',
      body: 'Deaths, feed, harvest weight and sales, per pond, in the words a catfish farmer uses.',
    },
    {
      title: 'Nigerian English, Nigerian money',
      body: 'Pidgin is fine. 450k and four hundred and fifty thousand both land as \u20a6450,000 against the right pond.',
    },
    {
      title: 'It shows you before it saves',
      body: 'Feed and mortality drive your FCR, so the app shows what it heard and lets you correct it before anything is written.',
    },
    {
      title: 'No signal, no problem',
      body: 'Ponds are rarely where the network is. It reads on the phone and syncs later.',
    },
  ],
  greenhouse: [
    {
      title: 'What the tunnel costs you',
      body: 'Fertiliser, netting, labour, diesel. One sentence and it is in the ledger against this house.',
    },
    {
      title: 'What came off the plants',
      body: 'Crates, baskets, bags, kilos. It reads the crop as well as the number, so tomatoes and cucumbers are counted apart rather than added together.',
    },
    {
      title: 'Nigerian English, Nigerian money',
      body: 'Pidgin is fine. 12k, twelve thousand and \u20a612,000 all mean the same thing.',
    },
    {
      title: 'It tells you when it does not know',
      body: 'It reads crops, money and sales. Where a word is new to it, it says so rather than filing it under the wrong heading.',
    },
    {
      title: 'No signal, no problem',
      body: 'It reads on the phone. Nothing waits on a bar of signal.',
    },
  ],
  irrigation: [
    {
      title: 'Water and what it cost',
      body: 'Hours run, diesel bought, pipes replaced. One sentence into the ledger for this field.',
    },
    {
      title: 'And what the field gave back',
      body: 'Bags, baskets, kilos. The harvest goes in the same sentence as the diesel, against this field.',
    },
    {
      title: 'Nigerian English, Nigerian money',
      body: 'Pidgin is fine. 15k, fifteen thousand and \u20a615,000 all mean the same thing.',
    },
    {
      title: 'It tells you when it does not know',
      body: 'It reads crops, water and money. Where a word is new to it, it says so rather than guessing.',
    },
    {
      title: 'No signal, no problem',
      body: 'Fields are rarely where the network is. It reads on the phone and syncs later.',
    },
  ],
  'cold-chain': [
    {
      title: 'Stock through a door',
      body: 'What came in, what went out, how much, and which room. Said once, in the words your store keeper uses.',
    },
    {
      title: 'It reads the unit, not just the number',
      body: 'Cartons, crates, bags and kilograms are kept apart, because eighty bags and eighty cartons are not the same delivery.',
    },
    {
      title: 'It shows you before it saves',
      body: 'A breach report is only worth what the stock record behind it is worth, so nothing is written until the operator confirms it.',
    },
    {
      title: 'No signal, no problem',
      body: 'Cold rooms are concrete boxes. It reads on the phone and syncs when the signal returns.',
    },
  ],
};
