// The provider, the charger site, the people with their browsers and the car, all on this machine and over HTTP. Both sides
// are the real kits. What is played here is only the people, who press buttons, and the thieves, who sign what they like.
import { random, sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { createHolder, softwareKey } from "../../provider-kit/src/holder.mjs";
import { encode, useInput } from "../../provider-kit/src/signed.mjs";
import { browser, freePort, passkey, unescape } from "../../provider-kit/test/person.mjs";
import { ACTIONS, CLIENT, ORIGIN, startCharger } from "./charger.mjs";
import { createMemoryStore } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";
import { ISSUER, startProvider } from "./provider.mjs";

export const HOUR = 3600_000, DAY = 24 * HOUR, TOOL = "reserve_charger", USE = "com.xagentconnect/mandate-use";
const b64 = v => Buffer.from(v).toString("base64url");
/** The hidden fields of a form, and nothing of what the person still has to choose. */
const hidden = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
const ok = (page, what) => { if (page.status !== 200) throw new Error(`${what}: ${page.status} ${page.text.replace(/<[^>]+>/g, " ").trim().slice(0, 300)}`); return page; };

/** ids: who has an account at the provider. The first ones are those of this example; examples/teams has more. start: another site in the place of the charger, such as that of examples/lab-charger. */
export async function startWorld({ provider: P = {}, site: S = {}, ids = ["ana", "bo", "cleo"], start = startCharger } = {}) {
  let clock = 0; const now = () => Date.now() + clock, errors = [], at = { provider: await freePort(), site: await freePort() }, sent = [];
  const people = Object.fromEntries(ids.map(id => { const key = passkey(); return [id, { key, handle: `${id}@provider.example`, passkeys: [{ id: key.id, publicKey: key.publicKey }] }]; }));
  const provider = await startProvider({ port: at.provider, people, now, sites: { [ORIGIN]: `http://localhost:${at.site}` }, onError: (e, where) => errors.push(`provider, ${where}: ${e.message}`), ...P });
  // What travels between the two servers, as it was sent: for whoever wants to send it again. w.down: the site is out of reach.
  const seen = next => async (req, res) => {
    if (w.down) return void res.destroy();
    let text = ""; if (req.method === "POST" && ["/mcp", "/agent/events"].includes(req.url)) { const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks); text = body.toString(); sent.push({ url: req.url, headers: req.headers, body: text }); req[Symbol.asyncIterator] = async function* () { yield body; }; }
    if (w.lose?.(req, text)) { res.write = () => true; res.end = () => { res.destroy(); return res; }; } // it does its work, and nobody hears what came of it
    return next(req, res);
  };
  const same = { store: createMemoryStore({ now }), keys: [newKey()] }, open = more => start({ port: at.site, now, providers: { [ISSUER]: `http://localhost:${at.provider}` }, onError: (e, where) => errors.push(`site, ${where}: ${e.message}`), wrap: seen, ...same, ...S, ...more });
  const site = await open().catch(async e => { await provider.close(); throw e; });
  const w = { provider, site, people, errors, sent, now, P: `${provider.browserOrigin}/connections`, S: site.browserOrigin, skip: ms => { clock += ms; }, close: async () => { await w.site.close(); await provider.close(); } };
  /** Days go by with both servers running: each does what its timer would do meanwhile, such as renewing its tokens. */
  w.days = async n => { for (; n > 0; n--) { clock += DAY; await w.site.agents.tick(); await provider.provider.tick(); } };
  /** The site stops and starts again, with what it kept and with what more changes. */
  w.restart = async more => { await w.site.close(); w.site = await open(more); };
  w.until = async (what, fn) => { for (let n = 0; n < 400; n++) { const v = await fn(); if (v) return v; await new Promise(done => setTimeout(done, 25)); } throw new Error(`it did not happen: ${what}. ${errors.join("; ")}`); };

  /** A person at the provider, and at the site too if it is the holder of the account there. */
  w.person = async id => {
    const me = browser(people[id].key); await me.go(`${provider.browserOrigin}/enter?as=${id}`); me.id = id;
    /** Presses the button that asks for a passkey. by: the one it is for. */
    me.sign = async (page, by = people[id].key, change = {}) => me.go(new URL(unescape(/<form method="post" action="([^"]*)">(?:(?!<\/form>).)*data-passkey="/s.exec(page.text)[1]), page.url).href, { form: { ...hidden(page.text), decision: "approve", assertion: by.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(page.text)[1])), provider.browserOrigin), ...change } });
    me.make = async (page, by) => me.go(new URL(page.forms.find(f => f.inner.includes("data-site-passkey")).action), { form: { ...hidden(page.text), decision: "approve", created: by.create(JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(page.text)[1])), provider.browserOrigin) } });
    me.post = async (page, path, fields = {}) => { const f = new URLSearchParams(hidden(page.text)); for (const [k, v] of Object.entries(fields)) { f.delete(k); for (const x of [v].flat()) f.append(k, x); } return me.go(`${w.P}/${path}`, { form: f }); };
    /** From the account at the site to a connection of 0.3, with a passkey that is made for this site alone. */
    me.connect = async () => {
      await me.go(`${w.S}/account?as=${id}`); const consent = ok(await me.go(`${w.S}/agent/connect`, { form: { handle: people[id].handle } }), "the consent"), next = ok(await me.sign(consent), "connecting"); me.siteKey ??= passkey();
      const back = ok(next.text.includes("data-site-passkey") ? await me.make(next, me.siteKey) : next, "the way back to the site");
      me.connection = await w.until("the connection, with its actions", async () => { const [c] = await provider.provider.connections.list(id); return c && (await provider.provider.actions.tools(id, c.id)).length ? c : null; }); return back;
    };
    /** The person approves one action of their own, as in v0.1. */
    me.act = async (tool, args) => { const { id: p } = await provider.provider.actions.propose({ ownerId: id, connectionId: me.connection.id, tool, args, instruction: `${tool} ${Object.values(args).join(" ")}` }); await me.sign(await me.go(`${w.P}/proposals/${p}`), me.siteKey); return w.until("an answer", async () => { const x = await provider.provider.actions.get(id, p); return x.status === "approved" ? null : x; }); };
    /** Gives the car a code, types the digits that it shows, chooses every value and signs. */
    me.mandate = async (car, { max_uses = 1, hours = 24, total = 5, days = 30, stations = ["0", "1"], minutes = [15, 45], ahead = 24, name = "My car" } = {}) => {
      const list = await me.go(`${w.P}/mandates`), code = ok(await me.post(list, "mandates/new", { connection: me.connection.id, kind: "machine", name }), "the code"), draft = /mandates\/([\w-]+)">Type them/.exec(code.text)[1];
      const { check } = await car.register({ issuer: ISSUER, code: />\s*([A-Z2-9]{8})<\/pre>/.exec(code.text)[1] });
      const choose = ok(await me.post(await me.go(`${w.P}/mandates/${draft}`), `mandates/${draft}/check`, { check }), "the digits");
      const review = ok(await me.post(choose, `mandates/${draft}/review`, { a0: "1", "v0.0": stations, "v0.1.a": minutes[0], "v0.1.b": minutes[1], "v0.2": ahead, max_uses, hours, total, days }), "the review"), signed = ok(await me.sign(review, me.siteKey), "the signature");
      return { id: signed.url.split("/").pop(), review, page: signed };
    };
    /** Asks another person, takes the code that they say, and signs. */
    me.delegate = async (other, tools, { sensitive = [], second = [], days = 60, key = passkey() } = {}) => {
      const asked = ok(await me.post(await me.go(`${w.P}/delegations`), "delegations/ask", { connection: me.connection.id, handle: people[other.id].handle, tool: tools }), "asking"), ask = asked.url.split("/").pop();
      const accept = ok(await other.sign(await other.go(`${w.P}/delegations/${ask}`)), "accepting"), made = ok(await other.make(accept, key), "the passkey"), code = />\s*([A-Z2-9]{8})<\/pre>/.exec(made.text)[1];
      const review = ok(await me.post(await me.go(`${w.P}/delegations/${ask}`), `delegations/${ask}/review`, { code, days, sensitive, second }), "the code"), signed = ok(await me.sign(review, me.siteKey), "the signature"), id = signed.url.split("/").pop(); (other.keys ??= {})[id] = key;
      return { id, page: signed, key };
    };
    /** What a delegate asks for in their own words, and approves with the passkey of that delegation. */
    me.actFor = async (delegation, tool, args, key = me.keys[delegation]) => {
      const { id: p } = await provider.provider.delegations.propose(id, delegation, { tool, args, instruction: `${tool} ${Object.values(args).join(" ")}` }); ok(await me.sign(await me.go(`${w.P}/delegated/${p}`), key), "approving");
      return w.until("an answer", async () => (await provider.provider.delegations.calls(id, delegation)).find(c => c.id === p && !["open", "approved"].includes(c.status)));
    };
    return me;
  };
  w.state = async (id, who = "ana") => (await provider.provider.mandates.list(who)).find(m => m.id === id);
  w.listed = async (id, what = "mandates", who = "ana") => (await w.site.agents[what].list(who)).find(m => m.id === id);

  // --- the car: a device with the holder's client of the provider kit, which finds the provider by its real name -------------
  const send = async (url, init) => { const r = await fetch(url.replace(ISSUER, provider.browserOrigin), init); return { status: r.status, headers: r.headers, text: await r.text() }; };
  w.car = (disk = {}) => Object.assign(createHolder({ now, state: { load: async () => structuredClone(disk.v ?? null), save: async v => { disk.v = structuredClone(v); } }, send, sleep: async () => {} }), { disk });
  w.start = (hours = 2) => `${new Date(now() + hours * HOUR).toISOString().slice(0, 19)}Z`;
  w.drive = (car, args = {}, purpose = random(8)) => car.use({ tool: TOOL, arguments: { station: "MAD-014", minutes: 30, start: w.start(), ...args }, purpose, patience: 0 });

  // --- somebody who has the key of the car, or some other key, and signs what the car never would ---------------------------
  /** Signs a use with the car's own key and count, or with those of by. change: members of the use. */
  w.makeUse = async (car, change = {}, { by, mandate } = {}) => {
    const v = car.disk.v, t = Math.floor(now() / 1000), key = by ?? softwareKey(v.secret), u = { type: "urn:agent-handle:mandate-use:1", mandate: mandate ?? (await car.status()).mandate, aud: CLIENT, use_id: random(18), seq: ++v.seq, tool: TOOL, arguments: { station: "MAD-014", minutes: 30, start: w.start() }, iat: t, exp: t + 300, ...change }, raw = encode(u);
    return { u, use: b64(raw), signature: b64(await key.sign(useInput(raw))) };
  };
  /** Sends it to the provider. Answers { status, error, state, after }. */
  w.sendUse = async ({ use, signature }) => { const r = await send(`${ISSUER}/mandates/uses`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ use, signature }) }), j = JSON.parse(r.text); return { status: r.status, error: j.error, state: j.state, after: Number(r.headers.get("retry-after")) || undefined }; };

  // --- somebody who took the provider's call key, or a provider that looks away. The site has to stand by itself -------------
  w.lastCall = () => { const c = sent.findLast(x => x.url === "/mcp" && x.headers["mcp-method"] === "tools/call"); return { headers: c.headers, body: JSON.parse(c.body), claims: JSON.parse(Buffer.from(c.headers.authorization.split(".")[1], "base64url")), typ: JSON.parse(Buffer.from(c.headers.authorization.slice(7).split(".")[0], "base64url")).typ, raw: c.body }; };
  /** Sends a call to the site with a fresh token of the provider's real key. call: as lastCall() answers. Answers what the site did, in a word. */
  const mcp = async init => { const go = () => fetch(`${w.S}/mcp`, init); return go().catch(go); }; // once more: a site that started again left a dead connection behind
  w.straight = async (call, { typ = call.typ, claims = {} } = {}) => {
    const { body } = call, text = JSON.stringify(body), t = Math.floor(now() / 1000);
    const token = await signJwt(provider.keys.current(), typ, { ...call.claims, jti: random(18), iat: t, exp: t + 60, body_sha256: sha256(text), ...claims });
    return w.answer(await mcp({ method: "POST", body: text, headers: { "content-type": "application/json", "mcp-protocol-version": call.headers["mcp-protocol-version"], "mcp-method": "tools/call", "mcp-name": body.params.name, authorization: `Bearer ${token}` } }));
  };
  /** Exactly the request that the site got before, with its token. */
  w.again = async call => w.answer(await mcp({ method: "POST", body: call.raw, headers: Object.fromEntries(Object.entries(call.headers).filter(([k]) => !["host", "connection", "content-length", "transfer-encoding"].includes(k))) }));
  w.answer = async r => { const text = await r.text(); if (r.status !== 200) return String(r.status); const x = JSON.parse(text).result, m = x._meta ?? {}; return m["com.xagentconnect/mandate-refused"] ?? m["com.xagentconnect/delegation-refused"] ?? (x.isError ? "error" : "runs"); };
  /** A use that this holder signed, as a call: what a provider that checks nothing would send. */
  w.around = (call, made) => ({ ...call, claims: { ...call.claims, approval_id: made.u.use_id }, body: { ...call.body, params: { ...call.body.params, name: made.u.tool, arguments: made.u.arguments, _meta: { ...call.body.params._meta, [USE]: { ...call.body.params._meta[USE], use: { statement: made.use, signature: made.signature } } } } } });
  return w;
}
export { ACTIONS, CLIENT, ISSUER, ORIGIN };
