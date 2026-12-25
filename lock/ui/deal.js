// One negotiation: what each side wants, term by term, as strands that run together where they agree and end in the
// agreement. Message by message, with everything the lock stopped in between.
import { h, icon, phone, round, still } from "/dom.js";
import { clockName, face, look, mark, moment, overLimit, S, tones, whyWords, yearly } from "/model.js";
import { messageWin, stopsWin } from "/windows.js";

const columnsOf = (t) => t.s.messages.map((m, i) => ({ ...m, i, snap: t.snaps[i] })).filter((m) => ["offer", "say", "approve", "close"].includes(m.type));

/** The one sentence at the top. */
export function dealTitle(t) {
  const theirs = t.offers.filter((m) => m.from === "them"), buy = S.limits.side === "buy", gap = t.last.gap, name = t.name;
  const moved = theirs.length > 1 ? Math.round((1 - t.figure(theirs.at(-1).terms) / t.figure(theirs[0].terms)) * 100) * (buy ? 1 : -1) : 0;
  if (t.state === "ready") return moved > 0 ? `${name} ${buy ? "came down" : "went up"} ${moved}%. It waits for your yes.` : `${name} waits for your yes.`;
  if (t.state === "signed") return moved > 0 ? `Agreed with ${name}, ${moved}% ${buy ? "under" : "over"} the first price.` : `Agreed with ${name}.`;
  if (t.state === "ended") return `Ended without a deal with ${name}.`;
  if (t.state === "unknown") return t.s.phase === "restored" ? `${name}: this lock came back from an older copy and asks how it ended.` : `Your yes is on its way to ${name}.`;
  if (t.state === "person") return `Your AI is stopped with ${name}. A person has to look.`;
  if (gap === null) return t.offers.length ? `${name}: waiting for ${t.offers.at(-1).from === "us" ? "their" : "your"} first offer.` : `${name}: no offers yet.`;
  const agreed = t.terms.length - t.last.open;
  return `${name}: ${agreed} of ${t.terms.length} agreed, the price is ${gap === 0 ? "the same" : gap < 1 ? "under 1% apart" : `${Math.round(gap)}% apart`}.`;
}

