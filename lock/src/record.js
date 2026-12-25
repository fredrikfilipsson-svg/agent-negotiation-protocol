// Reads a finished or unfinished record as a stranger would: every signature, one line, both people, in time.
import { readBook } from "./book.js";
import { facts, start, step } from "./machine.js";
import { bodyOf, checkPerson, hasNames, isDomain, isObject, no, strictBytes, time, unseal } from "./wire.js";

const SKEW = 60_000;

/**
 * `log` is the list of signed messages; `books` the key file of each company as it stood when the talks began. The
 * files are held to the hashes both sides signed, so they cannot be exchanged later. Whether the file really was the
 * company's is answered by its own web domain: compare `keys` with what the domain shows.
 */
export function readRecord({ log, books }) {
  if (!Array.isArray(log) || !log.length || log.length > 205 || !isObject(books)) return no("unreadable");
  const read = Object.fromEntries(Object.entries(books).map(([d, text]) => [d, isDomain(d) && typeof text === "string" ? readBook(text, d) : null]));
  let state = start("opener"), session = "", sides = null, latest = 0;
  const offers = new Map(), names = {};
  for (const jws of log) {
    let at;
    try { at = time(bodyOf(jws).at); } catch { return no("unreadable"); }
    const r = unseal(jws, { keysOf: (d) => read[d]?.keys, now: at });
    if (!r.ok) return r;
    const { body, name } = r;
    if (at < latest - SKEW) return no("time runs backwards");
    latest = Math.max(at, latest);
    if (!sides) {
      if (body.type !== "open") return no("no start");
      sides = [body.from, body.to];
      session = name;
    } else if (body.session !== session || !sides.includes(body.from) || !sides.includes(body.to)) return no("another session");
    if (body.type === "open" || body.type === "join") {
      if (body.data.directory !== read[body.from].hash) return no("the key file is not the one that was signed");
      names[body.from] = body.data.party;
    }
    if (body.type === "approve") {
      const p = checkPerson(body.data.person, { session, prev: body.prev, offer: body.data.offer, until: body.data.until, from: body.from }, read[body.from].approvers, at);
      if (!p.ok) return p;
    }
    if (body.type === "offer") offers.set(name, body.data.terms);
    const s = step(state, body.from === sides[0] ? "opener" : "joiner", facts(body, name), at);
    if (!s.ok) return s;
    state = s.state;
  }
  const result = { deal: "deal", waiting: "both approved, no receipt", owes_receipt: "both approved, no receipt", closed: "no deal" }[state.phase] ?? "open";
  const agreed = ["deal", "waiting", "owes_receipt"].includes(state.phase);
  return { ok: true, result, session, companies: names, messages: log.length, terms: agreed ? offers.get(state.approved.offer) : null };
}

/** A record file: strict JSON with the names `format`, `log` and `books`. */
export function readRecordFile(bytes) {
  let file;
  try { file = strictBytes(bytes); } catch { return no("unreadable"); }
  if (!hasNames(file, ["format", "log", "books"]) || file.format !== "negotiation-record") return no("not a record");
  return { ...readRecord(file), books: file.books };
}

/** The check a person sees in the window: the record as it is, or a copy with one price changed by hand. `bad` is the message that gives it away. */
export function tryRecord(record, change) {
  const log = [...record.log];
  let changed = null;
  if (change) {
    const offers = log.flatMap((j, i) => (bodyOf(j).type === "offer" ? [i] : []));
    if (!offers.length) return no("there is no price to change yet");
    const i = offers[Math.floor(offers.length / 2)], [head, , signature] = log[i].split("."), body = bodyOf(log[i]), line = body.data.terms.lines[0], was = line.price;
    line.price = String(BigInt(was.split(".")[0]) + 100n);
    log[i] = [head, Buffer.from(JSON.stringify(body)).toString("base64url"), signature].join(".");
    changed = { number: i, was, now: line.price };
  }
  const r = readRecord({ log, books: record.books });
  let bad = null;
  if (!r.ok) for (bad = 0; bad < log.length - 1 && readRecord({ log: log.slice(0, bad + 1), books: record.books }).ok;) bad++;
  return { ok: true, valid: r.ok, why: r.why ?? null, result: r.result ?? null, messages: log.length, bad, changed };
}

/** Two different messages by one side for one place: proof that it cheated, or lost its memory. */
export function doubleSigned(a, b, books) {
  const read = (jws) => {
    try { return unseal(jws, { keysOf: (d) => (Object.hasOwn(books, d) ? readBook(books[d], d)?.keys : null), now: time(bodyOf(jws).at) }); } catch { return no("unreadable"); }
  };
  const x = read(a), y = read(b);
  if (!x.ok || !y.ok || x.name === y.name || x.body.session === "") return false;
  return ["from", "session", "seq"].every((n) => x.body[n] === y.body[n]);
}
