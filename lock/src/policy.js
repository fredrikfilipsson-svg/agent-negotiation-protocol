// A company's own limits, and the check every offer from the AI must pass. Ordinary numbers, no AI.
import { cleanText, hasNames, isObject, own, readTerms, sha, units } from "./wire.js";

const NAMES = ["side", "currency", "months", "largest_contract", "offer_days", "step", "refusals", "ai_may_write", "items", "clauses"];
const ITEM = ["text", "unit", "per", "quantity", "start", "limit"]; // and "group", for the person's own overview, if wanted
const count = (s, most) => typeof s === "string" && /^[1-9]\d{0,2}$/.test(s) && Number(s) <= most;
const isPair = (v, good) => Array.isArray(v) && v.length === 2 && v.every(good) && Number(v[0]) <= Number(v[1]);

/** Reads the owner's file and says plainly what is wrong with it. Throws. */
export function readPolicy(p) {
  const wrong = (what) => { throw new Error(`Your limits: ${what}`); };
  if (!hasNames(p, NAMES)) wrong(`the file must have exactly these names: ${NAMES.join(", ")}`);
  if (p.side !== "buy" && p.side !== "sell") wrong('side must be "buy" or "sell"');
  if (!/^[A-Z]{3}$/.test(p.currency)) wrong('currency must be three letters, such as "USD"');
  if (!isPair(p.months, (m) => count(m, 120))) wrong('months must be the shortest and the longest, such as ["12", "36"]');
  if (!units(p.largest_contract)) wrong('largest_contract must be an amount, such as "500000"');
  if (!count(p.offer_days, 120)) wrong('offer_days must be a whole number of days, such as "14"');
  const step = units(p.step);
  if (!step || step > 10_000n) wrong('step must be a share between 0 and 1, such as "0.05"');
  if (!count(p.refusals, 20)) wrong('refusals must be a whole number from 1 to 20, such as "3"');
  if (p.ai_may_write !== "yes" && p.ai_may_write !== "no") wrong('ai_may_write must be "yes" or "no"');
  if (!isObject(p.items) || !Object.keys(p.items).length) wrong("items must list at least one item");
  for (const [sku, item] of Object.entries(p.items)) {
    if (!cleanText(sku, 80) || !hasNames(item, isObject(item) && Object.hasOwn(item, "group") ? [...ITEM, "group"] : ITEM)) wrong(`item ${sku} must have exactly these names: ${ITEM.join(", ")}`);
    if (!cleanText(item.text, 300) || !cleanText(item.unit, 40)) wrong(`item ${sku}: text and unit must be plain text`);
    if (item.group !== undefined && !cleanText(item.group, 40)) wrong(`item ${sku}: group must be plain text of at most 40 characters`);
    if (!["month", "year", "once"].includes(item.per)) wrong(`item ${sku}: per must be "month", "year" or "once"`);
    if (!isPair(item.quantity, units)) wrong(`item ${sku}: quantity must be the least and the most, such as ["100", "500"]`);
    const first = units(item.start), limit = units(item.limit);
    if (!first || !limit) wrong(`item ${sku}: start and limit must be prices, such as "1200.50"`);
    if (p.side === "sell" ? first < limit : first > limit) wrong(`item ${sku}: start must be on the good side of limit`);
  }
  if (!isObject(p.clauses)) wrong("clauses must list the clauses you accept, or be {}");
  for (const [id, text] of Object.entries(p.clauses)) if (!cleanText(id, 80) || !cleanText(text, 20_000)) wrong(`clause ${id} must be plain text`);
  return p;
}

/** What the AI may know. Never a limit, and never the largest contract. */
export const forTheAi = (p) => ({
  you: p.side === "buy" ? "the buyer" : "the seller",
  currency: p.currency,
  term_months: p.months,
  offer_days_at_most: p.offer_days,
  largest_step_from_your_last_price: p.step,
  items: Object.entries(p.items).map(([sku, i]) => ({ sku, text: i.text, unit: i.unit, price_per: i.per, quantity_from_to: i.quantity, opening_price: i.start })),
  clauses: Object.entries(p.clauses).map(([id, text]) => ({ id, text })),
});

/** Fixed limits. The reason is for people and the log; the AI hears only "refused". */
export function pastLimits(p, terms) {
  const read = readTerms(terms);
  if (!read.ok) return read.why;
  if (terms.currency !== p.currency) return "currency";
  const months = Number(terms.term_months);
  if (months < Number(p.months[0]) || months > Number(p.months[1])) return "length";
  if (read.contract > units(p.largest_contract) * 10_000n) return "size of the contract";
  for (const c of terms.conditions) {
    const text = own(p.clauses, c.id);
    if (text === undefined || sha(text) !== c.hash) return "a clause that is not ours";
  }
  const seen = new Set();
  for (const line of terms.lines) {
    const item = own(p.items, line.sku);
    if (!item || seen.has(line.sku)) return "not on the list";
    seen.add(line.sku);
    if (line.unit !== item.unit || line.per !== item.per || line.text !== item.text) return "unit or wording";
    const quantity = units(line.quantity);
    if (quantity < units(item.quantity[0]) || quantity > units(item.quantity[1])) return "quantity";
    const price = units(line.price), limit = units(item.limit);
    if (p.side === "sell" ? price < limit : price > limit) return "past the limit";
  }
  return null;
}

/** How fast the AI may give way: from its own last price, never straight to the limit. `last` = { sku: price }. */
export function tooFast(p, terms, last, now) {
  const left = Date.parse(terms.expires) - now;
  if (left <= 0 || left > Number(p.offer_days) * 86_400_000) return "expiry";
  for (const line of terms.lines) {
    const before = own(last, line.sku);
    const from = units(before ?? p.items[line.sku].start);
    const reach = before ? (from * units(p.step)) / 10_000n : 0n;
    const price = units(line.price);
    if (p.side === "sell" ? price < from - reach : price > from + reach) return "too large a step";
  }
  return null;
}
