// Writes messages, texts, key files, limits and records with the verdict of this program, for the Python kit to judge too.
// `node test/make-vectors.js` renews vectors/cases.json; with a number it prints that many random broken ones instead.
import { writeFileSync } from "node:fs";
import { readBook } from "../src/book.js";
import { pastLimits } from "../src/policy.js";
import { readRecord } from "../src/record.js";
import { bodyOf, cleanText, publicKey, seal, strictJson, time, unseal } from "../src/wire.js";
import { T0, terms, world } from "./world.js";

const verdict = (f) => { try { const r = f(); return r.ok ? "ok" : r.why; } catch { return "json"; } };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const w = world(), r = world({ passkeys: "rsa" });
w.deal();
r.deal();
const books = { "contoso.example": w.text["contoso.example"], "fabrikam.example": w.text["fabrikam.example"] };
const log = w.log(w.disk.s);

const cases = [];
const text = (value) => cases.push({ kind: "text", value, verdict: cleanText(value, 300) ? "ok" : "no" });
const json = (value) => cases.push({ kind: "json", value, verdict: verdict(() => ({ ok: true, v: strictJson(value) })) });
const message = (value) => cases.push({ kind: "message", value, now: String(T0 / 1000), verdict: verdict(() => unseal(value, { keysOf: (d) => readBook(books[d] ?? "", d)?.keys, now: T0 })) });
const book = (value) => cases.push({ kind: "book", value, verdict: readBook(value, "contoso.example")?.hash ?? "no" });
const limits = (value) => cases.push({ kind: "limits", value, verdict: pastLimits(w.policies.s, value) ?? "ok" });
const record = (value, of = books) => { const x = readRecord({ log: value, books: of }); cases.push({ kind: "record", value, ...(of === books ? {} : { books: of }), verdict: x.ok ? x.result : x.why }); };
const date = (value) => cases.push({ kind: "time", value, verdict: Number.isNaN(time(value)) ? "no" : String(time(value) / 1000) });
const key = (value) => cases.push({ kind: "key", value, verdict: publicKey(value) ? "ok" : "no" });

function breakText(s) {
  const at = Math.floor(Math.random() * (s.length + 1));
  const junk = pick(["", " ", '"', "\\", "{", "}", "[", ",", ":", "0", "1", "\n", "\t", "é", "e\u0301", "\u200b", "\ud83d\ude00", "\\ud800", "\\u0000", "null", "true", String.fromCodePoint(Math.floor(Math.random() * 0xd7ff)), String.fromCodePoint(0xe000 + Math.floor(Math.random() * 0x102000))]);
  return s.slice(0, at) + junk + s.slice(at + pick([0, 0, 1, 1, 2, 5]));
}
const VALUES = ["", "0", "1", "120", "121", "1200.5", "1200.12345", "01", "-1", "USD", "usd", "year", "month", "once", "٣", "999999999999.9999", "1000000000000", "2027-02-29T00:00:00Z", "2028-02-29T00:00:00Z", "2027-01-10T24:00:00Z", "2027-01-10T23:59:60Z", "1999-01-01T00:00:00Z", "x".repeat(301), [], {}, ["1"], { a: "b" }, "contoso.example", "a.b", "-a.example", "xn--a.example"];
function breakValue(v) {
  const copy = structuredClone(v), spots = [];
  const walk = (x) => { for (const k of Object.keys(x)) { spots.push([x, k]); if (x[k] !== null && typeof x[k] === "object") walk(x[k]); } };
  walk(copy);
  const [x, k] = pick(spots), what = Math.random();
  if (what < 0.15 && !Array.isArray(x)) delete x[k];
  else if (what < 0.25 && !Array.isArray(x)) x[pick(["more", "stopped", "__proto__x", "constructor"])] = pick(VALUES);
  else if (what < 0.5 && typeof x[k] === "string") x[k] = breakText(x[k]);
  else x[k] = structuredClone(pick(VALUES));
  return copy;
}
const plain = (v) => JSON.parse(JSON.stringify(v));
const resign = (jws) => { const b = plain(bodyOf(jws)); return seal(breakValue(b), { kid: "k1", key: (b.from === "contoso.example" ? w.S : w.B).key }); };

