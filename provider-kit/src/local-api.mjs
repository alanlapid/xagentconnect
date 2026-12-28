// An API on your own network, so that an orchestrator in any language can use the provider. See "A local API" in README.md.
//
// It gives out identifiers, dates and closed values, never a word that a site wrote (section 7.3), and it can ask for
// things but not approve them: there is no such call (8.2 rule 5). Each agent has a key of its own that can only narrow
// what it reaches. Serve it on a port apart from the provider's, never on the internet.
import { random, sha256 } from "./jose.mjs";
import { isHandle } from "./handle.mjs";
import { createInstructions } from "./instructions.mjs";
import { createStartsApi, isStartKey } from "./starts-api.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const MAY = ["read", "prepare", "draft", "end"], NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/, TOOL = /^[A-Za-z0-9_.-]{1,64}$/;
const LONGEST_WAIT = 25 * SECOND, MODEL_TIME = MINUTE, MAX_BODY = 64 * 1024;

/** The keys of your agents. Only a hash is kept. Removing one works at once. */
export function createApiKeys({ store, now = Date.now }) {
  const all = async ownerId => (await store.list("api-key", ownerId, 500)).map(r => ({ id: r.id, ...r.value }));
  return {
    /**
     * Answers the key, once. may: read, prepare, draft, end (default: read). agents: handles. sites: { name: host }.
     * tools: names of actions. What you leave out of agents, sites and tools is not narrowed.
     */
    async add({ ownerId, name, may = ["read"], agents, sites, tools, days = 90, perHour = 20 }) {
      const wrong = [], need = (ok, what) => { if (!ok) wrong.push(what); }, listOf = (v, ok) => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(ok));
      need(typeof ownerId === "string" && ownerId, "ownerId: whose agent it is");
      need(NAME.test(name ?? ""), "name: up to 32 lower-case letters, digits, - and _. The owner sees it on the approval screen");
      need(Array.isArray(may) && may.length && may.every(m => MAY.includes(m)), `may: some of ${MAY.join(", ")}`);
      need(listOf(agents, a => typeof a === "string" && isHandle(a)), "agents: handles, in their normalized form");
      need(sites === undefined || (sites !== null && typeof sites === "object" && Object.keys(sites).length > 0 && Object.entries(sites).every(([k, h]) => NAME.test(k) && typeof h === "string" && /^[a-z0-9.-]+(:\d+)?$/.test(h))), "sites: a name of yours for each host, for example shop=shop.example");
      need(listOf(tools, t => TOOL.test(t)), "tools: names of actions");
      need(Number.isInteger(days) && days >= 1 && days <= 365, "days: 1 to 365");
      need(Number.isInteger(perHour) && perHour >= 1 && perHour <= 1000, "perHour: 1 to 1000");
      if (wrong.length) throw new Error(`The key was not made:\n${wrong.map(w => `  - ${w}`).join("\n")}`);
      if ((await all(ownerId)).some(k => k.name === name)) throw new Error(`There is a key named ${name}. Remove it first.`);
      const key = `xak_${random(32)}`, until = now() + days * DAY;
      await store.create("api-key", sha256(key), { ownerId, name, may, agents, sites, tools, perHour, until }, { group: ownerId, expiresAt: until });
      return key;
    },
    list: async ownerId => (await all(ownerId)).map(({ id, ...k }) => k),
    /** true if there was one. */
    async remove(ownerId, name) { let found = false; for (const k of await all(ownerId)) if (k.name === name) { await store.take("api-key", k.id); found = true; } return found; },
    find: async key => { const id = sha256(key), held = await store.get("api-key", id); return held && { id, ...held.value }; },
  };
}

const closed = (status, code) => Object.assign(new Error(code), { status, code, closed: true });

/**
 * Turns the owner's words into one proposal, with your isolated model:
 * choose({ instruction, untrustedTools }) answers { tool, args }, and must be a call without tools, memory or private data.
 */
export function createPreparer({ provider, choose }) {
  return async ({ ownerId, connectionId, instruction, by, only }) => {
    const tools = (await provider.actions.tools(ownerId, connectionId)).filter(t => !only || only.includes(t.name));
    if (!tools.length) throw closed(409, "no_actions"); // none for this key, or the list has not arrived yet
    let timer, picked;
    try { picked = await Promise.race([Promise.resolve().then(() => choose({ instruction, untrustedTools: tools })), new Promise((_, no) => { timer = setTimeout(() => no(new Error("the isolated model did not answer in a minute")), MODEL_TIME); })]); }
    finally { clearTimeout(timer); }
    if (!tools.some(t => t.name === picked?.tool)) throw closed(422, "not_prepared");
    return provider.actions.propose({ ownerId, connectionId, tool: picked.tool, args: picked.args, instruction, by });
  };
}

