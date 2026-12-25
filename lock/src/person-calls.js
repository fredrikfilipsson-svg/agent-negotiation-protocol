// What a person inside the window may ask for. The real window and the demo offer the same calls; who may make them,
// and whose touch counts, is decided by the door in front.
import { readInvite } from "./book.js";
import { readPolicy } from "./policy.js";
import { tryRecord } from "./record.js";
import { isDomain, no } from "./wire.js";

/** `version` = how often something changed; `more` = what else the state shows. */
export function personCalls({ service, home, version, more = () => ({}) }) {
  const { person, news, lock } = service;
  const ours = (session, fn) => (lock.session(session) ? fn(lock.record(session)) : no("no such session"));
  return {
    state: async ({ since }) => {
      if (since === version()) await new Promise((done) => { const end = () => { clearTimeout(t); news.off("change", end); done(); }; const t = setTimeout(end, 20_000); news.on("change", end); });
      return { ok: true, version: version(), sessions: person.view(), invites: person.invites(), published: service.published ?? null, offered: service.offered ?? null, ai: service.aiSeen ?? null, ...more() };
    },
    limits: () => ({ ok: true, limits: home.policy, file: home.files?.limits ?? null, connect: home.assistant ?? null }),
    invite: ({ to }) => (isDomain(to) && to !== home.domain && to.endsWith(".localhost") === home.domain.endsWith(".localhost") ? person.invite(to) : no("write the other company's web domain, such as example.com")),
    withdraw: ({ code }) => person.withdraw(code),
    open: ({ invite }) => { const i = readInvite(invite); return i ? person.open(invite, i.from) : no("this is not an invitation"); },
    ask: ({ session }) => person.ask(session),
    close: ({ session }) => person.close(session),
    "go-on": ({ session }) => person.goOn(session),
    resume: ({ peer }) => person.resume(String(peer)),
    test: ({ offer }) => person.test(offer),
    record: ({ session }) => ours(session, (record) => ({ ok: true, record })),
    check: ({ session, change }) => ours(session, (record) => tryRecord(record, change === true)),
  };
}

/** New limits as the window sends them, read as strictly as the file. */
export function newLimits(limits) {
  try { return { ok: true, limits: readPolicy(structuredClone(limits)) }; } catch (e) { return no(e.message.replace(/^Your limits: /, "")); }
}
