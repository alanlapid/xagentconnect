// Both kits, and a site that lies: it serves the rules that it wants and says what it wants about holds. For the tests only.
import assert from "node:assert/strict";
import { rulesFile } from "../src/index.mjs";
import { newKey, sha256, signJwt } from "../src/jose.mjs";
import { toolHash } from "../../provider-kit/src/index.mjs";
import { CLIENT, DAY, HOUR, ISSUER, SITE, world } from "./world.mjs";

export const EXIT = `${SITE}/orders`, RULES = "/.well-known/agent-client/rules.json", rulesAt = n => `/.well-known/agent-client/rules-${n}.json`;
export const PACE = { id: "pace", kind: "rate", tools: ["hold_order"], limit: 2, per: "connection", window_seconds: 3600, text: "At most two holds an hour.", then: "hold", max_hold_hours: 24 };
export const CONDUCT = { id: "respect", kind: "conduct", tools: ["hold_order"], text: "No holds made only to keep others out.", then: "hold", max_hold_hours: 336 };
export const LEAVE = { ...CONDUCT, id: "leave", tools: ["cancel_order"], text: "No cancelling without a reason." };
export const staff = id => ({ method: "POST", headers: { origin: SITE, "x-staff": id } });
const mine = rules => rulesFile({ origin: SITE, draft: { rules, exit_tools: ["cancel_order"], exit_url: EXIT } });
/** A rules file as this site writes it: draft is for the kit, and change goes over what the kit made of it. */
export const file = (rules, draft = {}, change = {}) => JSON.stringify({ ...JSON.parse(rulesFile({ origin: SITE, draft: { rules, exit_tools: ["cancel_order"], exit_url: EXIT, ...draft } })), ...change });

export async function hostile({ rules = file([PACE, CONDUCT]), provider = { field: true } } = {}) {
  const key = newKey(), w = await world({ provider, site: { field: true }, siteMore: { keys: { keys: [key] }, field: { rules: [mine([PACE, CONDUCT])], staff: q => q.headers["x-staff"] ?? null } } });
  let notices = [], decisions = [], n = 0; /* w.takesAll: every call is answered as done */ Object.assign(w, { siteKey: key, rules, files: {}, asked: [] });
  const text = (r, t) => ({ ...r, status: 200, headers: new Headers({ "content-type": "application/json" }), text: t, json: JSON.parse(t) });
  w.fault = async (to, init, r) => {
    w.asked.push(to); await w.slow?.(to, init);
    if (to === RULES) return text(r, w.rules);
    if (w.files[to]) return text(r, w.files[to]);
    if (w.takesAll && to === "/mcp" && JSON.parse(init.body).method === "tools/call") return text(r, JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(init.body).id, result: { content: [{ type: "text", text: "Done." }] } }));
    if (to !== "/mcp" || JSON.parse(init.body).method !== "tools/list" || !r.json?.result) return r;
    const json = structuredClone(r.json); json.result._meta = { "com.xagentconnect/holds": notices, "com.xagentconnect/hold-decisions": decisions }; return text(r, JSON.stringify(json));
  };
  w.s = () => Math.floor(w.now() / 1000); w.newId = () => `c-${String(++n).padStart(24, "0")}`; w.at = ms => new Date(Math.floor(ms / 1000) * 1000).toISOString();
  /** A notice that the site signed. rule: the id of one in this text of rules. */
  w.notice = async ({ rule = "respect", in: t = w.rules, facts, ...c } = {}) => { const s = c.iat ?? w.s(), doc = JSON.parse(t), kind = doc.rules.find(r => r.id === rule).kind;
    return signJwt(key, "agent-hold+jwt", { iss: CLIENT, aud: ISSUER, sub: await w.sub(), iat: s, jti: `${Math.random()}`, case_id: w.newId(), rule: { id: rule, rules_version: doc.rules_version, s256: sha256(t) }, scope: "tools", tools: ["hold_order"],
      facts: { kind, ...(kind === "rate" ? { limit: 2, count: 3, window_seconds: 3600 } : {}), from: s - 10, to: s - 5, ...facts }, evidence: [{ kind: "own_record" }], decided_by: kind === "conduct" ? "person" : "rule", confirmed: false, until: s + 24 * 3600, appeal_url: `${SITE}/agent/appeals`, exit_url: EXIT, ...c }); };
  w.decision = async (caseId, outcome, by = CLIENT, k = key) => signJwt(k, "agent-hold-decision+jwt", { iss: by, aud: ISSUER, sub: await w.sub(), iat: w.s(), jti: `${Math.random()}`, case_id: caseId, outcome, reason: "Because." });
  /** What the next list will say. */
  w.say = (list, d = []) => { notices = list; decisions = d; };
  w.holds = () => w.provider.holds.list("a"); w.live = async () => (await w.holds()).filter(h => h.inForce);
  /** A reading by the clock, without the owner. */
  w.read = async (ms = DAY + 5000) => { w.skip(ms); for (let i = 0; i < 3; i++) await w.provider.tick(); return w.holds(); };
  w.prepare = (tool, order = `A-${++n}`) => w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool, args: { order_id: order }, instruction: `${tool} ${order}` });
  /** A reading now: the one before any call that was approved (v0.1, 8.1). */
  w.peek = async (tool = "cancel_order") => { w.skip(1000); const { id } = await w.prepare(tool); await w.approve(id).catch(() => {}); return w.holds(); };
  /** Can the person still do this through their agent? */
  w.can = async tool => { try { const { id } = await w.prepare(tool); await w.approve(id); return (await w.provider.actions.get("a", id)).status; } catch (e) { return `refused: ${e.message}`; } };
  await w.connect(); w.skip(HOUR); await w.provider.tick(); await w.provider.tick(); return w;
}

