// Mandates (proposal 0016): what the owner signed once, and a machine or an agent uses within its limits. Exists only with the
// option `mandates`, and works only on connections of 0.3. Here: the records, the decision about each use, the call, and the
// end. The registration of a holder and what the owner signs are in mandate-signing.mjs. Section numbers are the proposal's.
import { generateKeyPairSync } from "node:crypto";
import { decodeJwt, random, sha256, thumbprint } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { createQueue } from "./queue.mjs";
import { allows } from "./versions.mjs";
import { meaning, resultText, waitAfter } from "./actions.mjs";
import { MAX_RECEIPT, readReceipt, RECEIPT, RECEIPT_REQUEST } from "./receipts.mjs";
import { HELD, NONCE } from "./field-rules.mjs";
import { same } from "./schema.mjs";
import { bytesOf, exact, holderSigned, passkeySigned, useInput } from "./signed.mjs";
import { changedAt, covers, freeAfter, MANDATE_1, REFUSED, room, SKEW, undoOf, USE_MEMBER, useOf, validNow } from "./mandate-rules.mjs";
import { createdOff, createTelling, whileOff } from "./told.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, KEEP = 30 * DAY, WAIT = 25 * SECOND, IDLE = 30 * DAY, LEAD = MINUTE;
/** For the same work when there is no such mandate: a key whose other half was thrown away. */
const NOBODY = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" });
const REASONS = { owner: "you ended it", holder: "you said that the device or agent is lost, sold or replaced", site: "it ended at the site", expired: "its end date passed", total: "all its uses were spent", connection: "the connection ended", key: "the passkey of this connection is gone", definition: "the site changed one of the actions", undo: "the site no longer offers the way to undo one of the actions", not_taken: "the site did not take it", off: "your provider turned mandates off" };
const uses = (s256, id) => sha256(`${s256}\n${id}`);
const refused = (status, error, after) => ({ status, body: { error }, ...(after === undefined ? {} : { after: Math.max(1, Math.ceil(after)) }) });

/** What the module keeps about people, read and deleted without it: a person takes it along, and it goes with them, also when the module was turned off since. */
export function mandateRecords({ store, issuer }) {
  const usesOf = async s256 => (await store.list("mandate-use", s256, 1000)).map(x => x.value).sort((a, b) => b.at - a.at);
  return {
    usesOf,
    async record(ownerId, s256) {
      const r = (await store.get("mandate", s256))?.value; if (r?.ownerId !== ownerId) return null; const iso = t => t === undefined ? null : new Date(t).toISOString();
      return { note: "The mandate is a signature made with the passkey registered for this connection, and each use one of the key that it names. They do not prove what the screen showed, that anybody read it, or in whose hands the device was. A receipt is the site's own statement.", provider: issuer, site: r.clientId, mandate_id: s256, state: r.state, signals: r.signals, ended: r.endedAt === undefined ? null : { at: iso(r.endedAt), why: r.why, notice: r.notice ? { state: r.notice.state, event: r.notice.event ?? null, acknowledgement: r.notice.ack ?? null, site_key: r.notice.siteKey ?? null } : null },
        type: MANDATE_1, mandate: r.member, key: r.ownerKey, holder: { name: r.name, kind: r.kind }, resumed: r.resumes ?? [],
        uses: (await usesOf(s256)).map(u => ({ use_id: u.id, at: iso(u.at), state: u.state, [USE_MEMBER]: { type: MANDATE_1, mandate: r.member, use: u.member }, result: u.answer?.text ?? null, receipt: u.answer?.jws ? { jws: u.answer.jws, checked: u.receipt?.state ?? "unchecked", site_key: u.receipt?.siteKey ?? null } : null })) };
    },
    async erase(ownerId) { for (const kind of ["mandate", "mandate-line"]) for (let rows; (rows = await store.list(kind, ownerId, 200)).length;) for (const r of rows) { if (kind === "mandate") for (let u; (u = await store.list("mandate-use", r.id, 200)).length;) for (const x of u) await store.take("mandate-use", x.id); await store.take(kind, r.id); } },
  };
}

