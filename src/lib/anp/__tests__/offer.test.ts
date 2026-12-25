import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  formatErrors,
  validateOffer,
} from "../../../components/playground/validation";
import { type Offer, offerProblem, offerTotals } from "../offer";

const NOW = new Date("2027-01-15T00:00:00Z");

function offer(line: object = {}, rest: object = {}): Offer {
  return {
    currency: "USD",
    term_months: 12,
    expires_at: "2027-02-01T00:00:00Z",
    line_items: [
      {
        description: "Seats",
        quantity: 100,
        unit: "seat",
        unit_price: 50,
        price_period: "month",
        currency: "USD",
        ...line,
      },
    ],
    ...rest,
  };
}

describe("what an offer costs", () => {
  it("counts a monthly price twelve times and keeps single payments apart", () => {
    const mixed = offer();
    mixed.line_items.push(
      { ...mixed.line_items[0], unit_price: 600, price_period: "year" },
      { ...mixed.line_items[0], unit_price: 10, price_period: "once" },
    );
    expect(offerTotals(mixed)).toEqual({ annual: 120_000, once: 1_000 });
  });
});

describe("offers a host must refuse", () => {
  it("accepts one that adds up", () => {
    expect(offerProblem(offer({}, { total_annual: 60_000 }), NOW)).toBeNull();
  });

  it.each([
    ["an expired offer", offer({}, { expires_at: "2027-01-15T00:00:00Z" }), "expires_at has passed"],
    ["a total for one month", offer({}, { total_annual: 5_000 }), "add up to 60000"],
    ["a second currency", offer({ currency: "EUR" }), "one currency"],
    ["a unit that names another period", offer({ unit: "seat/year" }), "contradicts itself"],
  ])("refuses %s", (_name, bad, why) => {
    expect(offerProblem(bad, NOW)).toContain(why);
  });

  it("allows a cent of rounding a line, and no more", () => {
    expect(offerProblem(offer({}, { total_annual: 60_000.01 }), NOW)).toBeNull();
    expect(offerProblem(offer({}, { total_annual: 60_000.02 }), NOW)).not.toBeNull();
  });

  it("reads a length in the unit as a length", () => {
    expect(
      offerProblem(offer({ unit: "36 month licence", price_period: "once" }), NOW),
    ).toBeNull();
  });
});

describe("offer.schema.json", () => {
  it("requires price_period on every line", () => {
    expect(validateOffer(offer({ price_period: undefined }))).toBe(false);
    expect(formatErrors(validateOffer.errors).join()).toContain("price_period");
    expect(validateOffer(offer({ price_period: "quarter" }))).toBe(false);
    expect(validateOffer(offer())).toBe(true);
  });

  it("holds for the offers in the example log", () => {
    const log = JSON.parse(
      readFileSync("protocol/examples/session-log.example.json", "utf8"),
    ) as { events: Array<{ kind: string; payload: Offer; at: string }> };
    const offers = log.events.filter((e) => e.kind.endsWith("offer"));
    expect(offers).toHaveLength(2);
    for (const e of offers) {
      expect(validateOffer(e.payload)).toBe(true);
      expect(offerProblem(e.payload, new Date(e.at))).toBeNull();
    }
  });
});
