/**
 * Marketing-site API helpers.
 *
 * WHY THIS FILE WAS REWRITTEN
 * ---------------------------
 * The pricing page showed no prices. Both tiers read "Live pricing
 * unavailable, talk to support for a quote", in production, and had
 * done since the page shipped.
 *
 * It fetched /billing/prices and /billing/device-prices, which sit
 * behind auth:sanctum and farm.context on the backend. This site has
 * no signed-in user and no farm, so every request came back 401.
 * Errors are swallowed here on purpose, so the failure was silent:
 * no error, no alert, just a pricing page with no pricing on it.
 *
 *     GET https://api.fsinnovation.net/api/v1/billing/prices
 *     401 {"message":"Unauthenticated."}
 *
 * The backend now exposes /public/pricing: read-only, no auth, no
 * parameters, and sharing its lookup with the authenticated endpoint
 * so the price advertised here is the price at checkout.
 *
 * One request instead of two. Both halves are needed to render the
 * page, so two fetches meant two chances to fail into the blank
 * state, and two cache entries that could disagree about when they
 * were fetched.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.fsinnovation.net';

/**
 * Five minutes.
 *
 * Long enough that a crawl or a busy afternoon does not hammer the
 * backend, short enough that a price change the admin makes is live
 * on the marketing site within minutes rather than at the next
 * deploy. Prices move rarely; being a few minutes stale costs
 * nothing, and being a release stale costs a sale.
 */
const REVALIDATE_SECONDS = 300;

export type TokenPrice = {
  tokenType: 'broiler' | 'layer';
  tier: 'basic' | 'premium';
  unitPriceMinor: number;
  currency: string;
};

export type DeviceOffer = {
  deviceType: string;
  label: string;
  subscription: {
    price: number;
    currency: string;
    cycleWeeks: number;
  };
  installation: {
    fee: number;
    currency: string;
    scope: 'state' | 'country';
    stateName: string | null;
  } | null;
  country: string;
};

export type Pricing = {
  prices: TokenPrice[];
  offers: DeviceOffer[];
  /**
   * Whether the backend answered at all.
   *
   * The page needs to tell two situations apart that look identical
   * from an empty array. "We could not reach the server" deserves a
   * different message from "nothing is configured for sale yet", and
   * conflating them is how the old page ended up telling every
   * visitor to email support.
   */
  reachable: boolean;
};

const UNREACHABLE: Pricing = { prices: [], offers: [], reachable: false };

/**
 * A price is only usable if it has a positive amount and a currency
 * to read it in. A zero or a missing currency means a half-configured
 * row, and rendering it would print something like "NaN" or "0 per
 * bird" on the page a farmer uses to decide whether to trust us.
 */
function isRenderablePrice(p: unknown): p is TokenPrice {
  if (typeof p !== 'object' || p === null) return false;
  const r = p as Record<string, unknown>;
  return (
    (r.tokenType === 'broiler' || r.tokenType === 'layer') &&
    (r.tier === 'basic' || r.tier === 'premium') &&
    typeof r.unitPriceMinor === 'number' &&
    Number.isFinite(r.unitPriceMinor) &&
    r.unitPriceMinor > 0 &&
    typeof r.currency === 'string' &&
    r.currency.length > 0
  );
}

function isRenderableOffer(o: unknown): o is DeviceOffer {
  if (typeof o !== 'object' || o === null) return false;
  const r = o as Record<string, unknown>;
  const sub = r.subscription as Record<string, unknown> | undefined;
  return (
    typeof r.label === 'string' &&
    typeof sub === 'object' &&
    sub !== null &&
    typeof sub.price === 'number' &&
    Number.isFinite(sub.price) &&
    typeof sub.currency === 'string' &&
    sub.currency.length > 0
  );
}

/**
 * The whole price list, in one call.
 *
 * Never throws. A marketing page that 500s because a backend is
 * having a bad minute is worse than a marketing page that quietly
 * says "ask us". The caller reads `reachable` to decide which of
 * those two things to say.
 */
export async function fetchPricing(): Promise<Pricing> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/public/pricing`, {
      next: { revalidate: REVALIDATE_SECONDS },
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return UNREACHABLE;

    const json: unknown = await res.json();
    const data = (json as { data?: unknown } | null)?.data as
      | { prices?: unknown; offers?: unknown }
      | undefined;
    if (!data) return UNREACHABLE;

    return {
      prices: Array.isArray(data.prices) ? data.prices.filter(isRenderablePrice) : [],
      offers: Array.isArray(data.offers) ? data.offers.filter(isRenderableOffer) : [],
      reachable: true,
    };
  } catch {
    return UNREACHABLE;
  }
}