export function drawDeal(box, t, shown) {
  const W = box.clientWidth, H = box.clientHeight, ph = phone(), cols = columnsOf(t), n = cols.length, K = t.terms.length, tone = tones();
  if (!t.offers.length) { box.replaceChildren(h("div.empty", {}, h("div.pair", {}, face(t), icon("right", 22), h("span.vlogo.big1", {}, icon("lock", 26))), h("b", {}, "Both locks are open"), h("p", {}, t.s.turn === "us" ? "Tell your AI assistant to negotiate. It makes the first offer." : "Their AI makes the first offer."))); return; }
  const paperW = ph ? 122 : Math.min(372, W * 0.28), px = W - paperW - (ph ? 6 : 34), pTop = ph ? 20 : 14, pH = H - (ph ? 62 : 50), x0 = ph ? 16 : 178, x1 = px - (ph ? 22 : 66);
  const X = (c) => (n === 1 ? x0 + (x1 - x0) / 2 : x0 + ((x1 - x0) * c) / (n - 1)), headH = ph ? 0 : 62, footH = ph ? 0 : 84, rh = (pH - headH - footH) / K, rowY = (i) => pTop + headH + rh * (i + 0.5);
  const lay = ph ? 17 : 27, topY = (i) => (ph ? 22 : 42) + i * lay, botY = (i) => pTop + pH - (ph ? 2 : 22) - (K - 1 - i) * lay, wide = (i) => (i === 0 ? (ph ? 13 : 25) : ph ? 6 : 11);
  // For each term: the column from which both sides mean the same, or null.
  const meet = t.terms.map((term) => { let from = null; cols.forEach((c, k) => { const same = c.snap.us && c.snap.them && term.of(c.snap.us) === term.of(c.snap.them); if (!same) from = null; else from ??= k; }); return from; });
  const starts = { us: t.offers.find((m) => m.from === "us")?.terms ?? null, them: t.offers.find((m) => m.from === "them")?.terms ?? null };
  const fig = (snap, who) => (snap[who] ? t.figure(snap[who]) : null), lastSnap = cols.at(-1).snap, ends = ["us", "them"].map((w) => fig(lastSnap, w)).filter((v) => v !== null), goal = ends.reduce((a, b) => a + b, 0) / ends.length;
  /** 1: as far apart as at the start, 0: agreed. */
  const far = (i, c, who) => {
    if (meet[i] !== null && c >= meet[i]) return 0;
    if (i) return 1 - 0.42 * (c / (meet[i] ?? n * 1.3)) ** 1.5;
    if (!starts[who] || !starts.us || !starts.them) return 1;
    const first = t.figure(starts[who]), now = fig(cols[c].snap, who) ?? first;
    return Math.max(meet[0] === null ? 0.16 : 0, Math.min(1, (now - goal) / (first - goal || 1)));
  };
  const Y = (i, c, who) => { const q = far(i, c, who), r = rowY(i), w = wide(i) / 2; return who === "us" ? r + w + q * (botY(i) - r - w) : r - w - q * (r - w - topY(i)); };
  const line = (pts) => pts.map(([x, y], k) => { if (!k) return `M${x.toFixed(1)},${y.toFixed(1)}`; const [a, b] = pts[k - 1], c = (x - a) * 0.5; return `C${(a + c).toFixed(1)},${b.toFixed(1)} ${(x - c).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`; }).join("");
  const defs = [], ropes = [], beads = [];
  for (let i = K - 1; i >= 0; i--) for (const who of ["them", "us"]) {
    if (!starts[who]) continue;
    const pts = [[x0 - (ph ? 16 : 18), Y(i, 0, who)], ...cols.map((_, c) => [X(c), Y(i, c, who)]), meet[i] !== null ? [px + 1, Y(i, n - 1, who)] : [x1 + 14, Y(i, n - 1, who)]], d = line(pts), w = wide(i), id = `meet${i}${who}`;
    ropes.push(h("path", { d, fill: "none", stroke: "var(--paper)", "stroke-width": w + 3 }), h("path", { d, fill: "none", stroke: tone[who][i], "stroke-width": w }));
    if (meet[i] === null) continue;
    const from = X(Math.max(0, meet[i] - 0.55)), to = X(meet[i]) + (ph ? 6 : 20);
    defs.push(h("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: from, x2: Math.max(to, from + 1), y1: 0, y2: 0 }, h("stop", { "stop-color": tone.met, "stop-opacity": 0 }), h("stop", { offset: 1, "stop-color": tone.met })));
    ropes.push(h("path", { d, fill: "none", stroke: `url(#${id})`, "stroke-width": w + (who === "us" ? 0 : 0.8) }));
  }
  const label = (x, y, words, cls = "") => { const w = words.length * 7.3 + 14, at = Math.min(x, px - 6 - w / 2); return h("g", { transform: `translate(${at},${y})` }, h("rect", { x: -w / 2, y: -11, width: w, height: 22, rx: 6, fill: "var(--card)", "fill-opacity": 0.95 }), h("text", { class: `t13 ${cls}`, y: 4.5, "text-anchor": "middle", style: { "font-weight": 500 } }, words)); };
  const room = n > 1 ? (x1 - x0) / (n - 1) : x1 - x0, every = Math.max(1, Math.ceil(66 / (room * 2))), seen = { us: 0, them: 0 };
  const round9 = (x, y, name, fill) => h("g", { transform: `translate(${x},${y})` }, h("circle", { r: ph ? 9 : 13, fill, stroke: "var(--paper)", "stroke-width": 2 }), icon(name, ph ? 11 : 15, 2, { x: ph ? -5.5 : -7.5, y: ph ? -5.5 : -7.5, color: "#fff" }));
  cols.forEach((m, c) => {
    const who = m.from, x = X(c), y = starts[who] ? Y(0, c, who) : rowY(0);
    if (m.type === "say") return void beads.push(round9(x, y, "say", tone[who][0]));
    if (m.type === "approve") return void beads.push(round9(x, y, "touch", "var(--seal)"));
    if (m.type === "close") return void beads.push(round9(x, y, "x", "var(--ink3)"));
    beads.push(h("circle", { cx: x, cy: y, r: ph ? 4 : 6, fill: "#fff", stroke: meet[0] !== null && c >= meet[0] ? tone.met : tone[who][0], "stroke-width": ph ? 2 : 3 }));
    const first = seen[who]++ === 0, last = m.number === t.offers.filter((o) => o.from === who).at(-1).number;
    if (!ph && !first && (last || seen[who] % every === 0)) beads.push(label(x, who === "us" ? y + 30 : y - 30, t.short(m.terms)));
  });
  // What the lock stopped, between the messages it happened between.
  const gaps = new Map();
  for (const r of t.s.refused) { const c = Math.max(0, cols.findLastIndex((m) => m.snap.at <= Date.parse(r.at))); gaps.set(c, [...(gaps.get(c) ?? []), r]); }
  for (const [c, list] of gaps) {
    const x = c < n - 1 ? (X(c) + X(c + 1)) / 2 : Math.min(X(c) + Math.max(26, room / 2), px - 20), a = starts.us ? (c < n - 1 ? (Y(0, c, "us") + Y(0, c + 1, "us")) / 2 : Y(0, c, "us")) : botY(0), y = Math.max(ph ? 14 : 48, (starts.us ? Math.min(Y(0, c, "us"), Y(0, Math.min(n - 1, c + 1), "us")) : a) - (ph ? 34 : 62));
    const one = list[0], price = one.why === "past the limit" && one.tried ? `${t.short(one.tried)} stopped` : whyWords(one.why);
    beads.push(h("g.hit", { tabindex: "0", role: "button", "data-k": `stop ${c}`, "aria-label": `${list.length} stopped`, onclick: () => stopsWin(t, list), onkeydown: (e) => { if (e.key === "Enter") stopsWin(t, list); } },
      h("path", { d: `M${x},${a}V${y + 10}`, stroke: "var(--stop)", "stroke-width": 3, "stroke-dasharray": "4 4" }), h("circle", { cx: x, cy: y, r: ph ? 10 : 14, fill: "var(--stop)", stroke: "var(--paper)", "stroke-width": 2 }), icon("shield", ph ? 12 : 16, 2, { x: x - (ph ? 6 : 8), y: y - (ph ? 6 : 8), color: "#fff" }), ph ? null : label(x, y - 28, list.length > 1 ? `${list.length} tries stopped` : price, "bad")));
  }
  const edge = (who, y) => (starts[who] ? t.terms.map((term, i) => { const words = term.say(starts[who]); return h("text.t13", { x: x0 - 32, y: y(i) + 4.5, "text-anchor": "end", style: { "font-weight": i ? 400 : 600 } }, words.length > 22 ? `${words.slice(0, 21)}…` : words, words.length > 22 && h("title", {}, words)); }) : h("text.t13.sub", { x: x0 - 32, y: y(0) + 4.5, "text-anchor": "end" }, "No offer yet"));
  const badge = (y, words, picture) => h("g", { transform: `translate(${x0 - 86},${y})` }, h("rect", { x: -19, y: -19, width: 38, height: 38, rx: 10, fill: "#fff", stroke: "var(--line)" }), picture, h("text.t13", { y: 38, "text-anchor": "middle" }, words));
  const between = (topY(K - 1) + botY(0)) / 2, apartFirst = starts.us && starts.them ? Math.abs(t.figure(starts.us) - t.figure(starts.them)) : null;
  const sides = ph ? [h("text.t12.halo1", { x: 14, y: topY(K - 1) + 30 }, "Their AI"), h("text.t12.halo1", { x: 14, y: botY(0) - 22 }, "Your AI")] : [edge("them", topY), edge("us", botY),
    badge(topY(K - 1) + 50, "Their AI", mark(t, 0, 0, 24)), badge(botY(0) - 72, "Your AI", icon("rope", 22, 1.7, { x: -11, y: -11, color: "#14171F" })),
    apartFirst !== null && botY(0) - topY(K - 1) > 320 && h("g", { transform: `translate(${x0 - 86},${between - 11})` }, h("text.t14", { "text-anchor": "middle", y: -3 }, round(t.cur, apartFirst)), h("text.t13.sub", { "text-anchor": "middle", y: 16 }, "apart at the start"))];
  const dates = Math.max(1, Math.ceil((ph ? 58 : 62) / room)), tip = h("div.tip", { hidden: true });
  const hits = cols.map((m, c) => {
    const rule = h("path", { d: `M${X(c)},8V${pTop + pH + 2}`, stroke: "var(--ink)", "stroke-opacity": 0 }), wideHit = Math.max(12, room);
    return h("g.hit", { tabindex: "0", role: "button", "data-k": `message ${m.number}`, "aria-label": `Message ${m.number}`, onclick: () => messageWin(t, m.i), onkeydown: (e) => { if (e.key === "Enter") messageWin(t, m.i); },
      onmouseenter: () => { if (ph) return; rule.setAttribute("stroke-opacity", 0.28); const who = m.from === "us" ? "Your AI" : t.name; tip.replaceChildren(h("b", {}, { offer: () => `${who} offered ${t.price(m.terms)}`, say: () => `${who} wrote a message`, approve: () => (m.from === "us" ? "You said yes" : `A person at ${t.name} said yes`), close: () => `${who} ended it` }[m.type]()), h("p", {}, `${moment(m.snap.at)}${S.clock.days ? `, ${clockName(m.snap.at)}` : ""}`)); tip.hidden = false; S.hover = true; tip.style.left = `${Math.max(4, X(c) - 116)}px`; const a = Y(0, c, "them"), b = Y(0, c, "us"); tip.style.top = `${Math.max(4, Math.min(H - 120, Math.abs(a - b) > 170 ? (a + b) / 2 - 30 : botY(0) - 56))}px`; },
      onmouseleave: () => { rule.setAttribute("stroke-opacity", 0); tip.hidden = true; S.hover = false; S.settle?.(); } },
    h("rect", { x: X(c) - wideHit / 2, y: 0, width: wideHit, height: H, fill: "transparent" }), rule, c % dates === 0 && (!c || moment(m.snap.at) !== moment(cols[c - dates].snap.at)) && h("text.t12.sub", { x: ph && !c ? 14 : X(c), y: H - 10, "text-anchor": ph && !c ? "start" : "middle" }, moment(m.snap.at)));
  });
  const final = lastSnap.us ?? lastSnap.them, rows = t.terms.map((term, i) => ({ name: term.name, ok: meet[i] !== null, value: meet[i] !== null ? term.sum(final) : i ? "Open" : t.last.gap === null ? "Open" : t.last.gap < 1 ? "Under 1% apart" : `${Math.round(t.last.gap)}% apart` }));
  const done = t.state === "signed", year = lastSnap.them ?? lastSnap.us;
  const wipe = h("rect", { width: W, height: H }), rope = h("g.rope", {}, ropes, beads);
  box.replaceChildren(h("svg", { role: "group", "aria-label": dealTitle(t) }, h("defs", {}, defs, h("clipPath", { id: "wipe" }, wipe)),
    ph ? rows.map((r, i) => h("g", { transform: `translate(${px + 8},${rowY(i)})` }, h("text.t12.sub", { y: -4 }, r.name.length > 17 ? `${r.name.slice(0, 16)}…` : r.name), h("text", { class: `t13 ${r.ok ? "" : "bad"}`, y: 13, style: { "font-weight": 600 } }, r.value))) : null,
    h("g", {}, hits), rope, h("g", { "pointer-events": "none" }, sides)),
  ph ? "" : h("section.paper", { style: { left: `${px}px`, top: `${pTop}px`, width: `${paperW}px`, height: `${pH}px` } }, h("div.ttl", {}, h("b", {}, done ? "Agreement" : "The agreement so far"), h("p.mut", {}, `${S.about.company} and ${t.name}`)),
    rows.map((r, i) => h("div", { class: `row${r.ok ? "" : " open"}`, style: { top: `${headH + rh * i}px`, height: `${rh}px` } }, h("span", {}, r.name), h("b", {}, r.value))),
    h("div.row", { style: { top: `${headH + rh * K}px`, height: `${footH}px` } }, h("span", {}, meet[0] !== null ? "A year" : lastSnap.them ? "Their price, a year" : "Your price, a year"), h("b.big", {}, round(t.cur, yearly(year))))), tip);
  // Only what is new draws itself, from the last message that was on the screen.
  const from = shown === null ? null : X(Math.max(0, Math.min(shown, n - 1)));
  if (from !== null && shown < n - 1 && !still()) {
    const t0 = performance.now(), span = Math.min(3200, 700 * (n - 1 - shown));
    rope.setAttribute("clip-path", "url(#wipe)"); wipe.setAttribute("width", from);
    const step = (now) => { if (!rope.isConnected) return; const f = Math.min(1, (now - t0) / span); wipe.setAttribute("width", from + (W - from) * f); if (f < 1) requestAnimationFrame(step); else rope.removeAttribute("clip-path"); };
    requestAnimationFrame(step);
  }
  return n - 1;
}
/** The menu and the buttons belong to window.js; it asks here only whether anything changed. */
export const dealKey = (t) => [t.id, t.s.messages.length, t.state, t.s.refused.length, t.s.problem, t.s.checking, look(), overLimit(), JSON.stringify(S.limits).length].join("|");
