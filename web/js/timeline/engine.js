// msiaciv timeline engine: history from timeline.json, a transparent trend projection to the horizon, and what-if
// scenarios built from "shocks". Pure ES module, no DOM: the map (browser) and the MCP server (Node) both use it, so
// an agent and the map always see the same numbers.
//
// Every number it returns is one of:
//   actual     published by DOSM for that year
//   estimate   made by a rule in pipeline/build/timeline.py (e.g. district GDP after 2020)
//   interp     a gap between two published years, filled with a straight line
//   projected  after the last published year: the trend rule below, plus the scenario's shocks
//
// Trend rule (ASSUMPTIONS, all editable per scenario):
//   counts and money (population, GDP, income …): compound growth fitted to the last `trend_points` published
//     points (least squares on log values), capped at ±max_growth a year;
//   shares (poverty, unemployment): compound change fitted on logs, capped at ±max_rate_change a year and damped by
//     `damping` each year, so a falling rate flattens out instead of hitting zero;
//   indices (Gini, birth rate, life expectancy): the straight-line slope of the last `trend_points` points, damped
//     the same way and kept inside the measure's bounds.
// Shocks (a scenario's list of changes) act on districts; a state or national shock is shared among its districts
// in proportion to population. Their spill-overs use the stated ASSUMPTIONS and nothing else.

export const ASSUMPTIONS = {
  trend_points: 5,          // published points used to fit a trend
  max_growth: 0.06,         // cap on compound growth a year for counts and money (±)
  max_rate_change: 0.15,    // cap on a share's (poverty, unemployment) relative change a year (±)
  damping: 0.8,             // a rate's or index's yearly trend is multiplied by this each projected year
  residents_per_job: 1.6,   // people who move in with each job not filled locally (worker + family)
  local_hire_share: 0.5,    // share of new jobs filled by residents who were unemployed …
  frictional_share: 0.5,    // … but this share of today's unemployed stay unemployed whatever happens (job changes,
                            // mismatch); jobs that cannot be filled locally bring people in
  income_pass_through: 0.3, // % change in GDP per person → this × % change in median household income
  poverty_elasticity: -1.5, // % change in median income → this × % change in poverty rate
  ramp_years: 2,            // a shock reaches full size over this many years
};

const BOUNDS = {
  poverty: [0, 1], unemployment: [0, 0.5], gini: [0.15, 0.7], births: [3, 40], life: [55, 90],
};

const COUNT = new Set(["count", "money"]);

