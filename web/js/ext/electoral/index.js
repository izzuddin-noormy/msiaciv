// Electoral seats: parliament (P) and state-assembly (DUN) boundaries drawn on the map, with each seat's own DOSM
// figures in a tooltip under the pointer (the seat is found exactly, even where seats are smaller than a hex).
// The seat lenses themselves (income, poverty … by seat) are ordinary lenses in lenses.json (groups parlimen / dun).
// Data: electoral.json (pipeline/build/electoral.py), loaded the first time boundaries are shown.
import { LANG } from "../../i18n.js";

const L = (en, ms) => (LANG === "ms" ? ms : en);
const LEVELS = [
  { id: "parlimen", toggle: "seats_p", prefix: "p_", label: L("Parliament seats", "Kerusi Parlimen"), icon: "🏛️", color: "rgba(255,236,190,0.95)", width: 1.4 },
  { id: "dun", toggle: "seats_n", prefix: "n_", label: L("State seats (DUN)", "Kerusi DUN"), icon: "🏢", color: "rgba(190,225,255,0.9)", width: 1.0 },
];

export function install(app) {
  const on = { parlimen: false, dun: false };
  let data = null, loading = null;
  const prepared = {}; // level → [{seat, rings: [Float32Array], bbox}]

  function load() {
    if (data || loading) return loading;
    loading = app.loadData("electoral").then((d) => {
      data = d;
      for (const lv of LEVELS) {
        prepared[lv.id] = (d?.levels?.[lv.id]?.seats || []).map((s) => {
          const rings = s.rings.map((r) => Float32Array.from(r));
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const r of rings) for (let k = 0; k < r.length; k += 2) {
            x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]);
          }
          return { seat: s, rings, bbox: [x0, y0, x1, y1] };
        });
      }
      ver++;
      app.invalidate();
      app.requestDraw();
    }, (err) => console.warn("electoral.json failed to load", err));
    return loading;
  }
  let ver = 0;

  // A level is drawn when its switch is on, or while one of its lenses is the active lens.
  const shown = (lv) => on[lv.id] || (app.state.lens?.id || "").startsWith(lv.prefix);
  app.on("lens", () => { if (LEVELS.some(shown)) load(); ver++; });

  const contains = (rings, x, y) => {
    let inside = false;
    for (const r of rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const yi = r[i + 1], yj = r[j + 1];
        if ((yi > y) !== (yj > y) && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
      }
    }
    return inside;
  };

  for (const lv of LEVELS) {
    app.registerStaticLayer({
      id: `seats-${lv.id}`, z: lv.id === "parlimen" ? 53 : 52,
      visible: () => shown(lv) && !!prepared[lv.id],
      sig: () => `${ver}|${shown(lv)}`,
      draw(ctx, vp) {
        const s = vp.s;
        ctx.save();
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(10,14,20,0.55)";
        ctx.lineWidth = (lv.width + 1.6) / s;
        const path = new Path2D();
        for (const p of prepared[lv.id]) {
          const [x0, y0, x1, y1] = p.bbox;
          if (x1 < vp.x0 || x0 > vp.x1 || y1 < vp.y0 || y0 > vp.y1) continue;
          for (const r of p.rings) {
            path.moveTo(r[0], r[1]);
            for (let k = 2; k < r.length; k += 2) path.lineTo(r[k], r[k + 1]);
            path.closePath();
          }
        }
        ctx.stroke(path);
        ctx.strokeStyle = lv.color;
        ctx.lineWidth = lv.width / s;
        ctx.stroke(path);
        ctx.restore();
      },
      hit(x, y) {
        for (const p of prepared[lv.id] || []) {
          const [x0, y0, x1, y1] = p.bbox;
          if (x < x0 || x > x1 || y < y0 || y > y1) continue;
          if (contains(p.rings, x, y)) return p.seat;
        }
        return null;
      },
      tooltip: (s) => seatTip(s, lv),
    });
    app.ui.addMapToggle({
      id: lv.toggle, label: lv.label, icon: lv.icon, default: false,
      title: L(`Boundaries of the ${lv.id === "parlimen" ? "222 parliament" : "600 state-assembly"} seats; point at a seat for its DOSM figures`,
        `Sempadan ${lv.id === "parlimen" ? "222 kerusi Parlimen" : "600 kerusi DUN"}; tuding kerusi untuk angka DOSM`),
      get: () => on[lv.id],
      set: (v) => { on[lv.id] = !!v; if (v) load(); ver++; app.requestDraw(); },
    });
  }

  const fmt = (m, v) => {
    if (v == null) return "–";
    if (m === "population") return v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : (v / 1e3).toFixed(1) + "K";
    if (m === "income" || m === "spending") return "RM" + Math.round(v).toLocaleString("en-US");
    if (m === "gini") return v.toFixed(3);
    return (v * 100).toFixed(1) + "%";
  };
  const NAMES = {
    population: L("Residents", "Penduduk"), income: L("Median household income / mo", "Pendapatan isi rumah median / bln"),
    spending: L("Household spending / mo", "Perbelanjaan isi rumah / bln"), poverty: L("Households in poverty", "Isi rumah miskin"),
    gini: L("Inequality (Gini)", "Ketaksamaan (Gini)"), unemployment: L("Unemployment", "Pengangguran"),
    participation: L("Labour force participation", "Kadar penyertaan tenaga buruh"),
  };
  function seatTip(s, lv) {
    const lensM = (app.state.lens?.id || "").startsWith(lv.prefix) ? app.state.lens.id.slice(2) : null;
    const rows = ["population", "income", "spending", "poverty", "gini", "unemployment", "participation"]
      .filter((m) => s[m] != null)
      .map((m) => `<tr${m === lensM ? ' class="hl"' : ""}><td>${NAMES[m]}</td><td style="text-align:right"><b>${fmt(m, s[m])}</b></td></tr>`).join("");
    const yr = Math.max(...Object.values(s.years || { x: 0 }));
    return `<b>${esc(s.name)}</b><br><span class="muted">${esc(s.state)}${s.parlimen ? " · " + esc(s.parlimen) : ""}</span>
      <table class="seat-tip">${rows}</table><span class="muted">DOSM ${yr || ""}</span>`;
  }

  // shared links: an electoral lens in the address loads the seats too
  if (LEVELS.some(shown)) load();
  app.electoral = { on, load };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
