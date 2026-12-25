// Where a lock lives: one folder, readable by its owner alone. The files a person may edit say so in their name.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isCompanyName, isPractice, readBook } from "./book.js";
import { writePrivate } from "./disk.js";
import { readPolicy } from "./policy.js";
import { hasNames, iso, isDomain, strictBytes, VERSION } from "./wire.js";

const YEAR = 365 * 86_400_000;
export const files = (home) => ({
  settings: join(home, "settings.json"), limits: join(home, "limits.json"), key: join(home, "signing-key.pem"),
  book: join(home, "negotiation-lock.json"), log: join(home, "log"), ai: join(home, "ai.json"), passkeys: join(home, "passkeys.json"),
});
const pretty = (v) => `${JSON.stringify(v, null, 2)}\n`;

export const sampleLimits = (side) => ({
  side, currency: "USD", months: ["12", "36"], largest_contract: "2000000", offer_days: "14", step: "0.08", refusals: "3", ai_may_write: "yes",
  items: { "CRM-ENT": { text: "CRM Enterprise seats", unit: "seat", per: "year", quantity: ["100", "2000"], start: side === "sell" ? "1200" : "820", limit: side === "sell" ? "940" : "1010" } },
  clauses: { "price-hold": "Prices hold through the full term.", "exit-90": "The buyer may end the contract with 90 days notice at each anniversary." },
});

export function createHome(home, { domain, company, side = "buy", endpoint = "", ports = { network: 4700, ai: 4701, window: 4702 }, peers = {}, limits = sampleLimits(side), now = Date.now() }) {
  const f = files(home);
  if (existsSync(f.settings)) throw new Error(`There is already a lock in ${home}.`);
  if (!isDomain(domain)) throw new Error("--domain must be your company's web domain, such as example.com");
  if (!isCompanyName(company)) throw new Error("--company must be your company's name as others should see it");
  readPolicy(limits);
  const pair = generateKeyPairSync("ed25519");
  const x = pair.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64url");
  const book = { version: VERSION, company: domain, endpoint, keys: { [`k-${iso(now).slice(0, 10)}`]: { alg: "Ed25519", x, from: iso(now - 3_600_000), until: iso(now + YEAR) } }, approvers: {} };
  if (!readBook(pretty(book), domain)) throw new Error("--endpoint must be an https address on a public name, without a question mark");
  writePrivate(f.key, pair.privateKey.export({ format: "pem", type: "pkcs8" }));
  writePrivate(f.book, pretty(book));
  writePrivate(f.limits, pretty(limits));
  writePrivate(f.passkeys, pretty({}));
  writePrivate(f.ai, pretty({ port: ports.ai, token: randomBytes(32).toString("base64url") }));
  writePrivate(f.settings, pretty({ domain, company, ports, peers })); // last: without it there is no lock yet
  return f;
}

export function readHome(home) {
  const f = files(home);
  if (!existsSync(f.settings)) throw new Error(`No lock in ${home}. Make one with: negotiation-lock init`);
  if (process.platform !== "win32" && (statSync(f.key).mode & 0o077) !== 0) throw new Error(`Others on this computer can read ${f.key}. Close it with: chmod 600 ${f.key}`);
  const settings = JSON.parse(readFileSync(f.settings, "utf8"));
  if (!hasNames(settings, ["domain", "company", "ports", "peers"])) throw new Error(`${f.settings} is not what it should be.`);
  const { domain } = settings;
  if (Object.keys(settings.peers).length && !isPractice(domain)) throw new Error("Names on this computer are for practice locks only.");
  let limits;
  try { limits = strictBytes(readFileSync(f.limits)); } catch (e) { throw new Error(`Your limits: ${f.limits} cannot be read (${e.message}). Every figure stands in quotes.`); }
  const policy = readPolicy(limits);
  const readOwn = () => readBook(readFileSync(f.book, "utf8"), domain);
  let book = readOwn();
  if (!book) throw new Error(`${f.book} is not a valid key file.`);
  const key = createPrivateKey(readFileSync(f.key));
  const x = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("base64url");
  const kid = Object.keys(book.keys).find((id) => book.keys[id].x === x && !book.keys[id].stopped);
  if (!kid) throw new Error("Your key file does not list the signing key of this lock as in use.");
  return {
    ...settings, files: f, policy, key, kid,
    /** How an AI assistant on this computer starts the four tools. */
    assistant: { command: process.execPath, args: [fileURLToPath(new URL("./cli.js", import.meta.url)), "mcp", "--home", home] },
    ai: JSON.parse(readFileSync(f.ai, "utf8")),
    passkeys: () => JSON.parse(readFileSync(f.passkeys, "utf8")),
    book: () => book,
    /** The person changed the limits in the window. */
    saveLimits(next) { this.policy = readPolicy(next); writePrivate(f.limits, pretty(next)); return this.policy; },
    /** A new approver: into the published file, and the passkey's own id into ours. */
    addApprover({ jwk, rpId, origin, credential, label }) {
      const passkeys = JSON.parse(readFileSync(f.passkeys, "utf8"));
      const next = JSON.parse(book.text);
      const id = `p${Object.keys(next.approvers).length + 1}`;
      next.approvers[id] = { jwk, rpId, origin };
      if (!readBook(pretty(next), domain)) throw new Error("that passkey cannot be used");
      writePrivate(f.passkeys, pretty({ ...passkeys, [id]: { credential, label } }));
      writePrivate(f.book, pretty(next));
      book = readOwn();
      return id;
    },
  };
}
