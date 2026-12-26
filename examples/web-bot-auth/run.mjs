// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. The demo of ../demo with Web Bot Auth added, on 127.0.0.1:
// the provider (unchanged), the agent software's key directory, and the shop (unchanged) behind the gate.
import http from "node:http";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createTransport } from "../demo/transport.mjs";
import { createProvider, ISSUER } from "../demo/provider.mjs";
import { createSite, SITE } from "../demo/site.mjs";
import { json, send } from "../demo/web.mjs";
import { createGate } from "./gate.mjs";
import { DIRECTORY_PATH, DIRECTORY_TYPE, generateKey, signRequest } from "./wba.mjs";

export const SOFTWARE = "https://software.test";
export const AGENT_URL = SOFTWARE + DIRECTORY_PATH;

export async function startDemo({ providerPort = 4101, sitePort = 4102, softwarePort = 4103, now = () => Date.now(), record } = {}) {
  const transport = createTransport(), key = generateKey();
  const published = { keys: [key.publicJwk] }; // tests change this to retire a key
  const directory = http.createServer((req, res) => req.url === DIRECTORY_PATH
    ? send(res, 200, JSON.stringify(published), DIRECTORY_TYPE, { "cache-control": "max-age=60" }) : json(res, 404));

  // The agent software: every request the provider sends to the shop's MCP server is signed.
  const signing = { ...transport, fetch: (url, init = {}) => url === `${SITE}/mcp`
    ? transport.fetch(url, { ...init, headers: signRequest({ method: init.method ?? "GET", url, headers: init.headers, body: init.body }, { agentUrl: AGENT_URL, ...key }, { now: now() }) })
    : transport.fetch(url, init) };

  const provider = createProvider({ transport: signing, now }), site = createSite({ transport, now });
  const software = { [AGENT_URL]: { name: "Demo agent software", providers: [ISSUER] } };
  let shopPort;
  const gate = createGate({ site: SITE, upstream: () => shopPort, software, now, record, accounts: site.testing.accounts,
    fetchDirectory: url => transport.fetch(url, { timeout: 3000 }) });

  const listen = (server, port) => new Promise((done, failed) => server.once("error", e => failed(e.code === "EADDRINUSE" ? new Error(`Port ${port} is in use.`) : e)).listen(port, "127.0.0.1", () => done(server.address().port)));
  const p = await listen(provider.server, providerPort), s = await listen(gate, sitePort), d = await listen(directory, softwarePort);
  shopPort = await listen(site.server, 0);
  transport.add(ISSUER, p, "provider.localhost");
  transport.add(SITE, s, "shop.localhost");
  transport.add(SOFTWARE, d, "software.localhost");
  const urls = { provider: transport.browserUrl(ISSUER).replace(/\/$/, ""), site: transport.browserUrl(SITE).replace(/\/$/, "") };
  provider.setBrowserOrigin(urls.provider);
  site.setBrowserOrigin(urls.site);
  return { provider, site, transport, urls, key, published, software, setupUrl: `${urls.provider}/setup?t=${provider.setupToken}`,
    close: () => (provider.stop(), Promise.all([provider.server, gate, directory, site.server].map(x => new Promise(done => { x.close(done); x.closeAllConnections(); })))) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const demo = await startDemo({ record: line => console.log(JSON.stringify(line)) }).catch(e => { console.error(e.message); process.exit(1); });
  console.log(`Web Bot Auth + xAgentConnect DEMONSTRATION. Not production-safe. Listening on 127.0.0.1 only. Ctrl+C to stop.

1. Create the demo owner (needs a passkey):  ${demo.setupUrl}
2. Then open the pretend shop:              ${demo.urls.site}/
   Your agent's own pages:                   ${demo.urls.provider}/

Each call the shop receives is printed here: which software, which person, what permission.`);
}
