// The window for a person, on this computer only. Every approval takes a fresh touch of the passkey.
import { createHash, createPublicKey, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { answerJson, limiter, readRequest, serve } from "./http.js";
import { newLimits, personCalls } from "./person-calls.js";
import { canonB64, checkPasskey, cleanText, no, own, sha, VERSION } from "./wire.js";

const UI = new URL("../ui/", import.meta.url);
const KINDS = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml", woff2: "font/woff2" };
/** Every file the window is made of, listed once at the start: an address is looked up here and never turned into a path. */
const PAGES = Object.fromEntries(["", "logos/"].flatMap((folder) => readdirSync(new URL(folder, UI), { withFileTypes: true }).flatMap((f) => {
  const kind = KINDS[f.name.split(".").at(-1)];
  return f.isFile() && kind ? [[f.name === "window.html" ? "/" : `/${folder}${f.name}`, { file: new URL(folder + f.name, UI), kind }]] : [];
})));
export const PAGE_RULES = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cross-origin-opener-policy": "same-origin", "cache-control": "no-store",
};
/** Answers when a page or picture of the window was asked for. */
export function sendPage(req, res) {
  if (req.method !== "GET" || !Object.hasOwn(PAGES, req.url)) return false;
  const { file, kind } = PAGES[req.url];
  res.writeHead(200, { ...PAGE_RULES, "content-type": kind, ...(/^(image|font)/.test(kind) ? { "cache-control": "private, max-age=3600" } : {}) });
  res.end(readFileSync(file));
  return true;
}
const WINDOW_OPEN = 12 * 3_600_000, CODE_LASTS = 10 * 60_000;
const same = (a, b) => timingSafeEqual(createHash("sha256").update(String(a)).digest(), createHash("sha256").update(String(b)).digest());

