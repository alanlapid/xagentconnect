// Telling a site that a mandate or a delegation was made, and that it ended (proposal 0016, 6.4 and 9.3; 0014, 5.4 and 8).
// Both modules use this one, so that both are told, repeated and answered in the same way. Nothing here decides whether
// something may still be used: that is the record of the module, which is written first.
import { decodeJwt, random, signJwt } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { readAck, SAY } from "./revocation.mjs";
import { isMedia } from "./signed.mjs";

const SECOND = 1000, HOUR = 3600 * SECOND, DAY = 24 * HOUR, MINUTE = 60 * SECOND, MAX_ACK = 64 * 1024;
/** How many that did not end one connection may have. And how many old ends a new one asks about again, beside those that hold it up. */
const AT_ONCE = 3, MORE = 5;
/** How long a module may be off before what it made ends, and the site is told. A restart with the wrong options ends nothing. */
const OFF = DAY;
/**
 * For the hourly look at one that did not end, in a provider whose module is off now. Nobody can use it here, see it or end it, and the
 * site shows it as on: so after a day it ends. job.off: since when it was seen off. Answers when to come back, or undefined once it ended.
 */
export async function whileOff(job, now, at, end) {
  const off = job.off ?? now(); if (now() - off >= OFF) return void await end();
  return { at: Math.min(at, off + OFF), off };
}
/** While its module is off a new one is not told. It waits as long as it would for a site that does not answer. */
export async function createdOff({ s256 }, now, record) {
  const r = await record.read(s256); if (r?.state !== "pending") return; if (now() >= r.signedAt + DAY) return void await record.end(s256, "not_taken");
  return { at: Math.min(now() + MINUTE, r.signedAt + DAY) };
}
const pace = (n, after = 0, most = HOUR) => Math.max(after, Math.min(2 ** n * SECOND, most));
const retryAfter = r => { const v = r?.headers.get("retry-after") ?? ""; return /^\d{1,6}$/.test(v) ? Math.min(Number(v) * SECOND, DAY) : 0; };

/**
 * noun: "mandate" or "delegation". urlOf: where the site takes these events. created, ended: their names. ack: the typ of
 * the answer. record: { read(s256), change(s256, fn), list(ownerId), taken(s256), end(s256, why), sent(s256, since) }.
 */
