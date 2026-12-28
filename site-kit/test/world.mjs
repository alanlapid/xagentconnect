// Both kits on this machine, talking over HTTP, with places to stand in between. For the tests only.
import http from "node:http";
import assert from "node:assert/strict";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";
import { newKey } from "../src/jose.mjs";
import * as kit from "../../provider-kit/src/index.mjs";
import { newKey as providerKey } from "../../provider-kit/src/keys.mjs";
import { signJwt } from "../../provider-kit/src/jose.mjs";
import { passkey, unescape, wayBack } from "../../provider-kit/test/person.mjs";

export const RING = "urn:agent-handle:event:task-updated", ISSUER = "https://agents.test", SITE = "https://shop.example", HANDLE = "ana@agents.test";
export const CLIENT = `${SITE}/.well-known/agent-client/client.json`, MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const sleep = ms => new Promise(done => setTimeout(done, ms));
export const PLAYBOOK = { playbook_version: "1", sector: "shops", objective: "Fewer returns.", moves: [
  { move: "propose", category: "orders", title: "Propose changes of an order", reason: "You have an order with us", tools: ["hold_order", "cancel_order"] },
  { move: "inform", category: "orders", title: "News about an order" },
  { move: "ask", category: "delivery", title: "Ask when you are at home", purpose: "To plan", benefit: "You wait less", datum: { name: "arrival_time", label: "When you come", type: "time" }, max_keep_days: 5 }] };
export const ALL = PLAYBOOK.moves.map(m => `${m.move}:${m.category}`);

// The same tests on Postgres: STARTS_PSQL is the address of a test database and PSQL_DRIVER the path of a driver such as pg. Each store gets a schema of its own.
const pg = process.env.STARTS_PSQL && (await import(process.env.PSQL_DRIVER ?? "pg")).default; let schemas = 0;
function onPostgres(now) {
  const schema = `s${process.pid}_${++schemas}`, pool = new pg.Pool({ connectionString: process.env.STARTS_PSQL, options: `-c search_path=${schema}`, allowExitOnIdle: true, max: 4, idleTimeoutMillis: 500 }), ready = pool.query(`create schema ${schema}`).then(() => pool.query(kit.POSTGRES_SCHEMA));
  return kit.createPostgresStore(async (text, params) => { await ready; return pool.query(text, params); }, { now });
}

/** The same store with versions that are only texts, in no order, as an ETag is. */
export function opaque(inner) {
  const tag = v => `W/"${(Math.imul(v, 2654435761) >>> 0).toString(36)}"`, out = r => r && { ...r, version: tag(r.version) };
  return { ...inner, get: async (...a) => out(await inner.get(...a)), due: async (...a) => (await inner.due(...a)).map(out), ...(inner.list ? { list: async (...a) => (await inner.list(...a)).map(out) } : {}),
    replace: async (kind, id, version, ...rest) => { const r = await inner.get(kind, id); return !!r && tag(r.version) === version && inner.replace(kind, id, r.version, ...rest); } };
}

const listen = async handler => { const s = http.createServer(handler); await new Promise(ok => s.listen(0, "127.0.0.1", ok)); return { s, at: `http://127.0.0.1:${s.address().port}` }; };
const shaped = async r => { const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json, size: Buffer.byteLength(text) }; };

/**
 * provider, site: what is on under experimental. store: wraps both stores. siteMore, providerMore: more options.
 * w.fault(path, init, r): changes what the site answers the provider. w.toSite and w.toProvider: what was asked.
 */
