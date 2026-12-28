// A site with this kit that speaks 0.3, over HTTP, and everybody who signs something for it: the provider, the owner with a
// passkey, a delegate with another, and the holder of a mandate. For the tests of proposals 0014 and 0016 only.
import http from "node:http";
import { createHash, createPrivateKey, randomBytes, sign } from "node:crypto";
import { createMemoryStore, createSiteKit, rulesFile } from "../src/index.mjs";
import { createConnections } from "../src/connections.mjs";
import { canonical } from "../src/i-json.mjs";
import { decodeJwt, newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { MANDATE } from "../src/mandate.mjs";
import { DELEGATION } from "../src/delegation.mjs";

export const ISSUER = "https://provider.example", ORIGIN = "https://charge.example", CLIENT = `${ORIGIN}/.well-known/agent-client/client.json`, START = 1_798_794_000, DAY = 86400, HOUR = 3600;
export const nonce = () => randomBytes(18).toString("base64url"), b64 = v => Buffer.from(v).toString("base64url"), sha = (...p) => { const h = createHash("sha256"); for (const x of p) h.update(x); return h.digest(); };
export const point = ({ kty, crv, x, y }) => ({ kty, crv, x, y }), json = canonical;
export const PREFIX = { approval: "xac-approval-v1", mandate: "xac-mandate-v1", resume: "xac-mandate-resume-v1", use: "xac-mandate-use-v1", delegation: "xac-delegation-v1", delegated: "xac-delegated-approval-v1" };
/** An assertion over this text, with the prefix of a kind of object. */
export function assertion(key, prefix, bytes, { flags = 5, origin = ISSUER, rp = new URL(ISSUER).hostname } = {}) {
  const auth = Buffer.concat([sha(rp), Buffer.from([flags, 0, 0, 0, 0])]), client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64(sha(`${prefix}\0`, bytes)), origin, crossOrigin: false }));
  return { statement: b64(bytes), authenticatorData: b64(auth), clientDataJSON: b64(client), signature: b64(sign("sha256", Buffer.concat([auth, sha(client)]), createPrivateKey({ key, format: "jwk" }))) };
}
export const holderSigns = (key, bytes, { prefix = PREFIX.use, der } = {}) => b64(sign("sha256", Buffer.concat([Buffer.from(prefix ? `${prefix}\0` : ""), Buffer.from(bytes)]), { key: createPrivateKey({ key, format: "jwk" }), ...(der ? {} : { dsaEncoding: "ieee-p1363" }) }));

const S = properties => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
export const TOOLS = () => [
  { name: "reserve_charger", description: "Reserves a charger, free of charge.", inputSchema: S({ station: { type: "string", maxLength: 20 }, minutes: { type: "integer", minimum: 5, maximum: 120 } }), mandate: { undo: "cancel_charger" } },
  { name: "cancel_charger", description: "Cancels a reservation.", inputSchema: S({ reservation: { type: "string", maxLength: 40 } }) },
  { name: "pay_bill", description: "Pays a bill.", inputSchema: S({ bill: { type: "string" } }), personOnly: true }];

/**
 * tools: actions without run. run(args, context). rules: those of the rules file; exits: its exit_tools. experimental: more or other
 * switches. more: other options of the kit. connection: members that the connection has. provider, site: public keys that they also publish.
 */
