// Telling a site that a connection ended, and keeping what it answers (proposal 0003; only with experimental.revocationNotices).
// The end itself never waits for this: tokens, calls and proposals have stopped here before the first notice leaves.
import { decodeJwt, random, signJwt, verifiedBy } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { createQueue } from "./queue.mjs";
import { EVENT } from "./sites.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const REVOKED = EVENT.ended;
const LEAD = MINUTE, KEEP = 30 * DAY, MAX_ACK = 64 * 1024, STATUS = ["received", "stopped", "already_executed"];

/** What the owner reads. "The site says" is as far as it goes: an acknowledgement is a signed statement, not an observation. */
export const SAY = {
  telling: "Ended here. The site is being told",
  received: "Ended here. The site has the notice, and has not said that everything stopped",
  stopped: "Ended here. The site says that it stopped, and that none of the actions it was asked about had run",
  already_executed: "Ended here. The site says that it stopped. Some actions had run before",
  unconfirmed: "Ended here. The site did not confirm. It may go on with what it had already begun: check there",
  not_told: "Ended here. This site cannot confirm what it had already begun: check there",
};

/**
 * The site's answer to one notice. Throws unless it is this site's, for this notice, and says one thing. typ and about: those
 * of the end of a mandate or of a delegation (0016, 9.3; 0014, 8), which are answered in the same way.
 */
export function readAck(jws, keys, { clientId, issuer, sub, connection, revocationId, notice, asked, typ = "agent-revocation-ack+jwt", about = { revocation_id: revocationId } }, now) {
  const t = decodeJwt(jws), { claims: c } = t, no = why => { throw new Error(`the acknowledgement ${why}`); };
  if (t.header.typ !== typ || !verifiedBy(jws, keys)) no("is not signed by the site");
  if (c.iss !== clientId || c.aud !== issuer || c.sub !== sub || c.connection !== connection || Object.entries(about).some(([k, v]) => c[k] !== v)) no("is about something else");
  if (c.notice !== notice) no("answers another notice"); // an earlier one, sent again
  if (!Number.isInteger(c.iat) || Math.abs(c.iat - now / 1000) > 60) no("has another time");
  const list = c.actions;
  if (!STATUS.includes(c.status) || !Array.isArray(list) || list.length !== asked.length || !list.every(x => STATUS.includes(x?.status)) || !asked.every(id => list.some(x => x.approval_id === id))) no("is not complete");
  const some = s => list.some(x => x.status === s);
  if (c.status === "stopped" ? some("received") || some("already_executed") : c.status === "already_executed" && (some("received") || !some("already_executed"))) no("contradicts itself");
  return { status: c.status, actions: list.map(({ approval_id, status }) => ({ approval_id, status })) };
}

