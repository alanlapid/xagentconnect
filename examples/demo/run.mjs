// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. Starts the demo provider and the demo website on 127.0.0.1.
// See README.md, "Test your own side against it", for --site, --provider, --save and --profile-version.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createTransport } from "./transport.mjs";
import { createProvider, ISSUER } from "./provider.mjs";
import { createSite, SITE } from "./site.mjs";

/** "https://your-site.example=http://127.0.0.1:3000": an origin on the wire, and where it runs on this machine. */
export function parseMap(value) {
  const [from, to] = String(value).split("=");
  const origin = new URL(from), local = new URL(to);
  if (origin.protocol !== "https:" || local.protocol !== "http:" || !local.port || !/^(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)$/.test(local.hostname))
    throw new Error("expected https://name=http://127.0.0.1:PORT, on this machine");
  return [origin.origin, Number(local.port), local.hostname];
}

/** others: parseMap() results. save: a file for the checker's --connection, rewritten at each connection. */
export async function startDemo({ providerPort = 4101, sitePort = 4102, now, others = [], save, retryBase, profileVersion } = {}) {
  const transport = createTransport();
  for (const o of others) transport.add(...o);
  // Test keys and tokens only: they belong to this process and mean nothing once it stops.
  const onConnection = save && (part => { writeFileSync(save, JSON.stringify({ ...(existsSync(save) ? JSON.parse(readFileSync(save, "utf8")) : {}), ...part }, null, 2) + "\n", { mode: 0o600 }); chmodSync(save, 0o600); });
  const provider = createProvider({ transport, now, onConnection, retryBase, profileVersion }), site = createSite({ transport, now, onConnection });
  const listen = (server, port) => new Promise((done, failed) => server.once("error", e => failed(e.code === "EADDRINUSE" ? new Error(`Port ${port} is in use. Set PROVIDER_PORT or SITE_PORT to another one.`) : e)).listen(port, "127.0.0.1", () => done(server.address().port)));
  const p = await listen(provider.server, providerPort), s = await listen(site.server, sitePort);
  transport.add(ISSUER, p, "provider.localhost");
  transport.add(SITE, s, "shop.localhost");
  const urls = { provider: transport.browserUrl(ISSUER).replace(/\/$/, ""), site: transport.browserUrl(SITE).replace(/\/$/, "") };
  provider.setBrowserOrigin(urls.provider);
  site.setBrowserOrigin(urls.site);
  return { provider, site, transport, urls, ports: { provider: p, site: s },
    setupUrl: `${urls.provider}/setup?t=${provider.setupToken}`,
    close: () => (provider.stop(), Promise.all([provider.server, site.server].map(x => new Promise(done => { x.close(done); x.closeAllConnections(); })))) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2), others = []; let save, profileVersion;
  for (let i = 0; i < args.length; i += 2) {
    if (["--site", "--provider"].includes(args[i]) && args[i + 1]) others.push(parseMap(args[i + 1]));
    else if (args[i] === "--save" && args[i + 1]) save = args[i + 1];
    else if (args[i] === "--profile-version" && ["0.1", "0.2", "0.3"].includes(args[i + 1])) profileVersion = args[i + 1];
    else { console.error("Options: --site https://your-site.example=http://127.0.0.1:PORT  --provider https://your-provider.example=http://127.0.0.1:PORT  --save conn.json  --profile-version 0.3"); process.exit(2); }
  }
  const demo = await startDemo({ others, save, profileVersion, providerPort: Number(process.env.PROVIDER_PORT ?? 4101), sitePort: Number(process.env.SITE_PORT ?? 4102) })
    .catch(e => { console.error(e.message); process.exit(1); });
  console.log(`xAgentConnect DEMONSTRATION. Not production-safe. Listening on 127.0.0.1 only. Ctrl+C to stop.

1. Create the demo owner (needs a passkey):  ${demo.setupUrl}
2. Then open the pretend shop:              ${demo.urls.site}/
   Your agent's own pages:                   ${demo.urls.provider}/
${others.map(([origin, port]) => `
Also reachable: ${origin} at port ${port}`).join("")}${save ? `
Each connection is written to ${save}, for the checker's --connection. Delete it afterwards.` : ""}

Keys, accounts and passkey registrations last only while this process runs.`);
}
