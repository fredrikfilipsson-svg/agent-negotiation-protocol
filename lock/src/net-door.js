// The door other companies use. It serves our key file and takes signed messages, plain or inside A2A. Nothing else.
import { randomUUID } from "node:crypto";
import { BOOK_PATH } from "./book.js";
import { VERSION, isObject, no, own, peek } from "./wire.js";
import { answerJson, limiter, readRequest, serve } from "./http.js";

/** Names the extension inside A2A. A name, not a page to fetch. */
export const A2A_EXTENSION = `urn:vendorbenchmark:negotiation-lock:${VERSION}`;
const CARD_PATH = "/.well-known/agent-card.json";

export function agentCard({ company, endpoint }) {
  return {
    name: `${company}: negotiation lock`,
    description: "Takes signed offers from invited companies. A person approves every deal.",
    version: "0.2.0",
    supportedInterfaces: [{ url: endpoint, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false, pushNotifications: false, extensions: [{ uri: A2A_EXTENSION, description: "One data part holds one signed message.", required: true }] },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [{ id: "negotiate", name: "Negotiate", description: "Offers, answers and approvals, each signed. By invitation.", tags: ["negotiation"] }],
  };
}

export async function openNetDoor({ service, company, port, host = "127.0.0.1", perMinute = 240 }) {
  const { books, lock } = service;
  const busy = limiter(perMinute, 60_000);
  const take = (jws) => (peek(jws, "negotiation-sync+json") ? service.answerSync(jws) : service.take(jws));
  const error = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

  async function overA2A(text) {
    let call;
    try { call = JSON.parse(text); } catch { return error(null, -32700, "Parse error"); }
    const id = typeof own(call, "id") === "string" || Number.isSafeInteger(own(call, "id")) ? call.id : null;
    if (own(call, "jsonrpc") !== "2.0" || typeof call.method !== "string") return error(id, -32600, "Invalid request");
    if (call.method !== "SendMessage") return error(id, -32601, "Only SendMessage is offered here");
    const parts = own(own(call.params, "message"), "parts");
    const jws = Array.isArray(parts) && parts.length === 1 && isObject(parts[0]) ? own(own(parts[0], "data"), "message") : null;
    if (typeof jws !== "string") return error(id, -32602, `Send one data part { "message": "<signed message>" } for ${A2A_EXTENSION}`);
    const data = await take(jws);
    return { jsonrpc: "2.0", id, result: { message: { messageId: randomUUID(), role: "ROLE_AGENT", parts: [{ data }], extensions: [A2A_EXTENSION] } } };
  }

  return serve({ port, host, name: "network" }, async (req, res) => {
    const path = req.url.split("?")[0], book = books.get(lock.domain);
    if (req.method === "GET" && path === BOOK_PATH) {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      return res.end(book.text);
    }
    const address = book.endpoint ? new URL(book.endpoint).pathname : null;
    if (req.method === "GET" && path === CARD_PATH && address) return answerJson(res, 200, agentCard({ company, endpoint: book.endpoint }));
    if (req.method !== "POST" || path !== address) return answerJson(res, 404, no("nothing here"));
    if (busy(req.socket.remoteAddress)) return answerJson(res, 429, no("too many messages, slow down"));
    const text = await readRequest(req, 128 * 1024);
    if (text === null) return answerJson(res, 413, no("too large"));
    if (/^application\/json\b/.test(req.headers["content-type"] ?? "")) return answerJson(res, 200, await overA2A(text));
    return answerJson(res, 200, await take(text.trim()));
  });
}
