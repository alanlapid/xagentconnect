// A provider with a few people, built on the provider kit, with both modules of version 0.3. The people, their passkeys and
// the way of signing in are kept as short as possible: they are what a product already has.
import http from "node:http";
import { createKeyRing, createMemoryStore, createProvider, definitionHash } from "../../provider-kit/src/index.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { random } from "../../provider-kit/src/jose.mjs";
import { ACTIONS, CLIENT, served } from "./charger.mjs";

export const ISSUER = "https://provider.example";
const RESERVE = served(ACTIONS[0]);
/** What somebody of this provider read and classified. Without this record nothing can be put in a mandate (0016, 5). */
export const REVIEWED = { site: CLIENT, tool: RESERVE.name, hash: definitionHash(RESERVE), label: "Reserve a charger", review: { money: false, personalData: false, irreversible: false, access: false, confirmation: false },
  values: { station: { one_of: ["MAD-014", "MAD-022"] }, minutes: { integer_between: [15, 60] }, start: { time_within_seconds: 86_400 } } };
/** The same for what another person may approve (0014, 6). What is not here is never offered. */
const KINDS = { reserve_charger: "ordinary", cancel_charger: "ordinary", list_reservations: "sensitive" };

/** people: { id: { handle, passkeys: [{ id, publicKey }] } }. sites: { origin on the wire: where it is on this machine }. */
export async function startProvider({ port = 0, people, sites, now = Date.now, store = createMemoryStore({ now }), keys = createKeyRing({ keys: [newKey()], endorsements: [] }, { now }), onError, wrap = x => x, ...more }) {
  const agents = Object.entries(people).map(([id, p]) => ({ id: `agent-${id}`, ownerId: id, handle: p.handle, discoverable: true })), sessions = new Map(), events = [];
  let listener; const server = http.createServer((req, res) => listener(req, res)); await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const provider = createProvider({ issuer: ISSUER, name: "Example Agents", store, keys, now, pairwiseSecret: random(48), development: true, local: { browserOrigin, origins: sites }, onError,
    registrableDomain: host => host.split(".").slice(-2).join("."), // for this machine only: a real provider needs the Public Suffix List
    agents: { byHandle: async h => agents.find(a => a.handle === h) ?? null, byId: async id => agents.find(a => a.id === id) ?? null, ofOwner: async o => agents.filter(a => a.ownerId === o) },
    auth: { owner: async r => { const s = /(?:^|; )session=([\w-]+)/.exec(r.headers.get("cookie") ?? "")?.[1], id = sessions.get(s); return id ? { id, session: s } : null; }, signInUrl: () => "/enter", passkeys: async id => people[id]?.passkeys ?? [], recovering: async id => !!people[id]?.recovering },
    experimental: { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true },
    mandates: { tools: [REVIEWED] }, delegates: { review: ({ clientId, tool }) => clientId === CLIENT ? KINDS[tool.name] ?? "never" : "never" }, onEvent: e => { events.push(e); }, ...more });
  listener = wrap(async (req, res) => {
    // A real provider asks for the passkey here. In this demo the address says who comes in.
    const as = new URL(req.url, ISSUER).searchParams.get("as");
    if (req.url.startsWith("/enter") && people[as]) { const s = random(); sessions.set(s, as); return res.writeHead(200, { "set-cookie": `session=${s}; HttpOnly; SameSite=Lax; Path=/` }).end("Signed in."); }
    provider.node(req, res, () => { res.writeHead(404); res.end(); });
  });
  const stop = provider.start({ every: 100 });
  return { provider, browserOrigin, keys, store, events, close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
