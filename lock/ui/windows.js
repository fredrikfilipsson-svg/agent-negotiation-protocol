// The windows a person opens: a message, the approval, the record, the limits, a new negotiation, the list of all.
import { $, $$, copyButton, download, exact, h, icon, money, phone, round, still, total } from "/dom.js";
import { clockName, dayName, face, LENS, S, stateWords, tick, whyLine, whyWords } from "/model.js";

const host = document.getElementById("win");
let back = null;
const PER = { year: "a year", month: "a month", once: "once" };
export const plainly = (e) => (e.name === "NotAllowedError" ? "The passkey was not used. Try again." : e.message);

export function open({ title, line, body, foot = [], width = 520 }) {
  back ??= document.activeElement;
  const name = h("h2", { id: "wintitle" }, title);
  const box = h("section.win", { role: "dialog", "aria-modal": "true", "aria-labelledby": "wintitle", style: { "--w": `${width}px` } }, h("button.x", { type: "button", "aria-label": "Close", onclick: close }, icon("x")), h("header", {}, name, line && h("p", {}, line)), h("div.b", {}, body), h("p.trouble", { role: "alert", hidden: true }), foot.filter(Boolean).length ? h("footer", {}, foot) : null);
  host.replaceChildren(h("div.scrim", { onmousedown: (e) => { if (e.target === e.currentTarget) close(); } }, box));
  S.window = true; S.onNews = null;
  (phone() ? $(".x", box) : $("input,textarea,footer .main1", box) ?? $(".x", box)).focus({ preventScroll: true });
}
export function close() {
  if (!S.window) return;
  host.replaceChildren(); S.window = false; S.onNews = null;
  const to = back?.isConnected ? back : back?.dataset?.k && $(`[data-k="${CSS.escape(back.dataset.k)}"]`);
  to?.focus?.({ preventScroll: true }); back = null;
}
const trouble = (words) => { const p = $(".win .trouble"); if (p) { p.textContent = words; p.hidden = !words; } };
addEventListener("keydown", (e) => {
  if (!S.window) return;
  if (e.key === "Escape") { e.preventDefault(); return close(); }
  if (e.key !== "Tab") return;
  const f = $$(".win button,.win input,.win textarea,.win a").filter((b) => !b.disabled && b.offsetParent);
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
});
/** A button that does one thing with the lock, says what went wrong, and never runs twice. */
const press = (words, props, run) => h("button.btn", { type: "button", ...props, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; trouble(""); try { await run(b); } catch (error) { trouble(plainly(error)); } b.disabled = false; } }, words);
const must = async (name, body) => { const r = await S.ask(name, body); if (!r.ok) throw new Error(r.why); return r; };
const act = async (name, body) => { const r = await must(name, body); await S.refresh(); return r; };

// ---- One message ----

