/** Serves .vercel/output the way Vercel does (routes, static files, the function), for tests. Each API request goes to the
    next of several independent copies of the function, so nothing may depend on one instance's memory. */
import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon", ".zip": "application/zip", ".gif": "image/gif", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain", ".json": "application/json" };

export async function serveOutput(out, { instances = 3, tls } = {}) {
  const { routes } = JSON.parse(readFileSync(`${out}/config.json`, "utf8"));
  const file = pathToFileURL(`${out}/functions/connect-demo.func/index.mjs`).href;
  const copies = [];
  for (let i = 0; i < instances; i++) copies.push((await import(`${file}?copy=${i}`)).default);
  let n = 0;
  const listener = (req, res) => {
    let path = new URL(req.url, "http://x").pathname, status = 200;
    for (const r of routes) {
      if (r.handle === "filesystem") {
        const f = join(`${out}/static`, normalize(path));
        if (existsSync(f) && statSync(f).isFile()) break;
        continue;
      }
      const m = new RegExp(r.src.startsWith("^") ? r.src : `^${r.src}$`).exec(path);
      if (!m) continue;
      const put = (v) => v.replace("$1", () => m[1]);
      for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, put(v));
      if (r.continue) continue;
      if (r.headers?.Location) return void res.writeHead(r.status).end();
      if (r.dest === "/connect-demo") {
        req.headers["x-forwarded-proto"] = tls ? "https" : "http";
        return void copies[n++ % copies.length](req, res);
      }
      path = put(r.dest);
      if (r.status) status = r.status;
    }
    const f = join(`${out}/static`, normalize(path));
    res.writeHead(status, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" });
    res.end(readFileSync(f));
  };
  const server = tls ? https.createServer(tls, listener) : http.createServer(listener);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { port: server.address().port, close: () => server.close() };
}
