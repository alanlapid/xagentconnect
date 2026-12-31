// The kit in action on your machine, with actions: `npm run dev`. It plays the part of "an agent product you already have":
// one account, and one page where the owner tells the agent what to do. Everything is lost when it stops.
// To check it, in a second terminal: npm run check
// MANDATES=on turns on the draft of proposal 0016, with a record for the action of the checker. MANDATES=reviewed.json adds
// the records of that file: a list as mandates.tools takes it. PLAYBOOK=on turns on the draft of proposal 0007. SITE=https://your-site.example=http://localhost:3000 adds a site of yours on this machine.
import http from "node:http";
import { readFileSync, realpathSync } from "node:fs";
import { createStandalone } from "../standalone/server.mjs";
import { createMemoryStore, definitionHash } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random } from "../src/jose.mjs";
import { pathToFileURL } from "node:url";

export const ISSUER = "https://provider.test", HANDLE = "you@provider.test";
/** What a provider needs for a site that takes mandates (0016, section 4). */
export const DRAFTS_03 = { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true };
/** The record of the action that xac-check --mandates offers: this definition and no other. */
const CHECK = { name: "check_reserve", description: "Reserves one test place in this check. It costs nothing and changes nothing else.", inputSchema: { type: "object", properties: { place: { type: "string", enum: ["A-1", "A-2"] } }, required: ["place"], additionalProperties: false }, _meta: { "com.xagentconnect/mandate": { undo: "check_release" } } };
export const CHECKED = { site: "https://site.test/.well-known/agent-client/mandates.json", tool: CHECK.name, hash: definitionHash(CHECK), label: "Reserve a test place", review: { money: false, personalData: false, irreversible: false, access: false, confirmation: false }, values: { place: { one_of: ["A-1", "A-2"] } } };

export async function startDev({ port = 4000, sitePort = 4180, shopPort = 4102, inboxOnly = false, handles, localApi, allowTool, adapter, now, store = createMemoryStore({ now }), onError, clientIp, experimental, timestamp, mandates, delegates, people, sites = {}, wrap = x => x } = {}) {
  let listener; const server = http.createServer((req, res) => listener(req, res));
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const made = createStandalone({ issuer: ISSUER, handle: HANDLE, name: "Your provider (development)", store, now, adapter, inboxOnly, handles, localApi, allowTool, onError, clientIp, experimental, timestamp, mandates, delegates, people,
    secrets: { pairwiseSecret: random(48), keyRing: { keys: [newKey()], endorsements: [] } },
    registrableDomain: host => host.split(".").slice(-2).join("."), // development only: a real provider needs the Public Suffix List
    development: true, local: { browserOrigin, origins: { "https://site.test": `http://localhost:${sitePort}`, "https://shop.test": `http://localhost:${shopPort}`, ...sites } } });
  listener = wrap(made.listener); // tests put faults here
  const stop = made.provider.start({ every: 200 });
  return { ...made, browserOrigin, server, store, code: await made.account.setupCode(), close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { PORT, PLAYBOOK, SITE, MANDATES } = process.env, reviewed = !MANDATES ? undefined : [CHECKED, ...(MANDATES === "on" ? [] : JSON.parse(readFileSync(MANDATES, "utf8")))];
  const dev = await startDev({ port: Number(PORT ?? 4000), ...(PLAYBOOK === "on" || reviewed ? { experimental: { ...(PLAYBOOK === "on" ? { playbook: true } : {}), ...(reviewed ? DRAFTS_03 : {}) } } : {}), ...(reviewed ? { mandates: { tools: reviewed } } : {}), ...(SITE ? { sites: Object.fromEntries([SITE.split("=")]) } : {}) });
  console.log(`A provider for development, on this machine only. Ctrl+C to stop.

1. Open ${dev.browserOrigin}/account/setup and type this code:  ${dev.code}
2. In a second terminal: npm run check
   Messages and connections: ${dev.browserOrigin}/connections/
   Tell the agent what to do: ${dev.browserOrigin}/ask${reviewed ? `
   Machines and agents with a mandate: ${dev.browserOrigin}/connections/mandates
   To check that too: npm run check -- --profile-version 0.3 --mandates` : ""}`);
}
