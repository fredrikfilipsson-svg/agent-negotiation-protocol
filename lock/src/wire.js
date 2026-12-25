// One signed message, read strictly. Nothing here knows about limits, sessions, disks or networks.
import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";

export const VERSION = "draft-0.2";
export const TYPES = ["open", "join", "offer", "say", "approve", "receipt", "close"];
export const REASONS = ["no_deal", "later", "wrong_party", "error"];
export const MAX_BYTES = 64 * 1024;
const MAX_LINES = 100;
const MAX_DEPTH = 8;

export const no = (why) => ({ ok: false, why });
export const sha = (x) => createHash("sha256").update(x).digest("base64url");

// ---- Text ----

const LETTERS = JSON.parse(readFileSync(new URL("../vectors/letters.json", import.meta.url), "utf8"))
  .ranges.split(" ")
  .map((r) => r.split("-").map((h) => parseInt(h, 16)))
  .map(([first, last]) => [first, last ?? first]);

function isLetter(code) {
  let low = 0, high = LETTERS.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (code < LETTERS[mid][0]) high = mid - 1;
    else if (code > LETTERS[mid][1]) low = mid + 1;
    else return true;
  }
  return false;
}

/** Text that can look like other text, hide something, or reorder what a person reads is refused. */
export function cleanText(s, max) {
  if (typeof s !== "string" || s.length === 0 || s.length > 2 * max) return false;
  let count = 0;
  for (const c of s) if (++count > max || !isLetter(c.codePointAt(0))) return false;
  return s === s.normalize("NFC");
}

/** JSON of text, lists and objects only. Numbers, true, false, null, repeated names and deep nesting are refused. */
export function strictJson(text) {
  let i = 0;
  const string = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const space = () => { while (i < text.length && " \n\r\t".includes(text[i])) i++; };
  const readString = () => {
    string.lastIndex = i;
    const hit = string.exec(text);
    if (!hit) throw new Error("text expected");
    i = string.lastIndex;
    return JSON.parse(hit[0]);
  };
  const readList = (depth) => {
    const out = [];
    i++; space();
    if (text[i] === "]") { i++; return out; }
    for (;;) {
      out.push(readValue(depth + 1));
      const c = text[i++];
      if (c === "]") return out;
      if (c !== ",") throw new Error("broken list");
    }
  };
  const readObject = (depth) => {
    const out = Object.create(null);
    i++; space();
    if (text[i] === "}") { i++; return out; }
    for (;;) {
      space();
      const name = readString();
      if (name in out) throw new Error("repeated name");
      space();
      if (text[i++] !== ":") throw new Error("broken object");
      out[name] = readValue(depth + 1);
      const c = text[i++];
      if (c === "}") return out;
      if (c !== ",") throw new Error("broken object");
    }
  };
  const readValue = (depth) => {
    if (depth > MAX_DEPTH) throw new Error("too deep");
    space();
    const c = text[i];
    let value;
    if (c === '"') value = readString();
    else if (c === "[") value = readList(depth);
    else if (c === "{") value = readObject(depth);
    else throw new Error("only text, lists and objects");
    space();
    return value;
  };
  const value = readValue(0);
  if (i !== text.length) throw new Error("more after the end");
  return value;
}

/** Strict UTF-8 and strict JSON from bytes. Throws. */
export const strictBytes = (bytes) => strictJson(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** Exactly these names, no more and no fewer. */
export const hasNames = (v, names) => isObject(v) && Object.keys(v).length === names.length && names.every((n) => Object.hasOwn(v, n));
export const own = (o, name) => (isObject(o) && typeof name === "string" && Object.hasOwn(o, name) ? o[name] : undefined);

export function canonB64(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const bytes = Buffer.from(s, "base64url");
  return bytes.toString("base64url") === s ? bytes : null;
}
/** 32 bytes in base64url: the name of a message, a clause, a file or an invitation. */
export const isHash = (s) => canonB64(s)?.length === 32;

export const iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z";
/** "2027-01-10T09:00:00Z" as milliseconds, or NaN. */
export function time(s) {
  if (typeof s !== "string" || !/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)) return NaN;
  const t = Date.parse(s);
  return !Number.isNaN(t) && iso(t) === s ? t : NaN;
}
const isTime = (s) => !Number.isNaN(time(s));

export const isDomain = (s) =>
  typeof s === "string" && s.length >= 4 && s.length <= 253 &&
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$/.test(s);

/** "1200.50" as ten-thousandths, exactly. No floating point anywhere. */
export function units(s) {
  if (typeof s !== "string" || !/^(0|[1-9]\d{0,11})(\.\d{1,4})?$/.test(s)) return null;
  const [whole, part = ""] = s.split(".");
  return BigInt(whole) * 10_000n + BigInt(part.padEnd(4, "0"));
}

// ---- What a message may say ----

