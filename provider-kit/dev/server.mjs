// The kit in action on your machine, with actions: `npm run dev`. It plays the part of "an agent product you already have":
// one account, and one page where the owner tells the agent what to do. Everything is lost when it stops.
// To check it, in a second terminal: npm run check
import http from "node:http";
import { realpathSync } from "node:fs";
import { createStandalone } from "../standalone/server.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random } from "../src/jose.mjs";
import { esc } from "../src/pages.mjs";
import { pathToFileURL } from "node:url";

export const ISSUER = "https://provider.test", HANDLE = "you@provider.test";

/** Where a proposing model would be: it would get the instruction and these tools, and nothing else. Here you fill the form. */
async function ask(request, { form, provider, owner, layout, origin }) {
  if (new URL(request.url).pathname !== "/ask") return null;
  const me = await owner(request); if (!me) return new Response(null, { status: 303, headers: { location: "/account/signin" } });
  const html = body => new Response(layout("Tell your agent what to do", body), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'" } });
  if (request.method === "POST") {
    if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
    const f = await form(), [connectionId, tool] = (f.get("tool") ?? "").split(" ");
    try { const { url } = await provider.actions.propose({ ownerId: me.id, connectionId, tool, args: f.get("args"), instruction: f.get("instruction") }); return new Response(null, { status: 303, headers: { location: new URL(url).pathname } }); }
    catch (e) { return html(`<p>${esc(e.message)}</p><p><a href="/ask">Back</a></p>`); }
  }
  const options = [];
  for (const c of await provider.connections.list(me.id)) for (const t of await provider.actions.tools(me.id, c.id)) options.push(`<option value="${esc(`${c.id} ${t.name}`)}">${esc(t.name)} at ${esc(c.host)}</option>`);
  return html(options.length ? `<form method="post" action="/ask"><p><label>Your instruction <textarea name="instruction" required></textarea></label></p><p><label>Action <select name="tool">${options.join("")}</select></label></p>
    <p><label>Arguments, as your model would write them <textarea name="args">{}</textarea></label></p><button class="main">Prepare</button></form>` : "<p>No connected site offers actions yet. The list arrives a second or two after connecting.</p>");
}

export async function startDev({ port = 4000, sitePort = 4180, shopPort = 4102, inboxOnly = false, adapter, now, store = createMemoryStore({ now }), onError, clientIp, wrap = x => x } = {}) {
  let listener; const server = http.createServer((req, res) => listener(req, res));
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const made = createStandalone({ issuer: ISSUER, handle: HANDLE, name: "Your provider (development)", store, now, adapter, inboxOnly, extra: ask, onError, clientIp,
    secrets: { pairwiseSecret: random(48), keyRing: { keys: [newKey()], endorsements: [] } },
    registrableDomain: host => host.split(".").slice(-2).join("."), // development only: a real provider needs the Public Suffix List
    development: true, local: { browserOrigin, origins: { "https://site.test": `http://localhost:${sitePort}`, "https://shop.test": `http://localhost:${shopPort}` } } });
  listener = wrap(made.listener); // tests put faults here
  const stop = made.provider.start({ every: 200 });
  return { ...made, browserOrigin, server, store, code: await made.account.setupCode(), close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const dev = await startDev({ port: Number(process.env.PORT ?? 4000) });
  console.log(`A provider for development, on this machine only. Ctrl+C to stop.

1. Open ${dev.browserOrigin}/account/setup and type this code:  ${dev.code}
2. In a second terminal: npm run check
   Messages and connections: ${dev.browserOrigin}/connections/
   Tell the agent what to do: ${dev.browserOrigin}/ask`);
}