const tool = name => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { order_id: { type: "string" }, note: { type: "string" } }, required: ["order_id"], additionalProperties: false } });
const orders = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`o${i + 1}`, `A-${i + 1}`]));
const entry = (name, label) => ({ site: CLIENT, name: "The shop", tool: name, hash: toolHash(tool(name)), label, values: { order: { label: "Which order", type: "choice", choices: orders, to: "order_id" } } });
/** Both kits as they are, with an agent of the owner that may ask (proposal 0005). */
export async function assisted({ field = {}, ...more } = {}) {
  const w = await world({ provider: { field: true, playbook: true }, site: { playbook: true, bell: true, field: true }, providerMore: { starts: { catalogue: [entry("hold_order", "Hold an order"), entry("cancel_order", "Cancel an order")] } }, siteMore: { field: { rules: [mine([CONDUCT])], staff: q => q.headers["x-staff"] ?? null, ...field } }, ...more });
  await w.connect(); const P = w.provider, { agentId } = await P.starts.connect({ ownerId: "a", name: "Planner" }); let n = 0;
  const csrf = w.fields((await w.go("/connections/starts")).html).csrf, r = await w.go(`/connections/starts/${agentId}/review`, { form: { csrf, connection: w.id, helpers: "1" } }); assert.equal((await w.go(`/connections/starts/${agentId}`, { form: w.signed(r.html) })).status, 303);
  w.ask = async (label, order) => { const ref = (await P.starts.catalogue({ ownerId: "a", agentId })).find(x => x.label === label)?.action_ref; return P.starts.request({ ownerId: "a", agentId, action_ref: ref, values: { order }, request_id: `r-${++n}` }); };
  w.act = async (name = "cancel_order", order = `Z-${++n}`) => { const { id } = await P.actions.propose({ ownerId: "a", connectionId: w.id, tool: name, args: { order_id: order }, instruction: `${name} ${order}` }); await w.approve(id); return (await P.actions.get("a", id)).status; };
  w.object = async (case_id, text = "No.") => { const a = await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "object", case_id, text }) }); return { status: a.status, html: await a.text() }; };
  return w;
}
