// The window for a person: who gets in, what one touch is worth, what the AI never learns, and the sample company.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startDemo } from "../src/demo.js";
import { createHome, files, sampleLimits } from "../src/home.js";
import { freePort, softKey } from "../src/practice.js";
import { readRecord, tryRecord } from "../src/record.js";
import { runLock } from "../src/run.js";
import { makeSample } from "../src/sample.js";
import { ask, refused, world } from "./world.js";

const ME = "fabrikam.localhost";
const send = (port, name, body = {}, headers = {}) => new Promise((done, fail) => {
  const r = http.request({ host: "127.0.0.1", port, method: "POST", path: `/api/${name}`, headers: { host: `localhost:${port}`, origin: `http://localhost:${port}`, "content-type": "application/json", ...headers } }, (res) => {
    let t = ""; res.on("data", (d) => { t += d; }).on("end", () => done({ status: res.statusCode, ...JSON.parse(t) }));
  });
  r.on("error", fail); r.end(JSON.stringify(body));
});
/** A lock of its own with one passkey made of software, already signed in. */
async function inside() {
  const root = mkdtempSync(join(tmpdir(), "lock-window-")), folder = join(root, "b");
  createHome(folder, { domain: ME, company: "Fabrikam", side: "buy", endpoint: `http://${ME}/negotiate`, ports: { network: await freePort(), ai: await freePort(), window: await freePort() }, peers: {}, limits: { ...sampleLimits("buy"), refusals: "20" } });
  const l = await runLock(folder, { log: () => {} }), port = l.home.ports.window, key = softKey();
  const id = l.home.addApprover({ ...key.listed, credential: "c3R1ZmY", label: "Me" });
  const touch = (challenge) => ({ ...key.sign(id, challenge), credential: "c3R1ZmY" });
  const { challenge } = await send(port, "login-ask"), { pass } = await send(port, "login", { challenge, answer: touch(challenge) });
  assert.ok(pass);
  return { l, port, folder, touch, limits: l.home.policy, ask: (name, body) => send(port, name, body, { "x-pass": pass }), end: async () => { await l.stop(); rmSync(root, { recursive: true }); } };
}
const raised = (limits, limit) => { const next = structuredClone(limits); next.items["CRM-ENT"].limit = limit; return next; };

test("new limits take a fresh touch over exactly those limits", async () => {
  const w = await inside(), next = raised(w.limits, "1050"), other = raised(w.limits, "9000"), now = () => JSON.parse(readFileSync(files(w.folder).limits)).items["CRM-ENT"].limit, before = now();
  const first = await w.ask("limits-ask", { limits: next }), answer = w.touch(first.challenge);
  refused(await w.ask("limits-set", { limits: other, challenge: first.challenge, answer }), /not accepted/); // other figures than the touch was for
  refused(await w.ask("limits-set", { limits: next, challenge: first.challenge, answer }), /not accepted/); // and the touch is spent
  const login = await send(w.port, "login-ask");
  refused(await w.ask("limits-set", { limits: next, challenge: login.challenge, answer: w.touch(login.challenge) }), /not accepted/); // a touch for signing in
  refused(await w.ask("limits-set", { limits: next, challenge: "A".repeat(43), answer: w.touch("A".repeat(43)) }), /not accepted/); // a question the lock never asked
  const stranger = await w.ask("limits-ask", { limits: next }), key = softKey();
  refused(await w.ask("limits-set", { limits: next, challenge: stranger.challenge, answer: { ...key.sign("p1", stranger.challenge), credential: "c3R1ZmY" } }), /not accepted/); // another passkey under our name
  refused(await w.ask("limits-set", { limits: next }), /not accepted/);
  for (const bad of [{ ...next, step: "9" }, { ...next, extra: "1" }, raised(w.limits, "1e9"), raised(w.limits, "-1"), null]) refused(await w.ask("limits-ask", { limits: bad }));
  assert.equal(now(), before); assert.equal(w.l.home.policy.items["CRM-ENT"].limit, before);
  const good = await w.ask("limits-ask", { limits: next }), r = await w.ask("limits-set", { limits: next, challenge: good.challenge, answer: w.touch(good.challenge) });
  assert.ok(r.ok, r.why); assert.equal(now(), "1050"); assert.equal((await w.ask("limits")).limits.items["CRM-ENT"].limit, "1050");
  assert.equal(w.l.service.person.view().length, 0); assert.match(readFileSync(files(w.folder).log, "utf8"), /"kind":"limits"/);
  await w.end();
});

test("the window's door: nobody without a pass, no other page, no other name, one use of a login and of a code", async () => {
  const w = await inside();
  for (const name of ["state", "limits", "limits-ask", "limits-set", "approve", "test", "record", "check", "invite", "resume"]) assert.equal((await send(w.port, name)).status, 401, name);
  assert.equal((await send(w.port, "state", {}, { "x-pass": "x" })).status, 401);
  for (const headers of [{ origin: "https://mallory.example" }, { host: "mallory.example" }, { host: `127.0.0.1:${w.port}` }]) assert.equal((await send(w.port, "start", {}, headers)).status, 403);
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) assert.equal((await w.ask(name)).status, 404, name);
  const { challenge } = await send(w.port, "login-ask"), answer = w.touch(challenge);
  assert.ok((await send(w.port, "login", { challenge, answer })).ok); refused(await send(w.port, "login", { challenge, answer }), /not accepted/);
  refused(await send(w.port, "passkey-ask", { code: "0000000000" }), /sign in first/);
  refused(await w.ask("passkey-ask", { code: "0000000000", pass: "x" }), /sign in first/);
  const pass = (await (async () => { const a = await send(w.port, "login-ask"); return send(w.port, "login", { challenge: a.challenge, answer: w.touch(a.challenge) }); })()).pass;
  refused(await send(w.port, "passkey-ask", { code: "0000000000", pass }), /code is wrong/);
  await w.end();
});

