// A provider with one person. It holds mandates for their machines. For this machine only.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createKeyRing, createMemoryStore, createProvider, definitionHash } from "xagentconnect-provider-kit";
// The account of this example, with its passkey pages. A real provider already has accounts, and gives its own `agents` and `auth`.
import { createAccount } from "./node_modules/xagentconnect-provider-kit/standalone/account.mjs";

const ISSUER = "https://provider.test", HERE = "http://localhost:4000", HANDLE = "you@provider.test", store = createMemoryStore();
const account = createAccount({ store, origin: HERE, rpId: "localhost", name: "Your provider", handle: HANDLE, secure: false, layout: (title, body) => provider.layout(title, body), asset: "/connections/passkey.js" });

/** What somebody of yours read, exactly as the site serves it in tools/list. One other character, and nobody can delegate it. */
const READ = {
  name: "reserve_charger", description: "Reserves a charger, free of charge.",
  inputSchema: { type: "object", properties: { station: { type: "string", enum: ["north", "south"] }, minutes: { type: "integer", minimum: 5, maximum: 120 } }, required: ["station", "minutes"], additionalProperties: false },
  _meta: { "com.xagentconnect/mandate": { undo: "cancel_charger" } },
};

const provider = createProvider({
  issuer: ISSUER, name: "Your provider", store,
  keys: createKeyRing(JSON.parse(readFileSync("provider-keys.json", "utf8"))),
  pairwiseSecret: randomBytes(48).toString("base64url"),  // a real provider keeps this one: it makes the names that sites see
  agents: account.agents, auth: account.auth,
  registrableDomain: host => host.split(".").slice(-2).join("."),  // for this machine only. A real provider needs the Public Suffix List
  development: true, local: { browserOrigin: HERE, origins: { "https://chargers.example": "http://localhost:3000" } },

  // Mandates, and the drafts that they need.
  experimental: { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true },
  mandates: { tools: [{
    site: "https://chargers.example/.well-known/agent-client/client.json", tool: READ.name, hash: definitionHash(READ),
    label: "Reserve a charger",
    review: { money: false, personalData: false, irreversible: false, access: false, confirmation: false },  // your answers, after reading it
    values: { station: { one_of: ["north", "south"] }, minutes: { integer_between: [15, 60] } },             // the widest that an owner may choose
  }] },
});

/** The pages of the account: signing up and signing in. */
async function pages(req, res) {
  const body = []; for await (const c of req) body.push(c);
  const request = new Request(ISSUER + req.url, { method: req.method, headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]) });
  const answer = await account.fetch(request, async () => new URLSearchParams(Buffer.concat(body).toString()), { ip: req.socket.remoteAddress }) ?? new Response(null, { status: 404 });
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
}
http.createServer((req, res) => provider.node(req, res, () => pages(req, res))).listen(4000, "127.0.0.1", async () =>
  console.log(`1. Open ${HERE}/account/setup and type this code: ${await account.setupCode()}\n2. Your machines: ${HERE}/connections/mandates`));
provider.start();
