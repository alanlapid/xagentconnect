// People who use different providers write to each other (proposal 0015, a draft for v0.3). Off unless you ask for it.
// createProvider mounts it with experimental.people; an operator with code of its own can mount createPeople alone.
//
// What a person decides comes in two steps, because nothing goes out without a tap: prepare...() answers exactly what your
// screen has to show and an approval that works once; approve() is what the tap on that screen calls. Never let an agent,
// a model or a tool call approve(), accept(), or anything below that says "the person". What arrives is text of a stranger:
// show it as inert text, and give it to no model with tools, private data or memory (section 8).
import { hostOf as nameOf, blocks, LIMITS, maySend, newBook, nextLook, person as canonical, step } from "./people-contacts.mjs";
import { CARD_PATH, createCard, createFetches, findInbox, INBOX_PATH, isIssuer, PEOPLE_FILE, reached, readCard, readHost, readIssuer } from "./people-find.mjs";
import { CATEGORIES, checkRequest, errorBody, FILE_FORMAT, FILE_TYPE, HEADERS, MAX_BODY, readAnswer, readFile, REASONS, receivedBody, writeBody, writeToken } from "./people-token.mjs";
import { isHandle, normalizeHandle } from "./handle.mjs";
import { decodeJwt, random, sha256, signJwt, thumbprint } from "./jose.mjs";
import { createQueue } from "./queue.mjs";
import { safeFetch } from "./safe-fetch.mjs";
import { storable } from "./store.mjs";

const SECOND = 1000, HOUR = 3600, DAY = 24 * HOUR, MINUTE = 60, GIVE_UP = 72 * HOUR;
const no = (status, message) => Object.assign(new Error(message), { status, expected: true });
/** Money, codes, accounts, identity papers and passwords, in words that code can see: then the passkey is needed to send it, and a mark is shown on what arrives. */
const TOUCHY = /\p{Sc}|\b(?:usd|eur|gbp|pay|payment|invoice|transfer|iban|bank|card|password|passcode|pin|otp|code|crypto|wallet|passport|address|contract|agree)\b|(?:\d[ -]?){6,}|[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,}/iu;
export const needsCare = text => TOUCHY.test(text);
/** Per day. A bound issuer has its own; the rest count for their domain; and all new domains together share one. */
const REQUESTS = { bound: 20_000, known: 10_000, fresh: 1000, freshKnocks: 100, allFresh: 20_000, eachDomain: 30, inTotal: 1000 };
export const peopleProblems = o => [
  ...(["onEvent", "onReport"].every(k => typeof o?.[k] === "function") ? [] : ["people: onEvent(e), which tells the person, and onReport(r), which brings a report to somebody of yours who looks at it"]),
  ...(["refused", "known", "knocksPerDay"].every(k => o?.[k] === undefined || typeof o[k] === "function") ? [] : ["people: refused(issuer), known(domain) and knocksPerDay(agent) are functions"])];

/**
 * What the module keeps about one person, read and deleted without the module: createProvider needs both also after
 * somebody turned it off. id: the agent.
 */
export function peopleRecords(store) {
  const rowsOf = (id, contact, limit) => store.list("people-message", `${id}\n${contact}`, limit);
  const book = async id => (await store.get("people-book", id))?.value;
  /** Not of a person who had this agent id before (6.4). A caller whose agents have no owners has one person for each id. */
  const bookOf = async (id, ownerId) => { const v = await book(id); return v?.owner === ownerId ? v : undefined; };
  const all = async (kind, group) => { for (let rows; (rows = await store.list(kind, group, 200)).length;) for (const r of rows) await store.take(kind, r.id); };
  return {
    has: async (id, ownerId) => !!await bookOf(id, ownerId),
    /** With the texts of others: for that person, never for an agent. */
    async export(id, ownerId) {
      const b = (await bookOf(id, ownerId))?.book, waiting = (map, who) => Object.values(b?.[map] ?? {}).map(k => ({ ...who(k), reason: k.reason, at: k.at, state: k.state }));
      return { address: b?.address ?? null, blocked: b?.blocked ?? [], blocked_hosts: b?.blockedHosts ?? [], knocks_sent: waiting("asked", k => ({ address: k.to, issuer: k.issuer })), knocks_received: waiting("knocks", k => ({ address: k.from, issuer: k.iss })),
        contacts: b ? await Promise.all(Object.values(b.contacts).map(async c => ({ address: c.address, issuer: c.issuer, state: c.state, since: c.since, messages: (await rowsOf(id, c.id, 100_000)).map(r => r.value) }))) : [] };
    },
    drafts: id => all("people-draft", id),
    /** All of it at once, for a module that is off: nothing is served then, so nobody can be told. The peers get no answer about this person any more. address: that of the agent now. servedAs(address): the id of the agent that has it, because somebody else may have an older one. */
    async erase(id, address, servedAs) {
      const v = await book(id);
      for (let rows; (rows = await store.list("people-thread", id, 200)).length;) for (const t of rows) { await all("people-message", `${id}\n${t.value.contact}`); await store.take("people-thread", t.id); }
      await all("people-draft", id); await all("people-out", id);
      for (const contact of Object.keys(v?.book.contacts ?? {})) await store.take("people-check", sha256(`${id}\n${contact}`));
      for (const issuer of v?.bound ?? []) await store.take("people-bound", sha256(`${issuer}\n${id}`));
      for (const a of new Set([v?.book.address, address].filter(isHandle).map(a => canonical(a)))) { const now = [await servedAs(a), await servedAs(a.replace("@", "."))].find(x => x !== undefined && x !== id); if (now === undefined) await all("people-in", a); if ((await store.get("people-address", a))?.value.id === id) await store.take("people-address", a); }
      await store.take("people-book", id);
    },
  };
}

/**
 * o: { issuer, name, store, keys, agents: { byHandle, byId }, registrableDomain, domains, onEvent, onReport,
 *      refused, known, knocksPerDay, limits, fetch, now, onError, waitUntil }. store, keys and agents are those of createProvider.
 */
