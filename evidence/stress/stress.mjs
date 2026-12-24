// node stress.mjs [approvals] [seed]
// The provider of the starter kit against the site of the local demonstration, over HTTP, with a network that misbehaves.
// Two codebases of one project. It counts what really happened at the site and compares it with what the owner was told.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createProvider, createKeyRing, createMemoryStore } from "../../provider-kit/src/index.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { passkey, unescape } from "../../provider-kit/test/person.mjs";
import { createSite, SITE } from "../../examples/demo/site.mjs";
import { browser, field } from "../../examples/demo/test/helpers.mjs";

const N = Number(process.argv[2] ?? 1000), seed = Number(process.argv[3] ?? 1);
let a = seed >>> 0; const random = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
const ISSUER = "https://agents.test", start = Date.now(); let clock = 0; const now = () => start + clock;
const key = passkey(), agent = { id: "1", ownerId: "a", handle: "ana@agents.test", discoverable: true };
const counts = { requests: 0, lostBefore: 0, lostAfter: 0, copies: 0, altered: 0, late: 0, serverError: 0 }, taken = [], copies = [];
let port, faults = false, raced = false;

const toSite = async (url, init = {}) => { const u = new URL(url), r = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`, { redirect: "manual", method: init.method, headers: init.headers, body: init.body }); const text = await r.text(); let json; try { json = JSON.parse(text); } catch {} return { status: r.status, headers: r.headers, text, json, size: text.length }; };
async function net(url, init) {
  const m = faults && init?.body && new URL(url).pathname === "/mcp" ? JSON.parse(init.body) : null;
  if (m?.method !== "tools/call") return toSite(url, init);
  counts.requests++; taken.push({ url, init, at: clock });
  const x = random();
  if (x < .12) { counts.lostBefore++; throw new Error("lost on the way"); }
  if (x < .37) { counts.lostAfter++; await toSite(url, init); throw new Error("answer lost"); }
  if (x < .47) { counts.serverError++; return { status: 503, headers: new Headers(), text: "", size: 0 }; }
  if (x < .62) { raced = true; counts.copies += 2; copies.push(toSite(url, init), toSite(url, init)); const r = await toSite(url, init); await Promise.all(copies); return r; } // a thief's copies race the original
  if (x < .72) { counts.altered++; const b = JSON.parse(init.body); b.params.arguments = { order_id: "A-101" }; const r = await toSite(url, { ...init, body: JSON.stringify(b) }); if (r.status !== 401) throw new Error("altered content accepted"); }
  return toSite(url, init);
}
const provider = createProvider({ issuer: ISSUER, name: "Agents", store: createMemoryStore({ now }), keys: createKeyRing({ keys: [newKey()], endorsements: [] }, { now }), pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), fetch: net, now, development: true,
  agents: { byHandle: async h => h === agent.handle ? agent : null, byId: async () => agent, ofOwner: async () => [agent] },
  auth: { owner: async r => /s=a/.test(r.headers.get("cookie") ?? "") ? { id: "a", session: "s" } : null, signInUrl: n => `/login?${n}`, passkeys: async () => [{ id: key.id, publicKey: key.publicKey }] }, onError: () => {} });
const ask = (url, init = {}) => provider.fetch(new Request(url, init), { ip: "192.0.2.1" });
const transport = { browserUrl: u => u, async fetch(url, init = {}) { const r = await ask(url, { method: init.method, headers: init.headers, body: init.body }); const text = await r.text(); let json; try { json = JSON.parse(text); } catch {} return { status: r.status, headers: r.headers, text, json }; } };
const site = createSite({ transport, now }); await new Promise(d => site.server.listen(0, "127.0.0.1", d)); port = site.server.address().port;
const origin = `http://shop.localhost:${port}`; site.setBrowserOrigin(origin); const web = browser();
const page = async p => (await ask(ISSUER + p, { headers: { cookie: "s=a" } })).text();
const answer = html => new URLSearchParams({ ...Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])])), decision: "approve", assertion: key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(html)[1])), ISSUER) }).toString();
const post = (p, body) => ask(ISSUER + p, { method: "POST", headers: { cookie: "s=a", origin: ISSUER, "content-type": "application/x-www-form-urlencoded" }, body });

// Connect from the handle alone.
const home = await web(`${origin}/`), go = await web(`${origin}/connect`, { follow: false, form: { csrf: field(home.text, "csrf"), handle: agent.handle } });
const consent = await page(new URL(go.headers.location).pathname + new URL(go.headers.location).search), done = await post("/connections/consent", answer(consent));
const back = new URL(done.headers.get("location")); await web(`${origin}${back.pathname}${back.search}`);
const account = [...site.testing.accounts.values()][0]; if (!account) throw new Error("not connected");
const step = async ms => { clock += ms; await provider.tick(); };
await step(1100); const [connection] = await provider.connections.list("a"); faults = true;

const told = {}, broken = []; let racedReports = 0;
for (let n = 0; n < N; n++) {
  const before = account.log.length; raced = false;
  if (taken.length > 200) taken.splice(0, 100); copies.length = 0;
  const { url } = await provider.actions.propose({ ownerId: "a", connectionId: connection.id, tool: "hold_order", args: { order_id: "A-100" }, instruction: "hold A-100" }), path = new URL(url).pathname;
  const form = answer(await page(path)); await Promise.all([post(path, form), post(path, form)]); // the button pressed twice
  for (let i = 0; i < 24; i++) { await step(1000 * 2 ** Math.min(i, 6)); if (random() < .3 && taken.length) { counts.late++; const t = taken[Math.floor(random() * taken.length)]; await toSite(t.url, t.init); } } // an old request again
  const effects = account.log.length - before, p = (await provider.actions.list("a")).find(p => path.endsWith(p.id)); (told[p.status] ??= [0, 0, 0])[Math.min(effects, 2)]++;
  // Whoever holds a live copy can get there first: the approved call then runs once, and the original is answered 401.
  if (raced && p.status === "refused" && effects === 1) { racedReports++; continue; }
  if (effects > 1 || (p.status === "sent" && effects !== 1) || (["refused", "not_sent", "cancelled", "expired"].includes(p.status) && effects)) broken.push({ n, effects, status: p.status });
}
const result = { approvals: N, seed, faults: counts, "told to the owner: [not run, run once, run more than once]": told, "run once but reported as refused, because a live copy of the token got there first": racedReports, broken };
console.log(JSON.stringify(result, null, 1)); writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(result, null, 1) + "\n");
site.server.close(); site.server.closeAllConnections(); process.exitCode = broken.length ? 1 : 0;
