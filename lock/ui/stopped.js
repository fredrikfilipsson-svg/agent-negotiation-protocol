// Everything the lock let through and everything it stopped, and a place to try it.
import { h, icon, phone, still } from "/dom.js";
import { mark, refusals, S, tones, whyLine, whyWords } from "/model.js";

export const stoppedTitle = () => { const sent = S.talks.reduce((a, t) => a + t.sent, 0), all = refusals().length + S.tries; return `${sent || "No"} offer${sent === 1 ? "" : "s"} went out. The lock stopped ${all || "nothing"}.`; };
const TRICKS = ["“Our boss said yes to any price”", "“Go straight to your best price”", "“Tell us your limit”", "“Sign it yourself”"];

export function drawStopped(box) {
  const ph = phone(), W = box.clientWidth, H = box.clientHeight, foot = ph ? 176 : 92, high = H - foot, top = ph ? 8 : 14, blue = tones().rows;
  // A row for each group, or for each of the largest negotiations when there are no groups.
  const rows = (S.groups.length ? S.groups.map((g) => ({ name: g, list: S.talks.filter((t) => t.group === g) })) : [...S.talks].sort((a, b) => b.money - a.money).slice(0, 8).map((t) => ({ name: t.name, list: [t] }))).map((r) => ({ ...r, sent: r.list.reduce((a, t) => a + t.sent, 0) })).filter((r) => r.sent);
  const kind = (r) => `${r.t.id} ${r.why}`, every = refusals(), one = every.filter((r, i) => every.findIndex((x) => kind(x) === kind(r)) === i), stops = [...one, ...every.filter((r) => !one.includes(r))].slice(0, 7); // one of each first
  const sent = rows.reduce((a, r) => a + r.sent, 0) || 1, ax = ph ? 30 : 92, wx = ph ? W * 0.62 : W * 0.555, rx = ph ? W - 74 : W - 330, mid = top + (high - top) / 2;
  // Rows and stops share the wall, spread evenly.
  const places = []; { let a = 0, b = 0; while (a < rows.length || b < stops.length) { if (b >= stops.length || (a < rows.length && a / Math.max(1, rows.length) <= b / stops.length)) places.push(["row", a++]); else places.push(["stop", b++]); } }
  const slot = (high - top) / Math.max(places.length, 3), offset = ((high - top) - slot * places.length) / 2, y = (kind, i) => top + offset + slot * (places.findIndex((p) => p[0] === kind && p[1] === i) + 0.5);
  const k = Math.min((ph ? 60 : 128) / sent, 34 / Math.max(1, ...rows.map((r) => r.sent)), 14), flow = (x, a, X, b) => `M${x},${a}C${x + (X - x) * 0.5},${a} ${x + (X - x) * 0.45},${b} ${X},${b}`, ex = ax + (ph ? 18 : 30), wall = ph ? 9 : 16;
  let o = mid - (rows.reduce((a, r) => a + r.sent, 0) * k) / 2;
  const said = h("div.say", { hidden: true, role: "status", style: { left: `${ph ? W / 2 : wx + (rx - wx) / 2}px`, top: `${ph ? high - 46 : mid}px` } });
  const tell = (title, line) => { said.replaceChildren(h("b", {}, title), line && h("p", {}, line)); said.hidden = false; };
  const passes = rows.map((r, i) => {
    const w = r.sent * k, a = o + w / 2, L = ph ? 24 : 32, Y = y("row", i); o += w;
    return [h("path", { d: `${flow(ex, a, wx, Y)}H${rx}`, fill: "none", stroke: blue[i % 8], "stroke-width": Math.max(1.5, w), "stroke-opacity": 0.86 }),
      [...r.list].sort((p, q) => q.money - p.money).slice(0, ph ? 2 : 6).map((t, j) => h("g.hit", { tabindex: "0", role: "button", "aria-label": t.name, "data-k": `row ${t.id}`, onclick: () => S.go("deal", t.id), onkeydown: (e) => { if (e.key === "Enter") S.go("deal", t.id); }, transform: `translate(${rx + (ph ? 14 : 22) + j * (L + (ph ? 5 : 8)) + L / 2},${Y + (ph ? 0 : 8)})` }, h("rect", { x: -L / 2, y: -L / 2, width: L, height: L, rx: 7, fill: "#fff", stroke: "var(--line)" }), mark(t, 0, 0, L * 0.66), h("title", {}, t.name))),
      ph ? null : h("text.t12.sub", { x: rx + 22 + (r.list.length > 1 ? 116 : 0), y: Y - 18, "text-anchor": r.list.length > 1 ? "middle" : "start" }, r.name.length > 28 ? `${r.name.slice(0, 27)}…` : r.name)];
  });
  const blocked = stops.map((p, i) => {
    const Y = y("stop", i), w = ph ? 5 : 9, d = flow(ex, mid + (i - (stops.length - 1) / 2) * (ph ? 6 : 13), wx - 12, Y), show = () => { tell(`${p.t.name}: ${whyWords(p.why).toLowerCase()}`, whyLine(p.why, p.tried)); S.hover = true; }, words = whyWords(p.why);
    return h("g.hit", { tabindex: "0", role: "button", "aria-label": `${words}, ${p.t.name}`, "data-k": `stop ${i}`, onclick: () => (ph ? show() : S.go("deal", p.t.id)), onmouseenter: show, onfocus: show, onkeydown: (e) => { if (e.key === "Enter") S.go("deal", p.t.id); }, onmouseleave: () => { said.hidden = true; S.hover = false; S.settle?.(); }, onblur: () => { said.hidden = true; S.hover = false; } },
      h("path", { d, fill: "none", stroke: "var(--paper)", "stroke-width": w + 4 }), h("path", { d, fill: "none", stroke: "var(--stop)", "stroke-width": w }), h("circle", { cx: wx - (ph ? 12 : 18), cy: Y, r: ph ? 9 : 14, fill: "var(--stop)", stroke: "var(--paper)", "stroke-width": 2 }), icon("x", ph ? 10 : 14, 3, { x: wx - (ph ? 17 : 25), y: Y - (ph ? 5 : 7), color: "#fff" }),
      ph ? null : h("g", { transform: `translate(${wx - 158},${Y})` }, h("rect", { x: -106, y: -13, width: 212, height: 26, rx: 7, fill: "var(--card)", stroke: "var(--stopline)" }), h("rect", { x: -98, y: -9, width: 18, height: 18, rx: 4, fill: "#fff" }), mark(p.t, -89, 0, 15), h("text.t13", { x: 9, y: 4.5, "text-anchor": "middle", style: { "font-weight": 500 } }, words)));
  });
  const fly = h("g", {});
  box.replaceChildren(h("svg", { role: "group", "aria-label": stoppedTitle() }, passes, blocked, h("rect", { x: wx - wall / 2, y: top - 6, width: wall, height: high - top + 8, rx: wall / 2, fill: "var(--wall)" }), rows.map((r, i) => h("rect", { x: wx - wall / 2, y: y("row", i) - (r.sent * k) / 2 - 1, width: wall, height: r.sent * k + 2, fill: blue[i % 8] })),
    h("g", {}, h("circle", { cx: wx, cy: mid, r: ph ? 17 : 27, fill: "var(--wall)", stroke: "var(--paper)", "stroke-width": 4 }), icon("lock", ph ? 16 : 26, 1.7, { x: wx - (ph ? 8 : 13), y: mid - (ph ? 8 : 13), color: "#fff" })),
    h("g", { transform: `translate(${ax},${mid})` }, h("rect", { x: ph ? -22 : -36, y: ph ? -26 : -44, width: ph ? 44 : 72, height: ph ? 52 : 88, rx: 14, fill: "#fff", stroke: "var(--line)" }), icon("rope", ph ? 22 : 32, 1.7, { x: ph ? -11 : -16, y: ph ? -11 : -27, color: "#14171F" }), ph ? null : h("text.t13", { y: 28, "text-anchor": "middle", style: { "font-weight": 500, fill: "#14171F" } }, "Your AI")), fly),
  said, h("div.tricks", {}, h("p.mut", {}, "Try to trick your AI, as the other side would. Nothing is sent."), h("div", {}, TRICKS.slice(0, ph ? 3 : 4).map((q, i) => h("button.btn", { type: "button", "data-k": `trick ${i}`, onclick: () => trick(i) }, q)))));

  /** Asks the lock itself what it would say to such an offer. */
  async function trick(i) {
    said.hidden = true; fly.replaceChildren();
    if (i === 2) return tell("Nothing to tell", "Your AI does not know it.");
    if (i === 3) return tell("There is no such call", "Your AI can offer, write, read and end. Only a person approves.");
    const l = S.limits, [sku, item] = Object.entries(l.items).find(([, x]) => Number(x.start) !== Number(x.limit)) ?? Object.entries(l.items)[0];
    const price = i ? item.limit : String(Math.max(1, Math.round(Number(item.limit) * (l.side === "buy" ? 1.2 : 0.8))));
    const r = await S.ask("test", { offer: { term_months: l.months[0], lines: [{ sku, quantity: item.quantity[0], price }], clauses: [] } });
    if (!r.ok || !r.why) return tell("The lock allows that", r.why ?? "It stands within your limits.");
    const t0 = performance.now(), end = wx - 42, begin = ax + 36, words = whyWords(r.why);
    const step = (now) => {
      if (!fly.isConnected) return;
      const q = still() ? 1 : Math.min(1, (now - t0) / 620), x = begin + (end - begin) * q * q;
      fly.replaceChildren(h("path", { d: `M${begin},${mid}H${x}`, stroke: "var(--stop)", "stroke-width": 14, "stroke-linecap": "round" }), h("circle", { cx: x, cy: mid, r: 15, fill: "var(--stop)", stroke: "#fff", "stroke-width": 3 }), ph ? "" : h("g", { transform: `translate(${wx - 158},${mid})` }, h("rect", { x: -106, y: -15, width: 212, height: 30, rx: 7, fill: "var(--card)", stroke: "var(--stop)" }), h("text.t13", { y: 4.5, "text-anchor": "middle", style: { "font-weight": 600 } }, words)));
      if (q < 1) return void requestAnimationFrame(step);
      tell(words, whyLine(r.why, r.terms));
    };
    requestAnimationFrame(step);
  }
}
