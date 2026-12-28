// The kit in action on your machine, with actions: `npm run dev`. It plays the part of "an agent product you already have":
// one account, and one page where the owner tells the agent what to do. Everything is lost when it stops.
// To check it, in a second terminal: npm run check
// PLAYBOOK=on turns on the draft of proposal 0007. SITE=https://your-site.example=http://localhost:3000 adds a site of yours on this machine.
import http from "node:http";
import { realpathSync } from "node:fs";
import { createStandalone } from "../standalone/server.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random } from "../src/jose.mjs";
import { pathToFileURL } from "node:url";

export const ISSUER = "https://provider.test", HANDLE = "you@provider.test";

export async function startDev({ port = 4000, sitePort = 4180, shopPort = 4102, inboxOnly = false, handles, localApi, allowTool, adapter, now, store = createMemoryStore({ now }), onError, clientIp, experimental, timestamp, sites = {}, wrap = x => x } = {}) {
  let listener; const server = http.createServer((req, res) => listener(req, res));
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const made = createStandalone({ issuer: ISSUER, handle: HANDLE, name: "Your provider (development)", store, now, adapter, inboxOnly, handles, localApi, allowTool, onError, clientIp, experimental, timestamp,
    secrets: { pairwiseSecret: random(48), keyRing: { keys: [newKey()], endorsements: [] } },
    registrableDomain: host => host.split(".").slice(-2).join("."), // development only: a real provider needs the Public Suffix List
    development: true, local: { browserOrigin, origins: { "https://site.test": `http://localhost:${sitePort}`, "https://shop.test": `http://localhost:${shopPort}`, ...sites } } });
  listener = wrap(made.listener); // tests put faults here
  const stop = made.provider.start({ every: 200 });
  return { ...made, browserOrigin, server, store, code: await made.account.setupCode(), close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { PORT, PLAYBOOK, SITE } = process.env;
  const dev = await startDev({ port: Number(PORT ?? 4000), ...(PLAYBOOK === "on" ? { experimental: { playbook: true } } : {}), ...(SITE ? { sites: Object.fromEntries([SITE.split("=")]) } : {}) });
  console.log(`A provider for development, on this machine only. Ctrl+C to stop.

1. Open ${dev.browserOrigin}/account/setup and type this code:  ${dev.code}
2. In a second terminal: npm run check
   Messages and connections: ${dev.browserOrigin}/connections/
   Tell the agent what to do: ${dev.browserOrigin}/ask`);
}
