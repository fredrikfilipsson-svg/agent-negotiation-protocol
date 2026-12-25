// Tries every order of messages two sides and a hostile network can make, up to a length, and checks the promises.
const { start, step, outcome, restore } = await import(process.env.MACHINE ?? "../src/machine.js");
const LEN = Number(process.argv[2] ?? 8), TIME = 2;
// "honest": both sides follow the rules. "cheat": the joiner signs whatever it likes. "restore": a side may wake up from an old backup.
const MODE = process.argv[3] ?? "honest";
const OFFERS = 2; // two different sets of terms are enough to mix up
let states = 0, moves = 0, deals = 0, unknowns = 0;
const seen = new Set(), found = [];

// A world: both sides, what each person has approved, every message ever sent (the network may drop, repeat, reorder, hold).
const key = (w) => JSON.stringify([w.a, w.b, [...w.sent].sort(), w.pa, w.pb, w.t, w.late, w.fork, w.old]);
const chain = new Map(); // message -> its content, for reading a world back
function options(s, me) {
  if (s.turn !== me) return [];
  const out = []; const base = { seq: s.seq, prev: s.head };
  const add = (m) => { const c = JSON.stringify([me, m]); let n = chain.get(c); if (!n) { n = "m" + chain.size; chain.set(c, n); } out.push({ ...m, name: n, by: me }); };
  if (s.phase === "new" && me === "opener") add({ ...base, type: "open" });
  if (s.phase === "opened") { add({ ...base, type: "join" }); add({ ...base, type: "close" }); }
  if (s.phase === "talk" || s.phase === "half") {
    for (let i = 0; i < OFFERS; i++) add({ ...base, type: "offer", terms: i, expires: TIME - 1 });
    add({ ...base, type: "say" }); add({ ...base, type: "close" });
    if (s.offer && (s.phase === "half" || s.offer.by !== me)) add({ ...base, type: "approve", offer: s.offer.name, until: TIME - 1 });
  }
  if (s.phase === "owes_receipt") add({ ...base, type: "receipt", deal: s.deal });
  return out;
}
function check(w, path) {
  const say = (x) => (x.phase === "half" && w.t > x.approved.until ? "no deal" : outcome(x)); // its approval ran out: its people are told no
  const [oa, ob] = [say(w.a), say(w.b)];
  if (MODE === "cheat") {
    if (oa === "deal") { deals++; const o = w.a.approved.offer;
      if (!w.pa.includes(o)) return void found.push({ why: "a deal its own person never approved", path });
      if (!w.a.deal || !w.sent.some((n) => msgs.get(n).by === "joiner" && msgs.get(n).type === "approve" && msgs.get(n).offer === o)) return void found.push({ why: "a deal the other side never signed", path }); }
    if (w.late) found.push({ why: "a deal made after its approval ran out", path });
    if (oa === "unknown") unknowns++;
    return;
  }
  if (w.late) found.push({ why: "a deal made after its approval ran out", path });
  if (w.fork) found.push({ why: "one side signed two different messages for the same place", path });
  const bad = (why) => { found.push({ why, path }); };
  if (oa === "deal") { deals++; if (!w.pa.includes(w.a.approved.offer)) bad("a deal its own person never approved (a)"); if (!w.pb.includes(w.a.approved.offer)) bad("a deal the other person never approved (a)"); }
  if (ob === "deal") { deals++; if (!w.pb.includes(w.b.approved.offer)) bad("a deal its own person never approved (b)"); if (!w.pa.includes(w.b.approved.offer)) bad("a deal the other person never approved (b)"); }
  if (oa === "deal" && ob === "deal" && w.a.approved.offer !== w.b.approved.offer) bad("two different deals");
  if ((oa === "deal" && ob === "no deal") || (ob === "deal" && oa === "no deal")) bad("one says deal, the other says no deal");
  if (w.a.seq === w.b.seq && w.a.head !== w.b.head && w.b.phase !== "restored") bad("two different records");
  if (oa === "unknown" || ob === "unknown") unknowns++;
}
const place = (n) => { const m = msgs.get(n); return `${m.by}:${m.seq}:${m.prev}`; };
const late = (before, after, t) => outcome(before) !== "deal" && outcome(after) === "deal" && after.phase === "owes_receipt" && t > after.approved.until;
function cheats(w) { // the joiner signs any message with any content it has seen
  const names = ["", ...w.sent], offers = w.sent.filter((n) => msgs.get(n).type === "offer"), out = [];
  const add = (m) => { const c = JSON.stringify(["joiner", m]); let n = chain.get(c); if (!n) { n = "m" + chain.size; chain.set(c, n); } out.push({ ...m, name: n, by: "joiner" }); };
  for (const prev of names) for (let seq = 0; seq <= w.a.seq; seq++) {
    for (const type of ["open", "join", "say", "close"]) add({ type, seq, prev });
    add({ type: "offer", seq, prev, terms: 0, expires: 9 });
    for (const offer of offers) for (const until of [0, 9]) add({ type: "approve", seq, prev, offer, until });
    for (const deal of names) add({ type: "receipt", seq, prev, deal });
  }
  return out;
}
const queue = [{ w: { a: start("opener"), b: start("joiner"), sent: [], pa: [], pb: [], t: 0 }, path: [] }];
const msgs = new Map();
for (let i = 0; i < queue.length && !found.length; i++) {
  const { w, path } = queue[i]; queue[i] = null; const k = key(w); if (seen.has(k)) continue; seen.add(k); states++; check(w, path);
  const push = (nw, p) => { moves++; queue.push({ w: nw, path: [...path, p] }); };
  // time may pass at any point
  if (w.t < TIME) push({ ...w, t: w.t + 1 }, "time passes");
  if (w.sent.length < LEN) for (const [me, who, p] of [["opener", "a", "pa"], ["joiner", "b", "pb"]]) if (!(MODE === "cheat" && who === "b")) for (const m of options(w[who], me)) {
    const r = step(w[who], me, m, w.t); if (!r.ok) continue; msgs.set(m.name, m);
    push({ ...w, [who]: r.state, fork: w.fork || w.sent.some((n) => n !== m.name && msgs.get(n) && place(n) === `${me}:${m.seq}:${m.prev}`), late: w.late || late(w[who], r.state, w.t), sent: w.sent.includes(m.name) ? w.sent : [...w.sent, m.name], [p]: m.type === "approve" ? [...w[p], m.offer] : w[p] }, `${me} ${m.type}`);
  }
  if (MODE === "cheat" && w.sent.length < LEN) for (const m of cheats(w)) if (!w.sent.includes(m.name)) { msgs.set(m.name, m); const r = step(w.a, "joiner", m, w.t); if (r.ok) push({ ...w, a: r.state, sent: [...w.sent, m.name], late: w.late || late(w.a, r.state, w.t) }, `cheat ${m.type}`); else moves++; }
  if (MODE === "restore" && !w.old && w.b.seq > 0) push({ ...w, old: w.b }, "joiner makes a backup");
  if (MODE === "restore" && w.old && w.old !== "used" && w.old.seq < w.b.seq) push({ ...w, b: restore(w.old), old: "used" }, "joiner wakes up from the backup");
  // the network delivers any message ever sent, to either side, in any order, as often as it likes; not delivering is also a choice
  for (const n of w.sent) for (const [me, who] of [["opener", "a"], ["joiner", "b"]]) {
    const m = msgs.get(n); if (m.by === me) continue; if (MODE === "cheat" && who === "b") continue; const r = step(w[who], m.by, m, w.t);
    if (r.ok) push({ ...w, [who]: r.state, late: w.late || late(w[who], r.state, w.t) }, `${me} gets ${m.type}`);
  }
}
console.log(JSON.stringify({ mode: MODE, longest: LEN, situations: states, moves, deals, unknowns, broken: found.length, first: found[0] }, null, 1));
process.exit(found.length ? 1 : 0);
