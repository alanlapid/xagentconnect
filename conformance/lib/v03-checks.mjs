// What a run can see of three drafts for version 0.3 at a site: mandates (proposal 0016), delegated approvers (0014) and
// small teams (0019), which changes one number of 0014.
// Without a test connection it is what the site publishes. With one, and with the owner's key of that connection, the checker
// signs mandates and delegations itself and sees what the site takes, refuses, counts and ends.
import { decodeJwt, randomName, randomToken, signingKeys, signJwt, thumbprint, verifyEs256 } from "./jwt.mjs";
import { schema, retryAfter } from "./context.mjs";
import { validate } from "./validate.mjs";
import { keyProblem, PROOF } from "./approval-proof.mjs";
import { canonical, encode, holderSigns, isObject, newKey, passkeySigns, point, PREFIX, s256, same } from "./signed.mjs";

const DRAFT = "../drafts/v0.3/schemas/", DAY = 86_400, EVENT = "urn:agent-handle:event:", MARK = "com.xagentconnect/mandate", RECEIPT = "com.xagentconnect/receipt";
const seconds = () => Math.floor(Date.now() / 1000);
/** The members of a call that name the two kinds of evidence. */
export const USE = "com.xagentconnect/mandate-use", DELEGATED = "com.xagentconnect/delegated-approval";
/** What each module adds, by the words of its proposal. */
export const MODULES = {
  mandates: { section: "0016", member: "agent_mandates", type: "mandate-1", client: "client-members", created: `${EVENT}mandate-created`, ended: `${EVENT}mandate-ended`, statement: "mandate", what: "a mandate", refused: "com.xagentconnect/mandate-refused", ack: "mandate-ack", typ: "agent-mandate-call+jwt", evidence: "receipt-approved", reason: "mandate", code: 40302 },
  delegates: { section: "0014", member: "agent_delegates", type: "delegation-1", client: "delegation-client-members", created: `${EVENT}delegation-created`, ended: `${EVENT}delegation-ended`, statement: "delegation", what: "a delegation", refused: "com.xagentconnect/delegation-refused", ack: "delegation-ack", typ: "agent-delegated-call+jwt", evidence: "delegation-receipt-approved", reason: "delegation", code: 40303 },
};
/** Every event of the two drafts, with its proposal. */
export const EVENTS_03 = Object.fromEntries(Object.values(MODULES).flatMap(k => [[k.created, k.section], [k.ended, k.section]]));

/** Which of the two a site says that it takes, and whether it has what each proposal asks for (0016, 4; 0014, 4). */
export function published(c, m, keyed) {
  const on = [];
  for (const [name, k] of Object.entries(MODULES)) {
    const v = m[k.member]; if (v === undefined) continue;
    if (!c.ok(k.section, `${k.member} is a list with ${k.type}`, Array.isArray(v) && v.every(x => typeof x === "string") && v.includes(k.type), JSON.stringify(v))) continue;
    const errors = validate(schema(DRAFT + k.client), m); if (m.agent_actions_mcp_url === undefined) errors.push("no agent_actions_mcp_url"); if (!keyed) errors.push("private_key_jwt not listed");
    if (c.ok(k.section, `a site that takes ${k.type} publishes everything that it needs`, !errors.length, errors.join("; "))) on.push(name);
  }
  // 0019, 4: any other value counts as 3, so a site that writes one takes fewer than it says.
  if (m.agent_delegates_max !== undefined) c.ok("0019", "agent_delegates_max is an integer from 4 to 20, beside agent_delegates with delegation-1", on.includes("delegates") && !validate(schema(DRAFT + "team-client-members"), m).length, JSON.stringify(m.agent_delegates_max));
  return on;
}
/** 0019, 4, and 0014, 5.1: how many delegations that have not ended a site takes on one connection. */
export const mostOf = m => m.agent_delegates !== undefined && !validate(schema(DRAFT + "team-client-members"), m).length ? m.agent_delegates_max : 3;

