#!/usr/bin/env node
// msiaciv data server — run it on your own machine or cloud.
//
//   node server.js             MCP over stdio (for Claude Desktop, Claude Code, …) + the map API on http://127.0.0.1:8787
//   node server.js --http      MCP over Streamable HTTP at /mcp + the map API (for remote agents)
//
// The map (msiaciv.vercel.app, or this server's own copy at http://127.0.0.1:8787/) connects to the map API to show
// this organisation's datasets and scenarios. Nothing leaves this server unless a connected client asks for it.
//
// Options (or env): --port 8787 (MSIACIV_PORT)   --host 127.0.0.1 (MSIACIV_HOST)   --token … (MSIACIV_TOKEN)
//   --data ./msiaciv-data (MSIACIV_DATA)   --site ../web (MSIACIV_SITE)   --allow-origin https://a,https://b
//   --no-map-api (stdio only)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createStore, loadTimeline } from "./store.js";
import { buildMcpServer } from "./tools.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(HERE, "package.json"), "utf8")).version;
const argv = process.argv.slice(2);
const arg = (name, env, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : process.env[env] ?? def;
};
const flag = (name) => argv.includes(`--${name}`);
const log = (...a) => console.error("[msiaciv]", ...a); // stdout belongs to MCP in stdio mode

const HTTP_MCP = flag("http");
const PORT = +arg("port", "MSIACIV_PORT", 8787);
const HOST = arg("host", "MSIACIV_HOST", "127.0.0.1");
const DATA = path.resolve(arg("data", "MSIACIV_DATA", path.join(process.cwd(), "msiaciv-data")));
const SITE = path.resolve(arg("site", "MSIACIV_SITE", path.join(HERE, "..", "web")));
const IMPORT = path.join(DATA, "import");
fs.mkdirSync(IMPORT, { recursive: true });
const tokenFile = path.join(DATA, "token");
const TOKEN = arg("token", "MSIACIV_TOKEN", null) || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf8").trim() : (() => {
  const t = crypto.randomBytes(18).toString("base64url");
  fs.writeFileSync(tokenFile, t, { mode: 0o600 });
  return t;
})());
const ORIGINS = new Set(["https://msiaciv.vercel.app", ...(arg("allow-origin", "MSIACIV_ALLOW_ORIGIN", "") || "").split(",").filter(Boolean)]);
const originOk = (o) => !o || ORIGINS.has(o) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o);

const store = createStore({ timeline: await loadTimeline(SITE), dataDir: DATA });
log(`public data ${store.E.first}–${store.E.lastActual} (projection to ${store.E.horizon}); ${store.datasets.size} datasets, ${store.scenarios.size} scenarios in ${DATA}`);

// ---- MCP over stdio ----------------------------------------------------------------------------------------------
if (!HTTP_MCP) {
  const server = buildMcpServer(store, { importDir: IMPORT, version: VERSION });
  await server.connect(new StdioServerTransport());
  log("MCP on stdio");
}

// ---- HTTP: map API, static map, MCP (with --http) ------------------------------------------------------------------
if (HTTP_MCP || !flag("no-map-api")) {
  const sse = new Set();
  store.subscribe((type, data) => {
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sse) res.write(msg);
  });
  setInterval(() => { for (const res of sse) res.write(": ping\n\n"); }, 25000).unref();

  const authed = (req, url) => {
    const h = req.headers.authorization || "";
    const t = h.startsWith("Bearer ") ? h.slice(7) : url.searchParams.get("token");
    return t && crypto.timingSafeEqual(Buffer.from(t.padEnd(64)), Buffer.from(TOKEN.padEnd(64))) && t.length === TOKEN.length;
  };
  const cors = (req, res) => {
    const o = req.headers.origin;
    if (o && originOk(o)) {
      res.setHeader("Access-Control-Allow-Origin", o);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
      if (req.headers["access-control-request-private-network"]) res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
  };
  const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
  const body = (req) => new Promise((ok, bad) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > 20e6) { bad(new Error("body too large")); req.destroy(); } });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (req.headers.origin && !originOk(req.headers.origin)) return json(res, 403, { error: "origin not allowed; start the server with --allow-origin " + req.headers.origin });
    cors(req, res);
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    const p = url.pathname;
    try {
      if (p === "/api/hello") return json(res, 200, { msiaciv: true, version: VERSION, name: "msiaciv data server" });
      if (p.startsWith("/api/") || p === "/mcp") {
        if (!authed(req, url)) return json(res, 401, { error: "missing or wrong token" });
      }
      if (p === "/api/state") {
        return json(res, 200, { name: arg("name", "MSIACIV_NAME", "msiaciv data server"), datasets: [...store.datasets.values()], scenarios: [...store.scenarios.values()], view: store.view });
      }
      if (p === "/api/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        res.write(": hello\n\n");
        sse.add(res);
        req.on("close", () => sse.delete(res));
        return;
      }
      if (p === "/api/map-state" && req.method === "POST") {
        store.setMapState(await body(req));
        return json(res, 200, { ok: true });
      }
      if (p === "/mcp") {
        if (!HTTP_MCP) return json(res, 404, { error: "start the server with --http for MCP over HTTP" });
        if (req.method !== "POST") return json(res, 405, { error: "POST only (stateless)" });
        const parsed = await body(req);
        const server = buildMcpServer(store, { importDir: IMPORT, version: VERSION });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on("close", () => { transport.close(); server.close(); });
        await server.connect(transport);
        await transport.handleRequest(req, res, parsed);
        return;
      }
      // the map itself (so the organisation can use it with no internet access to the public site)
      if (req.method === "GET" && fs.existsSync(SITE)) {
        let f = path.join(SITE, decodeURIComponent(p));
        if (!f.startsWith(SITE)) return json(res, 403, { error: "no" });
        if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
        if (fs.existsSync(f)) {
          res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
          return fs.createReadStream(f).pipe(res);
        }
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      log("error", p, e);
      if (!res.headersSent) json(res, 500, { error: String(e.message || e) });
    }
  });
  httpServer.on("error", (e) => log(`map API not started (${e.code === "EADDRINUSE" ? `port ${PORT} is in use` : e.message}); MCP still works`));
  httpServer.listen(PORT, HOST, () => {
    const base = `http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`;
    log(`map API ${base}/api  ·  map ${base}/?server=${encodeURIComponent(base)}&token=${TOKEN}`);
    log(`public map: https://msiaciv.vercel.app/?server=${encodeURIComponent(base)}&token=${TOKEN}`);
    if (HTTP_MCP) log(`MCP (Streamable HTTP) ${base}/mcp  ·  header Authorization: Bearer ${TOKEN}`);
    log(`import folder for CSV files: ${IMPORT}`);
  });
}
