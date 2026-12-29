// The site's side of drafts for v0.2: verifiable approval (proposal 0001), revocation with acknowledgement (0003),
// execution receipts (0004) and the check time of 0006, section 4. A reference to read and to test against, with its state in memory. NOT production-safe:
// a real site keeps the ledger in its database, and every step marked ATOMIC in one transaction.
// What v0.1 asks of a call token (8.3) comes first and is not repeated here.
import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import { decodeJwt, isEs256Key, sha256, signingKeys, signJwt, verifyEs256 } from "../../conformance/lib/jwt.mjs";
import { parseStrict } from "../../conformance/lib/strict.mjs";

export const PROOF = "com.xagentconnect/approval-proof", RECEIPT = "com.xagentconnect/receipt", RECEIPT_REQUEST = "com.xagentconnect/receipt-request";
export const REVOKED = "urn:agent-handle:event:connection-revoked";
const B64 = /^[A-Za-z0-9_-]+$/, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v);
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
const need = (ok, why) => { if (!ok) throw new Error(why); };

export { parseStrict };

// --- proposal 0006: how old the provider says its check is -------------------------------------------------------

/**
 * The age in seconds of the provider's check, from the claims of a call token that already passed 8.3, against the
 * site's own bound. Throws without the claim, or over the bound. It is the provider's word (v0.1, 9).
 * now: in milliseconds. The provider's clock may differ by 30 s (8.3), so a bound of a few seconds means little. The
 * age is that of this moment: a site that runs the action later calls this again then. It says nothing about the age
 * of the owner's approval.
 */
export function checkAge(claims, { maxAge, now = Date.now() }) {
  const at = claims.authority_checked_at;
  need(Number.isInteger(at) && at >= 0 && at <= claims.iat && at <= now / 1000 + 30, "no usable check time");
  const age = Math.max(0, Math.floor(now / 1000) - at);
  need(Number.isFinite(maxAge) && age <= maxAge, "the check is too old");
  return age;
}

// --- proposal 0001: the owner's passkey for this site -------------------------------------------------------------

/**
 * The key to record with a connection, from the claims of the ID token of the CODE EXCHANGE, after the checks of 6.4.
 * null: the provider gave none. Never call it with a refresh, a call or metadata (0001, section 5).
 * localOrigin: for tests on one machine, the one http origin to let through.
 */
export function approvalKeyOf(claims, { localOrigin } = {}) {
  const k = claims.agent_approval_key; if (k === undefined) return null;
  const o = new URL(k.origin);
  need(k.type === "webauthn-1" && typeof k.credential_id === "string" && B64.test(k.credential_id) && isEs256Key(k.jwk), "the approval key cannot be used");
  need(o.origin === k.origin && (o.protocol === "https:" || k.origin === localOrigin), "the approval key has no https origin");
  need(typeof k.rp_id === "string" && k.rp_id !== "" && (o.hostname === k.rp_id || o.hostname.endsWith(`.${k.rp_id}`)), "the approval key's rp_id is not of its origin");
  return { type: k.type, rp_id: k.rp_id, origin: k.origin, credential_id: k.credential_id, jwk: k.jwk };
}

/**
 * Section 7 of proposal 0001, points 1 to 9. Throws with the point that fails; answers the hash of the statement.
 * connection: { iss, sub, clientId, approvalKey }. params: those of the signed body. tool: the definition served now.
 */
export function verifyApprovalProof({ connection, approvalId, params, tool, now = Date.now() }) {
  const proof = params?._meta?.[PROOF], key = connection.approvalKey;
  need(key && isObject(proof) && proof.type === key.type, "1: no proof for the recorded key");
  for (const m of ["statement", "authenticatorData", "clientDataJSON", "signature"]) need(typeof proof[m] === "string" && B64.test(proof[m]), `1: ${m} is missing`);
  const [bytes, auth, clientData] = [proof.statement, proof.authenticatorData, proof.clientDataJSON].map(v => Buffer.from(v, "base64url"));
  need(bytes.length <= 32 * 1024, "2: the statement is too large");
  let s; try { s = parseStrict(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch (e) { throw new Error(`2: ${e.message}`); }
  need(s.type === "urn:agent-handle:approval:1", "2: another kind of statement");
  need(s.iss === connection.iss && s.aud === connection.clientId && s.sub === connection.sub, "3: for another connection"); need(s.approval_id === approvalId, "3: for another approval");
  need(!inexact(s) && !inexact(params.arguments), "a number that JSON does not keep exactly");
  need(isObject(s.tool) && s.tool.name === params.name && stable(s.tool) === stable(tool), "4: another action, or its definition changed");
  need(isObject(s.arguments) && stable(s.arguments) === stable(params.arguments), "5: other arguments");
  const t = now / 1000; need(Number.isInteger(s.iat) && Number.isInteger(s.exp) && s.exp > s.iat && s.exp - s.iat <= 900 && s.iat <= t + 30 && s.exp >= t - 30, "6: not valid now");
  let c; try { c = parseStrict(clientData.toString("utf8")); } catch { throw new Error("7: clientDataJSON cannot be read"); }
  need(c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true, "7: signed on another page");
  need(c.challenge === digest("xac-approval-v1\0", bytes).toString("base64url"), "7: the signature is for another statement");
  need(auth.length >= 37 && auth.subarray(0, 32).equals(digest(key.rp_id)), "8: another RP ID"); need((auth[32] & 0x05) === 0x05, "8: no user verification");
  const { kty, crv, x, y } = key.jwk;
  need(verify("sha256", Buffer.concat([auth, digest(clientData)]), createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }), Buffer.from(proof.signature, "base64url")), "9: the signature is not valid");
  return sha256(bytes);
}