test("a dry run sends, keeps and counts nothing; a refused offer is shown to the person and never to the AI", () => {
  const w = world(); w.open(); w.pass(w.b, w.s.ai.offer(w.id, ask("1200"))); const kept = w.disk.b.length;
  for (let i = 0; i < 9; i++) assert.equal(w.b.person.test(ask("5000")).why, "past the limit");
  assert.equal(w.b.person.test(ask("900")).why, null); refused(w.b.person.test({ ...ask("900"), lines: [] }));
  assert.equal(w.disk.b.length, kept); assert.equal(w.b.person.view()[0].refused.length, 0); assert.equal(w.b.person.view()[0].stopped, false);
  refused(w.b.ai.offer(w.id, ask("1101"))); const [seen] = w.b.person.view()[0].refused;
  assert.equal(seen.why, "past the limit"); assert.equal(seen.tried.lines[0].price, "1101");
  assert.doesNotMatch(JSON.stringify([w.b.ai.read(w.id), w.b.ai.read()]), /past the limit|tried|1101|1100/);
});

test("new limits count from the next offer and never reach the other side", () => {
  const w = world(); w.open(); w.pass(w.b, w.s.ai.offer(w.id, ask("1200"))); w.pass(w.s, w.b.ai.offer(w.id, ask("900")));
  const next = structuredClone(w.policies.b); next.items["CRM-ENT"].limit = "901"; const sent = w.log(w.disk.b).length;
  assert.ok(w.b.person.limits(next, "p1").ok); assert.equal(w.log(w.disk.b).length, sent); assert.doesNotMatch(JSON.stringify(w.disk.b.at(-1)), /901/);
  w.pass(w.b, w.s.ai.offer(w.id, ask("1150"))); refused(w.b.ai.offer(w.id, ask("902"))); assert.equal(w.b.person.view()[0].refused.length, 1);
  assert.ok(w.b.ai.offer(w.id, ask("901")).ok);
});

test("the record in the window: valid as it is, and one changed price is found at its own message", () => {
  const w = world(); w.deal(); const record = w.b.person.view() && w.b.record(w.id), good = tryRecord(record, false), bad = tryRecord(record, true);
  assert.equal(good.valid, true); assert.equal(good.result, "deal"); assert.equal(good.bad, null);
  assert.equal(bad.valid, false); assert.equal(bad.bad, bad.changed.number); assert.notEqual(bad.changed.was, bad.changed.now);
  assert.equal(readRecord(record).ok, true, "the real record was touched");
});

test("the window loads nothing from elsewhere and never turns outside words into a page", () => {
  const ui = new URL("../ui/", import.meta.url);
  for (const f of readdirSync(ui).filter((n) => /\.(js|css|html)$/.test(n))) {
    const text = readFileSync(new URL(f, ui), "utf8").replaceAll("http://www.w3.org/2000/svg", "");
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacent|document\.write|\beval\(|new Function|DOMParser|setAttribute\(["']style/, f);
    assert.doesNotMatch(text, /(src|href|url\(|from|import\()\s*[=(]?\s*["'`]?(https?:)?\/\/[a-z]/i, f);
  }
});

test("the sample company: 95 signed negotiations, a new one from its first offer, an approval and its record", async () => {
  const demo = await startDemo({ pace: 5 }), state = () => demo.calls.state({});
  const until = async (what) => { for (const end = Date.now() + 20_000; ;) { const v = await what(); if (v) return v; assert.ok(Date.now() < end, "not in time"); await new Promise((d) => setTimeout(d, 10)); } };
  const first = await state(); assert.equal(first.sessions.length, 95);
  for (const s of first.sessions.slice(0, 12)) assert.equal(demo.calls.check({ session: s.session }).valid, true);
  const { id } = await demo.calls.open({ invite: first.offered.invite });
  const ready = await until(async () => { const s = (await state()).sessions.find((x) => x.session === id); return s?.held && s; });
  const a = demo.calls.ask({ session: ready.session }); assert.ok(a.ok, a.why); const r = await demo.calls.approve({ session: id, want: a.want }); assert.ok(r.ok, r.why);
  await until(async () => (await state()).sessions.find((x) => x.session === id).result === "deal");
  assert.equal(demo.calls.check({ session: id }).valid, true); assert.equal(demo.calls.check({ session: id, change: true }).valid, false);
  await demo.stop();
});

test("each company of the sample has a mark of its own, and no other mark is shipped", async () => {
  const { logoOf } = await import("../ui/logos.js"), { stories } = makeSample();
  const shown = stories.map((s) => logoOf(s.domain).slice("/logos/".length));
  assert.deepEqual(shown.sort(), readdirSync(new URL("../ui/logos/", import.meta.url)).sort());
  for (const domain of ["microsoft.com", "clientholm.com", "clientholm", "nobody.localhost"]) assert.equal(logoOf(domain), null, domain);
});
