// The window: signing in, the frame, and which page is on it. The pages draw; the lock decides.
import { $, $$, call, h, icon, phone, still } from "/dom.js";
import { drawConnect } from "/connect.js";
import { dealKey, dealTitle, drawDeal } from "/deal.js";
import { drawMap, drawWall } from "/map.js";
import { face, gapOn, LENS, moment, readAll, S, SLOTS, talkOf, timeOf, waiting, weighted } from "/model.js";
import { drawStopped, stoppedTitle } from "/stopped.js";
import { approveWin, close, endWin, findWin, goOn, keyWin, limitsWin, newWin, plainly, recordWin } from "/windows.js";

const main = document.getElementById("main"), app = document.getElementById("app");
const kept = (name) => { try { return localStorage.getItem(name); } catch { return null; } }, keep = (name, value) => { try { localStorage.setItem(name, value); } catch { /* not kept */ } };
S.ai = Math.min(3, Math.max(0, Number(kept("ai")) || 0));

// ---- Day and night ----

const darkOutside = matchMedia("(prefers-color-scheme: dark)");
const setLook = () => { document.documentElement.dataset.theme = kept("look") ?? (darkOutside.matches ? "dark" : "light"); };
setLook();
darkOutside.addEventListener("change", () => { setLook(); if (S.state) show(); });

// ---- Passkeys ----

