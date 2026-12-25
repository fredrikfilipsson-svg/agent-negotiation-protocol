#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createBooks } from "./books.js";
import { isPractice, readBook } from "./book.js";
import { claimFolder, openLog } from "./disk.js";
import { createHome, files, readHome } from "./home.js";
import { createLock } from "./lock.js";
import { serveMcp } from "./mcp.js";
import { readRecordFile } from "./record.js";
import { runLock } from "./run.js";

const HELP = `negotiation-lock: your AI negotiates, a lock outside the AI holds the limits, a person approves.
Preview. Nobody outside has checked it yet. Do not use it for real deals.

  demo                      See a company with 95 negotiations going on, made of samples. No account.
  practice                  A lock of your own with a scripted partner to negotiate with.
  init                      Make a lock for your company:
                              --domain example.com --company "Example" --side buy|sell
                              --endpoint https://lock.example.com/negotiate   (leave out if you have no address)
  start                     Run your lock. --host 0.0.0.0 opens the network door beyond this computer.
  mcp                       The four tools for your AI assistant, over standard input and output.
  check <record.json>       Check a record. --online also compares the keys with each company's web domain.
  restored                  Say that this folder came from an older copy. Open negotiations are locked for good.

  --home <folder>           Where the lock lives. Default: ~/.negotiation-lock (practice: ~/.negotiation-lock-practice)
  --no-browser              Print the address and do not open a browser.
`;

const { values: opt, positionals: [command, file] } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries([...["domain", "company", "side", "endpoint", "home", "host", "port", "pace"].map((n) => [n, { type: "string" }]), ...["online", "no-browser", "help"].map((n) => [n, { type: "boolean" }])]),
});
const folder = resolve(opt.home ?? join(homedir(), command === "practice" ? ".negotiation-lock-practice" : ".negotiation-lock"));

function browse(url) {
  if (opt["no-browser"] || !process.stdout.isTTY) return;
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
function untilStopped(stop) {
  let going = false;
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { if (going) return; going = true; await stop(); process.exit(0); });
}
const say = (...lines) => console.log(lines.join("\n"));

function showWindow(running) {
  const first = Object.keys(running.home.passkeys()).length === 0;
  const address = `${running.window.url}/#${running.window.newCode()}`;
  say(first ? "Open your window and add your passkey (this address works once, for 10 minutes):" : "Your window:", `  ${address}`, "");
  browse(address);
}
function showAssistant(home) {
  say("Connect your AI assistant with this MCP setting:", `  ${JSON.stringify({ mcpServers: { "negotiation-lock": home.assistant } })}`, "");
}