export async function world({ provider = { playbook: true, bell: true }, site = { playbook: true, bell: true }, store = s => s, run, siteMore, providerMore } = {}) {
  let clock = 0; const now = () => Date.now() + clock, key = passkey(), kept = store(pg ? onPostgres(now) : kit.createMemoryStore({ now })), siteStore = { ...store(pg ? onPostgres(now) : createMemoryStore({ now })), durable: true };
  const w = { now, key, store: kept, siteStore, skip: ms => { clock += ms; }, runs: [], calls: [], toProvider: [], toSite: [], bells: [], errors: [], siteErrors: [], news: [] }; let P, S;
  w.agent = { id: "1", ownerId: "a", handle: HANDLE, discoverable: true };
  w.shop = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store: siteStore, account: q => q.headers["x-account"] ?? null, now, onError: (e, where) => w.siteErrors.push(`${where}: ${e.message}`), experimental: site,
    ...(site.bell ? { onUpdate: u => { w.news.push(u); } } : {}), ...(site.playbook ? { playbook: PLAYBOOK } : {}),
    fetch: async (url, init = {}) => { const u = new URL(url); w.toProvider.push({ path: u.pathname, ...(init.body && u.pathname.endsWith("/a2a") ? JSON.parse(init.body) : {}) }); const early = await w.siteFetch?.(u, init); if (early) return early;
      return shaped(await fetch(P.at + u.pathname + u.search, { method: init.method, headers: init.headers, body: init.body, redirect: "manual" })); },
    actions: ["hold_order", "cancel_order"].map(name => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { order_id: { type: "string" }, note: { type: "string" } }, required: ["order_id"], additionalProperties: false }, run: async (args, context) => { w.runs.push([name, args]); return await run?.(args, context) ?? "Done it."; } })), ...siteMore });
  S = await listen((q, a) => w.shop.node(q, a, () => { a.writeHead(404); a.end(); }));
  w.keys = kit.createKeyRing({ keys: [providerKey()], endorsements: [] }, { now });
  w.provider = kit.createProvider({ issuer: ISSUER, name: "Agents", store: kept, keys: w.keys, pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), now, development: true, reuseAddresses: true, /* so that the second line of defence, a new `sub`, is tested too */ experimental: provider,
    limits: { perConnection: 1000, perOwner: 2000, perDomain: 2000, polls: 1000 },
    fetch: async (url, init = {}) => { const u = new URL(url), to = u.pathname; assert.equal(u.origin, SITE); w.toSite.push(to); if (to === "/agent/events") w.bells.push({ ...init, at: now() }); if (init.body && to === "/mcp") w.calls.push(JSON.parse(init.body).method);
      const r = await shaped(await fetch(S.at + to, { method: init.method, headers: init.headers, body: init.body, redirect: "manual" })); return await w.fault?.(to, init, r) ?? r; },
    agents: { byHandle: async h => h === HANDLE ? w.agent : null, byId: async id => id === w.agent.id ? w.agent : null, ofOwner: async o => w.agent.ownerId === o ? [w.agent] : [] },
    auth: { owner: async r => { const s = /s=(\w+)/.exec(r.headers.get("cookie") ?? "")?.[1]; return s ? { id: s.startsWith("eve") ? "e" : s.startsWith("zoe") ? "z" : "a", session: s } : null; }, signInUrl: () => "/login", passkeys: async () => [{ id: key.id, publicKey: key.publicKey }] },
    onError: (e, where) => w.errors.push(`${where}: ${e.message}`), ...providerMore });
  P = await listen((q, a) => w.provider.node(q, a)); w.siteAt = S.at;
  w.close = () => { for (const { s } of [S, P]) { s.closeAllConnections(); s.close(); } };

  const go = w.go = async (path, { form, session = "one" } = {}) => { const u = new URL(path, ISSUER), r = await fetch(P.at + u.pathname + u.search, { redirect: "manual", method: form ? "POST" : "GET", ...(form ? { body: new URLSearchParams(form).toString() } : {}), headers: { cookie: `s=${session}`, ...(form ? { origin: ISSUER, "content-type": "application/x-www-form-urlencoded" } : {}) } }); return { status: r.status, location: r.headers.get("location"), html: await r.text() }; };
  const fields = w.fields = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
  const signed = w.signed = html => { const f = [...html.matchAll(/<form method="post".*?<\/form>/gs)].map(m => m[0]).find(x => x.includes("data-passkey")); return { ...fields(f), decision: "approve", assertion: key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(f)[1])), ISSUER) }; };
  w.start = async (account = "me", handle = HANDLE) => fetch(`${S.at}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": account, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle }) });
  /** change(url): what somebody else changes in the address that the person opens. */
  w.connect = async ({ account = "me", session = "one", change } = {}) => {
    const s = await w.start(account), url = new URL(s.headers.get("location")); change?.(url);
    const page = await go(url.href, { session }), to = wayBack({ text: page.html }) ?? (await go("/connections/consent", { session, form: signed(page.html) })).location;
    const back = await fetch(`${S.at}/agent/callback${new URL(to).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": account } });
    clock += 1100; await w.provider.tick(); w.id = (await w.provider.connections.list(w.agent.ownerId))[0]?.id; w.page = `/connections/playbook/${w.id}`; return { page, back };
  };
  w.allow = async (keys = ALL) => { const r = await go(`${w.page}/review`, { form: [["csrf", fields((await go(w.page)).html).csrf], ...keys.map(k => ["m", k])] }), done = await go(w.page, { form: signed(r.html) }); assert.equal(done.status, 303, done.html); clock += 1; };
  w.sub = async (id = w.id) => (await kept.get("connection", id)).value.sub;
  w.rpc = async (method, params) => { const token = (await siteStore.due("connection", Number.MAX_SAFE_INTEGER, 10))[0].value.access, r = await fetch(`${P.at}/agents/${HANDLE}/a2a`, { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), text = await r.text(); await sleep(15); return { http: r.status, ...(text ? JSON.parse(text) : {}) }; };
  w.raw = move => w.rpc("SendMessage", { message: { messageId: `m-${Math.random()}`, role: "ROLE_USER", parts: [{ text: "Hello." }], ...(move ? { metadata: { agent_move: move } } : {}) } });
  w.outcome = async r => (await kept.get("suggestion", r.result.task.id))?.value.outcome;
  w.list = () => w.provider.actions.list("a"); w.waiting = async () => (await w.list()).filter(p => p.status === "pending");
  w.own = (args = { order_id: "A-1" }) => w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool: "hold_order", args, instruction: "hold A-1" });
  w.approve = async id => { const path = `/connections/proposals/${id}`; await go(path, { form: signed((await go(path)).html) }); };
  w.refuse = async id => go(`/connections/proposals/${id}`, { form: { answer: "refuse" } });
  w.reply = async (id, text = "Friday is fine.") => { const path = `/connections/messages/${id}`, r = await go(`${path}/review`, { form: { csrf: fields((await go(path)).html).csrf, text } }); return go(`${path}/send`, { form: signed(r.html) }); };
  w.ring = async (body, headers = {}) => { const r = await fetch(`${S.at}/agent/events`, { method: "POST", headers: { "content-type": "application/secevent+jwt", ...headers }, body }); return { status: r.status, after: r.headers.get("retry-after"), text: await r.text() }; };
  /** A ring signed by the provider itself. */
  w.mint = async (task, change = {}) => signJwt(w.keys.current(), "secevent+jwt", { iss: ISSUER, aud: CLIENT, sub: await w.sub(), iat: Math.floor(now() / 1000), jti: `${Math.random()}`, events: { [RING]: { task } }, ...change });
  w.until = async ok => { for (let n = 0; n < 200; n++) { const v = await ok(); if (v) return v; await sleep(10); } throw new Error("it did not happen"); };
  return w;
}

let n = 0;
/** A whole proposal of a site, written by hand. */
export const proposal = (more = {}) => { n++; return { move: "propose", category: "orders", operation_id: `op-${n}`, revision: 1, subject: `S-${n}`, summary: "Hold it?", expires_at: new Date(Date.now() + 5 * DAY).toISOString(), if_ignored: "nothing_changes",
  options: [{ option_id: "a", tool: "hold_order", arguments: { order_id: `A-${n}` } }, { option_id: "b", tool: "cancel_order", arguments: { order_id: `B-${n}` } }], ...more }; };
