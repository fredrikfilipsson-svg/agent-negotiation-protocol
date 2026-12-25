// For trying the lock alone: a passkey made of software and a scripted partner. Works only for names ending in .localhost.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:net";
import { join } from "node:path";
import { isPractice } from "./book.js";
import { createHome, readHome } from "./home.js";
import { runLock } from "./run.js";
import { units } from "./wire.js";

const ORIGIN = "http://localhost:4799";

/** Stands in for a person's phone or security key. The private half lives only as long as the program. */
export function softKey() {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { kty, crv, x, y } = pair.publicKey.export({ format: "jwk" });
  const answer = (id, challenge) => {
    const auth = Buffer.concat([createHash("sha256").update("localhost").digest(), Buffer.from([5, 0, 0, 0, 0])]);
    const client = Buffer.from(`{"type":"webauthn.get","challenge":"${challenge}","origin":"${ORIGIN}","crossOrigin":false}`);
    const signed = Buffer.concat([auth, createHash("sha256").update(client).digest()]);
    return { key: id, auth: auth.toString("base64url"), client: client.toString("base64url"), sig: sign("sha256", signed, pair.privateKey).toString("base64url") };
  };
  return { listed: { jwk: { kty, crv, x, y }, rpId: "localhost", origin: ORIGIN }, sign: answer };
}
export function addPracticePerson(folder) {
  const home = readHome(folder);
  if (!isPractice(home.domain)) throw new Error("A practice passkey is for practice locks only.");
  const key = softKey(), id = home.addApprover({ ...key.listed, credential: "practice", label: "Practice person" });
  return (challenge) => key.sign(id, challenge);
}

export const freePort = () => new Promise((done, fail) => {
  const s = createServer().on("error", fail).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); });
});

const PARTNER = "partner.localhost";
const price = (p) => (p % 10_000n ? `${p / 10_000n}.${String(p % 10_000n).padStart(4, "0").replace(/0+$/, "")}` : String(p / 10_000n));

/**
 * Runs a scripted company beside the lock in `folder`. It is not an AI: it gives way a little each turn, holds its
 * limit, and its practice person approves what stands within it.
 */
export async function runPartner(folder, mine, log) {
  const home = join(folder, "practice-partner");
  const side = mine.home.policy.side === "buy" ? "sell" : "buy";
  const network = mine.home.peers[PARTNER];
  const [ai, window] = [await freePort(), await freePort()];
  const { items, clauses, currency, months } = mine.home.policy;
  // It sells what you buy, or the other way round, with room to meet you between its limit and yours.
  const theirs = Object.fromEntries(Object.entries(items).map(([sku, i]) => {
    const near = units(i.limit), far = units(i.start), gap = near > far ? near - far : far - near;
    const limit = side === "sell" ? near - gap / 3n : near + gap / 3n, start = side === "sell" ? near + gap : (near > gap ? near - gap : near / 2n);
    const whole = (v) => price((v / 10_000n || 1n) * 10_000n);
    return [sku, { ...i, limit: whole(limit), start: whole(start) }];
  }));
  createHome(home, {
    domain: PARTNER, company: "Practice Partner (scripted)", side, endpoint: `http://${PARTNER}/negotiate`, ports: { network, ai, window },
    peers: { [mine.home.domain]: mine.home.ports.network },
    limits: { side, currency, months, largest_contract: "99999999", offer_days: "14", step: "0.08", refusals: "20", ai_may_write: "yes", items: theirs, clauses },
  });
  const sign = addPracticePerson(home);
  const partner = await runLock(home, { log });
  const { service, lock } = partner;
  let busy = false;
  const act = () => {
    if (busy) return;
    busy = true;
    try { for (const id of lock.sessions()) turn(id); } finally { busy = false; }
  };
  function approveIfGood(id) {
    const a = service.person.ask(id);
    if (!a.ok || a.warning) return false;
    service.person.approve(id, a.want, sign(a.challenge)).then((r) => { if (!r.ok) log(`practice partner: ${r.why}`); });
    return true;
  }
  function turn(id) {
    const view = lock.ai.read(id);
    if (view.turn !== "us") return;
    if (lock.session(id).state.phase === "half") { if (!approveIfGood(id)) { service.person.goOn(id); service.ai.say(id, "Our person did not approve that."); } return; }
    const offers = view.messages.filter((m) => m.type === "offer"), ours = offers.findLast((m) => m.from === "us"), theirOffer = offers.findLast((m) => m.from === "them");
    const base = theirOffer?.terms ?? ours?.terms;
    const wanted = base ? base.lines : [Object.entries(theirs)[0]].map(([sku, i]) => ({ sku, quantity: i.quantity[0] }));
    const lines = wanted.filter((l) => theirs[l.sku]).map((l) => {
      const item = theirs[l.sku], last = ours?.terms.lines.find((o) => o.sku === l.sku);
      const from = units(last?.price ?? item.start), step = last ? (from * 5n) / 100n : 0n, limit = units(item.limit);
      const next = side === "sell" ? (from - step > limit ? from - step : limit) : (from + step < limit ? from + step : limit);
      return { sku: l.sku, quantity: l.quantity, price: price((next / 10_000n) * 10_000n) };
    });
    if (!lines.length) return void service.ai.say(id, "Tell us which item from the list this is about.");
    const good = theirOffer && theirOffer.terms.lines.every((l) => { const n = lines.find((x) => x.sku === l.sku); return n && (side === "sell" ? units(l.price) >= units(n.price) : units(l.price) <= units(n.price)); });
    if (good && lock.session(id).state.offer.by !== lock.session(id).state.role && approveIfGood(id)) return;
    const r = service.ai.offer(id, { term_months: base?.term_months ?? months[0], lines, clauses: base ? base.conditions.map((c) => c.id) : Object.keys(clauses), days_open: "7" });
    if (!r.ok) service.ai.say(id, "We cannot offer that. Please send an offer within our list.");
  }
  let wait = null;
  service.news.on("change", () => { clearTimeout(wait); wait = setTimeout(act, 700); });
  return { ...partner, invite: () => service.person.invite(mine.home.domain).text };
}
export { PARTNER };
