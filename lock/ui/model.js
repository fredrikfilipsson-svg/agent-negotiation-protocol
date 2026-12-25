// What the lock tells us, turned into what a person looks at: how far apart the two sides are, term by term, now and
// on any earlier moment. No drawing here.
import { capital, exact, h, icon, money, round } from "/dom.js";
import { logoOf } from "/logos.js";

export const S = { view: "map", lens: "price", day: 14, id: null, about: null, state: null, limits: null, talks: [], groups: [], clock: null, ai: 0, tries: 0 };
export const SLOTS = 14; // the slider's steps, whatever time they stand for

const amounts = (terms) => Object.fromEntries(terms.lines.map((l) => [l.sku, l]));
export const yearly = (t) => t.lines.reduce((sum, l) => sum + Number(l.quantity) * Number(l.price) * (l.per === "month" ? 12 : l.per === "once" ? 12 / Number(t.term_months) : 1), 0);
/** How far apart two offers are, in percent of theirs, over the items both name and at their quantities. */
function apart(us, them) {
  const mine = amounts(us); let off = 0, all = 0;
  for (const l of them.lines) if (mine[l.sku]) { off += Number(l.quantity) * (Number(l.price) - Number(mine[l.sku].price)); all += Number(l.quantity) * Number(l.price); }
  if (!all) return null;
  return Math.max(0, (S.limits?.side === "sell" ? -off : off) / all * 100);
}
export const plain = (id) => capital(id.replaceAll("-", " "));

/** One negotiation as the pages use it. */
function readTalk(s) {
  const offers = s.messages.filter((m) => m.type === "offer"), many = offers.some((m) => m.terms.lines.length > 1);
  const line = offers.at(-1)?.terms.lines[0], cur = offers.at(-1)?.terms.currency ?? S.limits?.currency ?? "";
  // Each side's word after each message. An approval takes the offer over whole, until something else is said.
  let us = null, them = null, standing = null, accepted = null;
  const snaps = s.messages.map((m) => {
    if (m.type === "offer") { if (m.from === "us") us = m.terms; else them = m.terms; standing = m.terms; }
    if (m.type !== "receipt") accepted = m.type === "approve" ? standing : null;
    return { at: Date.parse(m.at), type: m.type, us: accepted ?? us, them: accepted ?? them, both: m.type === "approve" };
  });
  const ids = [...new Set(offers.flatMap((m) => m.terms.conditions.map((c) => c.id)))], own = ids.length > 3 ? ids.slice(0, 2) : ids, rest = ids.slice(own.length);
  const list = (t, name) => JSON.stringify(t.lines.map((l) => [l.sku, l[name]]).sort());
  const clause = (id) => ({ key: `clause ${id}`, name: plain(id), of: (t) => String(t.conditions.some((c) => c.id === id)), say: (t) => (t.conditions.some((c) => c.id === id) ? plain(id) : `No ${id.replaceAll("-", " ")}`), sum: (t) => (t.conditions.some((c) => c.id === id) ? "Included" : "Left out") });
  const per = { month: " a month", once: " once", year: "" }[line?.per] ?? "", unit = line?.unit ?? "unit", count = (q) => `${exact(q)} ${unit}${q === "1" || /s$/.test(unit) ? "" : "s"}`;
  const terms = [
    many ? { key: "price", name: "All items, a year", of: (t) => list(t, "price"), say: (t) => round(cur, yearly(t)), sum: (t) => round(cur, yearly(t)) } : { key: "price", name: `Price a ${unit}${per}`, of: (t) => t.lines[0].price, say: (t) => money(cur, t.lines[0].price), sum: (t) => money(cur, t.lines[0].price) },
    many ? { key: "quantity", name: "Quantities", of: (t) => list(t, "quantity"), say: (t) => `${t.lines.length} items`, sum: (t) => `${t.lines.length} items` } : { key: "quantity", name: "Quantity", of: (t) => t.lines[0].quantity, say: (t) => count(t.lines[0].quantity), sum: (t) => count(t.lines[0].quantity) },
    { key: "months", name: "Length", of: (t) => t.term_months, say: (t) => `${t.term_months} months`, sum: (t) => `${t.term_months} months` },
    ...own.map(clause),
    ...(rest.length ? [{ key: "clause rest", name: `${rest.length} more clauses`, of: (t) => JSON.stringify(rest.filter((id) => t.conditions.some((c) => c.id === id))), say: (t) => `${rest.filter((id) => t.conditions.some((c) => c.id === id)).length} of ${rest.length} more clauses`, sum: (t) => `${rest.filter((id) => t.conditions.some((c) => c.id === id)).length} included` }] : []),
  ];
  for (const x of snaps) {
    x.gap = x.both ? 0 : x.us && x.them ? apart(x.us, x.them) : null;
    x.open = x.us && x.them ? terms.filter((t) => t.of(x.us) !== t.of(x.them)).length : terms.length;
  }
  const first = snaps.find((x) => x.gap !== null) ?? null, last = snaps.at(-1), table = last.us && last.them && last.open === 0;
  const theirLast = offers.at(-1)?.from === "them";
  const state = s.result === "deal" ? "signed" : s.result === "no deal" ? "ended" : s.result === "unknown" ? "unknown" : s.turn === "us" && s.held ? "ready" : s.stopped ? "person" : s.turn === "us" && table && theirLast ? "ready" : "talking";
  const price = many ? (t) => round(cur, yearly(t)) : (t) => money(cur, t.lines[0].price);
  return {
    s, id: s.session, name: s.party ?? s.with, domain: s.with, logo: logoOf(s.with), cur, unit, many, terms, snaps, first, last, state, offers, price,
    figure: many ? (t) => yearly(t) : (t) => Number(t.lines[0].price), short: many ? price : (t) => exact(t.lines[0].price),
    group: Object.hasOwn(S.limits?.items ?? {}, line?.sku ?? "") ? S.limits.items[line.sku].group ?? null : null,
    money: offers.length ? yearly((last.them ?? last.us)) : 0, askable: s.result === "open" && s.turn === "us" && (theirLast || s.held), sent: offers.filter((m) => m.from === "us").length,
  };
}
export function readAll() {
  S.talks = S.state.sessions.map(readTalk);
  const names = Object.values(S.limits.items).map((i) => i.group).filter(Boolean), used = [...new Set(names)].filter((g) => S.talks.some((t) => t.group === g));
  const weigh = (g) => S.talks.filter((t) => t.group === g).reduce((a, t) => a + t.money, 0);
  const kept = used.length > 8 ? used.filter((g) => [...used].sort((a, b) => weigh(b) - weigh(a)).indexOf(g) < 7) : used;
  for (const t of S.talks) if (!kept.includes(t.group)) t.group = kept.length > 1 ? "Others" : null;
  S.groups = kept.length > 1 ? [...kept, ...(S.talks.some((t) => t.group === "Others") ? ["Others"] : [])] : [];
  // The slider covers two weeks, or less when everything is younger than that.
  const first = Math.min(...S.talks.map((t) => t.snaps[0].at)), last = Math.max(Date.now(), ...S.talks.map((t) => t.last.at));
  const begin = Number.isFinite(first) ? Math.max(first, last - SLOTS * 86_400_000) : last - 1;
  S.clock = { begin, last, days: last - begin > 2 * 86_400_000 };
}
export const timeOf = (day) => (day >= SLOTS ? Infinity : S.clock.begin + ((S.clock.last - S.clock.begin) * day) / SLOTS);
const month = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }), minute = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
export const dayName = (t) => month.format(t), clockName = (t) => minute.format(t);
export const moment = (t) => (S.clock.days ? dayName(t) : clockName(t));