// --- one execution for each approval, its receipt, and the end of a connection -------------------------------------

/**
 * key: the site's private signing JWK, with kid, whose public part is in its jwks_uri.
 *
 *   connect({ iss, sub, ref, approvalKey })      after a code exchange. ref: the claim agent_connection
 *   call({ iss, sub, approvalId, params, body, tool, receipt }, run)
 *   confirm({ iss, sub, approvalId }, run)       the person confirmed at the site what was waiting for it (section 9)
 *   notice(token, keysOf)                        a notice of proposal 0003: { status, type, body }
 *
 * run(step) does the action. It calls step.commit() at the last moment before the effect. If that answers false, the
 * connection ended and it must not go on. It answers { result, arguments, recipients, status, reference }.
 */
export function createLedger({ clientId, key, now = Date.now, proofRequired = false, keep = 24 * 3600_000 }) {
  const live = new Map(), known = new Map(), records = new Map(), jtis = new Map();
  const pair = (iss, sub) => JSON.stringify([iss, sub]), sign = (typ, claims) => signJwt({ typ, alg: "ES256", kid: key.kid }, { iss: clientId, iat: Math.floor(now() / 1000), jti: randomUUID(), ...claims }, key);
  const recordOf = (iss, sub, approvalId) => JSON.stringify([iss, sub, approvalId]);
  const stoppedResult = { isError: true, content: [{ type: "text", text: "Nothing was done: the connection ended." }] };
  function prune() {
    for (const [k, until] of jtis) if (until < now()) jtis.delete(k);
    for (const [k, c] of known) if (c.endedAt !== undefined && c.endedAt + 2 * keep < now()) known.delete(k);
    for (const [k, r] of records) if (r.at + 2 * keep < now() && r.status !== "running") records.delete(k);
  }

  function connect({ iss, sub, ref, approvalKey = null }) {
    prune();
    const before = live.get(pair(iss, sub)); if (before) before.endedAt = now(); // kept, so that a notice about it can still be answered
    const c = { iss, sub, clientId, ref, approvalKey }; live.set(pair(iss, sub), c); known.set(ref ?? randomUUID(), c);
    return c;
  }

  /** What the site signs about a call (proposal 0004). Taken from the execution, never copied from the request. */
  const receiptFor = (c, r) => sign("agent-receipt+jwt", { aud: c.iss, sub: c.sub, approval_id: r.approvalId, asked: { body_sha256: r.body }, approved: r.statement ? { evidence: "webauthn-1", statement_sha256: r.statement } : { evidence: "provider_statement" },
    executed: { status: r.status, at: Math.floor(r.doneAt / 1000), tool: r.name, arguments: r.ran, ...(r.reference ? { reference: r.reference } : {}) }, recipients: r.recipients });

  async function call({ iss, sub, approvalId, params, body, tool, receipt = false }, run) {
    const c = live.get(pair(iss, sub)), id = recordOf(iss, sub, approvalId), what = stable([params.name, params.arguments]); let statement;
    if (!c) return { status: 401, reason: "invalid_token" };
    if (proofRequired || c.approvalKey) try { statement = verifyApprovalProof({ connection: c, approvalId, params, tool, now: now() }); } catch (e) { return { status: 403, reason: "approval_proof", why: e.message }; }
    // ATOMIC: the connection is still live, and this approval has no record yet. Nothing here awaits.
    const before = records.get(id);
    if (before) return before.what !== undefined && before.what !== what ? { status: 409, reason: "approval_conflict" } : before.status === "running" ? { status: 409, reason: "approval_in_progress" } : { status: 200, result: before.result };
    const r = { approvalId, connection: c, what, name: params.name, body: sha256(body), statement, at: now(), status: "running", committed: false, stop: false }; records.set(id, r);
    let done; try { done = await run({ commit: () => r.stop ? false : (r.committed = true) }); } catch {
      if (r.committed) { r.status = "unknown"; return { status: 500 }; } // it stays unsettled: never run again (8.3)
      done = { result: { isError: true, content: [{ type: "text", text: "Nothing was done." }] } };
    }
    // A step that was told to stop did nothing, whatever it answers.
    if (r.stop) done = { result: stoppedResult, status: "not_done" };
    Object.assign(r, { status: done.status ?? (done.result.isError ? "not_done" : "done"), ran: done.arguments ?? params.arguments, recipients: done.recipients ?? [], reference: done.reference, doneAt: now() });
    r.result = receipt ? { ...done.result, _meta: { ...done.result._meta, [RECEIPT]: receiptFor(c, r) } } : done.result;
    return { status: 200, result: r.result };
  }

  /** ATOMIC: false if the connection ended, or there is nothing to confirm. */
  function confirm({ iss, sub, approvalId }, run) {
    const r = records.get(recordOf(iss, sub, approvalId)); if (r?.status !== "awaiting_confirmation") return false;
    run(); r.status = "done"; return true;
  }

  /** What one approval comes to when its connection ends. ATOMIC with the end of the connection. */
  function stop(c, approvalId, since) {
    const id = recordOf(c.iss, c.sub, approvalId), r = records.get(id);
    if (!r && !(since > now() - 2 * keep)) return "received"; // its record may have been deleted: the site cannot tell any more
    if (!r) { records.set(id, { approvalId, connection: c, at: now(), status: "not_done", result: stoppedResult }); return "stopped"; } // if the call still arrives, it finds this
    if (r.connection !== c) return "received"; // not of this connection: the site does not know
    if (r.status === "running" && !r.committed) r.stop = true;
    if (r.status === "awaiting_confirmation") r.status = "not_done";
    return r.status === "done" ? "already_executed" : r.status === "not_done" || r.stop ? "stopped" : "received"; // committed and still running, or unknown
  }

  /** keysOf(iss, kid): the provider's keys that this site trusts for the connection now, by the rules of 8.3. */
  async function notice(token, keysOf) {
    prune();
    const refuse = err => ({ status: 400, type: "application/json", body: JSON.stringify({ err }) });
    let h, p; try { ({ header: h, claims: p } = decodeJwt(token)); } catch { return refuse("invalid_request"); }
    const e = p.events?.[REVOKED], c = known.get(e?.connection);
    if (h.typ !== "secevent+jwt" || !isObject(e) || Object.keys(p.events).length !== 1) return refuse("invalid_request");
    if (p.aud !== clientId) return refuse("invalid_audience");
    if (!c || c.iss !== p.iss || c.sub !== p.sub) return refuse("access_denied");
    let keys; try { keys = signingKeys(await keysOf(c.iss, h.kid)); } catch { return { status: 503, type: "application/json", body: "{}", headers: { "retry-after": "60" } }; }
    if (!keys.some(k => k.kid === h.kid && verifyEs256(token, k))) return refuse("authentication_failed");
    const t = now() / 1000, asked = e.approvals;
    if (!Number.isInteger(p.iat) || p.iat > t + 30 || p.iat < t - 90 || typeof p.jti !== "string" || !p.jti || jtis.has(`${c.iss} ${p.jti}`)) return refuse("invalid_request");
    if (typeof e.revocation_id !== "string" || !Array.isArray(asked) || asked.length > 50 || new Set(asked).size !== asked.length || !asked.every(a => typeof a === "string" && a)) return refuse("invalid_request");
    jtis.set(`${c.iss} ${p.jti}`, now() + 10 * 60_000);
    // ATOMIC: only the connection the notice names ends. A later one of the same person stays.
    c.endedAt ??= now(); if (live.get(pair(c.iss, c.sub)) === c) live.delete(pair(c.iss, c.sub));
    const actions = asked.map(approval_id => ({ approval_id, status: stop(c, approval_id, e.revoked_at * 1000 - 24 * 3600_000) }));
    for (const r of [...records.values()]) if (r.connection === c && !asked.includes(r.approvalId)) stop(c, r.approvalId);
    const unsettled = [...records.values()].some(r => r.connection === c && !r.stop && ["running", "unknown"].includes(r.status)), has = s => actions.some(a => a.status === s);
    const status = unsettled || has("received") ? "received" : has("already_executed") ? "already_executed" : "stopped";
    return { status: 200, type: "application/agent-revocation-ack+jwt", body: sign("agent-revocation-ack+jwt", { aud: c.iss, sub: c.sub, connection: c.ref, revocation_id: e.revocation_id, notice: p.jti, status, actions }) };
  }

  return { connect, call, confirm, notice, connectionOf: (iss, sub) => live.get(pair(iss, sub)) };
}

