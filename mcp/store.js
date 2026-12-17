// The data server's state: the public timeline (read-only), the organisation's datasets and scenarios (kept in its
// own data folder), what the map should show, and what the person is looking at. Everything an MCP tool or the map
// API does goes through here, so both always agree.
import fs from "node:fs";
import path from "node:path";
import { createEngine } from "../web/js/timeline/engine.js";

const PUBLIC_SITE = "https://msiaciv.vercel.app";

export async function loadTimeline(site) {
  const local = path.join(site, "data", "timeline.json");
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, "utf8"));
  const r = await fetch(`${PUBLIC_SITE}/data/timeline.json`);
  if (!r.ok) throw new Error(`could not load timeline.json from ${local} or ${PUBLIC_SITE} (HTTP ${r.status})`);
  return r.json();
}

// --- CSV --------------------------------------------------------------------------------------------------------
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]?.trim() ?? ""])));
}

const num = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[, ]/g, "").replace(/^RM/i, ""));
  return isFinite(n) ? n : null;
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "dataset";

export function createStore({ timeline, dataDir }) {
  const E = createEngine(timeline);
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "state.json");
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const datasets = new Map((saved.datasets || []).map((d) => [d.id, d]));
  const scenarios = new Map((saved.scenarios || []).map((s) => [s.name, s]));
  let view = saved.view || null;
  let mapState = null;
  const listeners = new Set();

  const persist = () => fs.writeFileSync(file, JSON.stringify({ datasets: [...datasets.values()], scenarios: [...scenarios.values()], view }, null, 1));
  const emit = (type, data) => { for (const fn of listeners) { try { fn(type, data); } catch {} } };

  // ---- datasets --------------------------------------------------------------------------------------------
  // Match a key (district code or name, state name or code) to districts. Returns [[geoid, share]] or null.
  function matchKey(key, stateHint) {
    if (key == null || key === "") return null;
    let t = E.resolve(String(key).trim());
    if (stateHint && (!t || t.type !== "district")) {
      const st = E.resolve(String(stateHint).trim());
      if (st?.type === "state") {
        const hit = E.districts.filter((d) => d.state === st.id && d.name.toLowerCase() === String(key).trim().toLowerCase());
        if (hit.length === 1) t = { type: "district", id: hit[0].id };
      }
    }
    if (!t) return null;
    if (t.type === "district") return { type: "district", ids: [t.id] };
    if (t.type === "state") return { type: "state", ids: E.districts.filter((d) => d.state === t.id).map((d) => d.id) };
    return { type: "nation", ids: E.districts.map((d) => d.id) };
  }

  function popShares(ids, year) {
    const pops = ids.map((g) => E.placeSeries(g, "population").points.find((p) => p.year === Math.min(year ?? E.lastActual, E.horizon))?.value || 0);
    const tot = pops.reduce((a, b) => a + b, 0) || 1;
    return ids.map((g, i) => [g, pops[i] / tot]);
  }

  /**
   * Load a table. Columns are picked by name. One dataset per value column.
   *   lat_column + lon_column → a point dataset (each point is also assigned its district)
   *   key_column              → a district dataset (keys may be district codes/names or states; a state's value
   *                             is shared among its districts by population when aggregate = "sum")
   */
  function loadDataset(o) {
    let rows = o.rows;
    if (!rows && o.csv) rows = parseCSV(o.csv);
    if (!rows || !rows.length) throw new Error("no rows: give csv text, rows, or a file in the import folder");
    const cols = Object.keys(rows[0]);
    const pick = (want, ...guess) => want || cols.find((c) => guess.some((g) => new RegExp(`^${g}$`, "i").test(c)));
    const latC = pick(o.lat_column, "lat", "latitude");
    const lonC = pick(o.lon_column, "lon", "lng", "long", "longitude");
    const keyC = pick(o.key_column, "district", "daerah", "geoid", "code", "place", "state", "negeri");
    const stateC = pick(o.state_column, "state", "negeri");
    const yearC = pick(o.year_column, "year", "tahun", "date");
    const labelC = pick(o.label_column, "name", "label", "site", "nama");
    let valueCols = o.value_columns?.length ? o.value_columns : o.value_column ? [o.value_column] : null;
    if (!valueCols) {
      const skip = new Set([latC, lonC, keyC, stateC, yearC, labelC].filter(Boolean));
      valueCols = cols.filter((c) => !skip.has(c) && rows.some((r) => num(r[c]) != null));
      if (!valueCols.length) valueCols = [null]; // points with no value
    }
    const points = latC && lonC;
    if (!points && !keyC) throw new Error(`no district/state column or lat/lon columns found (columns: ${cols.join(", ")})`);
    const out = [];
    for (const vc of valueCols) {
      const base = o.name || "Organisation data";
      const name = valueCols.length > 1 && vc ? `${base}: ${vc}` : base;
      const id = slug(o.id && valueCols.length === 1 ? o.id : name);
      const yearOf = (r) => { const y = yearC ? parseInt(String(r[yearC]).slice(0, 4), 10) : null; return isFinite(y) ? y : null; };
      const allInt = vc && rows.every((r) => { const v = num(r[vc]); return v == null || Number.isInteger(v); });
      const d = { id, name, unit: o.unit || "", description: o.description || "", higher_is: o.higher_is || "neutral",
        format: o.format || (allInt ? "int" : "float"), aggregate: o.aggregate || "sum", loaded: new Date().toISOString(), source: o.source || "organisation" };
      const unmatched = new Set();
      if (points) {
        d.kind = "points";
        d.points = [];
        for (const r of rows) {
          const lat = num(r[latC]), lon = num(r[lonC]);
          if (lat == null || lon == null) { unmatched.add(JSON.stringify(r).slice(0, 80)); continue; }
          d.points.push({ lat, lon, label: labelC ? r[labelC] : "", value: vc ? num(r[vc]) : null, year: yearOf(r), district: E.districtAt(lon, lat) });
        }
      } else {
        d.kind = "district";
        const acc = new Map(); // `${geoid}|${year}` → value
        for (const r of rows) {
          const m = matchKey(r[keyC], stateC && stateC !== keyC ? r[stateC] : null);
          const v = vc ? num(r[vc]) : 1;
          if (!m) { unmatched.add(String(r[keyC])); continue; }
          if (v == null) continue;
          const y = yearOf(r);
          const parts = m.type === "district" ? [[m.ids[0], 1]] : d.aggregate === "sum" ? popShares(m.ids, y) : m.ids.map((g) => [g, 1]);
          for (const [g, sh] of parts) {
            const k = `${g}|${y ?? ""}`;
            acc.set(k, (d.aggregate === "sum" ? acc.get(k) || 0 : 0) + v * (d.aggregate === "sum" ? sh : 1));
          }
        }
        d.rows = [...acc].map(([k, value]) => { const [district, y] = k.split("|"); return { district, year: y ? +y : null, value }; });
      }
      d.unmatched = [...unmatched].slice(0, 50);
      datasets.set(d.id, d);
      emit("dataset", d);
      out.push(d);
    }
    persist();
    return out;
  }

  function removeDataset(id) {
    if (!datasets.delete(id)) return false;
    persist();
    emit("dataset_removed", { id });
    return true;
  }

  // ---- scenarios -------------------------------------------------------------------------------------------
  // A shock may name a dataset instead of a target: {dataset, kind, per_unit?, from?} → one shock per district row
  // (or per point, on its district), value = dataset value × per_unit, starting in the row's year (or `from`).
  function expandShocks(shocks) {
    const out = [];
    for (const sh of shocks || []) {
      if (!sh.dataset) { out.push(sh); continue; }
      const d = datasets.get(sh.dataset);
      if (!d) throw new Error(`no dataset "${sh.dataset}"`);
      const per = sh.per_unit ?? 1;
      const items = d.kind === "points" ? d.points.filter((p) => p.district).map((p) => ({ district: p.district, year: p.year, value: p.value ?? 1 }))
        : d.rows;
      for (const r of items) {
        if (r.value == null) continue;
        out.push({ target: r.district, kind: sh.kind, measure: sh.measure, mode: sh.mode, value: r.value * per,
          from: r.year ?? sh.from, to: sh.to, ramp: sh.ramp, label: `${d.name}${r.year ? " " + r.year : ""}` });
      }
    }
    return out;
  }

  function saveScenario({ name, description = "", shocks = [], assumptions = {} }) {
    if (!name) throw new Error("a scenario needs a name");
    const expanded = expandShocks(shocks);
    for (const sh of expanded) {
      if (!E.resolve(sh.target)) throw new Error(`unknown place in a shock: ${sh.target}`);
      if (!["jobs", "population", "gdp", "measure"].includes(sh.kind)) throw new Error(`shock kind must be jobs, population, gdp or measure (got ${sh.kind})`);
      if (sh.kind === "measure" && !E.measures.find((m) => m.id === sh.measure)) throw new Error(`unknown measure: ${sh.measure}`);
    }
    const s = { name, description, shocks: expanded, assumptions, spec: shocks, saved: new Date().toISOString() };
    scenarios.set(name, s);
    persist();
    emit("scenario", s);
    return s;
  }
  function removeScenario(name) {
    if (!scenarios.delete(name)) return false;
    if (view?.scenario === name) view = { ...view, scenario: null };
    persist();
    emit("scenario_removed", { name });
    return true;
  }

  // ---- map view --------------------------------------------------------------------------------------------
  function setView(v) {
    view = { ...(view || {}), ...v };
    persist();
    emit("view", v);
    return view;
  }

  return {
    E, timeline, datasets, scenarios,
    get view() { return view; },
    get mapState() { return mapState; },
    setMapState(s) { mapState = { ...s, at: new Date().toISOString() }; },
    loadDataset, removeDataset, saveScenario, removeScenario, setView,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
