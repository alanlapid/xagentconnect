// What the owner signed once and the site was told of: mandates (proposal 0016) and delegations (0014). Here is what the site
// keeps about them, how it counts, and how one ends: by the person at this site, by the provider, or with the connection.
//
// The store changes one record at a time, so there are two kinds of record. The list of a connection says which ones it has,
// which ended and whether the person refuses all: what is new meets an end there. And each one has a record of its own with its
// units and the calls under way: a call meets an end there. An end is written in both, in that order, and is final in either.
import { randomUUID } from "node:crypto";
import { sha256, signJwt, thumbprint } from "./jose.mjs";
import { connectionId, suspendedNow } from "./connections.mjs";
import { checkAssertion, need, readSigned } from "./signed.mjs";
import { SKEW } from "./oauth.mjs";
import { allows } from "./versions.mjs";
import { KEEP } from "./revocation.mjs";
import { refuse } from "./errors.mjs";

const DAY = 86400_000, SHOWN = 30 * DAY, LIVE = 3, STRANGE = 100, CLOSED = 1000;
/** What the log of a call says when nothing took effect: the refusals of 8.2 and 7.2, a hold, and an action that did nothing. */
const NOTHING = new Set(["not_done", "held", "ended", "not_covered", "needs_person", "limit"]);
const isText = (v, most) => typeof v === "string" && v !== "" && v.length <= most;
const busy = () => new Error("the record of a mandate or a delegation is changing too often");
class NotTaken extends Error {}
const take = (ok, why) => { if (!ok) throw new NotTaken(why); };

