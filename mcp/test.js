// End-to-end test: start the server over stdio, load the example data, build a scenario, read it back, drive the
// map, and check the map API sees the same. Run: npm test
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "msiaciv-test-"));
const port = 18787;
const transport = new StdioClientTransport({ command: "node", args: ["server.js", "--data", data, "--port", String(port), "--token", "testtoken"], stderr: "pipe" });
const client = new Client({ name: "test", version: "0" });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
  return r.structuredContent ?? r.content[0].text;
};
const assert = (c, m) => { if (!c) throw new Error("FAIL " + m); console.log("ok  ", m); };

const tools = (await client.listTools()).tools.map((t) => t.name);
assert(tools.includes("load_dataset") && tools.includes("set_map_view"), `tools: ${tools.join(", ")}`);
const m = await call("list_measures");
assert(m.measures.length >= 10 && m.years.horizon === 2030, "measures and years");
const tl = await call("get_timeline", { place: "Kulai", measures: ["population", "gdp"] });
assert(tl.series.population.find((p) => p.year === 2026).kind === "actual" && tl.series.population.at(-1).kind === "projected", "Kulai population history + projection");

const pts = await call("load_dataset", { name: "Planned projects", csv: fs.readFileSync("examples/example-projects.csv", "utf8"), unit: "jobs" });
assert(pts.loaded[0].kind === "points" && pts.loaded[0].rows === 5 && pts.loaded[0].districts === 5, "points dataset placed in 5 districts");
const dist = await call("load_dataset", { name: "Customers", csv: fs.readFileSync("examples/example-district-sales.csv", "utf8"), unit: "customers" });
assert(dist.loaded[0].kind === "district" && dist.loaded[0].unmatched.length === 0, "district dataset matched every row");

const scn = await call("create_scenario", { name: "Planned projects go ahead", shocks: [{ dataset: pts.loaded[0].id, kind: "jobs", per_unit: 1 }] });
const kulai = scn.impact_2030.districts.find((d) => d.name === "Kulai");
assert(kulai && kulai.employed.change === 3500 && kulai.population.change > 0 && kulai.gdp.change > 0, `Kulai +3,500 jobs → +${kulai?.population.change} people, +RM${Math.round(kulai?.gdp.change / 1e6)}M GDP in 2030`);
const run = await call("run_scenario", { name: "Planned projects go ahead", year: 2028 });
assert(run.districts.length >= 4, "run_scenario 2028");
const tl2 = await call("get_timeline", { place: "Johor", measures: ["employed"], scenario: "Planned projects go ahead" });
assert(tl2.series.employed.find((p) => p.year === 2030).value > (await call("get_timeline", { place: "Johor", measures: ["employed"] })).series.employed.find((p) => p.year === 2030).value, "Johor employed higher under the scenario");

await call("set_map_view", { year: 2029, lens: "income", scenario: "Planned projects go ahead", place: "Johor" });
const H = { Authorization: "Bearer testtoken" };
const st = await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: H })).json();
assert(st.datasets.length === 2 && st.scenarios.length === 1 && st.view.year === 2029, "map API state matches");
assert((await fetch(`http://127.0.0.1:${port}/api/state`)).status === 401, "map API refuses a request without the token");
assert((await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { ...H, Origin: "https://evil.example" } })).status === 403, "map API refuses an unknown origin");
await fetch(`http://127.0.0.1:${port}/api/map-state`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ year: 2029, lens: "income", focus: "Johor" }) });
const mv = await call("get_map_view");
assert(mv.map.focus === "Johor", "agent sees what the map reports");

await client.close();
fs.rmSync(data, { recursive: true, force: true });
console.log("all passed");