const then = (t, day) => { const at = timeOf(day); let x = null; for (const y of t.snaps) if (y.at <= at) x = y; return x; };
/** Before both have spoken it stands where the first pair of offers put it. */
export const gapOn = (t, day) => then(t, day)?.gap ?? t.first?.gap ?? null;
export const openOn = (t, day) => { const x = then(t, day); return x && x.gap !== null ? x.open : t.first?.open ?? null; };
export const stateOn = (t, day) => (t.last.at <= timeOf(day) ? t.state : "talking");

export const LENS = {
  price: { name: "Price", icon: "price", of: gapOn, far: () => 25, say: (v) => (v === null ? "No price yet" : v > 0 && v < 1 ? "Under 1% apart" : v === 0 ? "Same price" : `${Math.round(v)}% apart`), short: (v) => (v === null ? "No price" : v > 0 && v < 1 ? "Under 1%" : `${Math.round(v)}%`), ends: ["Far apart", "Agreed"], rings: [[20, "20% apart"], [10, "10%"], [3, "3%"]] },
  terms: { name: "Terms", icon: "terms", of: openOn, far: () => 5, say: (v) => (v === null ? "Nothing agreed yet" : v ? `${Math.round(v)} open` : "All agreed"), short: (v) => (v === null ? "New" : v ? `${Math.round(v)} open` : "Agreed"), ends: ["All open", "Agreed"], rings: [[4, "4 open"], [2, "2 open"], [1, "1"]] },
};
export const near = (lens, v) => (v === null ? null : 1 - Math.min(1, v / lens.far()) ** 0.62);
export function weighted(list, f) {
  const known = list.map((t) => [t, f(t)]).filter(([, v]) => v !== null), all = known.reduce((a, [t]) => a + t.money, 0);
  return all ? known.reduce((a, [t, v]) => a + v * t.money, 0) / all : null;
}