export function createPeople(o) {
  const wrong = peopleProblems(o); if (wrong.length) throw new Error(wrong.join("\n"));
  const { issuer, name, keys, agents, registrableDomain, onError = e => console.error(`[people] ${e.message}`), now = Date.now, fetch = safeFetch } = o;
  // Whatever a peer writes can be kept, also in a store that refuses some characters.
  const s = o.store, store = { ...Object.fromEntries(["get", "take", "list", "due", "count"].map(k => [k, (...a) => s[k](...a)])), create: (k, id, v, x) => s.create(k, id, storable(v), x), replace: (k, id, n, v, x) => s.replace(k, id, n, storable(v), x) };
  const domains = new Set((o.domains ?? [new URL(issuer).hostname]).map(d => d.toLowerCase())), limits = { ...LIMITS, ...o.limits }, requests = { ...REQUESTS, ...o.limits };
  const records = peopleRecords(store);
  const seconds = () => Math.floor(now() / 1000), domainOf = iss => { const h = new URL(iss).hostname; return registrableDomain(h) ?? h; };
  const card = createCard({ issuer, name, keys, now }), fetches = createFetches({ store, now, registrableDomain, limits: requests });
  const isOurs = host => domains.has(host) || domains.has(host.slice(host.indexOf(".") + 1));

  // --- documents of others ------------------------------------------------------------------------------------------
  const hostDoc = (host, more) => isOurs(host) ? { value: { issuer } } : fetches({ url: `https://${host}${PEOPLE_FILE}`, kind: "host", ...more }, () => readHost(fetch, host));
  const issuerDoc = (iss, more) => fetches({ url: iss, kind: "issuer", by: iss, ...more }, mayRead => readIssuer(fetch, iss, mayRead));
  /** For one of our people. A copy that says no is read once more before it counts. */
  async function lookup(address, contact) {
    const source = again => { const own = { own: true, again }, open = async p => { const r = await p; return r.value ?? { away: true }; };
      return { host: h => open(hostDoc(h, own)), issuer: i => open(issuerDoc(i, own)), card: u => open(fetches({ url: u, kind: "card", ...own }, () => readCard(fetch, u))) }; };
    const first = await findInbox(address, source(false), { now: seconds(), contact }); return first.inbox || first.away ? first : findInbox(address, source(true), { now: seconds(), contact });
  }

  // --- one person's book --------------------------------------------------------------------------------------------
  /** Whose address is this, in either form? Somebody who left is still found while the book is. */
  async function whose(address) {
    const at = address.indexOf("@"), other = at > 0 ? `${address.slice(0, at)}.${address.slice(at + 1)}` : canonical(address);
    for (const h of [address, other]) if (isHandle(h)) { const a = await agents.byHandle(h); if (a) return a.id; }
    return (await store.get("people-address", canonical(address)))?.value.id ?? null;
  }
  const load = async id => (await store.get("people-book", id))?.value.book;
  /** The book is of a person who had this agent id before: whoever has it now sees nothing of it and does nothing in it (6.4). */
  const isOther = async (id, v) => { const a = v && await agents.byId(id); return !!a && a.ownerId !== v.owner; };
  /** The book for the person's own screens. */
  const own = async id => { const v = (await store.get("people-book", id))?.value; return v && !await isOther(id, v) ? v.book : undefined; };
  const mine = async id => { if (await isOther(id, (await store.get("people-book", id))?.value)) throw no(409, "Another person had this account before. Try again later."); };
  const byLocal = (map, local) => Object.values(map).find(x => x.local === local);
  /**
   * Changes the book, and keeps in the same record what has to go out and what the person has to hear, so that a crash
   * loses neither. make(book) answers the event, or nothing. Answers what the event did, or null.
   */
  async function change(id, make, more = {}) {
    for (let n = 0; n < 30; n++) {
      const held = await store.get("people-book", id); let v = held?.value;
      if (!v) { const a = await agents.byId(id); if (!a) return null; v = { book: newBook(a.handle, issuer), owner: a.ownerId, out: [], tell: [], bound: [] }; }
      const e = make(v.book); if (v.until && ["knock", "accept"].includes(e?.person)) return null; // the account was closed while this tap was at work: nobody would end what it begins
      if (!e || ((e.person || more.own) && !more.closing && await isOther(id, v))) return null; const at = e.at ?? seconds(), perDay = e.person === "knock" && o.knocksPerDay ? Math.min(limits.knocksOut, await o.knocksPerDay(await agents.byId(id))) : limits.knocksOut;
      const r = step(v.book, { ...e, at }, { limits: { ...limits, knocksOut: perDay }, domainOf, known: () => more.known === true });
      const { contacts, knocks, asked } = v.book; for (const [k, x] of [knocks, asked, contacts].flatMap(m => Object.entries(m))) x.local ??= knocks[k]?.local ?? asked[k]?.local ?? contacts[k]?.local ?? `pc_${random(12)}`;
      for (const { wire, contact, kind, to, ...x } of r.sent) {
        const messageId = (kind === "message" || kind === "knock" ? more.messageId : undefined) ?? random(18), body = writeBody({ messageId, contact, kind, from: wire.from, to, ...x });
        v.out.push({ messageId, id, contact, kind, from: wire.from, to, issuer: wire.issuer, at, body, ...(x.new_address ? { own: x.old_address === x.new_address, coming: x.new_issuer === issuer } : {}), ...(kind === "message" || kind === "knock" ? { approved: { at, message_id: messageId, to, issuer: more.approvedIssuer ?? wire.issuer, ...(kind === "knock" ? { reason: x.reason } : { text: x.text }) } } : {}),
          ...(kind === "message" ? { record: { text: x.text, ai_generated: x.ai_generated, in_reply_to: more.replyTo ?? null } } : {}) });
      }
      const local = k => contacts[k]?.local ?? knocks[k]?.local ?? asked[k]?.local;
      for (const { what, contact, ...x } of r.shown) v.tell.push({ id: random(12), what, at, ...(contact === undefined ? {} : { contact: local(contact), of: contact }), ...x, ...(x.other ? { other: local(x.other) } : {}) });
      if (await save(id, held, v)) { if (!held) await store.create("people-address", canonical(v.book.address), { id }); await flush(id); return r; }
    }
    throw new Error("the contacts of a person could not be written");
  }
  const issuersOf = b => [...new Set([...Object.values(b.contacts).filter(c => ["open", "waiting", "suspended", "left"].includes(c.state)).map(c => c.issuer), ...Object.values(b.asked).filter(k => k.state === "waits").map(k => k.issuer)])].sort();
  function save(id, held, v) {
    const busy = v.out.length || v.tell.length || issuersOf(v.book).join() !== v.bound.join(), look = nextLook(v.book), options = { ...(busy ? { at: now() + MINUTE * SECOND } : look ? { at: look * SECOND } : {}), ...(v.until ? { expiresAt: v.until } : {}) };
    return held ? store.replace("people-book", id, held.version, v, options) : store.create("people-book", id, v, options);
  }
  /** Hands on what the book holds for others. Doing it twice does no harm: every piece has its identifier. */
  async function flush(id) {
    const v = (await store.get("people-book", id))?.value; if (!v) return; const { book } = v, want = issuersOf(book), done = new Set(), wrote = v.out.some(x => ["message", "knock"].includes(x.kind)) || v.tell.some(x => x.what === "message"), other = v.tell.length > 0 && await isOther(id, v);
    for (const i of want) if (!v.bound.includes(i)) await store.create("people-bound", sha256(`${i}\n${id}`), {}, { group: i });
    for (const i of v.bound) if (!want.includes(i)) await store.take("people-bound", sha256(`${i}\n${id}`));
    for (const { record, ...x } of v.out) {
      if (record) await keepMessage(id, x.contact, x.messageId, { mine: true, ...record, at: x.at, status: "goes" }, v.until);
      await out.add(x.messageId, x); done.add(x.messageId);
    }
    for (const { of, ref, ...x } of v.tell) {
      let more = {};
      if (x.what === "message") {
        // In the place of the peer's own identifiers, ours: nobody but the wire and the proof sees those (section 8).
        const answers = ref.in_reply_to && (await kept(id, of, ref.in_reply_to, true) ?? await kept(id, of, ref.in_reply_to, false))?.local;
        await keepMessage(id, of, ref.messageId, { mine: false, text: x.text, ai_generated: x.ai_generated, in_reply_to: answers ?? null, at: x.at, proof: ref.proof }, v.until);
        const row = await kept(id, of, ref.messageId, false); if (row && row.proof.token !== ref.proof.token) { done.add(x.id); continue; } // that identifier was used before: what is shown is always what is kept, with its proof
        more = { message: row?.local, in_reply_to: answers ?? null, care: needsCare(x.text) };
      }
      if (x.what === "contact" && book.contacts[of]) await meet(domainOf(book.contacts[of].issuer), id);
      if (x.what === "suspended") await store.create("people-check", sha256(`${id}\n${of}`), { id, contact: of, n: 0 }, { at: now() + HOUR * SECOND });
      if (other) { done.add(x.id); continue; }
      try { await o.onEvent({ person: id, ...x, ...more }); } catch (e) { onError(e, "people event"); continue; }
      done.add(x.id);
    }
    for (let n = 0; n < 30; n++) {
      const held = await store.get("people-book", id); if (!held) return; const w = held.value;
      if (w.until && wrote) await forget(id, w); // the account is closed, maybe since this began: what it wrote goes too, also if the product could not be told
      const next = { ...w, bound: want, out: w.out.filter(x => !done.has(x.messageId)), tell: w.tell.filter(x => !done.has(x.id)) }; if (await save(id, held, next)) return;
    }
  }
  /** Ours and theirs apart: the peer chooses its identifiers, and may take one of ours. */
  const messageKey = (id, contact, messageId, mine) => sha256(`${id}\n${contact}\n${mine ? "mine" : "theirs"}\n${messageId}`), kept = async (...a) => (await store.get("people-message", messageKey(...a)))?.value;
  /** Once, however often it comes. The thread is the list by which the texts of a closed account are found again. */
  async function keepMessage(id, contact, messageId, value, until) {
    const last = until ? { expiresAt: until } : {}; // the account is closed: what still arrives goes with the rest
    await store.create("people-thread", sha256(`${id}\n${contact}`), { contact }, { group: id, ...last });
    await store.create("people-message", messageKey(id, contact, messageId, value.mine), { local: `pm_${random(12)}`, ...value }, { group: `${id}\n${contact}`, ...last });
  }
  /** Of a closed account: what did not go out yet does not, and the texts go, or with the book if the person left for another provider (section 9). */
  async function forget(id, { book, until }) {
    for (const m of await store.list("people-out", id, 100_000)) if (["message", "knock"].includes(m.value.kind)) await store.take("people-out", m.id);
    // Also by the contacts of the book: a write that was under way may have its thread deleted already.
    const threads = await store.list("people-thread", id, 100_000);
    for (const contact of new Set([...Object.keys(book.contacts), ...threads.map(t => t.value.contact)])) {
      const group = `${id}\n${contact}`, stays = book.contacts[contact]?.state === "left";
      if (stays) for (const m of await store.list("people-message", group, 100_000)) { for (let row = m; row && !await store.replace("people-message", m.id, row.version, row.value, { group, expiresAt: until });) row = await store.get("people-message", m.id); } else for (let rows; (rows = await store.list("people-message", group, 200)).length;) for (const m of rows) await store.take("people-message", m.id);
    }
    for (const t of threads) await store.take("people-thread", t.id);
  }
  /** A domain is no longer new when three different people here have a contact there, or when your code says so. */
  async function meet(domain, id) { for (let n = 0; n < 5; n++) { const held = await store.get("people-domain", domain), of = held?.value.of ?? [], mark = sha256(id); if (of.length >= 3 || of.includes(mark)) return; if (held ? await store.replace("people-domain", domain, held.version, { of: [...of, mark] }) : await store.create("people-domain", domain, { of: [mark] })) return; } }
  const isKnown = async domain => await o.known?.(domain) === true || ((await store.get("people-domain", domain))?.value.of.length ?? 0) >= 3;

  // --- what arrives -------------------------------------------------------------------------------------------------
  const isBound = async iss => (await store.list("people-bound", iss, 1)).length > 0, over = key => store.get("people-limited", sha256(key));
  /** Counts one, and remembers for an hour that a limit was passed, so that it is seen before the next fetch. */
  async function room(key, max) { if (await store.count(`people-in:${key}`, DAY * SECOND) <= max) return true; await store.create("people-limited", sha256(key), {}, { expiresAt: now() + HOUR * SECOND }); return false; }
  const json = (value, status = 200, headers = {}) => new Response(value === null ? null : JSON.stringify(value), { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...(value === null ? {} : { "content-type": "application/json" }), ...headers } });

  async function inbox(request) {
    const chunks = []; let size = 0, bytes; for await (const c of request.body ?? []) { if ((size += c.length) > MAX_BODY) { bytes = null; break; } chunks.push(c); } bytes ??= size > MAX_BODY ? null : Buffer.concat(chunks);
    let doc, bound, fresh; const at = seconds();
    const r = await checkRequest({ header: n => request.headers.get(n), bytes, now: at }, { issuer, inbox: issuer + INBOX_PATH }, {
      async limited(iss) { bound = await isBound(iss); if (bound) return !!await over(`iss ${iss}`); fresh = !await isKnown(domainOf(iss)); return !!await over(`domain ${domainOf(iss)}`) || (fresh && !!await over("fresh")); },
      async keys(iss, kid) { let x = await issuerDoc(iss, { bound }); if (x.value?.keys && !x.value.keys.some(k => k.kid === kid)) x = await issuerDoc(iss, { bound, again: true }); if (!x.value) return null; doc = x.value; return doc.keys ?? []; },
      firstUse: (iss, jti, exp) => store.create("people-jti", sha256(`${iss}\n${jti}`), {}, { expiresAt: (exp + 31) * SECOND }),
      counted: async iss => bound ? room(`iss ${iss}`, requests.bound) : await room(`domain ${domainOf(iss)}`, fresh ? requests.fresh + requests.freshKnocks : requests.known) && (!fresh || await room("fresh", requests.allFresh)),
      refused: async iss => await o.refused?.(iss) === true,
      async issuerOf(host, iss, again) { const x = await hostDoc(host, { by: iss, bound, again }); return x.value ? x.value.issuer ?? undefined : null; },
      seen: async (iss, id) => (await store.get("people-used", sha256(`${iss}\n${id}`)))?.value });
    if (r.status === 401) return json(null, 401, { "www-authenticate": 'Bearer error="invalid_token"' });
    if (r.status !== 200) return json(null, r.status, r.status === 429 ? { "retry-after": "3600" } : r.status === 503 ? { "retry-after": "60" } : {});
    if (r.error) return json(errorBody(r.error)); if (r.repeat) return json(receivedBody(r.id, r.request, r.repeat.answer));
    const { request: { messageId, contextId, out: x }, iss } = r, id = sha256(`${iss}\n${messageId}`);
    if (x.kind === "knock" && !bound && fresh && !await room(`knocks ${domainOf(iss)}`, requests.freshKnocks)) return json(null, 429, { "retry-after": "3600" });
    // Kept first, then answered, and only then does anybody look whether there is such a person (6.3, step 6).
    const lane = canonical(x.to), answer = random(18);
    await store.create("people-in", id, { iss, contextId, messageId, x, at, lane, keys: r.keys, endorsements: doc.endorsements, proof: { token: r.token, body: bytes.toString("utf8"), key: r.key, at } }, { group: lane, at: now() });
    if (!await store.create("people-used", id, { body_sha256: r.body_sha256, answer }, { expiresAt: now() + 8 * DAY * SECOND })) {
      const before = (await store.get("people-used", id))?.value; return before?.body_sha256 === r.body_sha256 ? json(receivedBody(r.id, r.request, before.answer)) : json(errorBody({ code: -32602, reason: "MESSAGE_ID_REUSED", id: r.id }));
    }
    const work = new Promise(go => setImmediate(go)).then(() => drain(lane)).catch(e => onError(e, "people")); o.waitUntil?.(work);
    return json(receivedBody(r.id, r.request, answer));
  }

  /** What came for one person, in the order in which it came, by one process at a time. */
  async function drain(lane) {
    for (let more = true; more;) {
      if (!await store.create("people-lane", lane, {}, { expiresAt: now() + 2 * MINUTE * SECOND })) return;
      // list() gives the newest: with more than a page, all of them, or a message would be taken before the `accept` it follows.
      const waiting = async () => { const page = await store.list("people-in", lane, 500); return page.length < 500 ? page : store.list("people-in", lane, 100_000); };
      try { for (let rows; (rows = await waiting()).length;) for (const row of rows.reverse()) {
        try { await take(row.value); } catch (e) {
          // Later ones wait for it, so that nothing is seen out of order; what fails ten times is given up.
          onError(e, "people"); const tries = (row.value.tries ?? 0) + 1; if (tries < 10) return void await store.replace("people-in", row.id, row.version, { ...row.value, tries }, { group: lane, at: now() + tries * MINUTE * SECOND });
        }
        await store.take("people-in", row.id);
      } } finally { await store.take("people-lane", lane); }
      more = (await store.list("people-in", lane, 1)).length > 0;
    }
  }
  async function take({ iss, contextId, messageId, x, at, keys: current, endorsements, proof }) {
    const id = await whose(x.to); if (id === null) return;
    if (x.kind === "report") return report(id, { iss, contextId, x, at });
    const c0 = (await load(id))?.contacts[contextId], c = c0?.state === "merged" ? (await load(id)).contacts[c0.into] : c0;
    if (c && x.from === c.address && iss === c.issuer && c.keys) {
      // The domain may have another owner, whose keys are good for the domain and not for this contact (section 10).
      const good = reached({ issuer: iss, keys: current, endorsements }, c.keys); if (!good.some(k => thumbprint(k) === thumbprint(proof.key))) return void await change(id, () => ({ contact: c.id, found: { issuer: iss, pinned: false } }));
      if (c.state === "suspended") await recheck(id, c.id);
    }
    // Somebody knocks from the address of a contact, with keys that its pinned ones do not reach: the person has to hear that (section 10).
    const { iat } = decodeJwt(proof.token).claims, from = canonical(x.from), newKeys = x.kind === "knock" && Object.values((await load(id))?.contacts ?? {}).some(y => ["open", "waiting", "suspended", "left"].includes(y.state) && y.issuer === iss && y.keys && canonical(y.address) === from && !reached({ issuer: iss, keys: current, endorsements }, y.keys).some(k => thumbprint(k) === thumbprint(proof.key)));
    await change(id, () => ({ at, contact: contextId, in: { ...x, iss, keys: current, iat, ...(newKeys ? { pinned: false } : {}), ref: { messageId, in_reply_to: x.in_reply_to, proof } } }), { known: x.kind === "knock" && await isKnown(domainOf(iss)) });
  }
  async function report(id, { iss, contextId, x, at }) {
    const b = await load(id), messages = []; for (const m of x.about ?? []) { const found = await kept(id, contextId, m, true); if (found) messages.push(found.local); }
    await o.onReport({ about: id, address: x.to, by: x.from, provider: nameOf(iss), category: x.category, contact: b?.contacts[contextId]?.local ?? b?.asked[contextId]?.local ?? null, messages, at });
  }
  async function recheck(id, contact) {
    const c = (await load(id))?.contacts[contact]; if (!c) return; const r = await lookup(c.address, { issuer: c.issuer, keys: c.keys }); if (r.away) return;
    await change(id, () => ({ contact, found: { issuer: r.issuer ?? r.names ?? null, pinned: !!r.inbox, keys: r.keys } }));
  }

  // --- what goes out ------------------------------------------------------------------------------------------------
  const wait = tries => Math.min(MINUTE * 2 ** tries, 6 * HOUR) * (0.8 + Math.random() * 0.4);
  /** One attempt. Answers undefined when it is over, or when to come back (queue.mjs). */
  async function attempt(v) {
    const { id, kind, contact, to } = v, at = seconds(), b = await load(id), c = b?.contacts[contact], later = (secs, more = {}) => ({ at: now() + secs * SECOND, ...more });
    const over = async outcome => {
      if (kind === "accept" || kind === "moved") await change(id, () => ({ contact, of: kind, delivery: outcome === "received" ? "received" : "expired" }));
      if (kind === "message") for (let n = 0; n < 5; n++) { const key = messageKey(id, contact, v.messageId, true), held = await store.get("people-message", key), until = (await store.get("people-book", id))?.value.until; if (!held || await store.replace("people-message", key, held.version, { ...held.value, status: outcome }, { group: `${id}\n${contact}`, ...(until ? { expiresAt: until } : {}) })) break; }
      if (await isOther(id, (await store.get("people-book", id))?.value)) return;
      // The person hears what is known, and never that it was delivered to somebody or read (6.3).
      if (["message", "knock", "accept", "report"].includes(kind) && (outcome !== "received" || kind === "message")) await o.onEvent({ person: id, id: v.messageId, what: "sending", of: kind, contact: c?.local ?? b?.asked[contact]?.local ?? b?.knocks[contact]?.local, outcome, at });
    };
    if (!b) return; if (at - v.at > (v.coming && v.own ? 30 * DAY : GIVE_UP)) return void await over(v.unsure ? "unknown" : "not_sent");
    const retry = (more = {}, least = 0) => { const tries = v.tries ?? 0; return later(Math.max(wait(tries), least), { tries: tries + 1, ...more }); }, stopped = c && ["suspended", "replaced", "merged"].includes(c.state);
    if (stopped && kind !== "moved") return void await over("not_sent");
    if (kind === "message") { if (c?.accept === "goes") return later(10); if (c?.accept === "failed" || blocks(b, to)) return void await over("not_sent"); }
    if (kind === "knock" && (b.asked[contact]?.state !== "waits" || b.asked[contact].crossed)) return; // its person accepted the one of the other side: this one is void (7.2)
    if (kind === "moved") {
      if ((blocks(b, to) || (c && blocks(b, c.address))) && !v.own) return void await over("not_sent"); // also not where a blocked peer is on its way to
      if (v.own && v.coming) { const mine = await hostDoc(normalizeHandle(v.from).host, { own: true, again: true }); if (mine.value?.issuer !== issuer) return later(HOUR); } // the domain has to name us first
    }
    const k = b.knocks[contact], peer = c && c.address === to && c.issuer === v.issuer ? { issuer: c.issuer, keys: c.keys } : kind === "report" && k ? { issuer: k.iss, keys: k.keys } : undefined, r = await lookup(to, peer);
    if (r.away) return retry();
    if (!r.inbox || r.issuer !== v.issuer) { if (peer && c) await change(id, () => ({ contact, found: { issuer: r.issuer ?? r.names ?? null, pinned: false } })); return kind === "moved" ? retry() : void await over("not_sent"); }
    if (peer && c && (c.state === "suspended" || r.keys.map(thumbprint).join() !== (c.keys ?? []).map(thumbprint).join())) await change(id, () => ({ contact, found: { issuer: r.issuer, pinned: true, keys: r.keys } }));
    if (kind === "message" || kind === "knock") {
      const { message } = JSON.parse(v.body).params, meta = Object.values(message.metadata)[0];
      // The book as it is now: while the address was looked up, the person may have accepted the other one, or ended it.
      const latest = await load(id), k2 = latest?.asked[contact], c2 = latest?.contacts[contact]; if (kind === "message" && !c2) return void await over("not_sent");
      if (kind === "knock" && (k2?.state !== "waits" || k2.crossed)) return;
      if (!maySend({ contact: kind === "knock" ? { id: contact, state: "none", address: to } : c2, approved: v.approved, now: at, message, meta, resolved: { issuer: r.issuer, pinned: true } }).may_send) return void await over("not_sent");
    }
    const token = await writeToken(keys.current(), { issuer, to: r.issuer, inbox: r.inbox, body: v.body, now: at }); let a;
    try { a = await fetch(r.inbox, { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${token}` }, body: v.body, limit: MAX_BODY, timeout: 10_000 }); }
    catch (e) { return retry(["ECONNREFUSED", "ENOTFOUND", "not_public"].includes(e.code) ? {} : { unsure: true }); }
    const said = readAnswer({ messageId: v.messageId, status: a.status, contentType: a.headers.get("content-type"), body: a.text, attempts401: v.again ?? 0 });
    if (said.received) return void await over("received"); if (said.does === "stop") return void await over("refused"); if (said.does === "repeat_once") return later(0, { again: 1 });
    const asks = Number(a.headers.get("retry-after")); return retry([429, 503].includes(a.status) ? {} : { unsure: true }, Number.isFinite(asks) ? Math.min(asks, DAY) : 0);
  }
  const out = createQueue({ store, kind: "people-out", now, step: attempt, onError, group: v => v.id, lane: async v => v.issuer });
  const checks = createQueue({ store, kind: "people-check", now, onError, step: async ({ id, contact, n }) => { if ((await load(id))?.contacts[contact]?.state !== "suspended") return; await recheck(id, contact); return n < 120 ? { at: now() + 6 * HOUR * SECOND, n: n + 1 } : undefined; } });
  async function tick() {
    let n = 0; const lanes = new Set((await store.due("people-in", now(), 200)).map(r => r.value.lane));
    for (const lane of lanes) { await drain(lane).catch(e => onError(e, "people")); n++; }
    for (const r of await store.due("people-book", now(), 50)) try { const { value: v } = r; if (v.out.length || v.tell.length) await flush(r.id); else await change(r.id, () => ({})); n++; } catch (e) { onError(e, "people"); }
    return n + await out.tick() + await checks.tick();
  }

  // --- what the person does -----------------------------------------------------------------------------------------
  const draft = async (id, v, show) => { const approval = random(); await store.create("people-draft", sha256(approval), { id, ...v }, { group: id, expiresAt: now() + 10 * MINUTE * SECOND }); return { approval, needs_passkey: !!v.passkey, show }; };
  const contactOf = async (id, local, states = ["open"]) => { const b = await own(id), c = b && byLocal(b.contacts, local); if (!c || !states.includes(c.state)) throw no(404, "There is no such contact."); return { b, c }; };
  const need = verified => { if (verified !== true) throw no(403, "Your passkey is needed for this."); };
  const tap = async (id, local, map, make) => { let there = false; const r = await change(id, b => { const x = byLocal(b[map], local); there = !!x; return x && make(x); }); if (!there || !r) throw no(404, "That is not here any more."); return r; };

  return {
    tick, metadata: { agent_people_card_url: issuer + CARD_PATH },
    /** The three addresses of the module, or null for any other. In a kit, createProvider calls it. */
    async fetch(request) {
      const p = new URL(request.url).pathname, get = ["GET", "HEAD"].includes(request.method), open = { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" };
      if (p === PEOPLE_FILE) return get ? json({ issuer }, 200, open) : json(null, 405, { allow: "GET" }); // about the host: the same for every name
      if (p === CARD_PATH) return get ? json(await card(), 200, open) : json(null, 405, { allow: "GET" });
      if (p === INBOX_PATH) { if (request.method !== "POST") return json(null, 405, { allow: "POST" }); try { return await inbox(request); } catch (e) { onError(e, "people inbox"); return json(null, 503, { "retry-after": "60" }); } }
      return null;
    },
    /** An agent may call the prepare functions. show is what the screen must show, in full, beside the button. */
    async prepareKnock(id, { to, reason }) {
      let address; try { address = normalizeHandle(to).handle; } catch { throw no(400, "That is not an address."); } if (!REASONS.includes(reason)) throw no(400, `reason: ${REASONS.join(", ")}`);
      if (await store.count(`people-lookups:${id}`, HOUR * SECOND) > 60) throw no(429, "Too many addresses were looked up. Try again in an hour."); // an agent may call this, and each one makes us fetch
      const r = await lookup(address); if (!r.inbox) throw no(r.away ? 503 : 404, r.away ? "The provider of this address does not answer for the moment." : "This address cannot be written to.");
      return draft(id, { kind: "knock", to: address, issuer: r.issuer, reason }, { to: address, provider: nameOf(r.issuer), reason });
    },
    /** contact, inReplyTo: identifiers of this provider. passkey: true if your product has another reason for doubt. */
    async prepareMessage(id, { contact, text, aiGenerated, inReplyTo, passkey = false }) {
      const { c } = await contactOf(id, contact); if (typeof text === "string") text = text.replaceAll("\0", ""); // no screen shows it and some stores refuse it: it goes before the person sees what they approve (6.2)
      if (typeof text !== "string" || !text || [...text].length > 4000 || !text.isWellFormed()) throw no(400, "text: 1 to 4,000 characters"); if (typeof aiGenerated !== "boolean") throw no(400, "aiGenerated: did a model write any of it? true or false");
      let reply; if (inReplyTo) { reply = (await messageRows(id, c.id)).find(m => m.value.local === inReplyTo)?.value; if (!reply) throw no(404, "There is no such message."); }
      const wire = reply && (reply.proof ? JSON.parse(reply.proof.body).params.message.messageId : undefined);
      return draft(id, { kind: "message", contact: c.id, to: c.address, issuer: c.issuer, text, ai_generated: aiGenerated, reply: wire, replyTo: inReplyTo, passkey: passkey || needsCare(text) }, { to: c.address, provider: nameOf(c.issuer), text, ai_generated: aiGenerated });
    },
    /** A report to the provider of the other person. Without a text: show says all that they learn. */
    async prepareReport(id, { contact, category, messages = [] }) {
      const b = await own(id), c = b && (byLocal(b.contacts, contact) ?? byLocal(b.knocks, contact)); if (!c) throw no(404, "There is no such contact."); if (!CATEGORIES.includes(category) || !Array.isArray(messages) || messages.length > 20) throw no(400, `category: ${CATEGORIES.join(", ")}; messages: at most 20`);
      const about = (await messageRows(id, c.id)).filter(m => messages.includes(m.value.local) && m.value.proof).map(m => JSON.parse(m.value.proof.body).params.message.messageId), to = c.address ?? c.from, iss = c.issuer ?? c.iss;
      return draft(id, { kind: "report", contact: c.id, from: c.mine ?? b.address, to, issuer: iss, category, about }, { to_provider: nameOf(iss), reported: to, your_address: c.mine ?? b.address, category, messages: about.length });
    },
    /** The person tapped on the screen that showed it. It works once. verified: your code just checked a passkey for this. */
    async approve(id, approval, { verified = false } = {}) {
      const key = sha256(String(approval)), v = (await store.get("people-draft", key))?.value; if (!v || v.id !== id) throw no(404, "That is too old, or it was sent already."); if (v.passkey) need(verified);
      if (!await store.take("people-draft", key)) throw no(404, "That is too old, or it was sent already.");
      const messageId = random(18), at = seconds();
      if (v.kind === "report") { const { from, to, category, about } = v; await out.add(messageId, { messageId, id, contact: v.contact, kind: "report", from, to, issuer: v.issuer, at, body: writeBody({ messageId, contact: v.contact, kind: "report", from, to, category, ...(about.length ? { about } : {}) }) }); return { sending: true }; }
      const r = v.kind === "knock" ? await change(id, () => ({ at, person: "knock", contact: random(16), to: v.to, to_issuer: v.issuer, reason: v.reason }), { messageId })
        : await change(id, b => b.contacts[v.contact]?.address === v.to && b.contacts[v.contact].issuer === v.issuer && { at, person: "write", contact: v.contact, text: v.text, ai_generated: v.ai_generated, ...(v.reply ? { in_reply_to: v.reply } : {}) }, { messageId, approvedIssuer: v.issuer, replyTo: v.replyTo });
      if (!r?.sent.length) throw no(409, v.kind === "knock" ? "You asked this person in the last 30 days, or you asked too many people today." : "This contact changed since. Nothing was sent.");
      return { sending: true };
    },
    /** What waits for a decision: at most 10, known domains first, and what is shown stays. other_provider and new_keys: somebody else may have the domain of a contact now; say so on the screen. Never give an address of it to a model with tools. */
    async knocks(id) {
      let list = []; await change(id, b => { const at = seconds(), all = Object.values(b.knocks).filter(k => k.state === "waits" && at - k.at <= 30 * DAY && !blocks(b, k.from)).sort((x, y) => !!y.screen - !!x.screen || y.known - x.known || x.at - y.at); list = all.slice(0, 10); if (list.every(k => k.screen)) return null; for (const k of list) k.screen = true; return {}; }, { own: true });
      const b = await own(id); if (!b) return []; return list.map(k => { const now = b.knocks[k.id] ?? k, c = Object.values(b.contacts).find(x => ["open", "suspended"].includes(x.state) && canonical(x.address) === canonical(k.from)); return { knock: now.local, from: k.from, provider: nameOf(k.iss), reason: k.reason, at: k.at, known_contact: !!c, other_provider: !!c && c.issuer !== k.iss, new_keys: now.new_keys === true }; });
    },
    /** The person's tap on this knock. There is no "accept all", and nothing but a tap accepts (7.1). */
    async accept(id, knock) {
      const k = byLocal((await own(id))?.knocks ?? {}, knock); if (!k) throw no(404, "That is not here any more."); const r = await lookup(k.from); // the keys of today, if they can be had
      if (!r.away && (!r.inbox || r.issuer !== k.iss)) throw no(409, "The provider of this address changed since. Nothing was accepted.");
      // The keys may have changed since the knock: then the screen has to say so before anybody accepts (7.2, 10).
      const was = Object.values((await load(id)).contacts).find(c => ["open", "waiting", "suspended", "left"].includes(c.state) && c.issuer === k.iss && c.keys && canonical(c.address) === canonical(k.from));
      if (was && r.inbox && !k.new_keys) { const still = await lookup(k.from, { issuer: was.issuer, keys: was.keys }); if (!still.inbox && !still.away) { await change(id, b => { if (!b.knocks[k.id]) return null; b.knocks[k.id].new_keys = true; return {}; }); throw no(409, "The keys of this provider changed since, and nothing vouches for the new ones. Nothing was accepted: show the knock again."); } }
      if (!(await tap(id, knock, "knocks", x => ({ person: "accept", contact: x.id, ...(r.keys ? { keys: r.keys } : {}) }))).sent.length) throw no(409, "It is too late for this one."); return { contact: knock };
    },
    ignore: async (id, knock) => { await tap(id, knock, "knocks", k => ({ person: "ignore", contact: k.id })); },
    /** Ends a contact, or takes a knock of this person back. */
    async end(id, contact) { const b = await load(id); await tap(id, contact, b && byLocal(b.contacts, contact) ? "contacts" : "asked", c => ({ person: "end", contact: c.id })); },
    /** One of { address }, { host }, { contact } and { knock }. The other side is told nothing. */
    block: (id, x) => blocking(id, "block", x), unblock: (id, x) => blocking(id, "unblock", x),
    async setKnocks(id, on) { await mine(id); await change(id, b => { b.knocksOn = on === true; return {}; }, { own: true }); },
    async contacts(id) { const b = await own(id); return b ? Object.values(b.contacts).filter(c => ["open", "waiting", "suspended", "left"].includes(c.state)).map(c => ({ contact: c.local, address: c.address, provider: nameOf(c.issuer), state: c.state, since: c.since, blocked: blocks(b, c.address) })) : []; },
    async messages(id, contact, limit = 100) { const c = byLocal((await own(id))?.contacts ?? {}, contact); if (!c) return []; return (await messageRows(id, c.id, limit)).map(({ value: { local, proof, ...m } }) => ({ message: local, ...m, care: !m.mine && needsCare(m.text) })); },
    /** The token, the body, the key and the time of a message that came: what a third party can check (section 10). */
    async proof(id, message, contact) { const c = byLocal((await own(id))?.contacts ?? {}, contact); return c ? (await messageRows(id, c.id)).find(m => m.value.local === message)?.value.proof ?? null : null; },
    /** What the module holds about this person, with the texts of others: for that person, never for an agent. */
    export: async id => records.export(id, (await agents.byId(id))?.ownerId),
    /** The person goes to another provider. Answers the files for the new one; again later it only makes them again. */
    async leave(id, { newAddress, newIssuer, verified }) {
      need(verified); if (!isHandle(newAddress) || !isIssuer(newIssuer) || newIssuer === issuer) throw no(400, "newAddress and newIssuer: where the person goes");
      const held = await own(id); if (!held && await load(id)) throw no(409, "Another person had this account before. Try again later.");
      const b = held ?? newBook((await agents.byId(id)).handle, issuer); if (b.left && (b.left.new_address !== newAddress || b.left.new_issuer !== newIssuer)) throw no(409, "This person left for another provider already.");
      const same = newAddress === b.address, iso = t => new Date(t * 1000).toISOString().replace(/\.\d+Z$/, "Z"), all = Object.values(b.contacts).filter(c => c.state === (b.left ? "left" : "open") && (same || !blocks(b, c.address))), files = [];
      const head = { format: FILE_FORMAT, old_address: b.address, old_issuer: issuer, new_address: newAddress, new_issuer: newIssuer, made_at: iso(seconds()) };
      do files.push(await signJwt(keys.current(), FILE_TYPE, { ...head, contacts: all.splice(0, 2000).map(c => ({ contact: c.id, address: c.address, issuer: c.issuer, since: iso(c.since) })), blocked: b.blocked.slice(0, 5000), blocked_hosts: b.blockedHosts.slice(0, 1000) })); while (all.length);
      if (!b.left) await change(id, () => ({ person: "leave", new_address: newAddress, new_issuer: newIssuer })); return { files };
    },
    /** The person came from another provider, with the file of that one. */
    async arrive(id, file) {
      const a = await agents.byId(id), at = seconds(), away = { status: 503, expected: true }, must = async p => { const r = await p; if (!r.value) throw Object.assign(new Error("The old provider does not answer for the moment. Try again later."), away); return r.value; };
      const f = await readFile(file, { person: a?.handle, issuer, now: at, issuerOf: async h => (await must(hostDoc(h, { own: true, again: true }))).issuer, keysOf: async i => (await must(issuerDoc(i, { own: true }))).keys }); if (!f) throw no(400, "This file is not from your old provider, is not for this account, or is too old.");
      if (!await change(id, () => ({ person: "arrive", file: f }))) throw no(409, "Another person had this account before. Try again later."); return { contacts: f.contacts.length };
    },
    /** The account is closed: `end` goes to every open contact and for every knock that waits, what did not go out yet does not, and the texts are deleted. Somebody who left still has the 30 days of section 9. */
    async close(id) {
      await records.drafts(id); const until = now() + 40 * DAY * SECOND;
      // The mark first, so that whatever runs at the same time sees it, and clears up what it writes.
      for (let n = 0; ; n++) {
        const held = await store.get("people-book", id); if (!held) return;
        if (held.value.until && await isOther(id, held.value)) return; // closed already, by the person who had this agent id before: their 40 days stay as they are
        const v = { ...held.value, until }; v.book.knocksOn = false; if (await save(id, held, v)) break; if (n === 30) throw new Error("the contacts of a person could not be written");
      }
      const b = await load(id); if (!b) return;
      for (const c of [...Object.values(b.contacts).filter(c => c.state !== "left"), ...Object.values(b.asked).filter(k => k.state === "waits")]) await change(id, () => ({ person: "end", contact: c.id }), { closing: true });
      const v = (await store.get("people-book", id))?.value; if (v) await forget(id, v);
      const at = canonical(b.address), there = await store.get("people-address", at); if (there?.value.id === id) await store.replace("people-address", at, there.version, there.value, { expiresAt: until });
    },
  };
  function messageRows(id, contact, limit = 1000) { return store.list("people-message", `${id}\n${contact}`, limit); }
  async function blocking(id, what, { address, host, contact, knock }) {
    await mine(id); const b = await own(id), x = contact ? byLocal(b?.contacts ?? {}, contact)?.address : knock ? byLocal(b?.knocks ?? {}, knock)?.from : undefined; let a = x ?? address, h = host;
    try { if (h) ({ host: h } = normalizeHandle(h)); else a = normalizeHandle(a).handle; } catch { throw no(400, "That is not an address."); }
    await change(id, () => ({ person: what, ...(h ? { host: h } : { address: a }) }));
  }
}
