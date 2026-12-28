// Actions that an agent of the owner asks for (proposal 0005; only with `starts`, and only on a connection of 0.2).
//
// An agent reads pages and mail that others wrote, so assume that it asks on behalf of an attacker. It picks an action
// from your catalogue with closed values, and gets an address and a closed state. Nothing here approves: the address only
// opens the screen where the owner decides with a passkey, and whoever else opens it sees nothing.
//
// Everything about one person is one record: the agents, their helpers, the permissions and the places of what waits. So
// turning something off is a single atomic write, also for what a helper is asking at that very moment.
import { createHmac } from "node:crypto";
import { decodeJwt, random, sha256, signingKeys, thumbprint, verifiedBy } from "./jose.mjs";
import { parseStrict, stable } from "./schema.mjs";
import { allows } from "./versions.mjs";
import { markOf } from "./same.mjs";
import { argumentsOf, catalogueProblems, covers, shownOf, toolHash } from "./catalogue.mjs";
import { refuse } from "./sites.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The maximums of 0005, section 8. You can only lower them. */
export const START_LIMITS = { perGrant: 3, perOwner: 5, perDay: 10, refusals: 3 };
/** What ended for a reason that is not the agent's nor the owner's says nothing about whether the owner wanted it. */
const NO_ONES = ["tool_changed", "made_room", "connection_ended", "maybe_done"];
const AGENTS = 10, HELPERS = 5, REQUESTS_PER_HOUR = 60, REQUEST = "agent-proposal-request+jwt";
const NAME = /^[\w .-]{1,40}$/, ID = /^[\w.:-]{1,64}$/;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), only = (v, names) => isObject(v) && Object.keys(v).every(k => names.includes(k));

export function startsProblems(o) {
  if (!isObject(o)) return ["starts: { catalogue: [...] }"];
  const list = catalogueProblems(o.catalogue);
  if (o.limits !== undefined && !(only(o.limits, Object.keys(START_LIMITS)) && Object.entries(o.limits).every(([k, v]) => Number.isInteger(v) && v >= 1 && v <= START_LIMITS[k]))) list.push(`starts.limits: whole numbers from 1 up to ${JSON.stringify(START_LIMITS)}`);
  return list;
}

/** What the agent is told, from a closed list. `unknown` is never a "no": it may have been done. */
const stateOf = p => ({ pending: "pending", approved: "approved", sent: "answered", site_error: "answered_with_error", unknown: "unknown" })[p.status] ?? (p.approvedAt === undefined ? "not_approved" : "not_run");
class Refused extends Error {}
const no = code => { throw new Refused(code); };

