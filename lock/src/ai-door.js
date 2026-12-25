// The door for the AI: four calls, with a token that opens nothing else.
import { createHash, timingSafeEqual } from "node:crypto";
import { answerJson, limiter, readRequest, serve } from "./http.js";
import { no } from "./wire.js";

const digest = (s) => createHash("sha256").update(s).digest();

export function openAiDoor({ service, token, port }) {
  const { ai } = service, wanted = digest(`Bearer ${token}`), tooMany = limiter(600, 60_000);
  const calls = {
    "/offer": (a) => { const { session, ...offer } = a; return ai.offer(session, offer); },
    "/say": (a) => ai.say(a.session, a.text),
    "/close": (a) => ai.close(a.session, a.reason),
    "/read": (a) => ai.read(a.session, { after: a.after, seconds: a.wait_seconds }),
  };
  return serve({ port, host: "127.0.0.1", name: "AI" }, async (req, res) => {
    const call = Object.hasOwn(calls, req.url) && req.method === "POST" ? calls[req.url] : null;
    // A web page cannot send this header without asking first, and nobody here says yes.
    if (!timingSafeEqual(digest(req.headers.authorization ?? ""), wanted) || req.headers.origin) return answerJson(res, 401, no("no"));
    if (!call) return answerJson(res, 404, no("there are four calls: offer, say, close, read"));
    if (tooMany("ai")) return answerJson(res, 429, no("too many calls"));
    let asked;
    try { asked = JSON.parse(await readRequest(req, 64 * 1024)); } catch { asked = null; }
    if (asked === null || typeof asked !== "object" || Array.isArray(asked)) return answerJson(res, 400, no("send one JSON object"));
    service.aiSeen = new Date().toISOString();
    const r = await call(asked);
    // The AI gets no signed bytes, only that it went out.
    return answerJson(res, 200, r.jws ? { ok: true, sent: true } : r);
  });
}
