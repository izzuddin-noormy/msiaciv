// Connection to an organisation's self-hosted msiaciv data server (the MCP server in mcp/). The organisation's data
// stays on that server; the map only reads it while connected (nothing is uploaded to the public site, nothing is
// stored by the browser except the server address).
//
// Protocol (all JSON; token as a Bearer header, or ?token= for the event stream):
//   GET  {url}/api/state      → { name, datasets: [...], scenarios: [...], view }
//   GET  {url}/api/events     → Server-Sent Events: dataset | dataset_removed | scenario | scenario_removed | view
//   POST {url}/api/map-state  ← { year, lens, focus, scenario } (what the person is looking at, for the agent)
const KEY = "msiaciv.server";

export function connectServer(o) {
  const { button, L } = o;
  let conn = null; // { url, token, es }
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } })();

  const pop = document.createElement("div");
  pop.className = "panel tl-conn-pop";
  pop.hidden = true;
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", L("Data server", "Pelayan data"));
  document.body.appendChild(pop);

  function setStatus(s, text) {
    button.classList.remove("on", "err", "wait");
    if (s) button.classList.add(s);
    button.title = text || L("Connect your organisation's msiaciv data server (MCP)", "Sambung pelayan data msiaciv organisasi anda (MCP)");
  }

  function renderPop(info = null, err = null) {
    const url = conn?.url || saved?.url || "http://localhost:8787";
    pop.innerHTML = `
      <h4>${L("Organisation data", "Data organisasi")}</h4>
      <p class="muted">${L("Connect to your own msiaciv data server (it runs on your machine or your cloud, so your data never reaches this public site). AI agents use the same server through MCP.",
        "Sambung ke pelayan data msiaciv anda sendiri (ia berjalan di mesin atau awan anda, jadi data anda tidak sampai ke laman awam ini). Ejen AI menggunakan pelayan yang sama melalui MCP.")}</p>
      <label>${L("Server address", "Alamat pelayan")}<input class="u" type="url" value="${esc(url)}" spellcheck="false"></label>
      <label>${L("Access token", "Token akses")}<input class="t" type="password" value="${esc(conn?.token || saved?.token || "")}" autocomplete="off"></label>
      <div class="row">
        ${conn ? `<button class="btn d">${L("Disconnect", "Putuskan")}</button>` : `<button class="btn c">${L("Connect", "Sambung")}</button>`}
        <label class="rem"><input type="checkbox" class="r"${saved ? " checked" : ""}> ${L("Remember on this browser", "Ingat pada pelayar ini")}</label>
      </div>
      ${err ? `<p class="err">${esc(err)}</p>` : ""}
      ${info ? `<div class="info"><b>${esc(info.name || "msiaciv data server")}</b><br>
        ${info.datasets.length} ${L("datasets", "set data")} · ${info.scenarios.length} ${L("scenarios", "senario")}
        <ul>${info.datasets.map((d) => `<li>📊 ${esc(d.name)} <span class="muted">(${d.kind === "points" ? (d.points?.length || 0) + L(" points", " titik") : (d.rows?.length || 0) + L(" rows", " baris")})</span> <button class="lk" data-ds="${esc(d.id)}">${L("show", "tunjuk")}</button></li>`).join("")}
        ${info.scenarios.map((s) => `<li>🔀 ${esc(s.name)} <span class="muted">(${(s.shocks || []).length} ${L("changes", "perubahan")})</span></li>`).join("")}</ul></div>` : ""}`;
    pop.querySelector(".c")?.addEventListener("click", () => connect(pop.querySelector(".u").value.trim(), pop.querySelector(".t").value.trim(), pop.querySelector(".r").checked));
    pop.querySelector(".d")?.addEventListener("click", () => disconnect());
    pop.querySelectorAll("[data-ds]").forEach((b) => b.addEventListener("click", () => o.onView({ dataset: b.dataset.ds })));
  }

  const headers = () => (conn?.token ? { Authorization: `Bearer ${conn.token}` } : {});
  let lastInfo = null;

  async function connect(url, token, remember) {
    url = url.replace(/\/+$/, "");
    disconnect(true);
    setStatus("wait", L("Connecting…", "Menyambung…"));
    try {
      const r = await fetch(`${url}/api/state`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (r.status === 401) throw new Error(L("The server refused the token.", "Pelayan menolak token itu."));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const info = await r.json();
      conn = { url, token };
      if (remember) { try { localStorage.setItem(KEY, JSON.stringify({ url, token })); } catch {} }
      else { try { localStorage.removeItem(KEY); } catch {} }
      for (const d of info.datasets || []) o.onDataset(d);
      for (const s of info.scenarios || []) o.onScenario(s);
      lastInfo = info;
      const es = new EventSource(`${url}/api/events${token ? `?token=${encodeURIComponent(token)}` : ""}`);
      conn.es = es;
      const on = (type, fn) => es.addEventListener(type, (e) => { try { fn(JSON.parse(e.data)); } catch (err) { console.warn("msiaciv server event", type, err); } refreshInfo(); });
      on("dataset", (d) => o.onDataset(d));
      on("dataset_removed", (d) => o.onRemoveDataset(d.id));
      on("scenario", (s) => o.onScenario(s));
      on("scenario_removed", (s) => o.onRemoveScenario(s.name));
      on("view", (v) => o.onView(v));
      es.onerror = () => setStatus("err", L("Lost the data server; retrying…", "Sambungan ke pelayan data terputus; mencuba semula…"));
      es.onopen = () => setStatus("on", `${L("Connected to", "Disambung ke")} ${info.name || url}`);
      setStatus("on", `${L("Connected to", "Disambung ke")} ${info.name || url}`);
      if (info.view) o.onView(info.view);
      renderPop(info);
      report(o.snapshot());
    } catch (err) {
      conn = null;
      setStatus("err", String(err.message || err));
      renderPop(null, `${L("Could not connect", "Tidak dapat menyambung")}: ${err.message || err}`);
    }
  }
  async function refreshInfo() {
    if (!conn || pop.hidden) return;
    try { lastInfo = await (await fetch(`${conn.url}/api/state`, { headers: headers() })).json(); renderPop(lastInfo); } catch {}
  }
  function disconnect(quiet = false) {
    conn?.es?.close();
    conn = null;
    setStatus(null);
    if (!quiet) renderPop();
  }
  let pending = null;
  function report(snap) {
    if (!conn) return;
    pending = { ...(pending || {}), ...snap };
    clearTimeout(report.t);
    report.t = setTimeout(() => {
      const body = JSON.stringify({ ...o.snapshot(), ...pending });
      pending = null;
      fetch(`${conn.url}/api/map-state`, { method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, body }).catch(() => {});
    }, 300);
  }

  button.addEventListener("click", () => {
    pop.hidden = !pop.hidden;
    if (!pop.hidden) renderPop(conn ? lastInfo : null);
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) pop.hidden = true; });

  // Auto-connect: ?server=…&token=… in the address, the map served by the data server itself, or a remembered server.
  const params = new URLSearchParams(location.search);
  if (params.get("server")) connect(params.get("server"), params.get("token") || "", false);
  else {
    (/\.vercel\.app$|^msiaciv\./.test(location.hostname) ? Promise.reject(new Error("public site")) : fetch("/api/hello", { cache: "no-store" })).then((r) => (r.ok ? r.json() : null)).then((h) => {
      if (h?.msiaciv) connect(location.origin, h.token_hint === "none" ? "" : params.get("token") || saved?.token || "", false);
      else if (saved?.url) connect(saved.url, saved.token, true);
    }).catch(() => { if (saved?.url) connect(saved.url, saved.token, true); });
  }
  return { report, connected: () => !!conn };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
