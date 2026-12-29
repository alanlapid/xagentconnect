// The actions your site offers: an MCP server that runs only what a connected provider signed (sections 8.1, 8.3, 8.5).
import { decodeJwt, publicPart, sha256, signJwt, thumbprint, verifiedBy } from "./jose.mjs";
import { randomUUID } from "node:crypto";
import { connectionId, suspendedNow } from "./connections.mjs";
import { argumentProblem, schemaProblem } from "./schema.mjs";
import { SKEW } from "./oauth.mjs";
import { PROOF, verifyApprovalProof } from "./proof.mjs";
import { RECEIPT, RECEIPT_REQUEST, receiptClaims } from "./receipt.mjs";
import { CONFIRM, KEEP, STOPPED } from "./revocation.mjs";
import { MANDATE, OPT_IN } from "./mandate.mjs";
import { DELEGATION } from "./delegation.mjs";

const MCP = "2026-07-28", META = "io.modelcontextprotocol/", HOUR = 3600_000, MAX = 256 * 1024;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** The same text for the same value, whatever the order of the members. */
const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v) ?? "null";
const deeper = (v, than) => v !== null && typeof v === "object" && (than === 0 || Object.values(v).some(x => deeper(x, than - 1)));
const levels = v => v === null || typeof v !== "object" ? 0 : 1 + Math.max(0, ...Object.values(v).map(levels));

/** Throw this from an action that did nothing and will not. Its text goes to the agent's owner. */
export class ActionRefused extends Error {}
/** The same, because you want the account holder for this. It counts for a mandate or a delegation (proposals 0016 and 0014); for a call that the owner approved it is an ActionRefused. */
export class ActionNeedsPerson extends ActionRefused {}

/** on: { mandates, delegates }, true if on. */
export function actionProblems(actions, on = {}) {
  if (!Array.isArray(actions)) return ["actions: a list"];
  const list = [], names = new Set();
  if (actions.length > 50) list.push("actions: at most 50");
  for (const a of actions) {
    const name = a?.name, at = `actions: ${name}`;
    if (typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(name)) { list.push("actions: a name has 1 to 64 letters, digits, _ . or -"); continue; }
    if (names.has(name)) list.push(`${at}: twice`); names.add(name);
    if (typeof a.description !== "string" || !a.description.trim()) list.push(`${at}: description must say what it does`);
    if (typeof a.run !== "function") list.push(`${at}: run must be a function`);
    const p = a.inputSchema?.type === "object" ? schemaProblem(a.inputSchema) : "inputSchema: its type must be object";
    if ((on.mandates || on.delegates) && a.personOnly !== undefined && typeof a.personOnly !== "boolean") list.push(`${at}: personOnly is true or false`);
    if (on.mandates && a.mandate !== undefined) {
      const undo = a.mandate?.undo;
      if (!isObject(a.mandate) || Object.keys(a.mandate).length !== 1 || undo === name || !actions.some(x => x?.name === undo)) list.push(`${at}: mandate is { undo }, the name of another of your actions, which undoes it`);
      if (a.personOnly) list.push(`${at}: what only the person may do is not for mandates`);
    }
    if (p) list.push(`${at}: ${p}`);
    else if (Buffer.byteLength(JSON.stringify(a.inputSchema)) > 16 * 1024 || levels(a.inputSchema) > 16) list.push(`${at}: inputSchema is larger or deeper than providers accept`);
  }
  return list;
}

