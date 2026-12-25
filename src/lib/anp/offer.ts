/**
 * The offer rules of section 5.2 that JSON Schema cannot say: an offer that
 * has expired, or that contradicts itself, is refused.
 *
 * Run `offer.schema.json` first. These functions expect its shape and say
 * nothing about it.
 */

/** What one `unit_price` pays for. */
export type PricePeriod = "month" | "year" | "once";

/** One priced line of an offer. */
export interface OfferLineItem {
  sku?: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  price_period: PricePeriod;
  currency: string;
  term_months?: number;
}

/** The payload of an `offer` or `counter_offer` event. */
export interface Offer {
  currency: string;
  term_months: number;
  expires_at: string;
  line_items: OfferLineItem[];
  total_annual?: number;
  conditions?: string[];
  notes?: string;
}

// Only a rate counts: "seat/month" names a period, "36 month licence" is a length.
const MONTH_UNIT = /(\/|\bper )\s*(month|mo)\b|\bmonthly\b/i;
const YEAR_UNIT = /(\/|\bper )\s*(year|yr|annum)\b|\b(yearly|annually)\b/i;

function periodInUnit(unit: string): PricePeriod | null {
  const month = MONTH_UNIT.test(unit);
  const year = YEAR_UNIT.test(unit);
  return month === year ? null : month ? "month" : "year";
}

/** A year of the month and year lines, and the single payments apart. */
export function offerTotals(offer: Offer): { annual: number; once: number } {
  let annual = 0;
  let once = 0;
  for (const line of offer.line_items) {
    const price = line.quantity * line.unit_price;
    if (line.price_period === "once") once += price;
    else annual += line.price_period === "month" ? price * 12 : price;
  }
  return { annual, once };
}

/** Why a host must refuse this offer, in one sentence, or null when it stands. */
export function offerProblem(
  offer: Offer,
  now: Date = new Date(),
): string | null {
  if (Date.parse(offer.expires_at) <= now.getTime()) {
    return `expires_at has passed: it is ${now.toISOString()} here`;
  }
  for (const [i, line] of offer.line_items.entries()) {
    const named = periodInUnit(line.unit);
    if (named && named !== line.price_period) {
      return `line_items[${i}] contradicts itself: unit is "${line.unit}" and price_period is "${line.price_period}"`;
    }
    if (line.currency !== offer.currency) {
      return `line_items[${i}].currency is ${line.currency} and the offer's is ${offer.currency}: one offer carries one currency`;
    }
  }
  if (offer.total_annual !== undefined) {
    // A cent of rounding a line is a rounding; anything more is another price.
    const { annual } = offerTotals(offer);
    if (
      Math.abs(annual - offer.total_annual) >
      0.01 * offer.line_items.length + 1e-6
    ) {
      return `total_annual is ${offer.total_annual} and the lines add up to ${Math.round(annual * 100) / 100} a year`;
    }
  }
  return null;
}
