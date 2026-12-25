// How it fits together, and the one setting your AI needs.
import { copyButton, h, icon, phone, smooth } from "/dom.js";
import { clockName, dayName, S, tones } from "/model.js";

const AIS = [["Claude", "Paste it into claude_desktop_config.json"], ["Cursor", "Paste it into .cursor/mcp.json"], ["GitHub Copilot", "Paste it into .vscode/mcp.json"], ["Another AI", "Any assistant that speaks MCP on this computer"]];
const setting = () => { const s = S.connect; if (!s) return "node src/cli.js practice"; return JSON.stringify(S.ai === 2 ? { servers: { "negotiation-lock": { type: "stdio", ...s } } } : { mcpServers: { "negotiation-lock": s } }); };

export function drawConnect(box) {
  const ph = phone(), W = box.clientWidth, H = box.clientHeight, tone = tones();
  const cards = [["Your AI", "Knows your opening price", "Never your limit"], ["Your lock", "Holds your limit and your key", "On your own computer"], ["Their lock", "Holds their limit and their key", "You never see it"], ["Their AI", "Any AI they choose", "Same rules"]];
  const pos = cards.map((_, i) => (ph ? [W / 2, H * (0.11 + i * 0.185)] : [W * [0.115, 0.345, 0.655, 0.885][i], H * 0.39]));
  const line = (a, b, c) => h("path", { d: ph ? `M${W / 2},${a[1]}V${b[1]}` : `M${a[0]},${a[1]}H${b[0]}`, stroke: c, "stroke-width": ph ? 7 : 13 });
  const twist = [1, -1].map((turn) => { const [a, b] = [pos[1], pos[2]], n = ph ? 6 : 7, p = []; for (let i = 0; i <= n * 4; i++) { const f = i / (n * 4), o = Math.sin(f * Math.PI * n) * (ph ? 9 : 30) * turn; p.push(ph ? [W / 2 + o, a[1] + (b[1] - a[1]) * f] : [a[0] + (b[0] - a[0]) * f, a[1] + o]); } const d = smooth(p); return [h("path", { d, fill: "none", stroke: "var(--paper)", "stroke-width": ph ? 11 : 25 }), h("path", { d, fill: "none", stroke: turn > 0 ? tone.us[0] : tone.them[1], "stroke-width": ph ? 8 : 19 })]; });
  const seen = S.state.ai && Date.parse(S.state.ai), sample = S.about.sample;
  const note = sample ? "This is a sample. Practice gives you a lock of your own and lets your own AI negotiate." : `${AIS[S.ai][1]}. ${seen ? `Your AI last called ${dayName(seen)}, ${clockName(seen)}.` : "Your AI has not called yet."}`;
  box.replaceChildren(h("svg", { "aria-hidden": "true" }, line(pos[0], pos[1], tone.us[2]), twist, line(pos[2], pos[3], tone.them[3]), ph ? null : h("text.t13.sub", { x: W / 2, y: H * 0.39 + 72, "text-anchor": "middle" }, "Only signed offers cross")),
    ...cards.map(([name, a, b], i) => h("div", { class: `who w${i}`, style: { left: `${pos[i][0]}px`, top: `${pos[i][1]}px`, width: `${ph ? 236 : Math.min(236, W * 0.168)}px` } }, h("span.pic", {}, icon(i === 1 || i === 2 ? "lock" : "rope", 36, 1.5)), h("b", {}, name), h("p", {}, a, ph ? null : [h("br", {}), b]))),
    h("div.wire", {}, h("div.seg", { role: "group", "aria-label": "Your AI" }, AIS.map(([name], i) => h("button", { type: "button", "aria-pressed": String(S.ai === i), "data-k": `ai ${i}`, onclick: () => { S.ai = i; try { localStorage.setItem("ai", String(i)); } catch { /* not kept */ } drawConnect(box); } }, ph ? name.replace("GitHub ", "").replace("Another AI", "Other") : name))),
      h("div.cmd", {}, h("code", { title: setting() }, setting()), copyButton(setting, { "data-k": "copy" })), h("p.mut", {}, note)));
}
