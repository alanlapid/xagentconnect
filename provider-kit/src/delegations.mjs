// Delegated approvers (proposal 0014): another person of this provider approves listed actions of the owner, each with a
// passkey made for that alone. Exists only with the option `delegates`, on connections of 0.3. Here: asking the other person,
// what the owner signs, the calls, and the end. With delegates.team also what a small team needs (proposal 0019): more than
// three people, a second person for chosen actions, one step that takes somebody out of everything, and one list of who did what. The screens are in delegation-pages.mjs. Section numbers are the proposal's.
import { randomInt } from "node:crypto";
import { decodeJwt, random, sha256, thumbprint } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { createQueue } from "./queue.mjs";
import { allows } from "./versions.mjs";
import { refuse } from "./sites.mjs";
import { meaning, resultText, waitAfter } from "./actions.mjs";
import { MAX_RECEIPT, readReceipt, RECEIPT, RECEIPT_REQUEST } from "./receipts.mjs";
import { HELD, isObject, NONCE, only } from "./field-rules.mjs";
import { same, stable } from "./schema.mjs";
import { bytesOf, encode, s256Of, SIGNED } from "./signed.mjs";
import { ACTIONS, APPROVAL_LIFE, AT_ONCE, APPROVAL_MEMBER, approvalProblem, DELEGATION_1, DELEGATION_LIFE, delegationOf, delegationProblem, MAX_STATEMENT, REFUSED } from "./delegation-rules.mjs";
import { timeText } from "./mandate-rules.mjs";
import { ALPHABET } from "./recovery.mjs";
import { createdOff, createTelling, whileOff } from "./told.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, KEEP = 30 * DAY, LEAD = MINUTE, WRONG = 3, LIFE = 300, WAITING = 10;
const PURPOSE = "delegation", ACCEPT = "accept a delegation", APPROVE = "delegated approval", AGREE = "agree to a delegated approval", OUT = 130 * DAY;
export const REASONS = { owner: "the holder ended it", delegate: "the person who approves ended it", site: "it ended at the site", expired: "its end date passed", connection: "the connection ended", key: "the passkey of this connection is gone", recovery: "one of the accounts is being recovered", handle: "one of the handles was given up", not_taken: "the site did not take it", removed: "the holder took this person out of everything", left: "the person who approves left everything of the holder", off: "the provider turned this off" };

/** Every problem with the option `delegates`, in words. */
export function delegateProblems(o) {
  if (!isObject(o) || !only(o, ["review", "wait", "team"]) || typeof o.review !== "function") return ['delegates: { review }, a function that gets { clientId, host, tool, hash } and answers "never", "sensitive" or "ordinary"'];
  return [...(o.wait === undefined || (Number.isInteger(o.wait) && o.wait >= 0 && o.wait <= 25_000) ? [] : ["delegates.wait: 0 to 25000 milliseconds"]), ...(o.team === undefined || typeof o.team === "boolean" ? [] : ["delegates.team: true or false"])];
}

/** Everything that the holder and this person asked or signed before now is over. One write says it (0019, 6). */
const outId = (ownerId, to) => sha256(JSON.stringify([ownerId, to]));
async function markOut(store, now, ownerId, to) {
  const id = outId(ownerId, to), o = { group: ownerId, expiresAt: now() + OUT };
  for (let n = 0; n < 20; n++) { const held = await store.get("delegate-out", id), v = { at: Math.max(now(), held?.value.at ?? 0) }; if (held ? await store.replace("delegate-out", id, held.version, v, o) : await store.create("delegate-out", id, v, o)) return; }
  throw new Error("this is changing too often");
}
/** The calls that one of the two people sees: the owner every one that was approved, the other person their own. */
const callsOf = async (store, r, who, s256) => (await store.list("delegated", s256, 1000)).map(({ id, value }) => ({ id, ...value })).filter(p => r.to === who ? p.to === who : p.approvedAt).sort((a, b) => b.at - a.at);
/** say: how the notice of the end stands, for the owner. */
const shownOf = (who, s256, r, say = () => "") => ({ id: s256, role: r.ownerId === who ? "owner" : "delegate", ...(r.ownerId === who ? { connectionId: r.connection, calls: r.calls.length } : {}), host: r.host, handle: r.ownerId === who ? r.toHandle : r.handle, state: r.state, why: r.why, say: r.state === "ended" ? `Ended: ${REASONS[r.why]}.${r.notice && r.ownerId === who ? ` ${say(r)}.` : ""}` : undefined, signedAt: r.signedAt, expiresAt: r.exp * 1000, endedAt: r.endedAt, changed: r.gone, ...(r.second ? { second: r.second } : {}) });