export function messageWin(t, i) {
  const m = t.s.messages[i], us = m.from === "us", who = us ? "Your" : `${t.name}'s`, at = Date.parse(m.at), l = S.limits;
  const seen = t.s.messages.map((x, k) => k).filter((k) => ["offer", "say", "approve", "close"].includes(t.s.messages[k].type)), here = seen.indexOf(i);
  const previous = t.s.messages.slice(0, i).findLast((x) => x.type === "offer" && x.from === m.from), before = previous && t.figure(previous.terms), step = m.type === "offer" && before ? Math.abs(t.figure(m.terms) / before - 1) * 100 : null;
  const words = {
    offer: () => h("ul.plainlist", {}, m.terms.lines.slice(0, 4).map((x) => h("li", {}, `${exact(x.quantity)} × ${x.text}, ${money(m.terms.currency, x.price)} ${PER[x.per]}`)), m.terms.lines.length > 4 && h("li", {}, `${m.terms.lines.length - 4} more items`), h("li", {}, `${m.terms.term_months} months`), m.terms.conditions.map((c) => h("li", {}, c.id.replaceAll("-", " ")))),
    say: () => h("p.quoted", {}, m.text ?? m.untrusted_text), approve: () => h("p", {}, "A person touched their passkey for exactly this offer."), close: () => h("p", {}, "No deal."),
  }[m.type]();
  const checks = m.type === "offer" && us ? ["Within your limits", step === null ? "Your opening price" : `Step of ${step < 0.05 ? "0" : step.toFixed(1)}%, ${Number((Number(l.step) * 100).toFixed(2))}% allowed`, "Quantity and length", "Only your clauses"] : us ? ["It was your turn", "Nothing hidden in the text", "Follows the last message"] : [`Signed by ${t.domain}`, "Follows the last message", "Nothing hidden in the text"];
  const title = { offer: () => `${us ? "Your AI" : t.name} offered ${t.price(m.terms)}`, say: () => `${us ? "Your AI" : `${t.name}'s AI`} wrote`, approve: () => (us ? "You said yes" : `A person at ${t.name} said yes`), close: () => `${us ? "Your side" : t.name} ended it` }[m.type]();
  const go = (label, k) => seen[k] !== undefined && k >= 0 && h("button.btn", { type: "button", onclick: () => messageWin(t, seen[k]) }, label);
  open({ title, line: `${dayName(at)}, ${clockName(at)}`, width: 860, foot: [go("Previous", here - 1), go("Next", here + 1)], body: h("div.three", {},
    h("div", {}, h("b", {}, m.type === "approve" ? "What was approved" : `${who} AI wrote`), words), icon("right", 22), h("div", {}, h("b", {}, `${us ? "Your lock checked" : "Your lock checked too"}`), h("ul.ticks", {}, checks.map(tick))), icon("right", 22),
    h("div", {}, h("b", {}, `Signed and ${us ? "sent" : "kept"}`), h("p.code", {}, m.signature.slice(0, 43)))) });
}
export function stopsWin(t, list) {
  open({ title: list.length > 1 ? `The lock stopped ${list.length} tries` : whyWords(list[0].why), line: "Nothing was signed and nothing was sent.", width: 520, body: h("div.list", {}, list.map((r) => h("div.item", {}, h("span.dot", {}, icon("shield", 16, 2)), h("div", {}, h("b", {}, whyWords(r.why)), h("p.mut", {}, whyLine(r.why, r.tried))), h("span.mut", {}, `${dayName(Date.parse(r.at))}, ${clockName(Date.parse(r.at))}`)))), foot: [h("button.btn.main1", { type: "button", onclick: () => limitsWin(t) }, t.state === "person" ? "Look at the limits" : "Your limits")] });
}

// ---- Approving: terms from the signed offer, exactly as they stand in it ----

export async function approveWin(t) {
  const a = await S.ask("ask", { session: t.id });
  if (!a.ok) return open({ title: "Nothing to approve now", line: capitalize(a.why), width: 440 });
  const { terms, clauses } = a, one = terms.lines.length === 1 ? terms.lines[0] : null, missing = clauses.some((c) => c.text === null), end = Date.parse(terms.expires);
  const touch = h("div.touch", { id: "touch" }, icon("touch", 44, 1.5));
  open({
    title: `Approve the deal with ${t.name}?`, line: "Only a person can. Your AI has no way to press this.", width: 560,
    body: [touch, one ? h("div.sum", {}, sumBox(`Price a ${one.unit}, ${PER[one.per]}`, money(terms.currency, one.price)), sumBox("Quantity", exact(one.quantity)), sumBox(`${terms.term_months} months in all`, money(terms.currency, total(terms))))
      : [h("div.lines", {}, terms.lines.map((l) => h("div", {}, h("span", {}, l.text), h("b", {}, `${exact(l.quantity)} × ${money(terms.currency, l.price)}`, h("small", {}, ` ${PER[l.per]}`))))), h("div.sum.two", {}, sumBox("Length", `${terms.term_months} months`), sumBox("In all", money(terms.currency, total(terms))))],
    h("div.clauses", {}, one && h("p", {}, h("b", {}, "Item"), one.text), clauses.map((c) => h("p", { class: c.text === null ? "bad" : null }, h("b", {}, c.id.replaceAll("-", " ")), c.text ?? "You do not hold the text of this clause, so this offer cannot be approved.")), h("p", {}, h("b", {}, "Signed by"), t.domain), h("p", {}, h("b", {}, "Offer stands until"), `${dayName(end)}, ${clockName(end)}`)),
    a.warning && h("p.note.stop", { role: "alert" }, `Outside your own limits: ${whyWords(a.warning).toLowerCase()}.`)],
    foot: [h("button.btn", { type: "button", onclick: close }, "Not yet"), press("Use your fingerprint", { id: "approve", class: "main1", disabled: missing }, async () => {
      const answer = S.about.sample ? null : await S.touch(a.challenge);
      touch.classList.add("go");
      const r = await S.ask("approve", { session: t.id, want: a.want, answer });
      if (!r.ok) { touch.classList.remove("go"); throw new Error(r.why); }
      if (S.about.sample && !still()) await new Promise((done) => setTimeout(done, 900));
      await S.refresh();
      sealsWin(t.id);
    })],
  });
}
const sumBox = (name, value) => h("div", {}, h("span", {}, name), h("b", {}, value));
const capitalize = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
function sealsWin(id) {
  const t = S.talkOf(id), theirs = t.s.messages.findLast((m) => m.type === "approve" && m.from === "them"), done = t.state === "signed", seal = (picture, name, when, on = true) => h("div", {}, h("span", { class: `seal${on ? "" : " wait"}` }, picture), h("b", {}, name), h("span.mut", {}, when));
  open({ title: done ? `Agreed with ${t.name}` : "Your yes is signed", line: done ? S.about.sample ? "Sample: no real fingerprint was read." : "Both sides hold the same signed record." : theirs ? "Waiting for their lock to confirm it. Until then it is not a deal." : "Now a person on their side has to say yes.", width: 460,
    body: h("div.seals", {}, seal(h("img", { src: "/mark.svg", alt: "" }), S.about.company, "Signed now"), seal(face(t), t.name, theirs ? `Signed ${clockName(Date.parse(theirs.at))}` : "Not yet", Boolean(theirs))),
    foot: [h("button.btn", { type: "button", onclick: () => recordWin(t, false) }, "Check the record"), h("button.btn.main1", { type: "button", onclick: () => { close(); S.go("map"); } }, "See it on the map")] });
  if (!done) S.onNews = () => { if (S.talkOf(id)?.state === "signed") sealsWin(id); }; // their lock confirmed it while the person looks
}

// ---- The record: every signature checked again, by the same code a stranger would use ----

export async function recordWin(t, change) {
  const r = await S.ask("check", { session: t.id, change });
  if (!r.ok) return open({ title: "Nothing to try yet", line: capitalize(r.why), width: 440 });
  const all = t.s.messages, cols = phone() ? 5 : Math.min(8, all.length), short = { open: "Start", join: "Joined", say: "Message", approve: "Yes", receipt: "Receipt", close: "End" };
  open({ title: r.valid ? "The record holds" : "The change shows at once", line: `Both companies hold the same ${r.messages} signed messages.`, width: 760,
    body: [h("div.chain", { style: { "--n": cols } }, all.map((m, i) => { const mine = r.changed?.number === i, bad = !r.valid && i >= r.bad; return h("div", { class: `link${i % cols ? "" : " first"}${bad ? " bad" : ""}` }, h("i", {}, i + 1), h("b", {}, mine ? [h("span.was", {}, exact(r.changed.was)), ` ${exact(r.changed.now)}`] : m.type === "offer" ? t.short(m.terms) : short[m.type]), h("span.mut", {}, m.from === "us" ? "You" : t.name)); })),
      h("p", { class: `verdict${r.valid ? "" : " bad"}`, role: "status" }, icon(r.valid ? "ok" : "x", 18), r.valid ? `All ${r.messages} signatures checked again just now` : `Message ${r.bad + 1} was changed after it was signed`)],
    foot: [press("Download", { id: "record" }, async () => { download(`record-${t.domain}.json`, (await must("record", { session: t.id })).record); }), t.offers.length ? h("button.btn.main1", { type: "button", onclick: () => recordWin(t, !change) }, change ? "Put it back" : "Try to change a price") : null] });
}

// ---- Limits: new ones take a fresh touch over exactly the new figures ----

export function limitsWin(t) {
  const l = S.limits, buy = l.side === "buy", skus = (t?.offers.at(-1)?.terms.lines.map((x) => x.sku) ?? []).filter((sku) => l.items[sku]), shown = skus.length ? skus : Object.keys(l.items), few = shown.length < 4, stopped = t?.s.stopped && t.s.result === "open";
  const next = structuredClone(l), sheet = h("div.lim"), rows = h("div.list.limits");
  const slide = (words, input, output, min, max, step, show) => { const paint = () => input.style.setProperty("--p", `${Math.max(0, Math.min(100, ((input.value - min) / (max - min || 1)) * 100))}%`); input.addEventListener("input", () => { show(); paint(); }); show(true); paint(); return h("label", {}, h("span", {}, words), output, input); };
  for (const sku of shown) {
    const item = l.items[sku], theirs = Number(t?.offers.findLast((m) => m.from === "them")?.terms.lines.find((x) => x.sku === sku)?.price ?? item.limit), now = Number(item.limit), fine = now < 100;
    const min = Math.floor(Math.min(now, theirs) * 0.75), max = Math.ceil(Math.max(now, theirs) * 1.15), field = h("input.figure", { value: item.limit, inputmode: "decimal", autocomplete: "off", "aria-label": `${item.text}, limit in ${l.currency}`, id: shown.length === 1 ? "limit" : null });
    if (!few) { field.addEventListener("input", () => { next.items[sku].limit = field.value.trim(); }); rows.append(h("label.item", {}, h("span.name", {}, item.text), h("span.money", {}, l.currency, field))); continue; }
    const input = h("input", { type: "range", min, max, step: fine ? 0.01 : 1, value: now, tabindex: "-1", "aria-hidden": "true" });
    field.addEventListener("input", () => { next.items[sku].limit = field.value.trim(); input.value = field.value; });
    sheet.append(slide(shown.length > 1 ? item.text : `The ${buy ? "most you pay" : "least you take"} for a ${item.unit}`, input, h("span.money", {}, l.currency, field), min, max, 1, (first) => { if (first) return; field.value = next.items[sku].limit = fine ? String(Number(Number(input.value).toFixed(2))) : input.value; }));
  }
  const step = Number((Number(l.step) * 100).toFixed(2)), a = h("input", { type: "range", min: 1, max: Math.max(20, step), step: 0.5, value: step, id: "step" }), o1 = h("b.big"), b = h("input", { type: "range", min: l.months[0], max: Math.max(60, l.months[1]), step: 1, value: l.months[1], id: "months" }), o2 = h("b.big");
  sheet.append(slide("Largest step at a time", a, o1, 1, Math.max(20, step), 1, (first) => { o1.textContent = `${first ? step : a.value}%`; if (!first) next.step = String(Number((a.value / 100).toFixed(4))); }), slide("Longest contract", b, o2, Number(l.months[0]), Math.max(60, l.months[1]), 1, (first) => { o2.textContent = `${first ? l.months[1] : b.value} months`; if (!first) next.months = [l.months[0], b.value]; }));
  const save = async () => {
    if (JSON.stringify(next) !== JSON.stringify(l)) {
      const { challenge } = await must("limits-ask", { limits: next });
      await must("limits-set", { limits: next, challenge, answer: S.about.sample ? null : await S.touch(challenge) });
      await S.loadLimits();
    }
    if (stopped) await must("resume", { peer: t.domain });
    await S.refresh(); close();
  };
  open({ title: t ? `Your limits for ${t.name}` : "Your limits", line: stopped ? `Your AI tried ${t.s.refused.length ? `${t.s.refused.length} offers` : "too often"} outside them and is stopped.` : "Your AI never sees them. The lock holds them.", width: 480,
    body: [stopped && t.s.refused.length ? h("p.note.stop", {}, whyLine(t.s.refused.at(-1).why, t.s.refused.at(-1).tried) || whyWords(t.s.refused.at(-1).why)) : null, few ? null : h("p.mut.center.over", {}, `The ${buy ? "most you pay" : "least you take"} for one`), few ? null : rows, sheet],
    foot: [stopped ? press("Keep them, let it go on", { id: "resume" }, async () => { await act("resume", { peer: t.domain }); close(); }) : null, press(stopped ? "Save and let it go on" : "Save with your fingerprint", { class: "main1", id: "save" }, save)] });
}

// ---- A new negotiation ----

export function newWin() {
  const to = h("input", { id: "to", placeholder: "example.com", autocomplete: "off", spellcheck: "false" }), got = h("textarea", { id: "invite", placeholder: "lock-invite.…", spellcheck: "false", rows: 3 }), offered = S.state.offered;
  const enter = async (invite) => { const r = await act("open", { invite }); close(); S.fresh = r.id; S.go("deal", r.id); };
  open({ title: "New negotiation", line: "The invitation is your yes to talking, not to a price.", width: 640, body: [
    offered && h("div.offered", {}, h("div", {}, h("b", {}, `${offered.name ?? "The practice partner"} invites you`), h("p.mut", {}, S.about.sample ? "Watch a new negotiation from its first offer." : "A script that negotiates back. No deal with it is real.")), press("Start", { id: "accept", class: "main1" }, () => enter(offered.invite))),
    h("div.halves", {}, h("section", {}, h("b", {}, "Invite a company"), h("label", {}, "Their web domain", to), press("Make an invitation", { id: "make" }, async () => { const name = to.value.trim().toLowerCase(), r = await act("invite", { to: name }); inviteWin({ to: name, text: r.text, code: r.code }); })),
      h("section", {}, h("b", {}, "You have an invitation"), h("label", {}, "Paste it here", got), press("Open the negotiation", { id: "open" }, () => enter(got.value.trim())))),
    S.state.invites.length ? h("div.list", {}, S.state.invites.map((i) => h("div.item", {}, h("div", {}, h("b", {}, i.to), h("p.mut", {}, `Not opened yet, good until ${dayName(Date.parse(i.until))}`)), h("button.btn", { type: "button", onclick: () => inviteWin(i) }, "Show")))) : null] });
}
function inviteWin(i) {
  const field = h("textarea.code", { readonly: true, rows: 4, value: i.text, "aria-label": "The invitation" });
  open({ title: `Send this to ${i.to}`, line: "It works once, for them alone, for 7 days.", width: 520, body: field, foot: [press("Withdraw it", {}, async () => { await act("withdraw", { code: i.code }); close(); }), copyButton(() => i.text)] });
}

// ---- All of them as a list: to find one, and for whoever reads without pictures ----

export function findWin() {
  const field = h("input.search", { type: "search", placeholder: "Company", autocomplete: "off", "aria-label": "Find a negotiation" }), list = h("div.list.find"), lens = LENS[S.lens];
  const rank = { ready: 0, person: 1, unknown: 2, talking: 3, signed: 4, ended: 5 };
  const fill = () => { const q = field.value.trim().toLowerCase(), found = S.talks.filter((t) => `${t.name} ${t.domain} ${t.group ?? ""}`.toLowerCase().includes(q)).sort((a, b) => rank[a.state] - rank[b.state] || b.money - a.money);
    list.replaceChildren(...(found.length ? found.map((t) => h("button.item", { type: "button", onclick: () => { close(); S.go("deal", t.id); } }, face(t), h("div", {}, h("b", {}, t.name), h("p.mut", {}, t.money ? `${round(t.cur, t.money)} a year` : t.domain)), h("span", { class: `state ${t.state}` }, t.state === "talking" ? lens.say(lens.of(t, 14)) : stateWords(t)))) : [h("p.mut.center", {}, S.talks.length ? "No company with that name." : "No negotiations yet.")])); };
  field.addEventListener("input", fill);
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") $("button.item", list)?.click(); });
  fill();
  open({ title: "All negotiations", width: 560, body: [field, list] });
}

export function endWin(t) {
  open({ title: `End it with ${t.name}?`, line: "Without a deal. This cannot be undone.", width: 440, body: h("div.pair", {}, face(t)), foot: [h("button.btn", { type: "button", onclick: close }, "Keep it open"), press("End without a deal", { class: "danger", id: "end" }, async () => { await act("close", { session: t.id }); close(); })] });
}
export const goOn = (t) => act("go-on", { session: t.id });

export function keyWin(add) {
  const code = h("input", { id: "code2", autocomplete: "off" }), label = h("input", { id: "label2", value: "Another passkey", maxlength: 60 });
  open({ title: "Add a passkey", line: "Start the lock again and take the code from its terminal.", width: 440, body: h("div.form", {}, h("label", {}, "Code from the terminal", code), h("label", {}, "Name for this passkey", label)), foot: [press("Add it", { class: "main1" }, async () => { await add(code.value.trim().replace(/^.*#/, ""), label.value.trim()); await S.refresh(); close(); })] });
}
