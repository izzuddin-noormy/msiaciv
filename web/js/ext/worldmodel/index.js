// AI world model: a walk-around 3D world of a city, made with World Labs' Atlas and shown with Spark.js.
//
//   * web/data/worlds.json lists the worlds that exist (atlas/build-world.mjs writes it). A city with a world gets a
//     "View AI world model" button in its quick panel; a city whose world is still being made gets a disabled one.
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

  function addButton(city) {
    const world = worlds.get(String(city.id));
    const head = app.panels.element?.querySelector(".cp-head");
    if (!world || !head || head.querySelector(".wm-open")) return;
    const ready = world.status !== "planned" && world.splat;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wm-open";
    b.disabled = !ready;
    const sub = ready
      ? `<span>${esc(world.title || "")}</span> · <span>World Labs Atlas</span>`
      : "<span>Being built with World Labs Atlas</span>";
    b.innerHTML = `<span aria-hidden="true">${icon("globe", "◈", { size: 15 })}</span><span>View AI world model<small>${sub}</small></span>${ready ? '<span class="wm-go" aria-hidden="true">›</span>' : ""}`;
    b.title = ready
      ? `Walk around an AI-generated 3D world of ${city.name}, made by World Labs' Atlas from the map's City View`
      : `The AI world of ${city.name} isn't finished yet`;
    if (ready) b.onclick = () => open({ ...world, cityName: city.name });
    head.appendChild(b);
  }

  // Wrap the quick city panel (after City View has wrapped it, so both buttons appear).
  const prev = app.panels.city;
  app.panels.city = (city, ctx) => {
    prev(city, ctx);
    if (app.mode !== "city") addButton(city);
  };
  // A city panel opened before this extension installed (a #city= link) gets its button now.
  const sel = app.state?.selectedCity;
  if (sel && app.mode !== "city") addButton(sel);
  app.worldModels = { worlds, open };
}