export function readTerms(t) {
  if (!hasNames(t, ["currency", "term_months", "lines", "conditions", "expires"])) return no("terms: names");
  if (typeof t.currency !== "string" || !/^[A-Z]{3}$/.test(t.currency)) return no("terms: currency");
  if (typeof t.term_months !== "string" || !/^([1-9]|[1-9]\d|1[01]\d|120)$/.test(t.term_months)) return no("terms: length");
  if (!isTime(t.expires)) return no("terms: expiry");
  if (!Array.isArray(t.lines) || t.lines.length === 0 || t.lines.length > MAX_LINES) return no("terms: lines");
  let yearly = 0n, once = 0n; // in 10^-8 of the currency
  for (const line of t.lines) {
    if (!hasNames(line, ["sku", "text", "quantity", "unit", "price", "per"])) return no("line: names");
    if (!cleanText(line.sku, 80) || !cleanText(line.text, 300) || !cleanText(line.unit, 40)) return no("line: text");
    const quantity = units(line.quantity), price = units(line.price);
    if (quantity === null || quantity === 0n || price === null) return no("line: figure");
    if (line.per === "month") yearly += quantity * price * 12n;
    else if (line.per === "year") yearly += quantity * price;
    else if (line.per === "once") once += quantity * price;
    else return no("line: per");
  }
  // A condition is the id and hash of a clause both sides can read, never loose words.
  const isClause = (c) => hasNames(c, ["id", "hash"]) && cleanText(c.id, 80) && isHash(c.hash);
  if (!Array.isArray(t.conditions) || t.conditions.length > 40 || !t.conditions.every(isClause)) return no("terms: conditions");
  return { ok: true, yearly, once, contract: (yearly * BigInt(t.term_months)) / 12n + once };
}

const DATA = {
  open: (d) => hasNames(d, ["invite", "nonce", "party", "ai", "directory"]) && isHash(d.invite) && isHash(d.nonce) && cleanText(d.party, 160) && d.ai === "yes" && isHash(d.directory),
  join: (d) => hasNames(d, ["party", "ai", "directory"]) && cleanText(d.party, 160) && d.ai === "yes" && isHash(d.directory),
  offer: (d) => hasNames(d, ["terms"]) && readTerms(d.terms).ok,
  say: (d) => hasNames(d, ["text"]) && cleanText(d.text, 4000),
  approve: (d) => hasNames(d, ["offer", "until", "person"]) && isHash(d.offer) && isTime(d.until) && isObject(d.person),
  receipt: (d) => hasNames(d, ["deal"]) && isHash(d.deal),
  close: (d) => hasNames(d, ["reason"]) && REASONS.includes(d.reason),
};

export function readBody(b) {
  if (!hasNames(b, ["type", "session", "seq", "prev", "from", "to", "at", "data"])) return no("body: names");
  if (!TYPES.includes(b.type)) return no("body: type");
  if (typeof b.seq !== "string" || !/^(0|[1-9]\d{0,2})$/.test(b.seq)) return no("body: seq");
  const first = b.seq === "0" && b.session === "" && b.prev === "";
  const later = b.seq !== "0" && isHash(b.session) && isHash(b.prev);
  if (b.type === "open" ? !first : !later) return no("body: place");
  if (!isDomain(b.from) || !isDomain(b.to) || b.from === b.to) return no("body: parties");
  if (!isTime(b.at)) return no("body: time");
  if (!DATA[b.type](b.data)) return no("body: data");
  return { ok: true };
}

/** A signed request for messages that did not arrive. Never part of a record. */
export function readSync(b) {
  if (!hasNames(b, ["session", "have", "from", "to", "at"])) return no("sync: names");
  if (!isHash(b.session) || typeof b.have !== "string" || !/^(0|[1-9]\d{0,2})$/.test(b.have)) return no("sync: place");
  if (!isDomain(b.from) || !isDomain(b.to) || b.from === b.to || !isTime(b.at)) return no("sync: parties");
  return { ok: true };
}

const KINDS = { "negotiation+json": readBody, "negotiation-sync+json": readSync };

// ---- Signatures: JWS compact, one algorithm per key, over the exact bytes sent ----

const SPKI = Buffer.from("302a300506032b6570032100", "hex");
const P = (1n << 255n) - 19n;
// Keys of small order: with one of these, a signature can pass for more than one message. Node accepts them.
const SMALL_ORDER = new Set([
  0n, 1n, P - 1n,
  2707385501144840649318225287225658788936804267575313519463743609750303402022n,
  55188659117513257062467267217118295137698188065244968500265048394206261417927n,
]);

export function publicKey(raw) {
  const bytes = canonB64(raw);
  if (bytes?.length !== 32) return null;
  const y = Buffer.from(bytes);
  y[31] &= 0x7f;
  const value = BigInt("0x" + y.reverse().toString("hex"));
  if (value >= P || SMALL_ORDER.has(value)) return null;
  try { return createPublicKey({ key: Buffer.concat([SPKI, bytes]), format: "der", type: "spki" }); } catch { return null; }
}