/** What the module keeps about people, read and deleted without it: a person takes it along, and it goes with them, also when the module was turned off since. */
export function delegationRecords({ store, now, issuer }) {
  const iso = t => t === undefined ? null : new Date(t).toISOString();
  const ownCalls = async (who, r, s256) => (await callsOf(store, r, who, s256)).map(p => ({ id: p.id, at: iso(p.at), status: p.status, tool: p.tool, arguments: p.args, instruction: p.instruction, approved_at: iso(p.approvedAt), approval: p.member ?? null }));
  /** What the other person typed goes with them, and so does what they never approved. What they approved stays: it is the owner's record of it. */
  async function withoutWords(who, s256) {
    for (const { id, value: v } of await store.list("delegated", s256, 10_000)) {
      if (v.to !== who) continue;
      for (let n = 0; ; n++) {
        const held = await store.get("delegated", id); if (!held) break; const { instruction: _, ...rest } = held.value;
        if (!rest.approvedAt) { await store.take("delegated", id); break; }
        if (await store.replace("delegated", id, held.version, rest, { group: s256, expiresAt: rest.keep })) break; if (n === 20) throw new Error("this is changing too often");
      }
    }
  }
  return {
    /** What there is to show a third party (9). Only for the owner: it has the texts of the site and the results. */
    async record(ownerId, s256) {
      const r = (await store.get("delegation", s256))?.value; if (r?.ownerId !== ownerId) return null;
      return { note: "The delegation is a signature made with the passkey registered for this connection, and each approval one of the passkey that it names. They do not prove whose hands it was in, what the screens showed, or a right in law. A receipt is the site's own statement.", provider: issuer, site: r.clientId, delegation_id: s256, state: r.state, ended: r.endedAt === undefined ? null : { at: iso(r.endedAt), why: r.why, notice: r.notice ? { state: r.notice.state, event: r.notice.event ?? null, acknowledgement: r.notice.ack ?? null, site_key: r.notice.siteKey ?? null } : null }, type: DELEGATION_1, delegation: r.member, key: r.ownerKey, delegate_handle: r.toHandle, ...(r.second ? { second_person_for: r.second } : {}),
        calls: (await callsOf(store, r, ownerId, s256)).map(p => ({ approval_id: p.approvalId, at: iso(p.approvedAt), status: p.status, tool: p.tool, arguments: p.args, ...(p.second ? { second_person: { handle: p.second.handle, at: iso(p.second.at), note: "as this provider recorded it: the site was not told" } } : {}), approval: p.member, result: p.answer?.text ?? null, receipt: p.answer?.jws ? { jws: p.answer.jws, checked: p.receipt?.state ?? "unchecked", site_key: p.receipt?.siteKey ?? null } : null })) };
    },
    /** The delegations with which this person approves for others, and what they asked for and approved with each: their words, and not what the site answered, which is the owner's. */
    async received(who) {
      const out = []; for (const { value: { delegation: s256 } } of await store.list("delegate-of", who, 1000)) { const r = s256 && (await store.get("delegation", s256))?.value; if (r?.to === who) out.push({ ...shownOf(who, s256, r), calls: await ownCalls(who, r, s256) }); } return out.sort((a, b) => b.signedAt - a.signedAt);
    },
    async erase(who) {
      // What others asked of this person or signed for them stays theirs, and is over. erase() of the module ended each and told the site; the mark is for what came between.
      for (const { value: v } of await store.list("delegate-of", who, 10_000)) { const x = (await store.get(v.ask ? "delegate-ask" : "delegation", v.ask ?? v.delegation))?.value; if (x?.to === who && !["void", "ended"].includes(x.state)) await markOut(store, now, x.ownerId, who); if (v.delegation && x?.to === who) await withoutWords(who, v.delegation); }
      for (let rows; (rows = await store.list("delegation", who, 200)).length;) for (const r of rows) { for (let p; (p = await store.list("delegated", r.id, 200)).length;) for (const x of p) await store.take("delegated", x.id); await store.take("delegate-of", r.id); await store.take("delegation", r.id); }
      for (const kind of ["delegate-ask", "delegate-of", "delegate-out", "delegation-line"]) for (let rows; (rows = await store.list(kind, who, 200)).length;) for (const r of rows) { if (kind === "delegate-ask") await store.take("delegate-of", `ask:${r.id}`); await store.take(kind, r.id); }
    },
  };
}