export async function openWindow({ service, home, port }) {
  const { person, news } = service;
  const origin = () => `http://localhost:${door.port}`;
  const passes = new Map(); // token -> until. Kept by the page in its own storage: a cookie would reach every port.
  const asked = new Map(); // challenge -> { until, about }, for signing in, a new passkey and new limits; each is good once
  let version = 1, code = null;
  news.on("change", () => { version++; });
  const newCode = () => { code = { value: randomBytes(5).toString("hex"), until: Date.now() + CODE_LASTS }; return code.value; };
  const challenge = (what) => { const c = sha(`${what}\n${VERSION}\n${randomBytes(32).toString("base64url")}`); asked.set(c, { until: Date.now() + 5 * 60_000, what }); return c; };
  const answered = (c, what) => { const a = asked.get(c); asked.delete(c); return a?.what === what && a.until > Date.now(); };
  const about = (limits) => `limits ${sha(JSON.stringify(limits))}`; // the touch counts for exactly these
  const pass = () => { const t = randomBytes(32).toString("base64url"); passes.set(t, Date.now() + WINDOW_OPEN); return t; };
  const inUse = () => Object.entries(home.passkeys()).filter(([id]) => { const a = own(home.book().approvers, id); return a && !a.stopped; });
  const spendCode = (given) => { const good = code && Date.now() < code.until && same(given, code.value); if (good) code = null; return good; };

  /** The page sends the passkey's own id; ours is the one in the key file. */
  const signed = (a) => {
    const id = inUse().find(([, p]) => p.credential === a?.credential)?.[0];
    return id ? { key: id, auth: a.auth, client: a.client, sig: a.sig } : null;
  };

  const outside = {
    start: () => ({ ok: true, company: home.company, domain: home.domain, version: VERSION, passkeys: inUse().map(([, p]) => p.credential) }),
    "login-ask": () => ({ ok: true, challenge: challenge("login") }),
    login: ({ challenge: c, answer }) => {
      const s = signed(answer);
      if (!s || !answered(c, "login") || !checkPasskey(s, home.book().approvers[s.key], c).ok) return no("that passkey was not accepted");
      return { ok: true, pass: pass() };
    },
    // The first passkey needs the code from the terminal. A further one needs the code and someone already inside.
    "passkey-ask": ({ code: given, pass: p }) => {
      if (inUse().length && !(passes.get(p) > Date.now())) return no("sign in first");
      if (!spendCode(given)) return no("that code is wrong or has ended; the lock's terminal shows a new one when it starts");
      return { ok: true, challenge: challenge("new passkey") };
    },
    "passkey-new": ({ challenge: c, client, auth, key, credential, label }) => {
      if (!answered(c, "new passkey")) return no("too late, start again");
      const text = canonB64(client)?.toString("latin1") ?? "", start = `{"type":"webauthn.create","challenge":"${c}","origin":"${origin()}"`;
      const about = canonB64(auth);
      if (!text.startsWith(start) || !/^(}|,"crossOrigin":false[,}])/.test(text.slice(start.length))) return no("that passkey answered something else");
      if (!about || about.length < 37 || !about.subarray(0, 32).equals(createHash("sha256").update("localhost").digest()) || (about[32] & 0x05) !== 0x05) return no("that passkey does not check who is touching it");
      if (!canonB64(credential) || !cleanText(label, 60)) return no("give the passkey a name");
      const { kty, crv, x, y, n, e } = createPublicKey({ key: canonB64(key), format: "der", type: "spki" }).export({ format: "jwk" });
      home.addApprover({ jwk: kty === "EC" ? { kty, crv, x, y } : { kty, n, e }, rpId: "localhost", origin: origin(), credential, label });
      version++;
      return { ok: true, pass: pass() };
    },
  };
  const inside = {
    ...personCalls({ service, home, version: () => version, more: () => ({ people: inUse().map(([id, p]) => ({ id, label: p.label })) }) }),
    approve: ({ session, want, answer }) => { const s = signed(answer); return s ? person.approve(session, want, s) : no("that passkey is not on your list"); },
    "limits-ask": ({ limits }) => { const r = newLimits(limits); return r.ok ? { ok: true, challenge: challenge(about(limits)) } : r; },
    // Limits are worth as much as an approval, so they take a fresh touch over exactly the new figures.
    "limits-set": ({ limits, challenge: c, answer }) => {
      const s = signed(answer), r = newLimits(limits);
      if (!r.ok) return r;
      if (!s || !answered(c, about(limits)) || !checkPasskey(s, home.book().approvers[s.key], c).ok) return no("that passkey was not accepted");
      return person.limits(home.saveLimits(limits), s.key);
    },
  };
  const tooMany = limiter(300, 60_000);

  const door = await serve({ port, host: "127.0.0.1", name: "window", alsoSix: true }, async (req, res) => {
    // Another web page may point a name at this computer; the lock answers to its own name only.
    if (req.headers.host !== `localhost:${door.port}`) return answerJson(res, 403, no("open this as localhost"));
    if (sendPage(req, res)) return;
    const name = req.url.replace(/^\/api\//, "");
    if (req.method !== "POST" || !req.url.startsWith("/api/")) return answerJson(res, 404, no("nothing here"));
    if (req.headers.origin !== origin() || req.headers["content-type"] !== "application/json") return answerJson(res, 403, no("only the lock's own page may ask"));
    if (tooMany("window")) return answerJson(res, 429, no("too many calls"));
    let asks;
    try { asks = JSON.parse(await readRequest(req, 64 * 1024)); } catch { asks = null; }
    if (asks === null || typeof asks !== "object") return answerJson(res, 400, no("send one JSON object"));
    if (Object.hasOwn(outside, name)) return answerJson(res, 200, await outside[name](asks));
    if (!(passes.get(req.headers["x-pass"]) > Date.now())) return answerJson(res, 401, no("sign in"));
    if (!Object.hasOwn(inside, name)) return answerJson(res, 404, no("nothing here"));
    return answerJson(res, 200, await inside[name](asks));
  });
  return { ...door, newCode, url: origin() };
}
