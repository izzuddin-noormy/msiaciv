// The AI world viewer: a Gaussian splat (.spz) from World Labs' Atlas, drawn with Spark.js on three.js.
// Atlas works in a right-handed, Y-up world with cameras looking along -Z ("rub"), the same as three.js, so the
// splat and the cameras recorded at build time (worlds.json) are used as they are.
import { esc } from "../../format.js";

const VENDOR = new URL("../../../vendor/", import.meta.url).href;
let libs = null;
const load = () => (libs ??= Promise.all([
  import(VENDOR + "three.module.min.js"),
  import(VENDOR + "spark.module.min.js"),
  import(VENDOR + "OrbitControls.js"),
]).then(([THREE, Spark, Controls]) => ({ THREE, Spark, OrbitControls: Controls.OrbitControls })));

let current = null;

export async function openWorld(world) {
  close();
  const root = document.createElement("div");
  root.className = "wm-view";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", `AI world model of ${world.cityName}`);
  root.innerHTML = `
    <canvas></canvas>
    <div class="wm-bar">
      <div class="wm-title">
        <h2>${esc(world.cityName)}</h2>
        <p class="wm-sub">${esc(world.title || "")}</p>
        <p>An AI-generated 3D world, made by World Labs' Atlas from this map's City View. It is an artist's impression, not a survey of the real city.</p>
      </div>
      <button type="button" class="wm-close" aria-label="Close the AI world">✕</button>
    </div>
    <div class="wm-hint">Drag to orbit · scroll to zoom · right-drag to pan · Esc to close</div>
    <div class="wm-msg">Loading the world…</div>`;
  document.body.appendChild(root);
  const canvas = root.querySelector("canvas");
  const msg = root.querySelector(".wm-msg");
  const state = { root, stop: false, dispose: () => {} };
  current = state;
  root.querySelector(".wm-close").onclick = close;
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  window.addEventListener("keydown", onKey, true);

  let THREE, Spark, OrbitControls;
  try {
    ({ THREE, Spark, OrbitControls } = await load());
  } catch (e) {
    msg.textContent = "The 3D viewer could not load.";
    console.error(e);
    return;
  }
  if (state.stop) return;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x081220);
  const cam = world.camera || {};
  const camera = new THREE.PerspectiveCamera(cam.fovY || 50, 1, 0.01, 5000);
  scene.add(new Spark.SparkRenderer({ renderer }));

  const splat = new Spark.SplatMesh({ url: new URL(world.splat, location.href).href });
  scene.add(splat);
  splat.initialized?.then?.(() => { msg.hidden = true; }).catch?.((e) => { msg.textContent = "The world could not load."; console.error(e); });
  if (!splat.initialized) msg.hidden = true;

  // Start where the City View image was taken (from the build), looking at the middle of the scene.
  const target = new THREE.Vector3(...(world.target || [0, 0, -3]));
  if (cam.position) camera.position.set(...cam.position);
  else camera.position.set(target.x, target.y + 2, target.z + 4);
  if (cam.quaternion) camera.quaternion.set(...cam.quaternion);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true;
  // Stay above the model: an aerial world has nothing to see from below its base, only haze.
  const d0 = camera.position.distanceTo(target);
  controls.minPolarAngle = 0.05;
  controls.maxPolarAngle = (world.maxPolarDeg ?? 68) * Math.PI / 180;
  controls.minDistance = d0 * 0.35;
  controls.maxDistance = d0 * 1.6;
  controls.update();

  const resize = () => {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener("resize", resize);
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
  state.dispose = () => {
    removeEventListener("resize", resize);
    window.removeEventListener("keydown", onKey, true);
    renderer.setAnimationLoop(null);
    controls.dispose();
    splat.dispose?.();
    renderer.dispose();
  };
}

export function close() {
  if (!current) return;
  current.stop = true;
  current.dispose();
  current.root.remove();
  current = null;
}
