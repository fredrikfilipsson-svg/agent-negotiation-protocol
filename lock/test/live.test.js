// Real locks on this computer: real folders, real HTTP, real processes that are killed without warning.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createBooks, isPublicAddress } from "../src/books.js";
import { claimFolder, openLog } from "../src/disk.js";
import { createHome, files, sampleLimits } from "../src/home.js";
import { addPracticePerson, freePort } from "../src/practice.js";
import { readRecord } from "../src/record.js";
import { runLock } from "../src/run.js";
import { bodyOf } from "../src/wire.js";

const child = fileURLToPath(new URL("./child.js", import.meta.url));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  for (;;) { const v = await what(); if (v) return v; assert.ok(Date.now() < end, `not in time: ${what}`); await wait(20); }
}
const S = "contoso.localhost", B = "fabrikam.localhost";
async function twoHomes({ sellerEndpoint = `http://${S}/negotiate` } = {}) {
  const root = mkdtempSync(join(tmpdir(), "lock-live-")), net = { [S]: await freePort(), [B]: await freePort() }, out = { root };
  for (const [name, domain, side, other, endpoint] of [["s", S, "sell", B, sellerEndpoint], ["b", B, "buy", S, `http://${B}/negotiate`]]) {
    const folder = join(root, name), ports = { network: net[domain], ai: await freePort(), window: await freePort() };
    createHome(folder, { domain, company: name === "s" ? "Contoso" : "Fabrikam", side, endpoint, ports, peers: { [other]: net[other] }, limits: { ...sampleLimits(side), refusals: "20" } });
    out[name] = { folder, ports, sign: addPracticePerson(folder), token: JSON.parse(readFileSync(files(folder).ai)).token };
  }
  return out;
}
const offer = (price) => ({ term_months: "24", days_open: "7", lines: [{ sku: "CRM-ENT", quantity: "500", price }], clauses: ["price-hold"] });
const theirTurn = (l, id) => until(() => l.lock.session(id) && l.lock.ai.read(id).turn === "us" && !l.service.person.view().find((v) => v.session === id).checking);

for (const [name, option] of [["both with an address", {}], ["the seller behind a closed network, fetching only", { sellerEndpoint: "" }]]) {
  test(`a deal over the network: ${name}`, async () => {
    const h = await twoHomes(option), s = await runLock(h.s.folder, { log: () => {} }), b = await runLock(h.b.folder, { log: () => {} });
    const { id } = await s.service.person.open(b.service.person.invite(S).text, B);
    for (const [l, price] of [[s, "1200"], [b, "820"], [s, "1110"]]) { await theirTurn(l, id); const r = l.service.ai.offer(id, offer(price)); assert.ok(r.ok, r.why); }
    for (const [l, side] of [[b, h.b], [s, h.s]]) { await theirTurn(l, id); const a = l.service.person.ask(id); assert.ok(a.ok, a.why); const r = await l.service.person.approve(id, a.want, side.sign(a.challenge)); assert.ok(r.ok, r.why); }
    await until(() => s.lock.result(id) === "deal" && b.lock.result(id) === "deal");
    assert.deepEqual(s.lock.record(id), b.lock.record(id));
    assert.equal(readRecord(s.lock.record(id)).terms.lines[0].price, "1110");
    await s.stop(); await b.stop(); rmSync(h.root, { recursive: true });
  });
}

