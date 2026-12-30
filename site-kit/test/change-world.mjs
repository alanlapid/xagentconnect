// One site and two providers on this machine, talking over HTTP, for a person who moves from the first to the second
// (proposal 0017). For the tests only. The person has a passkey at each provider, and so has somebody else.
import http from "node:http";
import assert from "node:assert/strict";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";
import { newKey } from "../src/jose.mjs";
import * as kit from "../../provider-kit/src/index.mjs";
import { newKey as providerKey } from "../../provider-kit/src/keys.mjs";
import { passkey, unescape, wayBack } from "../../provider-kit/test/person.mjs";

export const A = "https://agents.test", B = "https://other.test", SITE = "https://shop.example", CLIENT = `${SITE}/.well-known/agent-client/client.json`;
/** An address in the domain of each provider, and one in a domain of the person's own. */
export const AT_A = "ana@agents.test", AT_B = "ana@other.test", OWN = "ana@ana.example", EVE_AT_B = "eve@other.test";
export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const PLAYBOOK = { playbook_version: "1", sector: "shops", objective: "Fewer returns.", moves: [{ move: "inform", category: "orders", title: "News about an order" }] };

const listen = async handler => { const s = http.createServer(handler); await new Promise(ok => s.listen(0, "127.0.0.1", ok)); return { s, at: `http://127.0.0.1:${s.address().port}` }; };
const shaped = async r => { const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json, size: Buffer.byteLength(text) }; };

/**
 * site, a, b: what each has on under experimental. w.own: which provider the person's own domain points to, "a" or "b".
 * w.idTokens: the claims of each ID token that the site got.
 * w.elsewhere(url, init): a provider that is not one of the two, for a run against another implementation.
 * w.siteSays(which, path, answer): what a provider is made to read in place of an answer of the site.
 * w.down: the providers that do not answer the site. w.block(which, path): a request of the site that never arrives.
 */
