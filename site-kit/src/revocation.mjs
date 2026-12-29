// The provider says that a connection ended, and the site answers what stopped (proposal 0003, a draft for v0.2; only
// with experimental.revocationNotices). events.mjs decides whether a notice is good. This file does what one asks.
import { randomUUID } from "node:crypto";
import { sha256, signJwt } from "./jose.mjs";
import { connectionId } from "./connections.mjs";
import { unavailable } from "./errors.mjs";

export const REVOKED = "urn:agent-handle:event:connection-revoked", ACK = "agent-revocation-ack+jwt";
const HOUR = 3600_000, DAY = 24 * HOUR;
/** How long an ended connection, and the outcome of its actions, can still be asked about: a notice repeats for a day, about actions of the day before its first. */
export const KEEP = 50 * HOUR;
/** Could a record that began at this time be gone by now? Then its absence does not say that nothing ran. An hour to spare. */
const mayBeGone = (at, now) => !(at > now - KEEP + HOUR);
/** How long the person has to confirm at the site what an agent asked for. */
export const CONFIRM = 31 * DAY;
const MOST = 500, TELL = 5000;
export const STOPPED = { content: [{ type: "text", text: "Nothing was done: the connection ended." }], isError: true };

const text = (v, most) => typeof v === "string" && v !== "" && v.length <= most;
/** agent_connection of an ID token, or undefined if there is none that can be used. */
export const referenceOf = v => text(v, 256) ? v : undefined;

/**
 * One record for each connection that has an agent_connection: whether it ended, and which of its actions are not
 * settled. The store changes one record at a time, so the end and the start of an action meet here: whichever is
 * written first is seen by the other. `v` is the value of a connection.
 */
export function createGrants({ store, now }) {
  const idOf = v => sha256(JSON.stringify([v.iss, v.sub, v.ref]));
  /** fn answers the new value, or nothing to leave it. Answers what counts now. */
  async function change(id, first, fn) {
    for (let n = 0; n < 40; n++) {
      const held = await store.get("grant", id), old = held?.value ?? first; if (!old) return null;
      const next = fn(structuredClone(old)); if (!next) return old;
      next.open = Object.fromEntries(Object.entries(next.open).filter(([, x]) => !x.until || x.until > now()));
      const options = next.ended ? { expiresAt: next.ended + KEEP } : {};
      if (held ? await store.replace("grant", id, held.version, next, options) : await store.create("grant", id, next, options)) return next;
    }
    throw new Error("the record of a connection is changing too often");
  }
  // The version only where something may still ask for it after the end (0016, 9.3).
  const fresh = ({ iss, sub, ref, grant, account, handle, pinned, version }) => ({ iss, sub, ref, grant, account, handle, pinned, ...(version === "0.3" ? { version } : {}), open: {} });
  return {
    idOf,
    get: async id => (await store.get("grant", id))?.value ?? null,
    /** Before the record of an action is made. false: the connection ended, and nothing may start. */
    async enter(v, key, approvalId) {
      let ended = false;
      await change(idOf(v), fresh(v), g => {
        ended = !!g.ended; if (ended || g.open[key]) return;
        if (Object.keys(g.open).length >= MOST) throw unavailable("Too many actions of this connection are not settled.", 60);
        g.open[key] = { id: approvalId, at: now() }; return g;
      });
      return !ended;
    },
    /** The action is settled, or waits for the person until some time. */
    leave: (id, key, until) => change(id, null, g => { if (!g.open[key]) return; if (until) g.open[key].until = until; else delete g.open[key]; return g; }),
    /** Final. The keys pinned at this moment are the ones that a later notice is checked with. */
    end: v => v.ref ? change(idOf(v), fresh(v), g => g.ended ? undefined : { ...g, pinned: v.pinned, ended: now() }) : null,
    told: id => change(id, null, g => g.told ? undefined : { ...g, told: true }),
  };
}