const children = new Set();
after(() => { for (const p of children) p.kill("SIGKILL"); }); // a test that failed half way must not keep the runner waiting
function start(home) {
  const p = spawn(process.execPath, [child, home.folder], { stdio: ["pipe", "pipe", "pipe"] }), answers = new Map();
  let n = 0, ready, errors = "";
  children.add(p);
  p.stdin.on("error", () => {});
  p.stderr.on("data", (d) => { errors += d; });
  const up = new Promise((done) => { ready = done; });
  createInterface({ input: p.stdout }).on("line", (l) => { const m = JSON.parse(l); if (m.ready) ready(true); else answers.get(m.n)?.(m.r); });
  p.on("exit", () => { children.delete(p); ready(false); for (const f of answers.values()) f(null); });
  return {
    up, errors: () => errors,
    call: (call, ...args) => new Promise((done) => { if (p.exitCode !== null || p.signalCode) return done(null); answers.set(++n, done); p.stdin.write(`${JSON.stringify({ n, call, args })}\n`); }),
    ai: (path, body) => fetch(`http://127.0.0.1:${home.ports.ai}/${path}`, { method: "POST", headers: { authorization: `Bearer ${home.token}` }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null),
    kill: () => new Promise((done) => { if (p.exitCode !== null || p.signalCode) return done(); p.on("exit", done); p.kill("SIGKILL"); }),
  };
}

const typeOf = (line) => { const jws = /"jws":"([^"]+)"/.exec(line)?.[1]; return jws && bodyOf(jws).type; };
/** A folder as it is when its lock was killed right after it kept the last message of this kind. */
function cutAfter({ folder }, type) {
  const path = files(folder).log, lines = readFileSync(path, "utf8").split("\n"), at = lines.findLastIndex((l) => typeOf(l) === type);
  assert.ok(at >= 0); writeFileSync(path, `${lines.slice(0, at + 1).join("\n")}\n`);
}
for (const [name, option] of [["both with an address", {}], ["the seller fetching only", { sellerEndpoint: "" }]]) for (const prices of [["1200", "820"], ["1200", "820", "1110"]]) {
  test(`killed between keeping a message and answering it, a lock answers after the next start: ${name}, ${prices.length} offers`, async () => {
    const h = await twoHomes(option), run = {};
    const up = async () => { for (const w of ["s", "b"]) run[w] = await runLock(h[w].folder, { log: () => {} }); };
    const down = async () => { await run.s.stop(); await run.b.stop(); };
    // The answer was never written, so nobody has it.
    const crash = async (type) => { await down(); cutAfter(h.s, type); cutAfter(h.b, type); await up(); };
    await up();
    const { id } = await run.s.service.person.open(run.b.service.person.invite(S).text, B);
    await theirTurn(run.s, id); await crash("open");
    const sides = ["s", "b"];
    for (const [i, price] of prices.entries()) { const l = run[sides[i % 2]]; await theirTurn(l, id); const r = l.service.ai.offer(id, offer(price)); assert.ok(r.ok, r.why); }
    for (const i of [0, 1]) { const w = sides[(prices.length + i) % 2], l = run[w]; await theirTurn(l, id); const a = l.service.person.ask(id), r = await l.service.person.approve(id, a.want, h[w].sign(a.challenge)); assert.ok(r.ok, r.why); }
    const done = () => run.s.lock.result(id) === "deal" && run.b.lock.result(id) === "deal";
    await until(done); await crash("approve"); await until(done);
    assert.deepEqual(run.s.lock.record(id), run.b.lock.record(id)); assert.equal(readRecord(run.s.lock.record(id)).result, "deal");
    await down(); rmSync(h.root, { recursive: true });
  });
}

for (const [name, option] of [["both with an address", {}], ["the seller fetching only", { sellerEndpoint: "" }]]) test(`killed without warning, again and again: one record, one deal, nothing signed twice: ${name}`, async () => {
  const rounds = Number(process.env.ROUNDS ?? 2); // more: ROUNDS=20 node --test test/live.test.js
  for (let round = 0; round < rounds; round++) {
    const h = await twoHomes(option), run = { s: start(h.s), b: start(h.b) };
    let over = false, kills = 0;
    assert.ok(await run.s.up, run.s.errors()); assert.ok(await run.b.up, run.b.errors());
    const { text } = await run.b.call("invite", S), { id } = await run.s.call("open", text, B);
    const killer = (async () => {
      while (!over && kills < 12) {
        await wait(Math.random() * 150);
        const w = Math.random() < 0.5 ? "s" : "b";
        await run[w].kill(); kills++;
        run[w] = start(h[w]);
        assert.ok(await run[w].up, run[w].errors());
      }
    })();
    const prices = { s: ["1200", "1150", "1110", "1060"], b: ["820", "860", "900", "940"] };
    const play = async (w) => {
      while (!over) {
        await wait(40);
        const v = (await run[w].call("view"))?.find((x) => x.session === id);
        if (!v) continue;
        if (v.result === "deal") { if ((await run[w === "s" ? "b" : "s"].call("view"))?.find((x) => x.session === id)?.result === "deal") over = true; continue; }
        assert.notEqual(v.phase, "restored", "a lock that was only killed took itself for an old copy");
        if (v.turn !== "us" || v.checking) continue;
        const mine = v.messages.filter((m) => m.type === "offer" && m.from === "us").length;
        if (v.phase === "talk" && mine < 4) { await run[w].ai("offer", { session: id, ...offer(prices[w][mine]) }); continue; }
        const a = await run[w].call("ask", id);
        if (a?.ok) await run[w].call("approve", id, a.want, h[w].sign(a.challenge));
        else if (a) await run[w].ai("offer", { session: id, ...offer(prices[w][3]) });
      }
    };
    const limit = setTimeout(async () => { for (const w of ["s", "b"]) console.log(w, JSON.stringify((await run[w].call("view"))?.map(({ messages, refused, ...v }) => ({ ...v, last: messages.at(-1), refused: refused.length }))), run[w].errors()); over = true; }, 40_000);
    try { await Promise.all([play("s"), play("b")]); } finally { over = true; clearTimeout(limit); await killer; }
    const [x, y] = [await run.s.call("record", id), await run.b.call("record", id)];
    assert.deepEqual(x, y); assert.equal(readRecord(x).result, "deal"); assert.ok(kills > 0); if (process.env.ROUNDS) console.log(`round ${round + 1}: ${kills} kills`);
    await run.s.kill(); await run.b.kill(); rmSync(h.root, { recursive: true });
  }
});

