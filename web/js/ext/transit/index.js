// Rail flows: average daily trips between Klang Valley rail stations (Rapid Rail LRT/MRT/monorail and KTM Komuter),
// drawn as curved "desire lines" between stations (not along the track), with stations sized by daily entries.
// Data: transit.json (pipeline/build/transit.py), loaded the first time the layer is switched on.
import { LANG } from "../../i18n.js";

const L = (en, ms) => (LANG === "ms" ? ms : en);
const LINES = { AG: "LRT Ampang", SP: "LRT Sri Petaling", KJ: "LRT Kelana Jaya", SA: "LRT Shah Alam", KG: "MRT Kajang",
  PY: "MRT Putrajaya", MR: "KL Monorail", BRT: "BRT Sunway", LRT: "LRT", MRT: "MRT" };
const COL = { rapidrail: [236, 196, 110], komuter: [110, 182, 255] };

export function install(app) {
  let on = false, data = null, loading = null, ver = 0;
  const load = () => loading || (loading = app.loadData("transit").then((d) => {
    data = d;
    if (d) {
      const top = d.stations.map(() => []);
      for (const [a, b, v] of d.flows) { top[a].push([b, v]); top[b].push([a, v]); }
      d.top = top.map((l) => l.sort((x, y) => y[1] - x[1]).slice(0, 5));
      d.max = d.flows.length ? d.flows[0][2] : 1;
    }
    ver++;
    app.invalidate();
    app.requestDraw();
  }, (err) => console.warn("transit.json failed to load", err)));

  app.registerStaticLayer({
    id: "rail-flows", z: 86,
    visible: () => on && !!data,
    sig: () => `${ver}`,
    draw(ctx, vp) {
      const s = vp.s, st = data.stations;
      ctx.save();
      ctx.lineCap = "round";
      // weakest first so the busiest lines sit on top
      for (let k = data.flows.length - 1; k >= 0; k--) {
        const [a, b, v] = data.flows[k];
        const A = st[a], B = st[b];
        if (Math.max(A.x, B.x) < vp.x0 || Math.min(A.x, B.x) > vp.x1 || Math.max(A.y, B.y) < vp.y0 || Math.min(A.y, B.y) > vp.y1) continue;
        const f = Math.sqrt(v / data.max);
        const [r, g, bl] = COL[A.net] || COL.rapidrail;
        ctx.strokeStyle = `rgba(${r},${g},${bl},${0.08 + 0.55 * f})`;
        ctx.lineWidth = (0.5 + 6 * f) / s;
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y;
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.quadraticCurveTo(mx - dy * 0.18, my + dx * 0.18, B.x, B.y);
        ctx.stroke();
      }
      for (const p of st) {
        if (p.x < vp.x0 || p.x > vp.x1 || p.y < vp.y0 || p.y > vp.y1) continue;
        const r = (2 + Math.sqrt(p.entries) * 0.045) / s;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        const [cr, cg, cb] = COL[p.net] || COL.rapidrail;
        ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
        ctx.fill();
        ctx.lineWidth = 1 / s;
        ctx.strokeStyle = "#0d1218";
        ctx.stroke();
      }
      ctx.restore();
    },
    hit(x, y, Rpx) {
      const s = Rpx / app.w.grid.R;
      let best = null, bd = (9 / s) ** 2;
      data.stations.forEach((p, i) => {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    },
    tooltip: (i) => {
      const p = data.stations[i];
      const net = p.net === "komuter" ? "KTM Komuter" : LINES[p.line] || `Rapid Rail ${p.line}`;
      const yr = data.years[p.net === "komuter" ? "komuter" : "rapidrail"];
      return `<b>${esc(p.name)}</b> <span class="muted">${esc(net)}</span><br>
        ${L("Daily entries", "Masuk sehari")} <b>${p.entries.toLocaleString("en-US")}</b> · ${L("exits", "keluar")} <b>${p.exits.toLocaleString("en-US")}</b>
        <table class="seat-tip">${data.top[i].map(([j, v]) => `<tr><td>↔ ${esc(data.stations[j].name)}</td><td style="text-align:right">${v.toLocaleString("en-US")}</td></tr>`).join("")}</table>
        <span class="muted">${L("Average trips a day", "Purata perjalanan sehari")}, ${yr}</span>`;
    },
  });

  app.ui.addMapToggle({
    id: "railflows", label: L("Rail flows", "Aliran rel"), icon: "🚆", default: false,
    title: L("Average daily trips between Klang Valley rail stations (Rapid Rail and KTM Komuter)",
      "Purata perjalanan sehari antara stesen rel Lembah Klang (Rapid Rail dan KTM Komuter)"),
    get: () => on,
    set: (v) => { on = !!v; if (on) load(); ver++; app.requestDraw(); },
  });
  app.transit = { load, get data() { return data; } };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
