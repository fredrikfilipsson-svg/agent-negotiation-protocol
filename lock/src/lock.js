// The lock: it alone holds the signing key and the limits. The AI asks, a person approves, the lock decides what is
// signed. No network and no files here: `store.append` keeps an entry, `books(domain)` gives a company's file as last read.
import { randomBytes } from "node:crypto";
import { inForce, readBook, readInvite, writeInvite } from "./book.js";
import { ENDED, facts, other, outcome, restore, start, step } from "./machine.js";
import { forTheAi, pastLimits, tooFast } from "./policy.js";
import { readRecord } from "./record.js";
import { bodyOf, challengeFor, checkPerson, cleanText, iso, nameOf, no, own, peek, seal, sha, time, units, unseal } from "./wire.js";

const SKEW = 60_000;
const OPEN_WITHIN = 5 * 60_000;
const MAX_MESSAGES = 200;
const MAX_OPEN_SESSIONS = 200;
const REFUSED = no("refused");
const WAITING = no("waiting for a person");
const isCount = (s) => typeof s === "string" && /^([1-9]|[1-9]\d|1[01]\d|120)$/.test(s); // 1 to 120
const random = () => randomBytes(32).toString("base64url");

export function createLock({ domain, company, kid, key, policy, books, clock = Date.now, store }) {
  const sessions = new Map(); // id -> session
  const invites = new Map(); // code -> { from, to, until, used }
  const refusals = new Map(); // other company -> how many offers were refused since a person last looked
  const now = () => Math.floor(clock() / 1000) * 1000;

  // ---- Everything this lock knows is the sum of its entries. Running and waking up use the same function. ----

  const apply = {
    invite: (e) => { invites.set(e.code, { to: e.to, until: time(e.until), used: false }); },
    withdraw: (e) => { invites.delete(e.code); },
    refused: (e) => {
      refusals.set(e.peer, (refusals.get(e.peer) ?? 0) + 1);
      sessions.get(e.session)?.refused.push({ at: e.at, why: e.why, tried: e.tried ?? null });
    },
    resume: (e) => { refusals.delete(e.peer); },
    limits: () => {}, // that they changed, when and by whose passkey; the limits themselves stand in their own file
    go_on: (e) => { sessions.get(e.session).free = e.head; },
    restored: (e) => { const s = sessions.get(e.session); s.state = restore(s.state); },
    their_record: (e) => { sessions.get(e.session).theirs = e.log; },
    message(e) {
      const body = bodyOf(e.jws), name = nameOf(e.jws), ours = body.from === domain;
      if (body.type === "open") {
        sessions.set(name, {
          id: name, peer: ours ? body.to : body.from, party: ours ? null : body.data.party, state: start(ours ? "opener" : "joiner"),
          books: e.books, log: [], names: new Set(), offers: new Map(), last: Object.create(null), refused: [], free: null, theirs: null,
        });
        if (!ours) invites.get(body.data.invite).used = true;
      }
      const s = sessions.get(body.type === "open" ? name : body.session);
      const r = step(s.state, ours ? s.state.role : other(s.state.role), facts(body, name), time(e.at));
      if (!r.ok) throw new Error(`The log does not add up: ${r.why}`);
      s.state = r.state;
      s.log.push(e.jws);
      s.names.add(name);
      if (body.type === "join" && !ours) s.party = body.data.party;
      if (body.type === "offer") s.offers.set(name, { by: body.from, terms: body.data.terms });
      if (body.type === "offer" && ours) for (const line of body.data.terms.lines) s.last[line.sku] = line.price;
    },
  };
  // On disk first. What could not be kept never happened and is never sent.
  const keep = (entry) => {
    const e = { at: iso(now()), ...entry };
    store.append(e);
    apply[e.kind](e);
  };

  // ---- Signing and checking ----

  const pinned = (s, d) => readBook(s.books[d], d);
  /** The keys and people that count for `d` in this session right now. */
  const listed = (s, d) => inForce(pinned(s, d), books(d));

  function send(s, type, data) {
    if (s.state.seq >= MAX_MESSAGES) return no("too long");
    const t = now(); // one reading of the clock for the check and for the disk
    const body = { type, session: s.id, seq: String(s.state.seq), prev: s.state.head, from: domain, to: s.peer, at: iso(t), data };
    const jws = seal(body, { kid, key });
    const r = step(s.state, s.state.role, facts(body, nameOf(jws)), t);
    if (!r.ok) return r;
    // Never sign what the other side would refuse.
    const read = unseal(jws, { me: s.peer, keysOf: () => listed(s, domain).keys, now: t });
    if (!read.ok) return read;
    keep({ kind: "message", at: iso(t), jws, ...(type === "open" ? { books: s.books } : {}) });
    return { ok: true, jws, id: type === "open" ? nameOf(jws) : s.id };
  }

  const openSessions = () => [...sessions.values()].filter((s) => !ENDED.includes(s.state.phase)).length;
  const bothBooks = (peer) => {
    const mine = books(domain), theirs = books(peer);
    return mine && theirs ? { [domain]: mine.text, [peer]: theirs.text } : null;
  };

  // ---- What the AI may call: offer, say, close, read. Nothing else. ----

  const stopped = (peer) => (refusals.get(peer) ?? 0) >= Number(policy.refusals);
  /** The other side has approved and is waiting: only our person may answer that. */
  const held = (s) => s.state.phase === "half" && s.free !== s.state.head;
  const waits = (s) => stopped(s.peer) || held(s);

  /** The AI names items, quantities and prices. The wording comes from the company's own list. */
  function build(ask) {
    const lines = [];
    if (!Array.isArray(ask?.lines) || !ask.lines.length) return no("lines: give at least one line with sku, quantity and price");
    for (const l of ask.lines) {
      const item = own(policy.items, l?.sku);
      if (!item) return no("sku: use one from your list of items");
      if (!units(l.quantity)) return no('quantity: write it as text, such as "500"');
      if (units(l.price) === null) return no('price: write it as text with at most four decimals, such as "1200.50"');
      lines.push({ sku: l.sku, text: item.text, quantity: l.quantity, unit: item.unit, price: l.price, per: item.per });
    }
    if (!isCount(ask.term_months)) return no('term_months: write it as text, such as "24"');
    const days = ask.days_open ?? policy.offer_days;
    if (!isCount(days)) return no('days_open: write it as text, such as "7"');
    const conditions = [];
    if (ask.clauses !== undefined && !Array.isArray(ask.clauses)) return no("clauses: give a list of ids");
    for (const id of ask.clauses ?? []) {
      const text = own(policy.clauses, id);
      if (text === undefined) return no("clauses: use ids from your list of clauses");
      conditions.push({ id, hash: sha(text) });
    }
    return { ok: true, terms: { currency: policy.currency, term_months: ask.term_months, lines, conditions, expires: iso(now() + Number(days) * 86_400_000) } };
  }

  function describe(s, jws) {
    const b = bodyOf(jws);
    const said = { number: Number(b.seq), type: b.type, from: b.from === domain ? "us" : "them", at: b.at };
    if (b.type === "offer") return { ...said, terms: b.data.terms };
    if (b.type === "say") return b.from === domain ? { ...said, text: b.data.text } : { ...said, untrusted_text: b.data.text };
    if (b.type === "close") return { ...said, reason: b.data.reason };
    return said;
  }
  const status = (s) => ({
    session: s.id, with: s.peer, result: resultOf(s),
    turn: ENDED.includes(s.state.phase) ? "over" : s.state.turn === s.state.role ? "us" : "them",
    ...(waits(s) && !ENDED.includes(s.state.phase) ? { note: "waiting for a person" } : {}),
  });

  const ai = {
    offer(id, ask) {
      const s = sessions.get(id);
      if (!s) return no("no such session");
      if (waits(s)) return WAITING;
      if (ENDED.includes(s.state.phase)) return no("this negotiation is over");
      if (s.state.turn !== s.state.role || !["talk", "half"].includes(s.state.phase)) return no("not your turn");
      const built = build(ask);
      if (!built.ok) return built;
      const why = pastLimits(policy, built.terms) ?? tooFast(policy, built.terms, s.last, now());
      if (why) {
        keep({ kind: "refused", session: id, peer: s.peer, why, tried: built.terms });
        return stopped(s.peer) ? WAITING : REFUSED;
      }
      return send(s, "offer", { terms: built.terms });
    },
    say(id, text) {
      const s = sessions.get(id);
      if (!s) return no("no such session");
      if (waits(s)) return WAITING;
      if (policy.ai_may_write !== "yes") return no("this company lets you send figures only");
      // Odd spaces are common in what a model writes; anything else that cannot be shown plainly is refused.
      const plain = typeof text === "string" ? text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\t\p{Zs}]/gu, (c) => (c === "\u3000" ? c : " ")) : "";
      if (!cleanText(plain, 4000)) return no("text: 1 to 4000 plain characters, without emoji joiners or invisible characters");
      return send(s, "say", { text: plain });
    },
    close(id, reason = "no_deal") {
      const s = sessions.get(id);
      if (!s) return no("no such session");
      return waits(s) ? WAITING : send(s, "close", { reason });
    },
    /** What was said, with loose text marked as the other side's words. Never a limit, never why something was refused. */
    read(id) {
      if (id === undefined) return { ok: true, your_list: forTheAi(policy), sessions: [...sessions.values()].map(status) };
      const s = sessions.get(id);
      return s ? { ok: true, ...status(s), messages: s.log.map((j) => describe(s, j)) } : no("no such session");
    },
  };

  // ---- What only a person may do, in the lock's own window ----

  const listOf = (d) => (d === domain ? books(domain)?.approvers : null) ?? {};
  const person = {
    invite(to, days = 7) {
      const e = { kind: "invite", to, code: random(), until: iso(now() + days * 86_400_000) };
      keep(e);
      return { ok: true, code: e.code, text: writeInvite({ from: domain, to, code: e.code, until: e.until }) };
    },
    withdraw(code) { if (invites.has(code)) keep({ kind: "withdraw", code }); return { ok: true }; },
    open(text) {
      const invite = readInvite(text);
      if (!invite) return no("this is not an invitation");
      if (invite.to !== domain) return no(`this invitation is for ${invite.to}`);
      if (now() > time(invite.until)) return no("this invitation has ended");
      if (openSessions() >= MAX_OPEN_SESSIONS) return no("too many open negotiations");
      const both = bothBooks(invite.from);
      if (!both) return no("their key file could not be read");
      const s = { id: "", peer: invite.from, state: start("opener"), books: both };
      return send(s, "open", { invite: invite.code, nonce: random(), party: company, ai: "yes", directory: books(domain).hash });
    },
    /** The terms to show, read from the signed offer itself, and what the passkey must sign. */
    ask(id, minutes = 60) {
      const s = sessions.get(id);
      const offer = s?.state.approved?.offer ?? s?.state.offer?.name;
      if (!offer || ENDED.includes(s.state.phase)) return no("no offer to approve");
      if (s.state.turn !== s.state.role) return no("it is the other side's turn");
      if (s.offers.get(offer).by === domain && s.state.phase !== "half") return no("this is our own offer; the other side answers it");
      const until = Math.min(now() + minutes * 60_000, s.state.offer.expires, s.state.approved?.until ?? Infinity);
      if (until <= now()) return no("too late: this offer has ended");
      const { terms } = s.offers.get(offer);
      const clauses = terms.conditions.map((c) => ({ id: c.id, text: sha(own(policy.clauses, c.id) ?? "") === c.hash ? policy.clauses[c.id] : null }));
      const want = { session: id, prev: s.state.head, offer, until: iso(until), from: domain };
      return { ok: true, terms, clauses, warning: pastLimits(policy, terms), want, challenge: challengeFor(want) };
    },
    approve(id, want, answer) {
      const s = sessions.get(id);
      if (!s) return no("no such session");
      if (want?.session !== id || want.prev !== s.state.head || want.from !== domain) return no("the negotiation moved on");
      const p = checkPerson(answer, want, listed(s, domain).approvers, now());
      if (!p.ok) return p;
      const { terms } = s.offers.get(want.offer) ?? {};
      // Nobody approves a clause by its number alone.
      if (terms?.conditions.some((c) => sha(own(policy.clauses, c.id) ?? "") !== c.hash)) return no("you do not hold the text of a clause in this offer");
      return send(s, "approve", { offer: want.offer, until: want.until, person: answer });
    },
    close(id, reason = "no_deal") { const s = sessions.get(id); return s ? send(s, "close", { reason }) : no("no such session"); },
    /** Lets the AI go on after the other side approved. Its next message ends that approval. */
    goOn(id) { const s = sessions.get(id); if (!s) return no("no such session"); keep({ kind: "go_on", session: id, head: s.state.head }); return { ok: true }; },
    resume(peer) { keep({ kind: "resume", peer }); return { ok: true }; },
    /** New limits, already read by readPolicy, count from the next offer on. */
    limits(next, by) { keep({ kind: "limits", by, hash: sha(JSON.stringify(next)) }); policy = next; return { ok: true }; },
    /** What the lock would say to such an offer. Nothing is sent, kept or counted. */
    test(asks) { const built = build(asks); return built.ok ? { ok: true, terms: built.terms, why: pastLimits(policy, built.terms) ?? tooFast(policy, built.terms, {}, now()) } : built; },
    approvers: () => listOf(domain),
    invites: () => [...invites].filter(([, i]) => !i.used && i.until > now()).map(([code, i]) => ({ code, to: i.to, until: iso(i.until), text: writeInvite({ from: domain, to: i.to, code, until: iso(i.until) }) })),
    view: () => [...sessions.values()].map((s) => ({ ...status(s), party: s.party, phase: s.state.phase, refused: s.refused, stopped: stopped(s.peer), held: held(s), approved: s.state.approved, messages: s.log.map((j) => ({ ...describe(s, j), signature: j.split(".")[2] })) })).reverse(),
  };

  // ---- What the network may call ----

  /** Asked before anything is looked up: is this from someone we are talking to, or hold an invitation for? */
  function expects(claim) {
    if (!claim) return no("unreadable");
    if (claim.type !== "open") return sessions.get(claim.session)?.peer === claim.from ? { ok: true } : no("no such session");
    const invite = invites.get(claim.data.invite);
    return invite && invite.to === claim.from ? { ok: true } : no("no invitation");
  }

  function receive(jws) {
    const claim = peek(jws);
    const known = expects(claim);
    if (!known.ok) return known;
    const opening = claim.type === "open", t = now();
    const s = sessions.get(opening ? nameOf(jws) : claim.session);
    const r = unseal(jws, { me: domain, keysOf: (d) => (s ? listed(s, d) : books(d))?.keys, now: t });
    // The same message again changes nothing, whatever its key is worth today.
    if (s?.names.has(nameOf(jws)) && (r.ok || r.why === "key not in force")) return { ok: true, again: true, id: s.id };
    if (!r.ok) return r;
    const { body, name } = r;
    // A later message may arrive late after a crash; its own end time decides. Only the first one must be fresh.
    const age = t - time(body.at);
    if (age < -SKEW || (opening && age > OPEN_WITHIN + SKEW)) return no("old or early");
    if ((opening || body.type === "join") && body.data.directory !== (opening ? books(body.from) : pinned(s, body.from)).hash) return no("we see another key file for that company than it does");
    if (opening) {
      const invite = invites.get(body.data.invite);
      if (invite.used || t > invite.until) return no("no invitation");
      if (openSessions() >= MAX_OPEN_SESSIONS) return no("too many open negotiations");
      const both = bothBooks(body.from);
      if (!both) return no("a key file could not be read");
      keep({ kind: "message", at: iso(t), jws, books: both });
      // The invitation was our yes to talking, so the lock answers at once.
      return { ok: true, id: name, reply: owed(name) };
    }
    if (body.type === "approve") {
      const want = { session: s.id, prev: body.prev, offer: body.data.offer, until: body.data.until, from: body.from };
      const p = checkPerson(body.data.person, want, listed(s, body.from).approvers, t);
      if (!p.ok) return p;
    }
    const next = step(s.state, other(s.state.role), facts(body, name), t);
    if (!next.ok) return next;
    keep({ kind: "message", at: iso(t), jws });
    return { ok: true, id: s.id, reply: owed(s.id) };
  }

  /**
   * Signs what the lock answers by itself, a join or a receipt, if one is due. A lock killed right after it kept the
   * other side's message still owes it: call this after a start too, but only once the other side has been asked.
   */
  function owed(id) {
    const s = sessions.get(id);
    if (s.state.turn !== s.state.role) return undefined;
    if (s.state.phase === "opened") return send(s, "join", { party: company, ai: "yes", directory: pinned(s, domain).hash }).jws;
    if (s.state.phase === "owes_receipt") return send(s, "receipt", { deal: s.state.deal }).jws;
    return undefined;
  }

  /** The message right after `jws`, when it is one the lock itself wrote in answer: a join or a receipt. */
  function answerTo(id, jws) {
    const { log } = sessions.get(id);
    const after = log[log.findIndex((j) => nameOf(j) === nameOf(jws)) + 1];
    return after && ["join", "receipt"].includes(bodyOf(after).type) && bodyOf(after).from === domain ? after : undefined;
  }

  // ---- Catching up: a signed question "I have this many, what came after?" ----

  const askSync = (id) => {
    const s = sessions.get(id);
    return seal({ session: id, have: String(s.state.phase === "restored" ? 0 : s.log.length), from: domain, to: s.peer, at: iso(now()) }, { kid, key }, "negotiation-sync+json");
  };
  function answerSync(jws) {
    const claim = peek(jws, "negotiation-sync+json");
    const s = claim && sessions.get(claim.session);
    if (!s || s.peer !== claim.from) return no("no such session");
    const r = unseal(jws, { me: domain, keysOf: (d) => listed(s, d).keys, now: now(), typ: "negotiation-sync+json" });
    if (!r.ok) return r;
    if (Math.abs(now() - time(r.body.at)) > OPEN_WITHIN) return no("old or early");
    const have = Number(r.body.have);
    // One more than ours, in their turn, is their own message still on its way. Anything beyond that holds one of ours.
    const theirTurn = s.state.turn !== s.state.role;
    if (have > s.log.length) return { ok: true, id: s.id, behind: have > s.log.length + (theirTurn ? 1 : 0), messages: [] };
    return { ok: true, id: s.id, behind: false, messages: s.log.slice(have) };
  }
  /** Their messages after ours. If one of them carries our own signature and we do not know it, our disk is an old copy. */
  function catchUp(id, messages) {
    const s = sessions.get(id);
    if (!Array.isArray(messages) || messages.length > MAX_MESSAGES + 5) return no("unreadable");
    const forgot = messages.some((j) => {
      const claim = peek(j);
      return claim?.from === domain && claim.session === id && !s.names.has(nameOf(j)) && unseal(j, { keysOf: () => pinned(s, domain).keys, now: time(claim.at) }).ok;
    });
    if (forgot && s.state.phase !== "restored") { wake(id); return { ok: true, restored: true }; }
    if (s.state.phase === "restored") {
      const r = readRecord({ log: messages, books: s.books });
      if (r.ok && nameOf(messages[0] ?? "") === id && ["deal", "no deal"].includes(r.result)) keep({ kind: "their_record", session: id, log: messages });
      return { ok: true };
    }
    const replies = [];
    for (const j of messages) {
      const r = receive(j);
      if (!r.ok) return r;
      if (r.reply) replies.push(r.reply);
    }
    return { ok: true, replies };
  }
  const wake = (id) => { for (const s of id ? [sessions.get(id)] : sessions.values()) if (!ENDED.includes(s.state.phase)) keep({ kind: "restored", session: s.id }); };

  /** A lock that woke from an old copy trusts the end the other side can prove, and otherwise says it does not know. */
  function resultOf(s) {
    if (s.theirs) return readRecord({ log: s.theirs, books: s.books }).result;
    return outcome(s.state);
  }

  return {
    domain, ai, person, expects, receive, owed, answerTo, askSync, answerSync, catchUp,
    result: (id) => resultOf(sessions.get(id)),
    peerOf: (id) => sessions.get(id)?.peer,
    session: (id) => sessions.get(id),
    sessions: () => [...sessions.keys()],
    /** Everything a stranger needs to check this negotiation without us. */
    record: (id) => { const s = sessions.get(id); return { format: "negotiation-record", log: s.theirs ?? s.log, books: s.books }; },
    wakeFromBackup: (id) => wake(id),
    /** Entries from disk, in order, before anything else is called. */
    replay: (entries) => { for (const e of entries) apply[e.kind](e); },
  };
}