test("a folder brought back from an older copy is noticed, signs nothing and learns how it ended", async () => {
  const h = await twoHomes(); let s = await runLock(h.s.folder, { log: () => {} }); const b = await runLock(h.b.folder, { log: () => {} });
  const { id } = await s.service.person.open(b.service.person.invite(S).text, B);
  await theirTurn(s, id); await s.stop(); cpSync(h.s.folder, join(h.root, "copy"), { recursive: true });
  s = await runLock(h.s.folder, { log: () => {} }); await theirTurn(s, id); s.service.ai.offer(id, offer("1200")); await theirTurn(b, id); await s.stop();
  rmSync(h.s.folder, { recursive: true }); cpSync(join(h.root, "copy"), h.s.folder, { recursive: true });
  s = await runLock(h.s.folder, { log: () => {} });
  assert.match(s.service.ai.offer(id, offer("1190")).why, /started again/);
  await until(() => s.lock.session(id).state.phase === "restored");
  assert.equal(s.lock.result(id), "unknown"); assert.equal(s.service.ai.offer(id, offer("1190")).ok, false);
  await s.stop(); await b.stop(); rmSync(h.root, { recursive: true });
});

test("the first message is kept, the other side is away, and both start again", async () => {
  const h = await twoHomes(); let s = await runLock(h.s.folder, { log: () => {} }), b = await runLock(h.b.folder, { log: () => {} });
  const invite = b.service.person.invite(S).text; await s.service.books.refresh(B, 0); await b.stop();
  const { id } = s.lock.person.open(invite); await s.stop(); s = await runLock(h.s.folder, { log: () => {} }); b = await runLock(h.b.folder, { log: () => {} });
  await theirTurn(s, id); assert.ok(s.service.ai.offer(id, offer("1200")).ok); await theirTurn(b, id); await s.stop(); await b.stop(); rmSync(h.root, { recursive: true });
});

