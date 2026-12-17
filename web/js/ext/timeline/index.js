// Timeline: play the map from 2015 to 2030, read every yearly series for the place in focus, and see a scenario's
// alternate future next to the baseline. An organisation's own data reaches the map through its self-hosted msiaciv
// MCP server (mcp/ in the repo): datasets become lenses or point layers, scenarios become alternate timelines, and an
// AI agent connected to that server can move the year, the lens and the focus.
//
// Data: timeline.json (pipeline/build/timeline.py). Numbers: ../../timeline/engine.js, shared with the server.
import { createEngine } from "../../timeline/engine.js";
import { LANG } from "../../i18n.js";
import { connectServer } from "./server.js";
import { renderCharts } from "./charts.js";

const BM = LANG === "ms";
const L = (en, ms) => (BM ? ms : en);
const LENS_MEASURE = { density: "density", income: "income", poverty: "poverty", gini: "gini", spending: "spending",
  unemployment: "unemployment", births: "births", life: "life", wages: "wages", doctors: "doctors", deaths: "deaths",
  treated_water: "treated_water", basket: "basket" };
const RAMP = ["#0b2a2e", "#165a5c", "#2f8f83", "#7cc29a", "#d4ecb0", "#ffffe0"];

export async function install(app) {
  const T = await app.loadData("timeline");
  if (!T) return;
  const E = createEngine(T);
  const size = app.w.grid.size;
  const st = {
    year: T.last_actual, playing: false, timer: null,
    scenarios: new Map(), scenario: null, showScenario: true,
    datasets: new Map(), pointsOn: true, focus: null, chartsOpen: false, server: null,
  };
  app.timeline = { engine: E, state: st };
  const originals = new Map();

  // ---- DOM ------------------------------------------------------------------------------------------------------
  const bar = document.createElement("div");
  bar.id = "timeline-bar";
  bar.className = "panel tl-bar";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", L("Timeline", "Garis masa"));
  bar.innerHTML = `
    <button class="tl-play btn-plain" aria-label="${L("Play the timeline", "Main garis masa")}" title="${L("Play / pause (Space)", "Main / jeda (Space)")}">▶</button>
    <div class="tl-track">
      <input class="tl-range" type="range" min="${E.first}" max="${E.horizon}" step="1" value="${st.year}"
        aria-label="${L("Year", "Tahun")}">
      <div class="tl-proj" aria-hidden="true"></div>
      <div class="tl-ticks" aria-hidden="true"></div>
    </div>
    <div class="tl-year"><b></b><span class="tl-kind"></span></div>
    <div class="tl-nat"></div>
    <select class="tl-scn" aria-label="${L("Scenario", "Senario")}" hidden></select>
    <button class="tl-charts btn-plain" aria-expanded="false" title="${L("Every yearly series for the place in focus", "Semua siri tahunan bagi tempat yang difokuskan")}">📈 <span>${L("Trends", "Trend")}</span></button>
    <button class="tl-conn btn-plain" title="${L("Connect your organisation's msiaciv data server (MCP)", "Sambung pelayan data msiaciv organisasi anda (MCP)")}"><i class="dot"></i><span>${L("Data", "Data")}</span></button>`;
  document.body.appendChild(bar);
  const panel = document.createElement("div");
  panel.id = "timeline-panel";
  panel.className = "panel tl-panel";
  panel.hidden = true;
  document.body.appendChild(panel);

  const $ = (s) => bar.querySelector(s);
  const range = $(".tl-range"), playBtn = $(".tl-play"), yearEl = $(".tl-year b"), kindEl = $(".tl-kind");
  const natEl = $(".tl-nat"), scnSel = $(".tl-scn"), chartsBtn = $(".tl-charts"), connBtn = $(".tl-conn");
  const span = E.horizon - E.first;
  $(".tl-proj").style.left = `${((T.last_actual - E.first + 0.5) / span) * 100}%`;
  $(".tl-ticks").innerHTML = E.years.map((y) => `<i style="left:${((y - E.first) / span) * 100}%" class="${y > T.last_actual ? "p" : ""}${y % 5 === 0 ? " big" : ""}"></i>`).join("");

  const fmtN = (v) => (v == null ? "–" : v >= 1e12 ? (v / 1e12).toFixed(2) + "T" : v >= 1e9 ? (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? (v / 1e3).toFixed(0) + "K" : String(Math.round(v)));
  const activeScenario = () => (st.showScenario && st.scenario ? st.scenarios.get(st.scenario) || null : null);

  // ---- the map --------------------------------------------------------------------------------------------------
  function lensMeasure(lens) {
    if (!lens) return null;
    if (lens._tl) return lens._tl;
    return LENS_MEASURE[lens.id] || null;
  }
  function recolour() {
    const lens = app.state.lens;
    const mid = lensMeasure(lens);
    if (!mid) return;
    const scn = activeScenario();
    if (!originals.has(lens.id)) originals.set(lens.id, lens.values);
    if (mid.dataset) {
      lens.values = datasetHexValues(st.datasets.get(mid.dataset), st.year);
    } else {
      lens.values = st.year === T.last_actual && !scn ? originals.get(lens.id) : E.hexValues(mid, st.year, size, scn);
    }
    lens._ver = `y${st.year}|${st.scenario || ""}|${mid.dataset ? st.datasets.get(mid.dataset)?.loaded : ""}`;
    app.setBand(null);
    app.lensDock?.render?.(lens, null);
    app.invalidate();
  }

  function setYear(y, { fromServer = false } = {}) {
    y = Math.max(E.first, Math.min(E.horizon, Math.round(+y)));
    st.year = y;
    range.value = y;
    yearEl.textContent = y;
    const proj = y > T.last_actual;
    bar.classList.toggle("projected", proj);
    const scn = activeScenario();
    kindEl.textContent = proj ? (scn ? L(" scenario", " senario") : L(" projected", " unjuran")) : y === T.last_actual ? L(" latest", " terkini") : "";
    const pop = E.placeSeries("nation", "population", scn).points.find((p) => p.year === y);
    const gdp = E.placeSeries("nation", "gdp", scn).points.find((p) => p.year === y);
    natEl.innerHTML = `👥 ${fmtN(pop?.value)} · 💰 RM${fmtN(gdp?.value)}`;
    natEl.title = L("Malaysia in ", "Malaysia pada ") + y + (proj ? L(" (projected)", " (unjuran)") : "");
    recolour();
    pointsLayerVer++;
    if (st.chartsOpen) drawCharts();
    app.hash.update();
    if (!fromServer) st.server?.report?.({ year: y });
  }

  function play(on = !st.playing) {
    st.playing = on;
    playBtn.textContent = on ? "❚❚" : "▶";
    playBtn.setAttribute("aria-label", on ? L("Pause", "Jeda") : L("Play the timeline", "Main garis masa"));
    clearInterval(st.timer);
    if (!on) return;
    if (st.year >= E.horizon) setYear(E.first);
    st.timer = setInterval(() => {
      if (st.year >= E.horizon) return play(false);
      setYear(st.year + 1);
    }, 900);
  }

  range.addEventListener("input", () => { play(false); setYear(range.value); });
  playBtn.addEventListener("click", () => play());
  app.on("lens", () => recolour());
  addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (e.code === "Space") { e.preventDefault(); play(); }
    else if (e.key === "[") { play(false); setYear(st.year - 1); }
    else if (e.key === "]") { play(false); setYear(st.year + 1); }
  });

  // ---- focus + charts -------------------------------------------------------------------------------------------
  function focusOf(sel) {
    if (!sel) return { ref: "nation", name: "Malaysia" };
    if (sel.kind === "city") {
      const c = sel.city;
      const ids = (c.counties || []).filter((g) => T.districts[g]);
      return ids.length === 1 ? { ref: ids[0], name: c.full || c.name } : { ref: { districts: ids, name: c.full || c.name, id: "city:" + c.id }, name: c.full || c.name };
    }
    if (sel.kind === "state") {
      const ab = sel.info?.abbr || app.w.raw.states[sel.index]?.abbr;
      return ab && T.states[ab] ? { ref: ab, name: T.states[ab].name } : { ref: "nation", name: "Malaysia" };
    }
    return { ref: "nation", name: "Malaysia" };
  }
  st.focus = focusOf(null);
  app.on("select", (sel) => {
    st.focus = focusOf(sel);
    if (st.chartsOpen) drawCharts();
    st.server?.report?.({ focus: st.focus.name });
  });
  function drawCharts() {
    renderCharts(panel, {
      E, T, focus: st.focus, year: st.year, scenario: activeScenario(), scenarioName: st.scenario, L,
      lensFor: (mid) => Object.entries(LENS_MEASURE).find(([, m]) => m === mid)?.[0] || null,
      onYear: (y) => { play(false); setYear(y); },
      onLens: (id) => app.setLens(id),
      datasets: [...st.datasets.values()].filter((d) => d.kind === "district"),
      datasetSeries: (d) => datasetFocusSeries(d),
    });
  }
  chartsBtn.addEventListener("click", () => {
    st.chartsOpen = !st.chartsOpen;
    panel.hidden = !st.chartsOpen;
    chartsBtn.setAttribute("aria-expanded", String(st.chartsOpen));
    if (st.chartsOpen) drawCharts();
  });

  // ---- scenarios ------------------------------------------------------------------------------------------------
  function refreshScenarioSelect() {
    scnSel.hidden = st.scenarios.size === 0;
    scnSel.innerHTML = `<option value="">${L("Baseline (trend)", "Garis dasar (trend)")}</option>` +
      [...st.scenarios.keys()].map((n) => `<option value="${escAttr(n)}"${n === st.scenario ? " selected" : ""}>${escHtml(n)}</option>`).join("");
  }
  scnSel.addEventListener("change", () => { st.scenario = scnSel.value || null; setYear(st.year); st.server?.report?.({ scenario: st.scenario }); });
  function upsertScenario(s) {
    if (!s?.name) return;
    st.scenarios.set(s.name, s);
    refreshScenarioSelect();
  }

  // ---- organisation datasets --------------------------------------------------------------------------------------
  // dataset = { id, name, unit, kind: "district" | "points", higher_is, rows: [{district, year?, value}] |
  //             points: [{lon, lat, label, value?, year?, group?}] }
  function datasetDistrictValues(d, year) {
    const vals = new Map();
    let bestYear = null;
    for (const r of d.rows || []) if (r.year == null || r.year <= year) bestYear = Math.max(bestYear ?? -Infinity, r.year ?? -Infinity);
    for (const r of d.rows || []) {
      if (r.year != null && r.year > year) continue;
      const prev = vals.get(r.district);
      if (!prev || (r.year ?? -Infinity) >= (prev.year ?? -Infinity)) vals.set(r.district, r);
    }
    return vals;
  }
  function datasetHexValues(d, year) {
    const vals = datasetDistrictValues(d, year);
    const perDistrict = E.districts.map((x) => vals.get(x.id)?.value ?? null);
    const out = new Array(size).fill(null);
    const sh = T.hex_shares;
    const acc = new Map();
    for (let k = 0; k < sh.length; k += 3) {
      const v = perDistrict[sh[k + 1]];
      if (v == null) continue;
      const a = acc.get(sh[k]) || [0, 0];
      a[0] += v * sh[k + 2]; a[1] += sh[k + 2];
      acc.set(sh[k], a);
    }
    for (const [c, [s, w]] of acc) out[c] = w ? s / w : null;
    return out;
  }
  function datasetFocusSeries(d) {
    const ref = st.focus.ref;
    const ids = ref === "nation" ? E.districts.map((x) => x.id) : typeof ref === "object" ? ref.districts
      : T.districts[ref] ? [ref] : E.districts.filter((x) => x.state === ref).map((x) => x.id);
    const set = new Set(ids);
    const pts = [];
    for (const y of E.years) {
      const vals = datasetDistrictValues(d, y);
      let s = 0, n = 0;
      for (const [g, r] of vals) if (set.has(g) && r.value != null) { s += r.value; n++; }
      if (n) pts.push({ year: y, value: d.aggregate === "mean" ? s / n : s, kind: "org" });
    }
    return pts;
  }
  function datasetLens(d) {
    const all = (d.rows || []).map((r) => r.value).filter((v) => v != null && isFinite(v)).sort((a, b) => a - b);
    const q = (p) => all[Math.min(all.length - 1, Math.max(0, Math.round(p * (all.length - 1))))];
    const lens = {
      id: "org:" + d.id, group: "org", name: d.name, icon: "l-income", emoji: "🏢", unit: d.unit || "",
      format: d.format || "float", scale: "linear", ramp: d.ramp || RAMP, higher_is: d.higher_is || "neutral",
      domain: all.length ? [q(0.02), q(0.98) === q(0.02) ? q(0.02) + 1 : q(0.98)] : [0, 1],
      description: (d.description ? d.description + " " : "") + L("Organisation data from your msiaciv data server; not public data.", "Data organisasi daripada pelayan data msiaciv anda; bukan data awam."),
      source: null, _tl: { dataset: d.id }, sourceLine: `${d.source && d.source !== "organisation" ? d.source : L("Your organisation", "Organisasi anda")} · ${L("loaded", "dimuat")} ${String(d.loaded || "").slice(0, 10)}`,
    };
    lens.values = datasetHexValues(d, st.year);
    return lens;
  }
  function upsertDataset(d) {
    if (!d?.id) return;
    if (d.kind === "points") {
      for (const p of d.points || []) [p.x, p.y] = E.lonLatToMap(p.lon, p.lat);
    }
    st.datasets.set(d.id, d);
    pointsLayerVer++;
    app.invalidate();
    if (st.chartsOpen) drawCharts();
  }
  function showDataset(id) {
    const d = st.datasets.get(id);
    if (!d) return false;
    if (d.kind === "district") app.setLens(datasetLens(d));
    else { st.pointsOn = true; app.invalidate(); }
    return true;
  }

  // Points: one static layer for every point dataset (filtered by year), coloured per dataset.
  let pointsLayerVer = 0;
  const PCOLS = ["#ff7a59", "#59c3ff", "#c77dff", "#ffd166", "#06d6a0", "#ef476f"];
  const visiblePoints = () => {
    const out = [];
    let k = 0;
    for (const d of st.datasets.values()) {
      if (d.kind !== "points") continue;
      const col = d.color || PCOLS[k++ % PCOLS.length];
      for (const p of d.points || []) if (p.year == null || p.year <= st.year) out.push({ ...p, d, col, future: p.year != null && p.year > T.last_actual });
    }
    return out;
  };
  app.registerStaticLayer({
    id: "org-points", z: 69,
    visible: () => st.pointsOn && [...st.datasets.values()].some((d) => d.kind === "points"),
    sig: () => `${pointsLayerVer}|${st.year}`,
    draw(ctx, vp) {
      const s = vp.s;
      for (const p of visiblePoints()) {
        if (p.x < vp.x0 - 50 || p.x > vp.x1 + 50 || p.y < vp.y0 - 50 || p.y > vp.y1 + 50) continue;
        const r = Math.max(3, Math.min(9, 3 + Math.sqrt(p.value || 1) * 0.15)) / s;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = p.col;
        ctx.globalAlpha = p.future ? 0.55 : 0.95;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = (p.future ? 2 : 1.2) / s;
        if (p.future) ctx.setLineDash([3 / s, 2 / s]);
        ctx.strokeStyle = "#10161d";
        ctx.stroke();
        ctx.setLineDash([]);
      }
    },
    hit(x, y, Rpx) {
      const s = Rpx / app.w.grid.R;
      let best = null, bd = (10 / s) ** 2;
      for (const p of visiblePoints()) {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    },
    tooltip: (p) => `<b>${escHtml(p.label || p.d.name)}</b><br>${escHtml(p.d.name)}${p.value != null ? ` · ${escHtml(String(p.value))} ${escHtml(p.d.unit || "")}` : ""}${p.year != null ? `<br>${L("From", "Mulai")} ${p.year}` : ""}<br><span class="muted">${L("Organisation data (not public)", "Data organisasi (bukan awam)")}</span>`,
  });

  // ---- server -----------------------------------------------------------------------------------------------------
  st.server = connectServer({
    button: connBtn, L,
    onDataset: upsertDataset,
    onRemoveDataset: (id) => { st.datasets.delete(id); pointsLayerVer++; app.invalidate(); },
    onScenario: upsertScenario,
    onRemoveScenario: (name) => { st.scenarios.delete(name); if (st.scenario === name) st.scenario = null; refreshScenarioSelect(); setYear(st.year); },
    onView: (v) => applyView(v),
    snapshot: () => ({ year: st.year, lens: app.state.lens?.id || null, focus: st.focus.name, scenario: st.scenario }),
  });

  function applyView(v) {
    if (!v) return;
    if (v.scenario !== undefined) {
      st.scenario = v.scenario && st.scenarios.has(v.scenario) ? v.scenario : null;
      refreshScenarioSelect();
    }
    if (v.dataset) showDataset(v.dataset);
    else if (v.lens !== undefined) app.setLens(v.lens || null);
    if (v.place) {
      const t = E.resolve(v.place);
      if (t?.type === "state") app.selectState(t.id);
      else if (t?.type === "district") {
        const city = app.data.cities.find((c) => (c.counties || []).includes(t.id));
        if (city) app.selectCity(city.id);
      } else if (t?.type === "nation") { app.clearSelection(); app.home(); }
    }
    if (v.charts != null && !!v.charts !== st.chartsOpen) chartsBtn.click();
    if (v.year != null) setYear(v.year, { fromServer: true });
    else setYear(st.year, { fromServer: true });
    if (v.play != null) play(!!v.play);
  }

  // URL: #year=2028&scn=<name>
  app.hash.register("year", {
    get: () => (st.year !== T.last_actual ? String(st.year) : null),
    set: (v) => setYear(v ? +v : T.last_actual),
  });

  // The map rewrites the address before extensions load, so a shared link's year is read from the address the page
  // opened with.
  const y0 = new URLSearchParams((window.__initialHash || "").replace(/^#/, "")).get("year");
  setYear(y0 && !new URLSearchParams(location.hash.slice(1)).get("year") ? +y0 : st.year);
  app.emit?.("timeline", { engine: E });
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const escAttr = escHtml;