export function createEngine(timeline, baseAssumptions = {}) {
  const T = timeline;
  const first = T.first_year, horizon = T.horizon, lastActual = T.last_actual;
  const years = [];
  for (let y = first; y <= horizon; y++) years.push(y);
  const measures = new Map(T.measures.map((m) => [m.id, m]));
  const order = T.districts_order;
  const dIndex = new Map(order.map((g, i) => [g, i]));
  const districts = order.map((g) => T.districts[g] || { name: g, state: null });
  const stateDistricts = new Map();
  districts.forEach((d, i) => {
    if (!d.state) return;
    if (!stateDistricts.has(d.state)) stateDistricts.set(d.state, []);
    stateDistricts.get(d.state).push(i);
  });

  // ---- one series: history + baseline projection --------------------------------------------------------------
  function baseSeries(rec, mid, A) {
    const m = measures.get(mid);
    const s = rec?.[mid];
    if (!m || !s || !s.v) return null;
    const pts = Object.entries(s.v).map(([y, v]) => [+y, v]).filter(([, v]) => v != null).sort((a, b) => a[0] - b[0]);
    if (!pts.length) return null;
    const est = new Set(s.est || []);
    const out = new Map();
    for (const [y, v] of pts) out.set(y, { v, kind: est.has(y) ? "estimate" : "actual" });
    // fill gaps between published years
    for (let k = 1; k < pts.length; k++) {
      const [y0, v0] = pts[k - 1], [y1, v1] = pts[k];
      for (let y = y0 + 1; y < y1; y++) out.set(y, { v: v0 + ((v1 - v0) * (y - y0)) / (y1 - y0), kind: "interp" });
    }
    // project
    const fit = pts.slice(-A.trend_points);
    const [yl, vl] = pts[pts.length - 1];
    if (m.kind === "rate") {
      // shares (poverty, unemployment): compound change fitted on logs, capped, damped — approaches but never
      // reaches zero, the way a falling rate does
      let r = 0;
      if (fit.length >= 2 && fit.every(([, v]) => v > 0)) {
        const xs = fit.map(([y]) => y), ls = fit.map(([, v]) => Math.log(v));
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length, ml = ls.reduce((a, b) => a + b, 0) / ls.length;
        let num = 0, den = 0;
        for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ls[i] - ml); den += (xs[i] - mx) ** 2; }
        r = den ? Math.exp(num / den) - 1 : 0;
      }
      r = Math.max(-A.max_rate_change, Math.min(A.max_rate_change, r));
      const [lo, hi] = BOUNDS[mid] || [0, 1];
      let v = vl;
      for (let y = yl + 1, k = 0; y <= horizon; y++, k++) {
        v = Math.max(lo, Math.min(hi, v * (1 + r * A.damping ** (k + 1))));
        out.set(y, { v, kind: "projected" });
      }
    } else if (COUNT.has(m.kind)) {
      let g = 0;
      if (fit.length >= 2 && fit.every(([, v]) => v > 0)) {
        const xs = fit.map(([y]) => y), ls = fit.map(([, v]) => Math.log(v));
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length, ml = ls.reduce((a, b) => a + b, 0) / ls.length;
        let num = 0, den = 0;
        for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ls[i] - ml); den += (xs[i] - mx) ** 2; }
        g = den ? Math.exp(num / den) - 1 : 0;
      }
      g = Math.max(-A.max_growth, Math.min(A.max_growth, g));
      for (let y = yl + 1; y <= horizon; y++) out.set(y, { v: vl * (1 + g) ** (y - yl), kind: "projected" });
    } else {
      let slope = 0;
      if (fit.length >= 2) {
        const xs = fit.map(([y]) => y), vs = fit.map(([, v]) => v);
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length, mv = vs.reduce((a, b) => a + b, 0) / vs.length;
        let num = 0, den = 0;
        for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (vs[i] - mv); den += (xs[i] - mx) ** 2; }
        slope = den ? num / den : 0;
      }
      const [lo, hi] = BOUNDS[mid] || [-Infinity, Infinity];
      let v = vl;
      for (let y = yl + 1, k = 0; y <= horizon; y++, k++) {
        v = Math.max(lo, Math.min(hi, v + slope * A.damping ** (k + 1)));
        out.set(y, { v, kind: "projected" });
      }
    }
    return out;
  }

  // ---- scenarios ----------------------------------------------------------------------------------------------
  // scenario = { name, assumptions?: {...}, shocks: [ {target, kind, value, from, to?, ramp?, measure?, mode?, label?} ] }
  //   target: "nation" | state code (JHR) or name | district geoid (0101) or name
  //   kind:   "jobs"        value new jobs (from `from`, ramping in)
  //           "population"  value extra residents
  //           "gdp"         value extra RM / year
  //           "measure"     sets measure `measure` by `value` (mode "add" | "pct")
  //   from/to: first and last year in force (to defaults to the horizon)
  const cache = new Map();

  function resolve(ref) {
    if (ref && typeof ref === "object" && Array.isArray(ref.districts)) {
      const idx = ref.districts.map((g) => dIndex.get(String(g))).filter((i) => i != null);
      return idx.length ? { type: "group", idx, id: ref.id || idx.map((i) => order[i]).join("+"), name: ref.name || "Selection" } : null;
    }
    if (ref == null || ref === "nation" || /^malaysia$/i.test(ref)) return { type: "nation" };
    const r = String(ref).trim();
    if (dIndex.has(r)) return { type: "district", i: dIndex.get(r), id: r };
    if (stateDistricts.has(r.toUpperCase())) return { type: "state", id: r.toUpperCase() };
    const low = r.toLowerCase();
    for (const [ab, rec] of Object.entries(T.states)) if (rec.name.toLowerCase() === low) return { type: "state", id: ab };
    const hits = districts.map((d, i) => [d, i]).filter(([d]) => d.name.toLowerCase() === low);
    if (hits.length === 1) return { type: "district", i: hits[0][1], id: order[hits[0][1]] };
    const part = districts.map((d, i) => [d, i]).filter(([d]) => d.name.toLowerCase().includes(low));
    if (part.length === 1) return { type: "district", i: part[0][1], id: order[part[0][1]] };
    return null;
  }

  function districtTargets(ref, A, year) {
    const t = resolve(ref);
    if (!t) return [];
    if (t.type === "district") return [[t.i, 1]];
    const idx = t.type === "group" ? t.idx : t.type === "state" ? stateDistricts.get(t.id) || [] : districts.map((_, i) => i);
    const pops = idx.map((i) => baseline(i, "population", A)?.get(Math.min(year, horizon))?.v || 0);
    const tot = pops.reduce((a, b) => a + b, 0) || 1;
    return idx.map((i, k) => [i, pops[k] / tot]);
  }

  const lastYearCache = new Map();
  function measureLastYear(mid) {
    if (!lastYearCache.has(mid)) {
      let m = -Infinity;
      const src = mid === "gdp_pc" ? "gdp" : mid;
      for (const d of [...districts, ...Object.values(T.states)]) for (const y of Object.keys(d[src]?.v || {})) m = Math.max(m, +y);
      lastYearCache.set(mid, m);
    }
    return lastYearCache.get(mid);
  }

  const baseCache = new Map();
  function baseline(i, mid, A) {
    const key = `${i}|${mid}|${JSON.stringify(A)}`;
    if (!baseCache.has(key)) {
      // A measure published by state only (wages, doctors …), or a district with no figure: the state's series.
      let rec = districts[i];
      if (!rec?.[mid] && (measures.get(mid)?.level === "state" || measures.get(mid)?.level === "nation") && T.states[rec?.state]?.[mid]) rec = T.states[rec.state];
      baseCache.set(key, baseSeries(rec, mid, A));
    }
    return baseCache.get(key);
  }

  function ramp(sh, y, A) {
    const from = sh.from ?? lastActual + 1, to = sh.to ?? horizon;
    if (y < from || y > to) return 0;
    const r = sh.ramp ?? A.ramp_years;
    return r > 0 ? Math.min(1, (y - from + 1) / r) : 1;
  }

  // Apply a scenario to every district: returns Map(i → Map(mid → Map(year → {v, kind})))
  function runScenario(scn) {
    const key = scn ? JSON.stringify(scn) : "baseline";
    if (cache.has(key)) return cache.get(key);
    const A = { ...ASSUMPTIONS, ...baseAssumptions, ...(scn?.assumptions || {}) };
    const deltas = new Map(); // i → year → {jobs, pop, gdp, measure: [{mid, mode, value}]}
    const touch = (i, y) => {
      if (!deltas.has(i)) deltas.set(i, new Map());
      const d = deltas.get(i);
      if (!d.has(y)) d.set(y, { jobs: 0, pop: 0, gdp: 0, meas: [] });
      return d.get(y);
    };
    for (const sh of scn?.shocks || []) {
      for (const y of years) {
        const f = ramp(sh, y, A);
        if (!f) continue;
        for (const [i, w] of districtTargets(sh.target, A, y)) {
          const d = touch(i, y);
          const v = (+sh.value || 0) * f * (sh.mode === "pct" ? 1 : w);
          if (sh.kind === "jobs") d.jobs += v;
          else if (sh.kind === "population") d.pop += v;
          else if (sh.kind === "gdp") d.gdp += v;
          else if (sh.kind === "measure" && sh.measure) d.meas.push({ mid: sh.measure, mode: sh.mode || "add", value: v });
        }
      }
    }
    const result = { A, scn, districts: new Map(), touched: new Set(deltas.keys()) };
    result.series = (i, mid) => {
      const k = `${i}|${mid}`;
      if (result.districts.has(k)) return result.districts.get(k);
      const base = mid === "gdp_pc" ? null : baseline(i, mid, A);
      let s = base;
      const dd = deltas.get(i);
      if (mid === "gdp_pc") {
        const p = result.series(i, "population"), g = result.series(i, "gdp");
        if (p && g) {
          s = new Map();
          for (const y of years) {
            const pv = p.get(y), gv = g.get(y);
            if (pv && gv && pv.v) s.set(y, { v: gv.v / pv.v, kind: gv.kind === "actual" && pv.kind === "actual" ? "actual" : (pv.kind === "projected" || gv.kind === "projected" ? "projected" : "estimate") });
          }
        } else s = baseline(i, "gdp_pc", A);
      } else if (dd && base) {
        s = new Map(base);
        const b = (m2, y) => baseline(i, m2, A)?.get(y)?.v;
        for (const [y, d] of dd) {
          const cur = s.get(y);
          if (!cur) continue;
          let v = cur.v;
          // jobs filled by local unemployed (limited by how many can take them) and by people moving in
          const e0 = b("employed", y), u0 = b("unemployment", y);
          const un0 = e0 && u0 != null && u0 < 1 ? (e0 / (1 - u0)) * u0 : 0;
          const local = Math.max(0, Math.min(d.jobs * Math.min(1, Math.max(0, A.local_hire_share)), un0 * (1 - A.frictional_share)));
          const movers = Math.max(0, d.jobs - local);
          if (mid === "population") v += d.pop + movers * A.residents_per_job;
          if (mid === "employed") v += d.jobs;
          if (mid === "gdp") {
            const ly = Math.min(y, lastActual);
            const gpw = (b("gdp", ly) || 0) / (b("employed", ly) || baseline(i, "employed", A)?.get(2024)?.v || Infinity);
            v += d.gdp + d.jobs * (isFinite(gpw) ? gpw : 0);
          }
          if (mid === "unemployment") {
            const u = cur.v, e = b("employed", y);
            if (e && u < 1) {
              const lf = e / (1 - u), un = lf * u;
              v = Math.max(0, un - local) / (lf + movers);
            }
          }
          if (mid === "income" || mid === "poverty" || mid === "spending") {
            const g0 = b("gdp", y), p0 = b("population", y);
            const g1 = result.series(i, "gdp")?.get(y)?.v, p1 = result.series(i, "population")?.get(y)?.v;
            if (g0 && p0 && g1 && p1) {
              const dpc = (g1 / p1) / (g0 / p0) - 1;
              const dinc = A.income_pass_through * dpc;
              if (mid === "income" || mid === "spending") v *= 1 + dinc;
              else v *= Math.max(0, 1 + A.poverty_elasticity * dinc);
            }
          }
          for (const mm of d.meas) if (mm.mid === mid) v = mm.mode === "pct" ? v * (1 + mm.value / 100) : v + mm.value;
          const [lo, hi] = BOUNDS[mid] || [-Infinity, Infinity];
          s.set(y, { v: Math.max(lo, Math.min(hi, v)), kind: cur.kind === "actual" || cur.kind === "estimate" ? cur.kind + "+scenario" : "projected" });
        }
      }
      result.districts.set(k, s);
      return s;
    };
    cache.set(key, result);
    return result;
  }

  // ---- aggregation for states and the nation -----------------------------------------------------------------
  const WEIGHT = { income: "population", spending: "population", poverty: "population", gini: "population",
    births: "population", life: "population", unemployment: "employed", gdp_pc: null, basket: "population",
    wages: "employed", deaths: "population", doctors: "population", treated_water: "population", cars: "population" };

  function aggregate(idx, mid, run, y) {
    const m = measures.get(mid);
    if (!m) return null;
    if (mid === "gdp_pc") {
      const g = aggregate(idx, "gdp", run, y), p = aggregate(idx, "population", run, y);
      return g != null && p ? g / p : null;
    }
    let sum = 0, wsum = 0, n = 0;
    for (const i of idx) {
      const v = run.series(i, mid)?.get(y)?.v;
      if (v == null) continue;
      if (COUNT.has(m.kind) && !WEIGHT[mid]) { sum += v; n++; continue; }
      const w = run.series(i, WEIGHT[mid] || "population")?.get(y)?.v || 0;
      sum += v * w; wsum += w; n++;
    }
    if (!n) return null;
    return COUNT.has(m.kind) && !WEIGHT[mid] ? sum : wsum ? sum / wsum : null;
  }

  function placeSeries(ref, mid, scn = null) {
    const t = resolve(ref);
    if (!t) throw new Error(`unknown place: ${ref}`);
    const run = runScenario(scn);
    if (t.type === "district") return { place: { type: "district", id: t.id, name: districts[t.i].name, state: districts[t.i].state }, measure: measures.get(mid), points: toPoints(run.series(t.i, mid)) };
    const rec = t.type === "state" ? T.states[t.id] : t.type === "group" ? { name: t.name } : T.nation;
    const own = t.type === "group" ? null : baseSeries(rec, mid, run.A);
    const idx = t.type === "group" ? t.idx : t.type === "state" ? stateDistricts.get(t.id) || [] : districts.map((_, i) => i);
    const baseRun = runScenario(null);
    const pts = [];
    for (const y of years) {
      const aggB = aggregate(idx, mid, baseRun, y);
      const aggS = scn ? aggregate(idx, mid, run, y) : aggB;
      const o = own?.get(y);
      let v = o ? o.v : aggS, kind = o ? o.kind : null;
      if (o && scn && aggB != null && aggS != null) v = o.v + (aggS - aggB);
      if (v != null) pts.push({ year: y, value: v, kind });
    }
    {
      // a value added up from districts: projected after the measure's last published year, otherwise the
      // weakest kind among its districts (interp < estimate < actual)
      const lastPub = measureLastYear(mid);
      for (const p of pts) {
        if (p.kind) continue;
        if (p.year > lastPub) { p.kind = scn ? "scenario" : "projected"; continue; }
        const kinds = idx.map((i) => run.series(i, mid)?.get(p.year)?.kind).filter(Boolean);
        p.kind = kinds.some((k) => k === "interp") ? "interp" : kinds.some((k) => k.startsWith("estimate") || k === "projected") ? "estimate" : "actual";
      }
    }
    return { place: { type: t.type, id: t.type === "nation" ? "nation" : t.id, name: rec.name }, measure: measures.get(mid), points: pts };
  }

  function toPoints(s) {
    if (!s) return [];
    return years.filter((y) => s.has(y)).map((y) => ({ year: y, value: s.get(y).v, kind: s.get(y).kind }));
  }

  // ---- per-district and per-hex values for a year (for the map) -----------------------------------------------
  const shares = [];
  for (let k = 0; k < T.hex_shares.length; k += 3) shares.push([T.hex_shares[k], T.hex_shares[k + 1], T.hex_shares[k + 2] / 1e4]);
  const land = new Map();
  for (let k = 0; k < T.hex_land.length; k += 3) land.set(T.hex_land[k], T.hex_land[k + 1] / T.hex_land[k + 2]);
  const byHex = new Map();
  for (const [cell, i, sh] of shares) {
    if (!byHex.has(cell)) byHex.set(cell, []);
    byHex.get(cell).push([i, sh]);
  }

  function districtValues(mid, year, scn = null) {
    const run = runScenario(scn);
    return districts.map((_, i) => run.series(i, mid)?.get(year)?.v ?? null);
  }

  // Values per hex cell (length gridSize): density = people ÷ land km²; others population-weighted means.
  function hexValues(mid, year, gridSize, scn = null) {
    const run = runScenario(scn);
    const out = new Array(gridSize).fill(null);
    const pop = districts.map((_, i) => run.series(i, "population")?.get(year)?.v ?? null);
    for (const [cell, parts] of byHex) {
      if (mid === "density") {
        let p = 0;
        for (const [i, sh] of parts) if (pop[i]) p += pop[i] * sh;
        const km2 = T.hex_km2 * (land.get(cell) || 1);
        out[cell] = p ? p / km2 : null;
        continue;
      }
      let s = 0, ws = 0;
      for (const [i, sh] of parts) {
        const v = run.series(i, mid)?.get(year)?.v;
        const w = (pop[i] || 0) * sh;
        if (v == null || !w) continue;
        s += v * w; ws += w;
      }
      out[cell] = ws ? s / ws : null;
    }
    return out;
  }

  // ---- what changed: scenario vs baseline -------------------------------------------------------------------
  function impact(scn, year = horizon, mids = ["population", "employed", "gdp", "gdp_pc", "income", "poverty", "unemployment"]) {
    const run = runScenario(scn), base = runScenario(null);
    const rows = [];
    for (const i of run.touched) {
      const r = { id: order[i], name: districts[i].name, state: districts[i].state };
      for (const mid of mids) {
        const a = base.series(i, mid)?.get(year)?.v, b = run.series(i, mid)?.get(year)?.v;
        if (a != null && b != null) r[mid] = { baseline: a, scenario: b, change: b - a, pct: a ? (b - a) / a : null };
      }
      rows.push(r);
    }
    const nation = {};
    for (const mid of mids) {
      const a = placeSeries("nation", mid).points.find((p) => p.year === year)?.value;
      const b = placeSeries("nation", mid, scn).points.find((p) => p.year === year)?.value;
      if (a != null && b != null) nation[mid] = { baseline: a, scenario: b, change: b - a, pct: a ? (b - a) / a : null };
    }
    return { year, assumptions: run.A, districts: rows, nation };
  }

  // ---- geography: lon/lat → map coordinates → hex cell → district ------------------------------------------
  const P = T.projection, G = T.grid;
  const rad = Math.PI / 180;
  const alb = (() => {
    const a = P.albers, R = P.r_earth_km;
    const p1 = a.lat1 * rad, p2 = a.lat2 * rad, p0 = a.lat0 * rad;
    const n = (Math.sin(p1) + Math.sin(p2)) / 2, c = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
    const rho0 = (R * Math.sqrt(c - 2 * n * Math.sin(p0))) / n;
    return (lon, lat) => {
      const rho = (R * Math.sqrt(c - 2 * n * Math.sin(lat * rad))) / n, th = n * (lon * rad - a.lon0 * rad);
      return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
    };
  })();
  function lonLatToMap(lon, lat) {
    const [x, y] = alb(lon, lat);
    return [x * P.scale - P.min_x + P.margin, P.max_y - y * P.scale + P.margin];
  }
  function cellAt(x, y) {
    const S3 = Math.sqrt(3), R = G.radius;
    const q = (S3 / 3 * x - y / 3) / R, r = (2 / 3 * y) / R;
    let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
    const dx = Math.abs(rx - q), dy = Math.abs(ry - (-q - r)), dz = Math.abs(rz - r);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
    const row = rz, col = rx + (row - (row & 1)) / 2;
    return col >= 0 && col < G.cols && row >= 0 && row < G.rows ? row * G.cols + col : -1;
  }
  // The district that covers most of the hex at lon/lat (or the nearest land hex within 2 rings).
  function districtAt(lon, lat) {
    const [x, y] = lonLatToMap(lon, lat);
    const c = cellAt(x, y);
    const pick = (cell) => {
      const parts = byHex.get(cell);
      if (!parts) return null;
      const [i] = parts.reduce((a, b) => (b[1] > a[1] ? b : a));
      return order[i];
    };
    let g = pick(c);
    if (g || c < 0) return g;
    const col = c % G.cols, row = (c - col) / G.cols;
    for (let d = 1; d <= 2 && !g; d++) {
      for (let dr = -d; dr <= d && !g; dr++) for (let dc = -d; dc <= d && !g; dc++) {
        const cc = col + dc, rr = row + dr;
        if (cc >= 0 && cc < G.cols && rr >= 0 && rr < G.rows) g = pick(rr * G.cols + cc);
      }
    }
    return g;
  }

  return {
    lonLatToMap, cellAt, districtAt,
    years, first, horizon, lastActual, measures: [...measures.values()], districts: order.map((g, i) => ({ id: g, name: districts[i].name, state: districts[i].state })),
    states: Object.entries(T.states).map(([id, s]) => ({ id, name: s.name })),
    resolve, placeSeries, districtValues, hexValues, impact, assumptions: { ...ASSUMPTIONS, ...baseAssumptions },
  };
}