/** off: the module is turned off now. Then nothing is used or sent, and what it made is still ended and told to the sites. */
export function createMandates({ store, now, issuer, keys, sites, connections, fetch, onError, emit, limit, field, engine, recovering, eligible, allowTool }, { wait = WAIT, off = false } = {}) {
  const kept = mandateRecords({ store, issuer }), seconds = () => Math.floor(now() / 1000), statementOf = r => JSON.parse(Buffer.from(r.member.statement, "base64url"));
  const read = async s256 => (await store.get("mandate", s256))?.value;
  const options = r => ({ group: r.ownerId, expiresAt: r.exp * 1000 + KEEP });
  async function change(s256, fn) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("mandate", s256), next = held && fn(held.value); if (!next) return null;
      if (await store.replace("mandate", s256, held.version, next, options(next))) return next;
    }
    throw new Error("the mandate is changing too often");
  }
  const tell = (r, s256, more) => emit({ type: "mandate", ownerId: r.ownerId, connectionId: r.connection, mandateId: s256, state: r.state, ...more });

  // --- one use: a record of its own, made from what the mandate noted in the step that took it --------------------------------
  const useOptions = (r, s256) => ({ group: s256, expiresAt: r.exp * 1000 + KEEP });
  async function readUse(r, s256, id) {
    const held = (await store.get("mandate-use", uses(s256, id)))?.value; if (held || r?.pending?.id !== id) return held;
    await store.create("mandate-use", uses(s256, id), { ...r.pending, ownerId: r.ownerId, state: "pending", attempts: 0, notRun: 0, bodies: [] }, useOptions(r, s256)); // the process stopped between the two writes
    return (await store.get("mandate-use", uses(s256, id)))?.value;
  }
  async function amend(r, s256, id, fn) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("mandate-use", uses(s256, id)), next = held && fn(held.value); if (!next) return null;
      if (await store.replace("mandate-use", uses(s256, id), held.version, next, useOptions(r, s256))) return next;
    }
    throw new Error("the use is changing too often");
  }
  /**
   * Is there room for one more (6.5)? By the iat of the uses, as the site counts, and also by this clock, from the moment at which
   * each one was taken. The holder writes the iat, and could otherwise put two windows into one. A repeat takes no second unit, so
   * it is never counted again. Answers undefined, or { why, after }.
   */
  function crowded({ units, limits }, iat) {
    const signed = units.map(x => x.iat), taken = units.map(x => (x.at ?? 0) / 1000), t = now() / 1000, why = room(signed, iat, limits) ?? room(taken, t, limits);
    return why ? { why, after: Math.max(freeAfter(signed, t, limits), freeAfter(taken, t, limits)) } : undefined;
  }
  const usesOf = kept.usesOf;
  /** The uses that may have reached the site since then, newest first (9.3). */
  const sentSince = async (s256, since) => (await usesOf(s256)).filter(u => u.attempts > 0 && u.at >= since);
  const sent = async (s256, since) => (await sentSince(s256, since)).slice(0, 50).map(u => u.id);

  /**
   * How a use ended (8.3), written once: first in its record, then in the mandate, which a stop between the two cannot undo.
   * outcome: { state, back, refusal, noEffect, signals, ends }.
   */
  async function conclude(s256, id, outcome, more = {}) {
    const r = await read(s256); if (!r) return null;
    const done = await amend(r, s256, id, u => u.state === "pending" ? { ...u, ...more, state: outcome.state, outcome, endedAt: now() } : undefined);
    await settle(s256, id);
    return done;
  }
  async function settle(s256, id) {
    const before = await read(s256), u = before && await readUse(before, s256, id); if (!u?.outcome || before.pending?.id !== id) return;
    const o = u.outcome, at = now(); let added = [];
    const next = await change(s256, x => {
      if (x.pending?.id !== id) return undefined;
      const { pending: _, ...rest } = x, row = o.state === "answered" ? { refusals: 0, noEffect: 0 } : { refusals: x.row.refusals + (o.refusal ? 1 : 0), noEffect: x.row.noEffect + (o.noEffect ? 1 : 0) };
      const units = o.back ? x.units.filter(v => v.id !== id) : x.units;
      if (x.state === "ended") return { ...rest, row, units };
      const { limits } = x; added = [...new Set([...(o.signals ?? []), ...(row.refusals >= 2 || row.noEffect >= 5 ? ["refused"] : [])])].filter(s => !x.signals.includes(s));
      if (units.length >= limits.total) return { ...rest, row, units, state: "ended", why: "total", endedAt: at, notice: telling.noticeOf(x, o.state !== "unknown") };
      return { ...rest, row, units, ...(added.length ? { state: "paused", signals: [...x.signals, ...added].sort() } : {}) };
    });
    if (!next) return;
    if (next.state === "ended" && next.endedAt === at && next.why === "total") await ended(s256, next);
    else if (added.length && next.state === "paused") await tell(next, s256, { signals: next.signals });
    if (o.ends) await end(s256, "site", { knows: true });
  }

  // --- pausing and ending (8.3, 9) ------------------------------------------------------------------------------------------
  async function pause(s256, signals) {
    const next = await change(s256, x => ["active", "paused"].includes(x.state) && signals.some(s => !x.signals.includes(s)) ? { ...x, state: "paused", signals: [...new Set([...x.signals, ...signals])].sort() } : undefined);
    if (next) await tell(next, s256, { signals: next.signals });
    return next;
  }
  /** After the end was written: nothing here can take it back, and nothing here holds it up. */
  async function ended(s256, r) {
    if (r.pending) await conclude(s256, r.pending.id, lapse(await readUse(r, s256, r.pending.id)));
    await telling.free(r, s256).catch(e => onError(e, "mandate"));
    await tell(r, s256, { why: r.why });
    if (r.notice) { await add("end", s256); kick(`end:${s256}`); }
  }
  /** One write ends it. After that no use leaves, and no repeat (9.1). knows: the site knows of it already. */
  async function end(s256, why, { knows = false } = {}) {
    const r = await read(s256); if (!r || r.state === "ended") return false;
    // Written down before the end, so that a stop right after it cannot lose the notice.
    if (r.told && !knows) await add("end", s256, now() + LEAD).catch(e => onError(e, "mandate"));
    const next = await change(s256, x => x.state === "ended" ? undefined : { ...x, state: "ended", why, endedAt: now(), notice: telling.noticeOf(x, knows) });
    if (next) await ended(s256, next).catch(e => onError(e, "mandate"));
    return !!next;
  }
  /** What a use without an answer is when nothing more is sent (8.3, 9.1). */
  const lapse = u => u?.answer ? { state: u.answer.refused ? "not_run" : u.answer.isError ? "answered_with_error" : "answered" } : u?.attempts ? { state: "unknown", signals: ["unknown"] } : { state: "not_run", back: true };
  const idleSince = r => Math.max(r.signedAt, r.resumedAt ?? 0, r.lastUseAt ?? 0);

  /** The mandate as it stands now: what ends or pauses it by itself is written here, whoever looks first. */
  async function current(s256) {
    const r = await read(s256); if (!r || r.state === "ended") return r;
    if (now() >= r.exp * 1000) { await end(s256, "expired", { knows: true }); return read(s256); }
    const c = await connections.usable(r.connection, r.grantId); if (!c) { await end(s256, "connection", { knows: true }); return read(s256); }
    if (!c.proofKey || thumbprint(c.proofKey.jwk) !== r.key) { await end(s256, "key"); return read(s256); }
    if (r.state === "pending") return r;
    const signals = [...(now() - idleSince(r) > IDLE ? ["idle"] : []), ...(await recovering(r.ownerId) ? ["recovery"] : [])];
    if (signals.length) await pause(s256, signals);
    return read(s256);
  }

  // --- did the site change (8.3, site_changed) --------------------------------------------------------------------------------
  /** Notes the name, the return addresses and the signing keys of a site. Answers when they last changed, or 0. */
  async function changedSite(clientId) {
    const s = await sites.site(clientId), held = await sites.keys(s, s.held.keys?.[0]?.kid);
    const is = { name: s.metadata.client_name ?? null, back: [...s.metadata.redirect_uris].sort(), keys: held.map(thumbprint).sort() }, id = sha256(clientId);
    for (let n = 0; n < 5; n++) {
      const old = await store.get("site-print", id); if (old && same(old.value.is, is)) return old.value.changedAt;
      const next = { is, changedAt: old ? now() : 0 };
      if (old ? await store.replace("site-print", id, old.version, next) : await store.create("site-print", id, next)) return next.changedAt;
    }
    throw new Error("the site is changing too often");
  }
  const justChanged = async clientId => { const at = await changedSite(clientId); return at > 0 && now() - at < DAY; };

  // --- the list of the site has to have what was signed (8.1, point 10) ------------------------------------------------------
  const ofConnection = async (ownerId, connection, grantId) => (await store.list("mandate", ownerId, 10_000)).filter(({ value: r }) => r.connection === connection && (grantId === undefined || r.grantId === grantId) && r.state !== "ended");
  /** Every list that is read passes here, whoever asked for it. The first difference ends the mandate for good. */
  async function compare(id, c, { tools, complete }) {
    const mine = await ofConnection(c.ownerId, id, c.grantId); if (!mine.length) return;
    const exits = await field.exits(c.clientId);
    for (const { id: s256, value: r } of mine) { const m = statementOf(r), why = changedAt(m, { tools, complete, exits: exits ?? m.actions.map(a => undoOf(a.tool)) }); if (why) await end(s256, why); }
  }
  /** Reads the list and the rules now. Answers false if they could not be read, or not far enough to tell. */
  async function listed(r) {
    await field.refresh(r.clientId, { soon: true }); let all;
    await engine.readTools(r.connection, r.grantId, { seen: tools => { all = tools; } });
    const has = n => all.some(t => t?.name === n);
    return !!await field.exits(r.clientId) && statementOf(r).actions.every(a => has(a.tool.name) && has(undoOf(a.tool)));
  }

  // --- a use arrives (7.3, 8.1) ------------------------------------------------------------------------------------------------
  /**
   * input: { use, signature }, as text. Answers { status, body, after }. Nothing of the site is ever in it. stranger: gets the refusal
   * of a request that no holder signed, and answers what to say, so that whoever serves this can count those.
   */
  async function use(input, stranger = async no => no) {
    const raw = exact(input, ["use", "signature"]) ? bytesOf(input.use) : null, signature = raw && bytesOf(input.signature), u = raw && useOf(raw);
    if (!u || signature?.length !== 64) return stranger(refused(400, "invalid_request"));
    const s256 = u.mandate, first = await read(s256), good = holderSigned(useInput(raw), signature, first?.jwk ?? NOBODY);
    if (!first || !good) return stranger(refused(401, "invalid_signature"));
    if (!await limit(`mandate:${s256}`, 30)) return refused(429, "slow_down", 60);
    if (u.aud !== first.clientId) return refused(400, "invalid_request");
    const hash = sha256(raw), t = seconds(), m = statementOf(first), fresh = validNow(u, m, t);
    const conflict = async signal => { if (signal && fresh) await pause(s256, ["sequence"]); return refused(409, "use_conflict"); };
    const had = await readUse(first, s256, u.use_id);
    if (had) return had.hash === hash ? { status: 200, body: { use_id: u.use_id, state: had.state } } : conflict(true);
    const said = await decide({ input, u, s256, m, hash, fresh, conflict }); if (said.status === 200) return said;
    // The same bytes may have been taken meanwhile, by another request or another process. "Refused" would tell the holder that nothing ran.
    const held = await read(s256), taken = held && await readUse(held, s256, u.use_id);
    return taken?.hash === hash ? { status: 200, body: { use_id: u.use_id, state: taken.state } } : said;
  }
  /** Everything after step 3: is it let through now? */
  async function decide({ input, u, s256, m, hash, fresh, conflict }) {
    let r = await current(s256);
    if (!r || r.state === "ended") return refused(410, "ended"); if (r.state !== "active") return refused(403, "paused");
    if (!fresh) return refused(400, "not_valid_now");
    // Step 5. From here on this use is noted, whatever comes next.
    let verdict;
    r = await change(s256, x => {
      const noted = x.noted.filter(n => n.until > now()), old = noted.find(n => n.id === u.use_id); verdict = undefined;
      if (old?.hash === hash) { if (x.last !== u.use_id) verdict = "earlier"; return undefined; }
      if (old || u.seq <= x.lastSeq) { verdict = "sequence"; return undefined; }
      return { ...x, noted: [...noted, { id: u.use_id, hash, until: (u.exp + SKEW) * 1000 }], last: u.use_id, lastSeq: u.seq };
    }) ?? await read(s256);
    if (verdict) return conflict(verdict === "sequence"); if (!r || r.state === "ended") return refused(410, "ended"); if (r.state !== "active") return refused(403, "paused");
    if (r.pending) return refused(429, "busy", 2);
    if (!covers(m, u)) { await uncovered(s256, u.use_id); return refused(403, "not_covered"); }
    const full = crowded(r, u.iat); if (full) return full.why === "total" ? refused(410, "ended") : refused(429, "limit", full.after);
    const c = await connections.usable(r.connection, r.grantId); if (!c) return refused(410, "ended");
    // What the owner's passkey signed is what counts, not what a record says now.
    if (!passkeySigned("mandate", r.member, bytesOf(r.member.statement), c.proofKey)) throw new Error("the record of a mandate does not hold");
    try {
      const s = await sites.site(r.clientId); if (!s.mandateUrl || !m.actions.every(a => eligible(r.clientId, a, allowTool({ host: c.host, tool: a.tool }))) || await field.stops(r.connection, c, u.tool)) return refused(403, "held");
      if (await justChanged(r.clientId)) { await pause(s256, ["site_changed"]); return refused(403, "paused"); }
      const readable = await listed(r); r = await current(s256);
      if (r?.state !== "active") return r?.state === "paused" ? refused(403, "paused") : refused(410, "ended");
      if (!readable) return refused(503, "temporarily_unavailable", 30);
      if (await field.stops(r.connection, c, u.tool)) return refused(403, "held"); // the list that was just read may have brought one
    } catch (e) { r = await read(s256); if (r?.state === "ended") return refused(410, "ended"); if (!e.expected) onError(e, "mandate"); return refused(503, "temporarily_unavailable", Math.max(30, (e.after ?? 0) / SECOND)); }
    // Step 11: one write takes the unit and records the use. The work exists before it, and does nothing if this write does not come.
    await add("use", s256, now() + LEAD, u.use_id); let no;
    const taken = await change(s256, x => {
      no = x.state === "ended" ? refused(410, "ended") : x.state !== "active" ? refused(403, "paused") : seconds() >= u.exp ? refused(400, "not_valid_now") : x.pending ? refused(429, "busy", 2) : u.seq <= (x.tookSeq ?? 0) ? refused(409, "use_conflict") : undefined;
      const over = !no && crowded(x, u.iat); if (over) no = refused(429, "limit", over.after);
      return no ? undefined : { ...x, units: [...x.units, { id: u.use_id, iat: u.iat, at: now() }], tookSeq: u.seq, lastUseAt: now(), pending: { id: u.use_id, hash, member: { statement: input.use, signature: input.signature }, tool: u.tool, args: u.arguments, iat: u.iat, exp: u.exp, seq: u.seq, at: now() } };
    });
    if (!taken) { const again = (await store.get("mandate-use", uses(s256, u.use_id)))?.value; return again?.hash === hash ? { status: 200, body: { use_id: u.use_id, state: again.state } } : no ?? refused(410, "ended"); }
    justRead.set(`${s256}:${u.use_id}`, now());
    await within(kick(`use:${s256}:${u.use_id}`), wait);
    return { status: 200, body: { use_id: u.use_id, state: (await readUse(taken, s256, u.use_id)).state } };
  }
  /** The same bytes again are the same refusal, and count once. */
  async function uncovered(s256, id) {
    let hit = false;
    const next = await change(s256, x => {
      const n = x.noted.find(v => v.id === id); if (!n || n.refused || x.state === "ended") return undefined;
      const row = { refusals: x.row.refusals + 1, noEffect: x.row.noEffect + 1 }; hit = (row.refusals >= 2 || row.noEffect >= 5) && !x.signals.includes("refused");
      return { ...x, row, noted: x.noted.map(v => v.id === id ? { ...v, refused: true } : v), ...(hit ? { state: "paused", signals: [...x.signals, "refused"].sort() } : {}) };
    });
    if (next && hit) await tell(next, s256, { signals: next.signals });
  }
  const justRead = new Map();
  const within = (work, ms) => { let t; return Promise.race([work, new Promise(done => { t = setTimeout(done, ms); })]).finally(() => clearTimeout(t)); };

  // --- the call and its repeats (8.1, 8.2) ------------------------------------------------------------------------------------
  async function stepUse({ s256, useId: id }) {
    let r = await read(s256); const u = r && await readUse(r, s256, id); if (!u) return;
    if (off && u.state === "pending" && !u.answer && r.state !== "ended" && now() < Math.min(u.exp, r.exp) * 1000) return { at: Math.min(now() + MINUTE, Math.min(u.exp, r.exp) * 1000) };
    if (u.state !== "pending") { await settle(s256, id); return u.late ? checkLate(r, s256, u) : undefined; }
    if (u.answer) return judge(r, s256, u);
    const deadline = Math.min(u.exp, r.exp) * 1000, again = (n, after = 0) => ({ at: Math.min(now() + Math.max(waitAfter(n), after), deadline) }), over = async () => void await conclude(s256, id, lapse(await readUse(r, s256, id)));
    if (now() >= deadline || r.state === "ended") return over();
    if (r.state === "paused") return { at: Math.min(now() + MINUTE, deadline) }; // a paused mandate sends nothing, a repeat neither
    const c = await connections.usable(r.connection, r.grantId), key = `${s256}:${id}`, fresh = now() - (justRead.get(key) ?? 0) < MINUTE; justRead.delete(key);
    if (!c) return over();
    if (!fresh) {
      try { if (!await listed(r)) return again(u.attempts + 3); } catch (e) { if (!e.expected) onError(e, "mandate"); return again(u.attempts + 3, e.after); }
      r = await read(s256); if (r?.state !== "active") return r?.state === "paused" ? again(3) : over();
      if (!u.attempts && await field.stops(r.connection, c, u.tool)) return void await conclude(s256, id, { state: "not_run", back: true });
    }
    const nonce = u.nonce ?? random(16), params = { name: u.tool, arguments: u.args }, meta = { [USE_MEMBER]: { type: MANDATE_1, mandate: r.member, use: u.member }, [RECEIPT_REQUEST]: "execution-1", [NONCE]: nonce }, body = sha256(engine.bodyOf("tools/call", params, meta));
    if (!await amend(r, s256, id, x => x.state === "pending" ? { ...x, nonce, attempts: u.attempts + 1, bodies: [...new Set([...x.bodies, body])] } : undefined)) return;
    await field.sending({ ownerId: r.ownerId, connection: r.connection, approvalId: id, tool: u.tool, args: u.args }, body);
    let got;
    try { got = await engine.call(r.connection, c, "tools/call", params, { approval_id: id }, deadline, meta, { typ: "agent-mandate-call+jwt", still: async () => (await read(s256))?.state === "active" }); }
    catch (e) {
      if (e.late || e.final) { await amend(r, s256, id, x => x.state === "pending" ? { ...x, attempts: u.attempts } : undefined); return (await read(s256))?.state === "paused" && !e.late ? again(3) : over(); } // this request did not leave
      if (e.code === "too_large") return void await conclude(s256, id, { state: "unknown", signals: ["unknown"] });
    }
    const m = meaning(got);
    if (!m.final) {
      if (got?.status === 429) await amend(r, s256, id, x => ({ ...x, notRun: x.notRun + 1 }));
      return again(u.attempts + 1, got?.after);
    }
    const jws = m.result?._meta?.[RECEIPT], refusal = m.result?._meta?.[REFUSED], earlier = u.attempts > u.notRun;
    // Whether the hold is new is the field's work. What is kept here are closed values and the receipt; the text is for the owner alone.
    if (m.final === "site_error" && m.result._meta?.[HELD] !== undefined && (await field.take(r.connection, c, m.result._meta, { listed: false }).catch(e => { onError(e, "mandate"); }))?.fresh) await engine.sooner(r.connection, r.grantId);
    const answer = { refused: m.final === "refused", malformed: m.final === "unknown", earlier, isError: m.final === "site_error", said: typeof refusal === "string" ? refusal.slice(0, 40) : refusal === undefined ? undefined : "?", held: m.result?._meta?.[HELD] !== undefined, awaiting: m.result?.structuredContent?.status === "awaiting_confirmation",
      text: m.result ? resultText(m.result).slice(0, 64 * 1024) : undefined, jws: typeof jws === "string" && jws.length <= MAX_RECEIPT ? jws : undefined, at: now() };
    const kept = await amend(r, s256, id, x => x.state === "pending" ? { ...x, answer } : undefined);
    if (kept) return judge(r, s256, kept);
    const late = await amend(r, s256, id, x => ({ ...x, answer, late: true })); // the mandate ended while the site was answering
    return late && checkLate(r, s256, late);
  }

  /** The table of 8.3. rec: what the receipt says, or undefined if there is none. */
  function outcomeOf(a, rec) {
    if (a.refused) return a.earlier ? { state: "unknown", refusal: true, noEffect: true, signals: ["unknown"] } : { state: "not_run", refusal: true, noEffect: true };
    if (a.malformed) return { state: "unknown", signals: ["unknown"] };
    const holds = ["valid", "differs"].includes(rec?.state), says = s => rec?.state === "valid" && !rec.conflict && rec.status === s, byError = a.isError ? "answered_with_error" : "answered";
    if (a.said !== undefined && a.isError) {
      const back = says("not_done"), bad = back ? [] : ["receipt"];
      if (a.said === "ended") return { state: "not_run", back, ends: true };
      if (a.said === "limit") return { state: "not_run", noEffect: true, signals: bad };
      if (a.said === "needs_person") return { state: "not_run", back, signals: ["needs_person", ...bad] };
      return { state: "not_run", back, refusal: a.said === "not_covered", noEffect: true, signals: bad };
    }
    if (a.awaiting || (holds && rec.status === "awaiting_confirmation")) return { state: "answered", signals: ["needs_person"] };
    if (a.held && a.isError) return says("not_done") ? { state: "not_run", back: true } : { state: "not_run", signals: ["receipt"] };
    if (!a.isError && says("done")) return { state: "answered" };
    if (a.isError && says("not_done")) return { state: "answered_with_error", back: true, noEffect: true };
    return { state: byError, signals: ["receipt"] };
  }
  /** The receipt read with the site's keys, or undefined while they cannot tell. One that is no receipt decides at once. */
  async function verdict(r, u) {
    const { jws } = u.answer; if (jws === undefined) return { state: "missing" }; const waited = now() - u.answer.at;
    try {
      const { kid } = decodeJwt(jws).header, siteKeys = await sites.keys(await sites.site(r.clientId), kid), siteKey = publicPart(siteKeys.find(k => k.kid === kid));
      if (!siteKey && waited < HOUR) return undefined;
      return { ...readReceipt(jws, siteKeys, { clientId: r.clientId, issuer, sub: r.sub, approvalId: u.id, approvedAt: u.at, bodies: u.bodies, tool: u.tool, args: u.args, outcome: u.answer.isError ? "site_error" : "sent", evidence: { evidence: MANDATE_1, statement_sha256: sha256(bytesOf(r.member.statement)), use_sha256: u.hash, key_sha256: r.key } }, now()), siteKey };
    } catch (e) { return !e.expected ? { state: "invalid", why: "form" } : waited < DAY ? undefined : { state: "invalid", why: "keys" }; }
  }
  const later = u => ({ at: now() + Math.min(HOUR, Math.max(2 * SECOND, now() - u.answer.at)) });
  async function judge(r, s256, u) {
    const needed = !u.answer.refused && !u.answer.malformed, rec = needed ? await verdict(r, u) : undefined; if (needed && !rec) return later(u);
    if (!await conclude(s256, u.id, outcomeOf(u.answer, rec), { receipt: rec })) { const x = await amend(r, s256, u.id, v => ({ ...v, late: true })); return x && checkLate(r, s256, x); }
  }
  /** An answer that came after the end decides nothing. Its receipt is kept for the owner. */
  async function checkLate(r, s256, u) { const rec = await verdict(r, u); if (!rec) return later(u); await amend(r, s256, u.id, x => ({ ...x, receipt: rec, late: false })); }

  // --- the work that outlives a request --------------------------------------------------------------------------------------
  async function step(job) {
    if (job.what === "created") return off ? createdOff(job, now, { read, end }) : telling.tellCreated(job, id => queue.run(id));
    if (job.what === "end") return telling.tellEnded(job);
    if (job.what === "use") return stepUse(job);
    // Once an hour: a date that passed, a recovery, a site that changed, and a notice that a stop left behind.
    const r = await current(job.s256); if (!r) return;
    if (r.state === "ended") { if (r.pending) await ended(job.s256, r); else if (r.notice && !r.notice.over && now() < r.notice.until) await add("end", job.s256); return; }
    if (r.pending) await add("use", job.s256, now(), r.pending.id);
    if (off) return whileOff(job, now, Math.min(now() + HOUR, r.exp * 1000), () => end(job.s256, "off"));
    try { if (r.state !== "pending" && await justChanged(r.clientId)) await pause(job.s256, ["site_changed"]); } catch (e) { if (!e.expected) onError(e, "mandate"); }
    return { at: Math.min(now() + HOUR, r.exp * 1000), off: undefined };
  }
  const queue = createQueue({ store, kind: "mandate-job", now, step, onError, lane: async v => sites.domainOf(v.clientId) });
  async function add(what, s256, at = now(), useId) { const r = await read(s256); if (r) await queue.add(useId ? `${what}:${s256}:${useId}` : `${what}:${s256}`, { what, s256, clientId: r.clientId, ...(useId ? { useId } : {}) }, at); }
  const kick = id => queue.run(id).catch(e => onError(e, "mandate"));
  /** The site has it: from now on it can be used. */
  async function taken(s256) { const next = await change(s256, x => x.state === "pending" ? { ...x, state: "active" } : undefined); if (next) await tell(next, s256); }
  const telling = createTelling({ noun: "mandate", urlOf: s => s.mandateUrl, created: "urn:agent-handle:event:mandate-created", ended: "urn:agent-handle:event:mandate-ended", ack: "agent-mandate-ack+jwt", store, now, issuer, keys, sites, connections, fetch, onError, emit,
    record: { read, change, list: ownerId => store.list("mandate", ownerId, 10_000), taken, end, sent } });
  telling.through(add);

  /** After the owner signed: member is { statement, authenticatorData, clientDataJSON, signature }. The caller checked everything. */
  async function make({ owner, id, c, m, s256, member, holder }) {
    const r = { ownerId: owner.id, connection: id, grantId: c.grantId, clientId: c.clientId, host: c.host, handle: c.handle, sub: c.sub, ref: c.ref, name: holder.name, kind: m.holder.kind, member, key: thumbprint(c.proofKey.jwk), ownerKey: c.proofKey, jwk: m.holder.cnf.jwk, holderId: m.holder.id, iat: m.iat, exp: m.exp, limits: m.limits,
      state: "pending", told: false, signals: [], units: [], lastSeq: 0, noted: [], row: { refusals: 0, noEffect: 0 }, signedAt: now() };
    if (!await telling.reserve(r, s256)) return false;
    // The work exists before the mandate, and does nothing if this write does not come: a stop in between would leave one that no site is ever told of.
    for (const [what, at] of [["watch", now() + HOUR], ["created", now() + LEAD]]) await queue.add(`${what}:${s256}`, { what, s256, clientId: r.clientId }, at);
    if (!await store.create("mandate", s256, r, options(r))) throw new Error("that mandate exists");
    await changedSite(c.clientId).catch(e => { if (!e.expected) onError(e, "mandate"); });
    await add("created", s256); await within(kick(`created:${s256}`), wait);
    return true;
  }

  const mine = async (ownerId, s256) => { const r = await read(s256); return r?.ownerId === ownerId ? current(s256) : null; };
  const shown = (s256, r) => ({ id: s256, connectionId: r.connection, host: r.host, name: r.name, kind: r.kind, state: r.state, signals: r.signals, why: r.why, say: r.state === "ended" ? `Ended: ${REASONS[r.why]}.${r.notice ? ` ${telling.say(r)}.` : ""}` : undefined, uses: r.units.length, limits: r.limits, signedAt: r.signedAt, expiresAt: r.exp * 1000, endedAt: r.endedAt });
  return {
    use, current, mine, read, change, make, pause, justChanged, compare, usesOf, unconfirmedText: telling.unconfirmedText, statementOf, shown,
    /** Every one of this person, newest first: identifiers, dates, closed values, and the name that the owner gave. */
    list: async ownerId => { const out = []; for (const { id, value } of await store.list("mandate", ownerId, 10_000)) out.push(shown(id, value.state === "ended" ? value : await current(id) ?? value)); return out.sort((a, b) => b.signedAt - a.signedAt); },
    /** One step of the owner, from any signed-in session (9.1). holder: it was lost, sold or replaced. */
    end: async (ownerId, s256, { holder = false } = {}) => { const r = await read(s256); return r?.ownerId === ownerId ? end(s256, holder ? "holder" : "owner") : false; },
    connectionEnded: async (id, c) => { for (const x of await ofConnection(c.ownerId, id, c.grantId)) await end(x.id, "connection", { knows: true }); },
    shownUntil: telling.shownUntil,
    /** The uses of a grant that may have reached the site since then: 0003 asks about them too. */
    sentOf: async (ownerId, connection, grantId, since) => { const out = []; for (const { id, value: r } of await store.list("mandate", ownerId, 10_000)) if (r.connection === connection && r.grantId === grantId) out.push(...(await sentSince(id, since)).map(u => ({ approvalId: u.id, tool: u.tool, at: u.at, mandateId: id, ran: ["valid", "differs"].includes(u.receipt?.state) && u.receipt.status === "done" }))); return out; },
    /** What there is to show a third party (section 10). It has texts of the site: for the owner, never for an agent. */
    record: async (ownerId, s256) => await mine(ownerId, s256) ? kept.record(ownerId, s256) : null,
    erase: kept.erase,
    tick: queue.tick, pull: queue.pull,
  };
}
export { REASONS, NOBODY };
