// Two companies, a stranger, a clock that can be moved and passkeys made of software. Shared by the tests.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readBook } from "../src/book.js";
import { createLock } from "../src/lock.js";
import { readPolicy } from "../src/policy.js";
import { challengeFor, iso, seal, sha, VERSION } from "../src/wire.js";

export const T0 = Date.parse("2027-01-10T09:00:00Z");
export const DAY = 86_400_000;
export const CLAUSE = "Prices hold through the full term.";
export const raw = (k) => k.export({ format: "der", type: "spki" }).subarray(-32).toString("base64url");

export function passkey(host, kind = "ec") {
  const k = kind === "ec" ? generateKeyPairSync("ec", { namedCurve: "P-256" }) : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const origin = `https://${host}`;
  const { kty, crv, x, y, n, e } = k.publicKey.export({ format: "jwk" });
  return {
    listed: { jwk: kty === "EC" ? { kty, crv, x, y } : { kty, n, e }, rpId: host, origin },
    sign(challenge, { flags = 5, at = origin, site = host, type = "webauthn.get", tail = ',"crossOrigin":false}', id = "p1" } = {}) {
      const auth = Buffer.concat([createHash("sha256").update(site).digest(), Buffer.from([flags, 0, 0, 0, 1])]);
      const client = Buffer.from(`{"type":"${type}","challenge":"${challenge}","origin":"${at}"${tail}`);
      const signed = Buffer.concat([auth, createHash("sha256").update(client).digest()]);
      return { key: id, auth: auth.toString("base64url"), client: client.toString("base64url"), sig: sign("sha256", signed, k.privateKey).toString("base64url") };
    },
  };
}

export const policy = (side, over = {}) => readPolicy({
  side, currency: "USD", months: ["12", "36"], largest_contract: "5000000", offer_days: "30", step: "0.10", refusals: "3", ai_may_write: "yes",
  items: { "CRM-ENT": { text: "CRM Enterprise seats", unit: "seat", per: "year", quantity: ["400", "2000"], start: side === "sell" ? "1200" : "900", limit: side === "sell" ? "1000" : "1100" } },
  clauses: { "price-hold": CLAUSE }, ...over,
});
/** What an AI asks for: figures only. */
export const ask = (price, over = {}, line = {}) => ({ term_months: "24", days_open: "7", lines: [{ sku: "CRM-ENT", quantity: "500", price, ...line }], clauses: ["price-hold"], ...over });
/** The same as full terms, for messages made by hand. */
export const terms = (price, over = {}, line = {}) => ({
  currency: "USD", term_months: "24", expires: iso(T0 + 7 * DAY),
  lines: [{ sku: "CRM-ENT", text: "CRM Enterprise seats", quantity: "500", unit: "seat", price, per: "year", ...line }],
  conditions: [{ id: "price-hold", hash: sha(CLAUSE) }], ...over,
});

export const refused = (r, why) => { assert.equal(r.ok, false); if (why) assert.match(r.why, why); };

export function world({ buyer = {}, seller = {}, passkeys = "ec" } = {}) {
  const w = { t: T0, text: {}, disk: { s: [], b: [] } };
  const side = (domain, company) => {
    const k = generateKeyPairSync("ed25519"), pk = passkey(`lock.${domain}`, passkeys);
    const book = { version: VERSION, company: domain, endpoint: `https://lock.${domain}/negotiate`, keys: { k1: { alg: "Ed25519", x: raw(k.publicKey), from: iso(T0 - DAY), until: iso(T0 + 60 * DAY) } }, approvers: { p1: pk.listed } };
    const c = { domain, company, key: k.privateKey, pk, book, publish: () => { w.text[domain] = JSON.stringify(book); } };
    c.publish();
    return c;
  };
  w.S = side("contoso.example", "Contoso");
  w.B = side("fabrikam.example", "Fabrikam Industries");
  w.E = side("mallory.example", "Mallory");
  w.books = (d) => (w.text[d] ? readBook(w.text[d], d) : null);
  w.lock = (c, disk, p) => createLock({ ...c, kid: "k1", policy: p, books: w.books, clock: () => w.t, store: { append: (e) => disk.push(structuredClone(e)) } });
  w.policies = { s: policy("sell", seller), b: policy("buy", buyer) };
  w.s = w.lock(w.S, w.disk.s, w.policies.s);
  w.b = w.lock(w.B, w.disk.b, w.policies.b);
  w.pass = (to, r) => { assert.ok(r.ok, r.why); const got = to.receive(r.jws); assert.ok(got.ok, got.why); return got; };
  w.open = () => {
    const invite = w.b.person.invite(w.S.domain);
    const o = w.s.person.open(invite.text);
    const got = w.pass(w.b, o);
    assert.ok(w.s.receive(got.reply).ok);
    w.openMsg = o.jws;
    return (w.id = o.id);
  };
  w.approve = (lock, c, how) => {
    const a = lock.person.ask(w.id);
    return a.ok ? lock.person.approve(w.id, a.want, c.pk.sign(a.challenge, how)) : a;
  };
  w.forge = (c, type, data, over = {}, key = c.key) => {
    const { state } = (c === w.S ? w.s : w.b).session(w.id);
    return seal({ type, session: w.id, seq: String(state.seq), prev: state.head, from: c.domain, to: c === w.S ? w.B.domain : w.S.domain, at: iso(w.t), data, ...over }, { kid: "k1", key });
  };
  w.wantFrom = (c) => {
    const { state } = (c === w.S ? w.s : w.b).session(w.id);
    return { session: w.id, prev: state.head, offer: state.offer.name, until: iso(w.t + 60_000), from: c.domain };
  };
  w.log = (disk) => disk.filter((e) => e.kind === "message").map((e) => e.jws);
  w.record = (log) => ({ log, books: { [w.S.domain]: w.text[w.S.domain], [w.B.domain]: w.text[w.B.domain] } });
  w.deal = () => {
    w.open();
    w.pass(w.b, w.s.ai.offer(w.id, ask("1200")));
    w.pass(w.s, w.b.ai.offer(w.id, ask("900")));
    w.pass(w.b, w.s.ai.offer(w.id, ask("1080")));
    w.pass(w.s, w.approve(w.b, w.B));
    const last = w.approve(w.s, w.S);
    assert.equal(w.s.result(w.id), "unknown");
    const got = w.pass(w.b, last);
    assert.ok(w.s.receive(got.reply).ok);
  };
  return w;
}
export { challengeFor };
