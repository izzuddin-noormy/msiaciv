// MCP tools of the msiaciv data server. Each returns JSON text (and structured content) an agent can reason over.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ASSUMPTIONS } from "../web/js/timeline/engine.js";

const ok = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 1) }], structuredContent: obj });
const fail = (msg) => ({ content: [{ type: "text", text: msg }], isError: true });
const round = (v) => (v == null ? null : Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10000) / 10000);

const METHOD = `msiaciv projection method (same code as the map: web/js/timeline/engine.js).
History: DOSM / data.gov.my tables by district, state and nation. Each point is "actual" (published), "estimate"
(a stated rule, e.g. district GDP after 2020 = state sector GDP × the district's 2020 share), or "interp" (a gap between
two published years, straight line).
Baseline to 2030: counts and money grow at the compound rate fitted to the last ${ASSUMPTIONS.trend_points} published
points, capped at ±${ASSUMPTIONS.max_growth * 100}%/yr; shares (poverty, unemployment) change at a fitted compound rate
capped at ±${ASSUMPTIONS.max_rate_change * 100}%/yr and damped ×${ASSUMPTIONS.damping} a year; indices (Gini, births,
life expectancy) follow a damped straight line.
Scenarios are lists of shocks on districts (a state or national shock is shared by population):
 jobs N → employed +N; local unemployed fill up to local_hire_share of them (but frictional_share of today's
   unemployed stay unemployed); the rest are filled by people moving in, each bringing residents_per_job residents;
   GDP rises by N × the district's GDP per employed person; median income moves by income_pass_through × the change
   in GDP per person; poverty by poverty_elasticity × the income change.
 population N → residents +N.   gdp N → RM N a year more output (and the income effect above).
 measure → set any measure directly: mode "add" (value in the measure's unit) or "pct" (percent).
Shocks start in "from", reach full size over ramp years (default ${ASSUMPTIONS.ramp_years}) and last until "to".
Default assumptions: ${JSON.stringify(ASSUMPTIONS)}. Every assumption can be overridden per scenario.
These are transparent what-if estimates, not forecasts.`;

const shockSchema = z.object({
  target: z.string().optional().describe('District code (e.g. "0109") or name, state code (JHR) or name, or "nation". Omit when using dataset.'),
  dataset: z.string().optional().describe("Use a loaded dataset instead of a target: one shock per district row / point."),
  kind: z.enum(["jobs", "population", "gdp", "measure"]),
  value: z.number().optional().describe("Size: jobs, people, RM per year, or the measure change. With dataset: ignored (rows give the value)."),
  per_unit: z.number().optional().describe("With dataset: multiply each row's value by this (e.g. 0.8 jobs per hectare)."),
  measure: z.string().optional().describe("For kind=measure: which measure (see list_measures)."),
  mode: z.enum(["add", "pct"]).optional(),
  from: z.number().int().optional().describe("First year in force (default: the year after the last published data)."),
  to: z.number().int().optional(),
  ramp: z.number().optional().describe("Years to reach full size (default 2)."),
  label: z.string().optional(),
});

