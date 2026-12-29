// What a run can see from outside of the modules of the draft of version 0.2: the form of the members that a side
// publishes, and how a site answers an event that nobody it knows has signed.
import { generateKeyPairSync } from "node:crypto";
import { decodeJwt, randomName, randomToken, signingKeys, signJwt, verifyEs256 } from "./jwt.mjs";
import { schema } from "./context.mjs";
import { approvalProof, PROOF } from "./approval-proof.mjs";
import { CONNECT, DOOR, readDoor } from "./door.mjs";
import { validate } from "./validate.mjs";

export const RING = "urn:agent-handle:event:task-updated", ENDED = "urn:agent-handle:event:connection-revoked", STANDING = "urn:agent-handle:event:standing-permission-terminated";

/** Those of these members that are there, against the draft schema. Every one is optional. The others have checks of their own. */
export function drafts(c, m, name, members) {
  const { properties } = schema(`../drafts/v0.2/schemas/${name}`), there = members.filter(k => m[k] !== undefined), wrong = there.filter(k => validate(properties[k], m[k]).length);
  if (there.length) c.ok("0013", "the members that 0.2 adds to the metadata have the form of the draft", !wrong.length, wrong.map(k => `${k}: ${JSON.stringify(m[k])}`).join("; "));
}

const seconds = () => Math.floor(Date.now() / 1000), EVENT = { "content-type": "application/secevent+jwt" };
const aboutNobody = () => ({ [RING]: { task: randomToken(16) }, [STANDING]: { s256: randomToken(32), termination_reason: "expired" }, [ENDED]: { connection: randomToken(16), revocation_id: randomToken(16), revoked_at: seconds(), approvals: [] },
  // The two drafts for 0.3 (proposals 0016, 6.4 and 9.3, and 0014, 5.4 and 8).
  ...Object.fromEntries(["mandate", "delegation"].flatMap(x => [[`urn:agent-handle:event:${x}-created`, { connection: randomToken(16), [x]: signedByNobody() }], [`urn:agent-handle:event:${x}-ended`, { connection: randomToken(16), [x]: randomToken(32), exp: seconds() + 86_400, notice_id: randomToken(16), approvals: [] }]])) });
const signedByNobody = () => ({ statement: randomToken(48), authenticatorData: randomToken(37), clientDataJSON: randomToken(48), signature: randomToken(48) });
const pick = kinds => Object.fromEntries(Object.entries(aboutNobody()).filter(([k]) => kinds.includes(k)));
/** An event in good form about nobody, of a provider that does not exist, signed with a key that nobody knows. */
function strangers(kinds, clientId) {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  return signJwt({ typ: "secevent+jwt", alg: "ES256", kid: randomToken(8) }, { iss: `https://${randomName()}.invalid`, aud: clientId, sub: randomToken(16), iat: seconds(), jti: randomToken(16), events: pick(kinds) }, jwk);
}
const sectionOf = kind => kind === RING ? "0009" : kind === ENDED ? "0003" : /:mandate-/.test(kind) ? "0016" : /:delegation-/.test(kind) ? "0014" : "0002", later = r => [429, 503].includes(r.status);
/** 400 with an error object of RFC 8935. For a ring there is one answer for every reason (0009, section 4). */
const refusedEvent = (r, ring) => r.status === 400 && (ring ? r.json?.err === "invalid_request" : typeof r.json?.err === "string" && r.json.err !== "");
/**
 * An event that nobody known signed. 0003 leaves the code open. 503 and 429 say "not now": a site may give them, and then
 * this run has seen nothing. A site that takes rings is asked for the other reasons too, and says the same to all: an answer
 * of its own to one of them would tell a stranger what the site knows.
 */
export async function checkStranger(c, member, at, kind, clientId) {
  const ring = kind === RING, section = sectionOf(kind), v03 = ["0014", "0016"].includes(section), name = `${member} answers ${v03 ? `${kind.split(":").at(-1)} from somebody unknown` : "an event that nobody known signed"} with 400 and ${ring || v03 ? "invalid_request" : "an error"}`;
  let first; try {
    first = await c.request(at, { method: "POST", headers: EVENT, body: strangers([kind], clientId) });
    if (!c.ok(section, name, refusedEvent(first, ring || v03), `status ${first.status}, err ${JSON.stringify(first.json?.err)}`, later(first) ? "WARN" : "FAIL") || !ring) return;
  } catch (e) { return void c.broke(section, name, e); }
  const same = "agent_events_url gives one answer to whatever it does not take: another content type, no token, no event, two events", wrong = []; let busy = false;
  try {
    for (const [what, body, headers] of [["another content type", strangers([kind], clientId), { "content-type": "application/json" }], ["no token", randomToken(16), EVENT], ["no event", strangers([], clientId), EVENT], ["two events", strangers([RING, STANDING], clientId), EVENT]]) {
      const r = await c.request(at, { method: "POST", headers, body }); if (later(r)) busy = true; else if (!refusedEvent(r, true) || r.text !== first.text) wrong.push(`${what}: status ${r.status}, err ${JSON.stringify(r.json?.err)}`);
    }
    c.ok(section, same, !wrong.length && !busy, wrong.join("; ") || "it answered 429 or 503, so not all of them were seen", wrong.length ? "FAIL" : "WARN");
  } catch (e) { c.broke(section, same, e); }
}
/**
 * The same address with the key of a test connection, so each token has one fault only, and it is the one that is named.
 * None may count, whatever the version of the connection is. What is right is not sent: it could end the connection.
 */
