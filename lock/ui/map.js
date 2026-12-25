// Every negotiation in one picture: the map (the closer to the middle, the closer to a deal) and the wall (as large as
// its yearly price). Both return a function that draws one moment; `mix` slides from where things stood before.
import { h, phone, round, smooth } from "/dom.js";
import { face, gapOn, inkOn, LENS, mark, near, ramp, S, SLOTS, stateOn, stateWords, weighted } from "/model.js";

const RAD = Math.PI / 180;
let before = new Map(); // where each negotiation stood in the last picture

function tipFor(t) {
  const lens = LENS[S.lens], st = stateOn(t, S.day);
  return [face(t), h("b", {}, t.name), h("p", {}, t.money ? `${round(t.cur, t.money)} a year` : t.domain), h("p", {}, st === "person" ? `${stateWords(t, S.day)}, ${lens.say(lens.of(t, S.day)).toLowerCase()}` : stateWords(t, S.day))];
}
/** The card beside what the pointer is on. While it shows, the picture is left alone. */
function tipBox(box, W) {
  const tip = h("div.tip", { hidden: true });
  box.append(tip);
  return {
    show(t, x, top, bottom) { tip.replaceChildren(...tipFor(t)); tip.hidden = false; const high = tip.offsetHeight; tip.style.left = `${Math.max(6, Math.min(W - 238, x - 116))}px`; tip.style.top = `${top - high - 10 > 0 ? top - high - 10 : bottom + 10}px`; S.hover = true; },
    hide() { tip.hidden = true; if (S.hover) { S.hover = false; S.settle?.(); } },
  };
}
const pressable = (t, extra) => ({ tabindex: "0", role: "button", "data-k": `talk ${t.id}`, "aria-label": `${t.name}, ${stateWords(t)}`, onclick: () => S.go("deal", t.id), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); S.go("deal", t.id); } }, ...extra });

/** Bubbles sit on an ellipse at the distance of their gap; only the angle gives way when two would overlap. */
function settle(nodes, A, B, rounds) {
  for (const n of nodes) n.rho0 = n.rho;
  for (let k = 0; k < rounds; k++) {
    for (const n of nodes) { n.x = n.rho * A * Math.cos(n.th); n.y = n.rho * B * Math.sin(n.th); n.dx = n.dy = 0; }
    let touched = false;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], want = a.r + b.r + 2.5; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy;
      if (d2 >= want * want) continue;
      touched = true;
      const d = Math.sqrt(d2) || 0.01, push = ((want - d) / d) * 0.5, wa = (b.r * b.r) / (a.r * a.r + b.r * b.r);
      dx *= push; dy *= push;
      a.dx -= dx * 2 * wa; a.dy -= dy * 2 * wa; b.dx += dx * 2 * (1 - wa); b.dy += dy * 2 * (1 - wa);
    }
    for (const n of nodes) {
      const x = (n.x + n.dx) / A, y = (n.y + n.dy) / B, off = Math.atan2(y, x) - n.mid, most = n.half * (n.rho < 0.4 ? 1.25 : 1);
      n.th = n.mid + Math.max(-most, Math.min(most, Math.atan2(Math.sin(off), Math.cos(off))));
      n.rho = Math.max(n.low, Math.min(1.02, Math.hypot(x, y) + (n.rho0 - Math.hypot(x, y)) * 0.22));
    }
    if (!touched && k > 20) break;
  }
}