export function createRevocations({ store, issuer, now, keys, sites, connections, fetch, emit, onError, experimental, approvalsOf, shownUntil = async () => 0 }) {
  const options = r => ({ group: r.ownerId, expiresAt: Math.max(r.endedAt + KEEP, (r.until ?? 0) + DAY) });
  /**
   * Until when the site is asked: for a day, as 0003 says. But a site that had a mandate or a delegation (0016, 0014) would show it as
   * on until its end date, so it is asked until the last of those. One that has the notice is asked for a day more.
   */
  async function untilOf(job, heardAt) {
    const day = job.endedAt + DAY; if (heardAt !== undefined) return heardAt >= day ? heardAt + DAY : day;
    // The date goes with the notice: the records that say it are deleted with the person, and the site still has to hear.
    return Math.max(day, job.until ?? 0, job.ownerId === undefined ? 0 : await shownUntil(job.ownerId, job.connection, job.grantId));
  }
  /** Of a person who was erased only this stays, until the site answers or its last end date passed: the site, its own two names for the connection, and the times. */
  const bare = ({ ownerId: _, connection: _c, grantId: _g, ...job }) => job;
  /** The record of this end was deleted with the person: what its notice said about them goes too. */
  async function forget(id) {
    for (let n = 0; n < 20; n++) { const held = await store.get("notice", id); if (!held || await store.replace("notice", id, held.version, bare(held.value), { at: now() + LEAD })) return; }
  }
  /** Only a record that is still there: a person who was erased does not come back. */
  async function amend(id, change) {
    for (let n = 0; n < 5; n++) {
      const held = await store.get("revocation", id); if (!held) return null;
      const next = { ...held.value, ...change };
      if (await store.replace("revocation", id, held.version, next, options(next))) return next;
    }
    return null;
  }

  /** Before the end is written: the record and the notice exist, and the notice waits. go() after it, cancel() if it did not happen. */
  async function prepare(connection, c, by) {
    // A site that ended the connection itself knows. Without a reference it could not tell this grant from a later one.
    if (by === "site") return;
    const id = random(18), job = { id, connection, grantId: c.grantId, clientId: c.clientId, sub: c.sub, ref: c.ref, ownerId: c.ownerId, endedAt: now(), attempt: 1 };
    const record = { ownerId: c.ownerId, connection, grantId: c.grantId, host: c.host, handle: c.handle, endedAt: job.endedAt, state: c.ref ? "telling" : "not_told", actions: [] };
    try {
      record.until = job.until = await untilOf(job);
      // Turned off since: a site that shows a mandate or a delegation as on is told all the same.
      if (!experimental.revocationNotices && !(c.ref && await shownUntil(c.ownerId, connection, c.grantId) > now())) return;
      await store.create("revocation", id, record, options(record));
      if (c.ref) await queue.add(id, job, now() + LEAD);
    } catch (e) { onError(e, "notice"); return; } // the end goes on without it
    return {
      async go() { if (c.ref) queue.run(id).catch(e => onError(e, "notice")); }, // not waited for: tick() does it if this process stops
      async cancel() { await store.take("notice", id); await store.take("revocation", id); },
    };
  }

  /**
   * late: a day has passed since the end. It is not asked about single actions then: the site may have deleted those records, and
   * could only guess (0003, 5).
   */
  async function send(job, late) {
    const s = await sites.site(job.clientId); if (!s.revocationUrl) throw new Error("the site has no address for notices now");
    const { asked, cut } = late || job.ownerId === undefined ? { asked: [] } : await approvalsOf(job.ownerId, job.connection, job.grantId, job.endedAt - DAY), t = Math.floor(now() / 1000), jti = random(18);
    const body = await signJwt(keys.current(), "secevent+jwt", { iss: issuer, aud: job.clientId, sub: job.sub, iat: t, jti,
      events: { [REVOKED]: { connection: job.ref, revocation_id: job.id, revoked_at: Math.floor(job.endedAt / 1000), approvals: asked.map(a => a.approvalId) } } });
    const r = await fetch(s.revocationUrl, { method: "POST", body, timeout: 10 * SECOND, limit: MAX_ACK, headers: { "content-type": "application/secevent+jwt", accept: "application/agent-revocation-ack+jwt" } });
    const after = r.headers.get("retry-after");
    if (r.status !== 200) throw Object.assign(new Error(`the site answered ${r.status}`), { after: /^\d{1,6}$/.test(after ?? "") ? Number(after) * SECOND : 0 });
    const jws = r.text.trim(), siteKeys = await sites.keys(s, decodeJwt(jws).header.kid);
    const ack = readAck(jws, siteKeys, { clientId: job.clientId, issuer, sub: job.sub, connection: job.ref, revocationId: job.id, notice: jti, asked: asked.map(a => a.approvalId) }, now());
    return { state: ack.status, ack: jws, siteKey: publicPart(siteKeys.find(k => k.kid === decodeJwt(jws).header.kid)), ...(late ? { late } : { cut }), actions: ack.actions.map(x => { const a = asked.find(y => y.approvalId === x.approval_id); return { ...(a.mandateId ? { mandateId: a.mandateId } : a.delegationId ? { delegationId: a.delegationId } : { proposalId: a.id }), tool: a.tool, status: x.status, ...(x.status === "stopped" && a.ran ? { conflict: true } : {}) }; }) };
  }

  async function step(job) {
    const c = job.connection === undefined ? undefined : (await connections.get(job.connection))?.value;
    if (connections.live(c) && c.grantId === job.grantId) { await store.take("revocation", job.id); return; } // the process stopped before the end was written
    // Of a person who was erased there is no record any more, and the notice has what it takes to go on.
    const day = job.endedAt + DAY, late = now() >= day, held = (await store.get("revocation", job.id))?.value;
    let answer, wait = 0; const last = now() >= await untilOf(job, held?.heardAt ?? job.heardAt);
    if (!last) try { answer = await send(job, late); } catch (e) { wait = Math.min(e.after ?? 0, DAY); if (!e.expected) onError(e, "notice"); }
    const over = last || (answer && answer.state !== "received"), before = (await store.get("revocation", job.id))?.value, quiet = !answer && late && before?.state === "telling";
    const state = answer?.state ?? (quiet ? "unconfirmed" : before?.state), heardAt = before?.heardAt ?? job.heardAt ?? (answer ? now() : undefined), until = await untilOf(job, heardAt);
    const kept = await amend(job.id, { ...answer, state, over, until, triedAt: now(), ...(heardAt === undefined ? {} : { heardAt }) });
    if (kept && (quiet || (over && state !== "unconfirmed"))) await emit({ type: "revocation", ownerId: job.ownerId, connectionId: job.connection, state });
    if (over) return; const erased = !kept && !await store.get("revocation", job.id); // also when that happened during this attempt
    // Every hour at most on the first day, and then every six. At the end of that day it comes back, to tell the owner.
    return { at: Math.min(now() + Math.max(wait, Math.min(2 ** job.attempt * SECOND, now() < day ? HOUR : 6 * HOUR)), now() < day ? day : until), attempt: job.attempt + 1, until, heardAt, ...(erased ? { ownerId: undefined, connection: undefined, grantId: undefined } : {}) };
  }
  // No group: the notice still leaves after a person is erased.
  const queue = createQueue({ store, kind: "notice", now, step, onError, lane: async v => sites.domainOf(v.clientId) });

  const list = async ownerId => (await store.list("revocation", ownerId, 50)).map(({ id, value: r }) => ({ id, connectionId: r.connection, host: r.host, handle: r.handle, endedAt: r.endedAt, state: r.state, trying: r.state !== "not_told" && !r.over, actions: r.actions,
    say: `${SAY[r.state]}.${r.cut ? ` It was asked about the latest ${r.actions.length} actions only: check there for earlier ones.` : ""}${r.late ? " It was not asked about single actions, because more than a day had passed: check there what had run." : ""}${r.state !== "not_told" && !r.over && r.triedAt ? ` It is asked again until ${new Date(r.until ?? r.endedAt + DAY).toISOString().slice(0, 16).replace("T", " ")} UTC.` : ""}` }));
  return { prepare, list, forget, tick: queue.tick, pull: queue.pull };
}
