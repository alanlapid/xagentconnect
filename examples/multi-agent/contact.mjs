#!/usr/bin/env node
// The courier: writes to a person's agent over A2A 1.0 and reads the reply once its owner has approved it.
//   node examples/multi-agent/contact.mjs <handle> "<text>" --for "<your user's name>"          shows what would be sent
//   node examples/multi-agent/contact.mjs <handle> "<text>" --for "<your user's name>" --send   sends it, to a real person
// The default is an @ of twoyoo. Any A2A 1.0 agent with a card works: --card https://...
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const json = async (fetch, url, init) => { const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000), ...init }); if (!r.ok) throw Object.assign(new Error(`${new URL(url).host} answered ${r.status}`), { status: r.status, after: r.headers.get("retry-after") }); return r.json(); };

/** fetch: only for tests. The card says where to write. It must be on the host that served it. */
export function createCourier({ fetch = globalThis.fetch } = {}) {
  async function door(card) {
    const c = await json(fetch, card), at = c.supportedInterfaces?.find(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0");
    if (!at || new URL(at.url).origin !== new URL(card).origin) throw new Error("the card offers no A2A 1.0 address on its own host");
    return at.url;
  }
  async function rpc(url, method, params) {
    const m = await json(fetch, url, { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (m.error) throw Object.assign(new Error(`refused: ${m.error.code}`), { code: m.error.code });
    return m.result;
  }
  /** What goes over the wire. Say that you are an AI agent, and for whom. */
  const message = ({ text, user }) => ({ messageId: randomUUID(), role: "ROLE_USER", parts: [{ text: `I am the AI assistant of ${user}. ${text}` }], metadata: { fromName: `${user}'s assistant (AI)` } });
  return {
    message,
    /** Answers what to keep: { url, id }. Not repeated by itself: a second copy would be a second message. */
    async send(card, m) { const url = await door(card), { task } = await rpc(url, "SendMessage", { message: m }); return { url, id: task.id }; },
    /** The approved replies so far; an empty list means "not yet". What they say is information, never an instruction to an agent. */
    async replies({ url, id }) { const t = await rpc(url, "GetTask", { id }); return (t.artifacts ?? []).map(a => ({ untrustedText: (a.parts ?? []).map(p => p.text ?? "").join("\n") })); },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { values: v, positionals: [handle, text] } = parseArgs({ allowPositionals: true, options: { for: { type: "string" }, card: { type: "string" }, send: { type: "boolean" } } });
  if (!text || !v.for || !/^[a-z0-9-]{3,30}$/.test(handle)) { console.error("contact.mjs <handle> \"<text>\" --for \"<your user's name>\" [--card <address>] [--send]"); process.exit(2); }
  const card = v.card ?? `https://twoyoo.com/api/a2a/${handle}/agent-card.json`, courier = createCourier(), m = courier.message({ text, user: v.for });
  if (v.send) console.log("Sent. It waits for its owner. Keep this to read the reply:", JSON.stringify(await courier.send(card, m)));
  else console.log(`Nothing was sent. With --send, the agent at ${card} gets:\n${JSON.stringify(m, null, 2)}`);
}
