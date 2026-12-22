#!/usr/bin/env node
// Build a city's AI world model with World Labs' Atlas and add it to the map.
//
//   node atlas/build-world.mjs --city 1401 --slug kuala-lumpur --title "Aerial skyline" --quality draft
//
// Steps (each is saved in atlas/worlds/<slug>/state.json, so a rerun picks up where the last one stopped and never
// pays for a finished step twice):
//   1. upload   the input images in atlas/worlds/<slug>/input/ (made by capture_city.py)
//   2. pose     images2PosedRGBD: a camera and a depth map for each image, in one shared world
//   3. views    atlasGenerate: new views around the scene from cameras turned about its centre, with depth
//   4. splats   posedImages2Splats: a Gaussian splat (.spz) from the input and generated views
//               --quality draft (refine off, cheaper) or refined (the default refinement)
//   5. publish  downloads the .spz to web/worlds/<slug>/<quality>.spz and updates web/data/worlds.json
//
// The API key is read from the WLT_API_KEY environment variable or the file atlas/.atlas-key (git-ignored). It is
// never printed. Node 18+; no packages. --dry-run writes the requests to the state folder without calling Atlas.
// API: https://docs.atlas.worldlabs.ai (base https://api.atlas.worldlabs.ai/api/v2, header WLT-Api-Key).
import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const BASE = (process.env.WLT_API_BASE_URL || "https://api.atlas.worldlabs.ai/api/v2").replace(/\/$/, "");
const GRID = [1280, 720];

// --- arguments -------------------------------------------------------------------------------------------------
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.city || !args.slug) {
  console.log("usage: node atlas/build-world.mjs --city <id> --slug <name> [--title <text>] [--quality draft|refined]\n" +
    "       [--mode chisel] [--prompt <scene description>] [--views 8] [--turn 10] [--stop pose|views|chisel] [--dry-run]");
  process.exit(1);
}
const QUALITY = args.quality === "refined" ? "refined" : "draft";
const DIR = path.join(HERE, "worlds", args.slug);
const STATE = path.join(DIR, "state.json");
const PROMPT = typeof args.prompt === "string" ? args.prompt : args.mode === "chisel" ?
  "An aerial diorama of Kuala Lumpur in a warm hand-painted illustrated style: raised green hexagonal tiles with " +
  "thin grooves between them, a dense cluster of modern glass skyscrapers at the centre, slender twin towers with " +
  "stepped tops, a very tall tapering spire tower, a telecom tower with a round pod on a small forested hill, low " +
  "red-roofed houses, mosques with domes, trees, winding roads and rail lines, soft warm afternoon light, gentle " +
  "haze in the distance. No people, no text, no labels." :
  "A high aerial view over a hand-painted diorama map of Kuala Lumpur: green hexagonal tiles carrying small " +
  "illustrated buildings, a domed palace, mosques with minarets, clusters of towers, trees, hills and roads, " +
  "the sea along the west coast, soft warm daylight.";
const DRY = !!args["dry-run"];

// --- small helpers ---------------------------------------------------------------------------------------------
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ref = (asset) => (asset ? { assetId: asset.assetId } : asset); // inputs by id: a url would be fetched again

async function apiKey() {
  if (process.env.WLT_API_KEY) return process.env.WLT_API_KEY.trim();
  try { return (await readFile(path.join(HERE, ".atlas-key"), "utf8")).trim(); } catch { return ""; }
}
let KEY = "";