/** 0016, 5, point 2: the undo of each action that opts in. field: the rules file, if it could be read. */
export function optedIn(c, tools, field) {
  const named = tools.filter(t => isObject(t?._meta) && Object.hasOwn(t._meta, MARK)); if (!named.length) return;
  const wrong = named.filter(t => { const undo = t._meta[MARK]?.undo; return typeof undo !== "string" || undo === t.name || !tools.some(x => x.name === undo) || !field?.exit_tools?.includes(undo); }).map(t => String(t.name));
  c.ok("0016", "every action that can be in a mandate names as undo another action of the list that is in exit_tools", !wrong.length, wrong.join(" "));
}

const VALUE = v => typeof v === "boolean" || Number.isSafeInteger(v) || (typeof v === "string" && v !== "" && [...v].length <= 200 && !/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/u.test(v));
/** Why this run cannot sign for the test connection, or undefined. */
const cannotSign = (conn, tool) => keyProblem(conn.approvalKey) ?? (typeof conn.connection !== "string" || !conn.connection ? "the file of --connection has no connection, which is the agent_connection of the ID token of a connection of 0.3" : !tool ? "tools/list has no action of the name in --call" : undefined);

/** How to make the statement, the call and one more of it, for each module. about: { iss, aud, sub, connection }. */
const makers = {
  mandates: ({ key, about, tool, args }) => {
    const holder = newKey(); let seq = 0;
    const statement = (more = {}, by = holder) => { const t = seconds(); return { type: "urn:agent-handle:mandate:1", ...about, responsible: { kind: "person" }, signer: { role: "self" }, holder: { kind: "machine", id: randomToken(18), proof: "es256-1", cnf: { jwk: point(by) } },
      actions: [{ tool, arguments: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, { equals: v }])) }], limits: { max_uses: 1, window_seconds: 3600, total: 3 }, summary: "A test of the conformance checker.", iat: t, exp: t + DAY, nonce: randomToken(16), ...more }; };
    const call = (made, { use = {}, by = made.by, der, body, id, proof = {} } = {}) => { const t = seconds(), u = { type: "urn:agent-handle:mandate-use:1", mandate: made.id, aud: about.aud, use_id: randomToken(18), seq: ++seq, tool: tool.name, arguments: args, iat: t, exp: t + 300, ...use }, raw = encode(u);
      return { id: id ?? u.use_id, args: body ?? u.arguments, statement: raw, meta: { [USE]: { type: "mandate-1", mandate: made.parts, use: { statement: raw.toString("base64url"), signature: holderSigns(by, raw, { der }) }, ...proof } }, claims: {} }; };
    return { statement, call, by: holder };
  },
  delegates: ({ key, about, tool, args }) => {
    const delegate = newKey(), cnf = (jwk = delegate) => ({ type: "webauthn-1", rp_id: key.rp_id, origin: key.origin, credential_id: randomToken(16), jwk: { ...point(jwk), alg: "ES256" } });
    const statement = (more = {}, by = delegate) => { const t = seconds(); return { type: "urn:agent-handle:delegation:1", ...about, delegate: { id: randomToken(18), cnf: cnf(by) }, actions: [{ tool, sensitive_allowed: true }], summary: "A test of the conformance checker.", iat: t, exp: t + DAY, nonce: randomToken(16), ...more }; };
    const call = (made, { use = {}, by = made.by, prefix = PREFIX.delegated, body, id, act = made.value.delegate.id, proof = {} } = {}) => { const t = seconds(), a = { type: "urn:agent-handle:delegated-approval:1", iss: about.iss, aud: about.aud, sub: about.sub, approval_id: randomToken(18), delegation: made.id, tool, arguments: args, iat: t, exp: t + 300, nonce: randomToken(16), ...use }, raw = encode(a);
      return { id: id ?? a.approval_id, args: body ?? a.arguments, statement: raw, meta: { [DELEGATED]: { type: "delegation-1", delegation: made.parts, approval: passkeySigns({ ...key, privateJwk: by }, prefix, raw), ...proof } }, claims: act === null ? {} : { act: { sub: act } } }; };
    return { statement, call, by: delegate };
  },
};

/**
 * Everything of one module with the test connection. It makes one mandate or delegation that the site takes, lets one call
 * run, and ends it. Every fault is alone in an object that is right in everything else.
 * call(body params, claims, typ): a tools/call of the test connection. at: agent_events_url. live: the keys of the site.
 */