export async function site03({ mandates = true, delegates = true, tools = TOOLS(), run, rules = [], exits = ["cancel_charger"], experimental = {}, more = {}, connection = {}, origin = ORIGIN, provider = [], retired = [], start = START, store = s => s, inner, keys = { keys: [newKey()] }, pk = newKey(), owner = newKey(), connect = true } = {}) {
  const w = { t: start, runs: [], errors: [], made: [], keys, pk, owner, origin, client: `${origin}/.well-known/agent-client/client.json` }, now = () => w.t * 1000; w.now = now; w.skip = s => { w.t += s; };
  w.inner = inner ?? createMemoryStore({ now }); w.store = { ...store(w.inner), durable: true };
  const field = { rules: [rulesFile({ origin, draft: { exit_tools: exits, exit_url: `${origin}/account`, rules }, now: now() })], staff: () => null, ...more.field };
  w.options = { origin, name: "Charge", keys, store: w.store, account: q => q.headers["x-account"] ?? null, now, onError: (e, where) => w.errors.push(`${where}: ${e.message}`), onEnded: () => {}, retiredKeys: retired.map(key => ({ key, from: 1_700_000_000, until: 1_790_000_000 })),
    ...(mandates ? { onMandate: x => { w.made.push(x); } } : {}), ...(delegates ? { onDelegation: x => { w.made.push(x); } } : {}),
    actions: tools.map(t => ({ ...t, run: async (args, context) => { w.runs.push([t.name, args, context]); const out = await run?.(args, context, w); if (out === undefined) context.ran({ arguments: args, recipients: [] }); return out ?? "Reserved."; } })),
    fetch: async url => { const u = new URL(url), out = u.pathname.endsWith("openid-configuration") ? { issuer: ISSUER, jwks_uri: `${ISSUER}/jwks` } : { keys: [publicPart(pk), ...provider] }; w.asked = (w.asked ?? 0) + 1; if (w.down) throw new Error("out of reach"); return { status: 200, headers: new Headers({ "content-type": "application/json" }), json: out }; },
    ...more, experimental: { approvalProofs: "required", receipts: true, revocationNotices: true, field: true, mandates, delegates, ...experimental }, field };
  if (w.options.experimental.field === false) delete w.options.field;
  w.kit = createSiteKit(w.options);
  const servers = []; w.serve = async kit => { const s = http.createServer((q, a) => kit.node(q, a, () => { a.writeHead(404); a.end(); })); await new Promise(ok => s.listen(0, "127.0.0.1", ok)); servers.push(s); return `http://127.0.0.1:${s.address().port}`; };
  w.at = await w.serve(w.kit); w.close = () => { for (const s of servers) { s.closeAllConnections(); s.close(); } };
  w.held = { iss: ISSUER, sub: "pairwise-1", ref: "c_one", account: "ann", handle: "ann@provider.example", grant: "g1", version: "0.3", inbox: `${ISSUER}/a2a`, tenant: "", endpoints: { token: `${ISSUER}/token`, revocation: `${ISSUER}/revoke`, authorization: `${ISSUER}/a`, jwks: `${ISSUER}/jwks` }, refresh: "r", access: "a",
    scopes: ["openid", "agent:inbox", "agent:act"], pinned: [publicPart(pk), ...provider], approvalKey: { type: "webauthn-1", rp_id: "provider.example", origin: ISSUER, credential_id: "AAAA", jwk: point(owner) }, connectedAt: now(), refreshedAt: now(), maintainAt: now() + 7 * DAY * 1000, ...connection };
  w.link = v => createConnections({ store: w.store, now }).link(v); if (connect) await w.link(w.held);

  const send = async (at, path, body, headers) => { const r = await fetch(at + path, { method: "POST", redirect: "manual", headers, body }), text = await r.text(); let value; try { value = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json: value }; };
  /** An event of the provider. Answers { status, text, json }. */
  w.event = (kind, value, change = {}, { key = pk } = {}) => send(w.at, "/agent/events", signJwt(key, "secevent+jwt", { iss: ISSUER, aud: w.client, sub: w.held.sub, iat: w.t, jti: nonce(), events: { [kind]: value }, ...change }), { "content-type": "application/secevent+jwt" });
  /** A call of the provider. */
  w.rpc = async (method, params, { typ = "agent-call+jwt", claims = {}, at = w.at, key = pk } = {}) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, ...params._meta } } });
    const r = await send(at, "/mcp", body, { "content-type": "application/json", "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}),
      authorization: `Bearer ${signJwt(key, typ, { iss: ISSUER, aud: w.client, sub: w.held.sub, iat: w.t, exp: w.t + 60, jti: nonce(), htm: "POST", htu: `${w.origin}/mcp`, body_sha256: sha256(body), ...claims })}` });
    return { ...r, answer: answerOf(r), receipt: receiptOf(r) };
  };
  w.form = (path, fields, account = "ann", headers = {}) => send(w.at, path, new URLSearchParams(fields).toString(), { origin: w.origin, "content-type": "application/x-www-form-urlencoded", ...(account ? { "x-account": account } : {}), ...headers });
  w.tools = async () => (await w.rpc("tools/list", {})).json.result.tools;

  // --- mandates ---
  w.mandate = async ({ holder = newKey(), kind = "machine", uses = {}, args = { station: { one_of: ["MAD-014", "MAD-022"] }, minutes: { integer_between: [15, 60] } }, by = w.owner, prefix = PREFIX.mandate, change = {}, sign: signing } = {}) => {
    const tool = (await w.tools()).find(t => t.name === "reserve_charger"), m = { type: "urn:agent-handle:mandate:1", iss: ISSUER, aud: w.client, sub: w.held.sub, connection: w.held.ref, responsible: { kind: "person" }, signer: { role: "self" }, holder: { kind, id: nonce(), proof: "es256-1", cnf: { jwk: point(holder) } },
      actions: [{ tool, arguments: args }], limits: { max_uses: 1, window_seconds: DAY, total: 90, ...uses }, summary: "A machine may reserve a charger.", iat: w.t, exp: w.t + 60 * DAY, nonce: nonce(), ...change };
    const bytes = json(m); return { m, id: sha256(bytes), holder, seq: 0, parts: assertion(by, prefix, bytes, signing), kind: MANDATE };
  };
  w.tell = (x, change) => w.event(x.kind.created, { connection: w.held.ref, [x.kind.statement]: x.parts }, change);
  w.told = async o => { const x = await w.mandate(o), r = await w.tell(x); if (r.status !== 202) throw new Error(`not taken: ${r.status} ${w.errors.join("; ")}`); return x; };
  /** One use, signed. Send it again with w.send(u). */
  w.sign = (x, { args = { station: "MAD-014", minutes: 45 }, change = {}, by = x.holder, signing } = {}) => { const u = { type: "urn:agent-handle:mandate-use:1", mandate: x.id, aud: w.client, use_id: nonce(), seq: ++x.seq, tool: "reserve_charger", arguments: args, iat: w.t, exp: w.t + 300, ...change }, bytes = json(u);
    return { typ: MANDATE.typ, id: u.use_id, name: u.tool, args: u.arguments, hash: sha256(bytes), member: { [MANDATE.member]: { type: "mandate-1", mandate: x.parts, use: { statement: b64(bytes), signature: holderSigns(by, bytes, signing) } } } }; };
  // --- delegations ---
  w.delegation = async ({ delegate = newKey(), names = ["reserve_charger"], change = {}, cnf = {}, by = w.owner, prefix = PREFIX.delegation, sign: signing } = {}) => {
    const all = await w.tools(), d = { type: "urn:agent-handle:delegation:1", iss: ISSUER, aud: w.client, sub: w.held.sub, connection: w.held.ref, delegate: { id: nonce(), cnf: { type: "webauthn-1", rp_id: "provider.example", origin: ISSUER, credential_id: "BBBB", jwk: { ...point(delegate), alg: "ES256" }, ...cnf } },
      actions: names.map(n => ({ tool: all.find(t => t.name === n), sensitive_allowed: true })), summary: "Another person may do this.", iat: w.t, exp: w.t + 60 * DAY, nonce: nonce(), ...change };
    const bytes = json(d); return { d, id: sha256(bytes), delegate, parts: assertion(by, prefix, bytes, signing), kind: DELEGATION };
  };
  w.named = async o => { const x = await w.delegation(o), r = await w.tell(x); if (r.status !== 202) throw new Error(`not taken: ${r.status} ${w.errors.join("; ")}`); return x; };
  w.approve = (x, { name = "reserve_charger", args = { station: "MAD-014", minutes: 45 }, change = {}, by = x.delegate, prefix = PREFIX.delegated } = {}) => { const tool = x.d.actions.find(a => a.tool.name === name)?.tool, a = { type: "urn:agent-handle:delegated-approval:1", iss: ISSUER, aud: w.client, sub: w.held.sub, approval_id: nonce(), delegation: x.id, tool, arguments: args, iat: w.t, exp: w.t + 900, nonce: nonce(), ...change }, bytes = json(a);
    return { typ: DELEGATION.typ, id: a.approval_id, name, args, act: { sub: x.d.delegate.id }, hash: sha256(bytes), member: { [DELEGATION.member]: { type: "delegation-1", delegation: x.parts, approval: assertion(by, prefix, bytes) } } }; };
  /** What the owner approves with the passkey, as in 0001. */
  w.own = async ({ name = "reserve_charger", args = { station: "MAD-014", minutes: 45 }, by = w.owner, prefix = PREFIX.approval, id = nonce() } = {}) => { const tool = (await w.tools()).find(t => t.name === name), bytes = json({ type: "urn:agent-handle:approval:1", iss: ISSUER, aud: w.client, sub: w.held.sub, approval_id: id, tool, arguments: args, iat: w.t, exp: w.t + 900, nonce: nonce() });
    return { typ: "agent-call+jwt", id, name, args, member: { "com.xagentconnect/approval-proof": { type: "webauthn-1", ...assertion(by, prefix, bytes) } } }; };
  w.send = (c, { typ = c.typ, id = c.id, act = c.act, args = c.args, meta = {}, ...o } = {}) => w.rpc("tools/call", { name: c.name, arguments: args, _meta: { ...c.member, "com.xagentconnect/receipt-request": "execution-1", "com.xagentconnect/nonce": nonce(), ...meta } }, { typ, claims: { approval_id: id, ...(act === undefined ? {} : { act }) }, ...o });
  w.end = (x, approvals = [], event = {}, change) => w.event(x.kind.ended, { connection: w.held.ref, [x.kind.statement]: x.id, exp: (x.m ?? x.d).exp, notice_id: "n-1", approvals, ...event }, change);
  w.record = async (x, kind = x.kind.kind) => (await w.inner.get(kind, sha256(JSON.stringify([w.gid, x.id]))))?.value; w.gid = sha256(JSON.stringify([ISSUER, w.held.sub, w.held.ref]));
  w.units = async x => (await w.record(x)).calls.filter(c => c.unit).length;
  return w;
}
export const claimsOf = r => decodeJwt(r.text).claims;
function receiptOf(r) { const jws = r.json?.result?._meta?.["com.xagentconnect/receipt"]; return jws && decodeJwt(jws).claims; }
/** "runs", the word of a refusal, the reason of an error or its status. */
export function answerOf(r) {
  const x = r.json?.result, m = x?._meta ?? {}; if (r.status === 409) return r.json.error.data.reason; if (r.status !== 200) return String(r.status);
  return m[MANDATE.refused] ?? m[DELEGATION.refused] ?? (m["com.xagentconnect/hold"] ? "hold" : x.isError ? "error" : "runs");
}