/** most: how many one connection may have that did not end; other than three only for delegations (0017, 4). on: MANDATE or DELEGATION. module: its name in versions.mjs. tools: answers those served. exits: the exit_tools in force. onChange: your code. */
export function createStanding({ on, module, store, connections, grants, trust, now, clientId, siteKeys, signingKey, tools, exits, onChange, onError, most = LIVE }) {
  const LIST = `${on.kind}s`, ONE = on.kind, CALL = `${on.kind}-call`, MINE = `${on.kind}s-of`, idOf = (gid, id) => sha256(JSON.stringify([gid, id])), keyOf = (iss, sub, a) => sha256(JSON.stringify([iss, sub, a]));
  const kept = exp => ({ expiresAt: exp * 1000 + SHOWN });
  const tell = news => { if (onChange) Promise.resolve().then(() => onChange(news)).catch(e => onError(e, on.kind)); };
  /** What a call gets that does not run (8.2 of 0016, 7.2 of 0014). */
  const refusal = why => ({ content: [{ type: "text", text: "Nothing was done." }], isError: true, _meta: { [on.refused]: why } });

  // --- the two records ------------------------------------------------------------------------------------
  /**
   * Without what lapsed: an item 30 days after its date, and the end of a stranger or of one that was not taken a day after it.
   * strange: ends of what this site never saw. turned: those that the owner signed and this site did not take, and whether they
   * ended since. Only a passkey puts one there, so it needs no place among the strangers. full: until when an end that found no room would have been kept. */
  const tidy = v => { for (const [k, x] of Object.entries(v.items)) if (x.exp * 1000 + SHOWN <= now()) delete v.items[k]; for (const [k, until] of Object.entries(v.strange)) if (until <= now()) delete v.strange[k]; for (const [k, x] of Object.entries(v.turned ??= {})) if (x.until <= now()) delete v.turned[k]; if (v.full <= now()) delete v.full; return v; };
  const endedIn = (v, id) => !!(v.closed || v.items[id]?.ended || v.strange[id] || v.turned[id]?.ended);
  const list = async gid => tidy(structuredClone((await store.get(LIST, gid))?.value ?? { items: {}, strange: {} }));
  const one = async (gid, id) => (await store.get(ONE, idOf(gid, id)))?.value ?? null;
  /** fn changes a copy of the list of a connection, and answers false to leave it. It is kept as long as the connection, and after it for as long as something in it counts. */
  async function changeList(gid, fn) {
    for (let n = 0; n < 40; n++) {
      const held = await store.get(LIST, gid), v = tidy(structuredClone(held?.value ?? { items: {}, strange: {} }));
      if (fn(v) === false) return v;
      const o = v.closed ? { expiresAt: Math.max(now() + KEEP, ...Object.values(v.items).map(x => x.exp * 1000 + SHOWN), ...Object.values(v.strange), ...Object.values(v.turned).map(x => x.until)) } : {};
      if (held ? await store.replace(LIST, gid, held.version, v, o) : await store.create(LIST, gid, v, o)) return v;
    }
    throw busy();
  }
  /** The same for the record of one. Null if there is none. */
  async function changeOne(gid, id, fn) {
    for (let n = 0; n < 60; n++) {
      const held = await store.get(ONE, idOf(gid, id)); if (!held) return null;
      const v = structuredClone(held.value); if (fn(v) === false) return v;
      // The calls that were refused or gave their unit back go first, oldest first: what counts is never dropped.
      const spare = v.calls.filter(c => !c.open && !(on.limited && c.unit)).length - (on.limited ? 200 : CLOSED);
      if (spare > 0) { let left = spare; v.calls = v.calls.filter(c => c.open || (on.limited && c.unit) || left-- <= 0); }
      if (await store.replace(ONE, idOf(gid, id), held.version, v, kept(v.exp))) return v;
    }
    throw busy();
  }

  // --- its beginning (6.4 of 0016, 5.4 of 0014) ------------------------------------------------------------
  /** What the provider says that the owner signed, for this live connection. True if the site takes it, also when it had it. False for every reason alike. Throws if that cannot be told now. */
  async function created({ value }, event) {
    let signed; try {
      let p, m; try {
        p = readSigned(event?.[on.statement], "1"); m = on.read(p.bytes); need(event.connection === value.ref, "2: another connection"); checkAssertion(on.statement, p.bytes, p, value.approvalKey); need(on.ofThis(m, value, clientId), "2: of another connection");
        const s = now() / 1000; if (m.exp <= s + on.life + SKEW) signed = { gid: grants.idOf(value), id: sha256(p.bytes), until: m.exp * 1000 + DAY };
        need(m.iat <= s + SKEW && m.exp > s, "1: not valid now");
      } catch (e) { throw new NotTaken(e.message); }
      const gid = grants.idOf(value), id = sha256(p.bytes), held = await list(gid);
      take(!endedIn(held, id), "5: it ended here");
      if (held.items[id] && await one(gid, id)) return true;
      const key = thumbprint(on.holderKey(m)), theirs = [value.approvalKey.jwk, ...siteKeys, ...value.pinned, ...await trust.keysOf(value.iss)].map(thumbprint);
      take(!theirs.includes(key), "3: the key is one of the owner, the provider or this site");
      const mine = { of: idOf(gid, id) }, known = (await store.get("signer", key))?.value; take(!known || known.of === mine.of, "3: the key is that of another mandate or delegation");
      take(on.servedAs(m, tools(), await exits()) && on.admits(m), "4: a tool is not the one that this site serves");
      const spent = new Set(); for (const [k, x] of Object.entries(held.items)) if (!x.ended && (await one(gid, k))?.spent) spent.add(k);
      const room = v => { take(!endedIn(v, id), "5: it ended here"); if (v.items[id]) return false;
        take(!v.refuses, "5: the person refuses all"); take(Object.entries(v.items).filter(([k, x]) => !x.ended && !spent.has(k) && x.exp * 1000 > now()).length < most, "6: there are as many already as one connection may have"); take(!v.full && Object.keys(v.strange).length < STRANGE, "6: no room for its end, or an end found none"); };
      room(structuredClone(held));
      if (!await store.create("signer", key, mine, kept(m.exp))) take((await store.get("signer", key))?.value.of === mine.of, "3: the key is that of another mandate or delegation");
      // The list first: from here on the person sees it. Then its own record, without which no call of it runs.
      await changeList(gid, v => { if (room(v) === false) return false; v.items[id] = { exp: m.exp, at: now() }; delete v.turned[id]; });
      const { statement, authenticatorData, clientDataJSON, signature } = event[on.statement];
      const fresh = await store.create(ONE, idOf(gid, id), { account: value.account, issuer: value.iss, parts: { statement, authenticatorData, clientDataJSON, signature }, key: value.approvalKey, exp: m.exp, at: now(), calls: [], last: 0 }, kept(m.exp));
      await remember(value.account, { gid, id, exp: m.exp });
      // The connection may have ended meanwhile, and then so did this.
      if ((await grants.get(gid))?.ended || (await connections.get(connectionId(value.iss, value.sub)))?.value.grant !== value.grant) { await closed(value); throw new NotTaken("the connection ended"); }
      if (fresh) tell({ account: value.account, event: "created", id, issuer: value.iss, until: m.exp * 1000, ...on.describe(m) });
      return true;
    } catch (e) { if (!(e instanceof NotTaken)) throw e; if (signed) await turnAway(signed); onError(e, `${on.kind} not taken`); return false; }
  }

  /** It was signed by the owner and not taken. The provider tells of its end next, and that end is of one that this site knows. */
  async function turnAway({ gid, id, until }) {
    await changeList(gid, v => { if (until <= now() || endedIn(v, id) || v.items[id] || v.turned[id] || Object.keys(v.turned).length >= STRANGE) return false; v.turned[id] = { until }; });
  }

  // --- a call ----------------------------------------------------------------------------------------------
  /** { ended, spent, known }: known is false for one that the site was never told of. */
  async function state(gid, id) {
    const l = await list(gid), v = await one(gid, id);
    return { ended: endedIn(l, id) || !!v?.ended, spent: !!v?.spent, known: !!v && !!l.items[id] };
  }
  /**
   * The one step in which a call meets the end, the order of the uses and the limits, and takes its unit. Answers null, or
   * "ended", "needs_person", "limit", "conflict" or "unknown". A call that has its unit already, because this site stopped half
   * way, finds that one and takes no other.
   */
  async function enter(gid, { id, statement: m, use }, key) {
    let why = "unknown"; if ((await state(gid, id)).ended) return "ended";
    await changeOne(gid, id, v => {
      const own = v.calls.find(c => c.id === use.id && (c.unit || c.open)); why = null;
      if (v.ended) { why = "ended"; return false; }
      if (own) { if (own.hash !== use.hash) why = "conflict"; else if (!own.open) { own.open = true; return; } return false; }
      if (on.limited) {
        const units = v.calls.filter(c => c.unit), l = m.limits;
        // Final for whoever asks: the provider ends it with this answer. The last use may still be running, and goes on.
        if (v.spent || units.length >= l.total) { why = "ended"; if (v.spent) return false; v.spent = true; return; }
        if (use.seq <= v.last) { why = "needs_person"; return false; }
        if (units.filter(c => Math.abs(use.iat - c.iat) < l.window_seconds).length >= l.max_uses) { why = "limit"; return false; }
        v.last = use.seq;
      }
      v.calls.push({ id: use.id, key, hash: use.hash, iat: use.iat, at: now(), unit: true, open: true });
    });
    if (why === "ended") await finish(gid, id);
    return why;
  }
  /** Its total is spent and nothing of it runs any more: then it ended. */
  async function finish(gid, id) {
    if (!on.limited) return; const v = await one(gid, id); if (!v || v.ended) return;
    const { limits } = JSON.parse(Buffer.from(v.parts.statement, "base64url").toString("utf8"));
    if ((v.spent || v.calls.filter(c => c.unit).length >= limits.total) && !v.calls.some(c => c.open)) await over(gid, id, "total");
  }
  /** The call is settled, or waits for the person until some time. back: a signed receipt says that nothing was done, so the unit comes back. */
  async function leave({ gid, id, use }, key, { back, until, outcome, receipt } = {}) {
    await changeOne(gid, id, v => { const c = v.calls.find(c => c.id === use && c.open); if (!c) return false; if (until) c.until = until; else { delete c.until; c.open = false; } if (back) c.unit = false; });
    for (let n = 0; n < 20; n++) { const r = await store.get(CALL, key); if (!r || await store.replace(CALL, key, r.version, { ...r.value, outcome, ...(receipt ? { receipt } : {}) }, { expiresAt: r.value.until })) break; }
    if (!until) await finish(gid, id);
  }
  /** What the person sees of a call, and what the site keeps as evidence. refused: it never had a unit. */
  async function arrived(gid, { id, statement: m, use, part }, key, { name, args, outcome, receipt, refused }) {
    const until = m.exp * 1000 + SHOWN; await store.create(CALL, key, { name, args, at: now(), outcome, part, until, ...(receipt ? { receipt } : {}) }, { expiresAt: until });
    if (refused) await changeOne(gid, id, v => { if (v.calls.some(c => c.key === key)) return false; v.calls.push({ id: use.id, key, hash: use.hash, iat: use.iat, at: now(), unit: false, open: false }); });
  }

  // --- its end (section 9 of 0016, section 8 of 0014) -------------------------------------------------------
  /**
   * What one call of it comes to. Final, except "received". A call of somebody else, or of another one, is only looked at.
   * The record of an approval goes after some days, and the notice of an end can come later. What the site keeps of each call
   * until 30 days after the end date says then what became of it. lost: that may be gone too, so that nothing found says nothing.
   */
  async function stop(key, gid, id, lost) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("approval", key), v = held?.value;
      if (!held) {
        const call = (await store.get(CALL, key))?.value; if (!call && lost) return "received";
        // Named by what was signed, and its own record is gone: an erasure that stopped half way. Nothing found says nothing.
        if (!call && (await one(gid, id))?.calls.some(c => c.key === key)) return "received";
        if (call?.outcome === "done") return "already_executed"; if (NOTHING.has(call?.outcome)) return "stopped";
        // It began, and there is no record of how it went on: just now, or so long ago that the record is gone.
        if (call && call.at <= now() - KEEP) return "received";
        // A call that is still on its way finds this, and does not run.
        if (await store.create("approval", key, { what: null, result: refusal("ended"), effect: "not_done", grant: null }, { expiresAt: Math.max(now() + KEEP, call?.until ?? 0) })) return "stopped"; continue;
      }
      if (!v.result) return "received";
      if (v.effect === "waiting") {
        if (v.by?.kind !== on.kind || v.by.gid !== gid || v.by.id !== id) return "received";
        if (await store.replace("approval", key, held.version, { ...v, effect: "not_done" }, { expiresAt: now() + KEEP })) { await leave(v.by, key, { outcome: "not_done" }); return "stopped"; } continue;
      }
      return v.effect === "done" ? "already_executed" : v.effect === "not_done" ? "stopped" : "received";
    }
    throw busy();
  }
  /** Ends one, for good, and what of it is under way. Answers { news, open }: whether it was new, and what became of each call that had not finished. */
  async function over(gid, id, by, exp) {
    let news = false, item;
    await changeList(gid, v => {
      item = v.items[id]; if (item) { if (item.ended) return false; news = true; item.ended = now(); item.by = by; return; }
      // One that this site did not take: it has its place, whether there is room for strangers or not.
      if (v.turned[id]) { if (v.turned[id].ended) return false; v.turned[id].ended = true; return; }
      // One that the site never saw. Up to 100 of them, so that made-up ends do not fill the store. Which ones came after
      // that is not known any more, so nothing new is taken until the last of them would have lapsed: it might be one of those.
      const until = (exp ?? 0) * 1000 + DAY; if (exp === undefined || v.strange[id] || until <= now()) return false;
      if (Object.keys(v.strange).length < STRANGE) { v.strange[id] = until; return; }
      if (until <= (v.full ?? 0)) return false; v.full = until;
    });
    // Again if an earlier attempt stopped between the two records.
    const v = item && await changeOne(gid, id, v => { if (v.ended) return false; v.ended = item.ended; v.by = item.by; }), open = [];
    for (const c of v?.calls.filter(c => c.open && !(c.until <= now())) ?? []) open.push({ approval_id: c.id, status: await stop(c.key, gid, id) });
    if (news && v) tell({ account: v.account, event: "ended", id, issuer: v.issuer, by, calls: open.map(x => ({ approvalId: x.approval_id, status: x.status })) });
    return { news, open };
  }
  /** Its connection ended, whoever ended it: so did each of these. Nothing here is asked again. */
  async function closed(value) {
    if (!value.ref) return; const gid = grants.idOf(value); if (!await store.get(LIST, gid)) return;
    const l = await changeList(gid, v => { v.closed = true; for (const x of Object.values(v.items)) if (!x.ended) { x.ended = now(); x.by = "connection"; } });
    for (const [id, x] of Object.entries(l.items)) await changeOne(gid, id, v => { if (v.ended) return false; v.ended = x.ended; v.by = x.by; });
  }

  // --- the notice of an end ----------------------------------------------------------------------------------
  /** The members of the event, or null. */
  function read(e) {
    if (e === null || typeof e !== "object" || Array.isArray(e)) return null; const id = e[on.statement], a = e.approvals;
    if (!isText(e.connection, 256) || !isText(e.notice_id, 256) || typeof id !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(id) || !Number.isSafeInteger(e.exp) || e.exp <= 0 || e.exp > now() / 1000 + on.life + SKEW) return null;
    return Array.isArray(a) && a.length <= 50 && a.every(x => isText(x, Infinity)) && new Set(a).size === a.length ? { connection: e.connection, id, exp: e.exp, noticeId: e.notice_id, approvals: a } : null;
  }
  /** Carries out a notice that events.mjs took, and answers the signed acknowledgement. Repeating it changes nothing. */
  async function answer({ held: { value: v }, notice, token }) {
    // Of a connection that ended, all of them ended too: there is nothing to keep for later.
    const gid = v.ref ? grants.idOf(v) : null, { open } = await over(gid, notice.id, "provider", v.ended ? undefined : notice.exp), actions = [], asked = new Set(notice.approvals);
    // Its evidence was erased, or went 30 days after its date: the site cannot say any more what ran, nor that nothing goes on.
    const lost = !await one(gid, notice.id) && (!!(await list(gid)).items[notice.id] || notice.exp * 1000 + SHOWN <= now());
    for (const a of notice.approvals) actions.push({ approval_id: a, status: await stop(keyOf(v.iss, v.sub, a), gid, notice.id, lost) });
    const others = open.filter(x => !asked.has(x.approval_id)), has = (s, l = actions) => l.some(x => x.status === s);
    const status = lost || has("received") || has("received", others) ? "received" : has("already_executed") ? "already_executed" : "stopped";
    const ack = signJwt(signingKey, on.ack, { iss: clientId, aud: v.iss, sub: v.sub, iat: Math.floor(now() / 1000), jti: randomUUID(), connection: v.ref, [on.statement]: notice.id, notice_id: notice.noticeId, notice: notice.jti, status, actions });
    await changeOne(gid, notice.id, x => { x.notice = { event: token, answer: ack }; }); return ack;
  }

  // --- the page of the account --------------------------------------------------------------------------------
  /** Which ones an account had, so that they can be shown to an arbiter, or erased, also when its agent is gone. */
  async function remember(account, x) {
    for (let n = 0; n < 20; n++) {
      const r = await store.get(MINE, sha256(account)), v = (r?.value.list ?? []).filter(y => y.exp * 1000 + SHOWN > now() && !(y.gid === x.gid && y.id === x.id)).concat(x), o = kept(Math.max(...v.map(y => y.exp)));
      if (r ? await store.replace(MINE, sha256(account), r.version, { list: v }, o) : await store.create(MINE, sha256(account), { list: v }, o)) return;
    }
    throw busy();
  }
  const liveOf = async account => { const c = await connections.ofAccount(String(account)); return c?.value.ref ? { value: c.value, gid: grants.idOf(c.value) } : null; };
  const seconds = s => s * 1000, statementOf = v => JSON.parse(Buffer.from(v.parts.statement, "base64url").toString("utf8"));
  const page = {
    /** Each one that the site recorded on the live connection of this account, also if it was never used, and for 30 days after its end. calls: the newest ones, at most `most` of each. */
    async list(account, { most = CLOSED } = {}) {
      const c = await liveOf(account); if (!c) return []; const l = await list(c.gid), out = [];
      for (const [id, x] of Object.entries(l.items)) {
        const at = x.ended ?? (x.exp * 1000 <= now() ? x.exp * 1000 : undefined); if (at !== undefined && at + SHOWN <= now()) continue;
        const v = await one(c.gid, id); if (!v) continue; const m = statementOf(v), shown = v.calls.slice(-most).reverse();
        const calls = (await Promise.all(shown.map(async k => { const r = (await store.get(CALL, k.key))?.value; return r && { at: r.at, tool: r.name, arguments: r.args, outcome: r.outcome, unit: on.limited ? k.unit : undefined, approvalId: k.id }; }))).filter(Boolean);
        out.push({ id, short: id.slice(0, 8), provider: new URL(v.issuer).host, ...on.describe(m), since: seconds(m.iat), until: seconds(m.exp), recordedAt: v.at, calls, ended: at === undefined ? null : { at, by: x.by ?? "date" } });
      }
      return out.sort((a, b) => b.recordedAt - a.recordedAt);
    },
    /** One step, without a passkey, without asking why, and for good. It undoes nothing. true if this account has it. */
    async end(account, id) {
      const c = await liveOf(account), l = c && await list(c.gid); if (!l || !Object.hasOwn(l.items, String(id))) return false;
      await over(c.gid, String(id), "person"); return true;
    },
    /** Ends all of them, and refuses those that come later, until allow(). false: no agent is connected. */
    async refuseAll(account) {
      const c = await liveOf(account); if (!c) return false;
      const l = await changeList(c.gid, v => { v.refuses = true; }); for (const id of Object.keys(l.items)) if (!l.items[id].ended) await over(c.gid, id, "person"); return true;
    },
    /** The person, signed in at your site, takes that back. What ended stays ended. */
    async allow(account) { const c = await liveOf(account); if (!c) return false; await changeList(c.gid, v => v.refuses ? void delete v.refuses : false); return true; },
    refusesAll: async account => { const c = await liveOf(account); return !!c && !!(await list(c.gid)).refuses; },
    /** Your half of the evidence of one: what was signed, with the owner's key, the receipts, and the notice of the end with your answer. Null when it was deleted, 30 days after its date. */
    async file(account, id) {
      const x = (await store.get(MINE, sha256(String(account))))?.value.list.findLast(y => y.id === id), v = x && await one(x.gid, id); if (!v) return null;
      const calls = await Promise.all(v.calls.map(async c => { const r = (await store.get(CALL, c.key))?.value; return r && { approvalId: c.id, at: r.at, outcome: r.outcome, signed: r.part, ...(r.receipt ? { receipt: r.receipt } : {}) }; }));
      return { id, [on.statement]: v.parts, key: v.key, calls: calls.filter(Boolean), ended: v.ended ? { at: v.ended, by: v.by } : null, ...(v.notice ? { notice: v.notice } : {}) };
    },
    /** Deletes that evidence, when the person asks for it. One that has not ended stays: end it first. Answers how many went. */
    async erase(account) {
      const mine = (await store.get(MINE, sha256(String(account))))?.value.list ?? [], stay = []; let n = 0;
      for (const x of mine) { const v = await one(x.gid, x.id); if (v && !v.ended && v.exp * 1000 > now()) { stay.push(x); continue; } for (const c of v?.calls ?? []) await store.take(CALL, c.key); if (await store.take(ONE, idOf(x.gid, x.id))) n++; }
      await store.take(MINE, sha256(String(account))); for (const x of stay) await remember(String(account), x); return n;
    },
  };

  /** May this connection have these? Live, made under 0.3, with the key of the owner and a name of its own. */
  const may = value => allows(value, module) && !!value.approvalKey && !!value.ref, live = value => may(value) && !suspendedNow(value, now());
  const byForm = async (account, f) => { const id = f.get("id"), all = f.get("all"); if (all === "refuse") return page.refuseAll(account); if (all === "allow") return page.allow(account); if (id && await page.end(account, id)) return true; throw refuse("not_found", "That is not in your list. Look at it again.", { status: 404 }); };
  return { on, module, may, live, created, read, answer, state, enter, leave, arrived, closed, refusal, page, byForm, over };
}