// ---- Colour: far apart is brick, close is blue. The night has its own steps. ----
const steps = (list) => list.map((x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)));
const RAMP = { light: steps(["#96371F", "#C4705A", "#E8D9D0", "#D3D8E6", "#7E95D4", "#33499A"]), dark: steps(["#C4573A", "#9C5746", "#5C4B4F", "#454C66", "#5872BE", "#86A0F2"]) };
const TONES = {
  light: { them: ["#A23F26", "#C4705A", "#CE8672", "#D89C8B", "#E1B2A4", "#E8C2B6"], us: ["#3E59B0", "#6B84CC", "#8297D5", "#99AADD", "#AFBDE5", "#C2CDEC"], met: "#253066", rows: ["#33499A", "#4660B4", "#5B75C4", "#7189CF", "#6981CA", "#5069BC", "#3D56A9", "#2D4186"] },
  dark: { them: ["#C9583B", "#A9563F", "#93503E", "#7F4A3C", "#6C4339", "#5D3D36"], us: ["#6D8BE4", "#5470C0", "#4A62A8", "#415591", "#394A7C", "#33416B"], met: "#A9BCFA", rows: ["#7E98EA", "#6D88DD", "#5F79CC", "#526BBA", "#5871C2", "#6781D5", "#748FE4", "#86A0F2"] },
};
export const look = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
export const tones = () => TONES[look()];
export function ramp(v) {
  if (v === null) return look() === "dark" ? "rgb(66,70,84)" : "rgb(205,199,186)";
  const list = RAMP[look()], x = Math.max(0, Math.min(1, v)) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(x)), f = x - i;
  return `rgb(${list[i].map((c, k) => Math.round(c + (list[i + 1][k] - c) * f)).join(",")})`;
}
/** Dark or white words, whichever reads better on the colour. */
export function inkOn(v) {
  const l = ramp(v).match(/\d+/g).map((c) => { const x = c / 255; return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722 > 0.179 ? "#14171F" : "#fff";
}

// ---- Who the other side is: its mark when its domain is known, else its first letter ----
const letter = (t) => ([...t.name].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "?").toUpperCase();
export const face = (t, props = {}) => h("span.vlogo", { "aria-hidden": "true", ...props }, t.logo ? h("img", { src: t.logo, alt: "" }) : h("b", {}, letter(t)));
/** The same inside a picture: centred on x, y. */
export const mark = (t, x, y, size) => (t.logo ? h("image", { href: t.logo, x: x - size / 2, y: y - size / 2, width: size, height: size }) : h("text.letter", { x, y, "text-anchor": "middle", "dominant-baseline": "central", style: { "font-size": `${Math.max(12, Math.round(size * 0.85))}px` } }, letter(t)));

const WHY = { "too large a step": "Too large a step", length: "Length not allowed", quantity: "Quantity not allowed", "size of the contract": "Contract too large", "a clause that is not ours": "Not one of your clauses", "not on the list": "Not on your list", expiry: "Offer stands too long", currency: "Other currency", "unit or wording": "Other wording" };
export const overLimit = () => (S.limits.side === "buy" ? "Over your limit" : "Under your limit");
export const whyWords = (why) => (why === "past the limit" ? overLimit() : WHY[why] ?? capital(String(why)));
/** What the AI tried and what the person allows, in one short sentence each. */
export function whyLine(why, tried) {
  const l = S.limits, line = tried?.lines.find((x) => l.items[x.sku]) ?? tried?.lines[0], item = line && l.items[line.sku], step = Number(l.step) * 100;
  if (!line || !item) return "";
  const price = money(tried.currency, line.price);
  return { "past the limit": `It tried ${price}. Your limit is ${money(l.currency, item.limit)}.`, "too large a step": `It tried ${price} at once. ${Number(step.toFixed(2))}% at a time is allowed.`, length: `It tried ${tried.term_months} months. You allow ${l.months[0]} to ${l.months[1]}.`,
    quantity: `It tried ${exact(line.quantity)}. You allow ${exact(item.quantity[0])} to ${exact(item.quantity[1])}.`, "size of the contract": `You allow ${money(l.currency, l.largest_contract)} in all.`, expiry: `You allow offers of ${l.offer_days} days at most.` }[why] ?? "";
}
export const refusals = () => S.talks.flatMap((t) => t.s.refused.map((r) => ({ ...r, t }))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
export const waiting = () => S.talks.filter((t) => t.state === "ready").sort((a, b) => b.money - a.money);
export const talkOf = (id) => S.talks.find((t) => t.id === id);
/** What to say about one negotiation in two or three words. */
export const stateWords = (t, day = SLOTS) => ({ ready: "Waits for your yes", signed: "Agreed", person: "Your AI is stopped", ended: "Ended without a deal", unknown: "Not known yet" })[stateOn(t, day)] ?? LENS[S.lens].say(LENS[S.lens].of(t, day));
export const tick = (words) => h("li", {}, icon("ok", 16, 2.2), h("span", {}, words));
