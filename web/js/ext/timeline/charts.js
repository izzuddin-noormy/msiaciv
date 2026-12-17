// Small multiples: every yearly series the public data has for the place in focus, 2015 → 2030, with the
// published years, the estimates, the projection and (when one is on) the scenario's alternate path.
const SHOW = ["population", "gdp", "gdp_pc", "income", "wages", "basket", "poverty", "unemployment", "employed", "spending", "gini",
  "life", "births", "deaths", "doctors", "treated_water", "cars"];
const NAME_MS = {
  population: "Penduduk", gdp: "KDNK", gdp_pc: "KDNK per kapita", income: "Pendapatan isi rumah median",
  poverty: "Kemiskinan", unemployment: "Pengangguran", employed: "Penduduk bekerja", spending: "Perbelanjaan isi rumah",
  gini: "Ketaksamaan (Gini)", life: "Jangka hayat", births: "Kadar kelahiran", wages: "Gaji median",
  deaths: "Kadar kematian", doctors: "Doktor per 10,000", treated_water: "Air terawat", cars: "Kereta baharu per 1,000", basket: "Kos sara hidup (bakul)",
};

const W = 210, H = 86, PAD = { l: 4, r: 4, t: 6, b: 14 };

function fmt(m, v) {
  if (v == null || !isFinite(v)) return "–";
  const big = (x) => (x >= 1e12 ? (x / 1e12).toFixed(2) + "T" : x >= 1e9 ? (x / 1e9).toFixed(1) + "B" : x >= 1e6 ? (x / 1e6).toFixed(2) + "M" : x >= 1e4 ? (x / 1e3).toFixed(0) + "K" : Math.round(x).toLocaleString("en-US"));
  if (m.format === "pct") return (v * 100).toFixed(v < 0.1 ? 1 : 0) + "%";
  if (m.format === "usd") return "RM" + big(v);
  if (m.format === "int") return big(v);
  if (m.format === "years") return v.toFixed(1);
  return v.toFixed(m.id === "gini" ? 3 : 1);
}

function path(pts, x, y) {
  return pts.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
}

