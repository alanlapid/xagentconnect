/** Local server (not deployed), same routing as build.mjs: node server.mjs  (reads .env) */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "@twoyoo/connect";
import { createApp } from "./src/app.mjs";
import { configFromEnv } from "./src/config.mjs";
import { FUNCTION_PATHS, headersOf, route } from "./src/routes.mjs";

try {
  process.loadEnvFile(fileURLToPath(new URL("./.env", import.meta.url)));
} catch {
  /* no .env */
}
const port = Number(process.env.PORT || 4200);
process.env.SITE_ORIGIN ||= `http://localhost:${port}`;
const app = toNodeHandler(createApp(configFromEnv(process.env)).handler);
const site = fileURLToPath(new URL("../site", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon", ".gif": "image/gif", ".txt": "text/plain", ".xml": "application/xml", ".md": "text/markdown; charset=utf-8", ".json": "application/json", ".mjs": "text/javascript", ".gz": "application/gzip", ".zip": "application/zip" };
const routed = new RegExp(FUNCTION_PATHS);

createServer((req, res) => {
  const path = new URL(`http://x${req.url}`).pathname;
  for (const [k, v] of Object.entries(headersOf(path))) res.setHeader(k, v);
  if (routed.test(path)) return void app(req, res);
  const to = route(path);
  if (to.location) return void res.writeHead(308, { location: to.location }).end();
  let file = join(site, normalize(path === "/" ? "/index.html" : to.path));
  let status = 200;
  if (!file.startsWith(`${site}/`) || !existsSync(file) || !statSync(file).isFile()) [file, status] = [join(site, "404.html"), 404];
  res.writeHead(status, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`xagentconnect demo on ${process.env.SITE_ORIGIN}`));
