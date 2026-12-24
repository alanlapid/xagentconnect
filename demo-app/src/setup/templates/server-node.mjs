// node --env-file=.env server.mjs
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { handle } from "./connect-agent.mjs";
import rules from "./connect-rules.json" with { type: "json" };

const port = Number(process.env.PORT || 3000);
const button = readFileSync(new URL("./public/connect-button.js", import.meta.url));
const page = '<!doctype html><meta charset="utf-8"><title>Link twoyoo</title><span id="connect-agent"></span><script src="/connect-button.js"></script>';

async function answer(req, res) {
  if (!req.url.startsWith("/")) return res.writeHead(400).end();
  const url = new URL(rules.site.origin + req.url); // joined, so that a path like "//" stays a path
  const { pathname } = url;
  if (pathname === "/") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  if (pathname === "/connect-button.js") return res.writeHead(200, { "content-type": "application/javascript" }).end(button);
  const chunks = [];
  let size = 0;
  const bodyless = req.method === "GET" || req.method === "HEAD"; // a body sent with these is ignored
  if (!bodyless) {
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      if ((size += c.length) > 65536) return res.writeHead(413, { connection: "close" }).end();
      chunks.push(c);
    }
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const r = await handle(new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}

createServer((req, res) => {
  // Anyone can send a request that cannot be read: it ends here and never stops the server.
  answer(req, res).catch((e) => {
    if (res.destroyed || res.headersSent) return res.destroy(); // the caller left halfway
    console.error("connect:", e.message);
    res.writeHead(400).end();
  });
}).listen(port, () => console.log(rules.site.origin));