export function renderCharts(el, o) {
  const { E, focus, year, scenario, L } = o;
  const first = E.first, horizon = E.horizon;
  const cards = [];
  for (const mid of SHOW) {
    const m = E.measures.find((x) => x.id === mid);
    if (!m) continue;
    let base, scn;
    try {
      base = E.placeSeries(focus.ref, mid).points;
      scn = scenario ? E.placeSeries(focus.ref, mid, scenario).points : null;
    } catch {
      continue;
    }
    if (base.length < 2) continue;
    cards.push(card(m, base, scn, mid));
  }
  for (const d of o.datasets || []) {
    const pts = o.datasetSeries(d);
    if (pts.length) cards.push(card({ id: "org:" + d.id, name: d.name, format: d.format || "float", unit: d.unit }, pts, null, null, true));
  }

  function card(m, base, scn, mid, org = false) {
    const all = [...base, ...(scn || [])].map((p) => p.value).filter((v) => v != null && isFinite(v));
    let lo = Math.min(...all), hi = Math.max(...all);
    if (lo === hi) { lo -= Math.abs(lo) * 0.05 || 1; hi += Math.abs(hi) * 0.05 || 1; }
    const padv = (hi - lo) * 0.08;
    lo -= padv; hi += padv;
    const x = (yr) => PAD.l + ((yr - first) / (horizon - first)) * (W - PAD.l - PAD.r);
    const y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const seg = (kinds) => {
      // consecutive runs of points whose kind is in `kinds` (sharing endpoints so lines join)
      const runs = [];
      let cur = null;
      base.forEach((p, i) => {
        const inK = kinds.some((k) => p.kind.startsWith(k));
        if (inK) {
          if (!cur) { cur = i > 0 ? [base[i - 1]] : []; runs.push(cur); }
          cur.push(p);
        } else cur = null;
      });
      return runs.filter((r) => r.length > 1).map((r) => path(r, x, y)).join("");
    };
    const cur = base.find((p) => p.year === year);
    const cs = scn?.find((p) => p.year === year);
    const v0 = base[0];
    const show = cs ?? cur;
    const ch = show && v0 && v0.value ? (show.value - v0.value) / Math.abs(v0.value) : null;
    const name = org ? m.name : (document.documentElement.lang === "ms" && NAME_MS[mid]) || m.name;
    const projX = x(E.lastActual + 0.5);
    const firstYear = base[0].year;
    return `<figure class="tl-card${org ? " org" : ""}" data-mid="${mid || ""}">
      <figcaption><span class="nm">${esc(name)}</span><span class="val">${fmt(m, show?.value)}${
        cs && cur ? `<em class="${cs.value >= cur.value ? "up" : "down"}"> ${cs.value >= cur.value ? "+" : "−"}${fmt(m, Math.abs(cs.value - cur.value))}</em>` : ""}</span></figcaption>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(name)} ${firstYear}–${horizon}">
        <rect x="${projX}" y="0" width="${W - projX}" height="${H - PAD.b}" class="projzone"/>
        <path d="${seg(["actual"])}" class="ln act"/>
        <path d="${seg(["estimate", "interp"])}" class="ln est"/>
        <path d="${seg(["projected"])}" class="ln proj"/>
        ${org ? `<path d="${path(base, x, y)}" class="ln orgl"/>` : ""}
        ${scn ? `<path d="${path(scn.filter((p) => p.year >= E.lastActual - 1), x, y)}" class="ln scn"/>` : ""}
        <line x1="${x(year)}" x2="${x(year)}" y1="0" y2="${H - PAD.b}" class="cursor"/>
        ${show ? `<circle cx="${x(year)}" cy="${y(show.value)}" r="2.6" class="${cs ? "dot scn" : "dot"}"/>` : ""}
        <text x="${PAD.l}" y="${H - 3}" class="ax">${firstYear}</text>
        <text x="${W - PAD.r}" y="${H - 3}" class="ax" text-anchor="end">${horizon}</text>
      </svg>
      <div class="sub">${ch == null ? "" : `${ch >= 0 ? "▲" : "▼"} ${(Math.abs(ch) * 100).toFixed(1)}% ${L("since", "sejak")} ${firstYear}`}${
        mid && o.lensFor(mid) ? ` · <button class="lk" data-lens="${o.lensFor(mid)}">${L("map", "peta")}</button>` : ""}</div>
    </figure>`;
  }

  el.innerHTML = `
    <div class="tl-ph">
      <div><b>${esc(focus.name)}</b> <span class="muted">${first}–${horizon}${scenario ? ` · ${L("scenario", "senario")}: ${esc(o.scenarioName)}` : ""}</span></div>
      <div class="tl-legend"><i class="act"></i>${L("published", "diterbitkan")} <i class="est"></i>${L("estimated", "anggaran")} <i class="proj"></i>${L("trend", "trend")}${scenario ? ` <i class="scn"></i>${L("scenario", "senario")}` : ""}</div>
    </div>
    <div class="tl-grid">${cards.join("") || `<p class="muted">${L("No yearly series for this place.", "Tiada siri tahunan bagi tempat ini.")}</p>`}</div>
    <p class="tl-foot muted">${L("Click a chart to move to that year. Projections follow each series' recent trend, flattening over time; see the Almanac.",
      "Klik carta untuk ke tahun itu. Unjuran mengikut trend terkini setiap siri dan semakin mendatar; lihat Almanak.")}</p>`;

  el.querySelectorAll(".tl-card svg").forEach((svg) => {
    svg.addEventListener("click", (e) => {
      const r = svg.getBoundingClientRect();
      const f = (e.clientX - r.left) / r.width;
      o.onYear(first + Math.round(((f * W - PAD.l) / (W - PAD.l - PAD.r)) * (horizon - first)));
    });
  });
  el.querySelectorAll("button.lk").forEach((b) => b.addEventListener("click", () => o.onLens(b.dataset.lens)));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
