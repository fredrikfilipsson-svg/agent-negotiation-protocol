// The running lock: the core, its disk and the network together. Delivers, catches up after a restart, tries again.
import { EventEmitter } from "node:events";
import { ENDED } from "./machine.js";
import { bodyOf, nameOf, no, peek } from "./wire.js";

const FIRST_WAIT = 1000, LONGEST_WAIT = 60_000, POLL = 3000, LONGEST_POLL = 30_000;
const GIVE_UP_ENDED = 50; // tries to deliver a last word nobody waits for
const ASK_FIRST = "starting again, send it once more";
const CHECKING = no("this lock was started again and first asks the other side where it left off");

export function createService({ lock, books, kept, log = () => {} }) {
  const news = new EventEmitter().setMaxListeners(0); // "change" with a session id, for whoever is looking
  const jobs = new Map(); // session -> { delivered, tries, next, problem }
  const unsure = new Set(); // sessions from before this start, until the other side has been asked
  let timer = null, over = false;

  lock.replay(kept);
  for (const id of lock.sessions()) if (!ENDED.includes(lock.session(id).state.phase) && kept.length) unsure.add(id);

  const job = (id) => { if (!jobs.has(id)) jobs.set(id, { delivered: null, tries: 0, next: 0, problem: null }); return jobs.get(id); };
  const changed = (id) => { news.emit("change", id); soon(0); };
  const mine = (id) => { const j = lock.session(id).log.at(-1); return j && bodyOf(j).from === lock.domain ? j : null; };

  /** The other side has been asked: this lock may sign here again, first of all an answer it owed when it stopped. */
  function sure(id) { if (unsure.delete(id) && lock.owed(id)) changed(id); }

  /** A message from the network, or one brought by an answer. */
  async function take(jws) {
    const claim = peek(jws), known = lock.expects(claim);
    if (!known.ok) return known;
    if (claim.type !== "open" && unsure.has(claim.session)) {
      await sync(claim.session).catch(() => {});
      if (unsure.has(claim.session)) return no(ASK_FIRST);
    }
    // Before an approval, and at the start, the other company's file is read again; otherwise it may be 5 minutes old.
    const exact = ["open", "join", "approve"].includes(claim.type);
    try { await books.refresh(claim.from, exact ? 0 : undefined); } catch { return no("your key file could not be read"); }
    const r = lock.receive(jws);
    if (!r.ok) return r;
    if (r.again) return { ok: true, again: true, reply: lock.answerTo(r.id, jws) };
    changed(r.id);
    return { ok: true, reply: r.reply };
  }

  async function sync(id) {
    const peer = lock.peerOf(id);
    await books.refresh(peer);
    const answer = await books.post(peer, lock.askSync(id));
    // Our very first message never reached them: there is nothing to catch up on, only something to deliver.
    if (answer?.why === "no such session" && lock.session(id).state.phase === "opened") return sure(id);
    if (!answer?.ok) throw new Error(plain(answer?.why));
    await books.refresh(peer, answer.messages?.length ? 0 : undefined);
    const before = lock.session(id).log.length;
    const r = lock.catchUp(id, answer.messages);
    if (r.restored) {
      log(`The other side holds messages we signed and do not know: this disk is an older copy. ${id} is locked.`);
      changed(id);
      return sync(id); // now read how it ended
    }
    if (!r.ok) throw new Error(r.why);
    sure(id);
    if (lock.session(id).log.length !== before || lock.session(id).theirs) changed(id);
  }

  async function answerSync(jws) {
    const claim = peek(jws, "negotiation-sync+json");
    if (!claim || lock.peerOf(claim.session) !== claim.from) return no("no such session");
    try { await books.refresh(claim.from); } catch { return no("your key file could not be read"); }
    let r = lock.answerSync(jws);
    if (!r.ok) return r;
    // They have no more than we do, so nothing of ours is missing. Or they have more: then our disk is an older copy.
    if (r.behind && unsure.delete(r.id)) { lock.wakeFromBackup(r.id); changed(r.id); }
    if (unsure.has(r.id)) { sure(r.id); r = lock.answerSync(jws); } // with the answer that was owed, if there was one
    if (mine(r.id) && r.messages.includes(mine(r.id))) job(r.id).delivered = nameOf(mine(r.id));
    return { ok: true, messages: r.messages };
  }

  // ---- Delivering ----

  async function work(id) {
    const s = lock.session(id), j = job(id), last = mine(id), peer = s.peer;
    const ended = ENDED.includes(s.state.phase);
    await books.refresh(peer);
    const reachable = Boolean(books.get(peer)?.endpoint);
    if (!reachable) return Infinity; // they fetch from us
    if (unsure.has(id)) { await sync(id); return 0; }
    if (s.state.phase === "restored") { if (!s.theirs) await sync(id); return s.theirs ? Infinity : LONGEST_WAIT; }
    if (last && (j.delivered !== nameOf(last) || s.state.phase === "waiting")) {
      const answer = await books.post(peer, last);
      // They started again and cannot reach us: our question is what tells them that nothing of theirs is missing.
      if (answer?.why === ASK_FIRST && !books.get(lock.domain).endpoint) { await sync(id); return 0; }
      if (!answer?.ok) throw new Error(plain(answer?.why));
      j.delivered = nameOf(last);
      j.problem = null;
      if (answer.reply) { const r = await take(answer.reply); if (!r.ok) throw new Error(r.why); }
      return 0;
    }
    if (ended) return Infinity;
    if (last && !books.get(lock.domain).endpoint) { await sync(id); return Math.min(POLL * 1.3 ** j.tries++, LONGEST_POLL); }
    return Infinity;
  }
  async function round() {
    timer = null;
    let wait = Infinity;
    await Promise.all(lock.sessions().map(async (id) => {
      const j = job(id), length = lock.session(id).log.length;
      if (j.busy) return;
      if (length !== j.seen) { j.seen = length; j.tries = 0; j.next = 0; }
      if (Date.now() >= j.next) {
        j.busy = true;
        try {
          const pause = await work(id);
          j.next = Date.now() + pause;
          if (lock.session(id).log.length !== length) j.next = 0;
          else if (pause === 0) j.next = Date.now() + FIRST_WAIT;
        } catch (e) {
          if (j.problem !== e.message) { j.problem = e.message; log(`${lock.peerOf(id)}: ${e.message}`); news.emit("change", id); }
          const ended = ENDED.includes(lock.session(id).state.phase);
          j.next = ended && ++j.tries > GIVE_UP_ENDED ? Infinity : Date.now() + Math.min(FIRST_WAIT * 2 ** Math.min(j.tries++, 10), LONGEST_WAIT);
        } finally { j.busy = false; }
      }
      wait = Math.min(wait, j.next - Date.now());
    }));
    if (wait !== Infinity) soon(Math.max(wait, 50));
  }
  let due = Infinity;
  function soon(ms) {
    if (over || (timer && due <= Date.now() + ms)) return;
    clearTimeout(timer);
    due = Date.now() + ms;
    timer = setTimeout(() => { due = Infinity; round().catch((e) => log(e.message)); }, ms);
    timer.unref();
  }

  // ---- The same calls as the core, held back until the other side has been asked after a restart ----

  const signing = (fn) => (id, ...rest) => {
    if (unsure.has(id)) return CHECKING;
    const r = fn(id, ...rest);
    if (r.ok) changed(id);
    else if (lock.session(id)) news.emit("change", id);
    return r;
  };
  const ai = {
    offer: signing(lock.ai.offer), say: signing(lock.ai.say), close: signing(lock.ai.close),
    /** Waits up to `seconds` for something new after message `after`, so that an AI need not ask again and again. */
    async read(id, { after, seconds = 0 } = {}) {
      const seen = () => { const r = lock.ai.read(id); return !r.ok || id === undefined || after === undefined || r.turn !== "them" || (r.messages.at(-1)?.number ?? -1) > after; };
      if (seconds > 0 && !seen()) await new Promise((done) => {
        const look = () => { if (seen()) end(); };
        const end = () => { clearTimeout(limit); news.off("change", look); done(); };
        const limit = setTimeout(end, Math.min(seconds, 50) * 1000);
        news.on("change", look);
      });
      return lock.ai.read(id); // delivery trouble is for people; the AI sees whose turn it is
    },
  };
  const person = {
    ...lock.person,
    close: signing(lock.person.close), goOn: signing(lock.person.goOn),
    async open(text, peer) {
      try { await books.refresh(peer, 0); } catch (e) { return no(e.message); }
      if (!books.get(peer).endpoint) return no("they have no address to write to; ask them to open instead");
      const r = lock.person.open(text);
      if (r.ok) changed(r.id);
      return r;
    },
    async approve(id, want, answer) {
      if (unsure.has(id)) return CHECKING;
      const r = lock.person.approve(id, want, answer);
      if (r.ok) changed(id);
      return r;
    },
    limits(next, by) { const r = lock.person.limits(next, by); news.emit("change", null); return r; },
    resume(peer) { const r = lock.person.resume(peer); news.emit("change", null); return r; },
    view: () => lock.person.view().map((s) => ({ ...s, problem: job(s.session).problem, checking: unsure.has(s.session) })),
  };

  return {
    lock, books, ai, person, news, take, answerSync,
    start: () => soon(0),
    stop() { over = true; clearTimeout(timer); },
    record: lock.record,
  };
}
/** Another company's reason is shown to people and written to the screen: plain, short, one line. */
const plain = (why) => (typeof why === "string" ? `they refused it: ${why.replace(/[^\x20-\x7e]/g, "").slice(0, 120)}` : "they gave no answer that can be read");