async function call(method, route, body, { idem } = {}) {
  const headers = { "WLT-Api-Key": KEY, "Content-Type": "application/json" };
  if (idem) headers["Idempotency-Key"] = idem;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (res.ok) return data;
    // Rate limits and brief server trouble: wait and try again with the same idempotency key (no second charge).
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt;
      log(`HTTP ${res.status} on ${route}; retrying in ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    const why = typeof data === "object" && data ? JSON.stringify(data.error || data).slice(0, 800) : String(text).slice(0, 800);
    throw new Error(`${method} ${route} → HTTP ${res.status}: ${why}`);
  }
}

// Submit a task and wait for it (the server holds each wait up to 30 s; long tasks are polled again).
async function task(name, body, state, stage) {
  const idem = `${args.slug}-${stage}-${createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 24)}`;
  await writeFile(path.join(DIR, `${stage}.request.json`), JSON.stringify(body, null, 2));
  if (DRY) { log(`dry run: ${name} request written to ${stage}.request.json`); return null; }
  let op = state[stage]?.operation;
  if (!op || state[stage]?.idem !== idem) {
    op = await call("POST", `/tasks:${name}`, body, { idem });
    state[stage] = { operation: op.id, idem, submitted: new Date().toISOString() };
    await save(state);
    log(`${name}: operation ${op.id} submitted`);
    op = op.id;
  } else log(`${name}: waiting on operation ${op} from an earlier run`);
  const t0 = Date.now();
  for (;;) {
    const o = await call("POST", `/operations/${op}:wait`, { timeoutSecs: 30 }).catch(() => call("GET", `/operations/${op}`));
    if (o.done) {
      if (o.error) throw new Error(`${name} failed: ${JSON.stringify(o.error)}`);
      state[stage].response = o.response;
      state[stage].finished = new Date().toISOString();
      await save(state);
      log(`${name}: done in ${Math.round((Date.now() - t0) / 1000)} s`);
      return o.response;
    }
    const st = o.metadata?.state ? ` (${o.metadata.state})` : "";
    log(`${name}: running${st}, ${Math.round((Date.now() - t0) / 60000)} min so far`);
    if (Date.now() - t0 > 3 * 3600e3) throw new Error(`${name}: still running after 3 h; rerun to keep waiting on ${op}`);
  }
}

async function load() { try { return JSON.parse(await readFile(STATE, "utf8")); } catch { return {}; } }
async function save(s) { await writeFile(STATE, JSON.stringify(s, null, 2)); }

// --- quaternions (x, y, z, w) -----------------------------------------------------------------------------------
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (axis, deg) => {
  const n = Math.hypot(...axis), h = (deg * Math.PI) / 360, s = Math.sin(h) / n;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
};
const qrot = (q, v) => qmul(qmul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
const qnorm = (q) => { const n = Math.hypot(...q); return q.map((x) => x / n); };

// New cameras around the scene: the first input camera, turned rigidly about the scene's centre, so each one still
// looks at the middle. Turning about the camera's own up axis swings it round; about its right axis tilts the view
// from straight down towards a skyline view. Small turns keep Atlas close to what the images show.
function orbit(frame, centre, n, step) {
  const { position: p, quaternion: q } = frame.camera.extrinsics;
  const up = qrot(q, [0, 1, 0]), right = qrot(q, [1, 0, 0]);
  const turns = [
    [up, step], [up, -step], [up, 2 * step], [up, -2 * step],
    [right, step], [right, 2 * step], [right, -step], [right, 3 * step],
    [up, 3 * step], [up, -3 * step], [right, 4 * step], [right, -2 * step],
  ].slice(0, n);
  return turns.map(([axis, deg]) => {
    const r = qaxis(axis, deg);
    const d = qrot(r, [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]);
    return {
      extrinsics: {
        position: [centre[0] + d[0], centre[1] + d[1], centre[2] + d[2]],
        quaternion: qnorm(qmul(r, q)),
        coordinateSystem: frame.camera.extrinsics.coordinateSystem || "rub",
      },
      intrinsics: frame.camera.intrinsics,
    };
  });
}

// A posed frame as task input: assets by id, depth in whichever form Atlas returned.
function posed(f) {
  const d = f.depth || {};
  const depth = d.logDepthAsset ? { logDepthAsset: ref(d.logDepthAsset), zMin: d.zMin, zMax: d.zMax } : { depthAsset: ref(d.depthAsset) };
  if (d.confidenceAsset) depth.confidenceAsset = ref(d.confidenceAsset);
  const camera = { extrinsics: { ...f.camera.extrinsics }, intrinsics: { ...f.camera.intrinsics } };
  return { imageAsset: ref(f.imageAsset), camera, depth };
}

// --- the build ---------------------------------------------------------------------------------------------------
async function main() {
  await mkdir(DIR, { recursive: true });
  KEY = await apiKey();
  if (!KEY && !DRY) throw new Error("No API key: set WLT_API_KEY or write it to atlas/.atlas-key (never commit it).");
  const state = await load();
  state.city = args.city; state.slug = args.slug; state.quality = QUALITY;

  // 1. upload
  const inputDir = path.join(DIR, "input");
  const files = (await readdir(inputDir)).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
  if (!files.length) throw new Error(`No images in ${inputDir}: run atlas/capture_city.py first.`);
  state.assets ||= {};
  for (const f of files) {
    if (state.assets[f]) continue;
    const buf = await readFile(path.join(inputDir, f));
    if (DRY) { state.assets[f] = { assetId: `dry_${f}` }; continue; }
    const a = await call("POST", "/assets", { asset: { displayName: `${args.slug}-${f}`, base64: buf.toString("base64") } },
      { idem: `${args.slug}-upload-${createHash("sha256").update(buf).digest("hex").slice(0, 24)}` });
    if (a.state && a.state !== "READY") throw new Error(`${f}: asset ${a.id} is ${a.state}, not READY`);
    state.assets[f] = { assetId: a.id };
    log(`uploaded ${f} → ${a.id}`);
    await save(state);
  }

  if (args.mode === "chisel") return chisel(state, files);

  // 2. pose
  const poseBody = { frames: files.map((f) => ({ imageAsset: state.assets[f] })), targetResolution: GRID };
  const pose = state.pose?.response || (await task("images2PosedRGBD", poseBody, state, "pose"));
  if (args.stop === "pose" || !pose) return done(state);
  const frames = pose.frames;
  const centre = frames[0].centroidWorld || [0, 0, 0];

  // 3. views
  const targets = orbit(frames[0], centre, Number(args.views) || 8, Number(args.turn) || 10);
  const viewBody = {
    contextFrames: frames.map(posed).map(({ imageAsset, camera, depth: { confidenceAsset, ...depth } }) => ({ imageAsset, camera, depth })),
    targetCameras: targets,
    prompt: PROMPT,
    returnDepth: true,
  };
  const views = state.views?.response || (await task("atlasGenerate", viewBody, state, "views"));
  if (args.stop === "views" || !views) return done(state);

  // 4. splats
  const splatBody = { posedFrames: [...frames, ...views.frames].map(posed), prompt: PROMPT, enhancePrompt: false };
  if (QUALITY === "draft") splatBody.refine = false;
  const stage = `splats-${QUALITY}`;
  const splats = state[stage]?.response || (await task("posedImages2Splats", splatBody, state, stage));
  if (!splats) return done(state);

  return publish(state, splats, frames[0].camera, centre);
}

// --mode chisel: Atlas paints a 3D blockout made from the map's data (atlas/blockout.py), styled after the City View.
async function chisel(state, files) {
  const bdir = path.join(DIR, "blockout");
  const meta = JSON.parse(await readFile(path.join(bdir, "frames.json"), "utf8"));
  state.depth ||= {};
  for (const f of meta.frames) {
    if (state.depth[f.depth]) continue;
    const buf = await readFile(path.join(bdir, f.depth));
    if (DRY) { state.depth[f.depth] = { assetId: `dry_${f.depth}` }; continue; }
    const a = await call("POST", "/assets", { asset: { displayName: `${args.slug}-${f.depth}`, base64: buf.toString("base64") } },
      { idem: `${args.slug}-upload-${createHash("sha256").update(buf).digest("hex").slice(0, 24)}` });
    state.depth[f.depth] = { assetId: a.id };
    log(`uploaded ${f.depth} → ${a.id}`);
    await save(state);
  }
  // The blockout is in metres at city scale (kilometres away); Atlas works at room-to-street scale, so the scene is
  // shrunk uniformly (--units, default 0.02: a 6 km city becomes a 120 m model). A log-depth PNG only encodes depth
  // relative to zMin and zMax, so scaling them with the cameras keeps the same pixels valid.
  const k = Number(args.units) || 0.02;
  const scaled = (cam) => ({ ...cam, extrinsics: { ...cam.extrinsics, position: cam.extrinsics.position.map((v) => v * k) } });
  const pick = meta.frames.slice(0, Number(args.frames) || meta.frames.length);
  const body = {
    targetFrames: pick.map((f) => ({
      camera: scaled(f.camera),
      depth: { logDepthAsset: state.depth[f.depth], zMin: f.zMin * k, zMax: f.zMax * k },
    })),
    prompt: PROMPT,
    enhancePrompt: false,
    styleReferenceImageAsset: state.assets[files[0]],
    returnDepth: true,
    modelParameters: { seed: Number(args.seed) || 42 },
  };
  const painted = state.chisel?.response || (await task("atlasChisel", body, state, "chisel"));
  if (args.stop === "chisel" || !painted) return done(state);
  const splatBody = { posedFrames: painted.frames.map(posed), prompt: PROMPT, enhancePrompt: false };
  if (QUALITY === "draft") splatBody.refine = false;
  const stage = `chisel-splats-${QUALITY}`;
  const splats = state[stage]?.response || (await task("posedImages2Splats", splatBody, state, stage));
  if (!splats) return done(state);
  return publish(state, splats, scaled(meta.frames[0].camera), meta.target.map((v) => v * k));
}

async function publish(state, splats, camera, centre) {
  // 5. publish
  const best = splats.draftSplat || Object.entries(splats.refinedSplats || {}).sort((a, b) => Number(b[0]) - Number(a[0]))[0]?.[1];
  if (!best) throw new Error(`No splat in the response: ${JSON.stringify(splats).slice(0, 400)}`);
  let url = best.url;
  if (!url) url = (await call("POST", `/assets/${best.assetId}:createReadUrl`, {})).readUrl;
  const out = path.join(ROOT, "web", "worlds", args.slug, `${QUALITY}.spz`);
  await mkdir(path.dirname(out), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} from ${new URL(url).host}`);
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  log(`wrote ${path.relative(ROOT, out)} (${((await stat(out)).size / 1e6).toFixed(1)} MB)`);

  const intr = camera.intrinsics;
  const entry = {
    city: String(args.city), slug: args.slug, title: typeof args.title === "string" ? args.title : "AI world model",
    status: "ready", quality: QUALITY, source: args.mode === "chisel" ? "Data blockout, City View style" : "City View",
    model: "World Labs Atlas",
    splat: `worlds/${args.slug}/${QUALITY}.spz`,
    camera: {
      position: camera.extrinsics.position,
      quaternion: camera.extrinsics.quaternion,
      fovY: (2 * Math.atan(intr.height / (2 * intr.fy)) * 180) / Math.PI,
    },
    target: centre,
    built: new Date().toISOString().slice(0, 10),
  };
  const mf = path.join(ROOT, "web", "data", "worlds.json");
  const manifest = JSON.parse(await readFile(mf, "utf8"));
  manifest.worlds = (manifest.worlds || []).filter((w) => String(w.city) !== entry.city);
  manifest.worlds.push(entry);
  await writeFile(mf, JSON.stringify(manifest, null, 2) + "\n");
  log(`web/data/worlds.json: ${entry.slug} is ready (${QUALITY})`);
  return done(state);
}

function done(state) {
  log(DRY ? "dry run finished: see the *.request.json files" : `state saved in ${path.relative(ROOT, STATE)}`);
  return state;
}

main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