const random = Number(process.argv[2] ?? 0);
if (!random) {
  for (const s of ["Größe 5 000", "東京", "a\nb", "", "a\u00a0b", "e\u0301", "\u00e9", "\u200b", "\ud83d\ude00", "x".repeat(300), "\ud83d\ude00".repeat(300), "x".repeat(301), "\u0378", "\u{1ccd6}", "\u3000", "\ufb01", "\u1e9b\u0323", "\u0344", "가"]) text(s);
  for (const s of ['{"a":"b"}', '{"a":"b","a":"c"}', '{"a":"b","\\u0061":"c"}', '["a",]', "[]", " { } ", '"\\ud800"', '{"a":1}', "[[[[[[[[]]]]]]]]", "[[[[[[[[[]]]]]]]]]", "", '"a" "b"', '"\t"', '{"a" : "b" , "c" : [ "d" ] }', "\ufeff[]", "[\u00a0]"]) json(s);
  for (const s of VALUES.filter((v) => typeof v === "string")) date(s);
  log.forEach(message);
  for (const p of ["1200", "1000", "999.9999", "0", "1e3"]) limits(terms(p));
  limits(terms("1200", { term_months: "48" })); limits(terms("1200", {}, { quantity: "5" })); limits(terms("1200", {}, { text: "x" })); limits(terms("1200", { currency: "EUR" })); limits(terms("1200", { conditions: [] }));
  book(books["contoso.example"]); book(books["fabrikam.example"]); book(books["contoso.example"] + "\n");
  for (let i = 0; i <= log.length; i++) record(log.slice(0, i));
  record(r.log(r.disk.s), { "contoso.example": r.text["contoso.example"], "fabrikam.example": r.text["fabrikam.example"] });
  record(log, r.text); record(log.toReversed()); record(log.toSpliced(3, 1));
  for (const y of ["00", "01", "ec" + "ff".repeat(30) + "7f", "ed" + "ff".repeat(30) + "7f", "ee" + "ff".repeat(30) + "7f", "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a"]) for (const top of [0, 0x80]) { const b = Buffer.alloc(32); Buffer.from(y, "hex").copy(b); b[31] |= top; key(b.toString("base64url")); }
  for (let i = 0; i < 150; i++) { message(resign(pick(log))); limits(breakValue(terms("1200"))); book(JSON.stringify(breakValue(JSON.parse(books["contoso.example"])))); }
} else {
  for (let i = 0; i < random; i++) {
    pick([
      () => text(breakText(pick(["CRM Enterprise seats", "Größe", "東京 タワー"]))),
      () => text(String.fromCodePoint(...Array.from({ length: 3 }, () => { const c = Math.floor(Math.random() * 0x110000); return c > 0xd7ff && c < 0xe000 ? 0x41 : c; }))),
      () => json(breakText(JSON.stringify(plain(bodyOf(pick(log)))))),
      () => message(resign(pick(log))), () => message(resign(pick(log))),
      () => message(breakText(pick(log))),
      () => limits(breakValue(terms(pick(["1200", "1000", "999.99"])))),
      () => book(JSON.stringify(breakValue(JSON.parse(books["contoso.example"])))),
      () => { const l = [...log], at = Math.floor(Math.random() * l.length); l[at] = pick([resign(l[at]), pick(log), breakText(l[at])]); record(l); },
      () => date(breakText("2027-01-10T09:00:00Z")),
    ])();
  }
}
const out = JSON.stringify({ about: "Each case with the verdict every program must give. All companies, keys and prices are invented.", now: String(T0 / 1000), books, limits: w.policies.s, cases }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
if (random) process.stdout.write(out);
else writeFileSync(new URL("../vectors/cases.json", import.meta.url), `${out.replaceAll('{"kind"', '\n{"kind"')}\n`);
