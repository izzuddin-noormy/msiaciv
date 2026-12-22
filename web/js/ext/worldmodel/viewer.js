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
    <div class="wm-hint">Drag to turn · W A S D to move · scroll to zoom · double-click to fly there · Esc to close</div>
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
  controls.screenSpacePanning = false;          // panning slides across the ground, not up into the sky
  // Stay above the model: an aerial world has nothing to see from below its base, only haze.
  const d0 = camera.position.distanceTo(target);
  controls.minPolarAngle = 0.05;
  controls.maxPolarAngle = (world.maxPolarDeg ?? 78) * Math.PI / 180;
  controls.minDistance = d0 * 0.06;
  controls.maxDistance = d0 * 1.6;
  controls.zoomSpeed = 1.2;
  controls.update();

  // Moving about: W A S D or the arrow keys slide across the city, Q / E turn, R / F rise and sink (zoom),
  // and a double-click flies to the spot under the pointer. Speed follows how close the camera is.
  const keys = new Set();
  const onDown = (e) => {
    if (e.target.closest?.("input, textarea")) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "q", "e", "r", "f", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
      keys.add(k); e.preventDefault(); e.stopPropagation();
    }
  };
  const onUp = (e) => keys.delete(e.key.toLowerCase());
  window.addEventListener("keydown", onDown, true);
  window.addEventListener("keyup", onUp, true);
  const fwd = new THREE.Vector3(), side = new THREE.Vector3(), move = new THREE.Vector3(), off = new THREE.Vector3();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -target.y);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  let fly = null;
  canvas.addEventListener("dblclick", (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(ground, hit)) return;
    const dist = Math.max(controls.minDistance, camera.position.distanceTo(controls.target) * 0.55);
    const dir = camera.position.clone().sub(controls.target).normalize();
    fly = { t0: performance.now(), fromT: controls.target.clone(), fromP: camera.position.clone(),
      toT: hit.clone(), toP: hit.clone().add(dir.multiplyScalar(dist)) };
  });
  let last = performance.now();
  const step = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      camera.position.lerpVectors(fly.fromP, fly.toP, e);
      if (k >= 1) fly = null;
    }
    if (keys.size) {
      const dist = camera.position.distanceTo(controls.target);
      const speed = dist * (keys.has("shift") ? 1.6 : 0.7) * dt;
      camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      side.crossVectors(fwd, camera.up).normalize();
      move.set(0, 0, 0);
      if (keys.has("w") || keys.has("arrowup")) move.add(fwd);
      if (keys.has("s") || keys.has("arrowdown")) move.sub(fwd);
      if (keys.has("d") || keys.has("arrowright")) move.add(side);
      if (keys.has("a") || keys.has("arrowleft")) move.sub(side);
      if (move.lengthSq()) { move.normalize().multiplyScalar(speed); camera.position.add(move); controls.target.add(move); }
      const turn = (keys.has("q") ? 1 : 0) - (keys.has("e") ? 1 : 0);
      if (turn) {
        off.subVectors(camera.position, controls.target).applyAxisAngle(camera.up, turn * 1.2 * dt);
        camera.position.copy(controls.target).add(off);
      }
      const zoom = (keys.has("f") ? 1 : 0) - (keys.has("r") ? 1 : 0);
      if (zoom) {
        off.subVectors(camera.position, controls.target).multiplyScalar(1 + zoom * 1.2 * dt);
        const len = THREE.MathUtils.clamp(off.length(), controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).add(off.setLength(len));
      }
    }
  };

  const resize = () => {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener("resize", resize);
  renderer.setAnimationLoop(() => {
    step();
    controls.update();
    renderer.render(scene, camera);
  });
  state.dispose = () => {
    removeEventListener("resize", resize);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keydown", onDown, true);
    window.removeEventListener("keyup", onUp, true);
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
