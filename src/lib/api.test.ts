import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchPricing } from './api';

/**
 * The pricing page showed no prices, in production, for as long as
 * it had been live.
 *
 * It fetched two endpoints that sit behind auth:sanctum and
 * farm.context. A visitor is neither authenticated nor in a farm, so
 * every request came back 401. Fetch errors are swallowed here on
 * purpose, so nothing crashed, nothing was logged, and both tiers
 * simply read "Live pricing unavailable, talk to support for a
 * quote".
 *
 * That is the shape of bug this file exists for. Not a crash. A
 * silent fallback that looks like a design decision.
 */

/** The shape of global fetch, so the spies are typed like the real thing. */
type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

const GOOD = {
  data: {
    prices: [
      { tokenType: 'broiler', tier: 'basic', unitPriceMinor: 15000, currency: 'NGN' },
      { tokenType: 'broiler', tier: 'premium', unitPriceMinor: 25000, currency: 'NGN' },
    ],
    offers: [
      {
        deviceType: 'penkeep',
        label: 'PENKEEP pen climate station',
        subscription: { price: 12000, currency: 'NGN', cycleWeeks: 8 },
        installation: { fee: 20000, currency: 'NGN', scope: 'country', stateName: null },
        country: 'NG',
      },
    ],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchPricing', () => {
  it('calls the public endpoint, not the one that needs a login', async () => {
    // THE BUG. The old code called /billing/prices, which 401s for
    // anyone who has not signed up, which is every visitor to a
    // marketing site.
    const fetchSpy = vi.fn<FetchFn>(async () => jsonResponse(GOOD));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchPricing();

    const url = String(fetchSpy.mock.calls[0][0]);
    expect(url).toContain('/api/v1/public/pricing');
    expect(url).not.toContain('/billing/');
  });

  it('asks once, not twice', async () => {
    // Both halves are needed to render the page, so two requests
    // meant two chances to fall into the blank state.
    const fetchSpy = vi.fn(async () => jsonResponse(GOOD));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchPricing();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('reads the prices and the hardware offer out of one response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(GOOD)));

    const result = await fetchPricing();

    expect(result.prices).toHaveLength(2);
    expect(result.offers).toHaveLength(1);
    expect(result.reachable).toBe(true);
  });

  it('tells an unreachable backend apart from an empty price list', async () => {
    // These two look identical from an empty array and need
    // different sentences on the page. Conflating them is how every
    // visitor ended up being told to email support.
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(null, false, 500)));
    expect((await fetchPricing()).reachable).toBe(false);

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: { prices: [], offers: [] } })));
    expect((await fetchPricing()).reachable).toBe(true);
  });

  it('survives a 401 without throwing, and says so', async () => {
    // The exact failure that was live. It must not crash the page,
    // and it must not be reported as "nothing for sale".
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ message: 'Unauthenticated.' }, false, 401)));

    const result = await fetchPricing();

    expect(result.reachable).toBe(false);
    expect(result.prices).toEqual([]);
  });

  it('survives a network error, malformed JSON and a missing body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    expect((await fetchPricing()).reachable).toBe(false);

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); },
    } as unknown as Response)));
    expect((await fetchPricing()).reachable).toBe(false);

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({})));
    expect((await fetchPricing()).reachable).toBe(false);
  });

  it('drops a half-configured price rather than printing nonsense', async () => {
    // A zero price, a missing currency or a non-numeric amount means
    // a row somebody started and did not finish. Rendering it puts
    // "NaN per bird" or "0 per bird" on the page a farmer reads to
    // decide whether to trust us with money.
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      data: {
        prices: [
          { tokenType: 'broiler', tier: 'basic', unitPriceMinor: 15000, currency: 'NGN' },
          { tokenType: 'broiler', tier: 'premium', unitPriceMinor: 0, currency: 'NGN' },
          { tokenType: 'layer', tier: 'basic', unitPriceMinor: 900, currency: '' },
          { tokenType: 'layer', tier: 'premium', unitPriceMinor: 'free', currency: 'NGN' },
          { tokenType: 'ostrich', tier: 'basic', unitPriceMinor: 100, currency: 'NGN' },
          null,
        ],
        offers: [],
      },
    })));

    const { prices } = await fetchPricing();

    expect(prices).toHaveLength(1);
    expect(prices[0].unitPriceMinor).toBe(15000);
  });

  it('drops a hardware offer with no usable subscription price', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      data: {
        prices: [],
        offers: [
          { label: 'Broken', subscription: null, installation: null, country: 'NG' },
          { label: 'Also broken', subscription: { price: 'ask', currency: 'NGN' }, country: 'NG' },
          {
            deviceType: 'penkeep', label: 'PENKEEP',
            subscription: { price: 12000, currency: 'NGN', cycleWeeks: 8 },
            installation: null, country: 'NG',
          },
        ],
      },
    })));

    const { offers } = await fetchPricing();

    expect(offers).toHaveLength(1);
    expect(offers[0].label).toBe('PENKEEP');
  });

  it('revalidates rather than baking prices into the build', async () => {
    // Without this the page is frozen at deploy time and a price
    // change does not reach a visitor until the next release.
    const fetchSpy = vi.fn<FetchFn>(async () => jsonResponse(GOOD));
    vi.stubGlobal('fetch', fetchSpy);

    await fetchPricing();

    const init = fetchSpy.mock.calls[0][1] as { next?: { revalidate?: number } } | undefined;
    expect(init?.next?.revalidate).toBeGreaterThan(0);
    expect(init?.next?.revalidate).toBeLessThanOrEqual(3600);
  });
});
