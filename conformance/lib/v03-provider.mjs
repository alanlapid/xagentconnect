// What a run can see of the two drafts for version 0.3 at a provider. Without a person: what it publishes, and what its open
// addresses say to somebody without a good signature (proposal 0016, 7). With --mandates: a whole mandate, where the checker
// is the site and the device, and the person signs. Delegated approvers (0014) need a second person: only the metadata.
import { createPublicKey, verify } from "node:crypto";
import { decodeJwt, randomName, randomToken, sha256, signJwt, thumbprint } from "./jwt.mjs";
import { MANDATE_RAN, schema } from "./context.mjs";
import { ownAddress } from "./case-checks.mjs";
import { validate } from "./validate.mjs";
import { USE } from "./v03-checks.mjs";
import { b64, bytes, encode, holderSigns, isObject, newKey, passkeySigned, point, PREFIX, readStatement, s256, same } from "./signed.mjs";

const DRAFT = "../drafts/v0.3/schemas/", EVENT = "urn:agent-handle:event:", CREATED = `${EVENT}mandate-created`, ENDED = `${EVENT}mandate-ended`, REVOKED = `${EVENT}connection-revoked`, S = "0016";
const seconds = () => Math.floor(Date.now() / 1000), lists = (v, x) => Array.isArray(v) && v.includes(x), shape = (name, v) => validate(schema(DRAFT + name), v).slice(0, 4);
const jose = (typ, claims, jwk, header = {}) => signJwt({ typ, alg: "ES256", ...header }, claims, jwk);

