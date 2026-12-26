#!/usr/bin/env node
// Everything together on this machine: the kit's development provider with its local API, the pretend shop of ../demo, a
// stand-in for another person's agent, and the orchestrator. node examples/multi-agent/run.mjs. See README.md.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startDev } from "../../provider-kit/dev/server.mjs";
import { createSite, SITE } from "../demo/site.mjs";
import { createTransport } from "../demo/transport.mjs";
import { createCourier } from "./contact.mjs";
import { createOrchestrator } from "./orchestrator.mjs";

const listen = (server, port) => new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", () => done(server.address().port)));

/** Where your isolated model goes: it sees the owner's words and the actions of that one site, and has no tools or memory. */
export const choose = ({ instruction, untrustedTools }) => {
  const order = /\b[A-Z]-\d+\b/.exec(instruction)?.[0], tool = untrustedTools.find(t => instruction.toLowerCase().includes(t.name.split("_")[0]))?.name;
  return order && tool ? { tool, args: { order_id: order } } : {};
};

/** A stand-in for Ana's agent, with the messages of A2A that contact.mjs uses. `approve` plays Ana. */
async function anasAgent(port) {
  const tasks = new Map(); let base;
  const server = http.createServer(async (req, res) => {
    const say = v => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.url === "/agent-card.json") return say({ name: "Ana", supportedInterfaces: [{ url: `${base}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }] });
    let text = ""; for await (const c of req) text += c; const { id, method, params } = JSON.parse(text);
    const view = t => ({ id: t.id, status: { state: "TASK_STATE_WORKING" }, ...(t.reply ? { artifacts: [{ artifactId: "reply-1", parts: [{ text: t.reply }] }] } : {}) });
    if (method === "SendMessage") { const t = { id: `task-${tasks.size + 1}`, text: params.message.parts[0].text }; tasks.set(t.id, t); return say({ jsonrpc: "2.0", id, result: { task: view(t) } }); }
    return say({ jsonrpc: "2.0", id, ...(tasks.has(params.id) ? { result: view(tasks.get(params.id)) } : { error: { code: -32001, message: "Task not found" } }) });
  });
  base = `http://127.0.0.1:${await listen(server, port)}`;
  return { server, card: `${base}/agent-card.json`, received: () => [...tasks.values()].map(t => t.text), approve: (id, reply) => { tasks.get(id).reply = reply; } };
}

export async function startAll({ port = 4000, shopPort = 4102, apiPort = 4001, eventsPort = 4002, anaPort = 4003, file, log = console.log } = {}) {
  const transport = createTransport(), shop = createSite({ transport }), token = randomBytes(24).toString("base64url"), ana = await anasAgent(anaPort), sent = [];
  let events; const shopAt = await listen(shop.server, shopPort);
  // The same two things that server.mjs gets from XAC_NOTIFY_URL and XAC_PROPOSE_URL.
  const notify = async event => { const r = await fetch(events, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(event) }); if (!r.ok) throw new Error(`the orchestrator answered ${r.status}`); };
  const dev = await startDev({ port, shopPort: shopAt, handles: ["sales@provider.test"], localApi: true, adapter: { notify, propose: choose }, onError: e => log(`provider: ${e.message}`) });
  transport.add("https://provider.test", dev.server.address().port, "localhost"); transport.add(SITE, shopAt, "localhost"); shop.setBrowserOrigin(`http://localhost:${shopAt}`);
  const apiServer = http.createServer(dev.api.node), api = `http://127.0.0.1:${await listen(apiServer, apiPort)}`;

  // One key for each agent, as narrow as its work. server.mjs makes them with: key add orders --may prepare ...
  const add = k => dev.api.keys.add({ ownerId: "owner", sites: { shop: "shop.test" }, ...k });
  const keys = { orders: await add({ name: "orders", may: ["prepare"], agents: ["you@provider.test"], tools: ["hold_order"] }), replies: await add({ name: "replies", may: ["draft"] }) };

  const courier = createCourier();
  const orchestrator = createOrchestrator({ api, keys, file, log, done: async ({ id }) => {
    // The words are yours or your user's, never something a site answered: your agents did not get that.
    sent.push(await courier.send(ana.card, courier.message({ user: "the demo user", text: "The order you asked about is on hold. Does that suit you?" })));
    log(`courier: ${id} is done, so Ana's agent has a message. Her reply waits for her approval`);
  } });
  const server = await orchestrator.listen({ port: eventsPort, token }); events = `http://127.0.0.1:${server.address().port}`;
  const timer = setInterval(() => orchestrator.sweep().catch(e => log(e.message)), 30_000); timer.unref();
  return { dev, api, keys, ana, courier, sent, orchestrator, shopUrl: `http://localhost:${shopAt}`, async close() { clearInterval(timer); await dev.close(); for (const s of [server, apiServer, shop.server, ana.server]) { s.closeAllConnections(); s.close(); } } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { dev, shopUrl } = await startAll();
  console.log(`On this machine only. No real AI, shop or person. Ctrl+C to stop.

1. Open ${dev.browserOrigin}/account/setup and type this code:  ${dev.code}
2. Open ${shopUrl}, connect as you@provider.test and approve with your passkey
3. Open ${dev.browserOrigin}/ask and write:  Hold order A-101, please
4. The agent "orders" prepares it. Approve it at ${dev.browserOrigin}/connections/
   The orchestrator wakes up and "courier" writes to Ana's agent. What your agents do shows here:
`);
}