/** off: the module is turned off now. Then nothing is asked, approved or sent, and what it made is still ended and told to the sites. */
export function createDelegations({ store, now, issuer, keys, sites, connections, agents, fetch, onError, emit, limit, field, engine, recovering, verify, ownKeys, localOrigin }, { review, wait = 25 * SECOND, team = false, off = false }) {
  const kept = delegationRecords({ store, now, issuer }), seconds = () => Math.floor(now() / 1000), statementOf = r => JSON.parse(Buffer.from(r.member.statement, "base64url"));
  const read = async s256 => (await store.get("delegation", s256))?.value;
  const options = r => ({ group: r.ownerId, expiresAt: r.exp * 1000 + KEEP });
  /** Compare and swap on one record. fn answers the new value, or undefined to leave it. */
  async function swap(kind, id, fn, more) {
    for (let n = 0; n < 20; n++) { const held = await store.get(kind, id), next = held && fn(held.value); if (!next) return null; if (await store.replace(kind, id, held.version, next, more(next))) return next; }
    throw new Error("this is changing too often");
  }
  const change = (s256, fn) => swap("delegation", s256, fn, options);
  /** What an action is, by your own classification. Anything but the two words that allow it means never (6). */
  async function kindOf(clientId, tool) {
    try { const k = await review({ clientId, host: new URL(clientId).host, tool: structuredClone(tool), hash: sha256(stable(tool)) }); return ["sensitive", "ordinary"].includes(k) ? k : "never"; } catch (e) { onError(e, "review"); return "never"; }
  }
  /** Both people learn of it: identifiers and closed values. */
  const tell = async (r, s256, more) => { for (const ownerId of [r.ownerId, r.to]) await emit({ type: "delegation", ownerId, role: ownerId === r.to ? "delegate" : "owner", ...(ownerId === r.ownerId ? { connectionId: r.connection } : {}), delegationId: s256, state: r.state, ...more }); };

  // --- somebody who is out of everything of an owner (0019, 6). One record says it, so one write is enough: what was asked or signed before it is over, whoever looks first ---
  const outAt = async (ownerId, to) => to ? (await store.get("delegate-out", outId(ownerId, to)))?.value.at ?? 0 : 0;

  // --- asking the other person (5.2) ------------------------------------------------------------------------------------------
  const askOptions = a => ({ group: a.ownerId, expiresAt: a.until + DAY });
  const amendAsk = (id, fn) => swap("delegate-ask", id, fn, askOptions);
  async function connectionOf(ownerId, id) {
    const held = (await connections.get(id))?.value, c = held?.ownerId === ownerId ? await connections.usable(id, held.grantId) : null; if (!c) throw refuse(404, "There is no such connection.");
    if (!allows(c, "delegates") || !c.act || !c.proofKey || !c.ref || !verify.siteKeyFits(c.proofKey)) throw refuse(409, "This connection was made before this existed. End it and connect the site again.");
    if (!(await sites.site(c.clientId)).delegationUrl) throw refuse(409, "This site takes no approvals of another person now.");
    return c;
  }
  /** What may be delegated on it: [{ tool, sensitive }], whole definitions. */
  async function offered(id, c) {
    const out = []; for (const { whole } of (await connections.toolsOf(id, c) ?? []).filter(t => t.whole)) { const k = await kindOf(c.clientId, whole); if (k !== "never") out.push({ tool: whole, sensitive: k === "sensitive" }); } return out;
  }
  /** The owner names the other person by handle, and the actions. */
  async function ask(ownerId, connection, handle, names) {
    const c = await connectionOf(ownerId, connection), can = await offered(connection, c), chosen = can.filter(o => names.includes(o.tool.name));
    if (!chosen.length || chosen.length > ACTIONS || chosen.length !== new Set(names).size) throw refuse(400, `Choose 1 to ${ACTIONS} actions.`);
    if (await recovering(ownerId)) throw refuse(403, "Your account is being recovered. Until that is over nothing can be delegated.");
    if (!await limit(`delegate-ask:${ownerId}`, 10, DAY)) throw refuse(429, "You asked ten times today. Try again tomorrow.");
    const agent = await agents.byHandle(String(handle ?? "").trim().toLowerCase()).catch(() => null); if (agent?.ownerId === ownerId) throw refuse(400, "That is your own account. It has to be another person’s.");
    const id = random(18), a = { ownerId, handle: c.handle, connection, grantId: c.grantId, clientId: c.clientId, host: c.host, to: agent?.ownerId ?? null, toAgentId: agent?.id ?? null, toHandle: agent?.handle ?? String(handle ?? "").slice(0, 200), tools: chosen.map(o => o.tool), state: "asked", at: Math.max(now(), await outAt(ownerId, agent?.ownerId) + 1), until: now() + 7 * DAY, wrong: 0 };
    await store.create("delegate-ask", id, a, askOptions(a));
    if (agent) { await store.create("delegate-of", `ask:${id}`, { ask: id }, { group: agent.ownerId, expiresAt: a.until + DAY }); await emit({ type: "delegation", ownerId: agent.ownerId, role: "delegate", delegationId: id, state: "asked" }); }
    return id; // nothing here says whether anybody has that handle
  }
  /** The ask, for the owner or for the person asked, and for nobody else. */
  async function askOf(who, id) {
    const a = (await store.get("delegate-ask", id))?.value; if (!a || (a.ownerId !== who && a.to !== who)) return null;
    return a.state !== "void" && (now() >= a.until || await outAt(a.ownerId, a.to) >= a.at) ? { ...a, state: "void" } : a;
  }
  /** The other person says yes, with a passkey that may approve now, and then makes the one for this alone. */
  async function accept(owner, id, assertion) {
    const a = await askOf(owner.id, id); if (a?.to !== owner.id || a.state !== "asked") throw refuse(409, "This is not waiting for you any more.");
    await verify.check(owner, ACCEPT, [id], assertion); if (await recovering(owner.id)) throw refuse(403, "Your account is being recovered. Nothing was accepted.");
    return { a, options: await verify.createOptions(owner, [PURPOSE, id], { of: `delegation ${id}`, name: `${a.handle} at ${a.host}` }) };
  }
  /** Keeps the public half, and answers the code: once, and only to this person. */
  async function makeKey(owner, id, created) {
    const a = await askOf(owner.id, id); if (a?.to !== owner.id || a.state !== "asked") throw refuse(409, "This is not waiting for you any more.");
    const key = await verify.created(owner, [PURPOSE, id], created), c = (await connections.get(a.connection))?.value; if (await recovering(owner.id)) throw refuse(403, "Your account is being recovered. Nothing was accepted.");
    if (!connections.live(c) || c.grantId !== a.grantId) throw refuse(409, "The connection ended meanwhile.");
    if (!await ownKeys.claim(c, key.jwk)) throw refuse(403, "That passkey is in use for something else. Make a new one.");
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""), cnf = { type: "webauthn-1", rp_id: key.rp_id, origin: key.origin, credential_id: key.credential_id, jwk: key.jwk };
    if (!await amendAsk(id, x => x.state === "asked" ? { ...x, state: "accepted", cnf, delegateId: `d_${random(18)}`, code: sha256(`${id}\n${code}`), wrong: 0, until: now() + DAY } : undefined)) throw refuse(409, "This is not waiting for you any more.");
    await emit({ type: "delegation", ownerId: a.ownerId, role: "owner", connectionId: a.connection, delegationId: id, state: "accepted" });
    return { a, code };
  }
  const drop = async (who, id) => { const a = await askOf(who, id); if (!a) return false; await store.take("delegate-of", `ask:${id}`); return !!await amendAsk(id, x => ({ ...x, state: "void" })); };
  /** The code that the other person said, outside of here. Answers "right", "wrong" or "void". */
  async function tryCode(ownerId, id, code) {
    let said = "void", voided = null;
    await amendAsk(id, x => {
      voided = null; if (x.ownerId !== ownerId || x.state !== "accepted" || now() >= x.until) { said = "void"; return undefined; }
      if (sha256(`${id}\n${String(code ?? "").replace(/[\s-]/g, "").toUpperCase()}`) === x.code) { said = "right"; return undefined; }
      said = x.wrong + 1 >= WRONG ? "void" : "wrong"; if (said === "void") voided = x; return { ...x, wrong: x.wrong + 1, ...(said === "void" ? { state: "void" } : {}) };
    });
    if (voided) await emit({ type: "delegation", ownerId: voided.to, role: "delegate", delegationId: id, state: "void" });
    return said;
  }

  // --- what the owner signs (5.1, 5.3) ----------------------------------------------------------------------------------------
  const summaryOf = d => { const all = [...`Until ${timeText(d.exp).slice(0, 16).replace("T", " ")} UTC, another person whom the holder of this account named may approve these actions, one by one, without the holder: ${d.actions.map(a => a.tool.name + (a.sensitive_allowed ? " (also when sensitive)" : "")).join(", ")}.`.toWellFormed()]; return all.length <= 1000 ? all.join("") : `${all.slice(0, 997).join("")}...`; };
  /** Builds the statement when the signing screen opens, with the right code typed. sensitive: the names that the owner marked. second: those that need a second person (0019, 5). */
  async function prepare(owner, id, code, { days, sensitive, second = [] }) {
    const said = await tryCode(owner.id, id, code); if (said !== "right") return { said };
    const a = await askOf(owner.id, id), c = await connectionOf(owner.id, a.connection); if (c.grantId !== a.grantId) throw refuse(409, "The connection changed. Ask again.");
    if (await recovering(owner.id) || await recovering(a.to)) throw refuse(403, "One of the two accounts is being recovered. Nothing can be delegated now.");
    if (!Number.isInteger(days) || days < 1 || days * 86_400 > DELEGATION_LIFE) throw refuse(400, "It lasts 1 to 90 days.");
    if (second.length && (!team || !second.every(n => a.tools.some(t => t.name === n)))) throw refuse(400, "A second person can only be asked for these actions.");
    const can = await offered(a.connection, c), t = seconds(), actions = a.tools.map(tool => { const o = can.find(o => same(o.tool, tool)); if (!o) throw refuse(409, "The site changed one of these actions. Ask again."); if (o.sensitive && !sensitive.includes(tool.name)) throw refuse(400, `${tool.name} is sensitive. Mark it, or ask again without it.`); return { tool, sensitive_allowed: sensitive.includes(tool.name) }; });
    const d = { type: SIGNED.delegation.type, iss: issuer, aud: c.clientId, sub: c.sub, connection: c.ref, delegate: { id: a.delegateId, cnf: a.cnf }, actions, iat: t, exp: t + days * 86_400, nonce: random(16) }, full = { ...d, summary: summaryOf(d) }, raw = encode(full);
    if (raw.length > MAX_STATEMENT) throw refuse(400, "These actions are too long to sign together. Choose fewer."); if (!delegationOf(raw, localOrigin)) throw refuse(400, "One of these actions cannot be signed.");
    const s256 = s256Of(raw); return { said, a, d: full, s256, second, connection: c, options: await verify.statement(owner, PURPOSE, [id, s256], c.proofKey, raw, { second }, "delegation") };
  }
  async function sign(owner, id, s256, assertion) {
    const a = await askOf(owner.id, id); if (a?.ownerId !== owner.id || a.state !== "accepted") throw refuse(409, "That acceptance is over. Ask again.");
    const c = await connectionOf(owner.id, a.connection), { statement, second } = await verify.check(owner, PURPOSE, [id, String(s256)], assertion, c.proofKey), raw = bytesOf(statement), d = delegationOf(raw, localOrigin), t = seconds();
    if (!d || s256Of(raw) !== s256 || t - d.iat > LIFE) throw refuse(403, "That screen was too old. Nothing was signed.");
    if (await recovering(owner.id) || await recovering(a.to)) throw refuse(403, "One of the two accounts is being recovered. Nothing was signed.");
    const { authenticatorData, clientDataJSON, signature } = JSON.parse(assertion), member = { statement: raw.toString("base64url"), authenticatorData, clientDataJSON, signature };
    if (d.delegate.id !== a.delegateId || delegationProblem(member, { issuer, clientId: c.clientId, sub: c.sub, ref: c.ref, key: c.proofKey, others: await ownKeys.othersOf(c), localOrigin }, t)) throw refuse(403, "Nothing was signed: it does not hold on this connection.");
    const can = await offered(a.connection, c); if (!d.actions.every(x => can.some(o => same(o.tool, x.tool)))) throw refuse(409, "The site changed one of these actions. Nothing was signed.");
    const r = { ownerId: owner.id, connection: a.connection, grantId: c.grantId, clientId: c.clientId, host: c.host, handle: c.handle, sub: c.sub, ref: c.ref, to: a.to, toAgentId: a.toAgentId, toHandle: a.toHandle, member, key: thumbprint(c.proofKey.jwk), ownerKey: c.proofKey, exp: d.exp, state: "pending", told: false, gone: [], calls: [], askedAt: a.at, signedAt: now(), ...(second?.length ? { second } : {}) }, most = team ? (await sites.site(c.clientId)).delegatesMost : AT_ONCE;
    if (!await telling.reserve(r, s256, most)) throw refuse(409, `This connection has ${most === AT_ONCE ? "three" : most} already. End one first.`);
    if (!await store.take("delegate-ask", id)) { await telling.free(r, s256); throw refuse(409, "That was signed already."); }
    // What hangs on it exists before it, and does nothing if this write does not come: a stop in between would leave one that the other person does not see, or that no site is ever told of.
    await store.create("delegate-of", s256, { delegation: s256 }, { group: a.to, expiresAt: options(r).expiresAt });
    for (const [what, at] of [["watch", now() + HOUR], ["created", now() + LEAD]]) await queue.add(`${what}:${s256}`, { what, s256, clientId: r.clientId }, at);
    if (!await store.create("delegation", s256, r, options(r))) throw new Error("that delegation exists");
    await store.take("delegate-of", `ask:${id}`); if (await outAt(r.ownerId, r.to) >= r.askedAt) await end(s256, "removed"); // taken out while this was being signed
    await add("created", s256); await within(kick(`created:${s256}`), wait);
    return s256;
  }

  // --- how it stands, and its end (8) -------------------------------------------------------------------------------------------
  /** Any of the two people, from any session, in one step. No hold, store of the site or lost network stops it. */
  async function end(s256, why, { knows = false } = {}) {
    const r = await read(s256); if (!r || r.state === "ended") return false;
    if (r.told && !knows) await add("end", s256, now() + LEAD).catch(e => onError(e, "delegation"));
    const next = await change(s256, x => x.state === "ended" ? undefined : { ...x, state: "ended", why, endedAt: now(), notice: telling.noticeOf(x, knows) });
    if (next) try {
      await telling.free(next, s256); await tell(next, s256, { why });
      for (const { id, value: p } of await store.list("delegated", s256, 1000)) if (p.status === "open") await settle(id, "open", "cancelled", { why: "ended" }); else if (p.status === "approved") await settle(id, "approved", p.attempts ? "unknown" : "not_sent", { why: "ended" });
      if (next.notice) { await add("end", s256); kick(`end:${s256}`); }
    } catch (e) { onError(e, "delegation"); }
    return !!next;
  }
  /** As it stands now: what ends it by itself is written here, whoever looks first. */
  async function current(s256) {
    const r = await read(s256); if (!r || r.state === "ended") return r; const over = async (why, knows) => { await end(s256, why, { knows }); return read(s256); };
    if (now() >= r.exp * 1000) return over("expired", true);
    if (await outAt(r.ownerId, r.to) >= (r.askedAt ?? r.signedAt)) return over("removed");
    const c = await connections.usable(r.connection, r.grantId); if (!c) return over("connection", true);
    if (!c.proofKey || thumbprint(c.proofKey.jwk) !== r.key) return over("key");
    const agent = await agents.byId(r.toAgentId); if (!agent || agent.ownerId !== r.to || agent.handle !== r.toHandle) return over("handle");
    if (await recovering(r.ownerId) || await recovering(r.to)) return over("recovery");
    return r;
  }
  const ofConnection = async (ownerId, connection, grantId) => (await store.list("delegation", ownerId, 10_000)).filter(({ value: r }) => r.connection === connection && r.grantId === grantId && r.state !== "ended");
  /** The first difference takes an action out for good, whoever read the list (6). */
  async function compare(id, c, { tools, complete }) {
    for (const { id: s256, value: r } of await ofConnection(c.ownerId, id, c.grantId)) {
      const gone = statementOf(r).actions.map(a => a.tool).filter(t => { const n = tools.filter(x => x?.name === t.name); return n.length ? n.length > 1 || !same(n[0], t) : complete; }).map(t => t.name).filter(n => !r.gone.includes(n));
      if (!gone.length) continue; const next = await change(s256, x => x.state === "ended" ? undefined : { ...x, gone: [...new Set([...x.gone, ...gone])] });
      if (next) { await tell(next, s256, { changed: true }); for (const { id: p, value: v } of await store.list("delegated", s256, 1000)) if (v.status === "open" && gone.includes(v.tool)) await settle(p, "open", "cancelled", { why: "tool_changed" }); }
    }
  }

  // --- what the other person asks for and approves (6). Records of a kind of their own: nothing of the owner, of a site or of an agent is ever among them ---
  const callOptions = p => ({ group: p.s256, expiresAt: p.keep });
  async function settle(id, from, status, more = {}) { return swap("delegated", id, p => p.status === from ? { ...p, ...more, status, ...(["open", "approved"].includes(status) ? {} : { endedAt: now() }) } : undefined, callOptions); }
  const amend = (id, more) => swap("delegated", id, p => ({ ...p, ...(typeof more === "function" ? more(p) : more) }), callOptions);
  /** The delegation, if this person is its delegate and it can be used. */
  async function acting(who, s256) { const r = await read(s256); if (r?.to !== who) throw refuse(404, "There is nothing at this address."); const v = await current(s256); if (v?.state !== "active") throw refuse(409, v?.state === "pending" ? "The site has not taken it yet." : "This ended."); return v; }
  /** Only the actions of the delegation. This is all that a model which reads for this person may be given. */
  async function tools(who, s256) {
    const r = await acting(who, s256), out = []; for (const a of statementOf(r).actions) { if (r.gone.includes(a.tool.name)) continue; const k = await kindOf(r.clientId, a.tool); if (k === "never" || (k === "sensitive" && !a.sensitive_allowed)) continue; out.push({ tool: a.tool, sensitive: k === "sensitive" }); } return out;
  }
  /** Prepares one call for the other person to look at. instruction: what that person typed here, word for word. It can do nothing else. */
  async function propose(who, s256, { tool, args, instruction }) {
    const r = await acting(who, s256); if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 4000) throw refuse(400, "An instruction is needed, of at most 4,000 characters.");
    const c = await connections.usable(r.connection, r.grantId), o = (await tools(who, s256)).find(o => o.tool.name === tool); if (!c || !o) throw refuse(403, "That action is not one that you may approve.");
    const { found, value } = await engine.fit(c, r.connection, tool, args); if (!same(found.whole, o.tool)) throw refuse(409, "The site changed this action.");
    const hold = await field?.stops(r.connection, c, tool); if (hold) throw field.refuseHeld(hold);
    if ((await store.list("delegated", s256, 1000)).filter(p => p.value.status === "open" && p.value.until > now()).length >= WAITING) throw refuse(429, "Ten are waiting already."); if (!await limit(`delegated:${s256}`, 60, HOUR)) throw refuse(429, "Too many. Try again in an hour.");
    const id = random(18), p = { s256, to: who, ownerId: r.ownerId, connection: r.connection, tool, title: o.tool.title, description: o.tool.description, args: value, instruction, sensitive: o.sensitive, ...(r.second?.includes(tool) ? { needsSecond: true } : {}), status: "open", at: now(), until: now() + DAY, keep: options(r).expiresAt };
    await store.create("delegated", id, p, callOptions(p)); if (p.needsSecond) for (const ownerId of await agreers(p)) await emit({ type: "delegated-call", ownerId, ...(ownerId === p.ownerId ? { connectionId: p.connection } : {}), delegationId: s256, state: "second_wanted" }); return { id };
  }

  // --- the second person (0019, 5): says yes to this very call before the one who asked for it signs. What travels is as before ---
  /** As whom this person may be the second one for this call: { handle } of the holder, or { handle, by } of somebody who may approve the same action on this connection, by that delegation. Null for anybody else, and for the one who asked.
   *  by: that delegation and no other one. */
  async function secondOf(who, p, by) {
    const r = await read(p.s256); if (!team || !p.needsSecond || who === p.to || r?.state !== "active") return null; if (who === p.ownerId) return await recovering(who) ? null : { handle: r.handle };
    for (const { id, value: x } of await ofConnection(p.ownerId, p.connection, r.grantId)) if (x.to === who && (by === undefined || id === by) && (await current(id))?.state === "active" && (await tools(who, id)).some(o => o.tool.name === p.tool)) return { handle: x.toHandle, by: id };
    return null;
  }
  /** Does the yes of this call still count? Only while what it was given under is on: somebody who left and came back says it anew. */
  const agreed = async p => !p.needsSecond || (!!p.second && (p.second.who === p.ownerId || !!p.second.by) && !!await secondOf(p.second.who, p, p.second.by));
  /** Before anything is approved. A yes that does not count any more is taken off, and somebody else can agree. */
  async function needAgreed(id, p) {
    if (await agreed(p)) return; if (p.second) await swap("delegated", id, x => x.status === "open" && x.second?.who === p.second.who && x.second.at === p.second.at ? { ...x, second: undefined } : undefined, callOptions);
    throw refuse(409, p.second ? "The person who agreed may not do that any more. Somebody else has to agree. Nothing was done." : "A second person has to agree first. Nothing was done.");
  }
  const agreers = async p => { const r = await read(p.s256), all = new Set([p.ownerId, ...(await ofConnection(p.ownerId, p.connection, r.grantId)).map(x => x.value.to)]), out = []; for (const who of all) if (await secondOf(who, p)) out.push(who); return out; };
  /** A call that waits for the second person, for somebody who may be that person: { p, r }. Null for everybody else. */
  async function wanting(who, id) { const p = (await store.get("delegated", id))?.value; const as = p?.status === "open" && now() < p.until && p.needsSecond && !p.second && await secondOf(who, p); return as ? { p, as, r: await read(p.s256) } : null; }
  const agreeing = async (owner, id) => { const x = await wanting(owner.id, id); return x && { ...x, options: await verify.options(owner, AGREE, [id], { by: x.as.by }) }; };
  /** The page says by which delegation this person may agree, and the yes counts for that one: one signed before it ended is not a yes under the next. */
  async function agree(owner, id, assertion) {
    const x = await wanting(owner.id, id); if (!x) throw refuse(409, "This is not waiting for you any more."); const { by } = await verify.check(owner, AGREE, [id], assertion);
    const as = owner.id === x.p.ownerId || by ? await secondOf(owner.id, x.p, by) : null; if (!as || !await swap("delegated", id, p => p.status === "open" && !p.second ? { ...p, second: { who: owner.id, ...as, at: now() } } : undefined, callOptions)) throw refuse(409, "This is not waiting for you any more.");
    await emit({ type: "delegated-call", ownerId: x.p.to, delegationId: x.p.s256, state: "agreed" });
  }
  const decline = async (who, id) => { if (!await wanting(who, id)) throw refuse(409, "This is not waiting for you any more."); await settle(id, "open", "cancelled", { why: "second" }); };
  /** What waits for this person as the second one. */
  async function toAgree(who) {
    if (!team) return []; const lines = new Map(), out = [], mine = [...(await store.list("delegation", who, 10_000)).map(x => x.id), ...(await store.list("delegate-of", who, 1000)).map(x => x.value.delegation).filter(Boolean)];
    for (const s256 of new Set(mine)) { const r = await current(s256); if (r?.state === "active") lines.set(`${r.connection}:${r.grantId}`, r); }
    for (const l of lines.values()) for (const { id: s256, value: r } of await ofConnection(l.ownerId, l.connection, l.grantId)) for (const { id, value: p } of await store.list("delegated", s256, 1000)) if (await wanting(who, id)) out.push({ id, delegationId: s256, host: r.host, handle: r.toHandle, tool: p.tool, args: p.args, at: p.at });
    return out.sort((a, b) => b.at - a.at);
  }
  /** One of them, for the person who asked for it, or for the owner once it was approved: that is what the owner is told of (7.3). */
  async function get(who, id) {
    const p = (await store.get("delegated", id))?.value, r = p && await read(p.s256); if (!r || !((p.to === who && r.to === who) || (r.ownerId === who && p.approvedAt))) return null;
    if (p.status === "open" && now() >= p.until) return await settle(id, "open", "expired") ?? get(who, id); return p;
  }
  /** What the screen needs to have it approved: the statement is built when it opens. */
  async function approval(owner, id) {
    const p = await get(owner.id, id); if (p?.to !== owner.id || p.status !== "open" || (p.needsSecond && !p.second)) return null; const r = await acting(owner.id, p.s256), o = (await tools(owner.id, p.s256)).find(o => o.tool.name === p.tool); if (!o) { await settle(id, "open", "cancelled", { why: "tool_changed" }); return null; }
    const d = statementOf(r), t = seconds(), raw = encode({ type: SIGNED.delegated.type, iss: d.iss, aud: d.aud, sub: d.sub, approval_id: random(18), delegation: p.s256, tool: o.tool, arguments: p.args, iat: t, exp: Math.min(t + APPROVAL_LIFE, d.exp), nonce: random(16) });
    if (raw.length > MAX_STATEMENT) throw refuse(400, "This is too large to be signed.");
    return { r, tool: o.tool, sensitive: o.sensitive, options: await verify.statement(owner, APPROVE, [id, p.s256], d.delegate.cnf, raw, {}, "delegated") };
  }
  const refuseIt = async (who, id) => { const p = await get(who, id); if (p?.to !== who) throw refuse(404, "There is nothing at this address."); await settle(id, "open", "refused"); };
  async function approve(owner, id, assertion) {
    const p = await get(owner.id, id); if (p?.to !== owner.id) throw refuse(404, "There is nothing at this address."); if (p.status !== "open") return;
    await needAgreed(id, p);
    let r = await acting(owner.id, p.s256); const d = statementOf(r), { statement } = await verify.check(owner, APPROVE, [id, p.s256], assertion, d.delegate.cnf);
    const { authenticatorData, clientDataJSON, signature } = JSON.parse(assertion), member = { statement: Buffer.from(statement, "base64url").toString("base64url"), authenticatorData, clientDataJSON, signature }, a = JSON.parse(bytesOf(member.statement));
    if (!(await tools(owner.id, p.s256)).some(o => o.tool.name === p.tool) || approvalProblem(member, d, p.s256, { approvalId: a.approval_id, name: p.tool, args: p.args }, seconds())) throw refuse(409, "That cannot be approved any more. Nothing was done.");
    // The definitions as they are now: what is sent is what was read on the screen.
    const c = await connections.usable(r.connection, r.grantId); if (!c) throw refuse(409, "This ended.");
    try { await engine.readTools(r.connection, r.grantId); } catch (e) { if (!e.expected) onError(e, "delegation"); throw refuse(502, "The site is out of reach. Nothing was done. Try again in a moment."); }
    r = await acting(owner.id, p.s256); if (r.gone.includes(p.tool)) throw refuse(409, "The site changed this action. Nothing was done."); const hold = await field?.stops(r.connection, c, p.tool); if (hold) throw field.refuseHeld(hold);
    await needAgreed(id, p); // again: the site took its time to answer
    await add("call", p.s256, now() + LEAD, id);
    if (!await settle(id, "open", "approved", { approvalId: a.approval_id, member, deadline: a.exp * 1000, approvedAt: now(), attempts: 0, notRun: 0, bodies: [] })) return;
    // One write on the delegation, which is a record of the owner: it is live, this call is one of it, and the owner's notice is there (7.1).
    if (!await noted(id, p.s256, a.approval_id, p.tool)) { await settle(id, "approved", "not_sent", { why: "ended" }); return; }
    justRead.set(id, now()); await within(kick(`call:${p.s256}:${id}`), wait);
  }
  /** Answers false if it ended. A call without this note never leaves. The yes of the second person is looked at once more here, after the call was written down as approved: whoever was out before that is seen. */
  async function noted(id, s256, approvalId, tool) {
    const p = (await store.get("delegated", id))?.value; if (!p || (!(await read(s256))?.calls.some(k => k.id === id) && !await agreed(p))) return false;
    const next = await change(s256, x => x.state !== "active" || x.gone.includes(tool) || x.calls.some(k => k.id === id) ? undefined : { ...x, calls: [{ id, approvalId, tool, at: now() }, ...x.calls].slice(0, 100) }), r = next ?? await read(s256);
    if (next) await emit({ type: "delegated-call", ownerId: r.ownerId, connectionId: r.connection, delegationId: s256, state: "approved" });
    return r?.state === "active" && r.calls.some(k => k.id === id);
  }
  const justRead = new Map(), within = (work, ms) => { let t; return Promise.race([work, new Promise(done => { t = setTimeout(done, ms); })]).finally(() => clearTimeout(t)); };

  // --- the call, its repeats and its receipt (7.1, 9) --------------------------------------------------------------------------
  async function stepCall({ useId: id }) {
    const p = (await store.get("delegated", id))?.value; if (!p) return; if (p.answer?.jws && !p.receipt) return checkReceipt(id, p); if (p.status !== "approved") return;
    if (off && now() < p.deadline) return { at: Math.min(now() + MINUTE, p.deadline) };
    const over = async (status, more) => void await finish(id, status, more), again = (n, after = 0) => ({ at: Math.min(now() + Math.max(waitAfter(n), after), p.deadline) });
    if (now() >= p.deadline) return over(p.attempts ? "unknown" : "not_sent", { why: "late" });
    const r = await current(p.s256); if (r?.state !== "active" || !await noted(id, p.s256, p.approvalId, p.tool)) return over(p.attempts ? "unknown" : "not_sent", { why: "ended" });
    const c = await connections.usable(r.connection, r.grantId), fresh = now() - (justRead.get(id) ?? 0) < MINUTE; justRead.delete(id); if (!c) return over(p.attempts ? "unknown" : "not_sent", { why: "ended" });
    if (!fresh) {
      try { await engine.readTools(r.connection, r.grantId); } catch (e) { if (!e.expected) onError(e, "delegation"); return again(p.attempts + 3, e.after); }
      const x = await read(p.s256); if (x?.state !== "active" || x.gone.includes(p.tool)) return over(p.attempts ? "unknown" : "not_sent", { why: "tool_changed" }); if (!p.attempts && await field?.stops(r.connection, c, p.tool)) return over("not_sent", { why: "held" });
    }
    const d = statementOf(r), nonce = p.nonce ?? random(16), params = { name: p.tool, arguments: p.args }, meta = { [APPROVAL_MEMBER]: { type: DELEGATION_1, delegation: r.member, approval: p.member }, [RECEIPT_REQUEST]: "execution-1", [NONCE]: nonce }, body = sha256(engine.bodyOf("tools/call", params, meta));
    if (!await settle(id, "approved", "approved", { nonce, attempts: p.attempts + 1, bodies: [...new Set([...p.bodies, body])] })) return;
    await field?.sending({ ownerId: r.ownerId, connection: r.connection, approvalId: p.approvalId, tool: p.tool, args: p.args }, body); let got;
    try { got = await engine.call(r.connection, c, "tools/call", params, { approval_id: p.approvalId, act: { sub: d.delegate.id } }, p.deadline, meta, { typ: "agent-delegated-call+jwt", still: async () => { const x = await read(p.s256); return x?.state === "active" && !x.gone.includes(p.tool); } }); }
    catch (e) { if (e.late || e.final) return over(p.attempts ? "unknown" : "not_sent", { why: e.late ? "late" : "ended" }); if (e.code === "too_large") return over("unknown"); }
    const m = meaning(got); if (!m.final) { if (got?.status === 429) await settle(id, "approved", "approved", { notRun: p.notRun + 1 }); return again(p.attempts + 1, got?.after); }
    const x = m.result?._meta ?? {}, jws = x[RECEIPT], said = x[REFUSED];
    if (m.final === "site_error" && x[HELD] !== undefined && (await field?.take(r.connection, c, x, { listed: false }).catch(e => { onError(e, "delegation"); }))?.fresh) await engine.sooner(r.connection, r.grantId);
    if (m.final === "site_error" && said === "ended") await finish(id, "refused", evidence(m, jws, said)).then(() => end(p.s256, "site", { knows: true }));
    else await finish(id, m.final === "refused" && p.attempts > p.notRun ? "unknown" : m.final === "site_error" && typeof said === "string" ? "refused" : m.final, evidence(m, jws, said));
    const kept = (await store.get("delegated", id))?.value; return kept?.answer?.jws && !kept.receipt ? checkReceipt(id, kept) : undefined;
  }
  const evidence = (m, jws, said) => ({ answer: { text: m.result ? resultText(m.result).slice(0, 64 * 1024) : undefined, isError: m.final === "site_error", said: typeof said === "string" ? said.slice(0, 40) : undefined, jws: typeof jws === "string" && jws.length <= MAX_RECEIPT ? jws : undefined, at: now() }, ...(m.result && typeof jws !== "string" ? { receipt: { state: "missing" } } : {}) });
  /** Once a call has an outcome it is never sent again. An answer that comes after the end is kept, and decides nothing. */
  async function finish(id, status, more = {}) {
    const done = await settle(id, "approved", status, more), p = done ?? (more.answer ? await amend(id, more) : null); if (!done) return;
    for (const ownerId of [p.ownerId, p.to]) await emit({ type: "delegated-call", ownerId, ...(ownerId === p.ownerId ? { connectionId: p.connection } : {}), delegationId: p.s256, state: status, ...(p.receipt?.state === "missing" && ownerId === p.ownerId ? { receipt: "missing" } : {}) });
  }
  async function checkReceipt(id, p) {
    const r = await read(p.s256), { jws, at, isError } = p.answer, waited = now() - at; if (!r) return; let got;
    try {
      const { kid } = decodeJwt(jws).header, siteKeys = await sites.keys(await sites.site(r.clientId), kid), siteKey = publicPart(siteKeys.find(k => k.kid === kid));
      if (siteKey || waited > HOUR) got = { ...readReceipt(jws, siteKeys, { clientId: r.clientId, issuer, sub: r.sub, approvalId: p.approvalId, approvedAt: p.approvedAt, bodies: p.bodies, tool: p.tool, args: p.args, outcome: isError ? "site_error" : "sent", evidence: { evidence: "delegated-webauthn-1", statement_sha256: sha256(bytesOf(p.member.statement)), delegation_sha256: p.s256, key_sha256: r.key } }, now()), siteKey };
    } catch (e) { if (!e.expected || waited > DAY) got = { state: "invalid", why: e.expected ? "keys" : "form" }; }
    if (!got) return { at: now() + Math.min(HOUR, Math.max(2 * SECOND, waited)) };
    await amend(id, { receipt: got }); if (got.state !== "valid" || got.conflict) await emit({ type: "delegated-call", ownerId: r.ownerId, connectionId: r.connection, delegationId: p.s256, state: p.status, receipt: got.state });
  }

  // --- the work that outlives a request ------------------------------------------------------------------------------------------
  async function step(job) {
    if (job.what === "created") return off ? createdOff(job, now, { read, end }) : telling.tellCreated(job, id => queue.run(id)); if (job.what === "end") return telling.tellEnded(job); if (job.what === "call") return stepCall(job);
    const r = await current(job.s256); if (!r) return; if (r.state === "ended") { if (r.notice && !r.notice.over && now() < r.notice.until) await add("end", job.s256); return; } const at = Math.min(now() + HOUR, r.exp * 1000); return off ? whileOff(job, now, at, () => end(job.s256, "off")) : { at, off: undefined };
  }
  const queue = createQueue({ store, kind: "delegation-job", now, step, onError, lane: async v => sites.domainOf(v.clientId) });
  async function add(what, s256, at = now(), useId) { const r = await read(s256); if (r) await queue.add(useId ? `${what}:${s256}:${useId}` : `${what}:${s256}`, { what, s256, clientId: r.clientId, ...(useId ? { useId } : {}) }, at); }
  const kick = id => queue.run(id).catch(e => onError(e, "delegation"));
  const sentSince = async (s256, since) => (await store.list("delegated", s256, 1000)).filter(({ value: p }) => p.approvalId && p.attempts > 0 && p.approvedAt >= since).sort((a, b) => b.value.approvedAt - a.value.approvedAt);
  const telling = createTelling({ noun: "delegation", urlOf: s => s.delegationUrl, created: "urn:agent-handle:event:delegation-created", ended: "urn:agent-handle:event:delegation-ended", ack: "agent-delegation-ack+jwt", store, now, issuer, keys, sites, connections, fetch, onError, emit,
    record: { read, change, end, list: ownerId => store.list("delegation", ownerId, 10_000), sent: async (s256, since) => (await sentSince(s256, since)).slice(0, 50).map(p => p.value.approvalId), taken: async s256 => { const next = await change(s256, x => x.state === "pending" ? { ...x, state: "active" } : undefined); if (next) await tell(next, s256); } } });
  telling.through(add);

  const shown = (who, s256, r) => shownOf(who, s256, r, telling.say);
  /** The delegation, for one of its two people. */
  const mine = async (who, s256) => { const r = await read(s256); return r && (r.ownerId === who || r.to === who) ? current(s256) : null; };
  /** One step, by either of the two: everything that this person may approve for this holder ends, at every site, and what was asked of them too (0019, 6). id: any delegation or ask between them. Answers how many ended. */
  async function remove(who, id) {
    const x = await read(id) ?? (await store.get("delegate-ask", id))?.value; if (!team || !x?.to || (x.ownerId !== who && x.to !== who)) return false; const { ownerId, to } = x; let n = 0;
    await markOut(store, now, ownerId, to); // from here on it is over, also if this process stops now
    for (const a of await store.list("delegate-ask", ownerId, 10_000)) if (a.value.to === to) await drop(ownerId, a.id);
    for (const { id: s256, value: r } of await store.list("delegation", ownerId, 10_000)) if (r.to === to && r.state !== "ended" && await end(s256, ownerId === who ? "removed" : "left")) n++;
    return n;
  }
  /** Who did what: each call that somebody approved for this holder, at every site, newest first (0019, 7). As long as each delegation is kept. */
  async function log(ownerId) {
    const out = []; for (const { id: s256, value: r } of await store.list("delegation", ownerId, 10_000)) for (const { id, value: p } of await store.list("delegated", s256, 1000)) if (p.approvedAt) out.push({ id, delegationId: s256, host: r.host, handle: r.toHandle, tool: p.tool, args: p.args, at: p.approvedAt, status: p.status, ...(p.second ? { second: { handle: p.second.handle, at: p.second.at } } : {}), ...(p.receipt ? { receipt: p.receipt.state } : {}) });
    return out.sort((a, b) => b.at - a.at);
  }
  /** Each person who may approve something for this holder now, with all of it. */
  async function people(ownerId) {
    const out = new Map(); for (const { id, value } of await store.list("delegation", ownerId, 10_000)) { const r = value.state === "ended" ? null : await current(id); if (!r || r.state === "ended") continue; const p = out.get(r.to) ?? { id, handle: r.toHandle, may: [] }; p.may.push({ id, host: r.host, state: r.state, expiresAt: r.exp * 1000, tools: statementOf(r).actions.map(a => a.tool.name).filter(n => !r.gone.includes(n)), second: r.second ?? [] }); out.set(r.to, p); }
    return [...out.values()];
  }
  return {
    team, agreeing, agree, decline, toAgree, remove, log, people, ACCEPT, connectionOf, offered, ask, askOf, accept, makeKey, drop, prepare, sign, mine, shown, statementOf, unconfirmedText: telling.unconfirmedText, tools, propose, get, approval, approve, refuse: refuseIt, compare, kindOf,
    /** What is asked of this person or by them, and the delegations of both kinds. */
    async list(who) {
      const own = (await store.list("delegation", who, 10_000)).map(r => r.id), of = await store.list("delegate-of", who, 1000), out = [];
      for (const s256 of new Set([...own, ...of.map(r => r.value.delegation).filter(Boolean)])) { const r = await mine(who, s256); if (r) out.push(shown(who, s256, r)); } return out.sort((a, b) => b.signedAt - a.signedAt);
    },
    async asks(who) { const ids = [...(await store.list("delegate-ask", who, 100)).map(r => r.id), ...(await store.list("delegate-of", who, 1000)).map(r => r.value.ask).filter(Boolean)], out = []; for (const id of new Set(ids)) { const a = await askOf(who, id); if (a && a.state !== "void") out.push({ id, role: a.ownerId === who ? "owner" : "delegate", host: a.host, handle: a.ownerId === who ? a.toHandle : a.handle, state: a.state }); } return out; },
    end: async (who, s256) => { const r = await read(s256); return r && (r.ownerId === who || r.to === who) ? end(s256, r.ownerId === who ? "owner" : "delegate") : false; },
    /** The calls: the owner sees every one that was approved, the other person their own. */
    calls: async (who, s256) => { const r = await read(s256); if (!r || (r.ownerId !== who && r.to !== who)) return []; return callsOf(store, r, who, s256); },
    connectionEnded: async (id, c) => { for (const x of await ofConnection(c.ownerId, id, c.grantId)) await end(x.id, "connection", { knows: true }); },
    shownUntil: telling.shownUntil,
    sentOf: async (ownerId, connection, grantId, since) => { const out = []; for (const { id, value: r } of await store.list("delegation", ownerId, 10_000)) if (r.connection === connection && r.grantId === grantId) out.push(...(await sentSince(id, since)).map(({ value: p }) => ({ approvalId: p.approvalId, tool: p.tool, at: p.approvedAt, delegationId: id, ran: ["valid", "differs"].includes(p.receipt?.state) && p.receipt.status === "done" }))); return out; },
    /** What there is to show a third party (9). Only for the owner: it has the texts of the site and the results. */
    record: kept.record,
    async erase(who) {
      for (const s of await this.list(who)) await end(s.id, s.role); // of both kinds: for the other person it is over too
      for (const { value: v } of await store.list("delegate-of", who, 10_000)) if (v.ask) await drop(who, v.ask);
      await kept.erase(who);
    },
    tick: queue.tick, pull: queue.pull,
  };
}
