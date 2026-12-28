// Actions: reading a site's tools, proposals, the owner's approval, and the signed call with its retries (section 8).
import { decodeJwt, random, sha256, signJwt, thumbprint } from "./jose.mjs";
import { isStorable } from "./store.mjs";
import { depth, parseStrict, problemWith, same, stable, usableTools } from "./schema.mjs";
import { typedBy } from "./pages.mjs";
import { createQueue } from "./queue.mjs";
import { isEventStream, sseReader, sseResponse } from "./sse.mjs";
import { refuse } from "./sites.mjs";
import { publicPart } from "./keys.mjs";
import { LIMITS } from "./moves.mjs";
import { keyOf, MOST } from "./playbook.mjs";
import { HELD } from "./field-rules.mjs";
import { createSame, markOf as sameMark } from "./same.mjs";
import { NONCE } from "./field-rules.mjs";
import { MAX_RECEIPT, readReceipt, RECEIPT, RECEIPT_REQUEST } from "./receipts.mjs";
import { obtain, stamped } from "./timestamp.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const LEASE = 5 * MINUTE; // more than one step of a call can take
const META = "io.modelcontextprotocol/", MCP = "2026-07-28", MAX_CALL = 15 * MINUTE, MAX_LIST = 2 * 1024 * 1024;
const PROOF = "com.xagentconnect/approval-proof", MAX_STATEMENT = 32 * 1024, STATEMENT_ROOM = 2 * 1024; // proposal 0001, 6.1

const SAY = { pending: "Waiting for you", approved: "Approved, being sent", sent: "Done", site_error: "The site reported an error", refused: "The site refused it. Nothing was run", not_sent: "Not sent",
  unknown: "Outcome unknown. The site may have done it: check there", cancelled: "Cancelled", rejected: "You refused it", expired: "Expired" };
/** Has a value an integer that JSON parsers do not keep exactly? It may not be signed (0001, section 7). */
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);

const WHY = { tool_changed: "the site changed this action", connection_ended: "the connection ended", late: "the approval ran out", list_failed: "the site’s actions could not be read again", proposals_off: "this site may no longer propose it", start_off: "this agent may no longer ask for it", replaced: "the site sent a newer one", withdrawn: "the site took it back", held: "the site holds this action for now. See the page of holds", made_room: "it made room for an action you asked for", maybe_done: "the same action was sent meanwhile and its answer was lost, so it may have been done already. Look at the site. If it was not, ask for it yourself" };
export const say = p => p.status === "sent" && p.receipt?.state === "valid" && p.receipt.status === "awaiting_confirmation" ? "Not done yet. The site waits for a confirmation there." : SAY[p.status] + (!p.why ? "." : p.status === "unknown" ? `. It was not sent again, because ${WHY[p.why]}.` : `: ${WHY[p.why]}.`);

/** The JSON-RPC response to request 1, in a JSON body or an event stream. undefined: it did not arrive. */
export function rpcAnswer(type, text) {
  if (isEventStream(type)) return sseResponse(text, 1);
  let m; try { m = JSON.parse(text); } catch { return; }
  return m && typeof m === "object" && m.id === 1 && (m.result !== undefined || m.error !== undefined) ? m : undefined;
}

/** Text only. Other kinds of content are named and not fetched. */
export const resultText = r => (Array.isArray(r.content) ? r.content : []).map(x => x?.type === "text" && typeof x.text === "string" ? x.text : `[${typeof x?.type === "string" ? x.type.slice(0, 40) : "unknown"}]`).join("\n").slice(0, 256 * 1024);

/** The wait before attempt n + 1: at least 1 second, doubling up to 60, shortened at random by up to half (8.5). */
export const waitAfter = (n, random = Math.random) => Math.max(SECOND, Math.min(60, 2 ** n) * SECOND * (1 - random() / 2));

/** What an answer means, by the table of 8.5: { final, result } or { again }. */
export function meaning(r) {
  if (!r) return { again: true };
  const { status, answer } = r;
  if (status === 200) {
    if (!answer) return { again: true }; // it broke off
    if (answer.error) return { final: "refused" };
    const { result } = answer;
    // An answer all the same, so the call is over. It does not say what happened.
    if (result === null || typeof result !== "object" || Array.isArray(result)) return { final: "unknown" };
    return (result.resultType ?? "complete") === "complete" ? { final: result.isError === true ? "site_error" : "sent", result } : { final: "refused" }; // input_required: nothing is given back
  }
  if (status === 409) return answer?.error?.data?.reason === "approval_in_progress" ? { again: true } : { final: "refused" };
  return status === 429 || status >= 500 ? { again: true } : { final: "refused" };
}