/**
 * provider: what createProvider answers. store: the same one. choose: see createPreparer; without it nothing is prepared.
 * allow({ key, ownerId, connectionId, instructionId }): your permission system. Anything but true refuses.
 * Answers { fetch, node, keys, instructions }.
 */
export function createLocalApi({ provider, store, choose, allow, now = Date.now, perMinute = 300, onError = (e, where) => console.error(`[xagentconnect] ${where}: ${e.message}`) }) {
  const keys = createApiKeys({ store, now }), instructions = createInstructions({ store, now, notify: provider.notify });
  const prepare = choose && createPreparer({ provider, choose }), waiting = new Map(), startsApi = createStartsApi({ provider });
  const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });

  async function bodyOf(request) {
    if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) throw closed(415, "json_expected");
    const chunks = []; let size = 0;
    for await (const c of request.body ?? []) { if ((size += c.length) > MAX_BODY) throw closed(413, "too_large"); chunks.push(c); }
    let v; try { v = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* reported below */ }
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw closed(400, "json_expected");
    return v;
  }

  /** The connections this key reaches, by id. `site` is the name you gave to the host, never the host itself. */
  async function reach(key) {
    const names = Object.entries(key.sites ?? {}), out = new Map();
    for (const c of await provider.connections.list(key.ownerId)) {
      const site = names.find(([, host]) => host === c.host)?.[0] ?? null;
      if ((key.agents && !key.agents.includes(c.handle)) || (key.sites && !site)) continue;
      out.set(c.id, { id: c.id, agent: c.handle, site, actions: c.act, since: c.since });
    }
    return out;
  }
  const actionOf = a => ({ id: a.id, connectionId: a.connectionId, status: a.status, by: a.by ?? null, ...(a.from ? { from: a.from } : {}), at: a.at, deadline: a.deadline, url: a.url });
  const OVER = s => !["pending", "approved"].includes(s);

  async function oneAction(key, id, wait) {
    const connections = await reach(key), look = async () => {
      // A key that was removed while this waits learns nothing more.
      if (!await store.get("api-key", key.id)) throw closed(401, "invalid_key");
      const a = await provider.actions.get(key.ownerId, id).catch(e => { if (e.expected) return null; throw e; });
      // A connection that ended is not listed any more. Whoever prepared the action still learns how it went.
      if (!a || !(a.by === key.name || (key.may.includes("read") && connections.has(a.connectionId)))) throw closed(404, "not_found");
      return actionOf(a);
    };
    let a = await look();
    if (!wait || OVER(a.status)) return a;
    const n = waiting.get(key.id) ?? 0; if (n >= 20) throw closed(429, "too_many_waits");
    waiting.set(key.id, n + 1);
    try { for (const before = a.status, until = Date.now() + Math.min(wait, LONGEST_WAIT); a.status === before && Date.now() < until;) { await new Promise(done => setTimeout(done, 500)); a = await look(); } return a; }
    finally { const left = waiting.get(key.id) - 1; if (left) waiting.set(key.id, left); else waiting.delete(key.id); }
  }

  async function prepareAction(key, instructionId) {
    if (!prepare) throw closed(501, "no_isolated_model");
    const seen = typeof instructionId === "string" ? await instructions.look(key.ownerId, instructionId) : null, c = seen && (await reach(key)).get(seen.connectionId);
    if (!c) throw closed(404, "not_found");
    if (!seen.free) throw closed(409, "already_taken");
    if (allow && await allow({ key: key.name, ownerId: key.ownerId, connectionId: c.id, instructionId }) !== true) throw closed(403, "refused");
    if (await store.count(`api-prepare:${key.id}`, HOUR) > key.perHour) throw closed(429, "too_many");
    const held = await instructions.claim(key.ownerId, instructionId); if (!held) throw closed(409, "already_taken");
    let made;
    try { made = await prepare({ ownerId: key.ownerId, connectionId: held.connectionId, instruction: held.text, by: key.name, only: key.tools }); }
    catch (e) { await held.back(); throw e.closed ? e : Object.assign(closed(e.status === 429 ? 429 : 422, e.status === 429 ? "too_many_waiting" : "not_prepared"), { cause: e }); }
    await held.done(made.id);
    return { id: made.id, connectionId: held.connectionId, status: "pending", by: key.name, deadline: made.deadline, url: made.url };
  }

  async function route(request) {
    // Your agents are programs. A page in a browser has no business here, whatever it knows.
    if (request.headers.get("origin") !== null || request.headers.get("sec-fetch-site") !== null) throw closed(403, "no_browsers");
    if (isStartKey(request.headers.get("authorization"))) {
      // Looked for before it is counted: an invented key writes nothing.
      const me = await provider.starts?.byKey(request.headers.get("authorization").slice(7)); if (!me) return json({ error: "invalid_key" }, 401, { "www-authenticate": "Bearer" });
      if (await store.count(`api:${me.agentId}`, MINUTE) > perMinute) throw closed(429, "too_many"); return startsApi(request, me, { bodyOf, json, closed });
    }
    const token = /^Bearer (xak_[A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1], key = token && await keys.find(token);
    if (!key) return json({ error: "invalid_key" }, 401, { "www-authenticate": "Bearer" });
    if (await store.count(`api:${key.id}`, MINUTE) > perMinute) throw closed(429, "too_many");
    const url = new URL(request.url), [, version, what, id, verb, more] = url.pathname.split("/"), get = request.method === "GET", post = request.method === "POST";
    const may = m => { if (!key.may.includes(m)) throw closed(403, "not_allowed"); };
    if (version !== "v1" || more !== undefined) throw closed(404, "not_found");
    if (get && what === "me" && !id) return json({ name: key.name, may: key.may, agents: key.agents ?? null, sites: key.sites ? Object.keys(key.sites) : null, tools: key.tools ?? null, until: key.until });
    if (get && what === "connections" && !id) { may("read"); return json({ connections: [...(await reach(key)).values()] }); }
    if (get && what === "messages" && !id) { may("read"); const c = await reach(key); return json({ messages: (await provider.messages.list(key.ownerId)).filter(m => c.has(m.connectionId)).map(({ id, connectionId, at, open, replies }) => ({ id, connectionId, at, open, replies })) }); }
    if (get && what === "instructions" && !id) { may("prepare"); const c = await reach(key); return json({ instructions: (await instructions.list(key.ownerId)).filter(i => c.has(i.connectionId)) }); }
    if (what === "actions" && !verb) {
      if (get && !id) { may("read"); const c = await reach(key); return json({ actions: (await provider.actions.list(key.ownerId)).filter(a => c.has(a.connectionId)).map(actionOf) }); }
      if (get) { const wait = url.searchParams.get("wait") ?? "0"; if (!/^\d{1,3}$/.test(wait)) throw closed(400, "bad_wait"); return json(await oneAction(key, id, Number(wait) * SECOND)); }
      if (post && !id) { may("prepare"); return json(await prepareAction(key, (await bodyOf(request)).instructionId), 201); }
    }
    if (post && what === "messages" && verb === "draft") {
      may("draft"); const { text } = await bodyOf(request), c = await reach(key), m = (await provider.messages.list(key.ownerId)).find(m => m.id === id);
      if (!m || !c.has(m.connectionId)) throw closed(404, "not_found");
      if (!m.open) throw closed(409, "closed");
      if (typeof text !== "string" || !text.trim() || [...text].length > 10_000) throw closed(400, "text_expected");
      await provider.messages.draft(key.ownerId, id, text); return json({ status: "waiting_for_owner" });
    }
    if (post && what === "connections" && ["end", "end-run", "revoke"].includes(verb)) {
      may("end"); await bodyOf(request); if (!(await reach(key)).has(id)) throw closed(404, "not_found");
      if (verb === "end") return json({ done: await provider.connections.end(key.ownerId, id) });
      if (!provider.standing) throw closed(404, "not_found");
      return json({ done: await (verb === "end-run" ? provider.standing.endRun : provider.standing.revoke)(key.ownerId, id) });
    }
    throw closed(404, "not_found");
  }

  /** A web Request in, a Response out. An error says a code from this file, never what a site or a model wrote. */
  async function fetch(request) {
    try { return await route(request); }
    catch (e) {
      if (e.expected) return json({ error: "changed" }, 409); // it ended or closed a moment ago. The kit's own words stay here
      if (!e.closed || e.cause) onError(e.cause ?? e, "local api");
      return json({ error: e.closed ? e.code : "server_error" }, e.closed ? e.status : 500);
    }
  }
  /** For node:http. Give it a server of its own. */
  async function node(req, res) {
    let answer;
    try {
      const headers = Object.entries(req.headers).flatMap(([k, v]) => k.startsWith(":") ? [] : [].concat(v).map(x => [k, x]));
      answer = await fetch(new Request(new URL(req.url, "http://local"), { method: req.method, headers, ...(["GET", "HEAD"].includes(req.method) ? {} : { body: req, duplex: "half" }) }));
    } catch { answer = json({ error: "bad_request" }, 400); }
    res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), ...(req.complete ? {} : { connection: "close" }) });
    res.end(Buffer.from(await answer.arrayBuffer()));
  }
  return { fetch, node, keys, instructions };
}