/** The name of a message is the hash of what was signed, so writing the signature another way changes nothing. */
export const nameOf = (jws) => sha(jws.slice(0, jws.lastIndexOf(".")));
export const bodyOf = (jws) => strictBytes(canonB64(jws.split(".")[1]));

const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
export function seal(body, { kid, key }, typ = "negotiation+json") {
  const input = `${encode({ alg: "Ed25519", typ, ver: VERSION, kid })}.${encode(body)}`;
  return `${input}.${sign(null, Buffer.from(input), key).toString("base64url")}`;
}

/** What a message says it is, before anything is looked up or believed. */
export function peek(jws, typ = "negotiation+json") {
  if (typeof jws !== "string" || jws.length > MAX_BYTES) return null;
  try { const body = bodyOf(jws); return KINDS[typ](body).ok ? body : null; } catch { return null; }
}

/** `keysOf(domain)` gives `{ kid: { alg, x, from, until, stopped? } }` or null, read fresh by the caller. */
export function unseal(jws, { me, keysOf, now, typ = "negotiation+json" }) {
  if (typeof jws !== "string" || jws.length > MAX_BYTES) return no("size");
  const parts = jws.split(".");
  if (parts.length !== 3) return no("shape");
  const [headBytes, bodyBytes, signature] = parts.map(canonB64);
  if (!headBytes || !bodyBytes || !signature) return no("encoding");
  let head, body;
  try { head = strictBytes(headBytes); body = strictBytes(bodyBytes); } catch { return no("json"); }
  if (!hasNames(head, ["alg", "typ", "ver", "kid"]) || head.typ !== typ) return no("header");
  if (head.ver !== VERSION) return no("version");
  const read = KINDS[typ](body);
  if (!read.ok) return read;
  if (me && body.to !== me) return no("not for us");
  const entry = own(keysOf(body.from), head.kid);
  if (!entry) return no("unknown key");
  if (now < time(entry.from) || now > time(entry.until)) return no("key not in force");
  if (entry.stopped && !(now < time(entry.stopped))) return no("key not in force");
  if (entry.alg !== head.alg || head.alg !== "Ed25519") return no("algorithm");
  const key = publicKey(entry.x);
  if (!key) return no("weak key");
  if (signature.length !== 64 || !verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, signature)) return no("signature");
  return { ok: true, body, name: nameOf(jws) };
}

// ---- A person's approval: a passkey signature over the deal ----

export const challengeFor = ({ session, prev, offer, until, from }) =>
  sha(["approve", VERSION, session, prev, offer, until, from].join("\n"));

export function passkeyKey(jwk) {
  try {
    if (hasNames(jwk, ["kty", "crv", "x", "y"]) && jwk.kty === "EC" && jwk.crv === "P-256" && isHash(jwk.x) && isHash(jwk.y)) {
      return createPublicKey({ key: { ...jwk }, format: "jwk" });
    }
    const size = hasNames(jwk, ["kty", "n", "e"]) && jwk.kty === "RSA" && jwk.e === "AQAB" ? canonB64(jwk.n)?.length : 0;
    if (size >= 256 && size <= 512) return createPublicKey({ key: { ...jwk }, format: "jwk" });
  } catch { /* not a point on the curve */ }
  return null;
}

/**
 * One answer from a passkey. `approver` = { jwk, rpId, origin }. The browser writes the client data in a fixed order
 * (WebAuthn, "limited verification algorithm"), so it is compared as text and never parsed.
 */
export function checkPasskey({ auth, client, sig }, approver, challenge) {
  const [authBytes, clientBytes, sigBytes] = [auth, client, sig].map(canonB64);
  if (!authBytes || !clientBytes || !sigBytes || authBytes.length < 37 || clientBytes.length > 4096) return no("person: encoding");
  const text = clientBytes.toString("latin1");
  const start = `{"type":"webauthn.get","challenge":"${challenge}","origin":"${approver.origin}"`;
  const rest = text.startsWith(start) ? text.slice(start.length) : "";
  if (rest !== "}" && !/^,"crossOrigin":false[,}]/.test(rest)) return no("person: approved something else");
  if (!authBytes.subarray(0, 32).equals(createHash("sha256").update(approver.rpId).digest())) return no("person: other site");
  if ((authBytes[32] & 0x05) !== 0x05) return no("person: not verified by the device");
  const key = passkeyKey(approver.jwk);
  if (!key) return no("person: weak key");
  const signed = Buffer.concat([authBytes, createHash("sha256").update(clientBytes).digest()]);
  return verify("sha256", signed, key, sigBytes) ? { ok: true } : no("person: signature");
}

/** `approvers` = { id: { jwk, rpId, origin, stopped? } }. `at` is when the approval was given or received. */
export function checkPerson(person, want, approvers, at) {
  if (!hasNames(person, ["key", "auth", "client", "sig"])) return no("person: names");
  const approver = own(approvers, person.key);
  if (!approver || (approver.stopped && !(at < time(approver.stopped)))) return no("person: unknown key");
  return checkPasskey(person, approver, challengeFor(want));
}