// --- proposal 0002: a standing permission that ended ----------------------------------------------------------

export const STANDING_ENDED = "urn:agent-handle:event:standing-permission-terminated";

/**
 * What a site does with the notice of 0002, section 8.2. The address answers 202 without a body once the notice is stored, and
 * that is all that 202 says. ended(connection, s256): the reason, or undefined while this site knows of no end.
 * keysOf(iss, kid): the provider's keys that this site trusts for the connection now, by the rules of v0.1, 8.3.
 */
export function createStandingEnds({ clientId, connectionOf }) {
  // Nothing in 0002 limits how old a notice may be, so a used jti is kept for as long as the connection: here, for ever.
  const jtis = new Set(), ends = new Map(), at = (c, s256) => JSON.stringify([c.iss, c.sub, s256]);
  return {
    ended: (c, s256) => ends.get(at(c, s256)),
    async notice(token, keysOf) {
      const refuse = err => ({ status: 400, type: "application/json", body: JSON.stringify({ err }) });
      let h, p; try { ({ header: h, claims: p } = decodeJwt(token)); } catch { return refuse("invalid_request"); }
      const e = p.events?.[STANDING_ENDED];
      if (h.typ !== "secevent+jwt" || !isObject(e) || Object.keys(p.events).length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(e.s256) || typeof e.termination_reason !== "string") return refuse("invalid_request");
      if (p.aud !== clientId) return refuse("invalid_audience");
      const c = connectionOf(p.iss, p.sub); if (!c) return refuse("access_denied");
      let keys; try { keys = signingKeys(await keysOf(p.iss, h.kid)); } catch { return { status: 503, type: "application/json", body: "{}", headers: { "retry-after": "60" } }; }
      if (!keys.some(k => k.kid === h.kid && verifyEs256(token, k))) return refuse("authentication_failed");
      if (typeof p.jti !== "string" || !p.jti || jtis.has(`${p.iss} ${p.jti}`)) return refuse("invalid_request");
      // ATOMIC: the jti is used and the end is stored. An end is final, and an unknown reason ends it all the same.
      jtis.add(`${p.iss} ${p.jti}`); if (!ends.has(at(c, e.s256))) ends.set(at(c, e.s256), e.termination_reason);
      return { status: 202, body: "" };
    },
  };
}