export function createActions({ path, store, issuer, name, now, keys, sites, connections, fetch, pages, respond, verify, emit, limit, allowTool, onError, experimental, moves, asks, field, starts, recordDays = 30, timestamp, listRead }) {
  // --- one signed request (8.1, 8.3) ----------------------------------------------------------------
  const same = createSame({ store, now, onError, recordDays, lateAfter: p => p.approvedAt + MAX_CALL + LEASE });
  const bodyOf = (method, params, meta) => Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { [`${META}protocolVersion`]: MCP, [`${META}clientInfo`]: { name, version: "0.1" }, [`${META}clientCapabilities`]: {}, ...meta } } }));
  // Proposal 0006: from when the check of the grant counts. The read below comes after t and before the request, so no token that leaves overstates how fresh it is.
  const checkedAt = (method, t) => experimental.checkTime && method === "tools/call" ? { authority_checked_at: t } : {};
  /**
   * until: when the approval ends. Looked at last, when all that takes time is done. typ and still are for what the owner did
   * not approve call by call (0016, 8.2; 0014, 7.1): the type of its token, and whether what allows it is still there.
   */
  async function call(id, c, method, params = {}, claims = {}, until = Infinity, meta = {}, { typ = "agent-call+jwt", still } = {}) {
    const s = await sites.site(c.clientId), url = s.mcpUrl; // from metadata that is never older than 24 hours
    if (!url) throw Object.assign(new Error("the site offers no actions now"), { final: true });
    const body = bodyOf(method, params, meta);
    const t = Math.floor(now() / 1000), target = new URL(url); target.search = target.hash = "";
    const token = await signJwt(keys.current(), typ, { iss: issuer, aud: c.clientId, sub: c.sub, iat: t, exp: t + 60, jti: random(18), htm: "POST", htu: target.href, body_sha256: sha256(body), ...checkedAt(method, t), ...claims });
    if (!await connections.usable(id, c.grantId)) throw Object.assign(new Error("the connection ended"), { final: true });
    if (still && !await still()) throw Object.assign(new Error("what allowed the call ended"), { final: true });
    if (now() >= until) throw Object.assign(new Error("the approval ran out"), { late: true });
    const read = sseReader(1), r = await fetch(url, { method: "POST", body, timeout: 30 * SECOND, limit: 256 * 1024, onText: (piece, headers) => isEventStream(headers.get("content-type")) && !!read(piece),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": MCP, "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}) } });
    const after = r.headers.get("retry-after"), seconds = after === null ? 0 : /^\d{1,9}$/.test(after.trim()) ? Number(after) : Math.max(0, (Date.parse(after) - now()) / SECOND) || 0;
    return { status: r.status, answer: rpcAnswer(r.headers.get("content-type"), r.text), after: seconds * SECOND, length: r.text.length, receipts: s.receipts };
  }

  // --- the site's tools (8.1) -----------------------------------------------------------------------
  /** Reads every page and keeps the copy. Never called because a proposal was made, shown or refused: the site would learn of it. */
  async function readTools(id, grantId, { seen } = {}) {
    const c = await connections.usable(id, grantId); if (!c) throw new Error("the connection ended");
    const all = [], asked = now(), stop = asked + MINUTE; let cursor, length = 0, said, complete = false;
    for (let page = 0; page < 50 && all.length < 50; page++) {
      if (now() > stop) throw new Error("the site takes too long");
      const r = await call(id, c, "tools/list", cursor === undefined ? {} : { cursor }), { final, result } = meaning(r);
      if ((length += r.length) > MAX_LIST) throw new Error("the site’s list is too long");
      if (final !== "sent" || !Array.isArray(result.tools)) throw Object.assign(new Error("the site did not answer with its tools"), { after: r.after });
      all.push(...result.tools); if (!page) said = result._meta;
      cursor = result.nextCursor; // an empty string is a cursor like any other
      if (cursor === undefined || cursor === null) { complete = true; break; }
    }
    const tools = usableTools(all, tool => allowTool({ host: c.host, tool })).map(tool => {
      if (!c.proofKey) return { hash: hashOf(tool), tool };
      // The owner's passkey will sign the whole definition as the site serves it, so every member of it counts (0001, 6.1).
      const whole = all.find(t => t?.name === tool.name), text = depth(whole, 33) <= 32 ? stable(whole) : null; // one that nests deeper goes alone, before anything goes down all its levels
      return text !== null && text.length <= 64 * 1024 && isStorable(text) ? { hash: sha256(text), tool, whole } : null;
    }).filter(Boolean);
    await connections.keepTools(id, c, tools);
    // What a mandate or a delegation names has to be there as it was signed. The first difference counts, whoever asked for the list.
    seen?.(all); await listRead?.(id, c, { tools: all, complete });
    // The list that was just read says which holds there are (proposal 0010). While there is one, it is read every hour.
    if ((await field?.take(id, c, said, { asked }))?.fresh) await sooner(id, grantId);
    // A proposal made from a definition that is no longer there cannot be approved any more (8.2 rule 3).
    for (const p of await store.list("proposal", c.ownerId, 200)) if (p.value.connection === id && p.value.status === "pending" && (p.value.options ?? [p.value]).some(o => !tools.some(t => t.hash === o.toolHash))) await settle(p.id, "pending", "cancelled", { why: "tool_changed" });
    if (starts && field) await excuse(id, c);
    return tools;
  }
  /** What an agent asked for and the site holds now waits, but not at the cost of that agent (0005, section 8). */
  async function excuse(id, c) {
    const ids = []; for (const p of await store.list("proposal", c.ownerId, 200)) if (p.value.start && p.value.connection === id && p.value.status === "pending" && await field.stops(id, c, p.value.tool)) ids.push(p.id);
    if (ids.length) await starts.held(c.ownerId, ids);
  }
  async function sooner(id, grantId) {
    const key = `tools:${id}:${grantId}`, held = await store.get("job", key); if (!held) return;
    const { lease: _, ...job } = held.value; await store.replace("job", key, held.version, { ...job }, { at: now() + HOUR }); // if somebody else wrote it, it is read soon anyway
  }
  const hashOf = ({ name, title, description, inputSchema, outputSchema, annotations }) => sha256(JSON.stringify([name, title ?? null, description ?? null, inputSchema, outputSchema ?? null, annotations ?? null]));

  const urlOf = id => `${issuer}${path}/proposals/${id}`;
  /** When a proposal is over for certain: the last moment to approve it, then the call with its repeats. */
  const deadlineOf = p => (p.approvedAt ?? p.until) + MAX_CALL + LEASE;

  // --- proposals (8.2) ------------------------------------------------------------------------------
  const proposalOptions = p => ({ group: p.ownerId, expiresAt: (p.status === "pending" ? p.until : now()) + (p.approvalId ? recordDays : 30) * DAY });
  async function settle(id, from, status, more = {}) {
    for (let n = 0; n < 5; n++) {
      const held = await store.get("proposal", id); if (!held || held.value.status !== from) return null;
      const next = { ...held.value, ...more, status, ...(["pending", "approved"].includes(status) ? {} : { endedAt: now() }) };
      if (await store.replace("proposal", id, held.version, next, proposalOptions(next))) {
        if (next.site && from === "pending") await moves?.release(next.connection, next.grantId, id, status);
        if (next.start && from === "pending") await starts?.release(next.ownerId, id, status, next.why);
        if (from === "approved") await same.ended(id, next);
        if (!["pending", "approved"].includes(status)) await emit({ type: "action", ...(next.start ? { from: "agent" } : {}), ownerId: next.ownerId, connectionId: next.connection, proposalId: id, status });
        return next;
      }
    }
    return null;
  }

  /**
   * Prepares an action for the owner to decide. Your proposing model calls this and can do nothing else (8.2 rule 7).
   * instruction: what the owner typed, word for word. args: an object, or the JSON text a model wrote.
   * by: which of your agents asked, optional. The owner sees it on the approval screen. A name you chose, never one a site or a model wrote.
   * Answers { id, url, deadline }: at the deadline it is over for certain, whatever happened.
   */
  async function propose({ ownerId, connectionId, tool: toolName, args, instruction, by }) {
    const c = (await connections.get(connectionId))?.value;
    if (!c || c.ownerId !== ownerId || !await connections.usable(connectionId, c.grantId) || !c.act) throw refuse(404, "There is no such connection with actions.");
    if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 4000) throw refuse(400, "An instruction of the owner is needed, of at most 4,000 characters.");
    if (by !== undefined && (typeof by !== "string" || !/^[\w .-]{1,40}$/.test(by))) throw refuse(400, "by: a name of at most 40 letters, digits, spaces, dots, - and _.");
    const { found, value } = await fit(c, connectionId, toolName, args), hold = await field?.stops(connectionId, c, toolName); if (hold) throw field.refuseHeld(hold);
    const all = await undecided(c, connectionId), waiting = await countedOf(c, connectionId, all);
    if (full(all, waiting)) {
      // What an agent or a site proposed never keeps the owner from asking for something.
      const oldest = waiting.findLast(p => p.value.start) ?? waiting.findLast(p => p.value.site) ?? all.findLast(p => p.value.start || p.value.site); if (!oldest) throw refuse(429, "Ten actions for this site are waiting already.");
      await settle(oldest.id, "pending", "cancelled", { why: "made_room" });
    }
    const id = random(18), p = proposalOf(c, connectionId, found, value, { instruction, ...(by ? { by } : {}) }, now() + 7 * DAY);
    await same.add(id, p); await store.create("proposal", id, p, proposalOptions(p));
    await emit({ type: "proposal", ownerId, connectionId, proposalId: id });
    return { id, url: urlOf(id), deadline: deadlineOf(p) };
  }
  const undecided = async (c, connectionId) => (await store.list("proposal", c.ownerId, 500)).filter(p => p.value.connection === connectionId && p.value.grantId === c.grantId && p.value.status === "pending" && p.value.until > now());
  /**
   * Of those that wait, the ones that count for the cap of 10 (8.2 rule 8). What the site holds now cannot be approved, and
   * it must not take the place of what lets a person leave (0010, section 6). There are never more than 20.
   */
  async function countedOf(c, connectionId, all) {
    if (!field) return all; const held = new Map(), out = [];
    for (const x of all) { const tools = x.value.options && !x.value.option ? x.value.options.map(o => o.tool) : [x.value.tool]; for (const t of tools) if (!held.has(t)) held.set(t, !!await field.stops(connectionId, c, t)); if (!tools.every(t => held.get(t))) out.push(x); }
    return out;
  }
  const full = (all, counted) => counted.length >= 10 || all.length >= 20;
  /** Is there no room for another one? but: one that does not count. */
  async function noRoom(c, connectionId, but) { const all = (await undecided(c, connectionId)).filter(p => p.id !== but); return full(all, await countedOf(c, connectionId, all)); }
  const proposalOf = (c, connectionId, found, args, origin, until) => ({ ownerId: c.ownerId, connection: connectionId, grantId: c.grantId, host: c.host, clientId: c.clientId, tool: found.tool.name, title: found.tool.title, description: found.tool.description, toolHash: found.hash, args, ...origin,
    status: "pending", at: now(), until, ...(c.proofKey ? { proofKey: c.proofKey, whole: found.whole, sub: c.sub } : {}) });

  /** The tool and the arguments, checked against the list of tools this grant last read (8.2 rule 6). Refuses what does not fit. */
  async function fit(c, connectionId, toolName, args) {
    const offered = await connections.toolsOf(connectionId, c);
    if (!offered) throw refuse(409, "The site’s list of actions has not arrived yet.");
    const found = offered.find(t => t.tool.name === toolName);
    if (!found) throw refuse(404, "The site offers no such action.");
    let value; try { value = typeof args === "string" ? parseStrict(args) : JSON.parse(JSON.stringify(args ?? {})); } catch (e) { throw refuse(400, `The arguments are not usable: ${e.message}.`); }
    if (value === null || typeof value !== "object" || Array.isArray(value) || depth(value, 33) > 32) throw refuse(400, "The arguments must be an object.");
    if (!isStorable(JSON.stringify(value))) throw refuse(400, "The arguments hold characters that cannot be shown.");
    if (Buffer.byteLength(JSON.stringify(value)) > 8 * 1024) throw refuse(400, "The arguments are larger than 8 KB.");
    const problem = problemWith(found.tool.inputSchema, value); if (problem) throw refuse(400, `The arguments do not fit the action. ${problem}.`);
    if (c.proofKey) {
      if (inexact(value) || inexact(found.whole)) throw refuse(400, "A number is too large to be signed exactly.");
      if (Buffer.byteLength(JSON.stringify([found.whole, value])) > MAX_STATEMENT - STATEMENT_ROOM) throw refuse(400, "The action and its arguments are too large to be signed.");
    }
    return { found, value };
  }

  /**
   * One move that a site made with a message (proposal 0007). It was queued before the site was answered, and the site is
   * told nothing of what is decided here. The outcome is a closed value, which only the owner sees.
   */
  async function stepSite(job) {
    const c = moves && await connections.usable(job.connection, job.grantId); if (!c || await store.get("suggestion", job.task)) return;
    const m = job.what, id = job.item, over = async (outcome, more) => { await store.create("suggestion", job.task, { ownerId: c.ownerId, move: m.move, outcome, ...more }, { group: c.ownerId, expiresAt: job.at + 60 * DAY }); };
    const cancel = async (item, why) => await settle(item, "pending", "cancelled", { why }) ?? await asks.settle(item, "cancelled", { why });
    if (m.move === "withdraw") { const gone = await moves.withdraw(job.connection, job.grantId, m.operation); if (gone) await cancel(gone, "withdrawn"); return over("withdrawn"); }
    if (await store.get(m.move === "ask" ? "ask" : "proposal", id)) return over("prepared", { item: id }); // an earlier try stopped right after it
    // Whatever kept it from being looked at for a day, it is not tried for ever: what one site sent must not fill the queue of everybody.
    if (now() - job.at > DAY) { await moves.release(job.connection, job.grantId, id, "cancelled"); return over("late"); }
    // Allowed when it arrived, not only now: turning it on answers no backlog.
    const key = keyOf(m), on = moves.enabled(c, key, await moves.bookOf(c)); if (!on || job.at < on.since) return over("off");
    const { entry, since } = on, most = entry.limits ?? {}, daily = async () => await limit(`site-move:${job.connection}:${key}`, most.per_day ?? Infinity, DAY);
    if (m.move === "inform") {
      if (!await daily() || !await limit(`site-inform:${job.connection}`, LIMITS.informPerDay, DAY)) return over("limit");
      await emit({ type: "message", ownerId: c.ownerId, connectionId: job.connection, messageId: job.task });
      return over("shown");
    }
    // The stricter of this provider's limit and the site's own.
    const until = Math.min(job.at + Math.min(MOST.days, most.max_days ?? MOST.days) * DAY, m.expiresAt), keepUntil = m.move === "ask" ? Math.min(job.at + Math.min(MOST.keepDays, entry.max_keep_days) * DAY, m.keepUntil) : Infinity;
    if (until <= now() || keepUntil <= now()) return over("late");
    const options = []; let fits = true;
    for (const o of m.options ?? []) {
      // Against the copy already held. The site is not asked again: that would tell it that the owner has allowed this.
      try { const { found, value } = await fit(c, job.connection, o.tool, o.args); options.push({ id: o.id, tool: found.tool.name, title: found.tool.title, description: found.tool.description, toolHash: found.hash, args: value, ...(c.proofKey ? { whole: found.whole } : {}) }); }
      catch (e) { if (!e.expected) throw e; fits = false; }
      fits &&= entry.tools.includes(o.tool);
    }
    // The same choice once a day, however the first one ended, and no option that the owner decided on within a day.
    // Looked at first, so that a repeat does not push out the one that waits.
    const mark = sha256(stable([job.connection, options.map(o => stable([o.tool, o.args])).sort()])), another = async () => { const by = (await store.get("site-proposal", mark))?.value; return !!by && by.task !== job.task; };
    if (options.length) { if (await another()) return over("repeated"); for (const o of options) if (await store.get("site-proposal", markOf(job.connection, o))) return over("repeated"); }
    const place = await moves.reserve(job.connection, job.grantId, { id, key, since, at: job.at, until, operation: m.operation, revision: m.revision, subject: m.subject }, most.pending);
    for (const gone of place.replaced) await cancel(gone, "replaced");
    if (place.state !== "ok") return over(place.state);
    const no = async outcome => { await moves.release(job.connection, job.grantId, id, "cancelled"); return over(outcome); };
    if (!fits) return no("unfit");
    if (m.move === "ask" && await asks.saidNo(c.ownerId, c.domain, entry.datum.name)) return no("said_no");
    if (!await daily()) return no("limit");
    for (const [k, max] of [[`site-proposal:${job.connection}`, LIMITS.connectionPerDay], [`site-proposal:${c.domain}:${c.ownerId}`, LIMITS.domainPerDay], [`site-proposal:${c.ownerId}`, LIMITS.ownerPerDay]]) if (!await limit(k, max, DAY)) return no("limit");
    const site = { key, since }, common = { ownerId: c.ownerId, connection: job.connection, grantId: c.grantId, host: c.host, clientId: c.clientId };
    if (m.move === "ask") await asks.prepare(id, { ...common, domain: c.domain, task: job.task, site, entry, operation: m.operation, revision: m.revision, subject: m.subject, until, keepUntil });
    else {
      if (await noRoom(c, job.connection)) return no("limit");
      if (!await store.create("site-proposal", mark, { task: job.task }, { group: c.ownerId, expiresAt: now() + DAY }) && await another()) return no("repeated");
      const p = { ...common, tool: [...new Set(options.map(o => o.tool))].join(", "), options, site: { ...site, message: job.task, reason: entry.reason, subject: m.subject, ifIgnored: m.ifIgnored }, status: "pending", at: now(), until, ...(c.proofKey ? { proofKey: c.proofKey, sub: c.sub } : {}) };
      await same.add(id, p); if (await store.create("proposal", id, p, proposalOptions(p))) await emit({ type: "proposal", from: "site", ownerId: c.ownerId, connectionId: job.connection, proposalId: id });
      await current(c.ownerId, id); // turned off, or ended, at this very moment: then it does not wait for anybody
    }
    await over("prepared", { item: id });
  }
  const markOf = (connection, o) => sha256(stable([connection, o.tool, o.args]));
  /** Called for every move of a site, whether or not the owner allows it, so that the site cannot tell the two apart. */
  async function siteMoves(task, t, what) {
    const id = `site:${task}`;
    await store.create("job", id, { type: "site", task, connection: t.connection, grantId: t.grantId, at: t.at, item: random(18), what }, { at: now() });
    jobs.run(id).catch(e => onError(e, "site move")); // not waited for: tick() does it if this process stops
  }
  /** What became of the move of a message: { move, outcome, item } or undefined. */
  const siteAsked = async task => (await store.get("suggestion", task))?.value;
  /** Turns one move of a site off, or all of them, and cancels what waits. */
  async function stopSite(ownerId, connectionId, key) {
    const was = await moves.stop(ownerId, connectionId, key);
    for (const [kind, look] of [["proposal", current], ["ask", asks.current]]) for (const { id, value: p } of await store.list(kind, ownerId, 500)) if (p.site && p.connection === connectionId && p.status === "pending") await look(ownerId, id).catch(e => { if (!e.expected) throw e; });
    return was;
  }

  /** The proposal as it stands: one whose time ran out, or whose connection ended, is settled when it is looked at. */
  async function current(ownerId, id) {
    const held = await store.get("proposal", id); let p = held?.value;
    if (!p || p.ownerId !== ownerId) throw refuse(404, "There is no such action.");
    if (p.status === "pending" && p.until <= now()) p = await settle(id, "pending", "expired") ?? p;
    if (p.status === "pending") {
      const c = await connections.usable(p.connection, p.grantId), why = !c ? "connection_ended" : p.site && !await moves?.stands(c, id, p.site) ? "proposals_off" : p.start && !await starts?.stands(ownerId, id, p.start) ? "start_off" : undefined;
      if (why) p = await settle(id, "pending", "cancelled", { why }) ?? p;
    }
    // Its call was never queued, or the process that had it is gone: nobody is left to say how it ended.
    if (p.status === "approved" && now() >= p.approvedAt + MAX_CALL + LEASE) p = await settle(id, "approved", p.attempts ? "unknown" : "expired", p.attempts ? {} : { why: "late" }) ?? p;
    return p;
  }
  /** seen: what the screen said about the same action before, for one that an agent asked for. */
  const binding = (id, p, o = p, seen) => [id, p.grantId, o.tool, o.toolHash, sha256(JSON.stringify(o.args)), ...(o === p ? [] : [o.id]), ...(p.start ? [seen] : [])];
  /**
   * The proposal, as it is when the owner opens it or decides. What an agent asked for is compared again with what was done
   * meanwhile: if the same one went out and its answer was lost, only the owner can ask for it, in their own words (0005, 6).
   */
  async function opened(ownerId, id) {
    const p = await current(ownerId, id); if (p.status !== "pending" || !p.start) return { p, seen: "" };
    const e = await same.look(ownerId, sameMark(p.clientId, p.tool, p.args), id);
    if (e.unknown) return { p: await settle(id, "pending", "cancelled", { why: "maybe_done" }) ?? await current(ownerId, id), seen: "" };
    const before = Math.max(e.at ?? 0, e.sending ?? 0, p.start.before ?? 0) || undefined; return { p, before, seen: String(before ?? "") };
  }

  /** The passkey of the site signs all of this, as these bytes (0001, 6.1). A new one each time the page is opened. */
  function statement(p, o = p) {
    const iat = Math.floor(now() / 1000), approvalId = random(18);
    const bytes = Buffer.from(JSON.stringify({ type: "urn:agent-handle:approval:1", iss: issuer, aud: p.clientId, sub: p.sub, approval_id: approvalId, tool: o.whole, arguments: o.args, iat, exp: iat + MAX_CALL / SECOND, nonce: random() }));
    return [bytes, { approvalId, deadline: (iat * SECOND) + MAX_CALL }];
  }

  async function page(owner, id) {
    const { p, before, seen } = await opened(owner.id, id), holds = p.status === "pending" ? await heldOf(p) : new Map(), ask = o => p.proofKey ? verify.statement(owner, "approve", binding(id, p, o, seen), p.proofKey, ...statement(p, o)) : verify.options(owner, "approve", binding(id, p, o, seen));
    if (p.options && !p.option) { // a choice between actions of the site: one passkey button for each
      const options = []; for (const o of p.options) options.push({ ...o, held: holds.get(o.tool), passkey: p.status === "pending" && !holds.has(o.tool) ? await ask(o) : undefined });
      return respond.page(pages.choice({ id, siteHost: p.host, site: p.site, options, until: p.until, say: say(p), open: p.status === "pending" }));
    }
    return respond.page(pages.proposal({ id, siteHost: p.host, origin: new URL(p.clientId).origin, tool: p.tool, title: p.title, description: p.description, args: p.args, typed: p.site || p.start ? () => false : typedBy(p.instruction), instruction: p.instruction, by: p.by, site: p.site, start: p.start && { ...p.start, before }, lost: p.status === "pending" ? await same.lost(owner.id, p.clientId, p.tool, id) : undefined,
      say: say(p), result: p.result, whole: p.whole, receipt: p.receipt, record: recorded && !!(p.proof || p.receipt?.jws), fields: p.start ? { seen } : {}, held: holds.get(p.tool), rules: p.status === "pending" ? await field?.about(p.clientId, p.tool) : undefined, options: p.status === "pending" && !holds.has(p.tool) ? await ask() : undefined }));
  }

  /** The actions of this proposal that the site holds now, from the copy already here: nobody is asked because the owner looks. */
  async function heldOf(p) {
    const c = field && (await connections.get(p.connection))?.value, found = new Map(); if (!c) return found;
    for (const tool of p.option || !p.options ? [p.tool] : p.options.map(o => o.tool)) { const h = await field.stops(p.connection, c, tool); if (h) found.set(tool, h); }
    return found;
  }
  /** What the owner decided on does not come back within a day, in whatever choice the site puts it. */
  async function decided(p, options) { for (const o of options) await store.create("site-proposal", markOf(p.connection, o), {}, { group: p.ownerId, expiresAt: now() + DAY }); }

  /** The owner's decision. The kit keeps no reviews of tools, so every action counts as sensitive and needs the passkey (8.2.1). */
  async function decide(owner, id, form) {
    const { p, seen } = await opened(owner.id, id), there = respond.redirect(`${path}/proposals/${id}`);
    if (p.status !== "pending") return there;
    if (form.get("decision") !== "approve") {
      if (form.get("answer") !== "refuse") return there;
      if (p.options) await decided(p, p.options);
      await settle(id, "pending", "rejected"); return there;
    }
    const chosen = p.options?.find(o => o.id === form.get("option")); if (p.options && !chosen) throw refuse(400, "Choose one of the options.");
    const hold = (await heldOf(p)).get((chosen ?? p).tool); if (hold) throw field.refuseHeld(hold);
    // The same was approved after this screen was drawn: it is drawn again, and says so.
    if (p.start && form.has("seen") && form.get("seen") !== seen) return there;
    const signed = await verify.check(owner, "approve", binding(id, p, chosen, seen), form.get("assertion"), p.proofKey);
    if (p.site && (await current(owner.id, id)).status !== "pending") return there; // turned off while the passkey was asked
    let more = { approvalId: random(18) };
    if (p.proofKey) { const { authenticatorData, clientDataJSON, signature } = JSON.parse(form.get("assertion")); more = { approvalId: signed.approvalId, deadline: signed.deadline, proof: { type: "webauthn-1", statement: signed.statement, authenticatorData, clientDataJSON, signature } }; }
    if (p.start && !await starts?.take(owner.id, id, p.start)) { await current(owner.id, id); return there; } // the permission to ask ended meanwhile
    // This one write is the approval. Whoever makes it sends the call; a second submission finds another status.
    // Only the option that was approved becomes the action. The others are never sent.
    const { id: option, ...action } = chosen ?? {};
    if (!await settle(id, "pending", "approved", { ...(chosen ? { ...action, option } : {}), approvedAt: now(), attempts: 0, ...more })) return there;
    if (chosen) await decided(p, [chosen]).catch(e => onError(e, "playbook")); // the approval stands without it
    await store.create("job", `call:${id}`, { type: "call", proposal: id }, { at: now() });
    await jobs.run(`call:${id}`).catch(e => onError(e, "call"));
    return there;
  }

  // --- work that outlives a request: calls being retried, tool lists being refreshed -----------------
  /** One step of an approved call. Answers when to come back, or undefined when it is over. */
  async function stepCall(id) {
    const p = (await store.get("proposal", id))?.value;
    if (p?.receipt?.state === "unchecked") return checkReceipt(id, p);
    if (p?.receipt?.stamp !== undefined && timestamp) return stepStamp(id, p);
    if (p?.status !== "approved") return;
    const over = (status, more) => settle(id, "approved", status, more).then(() => undefined);
    if (finished.has(id)) return finish(id, ...finished.get(id)); // answered, and only the record of it is missing
    const c = await connections.usable(p.connection, p.grantId), deadline = Math.min(p.deadline ?? Infinity, p.approvedAt + MAX_CALL);
    // Once a request has left, only an answer says what happened.
    if (!c || now() >= deadline) return over(p.attempts ? "unknown" : c ? "expired" : "cancelled", p.attempts ? {} : { why: c ? "late" : "connection_ended" });
    const again = (n, after = 0) => { const next = now() + Math.max(waitAfter(n), after); return next < deadline ? next : over("unknown"); };
    // Before every request, a repeat too: what is sent must still be what the owner saw (8.1, 8.2 rule 3).
    let tools; try { tools = await readTools(p.connection, p.grantId); }
    catch (e) {
      if (!p.attempts) return over("not_sent", { why: "list_failed" });
      // Without the list nothing is sent now. An earlier request may have run, so the answer is still worth asking for later.
      const unread = (p.unread ?? 0) + 1; await settle(id, "approved", "approved", { unread });
      return again(p.attempts + unread, e.after);
    }
    if (!tools.some(t => t.hash === p.toolHash)) return over(p.attempts ? "unknown" : "cancelled", { why: "tool_changed" });
    // Of a choice, the other options count too before the first request: the owner chose among them as they were (0007, section 8).
    if (!p.attempts && p.options?.some(o => !tools.some(t => t.hash === o.toolHash))) return over("cancelled", { why: "tool_changed" });
    // The list that was just read has a hold: what would be refused is not sent (0010, 5.2). After a first request only an answer counts.
    if (!p.attempts && await field?.stops(p.connection, c, p.tool)) return over("not_sent", { why: "held" });
    // A body with a short value in it could be found again from its hash by trying them all. The same one for each repeat of this approval, which has to be the same call (0010, section 5.2).
    const nonce = p.nonce ?? (field && !p.attempts ? random(16) : undefined);
    const params = { name: p.tool, arguments: p.args }, meta = { ...(p.proof ? { [PROOF]: p.proof } : {}), ...(experimental.receipts ? { [RECEIPT_REQUEST]: "execution-1" } : {}), ...(nonce ? { [NONCE]: nonce } : {}) };
    // Written down before the request leaves: a receipt has to name one of the requests that were sent, and so do the facts of a hold.
    const body = experimental.receipts || field ? sha256(bodyOf("tools/call", params, meta)) : undefined;
    if (!await settle(id, "approved", "approved", { attempts: p.attempts + 1, ...(nonce ? { nonce } : {}), ...(body ? { bodies: [...new Set([...(p.bodies ?? []), body])] } : {}) })) return;
    await field?.sending(p, body);
    let r;
    try { r = await call(p.connection, c, "tools/call", params, { approval_id: p.approvalId }, deadline, meta); }
    catch (e) {
      if (e.late) return over(p.attempts ? "unknown" : "expired", p.attempts ? {} : { why: "late" }); // reading the list took what was left of the 15 minutes
      if (e.final || e.code === "too_large") return over(e.final && !p.attempts ? "not_sent" : "unknown"); // anything else: no answer
    }
    const m = meaning(r);
    // A refused repeat says nothing about an earlier request that got no answer: the site may have run that one.
    // `notRun` counts the requests that a 429 answered: those were not run (8.5).
    if (m.final) {
      // Whatever is in the answer, it is an answer: nothing in it may stop the outcome from being kept, or the call would go out again.
      let more = {}; if (m.result) try { more = { result: resultText(m.result), ...receiptOf(m.result, r) }; } catch (e) { onError(e, "result"); }
      if (m.final === "site_error" && m.result._meta?.[HELD] !== undefined && (await field?.take(p.connection, c, m.result._meta, { listed: false }))?.fresh) { await sooner(p.connection, p.grantId); if (starts) await excuse(p.connection, c); }
      return finish(id, m.final === "refused" && p.attempts > (p.notRun ?? 0) ? "unknown" : m.final, more);
    }
    if (r?.status === 429) await settle(id, "approved", "approved", { notRun: (p.notRun ?? 0) + 1 });
    return again(p.attempts + 1 + (p.unread ?? 0), r?.after);
  }
  const finished = new Map();
  /** Keeps a final answer. A call that has one is never sent again, also when the database refuses the text of the answer or is away. */
  async function finish(id, status, more) {
    finished.set(id, [status, more]);
    try { await settle(id, "approved", status, more); }
    catch (e) { onError(e, "result"); if (more.result === undefined) throw e; return finish(id, status, {}); }
    finished.delete(id);
    if (more.receipt?.state === "unchecked") return checkReceipt(id, (await store.get("proposal", id))?.value); // the call is over; this piece of work goes on for the receipt
  }

  // --- the site's receipt (proposal 0004) --------------------------------------------------------------
  function receiptOf(result, r) {
    if (!experimental.receipts) return {};
    const jws = result._meta?.[RECEIPT];
    if (jws === undefined) return r.receipts ? { receipt: { state: "missing" } } : {}; // it says that it gives them
    return { receipt: typeof jws === "string" && jws.length <= MAX_RECEIPT && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(jws) ? { state: "unchecked", jws } : { state: "invalid", why: "form" } };
  }
  /** Reads the receipt with the site's keys. If they are out of reach, or do not hold this one yet, it comes back. It changes nothing about the call. */
  async function checkReceipt(id, p) {
    if (!p) return;
    const c = (await connections.get(p.connection))?.value, jws = p.receipt.jws, tried = (p.receipt.tried ?? 0) + 1, since = p.receipt.since ?? now(); let read, siteKey;
    try {
      const { kid } = decodeJwt(jws).header, keys = await sites.keys(await sites.site(p.clientId), kid); siteKey = publicPart(keys.find(k => k.kid === kid));
      if (siteKey || now() - since > HOUR) read = readReceipt(jws, keys, { clientId: p.clientId, issuer, sub: p.sub ?? c?.sub, approvalId: p.approvalId, approvedAt: p.approvedAt, bodies: p.bodies ?? [], tool: p.tool, args: p.args, statement: p.proof?.statement, keyHash: p.proofKey && thumbprint(p.proofKey.jwk), outcome: p.status }, now());
    } catch (e) { if (!e.expected) read = { state: "invalid", why: "form" }; }
    if (!read && now() - since > DAY) read = { state: "invalid", why: "keys" };
    const stamp = !!timestamp && !!read && ["valid", "differs"].includes(read.state);
    const next = await amend(id, { receipt: { jws, ...(read ? { ...read, siteKey, ...(stamp ? { stamp: 0 } : {}) } : { state: "unchecked", tried, since }) } });
    if (!read) return next ? now() + Math.min(2 ** tried * SECOND, HOUR) : undefined;
    if (next && read.state !== "valid") await emit({ type: "receipt", ownerId: p.ownerId, connectionId: p.connection, proposalId: id, state: read.state });
    if (next && stamp) return now(); // the time-stamp is work of its own: the verdict does not wait for it
  }
  /** A time-stamp over the signature and the receipt, from an authority outside both sides. The record stands without it. */
  async function stepStamp(id, p) {
    const { stamp, ...receipt } = p.receipt;
    try { const time = await obtain(timestamp, stamped({ proof: p.proof, key: p.proofKey }, receipt.jws), { now: now() }); await amend(id, { receipt: { ...receipt, time } }); }
    catch (e) {
      onError(e, "timestamp");
      // A later time says less, and nothing false: a few more tries over some hours, then none.
      if (stamp >= 7) { await amend(id, { receipt }); return; }
      await amend(id, { receipt: { ...receipt, stamp: stamp + 1 } });
      return now() + 2 ** stamp * MINUTE;
    }
  }
  async function amend(id, change) {
    for (let n = 0; n < 5; n++) { const held = await store.get("proposal", id); if (!held) return null; const next = { ...held.value, ...change }; if (await store.replace("proposal", id, held.version, next, proposalOptions(next))) return next; }
    throw new Error("the action is changing too often");
  }
  /** Both halves of the evidence, with the keys to check them again: what the owner's passkey signed, and what the site signed. */
  const recorded = !!(experimental.approvalProofs || experimental.receipts);
  async function record(ownerId, id) {
    if (!recorded) throw refuse(404, "There is nothing at this address.");
    return recordOf(await current(ownerId, id));
  }
  function recordOf(p) {
    const t = v => v && new Date(v).toISOString();
    // Only about what is in it.
    const note = [!p.approvalId ? "Nothing was approved." : p.proof ? "The approval is a signature made with the passkey registered for this connection. It does not prove what the screen showed or that anybody read it." : "The approval is this provider's own statement. It holds no signature of the owner.",
      ...(p.receipt?.jws ? [["valid", "differs"].includes(p.receipt.state) ? "The receipt is the site's own statement. It does not prove that it is true." : "The receipt was not checked, or it does not hold for this action. Do not rely on it."] : [])].join(" ");
    return { note,
      approval_id: p.approvalId ?? null, provider: issuer, site: p.clientId, status: p.status, asked: { at: t(p.at), instruction: p.instruction ?? null, ...(p.site ? { proposed_by: "site" } : p.start ? { proposed_by: "agent", agent: p.start.name } : {}), tool: p.tool, arguments: p.args, ...(p.options ? { options: p.options.map(o => ({ option_id: o.id, tool: o.tool, arguments: o.args })), option_id: p.option ?? null } : {}) },
      approved: p.approvalId ? { at: t(p.approvedAt), evidence: p.proof ? "webauthn-1" : "provider_statement", ...(p.proof ? { proof: p.proof, key: p.proofKey } : {}) } : null,
      receipt: p.receipt?.jws ? { jws: p.receipt.jws, checked: p.receipt.state, site_key: p.receipt.siteKey ?? null } : null,
      ...(p.receipt?.time ? { timestamp: { format: "rfc3161", token: p.receipt.time } } : {}) };
  }
  /** The calls of a grant that may have reached the site since then, newest first: what a notice asks about (proposal 0003). */
  async function approvalsOf(ownerId, connection, grantId, since) {
    const all = await store.list("proposal", ownerId, 500), sent = all.filter(({ value: p }) => p.connection === connection && p.grantId === grantId && p.approvalId && p.attempts > 0 && p.approvedAt >= since);
    // cut: there may be more than these, and the owner is told so.
    return { cut: sent.length > 50 || all.length === 500, asked: sent.slice(0, 50).map(({ id, value: p }) => ({ id, approvalId: p.approvalId, tool: p.tool, at: p.approvedAt, ran: ["valid", "differs"].includes(p.receipt?.state) && p.receipt.status === "done" })) };
  }
  // --- for the calls of 0016 and 0014, which have records of their own ---
  const engine = { call, bodyOf, readTools, fit, sooner };

  async function stepTools(job) {
    const c = await connections.usable(job.connection, job.grantId); if (!c) return;
    await field?.refresh(c.clientId); // like the playbook: for every connection alike
    await moves?.refresh(job.connection, job.grantId); // for every connection alike: that it is read says nothing about the owner
    try { await readTools(job.connection, job.grantId); return { at: now() + (await field?.waiting(job.connection, c) ? HOUR : DAY), attempt: 1 }; }
    // The first list can come before the site has finished its side: a few tries, then daily.
    catch { return { at: now() + (job.attempt < 7 ? 2 ** job.attempt * SECOND : DAY), attempt: job.attempt + 1 }; }
  }

  /** The site that a piece of work waits for, by its registrable domain: other names of it are the same party. */
  const siteOf = async job => { const id = job.connection ?? (await store.get("proposal", job.proposal))?.value.connection; return id && (await connections.get(id))?.value.domain; };
  const jobs = createQueue({ store, kind: "job", now, onError, lane: siteOf, step: job => job.type === "call" ? stepCall(job.proposal).then(at => at === undefined ? undefined : { at }) : job.type === "site" ? stepSite(job) : stepTools(job) });

  /** One that is not over is looked at first: its time may have run out, or its connection may have been replaced. */
  const summary = (id, p) => ({ id, connectionId: p.connection, host: p.host, tool: p.tool, status: p.status, say: say(p), at: p.at, by: p.by, ...(p.site ? { from: "site" } : p.start ? { from: "agent", startedBy: p.start.name } : {}), deadline: deadlineOf(p), url: urlOf(id) });
  const list = async ownerId => (await Promise.all((await store.list("proposal", ownerId, 50)).map(async ({ id, value }) => ({ id, value: ["pending", "approved"].includes(value.status) ? await current(ownerId, id).catch(() => value) : value })))).map(({ id, value: p }) => summary(id, p));
  /** One of them, also when it is no longer among the newest 50. */
  const get = async (ownerId, id) => summary(id, await current(ownerId, id));
  const tools = async (ownerId, connectionId) => { const c = (await connections.get(connectionId))?.value; return c?.ownerId === ownerId && connections.live(c) ? (await connections.toolsOf(connectionId, c) ?? []).map(t => t.tool) : []; };
  /** For starts.mjs, which checks who asks and how often. Like propose(), it prepares and cannot approve. */
  const create = async (id, c, connectionId, { found, value }, origin, until) => { const p = proposalOf(c, connectionId, found, value, origin, until); await same.add(id, p); return store.create("proposal", id, p, proposalOptions(p)); };
  /** What an agent has to know before it asks for the same again: { waiting, sending, unknown, at, no }. */
  const before = async (ownerId, clientId, tool, args, but) => { await same.ready(ownerId); return same.look(ownerId, sameMark(clientId, tool, args), but, (id, p) => current(ownerId, id).catch(e => { if (!e.expected) throw e; return p; })); };
  const startedPending = async ownerId => (await store.list("proposal", ownerId, 500)).filter(p => p.value.start && p.value.status === "pending").map(p => p.id);
  /** What each site signed about the approved actions, or that it signed nothing: identifiers and closed values. */
  const receipts = async ownerId => (await store.list("proposal", ownerId, 500)).filter(p => p.value.approvalId && p.value.receipt).map(({ id, value: p }) => ({ proposalId: id, approvalId: p.approvalId, host: p.host, at: p.approvedAt, status: p.status, receipt: p.receipt.state, ...(p.receipt.status ? { says: p.receipt.status } : {}), url: urlOf(id) }));
  return { engine, create, fit, noRoom, before, current, startedPending, receipts, recordOf, siteMoves, siteAsked, stopSite, propose, page, decide, tick: jobs.tick, pull: jobs.pull, list, get, tools, record, approvalsOf };
}
