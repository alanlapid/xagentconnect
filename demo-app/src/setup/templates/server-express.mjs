// node --env-file=.env server.mjs    Or mount the same routes in your own Express app,
// before any body parser: the signature of an action covers the exact bytes.
import express from "express";
import { handle } from "./connect-agent.mjs";
import rules from "./connect-rules.json" with { type: "json" };

const app = express();
app.use(express.static("public"));
app.all(["/api/connect/:step", "/api/twoyoo", "/.well-known/twoyoo-client.json"], express.raw({ type: "*/*", limit: "64kb" }), async (req, res) => {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  // a body sent with GET or HEAD is ignored
  const body = !["GET", "HEAD"].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length ? req.body : undefined;
  const r = await handle(new Request(rules.site.origin + req.originalUrl, { method: req.method, headers, body }));
  res.status(r.status).set(Object.fromEntries(r.headers)).send(Buffer.from(await r.arrayBuffer()));
});
app.get("/", (req, res) => res.send('<!doctype html><meta charset="utf-8"><title>Link twoyoo</title><span id="connect-agent"></span><script src="/connect-button.js"></script>'));
// Requests that cannot be read (too large, cut short) end here, without a stack trace in the answer.
app.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("connect:", err.message);
  if (res.headersSent) return res.destroy();
  res.status(status).end();
});
app.listen(Number(process.env.PORT || 3000), () => console.log(rules.site.origin));