export async function changeWorld({ site = { providerChange: true, door: true, playbook: true }, a = { providerChange: true, playbook: true }, b = { providerChange: true, playbook: true }, siteMore } = {}) {
  let clock = 0; const now = () => Date.now() + clock, servers = [];
  const w = { now, skip: ms => { clock += ms; }, own: "a", down: new Set(), runs: [], asked: [], idTokens: [], connected: [], siteErrors: [], toSite: [], siteStore: { ...createMemoryStore({ now }), durable: true } };
  const people = { a: { key: { a: passkey(), b: passkey() } }, e: { key: { a: passkey(), b: passkey() } } };
  w.keys = people;
  const at = {}, whose = origin => origin === A ? "a" : origin === B ? "b" : origin === "https://ana.example" ? w.own : null;

  w.shop = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store: w.siteStore, account: q => q.headers["x-account"] ?? null, now, experimental: site, ...(site.playbook ? { playbook: PLAYBOOK } : {}),
    onError: (e, where) => w.siteErrors.push(`${where}: ${e.message}`), onConnected: c => { w.connected.push(c); },
    fetch: async (url, init = {}) => {
      const u = new URL(url), p = whose(u.origin); if (!p && w.elsewhere) return w.elsewhere(u, init); assert.ok(p, `the site asked ${u.origin}`); w.asked.push(`${p} ${u.pathname}`);
      if (w.down.has(p) || w.block?.(p, u.pathname)) throw new Error("it does not answer");
      const r = await shaped(await fetch(at[p] + u.pathname + u.search, { method: init.method, headers: init.headers, body: init.body, redirect: "manual" }));
      if (u.pathname === "/token" && r.json?.id_token) w.idTokens.push(JSON.parse(Buffer.from(r.json.id_token.split(".")[1], "base64url")));
      return r;
    },
    actions: [{ name: "hold_order", description: "Holds an order.", inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false }, run: async args => { w.runs.push(args); return "Done it."; } }], ...siteMore });
  const S = await listen((q, r) => w.shop.node(q, r, () => { r.writeHead(404); r.end(); })); servers.push(S); w.siteAt = S.at;

  function provider(which, issuer, experimental, agents) {
    const store = kit.createMemoryStore({ now }), keys = kit.createKeyRing({ keys: [providerKey()], endorsements: [] }, { now }), p = { issuer, store, keys, agents, errors: [], events: [] };
    const served = () => agents.filter(x => x.handle !== OWN || w.own === which);
    p.provider = kit.createProvider({ issuer, name: which === "a" ? "Agents" : "Other", store, keys, pairwiseSecret: which.repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), now, development: true, reuseAddresses: true, experimental,
      limits: { perConnection: 1000, perOwner: 2000, perDomain: 2000, polls: 1000 }, domainProven: async agent => agent.handle === OWN && w.own === which,
      fetch: async (url, init = {}) => { const u = new URL(url); assert.equal(u.origin, SITE, `${which} asked ${u.origin}`); w.toSite.push(`${which} ${u.pathname}${u.search}`); const r = await shaped(await fetch(S.at + u.pathname + u.search, { method: init.method, headers: init.headers, body: init.body, redirect: "manual" })); return w.siteSays?.(which, u.pathname, r) ?? r; },
      agents: { byHandle: async h => served().find(x => x.handle === h) ?? null, byId: async id => served().find(x => x.id === id) ?? null, ofOwner: async o => served().filter(x => x.ownerId === o) },
      // The cookie says who is signed in; the passkey is another thing, and a thief of the cookie does not have it.
      auth: { owner: async r => { const s = /s=(\w+)/.exec(r.headers.get("cookie") ?? "")?.[1]; return s ? { id: s.startsWith("eve") ? "e" : "a", session: s } : null; }, signInUrl: () => "/login", passkeys: async id => [{ id: people[id].key[which].id, publicKey: people[id].key[which].publicKey }] },
      onEvent: e => { p.events.push(e); }, onError: (e, where) => p.errors.push(`${where}: ${e.message}`) });
    /** A page of the provider, as the browser of a person: session says who, and by whose passkey a form is signed. */
    p.go = async (path, { form, session = "ana" } = {}) => { const u = new URL(path, issuer), r = await fetch(at[which] + u.pathname + u.search, { redirect: "manual", method: form ? "POST" : "GET", ...(form ? { body: new URLSearchParams(form).toString() } : {}), headers: { cookie: `s=${session}`, ...(form ? { origin: issuer, "content-type": "application/x-www-form-urlencoded" } : {}) } }); return { status: r.status, location: r.headers.get("location"), refresh: r.headers.get("refresh"), csp: r.headers.get("content-security-policy"), html: await r.text() }; };
    p.fields = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
    p.signed = (html, by = "a") => { const f = [...html.matchAll(/<form method="post".*?<\/form>/gs)].map(m => m[0]).find(x => x.includes("data-passkey")); return { ...p.fields(f), decision: "approve", assertion: people[by].key[which].get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(f)[1])), issuer) }; };
    /** The list for the new provider, through the pages and with the passkey. Answers { status, text }. */
    p.leave = async ({ address = AT_A, to = AT_B, session = "ana", by = "a" } = {}) => {
      const csrf = p.fields((await p.go("/connections/leave", { session })).html).csrf, review = await p.go("/connections/leave/review", { session, form: { csrf, address, to } }); if (review.status !== 200) return { status: review.status, text: review.html };
      const r = await p.go("/connections/leave", { session, form: p.signed(review.html, by) }); return { status: r.status, text: r.html };
    };
    /** Brings a list, as the person who pastes the file. */
    p.arrive = async (text, { session = "ana" } = {}) => p.go("/connections/arrive", { session, form: { csrf: p.fields((await p.go("/connections/arrive", { session })).html).csrf, list: text } });
    /** Presses the button of a site on the list. Answers where the browser is sent: by the provider's own page, which goes on by itself and has the same address as a link. Never by a redirect. */
    p.open = async (index = 0, { session = "ana" } = {}) => {
      const r = await p.go(`/connections/arrive/${index}/go`, { session, form: { csrf: p.fields((await p.go("/connections/arrive", { session })).html).csrf } }); assert.equal(r.location, null, "a redirect to a site is stopped by the browser");
      if (r.status !== 200) return null;
      const to = /^0; url=(\S+)$/.exec(r.refresh)?.[1], links = [...r.html.matchAll(/<a href="([^"]*)"/g)].map(m => unescape(m[1])).filter(h => !h.startsWith("/"));
      assert.ok(to, "the page goes on by itself"); assert.deepEqual(links, [to], "one link out, to the same place"); return to;
    };
    p.connections = owner => p.provider.connections.list(owner ?? "a");
    /** The name that the site knows the person's agent by. */
    p.sub = async (owner = "a") => (await store.list("connection", owner, 100)).find(r => r.value.endedAt === undefined)?.value.sub;
    return p;
  }
  w.a = provider("a", A, a, [{ id: "1", ownerId: "a", handle: AT_A, discoverable: true }, { id: "2", ownerId: "a", handle: OWN, discoverable: true }]);
  w.b = provider("b", B, b, [{ id: "1", ownerId: "a", handle: AT_B, discoverable: true }, { id: "2", ownerId: "a", handle: OWN, discoverable: true }, { id: "9", ownerId: "e", handle: EVE_AT_B, discoverable: true }]);
  for (const which of ["a", "b"]) { const P = await listen((q, r) => w[which].provider.node(q, r)); servers.push(P); at[which] = P.at; }
  w.close = () => { for (const { s } of servers) { s.closeAllConnections(); s.close(); } };

  /** The site, as the browser of somebody signed in to `account` there. */
  w.start = (account, handle) => fetch(`${S.at}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": account, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle }) });
  /** A whole connection: the site, the consent at the provider with the passkey, and the way back. by: whose passkey signs. */
  w.connect = async (p, handle, { account = "me", session = "ana", by = "a" } = {}) => {
    const s = await w.start(account, handle); if (s.status !== 303) return { status: s.status, text: await s.text() };
    const page = await p.go(s.headers.get("location"), { session }), back = wayBack({ text: page.html }); let to = back;
    if (!back) { const r = await p.go("/connections/consent", { session, form: p.signed(page.html, by) }); if (r.status !== 303) return { status: r.status, text: r.html, page }; to = r.location; }
    const r = await fetch(`${S.at}/agent/callback${new URL(to).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": account } });
    clock += 1100; await p.provider.tick(); return { status: r.status, text: await r.text(), page, location: r.headers.get("location") };
  };
  w.connection = (account = "me") => w.shop.connection(account);
  /** The owner's own agent asks for an action at the provider, and the owner approves it with the passkey. Answers how it ended. */
  w.act = async (p, { order = "A-1" } = {}) => {
    const [c] = await p.connections(), { id } = await p.provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "hold_order", args: { order_id: order }, instruction: `hold ${order}` }), path = `/connections/proposals/${id}`;
    await p.go(path, { form: p.signed((await p.go(path)).html) }); for (let n = 0; n < 5; n++) { clock += 1100; await p.provider.tick(); }
    return (await p.provider.actions.get("a", id)).status;
  };
  return w;
}
