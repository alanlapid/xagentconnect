// What a site may start (proposal 0007; only with experimental.playbook): reading a move, the copy of the site's playbook,
// the owner's switches, and the places of what waits. Nothing here approves or sends anything.
import { sha256 } from "./jose.mjs";
import { depth, parseStrict, stable } from "./schema.mjs";
import { isStorable } from "./store.mjs";
import { refuse } from "./sites.mjs";
import { allows } from "./versions.mjs";
import { IF_IGNORED, isCategory, isSummary, isTool, keyOf, known, MAX_PLAYBOOK, playbookProblem, isSecretName } from "./playbook.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Said in the provider metadata: a proposal may have one option. A site sends one only where it reads this (0007, section 5). */
export const SINGLE = "agent_playbook_single_option_supported";
/** The site's member in the metadata of a message, and the provider's in the metadata of the Task and of a lent datum. */
export const MOVE = "agent_move", STATE = "agent_move_state", LENT = "agent_lent_datum";
/** The provider's own limits. A playbook can only lower them. */
export const LIMITS = { pending: { ask: 1, propose: 3 }, informPerDay: 10, connectionPerDay: 5, domainPerDay: 10, ownerPerDay: 20, refusals: 3, noDays: 90 };
const FRESH = HOUR, OLDEST = 2 * DAY, OPERATIONS = 100, DECIDED = 200;

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** Numbers that a JSON parser changes: what the owner sees would not be what the site wrote. */
const inexact = v => typeof v === "number" ? !Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?(Z|[+-]\d\d:\d\d)$/;

/**
 * The move a message carries, or undefined. Throws, in words for the site, if the form is wrong. Only the form is
 * looked at here, so the answer says nothing about the owner (section 5).
 */
export function readMove(message, body, act) {
  const v = isObject(message.metadata) ? message.metadata[MOVE] : undefined;
  if (v === undefined) return;
  const need = (ok, what) => { if (!ok) throw new Error(`${MOVE}: ${what}`); };
  const time = (x, name) => { need(typeof x === "string" && TIME.test(x) && !Number.isNaN(Date.parse(x)), `${name} is a time of RFC 3339`); return Date.parse(x); };
  need(act, "this connection has no actions");
  try { parseStrict(body); } catch { need(false, "an object has the same key twice"); }
  need(isObject(v), "an object is expected");
  need(["inform", "ask", "propose", "withdraw"].includes(v.move), "move is inform, ask, propose or withdraw");
  need(message.parts.some(p => typeof p.text === "string" && p.text.trim()), "the message needs a text that also makes sense without the move");
  const m = { move: v.move };
  if (v.move !== "inform") { need(isTool(v.operation_id), "operation_id has 1 to 64 letters, digits, _ . or -"); m.operation = v.operation_id; }
  if (v.move === "withdraw") return m;
  need(isCategory(v.category), "category has 1 to 40 lower case letters, digits or _"); m.category = v.category;
  need(typeof v.subject === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(v.subject), "subject names the booking or the like, in 1 to 64 letters, digits, _ . : or -"); m.subject = v.subject;
  if (v.move === "inform") return m;
  need(Number.isSafeInteger(v.revision) && v.revision >= 1 && v.revision <= 1e6, "revision is a whole number from 1"); m.revision = v.revision;
  need(isSummary(v.summary), "summary is one line of at most 200 characters");
  m.expiresAt = time(v.expires_at, "expires_at");
  if (v.move === "ask") { m.keepUntil = time(v.keep_until, "keep_until"); return m; }
  need(IF_IGNORED.includes(v.if_ignored), `if_ignored is ${IF_IGNORED.join(" or ")}`); m.ifIgnored = v.if_ignored;
  need(Array.isArray(v.options) && [1, 2, 3].includes(v.options.length), "options has 1 to 3 of your actions");
  m.options = v.options.map(o => {
    need(isObject(o) && typeof o.option_id === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(o.option_id), "option_id has 1 to 32 letters, digits, _ or -");
    need(isTool(o.tool), "tool is the name of one of your actions");
    const a = o.arguments;
    need(isObject(a) && depth(a, 17) <= 16 && Buffer.byteLength(JSON.stringify(a)) <= 8 * 1024 && isStorable(JSON.stringify(a)) && !inexact(a), "arguments is an object of at most 8 KB, whose numbers are exact");
    return { id: o.option_id, tool: o.tool, args: a };
  });
  need(new Set(m.options.map(o => o.id)).size === m.options.length && new Set(m.options.map(o => stable([o.tool, o.args]))).size === m.options.length, "the options are different from each other");
  return m;
}