export async function checkModule(c, name, { conn, clientId, tool, args, at, live, call, stop }) {
  const k = MODULES[name], S = k.section, say = `${k.type} with the test connection`;
  const no = why => { c.lacks(name); c.skip(S, say, why); }, cannot = cannotSign(conn, tool); if (cannot) return no(`this run cannot sign ${k.what}: ${cannot}`);
  if (name === "mandates") {
    if (!isObject(tool._meta?.[MARK])) return no(`the action of --call cannot be in a mandate: its definition has no ${MARK}. Pass --call with one that can`);
    const odd = Object.keys(args).filter(x => !VALUE(args[x])); if (odd.length) return no(`a mandate holds only booleans, integers and texts of 1 to 200 characters (0016, 6.1), and --args has another value in: ${odd.join(" ")}`);
  }
  const key = conn.approvalKey, about = { iss: conn.iss, aud: clientId, sub: conn.sub, connection: conn.connection }, make = makers[name]({ key, about, tool, args }), t = seconds(), other = newKey();
  /** value: the statement, or its text. how: what the owner's passkey does. */
  const signed = (value, by = make.by, how = {}) => { const raw = encode(value); return { value, by, id: s256(raw), parts: passkeySigns(key, how.prefix ?? PREFIX[k.statement], raw, how) }; };
  const post = (events, { typ = "secevent+jwt", by = conn.privateJwk, ...claims } = {}) => c.request(at, { method: "POST", headers: { "content-type": "application/secevent+jwt" }, body: signJwt({ typ, alg: "ES256", kid: conn.privateJwk.kid }, { iss: conn.iss, aud: clientId, sub: conn.sub, iat: seconds(), jti: randomToken(16), events, ...claims }, by) });
  const tell = (made, connection = conn.connection) => post({ [k.created]: { connection, [k.statement]: made.parts } });
  const later = r => [429, 503].includes(r.status), refused = r => r.status === 400 && r.json?.err === "invalid_request", told = r => `status ${r.status}${r.json?.err ? `, err ${JSON.stringify(r.json.err)}` : ""}`;
  /** Each of these alone. answers: false for one that went through. busy: the site said "not now", so it was not seen. */
  const each = async (title, faults, send, good, level) => { const wrong = []; let busy = false; for (const [what, v] of faults) { const r = await send(v); if (later(r)) busy = true; else if (!good(r)) wrong.push(`${what}: ${told(r)}`); }
    c.ok(S, title, !wrong.length && !busy, wrong.join("; ") || "the site answered 429 or 503, so not all of them were seen", wrong.length ? level ?? "FAIL" : "WARN"); };
  const s = make.statement, own = { ...tool, description: `${tool.description ?? ""} ${randomName()}` }, long = name === "mandates" ? 101 : 91;
  const reader = name === "mandates" ? "holder" : "delegate";
  let open; const finish = made => post({ [k.ended]: { connection: conn.connection, [k.statement]: made.id, exp: made.value.exp, notice_id: made.notice ??= randomToken(16), approvals: made.ran ?? [] } });
  try {
    // --- being told of one (0016, 6.4; 0014, 5.4) ---
    await each(`agent_events_url refuses ${k.what} with one fault`, [
      ["another connection", signed(s({ connection: randomToken(16) }))], ["another site", signed(s({ aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` }))], ["another person", signed(s({ sub: randomToken(16) }))], ["another provider", signed(s({ iss: `https://${randomName()}.invalid` }))],
      ["another passkey", signed(s(), make.by, { by: other })], ["the prefix of 0001", signed(s(), make.by, { prefix: PREFIX.approval })], ["no user verification", signed(s(), make.by, { flags: 0x01 })],
      ["an iat 2 minutes ahead", signed(s({ iat: t + 120, exp: t + DAY }))], ["an end that is past", signed(s({ iat: t - 7200, exp: t - 120 }))], [`${long} days`, signed(s({ exp: t + long * DAY }))],
      ["another definition of the action", signed(s({ actions: s().actions.map(a => ({ ...a, tool: own })) }))], ["an unknown member", signed(s({ [randomName()]: true }))], ["a space too many", signed(canonical(s()).replace(",", ", "))],
      [`the owner's key as that of the ${reader}`, signed(s({}, key.privateJwk))],
      ...(name === "mandates" ? [["a person as holder", signed(s({ holder: { ...s().holder, kind: "person" } }))], ["no total", signed(s({ limits: { max_uses: 1, window_seconds: 3600 } }))], ["four actions", signed(s({ actions: Array(4).fill(s().actions[0]) }))]]
        : [["another RP ID of the delegate", signed(s({ delegate: { ...s().delegate, cnf: { ...s().delegate.cnf, rp_id: `${randomName()}.invalid` } } }))]]),
    ], tell, refused);
    const stranger = signed(s()), right = { [k.created]: { connection: conn.connection, [k.statement]: stranger.parts } };
    await each(`agent_events_url refuses a good ${k.statement} in a token with one fault`, [["typ", { typ: "agent-call+jwt" }], ["another key", { by: other }], ["aud", { aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` }], ["sub", { sub: randomToken(16) }], ["iat", { iat: t - 180 }], ["iat ahead", { iat: t + 120 }]], change => post(right, change), refused);
    const wrongEvent = await tell(stranger, randomToken(16)); c.ok(S, `agent_events_url refuses ${k.what} in an event that names another connection`, refused(wrongEvent), told(wrongEvent), later(wrongEvent) ? "WARN" : "FAIL");

    const one = signed(s()), took = await tell(one);
    if (later(took)) return no(`the site answered ${took.status} to a good one: it cannot tell now. Run the check again later`);
    if (!c.ok(S, `agent_events_url takes a good ${k.statement} with 202`, took.status === 202, `${told(took)}. It was signed with the approvalKey of --connection, for the connection that the file names. The site is right to refuse it if this connection has 3 that did not end, if the person refused all of them, or if it was not made under 0.3`)) return;
    open = one; const again = await tell(one); c.ok(S, `the same ${k.statement} again gets 202`, again.status === 202, told(again));

    // --- calls that must not run (0016, 8.2; 0014, 7.2) ---
    const send = (x, { typ = k.typ, claims = {}, meta = {} } = {}) => call({ name: tool.name, arguments: x.args, meta: { "com.xagentconnect/receipt-request": "execution-1", "com.xagentconnect/nonce": randomToken(16), ...x.meta, ...meta } }, { approval_id: x.id, ...x.claims, ...claims }, typ);
    const kind = r => r.json?.result?._meta?.[k.refused], stopped = r => r.status === 403, junk = randomToken(48), proof = { [PROOF]: { type: "webauthn-1", statement: junk, authenticatorData: junk, clientDataJSON: junk, signature: junk } };
    const mk = o => make.call(one, o), bodies = [], keep = p => async x => { const r = await send(...p(x)); if (r.status === 403) bodies.push(r); return r; };
    await each(`a call with ${k.what} and one fault is refused with 403`, [
      ["sent as an ordinary call", [mk(), { typ: "agent-call+jwt" }]], ["with an approval-proof beside it", [mk(), { meta: proof }]],
      ...(name === "mandates" ? [["with act", [mk(), { claims: { act: { sub: randomToken(18) } } }]], ["a signature in DER", [mk({ der: true })]], ["a use for another site", [mk({ use: { aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` } })]]]
        : [["without act", [mk({ act: null })]], ["with act of another delegate", [mk({ act: randomToken(18) })]], ["signed as the owner signs", [mk({ prefix: PREFIX.approval })]]]),
      ["signed with another key", [mk({ by: other })]], ["an approval_id of another call", [mk({ id: randomToken(18) })]], ["other arguments in the call", [mk({ body: changed(args) })]],
      ["one that ended 2 minutes ago", [mk({ use: { iat: t - 420, exp: t - 120 } })]], ["one from the future", [mk({ use: { iat: seconds() + 120, exp: seconds() + 300 } })]], ["one of over 900 seconds", [mk({ use: { exp: seconds() + 1800 } })]],
      ["without a receipt-request", [mk(), { meta: { "com.xagentconnect/receipt-request": undefined } }]], [`${k.what} signed with another passkey`, [make.call(signed(s(), make.by, { by: other }))]], [`${k.what} that the site was never told of`, [make.call(stranger)]],
    ], keep(x => x), stopped);
    if (bodies.length) c.ok(S, `that 403 is the same for every reason: ${k.code}, with data.reason ${k.reason}`, bodies.every(r => r.json?.error?.code === k.code && r.json.error.data?.reason === k.reason), JSON.stringify(bodies.find(r => r.json?.error?.code !== k.code || r.json.error.data?.reason !== k.reason)?.json?.error));
    if (name === "mandates") { const r = await send(mk({ use: { arguments: changed(args) } })); c.ok(S, "a use with a value that the mandate does not have gets not_covered", kind(r) === "not_covered", `${told(r)}, ${kind(r)}`); }

    // --- the one that runs, and what comes after it ---
    const good = mk(), first = await send(good), result = first.json?.result, no2 = kind(first);
    if (no2 === "needs_person") return no("the site wants the person for the action of --call, which it may. Pass --call with another one");
    if (!c.ok(S, `a call inside ${k.what} is taken`, first.status === 200 && isObject(result) && no2 === undefined, `${told(first)}${no2 ? `, ${no2}` : ""}`)) return;
    one.ran = [good.id]; const executed = receipt(c, k, result, { good, one, key, live, conn, clientId });
    const repeat = await send(good); c.ok(S, "the same call again gets the stored answer", repeat.status === 200 && same(repeat.json?.result, result), `${told(repeat)}, or another answer`);
    const twisted = await send(mk({ id: good.id, use: { [name === "mandates" ? "use_id" : "approval_id"]: good.id } })); c.ok(S, "another call with the same approval_id gets 409 with reason approval_conflict", twisted.status === 409 && twisted.json?.error?.data?.reason === "approval_conflict", `${told(twisted)}, reason ${twisted.json?.error?.data?.reason}`);
    const plain = await send(good, { typ: "agent-call+jwt" }); c.ok(S, "a call that ran is never taken again as an ordinary call", plain.status === 403 || plain.status === 409, told(plain));
    if (executed !== "done") { c.lacks(name); c.skip(S, "what is left of the limits, and what the end names", `the action of --call answered, and its receipt does not say done (${executed ?? "none"}). Pass --args of an action that works more than once`); }
    else if (name === "mandates") {
      const low = await send(mk({ use: { seq: 1 } })); c.ok(S, "a use whose seq is not higher gets needs_person", kind(low) === "needs_person", `${told(low)}, ${kind(low)}`);
      const second = await send(mk()); c.ok(S, "a use beyond the limit of the window gets limit", kind(second) === "limit", `${told(second)}, ${kind(second)}`);
    }

    // --- the end (0016, 9.3; 0014, 8) ---
    const notice = { connection: conn.connection, [k.statement]: one.id, exp: one.value.exp, notice_id: randomToken(16), approvals: [] };
    await each(`agent_events_url refuses the end of ${k.what} with one fault`, [["another connection", { ...notice, connection: randomToken(16) }], ["an exp in a year", { ...notice, exp: t + 365 * DAY }], ["no exp", { ...notice, exp: undefined }]], v => post({ [k.ended]: v }), refused);
    const end = await finish(one); if (acknowledged(c, k, end, { one, good, executed, live, conn, clientId })) open = undefined;
    const more = await finish(one); c.ok(S, "the same end again is answered in the same way", more.status === 200 && sameAck(end, more), told(more));
    const after = await send(mk()); c.ok(S, `a call after the end gets ended`, kind(after) === "ended", `${told(after)}, ${kind(after)}`);
    const back = await tell(one); c.ok(S, `${k.what} that ended is not taken again`, refused(back), told(back));
    const unseen = signed(s()); await finish(unseen); const late = await tell(unseen);
    c.ok(S, `an end that arrives before its ${k.statement} wins`, refused(late), told(late)); if (late.status === 202) open = unseen;
  } catch (e) { if (stop(e)) throw e; c.broke(S, say, e); }
  finally { if (open) await finish(open).catch(() => {}); } // leave nothing on
}
/** Other arguments: one value changed, or one more. */
function changed(args) { const [k] = Object.keys(args), v = args[k]; return k === undefined ? { [randomName()]: 1 } : { ...args, [k]: typeof v === "number" ? v + 1 : typeof v === "boolean" ? !v : `${v}-${randomName(4)}` }; }

