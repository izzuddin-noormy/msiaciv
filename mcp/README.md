# msiaciv data server (MCP)

Bring your organisation's own data to the msiaciv map, mesh it with Malaysian public data
(DOSM / data.gov.my, 2015 → latest), and watch what-if scenarios play out to 2030.

The server runs **on your machine or your cloud**. Your data is stored only in its data folder
(`msiaciv-data/` by default). The public map at msiaciv.vercel.app only reads it while your browser is
connected, and nothing is uploaded to the public site.

```
git clone https://github.com/izzuddin-noormy/msiaciv && cd msiaciv/mcp
npm install
node server.js --http        # MCP at http://127.0.0.1:8787/mcp + the map at http://127.0.0.1:8787/
npm test                     # end-to-end check with the example data
```

On start it prints the access token (kept in `msiaciv-data/token`) and links that open the map already
connected, e.g. `http://127.0.0.1:8787/?server=http%3A%2F%2F127.0.0.1%3A8787&token=…`. On the public map,
use the **Data** button in the timeline bar and paste the server address and token.

## Connect an AI agent

**Claude Desktop / Claude Code (stdio)**: the agent starts the server itself; the map API still runs on port 8787.

```json
{
  "mcpServers": {
    "msiaciv": {
      "command": "node",
      "args": ["/path/to/msiaciv/mcp/server.js", "--data", "/path/to/msiaciv-data"]
    }
  }
}
```

**Remote agents (Streamable HTTP)**: run `node server.js --http --host 0.0.0.0` behind HTTPS and use
`https://your-host/mcp` with the header `Authorization: Bearer <token>`. Add your map's address with
`--allow-origin https://your-map-host` if it is not msiaciv.vercel.app or localhost.

## Tools

| Tool | What it does |
|---|---|
| `list_measures` | Measures (population, GDP, GDP per person, income, spending, poverty, Gini, unemployment, employed, births, life expectancy), years, states, default assumptions |
| `find_place` | District and state codes by name |
| `get_timeline` | Yearly values 2015–2030 for a place, each labelled actual / estimate / interp / projected, optionally under a scenario |
| `compare_places` | Rank places on one measure in one year |
| `load_dataset` | Load your CSV (text, rows, or a file in `msiaciv-data/import/`). A district or state column → a map lens; lat/lon → map markers placed in their districts; a year column → a timeline |
| `list_datasets`, `get_dataset`, `remove_dataset` | Manage datasets |
| `create_scenario` | Shocks (jobs, residents, output, or a direct change to any measure) in districts/states/the nation from a year, or built from a dataset (e.g. planned sites × jobs per site). Returns the 2030 impact |
| `run_scenario` | Scenario vs baseline for every affected district and Malaysia, in any year |
| `list_scenarios`, `remove_scenario` | Manage scenarios |
| `set_map_view` | Move every connected map: year, lens or dataset, place, scenario, trend charts, play |
| `get_map_view` | What the person's map is showing |
| `explain_method` | The projection rules and assumptions, to quote with results |

## How the future is projected

Same code as the map (`web/js/timeline/engine.js`):

* **Baseline**: counts and money follow the compound growth of their last five published points (capped
  ±6 %/yr); shares (poverty, unemployment) a capped compound change that flattens (×0.8 a year); indices a
  flattening straight line.
* **Shocks**: new jobs are filled first by local unemployed people (up to `local_hire_share`, keeping
  `frictional_share` of today's unemployed), the rest by people moving in with `residents_per_job`
  residents each; GDP rises by jobs × the district's GDP per employed person; median income moves by
  `income_pass_through` × the change in GDP per person, and poverty by `poverty_elasticity` × the income
  change. Every assumption can be overridden per scenario.

These are transparent what-if estimates, not forecasts.

## Example

`examples/example-projects.csv` (five fictional projects, lat/lon, opening year, jobs) and
`examples/example-district-sales.csv` (fictional customers by district and year) are what `npm test` loads.
An agent conversation might go:

> Load example-projects.csv, make a scenario where they all open with the jobs listed, and show me Johor in
> 2030 with the trend charts.

→ `load_dataset` → `create_scenario({shocks:[{dataset:"planned-projects", kind:"jobs"}]})` →
`set_map_view({place:"Johor", year:2030, scenario:"…", charts:true})`.
