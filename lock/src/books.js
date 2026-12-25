// Fetching other companies' key files, and posting to their address. The only part that reaches out to the network.
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { BOOK_PATH, isPractice, readBook } from "./book.js";
import { isDomain } from "./wire.js";

const TIMEOUT = 10_000;
const FRESH_FOR = 5 * 60_000;

// Addresses that are not on the open internet. A company's name must never lead the lock to its own network.
const PRIVATE = new BlockList();
for (const range of ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3"]) {
  const [net, bits] = range.split("/");
  PRIVATE.addSubnet(net, Number(bits), "ipv4");
}
const GLOBAL_6 = new BlockList();
GLOBAL_6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) PRIVATE.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, "ipv4");
  return family === 6 && GLOBAL_6.check(address, "ipv6") && !PRIVATE.check(address, "ipv6");
}

/** Checked at the moment of connecting, on the very address used, so a name cannot change its answer in between. */
function publicLookup(host, options, done) {
  dnsLookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.length || !found.every((a) => isPublicAddress(a.address))) return done(new Error("that name does not lead to the open internet"));
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
}

/** One request: no redirects, no cookies, a size and a time it may not pass. */
function request(url, { method = "GET", body, type, most = 64 * 1024, practice = null }) {
  const target = new URL(url);
  if (!practice && (target.protocol !== "https:" || !isDomain(target.hostname))) return Promise.reject(new Error("only https to a company's own name"));
  const options = {
    method, timeout: TIMEOUT, agent: false,
    headers: { accept: "application/json", "user-agent": "negotiation-lock", ...(practice ? { host: target.host } : {}), ...(body ? { "content-type": type, "content-length": Buffer.byteLength(body) } : {}) },
    ...(practice ? { hostname: "127.0.0.1", port: practice, setHost: false } : { lookup: publicLookup, minVersion: "TLSv1.3" }),
  };
  return new Promise((done, fail) => {
    const req = (practice ? http : https).request(target, options, (res) => {
      const parts = [];
      let size = 0;
      res.on("data", (part) => { size += part.length; if (size > most) req.destroy(new Error("the answer is too large")); else parts.push(part); });
      res.on("end", () => done({ status: res.statusCode, text: Buffer.concat(parts).toString("utf8") }));
      res.on("error", fail);
    });
    const end = setTimeout(() => req.destroy(new Error("no answer in time")), TIMEOUT); // the whole exchange, not only silence
    req.on("close", () => clearTimeout(end));
    req.on("timeout", () => req.destroy(new Error("no answer in time")));
    req.on("error", fail);
    req.end(body);
  });
}

/**
 * Remembers each company's file as last read. `own` gives our own from disk. In practice, `ports` leads names ending
 * in .localhost to programs on this computer; real names never do.
 */
export function createBooks({ domain, own, ports = {}, clock = Date.now }) {
  const known = new Map(), asking = new Map();
  const portOf = (d) => (isPractice(d) ? ports[d] : null);
  const reachable = (d) => isPractice(d) === isPractice(domain) && (!isPractice(d) || Boolean(ports[d]));

  async function fetchBook(d) {
    if (!reachable(d)) throw new Error(`${d} cannot be reached from here`);
    const url = isPractice(d) ? `http://${d}${BOOK_PATH}` : `https://${d}${BOOK_PATH}`;
    const { status, text } = await request(url, { practice: portOf(d) });
    const book = status === 200 ? readBook(text, d) : null;
    if (!book) throw new Error(`${d} shows no valid key file at ${BOOK_PATH}`);
    return book;
  }
  return {
    get: (d) => (d === domain ? own() : known.get(d)?.book ?? null),
    /** Reads it again when the last reading is older than `age`. When it cannot be read, nothing is known. */
    async refresh(d, age = FRESH_FOR) {
      if (d === domain) return;
      if (known.has(d) && clock() - known.get(d).at < age) return;
      if (!asking.has(d)) {
        asking.set(d, fetchBook(d).then(
          (book) => { known.set(d, { book, at: clock() }); },
          (error) => { known.delete(d); throw error; },
        ).finally(() => asking.delete(d)));
      }
      await asking.get(d);
    },
    fetchBook,
    async post(d, body, type = "application/jose") {
      const { endpoint } = known.get(d)?.book ?? {};
      if (!endpoint) throw new Error("they have no address; they will fetch it");
      const { status, text } = await request(endpoint, { method: "POST", body, type, most: 16 * 1024 * 1024, practice: portOf(d) });
      try { return JSON.parse(text); } catch { throw new Error(`they answered with status ${status}`); }
    },
  };
}