export function buildMcpServer(store, { importDir, version }) {
  const { E } = store;
  const server = new McpServer({ name: "msiaciv", version }, {
    instructions: "msiaciv data server: Malaysian public data (DOSM / data.gov.my) by district, state and nation 2000–2030, " +
      "plus this organisation's own datasets. Load data with load_dataset, build what-ifs with create_scenario, compare with " +
      "run_scenario, and show results on the person's msiaciv map with set_map_view (see get_map_view for what they are looking at). " +
      "Call explain_method before presenting projections, and say they are trend-based what-if estimates.",
  });

  server.registerTool("list_measures", {
    title: "List measures and places",
    description: "The yearly measures available (with units and which years are published), the 16 states, and the default projection assumptions. Start here.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => ok({
    years: { first: E.first, last_published: E.lastActual, horizon: E.horizon },
    measures: E.measures.map((m) => ({ id: m.id, name: m.name, unit: m.unit, kind: m.kind, higher_is: m.higher_is, note: m.note })),
    states: E.states, districts: E.districts.length, assumptions: E.assumptions,
    map_lenses_with_timeline: ["density", "income", "poverty", "gini", "spending", "unemployment", "births", "life", "wages", "doctors", "deaths", "treated_water", "basket"],
    other_map_lenses: "seat lenses p_income, p_poverty, p_gini, p_spending, p_unemployment (parliament) and n_* (DUN); land and plantation lenses",
  }));

  server.registerTool("find_place", {
    title: "Find a place",
    description: "Find districts or states by name (partial names work). Returns codes to use in other tools.",
    inputSchema: { query: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ query }) => {
    const q = query.toLowerCase();
    const states = E.states.filter((s) => s.name.toLowerCase().includes(q) || s.id.toLowerCase() === q);
    const districts = E.districts.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 25);
    return ok({ states, districts });
  });

  server.registerTool("get_timeline", {
    title: "Get a place's timeline",
    description: "Yearly values 2000–2030 for one place and one or more measures: published, estimated, interpolated and projected points (each labelled), optionally under a saved scenario.",
    inputSchema: {
      place: z.string().describe('District code/name, state code/name, or "nation".'),
      measures: z.array(z.string()).min(1).describe("Measure ids from list_measures."),
      scenario: z.string().optional().describe("Name of a saved scenario; omit for the baseline."),
      from: z.number().int().optional(), to: z.number().int().optional(),
    },
    annotations: { readOnlyHint: true },
  }, async ({ place, measures, scenario, from, to }) => {
    const scn = scenario ? store.scenarios.get(scenario) : null;
    if (scenario && !scn) return fail(`no scenario "${scenario}"`);
    try {
      const out = {};
      let where = null;
      for (const mid of measures) {
        const s = E.placeSeries(place, mid, scn);
        where = s.place;
        out[mid] = s.points.filter((p) => (from == null || p.year >= from) && (to == null || p.year <= to)).map((p) => ({ year: p.year, value: round(p.value), kind: p.kind }));
      }
      return ok({ place: where, scenario: scenario || "baseline", series: out });
    } catch (e) {
      return fail(String(e.message || e));
    }
  });

  server.registerTool("compare_places", {
    title: "Compare places",
    description: "One measure in one year for several places (or every district of a state, or every state), ranked.",
    inputSchema: {
      measure: z.string(), year: z.number().int(),
      places: z.array(z.string()).optional().describe("Places to compare. Omit with scope to rank a set."),
      scope: z.enum(["states", "districts"]).optional(), state: z.string().optional().describe("With scope=districts: only this state."),
      scenario: z.string().optional(), limit: z.number().int().optional(),
    },
    annotations: { readOnlyHint: true },
  }, async ({ measure, year, places, scope, state, scenario, limit = 20 }) => {
    const scn = scenario ? store.scenarios.get(scenario) : null;
    let refs = places || [];
    if (!refs.length && scope === "states") refs = E.states.map((s) => s.id);
    if (!refs.length && scope === "districts") {
      const st = state ? E.resolve(state) : null;
      refs = E.districts.filter((d) => !st || d.state === st.id).map((d) => d.id);
    }
    if (!refs.length) return fail("give places, or scope");
    const rows = [];
    for (const r of refs) {
      try {
        const s = E.placeSeries(r, measure, scn);
        const p = s.points.find((q) => q.year === year);
        if (p) rows.push({ place: s.place.name, id: s.place.id, value: round(p.value), kind: p.kind });
      } catch {}
    }
    rows.sort((a, b) => b.value - a.value);
    return ok({ measure, year, scenario: scenario || "baseline", rows: rows.slice(0, limit), of: rows.length });
  });

  server.registerTool("load_dataset", {
    title: "Load organisation data",
    description: "Load the organisation's own table (CSV text, rows, or a CSV file from the server's import folder) and mesh it with the public data. " +
      "A district/state column makes a district dataset (shown as a map lens); lat/lon columns make a point dataset (shown as map markers, each placed in its district). " +
      "A year column makes it a timeline. Each numeric column becomes its own dataset. Data stays on this server.",
    inputSchema: {
      name: z.string(),
      csv: z.string().optional().describe("CSV text with a header row."),
      rows: z.array(z.record(z.string(), z.any())).optional().describe("Rows as objects (alternative to csv)."),
      file: z.string().optional().describe("A CSV file name inside the server's import folder."),
      key_column: z.string().optional(), state_column: z.string().optional(), year_column: z.string().optional(),
      lat_column: z.string().optional(), lon_column: z.string().optional(), label_column: z.string().optional(),
      value_column: z.string().optional(), value_columns: z.array(z.string()).optional(),
      unit: z.string().optional(), description: z.string().optional(),
      aggregate: z.enum(["sum", "mean"]).optional().describe("sum for counts (hectares, jobs, sales); mean for rates and prices."),
      higher_is: z.enum(["good", "bad", "neutral"]).optional(),
      format: z.enum(["int", "float", "pct", "usd"]).optional(),
    },
  }, async (o) => {
    try {
      if (o.file) {
        const f = path.resolve(importDir, o.file);
        if (!f.startsWith(path.resolve(importDir) + path.sep)) return fail("file must be inside the import folder");
        if (!fs.existsSync(f)) return fail(`no file ${o.file} in the import folder (${importDir}); files there: ${fs.readdirSync(importDir).join(", ") || "none"}`);
        o.csv = fs.readFileSync(f, "utf8");
      }
      const out = store.loadDataset(o);
      return ok({ loaded: out.map((d) => ({ id: d.id, name: d.name, kind: d.kind,
        rows: d.kind === "points" ? d.points.length : d.rows.length,
        districts: new Set(d.kind === "points" ? d.points.map((p) => p.district).filter(Boolean) : d.rows.map((r) => r.district)).size,
        years: [...new Set((d.kind === "points" ? d.points : d.rows).map((r) => r.year).filter((y) => y != null))].sort(),
        unmatched: d.unmatched })),
        next: "show it with set_map_view({dataset}), or turn it into shocks with create_scenario({shocks:[{dataset, kind, per_unit}]})" });
    } catch (e) {
      return fail(String(e.message || e));
    }
  });

  server.registerTool("list_datasets", {
    title: "List organisation datasets", description: "Datasets loaded on this server.", inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => ok({ datasets: [...store.datasets.values()].map((d) => ({ id: d.id, name: d.name, kind: d.kind, unit: d.unit,
    size: d.kind === "points" ? d.points.length : d.rows.length, loaded: d.loaded })),
    import_folder: importDir, import_files: fs.existsSync(importDir) ? fs.readdirSync(importDir).filter((f) => /\.csv$/i.test(f)) : [] }));

  server.registerTool("get_dataset", {
    title: "Read a dataset", description: "Rows of a loaded dataset, with district names, and totals by state.",
    inputSchema: { id: z.string(), limit: z.number().int().optional() },
    annotations: { readOnlyHint: true },
  }, async ({ id, limit = 50 }) => {
    const d = store.datasets.get(id);
    if (!d) return fail(`no dataset "${id}"`);
    const name = new Map(E.districts.map((x) => [x.id, x]));
    const items = d.kind === "points" ? d.points : d.rows;
    const byState = {};
    for (const r of items) {
      const st = name.get(r.district)?.state || "?";
      byState[st] = (byState[st] || 0) + (r.value ?? 1);
    }
    return ok({ id: d.id, name: d.name, kind: d.kind, unit: d.unit, total_by_state: byState,
      items: items.slice(0, limit).map((r) => ({ ...r, district_name: name.get(r.district)?.name })) });
  });

  server.registerTool("remove_dataset", {
    title: "Remove a dataset", description: "Delete a dataset from this server.", inputSchema: { id: z.string() },
    annotations: { destructiveHint: true },
  }, async ({ id }) => (store.removeDataset(id) ? ok({ removed: id }) : fail(`no dataset "${id}"`)));

  server.registerTool("explain_method", {
    title: "How projections work", description: "The projection rules and assumptions, to quote when presenting results.",
    inputSchema: {}, annotations: { readOnlyHint: true },
  }, async () => ({ content: [{ type: "text", text: METHOD }] }));

  server.registerTool("create_scenario", {
    title: "Create a what-if scenario",
    description: "Save a scenario: a list of shocks (new jobs, residents, output, or a direct change to any measure) in districts, states or the nation from a given year, " +
      "or shocks built from a loaded dataset (e.g. planned estates' hectares × jobs per hectare). Saving it also offers it on the map. Returns its impact in 2030.",
    inputSchema: {
      name: z.string(), description: z.string().optional(),
      shocks: z.array(shockSchema).min(1),
      assumptions: z.record(z.string(), z.number()).optional().describe("Overrides of the default assumptions (see explain_method)."),
    },
  }, async ({ name, description, shocks, assumptions }) => {
    try {
      const s = store.saveScenario({ name, description, shocks, assumptions });
      return ok({ saved: name, shocks: s.shocks.length, impact_2030: summarise(E.impact(s, E.horizon)) });
    } catch (e) {
      return fail(String(e.message || e));
    }
  });

  server.registerTool("run_scenario", {
    title: "Scenario vs baseline",
    description: "Compare a saved scenario with the baseline in a year: change in population, jobs, GDP, GDP per person, income, poverty and unemployment for every affected district and for Malaysia.",
    inputSchema: { name: z.string(), year: z.number().int().optional() },
    annotations: { readOnlyHint: true },
  }, async ({ name, year }) => {
    const s = store.scenarios.get(name);
    if (!s) return fail(`no scenario "${name}"`);
    return ok({ scenario: name, description: s.description, ...summarise(E.impact(s, year ?? E.horizon)) });
  });

  server.registerTool("list_scenarios", {
    title: "List scenarios", description: "Saved scenarios.", inputSchema: {}, annotations: { readOnlyHint: true },
  }, async () => ok({ scenarios: [...store.scenarios.values()].map((s) => ({ name: s.name, description: s.description, shocks: s.shocks.length, spec: s.spec, assumptions: s.assumptions })) }));

  server.registerTool("remove_scenario", {
    title: "Remove a scenario", description: "Delete a saved scenario.", inputSchema: { name: z.string() },
    annotations: { destructiveHint: true },
  }, async ({ name }) => (store.removeScenario(name) ? ok({ removed: name }) : fail(`no scenario "${name}"`)));

  server.registerTool("set_map_view", {
    title: "Show something on the map",
    description: "Drive every msiaciv map connected to this server: set the year (2000–2030), a lens (density, income, poverty, gini, spending, unemployment, births, life, wages, doctors, deaths, treated_water, basket, p_income … n_unemployment for seats, or any other map lens id) " +
      "or an organisation dataset, the place in focus, the scenario, the trend charts, and play/pause.",
    inputSchema: {
      year: z.number().int().optional(), lens: z.string().nullable().optional(), dataset: z.string().optional(),
      place: z.string().optional(), scenario: z.string().nullable().optional(), charts: z.boolean().optional(), play: z.boolean().optional(),
    },
  }, async (v) => {
    if (v.scenario && !store.scenarios.has(v.scenario)) return fail(`no scenario "${v.scenario}"`);
    if (v.dataset && !store.datasets.has(v.dataset)) return fail(`no dataset "${v.dataset}"`);
    if (v.place && !E.resolve(v.place)) return fail(`unknown place "${v.place}"`);
    const view = store.setView(v);
    return ok({ sent: v, view, maps_connected: store.mapState ? "yes (last report " + store.mapState.at + ")" : "no map has reported yet" });
  });

  server.registerTool("get_map_view", {
    title: "What the person sees", description: "The year, lens, focus and scenario the person's map last reported.",
    inputSchema: {}, annotations: { readOnlyHint: true },
  }, async () => ok({ map: store.mapState, last_sent: store.view }));

  return server;
}

function summarise(imp) {
  const r = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "object" && v ? { baseline: round(v.baseline), scenario: round(v.scenario), change: round(v.change), pct: v.pct == null ? null : Math.round(v.pct * 10000) / 100 } : v]));
  return {
    year: imp.year, assumptions: imp.assumptions,
    nation: r(imp.nation),
    districts: imp.districts.sort((a, b) => Math.abs(b.gdp?.change || 0) - Math.abs(a.gdp?.change || 0)).slice(0, 30)
      .map((d) => ({ id: d.id, name: d.name, state: d.state, ...r(Object.fromEntries(Object.entries(d).filter(([k]) => !["id", "name", "state"].includes(k)))) })),
    note: "pct is percent change vs baseline. Trend-based what-if estimates, not forecasts; see explain_method.",
  };
}