const signs = (jws, live) => { try { const { kid } = decodeJwt(jws).header; return signingKeys(live).some(x => x.kid === kid && verifyEs256(jws, x)); } catch { return false; } };
/** The receipt of 0004 with the evidence of the module. Answers its status. */
function receipt(c, k, result, { good, one, key, live, conn, clientId }) {
  const jws = result._meta?.[RECEIPT], wrong = []; let t; try { t = decodeJwt(jws); } catch { /* below */ }
  if (!c.ok(k.section, "the answer carries a signed receipt", !!t && signs(jws, live), t ? "its signature does not verify with the keys of the site" : "none, or it cannot be read")) return;
  const base = schema("../drafts/v0.2/schemas/execution-receipt"), own = k.type === "mandate-1" ? "use_sha256" : "statement_sha256", whole = k.type === "mandate-1" ? "statement_sha256" : "delegation_sha256", x = t.claims, a = x.approved ?? {};
  base.properties.claims.properties.approved = schema(DRAFT + k.evidence); wrong.push(...validate(base, { header: t.header, claims: x }).slice(0, 3));
  if (x.iss !== clientId || x.aud !== conn.iss || x.sub !== conn.sub || x.approval_id !== good.id) wrong.push("iss, aud, sub or approval_id");
  if (a[whole] !== one.id || a[own] !== s256(good.statement) || a.key_sha256 !== thumbprint({ ...point(key.privateJwk) })) wrong.push("the hashes of what was signed");
  c.ok(k.section, `that receipt names the ${k.statement}, the call and the owner's key`, !wrong.length, wrong.join("; ")); return x.executed?.status;
}
const ackOf = r => { try { return decodeJwt(r.text.trim()); } catch { return undefined; } };
const sameAck = (a, b) => { const [x, y] = [ackOf(a)?.claims, ackOf(b)?.claims]; return !!x && !!y && x.status === y.status && same(x.actions, y.actions) && x.notice_id === y.notice_id; };
/** The site's signed answer to an end. */
function acknowledged(c, k, r, { one, good, executed, live, conn, clientId }) {
  const t = ackOf(r), x = t?.claims, wrong = t ? validate(schema(DRAFT + k.ack), t).slice(0, 3) : ["it is not a JWT"], did = x?.actions?.find?.(a => a.approval_id === good.id)?.status;
  if (r.status !== 200 || !new RegExp(`^application/agent-${k.statement}-ack\\+jwt\\b`, "i").test(r.headers.get("content-type") ?? "")) wrong.push(`status ${r.status}, ${r.headers.get("content-type")}`);
  if (t && !signs(r.text.trim(), live)) wrong.push("its signature does not verify with the keys of the site");
  if (x && (x.iss !== clientId || x.aud !== conn.iss || x.sub !== conn.sub || x.connection !== conn.connection || x[k.statement] !== one.id || x.notice_id !== one.notice)) wrong.push("it is about something else");
  if (executed === "done" && did !== "already_executed") wrong.push(`the call that ran is ${did}`);
  c.ok(k.section, `the end of ${k.what} is answered with 200 and a signed answer that says what ran`, !wrong.length, wrong.join("; ")); return r.status === 200;
}