const raw = (port, { method = "POST", path = "/", headers = {}, body = "{}" } = {}) => new Promise((done, fail) => { const r = http.request({ host: "127.0.0.1", port, method, path, headers }, (res) => { let t = ""; res.on("data", (d) => { t += d; }).on("end", () => done({ status: res.statusCode, text: t })); }); r.on("error", fail); r.end(body); });
test("the doors: wrong token, another web page, another name, wrong place, too much", async () => {
  const h = await twoHomes(), s = await runLock(h.s.folder, { log: () => {} }), { network, ai, window } = h.s.ports;
  const good = { authorization: `Bearer ${h.s.token}` };
  assert.equal((await raw(ai, { path: "/read", headers: good })).status, 200);
  for (const headers of [{}, { authorization: "Bearer x" }, { ...good, origin: "https://mallory.example" }]) assert.equal((await raw(ai, { path: "/read", headers })).status, 401);
  for (const path of ["/approve", "/resume", "/constructor", "/__proto__", "/toString"]) assert.equal((await raw(ai, { path, headers: good })).status, 404);
  const page = { host: `localhost:${window}`, origin: `http://localhost:${window}`, "content-type": "application/json" };
  assert.equal((await raw(window, { path: "/api/start", headers: page })).status, 200);
  assert.equal((await raw(window, { path: "/api/state", headers: page })).status, 401);
  const squat = http.createServer(() => {}); const taken = await new Promise((done) => squat.on("error", (e) => done(e.code)).listen(window, "::1", () => done("free"))); squat.close(); assert.ok(["EADDRINUSE", "EADDRNOTAVAIL", "EAFNOSUPPORT"].includes(taken), "another program could show a false window");
  assert.equal((await raw(window, { path: "/api/state", headers: { ...page, "x-pass": h.s.token } })).status, 401);
  for (const headers of [{ ...page, host: "mallory.example" }, { ...page, host: `127.0.0.1:${window}` }, { ...page, origin: "https://mallory.example" }, { host: page.host, "content-type": "text/plain", origin: page.origin }]) assert.equal((await raw(window, { path: "/api/start", headers })).status, 403);
  for (const path of ["/../src/lock.js", "/%2e%2e/package.json", "/signing-key.pem"]) assert.equal((await raw(window, { method: "GET", path, headers: page })).status, 404);
  assert.match((await raw(window, { path: "/api/passkey-ask", headers: page, body: '{"code":"0000000000"}' })).text, /wrong|sign in/);
  assert.equal((await raw(network, { method: "GET", path: "/.well-known/negotiation-lock.json" })).text, s.home.book().text);
  assert.equal((await raw(network, { path: "/negotiate", body: "x".repeat(200_000) }).catch(() => ({ status: 413 }))).status, 413);
  assert.match((await raw(network, { path: "/negotiate", body: "x" })).text, /unreadable/);
  for (const path of ["/offer", "/api/state", "/"]) assert.equal((await raw(network, { path })).status, 404);
  await s.stop(); rmSync(h.root, { recursive: true });
});

test("a company's name that leads to a private network, elsewhere or to a lie", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nonsense"]) assert.equal(isPublicAddress(a), false, a);
  for (const a of ["1.1.1.1", "172.32.0.1", "2606:4700::1111"]) assert.equal(isPublicAddress(a), true, a);
  const books = createBooks({ domain: "real.example", own: () => null });
  await assert.rejects(books.refresh("contoso.localhost"), /cannot be reached/);
  let hits = 0; const port = await freePort();
  const server = http.createServer((q, r) => { hits++; if (q.headers.host === "moved.localhost") { r.writeHead(302, { location: "/other" }); return r.end(); } if (q.headers.host === "big.localhost") return r.end("x".repeat(200_000)); r.end("{}"); }).listen(port, "127.0.0.1");
  const mine = createBooks({ domain: "me.localhost", own: () => null, ports: { "moved.localhost": port, "big.localhost": port, "lie.localhost": port } });
  await assert.rejects(mine.refresh("moved.localhost"), /no valid key file/); await assert.rejects(mine.refresh("big.localhost"), /too large/); await assert.rejects(mine.refresh("lie.localhost"), /no valid key file/);
  await assert.rejects(mine.refresh("real.example"), /cannot be reached/); assert.equal(hits, 3); server.close();
});

test("the disk: a torn last line is dropped, a changed one stops the lock, and one folder has one lock", () => {
  const root = mkdtempSync(join(tmpdir(), "lock-disk-")), path = join(root, "log"), log = openLog(path);
  log.append({ a: "1" }); log.append({ a: "2" }); log.close(); const whole = readFileSync(path);
  for (let cut = 1; cut < 40; cut++) { writeFileSync(path, whole.subarray(0, whole.length - cut)); const again = openLog(path); assert.deepEqual(again.entries, [{ a: "1" }]); again.append({ a: "3" }); again.close(); const after = openLog(path); assert.equal(after.entries.length, 2); after.close(); }
  writeFileSync(path, whole.toString().replace('"1"', '"9"')); assert.throws(() => openLog(path), /damaged at entry 1/);
  writeFileSync(path, whole); appendFileSync(path, "half a line"); const l = openLog(path); assert.equal(l.entries.length, 2); l.close(); assert.equal(statSync(path).size, whole.length);
  const release = claimFolder(root); assert.throws(() => claimFolder(root), /Another lock/); release(); claimFolder(root)(); rmSync(root, { recursive: true });
});