export function createActions({ store, connections, trust, now, clientId, url, actions, proofs, receipts, signingKey, onError, field, grants, optIn = false, standings = [], v03 = standings.length > 0, patience = 25_000 }) {
  // Through JSON, so that what a proof is compared with is what was served.
  const tools = JSON.parse(JSON.stringify(actions.map(({ name, title, description, inputSchema, mandate }) => ({ name, ...(title ? { title } : {}), description, inputSchema, ...(optIn && mandate ? { _meta: { [OPT_IN]: { undo: mandate.undo } } } : {}) }))));
  const byKind = kind => standings.find(s => s.on.kind === kind);

  /**
   * Whose call is this? { held, claims, signed: { jws, key }, of }, where `of` takes the calls under a mandate or a delegation, or null for every reason alike. The cheap checks come first, so that a token
   * nobody signed costs one look in the store and never a request to a provider. Throws if a check cannot be made now.
   */
  async function authenticate(authorization, method, body, rpc) {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(authorization ?? "")?.[1];
    let h, c; try { ({ header: h, claims: c } = decodeJwt(token)); } catch { return null; }
    const s = Math.floor(now() / 1000), text = v => typeof v === "string" && v !== "";
    const of = rpc === "tools/call" ? standings.find(x => x.on.typ === h.typ) : undefined;
    if ((h.typ !== "agent-call+jwt" && !of) || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid) || !text(c.iss) || !text(c.sub) || !text(c.jti)) return null;
    if (c.aud !== clientId || c.htm !== method || c.htu !== url || c.body_sha256 !== sha256(body)) return null;
    if (!Number.isInteger(c.iat) || !Number.isInteger(c.exp) || c.iat > s + SKEW || c.exp < s - SKEW || c.exp < c.iat || c.exp - c.iat > 60) return null;
    if (rpc === "tools/call" ? !text(c.approval_id) : c.approval_id !== undefined) return null;
    const id = connectionId(c.iss, c.sub), live = r => r && r.value.scopes.includes("agent:act") && !suspendedNow(r.value, now()) && (!of || of.may(r.value));
    const held = await connections.get(id);
    if (!live(held)) return null;
    const key = (await trust.keysFor(held, h.kid)).find(k => verifiedBy(token, [k])); if (!key) return null;
    // It may have ended while the keys were read. And its account must show it: a connection that nobody sees, nobody can end.
    const still = await connections.ofAccount(held.value.account);
    if (!live(still) || still.id !== id || still.value.grant !== held.value.grant) return null;
    // Used up only now, so that nobody but the signer can spend a jti.
    if (!await store.create("jti", sha256(JSON.stringify([c.iss, c.jti])), {}, { expiresAt: (c.exp + 2 * SKEW + 1) * 1000 })) return null;
    return { held: still, claims: c, signed: { jws: token, key: publicPart(key) }, of };
  }

  const say = (text, isError) => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });
  const size = v => Buffer.byteLength(JSON.stringify(v));
  /** A shorter text for one that does not fit. It says what is certain: whether the action ran. */
  const tooLong = isError => isError ? "The action was not run. The reason was too long to send." : "Done. The answer was too long to send.";
  /**
   * Writes the outcome, unless there is one. Answers the outcome that counts. effect: "done", "not_done", "waiting" for the
   * person's confirmation at the site, or "unknown". An action of a connection that can be asked about is kept for longer.
   */
  async function settleRecord(key, result, effect) {
    for (let n = 0; n < 20; n++) {
      const r = await store.get("approval", key);
      if (!r) return null;
      if (r.value.result) return r.value.result;
      const { what, grant, gid, by } = r.value, until = effect === "waiting" ? now() + CONFIRM : now() + (gid ? KEEP : 25 * HOUR);
      if (await store.replace("approval", key, r.version, { what, result, effect, grant, ...(gid ? { gid } : {}), ...(by ? { by } : {}) }, { expiresAt: until })) {
        if (gid) await grants?.leave(gid, key, effect === "waiting" ? until : undefined).catch(e => onError(e, "settle")); // the end of the connection reads the record itself
        // A unit comes back only with a signed receipt that nothing was done (0016, 6.5).
        if (by) await byKind(by.kind)?.leave(by, key, { back: effect === "not_done" && !!result._meta?.[RECEIPT], ...(effect === "waiting" ? { until } : {}), outcome: result._meta?.[byKind(by.kind).on.refused] ?? effect, receipt: result._meta?.[RECEIPT] }).catch(e => onError(e, "settle"));
        return result;
      }
    }
    throw new Error("the record of an action is changing too often");
  }

  const note = (e, where) => { try { onError(e, where); } catch { /* a log that fails changes no outcome */ } };
  /** The answer with the site's signed receipt, if one was asked for and the fact can be signed. Never changes the outcome. */
  function seal(result, what, { claims, name, asked }) {
    if (!asked || !what) return result;
    try {
      const signed = receiptClaims(what(), name, !!result.isError, Math.floor(now() / 1000));
      const jws = signJwt(signingKey, "agent-receipt+jwt", { iss: clientId, aud: claims.iss, sub: claims.sub, iat: Math.floor(now() / 1000), jti: randomUUID(), approval_id: claims.approval_id, asked: asked.request,
        approved: asked.approved, ...signed });
      if (jws.length > 64 * 1024) throw new Error("the receipt is larger than 64 KB");
      return { ...result, _meta: { ...result._meta, [RECEIPT]: jws } };
    } catch (e) { note(e, `receipt of ${name}`); return result; }
  }

  /** fate.effect: what became of the action. params: those of the signed body. asked: what a receipt says about the request, or null if none was asked for (0004).
      under: for a call under a mandate or a delegation, which passed the rules of the site already: { of, gid, c, gate }. */
  async function perform({ held, claims, signed: call }, name, args, approval, params, asked, fate, under) {
    const sealed = (result, what) => seal(result, what, { claims, name, asked });
    fate.effect = "not_done";
    const action = actions.find(a => a.name === name);
    if (!action) return say("There is no such action.", true);
    const problem = Buffer.byteLength(JSON.stringify(args) ?? "") > 8192 ? "arguments: too large" : argumentProblem(action.inputSchema, args);
    // The rules of the site (proposal 0010). What they stop did not run, so a receipt may say so.
    const gate = under ? under.gate : await field?.enter(held.value, { name, approvalId: claims.approval_id, body: claims.body_sha256, signed: call, what: sha256(stable([name, args])), ...(problem ? { problem: problem === "arguments: too large" ? "size" : "schema" } : {}) });
    if (gate?.stop) return sealed(gate.stop, () => ({ status: "not_done", arguments: args, recipients: [] }));
    if (problem) return sealed(say(`The action was not run. ${problem}.`, true), () => ({ status: "not_done", arguments: args, recipients: [] }));
    let stopped = false; const nothing = () => { ran = false; return sealed(under ? under.of.refusal("ended") : STOPPED, () => ({ status: "not_done", arguments: before, recipients: [] })); };
    let ran = true; // also if it throws: then it may have
    const facts = [], before = structuredClone(args); // the action may change what it was given
    const context = { account: held.value.account, handle: held.value.handle, approvalId: claims.approval_id, approval,
      // The owner's half, for the site to keep: without it the site has nothing of its own to show in a dispute.
      ...(approval === "webauthn-1" ? { evidence: { proof: params._meta[PROOF], key: held.value.approvalKey } } : {}),
      // Who acted, by a number that holds no name, and the same half of the evidence. Never the account holder.
      ...(under ? { ...under.c.context, evidence: { [under.of.on.kind]: params._meta[under.of.on.member], key: held.value.approvalKey } } : {}),
      /** What took effect, as the component that did it says (0004, section 4). Without it there is no receipt. */
      ran: f => { facts.push(f); },
      /** Ask at the last moment before the effect. After false nothing may take effect, and the kit answers that nothing was done. */
      stillConnected: async () => await standing(held) && !(under && (await under.of.state(under.gid, under.c.id)).ended) || (stopped = true, false) };
    try {
      const said = await action.run(args, context);
      if (stopped && !facts.length) return nothing();
      const states = new Set(facts.map(f => f?.status)); fate.effect = states.size !== 1 ? "done" : states.has("awaiting_confirmation") ? "waiting" : states.has("unknown") ? "unknown" : "done";
      // It waits for the person at the site, which no mandate allows: it does not go on, and confirm() answers false (0016, 8.2).
      if (under && fate.effect === "waiting" && under.of.on.limited) { fate.effect = "not_done"; ran = false; return sealed(under.of.refusal("needs_person"), () => ({ status: "not_done", arguments: before, recipients: [] })); }
      if (under && !facts.length) note(new Error("run did not call ran(), so there is no receipt. The provider asks the person"), `receipt of ${name}`);
      const text = typeof said === "string" ? said : "Done.";
      return sealed(say(size(text) > MAX ? tooLong(false) : text), facts.length ? () => { if (facts.length > 1) throw new Error("ran(): call it once, with every recipient"); return { status: "done", ...facts[0] }; } : null);
    } catch (e) {
      if (stopped && !facts.length) return nothing();
      if (!(e instanceof ActionRefused)) throw e;
      if (facts.length) fate.effect = "unknown"; // it said both
      ran = false;
      const why = size(e.message) > MAX ? tooLong(true) : e.message;
      // "Refused" and "this took effect" cannot both be signed: then nothing is.
      if (asked && facts.length) { note(new Error("ran() was called and the action was then refused"), `receipt of ${name}`); return say(why, true); }
      return sealed(under && e instanceof ActionNeedsPerson ? under.of.refusal("needs_person") : say(why, true), () => ({ status: "not_done", arguments: before, recipients: [] }));
    } finally { await gate?.left(ran).catch(e => note(e, "field")); }
  }

  /** Does this connection still stand, as the same grant? Read again, because an action can take long. */
  async function standing({ id, value: { account, grant, ref } }) {
    const c = await connections.ofAccount(account);
    return !!c && c.id === id && c.value.grant === grant && !suspendedNow(c.value, now()) && !(ref && grants && (await grants.get(grants.idOf(c.value)))?.ended);
  }

  /** One HTTP request. Answers { status, value, headers }. body: the exact bytes that arrived. */
  async function answer({ method, headers, body }) {
    let m; try { m = JSON.parse(body.toString("utf8")); } catch { /* answered below, to those who may ask */ }
    if (!isObject(m)) m = {};
    const who = await authenticate(headers.authorization, method, body, m.method);
    if (!who) return { status: 401, headers: { "www-authenticate": headers.authorization ? 'Bearer error="invalid_token"' : "Bearer" } };

    const id = ["string", "number"].includes(typeof m.id) ? m.id : null;
    const reply = result => ({ status: 200, value: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } } });
    const refuse = (status, code, message, data) => ({ status, value: { jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } } });
    if (id === null || m.jsonrpc !== "2.0" || typeof m.method !== "string") return refuse(400, -32600, "Not a request");
    // The headers must repeat the signed body. From here on only the body counts (8.1).
    const meta = m.params?._meta, version = meta?.[`${META}protocolVersion`];
    if (typeof version !== "string" || !isObject(meta[`${META}clientCapabilities`])) return refuse(400, -32602, "Missing _meta fields");
    if (headers["mcp-protocol-version"] !== version || headers["mcp-method"] !== m.method || (m.method === "tools/call" && headers["mcp-name"] !== m.params.name)) return refuse(400, -32020, "Header mismatch");
    if (version !== MCP) return refuse(400, -32022, "Unsupported protocol version", { supported: [MCP], requested: version });
    const notChecked = (on, name, why) => { note(new Error(why), `${on.kind} of ${name}`); return refuse(403, on.code, "What approved this call could not be checked", { reason: on.kind }); };
    if (v03 && m.method !== "tools/call" && who.claims.act !== undefined) return notChecked(DELEGATION, m.method, "2: act in a request that nobody delegated");
    if (m.method === "server/discover") return reply({ supportedVersions: [MCP], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") { const _meta = await field?.listed(who.held.value); return reply({ tools, ttlMs: 0, cacheScope: "private", ...(_meta ? { _meta } : {}) }); }
    if (m.method !== "tools/call") return refuse(404, -32601, "Method not found");

    // One execution for each (iss, sub, approval_id): whoever creates the record runs the action (8.3).
    const { held, claims } = who, name = m.params.name, args = m.params.arguments ?? {};
    const wanted = !!receipts && meta[RECEIPT_REQUEST] === "execution-1", outcome = r => {
      // Without a request there is no receipt. The notice of a hold is always there.
      const { [RECEIPT]: _, ...marks } = r._meta ?? {}, { _meta, ...rest } = r, shown = wanted ? r : { ...rest, ...(Object.keys(marks).length ? { _meta: marks } : {}) }, whole = reply(shown);
      // The provider reads 256 KB of the whole answer, receipt included, and takes a longer one for no answer (8.4). What
      // gives way is the text: a receipt never changes what the owner is told about the call (0004, section 5).
      return size(whole.value) <= MAX ? whole : reply({ ...shown, ...say(tooLong(!!r.isError), r.isError) });
    };
    // One kind of evidence for each call, and never a fall back to another. Also with a module off, at a site that speaks 0.3 (0014, 7.2).
    if (v03) {
      const has = k => meta[k] !== undefined, { of } = who, mine = of?.on;
      const wrong = of ? !has(mine.member) || has(PROOF) || [MANDATE, DELEGATION].some(x => x !== mine && has(x.member)) || (mine === DELEGATION) !== (claims.act !== undefined) : claims.act !== undefined || has(MANDATE.member) || has(DELEGATION.member);
      if (wrong) return notChecked(mine ?? (has(MANDATE.member) ? MANDATE : DELEGATION), name, "2: a call has exactly one kind of evidence");
      if (of) return await underOne(who, m.params, args, { id, refuse, outcome, busy: () => refuse(409, 40902, "The first request is still running", { reason: "approval_in_progress" }), unavailable: () => ({ status: 503, value: { error: "temporarily_unavailable" }, headers: { "retry-after": "10" } }), notChecked });
    }
    if (deeper(args, 16)) return reply(say("The action was not run. arguments: too many levels.", true)); // no definition here allows it
    // Before anything runs or is answered from the record (0001, section 7). No fallback to the call token alone.
    let approval = "provider_statement", evidence = { evidence: "provider_statement" };
    if (proofs && (proofs === "required" || held.value.approvalKey)) {
      try {
        const statement = verifyApprovalProof({ key: held.value.approvalKey, issuer: held.value.iss, clientId, sub: held.value.sub, approvalId: claims.approval_id, params: m.params, tool: tools.find(t => t.name === name), now: now() });
        approval = "webauthn-1";
        evidence = { evidence: "webauthn-1", statement_sha256: statement, key_sha256: thumbprint(held.value.approvalKey.jwk) };
      } catch (e) {
        onError(e, `approval proof of ${name}`);
        return refuse(403, 40301, "The owner's approval could not be checked", { reason: "approval_proof" });
      }
    }
    const key = sha256(JSON.stringify([claims.iss, claims.sub, claims.approval_id])), what = sha256(stable([name, args]));
    const busy = () => refuse(409, 40902, "The first request is still running", { reason: "approval_in_progress" });
    // The end of a connection and the start of an action are decided in one record (0003, section 6).
    const gid = grants && held.value.ref ? grants.idOf(held.value) : undefined;
    if (gid && !await store.get("approval", key) && !await grants.enter(held.value, key, claims.approval_id)) return { status: 401, headers: { "www-authenticate": 'Bearer error="invalid_token"' } };
    const first = await store.create("approval", key, { what, name, args, account: held.value.account, since: now(), grant: held.value.grant, ...(gid ? { gid } : {}) }, { at: now() + 10 * 60_000 }); // no expiry until it is settled
    if (!first) {
      const before = await store.get("approval", key);
      if (before && before.value.what === null) return outcome(before.value.result); // the connection ended before this call arrived
      if (before && before.value.what !== what) return refuse(409, 40901, "This approval_id was used for another call", { reason: "approval_conflict" });
      return before?.value.result ? outcome(before.value.result) : busy();
    }
    // Not tied to the connection: if the provider hangs up, the action goes on and its result is kept.
    const fate = {}, work = perform(who, name, args, approval, m.params,
      wanted ? { request: { body_sha256: claims.body_sha256 }, approved: evidence } : null, fate).then(result => settleRecord(key, result, fate.effect));
    return waitFor(work, name, { outcome, busy, id });
  }

  /** The outcome of an action, or that it still runs. Not tied to the request. */
  async function waitFor(work, name, { outcome, busy, id }) {
    let timer; const late = new Promise(done => { timer = setTimeout(done, patience); });
    try {
      const result = await Promise.race([work, late]);
      if (result) return outcome(result);
      work.catch(e => onError(e, `action ${name}`));
      return busy();
    } catch (e) {
      // It may have taken effect or not. The record stays in progress, so nothing runs it again (8.3).
      onError(e, `action ${name}`);
      return { status: 500, value: { jsonrpc: "2.0", id, error: { code: -32603, message: "The outcome is unknown" } } };
    } finally { clearTimeout(timer); }
  }

  /** Can a receipt be signed now? Tried with the key itself, so that nothing runs that could not be signed for. */
  const canSign = () => { try { return !!signJwt(signingKey, "try", {}); } catch (e) { note(e, "receipts"); return false; } };

  /**
   * A call under a mandate (0016, 8.2) or a delegation (0014, 7.2): the checks from the third on, in the order of the text.
   * The record of the call is made last, after its unit, so a stop in between never runs it twice nor without a unit.
   */
  async function underOne(who, params, args, { id, refuse, outcome, busy, unavailable, notChecked }) {
    const { held, claims, signed: call, of } = who, { on } = of, { value } = held, name = params.name, member = params._meta[on.member], action = actions.find(a => a.name === name), no = why => notChecked(on, name, why);
    const key = sha256(JSON.stringify([claims.iss, claims.sub, claims.approval_id])), hash = t => typeof t === "string" ? sha256(Buffer.from(t, "base64url")) : null, what = sha256(JSON.stringify([on.typ, ...on.texts(member).map(hash)])), gid = grants.idOf(value);
    const conflict = () => refuse(409, 40901, "This approval_id was used for another call", { reason: "approval_conflict" });
    const check = () => { if (params._meta[RECEIPT_REQUEST] !== "execution-1") throw new Error("4: no request for a receipt"); if (deeper(args, 32)) throw new Error("8: arguments of too many levels"); return on.check(member, { value, clientId, claims, name, args, now: now(), tools }); };
    const nothing = (result, c) => seal(result, () => ({ status: "not_done", arguments: args, recipients: [] }), { claims, name, asked: { request: { body_sha256: claims.body_sha256 }, approved: c.approved } });
    // 3. What was answered before is answered again, whatever ended or ran out since.
    const again = async () => {
      const r = (await store.get("approval", key))?.value; if (!r) return null;
      if (r.what !== null) return r.what !== what ? conflict() : r.result ? outcome(r.result) : busy();
      // An end left this record, before the call came: of the mandate or the delegation, or of the whole connection, which ended
      // it too. The same answer for each, with a receipt if the call is a good one.
      const left = r.result._meta?.[on.refused] ? r.result : of.refusal("ended"); let c; try { c = check(); } catch { return outcome(left); } return outcome(nothing(left, c));
    };
    const before = await again(); if (before) return before;
    let c; try { c = check(); } catch (e) { return no(e.message); } // 4 to 9
    if (!canSign()) return unavailable(); // 10
    /** A refusal that is a result: final, and recorded for this approval_id. */
    const final = async (result, why) => {
      const signed = nothing(result, c); if (!await store.create("approval", key, { what, result: signed, effect: "not_done", grant: value.grant }, { expiresAt: now() + KEEP })) return await again() ?? busy();
      await of.arrived(gid, c, key, { name, args, outcome: why, receipt: signed._meta?.[RECEIPT], refused: true }).catch(e => note(e, on.kind)); return outcome(signed);
    }, refused = why => final(of.refusal(why), why);
    const state = await of.state(gid, c.id); if (state.ended) return refused("ended"); if (!state.known) return no("12: the site was not told of it"); // 11, 12
    if (on.limited && !(on.servedAs(c.statement, tools, await field.exitTools()) && on.admits(c.statement))) { await of.over(gid, c.id, "changed"); return refused("ended"); } // 13 of 0016: the first difference is final
    if (!action || !c.covered()) return refused("not_covered");
    // A delegation gives no right that the owner does not have, and none for what the site keeps for the person.
    if (action.personOnly) return refused("needs_person");

    // One at a time from here to the record, so that a repeat sent meanwhile does not count twice in the rules. If this process stops, it is free again in 90 seconds.
    if (!await store.create("turn", key, {}, { expiresAt: now() + 90_000 })) return await again() ?? busy();
    let gate, begun = false;
    try {
      const early = await again(); if (early) return early;
      gate = await field?.enter(value, { name, approvalId: claims.approval_id, body: claims.body_sha256, signed: call, what: sha256(stable([name, args])) });
      if (gate?.stop) { const { stop } = gate; gate = undefined; return await final(stop, "held"); }
      const why = await of.enter(gid, c, key); if (why === "conflict") return conflict(); if (why === "unknown") return no("12: the site was not told of it"); if (why) return await refused(why);
      const by = { kind: on.kind, gid, id: c.id, use: c.use.id };
      if (!await grants.enter(value, key, claims.approval_id)) { const r = await refused("ended"); await of.leave(by, key, { outcome: "ended" }); return r; }
      await of.arrived(gid, c, key, { name, args, outcome: "running" });
      if (!await store.create("approval", key, { what, name, args, account: value.account, since: now(), grant: value.grant, gid, by }, { at: now() + 10 * 60_000 })) {
        // It ended between the unit and the record. The end answers, and nothing runs.
        await of.leave(by, key, { outcome: "ended" }); await grants.leave(gid, key).catch(e => note(e, on.kind)); return await again() ?? busy();
      }
      begun = true;
    } finally { await store.take("turn", key); if (!begun) await gate?.left(false).catch(e => note(e, "field")); }
    const fate = {}, work = perform(who, name, args, c.approved.evidence, params, { request: { body_sha256: claims.body_sha256 }, approved: c.approved }, fate, { of, gid, c, gate }).then(result => settleRecord(key, result, fate.effect));
    return waitFor(work, name, { outcome, busy, id });
  }

  /** What is wrong with a call of an action of this site, or null. The provider checks the same. */
  function problemOf(name, args) {
    const action = actions.find(a => a.name === name); if (!action) return "There is no such action";
    // It is sent as JSON, so it must already be what JSON makes of it.
    let sent; try { if (!deeper(args, 16)) sent = JSON.parse(JSON.stringify(args)); } catch { /* it is not JSON */ }
    return sent === undefined || stable(sent) !== stable(args) ? "arguments: only plain JSON values" : Buffer.byteLength(JSON.stringify(sent)) > 8192 ? "arguments: too large" : argumentProblem(action.inputSchema, sent);
  }

  return {
    answer, problemOf, tools,
    /**
     * The person confirms at your site what an agent asked for with ran({ status: "awaiting_confirmation" }). true once: go
     * on. false: there is nothing to confirm any more, for example because the connection ended.
     */
    async confirm(account, approvalId) {
      const c = await connections.ofAccount(account); if (!c || !await standing(c)) return false;
      const key = sha256(JSON.stringify([c.value.iss, c.value.sub, String(approvalId)]));
      for (let n = 0; n < 20; n++) {
        const r = await store.get("approval", key); if (r?.value.effect !== "waiting" || r.value.grant !== c.value.grant) return false;
        const { by } = r.value, of = by && byKind(by.kind); if (by && (!of || (await of.state(by.gid, by.id)).ended)) return false; // only the account holder confirms, and only what still stands
        if (!await store.replace("approval", key, r.version, { ...r.value, effect: "done" }, { expiresAt: now() + KEEP })) continue;
        if (r.value.gid) await grants?.leave(r.value.gid, key).catch(e => onError(e, "confirm"));
        if (by) await of.leave(by, key, { outcome: "done" }).catch(e => onError(e, "confirm"));
        return true;
      }
      throw new Error("the record of an action is changing too often");
    },
    /** Actions that began over 10 minutes ago and have no result: your code threw, or the process stopped. Look, then settle(). */
    async unsettled(limit = 100) { return (await store.due("approval", now(), limit)).map(({ id, value: v }) => ({ id, name: v.name, args: v.args, account: v.account, since: v.since })); },
    /** Records what happened. A late repeat of the provider gets this text; nothing runs again. */
    async settle(id, text, { isError = false } = {}) { if (size(String(text)) > MAX / 2) throw new Error("settle: the text is too long for an answer (128 KB at most)"); return !!await settleRecord(id, say(String(text), isError), isError ? "not_done" : "done"); },
  };
}
