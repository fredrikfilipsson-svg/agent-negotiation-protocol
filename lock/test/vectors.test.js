// The cases in vectors/ keep the verdict they were written with. The Python kit is held to the same file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readBook } from "../src/book.js";
import { pastLimits } from "../src/policy.js";
import { readRecord } from "../src/record.js";
import { cleanText, publicKey, strictJson, time, unseal } from "../src/wire.js";

const { books, limits, cases } = JSON.parse(readFileSync(new URL("../vectors/cases.json", import.meta.url), "utf8"));
const judge = {
  text: (v) => (cleanText(v, 300) ? "ok" : "no"),
  json: (v) => { try { strictJson(v); return "ok"; } catch { return "json"; } },
  time: (v) => (Number.isNaN(time(v)) ? "no" : String(time(v) / 1000)),
  key: (v) => (publicKey(v) ? "ok" : "no"),
  message: (v, c) => unseal(v, { keysOf: (d) => readBook(books[d] ?? "", d)?.keys, now: Number(c.now) * 1000 }).why ?? "ok",
  book: (v) => readBook(v, "contoso.example")?.hash ?? "no",
  limits: (v) => pastLimits(limits, v) ?? "ok",
  record: (v, c) => { const r = readRecord({ log: v, books: c.books ?? books }); return r.ok ? r.result : r.why; },
};
test(`${cases.length} cases keep their verdict`, () => { for (const c of cases) assert.equal(judge[c.kind](c.value, c), c.verdict, `${c.kind}: ${String(c.value).slice(0, 200)}`); });
