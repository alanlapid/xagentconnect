// For the tests of what a review found in a case and its file (proposal 0010, sections 7 to 8.2): two sides on paper, with
// real keys and no network, and both kits with an arbiter between them.
import assert from "node:assert/strict";
import { rulesFile } from "../src/index.mjs";
import { decodeJwt, newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { caseEnd } from "../src/field-rules.mjs";
import { readCase } from "../../provider-kit/src/case.mjs";
import { createArbiter } from "../../examples/fair-field/arbiter.mjs";
import { CLIENT, DAY, HOUR, ISSUER, SITE, world } from "./world.mjs";
import { CONDUCT, EXIT, file, PACE } from "./hostile.mjs";

export const ID = "https://arbiter.example", arb = newKey(), entry = { id: ID, name: "Chamber", url: `${ID}/shop`, interest: "None.", jwks: { keys: [publicPart(arb)] } };
export const claimsOf = jws => decodeJwt(jws).claims, bare = pieces => pieces.map(({ jws: _, ...p }) => p);
/** A decision of the arbiter about the case of this notice. */
export const ruling = (n, outcome, change = {}, key = arb, iat = Math.floor(Date.now() / 1000)) => signJwt(key, "agent-hold-decision+jwt", { iss: ID, aud: n.aud, sub: n.sub, iat, jti: `${Math.random()}`, case_id: n.case_id, outcome, reason: "Because.", decided_by: "person", until: caseEnd(n), ...change });

/** No network: a site and a provider with their keys, and the files that each one signs. site: the key of the notice and of the file of the site. */
export function paper({ rule = PACE, facts = {}, notice = {}, draft = { arbiter: entry }, change = {}, listed } = {}) {
  const site = newKey(), prov = newKey(), now = Date.now(), s = Math.floor(now / 1000), rules = file([rule], draft, { valid_from: new Date(now - 60 * DAY).toISOString(), ...change }), doc = JSON.parse(rules);
  const call = (id, iat = s - 100, more = {}, body = sha256(`body ${id}`), key = prov) => ({ kind: "call", id, s256: body, jws: signJwt(key, "agent-call+jwt", { iss: ISSUER, aud: CLIENT, sub: "p-1", iat, exp: iat + 60, jti: `${Math.random()}`, htm: "POST", htu: `${SITE}/mcp`, body_sha256: body, approval_id: id, ...more }) });
  const counted = ["rate", "repeat"].includes(rule.kind), n = { iss: CLIENT, aud: ISSUER, sub: "p-1", iat: s - 50, jti: "n-1", case_id: `c-${"a".repeat(24)}`, rule: { id: rule.id, rules_version: 1, s256: sha256(rules) }, scope: "tools", tools: rule.tools,
    facts: { kind: rule.kind, ...(counted ? { limit: rule.limit, count: rule.limit + 1, window_seconds: rule.window_seconds } : {}), from: s - 100, to: s - 100, ...facts }, evidence: [], decided_by: counted ? "rule" : "person", confirmed: false, until: s + 20 * 3600, appeal_url: doc.appeal_url, exit_url: doc.exit_url, ...notice };
  const say = (more = {}, key = site) => signJwt(key, "agent-hold+jwt", { ...n, ...more });
  const make = (key, iss) => (pieces, { claims = n, jws = say(), ...more } = {}) => signJwt(key, "agent-case-file+jwt", { iss, aud: ID, iat: s, exp: caseEnd(claims), jti: `${Math.random()}`, case_id: n.case_id, notice: jws, decisions: [], pieces, ...more });
  const pub = { field: { keys: [publicPart(listed ?? site)] }, provider: { keys: [publicPart(prov)] } };
  return { site, prov, s, now, rules, n, call, say, bySite: make(site, CLIENT), byProvider: make(prov, ISSUER), pub, read: (...f) => readCase(f, { id: ID, rules, ...pub, now }),
    /** The arbiter of the demo, with what each side publishes. clock: { ms }. slow: called before each answer. newest: a later rules file, or a function to it. keys: those of the site, asked for each time. gone: does this address answer 404? sent: what it brought to each side. */
    court: ({ clock = { ms: 0 }, slow = () => {}, newest = rules, keys = () => pub.field.keys, asked = [], gone = () => false, sent = [] } = {}) => createArbiter({ ...entry, sites: [CLIENT], key: arb, now: () => now + clock.ms, fetch: async (url, init = {}) => {
      asked.push(url); await slow(url); const u = new URL(url), ok = v => { const text = typeof v === "string" ? v : JSON.stringify(v); return { status: 200, headers: new Headers({ "content-type": "application/json" }), text, json: JSON.parse(text) }; };
      if (init.method === "POST") { sent.push({ url, jws: init.body }); return { status: 202, headers: new Headers(), text: "" }; } if (gone(url)) return { status: 404, headers: new Headers(), text: "" };
      return ok({ [CLIENT]: { client_id: CLIENT, client_name: "Shop", redirect_uris: [`${SITE}/agent/callback`], jwks_uri: `${SITE}/k`, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", scope: "openid", agent_rules_url: `${SITE}/.well-known/agent-client/rules.json` }, [`${SITE}/k`]: { keys: keys() }, [`${SITE}/.well-known/agent-client/rules.json`]: typeof newest === "function" ? newest() : newest, [`${SITE}/.well-known/agent-client/rules-1.json`]: rules,
        [`${ISSUER}/.well-known/openid-configuration`]: { issuer: ISSUER, jwks_uri: `${ISSUER}/jwks.json`, agent_decisions_url: `${ISSUER}/decisions` }, [`${ISSUER}/jwks.json`]: { keys: pub.provider.keys } }[u.href] ?? {}); } }) };
}

/** Both kits as they are. */
export async function trial({ provider = { field: true, messageProofs: true }, ring, fieldMore = {}, ...more } = {}) {
  const w = await world({ provider, site: { field: true, messageProofs: "sign" }, siteMore: { field: { rules: [rulesFile({ origin: SITE, draft: { rules: [PACE, CONDUCT], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: entry } })], staff: q => q.headers["x-staff"] ?? null, ...fieldMore } }, ...(ring ? { providerMore: { keys: ring } } : {}), ...more });
  w.act = async (tool = "hold_order", order_id = `order-nr-${Math.random().toString(36).slice(2, 8)}`) => { const { id } = await w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool, args: { order_id }, instruction: `${tool} for Ana Garcia` }); await w.approve(id); return (await w.provider.actions.get("a", id)).status; };
  w.object = async (id, text = "No, says Ana Garcia.") => { const r = await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "object", case_id: id, text, contact: "ana@home.example" }) }); return /<strong>([\w-]+)<\/strong>/.exec(await r.text())?.[1]; };
  w.held = async () => { for (let i = 0; i < 3; i++) { await w.act(); w.skip(1500); } const [h] = await w.provider.holds.list("a"); assert.equal(h.inForce, true); return h; };
  w.record = async id => (await w.siteStore.get("hold", id))?.value;
  await w.connect(); w.skip(HOUR); await w.provider.tick(); await w.provider.tick(); return w;
}
/** The person downloads the file of their side, with the passkey. */
export async function download(w, caseId, want = 200) {
  const v = (await w.store.list("hold", "a", 5))[0].value, path = `/connections/holds/${v.connection}.${caseId}/file`, page = await w.go(path); assert.equal(page.status, 200, page.html);
  const r = await w.go(path, { form: w.signed(page.html) }); assert.equal(r.status, want, r.html); return r.html;
}
export const toProvider = async (w, jws) => (await w.provider.fetch(new Request(`${ISSUER}/decisions`, { method: "POST", headers: { "content-type": "application/jwt" }, body: jws }), { ip: "192.0.2.7" })).status;
export const toSite = async (w, jws) => (await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { "content-type": "application/jwt" }, body: jws })).status;
