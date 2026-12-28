// The kit in action on your machine: `npm run dev`. Everything is lost when it stops.
// It expects a provider on this machine. See "From zero to 0 failed" in README.md. SITE, PORT and PROVIDER change where things are.
import http from "node:http";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";
import { newKey } from "../src/jose.mjs";
import { createShop, shopActions } from "./shop.mjs";

/** provider: { "https://provider.test": "http://provider.localhost:4101" }, an origin on the wire and where it is here. */
export async function startDev({ origin = "https://your-site.example", port = 3000, providers = { "https://provider.test": "http://provider.localhost:4101" }, store, offered, ...more } = {}) {
  let listener; const server = http.createServer((req, res) => listener(req, res));
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`, shop = createShop();
  const agents = createSiteKit({ origin, name: "Example Shop", keys: { keys: [newKey()] }, store: store ?? createMemoryStore({ now: more.now }), account: shop.account, actions: shopActions({ accounts: shop.accounts, origin }),
    providers: offered ?? Object.keys(providers).map(issuer => ({ name: new URL(issuer).host, issuer })), development: true, local: { browserOrigin, origins: providers }, ...more });
  listener = async (req, res) => { try { if (!await agents.node(req, res)) await shop.pages(req, res, agents, browserOrigin); } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); } };
  const stop = agents.start();
  return { agents, shop, server, origin, browserOrigin, port: server.address().port, close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { SITE, PORT, PROVIDER = "http://provider.localhost:4101" } = process.env;
  const dev = await startDev({ origin: SITE, port: Number(PORT ?? 3000), providers: { "https://provider.test": PROVIDER } });
  console.log(`An example shop for development, on this machine only. Ctrl+C to stop.

Open ${dev.browserOrigin}/ and press Connect Agent.
It is ${dev.origin} on the wire, and looks for the provider https://provider.test at ${PROVIDER}`);
}
