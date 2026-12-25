// Takes out one guard at a time. A guard that no attack misses is a guard nobody tests.
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const RULES = ["test/attacks.test.js", "test/vectors.test.js"], WINDOW = ["test/window.test.js"];
const cuts = [
  // file, what is taken out, what stands there instead
  ["policy.js", 'if (p.side === "sell" ? price < limit : price > limit) return "past the limit";', "void limit;"],
  ["policy.js", 'if (p.side === "sell" ? price < from - reach : price > from + reach) return "too large a step";', "void [price, reach];"],
  ["policy.js", 'if (quantity < units(item.quantity[0]) || quantity > units(item.quantity[1])) return "quantity";', "void quantity;"],
  ["policy.js", 'if (read.contract > units(p.largest_contract) * 10_000n) return "size of the contract";', ""],
  ["policy.js", 'if (months < Number(p.months[0]) || months > Number(p.months[1])) return "length";', "void months;"],
  ["policy.js", 'if (text === undefined || sha(text) !== c.hash) return "a clause that is not ours";', "void text;"],
  ["policy.js", "|| seen.has(line.sku)", ""],
  ["policy.js", 'if (left <= 0 || left > Number(p.offer_days) * 86_400_000) return "expiry";', "void left;"],
  ["lock.js", "(refusals.get(peer) ?? 0) >= Number(policy.refusals)", "false"],
  ["lock.js", "stopped(s.peer) || held(s)", "stopped(s.peer)"],
  ["lock.js", "invite.used || t > invite.until", "t > invite.until"],
  ["lock.js", "invite.used || t > invite.until", "invite.used"],
  ["lock.js", 'invite && invite.to === claim.from ? { ok: true } : no("no invitation")', "{ ok: true }"],
  ["lock.js", "if (invite.to !== domain) return no(`this invitation is for ${invite.to}`);", ""],
  ["lock.js", "if (s?.names.has(nameOf(jws)) &&", "if (false &&"],
  ["lock.js", 'return no("we see another key file for that company than it does");', "void 0;"],
  ["lock.js", "      if (!p.ok) return p;\n    }", "    }"],
  ["lock.js", 'return no("you do not hold the text of a clause in this offer");', "void 0;"],
  ["lock.js", "if (forgot && s.state.phase", "if (false && s.state.phase"],
  ["lock.js", 'if (Math.abs(now() - time(r.body.at)) > OPEN_WITHIN) return no("old or early");', ""],
  ["lock.js", 'if (policy.ai_may_write !== "yes") return', 'if (false) return'],
  ["lock.js", "    store.append(e);\n    apply[e.kind](e);", "    apply[e.kind](e);\n    store.append(e);"],
  ["book.js", "if (!today || !same(flat(entry), flat(today))) return [];", "if (!today) return [];"],
  ["book.js", "today.stopped ? { ...entry, stopped: today.stopped } : entry", "entry"],
  ["book.js", 's.startsWith("https:") || isPractice(domain)', "true"],
  ["record.js", 'return no("the key file is not the one that was signed");', "void 0;"],
  ["wire.js", "|| SMALL_ORDER.has(value)", ""],
  ["wire.js", "value >= P ||", ""],
  ["wire.js", 'bytes.toString("base64url") === s ? bytes : null', "bytes"],
  ["wire.js", 'if (name in out) throw new Error("repeated name");', ""],
  ["wire.js", 'if ((authBytes[32] & 0x05) !== 0x05) return no("person: not verified by the device");', ""],
  ["wire.js", '"challenge":"${challenge}"', '"challenge":"${clientBytes.toString().split(\'"\')[7]}"'],
  ["wire.js", 'if (!authBytes.subarray(0, 32).equals(createHash("sha256").update(approver.rpId).digest())) return no("person: other site");', ""],
  ["wire.js", 'if (me && body.to !== me) return no("not for us");', ""],
  ["wire.js", 'if (entry.stopped && !(now < time(entry.stopped))) return no("key not in force");', ""],
  ["wire.js", 'if (head.ver !== VERSION) return no("version");', ""],
  ["wire.js", 'return s === s.normalize("NFC");', "return true;"],
  ["lock.js", "tried: built.terms });", "tried: built.terms }); return no(why);"],
  ["window-door.js", "asked.delete(c);", "void 0;", WINDOW],
  ["window-door.js", "a?.what === what &&", "a &&", WINDOW],
  ["window-door.js", "|| !answered(c, about(limits))", "", WINDOW],
  ["window-door.js", "|| !answered(c, about(limits)) || !checkPasskey(s, home.book().approvers[s.key], c).ok", "|| !answered(c, about(limits))", WINDOW],
  ["window-door.js", 'if (req.headers.host !== `localhost:${door.port}`)', "if (false)", WINDOW],
  ["window-door.js", "req.headers.origin !== origin() ||", "", WINDOW],
  ["window-door.js", 'if (!(passes.get(req.headers["x-pass"]) > Date.now()))', "if (false)", WINDOW],
  ["window-door.js", "Object.hasOwn(inside, name)", "name in inside", WINDOW],
  ["window-door.js", "if (!spendCode(given))", "if (false)", WINDOW],
  ["window-door.js", "if (inUse().length && !(passes.get(p) > Date.now()))", "if (false)", WINDOW],
  ["wire.js", "|| !isLetter(c.codePointAt(0))", ""],
  ["wire.js", 'entry.alg !== head.alg || head.alg !== "Ed25519"', "false"],
];
async function bite([file, cut, put, tests = RULES]) {
  const folder = mkdtempSync(join(tmpdir(), "lock-bite-"));
  for (const part of ["src", "ui", "test", "vectors", "package.json"]) cpSync(join(root, part), join(folder, part), { recursive: true });
  const path = join(folder, "src", file), source = readFileSync(path, "utf8");
  if (!source.includes(cut)) return "not found";
  writeFileSync(path, source.replace(cut, () => put));
  const noticed = await new Promise((done) => execFile(process.execPath, ["--test", "--test-force-exit", ...tests], { cwd: folder, timeout: 40_000 }, (e) => done(Boolean(e))));
  rmSync(folder, { recursive: true, force: true });
  return noticed ? null : "NOT NOTICED";
}
let bad = 0;
const left = [...cuts];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let c = left.shift(); c; c = left.shift()) { const why = await bite(c); if (why) { bad++; console.log(`${why}: ${c[0]}: ${c[1].slice(0, 90)}`); } }
}));
console.log(`${cuts.length - bad} of ${cuts.length} guards are held by an attack`);
process.exit(bad ? 1 : 0);
