// The rules as written must hold in every order; each rule taken out must be caught, or the check proves nothing.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const machine = fileURLToPath(new URL("../src/machine.js", import.meta.url));
const wire = new URL("../src/wire.js", import.meta.url).href;
const explore = fileURLToPath(new URL("./explore.js", import.meta.url));
const run = (length, mode, file) => new Promise((done) => {
  const env = { ...process.env, MACHINE: pathToFileURL(file).href };
  execFile(process.execPath, [explore, String(length), mode], { env, timeout: 90_000, maxBuffer: 1e8 }, (_, out) => {
    try { done(JSON.parse(out)); } catch { done(null); }
  });
});

const folder = mkdtempSync(join(tmpdir(), "lock-prove-"));
function without(name, cut, put = "") {
  const source = readFileSync(machine, "utf8");
  if (!source.includes(cut)) throw new Error(`rule not found: ${name}`);
  const file = join(folder, `${name}.mjs`);
  writeFileSync(file, source.replace(cut, put).replace('"./wire.js"', JSON.stringify(wire)));
  return file;
}
const cuts = [
  ["the receipt", "honest", without("receipt", 'by === s.role ? "waiting"', 'by === s.role ? "deal"')],
  ["the end time of an approval", "cheat", without("deadline", 'if (t > s.approved.until || t > s.offer.expires) return no("too late");')],
  ["naming the message before", "honest", without("order", 'if (m.seq !== s.seq || m.prev !== s.head) return no("not the next message");')],
  ["the same offer for both", "cheat", without("offer", 'if (m.offer !== s.approved.offer) return no("not the offer that was approved");')],
  ["an old copy signs nothing", "restore", without("restore", '{ ...s, phase: "restored" }', "s")],
  ["an old copy says unknown", "restore", without("unknown", '{ ...s, phase: "restored" }', '{ ...s, phase: "closed" }')],
];
let bad = 0;
for (const [length, mode] of [[9, "honest"], [8, "cheat"], [8, "restore"]]) {
  const r = await run(length, mode, machine), ok = r && !r.broken;
  bad += !ok;
  console.log(ok ? "HOLDS " : "BROKEN", r ? `${mode}, up to ${length} messages: ${r.situations} situations, ${r.deals} ending in a deal` : `${mode} did not finish`);
}
for (const [name, mode, file] of cuts) {
  const r = await run(mode === "restore" ? 6 : 7, mode, file), ok = r?.broken;
  bad += !ok;
  console.log(ok ? "CAUGHT" : "MISSED", `without ${name}:`, r?.first?.why ?? "nothing found");
}
process.exit(bad ? 1 : 0);
