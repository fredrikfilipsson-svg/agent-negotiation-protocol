// One command, no account: a company with 96 negotiations on this computer, half of them still going on while you look.
// The window is the real one and so are the locks. The AIs are scripts and the person's passkey is made of software.
import { EventEmitter } from "node:events";
import { answerJson, readRequest, serve } from "./http.js";
import { newLimits, personCalls } from "./person-calls.js";
import { makeSample, LATER, nice } from "./sample.js";
import { challengeFor, no } from "./wire.js";
import { sendPage } from "./window-door.js";

const MOST_WAITING = 9; // enough for one person; the scripts let the rest rest

export async function startDemo({ port = 0, pace = 1500 } = {}) {
  const { us, stories, carry, must } = makeSample(), { lock } = us;
  const news = new EventEmitter().setMaxListeners(0), byDomain = new Map(stories.map((s) => [s.domain, s])), fresh = byDomain.get(`${LATER.toLowerCase()}.localhost`);
  let version = 1, at = 0, timer = null, quick = null;
  const changed = () => { version++; news.emit("change", null); };

  // ---- The scripts ----

  const lastOf = (messages, from) => messages.findLast((m) => m.type === "offer" && m.from === from)?.terms;
  /** The next offer of one side: its own price moves, and one term the other asked for is taken over. */
  function nextOffer(s, ours, step) {
    const { messages } = lock.ai.read(s.id), mine = lastOf(messages, ours ? "us" : "them"), other = lastOf(messages, ours ? "them" : "us");
    const from = s.messages[ours ? 1 : 0], price = Number(mine?.lines[0].price ?? from.price), limit = Number(home.policy.items[s.sku].limit), target = Number(other?.lines[0].price ?? (ours ? limit : s.floor));
    const next = { price: String(price), quantity: mine?.lines[0].quantity ?? String(from.quantity), months: mine?.term_months ?? String(from.months), clauses: mine ? mine.conditions.map((c) => c.id) : from.clauses };
    if (mine) next.price = String(ours ? Math.min(target, limit, Math.max(price + 1, nice(price * (1 + step)))) : Math.max(target, s.floor, Math.min(price - 1, nice(price * (1 - step)))));
    if (mine && other) {
      if (next.quantity !== other.lines[0].quantity) next.quantity = other.lines[0].quantity;
      else if (next.months !== other.term_months) next.months = other.term_months;
      else next.clauses = other.conditions.map((c) => c.id);
    }
    return { term_months: next.months, days_open: "14", lines: [{ sku: s.sku, quantity: next.quantity, price: next.price }], clauses: next.clauses };
  }
  const same = (a, b) => a && b && a.term_months === b.term_months && a.lines[0].price === b.lines[0].price && a.lines[0].quantity === b.lines[0].quantity && a.conditions.map((c) => c.id).sort().join() === b.conditions.map((c) => c.id).sort().join();
  /** One message in one negotiation. False when a script has nothing more to say there. */
  function advance(s, step) {
    const seen = s.id && lock.ai.read(s.id);
    if (!seen?.ok || seen.result !== "open" || seen.note) return false;
    const ours = seen.turn === "us", me = ours ? us : s.them;
    if (lock.session(s.id).state.seq > 40) return false;
    if (!ours && same(lastOf(seen.messages, "us"), lastOf(seen.messages, "them"))) {
      if (person.view().filter((x) => x.held).length >= MOST_WAITING && s !== quick) return false;
      carry(must(s.them.approve(s.id, 3 * 24 * 60), "approve"), us, s.them);
    } else {
      const ask = nextOffer(s, ours, step), before = lastOf(seen.messages, seen.turn);
      if (before && ask.lines[0].price === before.lines[0].price && ask.lines[0].price !== lastOf(seen.messages, ours ? "them" : "us")?.lines[0].price) return false;
      const r = me.lock.ai.offer(s.id, ask);
      if (!r.ok) return false;
      carry(r, ours ? s.them : us, me);
    }
    changed();
    return true;
  }
  function play() {
    if (quick && !advance(quick, 0.028)) quick = null;
    else if (!quick) for (let k = 0; k < stories.length; k++) { at = (at + 37) % stories.length; if (advance(stories[at], 0.012)) break; }
    timer = setTimeout(play, quick ? Math.min(900, pace) : pace);
  }

  // ---- The person ----

  const person = {
    ...lock.person,
    view: () => lock.person.view().map((s) => ({ ...s, problem: null, checking: false })),
    open(text, peer) {
      const s = byDomain.get(peer), r = lock.person.open(text);
      if (!s || !r.ok) return r.ok ? no("nobody answers at that name") : r;
      s.id = carry(r, s.them, us).id;
      quick = s;
      service.offered = null;
      changed();
      return r;
    },
    ...Object.fromEntries(["resume", "goOn", "withdraw", "invite", "limits"].map((name) => [name, (...a) => { const r = lock.person[name](...a); changed(); return r; }])),
    close(id) { const r = lock.person.close(id), s = stories.find((x) => x.id === id); if (r.ok) { carry(r, s.them, us); changed(); } return r; },
  };
  const service = { person, news, lock, published: { ok: true }, offered: { from: fresh.domain, name: fresh.name, invite: fresh.them.lock.person.invite(us.domain).text } };
  const home = { domain: us.domain, policy: us.policy };
  const calls = {
    start: () => ({ ok: true, company: "Northwind", domain: us.domain, passkeys: ["practice"], sample: true }),
    ...personCalls({ service, home, version: () => version, more: () => ({ people: [], ai: new Date().toISOString() }) }),
    approve({ session, want }) {
      const s = stories.find((x) => x.id === session);
      if (!s || !want) return no("no such session");
      const r = lock.person.approve(session, want, us.sign(challengeFor(want)));
      if (r.ok) { carry(r, s.them, us); changed(); }
      return r;
    },
    "limits-ask": ({ limits }) => { const r = newLimits(limits); return r.ok ? { ok: true, challenge: "" } : r; },
    "limits-set": ({ limits }) => { const r = newLimits(limits); if (!r.ok) return r; home.policy = r.limits; return person.limits(r.limits, "practice"); },
  };
  const door = await serve({ port, host: "127.0.0.1", name: "demo", alsoSix: true }, async (req, res) => {
    const origin = `http://localhost:${door.port}`;
    if (req.headers.host !== origin.slice(7)) return answerJson(res, 403, no("open this as localhost"));
    if (sendPage(req, res)) return;
    const name = req.url.replace(/^\/api\//, "");
    if (req.method !== "POST" || !req.url.startsWith("/api/") || !Object.hasOwn(calls, name) || req.headers.origin !== origin) return answerJson(res, 404, no("nothing here"));
    let asks;
    try { asks = JSON.parse(await readRequest(req, 64 * 1024)); } catch { asks = null; }
    if (asks === null || typeof asks !== "object") return answerJson(res, 400, no("send one JSON object"));
    return answerJson(res, 200, await calls[name](asks));
  });
  timer = setTimeout(play, pace);
  return {
    url: `http://localhost:${door.port}`, calls, stories,
    async stop() { clearTimeout(timer); news.emit("change", null); await door.close(); },
  };
}