export function createStarts({ store, now, issuer, path, key, connections, limit, emit, onError, actions, field }, { catalogue, limits }) {
  const most = { ...START_LIMITS, ...limits }, mac = text => createHmac("sha256", key).update(text).digest("base64url").slice(0, 22);
  const entries = catalogue.map(entry => ({ entry, hash: sha256(stable(entry)) }));
  const responsibleOf = ownerId => `own_${mac(`owner\n${ownerId}`)}`, issId = iss => sha256(`iss\n${iss}`);
  const urlOf = id => `${issuer}${path}/proposals/${id}`;

  // --- the one record of a person --------------------------------------------------------------------
  const idOf = ownerId => sha256(`starts\n${ownerId}`), blank = ownerId => ({ ownerId, agents: {}, on: {}, open: [], used: [], noticeAt: 0 });
  const strike = (v, permission) => { const on = v.on[permission]; if (!on) return v; const n = on.no + 1; return { ...v, on: { ...v.on, [permission]: { ...on, no: n, ...(n >= most.refusals ? { paused: true } : {}) } } }; };
  /** What ran out of time frees its place and counts as not approved; who ran out of time is gone, with all that hangs from it. */
  function tidy(v) {
    const late = v.open.filter(x => x.until <= now()), gone = id => { const a = v.agents[id]; return !a || a.until <= now() || (a.parent !== undefined && (!v.agents[a.parent] || v.agents[a.parent].until <= now())); };
    // A place whose proposal was never made, because the process stopped in between, costs nothing.
    const never = new Set(late.filter(x => x.making).map(x => x.id)), next = { ...v, open: v.open.filter(x => x.until > now()), used: v.used.filter(x => x.at > now() - DAY && !never.has(x.id)), agents: Object.fromEntries(Object.entries(v.agents).filter(([id]) => !gone(id))), on: Object.fromEntries(Object.entries(v.on).filter(([, p]) => !gone(p.agent))) };
    return late.reduce((r, x) => x.held || x.making ? r : strike(r, x.permission), next); // whoever could not approve it did not refuse it
  }
  const read = async ownerId => tidy((await store.get("starts", idOf(ownerId)))?.value ?? blank(ownerId));
  /** fn answers the new record, or undefined to leave it. It may run several times. */
  async function change(ownerId, fn) {
    for (let n = 0; n < 60; n++) {
      const held = await store.get("starts", idOf(ownerId)), next = fn(tidy(held?.value ?? blank(ownerId))); if (!next) return null;
      if (held ? await store.replace("starts", idOf(ownerId), held.version, next, { group: ownerId }) : await store.create("starts", idOf(ownerId), next, { group: ownerId })) return next;
      if (n > 5) await new Promise(done => setTimeout(done, Math.random() * 20));
    }
    throw new Error("the agents of this person are changing too often");
  }
  /** An agent that may act now. A helper only through the one that made it. */
  function who(v, id) {
    const a = Object.hasOwn(v.agents, id) ? v.agents[id] : undefined; if (!a) return;
    const root = a.parent ?? id, parent = v.agents[root]; return { id, root, name: a.name, helper: a.parent !== undefined, a, parent, until: Math.min(a.until, parent.until), quota: Math.min(parent.perDay, most.perDay) };
  }
  const permissionId = (root, connection) => `${root}:${connection}`;
  const log = (ownerId, what) => store.create("start-log", random(12), { at: now(), ...what }, { group: ownerId, expiresAt: now() + 30 * DAY }).catch(e => onError(e, "starts"));

  // --- the agents ------------------------------------------------------------------------------------
  async function credential(ownerId, agentId, until) {
    const secret = `xas_${random(32)}`; await store.create("start-key", sha256(secret), { ownerId, agentId }, { group: ownerId, expiresAt: until }); return secret;
  }
  /**
   * Connects an agent. name: the one that the owner gave it or confirmed, which is what the approval screen shows.
   * key: a public JWK, for an agent that signs its requests; without it the answer has a secret, once. It may do nothing yet.
   */
  async function connect({ ownerId, name, days = 90, perDay = most.perDay, key: jwk }) {
    const wrong = [];
    if (typeof ownerId !== "string" || !ownerId) wrong.push("ownerId: whose agent it is");
    if (!NAME.test(name ?? "") || name.trim() !== name) wrong.push("name: at most 40 letters, digits, spaces, dots, - and _");
    if (!Number.isInteger(days) || days < 1 || days > 365) wrong.push("days: 1 to 365");
    if (!Number.isInteger(perDay) || perDay < 1 || perDay > most.perDay) wrong.push(`perDay: 1 to ${most.perDay}`);
    if (jwk !== undefined && !signingKeys([{ ...jwk, kid: "x" }]).length) wrong.push("key: a public EC P-256 key as a JWK");
    if (wrong.length) throw new Error(`The agent was not connected:\n${wrong.map(w => `  - ${w}`).join("\n")}`);
    const agentId = `agt_${random(12)}`, until = now() + days * DAY, kept = jwk && { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, kid: thumbprint(jwk) }; let why;
    const done = await change(ownerId, v => {
      const all = Object.values(v.agents); why = all.some(a => a.name.toLowerCase() === name.toLowerCase()) ? `There is an agent named ${name}. Disconnect it first.` : all.filter(a => a.parent === undefined).length >= AGENTS ? `At most ${AGENTS} agents.` : undefined;
      return why ? undefined : { ...v, agents: { ...v.agents, [agentId]: { name, at: now(), until, perDay, made: 0, ...(kept ? { jwk: kept } : {}) } } };
    });
    if (!done) throw new Error(why);
    if (kept) await store.create("start-key", issId(agentId), { ownerId, agentId }, { group: ownerId, expiresAt: until });
    await log(ownerId, { what: "connected", agent: name });
    return { agentId, name, until, ...(kept ? { iss: agentId, kid: kept.kid, responsible: responsibleOf(ownerId) } : { key: await credential(ownerId, agentId, until) }) };
  }
  /** Cancels at once what waited under something that is gone. */
  async function cancel(ownerId) { for (const id of await actions.startedPending(ownerId)) await actions.current(ownerId, id).catch(e => { if (!e.expected) throw e; }); }
  const dropKeys = async (ownerId, gone) => { if (gone.size) for (const k of await store.list("start-key", ownerId, 1000)) if (gone.has(k.value.agentId)) await store.take("start-key", k.id); };
  /** The helpers that were made under one of these permissions. They end in the write that ends it (section 6.2): turning it on again brings none of them back. */
  const helpersUnder = (v, keys) => new Set(Object.entries(v.agents).filter(([, a]) => a.parent !== undefined && (a.under ? a.under.some(k => keys.includes(k)) : keys.some(k => v.on[k]?.agent === a.parent))).map(([id]) => id));
  const without = (v, gone) => gone.size ? { ...v, agents: Object.fromEntries(Object.entries(v.agents).filter(([id]) => !gone.has(id))), open: v.open.filter(o => !gone.has(o.agent)) } : v;
  /** Takes agents away, with their helpers, permissions and keys. What a helper was waiting for counts as not approved: ending it is no way around the pause. */
  async function remove(ownerId, agentId, mine = () => true) {
    let gone, name; const done = await change(ownerId, v => {
      if (!Object.hasOwn(v.agents, agentId) || !mine(v.agents[agentId])) return; name = v.agents[agentId].name;
      gone = new Set([agentId, ...Object.entries(v.agents).filter(([, a]) => a.parent === agentId).map(([id]) => id)]); const next = without(v.open.filter(x => gone.has(x.agent) && !x.held).reduce((r, x) => strike(r, x.permission), v), gone);
      return { ...next, on: Object.fromEntries(Object.entries(next.on).filter(([, p]) => !gone.has(p.agent))) };
    });
    if (!done) return false;
    await dropKeys(ownerId, gone);
    await cancel(ownerId); await log(ownerId, { what: "disconnected", agent: name });
    return true;
  }
  /** Who has this secret: { ownerId, agentId }, or null. */
  async function byKey(secret) { const held = typeof secret === "string" && (await store.get("start-key", sha256(secret)))?.value; return held && who(await read(held.ownerId), held.agentId) ? { ownerId: held.ownerId, agentId: held.agentId } : null; }
  /**
   * Ask before you give an agent the text that sites wrote. true: it may have it, and from now on it can never be allowed to
   * ask for actions. false: it is allowed to ask, so it must not get that text (section 4).
   */
  async function readsSiteText(ownerId, agentId) {
    let answer = false; await change(ownerId, v => { const w = who(v, agentId); answer = !!w && !Object.values(v.on).some(p => p.agent === w.root); return answer && !w.parent.reads ? { ...v, agents: { ...v.agents, [w.root]: { ...w.parent, reads: true } } } : undefined; });
    return answer;
  }

  // --- what an agent may ask for ---------------------------------------------------------------------
  /** From the copies already held: the site is never asked because of an agent. */
  async function offeredOn(permission) {
    const c = await connections.usable(permission.connection, permission.grantId); if (!c?.act || !allows(c, "starts")) return [];
    const tools = await connections.toolsOf(permission.connection, c) ?? [];
    return entries.filter(({ entry }) => entry.site === c.clientId && tools.some(t => t.tool.name === entry.tool && toolHash(t.tool) === entry.hash && covers(entry, t.tool.inputSchema)))
      .map(({ entry, hash }) => ({ ref: `act_${mac(`action\n${permission.grantId}\n${entry.hash}\n${hash}`)}`, entry, permission, c }));
  }
  async function offered(v, w) {
    const mine = Object.values(v.on).filter(p => p.agent === w.root && (!w.helper || p.helpers)), all = (await Promise.all(mine.map(offeredOn))).flat();
    return w.helper ? all.filter(x => w.a.refs.includes(x.ref)) : all;
  }
  async function catalogueOf({ ownerId, agentId }) {
    const v = await read(ownerId), w = who(v, agentId); if (!w) return [];
    return (await offered(v, w)).map(x => ({ action_ref: x.ref, site: { id: `site_${mac(`site\n${x.permission.connection}`)}`, name: x.entry.name }, ...shownOf(x.entry), ...(x.permission.paused ? { paused: true } : {}) }));
  }

  const usedBy = (v, test) => v.used.filter(test).length;
  /** What the helpers of this agent may still use today. It is set aside: the agent itself cannot use it meanwhile. */
  const setAside = (v, root) => Object.entries(v.agents).filter(([, a]) => a.parent === root).reduce((n, [id, a]) => n + Math.max(0, a.perDay - usedBy(v, x => x.agent === id)), 0);

  // --- asking (section 6) ----------------------------------------------------------------------------
  /** The same action with the same values, whoever asked and under whatever connection. */
  async function before(ownerId, clientId, tool, args, but) {
    const e = await actions.before(ownerId, clientId, tool, args, but);
    if (e.waiting || e.sending !== undefined) return { refused: "already_asked" };
    // Nobody knows whether it was done. Asking again could do it twice, so only the owner can (E9 of the review of the plan).
    if (e.unknown) return { refused: "outcome_unknown" };
    if (e.no > now() - DAY && e.no > (e.at ?? 0)) return { refused: "repeated" };
    return { at: e.at };
  }
  async function answer(ownerId, id) { const p = await actions.current(ownerId, id); return { id, status: stateOf(p), url: urlOf(id) }; }

  async function ask({ ownerId, agentId, action_ref: ref, values, request_id: requestId }) {
    const v = await read(ownerId), w = who(v, agentId); if (!w) no("not_available");
    if (!await limit(`start-request:${ownerId}:${w.root}`, REQUESTS_PER_HOUR, HOUR)) no("slow_down");
    if (typeof requestId !== "string" || !ID.test(requestId) || typeof ref !== "string" || !isObject(values)) no("bad_request");
    // A repeat of the same request gives the same proposal, also after an answer that never arrived.
    const requestKey = sha256(JSON.stringify([ownerId, agentId, requestId])), print = sha256(stable([ref, values]));
    await store.create("start-request", requestKey, { print, id: random(18) }, { group: ownerId, expiresAt: now() + 30 * DAY });
    const request = (await store.get("start-request", requestKey))?.value; if (!request) no("slow_down"); if (request.print !== print) no("request_id_used");
    const { id } = request; if (await store.get("proposal", id)) return answer(ownerId, id);
    try { return await place(ownerId, w, ref, values, id); }
    catch (e) { if (!await store.get("proposal", id)) { await free(ownerId, id); await store.take("start-request", requestKey); } throw e; }
  }
  async function place(ownerId, w, ref, values, id) {
    const x = (await offered(await read(ownerId), w)).find(o => o.ref === ref); if (!x) no("not_available");
    const { entry, permission, c } = x, args = argumentsOf(entry, values); if (!args) no("bad_values");
    let fitted; try { fitted = await actions.fit(c, permission.connection, entry.tool, args); }
    catch (e) { if (!e.expected) throw e; onError(new Error(`the entry "${entry.label}" does not fit the action: ${e.message}`), "starts"); no("not_available"); }
    if (await field?.stops(permission.connection, c, entry.tool)) no("held"); // the owner could not approve it now (0010)
    const permissionKey = permissionId(w.root, permission.connection), mark = markOf(c.clientId, entry.tool, fitted.value), start = { agent: w.id, root: w.root, name: w.name, permission: permissionKey, since: permission.since, ref };
    let why, until; await change(ownerId, v => {
      const me = who(v, w.id), on = v.on[permissionKey]; until = undefined;
      why = !me || !holds(v, start) ? "not_available" : on.paused ? "paused" : undefined; if (why) return;
      until = Math.min(now() + DAY, me.until);
      if (v.open.some(o => o.id === id)) return;
      if (v.open.some(o => o.mark === mark)) { why = "already_asked"; return; }
      const used = usedBy(v, u => u.root === me.root);
      const waiting = v.open.filter(o => !o.held); // what the site holds takes no place: asking for a way out must be possible
      if (waiting.filter(o => o.grantId === permission.grantId).length >= most.perGrant || waiting.length >= most.perOwner || v.used.length >= most.perDay
        || (me.helper ? used >= me.quota || usedBy(v, u => u.agent === me.id) >= Math.min(me.a.perDay, me.quota - 1) : used + setAside(v, me.root) >= me.quota)) { why = "limit"; return; }
      return { ...v, open: [...v.open, { id, agent: me.id, permission: permissionKey, grantId: permission.grantId, mark, until: Math.min(until, now() + 5 * MINUTE), making: true }], used: [...v.used, { id, at: now(), agent: me.id, root: me.root }] };
    });
    if (why) no(why);
    // Looked at after the place is taken: whatever happens at the same time finds the place, or this finds the proposal.
    const earlier = await before(ownerId, c.clientId, entry.tool, fitted.value, id); if (earlier.refused) no(earlier.refused);
    if (await actions.noRoom(c, permission.connection, id)) no("limit"); // the cap of v0.1, 8.2 rule 8
    const made = await actions.create(id, c, permission.connection, fitted, { start: { ...start, ...(earlier.at ? { before: earlier.at } : {}) } }, until);
    await change(ownerId, v => v.open.some(o => o.id === id && o.making) ? { ...v, open: v.open.map(({ making, ...o }) => o.id === id ? { ...o, until } : { ...o, ...(making ? { making } : {}) }) } : undefined);
    if (made) { await tell(ownerId, permission.connection, id); await log(ownerId, { what: "asked", agent: w.name, host: c.host, tool: entry.tool, proposal: id }); }
    return answer(ownerId, id); // turned off, or ended, at this very moment: then it does not wait for anybody
  }
  const free = (ownerId, id) => change(ownerId, v => v.open.some(o => o.id === id) || v.used.some(u => u.id === id) ? { ...v, open: v.open.filter(o => o.id !== id), used: v.used.filter(u => u.id !== id) } : undefined);
  /** One notice in an hour, and the last one covers whatever came meanwhile. */
  async function tell(ownerId, connectionId, id) {
    let at; await change(ownerId, v => { at = undefined; if (v.noticeAt > now()) return; at = Math.max(now(), v.noticeAt + HOUR); return { ...v, noticeAt: at }; });
    if (at !== undefined) await emit({ type: "proposal", from: "agent", ownerId, ...(at > now() ? { more: true } : { connectionId, proposalId: id }) }, at);
  }
  /** Every way in goes through here: a refusal is a word from this file, never a text of a site. */
  async function guarded(ownerId, agentId, fn) {
    try { return await fn(); }
    catch (e) { if (!(e instanceof Refused)) throw e; if (e.message !== "slow_down") { const name = (await read(ownerId)).agents[agentId]?.name; if (name) await log(ownerId, { what: "refused", agent: name, why: e.message }); } return { refused: e.message }; }
  }
  const request = r => guarded(r.ownerId, r.agentId, () => only(r, ["ownerId", "agentId", "action_ref", "values", "request_id"]) ? ask(r) : no("bad_request"));
  /** Its own, and those of its helpers. */
  const status = ({ ownerId, agentId, id }) => guarded(ownerId, undefined, async () => {
    const p = who(await read(ownerId), agentId) && typeof id === "string" && (await store.get("proposal", id))?.value; if (!p || p.ownerId !== ownerId || !(p.start?.agent === agentId || p.start?.root === agentId)) no("not_found");
    return answer(ownerId, id);
  });

  /** A request that the agent signed (section 6.1). The key is the one learned when it was connected. */
  async function signed(jws) {
    const bad = { refused: "bad_signature" }; let t;
    try { if (typeof jws !== "string" || jws.length > 8192) return bad; t = decodeJwt(jws); parseStrict(Buffer.from(jws.split(".")[1], "base64url").toString("utf8")); } catch { return bad; }
    const { header, claims: x } = t, second = Math.floor(now() / SECOND);
    if (header.typ !== REQUEST || !only(x, ["iss", "responsible", "aud", "iat", "exp", "jti", "request"]) || typeof x.iss !== "string") return bad;
    const held = (await store.get("start-key", issId(x.iss)))?.value, w = held && who(await read(held.ownerId), held.agentId);
    if (!w?.a.jwk || !verifiedBy(jws, [w.a.jwk]) || x.responsible !== responsibleOf(held.ownerId) || x.aud !== issuer) return bad;
    if (![x.iat, x.exp].every(Number.isSafeInteger) || x.exp <= x.iat || x.exp - x.iat > 60 || x.iat > second + 30 || x.exp <= second || typeof x.jti !== "string" || !x.jti || x.jti.length > 200) return bad;
    if (!await store.create("start-jti", sha256(`${x.iss}\n${x.jti}`), {}, { expiresAt: (x.exp + 60) * SECOND })) return bad;
    return guarded(held.ownerId, held.agentId, () => only(x.request, ["action_ref", "values", "request_id"]) ? ask({ ...x.request, ownerId: held.ownerId, agentId: held.agentId }) : no("bad_request"));
  }

  // --- helpers ---------------------------------------------------------------------------------------
  /**
   * An agent makes a helper: some of its own actions, a part of its own quota, and an end that is not after its own. The
   * owner must have allowed helpers with the passkey. A helper makes none, and nobody widens one: end it and make another.
   */
  const delegate = r => guarded(r.ownerId, r.agentId, async () => {
    const { ownerId, agentId, actions: refs, perDay, hours = 24 } = r;
    if (!only(r, ["ownerId", "agentId", "actions", "perDay", "hours"]) || !Array.isArray(refs) || !refs.length || refs.length > 50 || !refs.every(x => typeof x === "string") || !Number.isInteger(perDay) || perDay < 1 || !Number.isInteger(hours) || hours < 1) no("bad_request");
    const v = await read(ownerId), w = who(v, agentId); if (!w || w.helper) no("not_available");
    if (!await limit(`start-request:${ownerId}:${w.root}`, REQUESTS_PER_HOUR, HOUR)) no("slow_down");
    const mine = (await offered(v, w)).filter(x => x.permission.helpers && refs.includes(x.ref)); if (!refs.every(x => mine.some(m => m.ref === x))) no("not_available");
    const under = [...new Set(mine.map(x => permissionId(agentId, x.permission.connection)))];
    const id = `agt_${random(12)}`, until = now() + hours * HOUR; let why, name; const done = await change(ownerId, now_ => {
      const me = who(now_, agentId); why = !me || !under.every(k => now_.on[k]?.helpers) ? "not_available" : until > me.until ? "too_much" : Object.values(now_.agents).filter(a => a.parent === agentId).length >= HELPERS ? "limit" : undefined; if (why) return;
      // Never all of it: a helper has less than the one that made it.
      if (usedBy(now_, u => u.root === agentId) + setAside(now_, agentId) + perDay > me.quota - 1) { why = "too_much"; return; }
      const n = me.a.made + 1; name = `Helper ${n} of ${me.name}`; // our words: the agent writes nothing that the owner reads
      return { ...now_, agents: { ...now_.agents, [agentId]: { ...me.a, made: n }, [id]: { name, parent: agentId, at: now(), until, perDay, refs: [...new Set(refs)], under } } };
    });
    if (!done) no(why);
    await log(ownerId, { what: "helper", agent: name });
    return { agentId: id, name, until, key: await credential(ownerId, id, until) };
  });
  const endHelper = ({ ownerId, agentId, helperId }) => remove(ownerId, String(helperId), a => a.parent === agentId);

  // --- what a proposal depends on ----------------------------------------------------------------------
  /** Is the permission that it was made under still there, for whoever asked? */
  function holds(v, start) {
    const w = who(v, start.agent), on = v.on[start.permission];
    return !!w && w.root === start.root && !!on && on.since === start.since && (!w.helper || (on.helpers && w.a.refs.includes(start.ref)));
  }
  const stands = async (ownerId, id, start) => { const v = await read(ownerId); return holds(v, start) && v.open.some(o => o.id === id); };
  /** Right before the approval is written: is the permission still there? It ends the count of refusals. Whoever turns it off after this looks at every action that waits, and finds this one approved or cancels it. */
  async function take(ownerId, id, start) {
    let ok; await change(ownerId, v => { ok = holds(v, start) && v.open.some(o => o.id === id); return ok ? { ...v, on: { ...v.on, [start.permission]: { ...v.on[start.permission], no: 0 } } } : undefined; });
    return ok;
  }
  /** It is not waiting any more. Several in a row without an approval pause the permission. */
  async function release(ownerId, id, status, why) {
    try { await change(ownerId, v => { const o = v.open.find(x => x.id === id); if (!o) return; const next = { ...v, open: v.open.filter(x => x !== o) }; return status === "approved" || NO_ONES.includes(why) ? next : strike(next, o.permission); }); }
    catch (e) { onError(e, "starts"); } // the place frees itself when its time runs out
  }

  /** The site holds these actions now (0010). What waits stays for the owner, and does not count against the agent if its time runs out. */
  const held = async (ownerId, ids) => { await change(ownerId, v => v.open.some(o => ids.includes(o.id) && !o.held) ? { ...v, open: v.open.map(o => ids.includes(o.id) ? { ...o, held: true } : o) } : undefined); };

  // --- turning it on and off (section 4) ---------------------------------------------------------------
  async function mine(ownerId, agentId, connectionId) {
    const w = who(await read(ownerId), agentId), c = (await connections.get(connectionId ?? ""))?.value;
    if (!w || w.helper || c?.ownerId !== ownerId || !c.act || !await connections.usable(connectionId, c.grantId)) throw refuse(404, "There is no such agent, or no such connection with actions.");
    if (!allows(c, "starts")) throw refuse(400, "This connection was made under an earlier version, where an agent cannot ask for anything. Connect the site again first.");
    if (w.parent.reads) throw refuse(400, "This agent reads what sites write, so it can never be allowed to ask for actions. Connect another one for that.");
    return { w, c, permission: { agent: agentId, connection: connectionId, grantId: c.grantId } };
  }
  /** Only the kit's own page calls this, after the passkey. */
  async function turnOn(ownerId, agentId, connectionId, grantId, helpers) {
    const { w, c } = await mine(ownerId, agentId, connectionId); if (c.grantId !== grantId) throw refuse(409, "The connection changed. Look at it again.");
    let ok, gone; await change(ownerId, was => {
      const me = who(was, agentId); ok = !!me && !me.parent.reads; if (!ok) return;
      const k = permissionId(agentId, connectionId), old = was.on[k]; gone = helpers && old?.grantId === grantId ? new Set() : helpersUnder(was, [k]); const v = without(was, gone); return { ...v, on: { ...v.on, [k]: { agent: agentId, connection: connectionId, grantId, host: c.host, since: old?.grantId === grantId ? old.since : now(), helpers, no: 0 } } };
    });
    if (!ok) throw refuse(409, "The agent changed. Look at it again.");
    await dropKeys(ownerId, gone);
    await cancel(ownerId); await log(ownerId, { what: helpers ? "on_with_helpers" : "on", agent: w.name, host: c.host });
  }
  /** Turns off one permission, those of one agent, or all. It needs no passkey, and cancels what waits. */
  async function stop(ownerId, { agentId, connectionId } = {}) {
    let gone, helpers = new Set(); await change(ownerId, v => {
      const out = Object.entries(v.on).filter(([, p]) => (agentId === undefined || p.agent === agentId) && (connectionId === undefined || p.connection === connectionId)).map(([k]) => k); gone = out.map(k => ({ agent: v.agents[v.on[k].agent]?.name, host: v.on[k].host }));
      helpers = helpersUnder(v, out); const next = without(v, helpers);
      return out.length ? { ...next, on: Object.fromEntries(Object.entries(v.on).filter(([k]) => !out.includes(k))), open: next.open.filter(o => !out.includes(o.permission)) } : undefined;
    });
    await dropKeys(ownerId, helpers);
    await cancel(ownerId); for (const g of gone) await log(ownerId, { what: "off", ...g });
    return gone.length;
  }

  /** For the owner's screens and yours. No secret is in it. */
  async function list(ownerId) {
    const v = await read(ownerId), live = new Map((await connections.list(ownerId)).map(c => [c.id, c]));
    return Object.entries(v.agents).filter(([, a]) => a.parent === undefined).map(([id, a]) => ({ agentId: id, name: a.name, since: a.at, until: a.until, perDay: Math.min(a.perDay, most.perDay), usedToday: usedBy(v, u => u.root === id), reads: !!a.reads,
      permissions: Object.values(v.on).filter(p => p.agent === id && live.get(p.connection)?.grantId === p.grantId).map(p => ({ connectionId: p.connection, host: p.host, since: p.since, helpers: p.helpers, paused: !!p.paused })),
      helpers: Object.entries(v.agents).filter(([, h]) => h.parent === id).map(([helperId, h]) => ({ agentId: helperId, name: h.name, until: Math.min(h.until, a.until), perDay: h.perDay, usedToday: usedBy(v, u => u.agent === helperId) })) }));
  }
  const records = async (ownerId, n = 100) => (await store.list("start-log", ownerId, n)).map(r => r.value);
  return { connect, disconnect: (ownerId, agentId) => remove(ownerId, agentId), byKey, readsSiteText, catalogue: catalogueOf, request, status, signed, delegate, endHelper, stop, list, records, stands, take, release, held, mine, turnOn, offeredOn, limits: most };
}