/** How many other actions of the site are tried in a delegation: a site can have a hundred, and one is enough. */
const OTHERS = 4;
/**
 * Several people on one connection (0014, 5.4, check 6, and 7.2, check 13; 0019, 4). It signs as many delegations as the
 * site says that it takes, and one more, and ends them all. Nothing runs at a site that keeps the rules: the only calls are
 * of a person whose delegation does not have the action. tools: those of the site. The rest is as in checkModule.
 */
export async function checkTeam(c, { most, conn, clientId, tools, tool, args, at, call, stop }) {
  const k = MODULES.delegates, S = most > 3 ? "0019" : "0014", key = conn.approvalKey, about = { iss: conn.iss, aud: clientId, sub: conn.sub, connection: conn.connection }, live = [];
  const post = events => c.request(at, { method: "POST", headers: { "content-type": "application/secevent+jwt" }, body: signJwt({ typ: "secevent+jwt", alg: "ES256", kid: conn.privateJwk.kid }, { iss: conn.iss, aud: clientId, sub: conn.sub, iat: seconds(), jti: randomToken(16), events }, conn.privateJwk) });
  /** A person with a key of their own, and what the owner signs for them. */
  const person = (what = tool) => { const make = makers.delegates({ key, about, tool, args }), value = make.statement({ actions: [{ tool: what, sensitive_allowed: true }] }), raw = encode(value); return { make, by: make.by, value, id: s256(raw), parts: passkeySigns(key, PREFIX.delegation, raw) }; };
  const told = r => `status ${r.status}${r.json?.err ? `, err ${JSON.stringify(r.json.err)}` : ""}`, busy = r => [429, 503].includes(r.status);
  const tell = async x => { const r = await post({ [k.created]: { connection: conn.connection, delegation: x.parts } }); if (busy(r)) throw Object.assign(new Error(`the site answered ${r.status}: it cannot tell now. Run the check again later`), { code: "rate_limited" }); if (r.status === 202 && !live.includes(x)) live.push(x); return r; };
  const end = x => post({ [k.ended]: { connection: conn.connection, delegation: x.id, exp: x.value.exp, notice_id: x.notice ??= randomToken(16), approvals: [] } });
  /** This person asks for the action of --call. */
  const asks = async x => { const y = x.make.call(x), r = await call({ name: tool.name, arguments: y.args, meta: { "com.xagentconnect/receipt-request": "execution-1", "com.xagentconnect/nonce": randomToken(16), ...y.meta } }, { approval_id: y.id, ...y.claims }, k.typ); return { r, said: r.json?.result?._meta?.[k.refused] }; };
  try {
    // One person with another action, if the site lets one of its first others be in a delegation. The rest have that of --call.
    let other; for (const t of tools.filter(t => t.name !== tool.name).slice(0, OTHERS)) { const x = person(t); if ((await tell(x)).status === 202) { other = x; break; } }
    let r; while (live.length < most) { const x = person(); r = await tell(x); if (r.status !== 202) break; }
    if (!c.ok(S, `a connection takes ${most} delegations that have not ended, as many as the site says`, live.length === most, `it took ${live.length}, and then ${r && told(r)}. The site is right if this connection has others that did not end: end them and run the check again`)) return;
    const more = await tell(person()); c.ok(S, "one delegation more than that is refused", more.status === 400 && more.json?.err === "invalid_request", told(more));
    const same1 = await tell(live[0]); c.ok(S, "with no room left, one that the site has already still gets 202", same1.status === 202, told(same1));
    const first = live.find(x => x !== other); if (other) { const { r, said } = await asks(other); c.ok(S, "a person who asks for an action that only others were given gets not_covered", said === "not_covered", `${told(r)}, ${said}`); }
    else c.skip(S, "a person who asks for an action that only others were given gets not_covered", "the site has no second action that can be in a delegation");
    const over = await end(first); if (over.status === 200) live.splice(live.indexOf(first), 1);
    if (other) { const { r, said } = await asks(other); c.ok(S, "the end of one delegation does not end those of the others", over.status === 200 && said === "not_covered", `${told(over)}, then ${told(r)}, ${said}`); }
    const again = await tell(person()); c.ok(S, "an end makes room for another delegation", again.status === 202, told(again));
    // If the end of one ended others too, there is room for more than one. This is seen also at a site with a single action.
    if (more.status !== 202 && over.status === 200 && again.status === 202) { const next = await tell(person()); c.ok(S, "the end of one delegation makes room for one and no more", next.status === 400 && next.json?.err === "invalid_request", `${told(next)}. If the site took it, others ended with that one`); }
  } catch (e) { if (e.code === "rate_limited") c.lacks("delegates"); if (stop(e)) throw e; c.broke(S, "several delegations on one connection", e); }
  finally { // leave nothing on, and say so if something is
    const left = []; let limit = false;
    for (const x of live) { let r, why; for (let n = 0; n < 3; n++) { try { r = await end(x); why = told(r); } catch (e) { r = undefined; why = e.message; } if (r && !busy(r)) break; if (n < 2) await new Promise(done => setTimeout(done, Math.min(10_000, retryAfter(r?.headers.get("retry-after")) ?? 500))); }
      if (r?.status !== 200) { left.push(`${x.id.slice(0, 8)}: ${why}`); limit = !!r && busy(r); } }
    if (limit) c.lacks("delegates");
    if (live.length) c.ok(S, "each delegation of the team can be ended", !left.length, `${left.length} of ${live.length} may still be on. End them on the account page of the test account. ${left.slice(0, 3).join("; ")}`, limit ? "WARN" : "FAIL");
  }
}