// --- proposal 0010, section 5.3: a site without the button that stops new connections of a provider -----------------

/**
 * Only for a site that does NOT show the Connect Agent button: with it, this throws. rules: the text of the rules file in
 * force. mayConnect(issuer) is asked before a NEW connection and nowhere else, so those that exist go on.
 */
export function createProviderHolds({ clientId, key, rules, showsButton, now = Date.now }) {
  need(showsButton === false, "a site with the Connect Agent button takes every provider that follows the specification");
  const doc = parseStrict(rules), holds = new Map(), DAY = 86_400;
  return {
    /** facts: those of section 5.1, about that provider. decidedBy: "rule" or "person". Answers the notice for its agent_contact. */
    hold(issuer, { rule: id, facts, evidence = [], decidedBy, hours }) {
      const rule = doc.rules.find(r => r.id === id), t = Math.floor(now() / 1000); need(rule?.per === "provider" && rule.then === "hold", "no rule of the file holds a provider");
      need(rule.kind !== "conduct" || decidedBy === "person", "a person decides this"); need(hours > 0 && hours <= Math.min(rule.max_hold_hours, 14 * 24), "it lasts at most 14 days, and no longer than its rule");
      const until = t + Math.floor(hours * 3600), jws = signJwt({ typ: "agent-hold+jwt", alg: "ES256", kid: key.kid }, { iss: clientId, aud: issuer, iat: t, jti: randomUUID(), case_id: `case-${randomUUID()}`, rule: { id, rules_version: doc.rules_version, s256: sha256(rules) }, scope: "new_connections",
        facts: { kind: rule.kind, ...facts }, evidence, decided_by: decidedBy, confirmed: false, until, appeal_url: doc.appeal_url, exit_url: doc.exit_url }, key);
      holds.set(issuer, { until, jws }); return jws;
    },
    lift: issuer => holds.delete(issuer),
    /** What the person who is turned away is told: until when, and where to object. Another provider works. */
    mayConnect(issuer) { const h = holds.get(issuer); return !h || h.until * 1000 <= now() ? { allowed: true } : { allowed: false, provider: issuer, until: h.until, appealUrl: doc.appeal_url, notice: h.jws }; },
  };
}