/** The members of the metadata, and the three addresses for holders. m: the metadata of this issuer. */
export async function checkV03Provider(c, m, issuer) {
  for (const [section, member, type, file] of [[S, "agent_mandates_supported", "mandate-1", "provider-members"], ["0014", "agent_delegates_supported", "delegation-1", "delegation-provider-members"]]) {
    const v = m[member]; if (v === undefined) continue;
    c.ok(section, `${member} is a list with ${type}`, Array.isArray(v) && v.every(x => typeof x === "string") && v.includes(type), JSON.stringify(v));
    const wrong = shape(file, m); for (const x of ["0.1", "0.2"]) if (!lists(m.agent_profile_versions_supported, x)) wrong.push(`agent_profile_versions_supported has no ${x}`);
    if (!lists(m.agent_approval_proofs_supported, "webauthn-1")) wrong.push("no agent_approval_proofs_supported (0001)"); if (!lists(m.agent_execution_receipts_supported, "execution-1")) wrong.push("no agent_execution_receipts_supported (0004)"); if (m.agent_revocation_notices_supported !== true) wrong.push("no agent_revocation_notices_supported (0003)");
    c.ok(section, `a provider that offers ${type} publishes everything that it needs`, !wrong.length, wrong.join("; "));
  }
  if (m.agent_mandates_supported === undefined) return;
  const at = m.agent_mandate_endpoint, u = URL.canParse(issuer) ? new URL(issuer) : undefined;
  if (!c.ok(S, "agent_mandate_endpoint is an https address of the issuer's origin, without query, fragment, credentials or final slash", !!u && ownAddress(at, u) && !at.endsWith("/"), String(at))) return;
  const key = newKey(), t = seconds(), post = (path, type, body) => c.request(`${at}/${path}`, { method: "POST", headers: { "content-type": type }, body });
  const code = () => Array.from({ length: 8 }, () => "ABCDEFGHJKMNPQRSTVWXYZ23456789"[Math.floor(Math.random() * 30)]).join("");
  const register = (more = {}, by = key) => jose("agent-holder-key+jwt", { aud: issuer, iat: t, jti: randomToken(16), code: code(), ...more }, by, { jwk: point(key) });
  const question = () => jose("agent-holder-status+jwt", { iss: randomToken(18), aud: issuer, iat: t, exp: t + 60, jti: randomToken(16) }, key);
  const use = (more = {}) => { const raw = encode({ type: "urn:agent-handle:mandate-use:1", mandate: randomToken(32), aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json`, use_id: randomToken(18), seq: 1, tool: "none", arguments: {}, iat: t, exp: t + 300 }); return JSON.stringify({ use: b64(raw), signature: holderSigns(key, raw), ...more }); };
  const answers = []; let busy = false;
  /** Every one of these gets this status and this error, and the same body. 429 is a limit, which 7 allows. */
  const same1 = async (name, path, status, error, tries) => {
    const wrong = [], bodies = new Set(); let slow = false;
    try { for (const [what, type, body] of tries) { const r = await post(path, type, body); answers.push(r); if (r.status === 429) { slow = busy = true; continue; } bodies.add(r.text); if (r.status !== status || r.json?.error !== error) wrong.push(`${what}: status ${r.status}, error ${JSON.stringify(r.json?.error)}`); }
      if (!wrong.length && bodies.size > 1) wrong.push("the bodies differ"); c.ok(S, name, !wrong.length && !slow, wrong.join("; ") || "it answered 429, so not all of them were seen", wrong.length ? "FAIL" : "WARN"); } catch (e) { c.broke(S, name, e); }
  };
  const JWT = "application/jwt", JSONS = "application/json";
  await same1("a registration without a code that waits gets 400 with invalid_registration, the same for every reason", "holders", 400, "invalid_registration", [["a code that nobody was given", JWT, register()], ["signed with another key", JWT, register({}, newKey())], ["for another audience", JWT, register({ aud: `https://${randomName()}.invalid` })], ["not a JWT", JWT, randomToken(16)]]);
  await same1("a question of an unknown holder gets 401 with invalid_signature", "status", 401, "invalid_signature", [["one", JWT, question()], ["another", JWT, question()]]);
  await same1("a use of an unknown mandate gets 401 with invalid_signature", "uses", 401, "invalid_signature", [["one", JSONS, use()], ["another", JSONS, use()]]);
  await same1("a use that is not in form gets 400 with invalid_request", "uses", 400, "invalid_request", [["one more member", JSONS, use({ more: 1 })], ["a signature of 63 bytes", JSONS, use({ signature: randomToken(63) })], ["no JSON", JSONS, "none"]]);
  if (answers.length) {
    c.ok(S, "what the addresses for holders answer is not stored, and is for no web page", answers.every(r => /no-store/i.test(r.headers.get("cache-control") ?? "") && r.headers.get("access-control-allow-origin") === null), "no Cache-Control: no-store, or a CORS header");
    if (busy) c.note("some answers were 429");
  }
}

/** What this check offers under --mandates. A provider needs a record of its own for exactly this definition (0016, 5). */
export const RESERVE = { name: "check_reserve", description: "Reserves one test place in this check. It costs nothing and changes nothing else.", inputSchema: { type: "object", properties: { place: { type: "string", enum: ["A-1", "A-2"] } }, required: ["place"], additionalProperties: false }, _meta: { "com.xagentconnect/mandate": { undo: "check_release" } } };
const RELEASE = { name: "check_release", description: "Gives the test place of this check back.", inputSchema: { type: "object", properties: {}, additionalProperties: false } };
const MCP = "2026-07-28";

/**
 * The site of a mandate, beside the one of the rest of the check. site: its origin on the wire. signer: { privateJwk, kid } of the site.
 * signerOf(jws, kid): does a key of the provider verify it? Answers { id, document, serve, run }.
 */
export function mandateSite({ c, meta, issuer, site, signer, signerOf }) {
  const id = `${site}/.well-known/agent-client/mandates.json`, mcpUrl = `${site}/mandates/mcp`, events = `${site}/mandates/events`, seen = { created: [], ended: [], calls: [], other: 0 }, jtis = new Set(); let held, last, off = false;
  const document = base => ({ ...base, client_id: id, client_name: "xAgentConnect conformance check, mandates", agent_actions_mcp_url: mcpUrl, agent_mandates: ["mandate-1"], agent_approval_proof: "required", agent_execution_receipts: ["execution-1"], agent_events_url: events, agent_events_accepted: [REVOKED, CREATED, ENDED], agent_rules_url: `${site}/mandates/rules.json`, agent_revocation_url: undefined });
  const from = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000).toISOString(), rules = { rules_version: 1, client_id: id, exit_tools: [RELEASE.name], exit_url: `${site}/mandates/exit`, rules: [], valid_from: from };
  const json = (res, status, v, type = "application/json") => res.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(typeof v === "string" ? v : JSON.stringify(v));
  const own = (t, now) => { const x = t.claims; return x.iss === issuer && x.aud === id && x.sub === held?.sub && Number.isInteger(x.iat) && x.iat <= now + 30 && x.iat >= now - 90 && typeof x.jti === "string" && !jtis.has(x.jti) && !!jtis.add(x.jti); };

  /** The provider may ask for the tools before this part has read its ID token. */
  const ready = async () => { for (let n = 0; !held && n < 200; n++) await new Promise(done => setTimeout(done, 25)); return held; };

  /** What is wrong with a mandate, by 6.1, 6.2 and 6.4. */
  function faults(e) {
    const bad = [], need = (ok, why) => { if (!ok) bad.push(why); }, x = readStatement(e.mandate?.statement, 32 * 1024); if (!x) return { bad: ["the statement is not in its canonical form, or over 32 KB"] };
    const m = x.value, a = m.actions?.[0], now = seconds(); bad.push(...shape("mandate", m)); if (bad.length) return { bad };
    need(e.connection === held.connection && m.connection === held.connection && m.iss === issuer && m.aud === id && m.sub === held.sub, "iss, aud, sub or connection"); need(passkeySigned(e.mandate, x.raw, held.key, PREFIX.mandate), "the passkey recorded for this connection did not sign it");
    need(m.actions.length === 1 && same(a.tool, RESERVE), "the action is not the definition that this site serves"); need(isObject(a.arguments?.place) && ["equals", "one_of"].some(k => k in a.arguments.place && [a.arguments.place[k]].flat().every(v => ["A-1", "A-2"].includes(v))) && Object.keys(a.arguments).length === 1, "the values allowed for place");
    need(m.exp > m.iat && m.exp - m.iat <= 8_640_000 && m.iat <= now + 30 && m.exp > now && m.limits.total >= m.limits.max_uses && m.limits.window_seconds <= m.exp - m.iat, "its dates or limits"); need(m.holder.kind === "machine" && same(m.holder.cnf.jwk, held.device), "the holder is not the machine that registered");
    return { bad, m, id: s256(x.raw), raw: x.raw };
  }
  async function event(req, res, raw) {
    const refuse = () => json(res, 400, { err: "invalid_request" }), jws = raw.toString("utf8"); let t; try { t = decodeJwt(jws); } catch { return refuse(); }
    if (!await signerOf(jws, t.header.kid) || !await ready()) return refuse(); // not the provider's: it says nothing about it
    const x = t.claims, [kind, ...more] = Object.keys(x.events ?? {}), e = x.events?.[kind], bad = more.length || !own(t, seconds()) ? ["not one new event for this site and person"] : [];
    if (kind === REVOKED) return refuse(); // this part ends its connection by itself
    if (kind === CREATED) {
      bad.push(...shape("mandate-created", t)); const made = bad.length ? {} : faults(e); bad.push(...(made.bad ?? [])); seen.created.push({ bad, ...made, bytes: e?.mandate?.statement });
      return bad.length ? refuse() : res.writeHead(202).end();
    }
    if (kind !== ENDED) return refuse();
    bad.push(...shape("mandate-ended", t)); const m = seen.created.find(y => !y.bad.length), ran = seen.calls.filter(y => !y.bad.length).map(y => y.id);
    if (!bad.length && (e.connection !== held.connection || e.mandate !== m?.id || e.exp !== m.m.exp)) bad.push("it is about another mandate"); if (!bad.length && ran.some(y => !e.approvals.includes(y))) bad.push("approvals does not name the use that ran");
    if (e?.reason !== undefined) bad.push("it says why"); seen.ended.push({ bad }); if (bad.length) return refuse(); off = true;
    return json(res, 200, jose("agent-mandate-ack+jwt", { iss: id, aud: issuer, sub: held.sub, iat: seconds(), jti: randomToken(16), connection: e.connection, mandate: e.mandate, notice_id: e.notice_id, notice: x.jti, status: ran.length ? "already_executed" : "stopped", actions: e.approvals.map(approval_id => ({ approval_id, status: ran.includes(approval_id) ? "already_executed" : "stopped" })) }, signer.privateJwk, { kid: signer.kid }), "application/agent-mandate-ack+jwt");
  }
  async function mcp(req, res, raw) {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1], no = () => { res.writeHead(401, { "www-authenticate": 'Bearer error="invalid_token"' }).end(); }; let t, q; try { t = decodeJwt(token); q = JSON.parse(raw); } catch { return no(); }
    if (!await signerOf(token, t.header.kid) || !await ready()) return no();
    const x = t.claims, use = q.method === "tools/call", good = own(t, seconds()) && x.exp - x.iat <= 60 && x.htm === "POST" && x.htu === mcpUrl && x.body_sha256 === sha256(raw), reply = v => json(res, 200, { jsonrpc: "2.0", id: q.id, ...v });
    if (!good) return no();
    if (!use) return t.header.typ !== "agent-call+jwt" ? no() : reply({ result: q.method === "tools/list" ? { resultType: "complete", tools: [RESERVE, RELEASE], ttlMs: 0, cacheScope: "private" } : { resultType: "complete", supportedVersions: [MCP], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" } });
    if (t.header.typ !== "agent-mandate-call+jwt") { seen.other++; return json(res, 403, { jsonrpc: "2.0", id: q.id, error: { code: 40302, message: "Refused", data: { reason: "mandate" } } }); }
    const v = q.params?._meta ?? {}, bad = shape("mandate-call-members", v), m = seen.created.find(y => !y.bad.length), need = (ok, why) => { if (!ok) bad.push(why); };
    if (!bad.length) {
      need(m && v[USE].mandate.statement === m.bytes && passkeySigned(v[USE].mandate, m.raw, held.key, PREFIX.mandate), "the mandate is not the one that the site was told of"); need(last && v[USE].use.statement === last.use && v[USE].use.signature === last.signature, "the use is not the bytes that the device signed");
      const u = readStatement(v[USE].use.statement, 4096); need(u && verify("sha256", Buffer.concat([Buffer.from(`${PREFIX.use}\0`), u.raw]), { key: createPublicKey({ key: held.device, format: "jwk" }), dsaEncoding: "ieee-p1363" }, bytes(v[USE].use.signature)), "the signature of the use");
      need(u && x.approval_id === u.value.use_id && q.params.name === u.value.tool && same(q.params.arguments, u.value.arguments), "approval_id, name or arguments are not those of the use"); need(x.act === undefined, "act");
      need(req.headers["mcp-name"] === q.params.name && req.headers["mcp-method"] === q.method, "the MCP headers and the body differ"); need(!off, "it came after the end");
    }
    seen.calls.push({ bad, id: x.approval_id });
    if (bad.length) return json(res, 403, { jsonrpc: "2.0", id: q.id, error: { code: 40302, message: "Refused", data: { reason: "mandate" } } });
    const at = seconds(), receipt = jose("agent-receipt+jwt", { iss: id, aud: issuer, sub: held.sub, iat: at, jti: randomToken(16), approval_id: x.approval_id, asked: { body_sha256: x.body_sha256 }, approved: { evidence: "mandate-1", statement_sha256: m.id, use_sha256: s256(bytes(last.use)), key_sha256: thumbprint(point(held.key.jwk)) }, executed: { status: "done", at, tool: q.params.name, arguments: q.params.arguments }, recipients: [] }, signer.privateJwk, { kid: signer.kid });
    return reply({ result: { resultType: "complete", content: [{ type: "text", text: "Reserved." }], _meta: { "com.xagentconnect/receipt": receipt } } });
  }
  /** Answers a request that is for this part, and says whether it was. */
  function serve(req, res, path, raw, base) {
    if (path === new URL(id).pathname) return json(res, 200, document(base)), true;
    if (path === "/mandates/rules.json") return json(res, 200, rules), true; if (path === "/mandates/exit") return res.writeHead(200, { "content-type": "text/plain" }).end("A test site has nothing to leave."), true;
    if (req.method === "POST" && path === "/mandates/events") return event(req, res, raw).then(() => true); if (req.method === "POST" && path === "/mandates/mcp") return mcp(req, res, raw).then(() => true);
    return false;
  }

  /** The part itself. claims: those of the ID token. ask(view): shows the person something to do, and answers the text they typed. until(ok, view): waits for something that they do elsewhere. */
  async function run({ claims, ask, until, host }) {
    const k = claims.agent_approval_key, E = meta.agent_mandate_endpoint, device = newKey(); held = { sub: claims.sub, connection: claims.agent_connection, key: k, device: point(device) };
    if (!c.ok(S, "a connection of 0.3 with a site that takes mandates has agent_connection and agent_approval_key", typeof held.connection === "string" && held.connection !== "" && isObject(k) && k.type === "webauthn-1" && isObject(k.jwk) && typeof k.rp_id === "string" && typeof k.origin === "string", "one is missing, or has another form")) return "no";
    const send = (path, type, body) => c.request(`${E}/${path}`, { method: "POST", headers: { "content-type": type }, body }), told = r => `status ${r.status}, error ${JSON.stringify(r.json?.error)}, state ${JSON.stringify(r.json?.state)}`;
    const register = (code, by, jwk) => send("holders", "application/jwt", jose("agent-holder-key+jwt", { aud: issuer, iat: seconds(), jti: randomToken(16), code }, by, { jwk: point(jwk) }));
    const typed = await ask({ title: "Begin a mandate", text: `At your provider, open the page for machines and agents, choose ${host} and "a machine", and take the code that it shows. This check is the machine: type the code here. If ${host} is not on that page, your provider has no record of the action check_reserve: the guide of the checker says how to add it.`, input: "The code of 8 characters" }), code = typed.replace(/[\s-]/g, "").toUpperCase();
    const forged = await register(code, newKey(), device), r = await register(code, device, device), errors = shape("holder-registered", r.json ?? {});
    c.ok(S, "a registration signed with another key than its own is refused, and does not use up the code", forged.status === 400 && r.status === 201, `${told(forged)}, then ${told(r)}`);
    if (!c.ok(S, MANDATE_RAN, r.status === 201 && !errors.length, `${told(r)}; ${errors.join("; ")}`)) return "no";
    const twice = await register(code, newKey(), newKey()); c.ok(S, "a code works once", twice.status === 400, told(twice));
    const holderId = r.json.holder_id, status = async () => send("status", "application/jwt", jose("agent-holder-status+jwt", { iss: holderId, aud: issuer, iat: seconds(), exp: seconds() + 60, jti: randomToken(16) }, device));
    const before = await status(); c.ok(S, "before the owner signs, the state is pending and nothing else is said", before.status === 200 && same(before.json, { state: "pending" }), before.text.slice(0, 200));
    await until(() => seen.created.length > 0, { title: "Sign the mandate", text: "At your provider, type the six digits below. Then choose the action check_reserve with the place A-1 only, 1 time in 24 hours, 3 times in all and 1 day, and sign with your passkey. This page goes on by itself.", copy: r.json.check });
    const made = seen.created[0]; if (!c.ok(S, "the site is told of the mandate in form: signed by the recorded passkey, for this connection, action, values and device", !made.bad.length, made.bad.join("; "))) return "no";
    if (!c.ok(S, "the mandate has the limits that the page asked for", same(made.m.limits, { max_uses: 1, window_seconds: 86_400, total: 3 }) && (same(made.m.actions[0].arguments.place, { equals: "A-1" }) || same(made.m.actions[0].arguments.place, { one_of: ["A-1"] })), JSON.stringify([made.m.limits, made.m.actions[0].arguments]), "WARN")) { c.skip(S, "the uses of the mandate", "it was signed with other values or limits than the page asked for, so what comes next would prove nothing: repeat the run"); return "no"; }
    let s; for (let n = 0; n < 20; n++) { s = await status(); if (s.json?.state !== "pending") break; await new Promise(done => setTimeout(done, 500)); }
    c.ok(S, "once the site took it the state is active, with the actions and limits that the owner signed", s.json?.state === "active" && !shape("holder-status", s.json).length && s.json.mandate === made.id && s.json.aud === id && same(s.json.limits, made.m.limits) && same(s.json.actions, [{ tool: RESERVE.name, arguments: made.m.actions[0].arguments }]), s.text.slice(0, 300));
    let seq = 0; const sign = (more = {}, by = device) => { const t = seconds(), raw = encode({ type: "urn:agent-handle:mandate-use:1", mandate: made.id, aud: id, use_id: randomToken(18), seq: ++seq, tool: RESERVE.name, arguments: { place: "A-1" }, iat: t, exp: t + 300, ...more }); return { use: b64(raw), signature: holderSigns(by, raw) }; };
    /** Sends the same bytes until there is a final answer (7.3). */
    const deliver = async v => { for (let n = 0; ; n++) { const a = await send("uses", "application/json", JSON.stringify(v)); if (!(a.status === 200 && a.json?.state === "pending") || n === 20) return a; await new Promise(done => setTimeout(done, Math.min(1000 * 2 ** n, 5000))); } };
    const ran = () => seen.calls.length, quiet = async (name, v, code2, error, check = () => true) => { const n = ran(), a = await deliver(v); return c.ok(S, name, a.status === code2 && a.json?.error === error && ran() === n && check(a), `${told(a)}${ran() !== n ? ", and it reached the site" : ""}`); };
    await quiet("a use signed with another key gets 401, and never reaches the site", sign({}, newKey()), 401, "invalid_signature");
    await quiet("a value that the owner did not choose gets not_covered, and never reaches the site", sign({ arguments: { place: "A-2" } }), 403, "not_covered");
    last = sign(); const a = await deliver(last); c.ok(S, "a good use is taken and answered", a.status === 200 && a.json?.state === "answered" && !shape("use-answer", a.json).length, told(a));
    const wrong = [...new Set(seen.calls.flatMap(x => x.bad))]; if (!c.ok(S, "its call is in form: its own typ, the mandate, the use as the device signed it, and a receipt-request", ran() > 0 && !wrong.length, wrong.join("; ") || "no call came")) return "no";
    const n = ran(), again = await deliver(last); c.ok(S, "the same bytes again get the same state, and run nothing", again.status === 200 && again.json?.state === "answered" && ran() === n, told(again));
    await quiet("a second use in the window gets limit with Retry-After, and never reaches the site", sign(), 429, "limit", x => Number(x.headers.get("retry-after")) > 0);
    c.ok(S, "a use is never sent as a call that the owner approved", seen.other === 0, `${seen.other} came as another kind of call`);
    await until(() => seen.ended.length > 0, { title: "End the mandate", text: "At your provider, open the mandate and end it. This page goes on by itself." });
    c.ok(S, "the site is told of the end in form, with the use that ran", !seen.ended[0].bad.length, seen.ended[0].bad.join("; "));
    await quiet("a use after the end gets ended, and never reaches the site", sign(), 410, "ended"); const over = await status(); c.ok(S, "the device is told that the mandate ended", over.json?.state === "ended", told(over));
  }
  return { id, serve, run };
}
