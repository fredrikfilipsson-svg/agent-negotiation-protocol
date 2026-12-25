// The order of a negotiation as one side sees it. Pure: no clock, keys or network, so every order can be tried.
//
//   open -> join -> (offer | say)* -> approve -> approve -> receipt
//                                  \-> close
//
// Each side sends only in its own turn and every message names the one before it: one record, no branches.
// An approval stands for one reply only: the next message approves the same offer or ends that approval.
import { no } from "./wire.js";

export const start = (role) => ({ role, phase: "new", turn: "opener", seq: 0, head: "", offer: null, approved: null, deal: null });
export const other = (role) => (role === "opener" ? "joiner" : "opener");
export const ENDED = ["closed", "deal", "restored"];

/** The facts of a message that the order depends on. */
export const facts = (body, name) => ({
  type: body.type, seq: Number(body.seq), prev: body.prev, name,
  offer: body.data.offer, deal: body.data.deal,
  until: body.data.until && Date.parse(body.data.until),
  expires: body.data.terms && Date.parse(body.data.terms.expires),
});

/** One message sent by `by`. `t` is when this side sent it, or received it. */
export function step(s, by, m, t) {
  if (ENDED.includes(s.phase)) return no("over");
  if (by !== s.turn) return no("not your turn");
  if (m.seq !== s.seq || m.prev !== s.head) return no("not the next message");
  const next = { ...s, seq: s.seq + 1, head: m.name, turn: other(by) };
  const go = (change) => ({ ok: true, state: { ...next, ...change } });
  const offer = { name: m.name, by, expires: m.expires };
  switch (`${s.phase}:${m.type}`) {
    case "new:open": return go({ phase: "opened" });
    case "opened:join": return go({ phase: "talk" });
    case "opened:close": case "talk:close": return go({ phase: "closed" });
    case "talk:offer": return go({ offer });
    case "talk:say": return go({});
    case "talk:approve":
      if (!s.offer || m.offer !== s.offer.name) return no("not the offer on the table");
      if (s.offer.by === by) return no("own offer");
      if (t > s.offer.expires || t > m.until) return no("too late");
      return go({ phase: "half", approved: { offer: m.offer, by, until: m.until } });
    case "half:approve":
      if (m.offer !== s.approved.offer) return no("not the offer that was approved");
      if (t > s.approved.until || t > s.offer.expires) return no("too late");
      // The last to approve does not know yet that it arrived: it waits for the receipt.
      return go({ phase: by === s.role ? "waiting" : "owes_receipt", deal: m.name });
    // Anything else than an approval ends the approval that was standing.
    case "half:offer": return go({ phase: "talk", approved: null, offer });
    case "half:say": return go({ phase: "talk", approved: null });
    case "half:close": return go({ phase: "closed", approved: null });
    case "owes_receipt:receipt": case "waiting:receipt":
      return m.deal === s.deal ? go({ phase: "deal" }) : no("receipt for something else");
    default: return no(`${m.type} cannot come now`);
  }
}

/** This side woke from an older copy of its disk and cannot know what it signed after it: it signs nothing more here. */
export const restore = (s) => (s.phase === "new" ? s : { ...s, phase: "restored" });

/** What this side may tell its people. "unknown" is a real answer: the last approval left and nothing came back. */
export function outcome(s) {
  if (s.phase === "deal" || s.phase === "owes_receipt") return "deal";
  if (s.phase === "waiting" || s.phase === "restored") return "unknown";
  return s.phase === "closed" ? "no deal" : "open";
}