export function createTelling({ noun, urlOf, created, ended, ack, store, now, issuer, keys, sites, connections, fetch, onError, emit, record }) {
  const line = `${noun}-line`, lineId = r => `${r.connection}:${r.grantId}`;
  const usable = r => connections.usable(r.connection, r.grantId);

  // --- three at once, counted in one record of the grant, so that two that are signed together cannot both be the third -----
  async function lineOf(r, fn) {
    for (let n = 0; n < 10; n++) {
      const held = await store.get(line, lineId(r)), live = [];
      // What ended, or was never written because the process stopped, takes no place.
      for (const x of held?.value.live ?? []) { const v = (await record.read(x.s256)); if (v ? v.state !== "ended" : now() - x.at < MINUTE) live.push(x); }
      const next = fn(live); if (!next) return false;
      const options = { group: r.ownerId, expiresAt: now() + 130 * DAY };
      if (held ? await store.replace(line, lineId(r), held.version, { ownerId: r.ownerId, live: next }, options) : await store.create(line, lineId(r), { ownerId: r.ownerId, live: next }, options)) return true;
    }
    throw new Error(`the ${noun}s of this connection are changing too often`);
  }
  /** most: other than three only for delegations, at a site that takes more (0019, 4). */
  const reserve = (r, s256, most = AT_ONCE) => lineOf(r, live => live.length < most ? [...live, { s256, at: now() }] : null);
  const free = (r, s256) => lineOf(r, live => live.filter(x => x.s256 !== s256));

  // --- the event ------------------------------------------------------------------------------------------------------------
  async function post(r, event, body, accept) {
    const s = await sites.site(r.clientId), url = urlOf(s); if (!url) throw Object.assign(new Error(`the site takes no ${noun} now`), { gone: true, expected: true });
    const jti = random(18), jwt = await signJwt(keys.current(), "secevent+jwt", { iss: issuer, aud: r.clientId, sub: r.sub, iat: Math.floor(now() / 1000), jti, events: { [event]: { connection: r.ref, ...body } } });
    return { s, jti, jwt, r: await fetch(url, { method: "POST", body: jwt, timeout: 10 * SECOND, limit: MAX_ACK, headers: { "content-type": "application/secevent+jwt", accept } }) };
  }
  /** The ends of others of this connection that the site did not confirm yet. Only an answer that holds counts. */
  const unconfirmed = async (r, s256) => (await record.list(r.ownerId)).filter(({ id, value: x }) => id !== s256 && x.connection === r.connection && x.grantId === r.grantId && x.state === "ended" && x.notice && !x.notice.ack && x.exp * 1000 > now());
  /**
   * An end holds up a new one for an hour at most (0016, 6.4). It is there so that the site counts right. A site that never
   * answers must not leave the owner without a way on, and nothing more of the old one is sent anyway. The end is asked for as before.
   */
  const holdsUp = async (r, s256) => { const until = Math.max(0, ...(await unconfirmed(r, s256)).map(({ value: x }) => x.endedAt + HOUR)); return until > now() ? until : 0; };

  /**
   * The ends to ask about again before a new one is told: each that still holds it up, and a few of the others, which have a turn of
   * their own anyway. First those that the site may count, and the latest of them.
   */
  async function endsFirst(r, s256) {
    const all = (await unconfirmed(r, s256)).sort((a, b) => b.value.endedAt - a.value.endedAt), holds = ({ value: x }) => x.endedAt + HOUR > now(), refused = ({ value: x }) => x.why === "not_taken";
    const old = all.filter(x => !holds(x)); return [...all.filter(holds), ...[...old.filter(x => !refused(x)), ...old.filter(refused)].slice(0, MORE)];
  }

  /** One attempt to tell the site of a new one. Answers when to come back. */
  async function tellCreated({ s256, attempt = 1 }, run) {
    const r = await record.read(s256); if (r?.state !== "pending") return;
    if (!await usable(r)) return void await record.end(s256, "connection");
    if (now() >= r.signedAt + DAY) return void await record.end(s256, "not_taken");
    for (const { id } of await endsFirst(r, s256)) { await add("end", id, now()); await run(`end:${id}`); } // now, and not when its turn comes
    const until = await holdsUp(r, s256); if (until) return { at: Math.min(now() + pace(attempt), r.signedAt + DAY, until), attempt: attempt + 1 };
    let answer, wait = 0;
    try {
      // Written first: from here on the site may have it, so it hears of the end too.
      if (!await record.change(s256, x => x.state === "pending" ? { ...x, told: true } : undefined)) return;
      ({ r: answer } = await post(r, created, { [noun]: r.member }, "application/json")); wait = retryAfter(answer);
    } catch (e) {
      if (e.gone) return void await record.end(s256, "not_taken");
      if (!e.expected) onError(e, noun);
    }
    if (answer?.status === 202) return void await record.taken(s256);
    if (answer && answer.status !== 429 && answer.status < 500) return void await record.end(s256, "not_taken");
    return { at: Math.min(now() + pace(attempt, wait), r.signedAt + DAY), attempt: attempt + 1 };
  }

  /**
   * The end, until the site answers. While it does not, it shows as on what ended here, and counts it. So it is asked until the
   * old end date, when it ends there too, and for a day at least: every hour at most on the first day, and then every six.
   * After that day the owner reads that the site did not confirm. An answer that something still runs is followed for a day.
   */
  async function tellEnded({ s256, attempt = 1 }) {
    const r = await record.read(s256); if (r?.state !== "ended" || !r.notice || r.notice.over) return;
    if (!await usable(r)) { await record.change(s256, x => ({ ...x, notice: { ...x.notice, over: true } })); return; } // the end of the connection tells it (0003)
    const last = now() >= r.notice.until; let got, wait = 0;
    if (!last) try {
      const asked = await record.sent(s256, r.endedAt - DAY), { s, jti, jwt, r: answer } = await post(r, ended, { [noun]: s256, exp: r.exp, notice_id: r.notice.id, approvals: asked }, `application/${ack}`);
      wait = retryAfter(answer);
      if (answer.status !== 200 || !isMedia(answer.headers.get("content-type"), `application/${ack}`)) throw new Error(`the site answered ${answer.status}`);
      const jws = answer.text.trim(), kid = decodeJwt(jws).header.kid, siteKeys = await sites.keys(s, kid);
      got = { ack: jws, event: jwt, siteKey: publicPart(siteKeys.find(k => k.kid === kid)), ...readAck(jws, siteKeys, { clientId: r.clientId, issuer, sub: r.sub, connection: r.ref, notice: jti, asked, typ: ack, about: { [noun]: s256, notice_id: r.notice.id } }, now()) };
    } catch (e) { if (!e.expected) onError(e, noun); }
    const quiet = !got && r.notice.state === "telling" && (last || now() >= r.endedAt + DAY), over = (last && !got) || (got && got.status !== "received"), state = got?.status ?? (quiet ? "unconfirmed" : r.notice.state);
    const until = got && !r.notice.ack ? now() + DAY : r.notice.until;
    let first = false; // two that ask at once, after a lease ran out: one of them says so, and neither takes back an answer that the other got
    await record.change(s256, x => { if (!got && x.notice.ack && !r.notice.ack) return undefined; first = x.notice.state === "telling"; return { ...x, notice: { ...x.notice, ...(got ? { ack: got.ack, event: got.event, siteKey: got.siteKey, actions: got.actions } : {}), state, until, ...(over ? { over: true } : {}) } }; });
    if ((quiet && first) || (over && state !== "unconfirmed")) await emit({ type: noun, ownerId: r.ownerId, connectionId: r.connection, [`${noun}Id`]: s256, state: "ended", site: state });
    return over ? undefined : { at: Math.min(now() + pace(attempt, wait, now() < r.endedAt + DAY ? HOUR : 6 * HOUR), until), attempt: attempt + 1 };
  }

  let add = async () => {};
  return {
    reserve, free, tellCreated, tellEnded,
    /** The queue of the module does this work too. add(what, s256, at): one piece for each. */
    through: fn => { add = fn; },
    /** What the record of an end says about the site. told: it may have it. knows: it knows of this end already. */
    noticeOf: (r, knows) => r.told && !knows ? { id: `${noun === "mandate" ? "mn" : "dn"}_${random(18)}`, state: "telling", until: Math.max(r.exp * 1000, now() + DAY) } : undefined,
    /**
     * Until when the site may show one of this grant as on, if it does not hear that the connection ended (0003, 7; 0016, 9.3): the last
     * end date of those that it may have, and whose end it does not know. 0 if there is none.
     */
    shownUntil: async (ownerId, connection, grantId) => Math.max(0, ...(await record.list(ownerId)).map(x => x.value).filter(r => r.connection === connection && r.grantId === grantId && r.told && (r.state !== "ended" || r.why === "connection" || (r.notice && !r.notice.ack))).map(r => r.exp * 1000)),
    /** For the screen where the next one is signed: the ones that ended here while the site has not said so. */
    unconfirmedText: async r => { const l = (await unconfirmed(r)).map(({ id }) => id.slice(0, 8)); return l.length ? `The site has not said that it ended ${l.join(", ")}. Nothing more of that is sent, and the site may still show it as on: look there. This one starts once the site says so, or an hour after that end.` : ""; },
    say: r => r.notice ? `${SAY[r.notice.state].replace(/^Ended here\. /, "")}${["telling", "unconfirmed"].includes(r.notice.state) && !r.notice.over ? `. It is asked again until ${new Date(r.notice.until).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}` : "",
  };
}