export function createEndings({ store, connections, grants, now, clientId, signingKey, onEnded, onError, paid = async () => {}, patience = TELL }) {
  /** The members of the event, or null. */
  function read(e) {
    if (e === null || typeof e !== "object" || Array.isArray(e) || !text(e.connection, 256) || !text(e.revocation_id, 256)) return null;
    const a = e.approvals;
    return Array.isArray(a) && a.length <= 50 && a.every(x => text(x, Infinity)) && new Set(a).size === a.length ? { connection: e.connection, revocationId: e.revocation_id, revokedAt: e.revoked_at, approvals: a } : null;
  }

  /** The connection that this provider made for this person under this name, live or ended, or null. */
  async function find(iss, sub, ref) {
    const id = connectionId(iss, sub), known = await grants.get(grants.idOf({ iss, sub, ref })), live = await connections.get(id);
    const value = known?.ended ? known : live?.value.ref === ref ? live.value : known;
    return value && { id, value };
  }

  /** What one action comes to. Final, except "received". since: it did not begin before this, so a record that is not there and could be gone by now says nothing (0003, 6). */
  async function stop(key, grant, since) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("approval", key), v = held?.value;
      if (!held && mayBeGone(since, now())) return "received";
      // A call that is still on its way finds this, and does not run.
      if (!held) { if (await store.create("approval", key, { what: null, result: STOPPED, effect: "not_done", grant }, { expiresAt: now() + KEEP })) return "stopped"; continue; }
      if (v.grant !== grant || !v.result) return "received"; // of another connection, or still running, or nobody knows
      if (v.effect === "waiting") { if (await store.replace("approval", key, held.version, { ...v, effect: "not_done" }, { expiresAt: now() + KEEP })) return "stopped"; continue; }
      return v.effect === "done" ? "already_executed" : v.effect === "not_done" ? "stopped" : "received";
    }
    throw new Error("the record of an action is changing too often");
  }

  // Your code hears of it before the provider is told that everything stopped: if it fails, says no or takes long, the
  // answer is "received", and the provider comes again.
  const telling = new Map();
  function tell(id, news) {
    if (!telling.has(id)) telling.set(id, (async () => { try { if (await onEnded(news) === false) return false; await grants.told(id); await untell(id); return true; } catch (e) { onError(e, "onEnded"); return false; } })().finally(() => telling.delete(id)));
    let timer; const late = new Promise(done => { timer = setTimeout(done, patience, false); });
    return Promise.race([telling.get(id), late]).finally(() => clearTimeout(timer));
  }

  // An end that began here, with the Disconnect button or disconnect(): the provider sends no notice of it (section 5), so
  // nobody would come again. What your code has to hear is written down before the connection goes, and tried until it did.
  const idOf = v => v.ref ? grants.idOf(v) : v.grant, MINUTE = 60_000;
  const newsOf = ({ iss, sub, ref, grant, account, handle }) => ({ iss, sub, ref, grant, account, handle, tries: 0 });
  /** Nothing to tell any more. */
  async function untell(id) {
    for (let n = 0; n < 20; n++) { const held = await store.get("ending", id); if (!held || await store.replace("ending", id, held.version, {}, { expiresAt: now() - 1 })) return; }
  }
  async function leaving(v) {
    for (let n = 0, id = idOf(v), options = { at: now() + MINUTE, expiresAt: now() + KEEP }; n < 20; n++) {
      const held = await store.get("ending", id);
      if (held ? await store.replace("ending", id, held.version, newsOf(v), options) : await store.create("ending", id, newsOf(v), options)) return;
    }
    throw new Error("a record is changing too often");
  }
  /** Stops what has not taken effect, and tells your code. Never throws: the connection ended, whatever happens here. */
  async function left(v) {
    try {
      const id = idOf(v), g = v.ref ? await grants.end(v) : null; if (g?.told) return void await untell(id);
      const actions = []; for (const [key, x] of Object.entries(g?.open ?? {})) actions.push({ approvalId: x.id, status: await stop(key, v.grant, x.at) });
      const newer = await connections.ofAccount(v.account);
      await tell(id, { account: v.account, handle: v.handle, issuer: v.iss, sub: v.sub, by: "site", actions, ...(newer && newer.value.grant !== v.grant ? { reconnected: true } : {}) });
    } catch (e) { onError(e, "onEnded"); }
  }
  /** Again for the ends that your code did not take: after a minute, then twice as long each time, an hour at most, for about two days. */
  async function settle(limit = 20) {
    await Promise.all((await store.due("ending", now(), limit)).map(async ({ id, value, version }) => {
      try {
        const live = await connections.get(connectionId(value.iss, value.sub));
        // Written down, and then the process stopped before the connection went: it still stands, and there is nothing to tell.
        if (live?.value.grant === value.grant) return void await untell(id);
        // Claimed first, so that two processes do not tell at once.
        const { expiresAt = now() + KEEP } = value;
        if (await store.replace("ending", id, version, { ...value, tries: value.tries + 1, expiresAt }, { at: now() + Math.min(MINUTE * 2 ** Math.min(value.tries + 1, 6), HOUR), expiresAt })) await left(value);
      } catch (e) { onError(e, "onEnded"); }
    }));
  }

  /** A notice that events.mjs took: ends that connection and no other, and answers the signed acknowledgement. Repeating it changes nothing. */
  async function answer({ held: { id, value }, notice }) {
    // Read again: checking the signature may have moved the pinned keys on, and those are the ones to keep.
    const live = await connections.get(id), v = live?.value.grant === value.grant ? live.value : value;
    const gid = grants.idOf(v), g = await grants.end(v); // from here on no action of it starts
    await connections.forget({ id, value: v }); // only if it is still that grant
    await connections.dropLent(id, g.grant); // also if an earlier attempt stopped half way
    await paid(id, g.grant); // the provider knows: nothing is left to ask it
    const since = notice.revokedAt * 1000 - DAY; // the oldest action that it may ask about (section 5)
    const keyOf = a => sha256(JSON.stringify([v.iss, v.sub, a])), asked = new Set(notice.approvals.map(keyOf)), actions = [], others = [];
    for (const a of notice.approvals) actions.push({ approval_id: a, status: await stop(keyOf(a), g.grant, g.open[keyOf(a)]?.at ?? since) });
    for (const [key, x] of Object.entries(g.open)) if (!asked.has(key)) others.push({ approval_id: x.id, status: await stop(key, g.grant, x.at) });
    const newer = await connections.ofAccount(g.account), done = g.told || await tell(gid, { account: g.account, handle: g.handle, issuer: v.iss, sub: v.sub,
      actions: [...actions, ...others].map(x => ({ approvalId: x.approval_id, status: x.status })), ...(newer ? { reconnected: true } : {}) });
    const has = (s, list = actions) => list.some(x => x.status === s);
    const status = !done || has("received") || has("received", others) ? "received" : has("already_executed") ? "already_executed" : "stopped";
    return signJwt(signingKey, ACK, { iss: clientId, aud: v.iss, sub: v.sub, iat: Math.floor(now() / 1000), jti: randomUUID(), connection: v.ref, revocation_id: notice.revocationId, notice: notice.jti, status, actions });
  }
  return { read, find, answer, leaving, left, settle };
}
