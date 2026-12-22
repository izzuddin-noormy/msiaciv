// AI world model: a walk-around 3D world of a city, made with World Labs' Atlas and shown with Spark.js.
//
//   * web/data/worlds.json lists the worlds that exist (atlas/build-world.mjs writes it). A city with a world gets a
//     "View AI world model" button in its City View, its quick panel and the panels of its states; a city whose
//     world is still being made gets a disabled one.
//   * The viewer (viewer.js) is a full-screen overlay. three.js and Spark load only when it first opens, from
//     web/vendor/, so the map itself downloads nothing extra.
//   * The worlds are built once, offline, and shipped as .spz files: no API key is in the page and nobody pays per
//     click. See atlas/README.md.
import { icon } from "../../ui/icon.js";
import { esc } from "../../format.js";

const CSS = `
.wm-open { display:flex; align-items:center; gap:8px; width:100%; margin-top:8px; padding:8px 10px; border-radius:8px;
  border:1px solid rgba(42,157,143,.65); background:linear-gradient(180deg, rgba(42,157,143,.28), rgba(42,157,143,.12));
  color:#e9f5f2; font:600 13px/1.2 var(--sans, system-ui, sans-serif); cursor:pointer; text-align:left }
.wm-open:hover { background:linear-gradient(180deg, rgba(42,157,143,.42), rgba(42,157,143,.2)) }
.wm-open[disabled] { opacity:.6; cursor:default }
.wm-open small { display:block; font-weight:400; opacity:.8; margin-top:2px }
.wm-open .wm-go { margin-left:auto; opacity:.8 }
.wm-view { position:fixed; inset:0; z-index:9000; background:#081220; color:#f3ead3; font-family:var(--sans, system-ui, sans-serif) }
.wm-view canvas { position:absolute; inset:0; width:100%; height:100%; display:block; touch-action:none }
.wm-bar { position:absolute; left:16px; right:16px; top:14px; display:flex; align-items:flex-start; gap:12px; pointer-events:none }
.wm-title { pointer-events:auto; background:rgba(8,18,32,.78); border:1px solid rgba(233,196,106,.35); border-radius:10px; padding:10px 14px; max-width:560px }
.wm-title h2 { margin:0; font:700 20px/1.2 var(--serif, Georgia, serif); color:#e9c46a }
.wm-title p { margin:4px 0 0; font-size:13px; opacity:.85 }
.wm-close { pointer-events:auto; margin-left:auto; width:40px; height:40px; border-radius:50%; border:1px solid rgba(233,196,106,.5);
  background:rgba(8,18,32,.85); color:#f3ead3; font-size:20px; cursor:pointer }
.wm-hint { position:absolute; left:50%; bottom:18px; transform:translateX(-50%); background:rgba(8,18,32,.78); border-radius:999px;
  padding:7px 14px; font-size:12.5px; opacity:.9; white-space:nowrap }
.wm-msg { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; padding:24px; font-size:15px }
.wm-msg[hidden] { display:none }
`;

function injectCss() {
  if (document.getElementById("worldmodel-css")) return;
  const s = document.createElement("style");
  s.id = "worldmodel-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}

export async function install(app) {
  const file = await app.loadData("worlds").catch(() => null);
  const worlds = new Map((file?.worlds || []).map((w) => [String(w.city), w]));
  if (!worlds.size) return; // nothing to show yet
  injectCss();

  let viewer = null;
  async function open(world) {
    if (!viewer) viewer = await import("./viewer.js");
    viewer.openWorld(world);
  }

  function button(city, world, { named = false } = {}) {
    const ready = world.status !== "planned" && !!world.splat;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wm-open";
    b.dataset.city = city.id;
    b.disabled = !ready;
    const place = named ? `<span>${esc(city.name)}</span> · ` : "";
    const sub = ready
      ? `${place}<span>${esc(world.title || "")}</span> · <span>World Labs Atlas</span>`
      : `${place}<span>Being built with World Labs Atlas</span>`;
    b.innerHTML = `<span aria-hidden="true">${icon("globe", "◈", { size: 15 })}</span><span>View AI world model<small>${sub}</small></span>${ready ? '<span class="wm-go" aria-hidden="true">›</span>' : ""}`;
    b.title = ready
      ? `Walk around an AI-generated 3D world of ${city.name}, made by World Labs' Atlas from the map's City View`
      : `The AI world of ${city.name} isn't finished yet`;
    if (ready) b.onclick = () => open({ ...world, cityName: city.name });
    return b;
  }

  // Where the button belongs right now:
  //   * City View (a click on a city's banner opens it directly): its header;
  //   * the quick city panel (search, links, lists, or after leaving City View): its header;
  //   * a state's panel (a click on a plain hex selects the state): the worlds of cities in that state, by name.
  const abbr = (st) => st?.abbr || st?.code || st?.usps;
  function wanted() {
    const sel = app.state.selectedCity;
    if (app.mode === "city") return { head: document.querySelector(".cv-dock .cv-head"), cities: sel ? [sel] : [], named: false };
    const panel = app.panels.element;
    if (!panel || panel.hidden) return null;
    const head = panel.querySelector(".cp-head");
    if (panel.dataset.kind === "city") return { head, cities: sel ? [sel] : [], named: false };
    if (panel.dataset.kind === "state") {
      const code = abbr(app.data.states[app.state.selectedState]);
      return { head, named: true, cities: [...worlds.keys()].map((id) => app.cityById.get(id)).filter((c) => c && code && c.states?.includes(code)) };
    }
    return null;
  }
  function sync() {
    const w = wanted();
    if (!w?.head) return;
    const list = w.cities.filter((c) => worlds.has(String(c.id)));
    const have = [...w.head.querySelectorAll(".wm-open")];
    if (have.length === list.length && have.every((b, k) => b.dataset.city === String(list[k].id))) return;
    have.forEach((b) => b.remove());
    for (const c of list) w.head.appendChild(button(c, worlds.get(String(c.id)), w));
  }
  // Panels are redrawn from several places (selection, links, entering and leaving City View), so follow the page
  // itself instead of wrapping each caller: at most one cheap check per frame, and only after something changed.
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  sync();
  app.worldModels = { worlds, open };
}
