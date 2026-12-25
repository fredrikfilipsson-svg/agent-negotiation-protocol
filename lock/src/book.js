// The file a company publishes on its own domain: its signing keys, the passkeys of its approvers, its address.
import { canonB64, cleanText, hasNames, isDomain, isObject, own, passkeyKey, publicKey, sha, strictBytes, time, VERSION } from "./wire.js";

export const BOOK_PATH = "/.well-known/negotiation-lock.json";
const MAX_ENTRIES = 50;
const isTime = (s) => !Number.isNaN(time(s));
const withStopped = (v, names) => hasNames(v, names) || (hasNames(v, [...names, "stopped"]) && isTime(v.stopped));
const isId = (s) => /^[a-z0-9-]{1,40}$/.test(s);

const isKey = (k) => withStopped(k, ["alg", "x", "from", "until"]) && k.alg === "Ed25519" && publicKey(k.x) !== null && isTime(k.from) && isTime(k.until);

function isApprover(a) {
  if (!withStopped(a, ["jwk", "rpId", "origin"])) return false;
  if (typeof a.origin !== "string" || !/^https?:\/\/[a-z0-9.-]{1,253}(:\d{1,5})?$/.test(a.origin)) return false;
  const host = a.origin.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
  if (a.origin.startsWith("http:") && host !== "localhost") return false;
  return typeof a.rpId === "string" && (a.rpId === host || (isDomain(a.rpId) && host.endsWith("." + a.rpId))) && passkeyKey(a.jwk) !== null;
}

function isEndpoint(s, domain) {
  if (s === "") return true; // this company only fetches; it has no address of its own
  if (typeof s !== "string" || !/^https?:\/\/[a-z0-9.-]{4,253}(:\d{1,5})?(\/[A-Za-z0-9._~-]+)*$/.test(s)) return false;
  const host = s.replace(/^https?:\/\//, "").replace(/[:/].*$/, "");
  return isDomain(host) && (s.startsWith("https:") || isPractice(domain));
}

/** Practice companies end in .localhost, so a practice deal can never be taken for a real one. */
export const isPractice = (domain) => domain.endsWith(".localhost");

/** @returns {{ text: string, hash: string, endpoint: string, keys: object, approvers: object } | null} */
export function readBook(text, domain) {
  let b;
  try { b = strictBytes(Buffer.from(text, "utf8")); } catch { return null; }
  if (!hasNames(b, ["version", "company", "endpoint", "keys", "approvers"])) return null;
  if (b.version !== VERSION || b.company !== domain || !isEndpoint(b.endpoint, domain)) return null;
  for (const [list, good] of [[b.keys, isKey], [b.approvers, isApprover]]) {
    if (!isObject(list)) return null;
    const entries = Object.entries(list);
    if (entries.length > MAX_ENTRIES || !entries.every(([id, v]) => isId(id) && good(v))) return null;
  }
  return { text, hash: sha(text), endpoint: b.endpoint, keys: b.keys, approvers: b.approvers };
}

const same = (a, b) => JSON.stringify(Object.entries({ ...a, stopped: "" }).sort()) === JSON.stringify(Object.entries({ ...b, stopped: "" }).sort());
const flat = (v) => ({ ...v, ...(v.jwk ? { jwk: JSON.stringify(Object.entries(v.jwk).sort()) } : {}) });

/**
 * What counts in a session: only what was listed when it began, and only while the company still lists it unchanged.
 * A key or person added later has no say in it; one stopped later loses it.
 */
export function inForce(pinned, current) {
  const keep = (list) => Object.fromEntries(Object.entries(pinned[list]).flatMap(([id, entry]) => {
    const today = own(current?.[list], id);
    if (!today || !same(flat(entry), flat(today))) return [];
    return [[id, today.stopped ? { ...entry, stopped: today.stopped } : entry]];
  }));
  return { keys: keep("keys"), approvers: keep("approvers") };
}

// ---- Invitations: one code, for one company, used once ----

const INVITE = "lock-invite.";
export const writeInvite = ({ from, to, code, until }) => INVITE + Buffer.from(JSON.stringify({ from, to, code, until })).toString("base64url");
export function readInvite(text) {
  const bytes = typeof text === "string" && text.trim().startsWith(INVITE) ? canonB64(text.trim().slice(INVITE.length)) : null;
  if (!bytes || bytes.length > 2000) return null;
  try {
    const v = strictBytes(bytes);
    const good = hasNames(v, ["from", "to", "code", "until"]) && isDomain(v.from) && isDomain(v.to) && canonB64(v.code)?.length === 32 && isTime(v.until);
    return good ? v : null;
  } catch { return null; }
}
export const isCompanyName = (s) => cleanText(s, 160) && !s.includes("\n");