const bytes = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
S.ask = (name, body) => call(name, body, { "x-pass": sessionStorage.getItem("pass") ?? "" });
S.touch = async (challenge) => {
  const allow = S.about.passkeys.filter((id) => id !== "practice").map((id) => ({ type: "public-key", id: bytes(id) }));
  const c = await navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: "localhost", allowCredentials: allow, userVerification: "required", timeout: 120_000 } });
  return { credential: text(c.rawId), auth: text(c.response.authenticatorData), client: text(c.response.clientDataJSON), sig: text(c.response.signature) };
};
async function addPasskey(code, label) {
  const begin = await call("passkey-ask", { code, pass: sessionStorage.getItem("pass") });
  if (!begin.ok) throw new Error(begin.why);
  const c = await navigator.credentials.create({ publicKey: {
    challenge: bytes(begin.challenge), rp: { id: "localhost", name: "Negotiation lock" },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${S.about.domain}, ${label}`, displayName: label },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { userVerification: "required", residentKey: "preferred" }, attestation: "none", timeout: 120_000,
  } });
  const r = await call("passkey-new", { challenge: begin.challenge, client: text(c.response.clientDataJSON), auth: text(c.response.getAuthenticatorData()), key: text(c.response.getPublicKey()), credential: text(c.rawId), label });
  if (!r.ok) throw new Error(r.why);
  sessionStorage.setItem("pass", r.pass);
  S.about = await call("start");
}

/** `code` came with the address from the terminal; it leaves the address bar at once. */
function gate(code = "") {
  close();
  app.classList.add("closed");
  const problem = h("p.trouble", { role: "alert", hidden: true }), first = !S.about.passkeys.length;
  const go = (words, id, run) => h("button.btn.main1", { type: "button", id, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; problem.hidden = true; try { await run(); await start(); } catch (error) { problem.textContent = plainly(error); problem.hidden = false; b.disabled = false; } } }, words);
  const a = h("input", { id: "code", autocomplete: "off", value: code }), b = h("input", { id: "label", value: "My passkey", maxlength: 60 });
  main.replaceChildren(h("section.gate", {}, h("span.key1", {}, icon("touch", 44, 1.5)), h("h1", {}, first ? "Only you can approve a deal" : S.about.company), h("p", {}, first ? "Your fingerprint, face or security key signs each approval. Your AI cannot." : "Your AI negotiates. You decide."),
    first ? h("div.form", {}, h("label", {}, "Code from the terminal", a), h("label", {}, "Name for this passkey", b)) : null,
    first ? go("Add my passkey", "add", () => addPasskey(a.value.trim(), b.value.trim())) : go("Open with your passkey", "enter", async () => { const { challenge } = await call("login-ask"), r = await call("login", { challenge, answer: await S.touch(challenge) }); if (!r.ok) throw new Error(r.why); sessionStorage.setItem("pass", r.pass); }), problem));
}

// ---- The frame ----

const PLACES = [["map", "map", "Negotiations"], ["deal", "rope", "One deal"], ["stopped", "shield", "Stopped"], ["connect", "plug", "Connect"]];
function frame() {
  const n = waiting().length, held = S.talks.filter((t) => t.state === "person").length, on = S.view === "wall" ? "map" : S.view;
  const item = ([v, picture, name], label) => h("button", { type: "button", class: on === v ? "on" : null, "aria-current": on === v ? "page" : null, title: label ? null : name, "aria-label": name, "data-k": `${label ? "dock" : "rail"} ${v}`, onclick: () => S.go(v) }, icon(picture, 20), label ? h("span", {}, name) : null, v === "map" && n + held ? h("i.n", {}, n + held) : null);
  $("#rail").replaceChildren(...PLACES.map((p) => item(p)), h("span.gap"), h("button", { type: "button", id: "limits", title: "Your limits", "aria-label": "Your limits", "data-k": "limits", onclick: () => limitsWin(null) }, icon("limits", 20)),
    ...(S.about.sample ? [] : [h("button", { type: "button", id: "key", title: "Add a passkey", "aria-label": "Add a passkey", "data-k": "key", onclick: () => keyWin(addPasskey) }, icon("touch", 20))]));
  $("#dock").replaceChildren(...PLACES.map((p) => item(p, true)));
  $("#company").textContent = S.about.company;
  $("#tools").replaceChildren(h("button", { type: "button", id: "find", title: "Find a negotiation ( / )", "aria-label": "Find a negotiation", "data-k": "find", onclick: findWin }, icon("find")), lookButton(null));
  $("#preview").textContent = S.about.sample ? "Sample figures" : "Preview, not for real deals";
}
/** What stands in the bar on a computer has its place in the head of a page on a phone. */
const lookButton = (cls) => { const dark = document.documentElement.dataset.theme === "dark"; return h("button", { type: "button", class: cls, title: dark ? "Day" : "Night", "aria-label": dark ? "Day colours" : "Night colours", "data-k": "look", onclick: () => { keep("look", dark ? "light" : "dark"); setLook(); show(); } }, icon(dark ? "sun" : "moon")); };
const tool = (name, picture, run) => (phone() ? h("button.btn.icon", { type: "button", "aria-label": name, "data-k": `tool ${picture}`, onclick: run }, icon(picture)) : null);
const head = (title, right, left) => h("header.head", {}, left ?? h("img.mark", { src: "/mark.svg", alt: "" }), h("h1", {}, title), h("div.r", {}, right));
const button = (words, props, ...more) => h("button.btn", { type: "button", ...props }, ...more, words);
const publishing = () => (S.state.published && !S.state.published.ok ? h("p.note.top", {}, S.state.published.why) : null);

S.talkOf = talkOf;
S.go = (view, id) => { if (id) S.id = id; const to = view === "deal" ? `deal-${S.id ?? ""}` : view; if (location.hash.slice(1) === to) show(); else location.hash = to; };
/** Draws the page again and gives the focus back to what had it. */
function show() {
  const k = document.activeElement?.dataset?.k, at = location.hash.slice(1) || "map";
  stopPlay(); S.hover = false; S.settle = null; draw = null;
  if (at.startsWith("deal-")) { S.view = "deal"; S.id = talkOf(at.slice(5)) ? at.slice(5) : null; } else S.view = ["map", "wall", "stopped", "connect"].includes(at) ? at : "map";
  if (S.view === "deal" && !talkOf(S.id)) S.id = (waiting()[0] ?? S.talks[0])?.id ?? null;
  frame();
  ({ map: overview, wall: overview, deal, stopped, connect })[S.view]();
  if (k && !S.window) $(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}

// ---- The map and the wall ----

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
function sayNow() {
  const n = waiting().length, stoppedAt = S.talks.filter((t) => t.state === "person"), open1 = S.talks.filter((t) => !["signed", "ended"].includes(t.state)).length;
  if (!S.talks.length) return "No negotiations yet.";
  const worst = S.groups.map((g) => [g, weighted(S.talks.filter((t) => t.group === g && t.state !== "ended"), (t) => gapOn(t, SLOTS))]).filter(([, v]) => v !== null).sort((a, b) => b[1] - a[1])[0];
  const far = worst && worst[1] > 8 ? ` ${worst[0]} is far apart.` : "";
  if (n) return `${WORDS[n] ?? n} deal${n === 1 ? "" : "s"} wait${n === 1 ? "s" : ""} for your yes.${far}`;
  if (stoppedAt.length) return `Your AI is stopped with ${stoppedAt[0].name}${stoppedAt.length > 1 ? ` and ${stoppedAt.length - 1} more` : ""}.`;
  return open1 ? `${WORDS[open1] ?? open1} negotiation${open1 === 1 ? "" : "s"} going on.${far}` : S.talks.length === 1 ? (S.talks[0].state === "signed" ? `Agreed with ${S.talks[0].name}.` : `The negotiation with ${S.talks[0].name} has ended.`) : `All ${S.talks.length} negotiations have ended.`;
}
let draw = null, playing = 0;
const few = () => S.talks.length < 6; // a wall needs more than a handful of tiles
const mainPress = () => { const next = waiting()[0] ?? S.talks.find((t) => t.state === "person"); return next ? button(`Open ${next.name.length > 20 ? `${next.name.slice(0, 19)}…` : next.name}`, { class: "main1", "data-k": "next", onclick: () => S.go("deal", next.id) }) : button("New negotiation", { class: "main1", "data-k": "new1", onclick: newWin }); };
function overview() {
  const words = sayNow(), seg = (label, list) => h("div.seg", { role: "group", "aria-label": label }, list.map(([k, picture, name, on, run]) => h("button", { type: "button", "data-k": `seg ${k}`, "aria-pressed": String(on), onclick: run }, picture && icon(picture, 16), name)));
  const range = h("input", { type: "range", id: "day", min: 0, max: SLOTS, step: 0.02, value: S.day, "aria-label": "Moment", oninput: (e) => { stopPlay(); setDay(Number(e.target.value)); } });
  const stage = h("div.stage", { id: "stage" }), some = S.talks.length > 0;
  main.replaceChildren(...[head(phone() ? "Agent negotiations" : words, [tool("Find a negotiation", "find", findWin), h("button.btn.icon", { type: "button", id: "new", "aria-label": "New negotiation", title: "New negotiation", "data-k": "new", onclick: newWin }, icon("plus")), mainPress()]), h("p.say1", {}, words), publishing(),
    some && h("div.bar", {}, few() ? h("span") : seg("View", [["map", "map", "Map", S.view === "map", () => S.go("map")], ["wall", "wall", "Wall", S.view === "wall", () => S.go("wall")]]), seg("Measure", Object.entries(LENS).map(([k, l]) => [k, phone() ? null : l.icon, l.name, S.lens === k, () => { S.lens = k; show(); }]))),
    stage, some && h("div.foot", {}, h("div.play", {}, h("button", { type: "button", id: "play", "aria-label": "Replay", "data-k": "play", onclick: play }, icon("play", 16)), range, h("output", { id: "dayout" })), h("div.scale", {}, h("span", {}, LENS[S.lens].ends[0]), h("i"), h("span", {}, LENS[S.lens].ends[1])), h("div.key", {}, h("i"), "Waits for you")), h("div.act", {}, mainPress())].filter(Boolean));
  if (!some) return empty(stage);
  draw = S.view === "map" || few() ? drawMap(stage) : drawWall(stage);
  setDay(S.day);
}
function empty(stage) {
  const o = S.state.offered;
  stage.replaceChildren(h("div.empty", {}, h("span.key1", {}, icon("map", 44, 1.3)), h("b", {}, o ? `${o.name ?? "A practice partner"} is waiting for you` : "Invite the first company"), h("p", {}, o ? "It is a script that negotiates back, so you can try everything. No deal with it is real." : "Send it an invitation, or open one you received."), button(o ? "Start practising" : "New negotiation", { class: "main1", id: "begin", onclick: newWin })));
}
function setDay(d, mix = 1) {
  S.day = d;
  const r = $("#day");
  if (!r || !draw) return;
  r.value = d; r.style.setProperty("--p", `${(d / SLOTS) * 100}%`);
  $("#dayout").textContent = d >= SLOTS ? "Now" : moment(timeOf(d));
  r.setAttribute("aria-valuetext", $("#dayout").textContent);
  draw(d, mix);
}
function stopPlay() { cancelAnimationFrame(playing); playing = 0; const b = $("#play"); if (b) { b.replaceChildren(icon("play", 16)); b.setAttribute("aria-label", "Replay"); } }
function play() {
  if (playing) return stopPlay();
  const from = S.day >= SLOTS ? 0 : S.day, t0 = performance.now(), length = (SLOTS - from) * 430;
  $("#play").replaceChildren(icon("pause", 16)); $("#play").setAttribute("aria-label", "Pause");
  const step = (now) => { const f = Math.min(1, (now - t0) / length); setDay(from + (SLOTS - from) * f); if (f < 1) playing = requestAnimationFrame(step); else { stopPlay(); later(); } };
  playing = requestAnimationFrame(step);
}
/** Something changed: what moved slides to where it now stands. */
function slide() {
  const words = sayNow(), k = document.activeElement?.dataset?.k;
  frame();
  $(".head h1").textContent = phone() ? "Agent negotiations" : words; $(".say1").textContent = words;
  for (const el of [$(".head .main1"), $(".act .main1")]) el?.replaceWith(mainPress());
  draw = S.view === "map" || few() ? drawMap($("#stage")) : drawWall($("#stage"));
  if (k) $(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  if (still() || S.view === "wall") return setDay(SLOTS);
  const mine = draw, t0 = performance.now(), step = (now) => { if (draw !== mine || playing || S.day < SLOTS) return; const f = Math.min(1, (now - t0) / 700); setDay(SLOTS, f < 1 ? 1 - (1 - f) ** 3 : 1); if (f < 1) requestAnimationFrame(step); };
  setDay(SLOTS, 0.001);
  requestAnimationFrame(step);
}

// ---- One deal ----

let drawnDeal = { key: "", id: null, last: null };
function deal() {
  const t = talkOf(S.id);
  if (!t) { main.replaceChildren(head("One deal", []), h("div.stage", { id: "stage" })); return empty($("#stage")); }
  const words = dealTitle(t), check = (on) => button("Check the record", { class: on ? "main1" : null, "data-k": "check", id: "check", onclick: () => recordWin(t, false) });
  const first = () => (t.state === "ready" ? button("Approve", { class: "main1", id: "yes", "data-k": "yes", onclick: () => approveWin(t) }) : ["signed", "ended", "unknown"].includes(t.state) ? check(true) : button(t.state === "person" ? "Look at the limits" : "Your limits", { class: "main1", id: "look", "data-k": "look1", onclick: () => limitsWin(t) }));
  const more = [t.askable && t.state !== "ready" && ["Approve their offer", () => approveWin(t)], t.s.held && ["Not this one, let my AI go on", () => goOn(t)], t.state === "ready" && ["Your limits", () => limitsWin(t)], !["signed", "ended", "unknown"].includes(t.state) && ["Check the record", () => recordWin(t, false)], t.s.result === "open" && t.s.turn === "us" && ["End without a deal", () => endWin(t)]].filter(Boolean);
  const list = h("div.menu", { role: "menu", hidden: true }, more.map(([name, run]) => h("button", { type: "button", role: "menuitem", onclick: () => { list.hidden = true; run(); } }, name)));
  const dots = more.length ? h("div.more", {}, h("button.btn.icon", { type: "button", id: "more", "aria-label": "More", "aria-haspopup": "menu", "data-k": "more", onclick: () => { list.hidden = !list.hidden; if (!list.hidden) $("button", list).focus(); } }, icon("more")), list) : null;
  const notes = [t.s.checking && "Just started again. Asking the other side where you left off.", t.s.problem && `Not delivered yet, trying again: ${t.s.problem}`].filter(Boolean);
  const stage = h("div.stage", { id: "stage" });
  main.replaceChildren(...[head(phone() ? t.name : words, [dots, first()], [h("button.btn.icon", { type: "button", "aria-label": "Back to all negotiations", "data-k": "back", onclick: () => S.go("map") }, icon("back")), face(t)]), h("p.say1", {}, words), ...notes.map((x) => h("p.note.top", {}, x)), stage, h("div.act", {}, first())].filter(Boolean));
  const same = drawnDeal.id === t.id, key = dealKey(t), last = drawDeal(stage, t, same ? drawnDeal.last : S.fresh === t.id ? 0 : null);
  if (S.fresh === t.id) S.fresh = null;
  drawnDeal = { id: t.id, key, last: last ?? 0 };
}
function stopped() { const words = stoppedTitle(); main.replaceChildren(head(phone() ? "Stopped" : words, []), h("p.say1", {}, words), h("div.stage", { id: "stage" })); if (S.talks.length) drawStopped($("#stage")); else empty($("#stage")); }
function connect() { const words = "Your AI talks. Your computer keeps the key."; main.replaceChildren(head(phone() ? "Connect" : words, phone() ? [lookButton("btn icon"), tool("Your limits", "limits", () => limitsWin(null)), S.about.sample ? null : tool("Add a passkey", "touch", () => keyWin(addPasskey))] : []), h("p.say1", {}, words), h("div.stage", { id: "stage" })); drawConnect($("#stage")); }

// ---- News from the lock ----

/** Draws what changed, unless the person is watching a replay or an earlier day, or has a window open: then
 *  when they are done. Pointing at the picture holds it for a moment only, since a mouse may rest there for an hour. */
let owed = false, held = 0;
const HOLD = 3000;
function later() {
  if (!owed && !S.news) return;
  const pointing = S.hover || document.activeElement?.id === "day";
  if (pointing && !held) { held = Date.now(); setTimeout(later, HOLD + 20); }
  if ((pointing && Date.now() - held < HOLD) || playing || S.window || (["map", "wall"].includes(S.view) && S.day < SLOTS) || !$(".menu[hidden]") && $(".menu")) { owed = true; S.settle = () => setTimeout(later, 60); return; }
  owed = S.news = false; held = 0;
  if (S.view === "deal") { const t = talkOf(S.id); frame(); if (!t || dealKey(t) !== drawnDeal.key) show(); } else if (["map", "wall"].includes(S.view) && $("#day")) slide(); else show();
}
S.loadLimits = async () => { const r = await S.ask("limits"); if (r.ok) { S.limits = r.limits; S.connect = r.connect; } return r; };
async function take(state) { S.state = state; readAll(); S.news = true; S.onNews?.(); }
/** After the person did something: take it in at once. */
S.refresh = async () => { const r = await S.ask("state"); if (r.status === 401) return gate(); if (r.ok) { await take(r); show(); S.news = owed = false; held = 0; } };

let running = false;
async function start() {
  const l = await S.loadLimits(), first = l.status === 401 ? l : await S.ask("state");
  if (first.status === 401) return gate();
  app.classList.remove("closed");
  await take(first); S.news = false; show();
  if (running) return;
  running = true;
  for (;;) {
    try {
      const next = await S.ask("state", { since: S.state.version });
      if (next.status === 401) break;
      if (next.ok && next.version !== S.state.version) { if (next.version !== S.state.version) await S.loadLimits(); await take(next); later(); } else if (!next.ok) throw new Error(next.why);
      $("#gone").hidden = true;
    } catch { $("#gone").hidden = false; await new Promise((done) => setTimeout(done, 2000)); }
  }
  running = false;
  gate();
}

addEventListener("hashchange", () => { if (S.state && !app.classList.contains("closed")) { close(); show(); } });
addEventListener("click", (e) => { if (!e.target.closest?.(".more")) for (const m of $$(".menu")) m.hidden = true; }, true);
addEventListener("keydown", (e) => {
  if (S.window || app.classList.contains("closed") || e.metaKey || e.ctrlKey || e.altKey || e.target.matches?.("input,textarea")) return;
  if (e.key === "/") { e.preventDefault(); findWin(); }
  if (e.key === "Escape") for (const m of $$(".menu:not([hidden])")) { m.hidden = true; $("#more")?.focus(); }
});
let size = `${innerWidth}x${innerHeight}`, wait = 0;
addEventListener("resize", () => { clearTimeout(wait); wait = setTimeout(() => { const now = `${innerWidth}x${innerHeight}`; if (now !== size && S.state && !app.classList.contains("closed")) { size = now; if (!S.window) show(); else S.news = owed = true; } }, 120); });
addEventListener("pointerup", () => setTimeout(later, 80));

S.about = await call("start");
document.title = `${S.about.company}, agent negotiations`;
const code = /^#[0-9a-f]{10}$/.test(location.hash) ? location.hash.slice(1) : "";
if (code) history.replaceState(null, "", "/");
if (S.about.sample || (sessionStorage.getItem("pass") && S.about.passkeys.length)) await start(); else gate(code);