/**
 * The switches are kept in the record of the connection, so that they end with the grant and a new grant starts with
 * none. They exist only on a connection made under 0.2: v0.1 says that a site message never creates a proposal. Beside them, the places of what waits. A proposal or a question counts only while its place is there, so one
 * atomic write replaces, withdraws or cancels it, whatever arrives at the same time.
 */
export function createMoves({ path, store, now, sites, fetch, connections, pages, respond, verify, csrf, onError }) {
  // --- the copy of the playbook ---------------------------------------------------------------------
  const bookId = clientId => sha256(clientId);
  /** Reads it again, at most every hour for each site. Called daily for every connection with actions, whatever its owner chose. */
  async function refresh(connection, grantId) {
    const c = await connections.usable(connection, grantId); if (!allows(c, "playbook")) return;
    const id = bookId(c.clientId), old = (await store.get("playbook", id))?.value; if (old && now() - old.at < FRESH) return;
    try {
      const { playbookUrl } = await sites.site(c.clientId), at = now(); let doc = null;
      if (playbookUrl) {
        const r = await fetch(playbookUrl, { timeout: 5000, limit: MAX_PLAYBOOK, headers: { accept: "application/json" } });
        if (![404, 410].includes(r.status)) { // these two mean that there is none any more
          if (r.status !== 200 || !/^application\/json\b/i.test(r.headers.get("content-type") ?? "")) throw new Error("the site did not answer with its playbook");
          doc = parseStrict(r.text); const problem = playbookProblem(doc, c.clientId) ?? (isStorable(JSON.stringify(doc)) ? null : "it holds characters that cannot be shown");
          if (problem) throw new Error(`the playbook is not usable: ${problem}`);
        }
      }
      for (let n = 0; n < 5; n++) { const held = await store.get("playbook", id), o = { expiresAt: at + OLDEST }; if (held ? held.value.at > at || await store.replace("playbook", id, held.version, { at, doc }, o) : await store.create("playbook", id, { at, doc }, o)) return; }
    } catch (e) { onError(e, "playbook"); } // the last good copy serves, for two days at most
  }
  /** { doc, entries: Map of key to { entry, hash } }, or undefined while there is no usable copy. */
  async function bookOf(c) {
    const held = (await store.get("playbook", bookId(c.clientId)))?.value; if (!held || now() - held.at >= OLDEST) return;
    return { doc: held.doc, entries: new Map(held.doc ? known(held.doc).map(entry => [keyOf(entry), { entry, hash: sha256(stable(entry)) }]) : []) };
  }

  // --- the switches ---------------------------------------------------------------------------------
  /** A switch holds for the very words the owner saw. If the site changes them, it is off until the owner looks again. */
  const enabled = (c, key, book) => { const on = allows(c, "playbook") && c.moves?.on[key], held = book?.entries.get(key); return on && held?.hash === on.hash ? { since: on.since, entry: held.entry } : null; };
  /** May this item, made under a switch, still be decided? */
  async function stands(c, id, { key, since }) {
    const on = allows(c, "playbook") && c.moves?.on[key]; if (!on || on.since !== since || !c.moves.open.some(x => x.id === id)) return false;
    const book = await bookOf(c); return !book || book.entries.get(key)?.hash === on.hash; // out of reach for a while is not a change
  }
  const strikes = m => m.no < LIMITS.refusals ? m : { ...m, on: Object.fromEntries(Object.entries(m.on).filter(([k]) => k.startsWith("inform:"))), open: [], no: 0, paused: true };
  const without = (ops, op) => ops.filter(x => x.op !== op);
  /** Decided, or out of time: the operation is over, and no later revision of it comes back (section 6). */
  const closed = (ops, op) => [...without(ops, op), { op, rev: ops.find(x => x.op === op)?.rev || 1, closed: true }];
  /** Places whose time ran out are free again, and count as "not approved". */
  const swept = m => { const open = m.open.filter(x => x.until > now()), late = m.open.filter(x => !open.includes(x)); return strikes({ ...m, open, ops: late.reduce((ops, x) => closed(ops, x.op), m.ops), no: m.no + late.length }); };
  /** The owner decided on it, or it ran out of time: closed, with a revision. One that the site took back has none. */
  const decided = x => !!x?.closed && x.rev > 0;
  /**
   * What is remembered. What a site can add for nothing (an operation it takes back, one there was no room for) has places
   * of its own, so that it never pushes out one that the owner decided on or that still waits.
   */
  const remembered = (ops, open) => {
    const waits = new Set(open.map(x => x.op)), cheap = new Set(ops.filter(x => !decided(x) && !waits.has(x.op)).slice(0, -OPERATIONS)), old = new Set(ops.filter(decided).slice(0, -DECIDED));
    return ops.filter(x => !cheap.has(x) && !old.has(x));
  };
  const short = v => sha256(v).slice(0, 22);

  /**
   * A place for one proposal or question. Answers { state, replaced }: "ok", "off", "old" or "limit", and what gives way
   * to it: an earlier revision, or an earlier one about the same subject. Those are gone also if this one is not prepared.
   */
  async function reserve(connection, grantId, { id, key, since, at, until, operation, revision, subject }, pending) {
    const move = key.split(":")[0], op = short(operation), about = short(subject); let answer;
    await connections.change(connection, c => {
      answer = { state: "off", replaced: [] }; if (!connections.live(c) || c.grantId !== grantId || c.moves?.on[key]?.since !== since) return;
      const m = swept(c.moves); if (!m.on[key]) return { ...c, moves: m };
      if (m.open.some(x => x.id === id)) { answer.state = "ok"; return; }
      const before = m.ops.find(x => x.op === op), rivals = m.open.filter(x => x.op === op || (x.move === move && x.about === about));
      if (before && (before.closed || before.rev >= revision) || rivals.some(x => x.at > at)) { answer.state = "old"; return { ...c, moves: m }; }
      const open = m.open.filter(x => !rivals.includes(x)), own = open.filter(x => x.move === move);
      answer.replaced = rivals.map(x => x.id);
      const room = own.length < LIMITS.pending[move] && own.filter(x => x.key === key).length < (pending ?? Infinity);
      answer.state = room ? "ok" : "limit";
      return { ...c, moves: { ...m, open: room ? [...open, { id, key, move, op, about, at, until }] : open, ops: remembered([...without(m.ops, op), { op, rev: revision }], room ? [...open, { op }] : open) } };
    });
    return answer;
  }
  /** Something is no longer waiting. Three in a row that the owner refused or let expire turn off what asks for a decision. */
  async function release(connection, grantId, id, status) {
    try {
      await connections.change(connection, c => {
        const place = c.grantId === grantId && c.moves?.open.find(x => x.id === id); if (!place) return;
        const m = c.moves, over = ["approved", "given"].includes(status), no = ["rejected", "declined", "expired"].includes(status);
        const ops = over || no ? closed(m.ops, place.op) : m.ops;
        return { ...c, moves: strikes({ ...m, ops, open: m.open.filter(x => x.id !== id), no: over ? 0 : m.no + (no ? 1 : 0) }) };
      });
    } catch (e) { onError(e, "playbook"); } // the place frees itself when its time runs out
  }
  /** Takes an operation back, with all its revisions, also one that is still on its way. Answers what was waiting. */
  async function withdraw(connection, grantId, operation) {
    const op = short(operation); let gone;
    await connections.change(connection, c => {
      gone = undefined; if (!connections.live(c) || c.grantId !== grantId) return;
      const m = c.moves ?? { on: {}, open: [], ops: [], no: 0 }; // kept also before anything was ever turned on
      gone = m.open.find(x => x.op === op)?.id;
      const open = m.open.filter(x => x.op !== op), before = m.ops.find(x => x.op === op);
      return { ...c, moves: { ...m, open, ops: remembered([...without(m.ops, op), decided(before) ? before : { op, rev: 0, closed: true }], open) } };
    });
    return gone;
  }

  // --- the owner's page -----------------------------------------------------------------------------
  async function mine(ownerId, id) {
    const c = (await connections.get(id))?.value;
    if (!c || c.ownerId !== ownerId || !c.act || !await connections.usable(id, c.grantId)) throw refuse(404, "There is no such connection with actions.");
    if (!allows(c, "playbook")) throw refuse(400, "This connection was made under an earlier version, where a site cannot start anything. To choose what it may start, connect the site again.");
    return c;
  }
  const PURPOSE = "playbook", binding = (id, c, chosen) => [id, c.grantId, c.clientId, chosen.map(x => [x.key, x.hash])];
  const shown = (c, book) => [...(book?.entries ?? [])].map(([key, { entry }]) => ({ key, entry, on: !!enabled(c, key, book), changed: !!c.moves?.on[key] && !enabled(c, key, book) }));
  async function page(owner, id) {
    const c = await mine(owner.id, id), book = await bookOf(c);
    return respond.page(pages.playbook({ id, siteHost: c.host, handle: c.handle, objective: book?.doc?.objective, read: !!book, moves: shown(c, book), paused: !!c.moves?.paused, limits: LIMITS, csrf: csrf(owner) }));
  }
  /** What a form chose, as the playbook is now. Moves that are not in it are refused, never skipped in silence. */
  async function chosenOf(c, keys) {
    const book = await bookOf(c), chosen = [...new Set(keys)].sort().map(key => ({ key, ...book?.entries.get(key) }));
    if (!chosen.length || chosen.some(x => !x.hash)) throw refuse(400, chosen.length ? "The site changed its playbook. Look at it again." : "Choose at least one.");
    if (chosen.some(x => x.entry.move === "ask" && isSecretName(x.entry.datum.name))) throw refuse(400, "This question asks for a password, a code or payment data. It cannot be turned on.");
    return chosen;
  }
  async function review(owner, id, form) {
    const c = await mine(owner.id, id), chosen = await chosenOf(c, form.getAll("m"));
    return respond.page(pages.playbookReview({ id, siteHost: c.host, chosen: chosen.map(x => x.entry), limits: LIMITS, fields: { moves: chosen.map(x => x.key).join(" ") }, options: await verify.options(owner, PURPOSE, binding(id, c, chosen)) }));
  }
  /** On: only here, with the passkey, for this grant, for these moves in these words. */
  async function allow(owner, id, form) {
    const there = respond.redirect(`${path}/playbook/${id}`); if (form.get("decision") !== "approve") return there;
    const c = await mine(owner.id, id), chosen = await chosenOf(c, (form.get("moves") ?? "").split(" ").filter(Boolean));
    await verify.check(owner, PURPOSE, binding(id, c, chosen), form.get("assertion"));
    const done = await connections.change(id, x => {
      if (!connections.live(x) || x.grantId !== c.grantId) return;
      const { paused, ...m } = x.moves ?? { on: {}, open: [], ops: [] };
      return { ...x, moves: { ...m, no: 0, on: { ...m.on, ...Object.fromEntries(chosen.map(k => [k.key, m.on[k.key]?.hash === k.hash ? m.on[k.key] : { since: now(), hash: k.hash }])) } } };
    });
    if (!done) throw refuse(400, "The connection ended meanwhile.");
    return there;
  }
  /** Off: one press, or your own software. One move, or all of them. Answers whether anything was on. */
  async function stop(ownerId, id, key) {
    const c = (await connections.get(id))?.value; if (!c || c.ownerId !== ownerId) return false;
    return !!await connections.change(id, x => {
      if (x.ownerId !== ownerId || !x.moves || !(key === undefined ? Object.keys(x.moves.on).length : Object.hasOwn(x.moves.on, key))) return;
      return { ...x, moves: { ...x.moves, on: key === undefined ? {} : Object.fromEntries(Object.entries(x.moves.on).filter(([k]) => k !== key)), open: key === undefined ? [] : x.moves.open.filter(p => p.key !== key) } };
    });
  }
  /** [{ move, category, on }]. The category is a word of the site: for your own screens, not for an agent. */
  async function state(ownerId, id) {
    const c = (await connections.get(id))?.value; if (c?.ownerId !== ownerId || !connections.live(c) || !allows(c, "playbook")) return [];
    return shown(c, await bookOf(c)).map(({ entry, on }) => ({ move: entry.move, category: entry.category, on }));
  }
  return { refresh, bookOf, enabled, stands, reserve, release, withdraw, page, review, allow, stop, state };
}
