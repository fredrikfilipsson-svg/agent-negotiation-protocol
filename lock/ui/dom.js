// The small tools every part of the window shares. Nothing here can turn text into HTML: elements are built one by one
// and words are set as text, so a name or a message from the other side stays a name or a message.
const SVG = new Set("svg g path circle ellipse rect text tspan image defs linearGradient radialGradient stop clipPath line".split(" "));

export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split("."), el = SVG.has(name) ? document.createElementNS("http://www.w3.org/2000/svg", name) : document.createElement(name);
  if (classes.length) el.setAttribute("class", classes.join(" "));
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x); // our own rules allow no style written in the page
    else if (k === "value") el.value = v;
    else if (k === "class") el.setAttribute("class", [...classes, v].join(" "));
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
  return el;
}
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const phone = () => innerWidth <= 760;
export const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

// ---- Icons: [d, filled, width] ----
const ICONS = {
  map: ["M12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2M2.5 12c0-3.6 4.3-6.5 9.5-6.5s9.5 2.9 9.5 6.5-4.3 6.5-9.5 6.5S2.5 15.6 2.5 12", "M20 7.2a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8M4.5 14.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8"],
  wall: ["M4 4h8v10H4zM15 4h5v5h-5zM15 12h5v8h-5zM4 17h8v3H4z"], shield: ["M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4"], plug: ["M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"],
  rope: ["M3 5c7 0 6 7 11 7h7M3 19c7 0 6-7 11-7"], plus: ["M12 5v14M5 12h14"], play: ["", "M8 5.5v13l10.5-6.5z"], pause: ["M8 5v14M16 5v14"], x: ["m6 6 12 12M18 6 6 18"], back: ["M19 12H5m6-6-6 6 6 6"],
  find: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14m9 16-4-4"], price: ["M12 4v16M16 8c-1-1.5-7-2-7 1s7 2 7 5-6 3-8 1"], terms: ["M6 3h9l4 4v14H6zM9 11h7M9 15h7"], right: ["M4 12h15m-6-6 6 6-6 6"], ok: ["m5 12.5 4.5 4.5L19 7.5"],
  touch: ["M6 11a6 6 0 0 1 12 0c0 4-.5 6-1 8M9 11a3 3 0 0 1 6 0c0 5-1 7-1.5 9M12 11c0 5-.8 7-1.6 9M6 15c0 1.5-.2 2.5-.5 3.5"], lock: ["M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2M8 11V8a4 4 0 0 1 8 0v3"],
  copy: ["M11 9h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2M5 15V4h11"], more: ["", "M5 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4M12 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4M19 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4"],
  say: ["M5 5h14v10H11l-4 4v-4H5z"], moon: ["M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5"], sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"], limits: ["M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4"],
};
export function icon(name, size = 18, width = 1.7, props = {}) {
  const [line, fill] = ICONS[name];
  return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", ...props },
    line && h("path", { d: line }), fill && h("path", { d: fill, fill: "currentColor", stroke: "none" }));
}

// ---- Figures. What a person approves is shown exactly as signed; round numbers are for looking around. ----
const grouped = (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ",");
export const exact = (amount) => { const [whole, part] = String(amount).split("."); return grouped(whole) + (part ? `.${part}` : ""); };
export const money = (currency, amount) => `${currency} ${exact(amount)}`;
export const round = (currency, n) => (n >= 1e6 ? `${currency} ${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : n >= 1e4 ? `${currency} ${Math.round(n / 1e3)}K` : `${currency} ${grouped(String(Math.round(n)))}`);
/** What the whole contract costs, exactly, from the figures as text. */
export function total(terms) {
  const units = (x) => { const [w, p = ""] = x.split("."); return BigInt(w) * 10000n + BigInt(p.padEnd(4, "0")); };
  let sum = 0n;
  for (const l of terms.lines) {
    const line = units(l.quantity) * units(l.price);
    sum += l.per === "once" ? line * 12n : line * (l.per === "month" ? 12n : 1n) * BigInt(terms.term_months);
  }
  const cents = (sum / 12n + 500_000n) / 1_000_000n;
  return `${cents / 100n}${cents % 100n ? `.${String(cents % 100n).padStart(2, "0")}` : ""}`;
}
export const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export async function call(name, body = {}, headers = {}) {
  const r = await fetch(`/api/${name}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { ...(await r.json()), status: r.status };
}
export function download(name, value) {
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(value, null, 1)], { type: "application/json" })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
/** A button that copies, and says so. */
export function copyButton(text, props = {}) {
  const word = h("span", {}, "Copy");
  return h("button.btn.main1", { type: "button", ...props, onclick: async () => { try { await navigator.clipboard.writeText(text()); word.textContent = "Copied"; } catch { word.textContent = "Select it"; } setTimeout(() => { word.textContent = "Copy"; }, 2000); } }, icon("copy", 16), word);
}

/** A curve through points, as text for a path. */
export function smooth(p) {
  const f = (n) => n.toFixed(1);
  let d = `M${f(p[0][0])},${f(p[0][1])}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[Math.max(0, i - 2)], b = p[i - 1], c = p[i], e = p[Math.min(p.length - 1, i + 1)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)},${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)},${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])},${f(c[1])}`;
  }
  return d;
}
