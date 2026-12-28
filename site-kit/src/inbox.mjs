// Writing to the agent and reading the replies the owner authorized: A2A 1.0, two operations (section 7).
import { randomUUID } from "node:crypto";
import { random, sha256, signJwt } from "./jose.mjs";
import { isIJson, MESSAGE_PROOF, MESSAGE_TYPE, messageContent } from "./i-json.mjs";
import { refuse, retryAfter, unavailable } from "./errors.mjs";
import { IF_IGNORED, isSummary, isTool, MOST } from "./playbook.mjs";
import { LENT } from "./lent.mjs";
import { allows } from "./versions.mjs";

const DAY = 24 * 3600_000, FLOOR = 30_000, CEILING = 3600_000, RING = 2000;
/** What a message without a reply or a lent datum looks like. */
const NOTHING = sha256(JSON.stringify([[], false]));

/** Proposal 0007: the move in the metadata of a message, and how a provider says that it read it. */
const MOVE = "agent_move", STATE = "agent_move_state";

export function createInbox({ store, connections, oauth, trust, fetch, now, wait, actionProblem, playbook, lent, clientId, messageKey }) {
  const again = () => refuse("reconnect", "The connection to your agent has ended. Connect it again.", { status: 409 });
  async function mine(account) {
    const held = await connections.ofAccount(account);
    if (!held) throw refuse("not_connected", "No agent is connected.", { status: 409 });
    if (held.value.suspended) throw again();
    return held;
  }

  /** One request, with one refresh after a 401 (7.4). */
  async function call(held, method, params) {
    const once = ({ value: v }) => fetch(v.inbox, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "a2a-version": "1.0", authorization: `Bearer ${v.access}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: v.tenant === undefined ? params : { tenant: v.tenant, ...params } }) }).catch(e => { throw refuse("unknown", "The provider did not answer.", { status: 502, cause: e }); });
    let r = await once(held);
    if (r.status === 401) {
      held = await oauth.refresh(held);
      if (!held || held.value.suspended) throw again();
      r = await once(held);
      if (r.status === 401) { await oauth.suspend(held, "refused"); throw again(); }
    }
    if (r.status === 429) throw refuse("busy", "The provider asks us to wait.", { status: 503, retryAfter: retryAfter(r.headers, now()) || 30 });
    if (r.status >= 500) throw refuse("unknown", "The provider cannot be reached at the moment.", { status: 502, retryAfter: retryAfter(r.headers, now()) || undefined });
    const code = r.json?.error?.code;
    if (r.status === 200 && code === -32001) throw refuse("no_such_task", "The provider no longer has that message.", { status: 404 });
    if (r.status !== 200 || !r.json?.result || typeof r.json.result !== "object") throw refuse("refused", "The provider refused the request.", { status: 502 });
    return r.json.result;
  }

  const until = task => { const t = Date.parse(task.metadata?.agent_reply_until); return Number.isNaN(t) ? now() + 30 * DAY : Math.min(t, now() + 31 * DAY); };
  const taskId = (held, id) => sha256(JSON.stringify([held.id, id]));

  /**
   * Sends one message. It never waits for a reply. If the outcome is unknown it is repeated with the same messageId,
   * which the provider treats as the same message; pass the messageId of the error to try again later.
   */
  const send = (account, text, { messageId } = {}) => deliver(account, text, messageId);
  async function deliver(account, text, messageId = randomUUID(), metadata = undefined, asked = undefined) {
    if (typeof text !== "string" || !text.trim() || [...text].length > 4000) throw refuse("bad_message", "A message has between 1 and 4,000 characters.");
    const held = await mine(account), message = { messageId, role: "ROLE_USER", parts: [{ text }], ...(metadata ? { metadata } : {}) }, params = { message, configuration: { returnImmediately: true } };
    // Signed for this person and this provider, so that the site cannot deny it and nobody else can write it (proposal 0011).
    if (messageKey) {
      if (!isIJson({ parts: message.parts, metadata })) throw refuse("bad_message", "The message has a character or a number that cannot be signed.");
      message.metadata = { ...metadata, [MESSAGE_PROOF]: signJwt(messageKey, MESSAGE_TYPE, { iss: clientId, aud: held.value.iss, sub: held.value.sub, iat: Math.floor(now() / 1000), message_id: messageId, content_sha256: sha256(messageContent(message)) }) };
    }
    for (let n = 1; ; n++) {
      try {
        const { task } = await call(held, "SendMessage", params);
        if (typeof task?.id !== "string" || !task.id) throw refuse("refused", "The provider's answer cannot be read.", { status: 502 });
        const end = until(task);
        await store.create("task", taskId(held, task.id), { account, done: false, replies: [], every: FLOOR, next: now() + FLOOR, ...(asked ? { asked } : {}) }, { expiresAt: end + DAY });
        return { id: task.id, messageId, until: end, ...(metadata ? { understood: task.metadata?.[STATE] === "received" } : {}) };
      } catch (e) {
        const s = Math.max(e.retryAfter ?? 0, n * (1 - Math.random() / 2));
        if (e.code !== "unknown" || n === 3 || s > 5) { if (e.name === "SiteKitError") e.messageId = messageId; throw e; }
        await wait(s * 1000);
      }
    }
  }

  // --- the moves of your playbook (proposal 0007, a draft) ----------------------------------------------
  const wrong = why => refuse("bad_move", why);
  /** A time in the future, no later than so many days from now. */
  function time(v, name, days) {
    const t = new Date(v ?? now() + days * DAY).getTime();
    if (!(t > now() && t <= now() + days * DAY + 1000)) throw wrong(`${name} is a time in the future, at most ${days} days from now.`);
    return new Date(t).toISOString();
  }
  /**
   * Sends one move, and only to a provider that says it reads them: otherwise nothing is sent, and the error has the code
   * "not_supported". `understood` says that the provider read it. Whether the owner allows this, saw it or refused, no
   * answer tells you. If it fails, repeat the same call with the operationId, revision and messageId of the error.
   */
  async function start(account, kind, { category, subject, summary, text = summary, messageId, operationId = randomUUID(), revision = 1 }, build) {
    const entry = playbook.moves.find(e => e.move === kind && e.category === category); if (!entry) throw wrong(`Your playbook has no "${kind}" with this category.`);
    if (typeof subject !== "string" || !/^[A-Za-z0-9_.:-]{1,64}$/.test(subject)) throw wrong("subject names the booking or the like: 1 to 64 letters, digits, _ . : or -");
    const move = { move: kind, category, subject };
    if (kind !== "inform") {
      if (!isTool(operationId) || !Number.isSafeInteger(revision) || revision < 1 || revision > 1e6) throw wrong("operationId has 1 to 64 letters, digits, _ . or -, and revision is a whole number from 1.");
      if (!isSummary(summary)) throw wrong("summary is one line of at most 200 characters.");
      Object.assign(move, { operation_id: operationId, revision, summary }, build(entry));
    }
    return post(account, text, messageId, move, kind === "ask" ? { operation: operationId, revision, category, subject, datum: entry.datum, keepUntil: Date.parse(move.keep_until) } : undefined);
  }
  async function post(account, text, messageId, move, asked) {
    const held = await mine(account), more = move.operation_id ? { operationId: move.operation_id, ...(move.revision ? { revision: move.revision } : {}) } : {};
    if (!held.value.scopes.includes("agent:act")) throw refuse("no_actions", "This connection was made without actions.", { status: 409 });
    // v0.1 says that a site message never creates a proposal, so nothing is even sent on a connection made under it.
    if (!allows(held.value, "playbook")) throw refuse("not_supported", "This connection was made under a version without playbooks. Nothing was sent. The person has to connect their agent again.", { status: 409 });
    if (!await trust.takesMoves(held.value.iss)) throw refuse("not_supported", "This agent's provider does not read playbooks. Nothing was sent.", { status: 409 });
    if (move.options?.length === 1 && !await trust.takesOne(held.value.iss)) throw refuse("not_supported", "This agent's provider takes a choice of 2 or 3 actions, and not a single one. Nothing was sent. Write an ordinary message, or offer another option that you mean.", { status: 409 });
    try { return { ...await deliver(account, text, messageId, { [MOVE]: move }, asked), ...more }; }
    catch (e) { if (e.name === "SiteKitError") Object.assign(e, more); throw e; }
  }
  const moves = playbook && {
    /** News about something the person already has with you. text is the whole message. */
    inform: (account, o = {}) => start(account, "inform", o),
    /** Asks for the one datum of that category. If the owner lends it, replies() fetches it and lent() has it. */
    ask: (account, { keepUntil, expires, ...o } = {}) => start(account, "ask", o, e => ({ keep_until: time(keepUntil, "keepUntil", e.max_keep_days), expires_at: time(expires, "expires", e.limits?.max_days ?? MOST.days) })),
    /**
     * Proposes one of your actions, answered yes or no, or a choice of 2 or 3. The one they approve runs like any other. A
     * "no" is silent. Not every provider takes a single one: then the error is "not_supported", and nothing was sent.
     */
    propose: (account, { options, ifIgnored = "nothing_changes", expires, ...o } = {}) => start(account, "propose", o, e => {
      if (!Array.isArray(options) || ![1, 2, 3].includes(options.length)) throw wrong("options has 1 to 3 of your actions.");
      if (!IF_IGNORED.includes(ifIgnored)) throw wrong(`ifIgnored is ${IF_IGNORED.join(" or ")}.`);
      for (const x of options) {
        if (!e.tools.includes(x?.action)) throw wrong("An option is not one of the tools of this category in your playbook.");
        const problem = actionProblem(x.action, x.args ?? {}); if (problem) throw wrong(`An option does not fit your own actions. ${problem}.`);
      }
      return { expires_at: time(expires, "expires", Math.min(MOST.days, e.limits?.max_days ?? MOST.days)), if_ignored: ifIgnored, options: options.map((x, i) => ({ option_id: String(i + 1), tool: x.action, arguments: x.args ?? {} })) };
    }),
    /** Takes a question or a proposal back, with all its revisions. */
    withdraw: (account, operationId, { text = "We took back what we sent before.", messageId } = {}) => { if (!isTool(operationId)) throw wrong("operationId is the one you sent."); return post(account, text, messageId, { move: "withdraw", operation_id: operationId }); },
  };

  /**
   * The replies to one message so far: { replies: [{ id, text, ai }], done, next }. The text is from a stranger: show it as text.
   * Call it as often as you like. The provider is asked at most every 30 seconds, and less often while nothing changes (7.2).
   */
  async function replies(account, id) { return (await look(account, id)).view; }
  /** ring: the provider said that there is news, so the interval does not count. Answers { view, asked }: asked says that the provider was. */
  async function look(account, id, ring = false) {
    const held = await mine(account), key = taskId(held, String(id)), kept = await store.get("task", key), v = kept?.value;
    if (!v || v.account !== account) throw refuse("no_such_task", "There is no such message.", { status: 404 });
    const view = ({ replies, done, next, asked, given }) => ({ replies, done, next: done ? null : next, ...(asked ? { given: !!given } : {}) });
    const not = { view: view(v), asked: false };
    // What the provider asked us to wait holds also for a ring.
    if (v.done || now() < (ring ? v.notBefore ?? 0 : v.next)) return not;
    if (ring && now() - (v.rung ?? -Infinity) < RING) return { ...not, early: RING - (now() - v.rung) };
    const end = () => now() + 32 * DAY;
    // Claimed before asking, so that two pages opened at once ask only once.
    const claimed = { ...v, claim: random(12), next: now() + FLOOR, ...(ring ? { rung: now() } : {}) };
    if (!await store.replace("task", key, kept.version, claimed, { expiresAt: end() })) return { view: view(claimed), asked: false, lost: true };
    // Written only over our own claim: a later look, after a ring, knows more than this one.
    // The claim says whose it is, because a store's version says only that something was written (store.mjs).
    const keep = async (value, until = end()) => {
      for (let n = 0; n < 5; n++) { const mine = await store.get("task", key); if (mine?.value.claim !== claimed.claim || await store.replace("task", key, mine.version, value, { expiresAt: until })) return; }
    };
    let task, value;
    try { task = await call(held, "GetTask", { id: String(id) }); }
    catch (e) {
      if (e.code === "no_such_task") { value = { ...claimed, done: true }; await keep(value); return { view: view(value), asked: true }; }
      if (e.retryAfter) { const wait = Math.min(e.retryAfter * 1000, DAY); await keep({ ...claimed, next: now() + Math.max(FLOOR, wait), notBefore: now() + wait }); }
      throw e.code === "unknown" ? unavailable(e.message, e.retryAfter, e) : e;
    }
    // What the owner lent has a record of its own, with its end. It is never kept, or answered, as a reply.
    const all = (Array.isArray(task.artifacts) ? task.artifacts : []).slice(0, 50), isLent = a => a?.metadata?.[LENT] !== undefined;
    if (v.asked && lent && !v.given) for (const a of all.filter(isLent)) if (await lent.keep(held, v.asked, a)) claimed.given = true;
    const found = all.filter(a => !isLent(a)).map(a => ({ id: typeof a?.artifactId === "string" ? a.artifactId : "", text: (Array.isArray(a?.parts) ? a.parts : []).map(p => typeof p?.text === "string" ? p.text : "").join("\n"), ai: a?.metadata?.agent_ai_generated === true }));
    const every = found.length !== v.replies.length ? FLOOR : Math.min(v.every * 2, CEILING);
    value = { ...claimed, replies: found, done: task.status?.state === "TASK_STATE_COMPLETED", every, next: now() + Math.max(FLOOR, every * (0.8 + Math.random() * 0.4)) };
    // What the site's code was last told by a ring, so that a ring without news does not call it (proposal 0009, section 5).
    const seen = sha256(JSON.stringify([found, !!claimed.given])), news = seen !== (v.told ?? NOTHING);
    if (ring) value.told = seen;
    await keep(value, until(task) + DAY);
    return { view: view(value), asked: true, news };
  }
  /**
   * The provider rang about one Task (proposal 0009). What it says has been checked. Asks once, now, and answers
   * { account, id, ...replies }, or null if that message is not known here or nothing changed since the last ring.
   * Nothing in a ring is shown or trusted.
   */
  async function rung(held, id) {
    const account = held.value.account;
    for (let n = 0; n < 5; n++) {
      let found;
      try { found = await look(account, id, true); } catch (e) { if (e.code === "no_such_task") return null; throw e; }
      if (found.asked) return found.news ? { account, id, ...found.view } : null;
      // A ring right after another one, or while a page was asking: looked at again, not dropped.
      if (found.early) await wait(found.early); else if (!found.lost) return null;
    }
    return null;
  }
  return { send, replies, moves, rung };
}
