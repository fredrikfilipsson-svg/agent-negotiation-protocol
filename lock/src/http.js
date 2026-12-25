// The little that the three doors share.
import http from "node:http";

export function answerJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(value));
}

/** The whole request as text, or null when it is larger than `most`. */
export async function readRequest(req, most) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > most) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/**
 * `alsoSix` takes the same port on ::1 as well. Browsers may read "localhost" as either, and whoever holds the other one
 * could show a false window under the lock's own name.
 */
export async function serve({ port, host, name, alsoSix = false }, handle) {
  const first = await listen({ port, host, name }, handle);
  if (!alsoSix) return first;
  try {
    const second = await listen({ port: first.port, host: "::1", name }, handle);
    return { port: first.port, close: async () => { await first.close(); await second.close(); } };
  } catch (e) {
    if (["EADDRNOTAVAIL", "EAFNOSUPPORT", "EINVAL"].includes(e.code)) return first; // no IPv6 on this computer
    await first.close();
    throw e;
  }
}

function listen({ port, host, name }, handle) {
  const server = http.createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 16 * 1024 }, (req, res) => {
    Promise.resolve(handle(req, res)).catch((e) => {
      // What went wrong stays here; the caller learns only that it did.
      console.error(`${name}: ${e.message}`);
      if (!res.headersSent) answerJson(res, 500, { ok: false, why: "this lock has a problem" });
      else res.destroy();
    });
  });
  server.maxConnections = 200;
  return new Promise((done, fail) => {
    server.once("error", (e) => fail(e.code === "EADDRINUSE" ? new Error(`Port ${port} is already in use, so the ${name} door cannot open.`) : e));
    server.listen(port, host, () => done({ port: server.address().port, close: () => new Promise((end) => { server.close(end); server.closeAllConnections(); }) }));
  });
}

/** True when `who` has asked more than `most` times in the last `span`. */
export function limiter(most, span) {
  const seen = new Map();
  let since = Date.now();
  return (who) => {
    if (Date.now() - since > span) { seen.clear(); since = Date.now(); }
    seen.set(who, (seen.get(who) ?? 0) + 1);
    return seen.get(who) > most;
  };
}