const commands = {
  async demo() {
    const { startDemo } = await import("./demo.js");
    const demo = await startDemo({ port: Number(opt.port ?? 0), pace: Number(opt.pace ?? 2500) });
    say("A company with 95 negotiations, scripted on both sides, signed by real locks. See it here:", `  ${demo.url}`, "", "Ctrl+C ends it and deletes everything it made.");
    browse(demo.url);
    untilStopped(demo.stop);
  },
  async practice() {
    const { PARTNER, freePort, runPartner } = await import("./practice.js");
    if (!existsSync(files(folder).settings)) {
      const ports = { network: await freePort(), ai: await freePort(), window: await freePort() };
      createHome(folder, { domain: "you.localhost", company: opt.company ?? "Your company", side: opt.side ?? "buy", endpoint: "http://you.localhost/negotiate", ports, peers: { [PARTNER]: await freePort() } });
    }
    if (!isPractice(readHome(folder).domain)) throw new Error("This folder holds a real lock. Practice needs a folder of its own.");
    const mine = await runLock(folder);
    // The partner is made new each time; an open negotiation with an earlier one cannot go on.
    const { rmSync } = await import("node:fs");
    rmSync(join(folder, "practice-partner"), { recursive: true, force: true });
    mine.lock.wakeFromBackup();
    const partner = await runPartner(folder, mine, () => {});
    say("Practice: the partner is a script, no deal here is real.", "");
    mine.service.offered = { from: PARTNER, invite: partner.invite() };
    showWindow(mine);
    showAssistant(mine.home);
    untilStopped(async () => { await partner.stop(); await mine.stop(); });
  },
  init() {
    if (!opt.domain || !opt.company || !opt.side) throw new Error('Say who you are: --domain example.com --company "Example" --side buy (or sell)');
    if (isPractice(opt.domain)) throw new Error("Names ending in .localhost are for practice. Use: negotiation-lock practice");
    const f = createHome(folder, { domain: opt.domain, company: opt.company, side: opt.side, endpoint: opt.endpoint ?? "" });
    say(`Your lock is in ${folder}.`, "", "1. Write your items and limits in", `     ${f.limits}`, "2. Run: negotiation-lock start, and add your passkey in the window.", "3. Put this file on your website, exactly as it is, as", `     https://${opt.domain}/.well-known/negotiation-lock.json`, `     ${f.book}`, "   Do it again after each new passkey.", "", "Run the lock as a user your AI cannot act as. The AI needs only ai.json.");
  },
  async start() {
    const running = await runLock(folder, { host: opt.host });
    say(`${running.home.company} (${running.home.domain}). Preview, not for real deals.`, "");
    showWindow(running);
    showAssistant(running.home);
    say(running.home.book().endpoint ? `Other companies reach you at ${running.home.book().endpoint}, which must lead to port ${running.network.port} here.` : "You have no address of your own, so this lock fetches answers from the other side.");
    const shown = await running.checkPublished();
    say(shown.ok ? "Your website shows the right key file." : `Not ready for others yet: ${shown.why}`);
    untilStopped(running.stop);
  },
  mcp() {
    const path = files(folder).ai;
    serveMcp({ access: () => JSON.parse(readFileSync(path, "utf8")) });
  },
  async check() {
    if (!file) throw new Error("Which record? negotiation-lock check record.json");
    if (statSync(file).size > 32 * 1024 * 1024) throw new Error("That file is too large to be a record.");
    const r = readRecordFile(readFileSync(file));
    if (!r.ok) { say(`NOT VALID: ${r.why}`); process.exitCode = 1; return; }
    say(`VALID: ${r.result}`, "", `Between    ${Object.entries(r.companies).map(([d, n]) => `${d} (calls itself ${n})`).join(" and ")}`, `Messages   ${r.messages}, each signed, none missing`);
    if (r.terms) {
      say(`Length     ${r.terms.term_months} months`, ...r.terms.lines.map((l) => `Item       ${l.quantity} x ${l.text}, ${r.terms.currency} ${l.price} for each ${l.unit}, ${l.per === "once" ? "once" : `each ${l.per}`}`));
    }
    if (!opt.online) return say("", "The keys are the ones inside the record. To compare them with each company's web domain, add --online.");
    say("");
    for (const [domain, text] of Object.entries(r.books)) {
      try {
        const now = await createBooks({ domain: "nobody.invalid", own: () => null }).fetchBook(domain), then = readBook(text, domain);
        const missing = Object.entries(then.keys).filter(([kid, k]) => now.keys[kid]?.x !== k.x);
        say(missing.length ? `${domain}: does NOT show key ${missing[0][0]} from this record` : `${domain}: shows the same keys today`);
        if (missing.length) process.exitCode = 1;
      } catch (e) { say(`${domain}: ${e.message}`); process.exitCode = 1; }
    }
  },
  restored() {
    const release = claimFolder(folder);
    try {
      const home = readHome(folder), disk = openLog(home.files.log);
      const lock = createLock({ domain: home.domain, company: home.company, kid: home.kid, key: home.key, policy: home.policy, books: () => null, store: disk });
      lock.replay(disk.entries);
      lock.wakeFromBackup();
      disk.close();
      say("Done. Negotiations that were open sign nothing more. The lock asks the other side how each one ended.");
    } finally { release(); }
  },
};

if (opt.help || !command || !Object.hasOwn(commands, command)) {
  console.log(HELP);
  process.exitCode = opt.help || !command ? 0 : 2;
} else {
  try { await commands[command](); } catch (e) { console.error(e.message); process.exit(1); }
}