export function drawMap(box) {
  const W = box.clientWidth, H = box.clientHeight, ph = phone(), groups = S.groups, lens = LENS[S.lens];
  const cx = W / 2, cy = H / 2, A = W / 2 - (ph ? 34 : groups.length ? 182 : 70), B = H / 2 - (ph ? 34 : 6), core = ph ? 42 : 60;
  const heavy = [...S.talks].sort((a, b) => b.money - a.money), list = ph && heavy.length > 56 ? heavy.filter((t, i) => i < 50 || t.state === "ready") : S.talks;
  // Groups stand like the hours of a clock: the first half down the right side, the rest up the left.
  const R = Math.ceil(groups.length / 2), L = groups.length - R, share = (k, of) => (of === 1 ? 0.5 : k / (of - 1));
  const seats = groups.map((g, i) => { const right = i < R, k = right ? i : groups.length - 1 - i, f = share(k, right ? R : L), th = (ph ? -68 + 136 * f : -53 + 106 * f) * RAD; return { g, right, f, mid: right ? th : Math.PI - th, half: Math.min(60, (ph ? 80 : 68) / (right ? R : L)) * RAD }; });
  const middle = [...S.talks].map((t) => t.money).filter(Boolean).sort((a, b) => a - b)[Math.floor(S.talks.length / 2)] || 1, size = (t) => Math.sqrt(t.money || middle);
  const area = list.reduce((a, t) => a + size(t) ** 2, 0), most = ph ? 26 : 50, scale = Math.min(Math.sqrt((ph ? 0.2 : 0.17) * A * B / (area || 1)), most / Math.max(...list.map(size), 1));
  const order = new Map(); // each one's place in its group, so that it starts at the same angle every time
  const nodes = [...list].sort((a, b) => a.snaps[0].at - b.snaps[0].at || (a.id < b.id ? -1 : 1)).map((t) => {
    const seat = seats.find((x) => x.g === t.group), i = order.get(t.group) ?? 0; order.set(t.group, i + 1);
    const turn = (i * 0.618) % 1, mid = seat ? seat.mid : turn * 2 * Math.PI - 0.6, half = seat ? seat.half : 1.2;
    return { t, r: Math.max(ph ? 6 : 9.5, size(t) * scale), mid, half, seed: seat ? mid + (turn - 0.5) * half * 1.7 : mid };
  });
  const rhoOf = (v) => (v === null ? 1 : 0.17 + 0.83 * Math.min(1, v / lens.far()) ** 0.72), at = (t, d) => (stateOn(t, d) === "ended" ? 1.02 : rhoOf(lens.of(t, d)));
  // Solved once for each whole step of the slider; moments between are blended.
  const plan = {};
  const solve = (d) => {
    if (plan[d]) return plan[d];
    const base = d === SLOTS ? null : solve(SLOTS);
    nodes.forEach((n, i) => { n.th = base ? base[i].th : n.seed; n.low = Math.min(0.6, (core + n.r + 5) / Math.hypot(A * Math.cos(n.mid), B * Math.sin(n.mid))); n.rho = Math.max(at(n.t, d), n.low); });
    settle(nodes, A, B, base ? 60 : 420);
    return (plan[d] = nodes.map((n) => ({ th: n.th, rho: n.rho })));
  };
  const place = (i, d) => { const a = Math.floor(d), f = d - a, p = solve(a), q = f ? solve(a + 1) : p; return { th: p[i].th + (q[i].th - p[i].th) * f, rho: p[i].rho + (q[i].rho - p[i].rho) * f }; };
  const xy = (rho, th) => [cx + rho * A * Math.cos(th), cy + rho * B * Math.sin(th)];

  const rings = lens.rings.map(([v, words]) => { const r = rhoOf(v); return [h("ellipse", { cx, cy, rx: r * A, ry: r * B, fill: "none", stroke: "var(--ring)", "stroke-dasharray": "1 5", "stroke-linecap": "round", "stroke-width": 1.5 }),
    ph ? null : h("g", { transform: `translate(${cx},${cy + r * B})` }, h("rect", { x: -38, y: -10, width: 76, height: 20, rx: 10, fill: "var(--paper)" }), h("text.t12.sub", { "text-anchor": "middle", y: 4 }, words))]; });
  const labels = seats.map(({ g, right, f }) => {
    const x = ph ? (right ? W - 8 : 8) : right ? W - 92 : 92, y = ph ? 16 + (H - 38) * f : H * (0.1 + 0.77 * f), v = h("text", { y: ph ? 15 : 19 }), words = g.length > 21 && !ph ? `${g.slice(0, 20)}…` : g;
    const el = h("g", { "text-anchor": ph ? (right ? "end" : "start") : "middle", transform: `translate(${x},${y})` }, h("text", { class: ph ? "t12" : "t14", style: { "font-weight": 600 } }, words), v);
    el.addEventListener("mouseenter", () => dots.forEach((d, i) => { d.style.opacity = nodes[i].t.group === g ? 1 : 0.16; }));
    el.addEventListener("mouseleave", () => dots.forEach((d) => { d.style.opacity = 1; }));
    return { el, v, g };
  });
  const tails = nodes.map((_, i) => { const a = h("stop", {}), b = h("stop", { offset: 1, "stop-opacity": 0 }), grad = h("linearGradient", { id: `tail${i}`, gradientUnits: "userSpaceOnUse" }, a, b); return { a, b, grad, path: h("path", { fill: `url(#tail${i})` }) }; });
  const dots = nodes.map((n) => h("g.hit", pressable(n.t, { onmouseenter: () => show(n), onfocus: (e) => e.currentTarget.matches(":focus-visible") && show(n), onmouseleave: () => tip.hide(), onblur: () => tip.hide() }),
    h("circle", { r: n.r + 3.5, fill: "none", stroke: "var(--gold)", "stroke-width": 3.5 }), h("circle", { r: n.r }), n.r > 8.5 && h("circle", { r: n.r * 0.7, fill: "#fff" }), n.r > 8.5 && mark(n.t, 0, 0, n.r * 0.96)));
  const count = h("text", { x: cx, y: cy - (ph ? 1 : 9), "text-anchor": "middle", style: { "font-size": "16px", "font-weight": 600, fill: "#fff" } }), core2 = (y, words) => h("text.t12", { x: cx, y, "text-anchor": "middle", style: { fill: "#D9DFF4" } }, words);
  box.replaceChildren(h("svg", { role: "group", "aria-label": "Every negotiation. The closer to the middle, the closer to a deal." },
    h("defs", {}, h("radialGradient", { id: "glow" }, h("stop", { offset: 0, "stop-color": "var(--glow1)" }), h("stop", { offset: 0.45, "stop-color": "var(--glow2)" }), h("stop", { offset: 1, "stop-color": "var(--glow2)", "stop-opacity": 0 })), tails.map((x) => x.grad)),
    h("ellipse", { cx, cy, rx: A * 1.08, ry: B * 1.1, fill: "url(#glow)" }), rings, h("g", {}, tails.map((x) => x.path)), h("g.halo", {}, labels.map((l) => l.el)), h("g", {}, dots),
    h("g", {}, h("circle", { cx, cy, r: core + 5, fill: "var(--paper)" }), h("circle", { cx, cy, r: core, fill: "var(--navy)" }), count, core2(cy + (ph ? 15 : 9), "agreed"), ph ? null : core2(cy + 26, `of ${S.talks.length}`))));
  const tip = tipBox(box, W), show = (n) => tip.show(n.t, n.now[0], n.now[1] - n.r, n.now[1] + n.r);
  const was = before; before = new Map();

  return (day, mix = 1) => {
    nodes.forEach((n, i) => {
      const old = mix < 1 && was.get(n.t.id), p = place(i, day);
      if (old) { p.rho = old.rho + (p.rho - old.rho) * mix; p.th = old.th + Math.atan2(Math.sin(p.th - old.th), Math.cos(p.th - old.th)) * mix; }
      if (day === SLOTS && mix === 1) before.set(n.t.id, p);
      const [x, y] = xy(p.rho, p.th), st = stateOn(n.t, day), v = st === "ended" ? null : near(lens, lens.of(n.t, day)), color = ramp(v), g = dots[i], tail = tails[i];
      n.now = [x, y];
      g.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)})`);
      g.children[1].setAttribute("fill", color);
      g.children[0].style.display = st === "ready" || (st === "person" && day === SLOTS) ? "" : "none";
      g.children[0].style.stroke = st === "person" ? "var(--stop)" : "";
      // The way it came: its distance on earlier days, turning a little as it falls in.
      const from = Math.min(1.05, Math.max(p.rho, p.rho + at(n.t, 0) - at(n.t, day))), pts = [];
      for (let k = 0; k <= 6; k++) pts.push(xy(p.rho + ((from - p.rho) * k) / 6, p.th - 0.3 * (k / 6) ** 1.35 * Math.min(1, (from - p.rho) * 2.2)));
      if (st === "ended" || Math.hypot(pts[0][0] - pts[6][0], pts[0][1] - pts[6][1]) <= 14) { tail.path.setAttribute("d", ""); return; }
      const one = [], two = [];
      pts.forEach(([px, py], k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(6, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = n.r * 0.66 * (1 - k / 6) ** 0.85 + 0.3, nx = (-(b[1] - a[1]) / l) * w, ny = ((b[0] - a[0]) / l) * w; one.push([px + nx, py + ny]); two.unshift([px - nx, py - ny]); });
      tail.path.setAttribute("d", `${smooth(one)}${smooth(two).replace("M", "L")}Z`);
      ["x1", "y1", "x2", "y2"].forEach((name, k) => tail.grad.setAttribute(name, pts[k < 2 ? 0 : 6][k % 2].toFixed(1)));
      tail.a.setAttribute("stop-color", color); tail.a.setAttribute("stop-opacity", st === "ready" ? 0.62 : 0.44);
      tail.b.setAttribute("stop-color", ramp(near(lens, lens.of(n.t, 0))));
    });
    for (const { g, v } of labels) { const value = weighted(S.talks.filter((t) => t.group === g && stateOn(t, day) !== "ended"), (t) => lens.of(t, day)), q = near(lens, value); v.textContent = lens.say(value); v.setAttribute("class", `${ph ? "t12" : "t13"} ${q === null ? "sub" : q < 0.45 ? "bad" : q > 0.62 ? "good" : "sub"}`); }
    count.textContent = S.talks.filter((t) => stateOn(t, day) === "signed").length;
  };
}

/** Squarified tiles: the largest first, each as near to a square as the room allows. */
function tiles(items, x, y, w, high) {
  const all = items.reduce((a, i) => a + i.v, 0), out = [];
  let list = items.map((i) => ({ ...i, a: (i.v / all) * w * high }));
  while (list.length) {
    const side = Math.min(w, high); let row = [], best = Infinity;
    for (const it of list) { const next = [...row, it], s = next.reduce((a, i) => a + i.a, 0), bad = Math.max(...next.map((i) => Math.max((side * side * i.a) / (s * s), (s * s) / (side * side * i.a)))); if (bad > best) break; best = bad; row = next; }
    const s = row.reduce((a, i) => a + i.a, 0), t = s / side; let o = 0;
    for (const it of row) { const l = it.a / t; out.push(w >= high ? { ...it, x, y: y + o, w: t, h: l } : { ...it, x: x + o, y, w: l, h: t }); o += l; }
    if (w >= high) { x += t; w -= t; } else { y += t; high -= t; }
    list = list.slice(row.length);
  }
  return out;
}
export function drawWall(box) {
  const W = box.clientWidth, H = box.clientHeight, ph = phone(), pad = ph ? 14 : 24, lens = LENS[S.lens], middle = S.talks.map((t) => t.money).filter(Boolean).sort((a, b) => a - b)[Math.floor(S.talks.length / 2)] || 1;
  const size = (t) => t.money || middle, sets = S.groups.length ? S.groups.map((g) => [g, S.talks.filter((t) => t.group === g)]) : [[null, S.talks]];
  const blocks = tiles(sets.map(([g, all]) => { const list = [...all].sort((a, b) => size(b) - size(a)).filter((t, i) => !ph || i < 6 || t.state === "ready"); return { g, list, v: list.reduce((a, t) => a + size(t), 0) ** 0.72 }; }).sort((a, b) => b.v - a.v), pad, 6, W - pad * 2, H - 8);
  const heads = [], cells = [];
  for (const b of blocks) {
    const top = b.g ? 23 : 0;
    if (b.g) { const v = h("tspan.sub", { dx: 8 }); heads.push({ ...b, value: v, el: h("text", { x: b.x + b.w / 2 - 3, y: b.y + 15, "text-anchor": "middle", class: ph ? "t12" : "t13" }, h("tspan", { style: { "font-weight": 600 } }, b.g), !ph && b.w > 210 && v) }); }
    cells.push(...tiles(b.list.map((t) => ({ t, v: size(t) ** 0.74 })), b.x, b.y + top, b.w - 6, b.h - top - 6));
  }
  const drawn = cells.map((q) => {
    const w = q.w - 2, high = q.h - 2, L = Math.min(38, w * 0.5, high * 0.42), word = w > 76 && high > 58, ly = word ? high / 2 - L / 2 - 9 : high / 2 - L / 2;
    const base = h("rect", { width: w, height: high, rx: 3 }), wedge = h("path", { fill: "#fff", "fill-opacity": 0.17 }), label = word && h("text.t13", { x: w / 2, y: ly + L + 17, "text-anchor": "middle", style: { "font-weight": 500 } }), ring = h("rect", { x: 1.5, y: 1.5, width: w - 3, height: high - 3, rx: 2.5, fill: "none", stroke: "var(--gold)", "stroke-width": 3.5 });
    const g = h("g.hit", { ...pressable(q.t, { onmouseenter: () => tip.show(q.t, q.x + q.w / 2, q.y, q.y + q.h), onmouseleave: () => tip.hide() }), transform: `translate(${q.x.toFixed(1)},${q.y.toFixed(1)})` }, base, wedge,
      L > 11 && [h("rect", { x: w / 2 - L / 2, y: ly, width: L, height: L, rx: L * 0.18, fill: "#fff" }), mark(q.t, w / 2, ly + L / 2, L * 0.68)], label, ring);
    return { q, w, high, base, wedge, label, ring, g };
  });
  box.replaceChildren(h("svg", { role: "group", "aria-label": "Every negotiation as a tile, as large as its yearly price" }, heads.map((x) => x.el), drawn.map((x) => x.g)));
  const tip = tipBox(box, W);
  return (day) => {
    for (const { q: { t }, w, high, base, wedge, label, ring } of drawn) {
      const st = stateOn(t, day), v = st === "ended" ? null : near(lens, lens.of(t, day));
      base.setAttribute("fill", ramp(v));
      ring.style.display = st === "ready" || st === "person" ? "" : "none"; ring.style.stroke = st === "person" ? "var(--stop)" : "";
      const a = [], b = []; // the two prices closing in on each other, drawn across the tile
      for (let k = 0; k <= 7; k++) { const half = Math.min(1, (gapOn(t, (day * k) / 7) ?? 25) / 30) * high * 0.47; a.push([(w * k) / 7, high / 2 - half]); b.unshift([(w * k) / 7, high / 2 + half]); }
      wedge.setAttribute("d", `${smooth(a)}${smooth(b).replace("M", "L")}Z`);
      if (label) { label.textContent = { signed: "Agreed", ready: "Your yes", person: "Stopped", ended: "Ended", unknown: "Not known" }[st] ?? lens.short(lens.of(t, day)); label.style.fill = inkOn(v); }
    }
    for (const x of heads) x.value.textContent = lens.say(weighted(S.talks.filter((t) => t.group === x.g && stateOn(t, day) !== "ended"), (t) => lens.of(t, day)));
  };
}