export async function checkEventFaults(c, at, kind, { clientId, iss, sub, key }) {
  const section = sectionOf(kind), name = `agent_events_url refuses an event of the test connection with a wrong typ, aud, sub or iat${kind === ENDED ? ", or about a connection that was never made" : ""}`, wrong = []; let busy = false;
  const make = ({ typ = "secevent+jwt", ...claims } = {}) => signJwt({ typ, alg: "ES256", kid: key.kid }, { iss, aud: clientId, sub, iat: seconds(), jti: randomToken(16), events: pick([kind]), ...claims }, key);
  const faults = [["typ", { typ: "agent-call+jwt" }], ["aud", { aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` }], ["sub", { sub: randomToken(16) }],
    // Nothing in 0002 says how old its notice may be. The other two take 90 seconds, and a clock may differ by 30.
    ...(kind === STANDING ? [] : [["iat", { iat: seconds() - 180 }], ["iat ahead", { iat: seconds() + 120 }]]), ...(kind === ENDED ? [["connection", {}]] : [])];
  try {
    for (const [what, change] of faults) { const r = await c.request(at, { method: "POST", headers: EVENT, body: make(change) }); if (later(r)) busy = true; else if (!refusedEvent(r, kind === RING)) wrong.push(`${what}: status ${r.status}, err ${JSON.stringify(r.json?.err)}`); }
    c.ok(section, name, !wrong.length && !busy, wrong.join("; ") || "it answered 429 or 503, so not all of them were seen", wrong.length ? "FAIL" : "WARN");
  } catch (e) { c.broke(section, name, e); }
}

/**
 * Proposal 0001, section 7: a site that says "required" refuses a call without the owner's proof, or with a false one, also
 * from a provider that it trusts. raw: the body of a call that is right in everything else. send(body): that call, signed by
 * the test connection under a new approval_id.
 */
export async function checkProofRequired(c, raw, send) {
  const name = "a site that requires the owner's proof refuses a call without one, and one with a false proof", wrong = [], call = JSON.parse(raw), junk = () => randomToken(48); let soft = false;
  call.params._meta[PROOF] = { type: "webauthn-1", statement: junk(), authenticatorData: junk(), clientDataJSON: junk(), signature: junk() };
  for (const [what, body] of [["without", raw], ["false", JSON.stringify(call)]]) {
    const r = await send(body); if (!refusedCall(r)) wrong.push(`${what}: status ${r.status}`); else if (r.status === 200 && !r.json.error) soft = true;
  }
  c.ok("0001", name, !wrong.length, wrong.join("; "));
  return soft;
}
/** A call that did not run, as far as its answer says. An action that runs and answers isError looks the same: both checks answer true if they saw one. */
const refusedCall = r => r.status === 200 ? !!(r.json?.error || r.json?.result?.isError) : r.status >= 400 && r.status < 500;
export const FAULTS = "a proof with one fault is refused: another key, connection, approval, action, arguments, time, page, RP ID, statement, or no user verification";
/**
 * The same section, point by point, with the key that the site recorded for the test connection: each proof has one fault
 * and is right in everything else, so a site that runs the action did not look at that point. about: iss, aud, sub, tool and
 * args of a right call. send(proof, approvalId): that call with this proof. level: a site that only asks for proofs may
 * still take calls as v0.1 does, so there a fault that goes through is a warning.
 */
export async function checkProofFaults(c, key, about, send, level) {
  const wrong = [], t = seconds(); let soft = false;
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  for (const [what, change] of [["key", { key: other }], ["iss", { statement: { iss: `https://${randomName()}.invalid` } }], ["aud", { statement: { aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` } }], ["sub", { statement: { sub: randomToken(16) } }],
    ["approval_id", { statement: { approval_id: randomToken(16) } }], ["tool", { statement: { tool: { ...about.tool, description: `${about.tool.description ?? ""} ${randomName()}` } } }], ["arguments", { statement: { arguments: { ...about.args, [randomName()]: randomName() } } }],
    ["expired", { statement: { iat: t - 1000, exp: t - 100 } }], ["not yet valid", { statement: { iat: t + 100, exp: t + 1000 } }], ["over 900 seconds", { statement: { exp: t + 1800 } }],
    ["another statement", { swap: true }], ["origin", { client: { origin: `https://${randomName()}.invalid` } }], ["type", { client: { type: "webauthn.create" } }], ["crossOrigin", { client: { crossOrigin: true } }],
    ["statement type", { statement: { type: "urn:example:other:1" } }], ["proof type", { type: "webauthn-0" }], ["RP ID", { rpId: `${randomName()}.invalid` }], ["no user verification", { flags: 0x01 }], ["no user presence", { flags: 0x04 }]]) {
    const approvalId = randomToken(16), r = await send(approvalProof(key, { ...about, approvalId }, change), approvalId);
    if (!refusedCall(r)) wrong.push(`${what}: status ${r.status}`); else if (r.status === 200 && !r.json.error) soft = true;
  }
  c.ok("0001", FAULTS, !wrong.length, wrong.join("; "), level);
  return soft;
}

/**
 * Proposal 0012. The client metadata does not say that there is a door, so it is looked for. A site of v0.1 has none and
 * owes nothing: what is at the address counts as a door only if it is a JSON object with the members of one. field: the rules file, if the site has one. The page behind the address is not opened: it may ask to sign in.
 */
export async function checkDoor(c, u, field) {
  const at = `https://${u.host}${DOOR}`; let r;
  try { r = await c.request(at); } catch { return; }
  if (r.status !== 200 || r.json === null || typeof r.json !== "object" || !(Object.hasOwn(r.json, "profile_versions") || (Object.hasOwn(r.json, "domain") && Object.hasOwn(r.json, "client_id")))) return;
  const door = readDoor(u.host, { status: r.status, type: r.headers.get("content-type"), text: r.text });
  c.ok("0012", "door.json has the form of a door of this host, as application/json and at most 5 KB", door.state === "door", door.why);
  try { const again = await c.request(at, { headers: { cookie: `session=${randomToken(9)}` } }); c.ok("0012", "door.json is the same with a cookie and without", again.status === 200 && again.text === r.text, `status ${again.status}, or other bytes`, later(again) ? "WARN" : "FAIL"); }
  catch (e) { c.broke("0012", "door.json is the same with a cookie and without", e); }
  const mark = randomName(12), name = "the address of the door leads with 303 to a page of the site, and takes nothing of its query there";
  try {
    const go = await c.request(`https://${u.host}${CONNECT}?handle=${mark}@${mark}.example&next=https://${mark}.example/`), to = go.headers.get("location"), page = to !== null && URL.canParse(to, `https://${u.host}${CONNECT}`) ? new URL(to, `https://${u.host}${CONNECT}`) : undefined;
    c.ok("0012", name, go.status === 303 && page?.origin === u.origin && page.pathname !== CONNECT && !to.includes(mark), `status ${go.status}, location ${to}`, later(go) ? "WARN" : "FAIL");
  } catch (e) { c.broke("0012", name, e); }
  // The page of a door has the button (0012, rule 8), and a site with the button holds no provider as a whole (0010, 5.3).
  if (field) { const whole = field.rules.filter(x => x.per === "provider" && x.then === "hold").map(x => x.id); c.ok("0010", "a site with the Connect Agent button has no rule that holds a whole provider", !whole.length, whole.join(" ")); }
}

const HOLDS = "com.xagentconnect/holds", HOLD = "com.xagentconnect/hold";
/**
 * Proposal 0010, section 5: the notices that a list of tools or an answer carries for the test connection. A site without a
 * hold carries none, and then there is nothing to say. result: the result of MCP. called: the action, for an answer to a call.
 */
export function checkHolds(c, result, { field, live, clientId, iss, sub, called }) {
  const one = result?._meta?.[HOLD], many = result?._meta?.[HOLDS], list = called === undefined ? many : one === undefined ? undefined : [one]; if (list === undefined) return;
  const where = called === undefined ? "tools/list" : "the answer to the call", wrong = [], now = seconds();
  if (!c.ok("0010", `the holds of ${where} are signed notices, at most 20 and each of at most 16 KB`, Array.isArray(list) && list.length <= 20 && list.every(x => typeof x === "string" && x.length <= 16 * 1024), "another form")) return;
  for (const jws of list) {
    let t; try { t = decodeJwt(jws); } catch { wrong.push("one cannot be read"); continue; }
    const { header, claims: n } = t, bad = validate(schema("../drafts/v0.2/schemas/hold-notice"), { header, claims: n }); if (bad.length) { wrong.push(bad[0]); continue; }
    if (n.iss !== clientId || n.aud !== iss || n.sub !== sub) wrong.push("iss, aud or sub is not of this connection");
    if (n.until <= now - 30 || n.iat > now + 30) wrong.push("it is not in force now");
    const exits = (field?.exit_tools ?? []).filter(x => n.tools?.includes(x)); if (exits.length) wrong.push(`it holds what a person needs to leave: ${exits.join(" ")}`);
    if (!verified(jws, n.signer === undefined ? live : field?.signers?.find(s => s.id === n.signer)?.jwks.keys)) wrong.push("its signature does not verify with the keys of its signer");
    if (called !== undefined && !n.tools?.includes(called)) wrong.push("it is not about the action that was called");
  }
  c.ok("0010", `the holds of ${where} are about this connection, in force, signed by the site, and none stops an action for leaving`, !wrong.length, [...new Set(wrong)].slice(0, 4).join("; "));
  if (called !== undefined) c.ok("0010", "an action on hold is answered with isError", result.isError === true, "isError is not true");
}
const verified = (jws, keys) => { const { kid } = decodeJwt(jws).header; return signingKeys(keys).some(k => k.kid === kid && verifyEs256(jws, k)); };
