// Lets the approval battery (../../conformance/approval/) use the starter kit: one owner with a software passkey, the
// memory store, and a clock that the battery moves. An example for an adapter of your own.
//   node conformance/approval/run.mjs --adapter provider-kit/test/approval-adapter.mjs
import http from "node:http";
import { browser, passkey, unescape } from "./person.mjs";
import * as kit from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";

const ISSUER = "https://provider.test", HANDLE = "you@provider.test", OWNER = "owner", COOKIE = "session=test";

/** Another copy of the kit can be given: the tests of the battery use copies with a fault. */
export const adapterFor = ({ createProvider, createKeyRing, createMemoryStore }) => async function start({ site }) {
  let clock = 0, provider, stopNext = false; const now = () => Date.now() + clock, key = passkey(), agent = { id: "1", ownerId: OWNER, handle: HANDLE, discoverable: true };
  const server = http.createServer((req, res) => provider.node(req, res)); await new Promise(done => server.listen(0, "127.0.0.1", done));
  const origin = `http://localhost:${server.address().port}`, memory = createMemoryStore({ now });
  // interrupt(): the approval and its work are recorded, and then this process "stops": it cannot begin the work it just wrote down.
  let stopped; const store = { ...memory,
    async create(kind, id, ...rest) { const made = await memory.create(kind, id, ...rest); if (stopNext && kind === "job" && id.startsWith("call:")) { stopNext = false; stopped = id; } return made; },
    async replace(kind, id, ...rest) { if (kind === "job" && id === stopped) { stopped = undefined; throw new Error("interrupted by the test"); } return memory.replace(kind, id, ...rest); } };
  provider = createProvider({ issuer: ISSUER, name: "Provider under test", store, keys: createKeyRing({ keys: [newKey()], endorsements: [] }, { now }), pairwiseSecret: "test only ".repeat(5), now, development: true,
    registrableDomain: host => host.split(".").slice(-2).join("."), local: { browserOrigin: origin, origins: { [site.origin]: site.local } },
    agents: { byHandle: async h => h === HANDLE ? agent : null, byId: async id => id === agent.id ? agent : null, ofOwner: async id => id === OWNER ? [agent] : [] },
    auth: { owner: async r => r.headers.get("cookie") === COOKIE ? { id: OWNER, session: "test" } : null, signInUrl: () => "/sign-in", passkeys: async () => [{ id: key.id, publicKey: key.publicKey }] }, onError: () => {} });

  const person = browser(key), headers = { cookie: COOKIE, origin };
  /** The decision on a page, answered and signed, and not sent. null: the page offers none. */
  const decision = (page, approve = true) => {
    const f = page.forms.find(x => x.passkey); if (!f) return null;
    return { url: f.action, headers, proof: ["assertion"], fields: approve ? { ...f.fields, assertion: key.get(JSON.parse(unescape(f.passkey)), origin), decision: "approve" } : { ...f.fields, answer: "refuse" } };
  };
  const post = ({ url, fields }) => person.go(url, { form: fields, headers: { ...headers, stay: "1" } });
  const proposal = id => person.go(`${origin}/connections/proposals/${id}`, { headers });
  const review = async (message, text) => { const page = await person.go(`${origin}/connections/messages/${message}`, { headers }), f = page.forms.find(x => x.action.endsWith("/review")); return post({ url: f.action, fields: { ...f.fields, text } }); };
  return {
    issuer: ISSUER, handle: HANDLE, origin,
    async authorize(url) { return (await post(decision(await person.go(url, { headers })))).headers.location; },
    async propose({ tool, args, instruction }) { const [c] = await provider.connections.list(OWNER); return (await provider.actions.propose({ ownerId: OWNER, connectionId: c.id, tool, args, instruction })).id; },
    approval: async id => decision(await proposal(id)),
    refusal: async id => decision(await proposal(id), false),
    reply: async (message, text) => decision(await review(message, text)),
    replyRefusal: async (message, text) => decision(await review(message, text), false),
    /** The replies that the message's page shows as sent. */
    sent: async message => [...(await person.go(`${origin}/connections/messages/${message}`, { headers })).text.matchAll(/<p>You replied, .*?<\/p><pre>\n(.*?)<\/pre>/gs)].map(m => unescape(m[1])),
    async disconnect() { for (const c of await provider.connections.list(OWNER)) await provider.connections.end(OWNER, c.id); },
    async work() { for (let n = 0; n < 100 && await provider.tick(); n++); },
    async move(ms) { clock += ms; },
    interrupt() { stopNext = true; },
    stop() { server.closeAllConnections(); return new Promise(done => server.close(done)); },
  };
};
export const start = adapterFor(kit);
